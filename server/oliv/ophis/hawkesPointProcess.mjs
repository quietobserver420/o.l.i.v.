/**
 * Stage 2.2 — Module 2: Self-Exciting Hawkes / Ogata ETAS Point Processes,
 * Aki-Utsu Maximum-Likelihood Gutenberg-Richter `b(t)` Stress-Lock Detector,
 * and Sports Dual-Hawkes Momentum + Squad-Strain / MLB Pitcher Workload Kernels.
 *
 * Implements:
 *   - Exact `O(1)` recursive multi-scale exponential Hawkes intensity `λ(t)`
 *     (mathematically identical to direct `O(N)` summation to `< 1e-12`).
 *   - Pillar 2A: Aki-Utsu MLE `b(t) = log10(e) / (mean(M) - (M_c - ΔM/2))`,
 *     causal `R = 500 km` Haversine rolling tectonic neighborhoods (`n >= 40`),
 *     `5° × 5°` spatial grid indexing over `~88,000` `M >= 5.0` USGS events,
 *     Ogata spatio-temporal multi-scale ETAS intensity, and epicenter-stratified
 *     `5,000`-trial space-time permutation nulls.
 *   - Pillar 2B: `O(1)` causal recursive `SportsDualHawkesTracker` (`λ_momentum`
 *     with `β ∈ {1/14d, 1/42d}` and `λ_strain` modeling short-rest `< 6d`,
 *     multi-timezone travel, and heavy defensive workloads) plus
 *     `MlbPitcherHawkesTracker` keyed on `probablePitcher.id`.
 *
 * Strictly isolated inside `server/oliv/ophis/`.
 */
import { createSeededRng } from '../backtest/stats.mjs';

const EARTH_RADIUS_KM = 6371.0088;
const DEG_TO_RAD = Math.PI / 180;

/**
 * Exact `O(1)` recursive multi-scale exponential Hawkes point process:
 *
 *   λ(t) = μ + sum_{t_i < t} mark_i * sum_k w_k * exp(-β_k * (t - t_i))
 *
 * Strictly causal: `intensityAt(t)` reflects ONLY events recorded strictly `< t`
 * (or prior to the current `recordEvent(t)` call).
 */
export class RecursiveHawkesProcess {
  /**
   * @param {{
   *   mu?: number,
   *   kernels?: Array<{ weight: number, beta: number }>,
   * }} [options]
   */
  constructor({
    mu = 0,
    kernels = [
      { weight: 0.65, beta: 1 / 14 },
      { weight: 0.35, beta: 1 / 42 },
    ],
  } = {}) {
    this.mu = mu;
    this.kernels = kernels.map((k) => ({
      weight: Number(k.weight),
      beta: Number(k.beta),
    }));
    this.components = new Float64Array(this.kernels.length);
    this.lastTime = null;
    this.eventCount = 0;
  }

  /**
   * Evaluate causal intensity `λ(t)` in `O(K)` (`O(1)` in history length).
   *
   * @param {number} t
   * @returns {number}
   */
  intensityAt(t) {
    if (this.lastTime === null) return this.mu;
    const dt = t - this.lastTime;
    if (dt < 0) {
      throw new Error(
        `Non-causal Hawkes query: t=${t} < lastTime=${this.lastTime}`,
      );
    }
    let total = this.mu;
    for (let k = 0; k < this.kernels.length; k += 1) {
      total += this.components[k] * Math.exp(-this.kernels[k].beta * dt);
    }
    return total;
  }

  /**
   * Return individual decayed kernel components at time `t` without mutating state.
   *
   * @param {number} t
   * @returns {number[]}
   */
  componentsAt(t) {
    if (this.lastTime === null) return new Array(this.kernels.length).fill(0);
    const dt = Math.max(0, t - this.lastTime);
    const out = new Array(this.kernels.length);
    for (let k = 0; k < this.kernels.length; k += 1) {
      out[k] = this.components[k] * Math.exp(-this.kernels[k].beta * dt);
    }
    return out;
  }

  /**
   * Advance state to `t` and apply excitation `mark` in `O(K)` (`O(1)`).
   *
   * @param {number} t
   * @param {number} [mark]
   */
  recordEvent(t, mark = 1.0) {
    if (this.lastTime !== null) {
      const dt = t - this.lastTime;
      if (dt < 0) {
        throw new Error(
          `Non-monotonic Hawkes event: t=${t} < lastTime=${this.lastTime}`,
        );
      }
      if (dt > 0) {
        for (let k = 0; k < this.kernels.length; k += 1) {
          this.components[k] *= Math.exp(-this.kernels[k].beta * dt);
        }
      }
    }
    for (let k = 0; k < this.kernels.length; k += 1) {
      this.components[k] += this.kernels[k].weight * mark;
    }
    this.lastTime = t;
    this.eventCount += 1;
  }

  reset() {
    this.components.fill(0);
    this.lastTime = null;
    this.eventCount = 0;
  }
}

/**
 * Direct `O(N)` summation reference formula for multi-scale exponential Hawkes
 * intensity `λ(t)` (used for unit-test exact equivalence verification).
 *
 * @param {Array<{ t: number, mark?: number }>} events
 * @param {number} t
 * @param {{ mu?: number, kernels?: Array<{ weight: number, beta: number }> }} [options]
 */
export function computeExactHawkesIntensity(
  events,
  t,
  {
    mu = 0,
    kernels = [
      { weight: 0.65, beta: 1 / 14 },
      { weight: 0.35, beta: 1 / 42 },
    ],
  } = {},
) {
  let total = mu;
  for (let i = 0; i < events.length; i += 1) {
    const ev = events[i];
    if (ev.t > t) continue;
    const dt = t - ev.t;
    const mark = ev.mark ?? 1.0;
    for (let k = 0; k < kernels.length; k += 1) {
      total += kernels[k].weight * mark * Math.exp(-kernels[k].beta * dt);
    }
  }
  return total;
}

/* ============================================================================
 * PILLAR 2A — AKI-UTSU GUTENBERG-RICHTER b(t) & SPATIO-TEMPORAL OGATA ETAS
 * ============================================================================ */

/**
 * Spherical Haversine surface distance in kilometers.
 */
export function haversineDistanceKm(lat1, lon1, lat2, lon2) {
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLon = (lon2 - lon1) * DEG_TO_RAD;
  const rLat1 = lat1 * DEG_TO_RAD;
  const rLat2 = lat2 * DEG_TO_RAD;
  const sinDLat = Math.sin(dLat * 0.5);
  const sinDLon = Math.sin(dLon * 0.5);
  const a =
    sinDLat * sinDLat + Math.cos(rLat1) * Math.cos(rLat2) * sinDLon * sinDLon;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * Aki (1965) / Utsu (1965) Maximum-Likelihood Gutenberg-Richter `b`-value estimator:
 *
 *   b = log10(e) / (mean(M) - (M_c - ΔM / 2))
 *   σ_b = b / sqrt(n)
 *
 * @param {ArrayLike<number>} magnitudes
 * @param {{ mc?: number, deltaM?: number }} [options]
 */
export function computeAkiUtsuBValue(
  magnitudes,
  { mc = 5.0, deltaM = 0.1 } = {},
) {
  let count = 0;
  let sumM = 0;
  const cutoff = mc - 1e-9;
  for (let i = 0; i < magnitudes.length; i += 1) {
    const m = magnitudes[i];
    if (Number.isFinite(m) && m >= cutoff) {
      sumM += m;
      count += 1;
    }
  }
  if (count === 0) {
    return { n: 0, meanM: NaN, b: NaN, sigmaB: NaN };
  }
  const meanM = sumM / count;
  const denom = meanM - (mc - deltaM / 2);
  if (denom <= 1e-6) {
    return { n: count, meanM, b: NaN, sigmaB: NaN };
  }
  const b = Math.LOG10E / denom;
  const sigmaB = b / Math.sqrt(count);
  return { n: count, meanM, b, sigmaB };
}

/**
 * Default Ogata multi-scale exponential ETAS temporal kernels approximating
 * Omori-Utsu power-law decay `(t - t_i + c)^{-p}` across `[1d, 7d, 30d, 180d]`.
 */
export const DEFAULT_ETAS_KERNELS = Object.freeze([
  { weight: 0.45, beta: 1 / 1.0 },
  { weight: 0.3, beta: 1 / 7.0 },
  { weight: 0.17, beta: 1 / 30.0 },
  { weight: 0.08, beta: 1 / 180.0 },
]);

/**
 * Spatial Grid Index (`cellDeg = 5°`) over chronologically sorted `M >= 5.0`
 * seismic events, enabling millisecond causal `R = 500 km` neighborhood queries
 * across `~88,000` earthquakes (`1973–2026`).
 */
export class SeismicSpatialGridIndex {
  /**
   * @param {Array<{ timeDays: number, lat: number, lon: number, mag: number }>} eventsSortedByTime
   * @param {{ cellDeg?: number }} [options]
   */
  constructor(eventsSortedByTime, { cellDeg = 5 } = {}) {
    this.cellDeg = cellDeg;
    this.nLat = Math.ceil(180 / cellDeg);
    this.nLon = Math.ceil(360 / cellDeg);
    this.events = eventsSortedByTime;
    /** @type {Map<number, number[]>} cellKey -> sorted array of event indices */
    this.cells = new Map();

    for (let i = 0; i < eventsSortedByTime.length; i += 1) {
      const ev = eventsSortedByTime[i];
      const key = this._cellKey(ev.lat, ev.lon);
      let bucket = this.cells.get(key);
      if (!bucket) {
        bucket = [];
        this.cells.set(key, bucket);
      }
      bucket.push(i);
    }
  }

  _latBin(lat) {
    return Math.max(
      0,
      Math.min(this.nLat - 1, Math.floor((lat + 90) / this.cellDeg)),
    );
  }

  _lonBin(lon) {
    const wrapped = (((lon + 180) % 360) + 360) % 360;
    return Math.max(
      0,
      Math.min(this.nLon - 1, Math.floor(wrapped / this.cellDeg)),
    );
  }

  _cellKey(lat, lon) {
    return this._latBin(lat) * this.nLon + this._lonBin(lon);
  }

  /**
   * Evaluate strictly causal (`ev.timeDays < queryTimeDays`) `R = radiusKm`
   * neighborhood Aki-Utsu `b(t)` stress-lock drop AND Ogata spatio-temporal
   * multi-scale ETAS intensity `λ(lat, lon, t)`.
   *
   * @param {{
   *   lat: number,
   *   lon: number,
   *   timeDays: number,
   *   radiusKm?: number,
   *   minEvents?: number,
   *   shortN?: number,
   *   longN?: number,
   *   mc?: number,
   *   deltaM?: number,
   *   alphaEtas?: number,
   *   d0Km?: number,
   *   etasLookbackDays?: number,
   *   kernels?: ReadonlyArray<{ weight: number, beta: number }>,
   * }} params
   */
  queryCausalState({
    lat,
    lon,
    timeDays,
    radiusKm = 500,
    minEvents = 40,
    shortN = 50,
    longN = 150,
    mc = 5.0,
    deltaM = 0.1,
    alphaEtas = 1.0,
    d0Km = 50,
    etasLookbackDays = 1095,
    kernels = DEFAULT_ETAS_KERNELS,
  }) {
    const latRadiusDeg = radiusKm / 111.32;
    const cosLat = Math.max(0.12, Math.cos(lat * DEG_TO_RAD));
    const lonRadiusDeg = Math.min(180, latRadiusDeg / cosLat);

    const latSpan = Math.ceil(latRadiusDeg / this.cellDeg) + 1;
    const lonSpan = Math.min(
      Math.floor(this.nLon / 2),
      Math.ceil(lonRadiusDeg / this.cellDeg) + 1,
    );

    const centerLatBin = this._latBin(lat);
    const centerLonBin = this._lonBin(lon);

    const minLatBin = Math.max(0, centerLatBin - latSpan);
    const maxLatBin = Math.min(this.nLat - 1, centerLatBin + latSpan);

    // Collect local causal events strictly `< timeDays` within `radiusKm`
    // Store `{ timeDays, mag, distKm }` for the most recent `longN` events + ETAS sum
    const localRecent = [];
    let etasIntensity = 0;
    let etasShort = 0;
    let etasLong = 0;
    let etasCount30d = 0;

    // Precompute visited lon bins (handles antimeridian wrap around ±180°)
    const lonBins = [];
    if (lonSpan * 2 + 1 >= this.nLon) {
      for (let lb = 0; lb < this.nLon; lb += 1) lonBins.push(lb);
    } else {
      for (let dl = -lonSpan; dl <= lonSpan; dl += 1) {
        lonBins.push((centerLonBin + dl + this.nLon) % this.nLon);
      }
    }

    const d0Sq = d0Km * d0Km;
    const events = this.events;
    const cutoffEtasTime = timeDays - etasLookbackDays;

    for (let latB = minLatBin; latB <= maxLatBin; latB += 1) {
      const rowOff = latB * this.nLon;
      for (let li = 0; li < lonBins.length; li += 1) {
        const bucket = this.cells.get(rowOff + lonBins[li]);
        if (!bucket || bucket.length === 0) continue;

        // Binary search for largest index in bucket with `events[idx].timeDays < timeDays`
        let lo = 0;
        let hi = bucket.length;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (events[bucket[mid]].timeDays < timeDays) lo = mid + 1;
          else hi = mid;
        }
        let pos = lo - 1;
        let keptInCell = 0;

        // Walk backward chronologically through this cell until we have enough for BOTH
        // `longN` b-value events AND `etasLookbackDays` ETAS integration
        while (pos >= 0) {
          const ev = events[bucket[pos]];
          const dt = timeDays - ev.timeDays;
          if (keptInCell >= longN && ev.timeDays < cutoffEtasTime) break;

          const distKm = haversineDistanceKm(lat, lon, ev.lat, ev.lon);
          if (distKm <= radiusKm) {
            if (keptInCell < longN) {
              localRecent.push({ timeDays: ev.timeDays, mag: ev.mag });
              keptInCell += 1;
            }
            if (dt <= etasLookbackDays) {
              const kappa = Math.exp(
                alphaEtas * Math.min(3.5, Math.max(0, ev.mag - mc)),
              );
              const spatialG = 1 / (1 + (distKm * distKm) / d0Sq);
              const baseWeight = kappa * spatialG;
              let tempSum = 0;
              for (let k = 0; k < kernels.length; k += 1) {
                const term =
                  kernels[k].weight * Math.exp(-kernels[k].beta * dt);
                tempSum += term;
                if (k <= 1) etasShort += baseWeight * term;
                if (k === kernels.length - 1) etasLong += baseWeight * term;
              }
              etasIntensity += baseWeight * tempSum;
              if (dt <= 30) etasCount30d += 1;
            }
          }
          pos -= 1;
        }
      }
    }

    // Sort collected recent causal neighborhood events newest-first to slice exact `shortN` & `longN`
    localRecent.sort((a, b) => b.timeDays - a.timeDays);
    const availN = localRecent.length;
    const etasLog = Math.log1p(etasIntensity);
    const etasBurstRatio = etasShort / (etasLong + 0.05);

    if (availN < minEvents) {
      return {
        sufficient: false,
        availN,
        bShort: NaN,
        bLong: NaN,
        deltaB: NaN,
        zB: NaN,
        isBValueDrop: false,
        etasIntensity,
        etasLog,
        etasShort,
        etasLong,
        etasBurstRatio,
        etasCount30d,
      };
    }

    const useShortN = Math.min(shortN, availN);
    const useLongN = Math.min(longN, availN);
    const shortMags = new Float64Array(useShortN);
    const longMags = new Float64Array(useLongN);
    for (let i = 0; i < useLongN; i += 1) {
      longMags[i] = localRecent[i].mag;
      if (i < useShortN) shortMags[i] = localRecent[i].mag;
    }

    const bShortRes = computeAkiUtsuBValue(shortMags, { mc, deltaM });
    const bLongRes = computeAkiUtsuBValue(longMags, { mc, deltaM });
    const deltaB = bShortRes.b - bLongRes.b;
    const seComb = Math.sqrt(
      bShortRes.sigmaB * bShortRes.sigmaB + bLongRes.sigmaB * bLongRes.sigmaB,
    );
    const zB = seComb > 1e-9 ? deltaB / seComb : 0;
    const isBValueDrop = deltaB <= -0.15 || zB <= -1.5;

    return {
      sufficient: true,
      availN,
      bShort: bShortRes.b,
      bLong: bLongRes.b,
      sigmaShort: bShortRes.sigmaB,
      sigmaLong: bLongRes.sigmaB,
      deltaB,
      zB,
      isBValueDrop,
      etasIntensity,
      etasLog,
      etasShort,
      etasLong,
      etasBurstRatio,
      etasCount30d,
    };
  }
}

/**
 * Epicenter-Stratified Space-Time Permutation Null (`5,000` trials) for seismic
 * `M >= 7.0` LAIC / `b(t)` / ETAS triggers.
 *
 * Each `M >= 7.0` epicenter `i` has 1 observed indicator `obsFlags[i] ∈ {0, 1}`
 * and `K` pre-evaluated space-time permutation indicators `nullMatrix[i][0..K-1]`
 * drawn from OTHER timestamps at the EXACT same epicenter `(lat_i, lon_i)`,
 * preserving Earth's exact tectonic geometry AND temporal seismicity density!
 *
 * @param {{
 *   obsFlags: Uint8Array,
 *   nullMatrix: Uint8Array[],
 *   trials?: number,
 *   seed?: number,
 * }} params
 */
export function evaluateSpaceTimePermutationNull({
  obsFlags,
  nullMatrix,
  trials = 5000,
  seed = 2221,
}) {
  const n = obsFlags.length;
  if (n < 5) {
    return {
      n,
      observedHits: 0,
      observedRate: 0,
      nullMeanRate: 0,
      enrichmentRatio: 1.0,
      pValue: 1.0,
      trials,
      nullModel: 'EPICENTER_STRATIFIED_SPACE_TIME_PERMUTATION',
    };
  }

  let obsHits = 0;
  for (let i = 0; i < n; i += 1) obsHits += obsFlags[i];
  const obsRate = obsHits / n;

  const rng = createSeededRng(seed);
  let exceedOrEqual = 0;
  let sumNullHits = 0;

  for (let t = 0; t < trials; t += 1) {
    let simHits = 0;
    for (let i = 0; i < n; i += 1) {
      const row = nullMatrix[i];
      const k = Math.floor(rng() * row.length);
      simHits += row[k];
    }
    sumNullHits += simHits;
    if (simHits >= obsHits) exceedOrEqual += 1;
  }

  const nullMeanRate = sumNullHits / (trials * n);
  const enrichmentRatio = nullMeanRate > 0 ? obsRate / nullMeanRate : 1.0;

  return {
    n,
    observedHits: obsHits,
    observedRate: Math.round(obsRate * 100000) / 100000,
    nullMeanRate: Math.round(nullMeanRate * 100000) / 100000,
    enrichmentRatio: Math.round(enrichmentRatio * 1000) / 1000,
    pValue: Math.round(((exceedOrEqual + 1) / (trials + 1)) * 100000) / 100000,
    trials,
    nullModel: 'EPICENTER_STRATIFIED_SPACE_TIME_PERMUTATION',
  };
}

/* ============================================================================
 * PILLAR 2B — SPORTS DUAL-HAWKES MOMENTUM & SQUAD-STRAIN + MLB PITCHER KERNEL
 * ============================================================================ */

/**
 * `O(1)` Causal Recursive Dual-Hawkes Momentum & Squad-Strain Tracker per team.
 *
 *   - `λ_momentum`: fast (`β = 1/14d`) + medium (`β = 1/42d`) margin-weighted
 *     win excitation minus loss excitation.
 *   - `λ_strain`: fast (`β = 1/14d`) + medium (`β = 1/28d`) cumulative workload
 *     from short-rest `< 6d`, multi-timezone travel, and heavy defensive toil
 *     (modeling the Hawkes AFL squad-injury cascade).
 */
export class SportsDualHawkesTracker {
  /**
   * @param {{
   *   marginScale?: number,
   *   highConcedeScale?: number,
   *   strainWeight?: number,
   *   momentumBetas?: [number, number],
   *   strainBetas?: [number, number],
   *   shortRestThresholdDays?: number,
   * }} [options]
   */
  constructor({
    marginScale = 10,
    highConcedeScale = 30,
    strainWeight = 0.35,
    momentumBetas = [1 / 14, 1 / 42],
    strainBetas = [1 / 14, 1 / 28],
    shortRestThresholdDays = 6,
  } = {}) {
    this.marginScale = marginScale;
    this.highConcedeScale = highConcedeScale;
    this.strainWeight = strainWeight;
    this.momentumKernels = [
      { weight: 0.65, beta: momentumBetas[0] },
      { weight: 0.35, beta: momentumBetas[1] },
    ];
    this.strainKernels = [
      { weight: 0.7, beta: strainBetas[0] },
      { weight: 0.3, beta: strainBetas[1] },
    ];
    this.shortRestThresholdDays = shortRestThresholdDays;
    this.teams = new Map();
  }

  _getTeamState(team) {
    let st = this.teams.get(team);
    if (!st) {
      st = {
        winMom: new RecursiveHawkesProcess({
          mu: 0,
          kernels: this.momentumKernels,
        }),
        lossMom: new RecursiveHawkesProcess({
          mu: 0,
          kernels: this.momentumKernels,
        }),
        strain: new RecursiveHawkesProcess({
          mu: 0,
          kernels: this.strainKernels,
        }),
        lastDayNum: null,
        gamesPlayed: 0,
      };
      this.teams.set(team, st);
    }
    return st;
  }

  /**
   * Strictly causal pre-game Dual-Hawkes snapshot for `(homeTeam, awayTeam)` at `dayNum`.
   */
  getMatchupFeatures(
    homeTeam,
    awayTeam,
    dayNum,
    { homeRestDays = null, awayRestDays = null, awayTzShiftHours = 0 } = {},
  ) {
    const h = this._getTeamState(homeTeam);
    const a = this._getTeamState(awayTeam);

    const hRest =
      homeRestDays !== null
        ? homeRestDays
        : h.lastDayNum !== null
          ? dayNum - h.lastDayNum
          : 14;
    const aRest =
      awayRestDays !== null
        ? awayRestDays
        : a.lastDayNum !== null
          ? dayNum - a.lastDayNum
          : 14;

    const homeWinMom = h.winMom.intensityAt(dayNum);
    const homeLossMom = h.lossMom.intensityAt(dayNum);
    const homeMomentum = homeWinMom - homeLossMom;

    const awayWinMom = a.winMom.intensityAt(dayNum);
    const awayLossMom = a.lossMom.intensityAt(dayNum);
    const awayMomentum = awayWinMom - awayLossMom;

    // Immediate pre-kickoff acute strain (current short-rest turnaround & travel)
    // added to historical recursive Hawkes squad-strain cascade
    const hAcuteShortRest =
      hRest < this.shortRestThresholdDays
        ? (this.shortRestThresholdDays - hRest) * 0.5
        : 0;
    const aAcuteShortRest =
      aRest < this.shortRestThresholdDays
        ? (this.shortRestThresholdDays - aRest) * 0.5
        : 0;
    const aAcuteTravel =
      awayTzShiftHours >= 2 ? 0.45 * (awayTzShiftHours / 2) : 0;

    const homeStrain = h.strain.intensityAt(dayNum) + hAcuteShortRest;
    const awayStrain =
      a.strain.intensityAt(dayNum) + aAcuteShortRest + aAcuteTravel;

    const deltaMomentum = homeMomentum - awayMomentum;
    // Higher strain HURTS a team -> positive `strainAdvantageHome` means Away is MORE strained
    const strainAdvantageHome = awayStrain - homeStrain;
    const netHawkesDiff =
      deltaMomentum + this.strainWeight * strainAdvantageHome;

    return {
      homeMomentum,
      awayMomentum,
      deltaMomentum,
      homeStrain,
      awayStrain,
      deltaStrain: homeStrain - awayStrain,
      strainAdvantageHome,
      netHawkesDiff,
      homeRestDays: hRest,
      awayRestDays: aRest,
      homeGamesPlayed: h.gamesPlayed,
      awayGamesPlayed: a.gamesPlayed,
    };
  }

  /**
   * Update both teams' recursive Hawkes states strictly AFTER match completion.
   */
  recordMatch({
    homeTeam,
    awayTeam,
    dayNum,
    homeScore,
    awayScore,
    homeRestDays = null,
    awayRestDays = null,
    awayTzShiftHours = 0,
    isOvertime = false,
  }) {
    const h = this._getTeamState(homeTeam);
    const a = this._getTeamState(awayTeam);

    const hRest =
      homeRestDays !== null
        ? homeRestDays
        : h.lastDayNum !== null
          ? dayNum - h.lastDayNum
          : 14;
    const aRest =
      awayRestDays !== null
        ? awayRestDays
        : a.lastDayNum !== null
          ? dayNum - a.lastDayNum
          : 14;

    const margin = Math.abs(homeScore - awayScore);
    const scaledMargin = Math.min(3.5, Math.log1p(margin / this.marginScale));
    const momImpulse = 1.0 + 0.55 * scaledMargin;

    if (homeScore > awayScore) {
      h.winMom.recordEvent(dayNum, momImpulse);
      a.lossMom.recordEvent(dayNum, momImpulse);
    } else if (awayScore > homeScore) {
      a.winMom.recordEvent(dayNum, momImpulse);
      h.lossMom.recordEvent(dayNum, momImpulse);
    } else {
      // Draw yields mild symmetric momentum excitation
      h.winMom.recordEvent(dayNum, 0.35);
      a.winMom.recordEvent(dayNum, 0.35);
    }

    const isCloseGrind = margin <= this.marginScale * 0.6 || isOvertime;
    const computeStrainMark = (restDays, conceded, tzShift, isAway) => {
      const restImp =
        restDays < this.shortRestThresholdDays
          ? (this.shortRestThresholdDays - restDays) * 0.65
          : 0;
      const travelImp = tzShift >= 2 ? 0.55 * (tzShift / 2) : isAway ? 0.15 : 0;
      const defLoad =
        Math.min(1.6, Math.max(0, conceded) / this.highConcedeScale) * 0.45;
      const grind = isCloseGrind ? 0.3 : 0;
      return restImp + travelImp + defLoad + grind;
    };

    const hStrainMark = computeStrainMark(hRest, awayScore, 0, false);
    const aStrainMark = computeStrainMark(
      aRest,
      homeScore,
      awayTzShiftHours,
      true,
    );
    h.strain.recordEvent(dayNum, hStrainMark);
    a.strain.recordEvent(dayNum, aStrainMark);

    h.lastDayNum = dayNum;
    a.lastDayNum = dayNum;
    h.gamesPlayed += 1;
    a.gamesPlayed += 1;
  }
}

/**
 * MLB Starting Pitcher Causal Rest, Workload & Run-Prevention Hawkes Tracker
 * (keyed on `probablePitcher.id` from `statsapi.mlb.com`).
 */
export class MlbPitcherHawkesTracker {
  constructor() {
    this.pitchers = new Map();
    this.formKernels = [
      { weight: 0.6, beta: 1 / 21 },
      { weight: 0.4, beta: 1 / 60 },
    ];
    this.strainKernels = [
      { weight: 0.65, beta: 1 / 10 },
      { weight: 0.35, beta: 1 / 30 },
    ];
  }

  _getPitcher(id) {
    if (id == null) return null;
    const key = String(id);
    let st = this.pitchers.get(key);
    if (!st) {
      st = {
        form: new RecursiveHawkesProcess({ mu: 0, kernels: this.formKernels }),
        strain: new RecursiveHawkesProcess({
          mu: 0,
          kernels: this.strainKernels,
        }),
        lastDayNum: null,
        starts: 0,
      };
      this.pitchers.set(key, st);
    }
    return st;
  }

  getMatchupFeatures(homePitcherId, awayPitcherId, dayNum) {
    const hp = this._getPitcher(homePitcherId);
    const ap = this._getPitcher(awayPitcherId);

    const readOne = (st) => {
      if (!st) {
        return { restDays: 5, shortRest: false, form: 0, strain: 0, starts: 0 };
      }
      const restDays =
        st.lastDayNum !== null ? Math.min(14, dayNum - st.lastDayNum) : 6;
      const shortRest = st.lastDayNum !== null && restDays <= 4;
      return {
        restDays,
        shortRest,
        form: st.form.intensityAt(dayNum),
        strain: st.strain.intensityAt(dayNum) + (shortRest ? 0.75 : 0),
        starts: st.starts,
      };
    };

    const h = readOne(hp);
    const a = readOne(ap);
    const deltaPitcherForm = h.form - a.form;
    const pitcherStrainAdvantageHome = a.strain - h.strain;
    const netPitcherHawkesDiff =
      deltaPitcherForm + 0.3 * pitcherStrainAdvantageHome;

    return {
      homePitcher: h,
      awayPitcher: a,
      deltaPitcherForm,
      pitcherStrainAdvantageHome,
      netPitcherHawkesDiff,
      hasBothPitchers: hp !== null && ap !== null,
    };
  }

  recordGame({ homePitcherId, awayPitcherId, dayNum, homeScore, awayScore }) {
    const updateOne = (id, teamWon, runsAllowed) => {
      const st = this._getPitcher(id);
      if (!st) return;
      const restDays =
        st.lastDayNum !== null ? Math.min(14, dayNum - st.lastDayNum) : 6;
      const shortRest = st.lastDayNum !== null && restDays <= 4;
      // Causal starter quality proxy from completed game outcome & runs conceded
      const formMark = (teamWon ? 0.8 : -0.8) + (4.2 - runsAllowed) * 0.22;
      const strainMark =
        1.0 +
        (shortRest ? 0.75 : 0) +
        Math.min(1.5, Math.max(0, runsAllowed) / 4) * 0.35;
      st.form.recordEvent(dayNum, formMark);
      st.strain.recordEvent(dayNum, strainMark);
      st.lastDayNum = dayNum;
      st.starts += 1;
    };

    updateOne(homePitcherId, homeScore > awayScore, awayScore);
    updateOne(awayPitcherId, awayScore > homeScore, homeScore);
  }
}
