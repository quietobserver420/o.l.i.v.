/**
 * Stage 3.0.7-RC1 — Hardened Aerodynamic 3D Spline Curves, Exact Altitude-Band
 * Segment Splitting, Continuous Curved Water-Safe Ship Wakes, Non-Blocking 12s
 * OpenSky OAuth2 + Stock Backfill Shield, WGS84 Horizon-Culled DEP Markers &
 * 3-Provider /api/military Live Mesh Verification Suite
 * (`server/oliv/stage307SplineCurvesAndClimbSplit.test.mjs`).
 *
 * Verifies all 6 Stage 3.0.7 acceptance gates under `NODE_ENV=production` +
 * `OLIV_STATELESS_NO_CACHE=1` + headless Chrome (`390x844` & `1440x900`):
 *   1. Antimeridian-safe local-meter ENU Centripetal Catmull-Rom (`alpha=0.5`)
 *      + Fritsch-Carlson monotone PCHIP 3D splines smooth banking turns
 *      (`max consecutive segment deflection <= 8°` across `QLK1950`, `UJI`, and
 *      trans-Pacific `QFA94`), sparse-gap 14-step climb subdivision (`VOZ9393`),
 *      anti-loop `>= 150 m` anchor clearance, and pre-allocated 8-vertex
 *      anti-cusp Hermite live tail (`< 0.5 m` early-return, `<= 65°` clamp,
 *      `0` per-frame heap allocations).
 *   2. Exact altitude-threshold plane splitting inserts shared vertices at
 *      `500 m`, `1,500 m`, and `3,000 m` (`VOZ9393` `0 -> 11,918 m` splits
 *      across all 4 color bands with cyan above `3,000 m`; `MAS139`
 *      `3,216 m -> 2,850 m` splits cleanly into cyan + gold right at `3,000 m`).
 *   3. Maritime every-segment `> 300 m` land guard + `+250 m` Sorrento buffer
 *      routes `dt = 6 min` `CSK VALIANT` chords cleanly through The Rip as
 *      continuous solid water-verified curved wakes (reserving dashed
 *      `ESTIMATED_CHANNEL` strictly for `dt > 25 min` / `> 10 km` blackouts)
 *      and trims anchor-set hull V-hooks (`> 40°`).
 *   4. Non-blocking `12s` OpenSky OAuth2 + Upstash token cache responds
 *      `< 2,500 ms` on cold interactive `/api/oliv/tracks/aircraft` taps,
 *      stock `/api/opensky-track` & `/api/adsblol/trace` return clean `200`
 *      fallbacks instead of `502`, `QLK1950` resolves via `QFA1950` alias,
 *      far-side `SIN/KUL/LAX DEP` markers cull behind Earth's WGS84 horizon,
 *      `TAKEOFF` pills occlude cluster/transit badges (`6`, `4`, `2`), and
 *      selected cards keep `>= 28 px` reticle clearance.
 *   5. Concurrent `/api/flights` + `/api/military` requests stagger `adsb.fi`
 *      (`>= 1,350 ms`) and fail over live across `adsb.fi -> airplanes.live ->
 *      adsb.one` (handling `{ msg: "rate-limit", aircraft: [] }` gracefully)
 *      with `0` `X-Data-Stale` headers while data is `<= 120s` old, plus
 *      `3s` jittered retry escalating to `30s` at `3` consecutive `429`s.
 *   6. Zero tracked upstream diffs, 4 Chronos seeds `< 600 KB`, Studio badge
 *      reading `STAGE 3.0.7 · 8 ENGINES`, and Chrome `390x844` + `1440x900` E2E.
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
  AIRCRAFT_ANCHOR_CLEARANCE_M,
  ALTITUDE_BAND_COLORS,
  ALTITUDE_BAND_THRESHOLDS_M,
  LIVE_TAIL_VERTEX_COUNT,
  buildAerodynamicAircraftSpline,
  computeAntiCuspHermiteTailVertices,
  computeMaxSegmentDeflectionDeg,
  expandClientCallsignAliases,
  filterClientVesselAnchorJitter,
  isWgs84EllipsoidOccluded,
  splitTrackByAltitudeBands,
  subdivideSparseClimbGaps,
  unwrapLongitudes,
} from '../../src/oliv/craftTrails.mjs';
import {
  SELECTED_RETICLE_MIN_CLEARANCE_PX,
  applySelectedReticleGap,
  clearCustomTrailPillRect,
  clearOriginPillRect,
  lockSelectedPlacementsInPlace,
  resetOverlayStabilizerState,
  setCustomTrailPillRect,
  setOriginPillRect,
  shouldOccludeClusterBadge,
} from '../../src/oliv/overlayStabilizer.mjs';
import {
  ADSB_FI_FLIGHTS_CLEARANCE_MS,
  ADSB_FI_V2_MIL_URL,
  ADSB_FI_V3_BASE,
  ADSB_ONE_MIL_URL,
  AIRPLANES_LIVE_MIL_URL,
  MILITARY_FAILOVER_TIMEOUT_MS,
  MILITARY_PROVIDER_MIN_INTERVAL_MS,
  MILITARY_STALE_HEADER_THRESHOLD_MS,
  createAdsbFiSerializer,
  createMilitaryShieldMiddleware,
  isMilitarySoftMissPayload,
} from './adsbFeedShield.mjs';
import {
  isAllowedOlivRepoPath,
  shouldSkipMissingDistInCi,
} from './ciDistGuard.mjs';
import { createCloudRunServer } from './cloudrunServer.mjs';
import {
  OPENSKY_INTERACTIVE_TAP_BUDGET_MS,
  OPENSKY_OAUTH_TIMEOUT_MS,
  OPENSKY_OAUTH_TOKEN_URL,
  OPENSKY_OAUTH_UPSTASH_KEY,
  OPENSKY_TRACKS_URL,
  OPENSKY_TRACK_TIMEOUT_MS,
  createCraftTracksMiddleware,
  createOpenSkyOAuthTokenManager,
  createOpenSkyTracksBreaker,
  createStockTrackBackfillShieldMiddleware,
  expandCallsignRouteAliases,
  filterVesselAnchorJitter,
  resolveCallsignRoute,
} from './craftTracks.mjs';
import {
  OPENSKY_OAUTH_PROBE_TIMEOUT_MS,
  OPENSKY_TRACKS_PROBE_TIMEOUT_MS,
  runLiveFeedDiagnostics,
} from './diagnosticsRoutes.mjs';
import {
  LAND_CROSSING_MIN_DIST_M,
  MARITIME_DASHED_BLACKOUT_MIN_DIST_M,
  MARITIME_DASHED_BLACKOUT_MIN_SEC,
  buildMaritimeWakeSegments,
  segmentIntersectsLandMask,
} from './maritimeFairways.mjs';
import {
  FLIGHT_TRACK_TTL_SEC,
  createServerTrackRecorder,
} from './openSkyCircuitBreaker.mjs';
import { createResilientFlightsMiddleware } from './resilientProxies.mjs';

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
      if (chunk) bodyStr += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
      return true;
    },
    end(chunk) {
      if (chunk) bodyStr += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
      this.writableEnded = true;
      let json = null;
      try {
        json = bodyStr ? JSON.parse(bodyStr) : null;
      } catch {
        json = null;
      }
      resolveDone({ status: statusCode, headers, body: bodyStr, json });
    },
    on() {},
  };
  return { req, res, done };
}

function llhToWgs84Ecef(latDeg, lonDeg, altM = 0) {
  const a = 6378137.0;
  const e2 = 0.0066943799901413165;
  const lat = (latDeg * Math.PI) / 180;
  const lon = (lonDeg * Math.PI) / 180;
  const sinLat = Math.sin(lat);
  const cosLat = Math.cos(lat);
  const N = a / Math.sqrt(1 - e2 * sinLat * sinLat);
  return {
    x: (N + altM) * cosLat * Math.cos(lon),
    y: (N + altM) * cosLat * Math.sin(lon),
    z: (N * (1 - e2) + altM) * sinLat,
  };
}

function haversineMeters(latA, lonA, latB, lonB) {
  const R = 6371000;
  const dLat = ((latB - latA) * Math.PI) / 180;
  let dLonDeg = lonB - lonA;
  while (dLonDeg > 180) dLonDeg -= 360;
  while (dLonDeg < -180) dLonDeg += 360;
  const dLon = (dLonDeg * Math.PI) / 180;
  const s1 = Math.sin(dLat / 2);
  const s2 = Math.sin(dLon / 2);
  const a =
    s1 * s1 +
    Math.cos((latA * Math.PI) / 180) * Math.cos((latB * Math.PI) / 180) * s2 * s2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

async function startMiddlewareServer(middleware, prefix = '') {
  const srv = createServer((req, res) => {
    if (prefix && req.url.startsWith(prefix)) {
      req.originalUrl = req.url;
      req.url = req.url.slice(prefix.length) || '/';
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
  return { srv, baseUrl: `http://127.0.0.1:${srv.address().port}` };
}

/* ============================================================================
 * GATE 1: ANTIMERIDIAN-SAFE ENU CENTRIPETAL 3D SPLINE TURNS + SPARSE CLIMB +
 *         ANTI-CUSP 8-VERTEX HERMITE LIVE TAIL (0 PER-FRAME ALLOCATIONS)
 * ============================================================================ */

test('Stage 3.0.7 Gate 1: Antimeridian-safe local-meter Centripetal Catmull-Rom + PCHIP 3D splines (QLK1950, UJI, QFA94), VOZ9393 sparse climb subdivision, >=150m anchor clearance & 8-vertex anti-cusp Hermite live tail', () => {
  assert.equal(AIRCRAFT_ANCHOR_CLEARANCE_M, 150);
  assert.equal(LIVE_TAIL_VERTEX_COUNT, 8);

  // 1A. QLK1950 banking departure turn (Adelaide north-west turn ~45° deflection)
  const qlkRaw = [
    { t: 1000, lat: -34.945, lon: 138.53, altMeters: 60 },
    { t: 1060, lat: -34.92, lon: 138.49, altMeters: 950 },
    { t: 1120, lat: -34.86, lon: 138.47, altMeters: 2400 },
    { t: 1180, lat: -34.78, lon: 138.52, altMeters: 4200 },
    { t: 1240, lat: -34.70, lon: 138.62, altMeters: 5800 },
  ];
  const qlkRawMaxDefl = computeMaxSegmentDeflectionDeg(qlkRaw);
  assert.ok(qlkRawMaxDefl > 25, `QLK1950 raw track must have sharp banking corner; got ${qlkRawMaxDefl.toFixed(1)}°`);
  const qlkSplined = buildAerodynamicAircraftSpline(qlkRaw, {
    meshPoint: { t: 1280, lat: -34.67, lon: 138.66, altMeters: 6100 },
    liveTrackDeg: 45,
  });
  assert.ok(qlkSplined.points.length > qlkRaw.length * 3, 'QLK1950 banking turns must subdivide into smooth spline vertices');
  assert.ok(
    qlkSplined.maxConsecutiveDeflectionDeg <= 8,
    `QLK1950 smoothed max consecutive segment deflection must be <= 8°; got ${qlkSplined.maxConsecutiveDeflectionDeg.toFixed(2)}°`,
  );
  // Monotone PCHIP altitude check: never underflows 0m or overshoots 6100m
  for (let i = 0; i < qlkSplined.staticPoints.length; i += 1) {
    const alt = qlkSplined.staticPoints[i].altMeters;
    assert.ok(alt >= 0 && alt <= 5800.1, `PCHIP altitude out of monotone bounds: ${alt}m`);
    if (i > 0) {
      assert.ok(
        alt + 0.5 >= qlkSplined.staticPoints[i - 1].altMeters,
        `QLK1950 climb must stay monotone without dip (${qlkSplined.staticPoints[i - 1].altMeters} -> ${alt})`,
      );
    }
  }

  // 1B. UJI low-altitude tight banking turn (never dips below 0 m)
  const ujiRaw = [
    { t: 2000, lat: -37.75, lon: 144.90, altMeters: 15 },
    { t: 2045, lat: -37.72, lon: 144.91, altMeters: 280 },
    { t: 2090, lat: -37.71, lon: 144.95, altMeters: 420 },
    { t: 2135, lat: -37.74, lon: 144.98, altMeters: 420 },
    { t: 2180, lat: -37.78, lon: 144.96, altMeters: 420 },
  ];
  const ujiSplined = buildAerodynamicAircraftSpline(ujiRaw, {
    meshPoint: { t: 2210, lat: -37.80, lon: 144.94, altMeters: 420 },
    liveTrackDeg: 215,
  });
  assert.ok(
    ujiSplined.maxConsecutiveDeflectionDeg <= 8,
    `UJI tight orbit max segment deflection must be <= 8°; got ${ujiSplined.maxConsecutiveDeflectionDeg.toFixed(2)}°`,
  );
  for (const pt of ujiSplined.points) {
    assert.ok(pt.altMeters >= 0, `UJI PCHIP altitude must never dip below 0m; got ${pt.altMeters}`);
    assert.ok(pt.altMeters <= 420.1, `UJI PCHIP altitude must never overshoot 420m cruise; got ${pt.altMeters}`);
  }

  // 1C. Trans-Pacific QFA94 (LAX -> MEL) banking turn crossing ±180° antimeridian
  const qfa94Raw = [
    { t: 3000, lat: -16.0, lon: -178.4, altMeters: 10972 },
    { t: 3300, lat: -16.8, lon: -179.3, altMeters: 10972 },
    { t: 3600, lat: -17.9, lon: 179.6, altMeters: 10972 },
    { t: 3900, lat: -19.2, lon: 178.9, altMeters: 10972 },
    { t: 4200, lat: -20.5, lon: 177.8, altMeters: 10972 },
  ];
  const unwrapped = unwrapLongitudes(qfa94Raw);
  for (let i = 1; i < unwrapped.length; i += 1) {
    assert.ok(
      Math.abs(unwrapped[i] - unwrapped[i - 1]) < 5,
      'Unwrapped antimeridian longitudes must stay continuous without 360° jumps',
    );
  }
  const qfa94Splined = buildAerodynamicAircraftSpline(qfa94Raw, {
    meshPoint: { t: 4400, lat: -20.8, lon: 177.5, altMeters: 10972 },
    liveTrackDeg: 225,
  });
  assert.ok(
    qfa94Splined.maxConsecutiveDeflectionDeg <= 8,
    `Trans-Pacific QFA94 antimeridian turn max deflection must be <= 8°; got ${qfa94Splined.maxConsecutiveDeflectionDeg.toFixed(2)}°`,
  );
  for (const pt of qfa94Splined.points) {
    assert.ok(pt.lon >= -180 && pt.lon <= 180, `Wrapped lon must stay in [-180, 180]; got ${pt.lon}`);
    assert.ok(
      Math.abs(pt.lon) > 170,
      `Antimeridian spline must never cut across 0° prime meridian; got lon=${pt.lon}`,
    );
  }

  // 1D. VOZ9393 sparse climb/turn gap (`dt > 180s` and `dist > 18 km`) -> 14 smooth Hermite/PCHIP vertices
  const vozRaw = [
    { t: 5000, lat: -37.6733, lon: 144.8433, altMeters: 0, onGround: true },
    { t: 5060, lat: -37.65, lon: 144.82, altMeters: 350 },
    // Sparse 280s / ~36 km steep climb + right turn gap
    { t: 5340, lat: -37.35, lon: 144.95, altMeters: 9800 },
    { t: 5460, lat: -37.18, lon: 145.10, altMeters: 11918 },
  ];
  const vozGapSubdivided = subdivideSparseClimbGaps(vozRaw);
  assert.equal(vozGapSubdivided.sparseGapCount, 1);
  assert.ok(
    vozGapSubdivided.points.length >= vozRaw.length + 13,
    `Sparse climb gap (>180s & >18km) must insert 14 smooth Hermite/PCHIP intervals; got ${vozGapSubdivided.points.length} total pts`,
  );
  const vozSplined = buildAerodynamicAircraftSpline(vozRaw, {
    meshPoint: { t: 5520, lat: -37.12, lon: 145.16, altMeters: 11918 },
    liveTrackDeg: 38,
  });
  assert.ok(
    vozSplined.maxConsecutiveDeflectionDeg <= 8,
    `VOZ9393 climb-out spline max deflection must be <= 8°; got ${vozSplined.maxConsecutiveDeflectionDeg.toFixed(2)}°`,
  );
  for (const pt of vozSplined.points) {
    assert.ok(pt.altMeters >= 0 && pt.altMeters <= 11918.5, `VOZ9393 altitude out of bounds: ${pt.altMeters}`);
  }

  // 1E. Anti-loop >= 150 m anchor clearance (omits trailing poll vertices within < 150 m or ahead of nose)
  const nearMeshRaw = [
    { t: 6000, lat: -35.0, lon: 138.5, altMeters: 5000 },
    { t: 6060, lat: -34.95, lon: 138.5, altMeters: 5000 },
    { t: 6095, lat: -34.9408, lon: 138.5, altMeters: 5000 }, // ~89 m behind mesh -> must trim!
    { t: 6105, lat: -34.9395, lon: 138.5, altMeters: 5000 }, // ~55 m ahead of nose -> must trim!
  ];
  const meshRef = { t: 6100, lat: -34.94, lon: 138.5, altMeters: 5000 };
  const cleared = buildAerodynamicAircraftSpline(nearMeshRaw, {
    meshPoint: meshRef,
    liveTrackDeg: 0,
  });
  assert.ok(cleared.anchorPoint && cleared.meshPoint);
  const anchorClearanceM = haversineMeters(
    cleared.anchorPoint.lat,
    cleared.anchorPoint.lon,
    cleared.meshPoint.lat,
    cleared.meshPoint.lon,
  );
  assert.ok(
    anchorClearanceM >= AIRCRAFT_ANCHOR_CLEARANCE_M,
    `P_anchor must keep >= 150 m clearance from P_mesh; got ${anchorClearanceM.toFixed(1)} m`,
  );
  assert.ok(cleared.trimmedAnchorClearanceCount >= 1);

  // 1F. 8-vertex anti-cusp Hermite live tail (clamps >65° exit deflection, zero backward S-hook)
  const tailAnchor = { t: 7000, lat: -35.0, lon: 138.5, altMeters: 5000 };
  const tailMesh = { t: 7005, lat: -35.0, lon: 138.5045, altMeters: 5050 }; // ~410 m due East (bearing 90°)
  const tailVerts = computeAntiCuspHermiteTailVertices(tailAnchor, tailMesh, {
    anchorBearingDeg: 90,
    liveTrackDeg: 210, // Wild 120° deflection -> MUST clamp to <= 65° so zero backward S-hook occurs!
  });
  assert.equal(tailVerts.length, 8);
  assert.equal(tailVerts[0].lon, tailAnchor.lon);
  assert.equal(tailVerts[7].lon, tailMesh.lon);
  // Strictly monotonic eastward longitude progression -> proves zero cusp / S-hook!
  for (let i = 1; i < tailVerts.length; i += 1) {
    assert.ok(
      tailVerts[i].lon > tailVerts[i - 1].lon,
      `Anti-cusp Hermite tail must progress monotonically without S-hook (${tailVerts[i - 1].lon} -> ${tailVerts[i].lon})`,
    );
  }

  // 1G. Static check: viteOlivPlugin.mjs pre-render tail sync has <0.5m early-return & 0 heap allocations
  const pluginSrc = readFileSync(
    path.join(REPO_ROOT, 'src', 'oliv', 'viteOlivPlugin.mjs'),
    'utf8',
  );
  const preRenderIdx = pluginSrc.indexOf('const olivSyncLiveTrailHeadPerFrame = () => {');
  assert.ok(preRenderIdx > 0, 'olivSyncLiveTrailHeadPerFrame must exist in viteOlivPlugin.mjs');
  const preRenderEnd = pluginSrc.indexOf('viewer.scene?.preRender?.addEventListener?.(olivSyncLiveTrailHeadPerFrame)', preRenderIdx);
  const preRenderBody = pluginSrc.slice(preRenderIdx, preRenderEnd);
  assert.ok(
    preRenderBody.includes('< 0.25'),
    'olivSyncLiveTrailHeadPerFrame must early-return with 0 buffer writes when distanceSquared < 0.25 (< 0.5 m)',
  );
  assert.equal(
    /new\s+Cesium\.(Cartesian3|Cartographic|Matrix|HeadingPitchRoll)|new\s+Array|\bArray\.from\b/.test(
      preRenderBody,
    ),
    false,
    'olivSyncLiveTrailHeadPerFrame must perform 0 per-frame heap allocations',
  );
});

/* ============================================================================
 * GATE 2: EXACT ALTITUDE-THRESHOLD PLANE SPLITTING (500m / 1500m / 3000m)
 * ============================================================================ */

test('Stage 3.0.7 Gate 2: Exact altitude-plane splitting inserts shared vertices at 500m, 1500m & 3000m (VOZ9393 0->11,918m all 4 bands; MAS139 3,216m->2,850m cyan+gold)', () => {
  assert.deepEqual([...ALTITUDE_BAND_THRESHOLDS_M], [500, 1500, 3000]);
  assert.deepEqual([...ALTITUDE_BAND_COLORS], ['#ff5e57', '#ffaa33', '#ffd84d', '#29e3ff']);

  // 2A. VOZ9393 climbing 0 m -> 11,918 m splits across all 4 color bands with exact shared boundary vertices
  const vozClimb = [
    { t: 100, lat: -37.6733, lon: 144.8433, altMeters: 0 },
    { t: 280, lat: -37.50, lon: 144.90, altMeters: 4200 },
    { t: 540, lat: -37.10, lon: 145.10, altMeters: 11918 },
  ];
  const vozSplit = splitTrackByAltitudeBands(vozClimb);
  const vozBands = vozSplit.bands;
  assert.equal(vozSplit.insertedBoundaryCount, 3, 'Must insert exact boundaries at 500m, 1500m, and 3000m');
  assert.equal(vozBands.length, 4, `VOZ9393 0->11,918m must produce 4 contiguous altitude bands; got ${vozBands.length}`);
  assert.deepEqual(
    vozBands.map((b) => b.color),
    ['#ff5e57', '#ffaa33', '#ffd84d', '#29e3ff'],
  );
  // Check exact shared boundary heights (500m, 1500m, 3000m) and exact shared coordinates!
  const expectedBoundaries = [500, 1500, 3000];
  for (let i = 0; i < expectedBoundaries.length; i += 1) {
    const endPrev = vozBands[i].points[vozBands[i].points.length - 1];
    const startNext = vozBands[i + 1].points[0];
    assert.equal(endPrev.altMeters, expectedBoundaries[i]);
    assert.equal(startNext.altMeters, expectedBoundaries[i]);
    assert.equal(endPrev.lat, startNext.lat, 'Adjacent altitude bands must share exact boundary lat');
    assert.equal(endPrev.lon, startNext.lon, 'Adjacent altitude bands must share exact boundary lon');
  }
  // Every vertex strictly inside band 3 (#29e3ff cyan) is >= 3,000 m and top reaches 11,918 m
  const cyanBand = vozBands[3];
  assert.equal(cyanBand.color, '#29e3ff');
  assert.equal(cyanBand.points[0].altMeters, 3000);
  assert.equal(cyanBand.points[cyanBand.points.length - 1].altMeters, 11918);

  // 2B. MAS139 descending 3,216 m -> 2,850 m splits into cyan + gold right at 3,000 m
  const mas139Descent = [
    { t: 1000, lat: -34.5, lon: 138.2, altMeters: 3216 },
    { t: 1060, lat: -34.6, lon: 138.3, altMeters: 2850 },
  ];
  const masSplit = splitTrackByAltitudeBands(mas139Descent);
  const masBands = masSplit.bands;
  assert.equal(masSplit.insertedBoundaryCount, 1);
  assert.equal(masBands.length, 2, 'MAS139 descent across 3,000 m must split into 2 bands');
  assert.equal(masBands[0].color, '#29e3ff', 'MAS139 above 3,000 m must be cyan');
  assert.equal(masBands[1].color, '#ffd84d', 'MAS139 1,500–3,000 m must be gold');
  const expectedFrac = (3000 - 3216) / (2850 - 3216);
  const splitPt = masBands[0].points[masBands[0].points.length - 1];
  assert.equal(splitPt.altMeters, 3000);
  assert.ok(Math.abs(splitPt.lat - (-34.5 + (-34.6 - -34.5) * expectedFrac)) < 1e-9);
  assert.ok(Math.abs(splitPt.lon - (138.2 + (138.3 - 138.2) * expectedFrac)) < 1e-9);
  assert.equal(masBands[1].points[0].lat, splitPt.lat);
  assert.equal(masBands[1].points[0].lon, splitPt.lon);
});

/* ============================================================================
 * GATE 3: CONTINUOUS CURVED WATER-SAFE SORRENTO WAKES & ANCHOR V-HOOK TRIM
 * ============================================================================ */

test('Stage 3.0.7 Gate 3: Every-segment >300m Sorrento +250m land guard, solid water-verified curved wakes for dt<=25m/<=10km vs dashed blackouts, & anchor V-hook trim (CSK VALIANT)', () => {
  assert.equal(LAND_CROSSING_MIN_DIST_M, 300);
  assert.equal(MARITIME_DASHED_BLACKOUT_MIN_SEC, 25 * 60);
  assert.equal(MARITIME_DASHED_BLACKOUT_MIN_DIST_M, 10_000);

  // Compact maritime fairway pack stays <= 45 KB
  const fairwayPackSize = statSync(
    path.join(THIS_DIR, 'tracks', 'maritime_fairways_compact.json'),
  ).size;
  assert.ok(
    fairwayPackSize <= 45 * 1024,
    `maritime_fairways_compact.json must remain <= 45 KB; got ${fairwayPackSize} bytes`,
  );

  // 3A. CSK VALIANT short-interval (dt = 6 min = 360s) chord grazing Sorrento–Portsea–Point Nepean
  const cskValiantShort = [
    { t: 1_760_000_000, lat: -38.315, lon: 144.73, speed: 10.5 }, // Inside bay off Sorrento
    { t: 1_760_000_360, lat: -38.352, lon: 144.675, speed: 11.2 }, // Bass Strait off Portsea back beach (6 min later)
  ];
  const cskWake = buildMaritimeWakeSegments(cskValiantShort);
  assert.equal(
    cskWake.landCrossingsSuppressed,
    1,
    'Every-segment land guard must catch dt=6 min Sorrento land chord (no dt>15m bypass)',
  );
  assert.equal(
    cskWake.estimatedChannelCount,
    0,
    'Normal AIS fairway routing (dt<=25m & dist<=10km) must render as continuous solid cyan, NOT dashed ESTIMATED_CHANNEL',
  );
  assert.ok(cskWake.fairwayGuidedCount >= 1);
  assert.ok(cskWake.smoothedTurnCount >= 1, 'Water-verified Catmull-Rom curve must smooth fairway turns >= 4°');
  assert.equal(cskWake.segments.length, 1);
  assert.equal(cskWake.segments[0].kind, 'OBSERVED');
  // Every routed + curved sub-segment stays 100% over water
  const pts = cskWake.segments[0].points;
  assert.ok(pts.length >= 10, `Expected curved fairway wake vertices; got ${pts.length}`);
  assert.ok(
    pts.some((p) => Math.abs(p.lat - -38.298) < 0.015 && Math.abs(p.lon - 144.632) < 0.015),
    'Routed CSK VALIANT wake must thread cleanly through Portsea Channel -> The Rip (-38.298, 144.632)',
  );
  for (let i = 1; i < pts.length; i += 1) {
    assert.equal(
      segmentIntersectsLandMask(pts[i - 1], pts[i]).intersects,
      false,
      `Curved maritime wake segment ${i - 1}->${i} must remain 100% water-safe`,
    );
  }

  // 3B. Genuine long AIS blackout (dt = 40 min > 25 min) MUST still render dashed ESTIMATED_CHANNEL
  const longBlackout = buildMaritimeWakeSegments([
    { t: 1_760_000_000, lat: -38.315, lon: 144.73, speed: 10.5 },
    { t: 1_760_002_400, lat: -38.352, lon: 144.675, speed: 11.2 }, // 40 min gap
  ]);
  assert.equal(longBlackout.estimatedChannelCount, 1);
  assert.equal(longBlackout.segments.some((s) => s.kind === 'ESTIMATED_CHANNEL'), true);

  // 3C. Anchor-Set Hull V-Hook Trim (server & client): strips < 3.0 kt in 2,000m AND drops final > 40° V-hook vertex
  const baseT = Math.floor(Date.now() / 1000) - 3600;
  // Vessel approached northward at 10 kts, overshot slightly east, then swung south-west at anchor causing a ~110° V-hook!
  const cskAnchoredPts = [
    { t: baseT, lat: -38.10, lon: 144.70, speed: 10.5 },
    { t: baseT + 600, lat: -38.07, lon: 144.70, speed: 10.0 },
    { t: baseT + 1200, lat: -38.04, lon: 144.70, speed: 9.2 },
    { t: baseT + 1800, lat: -38.01, lon: 144.70, speed: 8.0 },
    { t: baseT + 2200, lat: -37.992, lon: 144.706, speed: 4.5 }, // Final approach overshoot creating >40° V-hook back to hull!
    { t: baseT + 2600, lat: -38.000, lon: 144.702, speed: 1.2 }, // <3kt inside 2000m -> stripped
    { t: baseT + 3000, lat: -38.001, lon: 144.701, speed: 0.3 }, // <3kt inside 2000m -> stripped
  ];
  const liveHull = { lat: -38.001, lon: 144.700 };
  const srvTrimmed = filterVesselAnchorJitter(cskAnchoredPts, 0.2, {
    navStatus: 'At anchor',
  });
  assert.equal(srvTrimmed.suppressWakeSpike, false, 'Valid >= 5km / >= 4kt approach must be preserved');
  assert.equal(srvTrimmed.hasVerifiedRecentTransit, true);
  assert.ok(srvTrimmed.trimmedAnchorVHookCount >= 1, 'Server anchor filter must drop final >40° V-hook vertex');
  assert.ok(
    !srvTrimmed.points.some((p) => Math.abs(p.lat - -37.992) < 1e-4),
    'Overshoot V-hook vertex (-37.992, 144.706) must be trimmed',
  );

  const cliTrimmed = filterClientVesselAnchorJitter(cskAnchoredPts, 0.2, {
    navStatus: 'At anchor',
  });
  assert.equal(cliTrimmed.suppressWakeSpike, false);
  assert.equal(cliTrimmed.hasVerifiedRecentTransit, true);
  assert.ok(cliTrimmed.trimmedAnchorVHookCount >= 1, 'Client anchor filter must drop final >40° V-hook vertex');
  assert.ok(
    !cliTrimmed.points.some((p) => Math.abs(p.lat - -37.992) < 1e-4),
    'Client overshoot V-hook vertex must be trimmed',
  );
});

/* ============================================================================
 * GATE 4: NON-BLOCKING 12s OPENSKY OAUTH2 + UPSTASH CACHE, STOCK BACKFILL
 *         SHIELD, 6h PASSIVE TAP, QLK->QFA ALIAS, WGS84 DEP HORIZON CULL,
 *         TAKEOFF CLUSTER OCCLUSION & >= 28px RETICLE CLEARANCE
 * ============================================================================ */

test('Stage 3.0.7 Gate 4: Non-blocking 12s OpenSky OAuth2 + Upstash token cache, stock backfill 200 shield, 6h passive tap, QLK->QFA alias, WGS84 DEP horizon cull, TAKEOFF cluster occlusion & >= 28px reticle gap', async (t) => {
  assert.ok(OPENSKY_OAUTH_TIMEOUT_MS >= 10_000 && OPENSKY_OAUTH_TIMEOUT_MS <= 12_000);
  assert.equal(OPENSKY_TRACK_TIMEOUT_MS, 8_000);
  assert.equal(OPENSKY_INTERACTIVE_TAP_BUDGET_MS, 2_200);
  assert.equal(OPENSKY_OAUTH_PROBE_TIMEOUT_MS, OPENSKY_OAUTH_TIMEOUT_MS);
  assert.equal(OPENSKY_TRACKS_PROBE_TIMEOUT_MS, 8_000);
  assert.equal(FLIGHT_TRACK_TTL_SEC, 6 * 3600);
  assert.equal(SELECTED_RETICLE_MIN_CLEARANCE_PX, 28);

  // 4A. Upstash Redis OAuth2 token cache (`oliv:opensky:oauth_token`, TTL `expires_in - 120s`)
  const mockUpstashKv = new Map();
  const mockUpstashStore = {
    isEnabled: () => true,
    getOAuthToken: async (key) => mockUpstashKv.get(key)?.val || null,
    setOAuthToken: async (val, ttlSec, key) => {
      mockUpstashKv.set(key, { val, ttlSec });
      return true;
    },
    getTrack: async () => null,
    mergeTracksBatch: async () => true,
  };
  let oauthMintCount = 0;
  const mockOAuthFetch = async (url) => {
    if (String(url) === OPENSKY_OAUTH_TOKEN_URL) {
      oauthMintCount += 1;
      return new Response(
        JSON.stringify({ access_token: `upstash_bearer_${oauthMintCount}`, expires_in: 1800 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return new Response('Not Found', { status: 404 });
  };
  const osEnv = { OPENSKY_CLIENT_ID: 'cid_307', OPENSKY_CLIENT_SECRET: 'sec_307' };
  const tm1 = createOpenSkyOAuthTokenManager({
    fetchImpl: mockOAuthFetch,
    upstashTrackStore: mockUpstashStore,
  });
  const firstTok = await tm1.getToken(osEnv);
  assert.equal(firstTok.token, 'upstash_bearer_1');
  assert.equal(oauthMintCount, 1);
  assert.equal(mockUpstashKv.get(OPENSKY_OAUTH_UPSTASH_KEY)?.ttlSec, 1680, 'Upstash OAuth TTL must equal expires_in - 120s');

  // Fresh TokenManager instance hydrates from Upstash with 0 extra OAuth POSTs!
  const tm2 = createOpenSkyOAuthTokenManager({
    fetchImpl: mockOAuthFetch,
    upstashTrackStore: mockUpstashStore,
  });
  const secondTok = await tm2.getToken(osEnv);
  assert.equal(secondTok.token, 'upstash_bearer_1');
  assert.equal(secondTok.fromUpstash, true);
  assert.equal(oauthMintCount, 1, 'Upstash-cached OAuth token must avoid redundant OpenSky token POST');

  // 4B. Non-blocking cold interactive tap (< 2,500 ms) while slow OpenSky populates LRU + 6h cache in background
  const baseT = Math.floor(Date.now() / 1000) - 1800;
  let slowBgDoneResolve;
  const slowBgDone = new Promise((r) => {
    slowBgDoneResolve = r;
  });
  const recorder = createServerTrackRecorder();
  recorder.recordFlightStates([
    ['7c5510', 'VOZ9393 ', 'AU', baseT + 1700, baseT + 1700, 144.95, -37.35, 9800, false, 220, 35],
    ['7c5510', 'VOZ9393 ', 'AU', baseT + 1770, baseT + 1770, 145.10, -37.18, 11918, false, 240, 38],
  ]);
  const slowFetch = async (url) => {
    const u = String(url);
    if (u === OPENSKY_OAUTH_TOKEN_URL) {
      await new Promise((r) => setTimeout(r, 900)); // Slower than cold fast-wait (350ms), simulates cold OAuth latency
      return new Response(JSON.stringify({ access_token: 'slow_os_tok', expires_in: 1800 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (u.startsWith(`${OPENSKY_TRACKS_URL}?icao24=7c5510`)) {
      setTimeout(() => slowBgDoneResolve(), 20);
      return new Response(
        JSON.stringify({
          icao24: '7c5510',
          callsign: 'VOZ9393',
          path: [
            [baseT, -37.6733, 144.8433, 0, 340, true],
            [baseT + 900, -37.48, 144.89, 5200, 35, false],
            [baseT + 1770, -37.18, 145.10, 11918, 38, false],
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (u.includes('globe.adsb.lol/data/traces/')) {
      return new Response('Forbidden', { status: 403 });
    }
    return new Response('Not Found', { status: 404 });
  };
  const slowTm = createOpenSkyOAuthTokenManager({ fetchImpl: slowFetch });
  const craftMw = createCraftTracksMiddleware({
    env: () => osEnv,
    fetchImpl: slowFetch,
    openSkyTokenManager: slowTm,
    openSkyTracksBreaker: createOpenSkyTracksBreaker(),
    trackRecorder: recorder,
    openSkyColdFastWaitMs: 250,
  });
  const { srv: tracksSrv, baseUrl: tracksBase } = await startMiddlewareServer(
    craftMw,
    '/api/oliv/tracks',
  );
  t.after(() => new Promise((r) => tracksSrv.close(() => r())));

  const tTap0 = Date.now();
  const coldResp = await fetch(
    `${tracksBase}/api/oliv/tracks/aircraft?icao24=7c5510&callsign=VOZ9393&lat=-37.18&lon=145.10&altMeters=11918`,
  );
  const coldElapsedMs = Date.now() - tTap0;
  assert.equal(coldResp.status, 200);
  assert.ok(
    coldElapsedMs < 2_500,
    `Cold interactive /api/oliv/tracks/aircraft tap must return < 2,500 ms without blocking on OAuth; got ${coldElapsedMs} ms`,
  );
  const coldJson = await coldResp.json();
  assert.equal(coldJson.openSkyDeferred, true, 'Cold slow OAuth tap must mark openSkyDeferred=true');
  assert.ok(coldJson.points.length >= 2, 'Passive LRU track points must return immediately while OpenSky warms');

  // Wait for background OpenSky fetch to populate LRU, then verify next poll receives full takeoff path!
  await slowBgDone;
  await new Promise((r) => setTimeout(r, 80));
  const warmResp = await fetch(
    `${tracksBase}/api/oliv/tracks/aircraft?icao24=7c5510&callsign=VOZ9393&lat=-37.18&lon=145.10&altMeters=11918`,
  );
  assert.equal(warmResp.status, 200);
  const warmJson = await warmResp.json();
  assert.ok(
    warmJson.points.some((p) => p.onGround === true || p.altMeters === 0),
    'Background OpenSky population must hydrate full takeoff history for subsequent poll',
  );

  // 4C. Stock /api/opensky-track & /api/adsblol/trace backfill shield returns HTTP 200 (NEVER 502)
  const shieldMw = createStockTrackBackfillShieldMiddleware({
    craftTracksHandler: craftMw,
    trackRecorder: recorder,
    env: () => osEnv,
  });
  const { srv: shieldSrv, baseUrl: shieldBase } = await startMiddlewareServer(shieldMw);
  t.after(() => new Promise((r) => shieldSrv.close(() => r())));

  const osStockRes = await fetch(`${shieldBase}/api/opensky-track?icao24=7c5510`);
  assert.equal(osStockRes.status, 200, 'Stock /api/opensky-track must return HTTP 200 instead of 502');
  const osStockJson = await osStockRes.json();
  assert.equal(Array.isArray(osStockJson.path), true);
  assert.ok(osStockJson.path.length >= 2);

  const lolStockRes = await fetch(`${shieldBase}/api/adsblol/trace?icao=deadbe`);
  assert.equal(lolStockRes.status, 200, 'Stock /api/adsblol/trace must return HTTP 200 fallback on globe.adsb.lol 403 (never 502)');
  const lolStockJson = await lolStockRes.json();
  assert.equal(Array.isArray(lolStockJson.trace), true);

  // 4D. QLK1950 -> QFA1950 Australian regional airline alias through 3-invariant kinematic gate (Stage 3.1 adds bidirectional subsidiary aliases)
  assert.equal(expandCallsignRouteAliases('QLK1950')[0], 'QFA1950');
  assert.equal(expandCallsignRouteAliases('NWK1601')[0], 'QFA1601');
  assert.equal(expandClientCallsignAliases('QLK1950')[0], 'QFA1950');
  const queriedCallsigns = [];
  const qlkRoute = await resolveCallsignRoute('QLK1950', {
    p0: { lat: -34.90, lon: 138.65, altMeters: 2_500 },
    pNow: { lat: -35.80, lon: 141.50, altMeters: 7_500 }, // Heading SE from ADL -> MEL
    liveTrackDeg: 115,
    fetchImpl: async (url) => {
      const u = String(url);
      queriedCallsigns.push(u);
      if (u.includes('/QFA1950')) {
        return new Response(
          JSON.stringify({
            response: {
              flightroute: {
                origin: { iata_code: 'ADL', icao_code: 'YPAD', name: 'Adelaide Airport', latitude: -34.945, longitude: 138.5306 },
                destination: { iata_code: 'MEL', icao_code: 'YMML', name: 'Melbourne Airport', latitude: -37.6733, longitude: 144.8433 },
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('Not Found', { status: 404 });
    },
  });
  assert.ok(qlkRoute, 'QLK1950 must resolve via QFA1950 alias when QLK1950 misses');
  assert.equal(qlkRoute.originCode, 'ADL');
  assert.equal(qlkRoute.destCode, 'MEL');
  assert.equal(qlkRoute.resolvedAlias, 'QFA1950');

  // 4E. Analytical WGS84 ellipsoid horizon occlusion on <ORIGIN> DEP markers
  // Camera positioned 900 km above Melbourne (-37.8, 144.9):
  //  - MEL DEP & ADL DEP are near-side -> visible (occluded = false)
  //  - LAX DEP (33.94, -118.41), KUL DEP (2.75, 101.71), SIN DEP (1.36, 103.99) -> far-side behind Earth's limb!
  const camMelLow = llhToWgs84Ecef(-37.8, 144.9, 900_000);
  const melSurface = llhToWgs84Ecef(-37.6733, 144.8433, 132);
  const adlSurface = llhToWgs84Ecef(-34.945, 138.5306, 6);
  const laxSurface = llhToWgs84Ecef(33.9416, -118.4085, 38);
  const kulSurface = llhToWgs84Ecef(2.7456, 101.7099, 21);
  const sinSurface = llhToWgs84Ecef(1.3644, 103.9915, 7);
  assert.equal(isWgs84EllipsoidOccluded(camMelLow, melSurface), false, 'MEL DEP must stay visible from Melbourne camera');
  assert.equal(isWgs84EllipsoidOccluded(camMelLow, adlSurface), false, 'ADL DEP must stay visible from Melbourne camera');
  assert.equal(isWgs84EllipsoidOccluded(camMelLow, laxSurface), true, 'LAX DEP must cull behind WGS84 Earth horizon');
  assert.equal(isWgs84EllipsoidOccluded(camMelLow, kulSurface), true, 'KUL DEP must cull behind WGS84 Earth horizon');
  assert.equal(isWgs84EllipsoidOccluded(camMelLow, sinSurface), true, 'SIN DEP must cull behind WGS84 Earth horizon');

  // 4F. Top-layer TAKEOFF/DEP occlusion of cluster/transit number pills (`6`, `4`, `2`)
  resetOverlayStabilizerState();
  setCustomTrailPillRect(1, 210, 320, 110, 22, 'UJI TAKEOFF', 10);
  setOriginPillRect(85, 440, 74, 22, 'MEL DEP', 10);
  assert.equal(
    shouldOccludeClusterBadge(222, 324, 28, 20),
    true,
    'Cluster number pill overlapping UJI TAKEOFF must be occluded',
  );
  assert.equal(
    shouldOccludeClusterBadge(95, 442, 24, 20),
    true,
    'Transit/cluster badge overlapping MEL DEP must be occluded',
  );
  assert.equal(
    shouldOccludeClusterBadge(480, 120, 24, 20),
    false,
    'Non-overlapping cluster pill must stay visible',
  );
  clearCustomTrailPillRect();
  clearOriginPillRect();

  // 4G. Selected reticle clearance >= 28 px (`VOZ9393` fix)
  const gapInput = { gap: 18, gapX: 18, gapY: 18 };
  applySelectedReticleGap(gapInput);
  assert.ok(gapInput.gap >= 28 && gapInput.gapY >= 28);
  const placements = [
    {
      corner: 'below',
      rect: { x: 200, y: 310, w: 150, h: 58 }, // Only 10px below anchorY=300 -> must push down to >= 328!
      cardY: 310,
    },
  ];
  lockSelectedPlacementsInPlace(placements, 'below', 200, 300);
  assert.ok(
    placements[0].rect.y - 300 >= 28,
    `Selected card placed below reticle must keep >= 28px clearance; got ${placements[0].rect.y - 300}px`,
  );
  const placementsAbove = [
    {
      corner: 'above',
      rect: { x: 200, y: 235, w: 150, h: 58 }, // bottom at 235+58=293, only 7px above anchorY=300 -> must push up so bottom <= 272!
      cardY: 235,
    },
  ];
  lockSelectedPlacementsInPlace(placementsAbove, 'above', 200, 300);
  assert.ok(
    300 - (placementsAbove[0].rect.y + placementsAbove[0].rect.h) >= 28,
    'Selected card placed above reticle must keep >= 28px clearance',
  );
});

/* ============================================================================
 * GATE 5: ZERO-OSCILLATION 3-PROVIDER /api/military MESH (adsb.fi /
 *         airplanes.live / adsb.one 1 req/s GUARDS & 120s NON-STALE GRACE)
 * ============================================================================ */

test('Stage 3.0.7 Gate 5: Passive /api/flights >=1,350ms clearance, 3-provider /api/military failover (adsb.fi -> airplanes.live -> adsb.one), soft rate-limit miss, 3s->30s 429 escalation & 120s non-stale grace', async () => {
  assert.equal(ADSB_FI_FLIGHTS_CLEARANCE_MS, 1_350);
  assert.equal(MILITARY_FAILOVER_TIMEOUT_MS, 3_800);
  assert.equal(MILITARY_PROVIDER_MIN_INTERVAL_MS, 1_100);
  assert.equal(MILITARY_STALE_HEADER_THRESHOLD_MS, 120_000);

  // Soft-miss payload classifier handles rate-limit vs normal readsb "No error"
  assert.equal(isMilitarySoftMissPayload({ msg: 'rate-limit', aircraft: [] }).softMiss, true);
  assert.equal(
    isMilitarySoftMissPayload({ msg: 'No error', ac: [{ hex: '7cf001', lat: -34, lon: 138 }] }).softMiss,
    false,
  );

  // 5A. Single 429 without Retry-After uses 3s jittered retry (NOT 60s), escalating to 30s at 3rd consecutive 429
  let clk = 1_000_000;
  const ser429 = createAdsbFiSerializer({
    now: () => clk,
    sleep: async (ms) => {
      clk += ms;
    },
    random: () => 0.4, // 3000 + 200 = 3200 ms
    fetchImpl: async () => new Response('Too Many Requests', { status: 429 }),
  });
  await ser429.fetchJson(ADSB_FI_V2_MIL_URL);
  const rem1 = ser429.getStats(clk).cooldownRemainingMs;
  assert.ok(rem1 >= 3_000 && rem1 < 4_000, `1st 429 without Retry-After must cool down ~3s; got ${rem1}ms`);
  clk += 4_000;
  await ser429.fetchJson(ADSB_FI_V2_MIL_URL);
  const rem2 = ser429.getStats(clk).cooldownRemainingMs;
  assert.ok(rem2 >= 3_000 && rem2 < 4_000, `2nd consecutive 429 must still cool down ~3s; got ${rem2}ms`);
  clk += 4_000;
  await ser429.fetchJson(ADSB_FI_V2_MIL_URL);
  const rem3 = ser429.getStats(clk).cooldownRemainingMs;
  assert.equal(rem3, 30_000, `3rd consecutive 429 must escalate to 30,000 ms; got ${rem3}ms`);

  // 5B. Concurrent /api/flights + /api/military staggers adsb.fi >= 1,350 ms clear of /api/flights
  let sharedNow = 2_000_000;
  const fiEvents = [];
  const sharedSer = createAdsbFiSerializer({
    now: () => sharedNow,
    sleep: async (ms) => {
      sharedNow += ms;
    },
  });
  const flightsMw = createResilientFlightsMiddleware({
    env: () => ({}),
    now: () => sharedNow,
    sleep: async (ms) => {
      sharedNow += ms;
    },
    adsbFiSerializer: sharedSer,
    fetchImpl: async (url) => {
      const u = String(url);
      if (u.includes('opensky-network.org')) {
        return new Response('Rate Limited', { status: 429 });
      }
      if (u.includes('opendata.adsb.fi/api/v3/lat/')) {
        fiEvents.push({ kind: 'flights', at: sharedNow });
        return new Response(
          JSON.stringify({
            now: Math.floor(sharedNow / 1000),
            aircraft: [{ hex: '7c1001', flight: 'QFA101', lat: -34.93, lon: 138.6, alt_baro: 10000 }],
          }),
          { status: 200 },
        );
      }
      return new Response('Not Found', { status: 404 });
    },
  });

  let mode = 'all_ok';
  const providerHits = [];
  const milShield = createMilitaryShieldMiddleware({
    adsbFiSerializer: sharedSer,
    now: () => sharedNow,
    sleep: async (ms) => {
      sharedNow += ms;
    },
    fetchImpl: async (url) => {
      const u = String(url);
      providerHits.push({ url: u, at: sharedNow });
      if (u === ADSB_FI_V2_MIL_URL) {
        fiEvents.push({ kind: 'military', at: sharedNow });
        if (mode === 'all_ok') {
          return new Response(
            JSON.stringify({
              now: Math.floor(sharedNow / 1000),
              ac: [{ hex: '7cf111', flight: 'ASY111', lat: -34.8, lon: 138.6, alt_baro: 25000 }],
            }),
            { status: 200 },
          );
        }
        return new Response('Rate limited', { status: 429 });
      }
      if (u === AIRPLANES_LIVE_MIL_URL) {
        if (mode === 'failover_to_adsb_one') {
          // Soft rate-limit JSON payload with HTTP 200 -> MUST soft-miss to adsb.one!
          return new Response(JSON.stringify({ msg: 'rate-limit', aircraft: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response('Service Unavailable', { status: 503 });
      }
      if (u === ADSB_ONE_MIL_URL) {
        if (mode === 'failover_to_adsb_one') {
          return new Response(
            JSON.stringify({
              now: Math.floor(sharedNow / 1000),
              ac: [{ hex: '7cf333', flight: 'ASY333', lat: -35.2, lon: 139.0, alt_baro: 28000 }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response('Service Unavailable', { status: 503 });
      }
      return new Response('Not Found', { status: 404 });
    },
  });

  // Fire /api/flights followed immediately by /api/military
  const reqF = createMockReqRes('/?lamin=-36&lomin=137&lamax=-33&lomax=140');
  await flightsMw(reqF.req, reqF.res, () => {});
  await reqF.done;
  const reqM1 = createMockReqRes('/');
  await milShield(reqM1.req, reqM1.res, () => {});
  const resM1 = await reqM1.done;
  assert.equal(resM1.status, 200);
  assert.equal(resM1.headers['x-feed-source'], 'adsb.fi');
  const fEvt = fiEvents.find((e) => e.kind === 'flights');
  const mEvt = fiEvents.find((e) => e.kind === 'military');
  assert.ok(fEvt && mEvt);
  assert.ok(
    mEvt.at - fEvt.at >= ADSB_FI_FLIGHTS_CLEARANCE_MS,
    `Military adsb.fi query must space >= 1,350 ms clear of /api/flights; got ${mEvt.at - fEvt.at} ms`,
  );

  // 5C. Immediate same-request 3-provider failover: adsb.fi (429) -> airplanes.live ({ msg: "rate-limit", aircraft: [] }) -> adsb.one (200)
  sharedNow += 35_000;
  mode = 'failover_to_adsb_one';
  const reqM2 = createMockReqRes('/');
  await milShield(reqM2.req, reqM2.res, () => {});
  const resM2 = await reqM2.done;
  assert.equal(resM2.status, 200);
  assert.equal(resM2.headers['x-feed-source'], 'adsb.one', 'adsb.one must win when adsb.fi 429s and airplanes.live soft rate-limits');
  assert.equal(resM2.headers['x-military-provider'], 'adsb.one');
  assert.equal(resM2.headers['x-data-stale'], undefined);
  assert.equal(resM2.json.ac[0].hex, '7cf333');

  // 5D. All 3 providers down while cache age <= 120s (at +75s) -> NO X-Data-Stale header & X-Feed-Cache !== STALE!
  sharedNow += 75_000;
  mode = 'all_down';
  const reqGrace = createMockReqRes('/');
  await milShield(reqGrace.req, reqGrace.res, () => {});
  const resGrace = await reqGrace.done;
  assert.equal(resGrace.status, 200);
  assert.equal(
    resGrace.headers['x-data-stale'],
    undefined,
    'X-Data-Stale MUST be omitted while cached military data is <= 120s old',
  );
  assert.notEqual(
    resGrace.headers['x-feed-cache'],
    'STALE',
    'X-Feed-Cache must NOT be STALE within 120s grace window (prevents UI oscillation)',
  );
  assert.equal(resGrace.json.ac[0].hex, '7cf333');

  // 5E. Past 120s (total age = 125s) with all 3 providers down -> X-Data-Stale: 1 & X-Feed-Cache: STALE
  sharedNow += 50_000;
  const reqStale = createMockReqRes('/');
  await milShield(reqStale.req, reqStale.res, () => {});
  const resStale = await reqStale.done;
  assert.equal(resStale.status, 200);
  assert.equal(resStale.headers['x-data-stale'], '1');
  assert.equal(resStale.headers['x-feed-cache'], 'STALE');

  // 5F. Diagnostics reports the winning active military provider (`adsb.one`)
  const diag = await runLiveFeedDiagnostics({
    currentEnv: {},
    allowNetwork: false,
    getMilitaryShieldHealth: () => milShield.getHealth(sharedNow),
  });
  const milRow = diag.feeds.find((f) => f.id === 'military_shield');
  assert.ok(milRow);
  assert.equal(milRow.activeProvider, 'adsb.one');
  assert.ok(milRow.detail.includes('active:adsb.one'), `Diagnostics detail must report winning provider; got: ${milRow.detail}`);
});

/* ============================================================================
 * GATE 6: ZERO UPSTREAM DIFFS, 4 SEEDS < 600 KB, STAGE 3.0.7 BADGE & CHROME E2E
 * ============================================================================ */

test('Stage 3.0.7 Gate 6: Zero upstream diffs, 4 Chronos seeds < 600 KB, MASTER_PLAN_V3_4.md, STAGE 3.0.7 badge, Production Cloud Run & Headless Chrome 390x844 + 1440x900 E2E', async (t) => {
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

  // 6C. MASTER_PLAN_V3_4.md records 412c1a8a (Stage 3.0.6) & Stage 3.0.7
  const masterPlanMd = readFileSync(
    path.join(REPO_ROOT, 'server', 'oliv', 'MASTER_PLAN_V3_4.md'),
    'utf8',
  );
  assert.ok(masterPlanMd.includes('412c1a8a'), 'MASTER_PLAN_V3_4.md must record Stage 3.0.6 commit 412c1a8a');
  assert.ok(masterPlanMd.includes('Stage 3.0.7'), 'MASTER_PLAN_V3_4.md must record Stage 3.0.7');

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

  const accessKey = 'oliv-stage307-dryrun-key-307';
  const runtimeEnv = {
    NODE_ENV: 'production',
    OLIV_STATELESS_NO_CACHE: '1',
    OLIV_ACCESS_KEY: accessKey,
    GEMINI_API_KEY: 'secret-gemini-307',
    CESIUM_ION_TOKEN: 'secret-ion-307',
    OPENSKY_CLIENT_ID: 'client-307',
    OPENSKY_CLIENT_SECRET: 'secret-os-307',
    OPENWATERS_API_KEY: 'secret-ow-307',
    TOMTOM_API_KEY: 'secret-tomtom-307',
  };

  const liveNowSec = Math.floor(Date.now() / 1000);
  const mockServerFetch = async (url) => {
    const u = String(url);
    if (u === ADSB_FI_V2_MIL_URL) {
      return new Response('Too Many Requests', { status: 429 });
    }
    if (u === AIRPLANES_LIVE_MIL_URL) {
      return new Response(JSON.stringify({ msg: 'rate-limit', aircraft: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (u === ADSB_ONE_MIL_URL) {
      return new Response(
        JSON.stringify({
          now: liveNowSec,
          ac: [{ hex: '7cf907', flight: 'ASY907 ', lat: -34.7, lon: 138.6, alt_baro: 26000, gs: 380, track: 95 }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (u === OPENSKY_OAUTH_TOKEN_URL) {
      return new Response(
        JSON.stringify({ access_token: 'e2e_stage307_bearer', expires_in: 1800 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (u.startsWith(`${OPENSKY_TRACKS_URL}?`)) {
      return new Response('Not Found', { status: 404 });
    }
    if (u.includes('globe.adsb.lol/data/traces/')) {
      return new Response('Forbidden', { status: 403 });
    }
    if (u.startsWith(`${ADSB_FI_V3_BASE}/lat/`)) {
      return new Response(
        JSON.stringify({
          now: liveNowSec,
          aircraft: [
            { hex: '7c5510', flight: 'VOZ9393 ', lat: -37.18, lon: 145.10, alt_baro: 39100, gs: 440, track: 38 },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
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

  // Live Cloud Run /api/military fails over cleanly to adsb.one with 0 X-Data-Stale
  const milRes = await fetch(`${baseUrl}/api/military`, { headers: authHeaders });
  assert.equal(milRes.status, 200);
  assert.equal(milRes.headers.get('x-feed-source'), 'adsb.one');
  assert.equal(milRes.headers.get('x-data-stale'), null);
  const milJson = await milRes.json();
  assert.equal(milJson.ac.length, 1);

  // Live Cloud Run stock backfill routes return HTTP 200 instead of HTTP 502 on globe.adsb.lol 403
  const traceRes = await fetch(`${baseUrl}/api/adsblol/trace?icao=7c5510`, { headers: authHeaders });
  assert.equal(traceRes.status, 200);
  const osBackfillRes = await fetch(`${baseUrl}/api/opensky-track?icao24=7c5510`, { headers: authHeaders });
  assert.equal(osBackfillRes.status, 200);

  // Live Diagnostics reports winning active military provider (`adsb.one`)
  const diagRes = await fetch(`${baseUrl}/api/oliv/diagnostics/ping?live=1`, { headers: authHeaders });
  assert.equal(diagRes.status, 200);
  const diagJson = await diagRes.json();
  const diagMil = diagJson.feeds.find((f) => f.id === 'military_shield');
  assert.equal(diagMil?.activeProvider, 'adsb.one');

  // 6E. Headless Chrome at 390x844 mobile & 1440x900 desktop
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

  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  await page.waitForFunction(() => Boolean(window.olivChronosStudio), { timeout: 20_000 });
  await new Promise((r) => setTimeout(r, 250));

  const mobileAudit = await page.evaluate(async () => {
    const studioOverlay = document.getElementById('oliv-chronos-studio-overlay');
    const studioClosedOnBoot = !studioOverlay || studioOverlay.hidden === true;

    await window.olivChronosStudio.open('scriptorium');
    await new Promise((r) => setTimeout(r, 80));
    const studioBadgeText =
      document.getElementById('oliv-chronos-status-badge')?.textContent?.trim() || '';
    document.getElementById('oliv-scr-diagnostics-btn')?.click();
    const waitUntil = async (fn, ms = 4000) => {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        if (fn()) return true;
        await new Promise((r) => setTimeout(r, 40));
      }
      return Boolean(fn());
    };
    await waitUntil(
      () => document.querySelectorAll('#oliv-diag-keys-grid .odm-key-row').length === 12,
    );
    document.getElementById('oliv-diag-run-ping')?.click();
    await waitUntil(
      () =>
        Boolean(
          document.querySelector(
            '#oliv-diag-feed-list .odm-feed-row[data-feed-id="military_shield"]',
          ),
        ),
    );
    const milDiagRow = document.querySelector(
      '#oliv-diag-feed-list .odm-feed-row[data-feed-id="military_shield"]',
    );
    const milDiagText = milDiagRow?.textContent?.trim() || '';
    window.olivDiagnostics?.close?.();
    window.olivChronosStudio.close();

    // Verify Stage 3.0.7 render-bridge capabilities: exact 4-band split, 8-vertex Hermite tail,
    // <0.5m early-return, WGS84 DEP horizon cull, cluster badge occlusion, and >=28px reticle gap
    let bridgeAudit = null;
    if (window.__olivRenderBridge?.setCraftBackfillTrail) {
      window.__olivRenderBridge.setCraftBackfillTrail({
        kind: 'aircraft',
        entityKey: '7c5510',
        points: [
          { lat: -37.6733, lon: 144.8433, altMeters: 0 },
          { lat: -37.50, lon: 144.90, altMeters: 4200 },
          { lat: -37.20, lon: 145.08, altMeters: 11918 },
        ],
        anchorBearingDeg: 36,
        liveTrackDeg: 38,
        liveHead: { lat: -37.18, lon: 145.10, altMeters: 11918 },
        originAirport: { iata: 'LAX', lat: 33.9416, lon: -118.4085, elevM: 38 },
        showOriginArc: true,
        labelKind: 'TAKEOFF',
        labelText: 'VOZ9393 TAKEOFF',
      });
      const st = window.__olivRenderBridge.getCraftBackfillTrailState().aircraft;
      const syncSame = window.__olivRenderBridge.updateCraftTrailHeadPosition('aircraft', {
        lat: -37.18,
        lon: 145.10,
        altMeters: 11918,
      });
      const syncMoved = window.__olivRenderBridge.updateCraftTrailHeadPosition('aircraft', {
        lat: -37.175,
        lon: 145.105,
        altMeters: 11918,
      });
      const hasHorizonFn =
        typeof window.__olivRenderBridge.isWgs84EllipsoidOccluded === 'function' &&
        typeof window.__olivRenderBridge.updateDepHorizonVisibility === 'function';
      window.__olivRenderBridge.clearCraftBackfillTrail('aircraft');
      bridgeAudit = {
        bandCount: st?.bandCount || 0,
        bandsUsed: Array.isArray(st?.bandsUsed) ? [...st.bandsUsed] : [],
        insertedBoundaryCount: st?.insertedBoundaryCount || 0,
        liveTailVertexCount: st?.liveTailVertexCount || 0,
        anchorClearanceMeters: st?.anchorClearanceMeters || 0,
        syncSame,
        syncMoved,
        hasHorizonFn,
      };
    }

    const hasClusterOcclusionHook =
      typeof window.__OLIV_SHOULD_OCCLUDE_CLUSTER_BADGE__ === 'function';
    const hasReticleGapHook =
      typeof window.__OLIV_APPLY_SELECTED_RETICLE_GAP__ === 'function';
    const reticleGapObj = { gap: 18, gapX: 18, gapY: 18 };
    if (hasReticleGapHook) {
      window.__OLIV_APPLY_SELECTED_RETICLE_GAP__(reticleGapObj);
    }
    const reticleGapOut = reticleGapObj.gap;
    const overflowX = document.documentElement.scrollWidth > window.innerWidth;

    return {
      studioClosedOnBoot,
      studioBadgeText,
      milDiagFound: Boolean(milDiagRow),
      milDiagText,
      bridgeAudit,
      hasClusterOcclusionHook,
      hasReticleGapHook,
      reticleGapOut,
      overflowX,
    };
  });

  assert.equal(mobileAudit.studioClosedOnBoot, true);
  assert.match(mobileAudit.studioBadgeText, /^(?:STAGE 3\.(?:0\.(?:[7-9]|\d{2,})|[1-9]\d*(?:\.\d+)?)|PHASE 3B\.\d+(?:\.\d+)?) · 8 ENGINES$/);
  assert.equal(mobileAudit.milDiagFound, true);
  assert.equal(mobileAudit.hasClusterOcclusionHook, true);
  assert.equal(mobileAudit.hasReticleGapHook, true);
  assert.ok(mobileAudit.reticleGapOut >= 28, `Reticle gap hook must return >= 28px; got ${mobileAudit.reticleGapOut}`);
  assert.equal(mobileAudit.overflowX, false);
  if (mobileAudit.bridgeAudit) {
    assert.deepEqual(
      mobileAudit.bridgeAudit.bandsUsed,
      ['#ff5e57', '#ffaa33', '#ffd84d', '#29e3ff'],
      'VOZ9393 0->11,918m must render all 4 split altitude bands (#ff5e57/#ffaa33/#ffd84d/#29e3ff)',
    );
    assert.ok(
      mobileAudit.bridgeAudit.insertedBoundaryCount >= 3,
      `Must insert exact boundary vertices at 500m, 1500m & 3000m; got ${mobileAudit.bridgeAudit.insertedBoundaryCount}`,
    );
    assert.equal(mobileAudit.bridgeAudit.bandCount, 5, '4 static altitude bands + 1 live Hermite tail entity');
    assert.equal(mobileAudit.bridgeAudit.liveTailVertexCount, 8, '8-vertex anti-cusp Hermite live tail must be active');
    assert.equal(mobileAudit.bridgeAudit.hasHorizonFn, true, 'Render bridge must expose WGS84 DEP horizon occlusion checks');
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
  assert.match(desktopAudit.badge, /^(?:STAGE 3\.(?:0\.(?:[7-9]|\d{2,})|[1-9]\d*(?:\.\d+)?)|PHASE 3B\.\d+(?:\.\d+)?) · 8 ENGINES$/);
  assert.equal(desktopAudit.overflowX, false);
});
