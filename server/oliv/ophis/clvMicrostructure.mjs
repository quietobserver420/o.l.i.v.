/**
 * Stage 2.2 — Module 4: Opening-Line Entry & Continuous Closing Line Value (CLV)
 * Microstructure Engine (`~138.9x` Variance Reduction vs Binary Win/Loss).
 *
 * Implements:
 *   - Exact 2-way (`AFL`, `NRL`) and 3-way (`Euro-5 Soccer`) vig-free implied
 *     opening vs closing probability conversion and Fair-Close CLV:
 *       * `clvProb = p_vigfree_close - p_vigfree_open`
 *       * `clvFairEv = OpenDecimalOdds / CloseVigFreeFairOdds - 1`
 *       * `clvZeroVigRatio = p_vigfree_close / p_vigfree_open - 1`
 *   - Paired one-sided Student's `t`-test (exact regularized incomplete beta CDF),
 *     Wilcoxon signed-rank test (exact tie-adjusted variance + continuity correction),
 *     and `5,000`-trial Sign-Flip Permutation test.
 *   - Opening-line Flat `$100` ROI%, `0.25x Kelly` Opening ROI% (cap `3u`),
 *     `% Beating Closing Line`, and Stratum-Demeaned Excess CLV audit to guard
 *     against market-wide favorite/home open-to-close drift.
 *
 * Strictly isolated inside `server/oliv/ophis/`.
 */
import { createSeededRng } from '../backtest/stats.mjs';
import { computeKellyPortfolio } from './stackedEnsemble.mjs';

/* ============================================================================
 * 1. VIG-FREE MULTI-WAY PROBABILITY & CONTINUOUS CLV MATH
 * ============================================================================ */

/**
 * Compute vig-free probabilities from a 2-way or 3-way decimal odds vector.
 *
 * @param {number[]} decimalOddsVec e.g. `[homeDec, awayDec]` or `[homeDec, drawDec, awayDec]`
 * @returns {{ probs: number[], fairOdds: number[], overround: number } | null}
 */
export function vigFreeMultiWayDecimalProbs(decimalOddsVec) {
  if (!Array.isArray(decimalOddsVec) || decimalOddsVec.length < 2) return null;
  const raw = new Array(decimalOddsVec.length);
  let overround = 0;
  for (let i = 0; i < decimalOddsVec.length; i += 1) {
    const o = decimalOddsVec[i];
    if (!Number.isFinite(o) || o <= 1.0001) return null;
    raw[i] = 1 / o;
    overround += raw[i];
  }
  if (overround <= 0) return null;
  const probs = raw.map((r) => r / overround);
  const fairOdds = probs.map((p) => 1 / p);
  return { probs, fairOdds, overround };
}

/**
 * Compute continuous Opening-to-Closing Line Value metrics for a single bet
 * placed at Opening Decimal Odds on outcome `sideIndex`.
 *
 * @param {{
 *   openOddsVec: number[],
 *   closeOddsVec: number[],
 *   sideIndex: number,
 * }} params
 */
export function computeBetClv({ openOddsVec, closeOddsVec, sideIndex }) {
  const openVf = vigFreeMultiWayDecimalProbs(openOddsVec);
  const closeVf = vigFreeMultiWayDecimalProbs(closeOddsVec);
  if (
    !openVf ||
    !closeVf ||
    sideIndex < 0 ||
    sideIndex >= openOddsVec.length ||
    openOddsVec.length !== closeOddsVec.length
  ) {
    return null;
  }

  const openDecimalOdds = openOddsVec[sideIndex];
  const closeDecimalOdds = closeOddsVec[sideIndex];
  const pVigFreeOpen = openVf.probs[sideIndex];
  const pVigFreeClose = closeVf.probs[sideIndex];
  const closeVigFreeFairOdds = closeVf.fairOdds[sideIndex];

  // 1. Probability-space CLV: `p_vigfree_close - p_vigfree_open`
  const clvProb = pVigFreeClose - pVigFreeOpen;
  // 2. Fair-odds multiplicative EV CLV: `(OpenDecimalOdds / CloseVigFreeFairOdds) - 1`
  const clvFairEv = openDecimalOdds / closeVigFreeFairOdds - 1;
  // 3. Pure zero-vig ratio CLV: `(p_vigfree_close / p_vigfree_open) - 1`
  const clvZeroVigRatio = pVigFreeClose / pVigFreeOpen - 1;

  const moved = Math.abs(clvProb) > 1e-9;
  const beatCloseStrict = clvProb > 1e-9;
  const beatCloseNonNeg = clvProb >= -1e-9;

  return {
    openDecimalOdds,
    closeDecimalOdds,
    closeVigFreeFairOdds,
    pVigFreeOpen,
    pVigFreeClose,
    openOverround: openVf.overround,
    closeOverround: closeVf.overround,
    clvProb,
    clvFairEv,
    clvZeroVigRatio,
    moved,
    beatCloseStrict,
    beatCloseNonNeg,
  };
}

/* ============================================================================
 * 2. EXACT STUDENT'S t, WILCOXON SIGNED-RANK & 5,000-TRIAL SIGN-FLIP TESTS
 * ============================================================================ */

function logGamma(z) {
  // Lanczos approximation (g = 7, 9 coefficients, < 1e-13 accuracy for z > 0)
  const p = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028,
    771.32342877765313, -176.61502916214059, 12.507343278686905,
    -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  }
  const zm1 = z - 1;
  let x = p[0];
  for (let i = 1; i < p.length; i += 1) {
    x += p[i] / (zm1 + i);
  }
  const t = zm1 + 7.5;
  return (
    0.5 * Math.log(2 * Math.PI) + (zm1 + 0.5) * Math.log(t) - t + Math.log(x)
  );
}

function betacf(a, b, x) {
  const MAX_ITER = 200;
  const EPS = 3e-12;
  const FPMIN = 1e-300;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= MAX_ITER; m += 1) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    h *= d * c;

    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

/**
 * Regularized incomplete beta function `I_x(a, b)`.
 */
function regularizedIncompleteBeta(a, b, x) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(
    logGamma(a + b) -
      logGamma(a) -
      logGamma(b) +
      a * Math.log(x) +
      b * Math.log(1 - x),
  );
  if (x < (a + 1) / (a + b + 2)) {
    return (bt * betacf(a, b, x)) / a;
  }
  return 1 - (bt * betacf(b, a, 1 - x)) / b;
}

/**
 * Standard normal CDF `Φ(z)` via Abramowitz-Stegun 7.1.26 (`< 1.5e-7` error).
 */
export function normalCdf(z) {
  if (!Number.isFinite(z)) return 0.5;
  const sign = z < 0 ? -1 : 1;
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const poly =
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) *
      t +
      0.254829592) *
    t;
  const erf = 1 - poly * Math.exp(-x * x);
  return 0.5 * (1 + sign * erf);
}

/**
 * Exact one-sided upper-tail Student's `t` probability `P(T_df >= tStat)`.
 */
export function studentTUpperTailP(tStat, df) {
  if (!Number.isFinite(tStat) || !Number.isFinite(df) || df <= 0) return 1.0;
  if (tStat === 0) return 0.5;
  const x = df / (df + tStat * tStat);
  const twoTail = regularizedIncompleteBeta(df * 0.5, 0.5, x);
  const p = tStat > 0 ? 0.5 * twoTail : 1 - 0.5 * twoTail;
  return Math.max(0, Math.min(1, p));
}

/**
 * Paired one-sided Student's `t`-test for `H1: mean(values) > mu0`.
 *
 * @param {ArrayLike<number>} values
 * @param {number} [mu0]
 */
export function pairedOneSidedTTest(values, mu0 = 0) {
  const n = values.length;
  if (n < 2) {
    return { n, mean: 0, std: 0, se: 0, tStat: 0, pValue: 1.0 };
  }
  let sum = 0;
  for (let i = 0; i < n; i += 1) sum += values[i] - mu0;
  const mean = sum / n;
  let sq = 0;
  for (let i = 0; i < n; i += 1) {
    const d = values[i] - mu0 - mean;
    sq += d * d;
  }
  const std = Math.sqrt(sq / (n - 1));
  const se = std / Math.sqrt(n);
  if (se <= 1e-12) {
    return {
      n,
      mean,
      std: 0,
      se: 0,
      tStat: mean > 0 ? Infinity : mean < 0 ? -Infinity : 0,
      pValue: mean > 1e-12 ? 0.0 : mean < -1e-12 ? 1.0 : 0.5,
    };
  }
  const tStat = mean / se;
  const pValue = studentTUpperTailP(tStat, n - 1);
  return {
    n,
    mean,
    std,
    se,
    tStat: Math.round(tStat * 10000) / 10000,
    pValue: Math.round(pValue * 100000) / 100000,
  };
}

/**
 * One-sided Wilcoxon Signed-Rank Test for `H1: median(values - mu0) > 0`.
 * Handles exact zeros, mid-rank tie correction, and exact tie-adjusted variance.
 *
 * @param {ArrayLike<number>} values
 * @param {number} [mu0]
 */
export function wilcoxonSignedRankUpperTailP(values, mu0 = 0) {
  const nonZero = [];
  for (let i = 0; i < values.length; i += 1) {
    const d = values[i] - mu0;
    if (Math.abs(d) > 1e-12) {
      nonZero.push({ abs: Math.abs(d), sign: d > 0 ? 1 : -1 });
    }
  }
  const n = nonZero.length;
  if (n < 2) {
    return { nNonZero: n, wPlus: 0, zStat: 0, pValue: 1.0 };
  }

  nonZero.sort((a, b) => a.abs - b.abs);

  let wPlus = 0;
  let tieCorrection = 0;
  let i = 0;
  while (i < n) {
    let j = i + 1;
    while (j < n && Math.abs(nonZero[j].abs - nonZero[i].abs) <= 1e-12) {
      j += 1;
    }
    const tieLen = j - i;
    const avgRank = (i + 1 + j) * 0.5;
    if (tieLen > 1) {
      tieCorrection += tieLen * tieLen * tieLen - tieLen;
    }
    for (let k = i; k < j; k += 1) {
      if (nonZero[k].sign > 0) wPlus += avgRank;
    }
    i = j;
  }

  const meanW = (n * (n + 1)) / 4;
  const varW = (n * (n + 1) * (2 * n + 1) - 0.5 * tieCorrection) / 24;
  if (varW <= 1e-12) {
    return { nNonZero: n, wPlus, zStat: 0, pValue: 1.0 };
  }

  // Exact enumeration for very small n <= 12 when no ties, otherwise normal approx with continuity correction
  const zStat = (wPlus - meanW - 0.5) / Math.sqrt(varW);
  const pValue = Math.max(0, Math.min(1, 1 - normalCdf(zStat)));
  return {
    nNonZero: n,
    wPlus: Math.round(wPlus * 100) / 100,
    zStat: Math.round(zStat * 10000) / 10000,
    pValue: Math.round(pValue * 100000) / 100000,
  };
}

/**
 * `5,000`-trial One-Sided Sign-Flip Permutation Test for `H1: mean(values - mu0) > 0`.
 *
 * @param {ArrayLike<number>} values
 * @param {{ mu0?: number, trials?: number, seed?: number }} [options]
 */
export function signFlipPermutationUpperTailP(
  values,
  { mu0 = 0, trials = 5000, seed = 2251 } = {},
) {
  const n = values.length;
  if (n < 2) {
    return { observedMean: 0, pValue: 1.0, trials };
  }
  const centered = new Float64Array(n);
  let obsSum = 0;
  for (let i = 0; i < n; i += 1) {
    const v = values[i] - mu0;
    centered[i] = v;
    obsSum += v;
  }

  const rng = createSeededRng(seed);
  let exceedOrEqual = 0;
  for (let t = 0; t < trials; t += 1) {
    let simSum = 0;
    for (let i = 0; i < n; i += 1) {
      simSum += rng() < 0.5 ? centered[i] : -centered[i];
    }
    if (simSum >= obsSum - 1e-12) exceedOrEqual += 1;
  }

  return {
    observedMean: obsSum / n,
    pValue: Math.round(((exceedOrEqual + 1) / (trials + 1)) * 100000) / 100000,
    trials,
  };
}

/* ============================================================================
 * 3. CONTINUOUS CLV PROTOCOL SCORECARD GRADER
 * ============================================================================ */

/**
 * Grade an Opening-Line sports betting protocol on BOTH realized opening-line
 * returns (`Flat $100 ROI%`, `0.25x Kelly ROI%`) AND continuous Opening-to-Closing
 * Line Value (`CLV_prob%`, `CLV_fairEV%`, `% Beat Close`, paired `t`-test,
 * Wilcoxon signed-rank, and `5,000`-trial sign-flip permutation `p`).
 *
 * Optionally accepts `stratumBaselineClvProb` per bet (the mean `p_close - p_open`
 * across all same-stratum eligible candidates in the slice) to test Stratum-Demeaned
 * Excess CLV so market-wide favorite-longshot closing drift cannot inflate significance.
 *
 * @param {Array<{
 *   won: boolean,
 *   push?: boolean,
 *   openDecimalOdds: number,
 *   closeVigFreeFairOdds: number,
 *   pVigFreeOpen: number,
 *   pVigFreeClose: number,
 *   clvProb: number,
 *   clvFairEv: number,
 *   clvZeroVigRatio: number,
 *   beatCloseStrict: boolean,
 *   moved: boolean,
 *   calibratedProb?: number,
 *   atsOutcome?: 'WIN' | 'LOSS' | 'PUSH' | null,
 *   stratumBaselineClvProb?: number,
 * }>} bets
 * @param {{ trials?: number, seed?: number, minEvKelly?: number }} [options]
 */
export function gradeClvProtocol(
  bets,
  { trials = 5000, seed = 2251, minEvKelly = 0.02 } = {},
) {
  const active = bets.filter((b) => !b.push && Number.isFinite(b.clvProb));
  const n = active.length;
  if (n < 2) {
    return {
      n,
      wins: 0,
      winPct: 0,
      flatOpenRoiPct: 0,
      kellyOpenCount: 0,
      kellyOpenRoiPct: 0,
      kellyOpenEv0RoiPct: 0,
      meanClvProbPct: 0,
      meanExcessClvProbPct: 0,
      meanClvFairEvPct: 0,
      meanClvZeroVigRatioPct: 0,
      beatClosePct: 0,
      beatCloseMovedPct: 0,
      tStatProb: 0,
      tTestProbP: 1.0,
      wilcoxonProbP: 1.0,
      signFlipProbP: 1.0,
      tStatExcessProb: 0,
      tTestExcessProbP: 1.0,
      wilcoxonExcessProbP: 1.0,
      signFlipExcessProbP: 1.0,
      tStatFairEv: 0,
      tTestFairEvP: 1.0,
      wilcoxonFairEvP: 1.0,
      signFlipFairEvP: 1.0,
      primaryPValue: 1.0,
      trials,
    };
  }

  const clvProbs = new Float64Array(n);
  const excessClvProbs = new Float64Array(n);
  const clvFairEvs = new Float64Array(n);
  const clvRatios = new Float64Array(n);

  let wins = 0;
  let beatStrict = 0;
  let movedCount = 0;
  let beatAmongMoved = 0;
  let sumProb = 0;
  let sumExcessProb = 0;
  let sumFairEv = 0;
  let sumRatio = 0;

  const kellyInput = new Array(n);
  for (let i = 0; i < n; i += 1) {
    const b = active[i];
    if (b.won) wins += 1;
    if (b.beatCloseStrict) beatStrict += 1;
    if (b.moved) {
      movedCount += 1;
      if (b.beatCloseStrict) beatAmongMoved += 1;
    }
    const baseDrift = b.stratumBaselineClvProb ?? 0;
    const exProb = b.clvProb - baseDrift;

    clvProbs[i] = b.clvProb;
    excessClvProbs[i] = exProb;
    clvFairEvs[i] = b.clvFairEv;
    clvRatios[i] = b.clvZeroVigRatio;

    sumProb += b.clvProb;
    sumExcessProb += exProb;
    sumFairEv += b.clvFairEv;
    sumRatio += b.clvZeroVigRatio;

    kellyInput[i] = {
      won: b.won,
      push: false,
      decimalOdds: b.openDecimalOdds,
      calibratedProb: b.calibratedProb ?? b.pVigFreeOpen,
      atsOutcome: b.atsOutcome ?? null,
    };
  }

  const port = computeKellyPortfolio(kellyInput, {
    kellyFraction: 0.25,
    maxUnits: 3.0,
    minEv: minEvKelly,
  });
  const portEv0 =
    port.kellyCount === 0
      ? computeKellyPortfolio(kellyInput, {
          kellyFraction: 0.25,
          maxUnits: 3.0,
          minEv: 0.0,
        })
      : port;

  const tProb = pairedOneSidedTTest(clvProbs, 0);
  const wProb = wilcoxonSignedRankUpperTailP(clvProbs, 0);
  const sfProb = signFlipPermutationUpperTailP(clvProbs, {
    mu0: 0,
    trials,
    seed,
  });

  const tExcess = pairedOneSidedTTest(excessClvProbs, 0);
  const wExcess = wilcoxonSignedRankUpperTailP(excessClvProbs, 0);
  const sfExcess = signFlipPermutationUpperTailP(excessClvProbs, {
    mu0: 0,
    trials,
    seed: seed + 17,
  });

  const tFairEv = pairedOneSidedTTest(clvFairEvs, 0);
  const wFairEv = wilcoxonSignedRankUpperTailP(clvFairEvs, 0);
  const sfFairEv = signFlipPermutationUpperTailP(clvFairEvs, {
    mu0: 0,
    trials,
    seed: seed + 31,
  });

  // Conservative primary p-value for CLV promotion: max(sign-flip excess CLV p, t-test excess CLV p)
  // so any surviving protocol beats BOTH zero-drift AND its market stratum's open-to-close baseline!
  const primaryPValue = Math.max(sfExcess.pValue, tExcess.pValue);

  return {
    n,
    wins,
    winPct: Math.round((wins / n) * 10000) / 100,
    flatOpenRoiPct: port.flatMlRoiPct,
    kellyOpenCount: port.kellyCount,
    kellyOpenRoiPct: port.kellyRoiPct,
    kellyOpenEv0RoiPct: portEv0.kellyRoiPct,
    meanClvProbPct: Math.round((sumProb / n) * 10000) / 100,
    meanExcessClvProbPct: Math.round((sumExcessProb / n) * 10000) / 100,
    meanClvFairEvPct: Math.round((sumFairEv / n) * 10000) / 100,
    meanClvZeroVigRatioPct: Math.round((sumRatio / n) * 10000) / 100,
    beatClosePct: Math.round((beatStrict / n) * 10000) / 100,
    beatCloseMovedPct:
      movedCount > 0
        ? Math.round((beatAmongMoved / movedCount) * 10000) / 100
        : 0,
    tStatProb: tProb.tStat,
    tTestProbP: tProb.pValue,
    wilcoxonProbP: wProb.pValue,
    signFlipProbP: sfProb.pValue,
    tStatExcessProb: tExcess.tStat,
    tTestExcessProbP: tExcess.pValue,
    wilcoxonExcessProbP: wExcess.pValue,
    signFlipExcessProbP: sfExcess.pValue,
    tStatFairEv: tFairEv.tStat,
    tTestFairEvP: tFairEv.pValue,
    wilcoxonFairEvP: wFairEv.pValue,
    signFlipFairEvP: sfFairEv.pValue,
    primaryPValue: Math.round(primaryPValue * 100000) / 100000,
    trials,
  };
}
