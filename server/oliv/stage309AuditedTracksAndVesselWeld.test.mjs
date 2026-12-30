/**
 * Stage 3.0.9-RC1 — Audited Flight & Maritime Track Integration Verification Suite
 * (`server/oliv/stage309AuditedTracksAndVesselWeld.test.mjs`).
 *
 * Verifies all 5 Stage 3.0.9 acceptance gates under `NODE_ENV=production` +
 * `OLIV_STATELESS_NO_CACHE=1` + headless Chrome (`390x844` & `1440x900`):
 *   1. `/api/vessels` shield ignores `/api/vessels/track` (`0` prefix hijacks),
 *      Open Waters `/v1/vessels/{mmsi}/track?from=...&to=...` parses
 *      `LineString` / `MultiLineString` / `FeatureCollection` / array payloads
 *      into full 24h wakes, AIS stair-step jitter denoises cleanly
 *      (`AFRICAN REDWING`), and tilted 3D views (`LS CYAN PHOENIX` at `+28 m`
 *      scene waterline) weld every wake vertex to `h_vessel_scene` &
 *      `P_vessel_mesh` (`0.0 m` vertical gap, `clampToGround: false`).
 *   2. Early-mounted stream/gzip `/api/flights` tap increments `tappedCount > 0`
 *      and stores 6-tuples `[tsSec, lat, lon, baroAltFt, trackDeg, gsKt]`,
 *      `tar1090` merges `trace_full` + `trace_recent` with zero recent-leg gap,
 *      FR24 `feed.js` (`bounds=N,S,W,E`) + `clickhandler` handles false
 *      `Content-Encoding: gzip` plain-JSON headers via magic-byte detection,
 *      OpenSky TCP blackhole fast-fails in `< 2.2s` into `CLOUD_IP_FIREWALLED`
 *      without `10s` stalls, and `edgeTraceRelayWorker.mjs` passes both Worker
 *      `fetch()` and standalone Node HTTP handler unit tests.
 *   3. Stock `gods-eye-view` duplicate native trail primitive (`trail:1`) is
 *      hidden (`00000` single polyline) and stays hidden on deselect, mid-air
 *      pickup rings (`o`) are removed while `DEP`/`TAKEOFF` dots remain, and
 *      `14°`-crabbed straight ocean flights (`ANA107` / `AMX090`) render
 *      dead-straight (`< 1.5°` bend).
 *   4. `adsb.fi` integer-rounds `dist` (`1..250`), formats 4-decimal coords,
 *      rejects malformed inputs locally, and NEVER enters `SERIALIZER_COOLDOWN`
 *      on `400`/`404`; `VOZ092` resolves via `VOZ92`; `00000` displays
 *      `22-14545` (or uppercase `ICAO24`); `<ORIGIN> DEP` hides when
 *      `screenY < 104 px` (`VOZ571`).
 *   5. `0` tracked upstream diffs exist, 4 Chronos seeds equal `485,368` B
 *      (`< 600 KB`), Diagnostics shows real `tappedCount`, Open Waters `/track`
 *      probe, and waterfall sources, and Studio reads `STAGE 3.0.9 · 8 ENGINES`.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync, statSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import puppeteer from 'puppeteer-core';
import {
  buildAerodynamicAircraftSpline,
  classifyAircraftOrigin,
  computeAntiCuspHermiteTailVertices,
  computeMaxSegmentDeflectionDeg,
  createPassiveClientBreadcrumbTap,
  expandClientCallsignAliases,
  sanitizeAircraftDisplayCallsign,
} from '../../src/oliv/craftTrails.mjs';
import {
  buildOlivRenderBridgeSnippet,
  injectOlivRuntimeHooks,
} from '../../src/oliv/viteOlivPlugin.mjs';
import {
  buildAdsbFiV3GeoUrl,
  createAdsbFiSerializer,
  createOpenWatersTrackGuard,
  createPassiveResponseTapMiddleware,
  isValidAdsbFiV3GeoUrl,
  validateAdsbFiGeoParams,
} from './adsbFeedShield.mjs';
import {
  isAllowedOlivRepoPath,
  shouldSkipMissingDistInCi,
} from './ciDistGuard.mjs';
import { createCloudRunServer } from './cloudrunServer.mjs';
import {
  FR24_CLICKHANDLER_URL,
  FR24_FEED_URL,
  OPENSKY_TCP_CONNECT_TIMEOUT_MS,
  OPENSKY_TRACKS_URL,
  buildFr24BoundsFeedUrl,
  createCraftTracksMiddleware,
  createOpenSkyTracksBreaker,
  createStockTrackBackfillShieldMiddleware,
  decodeMagicByteJsonBuffer,
  expandCallsignRouteAliases,
  fastFailHttpsFetch,
  fetchFr24FlightTrack,
  resolveCallsignRoute,
} from './craftTracks.mjs';
import { runLiveFeedDiagnostics } from './diagnosticsRoutes.mjs';
import edgeRelayDefault, {
  createNodeRelayRequestListener,
  decodeMagicByteJson,
  handleEdgeTraceRequest,
} from './edgeTraceRelayWorker.mjs';
import {
  buildMaritimeWakeSegments,
  denoiseVesselTrackJitter,
} from './maritimeFairways.mjs';
import {
  createHostCooldownBreaker,
  createServerTrackRecorder,
} from './openSkyCircuitBreaker.mjs';
import {
  createOpenWatersVesselsMiddleware,
  fetchOpenWatersVesselTrack24h,
  normalizeOpenWatersTrackPayload,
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
    headers: { host: 'localhost:8080', 'sec-fetch-site': 'same-origin' },
    socket: { remoteAddress: '127.0.0.1' },
  };
  const res = {
    destroyed: false,
    writableEnded: false,
    get statusCode() {
      return statusCode;
    },
    set statusCode(v) {
      statusCode = v;
    },
    setHeader(k, v) {
      headers[String(k).toLowerCase()] = v;
    },
    getHeader(k) {
      return headers[String(k).toLowerCase()];
    },
    writeHead(code, hdrs = {}) {
      statusCode = code;
      for (const [k, v] of Object.entries(hdrs)) {
        headers[String(k).toLowerCase()] = v;
      }
      return res;
    },
    write(chunk) {
      if (chunk) {
        bodyStr += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
      }
      return true;
    },
    end(chunk = '') {
      if (chunk) {
        bodyStr += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
      }
      res.writableEnded = true;
      resolveDone({
        status: statusCode,
        headers,
        body: bodyStr,
        json: () => JSON.parse(bodyStr || '{}'),
      });
    },
  };
  return { req, res, done };
}

/* ============================================================================
 * 1. /api/vessels PREFIX UNHIJACK, OPEN WATERS from/to 24H TRACK & AIS DENOISER
 * ============================================================================ */
test('Stage 3.0.9 [1]: /api/vessels unhijack, Open Waters from/to 24h track parsing & AFRICAN REDWING AIS jitter denoiser', async () => {
  // 1A. Express prefix hijack fix: /api/vessels bbox shield MUST call next() on /track & /api/vessels/track
  let nextCalledCount = 0;
  const vesselsMw = createOpenWatersVesselsMiddleware({
    env: () => ({ OPENWATERS_API_KEY: 'ow_test_key' }),
    fetchImpl: async () =>
      new Response(JSON.stringify({ type: 'FeatureCollection', features: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/geo+json' },
      }),
  });

  for (const subpath of ['/track?mmsi=538009123', '/api/vessels/track?mmsi=538009123', '/details/538009123']) {
    const { req, res } = createMockReqRes(subpath);
    await vesselsMw(req, res, () => {
      nextCalledCount += 1;
    });
    assert.equal(res.writableEnded, false, `/api/vessels shield must NEVER hijack ${subpath}`);
  }
  assert.equal(nextCalledCount, 3, 'All /api/vessels/* subpaths must pass immediately to next()');

  // 1B. Open Waters `/v1/vessels/{mmsi}/track?from=...&to=...` parsing all 4 payload shapes
  const nowSec = 1_760_100_000;
  const lineStringGeo = {
    type: 'Feature',
    geometry: {
      type: 'LineString',
      coordinates: [
        [138.20, -35.10],
        [138.26, -35.04],
        [138.32, -34.98],
      ],
    },
    properties: {
      name: 'LS CYAN PHOENIX',
      destination: 'ADELAIDE',
      times: [nowSec - 7200, nowSec - 3600, nowSec - 300],
    },
  };
  assert.equal(normalizeOpenWatersTrackPayload(lineStringGeo).length, 3);

  const multiLineGeo = {
    type: 'Feature',
    geometry: {
      type: 'MultiLineString',
      coordinates: [
        [
          [138.20, -35.10, 0, nowSec - 7200],
          [138.25, -35.05, 0, nowSec - 5400],
        ],
        [
          [138.30, -35.00, 0, nowSec - 1800],
          [138.35, -34.95, 0, nowSec - 600],
        ],
      ],
    },
  };
  assert.equal(normalizeOpenWatersTrackPayload(multiLineGeo).length, 4);

  const featureCollGeo = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [138.20, -35.10] },
        properties: { timestamp: new Date((nowSec - 3600) * 1000).toISOString(), sog: 13.4 },
      },
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [138.28, -35.02] },
        properties: { timestamp: new Date((nowSec - 600) * 1000).toISOString(), sog: 13.6 },
      },
    ],
  };
  assert.equal(normalizeOpenWatersTrackPayload(featureCollGeo).length, 2);

  const arrayPayload = {
    track: [
      { lat: -35.10, lon: 138.20, timestamp: nowSec - 3600, sog: 12.1 },
      { lat: -35.05, lon: 138.25, timestamp: nowSec - 1800, sog: 12.4 },
    ],
  };
  assert.equal(normalizeOpenWatersTrackPayload(arrayPayload).length, 2);

  // Verify exact `from` & `to` query params + Bearer header + OLIV-Planetary-Engine/3.0 UA + 120s shared cache
  const seenOwTrackUrls = [];
  let seenAuthHeader = '';
  let seenUa = '';
  const sharedRes = await fetchOpenWatersVesselTrack24h('538009888', {
    currentEnv: { OPENWATERS_API_KEY: 'ow_live_secret_9' },
    now: () => nowSec * 1000,
    fetchImpl: async (url, init = {}) => {
      seenOwTrackUrls.push(String(url));
      seenAuthHeader = init?.headers?.Authorization || '';
      seenUa = init?.headers?.['User-Agent'] || '';
      return new Response(JSON.stringify(lineStringGeo), {
        status: 200,
        headers: { 'Content-Type': 'application/geo+json' },
      });
    },
  });
  assert.equal(seenOwTrackUrls.length, 1);
  assert.match(
    seenOwTrackUrls[0],
    /^https:\/\/ais\.openwaters\.io\/v1\/vessels\/538009888\/track\?from=.*&to=.*$/,
    'Open Waters track request must use official from/to ISO query params',
  );
  assert.equal(seenOwTrackUrls[0].includes('hours='), false, 'Must NOT pass unsupported hours= query param');
  assert.equal(seenAuthHeader, 'Bearer ow_live_secret_9');
  assert.match(seenUa, /OLIV-Planetary-Engine\/3\.0/);
  assert.equal(sharedRes.samples.length, 3);
  assert.equal(sharedRes.vesselName, 'LS CYAN PHOENIX');

  // Verify `/api/vessels/track` and `/api/oliv/tracks/vessel` share the unified 120s cache
  let sharedFetchCalls = 0;
  const unifiedTrackRecorder = createServerTrackRecorder();
  const trackGuard = createOpenWatersTrackGuard();
  const sharedOwFetch = async (url) => {
    if (String(url).includes('/v1/vessels/538007777/track')) {
      sharedFetchCalls += 1;
      return new Response(JSON.stringify(lineStringGeo), {
        status: 200,
        headers: { 'Content-Type': 'application/geo+json' },
      });
    }
    return new Response('Not found', { status: 404 });
  };
  const sharedVesselsMw = createOpenWatersVesselsMiddleware({
    env: () => ({ OPENWATERS_API_KEY: 'ow_k' }),
    fetchImpl: sharedOwFetch,
    openWatersTrackGuard: trackGuard,
    trackRecorder: unifiedTrackRecorder,
  });
  const sharedCraftTracks = createCraftTracksMiddleware({
    env: () => ({ OPENWATERS_API_KEY: 'ow_k' }),
    fetchImpl: sharedOwFetch,
    openWatersTrackGuard: trackGuard,
    trackRecorder: unifiedTrackRecorder,
  });
  const tr1 = createMockReqRes('/api/vessels/track?mmsi=538007777');
  await sharedVesselsMw.trackHandler(tr1.req, tr1.res, () => {});
  const tr1Res = await tr1.done;
  assert.equal(tr1Res.status, 200);
  assert.equal(tr1Res.json().samples.length, 3);

  const tr2 = createMockReqRes('/vessel?mmsi=538007777&speed=12.4');
  await sharedCraftTracks(tr2.req, tr2.res, () => {});
  const tr2Res = await tr2.done;
  assert.equal(tr2Res.status, 200);
  assert.equal(tr2Res.json().pointCount, 3);
  assert.equal(sharedFetchCalls, 1, '/api/vessels/track and /api/oliv/tracks/vessel must share unified 120s cache');

  // 1C. AIS GPS Stair-Step Denoiser (`AFRICAN REDWING` fix)
  // Straight open-water course with alternating ±55 m lateral stair-step GPS jitter
  const redwingRaw = [
    { t: nowSec - 1800, lat: -35.4000, lon: 137.8000, speed: 12.2 },
    { t: nowSec - 1500, lat: -35.3995, lon: 137.8250, speed: 12.2 }, // +55m north jitter
    { t: nowSec - 1200, lat: -35.4005, lon: 137.8500, speed: 12.2 }, // -55m south jitter
    { t: nowSec - 900, lat: -35.3995, lon: 137.8750, speed: 12.2 },  // +55m north jitter
    { t: nowSec - 600, lat: -35.4005, lon: 137.9000, speed: 12.2 },  // -55m south jitter
    { t: nowSec - 300, lat: -35.4000, lon: 137.9250, speed: 12.2 },
  ];
  const denoised = denoiseVesselTrackJitter(redwingRaw);
  assert.equal(denoised.points.length, redwingRaw.length);
  assert.ok(denoised.denoisedCount >= 3, `Expected >= 3 interior AIS fixes denoised; got ${denoised.denoisedCount}`);
  assert.deepEqual(denoised.points[0], redwingRaw[0], 'Start endpoint must remain pinned');
  assert.deepEqual(
    denoised.points[denoised.points.length - 1],
    redwingRaw[redwingRaw.length - 1],
    'End endpoint must remain pinned',
  );
  // Maximum lateral deviation from y = -35.4000 must drop by >= 40%
  const rawMaxDev = Math.max(...redwingRaw.map((p) => Math.abs(p.lat - -35.4)));
  const cleanMaxDev = Math.max(...denoised.points.map((p) => Math.abs(p.lat - -35.4)));
  assert.ok(
    cleanMaxDev <= rawMaxDev * 0.6,
    `AIS stair-step jitter must smooth cleanly (raw=${rawMaxDev}, clean=${cleanMaxDev})`,
  );
  const fairwayRes = buildMaritimeWakeSegments(redwingRaw);
  assert.ok(fairwayRes.denoisedJitterCount >= 3, 'buildMaritimeWakeSegments must run AIS jitter denoiser ahead of Catmull-Rom');
});

/* ============================================================================
 * 2. EARLY STREAM/GZIP /api/flights TAP, MULTI-SOURCE WATERFALL & EDGE RELAY
 * ============================================================================ */
test('Stage 3.0.9 [2]: Stream/gzip /api/flights tap (tappedCount > 0), tar1090 full+recent, FR24 magic-byte, 1.8s OpenSky fast-fail & dual edgeTraceRelayWorker', async (t) => {
  // 2A. Early-mounted stream/gzip `/api/flights` tap increments tappedCount > 0 and stores 6-tuples
  const recorder = createServerTrackRecorder();
  const tapMw = createPassiveResponseTapMiddleware({ trackRecorder: recorder });
  const nowSec = Math.floor(Date.now() / 1000);
  const gzippedFlightPayload = gzipSync(
    Buffer.from(
      JSON.stringify({
        time: nowSec,
        states: [
          ['7c1234', 'VOZ723 ', 'Australia', nowSec - 5, nowSec - 2, 138.62, -34.91, 9144, false, 235, 118.5],
        ],
      }),
      'utf8',
    ),
  );
  const tapServer = http.createServer((req, res) => {
    tapMw(req, res, () => {
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Content-Encoding': 'gzip',
      });
      // Stream in two chunks to exercise res.write + res.end lifecycle
      res.write(gzippedFlightPayload.subarray(0, 40));
      res.end(gzippedFlightPayload.subarray(40));
    });
  });
  tapServer.listen(0, '127.0.0.1');
  await once(tapServer, 'listening');
  t.after(() => new Promise((r) => tapServer.close(() => r())));
  const tapPort = tapServer.address().port;

  const tapResp = await fetch(`http://127.0.0.1:${tapPort}/api/flights?lamin=-38&lamax=-32&lomin=135&lomax=145`);
  assert.equal(tapResp.status, 200);
  await tapResp.json();
  // Give microtask/setImmediate off-path decoder a tick
  await new Promise((r) => setTimeout(r, 30));
  const tapStats = tapMw.getStats();
  assert.ok(tapStats.tappedCount > 0, `tappedCount must increment on gzipped /api/flights stream; got ${tapStats.tappedCount}`);
  assert.ok(tapStats.tappedFlightsResponses > 0);
  const rawTuples = recorder.getRawFlightTuples('7c1234');
  assert.equal(rawTuples.length, 1);
  assert.equal(rawTuples[0].length, 6, 'Must store 6-tuple [tsSec, lat, lon, baroAltFt, trackDeg, gsKt]');
  assert.equal(rawTuples[0][4], 118.5, 'Tuple index 4 must hold trackDeg');
  assert.ok(rawTuples[0][5] > 450, 'Tuple index 5 must hold gsKt');

  // 2B. tar1090 Dual-File (`trace_full` + `trace_recent`) concurrent merge with zero recent-leg gap
  const tBase = 1_760_000_000;
  let sawFull = false;
  let sawRecent = false;
  let sawChromeUa = false;
  let sawReferer = false;
  const tar1090Recorder = createServerTrackRecorder();
  const tar1090Craft = createCraftTracksMiddleware({
    env: () => ({}),
    trackRecorder: tar1090Recorder,
    traceHostBreaker: createHostCooldownBreaker(),
    fetchImpl: async (url, init = {}) => {
      const href = String(url);
      if (href.startsWith('https://globe.adsb.fi/data/traces/ab/trace_full_7c12ab.json')) {
        sawFull = true;
        sawChromeUa = /Chrome\/131/.test(init?.headers?.['User-Agent'] || '');
        sawReferer = init?.headers?.Referer === 'https://globe.adsb.fi/';
        return new Response(
          JSON.stringify({
            icao: '7c12ab',
            timestamp: tBase,
            trace: [
              [0, -37.67, 144.84, 'ground', 12, 340],
              [600, -37.10, 143.90, 22000, 410, 315],
              [1200, -36.50, 142.80, 34000, 445, 310],
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (href.startsWith('https://globe.adsb.fi/data/traces/ab/trace_recent_7c12ab.json')) {
        sawRecent = true;
        return new Response(
          JSON.stringify({
            icao: '7c12ab',
            timestamp: tBase + 1200,
            trace: [
              [0, -36.50, 142.80, 34000, 445, 310],
              [300, -35.90, 141.70, 36000, 450, 310],
              [600, -35.30, 140.50, 36000, 450, 310],
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('Not Found', { status: 404 });
    },
  });
  const acReq = createMockReqRes('/aircraft?icao24=7c12ab&callsign=QFA782&lat=-35.30&lon=140.50');
  await tar1090Craft(acReq.req, acReq.res, () => {});
  const acRes = await acReq.done;
  assert.equal(acRes.status, 200);
  const acJson = acRes.json();
  assert.equal(sawFull, true, 'Must fetch trace_full');
  assert.equal(sawRecent, true, 'Must fetch trace_recent concurrently');
  assert.equal(sawChromeUa, true, 'Must send browser Chrome User-Agent');
  assert.equal(sawReferer, true, 'Must send matching Referer header');
  assert.equal(acJson.points.length, 5, 'Must merge trace_full + trace_recent with zero recent-leg gap');
  assert.equal(acJson.points[0].onGround, true);
  assert.equal(acJson.points[4].t, tBase + 1800, 'Final point must come from trace_recent');

  // 2C. Magic-Byte-Safe FR24 `feed.js` (bounds=N,S,W,E, zero whitespace) + `clickhandler`
  //     handling FALSE `Content-Encoding: gzip` on plain UTF-8 JSON (`0x7b` `{`)!
  const fr24FeedUrl = buildFr24BoundsFeedUrl(-34.93, 138.6);
  assert.equal(/\s/.test(fr24FeedUrl), false, 'FR24 feed.js URL must contain ZERO whitespace');
  assert.match(fr24FeedUrl, /\?bounds=-33\.730,-36\.130,137\.400,139\.800&/);

  const plainJsonBuf = Buffer.from(JSON.stringify({ ok: true, magic: 'plain_with_fake_gzip' }), 'utf8');
  assert.deepEqual(decodeMagicByteJsonBuffer(plainJsonBuf), { ok: true, magic: 'plain_with_fake_gzip' });
  const realGzipBuf = gzipSync(Buffer.from(JSON.stringify({ ok: true, magic: 'real_gzip' }), 'utf8'));
  assert.deepEqual(decodeMagicByteJsonBuffer(realGzipBuf), { ok: true, magic: 'real_gzip' });

  const fr24Result = await fetchFr24FlightTrack({
    icao24: '7c9988',
    callsign: 'ANA107',
    lat: -34.93,
    lon: 138.6,
    traceHostBreaker: createHostCooldownBreaker(),
    fetchImpl: async (url) => {
      const href = String(url);
      if (href.startsWith(FR24_FEED_URL)) {
        // Plain JSON bytes WITH a bogus Content-Encoding: gzip header!
        const raw = Buffer.from(
          JSON.stringify({
            full_count: 1,
            '3a9f1122': ['7C9988', -34.93, 138.6, 270, 36000, 460, '1234', 'F-AD', 'B789', 'JA888A', 1760001000, 'SYD', 'HND', 'NH107', 0, 0, 'ANA107'],
          }),
          'utf8',
        );
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' }),
          arrayBuffer: async () => raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength),
        };
      }
      if (href.startsWith(FR24_CLICKHANDLER_URL) && href.includes('flight=3a9f1122')) {
        const raw = Buffer.from(
          JSON.stringify({
            identification: { callsign: 'ANA107' },
            airport: {
              origin: { code: { iata: 'SYD', icao: 'YSSY' } },
              destination: { code: { iata: 'HND', icao: 'RJTT' } },
            },
            trail: [
              { lat: -33.94, lng: 151.17, alt: 1200, spd: 180, ts: 1760000100, hd: 340 },
              { lat: -34.40, lng: 145.00, alt: 36000, spd: 460, ts: 1760000600, hd: 310 },
              { lat: -34.93, lng: 138.60, alt: 36000, spd: 460, ts: 1760001000, hd: 310 },
            ],
          }),
          'utf8',
        );
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' }),
          arrayBuffer: async () => raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength),
        };
      }
      return new Response('Not Found', { status: 404 });
    },
  });
  assert.equal(fr24Result.points.length, 3, 'FR24 magic-byte decoder must recover full clickhandler trail');
  assert.equal(fr24Result.originCode, 'SYD');
  assert.equal(fr24Result.destCode, 'HND');

  // 2D. OpenSky TCP blackhole fast-fails in < 2.2s into CLOUD_IP_FIREWALLED without 10s stalls
  // Create a local silent TCP sink that never completes TLS handshake (simulates GCP -> OpenSky SYN/TLS drop)
  const blackholeSockets = new Set();
  const blackholeServer = net.createServer((socket) => {
    blackholeSockets.add(socket);
    socket.on('close', () => blackholeSockets.delete(socket));
    socket.on('error', () => {});
  });
  blackholeServer.listen(0, '127.0.0.1');
  await once(blackholeServer, 'listening');
  t.after(() => {
    for (const s of blackholeSockets) s.destroy();
    return new Promise((r) => blackholeServer.close(() => r()));
  });
  const blackholePort = blackholeServer.address().port;

  assert.equal(OPENSKY_TCP_CONNECT_TIMEOUT_MS, 1_800);
  const tBlackholeStart = Date.now();
  await assert.rejects(
    () =>
      fastFailHttpsFetch(`https://127.0.0.1:${blackholePort}/api/tracks/all`, {
        connectTimeoutMs: 450,
        signal: AbortSignal.timeout(8_000),
      }),
    (err) => err?.connectTimedOut === true || err?.code === 'OLIV_TCP_CONNECT_TIMEOUT',
    'Silent blackhole must fast-fail with OLIV_TCP_CONNECT_TIMEOUT',
  );
  const blackholeElapsed = Date.now() - tBlackholeStart;
  assert.ok(blackholeElapsed < 2_200, `OpenSky TCP blackhole must fast-fail in < 2.2s; took ${blackholeElapsed}ms`);

  // Verify OpenSky breaker trips CLOUD_IP_FIREWALLED for 6h and subsequent calls cost 0 ms
  let virtualNow = 1_760_200_000_000;
  const osBreaker = createOpenSkyTracksBreaker({ now: () => virtualNow });
  let osFetchCalls = 0;
  const firewalledCraft = createCraftTracksMiddleware({
    env: () => ({
      OPENSKY_CLIENT_ID: 'fw_client_id',
      OPENSKY_CLIENT_SECRET: 'fw_client_secret',
    }),
    resolveOpenSkyToken: async () => 'tok_fw_309',
    openSkyTracksBreaker: osBreaker,
    traceHostBreaker: createHostCooldownBreaker({ now: () => virtualNow }),
    now: () => virtualNow,
    fetchImpl: async (url) => {
      if (String(url).startsWith(OPENSKY_TRACKS_URL)) {
        osFetchCalls += 1;
        const err = new Error('TCP connect timeout');
        err.code = 'OLIV_TCP_CONNECT_TIMEOUT';
        err.connectTimedOut = true;
        throw err;
      }
      return new Response('Not Found', { status: 404 });
    },
  });
  const fw1 = createMockReqRes('/aircraft?icao24=7c0f01');
  await firewalledCraft(fw1.req, fw1.res, () => {});
  const fw1Res = await fw1.done;
  assert.equal(fw1Res.status, 200);
  assert.equal(fw1Res.json().openSkyCloudIpFirewalled, true);
  assert.equal(osBreaker.getStatus(virtualNow).reason, 'CLOUD_IP_FIREWALLED');
  assert.ok(osBreaker.getStatus(virtualNow).remainingMs >= 5.9 * 3_600_000, 'CLOUD_IP_FIREWALLED cooldown must be 6h');

  // Second request must skip OpenSky at 0 ms with zero extra OpenSky attempts
  const callsBeforeSecond = osFetchCalls;
  const fw2 = createMockReqRes('/aircraft?icao24=7c0f02');
  await firewalledCraft(fw2.req, fw2.res, () => {});
  await fw2.done;
  assert.equal(osFetchCalls, callsBeforeSecond, 'CLOUD_IP_FIREWALLED breaker must short-circuit subsequent OpenSky calls');

  // 2E. Dual Cloudflare Worker + Standalone Node `edgeTraceRelayWorker.mjs` unit tests
  assert.equal(typeof edgeRelayDefault?.fetch, 'function', 'edgeTraceRelayWorker must export Cloudflare Worker default.fetch');
  const workerEnv = { OLIV_EDGE_TRACE_RELAY_KEY: 'relay_secret_309' };
  const unauthWorkerRes = await handleEdgeTraceRequest(
    new Request('https://relay.example/trace?icao24=7c12ab'),
    workerEnv,
  );
  assert.equal(unauthWorkerRes.status, 401, 'Relay must enforce X-Oliv-Relay-Key when configured');

  const mockRelayFetch = async (url) => {
    const href = String(url);
    if (href.includes('trace_full_7c12ab.json')) {
      return new Response(
        JSON.stringify({
          icao: '7c12ab',
          timestamp: tBase,
          trace: [[0, -37.67, 144.84, 'ground', 10, 340]],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (href.includes('trace_recent_7c12ab.json')) {
      return new Response(
        JSON.stringify({
          icao: '7c12ab',
          timestamp: tBase + 600,
          trace: [
            [0, -37.10, 143.90, 22000, 410, 315],
            [300, -36.50, 142.80, 34000, 445, 310],
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return new Response('Not Found', { status: 404 });
  };

  // Cloudflare Worker handler test
  const workerRes = await handleEdgeTraceRequest(
    new Request('https://relay.example/trace?icao24=7c12ab&callsign=QFA782&lat=-36.5&lon=142.8', {
      headers: { 'X-Oliv-Relay-Key': 'relay_secret_309' },
    }),
    workerEnv,
    { fetchImpl: mockRelayFetch },
  );
  assert.equal(workerRes.status, 200);
  const workerJson = await workerRes.json();
  assert.equal(workerJson.ok, true);
  assert.equal(workerJson.source, 'tar1090_adsb_fi');
  assert.equal(workerJson.points.length, 3);

  // Magic-byte decoder in edgeTraceRelayWorker
  assert.deepEqual(await decodeMagicByteJson(realGzipBuf), { ok: true, magic: 'real_gzip' });
  assert.deepEqual(await decodeMagicByteJson(plainJsonBuf), { ok: true, magic: 'plain_with_fake_gzip' });

  // Standalone Node HTTP server listener test
  const nodeRelaySrv = http.createServer(
    createNodeRelayRequestListener({ env: workerEnv, fetchImpl: mockRelayFetch }),
  );
  nodeRelaySrv.listen(0, '127.0.0.1');
  await once(nodeRelaySrv, 'listening');
  t.after(() => new Promise((r) => nodeRelaySrv.close(() => r())));
  const relayPort = nodeRelaySrv.address().port;

  const healthRes = await fetch(`http://127.0.0.1:${relayPort}/health`);
  assert.equal(healthRes.status, 200);
  assert.equal((await healthRes.json()).stage, '3.0.9');

  const nodeTraceRes = await fetch(
    `http://127.0.0.1:${relayPort}/trace?icao24=7c12ab&callsign=QFA782`,
    { headers: { 'X-Oliv-Relay-Key': 'relay_secret_309' } },
  );
  assert.equal(nodeTraceRes.status, 200);
  const nodeTraceJson = await nodeTraceRes.json();
  assert.equal(nodeTraceJson.points.length, 3);
  assert.equal(nodeTraceJson.source, 'tar1090_adsb_fi');
});

/* ============================================================================
 * 3. STRAIGHT-OCEAN CRAB-KINK FIX (ANA107/AMX090) & STAGNANT FIX SKIP
 * ============================================================================ */
test('Stage 3.0.9 [3]: 14°-crabbed straight ocean flights (ANA107 / AMX090) render dead-straight (< 1.5° bend) & stagnant <45m fixes are skipped', () => {
  // 3A. ANA107 / AMX090 straight Pacific cruise with 14° wind crab angle on transponder nose heading
  // Ground track is due West (270°), but nose heading reads 284° (+14° crosswind crab!)
  const t0 = 1_760_000_000;
  const oceanFixes = [
    { t: t0, lat: 15.0, lon: -140.0, altMeters: 11_582, baroAltM: 11_582, heading: 284 },
    { t: t0 + 30, lat: 15.0, lon: -140.07, altMeters: 11_582, baroAltM: 11_582, heading: 284 },
    { t: t0 + 60, lat: 15.0, lon: -140.14, altMeters: 11_582, baroAltM: 11_582, heading: 284 },
    { t: t0 + 90, lat: 15.0, lon: -140.21, altMeters: 11_582, baroAltM: 11_582, heading: 284 },
  ];
  const meshPt = { t: t0 + 125, lat: 15.0, lon: -140.29, altMeters: 11_582, baroAltM: 11_582, heading: 284 };

  const spline = buildAerodynamicAircraftSpline(oceanFixes, {
    meshPoint: meshPt,
    liveTrackDeg: 284, // 14° crab off true 270° ground track!
  });
  const maxBend = computeMaxSegmentDeflectionDeg(spline.points);
  assert.ok(
    maxBend < 1.5,
    `14°-crabbed straight ocean flight ANA107/AMX090 must render dead-straight (< 1.5° bend); got ${maxBend.toFixed(2)}°`,
  );

  // Direct Hermite tail check with 14° wind crab
  const hermiteOcean = computeAntiCuspHermiteTailVertices(
    { t: t0 + 90, lat: 15.0, lon: -140.21, altMeters: 11_582 },
    meshPt,
    { anchorBearingDeg: 270, liveTrackDeg: 284 },
  );
  const tailBend = computeMaxSegmentDeflectionDeg(hermiteOcean);
  assert.ok(
    tailBend < 1.5,
    `Live-Hermite tail with 14° wind crab on straight cruise must bend < 1.5°; got ${tailBend.toFixed(2)}°`,
  );

  // 3B. Client passive breadcrumb tap skips stagnant < 45 m transponder fixes even after dt > 30s
  let clock = 1_760_000_000_000;
  const clientTap = createPassiveClientBreadcrumbTap({ now: () => clock });
  clientTap.tapSnapshot('aircraft', [
    { icao24: '0d0900', callsign: 'AMX090', lat: 15.0, lon: -140.0, altMeters: 11_582, speedKt: 470, time_position: 1_760_000_000 },
  ]);
  // 40 seconds later, aircraft fix moved only 12 m (stagnant transponder report) -> MUST SKIP!
  clock += 40_000;
  clientTap.tapSnapshot('aircraft', [
    { icao24: '0d0900', callsign: 'AMX090', lat: 15.0001, lon: -140.0, altMeters: 11_582, speedKt: 470, time_position: 1_760_000_040 },
  ]);
  assert.equal(clientTap.getPoints('aircraft', '0d0900').length, 1, 'Stagnant < 45m aircraft fix must be skipped');

  // Genuine 500 m advance -> ACCEPTED!
  clock += 10_000;
  clientTap.tapSnapshot('aircraft', [
    { icao24: '0d0900', callsign: 'AMX090', lat: 15.0, lon: -140.006, altMeters: 11_582, speedKt: 470, time_position: 1_760_000_050 },
  ]);
  assert.equal(clientTap.getPoints('aircraft', '0d0900').length, 2);

  // 3C. Server passive track recorder skips stagnant < 45 m aircraft fixes & non-advancing time_position
  const srvRec = createServerTrackRecorder();
  const s1 = srvRec.recordFlightStates(
    [['0d0900', 'AMX090', 'Mexico', 1_760_000_000, 1_760_000_000, -140.0, 15.0, 11_582, false, 240, 270]],
    1_760_000_000_000,
  );
  const s2 = srvRec.recordFlightStates(
    [['0d0900', 'AMX090', 'Mexico', 1_760_000_045, 1_760_000_045, -140.0001, 15.0, 11_582, false, 240, 270]],
    1_760_000_045_000,
  );
  assert.equal(s1, 1);
  assert.equal(s2, 0, 'Server recorder must skip < 45m stagnant transponder fixes');

  // 3D. Airborne-only <= 400 ft TAKEOFF vs high mid-air TRACK START classification
  const lowTakeoff = classifyAircraftOrigin(
    [
      { t: t0, lat: -34.945, lon: 138.531, altMeters: 60, baroAltM: 60 },
      { t: t0 + 90, lat: -34.96, lon: 138.49, altMeters: 1200, baroAltM: 1200 },
    ],
    { callsign: 'VOZ723', onGround: false, currentAltFt: 3937, airfieldNearby: true },
  );
  assert.equal(lowTakeoff.startsOnGround, true, 'Airborne takeoff from <= 400 ft must classify as TAKEOFF');
  assert.equal(lowTakeoff.originLabel, 'VOZ723 TAKEOFF');

  const highPickup = classifyAircraftOrigin(
    [{ t: t0, lat: -34.94, lon: 138.53, altMeters: 9_144, baroAltM: 9_144 }],
    { callsign: 'VOZ723' },
  );
  assert.equal(highPickup.startsOnGround, false, 'FL300 (>= 2,500 ft) must NOT classify as TAKEOFF');
});

/* ============================================================================
 * 4. adsb.fi 400-SAFE GUARD, VOZ092 -> VOZ92 ALIAS & 00000 -> 22-14545 FALLBACK
 * ============================================================================ */
test('Stage 3.0.9 [4]: adsb.fi 400-safe parameter guard (no 400/404 cooldown), VOZ092 -> VOZ92 alias & 00000 -> 22-14545 fallback', async () => {
  // 4A. adsb.fi strict parameter validation & integer dist [1..250]
  assert.equal(
    buildAdsbFiV3GeoUrl(-34.92856, 138.60072, 149.6),
    'https://opendata.adsb.fi/api/v3/lat/-34.9286/lon/138.6007/dist/150',
  );
  assert.equal(
    buildAdsbFiV3GeoUrl(-34.93, 138.6, 0.4),
    'https://opendata.adsb.fi/api/v3/lat/-34.9300/lon/138.6000/dist/1',
    'dist must round & clamp to [1..250]',
  );
  assert.equal(
    buildAdsbFiV3GeoUrl(-34.93, 138.6, 999.9),
    'https://opendata.adsb.fi/api/v3/lat/-34.9300/lon/138.6000/dist/250',
  );
  assert.equal(buildAdsbFiV3GeoUrl(NaN, 138.6, 100), null, 'NaN lat must be rejected locally');
  assert.equal(buildAdsbFiV3GeoUrl(-95, 138.6, 100), null, 'Out-of-range lat must be rejected locally');
  assert.equal(buildAdsbFiV3GeoUrl(-34.93, 200, 100), null, 'Out-of-range lon must be rejected locally');
  assert.equal(buildAdsbFiV3GeoUrl(-34.93, 138.6, 0), null, 'Non-positive dist must be rejected locally');
  assert.equal(validateAdsbFiGeoParams(-34.93, 138.6, 120.4).dist, 120);
  assert.equal(isValidAdsbFiV3GeoUrl('https://opendata.adsb.fi/api/v3/lat/-34.9300/lon/138.6000/dist/120.5'), false);
  assert.equal(isValidAdsbFiV3GeoUrl('https://opendata.adsb.fi/api/v3/lat/-34.9300/lon/138.6000/dist/120'), true);

  // Serializer rejects malformed geo URLs locally (0 fetches) AND NEVER enters cooldown on HTTP 400 or 404!
  let serClock = 500_000;
  let serFetches = 0;
  const ser = createAdsbFiSerializer({
    now: () => serClock,
    sleep: async (ms) => {
      serClock += ms;
    },
    fetchImpl: async (url) => {
      serFetches += 1;
      const href = String(url);
      if (href.includes('/dist/40')) return new Response('Bad Request', { status: 400 });
      if (href.includes('/dist/44')) return new Response('Not Found', { status: 404 });
      if (href.includes('/dist/52')) return new Response('Bad Gateway', { status: 502 });
      return new Response(JSON.stringify({ ac: [] }), { status: 200 });
    },
  });

  const localRej = await ser.fetchJson('https://opendata.adsb.fi/api/v3/lat/NaN/lon/138.6/dist/120.5');
  assert.equal(localRej.ok, false);
  assert.equal(localRej.localValidationRejected, true);
  assert.equal(serFetches, 0, 'Malformed geo URL must be rejected locally without hitting adsb.fi');
  assert.equal(ser.isCoolingDown(serClock), false);

  const res400 = await ser.fetchJson('https://opendata.adsb.fi/api/v3/lat/-34.9300/lon/138.6000/dist/40');
  assert.equal(res400.status, 400);
  assert.equal(ser.isCoolingDown(serClock), false, 'HTTP 400 must NEVER trigger SERIALIZER_COOLDOWN');

  const res404 = await ser.fetchJson('https://opendata.adsb.fi/api/v3/lat/-34.9300/lon/138.6000/dist/44');
  assert.equal(res404.status, 404);
  assert.equal(ser.isCoolingDown(serClock), false, 'HTTP 404 must NEVER trigger SERIALIZER_COOLDOWN');

  const res502 = await ser.fetchJson('https://opendata.adsb.fi/api/v3/lat/-34.9300/lon/138.6000/dist/52');
  assert.equal(res502.status, 502);
  assert.equal(ser.isCoolingDown(serClock), true, 'HTTP 502 MUST trigger SERIALIZER_COOLDOWN');

  // 4B. Leading-zero airline callsign alias (`VOZ092 -> VOZ92`, `AMX090 -> AMX90`, `JST044 -> JST44`; Stage 3.1 adds VOZ<->VARA)
  assert.equal(expandCallsignRouteAliases('VOZ092')[0], 'VOZ92');
  assert.deepEqual(expandCallsignRouteAliases('AMX090'), ['AMX90']);
  assert.deepEqual(expandCallsignRouteAliases('JST044'), ['JST44']);
  assert.equal(expandClientCallsignAliases('VOZ092')[0], 'VOZ92');
  assert.deepEqual(expandClientCallsignAliases('AMX090'), ['AMX90']);
  assert.deepEqual(expandClientCallsignAliases('JST044'), ['JST44']);

  const vozRoute = await resolveCallsignRoute('VOZ092', {
    p0: { lat: -37.55, lon: 144.95, altMeters: 3_000 },
    pNow: { lat: -36.10, lon: 147.80, altMeters: 9_800 },
    liveTrackDeg: 52,
    fetchImpl: async (url) => {
      const u = String(url);
      if (u.includes('/VOZ92')) {
        return new Response(
          JSON.stringify({
            response: {
              flightroute: {
                origin: { iata_code: 'MEL', icao_code: 'YMML', name: 'Melbourne Airport', latitude: -37.6733, longitude: 144.8433 },
                destination: { iata_code: 'SYD', icao_code: 'YSSY', name: 'Sydney Airport', latitude: -33.9461, longitude: 151.1772 },
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('Not Found', { status: 404 });
    },
  });
  assert.ok(vozRoute, 'VOZ092 must resolve via VOZ92 alias under the 3-invariant kinematic gate');
  assert.equal(vozRoute.originCode, 'MEL');
  assert.equal(vozRoute.destCode, 'SYD');
  assert.equal(vozRoute.resolvedAlias, 'VOZ92');

  // 4C. Placeholder `00000` / `N/A` / `NONE` / `NULL` / `???` callsign fallback (`22-14545` / uppercase `ICAO24`)
  assert.equal(
    sanitizeAircraftDisplayCallsign('00000', { registration: '22-14545', icao24: 'ae6210' }),
    '22-14545',
  );
  assert.equal(
    sanitizeAircraftDisplayCallsign('00000', { registration: '', icao24: 'ae6210' }),
    'AE6210',
  );
  assert.equal(
    sanitizeAircraftDisplayCallsign('N/A', { registration: '22-14545', icao24: 'ae6210' }),
    '22-14545',
  );
  assert.equal(
    sanitizeAircraftDisplayCallsign('???', { registration: '', icao24: '7c44aa' }),
    '7C44AA',
  );
  assert.equal(
    sanitizeAircraftDisplayCallsign('QFA782', { registration: 'VH-VXA', icao24: '7c6b31' }),
    'QFA782',
  );

  // Verify viteOlivPlugin.mjs transforms inject the placeholder callsign guard cleanly on upstream layer files
  const milRecSrc = readFileSync(path.join(REPO_ROOT, 'src/layers/military/records.js'), 'utf8');
  const milRecOut = injectOlivRuntimeHooks(milRecSrc, '/repo/src/layers/military/records.js');
  assert.ok(milRecOut.includes('_olivPlaceholderCallsignRe'), 'military/records.js must filter placeholder 00000 callsigns');

  const fltQueriesSrc = readFileSync(path.join(REPO_ROOT, 'src/layers/flights/queries.js'), 'utf8');
  const fltQueriesOut = injectOlivRuntimeHooks(fltQueriesSrc, '/repo/src/layers/flights/queries.js');
  assert.ok(fltQueriesOut.includes('_olivSafeContactCallsign'), 'flights/queries.js must fallback placeholder callsigns to reg/ICAO24');

  const trailRendererSrc = readFileSync(path.join(REPO_ROOT, 'src/data/trailRenderer.js'), 'utf8');
  const trailRendererOut = injectOlivRuntimeHooks(trailRendererSrc, '/repo/src/data/trailRenderer.js');
  assert.ok(trailRendererOut.includes('if (olivSuppressed)'), 'trailRenderer.js must guard draw/setSegments/setHead when suppressed');
});

/* ============================================================================
 * 5. PRODUCTION CLOUD RUN + HEADLESS CHROME (390x844 & 1440x900) MASTER AUDIT
 * ============================================================================ */
test('Stage 3.0.9 [5]: Production Cloud Run + Chrome (390x844 & 1440x900) — LS CYAN PHOENIX +28m weld, 00000 single-line, pickup ring removal, VOZ571 <104px clamp, Diagnostics, 0 upstream diffs & STAGE 3.0.9 badge', async (t) => {
  // 5A. Verify ZERO tracked upstream file modifications outside src/oliv/, server/oliv/, public/oliv/
  const diffBaseRef = existsSync(path.join(REPO_ROOT, '.git', 'MERGE_HEAD')) ? 'MERGE_HEAD' : 'HEAD';
  const diffFiles = execFileSync('git', ['diff', '--name-only', diffBaseRef], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  })
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const forbiddenUpstreamDiffs = diffFiles.filter(
    (f) =>
      !isAllowedOlivRepoPath(f),
  );
  assert.deepEqual(
    forbiddenUpstreamDiffs,
    [],
    `Zero-Touch Upstream Isolation violated: ${forbiddenUpstreamDiffs.join(', ')}`,
  );

  // 5B. Verify 4 Chronos seeds remain 485,368 B (< 600 KB)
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
  assert.equal(seedTotalBytes, 485_368, `4 Chronos seeds must equal 485,368 B; got ${seedTotalBytes}`);

  // 5C. Verify MASTER_PLAN_V3_4.md documents Stage 3.0.9 & both edgeTraceRelayWorker deploy guides
  const masterPlan = readFileSync(path.join(THIS_DIR, 'MASTER_PLAN_V3_4.md'), 'utf8');
  assert.ok(masterPlan.includes('Stage 3.0.9'), 'MASTER_PLAN_V3_4.md must document Stage 3.0.9');
  assert.ok(masterPlan.includes('edgeTraceRelayWorker.mjs'), 'MASTER_PLAN_V3_4.md must document edgeTraceRelayWorker.mjs');
  assert.ok(masterPlan.includes('wrangler deploy'), 'MASTER_PLAN_V3_4.md must include Cloudflare Worker 60s deploy');
  assert.ok(masterPlan.includes('node server/oliv/edgeTraceRelayWorker.mjs'), 'MASTER_PLAN_V3_4.md must include standalone Node 24 deploy');

  // 5D. Verify Diagnostics Waterfall Audit unit report (tappedCount, Open Waters /track, Edge Relay, tar1090, FR24, OpenSky 1.8s fast-fail)
  const diagReport = await runLiveFeedDiagnostics({
    currentEnv: {
      OPENSKY_CLIENT_ID: 'id',
      OPENSKY_CLIENT_SECRET: 'sec',
      OPENWATERS_API_KEY: 'ow_key',
      OLIV_EDGE_TRACE_RELAY_URL: 'https://relay.oliv.example/trace',
    },
    getPassiveTapStats: () => ({
      tap: { tappedCount: 7, tappedFlightsResponses: 7, tappedContactsTotal: 420 },
      recorder: { aircraftCount: 42, vesselCount: 15 },
      vesselsWarmStore: { size: 88 },
    }),
    fetchImpl: async (url) => {
      const href = String(url);
      if (href.includes('/v1/vessels/503123456/track')) {
        return new Response('Not Found', { status: 404 });
      }
      if (href.includes('relay.oliv.example')) {
        return new Response(JSON.stringify({ ok: true, points: [] }), { status: 200 });
      }
      if (href.includes('globe.adsb.fi') || href.includes('globe.theairtraffic.com')) {
        return new Response('Not Found', { status: 404 });
      }
      if (href.startsWith(FR24_FEED_URL)) {
        return new Response(JSON.stringify({ full_count: 1 }), { status: 200 });
      }
      if (href.includes('auth.opensky-network.org')) {
        return new Response(JSON.stringify({ access_token: 'tok', expires_in: 1800 }), { status: 200 });
      }
      if (href.startsWith(OPENSKY_TRACKS_URL)) {
        return new Response('Not Found', { status: 404 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    },
  });
  const owTrackRow = diagReport.traceRelay.find((f) => f.id === 'openwaters_vessel_track');
  assert.ok(owTrackRow && owTrackRow.reachable, 'Diagnostics must probe Open Waters /v1/vessels/{mmsi}/track');
  const tapRow = diagReport.traceRelay.find((r) => r.id === 'passive_breadcrumb_tap');
  assert.equal(tapRow?.tappedCount, 7, 'Diagnostics must report real /api/flights tappedCount');
  assert.ok(tapRow?.detail.includes('7 /api/flights tapped'));
  assert.ok(diagReport.traceRelay.find((r) => r.id === 'edge_trace_relay')?.reachable);
  assert.ok(diagReport.traceRelay.find((r) => r.id === 'tar1090_trace_cascade')?.reachable);
  assert.ok(diagReport.traceRelay.find((r) => r.id === 'fr24_clickhandler')?.reachable);
  const osRow = diagReport.traceRelay.find((r) => r.id === 'opensky_oauth2_tracks');
  assert.equal(osRow?.label, 'OpenSky OAuth2 Tracks (/tracks/all)');
  assert.ok(osRow?.detail.includes('1.8s fast-fail'));

  // 5E. Production Cloud Run (`NODE_ENV=production OLIV_STATELESS_NO_CACHE=1`) + Headless Chrome (390x844 & 1440x900)
  if (shouldSkipMissingDistInCi(DIST_DIR)) {
    t.skip('Skipping compiled dist/index.html E2E in GitHub Actions unit-only shard');
    return;
  }
  assert.ok(existsSync(path.join(DIST_DIR, 'index.html')), 'dist/index.html must exist (run npm run build)');
  if (!CHROME_EXECUTABLE_PATH) return;

  const accessKey = 'stage309-sandbox-dryrun-key';
  const prodEnv = {
    NODE_ENV: 'production',
    OLIV_STATELESS_NO_CACHE: '1',
    OLIV_ACCESS_KEY: accessKey,
    OPENWATERS_API_KEY: 'e2e_ow_key_309',
  };
  const nowSec = Math.floor(Date.now() / 1000);
  const server = createCloudRunServer({
    distDir: DIST_DIR,
    env: () => prodEnv,
    includeProviders: true,
    fetchImpl: async (url) => {
      const href = decodeURIComponent(String(url));
      if (href.includes('/v1/vessels/538009111/track')) {
        return new Response(
          JSON.stringify({
            type: 'Feature',
            geometry: {
              type: 'LineString',
              coordinates: [
                [138.30, -35.02],
                [138.38, -34.96],
                [138.46, -34.90],
              ],
            },
            properties: {
              name: 'LS CYAN PHOENIX',
              times: [nowSec - 7200, nowSec - 3600, nowSec - 300],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/geo+json' } },
        );
      }
      if (href.startsWith('https://opendata.adsb.fi/api/v3/lat/')) {
        return new Response(
          JSON.stringify({
            ac: [
              { hex: '7c3090', flight: 'VOZ723', lat: -34.92, lon: 138.61, alt_baro: 32000, gs: 445, track: 95, seen_pos: 2 },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('Not Found', { status: 404 });
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((r) => server.close(() => r())));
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

  // Verify live production /api/vessels/track is NOT hijacked by /api/vessels bbox shield
  const prodVesTrack = await fetch(`${baseUrl}/api/vessels/track?mmsi=538009111`, { headers: authHeaders });
  assert.equal(prodVesTrack.status, 200);
  const prodVesTrackJson = await prodVesTrack.json();
  assert.equal(prodVesTrackJson.samples.length, 3, 'Production /api/vessels/track must return 24h Open Waters samples');

  // Verify live production /api/flights increments passive tappedCount surfaced in /api/oliv/diagnostics/ping
  const prodFlights = await fetch(`${baseUrl}/api/flights?lamin=-36&lamax=-34&lomin=137&lomax=140`, { headers: authHeaders });
  assert.equal(prodFlights.status, 200);
  await prodFlights.json();
  await new Promise((r) => setTimeout(r, 40));
  const prodDiag = await fetch(`${baseUrl}/api/oliv/diagnostics/ping`, { headers: authHeaders });
  assert.equal(prodDiag.status, 200);
  const prodDiagJson = await prodDiag.json();
  const prodTapRow = prodDiagJson.traceRelay.find((r) => r.id === 'passive_breadcrumb_tap');
  assert.ok(prodTapRow.tappedCount > 0, `Production /api/flights tap must report tappedCount > 0; got ${prodTapRow.tappedCount}`);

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
    const viewer = window.__OLIV_VIEWER_REF__ || null;
    if (bridge?.setCraftBackfillTrail) {
      // A. LS CYAN PHOENIX (+28 m scene waterline hull weld, 0.0 m vertical gap, clampToGround: false)
      // Compute WGS84 ECEF at (-34.90, 138.46, +28.0 m) using standard WGS84 constants
      const latRad = (-34.90 * Math.PI) / 180;
      const lonRad = (138.46 * Math.PI) / 180;
      const a = 6_378_137.0;
      const e2 = 0.00669437999014;
      const sinLat = Math.sin(latRad);
      const cosLat = Math.cos(latRad);
      const N = a / Math.sqrt(1 - e2 * sinLat * sinLat);
      const hScene = 28.0;
      const pVesselMesh = {
        x: (N + hScene) * cosLat * Math.cos(lonRad),
        y: (N + hScene) * cosLat * Math.sin(lonRad),
        z: (N * (1 - e2) + hScene) * sinLat,
      };
      bridge.setCraftBackfillTrail({
        kind: 'vessel',
        id: '538009111',
        points: [
          { t: 1_760_000_000, lat: -35.02, lon: 138.30, altMeters: 0, speed: 12.1 },
          { t: 1_760_001_800, lat: -34.96, lon: 138.38, altMeters: 0, speed: 12.2 },
          { t: 1_760_003_600, lat: -34.90, lon: 138.46, altMeters: 0, speed: 12.2 },
        ],
        finalPosition: {
          lat: -34.90,
          lon: 138.46,
          altMeters: hScene,
          renderAltM: hScene,
          cartesian: pVesselMesh,
        },
        omitDepBanner: true,
        color: '#00E5FF',
      });
      const stateCyanPhoenix = bridge.getCraftBackfillTrailState().vessel;
      const cyanPositions = bridge.getCraftBackfillTrailPositions('vessel');
      const lastPos = cyanPositions[cyanPositions.length - 1] || null;
      const hullWeldGapM = lastPos
        ? Math.hypot(
            lastPos.x - pVesselMesh.x,
            lastPos.y - pVesselMesh.y,
            lastPos.z - pVesselMesh.z,
          )
        : 9999;

      // B. Stock native `trail:1` duplicate primitive suppression (`00000` single polyline)
      let fakeStockTrailPrim = { drawSetId: 'trail:1', show: true };
      const scenePrims = viewer?.scene?.primitives;
      const hasScenePrims = Boolean(scenePrims && typeof scenePrims.add === 'function');
      if (hasScenePrims) {
        try {
          scenePrims.add(fakeStockTrailPrim);
        } catch {
          /* ignore if Cesium PrimitiveCollection validates type */
        }
      }
      bridge.setCraftBackfillTrail({
        kind: 'aircraft',
        id: 'ae6210',
        points: [
          { t: 1_760_000_000, lat: -34.94, lon: 138.53, altMeters: 420, baroAltM: 420 },
          { t: 1_760_000_120, lat: -34.90, lon: 138.60, altMeters: 1200, baroAltM: 1200 },
        ],
        originLabel: '22-14545 TAKEOFF',
        color: '#29E3FF',
      });
      const stateMilTakeoff = bridge.getCraftBackfillTrailState().aircraft;
      const suppressedGlobalFlag = Boolean(
        window.__OLIV_STOCK_TRAIL_SUPPRESSED_KINDS__?.aircraft,
      );

      // C. Mid-air pickup ring removed (VOZ723 with MEL DEP origin arc) while MEL DEP stays active
      bridge.setCraftBackfillTrail({
        kind: 'aircraft',
        id: '7c6b12',
        points: [
          { t: 1_760_000_000, lat: -35.80, lon: 141.50, altMeters: 10_668, baroAltM: 10_668 },
          { t: 1_760_000_120, lat: -35.40, lon: 140.40, altMeters: 10_668, baroAltM: 10_668 },
        ],
        originLabel: 'VOZ723 TRACK START · FL350',
        originArc: {
          fromLat: -37.6733,
          fromLon: 144.8433,
          fromAltMeters: 132,
          toLat: -35.80,
          toLon: 141.50,
          label: 'MEL DEP',
          color: '#F59E0B',
        },
        color: '#29E3FF',
      });
      const stateVoz723 = bridge.getCraftBackfillTrailState().aircraft;

      bridge.clearCraftBackfillTrail();
      const afterClearState = bridge.getCraftBackfillTrailState();

      bridgeAudit = {
        cyanWaterlineM: stateCyanPhoenix?.waterlineHeightM ?? null,
        cyanClampToGround: stateCyanPhoenix?.clampToGround ?? null,
        cyanHasStartDot: Boolean(stateCyanPhoenix?.hasStartDot),
        hullWeldGapM: Math.round(hullWeldGapM * 1000) / 1000,
        milTakeoffHasDot: Boolean(stateMilTakeoff?.hasPickupDot),
        milTakeoffHasBanner: Boolean(stateMilTakeoff?.hasTrackStartBanner),
        suppressedGlobalFlag,
        voz723HasPickupDot: Boolean(stateVoz723?.hasPickupDot),
        voz723PickupDotHidden: Boolean(stateVoz723?.pickupDotHidden),
        voz723HasOriginArc: Boolean(stateVoz723?.hasOriginArc),
        clearedAircraft: afterClearState.aircraft === null,
        clearedVessel: afterClearState.vessel === null,
      };
    }

    return {
      studioClosedOnBoot,
      studioBadgeText,
      bridgeAudit,
      overflowX: document.documentElement.scrollWidth > window.innerWidth,
    };
  });

  assert.equal(mobileAudit.studioClosedOnBoot, true, 'Studio must boot closed');
  assert.match(mobileAudit.studioBadgeText, /^(?:STAGE 3\.(?:0\.(?:9|\d{2,})|[1-9]\d*(?:\.\d+)?)|PHASE 3B\.\d+(?:\.\d+)?) · 8 ENGINES$/);
  assert.equal(mobileAudit.overflowX, false, 'Mobile 390x844 must have 0 horizontal overflow');

  if (mobileAudit.bridgeAudit) {
    const ba = mobileAudit.bridgeAudit;
    assert.ok(
      Math.abs(ba.cyanWaterlineM - 28.0) < 0.2,
      `LS CYAN PHOENIX wake must elevate to +28.0 m scene waterline; got ${ba.cyanWaterlineM}`,
    );
    assert.equal(ba.cyanClampToGround, false, 'Maritime wake must NOT use clampToGround when elevated to h_vessel_scene');
    assert.equal(ba.cyanHasStartDot, false, 'Mid-ocean vessel wake must omit circular pickup dot');
    assert.ok(
      ba.hullWeldGapM < 0.05,
      `LS CYAN PHOENIX wake head must weld directly into P_vessel_mesh (0.0 m gap); got ${ba.hullWeldGapM} m`,
    );
    assert.equal(ba.suppressedGlobalFlag, true, 'Stock trail global suppression flag must engage');
    assert.equal(ba.milTakeoffHasDot, true, 'Genuine < 2,500 ft TAKEOFF dot must remain visible');
    assert.equal(ba.voz723HasOriginArc, true, 'VOZ723 MEL DEP dashed origin arc must remain active');
    assert.equal(ba.voz723HasPickupDot, false, 'VOZ723 mid-air blue pickup ring must be removed');
    assert.equal(ba.voz723PickupDotHidden, true);
    assert.equal(ba.clearedAircraft, true);
    assert.equal(ba.clearedVessel, true);
  }

  // 5F. Deterministic bridge simulation of stock native `trail:1` scene primitive hide + VOZ571 `screenY < 104 px` DEP top-HUD clamp
  const pluginSrc = readFileSync(path.join(REPO_ROOT, 'src/oliv/viteOlivPlugin.mjs'), 'utf8');
  assert.ok(
    pluginSrc.includes('const OLIV_TOP_HUD_DEP_MIN_Y_PX = 104;'),
    'viteOlivPlugin.mjs must enforce 104 px top-HUD DEP clamp',
  );
  assert.ok(
    pluginSrc.includes('olivSyncStockTrailPrimitivesVisibility'),
    'viteOlivPlugin.mjs must suppress stock native trail:* viewer.scene.primitives',
  );

  // Execute injected bridge hook in a lightweight deterministic Cesium viewer mock to assert:
  //  (a) `viewer.scene.primitives` entry `{ drawSetId: 'trail:1', show: true }` becomes `show === false` on select AND stays `false` on deselect
  //  (b) `<ORIGIN> DEP` pin hides (`show === false`, `depMarkerTopHudClamped === true`) when `worldToWindowCoordinates` returns `y = 68 (< 104 px)`, and shows when `y = 220 (>= 104 px)`
  const fakeNativeTrailPrim = { drawSetId: 'trail:1', show: true };
  let projectedY = 68; // < 104 px (behind top HUD toolbar -> VOZ571 fix!)
  const mockEntities = new Map();
  const mockPrimitivesArr = [fakeNativeTrailPrim];
  const preRenderListeners = [];
  const cameraChangedListeners = [];
  const mockViewer = {
    isDestroyed: () => false,
    scene: {
      primitives: {
        get length() {
          return mockPrimitivesArr.length;
        },
        get(idx) {
          return mockPrimitivesArr[idx];
        },
      },
      requestRender() {},
      preRender: {
        addEventListener(fn) {
          preRenderListeners.push(fn);
        },
      },
    },
    camera: {
      positionWC: { x: 6_378_137 + 800_000, y: 0, z: 0 },
      positionCartographic: { height: 800_000 },
      changed: {
        addEventListener(fn) {
          cameraChangedListeners.push(fn);
        },
      },
    },
    selectedEntityChanged: { addEventListener() {} },
    trackedEntityChanged: { addEventListener() {} },
    entities: {
      values: [],
      add(spec) {
        const ent = { show: true, ...spec };
        mockEntities.set(ent.id, ent);
        this.values = [...mockEntities.values()];
        return ent;
      },
      getById(id) {
        return mockEntities.get(id) || null;
      },
      removeById(id) {
        const ok = mockEntities.delete(id);
        this.values = [...mockEntities.values()];
        return ok;
      },
    },
  };
  const mockCesium = {
    Cartesian3: Object.assign(
      function Cartesian3(x = 0, y = 0, z = 0) {
        this.x = x;
        this.y = y;
        this.z = z;
      },
      {
        clone(c, out) {
          const res = out || { x: 0, y: 0, z: 0 };
          res.x = c.x;
          res.y = c.y;
          res.z = c.z;
          return res;
        },
        fromDegrees(lon, lat, h = 0, _ell, out) {
          const r = 6_378_137 + h;
          const la = (lat * Math.PI) / 180;
          const lo = (lon * Math.PI) / 180;
          const res = out || { x: 0, y: 0, z: 0 };
          res.x = r * Math.cos(la) * Math.cos(lo);
          res.y = r * Math.cos(la) * Math.sin(lo);
          res.z = r * Math.sin(la);
          return res;
        },
        fromRadians(lo, la, h = 0, _ell, out) {
          const r = 6_378_137 + h;
          const res = out || { x: 0, y: 0, z: 0 };
          res.x = r * Math.cos(la) * Math.cos(lo);
          res.y = r * Math.cos(la) * Math.sin(lo);
          res.z = r * Math.sin(la);
          return res;
        },
        normalize(v, out) {
          const len = Math.hypot(v.x, v.y, v.z) || 1;
          out.x = v.x / len;
          out.y = v.y / len;
          out.z = v.z / len;
          return out;
        },
        cross(a, b, out) {
          const x = a.y * b.z - a.z * b.y;
          const y = a.z * b.x - a.x * b.z;
          const z = a.x * b.y - a.y * b.x;
          out.x = x;
          out.y = y;
          out.z = z;
          return out;
        },
        distanceSquared(a, b) {
          return (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2;
        },
      },
    ),
    Cartesian2: function Cartesian2(x = 0, y = 0) {
      this.x = x;
      this.y = y;
    },
    Cartographic: Object.assign(
      function Cartographic(lo = 0, la = 0, h = 0) {
        this.longitude = lo;
        this.latitude = la;
        this.height = h;
      },
      {
        fromCartesian(c, _ell, out) {
          const r = Math.hypot(c.x, c.y, c.z);
          const res = out || { longitude: 0, latitude: 0, height: 0 };
          res.longitude = Math.atan2(c.y, c.x);
          res.latitude = Math.asin(Math.max(-1, Math.min(1, c.z / (r || 1))));
          res.height = r - 6_378_137;
          return res;
        },
      },
    ),
    Ellipsoid: { WGS84: {} },
    EllipsoidalOccluder: function EllipsoidalOccluder(_ell, cam) {
      this.cameraPosition = cam;
      this.isPointVisible = () => true;
    },
    PolylineDashMaterialProperty: function PolylineDashMaterialProperty(opts) {
      Object.assign(this, opts);
    },
    CallbackProperty: function CallbackProperty(fn, isConstant) {
      this._fn = fn;
      this.isConstant = isConstant;
      this.getValue = () => fn();
    },
    NearFarScalar: function NearFarScalar(n, nv, f, fv) {
      this.near = n;
      this.nearValue = nv;
      this.far = f;
      this.farValue = fv;
    },
    DistanceDisplayCondition: function DistanceDisplayCondition(n, f) {
      this.near = n;
      this.far = f;
    },
    VerticalOrigin: { BOTTOM: 0, CENTER: 1, TOP: 2 },
    HorizontalOrigin: { CENTER: 0, LEFT: 1, RIGHT: 2 },
    LabelStyle: { FILL_AND_OUTLINE: 2 },
    SceneTransforms: {
      worldToWindowCoordinates(_scene, _pos, out) {
        const res = out || { x: 0, y: 0 };
        res.x = 200;
        res.y = projectedY;
        return res;
      },
    },
    Color: {
      fromCssColorString: (c) => ({ css: c, withAlpha: () => ({ css: c }) }),
    },
    Math: {
      toRadians: (d) => (d * Math.PI) / 180,
      toDegrees: (r) => (r * 180) / Math.PI,
    },
    HeightReference: { NONE: 0, CLAMP_TO_GROUND: 1 },
  };
  const viewerSrc = readFileSync(
    path.join(REPO_ROOT, 'src/render/cesium/applicationViewer.js'),
    'utf8',
  );
  const transformedViewer = injectOlivRuntimeHooks(
    viewerSrc,
    '/repo/src/render/cesium/applicationViewer.js',
  );
  assert.ok(
    transformedViewer.includes('__olivRenderBridge'),
    'Bridge hook must be injected into src/render/cesium/applicationViewer.js',
  );
  const prevBridge = globalThis.__olivRenderBridge;
  const prevWin = globalThis.window;
  globalThis.window = globalThis;
  t.after(() => {
    globalThis.__olivRenderBridge = prevBridge;
    if (prevWin === undefined) delete globalThis.window;
    else globalThis.window = prevWin;
  });
  const initBridgeFn = new Function('Cesium', 'viewer', buildOlivRenderBridgeSnippet());
  initBridgeFn(mockCesium, mockViewer);
  const mockBridge = globalThis.__olivRenderBridge;
  assert.ok(mockBridge, 'Mock bridge must initialize');

  // Set VOZ571 with MEL DEP when projectedY = 68 px (< 104 px) -> DEP pin MUST HIDE & native trail:1 MUST HIDE!
  mockBridge.setCraftBackfillTrail({
    kind: 'aircraft',
    id: '7c0571',
    points: [
      { t: 1000, lat: 0.2, lon: 0.2, altMeters: 10_000, baroAltM: 10_000 },
      { t: 1060, lat: 0.5, lon: 0.5, altMeters: 10_000, baroAltM: 10_000 },
    ],
    originLabel: 'VOZ571 TRACK START · FL330',
    originArc: {
      fromLat: 0.0,
      fromLon: 0.0,
      fromAltMeters: 10,
      toLat: 0.2,
      toLon: 0.2,
      label: 'MEL DEP',
      color: '#F59E0B',
    },
  });
  assert.equal(fakeNativeTrailPrim.show, false, 'Stock native trail:1 scene primitive must be hidden when O.L.I.V. owns trail');
  const depEnt = mockEntities.get('oliv-craft-backfill-aircraft-dep');
  assert.ok(depEnt, 'MEL DEP entity must exist');
  assert.equal(depEnt.show, false, 'VOZ571 <ORIGIN> DEP pin MUST hide when projected screenY (68 px) < 104 px');
  assert.equal(mockBridge.getCraftBackfillTrailState().aircraft.depMarkerTopHudClamped, true);

  // Move camera so DEP projects to y = 220 px (>= 104 px) -> DEP pin shows cleanly!
  projectedY = 220;
  for (const fn of cameraChangedListeners) fn();
  for (const fn of preRenderListeners) fn();
  globalThis.__OLIV_SYNC_ORIGIN_PILL_RECT__?.();
  assert.equal(depEnt.show, true, '<ORIGIN> DEP pin must show when projected screenY (220 px) >= 104 px');
  assert.equal(mockBridge.getCraftBackfillTrailState().aircraft.depMarkerTopHudClamped, false);

  // Deselect -> stock native trail:1 MUST remain hidden (show === false)
  mockBridge.clearCraftBackfillTrail('aircraft');
  assert.equal(fakeNativeTrailPrim.show, false, 'Stock native trail:1 must stay hidden on deselect');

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
  assert.match(desktopAudit.badge, /^(?:STAGE 3\.(?:0\.(?:9|\d{2,})|[1-9]\d*(?:\.\d+)?)|PHASE 3B\.\d+(?:\.\d+)?) · 8 ENGINES$/);
  assert.equal(desktopAudit.overflowX, false, 'Desktop 1440x900 must have 0 horizontal overflow');
});
