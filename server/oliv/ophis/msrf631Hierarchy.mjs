/**
 * Engine B (Part 1) — 631-Number 10D MSRF Magnitude Hierarchy & Number-Theoretic Analyzer.
 *
 * Parses `server/oliv/ophis/fixtures/MSRF_Magnitude_Calc-v3.xlsx` (`DataTables` sheet):
 *   - `MSRFDocs` (565 numbers, Tiers I–VII, Dimensions 1–10, 12 Fibonacci `'f'` flags)
 *   - `Version3Plus` (390 numbers, `Normal / Important / Vortex` categories & appScore)
 *   - Canonical union = 628 numbers + 3 post-2559 empirical discoveries (`2574, 6534, 21978`) = 631 unique numbers.
 *   - Exact Tier VII arithmetic bands:
 *       * 8D VII-Ceta  : [930, 1080, 1134, 1440, 1800]
 *       * 9D VII-Beta  : [840, 1242, 1296, 1680, 2160]
 *       * 10D VII-Alpha: [504, 1008, 1224, 1260, 1512, 2016, 2520]
 *   - Vortex Holography `n -> |n - reverse(n)|` immortal loop tags (`2178 <-> 6534`, `21978 <-> 65934`).
 *   - Triangular (`T(k) = k(k+1)/2`, 42/68 = 2.56x enrichment) and Kaprekar
 *     (`[9, 45, 55, 99, 297, 703, 999, 2223]`, 2.08x enrichment) tags.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readXlsxFile } from './xlsxReader.mjs';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_MSRF_XLSX_PATH = path.join(
  THIS_DIR,
  'fixtures',
  'MSRF_Magnitude_Calc-v3.xlsx',
);

export const POST_2559_EMPIRICAL_DISCOVERIES = Object.freeze([
  {
    value: 2574,
    tier: 7,
    dimensions: 8,
    appCategory: 'Post2559',
    note: 'Post-2559 empirical discovery (2574 = 2 * 1287, Vortex/9-harmonic extension)',
  },
  {
    value: 6534,
    tier: 7,
    dimensions: 9,
    appCategory: 'Post2559',
    note: 'Post-2559 Vortex Holography 4-digit immortal loop partner of 2178',
  },
  {
    value: 21978,
    tier: 7,
    dimensions: 10,
    appCategory: 'Post2559',
    note: 'Post-2559 Vortex Holography 5-digit immortal loop seed (21978 <-> 65934)',
  },
]);

export const TIER_VII_BANDS = Object.freeze({
  'VII-Ceta (8D)': Object.freeze([930, 1080, 1134, 1440, 1800]),
  'VII-Beta (9D)': Object.freeze([840, 1242, 1296, 1680, 2160]),
  'VII-Alpha (10D)': Object.freeze([504, 1008, 1224, 1260, 1512, 2016, 2520]),
});

export const KAPREKAR_SET_2559 = Object.freeze([
  9, 45, 55, 99, 297, 703, 999, 2223,
]);

export const FIBONACCI_12 = Object.freeze([
  8, 13, 21, 34, 55, 89, 144, 233, 377, 610, 987, 1597,
]);

export const HYDROGEN_SOLAR_HARMONIC_DAYS = 365.25 * (105 / 360); // 106.53125d

export const VORTEX_FRACTIONAL_12 = Object.freeze([
  21.7, 32.6, 43.5, 65.3, 76.2, 87.1, 217.8, 326.7, 435.6, 653.4, 762.3, 871.2,
]);

export const MSRF_SIX_FILTER_FAMILIES = Object.freeze({
  ANNULAR_CHRONOMETRIC: 'ANNULAR_CHRONOMETRIC',
  GEODETIC_MEGALITHIC: 'GEODETIC_MEGALITHIC',
  HYDROGEN_SPACING_ANGLE: 'HYDROGEN_SPACING_ANGLE',
  FIBONACCI_SEXAGESIMAL: 'FIBONACCI_SEXAGESIMAL',
  INTRA_DECIMAL_OCTAVE: 'INTRA_DECIMAL_OCTAVE',
  VORTEX_HOLOGRAPHY: 'VORTEX_HOLOGRAPHY',
});

export const MSRF_SIX_FILTER_LABELS = Object.freeze({
  ANNULAR_CHRONOMETRIC: 'Annular Chronometric (360*k & 365.25 Diurnal)',
  GEODETIC_MEGALITHIC: 'Geodetic Megalithic (72*k & 108*k Great Pyramid)',
  HYDROGEN_SPACING_ANGLE: 'Hydrogen Spacing Angle (105*k & 106.53125d)',
  FIBONACCI_SEXAGESIMAL: 'Fibonacci + Base-60 Sexagesimal (60*k & 12 Fib)',
  INTRA_DECIMAL_OCTAVE: 'Intra-Decimal Octave Matrix (n <-> 10n)',
  VORTEX_HOLOGRAPHY: 'Vortex Holography (Immortal Loop Ancestors + 12 Vortex)',
});

function buildDiurnalRoundedSet(maxDays = 2559) {
  const solar = 365.25;
  const steps = [
    solar,
    solar * 1.618,
    solar / 1.618,
    solar * 3.14,
    solar / 3.14,
  ];
  const out = new Set();
  for (const step of steps) {
    for (let n = 1; ; n += 1) {
      const rounded = Math.round(step * n);
      if (rounded > maxDays) break;
      out.add(rounded);
    }
  }
  return out;
}

function buildHydrogenSolarRoundedSet(maxDays = 2559) {
  const out = new Set();
  for (let k = 1; ; k += 1) {
    const rounded = Math.round(k * HYDROGEN_SOLAR_HARMONIC_DAYS);
    if (rounded > maxDays) break;
    out.add(rounded);
  }
  return out;
}

const DIURNAL_ROUNDED_SET = buildDiurnalRoundedSet(2559);
const HYDROGEN_SOLAR_ROUNDED_SET = buildHydrogenSolarRoundedSet(2559);
const FIBONACCI_12_SET = new Set(FIBONACCI_12);
const VORTEX_FRACTIONAL_SET = new Set(VORTEX_FRACTIONAL_12);

/**
 * Reverse the base-10 digits of a non-negative integer.
 *
 * @param {number} n
 * @returns {number}
 */
export function reverseDigitsInt(n) {
  const s = String(Math.abs(Math.trunc(n)));
  return Number.parseInt(s.split('').reverse().join(''), 10);
}

/**
 * One step of Vortex Holography: `n -> |n - reverse(n)|`.
 *
 * @param {number} n
 * @returns {number}
 */
export function vortexHolographyStep(n) {
  const k = Math.abs(Math.trunc(n));
  return Math.abs(k - reverseDigitsInt(k));
}

/**
 * Trace the Vortex Holography orbit starting from `n` until it terminates at 0
 * or enters a cycle (identifying the 4-digit `2178 <-> 6534` and 5-digit
 * `21978 <-> 65934` immortal loops).
 *
 * @param {number} start
 * @param {number} [maxSteps]
 */
export function traceVortexHolography(start, maxSteps = 64) {
  const seen = new Map();
  const sequence = [];
  let cur = Math.abs(Math.trunc(start));

  for (let step = 0; step <= maxSteps; step += 1) {
    if (seen.has(cur)) {
      const cycleStart = seen.get(cur);
      const cycle = sequence.slice(cycleStart);
      const cycleKey = [...cycle].sort((a, b) => a - b).join('<->');
      let immortalLoopTag = null;
      if (cycleKey === '2178<->6534') {
        immortalLoopTag = 'IMMORTAL_LOOP_2178_6534';
      } else if (cycleKey === '21978<->65934') {
        immortalLoopTag = 'IMMORTAL_LOOP_21978_65934';
      }
      return {
        start: Math.abs(Math.trunc(start)),
        sequence,
        cycle,
        isImmortalLoop: cycle.length >= 2 && cycle[0] !== 0,
        immortalLoopTag,
      };
    }
    seen.set(cur, sequence.length);
    sequence.push(cur);
    if (cur === 0) {
      return {
        start: Math.abs(Math.trunc(start)),
        sequence,
        cycle: [0],
        isImmortalLoop: false,
        immortalLoopTag: null,
      };
    }
    cur = vortexHolographyStep(cur);
  }

  return {
    start: Math.abs(Math.trunc(start)),
    sequence,
    cycle: [],
    isImmortalLoop: false,
    immortalLoopTag: null,
  };
}

/**
 * Exact triangular number test: `n = k*(k+1)/2` for positive integer `k`.
 *
 * @param {number} n
 * @returns {boolean}
 */
export function isTriangularNumber(n) {
  if (!Number.isInteger(n) || n <= 0) return false;
  const disc = 1 + 8 * n;
  const root = Math.round(Math.sqrt(disc));
  return root * root === disc && (root - 1) % 2 === 0;
}

/**
 * Exact Kaprekar number test in `[1..2559]` (`n^2` split into right `d` digits + left).
 *
 * @param {number} n
 * @returns {boolean}
 */
export function isKaprekarNumber(n) {
  if (!Number.isInteger(n) || n <= 0) return false;
  if (n === 1) return true;
  const sq = String(n * n);
  const d = String(n).length;
  const right = Number.parseInt(sq.slice(-d), 10);
  const left = sq.length > d ? Number.parseInt(sq.slice(0, -d), 10) : 0;
  return right > 0 && left + right === n;
}

function classifyTierVIIBand(val, dims) {
  if (dims === 10 || TIER_VII_BANDS['VII-Alpha (10D)'].includes(val)) {
    return 'VII-Alpha (10D)';
  }
  if (dims === 9 || TIER_VII_BANDS['VII-Beta (9D)'].includes(val)) {
    return 'VII-Beta (9D)';
  }
  if (dims === 8 || TIER_VII_BANDS['VII-Ceta (8D)'].includes(val)) {
    return 'VII-Ceta (8D)';
  }
  return null;
}

function normalizeNumKey(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return Number.isInteger(n) ? n : Math.round(n * 10000) / 10000;
}

let cachedHierarchy = null;

/**
 * Load and parse the complete 631-number 10D MSRF Magnitude Hierarchy directly
 * from `MSRF_Magnitude_Calc-v3.xlsx`.
 *
 * @param {string} [xlsxPath]
 */
export function loadMsrf631Hierarchy(xlsxPath = DEFAULT_MSRF_XLSX_PATH) {
  if (xlsxPath === DEFAULT_MSRF_XLSX_PATH && cachedHierarchy) {
    return cachedHierarchy;
  }

  const wb = readXlsxFile(xlsxPath);
  const rows = wb.sheets.DataTables || [];

  const msrfDocsMap = new Map();
  const v3PlusMap = new Map();

  for (const row of rows) {
    if (row.rowNumber < 26) continue;
    const { cells } = row;
    if (cells.L?.value != null) {
      const key = normalizeNumKey(cells.L.value);
      if (key !== null) {
        msrfDocsMap.set(key, {
          fib: Number.parseInt(cells.M?.value || '0', 10) === 1,
          tier: Number.parseInt(cells.N?.value || '0', 10),
          dimensions: Number.parseInt(cells.O?.value || '0', 10),
        });
      }
    }
    if (cells.AG?.value != null) {
      const key = normalizeNumKey(cells.AG.value);
      if (key !== null) {
        v3PlusMap.set(key, {
          appCategory: String(cells.AH?.value || 'Normal'),
          appScore: Number.parseFloat(cells.AI?.value || '1'),
        });
      }
    }
  }

  const canonicalUnionKeys = [
    ...new Set([...msrfDocsMap.keys(), ...v3PlusMap.keys()]),
  ].sort((a, b) => a - b);

  const entriesByValue = new Map();
  const kaprekarSet = new Set(KAPREKAR_SET_2559);

  const allValueSet = new Set([
    ...canonicalUnionKeys,
    ...POST_2559_EMPIRICAL_DISCOVERIES.map((d) => d.value),
  ]);

  for (const val of canonicalUnionKeys) {
    const doc = msrfDocsMap.get(val) || null;
    const v3 = v3PlusMap.get(val) || null;
    const isInt = Number.isInteger(val);
    const vortexTrace = isInt ? traceVortexHolography(val) : null;
    const dims = doc ? doc.dimensions : null;
    const tier = doc ? doc.tier : null;
    const sixFilters = classifyMsrfSixFilters(val, {
      catalogSet: allValueSet,
      vortexTrace,
      appCategory: v3 ? v3.appCategory : 'DocsOnly',
      isFibonacci: doc ? doc.fib : false,
    });

    entriesByValue.set(val, {
      value: val,
      isInteger: isInt,
      inMsrfDocs: doc !== null,
      inVersion3Plus: v3 !== null,
      isPost2559Discovery: false,
      tier,
      dimensions: dims,
      tierVIIBand: classifyTierVIIBand(val, dims),
      appCategory: v3 ? v3.appCategory : 'DocsOnly',
      appScore: v3 ? v3.appScore : 0,
      isFibonacci: doc ? doc.fib : false,
      isTriangular: isInt ? isTriangularNumber(val) : false,
      isKaprekar: isInt ? kaprekarSet.has(val) : false,
      vortexImmortalLoop: vortexTrace?.immortalLoopTag || null,
      filterFamilies: sixFilters.families,
      filterFlags: sixFilters.flags,
      octavePartner: sixFilters.octavePartner,
    });
  }

  for (const disc of POST_2559_EMPIRICAL_DISCOVERIES) {
    const vortexTrace = traceVortexHolography(disc.value);
    const sixFilters = classifyMsrfSixFilters(disc.value, {
      catalogSet: allValueSet,
      vortexTrace,
      appCategory: disc.appCategory,
      isFibonacci: false,
    });
    entriesByValue.set(disc.value, {
      value: disc.value,
      isInteger: true,
      inMsrfDocs: false,
      inVersion3Plus: false,
      isPost2559Discovery: true,
      tier: disc.tier,
      dimensions: disc.dimensions,
      tierVIIBand: classifyTierVIIBand(disc.value, disc.dimensions),
      appCategory: disc.appCategory,
      appScore: 2,
      isFibonacci: false,
      isTriangular: isTriangularNumber(disc.value),
      isKaprekar: kaprekarSet.has(disc.value),
      vortexImmortalLoop: vortexTrace?.immortalLoopTag || null,
      filterFamilies: sixFilters.families,
      filterFlags: sixFilters.flags,
      octavePartner: sixFilters.octavePartner,
      note: disc.note,
    });
  }

  const allEntries = [...entriesByValue.values()].sort(
    (a, b) => a.value - b.value,
  );
  const canonicalIntegers2559 = canonicalUnionKeys.filter((v) =>
    Number.isInteger(v),
  );
  const intSet2559 = new Set(canonicalIntegers2559);

  // Triangular enrichment in [8..2559]: T(4)=10 .. T(71)=2556 => 68 triangular numbers
  const allTriangular8to2559 = [];
  for (let k = 1; ; k += 1) {
    const t = (k * (k + 1)) / 2;
    if (t > 2559) break;
    if (t >= 8) allTriangular8to2559.push(t);
  }
  const matchedTriangular = allTriangular8to2559.filter((t) =>
    intSet2559.has(t),
  );
  const baseDensity = canonicalIntegers2559.length / (2559 - 8 + 1);
  const triangularHitRate =
    matchedTriangular.length / allTriangular8to2559.length;
  const triangularEnrichment = triangularHitRate / baseDensity;

  const matchedKaprekar = KAPREKAR_SET_2559.filter((k) => intSet2559.has(k));
  const kaprekarEnrichment =
    matchedKaprekar.length /
    KAPREKAR_SET_2559.length /
    (canonicalIntegers2559.length / 2559);

  const fibonacciEntries = allEntries
    .filter((e) => e.isFibonacci)
    .map((e) => e.value);

  const tierVIICeta8D = allEntries
    .filter((e) => e.inMsrfDocs && e.dimensions === 8)
    .map((e) => e.value);
  const tierVIIBeta9D = allEntries
    .filter((e) => e.inMsrfDocs && e.dimensions === 9)
    .map((e) => e.value);
  const tierVIIAlpha10D = allEntries
    .filter((e) => e.inMsrfDocs && e.dimensions === 10)
    .map((e) => e.value);

  // Build Complete 6-Filter MSRF Dimensional Attribution summary
  const sixFilterSummary = {};
  for (const famKey of Object.values(MSRF_SIX_FILTER_FAMILIES)) {
    const members = allEntries.filter((e) => e.filterFamilies.includes(famKey));
    const docsMembers = members.filter(
      (e) => e.inMsrfDocs && e.dimensions != null,
    );
    const meanDims =
      docsMembers.length > 0
        ? Math.round(
            (docsMembers.reduce((s, e) => s + e.dimensions, 0) /
              docsMembers.length) *
              100,
          ) / 100
        : 0;
    const coreMembers =
      famKey === MSRF_SIX_FILTER_FAMILIES.HYDROGEN_SPACING_ANGLE
        ? docsMembers.filter((e) => e.filterFlags.isHydrogen105k)
        : docsMembers;
    const coreMeanDims =
      coreMembers.length > 0
        ? Math.round(
            (coreMembers.reduce((s, e) => s + e.dimensions, 0) /
              coreMembers.length) *
              100,
          ) / 100
        : 0;
    sixFilterSummary[famKey] = {
      family: famKey,
      label: MSRF_SIX_FILTER_LABELS[famKey],
      totalCount: members.length,
      docsCount: docsMembers.length,
      meanDimensions: meanDims,
      coreDocsCount: coreMembers.length,
      coreMeanDimensions: coreMeanDims,
    };
  }

  const result = {
    counts: {
      msrfDocs: msrfDocsMap.size,
      version3Plus: v3PlusMap.size,
      canonicalUnion: canonicalUnionKeys.length,
      post2559Discoveries: POST_2559_EMPIRICAL_DISCOVERIES.length,
      totalUnique: allEntries.length,
      fibonacciCount: fibonacciEntries.length,
    },
    tierVII: {
      ceta8D: tierVIICeta8D,
      beta9D: tierVIIBeta9D,
      alpha10D: tierVIIAlpha10D,
      all17: [...tierVIICeta8D, ...tierVIIBeta9D, ...tierVIIAlpha10D].sort(
        (a, b) => a - b,
      ),
    },
    fibonacci: fibonacciEntries,
    enrichment: {
      triangularMatched: matchedTriangular.length,
      triangularTotal: allTriangular8to2559.length,
      triangularRatio: Math.round(triangularEnrichment * 100) / 100,
      kaprekarMatched: matchedKaprekar,
      kaprekarTotal: KAPREKAR_SET_2559.length,
      kaprekarRatio: Math.round(kaprekarEnrichment * 100) / 100,
    },
    sixFilterSummary,
    entries: allEntries,
    byValue: entriesByValue,
    lookup(val) {
      const key = normalizeNumKey(val);
      return key !== null ? entriesByValue.get(key) || null : null;
    },
  };

  if (xlsxPath === DEFAULT_MSRF_XLSX_PATH) {
    cachedHierarchy = result;
  }
  return result;
}

/**
 * Classify any MSRF number across all 6 canonical filter families from
 * `Ophis MSRF Details`:
 *   1. `ANNULAR_CHRONOMETRIC`: `360*k` & `365.25` Diurnal solar-rotation fractals
 *   2. `GEODETIC_MEGALITHIC`: `72*k` precessional & `108*k` Great Pyramid (`5.64D` mean)
 *   3. `HYDROGEN_SPACING_ANGLE`: `105*k` (`5.00D` mean) + `365.25*(105/360) = 106.53125d`
 *   4. `FIBONACCI_SEXAGESIMAL`: `60*k` + 12 Fibonacci integers (`4.69D` mean)
 *   5. `INTRA_DECIMAL_OCTAVE`: `n <-> 10n` base-10 invariant pairs in the catalog
 *   6. `VORTEX_HOLOGRAPHY`: `|n - rev(n)|` immortal loop ancestors + 12 fractional Vortex
 *
 * @param {number} rawValue
 * @param {{
 *   catalogSet?: Set<number> | null,
 *   vortexTrace?: ReturnType<typeof traceVortexHolography> | null,
 *   appCategory?: string,
 *   isFibonacci?: boolean,
 * }} [opts]
 */
export function classifyMsrfSixFilters(
  rawValue,
  {
    catalogSet = null,
    vortexTrace = null,
    appCategory = '',
    isFibonacci = null,
  } = {},
) {
  const val = normalizeNumKey(rawValue);
  if (val === null) {
    return {
      families: [],
      flags: {
        annularChronometric: false,
        geodeticMegalithic: false,
        hydrogenSpacingAngle: false,
        isHydrogen105k: false,
        isHydrogenSolar106_53125: false,
        fibonacciSexagesimal: false,
        intraDecimalOctave: false,
        vortexHolography: false,
        isVortexFractional: false,
        isVortexImmortalAncestor: false,
      },
      octavePartner: null,
    };
  }

  const isInt = Number.isInteger(val);
  const effectiveCatalog =
    catalogSet ||
    (cachedHierarchy ? new Set(cachedHierarchy.byValue.keys()) : null);

  const isAnnular360 = isInt && val > 0 && val % 360 === 0;
  const isDiurnal365 = isInt && DIURNAL_ROUNDED_SET.has(val);
  const annularChronometric = isAnnular360 || isDiurnal365;

  const isPrecessional72 = isInt && val > 0 && val % 72 === 0;
  const isGreatPyramid108 = isInt && val > 0 && val % 108 === 0;
  const geodeticMegalithic = isPrecessional72 || isGreatPyramid108;

  const isHydrogen105k = isInt && val > 0 && val % 105 === 0;
  const isHydrogenSolar106_53125 =
    (isInt && HYDROGEN_SOLAR_ROUNDED_SET.has(val)) ||
    (!isInt &&
      Math.abs(
        val -
          Math.round(val / HYDROGEN_SOLAR_HARMONIC_DAYS) *
            HYDROGEN_SOLAR_HARMONIC_DAYS,
      ) <= 0.25);
  const hydrogenSpacingAngle = isHydrogen105k || isHydrogenSolar106_53125;

  const isFib = isFibonacci !== null ? isFibonacci : FIBONACCI_12_SET.has(val);
  const isBase60 = isInt && val > 0 && val % 60 === 0;
  const fibonacciSexagesimal = isBase60 || isFib;

  let octavePartner = null;
  if (effectiveCatalog) {
    const up = normalizeNumKey(val * 10);
    const down = normalizeNumKey(val / 10);
    if (up !== null && effectiveCatalog.has(up)) {
      octavePartner = up;
    } else if (down !== null && effectiveCatalog.has(down)) {
      octavePartner = down;
    } else if (!isInt) {
      // Fractional vortex octave pairs e.g. 21.7 <-> 217.8 (21.78*10) or 65.3 <-> 653.4
      const nearUp = [...VORTEX_FRACTIONAL_SET].find(
        (v) => Math.abs(v - val * 10) <= 1.0,
      );
      const nearDown = [...VORTEX_FRACTIONAL_SET].find(
        (v) => Math.abs(v - val / 10) <= 0.15,
      );
      if (nearUp !== undefined) octavePartner = nearUp;
      else if (nearDown !== undefined) octavePartner = nearDown;
    }
  }
  const intraDecimalOctave = octavePartner !== null;

  const isVortexFractional =
    appCategory === 'Vortex' ||
    VORTEX_FRACTIONAL_SET.has(val) ||
    (!isInt &&
      VORTEX_FRACTIONAL_12.some((vf) => Math.abs(vf - val) <= 0.1 + 1e-9));
  const trace = isInt ? vortexTrace || traceVortexHolography(val) : null;
  const isVortexImmortalAncestor = Boolean(trace?.isImmortalLoop);
  const vortexHolography = isVortexFractional || isVortexImmortalAncestor;

  const families = [];
  if (annularChronometric) {
    families.push(MSRF_SIX_FILTER_FAMILIES.ANNULAR_CHRONOMETRIC);
  }
  if (geodeticMegalithic) {
    families.push(MSRF_SIX_FILTER_FAMILIES.GEODETIC_MEGALITHIC);
  }
  if (hydrogenSpacingAngle) {
    families.push(MSRF_SIX_FILTER_FAMILIES.HYDROGEN_SPACING_ANGLE);
  }
  if (fibonacciSexagesimal) {
    families.push(MSRF_SIX_FILTER_FAMILIES.FIBONACCI_SEXAGESIMAL);
  }
  if (intraDecimalOctave) {
    families.push(MSRF_SIX_FILTER_FAMILIES.INTRA_DECIMAL_OCTAVE);
  }
  if (vortexHolography) {
    families.push(MSRF_SIX_FILTER_FAMILIES.VORTEX_HOLOGRAPHY);
  }

  return {
    families,
    flags: {
      annularChronometric,
      geodeticMegalithic,
      hydrogenSpacingAngle,
      isHydrogen105k,
      isHydrogenSolar106_53125,
      fibonacciSexagesimal,
      intraDecimalOctave,
      vortexHolography,
      isVortexFractional,
      isVortexImmortalAncestor,
    },
    octavePartner,
  };
}

/**
 * Fast O(1) 6-filter MSRF tagger backed by the cached 631-entry hierarchy.
 *
 * @param {number} msrfNumber
 */
export function tagMsrfMatchWithSixFilters(msrfNumber) {
  const hierarchy = loadMsrf631Hierarchy();
  const entry = hierarchy.lookup(msrfNumber);
  if (entry) {
    return {
      value: entry.value,
      tier: entry.tier,
      dimensions: entry.dimensions,
      tierVIIBand: entry.tierVIIBand,
      families: entry.filterFamilies,
      flags: entry.filterFlags,
      octavePartner: entry.octavePartner,
    };
  }
  const cls = classifyMsrfSixFilters(msrfNumber, {
    catalogSet: new Set(hierarchy.byValue.keys()),
  });
  return {
    value: normalizeNumKey(msrfNumber),
    tier: null,
    dimensions: null,
    tierVIIBand: null,
    families: cls.families,
    flags: cls.flags,
    octavePartner: cls.octavePartner,
  };
}
