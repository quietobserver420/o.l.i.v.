import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  ECLIPSE_DATE_MATCH_TOLERANCE_IN_DAYS,
  LUNAR_DATE_MATCH_TOLERANCE_IN_DAYS,
  MINIMUM_REQUIRED_BETA_MATCHES_IF_NO_OTHER_MATCHES,
  OPERATION_PROFILES,
  SCORING_SYSTEMS,
  TIER_VII_ALPHA_10D_NUMBERS,
  computeV12TotalScore,
  evaluateV12LunarAndEclipseWindow,
  getV12RuntimeConstants,
  runGenuineOphisV12,
  runOphisProjection,
} from './ophisEngine.mjs';
import { buildJuly20BenchmarkDates } from './zInversionSolver.mjs';
import {
  HYDROGEN_SOLAR_HARMONIC_DAYS,
  MSRF_SIX_FILTER_FAMILIES,
  classifyMsrfSixFilters,
  loadMsrf631Hierarchy,
  tagMsrfMatchWithSixFilters,
} from './msrf631Hierarchy.mjs';
import {
  VENUE_SPLIT_MODES,
  evaluateDualTrackMatrix,
  evaluateSixEventVenueSplit,
  evaluateThirdObjectiveFile,
  evaluateThreeEngineConsensus,
} from './isoLinearUpset4Leg.mjs';
import {
  GEODETIC_CONSTANTS,
  evaluateSphericalRingGeometry,
  extractMacroZigZagPivots,
  sphericalZoneAreaFraction,
  verifyChroniconMacroReset,
} from './isometricChronosGrid.mjs';
import {
  RollingEloTracker,
  computeBrierSkillScore,
  computeKellyPortfolio,
  decimalOddsFromAmerican,
  fitLogisticEnsemble,
  fitPlattCalibrator,
  predictLogisticProb,
  predictPlattProb,
  vigFreeThreeWayDecimalProbs,
} from './stackedEnsemble.mjs';

describe('Stage 2.1 — Upgrade A: Native v7/v8 Scoring, Beta Guard, Prior Sunset, Tier VII Apex & Ephemeris', () => {
  it('matches genuine v12 VM bit-exact for SCORING_SYSTEM__LTE_V7 (additive) vs SCORING_SYSTEM__GTE_V8 (multiplicative)', () => {
    const constants = getV12RuntimeConstants();
    assert.equal(constants.MINIMUM_REQUIRED_BETA_MATCHES_IF_NO_OTHER_MATCHES, 2);
    assert.equal(MINIMUM_REQUIRED_BETA_MATCHES_IF_NO_OTHER_MATCHES, 2);
    assert.equal(constants.LUNAR_DATE_MATCH_TOLERANCE_IN_DAYS, 1.0);
    assert.equal(LUNAR_DATE_MATCH_TOLERANCE_IN_DAYS, 1.0);
    assert.equal(constants.ECLIPSE_DATE_MATCH_TOLERANCE_IN_DAYS, 1.25);
    assert.equal(ECLIPSE_DATE_MATCH_TOLERANCE_IN_DAYS, 1.25);

    const dates = buildJuly20BenchmarkDates();
    const vmV7 = runGenuineOphisV12({
      dates,
      profile: OPERATION_PROFILES.V12_DEFAULT_16,
      scoringSystem: SCORING_SYSTEMS.LTE_V7,
    });
    const fastV7 = runOphisProjection({
      dates,
      profile: OPERATION_PROFILES.V12_DEFAULT_16,
      scoringSystem: SCORING_SYSTEMS.LTE_V7,
    });
    const vmV8 = runGenuineOphisV12({
      dates,
      profile: OPERATION_PROFILES.V12_DEFAULT_16,
      scoringSystem: SCORING_SYSTEMS.GTE_V8,
    });

    // July 20: opScore=33.0 + 1 Normal MSRF [21] (1pt) => v7 = 34.0 (additive), v8 = 33.0 * 1.5 = 49.5
    assert.equal(vmV7.zDates['2026-07-20'].score, 34.0);
    assert.equal(fastV7.zDates['2026-07-20'].score, 34.0);
    assert.equal(vmV8.zDates['2026-07-20'].score, 49.5);

    // July 16 halo: opScore=31.0 + 2 Normal MSRFs [12, 42] (2pt total) => v7 = 33.0, v8 = (31 + 1) * 1.5 = 48.0
    assert.equal(vmV7.zDates['2026-07-16'].score, 33.0);
    assert.equal(fastV7.zDates['2026-07-16'].score, 33.0);
    assert.equal(vmV8.zDates['2026-07-16'].score, 48.0);

    // Direct mixed-tier additive vs multiplicative verification
    const mixedMatches = [
      { msrfNumber: 126, points: 2, category: 'Important', multiplier: 2.0 },
      { msrfNumber: 21, points: 1, category: 'Normal', multiplier: 1.5 },
    ];
    const v7Score = computeV12TotalScore(10, mixedMatches, {
      scoringSystem: SCORING_SYSTEMS.LTE_V7,
    });
    const v8Score = computeV12TotalScore(10, mixedMatches, {
      scoringSystem: SCORING_SYSTEMS.GTE_V8,
    });
    assert.equal(v7Score.multiplier, 1.0);
    assert.equal(v7Score.msrfSubscore, 3);
    assert.equal(v7Score.totalScore, 13.0);
    assert.equal(v8Score.multiplier, 2.0);
    assert.equal(v8Score.msrfSubscore, 1);
    assert.equal(v8Score.totalScore, 22.0);
  });

  it('enforces MINIMUM_REQUIRED_BETA_MATCHES=2, FEATURE_FLAG__SUNSET__ADD_Z_VALUE_TO_X_DATE_PRIOR_SUNSET, Tier VII Apex Override & native Lunar/Eclipse tolerances', () => {
    // 2 dates separated by Y=100 produce single-Beta-only Z-dates (e.g. X2 + Y/5.08 = 19.68d)
    const raw = runOphisProjection({
      dates: ['2025-01-01', '2025-04-11'],
      profile: OPERATION_PROFILES.V12_DEFAULT_16,
      enforceMinBetaMatches: false,
    });
    const guarded = runOphisProjection({
      dates: ['2025-01-01', '2025-04-11'],
      profile: OPERATION_PROFILES.V12_DEFAULT_16,
      enforceMinBetaMatches: true,
    });
    assert.ok(
      guarded.processed.length < raw.processed.length,
      'MINIMUM_REQUIRED_BETA_MATCHES=2 must suppress isolated single-Beta Z-dates',
    );
    for (const z of guarded.processed) {
      assert.ok(
        z.alphaHits > 0 || z.msrfHits > 0 || z.betaHits >= 2,
        `Kept Z-date ${z.date} must satisfy Alpha>0 || MSRF>0 || Beta>=2`,
      );
    }

    // Prior-sunset Z-addition flag runs cleanly inside genuine VM and restores flag afterward
    const priorSunsetRun = runGenuineOphisV12({
      dates: ['2025-06-01', '2025-06-22'],
      times: ['14:00', '14:00'],
      scope: 'HH_MM',
      lat: -34.9285,
      lon: 138.6007,
      addZValueToPriorSunset: true,
    });
    assert.equal(priorSunsetRun.status, 'OK');
    assert.equal(priorSunsetRun.addZValueToPriorSunset, true);
    assert.equal(
      getV12RuntimeConstants()
        .FEATURE_FLAG__SUNSET__ADD_Z_VALUE_TO_X_DATE_PRIOR_SUNSET,
      false,
      'VM feature flag must be restored cleanly after run',
    );

    // Tier VII Apex Override: 10D VII-Alpha [504,1008,1224,1260,1512,2016,2520] overrides lower-tier score
    assert.deepEqual(
      TIER_VII_ALPHA_10D_NUMBERS,
      [504, 1008, 1224, 1260, 1512, 2016, 2520],
    );
    const matOverride = evaluateDualTrackMatrix({
      homeVPlus: 4.0,
      awayVPlus: 9.0,
      homeHasTierVIIApex: true,
      awayHasTierVIIApex: false,
      tierVIIApexOverride: true,
    });
    assert.equal(matOverride.favoredSide, 'HOME');
    assert.equal(matOverride.tierVIIApexOverrideApplied, true);

    // Native Lunar ±1.0d (8 phases) & Eclipse ±1.25d (2024-04-08 Great Total Solar Eclipse)
    const apr8 = evaluateV12LunarAndEclipseWindow('2024-04-08T18:18:00Z');
    assert.equal(apr8.inSyzygyWindow, true);
    assert.equal(apr8.nearestPhase.name, 'New Moon');
    assert.equal(apr8.inEclipseWindow, true);
    assert.ok(apr8.eclipses.fullSolar.length >= 1);
    assert.equal(apr8.tolerances.lunarToleranceDays, 1.0);
    assert.equal(apr8.tolerances.eclipseToleranceDays, 1.25);

    // 2 days after eclipse should fall outside ±1.25d native eclipse tolerance
    const apr10 = evaluateV12LunarAndEclipseWindow('2024-04-10T18:18:00Z');
    assert.equal(apr10.inEclipseWindow, false);
  });
});

describe('Stage 2.1 — Upgrade B: Complete 6-Filter MSRF Dimensional Attribution', () => {
  it('tags all 6 canonical filter families and reproduces exact 5.64D / 5.00D / 4.69D dimensional means', () => {
    const msrf = loadMsrf631Hierarchy();
    const s = msrf.sixFilterSummary;

    assert.equal(s[MSRF_SIX_FILTER_FAMILIES.GEODETIC_MEGALITHIC].meanDimensions, 5.64);
    assert.equal(s[MSRF_SIX_FILTER_FAMILIES.HYDROGEN_SPACING_ANGLE].coreMeanDimensions, 5.0);
    assert.equal(s[MSRF_SIX_FILTER_FAMILIES.FIBONACCI_SEXAGESIMAL].meanDimensions, 4.69);
    assert.ok(Math.abs(HYDROGEN_SOLAR_HARMONIC_DAYS - 106.53125) < 1e-9);

    // Verify each of the 6 filter families on canonical representatives
    const tag360 = tagMsrfMatchWithSixFilters(360);
    assert.ok(tag360.families.includes(MSRF_SIX_FILTER_FAMILIES.ANNULAR_CHRONOMETRIC));
    assert.ok(tag360.families.includes(MSRF_SIX_FILTER_FAMILIES.GEODETIC_MEGALITHIC));
    assert.ok(tag360.families.includes(MSRF_SIX_FILTER_FAMILIES.FIBONACCI_SEXAGESIMAL));
    assert.ok(tag360.families.includes(MSRF_SIX_FILTER_FAMILIES.INTRA_DECIMAL_OCTAVE));
    assert.equal(tag360.octavePartner, 36);

    const tag108 = tagMsrfMatchWithSixFilters(108);
    assert.ok(tag108.families.includes(MSRF_SIX_FILTER_FAMILIES.GEODETIC_MEGALITHIC));
    assert.ok(tag108.families.includes(MSRF_SIX_FILTER_FAMILIES.INTRA_DECIMAL_OCTAVE));

    const tag105 = tagMsrfMatchWithSixFilters(105);
    assert.ok(tag105.families.includes(MSRF_SIX_FILTER_FAMILIES.HYDROGEN_SPACING_ANGLE));
    assert.equal(tag105.flags.isHydrogen105k, true);

    const tagSolarH2o = classifyMsrfSixFilters(107); // round(106.53125)
    assert.equal(tagSolarH2o.flags.isHydrogenSolar106_53125, true);

    const tag89 = tagMsrfMatchWithSixFilters(89);
    assert.ok(tag89.families.includes(MSRF_SIX_FILTER_FAMILIES.FIBONACCI_SEXAGESIMAL));

    const tag2178 = tagMsrfMatchWithSixFilters(2178);
    assert.ok(tag2178.families.includes(MSRF_SIX_FILTER_FAMILIES.VORTEX_HOLOGRAPHY));
    assert.equal(tag2178.flags.isVortexImmortalAncestor, true);

    const tagVortexFrac = tagMsrfMatchWithSixFilters(65.3);
    assert.ok(tagVortexFrac.families.includes(MSRF_SIX_FILTER_FAMILIES.VORTEX_HOLOGRAPHY));
    assert.equal(tagVortexFrac.flags.isVortexFractional, true);
  });
});

describe('Stage 2.1 — Upgrades C, D, E: Venue-Split, 3rd Objective File, Spherical Rings, ZigZag & Chronicon', () => {
  it('isolates 6-event Home/Away venue splits vs Pooled vs 50/50 Blended and tags CORE+CONFIRM (ECHO=Draw)', () => {
    const resSplit = evaluateSixEventVenueSplit({
      targetDate: '2025-11-16',
      homeBuckets: {
        allWins: ['2025-09-07', '2025-09-21', '2025-10-05', '2025-10-26'],
        allLosses: ['2025-09-14', '2025-10-12'],
        homeWins: ['2025-09-07', '2025-10-05', '2025-10-26'], // 21d -> 2025-11-16!
        homeLosses: ['2025-09-14'],
      },
      awayBuckets: {
        allWins: ['2025-09-14', '2025-10-12'],
        allLosses: ['2025-09-07', '2025-10-05', '2025-10-26'],
        awayWins: ['2025-09-14'],
        awayLosses: ['2025-09-07', '2025-10-05', '2025-10-26'],
      },
      mode: VENUE_SPLIT_MODES.BLENDED_50_50,
    });
    assert.equal(resSplit.usedVenueBlend, true);
    assert.ok(resSplit.pooled !== null);
    assert.ok(resSplit.venueSplit !== null);

    // CORE + CONFIRM when ECHO = Draw (NEUTRAL)
    const cons = evaluateThreeEngineConsensus({
      ophisMatrix: { favoredSide: 'HOME', homeSignal: 8, awaySignal: 2 },
      gameSeerHomeSignal: 5,
      gameSeerAwaySignal: 5,
      isoLinearHomeResonance: 4,
      isoLinearAwayResonance: 1,
    });
    assert.equal(cons.alignmentTier, 'CORE_CONFIRM_ECHO_DRAW');
    assert.equal(cons.coreConfirmEchoDraw, true);
    assert.equal(cons.pick, 'HOME');
  });

  it('enforces strict zero-lookahead rolling 12-event cap in 3rd Objective Market File', () => {
    // 20 dates: 15 strictly prior + 1 on targetDate + 4 strictly future
    const leagueDates = [
      '2024-09-08', '2024-09-15', '2024-09-22', '2024-09-29', '2024-10-06',
      '2024-10-13', '2024-10-20', '2024-10-27', '2024-11-03', '2024-11-10',
      '2024-11-17', '2024-11-24', '2024-12-01', '2024-12-08', '2024-12-15',
      '2024-12-22', // targetDate itself (must be excluded!)
      '2024-12-29', '2025-01-05', '2025-01-12', '2025-01-19', // future (must be excluded!)
    ];
    const thirdFile = evaluateThirdObjectiveFile({
      targetDate: '2024-12-22',
      leagueEventDates: leagueDates,
      windowSize: 12,
    });
    assert.equal(thirdFile.status, 'OK');
    assert.equal(thirdFile.windowCount, 12);
    // Strict causality: every date in rolling window must be strictly < 2024-12-22
    const targetDay = Math.floor(Date.UTC(2024, 11, 22) / 86_400_000);
    for (const d of thirdFile.windowDays) {
      assert.ok(d < targetDay, '3rd Objective File must NEVER leak target or future dates');
    }
    // Latest prior date in window must be 2024-12-15
    assert.equal(
      thirdFile.windowDays[thirdFile.windowDays.length - 1],
      Math.floor(Date.UTC(2024, 11, 15) / 86_400_000),
    );
  });

  it('verifies spherical zone area normalization (cos(σ1)-cos(σ2))/2 across 104.45°, 137.50776°, and 180° rings', () => {
    // Entire sphere [0°, 180°] integrates to exactly 1.0; hemisphere [0°, 90°] = 0.5
    assert.ok(Math.abs(sphericalZoneAreaFraction(0, 180) - 1.0) < 1e-12);
    assert.ok(Math.abs(sphericalZoneAreaFraction(0, 90) - 0.5) < 1e-12);

    // Exact area fraction at 104.45° ± 2.5° vs 137.50776° ± 2.5° vs 180° cap [177.5°, 180°]
    const h2oArea = sphericalZoneAreaFraction(101.95, 106.95);
    const goldenArea = sphericalZoneAreaFraction(135.00776, 140.00776);
    const antipodeArea = sphericalZoneAreaFraction(177.5, 180);
    assert.ok(h2oArea > goldenArea, 'Equatorial 104.45° ring covers more spherical area than 137.5° ring');
    assert.ok(goldenArea > antipodeArea, '137.5° ring covers far more area than 2.5° antipodal cap');

    const ptH2o = evaluateSphericalRingGeometry(
      { lat: 0, lon: 0 },
      { lat: 0, lon: GEODETIC_CONSTANTS.H2O_CORE_SHADOW_DEG },
      { halfWidthDeg: 2.5 },
    );
    assert.equal(ptH2o.inH2oCoreShadowRing, true);
    assert.equal(ptH2o.inGoldenAngleRing, false);

    const ptGolden = evaluateSphericalRingGeometry(
      { lat: 0, lon: 0 },
      { lat: 0, lon: GEODETIC_CONSTANTS.GOLDEN_ANGLE_DEG },
      { halfWidthDeg: 2.5 },
    );
    assert.equal(ptGolden.inGoldenAngleRing, true);

    const ptAnti = evaluateSphericalRingGeometry(
      { lat: -35, lon: 138.6 },
      { lat: 35, lon: -41.4 },
      { halfWidthDeg: 2.5 },
    );
    assert.equal(ptAnti.inAntipodeRing, true);
  });

  it('verifies zero-lookahead Macro Structural ZigZag extractor and Chronicon -5238 + 7344 = 2106 invariants', () => {
    const syntheticBars = [
      { date: '2020-01-01', dayNum: 18262, close: 100 },
      { date: '2020-01-02', dayNum: 18263, close: 112 }, // +12% -> confirms BOTTOM at 100
      { date: '2020-01-03', dayNum: 18264, close: 125 }, // peak
      { date: '2020-01-04', dayNum: 18265, close: 110 }, // -12% from 125 -> confirms TOP at 125
      { date: '2020-01-05', dayNum: 18266, close: 95 }, // trough
      { date: '2020-01-06', dayNum: 18267, close: 108 }, // +13.7% -> confirms BOTTOM at 95
    ];
    const pivots = extractMacroZigZagPivots(syntheticBars, { pctThreshold: 0.1 });
    assert.equal(pivots.length, 3);
    assert.equal(pivots[0].type, 'BOTTOM');
    assert.equal(pivots[0].price, 100);
    assert.equal(pivots[1].type, 'TOP');
    assert.equal(pivots[1].price, 125);
    assert.equal(pivots[2].type, 'BOTTOM');
    assert.equal(pivots[2].price, 95);
    for (const p of pivots) {
      assert.ok(
        p.confirmedAtDay > p.dayNum,
        'Zero-lookahead: every ZigZag pivot must confirm strictly AFTER the extreme bar',
      );
    }

    const chron = verifyChroniconMacroReset();
    assert.equal(chron.allInvariantsPass, true);
    assert.equal(chron.startAstroYear, -5238);
    assert.equal(chron.endAstroYear, 2106);
    assert.equal(chron.triadTotalYears, 7344);
    assert.equal(chron.triadStepYears, 2448);
    assert.deepEqual(
      chron.horizonCascade.map((h) => h.stepYears),
      [6, 6, 18, 36],
    );
    assert.equal(chron.isometric2040.locks[0].mirrorYear, 1902);
    assert.equal(chron.isometric2040.locks[0].multiplicity, 3);
  });
});

describe('Stage 2.1 — Upgrade F: Online Elo, Stacked Logistic Ensemble, Platt Calibration & 0.25x Kelly', () => {
  it('trains Platt & L2 Logistic models cleanly, improves Brier Skill Score, and caps 0.25x Kelly at 3u', () => {
    const elo = new RollingEloTracker({ kFactor: 20, homeAdvantage: 50 });
    const pBefore = elo.predictHomeWinProb('KC', 'LV');
    assert.ok(pBefore > 0.55 && pBefore < 0.62);
    elo.update('KC', 'LV', 31, 10);
    assert.ok(elo.getRating('KC') > 1500);
    assert.ok(elo.getRating('LV') < 1500);

    // Deterministic synthetic calibration dataset
    const scores = [];
    const labels = [];
    const X = [];
    for (let i = 0; i < 200; i += 1) {
      const s = ((i % 20) - 10) * 0.4;
      const y = s > 0 ? (i % 5 === 0 ? 0 : 1) : i % 5 === 0 ? 1 : 0;
      scores.push(s);
      labels.push(y);
      X.push([s, s * 0.5]);
    }

    const platt = fitPlattCalibrator(scores, labels);
    const pLow = predictPlattProb(platt, -3.5);
    const pHigh = predictPlattProb(platt, 3.5);
    assert.ok(pHigh > pLow + 0.4, 'Platt calibrator must be strictly monotonic in signal');

    const ens = fitLogisticEnsemble(X, labels);
    assert.equal(ens.converged, true);
    const preds = X.map((row) => predictLogisticProb(ens, row));
    const base = labels.map(() => 0.5);
    const bss = computeBrierSkillScore(preds, base, labels);
    assert.ok(bss.brierSkillScore > 0.2, `Expected strong positive BSS, got ${bss.brierSkillScore}`);

    // Vig-free 3-way probabilities sum to 1.0
    const vf3 = vigFreeThreeWayDecimalProbs(2.1, 3.4, 3.6);
    assert.ok(Math.abs(vf3.pHome + vf3.pDraw + vf3.pAway - 1.0) < 1e-12);
    assert.ok(Math.abs(decimalOddsFromAmerican(-110) - 1.90909) < 1e-4);

    // 0.25x Fractional Kelly capped at 3u + +EV > +3% gate
    const portfolio = computeKellyPortfolio(
      [
        { calibratedProb: 0.75, decimalOdds: 2.0, won: true, atsOutcome: 'WIN' }, // EV=+50%, fullKelly=50%, 0.25x=12.5u -> capped at 3.0u!
        { calibratedProb: 0.51, decimalOdds: 2.0, won: false, atsOutcome: 'LOSS' }, // EV=+2% < 3% -> skipped by minEv=0.03!
      ],
      { kellyFraction: 0.25, maxUnits: 3.0, minEv: 0.03 },
    );
    assert.equal(portfolio.kellyCount, 1);
    assert.equal(portfolio.kellyTotalUnitsStaked, 3.0);
    assert.equal(portfolio.kellyProfitUnits, 3.0);
    assert.equal(portfolio.kellyRoiPct, 100);
  });
});
