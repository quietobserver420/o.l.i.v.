/**
 * Phase 3B.2 — Complete Deterministic Simulacrum Math Engine (Zero LLM Mental Math).
 *
 * Implements:
 *  1. Verbatim `63`-Pair (`8 + 43 + 12`, `9` `*` Major order-of-magnitude pairs)
 *     Holoflective Sums Catalog + Immortal Loop `2178` (`2178*3=6534`,
 *     `2178*4=8712=rev(2178)`) + `MSRF631_REVERSIBLE_PAIR` cross-check against
 *     `server/oliv/ophis/msrf631Hierarchy.mjs`, strictly separated from Forward
 *     Holofractal / Holoflective Projections (`Z = X2 + rev(X2 - X1)`, `>= 6d`
 *     daily SOP separation).
 *  2. Syllabus `5239 BCE -> 2106 CE` Spine & Type I–IV Reset Taxonomy +
 *     universal cycle harmonics (`138/414/552/1656yr` Phoenix, `792yr` Nemesis,
 *     `223mo` Saros, `19yr` Metonic, `54yr` Kondratiev, `8.61yr` pi, `1.618` phi,
 *     `0.360` sexagesimal).
 *  3. Exact Piecewise Mayan 13-Baktun (`1,872,000`-Day) Clock:
 *       Segment 1 (`6` Baktuns = `864,000d` @ `360d/yr` = `2,400.0 yr`):
 *         `-3113.0 + 2400.0 = -713.0` (`713 BCE` transition)
 *       Segment 2 (`7` Baktuns = `1,008,000d` post-`-713.0`):
 *         Julian (`365.25`): `-713.0 + 1008000 / 365.25 = +2046.7536 CE` (Oct 2046)
 *         Tropical (`365.24219`): `-713.0 + 1008000 / 365.24219 = +2046.8126 CE`
 *       ZERO `+1` year-zero double-offset slip into `2047`! Plus `670-yr`
 *       Sumerian Shar (`241,200 / 360`) and `1,229-yr` 5-step stamp
 *       (`-4039 + 5 * 1229 = +2106`).
 *  4. Multi-Epicenter Wave-Interference Solver (`T' = 2E - T`) across the
 *     14-epicenter lattice (`2239 BCE`, `522 CE`, `1054`, `1202`, `1290`, `1293`,
 *     `1656.5`, `1859`, `1902`, `1908`, `1933`, `1971`, `1973`, `1998`) +
 *     deterministic seeded `N = 1,000` shifted-epicenter permutation null.
 *  5. True Year-Unit `1 Axial Rotation = 1 Year` Ophis v12 evaluator accepting
 *     raw historical years (`522`, `1561`, `1656.5`, `-5238`, `2239 BCE`,
 *     `1971 CE`) OR `YYYY-MM-DD` converted to decimal years, feeding year deltas
 *     `Y_yr` directly through Ophis v12 scalar operators, `631-MSRF`,
 *     `3024/20736/22680` macro anchors, and `63`-pair Holoflective Sums/Projections.
 */

import {
  EPOCH_CONVENTIONS,
  MACRO_MSRF_ANCHORS_6OF6,
  parseEpochDateToken,
} from './midpointVerifier.mjs';
import {
  classifyMsrfSixFilters,
  loadMsrf631Hierarchy,
  reverseDigitsInt,
} from './msrf631Hierarchy.mjs';
import {
  fromUtcDayNumber,
  getV12RuntimeConstants,
  toUtcDayNumber,
} from './ophisEngine.mjs';

/* ============================================================================
 * 1. CANONICAL 63-PAIR HOLOFLECTIVE SUMS + IMMORTAL LOOP 2178 + MSRF631 CROSS-CHECK
 * ============================================================================ */

const RAW_TWO_DIGIT_PAIRS = Object.freeze([
  Object.freeze([12, 21, true]),
  Object.freeze([18, 81, false]),
  Object.freeze([24, 42, true]),
  Object.freeze([27, 72, false]),
  Object.freeze([36, 63, true]),
  Object.freeze([45, 54, false]),
  Object.freeze([48, 84, false]),
  Object.freeze([69, 96, false]),
]);

const RAW_THREE_DIGIT_PAIRS = Object.freeze([
  Object.freeze([105, 501, false]),
  Object.freeze([108, 801, false]),
  Object.freeze([126, 621, true]),
  Object.freeze([135, 531, false]),
  Object.freeze([138, 831, false]),
  Object.freeze([144, 441, true]),
  Object.freeze([153, 351, false]),
  Object.freeze([168, 861, false]),
  Object.freeze([186, 681, false]),
  Object.freeze([216, 612, true]),
  Object.freeze([234, 432, false]),
  Object.freeze([255, 552, false]),
  Object.freeze([259, 952, false]),
  Object.freeze([264, 462, false]),
  Object.freeze([273, 372, false]),
  Object.freeze([276, 672, true]),
  Object.freeze([279, 972, false]),
  Object.freeze([288, 882, true]),
  Object.freeze([294, 492, false]),
  Object.freeze([297, 792, false]),
  Object.freeze([306, 603, false]),
  Object.freeze([315, 513, false]),
  Object.freeze([324, 423, false]),
  Object.freeze([336, 633, false]),
  Object.freeze([378, 873, false]),
  Object.freeze([405, 504, true]),
  Object.freeze([429, 924, false]),
  Object.freeze([447, 744, false]),
  Object.freeze([459, 954, false]),
  Object.freeze([468, 864, false]),
  Object.freeze([476, 674, false]),
  Object.freeze([537, 735, false]),
  Object.freeze([546, 645, false]),
  Object.freeze([549, 945, false]),
  Object.freeze([558, 855, false]),
  Object.freeze([567, 765, false]),
  Object.freeze([576, 675, false]),
  Object.freeze([588, 885, false]),
  Object.freeze([648, 846, false]),
  Object.freeze([657, 756, false]),
  Object.freeze([669, 966, false]),
  Object.freeze([798, 897, false]),
  Object.freeze([819, 918, false]),
]);

const RAW_FOUR_DIGIT_PAIRS = Object.freeze([
  Object.freeze([1071, 1701, false]),
  Object.freeze([1302, 2031, false]),
  Object.freeze([1092, 2901, false]),
  Object.freeze([1512, 2151, false]),
  Object.freeze([1722, 2271, false]),
  Object.freeze([2232, 2322, false]),
  Object.freeze([1932, 2391, false]),
  Object.freeze([2142, 2412, false]),
  Object.freeze([1242, 2421, false]),
  Object.freeze([2052, 2502, false]),
  Object.freeze([1152, 2511, false]),
  Object.freeze([2352, 2532, false]),
]);

export const IMMORTAL_LOOP_2178 = Object.freeze({
  seed: 2178,
  triple: 2178 * 3, // 6534
  quadruple: 2178 * 4, // 8712 === rev(2178)
  reversedSeed: 8712,
  vortexDifference: Math.abs(8712 - 2178), // 6534
  classification: 'IMMORTAL_LOOP_2178',
  note: '2178 * 3 = 6534; 2178 * 4 = 8712 = rev(2178); |8712 - 2178| = 6534',
});

function buildPairRecord(a, b, isMajorOrderOfMagnitude, digitBand) {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  return Object.freeze({
    a: lo,
    b: hi,
    key: `${lo}:${hi}`,
    digitBand,
    isMajorOrderOfMagnitude: Boolean(isMajorOrderOfMagnitude),
    sum: lo + hi,
    diff: hi - lo,
    classification: 'CANONICAL_HOLOFLECTIVE_SUM_63',
  });
}

export const CANONICAL_HOLOFLECTIVE_SUM_PAIRS = Object.freeze([
  ...RAW_TWO_DIGIT_PAIRS.map(([a, b, major]) =>
    buildPairRecord(a, b, major, 2),
  ),
  ...RAW_THREE_DIGIT_PAIRS.map(([a, b, major]) =>
    buildPairRecord(a, b, major, 3),
  ),
  ...RAW_FOUR_DIGIT_PAIRS.map(([a, b, major]) =>
    buildPairRecord(a, b, major, 4),
  ),
]);

const CANONICAL_PAIR_BY_KEY = new Map();
const CANONICAL_PAIR_BY_NUM = new Map();
for (const pair of CANONICAL_HOLOFLECTIVE_SUM_PAIRS) {
  CANONICAL_PAIR_BY_KEY.set(pair.key, pair);
  CANONICAL_PAIR_BY_NUM.set(pair.a, pair);
  CANONICAL_PAIR_BY_NUM.set(pair.b, pair);
}

let cachedMsrf631ExtraPairs = null;

/**
 * Cross-check `loadMsrf631Hierarchy()` (`n % 10 !== 0`, `n !== rev(n)`) for any
 * additional bidirectional reversible 631-MSRF sacred harmonics outside the
 * canonical 63-pair catalog (e.g. `396/693`, `189/981`, `198/891`), tagging
 * them distinctly as `MSRF631_REVERSIBLE_PAIR` without mutating the 63-pair count.
 */
export function getMsrf631ReversibleExtraPairs() {
  if (cachedMsrf631ExtraPairs) return cachedMsrf631ExtraPairs;
  const msrf = loadMsrf631Hierarchy();
  const intSet = new Set(
    msrf.entries.filter((e) => e.isInteger).map((e) => e.value),
  );
  const byKey = new Map();
  const byNum = new Map();

  for (const n of intSet) {
    if (n < 10 || n % 10 === 0) continue;
    const rev = reverseDigitsInt(n);
    if (rev === n || !intSet.has(rev)) continue;
    if (reverseDigitsInt(rev) !== n) continue;
    const lo = Math.min(n, rev);
    const hi = Math.max(n, rev);
    const key = `${lo}:${hi}`;
    if (CANONICAL_PAIR_BY_KEY.has(key)) continue;
    if (byKey.has(key)) continue;
    const rec = Object.freeze({
      a: lo,
      b: hi,
      key,
      digitBand: String(lo).length,
      isMajorOrderOfMagnitude: false,
      sum: lo + hi,
      diff: hi - lo,
      classification: 'MSRF631_REVERSIBLE_PAIR',
    });
    byKey.set(key, rec);
    byNum.set(lo, rec);
    byNum.set(hi, rec);
  }

  const pairs = Object.freeze(
    [...byKey.values()].sort((p1, p2) => p1.a - p2.a || p1.b - p2.b),
  );
  cachedMsrf631ExtraPairs = Object.freeze({
    count: pairs.length,
    pairs,
    byKey,
    byNum,
  });
  return cachedMsrf631ExtraPairs;
}

export function getCanonicalHoloflectiveSummary({
  includeMsrfCrossCheck = true,
} = {}) {
  const msrfExtra =
    includeMsrfCrossCheck || cachedMsrf631ExtraPairs
      ? getMsrf631ReversibleExtraPairs()
      : null;
  const majorPairs = CANONICAL_HOLOFLECTIVE_SUM_PAIRS.filter(
    (p) => p.isMajorOrderOfMagnitude,
  );
  return {
    canonicalPairCount: CANONICAL_HOLOFLECTIVE_SUM_PAIRS.length,
    twoDigitCount: RAW_TWO_DIGIT_PAIRS.length,
    threeDigitCount: RAW_THREE_DIGIT_PAIRS.length,
    fourDigitCount: RAW_FOUR_DIGIT_PAIRS.length,
    majorOrderOfMagnitudeCount: majorPairs.length,
    majorPairs: majorPairs.map((p) => [p.a, p.b]),
    immortalLoop: IMMORTAL_LOOP_2178,
    msrf631ExtraReversibleCount: msrfExtra ? msrfExtra.count : null,
    msrf631ExtraReversibleSample: msrfExtra
      ? msrfExtra.pairs.slice(0, 12).map((p) => [p.a, p.b])
      : [],
  };
}

/**
 * Classify an integer against the canonical 63-pair Holoflective Sums catalog,
 * Immortal Loop 2178, and the 631-MSRF reversible cross-check.
 */
export function lookupHoloflectiveSum(
  rawNumber,
  { includeMsrfCrossCheck = true } = {},
) {
  const n = Math.round(Math.abs(Number(rawNumber)));
  if (!Number.isFinite(n) || n < 10) {
    return {
      input: rawNumber,
      matched: false,
      classification: null,
      pair: null,
      partner: null,
      isMajorOrderOfMagnitude: false,
      isImmortalLoop: false,
    };
  }
  if (n === 2178 || n === 8712 || n === 6534) {
    return {
      input: n,
      matched: true,
      classification: 'IMMORTAL_LOOP_2178',
      pair: [2178, 8712],
      partner: n === 2178 ? 8712 : n === 8712 ? 2178 : 2178,
      isMajorOrderOfMagnitude: true,
      isImmortalLoop: true,
      immortalLoop: IMMORTAL_LOOP_2178,
    };
  }
  const canonical = CANONICAL_PAIR_BY_NUM.get(n);
  if (canonical) {
    return {
      input: n,
      matched: true,
      classification: 'CANONICAL_HOLOFLECTIVE_SUM_63',
      pair: [canonical.a, canonical.b],
      partner: canonical.a === n ? canonical.b : canonical.a,
      sum: canonical.sum,
      diff: canonical.diff,
      digitBand: canonical.digitBand,
      isMajorOrderOfMagnitude: canonical.isMajorOrderOfMagnitude,
      isImmortalLoop: false,
    };
  }
  if (n % 10 !== 0 && (includeMsrfCrossCheck || cachedMsrf631ExtraPairs)) {
    const extra = getMsrf631ReversibleExtraPairs().byNum.get(n);
    if (extra) {
      return {
        input: n,
        matched: true,
        classification: 'MSRF631_REVERSIBLE_PAIR',
        pair: [extra.a, extra.b],
        partner: extra.a === n ? extra.b : extra.a,
        sum: extra.sum,
        diff: extra.diff,
        digitBand: extra.digitBand,
        isMajorOrderOfMagnitude: false,
        isImmortalLoop: false,
      };
    }
  }
  return {
    input: n,
    matched: false,
    classification: null,
    pair: null,
    partner: null,
    isMajorOrderOfMagnitude: false,
    isImmortalLoop: false,
  };
}

/**
 * Forward Holofractal / Holoflective Projection (`Z = X2 + rev(X2 - X1)`).
 * Strictly separated from Holoflective Sum membership and enforcing the SOP
 * minimum `>= 6`-day separation in daily mode (`mode === 'DAYS'`).
 */
export function computeForwardHolofractalProjection({
  x1,
  x2,
  mode = 'DAYS',
  enforceMinDailySeparation = true,
} = {}) {
  const normMode = String(mode || 'DAYS').toUpperCase();
  if (normMode === 'YEARS') {
    const y1 = parseFlexibleHistoricalYear(x1);
    const y2 = parseFlexibleHistoricalYear(x2);
    if (y1 === null || y2 === null) {
      return {
        ok: false,
        mode: 'YEARS',
        operationType: 'FORWARD_HOLOFRACTAL_PROJECTION',
        error: 'Valid historical year expressions required for x1 and x2',
      };
    }
    const startY = Math.min(y1, y2);
    const endY = Math.max(y1, y2);
    const deltaYears = Math.round((endY - startY) * 1000) / 1000;
    const intDelta = Math.round(Math.abs(deltaYears));
    const revDelta = intDelta > 0 ? reverseDigitsInt(intDelta) : 0;
    const projectedZYear = Math.round((endY + revDelta) * 1000) / 1000;
    return {
      ok: true,
      mode: 'YEARS',
      operationType: 'FORWARD_HOLOFRACTAL_PROJECTION',
      x1Year: startY,
      x2Year: endY,
      ySpan: deltaYears,
      yInt: intDelta,
      reversedY: revDelta,
      projectedZ: projectedZYear,
      formula: `${endY} + rev(${intDelta}) = ${endY} + ${revDelta} = ${projectedZYear}`,
      holoflectiveSumMembership: lookupHoloflectiveSum(intDelta),
      reversedSumMembership: lookupHoloflectiveSum(revDelta),
    };
  }

  const d1 = toUtcDayNumber(String(x1 || '').slice(0, 10));
  const d2 = toUtcDayNumber(String(x2 || '').slice(0, 10));
  if (!Number.isFinite(d1) || !Number.isFinite(d2)) {
    return {
      ok: false,
      mode: 'DAYS',
      operationType: 'FORWARD_HOLOFRACTAL_PROJECTION',
      error: 'Valid YYYY-MM-DD dates required for x1 and x2 in DAYS mode',
    };
  }
  const startDay = Math.min(d1, d2);
  const endDay = Math.max(d1, d2);
  const yDays = endDay - startDay;
  if (enforceMinDailySeparation && yDays < 6) {
    return {
      ok: false,
      rejected: true,
      reason: 'SOP_MIN_6_DAY_SEPARATION',
      mode: 'DAYS',
      operationType: 'FORWARD_HOLOFRACTAL_PROJECTION',
      x1Date: fromUtcDayNumber(startDay),
      x2Date: fromUtcDayNumber(endDay),
      yDays,
      error: `SOP minimum >= 6-day separation violated (Y = ${yDays}d < 6d)`,
    };
  }
  const revDays = reverseDigitsInt(yDays);
  const zDay = endDay + revDays;
  const zDate = fromUtcDayNumber(zDay);
  return {
    ok: true,
    rejected: false,
    mode: 'DAYS',
    operationType: 'FORWARD_HOLOFRACTAL_PROJECTION',
    x1Date: fromUtcDayNumber(startDay),
    x2Date: fromUtcDayNumber(endDay),
    yDays,
    reversedYDays: revDays,
    projectedZDate: zDate,
    formula: `${fromUtcDayNumber(endDay)} + rev(${yDays})d = +${revDays}d -> ${zDate}`,
    holoflectiveSumMembership: lookupHoloflectiveSum(yDays),
    reversedSumMembership: lookupHoloflectiveSum(revDays),
  };
}

/* ============================================================================
 * 2. SYLLABUS 5239 BCE -> 2106 CE SPINE & TYPE I–IV RESET TAXONOMY
 * ============================================================================ */

export const RESET_TAXONOMY = Object.freeze({
  TYPE_I_REGIONAL: 'TYPE_I_REGIONAL',
  TYPE_II_CONTINENTAL_HEMISPHERIC: 'TYPE_II_CONTINENTAL_HEMISPHERIC',
  TYPE_III_WORLDWIDE: 'TYPE_III_WORLDWIDE',
  TYPE_IV_BARRIER_REMOVAL_CONSTRUCT_INVERSION:
    'TYPE_IV_BARRIER_REMOVAL_CONSTRUCT_INVERSION',
});

export const SIMULACRUM_SYLLABUS_SPINE = Object.freeze([
  Object.freeze({
    id: 'spine-5239bce',
    astroYear: -5238,
    historicalLabel: '5239 BCE',
    title: 'Nemesis / NER Epoch Zero (-5238 astro)',
    resetType: RESET_TAXONOMY.TYPE_IV_BARRIER_REMOVAL_CONSTRUCT_INVERSION,
    harmonicAnchor: '-5238 + 3 * 2448 = +2106',
  }),
  Object.freeze({
    id: 'spine-4039bce',
    astroYear: -4038,
    historicalYearSigned: -4039,
    historicalLabel: '4039 BCE',
    title: 'Capture Flood & Luna Orbit Simulation Start',
    resetType: RESET_TAXONOMY.TYPE_III_WORLDWIDE,
    harmonicAnchor: '-4039 + 5 * 1229 = +2106',
  }),
  Object.freeze({
    id: 'spine-3895bce',
    astroYear: -3894,
    historicalLabel: '3895 BCE',
    title: 'Vapor Canopy Epoch Opening (3895–2239 BCE, 1,656-yr Window)',
    resetType: RESET_TAXONOMY.TYPE_IV_BARRIER_REMOVAL_CONSTRUCT_INVERSION,
    harmonicAnchor: '1,656 yr Vapor Canopy start (12 * 138)',
  }),
  Object.freeze({
    id: 'spine-3439bce',
    astroYear: -3438,
    historicalLabel: '3439 BCE',
    title: 'Gihon / Technolithic High-Pressure Civilization Horizon',
    resetType: RESET_TAXONOMY.TYPE_II_CONTINENTAL_HEMISPHERIC,
    harmonicAnchor: '456 yr into Vapor Canopy window',
  }),
  Object.freeze({
    id: 'spine-2815bce',
    astroYear: -2814,
    historicalLabel: '2815 BCE (1080 AM)',
    title: 'Great Pyramid Phoenix Gate Anchor',
    resetType: RESET_TAXONOMY.TYPE_II_CONTINENTAL_HEMISPHERIC,
    harmonicAnchor: '1080 AM = 3 * 360 Sacred Years',
  }),
  Object.freeze({
    id: 'spine-2647bce',
    astroYear: -2646,
    historicalLabel: '2647 BCE',
    title: '408-Year Post-Technolithic Transition Marker',
    resetType: RESET_TAXONOMY.TYPE_I_REGIONAL,
    harmonicAnchor: '408 yr interval to 2239 BCE Great Deluge',
  }),
  Object.freeze({
    id: 'spine-2239bce',
    astroYear: -2238,
    historicalLabel: '2239 BCE',
    title: 'Great Deluge & Vapor Canopy Collapse (1,656-yr Terminus)',
    resetType: RESET_TAXONOMY.TYPE_III_WORLDWIDE,
    harmonicAnchor: '3895 - 2239 = 1,656 yr (3 * 552 = 12 * 138)',
  }),
  Object.freeze({
    id: 'spine-1687bce',
    astroYear: -1686,
    historicalLabel: '1687 BCE',
    title: 'Ogygian Deluge & 25-Year Darkness Interval',
    resetType: RESET_TAXONOMY.TYPE_II_CONTINENTAL_HEMISPHERIC,
    harmonicAnchor: '552 yr (4 * 138) post-2239 BCE',
  }),
  Object.freeze({
    id: 'spine-522ce',
    astroYear: 522,
    historicalLabel: '522 CE',
    title: 'Phoenix–Nemesis Phase-Lock Window (pre-536 CE Dust Veil)',
    resetType: RESET_TAXONOMY.TYPE_III_WORLDWIDE,
    harmonicAnchor: '2,760 yr (20 * 138) post-2239 BCE',
  }),
  Object.freeze({
    id: 'spine-2040ce',
    astroYear: 2040.37,
    historicalLabel: 'May 2040 CE',
    title: 'Phoenix 138-Year Transit Window',
    resetType: RESET_TAXONOMY.TYPE_II_CONTINENTAL_HEMISPHERIC,
    harmonicAnchor: '1902 + 138 = 2040; 2*1971 - 1902 = 2040',
  }),
  Object.freeze({
    id: 'spine-2046ce',
    astroYear: 2046.7536,
    historicalLabel: 'Oct 2046 CE',
    title: 'Luna Orbit Simulation & Piecewise 13-Baktun Terminus',
    resetType: RESET_TAXONOMY.TYPE_IV_BARRIER_REMOVAL_CONSTRUCT_INVERSION,
    harmonicAnchor: '-713.0 + 1,008,000 / 365.25 = +2046.7536 CE',
  }),
  Object.freeze({
    id: 'spine-2052ce',
    astroYear: 2052,
    historicalLabel: '2052 CE',
    title: 'Dark Satellite Return Window',
    resetType: RESET_TAXONOMY.TYPE_II_CONTINENTAL_HEMISPHERIC,
    harmonicAnchor: '1260 CE + 792 yr Nemesis = 2052 CE',
  }),
  Object.freeze({
    id: 'spine-2106ce',
    astroYear: 2106,
    historicalLabel: '2106 CE',
    title: 'Chief Cornerstone Grand Terminus',
    resetType: RESET_TAXONOMY.TYPE_IV_BARRIER_REMOVAL_CONSTRUCT_INVERSION,
    harmonicAnchor: '-5238 + 3*2448 = +2106; -4039 + 5*1229 = +2106',
  }),
]);

export const SIMULACRUM_HARMONICS = Object.freeze([
  Object.freeze({
    id: 'PHOENIX_138',
    periodYears: 138,
    label: '138yr Phoenix',
  }),
  Object.freeze({
    id: 'PHOENIX_414',
    periodYears: 414,
    label: '414yr Phoenix (3x138)',
  }),
  Object.freeze({
    id: 'PHOENIX_552',
    periodYears: 552,
    label: '552yr Phoenix (4x138)',
  }),
  Object.freeze({
    id: 'PHOENIX_1656',
    periodYears: 1656,
    label: '1,656yr Vapor Canopy (12x138)',
  }),
  Object.freeze({
    id: 'NEMESIS_792',
    periodYears: 792,
    label: '792yr Nemesis',
  }),
  Object.freeze({
    id: 'SUMERIAN_SHAR_670',
    periodYears: 670,
    label: '670yr Sumerian Shar (241,200/360)',
  }),
  Object.freeze({
    id: 'STAMP_1229',
    periodYears: 1229,
    label: '1,229yr 5-Step Cornerstone Stamp',
  }),
  Object.freeze({
    id: 'SAROS_223MO',
    periodYears: 6585.321 / 365.24219,
    label: '223mo Saros (18.03yr)',
  }),
  Object.freeze({ id: 'METONIC_19YR', periodYears: 19, label: '19yr Metonic' }),
  Object.freeze({
    id: 'KONDRATIEV_54YR',
    periodYears: 54,
    label: '54yr Kondratiev',
  }),
  Object.freeze({
    id: 'PI_8_61YR',
    periodYears: 8.61,
    label: '8.61yr Pi Harmonic',
  }),
  Object.freeze({
    id: 'PHI_1_618YR',
    periodYears: 1.61803398875,
    label: '1.618 Phi Harmonic',
  }),
  Object.freeze({
    id: 'SEXAGESIMAL_0_360',
    periodYears: 0.36,
    label: '0.360 Sexagesimal Grid',
  }),
]);

export function evaluateCycleHarmonicsForSpan(
  spanYears,
  { toleranceYears = 0.75 } = {},
) {
  const absSpan = Math.abs(Number(spanYears));
  if (!Number.isFinite(absSpan) || absSpan <= 0) return [];
  const matches = [];
  for (const h of SIMULACRUM_HARMONICS) {
    if (h.periodYears < 1 && absSpan > 25) continue;
    const k = Math.round(absSpan / h.periodYears);
    if (k < 1) continue;
    const err = Math.abs(absSpan - k * h.periodYears);
    const tol = Math.min(toleranceYears, h.periodYears * 0.04);
    if (err <= tol) {
      matches.push({
        id: h.id,
        label: h.label,
        harmonicMultiple: k,
        periodYears: Math.round(h.periodYears * 10000) / 10000,
        errorYears: Math.round(err * 10000) / 10000,
      });
    }
  }
  return matches;
}

/* ============================================================================
 * 3. EXACT PIECEWISE MAYAN 13-BAKTUN (1,872,000-DAY) CLOCK & 670/1229 HARMONICS
 * ============================================================================ */

export const MAYAN_BAKTUN_DAYS = 144_000;
export const MAYAN_13_BAKTUN_TOTAL_DAYS = 13 * MAYAN_BAKTUN_DAYS; // 1,872,000
export const PIECEWISE_SEG1_BAKTUNS = 6;
export const PIECEWISE_SEG2_BAKTUNS = 7;
export const PIECEWISE_SEG1_DAYS = PIECEWISE_SEG1_BAKTUNS * MAYAN_BAKTUN_DAYS; // 864,000
export const PIECEWISE_SEG2_DAYS = PIECEWISE_SEG2_BAKTUNS * MAYAN_BAKTUN_DAYS; // 1,008,000
export const PIECEWISE_START_ASTRO_YEAR = -3113.0; // 3114 BCE in Astronomical Year Zero
export const PIECEWISE_TRANSITION_ASTRO_YEAR = -713.0; // -3113.0 + 864000 / 360 = -713.0
export const JULIAN_YEAR_DAYS = 365.25;
export const TROPICAL_YEAR_DAYS = 365.24219;

function decimalYearToMonthLabel(decimalYear) {
  const yr = Math.floor(decimalYear);
  const frac = decimalYear - yr;
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  const mIdx = Math.max(0, Math.min(11, Math.floor(frac * 12)));
  const day = Math.max(
    1,
    Math.min(31, Math.round((frac * 12 - mIdx) * 30.4375) + 1),
  );
  return `${months[mIdx]} ${day}, ${yr} CE`;
}

/**
 * Exact Piecewise Mayan 13-Baktun (`1,872,000`-Day) Clock:
 *   Segment 1 (`6` Baktuns = `864,000d` @ `360d/yr` = `2,400.0` exact yrs):
 *     `-3113.0 + 2400.0 = -713.0` (`713 BCE` transition)
 *   Segment 2 (`7` Baktuns = `1,008,000d` post-`-713.0`):
 *     Julian (`365.25 d/yr`):   `-713.0 + 1008000 / 365.25   = +2046.7536 CE` (Oct 2046)
 *     Tropical (`365.24219`):   `-713.0 + 1008000 / 365.24219 = +2046.8126 CE` (late Oct 2046)
 *
 * Explicitly avoids double-adding `+1` year across the BCE/CE boundary into `2047`,
 * reporting both `ASTRONOMICAL_YEAR_ZERO` and `SIGNED_HISTORICAL_NO_YEAR_ZERO`
 * cleanly alongside the `670-yr` Sumerian Shar and `1,229-yr` 5-step Cornerstone stamp.
 */
export function computePiecewiseBaktunClock({ currentYear = null } = {}) {
  const nowDate = new Date();
  const effCurrentYear = Number.isFinite(Number(currentYear))
    ? Number(currentYear)
    : nowDate.getUTCFullYear() +
      (nowDate.getUTCMonth() + nowDate.getUTCDate() / 30.4375) / 12;

  const seg1Years = PIECEWISE_SEG1_DAYS / 360; // 2400.0 exact
  const transitionYear = PIECEWISE_START_ASTRO_YEAR + seg1Years; // -713.0 exact
  const seg2YearsJulian = PIECEWISE_SEG2_DAYS / JULIAN_YEAR_DAYS; // 2759.7535934...
  const seg2YearsTropical = PIECEWISE_SEG2_DAYS / TROPICAL_YEAR_DAYS; // 2759.8126054...
  const endJulianYear = transitionYear + seg2YearsJulian; // +2046.7535934...
  const endTropicalYear = transitionYear + seg2YearsTropical; // +2046.8126054...

  const round4 = (v) => Math.round(v * 10_000) / 10_000;
  const remainingJulianYears = Math.max(0, endJulianYear - effCurrentYear);
  const remainingTropicalYears = Math.max(0, endTropicalYear - effCurrentYear);
  const remainingPhoenixYears = Math.max(0, 2040.37 - effCurrentYear);

  const sumerianSharYears = 241_200 / 360; // 670 exact
  const cornerstone5StepEnd = -4039 + 5 * 1229; // +2106 exact

  return {
    totalBaktuns: 13,
    totalDays: MAYAN_13_BAKTUN_TOTAL_DAYS,
    doubleOffsetSlipPrevented: true,
    segment1: {
      baktuns: PIECEWISE_SEG1_BAKTUNS,
      days: PIECEWISE_SEG1_DAYS,
      daysPerYear: 360,
      exactYears: seg1Years,
      startAstroYear: PIECEWISE_START_ASTRO_YEAR,
      endAstroYear: transitionYear,
      equation: '-3113.0 + 864000 / 360 = -713.0',
    },
    segment2: {
      baktuns: PIECEWISE_SEG2_BAKTUNS,
      days: PIECEWISE_SEG2_DAYS,
      julianDaysPerYear: JULIAN_YEAR_DAYS,
      tropicalDaysPerYear: TROPICAL_YEAR_DAYS,
      julianYears: round4(seg2YearsJulian),
      tropicalYears: round4(seg2YearsTropical),
      julianEndYear: round4(endJulianYear),
      tropicalEndYear: round4(endTropicalYear),
      julianEndLabel: decimalYearToMonthLabel(endJulianYear),
      tropicalEndLabel: decimalYearToMonthLabel(endTropicalYear),
      julianEquation: `-713.0 + 1008000 / 365.25 = +${round4(endJulianYear)} CE`,
      tropicalEquation: `-713.0 + 1008000 / 365.24219 = +${round4(endTropicalYear)} CE`,
    },
    conventions: {
      [EPOCH_CONVENTIONS.ASTRONOMICAL_YEAR_ZERO]: {
        start: -3113.0,
        startLabel: '3114 BCE (astro -3113.0)',
        transition: -713.0,
        transitionLabel: '714 BCE / Archaix 713 BCE transition (astro -713.0)',
        julianTerminus: round4(endJulianYear),
        tropicalTerminus: round4(endTropicalYear),
        note: 'Continuous astronomical number line (1 BCE = 0): zero +1 yr double-offset slip into 2047.',
      },
      [EPOCH_CONVENTIONS.SIGNED_HISTORICAL_NO_YEAR_ZERO]: {
        start: -3114,
        startLabel: '3114 BCE (historical signed -3114)',
        transition: -713,
        transitionLabel: '713 BCE (signed -713 anchor)',
        julianTerminus: round4(endJulianYear),
        tropicalTerminus: round4(endTropicalYear),
        note: 'Anchored directly at signed -713 without adding a second +1 yr crossing offset, converging identically on Oct 2046 CE.',
      },
    },
    harmonics: {
      sumerianShar: {
        days: 241_200,
        sacredYearDays: 360,
        exactYears: sumerianSharYears,
        equation: '241,200 / 360 = 670 yr',
      },
      cornerstone1229FiveStep: {
        startSignedYear: -4039,
        stepYears: 1229,
        steps: 5,
        computedEndYear: cornerstone5StepEnd,
        exact: cornerstone5StepEnd === 2106,
        equation: '-4039 + 5 * 1229 = +2106',
      },
    },
    countdown: {
      fromYear: round4(effCurrentYear),
      toPhoenixMay2040Years: round4(remainingPhoenixYears),
      toBaktunOct2046JulianYears: round4(remainingJulianYears),
      toBaktunOct2046JulianDays: Math.round(
        remainingJulianYears * JULIAN_YEAR_DAYS,
      ),
      toBaktunOct2046TropicalYears: round4(remainingTropicalYears),
      toBaktunOct2046TropicalDays: Math.round(
        remainingTropicalYears * TROPICAL_YEAR_DAYS,
      ),
    },
  };
}

/* ============================================================================
 * 4. MULTI-EPICENTER WAVE-INTERFERENCE SOLVER (T' = 2E - T) & N=1,000 NULL
 * ============================================================================ */

export const EPICENTER_LATTICE_14 = Object.freeze([
  Object.freeze({
    id: 'E_2239BCE',
    year: -2238,
    label: '2239 BCE Great Deluge',
  }),
  Object.freeze({
    id: 'E_522',
    year: 522,
    label: '522 CE Phoenix–Nemesis Lock',
  }),
  Object.freeze({
    id: 'E_1054',
    year: 1054,
    label: '1054 CE Crab / Miyake Spike',
  }),
  Object.freeze({
    id: 'E_1202',
    year: 1202,
    label: '1202 CE Levant Megathrust',
  }),
  Object.freeze({ id: 'E_1290', year: 1290, label: '1290 CE Phoenix Anchor' }),
  Object.freeze({ id: 'E_1293', year: 1293, label: '1293 CE Kamakura Quake' }),
  Object.freeze({
    id: 'E_1656_5',
    year: 1656.5,
    label: '1656.5 CE (1561–1752 Sky-Construct Midpoint)',
  }),
  Object.freeze({
    id: 'E_1859',
    year: 1859,
    label: '1859 CE Carrington Superstorm',
  }),
  Object.freeze({
    id: 'E_1902',
    year: 1902,
    label: '1902 CE Pelée / Santa María',
  }),
  Object.freeze({
    id: 'E_1908',
    year: 1908,
    label: '1908 CE Tunguska Airburst',
  }),
  Object.freeze({
    id: 'E_1933',
    year: 1933,
    label: '1933 CE Dayton Miller Apex',
  }),
  Object.freeze({
    id: 'E_1971',
    year: 1971,
    label: '1971 CE Isometric Mirror Anchor',
  }),
  Object.freeze({
    id: 'E_1973',
    year: 1973,
    label: '1973 CE Macro Reset Pivot',
  }),
  Object.freeze({
    id: 'E_1998',
    year: 1998,
    label: '1998 CE Isometric Mirror Anchor',
  }),
]);

function createMulberry32(seed) {
  let state = Number(seed) >>> 0 || 2046;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Evaluate palindromic mirror epochs `T' = 2E - T` across one, several, or all
 * 14 canonical epicenters (plus optional custom `E`), find compound multi-wave
 * intersections against H3 catalog nodes, and run a deterministic seeded
 * `N = 1,000` shifted-epicenter permutation null.
 */
export function evaluatePalindromicWaveInterference({
  forwardYear = 2040,
  epicenters = EPICENTER_LATTICE_14,
  customEpicenter = null,
  catalogNodes = [],
  toleranceYears = 2.0,
  runPermutationNull = true,
  permutations = 1000,
  seed = 2046,
  includeMsrfCrossCheck = true,
} = {}) {
  const T = Number(forwardYear);
  if (!Number.isFinite(T)) {
    return { ok: false, error: 'Finite forwardYear T is required' };
  }
  const tol = Math.max(0.1, Number(toleranceYears) || 2.0);
  const activeEpicenters = (
    Array.isArray(epicenters) && epicenters.length > 0
      ? epicenters
      : EPICENTER_LATTICE_14
  ).map((e, idx) =>
    typeof e === 'number'
      ? { id: `E_CUSTOM_${idx + 1}`, year: e, label: `Epicenter ${e}` }
      : {
          id: String(e.id || `E_${e.year}`),
          year: Number(e.year),
          label: String(e.label || `Epicenter ${e.year}`),
        },
  );
  if (
    customEpicenter !== null &&
    customEpicenter !== undefined &&
    customEpicenter !== ''
  ) {
    const ce = parseFlexibleHistoricalYear(customEpicenter);
    if (
      ce !== null &&
      !activeEpicenters.some((e) => Math.abs(e.year - ce) < 1e-6)
    ) {
      activeEpicenters.push({
        id: `E_CUSTOM_${ce}`,
        year: ce,
        label: `Custom Epicenter ${ce}`,
      });
    }
  }

  const nodeYears = (Array.isArray(catalogNodes) ? catalogNodes : [])
    .filter((n) => n && Number.isFinite(Number(n.year)))
    .map((n) => ({
      id: n.id,
      catalogId: n.catalogId,
      title: n.title,
      year: Number(n.year),
      displayDate: n.displayDate || String(n.year),
      lat: n.lat,
      lon: n.lon,
      h3Res4: n.h3Res4 || null,
      epistemicBadge: n.epistemicBadge || 'COMPETING_HYPOTHESIS',
    }));

  const waves = activeEpicenters.map((ep) => {
    const mirrorYear = Math.round((2 * ep.year - T) * 1000) / 1000;
    const halfSpan = Math.round(Math.abs(T - ep.year) * 1000) / 1000;
    const fullSpan = Math.round(Math.abs(T - mirrorYear) * 1000) / 1000;
    const matchedNodes = nodeYears.filter(
      (n) => Math.abs(n.year - mirrorYear) <= tol,
    );
    const halfHolo = lookupHoloflectiveSum(Math.round(halfSpan), {
      includeMsrfCrossCheck,
    });
    const fullHolo = lookupHoloflectiveSum(Math.round(fullSpan), {
      includeMsrfCrossCheck,
    });
    const harmonics = evaluateCycleHarmonicsForSpan(fullSpan, {
      toleranceYears: Math.max(0.75, tol * 0.5),
    });
    return {
      epicenterId: ep.id,
      epicenterYear: ep.year,
      epicenterLabel: ep.label,
      forwardYear: T,
      mirrorYear,
      halfSpanYears: halfSpan,
      fullSpanYears: fullSpan,
      matchedNodeCount: matchedNodes.length,
      matchedNodes,
      holoflectiveHalfSpan: halfHolo.matched ? halfHolo : null,
      holoflectiveFullSpan: fullHolo.matched ? fullHolo : null,
      harmonics,
    };
  });

  // Compound multi-wave intersections (matched catalog nodes or close mirror clusters)
  const hitByNodeId = new Map();
  for (const w of waves) {
    for (const node of w.matchedNodes) {
      if (!hitByNodeId.has(node.id)) {
        hitByNodeId.set(node.id, {
          node,
          epicenters: [],
        });
      }
      hitByNodeId.get(node.id).epicenters.push({
        epicenterId: w.epicenterId,
        epicenterYear: w.epicenterYear,
        mirrorYear: w.mirrorYear,
      });
    }
  }
  const matchedNodeIds = [...hitByNodeId.keys()];
  const compoundIntersections = [...hitByNodeId.values()]
    .filter((entry) => entry.epicenters.length >= 2)
    .sort((a, b) => b.epicenters.length - a.epicenters.length);

  const observedHitCount = waves.reduce((s, w) => s + w.matchedNodeCount, 0);

  let permutationNull = null;
  if (runPermutationNull) {
    const trials = Math.max(
      100,
      Math.min(5000, Math.floor(Number(permutations) || 1000)),
    );
    const rng = createMulberry32(seed);
    let geObserved = 0;
    let sumNull = 0;
    let sumSqNull = 0;
    const rawYears = nodeYears.map((n) => n.year);
    const baseE = activeEpicenters.map((e) => e.year);

    for (let tr = 0; tr < trials; tr += 1) {
      let trialHits = 0;
      for (let ei = 0; ei < baseE.length; ei += 1) {
        const shift = (rng() * 2 - 1) * 120; // uniform [-120, +120] yr shift
        const permMirror = 2 * (baseE[ei] + shift) - T;
        for (let ni = 0; ni < rawYears.length; ni += 1) {
          if (Math.abs(rawYears[ni] - permMirror) <= tol) {
            trialHits += 1;
          }
        }
      }
      sumNull += trialHits;
      sumSqNull += trialHits * trialHits;
      if (trialHits >= observedHitCount) geObserved += 1;
    }

    const meanNull = sumNull / trials;
    const variance = Math.max(0, sumSqNull / trials - meanNull * meanNull);
    const sdNull = Math.sqrt(variance);
    const empiricalPValue = (geObserved + 1) / (trials + 1);
    const zScore = sdNull > 1e-9 ? (observedHitCount - meanNull) / sdNull : 0;

    permutationNull = {
      model: 'SHIFTED_EPICENTER_PERMUTATION_NULL',
      trials,
      seed,
      shiftRangeYears: 120,
      observedHits: observedHitCount,
      meanNullHits: Math.round(meanNull * 10000) / 10000,
      sdNullHits: Math.round(sdNull * 10000) / 10000,
      empiricalPValue: Math.round(empiricalPValue * 100000) / 100000,
      zScore: Math.round(zScore * 1000) / 1000,
      significantAt005: empiricalPValue <= 0.05 && observedHitCount > meanNull,
    };
  }

  return {
    ok: true,
    formula: "T' = 2E - T",
    forwardYear: T,
    toleranceYears: tol,
    epicenterCount: activeEpicenters.length,
    observedHitCount,
    matchedNodeIds,
    compoundIntersections,
    waves,
    permutationNull,
  };
}

/* ============================================================================
 * 5. TRUE YEAR-UNIT `1 AXIAL ROTATION = 1 YEAR` OPHIS V12 EVALUATOR
 * ============================================================================ */

/**
 * Parse raw historical years (`522`, `1561`, `1656.5`, `-5238`, `2239 BCE`,
 * `1971 CE`, `May 2040 CE`) OR ISO `YYYY-MM-DD` converted to decimal years.
 */
export function parseFlexibleHistoricalYear(rawInput) {
  if (typeof rawInput === 'number' && Number.isFinite(rawInput)) {
    return rawInput;
  }
  const str = String(rawInput ?? '').trim();
  if (!str) return null;

  // ISO YYYY-MM-DD (including optional leading minus for BCE ISO dates)
  const isoMatch = /^(-?\d{1,5})-(\d{2})-(\d{2})$/.exec(str);
  if (isoMatch) {
    const yr = Number.parseInt(isoMatch[1], 10);
    const mo = Number.parseInt(isoMatch[2], 10);
    const dy = Number.parseInt(isoMatch[3], 10);
    if (mo >= 1 && mo <= 12 && dy >= 1 && dy <= 31) {
      const monthDays = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
      const isLeap = (yr % 4 === 0 && yr % 100 !== 0) || yr % 400 === 0;
      const doy = monthDays[mo - 1] + dy + (isLeap && mo > 2 ? 1 : 0);
      const denom = isLeap ? 366 : 365;
      const frac = (doy - 0.5) / denom;
      return Math.round((yr + frac) * 10000) / 10000;
    }
  }

  // Raw numeric year (e.g. `522`, `1561`, `1656.5`, `-5238`)
  if (/^[+-]?\d+(?:\.\d+)?$/.test(str)) {
    const num = Number(str);
    return Number.isFinite(num) ? num : null;
  }

  // Historical expressions (`2239 BCE`, `1971 CE`, `May 2040 CE`, etc.)
  const parsed = parseEpochDateToken(
    str,
    EPOCH_CONVENTIONS.ASTRONOMICAL_YEAR_ZERO,
  );
  if (parsed && Number.isFinite(parsed.decimalYear)) {
    return parsed.decimalYear;
  }
  return null;
}

const MACRO_ANCHOR_SET = new Set(MACRO_MSRF_ANCHORS_6OF6.map((a) => a.value));

/**
 * Execute Ophis v12 scalar operators in true `1 Axial Rotation = 1 Year`
 * (Fractal Year Scale) mode: accepts raw historical years OR `YYYY-MM-DD`,
 * computes ordered year deltas `Y_yr = X2 - X1`, feeds `Y_yr` directly as
 * `1 unit = 1 axial rotation` through Ophis v12 scalar operators, checks
 * `631-MSRF` 6-filter classification, `3024/20736/22680` macro anchors, and
 * `63`-pair Holoflective Sums/Projections (`Z = X2 + rev(Y)`).
 */
export function evaluateOphisYearUnitMode({
  inputs = [],
  name = 'O.L.I.V. Year-Unit Fractal Container',
  layer = 'OBJECTIVE_EVENT',
  referenceNow = null,
} = {}) {
  const c = getV12RuntimeConstants();
  const OPH_PI = Number(c.OPH_PI) || 3.14;
  const OPH_PHI = Number(c.OPH_PHI) || 1.61803398875;
  const OPH_CRV = Number(c.OPH_CRV) || 5.08;
  const OPH_HEP = Number(c.OPH_HEP) || 7.01;
  const msrf = loadMsrf631Hierarchy();

  const parsedEntries = [];
  for (const raw of Array.isArray(inputs) ? inputs : []) {
    const yr = parseFlexibleHistoricalYear(raw);
    if (yr !== null) {
      parsedEntries.push({ raw: String(raw).trim(), year: yr });
    }
  }
  parsedEntries.sort((a, b) => a.year - b.year);

  // Deduplicate exact identical years
  const uniqueYears = [];
  for (const entry of parsedEntries) {
    const prev = uniqueYears[uniqueYears.length - 1];
    if (!prev || Math.abs(entry.year - prev.year) > 1e-6) {
      uniqueYears.push(entry);
    }
  }

  if (uniqueYears.length < 2) {
    return {
      ok: false,
      unitScale: 'YEAR_UNIT',
      error:
        'At least 2 distinct historical years (e.g. 522, 1561, 1656.5, 2239 BCE) or YYYY-MM-DD dates are required.',
    };
  }

  // Exact Ophis v12 16 scalar operators mapped onto 1 Axial Rotation = 1 Year
  const yearOperators = [
    { id: 'O1', label: 'Y * 1', fn: (y) => y },
    { id: 'O2', label: 'Y * 2', fn: (y) => y * 2 },
    { id: 'O3', label: 'Y / 2', fn: (y) => y / 2 },
    { id: 'O4', label: 'Y * PHI (1.618034)', fn: (y) => y * OPH_PHI },
    { id: 'O5', label: 'Y / PHI (1.618034)', fn: (y) => y / OPH_PHI },
    { id: 'O6', label: 'Y * PI (3.14)', fn: (y) => y * OPH_PI },
    { id: 'O7', label: 'Y / PI (3.14)', fn: (y) => y / OPH_PI },
    { id: 'O8', label: 'Y * CRV (5.08)', fn: (y) => y * OPH_CRV },
    { id: 'O9', label: 'Y / CRV (5.08)', fn: (y) => y / OPH_CRV },
    { id: 'O10', label: 'Y * HEP (7.01)', fn: (y) => y * OPH_HEP },
    { id: 'O11', label: 'Y / HEP (7.01)', fn: (y) => y / OPH_HEP },
    {
      id: 'O12',
      label: 'rev(round(Y)) [Holoflective]',
      fn: (y) => reverseDigitsInt(Math.round(y)),
    },
    { id: 'O13', label: 'Y * 0.360 (Sacred)', fn: (y) => y * 0.36 },
    { id: 'O14', label: 'Y / 0.360 (Sacred)', fn: (y) => y / 0.36 },
    {
      id: 'O15',
      label: 'Y * PHI2 (2.618034)',
      fn: (y) => y * OPH_PHI * OPH_PHI,
    },
    {
      id: 'O16',
      label: 'Y / PHI2 (2.618034)',
      fn: (y) => y / (OPH_PHI * OPH_PHI),
    },
  ];

  // Phase 3B.3.1 (4B): Canonical Holoflective Sums/Projections strictly cover
  // the 63 canonical Holoflective Sum pairs, the 2178 Immortal Loop, and
  // explicit Z = X2 + rev(Y) Holofractal Projections. Non-canonical 631-MSRF
  // reversible pairs (e.g. 89↔98, 396↔693) are separated into `msrf631Reversals`.
  const isCanonicalHoloflectiveHit = (hit) =>
    Boolean(
      hit?.matched &&
      (hit.classification === 'CANONICAL_HOLOFLECTIVE_SUM_63' ||
        hit.classification === 'IMMORTAL_LOOP_2178' ||
        hit.classification === 'HOLOFRACTAL_PROJECTION'),
    );

  const buckets = new Map();
  const pairDiagnostics = [];

  for (let i = 0; i < uniqueYears.length; i += 1) {
    for (let j = i + 1; j < uniqueYears.length; j += 1) {
      const x1 = uniqueYears[i].year;
      const x2 = uniqueYears[j].year;
      const ySpan = Math.round((x2 - x1) * 1000) / 1000;
      if (ySpan <= 0) continue;
      const yInt = Math.round(ySpan);
      const yMsrf = msrf.lookup(yInt);
      const ySix = classifyMsrfSixFilters(yInt);
      const yHolo = lookupHoloflectiveSum(yInt);
      const yMacroAnchor = MACRO_ANCHOR_SET.has(yInt);
      const yHarmonics = evaluateCycleHarmonicsForSpan(ySpan);

      pairDiagnostics.push({
        x1,
        x2,
        yYears: ySpan,
        yInt,
        isMsrf631: Boolean(yMsrf),
        msrfTier: yMsrf?.tier ?? null,
        sixFilters: ySix.matchedFamilies || [],
        isMacroAnchor6of6: yMacroAnchor,
        holoflective: isCanonicalHoloflectiveHit(yHolo) ? yHolo : null,
        msrf631Reversal:
          yHolo.matched && !isCanonicalHoloflectiveHit(yHolo) ? yHolo : null,
        harmonics: yHarmonics,
      });

      for (const op of yearOperators) {
        const deltaProj = op.fn(ySpan);
        if (
          !Number.isFinite(deltaProj) ||
          deltaProj <= 0 ||
          deltaProj > 25_000
        ) {
          continue;
        }
        const zRaw = x2 + deltaProj;
        const zBucket = Math.round(zRaw * 2) / 2; // 0.5-year resolution
        const deltaInt = Math.round(deltaProj);
        const deltaMsrf = msrf.lookup(deltaInt);
        const deltaHolo = lookupHoloflectiveSum(deltaInt);
        const deltaMacro = MACRO_ANCHOR_SET.has(deltaInt);

        if (!buckets.has(zBucket)) {
          buckets.set(zBucket, {
            projectedYear: zBucket,
            displayYear:
              zBucket < 1
                ? `${Math.abs(Math.round(zBucket - 1))} BCE`
                : `${zBucket} CE`,
            score: 0,
            hitCount: 0,
            msrfHits: 0,
            msrfNumbers: new Set(),
            macroAnchors: new Set(),
            holoflectiveHits: [],
            msrf631Reversals: [],
            operators: [],
          });
        }
        const b = buckets.get(zBucket);
        b.hitCount += 1;
        let pts = 1;
        if (yMsrf) {
          pts += 2;
          b.msrfHits += 1;
          b.msrfNumbers.add(yInt);
        }
        if (deltaMsrf) {
          pts += 2;
          b.msrfHits += 1;
          b.msrfNumbers.add(deltaInt);
        }
        if (yMacroAnchor) {
          pts += 5;
          b.macroAnchors.add(yInt);
        }
        if (deltaMacro) {
          pts += 5;
          b.macroAnchors.add(deltaInt);
        }
        if (yHolo.matched) {
          pts += yHolo.isMajorOrderOfMagnitude ? 4 : 2;
          const rec = {
            value: yInt,
            classification: yHolo.classification,
            pair: yHolo.pair,
          };
          if (isCanonicalHoloflectiveHit(yHolo)) {
            b.holoflectiveHits.push(rec);
          } else {
            b.msrf631Reversals.push(rec);
          }
        }
        if (deltaHolo.matched) {
          pts += deltaHolo.isMajorOrderOfMagnitude ? 4 : 2;
          const rec = {
            value: deltaInt,
            classification: deltaHolo.classification,
            pair: deltaHolo.pair,
          };
          if (isCanonicalHoloflectiveHit(deltaHolo)) {
            b.holoflectiveHits.push(rec);
          } else {
            b.msrf631Reversals.push(rec);
          }
        }
        if (op.id === 'O12') {
          const revVal = Math.round(deltaProj);
          if (revVal > 0 && revVal !== yInt) {
            b.holoflectiveHits.push({
              value: revVal,
              classification: 'HOLOFRACTAL_PROJECTION',
              pair: [yInt, revVal],
            });
          }
        }
        b.score += pts;
        if (b.operators.length < 12) {
          b.operators.push({
            op: op.id,
            label: op.label,
            x1,
            x2,
            yYears: ySpan,
            deltaYears: Math.round(deltaProj * 100) / 100,
            zExact: Math.round(zRaw * 100) / 100,
          });
        }
      }
    }
  }

  const YEAR_OP_SYMBOL_MAP = {
    O4: 'Y * PHI',
    O5: 'Y / PHI',
    O6: 'Y * PI',
    O7: 'Y / PI',
    O8: 'Y * CRV',
    O9: 'Y / CRV',
    O10: 'Y * HEP',
    O11: 'Y / HEP',
    O13: 'Y * 0.360',
    O14: 'Y / 0.360',
    O15: 'Y * PHI2',
    O16: 'Y / PHI2',
  };

  const formatYearOpProvenance = (opRec) => {
    if (!opRec) return '';
    const yStr = String(opRec.yYears);
    const zStr = String(opRec.zExact);
    if (opRec.op === 'O1') {
      return `From ${opRec.x1}→${opRec.x2} (Y=${yStr}): ${opRec.x2} + ${yStr} = ${zStr}`;
    }
    if (opRec.op === 'O2') {
      return `From ${opRec.x1}→${opRec.x2} (Y=${yStr}): ${opRec.x2} + 2×${yStr} = ${zStr}`;
    }
    if (opRec.op === 'O3') {
      return `From ${opRec.x1}→${opRec.x2} (Y=${yStr}): ${opRec.x2} + ${yStr}/2 = ${zStr}`;
    }
    if (opRec.op === 'O12') {
      return `From ${opRec.x1}→${opRec.x2} (Y=${yStr}): ${opRec.x2} + rev(${Math.round(opRec.yYears)})=${opRec.deltaYears} → ${zStr}`;
    }
    const shortOp =
      YEAR_OP_SYMBOL_MAP[opRec.op] ||
      String(opRec.label || opRec.op)
        .replace(/\s*\([^)]*\)/g, '')
        .trim();
    return `From ${opRec.x1}→${opRec.x2} (Y=${yStr}): ${opRec.x2} + ${shortOp} (${opRec.deltaYears}) = ${zStr}`;
  };

  const xEarliestYear = uniqueYears[0].year;
  const xLatestYear = uniqueYears[uniqueYears.length - 1].year;
  const refNowMs =
    referenceNow !== null && Number.isFinite(Number(referenceNow))
      ? Number(referenceNow)
      : Date.now();
  const referenceYear = new Date(refNowMs).getUTCFullYear();

  const dedupePairList = (list) => {
    const seen = new Set();
    const out = [];
    for (const h of list) {
      const key = `${h.value}|${Array.isArray(h.pair) ? h.pair.join('/') : h.classification}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(h);
    }
    return out;
  };

  const topYearProjections = [...buckets.values()]
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.hitCount - a.hitCount ||
        a.projectedYear - b.projectedYear,
    )
    .slice(0, 64)
    .map((b) => {
      const msrfNumbers = [...b.msrfNumbers];
      const sixFilterTags = msrfNumbers.map((num) => ({
        number: num,
        ...classifyMsrfSixFilters(num),
      }));
      const dedupHolo = dedupePairList(b.holoflectiveHits);
      const dedupMsrfRev = dedupePairList(b.msrf631Reversals);
      const isHalfYearFractal = !Number.isInteger(b.projectedYear);
      const formulaProvenance = [
        ...new Set(b.operators.slice(0, 3).map(formatYearOpProvenance)),
      ].filter(Boolean);
      return {
        date: b.displayYear,
        projectedYear: b.projectedYear,
        isHalfYearFractal,
        halfYearLabel: isHalfYearFractal ? '~Mid-Year' : null,
        afterLatestX: b.projectedYear > xLatestYear,
        isForwardTarget: b.projectedYear >= referenceYear,
        score: b.score,
        hitCount: b.hitCount,
        msrfHits: b.msrfHits,
        msrfNumbers,
        sixFilterTags,
        macroAnchors: [...b.macroAnchors],
        holoflectiveHits: dedupHolo.slice(0, 8),
        msrf631Reversals: dedupMsrfRev.slice(0, 8),
        operators: b.operators,
        formulaProvenance,
        primaryProvenance: formulaProvenance[0] || '',
        hasTierVIIApex: msrfNumbers.some(
          (n) => (msrf.lookup(n)?.tier ?? 0) >= 7,
        ),
        lunarMatch: false,
        eclipseMatch: false,
      };
    });

  return {
    ok: true,
    mode: 'FORWARD_YEAR_UNIT',
    unitScale: 'YEAR_UNIT',
    scaleDescription: '1 Axial Rotation = 1 Year (Fractal Year Scale)',
    name,
    layer,
    xCount: uniqueYears.length,
    xEarliestYear,
    xLatestYear,
    referenceYear,
    parsedYears: uniqueYears,
    totalProjectedDates: buckets.size,
    pairDiagnostics,
    topHits: topYearProjections,
    baktunClock: computePiecewiseBaktunClock(),
    holoflectiveCatalogSummary: getCanonicalHoloflectiveSummary(),
    constants: { OPH_PI, OPH_PHI, OPH_CRV, OPH_HEP },
  };
}
