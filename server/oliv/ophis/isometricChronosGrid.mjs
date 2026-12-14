/**
 * Engine E — Universal Cycle & 8-Vector Isometric Year Matrix, Proleptic JDN
 * Resolver, Golden Angle Geodetic Resolver, Eclipse Corridors, and Phoenix
 * Chronos / Squeeze Test / Scriptorium-Necropolis Kill-Criterion Protocol.
 */
import { getV12EclipseCatalogs, MILLIS_PER_DAY } from './ophisEngine.mjs';

export const UNIVERSAL_CYCLES = Object.freeze({
  PHOENIX_YEARS: 138,
  PHOENIX_HARMONICS_YEARS: Object.freeze([138, 276, 552, 1656]),
  NEMESIS_YEARS: 792,
  IMMORTAL_LOOP: 2178,
  SACRED_YEAR_DAYS: 360,
  SYNODIC_LUNAR_DAYS: 29.53059,
  SAROS_MONTHS: 223,
  SAROS_DAYS: 6585.32,
  METONIC_YEARS: 19,
  METONIC_MONTHS: 235,
  METONIC_DAYS: 6939.69,
  KONDRATIEV_YEARS: 54,
  KONDRATIEV_PORTAL_YEARS: Object.freeze([27, 54, 108]),
  PI_HARMONIC_YEARS: 8.61,
  PI_HARMONIC_DAYS: 3141.59,
  SEXAGESIMAL_GRID: 0.36,
});

export const GEODETIC_CONSTANTS = Object.freeze({
  PHI: 1.618033988749895,
  CIRCLE_DIV_PHI_DEG: 360 / 1.618033988749895, // 222.49223594996215 -> 222.49224 deg
  GOLDEN_ANGLE_DEG: 360 - 360 / 1.618033988749895, // 137.50776405003785 -> 137.50776 deg
  INV_FINE_STRUCTURE_ALPHA: 137.035999,
  PHOENIX_DEGREE: 138,
  EARTH_MEAN_RADIUS_KM: 6371.0088,
});

/**
 * Exact proleptic Gregorian calendar date `(year, month, day)` -> Julian Day Number (JDN)
 * at noon UTC (`JDN(2000-01-01) = 2451545`, `JDN(1970-01-01) = 2440588`).
 * Uses astronomical year numbering (`1 BCE = 0`, `2 BCE = -1`).
 *
 * @param {number} year
 * @param {number} month 1..12
 * @param {number} day 1..31
 * @returns {number}
 */
export function gregorianToJdn(year, month, day) {
  const a = Math.floor((14 - month) / 12);
  const y = year + 4800 - a;
  const m = month + 12 * a - 3;
  return (
    day +
    Math.floor((153 * m + 2) / 5) +
    365 * y +
    Math.floor(y / 4) -
    Math.floor(y / 100) +
    Math.floor(y / 400) -
    32045
  );
}

/**
 * Exact proleptic Julian calendar date `(year, month, day)` -> JDN.
 *
 * @param {number} year
 * @param {number} month 1..12
 * @param {number} day 1..31
 * @returns {number}
 */
export function julianToJdn(year, month, day) {
  const a = Math.floor((14 - month) / 12);
  const y = year + 4800 - a;
  const m = month + 12 * a - 3;
  return (
    day + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - 32083
  );
}

/**
 * Inverse JDN -> proleptic Gregorian `{ year, month, day }`.
 *
 * @param {number} jdn
 */
export function jdnToGregorian(jdn) {
  const a = jdn + 32044;
  const b = Math.floor((4 * a + 3) / 146097);
  const c = a - Math.floor((146097 * b) / 4);
  const d = Math.floor((4 * c + 3) / 1461);
  const e = c - Math.floor((1461 * d) / 4);
  const m = Math.floor((5 * e + 2) / 153);
  const day = e - Math.floor((153 * m + 2) / 5) + 1;
  const month = m + 3 - 12 * Math.floor(m / 10);
  const year = 100 * b + d - 4800 + Math.floor(m / 10);
  return { year, month, day };
}

/**
 * Inverse JDN -> proleptic Julian `{ year, month, day }`.
 *
 * @param {number} jdn
 */
export function jdnToJulian(jdn) {
  const c = jdn + 32082;
  const d = Math.floor((4 * c + 3) / 1461);
  const e = c - Math.floor((1461 * d) / 4);
  const m = Math.floor((5 * e + 2) / 153);
  const day = e - Math.floor((153 * m + 2) / 5) + 1;
  const month = m + 3 - 12 * Math.floor(m / 10);
  const year = d - 4800 + Math.floor(m / 10);
  return { year, month, day };
}

/**
 * Historical calendar resolver supporting both Catholic 1582 reform
 * (`1582-10-04 Julian -> 1582-10-15 Gregorian`, 10-day skip) and British/US
 * 1752 reform (`1752-09-02 Julian -> 1752-09-14 Gregorian`, 11-day skip).
 *
 * @param {number} year
 * @param {number} month
 * @param {number} day
 * @param {'PROLEPTIC_GREGORIAN' | 'REFORM_1582' | 'REFORM_1752'} [regime]
 * @returns {number}
 */
export function historicalDateToJdn(year, month, day, regime = 'REFORM_1582') {
  if (regime === 'PROLEPTIC_GREGORIAN') {
    return gregorianToJdn(year, month, day);
  }
  const ymd = year * 10000 + month * 100 + day;
  if (regime === 'REFORM_1582') {
    if (ymd <= 15821004) return julianToJdn(year, month, day);
    if (ymd >= 15821015) return gregorianToJdn(year, month, day);
    throw new Error(
      `Non-existent Gregorian reform gap date (1582): ${year}-${month}-${day}`,
    );
  }
  if (regime === 'REFORM_1752') {
    if (ymd <= 17520902) return julianToJdn(year, month, day);
    if (ymd >= 17520914) return gregorianToJdn(year, month, day);
    throw new Error(
      `Non-existent British/US reform gap date (1752): ${year}-${month}-${day}`,
    );
  }
  throw new Error(`Unknown calendar regime: ${regime}`);
}

/**
 * Compute all 8 vectors of the Isometric Year Matrix for any year `Y`:
 *   - `[1971] = 3942 - Y`
 *   - `[1998] = 3996 - Y`
 *   - `[1902] = 3804 - Y`
 *   - `[1890] = 3780 - Y`
 *   - `[1962] = 3924 - Y`
 *   - `[2178] = 2Y - 2178`
 *   - `[138yr] = Y - 138`
 *   - `[2106] = 2Y - 2106`
 *
 * Also detects convergence locks (multiple vectors resolving to the identical
 * mirror year, e.g. `2040 -> 1902` triple lock across `[1971]`, `[2178]`, `[138yr]`,
 * and `2034 -> 1962` double lock across `[1998]` and `[2106]`).
 *
 * @param {number} year
 */
export function computeIsometricYearMatrix(year) {
  const vectors = {
    '[1971]': 3942 - year,
    '[1998]': 3996 - year,
    '[1902]': 3804 - year,
    '[1890]': 3780 - year,
    '[1962]': 3924 - year,
    '[2178]': 2 * year - 2178,
    '[138yr]': year - 138,
    '[2106]': 2 * year - 2106,
  };

  const buckets = new Map();
  for (const [label, mirrorYear] of Object.entries(vectors)) {
    if (!buckets.has(mirrorYear)) buckets.set(mirrorYear, []);
    buckets.get(mirrorYear).push(label);
  }

  const locks = [...buckets.entries()]
    .filter(([, labels]) => labels.length >= 2)
    .map(([mirrorYear, labels]) => ({
      mirrorYear,
      multiplicity: labels.length,
      vectors: labels,
    }))
    .sort((a, b) => b.multiplicity - a.multiplicity);

  return {
    year,
    vectors,
    locks,
    maxLockMultiplicity: locks[0]?.multiplicity ?? 1,
  };
}

/**
 * Evaluate universal cycle harmonics (Phoenix 138/276/552/1656, Nemesis 792,
 * Kondratiev 27/54/108, Pi 8.61yr/3141.59d, 360d Sacred Year, 0.360 grid,
 * Synodic Lunar 29.53059d, Saros 6585.32d, Metonic 6939.69d) for an elapsed
 * day interval `deltaDays`.
 *
 * @param {number} deltaDays
 * @param {{ dayTolerance?: number }} [options]
 */
export function evaluateUniversalCycleHarmonics(
  deltaDays,
  { dayTolerance = 2.0 } = {},
) {
  const absDays = Math.abs(deltaDays);
  const absYears = absDays / 365.2425;
  const matches = [];

  const checkMod = (name, periodDays) => {
    if (absDays < periodDays * 0.5) return;
    const k = Math.round(absDays / periodDays);
    if (k < 1) return;
    const err = Math.abs(absDays - k * periodDays);
    if (err <= dayTolerance) {
      matches.push({
        cycle: name,
        harmonic: k,
        periodDays,
        errorDays: Math.round(err * 1000) / 1000,
      });
    }
  };

  checkMod('SYNODIC_LUNAR_29.53d', UNIVERSAL_CYCLES.SYNODIC_LUNAR_DAYS);
  checkMod('SACRED_YEAR_360d', UNIVERSAL_CYCLES.SACRED_YEAR_DAYS);
  checkMod('PI_HARMONIC_3141.59d', UNIVERSAL_CYCLES.PI_HARMONIC_DAYS);
  checkMod('SAROS_223mo', UNIVERSAL_CYCLES.SAROS_DAYS);
  checkMod('METONIC_19yr', UNIVERSAL_CYCLES.METONIC_DAYS);

  for (const yr of [
    ...UNIVERSAL_CYCLES.KONDRATIEV_PORTAL_YEARS,
    ...UNIVERSAL_CYCLES.PHOENIX_HARMONICS_YEARS,
    UNIVERSAL_CYCLES.NEMESIS_YEARS,
  ]) {
    if (Math.abs(absYears - yr) <= dayTolerance / 365.2425) {
      matches.push({
        cycle: `YEAR_HARMONIC_${yr}yr`,
        harmonic: 1,
        periodDays: Math.round(yr * 365.2425 * 100) / 100,
        errorDays: Math.round(Math.abs(absDays - yr * 365.2425) * 100) / 100,
      });
    }
  }

  return {
    deltaDays: absDays,
    deltaYears: Math.round(absYears * 10000) / 10000,
    sexagesimalUnits: Math.round((absDays / 360) * 10000) / 10000,
    matches,
  };
}

/**
 * Query genuine v12 `./lib/` solar and lunar eclipse catalogs within a
 * tolerance window (`+-toleranceDays`) of a UTC timestamp (millis), plus
 * Saros (`+-6585.32d`) and Metonic (`+-6939.69d`) corridor tags.
 *
 * @param {number} utcMillis
 * @param {{ toleranceDays?: number }} [options]
 */
export function queryEclipseCorridor(utcMillis, { toleranceDays = 3.0 } = {}) {
  const { solar, lunar } = getV12EclipseCatalogs();
  const tolMs = toleranceDays * MILLIS_PER_DAY;

  const findNear = (arr, targetMs) => {
    let lo = 0;
    let hi = arr.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (arr[mid].date_millis < targetMs - tolMs) lo = mid + 1;
      else hi = mid;
    }
    const out = [];
    for (let i = Math.max(0, lo - 1); i < arr.length; i += 1) {
      const diff = arr[i].date_millis - targetMs;
      if (diff > tolMs) break;
      if (Math.abs(diff) <= tolMs) {
        out.push({
          dateIso: new Date(arr[i].date_millis).toISOString().slice(0, 10),
          eclipseType: arr[i].eclipse_type,
          deltaDays: Math.round((diff / MILLIS_PER_DAY) * 100) / 100,
        });
      }
    }
    return out;
  };

  const directSolar = findNear(solar, utcMillis);
  const directLunar = findNear(lunar, utcMillis);
  const sarosMs = UNIVERSAL_CYCLES.SAROS_DAYS * MILLIS_PER_DAY;
  const metonicMs = UNIVERSAL_CYCLES.METONIC_DAYS * MILLIS_PER_DAY;

  const sarosSolar = findNear(solar, utcMillis - sarosMs);
  const metonicSolar = findNear(solar, utcMillis - metonicMs);

  return {
    inDirectEclipseWindow: directSolar.length > 0 || directLunar.length > 0,
    directSolar,
    directLunar,
    inSarosEcho: sarosSolar.length > 0,
    inMetonicEcho: metonicSolar.length > 0,
    sarosSolar,
    metonicSolar,
  };
}

/**
 * Normalize longitude into `(-180, 180]`.
 */
export function wrapLongitude(lon) {
  let x = ((((lon + 180) % 360) + 360) % 360) - 180;
  if (x <= -180) x += 360;
  return x;
}

/**
 * Angular separation between two longitudes in `[0, 180]` degrees.
 */
export function longitudeSeparationDeg(lon1, lon2) {
  const diff = Math.abs(wrapLongitude(lon1 - lon2));
  return diff > 180 ? 360 - diff : diff;
}

/**
 * Spherical great-circle angular separation (degrees) and surface distance (km).
 */
export function greatCircleSeparation(lat1, lon1, lat2, lon2) {
  const toRad = Math.PI / 180;
  const p1 = lat1 * toRad;
  const p2 = lat2 * toRad;
  const dp = (lat2 - lat1) * toRad;
  const dl = (lon2 - lon1) * toRad;
  const a =
    Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  const centralAngleRad =
    2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  const degrees = centralAngleRad * (180 / Math.PI);
  return {
    degrees: Math.round(degrees * 10000) / 10000,
    km:
      Math.round(
        centralAngleRad * GEODETIC_CONSTANTS.EARTH_MEAN_RADIUS_KM * 100,
      ) / 100,
  };
}

/**
 * Golden Angle & Antipodal Geodetic Corridor Resolver:
 * Evaluates whether point B lies inside point A's:
 *   - Tectonic/Local corridor (`<= corridorDeg`, default 15°)
 *   - Antipodal corridor (`180° ± corridorDeg` great-circle or antipodal point)
 *   - Golden Angle longitudinal corridors (`±137.50776°` ± `corridorDeg`, plus `138°` & `1/alpha = 137.036°`)
 *
 * @param {{ lat: number, lon: number }} ptA
 * @param {{ lat: number, lon: number }} ptB
 * @param {{ corridorDeg?: number }} [options]
 */
export function evaluateGeodeticCorridor(
  ptA,
  ptB,
  { corridorDeg = 15.0 } = {},
) {
  const gc = greatCircleSeparation(ptA.lat, ptA.lon, ptB.lat, ptB.lon);
  const antipode = {
    lat: -ptA.lat,
    lon: wrapLongitude(ptA.lon + 180),
  };
  const antipodalGc = greatCircleSeparation(
    antipode.lat,
    antipode.lon,
    ptB.lat,
    ptB.lon,
  );

  const lonEastGolden = wrapLongitude(
    ptA.lon + GEODETIC_CONSTANTS.GOLDEN_ANGLE_DEG,
  );
  const lonWestGolden = wrapLongitude(
    ptA.lon - GEODETIC_CONSTANTS.GOLDEN_ANGLE_DEG,
  );
  const distEastGoldenLon = longitudeSeparationDeg(ptB.lon, lonEastGolden);
  const distWestGoldenLon = longitudeSeparationDeg(ptB.lon, lonWestGolden);
  const minGoldenLonErr = Math.min(distEastGoldenLon, distWestGoldenLon);

  const inTectonicLocal = gc.degrees <= corridorDeg;
  const inAntipodal = antipodalGc.degrees <= corridorDeg;
  const inGoldenAngleLon = minGoldenLonErr <= corridorDeg;

  return {
    greatCircleDeg: gc.degrees,
    greatCircleKm: gc.km,
    antipode,
    antipodalErrorDeg: antipodalGc.degrees,
    goldenAngleEastLon: Math.round(lonEastGolden * 10000) / 10000,
    goldenAngleWestLon: Math.round(lonWestGolden * 10000) / 10000,
    goldenAngleLonErrorDeg: Math.round(minGoldenLonErr * 10000) / 10000,
    inTectonicLocal,
    inAntipodal,
    inTectonicOrAntipodal: inTectonicLocal || inAntipodal,
    inGoldenAngleLon,
  };
}

/**
 * Phoenix Chronos `NO_SIDE_REBOUND_VETO`:
 * Suppresses `TOP` calls when price is rebounding inside a wide drawdown well
 * below its recent rolling peak (preventing false top-calling on bear-market
 * / wide-swing dead-cat rebounds).
 *
 * @param {number[]} closes Daily closing prices ordered chronologically
 * @param {number} idx Index of candidate Chronos date
 * @param {{
 *   lookbackHigh?: number,
 *   lookbackLow?: number,
 *   minDrawdownFromPeakPct?: number,
 *   minReboundFromLowPct?: number,
 * }} [options]
 */
export function evaluateNoSideReboundVeto(
  closes,
  idx,
  {
    lookbackHigh = 60,
    lookbackLow = 15,
    minDrawdownFromPeakPct = 0.05,
    minReboundFromLowPct = 0.03,
  } = {},
) {
  if (!Array.isArray(closes) || idx < 2 || idx >= closes.length) {
    return {
      vetoed: false,
      drawdownFromPeak: 0,
      reboundFromLow: 0,
      reason: 'INSUFFICIENT_BARS',
    };
  }
  const current = closes[idx];
  const highStart = Math.max(0, idx - lookbackHigh);
  const lowStart = Math.max(0, idx - lookbackLow);

  let rollingHigh = -Infinity;
  for (let i = highStart; i <= idx; i += 1) {
    if (closes[i] > rollingHigh) rollingHigh = closes[i];
  }
  let rollingLow = Infinity;
  for (let i = lowStart; i < idx; i += 1) {
    if (closes[i] < rollingLow) rollingLow = closes[i];
  }

  const drawdownFromPeak =
    rollingHigh > 0 ? (rollingHigh - current) / rollingHigh : 0;
  const reboundFromLow =
    rollingLow > 0 && Number.isFinite(rollingLow)
      ? (current - rollingLow) / rollingLow
      : 0;

  const vetoed =
    drawdownFromPeak >= minDrawdownFromPeakPct &&
    reboundFromLow >= minReboundFromLowPct;

  return {
    vetoed,
    drawdownFromPeak: Math.round(drawdownFromPeak * 10000) / 10000,
    reboundFromLow: Math.round(reboundFromLow * 10000) / 10000,
    reason: vetoed ? 'NO_SIDE_REBOUND_VETO_ACTIVE' : 'CLEAR',
  };
}

/**
 * Grade Phoenix Chronos projected trading-day turn dates against realized
 * local swing highs/lows (`pivotWindow` trading days on each side), measuring:
 *   - `ON_TIME`: pivot occurs at `idx` (or `±1` trading day if `onTimeTolerance = 1`)
 *   - `LATE_OVERSHOOT`: pivot occurs `+1..+3` trading days late (`<= 3 trading days`)
 *   - `MISS`: no qualifying turn
 *   - Ordinary-day baseline turn rate over all eligible bars for null comparison.
 *
 * @param {{
 *   bars: Array<{ date: string, close: number }>,
 *   anchorRail: Array<{ date: string, expectedDirection?: 'TOP' | 'BOTTOM' | 'TURN', provenance?: string }>,
 *   pivotWindow?: number,
 *   overshootMaxTradingDays?: number,
 *   applyReboundVeto?: boolean,
 * }} params
 */
export function gradePhoenixChronosRail({
  bars,
  anchorRail,
  pivotWindow = 5,
  overshootMaxTradingDays = 3,
  applyReboundVeto = true,
}) {
  const closes = bars.map((b) => b.close);
  const dateToIdx = new Map();
  for (let i = 0; i < bars.length; i += 1) {
    dateToIdx.set(bars[i].date, i);
  }

  // Mark realized local pivot highs and lows
  const pivotType = new Array(bars.length).fill(null);
  let totalPivotDays = 0;
  const eligibleStart = pivotWindow;
  const eligibleEnd = bars.length - pivotWindow - 1;

  for (let i = eligibleStart; i <= eligibleEnd; i += 1) {
    let isHigh = true;
    let isLow = true;
    for (let d = 1; d <= pivotWindow; d += 1) {
      if (closes[i] < closes[i - d] || closes[i] < closes[i + d])
        isHigh = false;
      if (closes[i] > closes[i - d] || closes[i] > closes[i + d]) isLow = false;
    }
    if (isHigh) {
      pivotType[i] = 'TOP';
      totalPivotDays += 1;
    } else if (isLow) {
      pivotType[i] = 'BOTTOM';
      totalPivotDays += 1;
    }
  }

  const eligibleBarCount = Math.max(1, eligibleEnd - eligibleStart + 1);
  // Compute ordinary-day baseline probability of hitting a pivot ON_TIME (idx)
  // or within [idx .. idx + overshootMaxTradingDays]
  let baselineOnTime = 0;
  let baselineWithinWindow = 0;
  for (let i = eligibleStart; i <= eligibleEnd; i += 1) {
    if (pivotType[i] !== null) baselineOnTime += 1;
    let hitW = false;
    for (
      let k = 0;
      k <= overshootMaxTradingDays && i + k <= eligibleEnd;
      k += 1
    ) {
      if (pivotType[i + k] !== null) {
        hitW = true;
        break;
      }
    }
    if (hitW) baselineWithinWindow += 1;
  }

  const mapDateToNearestTradingIdx = (iso) => {
    if (dateToIdx.has(iso)) return dateToIdx.get(iso);
    // Find next trading day on or after iso
    let lo = 0;
    let hi = bars.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (bars[mid].date < iso) lo = mid + 1;
      else hi = mid;
    }
    return bars[lo] && bars[lo].date >= iso ? lo : -1;
  };

  let onTimeHits = 0;
  let lateOvershootHits = 0;
  let misses = 0;
  let vetoedCount = 0;
  const gradedCalls = [];

  for (const call of anchorRail) {
    const idx = mapDateToNearestTradingIdx(call.date);
    if (idx < eligibleStart || idx > eligibleEnd) continue;

    const dir = call.expectedDirection || 'TURN';
    if (applyReboundVeto && dir === 'TOP') {
      const veto = evaluateNoSideReboundVeto(closes, idx);
      if (veto.vetoed) {
        vetoedCount += 1;
        gradedCalls.push({
          ...call,
          tradingDate: bars[idx].date,
          outcome: 'VETOED_REBOUND',
          veto,
        });
        continue;
      }
    }

    const matchesDir = (pt) => pt !== null && (dir === 'TURN' || pt === dir);

    if (matchesDir(pivotType[idx])) {
      onTimeHits += 1;
      gradedCalls.push({
        ...call,
        tradingDate: bars[idx].date,
        outcome: 'ON_TIME',
        pivotType: pivotType[idx],
        lagTradingDays: 0,
      });
    } else {
      let foundLag = -1;
      let foundType = null;
      for (
        let k = 1;
        k <= overshootMaxTradingDays && idx + k <= eligibleEnd;
        k += 1
      ) {
        if (matchesDir(pivotType[idx + k])) {
          foundLag = k;
          foundType = pivotType[idx + k];
          break;
        }
      }
      if (foundLag > 0) {
        lateOvershootHits += 1;
        gradedCalls.push({
          ...call,
          tradingDate: bars[idx].date,
          outcome: 'LATE_OVERSHOOT',
          pivotType: foundType,
          lagTradingDays: foundLag,
        });
      } else {
        misses += 1;
        gradedCalls.push({
          ...call,
          tradingDate: bars[idx].date,
          outcome: 'MISS',
          pivotType: null,
          lagTradingDays: null,
        });
      }
    }
  }

  const activeCalls = onTimeHits + lateOvershootHits + misses;
  const combinedHits = onTimeHits + lateOvershootHits;

  return {
    activeCalls,
    vetoedCount,
    onTimeHits,
    lateOvershootHits,
    combinedHits,
    misses,
    onTimeRate: activeCalls > 0 ? onTimeHits / activeCalls : 0,
    combinedRate: activeCalls > 0 ? combinedHits / activeCalls : 0,
    baselineOnTimeRate: baselineOnTime / eligibleBarCount,
    baselineWindowRate: baselineWithinWindow / eligibleBarCount,
    totalPivotDays,
    eligibleBarCount,
    gradedCalls,
  };
}

/**
 * Scriptorium / Necropolis Pre-Registered Kill-Criterion Ledger:
 * Classifies every tested protocol/hypothesis deterministically according to
 * pre-registered out-of-sample thresholds (preventing post-hoc moving goalposts).
 *
 * @param {Array<{
 *   protocolId: string,
 *   domain: string,
 *   n: number,
 *   minN?: number,
 *   metricValue: number,
 *   nullBaseline: number,
 *   pValue: number,
 *   fdrQValue: number,
 *   killCriteria: string,
 * }>} entries
 */
export function evaluateScriptoriumNecropolisLedger(entries = []) {
  const scriptorium = [];
  const experimental = [];
  const necropolis = [];

  for (const e of entries) {
    const minN = e.minN ?? 25;
    const beatsBaseline = e.metricValue > e.nullBaseline;
    const passesFdr = Number.isFinite(e.fdrQValue) && e.fdrQValue < 0.05;
    const passesNominal = Number.isFinite(e.pValue) && e.pValue < 0.05;
    const sufficientN = e.n >= minN;

    let disposition;
    let verdict;
    if (sufficientN && beatsBaseline && passesFdr) {
      disposition = 'SCRIPTORIUM_ALIVE';
      verdict = 'VERIFIED_CORE';
      scriptorium.push({ ...e, disposition, verdict });
    } else if (sufficientN && beatsBaseline && passesNominal) {
      disposition = 'SCRIPTORIUM_PROBATION';
      verdict = 'EXPERIMENTAL_OPT_IN';
      experimental.push({ ...e, disposition, verdict });
    } else {
      disposition = 'NECROPOLIS_KILLED';
      verdict = 'QUARANTINED_NOISE';
      necropolis.push({ ...e, disposition, verdict });
    }
  }

  return {
    schemaVersion: 'oliv.chronos.kill-ledger.v1',
    scriptorium,
    experimental,
    necropolis,
    all: [...scriptorium, ...experimental, ...necropolis],
  };
}
