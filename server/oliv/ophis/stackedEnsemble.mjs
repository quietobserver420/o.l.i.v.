/**
 * Upgrade F — Stacked Interaction Ensemble, Rolling Elo Anchor, Platt Calibration,
 * Brier Skill Score, Vig-Free 3-Way Odds, and 0.25x Fractional Kelly Sizing.
 *
 * Strictly zero-lookahead:
 *   - `RollingEloTracker` updates ONLY after a match completes.
 *   - `fitPlattCalibrator` and `fitLogisticEnsemble` are trained strictly on
 *     Phase 1 Discovery records and frozen for Phase 2 Locked Out-of-Sample Holdout.
 */

export function sigmoid(z) {
  if (!Number.isFinite(z)) return 0.5;
  if (z >= 0) {
    const e = Math.exp(-Math.min(z, 35));
    return 1 / (1 + e);
  }
  const e = Math.exp(Math.max(z, -35));
  return e / (1 + e);
}

export function logit(p) {
  const clamped = Math.max(1e-6, Math.min(1 - 1e-6, p));
  return Math.log(clamped / (1 - clamped));
}

/**
 * Convert American Moneyline odds (`-150`, `+220`) to European Decimal odds (`1.6667`, `3.20`).
 *
 * @param {number} americanOdds
 * @returns {number | null}
 */
export function decimalOddsFromAmerican(americanOdds) {
  if (!Number.isFinite(americanOdds) || americanOdds === 0) return null;
  if (americanOdds > 0) return 1 + americanOdds / 100;
  return 1 + 100 / -americanOdds;
}

/**
 * Convert Decimal odds (`2.50`) to American Moneyline odds (`+150`).
 *
 * @param {number} decimalOdds
 * @returns {number | null}
 */
export function americanOddsFromDecimal(decimalOdds) {
  if (!Number.isFinite(decimalOdds) || decimalOdds <= 1.0001) return null;
  if (decimalOdds >= 2.0) return Math.round((decimalOdds - 1) * 100);
  return Math.round(-100 / (decimalOdds - 1));
}

/**
 * Compute vig-free 2-way probabilities from Decimal odds `(homeDec, awayDec)`.
 *
 * @param {number} homeDec
 * @param {number} awayDec
 */
export function vigFreeTwoWayDecimalProbs(homeDec, awayDec) {
  if (
    !Number.isFinite(homeDec) ||
    !Number.isFinite(awayDec) ||
    homeDec <= 1 ||
    awayDec <= 1
  ) {
    return null;
  }
  const rH = 1 / homeDec;
  const rA = 1 / awayDec;
  const sum = rH + rA;
  return {
    pHome: rH / sum,
    pAway: rA / sum,
    overround: sum,
  };
}

/**
 * Compute vig-free 3-way probabilities from Decimal odds `(homeDec, drawDec, awayDec)`.
 *
 * @param {number} homeDec
 * @param {number} drawDec
 * @param {number} awayDec
 */
export function vigFreeThreeWayDecimalProbs(homeDec, drawDec, awayDec) {
  if (
    !Number.isFinite(homeDec) ||
    !Number.isFinite(drawDec) ||
    !Number.isFinite(awayDec) ||
    homeDec <= 1 ||
    drawDec <= 1 ||
    awayDec <= 1
  ) {
    return null;
  }
  const rH = 1 / homeDec;
  const rD = 1 / drawDec;
  const rA = 1 / awayDec;
  const sum = rH + rD + rA;
  return {
    pHome: rH / sum,
    pDraw: rD / sum,
    pAway: rA / sum,
    overround: sum,
  };
}

/**
 * Zero-Lookahead Online Rolling Elo Tracker supporting multi-season carryover
 * regression toward 1500 and margin-of-victory damping.
 */
export class RollingEloTracker {
  /**
   * @param {{
   *   initialRating?: number,
   *   kFactor?: number,
   *   homeAdvantage?: number,
   *   seasonCarryover?: number,
   *   useMov?: boolean,
   * }} [options]
   */
  constructor({
    initialRating = 1500,
    kFactor = 20,
    homeAdvantage = 48,
    seasonCarryover = 0.75,
    useMov = true,
  } = {}) {
    this.initialRating = initialRating;
    this.kFactor = kFactor;
    this.homeAdvantage = homeAdvantage;
    this.seasonCarryover = seasonCarryover;
    this.useMov = useMov;
    this.ratings = new Map();
    this.lastSeason = null;
  }

  onSeasonChange(season) {
    if (this.lastSeason !== null && season !== this.lastSeason) {
      for (const [team, rating] of this.ratings.entries()) {
        const regressed =
          this.initialRating +
          this.seasonCarryover * (rating - this.initialRating);
        this.ratings.set(team, regressed);
      }
    }
    this.lastSeason = season;
  }

  getRating(team) {
    return this.ratings.has(team) ? this.ratings.get(team) : this.initialRating;
  }

  predictHomeWinProb(homeTeam, awayTeam, { isNeutralSite = false } = {}) {
    const h = this.getRating(homeTeam);
    const a = this.getRating(awayTeam);
    const hfa = isNeutralSite ? 0 : this.homeAdvantage;
    const diff = h + hfa - a;
    return 1 / (1 + Math.pow(10, -diff / 400));
  }

  update(
    homeTeam,
    awayTeam,
    homeScore,
    awayScore,
    { isNeutralSite = false } = {},
  ) {
    const h = this.getRating(homeTeam);
    const a = this.getRating(awayTeam);
    const expectedHome = this.predictHomeWinProb(homeTeam, awayTeam, {
      isNeutralSite,
    });
    const actualHome =
      homeScore > awayScore ? 1.0 : homeScore < awayScore ? 0.0 : 0.5;
    let mult = 1.0;
    if (this.useMov && homeScore !== awayScore) {
      const margin = Math.abs(homeScore - awayScore);
      const winnerEloDiff =
        homeScore > awayScore
          ? h + (isNeutralSite ? 0 : this.homeAdvantage) - a
          : a - (h + (isNeutralSite ? 0 : this.homeAdvantage));
      mult = Math.log(margin + 1) * (2.2 / (winnerEloDiff * 0.001 + 2.2));
    }
    const delta = this.kFactor * mult * (actualHome - expectedHome);
    this.ratings.set(homeTeam, h + delta);
    this.ratings.set(awayTeam, a - delta);
    return { homeRating: h + delta, awayRating: a - delta, delta };
  }
}

/**
 * Fit a regularized logistic regression model `P(y=1|x) = sigmoid(w0 + w^T x)`
 * using deterministic L2-penalized Newton-Raphson / IRLS with standardization.
 * Trained STRICTLY on Phase 1 Discovery data.
 *
 * @param {number[][]} X Matrix of `N x D` numeric features
 * @param {number[]} y Binary labels (`0` or `1`)
 * @param {{ l2Lambda?: number, maxIter?: number, tol?: number }} [options]
 */
export function fitLogisticEnsemble(
  X,
  y,
  { l2Lambda = 2.0, maxIter = 40, tol = 1e-7 } = {},
) {
  const n = X.length;
  if (n === 0) {
    return {
      intercept: 0,
      weights: [],
      means: [],
      stds: [],
      converged: false,
      n: 0,
    };
  }
  const d = X[0].length;
  const means = new Array(d).fill(0);
  const stds = new Array(d).fill(1);

  for (let j = 0; j < d; j += 1) {
    let sum = 0;
    for (let i = 0; i < n; i += 1) sum += X[i][j];
    means[j] = sum / n;
    let varSum = 0;
    for (let i = 0; i < n; i += 1) {
      const diff = X[i][j] - means[j];
      varSum += diff * diff;
    }
    const s = Math.sqrt(varSum / Math.max(1, n));
    stds[j] = s > 1e-8 ? s : 1.0;
  }

  // Build standardized design matrix with intercept column 0 = 1.0
  const pDim = d + 1;
  const Z = new Array(n);
  for (let i = 0; i < n; i += 1) {
    const row = new Float64Array(pDim);
    row[0] = 1.0;
    for (let j = 0; j < d; j += 1) {
      row[j + 1] = (X[i][j] - means[j]) / stds[j];
    }
    Z[i] = row;
  }

  // Initialize beta with empirical base rate log-odds
  const posCount = y.reduce((a, b) => a + (b > 0.5 ? 1 : 0), 0);
  const baseP = Math.max(0.01, Math.min(0.99, (posCount + 0.5) / (n + 1)));
  const beta = new Float64Array(pDim);
  beta[0] = logit(baseP);

  let converged = false;

  for (let iter = 0; iter < maxIter; iter += 1) {
    const grad = new Float64Array(pDim);
    const H = Array.from({ length: pDim }, () => new Float64Array(pDim));

    for (let i = 0; i < n; i += 1) {
      const zi = Z[i];
      let eta = 0;
      for (let j = 0; j < pDim; j += 1) eta += beta[j] * zi[j];
      const pi = sigmoid(eta);
      const err = y[i] - pi;
      const wi = Math.max(1e-6, pi * (1 - pi));

      for (let j = 0; j < pDim; j += 1) {
        grad[j] += zi[j] * err;
        for (let k = j; k < pDim; k += 1) {
          H[j][k] += wi * zi[j] * zi[k];
        }
      }
    }

    // Symmetrize Hessian and apply L2 penalty to feature weights (not intercept)
    for (let j = 0; j < pDim; j += 1) {
      for (let k = 0; k < j; k += 1) H[j][k] = H[k][j];
      if (j > 0) {
        grad[j] -= l2Lambda * beta[j];
        H[j][j] += l2Lambda;
      } else {
        H[0][0] += 1e-4; // Tiny ridge on intercept for strict invertibility
      }
    }

    const step = solveLinearSystem(H, grad);
    if (!step) break;

    let maxStep = 0;
    for (let j = 0; j < pDim; j += 1) {
      const clampedStep = Math.max(-5, Math.min(5, step[j]));
      beta[j] += clampedStep;
      if (Math.abs(clampedStep) > maxStep) maxStep = Math.abs(clampedStep);
    }

    if (maxStep < tol) {
      converged = true;
      break;
    }
  }

  return {
    intercept: beta[0],
    weights: Array.from(beta.slice(1)),
    means,
    stds,
    converged,
    n,
    l2Lambda,
  };
}

/**
 * Predict calibrated probability from a frozen logistic ensemble model.
 *
 * @param {ReturnType<typeof fitLogisticEnsemble>} model
 * @param {number[]} x
 * @returns {number}
 */
export function predictLogisticProb(model, x) {
  let eta = model.intercept;
  for (let j = 0; j < model.weights.length; j += 1) {
    const zj = (x[j] - model.means[j]) / model.stds[j];
    eta += model.weights[j] * zj;
  }
  return sigmoid(eta);
}

/**
 * Gaussian elimination with partial pivoting for small `D x D` symmetric systems.
 */
function solveLinearSystem(A, b) {
  const n = b.length;
  const M = A.map((row, i) => {
    const copy = new Float64Array(n + 1);
    copy.set(row, 0);
    copy[n] = b[i];
    return copy;
  });

  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    let maxAbs = Math.abs(M[col][col]);
    for (let row = col + 1; row < n; row += 1) {
      const v = Math.abs(M[row][col]);
      if (v > maxAbs) {
        maxAbs = v;
        pivot = row;
      }
    }
    if (maxAbs < 1e-12) return null;
    if (pivot !== col) {
      const tmp = M[col];
      M[col] = M[pivot];
      M[pivot] = tmp;
    }
    const diag = M[col][col];
    for (let row = col + 1; row < n; row += 1) {
      const factor = M[row][col] / diag;
      for (let k = col; k <= n; k += 1) {
        M[row][k] -= factor * M[col][k];
      }
    }
  }

  const x = new Float64Array(n);
  for (let row = n - 1; row >= 0; row -= 1) {
    let sum = M[row][n];
    for (let k = row + 1; k < n; k += 1) {
      sum -= M[row][k] * x[k];
    }
    x[row] = sum / M[row][row];
  }
  return x;
}

/**
 * Fit 1D Platt Probability Calibrator (`P(y=1|s) = sigmoid(a * s + b)`) using
 * Platt's target smoothing `(N_+ + 1)/(N_+ + 2)` and `1/(N_- + 2)` to avoid
 * overfitting on small slices.
 *
 * @param {number[]} rawScores
 * @param {number[]} labels Binary 0/1 outcomes
 * @param {{ l2Lambda?: number }} [options]
 */
export function fitPlattCalibrator(rawScores, labels, { l2Lambda = 1.0 } = {}) {
  const n = rawScores.length;
  if (n < 5) {
    const meanY = n > 0 ? labels.reduce((s, v) => s + v, 0) / n : 0.5;
    return {
      a: 0,
      b: logit(Math.max(0.05, Math.min(0.95, meanY))),
      n,
      meanScore: 0,
      stdScore: 1,
    };
  }

  const pos = labels.filter((v) => v > 0.5).length;
  const neg = n - pos;
  const tPos = (pos + 1) / (pos + 2);
  const tNeg = 1 / (neg + 2);
  const smoothedY = labels.map((v) => (v > 0.5 ? tPos : tNeg));

  const X = rawScores.map((s) => [s]);
  const model = fitLogisticEnsemble(X, smoothedY, { l2Lambda });
  return {
    a: model.weights[0],
    b: model.intercept,
    meanScore: model.means[0],
    stdScore: model.stds[0],
    n,
  };
}

/**
 * Predict calibrated probability from a frozen 1D Platt calibrator.
 *
 * @param {ReturnType<typeof fitPlattCalibrator>} calibrator
 * @param {number} rawScore
 */
export function predictPlattProb(calibrator, rawScore) {
  const z = (rawScore - calibrator.meanScore) / calibrator.stdScore;
  return sigmoid(calibrator.a * z + calibrator.b);
}

/**
 * Mean Brier Score `mean((p_i - y_i)^2)` (lower is better).
 *
 * @param {number[]} probs
 * @param {number[]} outcomes Binary 0/1
 */
export function computeBrierScore(probs, outcomes) {
  if (probs.length === 0) return 0.25;
  let sum = 0;
  for (let i = 0; i < probs.length; i += 1) {
    const d = probs[i] - outcomes[i];
    sum += d * d;
  }
  return sum / probs.length;
}

/**
 * Brier Skill Score `BSS = 1 - Brier(model) / Brier(baseline)`.
 * Positive BSS indicates calibrated probabilistic improvement over baseline
 * (e.g. closing market or Squiggle benchmark).
 *
 * @param {number[]} modelProbs
 * @param {number[]} baselineProbs
 * @param {number[]} outcomes
 */
export function computeBrierSkillScore(modelProbs, baselineProbs, outcomes) {
  const bModel = computeBrierScore(modelProbs, outcomes);
  const bBase = computeBrierScore(baselineProbs, outcomes);
  const bss = bBase > 1e-12 ? 1 - bModel / bBase : 0;
  return {
    brierModel: Math.round(bModel * 100000) / 100000,
    brierBaseline: Math.round(bBase * 100000) / 100000,
    brierSkillScore: Math.round(bss * 100000) / 100000,
  };
}

/**
 * Evaluate a graded betting portfolio under:
 *   - Flat `$100` Moneyline staking (`flatMlRoiPct`, `flatMlProfit`)
 *   - Standard `-110` ATS Spread staking (`atsRoiPct`, `atsProfit`)
 *   - `0.25x Fractional Kelly` (capped at `3u`, optional `+EV > minEv` gate)
 *
 * Each bet record may specify `{ calibratedProb, decimalOdds, won, push, atsOutcome }`.
 *
 * @param {Array<{
 *   calibratedProb: number,
 *   decimalOdds: number | null,
 *   won: boolean,
 *   push?: boolean,
 *   atsOutcome?: 'WIN' | 'LOSS' | 'PUSH' | null,
 * }>} bets
 * @param {{ kellyFraction?: number, maxUnits?: number, minEv?: number, bankrollUnits?: number }} [options]
 */
export function computeKellyPortfolio(
  bets,
  {
    kellyFraction = 0.25,
    maxUnits = 3.0,
    minEv = 0.0,
    bankrollUnits = 100,
  } = {},
) {
  let flatCount = 0;
  let flatProfit = 0;

  let atsWins = 0;
  let atsLosses = 0;
  let atsProfit = 0;

  let kellyCount = 0;
  let kellyTotalUnitsStaked = 0;
  let kellyProfitUnits = 0;
  let runningBankroll = bankrollUnits;
  let peakBankroll = bankrollUnits;
  let maxDrawdownPct = 0;

  for (const b of bets) {
    if (b.atsOutcome === 'WIN') {
      atsWins += 1;
      atsProfit += 100 * (100 / 110); // +90.909 on -110
    } else if (b.atsOutcome === 'LOSS') {
      atsLosses += 1;
      atsProfit -= 100;
    }

    if (b.push) continue;
    const d = b.decimalOdds;
    if (!Number.isFinite(d) || d <= 1.001) continue;

    // Flat $100 ML
    flatCount += 1;
    flatProfit += b.won ? 100 * (d - 1) : -100;

    // 0.25x Fractional Kelly (cap 3u)
    const p = Math.max(0.01, Math.min(0.99, b.calibratedProb ?? 0.5));
    const ev = p * d - 1;
    if (ev > minEv) {
      const fullKelly = Math.max(0, (p * (d - 1) - (1 - p)) / (d - 1));
      const units = Math.min(
        maxUnits,
        Math.max(0, kellyFraction * fullKelly * 100),
      );
      if (units >= 0.05) {
        kellyCount += 1;
        kellyTotalUnitsStaked += units;
        const delta = b.won ? units * (d - 1) : -units;
        kellyProfitUnits += delta;
        runningBankroll = Math.max(1, runningBankroll + delta);
        if (runningBankroll > peakBankroll) peakBankroll = runningBankroll;
        const dd = ((peakBankroll - runningBankroll) / peakBankroll) * 100;
        if (dd > maxDrawdownPct) maxDrawdownPct = dd;
      }
    }
  }

  const atsTotal = atsWins + atsLosses;
  const flatMlRoiPct =
    flatCount > 0 ? (flatProfit / (flatCount * 100)) * 100 : 0;
  const atsRoiPct = atsTotal > 0 ? (atsProfit / (atsTotal * 100)) * 100 : 0;
  const kellyRoiPct =
    kellyTotalUnitsStaked > 0
      ? (kellyProfitUnits / kellyTotalUnitsStaked) * 100
      : 0;
  const bankrollGrowthPct =
    ((runningBankroll - bankrollUnits) / bankrollUnits) * 100;

  return {
    flatCount,
    flatProfit: Math.round(flatProfit * 100) / 100,
    flatMlRoiPct: Math.round(flatMlRoiPct * 100) / 100,
    atsWins,
    atsTotal,
    atsWinPct:
      atsTotal > 0 ? Math.round((atsWins / atsTotal) * 10000) / 100 : 0,
    atsRoiPct: Math.round(atsRoiPct * 100) / 100,
    kellyCount,
    kellyTotalUnitsStaked: Math.round(kellyTotalUnitsStaked * 100) / 100,
    kellyProfitUnits: Math.round(kellyProfitUnits * 100) / 100,
    kellyRoiPct: Math.round(kellyRoiPct * 100) / 100,
    bankrollGrowthPct: Math.round(bankrollGrowthPct * 100) / 100,
    maxDrawdownPct: Math.round(maxDrawdownPct * 100) / 100,
  };
}
