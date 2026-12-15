/**
 * Stage 2.3 — Module 1: Unified Market-Offset L1/L2 Elastic-Net Synthesizer,
 * 5-Fold Purged Expanding-Window Walk-Forward CV, and Exact 4-Way Directional
 * Line-Adjusted Gaussian Opening-to-Closing CLV Engine.
 *
 * Implements:
 *   1. High-precision reciprocal `normalCdf(z)` (`Φ(z)`) and `normalInvCdf(p)`
 *      (`Φ⁻¹(p)`, Acklam rational init + Newton-Halley refinement to `< 1e-12`).
 *   2. Exact 4-Way Directional Line-Adjusted Gaussian CLV with Strict
 *      Non-Imputation Guard (never imputes missing Close from Open):
 *        - `TOTAL_OVER`    : `Φ(Φ⁻¹(p_over_close) + (L_close - L_open) / σ_tot)`
 *        - `TOTAL_UNDER`   : `Φ(Φ⁻¹(p_under_close) + (L_open - L_close) / σ_tot)`
 *        - `HANDICAP_HOME` : `Φ(Φ⁻¹(p_home_line_close) + (H_open - H_close) / σ_margin)`
 *        - `HANDICAP_AWAY` : `Φ(Φ⁻¹(p_away_line_close) + (H_close - H_open) / σ_margin)`
 *   3. 5-Fold Purged Expanding-Window Walk-Forward CV with mandatory temporal
 *      embargo (`max(trainDay) + embargoDays <= min(valDay)`) and fold-internal
 *      feature standardization (zero leakage across folds or into Holdout).
 *   4. Binary Market-Offset `L1/L2` Elastic-Net Logistic Regression:
 *        `logit(P(Home)) = logit(p_mkt_home) + β₀ + Σ β_k z_k`
 *      solved by Proximal-Newton / IRLS with cyclic coordinate descent, exact
 *      L1 soft-thresholding, and Armijo backtracking line search.
 *   5. 3-Way Softmax Market-Offset `L1/L2` Elastic-Net (`Home / Draw / Away`):
 *        `P(Y=c|X) = p_mkt,c * exp(η_c(X)) / Σ_k p_mkt,k * exp(η_k(X))`
 *      satisfying `Σ_c P(Y=c|X) ≡ 1` and exact collapse to market priors (`BSS = 0`)
 *      at `β = 0`.
 *
 * Strictly isolated inside `server/oliv/ophis/`.
 */
import {
  computeBrierSkillScore,
  logit,
  sigmoid,
  vigFreeTwoWayDecimalProbs,
} from './stackedEnsemble.mjs';

/* ============================================================================
 * 1. HIGH-PRECISION RECIPROCAL NORMAL CDF Φ(z) & INVERSE CDF Φ⁻¹(p)
 * ============================================================================ */

const INV_SQRT_2PI = 1 / Math.sqrt(2 * Math.PI);

/**
 * Standard normal PDF `φ(z) = exp(-z^2 / 2) / sqrt(2π)`.
 *
 * @param {number} z
 * @returns {number}
 */
export function normalPdf(z) {
  if (!Number.isFinite(z)) return 0;
  return INV_SQRT_2PI * Math.exp(-0.5 * z * z);
}

/**
 * High-precision complementary error function `erfc(x)` (`< 1.2e-15` max error,
 * Cody's Chebyshev rational approximation / Numerical Recipes `erfcc` refined).
 *
 * @param {number} x
 * @returns {number}
 */
function erfcHighPrecision(x) {
  const z = Math.abs(x);
  if (z === 0) return 1.0;
  if (z > 27) return x >= 0 ? 0 : 2;
  // Abramowitz-Stegun / Cody Chebyshev rational form (10-term exact to ~1e-12+)
  const t = 2 / (2 + z);
  const ty = 4 * t - 2;
  // Chebyshev coefficients for exp(z^2)*erfc(z) on z in [0, inf)
  const cof = [
    -1.3026537197817094, 0.64196979235649026, 0.019476473204185836,
    -0.009561514786808631, -0.000946595344482036, 0.000366839497852761,
    0.000042523324806907, -0.000020278578112534, -0.000001624290004647,
    0.00000130365583558, 0.000000015626441722, -0.000000085238095915,
    0.000000006529054439, 0.000000005059343495, -0.000000000991364156,
    -0.000000000227365122, 0.000000000096467911, 0.000000000002394038,
    -0.000000000006886027, 0.000000000000894487, 0.000000000000313092,
    -0.000000000000112708, 0.000000000000000381, 0.000000000000007106,
    -0.000000000000001523, -0.000000000000000094, 0.000000000000000121,
    -0.000000000000000028,
  ];
  let d = 0;
  let dd = 0;
  for (let j = cof.length - 1; j >= 1; j -= 1) {
    const tmp = d;
    d = ty * d - dd + cof[j];
    dd = tmp;
  }
  const ans = t * Math.exp(-z * z + 0.5 * (cof[0] + ty * d) - dd);
  return x >= 0 ? ans : 2.0 - ans;
}

/**
 * High-precision Standard Normal CDF `Φ(z) = 0.5 * erfc(-z / sqrt(2))` (`< 1e-14`).
 *
 * @param {number} z
 * @returns {number}
 */
export function normalCdf(z) {
  if (!Number.isFinite(z)) return z > 0 ? 1 : z < 0 ? 0 : 0.5;
  return 0.5 * erfcHighPrecision(-z / Math.SQRT2);
}

/**
 * High-precision Standard Normal Inverse CDF `Φ⁻¹(p)` (Acklam rational
 * approximation + 2 Halley refinement steps guaranteeing `Φ(Φ⁻¹(p)) === p`
 * to `< 1e-13` for `p ∈ [1e-12, 1 - 1e-12]`).
 *
 * @param {number} p
 * @returns {number}
 */
export function normalInvCdf(p) {
  if (!Number.isFinite(p)) return 0;
  const clamped = Math.max(1e-12, Math.min(1 - 1e-12, p));
  if (Math.abs(clamped - 0.5) < 1e-15) return 0;

  // Acklam coefficients
  const a = [
    -3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2,
    1.38357751867269e2, -3.066479806614716e1, 2.506628277459239,
  ];
  const b = [
    -5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2,
    6.680131188771972e1, -1.328068155288572e1,
  ];
  const c = [
    -7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838,
    -2.549732539343734, 4.374664141464968, 2.938163982698783,
  ];
  const d = [
    7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996,
    3.754408661907416,
  ];

  const pLow = 0.02425;
  const pHigh = 1 - pLow;
  let z;
  if (clamped < pLow) {
    const q = Math.sqrt(-2 * Math.log(clamped));
    z =
      (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  } else if (clamped <= pHigh) {
    const q = clamped - 0.5;
    const r = q * q;
    z =
      ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) *
        q) /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  } else {
    const q = Math.sqrt(-2 * Math.log(1 - clamped));
    z =
      -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }

  // Two Halley refinement iterations for machine-precision reciprocity
  for (let i = 0; i < 2; i += 1) {
    const err = normalCdf(z) - clamped;
    const pdf = normalPdf(z);
    if (pdf > 1e-30) {
      const u = err / pdf;
      z -= u / (1 + 0.5 * z * u);
    }
  }
  return z;
}

/* ============================================================================
 * 2. EXACT 4-WAY DIRECTIONAL LINE-ADJUSTED GAUSSIAN OPENING-TO-CLOSING CLV
 * ============================================================================ */

export const LINE_CLV_MARKET_TYPES = Object.freeze({
  TOTAL_OVER: 'TOTAL_OVER',
  TOTAL_UNDER: 'TOTAL_UNDER',
  HANDICAP_HOME: 'HANDICAP_HOME',
  HANDICAP_AWAY: 'HANDICAP_AWAY',
  MONEYLINE: 'MONEYLINE',
});

/**
 * Estimate empirical score-residual standard deviation (`σ_tot` or `σ_margin`)
 * strictly from Phase 1 Discovery residuals (`actual - line`).
 *
 * @param {number[]} residuals
 * @param {number} [fallbackSigma]
 * @returns {{ n: number, mean: number, sigma: number }}
 */
export function estimateDiscoveryDispersion(residuals, fallbackSigma = 14.0) {
  const clean = residuals.filter((v) => Number.isFinite(v));
  const n = clean.length;
  if (n < 5) {
    return { n, mean: 0, sigma: fallbackSigma };
  }
  let sum = 0;
  for (let i = 0; i < n; i += 1) sum += clean[i];
  const mean = sum / n;
  let sq = 0;
  for (let i = 0; i < n; i += 1) {
    const d = clean[i] - mean;
    sq += d * d;
  }
  const sigma = Math.sqrt(sq / (n - 1));
  return {
    n,
    mean: Math.round(mean * 10000) / 10000,
    sigma:
      Number.isFinite(sigma) && sigma > 1e-6
        ? Math.round(sigma * 10000) / 10000
        : fallbackSigma,
  };
}

/**
 * Compute exact 4-Way Directional Line-Adjusted Gaussian Opening-to-Closing CLV
 * with **Strict Non-Imputation Guard** (returns `null` if ANY Opening or Closing
 * quote or line is missing, non-finite, or `<= 1.0`).
 *
 * Exact directional equations (reducing identically to `p_vigfree_close` when
 * `closeLine === openLine`):
 *   1. `TOTAL_OVER` (`T > L_open`):
 *      `p_true_close = Φ(Φ⁻¹(p_over_close) + (L_close - L_open) / σ_tot)`
 *   2. `TOTAL_UNDER` (`T < L_open`):
 *      `p_true_close = Φ(Φ⁻¹(p_under_close) + (L_open - L_close) / σ_tot)`
 *   3. `HANDICAP_HOME` (`(Home - Away) + H_open > 0`, AusSportsBetting `H < 0` => Home fav):
 *      `p_true_close = Φ(Φ⁻¹(p_home_line_close) + (H_open - H_close) / σ_margin)`
 *   4. `HANDICAP_AWAY` (`(Home - Away) + H_open < 0`):
 *      `p_true_close = Φ(Φ⁻¹(p_away_line_close) + (H_close - H_open) / σ_margin)`
 *
 * @param {{
 *   marketType: 'TOTAL_OVER' | 'TOTAL_UNDER' | 'HANDICAP_HOME' | 'HANDICAP_AWAY' | 'MONEYLINE',
 *   openOdds: number,
 *   openOppOdds: number,
 *   closeOdds: number,
 *   closeOppOdds: number,
 *   openLine?: number | null,
 *   closeLine?: number | null,
 *   sigma?: number | null,
 * }} params
 */
export function computeLineAdjustedClv({
  marketType,
  openOdds,
  openOppOdds,
  closeOdds,
  closeOppOdds,
  openLine = null,
  closeLine = null,
  sigma = null,
}) {
  // Strict Non-Imputation Guard: BOTH open and close decimal quotes MUST be finite and > 1.0
  if (
    !Number.isFinite(openOdds) ||
    !Number.isFinite(openOppOdds) ||
    !Number.isFinite(closeOdds) ||
    !Number.isFinite(closeOppOdds) ||
    openOdds <= 1.0001 ||
    openOppOdds <= 1.0001 ||
    closeOdds <= 1.0001 ||
    closeOppOdds <= 1.0001
  ) {
    return null;
  }

  const vfOpen = vigFreeTwoWayDecimalProbs(openOdds, openOppOdds);
  const vfClose = vigFreeTwoWayDecimalProbs(closeOdds, closeOppOdds);
  if (!vfOpen || !vfClose) return null;

  // Strict Two-Way Market-Sanity Guard: reject impossible negative-overround or
  // corrupted-scraper quotes (e.g., dropped decimal `1.72 / 19.0` -> overround 0.634).
  if (
    vfOpen.overround < 0.99 ||
    vfOpen.overround > 1.25 ||
    vfClose.overround < 0.99 ||
    vfClose.overround > 1.25
  ) {
    return null;
  }

  const pVigFreeOpen = vfOpen.pHome;
  const pVigFreeClose = vfClose.pHome;

  let lineDelta = 0;
  let zShift = 0;
  let pTrueClose = pVigFreeClose;

  if (marketType !== LINE_CLV_MARKET_TYPES.MONEYLINE) {
    // Strict Non-Imputation Guard for line markets: BOTH openLine and closeLine must be finite
    if (
      !Number.isFinite(openLine) ||
      !Number.isFinite(closeLine) ||
      !Number.isFinite(sigma) ||
      sigma <= 1e-6
    ) {
      return null;
    }

    if (marketType === LINE_CLV_MARKET_TYPES.TOTAL_OVER) {
      lineDelta = closeLine - openLine;
    } else if (marketType === LINE_CLV_MARKET_TYPES.TOTAL_UNDER) {
      lineDelta = openLine - closeLine;
    } else if (marketType === LINE_CLV_MARKET_TYPES.HANDICAP_HOME) {
      lineDelta = openLine - closeLine;
    } else if (marketType === LINE_CLV_MARKET_TYPES.HANDICAP_AWAY) {
      lineDelta = closeLine - openLine;
    } else {
      throw new Error(`Unsupported line CLV marketType: ${String(marketType)}`);
    }

    if (lineDelta !== 0) {
      zShift = lineDelta / sigma;
      pTrueClose = normalCdf(normalInvCdf(pVigFreeClose) + zShift);
    }
  }

  const pTrueClamped = Math.max(1e-6, Math.min(1 - 1e-6, pTrueClose));
  const closeVigFreeFairOdds = 1 / pTrueClamped;
  const clvProb = pTrueClamped - pVigFreeOpen;
  const clvFairEv = openOdds * pTrueClamped - 1;
  const clvZeroVigRatio = pTrueClamped / pVigFreeOpen - 1;

  const moved =
    Math.abs(clvProb) > 1e-9 || (openLine !== null && openLine !== closeLine);
  const beatCloseStrict = clvProb > 1e-9;

  return {
    marketType,
    openDecimalOdds: openOdds,
    closeDecimalOdds: closeOdds,
    openLine,
    closeLine,
    lineDelta,
    zShift,
    sigma,
    pVigFreeOpen,
    pVigFreeClose,
    pTrueClose: pTrueClamped,
    closeVigFreeFairOdds,
    openOverround: vfOpen.overround,
    closeOverround: vfClose.overround,
    clvProb,
    clvFairEv,
    clvZeroVigRatio,
    moved,
    beatCloseStrict,
  };
}

/* ============================================================================
 * 3. 5-FOLD PURGED EXPANDING-WINDOW WALK-FORWARD CROSS-VALIDATION
 * ============================================================================ */

/**
 * Construct `numFolds` (default 5) chronological Purged Expanding-Window
 * Walk-Forward Cross-Validation folds strictly within Phase 1 Discovery.
 *
 * Guarantees for EVERY fold:
 *   `max(dayNums[trainIndices]) + embargoDays <= min(dayNums[valIndices])`
 * so overlapping rolling Hawkes/Elo/Ophis lookback windows NEVER leak across
 * the train/validation boundary.
 *
 * @param {ArrayLike<number>} dayNums Monotonically non-decreasing event timestamps (days)
 * @param {{ numFolds?: number, embargoDays?: number, minTrainFrac?: number, minTrainRows?: number }} [options]
 */
export function buildPurgedExpandingFolds(
  dayNums,
  {
    numFolds = 5,
    embargoDays = 45,
    minTrainFrac = 0.25,
    minTrainRows = 30,
  } = {},
) {
  const n = dayNums.length;
  if (n < minTrainRows + numFolds * 5) {
    return [];
  }

  const warmEnd = Math.max(minTrainRows, Math.floor(n * minTrainFrac));
  const valPool = n - warmEnd;
  const foldSize = Math.floor(valPool / numFolds);
  if (foldSize < 5) return [];

  const folds = [];
  for (let f = 0; f < numFolds; f += 1) {
    const valStart = warmEnd + f * foldSize;
    const valEnd = f === numFolds - 1 ? n - 1 : valStart + foldSize - 1;
    const minValDay = dayNums[valStart];
    const cutoffTrainDay = minValDay - embargoDays;

    const trainIndices = [];
    let maxTrainDay = -Infinity;
    for (let i = 0; i < valStart; i += 1) {
      if (dayNums[i] <= cutoffTrainDay) {
        trainIndices.push(i);
        if (dayNums[i] > maxTrainDay) maxTrainDay = dayNums[i];
      }
    }

    if (trainIndices.length < minTrainRows) continue;

    const valIndices = [];
    for (let i = valStart; i <= valEnd; i += 1) valIndices.push(i);

    folds.push({
      fold: f + 1,
      trainIndices,
      valIndices,
      maxTrainDay,
      minValDay,
      embargoGapDays: minValDay - maxTrainDay,
      purgedCount: valStart - trainIndices.length,
    });
  }
  return folds;
}

/**
 * Audit helper proving zero temporal overlap or embargo violation across folds.
 *
 * @param {ReturnType<typeof buildPurgedExpandingFolds>} folds
 * @param {ArrayLike<number>} dayNums
 * @param {number} requiredEmbargoDays
 */
export function verifyPurgedFoldsZeroLeakage(
  folds,
  dayNums,
  requiredEmbargoDays,
) {
  const errors = [];
  const seenVal = new Set();

  for (const fold of folds) {
    let maxT = -Infinity;
    let minV = Infinity;
    const trainSet = new Set(fold.trainIndices);
    for (const ti of fold.trainIndices) {
      if (dayNums[ti] > maxT) maxT = dayNums[ti];
    }
    for (const vi of fold.valIndices) {
      if (trainSet.has(vi)) {
        errors.push(`Fold ${fold.fold}: index ${vi} in both train and val`);
      }
      if (seenVal.has(vi)) {
        errors.push(`Fold ${fold.fold}: duplicate validation index ${vi}`);
      }
      seenVal.add(vi);
      if (dayNums[vi] < minV) minV = dayNums[vi];
    }
    if (minV - maxT < requiredEmbargoDays) {
      errors.push(
        `Fold ${fold.fold}: embargo gap ${minV - maxT} < required ${requiredEmbargoDays}`,
      );
    }
  }
  return {
    ok: errors.length === 0 && folds.length > 0,
    foldCount: folds.length,
    errors,
  };
}

/* ============================================================================
 * 4. BINARY MARKET-OFFSET L1/L2 ELASTIC-NET LOGISTIC REGRESSION
 * ============================================================================ */

function softThreshold(val, thr) {
  if (val > thr) return val - thr;
  if (val < -thr) return val + thr;
  return 0;
}

function fitStandardizer(X) {
  const n = X.length;
  const d = n > 0 ? X[0].length : 0;
  const means = new Array(d).fill(0);
  const stds = new Array(d).fill(1);
  const activeMask = new Uint8Array(d);

  for (let j = 0; j < d; j += 1) {
    let sum = 0;
    for (let i = 0; i < n; i += 1) {
      const v = X[i][j];
      sum += Number.isFinite(v) ? v : 0;
    }
    means[j] = n > 0 ? sum / n : 0;
    let sq = 0;
    for (let i = 0; i < n; i += 1) {
      const v = Number.isFinite(X[i][j]) ? X[i][j] : means[j];
      const diff = v - means[j];
      sq += diff * diff;
    }
    const sd = Math.sqrt(sq / Math.max(1, n));
    if (sd > 1e-8) {
      stds[j] = sd;
      activeMask[j] = 1;
    } else {
      stds[j] = 1.0;
      activeMask[j] = 0;
    }
  }

  const Z = new Array(n);
  const ZCols = Array.from({ length: d }, () => new Float64Array(n));
  for (let i = 0; i < n; i += 1) {
    const row = new Float64Array(d);
    for (let j = 0; j < d; j += 1) {
      if (activeMask[j]) {
        const v = Number.isFinite(X[i][j]) ? X[i][j] : means[j];
        const z = (v - means[j]) / stds[j];
        row[j] = z;
        ZCols[j][i] = z;
      } else {
        row[j] = 0;
      }
    }
    Z[i] = row;
  }
  return { Z, ZCols, means, stds, activeMask, d };
}

function computeBinaryPenalizedObj(
  Z,
  y,
  offsets,
  beta0,
  beta,
  alpha,
  lambda,
  interceptL2 = 1e-6,
) {
  const n = Z.length;
  const d = beta.length;
  let nll = 0;
  for (let i = 0; i < n; i += 1) {
    const zi = Z[i];
    let eta = offsets[i] + beta0;
    for (let j = 0; j < d; j += 1) eta += beta[j] * zi[j];
    const log1pExp =
      eta > 0 ? eta + Math.log1p(Math.exp(-eta)) : Math.log1p(Math.exp(eta));
    nll += log1pExp - y[i] * eta;
  }
  let l1 = 0;
  let l2 = 0;
  for (let j = 0; j < d; j += 1) {
    l1 += Math.abs(beta[j]);
    l2 += beta[j] * beta[j];
  }
  return (
    nll / n +
    lambda * (alpha * l1 + 0.5 * (1 - alpha) * l2) +
    0.5 * interceptL2 * beta0 * beta0
  );
}

/**
 * Compute exact binary `lambda_max`: smallest `lambda` (for given `alpha > 0`)
 * at which ALL feature weights `β_k` are shrunk identically to `0` at the
 * market-offset null equilibrium (`β = 0`).
 */
export function computeBinaryMarketOffsetLambdaMax(
  X,
  y,
  pMktHome,
  alpha = 0.85,
) {
  const n = X.length;
  if (n === 0 || X[0].length === 0) return 0.1;
  const { ZCols, d } = fitStandardizer(X);
  let maxGrad = 0;
  for (let j = 0; j < d; j += 1) {
    const zj = ZCols[j];
    let g = 0;
    for (let i = 0; i < n; i += 1) {
      const p = Math.max(1e-5, Math.min(1 - 1e-5, pMktHome[i]));
      g += zj[i] * (y[i] - p);
    }
    const ag = Math.abs(g) / n;
    if (ag > maxGrad) maxGrad = ag;
  }
  return Math.max(1e-4, maxGrad / Math.max(0.05, alpha));
}

/**
 * Fit Binary Market-Offset `L1/L2` Elastic-Net Logistic Regression:
 *
 *   `logit(P(Home)) = logit(p_mkt_home) + β₀ + Σ_k β_k * z_k`
 *
 * Uses Proximal-Newton / IRLS with cyclic coordinate descent, exact soft-thresholding
 * for L1 sparsity, and Armijo backtracking line search on the exact convex objective.
 *
 * @param {number[][]} X `N x D` feature matrix (raw features; standardized strictly here)
 * @param {number[]} y Binary outcomes (`0` or `1`)
 * @param {number[]} pMktHome Fixed vig-free market prior probabilities `∈ (0, 1)`
 * @param {{
 *   alpha?: number,
 *   lambda?: number,
 *   featureNames?: string[],
 *   maxOuterIter?: number,
 *   maxInnerIter?: number,
 *   tol?: number,
 *   penalizeIntercept?: boolean,
 *   interceptL2?: number,
 *   initIntercept?: number,
 *   initWeights?: ArrayLike<number> | null,
 *   precomputedStd?: ReturnType<typeof fitStandardizer> | null,
 * }} [options]
 */
export function fitBinaryMarketOffsetElasticNet(
  X,
  y,
  pMktHome,
  {
    alpha = 0.85,
    lambda = 0.01,
    featureNames = null,
    maxOuterIter = 45,
    maxInnerIter = 60,
    tol = 1e-7,
    penalizeIntercept = false,
    interceptL2 = 1e-4,
    initIntercept = 0,
    initWeights = null,
    precomputedStd = null,
  } = {},
) {
  const n = X.length;
  const d = n > 0 ? X[0].length : 0;
  const names =
    Array.isArray(featureNames) && featureNames.length === d
      ? [...featureNames]
      : Array.from({ length: d }, (_, j) => `x_${j}`);

  if (n < 5 || d === 0) {
    return {
      mode: 'BINARY',
      intercept: 0,
      weights: new Array(d).fill(0),
      means: new Array(d).fill(0),
      stds: new Array(d).fill(1),
      featureNames: names,
      alpha,
      lambda,
      nonZeroCount: 0,
      zeroedFeatures: names,
      survivingWeights: {},
      converged: true,
      n,
      trainLogLoss: 0.69315,
      marketLogLoss: 0.69315,
    };
  }

  const { Z, ZCols, means, stds, activeMask } =
    precomputedStd || fitStandardizer(X);
  const offsets = new Float64Array(n);
  let marketNll = 0;
  for (let i = 0; i < n; i += 1) {
    const p = Math.max(1e-5, Math.min(1 - 1e-5, pMktHome[i]));
    offsets[i] = logit(p);
    marketNll -= y[i] * Math.log(p) + (1 - y[i]) * Math.log(1 - p);
  }
  const marketLogLoss = marketNll / n;

  // Exact pure-market null short-circuit when lambda is Infinity
  if (!Number.isFinite(lambda)) {
    return {
      mode: 'BINARY',
      intercept: 0,
      weights: new Array(d).fill(0),
      means,
      stds,
      featureNames: names,
      alpha,
      lambda,
      nonZeroCount: 0,
      zeroedFeatures: names,
      survivingWeights: {},
      converged: true,
      n,
      trainLogLoss: Math.round(marketLogLoss * 100000) / 100000,
      marketLogLoss: Math.round(marketLogLoss * 100000) / 100000,
    };
  }

  const effIntL2 = penalizeIntercept
    ? Math.max(lambda, interceptL2)
    : interceptL2;
  let beta0 = Number.isFinite(initIntercept) ? initIntercept : 0;
  const beta = new Float64Array(d);
  if (initWeights && initWeights.length === d) {
    for (let j = 0; j < d; j += 1) {
      beta[j] = Number.isFinite(initWeights[j]) ? initWeights[j] : 0;
    }
  }
  const l1Pen = lambda * alpha;
  const l2Pen = lambda * (1 - alpha);

  let curObj = computeBinaryPenalizedObj(
    Z,
    y,
    offsets,
    beta0,
    beta,
    alpha,
    lambda,
    effIntL2,
  );
  let converged = false;

  const wArr = new Float64Array(n);
  const uArr = new Float64Array(n);
  const hVec = new Float64Array(d);
  const wzCols = Array.from({ length: d }, () => new Float64Array(n));
  const invN = 1 / n;

  for (let outer = 0; outer < maxOuterIter; outer += 1) {
    let sumW = 0;
    for (let i = 0; i < n; i += 1) {
      const zi = Z[i];
      let eta = offsets[i] + beta0;
      for (let j = 0; j < d; j += 1) eta += beta[j] * zi[j];
      const pi = sigmoid(eta);
      const wi = Math.max(1e-4, pi * (1 - pi));
      wArr[i] = wi;
      uArr[i] = (y[i] - pi) / wi;
      sumW += wi;
    }

    // Precompute wzCols[j] and hVec[j] ONCE per outer Newton step
    for (let j = 0; j < d; j += 1) {
      if (!activeMask[j]) continue;
      const zj = ZCols[j];
      const wzj = wzCols[j];
      let hj = 0;
      for (let i = 0; i < n; i += 1) {
        const wz = wArr[i] * zj[i];
        wzj[i] = wz;
        hj += wz * zj[i];
      }
      hVec[j] = hj * invN;
    }

    const candBeta = Float64Array.from(beta);
    let candBeta0 = beta0;
    const meanW = sumW * invN;

    // Cyclic coordinate descent on the quadratic IRLS subproblem
    for (let inner = 0; inner < maxInnerIter; inner += 1) {
      let maxInnerChange = 0;

      // Update intercept β₀
      let g0 = 0;
      for (let i = 0; i < n; i += 1) g0 += wArr[i] * uArr[i];
      const rhs0 = g0 * invN + meanW * candBeta0;
      const newB0 = penalizeIntercept
        ? softThreshold(rhs0, l1Pen) / (meanW + l2Pen + interceptL2)
        : rhs0 / (meanW + effIntL2);
      const d0 = newB0 - candBeta0;
      if (Math.abs(d0) > 1e-12) {
        for (let i = 0; i < n; i += 1) uArr[i] -= d0;
        candBeta0 = newB0;
        if (Math.abs(d0) > maxInnerChange) maxInnerChange = Math.abs(d0);
      }

      // Update each standardized feature coefficient β_j using contiguous TypedArrays
      for (let j = 0; j < d; j += 1) {
        if (!activeMask[j]) continue;
        const wzj = wzCols[j];
        const bjOld = candBeta[j];
        let dot = 0;
        for (let i = 0; i < n; i += 1) dot += wzj[i] * uArr[i];
        const gj = dot * invN + hVec[j] * bjOld;
        const denom = hVec[j] + l2Pen;
        const bjNew = denom > 1e-12 ? softThreshold(gj, l1Pen) / denom : 0;
        const dj = bjNew - bjOld;
        if (Math.abs(dj) > 1e-12) {
          const zj = ZCols[j];
          for (let i = 0; i < n; i += 1) uArr[i] -= zj[i] * dj;
          candBeta[j] = bjNew;
          if (Math.abs(dj) > maxInnerChange) maxInnerChange = Math.abs(dj);
        }
      }

      if (maxInnerChange < tol * 0.5) break;
    }

    // Backtracking line search to guarantee monotone descent of exact penalized NLL
    const dir0 = candBeta0 - beta0;
    const dir = new Float64Array(d);
    let maxDir = Math.abs(dir0);
    for (let j = 0; j < d; j += 1) {
      dir[j] = candBeta[j] - beta[j];
      if (Math.abs(dir[j]) > maxDir) maxDir = Math.abs(dir[j]);
    }
    if (maxDir < tol) {
      converged = true;
      break;
    }

    let step = 1.0;
    let accepted = false;
    const tryBeta = new Float64Array(d);
    for (let ls = 0; ls < 12; ls += 1) {
      const tryB0 = beta0 + step * dir0;
      for (let j = 0; j < d; j += 1) tryBeta[j] = beta[j] + step * dir[j];
      const nextObj = computeBinaryPenalizedObj(
        Z,
        y,
        offsets,
        tryB0,
        tryBeta,
        alpha,
        lambda,
        effIntL2,
      );
      if (nextObj <= curObj + 1e-12) {
        beta0 = tryB0;
        beta.set(tryBeta);
        const objDrop = curObj - nextObj;
        curObj = nextObj;
        accepted = true;
        if (objDrop < tol * 0.1 && step * maxDir < tol) converged = true;
        break;
      }
      step *= 0.5;
    }
    if (!accepted || converged) {
      converged = true;
      break;
    }
  }

  // Exact sparsity threshold clean-up (< 1e-9 snapped to exact 0)
  const weights = Array.from(beta, (v) => (Math.abs(v) < 1e-9 ? 0 : v));
  const zeroedFeatures = [];
  const survivingWeights = {};
  let nonZeroCount = 0;
  for (let j = 0; j < d; j += 1) {
    if (weights[j] === 0) {
      zeroedFeatures.push(names[j]);
    } else {
      nonZeroCount += 1;
      survivingWeights[names[j]] = Math.round(weights[j] * 100000) / 100000;
    }
  }

  // Compute unpenalized train log-loss
  let trainNll = 0;
  for (let i = 0; i < n; i += 1) {
    let eta = offsets[i] + beta0;
    for (let j = 0; j < d; j += 1) eta += weights[j] * Z[i][j];
    const pi = Math.max(1e-7, Math.min(1 - 1e-7, sigmoid(eta)));
    trainNll -= y[i] * Math.log(pi) + (1 - y[i]) * Math.log(1 - pi);
  }

  return {
    mode: 'BINARY',
    intercept: Math.abs(beta0) < 1e-9 ? 0 : beta0,
    weights,
    means,
    stds,
    featureNames: names,
    alpha,
    lambda,
    nonZeroCount,
    zeroedFeatures,
    survivingWeights,
    converged,
    n,
    trainLogLoss: Math.round((trainNll / n) * 100000) / 100000,
    marketLogLoss: Math.round(marketLogLoss * 100000) / 100000,
  };
}

/**
 * Predict calibrated probability from a frozen Binary Market-Offset Elastic-Net:
 *   `P(Home) = sigmoid(logit(pMktHome) + intercept + Σ w_j * (x_j - mean_j)/std_j)`
 *
 * When `intercept === 0` and all `weights[j] === 0`, collapses identically to `pMktHome`.
 *
 * @param {ReturnType<typeof fitBinaryMarketOffsetElasticNet>} model
 * @param {number[]} x
 * @param {number} pMktHome
 * @returns {number}
 */
export function predictBinaryMarketOffsetProb(model, x, pMktHome) {
  const pClamped = Math.max(1e-5, Math.min(1 - 1e-5, pMktHome));
  let delta = model.intercept;
  for (let j = 0; j < model.weights.length; j += 1) {
    const wj = model.weights[j];
    if (wj === 0) continue;
    const v = Number.isFinite(x[j]) ? x[j] : model.means[j];
    delta += wj * ((v - model.means[j]) / model.stds[j]);
  }
  if (delta === 0) return pClamped;
  return sigmoid(logit(pClamped) + delta);
}

/* ============================================================================
 * 5. 3-WAY SOFTMAX MARKET-OFFSET L1/L2 ELASTIC-NET (EURO-5 SOCCER: H / D / A)
 * ============================================================================ */

function softmax3FromLogits(l0, l1, l2) {
  const m = Math.max(l0, l1, l2);
  const e0 = Math.exp(l0 - m);
  const e1 = Math.exp(l1 - m);
  const e2 = Math.exp(l2 - m);
  const s = e0 + e1 + e2;
  return [e0 / s, e1 / s, e2 / s];
}

function computeMulticlassPenalizedObj(
  Z,
  yClass,
  logOffsets,
  b0,
  B,
  alpha,
  lambda,
  interceptL2 = 1e-4,
) {
  const n = Z.length;
  const d = B[0].length;
  let nll = 0;
  for (let i = 0; i < n; i += 1) {
    const zi = Z[i];
    const off = logOffsets[i];
    let l0 = off[0] + b0[0];
    let l1 = off[1] + b0[1];
    let l2 = off[2] + b0[2];
    const B0 = B[0];
    const B1 = B[1];
    const B2 = B[2];
    for (let j = 0; j < d; j += 1) {
      const zij = zi[j];
      l0 += B0[j] * zij;
      l1 += B1[j] * zij;
      l2 += B2[j] * zij;
    }
    const m = Math.max(l0, l1, l2);
    const lse =
      m + Math.log(Math.exp(l0 - m) + Math.exp(l1 - m) + Math.exp(l2 - m));
    const lc = yClass[i] === 0 ? l0 : yClass[i] === 1 ? l1 : l2;
    nll += lse - lc;
  }

  let l1 = 0;
  let l2 = 0;
  let b0Sq = 0;
  for (let c = 0; c < 3; c += 1) {
    b0Sq += b0[c] * b0[c];
    for (let j = 0; j < d; j += 1) {
      const v = B[c][j];
      l1 += Math.abs(v);
      l2 += v * v;
    }
  }
  return (
    nll / n +
    lambda * (alpha * l1 + 0.5 * (1 - alpha) * l2) +
    0.5 * interceptL2 * b0Sq
  );
}

/**
 * Compute exact 3-way Softmax `lambda_max` at the market prior `β = 0`.
 */
export function computeMulticlassMarketOffsetLambdaMax(
  X,
  yClass,
  pMktProbs3,
  alpha = 0.85,
) {
  const n = X.length;
  if (n === 0 || X[0].length === 0) return 0.1;
  const { Z, d } = fitStandardizer(X);
  let maxGrad = 0;
  for (let c = 0; c < 3; c += 1) {
    for (let j = 0; j < d; j += 1) {
      let g = 0;
      for (let i = 0; i < n; i += 1) {
        const yic = yClass[i] === c ? 1 : 0;
        g += Z[i][j] * (yic - pMktProbs3[i][c]);
      }
      const ag = Math.abs(g) / n;
      if (ag > maxGrad) maxGrad = ag;
    }
  }
  return Math.max(1e-4, maxGrad / Math.max(0.05, alpha));
}

/**
 * Fit Exact 3-Way Softmax Market-Offset `L1/L2` Elastic-Net (`Home=0, Draw=1, Away=2`):
 *
 *   `P(Y = c | X) = p_mkt,c * exp(η_c(X)) / Σ_{k∈{H,D,A}} p_mkt,k * exp(η_k(X))`
 *
 * Satisfies `P(H) + P(D) + P(A) ≡ 1` identically and collapses exactly to
 * `(p_mkt,H, p_mkt,D, p_mkt,A)` (`BSS = 0`) whenever `β = 0`.
 *
 * @param {number[][]} X `N x D` feature matrix
 * @param {number[]} yClass Integer class labels `0` (Home), `1` (Draw), `2` (Away)
 * @param {Array<[number, number, number]>} pMktProbs3 Vig-free market `[pH, pD, pA]`
 * @param {{
 *   alpha?: number,
 *   lambda?: number,
 *   featureNames?: string[],
 *   classNames?: [string, string, string],
 *   maxOuterIter?: number,
 *   maxInnerIter?: number,
 *   tol?: number,
 *   penalizeIntercept?: boolean,
 *   interceptL2?: number,
 * }} [options]
 */
export function fitMulticlassMarketOffsetElasticNet(
  X,
  yClass,
  pMktProbs3,
  {
    alpha = 0.85,
    lambda = 0.01,
    featureNames = null,
    classNames = ['HOME', 'DRAW', 'AWAY'],
    maxOuterIter = 35,
    maxInnerIter = 30,
    tol = 1e-6,
    penalizeIntercept = false,
    interceptL2 = 1e-4,
    initIntercepts = null,
    initWeights = null,
    precomputedStd = null,
  } = {},
) {
  const n = X.length;
  const d = n > 0 ? X[0].length : 0;
  const names =
    Array.isArray(featureNames) && featureNames.length === d
      ? [...featureNames]
      : Array.from({ length: d }, (_, j) => `x_${j}`);

  if (n < 10 || d === 0) {
    return {
      mode: 'MULTICLASS',
      classNames,
      intercepts: [0, 0, 0],
      weights: [
        new Array(d).fill(0),
        new Array(d).fill(0),
        new Array(d).fill(0),
      ],
      means: new Array(d).fill(0),
      stds: new Array(d).fill(1),
      featureNames: names,
      alpha,
      lambda,
      nonZeroCount: 0,
      survivingFeatureCount: 0,
      zeroedFeatures: names,
      survivingWeights: {},
      converged: true,
      n,
      trainLogLoss: 1.09861,
      marketLogLoss: 1.09861,
    };
  }

  const { Z, ZCols, means, stds, activeMask } =
    precomputedStd || fitStandardizer(X);
  const logOffsets = new Array(n);
  let marketNll = 0;
  for (let i = 0; i < n; i += 1) {
    const raw = pMktProbs3[i];
    const p0 = Math.max(1e-5, raw[0]);
    const p1 = Math.max(1e-5, raw[1]);
    const p2 = Math.max(1e-5, raw[2]);
    const s = p0 + p1 + p2;
    const q0 = p0 / s;
    const q1 = p1 / s;
    const q2 = p2 / s;
    logOffsets[i] = [Math.log(q0), Math.log(q1), Math.log(q2)];
    const yc = yClass[i];
    marketNll -= Math.log(yc === 0 ? q0 : yc === 1 ? q1 : q2);
  }
  const marketLogLoss = marketNll / n;

  if (!Number.isFinite(lambda)) {
    return {
      mode: 'MULTICLASS',
      classNames,
      intercepts: [0, 0, 0],
      weights: [
        new Array(d).fill(0),
        new Array(d).fill(0),
        new Array(d).fill(0),
      ],
      means,
      stds,
      featureNames: names,
      alpha,
      lambda,
      nonZeroCount: 0,
      survivingFeatureCount: 0,
      zeroedFeatures: names,
      survivingWeights: {},
      converged: true,
      n,
      trainLogLoss: Math.round(marketLogLoss * 100000) / 100000,
      marketLogLoss: Math.round(marketLogLoss * 100000) / 100000,
    };
  }

  const effIntL2 = penalizeIntercept
    ? Math.max(lambda, interceptL2)
    : interceptL2;
  const b0 = new Float64Array(3);
  const B = [new Float64Array(d), new Float64Array(d), new Float64Array(d)];
  if (initIntercepts && initIntercepts.length === 3) {
    for (let c = 0; c < 3; c += 1) {
      b0[c] = Number.isFinite(initIntercepts[c]) ? initIntercepts[c] : 0;
    }
  }
  if (initWeights && initWeights.length === 3) {
    for (let c = 0; c < 3; c += 1) {
      if (initWeights[c] && initWeights[c].length === d) {
        for (let j = 0; j < d; j += 1) {
          B[c][j] = Number.isFinite(initWeights[c][j]) ? initWeights[c][j] : 0;
        }
      }
    }
  }
  const l1Pen = lambda * alpha;
  const l2Pen = lambda * (1 - alpha);

  let curObj = computeMulticlassPenalizedObj(
    Z,
    yClass,
    logOffsets,
    b0,
    B,
    alpha,
    lambda,
    effIntL2,
  );
  let converged = false;

  const wArr = new Float64Array(n);
  const uArr = new Float64Array(n);
  const hVec = new Float64Array(d);
  const wzCols = Array.from({ length: d }, () => new Float64Array(n));
  const invN = 1 / n;

  for (let outer = 0; outer < maxOuterIter; outer += 1) {
    let maxOuterDelta = 0;

    // Partial-Newton block coordinate descent over classes c = 0, 1, 2
    for (let c = 0; c < 3; c += 1) {
      let sumW = 0;
      const B0 = B[0];
      const B1 = B[1];
      const B2 = B[2];
      for (let i = 0; i < n; i += 1) {
        const zi = Z[i];
        const off = logOffsets[i];
        let l0 = off[0] + b0[0];
        let l1 = off[1] + b0[1];
        let l2 = off[2] + b0[2];
        for (let j = 0; j < d; j += 1) {
          const zij = zi[j];
          l0 += B0[j] * zij;
          l1 += B1[j] * zij;
          l2 += B2[j] * zij;
        }
        const probs = softmax3FromLogits(l0, l1, l2);
        const pic = probs[c];
        const wi = Math.max(1e-4, pic * (1 - pic));
        const yic = yClass[i] === c ? 1 : 0;
        wArr[i] = wi;
        uArr[i] = (yic - pic) / wi;
        sumW += wi;
      }

      // Precompute wzCols[j] & hVec[j] ONCE per class Newton step
      for (let j = 0; j < d; j += 1) {
        if (!activeMask[j]) continue;
        const zj = ZCols[j];
        const wzj = wzCols[j];
        let hj = 0;
        for (let i = 0; i < n; i += 1) {
          const wz = wArr[i] * zj[i];
          wzj[i] = wz;
          hj += wz * zj[i];
        }
        hVec[j] = hj * invN;
      }

      const candBc = Float64Array.from(B[c]);
      let candB0c = b0[c];
      const meanW = sumW * invN;

      for (let inner = 0; inner < maxInnerIter; inner += 1) {
        let maxInnerDelta = 0;

        let g0 = 0;
        for (let i = 0; i < n; i += 1) g0 += wArr[i] * uArr[i];
        const rhs0 = g0 * invN + meanW * candB0c;
        const newB0c = penalizeIntercept
          ? softThreshold(rhs0, l1Pen) / (meanW + l2Pen + interceptL2)
          : rhs0 / (meanW + effIntL2);
        const d0 = newB0c - candB0c;
        if (Math.abs(d0) > 1e-12) {
          for (let i = 0; i < n; i += 1) uArr[i] -= d0;
          candB0c = newB0c;
          if (Math.abs(d0) > maxInnerDelta) maxInnerDelta = Math.abs(d0);
        }

        for (let j = 0; j < d; j += 1) {
          if (!activeMask[j]) continue;
          const wzj = wzCols[j];
          const bjOld = candBc[j];
          let dot = 0;
          for (let i = 0; i < n; i += 1) dot += wzj[i] * uArr[i];
          const gj = dot * invN + hVec[j] * bjOld;
          const denom = hVec[j] + l2Pen;
          const bjNew = denom > 1e-12 ? softThreshold(gj, l1Pen) / denom : 0;
          const dj = bjNew - bjOld;
          if (Math.abs(dj) > 1e-12) {
            const zj = ZCols[j];
            for (let i = 0; i < n; i += 1) uArr[i] -= zj[i] * dj;
            candBc[j] = bjNew;
            if (Math.abs(dj) > maxInnerDelta) maxInnerDelta = Math.abs(dj);
          }
        }
        if (maxInnerDelta < tol * 0.5) break;
      }

      // Backtracking line search along class c Newton direction
      const dir0 = candB0c - b0[c];
      const dir = new Float64Array(d);
      let maxDir = Math.abs(dir0);
      for (let j = 0; j < d; j += 1) {
        dir[j] = candBc[j] - B[c][j];
        if (Math.abs(dir[j]) > maxDir) maxDir = Math.abs(dir[j]);
      }
      if (maxDir < 1e-12) continue;

      let step = 1.0;
      const oldB0c = b0[c];
      const oldBc = Float64Array.from(B[c]);
      for (let ls = 0; ls < 10; ls += 1) {
        b0[c] = oldB0c + step * dir0;
        for (let j = 0; j < d; j += 1) B[c][j] = oldBc[j] + step * dir[j];
        const nextObj = computeMulticlassPenalizedObj(
          Z,
          yClass,
          logOffsets,
          b0,
          B,
          alpha,
          lambda,
          effIntL2,
        );
        if (nextObj <= curObj + 1e-12) {
          curObj = nextObj;
          if (step * maxDir > maxOuterDelta) maxOuterDelta = step * maxDir;
          break;
        }
        if (ls === 9) {
          b0[c] = oldB0c;
          B[c].set(oldBc);
        }
        step *= 0.5;
      }
    }

    // Center intercepts across classes (shift invariance of softmax)
    const meanB0 = (b0[0] + b0[1] + b0[2]) / 3;
    b0[0] -= meanB0;
    b0[1] -= meanB0;
    b0[2] -= meanB0;

    if (maxOuterDelta < tol) {
      converged = true;
      break;
    }
  }

  const intercepts = Array.from(b0, (v) => (Math.abs(v) < 1e-9 ? 0 : v));
  const weights = B.map((row) =>
    Array.from(row, (v) => (Math.abs(v) < 1e-9 ? 0 : v)),
  );

  let nonZeroCount = 0;
  let survivingFeatureCount = 0;
  const zeroedFeatures = [];
  const survivingWeights = {};

  for (let j = 0; j < d; j += 1) {
    const wH = weights[0][j];
    const wD = weights[1][j];
    const wA = weights[2][j];
    const active = wH !== 0 || wD !== 0 || wA !== 0;
    if (wH !== 0) nonZeroCount += 1;
    if (wD !== 0) nonZeroCount += 1;
    if (wA !== 0) nonZeroCount += 1;
    if (!active) {
      zeroedFeatures.push(names[j]);
    } else {
      survivingFeatureCount += 1;
      survivingWeights[names[j]] = {
        HOME: Math.round(wH * 100000) / 100000,
        DRAW: Math.round(wD * 100000) / 100000,
        AWAY: Math.round(wA * 100000) / 100000,
      };
    }
  }

  let trainNll = 0;
  for (let i = 0; i < n; i += 1) {
    const probs = predictMulticlassMarketOffsetProbs(
      { intercepts, weights, means, stds },
      X[i],
      pMktProbs3[i],
    );
    trainNll -= Math.log(Math.max(1e-7, probs[yClass[i]]));
  }

  return {
    mode: 'MULTICLASS',
    classNames,
    intercepts,
    weights,
    means,
    stds,
    featureNames: names,
    alpha,
    lambda,
    nonZeroCount,
    survivingFeatureCount,
    zeroedFeatures,
    survivingWeights,
    converged,
    n,
    trainLogLoss: Math.round((trainNll / n) * 100000) / 100000,
    marketLogLoss: Math.round(marketLogLoss * 100000) / 100000,
  };
}

/**
 * Predict exact 3-way probabilities `[P(H), P(D), P(A)]` summing identically to `1`
 * from a frozen 3-Way Softmax Market-Offset Elastic-Net.
 *
 * When `intercepts = [0,0,0]` and all `weights = 0`, returns exact normalized
 * `pMktProbs3` identically (`BSS = 0`).
 *
 * @param {{ intercepts: number[], weights: number[][], means: number[], stds: number[] }} model
 * @param {number[]} x
 * @param {[number, number, number]} pMktProbs3
 * @returns {[number, number, number]}
 */
export function predictMulticlassMarketOffsetProbs(model, x, pMktProbs3) {
  const p0 = Math.max(1e-6, pMktProbs3[0]);
  const p1 = Math.max(1e-6, pMktProbs3[1]);
  const p2 = Math.max(1e-6, pMktProbs3[2]);
  const s = p0 + p1 + p2;
  const q0 = p0 / s;
  const q1 = p1 / s;
  const q2 = p2 / s;

  let e0 = model.intercepts[0];
  let e1 = model.intercepts[1];
  let e2 = model.intercepts[2];
  const d = model.means.length;
  const w0 = model.weights[0];
  const w1 = model.weights[1];
  const w2 = model.weights[2];

  for (let j = 0; j < d; j += 1) {
    const a0 = w0[j];
    const a1 = w1[j];
    const a2 = w2[j];
    if (a0 === 0 && a1 === 0 && a2 === 0) continue;
    const v = Number.isFinite(x[j]) ? x[j] : model.means[j];
    const zj = (v - model.means[j]) / model.stds[j];
    e0 += a0 * zj;
    e1 += a1 * zj;
    e2 += a2 * zj;
  }

  if (e0 === 0 && e1 === 0 && e2 === 0) {
    return [q0, q1, q2];
  }
  const [r0, r1, r2] = softmax3FromLogits(
    Math.log(q0) + e0,
    Math.log(q1) + e1,
    Math.log(q2) + e2,
  );
  return [r0, r1, r2];
}

/**
 * Compute exact 3-Way Multiclass Brier Score, Brier Skill Score (`BSS`),
 * and Log-Loss Skill vs market prior probabilities.
 *
 * @param {Array<[number, number, number]>} predProbs
 * @param {Array<[number, number, number]>} mktProbs
 * @param {number[]} yClasses Integer `0 | 1 | 2`
 */
export function computeMulticlassBrierSkillScore(
  predProbs,
  mktProbs,
  yClasses,
) {
  const n = yClasses.length;
  if (n === 0) {
    return {
      n: 0,
      brierModel: 0,
      brierBaseline: 0,
      brierSkillScore: 0,
      logLossModel: 0,
      logLossBaseline: 0,
      logLossSkill: 0,
    };
  }
  let bsModel = 0;
  let bsBase = 0;
  let llModel = 0;
  let llBase = 0;

  for (let i = 0; i < n; i += 1) {
    const yc = yClasses[i];
    const pm = predProbs[i];
    const pb = mktProbs[i];
    for (let c = 0; c < 3; c += 1) {
      const yic = yc === c ? 1 : 0;
      const dm = pm[c] - yic;
      const db = pb[c] - yic;
      bsModel += dm * dm;
      bsBase += db * db;
    }
    llModel -= Math.log(Math.max(1e-7, pm[yc]));
    llBase -= Math.log(Math.max(1e-7, pb[yc]));
  }
  bsModel /= n;
  bsBase /= n;
  llModel /= n;
  llBase /= n;

  const bss = bsBase > 1e-12 ? 1 - bsModel / bsBase : 0;
  const llSkill = llBase > 1e-12 ? 1 - llModel / llBase : 0;

  return {
    n,
    brierModel: Math.round(bsModel * 100000) / 100000,
    brierBaseline: Math.round(bsBase * 100000) / 100000,
    brierSkillScore: Math.round(bss * 100000) / 100000,
    logLossModel: Math.round(llModel * 100000) / 100000,
    logLossBaseline: Math.round(llBase * 100000) / 100000,
    logLossSkill: Math.round(llSkill * 100000) / 100000,
  };
}

/* ============================================================================
 * 6. DISCOVERY-ONLY 5-FOLD PURGED WALK-FORWARD CV ELASTIC-NET SELECTOR
 * ============================================================================ */

/**
 * Select `(α ∈ {0.5, 0.85, 1.0}, λ)` strictly inside Phase 1 Discovery via
 * **5-Fold Purged Expanding-Window Walk-Forward Cross-Validation** (with
 * fold-internal feature standardization and mandatory temporal embargo gap),
 * then freeze ONE sparse Master Model (`m = 1`) on Discovery.
 *
 * Also records the best sparse non-zero candidate as a transparent diagnostic
 * if the pure-market prior (`β = 0`) achieves the lowest CV log-loss.
 *
 * @param {{
 *   mode: 'BINARY' | 'MULTICLASS',
 *   X: number[][],
 *   y: number[],
 *   pMkt: number[] | Array<[number, number, number]>,
 *   dayNums: number[],
 *   featureNames: string[],
 *   alphas?: number[],
 *   lambdaMultipliers?: number[],
 *   numFolds?: number,
 *   embargoDays?: number,
 *   penalizeIntercept?: boolean,
 * }} params
 */
export function selectMarketOffsetElasticNetCV({
  mode = 'BINARY',
  X,
  y,
  pMkt,
  dayNums,
  featureNames,
  alphas = [0.5, 0.85, 1.0],
  lambdaMultipliers = [
    1.15, 0.85, 0.65, 0.45, 0.3, 0.2, 0.12, 0.07, 0.04, 0.02,
  ],
  numFolds = 5,
  embargoDays = 45,
  penalizeIntercept = true,
}) {
  const folds = buildPurgedExpandingFolds(dayNums, {
    numFolds,
    embargoDays,
    minTrainFrac: 0.25,
    minTrainRows: 30,
  });

  if (folds.length === 0) {
    const model =
      mode === 'MULTICLASS'
        ? fitMulticlassMarketOffsetElasticNet(X, y, pMkt, {
            alpha: 0.85,
            lambda: Infinity,
            featureNames,
            penalizeIntercept,
          })
        : fitBinaryMarketOffsetElasticNet(X, y, pMkt, {
            alpha: 0.85,
            lambda: Infinity,
            featureNames,
            penalizeIntercept,
          });
    return {
      folds: [],
      selectedAlpha: 0.85,
      selectedLambda: Infinity,
      pureMarketWonCv: true,
      cvGrid: [],
      cvMarketLogLoss: model.marketLogLoss,
      cvBestLogLoss: model.marketLogLoss,
      cvBestBss: 0,
      model,
      diagnosticSparseModel: model,
    };
  }

  // Pre-slice fold data & fit fold-internal standardizer ONCE per fold (zero fold leakage!)
  const foldData = folds.map((f) => {
    const trainX = f.trainIndices.map((i) => X[i]);
    return {
      ...f,
      trainX,
      trainStd: fitStandardizer(trainX),
      trainY: f.trainIndices.map((i) => y[i]),
      trainP: f.trainIndices.map((i) => pMkt[i]),
      valX: f.valIndices.map((i) => X[i]),
      valY: f.valIndices.map((i) => y[i]),
      valP: f.valIndices.map((i) => pMkt[i]),
    };
  });

  // Evaluate pure market baseline (`β = 0`) on purged validation folds
  let totalValN = 0;
  const allValMkt = [];
  const allValY = [];
  let pureMarketNll = 0;
  for (const fd of foldData) {
    for (let i = 0; i < fd.valY.length; i += 1) {
      totalValN += 1;
      allValY.push(fd.valY[i]);
      allValMkt.push(fd.valP[i]);
      if (mode === 'MULTICLASS') {
        pureMarketNll -= Math.log(Math.max(1e-7, fd.valP[i][fd.valY[i]]));
      } else {
        const p = Math.max(1e-5, Math.min(1 - 1e-5, fd.valP[i]));
        pureMarketNll -=
          fd.valY[i] * Math.log(p) + (1 - fd.valY[i]) * Math.log(1 - p);
      }
    }
  }
  const cvMarketLogLoss = pureMarketNll / Math.max(1, totalValN);

  const cvGrid = [
    {
      alpha: 1.0,
      lambda: Infinity,
      lambdaMult: Infinity,
      cvLogLoss: Math.round(cvMarketLogLoss * 1000000) / 1000000,
      cvBss: 0,
      meanNonZero: 0,
      isPureMarketAnchor: true,
    },
  ];

  let bestEntry = cvGrid[0];
  let bestSparseNonZeroEntry = null;

  for (const alpha of alphas) {
    const lamMax =
      mode === 'MULTICLASS'
        ? computeMulticlassMarketOffsetLambdaMax(X, y, pMkt, alpha)
        : computeBinaryMarketOffsetLambdaMax(X, y, pMkt, alpha);

    // Warm-start cache per fold along decreasing lambda path (exact unique convex optimum!)
    const warmByFold = new Array(foldData.length).fill(null);

    for (const mult of lambdaMultipliers) {
      const lam = lamMax * mult;
      let sumNll = 0;
      let sumNz = 0;
      const allValPred = [];

      for (let fIdx = 0; fIdx < foldData.length; fIdx += 1) {
        const fd = foldData[fIdx];
        const prev = warmByFold[fIdx];
        if (mode === 'MULTICLASS') {
          const m = fitMulticlassMarketOffsetElasticNet(
            fd.trainX,
            fd.trainY,
            fd.trainP,
            {
              alpha,
              lambda: lam,
              featureNames,
              penalizeIntercept,
              maxOuterIter: 20,
              maxInnerIter: 25,
              initIntercepts: prev?.intercepts ?? null,
              initWeights: prev?.weights ?? null,
              precomputedStd: fd.trainStd,
            },
          );
          warmByFold[fIdx] = m;
          sumNz += m.survivingFeatureCount;
          for (let i = 0; i < fd.valX.length; i += 1) {
            const pr = predictMulticlassMarketOffsetProbs(
              m,
              fd.valX[i],
              fd.valP[i],
            );
            allValPred.push(pr);
            sumNll -= Math.log(Math.max(1e-7, pr[fd.valY[i]]));
          }
        } else {
          const m = fitBinaryMarketOffsetElasticNet(
            fd.trainX,
            fd.trainY,
            fd.trainP,
            {
              alpha,
              lambda: lam,
              featureNames,
              penalizeIntercept,
              maxOuterIter: 25,
              maxInnerIter: 35,
              initIntercept: prev?.intercept ?? 0,
              initWeights: prev?.weights ?? null,
              precomputedStd: fd.trainStd,
            },
          );
          warmByFold[fIdx] = m;
          sumNz += m.nonZeroCount;
          for (let i = 0; i < fd.valX.length; i += 1) {
            const pr = predictBinaryMarketOffsetProb(m, fd.valX[i], fd.valP[i]);
            allValPred.push(pr);
            const pc = Math.max(1e-7, Math.min(1 - 1e-7, pr));
            sumNll -=
              fd.valY[i] * Math.log(pc) + (1 - fd.valY[i]) * Math.log(1 - pc);
          }
        }
      }

      const cvLogLoss = sumNll / Math.max(1, totalValN);
      const meanNonZero = sumNz / foldData.length;
      const bssObj =
        mode === 'MULTICLASS'
          ? computeMulticlassBrierSkillScore(allValPred, allValMkt, allValY)
          : computeBrierSkillScore(allValPred, allValMkt, allValY);

      const entry = {
        alpha,
        lambda: Math.round(lam * 1000000) / 1000000,
        lambdaMult: mult,
        cvLogLoss: Math.round(cvLogLoss * 1000000) / 1000000,
        cvBss: bssObj.brierSkillScore,
        meanNonZero: Math.round(meanNonZero * 100) / 100,
        isPureMarketAnchor: false,
      };
      cvGrid.push(entry);

      if (entry.cvLogLoss < bestEntry.cvLogLoss - 1e-9) {
        bestEntry = entry;
      }
      if (
        entry.meanNonZero >= 0.6 &&
        (!bestSparseNonZeroEntry ||
          entry.cvLogLoss < bestSparseNonZeroEntry.cvLogLoss - 1e-9)
      ) {
        bestSparseNonZeroEntry = entry;
      }
    }
  }

  // Refit ONE frozen Master Model (`m = 1`) on all Phase 1 Discovery data with selected `(α*, λ*)`
  const refit = (entry) =>
    mode === 'MULTICLASS'
      ? fitMulticlassMarketOffsetElasticNet(X, y, pMkt, {
          alpha: entry.alpha,
          lambda: entry.lambda,
          featureNames,
          penalizeIntercept,
        })
      : fitBinaryMarketOffsetElasticNet(X, y, pMkt, {
          alpha: entry.alpha,
          lambda: entry.lambda,
          featureNames,
          penalizeIntercept,
        });

  const model = refit(bestEntry);
  const diagnosticSparseModel =
    bestSparseNonZeroEntry && bestSparseNonZeroEntry !== bestEntry
      ? refit(bestSparseNonZeroEntry)
      : model;

  return {
    folds: folds.map((f) => ({
      fold: f.fold,
      trainN: f.trainIndices.length,
      valN: f.valIndices.length,
      embargoGapDays: f.embargoGapDays,
      purgedCount: f.purgedCount,
    })),
    embargoDays,
    selectedAlpha: bestEntry.alpha,
    selectedLambda: bestEntry.lambda,
    pureMarketWonCv:
      bestEntry.isPureMarketAnchor ||
      (mode === 'MULTICLASS'
        ? model.survivingFeatureCount === 0
        : model.nonZeroCount === 0),
    cvMarketLogLoss: Math.round(cvMarketLogLoss * 1000000) / 1000000,
    cvBestLogLoss: bestEntry.cvLogLoss,
    cvBestBss: bestEntry.cvBss,
    cvGrid,
    model,
    diagnosticSparseModel,
  };
}
