import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  DIURNAL_CUTOFF_MODES,
  OPERATION_PROFILES,
  PROTOCOL_PRIME,
  buildTeamOphContainer,
  computeAstronomicalSunset,
  computeV12TotalScore,
  getOperationProfileSpecs,
  getV12RuntimeConstants,
  normalizeVenueDiurnalDate,
  ophFlip,
  ophRound,
  parseOphContainer,
  runGenuineOphisV12,
  runGenuineV12UnitTests,
  runOphisProjection,
} from './ophisEngine.mjs';
import {
  buildJuly20BenchmarkDates,
  buildSynthetic10SundayLattice2025,
  solveBackwardFromAnchorX1,
  solveBackwardFromAnchorX2,
  solveBackwardPairsForY,
} from './zInversionSolver.mjs';
import {
  loadMsrf631Hierarchy,
  traceVortexHolography,
  vortexHolographyStep,
} from './msrf631Hierarchy.mjs';
import {
  evaluateGameSeerDirect,
  loadGameSeer285Catalog,
} from './gameSeerEngine.mjs';
import {
  computeLeg3CycleScore,
  evaluateDualTrackMatrix,
  evaluateFourLegModel,
  evaluateIsoLinear,
  evaluateSevenPointUpset,
  evaluateThreeEngineConsensus,
} from './isoLinearUpset4Leg.mjs';
import {
  buildDiurnalSolarProjections,
  buildHoloflective75Catalog,
} from './holoflectiveAndDiurnal.mjs';
import {
  GEODETIC_CONSTANTS,
  computeIsometricYearMatrix,
  evaluateGeodeticCorridor,
  evaluateNoSideReboundVeto,
  evaluateScriptoriumNecropolisLedger,
  evaluateUniversalCycleHarmonics,
  gregorianToJdn,
  historicalDateToJdn,
  jdnToGregorian,
  jdnToJulian,
  julianToJdn,
  queryEclipseCorridor,
} from './isometricChronosGrid.mjs';
import {
  ASeqHPC,
  ASeqPreCntr,
  ASeqPreTree,
  bruteForceCountSequence,
} from './aSeqPrefixEngine.mjs';
import { readXlsxFile } from './xlsxReader.mjs';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const FOUR_LEG_XLSX = path.join(
  THIS_DIR,
  '..',
  'backtest',
  'fixtures',
  'Ophis_4Leg_Complete_Model.xlsx',
);

describe('Stage 2.0 — Engine A: Genuine Ophis v12 Core, Inversion & Profiles', () => {
  it('passes 100% of genuine untouched ophis_unit_tests.js inside sterile Node VM', () => {
    const res = runGenuineV12UnitTests();
    assert.equal(res.passed, true, `v12 unit test errors: ${res.errors.join('; ')}`);
    assert.deepEqual(res.errors, []);

    const constants = getV12RuntimeConstants();
    assert.equal(constants.OPH_PI, 3.14);
    assert.equal(constants.OPH_PHI, 1.618);
    assert.equal(constants.PHI_RAW, 1.61803398875);
    assert.equal(constants.OPH_CRV, 5.08);
    assert.equal(constants.OPH_HEP, 7.01);
    assert.equal(constants.HIGHEST_MSRF_NUMBER, 2559);
    assert.equal(ophRound(21.4), 21);
    assert.equal(ophFlip(700), 7);
    assert.equal(ophFlip(21), 12);
    assert.equal(ophFlip(12.34), 43.21);
  });

  it('reproduces cell-for-cell the 16-date July 20, 2026 Algebraic Inversion Benchmark', () => {
    const dates = buildJuly20BenchmarkDates();
    assert.equal(dates.length, 16);
    assert.equal(dates[0], '2024-08-12');
    assert.equal(dates[dates.length - 1], '2026-07-13');

    // Run inside the genuine untouched Ophis v12 VM
    const vmRes = runGenuineOphisV12({
      dates,
      profile: OPERATION_PROFILES.V12_DEFAULT_16,
    });
    assert.equal(vmRes.status, 'OK');

    const z20 = vmRes.zDates['2026-07-20'];
    assert.ok(z20, '2026-07-20 Z-date must exist');
    assert.equal(z20.opHits, 43);
    assert.equal(z20.msrfHits, 1);
    assert.deepEqual(z20.msrfNumbers, [21]);
    assert.equal(z20.hitCount, 44);
    assert.equal(z20.opScore, 33.0);
    assert.equal(z20.score, 49.5);

    const z16 = vmRes.zDates['2026-07-16'];
    assert.ok(z16, '2026-07-16 halo Z-date must exist');
    assert.equal(z16.opHits, 41);
    assert.equal(z16.msrfHits, 2);
    assert.deepEqual([...z16.msrfNumbers].sort((a, b) => a - b), [12, 42]);
    assert.equal(z16.hitCount, 43);
    assert.equal(z16.opScore, 31.0);
    assert.equal(z16.baseScorePreMultiply, 32.0); // 31.0 + 1.0 remaining Normal MSRF
    assert.equal(z16.score, 48.0); // (31.0 + 1.0) * 1.5

    // Verify 100% bit-exact parity of the fast-path DAYS projection engine
    const fastRes = runOphisProjection({
      dates,
      profile: OPERATION_PROFILES.V12_DEFAULT_16,
    });
    assert.equal(fastRes.zDates['2026-07-20'].opHits, z20.opHits);
    assert.equal(fastRes.zDates['2026-07-20'].hitCount, z20.hitCount);
    assert.equal(fastRes.zDates['2026-07-20'].score, z20.score);
    assert.deepEqual(fastRes.zDates['2026-07-20'].msrfNumbers, z20.msrfNumbers);
    assert.equal(fastRes.zDates['2026-07-16'].opHits, z16.opHits);
    assert.equal(fastRes.zDates['2026-07-16'].hitCount, z16.hitCount);
    assert.equal(fastRes.zDates['2026-07-16'].score, z16.score);
    assert.deepEqual(
      [...fastRes.zDates['2026-07-16'].msrfNumbers].sort((a, b) => a - b),
      [12, 42],
    );

    // Verify exact MSRF multi-hit scoring invariant directly across mixed tiers
    const mixed = computeV12TotalScore(10.0, [
      { msrfNumber: 126, points: 2, category: 'Important', multiplier: 2.0 },
      { msrfNumber: 21, points: 1, category: 'Normal', multiplier: 1.5 },
      { msrfNumber: 84, points: 2, category: 'Important', multiplier: 2.0 },
    ]);
    // Highest tier 2.0x consumed once; remaining (1 + 2 = 3) added before 2.0x => (10 + 3) * 2 = 26
    assert.equal(mixed.multiplier, 2.0);
    assert.equal(mixed.msrfSubscore, 3);
    assert.equal(mixed.totalScore, 26.0);
  });

  it('reproduces synthetic 10-Sunday 2025 Weekly-Lattice 2.4x Sunday aliasing and HEP removal', () => {
    const sundays = buildSynthetic10SundayLattice2025();
    assert.equal(sundays.length, 10);
    for (const d of sundays) {
      assert.equal(new Date(`${d}T00:00:00Z`).getUTCDay(), 0, `${d} must be Sunday`);
    }

    const withHep = runOphisProjection({
      dates: sundays,
      profile: OPERATION_PROFILES.V12_DEFAULT_16,
      filters: { f1BeforeLastX: true, f2OnLastX: true, f5MaxDays: 2559 },
    });
    const noHep = runOphisProjection({
      dates: sundays,
      profile: OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      filters: { f1BeforeLastX: true, f2OnLastX: true, f5MaxDays: 2559 },
    });

    const weekdayScoreShare = (res) => {
      const byDay = [0, 0, 0, 0, 0, 0, 0];
      for (const z of res.processed) {
        const wd = new Date(`${z.date}T00:00:00Z`).getUTCDay();
        byDay[wd] += z.score;
      }
      const total = byDay.reduce((a, b) => a + b, 0);
      const meanPerDay = total / 7;
      return {
        byDay,
        sundayRatio: byDay[0] / meanPerDay,
        sunMonRatio: (byDay[0] + byDay[1]) / (2 * meanPerDay),
      };
    };

    const hepStats = weekdayScoreShare(withHep);
    const noHepStats = weekdayScoreShare(noHep);

    // 7.01 * 7k = 49.07k => lands heavily on Sunday/Monday (7*7k = 0 mod 7)
    assert.ok(
      hepStats.sundayRatio >= 2.0,
      `Expected >= 2.0x Sunday aliasing with O15/O16 HEP, got ${hepStats.sundayRatio.toFixed(2)}x`,
    );
    assert.ok(
      noHepStats.sundayRatio < hepStats.sundayRatio,
      `Expected ORIGINAL_CORE_14_NO_HEP (${noHepStats.sundayRatio.toFixed(2)}x) to reduce Sunday aliasing vs V12_DEFAULT_16 (${hepStats.sundayRatio.toFixed(2)}x)`,
    );
  });

  it('enforces SANDBOX_314159 Y > 120 HEP gate, 0.365 exclusion, F1-F8 filters, 6-event .oph, < 2 X-date immunity, and Protocol Prime', () => {
    const sbOps = getOperationProfileSpecs(OPERATION_PROFILES.SANDBOX_314159);
    assert.equal(sbOps.length, 14); // 12 base + 2 Y>120-gated HEP
    assert.equal(
      sbOps.some((o) => o.equation.includes('0.365')),
      false,
      '0.365 must be excluded per Squeeze Test BTC post-mortem',
    );

    // Y = 100 <= 120: only 12 Sandbox operators fire
    const shortSpan = runOphisProjection({
      dates: ['2025-01-01', '2025-04-11'], // Y = 100
      profile: OPERATION_PROFILES.SANDBOX_314159,
    });
    const totalShortHits = Object.values(shortSpan.zDates).reduce(
      (s, z) => s + z.opHits,
      0,
    );
    assert.equal(totalShortHits, 12);

    // Y = 121 > 120: all 14 Sandbox operators fire (unlocking X1+7.01*Y & X2+7.01*Y)
    const longSpan = runOphisProjection({
      dates: ['2025-01-01', '2025-05-02'], // Y = 121
      profile: OPERATION_PROFILES.SANDBOX_314159,
    });
    const totalLongHits = Object.values(longSpan.zDates).reduce(
      (s, z) => s + z.opHits,
      0,
    );
    assert.equal(totalLongHits, 14);

    // Graceful < 2 X-date crash immunity
    const zeroRes = runOphisProjection({ dates: [] });
    assert.equal(zeroRes.status, 'INSUFFICIENT_HISTORY');
    assert.equal(zeroRes.scoreForDate('2026-01-01'), 0);
    const oneRes = runGenuineOphisV12({ dates: ['2025-09-07'] });
    assert.equal(oneRes.status, 'INSUFFICIENT_HISTORY');
    assert.equal(oneRes.scoreForDate('2026-01-01'), 0);

    // Protocol Prime strict separation
    assert.throws(() =>
      runOphisProjection({
        dates: ['2025-01-01', '2025-02-01'],
        protocolPrime: PROTOCOL_PRIME.OBJECTIVE,
        operatorExecutionDate: '2026-07-20',
      }),
    );
    const subj = runOphisProjection({
      dates: ['2025-01-01', '2025-02-01'],
      protocolPrime: PROTOCOL_PRIME.SUBJECTIVE,
      operatorExecutionDate: '2026-07-20',
    });
    assert.equal(subj.xDateCount, 3);

    // F8 MSRF-required ghost filter + F5 2559d cap
    const filtered = runOphisProjection({
      dates: buildJuly20BenchmarkDates(),
      filters: { f1BeforeLastX: true, f5MaxDays: 2559, f8MsrfRequired: true },
    });
    assert.ok(filtered.processed.length > 0);
    for (const z of filtered.processed) {
      assert.ok(z.msrfHits >= 1, 'F8 must exclude zero-MSRF ghost dates');
    }

    // 6-Event Team .oph container round-trip
    const oph = buildTeamOphContainer('SEA', {
      allWins: ['2024-09-08', '2024-09-15', '2024-09-22'],
      allLosses: ['2024-09-30', '2024-10-06'],
      homeWins: ['2024-09-08', '2024-09-22'],
      homeLosses: ['2024-10-06'],
      awayWins: ['2024-09-15'],
      awayLosses: ['2024-09-30'],
    });
    const parsed = parseOphContainer(JSON.stringify(oph));
    assert.equal(parsed.isStandardSixEventTeam, true);
    assert.equal(parsed.eventNames.length, 6);
    assert.deepEqual(parsed.events['All Wins'].dates, [
      '2024-09-08',
      '2024-09-15',
      '2024-09-22',
    ]);

    // Backward solver from X1 and fixed Y
    const byX1 = solveBackwardFromAnchorX1('2026-07-20', '2026-06-29');
    assert.ok(byX1.solutions.length > 0);
    const byY = solveBackwardPairsForY('2026-07-20', 21);
    assert.ok(byY.length >= 14);
  });

  it('verifies Australia/Adelaide (UTC+9:30 / UTC+10:30) sunset shifts & Per-Venue Diurnal Day Pre-Normalization', () => {
    // Winter standard time (UTC+9:30 = +570 min) vs Summer DST (UTC+10:30 = +630 min)
    const winterAdl = computeAstronomicalSunset(
      '2025-06-21T06:00:00Z',
      -34.9285,
      138.6007,
    );
    const summerAdl = computeAstronomicalSunset(
      '2025-12-21T06:00:00Z',
      -34.9285,
      138.6007,
    );
    assert.equal(winterAdl.timezone, 'Australia/Adelaide');
    assert.equal(winterAdl.utcOffsetMinutes, 570); // UTC+9:30
    assert.equal(summerAdl.utcOffsetMinutes, 630); // UTC+10:30
    // Winter sunset ~17:12 ACST; Summer sunset ~20:32 ACDT
    assert.ok(winterAdl.sunsetLocalMinutesFromMidnight < 18 * 60);
    assert.ok(summerAdl.sunsetLocalMinutesFromMidnight > 20 * 60);

    // Pre-sunset kickoff stays on civil day; post-sunset kickoff shifts +1 diurnal day
    const adlAfternoon = normalizeVenueDiurnalDate({
      civilDate: '2025-06-21',
      localTime: '14:30',
      lat: -34.9285,
      lon: 138.6007,
      cutoffMode: DIURNAL_CUTOFF_MODES.TRUE_SUNSET,
    });
    const adlNight = normalizeVenueDiurnalDate({
      civilDate: '2025-06-21',
      localTime: '19:30',
      lat: -34.9285,
      lon: 138.6007,
      cutoffMode: DIURNAL_CUTOFF_MODES.TRUE_SUNSET,
    });
    assert.equal(adlAfternoon.shifted, false);
    assert.equal(adlAfternoon.diurnalDate, '2025-06-21');
    assert.equal(adlNight.shifted, true);
    assert.equal(adlNight.diurnalDate, '2025-06-22');

    // Multi-city NFL stadium pre-normalization (New York SNF 20:20 ET vs London 14:30 BST)
    const nyNight = normalizeVenueDiurnalDate({
      civilDate: '2023-11-12',
      localTime: '20:20',
      lat: 40.8135,
      lon: -74.0745,
      cutoffMode: DIURNAL_CUTOFF_MODES.TRUE_SUNSET,
    });
    const londonEarly = normalizeVenueDiurnalDate({
      civilDate: '2023-10-08',
      localTime: '14:30',
      lat: 51.6042,
      lon: -0.0662,
      cutoffMode: DIURNAL_CUTOFF_MODES.TRUE_SUNSET,
    });
    assert.equal(nyNight.timezone, 'America/New_York');
    assert.equal(nyNight.shifted, true);
    assert.equal(nyNight.diurnalDate, '2023-11-13');
    assert.equal(londonEarly.timezone, 'Europe/London');
    assert.equal(londonEarly.shifted, false);
    assert.equal(londonEarly.diurnalDate, '2023-10-08');
  });
});

describe('Stage 2.0 — Engine B: 631-MSRF 10D Hierarchy & GameSeer 285', () => {
  it('verifies 631-MSRF integrity, 8D/9D/10D Tier VII, 2.56x triangular enrichment (42/68), Kaprekar, and Vortex Holography loops', () => {
    const msrf = loadMsrf631Hierarchy();
    assert.equal(msrf.counts.msrfDocs, 565);
    assert.equal(msrf.counts.version3Plus, 390);
    assert.equal(msrf.counts.canonicalUnion, 628);
    assert.equal(msrf.counts.post2559Discoveries, 3);
    assert.equal(msrf.counts.totalUnique, 631);
    assert.equal(msrf.counts.fibonacciCount, 12);

    assert.deepEqual(msrf.tierVII.ceta8D, [930, 1080, 1134, 1440, 1800]);
    assert.deepEqual(msrf.tierVII.beta9D, [840, 1242, 1296, 1680, 2160]);
    assert.deepEqual(
      msrf.tierVII.alpha10D,
      [504, 1008, 1224, 1260, 1512, 2016, 2520],
    );

    assert.equal(msrf.enrichment.triangularMatched, 42);
    assert.equal(msrf.enrichment.triangularTotal, 68);
    assert.equal(msrf.enrichment.triangularRatio, 2.56);
    assert.equal(msrf.enrichment.kaprekarMatched.length, 4);
    assert.equal(msrf.enrichment.kaprekarRatio, 2.08);

    // Vortex Holography |n - reverse(n)| immortal loops
    assert.equal(vortexHolographyStep(2178), 6534);
    assert.equal(vortexHolographyStep(6534), 2178);
    assert.equal(vortexHolographyStep(21978), 65934);
    assert.equal(vortexHolographyStep(65934), 21978);

    const loop4 = traceVortexHolography(2178);
    assert.equal(loop4.isImmortalLoop, true);
    assert.equal(loop4.immortalLoopTag, 'IMMORTAL_LOOP_2178_6534');

    const loop5 = traceVortexHolography(21978);
    assert.equal(loop5.isImmortalLoop, true);
    assert.equal(loop5.immortalLoopTag, 'IMMORTAL_LOOP_21978_65934');
    assert.equal(
      msrf.lookup(21978).vortexImmortalLoop,
      'IMMORTAL_LOOP_21978_65934',
    );
  });

  it('verifies GameSeer 285 catalog integrity and all 5 Excel style Order-of-Magnitude tiers', () => {
    const gs = loadGameSeer285Catalog();
    assert.equal(gs.count, 285);
    assert.equal(gs.minNumber, 8);
    assert.equal(gs.maxNumber, 2556);
    assert.equal(gs.fibonacciNumbers.length, 12);
    assert.deepEqual(gs.tierCounts, {
      APEX_9_10: 7,
      MAJOR_7_8: 10,
      MID_5_6: 26,
      LOW_3_4: 102,
      BASE_2: 140,
    });

    const evalRes = evaluateGameSeerDirect('2026-07-20', [
      '2025-03-03', // 504d => APEX_9_10 (5.0)
      '2026-06-29', // 21d  => LOW_3_4 (2.0)
    ]);
    assert.equal(evalRes.hitCount, 2);
    assert.equal(evalRes.apexHits, 1);
    assert.equal(evalRes.weightedScore, 7.0);
  });
});

describe('Stage 2.0 — Engine C, D, E: 4-Leg, Holoflective/Diurnal, Isometric/Chronos & JDN', () => {
  it('verifies 4-Leg Cycle Score formula against Ophis_4Leg_Complete_Model.xlsx and 3-Engine consensus', () => {
    const wb = readXlsxFile(FOUR_LEG_XLSX);
    const isoRows = wb.sheets.IsoLinear_Patterns || [];
    let verifiedCount = 0;

    for (const row of isoRows) {
      if (row.rowNumber < 4) continue;
      const avg = Number.parseFloat(row.cells.H?.value);
      const since = Number.parseFloat(row.cells.I?.value);
      const expectedCycle = Number.parseFloat(row.cells.J?.value);
      if (
        !Number.isFinite(avg) ||
        !Number.isFinite(since) ||
        !Number.isFinite(expectedCycle)
      ) {
        continue;
      }
      const computed = computeLeg3CycleScore(since, avg);
      assert.ok(
        Math.abs(computed - expectedCycle) <= 0.02,
        `Row ${row.rowNumber}: expected ${expectedCycle}, got ${computed}`,
      );
      verifiedCount += 1;
    }
    assert.ok(verifiedCount >= 50, `Expected >= 50 verified Excel cycle rows, got ${verifiedCount}`);

    // Dual-track matrix Conviction = Signal / (Noise + 1)
    const mat = evaluateDualTrackMatrix({
      homeVPlus: 12,
      awayVMinus: 8,
      awayVPlus: 2,
      homeVMinus: 2,
    });
    assert.equal(mat.homeSignal, 20);
    assert.equal(mat.awaySignal, 4);
    assert.equal(mat.conviction, 4.0); // 20 / (4 + 1)
    assert.equal(mat.favoredSide, 'HOME');

    const triple = evaluateThreeEngineConsensus({
      ophisMatrix: mat,
      gameSeerHomeSignal: 10,
      gameSeerAwaySignal: 3,
      isoLinearHomeResonance: 4,
      isoLinearAwayResonance: 1,
    });
    assert.equal(triple.consensus, 'TRIPLE_AGREE');
    assert.equal(triple.pick, 'HOME');

    const conflict = evaluateThreeEngineConsensus({
      ophisMatrix: mat,
      gameSeerHomeSignal: 2,
      gameSeerAwaySignal: 9,
      isoLinearHomeResonance: 2,
      isoLinearAwayResonance: 2,
    });
    assert.equal(conflict.consensus, 'PASS');

    // IsoLinear & 7-Point Upset & 4-Leg end-to-end smoke
    const iso = evaluateIsoLinear('2025-11-16', [
      '2024-11-17',
      '2025-09-07',
      '2025-09-14',
      '2025-11-09',
    ]);
    assert.equal(iso.status, 'OK');
    assert.ok(iso.hitCount >= 1);

    const upset = evaluateSevenPointUpset({
      targetDate: '2025-11-16',
      underdogSpreadPoints: 7.5,
      underdogUpsetWinDates: ['2024-10-20', '2025-10-26'],
    });
    assert.equal(upset.eligible, true);
    assert.equal(upset.gameSeerHits, 1); // 21 days elapsed

    const fourLeg = evaluateFourLegModel({
      targetDate: '2025-11-16',
      homeWins: ['2024-11-17', '2025-09-07', '2025-09-14', '2025-11-09'],
      homeLosses: ['2025-10-05'],
      awayWins: ['2025-10-12'],
      awayLosses: ['2024-11-17', '2025-09-07', '2025-11-09'],
    });
    assert.ok(Number.isFinite(fourLeg.combined));
  });

  it('verifies 75 Holoflective pairs (11 Major*, 2178 loop, bridges) and 46 Diurnal Solar projections', () => {
    const holo = buildHoloflective75Catalog();
    assert.equal(holo.count, 75);
    assert.equal(holo.majorCount, 11);
    assert.equal(holo.bridgeCount, 3);
    assert.ok(holo.lookup(138)?.isArchaixBridge);
    assert.ok(holo.lookup(552)?.isArchaixBridge);
    assert.ok(holo.lookup(792)?.isArchaixBridge);
    assert.equal(holo.immortalLoop.a, 2178);
    assert.equal(holo.immortalLoop.vortexPartner, 6534);

    const diurnal = buildDiurnalSolarProjections(2559);
    assert.equal(diurnal.count, 46);
    assert.deepEqual(diurnal.countsByFamily, {
      SOLAR_N: 7,
      SOLAR_MUL_PHI: 4,
      SOLAR_DIV_PHI: 11,
      SOLAR_MUL_PI: 2,
      SOLAR_DIV_PI: 22,
    });
  });

  it('verifies proleptic Julian/Gregorian JDN continuity across 1582 & 1752, 8-Vector Isometric locks, Golden Angle geodetics, and Chronos protocols', () => {
    // 1582 Catholic reform: 1582-10-04 Julian -> next day is 1582-10-15 Gregorian (delta = 1 day!)
    const jdn1582Before = historicalDateToJdn(1582, 10, 4, 'REFORM_1582');
    const jdn1582After = historicalDateToJdn(1582, 10, 15, 'REFORM_1582');
    assert.equal(jdn1582After - jdn1582Before, 1);
    assert.throws(() => historicalDateToJdn(1582, 10, 10, 'REFORM_1582'));

    // 1752 British/American reform: 1752-09-02 Julian -> next day is 1752-09-14 Gregorian (delta = 1 day!)
    const jdn1752Before = historicalDateToJdn(1752, 9, 2, 'REFORM_1752');
    const jdn1752After = historicalDateToJdn(1752, 9, 14, 'REFORM_1752');
    assert.equal(jdn1752After - jdn1752Before, 1);
    assert.throws(() => historicalDateToJdn(1752, 9, 7, 'REFORM_1752'));

    // Round-trip proleptic Gregorian and Julian JDN
    assert.equal(gregorianToJdn(2000, 1, 1), 2451545);
    assert.deepEqual(jdnToGregorian(2451545), { year: 2000, month: 1, day: 1 });
    assert.deepEqual(jdnToJulian(julianToJdn(1582, 10, 4)), {
      year: 1582,
      month: 10,
      day: 4,
    });

    // 8-Vector Isometric Year Matrix: 2040 -> 1902 triple lock, 2034 -> 1962 double lock
    const m2040 = computeIsometricYearMatrix(2040);
    assert.equal(m2040.vectors['[1971]'], 1902);
    assert.equal(m2040.vectors['[2178]'], 1902);
    assert.equal(m2040.vectors['[138yr]'], 1902);
    assert.equal(m2040.locks[0].mirrorYear, 1902);
    assert.equal(m2040.locks[0].multiplicity, 3);

    const m2034 = computeIsometricYearMatrix(2034);
    assert.equal(m2034.vectors['[1998]'], 1962);
    assert.equal(m2034.vectors['[2106]'], 1962);
    assert.equal(m2034.locks[0].mirrorYear, 1962);
    assert.equal(m2034.locks[0].multiplicity, 2);

    const m2026 = computeIsometricYearMatrix(2026);
    assert.equal(m2026.vectors['[138yr]'], 1888);
    assert.equal(m2026.vectors['[1971]'], 1916);

    // Golden Angle Geodetic Resolver & Eclipse Corridor
    assert.ok(Math.abs(GEODETIC_CONSTANTS.CIRCLE_DIV_PHI_DEG - 222.49224) < 1e-4);
    assert.ok(Math.abs(GEODETIC_CONSTANTS.GOLDEN_ANGLE_DEG - 137.50776) < 1e-4);
    assert.equal(GEODETIC_CONSTANTS.INV_FINE_STRUCTURE_ALPHA, 137.035999);

    const corridor = evaluateGeodeticCorridor(
      { lat: -34.9, lon: 138.6 },
      { lat: 34.9, lon: -41.4 }, // exact antipode
      { corridorDeg: 15 },
    );
    assert.equal(corridor.inAntipodal, true);
    assert.ok(corridor.antipodalErrorDeg < 0.01);

    const goldenCorridor = evaluateGeodeticCorridor(
      { lat: 0, lon: 0 },
      { lat: 10, lon: 137.50776 },
      { corridorDeg: 15 },
    );
    assert.equal(goldenCorridor.inGoldenAngleLon, true);
    assert.ok(goldenCorridor.goldenAngleLonErrorDeg < 0.01);

    // Eclipse catalog query (2024-04-08 Great North American Solar Eclipse)
    const eclipse2024 = queryEclipseCorridor(Date.UTC(2024, 3, 8, 18, 0, 0), {
      toleranceDays: 2,
    });
    assert.equal(eclipse2024.inDirectEclipseWindow, true);
    assert.ok(eclipse2024.directSolar.length >= 1);

    const harmonics = evaluateUniversalCycleHarmonics(3141.59, {
      dayTolerance: 1.0,
    });
    assert.ok(
      harmonics.matches.some((m) => m.cycle === 'PI_HARMONIC_3141.59d'),
    );

    // NO_SIDE_REBOUND_VETO suppresses TOP calls during deep-drawdown bounce
    const reboundSeries = [
      100, 98, 95, 90, 84, 80, 82, 85, 88, // 12% below 100 peak, +10% rebound off 80 trough
    ];
    const vetoRes = evaluateNoSideReboundVeto(reboundSeries, 8);
    assert.equal(vetoRes.vetoed, true);

    const ledger = evaluateScriptoriumNecropolisLedger([
      {
        protocolId: 'p_pass',
        domain: 'TEST',
        n: 100,
        metricValue: 0.65,
        nullBaseline: 0.5,
        pValue: 0.001,
        fdrQValue: 0.01,
        killCriteria: 'q < 0.05',
      },
      {
        protocolId: 'p_kill',
        domain: 'TEST',
        n: 100,
        metricValue: 0.49,
        nullBaseline: 0.5,
        pValue: 0.6,
        fdrQValue: 0.8,
        killCriteria: 'q < 0.05',
      },
    ]);
    assert.equal(ledger.scriptorium.length, 1);
    assert.equal(ledger.necropolis.length, 1);
  });
});

describe('Stage 2.0 — Engine F: A-Seq CEP Exact Equivalence vs Brute-Force DFS', () => {
  it('matches brute-force DFS identically across PreCntr, SEM sliding windows, RR !Negation, HPC GROUP BY, and PreTree multi-query', () => {
    // Deterministic pseudo-random stream generator (Mulberry32)
    let seed = 0x51a9e20;
    const rand = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };

    const alphabet = ['A', 'B', 'C', 'N', 'M'];
    const events = [];
    let ts = 0;
    for (let i = 0; i < 42; i += 1) {
      ts += 1 + Math.floor(rand() * 4);
      events.push({
        type: alphabet[Math.floor(rand() * alphabet.length)],
        ts,
        key: i % 3 === 0 ? 'G1' : i % 3 === 1 ? 'G2' : 'G3',
      });
    }

    const patterns = [
      ['A', 'B', 'C'],
      ['A', '!N', 'B', 'C'],
      ['A', 'B', '!N', 'C'],
      ['A', '!N', 'B', '!M', 'C'],
      ['A', '!A', 'B'],
      ['A', '!B', 'B'],
      ['A', 'A', 'B'],
    ];

    // 1. Unbounded PreCntr + RR !Negation exact equivalence
    for (const pat of patterns) {
      const aSeq = new ASeqPreCntr(pat);
      const got = aSeq.ingestAll(events);
      const expected = bruteForceCountSequence(events, pat);
      assert.equal(
        got,
        expected,
        `Unbounded A-Seq mismatch for ${pat.join(',')}: got ${got}, expected ${expected}`,
      );
    }

    // 2. Windowed SEM + RR !Negation exact equivalence across multiple window widths
    for (const windowMs of [5, 12, 25]) {
      for (const pat of patterns) {
        const aSeq = new ASeqPreCntr(pat, { windowMs });
        const got = aSeq.ingestAll(events);
        const expected = bruteForceCountSequence(events, pat, { windowMs });
        assert.equal(
          got,
          expected,
          `SEM(W=${windowMs}) mismatch for ${pat.join(',')}: got ${got}, expected ${expected}`,
        );
      }
    }

    // 3. HPC GROUP BY exact equivalence
    const hpcPat = ['A', '!N', 'B', 'C'];
    const hpc = new ASeqHPC(hpcPat, {
      keyFn: (e) => e.key,
      windowMs: 30,
    });
    const byKey = hpc.ingestAll(events);
    for (const g of ['G1', 'G2', 'G3']) {
      const groupEvents = events.filter((e) => e.key === g);
      const expected = bruteForceCountSequence(groupEvents, hpcPat, {
        windowMs: 30,
      });
      assert.equal(byKey[g] ?? 0, expected, `HPC mismatch for group ${g}`);
    }

    // 4. PreTree shared-prefix multi-query exact equivalence
    const multiQueries = [
      { id: 'q1', pattern: ['A', 'B', 'C'] },
      { id: 'q2', pattern: ['A', 'B', 'M'] },
      { id: 'q3', pattern: ['A', '!N', 'B', 'C'] },
      { id: 'q4', pattern: ['A', 'B', '!M', 'C'] },
    ];
    const preTree = new ASeqPreTree(multiQueries);
    // Shared prefix A->B is shared between q1, q2, q4 => fewer nodes than naive 12!
    assert.ok(preTree.getSharedNodeCount() < 12);
    const ptRes = preTree.ingestAll(events);
    for (const q of multiQueries) {
      const expected = bruteForceCountSequence(events, q.pattern);
      assert.equal(
        ptRes[q.id],
        expected,
        `PreTree mismatch for ${q.id} (${q.pattern.join(',')})`,
      );
    }
  });
});
