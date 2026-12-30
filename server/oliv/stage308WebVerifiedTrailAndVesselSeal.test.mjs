/**
 * Stage 3.0.8-RC1 — Web-Verified Flight & Maritime Precision Seal Verification Suite
 * (`server/oliv/stage308WebVerifiedTrailAndVesselSeal.test.mjs`).
 *
 * Verifies all 6 Stage 3.0.8 acceptance gates under `NODE_ENV=production` +
 * `OLIV_STATELESS_NO_CACHE=1` + headless Chrome (`390x844` & `1440x900`):
 *   1. `OXJ` `180°` circuit reversal (`east -> 180° turn west -> 180° turn east`)
 *      retains 100% of earlier loop breadcrumbs (`0` forward half-plane loop
 *      deletion), and `OXK` `144 kt` `3.5°/s` `180°` turn keeps apex fixes and
 *      produces smooth heading-tangent curves (`<= 8°` step deflection).
 *   2. `/api/vessels` parses Open Waters' GeoJSON `FeatureCollection`
 *      (`bbox=minLat,minLon,maxLat,maxLon&max_age=2h&max_age_moving=30m`),
 *      responds `< 1,200 ms` with schema-exact `HTTP 200` (`partial: false`,
 *      `0` `"signal timed out"` errors) over dry central-Australian desert
 *      bboxes (`0` vessels) and under simulated `5s` slow Open Waters upstream
 *      via the warm `30m` rolling store, and sanitizes `SUSANI???0` -> `SUSANI`.
 *   3. Hard `2.2 kt` `ANCHORED` guard keeps `MSC KATYA R.` (`16.7 kt`,
 *      `navStatus = 1`) and `V GAS OHIO` (`15.3 kt`, `11h`-stale single fix)
 *      underway, renders `STALE · 11h` cleanly in the card header with `0`
 *      bottom-row `S...` clipping, and preserves `ANCHORED` on `0.0–1.1 kt`
 *      anchored tankers (`NORD MIYABI`, `CSK VALIANT`) and `ANCHORED · Xh` on
 *      stale anchored craft (`NIKOLAOS A`).
 *   4. Barometric-exact splitting + 4 pre-allocated live-tail band slots render
 *      a 2-point mountain descent (`P_0` at `10,800 ft` -> `8PO` at `8,850 ft`
 *      = `2,697.5 m` baro over `1,100 m` terrain where `renderAltM > 3,400 m`)
 *      with an exact `3,000 m` `baroAltM` split from cyan (`#29e3ff`) into gold
 *      (`#ffd84d`) at the aircraft tail with `0` per-frame heap allocations.
 *   5. `JST185` (`PER -> CHC` `FL350`) geodesic-shell origin arc clips cleanly
 *      at Earth's sea-level surface-subpoint `EllipsoidalOccluder` horizon limb
 *      (`0` downward sky-triangle hooks), `vrs-standing-data.adsb.lol` + `65 km`
 *      TMA validation resolves `TGW59` (`10,325 ft` Runway-16-to-NW SID turn
 *      `24 km` from `MEL` on `MEL -> SIN`) with a 4-band runway climb ramp +
 *      `MEL DEP`, `+14 px` occlusion pads `DEP`/`TAKEOFF`, and `< 18 px`
 *      zoomed-out pickup dots auto-hide (`VOZ684`).
 *   6. Unified OpenSky OAuth2 trims credentials, retries `502`, treats `404` as
 *      clean `200` empty track, shares cache with `/api/flights/track`, fires
 *      `0` unsolicited background timers or browser CORS calls, skips retired
 *      `globe.adsb.lol` `trace_full`, parks `401/403` military providers
 *      (`airplanes.live` / `adsb.one`) for `>= 6h` while failing over cleanly
 *      to `adsb.lol/v2/mil` (`OLIV-Planetary-Engine/3.0` UA), preserves `0`
 *      tracked upstream diffs and `485,368` B across the 4 Chronos seeds, and
 *      shows `STAGE 3.0.8 · 8 ENGINES` in Studio.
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
  buildAerodynamicAircraftSpline,
  buildRunwayClimbRamp,
  buildSurfaceClippedOriginArc,
  computeMaxSegmentDeflectionDeg,
  filterAircraftKinematicSpikes,
  filterClientVesselAnchorJitter,
  formatVesselCardHeaderStatus,
  geodeticToWgs84Ecef,
  lockTrailToRenderedIcon,
  sanitizeClientVesselName,
  shouldHidePickupDot,
  splitTrackByAltitudeBands,
  validateClientRouteKinematics,
} from '../../src/oliv/craftTrails.mjs';
import { ORIGIN_PILL_OCCLUSION_MARGIN_PX } from '../../src/oliv/overlayStabilizer.mjs';
import { injectOlivRuntimeHooks } from '../../src/oliv/viteOlivPlugin.mjs';
import {
  ADSB_FI_V2_MIL_URL,
  ADSB_LOL_V2_MIL_URL,
  ADSB_ONE_MIL_URL,
  AIRPLANES_LIVE_MIL_URL,
  MILITARY_AUTH_LOCKOUT_BASE_MS,
  OLIV_PLANETARY_USER_AGENT,
  createAdsbFiSerializer,
  createMilitaryShieldMiddleware,
  createPassiveResponseTapMiddleware,
} from './adsbFeedShield.mjs';
import {
  isAllowedOlivRepoPath,
  shouldSkipMissingDistInCi,
} from './ciDistGuard.mjs';
import { createCloudRunServer } from './cloudrunServer.mjs';
import {
  OPENSKY_OAUTH_TIMEOUT_MS,
  OPENSKY_OAUTH_TOKEN_URL,
  OPENSKY_TRACKS_URL,
  OPENSKY_UNAUTH_LOCKOUT_MS,
  VRS_STANDING_DATA_ROUTES_BASE,
  createCraftTracksMiddleware,
  createOpenSkyOAuthTokenManager,
  createOpenSkyTracksBreaker,
  createStockTrackBackfillShieldMiddleware,
  filterVesselAnchorJitter,
  formatVesselHeaderStatus,
  resolveCallsignRoute,
  validateCandidateRouteKinematics,
} from './craftTracks.mjs';
import { runLiveFeedDiagnostics } from './diagnosticsRoutes.mjs';
import { createServerTrackRecorder } from './openSkyCircuitBreaker.mjs';
import {
  OPENWATERS_RESPONSE_DEADLINE_MS,
  buildOpenWatersVesselsUrl,
  createOpenWatersVesselsMiddleware,
  resolveOpenWatersBboxes,
  sanitizeAisVesselName,
} from './openWatersAis.mjs';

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
  const b =
    sharedBrowser || (await PREWARMED_BROWSER_PROMISE.catch(() => null));
  if (b) await b.close().catch(() => {});
});

function createMockReqRes(urlPath, method = 'GET') {
  const headers = {};
  let statusCode = 200;
  let bodyStr = '';
  let resolveDone;
  const done = new Promise((resolve) => {
    resolveDone = resolve;
  });
  const req = {
    url: urlPath,
    originalUrl: urlPath,
    method,
    headers: { host: 'localhost:4173' },
  };
  const res = {
    statusCode: 200,
    writableEnded: false,
    destroyed: false,
    setHeader(k, v) {
      headers[String(k).toLowerCase()] = String(v);
    },
    getHeader(k) {
      return headers[String(k).toLowerCase()];
    },
    writeHead(code, hdrs = {}) {
      statusCode = code;
      this.statusCode = code;
      for (const [k, v] of Object.entries(hdrs)) {
        headers[String(k).toLowerCase()] = String(v);
      }
      return this;
    },
    write(chunk) {
      if (chunk) {
        bodyStr += Buffer.isBuffer(chunk)
          ? chunk.toString('utf8')
          : String(chunk);
      }
      return true;
    },
    end(chunk) {
      if (chunk) {
        bodyStr += Buffer.isBuffer(chunk)
          ? chunk.toString('utf8')
          : String(chunk);
      }
      this.writableEnded = true;
      resolveDone({
        status: statusCode,
        headers,
        body: bodyStr,
        json: () => JSON.parse(bodyStr),
      });
    },
  };
  return { req, res, done };
}

function advanceLatLon(lat, lon, bearingDeg, distMeters) {
  const R = 6378137.0;
  const brg = (bearingDeg * Math.PI) / 180;
  const dLat = ((distMeters * Math.cos(brg)) / R) * (180 / Math.PI);
  const dLon =
    ((distMeters * Math.sin(brg)) / (R * Math.cos((lat * Math.PI) / 180))) *
    (180 / Math.PI);
  return { lat: lat + dLat, lon: lon + dLon };
}

/* -------------------------------------------------------------------------- */
/* GATE 1: OXJ 180° CIRCUIT LOOPS & OXK 144 KT HEADING-TANGENT HAIRPIN CURVES */
/* -------------------------------------------------------------------------- */

test('Stage 3.0.8 Gate 1: OXJ 180° circuit reversal retains 100% of earlier loop breadcrumbs & OXK 144 kt 3.5°/s 180° turn keeps apexes with <= 8° step deflection', () => {
  const baseSec = 1_760_000_000;

  // 1A. OXJ 180° training circuit: east -> 180° turn west -> 180° turn east
  // Earlier eastbound + westbound breadcrumbs sit strictly ahead of P_icon along +East!
  const oxjPoints = [
    // Leg 1: Eastbound (090°) at 4,775 ft
    { t: baseSec - 260, lat: -34.78, lon: 138.55, altMeters: 1455, baroAltM: 1455, trackDeg: 90, speed: 120 },
    { t: baseSec - 220, lat: -34.78, lon: 138.58, altMeters: 1455, baroAltM: 1455, trackDeg: 90, speed: 120 },
    { t: baseSec - 180, lat: -34.78, lon: 138.61, altMeters: 1460, baroAltM: 1460, trackDeg: 90, speed: 120 },
    // 180° left turn to West (270°)
    { t: baseSec - 160, lat: -34.772, lon: 138.622, altMeters: 1465, baroAltM: 1465, trackDeg: 0, speed: 118 },
    { t: baseSec - 140, lat: -34.764, lon: 138.61, altMeters: 1470, baroAltM: 1470, trackDeg: 270, speed: 120 },
    // Leg 2: Westbound (270°) back past the east end
    { t: baseSec - 100, lat: -34.764, lon: 138.58, altMeters: 1470, baroAltM: 1470, trackDeg: 270, speed: 120 },
    { t: baseSec - 60, lat: -34.764, lon: 138.55, altMeters: 1470, baroAltM: 1470, trackDeg: 270, speed: 120 },
    // 180° turn back to East (090°) — aircraft now faces directly toward earlier breadcrumbs at lon 138.58..138.622!
    { t: baseSec - 40, lat: -34.771, lon: 138.542, altMeters: 1470, baroAltM: 1470, trackDeg: 180, speed: 118 },
    { t: baseSec - 20, lat: -34.778, lon: 138.552, altMeters: 1471, baroAltM: 1471, trackDeg: 90, speed: 120 },
  ];
  const oxjIcon = {
    lat: -34.778,
    lon: 138.562,
    renderAltitudeM: 1471,
    baroAltM: 1471,
    tIconSec: baseSec,
    headingDeg: 90,
  };

  const locked = lockTrailToRenderedIcon(oxjPoints, oxjIcon);
  assert.equal(
    locked.strippedNoseOvershootCount,
    0,
    'OXJ earlier circuit breadcrumbs lying ahead in forward half-plane must NEVER be deleted',
  );
  assert.equal(
    locked.priorCount,
    oxjPoints.length,
    `OXJ must retain 100% of all ${oxjPoints.length} circuit breadcrumbs; got ${locked.priorCount}`,
  );
  // Confirm eastern turn-apex breadcrumbs (lon > oxjIcon.lon) survived intact
  const eastLoopPts = locked.points.filter((p) => p.lon > oxjIcon.lon + 0.015);
  assert.ok(
    eastLoopPts.length >= 5,
    `Earlier forward half-plane loop vertices must remain intact; got ${eastLoopPts.length}`,
  );

  // Confirm spline also keeps 100% of the historical loop
  const oxjSpline = buildAerodynamicAircraftSpline(locked.points, {
    liveTrackDeg: 90,
    speedKt: 120,
  });
  const eastSplinePts = oxjSpline.points.filter((p) => p.lon > oxjIcon.lon + 0.015);
  assert.ok(
    eastSplinePts.length >= 10,
    `OXJ smoothed circuit spline must preserve eastern loop; got ${eastSplinePts.length} eastern vertices`,
  );

  // Tail-anchor clearance trimming STILL trims genuine nose overshoot ONLY in final 1–2 poll fixes
  // within dt <= 15s, dist < 1,200 m, and local deflection < 25°
  const straightWithFinalJitter = [
    { t: baseSec - 60, lat: -34.93, lon: 138.55, altMeters: 3000 },
    { t: baseSec - 25, lat: -34.93, lon: 138.58, altMeters: 3000 },
    { t: baseSec - 4, lat: -34.93, lon: 138.604, altMeters: 3000 }, // ~365m ahead of icon, dt=4s, 0° deflection
  ];
  const trimmedTail = lockTrailToRenderedIcon(straightWithFinalJitter, {
    lat: -34.93,
    lon: 138.6,
    renderAltitudeM: 3000,
    tIconSec: baseSec,
    headingDeg: 90,
  });
  assert.equal(trimmedTail.strippedNoseOvershootCount, 1);

  // 1B. OXK 144 kt trainer banking 3.5°/s through a 180° reversal across 9s poll intervals
  const speedMps = 144 * 0.514444; // 74.08 m/s
  const oxkRaw = [];
  let curLat = -34.8;
  let curLon = 138.6;
  let curHdg = 90;
  let tCur = baseSec - 200;
  // 2 straight lead-in points
  for (let i = 0; i < 2; i += 1) {
    oxkRaw.push({
      t: tCur,
      lat: curLat,
      lon: curLon,
      altMeters: 1189,
      baroAltM: 1189,
      trackDeg: curHdg,
      speed: 144,
    });
    const next = advanceLatLon(curLat, curLon, curHdg, speedMps * 9);
    curLat = next.lat;
    curLon = next.lon;
    tCur += 9;
  }
  // 180° turn at 3.5°/s (~51.4s -> 6 poll intervals of 9s = 31.5°/poll)
  for (let s = 0; s < 6; s += 1) {
    const midHdg = (curHdg - 15.75 + 360) % 360;
    const next = advanceLatLon(curLat, curLon, midHdg, speedMps * 9);
    curHdg = (curHdg - 31.5 + 360) % 360;
    curLat = next.lat;
    curLon = next.lon;
    tCur += 9;
    oxkRaw.push({
      t: tCur,
      lat: curLat,
      lon: curLon,
      altMeters: 1189,
      baroAltM: 1189,
      trackDeg: Math.round(curHdg * 10) / 10,
      speed: 144,
    });
  }
  // 2 straight exit points heading West (~261°)
  for (let i = 0; i < 2; i += 1) {
    const next = advanceLatLon(curLat, curLon, curHdg, speedMps * 9);
    curLat = next.lat;
    curLon = next.lon;
    tCur += 9;
    oxkRaw.push({
      t: tCur,
      lat: curLat,
      lon: curLon,
      altMeters: 1189,
      baroAltM: 1189,
      trackDeg: Math.round(curHdg * 10) / 10,
      speed: 144,
    });
  }

  const spikeResult = filterAircraftKinematicSpikes(oxkRaw, { speedKt: 144 });
  assert.equal(
    spikeResult.removedSpikeCount,
    0,
    `OXK 144 kt 3.5°/s 180° turn apex fixes must NEVER be dropped; dropped ${spikeResult.removedSpikeCount}`,
  );
  assert.equal(spikeResult.points.length, oxkRaw.length);

  // Confirm heading-tangent hairpin curve achieves <= 8° max consecutive step deflection!
  const oxkSpline = buildAerodynamicAircraftSpline(spikeResult.points, {
    liveTrackDeg: curHdg,
    speedKt: 144,
  });
  assert.ok(
    oxkSpline.hairpinGuidedCount >= 1,
    'OXK 180° turn with >=25° trackDeg deltas must activate heading-tangent hairpin curves',
  );
  const maxStepDefl = computeMaxSegmentDeflectionDeg(oxkSpline.points);
  assert.ok(
    maxStepDefl <= 8.0,
    `OXK 180° hairpin spline max step deflection must be <= 8°; got ${maxStepDefl.toFixed(2)}°`,
  );

  // Confirm genuine single-fix out-and-back glitch inside 20s IS still rejected
  const glitchTrack = [
    { t: baseSec - 30, lat: -34.9, lon: 138.5, altMeters: 5000, speed: 350 },
    { t: baseSec - 20, lat: -34.9, lon: 138.52, altMeters: 5000, speed: 350 },
    { t: baseSec - 14, lat: -34.88, lon: 138.49, altMeters: 5000, speed: 350 }, // wild out-and-back spike!
    { t: baseSec - 10, lat: -34.9, lon: 138.54, altMeters: 5000, speed: 350 },
    { t: baseSec, lat: -34.9, lon: 138.56, altMeters: 5000, speed: 350 },
  ];
  const glitchClean = filterAircraftKinematicSpikes(glitchTrack, { speedKt: 350 });
  assert.equal(
    glitchClean.removedSpikeCount,
    1,
    'Single-fix out-and-back ADS-B glitch inside 20s must still be dropped',
  );
});

/* -------------------------------------------------------------------------- */
/* GATE 2: < 1.2s GEOJSON ROLLING-STORE /api/vessels SHIELD & SUSANI SANITIZER */
/* -------------------------------------------------------------------------- */

test('Stage 3.0.8 Gate 2: /api/vessels parses Open Waters GeoJSON FeatureCollection (south,west,north,east & max_age_moving=30m), responds < 1.2s on desert & 5s slow upstream, and sanitizes SUSANI???0 -> SUSANI', async () => {
  assert.equal(OPENWATERS_RESPONSE_DEADLINE_MS, 1_200);
  assert.equal(sanitizeAisVesselName('SUSANI???0'), 'SUSANI');
  assert.equal(sanitizeAisVesselName('V GAS OHIO@@@@'), 'V GAS OHIO');
  assert.equal(sanitizeClientVesselName('SUSANI???0'), 'SUSANI');

  // Auto-fix swapped lon,lat bbox and enforce south,west,north,east + max_age=2h&max_age_moving=30m
  const fixedResolved = resolveOpenWatersBboxes(
    new URLSearchParams('bbox=137,-36,139,-34'),
  );
  const fixedUrl = buildOpenWatersVesselsUrl(fixedResolved.bboxes);
  assert.ok(
    decodeURIComponent(fixedUrl).includes('bbox=-36,137,-34,139'),
    `Swapped bbox must auto-fix to south,west,north,east; got ${fixedUrl}`,
  );
  assert.ok(fixedUrl.includes('max_age=2h'));
  assert.ok(fixedUrl.includes('max_age_moving=30m'));

  // Antimeridian split & [-85, 85] clamping
  const splitResolved = resolveOpenWatersBboxes(
    new URLSearchParams('bbox=-95,170,92,-170'),
  );
  assert.equal(splitResolved.bboxes.length, 2);
  assert.ok(splitResolved.bboxes[0][0] >= -85 && splitResolved.bboxes[0][2] <= 85);
  assert.ok(splitResolved.bboxes[1][0] >= -85 && splitResolved.bboxes[1][2] <= 85);

  // Mock Open Waters returning GeoJSON FeatureCollection for SA coast, empty FeatureCollection
  // for dry central Australian desert, and simulating a 5s hang on subsequent slow poll
  let slowMode = false;
  let capturedAuth = '';
  let capturedUa = '';
  let capturedBboxUrl = '';
  const upstashSnapshots = new Map();
  const mockUpstashStore = {
    isEnabled: () => true,
    async getWarmVesselSnapshot() {
      return upstashSnapshots.get('oliv:vessels:warm_snapshot') || null;
    },
    async setWarmVesselSnapshot(payload) {
      upstashSnapshots.set('oliv:vessels:warm_snapshot', payload);
      return true;
    },
  };

  let fakeNowMs = 1_760_000_000_000;
  const vesselsMw = createOpenWatersVesselsMiddleware({
    env: () => ({ OPENWATERS_API_KEY: '  ow_test_key_308 \n' }),
    now: () => fakeNowMs,
    upstashTrackStore: mockUpstashStore,
    responseDeadlineMs: 220, // fast unit-test deadline (production default is 1,200 ms)
    timeoutMs: 6_000,
    fetchImpl: async (url, init = {}) => {
      const href = decodeURIComponent(String(url));
      capturedBboxUrl = href;
      capturedAuth = init.headers?.Authorization || '';
      capturedUa = init.headers?.['User-Agent'] || '';
      if (slowMode) {
        // Simulate 5-second slow Open Waters upstream
        await new Promise((r) => setTimeout(r, 5_000).unref?.());
      }
      if (href.includes('bbox=-26,131,-22,135')) {
        return new Response(
          JSON.stringify({ type: 'FeatureCollection', features: [] }),
          { status: 200, headers: { 'Content-Type': 'application/geo+json' } },
        );
      }
      return new Response(
        JSON.stringify({
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [138.48, -34.82] },
              properties: {
                mmsi: '503112233',
                name: 'SUSANI???0',
                sog: 12.4,
                cog: 185,
                heading: 184,
                nav_status: 0,
                seen: 25,
                ship_type: 70,
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/geo+json' } },
      );
    },
  });

  // 2A. Live GeoJSON FeatureCollection parse + SUSANI???0 sanitization
  const r1 = createMockReqRes('/?bbox=-36,137,-34,139');
  await vesselsMw(r1.req, r1.res, () => {});
  const res1 = await r1.done;
  assert.equal(res1.status, 200);
  const j1 = res1.json();
  assert.equal(j1.partial, false);
  assert.equal(j1.degraded, false);
  assert.equal(j1.status, 'live');
  assert.equal(j1.error, null);
  assert.equal(j1.rows.length, 1);
  assert.equal(
    j1.rows[0].name,
    'SUSANI',
    `AIS 6-bit corrupt tail SUSANI???0 must sanitize to SUSANI; got ${j1.rows[0].name}`,
  );
  assert.equal(capturedAuth, 'Bearer ow_test_key_308');
  assert.equal(capturedUa, OLIV_PLANETARY_USER_AGENT);
  assert.ok(capturedBboxUrl.includes('bbox=-36,137,-34,139'));
  assert.ok(capturedBboxUrl.includes('max_age=2h'));
  assert.ok(capturedBboxUrl.includes('max_age_moving=30m'));
  assert.ok(upstashSnapshots.has('oliv:vessels:warm_snapshot'));

  // 2B. Dry central Australian desert bbox (0 vessels) -> clean HTTP 200 empty response
  const rDesert = createMockReqRes('/?bbox=-26,131,-22,135');
  await vesselsMw(rDesert.req, rDesert.res, () => {});
  const resDesert = await rDesert.done;
  assert.equal(resDesert.status, 200);
  const jDesert = resDesert.json();
  assert.equal(jDesert.rows.length, 0);
  assert.equal(jDesert.partial, false);
  assert.equal(jDesert.degraded, false);
  assert.equal(jDesert.refreshing, false);
  assert.equal(jDesert.status, 'live');
  assert.equal(jDesert.error, null);
  assert.ok(jDesert.newestPositionAt > 0);
  assert.ok(jDesert.lastMessageAt > 0);
  assert.ok(!JSON.stringify(jDesert).toLowerCase().includes('signal timed out'));

  // 2C. Advance 30s past 20s RAM window & enable 5s slow upstream -> MUST respond < 1,200 ms from warm store!
  fakeNowMs += 30_000;
  slowMode = true;
  const t0 = performance.now();
  const rSlow = createMockReqRes('/?bbox=-36,137,-34,139');
  await vesselsMw(rSlow.req, rSlow.res, () => {});
  const resSlow = await rSlow.done;
  const elapsedMs = performance.now() - t0;
  assert.equal(resSlow.status, 200);
  assert.ok(
    elapsedMs < 1_200,
    `Slow 5s Open Waters upstream must return warm rolling store < 1,200 ms; took ${Math.round(elapsedMs)} ms`,
  );
  assert.equal(
    resSlow.headers['x-data-stale'],
    undefined,
    'Warm rolling store <= 180s old must omit X-Data-Stale header',
  );
  const jSlow = resSlow.json();
  assert.equal(jSlow.partial, false);
  assert.equal(jSlow.degraded, false);
  assert.equal(jSlow.error, null);
  assert.equal(jSlow.rows.length, 1);
  assert.equal(jSlow.rows[0].name, 'SUSANI');
  assert.ok(!JSON.stringify(jSlow).toLowerCase().includes('signal timed out'));
});

/* -------------------------------------------------------------------------- */
/* GATE 3: HARD 2.2 KT ANCHORED GUARD & UNCLIPPED TOP-RIGHT HEADER PILLS      */
/* -------------------------------------------------------------------------- */

test('Stage 3.0.8 Gate 3: Hard 2.2 kt ANCHORED guard protects MSC KATYA R. (16.7 kt, navStatus=1) & V GAS OHIO (15.3 kt, 11h stale), strips bottom-row S... clipping, and preserves ANCHORED on 0.0-1.1 kt tankers', () => {
  const nowSec = 1_760_000_000;

  // 3A. MSC KATYA R. (16.7 kt underway with stale crew navStatus = 1 At anchor)
  const katyaPts = [
    { t: nowSec - 600, lat: -35.1, lon: 138.2, speed: 16.5 },
    { t: nowSec - 300, lat: -35.06, lon: 138.24, speed: 16.7 },
    { t: nowSec, lat: -35.02, lon: 138.28, speed: 16.7 },
  ];
  const katyaSrv = filterVesselAnchorJitter(katyaPts, 16.7, {
    mmsi: '636092811',
    name: 'MSC KATYA R.',
    navStatus: 1,
    destination: 'ADELAIDE ANCHORAGE',
    nowSec,
  });
  const katyaCli = filterClientVesselAnchorJitter(katyaPts, 16.7, {
    mmsi: '636092811',
    name: 'MSC KATYA R.',
    navStatus: 1,
    destination: 'ADELAIDE ANCHORAGE',
    nowSec,
  });
  assert.equal(katyaSrv.isAnchored, false, 'Server: 16.7 kt MSC KATYA R. must NEVER be ANCHORED');
  assert.equal(katyaSrv.isAton, false);
  assert.equal(katyaSrv.suppressWakeSpike, false);
  assert.equal(katyaCli.isAnchored, false, 'Client: 16.7 kt MSC KATYA R. must NEVER be ANCHORED');
  assert.equal(katyaCli.suppressWakeSpike, false);
  assert.equal(
    formatVesselHeaderStatus({
      isAnchored: katyaSrv.isAnchored,
      speedKt: 16.7,
      posEpochSec: nowSec - 60,
      nowSec,
    }),
    null,
  );

  // 3B. V GAS OHIO (15.3 kt, single 11h-stale fix) -> underway, header pill `STALE · 11h`
  const vGasEpoch = nowSec - 11 * 3600 - 120;
  const vGasPts = [{ t: vGasEpoch, lat: -35.4, lon: 137.9, speed: 15.3 }];
  const vGasSrv = filterVesselAnchorJitter(vGasPts, 15.3, {
    mmsi: '374882000',
    name: 'V GAS OHIO',
    navStatus: 0,
    nowSec,
  });
  assert.equal(vGasSrv.isAnchored, false, '15.3 kt single stale fix V GAS OHIO must NEVER be ANCHORED');
  const vGasHeader = formatVesselHeaderStatus({
    isAnchored: vGasSrv.isAnchored,
    speedKt: 15.3,
    posEpochSec: vGasEpoch,
    nowSec,
  });
  assert.equal(vGasHeader, 'STALE · 11h');
  assert.equal(
    formatVesselCardHeaderStatus({
      isAnchored: false,
      speedKt: 15.3,
      posEpochSec: vGasEpoch,
      nowSec,
    }),
    'STALE · 11h',
  );

  // 3C. Genuine anchored tankers (NORD MIYABI 0.4 kt fresh, CSK VALIANT 1.1 kt fresh, NIKOLAOS A 0.2 kt 4h stale)
  const nordPts = [
    { t: nowSec - 1800, lat: -35.0, lon: 138.3, speed: 0.3 },
    { t: nowSec - 600, lat: -35.0005, lon: 138.3004, speed: 0.4 },
    { t: nowSec - 120, lat: -35.0002, lon: 138.3001, speed: 0.4 },
  ];
  const nordSrv = filterVesselAnchorJitter(nordPts, 0.4, {
    mmsi: '563111000',
    name: 'NORD MIYABI',
    navStatus: 1,
    nowSec,
  });
  assert.equal(nordSrv.isAnchored, true);
  assert.equal(
    formatVesselHeaderStatus({
      isAnchored: true,
      speedKt: 0.4,
      posEpochSec: nowSec - 120,
      nowSec,
    }),
    'ANCHORED',
  );

  const cskSrv = filterVesselAnchorJitter(
    [
      { t: nowSec - 1500, lat: -38.34, lon: 144.74, speed: 1.0 },
      { t: nowSec - 300, lat: -38.341, lon: 144.742, speed: 1.1 },
    ],
    1.1,
    { mmsi: '563222000', name: 'CSK VALIANT', navStatus: 1, nowSec },
  );
  assert.equal(cskSrv.isAnchored, true);
  assert.equal(
    formatVesselHeaderStatus({
      isAnchored: true,
      speedKt: 1.1,
      posEpochSec: nowSec - 300,
      nowSec,
    }),
    'ANCHORED',
  );

  const nikolaosHeader = formatVesselHeaderStatus({
    isAnchored: true,
    speedKt: 0.2,
    posEpochSec: nowSec - 4 * 3600 - 60,
    nowSec,
  });
  assert.equal(nikolaosHeader, 'ANCHORED · 4h');

  // 3D. Verify transformed `src/layers/vessels/cards.js` strips trailing `· STALE` from bottom row
  // and enforces hard 2.2 kt guard + SUSANI???0 sanitization
  const cardsPath = path.join(REPO_ROOT, 'src', 'layers', 'vessels', 'cards.js');
  const cardsSrc = readFileSync(cardsPath, 'utf8');
  const transformedCards = injectOlivRuntimeHooks(cardsSrc, cardsPath);
  assert.ok(
    transformedCards.includes('const physicalUnderway = speedKn === null || speedKn > 2.2;'),
    'Transformed cards.js must enforce hard 2.2 kt physical guard',
  );
  assert.ok(
    !transformedCards.includes('${staleTag ? ` · ${staleTag}` : \'\'}'),
    'Transformed cards.js must strip trailing `· STALE` from bottom MMSI/POS row (0 `S...` clipping)',
  );
  assert.ok(
    transformedCards.includes('ANCHORED · ${olivAgeTag}'),
    'Transformed cards.js must render unclipped `ANCHORED · Xh` header pills',
  );
  assert.ok(
    transformedCards.includes('STALE · ${olivAgeTag}'),
    'Transformed cards.js must render unclipped `STALE · 11h` header pills',
  );
});

/* -------------------------------------------------------------------------- */
/* GATE 4: BAROMETRIC-EXACT MOUNTAIN SPLITTING (8PO 8,850 FT)                 */
/* -------------------------------------------------------------------------- */

test('Stage 3.0.8 Gate 4: 8PO 2-point mountain descent (10,800 ft -> 8,850 ft over 1,100 m terrain where renderAltM > 3,400 m) splits at exact baroAltM=3,000 m into cyan (#29e3ff) -> gold (#ffd84d)', () => {
  // P_0: 10,800 ft (3,291.84 m baro), terrain 1,100 m -> renderAltM = 4,391.84 m
  // 8PO: 8,850 ft (2,697.48 m baro), terrain 1,100 m -> renderAltM = 3,797.48 m (> 3,400 m!)
  const p0BaroM = 10_800 * 0.3048;
  const p1BaroM = 8_850 * 0.3048;
  const descentPts = [
    {
      lat: -36.85,
      lon: 147.2,
      altMeters: p0BaroM + 1_100,
      renderAltM: p0BaroM + 1_100,
      baroAltM: p0BaroM,
    },
    {
      lat: -36.92,
      lon: 147.28,
      altMeters: p1BaroM + 1_100,
      renderAltM: p1BaroM + 1_100,
      baroAltM: p1BaroM,
    },
  ];
  const split = splitTrackByAltitudeBands(descentPts);
  assert.equal(split.insertedBoundaryCount, 1, 'Must insert exact 3,000 m barometric split vertex');
  assert.equal(split.bands.length, 2);
  assert.equal(split.bands[0].color, '#29e3ff', 'Upper descent segment (> 3,000 m baro) must be cyan');
  assert.equal(
    split.bands[1].color,
    '#ffd84d',
    'Lower descent segment (8,850 ft = 2,697.5 m baro over mountains) must be GOLD (#ffd84d), NOT cyan',
  );
  // Confirm split boundary vertex has baroAltM === 3,000 AND interpolated renderAltM > 3,400 m (mountain-welded!)
  const boundaryPt = split.bands[0].points[split.bands[0].points.length - 1];
  assert.equal(boundaryPt.baroAltM, 3_000);
  assert.ok(
    boundaryPt.renderAltM > 3_400,
    `Boundary renderAltM must remain terrain-welded (> 3,400 m); got ${boundaryPt.renderAltM}`,
  );
});

/* -------------------------------------------------------------------------- */
/* GATE 5: JST185 SURFACE-SUBPOINT ORIGIN CLIP, VRS + TGW59 TMA RAMP & VOZ684 */
/* -------------------------------------------------------------------------- */

test('Stage 3.0.8 Gate 5: JST185 surface-subpoint EllipsoidalOccluder horizon clip (0 sky hooks), vrs-standing-data.adsb.lol + 65 km TMA SID ramp (TGW59 MEL DEP), +14 px occlusion & < 18 px VOZ684 dot hide', async () => {
  // 5A. JST185 (PER -> CHC FL350 = 10,668 m) clipped from camera over Christchurch (120 km altitude)
  const per = { lat: -31.9403, lon: 115.9669 };
  const chcP0 = { lat: -43.25, lon: 171.8, altMeters: 10_668 };
  const camOverChc = geodeticToWgs84Ecef(-43.4894, 172.5322, 120_000);
  const clippedArc = buildSurfaceClippedOriginArc({
    fromLat: per.lat,
    fromLon: per.lon,
    fromAltM: 0,
    toLat: chcP0.lat,
    toLon: chcP0.lon,
    toAltM: chcP0.altMeters,
    cameraEcef: camOverChc,
  });
  assert.ok(
    clippedArc.fullVertices.length >= 25 && clippedArc.fullVertices.length <= 192,
    `Origin arc must sample <= 20 km geodesic steps up to 192 vertices; got ${clippedArc.fullVertices.length}`,
  );
  assert.ok(
    clippedArc.limbVertex && clippedArc.limbVertex.isHorizonLimb === true,
    'JST185 PER -> CHC must clip far-side origin vertices behind sea-level horizon limb',
  );
  assert.ok(clippedArc.clippedCount > 50, `Expected > 50 far-side PER vertices clipped; got ${clippedArc.clippedCount}`);
  assert.ok(clippedArc.visibleVertices.length >= 2, 'Visible near-side portion of arc must remain rendered');
  // Confirm every visible vertex has its sea-level surface subpoint strictly on visible side of horizon
  for (const pt of clippedArc.visibleVertices) {
    const surf = geodeticToWgs84Ecef(pt.lat, pt.lon, 0);
    const dot = surf.x * camOverChc.x + surf.y * camOverChc.y + surf.z * camOverChc.z;
    const pSq = surf.x * surf.x + surf.y * surf.y + surf.z * surf.z;
    assert.ok(
      dot >= pSq * 0.9995,
      `Visible arc vertex (${pt.lat.toFixed(2)}, ${pt.lon.toFixed(2)}) surface subpoint must not dip behind horizon limb`,
    );
  }

  // 5B. vrs-standing-data.adsb.lol + 65 km TMA SID exemption for TGW59 (MEL -> SIN, 10,325 ft, 24 km from MEL turning NW from Runway 16)
  const mel = { code: 'MEL', iata: 'MEL', icao: 'YMML', name: 'Melbourne Airport', lat: -37.6733, lon: 144.8433 };
  const sin = { code: 'SIN', iata: 'SIN', icao: 'WSSS', name: 'Singapore Changi', lat: 1.3644, lon: 103.9915 };
  // Aircraft departed Runway 16 South (~160°), now 24 km SSW of MEL climbing 10,325 ft turning NW (315°)
  const tgwP0 = { lat: -37.88, lon: 144.78, altFt: 10_325, altMeters: 3_147, baroAltM: 3_147, t: 1_760_000_000 };
  const tgwPNow = { lat: -37.84, lon: 144.72, altFt: 11_400, altMeters: 3_475, baroAltM: 3_475, heading: 315, t: 1_760_000_030 };

  let vrsHit = 0;
  let routesetCalls = 0;
  const resolvedTgw = await resolveCallsignRoute('TGW59', {
    lat: tgwPNow.lat,
    lon: tgwPNow.lon,
    p0: tgwP0,
    pNow: tgwPNow,
    liveTrackDeg: 315,
    points: [tgwP0, tgwPNow],
    fetchImpl: async (url) => {
      const href = String(url);
      if (href === `${VRS_STANDING_DATA_ROUTES_BASE}/TG/TGW59.json`) {
        vrsHit += 1;
        return new Response(
          JSON.stringify({
            callsign: 'TGW59',
            airport_codes: 'YMML-WSSS',
            _airports: [
              { iata: 'MEL', icao: 'YMML', name: 'Melbourne Airport', lat: mel.lat, lon: mel.lon },
              { iata: 'SIN', icao: 'WSSS', name: 'Singapore Changi', lat: sin.lat, lon: sin.lon },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (href.includes('api.adsb.lol/v2/routeset')) {
        routesetCalls += 1;
      }
      return new Response('Not found', { status: 404 });
    },
  });
  assert.equal(vrsHit, 1, 'Must race static CC0 vrs-standing-data.adsb.lol route CDN');
  assert.equal(routesetCalls, 0, 'VRS hit passing 65 km TMA gate must spend 0 api.adsb.lol routeset quota');
  assert.equal(resolvedTgw?.originAirport?.code, 'MEL');
  assert.equal(resolvedTgw?.destinationAirport?.code, 'SIN');
  assert.equal(resolvedTgw?.kinematicVerdict?.tmaSidExempt, true);

  const clientVerdict = validateClientRouteKinematics(
    { originAirport: mel, destinationAirport: sin },
    { p0: tgwP0, pNow: tgwPNow, liveTrackDeg: 315, points: [tgwP0, tgwPNow] },
  );
  assert.equal(clientVerdict.valid, true);
  assert.equal(clientVerdict.tmaSidExempt, true);

  // Confirm high-altitude overflight (> 31,000 ft within < 32 km) is STILL rejected!
  const overflightVerdict = validateCandidateRouteKinematics(
    { originAirport: mel, destinationAirport: sin },
    {
      p0: { lat: -37.75, lon: 144.85, altFt: 36_000 },
      pNow: { lat: -37.8, lon: 144.85, altFt: 36_000 },
      liveTrackDeg: 180,
    },
  );
  assert.equal(overflightVerdict.valid, false);

  // Build 4-band runway climb ramp from MEL (0 m) into TGW59 P_0 (10,325 ft)
  const ramp = buildRunwayClimbRamp(mel, tgwP0, { nextPoint: tgwPNow });
  assert.ok(ramp, 'Validated departure <= 45 km & <= 18,000 ft must build a runway climb ramp');
  assert.equal(ramp.originMarker.label, 'MEL DEP');
  assert.equal(ramp.points[0].baroAltM, 0);
  const rampBands = splitTrackByAltitudeBands(ramp.points);
  assert.equal(
    rampBands.bands.length,
    4,
    `TGW59 MEL runway climb ramp (0 -> 10,325 ft) must span all 4 baro altitude bands; got ${rampBands.bands.length}`,
  );

  // 5C. +14 px DEP/TAKEOFF occlusion padding & < 18 px / < 2.5 km pickup-dot auto-hide (VOZ684)
  assert.equal(ORIGIN_PILL_OCCLUSION_MARGIN_PX, 14);
  assert.equal(shouldHidePickupDot(8_000, 14), true, 'Pickup dot < 18 px from icon must hide');
  assert.equal(shouldHidePickupDot(1_800, 42), true, 'Pickup dot < 2.5 km from icon must hide');
  assert.equal(shouldHidePickupDot(15_000, 42), false, 'Well-separated pickup dot must remain visible');
});

/* -------------------------------------------------------------------------- */
/* GATE 6: OPENSKY OAUTH2 UNIFICATION, PASSIVE 6H TAP, MILITARY MESH & E2E    */
/* -------------------------------------------------------------------------- */

test('Stage 3.0.8 Gate 6: Unified OpenSky OAuth2 (trim + 502 retry + 404 empty + /api/flights/track share + 6h unauth lockout), passive tap, adsb.fi -> adsb.lol mil mesh with 6h 401/403 lockout, 0 upstream diffs, 485,368 B seeds & Chrome 390x844 + 1440x900 E2E', async (t) => {
  // 6A. OpenSky OAuth2: trims creds, retries 502, treats 404 as clean 200 empty, shares cache with /api/flights/track, skips retired globe.adsb.lol trace_full
  assert.equal(OPENSKY_OAUTH_TIMEOUT_MS, 10_000);
  let oauthAttempts = 0;
  let tracksAttempts = 0;
  let sawTrimmedForm = false;
  let sawTraceFullUrl = false;

  const upstashMem = new Map();
  const mockTrackStore = {
    isEnabled: () => true,
    async getOAuthToken(key = 'oliv:opensky:oauth_token') {
      return upstashMem.get(key) || null;
    },
    async setOAuthToken(val, _ttlSec, key = 'oliv:opensky:oauth_token') {
      upstashMem.set(key, val);
      return true;
    },
    async getTrack() {
      return null;
    },
    async mergeTracksBatch() {
      return true;
    },
  };

  const tokenMgr = createOpenSkyOAuthTokenManager({
    retryDelayMs: 5,
    upstashTrackStore: mockTrackStore,
    fetchImpl: async (url, init = {}) => {
      if (String(url) === OPENSKY_OAUTH_TOKEN_URL) {
        oauthAttempts += 1;
        const body = String(init.body || '');
        if (
          body.includes('client_id=trimmed_id') &&
          body.includes('client_secret=trimmed_sec') &&
          !body.includes('%0A') &&
          !body.includes('+')
        ) {
          sawTrimmedForm = true;
        }
        if (oauthAttempts === 1) {
          return new Response('Bad Gateway', { status: 502 });
        }
        return new Response(
          JSON.stringify({ access_token: 'tok_308_unified', expires_in: 1800 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('Not found', { status: 404 });
    },
  });

  const osBreaker = createOpenSkyTracksBreaker();
  const recorder = createServerTrackRecorder();
  const craftTracks = createCraftTracksMiddleware({
    env: () => ({
      OPENSKY_CLIENT_ID: '  trimmed_id \n',
      OPENSKY_CLIENT_SECRET: '\t trimmed_sec  ',
    }),
    openSkyTokenManager: tokenMgr,
    openSkyTracksBreaker: osBreaker,
    trackRecorder: recorder,
    fetchImpl: async (url) => {
      const href = String(url);
      if (href.includes('globe.adsb.lol') && href.includes('trace_full_')) {
        sawTraceFullUrl = true;
      }
      if (href.startsWith(OPENSKY_TRACKS_URL)) {
        tracksAttempts += 1;
        if (href.includes('icao24=7c0404')) {
          return new Response('Not Found', { status: 404 });
        }
        return new Response(
          JSON.stringify({
            icao24: '7c3080',
            callsign: 'OXJ',
            path: [
              [1_760_000_000, -34.8, 138.55, 1455, 90, false],
              [1_760_000_060, -34.8, 138.58, 1470, 90, false],
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('Not Found', { status: 404 });
    },
  });
  const stockShield = createStockTrackBackfillShieldMiddleware({
    craftTracksHandler: craftTracks,
    trackRecorder: recorder,
    env: () => ({
      OPENSKY_CLIENT_ID: '  trimmed_id \n',
      OPENSKY_CLIENT_SECRET: '\t trimmed_sec  ',
    }),
  });

  // First call triggers OAuth (502 -> automatic retry -> 200) and fetches track
  const rAc = createMockReqRes('/aircraft?icao24=7c3080&callsign=OXJ');
  await craftTracks(rAc.req, rAc.res, () => {});
  const resAc = await rAc.done;
  assert.equal(resAc.status, 200);
  assert.equal(sawTrimmedForm, true, 'OpenSky OAuth2 must trim credentials in URLSearchParams');
  assert.equal(oauthAttempts, 2, 'OpenSky OAuth2 must retry once on HTTP 502');
  assert.equal(sawTraceFullUrl, false, 'Retired globe.adsb.lol trace_full must be skipped when OLIV_EDGE_TRACE_RELAY_URL is unset');

  // Stock `/api/flights/track` reuses cached OpenSky token + track with 0 duplicate OAuth calls!
  const rStock = createMockReqRes('/api/flights/track?icao24=7c3080');
  await stockShield(rStock.req, rStock.res, () => {});
  const resStock = await rStock.done;
  assert.equal(resStock.status, 200);
  assert.equal(resStock.json().path.length, 2);
  assert.equal(oauthAttempts, 2, 'Stock /api/flights/track must reuse unified OAuth token cache');
  assert.equal(tracksAttempts, 1, 'Stock /api/flights/track must reuse unified OpenSky track cache');

  // OpenSky `/api/tracks/all` HTTP 404 -> clean empty HTTP 200, NOT a breaker failure!
  const r404 = createMockReqRes('/api/flights/track?icao24=7c0404');
  await stockShield(r404.req, r404.res, () => {});
  const res404 = await r404.done;
  assert.equal(res404.status, 200);
  assert.deepEqual(res404.json().path, []);
  assert.equal(osBreaker.isOpen(), false, 'OpenSky HTTP 404 must NEVER trip circuit breaker');

  // 6B. Persistent OAuth 5xx triggers 1 unauthenticated `/api/tracks/all` attempt; 401/403 parks unauth for >= 6h
  let unauthCalls = 0;
  let clockUnauth = 1_760_100_000_000;
  const unauthTokenMgr = createOpenSkyOAuthTokenManager({
    retryDelayMs: 1,
    now: () => clockUnauth,
    fetchImpl: async () => new Response('502', { status: 502 }),
  });
  const unauthCraft = createCraftTracksMiddleware({
    env: () => ({ OPENSKY_CLIENT_ID: 'id', OPENSKY_CLIENT_SECRET: 'sec' }),
    openSkyTokenManager: unauthTokenMgr,
    now: () => clockUnauth,
    fetchImpl: async (url, init = {}) => {
      if (String(url).startsWith(OPENSKY_TRACKS_URL) && !init.headers?.Authorization) {
        unauthCalls += 1;
        return new Response('Unauthorized', { status: 401 });
      }
      return new Response('Not found', { status: 404 });
    },
  });
  await unauthCraft.fetchOpenSkyTrackCoalesced('7c9991');
  await unauthCraft.fetchOpenSkyTrackCoalesced('7c9992');
  assert.equal(unauthCalls, 1, 'Unauthenticated fallback returning 401 must park for 6h and never re-poll');
  assert.ok(unauthCraft.getOpenSkyUnauthStatus(clockUnauth).remainingMs >= OPENSKY_UNAUTH_LOCKOUT_MS);

  // 6C. Buffer-Safe Passive Response Tap handles res.json, res.send, and res.end(Buffer|Uint8Array|string)
  const tapRecorder = createServerTrackRecorder();
  const tapMw = createPassiveResponseTapMiddleware({ trackRecorder: tapRecorder });
  // (i) Express res.json
  const reqJ = { url: '/api/flights', originalUrl: '/api/flights', method: 'GET', headers: {} };
  const resJ = { statusCode: 200, json(obj) { return obj; }, end() {} };
  tapMw(reqJ, resJ, () => {});
  resJ.json({ time: 1_760_000_000, states: [['7c1111', 'OXJ', 'AU', 1_760_000_000, 1_760_000_000, 138.6, -34.9, 1450, false, 70, 90]] });
  // (ii) Express res.send(Buffer)
  const reqS = { url: '/api/flights', originalUrl: '/api/flights', method: 'GET', headers: {} };
  const resS = { statusCode: 200, send(buf) { return buf; }, end() {} };
  tapMw(reqS, resS, () => {});
  resS.send(Buffer.from(JSON.stringify({ time: 1_760_000_020, states: [['7c1111', 'OXJ', 'AU', 1_760_000_020, 1_760_000_020, 138.61, -34.9, 1460, false, 70, 90]] })));
  // (iii) Node res.end(Uint8Array)
  const reqE = { url: '/api/vessels', originalUrl: '/api/vessels', method: 'GET', headers: {} };
  const resE = { statusCode: 200, end() {} };
  tapMw(reqE, resE, () => {});
  resE.end(new TextEncoder().encode(JSON.stringify({ rows: [{ mmsi: '503112233', name: 'SUSANI', lat: -34.82, lon: 138.48, speed: 12, lastPositionEpoch: 1_760_000_000 }] })));
  const tapStats = tapMw.getStats();
  assert.equal(tapStats.tappedFlightsResponses, 2);
  assert.equal(tapStats.tappedVesselResponses, 1);
  assert.equal(tapRecorder.getStats().aircraftCount, 1);
  assert.equal(tapRecorder.getStats().vesselCount, 1);

  // 6D. Verified `/api/military` Failover Mesh: adsb.fi -> adsb.lol (OLIV UA) + 6h 401/403 lockout on tertiary
  let milNow = 1_760_200_000_000;
  let milAdsbLolUa = '';
  let airplanesHits = 0;
  let adsbOneHits = 0;
  let allowAdsbLol = true;

  const milSerializer = createAdsbFiSerializer({
    now: () => milNow,
    sleep: async (ms) => {
      milNow += ms;
    },
  });
  const milShield = createMilitaryShieldMiddleware({
    adsbFiSerializer: milSerializer,
    now: () => milNow,
    sleep: async (ms) => {
      milNow += ms;
    },
    fetchImpl: async (url, init = {}) => {
      const href = String(url);
      if (href === ADSB_FI_V2_MIL_URL) {
        return new Response('Rate limited', { status: 429 });
      }
      if (href === ADSB_LOL_V2_MIL_URL) {
        milAdsbLolUa = init.headers?.['User-Agent'] || '';
        if (!allowAdsbLol) return new Response('Timeout', { status: 503 });
        return new Response(
          JSON.stringify({
            msg: 'No error',
            now: Math.floor(milNow / 1000),
            ac: [{ hex: '7cf001', flight: 'ASY101', lat: -34.7, lon: 138.62, alt_baro: 18000, gs: 310, track: 180 }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (href === AIRPLANES_LIVE_MIL_URL) {
        airplanesHits += 1;
        return new Response('Forbidden', { status: 403 });
      }
      if (href === ADSB_ONE_MIL_URL) {
        adsbOneHits += 1;
        return new Response('Unauthorized', { status: 401 });
      }
      return new Response('Not found', { status: 404 });
    },
  });

  // Failover from adsb.fi (429) -> adsb.lol/v2/mil with OLIV-Planetary-Engine/3.0 UA
  const rm1 = createMockReqRes('/');
  await milShield(rm1.req, rm1.res, () => {});
  const resM1 = await rm1.done;
  assert.equal(resM1.status, 200);
  assert.equal(resM1.headers['x-feed-source'], 'adsb.lol');
  assert.equal(resM1.headers['x-data-stale'], undefined);
  assert.equal(milAdsbLolUa, OLIV_PLANETARY_USER_AGENT);
  assert.equal(airplanesHits, 0);

  // Advance 45s (< 120s grace), disable adsb.lol -> tertiary airplanes.live (403) & adsb.one (401)
  // MUST enter >= 6h lockout AND cached data <= 120s serves with 0 X-Data-Stale!
  milNow += 45_000;
  allowAdsbLol = false;
  const rm2 = createMockReqRes('/');
  await milShield(rm2.req, rm2.res, () => {});
  const resM2 = await rm2.done;
  assert.equal(resM2.status, 200);
  assert.equal(resM2.headers['x-data-stale'], undefined, 'Cached military data <= 120s old must omit X-Data-Stale');
  assert.equal(airplanesHits, 1);
  assert.equal(adsbOneHits, 1);

  const milHealth = milShield.getHealth(milNow);
  assert.ok(
    milHealth.airplanesAuthLockoutRemainingMs >= MILITARY_AUTH_LOCKOUT_BASE_MS,
    `airplanes.live 403 must lock out for >= 6h; got ${milHealth.airplanesAuthLockoutRemainingMs} ms`,
  );
  assert.ok(
    milHealth.adsbOneAuthLockoutRemainingMs >= MILITARY_AUTH_LOCKOUT_BASE_MS,
    `adsb.one 401 must lock out for >= 6h; got ${milHealth.adsbOneAuthLockoutRemainingMs} ms`,
  );

  // Advance 60s (still inside 6h lockout) -> 0 additional hits to airplanes.live or adsb.one!
  milNow += 60_000;
  const rm3 = createMockReqRes('/');
  await milShield(rm3.req, rm3.res, () => {});
  await rm3.done;
  assert.equal(airplanesHits, 1, 'Locked-out airplanes.live must receive 0 polls during 6h backoff');
  assert.equal(adsbOneHits, 1, 'Locked-out adsb.one must receive 0 polls during 6h backoff');

  // Diagnostics includes Passive Breadcrumb Tap + Upstash 6h Store row
  const diagReport = await runLiveFeedDiagnostics({
    allowNetwork: false,
    getMilitaryShieldHealth: () => milHealth,
    getPassiveTapStats: () => ({
      tap: tapStats,
      recorder: tapRecorder.getStats(),
      vesselsWarmStore: { size: 42 },
    }),
  });
  const passiveRow = diagReport.traceRelay.find((r) => r.id === 'passive_breadcrumb_tap');
  assert.ok(passiveRow, 'Diagnostics must expose passive_breadcrumb_tap row');
  assert.ok(passiveRow.label.includes('Passive Breadcrumb Tap + Upstash 6h Store'));
  assert.equal(passiveRow.aircraftTracks, 1);
  assert.equal(passiveRow.vesselTracks, 1);

  // 6E. Zero unsolicited api.adsb.one background timers & zero browser CORS calls to opensky-network.org
  const craftTrailsSrc = readFileSync(path.join(REPO_ROOT, 'src', 'oliv', 'craftTrails.mjs'), 'utf8');
  assert.ok(
    !craftTrailsSrc.includes('opensky-network.org'),
    'Browser src/oliv/craftTrails.mjs must make 0 direct CORS fetches to opensky-network.org',
  );
  const shieldSrc = readFileSync(path.join(REPO_ROOT, 'server', 'oliv', 'adsbFeedShield.mjs'), 'utf8');
  assert.ok(!/\bsetInterval\s*\(/.test(shieldSrc), 'adsbFeedShield.mjs must contain 0 unsolicited setInterval timers');

  // 6F. Zero tracked upstream diffs, 485,368 B Chronos seeds & MASTER_PLAN_V3_4.md
  const diffFiles = execFileSync('git', ['diff', '--name-only'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  })
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  for (const rel of diffFiles) {
    assert.ok(
      isAllowedOlivRepoPath(rel),
      `Zero-Touch Upstream Isolation violation: tracked upstream file modified: ${rel}`,
    );
  }
  const seedFiles = [
    'stage24_sealed_production_manifest.json',
    'csep532_live_seed.json',
    'sports_team_state_seed.json',
    'csep532_infra_index.json',
  ];
  const seedTotalBytes = seedFiles.reduce(
    (sum, name) => sum + statSync(path.join(OPHIS_DATA_DIR, name)).size,
    0,
  );
  assert.equal(seedTotalBytes, 485_368, `4 Chronos seeds must remain 485,368 B; got ${seedTotalBytes}`);

  const masterPlanMd = readFileSync(path.join(THIS_DIR, 'MASTER_PLAN_V3_4.md'), 'utf8');
  assert.ok(masterPlanMd.includes('8bc283cf'), 'MASTER_PLAN_V3_4.md must record Stage 3.0.7 commit 8bc283cf');
  assert.ok(masterPlanMd.includes('Stage 3.0.8'), 'MASTER_PLAN_V3_4.md must record Stage 3.0.8');

  // 6G. Production Cloud Run (`NODE_ENV=production OLIV_STATELESS_NO_CACHE=1`) + Headless Chrome (390x844 & 1440x900)
  if (shouldSkipMissingDistInCi(DIST_DIR)) {
    t.skip('Skipping compiled dist/index.html E2E in GitHub Actions unit-only shard');
    return;
  }
  assert.ok(existsSync(path.join(DIST_DIR, 'index.html')), 'dist/index.html must exist (run npm run build)');
  if (!CHROME_EXECUTABLE_PATH) return;

  const accessKey = 'stage308-sandbox-dryrun-key';
  const prodEnv = {
    NODE_ENV: 'production',
    OLIV_STATELESS_NO_CACHE: '1',
    OLIV_ACCESS_KEY: accessKey,
    OPENSKY_CLIENT_ID: '  e2e_id ',
    OPENSKY_CLIENT_SECRET: ' e2e_secret ',
    OPENWATERS_API_KEY: 'e2e_ow_key',
  };
  const server = createCloudRunServer({
    distDir: DIST_DIR,
    env: () => prodEnv,
    includeProviders: true,
    fetchImpl: async (url) => {
      const href = decodeURIComponent(String(url));
      if (href === ADSB_FI_V2_MIL_URL) {
        return new Response('Rate limited', { status: 429 });
      }
      if (href === ADSB_LOL_V2_MIL_URL) {
        return new Response(
          JSON.stringify({
            msg: 'No error',
            now: Math.floor(Date.now() / 1000),
            ac: [{ hex: '7cf308', flight: 'ASY308', lat: -34.8, lon: 138.6, alt_baro: 15000, gs: 290, track: 90 }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (href.startsWith('https://ais.openwaters.io/v1/vessels')) {
        return new Response(
          JSON.stringify({
            type: 'FeatureCollection',
            features: href.includes('bbox=-26,131,-22,135')
              ? []
              : [
                  {
                    type: 'Feature',
                    geometry: { type: 'Point', coordinates: [138.48, -34.82] },
                    properties: { mmsi: '503112233', name: 'SUSANI???0', sog: 12.1, cog: 180, nav_status: 0, seen: 15 },
                  },
                ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/geo+json' } },
        );
      }
      return new Response('Not found', { status: 404 });
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(() => resolve())));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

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

  // Verify live production /api/military failover to adsb.lol + /api/vessels GeoJSON + SUSANI???0 sanitizer
  const prodMil = await fetch(`${baseUrl}/api/military`, { headers: authHeaders });
  assert.equal(prodMil.status, 200);
  assert.equal(prodMil.headers.get('x-feed-source'), 'adsb.lol');
  assert.equal(prodMil.headers.get('x-data-stale'), null);

  const prodVes = await fetch(`${baseUrl}/api/vessels?bbox=-36,137,-34,139`, { headers: authHeaders });
  assert.equal(prodVes.status, 200);
  const prodVesJson = await prodVes.json();
  assert.equal(prodVesJson.rows[0]?.name, 'SUSANI');
  assert.equal(prodVesJson.partial, false);

  const browser = await PREWARMED_BROWSER_PROMISE;
  const page = await browser.newPage();
  t.after(() => page.close().catch(() => {}));

  await page.setCookie({
    name: cookiePair.split('=')[0],
    value: cookiePair.split('=').slice(1).join('='),
    domain: '127.0.0.1',
    path: '/',
  });
  await page.setRequestInterception(true);
  page.on('request', (intercepted) => {
    const reqUrl = intercepted.url();
    if (reqUrl.startsWith(baseUrl) || reqUrl.startsWith('data:') || reqUrl.startsWith('blob:')) {
      intercepted.continue();
    } else {
      intercepted.abort();
    }
  });

  // Mobile 390x844
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  await page.waitForFunction(() => Boolean(window.olivChronosStudio), { timeout: 30_000 });
  await new Promise((r) => setTimeout(r, 250));

  const mobileAudit = await page.evaluate(async () => {
    const studioOverlay = document.getElementById('oliv-chronos-studio-overlay');
    const studioClosedOnBoot = !studioOverlay || studioOverlay.hidden === true;

    await window.olivChronosStudio.open('scriptorium');
    await new Promise((r) => setTimeout(r, 80));
    const studioBadgeText =
      document.getElementById('oliv-chronos-status-badge')?.textContent?.trim() || '';
    window.olivChronosStudio.close();

    let bridgeAudit = null;
    const bridge = window.__olivRenderBridge;
    if (bridge?.setCraftBackfillTrail) {
      // 1. 8PO 2-point mountain descent (10,800 ft -> 8,850 ft baro over 1,100 m terrain -> renderAltM > 3,400 m)
      const p0Baro = 10_800 * 0.3048;
      const p1Baro = 8_850 * 0.3048;
      bridge.setCraftBackfillTrail({
        kind: 'aircraft',
        id: '7c08po',
        points: [
          { lat: -36.85, lon: 147.2, altMeters: p0Baro + 1_100, renderAltM: p0Baro + 1_100, baroAltM: p0Baro },
          { lat: -36.92, lon: 147.28, altMeters: p1Baro + 1_100, renderAltM: p1Baro + 1_100, baroAltM: p1Baro },
        ],
        staticPoints: [
          { lat: -36.85, lon: 147.2, altMeters: p0Baro + 1_100, renderAltM: p0Baro + 1_100, baroAltM: p0Baro },
        ],
        meshAltitudeM: p1Baro + 1_100,
        meshBaroAltM: p1Baro,
        finalPosition: { lat: -36.92, lon: 147.28, altMeters: p1Baro + 1_100, renderAltM: p1Baro + 1_100, baroAltM: p1Baro },
        omitTrackStartBanner: true,
      });
      const state8po = bridge.getCraftBackfillTrailState().aircraft;
      const bandState8po = bridge.getLiveTailBandState();

      // 2. JST185 (PER -> CHC FL350) surface-subpoint EllipsoidalOccluder horizon limb clip
      bridge.setCraftBackfillTrail({
        kind: 'aircraft',
        id: '7c1850',
        points: [
          { lat: -43.25, lon: 171.8, altMeters: 10_668, baroAltM: 10_668 },
          { lat: -43.38, lon: 172.15, altMeters: 10_668, baroAltM: 10_668 },
        ],
        originArc: {
          fromLat: -31.9403,
          fromLon: 115.9669,
          fromAltMeters: 0,
          toLat: -43.25,
          toLon: 171.8,
          label: 'PER DEP',
          color: '#F59E0B',
        },
        omitTrackStartBanner: true,
      });
      // Simulate camera hovering 120 km over Christchurch (-43.4894, 172.5322)
      const R = 6378137.0 + 120_000;
      const latR = (-43.4894 * Math.PI) / 180;
      const lonR = (172.5322 * Math.PI) / 180;
      const camChc = {
        x: R * Math.cos(latR) * Math.cos(lonR),
        y: R * Math.cos(latR) * Math.sin(lonR),
        z: R * Math.sin(latR),
      };
      const clipRes = bridge.updateOriginArcHorizonClip(camChc);
      const arcPosRes = bridge.getOriginArcPositions();

      // 3. TGW59 runway climb ramp + MEL DEP marker
      bridge.setCraftBackfillTrail({
        kind: 'aircraft',
        id: '7c0590',
        points: [
          { lat: -37.6733, lon: 144.8433, altMeters: 0, baroAltM: 0, onGround: true },
          { lat: -37.78, lon: 144.81, altMeters: 1_400, baroAltM: 1_400 },
          { lat: -37.88, lon: 144.78, altMeters: 3_147, baroAltM: 3_147 },
        ],
        runwayOriginMarker: {
          code: 'MEL',
          name: 'Melbourne Airport',
          lat: -37.6733,
          lon: 144.8433,
          label: 'MEL DEP',
        },
        omitTrackStartBanner: true,
      });
      const stateTgw = bridge.getCraftBackfillTrailState().aircraft;

      // 4. VOZ684 short (< 2.5 km) pickup dot auto-hide
      bridge.setCraftBackfillTrail({
        kind: 'aircraft',
        id: '7c0684',
        points: [
          { lat: -34.93, lon: 138.58, altMeters: 2_500, baroAltM: 2_500 },
          { lat: -34.93, lon: 138.595, altMeters: 2_500, baroAltM: 2_500 }, // ~1.37 km < 2.5 km
        ],
        omitTrackStartBanner: true,
      });
      const stateVoz = bridge.getCraftBackfillTrailState().aircraft;
      bridge.clearCraftBackfillTrail('aircraft');

      bridgeAudit = {
        state8po,
        bandState8po,
        clipRes,
        arcPosRes,
        stateTgw,
        stateVoz,
      };
    }

    return {
      studioClosedOnBoot,
      studioBadgeText,
      bridgeAudit,
      overflowX: document.documentElement.scrollWidth > window.innerWidth,
    };
  });

  assert.equal(mobileAudit.studioClosedOnBoot, true);
  assert.match(mobileAudit.studioBadgeText, /^(?:STAGE 3\.(?:0\.(?:[89]|\d{2,})|[1-9]\d*(?:\.\d+)?)|PHASE 3B\.\d+(?:\.\d+)?) · 8 ENGINES$/);
  assert.equal(mobileAudit.overflowX, false);

  if (mobileAudit.bridgeAudit) {
    const { state8po, bandState8po, clipRes, arcPosRes, stateTgw, stateVoz } =
      mobileAudit.bridgeAudit;
    assert.equal(
      bandState8po.preAllocatedSlotCount,
      4,
      'Must pre-allocate exactly 4 live-tail band polyline primitives',
    );
    assert.equal(bandState8po.bands[0].show, false, 'Coral band must stay hidden on 10,800 -> 8,850 ft descent');
    assert.equal(bandState8po.bands[1].show, false, 'Amber band must stay hidden on 10,800 -> 8,850 ft descent');
    assert.equal(bandState8po.bands[2].show, true, 'Gold band (#ffd84d) must show at 8PO 8,850 ft tail');
    assert.equal(bandState8po.bands[3].show, true, 'Cyan band (#29e3ff) must show above 3,000 m baro');
    assert.deepEqual(state8po.bandsUsed, ['#29e3ff', '#ffd84d']);
    assert.ok(state8po.finalVertexAltM > 3_400, '8PO world height stays welded above 1,100 m mountain terrain');
    assert.ok(state8po.finalVertexBaroAltM < 3_000, '8PO baro altitude is 2,697 m (< 3,000 m)');

    assert.equal(clipRes.limbClipped, true, 'JST185 PER -> CHC origin arc must clip at Earth horizon limb');
    assert.ok(clipRes.clippedCount > 0);
    assert.ok(arcPosRes.visibleCount >= 2 && arcPosRes.visibleCount < arcPosRes.totalCount);

    assert.equal(stateTgw.hasRunwayRamp, true);
    assert.equal(stateTgw.originArcLabel, 'MEL DEP');
    assert.equal(stateTgw.hasOriginArc, false);

    assert.equal(stateVoz.pickupDotHidden, true, 'VOZ684 pickup dot < 2.5 km / < 18 px must auto-hide');
    assert.equal(stateVoz.hasPickupDot, false);
  }

  // Desktop 1440x900
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  await new Promise((r) => setTimeout(r, 120));
  const desktopAudit = await page.evaluate(async () => {
    await window.olivChronosStudio.open('scriptorium');
    const badge =
      document.getElementById('oliv-chronos-status-badge')?.textContent?.trim() || '';
    window.olivChronosStudio.close();
    return {
      badge,
      overflowX: document.documentElement.scrollWidth > window.innerWidth,
    };
  });
  assert.match(desktopAudit.badge, /^(?:STAGE 3\.(?:0\.(?:[89]|\d{2,})|[1-9]\d*(?:\.\d+)?)|PHASE 3B\.\d+(?:\.\d+)?) · 8 ENGINES$/);
  assert.equal(desktopAudit.overflowX, false);
});
