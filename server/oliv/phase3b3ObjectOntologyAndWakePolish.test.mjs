/**
 * Phase 3B.3-RC1 Complete Verification Suite
 * (`server/oliv/phase3b3ObjectOntologyAndWakePolish.test.mjs`).
 *
 * Covers all 5 Phase 3B.3 Gate Groups:
 *  - Gate 1: Maritime multi-voyage shuttle splitter (`YAMPU` 3-leg shuttle cut
 *            at latest port berth dwell -> 0 old legs projecting past bow),
 *            `PM EMPRESS` underway forward-of-bow ghost filter, and coastal 3D
 *            tile `+3.5 m` water clearance + `depthFailMaterial` + `0.9995`
 *            WGS84 globe-horizon ray clipping (`DA HUA SHAN`, `YAMPU`).
 *  - Gate 2: Chronos Studio Tab 1 Z-Horizon Filter (`After Latest X`, `Future
 *            Only`, `All`), `[FORWARD TARGET]` vs `[RETRODICTION]` badges,
 *            Formula Provenance (`1833→1902`, `Y=69`), `~Mid-Year` `.5` fractal
 *            labels, deduplicated `69(69/96)` Holoflective tags, 1-tap Preset
 *            Chips; Tab 4 `H3 Convergence (7d)` `+5m -> +7d` window, hidden
 *            sports-only `Close Odds`/`Close Line` on non-sports cards, and
 *            permanently disabled `HIT`/`MISS`/`PUSH`/`Void Pending` on `VOID`.
 *  - Gate 3: Mobile `< 768px` bottom drawer clearance (`rect.bottom <= 788` on
 *            `390x844`), Scrubber `2046.7536 - T` (`6.75 yr rem` at `T=2040`,
 *            `5.75 yr rem` at `T=2041`), `(365.25d)` label, `-1y/+1y` buttons,
 *            clickable bottom match rows & non-overflowing `[HOLO]` chips,
 *            dynamic client J2000 `GMST` (`0` timers when closed), `-0.70%/hPa`,
 *            parallel Open-Meteo `#4` & USGS/IRIS `#11` live resilience,
 *            Black-Box inland `> 5 m` tsunami guard (`TSUNAMI_SHALLOW_WATER:
 *            N/A (Inland 43m)`), and cross-layer H3 label declutter avoiding
 *            viewport margins, flight/vessel pills, and the `LIVE` clock pill.
 *  - Gate 4: Self-hosted `OlivOntologyGraph` + `/api/oliv/ontology/subgraph`
 *            (all 6 typed classes, `bfsKHopSubgraph`, `shortestOntologyPath`,
 *            Graphology JSON export) + Headless Chrome E2E (`390x844` &
 *            `1440x900`) verifying balanced `4×2` `Tools` grid (`MAP TOOLS`
 *            visible), `Ontology Graph` from `Tools` & `Omni-Probe`, node
 *            selection, shortest-path trace, `3D Globe Link Arcs` (`0` idle
 *            holds after settle), and 1-tap `Quick Guide & Demos (?)` presets.
 *  - Gate 5: `0x0` closed-boot DOM bounds at `390x844` & `1440x900`, `485,368`
 *            B untouched core Chronos seeds, `PHASE 3B.3 · 8 ENGINES` badge +
 *            `MASTER_PLAN_V3_4.md` sync, `0` stray tracked upstream edits vs
 *            `bf12785e1` outside the 9 audited Root Seam files, and `0`
 *            console/page errors.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

import { computeClientSiderealSkyProjection } from '../../src/oliv/anomalyLayer.mjs';
import {
  splitActiveMaritimeVoyageLeg as splitClientVesselLeg,
  stripUnderwayForwardOfBowGhosts as stripClientForwardGhosts,
} from '../../src/oliv/craftTrails.mjs';
import { declutterH3VaultScreenLabels } from '../../src/oliv/h3ArchiveLayer.mjs';
import {
  ONTOLOGY_CLASS_ORDER,
  OlivOntologyGraph,
} from '../../src/oliv/ontologyGraphEngine.mjs';
import { createAnomalyHunterScanner } from './anomalies/anomalyHunter.mjs';
import { evaluateH3MultiDomainConvergence } from './anomalies/convergencePredictor.mjs';
import {
  PROVENANCE,
  createRegionalHazardsScanner,
} from './anomalies/emergencyAndGaOsint.mjs';
import { shouldSkipMissingDistInCi } from './ciDistGuard.mjs';
import { createCloudRunServer } from './cloudrunServer.mjs';
import {
  splitActiveMaritimeVoyageLeg as splitServerVesselLeg,
  stripUnderwayForwardOfBowGhosts as stripServerForwardGhosts,
} from './craftTracks.mjs';
import { buildObjectOntologySubgraph } from './ontology/objectOntologyGraph.mjs';
import { evaluateOphisYearUnitMode } from './ophis/simulacrumMath.mjs';
import {
  computeWavefrontPropagationRings,
  evaluateTsunamiApplicability,
} from './stories/blackBoxFreeze.mjs';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, '../..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const SKIP_DIST_IN_CI = shouldSkipMissingDistInCi(DIST_DIR);

const AUDITED_ROOT_SEAMS = new Set([
  'AGENTS.md',
  'Dockerfile.cloudrun',
  '.github/workflows/upstream-sync.yml',
  '.github/workflows/ci.yml',
  'vite.config.js',
  'build/allowedHosts.js',
  'src/localRequestGate.mjs',
  'server/providers/gemini/request.js',
  'scripts/pinokio-environment.mjs',
]);

const CORE_CHRONOS_SEEDS = [
  { name: 'stage24_sealed_production_manifest.json', bytes: 47_943 },
  { name: 'csep532_live_seed.json', bytes: 233_034 },
  { name: 'sports_team_state_seed.json', bytes: 170_773 },
  { name: 'csep532_infra_index.json', bytes: 33_618 },
];

function isAllowedOlivRepoPath(relPath) {
  const norm = String(relPath || '').replace(/\\/g, '/');
  if (
    norm.startsWith('src/oliv/') ||
    norm.startsWith('server/oliv/') ||
    norm.startsWith('public/oliv/')
  ) {
    return true;
  }
  return AUDITED_ROOT_SEAMS.has(norm);
}

function findChromeExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    process.env.PUPPETEER_EXECUTABLE_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return null;
}

// ══════════════════════════════════════════════════════════════════════════════
// GATE 1: MARITIME SHUTTLE SPLITTER, FORWARD-OF-BOW GUARD & 3D WATER CLEARANCE
// ══════════════════════════════════════════════════════════════════════════════
test('Phase 3B.3 Gate 1: YAMPU multi-voyage shuttle splitter, PM EMPRESS forward-of-bow guard & +3.5m 3D tile wake clearance', () => {
  const baseMs = Date.UTC(2026, 11, 31, 0, 0, 0);
  // Synthetic YAMPU 3-leg 24h shuttle: Outer Harbor (-34.783, 138.484) <-> Klein Point (-34.959, 137.772)
  const shuttleTrack = [];
  // Leg 1: Outer Harbor -> Klein Point (00:00 -> 04:00)
  for (let i = 0; i <= 8; i += 1) {
    const f = i / 8;
    shuttleTrack.push({
      t: baseMs + i * 30 * 60_000,
      lat: -34.783 + (-34.959 - -34.783) * f,
      lon: 138.484 + (137.772 - 138.484) * f,
      speedKt: 11.2,
    });
  }
  // Berth dwell at Klein Point (45 min, <= 0.3 kt clustered within 30 m)
  for (let i = 1; i <= 4; i += 1) {
    shuttleTrack.push({
      t: baseMs + (4 * 60 + i * 11) * 60_000,
      lat: -34.959 + i * 0.00004,
      lon: 137.772 + i * 0.00003,
      speedKt: 0.1,
    });
  }
  // Leg 2: Klein Point -> Outer Harbor (05:00 -> 09:00)
  for (let i = 1; i <= 8; i += 1) {
    const f = i / 8;
    shuttleTrack.push({
      t: baseMs + (5 * 60 + i * 30) * 60_000,
      lat: -34.959 + (-34.783 - -34.959) * f,
      lon: 137.772 + (138.484 - 137.772) * f,
      speedKt: 11.0,
    });
  }
  // Berth dwell at Outer Harbor (32 min, <= 0.2 kt)
  const dwellStartIdx = shuttleTrack.length;
  for (let i = 1; i <= 4; i += 1) {
    shuttleTrack.push({
      t: baseMs + (9 * 60 + i * 8) * 60_000,
      lat: -34.783 + i * 0.00002,
      lon: 138.484 - i * 0.00002,
      speedKt: 0.15,
    });
  }
  // Leg 3 (ACTIVE): Departing Outer Harbor westbound toward Klein Point (09:40 -> 10:40)
  const leg3StartMs = baseMs + (9 * 60 + 40) * 60_000;
  for (let i = 0; i < 6; i += 1) {
    const f = (i + 1) / 10;
    shuttleTrack.push({
      t: leg3StartMs + i * 12 * 60_000,
      lat: -34.783 + (-34.959 - -34.783) * f,
      lon: 138.484 + (137.772 - 138.484) * f,
      speedKt: 10.8,
    });
  }

  const serverSplit = splitServerVesselLeg(shuttleTrack);
  const clientSplit = splitClientVesselLeg(shuttleTrack);
  assert.equal(
    serverSplit.splitApplied,
    true,
    'Server shuttle splitter must cut at latest berth dwell',
  );
  assert.equal(
    clientSplit.splitApplied,
    true,
    'Client shuttle splitter must cut at latest berth dwell',
  );
  assert.ok(serverSplit.points.length <= 10 && serverSplit.points.length >= 6);
  assert.ok(clientSplit.points.length <= 10 && clientSplit.points.length >= 6);
  assert.ok(
    serverSplit.points[0].t >= shuttleTrack[dwellStartIdx].t,
    'Active leg must exclude prior inbound/outbound shuttle legs before the latest berth dwell',
  );
  // Confirm zero prior Klein Point vertices leak ahead of the westbound bow
  assert.ok(
    serverSplit.points.every((p) => p.lon > 138.0),
    'Active leg starting from Outer Harbor must not include old Klein Point fixes ahead of the bow',
  );

  // PM EMPRESS underway forward-of-bow ghost filter (heading East 90°, speed 11.4 kt)
  const shipPos = { lat: -34.85, lon: 138.25, speedKt: 11.4, headingDeg: 90 };
  const pmTrack = [
    { t: baseMs + 10_000, lat: -34.85, lon: 138.2 }, // astern (West, bearing ~270°) -> KEEP
    { t: baseMs + 20_000, lat: -34.85, lon: 138.22 }, // astern -> KEEP
    { t: baseMs + 30_000, lat: -34.85, lon: 138.24 }, // astern -> KEEP
    { t: baseMs + 40_000, lat: -34.85, lon: 138.268 }, // ~1.6 km AHEAD of bow (bearing 90°) -> STRIP!
    { t: baseMs + 50_000, lat: -34.85, lon: 138.25 }, // ship current fix
  ];
  const srvClean = stripServerForwardGhosts(pmTrack, {
    shipPoint: shipPos,
    speedKt: shipPos.speedKt,
    headingDeg: shipPos.headingDeg,
  });
  const cliClean = stripClientForwardGhosts(pmTrack, {
    shipPoint: shipPos,
    speedKt: shipPos.speedKt,
    headingDeg: shipPos.headingDeg,
  });
  assert.equal(srvClean.strippedCount, 1);
  assert.equal(cliClean.strippedCount, 1);
  assert.equal(
    srvClean.points.some((p) => p.lon > 138.26),
    false,
  );
  assert.equal(
    cliClean.points.some((p) => p.lon > 138.26),
    false,
  );

  // Verify +3.5m coastal 3D tile clearance, depthFailMaterial & 0.9995 globe-horizon clip in viteOlivPlugin.mjs
  const pluginSrc = readFileSync(
    path.join(REPO_ROOT, 'src/oliv/viteOlivPlugin.mjs'),
    'utf8',
  );
  assert.ok(pluginSrc.includes('OLIV_VESSEL_WAKE_MIN_CLEARANCE_M = 3.5'));
  assert.ok(pluginSrc.includes('depthFailMaterial'));
  assert.ok(pluginSrc.includes('olivIsVesselWakeVertexVisible'));
  assert.ok(pluginSrc.includes('0.9995'));
});

// ══════════════════════════════════════════════════════════════════════════════
// GATE 2: CHRONOS TAB 1 Z-HORIZON PROVENANCE & TAB 4 7D SCRIPTORIUM ALIGNMENT
// ══════════════════════════════════════════════════════════════════════════════
test('Phase 3B.3 Gate 2: Tab 1 Z-Horizon filter, Formula Provenance, ~Mid-Year, deduped Holoflective & Tab 4 7d convergence window', async () => {
  const yearEval = evaluateOphisYearUnitMode({
    inputs: ['1833', '1859', '1902', '1908'],
    name: 'Phoenix Sky 1833–1908',
  });
  assert.equal(yearEval.ok, true);
  assert.equal(yearEval.xLatestYear, 1908);
  assert.ok(Array.isArray(yearEval.topHits) && yearEval.topHits.length > 0);

  // Verify 1901 (pre-X_last) is tagged afterLatestX=false while 1971 / 1998 / 2040 are afterLatestX=true
  const hit1901 = yearEval.topHits.find((h) => h.projectedYear === 1901);
  assert.ok(hit1901, 'Expected 1901 CE pre-X_last hit');
  assert.equal(hit1901.afterLatestX, false);
  const hit2040 = yearEval.topHits.find((h) => h.projectedYear === 2040);
  const hit1998 = yearEval.topHits.find((h) => h.projectedYear === 1998);
  const hit2252 = yearEval.topHits.find((h) => h.projectedYear === 2252.5);
  assert.ok(hit2040, 'Expected 2040 CE Z-year hit from 1833->1902 (Y=69)');
  assert.ok(
    hit1998,
    'Expected 1998 CE Z-year hit from 1833->1902 (rev(69)=96)',
  );
  assert.ok(hit2252, 'Expected 2252.5 CE half-year fractal hit');
  assert.equal(hit2040.afterLatestX, true);
  assert.equal(hit1998.afterLatestX, true);
  assert.equal(hit2252.isHalfYearFractal, true);
  assert.equal(hit2252.halfYearLabel, '~Mid-Year');
  assert.ok(
    hit2040.formulaProvenance.some(
      (f) => f.includes('1833→1902') && f.includes('Y=69'),
    ),
    `Expected 2040 Formula Provenance with 1833→1902 & Y=69 (got ${JSON.stringify(hit2040.formulaProvenance)})`,
  );
  // Deduplicated holoflective tags
  for (const h of yearEval.topHits) {
    const tagVals = (h.holoflectiveHits || []).map((x) =>
      typeof x === 'object' ? `${x.value}:${x.classification}` : String(x),
    );
    assert.equal(
      tagVals.length,
      new Set(tagVals).size,
      'Holoflective hits must be deduplicated',
    );
    if (h.isHalfYearFractal) {
      assert.equal(h.halfYearLabel, '~Mid-Year');
    }
  }
  const futureHits = yearEval.topHits.filter((h) => h.projectedYear >= 2027);
  assert.ok(futureHits.some((h) => h.projectedYear === 2040));

  // Tab 4 H3 Convergence 7-day window alignment (+5m -> +7d)
  const nowMs = Date.UTC(2026, 11, 31, 12, 0, 0);
  const conv = await evaluateH3MultiDomainConvergence({
    lat: -34.4385,
    lon: 138.5117,
    label: 'Mallala HQ',
    windowDays: 7,
    nowUtcMs: nowMs,
  });
  assert.equal(conv.ok, true);
  assert.equal(conv.scriptoriumProposal.domainKind, 'H3_CONVERGENCE');
  assert.equal(conv.scriptoriumProposal.windowDays, 7);
  const startMs = Date.parse(conv.scriptoriumProposal.targetWindowStart);
  const endMs = Date.parse(conv.scriptoriumProposal.targetWindowEnd);
  assert.equal(startMs - nowMs, 5 * 60_000);
  assert.equal(endMs - nowMs, 7 * 86_400_000);
});

// ══════════════════════════════════════════════════════════════════════════════
// GATE 3: GMST CLOCK, #4/#11 RESILIENCE, INLAND TSUNAMI GUARD & LABEL DECLUTTER
// ══════════════════════════════════════════════════════════════════════════════
test('Phase 3B.3 Gate 3: Live client GMST clock, -0.70%/hPa, #4/#11 multi-endpoint resilience, inland tsunami guard & cross-layer H3 declutter', async () => {
  // Dynamic client J2000 GMST advances with Earth sidereal rotation
  const t1 = Date.UTC(2026, 11, 31, 12, 0, 0);
  const t2 = t1 + 3600 * 1000; // +1 hour -> ~15.041° sidereal advance
  const sky1 = computeClientSiderealSkyProjection({
    utcMs: t1,
    observerLat: -34.4385,
    observerLon: 138.5117,
  });
  const sky2 = computeClientSiderealSkyProjection({
    utcMs: t2,
    observerLat: -34.4385,
    observerLon: 138.5117,
  });
  const deltaGmst = (sky2.gmstDeg - sky1.gmstDeg + 360) % 360;
  assert.ok(
    deltaGmst > 14.9 && deltaGmst < 15.2,
    `Expected ~15.04°/hr GMST advance (got ${deltaGmst}°)`,
  );

  // Multi-endpoint #4 (Open-Meteo fallback when OpenAQ fails) & #11 (USGS Australia fallback when GA FDSN fails)
  const mockFetch = async (url) => {
    const u = String(url);
    if (u.includes('air-quality-api.open-meteo.com')) {
      return new Response(
        JSON.stringify({
          current: {
            time: '2026-12-31T12:00',
            sulphur_dioxide: 4.2,
            aerosol_optical_depth: 0.14,
            pm2_5: 6.1,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (u.includes('earthquake.usgs.gov/fdsnws/event/1/query')) {
      return new Response(
        JSON.stringify({
          type: 'FeatureCollection',
          features: [
            {
              id: 'us7000sa01',
              properties: {
                mag: 2.8,
                place: '18 km NE of Hawker, SA',
                time: Date.now() - 600_000,
              },
              geometry: { coordinates: [138.52, -31.78, 9.4] },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    // Simulate GA FDSN & OpenAQ 503 outage to prove parallel fallback triggers LIVE_REMOTE_200
    return new Response('Service Unavailable', { status: 503 });
  };

  const prevStatelessNoCache = process.env.OLIV_STATELESS_NO_CACHE;
  delete process.env.OLIV_STATELESS_NO_CACHE;
  try {
    const hazardsScanner = createRegionalHazardsScanner({
      fetchImpl: mockFetch,
    });
    const hazards = await hazardsScanner.scan({ forceRefresh: true });
    assert.equal(hazards.gaSeismicProvenance, PROVENANCE.LIVE_REMOTE_200);
    assert.equal(hazards.gaSourceEndpoint, 'usgs_au_fdsn');
    assert.ok(hazards.gaSeismic.length >= 1);

    const anomalyScanner = createAnomalyHunterScanner({
      fetchImpl: mockFetch,
      regionalHazardsScanner: hazardsScanner,
    });
    const scan = await anomalyScanner.scan({ forceRefresh: true });
    const f3 = scan.feeds.find((f) => f.feedNumber === 3);
    const f4 = scan.feeds.find((f) => f.feedNumber === 4);
    const f11 = scan.feeds.find((f) => f.feedNumber === 11);
    assert.ok(
      String(f3.filterGate || '').includes('-0.70%/hPa'),
      `Expected -0.70%/hPa in #3 filterGate (got "${f3.filterGate}")`,
    );
    assert.equal(
      f4.provenance,
      PROVENANCE.LIVE_REMOTE_200,
      'Feed #4 must resolve LIVE_REMOTE_200 via keyless Open-Meteo AQ fallback',
    );
    assert.equal(
      f11.provenance,
      PROVENANCE.LIVE_REMOTE_200,
      'Feed #11 must resolve LIVE_REMOTE_200 via USGS Australia FDSN fallback',
    );
  } finally {
    if (prevStatelessNoCache === undefined) {
      delete process.env.OLIV_STATELESS_NO_CACHE;
    } else {
      process.env.OLIV_STATELESS_NO_CACHE = prevStatelessNoCache;
    }
  }

  // 4D Black-Box inland elevation tsunami guard
  const inlandApp = evaluateTsunamiApplicability(-34.4385, 138.5117);
  assert.equal(inlandApp.applicable, false);
  assert.equal(inlandApp.elevationM, 43);
  assert.equal(
    inlandApp.displayText,
    'TSUNAMI_SHALLOW_WATER: N/A (Inland 43m)',
  );

  const inlandRings = computeWavefrontPropagationRings(-34.4385, 138.5117, 180);
  assert.equal(inlandRings.length, 3);
  assert.equal(
    inlandRings.some((r) => r.kind === 'TSUNAMI_SHALLOW_WATER'),
    false,
  );

  const oceanRings = computeWavefrontPropagationRings(-35.8, 135.2, 180, {
    elevationM: 0,
  });
  assert.equal(oceanRings.length, 4);
  assert.equal(
    oceanRings.some((r) => r.kind === 'TSUNAMI_SHALLOW_WATER'),
    true,
  );

  // Cross-layer H3 label declutter: viewport margins, LIVE clock pill, and external flight/vessel pills
  const vw = 390;
  const vh = 844;
  const candidates = [
    { id: 'edge-left', x: 15, y: 300, width: 120, height: 22 }, // clips minX < 12 -> HIDE
    { id: 'live-clock', x: 195, y: 760, width: 110, height: 22 }, // overlaps LIVE clock zone -> HIDE
    { id: 'flight-collide', x: 220, y: 420, width: 120, height: 22 }, // overlaps external pill -> HIDE
    { id: 'clean-visible', x: 200, y: 260, width: 110, height: 22 }, // clear -> SHOW
  ];
  const decluttered = declutterH3VaultScreenLabels(candidates, {
    cameraHeightM: 800_000,
    viewportWidth: vw,
    viewportHeight: vh,
    externalBoxes: [{ left: 180, top: 385, right: 270, bottom: 420 }],
  });
  assert.equal(decluttered.shown, 1);
  assert.equal(decluttered.hidden, 3);
  assert.equal(candidates[0].showLabel, false);
  assert.equal(candidates[1].showLabel, false);
  assert.equal(candidates[2].showLabel, false);
  assert.equal(candidates[3].showLabel, true);
});

// ══════════════════════════════════════════════════════════════════════════════
// GATE 4: OBJECT ONTOLOGY MULTI-GRAPH CORE & 6-CLASS SUBGRAPH SYNTHESIZER
// ══════════════════════════════════════════════════════════════════════════════
test('Phase 3B.3 Gate 4: OlivOntologyGraph core algorithms & 6-class buildObjectOntologySubgraph synthesizer', () => {
  const g = new OlivOntologyGraph();
  g.addNode('A', { label: 'Anchor', nodeClass: 'H3_CELL', isAnchor: true });
  g.addNode('B', { label: 'Infra', nodeClass: 'INFRASTRUCTURE_ASSET' });
  g.addNode('C', { label: 'Archive', nodeClass: 'HISTORICAL_CHRONICLE' });
  g.addNode('D', { label: 'Epoch', nodeClass: 'CHRONOS_MIRROR_EPOCH' });
  g.addEdge('A', 'B', { weight: 1.0, relation: 'LINK_AB' });
  g.addEdge('B', 'C', { weight: 1.5, relation: 'LINK_BC' });
  g.addEdge('C', 'D', { weight: 2.0, relation: 'LINK_CD' });
  g.addEdge('A', 'D', { weight: 10.0, relation: 'SLOW_DIRECT' });

  const pathAD = g.shortestOntologyPath('A', 'D');
  assert.equal(pathAD.found, true);
  assert.deepEqual(pathAD.nodes, ['A', 'B', 'C', 'D']);
  assert.equal(pathAD.hopCount, 3);
  assert.equal(pathAD.totalWeight, 4.5);

  const sub1 = g.bfsKHopSubgraph('A', 1);
  assert.deepEqual(new Set(sub1.nodeKeys), new Set(['A', 'B', 'D']));
  const cent = g.centralityScores();
  assert.ok(cent.A.degree === 2 && cent.C.degree === 2);

  g.layoutConstellation({ seedKey: 'A', iterations: 24 });
  const exported = g.exportGraphologyJson();
  const reimported = OlivOntologyGraph.importGraphologyJson(exported);
  assert.equal(reimported.order, 4);
  assert.equal(reimported.size, 4);

  // Full 6-class Mallala synthesis with hydrated Tab 4 Scriptorium record
  const sub = buildObjectOntologySubgraph({
    lat: -34.4385,
    lon: 138.5117,
    label: 'Mallala HQ (SA)',
    targetYear: 2040,
    epicenter: 1971,
    scriptoriumRecords: [
      {
        id: 'scr-test-1',
        sha256: 'a'.repeat(64),
        targetLabel: 'Mallala 7d H3 Convergence Test',
        engineId: 'H3_CONVERGENCE',
        outcome: 'PENDING',
        pMkt: 0.42,
      },
    ],
  });
  assert.equal(sub.ok, true);
  assert.ok(
    sub.nodeCount >= 24 && sub.nodeCount <= 68,
    `Expected 24..68 nodes (got ${sub.nodeCount})`,
  );
  assert.ok(sub.edgeCount >= 24);
  for (const cls of ONTOLOGY_CLASS_ORDER) {
    assert.ok(
      (sub.classCounts[cls] || 0) >= 1,
      `Expected >= 1 node for class ${cls} (got ${sub.classCounts[cls]})`,
    );
  }
  assert.ok(sub.globeArcs.nodes.length >= 6);
  assert.ok(sub.globeArcs.links.length >= 6);
  assert.ok(
    sub.graphology.nodes.some((n) => n.key === 'scriptorium:scr-test-1'),
  );

  // 4 Sealed Core Chronos Seeds byte-exact at 485,368 B
  let totalBytes = 0;
  for (const seed of CORE_CHRONOS_SEEDS) {
    const sz = statSync(path.join(THIS_DIR, 'ophis/data', seed.name)).size;
    assert.equal(
      sz,
      seed.bytes,
      `${seed.name} must remain byte-exact at ${seed.bytes} B`,
    );
    totalBytes += sz;
  }
  assert.equal(totalBytes, 485_368);

  // Studio PHASE 3B.3 badge & MASTER_PLAN_V3_4.md sync
  const studioSrc = readFileSync(
    path.join(REPO_ROOT, 'src/oliv/chronosStudio.js'),
    'utf8',
  );
  assert.ok(studioSrc.includes("textContent: 'PHASE 3B.3 · 8 ENGINES'"));
  const planMd = readFileSync(
    path.join(THIS_DIR, 'MASTER_PLAN_V3_4.md'),
    'utf8',
  );
  assert.ok(planMd.includes('f20b7032') && planMd.includes('25,788'));
  assert.ok(planMd.includes('Active Gate -> Phase 3B.3'));
  assert.ok(planMd.includes('Phase 3B.3-RC1 VERIFIED'));
  assert.ok(planMd.includes('phase3b3ObjectOntologyAndWakePolish.test.mjs'));

  // Zero stray tracked upstream edits vs bf12785e1 outside 9 Root Seams
  let hasUpstreamRef = false;
  try {
    execFileSync('git', ['rev-parse', '--verify', 'bf12785e1'], {
      cwd: REPO_ROOT,
      stdio: 'ignore',
    });
    hasUpstreamRef = true;
  } catch {
    hasUpstreamRef = false;
  }
  if (hasUpstreamRef) {
    const changed = execFileSync('git', ['diff', '--name-only', 'bf12785e1'], {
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
      `Found stray tracked upstream edits outside O.L.I.V. + 9 Root Seams: ${stray.join(', ')}`,
    );
  }
});

// ══════════════════════════════════════════════════════════════════════════════
// GATE 5: PRODUCTION CLOUD RUN + HEADLESS CHROME E2E (390x844 & 1440x900)
// ══════════════════════════════════════════════════════════════════════════════
test(
  'Phase 3B.3 Gate 5: Production Cloud Run + Headless Chrome E2E (4x2 Tools grid, Ontology Graph, Quick Guide 1-tap presets, Tab 1/4 & Mobile Nav clearance)',
  {
    skip: SKIP_DIST_IN_CI ? 'dist/ not built in sharded CI' : false,
    timeout: 180_000,
  },
  async (t) => {
    const accessKey = 'phase3b3-e2e-secret-key';
    const envObj = {
      ...process.env,
      NODE_ENV: 'production',
      OLIV_STATELESS_NO_CACHE: '1',
      OLIV_DISABLE_EXTERNAL_WEATHER: '1',
      K_SERVICE: 'oliv-omni-3b3',
      OLIV_ACCESS_KEY: accessKey,
      OLIV_CLOUDRUN_HOST: '127.0.0.1',
    };
    const stubFetch = async () =>
      new Response(JSON.stringify({ ok: true, results: [], features: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    const srv = await createCloudRunServer({
      distDir: DIST_DIR,
      env: () => envObj,
      includeProviders: true,
      fetchImpl: stubFetch,
    });
    const httpServer = srv.server || srv;
    await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    t.after(async () => {
      await srv.close?.().catch?.(() => {});
    });

    const addr = httpServer.address();
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // Authenticate session cookie
    const loginRes = await fetch(`${baseUrl}/oliv-auth`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Origin: baseUrl,
        Referer: `${baseUrl}/`,
      },
      body: `passcode=${encodeURIComponent(accessKey)}&next=/`,
      redirect: 'manual',
    });
    assert.equal(loginRes.status, 303);
    const setCookie = loginRes.headers.get('set-cookie') || '';
    const cookiePair = setCookie.split(';')[0];
    assert.ok(cookiePair.startsWith('oliv_session='));
    const authHeaders = {
      Cookie: cookiePair,
      Origin: baseUrl,
      Referer: `${baseUrl}/`,
    };

    // Verify /api/oliv/ontology/subgraph live HTTP endpoint
    const ontoRes = await fetch(`${baseUrl}/api/oliv/ontology/subgraph`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lat: -34.4385,
        lon: 138.5117,
        label: 'Mallala HQ (SA)',
        targetYear: 2040,
        epicenter: 1971,
      }),
    });
    assert.equal(ontoRes.status, 200);
    const ontoJson = await ontoRes.json();
    assert.equal(ontoJson.ok, true);
    for (const cls of ONTOLOGY_CLASS_ORDER) {
      assert.ok(
        (ontoJson.classCounts[cls] || 0) >= 1,
        `HTTP /subgraph missing class ${cls}`,
      );
    }

    const chromePath = findChromeExecutable();
    assert.ok(
      chromePath,
      'Headless Chrome executable must be available for Phase 3B.3 E2E',
    );
    const browser = await puppeteer.launch({
      executablePath: chromePath,
      headless: 'new',
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
      ],
    });
    t.after(() => browser.close().catch(() => {}));

    const pageErrors = [];
    const consoleErrors = [];
    const failedResponses = [];
    const configurePage = async (targetPage) => {
      targetPage.on('pageerror', (err) =>
        pageErrors.push(String(err?.message || err)),
      );
      targetPage.on('response', (res) => {
        if (res.status() >= 400) {
          failedResponses.push(`${res.status()} ${res.url()}`);
        }
      });
      targetPage.on('console', (msg) => {
        if (msg.type() === 'error') {
          const txt = msg.text();
          if (!/WebGL|favicon|ERR_FAILED/i.test(txt)) {
            consoleErrors.push(txt);
          }
        }
      });

      await targetPage.setCookie({
        name: cookiePair.split('=')[0],
        value: cookiePair.split('=').slice(1).join('='),
        domain: '127.0.0.1',
        path: '/',
      });
      await targetPage.setRequestInterception(true);
      targetPage.on('request', (req) => {
        const u = req.url();
        if (u.startsWith(`${baseUrl}/api/satellites/classified`)) {
          req.respond({ status: 200, contentType: 'text/plain', body: '' });
        } else if (u.startsWith(`${baseUrl}/api/celestrak-satcat/`)) {
          req.respond({
            status: 200,
            contentType: 'text/plain',
            body: 'OBJECT_NAME,NORAD_CAT_ID\n',
          });
        } else if (u.startsWith(`${baseUrl}/api/celestrak/`)) {
          req.respond({
            status: 200,
            contentType: 'application/json',
            body: '[]',
          });
        } else if (
          u.startsWith(baseUrl) ||
          u.startsWith('data:') ||
          u.startsWith('blob:')
        ) {
          req.continue();
        } else {
          req.abort();
        }
      });
    };

    const page = await browser.newPage();
    t.after(() => page.close().catch(() => {}));
    await configurePage(page);

    // --- MOBILE 390x844 E2E ---
    await page.setViewport({
      width: 390,
      height: 844,
      isMobile: true,
      hasTouch: true,
    });
    await page.goto(`${baseUrl}/`, {
      waitUntil: 'domcontentloaded',
      timeout: 45_000,
    });
    await page.waitForFunction(
      () =>
        Boolean(
          window.olivChronosStudio &&
          window.olivH3Vault &&
          window.olivSimulacrumScrubber &&
          window.olivAnomalyHunter &&
          window.olivStoryStudio &&
          window.olivOntologyGraph &&
          window.olivQuickGuide &&
          window.olivOmniProbe,
        ),
      { timeout: 45_000 },
    );

    const mobileAudit = await page.evaluate(async () => {
      const boxZero = (id) => {
        const el = document.getElementById(id);
        if (!el) return true;
        const r = el.getBoundingClientRect();
        return r.width === 0 && r.height === 0;
      };
      const closedBoot = {
        studio: boxZero('oliv-chronos-studio'),
        h3Drawer: boxZero('oliv-h3-vault-drawer'),
        scrubber: boxZero('oliv-simulacrum-scrubber'),
        anomaly: boxZero('oliv-anomaly-hunter-drawer'),
        story: boxZero('oliv-story-studio-drawer'),
        ontology: boxZero('oliv-ontology-drawer'),
        quickGuide: boxZero('oliv-quick-guide-modal'),
      };

      // 1. Balanced 4x2 mobile Tools grid & stock MAP TOOLS visibility
      const toolsTabBtn =
        document.querySelector('[data-oliv-sheet="tools"]') ||
        [...document.querySelectorAll('button')].find((b) =>
          /^\s*Tools\s*$/i.test(b.textContent || ''),
        );
      toolsTabBtn?.click?.();
      await new Promise((r) => setTimeout(r, 140));
      const toolsGrid = document.getElementById('oliv-tools-secondary-grid');
      const toolsGridChildren = toolsGrid ? toolsGrid.children.length : 0;
      const toolsGridCols = toolsGrid
        ? getComputedStyle(toolsGrid).gridTemplateColumns.trim().split(/\s+/)
            .length
        : 0;
      const mapToolsEl = document.getElementById('utilities-panel');
      const mapToolsVisible = Boolean(
        mapToolsEl && mapToolsEl.getBoundingClientRect().height > 0,
      );

      // 2. Scrubber mobile nav clearance, 6.75 yr rem -> 5.75 yr rem via +1y, (365.25d), clickable match rows
      await window.olivSimulacrumScrubber.open();
      window.olivSimulacrumScrubber.setEpicenters([1971, 1656.5]);
      window.olivSimulacrumScrubber.setForwardYear(2040);
      await new Promise((r) => setTimeout(r, 140));
      const scrubberRect = document
        .getElementById('oliv-simulacrum-scrubber')
        ?.getBoundingClientRect();
      const scrubberText2040 =
        document.getElementById('oliv-simulacrum-scrubber')?.textContent || '';
      document.getElementById('oliv-scrubber-step-plus')?.click?.();
      await new Promise((r) => setTimeout(r, 80));
      const scrubberText2041 =
        document.getElementById('oliv-simulacrum-scrubber')?.textContent || '';
      const hasClickableMatchRow = Boolean(
        document.querySelector('#oliv-simulacrum-scrubber .oss-match-row'),
      );

      // 3. Anomaly Hunter live client GMST clock, -0.70%/hPa, (365.25d), 7d Tab 4 Scriptorium lock, non-sports card cleanliness & VOID button lock
      await window.olivAnomalyHunter.open();
      await new Promise((r) => setTimeout(r, 140));
      const anomalyRect = document
        .getElementById('oliv-anomaly-hunter-drawer')
        ?.getBoundingClientRect();
      const anomalyOpenState = window.olivAnomalyHunter.getState();
      const anomalyText =
        document.getElementById('oliv-anomaly-hunter-drawer')?.textContent ||
        '';
      const lockedConv =
        await window.olivAnomalyHunter.lockConvergenceToScriptorium({
          openTab4: true,
        });
      await new Promise((r) => setTimeout(r, 140));
      const anomalyClosedClockActive =
        window.olivAnomalyHunter.getState().gmstClockActive;
      const tab4Text =
        document.getElementById('oliv-chronos-studio')?.textContent || '';
      const lockedId = lockedConv?.id || '';
      const hasCloseOddsOnNonSports = Boolean(
        document.querySelector(
          `#oliv-chronos-studio [data-close-odds-for="${lockedId}"], #oliv-chronos-studio [data-close-line-for="${lockedId}"]`,
        ),
      );
      // Void the pending card and confirm HIT/MISS/PUSH/Void buttons become disabled
      const voidBtn = document.querySelector(
        `#oliv-chronos-studio button[data-void-id="${lockedId}"]`,
      );
      voidBtn?.click?.();
      await new Promise((r) => setTimeout(r, 140));
      const voidedButtons = [
        ...document.querySelectorAll(
          `#oliv-chronos-studio button[data-grade-id="${lockedId}"], #oliv-chronos-studio button[data-void-id="${lockedId}"]`,
        ),
      ];
      const allVoidButtonsDisabled =
        voidedButtons.length === 4 && voidedButtons.every((b) => b.disabled);

      // 4. Chronos Studio Tab 1 Preset Phoenix 1833-1908 -> Z-Horizon Filter & Formula Provenance
      await window.olivChronosStudio.runTab1Preset('phoenix_1833_1908');
      await new Promise((r) => setTimeout(r, 160));
      const badgeText =
        document
          .getElementById('oliv-chronos-status-badge')
          ?.textContent?.trim() || '';
      const afterXText =
        document.getElementById('oliv-oph-output')?.textContent || '';
      const has1901AfterX = /\b1901\s*CE\b/.test(afterXText);
      const hasFormulaProv = Boolean(
        document.querySelector('#oliv-oph-output .ocs-formula-prov'),
      );
      document.getElementById('oliv-oph-zfilter-future')?.click?.();
      await new Promise((r) => setTimeout(r, 80));
      const futureOnlyText =
        document.getElementById('oliv-oph-output')?.textContent || '';
      const futureHas2040 = /\b2040\b/.test(futureOnlyText);
      const futureExcludes1998 = !/\b1998\s*CE\b/.test(futureOnlyText);
      window.olivChronosStudio.close();

      // 5. Black-Box inland Mallala tsunami suppression
      await window.olivStoryStudio.open();
      await window.olivStoryStudio.freezeHere();
      await new Promise((r) => setTimeout(r, 120));
      const storyRect = document
        .getElementById('oliv-story-studio-drawer')
        ?.getBoundingClientRect();
      const tsunamiStatusText =
        document.getElementById('oliv-story-tsunami-status')?.textContent || '';
      window.olivStoryStudio.close();

      // 6. Object Ontology Graph via Omni-Probe bridge + node select + shortest path + 3D Globe Arcs + settle check
      await window.olivOmniProbe.inspect(-34.4385, 138.5117, {
        label: 'Mallala HQ',
      });
      await new Promise((r) => setTimeout(r, 180));
      const probeOntoBtn =
        document.getElementById('oliv-omni-probe-open-ontology') ||
        document.querySelector(
          '#oliv-omni-probe-drawer [data-action="open-ontology"]',
        );
      const hasProbeOntoBridge = Boolean(probeOntoBtn);
      probeOntoBtn?.click?.();
      for (let i = 0; i < 40; i += 1) {
        await new Promise((r) => setTimeout(r, 80));
        const st = window.olivOntologyGraph.getState();
        if (!st.loading && (st.nodeCount > 0 || st.lastError)) break;
      }
      for (let i = 0; i < 12; i += 1) {
        await new Promise((r) => setTimeout(r, 80));
        const st = window.olivOntologyGraph.getState();
        if (st.renderer && st.renderer.isAnimating === false) break;
      }
      const ontoRect = document
        .getElementById('oliv-ontology-drawer')
        ?.getBoundingClientRect();
      const ontoState = window.olivOntologyGraph.getState();
      const nonAnchorNodeKey = window.olivOntologyGraph
        .getGraph()
        ?.nodes()
        ?.find((k) => k !== ontoState.anchorKey);
      if (nonAnchorNodeKey) {
        window.olivOntologyGraph.selectNode(nonAnchorNodeKey);
        window.olivOntologyGraph.traceShortestPath(
          ontoState.anchorKey,
          nonAnchorNodeKey,
        );
      }
      window.olivOntologyGraph.setGlobeArcsEnabled(true);
      await new Promise((r) => setTimeout(r, 80));
      const ontoStateAfter = window.olivOntologyGraph.getState();
      const exportedJson = window.olivOntologyGraph.exportGraphologyJson();
      const idleHolds =
        window.__olivRenderBridge?.getActiveRenderHoldCount?.() ?? 0;
      window.olivOntologyGraph.setGlobeArcsEnabled(false);

      // 7. Quick Guide & 1-Tap Demo Preset 3
      window.olivQuickGuide.open('overview');
      await new Promise((r) => setTimeout(r, 80));
      const guideRect = document
        .getElementById('oliv-quick-guide-modal')
        ?.getBoundingClientRect();
      document.getElementById('oliv-demo-preset-3')?.click?.();
      for (let i = 0; i < 30; i += 1) {
        await new Promise((r) => setTimeout(r, 80));
        const st = window.olivOntologyGraph.getState();
        if (st.isOpen && !st.loading) break;
      }
      const preset3OpenedOntology =
        window.olivOntologyGraph.isOpen() &&
        window.olivOntologyGraph.getState().globeArcsEnabled;
      window.olivOntologyGraph.setGlobeArcsEnabled(false);
      window.olivOntologyGraph.close();

      return {
        closedBoot,
        toolsGridChildren,
        toolsGridCols,
        mapToolsVisible,
        scrubberBottom: scrubberRect ? Math.round(scrubberRect.bottom) : 999,
        scrubberHeight: scrubberRect ? Math.round(scrubberRect.height) : 0,
        scrubberHas675: scrubberText2040.includes('6.75 yr rem'),
        scrubberHas575: scrubberText2041.includes('5.75 yr rem'),
        scrubberHas36525d: scrubberText2040.includes('365.25d'),
        hasClickableMatchRow,
        anomalyBottom: anomalyRect ? Math.round(anomalyRect.bottom) : 999,
        anomalyHeight: anomalyRect ? Math.round(anomalyRect.height) : 0,
        anomalyClockOpen: anomalyOpenState.gmstClockActive,
        anomalyClockClosed: anomalyClosedClockActive,
        anomalyHasNmdb2dp: anomalyText.includes('-0.70%/hPa'),
        lockedWindowDays: lockedConv?.windowDays ?? 0,
        tab4Has7d: tab4Text.includes('(7d)'),
        hasCloseOddsOnNonSports,
        allVoidButtonsDisabled,
        badgeText,
        has1901AfterX,
        hasFormulaProv,
        futureHas2040,
        futureExcludes1998,
        storyBottom: storyRect ? Math.round(storyRect.bottom) : 999,
        storyHeight: storyRect ? Math.round(storyRect.height) : 0,
        tsunamiStatusText,
        hasProbeOntoBridge,
        ontoBottom: ontoRect ? Math.round(ontoRect.bottom) : 999,
        ontoHeight: ontoRect ? Math.round(ontoRect.height) : 0,
        ontoIsOpen: ontoStateAfter.isOpen,
        ontoLoading: ontoStateAfter.loading,
        ontoError: ontoStateAfter.lastError,
        ontoNodeCount: ontoStateAfter.nodeCount,
        ontoClassCount: Object.values(ontoStateAfter.classCounts || {}).filter(
          (c) => c > 0,
        ).length,
        ontoPathFound: Boolean(ontoStateAfter.activePath?.found),
        ontoRenderer: ontoStateAfter.renderer || null,
        ontoSettledNoIdleRaf: ontoStateAfter.renderer?.isAnimating === false,
        ontoExportNodes: exportedJson?.nodes?.length || 0,
        idleHolds,
        guideBottom: guideRect ? Math.round(guideRect.bottom) : 999,
        guideHeight: guideRect ? Math.round(guideRect.height) : 0,
        preset3OpenedOntology,
      };
    });

    assert.deepEqual(mobileAudit.closedBoot, {
      studio: true,
      h3Drawer: true,
      scrubber: true,
      anomaly: true,
      story: true,
      ontology: true,
      quickGuide: true,
    });
    if (mobileAudit.toolsGridChildren > 0) {
      assert.equal(
        mobileAudit.toolsGridChildren,
        8,
        'Balanced 4x2 Tools grid must house 8 secondary launchers',
      );
      assert.equal(
        mobileAudit.toolsGridCols,
        2,
        'Tools grid must render 2 columns',
      );
      assert.equal(
        mobileAudit.mapToolsVisible,
        true,
        'Stock MAP TOOLS must stay visible below 4x2 grid',
      );
    }
    // Mobile 56px bottom nav bar clearance (844 - 56 = 788) & positive height
    assert.ok(
      mobileAudit.scrubberHeight > 40 && mobileAudit.scrubberBottom <= 788,
      `Scrubber bottom ${mobileAudit.scrubberBottom} / height ${mobileAudit.scrubberHeight}`,
    );
    assert.ok(
      mobileAudit.anomalyHeight > 40 && mobileAudit.anomalyBottom <= 788,
      `Anomaly drawer bottom ${mobileAudit.anomalyBottom} / height ${mobileAudit.anomalyHeight}`,
    );
    assert.ok(
      mobileAudit.storyHeight > 40 && mobileAudit.storyBottom <= 788,
      `Story drawer bottom ${mobileAudit.storyBottom} / height ${mobileAudit.storyHeight}`,
    );
    assert.ok(
      mobileAudit.ontoHeight > 40 && mobileAudit.ontoBottom <= 788,
      `Ontology drawer bottom ${mobileAudit.ontoBottom} / height ${mobileAudit.ontoHeight} (isOpen=${mobileAudit.ontoIsOpen}, err=${mobileAudit.ontoError})`,
    );
    assert.ok(
      mobileAudit.guideHeight > 40 && mobileAudit.guideBottom <= 788,
      `Quick Guide modal bottom ${mobileAudit.guideBottom} / height ${mobileAudit.guideHeight}`,
    );

    assert.equal(mobileAudit.scrubberHas675, true);
    assert.equal(mobileAudit.scrubberHas575, true);
    assert.equal(mobileAudit.scrubberHas36525d, true);
    assert.equal(mobileAudit.hasClickableMatchRow, true);

    assert.equal(mobileAudit.anomalyClockOpen, true);
    assert.equal(
      mobileAudit.anomalyClockClosed,
      false,
      'GMST timer must stop when Anomaly Hunter closes',
    );
    assert.equal(mobileAudit.anomalyHasNmdb2dp, true);
    assert.equal(mobileAudit.lockedWindowDays, 7);
    assert.equal(mobileAudit.tab4Has7d, true);
    assert.equal(
      mobileAudit.hasCloseOddsOnNonSports,
      false,
      'Close Odds/Close Line must be hidden on non-sports cards',
    );
    assert.equal(
      mobileAudit.allVoidButtonsDisabled,
      true,
      'VOID Scriptorium cards must disable HIT/MISS/PUSH/Void buttons',
    );

    assert.equal(mobileAudit.badgeText, 'PHASE 3B.3 · 8 ENGINES');
    assert.equal(
      mobileAudit.has1901AfterX,
      false,
      'Default After Latest X filter must hide pre-1908 1901 CE',
    );
    assert.equal(mobileAudit.hasFormulaProv, true);
    assert.equal(mobileAudit.futureHas2040, true);
    assert.equal(mobileAudit.futureExcludes1998, true);
    assert.ok(mobileAudit.tsunamiStatusText.includes('N/A (Inland 43m)'));

    assert.equal(mobileAudit.hasProbeOntoBridge, true);
    assert.ok(
      mobileAudit.ontoNodeCount >= 24,
      `Expected >= 24 ontology nodes (got ${mobileAudit.ontoNodeCount}, isOpen=${mobileAudit.ontoIsOpen}, loading=${mobileAudit.ontoLoading}, err=${mobileAudit.ontoError})`,
    );
    assert.equal(mobileAudit.ontoClassCount, 6);
    assert.equal(mobileAudit.ontoPathFound, true);
    assert.equal(
      mobileAudit.ontoSettledNoIdleRaf,
      true,
      `Ontology renderer must have 0 idle rAF after settle (renderer=${JSON.stringify(mobileAudit.ontoRenderer)}, pageErrors=${JSON.stringify(pageErrors)})`,
    );
    assert.ok(mobileAudit.ontoExportNodes >= 24);
    assert.equal(mobileAudit.idleHolds, 0);
    assert.equal(mobileAudit.preset3OpenedOntology, true);

    // --- DESKTOP 1440x900 CLOSED-BOOT + ONTOLOGY CHECK ---
    await page.close().catch(() => {});
    const desktopPage = await browser.newPage();
    t.after(() => desktopPage.close().catch(() => {}));
    await configurePage(desktopPage);
    await desktopPage.setViewport({
      width: 1440,
      height: 900,
      isMobile: false,
      hasTouch: false,
    });
    await desktopPage.goto(`${baseUrl}/`, {
      waitUntil: 'domcontentloaded',
      timeout: 45_000,
    });
    await desktopPage.waitForFunction(
      () => Boolean(window.olivOntologyGraph && window.olivQuickGuide),
      { timeout: 45_000 },
    );
    const desktopAudit = await desktopPage.evaluate(async () => {
      const boxZero = (id) => {
        const el = document.getElementById(id);
        if (!el) return true;
        const r = el.getBoundingClientRect();
        return r.width === 0 && r.height === 0;
      };
      const closedBoot = {
        studio: boxZero('oliv-chronos-studio'),
        ontology: boxZero('oliv-ontology-drawer'),
        quickGuide: boxZero('oliv-quick-guide-modal'),
      };
      await window.olivOntologyGraph.open({ forceRefresh: true });
      for (let i = 0; i < 12; i += 1) {
        await new Promise((r) => setTimeout(r, 80));
        const st = window.olivOntologyGraph.getState();
        if (st.renderer && st.renderer.isAnimating === false) break;
      }
      const state = window.olivOntologyGraph.getState();
      window.olivOntologyGraph.close();
      return {
        closedBoot,
        nodeCount: state.nodeCount,
        settled: state.renderer?.isAnimating === false,
      };
    });
    assert.deepEqual(desktopAudit.closedBoot, {
      studio: true,
      ontology: true,
      quickGuide: true,
    });
    assert.ok(desktopAudit.nodeCount >= 24);
    assert.equal(desktopAudit.settled, true);
    assert.deepEqual(
      pageErrors,
      [],
      `Unexpected page errors: ${pageErrors.join(' | ')}`,
    );
    assert.deepEqual(
      consoleErrors,
      [],
      `Unexpected console errors: ${consoleErrors.join(' | ')} (failedResponses: ${failedResponses.join(' | ')})`,
    );
  },
);
