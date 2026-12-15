/**
 * Stage 2.3 — Module 2: Game Totals (`Over/Under`) & Integer `PUSH` Settlement,
 * Causal Scoring-Pace Hawkes Tracker, Local-Fault `500 km` Temporal Resonance,
 * Zechar & Jordan (2008) `CSEP` Reference-Intensity Molchan Error Diagram, and
 * `Kp >= 6.0` (`Ap >= 48`, NOAA `G2+` Utility GIC) Space-Weather Power Bench.
 *
 * Strictly isolated inside `server/oliv/ophis/`.
 */
import {
  MILLIS_PER_DAY,
  evaluateV12LunarAndEclipseWindow,
} from './ophisEngine.mjs';
import {
  HYDROGEN_SOLAR_HARMONIC_DAYS,
  MSRF_SIX_FILTER_FAMILIES,
  TIER_VII_BANDS,
  loadMsrf631Hierarchy,
} from './msrf631Hierarchy.mjs';
import { buildDiurnalSolarProjections } from './holoflectiveAndDiurnal.mjs';
import {
  DEFAULT_ETAS_KERNELS,
  RecursiveHawkesProcess,
  computeAkiUtsuBValue,
  haversineDistanceKm,
} from './hawkesPointProcess.mjs';
import {
  pairedOneSidedTTest,
  signFlipPermutationUpperTailP,
  wilcoxonSignedRankUpperTailP,
} from './clvMicrostructure.mjs';
import { computeBrierSkillScore } from './stackedEnsemble.mjs';
import {
  exactBinomialUpperTailP,
  exactPoissonBinomialUpperTailP,
} from '../backtest/stats.mjs';

/* ============================================================================
 * 1. NFL WEATHER DOME IMPUTATION, AMERICAN ODDS & EXACT INTEGER PUSH SETTLEMENT
 * ============================================================================ */

/**
 * Normalize NFL venue weather from `nflverse` `games.csv`:
 * When `roof ∈ {'dome', 'closed'}`, impute controlled indoor weather
 * (`temp = 70°F`, `wind = 0 mph`) so `NA` outdoor fields NEVER drop dome games.
 *
 * @param {{ roof?: string, temp?: string | number | null, wind?: string | number | null }} params
 */
export function normalizeNflWeather({ roof, temp, wind }) {
  const r = String(roof || '')
    .trim()
    .toLowerCase();
  const isIndoor = r === 'dome' || r === 'closed';
  if (isIndoor) {
    return {
      roof: r,
      isIndoor: true,
      temp: 70,
      wind: 0,
      imputedDome: true,
      isHighWind: false,
      isFreezing: false,
      isSevereSuppressor: false,
    };
  }
  const tParsed = Number.parseFloat(temp);
  const wParsed = Number.parseFloat(wind);
  const t = Number.isFinite(tParsed) ? tParsed : null;
  const w = Number.isFinite(wParsed) ? wParsed : null;
  const isHighWind = w !== null && w >= 15;
  const isFreezing = t !== null && t <= 35;
  return {
    roof: r || 'outdoors',
    isIndoor: false,
    temp: t,
    wind: w,
    imputedDome: false,
    isHighWind,
    isFreezing,
    isSevereSuppressor: isHighWind && isFreezing,
  };
}

/**
 * Convert American integer odds (`over_odds` / `under_odds`) to Decimal odds,
 * defaulting missing / `NA` pre-2019 juice to `-110` (`1.90909` decimal).
 *
 * @param {string | number | null | undefined} rawAmerican
 * @param {number} [defaultAmerican]
 * @returns {{ american: number, decimal: number, imputedDefault: boolean }}
 */
export function nflAmericanTotalOddsToDecimal(
  rawAmerican,
  defaultAmerican = -110,
) {
  const parsed = Number.parseFloat(rawAmerican);
  const valid = Number.isFinite(parsed) && parsed !== 0;
  const american = valid ? parsed : defaultAmerican;
  const decimal =
    american < 0 ? 1 + 100 / Math.abs(american) : 1 + american / 100;
  return {
    american,
    decimal,
    imputedDefault: !valid,
  };
}

/**
 * Settle a single Over/Under Total bet with **Exact Integer `PUSH` Rules**:
 * Whenever `actualTotal === totalLine`, returns `PUSH` (`0` profit/loss, stake refunded).
 *
 * @param {{
 *   actualTotal: number,
 *   totalLine: number,
 *   pickSide: 'OVER' | 'UNDER',
 *   decimalOdds: number,
 * }} params
 */
export function settleTotalBet({
  actualTotal,
  totalLine,
  pickSide,
  decimalOdds,
}) {
  if (
    !Number.isFinite(actualTotal) ||
    !Number.isFinite(totalLine) ||
    !Number.isFinite(decimalOdds) ||
    decimalOdds <= 1.0001
  ) {
    return null;
  }
  if (actualTotal === totalLine) {
    return {
      outcome: 'PUSH',
      won: false,
      push: true,
      flatProfit: 0,
      decimalOdds,
    };
  }
  const won =
    pickSide === 'OVER' ? actualTotal > totalLine : actualTotal < totalLine;
  return {
    outcome: won ? 'WIN' : 'LOSS',
    won,
    push: false,
    flatProfit: won ? 100 * (decimalOdds - 1) : -100,
    decimalOdds,
  };
}

/**
 * Grade a Totals (`OVER / UNDER`) protocol with exact integer `PUSH` rules:
 *   - `PUSH` (`actualTotal === totalLine`): `0` profit/loss, stake refunded;
 *     **excluded** from binary `Win / (Win + Loss)` (`nDecided`) and exact
 *     Poisson-Binomial `p`; **included** with `0` return in `Flat $100 ROI%`
 *     and `0.25x Kelly` ledgers.
 *   - Optional Line-Adjusted Opening-to-Closing Totals `CLV%` grading on all
 *     bets carrying finite `clvProb` (including games that later pushed, since
 *     CLV is realized at closing bell prior to game outcome).
 *
 * @param {Array<{
 *   outcome: 'WIN' | 'LOSS' | 'PUSH',
 *   won: boolean,
 *   push: boolean,
 *   decimalOdds: number,
 *   baselineProb: number,
 *   calibratedProb: number,
 *   clvProb?: number | null,
 *   clvFairEv?: number | null,
 *   beatCloseStrict?: boolean,
 *   moved?: boolean,
 *   stratumBaselineClvProb?: number,
 * }>} bets
 * @param {{ trials?: number, seed?: number, minEvKelly?: number, bankrollUnits?: number }} [options]
 */
export function gradeTotalsProtocol(
  bets,
  { trials = 5000, seed = 2331, minEvKelly = 0.02, bankrollUnits = 100 } = {},
) {
  const nTotal = bets.length;
  let wins = 0;
  let losses = 0;
  let pushes = 0;
  let expectedWins = 0;

  const decidedBaseProbs = [];
  const decidedCalProbs = [];
  const decidedOutcomes = [];

  let flatProfit = 0;
  let flatStakedCount = 0;

  let kellyCount = 0;
  let kellyPushes = 0;
  let kellyTotalUnitsStaked = 0;
  let kellyProfitUnits = 0;
  let runningBankroll = bankrollUnits;

  const clvProbs = [];
  const excessClvProbs = [];
  const clvFairEvs = [];
  let clvBeatStrict = 0;
  let clvMoved = 0;
  let clvBeatMoved = 0;

  for (let i = 0; i < nTotal; i += 1) {
    const b = bets[i];
    const d = b.decimalOdds;
    const isPush = Boolean(b.push || b.outcome === 'PUSH');
    const bp = Math.max(0.01, Math.min(0.99, b.baselineProb ?? 0.5));
    const cp = Math.max(0.01, Math.min(0.99, b.calibratedProb ?? bp));

    if (Number.isFinite(d) && d > 1.001) {
      flatStakedCount += 1;
      if (isPush) {
        flatProfit += 0;
      } else {
        flatProfit += b.won ? 100 * (d - 1) : -100;
      }

      // 0.25x Fractional Kelly (cap 3u): include PUSH with 0 return (stake refunded)
      const ev = cp * d - 1;
      if (ev > minEvKelly) {
        const fullKelly = Math.max(0, (cp * (d - 1) - (1 - cp)) / (d - 1));
        const units = Math.min(3.0, Math.max(0, 0.25 * fullKelly * 100));
        if (units >= 0.05) {
          kellyCount += 1;
          kellyTotalUnitsStaked += units;
          if (isPush) {
            kellyPushes += 1;
          } else {
            const delta = b.won ? units * (d - 1) : -units;
            kellyProfitUnits += delta;
            runningBankroll = Math.max(1, runningBankroll + delta);
          }
        }
      }
    }

    if (isPush) {
      pushes += 1;
    } else {
      if (b.won) wins += 1;
      else losses += 1;
      expectedWins += bp;
      decidedBaseProbs.push(bp);
      decidedCalProbs.push(cp);
      decidedOutcomes.push(b.won ? 1 : 0);
    }

    if (Number.isFinite(b.clvProb)) {
      clvProbs.push(b.clvProb);
      excessClvProbs.push(b.clvProb - (b.stratumBaselineClvProb ?? 0));
      clvFairEvs.push(Number.isFinite(b.clvFairEv) ? b.clvFairEv : 0);
      if (b.beatCloseStrict) clvBeatStrict += 1;
      if (b.moved) {
        clvMoved += 1;
        if (b.beatCloseStrict) clvBeatMoved += 1;
      }
    }
  }

  const nDecided = wins + losses;
  const winPct = nDecided > 0 ? (wins / nDecided) * 100 : 0;
  const expectedWinPct = nDecided > 0 ? (expectedWins / nDecided) * 100 : 0;
  const edgePct = winPct - expectedWinPct;
  const exactVigFreeP =
    nDecided >= 2
      ? exactPoissonBinomialUpperTailP(decidedBaseProbs, wins)
      : 1.0;
  const bss =
    nDecided >= 2
      ? computeBrierSkillScore(
          decidedCalProbs,
          decidedBaseProbs,
          decidedOutcomes,
        )
      : { brierModel: 0.25, brierBaseline: 0.25, brierSkillScore: 0 };

  const flatRoiPct =
    flatStakedCount > 0 ? (flatProfit / (flatStakedCount * 100)) * 100 : 0;
  const kellyRoiPct =
    kellyTotalUnitsStaked > 0
      ? (kellyProfitUnits / kellyTotalUnitsStaked) * 100
      : 0;

  // Optional Totals Line-Adjusted CLV summary
  let clvSummary = null;
  if (clvProbs.length >= 2) {
    const nClv = clvProbs.length;
    const meanProb = clvProbs.reduce((a, v) => a + v, 0) / nClv;
    const meanExcess = excessClvProbs.reduce((a, v) => a + v, 0) / nClv;
    const meanFairEv = clvFairEvs.reduce((a, v) => a + v, 0) / nClv;
    const tEx = pairedOneSidedTTest(excessClvProbs, 0);
    const wEx = wilcoxonSignedRankUpperTailP(excessClvProbs, 0);
    const sfEx = signFlipPermutationUpperTailP(excessClvProbs, {
      mu0: 0,
      trials,
      seed,
    });
    const sfRaw = signFlipPermutationUpperTailP(clvProbs, {
      mu0: 0,
      trials,
      seed: seed + 17,
    });
    clvSummary = {
      nClv,
      meanClvProbPct: Math.round(meanProb * 10000) / 100,
      meanExcessClvProbPct: Math.round(meanExcess * 10000) / 100,
      meanClvFairEvPct: Math.round(meanFairEv * 10000) / 100,
      beatClosePct: Math.round((clvBeatStrict / nClv) * 10000) / 100,
      beatCloseMovedPct:
        clvMoved > 0 ? Math.round((clvBeatMoved / clvMoved) * 10000) / 100 : 0,
      tTestExcessP: tEx.pValue,
      wilcoxonExcessP: wEx.pValue,
      signFlipExcessP: sfEx.pValue,
      signFlipRawP: sfRaw.pValue,
      primaryClvP: Math.max(sfEx.pValue, tEx.pValue),
    };
  }

  return {
    nTotal,
    nDecided,
    wins,
    losses,
    pushes,
    winPct: Math.round(winPct * 100) / 100,
    expectedWins: Math.round(expectedWins * 100) / 100,
    expectedWinPct: Math.round(expectedWinPct * 100) / 100,
    edgePct: Math.round(edgePct * 100) / 100,
    exactVigFreeP: Math.round(exactVigFreeP * 100000) / 100000,
    flatProfit: Math.round(flatProfit * 100) / 100,
    flatRoiPct: Math.round(flatRoiPct * 100) / 100,
    kellyCount,
    kellyPushes,
    kellyTotalUnitsStaked: Math.round(kellyTotalUnitsStaked * 100) / 100,
    kellyProfitUnits: Math.round(kellyProfitUnits * 100) / 100,
    kellyRoiPct: Math.round(kellyRoiPct * 100) / 100,
    kellyBankrollGrowthPct:
      Math.round(((runningBankroll - bankrollUnits) / bankrollUnits) * 10000) /
      100,
    brierModel: bss.brierModel,
    brierBaseline: bss.brierBaseline,
    brierSkillScore: bss.brierSkillScore,
    clv: clvSummary,
  };
}

/* ============================================================================
 * 2. CAUSAL SCORING-PACE DUAL-HAWKES TRACKER (FOR TOTALS PACE PREDICTOR)
 * ============================================================================ */

/**
 * Strictly causal `O(1)` recursive exponential Hawkes tracker for team offensive
 * and defensive scoring pace relative to sport baseline total.
 */
export class SportsScoringPaceHawkesTracker {
  /**
   * @param {{
   *   baselineTeamScore?: number,
   *   scoreScale?: number,
   *   betas?: [number, number],
   * }} [options]
   */
  constructor({
    baselineTeamScore = 22.0,
    scoreScale = 10.0,
    betas = [1 / 14, 1 / 42],
  } = {}) {
    this.baselineTeamScore = baselineTeamScore;
    this.scoreScale = scoreScale;
    this.kernels = [
      { weight: 0.65, beta: betas[0] },
      { weight: 0.35, beta: betas[1] },
    ];
    this.teams = new Map();
  }

  _getState(team) {
    let st = this.teams.get(team);
    if (!st) {
      st = {
        offPace: new RecursiveHawkesProcess({ mu: 0, kernels: this.kernels }),
        defPace: new RecursiveHawkesProcess({ mu: 0, kernels: this.kernels }),
        totalSurplus: new RecursiveHawkesProcess({
          mu: 0,
          kernels: this.kernels,
        }),
        games: 0,
      };
      this.teams.set(team, st);
    }
    return st;
  }

  getMatchupPaceFeatures(homeTeam, awayTeam, dayNum) {
    const h = this._getState(homeTeam);
    const a = this._getState(awayTeam);

    const homeOffPace = h.offPace.intensityAt(dayNum);
    const homeDefPace = h.defPace.intensityAt(dayNum);
    const awayOffPace = a.offPace.intensityAt(dayNum);
    const awayDefPace = a.defPace.intensityAt(dayNum);

    const homeScoringPace = h.totalSurplus.intensityAt(dayNum);
    const awayScoringPace = a.totalSurplus.intensityAt(dayNum);
    const combinedScoringPace = homeScoringPace + awayScoringPace;
    const attackVsDefensePace =
      0.5 * (homeOffPace + awayDefPace + awayOffPace + homeDefPace);

    return {
      homeOffPace,
      homeDefPace,
      awayOffPace,
      awayDefPace,
      homeScoringPace,
      awayScoringPace,
      combinedScoringPace,
      attackVsDefensePace,
      minTeamGames: Math.min(h.games, a.games),
    };
  }

  recordMatch({ homeTeam, awayTeam, dayNum, homeScore, awayScore }) {
    const h = this._getState(homeTeam);
    const a = this._getState(awayTeam);

    const hOff = (homeScore - this.baselineTeamScore) / this.scoreScale;
    const aOff = (awayScore - this.baselineTeamScore) / this.scoreScale;
    const totSurplus =
      (homeScore + awayScore - 2 * this.baselineTeamScore) /
      (this.scoreScale * 1.414);

    h.offPace.recordEvent(dayNum, hOff);
    h.defPace.recordEvent(dayNum, aOff);
    h.totalSurplus.recordEvent(dayNum, totSurplus);
    h.games += 1;

    a.offPace.recordEvent(dayNum, aOff);
    a.defPace.recordEvent(dayNum, hOff);
    a.totalSurplus.recordEvent(dayNum, totSurplus);
    a.games += 1;
  }
}

/* ============================================================================
 * 3. LOCAL-FAULT 500 KM TEMPORAL RESONANCE (TIER VII / 105° H2O / 46 DIURNAL)
 * ============================================================================ */

let cachedLocalFaultMasks = null;

function buildMaskFromValues(values, maxDays = 2559, tolDays = 1) {
  const mask = new Uint8Array(maxDays + 2);
  for (const v of values) {
    const c = Math.round(v);
    for (
      let d = Math.max(1, c - tolDays);
      d <= Math.min(maxDays, c + tolDays);
      d += 1
    ) {
      mask[d] = 1;
    }
  }
  return mask;
}

/**
 * Build exact `±1d` interval lookup masks (`1..2559` days) for:
 *   - Ophis Tier VII (`8D / 9D / 10D`, 17 apex harmonics)
 *   - `105°` Hydrogen (`105*k` & `106.53125*k` + MSRF `HYDROGEN_SPACING_ANGLE`)
 *   - `46` Diurnal Solar-Rotation Projections
 */
export function buildLocalFaultResonanceMasks(maxDays = 2559, tolDays = 1) {
  if (cachedLocalFaultMasks && maxDays === 2559 && tolDays === 1) {
    return cachedLocalFaultMasks;
  }

  const tier7Vals = [
    ...TIER_VII_BANDS['VII-Ceta (8D)'],
    ...TIER_VII_BANDS['VII-Beta (9D)'],
    ...TIER_VII_BANDS['VII-Alpha (10D)'],
  ];

  const msrf = loadMsrf631Hierarchy();
  const hydVals = new Set();
  for (let k = 1; k * 105 <= maxDays; k += 1) hydVals.add(k * 105);
  for (
    let k = 1;
    Math.round(k * HYDROGEN_SOLAR_HARMONIC_DAYS) <= maxDays;
    k += 1
  ) {
    hydVals.add(Math.round(k * HYDROGEN_SOLAR_HARMONIC_DAYS));
  }
  for (const e of msrf.entries) {
    if (
      e.filterFamilies &&
      e.filterFamilies.includes(
        MSRF_SIX_FILTER_FAMILIES.HYDROGEN_SPACING_ANGLE,
      ) &&
      e.value <= maxDays
    ) {
      hydVals.add(Math.round(e.value));
    }
  }

  const diurnal46Vals = buildDiurnalSolarProjections(maxDays).projections.map(
    (p) => p.roundedDays,
  );

  const masks = {
    maxDays,
    tolDays,
    tier7Mask: buildMaskFromValues(tier7Vals, maxDays, tolDays),
    hydrogenMask: buildMaskFromValues([...hydVals], maxDays, tolDays),
    diurnal46Mask: buildMaskFromValues(diurnal46Vals, maxDays, tolDays),
  };
  if (maxDays === 2559 && tolDays === 1) cachedLocalFaultMasks = masks;
  return masks;
}

/**
 * Evaluate strictly causal local-fault temporal resonance (`R = 500 km`,
 * prior `M >= 6.0` ruptures strictly `< timeDays` in `[1..2559]d` inside the
 * SAME tectonic zone) for Ophis Tier VII (`8D/9D/10D`), `105°` Hydrogen
 * (`105k/106.53d`), and `46` Diurnal intervals.
 *
 * @param {{
 *   lat: number,
 *   lon: number,
 *   timeDays: number,
 *   priorM60Events: Array<{ lat: number, lon: number, timeDays: number, mag: number }>,
 *   radiusKm?: number,
 *   maxDays?: number,
 *   masks?: ReturnType<typeof buildLocalFaultResonanceMasks>,
 * }} params
 */
export function queryLocalFaultResonance({
  lat,
  lon,
  timeDays,
  priorM60Events,
  radiusKm = 500,
  maxDays = 2559,
  masks = buildLocalFaultResonanceMasks(maxDays, 1),
}) {
  // Binary search for largest index with `ev.timeDays < timeDays`
  let lo = 0;
  let hi = priorM60Events.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (priorM60Events[mid].timeDays < timeDays) lo = mid + 1;
    else hi = mid;
  }

  let priorM60Count = 0;
  let tier7Hits = 0;
  let hydrogenHits = 0;
  let diurnal46Hits = 0;

  for (let i = lo - 1; i >= 0; i -= 1) {
    const ev = priorM60Events[i];
    const dt = timeDays - ev.timeDays;
    if (dt > maxDays) break;
    if (dt < 1.0) continue;
    // Fast latitude pre-filter (~111.32 km/deg) before Haversine
    if (Math.abs(ev.lat - lat) > radiusKm / 111.0 + 0.5) continue;
    const distKm = haversineDistanceKm(lat, lon, ev.lat, ev.lon);
    if (distKm > radiusKm) continue;

    priorM60Count += 1;
    const dtInt = Math.min(maxDays, Math.round(dt));
    if (masks.tier7Mask[dtInt] === 1) tier7Hits += 1;
    if (masks.hydrogenMask[dtInt] === 1) hydrogenHits += 1;
    if (masks.diurnal46Mask[dtInt] === 1) diurnal46Hits += 1;
  }

  const denom = Math.max(1, priorM60Count);
  const anyResonance = tier7Hits > 0 || hydrogenHits > 0 || diurnal46Hits > 0;
  const totalHits = tier7Hits + hydrogenHits + diurnal46Hits;

  return {
    priorM60Count,
    tier7Hits,
    hydrogenHits,
    diurnal46Hits,
    tier7Hit: tier7Hits > 0,
    hydrogenHit: hydrogenHits > 0,
    diurnal46Hit: diurnal46Hits > 0,
    anyResonance,
    tier7Rate: priorM60Count > 0 ? tier7Hits / denom : 0,
    hydrogenRate: priorM60Count > 0 ? hydrogenHits / denom : 0,
    diurnal46Rate: priorM60Count > 0 ? diurnal46Hits / denom : 0,
    totalResonanceDensity: priorM60Count > 0 ? totalHits / denom : 0,
  };
}

/* ============================================================================
 * 4. ZECHAR & JORDAN (2008) CSEP REFERENCE-INTENSITY MOLCHAN ERROR DIAGRAM
 * ============================================================================ */

/**
 * Compute the canonical **Zechar & Jordan (2008) CSEP Reference-Intensity
 * Molchan Error Diagram** strictly over active eligible tectonic cells
 * (zero aseismic ocean dilution!):
 *
 *   - `τ_active`: uniform active eligible cell-day alarm fraction
 *   - `τ_RI`: Discovery-Seismicity-Weighted Reference-Intensity alarm fraction
 *   - `ν`: target miss rate (`Recall = 1 - ν`)
 *   - `G`: Probability Gain `G = (1 - ν) / τ_RI`
 *   - `ASS`: canonical CSEP Area Skill Score `∫₀¹ (1 - ν(τ_RI)) dτ_RI ∈ [0, 1]`
 *            (`H₀ random baseline = 0.500`)
 *   - `MSS`: centered Molchan Skill Score `MSS = 2 * ASS - 1 ∈ [-1, +1]`
 *            (`H₀ random baseline = 0.000`)
 *
 * Also grades 3 operational HUD alarm tiers (`WATCH`, `WARNING`, `CRITICAL_LAIC`).
 *
 * @param {{
 *   backgroundScores: ArrayLike<number>,
 *   backgroundRiWeights: ArrayLike<number>,
 *   backgroundActiveWeights?: ArrayLike<number>,
 *   targetScores: ArrayLike<number>,
 *   tierNames?: string[],
 *   backgroundTierFlags?: Record<string, Uint8Array | ArrayLike<number>>,
 *   targetTierFlags?: Record<string, Uint8Array | ArrayLike<number>>,
 *   numCurvePoints?: number,
 * }} params
 */
export function computeCsepMolchanDiagram({
  backgroundScores,
  backgroundRiWeights,
  backgroundActiveWeights = null,
  targetScores,
  tierNames = ['WATCH', 'WARNING', 'CRITICAL_LAIC'],
  backgroundTierFlags = {},
  targetTierFlags = {},
  numCurvePoints = 100,
}) {
  const m = backgroundScores.length;
  const nTargets = targetScores.length;
  if (m === 0 || nTargets === 0) {
    return {
      nBackgroundCellDays: m,
      nTargets,
      assRI: 0.5,
      mssRI: 0.0,
      assActive: 0.5,
      mssActive: 0.0,
      curve: [],
      tiers: {},
    };
  }

  // Normalize RI weights and Active uniform weights strictly to sum = 1
  let sumRi = 0;
  let sumAct = 0;
  for (let i = 0; i < m; i += 1) {
    sumRi += Math.max(0, backgroundRiWeights[i]);
    sumAct += backgroundActiveWeights
      ? Math.max(0, backgroundActiveWeights[i])
      : 1;
  }
  const invRi = sumRi > 0 ? 1 / sumRi : 1 / m;
  const invAct = sumAct > 0 ? 1 / sumAct : 1 / m;

  // Sort background indices by descending alarm score (exact Molchan sweep)
  const bgOrder = new Int32Array(m);
  for (let i = 0; i < m; i += 1) bgOrder[i] = i;
  bgOrder.sort((a, b) => backgroundScores[b] - backgroundScores[a]);

  const sortedTargets = Float64Array.from(targetScores).sort((a, b) => b - a);

  // Exact tie-safe trapezoidal integration of (τ, 1 - ν) as threshold sweeps +∞ -> -∞
  // Group identical score blocks so tied scores produce diagonal segments (exact CSEP tie handling!)
  let cumRi = 0;
  let cumAct = 0;
  let tPtr = 0;

  let prevTauRi = 0;
  let prevTauAct = 0;
  let prevRecall = 0;
  let assRI = 0;
  let assActive = 0;

  const fullCurve = [
    { tauRI: 0, tauActive: 0, missRate: 1, recall: 0, gainRI: 0 },
  ];

  // Consume any targets strictly above max(backgroundScores) at τ = 0 (vertical jump)
  const maxBgScore = backgroundScores[bgOrder[0]];
  while (tPtr < nTargets && sortedTargets[tPtr] > maxBgScore + 1e-12) {
    tPtr += 1;
  }
  if (tPtr > 0) {
    prevRecall = tPtr / nTargets;
    fullCurve.push({
      tauRI: 0,
      tauActive: 0,
      missRate: 1 - prevRecall,
      recall: prevRecall,
      gainRI: 0,
    });
  }

  let i = 0;
  while (i < m) {
    const scoreVal = backgroundScores[bgOrder[i]];
    // Consume all background points sharing this score value (within 1e-12)
    while (
      i < m &&
      Math.abs(backgroundScores[bgOrder[i]] - scoreVal) <= 1e-12
    ) {
      const idx = bgOrder[i];
      cumRi += Math.max(0, backgroundRiWeights[idx]) * invRi;
      cumAct +=
        (backgroundActiveWeights
          ? Math.max(0, backgroundActiveWeights[idx])
          : 1) * invAct;
      i += 1;
    }
    // Consume all target events with score >= scoreVal - 1e-12
    while (tPtr < nTargets && sortedTargets[tPtr] >= scoreVal - 1e-12) {
      tPtr += 1;
    }

    const tauRI = Math.min(1, cumRi);
    const tauActive = Math.min(1, cumAct);
    const recall = tPtr / nTargets;
    const missRate = 1 - recall;

    assRI += 0.5 * (prevRecall + recall) * (tauRI - prevTauRi);
    assActive += 0.5 * (prevRecall + recall) * (tauActive - prevTauAct);

    prevTauRi = tauRI;
    prevTauAct = tauActive;
    prevRecall = recall;

    fullCurve.push({
      tauRI,
      tauActive,
      missRate,
      recall,
      gainRI: tauRI > 1e-9 ? recall / tauRI : 0,
    });
  }

  // Final anchor to (1, 1) if any targets fell below min background score
  if (prevTauRi < 1 - 1e-12 || prevRecall < 1 - 1e-12) {
    assRI += 0.5 * (prevRecall + 1) * (1 - prevTauRi);
    assActive += 0.5 * (prevRecall + 1) * (1 - prevTauAct);
    fullCurve.push({
      tauRI: 1,
      tauActive: 1,
      missRate: 0,
      recall: 1,
      gainRI: 1,
    });
  }

  // Downsample curve cleanly for compact manifest reporting
  const curve = [];
  const step = Math.max(1, Math.floor(fullCurve.length / numCurvePoints));
  for (let k = 0; k < fullCurve.length; k += step) {
    const pt = fullCurve[k];
    curve.push({
      tauRI: Math.round(pt.tauRI * 10000) / 10000,
      tauActive: Math.round(pt.tauActive * 10000) / 10000,
      missRate: Math.round(pt.missRate * 10000) / 10000,
      recall: Math.round(pt.recall * 10000) / 10000,
      gainRI: Math.round(pt.gainRI * 1000) / 1000,
    });
  }
  const lastPt = fullCurve[fullCurve.length - 1];
  if (curve.length === 0 || curve[curve.length - 1].tauRI < 0.9999) {
    curve.push({
      tauRI: Math.round(lastPt.tauRI * 10000) / 10000,
      tauActive: Math.round(lastPt.tauActive * 10000) / 10000,
      missRate: Math.round(lastPt.missRate * 10000) / 10000,
      recall: Math.round(lastPt.recall * 10000) / 10000,
      gainRI: Math.round(lastPt.gainRI * 1000) / 1000,
    });
  }

  // Grade operational HUD tiers (WATCH / WARNING / CRITICAL_LAIC)
  const tiers = {};
  for (const tier of tierNames) {
    const bgFlags = backgroundTierFlags[tier];
    const tgFlags = targetTierFlags[tier];
    if (!bgFlags || !tgFlags) continue;

    let tierRi = 0;
    let tierAct = 0;
    for (let k = 0; k < m; k += 1) {
      if (bgFlags[k]) {
        tierRi += Math.max(0, backgroundRiWeights[k]) * invRi;
        tierAct +=
          (backgroundActiveWeights
            ? Math.max(0, backgroundActiveWeights[k])
            : 1) * invAct;
      }
    }
    let hits = 0;
    for (let k = 0; k < nTargets; k += 1) {
      if (tgFlags[k]) hits += 1;
    }
    const recall = hits / nTargets;
    const missRate = 1 - recall;
    const gainRI = tierRi > 1e-9 ? recall / tierRi : 0;
    const gainActive = tierAct > 1e-9 ? recall / tierAct : 0;
    const exactMolchanP = exactBinomialUpperTailP(
      nTargets,
      hits,
      Math.max(1e-9, Math.min(1, tierRi)),
    );

    tiers[tier] = {
      nTargets,
      hits,
      tauRI: Math.round(tierRi * 100000) / 100000,
      tauActive: Math.round(tierAct * 100000) / 100000,
      missRate: Math.round(missRate * 100000) / 100000,
      recall: Math.round(recall * 100000) / 100000,
      probabilityGainRI: Math.round(gainRI * 1000) / 1000,
      probabilityGainActive: Math.round(gainActive * 1000) / 1000,
      skillExcessRI: Math.round((recall - tierRi) * 100000) / 100000,
      exactMolchanP: Math.round(exactMolchanP * 100000) / 100000,
    };
  }

  const assRiRound = Math.round(assRI * 100000) / 100000;
  const mssRiRound = Math.round((2 * assRI - 1) * 100000) / 100000;
  const assActRound = Math.round(assActive * 100000) / 100000;
  const mssActRound = Math.round((2 * assActive - 1) * 100000) / 100000;

  return {
    nBackgroundCellDays: m,
    nTargets,
    assRI: assRiRound,
    mssRI: mssRiRound,
    assActive: assActRound,
    mssActive: mssActRound,
    curve,
    tiers,
  };
}

/**
 * Fast exact causal chronological sweep across ALL active eligible `5° × 5°`
 * tectonic cells (`n >= 40` historical `M >= 5.0` quakes in `R = 500 km` during
 * `1973–2004` Discovery — eliminating ~80% aseismic ocean/craton dead zones!)
 * over the Holdout window (`2005–2026`), computing exact `Aki-Utsu b(t)`,
 * `Ogata ETAS`, and `±3.0d Eclipse/Syzygy` states for Zechar & Jordan `CSEP`
 * Molchan calibration.
 *
 * Uses O(1) incremental exponential decay per active cell so ~300,000+ cell-days
 * evaluate in ~1–2 seconds with exact parity to `SeismicSpatialGridIndex`.
 *
 * @param {{
 *   events: Array<{ timeDays: number, dayNum: number, year: number, lat: number, lon: number, mag: number }>,
 *   grid: import('./hawkesPointProcess.mjs').SeismicSpatialGridIndex,
 *   frozenThresholds: { etasQ65: number, etasQ75: number, burstQ65: number, burstQ75: number },
 *   scoreFn: (state: { etasLog: number, etasBurstRatio: number, isBValueDrop: boolean, zB: number, tidal3d: boolean }) => number,
 *   holdStartDay: number,
 *   holdEndDay: number,
 *   stepDays?: number,
 *   cellDeg?: number,
 *   radiusKm?: number,
 *   minEvents?: number,
 * }} params
 */
export function buildActiveCellTimeMolchanPanel({
  events,
  grid,
  frozenThresholds,
  scoreFn,
  holdStartDay,
  holdEndDay,
  stepDays = 5,
  cellDeg = 5,
  radiusKm = 500,
  minEvents = 40,
}) {
  const nLat = Math.ceil(180 / cellDeg);
  const nLon = Math.ceil(360 / cellDeg);
  const discEndTime = holdStartDay;

  // Count strictly Discovery (`year <= 2004`) M >= 5.0 seismicity per 5°×5° cell
  const discCellCounts = new Int32Array(nLat * nLon);
  for (let i = 0; i < events.length; i += 1) {
    const ev = events[i];
    if (ev.timeDays >= discEndTime) break;
    const lb = Math.max(
      0,
      Math.min(nLat - 1, Math.floor((ev.lat + 90) / cellDeg)),
    );
    const wrapped = (((ev.lon + 180) % 360) + 360) % 360;
    const ob = Math.max(0, Math.min(nLon - 1, Math.floor(wrapped / cellDeg)));
    discCellCounts[lb * nLon + ob] += 1;
  }

  // Identify strictly active eligible tectonic cells (`n >= 40` historical M >= 5.0 within 500 km in Discovery)
  const activeCells = [];
  for (let lb = 0; lb < nLat; lb += 1) {
    const lat = -90 + (lb + 0.5) * cellDeg;
    for (let ob = 0; ob < nLon; ob += 1) {
      const lon = -180 + (ob + 0.5) * cellDeg;
      const st = grid.queryCausalState({
        lat,
        lon,
        timeDays: discEndTime,
        radiusKm,
        minEvents,
      });
      if (st.availN >= minEvents) {
        const boxCount = discCellCounts[lb * nLon + ob];
        activeCells.push({
          cellKey: lb * nLon + ob,
          lat,
          lon,
          discBoxCount: boxCount,
          discNeighborhoodCount: st.availN,
        });
      }
    }
  }

  // Build Holdout evaluation timestamps every `stepDays` + memoized ±3.0d tidal window
  const sampleDays = [];
  for (let d = holdStartDay; d <= holdEndDay; d += stepDays) {
    sampleDays.push(d);
  }
  const nSteps = sampleDays.length;
  const tidalFlags = new Uint8Array(nSteps);
  for (let s = 0; s < nSteps; s += 1) {
    const utcMs = sampleDays[s] * MILLIS_PER_DAY + 12 * 3600 * 1000;
    const w = evaluateV12LunarAndEclipseWindow(utcMs, {
      lunarToleranceDays: 3.0,
      eclipseToleranceDays: 3.0,
    });
    tidalFlags[s] = w.inEclipseWindow || w.inSyzygyWindow ? 1 : 0;
  }

  const nCells = activeCells.length;
  const totalPoints = nCells * nSteps;
  const backgroundScores = new Float64Array(totalPoints);
  const backgroundRiWeights = new Float64Array(totalPoints);
  const backgroundActiveWeights = new Float64Array(totalPoints);
  const watchFlags = new Uint8Array(totalPoints);
  const warningFlags = new Uint8Array(totalPoints);
  const criticalFlags = new Uint8Array(totalPoints);

  const kernels = DEFAULT_ETAS_KERNELS;
  const nK = kernels.length;
  const d0Sq = 50 * 50;
  const mc = 5.0;
  const deltaM = 0.1;

  // Sweep each active cell forward in time in O(localEvents + nSteps)
  let outPtr = 0;
  for (let c = 0; c < nCells; c += 1) {
    const cell = activeCells[c];
    const { lat, lon, discBoxCount } = cell;

    // Collect all events within R = 500 km of this cell center chronologically
    const latRadiusDeg = radiusKm / 111.32;
    const cosLat = Math.max(0.12, Math.cos((lat * Math.PI) / 180));
    const lonRadiusDeg = Math.min(180, latRadiusDeg / cosLat);
    const latSpan = Math.ceil(latRadiusDeg / cellDeg) + 1;
    const lonSpan = Math.min(
      Math.floor(nLon / 2),
      Math.ceil(lonRadiusDeg / cellDeg) + 1,
    );
    const centerLb = Math.floor(cell.cellKey / nLon);
    const centerOb = cell.cellKey % nLon;
    const minLb = Math.max(0, centerLb - latSpan);
    const maxLb = Math.min(nLat - 1, centerLb + latSpan);

    const localEvs = [];
    const lonBins = [];
    if (lonSpan * 2 + 1 >= nLon) {
      for (let ob = 0; ob < nLon; ob += 1) lonBins.push(ob);
    } else {
      for (let dl = -lonSpan; dl <= lonSpan; dl += 1) {
        lonBins.push((centerOb + dl + nLon) % nLon);
      }
    }

    for (let lb = minLb; lb <= maxLb; lb += 1) {
      const rowOff = lb * nLon;
      for (let li = 0; li < lonBins.length; li += 1) {
        const bucket = grid.cells.get(rowOff + lonBins[li]);
        if (!bucket) continue;
        for (let bi = 0; bi < bucket.length; bi += 1) {
          const ev = events[bucket[bi]];
          if (ev.timeDays >= holdEndDay + 1) break;
          const distKm = haversineDistanceKm(lat, lon, ev.lat, ev.lon);
          if (distKm <= radiusKm) {
            const kappa = Math.exp(Math.min(3.5, Math.max(0, ev.mag - mc)));
            const spatialG = 1 / (1 + (distKm * distKm) / d0Sq);
            localEvs.push({
              timeDays: ev.timeDays,
              mag: ev.mag,
              baseWeight: kappa * spatialG,
            });
          }
        }
      }
    }
    localEvs.sort((a, b) => a.timeDays - b.timeDays);

    // Exact recursive multi-scale ETAS accumulators + rolling ring of last 150 magnitudes
    const comp = new Float64Array(nK);
    let lastT = null;
    let evPtr = 0;
    const magRing = new Float64Array(150);
    let magCount = 0;

    for (let s = 0; s < nSteps; s += 1) {
      const t = sampleDays[s];
      while (evPtr < localEvs.length && localEvs[evPtr].timeDays < t) {
        const ev = localEvs[evPtr];
        if (lastT !== null) {
          const dt = ev.timeDays - lastT;
          if (dt > 0) {
            for (let k = 0; k < nK; k += 1) {
              comp[k] *= Math.exp(-kernels[k].beta * dt);
            }
          }
        }
        for (let k = 0; k < nK; k += 1) {
          comp[k] += ev.baseWeight * kernels[k].weight;
        }
        lastT = ev.timeDays;
        magRing[magCount % 150] = ev.mag;
        magCount += 1;
        evPtr += 1;
      }

      // Decay to query time `t` without mutating state
      let etasIntensity = 0;
      let etasShort = 0;
      let etasLong = 0;
      if (lastT !== null) {
        const dt = t - lastT;
        for (let k = 0; k < nK; k += 1) {
          const val = comp[k] * Math.exp(-kernels[k].beta * dt);
          etasIntensity += val;
          if (k <= 1) etasShort += val;
          if (k === nK - 1) etasLong += val;
        }
      }
      const etasLog = Math.log1p(etasIntensity);
      const etasBurstRatio = etasShort / (etasLong + 0.05);

      // Compute exact Aki-Utsu bShort (last 50) & bLong (last 150)
      const useLong = Math.min(150, magCount);
      const useShort = Math.min(50, magCount);
      let sumShort = 0;
      let sumLong = 0;
      for (let j = 0; j < useLong; j += 1) {
        const mVal = magRing[(magCount - 1 - j) % 150];
        sumLong += mVal;
        if (j < useShort) sumShort += mVal;
      }
      let isBValueDrop = false;
      let zB = 0;
      if (useLong >= minEvents) {
        const meanShort = sumShort / useShort;
        const meanLong = sumLong / useLong;
        const denomS = meanShort - (mc - deltaM / 2);
        const denomL = meanLong - (mc - deltaM / 2);
        if (denomS > 1e-6 && denomL > 1e-6) {
          const bS = Math.LOG10E / denomS;
          const bL = Math.LOG10E / denomL;
          const sigS = bS / Math.sqrt(useShort);
          const sigL = bL / Math.sqrt(useLong);
          const deltaB = bS - bL;
          zB = deltaB / Math.sqrt(sigS * sigS + sigL * sigL);
          isBValueDrop = deltaB <= -0.15 || zB <= -1.5;
        }
      }

      const tidal3d = tidalFlags[s] === 1;
      const isWatch =
        etasLog >= frozenThresholds.etasQ75 ||
        etasBurstRatio >= frozenThresholds.burstQ75;
      const isWarning = isBValueDrop && etasLog >= frozenThresholds.etasQ65;
      const isCritical = isWarning && tidal3d;

      backgroundScores[outPtr] = scoreFn({
        etasLog,
        etasBurstRatio,
        isBValueDrop,
        zB,
        tidal3d,
      });
      backgroundRiWeights[outPtr] = discBoxCount;
      backgroundActiveWeights[outPtr] = 1;
      watchFlags[outPtr] = isWatch ? 1 : 0;
      warningFlags[outPtr] = isWarning ? 1 : 0;
      criticalFlags[outPtr] = isCritical ? 1 : 0;
      outPtr += 1;
    }
  }

  return {
    totalEarthCells: nLat * nLon,
    activeEligibleCells: nCells,
    aseismicCellsExcluded: nLat * nLon - nCells,
    sampleTimeSlices: nSteps,
    stepDays,
    totalActiveCellDays: totalPoints,
    backgroundScores,
    backgroundRiWeights,
    backgroundActiveWeights,
    backgroundTierFlags: {
      WATCH: watchFlags,
      WARNING: warningFlags,
      CRITICAL_LAIC: criticalFlags,
    },
  };
}

/* ============================================================================
 * 5. GFZ Kp >= 6.0 (Ap >= 48, NOAA G2+ UTILITY GIC) SPACE-WEATHER SERIES
 * ============================================================================ */

export const BARTELS_ROTATION_DAYS = 27.2753;

/**
 * Build strictly causal daily predictors (`< curDay`, respecting the `minGapDays = 4`
 * onset refractory window) for **NOAA `G2+` Utility GIC Storms (`Kp >= 6.0` or
 * `Ap >= 48`)** across GFZ Potsdam (`1932–2026`):
 *   - `hawkesSeries`: Self-Exciting Storm Hawkes (`1/14d + 1/60d`, prior `G2+` storms `dt >= 4d`)
 *   - `bartelsSeries`: `27.2753d` Bartels Coronal-Hole Recurrence (`k = 1..4` harmonics, `σ = 1.5d`)
 *   - `hydrogenSeries`: `105°` Hydrogen Spacing (`105k ± 1d` & `106.53125k ± 1d`) prior-storm density
 *
 * @param {Array<{ dayNum: number, year: number, maxKp: number | null, ap: number | null }>} gfzDays
 * @param {{ minGapDays?: number }} [options]
 */
export function buildG2SpaceWeatherSeries(gfzDays, { minGapDays = 4 } = {}) {
  const startDayNum = gfzDays[0].dayNum;
  const endDayNum = gfzDays[gfzDays.length - 1].dayNum;
  const totalDays = endDayNum - startDayNum + 1;

  // Extract G2+ storm onsets (Kp >= 6.0 or Ap >= 48) with 4-day refractory separation
  const allOnsets = [];
  let lastOnset = -Infinity;
  for (let i = 0; i < gfzDays.length; i += 1) {
    const d = gfzDays[i];
    const isG2 =
      (d.maxKp !== null && d.maxKp >= 6.0) || (d.ap !== null && d.ap >= 48);
    if (!isG2) continue;
    if (d.dayNum - lastOnset >= minGapDays) {
      allOnsets.push({
        dayNum: d.dayNum,
        idx: d.dayNum - startDayNum,
        year: d.year,
        severity: Math.max(1.0, ((d.maxKp ?? 6.0) - 5.0) * 0.75),
      });
      lastOnset = d.dayNum;
    }
  }

  let holdStartIdx = totalDays;
  for (let i = 0; i < gfzDays.length; i += 1) {
    if (gfzDays[i].year >= 2005) {
      holdStartIdx = gfzDays[i].dayNum - startDayNum;
      break;
    }
  }

  const discOnsetIndices = [];
  const holdOnsetIndices = [];
  for (const o of allOnsets) {
    if (o.idx < 0 || o.idx >= totalDays) continue;
    if (o.idx < holdStartIdx) discOnsetIndices.push(o.idx);
    else holdOnsetIndices.push(o.idx);
  }

  const masks = buildLocalFaultResonanceMasks(2559, 1);
  const hydMask = masks.hydrogenMask;

  const hawkesSeries = new Float64Array(totalDays);
  const bartelsSeries = new Float64Array(totalDays);
  const hydrogenSeries = new Float64Array(totalDays);
  const hydrogenHitMask = new Uint8Array(totalDays);

  const stormHawkes = new RecursiveHawkesProcess({
    mu: 0,
    kernels: [
      { weight: 0.55, beta: 1 / 14 },
      { weight: 0.45, beta: 1 / 60 },
    ],
  });

  // Strictly causal pointers: only storms with `onsetDay <= curDay - minGapDays`
  let ptrEnd = 0;
  let ptrStartHyd = 0;
  let ptrStartBartels = 0;

  for (let idx = 0; idx < totalDays; idx += 1) {
    const curDay = startDayNum + idx;
    while (
      ptrEnd < allOnsets.length &&
      allOnsets[ptrEnd].dayNum <= curDay - minGapDays
    ) {
      stormHawkes.recordEvent(
        allOnsets[ptrEnd].dayNum,
        allOnsets[ptrEnd].severity,
      );
      ptrEnd += 1;
    }
    while (
      ptrStartHyd < ptrEnd &&
      curDay - allOnsets[ptrStartHyd].dayNum > 2559
    ) {
      ptrStartHyd += 1;
    }
    while (
      ptrStartBartels < ptrEnd &&
      curDay - allOnsets[ptrStartBartels].dayNum > 120
    ) {
      ptrStartBartels += 1;
    }

    hawkesSeries[idx] = stormHawkes.intensityAt(curDay);

    // Bartels 27.2753d coronal-hole recurrence kernel (k = 1..4 solar rotations, σ = 1.6d)
    let bartelsScore = 0;
    for (let k = ptrStartBartels; k < ptrEnd; k += 1) {
      const dt = curDay - allOnsets[k].dayNum;
      const sev = allOnsets[k].severity;
      for (let rot = 1; rot <= 4; rot += 1) {
        const diff = dt - rot * BARTELS_ROTATION_DAYS;
        if (Math.abs(diff) <= 6.0) {
          const rotWeight = Math.pow(0.72, rot - 1);
          bartelsScore +=
            sev * rotWeight * Math.exp(-0.5 * (diff / 1.6) * (diff / 1.6));
        }
      }
    }
    bartelsSeries[idx] = bartelsScore;

    // Causal 105° Hydrogen Spacing (`105k ± 1d` & `106.53d * k ± 1d`) prior-storm density
    const priorN = ptrEnd - ptrStartHyd;
    if (priorN > 0) {
      let hydHits = 0;
      for (let k = ptrStartHyd; k < ptrEnd; k += 1) {
        const dt = curDay - allOnsets[k].dayNum;
        if (dt >= 4 && dt <= 2559 && hydMask[dt] === 1) hydHits += 1;
      }
      hydrogenSeries[idx] = hydHits / priorN;
      if (hydHits > 0) hydrogenHitMask[idx] = 1;
    }
  }

  return {
    startDayNum,
    endDayNum,
    totalDays,
    discMinIdx: 0,
    discMaxIdx: Math.max(0, holdStartIdx - 1),
    holdMinIdx: holdStartIdx,
    holdMaxIdx: totalDays - 1,
    discOnsetIndices,
    holdOnsetIndices,
    hawkesSeries,
    bartelsSeries,
    hydrogenSeries,
    hydrogenHitMask,
  };
}
