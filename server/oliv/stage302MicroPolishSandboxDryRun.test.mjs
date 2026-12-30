/**
 * Stage 3.0.2-RC1 — Interactive 3D Stress-Tile Dossier Cards, Multi-Source
 * tar1090/OpenSky/Origin-Arc Flight Trails, Extended Anchored Vessel Jitter &
 * Port-Berth De-Cluttering, NearFarScalar Altitude Scaling, Built-In Key
 * Diagnostics & Studio Micro-Polish Sandbox Dry-Run Suite
 * (`server/oliv/stage302MicroPolishSandboxDryRun.test.mjs`).
 *
 * IMPORTANT: Run `npm run build` as a CLI step prior to executing this test.
 * Never invokes `npm run build` inside `*.test.mjs`.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';

import {
  classifyAircraftOrigin,
  declutterStationaryVesselLabels,
  filterClientVesselAnchorJitter,
} from '../../src/oliv/craftTrails.mjs';
import { createCloudRunServer } from './cloudrunServer.mjs';
import {
  isAllowedOlivRepoPath,
  shouldSkipMissingDistInCi,
} from './ciDistGuard.mjs';
import {
  createCraftTracksMiddleware,
  filterVesselAnchorJitter,
  resolveAirportByCode,
  sliceCurrentFlightLeg,
} from './craftTracks.mjs';
import {
  CLOUDRUN_DIAGNOSTIC_KEYS,
  runLiveFeedDiagnostics,
} from './diagnosticsRoutes.mjs';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const OPHIS_DATA_DIR = path.join(REPO_ROOT, 'server/oliv/ophis/data');

function findChromeExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    process.env.PUPPETEER_EXECUTABLE_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  return undefined;
}

const CHROME_EXECUTABLE_PATH = findChromeExecutable();
const PREWARMED_BROWSER_PROMISE = CHROME_EXECUTABLE_PATH
  ? puppeteer.launch({
      executablePath: CHROME_EXECUTABLE_PATH,
      headless: true,
      defaultViewport: {
        width: 390,
        height: 844,
        deviceScaleFactor: 1,
        isMobile: true,
        hasTouch: true,
      },
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-extensions',
        '--disable-background-networking',
        '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding',
        '--disable-sync',
        '--disable-default-apps',
        '--no-first-run',
        '--mute-audio',
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--disable-gl-drawing-for-tests',
      ],
    })
  : null;

after(async () => {
  if (PREWARMED_BROWSER_PROMISE) {
    try {
      const browser = await PREWARMED_BROWSER_PROMISE;
      await browser.close();
    } catch {
      /* ignore teardown errors */
    }
  }
});

function rectsOverlap(a, b, pad = 0) {
  if (!a || !b) return false;
  if (a.width <= 0 || a.height <= 0 || b.width <= 0 || b.height <= 0) {
    return false;
  }
  return !(
    a.right <= b.left + pad ||
    a.left >= b.right - pad ||
    a.bottom <= b.top + pad ||
    a.top >= b.bottom - pad
  );
}

/* ============================================================================
 * GATE 1: ZERO UPSTREAM DIFFS & STATELESS SEED BUDGET (< 600 KB)
 * ============================================================================ */

test('Stage 3.0.2 Gate 1: Zero tracked upstream diffs and combined 4 stateless seeds < 600 KB', () => {
  const diffRaw = execFileSync('git', ['diff', '--name-only'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  }).trim();
  const modifiedFiles = diffRaw ? diffRaw.split('\n').filter(Boolean) : [];
  for (const rel of modifiedFiles) {
    const allowed =
      isAllowedOlivRepoPath(rel) ||
      rel === 'AGENTS.md';
    assert.equal(
      allowed,
      true,
      `Zero-Touch Upstream Isolation violated: tracked upstream file modified -> ${rel}`,
    );
  }

  const seedFiles = [
    'stage24_sealed_production_manifest.json',
    'csep532_live_seed.json',
    'sports_team_state_seed.json',
    'csep532_infra_index.json',
  ];
  let totalSeedBytes = 0;
  for (const name of seedFiles) {
    const abs = path.join(OPHIS_DATA_DIR, name);
    assert.equal(existsSync(abs), true, `Missing stateless seed: ${name}`);
    totalSeedBytes += statSync(abs).size;
  }
  assert.ok(
    totalSeedBytes < 600 * 1024,
    `Combined 4 stateless seeds must stay < 600 KB (got ${totalSeedBytes} bytes)`,
  );
});

/* ============================================================================
 * GATE 2: MULTI-SOURCE TAR1090 CURRENT-LEG, ORIGIN ARC, ANCHORED VESSEL & BERTH
 * ============================================================================ */

test('Stage 3.0.2 Gate 2: tar1090 current-leg splitting, honest TAKEOFF vs TRACK START, dashed origin arc, 72h-168h anchored vessel jitter & port-berth declutter', async () => {
  const fetchLog = [];
  const mw = createCraftTracksMiddleware({
    env: () => ({
      OPENSKY_CLIENT_ID: 'os-id',
      OPENSKY_CLIENT_SECRET: 'os-sec',
      OPENWATERS_API_KEY: 'ow-key',
    }),
    resolveOpenSkyToken: async () => 'mock-os-token',
    fetchImpl: async (url) => {
      const u = String(url);
      fetchLog.push(u);

      // Aircraft A (7c1234): tar1090 trace_full has TWO flights separated by ground turnaround;
      // current leg genuinely starts on ground at Adelaide -> must slice to leg 2 ONLY & label TAKEOFF
      if (
        u.includes('globe.adsb.lol/data/traces/34/trace_recent_7c1234.json') ||
        u.includes('globe.adsb.lol/data/traces/34/trace_full_7c1234.json')
      ) {
        const base = 1_760_000_000;
        return new Response(
          JSON.stringify({
            icao: '7c1234',
            r: 'VH-QFA',
            timestamp: base,
            trace: [
              // Prior flight (SYD -> ADL) — MUST be sliced off
              [0, -33.946, 151.177, 'ground', 5, 180, 0],
              [600, -34.2, 145.0, 34000, 450, 260, 0],
              [1200, -34.945, 138.53, 'ground', 4, 230, 0],
              // Current flight leg (ADL -> MEL) starting on ground after 30 min turnaround
              [3100, -34.945, 138.53, 'ground', 12, 50, 0, null, { flight: 'QFA682' }],
              [3160, -34.93, 138.55, 800, 145, 52, 0],
              [3400, -34.7, 138.9, 14500, 320, 110, 0],
              [3700, -35.1, 139.6, 28000, 440, 118, 0],
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      // Aircraft B (7c5678): adsb.lol tar1090 trace
      // starting airborne at FL240 > 15 km from MEL -> must label TRACK START · FL240 + dashed MEL DEP originArc
      if (u.includes('adsb.lol/data/traces/78/trace_recent_7c5678.json')) {
        const base = 1_760_010_000;
        return new Response(
          JSON.stringify({
            icao: '7c5678',
            timestamp: base,
            trace: [
              // Airborne start mid-route between MEL (-37.67, 144.84) and ADL (-34.94, 138.53)
              [0, -36.4, 141.9, 24000, 430, 300, 0, null, { flight: 'VOZ215' }],
              [180, -36.1, 141.2, 26000, 435, 300, 0],
              [360, -35.8, 140.5, 24000, 425, 300, 0],
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      // Anchored vessel (GLBS THALIA, mmsi 538009999, speed 0.1 kt): extended 168h lookback
      // uses valid Open Waters /v1/ ?from=&to= ISO params and returns < 50 m swing jitter -> ANCHORED
      if (
        u.includes('ais.openwaters.io/v1/vessels/538009999/track?') &&
        u.includes('from=') &&
        u.includes('to=')
      ) {
        return new Response(
          JSON.stringify({
            vessel: { name: 'GLBS THALIA', destination: 'PORT LINCOLN' },
            samples: [
              { t: 1_760_000_000, lat: -34.72, lon: 135.87, speed: 0.1 },
              { t: 1_760_000_300, lat: -34.7202, lon: 135.8703, speed: 0.0 },
              { t: 1_760_000_600, lat: -34.7199, lon: 135.8698, speed: 0.1 },
              { t: 1_760_000_900, lat: -34.7201, lon: 135.8701, speed: 0.0 },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      return new Response('{}', { status: 404 });
    },
  });

  const invoke = async (reqUrl) => {
    let body = '';
    const res = {
      statusCode: 200,
      setHeader() {},
      end(chunk) {
        if (chunk) body += String(chunk);
        this.writableEnded = true;
      },
    };
    await mw(
      { method: 'GET', url: reqUrl, headers: { host: '127.0.0.1' } },
      res,
      () => {},
    );
    return { status: res.statusCode, json: JSON.parse(body) };
  };

  // 1. Verify tar1090 adsb.lol current-leg slice drops leg 1 & prioritizes <ORIGIN> DEP (Stage 3.1 Gate 1C) when origin is resolved, or TAKEOFF without origin
  const ac1 = await invoke('/aircraft?icao24=7c1234&origin=ADL&dest=MEL');
  assert.equal(ac1.status, 200);
  assert.equal(ac1.json.source, 'adsb_lol_trace');
  assert.equal(ac1.json.callsign, 'QFA682');
  assert.equal(ac1.json.points.length, 4, 'Prior leg must be sliced off at turnaround/gap');
  assert.equal(ac1.json.points[0].onGround, true);
  assert.equal(ac1.json.originStatus.startsOnGround, true);
  assert.equal(ac1.json.originStatus.labelKind, 'ORIGIN_DEP');
  assert.equal(ac1.json.originStatus.originLabel, 'ADL DEP');
  assert.equal(ac1.json.originStatus.originArc, null);

  const ac1NoOrigin = await invoke('/aircraft?icao24=7c1234');
  assert.equal(ac1NoOrigin.status, 200);
  assert.equal(ac1NoOrigin.json.originStatus.startsOnGround, true);
  assert.equal(ac1NoOrigin.json.originStatus.labelKind, 'TAKEOFF');
  assert.equal(ac1NoOrigin.json.originStatus.originLabel, 'QFA682 TAKEOFF');

  // 2. Verify adsb.lol fallback airborne start -> TRACK START · FL240 + dashed MEL DEP originArc
  const ac2 = await invoke('/aircraft?icao24=7c5678&origin=MEL&dest=ADL');
  assert.equal(ac2.status, 200);
  assert.equal(ac2.json.source, 'adsb_lol_trace');
  assert.equal(ac2.json.callsign, 'VOZ215');
  assert.equal(ac2.json.originStatus.startsOnGround, false);
  assert.equal(ac2.json.originStatus.labelKind, 'TRACK_START');
  assert.match(ac2.json.originStatus.originLabel, /VOZ215 TRACK START · FL240/);
  assert.ok(ac2.json.originStatus.originArc, 'Expected dashed departure-airport originArc');
  assert.equal(ac2.json.originStatus.originArc.fromCode, 'MEL');
  assert.equal(ac2.json.originStatus.originArc.label, 'MEL DEP');
  assert.ok(ac2.json.originStatus.originArc.distanceKm > 100);

  // Also verify pure client classifier & OurAirports lookup
  const melAirport = resolveAirportByCode('MEL');
  assert.ok(melAirport && melAirport.iata === 'MEL');
  const lowAirborne = classifyAircraftOrigin(
    [{ t: 100, lat: -35.2, lon: 139.2, altMeters: 1200 }],
    { callsign: 'RXA402', originAirport: melAirport },
  );
  assert.equal(lowAirborne.labelKind, 'TRACK_START');
  assert.match(lowAirborne.originLabel, /RXA402 TRACK START · \d+ ft/);
  assert.equal(lowAirborne.originArc.label, 'MEL DEP');

  // Verify pure sliceCurrentFlightLeg splits on > 25 min gap even without ground flag
  const splitGap = sliceCurrentFlightLeg([
    { t: 1000, lat: -34.9, lon: 138.5, altMeters: 8000 },
    { t: 3000, lat: -35.1, lon: 139.0, altMeters: 8500 }, // 2000s > 1500s gap
    { t: 3120, lat: -35.3, lon: 139.3, altMeters: 8600 },
  ]);
  assert.equal(splitGap.length, 2);
  assert.equal(splitGap[0].t, 3000);

  // 3. Verify anchored vessel 72h-168h lookback & strict zero-wake suppression -> ANCHORED
  const ves = await invoke('/vessel?mmsi=538009999&speed=0.1');
  assert.equal(ves.status, 200);
  assert.equal(ves.json.lookbackHours, 168);
  assert.equal(ves.json.isAnchored, true);
  assert.equal(ves.json.anchoredSuppressed, true);
  assert.equal(ves.json.statusBadge, 'ANCHORED');
  assert.ok(ves.json.totalDisplacementMeters < 300);
  assert.equal(ves.json.points.length, 0, 'Anchored jitter spike polyline must be cleared to empty');
  assert.ok(
    fetchLog.some(
      (u) =>
        u.includes('/vessels/538009999/track?') &&
        u.includes('from=') &&
        u.includes('to='),
    ),
    'Anchored vessel must query extended 168h Open Waters window using valid from/to params',
  );

  // Verify genuine moving approach into anchorage (>= 4 consecutive fixes >= 4.0 kt covering >= 5.0 km within 6h)
  // is preserved while dropping trailing low-speed anchor swings
  const mixedApproach = filterVesselAnchorJitter(
    [
      { t: 1000, lat: -34.81, lon: 135.95, speed: 10.5 },
      { t: 1300, lat: -34.785, lon: 135.925, speed: 9.8 },
      { t: 1600, lat: -34.76, lon: 135.90, speed: 8.4 },
      { t: 1900, lat: -34.745, lon: 135.885, speed: 6.2 },
      { t: 2200, lat: -34.72, lon: 135.87, speed: 0.2 },
      { t: 2500, lat: -34.7201, lon: 135.8701, speed: 0.1 }, // anchor swing jitter dropped
      { t: 2800, lat: -34.7199, lon: 135.8699, speed: 0.0 }, // anchor swing jitter dropped
    ],
    0.0,
    { nowSec: 2800 },
  );
  assert.equal(mixedApproach.suppressWakeSpike, false);
  assert.equal(mixedApproach.points.length, 5, 'Inbound >=5km transit preserved + straight hull link, swing jitter removed');

  const clientJitter = filterClientVesselAnchorJitter(
    [
      { t: 1, lat: -34.72, lon: 135.87, speed: 0.1 },
      { t: 2, lat: -34.7202, lon: 135.8702, speed: 0.0 },
    ],
    0.0,
  );
  assert.equal(clientJitter.suppressWakeSpike, true);
  assert.equal(clientJitter.statusBadge, 'ANCHORED');

  // 4. Verify zero-allocation stationary port-berth vessel label decluttering
  const portBerthObjects = [
    { sourceId: 'v-selected', lat: -34.841, lon: 138.501, _labelSpeed: 0.0, skipLabel: false },
    { sourceId: 'v-moored-1', lat: -34.8412, lon: 138.5012, _labelSpeed: 0.0, skipLabel: false },
    { sourceId: 'v-moored-2', lat: -34.8414, lon: 138.5014, _labelSpeed: 0.1, skipLabel: false },
    { sourceId: 'v-moored-3', lat: -34.8415, lon: 138.5015, _labelSpeed: 0.2, skipLabel: false },
    { sourceId: 'v-moving-1', lat: -34.8413, lon: 138.5013, _labelSpeed: 8.4, skipLabel: false },
  ];
  const suppressedCount = declutterStationaryVesselLabels(
    portBerthObjects,
    'v-selected',
    25_000,
  );
  assert.equal(suppressedCount, 2, 'Secondary stationary berth labels in same cell must be suppressed');
  assert.equal(portBerthObjects[0].skipLabel, false, 'Selected vessel never suppressed');
  assert.equal(portBerthObjects[1].skipLabel, false, 'First representative moored vessel stays legible');
  assert.equal(portBerthObjects[2].skipLabel, true, 'Overlapping moored vessel suppressed');
  assert.equal(portBerthObjects[3].skipLabel, true, 'Overlapping moored vessel suppressed');
  assert.equal(portBerthObjects[4].skipLabel, false, 'Moving vessel (>=0.5 kt) always stays legible');

  // 5. Verify live diagnostics probe helper returns all 12 boolean envKeys (zero secrets) & 7 core feeds
  const diagReport = await runLiveFeedDiagnostics({
    currentEnv: {
      GEMINI_API_KEY: 'super-secret-gemini-val',
      OLIV_ACCESS_KEY: 'super-secret-passcode-val',
      OPENSKY_CLIENT_ID: 'super-secret-os-id',
      OPENSKY_CLIENT_SECRET: 'super-secret-os-sec',
      TOMTOM_API_KEY: 'super-secret-tomtom-key',
      UPSTASH_REDIS_REST_URL: 'https://secret-upstash.example.com',
      UPSTASH_REDIS_REST_TOKEN: 'super-secret-upstash-tok',
    },
    fetchImpl: async () => new Response('{"ok":true}', { status: 200 }),
    allowNetwork: true,
  });
  const diagSerialized = JSON.stringify(diagReport);
  assert.equal(diagSerialized.includes('super-secret'), false, 'Zero secret leakage permitted');
  assert.equal(Object.keys(diagReport.envKeys).length, 12);
  for (const key of CLOUDRUN_DIAGNOSTIC_KEYS) {
    assert.equal(typeof diagReport.envKeys[key], 'boolean', `${key} must be boolean`);
  }
  assert.equal(diagReport.feeds.length, 7);
  assert.ok(diagReport.feeds.every((f) => f.reachable && typeof f.latencyMs === 'number'));
});

/* ============================================================================
 * GATE 3–5: PRODUCTION CLOUD RUN + HEADLESS CHROME (390x844 & 1440x900)
 * ============================================================================ */

test('Stage 3.0.2 Gate 3–5: Production Cloud Run + Headless Chrome 390x844 & 1440x900 interactive 3D stress dossier, scroll seal, NearFarScalar, diagnostics, leaderboard, Void Pending & DHV word-wrap', async (t) => {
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

  const accessKey = 'oliv-stage302-dryrun-key-777';
  const runtimeEnv = {
    NODE_ENV: 'production',
    OLIV_STATELESS_NO_CACHE: '1',
    OLIV_ACCESS_KEY: accessKey,
    GEMINI_API_KEY: 'secret-gemini-302-val',
    CESIUM_ION_TOKEN: 'secret-ion-302-val',
    OPENSKY_CLIENT_ID: 'secret-os-id-302',
    OPENSKY_CLIENT_SECRET: 'secret-os-sec-302',
    OPENWATERS_API_KEY: 'secret-ow-key-302',
    FIRMS_MAP_KEY: 'secret-firms-302',
    TOMTOM_API_KEY: 'secret-tomtom-302',
  };

  const mockFetch = async (url) => {
    const u = String(url);
    if (u.includes('globe.adsb.lol/data/traces/78/trace_recent_7c5678.json')) {
      return new Response(
        JSON.stringify({
          icao: '7c5678',
          timestamp: 1_760_010_000,
          trace: [
            [0, -36.4, 141.9, 24000, 430, 300, 0, null, { flight: 'VOZ215' }],
            [180, -36.1, 141.2, 26000, 435, 300, 0],
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (
      u.includes('ais.openwaters.io/v1/vessels/538009999/track?') &&
      u.includes('from=') &&
      u.includes('to=')
    ) {
      return new Response(
        JSON.stringify({
          vessel: { name: 'GLBS THALIA', destination: 'PORT LINCOLN' },
          samples: [
            { t: 1_760_000_000, lat: -34.72, lon: 135.87, speed: 0.1 },
            { t: 1_760_000_300, lat: -34.7201, lon: 135.8701, speed: 0.0 },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (
      u.includes('opendata.adsb.fi') ||
      u.includes('adsb.lol') ||
      u.includes('adsbdb.com') ||
      u.includes('globe.adsb.fi') ||
      u.includes('opensky-network.org') ||
      u.includes('ais.openwaters.io') ||
      u.includes('tomtom.com') ||
      u.includes('usgs.gov') ||
      u.includes('noaa.gov')
    ) {
      return new Response(JSON.stringify({ ok: true, access_token: 'tok', expires_in: 1800 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const server = createCloudRunServer({
    distDir: DIST_DIR,
    env: () => runtimeEnv,
    fetchImpl: mockFetch,
    includeProviders: true,
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  t.after(() => new Promise((resolve) => server.close(() => resolve())));

  // Unauthenticated 401 gate on /api/oliv/diagnostics/ping
  const unauthDiag = await fetch(`${baseUrl}/api/oliv/diagnostics/ping`);
  assert.equal(unauthDiag.status, 401, 'Unauthenticated /api/oliv/diagnostics/ping must return 401');

  // Authenticate via POST /oliv-auth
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
  const rawCookie = loginRes.headers.get('set-cookie');
  const cookiePair = rawCookie.split(';')[0];
  const authedHeaders = {
    Cookie: cookiePair,
    Origin: baseUrl,
    Referer: `${baseUrl}/`,
    Accept: 'application/json',
  };

  // Verify /api/oliv/chronos/health & /api/oliv/diagnostics/ping expose 12 booleans with zero secrets
  const healthRes = await fetch(`${baseUrl}/api/oliv/chronos/health`, {
    headers: authedHeaders,
  });
  assert.equal(healthRes.status, 200);
  const healthBody = await healthRes.text();
  assert.equal(healthBody.includes('secret-'), false);
  const healthJson = JSON.parse(healthBody);
  assert.equal(Object.keys(healthJson.envKeys).length, 12);
  assert.equal(healthJson.envKeys.GEMINI_API_KEY, true);
  assert.equal(healthJson.envKeys.UPSTASH_REDIS_REST_URL, false);

  const pingRes = await fetch(`${baseUrl}/api/oliv/diagnostics/ping?live=1`, {
    headers: authedHeaders,
  });
  assert.equal(pingRes.status, 200);
  const pingBody = await pingRes.text();
  assert.equal(pingBody.includes('secret-'), false);
  const pingJson = JSON.parse(pingBody);
  assert.equal(pingJson.feeds.length, 7);
  assert.equal(Object.keys(pingJson.envKeys).length, 12);

  // Launch headless Chrome at 390x844 mobile viewport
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
  });

  await page.goto(`${baseUrl}/`, {
    waitUntil: 'domcontentloaded',
    timeout: 25_000,
  });
  await page.waitForFunction(
    () =>
      Boolean(
        window.olivChronosStudio &&
          window.olivDiagnostics &&
          window.olivPinsManager &&
          window.olivCraftTrails,
      ),
    { timeout: 15_000 },
  );

  // 1. Closed-boot check: zero open modals/dossiers, zero HUD overlaps
  const closedBoot = await page.evaluate(() => {
    const r = (sel) => {
      const el = document.querySelector(sel);
      if (!el || el.hidden) return null;
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden') return null;
      const b = el.getBoundingClientRect();
      return {
        top: Math.round(b.top),
        left: Math.round(b.left),
        right: Math.round(b.right),
        bottom: Math.round(b.bottom),
        width: Math.round(b.width),
        height: Math.round(b.height),
      };
    };
    const dossier = document.getElementById('oliv-stress-dossier-card');
    const diag = document.getElementById('oliv-diagnostics-modal');
    return {
      studioOpen: window.olivChronosStudio.isOpen(),
      dossierHidden: !dossier || dossier.hidden,
      diagHidden: !diag || diag.hidden,
      titleRect: r('#title-bar'),
      topActionsRect: r('#top-center-actions'),
      bottomTabsRect: r('#mobile-tab-bar'),
    };
  });
  assert.equal(closedBoot.studioOpen, false);
  assert.equal(closedBoot.dossierHidden, true);
  assert.equal(closedBoot.diagHidden, true);
  assert.equal(
    rectsOverlap(closedBoot.titleRect, closedBoot.topActionsRect, 2),
    false,
    'Closed-boot HUD title bar and top-center actions must not overlap',
  );

  // 2. Interactive 3D CSEP-532 Stress-Tile Picking + Floating Stress Dossier Card + 1-Tap Lock
  const dossierAudit = await page.evaluate(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const bridge = window.__olivRenderBridge;
    let picked = false;
    if (bridge?.syncChronosOverlays && bridge?.pickChronosCellById) {
      bridge.syncChronosOverlays({
        stressCells: [
          {
            cellKey: '2083',
            lat: 52.5,
            lon: 157.5,
            tier: 'WARNING',
            riGain: 4.14,
            bValue: 0.782,
            etasScore: 2.341,
            regionName: 'Kamchatka Trench',
            infra: {
              cables: 3,
              dams: 1,
              datacenters: 2,
              military: 4,
              zoneLabel: 'Cell + Coastal Zone',
            },
          },
          {
            cellKey: '2084',
            lat: 52.5,
            lon: 162.5,
            tier: 'WARNING',
            riGain: 4.14,
            bValue: 0.815,
            etasScore: 1.984,
            regionName: 'Kamchatka Trench',
            infra: {
              cables: 2,
              dams: 0,
              datacenters: 1,
              military: 2,
              zoneLabel: 'Cell + Coastal Zone',
            },
          },
        ],
        arcs: [],
      });
      picked = bridge.pickChronosCellById('oliv-chronos-region-0');
    } else {
      picked = window.olivChronosStudio.openStressDossier({
        kind: 'region',
        cell: {
          cellKey: '2083',
          lat: 52.5,
          lon: 157.5,
          tier: 'WARNING',
          riGain: 4.14,
          bValue: 0.782,
          etasScore: 2.341,
          regionName: 'Kamchatka Trench',
          infra: {
            cables: 3,
            dams: 1,
            datacenters: 2,
            military: 4,
            zoneLabel: 'Cell + Coastal Zone',
          },
        },
        region: {
          regionName: 'Kamchatka Trench',
          cells: [
            {
              cellKey: '2083',
              lat: 52.5,
              lon: 157.5,
              tier: 'WARNING',
              riGain: 4.14,
              bValue: 0.782,
              etasScore: 2.341,
              regionName: 'Kamchatka Trench',
              infra: { cables: 3, dams: 1, datacenters: 2, military: 4 },
            },
            {
              cellKey: '2084',
              lat: 52.5,
              lon: 162.5,
              tier: 'WARNING',
              riGain: 4.14,
              bValue: 0.815,
              etasScore: 1.984,
              regionName: 'Kamchatka Trench',
              infra: { cables: 2, dams: 0, datacenters: 1, military: 2 },
            },
          ],
        },
      });
    }
    await wait(50);

    const card = document.getElementById('oliv-stress-dossier-card');
    const cardRect = card && !card.hidden ? card.getBoundingClientRect() : null;
    const navEl = document.getElementById('mobile-tab-bar');
    const navRect = navEl ? navEl.getBoundingClientRect() : null;
    const pills = document.querySelectorAll('#oliv-dossier-cell-pills button');
    const initialTitle = document.getElementById('oliv-dossier-region-title')?.textContent || '';
    const tierBadge = document.getElementById('oliv-dossier-tier-badge')?.textContent || '';
    const bText = document.getElementById('oliv-dossier-bval')?.textContent || '';
    const etasText = document.getElementById('oliv-dossier-etas')?.textContent || '';
    const infraText = document.getElementById('oliv-dossier-infra')?.textContent || '';

    // Tap second cell selector pill (#2084)
    if (pills[1]) pills[1].click();
    await wait(30);
    const switchedCellKey = card?.dataset?.cellKey || '';
    const switchedB = document.getElementById('oliv-dossier-bval')?.textContent || '';

    // 1-tap Lock to Scriptorium (SHA-256) from floating dossier
    document.getElementById('oliv-dossier-lock')?.click();
    const waitDeadline = Date.now() + 2500;
    while (
      Date.now() < waitDeadline &&
      !(document.getElementById('oliv-hud-toast')?.textContent || '').includes(
        'LOCKED',
      )
    ) {
      await wait(40);
    }
    const toastText = document.getElementById('oliv-hud-toast')?.textContent || '';
    const toastActiveAttr = document.body.getAttribute('data-oliv-toast-active');
    const lockBtnText = document.getElementById('oliv-dossier-lock')?.textContent || '';
    const recordCountAfterLock = window.olivChronosStudio.getScriptoriumRecords().length;

    document.getElementById('oliv-dossier-close')?.click();
    await wait(30);

    return {
      picked: Boolean(picked),
      cardVisible: Boolean(cardRect && cardRect.width > 200),
      cardBottom: cardRect ? Math.round(cardRect.bottom) : 0,
      navTop: navRect ? Math.round(navRect.top) : 844,
      pillCount: pills.length,
      initialTitle,
      tierBadge,
      bText,
      etasText,
      infraText,
      switchedCellKey,
      switchedB,
      toastText,
      toastActiveAttr,
      lockBtnText,
      recordCountAfterLock,
      closedCleanly: Boolean(card?.hidden),
    };
  });

  assert.equal(dossierAudit.picked, true);
  assert.equal(dossierAudit.cardVisible, true);
  assert.ok(
    dossierAudit.cardBottom <= dossierAudit.navTop + 2,
    `Stress Dossier must stay above bottom nav at 390x844 (cardBottom=${dossierAudit.cardBottom}, navTop=${dossierAudit.navTop})`,
  );
  assert.equal(dossierAudit.pillCount, 2);
  assert.equal(dossierAudit.initialTitle, 'Kamchatka Trench');
  assert.equal(dossierAudit.tierBadge, 'WARNING · 4.14x RI Gain');
  assert.equal(dossierAudit.bText, '0.782');
  assert.equal(dossierAudit.etasText, '2.341');
  assert.match(dossierAudit.infraText, /Cell \+ Coastal Zone: 3 submarine cables · 1 dams · 2 data centers · 4 military sites/);
  assert.equal(dossierAudit.switchedCellKey, '2084');
  assert.equal(dossierAudit.switchedB, '0.815');
  assert.match(dossierAudit.toastText, /LOCKED #2084 TO SCRIPTORIUM/);
  assert.equal(dossierAudit.toastActiveAttr, 'true');
  assert.equal(dossierAudit.closedCleanly, true);

  // 3. Single-slot top-left HUD toast + Client Craft Trails (Origin Arc & Anchored Suppression)
  const trailsAndToast = await page.evaluate(async () => {
    // Verify SplitFlap cells CSS suppression & toast mutual exclusion
    const loadingStatus = document.getElementById('global-loading-status');
    const loadingHiddenWhenToastActive = loadingStatus
      ? getComputedStyle(loadingStatus).visibility === 'hidden'
      : true;

    const acState = await window.olivCraftTrails.selectAircraft('7c5678', {
      origin: 'MEL',
      dest: 'ADL',
    });
    const vesState = await window.olivCraftTrails.selectVessel('538009999', {
      label: 'GLBS THALIA',
      speedKt: 0.1,
      livePoint: { lat: -34.72, lon: 135.87, speed: 0.1 },
    });
    return {
      loadingHiddenWhenToastActive,
      acOriginLabel: acState?.originLabel || '',
      acHasOriginArc: Boolean(acState?.hasOriginArc),
      acOriginArcLabel: acState?.originArc?.label || '',
      vesAnchoredOnly: Boolean(vesState?.anchoredOnly),
      vesStatusBadge: vesState?.statusBadge || '',
      vesLookbackHours: vesState?.lookbackHours || 0,
    };
  });
  assert.equal(trailsAndToast.loadingHiddenWhenToastActive, true);
  assert.match(trailsAndToast.acOriginLabel, /VOZ215 TRACK START · FL240/);
  assert.equal(trailsAndToast.acHasOriginArc, true);
  assert.equal(trailsAndToast.acOriginArcLabel, 'MEL DEP');
  assert.equal(trailsAndToast.vesAnchoredOnly, true);
  assert.match(trailsAndToast.vesStatusBadge, /GLBS THALIA · ANCHORED/);
  assert.equal(trailsAndToast.vesLookbackHours, 168);

  // 4. NearFarScalar Marker Scaling + Cluster Tap-to-Zoom + Field Pin Category Chips
  const markerAndPinsAudit = await page.evaluate(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const bridge = window.__olivRenderBridge;
    const scaleCfg = bridge?.getMarkerScaleConfig?.() || null;

    // Seed 2 nearby Field Pins in South Australia & verify cluster zoom + category chip toggle
    if (window.olivVault?.put) {
      await window.olivVault.put('waypoints', {
        id: 'wp-sa-1',
        label: 'Mallala Station',
        lat: -34.4374,
        lon: 138.5099,
        category: 'SA Regional',
        createdAt: new Date().toISOString(),
      });
      await window.olivVault.put('waypoints', {
        id: 'wp-sa-2',
        label: 'Adelaide Plains Node',
        lat: -34.62,
        lon: 138.61,
        category: 'Geology & Resources',
        createdAt: new Date().toISOString(),
      });
    }
    await window.olivPinsManager.refresh();
    await wait(60);

    let clusterPicked = null;
    if (bridge?.pickWaypointClusterById) {
      clusterPicked = bridge.pickWaypointClusterById('oliv-waypoint-cluster-0');
    }

    await window.olivPinsManager.open();
    await wait(60);
    const chip = document.querySelector('.oliv-pin-cat-chip[data-pin-category="SA Regional"]');
    const beforeActive = chip?.getAttribute('data-active');
    const beforeText = chip?.textContent || '';
    const beforeBorderStyle = chip ? getComputedStyle(chip).borderStyle : '';
    chip?.click();
    await wait(60);
    const chipAfter = document.querySelector('.oliv-pin-cat-chip[data-pin-category="SA Regional"]');
    const afterActive = chipAfter?.getAttribute('data-active');
    const afterText = chipAfter?.textContent || '';
    const afterBorderStyle = chipAfter ? getComputedStyle(chipAfter).borderStyle : '';
    const dimmedRow = document.querySelector('.oliv-pin-row[data-waypoint-id="wp-sa-1"]');
    const rowHiddenAttr = dimmedRow?.getAttribute('data-category-hidden');
    window.olivPinsManager.close();

    return {
      scaleCfg,
      clusterPicked,
      beforeActive,
      beforeText,
      beforeBorderStyle,
      afterActive,
      afterText,
      afterBorderStyle,
      rowHiddenAttr,
    };
  });

  if (markerAndPinsAudit.scaleCfg) {
    const sc = markerAndPinsAudit.scaleCfg;
    assert.equal(sc.nearM, 15_000);
    assert.equal(sc.farM, 2_500_000);
    // <= 15 km: 22-26 px; >= 2,500 km: 8-10 px
    assert.ok(sc.gpsBeaconPx >= 22 && sc.gpsBeaconPx <= 26);
    assert.ok(sc.gpsBeaconPx * sc.gpsBeaconFarScale >= 8 && sc.gpsBeaconPx * sc.gpsBeaconFarScale <= 10);
    assert.ok(sc.pinPx >= 22 && sc.pinPx <= 26);
    assert.ok(sc.pinPx * sc.pinFarScale >= 8 && sc.pinPx * sc.pinFarScale <= 10);
    assert.ok(sc.clusterPx >= 22 && sc.clusterPx <= 26);
    assert.ok(sc.clusterPx * sc.clusterFarScale >= 8 && sc.clusterPx * sc.clusterFarScale <= 10);
  }
  if (markerAndPinsAudit.clusterPicked) {
    assert.equal(markerAndPinsAudit.clusterPicked.count, 2);
    assert.ok(
      markerAndPinsAudit.clusterPicked.zoomHeightM > 0 &&
        markerAndPinsAudit.clusterPicked.zoomHeightM < 45_000,
      'Cluster tap zoom height must drop strictly below cluster altitude threshold',
    );
  }
  assert.equal(markerAndPinsAudit.beforeActive, 'true');
  assert.match(markerAndPinsAudit.beforeText, /^● SA Regional/);
  assert.equal(markerAndPinsAudit.beforeBorderStyle, 'solid');
  assert.equal(markerAndPinsAudit.afterActive, 'false');
  assert.match(markerAndPinsAudit.afterText, /^○ SA Regional.*OFF/);
  assert.equal(markerAndPinsAudit.afterBorderStyle, 'dashed');
  assert.equal(markerAndPinsAudit.rowHiddenAttr, 'true');

  // 5. Studio Flex Scroll Seal, QUIET G2+ 2-Tap Guard, Compact 9-Row Leaderboard,
  //    Void Pending Pre-Window Guard, DHV-01..09 Zero Mid-Word Breaks & Diagnostics Modal
  const studioAndDiagAudit = await page.evaluate(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    await window.olivChronosStudio.open('ophis');
    await wait(120);

    // Verify Flex Scroll Seal: scroll .ocs-body down and verify .ocs-body clips strictly below .ocs-sticky-top
    // AND textarea resize is disabled so no `//` resize handle peeks beneath the cyan tab underline
    const stickyTop = document.getElementById('oliv-chronos-sticky-top');
    const bodyEl = document.querySelector('#oliv-chronos-studio .ocs-body');
    const textarea = document.getElementById('oliv-oph-dates');
    bodyEl.scrollTop = 140;
    await wait(40);
    const waitUntil = async (fn, timeoutMs = 3000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const res = fn();
        if (res) return res;
        await wait(30);
      }
      return fn();
    };
    const stickyRect = stickyTop.getBoundingClientRect();
    const bodyRect = bodyEl.getBoundingClientRect();
    const bodyStyle = getComputedStyle(bodyEl);
    const taResize = getComputedStyle(textarea).resize;

    // Tab 3: verify QUIET G2+ button is muted secondary + requires 2 taps
    window.olivChronosStudio.switchTab('radar');
    const g2Btn = await waitUntil(
      () => document.getElementById('oliv-radar-lock-g2'),
      4000,
    );
    const g2InitialText = g2Btn?.textContent || '';
    const g2IsMuted = g2Btn?.classList?.contains('ocs-btn-muted') || false;
    const countBeforeG2 = window.olivChronosStudio.getScriptoriumRecords().length;
    g2Btn?.click();
    await wait(50);
    const countAfterTap1 = window.olivChronosStudio.getScriptoriumRecords().length;
    const armedAfterTap1 = g2Btn?.dataset?.confirmArmed || '';
    g2Btn?.click();
    await waitUntil(
      () =>
        window.olivChronosStudio.getScriptoriumRecords().length >=
        countBeforeG2 + 1,
      2000,
    );
    const countAfterTap2 = window.olivChronosStudio.getScriptoriumRecords().length;

    // Tab 4: verify compact 9-row table, reactive ENG_07 Pend count from Dossier Lock,
    // Void Pending pre-window guard, and zero mid-word breaks across DHV-01..09
    window.olivChronosStudio.switchTab('scriptorium');
    await waitUntil(
      () =>
        document.querySelectorAll('#oliv-scr-leaderboard table tbody tr')
          .length === 9,
      2000,
    );

    const lbTableRows = document.querySelectorAll('#oliv-scr-leaderboard table tbody tr').length;
    const lbHeaders = Array.from(
      document.querySelectorAll('#oliv-scr-leaderboard table thead th'),
    ).map((th) => th.textContent.trim());
    const eng07PendBeforeVoid = document.querySelector(
      '#oliv-scr-leaderboard td[data-lb-pending="ENG_07_CSEP532_SEISMIC_ETAS_BDROP_LAIC"]',
    )?.textContent;

    // Find the pending ENG_07 record locked from the 3D Dossier Card & void it (targetWindowStart is +72h in future!)
    const recordsBefore = window.olivChronosStudio.getScriptoriumRecords();
    const eng07Rec = recordsBefore.find(
      (r) =>
        r.engineId === 'ENG_07_CSEP532_SEISMIC_ETAS_BDROP_LAIC' &&
        r.outcome === 'PENDING',
    );
    const voidBtnBefore = eng07Rec
      ? document.querySelector(`#oliv-scr-ledger button[data-void-id="${eng07Rec.id}"]`)
      : null;
    const voidEnabledBefore = voidBtnBefore ? !voidBtnBefore.disabled : false;
    voidBtnBefore?.click();
    await waitUntil(
      () =>
        document.querySelector(
          '#oliv-scr-leaderboard td[data-lb-pending="ENG_07_CSEP532_SEISMIC_ETAS_BDROP_LAIC"]',
        )?.textContent === '0',
      2000,
    );

    const eng07PendAfterVoid = document.querySelector(
      '#oliv-scr-leaderboard td[data-lb-pending="ENG_07_CSEP532_SEISMIC_ETAS_BDROP_LAIC"]',
    )?.textContent;
    const voidBtnAfter = eng07Rec
      ? document.querySelector(`#oliv-scr-ledger button[data-void-id="${eng07Rec.id}"]`)
      : null;
    const voidDisabledAfter = voidBtnAfter ? voidBtnAfter.disabled : false;

    // Verify canVoidForecast strictly refuses past targetWindowStart AND graded HIT records
    const pastWindowCanVoid = window.olivChronosStudio.canVoidForecast({
      outcome: 'PENDING',
      targetWindowStart: new Date(Date.now() - 60_000).toISOString(),
    });
    const gradedCanVoid = window.olivChronosStudio.canVoidForecast({
      outcome: 'HIT',
      targetWindowStart: new Date(Date.now() + 86_400_000).toISOString(),
    });

    // Verify DHV-01..09 clean human titles & zero mid-word breaks at 390x844
    const dhvTitles = Array.from(document.querySelectorAll('#oliv-necro-list .ocs-dhv-title')).map(
      (n) => ({
        text: n.textContent.trim(),
        wordBreak: getComputedStyle(n).wordBreak,
        overflowWrap: getComputedStyle(n).overflowWrap,
        scrollW: Math.round(n.scrollWidth),
        clientW: Math.round(n.clientWidth),
      }),
    );
    const dhvCodes = Array.from(document.querySelectorAll('#oliv-necro-list .ocs-dhv-code')).map(
      (n) => ({
        text: n.textContent.trim(),
        wordBreak: getComputedStyle(n).wordBreak,
        overflowWrap: getComputedStyle(n).overflowWrap,
        hasWbr: n.querySelectorAll('wbr').length > 0,
      }),
    );
    const tab4Overflow = bodyEl.scrollWidth <= bodyEl.clientWidth + 1;

    // Launch Provider & Feed Diagnostics from Tab 4 compact Diagnostics button
    document.getElementById('oliv-scr-diagnostics-btn')?.click();
    await waitUntil(
      () =>
        document.querySelectorAll('#oliv-diag-keys-grid .odm-key-row')
          .length === 12,
      3000,
    );
    const diagModal = document.getElementById('oliv-diagnostics-modal');
    const diagVisible = Boolean(diagModal && !diagModal.hidden);
    const diagKeyCount = document.querySelectorAll('#oliv-diag-keys-grid .odm-key-row').length;
    const diagTextBeforePing = diagModal?.textContent || '';
    document.getElementById('oliv-diag-run-ping')?.click();
    await waitUntil(
      () =>
        document.querySelectorAll('#oliv-diag-feed-list .odm-feed-row')
          .length === 7,
      4000,
    );
    const diagFeedRows = document.querySelectorAll('#oliv-diag-feed-list .odm-feed-row').length;
    const diagTextAfterPing = diagModal?.textContent || '';
    window.olivDiagnostics.close();
    window.olivChronosStudio.close();

    return {
      stickyBottom: Math.round(stickyRect.bottom),
      bodyTop: Math.round(bodyRect.top),
      bodyOverflowY: bodyStyle.overflowY,
      taResize,
      g2InitialText,
      g2IsMuted,
      countBeforeG2,
      countAfterTap1,
      armedAfterTap1,
      countAfterTap2,
      lbTableRows,
      lbHeaders,
      eng07PendBeforeVoid,
      eng07PendAfterVoid,
      voidEnabledBefore,
      voidDisabledAfter,
      pastWindowCanVoid,
      gradedCanVoid,
      dhvTitles,
      dhvCodes,
      tab4Overflow,
      diagVisible,
      diagKeyCount,
      diagFeedRows,
      diagSecretLeak:
        diagTextBeforePing.includes('secret-') || diagTextAfterPing.includes('secret-'),
      diagHasConfiguredPill: diagTextBeforePing.includes('CONFIGURED'),
      diagHasMissingPill: diagTextBeforePing.includes('MISSING_ENV'),
    };
  });

  // Flex scroll seal assertions
  assert.ok(
    studioAndDiagAudit.bodyTop >= studioAndDiagAudit.stickyBottom - 1,
    `Scroll body must sit strictly below flex header+tabs (bodyTop=${studioAndDiagAudit.bodyTop}, stickyBottom=${studioAndDiagAudit.stickyBottom})`,
  );
  assert.equal(studioAndDiagAudit.bodyOverflowY, 'auto');
  assert.equal(studioAndDiagAudit.taResize, 'none');

  // QUIET G2+ 2-tap guard
  assert.equal(studioAndDiagAudit.g2IsMuted, true);
  assert.match(studioAndDiagAudit.g2InitialText, /G2\+ Quiet \(0\.\d{2}\) — Lock Baseline Check/);
  assert.equal(studioAndDiagAudit.countAfterTap1, studioAndDiagAudit.countBeforeG2, 'First tap on QUIET G2+ must only arm confirmation');
  assert.equal(studioAndDiagAudit.armedAfterTap1, 'true');
  assert.equal(studioAndDiagAudit.countAfterTap2, studioAndDiagAudit.countBeforeG2 + 1, 'Second tap confirms baseline lock');

  // Compact 9-row responsive leaderboard table & reactive Void Pending guard
  assert.equal(studioAndDiagAudit.lbTableRows, 9);
  assert.deepEqual(studioAndDiagAudit.lbHeaders, [
    'Engine',
    'Pend',
    'W-L-P',
    'CLV%',
    'M_t',
    'State',
  ]);
  assert.equal(studioAndDiagAudit.eng07PendBeforeVoid, '1');
  assert.equal(studioAndDiagAudit.voidEnabledBefore, true);
  assert.equal(studioAndDiagAudit.eng07PendAfterVoid, '0');
  assert.equal(studioAndDiagAudit.voidDisabledAfter, true);
  assert.equal(studioAndDiagAudit.pastWindowCanVoid, false);
  assert.equal(studioAndDiagAudit.gradedCanVoid, false);

  // DHV-01..09 human headings & zero mid-word chops at 390x844
  assert.equal(studioAndDiagAudit.dhvTitles.length, 9);
  assert.equal(studioAndDiagAudit.dhvTitles[0].text, 'DHV-01 · Daily MLB Standalone Moneyline');
  assert.equal(studioAndDiagAudit.dhvTitles[3].text, 'DHV-04 · Nelson 8-Planet Aspects');
  assert.equal(studioAndDiagAudit.dhvTitles[8].text, 'DHV-09 · Corrupted Overround Data Guard');
  for (const tRow of studioAndDiagAudit.dhvTitles) {
    assert.equal(tRow.wordBreak, 'normal');
    assert.equal(tRow.overflowWrap, 'break-word');
    assert.ok(tRow.scrollW <= tRow.clientW + 1, `DHV title overflowed at 390px: ${tRow.text}`);
  }
  for (const cRow of studioAndDiagAudit.dhvCodes) {
    assert.equal(cRow.wordBreak, 'normal');
    assert.equal(cRow.overflowWrap, 'break-word');
    assert.equal(cRow.hasWbr, true, `Monospace code subtitle must wrap only at _ boundaries: ${cRow.text}`);
  }
  assert.equal(studioAndDiagAudit.tab4Overflow, true, 'Tab 4 must have zero horizontal overflow at 390x844');

  // In-App Provider & Feed Diagnostics modal (12 boolean flags, 7 live feed probes, zero secrets)
  assert.equal(studioAndDiagAudit.diagVisible, true);
  assert.equal(studioAndDiagAudit.diagKeyCount, 12);
  assert.equal(studioAndDiagAudit.diagFeedRows, 7);
  assert.equal(studioAndDiagAudit.diagSecretLeak, false);
  assert.equal(studioAndDiagAudit.diagHasConfiguredPill, true);
  assert.equal(studioAndDiagAudit.diagHasMissingPill, true);

  // 6. Desktop 1440x900 check: Sovereign Command menu has Provider & Feed Diagnostics & zero regressions
  await page.setViewport({
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false,
  });
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 25_000 });
  await page.waitForFunction(
    () =>
      Boolean(
        window.olivChronosStudio &&
          window.olivDiagnostics &&
          document.getElementById('oliv-crest-menu-trigger'),
      ),
    { timeout: 15_000 },
  );
  const desktopCheck = await page.evaluate(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    document.getElementById('oliv-crest-menu-trigger')?.click();
    await wait(60);
    const diagMenuItem = document.getElementById('oliv-menu-diagnostics');
    const menuVisible = Boolean(
      diagMenuItem && !document.getElementById('oliv-crest-menu')?.hidden,
    );
    diagMenuItem?.click();
    await wait(120);
    const modalOpen = window.olivDiagnostics.isOpen();
    window.olivDiagnostics.close();
    return {
      menuVisible,
      diagMenuLabel: diagMenuItem?.textContent || '',
      modalOpen,
    };
  });
  assert.equal(desktopCheck.menuVisible, true);
  assert.match(desktopCheck.diagMenuLabel, /Provider & Feed Diagnostics/);
  assert.equal(desktopCheck.modalOpen, true);
});
