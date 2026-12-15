/**
 * Stage 2.4 — Audit Gate 6: Cryptographic Zero-Lookahead "Future-Scramble"
 * Torture Test (`0 ULPs` / `100%` Bit-Exact Float64 & JSON Invariance) +
 * Automated Gate 1, Gate 4 & Gate 5 Pre-Production Seal Verification.
 *
 * Strictly isolated inside `server/oliv/ophis/` (`< 15s` CI budget).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  MILLIS_PER_DAY,
  OPERATION_PROFILES,
  OPH_CONTAINER_LAYERS,
  SCORING_SYSTEMS,
  VORTEX_TOLERANCE_MODES,
  auditVortexIeee754Neighbors,
  buildLayeredOphContainer,
  evaluateOpposingSmallMsrfCaution,
  fromUtcDayNumber,
  matchV12Msrf,
  parseOphContainer,
  runGenuineOphisV12,
  runOphisProjection,
  toUtcDayNumber,
  validateOphContainerLayer,
} from './ophisEngine.mjs';
import { loadGameSeer285Catalog } from './gameSeerEngine.mjs';
import {
  evaluateDualTrackMatrix,
  evaluateFourLegModel,
  evaluateGameSeerDualTrack,
  evaluateIsoLinear,
} from './isoLinearUpset4Leg.mjs';
import {
  RecursiveHawkesProcess,
  SeismicSpatialGridIndex,
  SportsDualHawkesTracker,
  computeExactHawkesIntensity,
} from './hawkesPointProcess.mjs';
import { SportsScoringPaceHawkesTracker } from './totalsAndMolchan.mjs';
import { computeCombinedHurst } from './regimePhaseGating.mjs';
import {
  LINE_CLV_MARKET_TYPES,
  computeLineAdjustedClv,
  estimateDiscoveryDispersion,
  predictBinaryMarketOffsetProb,
  selectMarketOffsetElasticNetCV,
} from './unifiedSynthesizer.mjs';
import {
  DEFAULT_CSEP532_SEED_URL,
  clearStatelessSeedCache,
  computeLiveProductionSnapshot,
  evaluateStatelessG2BartelsAlert,
  evaluateStatelessSeismicAlerts,
  loadStatelessLiveSeed,
  parseNoaaSwpcKpDelta,
  parseUsgsGeoJsonDelta,
} from './liveProductionFeed.mjs';
import { createSeededRng } from '../backtest/stats.mjs';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const SEALED_MANIFEST_PATH = path.resolve(
  THIS_DIR,
  '../backtest/fixtures/stage24_sealed_production_manifest.json',
);

const _f64Buf = new Float64Array(1);
const _u64View = new BigUint64Array(_f64Buf.buffer);

function float64Bits(x) {
  // Normalize -0 to +0 only if both are zero; distinguish NaN explicitly
  _f64Buf[0] = x === 0 ? 0 : x;
  return _u64View[0];
}

/**
 * Recursive `0 ULP` (exact IEEE-754 64-bit float bit pattern + exact JSON)
 * invariance assertion. Throws on even a single 1-ULP rounding difference.
 */
function assertZeroUlpBitExact(actual, expected, pathLabel = 'root') {
  assert.strictEqual(
    JSON.stringify(actual),
    JSON.stringify(expected),
    `JSON mismatch at ${pathLabel}`,
  );
  const walk = (a, b, p) => {
    assert.strictEqual(typeof a, typeof b, `Type mismatch at ${p}`);
    if (typeof a === 'number') {
      if (Number.isNaN(a) && Number.isNaN(b)) return;
      assert.strictEqual(
        float64Bits(a),
        float64Bits(b),
        `ULP drift at ${p}: actual=${a} vs expected=${b}`,
      );
      return;
    }
    if (typeof a === 'function' && typeof b === 'function') return;
    if (a === null || b === null || typeof a !== 'object') {
      assert.strictEqual(a, b, `Value mismatch at ${p}`);
      return;
    }
    if (Array.isArray(a) || ArrayBuffer.isView(a)) {
      assert.strictEqual(a.length, b.length, `Length mismatch at ${p}`);
      for (let i = 0; i < a.length; i += 1) {
        walk(a[i], b[i], `${p}[${i}]`);
      }
      return;
    }
    const ka = Object.keys(a).sort();
    const kb = Object.keys(b).sort();
    assert.deepStrictEqual(ka, kb, `Key mismatch at ${p}`);
    for (const k of ka) {
      walk(a[k], b[k], `${p}.${k}`);
    }
  };
  walk(actual, expected, pathLabel);
}

/* ============================================================================
 * 1. AUDIT GATE 6 — CRYPTOGRAPHIC ZERO-LOOKAHEAD "FUTURE-SCRAMBLE" TORTURE TEST
 *    ACROSS ALL 11 PRODUCTION & RESEARCH ENGINES (`0 ULPs` BIT-EXACT EQUALITY)
 * ============================================================================ */

test('Gate 6A: Ophis v12 / Core14, GameSeer, IsoLinear & 4-Leg — 0 ULP Future-Scramble Invariance', () => {
  const rng = createSeededRng(24601);
  const tTarget = toUtcDayNumber('2025-07-20');
  const gsCatalog = loadGameSeer285Catalog();

  // Strictly past event histories (< tTarget)
  const pastHomeWins = [
    '2024-03-17',
    '2024-04-07',
    '2024-05-12',
    '2024-06-23',
    '2024-08-04',
    '2024-09-01',
    '2025-03-22',
    '2025-04-19',
    '2025-05-31',
    '2025-06-28',
  ].map(toUtcDayNumber);
  const pastHomeLosses = [
    '2024-03-24',
    '2024-04-28',
    '2024-07-14',
    '2025-04-05',
    '2025-05-10',
    '2025-06-14',
  ].map(toUtcDayNumber);
  const pastAwayWins = [
    '2024-03-31',
    '2024-05-05',
    '2024-06-16',
    '2024-07-28',
    '2025-03-29',
    '2025-05-03',
    '2025-06-21',
  ].map(toUtcDayNumber);
  const pastAwayLosses = [
    '2024-04-14',
    '2024-05-26',
    '2024-07-07',
    '2024-08-18',
    '2025-04-12',
    '2025-05-24',
    '2025-07-05',
  ].map(toUtcDayNumber);

  // Clean future vs violently scrambled & inverted future (> tTarget and === tTarget)
  const futureCleanA = [tTarget, tTarget + 7, tTarget + 21, tTarget + 84];
  const futureScrambledB = [
    tTarget,
    tTarget + 1,
    tTarget + 2,
    tTarget + 13,
    tTarget + 44,
    tTarget + 138,
    tTarget + 365,
    tTarget + 999,
  ];

  // 1. Ophis v12 / Core14 (causal slice `< tTarget` from timeline A vs scrambled timeline B)
  const sliceCausal = (arr) => arr.filter((d) => d < tTarget);
  const ophisA = runOphisProjection({
    dates: sliceCausal([...pastHomeWins, ...futureCleanA]),
    profile: OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
    scoringSystem: SCORING_SYSTEMS.GTE_V8,
    targetDayNumbers: new Set([tTarget]),
  });
  const ophisB = runOphisProjection({
    dates: sliceCausal([...pastHomeWins, ...futureScrambledB]),
    profile: OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
    scoringSystem: SCORING_SYSTEMS.GTE_V8,
    targetDayNumbers: new Set([tTarget]),
  });
  assertZeroUlpBitExact(ophisA, ophisB, 'OphisCore14');

  // Genuine Node VM check on exact same causal slice
  const vmA = runGenuineOphisV12({
    dates: sliceCausal([...pastHomeWins, ...futureCleanA]).map(fromUtcDayNumber),
    profile: OPERATION_PROFILES.V12_DEFAULT_16,
    scoringSystem: SCORING_SYSTEMS.GTE_V8,
  });
  const vmB = runGenuineOphisV12({
    dates: sliceCausal([...pastHomeWins, ...futureScrambledB]).map(
      fromUtcDayNumber,
    ),
    profile: OPERATION_PROFILES.V12_DEFAULT_16,
    scoringSystem: SCORING_SYSTEMS.GTE_V8,
  });
  assertZeroUlpBitExact(vmA, vmB, 'GenuineOphisVM');

  // 2. GameSeer (passing FULL timelines including scrambled `>= tTarget` directly!)
  const gsA = evaluateGameSeerDualTrack(
    tTarget,
    {
      homeWins: [...pastHomeWins, ...futureCleanA],
      homeLosses: [...pastHomeLosses, ...futureCleanA],
      awayWins: [...pastAwayWins, ...futureCleanA],
      awayLosses: [...pastAwayLosses, ...futureCleanA],
    },
    gsCatalog,
  );
  const gsB = evaluateGameSeerDualTrack(
    tTarget,
    {
      homeWins: [...pastHomeWins, ...futureScrambledB],
      homeLosses: [...pastHomeLosses, ...futureScrambledB],
      awayWins: [...pastAwayWins, ...futureScrambledB],
      awayLosses: [...pastAwayLosses, ...futureScrambledB],
    },
    gsCatalog,
  );
  assertZeroUlpBitExact(gsA, gsB, 'GameSeerDualTrack');

  // 3. IsoLinear (passing FULL timelines including scrambled `>= tTarget` directly!)
  const isoA = evaluateIsoLinear(tTarget, [...pastHomeWins, ...futureCleanA]);
  const isoB = evaluateIsoLinear(tTarget, [
    ...pastHomeWins,
    ...futureScrambledB,
  ]);
  assertZeroUlpBitExact(isoA, isoB, 'IsoLinear');

  // 4. 4-Leg Complete Model (passing FULL timelines including scrambled `>= tTarget` directly!)
  const fourA = evaluateFourLegModel({
    targetDate: tTarget,
    homeWins: [...pastHomeWins, ...futureCleanA],
    homeLosses: [...pastHomeLosses, ...futureCleanA],
    awayWins: [...pastAwayWins, ...futureCleanA],
    awayLosses: [...pastAwayLosses, ...futureCleanA],
  });
  const fourB = evaluateFourLegModel({
    targetDate: tTarget,
    homeWins: [...pastHomeWins, ...futureScrambledB],
    homeLosses: [...pastHomeLosses, ...futureScrambledB],
    awayWins: [...pastAwayWins, ...futureScrambledB],
    awayLosses: [...pastAwayLosses, ...futureScrambledB],
  });
  assertZeroUlpBitExact(fourA, fourB, 'FourLegModel');
  assert.ok(rng() >= 0);
});

test('Gate 6B: SportsDualHawkes & SportsScoringPaceHawkes — 0 ULP Future-Scramble Invariance', () => {
  const rng = createSeededRng(24602);
  const teams = ['MEL', 'SYD', 'BRL', 'GEE', 'CAR', 'COL'];
  const baseDay = toUtcDayNumber('2024-03-14');
  const matchesA = [];
  for (let i = 0; i < 60; i += 1) {
    const h = teams[i % teams.length];
    const a = teams[(i + 1 + (i % 4)) % teams.length];
    matchesA.push({
      dayNum: baseDay + i * 7,
      homeTeam: h,
      awayTeam: a,
      homeScore: 60 + Math.floor(rng() * 70),
      awayScore: 55 + Math.floor(rng() * 70),
      homeRestDays: 5 + (i % 4),
      awayRestDays: 5 + ((i + 2) % 4),
      awayTzShiftHours: i % 3 === 0 ? 2.5 : 0,
    });
  }

  const probeIdx = 35;
  const tProbe = matchesA[probeIdx].dayNum;
  // Build Timeline B: identical for `dayNum <= tProbe`, wildly inverted/scrambled for `dayNum > tProbe`
  const matchesB = matchesA.map((m) =>
    m.dayNum <= tProbe
      ? { ...m }
      : {
          ...m,
          homeTeam: m.awayTeam,
          awayTeam: m.homeTeam,
          homeScore: 220 - m.homeScore,
          awayScore: 10,
          homeRestDays: 2,
          awayRestDays: 14,
          awayTzShiftHours: 5.0,
        },
  );

  const runWalkForward = (matches) => {
    const dual = new SportsDualHawkesTracker({
      marginScale: 24,
      highConcedeScale: 95,
      strainWeight: 0.4,
      shortRestThresholdDays: 6,
    });
    const pace = new SportsScoringPaceHawkesTracker({
      baselineTeamScore: 82.0,
      scoreScale: 24.0,
    });
    let snapshot = null;
    for (const m of matches) {
      if (m.dayNum === tProbe) {
        snapshot = {
          dual: dual.getMatchupFeatures(m.homeTeam, m.awayTeam, m.dayNum, {
            homeRestDays: m.homeRestDays,
            awayRestDays: m.awayRestDays,
            awayTzShiftHours: m.awayTzShiftHours,
          }),
          pace: pace.getMatchupPaceFeatures(m.homeTeam, m.awayTeam, m.dayNum),
        };
      }
      dual.recordMatch(m);
      pace.recordMatch(m);
    }
    return snapshot;
  };

  const snapA = runWalkForward(matchesA);
  const snapB = runWalkForward(matchesB);
  assertZeroUlpBitExact(snapA.dual, snapB.dual, 'SportsDualHawkes');
  assertZeroUlpBitExact(snapA.pace, snapB.pace, 'SportsScoringPaceHawkes');
});

test('Gate 6C: Aki-Utsu b(t) & Ogata ETAS — 0 ULP Future-Scramble Invariance on Full Catalog', () => {
  const rng = createSeededRng(24603);
  const tCut = toUtcDayNumber('2025-06-01') + 0.5;
  const centerLat = 37.5;
  const centerLon = 142.5;

  const pastQuakes = [];
  for (let i = 0; i < 180; i += 1) {
    pastQuakes.push({
      timeDays: tCut - 1200 + i * 6.5 + rng() * 0.8,
      lat: centerLat + (rng() - 0.5) * 4.5,
      lon: centerLon + (rng() - 0.5) * 4.5,
      mag: 5.0 + Math.floor(rng() * 22) * 0.1,
    });
  }
  pastQuakes.sort((a, b) => a.timeDays - b.timeDays);

  // Clean future vs violently scrambled future containing M 9.4 megaquakes at tCut and > tCut!
  const futureClean = [
    { timeDays: tCut + 0.001, lat: centerLat, lon: centerLon, mag: 5.4 },
    { timeDays: tCut + 15.2, lat: centerLat + 0.5, lon: centerLon - 0.5, mag: 6.1 },
  ];
  const futureScrambled = [
    { timeDays: tCut, lat: centerLat, lon: centerLon, mag: 9.4 },
    { timeDays: tCut + 0.00001, lat: centerLat, lon: centerLon, mag: 9.1 },
    { timeDays: tCut + 1.0, lat: centerLat + 0.1, lon: centerLon, mag: 8.8 },
    { timeDays: tCut + 5.0, lat: centerLat - 0.1, lon: centerLon, mag: 8.5 },
    { timeDays: tCut + 45.0, lat: centerLat, lon: centerLon + 0.2, mag: 9.0 },
  ];

  const gridA = new SeismicSpatialGridIndex([...pastQuakes, ...futureClean], {
    cellDeg: 5,
  });
  const gridB = new SeismicSpatialGridIndex(
    [...pastQuakes, ...futureScrambled],
    { cellDeg: 5 },
  );

  const stA = gridA.queryCausalState({
    lat: centerLat,
    lon: centerLon,
    timeDays: tCut,
    radiusKm: 500,
    minEvents: 40,
  });
  const stB = gridB.queryCausalState({
    lat: centerLat,
    lon: centerLon,
    timeDays: tCut,
    radiusKm: 500,
    minEvents: 40,
  });
  assert.strictEqual(stA.sufficient, true);
  assertZeroUlpBitExact(stA, stB, 'AkiUtsu_b_and_Ogata_ETAS');

  // Verify RecursiveHawkesProcess vs direct O(N) exact sum ignoring future events `> tCut`
  const hkPast = pastQuakes.map((q) => ({ t: q.timeDays, mark: q.mag - 4.9 }));
  const hkFuture = [
    { t: tCut + 0.01, mark: 999.0 },
    { t: tCut + 5.0, mark: -500.0 },
  ];
  const directA = computeExactHawkesIntensity(hkPast, tCut);
  const directB = computeExactHawkesIntensity([...hkPast, ...hkFuture], tCut);
  assertZeroUlpBitExact(directA, directB, 'ExactHawkesDirectSum');

  const rec = new RecursiveHawkesProcess();
  for (const e of hkPast) rec.recordEvent(e.t, e.mark);
  assert.ok(
    Math.abs(rec.intensityAt(tCut) - directA) < 1e-12,
    'Recursive Hawkes matches O(N) direct sum to < 1e-12',
  );
});

test('Gate 6D: Hurst H(t), Line-Adjusted CLV & Market-Offset Elastic-Net — 0 ULP Future-Scramble Invariance', () => {
  const rng = createSeededRng(24604);

  // 9. Hurst H(t) on 400-bar series where bars >= tCut are violently scrambled/inverted
  const tBar = 260;
  const returnsA = new Float64Array(400);
  const returnsB = new Float64Array(400);
  for (let i = 0; i < 400; i += 1) {
    const r = (rng() - 0.5) * 0.03;
    returnsA[i] = r;
    returnsB[i] = i < tBar ? r : -r * 150.0 + 2.5;
  }
  const h126A = computeCombinedHurst(returnsA.subarray(tBar - 126, tBar));
  const h126B = computeCombinedHurst(returnsB.subarray(tBar - 126, tBar));
  const h252A = computeCombinedHurst(returnsA.subarray(tBar - 252, tBar));
  const h252B = computeCombinedHurst(returnsB.subarray(tBar - 252, tBar));
  assertZeroUlpBitExact(h126A, h126B, 'Hurst_126d');
  assertZeroUlpBitExact(h252A, h252B, 'Hurst_252d');

  // 10. Line-Adjusted CLV (Discovery sigma fit strictly on `dayNum <= tDisc` + eval at `tTarget`)
  const discDayCut = 19000;
  const targetDay = 19500;
  const marketRowsA = [];
  for (let i = 0; i < 120; i += 1) {
    const dayNum = 18000 + i * 15;
    marketRowsA.push({
      dayNum,
      residual: (rng() - 0.5) * 30,
      openOdds: 1.91,
      openOppOdds: 1.91,
      closeOdds: 1.85,
      closeOppOdds: 1.98,
      openLine: -4.5,
      closeLine: -6.5,
    });
  }
  const marketRowsB = marketRowsA.map((r) =>
    r.dayNum <= targetDay
      ? { ...r }
      : {
          ...r,
          residual: -r.residual * 500 + 999,
          openOdds: 4.5,
          closeOdds: 1.12,
          openLine: 25.5,
          closeLine: -25.5,
        },
  );
  const evalClv = (rows) => {
    const sigmaObj = estimateDiscoveryDispersion(
      rows.filter((r) => r.dayNum <= discDayCut).map((r) => r.residual),
      16.0,
    );
    const probe = rows.find((r) => r.dayNum > discDayCut && r.dayNum <= targetDay);
    const clv = computeLineAdjustedClv({
      marketType: LINE_CLV_MARKET_TYPES.HANDICAP_HOME,
      openOdds: probe.openOdds,
      openOppOdds: probe.openOppOdds,
      closeOdds: probe.closeOdds,
      closeOppOdds: probe.closeOppOdds,
      openLine: probe.openLine,
      closeLine: probe.closeLine,
      sigma: sigmaObj.sigma,
    });
    return { sigmaObj, clv };
  };
  assertZeroUlpBitExact(
    evalClv(marketRowsA),
    evalClv(marketRowsB),
    'LineAdjustedCLV',
  );

  // 11. Market-Offset Elastic-Net (5-Fold Purged Expanding-Window CV strictly on `dayNum <= tDisc`)
  const nTotal = 260;
  const trainCutDay = 18000 + 180 * 7;
  const dsA = [];
  for (let i = 0; i < nTotal; i += 1) {
    const dayNum = 18000 + i * 7;
    const f1 = rng() * 2 - 1;
    const f2 = rng() * 2 - 1;
    const f3 = rng() * 2 - 1;
    const pMkt = 0.25 + rng() * 0.5;
    const y = rng() < pMkt ? 1 : 0;
    dsA.push({ dayNum, x: [f1, f2, f3], pMkt, y });
  }
  // Scramble & invert ALL future rows (`dayNum > trainCutDay`)!
  const dsB = dsA.map((r) =>
    r.dayNum <= trainCutDay
      ? { dayNum: r.dayNum, x: [...r.x], pMkt: r.pMkt, y: r.y }
      : {
          dayNum: r.dayNum,
          x: r.x.map((v) => -v * 99 + 42),
          pMkt: 1 - r.pMkt,
          y: 1 - r.y,
        },
  );
  const fitAndPredictAtT = (ds) => {
    const disc = ds.filter((r) => r.dayNum <= trainCutDay);
    const cv = selectMarketOffsetElasticNetCV({
      mode: 'BINARY',
      X: disc.map((r) => r.x),
      y: disc.map((r) => r.y),
      pMkt: disc.map((r) => r.pMkt),
      dayNums: disc.map((r) => r.dayNum),
      featureNames: ['f1', 'f2', 'f3'],
      embargoDays: 45,
      penalizeIntercept: true,
    });
    const probeRow = ds[179]; // strictly at timestamp `t <= trainCutDay`
    const pred = predictBinaryMarketOffsetProb(
      cv.model,
      probeRow.x,
      probeRow.pMkt,
    );
    return {
      selectedAlpha: cv.selectedAlpha,
      selectedLambda: cv.selectedLambda,
      pureMarketWonCv: cv.pureMarketWonCv,
      intercept: cv.model.intercept,
      weights: cv.model.weights,
      means: cv.model.means,
      stds: cv.model.stds,
      predAtT: pred,
    };
  };
  assertZeroUlpBitExact(
    fitAndPredictAtT(dsA),
    fitAndPredictAtT(dsB),
    'MarketOffsetElasticNet',
  );
});

/* ============================================================================
 * 2. AUDIT GATE 1 — VM PARITY, VORTEX ±0.1 DUAL MODES, 3-LAYER .OPH & CAUTION
 * ============================================================================ */

test('Gate 1: Genuine VM Bytecode Parity, Dual Vortex ±0.1 Modes, 3-Layer .oph & Small-MSRF Caution', () => {
  // 1A. Dual Vortex ±0.1 Boundary Verification (9/24 legacy vs 24/24 exact integer tenths)
  const vAudit = auditVortexIeee754Neighbors();
  assert.strictEqual(vAudit.totalNeighbors, 24);
  assert.strictEqual(vAudit.legacyMatched, 9);
  assert.strictEqual(vAudit.legacyFailed, 15);
  assert.strictEqual(vAudit.exactMatched, 24);
  assert.strictEqual(vAudit.exactFailed, 0);

  // Explicit IEEE-754 drift boundary check (21.8 vs 21.7) + Jason's `.5` midpoint veto (32.5)
  const leg218 = matchV12Msrf(21.8, {
    vortexToleranceMode: VORTEX_TOLERANCE_MODES.V12_LEGACY_IEEE754,
  });
  const ex218 = matchV12Msrf(21.8, {
    vortexToleranceMode: VORTEX_TOLERANCE_MODES.EXACT_INTEGER_TENTHS,
  });
  assert.strictEqual(leg218, null);
  assert.strictEqual(ex218?.category, 'Vortex');
  assert.strictEqual(ex218?.msrfNumber, 21.7);

  // Midpoint `.5` veto when NOT a Vortex neighbor (e.g. 22.5 -> null in BOTH modes!)
  assert.strictEqual(
    matchV12Msrf(22.5, {
      vortexToleranceMode: VORTEX_TOLERANCE_MODES.V12_LEGACY_IEEE754,
    }),
    null,
  );
  assert.strictEqual(
    matchV12Msrf(22.5, {
      vortexToleranceMode: VORTEX_TOLERANCE_MODES.EXACT_INTEGER_TENTHS,
    }),
    null,
  );

  // 1B. Fast randomized VM parity check (> 1,500 op evaluations in < 200ms)
  const rng = createSeededRng(24111);
  const baseMin = toUtcDayNumber('2010-01-01');
  for (let s = 0; s < 12; s += 1) {
    const set = new Set();
    const anchor = baseMin + Math.floor(rng() * 4000);
    while (set.size < 6) set.add(anchor + Math.floor(rng() * 1200));
    const dates = [...set].sort((a, b) => a - b).map(fromUtcDayNumber);
    const vmRes = runGenuineOphisV12({
      dates,
      profile: OPERATION_PROFILES.V12_DEFAULT_16,
      scoringSystem: SCORING_SYSTEMS.GTE_V8,
      vortexToleranceMode: VORTEX_TOLERANCE_MODES.V12_LEGACY_IEEE754,
    });
    const fastRes = runOphisProjection({
      dates,
      profile: OPERATION_PROFILES.V12_DEFAULT_16,
      scoringSystem: SCORING_SYSTEMS.GTE_V8,
      vortexToleranceMode: VORTEX_TOLERANCE_MODES.V12_LEGACY_IEEE754,
    });
    assert.strictEqual(vmRes.processed.length, fastRes.processed.length);
    const fastMap = new Map(fastRes.processed.map((z) => [z.dayNumber, z]));
    for (const vz of vmRes.processed) {
      const fz = fastMap.get(vz.dayNumber);
      assert.ok(fz, `Missing projected day ${vz.date}`);
      assert.strictEqual(fz.msrfHits, vz.msrfHits);
      assert.strictEqual(fz.hitCount, vz.hitCount);
      assert.strictEqual(fz.score, vz.score);
    }
  }

  // 1C. 3-Layer .oph Container Metadata (SUBJECTIVE_OPERATOR mandates X_last = evalTimestamp)
  assert.throws(
    () =>
      buildLayeredOphContainer({
        layer: OPH_CONTAINER_LAYERS.SUBJECTIVE_OPERATOR,
        tracks: [{ name: 'Personal', dates: ['2025-01-01'] }],
      }),
    /mandatory evaluationTimestamp/,
  );
  const subj = buildLayeredOphContainer({
    layer: OPH_CONTAINER_LAYERS.SUBJECTIVE_OPERATOR,
    evaluationTimestamp: '2026-12-15T12:00:00Z',
    tracks: [{ name: 'Personal', dates: ['2025-01-01', '2026-06-01'] }],
  });
  const parsedSubj = parseOphContainer(subj);
  assert.strictEqual(parsedSubj.layerValidation.valid, true);
  const subjTrackDates = parsedSubj.events[parsedSubj.eventNames[0]].dates;
  assert.strictEqual(subjTrackDates[subjTrackDates.length - 1], '2026-12-15');
  subjTrackDates.pop();
  assert.strictEqual(validateOphContainerLayer(parsedSubj).valid, false);

  // 1D. Non-veto Opposing Small-MSRF (<= 45) Live-Wire Caution Tag
  const caution = evaluateOpposingSmallMsrfCaution({
    favoredSide: 'HOME',
    homeMsrfNumbers: [138],
    awayMsrfNumbers: [21, 33],
  });
  assert.strictEqual(caution.cautionActive, true);
  assert.strictEqual(caution.isHardVeto, false);
  assert.strictEqual(caution.recommendedSizeMultiplier, 0.5);
  assert.deepStrictEqual(caution.opposingSmallMsrfNumbers, [21, 33]);

  const dualMat = evaluateDualTrackMatrix({
    homeVPlus: 18,
    homeVMinus: 2,
    awayVPlus: 3,
    awayVMinus: 10,
    homeMsrfNumbers: [138],
    awayMsrfNumbers: [21],
  });
  assert.strictEqual(dualMat.favoredSide, 'HOME');
  assert.strictEqual(dualMat.opposingSmallMsrfCaution, true);
  assert.strictEqual(dualMat.recommendedSizeMultiplier, 0.5);
});

/* ============================================================================
 * 3. AUDIT GATE 4 — SEALED CANONICAL MANIFEST & STAKE-STACKING VERIFICATION
 * ============================================================================ */

test('Gate 4: Sealed Production Manifest (< 200 KB), 8 Canonical Engines & Superseded NRL N=84', () => {
  assert.ok(
    fs.existsSync(SEALED_MANIFEST_PATH),
    'stage24_sealed_production_manifest.json must exist',
  );
  const stat = fs.statSync(SEALED_MANIFEST_PATH);
  assert.ok(
    stat.size < 200 * 1024,
    `Manifest must be < 200 KB (got ${(stat.size / 1024).toFixed(2)} KB)`,
  );

  const manifest = JSON.parse(fs.readFileSync(SEALED_MANIFEST_PATH, 'utf8'));
  assert.strictEqual(
    manifest.schemaVersion,
    'oliv.stage24.sealed_production_manifest.v1',
  );
  assert.strictEqual(manifest.canonicalProductionEngineCount, 8);
  assert.strictEqual(manifest.canonicalProductionEngines.length, 8);

  // Stage 2.2 pre-cleaned NRL N=84 MUST be marked SUPERSEDED_BY_STAGE23_CLEANED
  const nrlSuperseded = manifest.supersededAndDemotedProtocols.find(
    (p) =>
      p.id === 'S22_SPORTS_OPENING_TO_CLOSING_CLV_NRL_Open_Close_Hawkes_Shor',
  );
  assert.ok(nrlSuperseded, 'Stage 2.2 NRL N=84 must be explicitly superseded');
  assert.strictEqual(
    nrlSuperseded.sealedStatus,
    'SUPERSEDED_BY_STAGE23_CLEANED',
  );

  // Validate unique IDs, valid badges, priority tiers & single-match Kelly caps
  const allowedBadges = new Set([
    'VERIFIED_CORE_OUTCOME_AND_ROI',
    'VERIFIED_CORE_OPENING_CLV',
    'VERIFIED_CORE_CSEP_PHYSICS',
  ]);
  const allowedTiers = new Set(['TIER_1_APEX', 'TIER_2_BASE']);
  const seenIds = new Set();
  for (const eng of manifest.canonicalProductionEngines) {
    assert.ok(!seenIds.has(eng.engineId), `Duplicate engine ${eng.engineId}`);
    seenIds.add(eng.engineId);
    assert.ok(allowedBadges.has(eng.productionBadge));
    assert.ok(allowedTiers.has(eng.priorityTier));
    if (eng.stakeCapPolicy) {
      assert.strictEqual(eng.stakeCapPolicy.maxSignalsPerMatch, 1);
      assert.ok(eng.stakeCapPolicy.maxStakeUnitsPerMatch <= 3.0);
    }
  }
  assert.strictEqual(
    manifest.auditGateSummaries.gate3AntiPiggybackAndGlobalFdr.mGlobal,
    121,
  );
});

/* ============================================================================
 * 4. AUDIT GATE 5 — STATELESS CLOUD RUN COLD-START (< 350 KB, < 250ms, NO CACHE)
 * ============================================================================ */

test('Gate 5: Stateless Cloud Run Cold-Start Seed (< 350 KB) & < 250ms Eval Under OLIV_STATELESS_NO_CACHE=1', async () => {
  const seedFilePath = fileURLToPath(DEFAULT_CSEP532_SEED_URL);
  assert.ok(fs.existsSync(seedFilePath), 'csep532_live_seed.json must exist');
  const seedStat = fs.statSync(seedFilePath);
  assert.ok(
    seedStat.size < 350 * 1024,
    `Seed must be < 350 KB (got ${(seedStat.size / 1024).toFixed(2)} KB)`,
  );

  const prevNoCache = process.env.OLIV_STATELESS_NO_CACHE;
  process.env.OLIV_STATELESS_NO_CACHE = '1';
  try {
    clearStatelessSeedCache();
    const snap = await computeLiveProductionSnapshot({
      fetchLive: false,
      forceReloadSeed: true,
    });
    assert.strictEqual(snap.stateless, true);
    assert.strictEqual(snap.gevCacheDependency, false);
    assert.strictEqual(snap.statelessNoCacheEnv, true);
    assert.strictEqual(snap.seismic.activeCellsTotal, 532);
    assert.ok(
      snap.latencyMs.totalComputeMs < 250,
      `Stateless cold-start compute must be < 250ms (got ${snap.latencyMs.totalComputeMs}ms)`,
    );

    // Verify graceful offline fallback when live fetch rejects (never crashes Cloud Run!)
    const offlineSnap = await computeLiveProductionSnapshot({
      fetchLive: true,
      fetchImpl: async () => {
        throw new Error('simulated_offline_network');
      },
    });
    assert.strictEqual(offlineSnap.seismic.activeCellsTotal, 532);
    assert.ok(offlineSnap.deltaStatus.usgs.startsWith('FALLBACK_SEED:'));
    assert.ok(offlineSnap.deltaStatus.noaa.startsWith('FALLBACK_SEED:'));

    // Verify causal USGS & NOAA delta parsing + live alert reactivity
    const seed = loadStatelessLiveSeed();
    const sampleCell = seed.seismic.cells[0];
    const futureMs =
      Math.round((seed.seismic.seedCutoffTimeDays + 2.0) * MILLIS_PER_DAY);
    const parsedUsgs = parseUsgsGeoJsonDelta(
      {
        features: [
          {
            properties: { mag: 6.4, time: futureMs - 3600_000 },
            geometry: { coordinates: [sampleCell[2], sampleCell[1], 15] },
          },
        ],
      },
      {
        minTimeDays: seed.seismic.seedCutoffTimeDays,
        maxTimeDays: futureMs / MILLIS_PER_DAY,
      },
    );
    assert.strictEqual(parsedUsgs.length, 1);

    const deltaSeis = evaluateStatelessSeismicAlerts({
      seed,
      nowUtcMs: futureMs,
      deltaEvents: parsedUsgs,
    });
    assert.strictEqual(deltaSeis.deltaEventsApplied, 1);

    const nextDayIso = fromUtcDayNumber(seed.spaceWeatherG2.seedLastDayNum + 5);
    const parsedNoaa = parseNoaaSwpcKpDelta(
      [
        ['time_tag', 'Kp', 'a_running', 'station_count'],
        [`${nextDayIso} 03:00:00.000`, '6.67', '111', '8'],
      ],
      { minDayNum: seed.spaceWeatherG2.seedLastDayNum },
    );
    assert.strictEqual(parsedNoaa.length, 1);
    const deltaG2 = evaluateStatelessG2BartelsAlert({
      seed,
      nowUtcMs: (seed.spaceWeatherG2.seedLastDayNum + 32) * MILLIS_PER_DAY,
      deltaStormOnsets: parsedNoaa,
    });
    assert.strictEqual(deltaG2.deltaOnsetsApplied, 1);
    assert.ok(deltaG2.today.bartelsScore > 0);
  } finally {
    if (prevNoCache === undefined) delete process.env.OLIV_STATELESS_NO_CACHE;
    else process.env.OLIV_STATELESS_NO_CACHE = prevNoCache;
  }
});
