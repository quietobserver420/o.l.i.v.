/**
 * Engine C — IsoLinear Pairwise Frequency Engine, >= +7.0pt Upset Predictor,
 * 4-Leg Complete Model (`Ophis_4Leg_Complete_Model.xlsx`), 16-Point Dual-Track
 * Matrix, and 3-Engine Consensus (`Ophis CORE + GameSeer ECHO + IsoLinear CONFIRM`).
 */
import {
  OPERATION_PROFILES,
  runOphisProjection,
  toUtcDayNumber,
} from './ophisEngine.mjs';
import {
  evaluateGameSeerDirect,
  loadGameSeer285Catalog,
} from './gameSeerEngine.mjs';

/**
 * IsoLinear rolling pairwise `Y` frequency engine:
 * Computes all `N*(N-1)/2` pairwise intervals `Y = x_i - x_k` across a team's
 * strictly prior event dates (rolling 6-prior-seasons + current-season window),
 * identifies the `topK` (default 10) most frequently repeating `Y` intervals,
 * and tests whether `TargetDate - Y_top` lands on an actual historical event date.
 *
 * @param {string | number} targetDate
 * @param {Array<string | number>} historicalDates
 * @param {{ topK?: number, minY?: number, maxY?: number }} [options]
 */
export function evaluateIsoLinear(
  targetDate,
  historicalDates = [],
  { topK = 10, minY = 1, maxY = 2559 } = {},
) {
  const targetDay = toUtcDayNumber(targetDate);
  const priorDays = [
    ...new Set(
      historicalDates.map(toUtcDayNumber).filter((d) => d < targetDay),
    ),
  ].sort((a, b) => a - b);

  if (priorDays.length < 2) {
    return {
      status: 'INSUFFICIENT_HISTORY',
      eventCount: priorDays.length,
      avgInterval: null,
      daysSinceLast: priorDays.length === 1 ? targetDay - priorDays[0] : null,
      cycleScore: 0,
      topYs: [],
      hits: [],
      hitCount: 0,
      frequencyWeightedScore: 0,
    };
  }

  const daySet = new Set(priorDays);
  const freq = new Map();

  for (let i = 1; i < priorDays.length; i += 1) {
    const x2 = priorDays[i];
    for (let k = 0; k < i; k += 1) {
      const y = x2 - priorDays[k];
      if (y < minY || y > maxY) continue;
      freq.set(y, (freq.get(y) || 0) + 1);
    }
  }

  const topYs = [...freq.entries()]
    .sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      return a[0] - b[0];
    })
    .slice(0, topK)
    .map(([y, count]) => ({ y, count }));

  const hits = [];
  let frequencyWeightedScore = 0;
  for (const item of topYs) {
    const backDate = targetDay - item.y;
    if (daySet.has(backDate)) {
      hits.push({ y: item.y, count: item.count, matchedDay: backDate });
      frequencyWeightedScore += item.count;
    }
  }

  const totalSpan = priorDays[priorDays.length - 1] - priorDays[0];
  const avgInterval = totalSpan / (priorDays.length - 1);
  const daysSinceLast = targetDay - priorDays[priorDays.length - 1];
  const cycleScore = computeLeg3CycleScore(daysSinceLast, avgInterval);

  return {
    status: 'OK',
    eventCount: priorDays.length,
    avgInterval: Math.round(avgInterval * 10) / 10,
    daysSinceLast,
    cycleScore,
    topYs,
    hits,
    hitCount: hits.length,
    frequencyWeightedScore,
  };
}

/**
 * Exact Leg 3 Cycle Score formula verified against `Ophis_4Leg_Complete_Model.xlsx`:
 *   `min(2.0, round(Days_Since / Avg_Interval, 2))`
 *
 * @param {number} daysSince
 * @param {number} avgInterval
 * @returns {number}
 */
export function computeLeg3CycleScore(daysSince, avgInterval) {
  if (
    !Number.isFinite(daysSince) ||
    !Number.isFinite(avgInterval) ||
    avgInterval <= 0
  ) {
    return 0;
  }
  const raw = Math.round((daysSince / avgInterval) * 100) / 100;
  return Math.min(2.0, Math.max(0, raw));
}

/**
 * 7-Point Upset Predictor:
 * Whenever closing spread `>= +7.0` points for the underdog, isolates the
 * underdog's 7-year franchise history of outright wins as a `>= +7.0` underdog
 * and runs BOTH Ophis (selected profile) AND GameSeer 285 directly on those
 * Upset History X-dates.
 *
 * @param {{
 *   targetDate: string | number,
 *   underdogSpreadPoints: number,
 *   underdogUpsetWinDates: Array<string | number>,
 *   favoriteLossAsBigFavDates?: Array<string | number>,
 *   profile?: string,
 *   minYDays?: number,
 * }} params
 */
export function evaluateSevenPointUpset({
  targetDate,
  underdogSpreadPoints,
  underdogUpsetWinDates = [],
  favoriteLossAsBigFavDates = [],
  profile = OPERATION_PROFILES.V12_DEFAULT_16,
  minYDays = 1,
}) {
  if (!Number.isFinite(underdogSpreadPoints) || underdogSpreadPoints < 7.0) {
    return {
      eligible: false,
      triggered: false,
      underdogSpreadPoints,
      ophisScore: 0,
      ophisHits: 0,
      ophisMsrfHits: 0,
      gameSeerScore: 0,
      gameSeerHits: 0,
      favCollapseScore: 0,
      combinedUpsetScore: 0,
    };
  }

  const targetDay = toUtcDayNumber(targetDate);
  const sevenYearsAgo = targetDay - 2559;
  const recentUpsetDates = underdogUpsetWinDates
    .map(toUtcDayNumber)
    .filter((d) => d < targetDay && d >= sevenYearsAgo)
    .sort((a, b) => a - b);

  const ophisRes = runOphisProjection({
    dates: recentUpsetDates,
    profile,
    minYDays,
    targetDayNumbers: new Set([targetDay]),
  });
  const ophisHit = ophisRes.processed[0] || null;

  const gsRes = evaluateGameSeerDirect(targetDay, recentUpsetDates);

  let favCollapseScore = 0;
  if (favoriteLossAsBigFavDates.length >= 2) {
    const recentFavLosses = favoriteLossAsBigFavDates
      .map(toUtcDayNumber)
      .filter((d) => d < targetDay && d >= sevenYearsAgo)
      .sort((a, b) => a - b);
    const favRes = runOphisProjection({
      dates: recentFavLosses,
      profile,
      minYDays,
      targetDayNumbers: new Set([targetDay]),
    });
    favCollapseScore = favRes.processed[0]?.score ?? 0;
  }

  const ophisScore = ophisHit?.score ?? 0;
  const combinedUpsetScore =
    Math.round((ophisScore + gsRes.weightedScore + favCollapseScore) * 100) /
    100;

  return {
    eligible: true,
    historyCount: recentUpsetDates.length,
    underdogSpreadPoints,
    ophisScore,
    ophisHits: ophisHit?.hitCount ?? 0,
    ophisMsrfHits: ophisHit?.msrfHits ?? 0,
    gameSeerScore: gsRes.weightedScore,
    gameSeerHits: gsRes.hitCount,
    gameSeerMaxRank: gsRes.maxRank,
    favCollapseScore,
    combinedUpsetScore,
    triggered: ophisScore > 0 || gsRes.hitCount > 0,
    dualEngineConfirmed: ophisScore > 0 && gsRes.hitCount > 0,
  };
}

/**
 * 16-Point Dual-Track Polarity Matrix (`V+` / `V-` / `Draw`):
 *   - `HomeSignal = Home_V+ + Away_V-`
 *   - `AwaySignal = Away_V+ + Home_V-`
 *   - `DrawSignal = Home_Draw + Away_Draw`
 *   - `Conviction = Signal / (Noise + 1)`
 *
 * @param {{
 *   homeVPlus: number,
 *   homeVMinus: number,
 *   awayVPlus: number,
 *   awayVMinus: number,
 *   homeDraw?: number,
 *   awayDraw?: number,
 * }} scores
 */
export function evaluateDualTrackMatrix({
  homeVPlus = 0,
  homeVMinus = 0,
  awayVPlus = 0,
  awayVMinus = 0,
  homeDraw = 0,
  awayDraw = 0,
}) {
  const homeSignal = Math.round((homeVPlus + awayVMinus) * 100) / 100;
  const awaySignal = Math.round((awayVPlus + homeVMinus) * 100) / 100;
  const drawSignal = Math.round((homeDraw + awayDraw) * 100) / 100;
  const totalSignal = homeSignal + awaySignal + drawSignal;

  const favoredSide =
    homeSignal > awaySignal
      ? 'HOME'
      : awaySignal > homeSignal
        ? 'AWAY'
        : 'NEUTRAL';

  const leadingSignal = Math.max(homeSignal, awaySignal);
  const opposingNoise = Math.min(homeSignal, awaySignal);
  const netBalance = Math.round((homeSignal - awaySignal) * 100) / 100;
  const absMargin = Math.abs(netBalance);
  const conviction =
    Math.round((leadingSignal / (opposingNoise + 1)) * 1000) / 1000;
  const drawShare =
    totalSignal > 0
      ? Math.round((drawSignal / totalSignal) * 10000) / 10000
      : 0;

  // Inverse Convergence: high V+ on winner AND high V- on loser simultaneously
  const homeInverseConvergence = homeVPlus > 0 && awayVMinus > 0;
  const awayInverseConvergence = awayVPlus > 0 && homeVMinus > 0;

  return {
    homeSignal,
    awaySignal,
    drawSignal,
    drawShare,
    netBalance,
    absMargin,
    favoredSide,
    conviction,
    homeInverseConvergence,
    awayInverseConvergence,
  };
}

/**
 * Complete 4-Leg Matchup Evaluator (`Ophis_4Leg_Complete_Model.xlsx` specification):
 *   - Leg 1 (Energy): Normalized difference in All-Games historical volume (`cap ±2.0`).
 *   - Leg 2 (Dominance): Normalized difference in `Wins / max(1, Losses)` dominance ratio.
 *   - Leg 3 (Cycle): `(HomeWinCycle + AwayLossCycle) - (AwayWinCycle + HomeLossCycle)`
 *     using exact `min(2.0, round(Days_Since / Avg_Interval, 2))`.
 *   - Leg 4 (IsoLinear): `(HomeResonance - AwayResonance) / 3` where
 *     `HomeResonance = HomeWinHits + AwayLossHits`, `AwayResonance = AwayWinHits + HomeLossHits`.
 *
 * @param {{
 *   targetDate: string | number,
 *   homeWins: Array<string | number>,
 *   homeLosses: Array<string | number>,
 *   homeAllGames?: Array<string | number>,
 *   awayWins: Array<string | number>,
 *   awayLosses: Array<string | number>,
 *   awayAllGames?: Array<string | number>,
 *   topK?: number,
 * }} params
 */
export function evaluateFourLegModel({
  targetDate,
  homeWins = [],
  homeLosses = [],
  homeAllGames = null,
  awayWins = [],
  awayLosses = [],
  awayAllGames = null,
  topK = 10,
}) {
  const targetDay = toUtcDayNumber(targetDate);
  const priorFilter = (arr) =>
    [...new Set(arr.map(toUtcDayNumber).filter((d) => d < targetDay))].sort(
      (a, b) => a - b,
    );

  const hW = priorFilter(homeWins);
  const hL = priorFilter(homeLosses);
  const aW = priorFilter(awayWins);
  const aL = priorFilter(awayLosses);
  const hAll = homeAllGames
    ? priorFilter(homeAllGames)
    : priorFilter([...hW, ...hL]);
  const aAll = awayAllGames
    ? priorFilter(awayAllGames)
    : priorFilter([...aW, ...aL]);

  // Leg 1: Energy (normalized difference in total game volume, capped at ±2.0)
  const leg1 =
    Math.round(
      Math.max(-2.0, Math.min(2.0, (hAll.length - aAll.length) / 50)) * 100,
    ) / 100;

  // Leg 2: Dominance Ratio = Wins / max(1, Losses), normalized difference
  const hDom = hW.length / Math.max(1, hL.length);
  const aDom = aW.length / Math.max(1, aL.length);
  const leg2 =
    Math.round(Math.max(-2.0, Math.min(2.0, (hDom - aDom) * 0.5)) * 100) / 100;

  // Leg 3: Interval / Cadence Cycle Score + Leg 4: IsoLinear Date Resonance
  const isoHW = evaluateIsoLinear(targetDay, hW, { topK });
  const isoHL = evaluateIsoLinear(targetDay, hL, { topK });
  const isoAW = evaluateIsoLinear(targetDay, aW, { topK });
  const isoAL = evaluateIsoLinear(targetDay, aL, { topK });

  const rawLeg3 =
    isoHW.cycleScore + isoAL.cycleScore - (isoAW.cycleScore + isoHL.cycleScore);
  const leg3 = Math.round(rawLeg3 * 0.5 * 100) / 100;

  const homeResonance = isoHW.hitCount + isoAL.hitCount;
  const awayResonance = isoAW.hitCount + isoHL.hitCount;
  const leg4 = Math.round(((homeResonance - awayResonance) / 3) * 100) / 100;

  const combined = Math.round((leg1 + leg2 + leg3 + leg4) * 100) / 100;

  let side = 'DRAW_TOSSUP';
  let confidence = 'LOW';
  if (combined > 3.0) {
    side = 'HOME';
    confidence = 'HIGH';
  } else if (combined > 1.5) {
    side = 'HOME';
    confidence = 'MEDIUM';
  } else if (combined < -3.0) {
    side = 'AWAY';
    confidence = 'HIGH';
  } else if (combined < -1.5) {
    side = 'AWAY';
    confidence = 'MEDIUM';
  }

  return {
    leg1Energy: leg1,
    leg2Dominance: leg2,
    leg3Cycle: leg3,
    leg4IsoLinear: leg4,
    combined,
    side,
    confidence,
    homeResonance,
    awayResonance,
    isoDetails: {
      homeWins: isoHW,
      homeLosses: isoHL,
      awayWins: isoAW,
      awayLosses: isoAL,
    },
  };
}

/**
 * 3-Engine Consensus Gate (`Ophis CORE + GameSeer ECHO + IsoLinear CONFIRM`):
 * Produces `TRIPLE_AGREE` ONLY when all three independent engines strictly
 * favor the same side (`HOME` or `AWAY`); otherwise `DOUBLE_AGREE` or `PASS`.
 *
 * @param {{
 *   ophisMatrix: ReturnType<typeof evaluateDualTrackMatrix>,
 *   gameSeerHomeSignal: number,
 *   gameSeerAwaySignal: number,
 *   isoLinearHomeResonance: number,
 *   isoLinearAwayResonance: number,
 * }} inputs
 */
export function evaluateThreeEngineConsensus({
  ophisMatrix,
  gameSeerHomeSignal = 0,
  gameSeerAwaySignal = 0,
  isoLinearHomeResonance = 0,
  isoLinearAwayResonance = 0,
}) {
  const coreVote =
    ophisMatrix.homeSignal > ophisMatrix.awaySignal
      ? 'HOME'
      : ophisMatrix.awaySignal > ophisMatrix.homeSignal
        ? 'AWAY'
        : 'NEUTRAL';

  const echoVote =
    gameSeerHomeSignal > gameSeerAwaySignal
      ? 'HOME'
      : gameSeerAwaySignal > gameSeerHomeSignal
        ? 'AWAY'
        : 'NEUTRAL';

  const confirmVote =
    isoLinearHomeResonance > isoLinearAwayResonance
      ? 'HOME'
      : isoLinearAwayResonance > isoLinearHomeResonance
        ? 'AWAY'
        : 'NEUTRAL';

  const votes = [coreVote, echoVote, confirmVote];
  const homeVotes = votes.filter((v) => v === 'HOME').length;
  const awayVotes = votes.filter((v) => v === 'AWAY').length;

  let consensus = 'PASS';
  let pick = null;
  if (homeVotes === 3) {
    consensus = 'TRIPLE_AGREE';
    pick = 'HOME';
  } else if (awayVotes === 3) {
    consensus = 'TRIPLE_AGREE';
    pick = 'AWAY';
  } else if (homeVotes === 2 && awayVotes === 0) {
    consensus = 'DOUBLE_AGREE';
    pick = 'HOME';
  } else if (awayVotes === 2 && homeVotes === 0) {
    consensus = 'DOUBLE_AGREE';
    pick = 'AWAY';
  }

  return {
    consensus,
    pick,
    votes: {
      core: coreVote,
      echo: echoVote,
      confirm: confirmVote,
    },
    homeVotes,
    awayVotes,
  };
}

/**
 * Convenience helper computing GameSeer ECHO dual-track signals for a matchup.
 */
export function evaluateGameSeerDualTrack(
  targetDate,
  { homeWins = [], homeLosses = [], awayWins = [], awayLosses = [] },
  catalog = loadGameSeer285Catalog(),
) {
  const hw = evaluateGameSeerDirect(targetDate, homeWins, { catalog });
  const hl = evaluateGameSeerDirect(targetDate, homeLosses, { catalog });
  const aw = evaluateGameSeerDirect(targetDate, awayWins, { catalog });
  const al = evaluateGameSeerDirect(targetDate, awayLosses, { catalog });
  return {
    homeSignal: Math.round((hw.weightedScore + al.weightedScore) * 100) / 100,
    awaySignal: Math.round((aw.weightedScore + hl.weightedScore) * 100) / 100,
    homeHits: hw.hitCount + al.hitCount,
    awayHits: aw.hitCount + hl.hitCount,
    details: { hw, hl, aw, al },
  };
}
