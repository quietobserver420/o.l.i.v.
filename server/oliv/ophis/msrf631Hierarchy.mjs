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

  for (const val of canonicalUnionKeys) {
    const doc = msrfDocsMap.get(val) || null;
    const v3 = v3PlusMap.get(val) || null;
    const isInt = Number.isInteger(val);
    const vortexTrace = isInt ? traceVortexHolography(val) : null;
    const dims = doc ? doc.dimensions : null;
    const tier = doc ? doc.tier : null;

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
    });
  }

  for (const disc of POST_2559_EMPIRICAL_DISCOVERIES) {
    const vortexTrace = traceVortexHolography(disc.value);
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
