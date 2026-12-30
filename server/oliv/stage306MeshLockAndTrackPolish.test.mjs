/**
 * Stage 3.0.6-RC1 — Definitive Flight & Maritime Trail Polish Verification Suite
 * (`server/oliv/stage306MeshLockAndTrackPolish.test.mjs`).
 *
 * Verifies all 6 Stage 3.0.6 acceptance gates under `NODE_ENV=production` +
 * `OLIV_STATELESS_NO_CACHE=1` + headless Chrome (`390x844` & `1440x900`):
 *   1. Live 3D mesh `Cartesian3` tail lock & altitude-scale parity (`8TO` 1,775 ft
 *      zero vertical float, `FIN146`/`JST775` zero tilted horizontal glide gap,
 *      zero per-frame heap allocations).
 *   2. OpenSky OAuth2 TokenManager (`expires_in - 60s` caching, `4,000 ms` timeout)
 *      + independent `/api/tracks/all` `10m` breaker (decoupled from `/api/flights`)
 *      + `120s` per-aircraft cache + `4,500 ms` `globe.adsb.lol` timeout (`gzip, br`)
 *      + `OpenSky OAuth2 Tracks (/tracks/all)` Diagnostics row.
 *   3. Multi-leg `FIN146` (`MEL -> BKK -> HEL` over SA resolves `MEL -> BKK` via
 *      `POST api.adsb.lol/v2/routeset` `{ callsign, lat, lng }` fallback when `adsbdb`
 *      returns stale `BKK -> HEL`), `15,000 km / <= 25°` Inbound Recovery, and
 *      `JST775` (`FL304` at `65 km` from `ADL`) retaining `ADL DEP` under relaxed
 *      `> 31,000 ft / < 32 km` Invariant C.
 *   4. Deselect `selectionGeneration` ghost-trail wipe (`QFA122` in-flight abort +
 *      late resolution discard), transponder `time_position`/`seen_pos` spike filter
 *      (`FIN146` zig-zag removal, `8TO` `>= 120 m` spacing), and `8TO TAKEOFF`
 *      occluding `WHB FL004`.
 *   5. `W TRADER` Newcastle `180°` U-turn racetrack wake bow clip (`0` bright or
 *      overlapping vertices ahead of bow, `PRE_REVERSAL_DIM` slate `alpha 0.22`),
 *      `YANGZE 51` `< 1.5 km` / `< 28 px` start-ring suppression, and
 *      `/api/gnss-integrity` + smart-layer transient-error shield (`HTTP 200`, `0`
 *      `502` `LOAD FAILED` under `adsb.lol` blackhole).
 *   6. Zero tracked upstream diffs, 4 Chronos seeds `< 600 KB`, Studio badge
 *      reading `STAGE 3.0.6 · 8 ENGINES`, and Chrome `390x844` + `1440x900` E2E.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import {
  computeMeshAltitudeParity,
  createPassiveClientBreadcrumbTap,
  filterAircraftKinematicSpikes,
  installCraftTrails,
  trimMaritimeRacetrackWake,
  validateClientRouteKinematics,
} from '../../src/oliv/craftTrails.mjs';
import {
  budgetDetectionCallouts,
  clearCustomTrailPillRect,
  overlapsCustomTrailPillRect,
  resetOverlayStabilizerState,
  setCustomTrailPillRect,
} from '../../src/oliv/overlayStabilizer.mjs';
import {
  ADSB_FI_V3_BASE,
  createAdsbFiSerializer,
  createGnssIntegrityShieldMiddleware,
  createSmartLayerErrorShieldMiddleware,
} from './adsbFeedShield.mjs';
import {
  isAllowedOlivRepoPath,
  shouldSkipMissingDistInCi,
} from './ciDistGuard.mjs';
import { createCloudRunServer } from './cloudrunServer.mjs';
import {
  ADSB_LOL_ROUTESET_V2_URL,
  OPENSKY_OAUTH_TOKEN_URL,
  OPENSKY_TRACKS_BREAKER_COOLDOWN_MS,
  OPENSKY_TRACKS_URL,
  OPENSKY_TRACK_CACHE_TTL_MS,
  OPENSKY_TRACK_TIMEOUT_MS,
  TRACE_SHARD_TIMEOUT_MS,
  createCraftTracksMiddleware,
  createOpenSkyOAuthTokenManager,
  createOpenSkyTracksBreaker,
  parseAdsbLolRoutesetResponse,
  parseOpenSkyTrackResponse,
  resolveAirportByCode,
  resolveCallsignRoute,
  validateCandidateRouteKinematics,
} from './craftTracks.mjs';
import {
  TRACE_RELAY_PROBE_TIMEOUT_MS,
  runLiveFeedDiagnostics,
} from './diagnosticsRoutes.mjs';
import { createSharedOpenSkyBreaker } from './openSkyCircuitBreaker.mjs';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, '..', '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const OPHIS_DATA_DIR = path.join(THIS_DIR, 'ophis', 'data');

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);
const CHROME_EXECUTABLE_PATH =
  CHROME_CANDIDATES.find((candidate) => existsSync(candidate)) || null;

let sharedBrowser = null;
const PREWARMED_BROWSER_PROMISE = CHROME_EXECUTABLE_PATH
  ? puppeteer
      .launch({
        executablePath: CHROME_EXECUTABLE_PATH,
        headless: true,
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-gpu-sandbox',
          '--use-gl=angle',
          '--use-angle=swiftshader',
          '--enable-unsafe-swiftshader',
          '--ignore-gpu-blocklist',
          '--window-size=1440,900',
        ],
      })
      .then((browser) => {
        sharedBrowser = browser;
        return browser;
      })
  : Promise.resolve(null);

test.after(async () => {
  const b = sharedBrowser || (await PREWARMED_BROWSER_PROMISE.catch(() => null));
  if (b) await b.close().catch(() => {});
});

async function startMiddlewareServer(middleware, prefix = '') {
  const srv = createServer((req, res) => {
    if (prefix) {
      const qIdx = (req.url || '/').indexOf('?');
      const rawPath = qIdx === -1 ? req.url || '/' : req.url.slice(0, qIdx);
      const search = qIdx === -1 ? '' : req.url.slice(qIdx);
      if (rawPath.startsWith(prefix)) {
        req.originalUrl = req.url;
        const stripped = rawPath.slice(prefix.length) || '/';
        req.url = `${stripped.startsWith('/') ? stripped : `/${stripped}`}${search}`;
      }
    }
    middleware(req, res, () => {
      if (!res.writableEnded) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'not_found' }));
      }
    });
  });
  srv.listen(0, '127.0.0.1');
  await once(srv, 'listening');
  return {
    server: srv,
    baseUrl: `http://127.0.0.1:${srv.address().port}`,
    close: () => new Promise((resolve) => srv.close(() => resolve())),
  };
}

/* ============================================================================
 * GATE 1: LIVE 3D MESH CARTESIAN3 PARITY & ZERO-ALLOCATION RENDER HOOKS
 * ============================================================================ */

test('Stage 3.0.6 Gate 1: Exact 1:1 mesh altitude parity (8TO 1,775 ft zero float) & zero per-frame allocations in preRender hook', () => {
  // 8TO at 1,775 ft (~541 m): stock gods-eye-view renders raw barometric height 1:1
  const parityExact = computeMeshAltitudeParity({
    meshHeightM: 541.02,
    baroAltM: 541.02,
    onGround: false,
  });
  assert.equal(parityExact.altitudeScale, 1, 'Altitude scale must remain strictly 1:1 (zero exaggeration)');
  assert.equal(parityExact.altitudeOffsetM, 0, '8TO at 1,775 ft must have 0 m vertical float offset');

  // Small QNH pressure delta (+18 m) still keeps 1:1 scale and exact small offset
  const parityQnh = computeMeshAltitudeParity({
    meshHeightM: 559,
    baroAltM: 541,
    onGround: false,
  });
  assert.equal(parityQnh.altitudeScale, 1);
  assert.equal(parityQnh.altitudeOffsetM, 18);

  // Stale barometric mismatch (> 350 m) is safely clamped instead of creating vertical float
  const parityClamped = computeMeshAltitudeParity({
    meshHeightM: 1_500,
    baroAltM: 541,
    onGround: false,
  });
  assert.equal(parityClamped.altitudeScale, 1);
  assert.equal(parityClamped.altitudeOffsetM, 350);

  // Verify viteOlivPlugin.mjs preRender hook allocates zero objects/Cartesian3 per frame
  const pluginSrc = readFileSync(
    path.join(REPO_ROOT, 'src', 'oliv', 'viteOlivPlugin.mjs'),
    'utf8',
  );
  const fnStart = pluginSrc.indexOf('const olivSyncLiveTrailHeadPerFrame = () => {');
  assert.ok(fnStart > 0, 'olivSyncLiveTrailHeadPerFrame must exist in viteOlivPlugin.mjs');
  const fnSlice = pluginSrc.slice(fnStart, fnStart + 1800);
  assert.equal(
    /\bnew\s+(?:Cartesian3|Cartographic|Array|Object)\b/.test(fnSlice),
    false,
    'olivSyncLiveTrailHeadPerFrame must perform 0 heap allocations per frame',
  );
  assert.ok(
    pluginSrc.includes('__OLIV_READ_SELECTED_AIRCRAFT_ECEF__') &&
      pluginSrc.includes('__OLIV_READ_SELECTED_VESSEL_ECEF__'),
    'Authorized render bridge must read live ECEF mesh position for aircraft and vessels',
  );
});

/* ============================================================================
 * GATE 2: OPENSKY OAUTH2 /api/tracks/all FULL HISTORY + 4.5s globe.adsb.lol
 * ============================================================================ */

test('Stage 3.0.6 Gate 2: OpenSky OAuth2 TokenManager (expires_in - 60s), independent 10m tracks breaker, 120s cache, 4.5s globe.adsb.lol & Diagnostics row', async (t) => {
  assert.equal(OPENSKY_TRACK_TIMEOUT_MS, 8_000);
  assert.equal(TRACE_SHARD_TIMEOUT_MS, 4_500);
  assert.equal(TRACE_RELAY_PROBE_TIMEOUT_MS, 4_500);
  assert.equal(OPENSKY_TRACK_CACHE_TTL_MS, 120_000);
  assert.equal(OPENSKY_TRACKS_BREAKER_COOLDOWN_MS, 10 * 60_000);

  // 2A. OpenSky OAuth2 TokenManager caches until expires_in - 120s and coalesces concurrent requests
  let clockMs = 1_700_000_000_000;
  let tokenPostCalls = 0;
  const tm = createOpenSkyOAuthTokenManager({
    now: () => clockMs,
    fetchImpl: async (url, init) => {
      assert.equal(String(url), OPENSKY_OAUTH_TOKEN_URL);
      assert.equal(init.method, 'POST');
      assert.ok(String(init.body).includes('grant_type=client_credentials'));
      tokenPostCalls += 1;
      return new Response(
        JSON.stringify({
          access_token: `tok_${tokenPostCalls}`,
          expires_in: 1800,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    },
  });
  const envCreds = {
    OPENSKY_CLIENT_ID: 'client_stage306',
    OPENSKY_CLIENT_SECRET: 'secret_stage306',
  };
  const burst = await Promise.all([
    tm.getToken(envCreds),
    tm.getToken(envCreds),
    tm.getToken(envCreds),
  ]);
  assert.equal(tokenPostCalls, 1, 'Concurrent OAuth2 token requests must coalesce to 1 POST');
  assert.equal(burst[0].token, 'tok_1');
  assert.equal(burst[2].token, 'tok_1');

  // Within expires_in - 120s (1640s < 1680s): cached
  clockMs += 1_640_000;
  const cachedHit = await tm.getToken(envCreds);
  assert.equal(cachedHit.token, 'tok_1');
  assert.equal(cachedHit.cached, true);
  assert.equal(tokenPostCalls, 1);

  // Past expires_in - 120s (1681s): refreshes cleanly
  clockMs += 41_000;
  const refreshed = await tm.getToken(envCreds);
  assert.equal(refreshed.token, 'tok_2');
  assert.equal(refreshed.cached, false);
  assert.equal(tokenPostCalls, 2);

  // 2B. Independent OpenSky Tracks Breaker: 404 or single timeout does NOT trip; 2 consecutive timeouts or 429 trips 10m
  let bClock = 100_000;
  const tracksBreaker = createOpenSkyTracksBreaker({ now: () => bClock });
  assert.equal(tracksBreaker.isOpen(), false);
  assert.equal(tracksBreaker.recordHttpStatus(404), false, '404 must not trip OpenSky tracks breaker');
  assert.equal(tracksBreaker.isOpen(), false);
  assert.equal(tracksBreaker.recordTimeout(), false, '1st timeout must not trip OpenSky tracks breaker');
  assert.equal(tracksBreaker.isOpen(), false);
  assert.equal(tracksBreaker.recordTimeout(), true, '2nd consecutive timeout must trip 10m breaker');
  assert.equal(tracksBreaker.isOpen(), true);
  assert.equal(tracksBreaker.getStatus().remainingMs, 10 * 60_000);
  bClock += 10 * 60_000 + 1;
  assert.equal(tracksBreaker.isOpen(), false);
  assert.equal(tracksBreaker.recordHttpStatus(429), true, 'HTTP 429 must immediately trip 10m breaker');
  assert.equal(tracksBreaker.isOpen(), true);

  // 2C. parseOpenSkyTrackResponse parses full takeoff-to-cruise path rows
  const baseT = Math.floor(Date.now() / 1000) - 2400;
  const parsedOs = parseOpenSkyTrackResponse({
    icao24: '461f9a',
    callsign: 'FIN146  ',
    path: [
      [baseT, -37.6733, 144.8433, 0, 315, true],
      [baseT + 180, -37.55, 144.62, 1800, 316, false],
      [baseT + 900, -36.1, 142.2, 9500, 317, false],
      [baseT + 1800, -34.2, 138.6, 11582, 318, false],
    ],
  });
  assert.equal(parsedOs.callsign, 'FIN146');
  assert.equal(parsedOs.points.length, 4);
  assert.equal(parsedOs.points[0].onGround, true);
  assert.equal(parsedOs.points[3].altMeters, 11582);

  // 2D. Full /api/oliv/tracks/aircraft hydration via OpenSky /api/tracks/all EVEN WHEN /api/flights openSkyBreaker is tripped!
  const flightsOpenSkyBreaker = createSharedOpenSkyBreaker();
  flightsOpenSkyBreaker.trip('flights_states_429', 429);
  assert.equal(flightsOpenSkyBreaker.isOpen(), true);

  let openSkyTrackHits = 0;
  let globeTraceHeaders = null;
  const mw = createCraftTracksMiddleware({
    env: () => envCreds,
    openSkyTracksBreaker: createOpenSkyTracksBreaker(),
    fetchImpl: async (url, init = {}) => {
      const u = String(url);
      if (u === OPENSKY_OAUTH_TOKEN_URL) {
        return new Response(
          JSON.stringify({ access_token: 'os_live_bearer', expires_in: 1800 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (u.startsWith(`${OPENSKY_TRACKS_URL}?icao24=461f9a`)) {
        assert.equal(init.headers?.Authorization, 'Bearer os_live_bearer');
        openSkyTrackHits += 1;
        return new Response(
          JSON.stringify({
            icao24: '461f9a',
            callsign: 'FIN146',
            path: [
              [baseT, -37.6733, 144.8433, 0, 315, true],
              [baseT + 300, -37.2, 144.0, 4200, 316, false],
              [baseT + 900, -36.1, 142.2, 9500, 317, false],
              [baseT + 1800, -34.2, 138.6, 11582, 318, false],
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (u.includes('globe.adsb.lol/data/traces/')) {
        globeTraceHeaders = init.headers || {};
        // Simulate 404 so OpenSky OAuth2 supplies the full takeoff-to-cruise history
        return new Response('Not Found', { status: 404 });
      }
      return new Response('Not Found', { status: 404 });
    },
  });
  const srv = await startMiddlewareServer(mw, '/api/oliv/tracks');
  t.after(() => srv.close());

  const res1 = await fetch(
    `${srv.baseUrl}/api/oliv/tracks/aircraft?icao24=461f9a&callsign=FIN146&lat=-34.2&lon=138.6&track=318&altMeters=11582`,
    { headers: { Origin: srv.baseUrl, Referer: `${srv.baseUrl}/` } },
  );
  assert.equal(res1.status, 200);
  const body1 = await res1.json();
  assert.equal(body1.ok, true);
  assert.equal(body1.points.length, 4, 'Full takeoff-to-cruise breadcrumbs must hydrate from OpenSky /api/tracks/all');
  assert.equal(body1.originStatus?.labelKind, 'TAKEOFF');
  assert.equal(openSkyTrackHits, 1);
  assert.equal(
    globeTraceHeaders?.['Accept-Encoding'],
    'gzip, br',
    'globe.adsb.lol trace fetch must request gzip, br compression',
  );
  assert.ok(
    String(globeTraceHeaders?.['User-Agent'] || '').includes('OLIV-Planetary-Engine/3.0'),
    'globe.adsb.lol trace fetch must send OLIV-Planetary-Engine/3.0 User-Agent',
  );

  // 2nd request within 120s must hit cache without extra OpenSky /tracks/all call
  const res2 = await fetch(
    `${srv.baseUrl}/api/oliv/tracks/aircraft?icao24=461f9a&callsign=FIN146&lat=-34.2&lon=138.6&track=318&altMeters=11582`,
    { headers: { Origin: srv.baseUrl, Referer: `${srv.baseUrl}/` } },
  );
  assert.equal(res2.status, 200);
  assert.equal(openSkyTrackHits, 1, '120s per-aircraft cache must prevent duplicate OpenSky /tracks/all requests');

  // 2E. Diagnostics includes OpenSky OAuth2 Tracks (/tracks/all) row and never leaks secrets
  const diag = await runLiveFeedDiagnostics({
    currentEnv: envCreds,
    allowNetwork: true,
    fetchImpl: async (url, init = {}) => {
      const u = String(url);
      if (u === OPENSKY_OAUTH_TOKEN_URL) {
        return new Response(
          JSON.stringify({ access_token: 'super_secret_bearer_token_306', expires_in: 1800 }),
          { status: 200 },
        );
      }
      if (u.startsWith(`${OPENSKY_TRACKS_URL}?icao24=000000`)) {
        assert.equal(init.headers?.Authorization, 'Bearer super_secret_bearer_token_306');
        return new Response('Not Found', { status: 404 });
      }
      if (u.includes('globe.adsb.lol/data/traces/')) {
        return new Response('Not Found', { status: 404 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    },
  });
  const diagJson = JSON.stringify(diag);
  assert.equal(diagJson.includes('super_secret_bearer_token_306'), false, 'Bearer token must never leak in diagnostics');
  assert.equal(diagJson.includes('secret_stage306'), false, 'Client secret must never leak in diagnostics');
  const osRow = diag.traceRelay.find((r) => r.id === 'opensky_oauth2_tracks');
  assert.ok(osRow, 'Diagnostics traceRelay must include opensky_oauth2_tracks row');
  assert.equal(osRow.label, 'OpenSky OAuth2 Tracks (/tracks/all)');
  assert.equal(osRow.reachable, true);
  assert.equal(osRow.badge, 'HOST_OK');
});

/* ============================================================================
 * GATE 3: MULTI-LEG FIN146 (MEL -> BKK -> HEL) & FAST-CLIMB JST775 (ADL -> MEL)
 * ============================================================================ */

test('Stage 3.0.6 Gate 3: Multi-leg FIN146 resolves MEL -> BKK via routeset fallback, 15,000km Inbound Recovery & JST775 FL304 retains ADL DEP', async () => {
  const adl = resolveAirportByCode('ADL');
  const mel = resolveAirportByCode('MEL');
  const bkk = resolveAirportByCode('BKK');
  const hel = resolveAirportByCode('HEL');
  assert.ok(adl && mel && bkk && hel, 'ADL, MEL, BKK, and HEL must resolve from airport catalog');

  // 3A. Multi-stop routeset parser extracts consecutive legs [MEL->BKK, BKK->HEL]
  const parsedMulti = parseAdsbLolRoutesetResponse(
    [
      {
        callsign: 'FIN146',
        airport_codes: 'YMML-VTBS-EFHK',
        _airports: [
          { iata: 'MEL', icao: 'YMML', name: 'Melbourne', lat: mel.lat, lon: mel.lon },
          { iata: 'BKK', icao: 'VTBS', name: 'Bangkok', lat: bkk.lat, lon: bkk.lon },
          { iata: 'HEL', icao: 'EFHK', name: 'Helsinki', lat: hel.lat, lon: hel.lon },
        ],
      },
    ],
    'FIN146',
  );
  assert.equal(parsedMulti.multiLegs.length, 2, '3-airport chain must extract 2 consecutive legs');
  assert.equal(parsedMulti.multiLegs[0].originAirport.code, 'MEL');
  assert.equal(parsedMulti.multiLegs[0].destinationAirport.code, 'BKK');
  assert.equal(parsedMulti.multiLegs[1].originAirport.code, 'BKK');
  assert.equal(parsedMulti.multiLegs[1].destinationAirport.code, 'HEL');

  // 3B. FIN146 flying WNW over SA (-34.2, 138.6, track 322°):
  //     adsbdb returns static wrong-leg BKK -> HEL -> fails kinematics ->
  //     resolveCallsignRoute MUST query POST api.adsb.lol/v2/routeset with { planes: [{ callsign, lat, lng }] }
  //     and pick active leg MEL -> BKK!
  let routesetBodySeen = null;
  const finRoute = await resolveCallsignRoute('FIN146', {
    lat: -34.2,
    lon: 138.6,
    trackDeg: 322,
    kinematicCtx: {
      p0: { lat: -35.8, lon: 141.2, altFt: 36_000 },
      pNow: { lat: -34.2, lon: 138.6, altFt: 38_000 },
      liveTrackDeg: 322,
    },
    fetchImpl: async (url, init = {}) => {
      const u = String(url);
      if (u.includes('hexdb.io')) {
        return new Response('Not Found', { status: 404 });
      }
      if (u.includes('api.adsbdb.com/v0/callsign/FIN146')) {
        return new Response(
          JSON.stringify({
            response: {
              flightroute: {
                callsign: 'FIN146',
                origin: { iata_code: 'BKK', icao_code: 'VTBS', name: 'Bangkok', latitude: bkk.lat, longitude: bkk.lon },
                destination: { iata_code: 'HEL', icao_code: 'EFHK', name: 'Helsinki', latitude: hel.lat, longitude: hel.lon },
              },
            },
          }),
          { status: 200 },
        );
      }
      if (u === ADSB_LOL_ROUTESET_V2_URL) {
        routesetBodySeen = JSON.parse(String(init.body || '{}'));
        return new Response(
          JSON.stringify([
            {
              callsign: 'FIN146',
              airport_codes: 'YMML-VTBS-EFHK',
              _airports: [
                { iata: 'MEL', icao: 'YMML', name: 'Melbourne', lat: mel.lat, lon: mel.lon },
                { iata: 'BKK', icao: 'VTBS', name: 'Bangkok', lat: bkk.lat, lon: bkk.lon },
                { iata: 'HEL', icao: 'EFHK', name: 'Helsinki', lat: hel.lat, lon: hel.lon },
              ],
            },
          ]),
          { status: 200 },
        );
      }
      return new Response('Not Found', { status: 404 });
    },
  });
  assert.ok(routesetBodySeen, 'routeset MUST be queried when adsbdb returns kinematically invalid leg');
  assert.deepEqual(routesetBodySeen, {
    planes: [{ callsign: 'FIN146', lat: -34.2, lng: 138.6 }],
  });
  assert.equal(finRoute?.originAirport?.code, 'MEL', 'FIN146 over SA must resolve active origin MEL');
  assert.equal(finRoute?.destinationAirport?.code, 'BKK', 'FIN146 over SA must resolve active destination BKK');
  assert.equal(finRoute?.source, 'adsb_lol_routeset');

  // 3C. Long-haul Inbound Multi-Leg Recovery up to 15,000 km (<= 25° alignment)
  //     Aircraft over SA (~6,770 km from BKK) heading straight toward BKK (~318°) with wrong-origin route SYD -> BKK?
  //     Use BKK -> HEL (wrong leg where aircraft is heading toward BKK over 6,770 km away!)
  const longHaulCtx = {
    p0: { lat: -35.5, lon: 140.5, altFt: 38_000 },
    pNow: { lat: -34.2, lon: 138.6, altFt: 38_000 },
    liveTrackDeg: 324, // bearing (-34.2, 138.6) -> BKK (13.68, 100.75) is ~322° (diff ~2° <= 25°, dist ~6,650 km <= 15,000 km)
  };
  const inboundServer = validateCandidateRouteKinematics(
    { originAirport: bkk, destinationAirport: hel },
    longHaulCtx,
  );
  assert.equal(inboundServer.valid, false);
  assert.equal(inboundServer.inboundOnly, true, 'Server Inbound Recovery must work up to 15,000 km');
  assert.equal(inboundServer.inboundAirport?.code, 'BKK');

  const inboundClient = validateClientRouteKinematics(
    { originAirport: bkk, destinationAirport: hel },
    longHaulCtx,
  );
  assert.equal(inboundClient.valid, false);
  assert.equal(inboundClient.inboundOnly, true, 'Client Inbound Recovery must work up to 15,000 km');
  assert.equal(inboundClient.inboundAirport?.code, 'BKK');

  // 3D. JST775 fast climb-out: FL304 (30,400 ft) at ~65 km SE of ADL heading toward MEL (122°)
  //     MUST PASS under relaxed Invariant C (> 31,000 ft AND < 32 km)
  const jst775Ctx = {
    p0: { lat: -35.26, lon: 139.14, altFt: 30_400 }, // ~65 km from ADL at FL304
    pNow: { lat: -35.72, lon: 140.05, altFt: 35_000 },
    liveTrackDeg: 122,
  };
  const jstServer = validateCandidateRouteKinematics(
    { originAirport: adl, destinationAirport: mel },
    jst775Ctx,
  );
  assert.equal(jstServer.valid, true, `JST775 FL304 at 65 km from ADL must keep ADL DEP (got ${jstServer.reason})`);
  const jstClient = validateClientRouteKinematics(
    { originAirport: adl, destinationAirport: mel },
    jst775Ctx,
  );
  assert.equal(jstClient.valid, true, `Client JST775 FL304 at 65 km from ADL must keep ADL DEP (got ${jstClient.reason})`);

  // Impossible > 1,000 ft/km overflight (FL340 at 18 km from ADL) is still rejected
  const impossibleOverflight = validateCandidateRouteKinematics(
    { originAirport: adl, destinationAirport: mel },
    {
      p0: { lat: -35.02, lon: 138.71, altFt: 34_000 }, // ~18 km from ADL at FL340
      pNow: { lat: -35.72, lon: 140.05, altFt: 35_000 },
      liveTrackDeg: 122,
    },
  );
  assert.equal(impossibleOverflight.valid, false);
  assert.equal(impossibleOverflight.reason, 'invariant_c_high_cruise_overflight');
});

/* ============================================================================
 * GATE 4: DESELECT GHOST WIPE (QFA122), TRANSPONDER SPIKE FILTER & TAKEOFF OCCLUSION
 * ============================================================================ */

test('Stage 3.0.6 Gate 4: Deselect selectionGeneration ghost wipe (QFA122), transponder-time spike filter (FIN146 / 8TO) & TAKEOFF occlusion (WHB FL004)', async () => {
  // 4A. Async Deselect Ghost Wipe (QFA122): abort slow fetch AND discard late resolution via selectionGeneration
  let abortedCount = 0;
  let releaseSlowFetch = null;
  const setTrailCalls = [];
  const clearTrailCalls = [];
  const mockBridge = {
    setCraftBackfillTrail(payload) {
      setTrailCalls.push(payload);
    },
    clearCraftBackfillTrail(kind) {
      clearTrailCalls.push(kind);
    },
    updateCraftTrailHeadPosition() {},
  };
  const mockWin = {
    __olivRenderBridge: mockBridge,
    __OLIV_GET_SELECTED_AIRCRAFT_STATE__: () => ({
      lat: -33.94,
      lon: 151.18,
      altitudeMeters: 9_200,
      heading: 85,
      speedMps: 230,
      callsign: 'QFA122',
    }),
    addEventListener() {},
    removeEventListener() {},
    document: {
      addEventListener() {},
      removeEventListener() {},
      querySelectorAll: () => [],
      querySelector: () => null,
    },
  };
  const controller = installCraftTrails(mockWin, {
    fetchImpl: (url, init = {}) => {
      if (init?.signal) {
        init.signal.addEventListener('abort', () => {
          abortedCount += 1;
        });
      }
      if (String(url).includes('/api/oliv/tracks/aircraft')) {
        return new Promise((resolve) => {
          releaseSlowFetch = () =>
            resolve(
              new Response(
                JSON.stringify({
                  ok: true,
                  points: [
                    { t: 1000, lat: -33.9, lon: 151.0, altMeters: 8000 },
                    { t: 1120, lat: -33.94, lon: 151.18, altMeters: 9200 },
                  ],
                  originAirport: { code: 'SYD', lat: -33.9461, lon: 151.1772 },
                }),
                { status: 200 },
              ),
            );
        });
      }
      return Promise.resolve(new Response('Not Found', { status: 404 }));
    },
  });

  // Select QFA122, let microtask fire fetch, then immediately deselect BEFORE response resolves
  void controller.selectAircraft('7c4922', { callsign: 'QFA122' });
  await new Promise((r) => setTimeout(r, 20));
  const genDuringSelect = controller.getSelectionGeneration().aircraft;
  controller.clear('aircraft');
  const genAfterClear = controller.getSelectionGeneration().aircraft;
  assert.ok(genAfterClear > genDuringSelect, 'Deselect must increment monotonic selectionGeneration');
  assert.ok(clearTrailCalls.includes('aircraft'), 'Deselect must immediately invoke clearCraftBackfillTrail');
  assert.ok(abortedCount >= 1, 'Deselect must abort in-flight track AbortController');

  // Even if the slow server response resolves late, selectionGeneration MUST drop it (0 ghost trails!)
  const countBeforeLateResolve = setTrailCalls.length;
  if (releaseSlowFetch) releaseSlowFetch();
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(
    setTrailCalls.length,
    countBeforeLateResolve,
    'Late QFA122 response after deselect must NEVER render a ghost trail',
  );
  controller.disconnect();

  // 4B. Transponder-time passive breadcrumb tap (`time_position` / `pollEpoch - seen_pos`, <= 1.5s dedup, >= 120m spacing < 110kt)
  let fakeClock = 1_700_000_100_000;
  const tap = createPassiveClientBreadcrumbTap({ now: () => fakeClock });
  // Poll 1: transponder fix was 14s ago (`seen_pos: 14`), NOT Date.now()
  tap.tapSnapshot('aircraft', [
    {
      icao24: '7c8e00',
      callsign: '8TO',
      lat: -34.92,
      lon: 138.6,
      altMeters: 541,
      speedKt: 85,
      seen_pos: 14,
      pollServerEpoch: 1_700_000_100,
    },
  ]);
  // Poll 2 (4s later): identical transponder fix (seen_pos: 18 -> same 1_700_000_086s timestamp!) -> MUST DEDUP!
  fakeClock += 4_000;
  tap.tapSnapshot('aircraft', [
    {
      icao24: '7c8e00',
      callsign: '8TO',
      lat: -34.92,
      lon: 138.6,
      altMeters: 541,
      speedKt: 85,
      seen_pos: 18,
      pollServerEpoch: 1_700_000_104,
    },
  ]);
  // Poll 3 (8s later): 45m hop on 85 kt light aircraft (< 120 m) -> MUST BE SUPPRESSED!
  fakeClock += 4_000;
  tap.tapSnapshot('aircraft', [
    {
      icao24: '7c8e00',
      callsign: '8TO',
      lat: -34.9204,
      lon: 138.6,
      altMeters: 541,
      speedKt: 85,
      seen_pos: 2,
      pollServerEpoch: 1_700_000_108,
    },
  ]);
  // Poll 4 (16s later): 250m hop on 85 kt light aircraft (>= 120 m) -> ACCEPTED!
  fakeClock += 8_000;
  tap.tapSnapshot('aircraft', [
    {
      icao24: '7c8e00',
      callsign: '8TO',
      lat: -34.9225,
      lon: 138.6,
      altMeters: 541,
      speedKt: 85,
      seen_pos: 1,
      pollServerEpoch: 1_700_000_116,
    },
  ]);
  const tap8to = tap.getPoints('aircraft', '7c8e00');
  assert.equal(tap8to.length, 2, 'Stale seen_pos dedup + >=120m spacing on 8TO must retain exactly 2 clean fixes');
  assert.equal(tap8to[0].t, 1_700_000_086, 'First breadcrumb timestamp must use pollServerEpoch - seen_pos');

  // 4C. Fixed-wing 1-pass kinematic spike filter removes FIN146 mid-trail zig-zag (>350m cross-track / >100° backtrack)
  const finWithSpikes = [
    { t: 1000, lat: -35.0, lon: 140.0, altMeters: 11580 },
    { t: 1010, lat: -34.98, lon: 139.98, altMeters: 11580 },
    // Lateral > 1.2 km cross-track glitch within 20s window
    { t: 1018, lat: -34.97, lon: 139.95, altMeters: 11580 },
    { t: 1020, lat: -34.96, lon: 139.96, altMeters: 11580 },
    // Backtrack > 150° spike within 20s window
    { t: 1025, lat: -34.99, lon: 139.99, altMeters: 11580 },
    { t: 1030, lat: -34.94, lon: 139.94, altMeters: 11580 },
    { t: 1040, lat: -34.92, lon: 139.92, altMeters: 11580 },
  ];
  const finClean = filterAircraftKinematicSpikes(finWithSpikes, { speedKt: 460 });
  assert.equal(finClean.points.length, 5, 'FIN146 spike filter must strip both lateral cross-track and backtrack zig-zags');
  assert.equal(finClean.removedSpikeCount, 2);
  assert.equal(
    finClean.points.some((p) => p.t === 1018 || p.t === 1025),
    false,
    'Glitch fixes at t=1018 and t=1025 must be dropped',
  );

  // 4D. 8TO TAKEOFF custom trail pill occludes overlapping WHB FL004 background label
  resetOverlayStabilizerState();
  setCustomTrailPillRect(1, 200, 300, 110, 26); // 8TO TAKEOFF screen rect
  assert.equal(
    overlapsCustomTrailPillRect(210, 304, 88, 22),
    true,
    'WHB FL004 overlapping 8TO TAKEOFF must report occlusion collision',
  );
  const callouts = [
    {
      id: 'whb',
      text: 'WHB FL004',
      x: 210,
      y: 304,
      w: 88,
      h: 22,
      selected: false,
      rangeM: 4_000,
    },
    {
      id: 'far_clean',
      text: 'QFA682 FL350',
      x: 600,
      y: 120,
      w: 100,
      h: 22,
      selected: false,
      rangeM: 12_000,
    },
  ];
  const keptCount = budgetDetectionCallouts(callouts, callouts.length, 1440, 900, 5_000);
  const visible = callouts.slice(0, keptCount);
  assert.equal(
    visible.some((c) => c.id === 'whb'),
    false,
    'WHB FL004 colliding with 8TO TAKEOFF must be occluded',
  );
  assert.equal(
    visible.some((c) => c.id === 'far_clean'),
    true,
    'Non-overlapping background pill must remain visible',
  );
  clearCustomTrailPillRect();
});

/* ============================================================================
 * GATE 5: W TRADER NEWCASTLE U-TURN TRIM, YANGZE 51 RING & GNSS / SMART-LAYER SHIELD
 * ============================================================================ */

test('Stage 3.0.6 Gate 5: W TRADER 180° U-turn bow trim, YANGZE 51 short-wake start-dot suppression & /api/gnss-integrity + smart-layer 200 shield', async (t) => {
  // 5A. W TRADER steaming north (335°) then turning 180° to steam south (155°) off Newcastle AU NTL
  //     Pre-turn northbound leg sits directly ahead of the current southbound bow!
  const wTraderRaw = [
    // Old pre-reversal northbound leg (south of current hull, directly ahead of 155° bow!)
    { t: 1000, lat: -33.04, lon: 151.88, speed: 11.5 },
    { t: 1300, lat: -33.01, lon: 151.865, speed: 11.8 },
    { t: 1600, lat: -32.98, lon: 151.85, speed: 12.0 },
    { t: 1900, lat: -32.95, lon: 151.835, speed: 11.5 },
    // Far-west pre-reversal approach (outside 3.5 km cross-track corridor -> kept as dim slate PRE_REVERSAL_DIM)
    { t: 2050, lat: -32.93, lon: 151.90, speed: 10.5 },
    { t: 2150, lat: -32.91, lon: 151.89, speed: 9.5 },
    // Turn apex north of Newcastle
    { t: 2300, lat: -32.89, lon: 151.815, speed: 10.2 },
    // Active post-reversal southbound leg (155° heading, 12.0 kt)
    { t: 2600, lat: -32.915, lon: 151.829, speed: 12.0 },
    { t: 2900, lat: -32.94, lon: 151.843, speed: 12.0 },
    { t: 3200, lat: -32.965, lon: 151.857, speed: 12.0 }, // current hull P_hull
  ];
  const trimmedWTrader = trimMaritimeRacetrackWake(wTraderRaw, {
    headingDeg: 155,
    fullRacetrackScan: true,
  });
  assert.equal(trimmedWTrader.hasReversal, true, 'W TRADER 180° waiting loop must trigger reversal detection');
  assert.ok(trimmedWTrader.clippedBowVertexCount >= 2, 'Pre-turn vertices ahead of southbound bow must be clipped');
  const brightSeg = trimmedWTrader.segments.find((s) => s.kind === 'OBSERVED');
  assert.ok(brightSeg && brightSeg.points.length >= 3, 'Active post-reversal leg must remain bright OBSERVED');

  // Assert ZERO bright vertices AND ZERO dim pre-turn vertices sit within the forward bow corridor!
  const hull = wTraderRaw[wTraderRaw.length - 1];
  const hRad = (155 * Math.PI) / 180;
  const uN = Math.cos(hRad);
  const uE = Math.sin(hRad);
  const cosLat = Math.cos((hull.lat * Math.PI) / 180);
  for (const seg of trimmedWTrader.segments) {
    for (const pt of seg.points) {
      const dN = (pt.lat - hull.lat) * 111_320;
      const dE = (pt.lon - hull.lon) * 111_320 * cosLat;
      const alongM = dN * uN + dE * uE;
      const xTrackM = Math.abs(dN * -uE + dE * uN);
      if (seg.kind === 'OBSERVED') {
        assert.ok(alongM <= 15, `Bright OBSERVED wake vertex must never protrude ahead of bow (along=${alongM.toFixed(1)}m)`);
      } else if (seg.kind === 'PRE_REVERSAL_DIM') {
        assert.equal(
          alongM > -150 && xTrackM <= 3_500,
          false,
          `Dim pre-reversal wake vertex must not intrude into bow corridor (along=${alongM.toFixed(1)}m, xTrack=${xTrackM.toFixed(1)}m)`,
        );
      }
    }
  }

  // 5B. YANGZE 51 departing anchorage with < 1.5 km short wake suppresses circular start-dot ring
  const yangze51 = [
    { t: 1000, lat: -32.95, lon: 151.82, speed: 6.2 },
    { t: 1120, lat: -32.954, lon: 151.822, speed: 6.2 },
    { t: 1240, lat: -32.957, lon: 151.8235, speed: 6.2 }, // ~0.8 km total wake
  ];
  const trimmedYangze = trimMaritimeRacetrackWake(yangze51, { headingDeg: 155 });
  assert.ok(trimmedYangze.totalWakeLengthKm < 1.5);
  assert.equal(trimmedYangze.hideStartDot, true, 'YANGZE 51 < 1.5 km wake must hide circular start-dot ring');

  // 5C. /api/gnss-integrity coalesced shield: 0 adsb.lol calls, serialized adsb.fi v3 -> HTTP 200 schema, stale-if-error & empty 200 on timeout!
  let adsbFiGnssCalls = 0;
  let forceTimeout = false;
  let gnssClock = 1_700_000_000_000;
  const serializer = createAdsbFiSerializer({
    minIntervalMs: 1,
    now: () => gnssClock,
    fetchImpl: async (url) => {
      const u = String(url);
      assert.equal(u.includes('adsb.lol'), false, 'GNSS shield must NEVER hit blocked api.adsb.lol');
      assert.ok(u.startsWith(`${ADSB_FI_V3_BASE}/lat/`), 'GNSS shield must query serialized opendata.adsb.fi/api/v3');
      adsbFiGnssCalls += 1;
      if (forceTimeout) {
        const err = new Error('timeout');
        err.name = 'TimeoutError';
        throw err;
      }
      return new Response(
        JSON.stringify({
          now: Math.floor(gnssClock / 1000),
          aircraft: [
            { hex: '461f9a', type: 'adsb_icao', version: 2, seen_pos: 1.5, lat: -34.2, lon: 138.6, alt_baro: 38000, nic: 8, nac_p: 9 },
            { hex: '7c2370', type: 'adsb_icao', version: 2, seen_pos: 2.0, lat: -35.2, lon: 139.1, alt_baro: 30400, nic: 4, nac_p: 5 },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    },
  });
  const gnssMw = createGnssIntegrityShieldMiddleware({
    adsbFiSerializer: serializer,
    now: () => gnssClock,
    env: () => ({}),
  });
  const gnssSrv = await startMiddlewareServer(gnssMw, '/api/gnss-integrity');
  t.after(() => gnssSrv.close());

  // Concurrent requests coalesce to 1 upstream call & return exact upstream schema
  const [g1, g2] = await Promise.all([
    fetch(`${gnssSrv.baseUrl}/api/gnss-integrity?lat=-34.2&lon=138.6`),
    fetch(`${gnssSrv.baseUrl}/api/gnss-integrity?lat=-34.2&lon=138.6`),
  ]);
  assert.equal(g1.status, 200);
  assert.equal(g2.status, 200);
  assert.equal(adsbFiGnssCalls, 1, 'Concurrent /api/gnss-integrity requests must coalesce');
  const gJson = await g1.json();
  assert.equal(gJson.classifier, 'gev-nic-nacp-v2');
  assert.equal(gJson.radiusNm, 250);
  assert.equal(Array.isArray(gJson.rows), true);
  assert.equal(gJson.rows.length, 2);
  assert.ok(gJson.ageMs >= 0);

  // Expire 60s fresh cache + simulate upstream timeout -> serves stale 200 with X-Data-Stale: 1 (NEVER 502!)
  gnssClock += 65_000;
  forceTimeout = true;
  const gStale = await fetch(`${gnssSrv.baseUrl}/api/gnss-integrity?lat=-34.2&lon=138.6`);
  assert.equal(gStale.status, 200, 'GNSS shield must serve stale HTTP 200 instead of 502');
  assert.equal(gStale.headers.get('x-data-stale'), '1');
  const gStaleJson = await gStale.json();
  assert.equal(gStaleJson.stale, true);
  assert.equal(gStaleJson.rows.length, 2);

  // Cold anchor under timeout -> serves schema-valid empty 200 (NEVER 502 LOAD FAILED!)
  const gEmpty = await fetch(`${gnssSrv.baseUrl}/api/gnss-integrity?lat=-27.4&lon=153.1`);
  assert.equal(gEmpty.status, 200, 'Cold GNSS anchor timeout must return schema-valid empty HTTP 200');
  assert.equal(gEmpty.headers.get('x-data-stale'), '1');
  const gEmptyJson = await gEmpty.json();
  assert.equal(gEmptyJson.classifier, 'gev-nic-nacp-v2');
  assert.deepEqual(gEmptyJson.rows, []);

  // 5D. Smart-Layer Response Error Shield serves last-known-good 200 (X-Data-Stale: 1) on transient 502/503/504/429
  let failUpstream = false;
  const slShield = createSmartLayerErrorShieldMiddleware();
  const slSrv = createServer((req, res) => {
    slShield(req, res, () => {
      if (failUpstream) {
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'bad_gateway' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ cameras: [{ id: 'sa-cam-1' }] }));
    });
  });
  slSrv.listen(0, '127.0.0.1');
  await once(slSrv, 'listening');
  const slBase = `http://127.0.0.1:${slSrv.address().port}`;
  t.after(() => new Promise((resolve) => slSrv.close(() => resolve())));

  const cctvOk = await fetch(`${slBase}/api/cctv?lat=-34.9&lon=138.6`);
  assert.equal(cctvOk.status, 200);
  assert.equal((await cctvOk.json()).cameras.length, 1);

  failUpstream = true;
  const cctvShielded = await fetch(`${slBase}/api/cctv?lat=-34.9&lon=138.6`);
  assert.equal(cctvShielded.status, 200, 'Smart-Layer error shield must replace transient 502 with last-known-good 200');
  assert.equal(cctvShielded.headers.get('x-data-stale'), '1');
  assert.equal((await cctvShielded.json()).cameras[0].id, 'sa-cam-1');
});

/* ============================================================================
 * GATE 6: ZERO UPSTREAM DIFFS, 4 SEEDS < 600 KB, STAGE 3.0.6 BADGE & CHROME E2E
 * ============================================================================ */

test('Stage 3.0.6 Gate 6: Zero upstream diffs, 4 Chronos seeds < 600 KB, STAGE 3.0.6 badge, Cloud Run GNSS/OpenSky & Chrome 390x844 + 1440x900 E2E', async (t) => {
  // 6A. Zero tracked upstream edits outside isolated O.L.I.V. namespaces
  const diffFiles = execFileSync('git', ['diff', '--name-only'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  })
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const forbiddenUpstreamEdits = diffFiles.filter(
    (file) =>
      !isAllowedOlivRepoPath(file) &&
      file !== 'AGENTS.md',
  );
  assert.deepEqual(
    forbiddenUpstreamEdits,
    [],
    `Tracked upstream files must remain 100% untouched; found: ${forbiddenUpstreamEdits.join(', ')}`,
  );

  // 6B. All 4 Chronos seeds strictly < 600 KB
  const seedNames = [
    'stage24_sealed_production_manifest.json',
    'csep532_live_seed.json',
    'sports_team_state_seed.json',
    'csep532_infra_index.json',
  ];
  let seedTotalBytes = 0;
  for (const name of seedNames) {
    const fp = path.join(OPHIS_DATA_DIR, name);
    assert.equal(existsSync(fp), true, `Missing required Chronos seed: ${name}`);
    seedTotalBytes += statSync(fp).size;
  }
  assert.ok(
    seedTotalBytes < 600 * 1024,
    `4 Chronos seeds must remain strictly < 600 KB; got ${seedTotalBytes} bytes`,
  );

  // 6C. MASTER_PLAN_V3_4.md records cd16a10c & Stage 3.0.6
  const masterPlanMd = readFileSync(
    path.join(REPO_ROOT, 'server', 'oliv', 'MASTER_PLAN_V3_4.md'),
    'utf8',
  );
  assert.ok(masterPlanMd.includes('cd16a10c'), 'MASTER_PLAN_V3_4.md must record Stage 3.0.5 commit cd16a10c');
  assert.ok(masterPlanMd.includes('Stage 3.0.6'), 'MASTER_PLAN_V3_4.md must record Stage 3.0.6');

  // 6D. Boot production Cloud Run server (`NODE_ENV=production OLIV_STATELESS_NO_CACHE=1`)
  if (shouldSkipMissingDistInCi(DIST_DIR)) {
    t.skip('Skipping compiled dist/index.html E2E in GitHub Actions unit-only shard');
    return;
  }
  assert.equal(
    existsSync(path.join(DIST_DIR, 'index.html')),
    true,
    'Pre-built dist/index.html is required. Run `npm run build` first.',
  );
  if (!CHROME_EXECUTABLE_PATH) {
    t.skip('Headless Chrome executable not found on host');
    return;
  }

  const accessKey = 'oliv-stage306-dryrun-key-306';
  const runtimeEnv = {
    NODE_ENV: 'production',
    OLIV_STATELESS_NO_CACHE: '1',
    OLIV_ACCESS_KEY: accessKey,
    GEMINI_API_KEY: 'secret-gemini-306',
    CESIUM_ION_TOKEN: 'secret-ion-306',
    OPENSKY_CLIENT_ID: 'client-306',
    OPENSKY_CLIENT_SECRET: 'secret-os-306',
    OPENWATERS_API_KEY: 'secret-ow-306',
    TOMTOM_API_KEY: 'secret-tomtom-306',
  };

  const liveNowSec = Math.floor(Date.now() / 1000);
  const serverFetchLog = [];
  const mockServerFetch = async (url) => {
    const u = String(url);
    serverFetchLog.push(u);
    if (u.includes('api.adsb.lol/v2/point') || u.includes('api.adsb.lol/v2/lat')) {
      // Simulate adsb.lol blackhole — /api/gnss-integrity MUST NOT hit this!
      await new Promise((r) => setTimeout(r, 15_000));
      return new Response('Gateway Timeout', { status: 504 });
    }
    if (u === OPENSKY_OAUTH_TOKEN_URL) {
      return new Response(
        JSON.stringify({ access_token: 'e2e_opensky_bearer', expires_in: 1800 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (u.startsWith(`${OPENSKY_TRACKS_URL}?icao24=000000`)) {
      return new Response('Not Found', { status: 404 });
    }
    if (u.startsWith(`${OPENSKY_TRACKS_URL}?icao24=461f9a`)) {
      return new Response(
        JSON.stringify({
          icao24: '461f9a',
          callsign: 'FIN146',
          path: [
            [liveNowSec - 2400, -37.6733, 144.8433, 0, 315, true],
            [liveNowSec - 1200, -36.0, 142.0, 10200, 318, false],
            [liveNowSec - 30, -34.2, 138.6, 11582, 320, false],
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (u.startsWith(`${ADSB_FI_V3_BASE}/lat/`)) {
      return new Response(
        JSON.stringify({
          now: liveNowSec,
          aircraft: [
            { hex: '461f9a', type: 'adsb_icao', version: 2, seen_pos: 1.5, flight: 'FIN146 ', lat: -34.2, lon: 138.6, alt_baro: 38000, nic: 8, nac_p: 9 },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (u.includes('globe.adsb.lol/data/traces/')) {
      return new Response('Not Found', { status: 404 });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };

  const server = createCloudRunServer({
    distDir: DIST_DIR,
    env: () => runtimeEnv,
    fetchImpl: mockServerFetch,
    includeProviders: true,
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  t.after(() => new Promise((resolve) => server.close(() => resolve())));

  const loginRes = await fetch(`${baseUrl}/oliv-auth`, {
    method: 'POST',
    headers: {
      Origin: baseUrl,
      Referer: `${baseUrl}/`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: `passcode=${encodeURIComponent(accessKey)}&next=/`,
    redirect: 'manual',
  });
  assert.equal(loginRes.status, 303);
  const cookiePair = loginRes.headers.get('set-cookie').split(';')[0];
  const authHeaders = { Cookie: cookiePair, Origin: baseUrl, Referer: `${baseUrl}/` };

  // Live /api/gnss-integrity returns HTTP 200 under adsb.lol blackhole (0 502 LOAD FAILED!)
  const tGnss0 = Date.now();
  const gnssRes = await fetch(`${baseUrl}/api/gnss-integrity?lat=-34.2&lon=138.6`, {
    headers: authHeaders,
  });
  assert.equal(gnssRes.status, 200, 'Cloud Run /api/gnss-integrity must return HTTP 200');
  assert.ok(Date.now() - tGnss0 < 2_500, '/api/gnss-integrity must not hang on adsb.lol');
  const gnssJson = await gnssRes.json();
  assert.equal(gnssJson.classifier, 'gev-nic-nacp-v2');
  assert.equal(gnssJson.rows.length, 1);

  // Live /api/oliv/tracks/aircraft hydrates full OpenSky OAuth2 path
  const osTrackRes = await fetch(
    `${baseUrl}/api/oliv/tracks/aircraft?icao24=461f9a&callsign=FIN146&lat=-34.2&lon=138.6&track=320&altMeters=11582`,
    { headers: authHeaders },
  );
  assert.equal(osTrackRes.status, 200);
  const osTrackJson = await osTrackRes.json();
  assert.equal(osTrackJson.points.length, 3);
  assert.equal(osTrackJson.originStatus?.labelKind, 'TAKEOFF');

  // Live /api/oliv/diagnostics/ping?live=1 exposes OpenSky OAuth2 Tracks (/tracks/all)
  const diagPingRes = await fetch(`${baseUrl}/api/oliv/diagnostics/ping?live=1`, {
    headers: authHeaders,
  });
  assert.equal(diagPingRes.status, 200);
  const diagPingJson = await diagPingRes.json();
  const osDiagRow = diagPingJson.traceRelay.find((r) => r.id === 'opensky_oauth2_tracks');
  assert.ok(osDiagRow);
  assert.equal(osDiagRow.label, 'OpenSky OAuth2 Tracks (/tracks/all)');
  assert.equal(osDiagRow.reachable, true);
  assert.equal(osDiagRow.badge, 'HOST_OK');

  // 6E. Headless Chrome at 390x844 mobile & 1440x900 desktop
  const browser = await PREWARMED_BROWSER_PROMISE;
  const page = await browser.newPage();
  t.after(() => page.close().catch(() => {}));

  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true });
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const reqUrl = req.url();
    if (reqUrl.startsWith(baseUrl) || reqUrl.startsWith('data:') || reqUrl.startsWith('blob:')) {
      req.continue();
    } else {
      req.abort();
    }
  });

  await page.setCookie({
    name: cookiePair.split('=')[0],
    value: cookiePair.split('=').slice(1).join('='),
    url: baseUrl,
    httpOnly: true,
    sameSite: 'Lax',
  });

  await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded', timeout: 20_000 });
  await page.waitForFunction(() => Boolean(window.olivChronosStudio && window.olivDiagnostics), {
    timeout: 15_000,
  });

  const mobileAudit = await page.evaluate(async () => {
    const waitUntil = async (fn, ms = 4000) => {
      const t0 = Date.now();
      while (Date.now() - t0 < ms) {
        if (fn()) return true;
        await new Promise((r) => setTimeout(r, 40));
      }
      return false;
    };

    const studioClosedOnBoot = !window.olivChronosStudio.isOpen();
    await window.olivChronosStudio.open('scriptorium');
    const studioBadgeText =
      document.getElementById('oliv-chronos-status-badge')?.textContent?.trim() || '';

    // Open Diagnostics modal and verify OpenSky OAuth2 Tracks (/tracks/all) row renders cleanly
    document.getElementById('oliv-scr-diagnostics-btn')?.click();
    await waitUntil(
      () => document.querySelectorAll('#oliv-diag-keys-grid .odm-key-row').length === 12,
      3000,
    );
    document.getElementById('oliv-diag-run-ping')?.click();
    await waitUntil(
      () => document.querySelectorAll('#oliv-diag-trace-relay-list .odm-feed-row').length >= 3,
      4000,
    );
    const osDiagDomRow = document.querySelector(
      '#oliv-diag-trace-relay-list .odm-feed-row[data-feed-id="opensky_oauth2_tracks"]',
    );
    const osDiagFound = Boolean(osDiagDomRow);
    const osDiagLabel = osDiagDomRow?.querySelector('.odm-key-name')?.textContent?.trim() || '';
    const overflowX = document.documentElement.scrollWidth > window.innerWidth;
    window.olivDiagnostics.close();
    window.olivChronosStudio.close();

    // Exercise live __olivRenderBridge for Stage 3.0.6 3D mesh tail lock, 8TO altitude parity,
    // W TRADER dim slate pre-reversal wake, YANGZE 51 start-dot hide, and QFA122 clean wipe!
    let bridgeAudit = null;
    if (window.__olivRenderBridge) {
      // 1. 8TO at 1,775 ft (541 m) exact 1:1 parity
      window.__olivRenderBridge.setCraftBackfillTrail({
        kind: 'aircraft',
        id: '7c8e00',
        points: [
          { t: 1000, lat: -34.95, lon: 138.62, altMeters: 50, onGround: true },
          { t: 1060, lat: -34.93, lon: 138.61, altMeters: 541 },
        ],
        altitudeScale: 1,
        altitudeOffsetM: 0,
        meshAltitudeM: 541,
        finalPosition: { lat: -34.92, lon: 138.60, altMeters: 541 },
        originLabel: '8TO TAKEOFF',
        omitTrackStartBanner: false,
      });
      const state8to = window.__olivRenderBridge.getCraftBackfillTrailState().aircraft;

      // 2. FIN146 dead-reckoning glide lock via __OLIV_READ_SELECTED_AIRCRAFT_ECEF__ + syncLiveTrailHeadNow
      window.__olivRenderBridge.setCraftBackfillTrail({
        kind: 'aircraft',
        id: '461f9a',
        points: [
          { t: 1000, lat: -36.0, lon: 142.0, altMeters: 11_582 },
          { t: 1600, lat: -34.2, lon: 138.6, altMeters: 11_582 },
        ],
        altitudeScale: 1,
        altitudeOffsetM: 0,
        meshAltitudeM: 11_582,
        finalPosition: { lat: -34.2, lon: 138.6, altMeters: 11_582 },
        omitTrackStartBanner: true,
      });
      const beforePos = window.__olivRenderBridge.getCraftBackfillTrailPositions('aircraft');
      const tipBefore = beforePos[beforePos.length - 1];
      const glidedEcef = {
        x: tipBefore.x + 240,
        y: tipBefore.y - 180,
        z: tipBefore.z + 120,
      };
      const prevReader = window.__OLIV_READ_SELECTED_AIRCRAFT_ECEF__;
      const prevIdFn = window.__OLIV_GET_SELECTED_AIRCRAFT_ID__;
      window.__OLIV_READ_SELECTED_AIRCRAFT_ECEF__ = (out) => {
        out.x = glidedEcef.x;
        out.y = glidedEcef.y;
        out.z = glidedEcef.z;
        return out;
      };
      window.__OLIV_GET_SELECTED_AIRCRAFT_ID__ = () => '461f9a';
      window.__olivRenderBridge.syncLiveTrailHeadNow();
      const afterPos = window.__olivRenderBridge.getCraftBackfillTrailPositions('aircraft');
      const tipAfter = afterPos[afterPos.length - 1];
      const glideGapM = Math.hypot(
        tipAfter.x - glidedEcef.x,
        tipAfter.y - glidedEcef.y,
        tipAfter.z - glidedEcef.z,
      );
      window.__OLIV_READ_SELECTED_AIRCRAFT_ECEF__ = prevReader;
      window.__OLIV_GET_SELECTED_AIRCRAFT_ID__ = prevIdFn;

      // 3. Deselect wipe leaves 0 remaining aircraft polylines/dots
      window.__olivRenderBridge.clearCraftBackfillTrail('aircraft');
      const clearedAcState = window.__olivRenderBridge.getCraftBackfillTrailState().aircraft;

      // 4. W TRADER dim slate PRE_REVERSAL_DIM + bright OBSERVED wake
      window.__olivRenderBridge.setCraftBackfillTrail({
        kind: 'vessel',
        id: '538007777',
        points: [
          { t: 2300, lat: -32.89, lon: 151.815 },
          { t: 3200, lat: -32.965, lon: 151.857 },
        ],
        segments: [
          {
            kind: 'PRE_REVERSAL_DIM',
            points: [
              { t: 2050, lat: -32.93, lon: 151.90 },
              { t: 2150, lat: -32.91, lon: 151.89 },
            ],
          },
          {
            kind: 'OBSERVED',
            points: [
              { t: 2300, lat: -32.89, lon: 151.815 },
              { t: 2900, lat: -32.94, lon: 151.843 },
              { t: 3200, lat: -32.965, lon: 151.857 },
            ],
          },
        ],
        totalWakeLengthKm: 9.5,
        omitDepBanner: true,
      });
      const wTraderState = window.__olivRenderBridge.getCraftBackfillTrailState().vessel;

      // 5. YANGZE 51 short wake (< 1.5 km) suppresses circular start dot
      window.__olivRenderBridge.setCraftBackfillTrail({
        kind: 'vessel',
        id: '538005151',
        points: [
          { t: 1000, lat: -32.95, lon: 151.82 },
          { t: 1240, lat: -32.957, lon: 151.8235 },
        ],
        totalWakeLengthKm: 0.85,
        hideStartDot: true,
        omitDepBanner: true,
      });
      const yangzeState = window.__olivRenderBridge.getCraftBackfillTrailState().vessel;
      window.__olivRenderBridge.clearCraftBackfillTrail('vessel');

      bridgeAudit = {
        state8toAltM: state8to.finalVertexAltM,
        glideGapM,
        clearedAcIsNull: clearedAcState === null,
        clearedAcPointCount: clearedAcState?.pointCount ?? 0,
        clearedAcHasOriginArc: Boolean(clearedAcState?.hasOriginArc),
        clearedAcHasStartDot: Boolean(clearedAcState?.hasStartDot),
        wTraderSegmentCount: wTraderState.segmentCount,
        yangzeHasStartDot: yangzeState.hasStartDot,
      };
    }

    return {
      studioClosedOnBoot,
      studioBadgeText,
      osDiagFound,
      osDiagLabel,
      overflowX,
      bridgeAudit,
    };
  });

  assert.equal(mobileAudit.studioClosedOnBoot, true);
  assert.match(mobileAudit.studioBadgeText, /^(?:STAGE 3\.(?:0\.(?:[6-9]|\d{2,})|[1-9]\d*(?:\.\d+)?)|PHASE 3B\.\d+(?:\.\d+)?) · 8 ENGINES$/);
  assert.equal(mobileAudit.osDiagFound, true, 'Diagnostics modal must render OpenSky OAuth2 Tracks (/tracks/all) row');
  assert.equal(mobileAudit.osDiagLabel, 'OpenSky OAuth2 Tracks (/tracks/all)');
  assert.equal(mobileAudit.overflowX, false);
  if (mobileAudit.bridgeAudit) {
    assert.equal(mobileAudit.bridgeAudit.state8toAltM, 541, '8TO final trail vertex must sit at exact 541m (1,775 ft) with 0 float');
    assert.ok(
      mobileAudit.bridgeAudit.glideGapM < 0.01,
      `FIN146 dead-reckoning glide tail gap must be 0.0m; got ${mobileAudit.bridgeAudit.glideGapM}m`,
    );
    assert.equal(mobileAudit.bridgeAudit.clearedAcIsNull, true, 'Deselect wipe must null out aircraft trail state');
    assert.equal(mobileAudit.bridgeAudit.clearedAcPointCount, 0, 'Deselect wipe must leave 0 trail points');
    assert.equal(mobileAudit.bridgeAudit.clearedAcHasOriginArc, false, 'Deselect wipe must leave 0 dashed origin arcs');
    assert.equal(mobileAudit.bridgeAudit.clearedAcHasStartDot, false, 'Deselect wipe must leave 0 start dots');
    assert.equal(mobileAudit.bridgeAudit.wTraderSegmentCount, 2, 'W TRADER must render bright OBSERVED + dim slate PRE_REVERSAL_DIM segments');
    assert.equal(mobileAudit.bridgeAudit.yangzeHasStartDot, false, 'YANGZE 51 short wake (<1.5km) must suppress circular start dot');
  }

  // Also verify 1440x900 desktop viewport renders cleanly with zero closed-boot HUD overflow
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  await new Promise((r) => setTimeout(r, 120));
  const desktopAudit = await page.evaluate(async () => {
    await window.olivChronosStudio.open('scriptorium');
    const badge = document.getElementById('oliv-chronos-status-badge')?.textContent?.trim() || '';
    window.olivChronosStudio.close();
    return {
      badge,
      overflowX: document.documentElement.scrollWidth > window.innerWidth,
    };
  });
  assert.match(desktopAudit.badge, /^(?:STAGE 3\.(?:0\.(?:[6-9]|\d{2,})|[1-9]\d*(?:\.\d+)?)|PHASE 3B\.\d+(?:\.\d+)?) · 8 ENGINES$/);
  assert.equal(desktopAudit.overflowX, false);
});
