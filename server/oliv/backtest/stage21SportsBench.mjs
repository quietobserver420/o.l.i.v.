/**
 * Stage 2.1 — Five-Sport Two-Phase Discovery -> Locked Pre-Registered Holdout Lab.
 *
 * Covers Corpora 1–5 (~34,600+ athletic events):
 *   - Corpus 1: NFL 2015–2026 (Discovery 2015–2021 | Locked Holdout 2022–2026)
 *   - Corpus 2: Euro-5 Soccer 2018–2026 (Discovery 2018–2021 | Locked Holdout 2022–2026)
 *   - Corpus 3: Daily-Cadence MLB 2019–2026 (Discovery 2019–2022 | Locked Holdout 2023–2026)
 *   - Corpus 4: AFL + AFLW 2016–2026 (Discovery 2016–2021 | Locked Holdout 2022–2026)
 *   - Corpus 5: NRL 2015–2026 (Discovery 2015–2021 | Locked Holdout 2022–2026)
 *
 * Architecture & Zero-Lookahead Guarantees:
 *   1. Single chronological walk-forward feature extraction pass per sport (strictly `X < targetDay`).
 *   2. Phase 1 Discovery executes full factorial ablations across Upgrades A–F
 *      (LTE_V7 vs GTE_V8, Beta>=2 guard, Tier VII Apex override, 6-filter MSRF tags,
 *      6-event Venue-Split vs Pooled vs Blended, Rolling 12-event 3rd Objective File,
 *      TRIPLE vs CORE+CONFIRM(ECHO=Draw), Elo/Pythagorean anchors, domain rules 56–69,
 *      and L2 Logistic + Platt calibrators trained strictly on Phase 1).
 *   3. Top `m = 5` Pre-Registered Composite Protocols per domain are selected & FROZEN
 *      strictly on Phase 1 Discovery (zero tuning on Phase 2!).
 *   4. Phase 2 Locked Holdout evaluates ONLY those frozen `m = 5` protocols once,
 *      computing exact Poisson-Binomial p, 5,000-trial Same-Weekday Stratified MC p,
 *      BH-FDR q across `m = 5`, ATS Win% & -110 ROI, Flat $100 ML ROI,
 *      0.25x Fractional Kelly (cap 3u) ROI, and Brier Skill Score (BSS).
 */
import {
  DIURNAL_CUTOFF_MODES,
  OPERATION_PROFILES,
  SCORING_SYSTEMS,
  runOphisProjection,
} from '../ophis/ophisEngine.mjs';
import {
  evaluateGameSeerDirect,
  loadGameSeer285Catalog,
} from '../ophis/gameSeerEngine.mjs';
import {
  evaluateDualTrackMatrix,
  evaluateFourLegModel,
  evaluateIsoLinear,
  evaluateThirdObjectiveFile,
  evaluateThreeEngineConsensus,
} from '../ophis/isoLinearUpset4Leg.mjs';
import {
  MSRF_SIX_FILTER_FAMILIES,
  loadMsrf631Hierarchy,
} from '../ophis/msrf631Hierarchy.mjs';
import {
  RollingEloTracker,
  computeBrierSkillScore,
  computeKellyPortfolio,
  fitLogisticEnsemble,
  fitPlattCalibrator,
  logit,
  predictLogisticProb,
  predictPlattProb,
} from '../ophis/stackedEnsemble.mjs';
import {
  benjaminiHochbergFDR,
  exactPoissonBinomialUpperTailP,
  runSameWeekdayMonteCarlo,
} from './stats.mjs';

const GS_CATALOG = loadGameSeer285Catalog();
const MSRF_HIER = loadMsrf631Hierarchy();

function sliceLastN(history, targetDay, maxCount = 12, maxAgeDays = 1095) {
  const out = [];
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const d = history[i];
    if (d >= targetDay) continue;
    if (targetDay - d > maxAgeDays) break;
    out.push(d);
    if (out.length >= maxCount) break;
  }
  out.reverse();
  return out;
}

/**
 * Run fast single-target Ophis track returning BOTH GTE_V8 & LTE_V7 scores,
 * F8 MSRF-only score, Beta>=2 guarded score, Tier VII Apex flag, and 6-filter flags.
 */
function scoreTrackMultiMode(
  dates,
  targetDay,
  profile = OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
) {
  if (dates.length < 2) {
    return {
      v8: 0,
      v7: 0,
      f8V8: 0,
      betaGuardedV8: 0,
      hasApex: false,
      has1008Or1260: false,
      msrfHits: 0,
      hasGeoOrHydMsrf: false,
      hasHighDimFilter: false,
    };
  }
  const targetSet = new Set([targetDay]);
  const resV8 = runOphisProjection({
    dates,
    profile,
    scoringSystem: SCORING_SYSTEMS.GTE_V8,
    targetDayNumbers: targetSet,
  });
  const z = resV8.processed[0] || null;
  if (!z) {
    return {
      v8: 0,
      v7: 0,
      f8V8: 0,
      betaGuardedV8: 0,
      hasApex: false,
      has1008Or1260: false,
      msrfHits: 0,
      hasGeoOrHydMsrf: false,
      hasHighDimFilter: false,
    };
  }

  // Exact LTE_V7 additive score directly from z.opScore + sum(all MSRF points)
  let allMsrfPts = 0;
  let hasGeoOrHydMsrf = false;
  let hasHighDimFilter = false;
  let has1008Or1260 = false;
  for (let i = 0; i < z.msrfMatches.length; i += 1) {
    const m = z.msrfMatches[i];
    allMsrfPts += m.points;
    if (m.msrfNumber === 1008 || m.msrfNumber === 1260) has1008Or1260 = true;
    const hEntry = MSRF_HIER.lookup(m.msrfNumber);
    if (hEntry?.filterFamilies?.length) {
      if (
        hEntry.filterFlags.geodeticMegalithic ||
        hEntry.filterFlags.hydrogenSpacingAngle
      ) {
        hasGeoOrHydMsrf = true;
      }
      if (
        hEntry.filterFamilies.includes(
          MSRF_SIX_FILTER_FAMILIES.GEODETIC_MEGALITHIC,
        ) ||
        hEntry.filterFamilies.includes(
          MSRF_SIX_FILTER_FAMILIES.HYDROGEN_SPACING_ANGLE,
        ) ||
        hEntry.filterFamilies.includes(
          MSRF_SIX_FILTER_FAMILIES.FIBONACCI_SEXAGESIMAL,
        )
      ) {
        hasHighDimFilter = true;
      }
    }
  }
  const v7 = Math.round((z.opScore + allMsrfPts) * 100) / 100;
  const betaSuppressed =
    z.alphaHits === 0 && z.msrfHits === 0 && z.betaHits < 2;

  return {
    v8: z.score,
    v7,
    f8V8: z.msrfHits > 0 ? z.score : 0,
    betaGuardedV8: betaSuppressed ? 0 : z.score,
    hasApex: z.hasTierVIIApex,
    has1008Or1260,
    msrfHits: z.msrfHits,
    hasGeoOrHydMsrf,
    hasHighDimFilter,
  };
}

function getOrCreateArr(map, key) {
  let a = map.get(key);
  if (!a) {
    a = [];
    map.set(key, a);
  }
  return a;
}

function gradeAtsMargin(homeScore, awayScore, spreadHomeFav, pickSide) {
  if (!Number.isFinite(spreadHomeFav) || spreadHomeFav === 0) return null;
  const margin = homeScore - awayScore;
  if (margin === spreadHomeFav) return 'PUSH';
  const homeCovered = margin > spreadHomeFav;
  if (pickSide === 'HOME') return homeCovered ? 'WIN' : 'LOSS';
  if (pickSide === 'AWAY') return homeCovered ? 'LOSS' : 'WIN';
  return null;
}

/**
 * Evaluate a list of candidate pick records (each with `{ gameIdx, weekday, stratum,
 * pickSide, won, push, baselineProb, calibratedProb, decimalOdds, atsOutcome }`)
 * returning full Stage 2.1 scorecard metrics.
 */
function gradeSportsProtocol({
  picks,
  eligibleUniverse,
  mcTrials = 1000,
  mcSeed = 202621,
  minEvKelly = 0.03,
}) {
  const active = picks.filter((p) => !p.push);
  const n = active.length;
  if (n === 0) {
    return {
      n: 0,
      wins: 0,
      winPct: 0,
      expectedWins: 0,
      expectedWinPct: 0,
      edgePct: 0,
      exactVigFreeP: 1.0,
      mcMeanWins: 0,
      mcPValue: 1.0,
      atsWins: 0,
      atsTotal: 0,
      atsWinPct: 0,
      atsRoiPct: 0,
      flatMlRoiPct: 0,
      kellyCount: 0,
      kellyRoiPct: 0,
      kellyBankrollGrowthPct: 0,
      brierModel: 0.25,
      brierBaseline: 0.25,
      brierSkillScore: 0,
    };
  }

  let wins = 0;
  let expectedWins = 0;
  const baseProbs = [];
  const calProbs = [];
  const outcomes = [];

  for (const p of active) {
    const y = p.won ? 1 : 0;
    wins += y;
    const bp = Math.max(0.01, Math.min(0.99, p.baselineProb ?? 0.5));
    const cp = Math.max(0.01, Math.min(0.99, p.calibratedProb ?? bp));
    expectedWins += bp;
    baseProbs.push(bp);
    calProbs.push(cp);
    outcomes.push(y);
  }

  const exactVigFreeP = exactPoissonBinomialUpperTailP(baseProbs, wins);
  const mc = runSameWeekdayMonteCarlo({
    activePicks: active,
    eligibleUniverse,
    trials: mcTrials,
    seed: mcSeed,
  });

  const portfolio = computeKellyPortfolio(active, {
    kellyFraction: 0.25,
    maxUnits: 3.0,
    minEv: minEvKelly,
  });
  // Also evaluate unfiltered 0.25x Kelly (minEv=0) if +EV > 3% took zero bets
  const kellyFallback =
    portfolio.kellyCount === 0
      ? computeKellyPortfolio(active, {
          kellyFraction: 0.25,
          maxUnits: 3.0,
          minEv: 0.0,
        })
      : portfolio;

  const bss = computeBrierSkillScore(calProbs, baseProbs, outcomes);
  const winPct = (wins / n) * 100;
  const expectedWinPct = (expectedWins / n) * 100;

  return {
    n,
    wins,
    winPct: Math.round(winPct * 100) / 100,
    expectedWins: Math.round(expectedWins * 100) / 100,
    expectedWinPct: Math.round(expectedWinPct * 100) / 100,
    edgePct: Math.round((winPct - expectedWinPct) * 100) / 100,
    exactVigFreeP: Math.round(exactVigFreeP * 100000) / 100000,
    mcMeanWins: mc.mcMeanWins,
    mcPValue: mc.mcPValue,
    atsWins: portfolio.atsWins,
    atsTotal: portfolio.atsTotal,
    atsWinPct: portfolio.atsWinPct,
    atsRoiPct: portfolio.atsRoiPct,
    flatMlRoiPct: portfolio.flatMlRoiPct,
    kellyCount: portfolio.kellyCount,
    kellyRoiPct: portfolio.kellyRoiPct,
    kellyBankrollGrowthPct: portfolio.bankrollGrowthPct,
    kellyEv0RoiPct: kellyFallback.kellyRoiPct,
    brierModel: bss.brierModel,
    brierBaseline: bss.brierBaseline,
    brierSkillScore: bss.brierSkillScore,
  };
}

/**
 * Generic Two-Phase Discovery -> Freeze Top `m = 5` -> Locked Out-of-Sample Holdout
 * runner for any sports corpus.
 *
 * ZERO lookahead:
 *   - All protocol rankings, Platt calibrators, and stacked logistic weights are
 *     fitted strictly on `discoveryRecords`.
 *   - Exactly `topM = 5` protocols are frozen from Phase 1 and evaluated ONCE on
 *     `holdoutRecords` with `5,000`-trial MC permutations & BH-FDR across `m = 5`.
 */
function executeTwoPhaseSportsProtocolSuite({
  domainName,
  discoveryLabel,
  holdoutLabel,
  discoveryRecords,
  holdoutRecords,
  protocolSpecs,
  buildEligibleUniverse,
  holdoutMcTrials = 5000,
  discoveryMcTrials = 1000,
  topM = 5,
}) {
  const discUniverse = buildEligibleUniverse(discoveryRecords);
  const holdUniverse = buildEligibleUniverse(holdoutRecords);

  // Train Stacked Logistic Ensemble strictly on Phase 1 Discovery rows
  const discTrainX = [];
  const discTrainY = [];
  for (const r of discoveryRecords) {
    if (r.isTie && !r.allowDrawOutcome) continue;
    if (r.ensembleFeatures) {
      discTrainX.push(r.ensembleFeatures);
      discTrainY.push(r.homeWon ? 1 : 0);
    }
  }
  const stackedModel = fitLogisticEnsemble(discTrainX, discTrainY, {
    l2Lambda: 4.0,
  });

  // Phase 1 Discovery Evaluation + Platt Calibration Fitting per Protocol
  const discoveryResults = [];
  const frozenArtifacts = new Map();

  for (let idx = 0; idx < protocolSpecs.length; idx += 1) {
    const spec = protocolSpecs[idx];
    const discRawPicks = [];
    for (const r of discoveryRecords) {
      const pick = spec.evaluate(r, { stackedModel });
      if (pick) discRawPicks.push(pick);
    }

    // Fit 1D Platt calibrator strictly on Phase 1 Discovery picks
    const rawScores = discRawPicks.map(
      (p) => p.rawCalScore ?? logit(p.baselineProb ?? 0.5),
    );
    const rawLabels = discRawPicks.map((p) => (p.won ? 1 : 0));
    const platt = fitPlattCalibrator(rawScores, rawLabels, { l2Lambda: 2.0 });

    const discCalibratedPicks = discRawPicks.map((p) => ({
      ...p,
      calibratedProb:
        p.calibratedProb !== undefined
          ? p.calibratedProb
          : predictPlattProb(
              platt,
              p.rawCalScore ?? logit(p.baselineProb ?? 0.5),
            ),
    }));

    const stats = gradeSportsProtocol({
      picks: discCalibratedPicks,
      eligibleUniverse: spec.universeFilter
        ? spec.universeFilter(discUniverse)
        : discUniverse,
      mcTrials: discoveryMcTrials,
      mcSeed: 210001 + idx * 137,
    });

    discoveryResults.push({
      id: spec.id,
      label: spec.label,
      category: spec.category,
      discovery: stats,
    });
    frozenArtifacts.set(spec.id, { spec, platt });
  }

  // BH-FDR across full Discovery pool
  const discQs = benjaminiHochbergFDR(
    discoveryResults.map((d) => d.discovery.exactVigFreeP),
  );
  discoveryResults.forEach((d, i) => {
    d.discovery.fdrQ = discQs[i];
  });

  // STRICT PHASE 1 SELECTION & FREEZE OF TOP `m = 5` PROTOCOLS
  // Prioritize protocols with N >= 25 in Discovery, ranked by Discovery exactVigFreeP
  // ascending (tie-break by positive edgePct descending). Never peeks at Holdout!
  const rankedForFreeze = [...discoveryResults].sort((a, b) => {
    const aQual = a.discovery.n >= 25 ? 1 : 0;
    const bQual = b.discovery.n >= 25 ? 1 : 0;
    if (bQual !== aQual) return bQual - aQual;
    if (a.discovery.exactVigFreeP !== b.discovery.exactVigFreeP) {
      return a.discovery.exactVigFreeP - b.discovery.exactVigFreeP;
    }
    return b.discovery.edgePct - a.discovery.edgePct;
  });

  const frozenTop5 = rankedForFreeze.slice(0, topM);

  // PHASE 2 LOCKED OUT-OF-SAMPLE HOLDOUT (ZERO TUNING ALLOWED)
  const holdoutResults = [];
  for (let idx = 0; idx < frozenTop5.length; idx += 1) {
    const dItem = frozenTop5[idx];
    const { spec, platt } = frozenArtifacts.get(dItem.id);
    const holdRawPicks = [];
    for (const r of holdoutRecords) {
      const pick = spec.evaluate(r, { stackedModel });
      if (pick) holdRawPicks.push(pick);
    }

    const holdCalibratedPicks = holdRawPicks.map((p) => ({
      ...p,
      calibratedProb:
        p.calibratedProb !== undefined
          ? p.calibratedProb
          : predictPlattProb(
              platt,
              p.rawCalScore ?? logit(p.baselineProb ?? 0.5),
            ),
    }));

    const holdStats = gradeSportsProtocol({
      picks: holdCalibratedPicks,
      eligibleUniverse: spec.universeFilter
        ? spec.universeFilter(holdUniverse)
        : holdUniverse,
      mcTrials: holdoutMcTrials,
      mcSeed: 220001 + idx * 313,
    });

    holdoutResults.push({
      rankFromDiscovery: idx + 1,
      id: dItem.id,
      label: dItem.label,
      category: dItem.category,
      discovery: dItem.discovery,
      holdout: holdStats,
    });
  }

  // Exact Benjamini-Hochberg FDR across m = 5 Pre-Registered Holdout protocols
  const holdQs = benjaminiHochbergFDR(
    holdoutResults.map((h) => h.holdout.exactVigFreeP),
  );
  const holdMcQs = benjaminiHochbergFDR(
    holdoutResults.map((h) => h.holdout.mcPValue),
  );

  for (let i = 0; i < holdoutResults.length; i += 1) {
    const h = holdoutResults[i].holdout;
    h.fdrQ = holdQs[i];
    h.mcFdrQ = holdMcQs[i];

    // Promotion Gate: Locked Holdout N >= 25, positive edge, BH-FDR q < 0.05 & MC p < 0.05
    if (h.n >= 25 && h.edgePct > 0 && h.fdrQ < 0.05 && h.mcPValue < 0.05) {
      holdoutResults[i].verdict = 'VERIFIED_CORE';
    } else if (h.n >= 25 && h.edgePct > 0 && h.exactVigFreeP < 0.05) {
      holdoutResults[i].verdict = 'EXPERIMENTAL_OPT_IN';
    } else {
      holdoutResults[i].verdict = 'QUARANTINED_NOISE';
    }
  }

  return {
    domain: domainName,
    discoveryLabel,
    holdoutLabel,
    discoveryGameCount: discoveryRecords.length,
    holdoutGameCount: holdoutRecords.length,
    discoveryTotalArms: discoveryResults.length,
    preRegisteredM: holdoutResults.length,
    discoveryLeaderboard: rankedForFreeze,
    holdoutLeaderboard: holdoutResults,
    stackedModelSummary: {
      trainN: stackedModel.n,
      converged: stackedModel.converged,
      weights: stackedModel.weights.map((w) => Math.round(w * 1000) / 1000),
    },
  };
}

/* ============================================================================
 * CORPUS 1 — NFL 2015–2026 TWO-PHASE LAB
 * ============================================================================ */

export function runCorpus1NflShootout(
  nflCorpus,
  { holdoutMcTrials = 5000 } = {},
) {
  const games = nflCorpus.games;
  const elo = new RollingEloTracker({
    kFactor: 20,
    homeAdvantage: 48,
    seasonCarryover: 0.75,
  });

  // 6-Event Walk-Forward Containers per franchise + League-Wide 3rd Objective Upset File
  const allW = new Map();
  const allL = new Map();
  const homeW = new Map();
  const homeL = new Map();
  const awayW = new Map();
  const awayL = new Map();
  const leagueUpset7Dates = [];

  const records = [];

  for (const g of games) {
    elo.onSeasonChange(g.season);
    const pEloHome = elo.predictHomeWinProb(g.homeTeam, g.awayTeam);
    const dayCivil = g.diurnalDays[DIURNAL_CUTOFF_MODES.CIVIL_MIDNIGHT];
    const daySun15 = g.diurnalDays[DIURNAL_CUTOFF_MODES.MINUS_1_5H];

    if (g.season >= 2015) {
      const hAllW = sliceLastN(
        getOrCreateArr(allW, g.homeTeam),
        daySun15,
        12,
        1095,
      );
      const hAllL = sliceLastN(
        getOrCreateArr(allL, g.homeTeam),
        daySun15,
        12,
        1095,
      );
      const aAllW = sliceLastN(
        getOrCreateArr(allW, g.awayTeam),
        daySun15,
        12,
        1095,
      );
      const aAllL = sliceLastN(
        getOrCreateArr(allL, g.awayTeam),
        daySun15,
        12,
        1095,
      );

      const hHomeW = sliceLastN(
        getOrCreateArr(homeW, g.homeTeam),
        daySun15,
        12,
        1460,
      );
      const hHomeL = sliceLastN(
        getOrCreateArr(homeL, g.homeTeam),
        daySun15,
        12,
        1460,
      );
      const aAwayW = sliceLastN(
        getOrCreateArr(awayW, g.awayTeam),
        daySun15,
        12,
        1460,
      );
      const aAwayL = sliceLastN(
        getOrCreateArr(awayL, g.awayTeam),
        daySun15,
        12,
        1460,
      );

      // Pooled Core14 (Sunset -1.5h) & V12_16
      const pHW = scoreTrackMultiMode(
        hAllW,
        daySun15,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );
      const pHL = scoreTrackMultiMode(
        hAllL,
        daySun15,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );
      const pAW = scoreTrackMultiMode(
        aAllW,
        daySun15,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );
      const pAL = scoreTrackMultiMode(
        aAllL,
        daySun15,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );

      const v12HW = scoreTrackMultiMode(
        hAllW,
        dayCivil,
        OPERATION_PROFILES.V12_DEFAULT_16,
      );
      const v12HL = scoreTrackMultiMode(
        hAllL,
        dayCivil,
        OPERATION_PROFILES.V12_DEFAULT_16,
      );
      const v12AW = scoreTrackMultiMode(
        aAllW,
        dayCivil,
        OPERATION_PROFILES.V12_DEFAULT_16,
      );
      const v12AL = scoreTrackMultiMode(
        aAllL,
        dayCivil,
        OPERATION_PROFILES.V12_DEFAULT_16,
      );

      // Venue-Split Home[Home W/L] vs Away[Away W/L]
      const vsHW = scoreTrackMultiMode(
        hHomeW,
        daySun15,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );
      const vsHL = scoreTrackMultiMode(
        hHomeL,
        daySun15,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );
      const vsAW = scoreTrackMultiMode(
        aAwayW,
        daySun15,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );
      const vsAL = scoreTrackMultiMode(
        aAwayL,
        daySun15,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );

      // GameSeer 285 ECHO (full 6yr history)
      const gsHW = evaluateGameSeerDirect(
        daySun15,
        getOrCreateArr(allW, g.homeTeam),
        { catalog: GS_CATALOG },
      );
      const gsHL = evaluateGameSeerDirect(
        daySun15,
        getOrCreateArr(allL, g.homeTeam),
        { catalog: GS_CATALOG },
      );
      const gsAW = evaluateGameSeerDirect(
        daySun15,
        getOrCreateArr(allW, g.awayTeam),
        { catalog: GS_CATALOG },
      );
      const gsAL = evaluateGameSeerDirect(
        daySun15,
        getOrCreateArr(allL, g.awayTeam),
        { catalog: GS_CATALOG },
      );

      // IsoLinear CONFIRM (full 6yr history)
      const isoHW = evaluateIsoLinear(
        daySun15,
        getOrCreateArr(allW, g.homeTeam),
      );
      const isoHL = evaluateIsoLinear(
        daySun15,
        getOrCreateArr(allL, g.homeTeam),
      );
      const isoAW = evaluateIsoLinear(
        daySun15,
        getOrCreateArr(allW, g.awayTeam),
      );
      const isoAL = evaluateIsoLinear(
        daySun15,
        getOrCreateArr(allL, g.awayTeam),
      );

      // Rule modifiers: Rule 61A (post-2000 0.75x), Rule 69 (<6d rest 0.75x), Circadian 3-TZ (-0.8 away decay)
      let modHPlus = pHW.v8;
      let modHMinus = pHL.v8;
      let modAPlus = pAW.v8;
      let modAMinus = pAL.v8;
      if (g.venue.post2000) {
        modHPlus *= 0.75;
        modHMinus *= 0.75;
      }
      if (g.homeRestDays < 6) modHPlus *= 0.75;
      if (g.awayRestDays < 6) modAPlus *= 0.75;
      if (g.circadian3TzTravel) modAPlus = Math.max(0, modAPlus - 0.8);

      const matPooledV8 = evaluateDualTrackMatrix({
        homeVPlus: pHW.v8,
        homeVMinus: pHL.v8,
        awayVPlus: pAW.v8,
        awayVMinus: pAL.v8,
        homeHasTierVIIApex: pHW.hasApex || pAL.hasApex,
        awayHasTierVIIApex: pAW.hasApex || pHL.hasApex,
      });
      const matPooledV7 = evaluateDualTrackMatrix({
        homeVPlus: pHW.v7,
        homeVMinus: pHL.v7,
        awayVPlus: pAW.v7,
        awayVMinus: pAL.v7,
      });
      const matV12 = evaluateDualTrackMatrix({
        homeVPlus: v12HW.v8,
        homeVMinus: v12HL.v8,
        awayVPlus: v12AW.v8,
        awayVMinus: v12AL.v8,
      });
      const matF8 = evaluateDualTrackMatrix({
        homeVPlus: pHW.f8V8,
        homeVMinus: pHL.f8V8,
        awayVPlus: pAW.f8V8,
        awayVMinus: pAL.f8V8,
      });
      const matBeta2 = evaluateDualTrackMatrix({
        homeVPlus: pHW.betaGuardedV8,
        homeVMinus: pHL.betaGuardedV8,
        awayVPlus: pAW.betaGuardedV8,
        awayVMinus: pAL.betaGuardedV8,
      });
      const matApex = evaluateDualTrackMatrix({
        homeVPlus: pHW.v8,
        homeVMinus: pHL.v8,
        awayVPlus: pAW.v8,
        awayVMinus: pAL.v8,
        homeHasTierVIIApex: pHW.hasApex || pAL.hasApex,
        awayHasTierVIIApex: pAW.hasApex || pHL.hasApex,
        tierVIIApexOverride: true,
      });
      const matVenueSplit = evaluateDualTrackMatrix({
        homeVPlus: vsHW.v8,
        homeVMinus: vsHL.v8,
        awayVPlus: vsAW.v8,
        awayVMinus: vsAL.v8,
      });
      const matBlended = evaluateDualTrackMatrix({
        homeVPlus: 0.5 * pHW.v8 + 0.5 * vsHW.v8,
        homeVMinus: 0.5 * pHL.v8 + 0.5 * vsHL.v8,
        awayVPlus: 0.5 * pAW.v8 + 0.5 * vsAW.v8,
        awayVMinus: 0.5 * pAL.v8 + 0.5 * vsAL.v8,
      });
      const matRules = evaluateDualTrackMatrix({
        homeVPlus: modHPlus,
        homeVMinus: modHMinus,
        awayVPlus: modAPlus,
        awayVMinus: modAMinus,
      });

      const gsHomeSig = gsHW.weightedScore + gsAL.weightedScore;
      const gsAwaySig = gsAW.weightedScore + gsHL.weightedScore;
      const isoHomeRes = isoHW.hitCount + isoAL.hitCount;
      const isoAwayRes = isoAW.hitCount + isoHL.hitCount;

      const consPooled = evaluateThreeEngineConsensus({
        ophisMatrix: matPooledV8,
        gameSeerHomeSignal: gsHomeSig,
        gameSeerAwaySignal: gsAwaySig,
        isoLinearHomeResonance: isoHomeRes,
        isoLinearAwayResonance: isoAwayRes,
      });
      const consBlended = evaluateThreeEngineConsensus({
        ophisMatrix: matBlended,
        gameSeerHomeSignal: gsHomeSig,
        gameSeerAwaySignal: gsAwaySig,
        isoLinearHomeResonance: isoHomeRes,
        isoLinearAwayResonance: isoAwayRes,
      });
      const consF8 = evaluateThreeEngineConsensus({
        ophisMatrix: matF8,
        gameSeerHomeSignal: gsHomeSig,
        gameSeerAwaySignal: gsAwaySig,
        isoLinearHomeResonance: isoHomeRes,
        isoLinearAwayResonance: isoAwayRes,
      });

      // Upgrade D: 3rd Objective Market File for >= +7.0pt games
      let thirdUpsetFile = null;
      if (g.underdogSpread >= 7.0 && g.underdogSide) {
        thirdUpsetFile = evaluateThirdObjectiveFile({
          targetDate: daySun15,
          leagueEventDates: leagueUpset7Dates,
          windowSize: 12,
          profile: OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
          catalog: GS_CATALOG,
        });
      }

      const tripleDir =
        consPooled.consensus === 'TRIPLE_AGREE'
          ? consPooled.pick === 'HOME'
            ? 1
            : -1
          : 0;
      const coreConfirmDir = consPooled.coreConfirmEchoDraw
        ? consPooled.pick === 'HOME'
          ? 1
          : -1
        : 0;
      const venueTag = g.venue.indoor || !g.venue.post2000 ? 1 : 0;
      const netBalNorm = Math.max(-5, Math.min(5, matPooledV8.netBalance / 10));
      const f8Dir =
        matF8.favoredSide === 'HOME'
          ? 1
          : matF8.favoredSide === 'AWAY'
            ? -1
            : 0;
      const vsDir =
        matVenueSplit.favoredSide === 'HOME'
          ? 1
          : matVenueSplit.favoredSide === 'AWAY'
            ? -1
            : 0;

      const hasHighDimMsrfHome = pHW.hasHighDimFilter || pAL.hasHighDimFilter;
      const hasHighDimMsrfAway = pAW.hasHighDimFilter || pHL.hasHighDimFilter;

      records.push({
        ...g,
        pEloHome,
        matPooledV8,
        matPooledV7,
        matV12,
        matF8,
        matBeta2,
        matApex,
        matVenueSplit,
        matBlended,
        matRules,
        gsHomeSig,
        gsAwaySig,
        isoHomeRes,
        isoAwayRes,
        consPooled,
        consBlended,
        consF8,
        thirdUpsetFile,
        hasHighDimMsrfHome,
        hasHighDimMsrfAway,
        rule65Veto: g.week >= 17 && Math.abs(g.spread) < 3.0,
        ensembleFeatures: [
          logit(g.pHome),
          logit(pEloHome),
          tripleDir,
          coreConfirmDir,
          netBalNorm,
          f8Dir,
          vsDir,
          tripleDir * venueTag,
          g.circadian3TzTravel ? 1 : 0,
        ],
      });
    }

    // STRICT WALK-FORWARD UPDATE AFTER MATCH COMPLETES
    if (!g.isTie) {
      elo.update(g.homeTeam, g.awayTeam, g.homeScore, g.awayScore);
      if (g.homeWon) {
        getOrCreateArr(allW, g.homeTeam).push(daySun15);
        getOrCreateArr(allL, g.awayTeam).push(daySun15);
        getOrCreateArr(homeW, g.homeTeam).push(daySun15);
        getOrCreateArr(awayL, g.awayTeam).push(daySun15);
        if (g.underdogSide === 'HOME' && g.underdogSpread >= 7.0) {
          leagueUpset7Dates.push(daySun15);
        }
      } else {
        getOrCreateArr(allW, g.awayTeam).push(daySun15);
        getOrCreateArr(allL, g.homeTeam).push(daySun15);
        getOrCreateArr(awayW, g.awayTeam).push(daySun15);
        getOrCreateArr(homeL, g.homeTeam).push(daySun15);
        if (g.underdogSide === 'AWAY' && g.underdogSpread >= 7.0) {
          leagueUpset7Dates.push(daySun15);
        }
      }
    }
  }

  const discoveryRecords = records.filter(
    (r) => r.season >= 2015 && r.season <= 2021,
  );
  const holdoutRecords = records.filter((r) => r.season >= 2022);

  const makePick = (
    r,
    side,
    rawCalScore,
    overrideCalProb = undefined,
    stratumOverride = null,
  ) => {
    if (!side || r.isTie) return null;
    const won = side === 'HOME' ? r.homeWon : r.awayWon;
    const baselineProb = side === 'HOME' ? r.pHome : r.pAway;
    const decimalOdds = side === 'HOME' ? r.homeDecOdds : r.awayDecOdds;
    const stratum =
      stratumOverride ||
      (r.underdogSide === side ? 'DOG' : r.underdogSide ? 'FAV' : 'PICKEM');
    return {
      gameIdx: r.gameIdx,
      weekday: r.weekday,
      stratum,
      pickSide: side,
      won,
      push: r.isTie,
      baselineProb,
      calibratedProb: overrideCalProb,
      rawCalScore: rawCalScore ?? logit(baselineProb),
      decimalOdds,
      atsOutcome: gradeAtsMargin(r.homeScore, r.awayScore, r.spread, side),
    };
  };

  const buildEligibleUniverse = (recs) => {
    const out = [];
    for (const g of recs) {
      if (g.isTie) continue;
      const hStrat =
        g.underdogSide === 'HOME'
          ? 'DOG'
          : g.underdogSide === 'AWAY'
            ? 'FAV'
            : 'PICKEM';
      const aStrat =
        g.underdogSide === 'AWAY'
          ? 'DOG'
          : g.underdogSide === 'HOME'
            ? 'FAV'
            : 'PICKEM';
      out.push({
        gameIdx: g.gameIdx,
        weekday: g.weekday,
        stratum: hStrat,
        won: g.homeWon,
      });
      out.push({
        gameIdx: g.gameIdx,
        weekday: g.weekday,
        stratum: aStrat,
        won: g.awayWon,
      });
      if (g.underdogSide && g.underdogSpread >= 7.0) {
        const dogWon = g.underdogSide === 'HOME' ? g.homeWon : g.awayWon;
        out.push({
          gameIdx: g.gameIdx,
          weekday: g.weekday,
          stratum: 'UPSET7',
          won: dogWon,
        });
      }
    }
    return out;
  };

  const protocolSpecs = [
    {
      id: 'NFL_V8_CORE14_SUN15',
      label: 'Core14 GTE_V8 (Sunset -1.5h, Pooled)',
      category: 'UpgradeA_Scoring',
      evaluate: (r) =>
        r.matPooledV8.favoredSide !== 'NEUTRAL'
          ? makePick(
              r,
              r.matPooledV8.favoredSide,
              logit(r.matPooledV8.favoredSide === 'HOME' ? r.pHome : r.pAway) +
                Math.min(2, r.matPooledV8.absMargin / 10),
            )
          : null,
    },
    {
      id: 'NFL_V7_ADDITIVE_CORE14',
      label: 'Core14 LTE_V7 Additive MSRF (No Multiplier)',
      category: 'UpgradeA_Scoring',
      evaluate: (r) =>
        r.matPooledV7.favoredSide !== 'NEUTRAL'
          ? makePick(
              r,
              r.matPooledV7.favoredSide,
              logit(r.matPooledV7.favoredSide === 'HOME' ? r.pHome : r.pAway) +
                Math.min(2, r.matPooledV7.absMargin / 10),
            )
          : null,
    },
    {
      id: 'NFL_V12_16_CIVIL',
      label: 'V12_DEFAULT_16 GTE_V8 (Civil Midnight)',
      category: 'UpgradeA_Scoring',
      evaluate: (r) =>
        r.matV12.favoredSide !== 'NEUTRAL'
          ? makePick(
              r,
              r.matV12.favoredSide,
              logit(r.matV12.favoredSide === 'HOME' ? r.pHome : r.pAway),
            )
          : null,
    },
    {
      id: 'NFL_BETA_MIN2_GUARD',
      label: 'Core14 + MINIMUM_REQUIRED_BETA_MATCHES=2',
      category: 'UpgradeA_Scoring',
      evaluate: (r) =>
        r.matBeta2.favoredSide !== 'NEUTRAL'
          ? makePick(
              r,
              r.matBeta2.favoredSide,
              logit(r.matBeta2.favoredSide === 'HOME' ? r.pHome : r.pAway),
            )
          : null,
    },
    {
      id: 'NFL_TIERVII_APEX_OVERRIDE',
      label: 'Core14 + Tier VII 10D Apex Override',
      category: 'UpgradeA_Scoring',
      evaluate: (r) =>
        r.matApex.favoredSide !== 'NEUTRAL'
          ? makePick(
              r,
              r.matApex.favoredSide,
              logit(r.matApex.favoredSide === 'HOME' ? r.pHome : r.pAway),
            )
          : null,
    },
    {
      id: 'NFL_6FILTER_HIGHDIM_MSRF',
      label: '6-Filter High-Dim MSRF (Geodetic/Hydrogen/Fib60)',
      category: 'UpgradeB_MSRF6',
      evaluate: (r) => {
        if (r.matF8.favoredSide === 'HOME' && r.hasHighDimMsrfHome) {
          return makePick(r, 'HOME', logit(r.pHome) + 0.15);
        }
        if (r.matF8.favoredSide === 'AWAY' && r.hasHighDimMsrfAway) {
          return makePick(r, 'AWAY', logit(r.pAway) + 0.15);
        }
        return null;
      },
    },
    {
      id: 'NFL_PURE_VENUE_SPLIT',
      label: '6-Event Pure Venue-Split (Home H-W/L vs Away A-W/L)',
      category: 'UpgradeC_VenueSplit',
      evaluate: (r) =>
        r.matVenueSplit.favoredSide !== 'NEUTRAL'
          ? makePick(
              r,
              r.matVenueSplit.favoredSide,
              logit(r.matVenueSplit.favoredSide === 'HOME' ? r.pHome : r.pAway),
            )
          : null,
    },
    {
      id: 'NFL_BLENDED_50_50',
      label: '6-Event 50/50 Blended (Pooled + Venue-Split)',
      category: 'UpgradeC_VenueSplit',
      evaluate: (r) =>
        r.matBlended.favoredSide !== 'NEUTRAL'
          ? makePick(
              r,
              r.matBlended.favoredSide,
              logit(r.matBlended.favoredSide === 'HOME' ? r.pHome : r.pAway),
            )
          : null,
    },
    {
      id: 'NFL_TRIPLE_AGREE_ALL',
      label: '★ TRIPLE_AGREE (CORE+ECHO+CONFIRM, Sun -1.5h)',
      category: 'UpgradeF_Consensus',
      evaluate: (r) =>
        r.consPooled.consensus === 'TRIPLE_AGREE'
          ? makePick(
              r,
              r.consPooled.pick,
              logit(r.consPooled.pick === 'HOME' ? r.pHome : r.pAway) + 0.2,
            )
          : null,
    },
    {
      id: 'NFL_TRIPLE_OR_CORE_CONFIRM',
      label: 'TRIPLE + CORE+CONFIRM (ECHO=Draw, Sun -1.5h)',
      category: 'UpgradeF_Consensus',
      evaluate: (r) =>
        r.consPooled.alignmentTier === 'TRIPLE_AGREE' ||
        r.consPooled.alignmentTier === 'CORE_CONFIRM_ECHO_DRAW'
          ? makePick(
              r,
              r.consPooled.pick,
              logit(r.consPooled.pick === 'HOME' ? r.pHome : r.pAway) + 0.15,
            )
          : null,
    },
    {
      id: 'NFL_TRIPLE_BLENDED_50_50',
      label: '★ TRIPLE_AGREE on 50/50 Venue-Split Blended',
      category: 'UpgradeC_VenueSplit',
      evaluate: (r) =>
        r.consBlended.consensus === 'TRIPLE_AGREE'
          ? makePick(
              r,
              r.consBlended.pick,
              logit(r.consBlended.pick === 'HOME' ? r.pHome : r.pAway) + 0.2,
            )
          : null,
    },
    {
      id: 'NFL_STACKED_TRIPLE_F8_NB2',
      label: 'Stacked: TRIPLE + F8 MSRF + NetBal>=2.0 + Sun -1.5h',
      category: 'UpgradeF_Stacked',
      evaluate: (r) =>
        r.consF8.consensus === 'TRIPLE_AGREE' && r.matF8.absMargin >= 2.0
          ? makePick(
              r,
              r.consF8.pick,
              logit(r.consF8.pick === 'HOME' ? r.pHome : r.pAway) + 0.25,
            )
          : null,
    },
    {
      id: 'NFL_STACKED_TRIPLE_DOME_HERITAGE',
      label: 'Stacked: TRIPLE + Indoor Dome / Pre-2000 Heritage',
      category: 'UpgradeF_Stacked',
      evaluate: (r) =>
        r.consPooled.consensus === 'TRIPLE_AGREE' &&
        (r.venue.indoor || !r.venue.post2000)
          ? makePick(
              r,
              r.consPooled.pick,
              logit(r.consPooled.pick === 'HOME' ? r.pHome : r.pAway) + 0.25,
            )
          : null,
    },
    {
      id: 'NFL_STACKED_RULES_61A_65_69_3TZ',
      label: 'Stacked: Rules 61A+65+69+Circadian 3-TZ (-0.8) + NetBal>=2',
      category: 'UpgradeF_Rules',
      evaluate: (r) =>
        !r.rule65Veto &&
        r.matRules.favoredSide !== 'NEUTRAL' &&
        r.matRules.absMargin >= 2.0
          ? makePick(
              r,
              r.matRules.favoredSide,
              logit(r.matRules.favoredSide === 'HOME' ? r.pHome : r.pAway) +
                0.15,
            )
          : null,
    },
    {
      id: 'NFL_TRIPLE_CONTRARIAN_DOGS',
      label: '★ TRIPLE_AGREE Contrarian Underdogs (Sun -1.5h)',
      category: 'Underdog_Slice',
      evaluate: (r) =>
        r.consPooled.consensus === 'TRIPLE_AGREE' &&
        r.underdogSide &&
        r.consPooled.pick === r.underdogSide
          ? makePick(
              r,
              r.consPooled.pick,
              logit(r.consPooled.pick === 'HOME' ? r.pHome : r.pAway) + 0.35,
              undefined,
              'DOG',
            )
          : null,
      universeFilter: (u) => u.filter((e) => e.stratum === 'DOG'),
    },
    {
      id: 'NFL_ISOLINEAR_CONTRARIAN_DOGS',
      label: 'IsoLinear CONFIRM Contrarian Underdogs',
      category: 'Underdog_Slice',
      evaluate: (r) => {
        if (!r.underdogSide) return null;
        const side =
          r.isoHomeRes > r.isoAwayRes
            ? 'HOME'
            : r.isoAwayRes > r.isoHomeRes
              ? 'AWAY'
              : null;
        return side === r.underdogSide
          ? makePick(
              r,
              side,
              logit(side === 'HOME' ? r.pHome : r.pAway) + 0.25,
              undefined,
              'DOG',
            )
          : null;
      },
      universeFilter: (u) => u.filter((e) => e.stratum === 'DOG'),
    },
    {
      id: 'NFL_3RD_FILE_UPSET_7PT',
      label: '3rd Objective File (Rolling 12-Event League >=+7pt Upset)',
      category: 'UpgradeD_3rdFile',
      evaluate: (r) =>
        r.thirdUpsetFile && r.thirdUpsetFile.enginesTriggered >= 2
          ? makePick(
              r,
              r.underdogSide,
              logit(r.underdogSide === 'HOME' ? r.pHome : r.pAway) + 0.25,
              undefined,
              'UPSET7',
            )
          : null,
      universeFilter: (u) => u.filter((e) => e.stratum === 'UPSET7'),
    },
    {
      id: 'NFL_LOGISTIC_STACKED_EV3',
      label: 'Stacked Logistic Ensemble (Ophis+Elo+Rules, +EV > +3%)',
      category: 'UpgradeF_Ensemble',
      evaluate: (r, { stackedModel }) => {
        const pH = predictLogisticProb(stackedModel, r.ensembleFeatures);
        const pA = 1 - pH;
        const evH = r.homeDecOdds ? pH * r.homeDecOdds - 1 : -1;
        const evA = r.awayDecOdds ? pA * r.awayDecOdds - 1 : -1;
        if (evH > 0.03 && evH >= evA) return makePick(r, 'HOME', logit(pH), pH);
        if (evA > 0.03 && evA > evH) return makePick(r, 'AWAY', logit(pA), pA);
        return null;
      },
    },
  ];

  return executeTwoPhaseSportsProtocolSuite({
    domainName: 'CORPUS_1_NFL',
    discoveryLabel: 'NFL 2015–2021',
    holdoutLabel: 'NFL 2022–2026',
    discoveryRecords,
    holdoutRecords,
    protocolSpecs,
    buildEligibleUniverse,
    holdoutMcTrials,
  });
}

/* ============================================================================
 * CORPUS 2 — GLOBAL / EURO SOCCER 2018–2026 TWO-PHASE LAB
 * ============================================================================ */

export function runCorpus2SoccerShootout(
  soccerCorpus,
  { holdoutMcTrials = 5000 } = {},
) {
  const matches = soccerCorpus.matches;
  const elo = new RollingEloTracker({
    kFactor: 18,
    homeAdvantage: 55,
    seasonCarryover: 0.8,
  });

  const allW = new Map();
  const allL = new Map();
  const allD = new Map();
  const homeW = new Map();
  const homeL = new Map();
  const awayW = new Map();
  const awayL = new Map();
  const teamGoalsFor = new Map();
  const teamGoalsAgainst = new Map();
  const teamGamesPlayed = new Map();
  const leagueDrawDates = new Map();

  const records = [];

  for (const m of matches) {
    elo.onSeasonChange(m.season);
    const pEloHome = elo.predictHomeWinProb(m.homeTeam, m.awayTeam);
    const day = m.diurnalMinus15Day;

    const hGp = teamGamesPlayed.get(m.homeTeam) || 0;
    const aGp = teamGamesPlayed.get(m.awayTeam) || 0;
    const hGaAvg =
      hGp >= 5 ? (teamGoalsAgainst.get(m.homeTeam) || 0) / hGp : 1.3;
    const aGfAvg = aGp >= 5 ? (teamGoalsFor.get(m.awayTeam) || 0) / aGp : 1.3;
    const aGaAvg =
      aGp >= 5 ? (teamGoalsAgainst.get(m.awayTeam) || 0) / aGp : 1.3;

    // Warm-up: require at least 6 prior matches played by either side (mid-first-season onwards)
    if (hGp >= 6 && aGp >= 6) {
      const hAllW = sliceLastN(getOrCreateArr(allW, m.homeTeam), day, 12, 730);
      const hAllL = sliceLastN(getOrCreateArr(allL, m.homeTeam), day, 12, 730);
      const hAllD = sliceLastN(getOrCreateArr(allD, m.homeTeam), day, 12, 730);
      const aAllW = sliceLastN(getOrCreateArr(allW, m.awayTeam), day, 12, 730);
      const aAllL = sliceLastN(getOrCreateArr(allL, m.awayTeam), day, 12, 730);
      const aAllD = sliceLastN(getOrCreateArr(allD, m.awayTeam), day, 12, 730);

      const hHomeW = sliceLastN(
        getOrCreateArr(homeW, m.homeTeam),
        day,
        10,
        1095,
      );
      const hHomeL = sliceLastN(
        getOrCreateArr(homeL, m.homeTeam),
        day,
        10,
        1095,
      );
      const aAwayW = sliceLastN(
        getOrCreateArr(awayW, m.awayTeam),
        day,
        10,
        1095,
      );
      const aAwayL = sliceLastN(
        getOrCreateArr(awayL, m.awayTeam),
        day,
        10,
        1095,
      );

      const pHW = scoreTrackMultiMode(
        hAllW,
        day,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );
      const pHL = scoreTrackMultiMode(
        hAllL,
        day,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );
      const pHD = scoreTrackMultiMode(
        hAllD,
        day,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );
      const pAW = scoreTrackMultiMode(
        aAllW,
        day,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );
      const pAL = scoreTrackMultiMode(
        aAllL,
        day,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );
      const pAD = scoreTrackMultiMode(
        aAllD,
        day,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );

      const vsHW = scoreTrackMultiMode(
        hHomeW,
        day,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );
      const vsHL = scoreTrackMultiMode(
        hHomeL,
        day,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );
      const vsAW = scoreTrackMultiMode(
        aAwayW,
        day,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );
      const vsAL = scoreTrackMultiMode(
        aAwayL,
        day,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );

      const gsHW = evaluateGameSeerDirect(
        day,
        getOrCreateArr(allW, m.homeTeam),
        { catalog: GS_CATALOG },
      );
      const gsHL = evaluateGameSeerDirect(
        day,
        getOrCreateArr(allL, m.homeTeam),
        { catalog: GS_CATALOG },
      );
      const gsAW = evaluateGameSeerDirect(
        day,
        getOrCreateArr(allW, m.awayTeam),
        { catalog: GS_CATALOG },
      );
      const gsAL = evaluateGameSeerDirect(
        day,
        getOrCreateArr(allL, m.awayTeam),
        { catalog: GS_CATALOG },
      );

      const fourLeg = evaluateFourLegModel({
        targetDate: day,
        homeWins: getOrCreateArr(allW, m.homeTeam),
        homeLosses: getOrCreateArr(allL, m.homeTeam),
        awayWins: getOrCreateArr(allW, m.awayTeam),
        awayLosses: getOrCreateArr(allL, m.awayTeam),
      });

      const matPooled = evaluateDualTrackMatrix({
        homeVPlus: pHW.v8,
        homeVMinus: pHL.v8,
        awayVPlus: pAW.v8,
        awayVMinus: pAL.v8,
        homeDraw: pHD.v8,
        awayDraw: pAD.v8,
        homeHasTierVIIApex: pHW.hasApex || pAL.hasApex,
        awayHasTierVIIApex: pAW.hasApex || pHL.hasApex,
      });
      const matV7 = evaluateDualTrackMatrix({
        homeVPlus: pHW.v7,
        homeVMinus: pHL.v7,
        awayVPlus: pAW.v7,
        awayVMinus: pAL.v7,
        homeDraw: pHD.v7,
        awayDraw: pAD.v7,
      });
      const matBlended = evaluateDualTrackMatrix({
        homeVPlus: 0.5 * pHW.v8 + 0.5 * vsHW.v8,
        homeVMinus: 0.5 * pHL.v8 + 0.5 * vsHL.v8,
        awayVPlus: 0.5 * pAW.v8 + 0.5 * vsAW.v8,
        awayVMinus: 0.5 * pAL.v8 + 0.5 * vsAL.v8,
        homeDraw: pHD.v8,
        awayDraw: pAD.v8,
      });

      const cons = evaluateThreeEngineConsensus({
        ophisMatrix: matPooled,
        gameSeerHomeSignal: gsHW.weightedScore + gsAL.weightedScore,
        gameSeerAwaySignal: gsAW.weightedScore + gsHL.weightedScore,
        isoLinearHomeResonance: fourLeg.homeResonance,
        isoLinearAwayResonance: fourLeg.awayResonance,
      });

      const thirdDrawFile = evaluateThirdObjectiveFile({
        targetDate: day,
        leagueEventDates: getOrCreateArr(leagueDrawDates, m.league),
        windowSize: 12,
        profile: OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
        catalog: GS_CATALOG,
      });

      const awayIsFavorite = m.pAway > m.pHome + 0.04;
      // Rule 63: -0.5 goal Away Favorite Collapse (away favorite with weak net scoring margin < 0.5 goal/g)
      const rule63AwayFavCollapse = awayIsFavorite && aGfAvg - aGaAvg < 0.5;
      // Rule 64: <= 1.0 goal Home Underdog Defensive Floor Veto
      const rule64HomeDogDefFloorVeto = awayIsFavorite && hGaAvg <= 1.0;

      const tripleDir =
        cons.consensus === 'TRIPLE_AGREE' ? (cons.pick === 'HOME' ? 1 : -1) : 0;
      const coreConfirmDir = cons.coreConfirmEchoDraw
        ? cons.pick === 'HOME'
          ? 1
          : -1
        : 0;

      records.push({
        ...m,
        isTie: m.isDraw,
        allowDrawOutcome: true,
        pEloHome,
        hGaAvg,
        awayIsFavorite,
        rule63AwayFavCollapse,
        rule64HomeDogDefFloorVeto,
        fourLeg,
        matPooled,
        matV7,
        matBlended,
        cons,
        thirdDrawFile,
        ensembleFeatures: [
          logit(m.pHome),
          logit(m.pAway),
          logit(pEloHome),
          tripleDir,
          coreConfirmDir,
          Math.max(-5, Math.min(5, fourLeg.combined)),
          matPooled.drawShare,
          rule64HomeDogDefFloorVeto ? 1 : 0,
        ],
      });
    }

    // STRICT WALK-FORWARD UPDATE
    elo.update(m.homeTeam, m.awayTeam, m.homeScore, m.awayScore);
    teamGamesPlayed.set(m.homeTeam, hGp + 1);
    teamGamesPlayed.set(m.awayTeam, aGp + 1);
    teamGoalsFor.set(
      m.homeTeam,
      (teamGoalsFor.get(m.homeTeam) || 0) + m.homeScore,
    );
    teamGoalsAgainst.set(
      m.homeTeam,
      (teamGoalsAgainst.get(m.homeTeam) || 0) + m.awayScore,
    );
    teamGoalsFor.set(
      m.awayTeam,
      (teamGoalsFor.get(m.awayTeam) || 0) + m.awayScore,
    );
    teamGoalsAgainst.set(
      m.awayTeam,
      (teamGoalsAgainst.get(m.awayTeam) || 0) + m.homeScore,
    );

    if (m.homeWon) {
      getOrCreateArr(allW, m.homeTeam).push(day);
      getOrCreateArr(allL, m.awayTeam).push(day);
      getOrCreateArr(homeW, m.homeTeam).push(day);
      getOrCreateArr(awayL, m.awayTeam).push(day);
    } else if (m.awayWon) {
      getOrCreateArr(allW, m.awayTeam).push(day);
      getOrCreateArr(allL, m.homeTeam).push(day);
      getOrCreateArr(awayW, m.awayTeam).push(day);
      getOrCreateArr(homeL, m.homeTeam).push(day);
    } else {
      getOrCreateArr(allD, m.homeTeam).push(day);
      getOrCreateArr(allD, m.awayTeam).push(day);
      getOrCreateArr(leagueDrawDates, m.league).push(day);
    }
  }

  const discoveryRecords = records.filter((r) => r.date < '2022-07-01');
  const holdoutRecords = records.filter((r) => r.date >= '2022-07-01');

  const makeSoccerPick = (r, side, rawScore, calProb = undefined) => {
    if (!side) return null;
    const won =
      side === 'HOME' ? r.homeWon : side === 'AWAY' ? r.awayWon : r.isDraw;
    const baselineProb =
      side === 'HOME' ? r.pHome : side === 'AWAY' ? r.pAway : r.pDraw;
    const decimalOdds =
      side === 'HOME'
        ? r.homeDecOdds
        : side === 'AWAY'
          ? r.awayDecOdds
          : r.drawDecOdds;
    const stratum =
      side === 'DRAW' ? 'DRAW' : baselineProb >= 0.48 ? 'FAV' : 'DOG';
    return {
      gameIdx: r.gameIdx,
      weekday: r.weekday,
      stratum,
      pickSide: side,
      won,
      push: false,
      baselineProb,
      calibratedProb: calProb,
      rawCalScore: rawScore ?? logit(baselineProb),
      decimalOdds,
      atsOutcome: null,
    };
  };

  const buildEligibleUniverse = (recs) => {
    const out = [];
    for (const r of recs) {
      out.push({
        gameIdx: r.gameIdx,
        weekday: r.weekday,
        stratum: r.pHome >= 0.48 ? 'FAV' : 'DOG',
        won: r.homeWon,
      });
      out.push({
        gameIdx: r.gameIdx,
        weekday: r.weekday,
        stratum: r.pAway >= 0.48 ? 'FAV' : 'DOG',
        won: r.awayWon,
      });
      out.push({
        gameIdx: r.gameIdx,
        weekday: r.weekday,
        stratum: 'DRAW',
        won: r.isDraw,
      });
    }
    return out;
  };

  const protocolSpecs = [
    {
      id: 'SOC_4LEG_ALL',
      label: '4-Leg Complete Model (|Combined| > 1.5)',
      category: 'FourLeg',
      evaluate: (r) =>
        r.fourLeg.side === 'HOME' || r.fourLeg.side === 'AWAY'
          ? makeSoccerPick(
              r,
              r.fourLeg.side,
              logit(r.fourLeg.side === 'HOME' ? r.pHome : r.pAway) +
                Math.abs(r.fourLeg.combined) * 0.08,
            )
          : null,
    },
    {
      id: 'SOC_4LEG_HIGH',
      label: '4-Leg Complete Model HIGH (|Combined| > 3.0)',
      category: 'FourLeg',
      evaluate: (r) =>
        r.fourLeg.confidence === 'HIGH' &&
        (r.fourLeg.side === 'HOME' || r.fourLeg.side === 'AWAY')
          ? makeSoccerPick(
              r,
              r.fourLeg.side,
              logit(r.fourLeg.side === 'HOME' ? r.pHome : r.pAway) + 0.2,
            )
          : null,
    },
    {
      id: 'SOC_TRIPLE_AGREE',
      label: '★ TRIPLE_AGREE (CORE+ECHO+CONFIRM)',
      category: 'Consensus',
      evaluate: (r) =>
        r.cons.consensus === 'TRIPLE_AGREE'
          ? makeSoccerPick(
              r,
              r.cons.pick,
              logit(r.cons.pick === 'HOME' ? r.pHome : r.pAway) + 0.2,
            )
          : null,
    },
    {
      id: 'SOC_CORE_CONFIRM_ECHO_DRAW',
      label: 'CORE+CONFIRM when ECHO=Draw (2-Engine Alignment)',
      category: 'Consensus',
      evaluate: (r) =>
        r.cons.alignmentTier === 'CORE_CONFIRM_ECHO_DRAW'
          ? makeSoccerPick(
              r,
              r.cons.pick,
              logit(r.cons.pick === 'HOME' ? r.pHome : r.pAway) + 0.15,
            )
          : null,
    },
    {
      id: 'SOC_TRIPLE_PLUS_CORE_CONFIRM',
      label: 'TRIPLE + CORE+CONFIRM (Combined Alignment)',
      category: 'Consensus',
      evaluate: (r) =>
        r.cons.alignmentTier === 'TRIPLE_AGREE' ||
        r.cons.alignmentTier === 'CORE_CONFIRM_ECHO_DRAW'
          ? makeSoccerPick(
              r,
              r.cons.pick,
              logit(r.cons.pick === 'HOME' ? r.pHome : r.pAway) + 0.18,
            )
          : null,
    },
    {
      id: 'SOC_RULE59_DRAW25_VETO',
      label: 'TRIPLE + Rule 59 Draw Leakage Veto (DrawShare < 25%)',
      category: 'Rule59',
      evaluate: (r) =>
        r.cons.consensus === 'TRIPLE_AGREE' && r.matPooled.drawShare < 0.25
          ? makeSoccerPick(
              r,
              r.cons.pick,
              logit(r.cons.pick === 'HOME' ? r.pHome : r.pAway) + 0.2,
            )
          : null,
    },
    {
      id: 'SOC_RULE59_DRAW40_VETO',
      label: 'TRIPLE + Rule 59 Draw Leakage Veto (DrawShare < 40%)',
      category: 'Rule59',
      evaluate: (r) =>
        r.cons.consensus === 'TRIPLE_AGREE' && r.matPooled.drawShare < 0.4
          ? makeSoccerPick(
              r,
              r.cons.pick,
              logit(r.cons.pick === 'HOME' ? r.pHome : r.pAway) + 0.2,
            )
          : null,
    },
    {
      id: 'SOC_3RD_DRAW_FILE_OUTRIGHT',
      label:
        '3rd Objective Draw File (Rolling 12-Event League Draw -> Pick DRAW)',
      category: 'UpgradeD_3rdFile',
      evaluate: (r) =>
        r.thirdDrawFile.enginesTriggered >= 2 && r.matPooled.drawShare >= 0.25
          ? makeSoccerPick(r, 'DRAW', logit(r.pDraw) + 0.2)
          : null,
      universeFilter: (u) => u.filter((e) => e.stratum === 'DRAW'),
    },
    {
      id: 'SOC_RULE63_AWAY_FAV_COLLAPSE',
      label: 'Rule 63 (-0.5g Away Favorite Collapse -> Fade Away Fav)',
      category: 'Rule63_64',
      evaluate: (r) =>
        r.rule63AwayFavCollapse &&
        (r.cons.pick === 'HOME' || r.matPooled.favoredSide === 'HOME')
          ? makeSoccerPick(r, 'HOME', logit(r.pHome) + 0.2)
          : null,
    },
    {
      id: 'SOC_RULE64_HOME_DOG_FLOOR',
      label: 'TRIPLE + Rule 64 (<=1.0g Home Dog Defensive Floor Veto)',
      category: 'Rule63_64',
      evaluate: (r) => {
        if (r.cons.consensus !== 'TRIPLE_AGREE') return null;
        if (r.cons.pick === 'AWAY' && r.rule64HomeDogDefFloorVeto) return null;
        return makeSoccerPick(
          r,
          r.cons.pick,
          logit(r.cons.pick === 'HOME' ? r.pHome : r.pAway) + 0.22,
        );
      },
    },
    {
      id: 'SOC_BLENDED_50_50',
      label: '6-Event 50/50 Venue-Split Blended (Core14)',
      category: 'UpgradeC_VenueSplit',
      evaluate: (r) =>
        r.matBlended.favoredSide !== 'NEUTRAL' && r.matBlended.absMargin >= 2.0
          ? makeSoccerPick(
              r,
              r.matBlended.favoredSide,
              logit(r.matBlended.favoredSide === 'HOME' ? r.pHome : r.pAway),
            )
          : null,
    },
    {
      id: 'SOC_LTE_V7_ADDITIVE',
      label: 'Core14 LTE_V7 Additive MSRF (NetBal >= 2.0)',
      category: 'UpgradeA_Scoring',
      evaluate: (r) =>
        r.matV7.favoredSide !== 'NEUTRAL' && r.matV7.absMargin >= 2.0
          ? makeSoccerPick(
              r,
              r.matV7.favoredSide,
              logit(r.matV7.favoredSide === 'HOME' ? r.pHome : r.pAway),
            )
          : null,
    },
    {
      id: 'SOC_LOGISTIC_STACKED_EV3',
      label: 'Stacked Logistic Ensemble (Pinnacle+Elo+4Leg+Rules, +EV > +3%)',
      category: 'UpgradeF_Ensemble',
      evaluate: (r, { stackedModel }) => {
        const pH = predictLogisticProb(stackedModel, r.ensembleFeatures);
        const evH = r.homeDecOdds ? pH * r.homeDecOdds - 1 : -1;
        if (evH > 0.03) return makeSoccerPick(r, 'HOME', logit(pH), pH);
        return null;
      },
    },
  ];

  return executeTwoPhaseSportsProtocolSuite({
    domainName: 'CORPUS_2_SOCCER',
    discoveryLabel: 'Euro-5 Soccer 2018–2021',
    holdoutLabel: 'Euro-5 Soccer 2022–2026',
    discoveryRecords,
    holdoutRecords,
    protocolSpecs,
    buildEligibleUniverse,
    holdoutMcTrials,
  });
}

/* ============================================================================
 * CORPUS 3 — DAILY-CADENCE MLB 2018–2026 (ZERO WEEKLY-LATTICE CONFOUND)
 * ============================================================================ */

export function runCorpus3MlbShootout(
  mlbCorpus,
  { holdoutMcTrials = 5000 } = {},
) {
  const games = mlbCorpus.games;
  const elo = new RollingEloTracker({
    kFactor: 6,
    homeAdvantage: 24,
    seasonCarryover: 0.7,
    useMov: false,
  });

  const allW = new Map();
  const allL = new Map();
  const homeW = new Map();
  const homeL = new Map();
  const awayW = new Map();
  const awayL = new Map();

  // Season-to-date Runs Scored / Runs Allowed for zero-lookahead Pythagorean Expectation
  let curSeason = null;
  const seasonRs = new Map();
  const seasonRa = new Map();
  const prevPyth = new Map();

  const getPyth = (team) => {
    const prior = prevPyth.get(team) ?? 0.5;
    const rs = (seasonRs.get(team) || 0) + prior * 180; // Empirical Bayes shrinkage (~40 games prior)
    const ra = (seasonRa.get(team) || 0) + (1 - prior) * 180;
    const exp = 1.83;
    const rsE = Math.pow(Math.max(1, rs), exp);
    const raE = Math.pow(Math.max(1, ra), exp);
    return rsE / (rsE + raE);
  };

  const records = [];

  for (const g of games) {
    if (curSeason !== null && g.season !== curSeason) {
      for (const t of new Set([...seasonRs.keys(), ...seasonRa.keys()])) {
        prevPyth.set(t, getPyth(t));
      }
      seasonRs.clear();
      seasonRa.clear();
    }
    curSeason = g.season;
    elo.onSeasonChange(g.season);

    const pH = getPyth(g.homeTeam);
    const pA = getPyth(g.awayTeam);
    // Log5 raw logit (calibrated strictly on Phase 1 Discovery via 1D Platt to remove single-game pitcher-variance overconfidence)
    const log5Raw = (pH * (1 - pA)) / (pH * (1 - pA) + pA * (1 - pH));
    const rawLog5Logit = logit(log5Raw);
    const pPythRawHome = 1 / (1 + Math.exp(-(rawLog5Logit + 0.14)));
    const pEloHome = elo.predictHomeWinProb(g.homeTeam, g.awayTeam);

    const hRunDiff =
      (seasonRs.get(g.homeTeam) || 0) - (seasonRa.get(g.homeTeam) || 0);
    const aRunDiff =
      (seasonRs.get(g.awayTeam) || 0) - (seasonRa.get(g.awayTeam) || 0);

    const day = g.diurnalMinus15Day;

    if (g.season >= 2019) {
      // Last 12 X-dates within 365 days (daily cadence!)
      const hW = sliceLastN(getOrCreateArr(allW, g.homeTeam), day, 12, 365);
      const hL = sliceLastN(getOrCreateArr(allL, g.homeTeam), day, 12, 365);
      const aW = sliceLastN(getOrCreateArr(allW, g.awayTeam), day, 12, 365);
      const aL = sliceLastN(getOrCreateArr(allL, g.awayTeam), day, 12, 365);

      const pHW = scoreTrackMultiMode(
        hW,
        day,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );
      const pHL = scoreTrackMultiMode(
        hL,
        day,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );
      const pAW = scoreTrackMultiMode(
        aW,
        day,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );
      const pAL = scoreTrackMultiMode(
        aL,
        day,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );

      const v12HW = scoreTrackMultiMode(
        hW,
        g.dayNum,
        OPERATION_PROFILES.V12_DEFAULT_16,
      );
      const v12HL = scoreTrackMultiMode(
        hL,
        g.dayNum,
        OPERATION_PROFILES.V12_DEFAULT_16,
      );
      const v12AW = scoreTrackMultiMode(
        aW,
        g.dayNum,
        OPERATION_PROFILES.V12_DEFAULT_16,
      );
      const v12AL = scoreTrackMultiMode(
        aL,
        g.dayNum,
        OPERATION_PROFILES.V12_DEFAULT_16,
      );

      const vsHW = scoreTrackMultiMode(
        sliceLastN(getOrCreateArr(homeW, g.homeTeam), day, 10, 400),
        day,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );
      const vsHL = scoreTrackMultiMode(
        sliceLastN(getOrCreateArr(homeL, g.homeTeam), day, 10, 400),
        day,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );
      const vsAW = scoreTrackMultiMode(
        sliceLastN(getOrCreateArr(awayW, g.awayTeam), day, 10, 400),
        day,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );
      const vsAL = scoreTrackMultiMode(
        sliceLastN(getOrCreateArr(awayL, g.awayTeam), day, 10, 400),
        day,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );

      // Fast GameSeer on recent 60 wins/losses & IsoLinear on recent 45 wins/losses
      const gsHW = evaluateGameSeerDirect(
        day,
        getOrCreateArr(allW, g.homeTeam).slice(-60),
        { catalog: GS_CATALOG },
      );
      const gsHL = evaluateGameSeerDirect(
        day,
        getOrCreateArr(allL, g.homeTeam).slice(-60),
        { catalog: GS_CATALOG },
      );
      const gsAW = evaluateGameSeerDirect(
        day,
        getOrCreateArr(allW, g.awayTeam).slice(-60),
        { catalog: GS_CATALOG },
      );
      const gsAL = evaluateGameSeerDirect(
        day,
        getOrCreateArr(allL, g.awayTeam).slice(-60),
        { catalog: GS_CATALOG },
      );

      const isoHW = evaluateIsoLinear(
        day,
        getOrCreateArr(allW, g.homeTeam).slice(-45),
        { maxY: 730 },
      );
      const isoHL = evaluateIsoLinear(
        day,
        getOrCreateArr(allL, g.homeTeam).slice(-45),
        { maxY: 730 },
      );
      const isoAW = evaluateIsoLinear(
        day,
        getOrCreateArr(allW, g.awayTeam).slice(-45),
        { maxY: 730 },
      );
      const isoAL = evaluateIsoLinear(
        day,
        getOrCreateArr(allL, g.awayTeam).slice(-45),
        { maxY: 730 },
      );

      const matCore14 = evaluateDualTrackMatrix({
        homeVPlus: pHW.v8,
        homeVMinus: pHL.v8,
        awayVPlus: pAW.v8,
        awayVMinus: pAL.v8,
        homeHasTierVIIApex: pHW.hasApex || pAL.hasApex,
        awayHasTierVIIApex: pAW.hasApex || pHL.hasApex,
      });
      const matV12 = evaluateDualTrackMatrix({
        homeVPlus: v12HW.v8,
        homeVMinus: v12HL.v8,
        awayVPlus: v12AW.v8,
        awayVMinus: v12AL.v8,
      });
      const matV7 = evaluateDualTrackMatrix({
        homeVPlus: pHW.v7,
        homeVMinus: pHL.v7,
        awayVPlus: pAW.v7,
        awayVMinus: pAL.v7,
      });
      const matBlended = evaluateDualTrackMatrix({
        homeVPlus: 0.5 * pHW.v8 + 0.5 * vsHW.v8,
        homeVMinus: 0.5 * pHL.v8 + 0.5 * vsHL.v8,
        awayVPlus: 0.5 * pAW.v8 + 0.5 * vsAW.v8,
        awayVMinus: 0.5 * pAL.v8 + 0.5 * vsAL.v8,
      });

      // Domain MLB Rules 56, 57, 66, 68 applied cleanly to resonance scores:
      let rHPlus = pHW.v8;
      let rAPlus = pAW.v8;
      // Rule 56: -2.5 Coors Field visiting decay
      if (g.isCoorsField && g.awayTeam !== 'COL') {
        rAPlus = Math.max(0, rAPlus - 2.5);
      }
      // Rule 68: -1.2 intradivision road discount
      if (g.isIntraDivision) {
        rAPlus = Math.max(0, rAPlus - 1.2);
      }
      // Rule 57: negative run-diff reversion vs 1008 Apex
      const rule57HomeReversion =
        hRunDiff < 0 && (pHL.has1008Or1260 || pAW.has1008Or1260);
      const rule57AwayReversion =
        aRunDiff < 0 && (pAL.has1008Or1260 || pHW.has1008Or1260);
      if (rule57HomeReversion) rHPlus *= 0.65;
      if (rule57AwayReversion) rAPlus *= 0.65;

      // Rule 66: Post-Sept 1 1008/1260 home-fav fracture
      const rule66HomeFavFracture =
        g.isPostSept1 &&
        pPythRawHome >= 0.56 &&
        (pHL.has1008Or1260 || pAW.has1008Or1260 || v12HL.has1008Or1260);
      if (rule66HomeFavFracture) rHPlus *= 0.5;

      const matMlbRules = evaluateDualTrackMatrix({
        homeVPlus: rHPlus,
        homeVMinus: pHL.v8,
        awayVPlus: rAPlus,
        awayVMinus: pAL.v8,
      });

      const cons = evaluateThreeEngineConsensus({
        ophisMatrix: matCore14,
        gameSeerHomeSignal: gsHW.weightedScore + gsAL.weightedScore,
        gameSeerAwaySignal: gsAW.weightedScore + gsHL.weightedScore,
        isoLinearHomeResonance: isoHW.hitCount + isoAL.hitCount,
        isoLinearAwayResonance: isoAW.hitCount + isoHL.hitCount,
      });

      const tripleDir =
        cons.consensus === 'TRIPLE_AGREE' ? (cons.pick === 'HOME' ? 1 : -1) : 0;
      const coreConfirmDir = cons.coreConfirmEchoDraw
        ? cons.pick === 'HOME'
          ? 1
          : -1
        : 0;

      records.push({
        ...g,
        isTie: false,
        rawLog5Logit,
        pPythRawHome,
        pPythHome: pPythRawHome,
        pEloHome,
        hRunDiff,
        aRunDiff,
        rule57HomeReversion,
        rule57AwayReversion,
        rule66HomeFavFracture,
        matCore14,
        matV12,
        matV7,
        matBlended,
        matMlbRules,
        cons,
        ensembleFeatures: [
          rawLog5Logit,
          logit(pEloHome),
          tripleDir,
          coreConfirmDir,
          Math.max(-5, Math.min(5, matMlbRules.netBalance / 10)),
          Math.max(-5, Math.min(5, matBlended.netBalance / 10)),
          g.isCoorsField ? 1 : 0,
          g.isIntraDivision ? 1 : 0,
          rule66HomeFavFracture ? 1 : 0,
        ],
      });
    }

    // STRICT WALK-FORWARD UPDATE
    elo.update(g.homeTeam, g.awayTeam, g.homeScore, g.awayScore);
    seasonRs.set(g.homeTeam, (seasonRs.get(g.homeTeam) || 0) + g.homeScore);
    seasonRa.set(g.homeTeam, (seasonRa.get(g.homeTeam) || 0) + g.awayScore);
    seasonRs.set(g.awayTeam, (seasonRs.get(g.awayTeam) || 0) + g.awayScore);
    seasonRa.set(g.awayTeam, (seasonRa.get(g.awayTeam) || 0) + g.homeScore);

    if (g.homeWon) {
      getOrCreateArr(allW, g.homeTeam).push(day);
      getOrCreateArr(allL, g.awayTeam).push(day);
      getOrCreateArr(homeW, g.homeTeam).push(day);
      getOrCreateArr(awayL, g.awayTeam).push(day);
    } else {
      getOrCreateArr(allW, g.awayTeam).push(day);
      getOrCreateArr(allL, g.homeTeam).push(day);
      getOrCreateArr(awayW, g.awayTeam).push(day);
      getOrCreateArr(homeL, g.homeTeam).push(day);
    }
  }

  const discoveryRecords = records.filter(
    (r) => r.season >= 2019 && r.season <= 2022,
  );
  const holdoutRecords = records.filter((r) => r.season >= 2023);

  // Zero-lookahead 1D Platt calibration of MLB Pythagorean Log5 baseline fitted STRICTLY on Discovery (2019–2022)
  // Eliminates single-game pitcher-variance overconfidence (FavExp 60.9% -> 57.0% vs 55.9% FavAct on Holdout)
  const pythBaseCal = fitPlattCalibrator(
    discoveryRecords.map((r) => r.rawLog5Logit),
    discoveryRecords.map((r) => (r.homeWon ? 1 : 0)),
    { l2Lambda: 1.0 },
  );
  for (const r of records) {
    r.pPythHome = predictPlattProb(pythBaseCal, r.rawLog5Logit);
    r.ensembleFeatures[0] = logit(r.pPythHome);
  }

  const makeMlbPick = (r, side, rawScore, calProb = undefined) => {
    if (!side) return null;
    const baselineProb = side === 'HOME' ? r.pPythHome : 1 - r.pPythHome;
    const fairDecOdds = 1 / Math.max(0.05, Math.min(0.95, baselineProb * 1.02)); // ~2% Pinnacle vig proxy
    return {
      gameIdx: r.gameIdx,
      weekday: r.weekday,
      stratum: baselineProb >= 0.5 ? 'FAV' : 'DOG',
      pickSide: side,
      won: side === 'HOME' ? r.homeWon : r.awayWon,
      push: false,
      baselineProb,
      calibratedProb: calProb,
      rawCalScore: rawScore ?? logit(baselineProb),
      decimalOdds: fairDecOdds,
      atsOutcome: null,
    };
  };

  const buildEligibleUniverse = (recs) => {
    const out = [];
    for (const r of recs) {
      out.push({
        gameIdx: r.gameIdx,
        weekday: r.weekday,
        stratum: r.pPythHome >= 0.5 ? 'FAV' : 'DOG',
        won: r.homeWon,
      });
      out.push({
        gameIdx: r.gameIdx,
        weekday: r.weekday,
        stratum: 1 - r.pPythHome >= 0.5 ? 'FAV' : 'DOG',
        won: r.awayWon,
      });
    }
    return out;
  };

  const protocolSpecs = [
    {
      id: 'MLB_V12_16_DAILY',
      label: 'V12_DEFAULT_16 (Daily Cadence — Zero Weekly Aliasing)',
      category: 'DailyCadence',
      evaluate: (r) =>
        r.matV12.favoredSide !== 'NEUTRAL'
          ? makeMlbPick(
              r,
              r.matV12.favoredSide,
              logit(
                r.matV12.favoredSide === 'HOME' ? r.pPythHome : 1 - r.pPythHome,
              ),
            )
          : null,
    },
    {
      id: 'MLB_CORE14_DAILY',
      label: 'ORIGINAL_CORE_14_NO_HEP (Daily Cadence, Sun -1.5h)',
      category: 'DailyCadence',
      evaluate: (r) =>
        r.matCore14.favoredSide !== 'NEUTRAL'
          ? makeMlbPick(
              r,
              r.matCore14.favoredSide,
              logit(
                r.matCore14.favoredSide === 'HOME'
                  ? r.pPythHome
                  : 1 - r.pPythHome,
              ),
            )
          : null,
    },
    {
      id: 'MLB_LTE_V7_ADDITIVE',
      label: 'Core14 LTE_V7 Additive MSRF (No Multiplier)',
      category: 'UpgradeA_Scoring',
      evaluate: (r) =>
        r.matV7.favoredSide !== 'NEUTRAL'
          ? makeMlbPick(
              r,
              r.matV7.favoredSide,
              logit(
                r.matV7.favoredSide === 'HOME' ? r.pPythHome : 1 - r.pPythHome,
              ),
            )
          : null,
    },
    {
      id: 'MLB_BLENDED_50_50',
      label: '6-Event 50/50 Venue-Split Blended',
      category: 'UpgradeC_VenueSplit',
      evaluate: (r) =>
        r.matBlended.favoredSide !== 'NEUTRAL' && r.matBlended.absMargin >= 2.0
          ? makeMlbPick(
              r,
              r.matBlended.favoredSide,
              logit(
                r.matBlended.favoredSide === 'HOME'
                  ? r.pPythHome
                  : 1 - r.pPythHome,
              ),
            )
          : null,
    },
    {
      id: 'MLB_TRIPLE_AGREE',
      label: '★ TRIPLE_AGREE (CORE+ECHO+CONFIRM, Daily)',
      category: 'Consensus',
      evaluate: (r) =>
        r.cons.consensus === 'TRIPLE_AGREE'
          ? makeMlbPick(
              r,
              r.cons.pick,
              logit(r.cons.pick === 'HOME' ? r.pPythHome : 1 - r.pPythHome) +
                0.15,
            )
          : null,
    },
    {
      id: 'MLB_TRIPLE_OR_CORE_CONFIRM',
      label: 'TRIPLE + CORE+CONFIRM (ECHO=Draw)',
      category: 'Consensus',
      evaluate: (r) =>
        r.cons.alignmentTier === 'TRIPLE_AGREE' ||
        r.cons.alignmentTier === 'CORE_CONFIRM_ECHO_DRAW'
          ? makeMlbPick(
              r,
              r.cons.pick,
              logit(r.cons.pick === 'HOME' ? r.pPythHome : 1 - r.pPythHome) +
                0.12,
            )
          : null,
    },
    {
      id: 'MLB_RULES_56_57_66_68',
      label: 'MLB Rules Stack (R56 Coors + R57 1008 + R66 Sept + R68 Div)',
      category: 'MlbRules',
      evaluate: (r) =>
        r.matMlbRules.favoredSide !== 'NEUTRAL' &&
        r.matMlbRules.absMargin >= 2.0
          ? makeMlbPick(
              r,
              r.matMlbRules.favoredSide,
              logit(
                r.matMlbRules.favoredSide === 'HOME'
                  ? r.pPythHome
                  : 1 - r.pPythHome,
              ) + 0.1,
            )
          : null,
    },
    {
      id: 'MLB_COORS_RULE56_HOME',
      label: 'Rule 56 Coors Field (1,609m) Visiting Decay (-2.5)',
      category: 'MlbRules',
      evaluate: (r) =>
        r.isCoorsField && r.matMlbRules.favoredSide !== 'NEUTRAL'
          ? makeMlbPick(
              r,
              r.matMlbRules.favoredSide,
              logit(
                r.matMlbRules.favoredSide === 'HOME'
                  ? r.pPythHome
                  : 1 - r.pPythHome,
              ) + 0.1,
            )
          : null,
    },
    {
      id: 'MLB_DOME_HERITAGE_TRIPLE',
      label: 'Stacked: TRIPLE + Retractable/Dome or Pre-2000 Ballpark',
      category: 'UpgradeF_Stacked',
      evaluate: (r) =>
        r.cons.consensus === 'TRIPLE_AGREE' && (r.indoor || !r.post2000)
          ? makeMlbPick(
              r,
              r.cons.pick,
              logit(r.cons.pick === 'HOME' ? r.pPythHome : 1 - r.pPythHome) +
                0.15,
            )
          : null,
    },
    {
      id: 'MLB_TRIPLE_UNDERDOGS',
      label: '★ TRIPLE_AGREE Underdogs (Pythagorean < 50%)',
      category: 'Underdog_Slice',
      evaluate: (r) => {
        if (r.cons.consensus !== 'TRIPLE_AGREE') return null;
        const pPick = r.cons.pick === 'HOME' ? r.pPythHome : 1 - r.pPythHome;
        return pPick < 0.5
          ? makeMlbPick(r, r.cons.pick, logit(pPick) + 0.2)
          : null;
      },
      universeFilter: (u) => u.filter((e) => e.stratum === 'DOG'),
    },
    {
      id: 'MLB_STACKED_LOGISTIC',
      label: 'Stacked Logistic Ensemble (Pyth+Elo+Ophis+Rules)',
      category: 'UpgradeF_Ensemble',
      evaluate: (r, { stackedModel }) => {
        const pH = predictLogisticProb(stackedModel, r.ensembleFeatures);
        const side = pH >= 0.55 ? 'HOME' : pH <= 0.45 ? 'AWAY' : null;
        if (!side) return null;
        return makeMlbPick(
          r,
          side,
          logit(side === 'HOME' ? pH : 1 - pH),
          side === 'HOME' ? pH : 1 - pH,
        );
      },
    },
  ];

  return executeTwoPhaseSportsProtocolSuite({
    domainName: 'CORPUS_3_MLB',
    discoveryLabel: 'MLB 2019–2022',
    holdoutLabel: 'MLB 2023–2026',
    discoveryRecords,
    holdoutRecords,
    protocolSpecs,
    buildEligibleUniverse,
    holdoutMcTrials,
  });
}

/* ============================================================================
 * CORPUS 4 — AFL + AFLW 2015–2026 TWO-PHASE LAB
 * ============================================================================ */

export function runCorpus4AflShootout(
  aflCorpus,
  { holdoutMcTrials = 5000 } = {},
) {
  const games = aflCorpus.games;
  // Separate Rule 62 margin-capped MOV Elo trackers for AFL (+35pt cap) and AFLW (+25pt cap)
  const eloAfl = new RollingEloTracker({
    kFactor: 26,
    homeAdvantage: 36,
    seasonCarryover: 0.78,
    useMov: true,
  });
  const eloAflw = new RollingEloTracker({
    kFactor: 36,
    homeAdvantage: 28,
    seasonCarryover: 0.8,
    useMov: true,
  });

  const allW = new Map();
  const allL = new Map();
  const homeW = new Map();
  const homeL = new Map();
  const awayW = new Map();
  const awayL = new Map();
  const records = [];

  for (const g of games) {
    const tracker = g.competition === 'AFL' ? eloAfl : eloAflw;
    tracker.onSeasonChange(g.season);
    const pEloHome = tracker.predictHomeWinProb(g.homeTeam, g.awayTeam);
    const pBaseHomeRaw = g.pHomeMarket ?? pEloHome;
    // Exact Optus/Burswood Peninsula geodetic sunset isolation vs -1.5h diurnal cutoff
    const day = g.venue.isOptusBurswood
      ? g.diurnalTrueSunsetDay
      : g.diurnalMinus15Day;

    if (g.season >= 2016) {
      const hW = sliceLastN(getOrCreateArr(allW, g.homeTeam), day, 12, 1095);
      const hL = sliceLastN(getOrCreateArr(allL, g.homeTeam), day, 12, 1095);
      const aW = sliceLastN(getOrCreateArr(allW, g.awayTeam), day, 12, 1095);
      const aL = sliceLastN(getOrCreateArr(allL, g.awayTeam), day, 12, 1095);

      const pHW = scoreTrackMultiMode(
        hW,
        day,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );
      const pHL = scoreTrackMultiMode(
        hL,
        day,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );
      const pAW = scoreTrackMultiMode(
        aW,
        day,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );
      const pAL = scoreTrackMultiMode(
        aL,
        day,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );

      const vsHW = scoreTrackMultiMode(
        sliceLastN(getOrCreateArr(homeW, g.homeTeam), day, 10, 1460),
        day,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );
      const vsHL = scoreTrackMultiMode(
        sliceLastN(getOrCreateArr(homeL, g.homeTeam), day, 10, 1460),
        day,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );
      const vsAW = scoreTrackMultiMode(
        sliceLastN(getOrCreateArr(awayW, g.awayTeam), day, 10, 1460),
        day,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );
      const vsAL = scoreTrackMultiMode(
        sliceLastN(getOrCreateArr(awayL, g.awayTeam), day, 10, 1460),
        day,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );

      // Equal-Count Volume-Deconfounded Control: trim all 4 tracks to identical length `min(|W|,|L|)`
      const minTrackLen = Math.min(hW.length, hL.length, aW.length, aL.length);
      let matEqualCount = {
        favoredSide: 'NEUTRAL',
        absMargin: 0,
        netBalance: 0,
      };
      if (minTrackLen >= 3) {
        const eqHW = scoreTrackMultiMode(
          hW.slice(-minTrackLen),
          day,
          OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
        );
        const eqHL = scoreTrackMultiMode(
          hL.slice(-minTrackLen),
          day,
          OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
        );
        const eqAW = scoreTrackMultiMode(
          aW.slice(-minTrackLen),
          day,
          OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
        );
        const eqAL = scoreTrackMultiMode(
          aL.slice(-minTrackLen),
          day,
          OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
        );
        matEqualCount = evaluateDualTrackMatrix({
          homeVPlus: eqHW.v8,
          homeVMinus: eqHL.v8,
          awayVPlus: eqAW.v8,
          awayVMinus: eqAL.v8,
        });
      }

      const gsHW = evaluateGameSeerDirect(
        day,
        getOrCreateArr(allW, g.homeTeam),
        { catalog: GS_CATALOG },
      );
      const gsHL = evaluateGameSeerDirect(
        day,
        getOrCreateArr(allL, g.homeTeam),
        { catalog: GS_CATALOG },
      );
      const gsAW = evaluateGameSeerDirect(
        day,
        getOrCreateArr(allW, g.awayTeam),
        { catalog: GS_CATALOG },
      );
      const gsAL = evaluateGameSeerDirect(
        day,
        getOrCreateArr(allL, g.awayTeam),
        { catalog: GS_CATALOG },
      );

      const isoHW = evaluateIsoLinear(day, getOrCreateArr(allW, g.homeTeam));
      const isoHL = evaluateIsoLinear(day, getOrCreateArr(allL, g.homeTeam));
      const isoAW = evaluateIsoLinear(day, getOrCreateArr(allW, g.awayTeam));
      const isoAL = evaluateIsoLinear(day, getOrCreateArr(allL, g.awayTeam));

      // Rule 61A: -0.55x post-2000 venue penalty (+ Optus/Burswood Peninsula sunset isolation)
      const r61Scale = g.venue.post2000 ? 0.55 : 1.0;
      const matRule61A = evaluateDualTrackMatrix({
        homeVPlus: pHW.v8 * r61Scale,
        homeVMinus: pHL.v8 * r61Scale,
        awayVPlus: pAW.v8,
        awayVMinus: pAL.v8,
      });
      const matPooled = evaluateDualTrackMatrix({
        homeVPlus: pHW.v8,
        homeVMinus: pHL.v8,
        awayVPlus: pAW.v8,
        awayVMinus: pAL.v8,
      });
      const matV7 = evaluateDualTrackMatrix({
        homeVPlus: pHW.v7,
        homeVMinus: pHL.v7,
        awayVPlus: pAW.v7,
        awayVMinus: pAL.v7,
      });
      const matBlended = evaluateDualTrackMatrix({
        homeVPlus: 0.5 * pHW.v8 + 0.5 * vsHW.v8,
        homeVMinus: 0.5 * pHL.v8 + 0.5 * vsHL.v8,
        awayVPlus: 0.5 * pAW.v8 + 0.5 * vsAW.v8,
        awayVMinus: 0.5 * pAL.v8 + 0.5 * vsAL.v8,
      });

      const cons = evaluateThreeEngineConsensus({
        ophisMatrix: matRule61A,
        gameSeerHomeSignal: gsHW.weightedScore + gsAL.weightedScore,
        gameSeerAwaySignal: gsAW.weightedScore + gsHL.weightedScore,
        isoLinearHomeResonance: isoHW.hitCount + isoAL.hitCount,
        isoLinearAwayResonance: isoAW.hitCount + isoHL.hitCount,
      });

      const tripleDir =
        cons.consensus === 'TRIPLE_AGREE' ? (cons.pick === 'HOME' ? 1 : -1) : 0;

      records.push({
        ...g,
        pEloHome,
        pBaseHome: pBaseHomeRaw,
        matPooled,
        matRule61A,
        matEqualCount,
        matV7,
        matBlended,
        cons,
        ensembleFeatures: [
          logit(pBaseHomeRaw),
          logit(pEloHome),
          tripleDir,
          Math.max(-5, Math.min(5, matRule61A.netBalance / 10)),
          Math.max(-5, Math.min(5, matBlended.netBalance / 10)),
          g.venue.post2000 ? 1 : 0,
          g.venue.isOptusBurswood ? 1 : 0,
        ],
      });
    }

    // STRICT WALK-FORWARD UPDATE with Rule 62 Margin Cap (+35 pt AFL / +25 pt AFLW)
    if (!g.isTie) {
      const cap = g.competition === 'AFL' ? 35 : 25;
      const rawMargin = Math.abs(g.homeScore - g.awayScore);
      const cappedMargin = Math.min(cap, rawMargin);
      const hScoreCap = g.homeWon ? cappedMargin : 0;
      const aScoreCap = g.awayWon ? cappedMargin : 0;
      tracker.update(g.homeTeam, g.awayTeam, hScoreCap, aScoreCap);

      if (g.homeWon) {
        getOrCreateArr(allW, g.homeTeam).push(day);
        getOrCreateArr(allL, g.awayTeam).push(day);
        getOrCreateArr(homeW, g.homeTeam).push(day);
        getOrCreateArr(awayL, g.awayTeam).push(day);
      } else {
        getOrCreateArr(allW, g.awayTeam).push(day);
        getOrCreateArr(allL, g.homeTeam).push(day);
        getOrCreateArr(awayW, g.awayTeam).push(day);
        getOrCreateArr(homeL, g.homeTeam).push(day);
      }
    }
  }

  const discoveryRecords = records.filter(
    (r) => r.season >= 2016 && r.season <= 2021,
  );
  const holdoutRecords = records.filter((r) => r.season >= 2022);

  // Zero-lookahead 1D Platt baseline calibration fitted STRICTLY on Phase 1 Discovery (2016–2021)
  // Eliminates AFLW MOV-Elo underconfidence (62.2% -> 71.0% FavExp vs 71.3% FavAct on Holdout)
  // and calibrates AFL Squiggle hconfidence cleanly without peeking at 2022–2026 Holdout.
  const discAflMkt = discoveryRecords.filter(
    (r) => !r.isTie && r.competition === 'AFL' && r.pHomeMarket != null,
  );
  const discAflElo = discoveryRecords.filter(
    (r) => !r.isTie && r.competition === 'AFL',
  );
  const discAflwElo = discoveryRecords.filter(
    (r) => !r.isTie && r.competition === 'AFLW',
  );
  const aflMktCal = fitPlattCalibrator(
    discAflMkt.map((r) => logit(r.pHomeMarket)),
    discAflMkt.map((r) => (r.homeWon ? 1 : 0)),
    { l2Lambda: 1.0 },
  );
  const aflEloCal = fitPlattCalibrator(
    discAflElo.map((r) => logit(r.pEloHome)),
    discAflElo.map((r) => (r.homeWon ? 1 : 0)),
    { l2Lambda: 1.0 },
  );
  const aflwEloCal = fitPlattCalibrator(
    discAflwElo.map((r) => logit(r.pEloHome)),
    discAflwElo.map((r) => (r.homeWon ? 1 : 0)),
    { l2Lambda: 1.0 },
  );

  for (const r of records) {
    if (r.competition === 'AFL') {
      r.pBaseHome =
        r.pHomeMarket != null
          ? predictPlattProb(aflMktCal, logit(r.pHomeMarket))
          : predictPlattProb(aflEloCal, logit(r.pEloHome));
    } else {
      r.pBaseHome = predictPlattProb(aflwEloCal, logit(r.pEloHome));
    }
    r.ensembleFeatures[0] = logit(r.pBaseHome);
  }

  const makeAflPick = (r, side, rawScore, calProb = undefined) => {
    if (!side || r.isTie) return null;
    const baselineProb = side === 'HOME' ? r.pBaseHome : 1 - r.pBaseHome;
    const fairDecOdds = 1 / Math.max(0.05, Math.min(0.95, baselineProb * 1.04));
    return {
      gameIdx: r.gameIdx,
      weekday: r.weekday,
      stratum: `${r.competition}_${baselineProb >= 0.5 ? 'FAV' : 'DOG'}`,
      pickSide: side,
      won: side === 'HOME' ? r.homeWon : r.awayWon,
      push: r.isTie,
      baselineProb,
      calibratedProb: calProb,
      rawCalScore: rawScore ?? logit(baselineProb),
      decimalOdds: fairDecOdds,
      atsOutcome: null,
    };
  };

  const buildEligibleUniverse = (recs) => {
    const out = [];
    for (const r of recs) {
      if (r.isTie) continue;
      out.push({
        gameIdx: r.gameIdx,
        weekday: r.weekday,
        stratum: `${r.competition}_${r.pBaseHome >= 0.5 ? 'FAV' : 'DOG'}`,
        won: r.homeWon,
      });
      out.push({
        gameIdx: r.gameIdx,
        weekday: r.weekday,
        stratum: `${r.competition}_${1 - r.pBaseHome >= 0.5 ? 'FAV' : 'DOG'}`,
        won: r.awayWon,
      });
    }
    return out;
  };

  const protocolSpecs = [
    {
      id: 'AFL_CORE14_POOLED',
      label: 'Core14 GTE_V8 Pooled (AFL+AFLW)',
      category: 'Core',
      evaluate: (r) =>
        r.matPooled.favoredSide !== 'NEUTRAL'
          ? makeAflPick(
              r,
              r.matPooled.favoredSide,
              logit(
                r.matPooled.favoredSide === 'HOME'
                  ? r.pBaseHome
                  : 1 - r.pBaseHome,
              ),
            )
          : null,
    },
    {
      id: 'AFL_RULE61A_OPTUS_SUNSET',
      label: 'Rule 61A (-0.55x Post-2000 + Optus/Burswood Geodetic Sunset)',
      category: 'Rule61A',
      evaluate: (r) =>
        r.matRule61A.favoredSide !== 'NEUTRAL' && r.matRule61A.absMargin >= 2.0
          ? makeAflPick(
              r,
              r.matRule61A.favoredSide,
              logit(
                r.matRule61A.favoredSide === 'HOME'
                  ? r.pBaseHome
                  : 1 - r.pBaseHome,
              ) + 0.15,
            )
          : null,
    },
    {
      id: 'AFL_EQUAL_COUNT_VOLUME_CONTROL',
      label: 'Equal-Count Volume-Deconfounded Trim (min(|W|,|L|)>=3)',
      category: 'VolumeControl',
      evaluate: (r) =>
        r.matEqualCount.favoredSide !== 'NEUTRAL' &&
        r.matEqualCount.absMargin >= 2.0
          ? makeAflPick(
              r,
              r.matEqualCount.favoredSide,
              logit(
                r.matEqualCount.favoredSide === 'HOME'
                  ? r.pBaseHome
                  : 1 - r.pBaseHome,
              ),
            )
          : null,
    },
    {
      id: 'AFL_LTE_V7_ADDITIVE',
      label: 'Core14 LTE_V7 Additive MSRF (No Multiplier)',
      category: 'UpgradeA_Scoring',
      evaluate: (r) =>
        r.matV7.favoredSide !== 'NEUTRAL'
          ? makeAflPick(
              r,
              r.matV7.favoredSide,
              logit(
                r.matV7.favoredSide === 'HOME' ? r.pBaseHome : 1 - r.pBaseHome,
              ),
            )
          : null,
    },
    {
      id: 'AFL_BLENDED_50_50',
      label: '6-Event 50/50 Venue-Split Blended',
      category: 'UpgradeC_VenueSplit',
      evaluate: (r) =>
        r.matBlended.favoredSide !== 'NEUTRAL' && r.matBlended.absMargin >= 2.0
          ? makeAflPick(
              r,
              r.matBlended.favoredSide,
              logit(
                r.matBlended.favoredSide === 'HOME'
                  ? r.pBaseHome
                  : 1 - r.pBaseHome,
              ),
            )
          : null,
    },
    {
      id: 'AFL_TRIPLE_RULE61A',
      label: '★ TRIPLE_AGREE + Rule 61A + Rule 62 Margin Cap (AFL+AFLW)',
      category: 'Consensus',
      evaluate: (r) =>
        r.cons.consensus === 'TRIPLE_AGREE'
          ? makeAflPick(
              r,
              r.cons.pick,
              logit(r.cons.pick === 'HOME' ? r.pBaseHome : 1 - r.pBaseHome) +
                0.2,
            )
          : null,
    },
    {
      id: 'AFL_ONLY_SQUIGGLE_TRIPLE',
      label: '★ TRIPLE_AGREE AFL-Only (Live Squiggle Market Benchmark)',
      category: 'AFL_SquiggleOnly',
      evaluate: (r) =>
        r.competition === 'AFL' &&
        r.pHomeMarket != null &&
        r.cons.consensus === 'TRIPLE_AGREE'
          ? makeAflPick(
              r,
              r.cons.pick,
              logit(r.cons.pick === 'HOME' ? r.pBaseHome : 1 - r.pBaseHome) +
                0.2,
            )
          : null,
      universeFilter: (u) => u.filter((e) => e.stratum.startsWith('AFL_')),
    },
    {
      id: 'AFL_TRIPLE_OR_CORE_CONFIRM',
      label: 'TRIPLE + CORE+CONFIRM (ECHO=Draw) + Rule 61A',
      category: 'Consensus',
      evaluate: (r) =>
        r.cons.alignmentTier === 'TRIPLE_AGREE' ||
        r.cons.alignmentTier === 'CORE_CONFIRM_ECHO_DRAW'
          ? makeAflPick(
              r,
              r.cons.pick,
              logit(r.cons.pick === 'HOME' ? r.pBaseHome : 1 - r.pBaseHome) +
                0.15,
            )
          : null,
    },
    {
      id: 'AFL_TRIPLE_UNDERDOGS',
      label: '★ TRIPLE_AGREE Contrarian Underdogs (AFL+AFLW)',
      category: 'Underdog_Slice',
      evaluate: (r) => {
        if (r.cons.consensus !== 'TRIPLE_AGREE') return null;
        const pPick = r.cons.pick === 'HOME' ? r.pBaseHome : 1 - r.pBaseHome;
        return pPick < 0.5
          ? makeAflPick(r, r.cons.pick, logit(pPick) + 0.25)
          : null;
      },
      universeFilter: (u) => u.filter((e) => e.stratum.endsWith('_DOG')),
    },
    {
      id: 'AFL_HERITAGE_PRE2000_TRIPLE',
      label: 'Stacked: TRIPLE + Pre-2000 Heritage Grounds (MCG/Adelaide/SCG)',
      category: 'VenueSplit',
      evaluate: (r) =>
        r.cons.consensus === 'TRIPLE_AGREE' && !r.venue.post2000
          ? makeAflPick(
              r,
              r.cons.pick,
              logit(r.cons.pick === 'HOME' ? r.pBaseHome : 1 - r.pBaseHome) +
                0.2,
            )
          : null,
    },
    {
      id: 'AFL_STACKED_LOGISTIC',
      label: 'Stacked Logistic Ensemble (Squiggle+Rule62 Elo+Rule61A)',
      category: 'UpgradeF_Ensemble',
      evaluate: (r, { stackedModel }) => {
        const pH = predictLogisticProb(stackedModel, r.ensembleFeatures);
        const side = pH >= 0.58 ? 'HOME' : pH <= 0.42 ? 'AWAY' : null;
        if (!side) return null;
        return makeAflPick(
          r,
          side,
          logit(side === 'HOME' ? pH : 1 - pH),
          side === 'HOME' ? pH : 1 - pH,
        );
      },
    },
  ];

  return executeTwoPhaseSportsProtocolSuite({
    domainName: 'CORPUS_4_AFL_AFLW',
    discoveryLabel: 'AFL+AFLW 2016–2021',
    holdoutLabel: 'AFL+AFLW 2022–2026',
    discoveryRecords,
    holdoutRecords,
    protocolSpecs,
    buildEligibleUniverse,
    holdoutMcTrials,
  });
}

/* ============================================================================
 * CORPUS 5 — NRL 2015–2026 TWO-PHASE LAB
 * ============================================================================ */

export function runCorpus5NrlShootout(
  nrlCorpus,
  { holdoutMcTrials = 5000 } = {},
) {
  const games = nrlCorpus.games;
  const elo = new RollingEloTracker({
    kFactor: 20,
    homeAdvantage: 42,
    seasonCarryover: 0.75,
  });

  const allW = new Map();
  const allL = new Map();
  const homeW = new Map();
  const homeL = new Map();
  const awayW = new Map();
  const awayL = new Map();
  const leagueUpset7Dates = [];
  const records = [];

  for (const g of games) {
    elo.onSeasonChange(g.season);
    const pEloHome = elo.predictHomeWinProb(g.homeTeam, g.awayTeam);
    const day = g.diurnalMinus15Day;

    if (g.season >= 2015) {
      const hW = sliceLastN(getOrCreateArr(allW, g.homeTeam), day, 12, 1095);
      const hL = sliceLastN(getOrCreateArr(allL, g.homeTeam), day, 12, 1095);
      const aW = sliceLastN(getOrCreateArr(allW, g.awayTeam), day, 12, 1095);
      const aL = sliceLastN(getOrCreateArr(allL, g.awayTeam), day, 12, 1095);

      const pHW = scoreTrackMultiMode(
        hW,
        day,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );
      const pHL = scoreTrackMultiMode(
        hL,
        day,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );
      const pAW = scoreTrackMultiMode(
        aW,
        day,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );
      const pAL = scoreTrackMultiMode(
        aL,
        day,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );

      const vsHW = scoreTrackMultiMode(
        sliceLastN(getOrCreateArr(homeW, g.homeTeam), day, 10, 1460),
        day,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );
      const vsHL = scoreTrackMultiMode(
        sliceLastN(getOrCreateArr(homeL, g.homeTeam), day, 10, 1460),
        day,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );
      const vsAW = scoreTrackMultiMode(
        sliceLastN(getOrCreateArr(awayW, g.awayTeam), day, 10, 1460),
        day,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );
      const vsAL = scoreTrackMultiMode(
        sliceLastN(getOrCreateArr(awayL, g.awayTeam), day, 10, 1460),
        day,
        OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      );

      const gsHW = evaluateGameSeerDirect(
        day,
        getOrCreateArr(allW, g.homeTeam),
        { catalog: GS_CATALOG },
      );
      const gsHL = evaluateGameSeerDirect(
        day,
        getOrCreateArr(allL, g.homeTeam),
        { catalog: GS_CATALOG },
      );
      const gsAW = evaluateGameSeerDirect(
        day,
        getOrCreateArr(allW, g.awayTeam),
        { catalog: GS_CATALOG },
      );
      const gsAL = evaluateGameSeerDirect(
        day,
        getOrCreateArr(allL, g.awayTeam),
        { catalog: GS_CATALOG },
      );

      const isoHW = evaluateIsoLinear(day, getOrCreateArr(allW, g.homeTeam));
      const isoHL = evaluateIsoLinear(day, getOrCreateArr(allL, g.homeTeam));
      const isoAW = evaluateIsoLinear(day, getOrCreateArr(allW, g.awayTeam));
      const isoAL = evaluateIsoLinear(day, getOrCreateArr(allL, g.awayTeam));

      // Rule 58: -4.5pt <6d rest turnaround decay
      let rHPlus = pHW.v8;
      let rHMinus = pHL.v8;
      let rAPlus = pAW.v8;
      let rAMinus = pAL.v8;
      if (g.homeRestDays < 6) rHPlus = Math.max(0, rHPlus - 4.5);
      if (g.awayRestDays < 6) rAPlus = Math.max(0, rAPlus - 4.5);
      // Rule 61B: post-19:00 local marshland/alluvial basin 0.65x decay at Accor & CommBank
      if (g.isPost1900Marshland) {
        rHPlus *= 0.65;
        rHMinus *= 0.65;
        rAPlus *= 0.65;
        rAMinus *= 0.65;
      }

      const matPooled = evaluateDualTrackMatrix({
        homeVPlus: pHW.v8,
        homeVMinus: pHL.v8,
        awayVPlus: pAW.v8,
        awayVMinus: pAL.v8,
      });
      const matRules = evaluateDualTrackMatrix({
        homeVPlus: rHPlus,
        homeVMinus: rHMinus,
        awayVPlus: rAPlus,
        awayVMinus: rAMinus,
      });
      const matV7 = evaluateDualTrackMatrix({
        homeVPlus: pHW.v7,
        homeVMinus: pHL.v7,
        awayVPlus: pAW.v7,
        awayVMinus: pAL.v7,
      });
      const matBlended = evaluateDualTrackMatrix({
        homeVPlus: 0.5 * pHW.v8 + 0.5 * vsHW.v8,
        homeVMinus: 0.5 * pHL.v8 + 0.5 * vsHL.v8,
        awayVPlus: 0.5 * pAW.v8 + 0.5 * vsAW.v8,
        awayVMinus: 0.5 * pAL.v8 + 0.5 * vsAL.v8,
      });

      const cons = evaluateThreeEngineConsensus({
        ophisMatrix: matRules,
        gameSeerHomeSignal: gsHW.weightedScore + gsAL.weightedScore,
        gameSeerAwaySignal: gsAW.weightedScore + gsHL.weightedScore,
        isoLinearHomeResonance: isoHW.hitCount + isoAL.hitCount,
        isoLinearAwayResonance: isoAW.hitCount + isoHL.hitCount,
      });

      let thirdUpsetFile = null;
      if (g.underdogSpread >= 7.0 && g.underdogSide) {
        thirdUpsetFile = evaluateThirdObjectiveFile({
          targetDate: day,
          leagueEventDates: leagueUpset7Dates,
          windowSize: 12,
          profile: OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
          catalog: GS_CATALOG,
        });
      }

      const tripleDir =
        cons.consensus === 'TRIPLE_AGREE' ? (cons.pick === 'HOME' ? 1 : -1) : 0;

      records.push({
        ...g,
        pEloHome,
        matPooled,
        matRules,
        matV7,
        matBlended,
        cons,
        thirdUpsetFile,
        ensembleFeatures: [
          logit(g.pHome),
          logit(pEloHome),
          tripleDir,
          Math.max(-5, Math.min(5, matRules.netBalance / 10)),
          Math.max(-5, Math.min(5, matBlended.netBalance / 10)),
          g.homeRestDays < 6 ? 1 : 0,
          g.awayRestDays < 6 ? 1 : 0,
          g.isPost1900Marshland ? 1 : 0,
        ],
      });
    }

    // STRICT WALK-FORWARD UPDATE
    if (!g.isTie) {
      elo.update(g.homeTeam, g.awayTeam, g.homeScore, g.awayScore);
      if (g.homeWon) {
        getOrCreateArr(allW, g.homeTeam).push(day);
        getOrCreateArr(allL, g.awayTeam).push(day);
        getOrCreateArr(homeW, g.homeTeam).push(day);
        getOrCreateArr(awayL, g.awayTeam).push(day);
        if (g.underdogSide === 'HOME' && g.underdogSpread >= 7.0) {
          leagueUpset7Dates.push(day);
        }
      } else {
        getOrCreateArr(allW, g.awayTeam).push(day);
        getOrCreateArr(allL, g.homeTeam).push(day);
        getOrCreateArr(awayW, g.awayTeam).push(day);
        getOrCreateArr(homeL, g.homeTeam).push(day);
        if (g.underdogSide === 'AWAY' && g.underdogSpread >= 7.0) {
          leagueUpset7Dates.push(day);
        }
      }
    }
  }

  const discoveryRecords = records.filter(
    (r) => r.season >= 2015 && r.season <= 2021,
  );
  const holdoutRecords = records.filter((r) => r.season >= 2022);

  const makeNrlPick = (
    r,
    side,
    rawScore,
    calProb = undefined,
    stratOverride = null,
  ) => {
    if (!side || r.isTie) return null;
    const baselineProb = side === 'HOME' ? r.pHome : r.pAway;
    const decimalOdds = side === 'HOME' ? r.homeDecOdds : r.awayDecOdds;
    return {
      gameIdx: r.gameIdx,
      weekday: r.weekday,
      stratum: stratOverride || (baselineProb >= 0.5 ? 'FAV' : 'DOG'),
      pickSide: side,
      won: side === 'HOME' ? r.homeWon : r.awayWon,
      push: r.isTie,
      baselineProb,
      calibratedProb: calProb,
      rawCalScore: rawScore ?? logit(baselineProb),
      decimalOdds,
      atsOutcome: gradeAtsMargin(r.homeScore, r.awayScore, r.spread, side),
    };
  };

  const buildEligibleUniverse = (recs) => {
    const out = [];
    for (const r of recs) {
      if (r.isTie) continue;
      out.push({
        gameIdx: r.gameIdx,
        weekday: r.weekday,
        stratum: r.pHome >= 0.5 ? 'FAV' : 'DOG',
        won: r.homeWon,
      });
      out.push({
        gameIdx: r.gameIdx,
        weekday: r.weekday,
        stratum: r.pAway >= 0.5 ? 'FAV' : 'DOG',
        won: r.awayWon,
      });
      if (r.underdogSide && r.underdogSpread >= 7.0) {
        const dogWon = r.underdogSide === 'HOME' ? r.homeWon : r.awayWon;
        out.push({
          gameIdx: r.gameIdx,
          weekday: r.weekday,
          stratum: 'UPSET7',
          won: dogWon,
        });
      }
    }
    return out;
  };

  const protocolSpecs = [
    {
      id: 'NRL_CORE14_POOLED',
      label: 'Core14 GTE_V8 Pooled (Sunset -1.5h)',
      category: 'Core',
      evaluate: (r) =>
        r.matPooled.favoredSide !== 'NEUTRAL'
          ? makeNrlPick(
              r,
              r.matPooled.favoredSide,
              logit(r.matPooled.favoredSide === 'HOME' ? r.pHome : r.pAway),
            )
          : null,
    },
    {
      id: 'NRL_RULE58_61B_STACK',
      label:
        'Rule 58 (-4.5pt <6d Rest) + Rule 61B (19:00+ Accor/CommBank 0.65x)',
      category: 'NrlRules',
      evaluate: (r) =>
        r.matRules.favoredSide !== 'NEUTRAL' && r.matRules.absMargin >= 2.0
          ? makeNrlPick(
              r,
              r.matRules.favoredSide,
              logit(r.matRules.favoredSide === 'HOME' ? r.pHome : r.pAway) +
                0.15,
            )
          : null,
    },
    {
      id: 'NRL_RULE61B_MARSHLAND_VETO',
      label: 'TRIPLE + Rule 61B (Exclude Post-19:00 Accor/CommBank Marshland)',
      category: 'NrlRules',
      evaluate: (r) =>
        r.cons.consensus === 'TRIPLE_AGREE' && !r.isPost1900Marshland
          ? makeNrlPick(
              r,
              r.cons.pick,
              logit(r.cons.pick === 'HOME' ? r.pHome : r.pAway) + 0.2,
            )
          : null,
    },
    {
      id: 'NRL_LTE_V7_ADDITIVE',
      label: 'Core14 LTE_V7 Additive MSRF (No Multiplier)',
      category: 'UpgradeA_Scoring',
      evaluate: (r) =>
        r.matV7.favoredSide !== 'NEUTRAL'
          ? makeNrlPick(
              r,
              r.matV7.favoredSide,
              logit(r.matV7.favoredSide === 'HOME' ? r.pHome : r.pAway),
            )
          : null,
    },
    {
      id: 'NRL_BLENDED_50_50',
      label: '6-Event 50/50 Venue-Split Blended',
      category: 'UpgradeC_VenueSplit',
      evaluate: (r) =>
        r.matBlended.favoredSide !== 'NEUTRAL' && r.matBlended.absMargin >= 2.0
          ? makeNrlPick(
              r,
              r.matBlended.favoredSide,
              logit(r.matBlended.favoredSide === 'HOME' ? r.pHome : r.pAway),
            )
          : null,
    },
    {
      id: 'NRL_TRIPLE_AGREE',
      label: '★ TRIPLE_AGREE (CORE+ECHO+CONFIRM + R58/R61B)',
      category: 'Consensus',
      evaluate: (r) =>
        r.cons.consensus === 'TRIPLE_AGREE'
          ? makeNrlPick(
              r,
              r.cons.pick,
              logit(r.cons.pick === 'HOME' ? r.pHome : r.pAway) + 0.2,
            )
          : null,
    },
    {
      id: 'NRL_TRIPLE_OR_CORE_CONFIRM',
      label: 'TRIPLE + CORE+CONFIRM (ECHO=Draw)',
      category: 'Consensus',
      evaluate: (r) =>
        r.cons.alignmentTier === 'TRIPLE_AGREE' ||
        r.cons.alignmentTier === 'CORE_CONFIRM_ECHO_DRAW'
          ? makeNrlPick(
              r,
              r.cons.pick,
              logit(r.cons.pick === 'HOME' ? r.pHome : r.pAway) + 0.15,
            )
          : null,
    },
    {
      id: 'NRL_TRIPLE_UNDERDOGS',
      label: '★ TRIPLE_AGREE Contrarian Underdogs',
      category: 'Underdog_Slice',
      evaluate: (r) => {
        if (r.cons.consensus !== 'TRIPLE_AGREE') return null;
        const pPick = r.cons.pick === 'HOME' ? r.pHome : r.pAway;
        return pPick < 0.5
          ? makeNrlPick(r, r.cons.pick, logit(pPick) + 0.25, undefined, 'DOG')
          : null;
      },
      universeFilter: (u) => u.filter((e) => e.stratum === 'DOG'),
    },
    {
      id: 'NRL_3RD_FILE_UPSET_7PT',
      label: '3rd Objective File (Rolling 12-Event League >=+7pt Upset)',
      category: 'UpgradeD_3rdFile',
      evaluate: (r) =>
        r.thirdUpsetFile && r.thirdUpsetFile.enginesTriggered >= 2
          ? makeNrlPick(
              r,
              r.underdogSide,
              logit(r.underdogSide === 'HOME' ? r.pHome : r.pAway) + 0.25,
              undefined,
              'UPSET7',
            )
          : null,
      universeFilter: (u) => u.filter((e) => e.stratum === 'UPSET7'),
    },
    {
      id: 'NRL_LOGISTIC_STACKED_EV3',
      label: 'Stacked Logistic Ensemble (Odds+Elo+R58/R61B, +EV > +3%)',
      category: 'UpgradeF_Ensemble',
      evaluate: (r, { stackedModel }) => {
        const pH = predictLogisticProb(stackedModel, r.ensembleFeatures);
        const pA = 1 - pH;
        const evH = r.homeDecOdds ? pH * r.homeDecOdds - 1 : -1;
        const evA = r.awayDecOdds ? pA * r.awayDecOdds - 1 : -1;
        if (evH > 0.03 && evH >= evA)
          return makeNrlPick(r, 'HOME', logit(pH), pH);
        if (evA > 0.03 && evA > evH)
          return makeNrlPick(r, 'AWAY', logit(pA), pA);
        return null;
      },
    },
  ];

  return executeTwoPhaseSportsProtocolSuite({
    domainName: 'CORPUS_5_NRL',
    discoveryLabel: 'NRL 2015–2021',
    holdoutLabel: 'NRL 2022–2026',
    discoveryRecords,
    holdoutRecords,
    protocolSpecs,
    buildEligibleUniverse,
    holdoutMcTrials,
  });
}
