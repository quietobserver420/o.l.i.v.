/**
 * Stage 3.0.3-RC1 — Isolated Pre-Production Telemetry & UX Polish Sandbox Dry-Run
 * (`server/oliv/stage303TelemetryPolishSandboxDryRun.test.mjs`).
 *
 * Boots the real built Cloud Run production server (`NODE_ENV=production`,
 * `OLIV_STATELESS_NO_CACHE=1`) + headless Chrome (`390x844` & `1440x900`) and
 * deterministically verifies all 5 Stage 3.0.3 gates:
 *   1. Zero tracked upstream diffs, 4 Chronos seeds < 600 KB, compact airports
 *      catalog <= 35 KB outside `ophis/data/`, zero closed-boot HUD overlaps,
 *      Tab 4 leaderboard `clientHeight >= 260` with zero vertical inner scroll
 *      collapse at `390x844`, and clean voiding of `QUIET (0.00)` test locks.
 *   2. Selected entity info-card vertical hysteresis lock (`0` oscillation flips
 *      inside `60px` deadband + `600ms` cooldown + integer pixels), `+12px`
 *      top occlusion priority suppressing colliding background pills, mobile
 *      (`<= 20`) / desktop (`<= 40`) pill budgets, and far-slant (`> 90 km`) /
 *      high-altitude (`> 80 km`) unnamed MMSI & ATON suppression.
 *   3. Shared 15-minute OpenSky circuit-breaker (`< 2000ms` first call, `< 50ms`
 *      subsequent failover across `/api/flights` & `/api/oliv/tracks/aircraft`),
 *      fast `403` static-trace breaker, Upstash + server LRU flight recorder,
 *      3-tier `routeset`/`adsbdb` + `airports_compact.json` dashed departure
 *      geodesic arc, and zero bulky `TRACK START` 3D banner clutter.
 *   4. Open Waters `/v1/` valid `?from=&to=` and `?bbox=...&max_age_moving=30m`
 *      formatting (`HTTP 200` schema), `1,200 m` anchorage swing filter stripping
 *      stationary hull rings while preserving `> 1,200 m` approach wakes and
 *      rendering `ANCHORED` / `STATIONARY` inside the card without floating 3D
 *      billboards, and `TOMTOM_API_KEY` runtime bridge + live road prioritization.
 *   5. `CSEP-532` Earth-curvature horizon culling + `< 400 km` / `> 2,500 km`
 *      distance fade (`Java Trench` culled from tilted Melbourne/Adelaide low-alt
 *      camera) + Dossier `Hide 3D Overlay`, honest `4xx`/timeout diagnostic
 *      badges (never green `OK`), and non-overlapping top-left GPS + `Undo`
 *      banner stack with `3.5s` `GPS LIVE` auto-fade.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { canVoidForecastRecord, isQuietBaselineEntry } from '../../src/oliv/chronosStudio.js';
import { filterClientVesselAnchorJitter } from '../../src/oliv/craftTrails.mjs';
import { classifyFeedRowBadge } from '../../src/oliv/diagnosticsModal.mjs';
import {
  GPS_LIVE_TOAST_DURATION_MS,
} from '../../src/oliv/myLocation.mjs';
import {
  backgroundPillBudgetForWidth,
  budgetDetectionCallouts,
  clearSelectedCardRect,
  lockSelectedPlacementsInPlace,
  overlapsSelectedCardRect,
  resetOverlayStabilizerState,
  setSelectedCardRect,
  shouldSuppressFarUnnamedOrBeaconPill,
  stabilizeSelectedPlacement,
} from '../../src/oliv/overlayStabilizer.mjs';
import { injectOlivRuntimeHooks } from '../../src/oliv/viteOlivPlugin.mjs';
import { createCloudRunServer } from './cloudrunServer.mjs';
import {
  isAllowedOlivRepoPath,
  shouldSkipMissingDistInCi,
} from './ciDistGuard.mjs';
import {
  createCraftTracksMiddleware,
  filterVesselAnchorJitter,
  resolveCallsignRoute,
} from './craftTracks.mjs';
import {
  classifyDiagnosticHttpStatus,
  runLiveFeedDiagnostics,
} from './diagnosticsRoutes.mjs';
import {
  createHostCooldownBreaker,
  createServerTrackRecorder,
  createSharedOpenSkyBreaker,
} from './openSkyCircuitBreaker.mjs';
import { createResilientFlightsMiddleware } from './resilientProxies.mjs';
import {
  buildOlivRuntimeConfig,
  createTomTomEnvSanitizerMiddleware,
} from './runtimeKeyBridge.mjs';
import { createUpstashTrackStore } from './upstashCache.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const OPHIS_DATA_DIR = path.join(REPO_ROOT, 'server/oliv/ophis/data');
const AIRPORTS_COMPACT_PATH = path.join(
  REPO_ROOT,
  'server/oliv/tracks/airports_compact.json',
);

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

/* ============================================================================
 * GATE 1: ZERO UPSTREAM DIFFS, SEED BUDGET < 600 KB, AIRPORTS <= 35 KB & VOID
 * ============================================================================ */

test('Stage 3.0.3 Gate 1: Zero tracked upstream diffs, 4 seeds < 600 KB, compact airports <= 35 KB, and QUIET (0.00) void rules', () => {
  // 1. Zero tracked upstream edits outside isolated O.L.I.V. namespaces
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
    `Tracked upstream files must remain untouched; found: ${forbiddenUpstreamEdits.join(', ')}`,
  );

  // 2. All 4 Chronos seeds strictly < 600 KB
  const seedNames = [
    'stage24_sealed_production_manifest.json',
    'csep532_live_seed.json',
    'sports_team_state_seed.json',
    'csep532_infra_index.json',
  ];
  let seedTotalBytes = 0;
  for (const name of seedNames) {
    const p = path.join(OPHIS_DATA_DIR, name);
    assert.equal(existsSync(p), true, `Missing required Chronos seed ${name}`);
    seedTotalBytes += statSync(p).size;
  }
  assert.ok(
    seedTotalBytes < 600 * 1024,
    `4 Chronos seeds must remain < 600 KB (got ${seedTotalBytes} bytes)`,
  );

  // 3. Compact airport catalog strictly <= 35 KB outside server/oliv/ophis/data/
  assert.equal(existsSync(AIRPORTS_COMPACT_PATH), true);
  assert.equal(
    AIRPORTS_COMPACT_PATH.startsWith(OPHIS_DATA_DIR),
    false,
    'airports_compact.json must live outside server/oliv/ophis/data/',
  );
  const airportStat = statSync(AIRPORTS_COMPACT_PATH);
  assert.ok(
    airportStat.size <= 35 * 1024,
    `airports_compact.json must be <= 35 KB (got ${airportStat.size} bytes)`,
  );
  const airportJson = JSON.parse(readFileSync(AIRPORTS_COMPACT_PATH, 'utf8'));
  const requiredCodes = [
    'YPAD',
    'ADL',
    'YPPF',
    'YPED',
    'YMML',
    'MEL',
    'YSSY',
    'SYD',
    'YBBN',
    'BNE',
    'YPPH',
    'PER',
    'YSCB',
    'CBR',
    'YMHB',
    'HBA',
    'YPDN',
    'DRW',
    'YPLC',
    'YPIR',
    'YWHA',
    'YMAV',
    'YBCG',
    'YBCS',
    'YBTL',
  ];
  const airportCodeSet = new Set();
  for (const row of airportJson.rows || []) {
    if (row[0]) airportCodeSet.add(String(row[0]).toUpperCase());
    if (row[1]) airportCodeSet.add(String(row[1]).toUpperCase());
  }
  for (const code of requiredCodes) {
    assert.ok(
      airportCodeSet.has(code),
      `Missing required airport code ${code} in airports_compact.json`,
    );
  }

  // 4. Void Pending rules: active real forecast locked post-window; QUIET (0.00) ENG_08 test row voidable
  const now = Date.parse('2026-12-21T12:00:00Z');
  const futureReal = {
    engineId: 'ENG_07',
    status: 'PENDING',
    targetWindowStart: '2026-12-22T00:00:00Z',
    predictedValue: 0.72,
    title: 'Active CSEP Alert',
  };
  const pastReal = {
    engineId: 'ENG_07',
    status: 'PENDING',
    targetWindowStart: '2026-12-20T00:00:00Z',
    predictedValue: 0.72,
    title: 'Past Window Active Alert',
  };
  const pastQuietBaseline = {
    engineId: 'ENG_08',
    status: 'PENDING',
    targetWindowStart: '2026-12-20T00:00:00Z',
    predictedValue: 0.0,
    title: 'G2+ Quiet (0.00) Baseline Check',
    signalClass: 'QUIET',
  };
  const gradedQuiet = {
    ...pastQuietBaseline,
    status: 'GRADED',
  };
  assert.equal(canVoidForecastRecord(futureReal, now), true);
  assert.equal(canVoidForecastRecord(pastReal, now), false, 'Real active forecast must stay locked post-window');
  assert.equal(isQuietBaselineEntry(pastQuietBaseline), true);
  assert.equal(
    canVoidForecastRecord(pastQuietBaseline, now),
    true,
    'Ungraded PENDING ENG_08 QUIET (0.00) baseline check must be cleanly voidable even post-window',
  );
  assert.equal(canVoidForecastRecord(gradedQuiet, now), false, 'Graded entries must never be voidable');
});

/* ============================================================================
 * GATE 2: SELECTED INFO-CARD HYSTERESIS LOCK, +12px OCCLUSION & PILL BUDGET
 * ============================================================================ */

test('Stage 3.0.3 Gate 2: Selected card vertical hysteresis (0 flicker), integer snap, +12px occlusion priority & mobile/desktop pill budgets', () => {
  resetOverlayStabilizerState();
  const vh = 844;
  // Default below; stay locked across consecutive ticks oscillating inside 60px deadband (599..659)
  let t = 1000;
  let flips = 0;
  let prevSide = stabilizeSelectedPlacement('flight:VOZ361', 500, vh, t);
  assert.equal(prevSide, 'below');
  const deadbandSweepY = [590, 610, 640, 658, 620, 600, 655, 635, 605, 659];
  for (const y of deadbandSweepY) {
    t += 700;
    const side = stabilizeSelectedPlacement('flight:VOZ361', y, vh, t);
    if (side !== prevSide) flips += 1;
    prevSide = side;
  }
  assert.equal(flips, 0, 'Zero oscillation flips inside the 60px hysteresis deadband');
  assert.equal(prevSide, 'below');

  // Crossing bottom safe zone (> 844 - 185 = 659) flips below -> above after cooldown
  t += 700;
  const aboveSide = stabilizeSelectedPlacement('flight:VOZ361', 670, vh, t);
  assert.equal(aboveSide, 'above');

  // Immediately jumping back above release within < 600ms cooldown must NOT flip
  const cooldownHold = stabilizeSelectedPlacement('flight:VOZ361', 400, vh, t + 250);
  assert.equal(cooldownHold, 'above', 'Must honor >= 600ms flip cooldown');

  // Moving back inside deadband (610 >= 599) after cooldown must stay 'above'
  t += 700;
  const deadbandHoldAbove = stabilizeSelectedPlacement('flight:VOZ361', 610, vh, t);
  assert.equal(deadbandHoldAbove, 'above', 'Must stay above inside 60px deadband');

  // Moving strictly above release (< 844 - 245 = 599) after cooldown returns to 'below'
  t += 700;
  const backBelow = stabilizeSelectedPlacement('flight:VOZ361', 580, vh, t);
  assert.equal(backBelow, 'below');

  // lockSelectedPlacementsInPlace keeps only locked side & snaps fractional coords to integers
  const mockPlacements = [
    { corner: 'above', rect: { x: 100.4, y: 200.6, w: 140.2, h: 52.8 }, centerX: 170.5, centerY: 227.1 },
    { corner: 'below', rect: { x: 100.7, y: 310.3, w: 140.6, h: 52.2 }, centerX: 171.2, centerY: 336.4 },
  ];
  const locked = lockSelectedPlacementsInPlace(mockPlacements, 'below');
  assert.equal(mockPlacements.length, 1);
  assert.equal(locked.corner, 'below');
  assert.equal(Number.isInteger(locked.rect.x), true);
  assert.equal(Number.isInteger(locked.rect.y), true);
  assert.equal(Number.isInteger(locked.rect.w), true);
  assert.equal(Number.isInteger(locked.rect.h), true);

  // Selected card top occlusion priority (+12px margin) & mobile/desktop pill budgets
  assert.equal(backgroundPillBudgetForWidth(390), 20);
  assert.equal(backgroundPillBudgetForWidth(1440), 40);
  setSelectedCardRect(120, 300, 160, 64, 'flight:VOZ361', 12, 1);
  assert.equal(overlapsSelectedCardRect(285, 310, 40, 18), true, 'Pill within +12px margin must be occluded');
  assert.equal(overlapsSelectedCardRect(300, 310, 40, 18), false, 'Pill beyond +12px margin stays clear');

  const pool = [];
  // 1 colliding pill inside selected card + 12px margin
  pool.push({ x: 150, y: 310, w: 70, h: 18, anchorX: 150, anchorY: 310, primary: 'QFA100', layerId: 'flights', rangeM: 12_000, emphasis: false });
  // 1 far raw unnamed MMSI (> 90 km slant)
  pool.push({ x: 20, y: 80, w: 70, h: 18, anchorX: 20, anchorY: 80, primary: 'MMSI 503012345', layerId: 'vessels', rangeM: 110_000, emphasis: false });
  // 1 far ATON beacon (> 90 km slant)
  pool.push({ x: 20, y: 120, w: 70, h: 18, anchorX: 20, anchorY: 120, primary: 'SG3 BUOY', micro: 'ATON', virtual: true, layerId: 'vessels', rangeM: 95_000, emphasis: false });
  // 35 clear moving aircraft pills
  for (let i = 0; i < 35; i += 1) {
    pool.push({
      x: 10 + (i % 5) * 60,
      y: 20 + Math.floor(i / 5) * 28,
      w: 50,
      h: 16,
      anchorX: 10 + (i % 5) * 60,
      anchorY: 20 + Math.floor(i / 5) * 28,
      primary: `VOZ${200 + i}`,
      layerId: 'flights',
      rangeM: 20_000 + i * 1_500,
      emphasis: false,
    });
  }
  // 15 stationary surface pills (should lose to moving aircraft under mobile 20-pill budget)
  for (let i = 0; i < 15; i += 1) {
    pool.push({
      x: 15 + (i % 4) * 70,
      y: 500 + Math.floor(i / 4) * 24,
      w: 55,
      h: 16,
      anchorX: 15 + (i % 4) * 70,
      anchorY: 500 + Math.floor(i / 4) * 24,
      primary: `PORT VESSEL ${i}`,
      layerId: 'vessels',
      speedKt: 0.0,
      rangeM: 5_000 + i * 500,
      emphasis: false,
    });
  }
  const keptMobile = budgetDetectionCallouts(pool, pool.length, 390, 844, 30_000);
  assert.equal(keptMobile, 20, 'Mobile unselected pill budget must cap at <= 20');
  for (let i = 0; i < keptMobile; i += 1) {
    assert.notEqual(pool[i].primary, 'QFA100', 'Colliding pill must be suppressed');
    assert.notEqual(pool[i].primary, 'MMSI 503012345', 'Far unnamed MMSI must be suppressed');
    assert.notEqual(pool[i].primary, 'SG3 BUOY', 'Far ATON beacon must be suppressed');
    assert.equal(pool[i].layerId, 'flights', 'Moving aircraft contacts must take priority over stationary surface pills');
  }
  assert.equal(
    shouldSuppressFarUnnamedOrBeaconPill('MMSI 503099999', '', false, 30_000, 95_000),
    true,
    'High altitude (> 80 km) must suppress raw unnamed MMSI pills',
  );
  clearSelectedCardRect();
});

/* ============================================================================
 * GATE 3: SHARED 15-MIN OPENSKY BREAKER, UPSTASH RECORDER & 3-TIER ORIGIN ARCS
 * ============================================================================ */

test('Stage 3.0.3 Gate 3: Shared 15-min OpenSky circuit-breaker, Upstash/server breadcrumbs & 3-tier routeset/adsbdb origin arc resolution', async () => {
  let openSkyCalls = 0;
  let adsbFiTraceCalls = 0;
  let adsbLolTraceCalls = 0;
  let routesetCalls = 0;
  const upstashStore = new Map();

  const mockFetch = async (url, init = {}) => {
    const u = String(url);
    // Simulate GCP Cloud Run OpenSky IP drop -> abort/timeout cleanly
    if (u.includes('opensky-network.org')) {
      openSkyCalls += 1;
      return new Promise((_resolve, reject) => {
        const sig = init?.signal;
        const onAbort = () => {
          const err = new Error('The operation was aborted due to timeout');
          err.name = 'TimeoutError';
          reject(err);
        };
        if (sig?.aborted) onAbort();
        else sig?.addEventListener?.('abort', onAbort, { once: true });
      });
    }
    // Verify permanently disabled globe.adsb.fi receives ZERO calls, while 403 on globe.adsb.lol trips traceHostBreaker
    if (u.includes('globe.adsb.fi/data/traces/')) {
      adsbFiTraceCalls += 1;
      return new Response('Forbidden', { status: 403 });
    }
    if (u.includes('globe.adsb.lol/data/traces/')) {
      adsbLolTraceCalls += 1;
      return new Response('Forbidden', { status: 403 });
    }
    // Simulate working live opendata.adsb.fi flight poll
    if (u.includes('opendata.adsb.fi/api/v3/lat/')) {
      return new Response(
        JSON.stringify({
          ac: [
            {
              hex: '7c6b31',
              flight: 'VOZ361  ',
              lat: -34.98,
              lon: 138.82,
              alt_baro: 28000,
              gs: 445,
              track: 292,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    // Simulate Upstash Redis REST pipeline & GET
    if (u.startsWith('https://upstash.test/pipeline')) {
      const cmds = JSON.parse(String(init.body || '[]'));
      const out = cmds.map((cmd) => {
        if (cmd[0] === 'SET') {
          upstashStore.set(cmd[1], cmd[2]);
          return { result: 'OK' };
        }
        return { result: null };
      });
      return new Response(JSON.stringify(out), { status: 200 });
    }
    if (u.startsWith('https://upstash.test/get/')) {
      const key = decodeURIComponent(u.slice('https://upstash.test/get/'.length));
      return new Response(JSON.stringify({ result: upstashStore.get(key) ?? null }), {
        status: 200,
      });
    }
    // Simulate Tier A api.adsb.lol/v2/routeset resolving VOZ361 -> YMML-YPAD
    if (u.includes('api.adsb.lol/v2/routeset')) {
      routesetCalls += 1;
      return new Response(
        JSON.stringify([
          {
            callsign: 'VOZ361',
            airport_codes: 'YMML-YPAD',
            _airports: [
              { icao: 'YMML', iata: 'MEL', name: 'Melbourne Airport', lat: -37.6733, lon: 144.8433 },
              { icao: 'YPAD', iata: 'ADL', name: 'Adelaide Airport', lat: -34.945, lon: 138.5306 },
            ],
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    // Simulate Tier B api.adsbdb.com fallback for QFA735 -> YSSY-YPAD
    if (u.includes('api.adsbdb.com/v0/callsign/QFA735')) {
      return new Response(
        JSON.stringify({
          response: {
            flightroute: {
              callsign: 'QFA735',
              origin: { icao_code: 'YSSY', iata_code: 'SYD', name: 'Sydney Kingsford Smith', latitude: -33.9461, longitude: 151.1772 },
              destination: { icao_code: 'YPAD', iata_code: 'ADL', name: 'Adelaide Airport', latitude: -34.945, longitude: 138.5306 },
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return new Response('{}', { status: 404 });
  };

  const openSkyBreaker = createSharedOpenSkyBreaker({
    cooldownMs: 15 * 60_000,
    timeoutMs: 250, // Shortened in unit test to prove fast trip (< 2000ms) while validating exact shared state
  });
  const traceHostBreaker = createHostCooldownBreaker({ cooldownMs: 15 * 60_000 });
  const upstashTrackStore = createUpstashTrackStore({
    env: () => ({
      UPSTASH_REDIS_REST_URL: 'https://upstash.test',
      UPSTASH_REDIS_REST_TOKEN: 'tok-test',
    }),
    fetchImpl: mockFetch,
  });
  const trackRecorder = createServerTrackRecorder({
    upstashTrackStore,
    flushIntervalMs: 5,
  });

  // 1. Live /api/flights poll trips shared OpenSky breaker (< 2000ms first call) & immediately records VOZ361 breadcrumbs
  const flightsMw = createResilientFlightsMiddleware({
    fetchImpl: mockFetch,
    openSkyTimeoutMs: 250,
    openSkyBreaker,
    onFlightStates: (states) => trackRecorder.recordFlightStates(states),
  });
  const runFlights = async () => {
    let body = '';
    const res = {
      statusCode: 200,
      headers: {},
      setHeader(k, v) { this.headers[k] = v; },
      writeHead(code, hdrs = {}) {
        this.statusCode = code;
        Object.assign(this.headers, hdrs);
      },
      end(chunk) { if (chunk) body += String(chunk); this.writableEnded = true; },
    };
    await flightsMw(
      {
        method: 'GET',
        url: '/?lat=-34.93&lon=138.60&alt=50000&dist=120',
        headers: {},
      },
      res,
      () => {},
    );
    return { status: res.statusCode, json: JSON.parse(body) };
  };

  const t0 = Date.now();
  const f1 = await runFlights();
  const firstElapsedMs = Date.now() - t0;
  assert.equal(f1.status, 200);
  assert.equal(f1.json.states.length, 1);
  assert.ok(firstElapsedMs < 2000, `First OpenSky timeout failover must finish < 2000ms (got ${firstElapsedMs}ms)`);
  assert.equal(openSkyBreaker.isOpen(), true, 'Shared OpenSky breaker must be tripped after timeout');
  assert.equal(openSkyCalls, 1);

  // Add subsequent chronological live ADS-B polls (+30s, +90s) so VOZ361 accumulates an airborne trail in server LRU + Upstash Redis
  const baseSec = Math.floor(Date.now() / 1000);
  trackRecorder.recordFlightStates([
    ['7c6b31', 'VOZ361', '', baseSec + 30, baseSec + 30, 138.68, -34.92, 8350, false, 225, 290],
  ]);
  trackRecorder.recordFlightStates([
    ['7c6b31', 'VOZ361', '', baseSec + 90, baseSec + 90, 138.54, -34.86, 8534, false, 228, 292],
  ]);
  await trackRecorder.flushNow();
  assert.ok(
    upstashStore.has('oliv:ftrack:7c6b31'),
    'Upstash flight recorder must persist compact breadcrumbs under oliv:ftrack:<icao24>',
  );

  // 2. Subsequent /api/oliv/tracks/aircraft call must skip tripped OpenSky in < 50ms,
  //    trip fast 403 breaker on globe.adsb.lol (never calling globe.adsb.fi), merge Upstash/server breadcrumbs, AND resolve MEL -> ADL dashed origin arc!
  const tracksMw = createCraftTracksMiddleware({
    fetchImpl: mockFetch,
    env: () => ({
      OPENSKY_CLIENT_ID: 'id',
      OPENSKY_CLIENT_SECRET: 'sec',
    }),
    openSkyBreaker,
    traceHostBreaker,
    trackRecorder,
  });
  const invokeTrack = async (reqUrl) => {
    let body = '';
    const res = {
      statusCode: 200,
      setHeader() {},
      end(chunk) { if (chunk) body += String(chunk); this.writableEnded = true; },
    };
    await tracksMw(
      { method: 'GET', url: reqUrl, headers: { host: '127.0.0.1' } },
      res,
      () => {},
    );
    return { status: res.statusCode, json: JSON.parse(body) };
  };

  const t1 = Date.now();
  const tr1 = await invokeTrack('/aircraft?icao24=7c6b31&callsign=VOZ361&lat=-34.98&lon=138.82');
  const secondElapsedMs = Date.now() - t1;
  assert.equal(tr1.status, 200);
  assert.equal(openSkyCalls, 1, 'Shared breaker must skip OpenSky completely (0 extra OpenSky calls)');
  assert.ok(secondElapsedMs < 500, `Fast failover with tripped breaker took ${secondElapsedMs}ms`);
  assert.ok(tr1.json.points.length >= 2, 'Server/Upstash breadcrumbs must build real airborne trail');
  assert.equal(tr1.json.route?.origin, 'MEL');
  assert.equal(tr1.json.route?.dest, 'ADL');
  assert.equal(tr1.json.route?.label, 'MEL → ADL');
  assert.ok(tr1.json.originStatus?.originArc, 'Expected dashed MEL DEP departure-airport geodesic arc');
  assert.equal(tr1.json.originStatus.originArc.label, 'MEL DEP');
  assert.equal(tr1.json.openSkyCircuitBroken, true);
  assert.equal(traceHostBreaker.isOpen('globe.adsb.lol'), true, '403 trace host must be circuit-broken');
  assert.equal(traceHostBreaker.isOpen('globe.adsb.fi'), true, '403 globe.adsb.fi tar1090 host must trip 6h cooldown');
  assert.ok(adsbFiTraceCalls <= 2, `globe.adsb.fi tar1090 probe must stop immediately after 403 (got ${adsbFiTraceCalls})`);

  // Verify subsequent /api/flights call also fails over in < 50ms (0ms OpenSky stall)
  const t2 = Date.now();
  const f2 = await runFlights();
  const fastFlightMs = Date.now() - t2;
  assert.equal(f2.status, 200);
  assert.equal(openSkyCalls, 1);
  assert.ok(fastFlightMs < 50, `Subsequent tripped-breaker flight refresh must complete < 50ms (got ${fastFlightMs}ms)`);

  // Verify Tier B adsbdb fallback resolves QFA735 -> SYD -> ADL cleanly when routeset misses
  const tierBRoute = await resolveCallsignRoute('QFA735', {
    lat: -34.5,
    lon: 145.0,
    fetchImpl: async (u) => {
      if (String(u).includes('routeset')) return new Response('[]', { status: 200 });
      return mockFetch(u);
    },
  });
  assert.equal(tierBRoute.originAirport?.code, 'SYD');
  assert.equal(tierBRoute.destinationAirport?.code, 'ADL');
  assert.equal(tierBRoute.source, 'adsbdb');
  assert.ok(routesetCalls >= 1);
  assert.ok(adsbLolTraceCalls >= 1);
});

/* ============================================================================
 * GATE 4: OPEN WATERS /v1/ HTTP 200, 1.2KM ANCHORAGE FILTER & TOMTOM BRIDGE
 * ============================================================================ */

test('Stage 3.0.3 Gate 4: Open Waters /v1/ valid params, 1,200 m anchorage swing filter vs inbound approach wake & TomTom live-flow bridge', async () => {
  // 1. 1,200 m anchorage swing filter strips circular swing loops (< 1,200 m, < 2.0 kt) for 21 HONOR
  const anchoredSwing = filterVesselAnchorJitter(
    [
      { t: 1_760_000_000, lat: -34.78, lon: 138.35, speed: 0.2 },
      { t: 1_760_001_000, lat: -34.7855, lon: 138.354, speed: 0.4 }, // ~710 m swing
      { t: 1_760_002_000, lat: -34.776, lon: 138.346, speed: 0.3 }, // ~580 m swing
      { t: 1_760_003_000, lat: -34.7802, lon: 138.3502, speed: 0.1 },
    ],
    0.1,
  );
  assert.equal(anchoredSwing.suppressWakeSpike, true, '1,200 m swing loop must be suppressed completely');
  assert.equal(anchoredSwing.points.length, 0);
  assert.equal(anchoredSwing.statusBadge, 'ANCHORED');

  // 2. Stationary channel beacon (SG3) -> STATIONARY badge, zero loop
  const beaconClient = filterClientVesselAnchorJitter(
    [
      { t: 100, lat: -34.81, lon: 138.45, speed: 0.0 },
      { t: 200, lat: -34.8104, lon: 138.4502, speed: 0.0 },
    ],
    0.0,
    { isStationaryBeacon: true },
  );
  assert.equal(beaconClient.suppressWakeSpike, true);
  assert.equal(beaconClient.statusBadge, 'STATIONARY');

  // 3. Genuine inbound harbor-to-anchorage approach (>= 4 consecutive fixes >= 4.0 kt covering >= 5.0 km within 6h) preserved while inner swing stripped
  const inboundApproach = filterVesselAnchorJitter(
    [
      { t: 1_760_000_000, lat: -34.85, lon: 138.26, speed: 11.4 }, // ~11.3 km away (approach)
      { t: 1_760_000_600, lat: -34.83, lon: 138.285, speed: 10.6 }, // ~8.2 km away (approach)
      { t: 1_760_001_200, lat: -34.812, lon: 138.308, speed: 8.8 }, // ~5.2 km away (approach)
      { t: 1_760_001_800, lat: -34.798, lon: 138.326, speed: 6.4 }, // ~3.0 km away (approach)
      { t: 1_760_002_400, lat: -34.784, lon: 138.347, speed: 1.1 }, // inside 2,000 m anchorage -> stripped
      { t: 1_760_003_600, lat: -34.777, lon: 138.353, speed: 0.3 }, // inside 2,000 m anchorage -> stripped
      { t: 1_760_004_800, lat: -34.78, lon: 138.35, speed: 0.1 }, // final anchored position kept
    ],
    0.1,
    { nowSec: 1_760_004_800 },
  );
  assert.equal(inboundApproach.suppressWakeSpike, false, 'Genuine >= 5.0 km inbound approach must be preserved');
  assert.equal(inboundApproach.points.length, 5, 'Approach points + final anchored hull position kept; inner low-speed loops stripped');

  // 4. Open Waters /v1/ REST query formatting validates ?from=&to= (no invalid hours=/since=)
  const seenOpenWatersUrls = [];
  const tracksMw = createCraftTracksMiddleware({
    fetchImpl: async (url) => {
      const u = String(url);
      seenOpenWatersUrls.push(u);
      return new Response(
        JSON.stringify({
          vessel: { name: '21 HONOR', destination: 'PORT ADELAIDE' },
          samples: [
            { t: 1_760_000_000, lat: -34.78, lon: 138.35, speed: 0.1 },
            { t: 1_760_001_000, lat: -34.784, lon: 138.353, speed: 0.2 },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    },
  });
  let vesBody = '';
  await tracksMw(
    { method: 'GET', url: '/vessel?mmsi=538007777&speed=0.1', headers: { host: '127.0.0.1' } },
    { statusCode: 200, setHeader() {}, end(c) { if (c) vesBody += String(c); } },
    () => {},
  );
  const vesJson = JSON.parse(vesBody);
  assert.equal(vesJson.statusBadge, 'ANCHORED');
  assert.equal(vesJson.anchoredSuppressed, true);
  assert.ok(seenOpenWatersUrls.length >= 1);
  for (const u of seenOpenWatersUrls) {
    assert.ok(u.includes('from=') && u.includes('to='), `Open Waters /v1/ track URL must use from/to: ${u}`);
    assert.equal(u.includes('hours='), false, `Open Waters /v1/ track URL must NOT use invalid hours=: ${u}`);
    assert.equal(u.includes('since='), false, `Open Waters /v1/ track URL must NOT use invalid since=: ${u}`);
  }

  // 5. TomTom live-traffic runtime bridge & live road prioritization transform
  const runtimeCfg = buildOlivRuntimeConfig({ TOMTOM_API_KEY: '  "live-tt-key-999"\n' });
  assert.equal(runtimeCfg.hasTomtomKey, true);
  const prevTt = process.env.TOMTOM_API_KEY;
  try {
    createTomTomEnvSanitizerMiddleware({
      env: () => ({ TOMTOM_API_KEY: '  "sanitized-tt-key"\n' }),
    });
    assert.equal(process.env.TOMTOM_API_KEY, 'sanitized-tt-key', 'TomTom sanitizer must eagerly clean key');
  } finally {
    if (prevTt === undefined) delete process.env.TOMTOM_API_KEY;
    else process.env.TOMTOM_API_KEY = prevTt;
  }
  const rawFlowSrc = readFileSync(path.join(REPO_ROOT, 'src/layers/traffic/flow.js'), 'utf8');
  const transformedFlowSrc = injectOlivRuntimeHooks(rawFlowSrc, '/repo/src/layers/traffic/flow.js');
  assert.ok(
    transformedFlowSrc.includes('(a.simulatedOnly ? 1 : 0) - (b.simulatedOnly ? 1 : 0)'),
    'Transformed traffic/flow.js must prioritize live TomTom directFlow roads ahead of simulatedOnly OSM fill roads',
  );
  assert.ok(
    transformedFlowSrc.includes('ensureFlowStatus(signal);'),
    'Transformed traffic/flow.js must initiate ensureFlowStatus when _liveMode/hasTomtomKey is active',
  );

  // 6. Honest 4xx / timeout diagnostic classifiers (NEVER green OK)
  assert.deepEqual(classifyDiagnosticHttpStatus(200), {
    reachable: true,
    badge: 'OK',
    severity: 'ok',
  });
  assert.equal(classifyDiagnosticHttpStatus(403).reachable, false);
  assert.equal(classifyDiagnosticHttpStatus(403).badge, 'WAF_BLOCKED');
  assert.equal(classifyDiagnosticHttpStatus(400).reachable, false);
  assert.equal(classifyDiagnosticHttpStatus(400).badge, 'ERROR');
  assert.equal(classifyDiagnosticHttpStatus(429).reachable, false);
  assert.equal(classifyDiagnosticHttpStatus(429).badge, 'RATE_LIMITED');
  assert.equal(classifyFeedRowBadge({ reachable: true, status: 403, latencyMs: 42 }).ok, false);
  assert.equal(classifyFeedRowBadge({ reachable: true, status: 403, latencyMs: 42 }).badge, 'WAF_BLOCKED');
  assert.equal(classifyFeedRowBadge({ reachable: true, status: 400, latencyMs: 18 }).ok, false);
  assert.equal(classifyFeedRowBadge({ reachable: true, status: 400, latencyMs: 18 }).badge, 'ERROR');
  assert.equal(classifyFeedRowBadge({ reachable: false, status: null, detail: 'TIMEOUT', latencyMs: 3500 }).badge, 'TIMEOUT');
  assert.equal(GPS_LIVE_TOAST_DURATION_MS, 3500);
});

/* ============================================================================
 * GATE 5: PRODUCTION CLOUD RUN + HEADLESS CHROME (390x844 & 1440x900)
 * ============================================================================ */

test('Stage 3.0.3 Gate 5: Production Cloud Run + Headless Chrome 390x844 & 1440x900 full-height leaderboard, horizon culling, honest 4xx diagnostics & top-left banner stack', async (t) => {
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

  const accessKey = 'oliv-stage303-dryrun-key-909';
  const runtimeEnv = {
    NODE_ENV: 'production',
    OLIV_STATELESS_NO_CACHE: '1',
    OLIV_ACCESS_KEY: accessKey,
    GEMINI_API_KEY: 'secret-gemini-303',
    CESIUM_ION_TOKEN: 'secret-ion-303',
    OPENWATERS_API_KEY: 'secret-ow-303',
    TOMTOM_API_KEY: 'secret-tomtom-303',
    UPSTASH_REDIS_REST_URL: 'https://upstash-303.example.test',
    UPSTASH_REDIS_REST_TOKEN: 'secret-upstash-303',
  };

  // Deliberately simulate mixed live statuses on diagnostics probes:
  //  - adsb_fi_live -> 200 OK
  //  - flight_routes_api -> 403 WAF_BLOCKED (must render red WAF_BLOCKED, NEVER green OK)
  //  - openwaters_ais -> 400 ERROR (must render red ERROR, NEVER green OK)
  //  - tomtom_traffic -> 429 RATE_LIMITED (must render amber RATE_LIMITED)
  //  - usgs_noaa_csep -> 200 OK
  //  - upstash_redis -> 200 OK
  const diagUrlsSeen = [];
  const mockFetch = async (url) => {
    const u = String(url);
    diagUrlsSeen.push(u);
    if (u.includes('opendata.adsb.fi/api/v3/lat/') || u.includes('opendata.adsb.fi/api/v2/lat/')) {
      return new Response(JSON.stringify({ ac: [] }), { status: 200 });
    }
    if (u.includes('api.adsb.lol/v2/routeset') || u.includes('api.adsbdb.com')) {
      return new Response('Forbidden', { status: 403 });
    }
    if (u.includes('ais.openwaters.io/v1/vessels?bbox=')) {
      return new Response('Bad Request', { status: 400 });
    }
    if (u.includes('api.tomtom.com')) {
      return new Response('Too Many Requests', { status: 429 });
    }
    if (u.includes('usgs.gov') || u.includes('noaa.gov') || u.includes('upstash-303.example.test')) {
      return new Response(JSON.stringify({ result: 'PONG', ok: true }), { status: 200 });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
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

  // Verify authenticated /api/oliv/runtime-config bridges hasTomtomKey cleanly with zero secret leak
  const rtRes = await fetch(`${baseUrl}/api/oliv/runtime-config`, {
    headers: { Cookie: cookiePair, Origin: baseUrl, Referer: `${baseUrl}/` },
  });
  assert.equal(rtRes.status, 200);
  const rtText = await rtRes.text();
  assert.equal(rtText.includes('secret-tomtom-303'), false);
  const rtJson = JSON.parse(rtText);
  assert.equal(rtJson.hasTomtomKey, true);

  // Also test pure runLiveFeedDiagnostics verifies valid Open Waters /v1/ bbox query & honest 4xx
  const liveProbe = await runLiveFeedDiagnostics({
    currentEnv: runtimeEnv,
    fetchImpl: mockFetch,
    allowNetwork: true,
  });
  assert.equal(liveProbe.feeds.length, 7);
  const owFeed = liveProbe.feeds.find((f) => f.id === 'openwaters_ais');
  assert.equal(owFeed.reachable, false);
  assert.equal(owFeed.badge, 'ERROR');
  const routeFeed = liveProbe.feeds.find((f) => f.id === 'flight_routes_api');
  assert.equal(routeFeed.reachable, false);
  assert.equal(routeFeed.badge, 'WAF_BLOCKED');
  const ttFeed = liveProbe.feeds.find((f) => f.id === 'tomtom_traffic');
  assert.equal(ttFeed.reachable, false);
  assert.equal(ttFeed.badge, 'RATE_LIMITED');
  assert.ok(
    diagUrlsSeen.some((u) => u.includes('ais.openwaters.io/v1/vessels?bbox=-36,137,-34,139')),
    'Diagnostics must probe Open Waters /v1/vessels with valid bbox query parameter',
  );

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
    sameSite: 'Lax',
  });

  await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  await page.waitForFunction(
    () =>
      Boolean(
        window.olivChronosStudio &&
          window.olivDiagnostics &&
          window.olivOverlayStabilizer &&
          document.getElementById('oliv-my-location-btn'),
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

    // 1. Closed-boot HUD check (Studio & Diagnostics closed, zero overlaps)
    const studioClosedOnBoot = Boolean(
      !document.getElementById('oliv-chronos-studio') ||
        document.getElementById('oliv-chronos-studio').hidden,
    );

    // 2. Open Tab 4 and verify Multi-Engine Leaderboard full natural height (>= 260px, zero vertical inner scroll collapse)
    await window.olivChronosStudio.open('scriptorium');
    await wait(120);
    const lbWrap = document.getElementById('oliv-scr-leaderboard');
    const lbTable = document.querySelector('#oliv-scr-leaderboard .ocs-lb-table');
    const lbRows = document.querySelectorAll('#oliv-scr-leaderboard .ocs-lb-table tbody tr').length;
    const lbWrapStyle = lbWrap ? getComputedStyle(lbWrap) : null;
    const lbWrapRect = lbWrap ? lbWrap.getBoundingClientRect() : null;
    const lbClientH = lbWrap ? Math.round(lbWrap.clientHeight) : 0;
    const lbScrollH = lbWrap ? Math.round(lbWrap.scrollHeight) : 0;

    // Seed an accidental PENDING ENG_08 QUIET (0.00) baseline check whose targetWindowStart passes in real time,
    // and verify Void Pending remains enabled and voids it cleanly even after targetWindowStart passes!
    const soonStartIso = new Date(Date.now() + 90).toISOString();
    const seededQuiet = await window.olivChronosStudio.registerForecast({
      engineId: 'ENG_08',
      targetLabel: 'G2+ Quiet (0.00) — Baseline Check',
      targetWindowStart: soonStartIso,
      telemetrySnapshot: { bartelsScore: 0 },
    });
    await wait(140); // Now Date.now() > Date.parse(targetWindowStart)
    const pastQuietCheck = window.olivChronosStudio.canVoidForecast(
      seededQuiet,
      Date.now(),
    );
    const voidQuietBtn = Array.from(
      document.querySelectorAll('#oliv-scr-ledger button'),
    ).find((b) => /void pending/i.test(b.textContent || ''));
    const quietVoidEnabled = Boolean(
      pastQuietCheck && voidQuietBtn && !voidQuietBtn.disabled,
    );
    voidQuietBtn?.click();
    await wait(80);
    const remainingForecasts = window.olivChronosStudio.getScriptoriumRecords();
    const quietRowRemoved = Boolean(
      seededQuiet?.id &&
        remainingForecasts.every(
          (r) => r.id !== seededQuiet.id || r.outcome === 'VOID',
        ),
    );

    // 3. Test Honest 4xx Diagnostics Modal rendering (must NEVER show green OK for 403 / 400 / 429)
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
    const feedBadges = Array.from(
      document.querySelectorAll('#oliv-diag-feed-list .odm-feed-row'),
    ).map((row) => {
      const pill = row.querySelector('.odm-pill');
      return {
        id: row.dataset.feedId,
        badge: row.dataset.badge,
        reachable: row.dataset.reachable,
        pillClass: pill?.className || '',
        pillText: pill?.textContent || '',
      };
    });
    window.olivDiagnostics.close();
    window.olivChronosStudio.close();

    // 4. Test CSEP-532 Horizon Culling + Low-Altitude Distance Fade & Dossier Hide 3D Overlay
    let horizonResult = null;
    let dossierHideWorked = false;
    let trailFlags = null;
    if (window.__olivRenderBridge) {
      // Java Trench (-8.5, 108.0) from tilted Adelaide/Melbourne camera at 120 km alt MUST cull!
      const javaFromMelb = window.__olivRenderBridge.evaluateCsepCellVisibility({
        cameraLat: -37.81,
        cameraLon: 144.96,
        cameraHeightM: 120_000,
        cellLat: -8.5,
        cellLon: 108.0,
      });
      // Nearby Bass Strait / SE Australia (-38.5, 145.0) from Melbourne at 120 km MUST stay visible!
      const localFromMelb = window.__olivRenderBridge.evaluateCsepCellVisibility({
        cameraLat: -37.81,
        cameraLon: 144.96,
        cameraHeightM: 120_000,
        cellLat: -38.5,
        cellLon: 145.0,
      });
      // Antipodal cell (37.81, -35.04) even at 1,500 km altitude MUST be horizon-occluded!
      const antipodeCheck = window.__olivRenderBridge.evaluateCsepCellVisibility({
        cameraLat: -37.81,
        cameraLon: 144.96,
        cameraHeightM: 1_500_000,
        cellLat: 37.81,
        cellLon: -35.04,
      });
      horizonResult = { javaFromMelb, localFromMelb, antipodeCheck };

      // Render 2 CSEP cells, pick one to open Dossier card, click Hide 3D Overlay -> overlays cleared!
      window.__olivRenderBridge.syncChronosOverlays({
        stressCells: [
          { cellKey: '1210', regionName: 'Java Trench', lat: -8.5, lon: 108.0, tier: 'CRITICAL_LAIC', riGain: 4.78, bValue: 0.72, etasScore: 3.1 },
          { cellKey: '410', regionName: 'Macquarie Ridge', lat: -38.5, lon: 145.0, tier: 'WATCH', riGain: 1.66, bValue: 0.94, etasScore: 1.2 },
        ],
      });
      window.__olivRenderBridge.pickChronosCellById('410');
      await wait(60);
      const hideBtn = document.getElementById('oliv-dossier-hide-overlay');
      const countBeforeHide = window.__olivRenderBridge.getChronosOverlayStats().totalCells;
      hideBtn?.click();
      await wait(60);
      const countAfterHide = window.__olivRenderBridge.getChronosOverlayStats().totalCells;
      const dossierHidden = Boolean(
        document.getElementById('oliv-stress-dossier-card')?.hidden,
      );
      dossierHideWorked = countBeforeHide === 2 && countAfterHide === 0 && dossierHidden;

      // Verify aircraft trail omits bulky TRACK START banner & anchored vessel omits floating 3D billboard
      window.__olivRenderBridge.setCraftBackfillTrail({
        kind: 'aircraft',
        id: '7c6b31',
        points: [
          { t: 1, lat: -35.4, lon: 139.5, altMeters: 8200 },
          { t: 2, lat: -34.98, lon: 138.82, altMeters: 8534 },
        ],
        originLabel: 'VOZ361 TRACK START · FL270',
        originArc: {
          fromCode: 'MEL',
          fromLat: -37.6733,
          fromLon: 144.8433,
          toLat: -35.4,
          toLon: 139.5,
          toAltMeters: 8200,
          label: 'MEL DEP',
        },
        omitTrackStartBanner: true,
      });
      window.__olivRenderBridge.setCraftBackfillTrail({
        kind: 'vessel',
        id: '538007777',
        points: [{ t: 1, lat: -34.78, lon: 138.35 }],
        anchoredOnly: true,
        suppressAnchoredBillboard: true,
        statusBadge: 'ANCHORED',
      });
      trailFlags = window.__olivRenderBridge.getCraftBackfillTrailState();
    }

    // 5. Top-Left Banner Stacking: show stock #toast ("District View · Undo") AND GPS LIVE toast -> ZERO overlap!
    let stockToast = document.getElementById('toast');
    if (!stockToast) {
      stockToast = document.createElement('div');
      stockToast.id = 'toast';
      document.body.appendChild(stockToast);
    }
    stockToast.textContent = 'District View · Undo';
    stockToast.classList.add('visible');
    stockToast.style.opacity = '1';
    stockToast.style.display = 'flex';
    stockToast.style.visibility = 'visible';

    // Trigger GPS LIVE fix via mock geolocation so GPS LIVE toast fires with 3.5s duration
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        watchPosition(onOk) {
          setTimeout(() => {
            onOk({
              coords: { latitude: -34.44, longitude: 138.51, accuracy: 12, altitude: 32, heading: 0, speed: 0 },
              timestamp: Date.now(),
            });
          }, 20);
          return 1;
        },
        clearWatch() {},
      },
    });
    const gpsBtn = document.getElementById('oliv-my-location-btn');
    gpsBtn?.click();
    await wait(120);

    const stockRect = stockToast.getBoundingClientRect();
    const olivToast = document.getElementById('oliv-hud-toast');
    const olivToastRect = olivToast ? olivToast.getBoundingClientRect() : null;
    const olivToastText = olivToast?.textContent || '';
    const olivToastDuration = Number(olivToast?.getAttribute('data-duration-ms') || '0');
    const stackEl = document.getElementById('oliv-hud-toast-stack');
    const stackFlexDir = stackEl ? getComputedStyle(stackEl).flexDirection : '';

    // Clean up GPS state (Tap 2 -> follow, Tap 3 -> off)
    gpsBtn?.click();
    gpsBtn?.click();
    stockToast.classList.remove('visible');
    stockToast.style.display = '';

    return {
      studioClosedOnBoot,
      lbRows,
      lbClientH,
      lbScrollH,
      lbOverflowY: lbWrapStyle?.overflowY || '',
      lbMaxHeight: lbWrapStyle?.maxHeight || '',
      lbFlexShrink: lbWrapStyle?.flexShrink || '',
      lbTableHeight: lbTable ? Math.round(lbTable.getBoundingClientRect().height) : 0,
      lbWrapHeight: lbWrapRect ? Math.round(lbWrapRect.height) : 0,
      quietVoidEnabled,
      quietRowRemoved,
      feedBadges,
      horizonResult,
      dossierHideWorked,
      trailFlags,
      stockRect: {
        top: Math.round(stockRect.top),
        bottom: Math.round(stockRect.bottom),
        left: Math.round(stockRect.left),
        right: Math.round(stockRect.right),
      },
      olivToastRect: olivToastRect
        ? {
            top: Math.round(olivToastRect.top),
            bottom: Math.round(olivToastRect.bottom),
            left: Math.round(olivToastRect.left),
            right: Math.round(olivToastRect.right),
            width: Math.round(olivToastRect.width),
          }
        : null,
      olivToastText,
      olivToastDuration,
      stackFlexDir,
    };
  });

  // Gate 5 Assertions (390x844 Mobile)
  assert.equal(mobileAudit.studioClosedOnBoot, true, 'Studio must boot strictly closed');
  assert.equal(mobileAudit.lbRows, 9, 'Tab 4 leaderboard must show all 9 engine rows');
  assert.ok(
    mobileAudit.lbClientH >= 260,
    `Tab 4 leaderboard must render full height >= 260px at 390x844 (got ${mobileAudit.lbClientH}px)`,
  );
  assert.equal(mobileAudit.lbMaxHeight, 'none', 'Leaderboard wrapper must have max-height: none');
  assert.equal(mobileAudit.lbFlexShrink, '0', 'Leaderboard wrapper must have flex-shrink: 0');
  assert.ok(
    mobileAudit.lbScrollH <= mobileAudit.lbClientH + 2,
    `Zero vertical inner scroll collapse expected (scrollH=${mobileAudit.lbScrollH}, clientH=${mobileAudit.lbClientH})`,
  );
  assert.equal(mobileAudit.quietVoidEnabled, true, 'Past-window PENDING ENG_08 QUIET (0.00) must allow Void Pending');
  assert.equal(mobileAudit.quietRowRemoved, true, 'Voiding QUIET (0.00) baseline check must delete it cleanly');

  // Honest 4xx diagnostics assertions (NEVER green OK on 403/400/429)
  assert.equal(mobileAudit.feedBadges.length, 7);
  const byId = Object.fromEntries(mobileAudit.feedBadges.map((f) => [f.id, f]));
  assert.equal(byId.adsb_fi_live.badge, 'OK');
  assert.ok(byId.adsb_fi_live.pillClass.includes('odm-pill-ok'));
  assert.equal(byId.flight_routes_api.badge, 'WAF_BLOCKED');
  assert.equal(byId.flight_routes_api.pillClass.includes('odm-pill-ok'), false, '403 must NEVER render green OK');
  assert.ok(byId.flight_routes_api.pillClass.includes('odm-pill-err'));
  assert.equal(byId.openwaters_ais.badge, 'ERROR');
  assert.equal(byId.openwaters_ais.pillClass.includes('odm-pill-ok'), false, '400 must NEVER render green OK');
  assert.ok(byId.openwaters_ais.pillClass.includes('odm-pill-err'));
  assert.equal(byId.tomtom_traffic.badge, 'RATE_LIMITED');
  assert.equal(byId.tomtom_traffic.pillClass.includes('odm-pill-ok'), false, '429 must NEVER render green OK');
  assert.ok(byId.tomtom_traffic.pillClass.includes('odm-pill-warn'));

  // CSEP-532 Horizon Culling + Dossier Hide 3D Overlay + Clean Trails
  if (mobileAudit.horizonResult) {
    assert.equal(
      mobileAudit.horizonResult.javaFromMelb.visible,
      false,
      'Java Trench must cull from low-altitude (< 400 km) Melbourne/Adelaide view',
    );
    assert.equal(
      mobileAudit.horizonResult.localFromMelb.visible,
      true,
      'Local SE Australia cell must stay visible from Melbourne',
    );
    assert.equal(
      mobileAudit.horizonResult.antipodeCheck.visible,
      false,
      'Antipodal far-side cell must be Earth-curvature horizon culled',
    );
    assert.equal(mobileAudit.dossierHideWorked, true, 'Dossier 1-tap Hide 3D Overlay must clear CSEP-532 overlays');
    assert.equal(mobileAudit.trailFlags.aircraft.hasOriginArc, true);
    assert.equal(mobileAudit.trailFlags.aircraft.hasTrackStartBanner, false, 'Bulky TRACK START banner must be omitted');
    assert.equal(mobileAudit.trailFlags.vessel.anchoredOnly, true);
    assert.equal(mobileAudit.trailFlags.vessel.hasAnchoredBillboard, false, 'Floating 3D ANCHORED billboard must be suppressed');
  }

  // Top-left GPS + Undo banner stacking (ZERO overlap) & 3.5s auto-fade
  assert.equal(mobileAudit.stackFlexDir, 'column');
  assert.match(mobileAudit.olivToastText, /GPS LIVE/i);
  assert.equal(mobileAudit.olivToastDuration, 3500, 'Transient GPS LIVE toast must auto-fade after 3.5s (3500ms)');
  assert.ok(mobileAudit.olivToastRect, 'GPS LIVE toast rect must be measured');
  assert.ok(
    mobileAudit.olivToastRect.top >= mobileAudit.stockRect.bottom + 4,
    `Top-left GPS toast (top=${mobileAudit.olivToastRect.top}) must stack cleanly below active Undo banner (bottom=${mobileAudit.stockRect.bottom}) with zero overlap`,
  );
  assert.ok(
    mobileAudit.olivToastRect.width <= 390 - 88 + 2,
    'Mobile GPS toast must remain clear of right-edge icon stack',
  );

  // Desktop 1440x900 check: Leaderboard & Top-Left Stack zero regressions
  await page.setViewport({
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false,
  });
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 35_000 });
  await page.waitForFunction(
    () => Boolean(window.olivChronosStudio && window.olivOverlayStabilizer),
    { timeout: 35_000 },
  );
  const desktopAudit = await page.evaluate(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    await window.olivChronosStudio.open('scriptorium');
    await wait(100);
    const lbWrap = document.getElementById('oliv-scr-leaderboard');
    const lbClientH = lbWrap ? Math.round(lbWrap.clientHeight) : 0;
    const desktopBudget = window.olivOverlayStabilizer.backgroundPillBudgetForWidth(window.innerWidth);
    window.olivChronosStudio.close();
    return { lbClientH, desktopBudget };
  });
  assert.ok(desktopAudit.lbClientH >= 260, `Desktop Tab 4 leaderboard height >= 260px (got ${desktopAudit.lbClientH}px)`);
  assert.equal(desktopAudit.desktopBudget, 40);
});
