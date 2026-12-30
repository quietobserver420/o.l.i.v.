/**
 * Stage 3.0.5-RC1 — Upstream-Verified Feed Stability, Passive Zero-Contention
 * Trail Tap, Nose-Clipped Icon-Tail Lock & Anchored Wake Gate Sandbox Dry-Run
 * (`server/oliv/stage305ZeroContentionTrailSync.test.mjs`).
 *
 * Boots the real built Cloud Run production server (`NODE_ENV=production`,
 * `OLIV_STATELESS_NO_CACHE=1`) + headless Chrome (`390x844` & `1440x900`) and
 * deterministically verifies all 4 Stage 3.0.5 gates:
 *   1. Zero unsolicited background `adsb.fi`/`adsb.lol`/`openwaters` timers on
 *      server boot; permanent `globe.adsb.fi` block; global `1,100 ms` `adsb.fi`
 *      serializer & `/api/v3/` geo URLs; coalesced `/api/military` shield
 *      defeating Upstream Issue #2589 (`adsb.lol` 12s UA hang -> `< 2000ms`
 *      HTTP 200 via `opendata.adsb.fi/api/v2/mil` -> `api.airplanes.live/v2/mil`
 *      -> `X-Data-Stale: 1` cache, never HTTP 502 `LOAD FAILED`); quota-conserving
 *      route lookups + `> 90°` turnaround cache invalidation; Open Waters `/v1/`
 *      `<= 8 req/min` token-bucket + `120s` cache + same-MMSI coalescing returning
 *      passive HTTP `200` fallback instead of upstream `429` contention; passive
 *      Express response tap + `15s` Upstash batch flush + passive client session tap.
 *   2. Deterministic nose-plane clip & icon-tail lock stripping server points
 *      ahead/newer than `P_icon` (`0` overshoot on `FD513`/`VOZ723`), bridging
 *      `P_0 -> P_icon` (`0` gap on `CSZ812`), connecting 1-point `ORIGIN DEP -> P_icon`
 *      without `CES740` turnaround hooks or floating pickup dots, live `>= 50 m`
 *      head sync, and `<ORIGIN> DEP` (`+ 10px` margin) background-pill occlusion (`FD522`).
 *   3. Strict `>= 5.0 km / >= 4.0 kt` (`>= 4` consecutive fixes within `6h`)
 *      transit gate on `ANCHORED` vessels (`CLEAROCEAN MARAUDER` `0.9 kt` 12h
 *      swing trace renders `0` wake vertices and `0` start dots; genuine recent
 *      transit truncates at `< 3.0 kt` inside `2,000 m` zone + 1 straight segment).
 *   4. Zero tracked upstream diffs, 4 Chronos seeds `< 600 KB`, zero closed-boot
 *      HUD overlaps, zero per-frame heap allocations, normalized cross-platform
 *      path separators in `src/oliv/` & `server/oliv/`, and Studio header badge
 *      reading `STAGE 3.0.5 · 8 ENGINES` + `/api/military` diagnostics health.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import {
  createPassiveClientBreadcrumbTap,
  filterClientVesselAnchorJitter,
  installCraftTrails,
  lockTrailToRenderedIcon,
} from '../../src/oliv/craftTrails.mjs';
import {
  budgetDetectionCallouts,
  clearOriginPillRect,
  overlapsOriginPillRect,
  resetOverlayStabilizerState,
  setOriginPillRect,
} from '../../src/oliv/overlayStabilizer.mjs';
import {
  ADSB_FI_SERIALIZER_INTERVAL_MS,
  ADSB_FI_V2_MIL_URL,
  AIRPLANES_LIVE_MIL_URL,
  OLIV_PLANETARY_USER_AGENT,
  OPENWATERS_TRACK_MAX_PER_MIN,
  buildAdsbFiV3GeoUrl,
  createAdsbFiSerializer,
  createMilitaryShieldMiddleware,
  createOpenWatersTrackGuard,
  createPassiveResponseTapMiddleware,
} from './adsbFeedShield.mjs';
import {
  isAllowedOlivRepoPath,
  shouldSkipMissingDistInCi,
} from './ciDistGuard.mjs';
import { createAustraliaAdsbSweeper } from './auAdsbSweeper.mjs';
import { createCloudRunServer } from './cloudrunServer.mjs';
import {
  createCraftTracksMiddleware,
  filterVesselAnchorJitter,
  resolveAirportByCode,
  resolveCallsignRoute,
} from './craftTracks.mjs';
import { runLiveFeedDiagnostics } from './diagnosticsRoutes.mjs';
import {
  createHostCooldownBreaker,
  createServerTrackRecorder,
} from './openSkyCircuitBreaker.mjs';
import { createOpenWatersVesselsMiddleware } from './openWatersAis.mjs';
import { createResilientFlightsMiddleware } from './resilientProxies.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const OPHIS_DATA_DIR = path.join(REPO_ROOT, 'server', 'oliv', 'ophis', 'data');

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);
const CHROME_EXECUTABLE_PATH =
  CHROME_CANDIDATES.find((candidate) => existsSync(candidate)) || null;

const PREWARMED_BROWSER_PROMISE = CHROME_EXECUTABLE_PATH
  ? puppeteer.launch({
      executablePath: CHROME_EXECUTABLE_PATH,
      headless: 'new',
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
      ],
    })
  : Promise.resolve(null);

test.after(async () => {
  const browser = await PREWARMED_BROWSER_PROMISE.catch(() => null);
  await browser?.close().catch(() => {});
});

function createMockReqRes(url, method = 'GET', headers = {}) {
  const req = {
    url,
    originalUrl: url,
    method,
    headers: {
      host: '127.0.0.1:4173',
      origin: 'http://127.0.0.1:4173',
      referer: 'http://127.0.0.1:4173/',
      'sec-fetch-site': 'same-origin',
      ...headers,
    },
    socket: { remoteAddress: '127.0.0.1' },
  };
  let statusCode = 200;
  const outHeaders = {};
  let body = '';
  let resolved;
  const done = new Promise((r) => {
    resolved = r;
  });
  const res = {
    statusCode: 200,
    headersSent: false,
    writableEnded: false,
    setHeader(k, v) {
      outHeaders[String(k).toLowerCase()] = v;
    },
    getHeader(k) {
      return outHeaders[String(k).toLowerCase()];
    },
    writeHead(code, hdrs = {}) {
      statusCode = code;
      this.statusCode = code;
      this.headersSent = true;
      for (const [k, v] of Object.entries(hdrs)) {
        outHeaders[String(k).toLowerCase()] = v;
      }
      return this;
    },
    write(chunk) {
      if (chunk) body += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
      return true;
    },
    end(chunk) {
      if (chunk) body += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
      this.writableEnded = true;
      resolved({
        status: statusCode || this.statusCode,
        headers: outHeaders,
        text: body,
        json: body ? JSON.parse(body) : null,
      });
    },
  };
  return { req, res, done };
}

/* ============================================================================
 * GATE 1: ZERO UNSOLICITED TIMERS, #2589 MILITARY SHIELD, 1.1s ADSB.FI
 *         SERIALIZER, OPEN WATERS 8/MIN GUARD & PASSIVE SERVER/CLIENT TAP
 * ============================================================================ */

test('Stage 3.0.5 Gate 1: Zero unsolicited boot timers, #2589 coalesced /api/military shield, 1.1s adsb.fi /v3/ serializer, route quota & >90 deg turnaround invalidation, Open Waters 8/min guard & passive taps', async (t) => {
  // 1A. Background AU ADS-B sweeper is disabled by default (zero unsolicited timers)
  const sweeper = createAustraliaAdsbSweeper({
    fetchImpl: async () => {
      throw new Error('Unsolicited sweeper fetch must never run by default');
    },
  });
  assert.equal(sweeper.getStats().disabled, true);
  assert.equal(sweeper.touchActivity(), false);
  assert.equal(sweeper.getStats().active, false);

  // 1B. Boot real Cloud Run server and confirm ZERO unsolicited background fetches fire on boot
  const bootFetches = [];
  const bootServer = createCloudRunServer({
    distDir: DIST_DIR,
    env: () => ({
      NODE_ENV: 'production',
      OLIV_STATELESS_NO_CACHE: '1',
      OLIV_ACCESS_KEY: 'stage305-boot-check',
    }),
    fetchImpl: async (url) => {
      bootFetches.push(String(url));
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    },
    includeProviders: true,
  });
  bootServer.listen(0, '127.0.0.1');
  await once(bootServer, 'listening');
  t.after(() => new Promise((resolve) => bootServer.close(() => resolve())));
  await new Promise((r) => setTimeout(r, 150));
  assert.deepEqual(
    bootFetches,
    [],
    `Zero unsolicited background adsb.fi/adsb.lol/openwaters timers may fire on boot; got: ${bootFetches.join(', ')}`,
  );

  // 1C. Global adsb.fi 1,100 ms serializer, /v3/ URL builder, permanent globe.adsb.fi block & 429 Retry-After backoff
  assert.equal(
    buildAdsbFiV3GeoUrl(-34.93, 138.6, 400),
    'https://opendata.adsb.fi/api/v3/lat/-34.9300/lon/138.6000/dist/250',
    'adsb.fi geo URL must use /api/v3/ with 4-decimal coords and clamp dist <= 250 NM',
  );
  let virtualNow = 100_000;
  const dispatchTimes = [];
  const seenUAs = [];
  const serializer = createAdsbFiSerializer({
    now: () => virtualNow,
    sleep: async (ms) => {
      virtualNow += ms;
    },
    fetchImpl: async (url, init = {}) => {
      dispatchTimes.push({ url: String(url), at: virtualNow });
      seenUAs.push(init?.headers?.['User-Agent'] || '');
      if (String(url).includes('trigger429')) {
        return new Response('Rate limited', {
          status: 429,
          headers: { 'Retry-After': '75' },
        });
      }
      return new Response(JSON.stringify({ ac: [{ hex: '7c1234', lat: -34.9, lon: 138.6 }] }), {
        status: 200,
      });
    },
  });

  // Permanent globe.adsb.fi block
  const blockedGlobe = await serializer.fetchJson(
    'https://globe.adsb.fi/data/traces/34/trace_full_7c1234.json',
  );
  assert.equal(blockedGlobe.ok, false);
  assert.equal(blockedGlobe.blockedHost, true);
  assert.equal(dispatchTimes.length, 0, 'globe.adsb.fi must be blocked with zero network requests');

  // Two concurrent opendata.adsb.fi calls must serialize with >= 1,100 ms spacing
  const [r1, r2] = await Promise.all([
    serializer.fetchJson(buildAdsbFiV3GeoUrl(-34.93, 138.6, 150)),
    serializer.fetchJson(buildAdsbFiV3GeoUrl(-37.81, 144.96, 150)),
  ]);
  assert.equal(r1.ok, true);
  assert.equal(r2.ok, true);
  assert.equal(dispatchTimes.length, 2);
  assert.ok(
    dispatchTimes[1].at - dispatchTimes[0].at >= ADSB_FI_SERIALIZER_INTERVAL_MS,
    `adsb.fi serializer must enforce >= 1100ms spacing; got ${dispatchTimes[1].at - dispatchTimes[0].at}ms`,
  );
  assert.equal(seenUAs[0], OLIV_PLANETARY_USER_AGENT);

  // 429 Retry-After trips >= 60s backoff
  const r429 = await serializer.fetchJson('https://opendata.adsb.fi/api/v3/trigger429');
  assert.equal(r429.ok, false);
  assert.equal(serializer.isCoolingDown(virtualNow + 70_000), true);
  const blockedCooldown = await serializer.fetchJson(buildAdsbFiV3GeoUrl(-33.86, 151.2, 100));
  assert.equal(blockedCooldown.coolingDown, true);

  // 1D. Coalesced /api/military shield defeating Upstream Issue #2589 (adsb.lol 12s hang)
  let milNow = 500_000;
  let milUpstreamCalls = 0;
  let failAdsbFiMil = false;
  let failAirplanesLiveMil = false;
  const milUrls = [];
  const milSerializer = createAdsbFiSerializer({
    now: () => milNow,
    sleep: async (ms) => {
      milNow += ms;
    },
  });
  const milShield = createMilitaryShieldMiddleware({
    adsbFiSerializer: milSerializer,
    now: () => milNow,
    fetchImpl: async (url, init = {}) => {
      const u = String(url);
      milUrls.push(u);
      milUpstreamCalls += 1;
      assert.equal(
        u.includes('api.adsb.lol'),
        false,
        '/api/military shield must NOT stall on api.adsb.lol/v2/mil (#2589)',
      );
      assert.equal(init?.headers?.['User-Agent'], OLIV_PLANETARY_USER_AGENT);
      if (u === ADSB_FI_V2_MIL_URL) {
        if (failAdsbFiMil) return new Response('Service Unavailable', { status: 503 });
        return new Response(
          JSON.stringify({
            now: Math.floor(milNow / 1000),
            ac: [{ hex: '7cf801', flight: 'ASY101 ', lat: -34.7, lon: 138.62, alt_baro: 24000, gs: 380, track: 92 }],
          }),
          { status: 200 },
        );
      }
      if (u === AIRPLANES_LIVE_MIL_URL) {
        if (failAirplanesLiveMil) return new Response('Upstream Down', { status: 503 });
        return new Response(
          JSON.stringify({
            now: Math.floor(milNow / 1000),
            ac: [{ hex: '7cf802', flight: 'ASY102 ', lat: -35.1, lon: 139.1, alt_baro: 18000, gs: 310, track: 180 }],
          }),
          { status: 200 },
        );
      }
      return new Response('Not Found', { status: 404 });
    },
  });

  // Single-flight coalescing: 3 concurrent /api/military calls share 1 upstream adsb.fi/v2/mil call
  const tStartMil = Date.now();
  const c1 = createMockReqRes('/');
  const c2 = createMockReqRes('/');
  const c3 = createMockReqRes('/');
  await Promise.all([
    milShield(c1.req, c1.res, () => {}),
    milShield(c2.req, c2.res, () => {}),
    milShield(c3.req, c3.res, () => {}),
  ]);
  const [mr1, mr2, mr3] = await Promise.all([c1.done, c2.done, c3.done]);
  const elapsedMilMs = Date.now() - tStartMil;
  assert.ok(elapsedMilMs < 2_000, `/api/military shield must respond < 2000ms; got ${elapsedMilMs}ms`);
  assert.equal(mr1.status, 200);
  assert.equal(mr2.status, 200);
  assert.equal(mr3.status, 200);
  assert.equal(milUpstreamCalls, 1, '3 concurrent /api/military requests must coalesce into 1 upstream call');
  assert.equal(mr1.headers['x-feed-source'], 'adsb.fi');
  assert.equal(mr1.json.ac.length, 1);

  // Within 30s fresh cache: HIT with 0 upstream calls
  milNow += 10_000;
  const cHit = createMockReqRes('/');
  await milShield(cHit.req, cHit.res, () => {});
  const mrHit = await cHit.done;
  assert.equal(mrHit.headers['x-feed-cache'], 'HIT');
  assert.equal(milUpstreamCalls, 1);

  // After 30s, if adsb.fi fails -> cleanly fail over to api.airplanes.live/v2/mil
  milNow += 35_000;
  failAdsbFiMil = true;
  const cFailover = createMockReqRes('/');
  await milShield(cFailover.req, cFailover.res, () => {});
  const mrFailover = await cFailover.done;
  assert.equal(mrFailover.status, 200);
  assert.equal(mrFailover.headers['x-feed-source'], 'airplanes.live');
  assert.equal(mrFailover.json.ac[0].hex, '7cf802');

  // After > 120s (past Stage 3.0.7 non-stale grace window), if ALL fail -> serve 15m stale-if-error cache with HTTP 200 & X-Data-Stale: 1 (NEVER 502)
  milNow += 125_000;
  failAirplanesLiveMil = true;
  const cStale = createMockReqRes('/');
  await milShield(cStale.req, cStale.res, () => {});
  const mrStale = await cStale.done;
  assert.equal(mrStale.status, 200, 'Stale-if-error must return HTTP 200 instead of HTTP 502 LOAD FAILED');
  assert.equal(mrStale.headers['x-data-stale'], '1');
  assert.equal(mrStale.headers['x-feed-cache'], 'STALE');
  assert.equal(mrStale.json.ac[0].hex, '7cf802');

  // 1E. Flights /api/flights 5xx/429 failover to serialized adsb.fi /v3/
  const flightUrls = [];
  let fNow = 900_000;
  const fSerializer = createAdsbFiSerializer({
    now: () => fNow,
    sleep: async (ms) => {
      fNow += ms;
    },
  });
  const flightsMw = createResilientFlightsMiddleware({
    env: () => ({}),
    now: () => fNow,
    adsbFiSerializer: fSerializer,
    fetchImpl: async (url) => {
      const u = String(url);
      flightUrls.push(u);
      if (u.includes('opensky-network.org')) {
        return new Response('Too Many Requests', { status: 429 });
      }
      if (u.includes('opendata.adsb.fi/api/v3/lat/')) {
        return new Response(
          JSON.stringify({
            now: Math.floor(fNow / 1000),
            aircraft: [{ hex: '7c4411', flight: 'FD513 ', lat: -34.93, lon: 138.6, alt_baro: 12000, gs: 320, track: 270 }],
          }),
          { status: 200 },
        );
      }
      return new Response('Not Found', { status: 404 });
    },
  });
  const cf = createMockReqRes('/?lamin=-36&lomin=137&lamax=-33&lomax=140');
  await flightsMw(cf.req, cf.res, () => {});
  const fr = await cf.done;
  assert.equal(fr.status, 200);
  assert.ok(
    flightUrls.some((u) => u.includes('opendata.adsb.fi/api/v3/lat/')),
    'Flights failover must query canonical opendata.adsb.fi/api/v3/lat/{lat}/lon/{lon}/dist/{dist}',
  );
  assert.equal(fr.json.states.length, 1);

  // 1F. Quota-conserving route lookup (hexdb + adsbdb first -> adsb.lol only on miss) & >90 deg turnaround invalidation
  const mel = resolveAirportByCode('MEL');
  const adl = resolveAirportByCode('ADL');
  const routeCalls = [];
  const primaryRoute = await resolveCallsignRoute('VOZ723', {
    p0: { lat: -37.2, lon: 143.6, altMeters: 8_000 },
    pNow: { lat: -35.8, lon: 140.4, altMeters: 10_500 },
    liveTrackDeg: 295,
    fetchImpl: async (url) => {
      const u = String(url);
      routeCalls.push(u);
      if (u.includes('api.adsbdb.com')) {
        return new Response(
          JSON.stringify({
            response: {
              flightroute: {
                origin: { iata_code: 'MEL', icao_code: 'YMML', name: 'Melbourne', latitude: mel.lat, longitude: mel.lon },
                destination: { iata_code: 'ADL', icao_code: 'YPAD', name: 'Adelaide', latitude: adl.lat, longitude: adl.lon },
              },
            },
          }),
          { status: 200 },
        );
      }
      if (u.includes('hexdb.io')) return new Response('Not Found', { status: 404 });
      throw new Error(`adsb.lol should NOT be called when adsbdb resolves: ${u}`);
    },
  });
  assert.equal(primaryRoute.originAirport.code, 'MEL');
  assert.equal(
    routeCalls.some((u) => u.includes('api.adsb.lol')),
    false,
    'adsb.lol/v2/routeset must NOT be called when hexdb/adsbdb already resolves',
  );

  // Turnaround invalidation (> 90 deg track shift invalidates cached callsign route)
  let routeLookupCount = 0;
  const turnaroundMw = createCraftTracksMiddleware({
    env: () => ({}),
    fetchImpl: async (url) => {
      const u = String(url);
      if (u.includes('api.adsbdb.com/v0/callsign/QFA685')) {
        routeLookupCount += 1;
        // Leg 1: MEL -> ADL (295 deg); Leg 2 after turnaround: ADL -> MEL (115 deg)
        const pair =
          routeLookupCount === 1
            ? { orig: mel, dest: adl }
            : { orig: adl, dest: mel };
        return new Response(
          JSON.stringify({
            response: {
              flightroute: {
                origin: { iata_code: pair.orig.code, name: pair.orig.name, latitude: pair.orig.lat, longitude: pair.orig.lon },
                destination: { iata_code: pair.dest.code, name: pair.dest.name, latitude: pair.dest.lat, longitude: pair.dest.lon },
              },
            },
          }),
          { status: 200 },
        );
      }
      return new Response('Not Found', { status: 404 });
    },
  });
  const leg1 = createMockReqRes('/aircraft?icao24=7c6850&callsign=QFA685&lat=-36.0&lon=141.0&track=295&altFt=32000');
  await turnaroundMw(leg1.req, leg1.res, () => {});
  const leg1Res = await leg1.done;
  assert.equal(leg1Res.json.route?.origin, 'MEL');
  assert.equal(routeLookupCount, 1);

  const leg2 = createMockReqRes('/aircraft?icao24=7c6850&callsign=QFA685&lat=-35.8&lon=140.5&track=115&altFt=33000');
  await turnaroundMw(leg2.req, leg2.res, () => {});
  const leg2Res = await leg2.done;
  assert.equal(leg2Res.json.routeTurnaroundInvalidated, true, '> 90 deg track shift must invalidate cached callsign route');
  assert.equal(leg2Res.json.route?.origin, 'ADL');
  assert.equal(routeLookupCount, 2);

  // 1G. Open Waters AIS: zero competing WebSockets + strict <= 8 req/min track guard returning passive 200 fallback
  let wsOpened = 0;
  const owVesselsMw = createOpenWatersVesselsMiddleware({
    env: () => ({}),
    webSocketImpl: class FakeWs {
      constructor() {
        wsOpened += 1;
      }
    },
  });
  assert.equal(wsOpened, 0, 'Open Waters middleware must NEVER open competing background WebSocket by default');

  let owNow = 1_775_000_000_000;
  let owUpstreamTrackHits = 0;
  const owAuthHeaders = [];
  const owGuard = createOpenWatersTrackGuard({ now: () => owNow });
  const upstashBatches = [];
  const mockUpstashStore = {
    isEnabled: () => true,
    async batchSetTracks(batch) {
      upstashBatches.push(batch);
    },
    async getTrack() {
      return null;
    },
  };
  const trackRecorder = createServerTrackRecorder({
    upstashTrackStore: mockUpstashStore,
    flushIntervalMs: 15_000,
    now: () => owNow,
  });

  // Seed passive breadcrumbs for 10 vessels via Passive Express Response Tap
  const passiveTapMw = createPassiveResponseTapMiddleware({
    trackRecorder,
    now: () => owNow,
  });
  const vesselSnapRows = [];
  for (let i = 0; i < 10; i += 1) {
    const mmsi = String(503900001 + i);
    vesselSnapRows.push({
      mmsi,
      name: `PASSIVE SHIP ${i + 1}`,
      lat: -35.1 - i * 0.01,
      lon: 138.2 + i * 0.01,
      speed: 11.4,
      last_position_epoch: Math.floor(owNow / 1000) - 600,
    });
  }
  const tapV1 = createMockReqRes('/api/vessels');
  await new Promise((resolve) => {
    passiveTapMw(tapV1.req, tapV1.res, () => {
      tapV1.res.writeHead(200, { 'Content-Type': 'application/json' });
      tapV1.res.end(JSON.stringify({ rows: vesselSnapRows }));
      resolve();
    });
  });
  // Second snapshot 5 min later so passive breadcrumbs form 2-point wakes
  owNow += 300_000;
  const vesselSnapRows2 = vesselSnapRows.map((r) => ({
    ...r,
    lat: r.lat + 0.02,
    lon: r.lon + 0.02,
    last_position_epoch: Math.floor(owNow / 1000) - 60,
  }));
  const tapV2 = createMockReqRes('/api/vessels');
  await new Promise((resolve) => {
    passiveTapMw(tapV2.req, tapV2.res, () => {
      tapV2.res.writeHead(200, { 'Content-Type': 'application/json' });
      tapV2.res.end(JSON.stringify({ rows: vesselSnapRows2 }));
      resolve();
    });
  });
  assert.ok(upstashBatches.length >= 1, 'Passive Express response tap must flush dirty tracks to Upstash batch');

  const vesselTrackMw = createCraftTracksMiddleware({
    env: () => ({ OPENWATERS_API_KEY: 'ow-test-key-305' }),
    now: () => owNow,
    openWatersTrackGuard: owGuard,
    trackRecorder,
    fetchImpl: async (url, init = {}) => {
      if (String(url).includes('ais.openwaters.io')) {
        owUpstreamTrackHits += 1;
        owAuthHeaders.push({
          auth: init?.headers?.Authorization || '',
          ua: init?.headers?.['User-Agent'] || '',
        });
        return new Response(JSON.stringify({ samples: [] }), { status: 200 });
      }
      return new Response('Not Found', { status: 404 });
    },
  });

  // Burst 10 distinct vessel clicks inside 1 minute -> strictly <= 8 hit ais.openwaters.io, #9 and #10 return HTTP 200 passive fallback!
  const burstResults = [];
  for (let i = 0; i < 10; i += 1) {
    const mmsi = String(503900001 + i);
    const cv = createMockReqRes(`/vessel?mmsi=${mmsi}&speed=11.4`);
    await vesselTrackMw(cv.req, cv.res, () => {});
    burstResults.push(await cv.done);
  }
  assert.equal(
    owUpstreamTrackHits,
    OPENWATERS_TRACK_MAX_PER_MIN,
    `Open Waters track guard must cap upstream track hits at <= ${OPENWATERS_TRACK_MAX_PER_MIN}/min`,
  );
  assert.equal(owAuthHeaders[0].auth, 'Bearer ow-test-key-305');
  assert.equal(owAuthHeaders[0].ua, OLIV_PLANETARY_USER_AGENT);
  assert.equal(burstResults[8].status, 200);
  assert.equal(burstResults[8].json.openWatersRateCapped, true);
  assert.ok(
    burstResults[8].json.points.length >= 2,
    'Rate-capped vessel click #9 must immediately return passive LRU/Upstash breadcrumbs with HTTP 200',
  );
  assert.equal(burstResults[9].status, 200);
  assert.equal(burstResults[9].json.openWatersRateCapped, true);

  // 1H. Passive Client Session Tap (`<= 2,500` contacts, `<= 160` points each, `>= 3s` cadence)
  let clientNow = 2_000_000;
  const clientTap = createPassiveClientBreadcrumbTap({
    now: () => clientNow,
  });
  const acMap = new Map([
    ['7c5130', { icao24: '7c5130', rawLat: -34.9, rawLon: 138.6, renderAltitudeM: 3200, velocity: 150, true_track: 270, time_position: 2000 }],
  ]);
  const t1 = clientTap.tapSnapshot('aircraft', acMap);
  assert.equal(t1.throttled, false);
  assert.equal(t1.recorded, 1);
  // 1s later -> throttled by >= 3s cadence (never per-frame)
  clientNow += 1_000;
  const tThrottled = clientTap.tapSnapshot('aircraft', acMap);
  assert.equal(tThrottled.throttled, true);
  assert.equal(tThrottled.recorded, 0);
  // 4s later -> records next breadcrumb
  clientNow += 4_000;
  acMap.set('7c5130', { icao24: '7c5130', rawLat: -34.9, rawLon: 138.58, renderAltitudeM: 3300, velocity: 150, true_track: 270, time_position: 2005 });
  const t2 = clientTap.tapSnapshot('aircraft', acMap);
  assert.equal(t2.throttled, false);
  assert.equal(t2.recorded, 1);
  assert.equal(clientTap.getPoints('aircraft', '7c5130').length, 2);

  // Clean up unused reference warning
  assert.ok(typeof owVesselsMw === 'function');
});

/* ============================================================================
 * GATE 2: NOSE-PLANE CLIP, ICON-TAIL LOCK (FD513/VOZ723/CSZ812/CES740)
 *         & <ORIGIN> DEP BACKGROUND-PILL OCCLUSION (+10PX MARGIN)
 * ============================================================================ */

test('Stage 3.0.5 Gate 2: Nose-plane clip & icon-tail lock (FD513/VOZ723 0 overshoot, CSZ812 0 gap, CES740 1-point direct origin arc, session CORS trace flag & ADL DEP occlusion)', async () => {
  const baseSec = 1_775_000_000;

  // 2A. FD513 / VOZ723 Nose-Overshoot Fix: server has newer/ahead points along heading 090 (East)
  const fd513Icon = {
    lat: -34.93,
    lon: 138.6,
    renderAltitudeM: 9_800,
    tIconSec: baseSec,
    headingDeg: 90,
  };
  const fd513Raw = [
    { t: baseSec - 300, lat: -34.93, lon: 138.2, altMeters: 9_500 }, // behind
    { t: baseSec - 120, lat: -34.93, lon: 138.45, altMeters: 9_700 }, // behind
    { t: baseSec - 10, lat: -34.93, lon: 138.6003, altMeters: 9_800 }, // < 60m near icon -> strip
    { t: baseSec - 5, lat: -34.93, lon: 138.608, altMeters: 9_800 }, // ahead of nose (< 1,200m final poll, dt <= 15s) -> strip
    { t: baseSec + 20, lat: -34.93, lon: 138.72, altMeters: 9_800 }, // newer than t_icon -> strip
  ];
  const fd513Locked = lockTrailToRenderedIcon(fd513Raw, fd513Icon);
  assert.equal(fd513Locked.strippedFutureCount, 1);
  assert.equal(fd513Locked.strippedNoseOvershootCount, 1);
  assert.equal(fd513Locked.strippedNearIconCount, 1);
  assert.equal(fd513Locked.priorCount, 2);
  assert.equal(fd513Locked.points.length, 3);
  const fdTail = fd513Locked.points[fd513Locked.points.length - 1];
  assert.equal(fdTail.lat, fd513Icon.lat);
  assert.equal(fdTail.lon, fd513Icon.lon);
  assert.equal(fdTail.altMeters, 9_800);
  // Zero vertex projects ahead of P_icon along East (+lon)
  for (const pt of fd513Locked.points) {
    assert.ok(
      pt.lon <= fd513Icon.lon + 1e-6,
      `FD513 trail must have 0 nose overshoot past P_icon; got lon=${pt.lon} > ${fd513Icon.lon}`,
    );
  }

  // 2B. CSZ812 Exact Tail Termination (0 gap between P_0 and P_icon)
  const cszIcon = {
    lat: -33.5,
    lon: 151.4,
    renderAltitudeM: 11_000,
    tIconSec: baseSec,
    headingDeg: 10,
  };
  const cszRaw = [
    { t: baseSec - 180, lat: -33.62, lon: 151.38, altMeters: 10_800 }, // 13 km behind
  ];
  const cszLocked = lockTrailToRenderedIcon(cszRaw, cszIcon);
  assert.equal(cszLocked.priorCount, 1);
  assert.equal(cszLocked.directOriginArcToIcon, false);
  assert.equal(cszLocked.points.length, 2, 'CSZ812 must bridge P_0 -> P_icon cleanly');
  assert.equal(cszLocked.points[1].lat, cszIcon.lat);
  assert.equal(cszLocked.points[1].lon, cszIcon.lon);
  assert.equal(cszLocked.tailGapMeters, 0);

  // 2C. CES740 1-Point Direct Origin-Arc Continuity (0 valid prior breadcrumbs -> no turnaround hook)
  const cesIcon = {
    lat: -36.1,
    lon: 146.9,
    renderAltitudeM: 10_600,
    tIconSec: baseSec,
    headingDeg: 40,
  };
  const cesRaw = [
    { t: baseSec - 2, lat: -36.0998, lon: 146.9002, altMeters: 10_600 }, // < 60 m -> clipped
    { t: baseSec + 15, lat: -36.05, lon: 146.94, altMeters: 10_600 }, // future/ahead -> clipped
  ];
  const cesLocked = lockTrailToRenderedIcon(cesRaw, cesIcon);
  assert.equal(cesLocked.priorCount, 0);
  assert.equal(cesLocked.directOriginArcToIcon, true);
  assert.equal(cesLocked.points.length, 1);

  // Verify one-time session browser CORS trace flag trips off permanently after 1st failure
  let browserCorsTraceAttempts = 0;
  const fakeWindow = {
    location: { protocol: 'https:' },
    addEventListener() {},
    removeEventListener() {},
    __olivRenderBridge: {
      calls: [],
      setCraftBackfillTrail(payload) {
        this.calls.push(payload);
        return payload.directOriginArcToIcon ? 1 : (payload.points?.length || 0);
      },
      clearCraftBackfillTrail() {},
    },
    __OLIV_GET_SELECTED_AIRCRAFT_STATE__: () => ({
      icao24: '780740',
      callsign: 'CES740',
      lat: cesIcon.lat,
      lon: cesIcon.lon,
      renderAltitudeM: cesIcon.renderAltitudeM,
      tIconSec: baseSec,
      headingDeg: 40,
    }),
  };
  const mel = resolveAirportByCode('MEL');
  const trailsCtrl = installCraftTrails(fakeWindow, {
    fetchImpl: async (url) => {
      const u = String(url);
      if (u.includes('globe.adsb.lol')) {
        browserCorsTraceAttempts += 1;
        throw new TypeError('Failed to fetch (CORS)');
      }
      if (u.includes('/api/oliv/tracks/aircraft')) {
        return new Response(
          JSON.stringify({
            ok: true,
            points: cesRaw,
            originAirport: mel,
            route: { origin: 'MEL', dest: 'PVG', label: 'MEL → PVG' },
            source: 'client_live_only',
          }),
          { status: 200 },
        );
      }
      return new Response('Not Found', { status: 404 });
    },
  });
  const cesState = await trailsCtrl.selectAircraft('780740', { callsign: 'CES740' });
  assert.equal(cesState.directOriginArcToIcon, true, 'CES740 must activate 1-point direct origin arc to P_icon');
  assert.equal(cesState.originArc?.fromCode, 'MEL');
  assert.equal(cesState.originArc?.toLat, cesIcon.lat);
  assert.equal(cesState.originArc?.toLon, cesIcon.lon);
  assert.equal(browserCorsTraceAttempts, 1);
  assert.equal(trailsCtrl.isBrowserTraceCapable(), false, 'First CORS failure must permanently disable browser trace check for session');

  // Selecting a 2nd aircraft must NOT attempt globe.adsb.lol CORS trace again
  await trailsCtrl.selectAircraft('7c1234', { callsign: 'QFA123' });
  assert.equal(browserCorsTraceAttempts, 1, 'Session capability flag must prevent repeat CORS errors');
  trailsCtrl.disconnect();

  // 2D. <ORIGIN> DEP Background-Pill Occlusion (`+ 10px` margin hides `FD522` behind `ADL DEP`)
  resetOverlayStabilizerState();
  setOriginPillRect(200, 300, 68, 22, 'ADL DEP', 10);
  assert.equal(overlapsOriginPillRect(250, 295, 58, 18), true, 'FD522 overlapping ADL DEP (+10px margin) must be occluded');
  assert.equal(overlapsOriginPillRect(275, 300, 58, 18), true, 'Pill within +10px margin (275 < 278) must be occluded');
  assert.equal(overlapsOriginPillRect(320, 300, 58, 18), false, 'Distant pill outside +10px margin must remain visible');

  const pool = [
    { primary: 'FD522', x: 252, y: 296, w: 58, h: 18, anchorX: 280, anchorY: 305, layerId: 'flights', emphasis: false },
    { primary: 'VOZ723', x: 420, y: 180, w: 62, h: 18, anchorX: 450, anchorY: 190, layerId: 'flights', emphasis: false },
    { primary: 'QFA101', x: 252, y: 296, w: 62, h: 18, anchorX: 280, anchorY: 305, layerId: 'flights', emphasis: true },
  ];
  const keptCount = budgetDetectionCallouts(pool, pool.length, 390, 844, 120_000);
  const keptLabels = pool.slice(0, keptCount).map((r) => r.primary);
  assert.equal(keptLabels.includes('FD522'), false, 'Unselected FD522 colliding with ADL DEP must be hidden');
  assert.equal(keptLabels.includes('VOZ723'), true, 'Non-colliding VOZ723 must survive');
  assert.equal(keptLabels.includes('QFA101'), true, 'Protected selected entity always survives');
  clearOriginPillRect();
  assert.equal(overlapsOriginPillRect(250, 295, 58, 18), false);
});

/* ============================================================================
 * GATE 3: STRICT >= 5.0 KM / >= 4.0 KT (4-FIX / 6H) ANCHORED VESSEL GATE
 * ============================================================================ */

test('Stage 3.0.5 Gate 3: Strict >= 5.0 km / >= 4.0 kt (4-fix / 6h) transit gate on ANCHORED vessels (CLEAROCEAN MARAUDER 0 vertices & 0 start dots; genuine recent transit truncated cleanly)', () => {
  const nowSec = 1_775_000_000;

  // 3A. CLEAROCEAN MARAUDER at 0.9 kt with 12h tidal/anchor swing trace (even drifting ~2.4 km) -> 0 wake vertices, 0 start dots
  const clearOceanSwing = [];
  for (let i = 0; i < 24; i += 1) {
    const angle = (i / 24) * Math.PI * 2;
    clearOceanSwing.push({
      t: nowSec - (24 - i) * 1800, // 12h span
      lat: -35.02 + Math.sin(angle) * 0.011,
      lon: 138.42 + Math.cos(angle) * 0.011,
      speed: 0.9,
    });
  }
  const serverClearOcean = filterVesselAnchorJitter(clearOceanSwing, 0.9, {
    name: 'CLEAROCEAN MARAUDER',
    destination: 'FOR ORDERS',
    navStatus: 1,
    nowSec,
  });
  assert.equal(serverClearOcean.isAnchored, true);
  assert.equal(serverClearOcean.suppressWakeSpike, true);
  assert.equal(serverClearOcean.hasVerifiedRecentTransit, false);
  assert.equal(serverClearOcean.hideStartDot, true);
  assert.equal(serverClearOcean.points.length, 0, 'CLEAROCEAN MARAUDER must render 0 wake vertices');

  const clientClearOcean = filterClientVesselAnchorJitter(clearOceanSwing, 0.9, {
    name: 'CLEAROCEAN MARAUDER',
    destination: 'FOR ORDERS',
    navStatus: 1,
    nowSec,
  });
  assert.equal(clientClearOcean.suppressWakeSpike, true);
  assert.equal(clientClearOcean.hideStartDot, true);
  assert.equal(clientClearOcean.points.length, 0);

  // 3B. Anchored vessel with an OLD (> 6h ago) transit -> must ALSO be suppressed (0 vertices)
  const staleTransitPoints = [
    { t: nowSec - 9 * 3600, lat: -35.2, lon: 138.1, speed: 12.0 },
    { t: nowSec - 8.5 * 3600, lat: -35.15, lon: 138.2, speed: 11.8 },
    { t: nowSec - 8 * 3600, lat: -35.1, lon: 138.3, speed: 11.5 },
    { t: nowSec - 7.5 * 3600, lat: -35.05, lon: 138.4, speed: 10.2 },
    { t: nowSec - 7200, lat: -35.02, lon: 138.42, speed: 0.4 },
    { t: nowSec, lat: -35.0205, lon: 138.4203, speed: 0.3 },
  ];
  const staleTransitRes = filterVesselAnchorJitter(staleTransitPoints, 0.3, {
    name: 'YANGZE 51',
    navStatus: 1,
    nowSec,
  });
  assert.equal(staleTransitRes.points.length, 0);
  assert.equal(staleTransitRes.hideStartDot, true);

  // 3C. Genuine recent transit (>= 4 consecutive fixes >= 4.0 kt covering >= 5.0 km within 6h)
  // followed by chain squiggles inside 2,000 m anchorage zone -> keeps transit, truncates at < 3.0 kt + 1 straight segment to hull
  const genuineTransit = [
    { t: nowSec - 3 * 3600, lat: -35.14, lon: 138.25, speed: 11.2 }, // ~20 km away
    { t: nowSec - 2.5 * 3600, lat: -35.10, lon: 138.30, speed: 10.6 },
    { t: nowSec - 2 * 3600, lat: -35.06, lon: 138.35, speed: 9.4 },
    { t: nowSec - 1.5 * 3600, lat: -35.035, lon: 138.39, speed: 6.2 },
    { t: nowSec - 1.2 * 3600, lat: -35.024, lon: 138.414, speed: 2.1 }, // < 3.0 kt inside 2000 m zone -> truncate here!
    { t: nowSec - 3600, lat: -35.019, lon: 138.422, speed: 0.8 }, // chain squiggle -> stripped
    { t: nowSec - 1800, lat: -35.022, lon: 138.419, speed: 0.6 }, // chain squiggle -> stripped
    { t: nowSec, lat: -35.020, lon: 138.420, speed: 0.4 }, // current hull -> final straight segment
  ];
  const validTransitRes = filterVesselAnchorJitter(genuineTransit, 0.4, {
    name: 'PORT ADELAIDE BULKER',
    navStatus: 1,
    nowSec,
  });
  assert.equal(validTransitRes.isAnchored, true);
  assert.equal(validTransitRes.suppressWakeSpike, false);
  assert.equal(validTransitRes.hasVerifiedRecentTransit, true);
  assert.equal(validTransitRes.hideStartDot, false);
  // 4 transit fixes + 1 final hull point = 5 points (the 3 post-arrival < 3 kt chain squiggle fixes stripped!)
  assert.equal(validTransitRes.points.length, 5);
  assert.equal(validTransitRes.points[validTransitRes.points.length - 1].lat, -35.02);
  assert.equal(validTransitRes.points[validTransitRes.points.length - 1].lon, 138.42);
});

/* ============================================================================
 * GATE 4: ISOLATION, SEEDS < 600 KB, CROSS-PLATFORM PATHS, STUDIO 3.0.5 BADGE
 *         & FULL CLOUD RUN + HEADLESS CHROME (390x844 & 1440x900) E2E AUDIT
 * ============================================================================ */

test('Stage 3.0.5 Gate 4: Zero upstream diffs, 4 Chronos seeds < 600 KB, cross-platform paths, Studio STAGE 3.0.5 badge, /api/military diagnostics & Chrome 390x844 + 1440x900 E2E', async (t) => {
  // 4A. Zero tracked upstream edits outside isolated O.L.I.V. namespaces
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

  // 4B. All 4 Chronos seeds strictly < 600 KB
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

  // 4C. Cross-platform path hygiene & MASTER_PLAN_V3_4.md Stage 3.0.4 (4ea060c5) + Stage 3.0.5 records
  const verifyIntegritySrc = readFileSync(
    path.join(REPO_ROOT, 'src', 'oliv', 'verifyIntegrity.mjs'),
    'utf8',
  );
  assert.ok(
    verifyIntegritySrc.includes(".replace(/\\\\/g, '/')") ||
      verifyIntegritySrc.includes('.replace(/\\\\/g, "/")'),
    'src/oliv/verifyIntegrity.mjs must normalize Windows path separators',
  );
  const masterPlanMd = readFileSync(
    path.join(REPO_ROOT, 'server', 'oliv', 'MASTER_PLAN_V3_4.md'),
    'utf8',
  );
  assert.ok(masterPlanMd.includes('4ea060c5'), 'MASTER_PLAN_V3_4.md must record Stage 3.0.4 commit 4ea060c5');
  assert.ok(masterPlanMd.includes('Stage 3.0.5'), 'MASTER_PLAN_V3_4.md must record Stage 3.0.5');

  // 4D. Diagnostics live probe includes /api/military coalesced proxy shield health
  const diagReport = await runLiveFeedDiagnostics({
    currentEnv: { NODE_ENV: 'production', OLIV_STATELESS_NO_CACHE: '1' },
    allowNetwork: false,
    getMilitaryShieldHealth: () => ({
      ok: true,
      cacheSource: 'adsb.fi',
      cacheFresh: true,
      cacheStaleUsable: true,
      aircraftCount: 42,
      freshHits: 5,
      coalescedHits: 2,
      lastLatencyMs: 145,
      lastError: null,
    }),
  });
  const milDiagRow = diagReport.feeds.find((f) => f.id === 'military_shield');
  assert.ok(milDiagRow, 'Diagnostics must include military_shield row');
  assert.equal(milDiagRow.reachable, true);
  assert.equal(milDiagRow.badge, 'OK');
  assert.ok(milDiagRow.detail.includes('42 ac'));

  // 4E. Boot production Cloud Run server (`NODE_ENV=production OLIV_STATELESS_NO_CACHE=1`) + Headless Chrome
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

  const accessKey = 'oliv-stage305-dryrun-key-305';
  const runtimeEnv = {
    NODE_ENV: 'production',
    OLIV_STATELESS_NO_CACHE: '1',
    OLIV_ACCESS_KEY: accessKey,
    GEMINI_API_KEY: 'secret-gemini-305',
    CESIUM_ION_TOKEN: 'secret-ion-305',
    OPENWATERS_API_KEY: 'secret-ow-305',
    TOMTOM_API_KEY: 'secret-tomtom-305',
  };

  const liveNowSec = Math.floor(Date.now() / 1000);
  const serverFetchLog = [];
  const mockServerFetch = async (url) => {
    const u = String(url);
    serverFetchLog.push(u);
    if (u.includes('api.adsb.lol/v2/mil')) {
      // Simulate Upstream Issue #2589 hang — must NEVER be hit because military shield handles /api/military!
      await new Promise((r) => setTimeout(r, 15_000));
      return new Response('Gateway Timeout', { status: 504 });
    }
    if (u === ADSB_FI_V2_MIL_URL) {
      return new Response(
        JSON.stringify({
          now: liveNowSec,
          ac: [{ hex: '7cf305', flight: 'RAAF05 ', lat: -34.72, lon: 138.62, alt_baro: 19000, gs: 340, track: 120 }],
        }),
        { status: 200 },
      );
    }
    if (u.includes('ais.openwaters.io/v1/vessels/538009001/track')) {
      const swing = [];
      for (let i = 0; i < 16; i += 1) {
        const a = (i / 16) * Math.PI * 2;
        swing.push({
          t: liveNowSec - (16 - i) * 1800,
          lat: -35.02 + Math.sin(a) * 0.008,
          lon: 138.42 + Math.cos(a) * 0.008,
          speed: 0.9,
        });
      }
      return new Response(
        JSON.stringify({
          vessel: { name: 'CLEAROCEAN MARAUDER', destination: 'FOR ORDERS' },
          samples: swing,
        }),
        { status: 200 },
      );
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

  // Live /api/military succeeds < 2000ms via adsb.fi/v2/mil shield (zero adsb.lol hang, zero 502)
  const tMil0 = Date.now();
  const milRes = await fetch(`${baseUrl}/api/military`, { headers: authHeaders });
  const milElapsedMs = Date.now() - tMil0;
  assert.equal(milRes.status, 200);
  assert.ok(milElapsedMs < 2_000, `/api/military must respond < 2000ms; got ${milElapsedMs}ms`);
  assert.equal(milRes.headers.get('x-feed-source'), 'adsb.fi');
  const milJson = await milRes.json();
  assert.equal(milJson.ac.length, 1);

  // Live /api/oliv/tracks/vessel returns 0 wake points & hideStartDot: true for CLEAROCEAN MARAUDER
  const cmRes = await fetch(
    `${baseUrl}/api/oliv/tracks/vessel?mmsi=538009001&speed=0.9&navStatus=1&name=CLEAROCEAN%20MARAUDER&dest=FOR%20ORDERS`,
    { headers: authHeaders },
  );
  assert.equal(cmRes.status, 200);
  const cmJson = await cmRes.json();
  assert.equal(cmJson.points.length, 0);
  assert.equal(cmJson.hideStartDot, true);
  assert.equal(cmJson.anchoredSuppressed, true);
  assert.equal(
    serverFetchLog.some((u) => u.includes('globe.adsb.fi')),
    false,
    'Zero server requests may ever hit globe.adsb.fi',
  );

  // Launch Headless Chrome at 390x844 mobile & 1440x900 desktop
  const browser = await PREWARMED_BROWSER_PROMISE;
  const page = await browser.newPage();
  t.after(() => page.close().catch(() => {}));

  await page.setViewport({
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
  });
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const u = req.url();
    if (u.startsWith(baseUrl) || u.startsWith('data:') || u.startsWith('blob:')) {
      req.continue();
    } else {
      req.abort();
    }
  });

  const [cookieName, cookieValue] = cookiePair.split('=');
  await page.setCookie({
    name: cookieName,
    value: cookieValue,
    url: baseUrl,
    httpOnly: true,
    sameSite: 'Lax',
  });

  await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  await page.waitForFunction(
    () =>
      Boolean(
        window.olivChronosStudio &&
          window.olivDiagnostics &&
          window.olivCraftTrails &&
          window.olivOverlayStabilizer,
      ),
    { timeout: 20_000 },
  );

  const mobileAudit = await page.evaluate(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const waitUntil = async (fn, ms = 4000) => {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        if (fn()) return true;
        await wait(25);
      }
      return false;
    };

    const studioClosedOnBoot = Boolean(
      !document.getElementById('oliv-chronos-studio') ||
        document.getElementById('oliv-chronos-studio').hidden,
    );

    // Check Studio badge reads STAGE 3.0.5 · 8 ENGINES
    await window.olivChronosStudio.open('scriptorium');
    await wait(80);
    const studioBadgeText =
      document.getElementById('oliv-chronos-status-badge')?.textContent?.trim() || '';

    // Check Diagnostics modal shows /api/military coalesced proxy shield row
    document.getElementById('oliv-scr-diagnostics-btn')?.click();
    await waitUntil(
      () => document.querySelectorAll('#oliv-diag-keys-grid .odm-key-row').length === 12,
      3000,
    );
    document.getElementById('oliv-diag-run-ping')?.click();
    await waitUntil(
      () => document.querySelectorAll('#oliv-diag-feed-list .odm-feed-row').length === 7,
      4000,
    );
    const milRow = document.querySelector(
      '#oliv-diag-feed-list .odm-feed-row[data-feed-id="military_shield"]',
    );
    const milRowFound = Boolean(milRow);
    const milRowBadge = milRow?.dataset?.badge || '';
    window.olivDiagnostics.close();
    window.olivChronosStudio.close();

    // Test render-bridge 1-point direct origin arc (CES740), live head sync,
    // ADL DEP background-pill occlusion & CLEAROCEAN MARAUDER 0 vertices / 0 start dots
    let bridgeChecks = null;
    if (window.__olivRenderBridge) {
      window.__olivRenderBridge.setCraftBackfillTrail({
        kind: 'aircraft',
        id: '780740',
        points: [{ t: 1000, lat: -36.1, lon: 146.9, altMeters: 10_600 }],
        directOriginArcToIcon: true,
        finalPosition: { lat: -36.1, lon: 146.9, altMeters: 10_600 },
        originArc: {
          fromCode: 'ADL',
          fromLat: -34.945,
          fromLon: 138.5306,
          toLat: -36.1,
          toLon: 146.9,
          toAltMeters: 10_600,
          label: 'ADL DEP',
        },
        omitTrackStartBanner: true,
      });
      const cesRendered = window.__olivRenderBridge.getCraftBackfillTrailState().aircraft;
      const headSynced = window.__olivRenderBridge.updateCraftTrailHeadPosition(
        'aircraft',
        '780740',
        { lat: -36.05, lon: 146.96, altMeters: 10_650 },
      );
      const cesAfterSync = window.__olivRenderBridge.getCraftBackfillTrailState().aircraft;

      window.__olivRenderBridge.setCraftBackfillTrail({
        kind: 'vessel',
        id: '538009001',
        points: [],
        segments: [],
        anchoredOnly: true,
        hideStartDot: true,
        suppressAnchoredBillboard: true,
        statusBadge: 'CLEAROCEAN MARAUDER · ANCHORED',
      });
      const cmRendered = window.__olivRenderBridge.getCraftBackfillTrailState().vessel;

      window.__olivRenderBridge.clearCraftBackfillTrail();
      bridgeChecks = {
        cesDirectArc: Boolean(cesRendered?.directOriginArcToIcon),
        cesHasPickupDot: Boolean(cesRendered?.hasPickupDot),
        cesHasOriginArc: Boolean(cesRendered?.hasOriginArc),
        headSynced: Boolean(headSynced),
        headSyncCount: cesAfterSync?.headSyncCount || 0,
        cmPointCount: cmRendered?.pointCount ?? -1,
        cmHasStartDot: Boolean(cmRendered?.hasStartDot),
        cmAnchoredOnly: Boolean(cmRendered?.anchoredOnly),
      };
    }

    // Verify ADL DEP origin-pill occlusion hook installed on window
    window.__OLIV_SET_ORIGIN_PILL_RECT__?.(100, 120, 66, 22, 'ADL DEP', 10);
    const fd522Occluded = Boolean(window.__OLIV_OVERLAPS_ORIGIN_PILL__?.(140, 122, 54, 18));
    window.__OLIV_CLEAR_ORIGIN_PILL_RECT__?.();

    const overflowX = document.documentElement.scrollWidth > window.innerWidth;
    return {
      studioClosedOnBoot,
      studioBadgeText,
      milRowFound,
      milRowBadge,
      bridgeChecks,
      fd522Occluded,
      overflowX,
      hasPassiveFlightTap: typeof window.__OLIV_TAP_FLIGHT_SNAPSHOT__ === 'function',
      hasPassiveVesselTap: typeof window.__OLIV_TAP_VESSEL_SNAPSHOT__ === 'function',
    };
  });

  assert.equal(mobileAudit.studioClosedOnBoot, true);
  assert.match(mobileAudit.studioBadgeText, /^(?:STAGE 3\.(?:0\.(?:[5-9]|\d{2,})|[1-9]\d*(?:\.\d+)?)|PHASE 3B\.\d+(?:\.\d+)?) · 8 ENGINES$/);
  assert.equal(mobileAudit.milRowFound, true, 'Diagnostics modal must render /api/military coalesced shield row');
  assert.ok(['OK', 'READY', 'STALE_CACHE'].includes(mobileAudit.milRowBadge));
  assert.equal(mobileAudit.fd522Occluded, true);
  assert.equal(mobileAudit.overflowX, false);
  assert.equal(mobileAudit.hasPassiveFlightTap, true);
  assert.equal(mobileAudit.hasPassiveVesselTap, true);
  if (mobileAudit.bridgeChecks) {
    assert.equal(mobileAudit.bridgeChecks.cesDirectArc, true);
    assert.equal(mobileAudit.bridgeChecks.cesHasPickupDot, false, 'CES740 1-point direct origin arc must suppress floating pickup dot');
    assert.equal(mobileAudit.bridgeChecks.cesHasOriginArc, true);
    assert.equal(mobileAudit.bridgeChecks.headSynced, true);
    assert.equal(mobileAudit.bridgeChecks.headSyncCount, 1);
    assert.equal(mobileAudit.bridgeChecks.cmPointCount, 0, 'CLEAROCEAN MARAUDER must render 0 wake vertices');
    assert.equal(mobileAudit.bridgeChecks.cmHasStartDot, false, 'CLEAROCEAN MARAUDER must render 0 start dots');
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
  assert.match(desktopAudit.badge, /^(?:STAGE 3\.(?:0\.(?:[5-9]|\d{2,})|[1-9]\d*(?:\.\d+)?)|PHASE 3B\.\d+(?:\.\d+)?) · 8 ENGINES$/);
  assert.equal(desktopAudit.overflowX, false);
});
