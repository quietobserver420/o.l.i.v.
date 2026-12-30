/**
 * Stage 3.1-RC1 — High-Frequency Spatial/Kinematic Upgrade & Complete
 * Post-3.0.10 Forensic Seal Master Audit Suite
 * (`server/oliv/stage31SpatialKinematicsAndTrailSeal.test.mjs`).
 *
 * Verifies every Gate 1 + Gate 2 + Stage 3 deliverable under
 * `NODE_ENV=production` + `OLIV_STATELESS_NO_CACHE=1` + Headless Chrome
 * (`390x844` mobile & `1440x900` desktop), wrapped with `ciDistGuard.mjs`
 * for unit-only GitHub Actions shards.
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
  applyAftTailconeOffset,
  buildSurfaceClippedOriginArc,
  classifyAircraftOrigin,
  clipElevatedVerticesToWgs84Silhouette,
  computeClampedTrailPillScreenPos,
  computeVisualAltitudeParityM,
  densifyClientGeodesicWakeChords,
  expandClientCallsignAliases,
  isVertexVisibleOnWgs84Silhouette,
  normalizeHistoricalBaroAltitudes,
  sanitizeClientAisText,
  trimMaritimeRacetrackWake,
} from '../../src/oliv/craftTrails.mjs';
import {
  installKinematicsBridge,
  isContactEligibleForDeadReckoning,
  KINEMATICS_ADAPTIVE_LOW_FPS,
  KINEMATICS_GOVERNOR_OWNER,
  KINEMATICS_HIGH_FPS,
} from '../../src/oliv/kinematicsBridge.mjs';
import {
  disambiguateScreenHits,
  formatContactTelemetryChip,
  MULTI_HIT_RADIUS_PX,
} from '../../src/oliv/multiHitSelector.mjs';
import {
  computeRangeAndBearingKm,
  isDrawModeActive,
  parseLatLonOrDms,
} from '../../src/oliv/placePinAnywhere.mjs';
import {
  createSpatialKinematicCore,
  KINEMATIC_FLAG_ACTIVE,
  KINEMATIC_FLAG_SELECTED,
  KINEMATIC_STRIDE,
} from '../../src/oliv/spatialWorker.mjs';
import { installSseDeltaClient } from '../../src/oliv/sseDeltaClient.mjs';
import { injectOlivRuntimeHooks } from '../../src/oliv/viteOlivPlugin.mjs';
import {
  _resetRenderGovernorForTest,
  getRenderGovernorDiagnostics,
  installRenderGovernor,
} from '../../src/renderGovernor.js';
import {
  AUDITED_ROOT_SEAM_FILES,
  isAllowedOlivRepoPath,
  shouldSkipMissingDistInCi,
} from './ciDistGuard.mjs';
import { createCloudRunServer } from './cloudrunServer.mjs';
import {
  createCraftTracksMiddleware,
  fetchFr24FlightTrack,
  FR24_HARD_403_COOLDOWN_MS,
  FR24_MIN_SPACING_MS,
  FR24_SOFT_429_COOLDOWN_MS,
  needsOriginHistoryStitch,
  resetFr24PacerState,
  stitchDepartureHistoryPoints,
} from './craftTracks.mjs';
import {
  expandCallsignRouteAliases,
  expandFr24CallsignCandidates,
  isWithinOceaniaBounds,
} from './flightRoutes.mjs';
import {
  buildMaritimeWakeSegments,
  densifyGeodesicWakeChords,
  MARITIME_GEODESIC_MAX_CHORD_M,
  OBSERVED_HARBOUR_CONTINUITY_MAX_DIST_M,
} from './maritimeFairways.mjs';
import { sanitizeAisVesselName } from './openWatersAis.mjs';
import {
  closeAllSseStreams,
  createSseDeltaStreamMiddleware,
  MAX_SSE_CLIENTS,
} from './sseDeltaStream.mjs';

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
          '--use-gl=angle',
          '--use-angle=swiftshader',
          '--enable-unsafe-swiftshader',
        ],
      })
      .then((b) => {
        sharedBrowser = b;
        return b;
      })
  : Promise.resolve(null);

test.after(async () => {
  closeAllSseStreams();
  if (sharedBrowser) {
    await sharedBrowser.close().catch(() => {});
    sharedBrowser = null;
  }
});

/* ============================================================================
 * 1. GATE 1A — FR24 45s SOFT-429, NON-TERMINAL ORIGIN STITCH, ALIASES & BARO
 * ============================================================================ */
test('Stage 3.1 Gate 1A: FR24 45s soft-429 / 6h 403 WAF, non-terminal partial tar1090->FR24 stitch, QLK/UZY aliases & historical baroAltM normalization', async () => {
  assert.equal(FR24_SOFT_429_COOLDOWN_MS, 45_000);
  assert.equal(FR24_HARD_403_COOLDOWN_MS, 6 * 60 * 60_000);
  assert.equal(FR24_MIN_SPACING_MS, 800);

  // 1A-1. Subsidiary & Oceania GA registration aliases
  assert.equal(isWithinOceaniaBounds(-34.94, 138.53), true);
  assert.equal(isWithinOceaniaBounds(51.47, -0.45), false);

  const qlkAliases = expandCallsignRouteAliases('QLK1547', {
    lat: -34.94,
    lon: 138.53,
  });
  assert.ok(qlkAliases.includes('QFA1547'), 'QLK1547 must alias to QFA1547');
  const qlkCandidates = expandFr24CallsignCandidates('QLK1547', {
    lat: -34.94,
    lon: 138.53,
  });
  assert.ok(qlkCandidates.includes('QLK1547'));
  assert.ok(qlkCandidates.includes('QFA1547'));

  const qfaReverse = expandCallsignRouteAliases('QFA1547', {
    lat: -34.94,
    lon: 138.53,
  });
  assert.ok(qfaReverse.includes('QLK1547'), 'QFA1547 must alias back to QLK1547');

  const uzyOceania = expandCallsignRouteAliases('UZY', {
    lat: -34.94,
    lon: 138.53,
  });
  assert.ok(uzyOceania.includes('VH-UZY'), 'Oceania 3-letter callsign UZY must alias to VH-UZY');

  const uzyEurope = expandCallsignRouteAliases('UZY', {
    lat: 51.47,
    lon: -0.45,
  });
  assert.equal(
    uzyEurope.includes('VH-UZY'),
    false,
    'Non-Oceania 3-letter callsign must NOT receive VH- prefix',
  );

  const clientAliases = expandClientCallsignAliases('QLK1547', {
    lat: -34.94,
    lon: 138.53,
  });
  assert.ok(clientAliases.includes('QFA1547'));
  const clientGa = expandClientCallsignAliases('UZY', {
    lat: -34.94,
    lon: 138.53,
  });
  assert.ok(clientGa.includes('VH-UZY'));
  assert.ok(
    expandFr24CallsignCandidates('VOZ412', { lat: -33.9, lon: 151.2 }).includes('VARA412'),
  );

  // 1A-2. FR24 45s soft-429 vs 6h hard-403 WAF cooldown
  resetFr24PacerState();
  const trips429 = [];
  const breaker429 = {
    isOpen: () => false,
    trip(host, status, cooldownMs, nowMs) {
      trips429.push({ host, status, cooldownMs, until: nowMs + cooldownMs });
    },
  };
  let fr24Calls = 0;
  const soft429Res = await fetchFr24FlightTrack({
    icao24: '7c6b31',
    callsign: 'QFA884',
    lat: -33.5,
    lon: 128.0,
    traceHostBreaker: breaker429,
    fetchImpl: async () => {
      fr24Calls += 1;
      return new Response('Too Many Requests', { status: 429 });
    },
  });
  assert.equal(fr24Calls, 1);
  assert.equal(soft429Res.circuitBroken, true);
  assert.equal(soft429Res.softBackoff, true);
  assert.equal(soft429Res.hardBlocked, false);
  assert.equal(soft429Res.backoffMs, FR24_SOFT_429_COOLDOWN_MS);
  assert.equal(trips429.length, 1);
  assert.equal(trips429[0].status, 429);
  assert.equal(trips429[0].cooldownMs, 45_000);

  resetFr24PacerState();
  const trips403 = [];
  const breaker403 = {
    isOpen: () => false,
    trip(host, status, cooldownMs, nowMs) {
      trips403.push({ host, status, cooldownMs, until: nowMs + cooldownMs });
    },
  };
  const hard403Res = await fetchFr24FlightTrack({
    icao24: '7c6b31',
    callsign: 'QFA884',
    lat: -33.5,
    lon: 128.0,
    traceHostBreaker: breaker403,
    fetchImpl: async () => new Response('Forbidden', { status: 403 }),
  });
  assert.equal(hard403Res.circuitBroken, true);
  assert.equal(hard403Res.hardBlocked, true);
  assert.equal(hard403Res.softBackoff, false);
  assert.equal(hard403Res.backoffMs, FR24_HARD_403_COOLDOWN_MS);
  assert.equal(trips403.length, 1);
  assert.equal(trips403[0].status, 403);
  assert.equal(trips403[0].cooldownMs, 6 * 3_600_000);

  // 1A-3. Non-terminal partial tar1090 -> FR24 origin stitch (QFA884 PER->ADL)
  const nowSec = Math.floor(Date.now() / 1000);
  const partialCruise = [
    { t: nowSec - 600, lat: -33.8, lon: 132.0, altMeters: 11277, baroAltM: 11277, source: 'tar1090' },
    { t: nowSec - 300, lat: -34.2, lon: 134.5, altMeters: 11277, baroAltM: 11277, source: 'tar1090' },
    { t: nowSec - 60, lat: -34.6, lon: 136.8, altMeters: 10900, baroAltM: 10900, source: 'tar1090' },
  ];
  assert.equal(
    needsOriginHistoryStitch(partialCruise, {
      originAirport: { lat: -31.9403, lon: 115.967 },
      liveAltFt: 35800,
    }),
    true,
    'Partial cruise track starting >35km from origin & <25min above FL180 must trigger FR24 stitch',
  );

  const stitched = stitchDepartureHistoryPoints(
    [
      { t: nowSec - 7200, lat: -31.9403, lon: 115.967, altMeters: 20, baroAltM: 20, source: 'fr24' },
      { t: nowSec - 6900, lat: -32.15, lon: 117.2, altMeters: 4200, baroAltM: 4200, source: 'fr24' },
      { t: nowSec - 500, lat: -33.9, lon: 132.6, altMeters: 11277, baroAltM: 11277, source: 'fr24' },
    ],
    partialCruise,
  );
  assert.ok(Array.isArray(stitched) && stitched.length >= 5);
  assert.equal(stitched[0].t, nowSec - 7200);
  assert.equal(stitched[stitched.length - 1].t, nowSec - 60);
  for (let i = 1; i < stitched.length; i += 1) {
    assert.ok(
      stitched[i].t > stitched[i - 1].t,
      'Stitched departure + live track must remain strictly monotonically ordered',
    );
  }

  // End-to-end createCraftTracksMiddleware `/aircraft` non-terminal partial tar1090 -> FR24 stitch
  resetFr24PacerState();
  const craftTracksMw = createCraftTracksMiddleware({
    env: () => ({ OLIV_STATELESS_NO_CACHE: '1' }),
    fetchImpl: async (url) => {
      const u = String(url);
      if (u.includes('trace_full') || u.includes('trace_recent')) {
        if (u.includes('theairtraffic.com')) {
          return new Response(
            JSON.stringify({
              timestamp: nowSec - 600,
              trace: [
                [0, -33.8, 132.0, 37000, 450, 105],
                [300, -34.2, 134.5, 37000, 450, 105],
                [540, -34.6, 136.8, 35800, 445, 105],
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response('Not Found', { status: 404 });
      }
      if (u.includes('data-cloud.flightradar24.com')) {
        return new Response(
          JSON.stringify({
            full_count: 1,
            '3a11f900': ['7C6B31', -34.6, 136.8, 105, 35800, 445, '0000', 'F', 'B738', 'VH-VXA', nowSec, 'PER', 'ADL', 'QF884', 0, 0, 'QFA884'],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (u.includes('data-live.flightradar24.com/clickhandler')) {
        return new Response(
          JSON.stringify({
            trail: [
              { ts: nowSec - 6600, lat: -31.9403, lng: 115.967, alt: 0, spd: 120, hd: 100 },
              { ts: nowSec - 6300, lat: -32.2, lng: 117.1, alt: 12000, spd: 320, hd: 105 },
              { ts: nowSec - 3600, lat: -33.1, lng: 125.0, alt: 37000, spd: 455, hd: 105 },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (u.includes('adsbdb.com') || u.includes('hexdb.io') || u.includes('vrs-standing-data')) {
        return new Response(
          JSON.stringify({
            response: {
              flightroute: {
                callsign: 'QFA884',
                origin: { iata_code: 'PER', icao_code: 'YPPH', latitude: -31.9403, longitude: 115.967 },
                destination: { iata_code: 'ADL', icao_code: 'YPAD', latitude: -34.945, longitude: 138.531 },
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('Not Found', { status: 404 });
    },
  });
  let historyBody = '';
  let historyStatus = 0;
  await new Promise((resolve) => {
    const mockReq = {
      method: 'GET',
      url: '/aircraft?icao24=7c6b31&callsign=QFA884&lat=-34.6&lon=136.8&altMeters=10900&heading=105',
      headers: { host: '127.0.0.1:4173' },
    };
    const mockRes = {
      statusCode: 200,
      headers: {},
      setHeader(k, v) {
        this.headers[k.toLowerCase()] = v;
      },
      end(chunk) {
        historyStatus = this.statusCode;
        historyBody = String(chunk || '');
        resolve();
      },
    };
    craftTracksMw(mockReq, mockRes, () => resolve());
  });
  assert.equal(historyStatus, 200);
  const historyRes = JSON.parse(historyBody);
  assert.ok(Array.isArray(historyRes.points) && historyRes.points.length >= 5);
  assert.ok(
    historyRes.originStitchedFromFr24 === true ||
      String(historyRes.source || '').includes('fr24'),
    `Partial tar1090 cruise track must stitch FR24 departure climb (source=${historyRes.source}, originStitchedFromFr24=${historyRes.originStitchedFromFr24})`,
  );
  assert.ok(
    historyRes.points[0].baroAltM < 100,
    `Earliest stitched departure point must preserve low ground/climb baroAltM (got ${historyRes.points[0].baroAltM})`,
  );

  // 1A-4. Historical per-point baroAltM normalization (QFA7398 / JST577)
  const normClimb = normalizeHistoricalBaroAltitudes([
    { t: 100, lat: -37.67, lon: 144.84, alt_baro: 'ground', altMeters: 11277 },
    { t: 220, lat: -37.55, lon: 144.65, alt_baro: 4500, altMeters: 11277 },
    { t: 400, lat: -37.2, lon: 144.1, alt_baro: 18500 },
    { t: 700, lat: -36.5, lon: 143.0, alt_baro: 37000 },
  ]);
  assert.equal(normClimb[0].baroAltM, 0, '"ground" waypoint must normalize to 0m, never cruise FL370');
  assert.ok(
    Math.abs(normClimb[1].baroAltM - 4500 * 0.3048) < 2,
    '4,500 ft climb waypoint must normalize to ~1,372 m',
  );
  assert.ok(normClimb[2].baroAltM > 5500 && normClimb[3].baroAltM > 11000);
});

/* ============================================================================
 * 2. GATE 1B — VESSEL TRACK SUPPRESSION, HARBOUR CONTINUITY, CHORDS & \uFFFD
 * ============================================================================ */
test('Stage 3.1 Gate 1B: Stock vessel grey-line suppression, <=6km observed-AIS harbour continuity (0 gaps), terminal-only U-turn trim, S-turn smoothing, <=2km geodesic chords & \\uFFFD sanitizer', () => {
  // 2A. Verify zero-touch runtime hooks inject vessel-layer suppression + \uFFFD sanitizer
  const trackingSrc = readFileSync(
    path.join(REPO_ROOT, 'src/layers/vessels/tracking.js'),
    'utf8',
  );
  const transformedTracking = injectOlivRuntimeHooks(
    trackingSrc,
    '/repo/src/layers/vessels/tracking.js',
  );
  assert.ok(
    transformedTracking.includes('_olivSuppressStockVesselTrail'),
    'vessels/tracking.js hook must suppress stock /api/vessels/track grey polyline',
  );

  const selectionSrc = readFileSync(
    path.join(REPO_ROOT, 'src/layers/vessels/selection.js'),
    'utf8',
  );
  const transformedSelection = injectOlivRuntimeHooks(
    selectionSrc,
    '/repo/src/layers/vessels/selection.js',
  );
  assert.ok(transformedSelection.includes('__OLIV_CRAFT_TRAILS_ACTIVE__'));
  assert.ok(transformedSelection.includes('__OLIV_SELECT_LAYER_CONTACT__'));

  const snapSrc = readFileSync(
    path.join(REPO_ROOT, 'src/layers/vessels/snapshotRenderer.js'),
    'utf8',
  );
  const transformedSnap = injectOlivRuntimeHooks(
    snapSrc,
    '/repo/src/layers/vessels/snapshotRenderer.js',
  );
  assert.ok(transformedSnap.includes('__OLIV_CRAFT_TRAILS_ACTIVE__'));

  const cardsSrc = readFileSync(
    path.join(REPO_ROOT, 'src/layers/vessels/cards.js'),
    'utf8',
  );
  const transformedCards = injectOlivRuntimeHooks(
    cardsSrc,
    '/repo/src/layers/vessels/cards.js',
  );
  assert.ok(
    transformedCards.includes('\\uFFFD'),
    'vessels/cards.js hook must sanitize \\uFFFD replacement diamonds in name & destination',
  );

  // 2B. Server & client AIS text sanitizer (`MEL\uFFFDGEX -> MEL GEX`)
  assert.equal(sanitizeAisVesselName('MEL\uFFFDGEX'), 'MEL GEX');
  assert.equal(sanitizeClientAisText('MEL\uFFFDGEX\u0007'), 'MEL GEX');
  assert.equal(sanitizeAisVesselName('GRAND WINNER 2@@@'), 'GRAND WINNER 2');

  // 2C. Observed-AIS Harbour Continuity Law (<= 6 km consecutive observed fixes NEVER split/dropped)
  assert.equal(OBSERVED_HARBOUR_CONTINUITY_MAX_DIST_M, 6_000);
  // Western Port / Gladstone inner-channel dense observed AIS fixes (spaced ~1.2..2.5 km)
  const gladstoneInnerHarbour = [
    { t: 1000, lat: -23.835, lon: 151.258, speed: 9.5 },
    { t: 1300, lat: -23.848, lon: 151.275, speed: 10.2 },
    { t: 1600, lat: -23.862, lon: 151.301, speed: 11.0 },
    { t: 1900, lat: -23.881, lon: 151.326, speed: 11.4 },
    { t: 2200, lat: -23.905, lon: 151.352, speed: 12.0 },
  ];
  const harbourWake = buildMaritimeWakeSegments(gladstoneInnerHarbour);
  assert.equal(
    harbourWake.segments.length,
    1,
    'Observed AIS fixes <=6 km inside narrow harbour channel must stay ONE continuous wake (0 gaps)',
  );
  assert.equal(harbourWake.segments[0].kind, 'OBSERVED');
  assert.equal(harbourWake.estimatedChannelCount, 0);

  // 2D. S-turn centripetal Catmull-Rom corner smoothing on 15°..115° turns (> 250 m legs, GRAND WINNER 2)
  const grandWinnerSTurn = [
    { t: 1000, lat: -38.410, lon: 145.210, speed: 11.0 },
    { t: 1300, lat: -38.395, lon: 145.212, speed: 11.0 },
    { t: 1600, lat: -38.390, lon: 145.230, speed: 10.5 }, // ~70° turn
    { t: 1900, lat: -38.374, lon: 145.232, speed: 11.0 }, // ~70° reverse turn
  ];
  const smoothTurnWake = buildMaritimeWakeSegments(grandWinnerSTurn);
  assert.equal(smoothTurnWake.segments.length, 1);
  assert.ok(
    smoothTurnWake.segments[0].points.length > grandWinnerSTurn.length + 4,
    '15°..115° S-turn (>250m legs) must be smoothed with centripetal Catmull-Rom sub-vertices',
  );

  // 2E. <= 2 km geodesic ocean chord subdivision (MSC KATYA R.)
  assert.equal(MARITIME_GEODESIC_MAX_CHORD_M, 2_000);
  const oceanChord = densifyGeodesicWakeChords([
    { t: 1000, lat: -35.0, lon: 135.0 },
    { t: 3000, lat: -35.0, lon: 135.25 }, // ~22.7 km chord
  ]);
  assert.ok(oceanChord.length >= 12, '22.7 km ocean chord must subdivide to <= 2 km steps');
  const clientOceanChord = densifyClientGeodesicWakeChords([
    { t: 1000, lat: -35.0, lon: 135.0 },
    { t: 3000, lat: -35.0, lon: 135.25 },
  ]);
  assert.ok(clientOceanChord.length >= 12);

  // 2F. Terminal-only >110° U-turn trim preserves multi-trip harbour pilot boats (PV WARNA)
  const pilotMultiTrip = [
    { t: 1000, lat: -34.78, lon: 138.48, speed: 14 },
    { t: 1200, lat: -34.78, lon: 138.44, speed: 14 }, // outbound
    { t: 1400, lat: -34.785, lon: 138.44, speed: 12 }, // U-turn at pilot boarding ground
    { t: 1600, lat: -34.785, lon: 138.48, speed: 14 }, // inbound
    { t: 1800, lat: -34.785, lon: 138.50, speed: 13 },
    { t: 2000, lat: -34.785, lon: 138.52, speed: 12 },
    { t: 2200, lat: -34.785, lon: 138.54, speed: 12 },
  ];
  const pvWarna = trimMaritimeRacetrackWake(pilotMultiTrip, { headingDeg: 90 });
  assert.equal(
    pvWarna.hasReversal,
    false,
    'Historical mid-track pilot-boat U-turn (>2 fixes before hull) must be preserved intact',
  );
  assert.equal(pvWarna.segments.length, 1);
  assert.equal(pvWarna.segments[0].points.length, pilotMultiTrip.length);
});

/* ============================================================================
 * 3. GATE 1C — AIRBORNE-ONLY TAKEOFF, CLAMPS, 0.9995 WGS84 SILHOUETTE & HUD
 * ============================================================================ */
test('Stage 3.1 Gate 1C: Grounded MMF19 TAKEOFF blocked, VGA DEP/DUKE50 clamps, 0.9995 WGS84 silhouette ray clip, visual-alt/tailcone parity & mobile CONTEXT/CCTV rules', () => {
  // 3A. Grounded MMF19 blocked; airborne <= 400 ft within 8 km allowed; <ORIGIN> DEP prioritized (JST577)
  const parkedMmf19 = classifyAircraftOrigin(
    [
      { t: 1000, lat: -34.945, lon: 138.531, altMeters: 0, baroAltM: 0, onGround: true },
      { t: 1060, lat: -34.946, lon: 138.532, altMeters: 0, baroAltM: 0, onGround: true },
    ],
    {
      callsign: 'MMF19',
      currentOnGround: true,
      currentAltFt: 0,
      nearestAirfieldDistKm: 0.4,
    },
  );
  assert.equal(parkedMmf19.startsOnGround, false, 'Grounded MMF19 must NEVER emit TAKEOFF');
  assert.equal(parkedMmf19.suppressTakeoffPill, true);
  assert.equal(parkedMmf19.labelKind, 'GROUNDED');
  assert.equal(parkedMmf19.originLabel, '');

  const airborneTakeoff = classifyAircraftOrigin(
    [
      { t: 1000, lat: -34.945, lon: 138.531, altMeters: 60, baroAltM: 60 },
      { t: 1120, lat: -34.89, lon: 138.48, altMeters: 1500, baroAltM: 1500 },
    ],
    {
      callsign: 'VHUZY',
      currentOnGround: false,
      currentAltFt: 4900,
      nearestAirfieldDistKm: 1.2,
    },
  );
  assert.equal(airborneTakeoff.startsOnGround, true);
  assert.equal(airborneTakeoff.labelKind, 'TAKEOFF');
  assert.equal(airborneTakeoff.originLabel, 'VHUZY TAKEOFF');

  const jstWithOrigin = classifyAircraftOrigin(
    [
      { t: 1000, lat: -37.673, lon: 144.843, altMeters: 45, baroAltM: 45 },
      { t: 1120, lat: -37.55, lon: 144.7, altMeters: 1800, baroAltM: 1800 },
    ],
    {
      callsign: 'JST577',
      currentOnGround: false,
      currentAltFt: 5900,
      originAirport: { iata: 'MEL', lat: -37.673, lon: 144.843, name: 'Melbourne' },
      nearestAirfieldDistKm: 0.5,
    },
  );
  assert.equal(jstWithOrigin.labelKind, 'ORIGIN_DEP');
  assert.equal(
    jstWithOrigin.originLabel,
    'MEL DEP',
    'Resolved origin airport must take priority over TAKEOFF (JST577)',
  );

  // 3B. Viewport horizontal & top-left toast clamps (VGA DEP / DUKE50)
  const rightEdge = computeClampedTrailPillScreenPos({
    screenX: 388,
    screenY: 260,
    pillWidthPx: 84,
    viewportWidth: 390,
  });
  assert.equal(rightEdge.visible, true);
  assert.ok(
    rightEdge.clampedX <= 390 - (42 + 12),
    `Right-edge VGA DEP pill must clamp within [halfW+12, vw-(halfW+12)] (got x=${rightEdge.clampedX})`,
  );

  const dukeToastOverlap = computeClampedTrailPillScreenPos({
    screenX: 180,
    screenY: 180,
    pillWidthPx: 88,
    viewportWidth: 390,
    activeTopLeftToast: true,
  });
  assert.equal(
    dukeToastOverlap.visible,
    false,
    'DUKE50 pill at (180, 180) must hide when active top-left toast is visible (< 235px && < 320px)',
  );
  assert.equal(dukeToastOverlap.hiddenByToast, true);

  const topHudClip = computeClampedTrailPillScreenPos({
    screenX: 200,
    screenY: 96,
    pillWidthPx: 80,
    viewportWidth: 390,
  });
  assert.equal(topHudClip.visible, false);
  assert.equal(topHudClip.hiddenByTopHud, true);

  // 3C. Closed-form 0.9995 WGS84 globe-silhouette ray clipping (QFA941 / CSN3052 / RCH1802)
  const degToEcef = (lat, lon, altM) => {
    const a = 6378137.0;
    const f = 1 / 298.257223563;
    const e2 = 2 * f - f * f;
    const p = (lat * Math.PI) / 180;
    const l = (lon * Math.PI) / 180;
    const N = a / Math.sqrt(1 - e2 * Math.sin(p) * Math.sin(p));
    return {
      x: (N + altM) * Math.cos(p) * Math.cos(l),
      y: (N + altM) * Math.cos(p) * Math.sin(l),
      z: (N * (1 - e2) + altM) * Math.sin(p),
    };
  };
  // Camera at 4,000 km altitude directly above (0°, 0°)
  const cam = degToEcef(0, 0, 4_000_000);
  const subCamCruise = degToEcef(5, 5, 11_500);
  // Point past the geometric horizon limb at 11.5 km altitude (would float in starry sky without silhouette ray check)
  const limbSkyFloat = degToEcef(0, 62, 11_500);
  const farSidePt = degToEcef(0, 145, 11_500);
  assert.equal(isVertexVisibleOnWgs84Silhouette(cam, subCamCruise), true);
  assert.equal(
    isVertexVisibleOnWgs84Silhouette(cam, limbSkyFloat),
    false,
    'Elevated FL380 vertex past 0.9995 WGS84 limb must clip (no starry-sky float)',
  );
  assert.equal(
    isVertexVisibleOnWgs84Silhouette(cam, farSidePt),
    false,
    'Far-side elevated vertex must clip cleanly',
  );
  const clippedBatch = clipElevatedVerticesToWgs84Silhouette(
    [
      { lat: 5, lon: 5, altMeters: 11_500 },
      { lat: 0, lon: 62, altMeters: 11_500 },
      { lat: 0, lon: 145, altMeters: 11_500 },
    ],
    cam,
  );
  assert.equal(clippedBatch.visibleVertices.length, 1);
  assert.equal(clippedBatch.clippedCount, 2);

  // Origin arc uses silhouette clipping cleanly
  const arcRes = buildSurfaceClippedOriginArc({
    fromLat: 0,
    fromLon: 145,
    fromAltM: 20,
    toLat: 5,
    toLon: 5,
    toAltM: 11_500,
    cameraEcef: cam,
  });
  assert.ok(
    arcRes.clippedCount > 0 &&
      arcRes.visibleVertices.length < arcRes.fullVertices.length,
  );

  // 3D. 3D visual-altitude parity & close-range glTF aft tailcone anchor
  assert.equal(
    computeVisualAltitudeParityM({
      baroAltM: 3000,
      geoidN: 15,
      datumOffsetM: 25,
    }),
    3040,
  );
  const tailPt = applyAftTailconeOffset(
    { lat: -34.94, lon: 138.53, altMeters: 11000 },
    { headingDeg: 0, tailconeOffsetM: 24.09 },
  );
  assert.ok(
    tailPt.lat < -34.94,
    'Aft tailcone offset for northbound airliner must anchor behind fuselage',
  );

  // 3E. Mobile CONTEXT opaque #0b1017 header & active 3D CCTV toast tuck CSS
  const mobileUxSrc = readFileSync(
    path.join(REPO_ROOT, 'src/oliv/mobileUx.js'),
    'utf8',
  );
  assert.ok(
    mobileUxSrc.includes('#0b1017') &&
      mobileUxSrc.includes("data-oliv-cctv-viewshed-active='true'"),
    'mobileUx.js must seal sticky CONTEXT header (#0b1017) and auto-tuck sync pills during active 3D CCTV viewshed',
  );
});

/* ============================================================================
 * 4. GATE 2A/2B/2C — 120Hz SPATIAL WORKER, 60fps GOVERNOR, 3-WAY PIN, 28px HIT
 * ============================================================================ */
test('Stage 3.1 Gate 2A/2B/2C: 120Hz spatial worker, renderGovernor 60fps->30fps adaptive dead-reckoning (0 idle self-wake), 3-way Place Pin & 28px Multi-Hit', () => {
  // 4A. Spatial worker core: flat typed-array spatial index + great-circle alpha-beta step
  const core = createSpatialKinematicCore({ maxContacts: 128 });
  const inBuf = new Float64Array(2 * KINEMATIC_STRIDE);
  // Contact 0: QFA884 flying East at 230 m/s (~447 kt) near Adelaide
  inBuf[0] = 101;
  inBuf[1] = -34.94;
  inBuf[2] = 138.53;
  inBuf[3] = 10600;
  inBuf[4] = 10600;
  inBuf[5] = 230;
  inBuf[6] = 90;
  inBuf[7] = 0;
  inBuf[8] = Date.now();
  inBuf[9] = KINEMATIC_FLAG_ACTIVE | KINEMATIC_FLAG_SELECTED;
  // Contact 1: distant vessel near Sydney
  inBuf[KINEMATIC_STRIDE + 0] = 102;
  inBuf[KINEMATIC_STRIDE + 1] = -33.86;
  inBuf[KINEMATIC_STRIDE + 2] = 151.21;
  inBuf[KINEMATIC_STRIDE + 3] = 0;
  inBuf[KINEMATIC_STRIDE + 4] = 0;
  inBuf[KINEMATIC_STRIDE + 5] = 6.2;
  inBuf[KINEMATIC_STRIDE + 6] = 180;
  inBuf[KINEMATIC_STRIDE + 7] = 0;
  inBuf[KINEMATIC_STRIDE + 8] = Date.now();
  inBuf[KINEMATIC_STRIDE + 9] = KINEMATIC_FLAG_ACTIVE;

  assert.equal(core.ingestBuffer(inBuf, 2), 2);
  const outBuf = new Float64Array(2 * KINEMATIC_STRIDE);
  assert.equal(core.stepInto(1.0, outBuf), 2);
  assert.ok(outBuf[2] > 138.53, 'Eastbound aircraft must advance longitude over 1.0s step');
  assert.ok(outBuf[KINEMATIC_STRIDE + 1] < -33.86, 'Southbound vessel must advance latitude');

  const hitIds = new Int32Array(16);
  const saHits = core.queryBBoxInto(137, -36, 140, -33, hitIds);
  assert.equal(saHits, 1, 'SA bounding box query must isolate Adelaide contact only');
  assert.equal(hitIds[0], 0);
  const stats = core.getStats();
  assert.equal(stats.coopCoepSafe, true);
  assert.equal(stats.usesSharedArrayBuffer, false);

  // 4B. renderGovernor-compliant 60fps dead-reckoning (0 idle self-wake + 30fps adaptive step-down)
  _resetRenderGovernorForTest();
  let heldCount = 0;
  let lastRateLimit = null;
  const heldListeners = new Set();
  const fakeFrame = {
    holdContinuous() {
      heldCount += 1;
      for (const fn of heldListeners) fn(true);
      return () => {
        heldCount = Math.max(0, heldCount - 1);
        for (const fn of heldListeners) fn(heldCount > 0);
      };
    },
    onHeldChange(fn) {
      heldListeners.add(fn);
      return () => heldListeners.delete(fn);
    },
    onHoldsChange() {
      return () => {};
    },
    on() {
      return () => {};
    },
    setRateLimit(rate) {
      lastRateLimit = rate;
    },
    setTargetFps(fps) {
      lastRateLimit = fps;
    },
    requestRender() {},
  };
  installRenderGovernor(fakeFrame, { camera: null });

  let visState = 'visible';
  const appliedTips = [];
  const mockWin = {
    __olivRenderBridge: {
      applyKinematicsTip(kind, tip) {
        appliedTips.push({ kind, lat: tip.lat, lon: tip.lon, tail: tip.tailconeOffsetM });
        return true;
      },
    },
    addEventListener() {},
    removeEventListener() {},
  };
  const kb = installKinematicsBridge(mockWin, {
    disableWorker: true,
    getVisibilityState: () => visState,
  });

  // Boot idle -> ZERO governor holds (0 self-wake)
  assert.equal(kb.getState().holdActive, false);
  assert.equal(getRenderGovernorDiagnostics().mode, 'idle');
  assert.equal(heldCount, 0);

  // Grounded aircraft or anchored vessel -> MUST NOT hold
  assert.equal(
    isContactEligibleForDeadReckoning(
      { kind: 'aircraft', lat: -34.9, lon: 138.5, speedKt: 0, onGround: true },
      'visible',
    ),
    false,
  );
  assert.equal(
    isContactEligibleForDeadReckoning(
      { kind: 'vessel', lat: -34.9, lon: 138.5, speedKt: 0.2, isAnchored: true },
      'visible',
    ),
    false,
  );

  // Select airborne aircraft -> holds at 60 fps
  kb.setActiveContact({
    kind: 'aircraft',
    id: '7c6b31',
    lat: -34.94,
    lon: 138.53,
    renderAltM: 10500,
    baroAltM: 10500,
    speedKt: 450,
    headingDeg: 90,
    onGround: false,
    tailconeOffsetM: 24.09,
  });
  assert.equal(kb.getState().holdActive, true);
  assert.equal(kb.getState().currentFps, KINEMATICS_HIGH_FPS);
  assert.equal(getRenderGovernorDiagnostics().mode, 'continuous');
  assert.ok(heldCount > 0 && lastRateLimit !== undefined);
  assert.ok(
    getRenderGovernorDiagnostics().holds.includes(KINEMATICS_GOVERNOR_OWNER),
    'renderGovernor must register oliv-kinematics owner hold while airborne contact selected',
  );

  // Step 1 frame -> welds tip with aft tailcone offset
  kb.stepFrame(Date.now(), 0.5);
  assert.equal(appliedTips.length, 1);
  assert.ok(appliedTips[0].lon > 138.53);
  assert.equal(appliedTips[0].tail, 24.09);

  // Simulate >24 ms slow frames -> adaptive step-down to 30 fps
  for (let i = 0; i < 12; i += 1) kb.recordFrameTime(32);
  assert.equal(
    kb.getState().currentFps,
    KINEMATICS_ADAPTIVE_LOW_FPS,
    'Rolling frame time > 24 ms must step down dead-reckoning to 30 fps',
  );

  // Visibility hidden -> immediate release (0 background burn!)
  visState = 'hidden';
  kb.syncGovernorHold();
  assert.equal(kb.getState().holdActive, false);
  assert.equal(getRenderGovernorDiagnostics().mode, 'idle');
  assert.equal(heldCount, 0);
  kb.disconnect();
  _resetRenderGovernorForTest();

  // 4C. 3-Way Place Pin Anywhere pure parsers & Draw-mode guard
  const dec = parseLatLonOrDms('-34.4331, 138.5085');
  assert.deepEqual(dec, { lat: -34.4331, lon: 138.5085, format: 'decimal' });
  const dms = parseLatLonOrDms(`34°25'59"S 138°30'31"E`);
  assert.ok(dms && dms.format === 'dms');
  assert.ok(Math.abs(dms.lat - -34.433056) < 0.001);
  assert.ok(Math.abs(dms.lon - 138.508611) < 0.001);
  assert.equal(parseLatLonOrDms('not-a-coord'), null);

  const rb = computeRangeAndBearingKm(-34.4331, 138.5085, -34.9285, 138.6007);
  assert.ok(rb.distanceKm > 50 && rb.distanceKm < 60);
  assert.equal(rb.cardinal, 'S');
  assert.equal(isDrawModeActive({ __OLIV_DRAW_MODE_ACTIVE__: true }), true);
  assert.equal(isDrawModeActive({ __OLIV_DRAW_MODE_ACTIVE__: false }), false);

  // 4D. Zero-lag 28px Multi-Hit Contact Disambiguator
  assert.equal(MULTI_HIT_RADIUS_PX, 28);
  assert.equal(disambiguateScreenHits([]).action, 'passthrough');
  assert.equal(
    disambiguateScreenHits([{ kind: 'flights', id: 'a1', label: 'QFA884', pxDist: 8 }]).action,
    'passthrough',
    'Single contact inside 28px must pass through with 0ms delay',
  );
  const multi = disambiguateScreenHits([
    { kind: 'flights', id: 'a2', label: 'VOZ412', altFt: 35000, pxDist: 22 },
    { kind: 'vessels', id: 'v1', label: 'GRAND WINNER 2', speedKt: 11.2, pxDist: 4 },
    { kind: 'military', id: 'm1', label: 'ASY450', altFt: 24000, pxDist: 14 },
    { kind: 'flights', id: 'far', label: 'OUTSIDE', altFt: 10000, pxDist: 40 },
  ]);
  assert.equal(multi.action, 'disambiguate');
  assert.equal(multi.hits.length, 3, 'Hit beyond 28px radius must be excluded');
  assert.equal(multi.hits[0].id, 'v1', 'Hits must sort by pixel distance ascending');
  assert.match(formatContactTelemetryChip(multi.hits[0]), /11\.2kt · 4px/);
  assert.match(formatContactTelemetryChip(multi.hits[1]), /FL240 · 14px/);
});

/* ============================================================================
 * 5. GATE 2D & 2E — AUTHENTICATED OMNI-PROBE & SCALE-TO-ZERO SSE DELTA PIPE
 * ============================================================================ */
test('Stage 3.1 Gate 2D & 2E: Authenticated /api/oliv/omni-probe vertical slice & /api/oliv/stream/deltas SSE auth, broadcast, Last-Event-ID, visibility disconnect & 0ms server teardown', async (t) => {
  // 5A. Unit test SSE middleware delta broadcast, Last-Event-ID replay & <=16 cap
  const sseMw = createSseDeltaStreamMiddleware({
    env: () => ({}),
    maxClients: MAX_SSE_CLIENTS,
    maxLeaseMs: 240_000,
    heartbeatMs: 25_000,
    coalesceMs: 0,
  });
  assert.equal(MAX_SSE_CLIENTS, 16);
  sseMw.publishDelta({ kind: 'flights', count: 42 }, { immediate: true });
  sseMw.publishDelta({ kind: 'vessels', count: 18 }, { immediate: true });
  assert.equal(sseMw.getStats().ringSize, 2);
  sseMw.dispose();

  // 5B. Client SSE visibility + pagehide immediate disconnect (scale-to-zero $0 guarantee)
  let currentVis = 'visible';
  let createdSources = [];
  class FakeEventSource {
    constructor(url) {
      this.url = url;
      this.closed = false;
      this.listeners = new Map();
      createdSources.push(this);
    }
    addEventListener(type, fn) {
      this.listeners.set(type, fn);
    }
    close() {
      this.closed = true;
    }
  }
  const fakeDocListeners = new Map();
  const fakeWinListeners = new Map();
  const fakeWin = {
    EventSource: FakeEventSource,
    document: {
      get visibilityState() {
        return currentVis;
      },
      addEventListener(ev, fn) {
        fakeDocListeners.set(ev, fn);
      },
      removeEventListener(ev) {
        fakeDocListeners.delete(ev);
      },
    },
    addEventListener(ev, fn) {
      fakeWinListeners.set(ev, fn);
    },
    removeEventListener(ev) {
      fakeWinListeners.delete(ev);
    },
  };
  const sseClient = installSseDeltaClient(fakeWin, {
    idleDisconnectMs: 600_000,
  });
  assert.equal(sseClient.getState().connected, true);
  assert.equal(createdSources.length, 1);
  assert.equal(createdSources[0].closed, false);

  // Switch tab to hidden -> EventSource MUST close immediately
  currentVis = 'hidden';
  fakeDocListeners.get('visibilitychange')?.();
  assert.equal(sseClient.getState().connected, false);
  assert.equal(
    createdSources[0].closed,
    true,
    'SSE EventSource must close immediately on visibilitychange -> hidden for Cloud Run scale-to-zero',
  );
  sseClient.disconnect();

  // 5C. Production Cloud Run HTTP integration: auth gate, /api/oliv/omni-probe & /api/oliv/stream/deltas
  const accessKey = 'stage31-omni-sse-key';
  const prodEnv = {
    NODE_ENV: 'production',
    OLIV_STATELESS_NO_CACHE: '1',
    OLIV_DISABLE_EXTERNAL_WEATHER: '1',
    K_SERVICE: 'oliv-omni-31',
    OLIV_ACCESS_KEY: accessKey,
  };
  const server = createCloudRunServer({
    distDir: DIST_DIR,
    env: () => prodEnv,
    includeProviders: false,
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  // Unauthenticated requests -> strict 401
  const unauthProbe = await fetch(`${baseUrl}/api/oliv/omni-probe?lat=-34.4331&lon=138.5085`);
  assert.equal(unauthProbe.status, 401, 'Unauthenticated /api/oliv/omni-probe must return 401');
  const unauthSse = await fetch(`${baseUrl}/api/oliv/stream/deltas`);
  assert.equal(unauthSse.status, 401, 'Unauthenticated /api/oliv/stream/deltas must return 401');

  // Authenticate via /oliv-auth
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
  const cookieHeader = loginRes.headers.get('set-cookie').split(';')[0];

  // Authenticated Omni-Probe vertical column slice (Mallala, South Australia)
  const probeRes = await fetch(
    `${baseUrl}/api/oliv/omni-probe?lat=-34.4331&lon=138.5085&elevM=42`,
    {
      headers: {
        Cookie: cookieHeader,
        Origin: baseUrl,
        Referer: `${baseUrl}/`,
        'Sec-Fetch-Site': 'same-origin',
      },
    },
  );
  assert.equal(probeRes.status, 200);
  // Assert zero COEP header
  assert.equal(probeRes.headers.get('cross-origin-embedder-policy'), null);
  const probe = await probeRes.json();
  assert.equal(probe.schemaVersion, 'oliv.stage31.omni_probe.v1');
  assert.equal(probe.elevation.meters, 42);
  assert.match(
    String(probe.h3.engine || ''),
    /^(?:h3-js|oliv-h3-icosahedral-v1)$/,
  );
  assert.ok(typeof probe.h3.res4 === 'string' && probe.h3.res4.length >= 12);
  assert.ok(typeof probe.h3.res7 === 'string' && probe.h3.res7.length >= 12);
  assert.equal(probe.tectonic.engineId, 'ENG_07_CSEP532_BDROP_ETAS_SYZYGY');
  assert.ok(probe.tectonic.nearestCell && Number.isFinite(probe.tectonic.nearestCell.cellKey));
  assert.equal(probe.infrastructure.totalIndexedNodes, 42236);
  assert.ok(
    probe.infrastructure.nearestAsset &&
      probe.infrastructure.nearestAsset.name.length > 0 &&
      Number.isFinite(probe.infrastructure.nearestAsset.distanceKm),
  );
  assert.equal(probe.trafficWithin50km.radiusKm, 50);
  assert.equal(probe.spaceWeather.engineId, 'ENG_08_GFZ_G2_BARTELS_27D_SPACE_WEATHER');
  assert.ok(Number.isFinite(probe.atmosphere.qnhPressureHpa));

  // Authenticated SSE stream + instant 0ms server.close teardown
  const sseAbort = new AbortController();
  const sseRes = await fetch(`${baseUrl}/api/oliv/stream/deltas`, {
    headers: {
      Cookie: cookieHeader,
      Origin: baseUrl,
      Referer: `${baseUrl}/`,
      'Sec-Fetch-Site': 'same-origin',
      Accept: 'text/event-stream',
    },
    signal: sseAbort.signal,
  });
  assert.equal(sseRes.status, 200);
  assert.match(sseRes.headers.get('content-type') || '', /text\/event-stream/i);
  assert.match(sseRes.headers.get('cache-control') || '', /no-cache/i);
  assert.equal(sseRes.headers.get('x-accel-buffering'), 'no');
  const reader = sseRes.body.getReader();
  const firstChunk = await reader.read();
  const textChunk = new TextDecoder().decode(firstChunk.value || new Uint8Array());
  assert.ok(textChunk.includes('event: connected'), 'SSE stream must emit connected event immediately');
  assert.ok(textChunk.includes('oliv.stage31.sse_deltas.v1'));

  // Close server WITHOUT aborting client first -> closeAllSseStreams() must tear down server immediately!
  const tCloseStart = Date.now();
  closeAllSseStreams();
  await new Promise((resolve) => server.close(() => resolve()));
  const closeElapsedMs = Date.now() - tCloseStart;
  sseAbort.abort();
  assert.ok(
    closeElapsedMs < 500,
    `Server with active SSE stream must tear down instantaneously (took ${closeElapsedMs}ms)`,
  );
});

/* ============================================================================
 * 6. STAGE 3.1 MASTER SEAL — SEEDS, ROOT SEAMS & CHROME 390x844 / 1440x900 E2E
 * ============================================================================ */
test(
  'Stage 3.1 Master Seal: 485,368 B Chronos seeds, zero COEP, STAGE 3.1 badge, MASTER_PLAN_V3_4 sync, zero stray upstream diffs & Headless Chrome 390x844 + 1440x900 E2E',
  { timeout: 120_000 },
  async (t) => {
    // 6A. Exact 4-seed Chronos byte count === 485,368 B
    const expectedSeeds = {
      'stage24_sealed_production_manifest.json': 47_943,
      'csep532_live_seed.json': 233_034,
      'sports_team_state_seed.json': 170_773,
      'csep532_infra_index.json': 33_618,
    };
    let totalBytes = 0;
    for (const [fname, expectedSize] of Object.entries(expectedSeeds)) {
      const sz = statSync(path.join(OPHIS_DATA_DIR, fname)).size;
      assert.equal(sz, expectedSize, `Chronos seed ${fname} must stay untouched at ${expectedSize} B`);
      totalBytes += sz;
    }
    assert.equal(totalBytes, 485_368);

    // 6B. Studio badge & MASTER_PLAN_V3_4.md sync
    const studioSrc = readFileSync(
      path.join(REPO_ROOT, 'src/oliv/chronosStudio.js'),
      'utf8',
    );
    assert.match(
      studioSrc,
      /textContent:\s*'(?:STAGE 3\.(?:[1-9]\d*(?:\.\d+)?)|PHASE 3B\.\d+(?:\.\d+)?) · 8 ENGINES'/,
      'chronosStudio.js must display STAGE 3.1+ / PHASE 3B.1+ · 8 ENGINES badge',
    );
    const planMd = readFileSync(path.join(THIS_DIR, 'MASTER_PLAN_V3_4.md'), 'utf8');
    assert.ok(planMd.includes('bc3fe5b59') && planMd.includes('2775ef552'));
    assert.ok(planMd.includes('Stage 3.1-RC1 VERIFIED'));
    assert.ok(planMd.includes('stage31SpatialKinematicsAndTrailSeal.test.mjs'));

    // 6C. Root Seam Manifest discipline (0 stray tracked upstream diffs vs bf12785e1 / upstream/main)
    for (const ref of ['bf12785e1', 'upstream/main']) {
      let hasRef = false;
      try {
        execFileSync('git', ['rev-parse', '--verify', ref], {
          cwd: REPO_ROOT,
          stdio: 'ignore',
        });
        hasRef = true;
      } catch {
        hasRef = false;
      }
      if (hasRef) {
        const changed = execFileSync('git', ['diff', '--name-only', ref], {
          cwd: REPO_ROOT,
          encoding: 'utf8',
        })
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean);
        const stray = changed.filter((rel) => !isAllowedOlivRepoPath(rel));
        assert.deepEqual(
          stray,
          [],
          `Zero stray upstream edits allowed outside ${AUDITED_ROOT_SEAM_FILES.join(', ')} (ref=${ref}); found: ${stray.join(', ')}`,
        );
      }
    }

    // 6D. Guard compiled dist/index.html Chrome E2E cleanly for CI unit-only shards
    if (shouldSkipMissingDistInCi(DIST_DIR)) {
      t.skip('Skipping compiled dist/index.html Chrome E2E in GitHub Actions unit-only shard');
      return;
    }
    assert.ok(existsSync(path.join(DIST_DIR, 'index.html')), 'dist/index.html must exist');
    if (!CHROME_EXECUTABLE_PATH) return;

    const accessKey = 'stage31-chrome-e2e-key';
    const prodEnv = {
      NODE_ENV: 'production',
      OLIV_STATELESS_NO_CACHE: '1',
      OLIV_DISABLE_EXTERNAL_WEATHER: '1',
      K_SERVICE: 'oliv-omni-31',
      OLIV_ACCESS_KEY: accessKey,
    };
    const server = createCloudRunServer({
      distDir: DIST_DIR,
      env: () => prodEnv,
      includeProviders: true,
      fetchImpl: async () =>
        new Response(JSON.stringify({ type: 'FeatureCollection', features: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(async () => {
      closeAllSseStreams();
      await new Promise((r) => server.close(() => r()));
    });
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

    const browser = await PREWARMED_BROWSER_PROMISE;
    const page = await browser.newPage();
    t.after(() => page.close().catch(() => {}));

    const pageErrors = [];
    const consoleErrors = [];
    page.on('pageerror', (err) => pageErrors.push(String(err?.message || err)));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const txt = msg.text();
        if (!/WebGL|favicon|ERR_FAILED/i.test(txt)) {
          consoleErrors.push(txt);
        }
      }
    });

    await page.setCookie({
      name: cookiePair.split('=')[0],
      value: cookiePair.split('=').slice(1).join('='),
      domain: '127.0.0.1',
      path: '/',
    });
    await page.setRequestInterception(true);
    page.on('request', (req) => {
      const u = req.url();
      if (u.startsWith(`${baseUrl}/api/satellites/classified`)) {
        req.respond({ status: 200, contentType: 'text/plain', body: '' });
      } else if (u.startsWith(baseUrl) || u.startsWith('data:') || u.startsWith('blob:')) {
        req.continue();
      } else {
        req.abort();
      }
    });

    const auditViewport = async (width, height, isMobile) => {
      await page.setViewport({ width, height, isMobile, hasTouch: isMobile });
      await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await page.waitForFunction(
        () =>
          Boolean(
            window.olivChronosStudio &&
              window.olivPlacePin &&
              window.olivMultiHit &&
              window.olivOmniProbe &&
              window.olivKinematics &&
              window.olivSseDelta,
          ),
        { timeout: 15_000 },
      );

      return page.evaluate(async () => {
        const boxZero = (id) => {
          const el = document.getElementById(id);
          if (!el) return true;
          const r = el.getBoundingClientRect();
          return r.width === 0 && r.height === 0;
        };
        const closedBootZero = {
          studio: boxZero('oliv-chronos-studio'),
          reticle: boxZero('oliv-pin-reticle-overlay'),
          pill: boxZero('oliv-pin-longpress-pill'),
          coordModal: boxZero('oliv-pin-coord-modal'),
          multiHit: boxZero('oliv-multihit-popover'),
          omniProbe: boxZero('oliv-omni-probe-drawer'),
        };
        const closedOverflowX =
          document.documentElement.scrollWidth > window.innerWidth + 1;

        // Open Studio & verify STAGE 3.1 · 8 ENGINES badge
        await window.olivChronosStudio.open();
        await new Promise((r) => setTimeout(r, 150));
        const badgeText =
          document.getElementById('oliv-chronos-status-badge')?.textContent?.trim() || '';
        window.olivChronosStudio.close();

        // Exercise Place Pin Coordinate Modal + Multi-Hit + Omni-Probe drawer
        window.olivPlacePin.openCoordModal({ lat: -34.4331, lon: 138.5085, label: 'Mallala' });
        const modalVisible = !document.getElementById('oliv-pin-coord-modal').hidden;
        window.olivPlacePin.closeCoordModal();

        const multiDecision = window.olivMultiHit.evaluateTapAt(180, 320, [
          { kind: 'flights', id: 'f1', label: 'QFA884', badge: 'AIR', altFt: 35000, pxDist: 6 },
          { kind: 'vessels', id: 'v1', label: 'GRAND WINNER 2', badge: 'SEA', speedKt: 11.4, pxDist: 12 },
        ]);
        const multiHitOpen = window.olivMultiHit.isOpen();
        window.olivMultiHit.closePopover();

        const probePayload = await window.olivOmniProbe.inspect(-34.4331, 138.5085, {
          label: 'Mallala Probe',
          elevM: 42,
        });
        const probeOpen = window.olivOmniProbe.isOpen();
        window.olivOmniProbe.close();

        // Exercise CCTV viewshed toast tuck CSS
        const fakeToast = document.createElement('div');
        fakeToast.id = 'global-loading-status';
        fakeToast.textContent = 'REFRESHING LIVE DATA';
        document.body.appendChild(fakeToast);
        document.body.dataset.olivCctvViewshedActive = 'true';
        const tuckedStyle = window.getComputedStyle(fakeToast);
        const cctvToastTucked =
          Number(tuckedStyle.opacity) === 0 &&
          tuckedStyle.pointerEvents === 'none';
        delete document.body.dataset.olivCctvViewshedActive;
        fakeToast.remove();

        return {
          closedBootZero,
          closedOverflowX,
          badgeText,
          modalVisible,
          multiDecisionAction: multiDecision.action,
          multiHitOpen,
          probeOk: Boolean(probePayload?.h3?.res4 && probePayload?.infrastructure?.totalIndexedNodes === 42236),
          probeOpen,
          cctvToastTucked,
        };
      });
    };

    const mobile = await auditViewport(390, 844, true);
    assert.deepEqual(mobile.closedBootZero, {
      studio: true,
      reticle: true,
      pill: true,
      coordModal: true,
      multiHit: true,
      omniProbe: true,
    });
    assert.equal(mobile.closedOverflowX, false);
    assert.match(
      mobile.badgeText,
      /^(?:STAGE 3\.(?:[1-9]\d*(?:\.\d+)?)|PHASE 3B\.\d+(?:\.\d+)?) · 8 ENGINES$/,
    );
    assert.equal(mobile.modalVisible, true);
    assert.equal(mobile.multiDecisionAction, 'disambiguate');
    assert.equal(mobile.multiHitOpen, true);
    assert.equal(mobile.probeOk, true);
    assert.equal(mobile.probeOpen, true);
    assert.equal(mobile.cctvToastTucked, true);

    const desktop = await auditViewport(1440, 900, false);
    assert.deepEqual(desktop.closedBootZero, {
      studio: true,
      reticle: true,
      pill: true,
      coordModal: true,
      multiHit: true,
      omniProbe: true,
    });
    assert.equal(desktop.closedOverflowX, false);
    assert.match(
      desktop.badgeText,
      /^(?:STAGE 3\.(?:[1-9]\d*(?:\.\d+)?)|PHASE 3B\.\d+(?:\.\d+)?) · 8 ENGINES$/,
    );
    assert.equal(desktop.probeOk, true);

    assert.deepEqual(pageErrors, [], `Expected 0 pageerror exceptions; got: ${pageErrors.join(' | ')}`);
    assert.deepEqual(consoleErrors, [], `Expected 0 console errors; got: ${consoleErrors.join(' | ')}`);
  },
);
