/**
 * Stage 3.0 — Three Forensic-Hardened Online Runtime Mathematical Laws:
 *
 *   1. Ville's Anytime-Valid Logit-Offset Martingale `e-Process` & Wald Decay
 *      Circuit-Breaker:
 *        p_model,i = sigmoid(logit(clamp(p_mkt,i, 0.005, 0.995)) + Δη_engine)
 *        LR_i(WIN)  = p_model,i / p_mkt,i      (> 1.0 whenever Δη_engine > 0)
 *        LR_i(LOSS) = (1 - p_model,i) / (1 - p_mkt,i)
 *        LR_i(PUSH) = 1.0  (ΔlogM = 0.0 exact integer PUSH neutrality)
 *        E_{H0}[LR_i] = p_mkt,i*(p_model,i/p_mkt,i) + (1-p_mkt,i)*((1-p_model,i)/(1-p_mkt,i)) === 1.0
 *      Accumulated in log-space clamped to [-50, +50]:
 *        M_t >= 20.0 -> anytime-valid α <= 0.05 promotion flag
 *        M_t <= 0.05 -> automatic REGIME_DECAY_QUARANTINE alert
 *
 *   2. Baker-McHale (2013) Uncertainty-Shrunk Kelly with Non-Positive EV Gate:
 *        if (μ_EV <= 0) return 0  // checked FIRST before squaring μ_EV!
 *        σ_p^2 = σ_est^2 / (N_hold + N_live_scriptorium)
 *        S_BM  = μ_EV^2 / (μ_EV^2 + d^2 * σ_p^2)
 *        stake = min(maxStakeUnits, 3.0, 0.25 * (μ_EV / (d - 1)) * S_BM * bankrollUnits * smallMsrfMult)
 *
 *   3. Vovk-Shafer Split Conformal Intervals with Non-Negative Totals Clip:
 *        rank = ceil((n + 1) * (1 - α))
 *        q_(1-α) = sortedAbsResiduals[min(n, rank) - 1]
 *        Game Totals lower bound clipped at Math.max(0, ŷ_total - q_(1-α))
 *
 * Strictly isolated inside `server/oliv/ophis/`.
 */
import { logit, sigmoid } from './stackedEnsemble.mjs';

export const VILLE_CONSTANTS = Object.freeze({
  MIN_PMKT: 0.005,
  MAX_PMKT: 0.995,
  LOG_M_MIN: -50,
  LOG_M_MAX: 50,
  PROMOTION_THRESHOLD_M: 20.0, // α <= 0.05 anytime-valid (Ville's inequality)
  DECAY_QUARANTINE_THRESHOLD_M: 0.05, // Wald sequential decay circuit-breaker
});

export const BAKER_MCHALE_CONSTANTS = Object.freeze({
  DEFAULT_KELLY_FRACTION: 0.25,
  HARD_SINGLE_MATCH_CAP_UNITS: 3.0,
  DEFAULT_BANKROLL_UNITS: 100.0,
});

function roundN(v, digits = 6) {
  if (!Number.isFinite(v)) return 0;
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

export function clampProb(
  p,
  minP = VILLE_CONSTANTS.MIN_PMKT,
  maxP = VILLE_CONSTANTS.MAX_PMKT,
) {
  if (!Number.isFinite(p)) return 0.5;
  return Math.max(minP, Math.min(maxP, p));
}

/* ============================================================================
 * 1. VILLE'S ANYTIME-VALID LOGIT-OFFSET MARTINGALE E-PROCESS & WALD DECAY
 * ============================================================================ */

/**
 * Compute match-specific model probability `p_model = sigmoid(logit(p_mkt) + deltaEta)`
 * and exact likelihood ratios under `H0: Y ~ Bernoulli(p_mkt)`.
 *
 * Guarantees:
 *   - For any `deltaEta > 0` and any `p_mkt ∈ [0.005, 0.995]` (from longshot
 *     underdogs to `-900` favorites `p_mkt = 0.90`), `lrWin > 1.0` strictly.
 *   - `expectedLrUnderH0 === 1.000000` identically (exact martingale increment).
 *   - Exact integer `PUSH` returns `lr = 1.0`, `deltaLogM = 0.0`.
 *
 * @param {{
 *   pMkt: number,
 *   deltaEta: number,
 *   outcome?: 'WIN' | 'HIT' | 'LOSS' | 'MISS' | 'PUSH' | 'VOID' | 'PENDING' | 1 | 0 | null,
 * }} params
 */
export function computeLogitOffsetLikelihoodStep({
  pMkt,
  deltaEta,
  outcome = null,
}) {
  const pMktClamped = clampProb(pMkt);
  const eta = Number.isFinite(deltaEta) ? deltaEta : 0;
  const pModel = sigmoid(logit(pMktClamped) + eta);
  const lrWin = pModel / pMktClamped;
  const lrLoss = (1 - pModel) / (1 - pMktClamped);
  const expectedLrUnderH0 = pMktClamped * lrWin + (1 - pMktClamped) * lrLoss;

  const normOutcome =
    outcome === 1
      ? 'WIN'
      : outcome === 0
        ? 'LOSS'
        : String(outcome ?? 'PENDING')
            .trim()
            .toUpperCase();

  let lr = 1.0;
  let deltaLogM = 0.0;
  let resolvedType = 'PENDING';

  if (normOutcome === 'WIN' || normOutcome === 'HIT') {
    lr = lrWin;
    deltaLogM = Math.log(lrWin);
    resolvedType = 'WIN';
  } else if (normOutcome === 'LOSS' || normOutcome === 'MISS') {
    lr = lrLoss;
    deltaLogM = Math.log(lrLoss);
    resolvedType = 'LOSS';
  } else if (normOutcome === 'PUSH' || normOutcome === 'VOID') {
    lr = 1.0;
    deltaLogM = 0.0;
    resolvedType = 'PUSH';
  }

  return {
    pMkt: roundN(pMktClamped, 6),
    deltaEta: roundN(eta, 6),
    pModel: roundN(pModel, 6),
    lrWin: roundN(lrWin, 6),
    lrLoss: roundN(lrLoss, 6),
    expectedLrUnderH0: roundN(expectedLrUnderH0, 12),
    outcome: resolvedType,
    lr: roundN(lr, 6),
    deltaLogM: roundN(deltaLogM, 8),
  };
}

/**
 * Evaluate a sequential stream of graded Scriptorium / live engine outcomes
 * under Ville's anytime-valid Logit-Offset Martingale `e-Process`.
 *
 * @param {Array<{
 *   id?: string,
 *   pMkt: number,
 *   deltaEta?: number,
 *   outcome: 'WIN' | 'HIT' | 'LOSS' | 'MISS' | 'PUSH' | 'VOID' | 'PENDING' | 1 | 0 | null,
 *   timestamp?: string,
 * }>} records
 * @param {{
 *   defaultDeltaEta?: number,
 *   promotionThreshold?: number,
 *   decayQuarantineThreshold?: number,
 * }} [options]
 */
export function evaluateVilleEProcess(
  records = [],
  {
    defaultDeltaEta = 0.15,
    promotionThreshold = VILLE_CONSTANTS.PROMOTION_THRESHOLD_M,
    decayQuarantineThreshold = VILLE_CONSTANTS.DECAY_QUARANTINE_THRESHOLD_M,
  } = {},
) {
  let logM = 0.0;
  let maxLogM = 0.0;
  let minLogM = 0.0;
  let wins = 0;
  let losses = 0;
  let pushes = 0;
  let pending = 0;
  let everPromoted = false;
  let everQuarantined = false;
  const trajectory = [];

  for (let i = 0; i < records.length; i += 1) {
    const rec = records[i];
    if (!rec) continue;
    const step = computeLogitOffsetLikelihoodStep({
      pMkt: Number(rec.pMkt),
      deltaEta: Number.isFinite(rec.deltaEta) ? rec.deltaEta : defaultDeltaEta,
      outcome: rec.outcome,
    });

    if (step.outcome === 'WIN') wins += 1;
    else if (step.outcome === 'LOSS') losses += 1;
    else if (step.outcome === 'PUSH') pushes += 1;
    else pending += 1;

    logM = Math.max(
      VILLE_CONSTANTS.LOG_M_MIN,
      Math.min(VILLE_CONSTANTS.LOG_M_MAX, logM + step.deltaLogM),
    );
    if (logM > maxLogM) maxLogM = logM;
    if (logM < minLogM) minLogM = logM;

    const currentM = Math.exp(logM);
    if (currentM >= promotionThreshold) everPromoted = true;
    if (currentM <= decayQuarantineThreshold) everQuarantined = true;

    trajectory.push({
      index: i + 1,
      id: rec.id ?? null,
      outcome: step.outcome,
      pMkt: step.pMkt,
      pModel: step.pModel,
      lr: step.lr,
      deltaLogM: step.deltaLogM,
      logM: roundN(logM, 6),
      mValue: roundN(currentM, 6),
    });
  }

  const mValue = Math.exp(logM);
  const maxM = Math.exp(maxLogM);
  const minM = Math.exp(minLogM);
  const promotionFlag = mValue >= promotionThreshold;
  const decayQuarantine = mValue <= decayQuarantineThreshold;
  const anytimeAlphaBound = roundN(Math.min(1.0, 1 / Math.max(1.0, maxM)), 6);

  let status = 'MONITORING';
  if (decayQuarantine) status = 'REGIME_DECAY_QUARANTINE';
  else if (promotionFlag) status = 'ANYTIME_VALID_PROMOTED';
  else if (mValue >= 5.0) status = 'ELEVATED_POSITIVE_DRIFT';
  else if (mValue <= 0.2) status = 'DECAY_WARNING';

  return {
    law: 'VILLE_LOGIT_OFFSET_MARTINGALE_E_PROCESS',
    gradedCount: wins + losses,
    wins,
    losses,
    pushes,
    pending,
    logM: roundN(logM, 6),
    mValue: roundN(mValue, 6),
    maxM: roundN(maxM, 6),
    minM: roundN(minM, 6),
    anytimeAlphaBound,
    promotionThreshold,
    decayQuarantineThreshold,
    promotionFlag,
    everPromoted,
    decayQuarantine,
    everQuarantined,
    status,
    trajectory,
  };
}

/* ============================================================================
 * 2. BAKER-McHALE (2013) UNCERTAINTY-SHRUNK KELLY WITH NON-POSITIVE EV GATE
 * ============================================================================ */

/**
 * Compute Baker-McHale (2013) parameter-uncertainty shrunk fractional Kelly stake.
 *
 * CRITICAL INVARIANT:
 *   Enforces `if (muEv <= 0) return 0` FIRST before squaring `muEv`, so negative
 *   expected value (`muEv < 0`) can NEVER square into a positive shrinkage factor
 *   or produce a non-zero stake.
 *
 *   σ_p^2 = σ_est^2 / (N_hold + N_live_scriptorium)
 *   S_BM  = μ_EV^2 / (μ_EV^2 + d^2 * σ_p^2)
 *   stake = min(cap, 3.0, kellyFraction * (μ_EV / (d - 1)) * S_BM * bankrollUnits * smallMsrfMult)
 *
 * @param {{
 *   decimalOdds: number,
 *   pModel?: number | null,
 *   muEv?: number | null,
 *   sigmaEst: number,
 *   nHold: number,
 *   nLiveScriptorium?: number,
 *   kellyFraction?: number,
 *   maxStakeUnits?: number,
 *   bankrollUnits?: number,
 *   smallMsrfMultiplier?: number,
 * }} params
 */
export function computeBakerMcHaleKelly({
  decimalOdds,
  pModel = null,
  muEv = null,
  sigmaEst,
  nHold,
  nLiveScriptorium = 0,
  kellyFraction = BAKER_MCHALE_CONSTANTS.DEFAULT_KELLY_FRACTION,
  maxStakeUnits = BAKER_MCHALE_CONSTANTS.HARD_SINGLE_MATCH_CAP_UNITS,
  bankrollUnits = BAKER_MCHALE_CONSTANTS.DEFAULT_BANKROLL_UNITS,
  smallMsrfMultiplier = 1.0,
}) {
  const d = Number(decimalOdds);
  const b = d - 1;
  const computedMuEv = Number.isFinite(muEv)
    ? Number(muEv)
    : Number.isFinite(pModel) && Number.isFinite(d)
      ? Number(pModel) * d - 1
      : NaN;

  const effectiveCap = Math.min(
    BAKER_MCHALE_CONSTANTS.HARD_SINGLE_MATCH_CAP_UNITS,
    Math.max(
      0,
      Number.isFinite(maxStakeUnits)
        ? maxStakeUnits
        : BAKER_MCHALE_CONSTANTS.HARD_SINGLE_MATCH_CAP_UNITS,
    ),
  );
  const safeMult = Number.isFinite(smallMsrfMultiplier)
    ? Math.max(0, Math.min(1.0, smallMsrfMultiplier))
    : 1.0;

  // MANDATORY FIRST GATE: never allow non-positive EV to square into a stake!
  if (
    !Number.isFinite(d) ||
    d <= 1.0 ||
    !Number.isFinite(computedMuEv) ||
    computedMuEv <= 0
  ) {
    return {
      law: 'BAKER_MCHALE_2013_UNCERTAINTY_SHRUNK_KELLY',
      gatedNonPositiveEv: true,
      decimalOdds: Number.isFinite(d) ? roundN(d, 4) : null,
      muEv: Number.isFinite(computedMuEv) ? roundN(computedMuEv, 6) : null,
      sigmaP2: null,
      shrinkageFactor: 0,
      fullKellyFraction: 0,
      fractionalKellyFraction: 0,
      shrunkKellyFraction: 0,
      smallMsrfMultiplier: safeMult,
      effectiveCapUnits: effectiveCap,
      stakeUnits: 0,
      capped: false,
    };
  }

  const nEff = Math.max(
    1,
    (Number.isFinite(nHold) ? Math.max(0, nHold) : 0) +
      (Number.isFinite(nLiveScriptorium) ? Math.max(0, nLiveScriptorium) : 0),
  );
  const safeSigma = Number.isFinite(sigmaEst) && sigmaEst >= 0 ? sigmaEst : 0.1;
  const sigmaP2 = (safeSigma * safeSigma) / nEff;

  const muSq = computedMuEv * computedMuEv;
  const denom = muSq + d * d * sigmaP2;
  const shrinkageFactor = denom > 0 ? muSq / denom : 0;

  const fullKellyFraction = Math.max(0, computedMuEv / b);
  const safeKellyFrac = Number.isFinite(kellyFraction)
    ? Math.max(0, Math.min(1, kellyFraction))
    : BAKER_MCHALE_CONSTANTS.DEFAULT_KELLY_FRACTION;
  const fractionalKellyFraction = safeKellyFrac * fullKellyFraction;
  const shrunkKellyFraction =
    fractionalKellyFraction * shrinkageFactor * safeMult;
  const rawUnits = shrunkKellyFraction * bankrollUnits;
  const stakeUnits = Math.min(effectiveCap, rawUnits);
  const capped = rawUnits > effectiveCap + 1e-9;

  return {
    law: 'BAKER_MCHALE_2013_UNCERTAINTY_SHRUNK_KELLY',
    gatedNonPositiveEv: false,
    decimalOdds: roundN(d, 4),
    muEv: roundN(computedMuEv, 6),
    nEffective: nEff,
    sigmaEst: roundN(safeSigma, 6),
    sigmaP2: roundN(sigmaP2, 8),
    shrinkageFactor: roundN(shrinkageFactor, 6),
    fullKellyFraction: roundN(fullKellyFraction, 6),
    fractionalKellyFraction: roundN(fractionalKellyFraction, 6),
    shrunkKellyFraction: roundN(shrunkKellyFraction, 6),
    smallMsrfMultiplier: safeMult,
    effectiveCapUnits: effectiveCap,
    rawUnits: roundN(rawUnits, 4),
    stakeUnits: roundN(stakeUnits, 3),
    capped,
  };
}

/* ============================================================================
 * 3. VOVK-SHAFER SPLIT CONFORMAL INTERVALS WITH NON-NEGATIVE TOTALS CLIP
 * ============================================================================ */

/**
 * Exact finite-sample Vovk-Shafer Split Conformal quantile:
 *   `rank = ceil((n + 1) * (1 - α))` (clamped to `[1, n]`)
 *   `q_(1-α) = sorted[rank - 1]`
 *
 * @param {number[]} absResiduals
 * @param {number} alpha  e.g. `0.20` for 80% interval, `0.10` for 90% interval
 * @returns {{ n: number, alpha: number, coverage: number, rank: number, quantile: number }}
 */
export function computeSplitConformalQuantile(absResiduals, alpha = 0.2) {
  const clean = (absResiduals || [])
    .map((v) => Math.abs(Number(v)))
    .filter((v) => Number.isFinite(v))
    .sort((a, b) => a - b);
  const n = clean.length;
  const safeAlpha = Math.max(0.001, Math.min(0.999, Number(alpha) || 0.2));
  if (n === 0) {
    return {
      n: 0,
      alpha: safeAlpha,
      coverage: roundN(1 - safeAlpha, 4),
      rank: 0,
      quantile: 0,
    };
  }
  const rank = Math.min(n, Math.max(1, Math.ceil((n + 1) * (1 - safeAlpha))));
  return {
    n,
    alpha: safeAlpha,
    coverage: roundN(1 - safeAlpha, 4),
    rank,
    quantile: roundN(clean[rank - 1], 3),
  };
}

/**
 * Build finite-sample 80% and 90% Split Conformal prediction intervals around
 * `pointEstimate`, clamping Game Total lower bounds strictly at `0`.
 *
 * @param {{
 *   pointEstimate: number,
 *   q80: number,
 *   q90: number,
 *   isGameTotal?: boolean,
 *   calibrationN?: number | null,
 * }} params
 */
export function buildSplitConformalIntervals({
  pointEstimate,
  q80,
  q90,
  isGameTotal = false,
  calibrationN = null,
}) {
  const yHat = Number.isFinite(pointEstimate) ? Number(pointEstimate) : 0;
  const r80 = Math.max(0, Number.isFinite(q80) ? Number(q80) : 0);
  const r90 = Math.max(r80, Number.isFinite(q90) ? Number(q90) : r80);

  const rawLow80 = yHat - r80;
  const rawLow90 = yHat - r90;
  const low80 = isGameTotal ? Math.max(0, rawLow80) : rawLow80;
  const low90 = isGameTotal ? Math.max(0, rawLow90) : rawLow90;

  return {
    law: 'VOVK_SHAFER_SPLIT_CONFORMAL',
    isGameTotal: Boolean(isGameTotal),
    calibrationN: Number.isFinite(calibrationN) ? calibrationN : null,
    pointEstimate: roundN(yHat, 2),
    q80: roundN(r80, 2),
    q90: roundN(r90, 2),
    band80: [roundN(low80, 2), roundN(yHat + r80, 2)],
    band90: [roundN(low90, 2), roundN(yHat + r90, 2)],
    clippedLowerAtZero: Boolean(isGameTotal && (rawLow80 < 0 || rawLow90 < 0)),
  };
}
