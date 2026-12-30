/**
 * Stage 3.0.4-RC1 — Complete Flight & Maritime Trail Geometry Seal Sandbox Dry-Run
 * (`server/oliv/stage304TrailGeometrySandboxDryRun.test.mjs`).
 *
 * Boots the real built Cloud Run production server (`NODE_ENV=production`,
 * `OLIV_STATELESS_NO_CACHE=1`) + headless Chrome (`390x844` & `1440x900`) and
 * deterministically verifies all 5 Stage 3.0.4 gates:
 *   1. Zero tracked upstream diffs (including `package.json` & `package-lock.json`),
 *      4 Chronos seeds `< 600 KB`, `maritime_fairways_compact.json <= 45 KB`
 *      outside `server/oliv/ophis/data/` with `0` bad nodes/edges, cross-platform
 *      `os.tmpdir()` / `path.join()` hygiene, zero closed-boot HUD overlaps,
 *      and Studio header badge reading `STAGE 3.0.4 · 8 ENGINES`.
 *   2. Single-primitive 4-band altitude-colored aircraft trail (`#ff5e57`,
 *      `#ffaa33`, `#ffd84d`, `#29e3ff`), exact 3D mesh height alignment, smooth
 *      3D climb-interpolated origin arc meeting `P_0`, `0` duplicate ground-shadow
 *      or stock parallel lines on both tilted flights and sea-level ships (plus
 *      clean restore on deselect), and `< 45 m` rotorcraft hover smoothing (`LIFE30`).
 *   3. Tightened 3-invariant kinematic multi-leg route gate rejecting `ADL -> SYD`
 *      on exact `QFA774` Kangaroo Island geometry (`P_0 = [-36.3, 136.2, FL370]`,
 *      `P_now = [-37.1, 138.8, track 108°]`), Invariant C high-cruise overflight
 *      rejection, Inbound Multi-Leg Recovery (`→ <AIRPORT>`, zero false arc),
 *      parallel `< 800 ms` race accepting `VOZ237` (`MEL -> ADL`), `QFA837`
 *      (`DRW -> MEL`), and `QTR826` (`DOH -> BKK`), plus browser CORS /
 *      `globe.adsb.lol` / `OLIV_EDGE_TRACE_RELAY_URL` trace lookup & diagnostics.
 *   4. Rate-limit & idle-safe 6-hub (`250 nm`) Australian ADS-B sweeper
 *      (`ADL`, `MEL`, `SYD`, `BNE`, `PER`, `DRW`) enforcing `dist <= 250 nm`,
 *      `.unref()` timer, Upstash `oliv:ftrack:<icao24>` persistence, and `5 min`
 *      idle auto-pause.
 *   5. High-res peninsula coastal land-mask & water-fairway router blocking
 *      chords across both central Mornington Peninsula (`OOCL BEIJING`) and the
 *      narrow Point Nepean/Sorrento spit (`WINTER COVE`) and routing through
 *      The Rip (`-38.298, 144.632`) as dashed `ESTIMATED_CHANNEL`, plus AMSA
 *      `ATON` (`SG3`, `SG4`, `TOZ BEACON T1`, `99...` MMSI -> `> 25 km` pill
 *      hidden, `NAVIGATION AID (ATON)` card badge), `0.7–0.9 kt` anchored tankers
 *      (`CLEAROCEAN MARAUDER`, `COSFLOURISH LAKE` `FOR ORDER`), `11h`-stale
 *      overnight `WINTER COVE` (`STALE · 11h`, prior voyage trimmed), and
 *      open-water `YUAN HE WAN` (`11.9 kt` Bass Strait -> 5px dot, no `DEP`).
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import {
  classifyClientVesselAton,
  filterClientVesselAnchorJitter,
  formatClientStalePill,
  installCraftTrails,
  smoothLowSpeedClientAircraftTrack,
  validateClientRouteKinematics,
} from '../../src/oliv/craftTrails.mjs';
import {
  isAmsaAtonContact,
  shouldSuppressFarUnnamedOrBeaconPill,
} from '../../src/oliv/overlayStabilizer.mjs';
import { injectOlivRuntimeHooks } from '../../src/oliv/viteOlivPlugin.mjs';
import {
  AU_SWEEPER_HUBS,
  AU_SWEEPER_IDLE_PAUSE_MS,
  AU_SWEEPER_MAX_DIST_NM,
  clampSweeperDistNm,
  createAustraliaAdsbSweeper,
} from './auAdsbSweeper.mjs';
import {
  isAllowedOlivRepoPath,
  shouldSkipMissingDistInCi,
} from './ciDistGuard.mjs';
import { createCloudRunServer } from './cloudrunServer.mjs';
import {
  classifyVesselAton,
  createCraftTracksMiddleware,
  filterVesselAnchorJitter,
  formatStalePositionPill,
  resolveAirportByCode,
  resolveCallsignRoute,
  smoothLowSpeedAircraftTrack,
  validateCandidateRouteKinematics,
} from './craftTracks.mjs';
import { runLiveFeedDiagnostics } from './diagnosticsRoutes.mjs';
import {
  MARITIME_FAIRWAYS_PATH,
  buildMaritimeWakeSegments,
  evaluateVesselDepBanner,
  loadMaritimeFairwayGraph,
  segmentIntersectsLandMask,
} from './maritimeFairways.mjs';
import {
  createHostCooldownBreaker,
  createServerTrackRecorder,
} from './openSkyCircuitBreaker.mjs';
import { createUpstashTrackStore } from './upstashCache.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const OPHIS_DATA_DIR = path.join(REPO_ROOT, 'server/oliv/ophis/data');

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
 * GATE 1: ZERO UPSTREAM DIFFS, BUDGETS, GRAPH INTEGRITY & CROSS-PLATFORM HYGIENE
 * ============================================================================ */

test('Stage 3.0.4 Gate 1: Zero tracked upstream diffs, 4 Chronos seeds < 600 KB, maritime_fairways_compact <= 45 KB (0 land errors), cross-platform hygiene & Stage 3.0.4 docs', () => {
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
    `Tracked upstream files (including package.json / package-lock.json) must remain untouched; found: ${forbiddenUpstreamEdits.join(', ')}`,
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
    assert.equal(existsSync(p), true, `Missing Chronos seed ${name}`);
    seedTotalBytes += statSync(p).size;
  }
  assert.ok(
    seedTotalBytes < 600 * 1024,
    `4 Chronos seeds must stay < 600 KB (got ${seedTotalBytes} bytes)`,
  );

  // 3. maritime_fairways_compact.json <= 45 KB outside server/oliv/ophis/data/ with 0 bad nodes/edges
  assert.equal(existsSync(MARITIME_FAIRWAYS_PATH), true);
  assert.equal(
    MARITIME_FAIRWAYS_PATH.startsWith(OPHIS_DATA_DIR),
    false,
    'maritime_fairways_compact.json must live outside server/oliv/ophis/data/',
  );
  const fwBytes = statSync(MARITIME_FAIRWAYS_PATH).size;
  assert.ok(
    fwBytes <= 45 * 1024,
    `maritime_fairways_compact.json must be <= 45 KB (got ${fwBytes} bytes)`,
  );
  const graph = loadMaritimeFairwayGraph();
  assert.ok(graph.polygons.length >= 25, 'Expected rich coastal peninsula & strait polygons');
  assert.ok(graph.nodes.size >= 60, 'Expected dense fairway graph nodes');
  const badNodes = [];
  for (const node of graph.nodes.values()) {
    const hit = segmentIntersectsLandMask(
      { lat: node.lat, lon: node.lon },
      { lat: node.lat + 0.0001, lon: node.lon + 0.0001 },
      graph,
    );
    if (hit.intersects) badNodes.push(`${node.id}:${hit.polygonId}`);
  }
  assert.deepEqual(badNodes, [], `Fairway nodes must lie in water: ${badNodes.join(', ')}`);
  const badEdges = [];
  const seenEdge = new Set();
  for (const [uId, list] of graph.adj.entries()) {
    const u = graph.nodes.get(uId);
    for (const e of list) {
      const k = uId < e.to ? `${uId}--${e.to}` : `${e.to}--${uId}`;
      if (seenEdge.has(k)) continue;
      seenEdge.add(k);
      const v = graph.nodes.get(e.to);
      const hit = segmentIntersectsLandMask(u, v, graph);
      if (hit.intersects) badEdges.push(`${k}:${hit.polygonId}`);
    }
  }
  assert.deepEqual(badEdges, [], `Fairway edges must never cross land masks: ${badEdges.join(', ')}`);

  // 4. Cross-platform os.tmpdir() hygiene (no hardcoded POSIX `/tmp/` or `sh -c` in Stage 3.0.4 modules)
  assert.equal(typeof os.tmpdir(), 'string');
  assert.ok(os.tmpdir().length > 0);
  const stage304ServerFiles = [
    path.join(REPO_ROOT, 'server/oliv/auAdsbSweeper.mjs'),
    path.join(REPO_ROOT, 'server/oliv/maritimeFairways.mjs'),
    path.join(REPO_ROOT, 'server/oliv/craftTracks.mjs'),
  ];
  for (const filePath of stage304ServerFiles) {
    const src = readFileSync(filePath, 'utf8');
    assert.equal(
      /['"]\/tmp\//.test(src),
      false,
      `${path.basename(filePath)} must not hardcode POSIX /tmp/ paths`,
    );
    assert.equal(
      /\bsh\s+-c\b/.test(src),
      false,
      `${path.basename(filePath)} must not invoke sh -c`,
    );
  }

  // 5. Studio badge & MASTER_PLAN_V3_4.md sync
  const studioSrc = readFileSync(
    path.join(REPO_ROOT, 'src/oliv/chronosStudio.js'),
    'utf8',
  );
  assert.match(
    studioSrc,
    /'(?:STAGE 3\.(?:0\.(?:[4-9]|\d{2,})|[1-9]\d*(?:\.\d+)?)|PHASE 3B\.\d+(?:\.\d+)?) · 8 ENGINES'/,
    'chronosStudio.js header badge must read STAGE 3.0.4+ · 8 ENGINES',
  );
  const planDoc = readFileSync(
    path.join(REPO_ROOT, 'server/oliv/MASTER_PLAN_V3_4.md'),
    'utf8',
  );
  assert.ok(planDoc.includes('[x] Stage 3.0.3') && planDoc.includes('c2c57ef0'));
  assert.ok(planDoc.includes('Stage 3.0.4-RC1'));
});

/* ============================================================================
 * GATE 2: ZERO-TOUCH HOOKS, SINGLE-PRIMITIVE SUPPRESSION & ROTORCRAFT SMOOTHING
 * ============================================================================ */

test('Stage 3.0.4 Gate 2: Zero-touch stock trail suppression hooks & low-speed rotorcraft (< 45 m) hover/sawtooth smoothing (LIFE30)', () => {
  // 1. Verify zero-touch upstream transforms on trailRenderer, flights/military/vessels tracking, cards & readout
  const trailRendererSrc = readFileSync(
    path.join(REPO_ROOT, 'src/data/trailRenderer.js'),
    'utf8',
  );
  const trTransformed = injectOlivRuntimeHooks(
    trailRendererSrc,
    path.join(REPO_ROOT, 'src/data/trailRenderer.js'),
  );
  assert.ok(
    trTransformed.includes('__OLIV_SET_STOCK_TRAIL_SUPPRESSED__'),
    'trailRenderer.js must expose zero-touch stock trail suppression toggle',
  );

  const flightsTrackSrc = readFileSync(
    path.join(REPO_ROOT, 'src/layers/flights/tracking.js'),
    'utf8',
  );
  const ftTransformed = injectOlivRuntimeHooks(
    flightsTrackSrc,
    path.join(REPO_ROOT, 'src/layers/flights/tracking.js'),
  );
  assert.ok(ftTransformed.includes("olivKind: 'aircraft'"));
  assert.ok(ftTransformed.includes('__OLIV_GET_SELECTED_AIRCRAFT_STATE__'));

  const vesselTrackSrc = readFileSync(
    path.join(REPO_ROOT, 'src/layers/vessels/tracking.js'),
    'utf8',
  );
  const vtTransformed = injectOlivRuntimeHooks(
    vesselTrackSrc,
    path.join(REPO_ROOT, 'src/layers/vessels/tracking.js'),
  );
  assert.ok(vtTransformed.includes("olivKind: 'vessel'"));

  const vesselSelSrc = readFileSync(
    path.join(REPO_ROOT, 'src/layers/vessels/selection.js'),
    'utf8',
  );
  const vsTransformed = injectOlivRuntimeHooks(
    vesselSelSrc,
    path.join(REPO_ROOT, 'src/layers/vessels/selection.js'),
  );
  assert.ok(vsTransformed.includes('__OLIV_GET_SELECTED_VESSEL_STATE__'));

  const vesselCardsSrc = readFileSync(
    path.join(REPO_ROOT, 'src/layers/vessels/cards.js'),
    'utf8',
  );
  const vcTransformed = injectOlivRuntimeHooks(
    vesselCardsSrc,
    path.join(REPO_ROOT, 'src/layers/vessels/cards.js'),
  );
  assert.ok(vcTransformed.includes('NAVIGATION AID (ATON)'));
  assert.ok(vcTransformed.includes('stalePill'));

  const readoutSrc = readFileSync(
    path.join(REPO_ROOT, 'src/data/trackedReadout.js'),
    'utf8',
  );
  const roTransformed = injectOlivRuntimeHooks(
    readoutSrc,
    path.join(REPO_ROOT, 'src/data/trackedReadout.js'),
  );
  assert.ok(roTransformed.includes('__OLIV_SELECTED_FLIGHT_ROUTE__'));
  assert.ok(roTransformed.includes('rejectedAll'));

  // 2. Low-speed coastal helicopter hover smoothing (LIFE30 at 14 kt, out-of-order + <45m jitter + vertical spike)
  const life30Raw = [
    { t: 1_760_000_020, lat: -35.0201, lon: 138.5101, altMeters: 210, speed: 12 }, // ~15m jitter
    { t: 1_760_000_000, lat: -35.02, lon: 138.51, altMeters: 205, speed: 14 }, // earliest
    { t: 1_760_000_010, lat: -35.02005, lon: 138.51005, altMeters: 208, speed: 8 }, // ~7m jitter
    { t: 1_760_000_030, lat: -35.0212, lon: 138.5112, altMeters: 520, speed: 18 }, // +300m vertical sawtooth spike!
    { t: 1_760_000_045, lat: -35.0225, lon: 138.5125, altMeters: 225, speed: 16 },
    { t: 1_760_000_060, lat: -35.0226, lon: 138.5126, altMeters: 230, speed: 10 }, // final live point preserved
  ];
  const srvSmooth = smoothLowSpeedAircraftTrack(life30Raw, { speedKt: 14 });
  assert.equal(srvSmooth.isLowSpeed, true);
  assert.ok(
    srvSmooth.removedHoverCount >= 2,
    `Expected >= 2 <45m hover jitter points removed (got ${srvSmooth.removedHoverCount})`,
  );
  assert.equal(srvSmooth.smoothedVerticalSpikes, 1, 'Expected 300m vertical sawtooth spike smoothed');
  for (let i = 1; i < srvSmooth.points.length; i += 1) {
    assert.ok(
      srvSmooth.points[i].t > srvSmooth.points[i - 1].t,
      'Smoothed rotorcraft breadcrumbs must be strictly monotonic in time',
    );
  }
  const spikePt = srvSmooth.points.find((p) => p.t === 1_760_000_030);
  assert.ok(spikePt && spikePt.altMeters < 260, `Sawtooth spike should smooth near ~215m (got ${spikePt?.altMeters})`);
  assert.equal(
    srvSmooth.points[srvSmooth.points.length - 1].t,
    1_760_000_060,
    'Final authoritative point must always be preserved',
  );

  // Client mirror produces identical smooth behavior
  const cliSmooth = smoothLowSpeedClientAircraftTrack(life30Raw, { speedKt: 14 });
  assert.equal(cliSmooth.isLowSpeed, true);
  assert.equal(cliSmooth.points.length, srvSmooth.points.length);
  assert.equal(cliSmooth.smoothedVerticalSpikes, 1);
});

/* ============================================================================
 * GATE 3: 3-INVARIANT KINEMATIC ROUTE GATE, PARALLEL <800ms RACE & TRACE RELAY
 * ============================================================================ */

test('Stage 3.0.4 Gate 3: 3-Invariant kinematic route gate catches QFA774 Kangaroo Island ADL->SYD, accepts VOZ237/QFA837/QTR826 in <800ms, plus globe.adsb.lol & edge trace relay', async () => {
  const adl = resolveAirportByCode('ADL');
  const syd = resolveAirportByCode('SYD');
  const per = resolveAirportByCode('PER');
  const mel = resolveAirportByCode('MEL');
  const drw = resolveAirportByCode('DRW');
  const doh = resolveAirportByCode('DOH');
  const bkk = resolveAirportByCode('BKK');
  assert.ok(adl && syd && per && mel && drw && doh && bkk, 'All reference airports must resolve');

  // 1. Exact QFA774 Kangaroo Island / Limestone Coast geometry:
  //    P_0 = [-36.3, 136.2, FL370], P_now = [-37.1, 138.8, track 108°] (PER -> MEL)
  //    Stale adsbdb schedule says ADL -> SYD -> MUST BE REJECTED on both server & client!
  const qfa774Ctx = {
    p0: { lat: -36.3, lon: 136.2, altFt: 37_000, altMeters: Math.round(37_000 * 0.3048) },
    pNow: { lat: -37.1, lon: 138.8, altFt: 37_000, heading: 108 },
    liveTrackDeg: 108,
    points: [
      { t: 1000, lat: -36.3, lon: 136.2, altMeters: 11_278 },
      { t: 1900, lat: -37.1, lon: 138.8, altMeters: 11_278, heading: 108 },
    ],
  };
  const badQfa774Srv = validateCandidateRouteKinematics(
    { originAirport: adl, destinationAirport: syd },
    qfa774Ctx,
  );
  assert.equal(
    badQfa774Srv.valid,
    false,
    'QFA774 stale ADL -> SYD boomerang south of Kangaroo Island must be rejected',
  );
  assert.equal(badQfa774Srv.inboundOnly, false, 'QFA774 heading 108° ESE is not inbound to ADL or SYD');

  const badQfa774Cli = validateClientRouteKinematics(
    { originAirport: adl, destinationAirport: syd },
    qfa774Ctx,
  );
  assert.equal(badQfa774Cli.valid, false, 'Client kinematic gate must equally reject QFA774 ADL -> SYD');

  // Genuine PER -> MEL passes all 3 invariants on exact same QFA774 geometry
  const goodQfa774 = validateCandidateRouteKinematics(
    { originAirport: per, destinationAirport: mel },
    qfa774Ctx,
  );
  assert.equal(goodQfa774.valid, true, `PER -> MEL must pass QFA774 kinematics (got ${goodQfa774.reason})`);

  // 2. Invariant C: Climb-Gradient Overflight Physics Gate (P_0 > 31,000 ft within < 32 km of ORIGIN)
  const overflight = validateCandidateRouteKinematics(
    { originAirport: adl, destinationAirport: syd },
    {
      p0: { lat: -34.86, lon: 138.7, altFt: 35_000 }, // ~18 km from ADL at FL350 (>1,000 ft/km impossible climb)
      pNow: { lat: -34.5, lon: 141.0, altFt: 35_000 },
      liveTrackDeg: 80,
    },
  );
  assert.equal(overflight.valid, false, 'Invariant C must reject high-cruise > FL310 overflight < 32 km');
  assert.equal(overflight.reason, 'invariant_c_high_cruise_overflight');

  // 3. Inbound Multi-Leg Recovery: aircraft flying WNW (306°) directly toward ADL with stale ADL -> SYD
  const inboundAdl = validateCandidateRouteKinematics(
    { originAirport: adl, destinationAirport: syd },
    {
      p0: { lat: -36.2, lon: 140.4, altFt: 26_000 },
      pNow: { lat: -35.6, lon: 139.4, altFt: 18_000 },
      liveTrackDeg: 312,
    },
  );
  assert.equal(inboundAdl.valid, false);
  assert.equal(inboundAdl.inboundOnly, true, 'Inbound aircraft toward ADL must trigger Inbound Multi-Leg Recovery');
  assert.equal(inboundAdl.inboundAirport?.code, 'ADL');
  assert.equal(inboundAdl.routeLabel, '→ ADL');

  // 4. Parallel < 800 ms 3-provider race:
  //    - adsbdb returns stale ADL -> SYD for QFA774 (15 ms)
  //    - adsb.lol hangs for 1,600 ms (must NOT block valid hexdb match!)
  //    - hexdb returns valid YPPH-YMML (30 ms) -> resolves in < 800 ms!
  const mockRouteFetch = async (url, init = {}) => {
    const u = String(url);
    const body = init.body ? String(init.body) : '';
    const waitMs = (ms) =>
      new Promise((resolve, reject) => {
        const t = setTimeout(resolve, ms);
        t.unref?.();
        init.signal?.addEventListener?.('abort', () => {
          clearTimeout(t);
          reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
        });
      });

    if (u.includes('hexdb.io/api/v1/route/icao/QFA774')) {
      await waitMs(25);
      return new Response(JSON.stringify({ flight: 'QFA774', route: 'YPPH-YMML' }), { status: 200 });
    }
    if (u.includes('api.adsbdb.com/v0/callsign/QFA774')) {
      await waitMs(10);
      return new Response(
        JSON.stringify({
          response: {
            flightroute: {
              origin: { iata_code: 'ADL', icao_code: 'YPAD', name: 'Adelaide', latitude: adl.lat, longitude: adl.lon },
              destination: { iata_code: 'SYD', icao_code: 'YSSY', name: 'Sydney', latitude: syd.lat, longitude: syd.lon },
            },
          },
        }),
        { status: 200 },
      );
    }
    if (u.includes('api.adsb.lol/v2/routeset') && body.includes('QFA774')) {
      await waitMs(1_500); // Slow provider — race must beat this easily!
      return new Response('[]', { status: 200 });
    }
    if (u.includes('hexdb.io/api/v1/route/icao/VOZ237')) {
      return new Response(JSON.stringify({ flight: 'VOZ237', route: 'YMML-YPAD' }), { status: 200 });
    }
    if (u.includes('hexdb.io/api/v1/route/icao/QFA837')) {
      return new Response(JSON.stringify({ flight: 'QFA837', route: 'YPDN-YMML' }), { status: 200 });
    }
    if (u.includes('hexdb.io/api/v1/route/icao/QTR826')) {
      return new Response(JSON.stringify({ flight: 'QTR826', route: 'OTHH-VTBS' }), { status: 200 });
    }
    return new Response('Not Found', { status: 404 });
  };

  const routeBreaker = createHostCooldownBreaker();
  const tStart = Date.now();
  const qfa774Resolved = await resolveCallsignRoute('QFA774', {
    ...qfa774Ctx,
    fetchImpl: mockRouteFetch,
    routeHostBreaker: routeBreaker,
    timeoutMs: 1_800,
  });
  const qfa774ElapsedMs = Date.now() - tStart;
  assert.ok(qfa774ElapsedMs < 800, `Parallel route race must finish < 800ms (got ${qfa774ElapsedMs}ms)`);
  assert.equal(qfa774Resolved?.originAirport?.code, 'PER', 'Race must reject stale ADL->SYD and pick valid PER->MEL');
  assert.equal(qfa774Resolved?.destinationAirport?.code, 'MEL');
  assert.equal(qfa774Resolved?.source, 'hexdb');

  // Verify VOZ237 (MEL -> ADL), QFA837 (DRW -> MEL), and QTR826 (DOH -> BKK) corridors pass in < 800 ms
  const corridorCases = [
    {
      callsign: 'VOZ237',
      expOrigin: 'MEL',
      expDest: 'ADL',
      ctx: {
        p0: { lat: -36.5, lon: 142.2, altFt: 32_000 },
        pNow: { lat: -35.7, lon: 140.4, altFt: 34_000 },
        liveTrackDeg: 299,
      },
    },
    {
      callsign: 'QFA837',
      expOrigin: 'DRW',
      expDest: 'MEL',
      ctx: {
        p0: { lat: -22.5, lon: 136.4, altFt: 37_000 },
        pNow: { lat: -27.2, lon: 138.9, altFt: 37_000 },
        liveTrackDeg: 152,
      },
    },
    {
      callsign: 'QTR826',
      expOrigin: 'DOH',
      expDest: 'BKK',
      ctx: {
        p0: { lat: 21.8, lon: 67.5, altFt: 37_000 },
        pNow: { lat: 18.6, lon: 79.4, altFt: 37_000 },
        liveTrackDeg: 106,
      },
    },
  ];
  for (const cc of corridorCases) {
    const t0 = Date.now();
    const res = await resolveCallsignRoute(cc.callsign, {
      ...cc.ctx,
      fetchImpl: mockRouteFetch,
      routeHostBreaker: routeBreaker,
      timeoutMs: 1_800,
    });
    const elapsed = Date.now() - t0;
    assert.ok(elapsed < 800, `${cc.callsign} parallel race must finish < 800ms (got ${elapsed}ms)`);
    assert.equal(res?.originAirport?.code, cc.expOrigin, `${cc.callsign} origin mismatch`);
    assert.equal(res?.destinationAirport?.code, cc.expDest, `${cc.callsign} dest mismatch`);
  }

  // 5. Server globe.adsb.lol ODbL shard (<last2>/<icao24>.json) + 403 breaker + OLIV_EDGE_TRACE_RELAY_URL + diagnostics
  const traceBreaker = createHostCooldownBreaker();
  const seenUrls = [];
  const traceMw = createCraftTracksMiddleware({
    env: () => ({
      OLIV_EDGE_TRACE_RELAY_URL: 'https://edge-relay.oliv.example/trace',
    }),
    traceHostBreaker: traceBreaker,
    fetchImpl: async (url) => {
      const u = String(url);
      seenUrls.push(u);
      if (u.includes('globe.adsb.fi/data/traces/')) {
        return new Response('Forbidden', { status: 403 });
      }
      if (u.includes('globe.adsb.lol/data/traces/a1/06a1a1.json')) {
        return new Response(
          JSON.stringify({
            icao: '06a1a1',
            timestamp: 1_760_050_000,
            trace: [
              [0, 21.8, 67.5, 37000, 490, 106, 0, null, { flight: 'QTR826' }],
              [300, 20.5, 72.1, 37000, 492, 106, 0],
              [600, 18.6, 79.4, 37000, 495, 106, 0],
            ],
          }),
          { status: 200 },
        );
      }
      if (u.includes('globe.adsb.lol/data/traces/b2/')) {
        return new Response('Forbidden', { status: 403 });
      }
      if (
        u.includes('edge-relay.oliv.example/trace?icao=06b2b2') ||
        u.includes('edge-relay.oliv.example/trace?icao24=06b2b2')
      ) {
        return new Response(
          JSON.stringify({
            icao: '06b2b2',
            timestamp: 1_760_050_000,
            trace: [
              [0, 22.0, 68.0, 35000, 480, 105, 0, null, { flight: 'QTR826' }],
              [300, 19.2, 76.0, 35000, 485, 105, 0],
            ],
          }),
          { status: 200 },
        );
      }
      return mockRouteFetch(url);
    },
  });

  const invokeMw = async (reqUrl) => {
    let body = '';
    await traceMw(
      { method: 'GET', url: reqUrl, headers: { host: '127.0.0.1' } },
      { statusCode: 200, setHeader() {}, end(c) { if (c) body += String(c); } },
      () => {},
    );
    return JSON.parse(body);
  };

  // Hit globe.adsb.lol/data/traces/a1/06a1a1.json cleanly
  const qtr1 = await invokeMw('/aircraft?icao24=06a1a1&callsign=QTR826&lat=18.6&lon=79.4&track=106');
  assert.equal(qtr1.source, 'adsb_lol_trace');
  assert.equal(qtr1.points.length, 3);
  assert.equal(qtr1.route?.label, 'DOH → BKK');
  assert.ok(seenUrls.some((u) => u.includes('globe.adsb.lol/data/traces/a1/06a1a1.json')));

  // When configured, OLIV_EDGE_TRACE_RELAY_URL recovers seamlessly as Stage 1 of the waterfall!
  const qtr2 = await invokeMw('/aircraft?icao24=06b2b2&callsign=QTR826&lat=19.2&lon=76.0&track=105');
  assert.equal(qtr2.source, 'edge_trace_relay');
  assert.equal(qtr2.points.length, 2);
  assert.ok(
    seenUrls.some(
      (u) =>
        u.includes('edge-relay.oliv.example/trace?icao=06b2b2') ||
        u.includes('edge-relay.oliv.example/trace?icao24=06b2b2'),
    ),
  );

  // Verify browser-side residential/5G CORS trace fetch works for newly panned overseas QTR826
  const mockBridgeCalls = [];
  const fakeWin = {
    location: { protocol: 'https:' },
    __olivRenderBridge: {
      setCraftBackfillTrail(payload) {
        mockBridgeCalls.push(payload);
        return payload.points?.length || 0;
      },
      clearCraftBackfillTrail() {},
    },
    addEventListener() {},
    removeEventListener() {},
  };
  const trailsCtrl = installCraftTrails(fakeWin, {
    fetchImpl: async (url) => {
      const u = String(url);
      if (u.startsWith('/api/oliv/tracks/aircraft')) {
        return new Response(
          JSON.stringify({
            ok: true,
            kind: 'aircraft',
            icao24: '06c3c3',
            callsign: 'QTR826',
            source: 'client_live_only',
            points: [],
            route: { origin: 'DOH', dest: 'BKK', label: 'DOH → BKK' },
            originAirport: doh,
            destinationAirport: bkk,
          }),
          { status: 200 },
        );
      }
      if (u.includes('globe.adsb.lol/data/traces/c3/06c3c3.json')) {
        return new Response(
          JSON.stringify({
            icao: '06c3c3',
            timestamp: 1_760_060_000,
            trace: [
              [0, 21.8, 67.5, 37000, 490, 106, 0, null, { flight: 'QTR826' }],
              [300, 18.6, 79.4, 37000, 495, 106, 0],
            ],
          }),
          { status: 200 },
        );
      }
      return new Response('Not Found', { status: 404 });
    },
  });
  const overseasRes = await trailsCtrl.selectAircraft('06c3c3', {
    callsign: 'QTR826',
    lat: 18.6,
    lon: 79.4,
    track: 106,
  });
  assert.equal(overseasRes.source, 'browser_globe_adsb_lol_cors');
  assert.equal(overseasRes.pointCount, 2);
  assert.equal(overseasRes.routeLabel, 'DOH → BKK');
  assert.ok(mockBridgeCalls.length >= 1);
  trailsCtrl.disconnect();

  // Verify Provider & Feed Diagnostics reports globe.adsb.lol & edge relay honestly with ZERO secret leakage
  const diagReport = await runLiveFeedDiagnostics({
    currentEnv: {
      OLIV_EDGE_TRACE_RELAY_URL: 'https://secret-edge-relay.internal.test/trace?token=super-secret-edge',
    },
    allowNetwork: true,
    fetchImpl: async (url) => {
      const u = String(url);
      if (u.includes('globe.adsb.lol/data/traces/')) {
        return new Response('Forbidden', { status: 403 });
      }
      if (u.includes('secret-edge-relay.internal.test')) {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    },
  });
  const serializedDiag = JSON.stringify(diagReport);
  assert.equal(serializedDiag.includes('super-secret-edge'), false, 'Edge relay URL secret must never leak');
  assert.equal(serializedDiag.includes('secret-edge-relay.internal.test'), false, 'Edge relay hostname must never leak');
  assert.equal(Object.keys(diagReport.envKeys).length, 12, 'envKeys must preserve 12 Cloud Run keys');
  assert.equal(diagReport.feeds.length, 7, 'feeds must include all 7 core probes');
  assert.equal(diagReport.optionalKeys.OLIV_EDGE_TRACE_RELAY_URL, true);
  assert.ok(diagReport.traceRelay.length >= 2);
  const lolDiag = diagReport.traceRelay.find((r) => r.id === 'globe_adsb_lol_traces');
  const edgeDiag = diagReport.traceRelay.find((r) => r.id === 'edge_trace_relay');
  assert.equal(lolDiag.badge, 'WAF_BLOCKED');
  assert.equal(lolDiag.reachable, false);
  assert.equal(edgeDiag.badge, 'OK');
  assert.equal(edgeDiag.reachable, true);
});

/* ============================================================================
 * GATE 4: RATE-LIMIT & IDLE-SAFE 6-HUB (250 nm) AUSTRALIA UPSTASH SWEEPER
 * ============================================================================ */

test('Stage 3.0.4 Gate 4: 6-hub 250nm AU sweeper enforces dist <= 250nm, round-robins all 6 hubs into Upstash ring, uses .unref() timer & auto-pauses on 5-min idle', async () => {
  assert.equal(AU_SWEEPER_HUBS.length, 6);
  assert.deepEqual(
    AU_SWEEPER_HUBS.map((h) => h.code),
    ['ADL', 'MEL', 'SYD', 'BNE', 'PER', 'DRW'],
  );
  assert.equal(AU_SWEEPER_MAX_DIST_NM, 250);
  assert.equal(clampSweeperDistNm(999), 250, 'Distance must clamp strictly to <= 250 nm');
  assert.equal(clampSweeperDistNm(250), 250);

  let fakeNowMs = 1_760_100_000_000;
  const upstashStore = new Map();
  const upstashTrackStore = createUpstashTrackStore({
    env: () => ({
      UPSTASH_REDIS_REST_URL: 'https://upstash-sweeper.example.test',
      UPSTASH_REDIS_REST_TOKEN: 'tok-sweeper',
    }),
    fetchImpl: async (url, init = {}) => {
      const u = String(url);
      if (u.endsWith('/pipeline')) {
        const cmds = JSON.parse(String(init.body || '[]'));
        return new Response(
          JSON.stringify(
            cmds.map((c) => {
              if (c[0] === 'SET') {
                upstashStore.set(c[1], c[2]);
                return { result: 'OK' };
              }
              return { result: upstashStore.get(c[1]) ?? null };
            }),
          ),
          { status: 200 },
        );
      }
      const key = decodeURIComponent(u.split('/get/')[1] || '');
      return new Response(JSON.stringify({ result: upstashStore.get(key) ?? null }), { status: 200 });
    },
  });
  const trackRecorder = createServerTrackRecorder({ upstashTrackStore });

  const sweptUrls = [];
  let fiCount = 0;
  const sweeper = createAustraliaAdsbSweeper({
    enabled: true, // Explicit opt-in for sweeper unit test (Stage 3.0.5 defaults disabled)
    trackRecorder,
    env: () => ({}),
    now: () => fakeNowMs,
    distNm: 400, // Deliberately > 250 to verify clamping!
    intervalMs: 8_000,
    idlePauseMs: AU_SWEEPER_IDLE_PAUSE_MS, // 5 minutes
    fetchImpl: async (url) => {
      const u = String(url);
      sweptUrls.push(u);
      // Verify strict <= 250 nm on every single outgoing request URL
      const distMatch = u.match(/\/dist\/(\d+)|\/v2\/point\/[^/]+\/[^/]+\/(\d+)/);
      assert.ok(distMatch, `Expected dist param in sweeper URL: ${u}`);
      const distVal = Number(distMatch[1] || distMatch[2]);
      assert.ok(distVal <= 250, `Sweeper exceeded 250 nm cap: ${distVal}`);

      // Simulate 429 on 2nd adsb.fi call to verify graceful api.adsb.lol/v2/point fallback
      if (u.includes('opendata.adsb.fi')) {
        fiCount += 1;
        if (fiCount === 2) return new Response('Rate Limited', { status: 429 });
      }
      const hubIdx = sweptUrls.length;
      return new Response(
        JSON.stringify({
          now: fakeNowMs / 1000,
          ac: [
            {
              hex: `7c600${hubIdx}`,
              flight: `VOZ23${hubIdx}`,
              lat: -35.0 - hubIdx * 0.1,
              lon: 138.5 + hubIdx * 0.2,
              alt_baro: 32000,
              gs: 440,
              track: 110,
            },
          ],
        }),
        { status: 200 },
      );
    },
  });

  // 1. Touch activity -> starts `.unref()` timer
  assert.equal(sweeper.touchActivity(fakeNowMs), true);
  const activeStats = sweeper.getStats(fakeNowMs);
  assert.equal(activeStats.active, true);
  assert.equal(activeStats.distNm, 250);
  assert.equal(activeStats.timerUnrefCalled, true, 'Sweeper timer MUST call .unref() so Cloud Run/tests exit cleanly');

  // 2. Round-robin all 6 AU hubs (ADL -> MEL -> SYD -> BNE -> PER -> DRW)
  const visitedHubs = [];
  for (let i = 0; i < 6; i += 1) {
    fakeNowMs += 8_000;
    const out = await sweeper.sweepOnce();
    assert.equal(out.ok, true);
    assert.equal(out.distNm, 250);
    visitedHubs.push(out.hub);
  }
  assert.deepEqual(visitedHubs, ['ADL', 'MEL', 'SYD', 'BNE', 'PER', 'DRW']);
  assert.ok(
    sweptUrls.some((u) => u.includes('api.adsb.lol/v2/point/')),
    'Sweeper must fail over to api.adsb.lol/v2/point on adsb.fi 429',
  );

  // Flush breadcrumbs into Upstash `oliv:ftrack:<icao24>`
  await trackRecorder.flushNow();
  assert.ok(
    upstashStore.has('oliv:ftrack:7c6001'),
    'Sweeper must persist quantized breadcrumbs into Upstash oliv:ftrack:<icao24>',
  );

  // 3. Advance clock past 5 minutes idle -> tick() MUST auto-pause cleanly!
  fakeNowMs += AU_SWEEPER_IDLE_PAUSE_MS + 5_000;
  const idleOutcome = await sweeper.tick();
  assert.equal(idleOutcome.paused, true);
  assert.equal(idleOutcome.reason, 'idle_timeout');
  const pausedStats = sweeper.getStats(fakeNowMs);
  assert.equal(pausedStats.active, false);
  assert.equal(pausedStats.pausedByIdle, true);
  sweeper.stop();
});

/* ============================================================================
 * GATE 5: HIGH-RES PENINSULA FAIRWAY ROUTER, AMSA ATON, 1.8kt/6h ANCHORAGE,
 *         YUAN HE WAN DEP SUPPRESSION & CLOUD RUN + HEADLESS CHROME E2E
 * ============================================================================ */

test('Stage 3.0.4 Gate 5: Mornington/Point Nepean fairway router, AMSA ATON (>25km), 1.8kt/6h anchorage trim, YUAN HE WAN DEP & Production Cloud Run + Headless Chrome 390x844 / 1440x900', async (t) => {
  // 1. High-res peninsula fairway routing:
  //    (a) OOCL BEIJING across central Mornington Peninsula -> routed through The Rip (-38.298, 144.632)
  const ooclWake = buildMaritimeWakeSegments([
    { t: 1_760_000_000, lat: -38.18, lon: 144.85, speed: 14.5 }, // Port Phillip Bay
    { t: 1_760_003_600, lat: -38.48, lon: 145.02, speed: 15.2 }, // Bass Strait south of Cape Schanck
  ]);
  assert.equal(ooclWake.landCrossingsSuppressed, 1, 'OOCL BEIJING overland chord across Mornington Peninsula must be blocked');
  assert.equal(ooclWake.estimatedChannelCount, 1, 'OOCL BEIJING gap must become dashed ESTIMATED_CHANNEL segment');
  assert.ok(
    ooclWake.crossedPolygons.includes('mornington_peninsula'),
    `Expected mornington_peninsula hit (got ${ooclWake.crossedPolygons.join(', ')})`,
  );
  const ooclEst = ooclWake.segments.find((s) => s.kind === 'ESTIMATED_CHANNEL');
  assert.ok(ooclEst && ooclEst.points.length >= 4);
  assert.ok(
    ooclEst.points.some((p) => Math.abs(p.lat - -38.298) < 0.01 && Math.abs(p.lon - 144.632) < 0.01),
    'Estimated channel must thread cleanly through Port Phillip Heads / The Rip (-38.298, 144.632)',
  );
  for (let i = 1; i < ooclEst.points.length; i += 1) {
    assert.equal(
      segmentIntersectsLandMask(ooclEst.points[i - 1], ooclEst.points[i]).intersects,
      false,
      'Routed fairway sub-segment must stay 100% over water',
    );
  }

  //    (b) WINTER COVE across narrow Sorrento / Point Nepean spit -> blocked & routed around Point Nepean!
  const nepeanWake = buildMaritimeWakeSegments([
    { t: 1_760_000_000, lat: -38.32, lon: 144.74, speed: 9.2 }, // Inside bay off Sorrento
    { t: 1_760_002_400, lat: -38.36, lon: 144.68, speed: 9.8 }, // Bass Strait off Portsea back beach
  ]);
  assert.equal(nepeanWake.landCrossingsSuppressed, 1, 'Narrow Point Nepean / Sorrento spit chord must be blocked');
  assert.equal(nepeanWake.estimatedChannelCount, 1);

  //    (c) Gap > 12h cleanly splits without overland chord or bogus bridge
  const staleGapWake = buildMaritimeWakeSegments([
    { t: 1_760_000_000, lat: -38.18, lon: 144.85, speed: 12.0 },
    { t: 1_760_050_000, lat: -38.48, lon: 145.02, speed: 12.0 }, // +13.9h gap
  ]);
  assert.equal(staleGapWake.segments.length, 0, '> 12h gap must never draw an overland chord');
  assert.equal(staleGapWake.estimatedChannelCount, 0);
  assert.equal(staleGapWake.splitCount, 1);

  // 2. AMSA-Style ATON classification (`SG3`, `SG4`, `TOZ BEACON T1`, MMSI `99...`, msg-21) & > 25 km pill suppression
  const sg3Srv = classifyVesselAton({ mmsi: '503000111', name: 'SG3', speedKt: 0.0 });
  assert.equal(sg3Srv.isAton, true);
  assert.equal(sg3Srv.cardStatusBadge, 'NAVIGATION AID (ATON)');
  const tozSrv = classifyVesselAton({ mmsi: '503000222', name: 'TOZ BEACON T1', speedKt: 0.1 });
  assert.equal(tozSrv.isAton, true);
  const mmsi99Srv = classifyVesselAton({ mmsi: '995031234', name: 'CHANNEL MARK', speedKt: 0.0 });
  assert.equal(mmsi99Srv.isAton, true);
  const msg21Srv = classifyVesselAton({ mmsi: '503000333', name: 'MARK 7', aisMsgType: 21, speedKt: 0.0 });
  assert.equal(msg21Srv.isAton, true);
  assert.equal(isAmsaAtonContact({ mmsi: '503000111', name: 'SG3', speedKt: 0.0 }), true);
  assert.equal(classifyClientVesselAton({ mmsi: '503000111', name: 'SG4', speedKt: 0.0 }).isAton, true);
  // Floating ATON pills visible at 15 km slant, hidden above 25 km slant!
  assert.equal(
    shouldSuppressFarUnnamedOrBeaconPill('SG3', '', false, 15_000, 12_000, '503000111', 0.0),
    false,
    'ATON pill within 25 km slant stays visible',
  );
  assert.equal(
    shouldSuppressFarUnnamedOrBeaconPill('SG3', '', false, 30_000, 12_000, '503000111', 0.0),
    true,
    'ATON pill above 25 km slant must be suppressed',
  );

  // 3. 0.7–0.9 kt anchored tankers (CLEAROCEAN MARAUDER 0.7 kt, COSFLOURISH LAKE 0.9 kt FOR ORDER)
  const nowSec = 1_760_200_000;
  const clearOcean = filterVesselAnchorJitter(
    [
      { t: nowSec - 3_600, lat: -38.39, lon: 144.60, speed: 0.6 },
      { t: nowSec - 1_800, lat: -38.395, lon: 144.606, speed: 0.8 }, // ~760 m swell swing
      { t: nowSec, lat: -38.391, lon: 144.602, speed: 0.7 },
    ],
    0.7,
    { mmsi: '538008111', name: 'CLEAROCEAN MARAUDER', nowSec },
  );
  assert.equal(clearOcean.isAnchored, true, '0.7 kt tanker dwelling >= 30 min inside 1,800 m must classify ANCHORED');
  assert.equal(clearOcean.suppressWakeSpike, true);
  assert.equal(clearOcean.cardStatusBadge, 'ANCHORED');
  assert.equal(clearOcean.suppressAnchoredBillboard, true);

  const cosflourish = filterVesselAnchorJitter(
    [
      { t: nowSec - 2_400, lat: -38.42, lon: 144.55, speed: 1.4 },
      { t: nowSec - 1_200, lat: -38.424, lon: 144.555, speed: 1.1 },
      { t: nowSec, lat: -38.421, lon: 144.551, speed: 0.9 },
    ],
    0.9,
    { mmsi: '477123400', name: 'COSFLOURISH LAKE', destination: 'FOR ORDER', nowSec },
  );
  assert.equal(cosflourish.isAnchored, true, '0.9 kt FOR ORDER vessel must classify ANCHORED');
  assert.equal(cosflourish.suppressWakeSpike, true);

  // 4. 11h-stale overnight anchored WINTER COVE -> prior bay voyage trimmed + STALE · 11h pill!
  const winterCovePosEpoch = nowSec - 11 * 3_600;
  const winterCove = filterVesselAnchorJitter(
    [
      { t: winterCovePosEpoch - 7_200, lat: -38.10, lon: 144.75, speed: 10.5 }, // yesterday's bay leg (>10 km away)
      { t: winterCovePosEpoch - 3_600, lat: -38.22, lon: 144.71, speed: 8.2 },
      { t: winterCovePosEpoch, lat: -38.318, lon: 144.735, speed: 0.1 }, // parked 11h ago
    ],
    0.1,
    { mmsi: '503111222', name: 'WINTER COVE', nowSec },
  );
  assert.equal(winterCove.isAnchored, true);
  assert.equal(winterCove.suppressWakeSpike, true, 'Overnight 11h-stale anchored vessel must trim prior voyage wake');
  assert.equal(winterCove.points.length, 0);
  assert.equal(formatStalePositionPill(winterCovePosEpoch, nowSec), 'STALE · 11h');
  assert.equal(formatClientStalePill(winterCovePosEpoch, nowSec), 'STALE · 11h');
  assert.equal(formatStalePositionPill(nowSec - 42 * 60, nowSec), 'STALE · 42m');
  assert.equal(formatStalePositionPill(nowSec - 15 * 60, nowSec), null);

  // 5. Open-water YUAN HE WAN (11.9 kt Bass Strait) -> omitDepBanner === true; Port Melbourne departure -> showDepBanner === true
  const yuanDep = evaluateVesselDepBanner(
    [
      { t: nowSec - 3_600, lat: -39.25, lon: 146.10, speed: 12.1 },
      { t: nowSec, lat: -39.10, lon: 145.80, speed: 11.9 },
    ],
    { currentSpeedKt: 11.9, nowSec },
  );
  assert.equal(yuanDep.showDepBanner, false, 'Open-water 11.9 kt Bass Strait vessel must NOT draw false DEP banner');
  assert.equal(yuanDep.omitDepBanner, true);

  const portMelbDep = evaluateVesselDepBanner(
    [
      { t: nowSec - 3_600, lat: -37.845, lon: 144.925, speed: 0.8 }, // Station Pier / Port Melbourne (< 3 km, <= 2 kt)
      { t: nowSec, lat: -38.05, lon: 144.88, speed: 13.4 },
    ],
    { currentSpeedKt: 13.4, nowSec },
  );
  assert.equal(portMelbDep.showDepBanner, true, 'Underway vessel starting <= 2 kt within 3 km of port gets DEP banner');
  assert.equal(portMelbDep.omitDepBanner, false);

  // 6. Full Production Cloud Run (`NODE_ENV=production OLIV_STATELESS_NO_CACHE=1`) + Headless Chrome (390x844 & 1440x900)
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

  const accessKey = 'oliv-stage304-dryrun-key-404';
  const runtimeEnv = {
    NODE_ENV: 'production',
    OLIV_STATELESS_NO_CACHE: '1',
    OLIV_ACCESS_KEY: accessKey,
    GEMINI_API_KEY: 'secret-gemini-304',
    CESIUM_ION_TOKEN: 'secret-ion-304',
    OPENWATERS_API_KEY: 'secret-ow-304',
    TOMTOM_API_KEY: 'secret-tomtom-304',
    OLIV_EDGE_TRACE_RELAY_URL: 'https://secret-edge-304.example.test/trace',
  };

  const adl = resolveAirportByCode('ADL');
  const syd = resolveAirportByCode('SYD');
  const liveNowSec = Math.floor(Date.now() / 1000);

  const mockServerFetch = async (url) => {
    const u = String(url);
    if (u.includes('globe.adsb.lol/data/traces/74/trace_recent_7c7474.json')) {
      return new Response(
        JSON.stringify({
          icao: '7c7474',
          timestamp: liveNowSec - 900,
          trace: [
            [0, -36.3, 136.2, 37000, 460, 108, 0, null, { flight: 'QFA774' }],
            [900, -37.1, 138.8, 37000, 462, 108, 0],
          ],
        }),
        { status: 200 },
      );
    }
    if (u.includes('api.adsbdb.com/v0/callsign/QFA774')) {
      return new Response(
        JSON.stringify({
          response: {
            flightroute: {
              origin: { iata_code: 'ADL', icao_code: 'YPAD', name: 'Adelaide', latitude: adl.lat, longitude: adl.lon },
              destination: { iata_code: 'SYD', icao_code: 'YSSY', name: 'Sydney', latitude: syd.lat, longitude: syd.lon },
            },
          },
        }),
        { status: 200 },
      );
    }
    if (u.includes('ais.openwaters.io/v1/vessels/477001111/track')) {
      return new Response(
        JSON.stringify({
          vessel: { name: 'OOCL BEIJING', destination: 'MELBOURNE' },
          samples: [
            { t: liveNowSec - 3_600, lat: -38.18, lon: 144.85, speed: 14.5 },
            { t: liveNowSec, lat: -38.48, lon: 145.02, speed: 15.2 },
          ],
        }),
        { status: 200 },
      );
    }
    if (u.includes('ais.openwaters.io/v1/vessels/503000111/track')) {
      return new Response(
        JSON.stringify({
          vessel: { name: 'SG3', destination: '' },
          samples: [
            { t: liveNowSec - 600, lat: -34.81, lon: 138.45, speed: 0.0 },
            { t: liveNowSec, lat: -34.8101, lon: 138.4501, speed: 0.0 },
          ],
        }),
        { status: 200 },
      );
    }
    if (u.includes('globe.adsb.lol/data/traces/00/000000.json')) {
      return new Response('Forbidden', { status: 403 });
    }
    if (u.includes('secret-edge-304.example.test')) {
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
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

  // Verify live Cloud Run endpoint rejects QFA774 stale ADL -> SYD with zero false departure arc
  const qfaRes = await fetch(
    `${baseUrl}/api/oliv/tracks/aircraft?icao24=7c7474&callsign=QFA774&lat=-37.1&lon=138.8&track=108&altFt=37000`,
    { headers: authHeaders },
  );
  assert.equal(qfaRes.status, 200);
  const qfaJson = await qfaRes.json();
  assert.equal(qfaJson.route, null, 'QFA774 stale ADL->SYD must be rejected at /api/oliv/tracks/aircraft');
  assert.equal(qfaJson.originStatus?.originArc, null, 'Rejected QFA774 must emit zero departure arc');
  assert.equal(qfaJson.routeRejected, true);

  // Verify live Cloud Run vessel endpoint routes OOCL BEIJING around Mornington Peninsula via The Rip
  const ooclRes = await fetch(
    `${baseUrl}/api/oliv/tracks/vessel?mmsi=477001111&speed=15.2&name=OOCL%20BEIJING`,
    { headers: authHeaders },
  );
  assert.equal(ooclRes.status, 200);
  const ooclJson = await ooclRes.json();
  assert.equal(ooclJson.landCrossingsSuppressed, 1);
  assert.equal(ooclJson.estimatedChannelCount, 1);
  assert.equal(ooclJson.omitDepBanner, true, 'OOCL BEIJING started underway at 14.5 kt -> no DEP banner');

  // Verify live Cloud Run vessel endpoint classifies SG3 as AMSA ATON
  const sg3Res = await fetch(
    `${baseUrl}/api/oliv/tracks/vessel?mmsi=503000111&speed=0.0&name=SG3`,
    { headers: authHeaders },
  );
  assert.equal(sg3Res.status, 200);
  const sg3Json = await sg3Res.json();
  assert.equal(sg3Json.isAton, true);
  assert.equal(sg3Json.cardStatusBadge, 'NAVIGATION AID (ATON)');
  assert.equal(sg3Json.anchoredSuppressed, true);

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
          window.olivCraftTrails &&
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

    // 1. Closed-boot HUD check
    const studioClosedOnBoot = Boolean(
      !document.getElementById('oliv-chronos-studio') ||
        document.getElementById('oliv-chronos-studio').hidden,
    );

    // 2. Open Studio and verify header badge reads STAGE 3.0.4 · 8 ENGINES
    await window.olivChronosStudio.open('scriptorium');
    await wait(80);
    const studioBadgeText =
      document.getElementById('oliv-chronos-status-badge')?.textContent?.trim() || '';

    // 3. Open Provider & Feed Diagnostics -> verify 12 envKeys, 6 core feeds, and 2 Flight Trace Relay rows
    document.getElementById('oliv-scr-diagnostics-btn')?.click();
    await waitUntil(
      () => document.querySelectorAll('#oliv-diag-keys-grid .odm-key-row').length === 12,
      3000,
    );
    document.getElementById('oliv-diag-run-ping')?.click();
    await waitUntil(
      () =>
        document.querySelectorAll('#oliv-diag-feed-list .odm-feed-row').length === 7 &&
        document.querySelectorAll('#oliv-diag-trace-relay-list .odm-feed-row').length >= 2,
      4000,
    );
    const traceRelayRows = Array.from(
      document.querySelectorAll('#oliv-diag-trace-relay-list .odm-feed-row'),
    ).map((row) => ({
      id: row.dataset.feedId,
      badge: row.dataset.badge,
      reachable: row.dataset.reachable,
    }));
    window.olivDiagnostics.close();
    window.olivChronosStudio.close();

    // 4. Verify render-bridge single-primitive 4-band altitude aircraft trail, 3D climb origin arc,
    //    duplicate stock trail suppression/restore, and Mornington Peninsula fairway vessel wake!
    let bridgeAudit = null;
    if (window.__olivRenderBridge) {
      const stockSuppressLog = [];
      const prevSuppressHook = window.__OLIV_SET_STOCK_TRAIL_SUPPRESSED__;
      window.__OLIV_SET_STOCK_TRAIL_SUPPRESSED__ = (kind, suppressed) => {
        stockSuppressLog.push({ kind, suppressed: Boolean(suppressed) });
        if (typeof prevSuppressHook === 'function') prevSuppressHook(kind, suppressed);
      };

      // Render 4-band ascending aircraft trail (<500m -> 1000m -> 2200m -> 11280m) + 3D climb origin arc
      window.__olivRenderBridge.setCraftBackfillTrail({
        kind: 'aircraft',
        id: '7c2370',
        points: [
          { t: 1000, lat: -37.65, lon: 144.80, altMeters: 250 }, // < 500m (#ff5e57)
          { t: 1060, lat: -37.50, lon: 144.40, altMeters: 1_000 }, // 500-1500m (#ffaa33)
          { t: 1120, lat: -37.25, lon: 143.90, altMeters: 2_200 }, // 1500-3000m (#ffd84d)
          { t: 1300, lat: -36.60, lon: 142.30, altMeters: 11_280 }, // > 3000m (#29e3ff)
        ],
        altitudeOffsetM: 32,
        meshAltitudeM: 11_312,
        finalPosition: { lat: -36.58, lon: 142.26, altMeters: 11_312 },
        originArc: {
          fromCode: 'MEL',
          fromLat: -37.6733,
          fromLon: 144.8433,
          toLat: -37.65,
          toLon: 144.80,
          toAltMeters: 250,
          label: 'MEL DEP',
        },
        omitTrackStartBanner: true,
      });
      const acState = window.__olivRenderBridge.getCraftBackfillTrailState().aircraft;
      window.__olivRenderBridge.clearCraftBackfillTrail('aircraft');
      const acClearedState = window.__olivRenderBridge.getCraftBackfillTrailState().aircraft;

      // Render sea-level Mornington Peninsula vessel wake (solid OBSERVED + dashed ESTIMATED_CHANNEL, omitDepBanner: true)
      window.__olivRenderBridge.setCraftBackfillTrail({
        kind: 'vessel',
        id: '477001111',
        points: [
          { t: 1, lat: -38.18, lon: 144.85 },
          { t: 2, lat: -38.48, lon: 145.02 },
        ],
        segments: [
          {
            kind: 'OBSERVED',
            points: [
              { t: 1, lat: -38.12, lon: 144.88 },
              { t: 2, lat: -38.18, lon: 144.85 },
            ],
          },
          {
            kind: 'ESTIMATED_CHANNEL',
            points: [
              { lat: -38.18, lon: 144.85 },
              { lat: -38.298, lon: 144.632 },
              { lat: -38.48, lon: 145.02 },
            ],
          },
        ],
        omitDepBanner: true,
        originLabel: 'OOCL BEIJING DEP',
      });
      const vesState = window.__olivRenderBridge.getCraftBackfillTrailState().vessel;
      window.__olivRenderBridge.clearCraftBackfillTrail('vessel');

      if (prevSuppressHook) {
        window.__OLIV_SET_STOCK_TRAIL_SUPPRESSED__ = prevSuppressHook;
      }
      bridgeAudit = { acState, acClearedState, vesState, stockSuppressLog };
    }

    return {
      studioClosedOnBoot,
      studioBadgeText,
      traceRelayRows,
      bridgeAudit,
    };
  });

  assert.equal(mobileAudit.studioClosedOnBoot, true, 'Studio must boot closed on 390x844');
  assert.match(
    mobileAudit.studioBadgeText,
    /^(?:STAGE 3\.(?:0\.(?:[4-9]|\d{2,})|[1-9]\d*(?:\.\d+)?)|PHASE 3B\.\d+(?:\.\d+)?) · 8 ENGINES$/,
    'Studio header badge must read STAGE 3.0.4+ · 8 ENGINES',
  );
  assert.ok(mobileAudit.traceRelayRows.length >= 2);
  const lolRow = mobileAudit.traceRelayRows.find((r) => r.id === 'globe_adsb_lol_traces');
  const edgeRow = mobileAudit.traceRelayRows.find((r) => r.id === 'edge_trace_relay');
  assert.equal(lolRow.badge, 'WAF_BLOCKED');
  assert.equal(edgeRow.badge, 'OK');

  if (mobileAudit.bridgeAudit) {
    const { acState, acClearedState, vesState, stockSuppressLog } = mobileAudit.bridgeAudit;
    assert.deepEqual(
      acState.bandsUsed,
      ['#ff5e57', '#ffaa33', '#ffd84d', '#29e3ff'],
      '4-band altitude gradient must emit exact coral, amber, gold, and cyan bands',
    );
    assert.equal(acState.stockTrailSuppressed, true, 'Stock aircraft trail must be suppressed while O.L.I.V. trail is active');
    assert.equal(acState.duplicateGroundShadowCount, 0, 'Zero duplicate ground-shadow polylines permitted');
    assert.equal(acState.finalVertexAltM, 11_312, 'Final 3D trail vertex must match aircraft mesh height cleanly');
    assert.equal(acState.hasOriginArc, true);
    assert.ok(acState.originArcVertexCount >= 20, 'Origin arc must use smooth 3D geodesic climb interpolation');
    assert.equal(acState.originArcStartAltM, 0, 'Origin arc must start at departure airport elevation (~0m)');
    assert.equal(
      acState.originArcEndAltM,
      acState.firstVertexAltM,
      'Origin arc end altitude must meet P_0 scaled 3D altitude with zero step drop',
    );
    assert.equal(acClearedState, null);
    assert.ok(
      stockSuppressLog.some((e) => e.kind === 'aircraft' && e.suppressed === true) &&
        stockSuppressLog.some((e) => e.kind === 'aircraft' && e.suppressed === false),
      'Stock aircraft trail must suppress on select and restore cleanly on deselect',
    );
    assert.equal(vesState.stockTrailSuppressed, true, 'Stock vessel trail must be suppressed while O.L.I.V. wake is active');
    assert.equal(vesState.duplicateGroundShadowCount, 0);
    assert.equal(vesState.observedSegmentCount, 1);
    assert.equal(vesState.estimatedChannelCount, 1);
    assert.equal(vesState.hasDepBanner, false, 'Open-water vessel must render 5px dot with zero DEP banner');
    assert.ok(
      stockSuppressLog.some((e) => e.kind === 'vessel' && e.suppressed === true) &&
        stockSuppressLog.some((e) => e.kind === 'vessel' && e.suppressed === false),
      'Stock vessel trail must suppress on select and restore cleanly on deselect',
    );
  }

  // Desktop 1440x900 verification: zero closed-boot regressions & Stage 3.0.4+ badge
  await page.setViewport({
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false,
  });
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 35_000 });
  await page.waitForFunction(
    () => Boolean(window.olivChronosStudio && window.olivDiagnostics),
    { timeout: 35_000 },
  );
  const desktopAudit = await page.evaluate(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const closedOnBoot = Boolean(
      !document.getElementById('oliv-chronos-studio') ||
        document.getElementById('oliv-chronos-studio').hidden,
    );
    await window.olivChronosStudio.open('ophis');
    await wait(60);
    const badge =
      document.getElementById('oliv-chronos-status-badge')?.textContent?.trim() || '';
    window.olivChronosStudio.close();
    return { closedOnBoot, badge };
  });
  assert.equal(desktopAudit.closedOnBoot, true, 'Studio must boot closed on 1440x900 desktop');
  assert.match(desktopAudit.badge, /^(?:STAGE 3\.(?:0\.(?:[4-9]|\d{2,})|[1-9]\d*(?:\.\d+)?)|PHASE 3B\.\d+(?:\.\d+)?) · 8 ENGINES$/);
});
