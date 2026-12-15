/**
 * Stage 2.2 — Sports Dual-Hawkes (Track 3) & Opening-to-Closing Line Value
 * Microstructure (Track 5) Two-Phase Discovery -> Locked Holdout Labs.
 *
 * Track 3 (`TRACK_3_SPORTS_HAWKES`):
 *   - Stacks strictly causal `O(1)` recursive `SportsDualHawkesTracker`
 *     (`λ_momentum` fast/med `1/14d, 1/42d`; `λ_strain` short-rest `< 6d`,
 *     multi-timezone travel, defensive workload) onto Stage 2.1's `★ TRIPLE_AGREE`
 *     and `CORE+CONFIRM (ECHO=Draw)` across `NFL`, `AFL/AFLW`, `Euro-5 Soccer`,
 *     `NRL`, plus `MlbPitcherHawkesTracker` (`probablePitcher.id`) on `MLB`.
 *   - Discovery (`pre-2022`, MLB `pre-2023`) -> Freeze Top `m = 5` ->
 *     Locked Holdout (`2022–2026`, MLB `2023–2026`) with exact Poisson-Binomial `p`,
 *     `5,000`-trial Same-Weekday Stratified MC `p`, and `BH-FDR q (m = 5)`.
 *
 * Track 5 (`TRACK_5_SPORTS_CLV`):
 *   - Paired Opening vs Closing Odds across `Euro-5 Soccer` (`2019–2026`),
 *     `AFL` (`afl.xlsx`, `2016–2023`), and `NRL` (`nrl.xlsx`, `2015–2026`).
 *   - Strictly pre-opening causal signals (`< Opening Odds timestamp`) evaluated
 *     on Opening-Odds Flat `$100` ROI%, `0.25x Kelly` Opening ROI%, Mean
 *     Continuous `CLV_prob%` & `CLV_fairEV%`, `% Beating Closing Line`, paired
 *     one-sided `t`-test, Wilcoxon signed-rank, `5,000`-trial sign-flip
 *     permutation `p`, Stratum-Demeaned Excess CLV, and `BH-FDR q (m = 5)`.
 *
 * Strictly isolated inside `server/oliv/backtest/`.
 */
import {
  DIURNAL_CUTOFF_MODES,
  OPERATION_PROFILES,
  SCORING_SYSTEMS,
  runOphisProjection,
} from '../ophis/ophisEngine.mjs';
import { loadGameSeer285Catalog } from '../ophis/gameSeerEngine.mjs';
import {
  evaluateDualTrackMatrix,
  evaluateFourLegModel,
  evaluateGameSeerDualTrack,
  evaluateIsoLinear,
  evaluateThirdObjectiveFile,
  evaluateThreeEngineConsensus,
} from '../ophis/isoLinearUpset4Leg.mjs';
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
  MlbPitcherHawkesTracker,
  SportsDualHawkesTracker,
} from '../ophis/hawkesPointProcess.mjs';
import {
  computeBetClv,
  gradeClvProtocol,
} from '../ophis/clvMicrostructure.mjs';
import {
  benjaminiHochbergFDR,
  exactPoissonBinomialUpperTailP,
  runSameWeekdayMonteCarlo,
} from './stats.mjs';

const GS_CATALOG = loadGameSeer285Catalog();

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

function getOrCreateArr(map, key) {
  let a = map.get(key);
  if (!a) {
    a = [];
    map.set(key, a);
  }
  return a;
}

function scoreTrackFast(
  dates,
  targetDay,
  profile = OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
) {
  if (dates.length < 2) return 0;
  const res = runOphisProjection({
    dates,
    profile,
    scoringSystem: SCORING_SYSTEMS.GTE_V8,
    targetDayNumbers: new Set([targetDay]),
  });
  return res.processed[0]?.score ?? 0;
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

function computeThreeEngineOnHistories({
  homeWins,
  homeLosses,
  awayWins,
  awayLosses,
  targetDay,
  profile = OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
  homeBonus = 0,
  awayBonus = 0,
  netMultiplier = 1.0,
  isoMaxDates = 60,
  isoMaxY = 2559,
}) {
  const hW = sliceLastN(homeWins, targetDay, 12);
  const hL = sliceLastN(homeLosses, targetDay, 12);
  const aW = sliceLastN(awayWins, targetDay, 12);
  const aL = sliceLastN(awayLosses, targetDay, 12);

  const rawCore = evaluateDualTrackMatrix({
    homeVPlus: scoreTrackFast(hW, targetDay, profile),
    homeVMinus: scoreTrackFast(hL, targetDay, profile),
    awayVPlus: scoreTrackFast(aW, targetDay, profile),
    awayVMinus: scoreTrackFast(aL, targetDay, profile),
  });
  const adjHomeSig = Math.max(
    0,
    (rawCore.homeSignal + homeBonus) * netMultiplier,
  );
  const adjAwaySig = Math.max(
    0,
    (rawCore.awaySignal + awayBonus) * netMultiplier,
  );
  const adjCore = {
    ...rawCore,
    homeSignal: adjHomeSig,
    awaySignal: adjAwaySig,
    favoredSide:
      adjHomeSig > adjAwaySig + 0.01
        ? 'HOME'
        : adjAwaySig > adjHomeSig + 0.01
          ? 'AWAY'
          : 'NEUTRAL',
  };

  const echo = evaluateGameSeerDualTrack(
    targetDay,
    {
      homeWins: homeWins.slice(-isoMaxDates),
      homeLosses: homeLosses.slice(-isoMaxDates),
      awayWins: awayWins.slice(-isoMaxDates),
      awayLosses: awayLosses.slice(-isoMaxDates),
    },
    GS_CATALOG,
  );

  // IsoLinear rolling pairwise resonance capped to Stage 2.1 window
  const isoHW = evaluateIsoLinear(targetDay, homeWins.slice(-isoMaxDates), {
    maxY: isoMaxY,
  });
  const isoHL = evaluateIsoLinear(targetDay, homeLosses.slice(-isoMaxDates), {
    maxY: isoMaxY,
  });
  const isoAW = evaluateIsoLinear(targetDay, awayWins.slice(-isoMaxDates), {
    maxY: isoMaxY,
  });
  const isoAL = evaluateIsoLinear(targetDay, awayLosses.slice(-isoMaxDates), {
    maxY: isoMaxY,
  });
  const isoHomeRes = isoHW.hitCount + isoAL.hitCount;
  const isoAwayRes = isoAW.hitCount + isoHL.hitCount;

  const consensus = evaluateThreeEngineConsensus({
    ophisMatrix: adjCore,
    gameSeerHomeSignal: echo.homeSignal,
    gameSeerAwaySignal: echo.awaySignal,
    isoLinearHomeResonance: isoHomeRes,
    isoLinearAwayResonance: isoAwayRes,
  });

  const isTriple = consensus.consensus === 'TRIPLE_AGREE';
  const isCoreConfirmEchoDraw = Boolean(consensus.coreConfirmEchoDraw);
  const alignedPick =
    isTriple || isCoreConfirmEchoDraw ? consensus.pick : 'DRAW';

  return {
    coreNetDiff: adjHomeSig - adjAwaySig,
    corePick: adjCore.favoredSide === 'NEUTRAL' ? 'DRAW' : adjCore.favoredSide,
    echoPick:
      consensus.votes.echo === 'NEUTRAL' ? 'DRAW' : consensus.votes.echo,
    echoNetDiff: echo.homeSignal - echo.awaySignal,
    confirmPick:
      consensus.votes.confirm === 'NEUTRAL' ? 'DRAW' : consensus.votes.confirm,
    confirmNetDiff: isoHomeRes - isoAwayRes,
    tripleAgree: isTriple,
    triplePick: isTriple ? consensus.pick : 'DRAW',
    coreConfirmEchoDraw: isCoreConfirmEchoDraw,
    alignedPick,
  };
}

function gradeSportsArm({
  picks,
  eligibleUniverse,
  mcTrials = 1000,
  mcSeed = 22301,
  minEvKelly = 0.02,
}) {
  const active = picks.filter((p) => !p.push);
  const n = active.length;
  if (n < 5) {
    return {
      n,
      wins: 0,
      winPct: 0,
      expectedWins: 0,
      expectedWinPct: 0,
      edgePct: 0,
      exactVigFreeP: 1.0,
      mcMeanWins: 0,
      mcPValue: 1.0,
      atsWinPct: 0,
      atsTotal: 0,
      flatMlRoiPct: 0,
      kellyCount: 0,
      kellyRoiPct: 0,
      kellyEv0RoiPct: 0,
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
  const port = computeKellyPortfolio(active, {
    kellyFraction: 0.25,
    maxUnits: 3.0,
    minEv: minEvKelly,
  });
  const portEv0 =
    port.kellyCount === 0
      ? computeKellyPortfolio(active, {
          kellyFraction: 0.25,
          maxUnits: 3.0,
          minEv: 0.0,
        })
      : port;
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
    atsTotal: port.atsTotal,
    atsWinPct: port.atsWinPct,
    atsRoiPct: port.atsRoiPct,
    flatMlRoiPct: port.flatMlRoiPct,
    kellyCount: port.kellyCount,
    kellyRoiPct: port.kellyRoiPct,
    kellyEv0RoiPct: portEv0.kellyRoiPct,
    brierSkillScore: bss.brierSkillScore,
  };
}

function buildEligibleUniverse(rows, sportTag) {
  const out = [];
  for (const r of rows) {
    if (r.isTie) continue;
    const hStratum = `${sportTag}:${r.pHomeBase >= 0.53 ? 'FAV' : r.pHomeBase <= 0.47 ? 'DOG' : 'PK'}`;
    const aStratum = `${sportTag}:${r.pAwayBase >= 0.53 ? 'FAV' : r.pAwayBase <= 0.47 ? 'DOG' : 'PK'}`;
    out.push({
      gameIdx: r.gameIdx,
      weekday: r.weekday,
      stratum: hStratum,
      won: r.homeWon,
    });
    out.push({
      gameIdx: r.gameIdx,
      weekday: r.weekday,
      stratum: aStratum,
      won: r.awayWon,
    });
    if (r.isThreeWay) {
      out.push({
        gameIdx: r.gameIdx,
        weekday: r.weekday,
        stratum: `${sportTag}:DRAW`,
        won: r.isDraw,
      });
    }
  }
  return out;
}

function makePickFromRow(row, pickSide, sportTag, calibratedProbHome = null) {
  if (pickSide !== 'HOME' && pickSide !== 'AWAY' && pickSide !== 'DRAW') {
    return null;
  }
  if (!row.isThreeWay && row.isTie) return null;

  const won =
    pickSide === 'HOME'
      ? row.homeWon
      : pickSide === 'AWAY'
        ? row.awayWon
        : row.isDraw;
  const baselineProb =
    pickSide === 'HOME'
      ? row.pHomeBase
      : pickSide === 'AWAY'
        ? row.pAwayBase
        : row.pDrawBase;
  const calProb =
    calibratedProbHome !== null
      ? pickSide === 'HOME'
        ? calibratedProbHome
        : pickSide === 'AWAY'
          ? 1 - calibratedProbHome
          : row.pDrawBase
      : baselineProb;
  const decimalOdds =
    pickSide === 'HOME'
      ? row.homeDecOdds
      : pickSide === 'AWAY'
        ? row.awayDecOdds
        : row.drawDecOdds;
  const stratum =
    pickSide === 'DRAW'
      ? `${sportTag}:DRAW`
      : `${sportTag}:${baselineProb >= 0.53 ? 'FAV' : baselineProb <= 0.47 ? 'DOG' : 'PK'}`;

  return {
    gameIdx: row.gameIdx,
    weekday: row.weekday,
    stratum,
    pickSide,
    won,
    push: false,
    baselineProb,
    calibratedProb: calProb,
    decimalOdds,
    atsOutcome:
      pickSide === 'HOME' || pickSide === 'AWAY'
        ? gradeAtsMargin(row.homeScore, row.awayScore, row.spread, pickSide)
        : null,
  };
}

/* ============================================================================
 * SPORT WALK-FORWARD FEATURE EXTRACTORS (WITH DUAL-HAWKES & MLB PITCHERS)
 * ============================================================================ */

function extractNflHawkesRows(nflCorpus) {
  const wins = new Map();
  const losses = new Map();
  const elo = new RollingEloTracker({
    kFactor: 20,
    homeAdvantage: 48,
    seasonCarryover: 0.75,
    useMov: true,
  });
  const hawkes = new SportsDualHawkesTracker({
    marginScale: 7,
    highConcedeScale: 28,
    strainWeight: 0.35,
    shortRestThresholdDays: 6,
  });

  const rows = [];
  for (const g of nflCorpus.games) {
    elo.onSeasonChange(g.season);
    const targetDay = g.diurnalDays[DIURNAL_CUTOFF_MODES.MINUS_1_5H];
    const hW = getOrCreateArr(wins, g.homeTeam);
    const hL = getOrCreateArr(losses, g.homeTeam);
    const aW = getOrCreateArr(wins, g.awayTeam);
    const aL = getOrCreateArr(losses, g.awayTeam);

    const pEloHome = elo.predictHomeWinProb(g.homeTeam, g.awayTeam);
    const hk = hawkes.getMatchupFeatures(g.homeTeam, g.awayTeam, g.dayNum, {
      homeRestDays: g.homeRestDays,
      awayRestDays: g.awayRestDays,
      awayTzShiftHours: g.awayTzShiftHours,
    });

    if (g.season >= 2015) {
      const te = computeThreeEngineOnHistories({
        homeWins: hW,
        homeLosses: hL,
        awayWins: aW,
        awayLosses: aL,
        targetDay,
      });
      rows.push({
        sport: 'NFL',
        gameIdx: g.gameIdx,
        season: g.season,
        isHoldout: g.season >= 2022,
        weekday: g.weekday,
        homeScore: g.homeScore,
        awayScore: g.awayScore,
        isTie: g.isTie,
        homeWon: g.homeWon,
        awayWon: g.awayWon,
        isDraw: false,
        isThreeWay: false,
        spread: g.spread,
        pHomeBase: g.pHome,
        pAwayBase: g.pAway,
        pDrawBase: 0,
        pEloHome,
        homeDecOdds: g.homeDecOdds,
        awayDecOdds: g.awayDecOdds,
        drawDecOdds: null,
        ...te,
        hawkes: hk,
        features: [
          logit(g.pHome),
          logit(pEloHome),
          te.coreNetDiff,
          te.echoNetDiff,
          te.confirmNetDiff,
          hk.deltaMomentum,
          hk.strainAdvantageHome,
          hk.netHawkesDiff,
          g.circadian3TzTravel ? 1 : 0,
        ],
      });
    }

    if (!g.isTie) {
      if (g.homeWon) {
        hW.push(targetDay);
        aL.push(targetDay);
      } else {
        aW.push(targetDay);
        hL.push(targetDay);
      }
    }
    elo.update(g.homeTeam, g.awayTeam, g.homeScore, g.awayScore);
    hawkes.recordMatch({
      homeTeam: g.homeTeam,
      awayTeam: g.awayTeam,
      dayNum: g.dayNum,
      homeScore: g.homeScore,
      awayScore: g.awayScore,
      homeRestDays: g.homeRestDays,
      awayRestDays: g.awayRestDays,
      awayTzShiftHours: g.awayTzShiftHours,
    });
  }
  return rows;
}

function extractAflAflwHawkesRows(aflCorpus) {
  const wins = new Map();
  const losses = new Map();
  const eloAfl = new RollingEloTracker({
    kFactor: 22,
    homeAdvantage: 36,
    seasonCarryover: 0.72,
    useMov: true,
  });
  const eloAflw = new RollingEloTracker({
    kFactor: 24,
    homeAdvantage: 28,
    seasonCarryover: 0.7,
    useMov: true,
  });
  const hawkes = new SportsDualHawkesTracker({
    marginScale: 24,
    highConcedeScale: 95,
    strainWeight: 0.4, // AFL squad-strain / short-rest injury cascade weight
    shortRestThresholdDays: 6,
  });

  const rawRows = [];
  for (const g of aflCorpus.games) {
    const isAflw = g.competition === 'AFLW';
    const elo = isAflw ? eloAflw : eloAfl;
    elo.onSeasonChange(g.season);

    // Rule 61A: Optus/Burswood uses true sunset; post-2000 grounds dampen Ophis net by 0.55x
    const targetDay = g.venue.isOptusBurswood
      ? g.diurnalTrueSunsetDay
      : g.diurnalMinus15Day;
    const hW = getOrCreateArr(wins, g.homeTeam);
    const hL = getOrCreateArr(losses, g.homeTeam);
    const aW = getOrCreateArr(wins, g.awayTeam);
    const aL = getOrCreateArr(losses, g.awayTeam);

    const pEloHome = elo.predictHomeWinProb(g.homeTeam, g.awayTeam);
    // Estimate Perth/Interstate travel circadian shift for WA grounds
    const travelTz = g.venue.isOptusBurswood ? 2.5 : 0;
    const hk = hawkes.getMatchupFeatures(g.homeTeam, g.awayTeam, g.dayNum, {
      awayTzShiftHours: travelTz,
    });

    if (g.season >= 2016) {
      const te = computeThreeEngineOnHistories({
        homeWins: hW,
        homeLosses: hL,
        awayWins: aW,
        awayLosses: aL,
        targetDay,
        netMultiplier: g.venue.post2000 ? 0.55 : 1.0,
      });
      rawRows.push({
        sport: 'AFL_AFLW',
        competition: g.competition,
        gameIdx: g.gameIdx,
        season: g.season,
        isHoldout: g.season >= 2022,
        weekday: g.weekday,
        homeScore: g.homeScore,
        awayScore: g.awayScore,
        isTie: g.isTie,
        homeWon: g.homeWon,
        awayWon: g.awayWon,
        isDraw: false,
        isThreeWay: false,
        spread: 0,
        rawBaseProbHome: g.pHomeMarket ?? pEloHome,
        hasMarketProb: g.pHomeMarket !== null,
        pEloHome,
        ...te,
        hawkes: hk,
        post2000: g.venue.post2000,
      });
    }

    if (!g.isTie) {
      if (g.homeWon) {
        hW.push(targetDay);
        aL.push(targetDay);
      } else {
        aW.push(targetDay);
        hL.push(targetDay);
      }
    }
    // Rule 62 MOV cap (+35pt AFL / +25pt AFLW) prevents blowout noise from distorting Elo
    const cap = isAflw ? 25 : 35;
    const diff = g.homeScore - g.awayScore;
    const cappedH = diff > 0 ? Math.min(diff, cap) : 0;
    const cappedA = diff < 0 ? Math.min(-diff, cap) : 0;
    elo.update(g.homeTeam, g.awayTeam, cappedH, cappedA);
    hawkes.recordMatch({
      homeTeam: g.homeTeam,
      awayTeam: g.awayTeam,
      dayNum: g.dayNum,
      homeScore: g.homeScore,
      awayScore: g.awayScore,
      awayTzShiftHours: travelTz,
    });
  }

  // Stage 2.1 Epistemic Audit Safeguard: Fit separate Discovery-only 1D Platt baseline calibrator
  // for AFLW (and non-market AFL) so Elo underconfidence never manufactures artificial edge!
  const aflwDisc = rawRows.filter(
    (r) => !r.isHoldout && !r.isTie && r.competition === 'AFLW',
  );
  const aflwPlatt = fitPlattCalibrator(
    aflwDisc.map((r) => r.rawBaseProbHome),
    aflwDisc.map((r) => (r.homeWon ? 1 : 0)),
  );

  return rawRows.map((r) => {
    const pHomeBase =
      r.competition === 'AFLW'
        ? predictPlattProb(aflwPlatt, r.rawBaseProbHome)
        : r.rawBaseProbHome;
    const pAwayBase = 1 - pHomeBase;
    const vig = 1.05;
    return {
      ...r,
      pHomeBase,
      pAwayBase,
      pDrawBase: 0,
      homeDecOdds: 1 / (pHomeBase * vig),
      awayDecOdds: 1 / (pAwayBase * vig),
      drawDecOdds: null,
      features: [
        logit(pHomeBase),
        logit(r.pEloHome),
        r.coreNetDiff,
        r.echoNetDiff,
        r.confirmNetDiff,
        r.hawkes.deltaMomentum,
        r.hawkes.strainAdvantageHome,
        r.hawkes.netHawkesDiff,
      ],
    };
  });
}

function extractSoccerHawkesRows(soccerCorpus) {
  const wins = new Map();
  const losses = new Map();
  const leagueDraws = new Map();
  const elo = new RollingEloTracker({
    kFactor: 18,
    homeAdvantage: 55,
    seasonCarryover: 0.78,
    useMov: true,
  });
  const hawkes = new SportsDualHawkesTracker({
    marginScale: 1.5,
    highConcedeScale: 3.0,
    strainWeight: 0.35,
    shortRestThresholdDays: 5, // Midweek European/cup fixture congestion (<5d rest)
  });

  const rows = [];
  for (const m of soccerCorpus.matches) {
    elo.onSeasonChange(m.season);
    const targetDay = m.diurnalMinus15Day;
    const hW = getOrCreateArr(wins, m.homeTeam);
    const hL = getOrCreateArr(losses, m.homeTeam);
    const aW = getOrCreateArr(wins, m.awayTeam);
    const aL = getOrCreateArr(losses, m.awayTeam);
    const drawsHist = getOrCreateArr(leagueDraws, m.league);

    const pEloHome = elo.predictHomeWinProb(m.homeTeam, m.awayTeam);
    const hk = hawkes.getMatchupFeatures(m.homeTeam, m.awayTeam, m.dayNum);

    if (m.season >= 2019) {
      const te = computeThreeEngineOnHistories({
        homeWins: hW,
        homeLosses: hL,
        awayWins: aW,
        awayLosses: aL,
        targetDay,
      });
      const fourLeg = evaluateFourLegModel({
        targetDate: targetDay,
        homeWins: hW.slice(-60),
        homeLosses: hL.slice(-60),
        awayWins: aW.slice(-60),
        awayLosses: aL.slice(-60),
      });
      const thirdDraw = evaluateThirdObjectiveFile({
        targetDate: targetDay,
        leagueEventDates: drawsHist,
        windowSize: 12,
        profile: OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
        catalog: GS_CATALOG,
      });

      rows.push({
        sport: 'SOCCER',
        league: m.league,
        gameIdx: m.gameIdx,
        season: m.season,
        isHoldout: m.season >= 2022,
        weekday: m.weekday,
        homeScore: m.homeScore,
        awayScore: m.awayScore,
        isTie: m.isDraw,
        homeWon: m.homeWon,
        awayWon: m.awayWon,
        isDraw: m.isDraw,
        isThreeWay: true,
        spread: 0,
        pHomeBase: m.pHome,
        pAwayBase: m.pAway,
        pDrawBase: m.pDraw,
        pEloHome,
        homeDecOdds: m.homeDecOdds,
        awayDecOdds: m.awayDecOdds,
        drawDecOdds: m.drawDecOdds,
        openOddsVec: m.openOddsVec,
        closeOddsVec: m.closeOddsVec,
        pHomeOpen: m.pHomeOpen,
        pDrawOpen: m.pDrawOpen,
        pAwayOpen: m.pAwayOpen,
        hasPairedOpenClose: m.hasPairedOpenClose,
        ...te,
        fourLegCombined: fourLeg.combined ?? 0,
        fourLegPick:
          fourLeg.side === 'HOME' || fourLeg.side === 'AWAY'
            ? fourLeg.side
            : 'DRAW',
        thirdDrawActive: thirdDraw.enginesTriggered >= 2,
        hawkes: hk,
        features: [
          logit(m.pHome),
          logit(pEloHome),
          te.coreNetDiff,
          fourLeg.combined ?? 0,
          hk.deltaMomentum,
          hk.strainAdvantageHome,
          hk.netHawkesDiff,
        ],
      });
    }

    if (m.homeWon) {
      hW.push(targetDay);
      aL.push(targetDay);
    } else if (m.awayWon) {
      aW.push(targetDay);
      hL.push(targetDay);
    } else {
      drawsHist.push(targetDay);
    }
    elo.update(m.homeTeam, m.awayTeam, m.homeScore, m.awayScore);
    hawkes.recordMatch({
      homeTeam: m.homeTeam,
      awayTeam: m.awayTeam,
      dayNum: m.dayNum,
      homeScore: m.homeScore,
      awayScore: m.awayScore,
    });
  }
  return rows;
}

function extractNrlHawkesRows(nrlCorpus) {
  const wins = new Map();
  const losses = new Map();
  const elo = new RollingEloTracker({
    kFactor: 20,
    homeAdvantage: 42,
    seasonCarryover: 0.72,
    useMov: true,
  });
  const hawkes = new SportsDualHawkesTracker({
    marginScale: 8,
    highConcedeScale: 26,
    strainWeight: 0.4,
    shortRestThresholdDays: 6, // Rule 58 NRL <6d turnaround fatigue
  });

  const rows = [];
  for (const g of nrlCorpus.games) {
    elo.onSeasonChange(g.season);
    const targetDay = g.diurnalMinus15Day;
    const hW = getOrCreateArr(wins, g.homeTeam);
    const hL = getOrCreateArr(losses, g.homeTeam);
    const aW = getOrCreateArr(wins, g.awayTeam);
    const aL = getOrCreateArr(losses, g.awayTeam);

    const pEloHome = elo.predictHomeWinProb(g.homeTeam, g.awayTeam);
    const hk = hawkes.getMatchupFeatures(g.homeTeam, g.awayTeam, g.dayNum, {
      homeRestDays: g.homeRestDays,
      awayRestDays: g.awayRestDays,
    });

    if (g.season >= 2015) {
      // Rule 58 (<6d rest penalty) + Rule 61B (post-19:00 Accor/CommBank marshland 0.65x)
      const homeRestPen = g.homeRestDays < 6 ? -1.5 : 0;
      const awayRestPen = g.awayRestDays < 6 ? -1.5 : 0;
      const te = computeThreeEngineOnHistories({
        homeWins: hW,
        homeLosses: hL,
        awayWins: aW,
        awayLosses: aL,
        targetDay,
        homeBonus: homeRestPen,
        awayBonus: awayRestPen,
        netMultiplier: g.isPost1900Marshland ? 0.65 : 1.0,
      });

      rows.push({
        sport: 'NRL',
        gameIdx: g.gameIdx,
        season: g.season,
        isHoldout: g.season >= 2022,
        weekday: g.weekday,
        homeScore: g.homeScore,
        awayScore: g.awayScore,
        isTie: g.isTie,
        homeWon: g.homeWon,
        awayWon: g.awayWon,
        isDraw: false,
        isThreeWay: false,
        spread: g.spreadClose ?? g.spread ?? 0,
        pHomeBase: g.pHomeClose ?? g.pHome ?? 0.5,
        pAwayBase: g.pAwayClose ?? g.pAway ?? 0.5,
        pDrawBase: 0,
        pEloHome,
        homeDecOdds: g.homeDecOdds,
        awayDecOdds: g.awayDecOdds,
        drawDecOdds: null,
        openOddsVec: g.openOddsVec,
        closeOddsVec: g.closeOddsVec,
        pHomeOpen: g.pHomeOpen,
        pAwayOpen: g.pAwayOpen,
        hasPairedOpenClose: g.hasPairedOpenClose,
        isPost1900Marshland: g.isPost1900Marshland,
        homeRestDays: g.homeRestDays,
        awayRestDays: g.awayRestDays,
        ...te,
        hawkes: hk,
        features: [
          logit(g.pHomeClose ?? g.pHome ?? 0.5),
          logit(pEloHome),
          te.coreNetDiff,
          te.echoNetDiff,
          te.confirmNetDiff,
          hk.deltaMomentum,
          hk.strainAdvantageHome,
          hk.netHawkesDiff,
          g.homeRestDays < 6 ? -1 : g.awayRestDays < 6 ? 1 : 0,
        ],
      });
    }

    if (!g.isTie) {
      if (g.homeWon) {
        hW.push(targetDay);
        aL.push(targetDay);
      } else {
        aW.push(targetDay);
        hL.push(targetDay);
      }
    }
    elo.update(g.homeTeam, g.awayTeam, g.homeScore, g.awayScore);
    hawkes.recordMatch({
      homeTeam: g.homeTeam,
      awayTeam: g.awayTeam,
      dayNum: g.dayNum,
      homeScore: g.homeScore,
      awayScore: g.awayScore,
      homeRestDays: g.homeRestDays,
      awayRestDays: g.awayRestDays,
    });
  }
  return rows;
}

function extractMlbPitcherHawkesRows(mlbCorpus) {
  const wins = new Map();
  const losses = new Map();
  const seasonRuns = new Map();
  const elo = new RollingEloTracker({
    kFactor: 8,
    homeAdvantage: 24,
    seasonCarryover: 0.65,
    useMov: true,
  });
  const teamHawkes = new SportsDualHawkesTracker({
    marginScale: 2.5,
    highConcedeScale: 7.0,
    strainWeight: 0.3,
    momentumBetas: [1 / 10, 1 / 30],
    strainBetas: [1 / 7, 1 / 21],
    shortRestThresholdDays: 2, // Back-to-back / doubleheader baseball fatigue
  });
  const pitcherHawkes = new MlbPitcherHawkesTracker();

  const getRunsRec = (season, team) => {
    const k = `${season}:${team}`;
    let r = seasonRuns.get(k);
    if (!r) {
      r = { rf: 45, ra: 45 }; // Bayesian prior 10-game league mean
      seasonRuns.set(k, r);
    }
    return r;
  };

  const rawRows = [];
  for (const g of mlbCorpus.games) {
    elo.onSeasonChange(g.season);
    const targetDay = g.diurnalMinus15Day;
    const hW = getOrCreateArr(wins, g.homeTeam);
    const hL = getOrCreateArr(losses, g.homeTeam);
    const aW = getOrCreateArr(wins, g.awayTeam);
    const aL = getOrCreateArr(losses, g.awayTeam);

    const hRuns = getRunsRec(g.season, g.homeTeam);
    const aRuns = getRunsRec(g.season, g.awayTeam);
    const pythH = hRuns.rf ** 1.83 / (hRuns.rf ** 1.83 + hRuns.ra ** 1.83);
    const pythA = aRuns.rf ** 1.83 / (aRuns.rf ** 1.83 + aRuns.ra ** 1.83);
    const log5Raw =
      (pythH * (1 - pythA)) / (pythH * (1 - pythA) + pythA * (1 - pythH));
    // Add empirical MLB ~+3.5% HFA in logit space
    const pPythRaw = 1 / (1 + Math.exp(-(logit(log5Raw) + 0.14)));
    const pEloHome = elo.predictHomeWinProb(g.homeTeam, g.awayTeam);

    const thk = teamHawkes.getMatchupFeatures(g.homeTeam, g.awayTeam, g.dayNum);
    const phk = pitcherHawkes.getMatchupFeatures(
      g.homePitcherId,
      g.awayPitcherId,
      g.dayNum,
    );

    if (g.season >= 2019) {
      const te = computeThreeEngineOnHistories({
        homeWins: hW,
        homeLosses: hL,
        awayWins: aW,
        awayLosses: aL,
        targetDay,
        awayBonus: g.isCoorsField ? -2.5 : 0, // Rule 56 Coors visiting decay
        isoMaxDates: 45,
        isoMaxY: 730,
      });
      const combinedHawkesDiff =
        0.55 * thk.netHawkesDiff + 0.45 * phk.netPitcherHawkesDiff;

      rawRows.push({
        sport: 'MLB',
        gameIdx: g.gameIdx,
        season: g.season,
        isHoldout: g.season >= 2023,
        weekday: g.weekday,
        homeScore: g.homeScore,
        awayScore: g.awayScore,
        isTie: false,
        homeWon: g.homeWon,
        awayWon: g.awayWon,
        isDraw: false,
        isThreeWay: false,
        spread: 0,
        rawPythHome: pPythRaw,
        pEloHome,
        isCoorsField: g.isCoorsField,
        ...te,
        hawkes: {
          ...thk,
          pitcher: phk,
          netHawkesDiff: combinedHawkesDiff,
        },
      });
    }

    if (g.homeWon) {
      hW.push(targetDay);
      aL.push(targetDay);
    } else {
      aW.push(targetDay);
      hL.push(targetDay);
    }
    hRuns.rf += g.homeScore;
    hRuns.ra += g.awayScore;
    aRuns.rf += g.awayScore;
    aRuns.ra += g.homeScore;
    elo.update(g.homeTeam, g.awayTeam, g.homeScore, g.awayScore);
    teamHawkes.recordMatch({
      homeTeam: g.homeTeam,
      awayTeam: g.awayTeam,
      dayNum: g.dayNum,
      homeScore: g.homeScore,
      awayScore: g.awayScore,
    });
    pitcherHawkes.recordGame({
      homePitcherId: g.homePitcherId,
      awayPitcherId: g.awayPitcherId,
      dayNum: g.dayNum,
      homeScore: g.homeScore,
      awayScore: g.awayScore,
    });
  }

  // Stage 2.1 Epistemic Audit Safeguard: 1D Platt calibration of MLB Log5 strictly on Discovery!
  const discMlb = rawRows.filter((r) => !r.isHoldout);
  const mlbPlatt = fitPlattCalibrator(
    discMlb.map((r) => r.rawPythHome),
    discMlb.map((r) => (r.homeWon ? 1 : 0)),
  );

  return rawRows.map((r) => {
    const pHomeBase = predictPlattProb(mlbPlatt, r.rawPythHome);
    const pAwayBase = 1 - pHomeBase;
    const vig = 1.04;
    return {
      ...r,
      pHomeBase,
      pAwayBase,
      pDrawBase: 0,
      homeDecOdds: 1 / (pHomeBase * vig),
      awayDecOdds: 1 / (pAwayBase * vig),
      drawDecOdds: null,
      features: [
        logit(pHomeBase),
        logit(r.pEloHome),
        r.coreNetDiff,
        r.hawkes.deltaMomentum,
        r.hawkes.strainAdvantageHome,
        r.hawkes.pitcher.deltaPitcherForm,
        r.hawkes.pitcher.pitcherStrainAdvantageHome,
        r.isCoorsField ? 1 : 0,
      ],
    };
  });
}

/* ============================================================================
 * TRACK 3 — SPORTS DUAL-HAWKES + MLB PITCHER HAWKES TWO-PHASE LAB
 * ============================================================================ */

/**
 * Extract all 5 sports rows once (reusable by Track 5 CLV for Soccer & NRL!).
 */
export function extractAllStage22SportsRows({
  nflCorpus,
  aflCorpus,
  soccerCorpus,
  nrlCorpus,
  mlbCorpus,
}) {
  return {
    nfl: extractNflHawkesRows(nflCorpus),
    afl: extractAflAflwHawkesRows(aflCorpus),
    soccer: extractSoccerHawkesRows(soccerCorpus),
    nrl: extractNrlHawkesRows(nrlCorpus),
    mlb: extractMlbPitcherHawkesRows(mlbCorpus),
  };
}

/**
 * Track 3: Sports Dual-Hawkes Momentum & Squad-Strain + MLB Pitcher Hawkes
 * stacked onto Stage 2.1 `★ TRIPLE_AGREE` and `CORE+CONFIRM` across all 5 sports
 * (Discovery pre-2022 / MLB pre-2023 -> Freeze Top `m = 5` -> Locked Holdout).
 */
export function runTrack3SportsHawkes(
  sportsRows,
  { discoveryTrials = 1000, holdoutTrials = 5000 } = {},
) {
  const bySport = {
    NFL: sportsRows.nfl,
    AFL_AFLW: sportsRows.afl,
    SOCCER: sportsRows.soccer,
    NRL: sportsRows.nrl,
    MLB: sportsRows.mlb,
  };

  // Split Discovery vs Holdout & build exact stratified universes per sport
  const discRowsBySport = {};
  const holdRowsBySport = {};
  const discUniBySport = {};
  const holdUniBySport = {};
  const logisticModelBySport = {};

  for (const [sp, rows] of Object.entries(bySport)) {
    const disc = rows.filter((r) => !r.isHoldout);
    const hold = rows.filter((r) => r.isHoldout);
    discRowsBySport[sp] = disc;
    holdRowsBySport[sp] = hold;
    discUniBySport[sp] = buildEligibleUniverse(disc, sp);
    holdUniBySport[sp] = buildEligibleUniverse(hold, sp);

    // Fit L2 Logistic Ensemble STRICTLY on Phase 1 Discovery (zero holdout tuning!)
    const trainRows = disc.filter((r) => !r.isTie);
    logisticModelBySport[sp] = fitLogisticEnsemble(
      trainRows.map((r) => r.features),
      trainRows.map((r) => (r.homeWon ? 1 : 0)),
      { l2Lambda: 3.0 },
    );
  }

  // Helper: side selection where Dual-Hawkes agrees with Ophis consensus
  const hawkesConfirmedPick = (r, basePick, minDiff = 0.0) => {
    if (basePick === 'HOME' && r.hawkes.netHawkesDiff > minDiff) return 'HOME';
    if (basePick === 'AWAY' && r.hawkes.netHawkesDiff < -minDiff) return 'AWAY';
    return null;
  };

  const strainEdgePick = (r, basePick, minStrainAdv = 0.25) => {
    if (basePick === 'HOME' && r.hawkes.strainAdvantageHome >= minStrainAdv) {
      return 'HOME';
    }
    if (basePick === 'AWAY' && r.hawkes.strainAdvantageHome <= -minStrainAdv) {
      return 'AWAY';
    }
    return null;
  };

  const makeSportSpec = ({ id, label, category, sport, pickFn }) => ({
    id,
    label,
    category,
    sport,
    run: (isHold, trials, seed) => {
      const rows = isHold ? holdRowsBySport[sport] : discRowsBySport[sport];
      const uni = isHold ? holdUniBySport[sport] : discUniBySport[sport];
      const model = logisticModelBySport[sport];
      const picks = [];
      for (const r of rows) {
        const pCalHome = predictLogisticProb(model, r.features);
        const side = pickFn(r, pCalHome);
        if (!side) continue;
        const pk = makePickFromRow(r, side, sport, pCalHome);
        if (pk) picks.push(pk);
      }
      return gradeSportsArm({
        picks,
        eligibleUniverse: uni,
        mcTrials: trials,
        mcSeed: seed,
      });
    },
  });

  const makePooledSpec = ({ id, label, category, sportsList, pickFn }) => ({
    id,
    label,
    category,
    sport: 'POOLED',
    run: (isHold, trials, seed) => {
      const picks = [];
      const uni = [];
      for (const sp of sportsList) {
        const rows = isHold ? holdRowsBySport[sp] : discRowsBySport[sp];
        const model = logisticModelBySport[sp];
        uni.push(...(isHold ? holdUniBySport[sp] : discUniBySport[sp]));
        for (const r of rows) {
          const pCalHome = predictLogisticProb(model, r.features);
          const side = pickFn(r, pCalHome);
          if (!side) continue;
          const pk = makePickFromRow(r, side, sp, pCalHome);
          if (pk) picks.push(pk);
        }
      }
      return gradeSportsArm({
        picks,
        eligibleUniverse: uni,
        mcTrials: trials,
        mcSeed: seed,
      });
    },
  });

  const specs = [
    // NFL Dual-Hawkes Stack
    makeSportSpec({
      id: 'HK_NFL_TRIPLE_CONFIRM',
      label: 'NFL: ★ TRIPLE_AGREE + Δλ_Hawkes Confirmation',
      category: 'NFL_Hawkes',
      sport: 'NFL',
      pickFn: (r) => hawkesConfirmedPick(r, r.triplePick, 0.0),
    }),
    makeSportSpec({
      id: 'HK_NFL_ALIGNED_CONFIRM',
      label: 'NFL: TRIPLE + CORE+CONFIRM (ECHO=Draw) + Δλ_Hawkes',
      category: 'NFL_Hawkes',
      sport: 'NFL',
      pickFn: (r) => hawkesConfirmedPick(r, r.alignedPick, 0.0),
    }),
    makeSportSpec({
      id: 'HK_NFL_TRIPLE_DOGS_HAWKES',
      label: 'NFL: ★ TRIPLE_AGREE Contrarian Underdogs + Δλ_Hawkes',
      category: 'NFL_Hawkes',
      sport: 'NFL',
      pickFn: (r) => {
        const s = hawkesConfirmedPick(r, r.triplePick, -0.15);
        if (s === 'HOME' && r.pHomeBase < 0.48) return 'HOME';
        if (s === 'AWAY' && r.pAwayBase < 0.48) return 'AWAY';
        return null;
      },
    }),
    makeSportSpec({
      id: 'HK_NFL_LOGISTIC_EV3',
      label:
        'NFL: Stacked Hawkes Logistic Ensemble (Mkt+Elo+Ophis+Δλ_Hawkes, +EV>3%)',
      category: 'NFL_Hawkes',
      sport: 'NFL',
      pickFn: (r, pCalH) => {
        const evH = r.homeDecOdds ? pCalH * r.homeDecOdds - 1 : -1;
        const evA = r.awayDecOdds ? (1 - pCalH) * r.awayDecOdds - 1 : -1;
        if (evH > 0.03 && evH >= evA) return 'HOME';
        if (evA > 0.03 && evA > evH) return 'AWAY';
        return null;
      },
    }),

    // AFL/AFLW Dual-Hawkes + Squad-Strain Injury Cascade Stack
    makeSportSpec({
      id: 'HK_AFL_TRIPLE_CONFIRM',
      label: 'AFL/W: ★ TRIPLE_AGREE + Rule 61A/62 + Δλ_Hawkes Confirmation',
      category: 'AFL_Hawkes',
      sport: 'AFL_AFLW',
      pickFn: (r) => hawkesConfirmedPick(r, r.triplePick, 0.0),
    }),
    makeSportSpec({
      id: 'HK_AFL_ALIGNED_CONFIRM',
      label: 'AFL/W: TRIPLE + CORE+CONFIRM (ECHO=Draw) + Rule 61A + Δλ_Hawkes',
      category: 'AFL_Hawkes',
      sport: 'AFL_AFLW',
      pickFn: (r) => hawkesConfirmedPick(r, r.alignedPick, 0.0),
    }),
    makeSportSpec({
      id: 'HK_AFL_STRAIN_CASCADE',
      label:
        'AFL/W: TRIPLE/CORE+CONFIRM + Hawkes Squad-Strain Advantage (>=0.20)',
      category: 'AFL_Hawkes',
      sport: 'AFL_AFLW',
      pickFn: (r) => strainEdgePick(r, r.alignedPick, 0.2),
    }),
    makeSportSpec({
      id: 'HK_AFL_TRIPLE_DOGS_HAWKES',
      label: 'AFL/W: ★ TRIPLE_AGREE Contrarian Underdogs + Δλ_Hawkes',
      category: 'AFL_Hawkes',
      sport: 'AFL_AFLW',
      pickFn: (r) => {
        const s = hawkesConfirmedPick(r, r.triplePick, -0.2);
        if (s === 'HOME' && r.pHomeBase < 0.48) return 'HOME';
        if (s === 'AWAY' && r.pAwayBase < 0.48) return 'AWAY';
        return null;
      },
    }),

    // Euro-5 Soccer Dual-Hawkes Stack
    makeSportSpec({
      id: 'HK_SOCCER_ALIGNED_CONFIRM',
      label: 'Euro-5: TRIPLE + CORE+CONFIRM + Δλ_Hawkes Confirmation',
      category: 'Soccer_Hawkes',
      sport: 'SOCCER',
      pickFn: (r) => hawkesConfirmedPick(r, r.alignedPick, 0.15),
    }),
    makeSportSpec({
      id: 'HK_SOCCER_4LEG_HAWKES',
      label: 'Euro-5: 4-Leg High (|Combined|>2.5) + Δλ_Hawkes Confirmation',
      category: 'Soccer_Hawkes',
      sport: 'SOCCER',
      pickFn: (r) =>
        Math.abs(r.fourLegCombined) > 2.5
          ? hawkesConfirmedPick(r, r.fourLegPick, 0.1)
          : null,
    }),
    makeSportSpec({
      id: 'HK_SOCCER_CORE_CONFIRM_ECHODRAW_HAWKES',
      label: 'Euro-5: CORE+CONFIRM (ECHO=Draw) + Δλ_Hawkes Confirmation',
      category: 'Soccer_Hawkes',
      sport: 'SOCCER',
      pickFn: (r) =>
        r.coreConfirmEchoDraw ? hawkesConfirmedPick(r, r.corePick, 0.0) : null,
    }),

    // NRL Dual-Hawkes + Short-Rest Strain Stack
    makeSportSpec({
      id: 'HK_NRL_ALIGNED_CONFIRM',
      label: 'NRL: TRIPLE/CORE+CONFIRM + R58/61B + Δλ_Hawkes Confirmation',
      category: 'NRL_Hawkes',
      sport: 'NRL',
      pickFn: (r) => hawkesConfirmedPick(r, r.alignedPick, 0.0),
    }),
    makeSportSpec({
      id: 'HK_NRL_STRAIN_EDGE',
      label:
        'NRL: Core/Consensus + Hawkes Short-Rest Squad-Strain Edge (>=0.30)',
      category: 'NRL_Hawkes',
      sport: 'NRL',
      pickFn: (r) => strainEdgePick(r, r.corePick, 0.3),
    }),
    makeSportSpec({
      id: 'HK_NRL_LOGISTIC_EV3',
      label:
        'NRL: Stacked Hawkes Logistic Ensemble (Odds+Elo+R58/61B+Δλ_Hawkes, +EV>3%)',
      category: 'NRL_Hawkes',
      sport: 'NRL',
      pickFn: (r, pCalH) => {
        const evH = r.homeDecOdds ? pCalH * r.homeDecOdds - 1 : -1;
        const evA = r.awayDecOdds ? (1 - pCalH) * r.awayDecOdds - 1 : -1;
        if (evH > 0.03 && evH >= evA) return 'HOME';
        if (evA > 0.03 && evA > evH) return 'AWAY';
        return null;
      },
    }),

    // MLB Team + Starting Pitcher (`probablePitcher`) Dual-Hawkes Stack
    makeSportSpec({
      id: 'HK_MLB_ALIGNED_TEAM_PITCHER',
      label: 'MLB: TRIPLE/CORE+CONFIRM + Team & Starting-Pitcher Hawkes',
      category: 'MLB_PitcherHawkes',
      sport: 'MLB',
      pickFn: (r) => hawkesConfirmedPick(r, r.alignedPick, 0.15),
    }),
    makeSportSpec({
      id: 'HK_MLB_PITCHER_REST_MISMATCH',
      label: 'MLB: Core/Consensus + Starting-Pitcher Form/Rest Hawkes Edge',
      category: 'MLB_PitcherHawkes',
      sport: 'MLB',
      pickFn: (r) => {
        const pd = r.hawkes.pitcher.netPitcherHawkesDiff;
        if (r.corePick === 'HOME' && pd > 0.35) return 'HOME';
        if (r.corePick === 'AWAY' && pd < -0.35) return 'AWAY';
        return null;
      },
    }),
    makeSportSpec({
      id: 'HK_MLB_LOGISTIC_PITCHER_HAWKES',
      label:
        'MLB: Stacked Logistic (CalPyth+Elo+Ophis+Team & Pitcher Hawkes, p>54%)',
      category: 'MLB_PitcherHawkes',
      sport: 'MLB',
      pickFn: (r, pCalH) => {
        if (pCalH > 0.54) return 'HOME';
        if (1 - pCalH > 0.54) return 'AWAY';
        return null;
      },
    }),

    // Cross-Sport Pooled Dual-Hawkes Consensus
    makePooledSpec({
      id: 'HK_POOLED_4SPORTS_TRIPLE_HAWKES',
      label: 'Pooled (NFL+AFL/W+Euro5+NRL): ★ TRIPLE_AGREE + Δλ_Hawkes',
      category: 'Pooled_Hawkes',
      sportsList: ['NFL', 'AFL_AFLW', 'SOCCER', 'NRL'],
      pickFn: (r) => hawkesConfirmedPick(r, r.triplePick, 0.1),
    }),
    makePooledSpec({
      id: 'HK_POOLED_5SPORTS_ALIGNED_HAWKES',
      label:
        'Pooled (All 5 Sports incl. MLB Pitchers): TRIPLE/CORE+CONFIRM + Δλ_Hawkes',
      category: 'Pooled_Hawkes',
      sportsList: ['NFL', 'AFL_AFLW', 'SOCCER', 'NRL', 'MLB'],
      pickFn: (r) => hawkesConfirmedPick(r, r.alignedPick, 0.15),
    }),
  ];

  const byId = new Map(specs.map((s) => [s.id, s]));
  const discoveryCandidates = specs.map((sp, idx) => ({
    id: sp.id,
    label: sp.label,
    category: sp.category,
    sport: sp.sport,
    discovery: sp.run(false, discoveryTrials, 22310 + idx * 17),
  }));

  const discQs = benjaminiHochbergFDR(
    discoveryCandidates.map((c) => c.discovery.exactVigFreeP),
  );
  discoveryCandidates.forEach((c, i) => {
    c.discovery.fdrQ = discQs[i];
  });

  // Rank strictly on Discovery exact Poisson-Binomial p-value (requiring N >= 25 & positive edge)
  const ranked = [...discoveryCandidates].sort((a, b) => {
    const aOk = a.discovery.n >= 25 && a.discovery.edgePct > 0 ? 1 : 0;
    const bOk = b.discovery.n >= 25 && b.discovery.edgePct > 0 ? 1 : 0;
    if (bOk !== aOk) return bOk - aOk;
    if (a.discovery.exactVigFreeP !== b.discovery.exactVigFreeP) {
      return a.discovery.exactVigFreeP - b.discovery.exactVigFreeP;
    }
    return b.discovery.edgePct - a.discovery.edgePct;
  });

  const topM = 5;
  const frozenTop = ranked.slice(0, topM);
  const holdoutRows = frozenTop.map((item, idx) => ({
    rankFromDiscovery: idx + 1,
    id: item.id,
    label: item.label,
    category: item.category,
    sport: item.sport,
    discovery: item.discovery,
    holdout: byId.get(item.id).run(true, holdoutTrials, 22920 + idx * 37),
  }));

  const holdQs = benjaminiHochbergFDR(
    holdoutRows.map((h) => h.holdout.exactVigFreeP),
  );
  for (let i = 0; i < holdoutRows.length; i += 1) {
    const h = holdoutRows[i].holdout;
    h.fdrQ = holdQs[i];
    if (h.n >= 25 && h.edgePct > 0 && h.fdrQ < 0.05 && h.mcPValue < 0.05) {
      holdoutRows[i].verdict = 'VERIFIED_CORE';
    } else if (h.n >= 25 && h.edgePct > 0 && h.exactVigFreeP < 0.05) {
      holdoutRows[i].verdict = 'EXPERIMENTAL_OPT_IN';
    } else {
      holdoutRows[i].verdict = 'QUARANTINED_NOISE';
    }
  }

  return {
    trackId: 'TRACK_3_SPORTS_HAWKES',
    domain: 'SPORTS_5CORPUS_DUAL_HAWKES',
    discoveryLabel: 'Sports pre-2022 (MLB 2019–2022)',
    holdoutLabel: 'Sports 2022–2026 (MLB 2023–2026)',
    discoveryTotalArms: specs.length,
    preRegisteredM: topM,
    discoveryLeaderboard: ranked,
    holdoutLeaderboard: holdoutRows,
    diagnostics: {
      countsBySport: Object.fromEntries(
        Object.entries(bySport).map(([sp, rows]) => [
          sp,
          {
            total: rows.length,
            disc: discRowsBySport[sp].length,
            hold: holdRowsBySport[sp].length,
          },
        ]),
      ),
      mlbPitcherCoverage: sportsRows.mlb.filter(
        (r) => r.hawkes.pitcher.hasBothPitchers,
      ).length,
    },
  };
}

/* ============================================================================
 * TRACK 5 — CONTINUOUS OPENING-TO-CLOSING LINE VALUE (CLV) MICROSTRUCTURE LAB
 * ============================================================================ */

function extractAflOpenCloseRows(
  aflOpenCloseCorpus,
  { preOpenBufferDays = 18 } = {},
) {
  const wins = new Map();
  const losses = new Map();
  const elo = new RollingEloTracker({
    kFactor: 22,
    homeAdvantage: 36,
    seasonCarryover: 0.72,
    useMov: true,
  });
  const hawkes = new SportsDualHawkesTracker({
    marginScale: 24,
    highConcedeScale: 95,
    strainWeight: 0.4,
    shortRestThresholdDays: 6,
  });

  // Strict delayed-update queue: AusSportsBetting posts AFL Home Odds Open ~10–14 days
  // ahead of kickoff (verified via Lag-1 partial corr = +0.34 vs Lag-3 = +0.026).
  // Flushing ONLY results completed `<= g.dayNum - 18` guarantees ZERO pre-opening lookahead!
  const pendingQueue = [];
  let qHead = 0;

  const flushUpTo = (cutoffDay) => {
    while (
      qHead < pendingQueue.length &&
      pendingQueue[qHead].dayNum <= cutoffDay
    ) {
      const m = pendingQueue[qHead];
      qHead += 1;
      elo.onSeasonChange(m.season);
      const tDay = m.isOptusBurswood
        ? m.diurnalTrueSunsetDay
        : m.diurnalMinus15Day;
      if (!m.isTie) {
        if (m.homeWon) {
          getOrCreateArr(wins, m.homeTeam).push(tDay);
          getOrCreateArr(losses, m.awayTeam).push(tDay);
        } else {
          getOrCreateArr(wins, m.awayTeam).push(tDay);
          getOrCreateArr(losses, m.homeTeam).push(tDay);
        }
      }
      const diff = m.homeScore - m.awayScore;
      elo.update(
        m.homeTeam,
        m.awayTeam,
        diff > 0 ? Math.min(diff, 35) : 0,
        diff < 0 ? Math.min(-diff, 35) : 0,
      );
      hawkes.recordMatch({
        homeTeam: m.homeTeam,
        awayTeam: m.awayTeam,
        dayNum: m.dayNum,
        homeScore: m.homeScore,
        awayScore: m.awayScore,
        homeRestDays: m.homeRestDays,
        awayRestDays: m.awayRestDays,
        awayTzShiftHours: m.isOptusBurswood ? 2.5 : 0,
      });
    }
  };

  const rows = [];
  for (const g of aflOpenCloseCorpus.games) {
    flushUpTo(g.dayNum - preOpenBufferDays);
    elo.onSeasonChange(g.season);

    const targetDay = g.isOptusBurswood
      ? g.diurnalTrueSunsetDay
      : g.diurnalMinus15Day;
    const hW = getOrCreateArr(wins, g.homeTeam);
    const hL = getOrCreateArr(losses, g.homeTeam);
    const aW = getOrCreateArr(wins, g.awayTeam);
    const aL = getOrCreateArr(losses, g.awayTeam);

    const pEloHome = elo.predictHomeWinProb(g.homeTeam, g.awayTeam);
    const travelTz = g.isOptusBurswood ? 2.5 : 0;
    // Fixture turnaround dates are public calendar schedule; outcomes strictly <= dayNum - 18
    const hk = hawkes.getMatchupFeatures(g.homeTeam, g.awayTeam, g.dayNum, {
      homeRestDays: g.homeRestDays,
      awayRestDays: g.awayRestDays,
      awayTzShiftHours: travelTz,
    });

    if (g.season >= 2016 && g.hasPairedOpenClose) {
      const te = computeThreeEngineOnHistories({
        homeWins: hW,
        homeLosses: hL,
        awayWins: aW,
        awayLosses: aL,
        targetDay,
        netMultiplier: g.post2000 ? 0.55 : 1.0,
      });
      rows.push({
        league: 'AFL',
        gameIdx: g.gameIdx,
        season: g.season,
        isHoldout: g.season >= 2022,
        homeScore: g.homeScore,
        awayScore: g.awayScore,
        isTie: g.isTie,
        homeWon: g.homeWon,
        awayWon: g.awayWon,
        isDraw: false,
        isThreeWay: false,
        spreadOpen: g.spreadOpen,
        openOddsVec: g.openOddsVec,
        closeOddsVec: g.closeOddsVec,
        pHomeOpen: g.pHomeOpen,
        pAwayOpen: g.pAwayOpen,
        pDrawOpen: 0,
        pEloHome,
        ...te,
        hawkes: hk,
        features: [
          logit(g.pHomeOpen),
          logit(pEloHome),
          te.coreNetDiff,
          te.echoNetDiff,
          te.confirmNetDiff,
          hk.deltaMomentum,
          hk.strainAdvantageHome,
          hk.netHawkesDiff,
        ],
      });
    }

    pendingQueue.push(g);
  }
  return rows;
}

function extractNrlOpenCloseRows(
  nrlOpenCloseCorpus,
  { preOpenBufferDays = 18 } = {},
) {
  const wins = new Map();
  const losses = new Map();
  const elo = new RollingEloTracker({
    kFactor: 20,
    homeAdvantage: 42,
    seasonCarryover: 0.72,
    useMov: true,
  });
  const hawkes = new SportsDualHawkesTracker({
    marginScale: 8,
    highConcedeScale: 26,
    strainWeight: 0.4,
    shortRestThresholdDays: 6,
  });

  // Strict delayed-update queue: AusSportsBetting posts NRL Home Odds Open ~10–14 days
  // ahead of kickoff (verified via Lag-1 partial corr = +0.29 vs Lag-3 = +0.049).
  const pendingQueue = [];
  let qHead = 0;

  const flushUpTo = (cutoffDay) => {
    while (
      qHead < pendingQueue.length &&
      pendingQueue[qHead].dayNum <= cutoffDay
    ) {
      const m = pendingQueue[qHead];
      qHead += 1;
      elo.onSeasonChange(m.season);
      const tDay = m.diurnalMinus15Day;
      if (!m.isTie) {
        if (m.homeWon) {
          getOrCreateArr(wins, m.homeTeam).push(tDay);
          getOrCreateArr(losses, m.awayTeam).push(tDay);
        } else {
          getOrCreateArr(wins, m.awayTeam).push(tDay);
          getOrCreateArr(losses, m.homeTeam).push(tDay);
        }
      }
      elo.update(m.homeTeam, m.awayTeam, m.homeScore, m.awayScore);
      hawkes.recordMatch({
        homeTeam: m.homeTeam,
        awayTeam: m.awayTeam,
        dayNum: m.dayNum,
        homeScore: m.homeScore,
        awayScore: m.awayScore,
        homeRestDays: m.homeRestDays,
        awayRestDays: m.awayRestDays,
      });
    }
  };

  const rows = [];
  for (const g of nrlOpenCloseCorpus.games) {
    flushUpTo(g.dayNum - preOpenBufferDays);
    elo.onSeasonChange(g.season);

    const targetDay = g.diurnalMinus15Day;
    const hW = getOrCreateArr(wins, g.homeTeam);
    const hL = getOrCreateArr(losses, g.homeTeam);
    const aW = getOrCreateArr(wins, g.awayTeam);
    const aL = getOrCreateArr(losses, g.awayTeam);

    const pEloHome = elo.predictHomeWinProb(g.homeTeam, g.awayTeam);
    const hk = hawkes.getMatchupFeatures(g.homeTeam, g.awayTeam, g.dayNum, {
      homeRestDays: g.homeRestDays,
      awayRestDays: g.awayRestDays,
    });

    if (g.season >= 2015 && g.hasPairedOpenClose) {
      const homeRestPen = g.homeRestDays < 6 ? -1.5 : 0;
      const awayRestPen = g.awayRestDays < 6 ? -1.5 : 0;
      const te = computeThreeEngineOnHistories({
        homeWins: hW,
        homeLosses: hL,
        awayWins: aW,
        awayLosses: aL,
        targetDay,
        homeBonus: homeRestPen,
        awayBonus: awayRestPen,
        netMultiplier: g.isPost1900Marshland ? 0.65 : 1.0,
      });
      rows.push({
        league: 'NRL',
        gameIdx: g.gameIdx,
        season: g.season,
        isHoldout: g.season >= 2022,
        homeScore: g.homeScore,
        awayScore: g.awayScore,
        isTie: g.isTie,
        homeWon: g.homeWon,
        awayWon: g.awayWon,
        isDraw: false,
        isThreeWay: false,
        spreadOpen: g.spreadOpen,
        openOddsVec: g.openOddsVec,
        closeOddsVec: g.closeOddsVec,
        pHomeOpen: g.pHomeOpen,
        pAwayOpen: g.pAwayOpen,
        pDrawOpen: 0,
        pEloHome,
        ...te,
        hawkes: hk,
        features: [
          logit(g.pHomeOpen),
          logit(pEloHome),
          te.coreNetDiff,
          te.echoNetDiff,
          te.confirmNetDiff,
          hk.deltaMomentum,
          hk.strainAdvantageHome,
          hk.netHawkesDiff,
        ],
      });
    }

    pendingQueue.push(g);
  }
  return rows;
}

/**
 * Compute per-stratum (`FAV`, `DOG`, `DRAW`) baseline mean open-to-close vig-free
 * probability drift so we control for any structural favorite-longshot closing drift.
 */
function computeStratumBaselineClv(rows) {
  const sums = new Map();
  const counts = new Map();
  const add = (key, val) => {
    sums.set(key, (sums.get(key) || 0) + val);
    counts.set(key, (counts.get(key) || 0) + 1);
  };

  for (const r of rows) {
    if (!r.openOddsVec || !r.closeOddsVec) continue;
    const sides = r.isThreeWay ? [0, 1, 2] : [0, 1];
    for (const sIdx of sides) {
      const clv = computeBetClv({
        openOddsVec: r.openOddsVec,
        closeOddsVec: r.closeOddsVec,
        sideIndex: sIdx,
      });
      if (!clv) continue;
      const stratum =
        r.isThreeWay && sIdx === 1
          ? `${r.league}:DRAW`
          : `${r.league}:${clv.pVigFreeOpen >= 0.5 ? 'FAV' : 'DOG'}`;
      add(stratum, clv.clvProb);
    }
  }

  const out = new Map();
  for (const [k, s] of sums.entries()) {
    out.set(k, s / Math.max(1, counts.get(k)));
  }
  return out;
}

/**
 * Track 5: Opening-Line Entry & Continuous Closing Line Value (`CLV`) Microstructure
 * across `Euro-5 Soccer` (`2019–2026`), `AFL` (`afl.xlsx`, `2016–2023`, 18d pre-open
 * causality buffer), and `NRL` (`nrl.xlsx`, `2015–2026`, 18d pre-open causality buffer).
 */
export function runTrack5ClvMicrostructure({
  soccerRows,
  nrlOpenCloseCorpus,
  aflOpenCloseCorpus,
  discoveryTrials = 1500,
  holdoutTrials = 5000,
  ausPreOpenBufferDays = 18,
}) {
  // Euro-5 Pinnacle posts after prior matchday (`Lag 1` partial corr = +0.0189 -> 1d buffer clean)
  const soccerPaired = soccerRows
    .filter((r) => r.hasPairedOpenClose && r.season >= 2019)
    .map((r) => ({ ...r, league: 'EURO5' }));
  // AFL & NRL AusSportsBetting post ~10–14d early -> strict 18-day pre-opening causality buffer!
  const aflPaired = extractAflOpenCloseRows(aflOpenCloseCorpus, {
    preOpenBufferDays: ausPreOpenBufferDays,
  });
  const nrlPaired = extractNrlOpenCloseRows(nrlOpenCloseCorpus, {
    preOpenBufferDays: ausPreOpenBufferDays,
  });

  const byLeague = {
    EURO5: soccerPaired,
    AFL: aflPaired,
    NRL: nrlPaired,
  };

  const discByLeague = {};
  const holdByLeague = {};
  const discDriftByLeague = {};
  const holdDriftByLeague = {};
  const openLogisticByLeague = {};

  for (const [lg, rows] of Object.entries(byLeague)) {
    const disc = rows.filter((r) => !r.isHoldout);
    const hold = rows.filter((r) => r.isHoldout);
    discByLeague[lg] = disc;
    holdByLeague[lg] = hold;
    discDriftByLeague[lg] = computeStratumBaselineClv(disc);
    holdDriftByLeague[lg] = computeStratumBaselineClv(hold);

    // Fit pre-opening logistic model STRICTLY on Discovery (using Opening Odds + Elo + Ophis + Dual-Hawkes)
    const train = disc.filter((r) => !r.isTie && r.pHomeOpen != null);
    openLogisticByLeague[lg] = fitLogisticEnsemble(
      train.map((r) => [
        logit(r.pHomeOpen),
        logit(r.pEloHome),
        r.coreNetDiff,
        r.hawkes.deltaMomentum,
        r.hawkes.strainAdvantageHome,
        r.hawkes.netHawkesDiff,
      ]),
      train.map((r) => (r.homeWon ? 1 : 0)),
      { l2Lambda: 3.0 },
    );
  }

  const buildClvBet = (row, side, pCalHome, driftMap) => {
    if (!row.openOddsVec || !row.closeOddsVec) return null;
    if (!row.isThreeWay && row.isTie) return null;

    const sideIndex = row.isThreeWay
      ? side === 'HOME'
        ? 0
        : side === 'DRAW'
          ? 1
          : 2
      : side === 'HOME'
        ? 0
        : 1;
    const clv = computeBetClv({
      openOddsVec: row.openOddsVec,
      closeOddsVec: row.closeOddsVec,
      sideIndex,
    });
    if (!clv) return null;

    const won =
      side === 'HOME'
        ? row.homeWon
        : side === 'AWAY'
          ? row.awayWon
          : row.isDraw;
    const calProb =
      side === 'HOME'
        ? pCalHome
        : side === 'AWAY'
          ? row.isThreeWay
            ? Math.max(0.02, 1 - pCalHome - (row.pDrawOpen ?? 0.25))
            : 1 - pCalHome
          : (row.pDrawOpen ?? 0.26);
    const stratum =
      row.isThreeWay && side === 'DRAW'
        ? `${row.league}:DRAW`
        : `${row.league}:${clv.pVigFreeOpen >= 0.5 ? 'FAV' : 'DOG'}`;

    return {
      won,
      push: false,
      calibratedProb: calProb,
      stratumBaselineClvProb: driftMap.get(stratum) ?? 0,
      ...clv,
    };
  };

  const evalLeagueSpec = (leagues, pickFn, isHold, trials, seed) => {
    const bets = [];
    for (const lg of leagues) {
      const rows = isHold ? holdByLeague[lg] : discByLeague[lg];
      const driftMap = isHold ? holdDriftByLeague[lg] : discDriftByLeague[lg];
      const model = openLogisticByLeague[lg];
      for (const r of rows) {
        const feat = [
          logit(r.pHomeOpen),
          logit(r.pEloHome),
          r.coreNetDiff,
          r.hawkes.deltaMomentum,
          r.hawkes.strainAdvantageHome,
          r.hawkes.netHawkesDiff,
        ];
        const pCalHome = predictLogisticProb(model, feat);
        const side = pickFn(r, pCalHome);
        if (!side) continue;
        const bet = buildClvBet(r, side, pCalHome, driftMap);
        if (bet) bets.push(bet);
      }
    }
    return gradeClvProtocol(bets, { trials, seed });
  };

  const hkConfirm = (r, basePick, minD = 0.0) => {
    if (basePick === 'HOME' && r.hawkes.netHawkesDiff > minD) return 'HOME';
    if (basePick === 'AWAY' && r.hawkes.netHawkesDiff < -minD) return 'AWAY';
    return null;
  };

  const specs = [
    // Euro-5 Soccer Opening-to-Closing CLV
    {
      id: 'CLV_EURO5_ALIGNED_HAWKES',
      label: 'Euro-5 Open->Close: TRIPLE/CORE+CONFIRM + Δλ_Hawkes',
      category: 'Euro5_CLV',
      leagues: ['EURO5'],
      pickFn: (r) => hkConfirm(r, r.alignedPick, 0.1),
    },
    {
      id: 'CLV_EURO5_4LEG_HAWKES',
      label: 'Euro-5 Open->Close: 4-Leg High (|Combined|>2.0) + Δλ_Hawkes',
      category: 'Euro5_CLV',
      leagues: ['EURO5'],
      pickFn: (r) =>
        Math.abs(r.fourLegCombined) > 2.0
          ? hkConfirm(r, r.fourLegPick, 0.1)
          : null,
    },
    {
      id: 'CLV_EURO5_DRAW_3RDFILE',
      label: 'Euro-5 Open->Close: 3rd Objective Draw File (Opening Draw Entry)',
      category: 'Euro5_CLV',
      leagues: ['EURO5'],
      pickFn: (r) => (r.thirdDrawActive ? 'DRAW' : null),
    },
    {
      id: 'CLV_EURO5_HAWKES_ELO_DISLOC',
      label: 'Euro-5 Open->Close: Dual-Hawkes + Elo Opening Value (+EV > +2%)',
      category: 'Euro5_CLV',
      leagues: ['EURO5'],
      pickFn: (r, pCalH) => {
        const oH = r.openOddsVec[0];
        const oA = r.openOddsVec[2];
        const pCalA = Math.max(0.02, 1 - pCalH - (r.pDrawOpen ?? 0.25));
        const evH = pCalH * oH - 1;
        const evA = pCalA * oA - 1;
        if (evH > 0.02 && r.hawkes.netHawkesDiff > 0.15) return 'HOME';
        if (evA > 0.02 && r.hawkes.netHawkesDiff < -0.15) return 'AWAY';
        return null;
      },
    },

    // AFL Opening-to-Closing CLV (`afl.xlsx`)
    {
      id: 'CLV_AFL_TRIPLE_HAWKES',
      label: 'AFL Open->Close: ★ TRIPLE_AGREE + Rule 61A + Δλ_Hawkes',
      category: 'AFL_CLV',
      leagues: ['AFL'],
      pickFn: (r) => hkConfirm(r, r.triplePick, 0.0),
    },
    {
      id: 'CLV_AFL_ALIGNED_HAWKES',
      label: 'AFL Open->Close: TRIPLE/CORE+CONFIRM + Rule 61A + Δλ_Hawkes',
      category: 'AFL_CLV',
      leagues: ['AFL'],
      pickFn: (r) => hkConfirm(r, r.alignedPick, 0.0),
    },
    {
      id: 'CLV_AFL_STRAIN_CASCADE',
      label: 'AFL Open->Close: Hawkes Squad-Strain Cascade + Elo Opening Edge',
      category: 'AFL_CLV',
      leagues: ['AFL'],
      pickFn: (r) => {
        if (
          r.hawkes.strainAdvantageHome >= 0.25 &&
          r.pEloHome > r.pHomeOpen + 0.015
        ) {
          return 'HOME';
        }
        if (
          r.hawkes.strainAdvantageHome <= -0.25 &&
          1 - r.pEloHome > r.pAwayOpen + 0.015
        ) {
          return 'AWAY';
        }
        return null;
      },
    },
    {
      id: 'CLV_AFL_TRIPLE_DOGS',
      label: 'AFL Open->Close: ★ TRIPLE_AGREE Contrarian Opening Underdogs',
      category: 'AFL_CLV',
      leagues: ['AFL'],
      pickFn: (r) => {
        if (r.triplePick === 'HOME' && r.pHomeOpen < 0.48) return 'HOME';
        if (r.triplePick === 'AWAY' && r.pAwayOpen < 0.48) return 'AWAY';
        return null;
      },
    },

    // NRL Opening-to-Closing CLV (`nrl.xlsx`)
    {
      id: 'CLV_NRL_ALIGNED_HAWKES',
      label: 'NRL Open->Close: TRIPLE/CORE+CONFIRM + R58/61B + Δλ_Hawkes',
      category: 'NRL_CLV',
      leagues: ['NRL'],
      pickFn: (r) => hkConfirm(r, r.alignedPick, 0.0),
    },
    {
      id: 'CLV_NRL_STRAIN_R58',
      label:
        'NRL Open->Close: Hawkes Short-Rest (<6d) Strain + Elo Opening Edge',
      category: 'NRL_CLV',
      leagues: ['NRL'],
      pickFn: (r) => {
        if (
          r.hawkes.strainAdvantageHome >= 0.3 &&
          r.pEloHome > r.pHomeOpen + 0.01
        ) {
          return 'HOME';
        }
        if (
          r.hawkes.strainAdvantageHome <= -0.3 &&
          1 - r.pEloHome > r.pAwayOpen + 0.01
        ) {
          return 'AWAY';
        }
        return null;
      },
    },
    {
      id: 'CLV_NRL_LOGISTIC_OPEN_EV2',
      label:
        'NRL Open->Close: Stacked Hawkes Logistic (OpenOdds+Elo+Ophis, +EV>2%)',
      category: 'NRL_CLV',
      leagues: ['NRL'],
      pickFn: (r, pCalH) => {
        const evH = pCalH * r.openOddsVec[0] - 1;
        const evA = (1 - pCalH) * r.openOddsVec[1] - 1;
        if (evH > 0.02 && evH >= evA) return 'HOME';
        if (evA > 0.02 && evA > evH) return 'AWAY';
        return null;
      },
    },

    // Cross-League Pooled Opening-to-Closing CLV
    {
      id: 'CLV_POOLED_OPHIS_HAWKES',
      label:
        'Pooled (Euro5+AFL+NRL) Open->Close: TRIPLE/CORE+CONFIRM + Δλ_Hawkes',
      category: 'Pooled_CLV',
      leagues: ['EURO5', 'AFL', 'NRL'],
      pickFn: (r) => hkConfirm(r, r.alignedPick, 0.1),
    },
    {
      id: 'CLV_POOLED_HAWKES_MOMENTUM_ELO',
      label:
        'Pooled (Euro5+AFL+NRL) Open->Close: Dual-Hawkes + Elo Opening Value',
      category: 'Pooled_CLV',
      leagues: ['EURO5', 'AFL', 'NRL'],
      pickFn: (r) => {
        if (r.hawkes.netHawkesDiff > 0.25 && r.pEloHome > r.pHomeOpen + 0.02) {
          return 'HOME';
        }
        if (
          r.hawkes.netHawkesDiff < -0.25 &&
          1 - r.pEloHome > r.pAwayOpen + 0.02
        ) {
          return 'AWAY';
        }
        return null;
      },
    },
    {
      id: 'CLV_POOLED_LOGISTIC_OPEN_EV2',
      label:
        'Pooled (Euro5+AFL+NRL) Open->Close: Stacked Hawkes Logistic (+EV > +2%)',
      category: 'Pooled_CLV',
      leagues: ['EURO5', 'AFL', 'NRL'],
      pickFn: (r, pCalH) => {
        const oH = r.openOddsVec[0];
        const oA = r.isThreeWay ? r.openOddsVec[2] : r.openOddsVec[1];
        const pCalA = r.isThreeWay
          ? Math.max(0.02, 1 - pCalH - (r.pDrawOpen ?? 0.25))
          : 1 - pCalH;
        const evH = pCalH * oH - 1;
        const evA = pCalA * oA - 1;
        if (evH > 0.02 && evH >= evA) return 'HOME';
        if (evA > 0.02 && evA > evH) return 'AWAY';
        return null;
      },
    },
  ];

  const byId = new Map(specs.map((s) => [s.id, s]));
  const discoveryCandidates = specs.map((sp, idx) => ({
    id: sp.id,
    label: sp.label,
    category: sp.category,
    discovery: evalLeagueSpec(
      sp.leagues,
      sp.pickFn,
      false,
      discoveryTrials,
      22510 + idx * 19,
    ),
  }));

  const discQs = benjaminiHochbergFDR(
    discoveryCandidates.map((c) => c.discovery.primaryPValue),
  );
  discoveryCandidates.forEach((c, i) => {
    c.discovery.fdrQ = discQs[i];
  });

  // Freeze Top m=5 strictly on Discovery primary excess-CLV p-value (requiring N >= 25 & positive excess CLV)
  const ranked = [...discoveryCandidates].sort((a, b) => {
    const aOk =
      a.discovery.n >= 25 && a.discovery.meanExcessClvProbPct > 0 ? 1 : 0;
    const bOk =
      b.discovery.n >= 25 && b.discovery.meanExcessClvProbPct > 0 ? 1 : 0;
    if (bOk !== aOk) return bOk - aOk;
    if (a.discovery.primaryPValue !== b.discovery.primaryPValue) {
      return a.discovery.primaryPValue - b.discovery.primaryPValue;
    }
    return b.discovery.meanExcessClvProbPct - a.discovery.meanExcessClvProbPct;
  });

  const topM = 5;
  const frozenTop = ranked.slice(0, topM);
  const holdoutRows = frozenTop.map((item, idx) => {
    const sp = byId.get(item.id);
    return {
      rankFromDiscovery: idx + 1,
      id: item.id,
      label: item.label,
      category: item.category,
      discovery: item.discovery,
      holdout: evalLeagueSpec(
        sp.leagues,
        sp.pickFn,
        true,
        holdoutTrials,
        22970 + idx * 43,
      ),
    };
  });

  const holdQs = benjaminiHochbergFDR(
    holdoutRows.map((h) => h.holdout.primaryPValue),
  );
  for (let i = 0; i < holdoutRows.length; i += 1) {
    const h = holdoutRows[i].holdout;
    h.fdrQ = holdQs[i];
    const positiveLineSkill =
      h.meanExcessClvProbPct > 0 && h.meanClvProbPct > 0;
    const beatsVigOrProfitable = h.meanClvFairEvPct > 0 || h.flatOpenRoiPct > 0;
    if (
      h.n >= 25 &&
      positiveLineSkill &&
      beatsVigOrProfitable &&
      h.fdrQ < 0.05 &&
      h.wilcoxonExcessProbP < 0.05
    ) {
      holdoutRows[i].verdict = 'VERIFIED_CORE';
    } else if (h.n >= 25 && positiveLineSkill && h.primaryPValue < 0.05) {
      holdoutRows[i].verdict = 'EXPERIMENTAL_OPT_IN';
    } else {
      holdoutRows[i].verdict = 'QUARANTINED_NOISE';
    }
  }

  return {
    trackId: 'TRACK_5_SPORTS_CLV',
    domain: 'SPORTS_OPENING_TO_CLOSING_CLV',
    discoveryLabel: 'Euro-5 (2019–21), AFL (2016–21), NRL (2015–21)',
    holdoutLabel: 'Euro-5 (2022–26), AFL (2022–23), NRL (2022–26)',
    discoveryTotalArms: specs.length,
    preRegisteredM: topM,
    discoveryLeaderboard: ranked,
    holdoutLeaderboard: holdoutRows,
    diagnostics: {
      pairedCounts: {
        EURO5: {
          disc: discByLeague.EURO5.length,
          hold: holdByLeague.EURO5.length,
        },
        AFL: {
          disc: discByLeague.AFL.length,
          hold: holdByLeague.AFL.length,
          dateRange: aflOpenCloseCorpus.dateRange,
          source: aflOpenCloseCorpus.source,
        },
        NRL: {
          disc: discByLeague.NRL.length,
          hold: holdByLeague.NRL.length,
        },
      },
      holdoutStratumBaselineDriftPct: {
        EURO5: Object.fromEntries(
          [...holdDriftByLeague.EURO5.entries()].map(([k, v]) => [
            k,
            Math.round(v * 10000) / 100,
          ]),
        ),
        AFL: Object.fromEntries(
          [...holdDriftByLeague.AFL.entries()].map(([k, v]) => [
            k,
            Math.round(v * 10000) / 100,
          ]),
        ),
        NRL: Object.fromEntries(
          [...holdDriftByLeague.NRL.entries()].map(([k, v]) => [
            k,
            Math.round(v * 10000) / 100,
          ]),
        ),
      },
    },
  };
}
