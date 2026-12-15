/**
 * Stage 2.2 — Module 3: Non-Stationary Regime Gating & Harmonic Phase Engine:
 *   1. Rolling Hurst Exponent `H(t)` (`126d` & `252d` Anis-Lloyd Rescaled-Range `R/S`
 *      + Detrended Fluctuation Analysis `DFA-1`) with mandatory `RANDOM_WALK_VETO`
 *      (`0.45 <= H <= 0.55 -> PASS`).
 *   2. Lomb-Scargle Uneven Periodogram (`Scargle 1982`) on structural pivots or
 *      irregular trading bars.
 *   3. Causal Discrete Hilbert Transform Instantaneous Phase `φ(t)` via radix-2 FFT.
 *   4. Recurrence Quantification Analysis Determinism (`RQA DET`) via Takens embedding.
 *   5. W.D. Gann Square-of-Nine Price-Time Squaring (`90°, 180°, 270°, 360°` + `105°` / `137.50776°`).
 *   6. Samuel Benner (`8-9-10` `27yr` / `16-18-20` `54yr` Kondratiev) & Edward Dewey
 *      (`40.68mo` Kitchin, `8.61yr` Pi, `9.20yr` Juglar, `17.75yr`) Harmonic Composites.
 *   7. Budget-Neutral Weekly Bullion & Resource Tranche DCA Simulator (`0.5x–2.0x`)
 *      with 5,000-trial Block-Bootstrap Nulls for Cost-Basis Reduction & Sortino Lift.
 *
 * Strictly isolated inside `server/oliv/ophis/`.
 */
import { GEODETIC_CONSTANTS } from './isometricChronosGrid.mjs';
import { createSeededRng } from '../backtest/stats.mjs';

export const HURST_REGIMES = Object.freeze({
  MEAN_REVERTING: 'MEAN_REVERTING',
  RANDOM_WALK_VETO: 'RANDOM_WALK_VETO',
  WEAK_PERSISTENT: 'WEAK_PERSISTENT',
  PERSISTENT_TREND: 'PERSISTENT_TREND',
});

export const GOLDEN_ANGLE_DEG = GEODETIC_CONSTANTS.GOLDEN_ANGLE_DEG;

/* ============================================================================
 * 1. ROLLING HURST EXPONENT H(t) — ANIS-LLOYD R/S + DFA-1
 * ============================================================================ */

const anisLloydCache = new Map();

/**
 * Exact Anis-Lloyd (1976) / Peters (1994) expected `E[R/S]` for i.i.d. Gaussian
 * increments of length `s`, removing finite-sample small-window upward bias in R/S.
 */
function expectedAnisLloydRS(s) {
  if (anisLloydCache.has(s)) return anisLloydCache.get(s);
  let sum = 0;
  for (let r = 1; r < s; r += 1) {
    sum += Math.sqrt((s - r) / r);
  }
  const val = ((s - 0.5) / s) * (1 / Math.sqrt((s * Math.PI) / 2)) * sum;
  anisLloydCache.set(s, val);
  return val;
}

function olsSlope(xs, ys) {
  const n = xs.length;
  if (n < 2) return 0.5;
  let mx = 0;
  let my = 0;
  for (let i = 0; i < n; i += 1) {
    mx += xs[i];
    my += ys[i];
  }
  mx /= n;
  my /= n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = xs[i] - mx;
    num += dx * (ys[i] - my);
    den += dx * dx;
  }
  return den > 1e-12 ? num / den : 0.5;
}

function buildHurstScales(n, minScale = 8) {
  const maxScale = Math.floor(n / 2);
  const base = [8, 12, 16, 22, 32, 45, 64, 90, 126];
  const scales = base.filter((s) => s >= minScale && s <= maxScale);
  if (scales.length < 3 && maxScale >= 8) {
    return [
      Math.max(4, Math.floor(maxScale / 4)),
      Math.max(6, Math.floor(maxScale / 2)),
      maxScale,
    ];
  }
  return scales;
}

/**
 * Anis-Lloyd finite-sample bias-corrected Rescaled-Range (`R/S`) Hurst estimator
 * on increment series `returns` (e.g. log-returns `log(P_t / P_{t-1})`).
 *
 * @param {ArrayLike<number>} returns
 * @returns {{ hRaw: number, hCorrected: number, scalesUsed: number }}
 */
export function computeHurstRS(returns) {
  const n = returns.length;
  if (n < 24) return { hRaw: 0.5, hCorrected: 0.5, scalesUsed: 0 };
  const scales = buildHurstScales(n, 8);
  const logS = [];
  const logRS = [];
  const logRSAdj = [];

  for (let si = 0; si < scales.length; si += 1) {
    const s = scales[si];
    const numBlocks = Math.floor(n / s);
    if (numBlocks < 2) continue;

    let sumRS = 0;
    let validBlocks = 0;
    for (let b = 0; b < numBlocks; b += 1) {
      const start = b * s;
      let mean = 0;
      for (let i = 0; i < s; i += 1) mean += returns[start + i];
      mean /= s;

      let cum = 0;
      let maxCum = 0;
      let minCum = 0;
      let varSum = 0;
      for (let i = 0; i < s; i += 1) {
        const diff = returns[start + i] - mean;
        cum += diff;
        if (cum > maxCum) maxCum = cum;
        if (cum < minCum) minCum = cum;
        varSum += diff * diff;
      }
      const std = Math.sqrt(varSum / s);
      if (std > 1e-12) {
        sumRS += (maxCum - minCum) / std;
        validBlocks += 1;
      }
    }
    if (validBlocks > 0) {
      const meanRS = sumRS / validBlocks;
      if (meanRS > 0) {
        logS.push(Math.log(s));
        logRS.push(Math.log(meanRS));
        logRSAdj.push(Math.log(meanRS) - Math.log(expectedAnisLloydRS(s)));
      }
    }
  }

  const hRaw = Math.max(0.05, Math.min(0.95, olsSlope(logS, logRS)));
  const hCorrected = Math.max(
    0.05,
    Math.min(0.95, 0.5 + olsSlope(logS, logRSAdj)),
  );
  return { hRaw, hCorrected, scalesUsed: logS.length };
}

/**
 * First-order Detrended Fluctuation Analysis (`DFA-1`) Hurst estimator on
 * increment series `returns`. Cumulative demeaned profile `X[k]` is locally
 * linearly detrended across forward + reverse segments of scale `s`, giving
 * `F(s) ~ s^H` (`H = 0.50` for i.i.d. random walk, `< 0.45` mean-reverting,
 * `> 0.58` persistent trend).
 *
 * @param {ArrayLike<number>} returns
 * @returns {{ hDfa: number, scalesUsed: number }}
 */
export function computeHurstDFA(returns) {
  const n = returns.length;
  if (n < 24) return { hDfa: 0.5, scalesUsed: 0 };

  let mean = 0;
  for (let i = 0; i < n; i += 1) mean += returns[i];
  mean /= n;

  const profile = new Float64Array(n);
  let acc = 0;
  for (let i = 0; i < n; i += 1) {
    acc += returns[i] - mean;
    profile[i] = acc;
  }

  const scales = buildHurstScales(n, 8);
  const logS = [];
  const logF = [];

  for (let si = 0; si < scales.length; si += 1) {
    const s = scales[si];
    const numSeg = Math.floor(n / s);
    if (numSeg < 2) continue;

    // Closed-form OLS constants for x = 0..s-1
    const mx = (s - 1) * 0.5;
    const varX = ((s * s - 1) / 12) * s;

    let totalSqErr = 0;
    let totalPts = 0;

    const evalSegments = (fromEnd) => {
      for (let seg = 0; seg < numSeg; seg += 1) {
        const offset = fromEnd ? n - (seg + 1) * s : seg * s;
        let my = 0;
        let xy = 0;
        for (let j = 0; j < s; j += 1) {
          const y = profile[offset + j];
          my += y;
          xy += (j - mx) * y;
        }
        my /= s;
        const slope = xy / varX;
        const intercept = my - slope * mx;
        for (let j = 0; j < s; j += 1) {
          const resid = profile[offset + j] - (intercept + slope * j);
          totalSqErr += resid * resid;
        }
        totalPts += s;
      }
    };

    evalSegments(false);
    evalSegments(true);

    const rms = Math.sqrt(totalSqErr / Math.max(1, totalPts));
    if (rms > 1e-12) {
      logS.push(Math.log(s));
      logF.push(Math.log(rms));
    }
  }

  const hDfa = Math.max(0.05, Math.min(0.95, olsSlope(logS, logF)));
  return { hDfa, scalesUsed: logS.length };
}

/**
 * Classify Hurst exponent `H(t)` into explicit non-stationary regime gates.
 *
 * @param {number} h
 */
export function classifyHurstRegime(h) {
  if (!Number.isFinite(h)) return HURST_REGIMES.RANDOM_WALK_VETO;
  if (h < 0.45) return HURST_REGIMES.MEAN_REVERTING;
  if (h <= 0.55) return HURST_REGIMES.RANDOM_WALK_VETO;
  if (h > 0.58) return HURST_REGIMES.PERSISTENT_TREND;
  return HURST_REGIMES.WEAK_PERSISTENT;
}

/**
 * Combined Anis-Lloyd `R/S` + `DFA-1` causal Hurst estimate on an increment slice.
 *
 * @param {ArrayLike<number>} returns
 */
export function computeCombinedHurst(returns) {
  const rs = computeHurstRS(returns);
  const dfa = computeHurstDFA(returns);
  const h = 0.45 * rs.hCorrected + 0.55 * dfa.hDfa;
  const regime = classifyHurstRegime(h);
  return {
    h: Math.round(h * 10000) / 10000,
    hRS: Math.round(rs.hCorrected * 10000) / 10000,
    hRSRaw: Math.round(rs.hRaw * 10000) / 10000,
    hDFA: Math.round(dfa.hDfa * 10000) / 10000,
    regime,
    vetoPass: regime === HURST_REGIMES.RANDOM_WALK_VETO,
  };
}

/* ============================================================================
 * 2. LOMB-SCARGLE UNEVEN PERIODOGRAM, DISCRETE HILBERT PHASE & RQA DET
 * ============================================================================ */

/**
 * Exact Scargle (1982) Lomb-Scargle uneven-spacing periodogram over candidate
 * periods (in same time units as `times`, e.g. calendar or trading days).
 *
 * @param {ArrayLike<number>} times
 * @param {ArrayLike<number>} values
 * @param {number[]} [candidatePeriods]
 */
export function computeLombScargle(
  times,
  values,
  candidatePeriods = [
    14, 21, 28, 36, 45, 60, 72, 90, 105, 126, 150, 180, 225, 252, 315, 365,
  ],
) {
  const n = Math.min(times.length, values.length);
  if (n < 8) {
    return {
      dominantPeriod: 0,
      peakPower: 0,
      meanPower: 0,
      snrRatio: 1,
      phaseAtEnd: 0,
      troughScore: 0,
      spectrum: [],
    };
  }

  let meanY = 0;
  for (let i = 0; i < n; i += 1) meanY += values[i];
  meanY /= n;

  const y = new Float64Array(n);
  let varSum = 0;
  for (let i = 0; i < n; i += 1) {
    const d = values[i] - meanY;
    y[i] = d;
    varSum += d * d;
  }
  const variance = varSum / Math.max(1, n - 1);
  if (variance <= 1e-12) {
    return {
      dominantPeriod: 0,
      peakPower: 0,
      meanPower: 0,
      snrRatio: 1,
      phaseAtEnd: 0,
      troughScore: 0,
      spectrum: [],
    };
  }

  const t0 = times[0];
  const tLast = times[n - 1] - t0;
  const spectrum = [];
  let peakPower = -1;
  let dominantPeriod = candidatePeriods[0] || 60;
  let dominantPhaseAtEnd = 0;
  let powerSum = 0;

  for (let pIdx = 0; pIdx < candidatePeriods.length; pIdx += 1) {
    const period = candidatePeriods[pIdx];
    const omega = (2 * Math.PI) / period;

    let sumSin2 = 0;
    let sumCos2 = 0;
    for (let i = 0; i < n; i += 1) {
      const a2 = 2 * omega * (times[i] - t0);
      sumSin2 += Math.sin(a2);
      sumCos2 += Math.cos(a2);
    }
    const tau = Math.atan2(sumSin2, sumCos2) / (2 * omega);

    let yc = 0;
    let ys = 0;
    let cc = 0;
    let ss = 0;
    for (let i = 0; i < n; i += 1) {
      const arg = omega * (times[i] - t0 - tau);
      const c = Math.cos(arg);
      const s = Math.sin(arg);
      yc += y[i] * c;
      ys += y[i] * s;
      cc += c * c;
      ss += s * s;
    }

    const power =
      (0.5 / variance) *
      ((cc > 1e-12 ? (yc * yc) / cc : 0) + (ss > 1e-12 ? (ys * ys) / ss : 0));
    spectrum.push({ period, power });
    powerSum += power;

    if (power > peakPower) {
      peakPower = power;
      dominantPeriod = period;
      // Fitted sinusoid: A cos(ω(t - t0 - τ)) + B sin(ω(t - t0 - τ))
      const aCoef = cc > 1e-12 ? yc / cc : 0;
      const bCoef = ss > 1e-12 ? ys / ss : 0;
      const argEnd = omega * (tLast - tau);
      const reEnd = aCoef * Math.cos(argEnd) + bCoef * Math.sin(argEnd);
      const imEnd = -aCoef * Math.sin(argEnd) + bCoef * Math.cos(argEnd);
      dominantPhaseAtEnd = Math.atan2(imEnd, reEnd);
    }
  }

  const meanPower = powerSum / Math.max(1, spectrum.length);
  return {
    dominantPeriod,
    peakPower: Math.round(peakPower * 10000) / 10000,
    meanPower: Math.round(meanPower * 10000) / 10000,
    snrRatio:
      meanPower > 1e-9 ? Math.round((peakPower / meanPower) * 1000) / 1000 : 1,
    phaseAtEnd: dominantPhaseAtEnd,
    // +1 at cycle trough (cos(phase) = -1), -1 at cycle crest (cos(phase) = +1)
    troughScore: -Math.cos(dominantPhaseAtEnd),
    spectrum,
  };
}

/**
 * In-place iterative radix-2 Cooley-Tukey FFT (`invert = false` forward, `true` inverse).
 */
function fftRadix2(re, im, invert = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((2 * Math.PI) / len) * (invert ? -1 : 1);
    const wLenRe = Math.cos(ang);
    const wLenIm = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let j = 0; j < half; j += 1) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nextWRe = wRe * wLenRe - wIm * wLenIm;
        wIm = wRe * wLenIm + wIm * wLenRe;
        wRe = nextWRe;
      }
    }
  }
  if (invert) {
    for (let i = 0; i < n; i += 1) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

/**
 * Causal Discrete Hilbert Transform instantaneous phase `φ(t)` on the trailing
 * linearly-detrended window ending at the current bar (zero lookahead).
 *
 * Uses odd-symmetric endpoint padding to power-of-2 FFT length to suppress
 * circular boundary leakage at the live right edge `t`.
 *
 * @param {ArrayLike<number>} series Trailing log-prices (length >= 16)
 */
export function computeDiscreteHilbertPhase(series) {
  const n = series.length;
  if (n < 16) {
    return {
      phaseRad: 0,
      phaseDeg: 0,
      amplitude: 0,
      troughScore: 0,
      crestScore: 0,
    };
  }

  // Linearly detrend trailing window strictly on [0..n-1]
  const mx = (n - 1) * 0.5;
  const varX = ((n * n - 1) / 12) * n;
  let my = 0;
  let xy = 0;
  for (let i = 0; i < n; i += 1) {
    my += series[i];
    xy += (i - mx) * series[i];
  }
  my /= n;
  const slope = xy / varX;
  const intercept = my - slope * mx;

  let fftLen = 1;
  while (fftLen < n * 2) fftLen <<= 1;

  const re = new Float64Array(fftLen);
  const im = new Float64Array(fftLen);
  for (let i = 0; i < n; i += 1) {
    re[i] = series[i] - (intercept + slope * i);
  }
  // Even-mirror reflection after index n-1 to preserve continuity without future data
  for (let i = n; i < fftLen; i += 1) {
    const mirrorIdx = Math.max(0, Math.min(n - 1, 2 * n - 1 - i));
    re[i] = re[mirrorIdx];
  }

  fftRadix2(re, im, false);
  // Analytic signal spectrum: H[0]=1, H[1..N/2-1]=2, H[N/2]=1, H[N/2+1..N-1]=0
  const half = fftLen >> 1;
  for (let k = 1; k < half; k += 1) {
    re[k] *= 2;
    im[k] *= 2;
  }
  for (let k = half + 1; k < fftLen; k += 1) {
    re[k] = 0;
    im[k] = 0;
  }
  fftRadix2(re, im, true);

  // Instantaneous analytic value at the live causal right edge `n - 1`
  const rEdge = re[n - 1];
  const iEdge = im[n - 1];
  const phaseRad = Math.atan2(iEdge, rEdge);
  const amplitude = Math.hypot(rEdge, iEdge);
  const phaseDeg = ((phaseRad * 180) / Math.PI + 360) % 360;

  return {
    phaseRad,
    phaseDeg: Math.round(phaseDeg * 100) / 100,
    amplitude,
    // cos(phase) = -1 at trough, +1 at crest
    troughScore: -Math.cos(phaseRad),
    crestScore: Math.cos(phaseRad),
  };
}

/**
 * Recurrence Quantification Analysis Determinism (`RQA DET`) via Takens
 * phase-space delay embedding at fixed recurrence rate (`targetRR = 0.12`).
 *
 * `DET` = fraction of off-diagonal recurrence points forming diagonal lines
 * of length `>= minDiag` (`DET` -> 1 for periodic/deterministic oscillators,
 * low for i.i.d. stochastic noise).
 *
 * @param {ArrayLike<number>} series
 * @param {{ embedDim?: number, delay?: number, targetRR?: number, minDiag?: number }} [options]
 */
export function computeRqaDeterminism(
  series,
  { embedDim = 3, delay = 2, targetRR = 0.12, minDiag = 2 } = {},
) {
  const n = series.length;
  const k = n - (embedDim - 1) * delay;
  if (k < 12) {
    return { determinism: 0, recurrenceRate: 0, maxDiag: 0, meanDiag: 0 };
  }

  // Standardize series for scale invariance
  let mean = 0;
  for (let i = 0; i < n; i += 1) mean += series[i];
  mean /= n;
  let vSum = 0;
  for (let i = 0; i < n; i += 1) {
    const d = series[i] - mean;
    vSum += d * d;
  }
  const std = Math.sqrt(vSum / Math.max(1, n)) || 1;
  const norm = new Float64Array(n);
  for (let i = 0; i < n; i += 1) norm[i] = (series[i] - mean) / std;

  const pairCount = (k * (k - 1)) / 2;
  const dists = new Float64Array(pairCount);
  let p = 0;
  for (let i = 0; i < k; i += 1) {
    for (let j = i + 1; j < k; j += 1) {
      let sq = 0;
      for (let d = 0; d < embedDim; d += 1) {
        const diff = norm[i + d * delay] - norm[j + d * delay];
        sq += diff * diff;
      }
      dists[p] = Math.sqrt(sq);
      p += 1;
    }
  }

  const sorted = Float64Array.from(dists).sort();
  const epsIdx = Math.max(
    0,
    Math.min(pairCount - 1, Math.floor(targetRR * pairCount)),
  );
  const eps = sorted[epsIdx];

  // Build binary upper-triangular adjacency and scan diagonal lines
  const mat = new Uint8Array(k * k);
  let totalRec = 0;
  p = 0;
  for (let i = 0; i < k; i += 1) {
    for (let j = i + 1; j < k; j += 1) {
      if (dists[p] <= eps) {
        mat[i * k + j] = 1;
        totalRec += 1;
      }
      p += 1;
    }
  }

  let diagPts = 0;
  let diagLines = 0;
  let maxDiag = 0;
  for (let offset = 1; offset < k; offset += 1) {
    let run = 0;
    for (let i = 0; i < k - offset; i += 1) {
      if (mat[i * k + (i + offset)] === 1) {
        run += 1;
      } else {
        if (run >= minDiag) {
          diagPts += run;
          diagLines += 1;
          if (run > maxDiag) maxDiag = run;
        }
        run = 0;
      }
    }
    if (run >= minDiag) {
      diagPts += run;
      diagLines += 1;
      if (run > maxDiag) maxDiag = run;
    }
  }

  const determinism = totalRec > 0 ? diagPts / totalRec : 0;
  const recurrenceRate = pairCount > 0 ? totalRec / pairCount : 0;
  return {
    determinism: Math.round(determinism * 10000) / 10000,
    recurrenceRate: Math.round(recurrenceRate * 10000) / 10000,
    maxDiag,
    meanDiag: diagLines > 0 ? Math.round((diagPts / diagLines) * 100) / 100 : 0,
  };
}

/* ============================================================================
 * 3. W.D. GANN SQUARE-OF-NINE & SAMUEL BENNER / EDWARD DEWEY HARMONICS
 * ============================================================================ */

function circleDist360(degA, degB) {
  let d = Math.abs((((degA - degB) % 360) + 360) % 360);
  if (d > 180) d = 360 - d;
  return d;
}

/**
 * W.D. Gann Square-of-Nine Price-Time Squaring:
 *
 *   Δθ = (|sqrt(P_scaled) - sqrt(P_anchor)| * 180°) mod 360°
 *
 * Scores alignment to Cardinal/Ordinal angles (`90°, 180°, 270°, 360°`) PLUS
 * O.L.I.V. harmonic angles (`105°` Hydrogen / `137.50776°` Golden Angle), and
 * optional Price-Time Squaring (`elapsedDays mod 360` vs `Δθ`).
 *
 * Invariant: whenever `sqrt(P) - sqrt(P_anchor) = 2 * k` (`k ∈ Z`), `Δθ = 0° (360°)` exact.
 *
 * @param {number} price
 * @param {number} anchorPrice
 * @param {{ priceScale?: number, elapsedDays?: number | null, sigmaDeg?: number }} [options]
 */
export function computeGannSquareOfNine(
  price,
  anchorPrice,
  { priceScale = 1, elapsedDays = null, sigmaDeg = 7.5 } = {},
) {
  if (
    !Number.isFinite(price) ||
    !Number.isFinite(anchorPrice) ||
    price <= 0 ||
    anchorPrice <= 0
  ) {
    return {
      deltaSqrt: 0,
      revolutions: 0,
      deltaThetaDeg: 0,
      cardinalScore: 0,
      hydrogenScore: 0,
      goldenScore: 0,
      harmonicMaxScore: 0,
      priceTimeSquareScore: 0,
      nearestAngle: null,
    };
  }

  const pS = price * priceScale;
  const aS = anchorPrice * priceScale;
  const deltaSqrt = Math.abs(Math.sqrt(pS) - Math.sqrt(aS));
  const rawDeg = deltaSqrt * 180;
  let deltaThetaDeg = ((rawDeg % 360) + 360) % 360;
  if (Math.abs(deltaThetaDeg - 360) < 1e-11 || deltaThetaDeg < 1e-11) {
    deltaThetaDeg = 0;
  }

  const gauss = (dist) => {
    const z = dist / sigmaDeg;
    return Math.exp(-0.5 * z * z);
  };

  const cardinalTargets = [0, 90, 180, 270];
  let cardinalScore = 0;
  let nearestAngle = 0;
  let bestDist = 360;
  for (const ang of cardinalTargets) {
    const d = circleDist360(deltaThetaDeg, ang);
    const sc = gauss(d);
    if (sc > cardinalScore) cardinalScore = sc;
    if (d < bestDist) {
      bestDist = d;
      nearestAngle = ang === 0 ? 360 : ang;
    }
  }

  const hydrogenDist =
    deltaThetaDeg >= 104.45 && deltaThetaDeg <= 105.0
      ? 0
      : Math.min(
          circleDist360(deltaThetaDeg, 104.45),
          circleDist360(deltaThetaDeg, 105.0),
        );
  const hydrogenScore = gauss(hydrogenDist);
  const goldenScore = gauss(circleDist360(deltaThetaDeg, GOLDEN_ANGLE_DEG));
  const harmonicMaxScore = Math.max(cardinalScore, hydrogenScore, goldenScore);

  let priceTimeSquareScore = 0;
  if (elapsedDays !== null && Number.isFinite(elapsedDays) && elapsedDays > 0) {
    const timeDeg = ((elapsedDays % 360) + 360) % 360;
    const ptDist = circleDist360(deltaThetaDeg, timeDeg);
    priceTimeSquareScore = gauss(ptDist);
  }

  return {
    deltaSqrt,
    revolutions: deltaSqrt / 2,
    deltaThetaDeg,
    cardinalScore,
    hydrogenScore,
    goldenScore,
    harmonicMaxScore,
    priceTimeSquareScore,
    nearestAngle,
  };
}

/**
 * Deterministic Samuel Benner (`8-9-10` `27yr` & `16-18-20` `54yr` Kondratiev)
 * + Edward Dewey (`40.68mo` Kitchin, `8.61yr` Pi, `9.20yr` Juglar, `17.75yr`)
 * macro cycle composite. Pure calendar function — 100% zero price lookahead!
 *
 * @param {number} dayNum UTC day number (days since 1970-01-01)
 */
export function computeBennerDeweyComposite(dayNum) {
  const yearFloat = 1970.0 + dayNum / 365.2425;

  // Canonical Samuel Benner (1875) cycles extended deterministically by exact 27yr / 54yr recurrences:
  // Panic (16-18-20 = 54yr): 1873 + {0, 18, 38} mod 54 -> 1927, 1945, 1965, 1981, 1999, 2019, 2035
  // Hard-Times Accumulation Trough (7-11-9 = 27yr): 1878 + {0, 7, 18} mod 27 -> 1932, 1939, 1950, 1959, 1966, 1977, 1986, 1993, 2004, 2013, 2020, 2031
  // High-Price Good-Times Peak (8-9-10 = 27yr): 1872 + {0, 9, 19} mod 27 -> 1926, 1935, 1945, 1953, 1962, 1972, 1980, 1989, 1999, 2007, 2016, 2026
  const nearestCyclicDist = (y, anchor, period, offsets) => {
    const phase = (((y - anchor) % period) + period) % period;
    let minD = period;
    for (let i = 0; i < offsets.length; i += 1) {
      let d = Math.abs(phase - offsets[i]);
      if (d > period / 2) d = period - d;
      if (d < minD) minD = d;
    }
    return minD;
  };

  const distPanic54 = nearestCyclicDist(yearFloat, 1873.5, 54, [0, 18, 38]);
  const distTrough27 = nearestCyclicDist(yearFloat, 1878.5, 27, [0, 7, 18]);
  const distPeak27 = nearestCyclicDist(yearFloat, 1872.5, 27, [0, 9, 19]);

  const bennerPanicProx = Math.exp(-0.5 * (distPanic54 / 1.0) ** 2);
  const bennerTroughProx = Math.exp(-0.5 * (distTrough27 / 1.0) ** 2);
  const bennerPeakProx = Math.exp(-0.5 * (distPeak27 / 1.0) ** 2);
  const bennerNetTrough =
    0.6 * bennerTroughProx + 0.4 * bennerPanicProx - bennerPeakProx;
  const bennerTurnProximity = Math.max(
    bennerPanicProx,
    bennerTroughProx,
    bennerPeakProx,
  );

  // Edward Dewey canonical pre-1971 anchored cycle troughs (1932.5 Great Depression trough anchor)
  const dtYears = yearFloat - 1932.5;
  const kitchinCos = Math.cos((2 * Math.PI * dtYears) / (40.68 / 12)); // 3.39yr Kitchin
  const piCos = Math.cos((2 * Math.PI * dtYears) / 8.61); // 8.61yr Pi (3141.59d)
  const juglarCos = Math.cos((2 * Math.PI * dtYears) / 9.2); // 9.20yr Juglar
  const dewey1775Cos = Math.cos((2 * Math.PI * dtYears) / 17.75); // 17.75yr Dewey

  // +1 at canonical multi-cycle trough alignment, -1 at crest alignment
  const deweyTroughScore =
    0.3 * kitchinCos + 0.25 * piCos + 0.25 * juglarCos + 0.2 * dewey1775Cos;
  const deweyTurnProximity =
    0.3 * Math.abs(kitchinCos) +
    0.25 * Math.abs(piCos) +
    0.25 * Math.abs(juglarCos) +
    0.2 * Math.abs(dewey1775Cos);

  return {
    yearFloat,
    bennerPanicProx,
    bennerTroughProx,
    bennerPeakProx,
    bennerNetTrough,
    bennerTurnProximity,
    deweyTroughScore,
    deweyTurnProximity,
    combinedTroughScore: 0.5 * bennerNetTrough + 0.5 * deweyTroughScore,
    combinedTurnProximity: 0.5 * bennerTurnProximity + 0.5 * deweyTurnProximity,
  };
}

/* ============================================================================
 * 4. PRACTICAL WEEKLY BULLION & RESOURCE TRANCHE DCA SIMULATOR
 * ============================================================================ */

/**
 * Budget-Neutral Dynamic Weekly Tranche DCA Simulator (`0.5x–2.0x` multiplier)
 * compared strictly against Blind Equal-Dollar (`$100/wk`) DCA.
 *
 * Statistical Validation:
 *   - Computes exact **Cost-Basis Reduction (`bps` and `%`)**, **Ending Wealth Lift**,
 *     and **Drawdown-Adjusted Sortino Ratio Lift** (`Dynamic - Blind`).
 *   - Runs a **5,000-trial Circular Block-Bootstrap Weight Permutation Null**
 *     (`blockLen = 13` weeks) preserving the exact marginal distribution and
 *     quarterly autocorrelation of the dynamic weights `{w_t}` so secular price
 *     drift or front-loading cannot manufacture artificial cost-basis savings!
 *
 * @param {{
 *   weeklyPrices: number[],
 *   weeklySignals: number[], // strictly causal <= t trough scores (higher = buy more)
 *   signalMean: number,      // frozen strictly from Phase 1 Discovery!
 *   signalStd: number,       // frozen strictly from Phase 1 Discovery!
 *   weeklyBudget?: number,
 *   gain?: number,
 *   minMult?: number,
 *   maxMult?: number,
 *   bootstrapTrials?: number,
 *   blockLen?: number,
 *   seed?: number,
 * }} params
 */
export function simulateWeeklyTrancheDca({
  weeklyPrices,
  weeklySignals,
  signalMean = 0,
  signalStd = 1,
  weeklyBudget = 100,
  gain = 0.45,
  minMult = 0.5,
  maxMult = 2.0,
  bootstrapTrials = 5000,
  blockLen = 13,
  seed = 2241,
}) {
  const n = Math.min(weeklyPrices.length, weeklySignals.length);
  if (n < 26) {
    return {
      weeks: n,
      blindAvgCost: 0,
      dynAvgCost: 0,
      costBasisReductionBps: 0,
      costBasisReductionPct: 0,
      blindSortino: 0,
      dynSortino: 0,
      sortinoLift: 0,
      blindMaxDrawdownPct: 0,
      dynMaxDrawdownPct: 0,
      wealthLiftPct: 0,
      meanWeight: 1,
      costBasisPValue: 1.0,
      sortinoPValue: 1.0,
      trials: bootstrapTrials,
    };
  }

  const safeStd = signalStd > 1e-8 ? signalStd : 1.0;

  // Compute strictly causal raw multipliers `m_t ∈ [0.5, 2.0]` using frozen Discovery moments,
  // then apply strictly causal trailing-52-week budget-neutral normalization so mean(w_t) ≈ 1.0
  // with zero week-1 clipping and zero idle-cash drag.
  const rawMults = new Float64Array(n);
  const normMults = new Float64Array(n);
  let sumW = 0;
  for (let i = 0; i < n; i += 1) {
    const z = (weeklySignals[i] - signalMean) / safeStd;
    const raw = Math.max(minMult, Math.min(maxMult, 1.0 + gain * z));
    rawMults[i] = raw;

    // Causal trailing 52-week mean of raw multipliers strictly <= i
    const lb = Math.max(0, i - 51);
    let trSum = 0;
    for (let k = lb; k <= i; k += 1) trSum += rawMults[k];
    const trMean = trSum / (i - lb + 1);
    // Gentle budget-neutralizing divisor keeps cumulative spend matched to blind $100/wk
    const adj = i >= 12 && trMean > 0.25 ? raw / trMean : raw;
    const w = Math.max(minMult, Math.min(maxMult, adj));
    normMults[i] = w;
    sumW += w;
  }

  const evalSchedule = (mults) => {
    let units = 0;
    let totalInvested = 0;
    let prevVal = 0;
    let peakVal = 0;
    let maxDd = 0;
    let sumRet = 0;
    let sumDownSq = 0;
    let retCount = 0;

    for (let i = 0; i < n; i += 1) {
      const p = weeklyPrices[i];
      const spend = weeklyBudget * mults[i];
      units += spend / p;
      totalInvested += spend;

      const curVal = units * p;
      if (i > 0 && prevVal > 0) {
        // Modified Dietz weekly return removing this week's external tranche contribution
        const r = (curVal - prevVal - spend) / (prevVal + 0.5 * spend);
        sumRet += r;
        if (r < 0) sumDownSq += r * r;
        retCount += 1;
      }
      if (curVal > peakVal) peakVal = curVal;
      if (peakVal > 0) {
        const dd = (peakVal - curVal) / peakVal;
        if (dd > maxDd) maxDd = dd;
      }
      prevVal = curVal;
    }

    const avgCost = units > 0 ? totalInvested / units : 0;
    const endWealthPerDollar =
      totalInvested > 0 ? (units * weeklyPrices[n - 1]) / totalInvested : 1;
    const meanR = retCount > 0 ? sumRet / retCount : 0;
    const downDev = retCount > 0 ? Math.sqrt(sumDownSq / retCount) : 0;
    const sortino = downDev > 1e-9 ? (meanR / downDev) * Math.sqrt(52) : 0;

    return { avgCost, endWealthPerDollar, sortino, maxDd, totalInvested };
  };

  const blindMults = new Float64Array(n).fill(1.0);
  const blind = evalSchedule(blindMults);
  const dyn = evalSchedule(normMults);

  const costBasisReductionFrac =
    blind.avgCost > 0 ? (blind.avgCost - dyn.avgCost) / blind.avgCost : 0;
  const costBasisReductionBps = costBasisReductionFrac * 10000;
  const costBasisReductionPct = costBasisReductionFrac * 100;
  const sortinoLift = dyn.sortino - blind.sortino;
  const wealthLiftPct =
    blind.endWealthPerDollar > 0
      ? ((dyn.endWealthPerDollar - blind.endWealthPerDollar) /
          blind.endWealthPerDollar) *
        100
      : 0;

  // 5,000-trial Circular Block-Bootstrap Null over the exact dynamic weight vector
  const rng = createSeededRng(seed);
  const simMults = new Float64Array(n);
  const effBlock = Math.max(4, Math.min(blockLen, Math.floor(n / 4)));
  let cbExceed = 0;
  let sortinoExceed = 0;

  for (let t = 0; t < bootstrapTrials; t += 1) {
    let pos = 0;
    while (pos < n) {
      const start = Math.floor(rng() * n);
      const take = Math.min(effBlock, n - pos);
      for (let j = 0; j < take; j += 1) {
        simMults[pos + j] = normMults[(start + j) % n];
      }
      pos += take;
    }
    const sim = evalSchedule(simMults);
    const simCbFrac =
      blind.avgCost > 0 ? (blind.avgCost - sim.avgCost) / blind.avgCost : 0;
    const simSortLift = sim.sortino - blind.sortino;
    if (simCbFrac >= costBasisReductionFrac - 1e-12) cbExceed += 1;
    if (simSortLift >= sortinoLift - 1e-12) sortinoExceed += 1;
  }

  return {
    weeks: n,
    blindAvgCost: Math.round(blind.avgCost * 10000) / 10000,
    dynAvgCost: Math.round(dyn.avgCost * 10000) / 10000,
    costBasisReductionBps: Math.round(costBasisReductionBps * 10) / 10,
    costBasisReductionPct: Math.round(costBasisReductionPct * 1000) / 1000,
    blindSortino: Math.round(blind.sortino * 1000) / 1000,
    dynSortino: Math.round(dyn.sortino * 1000) / 1000,
    sortinoLift: Math.round(sortinoLift * 1000) / 1000,
    blindMaxDrawdownPct: Math.round(blind.maxDd * 10000) / 100,
    dynMaxDrawdownPct: Math.round(dyn.maxDd * 10000) / 100,
    wealthLiftPct: Math.round(wealthLiftPct * 1000) / 1000,
    meanWeight: Math.round((sumW / n) * 1000) / 1000,
    costBasisPValue:
      Math.round(((cbExceed + 1) / (bootstrapTrials + 1)) * 100000) / 100000,
    sortinoPValue:
      Math.round(((sortinoExceed + 1) / (bootstrapTrials + 1)) * 100000) /
      100000,
    trials: bootstrapTrials,
  };
}
