/**
 * Engine A Companion — Exact Backward `(X1, X2)` Algebraic Z-Inversion Solver.
 *
 * Solves for exact historical date pairs `(X1, X2)` whose genuine Ophis v12
 * millisecond-projected calendar bucket lands on a specified target Z-date.
 *
 * Also supplies canonical verification constructors:
 *   - `buildJuly20BenchmarkDates()`: derives the exact 16-date July 20, 2026
 *     Algebraic Inversion Benchmark anchored at `X2 = 2026-07-13` (`Z - 7d`,
 *     `maxY = 2559`), reproducing cell-for-cell:
 *       * `2026-07-20`: 43 op hits + 1 Normal MSRF [21] = 44 hits, 33.0 * 1.5 = 49.5
 *       * `2026-07-16` halo: 41 op hits + 2 Normal MSRF [12, 42] = 43 hits, (31.0 + 1.0) * 1.5 = 48.0
 *   - `buildSynthetic10SundayLattice2025()`: 10 consecutive 2025 Sundays to
 *     quantify the `2.4x` Sunday/Monday weekly-lattice aliasing drift from
 *     `O15/O16` (`7.01` HEP) vs `ORIGINAL_CORE_14_NO_HEP`.
 */
import {
  MILLIS_PER_DAY,
  OPERATION_PROFILES,
  fromUtcDayNumber,
  getOperationProfileSpecs,
  toUtcDayNumber,
} from './ophisEngine.mjs';

/**
 * Given target date `Z` and fixed anchor `X2 < Z`, enumerate every `X1 < X2`
 * (with `1 <= Y = X2 - X1 <= maxY`) such that at least one operation in the
 * chosen profile lands strictly in the UTC calendar bucket of `Z`.
 *
 * @param {string} targetDateIso
 * @param {string} anchorX2Iso
 * @param {{ profile?: string, maxY?: number, minY?: number }} [options]
 * @returns {{
 *   targetDate: string,
 *   anchorX2: string,
 *   solutions: Array<{ x1: string, x2: string, yDays: number, matchedOps: Array<{ id: string, equation: string, zValue: number }> }>,
 *   uniqueDates: string[],
 * }}
 */
export function solveBackwardFromAnchorX2(
  targetDateIso,
  anchorX2Iso,
  { profile = OPERATION_PROFILES.V12_DEFAULT_16, maxY = 2559, minY = 1 } = {},
) {
  const targetDay = toUtcDayNumber(targetDateIso);
  const x2Day = toUtcDayNumber(anchorX2Iso);
  if (x2Day >= targetDay) {
    throw new Error('anchorX2 must be strictly earlier than targetDate');
  }

  const ops = getOperationProfileSpecs(profile);
  const x2Ms = x2Day * MILLIS_PER_DAY;
  const byX1 = new Map();

  for (let Y = minY; Y <= maxY; Y += 1) {
    const x1Day = x2Day - Y;
    const x1Ms = x1Day * MILLIS_PER_DAY;
    for (let i = 0; i < ops.length; i += 1) {
      const op = ops[i];
      if (op.minYExclusive !== undefined && Y <= op.minYExclusive) continue;
      const zVal = op.compute(Y);
      if (!Number.isFinite(zVal) || zVal <= 0 || zVal > 36500) continue;
      const anchorMs = op.anchor === 'X2' ? x2Ms : x1Ms;
      const projectedDay = Math.floor(
        (anchorMs + zVal * MILLIS_PER_DAY) / MILLIS_PER_DAY,
      );
      if (projectedDay === targetDay) {
        let entry = byX1.get(x1Day);
        if (!entry) {
          entry = {
            x1Day,
            x1: fromUtcDayNumber(x1Day),
            x2: fromUtcDayNumber(x2Day),
            yDays: Y,
            matchedOps: [],
          };
          byX1.set(x1Day, entry);
        }
        entry.matchedOps.push({
          id: op.id,
          equation: op.equation,
          zValue: Math.round(zVal * 1000) / 1000,
        });
      }
    }
  }

  const solutions = [...byX1.values()]
    .sort((a, b) => a.x1Day - b.x1Day)
    .map(({ x1Day: _omit, ...rest }) => rest);

  const uniqueDates = [...solutions.map((s) => s.x1), fromUtcDayNumber(x2Day)];

  return {
    targetDate: fromUtcDayNumber(targetDay),
    anchorX2: fromUtcDayNumber(x2Day),
    solutions,
    uniqueDates,
  };
}

/**
 * Given target date `Z` and fixed earlier anchor `X1 < Z`, find all `X2`
 * (`X1 < X2 < Z`) where at least one operation lands on `Z`.
 *
 * @param {string} targetDateIso
 * @param {string} anchorX1Iso
 * @param {{ profile?: string, minY?: number }} [options]
 */
export function solveBackwardFromAnchorX1(
  targetDateIso,
  anchorX1Iso,
  { profile = OPERATION_PROFILES.V12_DEFAULT_16, minY = 1 } = {},
) {
  const targetDay = toUtcDayNumber(targetDateIso);
  const x1Day = toUtcDayNumber(anchorX1Iso);
  if (x1Day >= targetDay - 1) {
    throw new Error('anchorX1 must be at least 2 days before targetDate');
  }

  const ops = getOperationProfileSpecs(profile);
  const x1Ms = x1Day * MILLIS_PER_DAY;
  const byX2 = new Map();

  for (let x2Day = x1Day + minY; x2Day < targetDay; x2Day += 1) {
    const Y = x2Day - x1Day;
    const x2Ms = x2Day * MILLIS_PER_DAY;
    for (let i = 0; i < ops.length; i += 1) {
      const op = ops[i];
      if (op.minYExclusive !== undefined && Y <= op.minYExclusive) continue;
      const zVal = op.compute(Y);
      if (!Number.isFinite(zVal) || zVal <= 0 || zVal > 36500) continue;
      const anchorMs = op.anchor === 'X2' ? x2Ms : x1Ms;
      const projectedDay = Math.floor(
        (anchorMs + zVal * MILLIS_PER_DAY) / MILLIS_PER_DAY,
      );
      if (projectedDay === targetDay) {
        let entry = byX2.get(x2Day);
        if (!entry) {
          entry = {
            x2Day,
            x1: fromUtcDayNumber(x1Day),
            x2: fromUtcDayNumber(x2Day),
            yDays: Y,
            matchedOps: [],
          };
          byX2.set(x2Day, entry);
        }
        entry.matchedOps.push({
          id: op.id,
          equation: op.equation,
          zValue: Math.round(zVal * 1000) / 1000,
        });
      }
    }
  }

  const solutions = [...byX2.values()]
    .sort((a, b) => a.x2Day - b.x2Day)
    .map(({ x2Day: _omit, ...rest }) => rest);

  return {
    targetDate: fromUtcDayNumber(targetDay),
    anchorX1: fromUtcDayNumber(x1Day),
    solutions,
    uniqueDates: [fromUtcDayNumber(x1Day), ...solutions.map((s) => s.x2)],
  };
}

/**
 * Given target date `Z` and fixed span `Y`, solve exact `(X1, X2)` pairs for
 * every enabled operation in `profile` whose millisecond projection lands on `Z`.
 *
 * @param {string} targetDateIso
 * @param {number} yDays
 * @param {{ profile?: string }} [options]
 */
export function solveBackwardPairsForY(
  targetDateIso,
  yDays,
  { profile = OPERATION_PROFILES.V12_DEFAULT_16 } = {},
) {
  const targetDay = toUtcDayNumber(targetDateIso);
  const ops = getOperationProfileSpecs(profile);
  const pairs = [];

  for (let i = 0; i < ops.length; i += 1) {
    const op = ops[i];
    if (op.minYExclusive !== undefined && yDays <= op.minYExclusive) continue;
    const zVal = op.compute(yDays);
    if (!Number.isFinite(zVal) || zVal <= 0 || zVal > 36500) continue;
    const anchorDay = Math.floor(targetDay - zVal);
    // Verify exact calendar-day bucket
    const checkDay = Math.floor(
      (anchorDay * MILLIS_PER_DAY + zVal * MILLIS_PER_DAY) / MILLIS_PER_DAY,
    );
    const resolvedAnchor = checkDay === targetDay ? anchorDay : anchorDay + 1;
    const finalCheck = Math.floor(
      (resolvedAnchor * MILLIS_PER_DAY + zVal * MILLIS_PER_DAY) /
        MILLIS_PER_DAY,
    );
    if (finalCheck !== targetDay) continue;

    const x1Day = op.anchor === 'X2' ? resolvedAnchor - yDays : resolvedAnchor;
    const x2Day = op.anchor === 'X2' ? resolvedAnchor : resolvedAnchor + yDays;
    if (x2Day >= targetDay) continue;

    pairs.push({
      opId: op.id,
      equation: op.equation,
      x1: fromUtcDayNumber(x1Day),
      x2: fromUtcDayNumber(x2Day),
      yDays,
      zValue: Math.round(zVal * 1000) / 1000,
    });
  }

  return pairs;
}

/**
 * Construct the canonical 16-date July 20, 2026 Algebraic Inversion Benchmark
 * via exact backward Z-inversion from `Z = 2026-07-20`, `X2 = 2026-07-13`,
 * `maxY = 2559` (F5 cap).
 *
 * @returns {string[]}
 */
export function buildJuly20BenchmarkDates() {
  const solved = solveBackwardFromAnchorX2('2026-07-20', '2026-07-13', {
    profile: OPERATION_PROFILES.V12_DEFAULT_16,
    maxY: 2559,
  });
  return solved.uniqueDates;
}

/**
 * Construct the synthetic 10-Sunday 2025 Weekly-Lattice benchmark dataset
 * (10 consecutive Sundays starting 2025-09-07 through 2025-11-09).
 *
 * @returns {string[]}
 */
export function buildSynthetic10SundayLattice2025() {
  const startDay = toUtcDayNumber('2025-09-07'); // Sunday
  const dates = [];
  for (let i = 0; i < 10; i += 1) {
    dates.push(fromUtcDayNumber(startDay + i * 7));
  }
  return dates;
}
