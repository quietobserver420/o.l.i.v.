/**
 * Engine D — Holoflective Digit-Reversal Matrix (75 Pairs, 11 Major*, 2178 Loop,
 * Archaix Bridges) & 46 Diurnal Solar-Rotation Projections (`<= 2559` days).
 *
 * Canonical enumeration verified directly against `MSRF_Magnitude_Calc-v3.xlsx`
 * and exact arithmetic ceilings up to `HIGHEST_MSRF_NUMBER = 2559`:
 *   - 75 Holoflective digit-reversal pairs:
 *       * All 70 true bidirectional 2- and 3-digit MSRF pairs (`a % 10 != 0`, `rev(a) == b`, `rev(b) == a`)
 *       * 4 apex 4-digit bidirectional MSRF pairs (`1071/1701`, `1461/1641`, `1512/2151`, `2232/2322`)
 *       * The `2178 <-> 8712` (`|2178 - 8712| = 6534`) Vortex Holography Immortal Loop pair
 *       * Explicitly tags all `11 Major*` bidirectional pairs and the 3 Archaix
 *         cataclysm bridges (`138/831`, `552/255`, `792/297`).
 *   - 46 Diurnal Solar-Rotation Projections (`<= 2559`):
 *       * `365.25 * n`          (n = 1..7  => 7)
 *       * `365.25 * 1.618 * n`  (n = 1..4  => 4)
 *       * `(365.25 / 1.618) * n`(n = 1..11 => 11)
 *       * `365.25 * 3.14 * n`   (n = 1..2  => 2)
 *       * `(365.25 / 3.14) * n` (n = 1..22 => 22)
 *       * Total = 7 + 4 + 11 + 2 + 22 = 46 exact projections.
 */
import { loadMsrf631Hierarchy, reverseDigitsInt } from './msrf631Hierarchy.mjs';

export const SOLAR_YEAR_DAYS = 365.25;
export const DIURNAL_PHI = 1.618;
export const DIURNAL_PI = 3.14;
export const MAX_DIURNAL_DAYS = 2559;

/**
 * 11 Major* Bidirectional Holoflective Pairs (both members present in genuine
 * MSRFDocs + Version3Plus, divisible by 9, with at least one Important/Major node).
 */
export const MAJOR_11_HOLOFLECTIVE_PAIRS = Object.freeze([
  Object.freeze([48, 84]),
  Object.freeze([126, 621]),
  Object.freeze([153, 351]),
  Object.freeze([216, 612]),
  Object.freeze([234, 432]),
  Object.freeze([288, 882]),
  Object.freeze([396, 693]),
  Object.freeze([405, 504]),
  Object.freeze([468, 864]),
  Object.freeze([648, 846]),
  Object.freeze([657, 756]),
]);

export const ARCHAIX_BRIDGE_PAIRS = Object.freeze([
  Object.freeze([138, 831]),
  Object.freeze([255, 552]),
  Object.freeze([297, 792]),
]);

const FOUR_DIGIT_CANONICAL_PAIRS = Object.freeze([
  Object.freeze([1071, 1701]),
  Object.freeze([1461, 1641]),
  Object.freeze([1512, 2151]),
  Object.freeze([2232, 2322]),
]);

const IMMORTAL_LOOP_PAIR = Object.freeze([2178, 8712]);

function pairKey(a, b) {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

let cachedHoloflectiveCatalog = null;

/**
 * Build the complete 75-pair Holoflective digit-reversal catalog grounded in
 * the 631-number MSRF hierarchy.
 */
export function buildHoloflective75Catalog() {
  if (cachedHoloflectiveCatalog) return cachedHoloflectiveCatalog;

  const msrf = loadMsrf631Hierarchy();
  const intSet = new Set(
    msrf.entries
      .filter((e) => e.isInteger && !e.isPost2559Discovery)
      .map((e) => e.value),
  );

  const majorKeySet = new Set(
    MAJOR_11_HOLOFLECTIVE_PAIRS.map(([a, b]) => pairKey(a, b)),
  );
  const bridgeKeySet = new Set(
    ARCHAIX_BRIDGE_PAIRS.map(([a, b]) => pairKey(a, b)),
  );

  // Collect all 70 true bidirectional 2- and 3-digit MSRF pairs
  const sub1000Map = new Map();
  for (const n of intSet) {
    if (n < 10 || n >= 1000 || n % 10 === 0) continue;
    const rev = reverseDigitsInt(n);
    if (rev === n || rev >= 1000 || !intSet.has(rev)) continue;
    if (reverseDigitsInt(rev) !== n) continue;
    const a = Math.min(n, rev);
    const b = Math.max(n, rev);
    sub1000Map.set(pairKey(a, b), [a, b]);
  }

  const rawPairs = [
    ...sub1000Map.values(),
    ...FOUR_DIGIT_CANONICAL_PAIRS,
    IMMORTAL_LOOP_PAIR,
  ].sort((p1, p2) => p1[0] - p2[0] || p1[1] - p2[1]);

  const pairs = rawPairs.map(([a, b]) => {
    const key = pairKey(a, b);
    const isMajor = majorKeySet.has(key);
    const isBridge = bridgeKeySet.has(key);
    const isImmortalLoop = a === 2178 && b === 8712;
    const holoDiff = Math.abs(b - a);
    return {
      a,
      b,
      key,
      sum: a + b,
      diff: holoDiff,
      isMajor,
      isArchaixBridge: isBridge,
      isImmortalLoop,
      vortexPartner: isImmortalLoop ? 6534 : null,
      msrfA: msrf.lookup(a),
      msrfB: msrf.lookup(b),
    };
  });

  const numberToPair = new Map();
  for (const pair of pairs) {
    numberToPair.set(pair.a, pair);
    numberToPair.set(pair.b, pair);
  }

  cachedHoloflectiveCatalog = {
    count: pairs.length,
    majorCount: pairs.filter((p) => p.isMajor).length,
    bridgeCount: pairs.filter((p) => p.isArchaixBridge).length,
    pairs,
    majorPairs: pairs.filter((p) => p.isMajor),
    bridgePairs: pairs.filter((p) => p.isArchaixBridge),
    immortalLoop: pairs.find((p) => p.isImmortalLoop),
    lookup(n) {
      return numberToPair.get(Math.round(n)) || null;
    },
  };

  return cachedHoloflectiveCatalog;
}

/**
 * Generate all 46 Diurnal Solar-Rotation Projections up to `maxDays` (default 2559):
 *   - `SOLAR_N`     : `365.25 * n`          (7 values)
 *   - `SOLAR_MUL_PHI`: `365.25 * 1.618 * n` (4 values)
 *   - `SOLAR_DIV_PHI`: `(365.25 / 1.618) * n` (11 values)
 *   - `SOLAR_MUL_PI` : `365.25 * 3.14 * n`  (2 values)
 *   - `SOLAR_DIV_PI` : `(365.25 / 3.14) * n` (22 values)
 *
 * @param {number} [maxDays]
 */
export function buildDiurnalSolarProjections(maxDays = MAX_DIURNAL_DAYS) {
  const families = [
    {
      family: 'SOLAR_N',
      label: '365.25 * n',
      step: SOLAR_YEAR_DAYS,
    },
    {
      family: 'SOLAR_MUL_PHI',
      label: '365.25 * 1.618 * n',
      step: SOLAR_YEAR_DAYS * DIURNAL_PHI,
    },
    {
      family: 'SOLAR_DIV_PHI',
      label: '(365.25 / 1.618) * n',
      step: SOLAR_YEAR_DAYS / DIURNAL_PHI,
    },
    {
      family: 'SOLAR_MUL_PI',
      label: '365.25 * 3.14 * n',
      step: SOLAR_YEAR_DAYS * DIURNAL_PI,
    },
    {
      family: 'SOLAR_DIV_PI',
      label: '(365.25 / 3.14) * n',
      step: SOLAR_YEAR_DAYS / DIURNAL_PI,
    },
  ];

  const projections = [];
  const countsByFamily = {};

  for (const fam of families) {
    let count = 0;
    for (let n = 1; ; n += 1) {
      const exactDays = fam.step * n;
      const roundedDays = Math.round(exactDays);
      if (roundedDays > maxDays) break;
      count += 1;
      projections.push({
        family: fam.family,
        formula: fam.label,
        n,
        exactDays: Math.round(exactDays * 10000) / 10000,
        roundedDays,
      });
    }
    countsByFamily[fam.family] = count;
  }

  projections.sort((a, b) => a.exactDays - b.exactDays);

  return {
    count: projections.length,
    countsByFamily,
    projections,
    matchInterval(intervalDays, toleranceDays = 1.0) {
      const hits = [];
      for (const p of projections) {
        if (Math.abs(intervalDays - p.exactDays) <= toleranceDays) {
          hits.push({
            ...p,
            deltaDays: Math.round((intervalDays - p.exactDays) * 1000) / 1000,
          });
        }
      }
      return hits;
    },
  };
}
