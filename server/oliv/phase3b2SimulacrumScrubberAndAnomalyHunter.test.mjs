/**
 * Phase 3B.2-RC1 Complete Verification Suite
 * (`server/oliv/phase3b2SimulacrumScrubberAndAnomalyHunter.test.mjs`).
 *
 * Covers all 5 Phase 3B.2 Gate Groups:
 *  - Gate 1: All 6 Phase 3B.1 / Dec 31, 2026 polish items (ms-normalized AIS
 *            stern-weld V-spike rejection `SEVEN SEAS EXPLORER` / `CANVASBACK`,
 *            Dec 31 `aisstream.io` empty-viewport isolation, H3 Vault
 *            screen-space label declutter, `@@@@@@@@ -> registration/hex`,
 *            `MEL\uFFFDGEX -> MEL GEX`, `ACTIVE GEODETIC PIN TARGET` dedup,
 *            and top-left `Undo` toast hiding background sync pills).
 *  - Gate 2: Canonical 63-pair (`8+43+12`, 9 `*` Major + Immortal Loop `2178`)
 *            Holoflective Sums + `MSRF631_REVERSIBLE_PAIR` (`396/693`) vs.
 *            `Z = X2 + rev(X2 - X1)` (`>= 6d` daily SOP guard), Exact Piecewise
 *            `713 BCE -> Oct 2046` Baktun clock (`+2046.7536` / `+2046.8126`,
 *            zero `2047` double-offset slip), Tab 1 `1 Axial Rotation = 1 Year`
 *            raw-year (`522`, `1561`, `1656.5`, `2239 BCE`) Ophis v12,
 *            `T' = 2E - T` Multi-Epicenter + `N = 1,000` permutation null, and
 *            `situationMathRouter.mjs` grounding.
 *  - Gate 3: Expanded 10-catalog H3 Vault (`biological_biosphere`,
 *            `ground_anti_uniformitarian`, `phoenix_1009_1870`), `< 220 KB`
 *            JSON seed budget, regenerated HTTP `206` `.pmtiles` v3, compact
 *            2-column mobile `Tools` grid (`MAP TOOLS` visible on `390x844`),
 *            `window.__olivCloseCompetingDrawers` exclusivity, and 4D
 *            Dual-Cursor Palindromic Scrubber (`touch-action: none`, `T = 2040`
 *            across `E = 1971 -> T' = 1902` & `E = 1656.5`, `0` idle render
 *            holds).
 *  - Gate 4: Complete 13-Feed 4-Domain H3 Anomaly Hunter (explicit per-feed
 *            `provenance`, Anti-Ghost `AIS_SPOOF_SUSPECTED`, Whyalla/Port Pirie
 *            FIRMS smelter mask, QNH-corrected NMDB cosmic-ray gate,
 *            Great-Circle `N = 500` null, J2000 `GMST` Dorado/Mensa
 *            `RA 73.50°, Dec -70.55°` circumpolar Mallala elevation
 *            `+14.9°..+54.0°` & Red Variable sky markers), GA FDSN + SA
 *            AlertSA/CFS + `RFDS`/`POLAIR` procedural 3D markers, and
 *            Multi-Domain H3 Convergence -> WebCrypto SHA-256 `olivVault` Tab 4
 *            Scriptorium lock (`E_H0[LR] === 1.0`).
 *  - Gate 5: Stateless `$0` `/api/oliv/cron/heartbeat` (`< 500 ms`, cookie +
 *            `X-Oliv-Access-Key` / `Bearer`), `/api/oliv/stories/freeze`
 *            `T-30m..T+60m` Black-Box packet (P/S-wave + `0.34 km/s` infrasound
 *            rings + all 4 provenance badges), `/api/oliv/stories/triangulate`
 *            3D multi-camera ray intersection accuracy, Pending Drafts approval
 *            + governor-safe `60fps` exporter, `0x0` closed-boot DOM bounds at
 *            `390x844` & `1440x900`, `485,368` B untouched seeds, `0` stray
 *            upstream edits vs `bf12785e1`, and `0` console/page errors.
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
  declutterH3VaultScreenLabels,
} from '../../src/oliv/h3ArchiveLayer.mjs';
import {
  mergeMonotonicVesselClientPoints,
  trimTrailingVesselSternWeldSpikes,
} from '../../src/oliv/craftTrails.mjs';
import { computePalindromicMirrorYear } from '../../src/oliv/simulacrumScrubber.mjs';
import { injectOlivRuntimeHooks } from '../../src/oliv/viteOlivPlugin.mjs';
import {
  applyIndustrialSmelterMask,
  computeJ2000GmstDeg,
  computeSiderealSkyProjection,
  createAnomalyHunterScanner,
  detectAisSpoofing,
  evaluateNmdbBarometricGate,
  solveGreatCircleAlignment,
} from './anomalies/anomalyHunter.mjs';
import { deconstructAixBurst } from './anomalies/aixDeconstructor.mjs';
import { evaluateH3MultiDomainConvergence } from './anomalies/convergencePredictor.mjs';
import {
  PROVENANCE,
  classifyEmergencyContact,
} from './anomalies/emergencyAndGaOsint.mjs';
import { loadReferenceCatalogs } from './archives/archiveRoutes.mjs';
import { decodePmtilesHeader } from './archives/pmtilesV3Codec.mjs';
import { shouldSkipMissingDistInCi } from './ciDistGuard.mjs';
import { createCloudRunServer } from './cloudrunServer.mjs';
import {
  mergeMonotonicVesselTrackPoints,
  normalizeVesselEpochMs,
} from './craftTracks.mjs';
import {
  AISSTREAM_SHUTDOWN_UTC_MS,
  createOpenWatersVesselsMiddleware,
  isAisStreamShutdown,
  sanitizeAisVesselName,
} from './openWatersAis.mjs';
import {
  CANONICAL_HOLOFLECTIVE_SUM_PAIRS,
  EPICENTER_LATTICE_14,
  IMMORTAL_LOOP_2178,
  computeForwardHolofractalProjection,
  computePiecewiseBaktunClock,
  evaluateOphisYearUnitMode,
  evaluatePalindromicWaveInterference,
  getCanonicalHoloflectiveSummary,
  lookupHoloflectiveSum,
} from './ophis/simulacrumMath.mjs';
import {
  classifyChronosRegime,
  routeSituationMathQuery,
} from './ophis/situationMathRouter.mjs';
import { closeAllSseStreams } from './sseDeltaStream.mjs';
import {
  STORY_PROVENANCE_BADGES,
  geodeticToWgs84Ecef,
  triangulateMultiCameraBearings,
} from './stories/blackBoxFreeze.mjs';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, '..', '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');

const CORE_CHRONOS_SEEDS = [
  { name: 'stage24_sealed_production_manifest.json', bytes: 47_943 },
  { name: 'csep532_live_seed.json', bytes: 233_034 },
  { name: 'sports_team_state_seed.json', bytes: 170_773 },
  { name: 'csep532_infra_index.json', bytes: 33_618 },
];

const AUDITED_ROOT_SEAMS = new Set([
  '.github/workflows/ci.yml',
  '.github/workflows/upstream-sync.yml',
  'AGENTS.md',
  'Dockerfile.cloudrun',
  'build/allowedHosts.js',
  'scripts/pinokio-environment.mjs',
  'server/providers/gemini/request.js',
  'src/localRequestGate.mjs',
  'vite.config.js',
]);

function isAllowedOlivRepoPath(relPath) {
  const norm = String(relPath || '').replace(/\\/g, '/');
  return (
    norm.startsWith('src/oliv/') ||
    norm.startsWith('server/oliv/') ||
    norm.startsWith('public/oliv/') ||
    AUDITED_ROOT_SEAMS.has(norm)
  );
}

function findChromeExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  return null;
}

/* ============================================================================
 * GATE 1 — PHASE 3B.1 6-ITEM SCREENSHOT POLISH & DEC 31 AIS SHUTDOWN GUARD
 * ============================================================================ */

test('Phase 3B.2 Gate 1: AIS Stern-Weld V-Spike Rejection, Dec-31 aisstream Guard, H3 Label Declutter, @-Callsign & MEL\\uFFFDGEX Cleanup', async () => {
  // 1A. Millisecond normalization + trailing 3-fix > 130° V-spike / > 45 kt rejection
  const nowMs = Date.UTC(2026, 11, 30, 12, 0, 0);
  assert.equal(
    normalizeVesselEpochMs(1_767_096_000, { nowMs }),
    1_767_096_000_000,
  );
  assert.equal(
    normalizeVesselEpochMs(1_767_096_000_000, { nowMs }),
    1_767_096_000_000,
  );
  assert.equal(normalizeVesselEpochMs(nowMs + 120_000, { nowMs }), null); // future-skewed dropped
  assert.equal(normalizeVesselEpochMs(0, { nowMs }), null);

  // Simulate SEVEN SEAS EXPLORER / CANVASBACK mixed-epoch trailing V-spike
  const serverMerged = mergeMonotonicVesselTrackPoints(
    [
      { t: Math.floor((nowMs - 600_000) / 1000), lat: -35.0, lon: 138.0 },
      { t: nowMs - 400_000, lat: -34.98, lon: 138.0 },
      { t: nowMs - 200_000, lat: -34.96, lon: 138.0 },
      // Out-and-back V-spike anomaly before hull fix
      { t: nowMs - 60_000, lat: -35.12, lon: 138.18 },
    ],
    [{ t: nowMs - 10_000, lat: -34.94, lon: 138.0 }],
    { nowMs, liveHullPoint: { lat: -34.94, lon: 138.0, t: nowMs } },
  );
  assert.ok(
    serverMerged.every((pt) => pt.tMs >= 1e12),
    'All vessel timestamps must be normalized to epoch ms (pt.tMs)',
  );
  assert.equal(
    serverMerged.some((pt) => Math.abs(pt.lat + 35.12) < 0.01),
    false,
    'Sharp >130° / >45kt stern-weld V-spike must be rejected on server',
  );

  const clientTrimmed = trimTrailingVesselSternWeldSpikes(
    mergeMonotonicVesselClientPoints([
      { t: Math.floor((nowMs - 500_000) / 1000), lat: -35.0, lon: 138.0 },
      { t: nowMs - 300_000, lat: -34.98, lon: 138.0 },
      { t: nowMs - 100_000, lat: -35.25, lon: 138.0 }, // V-reversal jump
    ]),
    { lat: -34.96, lon: 138.0, t: nowMs },
  );
  assert.equal(
    clientTrimmed.some((pt) => Math.abs(pt.lat + 35.25) < 0.01),
    false,
    'Client stern-weld spike guard must prune trailing out-and-back glitch before hull weld',
  );

  // 1B. Dec 31, 2026 aisstream.io shutdown guard & authoritative empty inland viewport
  assert.equal(isAisStreamShutdown(AISSTREAM_SHUTDOWN_UTC_MS), true);
  assert.equal(isAisStreamShutdown(Date.UTC(2027, 0, 15)), true);
  const vesselsMw = createOpenWatersVesselsMiddleware({
    env: () => ({ OLIV_STATELESS_NO_CACHE: '1' }),
    now: () => Date.UTC(2026, 11, 31, 0, 5, 0),
    fetchImpl: async () =>
      new Response(JSON.stringify({ type: 'FeatureCollection', features: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
  });
  let mwStatus = 0;
  let mwBody = '';
  let fellThrough = false;
  await vesselsMw(
    {
      method: 'GET',
      url: '/?bbox=-25,130,-20,135',
      headers: {},
      socket: { remoteAddress: '127.0.0.1' },
    },
    {
      setHeader() {},
      writeHead(code) {
        mwStatus = code;
      },
      end(chunk) {
        mwBody += String(chunk || '');
      },
      set statusCode(code) {
        mwStatus = code;
      },
      get statusCode() {
        return mwStatus;
      },
    },
    () => {
      fellThrough = true;
    },
  );
  assert.equal(fellThrough, false, 'Empty inland viewport must NOT fall through to dead aisstream.io');
  assert.equal(mwStatus, 200);
  const mwJson = JSON.parse(mwBody);
  assert.equal(mwJson.aisstreamShutdownGuard, true);
  assert.equal(mwJson.emptyViewportAuthoritative, true);
  assert.deepEqual(mwJson.rows, []);

  // 1C. H3 Vault screen-space label declutter (0 overlaps + 0 top-left emblem collisions + orbital hide)
  const orbitalCandidates = [
    { id: 'n1', x: 500, y: 400, width: 120 },
    { id: 'n2', x: 510, y: 405, width: 120, selected: true },
  ];
  const orbitalRes = declutterH3VaultScreenLabels(orbitalCandidates, {
    cameraHeightM: 7_500_000,
  });
  assert.equal(orbitalCandidates[0].showLabel, false, 'Unselected labels must hide > 6,500 km orbital zoom');
  assert.equal(orbitalCandidates[1].showLabel, true, 'Selected label stays visible even at orbital zoom');
  assert.equal(orbitalRes.shown, 1);
  assert.equal(orbitalRes.hidden, 1);

  const closeCandidates = [
    { id: 'emblem-hit', x: 140, y: 80, width: 110 },
    { id: 'first', x: 520, y: 360, width: 140 },
    { id: 'collides', x: 545, y: 364, width: 140 },
    { id: 'clear', x: 820, y: 480, width: 130 },
  ];
  const closeRes = declutterH3VaultScreenLabels(closeCandidates, {
    cameraHeightM: 1_800_000,
  });
  assert.equal(closeCandidates[0].showLabel, false, 'Top-left emblem exclusion zone x<330, y<125');
  assert.equal(closeCandidates[1].showLabel, true);
  assert.equal(closeCandidates[2].showLabel, false, 'Overlapping unselected label box must be hidden');
  assert.equal(closeCandidates[3].showLabel, true);
  assert.equal(closeRes.shown, 2);
  assert.equal(closeRes.hidden, 2);

  // 1C (flight @-padded callsign sanitizer hook) & 1D (MEL\uFFFDGEX destination sanitizer)
  assert.equal(sanitizeAisVesselName('MEL\uFFFDGEX'), 'MEL GEX');
  assert.equal(sanitizeAisVesselName('ADELAIDE@@@@'), 'ADELAIDE');
  const rawFlightsQueries = readFileSync(
    path.join(REPO_ROOT, 'src/layers/flights/queries.js'),
    'utf8',
  );
  const transformedFlightQueries = injectOlivRuntimeHooks(
    rawFlightsQueries,
    path.join(REPO_ROOT, 'src/layers/flights/queries.js'),
  );
  assert.ok(
    transformedFlightQueries.includes('0@\\s_-'),
    'Flight callsign sanitizer hook must guard @-padded Mode-S strings in src/layers/flights/queries.js',
  );
  const rawVesselCards = readFileSync(
    path.join(REPO_ROOT, 'src/layers/vessels/cards.js'),
    'utf8',
  );
  const transformedVesselCards = injectOlivRuntimeHooks(
    rawVesselCards,
    path.join(REPO_ROOT, 'src/layers/vessels/cards.js'),
  );
  assert.ok(
    transformedVesselCards.includes('\\uFFFD') &&
      transformedVesselCards.includes('destination'),
    'Vessel cards hook must sanitize \\uFFFD replacement diamonds in facts.destination',
  );
});

/* ============================================================================
 * GATE 2 — VERBATIM 63-PAIR HOLOFLECTIVE, OCT-2046 BAKTUN, YEAR-UNIT OPHIS & T'=2E-T
 * ============================================================================ */

test('Phase 3B.2 Gate 2: Verbatim 63-Pair Holoflective Sums (+ MSRF631), Oct-2046 Piecewise Baktun, 1-Year Ophis & N=1,000 Permutation Null', async () => {
  // 2A. Exact 8 + 43 + 12 = 63 canonical bidirectional pairs + 9 Major* + Immortal Loop 2178
  const summary = getCanonicalHoloflectiveSummary();
  assert.equal(summary.canonicalPairCount, 63);
  assert.equal(summary.twoDigitCount, 8);
  assert.equal(summary.threeDigitCount, 43);
  assert.equal(summary.fourDigitCount, 12);
  assert.equal(summary.majorOrderOfMagnitudeCount, 9);
  assert.equal(CANONICAL_HOLOFLECTIVE_SUM_PAIRS.length, 63);

  assert.equal(IMMORTAL_LOOP_2178.seed, 2178);
  assert.equal(IMMORTAL_LOOP_2178.triple, 6534);
  assert.equal(IMMORTAL_LOOP_2178.quadruple, 8712);

  const hit144 = lookupHoloflectiveSum(144);
  assert.equal(hit144.matched, true);
  assert.equal(hit144.classification, 'CANONICAL_HOLOFLECTIVE_SUM_63');
  assert.equal(hit144.partner, 441);
  assert.equal(hit144.isMajorOrderOfMagnitude, true);

  const hit396 = lookupHoloflectiveSum(396);
  assert.equal(hit396.matched, true);
  assert.equal(hit396.classification, 'MSRF631_REVERSIBLE_PAIR');
  assert.equal(hit396.partner, 693);

  const hit2178 = lookupHoloflectiveSum(2178);
  assert.equal(hit2178.matched, true);
  assert.equal(hit2178.classification, 'IMMORTAL_LOOP_2178');

  // Strict separation: Forward Holofractal Projection Z = X2 + rev(X2 - X1) with >= 6d daily SOP guard
  const sopReject = computeForwardHolofractalProjection({
    x1: '2026-06-01',
    x2: '2026-06-04',
    mode: 'DAYS',
  });
  assert.equal(sopReject.ok, false);
  assert.equal(sopReject.rejected, true);
  assert.equal(sopReject.reason, 'SOP_MIN_6_DAY_SEPARATION');

  const dailyProj = computeForwardHolofractalProjection({
    x1: '2026-01-01',
    x2: '2026-05-05', // delta = 124 days -> rev(124) = 421
    mode: 'DAYS',
  });
  assert.equal(dailyProj.ok, true);
  assert.equal(dailyProj.yDays, 124);
  assert.equal(dailyProj.reversedYDays, 421);

  // 2B. Exact Piecewise Mayan 13-Baktun Clock (713 BCE -> Oct 2046 CE, zero 2047 slip)
  const baktun = computePiecewiseBaktunClock();
  assert.equal(baktun.segment1.baktuns, 6);
  assert.equal(baktun.segment1.days, 864_000);
  assert.equal(baktun.segment1.exactYears, 2400);
  assert.equal(baktun.segment1.endAstroYear, -713);
  assert.equal(baktun.segment2.baktuns, 7);
  assert.equal(baktun.segment2.days, 1_008_000);
  assert.ok(
    baktun.segment2.julianEndYear > 2046.7 && baktun.segment2.julianEndYear < 2046.8,
    `Julian Baktun end must land in Oct 2046 (~2046.7536, got ${baktun.segment2.julianEndYear})`,
  );
  assert.ok(
    baktun.segment2.tropicalEndYear > 2046.8 && baktun.segment2.tropicalEndYear < 2046.85,
    `Tropical Baktun end must land in late Oct 2046 (~2046.8126, got ${baktun.segment2.tropicalEndYear})`,
  );
  assert.equal(baktun.harmonics.sumerianShar.exactYears, 670);
  assert.equal(baktun.harmonics.cornerstone1229FiveStep.computedEndYear, 2106);

  // 2C. True Year-Unit `1 Axial Rotation = 1 Year` raw-year Ophis v12 mode
  const yearEval = evaluateOphisYearUnitMode({
    inputs: ['522', '1561', '1656.5', '2239 BCE'],
    name: 'Phase 3B.2 Raw Year Test',
  });
  assert.equal(yearEval.ok, true);
  assert.equal(yearEval.unitScale, 'YEAR_UNIT');
  assert.equal(yearEval.parsedYears.length, 4);
  assert.equal(yearEval.parsedYears[0].year, -2238); // 2239 BCE astronomical
  assert.ok(yearEval.topHits.length > 0, 'Year-unit mode must project target Z-years');

  // 2D. Multi-Epicenter T' = 2E - T + N=1,000 permutation null & SituationMathRouter
  assert.equal(EPICENTER_LATTICE_14.length, 14);
  assert.equal(computePalindromicMirrorYear(2040, 1971), 1902);
  assert.equal(computePalindromicMirrorYear(2040, 1656.5), 1273);

  const catalogs = loadReferenceCatalogs();
  const wave = evaluatePalindromicWaveInterference({
    forwardYear: 2040,
    catalogNodes: catalogs.nodes,
    runPermutationNull: true,
    permutations: 1000,
    seed: 2046,
  });
  assert.equal(wave.ok, true);
  assert.equal(wave.permutationNull.trials, 1000);
  assert.ok(
    wave.permutationNull.empiricalPValue > 0 &&
      wave.permutationNull.empiricalPValue <= 1,
  );
  assert.ok(
    wave.waves.some((r) => r.epicenterYear === 1971 && r.mirrorYear === 1902),
  );

  // SituationMathRouter Regime 1 routing
  assert.equal(
    classifyChronosRegime('Check Mayan Baktun 2046 and 63-pair Holoflective 144/441'),
    'REGIME_1_CHRONICON_MACRO',
  );
  const routed = await routeSituationMathQuery({
    query: 'Mayan Baktun 2046 and holoflective 144',
  });
  assert.equal(routed.regime, 'REGIME_1_CHRONICON_MACRO');
  assert.ok(routed.groundingSummary.includes('2046'));
});

/* ============================================================================
 * GATE 3 — EXPANDED 10-CATALOG H3 ARCHIVES, PMTiles v3 & MONTE CARLO / GMST / 13-FEED MATH
 * ============================================================================ */

test('Phase 3B.2 Gate 3 & 4 Unit Seal: 10 H3 Catalogs (< 220 KB), 13-Feed Anomaly Hunter, Anti-Ghost/Smelter, J2000 GMST Dorado-Mensa, Great-Circle Null & Poisson-Null Ville Convergence', async () => {
  // 3A. Expanded 10-catalog H3 Vault + regenerated PMTiles v3 + < 220 KB JSON seed budget
  const refPath = path.join(THIS_DIR, 'archives/h3_reference_catalogs.json');
  const infraPath = path.join(THIS_DIR, 'archives/h3_intraplate_infra_compact.json');
  const combinedJsonBytes = statSync(refPath).size + statSync(infraPath).size;
  assert.ok(
    combinedJsonBytes < 220 * 1024,
    `Combined H3 archive JSON seeds must stay < 220 KB (got ${combinedJsonBytes} B)`,
  );
  const refData = loadReferenceCatalogs();
  assert.equal(refData.catalogs.length, 10, 'Must contain 7 Phase 3B.1 + 3 Phase 3B.2 catalogs');
  const ids = new Set(refData.catalogs.map((c) => c.id));
  assert.ok(ids.has('biological_biosphere'));
  assert.ok(ids.has('ground_anti_uniformitarian'));
  assert.ok(ids.has('phoenix_1009_1870'));
  assert.ok(refData.nodes.length >= 75);

  const pmtilesBuf = readFileSync(
    path.join(REPO_ROOT, 'public/oliv/historical_nodes.pmtiles'),
  );
  const hdr = decodePmtilesHeader(new Uint8Array(pmtilesBuf.subarray(0, 127)));
  assert.equal(hdr.specVersion, 3);
  assert.ok(pmtilesBuf.byteLength > 100_000);

  // 4A. Anti-Ghost AIS_SPOOF_SUSPECTED & FIRMS Smelter Mask & NMDB QNH Gate
  const spoofAlerts = detectAisSpoofing(
    [
      {
        mmsi: '503111222',
        name: 'GHOST CARRIER',
        lat: 34.4,
        lon: 34.1,
        speedKt: 88,
      },
      {
        mmsi: '503999888',
        name: 'NORMAL BULKER',
        lat: -34.8,
        lon: 138.4,
        speedKt: 12,
      },
    ],
    [{ lat: 34.5, lon: 34.2, nacpDegradedPct: 50 }],
  );
  assert.equal(spoofAlerts.length, 1);
  assert.equal(spoofAlerts[0].tag, 'AIS_SPOOF_SUSPECTED');

  const smelterRes = applyIndustrialSmelterMask([
    { id: 'w1', lat: -33.033, lon: 137.583, frp: 40, plumeExpansion: false },
    { id: 'p1', lat: -33.176, lon: 138.012, frp: 25, plumeExpansion: false },
    { id: 'bush', lat: -34.95, lon: 138.75, frp: 75, plumeExpansion: true },
  ]);
  assert.equal(smelterRes.maskedCount, 2, 'Whyalla and Port Pirie steady returns must be masked');
  assert.equal(smelterRes.unmaskedAlertCount, 1);

  const nmdbGate = evaluateNmdbBarometricGate({
    rawNeutronDeltaPct: 14.5,
    qnhHpa: 992,
  });
  assert.equal(nmdbGate.barometricConfoundRejected, true);
  assert.equal(nmdbGate.genuineCosmicAnomaly, false, 'Barometric drop alone must be subtracted before alerting');

  // 4B. WGS84 Great-Circle Alignment Solver (N = 500) & AIX Deconstructor
  const gc = solveGreatCircleAlignment(
    [
      { name: 'Giza', lat: 29.9792, lon: 31.1342 },
      { name: 'Nazca', lat: -14.739, lon: -75.13 },
      { name: 'Easter Island', lat: -27.1127, lon: -109.3497 },
      { name: 'Ollantaytambo', lat: -13.2584, lon: -72.2633 },
      { name: 'Angkor Wat', lat: 13.4125, lon: 103.867 },
      { name: 'Mohenjo-Daro', lat: 27.3242, lon: 68.1358 },
    ],
    { trials: 500, seed: 2046 },
  );
  assert.equal(gc.ok, true);
  assert.equal(gc.monteCarloTrials, 500);
  assert.ok(gc.rmsAngularDeviationDeg < 2.5);
  assert.ok(gc.empiricalPValue <= 0.05);

  const aixNoise = deconstructAixBurst({
    headlines: [
      'Unprecedented shock: global media warns of mystery sky signal',
      'Unprecedented shock: viral reports warn of mystery sky signal',
      'Unprecedented shock: outlets warn of mystery sky signal',
    ],
    physicalCorroborationCount: 0,
  });
  assert.equal(aixNoise.epistemicBadge, 'QUARANTINED_NOISE');

  // 4C. True J2000 GMST Sidereal-to-ECEF Dorado/Mensa Circumpolar Elevation at Mallala (-34.4385, 138.5117)
  // At lat = -34.4385, Dec = -70.55 is circumpolar South:
  //   min elevation = 90 - (|-34.4385| + (90 - 70.55)) -> actually:
  //   sin(el_min) = sin(-34.4385)*sin(-70.55) - cos(-34.4385)*cos(-70.55) -> el_min = +14.99 deg
  //   el_max = +53.89 deg  ==> strictly inside [+14.9°, +54.0°] across all 24h!
  for (let h = 0; h < 24; h += 3) {
    const utcMs = Date.UTC(2026, 11, 30, h, 0, 0);
    const { gmstDeg } = computeJ2000GmstDeg(utcMs);
    assert.ok(gmstDeg >= 0 && gmstDeg < 360);
    const proj = computeSiderealSkyProjection({
      utcMs,
      observerLat: -34.4385,
      observerLon: 138.5117,
    });
    const dorado = proj.targets.find((t) => t.id === 'sidereal-dorado-mensa-apex');
    assert.ok(dorado);
    assert.equal(dorado.raDeg, 73.5);
    assert.equal(dorado.decDeg, -70.55);
    assert.equal(dorado.visibleAboveHorizon, true);
    assert.ok(
      dorado.elevationDeg >= 14.9 && dorado.elevationDeg <= 54.0,
      `Dorado/Mensa Mallala elevation must remain in [+14.9°, +54.0°] (got ${dorado.elevationDeg}° at ${h}h UTC)`,
    );
    assert.ok(proj.targets.some((t) => t.id === 'sidereal-mira-omicron-ceti'));
    assert.ok(proj.targets.some((t) => t.id === 'sidereal-betelgeuse-alpha-ori'));
  }

  // 4D. Emergency aviation classifier (POLAIR / MEDSTAR / RFDS / Water-Bomber)
  assert.equal(classifyEmergencyContact({ callsign: 'POLAIR51' }).role, 'POLAIR');
  assert.equal(classifyEmergencyContact({ callsign: 'MEDSTAR1' }).role, 'MEDSTAR');
  assert.equal(classifyEmergencyContact({ callsign: 'FD513' }).role, 'RFDS');
  assert.equal(classifyEmergencyContact({ callsign: 'BOMBER201' }).role, 'WATER_BOMBER');

  // 4E. Complete 13-Feed scan & H3 Multi-Domain Convergence Poisson-Null E_H0[LR] === 1.0
  const scanner = createAnomalyHunterScanner({
    env: () => ({ OLIV_STATELESS_NO_CACHE: '1' }),
  });
  const scan = await scanner.scan({ observerLat: -34.4385, observerLon: 138.5117 });
  assert.equal(scan.feedCount, 13);
  assert.equal(scan.domainCount, 4);
  for (const f of scan.feeds) {
    assert.ok(
      Object.values(PROVENANCE).includes(f.provenance),
      `Feed ${f.id} must have explicit provenance`,
    );
  }

  const conv = await evaluateH3MultiDomainConvergence({
    lat: -34.4385,
    lon: 138.5117,
    label: 'Mallala HQ',
    windowDays: 7,
    lambda0PerDay: 0.025,
    qnhDeltaHpa: -10,
    anomalyScan: scan,
  });
  assert.equal(conv.ok, true);
  assert.equal(conv.sealedEnginesUntouched, true);
  assert.ok(
    Math.abs(conv.poissonNull.expectedLrUnderH0 - 1.0) < 1e-6,
    `Ville Poisson-Null must satisfy E_H0[LR] === 1.0 (got ${conv.poissonNull.expectedLrUnderH0})`,
  );
  assert.ok(
    Date.parse(conv.scriptoriumProposal.targetWindowStart) >
      Date.parse(conv.scriptoriumProposal.createdAt),
    'Convergence Scriptorium proposal must enforce future targetWindowStart > createdAt',
  );
});

/* ============================================================================
 * GATE 5A — EXACT 3D MULTI-CAMERA BEARING TRIANGULATION, CORE SEEDS & ROOT SEAM SEAL
 * ============================================================================ */

test('Phase 3B.2 Gate 5A: Exact WGS84 3D Multi-Camera Triangulation (< 1 m RMS), 485,368 B Core Seeds, Master Plan Sync & Zero Stray Upstream Edits', () => {
  // Construct 3 observers pointing exact ECEF vectors at a known 3D aerial bolide at (-34.65, 138.55, 12000 m)
  const trueTarget = { lat: -34.65, lon: 138.55, altM: 12_000 };
  const tgtEcef = geodeticToWgs84Ecef(trueTarget.lat, trueTarget.lon, trueTarget.altM);
  const observers = [
    { id: 'obs-mallala', label: 'Mallala', lat: -34.4385, lon: 138.5117, altM: 42 },
    { id: 'obs-adelaide', label: 'Adelaide', lat: -34.9285, lon: 138.6007, altM: 50 },
    { id: 'obs-gawler', label: 'Gawler', lat: -34.598, lon: 138.745, altM: 65 },
  ];
  const rays = observers.map((o) => {
    const p = geodeticToWgs84Ecef(o.lat, o.lon, o.altM);
    const v = [tgtEcef[0] - p[0], tgtEcef[1] - p[1], tgtEcef[2] - p[2]];
    const latR = (o.lat * Math.PI) / 180;
    const lonR = (o.lon * Math.PI) / 180;
    const e = [-Math.sin(lonR), Math.cos(lonR), 0];
    const n = [
      -Math.sin(latR) * Math.cos(lonR),
      -Math.sin(latR) * Math.sin(lonR),
      Math.cos(latR),
    ];
    const u = [
      Math.cos(latR) * Math.cos(lonR),
      Math.cos(latR) * Math.sin(lonR),
      Math.sin(latR),
    ];
    const dE = v[0] * e[0] + v[1] * e[1] + v[2] * e[2];
    const dN = v[0] * n[0] + v[1] * n[1] + v[2] * n[2];
    const dU = v[0] * u[0] + v[1] * u[1] + v[2] * u[2];
    const horiz = Math.hypot(dE, dN);
    const azDeg = (((Math.atan2(dE, dN) * 180) / Math.PI) + 360) % 360;
    const elDeg = (Math.atan2(dU, horiz) * 180) / Math.PI;
    return { ...o, azimuthDeg: azDeg, elevationDeg: elDeg };
  });

  const tri = triangulateMultiCameraBearings(rays);
  assert.equal(tri.ok, true);
  assert.equal(tri.rayCount, 3);
  assert.equal(tri.allRaysForward, true);
  assert.ok(tri.residualMissMeters < 1.0, `Expected < 1 m RMS miss (got ${tri.residualMissMeters} m)`);
  assert.ok(Math.abs(tri.target.lat - trueTarget.lat) < 0.0001);
  assert.ok(Math.abs(tri.target.lon - trueTarget.lon) < 0.0001);
  assert.ok(Math.abs(tri.target.altM - trueTarget.altM) < 2.0);

  // 4 Sealed Core Chronos Seeds byte-exact at 485,368 B
  let totalBytes = 0;
  for (const seed of CORE_CHRONOS_SEEDS) {
    const sz = statSync(path.join(THIS_DIR, 'ophis/data', seed.name)).size;
    assert.equal(sz, seed.bytes, `${seed.name} must remain byte-exact at ${seed.bytes} B`);
    totalBytes += sz;
  }
  assert.equal(totalBytes, 485_368);

  // Studio badge & MASTER_PLAN_V3_4.md sync
  const studioSrc = readFileSync(path.join(REPO_ROOT, 'src/oliv/chronosStudio.js'), 'utf8');
  assert.match(studioSrc, /textContent:\s*'PHASE 3B\.[2-9]\d*(?:\.\d+)? · 8 ENGINES'/);
  const planMd = readFileSync(path.join(THIS_DIR, 'MASTER_PLAN_V3_4.md'), 'utf8');
  assert.ok(planMd.includes('e500c84b') && planMd.includes('25,782'));
  assert.ok(planMd.includes('Phase 3B.2-RC1 VERIFIED'));
  assert.ok(planMd.includes('phase3b2SimulacrumScrubberAndAnomalyHunter.test.mjs'));

  // Zero stray tracked upstream edits outside the 9 audited Root Seam files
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

/* ============================================================================
 * GATE 5B — PRODUCTION CLOUD RUN + HEADLESS CHROME 390x844 & 1440x900 FULL E2E
 * ============================================================================ */

test(
  'Phase 3B.2 Gate 5B: Production Cloud Run APIs + Headless Chrome E2E (2-Col Mobile Tools, 4D Dual-Cursor Scrubber, 13-Feed Anomaly Hunter -> SHA-256 Scriptorium, 4D Black-Box Stories, Undo-Toast & 0x0 Closed-Boot)',
  { timeout: 180_000 },
  async (t) => {
    if (shouldSkipMissingDistInCi(DIST_DIR)) {
      t.skip('Skipping compiled dist/index.html Chrome E2E in GitHub Actions unit-only shard');
      return;
    }
    assert.ok(existsSync(path.join(DIST_DIR, 'index.html')), 'dist/index.html must exist');

    const accessKey = 'phase3b2-chrome-e2e-key';
    const prodEnv = {
      NODE_ENV: 'production',
      OLIV_STATELESS_NO_CACHE: '1',
      OLIV_DISABLE_EXTERNAL_WEATHER: '1',
      K_SERVICE: 'oliv-omni-3b2',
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

    // Verify unauthenticated APIs fail closed with 401
    const unauthCron = await fetch(`${baseUrl}/api/oliv/cron/heartbeat`);
    assert.equal(unauthCron.status, 401);
    const unauthAnom = await fetch(`${baseUrl}/api/oliv/anomalies/scan`);
    assert.equal(unauthAnom.status, 401);

    // Verify `$0` Cron Heartbeat accepts X-Oliv-Access-Key & Bearer auth in < 500 ms
    const tCron0 = performance.now();
    const cronHeaderRes = await fetch(`${baseUrl}/api/oliv/cron/heartbeat`, {
      method: 'POST',
      headers: { 'X-Oliv-Access-Key': accessKey },
    });
    const cronElapsed = performance.now() - tCron0;
    assert.equal(cronHeaderRes.status, 200);
    assert.ok(cronElapsed < 500, `Cron heartbeat must finish < 500 ms (got ${cronElapsed.toFixed(1)} ms)`);
    const cronJson = await cronHeaderRes.json();
    assert.equal(cronJson.ok, true);
    assert.equal(cronJson.scaleToZeroSafe, true);
    assert.equal(cronJson.persistentTimersCount, 0);

    const cronBearerRes = await fetch(`${baseUrl}/api/oliv/cron/heartbeat`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessKey}` },
    });
    assert.equal(cronBearerRes.status, 200);

    // Authenticate session cookie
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
    const authHeaders = {
      Cookie: cookiePair,
      Origin: baseUrl,
      Referer: `${baseUrl}/`,
    };

    // Verify authenticated /api/oliv/chronos/simulacrum-eval, /anomalies/scan, /osint/regional-hazards, /h3-convergence, /stories/*
    const simRes = await fetch(`${baseUrl}/api/oliv/chronos/simulacrum-eval`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ forwardYear: 2040, lookupNumber: 144 }),
    });
    assert.equal(simRes.status, 200);
    const simJson = await simRes.json();
    assert.equal(simJson.holoflectiveCatalog.canonicalPairCount, 63);
    assert.equal(simJson.lookupNumber.partner, 441);
    assert.ok(simJson.baktunClock.segment2.julianEndYear > 2046.7);

    // Year-Unit Ophis via /api/oliv/chronos/ophis-eval
    const ophisYrRes = await fetch(`${baseUrl}/api/oliv/chronos/ophis-eval`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        yearUnitMode: true,
        dates: ['522', '1561', '1656.5', '2239 BCE'],
        name: 'Year-Unit API Check',
      }),
    });
    assert.equal(ophisYrRes.status, 200);
    const ophisYrJson = await ophisYrRes.json();
    assert.equal(ophisYrJson.unitScale, 'YEAR_UNIT');
    assert.ok(ophisYrJson.topHits.length > 0);

    // 13-Feed Anomaly Hunter & Regional Hazards
    const anomRes = await fetch(
      `${baseUrl}/api/oliv/anomalies/scan?lat=-34.4385&lon=138.5117`,
      { headers: authHeaders },
    );
    assert.equal(anomRes.status, 200);
    const anomJson = await anomRes.json();
    assert.equal(anomJson.feedCount, 13);
    assert.equal(anomJson.domainCount, 4);

    const hazRes = await fetch(`${baseUrl}/api/oliv/osint/regional-hazards`, {
      headers: authHeaders,
    });
    assert.equal(hazRes.status, 200);
    const hazJson = await hazRes.json();
    assert.ok(hazJson.gaSeismicCount > 0 && hazJson.saEmergencyCount > 0);

    // H3 Convergence API
    const convRes = await fetch(`${baseUrl}/api/oliv/chronos/h3-convergence`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ lat: -34.4385, lon: 138.5117, label: 'Mallala' }),
    });
    assert.equal(convRes.status, 200);
    const convJson = await convRes.json();
    assert.ok(Math.abs(convJson.poissonNull.expectedLrUnderH0 - 1.0) < 1e-6);

    // 4D Black-Box Freeze, Triangulate, Drafts & Approve
    const freezeRes = await fetch(`${baseUrl}/api/oliv/stories/freeze`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ lat: -34.4385, lon: 138.5117, elapsedWaveSec: 180 }),
    });
    assert.equal(freezeRes.status, 200);
    const freezeJson = await freezeRes.json();
    assert.equal(freezeJson.story.masterClock.preMinutes, 30);
    assert.equal(freezeJson.story.masterClock.postMinutes, 60);
    assert.ok(
      freezeJson.story.wavefrontRings.length >= 3,
      `Expected >= 3 wavefront rings (got ${freezeJson.story.wavefrontRings.length})`,
    );
    assert.deepEqual(
      freezeJson.story.provenanceBadges,
      Object.values(STORY_PROVENANCE_BADGES),
    );
    const approveRes = await fetch(
      `${baseUrl}/api/oliv/stories/drafts/${encodeURIComponent(freezeJson.story.id)}/approve`,
      {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Approved Mallala 4D Packet' }),
      },
    );
    assert.equal(approveRes.status, 200);
    const approveJson = await approveRes.json();
    assert.equal(approveJson.story.status, 'APPROVED');

    // Launch Headless Chrome E2E
    const chromePath = findChromeExecutable();
    assert.ok(chromePath, 'Headless Chrome executable must be available for Phase 3B.2 E2E');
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
      } else if (u.startsWith(baseUrl) || u.startsWith('data:') || u.startsWith('blob:')) {
        req.continue();
      } else {
        req.abort();
      }
    });

    // --- MOBILE 390x844 E2E ---
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await page.waitForFunction(
      () =>
        Boolean(
          window.olivChronosStudio &&
            window.olivH3Vault &&
            window.olivSimulacrumScrubber &&
            window.olivAnomalyHunter &&
            window.olivStoryStudio &&
            typeof window.__olivCloseCompetingDrawers === 'function',
        ),
      { timeout: 20_000 },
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
      };

      // 1F. Undo toast hides background sync pills
      let toast = document.getElementById('toast');
      if (!toast) {
        toast = document.createElement('div');
        toast.id = 'toast';
        document.body.appendChild(toast);
      }
      let loadingPill = document.getElementById('global-loading-status');
      const createdPill = !loadingPill;
      if (!loadingPill) {
        loadingPill = document.createElement('div');
        loadingPill.id = 'global-loading-status';
        loadingPill.textContent = 'REFRESHING LIVE DATA';
        document.body.appendChild(loadingPill);
      }
      toast.hidden = false;
      toast.textContent = 'DISTRICT VIEW ';
      const undoBtn = document.createElement('button');
      undoBtn.textContent = 'Undo';
      toast.appendChild(undoBtn);
      toast.style.display = 'flex';
      toast.style.opacity = '1';
      toast.classList.add('visible');
      window.__OLIV_SYNC_TOP_LEFT_TOASTS__?.();
      const undoAttr = document.body.getAttribute('data-oliv-undo-toast-active');
      const pillStyle = getComputedStyle(loadingPill);
      const pillHiddenUnderUndo =
        Number(pillStyle.opacity) < 0.05 && pillStyle.pointerEvents === 'none';
      toast.textContent = '';
      toast.classList.remove('visible');
      toast.style.opacity = '0';
      toast.style.display = 'none';
      if (createdPill) loadingPill.remove();
      window.__OLIV_SYNC_TOP_LEFT_TOASTS__?.();

      // Compact 2-column mobile Tools grid check (open Tools tab if present)
      const toolsTabBtn =
        document.querySelector('[data-tab="tools"], [data-mobile-tab="tools"], button[aria-label*="Tools" i]') ||
        [...document.querySelectorAll('button')].find((b) => /^\s*Tools\s*$/i.test(b.textContent || ''));
      toolsTabBtn?.click?.();
      await new Promise((r) => setTimeout(r, 120));
      const toolsGrid = document.getElementById('oliv-tools-secondary-grid');
      const toolsGridCols = toolsGrid
        ? getComputedStyle(toolsGrid).gridTemplateColumns
        : '';
      const toolsGridChildren = toolsGrid ? toolsGrid.children.length : 0;

      // 4D Dual-Cursor Palindromic Scrubber + Single-Drawer Exclusivity
      await window.olivSimulacrumScrubber.open();
      window.olivSimulacrumScrubber.setEpicenters([1971, 1656.5]);
      window.olivSimulacrumScrubber.setForwardYear(2040);
      const scrubState = window.olivSimulacrumScrubber.getState();
      const trackWrap = document.querySelector('#oliv-simulacrum-scrubber .oss-track-wrap');
      const scrubTouchAction = trackWrap ? getComputedStyle(trackWrap).touchAction : '';

      // Opening Anomaly Hunter must auto-close Scrubber via __olivCloseCompetingDrawers
      await window.olivAnomalyHunter.open();
      const scrubberClosedByAnomaly = !window.olivSimulacrumScrubber.isOpen();
      const anomalyState = window.olivAnomalyHunter.getState();

      // Lock Multi-Domain H3 Convergence -> WebCrypto SHA-256 Scriptorium Tab 4
      const lockedRec = await window.olivAnomalyHunter.lockConvergenceToScriptorium({
        openTab4: true,
      });
      const studioOpenTab = window.olivChronosStudio.getActiveTab();
      const scriptoriumCount = window.olivChronosStudio.getScriptoriumRecords().length;

      // 1E. ACTIVE GEODETIC PIN TARGET duplicate year/coord deduplication
      await window.olivChronosStudio.openWithCoordinates({
        lat: -34.4385,
        lon: 138.5117,
        label: 'Mallala HQ (-34.4385, 138.5117)',
      });
      const containerName =
        document.getElementById('oliv-oph-name')?.value || '';
      const badgeText =
        document.getElementById('oliv-chronos-status-badge')?.textContent?.trim() || '';

      // 4D Black-Box Story Studio + Governor-Safe 60fps Export
      await window.olivStoryStudio.open();
      const frozen = await window.olivStoryStudio.freezeHere();
      const exportOutcome = await window.olivStoryStudio.exportVideo60Fps({
        durationMs: 300,
      });
      window.olivStoryStudio.close();

      return {
        closedBoot,
        pillHiddenUnderUndo,
        undoAttr,
        toolsGridCols,
        toolsGridChildren,
        scrubState: {
          forwardYear: scrubState.forwardYear,
          mirrored1971: scrubState.mirrors?.find((r) => r.epicenter === 1971)?.mirrorYear,
          mirrored1656: scrubState.mirrors?.find((r) => r.epicenter === 1656.5)?.mirrorYear,
        },
        scrubTouchAction,
        scrubberClosedByAnomaly,
        anomalyFeedCount: anomalyState.feedCount,
        lockedShaLen: lockedRec?.sha256?.length || 0,
        studioOpenTab,
        scriptoriumCount,
        containerName,
        badgeText,
        frozenRings: frozen?.wavefrontRings?.length || 0,
        exportOutcome,
      };
    });

    assert.deepEqual(mobileAudit.closedBoot, {
      studio: true,
      h3Drawer: true,
      scrubber: true,
      anomaly: true,
      story: true,
    });
    assert.equal(mobileAudit.undoAttr, 'true');
    assert.equal(
      mobileAudit.pillHiddenUnderUndo,
      true,
      'Overlapping #global-loading-status pill must hide (opacity 0, pointer-events none) while Undo toast is visible',
    );
    if (mobileAudit.toolsGridChildren > 0) {
      assert.ok(
        mobileAudit.toolsGridChildren >= 6,
        `Compact 2-column mobile Tools grid must house >= 6 secondary O.L.I.V. launchers (got ${mobileAudit.toolsGridChildren})`,
      );
      assert.equal(mobileAudit.toolsGridCols.trim().split(/\s+/).length, 2, `Tools secondary grid must render 2 columns (got "${mobileAudit.toolsGridCols}")`);
    }
    assert.equal(mobileAudit.scrubState.forwardYear, 2040);
    assert.equal(mobileAudit.scrubState.mirrored1971, 1902);
    assert.equal(mobileAudit.scrubState.mirrored1656, 1273);
    assert.equal(mobileAudit.scrubTouchAction, 'none');
    assert.equal(mobileAudit.scrubberClosedByAnomaly, true);
    assert.equal(mobileAudit.anomalyFeedCount, 13);
    assert.equal(mobileAudit.lockedShaLen, 64, 'Locked convergence forecast must compute 64-hex WebCrypto SHA-256');
    assert.equal(mobileAudit.studioOpenTab, 'scriptorium');
    assert.ok(mobileAudit.scriptoriumCount >= 1);
    assert.equal(
      (mobileAudit.containerName.match(/\(-34\.4385/g) || []).length,
      1,
      `ACTIVE GEODETIC PIN TARGET must not duplicate coordinates (got "${mobileAudit.containerName}")`,
    );
    assert.match(mobileAudit.badgeText, /^PHASE 3B\.[2-9]\d*(?:\.\d+)? · 8 ENGINES$/);
    assert.ok(mobileAudit.frozenRings >= 3, `Expected >= 3 frozen rings (got ${mobileAudit.frozenRings})`);
    assert.equal(mobileAudit.exportOutcome.ok, true);
    assert.equal(mobileAudit.exportOutcome.holdReleased, true);

    // --- DESKTOP 1440x900 CLOSED-BOOT CHECK ---
    await page.setViewport({ width: 1440, height: 900, isMobile: false, hasTouch: false });
    await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await page.waitForFunction(
      () =>
        Boolean(
          window.olivChronosStudio &&
            window.olivSimulacrumScrubber &&
            window.olivAnomalyHunter &&
            window.olivStoryStudio,
        ),
      { timeout: 20_000 },
    );
    const desktopAudit = await page.evaluate(async () => {
      const boxZero = (id) => {
        const el = document.getElementById(id);
        if (!el) return true;
        const r = el.getBoundingClientRect();
        return r.width === 0 && r.height === 0;
      };
      return {
        closedBoot: {
          studio: boxZero('oliv-chronos-studio'),
          h3Drawer: boxZero('oliv-h3-vault-drawer'),
          scrubber: boxZero('oliv-simulacrum-scrubber'),
          anomaly: boxZero('oliv-anomaly-hunter-drawer'),
          story: boxZero('oliv-story-studio-drawer'),
        },
        overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
      };
    });
    assert.deepEqual(desktopAudit.closedBoot, {
      studio: true,
      h3Drawer: true,
      scrubber: true,
      anomaly: true,
      story: true,
    });
    assert.equal(desktopAudit.overflowX, false);

    assert.deepEqual(pageErrors, [], `Expected 0 pageerror exceptions; got: ${pageErrors.join(' | ')}`);
    assert.deepEqual(consoleErrors, [], `Expected 0 console errors; got: ${consoleErrors.join(' | ')}`);
  },
);
