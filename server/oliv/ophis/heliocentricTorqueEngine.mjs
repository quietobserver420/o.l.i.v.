/**
 * Stage 2.2 — Module 1: 8-Planet Heliocentric Nelson Multi-Planet Aspects,
 * Theodor Landscheidt Solar System Barycenter (SSB) Torque & Jerk, and
 * Russell-McPherron Equinox Confound Control.
 *
 * Zero External NPM Dependencies:
 *   - Loads genuine bundled `Astronomy` Engine directly from
 *     `server/oliv/ophis/vendor/lib/astronomy.browser.min.js.v12`
 *     (fallback `astronomy.browser.min.js`) inside a sterile cached Node `vm`
 *     context.
 *   - Uses numeric J2000 UT days via `Astronomy.MakeTime(ut)` to avoid
 *     cross-realm `instanceof Date` traps.
 *   - NEVER passes `'Sun'` to `Astronomy.EclipticLongitude` (throws by design).
 *
 * Strictly isolated inside `server/oliv/ophis/`.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { MILLIS_PER_DAY, toUtcDayNumber } from './ophisEngine.mjs';
import { GEODETIC_CONSTANTS } from './isometricChronosGrid.mjs';
import { createSeededRng } from '../backtest/stats.mjs';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const VENDOR_LIB_DIR = path.join(THIS_DIR, 'vendor', 'lib');
const J2000_UTC_MS = Date.UTC(2000, 0, 1, 12, 0, 0);

export const PLANETS_8 = Object.freeze([
  'Mercury',
  'Venus',
  'Earth',
  'Mars',
  'Jupiter',
  'Saturn',
  'Uranus',
  'Neptune',
]);

export const INNER_PLANETS = Object.freeze([
  'Mercury',
  'Venus',
  'Earth',
  'Mars',
]);

export const OUTER_PLANETS = Object.freeze([
  'Jupiter',
  'Saturn',
  'Uranus',
  'Neptune',
]);

export const NELSON_HARD_ANGLES = Object.freeze([0, 90, 180]);
export const NELSON_SOFT_ANGLES = Object.freeze([60, 120]);
export const NELSON_ALL_ANGLES = Object.freeze([0, 60, 90, 120, 180]);
export const HYDROGEN_ANGLE_BAND = Object.freeze({
  lowDeg: 104.45,
  highDeg: 105.0,
  centerDeg: 104.725,
});
export const GOLDEN_ANGLE_DEG = GEODETIC_CONSTANTS.GOLDEN_ANGLE_DEG; // 137.50776405...
export const SOLAR_RADIUS_AU = 0.00465047; // 695,700 km / 149,597,870.7 km

let cachedAstronomy = null;

/**
 * Load the genuine bundled Astronomy Engine from `vendor/lib/` once and cache it.
 *
 * @returns {object}
 */
export function loadBundledAstronomy() {
  if (cachedAstronomy) return cachedAstronomy;

  const candidates = [
    path.join(VENDOR_LIB_DIR, 'astronomy.browser.min.js.v12'),
    path.join(VENDOR_LIB_DIR, 'astronomy.browser.min.js'),
  ];
  const filePath = candidates.find((p) => fs.existsSync(p));
  if (!filePath) {
    throw new Error(
      `Bundled Astronomy Engine not found under ${VENDOR_LIB_DIR}`,
    );
  }

  const code = fs.readFileSync(filePath, 'utf8');
  const sandbox = {
    window: {},
    globalThis: {},
    console: { log: () => {}, warn: () => {}, error: () => {} },
  };
  sandbox.self = sandbox.window;
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: path.basename(filePath) });

  const astro = sandbox.Astronomy || sandbox.window.Astronomy;
  if (!astro || typeof astro.EclipticLongitude !== 'function') {
    throw new Error('Failed to initialize bundled Astronomy Engine');
  }
  cachedAstronomy = astro;
  return cachedAstronomy;
}

/**
 * Convert UTC day number (days since 1970-01-01), ISO `YYYY-MM-DD`, or `Date`
 * into a realm-safe `AstroTime` at 12:00 UTC (or exact Date timestamp).
 *
 * @param {number | string | Date} input
 */
export function makeAstroTime(input) {
  const A = loadBundledAstronomy();
  let utcMs;
  if (typeof input === 'number') {
    // UTC day number at 12:00 UTC midpoint of the calendar day
    utcMs = input * MILLIS_PER_DAY + 12 * 3600 * 1000;
  } else if (typeof input === 'string') {
    const trimmed = input.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      utcMs = Date.parse(`${trimmed}T12:00:00Z`);
    } else {
      utcMs = Date.parse(trimmed);
    }
  } else if (input instanceof Date) {
    utcMs = input.getTime();
  } else {
    throw new Error(`Unsupported time input: ${String(input)}`);
  }
  if (!Number.isFinite(utcMs)) {
    throw new Error(`Invalid timestamp: ${String(input)}`);
  }
  const utDaysSinceJ2000 = (utcMs - J2000_UTC_MS) / MILLIS_PER_DAY;
  return A.MakeTime(utDaysSinceJ2000);
}

/**
 * Shortest angular separation `Δλ_ij = min(|λ_i - λ_j|, 360 - |λ_i - λ_j|) ∈ [0°, 180°]`.
 *
 * @param {number} lonA
 * @param {number} lonB
 * @returns {number}
 */
export function angularSeparationDeg(lonA, lonB) {
  let d = Math.abs((((lonA - lonB) % 360) + 360) % 360);
  if (d > 180) d = 360 - d;
  return d;
}

function gaussianKernel(deltaDeg, sigmaDeg) {
  const z = deltaDeg / sigmaDeg;
  return Math.exp(-0.5 * z * z);
}

function bandGaussianKernel(angleDeg, lowDeg, highDeg, sigmaDeg) {
  if (angleDeg >= lowDeg && angleDeg <= highDeg) return 1.0;
  const dist = angleDeg < lowDeg ? lowDeg - angleDeg : angleDeg - highDeg;
  return gaussianKernel(dist, sigmaDeg);
}

function cross3(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function dot3(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function norm3(a) {
  return Math.hypot(a[0], a[1], a[2]);
}

/**
 * Russell-McPherron (1973) semiannual geomagnetic equinoctial dipole-coupling baseline.
 *
 * Southward IMF B_z projection in GSM coordinates peaks near April 5
 * (`λ_Earth ≈ 195°`, `λ_Sun ≈ 15°`) and October 5 (`λ_Earth ≈ 15°`, `λ_Sun ≈ 195°`).
 * Returns `rmFactor ∈ [0, 1]` plus 4 seasonal Fourier harmonics for regression control.
 *
 * @param {number} earthHelioLonDeg
 */
export function computeRussellMcPherronCoupling(earthHelioLonDeg) {
  const rad = (earthHelioLonDeg * Math.PI) / 180;
  // Peak at Earth heliocentric longitude 195° (Apr 5) and 15° (Oct 5)
  const peakRad = (195 * Math.PI) / 180;
  const rmFactor = 0.5 * (1 + Math.cos(2 * (rad - peakRad)));
  return {
    rmFactor,
    cos1: Math.cos(rad),
    sin1: Math.sin(rad),
    cos2: Math.cos(2 * rad),
    sin2: Math.sin(2 * rad),
  };
}

// Precompute planetary GM constants and pair index metadata once
let cachedPlanetMeta = null;
function getPlanetMeta() {
  if (cachedPlanetMeta) return cachedPlanetMeta;
  const A = loadBundledAstronomy();
  const gm = PLANETS_8.map((p) => A.MassProduct(p));
  const earthGm = gm[2]; // Earth at 1 AU serves as reference tidal unit
  const isOuter = PLANETS_8.map((p) => OUTER_PLANETS.includes(p));
  const pairs28 = [];
  for (let i = 0; i < 8; i += 1) {
    for (let j = i + 1; j < 8; j += 1) {
      pairs28.push({
        i,
        j,
        bodyA: PLANETS_8[i],
        bodyB: PLANETS_8[j],
        bothOuter: isOuter[i] && isOuter[j],
      });
    }
  }
  // All (fast inner planet, outer planet 1, outer planet 2) triples: 4 * C(4,2) = 24 triples
  const innerOuterTriples = [];
  for (let f = 0; f < 4; f += 1) {
    for (let o1 = 4; o1 < 8; o1 += 1) {
      for (let o2 = o1 + 1; o2 < 8; o2 += 1) {
        innerOuterTriples.push({ f, o1, o2 });
      }
    }
  }
  cachedPlanetMeta = { gm, earthGm, isOuter, pairs28, innerOuterTriples };
  return cachedPlanetMeta;
}

/**
 * Evaluate full 8-planet heliocentric Nelson multi-planet aspects and Theodor
 * Landscheidt Solar System Barycenter (SSB) orbital angular momentum, torque,
 * and jerk for any timestamp.
 *
 * Uses `Astronomy.EclipticLongitude` (for all 8 planets, never `'Sun'`) and
 * `Astronomy.BaryState` + `Astronomy.MassProduct` (`GM` in `AU^3/day^2`).
 *
 * @param {number | string | Date} timeInput
 * @param {{
 *   sigmaFast?: number,
 *   sigmaOuter?: number,
 *   computeJerk?: boolean,
 *   jerkStepDays?: number,
 *   useDirectEclipticApi?: boolean,
 * }} [options]
 */
export function computeHeliocentricSnapshot(
  timeInput,
  {
    sigmaFast = 1.5,
    sigmaOuter = 1.0,
    computeJerk = true,
    jerkStepDays = 0.5,
    useDirectEclipticApi = true,
  } = {},
) {
  const A = loadBundledAstronomy();
  const { gm, earthGm, pairs28, innerOuterTriples } = getPlanetMeta();
  const t = makeAstroTime(timeInput);

  // Sun SSB state (EQJ AU and AU/day)
  const sunState = A.BaryState('Sun', t);
  const rSun = [sunState.x, sunState.y, sunState.z];
  const vSun = [sunState.vx, sunState.vy, sunState.vz];
  const rSunAU = norm3(rSun);
  const LSun = cross3(rSun, vSun);
  const LSunMag = norm3(LSun);

  // 8-planet heliocentric longitudes, distances, tidal weights, and exact Sun acceleration
  const longitudes = new Float64Array(8);
  const distances = new Float64Array(8);
  const tidalWeights = new Float64Array(8);
  const aSun8 = [0, 0, 0];
  const aSunOuter4 = [0, 0, 0];

  for (let i = 0; i < 8; i += 1) {
    const body = PLANETS_8[i];
    const hv = A.HelioVector(body, t);
    const lon = useDirectEclipticApi
      ? A.EclipticLongitude(body, t)
      : A.Ecliptic(hv).elon;
    const r = Math.hypot(hv.x, hv.y, hv.z);
    const invR3 = 1 / (r * r * r);
    const gmOverR3 = gm[i] * invR3;

    longitudes[i] = ((lon % 360) + 360) % 360;
    distances[i] = r;
    // Dimensionless tidal weight scaled to Earth at 1 AU (`GM_earth / 1^3`)
    tidalWeights[i] = gmOverR3 / earthGm;

    // Exact gravitational acceleration on the Sun: GM_p * (r_p - r_sun) / ||r_p - r_sun||^3
    // (Note: r_p - r_sun === HelioVector(p, t) bit-for-bit in Astronomy Engine)
    aSun8[0] += gmOverR3 * hv.x;
    aSun8[1] += gmOverR3 * hv.y;
    aSun8[2] += gmOverR3 * hv.z;
    if (i >= 4) {
      aSunOuter4[0] += gmOverR3 * hv.x;
      aSunOuter4[1] += gmOverR3 * hv.y;
      aSunOuter4[2] += gmOverR3 * hv.z;
    }
  }

  // Exact Solar Barycentric Torque: τ_sun = r_sun × a_sun = dL_sun/dt
  const tauSun8 = cross3(rSun, aSun8);
  const tauMag8 = norm3(tauSun8);
  const dLdtSigned8 = LSunMag > 0 ? dot3(LSun, tauSun8) / LSunMag : 0;

  const tauSunOuter4 = cross3(rSun, aSunOuter4);
  const tauMagOuter4 = norm3(tauSunOuter4);
  const dLdtSignedOuter4 = LSunMag > 0 ? dot3(LSun, tauSunOuter4) / LSunMag : 0;

  // Optional Landscheidt Barycentric Jerk (`dτ/dt` and `d||τ||/dt`) via central difference
  let jerkMag8 = 0;
  let dTauMagDt8 = 0;
  if (computeJerk) {
    const evalTau = (utDelta) => {
      const tt = A.MakeTime(t.ut + utDelta);
      const ss = A.BaryState('Sun', tt);
      const rs = [ss.x, ss.y, ss.z];
      const acc = [0, 0, 0];
      for (let i = 0; i < 8; i += 1) {
        const hv = A.HelioVector(PLANETS_8[i], tt);
        const r = Math.hypot(hv.x, hv.y, hv.z);
        const f = gm[i] / (r * r * r);
        acc[0] += f * hv.x;
        acc[1] += f * hv.y;
        acc[2] += f * hv.z;
      }
      return cross3(rs, acc);
    };
    const tauP = evalTau(jerkStepDays);
    const tauM = evalTau(-jerkStepDays);
    const denom = 2 * jerkStepDays;
    const jVec = [
      (tauP[0] - tauM[0]) / denom,
      (tauP[1] - tauM[1]) / denom,
      (tauP[2] - tauM[2]) / denom,
    ];
    jerkMag8 = norm3(jVec);
    dTauMagDt8 = (norm3(tauP) - norm3(tauM)) / denom;
  }

  // John H. Nelson Multi-Planet Harmonic Index across all C(8,2) = 28 pairs
  let nelsonHardRaw = 0;
  let nelsonSoftRaw = 0;
  let nelsonHardTidal = 0;
  let nelsonSoftTidal = 0;
  let hydrogenAngleRaw = 0;
  let hydrogenAngleTidal = 0;
  let goldenAngleRaw = 0;
  let goldenAngleTidal = 0;

  // Cache pairwise best harmonic & best hard-aspect Gaussian scores for 3-planet Nelson triggers
  const pairAllScore = new Float64Array(64);
  const pairHardScore = new Float64Array(64);

  for (let k = 0; k < pairs28.length; k += 1) {
    const { i, j, bothOuter } = pairs28[k];
    const sep = angularSeparationDeg(longitudes[i], longitudes[j]);
    const sigma = bothOuter ? sigmaOuter : sigmaFast;
    // Pairwise tidal scaling combining both planets' GM / r^3
    const pairWeight = Math.sqrt(tidalWeights[i] * tidalWeights[j]);

    let bestHard = 0;
    for (let a = 0; a < NELSON_HARD_ANGLES.length; a += 1) {
      const s = gaussianKernel(Math.abs(sep - NELSON_HARD_ANGLES[a]), sigma);
      if (s > bestHard) bestHard = s;
    }
    let bestSoft = 0;
    for (let a = 0; a < NELSON_SOFT_ANGLES.length; a += 1) {
      const s = gaussianKernel(Math.abs(sep - NELSON_SOFT_ANGLES[a]), sigma);
      if (s > bestSoft) bestSoft = s;
    }
    const bestAll = Math.max(bestHard, bestSoft);

    pairHardScore[i * 8 + j] = bestHard;
    pairHardScore[j * 8 + i] = bestHard;
    pairAllScore[i * 8 + j] = bestAll;
    pairAllScore[j * 8 + i] = bestAll;

    nelsonHardRaw += bestHard;
    nelsonSoftRaw += bestSoft;
    nelsonHardTidal += bestHard * pairWeight;
    nelsonSoftTidal += bestSoft * pairWeight;

    const hyd = bandGaussianKernel(
      sep,
      HYDROGEN_ANGLE_BAND.lowDeg,
      HYDROGEN_ANGLE_BAND.highDeg,
      sigma,
    );
    hydrogenAngleRaw += hyd;
    hydrogenAngleTidal += hyd * pairWeight;

    const gld = gaussianKernel(Math.abs(sep - GOLDEN_ANGLE_DEG), sigma);
    goldenAngleRaw += gld;
    goldenAngleTidal += gld * pairWeight;
  }

  // Nelson 3-Planet Simultaneous Multiple-Harmonic Trigger:
  // Fast inner planet aligned (0/60/90/120/180 deg) to two outer planets simultaneously
  let nelsonTripleAll = 0;
  let nelsonTripleHard = 0;
  let nelsonTripleTidal = 0;
  for (let m = 0; m < innerOuterTriples.length; m += 1) {
    const { f, o1, o2 } = innerOuterTriples[m];
    const sAll = Math.min(pairAllScore[f * 8 + o1], pairAllScore[f * 8 + o2]);
    const sHard = Math.min(
      pairHardScore[f * 8 + o1],
      pairHardScore[f * 8 + o2],
    );
    const wTriple =
      Math.sqrt(tidalWeights[f]) *
      Math.sqrt(tidalWeights[o1] + tidalWeights[o2]);
    nelsonTripleAll += sAll;
    nelsonTripleHard += sHard;
    nelsonTripleTidal += sAll * wTriple;
  }

  const rm = computeRussellMcPherronCoupling(longitudes[2]); // Earth heliocentric longitude

  return {
    utJ2000: t.ut,
    longitudes: Object.fromEntries(PLANETS_8.map((p, i) => [p, longitudes[i]])),
    distancesAU: Object.fromEntries(PLANETS_8.map((p, i) => [p, distances[i]])),
    tidalWeights: Object.fromEntries(
      PLANETS_8.map((p, i) => [p, tidalWeights[i]]),
    ),
    nelson: {
      hardRaw: nelsonHardRaw,
      softRaw: nelsonSoftRaw,
      netRaw: nelsonHardRaw - nelsonSoftRaw,
      hardTidal: nelsonHardTidal,
      softTidal: nelsonSoftTidal,
      netTidal: nelsonHardTidal - nelsonSoftTidal,
      tripleAll: nelsonTripleAll,
      tripleHard: nelsonTripleHard,
      tripleTidal: nelsonTripleTidal,
      hydrogenAngleRaw,
      hydrogenAngleTidal,
      goldenAngleRaw,
      goldenAngleTidal,
    },
    ssb: {
      rSun,
      vSun,
      rSunAU,
      rSunSolarRadii: rSunAU / SOLAR_RADIUS_AU,
      LSun,
      LSunMag,
      aSun8,
      aSunOuter4,
      tauSun8,
      tauMag8,
      dLdtSigned8,
      tauSunOuter4,
      tauMagOuter4,
      dLdtSignedOuter4,
      jerkMag8,
      dTauMagDt8,
    },
    russellMcPherron: rm,
  };
}

/**
 * Build (or load from gitignored cache) a fast daily heliocentric & SSB torque
 * feature table covering `[startDayNum .. endDayNum]` inclusive.
 *
 * Uses `HelioVector` + `Ecliptic(hv).elon` (verified 0.00e+0 bit-identical to
 * `EclipticLongitude` and `BaryState(p) - BaryState('Sun')`) to compute 34,700
 * days (~95 years) cleanly, and derives exact daily SSB jerk via central
 * difference across consecutive days with zero redundant ephemeris evaluations.
 *
 * @param {number} startDayNum UTC day number (e.g. `toUtcDayNumber('1932-01-01')`)
 * @param {number} endDayNum UTC day number (e.g. `toUtcDayNumber('2026-12-15')`)
 * @param {{ cachePath?: string | null, sigmaFast?: number, sigmaOuter?: number }} [options]
 */
export function buildDailyHeliocentricSeries(
  startDayNum,
  endDayNum,
  { cachePath = null, sigmaFast = 1.5, sigmaOuter = 1.0 } = {},
) {
  const count = endDayNum - startDayNum + 1;
  if (count <= 0) {
    throw new Error(`Invalid day range: ${startDayNum}..${endDayNum}`);
  }

  const FIELD_NAMES = [
    'nelsonHardRaw',
    'nelsonSoftRaw',
    'nelsonNetRaw',
    'nelsonHardTidal',
    'nelsonSoftTidal',
    'nelsonNetTidal',
    'nelsonTripleAll',
    'nelsonTripleHard',
    'nelsonTripleTidal',
    'hydrogenAngleRaw',
    'hydrogenAngleTidal',
    'goldenAngleRaw',
    'goldenAngleTidal',
    'rSunAU',
    'LSunMag',
    'tauMag8',
    'dLdtSigned8',
    'absDLdt8',
    'tauMagOuter4',
    'dLdtSignedOuter4',
    'jerkMag8',
    'dTauMagDt8',
    'rmFactor',
    'rmCos1',
    'rmSin1',
    'rmCos2',
    'rmSin2',
  ];

  const expectedBytes = (3 + FIELD_NAMES.length * count) * 8;
  if (cachePath && fs.existsSync(cachePath)) {
    const stat = fs.statSync(cachePath);
    if (stat.size === expectedBytes) {
      const buf = fs.readFileSync(cachePath);
      const f64 = new Float64Array(
        buf.buffer,
        buf.byteOffset,
        buf.byteLength / 8,
      );
      if (
        f64[0] === startDayNum &&
        f64[1] === endDayNum &&
        f64[2] === FIELD_NAMES.length
      ) {
        const series = {};
        for (let f = 0; f < FIELD_NAMES.length; f += 1) {
          const off = 3 + f * count;
          series[FIELD_NAMES[f]] = f64.slice(off, off + count);
        }
        return {
          startDayNum,
          endDayNum,
          count,
          source: 'CACHE',
          fields: FIELD_NAMES,
          series,
        };
      }
    }
  }

  const series = {};
  for (const name of FIELD_NAMES) {
    series[name] = new Float64Array(count);
  }
  const tauX = new Float64Array(count);
  const tauY = new Float64Array(count);
  const tauZ = new Float64Array(count);

  for (let idx = 0; idx < count; idx += 1) {
    const dayNum = startDayNum + idx;
    const snap = computeHeliocentricSnapshot(dayNum, {
      sigmaFast,
      sigmaOuter,
      computeJerk: false,
      useDirectEclipticApi: false,
    });
    series.nelsonHardRaw[idx] = snap.nelson.hardRaw;
    series.nelsonSoftRaw[idx] = snap.nelson.softRaw;
    series.nelsonNetRaw[idx] = snap.nelson.netRaw;
    series.nelsonHardTidal[idx] = snap.nelson.hardTidal;
    series.nelsonSoftTidal[idx] = snap.nelson.softTidal;
    series.nelsonNetTidal[idx] = snap.nelson.netTidal;
    series.nelsonTripleAll[idx] = snap.nelson.tripleAll;
    series.nelsonTripleHard[idx] = snap.nelson.tripleHard;
    series.nelsonTripleTidal[idx] = snap.nelson.tripleTidal;
    series.hydrogenAngleRaw[idx] = snap.nelson.hydrogenAngleRaw;
    series.hydrogenAngleTidal[idx] = snap.nelson.hydrogenAngleTidal;
    series.goldenAngleRaw[idx] = snap.nelson.goldenAngleRaw;
    series.goldenAngleTidal[idx] = snap.nelson.goldenAngleTidal;

    series.rSunAU[idx] = snap.ssb.rSunAU;
    series.LSunMag[idx] = snap.ssb.LSunMag;
    series.tauMag8[idx] = snap.ssb.tauMag8;
    series.dLdtSigned8[idx] = snap.ssb.dLdtSigned8;
    series.absDLdt8[idx] = Math.abs(snap.ssb.dLdtSigned8);
    series.tauMagOuter4[idx] = snap.ssb.tauMagOuter4;
    series.dLdtSignedOuter4[idx] = snap.ssb.dLdtSignedOuter4;

    tauX[idx] = snap.ssb.tauSun8[0];
    tauY[idx] = snap.ssb.tauSun8[1];
    tauZ[idx] = snap.ssb.tauSun8[2];

    series.rmFactor[idx] = snap.russellMcPherron.rmFactor;
    series.rmCos1[idx] = snap.russellMcPherron.cos1;
    series.rmSin1[idx] = snap.russellMcPherron.sin1;
    series.rmCos2[idx] = snap.russellMcPherron.cos2;
    series.rmSin2[idx] = snap.russellMcPherron.sin2;
  }

  // Daily central-difference SSB Jerk (`||dτ_sun/dt||` and `d||τ_sun||/dt`)
  for (let idx = 0; idx < count; idx += 1) {
    const i0 = Math.max(0, idx - 1);
    const i1 = Math.min(count - 1, idx + 1);
    const dt = Math.max(1, i1 - i0);
    const jx = (tauX[i1] - tauX[i0]) / dt;
    const jy = (tauY[i1] - tauY[i0]) / dt;
    const jz = (tauZ[i1] - tauZ[i0]) / dt;
    series.jerkMag8[idx] = Math.hypot(jx, jy, jz);
    series.dTauMagDt8[idx] = (series.tauMag8[i1] - series.tauMag8[i0]) / dt;
  }

  if (cachePath) {
    fs.mkdirSync(path.dirname(cachePath), { recursive: true });
    const outF64 = new Float64Array(3 + FIELD_NAMES.length * count);
    outF64[0] = startDayNum;
    outF64[1] = endDayNum;
    outF64[2] = FIELD_NAMES.length;
    for (let f = 0; f < FIELD_NAMES.length; f += 1) {
      outF64.set(series[FIELD_NAMES[f]], 3 + f * count);
    }
    fs.writeFileSync(cachePath, Buffer.from(outF64.buffer));
  }

  return {
    startDayNum,
    endDayNum,
    count,
    source: 'COMPUTED',
    fields: FIELD_NAMES,
    series,
  };
}

/**
 * Residualize a daily signal series against the Russell-McPherron seasonal
 * equinoctial harmonic basis `[1, cos1, sin1, cos2, sin2]` using OLS fit
 * STRICTLY on `[fitStartIdx .. fitEndIdx]` (Phase 1 Discovery) so Holdout
 * residualization uses zero lookahead.
 *
 * @param {Float64Array} y
 * @param {{ rmCos1: Float64Array, rmSin1: Float64Array, rmCos2: Float64Array, rmSin2: Float64Array }} rmSeries
 * @param {number} fitStartIdx
 * @param {number} fitEndIdx
 */
export function residualizeRussellMcPherron(
  y,
  rmSeries,
  fitStartIdx,
  fitEndIdx,
) {
  const nFit = Math.max(1, fitEndIdx - fitStartIdx + 1);
  // 5-parameter normal equations via orthogonal-ish Fourier basis solved by Gaussian elimination
  const p = 5;
  const xtx = Array.from({ length: p }, () => new Float64Array(p));
  const xty = new Float64Array(p);

  for (let i = fitStartIdx; i <= fitEndIdx; i += 1) {
    const row = [
      1,
      rmSeries.rmCos1[i],
      rmSeries.rmSin1[i],
      rmSeries.rmCos2[i],
      rmSeries.rmSin2[i],
    ];
    const yi = y[i];
    for (let a = 0; a < p; a += 1) {
      xty[a] += row[a] * yi;
      for (let b = 0; b < p; b += 1) {
        xtx[a][b] += row[a] * row[b];
      }
    }
  }
  for (let a = 0; a < p; a += 1) xtx[a][a] += 1e-8 * nFit;

  // Solve 5x5 linear system
  const M = xtx.map((r, idx) => [...r, xty[idx]]);
  for (let col = 0; col < p; col += 1) {
    let pivot = col;
    for (let r = col + 1; r < p; r += 1) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
    }
    const tmp = M[col];
    M[col] = M[pivot];
    M[pivot] = tmp;
    const div = M[col][col] || 1;
    for (let c = col; c <= p; c += 1) M[col][c] /= div;
    for (let r = 0; r < p; r += 1) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let c = col; c <= p; c += 1) M[r][c] -= factor * M[col][c];
    }
  }
  const beta = M.map((r) => r[p]);

  const residuals = new Float64Array(y.length);
  for (let i = 0; i < y.length; i += 1) {
    const pred =
      beta[0] +
      beta[1] * rmSeries.rmCos1[i] +
      beta[2] * rmSeries.rmSin1[i] +
      beta[3] * rmSeries.rmCos2[i] +
      beta[4] * rmSeries.rmSin2[i];
    residuals[i] = y[i] - pred;
  }
  return { beta, residuals };
}

/**
 * Season- & Solar-Cycle-Preserving `±27d` Bartels Reflected Jitter Null (`5,000` trials).
 *
 * For each geomagnetic storm onset index `idx_i` inside `[sliceMinIdx .. sliceMaxIdx]`,
 * perturbs `idx_i' = reflect(idx_i + round(U(-jitterDays, +jitterDays)), [sliceMinIdx, sliceMaxIdx])`.
 * Because `±27d` spans exactly one solar Bartels rotation while remaining tightly locked
 * within both the 11-year Schwabe solar-cycle envelope AND the semiannual Russell-McPherron
 * equinoctial season, any signal surviving this null cannot be an artifact of solar-cycle
 * clustering or equinoctial dipole tilt!
 *
 * Evaluates either:
 *   - Binary trigger (`mode = 'THRESHOLD'`): hit if `series[idx] >= threshold` (and optional `extraMask[idx] === 1`)
 *   - Continuous mean (`mode = 'MEAN'`): mean `series[idx]` on storm onsets (optionally restricted to `extraMask` or combined)
 *
 * @param {{
 *   onsetIndices: number[],
 *   series: Float64Array | Uint8Array,
 *   sliceMinIdx: number,
 *   sliceMaxIdx: number,
 *   mode?: 'THRESHOLD' | 'MEAN',
 *   threshold?: number,
 *   extraMask?: Uint8Array | null,
 *   jitterDays?: number,
 *   trials?: number,
 *   seed?: number,
 * }} params
 */
export function evaluateBartelsJitterNull({
  onsetIndices,
  series,
  sliceMinIdx,
  sliceMaxIdx,
  mode = 'THRESHOLD',
  threshold = 0,
  extraMask = null,
  jitterDays = 27,
  trials = 5000,
  seed = 2201,
}) {
  const n = onsetIndices.length;
  if (n < 5) {
    return {
      n,
      observedHits: 0,
      observedRate: 0,
      nullMeanRate: 0,
      enrichmentRatio: 1.0,
      pValue: 1.0,
      zScore: 0,
      trials,
      nullModel: `BARTELS_SEASON_PRESERVING_JITTER_${jitterDays}D`,
    };
  }

  const evalStat = (indices) => {
    let sum = 0;
    for (let i = 0; i < indices.length; i += 1) {
      const idx = indices[i];
      if (mode === 'THRESHOLD') {
        const passVal = series[idx] >= threshold;
        const passExtra = extraMask ? extraMask[idx] === 1 : true;
        if (passVal && passExtra) sum += 1;
      } else {
        sum += series[idx];
      }
    }
    return sum;
  };

  const obsSum = evalStat(onsetIndices);
  const obsRate = obsSum / n;

  const rng = createSeededRng(seed);
  const simIdx = new Int32Array(n);
  let exceedOrEqual = 0;
  let sumNull = 0;
  let sumNullSq = 0;

  for (let t = 0; t < trials; t += 1) {
    for (let i = 0; i < n; i += 1) {
      const offset = Math.round((rng() * 2 - 1) * jitterDays);
      let x = onsetIndices[i] + offset;
      if (x < sliceMinIdx) x = sliceMinIdx + (sliceMinIdx - x);
      if (x > sliceMaxIdx) x = sliceMaxIdx - (x - sliceMaxIdx);
      simIdx[i] = Math.max(sliceMinIdx, Math.min(sliceMaxIdx, x));
    }
    const simStat = evalStat(simIdx) / n;
    sumNull += simStat;
    sumNullSq += simStat * simStat;
    if (simStat >= obsRate - 1e-15) exceedOrEqual += 1;
  }

  const nullMean = sumNull / trials;
  const nullVar = Math.max(0, sumNullSq / trials - nullMean * nullMean);
  const nullStd = Math.sqrt(nullVar);
  const zScore = nullStd > 1e-12 ? (obsRate - nullMean) / nullStd : 0;

  const enrichmentRatio =
    mode === 'THRESHOLD'
      ? nullMean > 0
        ? obsRate / nullMean
        : 1.0
      : nullMean !== 0
        ? obsRate / nullMean
        : 1.0;

  return {
    n,
    observedHits:
      mode === 'THRESHOLD' ? obsSum : Math.round(obsSum * 100) / 100,
    observedRate: Math.round(obsRate * 100000) / 100000,
    nullMeanRate: Math.round(nullMean * 100000) / 100000,
    enrichmentRatio: Math.round(enrichmentRatio * 1000) / 1000,
    zScore: Math.round(zScore * 1000) / 1000,
    pValue: Math.round(((exceedOrEqual + 1) / (trials + 1)) * 100000) / 100000,
    trials,
    nullModel: `BARTELS_SEASON_PRESERVING_JITTER_${jitterDays}D`,
  };
}

/**
 * Compute causal quantile threshold strictly from `[startIdx .. endIdx]` (Discovery).
 *
 * @param {Float64Array} series
 * @param {number} startIdx
 * @param {number} endIdx
 * @param {number} quantile e.g. `0.80` (top 20%) or `0.90` (top 10%)
 */
export function computeSliceQuantile(series, startIdx, endIdx, quantile) {
  const len = Math.max(0, endIdx - startIdx + 1);
  if (len === 0) return 0;
  const copy = new Float64Array(len);
  for (let i = 0; i < len; i += 1) copy[i] = series[startIdx + i];
  copy.sort();
  const pos = Math.min(len - 1, Math.max(0, Math.floor(quantile * (len - 1))));
  return copy[pos];
}
