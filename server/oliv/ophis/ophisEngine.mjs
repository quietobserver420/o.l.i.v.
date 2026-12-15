/**
 * Engine A — Genuine Ophis v12 Headless Core & Multi-Profile Projection Engine.
 *
 * Source-Fidelity Law:
 *   - Loads the untouched genuine Ophis v12 JavaScript modules and `./lib/`
 *     math/ephemeris/eclipse dependencies from `server/oliv/ophis/vendor/`
 *     via `fs.readFileSync` inside a sterile Node `vm` context.
 *   - Never mutates any v12 numeric constant, rounding rule, `oph_flip`
 *     behavior, or MSRF scoring invariant.
 *   - Supports all 4 canonical operation profiles:
 *       1. `V12_DEFAULT_16`         (O1..O16 genuine v12 defaults)
 *       2. `ORIGINAL_CORE_14_NO_HEP`(O1..O14, removes O15/O16 7.01 HEP; optional minY >= 6d)
 *       3. `RESTRICTED_OP01_08`     (O1..O8 subset from 2025 NFL report)
 *       4. `SANDBOX_314159`         (12 base + 2 Y>120-gated HEP PSYFR Sandbox operators; 0.365 excluded)
 *   - Supports 6-event team `.oph` containers, F1-F8 filters, graceful < 2
 *     X-date handling (`INSUFFICIENT_HISTORY`), strict Protocol Prime
 *     (`OBJECTIVE` vs `SUBJECTIVE`), and Per-Venue Diurnal Day Pre-Normalization.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
export const VENDOR_DIR = path.join(THIS_DIR, 'vendor');
export const MILLIS_PER_DAY = 86_400_000;

export const OPERATION_PROFILES = Object.freeze({
  V12_DEFAULT_16: 'V12_DEFAULT_16',
  ORIGINAL_CORE_14_NO_HEP: 'ORIGINAL_CORE_14_NO_HEP',
  LTE_V7_NATIVE_14: 'LTE_V7_NATIVE_14',
  RESTRICTED_OP01_08: 'RESTRICTED_OP01_08',
  SANDBOX_314159: 'SANDBOX_314159',
});

export const SCORING_SYSTEMS = Object.freeze({
  LTE_V7: 'SCORING_SYSTEM__LTE_V7',
  GTE_V8: 'SCORING_SYSTEM__GTE_V8',
});

export const MINIMUM_REQUIRED_BETA_MATCHES_IF_NO_OTHER_MATCHES = 2;
export const LUNAR_DATE_MATCH_TOLERANCE_IN_DAYS = 1.0;
export const ECLIPSE_DATE_MATCH_TOLERANCE_IN_DAYS = 1.25;

export const TIER_VII_ALPHA_10D_NUMBERS = Object.freeze([
  504, 1008, 1224, 1260, 1512, 2016, 2520,
]);
const TIER_VII_ALPHA_10D_SET = new Set(TIER_VII_ALPHA_10D_NUMBERS);

export const PROTOCOL_PRIME = Object.freeze({
  OBJECTIVE: 'OBJECTIVE',
  SUBJECTIVE: 'SUBJECTIVE',
});

export const VORTEX_TOLERANCE_MODES = Object.freeze({
  V12_LEGACY_IEEE754: 'V12_LEGACY_IEEE754',
  EXACT_INTEGER_TENTHS: 'EXACT_INTEGER_TENTHS',
});

export const OPH_CONTAINER_LAYERS = Object.freeze({
  OBJECTIVE_EVENT: 'OBJECTIVE_EVENT',
  OBJECTIVE_MARKET: 'OBJECTIVE_MARKET',
  SUBJECTIVE_OPERATOR: 'SUBJECTIVE_OPERATOR',
});

export const SMALL_MSRF_LIVE_WIRE_MAX = 45;

export const DIURNAL_CUTOFF_MODES = Object.freeze({
  CIVIL_MIDNIGHT: 'CIVIL_MIDNIGHT',
  MINUS_3H: 'MINUS_3H',
  MINUS_1_5H: 'MINUS_1_5H',
  TRUE_SUNSET: 'TRUE_SUNSET',
});

/**
 * Exact genuine v12 `roundNumberToPrecision` (`ophis_utils.js:999`):
 * `Math.round((value + Number.EPSILON) * 10^precision) / 10^precision`.
 *
 * @param {number} value
 * @param {number} precision
 * @returns {number}
 */
export function roundNumberToPrecision(value, precision) {
  const factor = 10 ** precision;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export const STANDARD_6_EVENT_NAMES = Object.freeze([
  'All Wins',
  'All Loses',
  'All Home Wins',
  'All Home Loses',
  'All Away Wins',
  'All Away Loses',
]);

const VENDOR_LIB_ORDER = Object.freeze([
  'lib/math.js.v12',
  'lib/moment-with-locales.min.js.v12',
  'lib/moment-timezone-with-data.js.v12',
  'lib/lunarphase-js.js.v12',
  'lib/luxon.min.js.v12',
  'lib/astronomy.browser.min.js.v12',
  'lib/meuusjs.1.0.3.min.js.v12',
  'lib/meeus-easy.js.v12',
  'lib/suncalc.js.v12',
  'lib/tz_lookup_oss.js.v12',
  'lib/lunar_eclipses_processed.js.v12',
  'lib/solar_eclipses_processed.js.v12',
]);

const VENDOR_SRC_ORDER = Object.freeze([
  'ophis_logging.js.v12',
  'ophis_utils.js.v12',
  'ophis_config.js.v12',
  'ophis_dependencies.js.v12',
  'ophis_view__strings.js.v12',
  'ophis_model__params.js.v12',
  'ophis_model__validation.js.v12',
  'ophis_model__operations.js.v12',
  'ophis_model__sorting.js.v12',
  'ophis_unit_tests.js.v12',
]);

/**
 * Create a fresh sterile Node `vm` context loaded with the untouched genuine
 * Ophis v12 calculation modules and `./lib/` ephemeris dependencies.
 *
 * @param {string} [vendorDir]
 * @returns {vm.Context}
 */
export function createOphisV12Context(vendorDir = VENDOR_DIR) {
  const quietConsole = {
    log: () => {},
    info: () => {},
    warn: () => {},
    error: () => {},
  };

  const sandbox = {
    console: quietConsole,
    setTimeout,
    clearTimeout,
    document: {
      createElement: () => ({ innerHTML: '', textContent: '', innerText: '' }),
      getElementById: () => null,
    },
    location: { search: '' },
    navigator: { userAgent: 'oliv-headless-node' },
    localStorage: { getItem: () => null, setItem: () => {} },
    printWarning: () => {},
    printError: () => {},
    showToast: () => {},
    isRunningHeadless: () => true,
  };

  const ctx = vm.createContext(sandbox);
  ctx.window = ctx;
  ctx.self = ctx;

  for (const rel of [...VENDOR_LIB_ORDER, ...VENDOR_SRC_ORDER]) {
    const absPath = path.join(vendorDir, rel);
    if (!fs.existsSync(absPath)) {
      throw new Error(`Missing genuine Ophis v12 vendor module: ${absPath}`);
    }
    const source = fs.readFileSync(absPath, 'utf8');
    vm.runInContext(source, ctx, { filename: rel.replace(/\.v12$/, '') });
  }

  ctx.appState = {
    globalOptions: { local_time_offset_in_millis: 0 },
    fileInputValidationMode: ctx.FILE_INPUT_VALIDATION_MODE__LOOSE,
    headless: true,
  };

  return ctx;
}

let cachedContext = null;

/**
 * Return the cached sterile genuine Ophis v12 VM context.
 *
 * @returns {vm.Context}
 */
export function getOphisV12Context() {
  if (!cachedContext) {
    cachedContext = createOphisV12Context();
  }
  return cachedContext;
}

/**
 * Run the untouched genuine `ophis_unit_tests.js` `runUnitTests` suite.
 *
 * @returns {{ passed: boolean, errors: string[] }}
 */
export function runGenuineV12UnitTests() {
  const ctx = getOphisV12Context();
  const errors = [];
  ctx.runUnitTests(errors);
  return {
    passed: errors.length === 0,
    errors: [...errors],
  };
}

/**
 * Return verified genuine Ophis v12 constants and MSRF tables directly from the VM.
 */
export function getV12RuntimeConstants() {
  const ctx = getOphisV12Context();
  return Object.freeze({
    APP_VERSION: ctx.APP_VERSION,
    OPH_PI: ctx.OPH_PI,
    OPH_PHI: ctx.OPH_PHI,
    PHI_RAW: ctx.PHI_RAW,
    OPH_CRV: ctx.OPH_CRV,
    OPH_HEP: ctx.OPH_HEP,
    HIGHEST_MSRF_NUMBER: ctx.HIGHEST_MSRF_NUMBER,
    VORTEX_FILTER_MATCH_TOLERANCE: ctx.VORTEX_FILTER_MATCH_TOLERANCE,
    SYNODIC_MONTH: ctx.SYNODIC_MONTH,
    MINIMUM_REQUIRED_BETA_MATCHES_IF_NO_OTHER_MATCHES:
      ctx.MINIMUM_REQUIRED_BETA_MATCHES_IF_NO_OTHER_MATCHES,
    LUNAR_DATE_MATCH_TOLERANCE_IN_DAYS: ctx.LUNAR_DATE_MATCH_TOLERANCE_IN_DAYS,
    ECLIPSE_DATE_MATCH_TOLERANCE_IN_DAYS:
      ctx.ECLIPSE_DATE_MATCH_TOLERANCE_IN_DAYS,
    FEATURE_FLAG__SUNSET__ADD_Z_VALUE_TO_X_DATE_PRIOR_SUNSET:
      ctx.FEATURE_FLAG__SUNSET__ADD_Z_VALUE_TO_X_DATE_PRIOR_SUNSET,
    MSRF_NORMAL_COUNT: ctx.MSRF_FILTER__NORMAL.length,
    MSRF_IMPORTANT_COUNT: ctx.MSRF_FILTER__IMPORTANT.length,
    MSRF_VORTEX_COUNT: ctx.MSRF_FILTER__VORTEX.length,
    MSRF_FINAL_COUNT: ctx.MSRF_FILTER__FINAL.length,
  });
}

/**
 * Genuine v12 `oph_round` and `oph_flip` wrappers.
 */
export function ophRound(value) {
  return getOphisV12Context().oph_round(value);
}

export function ophFlip(value) {
  return getOphisV12Context().oph_flip(value);
}

/**
 * Genuine v12 MSRF lookup (`getMsrfMatch`) wrapper supporting dual Vortex
 * tolerance modes without mutating `vendor/` files:
 *   - `V12_LEGACY_IEEE754` (default): exact genuine `ophis_utils.js:309`
 *     `Math.abs(v - r) <= 0.1` (`9/24` ±0.1 neighbors pass; `15/24` fail due to
 *     IEEE-754 binary float drift such as `|21.7 - 21.8| = 0.10000000000000142`).
 *   - `EXACT_INTEGER_TENTHS`: exact integer-tenths arithmetic
 *     `Math.abs(Math.round(v * 10) - Math.round(r * 10)) <= 1`, recovering all
 *     `24/24` true `±0.1` Vortex boundaries.
 *
 * @param {number} axialRotationCount
 * @param {{ vortexToleranceMode?: string }} [options]
 */
export function matchV12Msrf(
  axialRotationCount,
  { vortexToleranceMode = VORTEX_TOLERANCE_MODES.V12_LEGACY_IEEE754 } = {},
) {
  if (vortexToleranceMode === VORTEX_TOLERANCE_MODES.EXACT_INTEGER_TENTHS) {
    return getFastMsrfMatch(
      axialRotationCount,
      VORTEX_TOLERANCE_MODES.EXACT_INTEGER_TENTHS,
    );
  }
  const m = getOphisV12Context().getMsrfMatch(axialRotationCount);
  if (!m) return null;
  return {
    msrfNumber: m.msrf_number,
    points: m.points,
    category: m.readable_name,
    multiplier: m.readable_name === 'Normal' ? 1.5 : 2.0,
  };
}

/**
 * Audit all 24 `±0.1` neighbors of the 12 genuine Ophis v12 Vortex numbers,
 * contrasting `V12_LEGACY_IEEE754` (`Math.abs(v - r) <= 0.1`) against
 * `EXACT_INTEGER_TENTHS` (`Math.abs(Math.round(v * 10) - Math.round(r * 10)) <= 1`).
 */
export function auditVortexIeee754Neighbors() {
  const ctx = getOphisV12Context();
  const vortexNumbers = [...ctx.MSRF_FILTER__VORTEX];
  const rows = [];
  let legacyMatched = 0;
  let legacyFailed = 0;
  let exactMatched = 0;

  for (const v of vortexNumbers) {
    for (const delta of [-0.1, 0.1]) {
      const neighbor = Math.round((v + delta) * 10) / 10;
      const absDiff = Math.abs(v - neighbor);
      const legacyRes = matchV12Msrf(neighbor, {
        vortexToleranceMode: VORTEX_TOLERANCE_MODES.V12_LEGACY_IEEE754,
      });
      const exactRes = matchV12Msrf(neighbor, {
        vortexToleranceMode: VORTEX_TOLERANCE_MODES.EXACT_INTEGER_TENTHS,
      });
      const legacyIsVortex = Boolean(
        legacyRes &&
        legacyRes.category === 'Vortex' &&
        legacyRes.msrfNumber === v,
      );
      const exactIsVortex = Boolean(
        exactRes && exactRes.category === 'Vortex' && exactRes.msrfNumber === v,
      );
      if (legacyIsVortex) legacyMatched += 1;
      else legacyFailed += 1;
      if (exactIsVortex) exactMatched += 1;

      rows.push({
        vortex: v,
        delta,
        neighbor,
        absDiff,
        legacyIsVortex,
        exactIsVortex,
        legacyOutcome: legacyRes
          ? `${legacyRes.category}:${legacyRes.msrfNumber}`
          : null,
        exactOutcome: exactRes
          ? `${exactRes.category}:${exactRes.msrfNumber}`
          : null,
      });
    }
  }

  return {
    vortexCount: vortexNumbers.length,
    totalNeighbors: rows.length,
    legacyMatched,
    legacyFailed,
    exactMatched,
    exactFailed: rows.length - exactMatched,
    rows,
  };
}

/**
 * Evaluate the Revised Field Guide non-veto **Opposing Small-MSRF (`<= 45`)
 * Live-Wire Caution Tag**:
 *   - Advisory `0.5x` sizing flag whenever the opposing side carries any active
 *     small MSRF number (`<= 45`, e.g., `12, 21, 21.7, 24, 32.6, 36, 40, 42, 43.5`).
 *   - Strictly NON-VETO: NEVER flips or blocks `favoredSide`.
 *
 * @param {{
 *   favoredSide: 'HOME' | 'AWAY' | 'NEUTRAL',
 *   homeMsrfNumbers?: number[],
 *   awayMsrfNumbers?: number[],
 *   maxSmallMsrf?: number,
 * }} params
 */
export function evaluateOpposingSmallMsrfCaution({
  favoredSide = 'NEUTRAL',
  homeMsrfNumbers = [],
  awayMsrfNumbers = [],
  maxSmallMsrf = SMALL_MSRF_LIVE_WIRE_MAX,
} = {}) {
  const opposingRaw =
    favoredSide === 'HOME'
      ? awayMsrfNumbers
      : favoredSide === 'AWAY'
        ? homeMsrfNumbers
        : [];
  const opposingSmallMsrfNumbers = [
    ...new Set(
      (opposingRaw || []).filter(
        (n) => Number.isFinite(n) && n > 0 && n <= maxSmallMsrf,
      ),
    ),
  ].sort((a, b) => a - b);
  const cautionActive = opposingSmallMsrfNumbers.length > 0;
  return {
    favoredSide,
    cautionActive,
    opposingSmallMsrfNumbers,
    recommendedSizeMultiplier: cautionActive ? 0.5 : 1.0,
    isHardVeto: false,
    tag: cautionActive ? 'OPPOSING_SMALL_MSRF_LIVE_WIRE_0_5X' : null,
  };
}

/**
 * Parse YYYY-MM-DD or MM/DD/YYYY into UTC day index (days since 1970-01-01).
 *
 * @param {string | number | Date} input
 * @returns {number}
 */
export function toUtcDayNumber(input) {
  if (typeof input === 'number' && Number.isFinite(input)) {
    return Math.floor(input);
  }
  if (input instanceof Date) {
    return Math.floor(
      Date.UTC(
        input.getUTCFullYear(),
        input.getUTCMonth(),
        input.getUTCDate(),
      ) / MILLIS_PER_DAY,
    );
  }
  const s = String(input || '').trim();
  const iso = /^(-?\d{1,6})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (iso) {
    const year = Number.parseInt(iso[1], 10);
    const month = Number.parseInt(iso[2], 10);
    const day = Number.parseInt(iso[3], 10);
    const d = new Date(Date.UTC(0, month - 1, day));
    d.setUTCFullYear(year);
    return Math.floor(d.getTime() / MILLIS_PER_DAY);
  }
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);
  if (us) {
    const month = Number.parseInt(us[1], 10);
    const day = Number.parseInt(us[2], 10);
    const year = Number.parseInt(us[3], 10);
    return Math.floor(Date.UTC(year, month - 1, day) / MILLIS_PER_DAY);
  }
  throw new Error(`Unrecognized date format: ${input}`);
}

/**
 * Format UTC day number back to `YYYY-MM-DD`.
 *
 * @param {number} dayNumber
 * @returns {string}
 */
export function fromUtcDayNumber(dayNumber) {
  const d = new Date(dayNumber * MILLIS_PER_DAY);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  const yStr =
    y < 0 ? `-${String(-y).padStart(4, '0')}` : String(y).padStart(4, '0');
  return `${yStr}-${m}-${day}`;
}

/**
 * Format ISO date `YYYY-MM-DD` to Ophis v12 `MM/DD/YYYY`.
 *
 * @param {string} isoDate
 * @returns {string}
 */
export function isoToOphisDate(isoDate) {
  const dayNum = toUtcDayNumber(isoDate);
  const iso = fromUtcDayNumber(dayNum);
  const [y, m, d] = iso.split('-');
  return `${m}/${d}/${y}`;
}

/**
 * Build fast-lookup MSRF structures synchronized bit-exact with genuine v12
 * `ophis_utils.js:148-219` (`getMsrfMatch` + `areEqualWithinTolerance`), plus
 * optional `EXACT_INTEGER_TENTHS` Vortex mode recovering all `24/24` ±0.1 boundaries.
 */
function buildFastMsrfLookup() {
  const ctx = getOphisV12Context();
  const normalSet = new Set(ctx.MSRF_FILTER__NORMAL);
  const importantSet = new Set(ctx.MSRF_FILTER__IMPORTANT);
  const vortexList = [...ctx.MSRF_FILTER__VORTEX];
  const vortexTenths = vortexList.map((v) => Math.round(v * 10));
  const vortexTol = ctx.VORTEX_FILTER_MATCH_TOLERANCE;

  return function fastGetMsrfMatch(
    rotationCountZ,
    vortexToleranceMode = VORTEX_TOLERANCE_MODES.V12_LEGACY_IEEE754,
  ) {
    const axialRotationCount = roundNumberToPrecision(rotationCountZ, 1);

    if (vortexToleranceMode === VORTEX_TOLERANCE_MODES.EXACT_INTEGER_TENTHS) {
      const rTenths = Math.round(axialRotationCount * 10);
      for (let i = 0; i < vortexList.length; i += 1) {
        if (Math.abs(vortexTenths[i] - rTenths) <= 1) {
          return {
            msrfNumber: vortexList[i],
            points: 2,
            category: 'Vortex',
            multiplier: 2.0,
          };
        }
      }
    } else {
      // Exact genuine v12 `areEqualWithinTolerance(ithFilterNumber, axialRotationCount, 0.1)`
      for (let i = 0; i < vortexList.length; i += 1) {
        const v = vortexList[i];
        if (Math.abs(v - axialRotationCount) <= vortexTol) {
          return {
            msrfNumber: v,
            points: 2,
            category: 'Vortex',
            multiplier: 2.0,
          };
        }
      }
    }

    // Jason's exact `.endsWith(".5") -> null` midpoint veto (`ophis_utils.js:203`)
    const asStr = `${axialRotationCount}`;
    if (asStr.endsWith('.5')) {
      return null;
    }

    const rounded = Math.round(axialRotationCount);
    if (importantSet.has(rounded)) {
      return {
        msrfNumber: rounded,
        points: 2,
        category: 'Important',
        multiplier: 2.0,
      };
    }
    if (normalSet.has(rounded)) {
      return {
        msrfNumber: rounded,
        points: 1,
        category: 'Normal',
        multiplier: 1.5,
      };
    }
    return null;
  };
}

let fastMsrfMatcher = null;

function getFastMsrfMatch(
  rotationCountZ,
  vortexToleranceMode = VORTEX_TOLERANCE_MODES.V12_LEGACY_IEEE754,
) {
  if (!fastMsrfMatcher) {
    fastMsrfMatcher = buildFastMsrfLookup();
  }
  return fastMsrfMatcher(rotationCountZ, vortexToleranceMode);
}

/**
 * Exact genuine v12 `oph_flip` pure implementation (100% equivalent to `ophis_utils.js`).
 */
function fastOphFlip(value) {
  let s = `${value}`;
  const dotIdx = s.indexOf('.');
  s = s.replace('.', '');
  const reversed = s.split('').reverse();
  if (dotIdx > 0) {
    reversed.splice(dotIdx, 0, '.');
  }
  return Number(reversed.join(''));
}

/**
 * Exact MSRF multi-hit scoring invariant (mirrors `scoreZDates` + `sumUpMsrfMatchSubscore`
 * in genuine `ophis_model__operations.js`):
 *   - Under `SCORING_SYSTEM__GTE_V8` (default):
 *       * Among all MSRF matches on a Z-date, 1 match from the highest multiplier tier
 *         (`Important/Vortex = 2.0x`, `Normal = 1.5x`) is consumed as the multiplier.
 *       * All remaining MSRF matches add their base point weight (`Normal = 1.0`,
 *         `Important/Vortex = 2.0`) to `opSubscore` BEFORE multiplying.
 *       * `TotalScore = roundNumberToPrecision((opSubscore + sum(remainingMsrfPoints)) * maxMultiplier, 2)`.
 *   - Under `SCORING_SYSTEM__LTE_V7`:
 *       * Additive MSRF points ONLY (`multiplier = 1.0`, NO multiplier consumed).
 *       * Every MSRF match adds its base point weight (`Normal = 1.0`, `Important/Vortex = 2.0`).
 *       * `TotalScore = roundNumberToPrecision(opSubscore + sum(allMsrfPoints), 2)`.
 *
 * @param {number} opSubscore
 * @param {Array<{ msrfNumber: number, points: number, category: string, multiplier: number }>} msrfMatches
 * @param {{ scoringSystem?: string }} [options]
 * @returns {{ totalScore: number, baseScorePreMultiply: number, msrfSubscore: number, multiplier: number, scoringSystem: string }}
 */
export function computeV12TotalScore(
  opSubscore,
  msrfMatches,
  { scoringSystem = SCORING_SYSTEMS.GTE_V8 } = {},
) {
  if (scoringSystem === SCORING_SYSTEMS.LTE_V7) {
    let msrfSubscore = 0;
    for (let i = 0; i < msrfMatches.length; i += 1) {
      msrfSubscore += msrfMatches[i].points;
    }
    const baseScorePreMultiply = opSubscore + msrfSubscore;
    const totalScore = roundNumberToPrecision(baseScorePreMultiply, 2);
    return {
      totalScore,
      baseScorePreMultiply,
      msrfSubscore,
      multiplier: 1.0,
      scoringSystem,
    };
  }

  let maxMultiplier = 1.0;
  for (let i = 0; i < msrfMatches.length; i += 1) {
    if (msrfMatches[i].multiplier > maxMultiplier) {
      maxMultiplier = msrfMatches[i].multiplier;
    }
  }

  let consumed = false;
  let msrfSubscore = 0;
  for (let i = 0; i < msrfMatches.length; i += 1) {
    const m = msrfMatches[i];
    if (!consumed && m.multiplier === maxMultiplier && maxMultiplier > 1.0) {
      consumed = true;
    } else {
      msrfSubscore += m.points;
    }
  }

  const baseScorePreMultiply = opSubscore + msrfSubscore;
  const totalScore = roundNumberToPrecision(
    baseScorePreMultiply * maxMultiplier,
    2,
  );
  return {
    totalScore,
    baseScorePreMultiply,
    msrfSubscore,
    multiplier: maxMultiplier,
    scoringSystem,
  };
}

/**
 * Build operation definitions for each of the 4 supported Stage 2.0 profiles.
 *
 * Note on `SANDBOX_314159`:
 *   Uses Pi = 3.14159, Phi = 1.618, e = 2.718, HEP = 7.01 (1.38*1.618*3.14 = 7.01)
 *   strictly gated to `Y > 120` days, and explicitly excludes `0.365` per the
 *   Squeeze Test BTC post-mortem.
 *
 * @param {string} profileName
 * @returns {Array<{
 *   id: string,
 *   equation: string,
 *   anchor: 'X1' | 'X2',
 *   weight: number,
 *   minY?: number,
 *   compute: (Y: number) => number,
 * }>}
 */
export function getOperationProfileSpecs(
  profileName = OPERATION_PROFILES.V12_DEFAULT_16,
) {
  const ctx = getOphisV12Context();
  const PI = ctx.OPH_PI; // 3.14
  const PHI = ctx.OPH_PHI; // 1.618
  const CRV = ctx.OPH_CRV; // 5.08
  const HEP = ctx.OPH_HEP; // 7.01

  const V12_ALL_16 = [
    {
      id: 'O1',
      equation: 'X2+oph_round(Y)',
      anchor: 'X2',
      weight: 1.0,
      compute: (Y) => Math.round(Y),
    },
    {
      id: 'O2',
      equation: 'X2+oph_flip(oph_round(Y))',
      anchor: 'X2',
      weight: 1.0,
      compute: (Y) => fastOphFlip(Math.round(Y)),
    },
    {
      id: 'O3',
      equation: 'X2+Y/OPH_CRV',
      anchor: 'X2',
      weight: 0.5,
      compute: (Y) => Y / CRV,
    },
    {
      id: 'O4',
      equation: 'X1+(Y/2.0)xOPH_PI',
      anchor: 'X1',
      weight: 0.5,
      compute: (Y) => (Y / 2.0) * PI,
    },
    {
      id: 'O5',
      equation: 'X2+Y/OPH_PHI',
      anchor: 'X2',
      weight: 1.0,
      compute: (Y) => Y / PHI,
    },
    {
      id: 'O6',
      equation: 'X2+(Y/2.0)xOPH_PHI',
      anchor: 'X2',
      weight: 1.0,
      compute: (Y) => (Y / 2.0) * PHI,
    },
    {
      id: 'O7',
      equation: 'X1+(Y/2.0)xOPH_CRV',
      anchor: 'X1',
      weight: 0.5,
      compute: (Y) => (Y / 2.0) * CRV,
    },
    {
      id: 'O8',
      equation: 'X2+(Y/2.0)xOPH_PI',
      anchor: 'X2',
      weight: 0.5,
      compute: (Y) => (Y / 2.0) * PI,
    },
    {
      id: 'O9',
      equation: 'X2+YxOPH_PHI',
      anchor: 'X2',
      weight: 1.0,
      compute: (Y) => Y * PHI,
    },
    {
      id: 'O10',
      equation: 'X1+YxOPH_PI',
      anchor: 'X1',
      weight: 1.0,
      compute: (Y) => Y * PI,
    },
    {
      id: 'O11',
      equation: 'X2+(Y/2.0)xOPH_CRV',
      anchor: 'X2',
      weight: 0.5,
      compute: (Y) => (Y / 2.0) * CRV,
    },
    {
      id: 'O12',
      equation: 'X2+YxOPH_PI',
      anchor: 'X2',
      weight: 0.5,
      compute: (Y) => Y * PI,
    },
    {
      id: 'O13',
      equation: 'X1+YxOPH_CRV',
      anchor: 'X1',
      weight: 0.5,
      compute: (Y) => Y * CRV,
    },
    {
      id: 'O14',
      equation: 'X2+YxOPH_CRV',
      anchor: 'X2',
      weight: 0.5,
      compute: (Y) => Y * CRV,
    },
    {
      id: 'O15',
      equation: 'X1+YxOPH_HEP',
      anchor: 'X1',
      weight: 1.0,
      compute: (Y) => Y * HEP,
    },
    {
      id: 'O16',
      equation: 'X2+YxOPH_HEP',
      anchor: 'X2',
      weight: 1.0,
      compute: (Y) => Y * HEP,
    },
  ];

  if (profileName === OPERATION_PROFILES.V12_DEFAULT_16) {
    return V12_ALL_16;
  }
  if (profileName === OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP) {
    return V12_ALL_16.slice(0, 14);
  }
  if (profileName === OPERATION_PROFILES.LTE_V7_NATIVE_14) {
    // Genuine cloneDefaultOperationsForAppVersionLte7(): 14 enabled operations
    // with O6 (`X2+(Y/2.0)xOPH_PHI`) and O10 (`X1+YxOPH_PI`) at Beta 0.5 weight
    return V12_ALL_16.slice(0, 14).map((op) =>
      op.id === 'O6' || op.id === 'O10' ? { ...op, weight: 0.5 } : op,
    );
  }
  if (profileName === OPERATION_PROFILES.RESTRICTED_OP01_08) {
    return V12_ALL_16.slice(0, 8);
  }
  if (profileName === OPERATION_PROFILES.SANDBOX_314159) {
    const PI_SB = 3.14159;
    const E_SB = 2.718;
    const HEP_SB = 7.01; // 1.38 * 1.618 * 3.14 = 7.0111 -> 7.01, strictly gated Y > 120
    return [
      {
        id: 'SB01',
        equation: 'X1+3.14159*Y',
        anchor: 'X1',
        weight: 1.0,
        compute: (Y) => Y * PI_SB,
      },
      {
        id: 'SB02',
        equation: 'X2+3.14159*Y',
        anchor: 'X2',
        weight: 1.0,
        compute: (Y) => Y * PI_SB,
      },
      {
        id: 'SB03_HEP_GT120',
        equation: 'X1+7.01*Y (Y>120)',
        anchor: 'X1',
        weight: 1.0,
        minYExclusive: 120,
        compute: (Y) => Y * HEP_SB,
      },
      {
        id: 'SB04_HEP_GT120',
        equation: 'X2+7.01*Y (Y>120)',
        anchor: 'X2',
        weight: 1.0,
        minYExclusive: 120,
        compute: (Y) => Y * HEP_SB,
      },
      {
        id: 'SB05',
        equation: 'X1+2.718*Y',
        anchor: 'X1',
        weight: 1.0,
        compute: (Y) => Y * E_SB,
      },
      {
        id: 'SB06',
        equation: 'X2+2.718*Y',
        anchor: 'X2',
        weight: 1.0,
        compute: (Y) => Y * E_SB,
      },
      {
        id: 'SB07',
        equation: 'X1+1.38*Y',
        anchor: 'X1',
        weight: 1.0,
        compute: (Y) => Y * 1.38,
      },
      {
        id: 'SB08',
        equation: 'X2+1.38*Y',
        anchor: 'X2',
        weight: 1.0,
        compute: (Y) => Y * 1.38,
      },
      {
        id: 'SB09',
        equation: 'X1+5.52*Y',
        anchor: 'X1',
        weight: 1.0,
        compute: (Y) => Y * 5.52,
      },
      {
        id: 'SB10',
        equation: 'X2+5.52*Y',
        anchor: 'X2',
        weight: 1.0,
        compute: (Y) => Y * 5.52,
      },
      {
        id: 'SB11',
        equation: 'X1+(Y/2)*5.52',
        anchor: 'X1',
        weight: 1.0,
        compute: (Y) => (Y / 2.0) * 5.52,
      },
      {
        id: 'SB12',
        equation: 'X1+2.178*Y',
        anchor: 'X1',
        weight: 1.0,
        compute: (Y) => Y * 2.178,
      },
      {
        id: 'SB13',
        equation: 'X2+2.178*Y',
        anchor: 'X2',
        weight: 1.0,
        compute: (Y) => Y * 2.178,
      },
      {
        id: 'SB14',
        equation: 'X2+0.360*Y',
        anchor: 'X2',
        weight: 1.0,
        compute: (Y) => Y * 0.36,
      },
    ];
  }
  throw new Error(`Unknown Ophis operation profile: ${profileName}`);
}

/**
 * Execute directly inside the genuine Ophis v12 VM (`ctx.runOphisOnEvent`).
 * Use this for authoritative source-fidelity verification, `.oph` runs, and
 * `EVENT_SCOPE__HH_MM` sunset-bounded projections.
 *
 * @param {{
 *   dates: string[],
 *   times?: string[],
 *   scope?: 'DAYS' | 'HH_MM',
 *   lat?: number,
 *   lon?: number,
 *   profile?: string,
 *   filters?: {
 *     f1BeforeLastX?: boolean,
 *     f2OnLastX?: boolean,
 *     f3BeforeCurrent?: boolean,
 *     f4OnCurrent?: boolean,
 *     f5MaxDays?: number | null,
 *     f6MinHits?: number | null,
 *     f7MinScore?: number | null,
 *     f8MsrfRequired?: boolean,
 *   },
 *   currentDate?: string,
 *   protocolPrime?: 'OBJECTIVE' | 'SUBJECTIVE',
 *   operatorExecutionDate?: string,
 * }} params
 */
export function runGenuineOphisV12({
  dates = [],
  times = [],
  scope = 'DAYS',
  lat = 0,
  lon = 0,
  profile = OPERATION_PROFILES.V12_DEFAULT_16,
  scoringSystem = SCORING_SYSTEMS.GTE_V8,
  addZValueToPriorSunset = false,
  enforceMinBetaMatches = false,
  filters = {},
  currentDate = null,
  protocolPrime = PROTOCOL_PRIME.OBJECTIVE,
  operatorExecutionDate = null,
} = {}) {
  const ctx = getOphisV12Context();
  const effectiveDates = applyProtocolPrimeDates(dates, {
    protocolPrime,
    operatorExecutionDate,
  });

  if (effectiveDates.length < 2) {
    return {
      status: 'INSUFFICIENT_HISTORY',
      profile,
      scoringSystem,
      protocolPrime,
      xDateCount: effectiveDates.length,
      errors: [],
      zDates: {},
      processed: [],
      scoreForDate: () => 0,
    };
  }

  let operations = ctx.cloneDefaultOperationsForAppVersionGte10();
  if (profile === OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP) {
    operations[14].enabled = false;
    operations[15].enabled = false;
  } else if (profile === OPERATION_PROFILES.LTE_V7_NATIVE_14) {
    operations = ctx.cloneDefaultOperationsForAppVersionLte7();
    operations[14].enabled = false;
  } else if (profile === OPERATION_PROFILES.RESTRICTED_OP01_08) {
    for (let i = 8; i < operations.length; i += 1) {
      operations[i].enabled = false;
    }
  } else if (profile === OPERATION_PROFILES.SANDBOX_314159) {
    return runOphisProjection({
      dates,
      profile,
      scoringSystem,
      enforceMinBetaMatches,
      filters,
      currentDate,
      protocolPrime,
      operatorExecutionDate,
    });
  }

  const eventScope =
    scope === 'HH_MM' ? ctx.EVENT_SCOPE__HH_MM : ctx.EVENT_SCOPE__DAYS;

  const xDates = effectiveDates.map((d, idx) =>
    ctx.newXDate(
      isoToOphisDate(d),
      scope === 'HH_MM' ? times[idx] || '12:00' : '00:00',
    ),
  );

  const vmScoringSystem =
    scoringSystem === SCORING_SYSTEMS.LTE_V7
      ? ctx.SCORING_SYSTEM__LTE_V7
      : ctx.SCORING_SYSTEM__GTE_V8;

  const isoEvent = {
    name: `oliv_${profile}`,
    scope: eventScope,
    lat,
    long: lon,
    scoring_system: vmScoringSystem,
    operations,
    x_dates: xDates,
    z_date_sort_type: ctx.Z_DATE_SORT_TYPE__SCORE,
    day_scope_start_time_in_millis: 0,
    SERIALIZED_FIELD__ISO_EVENT_FILTER_BEFORE_LAST_X_DATE: Boolean(
      filters.f1BeforeLastX,
    ),
    SERIALIZED_FIELD__ISO_EVENT_FILTER_ON_LAST_X_DATE: Boolean(
      filters.f2OnLastX,
    ),
    SERIALIZED_FIELD__ISO_EVENT_FILTER_BEFORE_CURRENT_DATE: Boolean(
      filters.f3BeforeCurrent,
    ),
    SERIALIZED_FIELD__ISO_EVENT_FILTER_ON_CURRENT_DATE: Boolean(
      filters.f4OnCurrent,
    ),
    SERIALIZED_FIELD__ISO_EVENT_FILTER_BEYOND_MAX_DAYS:
      filters.f5MaxDays != null && filters.f5MaxDays !== false,
    SERIALIZED_FIELD__ISO_EVENT_FILTER_BEYOND_MAX_DAYS__VALUE:
      typeof filters.f5MaxDays === 'number'
        ? filters.f5MaxDays
        : ctx.HIGHEST_MSRF_NUMBER,
    SERIALIZED_FIELD__ISO_EVENT_FILTER_MIN_HIT_COUNT:
      typeof filters.f6MinHits === 'number',
    SERIALIZED_FIELD__ISO_EVENT_FILTER_MIN_HIT_COUNT__VALUE:
      typeof filters.f6MinHits === 'number' ? filters.f6MinHits : 2,
    SERIALIZED_FIELD__ISO_EVENT_FILTER_MIN_SCORE:
      typeof filters.f7MinScore === 'number',
    SERIALIZED_FIELD__ISO_EVENT_FILTER_MIN_SCORE__VALUE:
      typeof filters.f7MinScore === 'number' ? filters.f7MinScore : 1,
    SERIALIZED_FIELD__ISO_EVENT_FILTER_MSRF_MATCH: Boolean(
      filters.f8MsrfRequired,
    ),
  };

  const prevOffset = ctx.appState.globalOptions.local_time_offset_in_millis;
  const prevPriorSunsetFlag =
    ctx.FEATURE_FLAG__SUNSET__ADD_Z_VALUE_TO_X_DATE_PRIOR_SUNSET;
  if (currentDate) {
    const targetMillis = toUtcDayNumber(currentDate) * MILLIS_PER_DAY;
    ctx.appState.globalOptions.local_time_offset_in_millis =
      targetMillis - Date.now();
  }
  ctx.FEATURE_FLAG__SUNSET__ADD_Z_VALUE_TO_X_DATE_PRIOR_SUNSET = Boolean(
    addZValueToPriorSunset,
  );

  let res;
  try {
    res = ctx.runOphisOnEvent(isoEvent);
  } finally {
    ctx.appState.globalOptions.local_time_offset_in_millis = prevOffset;
    ctx.FEATURE_FLAG__SUNSET__ADD_Z_VALUE_TO_X_DATE_PRIOR_SUNSET =
      prevPriorSunsetFlag;
  }

  const minBetaRequired = ctx.MINIMUM_REQUIRED_BETA_MATCHES_IF_NO_OTHER_MATCHES;
  const zDates = {};
  for (const key of Object.keys(res.z_structs)) {
    const z = res.z_structs[key];
    const isoDate =
      scope === 'HH_MM'
        ? z.z_date_readable_start_no_html
        : fromUtcDayNumber(Math.floor(Number(key) / MILLIS_PER_DAY));
    let alphaHits = 0;
    let betaHits = 0;
    for (let i = 0; i < z.operation_match_structs.length; i += 1) {
      const w = z.operation_match_structs[i].points ?? 0;
      if (w >= 1.0) alphaHits += 1;
      else betaHits += 1;
    }
    const msrfNumbers = Array.from(z.msrf_match_structs, (m) => m.msrf_number);
    const tierVIIApexNumbers = msrfNumbers.filter((n) =>
      TIER_VII_ALPHA_10D_SET.has(n),
    );
    const smallMsrfNumbers = msrfNumbers.filter(
      (n) => n <= SMALL_MSRF_LIVE_WIRE_MAX,
    );
    const betaSuppressed =
      enforceMinBetaMatches &&
      alphaHits === 0 &&
      msrfNumbers.length === 0 &&
      betaHits < minBetaRequired;

    const dayNumber = Math.floor(Number(key) / MILLIS_PER_DAY);
    zDates[isoDate] = {
      date: isoDate,
      dayNumber,
      utcMillis: Number(key),
      opHits: z.operation_hit_count,
      alphaHits,
      betaHits,
      betaSuppressed,
      msrfHits: z.msrf_match_structs.length,
      hitCount: z.hit_count,
      opScore: z.operation_score,
      baseScorePreMultiply: z.base_score_pre_multiply,
      score: betaSuppressed ? 0 : z.score,
      scoringSystem: vmScoringSystem,
      hasTierVIIApex: tierVIIApexNumbers.length > 0,
      tierVIIApexNumbers,
      hasSmallMsrfLiveWire: smallMsrfNumbers.length > 0,
      smallMsrfNumbers,
      msrfNumbers,
      msrfMatches: Array.from(z.msrf_match_structs, (m) => ({
        msrfNumber: m.msrf_number,
        category: m.readable_name,
        points: m.points,
        multiplier:
          vmScoringSystem === SCORING_SYSTEMS.LTE_V7
            ? 1.0
            : m.readable_name === 'Normal'
              ? 1.5
              : 2.0,
        rotationCountZ: m.operation_result.rotation_count_z,
        operationOrdinal: m.operation_result.operation_ordinal,
      })),
    };
  }

  const processed = (res.processed_z_dates || [])
    .map((key) => {
      const z = res.z_structs[key];
      const isoDate =
        scope === 'HH_MM'
          ? z.z_date_readable_start_no_html
          : fromUtcDayNumber(Math.floor(Number(key) / MILLIS_PER_DAY));
      return zDates[isoDate];
    })
    .filter((entry) => entry && !entry.betaSuppressed);

  return {
    status: res.errors.length > 0 ? 'ERROR' : 'OK',
    profile,
    scoringSystem: vmScoringSystem,
    vortexToleranceMode: VORTEX_TOLERANCE_MODES.V12_LEGACY_IEEE754,
    addZValueToPriorSunset: Boolean(addZValueToPriorSunset),
    protocolPrime,
    xDateCount: effectiveDates.length,
    errors: [...res.errors],
    zDates,
    processed,
    scoreForDate: (iso) => zDates[iso]?.score ?? 0,
  };
}

/**
 * Enforce strict Protocol Prime separation on X-date arrays:
 *   - `OBJECTIVE`: forbids injecting an operator execution timestamp.
 *   - `SUBJECTIVE`: appends `operatorExecutionDate` as `X_last`.
 *
 * @param {Array<string | number>} dates
 * @param {{ protocolPrime?: string, operatorExecutionDate?: string | number | null }} options
 * @returns {string[]}
 */
export function applyProtocolPrimeDates(
  dates,
  {
    protocolPrime = PROTOCOL_PRIME.OBJECTIVE,
    operatorExecutionDate = null,
  } = {},
) {
  if (
    protocolPrime === PROTOCOL_PRIME.OBJECTIVE &&
    operatorExecutionDate !== null &&
    operatorExecutionDate !== undefined
  ) {
    throw new Error(
      'Protocol Prime Violation: OBJECTIVE mode forbids operatorExecutionDate injection',
    );
  }
  const daySet = new Set();
  for (const d of dates || []) {
    daySet.add(toUtcDayNumber(d));
  }
  if (
    protocolPrime === PROTOCOL_PRIME.SUBJECTIVE &&
    operatorExecutionDate !== null &&
    operatorExecutionDate !== undefined
  ) {
    daySet.add(toUtcDayNumber(operatorExecutionDate));
  }
  return [...daySet].sort((a, b) => a - b).map(fromUtcDayNumber);
}

/**
 * High-speed deterministic DAYS-scope projection engine verified 100% bit-exact
 * against genuine Ophis v12 `runOphisOnEvent`:
 *   1. Raw millisecond projection BEFORE rounding (`anchorMs + zVal * MILLIS_PER_DAY`).
 *   2. Exact genuine v12 2-decimal time rounding (`DECIMAL_PRECISION__TIME = 2`)
 *      followed by 1-decimal axial rotation rounding (`DECIMAL_PRECISION__AXIAL_ROTATIONS = 1`)
 *      using `roundNumberToPrecision(v, p) = Math.round((v + Number.EPSILON) * 10^p) / 10^p`.
 *   3. Vortex `±0.1` priority before integer MSRF (with dual `V12_LEGACY_IEEE754`
 *      default parity vs `EXACT_INTEGER_TENTHS` opt-in mode).
 *   4. Jason's `.endsWith(".5") -> null` midpoint veto (`ophis_utils.js:203`).
 *   5. Exact highest-tier-consumed-as-multiplier + remaining-added multi-hit scoring.
 *
 * @param {{
 *   dates: Array<string | number>,
 *   profile?: string,
 *   scoringSystem?: string,
 *   vortexToleranceMode?: string,
 *   enforceMinBetaMatches?: boolean,
 *   minYDays?: number,
 *   filters?: {
 *     f1BeforeLastX?: boolean,
 *     f2OnLastX?: boolean,
 *     f3BeforeCurrent?: boolean,
 *     f4OnCurrent?: boolean,
 *     f5MaxDays?: number | null,
 *     f6MinHits?: number | null,
 *     f7MinScore?: number | null,
 *     f8MsrfRequired?: boolean,
 *   },
 *   currentDate?: string | number | null,
 *   protocolPrime?: 'OBJECTIVE' | 'SUBJECTIVE',
 *   operatorExecutionDate?: string | number | null,
 *   targetDayNumbers?: Set<number> | number[] | null,
 * }} options
 */
export function runOphisProjection({
  dates = [],
  profile = OPERATION_PROFILES.V12_DEFAULT_16,
  scoringSystem = SCORING_SYSTEMS.GTE_V8,
  vortexToleranceMode = VORTEX_TOLERANCE_MODES.V12_LEGACY_IEEE754,
  enforceMinBetaMatches = false,
  minYDays = 1,
  filters = {},
  currentDate = null,
  protocolPrime = PROTOCOL_PRIME.OBJECTIVE,
  operatorExecutionDate = null,
  targetDayNumbers = null,
} = {}) {
  const effectiveIso = applyProtocolPrimeDates(dates, {
    protocolPrime,
    operatorExecutionDate,
  });

  if (effectiveIso.length < 2) {
    return {
      status: 'INSUFFICIENT_HISTORY',
      profile,
      scoringSystem,
      vortexToleranceMode,
      protocolPrime,
      xDateCount: effectiveIso.length,
      zDates: {},
      processed: [],
      scoreForDate: () => 0,
    };
  }

  const dayNums = effectiveIso.map(toUtcDayNumber);
  const ops = getOperationProfileSpecs(profile);
  const maxRotY = 36500;
  const maxRotZ = 36500;
  const targetSet =
    targetDayNumbers instanceof Set
      ? targetDayNumbers
      : Array.isArray(targetDayNumbers)
        ? new Set(targetDayNumbers.map(toUtcDayNumber))
        : null;

  const buckets = new Map();

  for (let i = 1; i < dayNums.length; i += 1) {
    const x2Day = dayNums[i];
    const x2Ms = x2Day * MILLIS_PER_DAY;
    for (let k = 0; k < i; k += 1) {
      const x1Day = dayNums[k];
      const rawY = x2Day - x1Day;
      if (rawY < minYDays) continue;
      const Y = rawY > maxRotY ? maxRotY : rawY;
      const x1Ms = x1Day * MILLIS_PER_DAY;

      for (let opIdx = 0; opIdx < ops.length; opIdx += 1) {
        const op = ops[opIdx];
        if (op.minYExclusive !== undefined && Y <= op.minYExclusive) {
          continue;
        }
        let zVal = op.compute(Y);
        if (!Number.isFinite(zVal) || zVal <= 0) continue;
        if (zVal > maxRotZ) zVal = maxRotZ;

        // Genuine v12 raw millisecond projection BEFORE time/rotation rounding
        // (`ophis_model__operations.js:295`)
        const anchorMs = op.anchor === 'X2' ? x2Ms : x1Ms;
        const zDateMs = anchorMs + zVal * MILLIS_PER_DAY;
        const zDay = Math.floor(zDateMs / MILLIS_PER_DAY);

        if (targetSet && !targetSet.has(zDay)) {
          continue;
        }

        // Exact genuine v12 2-decimal time rounding -> 1-decimal rotation rounding
        // (`ophis_model__operations.js:296` & `:366`)
        const zValTimePrecision = roundNumberToPrecision(zVal, 2);
        const rotZ = roundNumberToPrecision(zValTimePrecision, 1);

        let bucket = buckets.get(zDay);
        if (!bucket) {
          bucket = {
            dayNumber: zDay,
            opHits: 0,
            alphaHits: 0,
            betaHits: 0,
            opScore: 0,
            msrfMatches: [],
          };
          buckets.set(zDay, bucket);
        }
        bucket.opHits += 1;
        if (op.weight >= 1.0) bucket.alphaHits += 1;
        else bucket.betaHits += 1;
        bucket.opScore += op.weight;

        const m = getFastMsrfMatch(rotZ, vortexToleranceMode);
        if (m) {
          bucket.msrfMatches.push({
            ...m,
            rotationCountZ: rotZ,
            operationOrdinal: opIdx,
          });
        }
      }
    }
  }

  const lastXDay = dayNums[dayNums.length - 1];
  const currentDay =
    currentDate !== null && currentDate !== undefined
      ? toUtcDayNumber(currentDate)
      : null;

  const zDates = {};
  const processed = [];

  for (const [zDay, bucket] of buckets.entries()) {
    // Sort MSRF matches descending by multiplier then rotationCountZ (mirrors sortMsrfMatches)
    bucket.msrfMatches.sort((a, b) => {
      if (a.multiplier !== b.multiplier) return b.multiplier - a.multiplier;
      return b.rotationCountZ - a.rotationCountZ;
    });

    const scored = computeV12TotalScore(bucket.opScore, bucket.msrfMatches, {
      scoringSystem,
    });
    const msrfNumbers = bucket.msrfMatches.map((m) => m.msrfNumber);
    const tierVIIApexNumbers = msrfNumbers.filter((n) =>
      TIER_VII_ALPHA_10D_SET.has(n),
    );
    const smallMsrfNumbers = msrfNumbers.filter(
      (n) => n <= SMALL_MSRF_LIVE_WIRE_MAX,
    );
    const betaSuppressed =
      enforceMinBetaMatches &&
      bucket.alphaHits === 0 &&
      bucket.msrfMatches.length === 0 &&
      bucket.betaHits < MINIMUM_REQUIRED_BETA_MATCHES_IF_NO_OTHER_MATCHES;

    const iso = fromUtcDayNumber(zDay);
    const entry = {
      date: iso,
      dayNumber: zDay,
      opHits: bucket.opHits,
      alphaHits: bucket.alphaHits,
      betaHits: bucket.betaHits,
      betaSuppressed,
      msrfHits: bucket.msrfMatches.length,
      hitCount: bucket.opHits + bucket.msrfMatches.length,
      opScore: roundNumberToPrecision(bucket.opScore, 2),
      msrfSubscore: scored.msrfSubscore,
      baseScorePreMultiply: scored.baseScorePreMultiply,
      multiplier: scored.multiplier,
      score: betaSuppressed ? 0 : scored.totalScore,
      scoringSystem,
      hasTierVIIApex: tierVIIApexNumbers.length > 0,
      tierVIIApexNumbers,
      hasSmallMsrfLiveWire: smallMsrfNumbers.length > 0,
      smallMsrfNumbers,
      msrfNumbers,
      msrfMatches: bucket.msrfMatches,
    };
    zDates[iso] = entry;

    let include = !betaSuppressed;
    if (filters.f1BeforeLastX && zDay < lastXDay) include = false;
    if (filters.f2OnLastX && zDay === lastXDay) include = false;
    if (filters.f3BeforeCurrent && currentDay !== null && zDay < currentDay) {
      include = false;
    }
    if (filters.f4OnCurrent && currentDay !== null && zDay === currentDay) {
      include = false;
    }
    if (
      typeof filters.f5MaxDays === 'number' &&
      zDay - lastXDay > filters.f5MaxDays
    ) {
      include = false;
    }
    if (
      typeof filters.f6MinHits === 'number' &&
      entry.hitCount < filters.f6MinHits
    ) {
      include = false;
    }
    if (
      typeof filters.f7MinScore === 'number' &&
      entry.score < filters.f7MinScore
    ) {
      include = false;
    }
    if (filters.f8MsrfRequired && entry.msrfHits === 0) {
      include = false;
    }
    if (include) {
      processed.push(entry);
    }
  }

  processed.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.hitCount !== a.hitCount) return b.hitCount - a.hitCount;
    return a.dayNumber - b.dayNumber;
  });

  return {
    status: 'OK',
    profile,
    scoringSystem,
    vortexToleranceMode,
    protocolPrime,
    xDateCount: effectiveIso.length,
    zDates,
    processed,
    scoreForDate: (iso) => zDates[iso]?.score ?? 0,
  };
}

/**
 * Compute true local astronomical sunset (UTC Date) using genuine Ophis v12's
 * Astronomy Engine / SunCalc adapter and IANA timezone lookup (`tzlookup`).
 *
 * @param {string | Date} utcDateOrIso
 * @param {number} lat
 * @param {number} lon
 * @returns {{
 *   timezone: string,
 *   utcOffsetMinutes: number,
 *   sunsetUtc: Date,
 *   sunsetLocalIso: string,
 *   sunsetBeforeUtc: Date,
 *   sunsetAfterUtc: Date,
 * }}
 */
export function computeAstronomicalSunset(utcDateOrIso, lat, lon) {
  const ctx = getOphisV12Context();
  const timezone = ctx.getTimezone(lat, lon);
  const dateObj =
    utcDateOrIso instanceof Date
      ? utcDateOrIso
      : new Date(`${String(utcDateOrIso).slice(0, 10)}T12:00:00Z`);

  // Compute local noon for the local calendar date, then query v12's sunset library
  const localMoment = ctx.moment.utc(dateObj).tz(timezone);
  const localDateStr = localMoment.format('YYYY-MM-DD');
  const localNoonUtc = ctx.moment
    .tz(`${localDateStr} 12:00`, 'YYYY-MM-DD HH:mm', timezone)
    .utc()
    .toDate();

  const sunsetUtc = ctx.getSunsetOnNativeUtcDate(localNoonUtc, lat, lon);
  const sunsetBeforeUtc = ctx.getSunsetNativeUtcDateBefore_withCache(
    dateObj,
    lat,
    lon,
  );
  const sunsetAfterUtc = ctx.getSunsetNativeUtcDateAfter_withCache(
    dateObj,
    lat,
    lon,
  );
  const sunsetLocal = ctx.moment.utc(sunsetUtc).tz(timezone);

  return {
    timezone,
    utcOffsetMinutes: localMoment.utcOffset(),
    sunsetUtc: new Date(sunsetUtc.getTime()),
    sunsetLocalIso: sunsetLocal.format('YYYY-MM-DDTHH:mm:ssZ'),
    sunsetLocalMinutesFromMidnight:
      sunsetLocal.hours() * 60 + sunsetLocal.minutes(),
    sunsetBeforeUtc: new Date(sunsetBeforeUtc.getTime()),
    sunsetAfterUtc: new Date(sunsetAfterUtc.getTime()),
  };
}

/**
 * Per-Venue Diurnal Day Pre-Normalization:
 * Given an event's civil date (`YYYY-MM-DD`), local kickoff time (`HH:mm`,
 * e.g. `"13:00"` or `"20:20"`), venue `(lat, lon)`, and diurnal cutoff mode
 * (`CIVIL_MIDNIGHT`, `MINUS_3H`, `MINUS_1_5H`, `TRUE_SUNSET`), shifts
 * post-cutoff events by `+1` day so downstream multi-venue `DAYS`-scope math
 * respects local diurnal boundaries (including half-hour zones such as
 * `Australia/Adelaide` UTC+9:30 / UTC+10:30).
 *
 * @param {{
 *   civilDate: string,
 *   localTime?: string,
 *   lat: number,
 *   lon: number,
 *   timezone?: string | null,
 *   cutoffMode?: string,
 * }} params
 * @returns {{
 *   civilDate: string,
 *   diurnalDate: string,
 *   shifted: boolean,
 *   timezone: string,
 *   utcOffsetMinutes: number,
 *   kickoffUtcIso: string,
 *   cutoffUtcIso: string | null,
 *   sunsetLocalIso: string,
 * }}
 */
export function normalizeVenueDiurnalDate({
  civilDate,
  localTime = '13:00',
  lat,
  lon,
  timezone = null,
  cutoffMode = DIURNAL_CUTOFF_MODES.TRUE_SUNSET,
}) {
  const ctx = getOphisV12Context();
  const tz = timezone || ctx.getTimezone(lat, lon);
  const kickoffMoment = ctx.moment.tz(
    `${civilDate} ${localTime}`,
    'YYYY-MM-DD HH:mm',
    tz,
  );
  const kickoffUtcMs = kickoffMoment.valueOf();
  const utcOffsetMinutes = kickoffMoment.utcOffset();

  const localNoonUtc = ctx.moment
    .tz(`${civilDate} 12:00`, 'YYYY-MM-DD HH:mm', tz)
    .utc()
    .toDate();
  const sunsetUtc = ctx.getSunsetOnNativeUtcDate(localNoonUtc, lat, lon);
  const sunsetMs = sunsetUtc.getTime();
  const sunsetLocalIso = ctx.moment
    .utc(sunsetUtc)
    .tz(tz)
    .format('YYYY-MM-DDTHH:mm:ssZ');

  if (cutoffMode === DIURNAL_CUTOFF_MODES.CIVIL_MIDNIGHT) {
    return {
      civilDate,
      diurnalDate: civilDate,
      shifted: false,
      timezone: tz,
      utcOffsetMinutes,
      kickoffUtcIso: new Date(kickoffUtcMs).toISOString(),
      cutoffUtcIso: null,
      sunsetLocalIso,
    };
  }

  let cutoffMs = sunsetMs;
  if (cutoffMode === DIURNAL_CUTOFF_MODES.MINUS_3H) {
    cutoffMs = sunsetMs - 3 * 3_600_000;
  } else if (cutoffMode === DIURNAL_CUTOFF_MODES.MINUS_1_5H) {
    cutoffMs = sunsetMs - 1.5 * 3_600_000;
  }

  const shifted = kickoffUtcMs >= cutoffMs;
  const diurnalDate = shifted
    ? fromUtcDayNumber(toUtcDayNumber(civilDate) + 1)
    : civilDate;

  return {
    civilDate,
    diurnalDate,
    shifted,
    timezone: tz,
    utcOffsetMinutes,
    kickoffUtcIso: new Date(kickoffUtcMs).toISOString(),
    cutoffUtcIso: new Date(cutoffMs).toISOString(),
    sunsetLocalIso,
  };
}

/**
 * Validate Revised Field Guide 3-Layer `.oph` container metadata invariants:
 *   - `OBJECTIVE_EVENT`: Protocol Prime `OBJECTIVE` (forbids injected operator evaluation timestamp).
 *   - `OBJECTIVE_MARKET`: Protocol Prime `OBJECTIVE` (market/odds/price pivots; forbids operator execution timestamp).
 *   - `SUBJECTIVE_OPERATOR`: Personal readiness layer (`PROTOCOL_PRIME.SUBJECTIVE`) where
 *     `X_last = evaluation timestamp` (`x_last_evaluation_timestamp`) is MANDATORY on every track.
 *
 * @param {object} parsedContainer
 * @returns {{ valid: boolean, layer: string, protocolPrime: string, evaluationTimestamp: string | null, errors: string[] }}
 */
export function validateOphContainerLayer(parsedContainer) {
  const meta = parsedContainer?.layerMetadata || null;
  const layer = meta?.layer || OPH_CONTAINER_LAYERS.OBJECTIVE_EVENT;
  const validLayers = new Set(Object.values(OPH_CONTAINER_LAYERS));
  const errors = [];

  if (!validLayers.has(layer)) {
    errors.push(`Unsupported .oph container layer: ${String(layer)}`);
  }

  const expectedPrime =
    layer === OPH_CONTAINER_LAYERS.SUBJECTIVE_OPERATOR
      ? PROTOCOL_PRIME.SUBJECTIVE
      : PROTOCOL_PRIME.OBJECTIVE;
  const declaredPrime = meta?.protocolPrime || expectedPrime;
  if (declaredPrime !== expectedPrime) {
    errors.push(
      `Layer ${layer} requires protocolPrime=${expectedPrime}, received ${declaredPrime}`,
    );
  }

  const evalTs = meta?.evaluationTimestamp ?? null;
  if (layer === OPH_CONTAINER_LAYERS.SUBJECTIVE_OPERATOR) {
    if (!evalTs) {
      errors.push(
        'SUBJECTIVE_OPERATOR layer requires mandatory X_last = evaluationTimestamp',
      );
    } else {
      const evalDayIso = fromUtcDayNumber(toUtcDayNumber(evalTs));
      for (const ev of Object.values(parsedContainer?.events || {})) {
        const dates = ev.dates || [];
        if (dates.length === 0 || dates[dates.length - 1] !== evalDayIso) {
          errors.push(
            `SUBJECTIVE_OPERATOR track "${ev.name}" must end with X_last=${evalDayIso}`,
          );
        }
      }
    }
  } else if (
    evalTs !== null &&
    evalTs !== undefined &&
    meta?.injectEvaluationAsXLast
  ) {
    errors.push(
      `${layer} layer forbids injecting operator evaluationTimestamp as X_last`,
    );
  }

  return {
    valid: errors.length === 0,
    layer,
    protocolPrime: expectedPrime,
    evaluationTimestamp: evalTs,
    errors,
  };
}

/**
 * Parse a standard Ophis `.oph` JSON container (including 6-event team containers
 * and Revised Field Guide 3-Layer `.oph` metadata: `OBJECTIVE_EVENT`,
 * `OBJECTIVE_MARKET`, `SUBJECTIVE_OPERATOR`).
 *
 * @param {string | object} rawOph
 * @returns {{
 *   appVersion: string,
 *   events: Record<string, { name: string, scope: string, lat: number, lon: number, dates: string[], rawEvent: object }>,
 *   eventNames: string[],
 *   isStandardSixEventTeam: boolean,
 *   layerMetadata: {
 *     layer: string,
 *     protocolPrime: string,
 *     evaluationTimestamp: string | null,
 *     xLastEnforced: boolean,
 *     operatorId: string | null,
 *     schemaVersion: string,
 *   },
 *   layerValidation: ReturnType<typeof validateOphContainerLayer>,
 * }}
 */
export function parseOphContainer(rawOph) {
  const parsed = typeof rawOph === 'string' ? JSON.parse(rawOph) : rawOph;
  const isoEvents = Array.isArray(parsed?.iso_events) ? parsed.iso_events : [];
  const events = {};
  const eventNames = [];

  for (const ev of isoEvents) {
    const name = String(ev?.name || '').trim();
    if (!name) continue;
    const enabledDates = (ev.x_dates || [])
      .filter((x) => x && x.enabled !== false && x.date)
      .map((x) => fromUtcDayNumber(toUtcDayNumber(x.date)));
    events[name] = {
      name,
      scope: ev.scope || 'EVENT_SCOPE__DAYS',
      lat: Number(ev.lat || 0),
      lon: Number(ev.long || 0),
      dates: [...new Set(enabledDates)].sort(),
      rawEvent: ev,
    };
    eventNames.push(name);
  }

  const isStandardSixEventTeam = STANDARD_6_EVENT_NAMES.every((reqName) =>
    Object.prototype.hasOwnProperty.call(events, reqName),
  );

  const rawMeta = parsed?.oliv_layer_metadata || null;
  const layer = rawMeta?.layer || OPH_CONTAINER_LAYERS.OBJECTIVE_EVENT;
  const protocolPrime =
    rawMeta?.protocol_prime ||
    (layer === OPH_CONTAINER_LAYERS.SUBJECTIVE_OPERATOR
      ? PROTOCOL_PRIME.SUBJECTIVE
      : PROTOCOL_PRIME.OBJECTIVE);
  const evaluationTimestamp =
    rawMeta?.x_last_evaluation_timestamp ??
    rawMeta?.evaluation_timestamp ??
    null;

  const layerMetadata = {
    layer,
    protocolPrime,
    evaluationTimestamp,
    xLastEnforced: layer === OPH_CONTAINER_LAYERS.SUBJECTIVE_OPERATOR,
    operatorId: rawMeta?.operator_id ?? null,
    schemaVersion: String(rawMeta?.schema_version || 'oliv.oph.layer.v1'),
  };

  const out = {
    appVersion: String(parsed?.app_version || '12.0'),
    events,
    eventNames,
    isStandardSixEventTeam,
    layerMetadata,
  };
  out.layerValidation = validateOphContainerLayer(out);
  return out;
}

/**
 * Build a genuine v12-compatible `.oph` JSON container stamped with Revised
 * Field Guide **3-Layer `.oph` Container Metadata**:
 *   - `OBJECTIVE_EVENT` (physical/fixture event chronology; strict `OBJECTIVE`)
 *   - `OBJECTIVE_MARKET` (market/odds/price pivots; strict `OBJECTIVE`)
 *   - `SUBJECTIVE_OPERATOR` (personal operator readiness layer; MANDATES
 *     `evaluationTimestamp` appended as `X_last` on every track!)
 *
 * @param {{
 *   layer: 'OBJECTIVE_EVENT' | 'OBJECTIVE_MARKET' | 'SUBJECTIVE_OPERATOR',
 *   tracks: Array<{ name: string, dates: Array<string | number>, notes?: string, lat?: number, lon?: number }>,
 *   evaluationTimestamp?: string | Date | number | null,
 *   operatorId?: string | null,
 *   lat?: number,
 *   lon?: number,
 * }} params
 */
export function buildLayeredOphContainer({
  layer = OPH_CONTAINER_LAYERS.OBJECTIVE_EVENT,
  tracks = [],
  evaluationTimestamp = null,
  operatorId = null,
  lat = 0,
  lon = 0,
} = {}) {
  const validLayers = new Set(Object.values(OPH_CONTAINER_LAYERS));
  if (!validLayers.has(layer)) {
    throw new Error(`Invalid .oph container layer: ${String(layer)}`);
  }

  const isSubjective = layer === OPH_CONTAINER_LAYERS.SUBJECTIVE_OPERATOR;
  const protocolPrime = isSubjective
    ? PROTOCOL_PRIME.SUBJECTIVE
    : PROTOCOL_PRIME.OBJECTIVE;

  let evalDateIso = null;
  let evalTimestampIso = null;
  if (isSubjective) {
    if (evaluationTimestamp === null || evaluationTimestamp === undefined) {
      throw new Error(
        'SUBJECTIVE_OPERATOR .oph container requires mandatory evaluationTimestamp (X_last)',
      );
    }
    if (evaluationTimestamp instanceof Date) {
      evalTimestampIso = evaluationTimestamp.toISOString();
      evalDateIso = fromUtcDayNumber(toUtcDayNumber(evaluationTimestamp));
    } else if (typeof evaluationTimestamp === 'number') {
      evalDateIso = fromUtcDayNumber(evaluationTimestamp);
      evalTimestampIso = `${evalDateIso}T00:00:00.000Z`;
    } else {
      const str = String(evaluationTimestamp).trim();
      evalDateIso = fromUtcDayNumber(toUtcDayNumber(str));
      evalTimestampIso = str.includes('T')
        ? str
        : `${evalDateIso}T00:00:00.000Z`;
    }
  } else if (
    evaluationTimestamp !== null &&
    evaluationTimestamp !== undefined
  ) {
    throw new Error(
      `Protocol Prime Violation: ${layer} container forbids injecting operator evaluationTimestamp as X_last`,
    );
  }

  const ctx = getOphisV12Context();
  const isoEvents = tracks.map((tr) => {
    const cleanDays = [
      ...new Set((tr.dates || []).map((d) => toUtcDayNumber(d))),
    ];
    if (isSubjective && evalDateIso) {
      const evalDay = toUtcDayNumber(evalDateIso);
      const filtered = cleanDays.filter((d) => d <= evalDay);
      if (!filtered.includes(evalDay)) filtered.push(evalDay);
      filtered.sort((a, b) => a - b);
      return {
        name: tr.name,
        notes: tr.notes || `${layer} — ${tr.name}`,
        scope: ctx.EVENT_SCOPE__DAYS,
        lat: tr.lat ?? lat,
        long: tr.lon ?? lon,
        scoring_system: ctx.SCORING_SYSTEM__GTE_V8,
        operations: ctx.cloneDefaultOperationsForAppVersionGte10(),
        x_dates: filtered.map((d) =>
          ctx.newXDate(isoToOphisDate(fromUtcDayNumber(d)), '00:00'),
        ),
        z_date_sort_type: ctx.Z_DATE_SORT_TYPE__SCORE,
      };
    }

    cleanDays.sort((a, b) => a - b);
    return {
      name: tr.name,
      notes: tr.notes || `${layer} — ${tr.name}`,
      scope: ctx.EVENT_SCOPE__DAYS,
      lat: tr.lat ?? lat,
      long: tr.lon ?? lon,
      scoring_system: ctx.SCORING_SYSTEM__GTE_V8,
      operations: ctx.cloneDefaultOperationsForAppVersionGte10(),
      x_dates: cleanDays.map((d) =>
        ctx.newXDate(isoToOphisDate(fromUtcDayNumber(d)), '00:00'),
      ),
      z_date_sort_type: ctx.Z_DATE_SORT_TYPE__SCORE,
    };
  });

  return {
    app_version: ctx.APP_VERSION,
    oliv_layer_metadata: {
      schema_version: 'oliv.oph.layer.v1',
      layer,
      protocol_prime: protocolPrime,
      x_last_mandatory: isSubjective,
      x_last_evaluation_date: evalDateIso,
      x_last_evaluation_timestamp: evalTimestampIso,
      operator_id: operatorId,
    },
    iso_events: isoEvents,
  };
}

/**
 * Build a genuine v12-compatible 6-event team `.oph` JSON container from team
 * match history (`All Wins`, `All Loses`, `All Home Wins`, `All Home Loses`,
 * `All Away Wins`, `All Away Loses`) stamped with `OBJECTIVE_EVENT` layer metadata.
 *
 * @param {string} teamName
 * @param {{
 *   allWins?: string[],
 *   allLosses?: string[],
 *   homeWins?: string[],
 *   homeLosses?: string[],
 *   awayWins?: string[],
 *   awayLosses?: string[],
 *   lat?: number,
 *   lon?: number,
 *   layer?: 'OBJECTIVE_EVENT' | 'OBJECTIVE_MARKET',
 * }} buckets
 */
export function buildTeamOphContainer(teamName, buckets = {}) {
  const layer =
    buckets.layer === OPH_CONTAINER_LAYERS.OBJECTIVE_MARKET
      ? OPH_CONTAINER_LAYERS.OBJECTIVE_MARKET
      : OPH_CONTAINER_LAYERS.OBJECTIVE_EVENT;
  return buildLayeredOphContainer({
    layer,
    lat: buckets.lat ?? 0,
    lon: buckets.lon ?? 0,
    tracks: [
      {
        name: 'All Wins',
        notes: `${teamName} — All Wins`,
        dates: buckets.allWins || [],
      },
      {
        name: 'All Loses',
        notes: `${teamName} — All Loses`,
        dates: buckets.allLosses || [],
      },
      {
        name: 'All Home Wins',
        notes: `${teamName} — All Home Wins`,
        dates: buckets.homeWins || [],
      },
      {
        name: 'All Home Loses',
        notes: `${teamName} — All Home Loses`,
        dates: buckets.homeLosses || [],
      },
      {
        name: 'All Away Wins',
        notes: `${teamName} — All Away Wins`,
        dates: buckets.awayWins || [],
      },
      {
        name: 'All Away Loses',
        notes: `${teamName} — All Away Loses`,
        dates: buckets.awayLosses || [],
      },
    ],
  });
}

/**
 * Return the genuine `./lib/` solar and lunar eclipse catalogs loaded inside the VM.
 *
 * @returns {{ solar: Array<{ date_millis: number, eclipse_type: string }>, lunar: Array<{ date_millis: number, eclipse_type: string }> }}
 */
export function getV12EclipseCatalogs() {
  const ctx = getOphisV12Context();
  return {
    solar: ctx.SOLAR_ECLIPSES_PROCESSED || [],
    lunar: ctx.LUNAR_ECLIPSES_PROCESSED || [],
  };
}

export const LUNAR_EIGHT_PHASES = Object.freeze([
  Object.freeze({ name: 'New Moon', angleDeg: 0, isSyzygy: true }),
  Object.freeze({ name: 'Waxing Crescent', angleDeg: 45, isSyzygy: false }),
  Object.freeze({ name: 'First Quarter', angleDeg: 90, isSyzygy: false }),
  Object.freeze({ name: 'Waxing Gibbous', angleDeg: 135, isSyzygy: false }),
  Object.freeze({ name: 'Full Moon', angleDeg: 180, isSyzygy: true }),
  Object.freeze({ name: 'Waning Gibbous', angleDeg: 225, isSyzygy: false }),
  Object.freeze({ name: 'Third Quarter', angleDeg: 270, isSyzygy: false }),
  Object.freeze({ name: 'Waning Crescent', angleDeg: 315, isSyzygy: false }),
]);

function angularDiffDeg(a, b) {
  let d = Math.abs(a - b) % 360;
  if (d > 180) d = 360 - d;
  return d;
}

function findEclipsesWithinTolerance(arr, targetMs, tolMs) {
  if (!arr || arr.length === 0) return [];
  let lo = 0;
  let hi = arr.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid].date_millis < targetMs - tolMs) lo = mid + 1;
    else hi = mid;
  }
  const hits = [];
  for (let i = Math.max(0, lo - 1); i < arr.length; i += 1) {
    const diff = arr[i].date_millis - targetMs;
    if (diff > tolMs) break;
    if (Math.abs(diff) <= tolMs) {
      hits.push({
        dateIso: new Date(arr[i].date_millis).toISOString().slice(0, 10),
        eclipseType: arr[i].eclipse_type,
        deltaDays: Math.round((diff / MILLIS_PER_DAY) * 1000) / 1000,
      });
    }
  }
  return hits;
}

/**
 * Evaluate native `ophis_config.js` ephemeris tolerances for any UTC timestamp
 * or ISO date:
 *   - 8 lunar phases (`New`, `Waxing Crescent`, `1st Quarter`, `Waxing Gibbous`,
 *     `Full`, `Waning Gibbous`, `3rd Quarter`, `Waning Crescent`) within
 *     `LUNAR_DATE_MATCH_TOLERANCE_IN_DAYS = 1.0`
 *   - Full/Partial Solar & Lunar Eclipses within
 *     `ECLIPSE_DATE_MATCH_TOLERANCE_IN_DAYS = 1.25`
 *
 * @param {number | string | Date} utcInput
 * @param {{ lunarToleranceDays?: number, eclipseToleranceDays?: number }} [options]
 */
export function evaluateV12LunarAndEclipseWindow(
  utcInput,
  {
    lunarToleranceDays = LUNAR_DATE_MATCH_TOLERANCE_IN_DAYS,
    eclipseToleranceDays = ECLIPSE_DATE_MATCH_TOLERANCE_IN_DAYS,
  } = {},
) {
  const ctx = getOphisV12Context();
  const utcMs =
    typeof utcInput === 'number'
      ? utcInput
      : utcInput instanceof Date
        ? utcInput.getTime()
        : Date.parse(
            String(utcInput).includes('T')
              ? String(utcInput)
              : `${String(utcInput).slice(0, 10)}T12:00:00Z`,
          );
  const vmDate = ctx.utcMillisToNativeDate(utcMs);
  const phaseAngleDeg = ctx.Astronomy.MoonPhase(vmDate);
  const degPerDay = 360 / ctx.SYNODIC_MONTH;

  const matchedLunarPhases = [];
  let nearestPhase = null;
  let minDaysErr = Infinity;
  let inSyzygyWindow = false;

  for (const ph of LUNAR_EIGHT_PHASES) {
    const errDeg = angularDiffDeg(phaseAngleDeg, ph.angleDeg);
    const errDays = errDeg / degPerDay;
    if (errDays < minDaysErr) {
      minDaysErr = errDays;
      nearestPhase = {
        name: ph.name,
        angleDeg: ph.angleDeg,
        isSyzygy: ph.isSyzygy,
        deltaDays: Math.round(errDays * 1000) / 1000,
      };
    }
    if (errDays <= lunarToleranceDays) {
      matchedLunarPhases.push({
        name: ph.name,
        angleDeg: ph.angleDeg,
        isSyzygy: ph.isSyzygy,
        deltaDays: Math.round(errDays * 1000) / 1000,
      });
      if (ph.isSyzygy) inSyzygyWindow = true;
    }
  }

  const tolMs = eclipseToleranceDays * MILLIS_PER_DAY;
  const { solar, lunar } = getV12EclipseCatalogs();
  const solarHits = findEclipsesWithinTolerance(solar, utcMs, tolMs);
  const lunarHits = findEclipsesWithinTolerance(lunar, utcMs, tolMs);

  const fullSolar = solarHits.filter(
    (e) => e.eclipseType.startsWith('T') || e.eclipseType.startsWith('H'),
  );
  const partialSolar = solarHits.filter(
    (e) => !e.eclipseType.startsWith('T') && !e.eclipseType.startsWith('H'),
  );
  const fullLunar = lunarHits.filter((e) => e.eclipseType.startsWith('T'));
  const partialLunar = lunarHits.filter((e) => !e.eclipseType.startsWith('T'));

  return {
    utcIso: new Date(utcMs).toISOString(),
    phaseAngleDeg: Math.round(phaseAngleDeg * 1000) / 1000,
    nearestPhase,
    matchedLunarPhases,
    inLunarPhaseWindow: matchedLunarPhases.length > 0,
    inSyzygyWindow,
    inEclipseWindow: solarHits.length > 0 || lunarHits.length > 0,
    eclipses: {
      fullSolar,
      partialSolar,
      fullLunar,
      partialLunar,
      allSolar: solarHits,
      allLunar: lunarHits,
    },
    tolerances: {
      lunarToleranceDays,
      eclipseToleranceDays,
    },
  };
}
