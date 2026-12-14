/**
 * Engine B (Part 2) — GameSeer 285 Direct Elapsed-Day Engine.
 *
 * Live-parses `server/oliv/ophis/fixtures/GameSeer_(6).xlsx` (`Sheet1`, cols `F..L`)
 * preserving all 285 direct elapsed-day (`DAYS(Target, PastX)`) integers (`8..2556`),
 * all 12 Fibonacci `'f'` flags (`8..1597`), and all 5 Excel color/style
 * Order-of-Magnitude tiers:
 *   - Tier 5 (`APEX_9_10`, `theme=4` solid blue)        : 7 numbers  (weight 5.0)
 *   - Tier 4 (`MAJOR_7_8`, `theme=7, tint~0.6` purple)  : 10 numbers (weight 4.0)
 *   - Tier 3 (`MID_5_6`,   `rgb=FFFFC7CE` rose/pink)    : 26 numbers (weight 3.0)
 *   - Tier 2 (`LOW_3_4`,   `rgb=FFFFEB9C` amber/yellow) : 102 numbers (weight 2.0)
 *   - Tier 1 (`BASE_2`,    `patternType=none`)          : 140 numbers (weight 1.0)
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readXlsxFile } from './xlsxReader.mjs';
import { toUtcDayNumber } from './ophisEngine.mjs';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_GAMESEER_XLSX_PATH = path.join(
  THIS_DIR,
  'fixtures',
  'GameSeer_(6).xlsx',
);

export const GAMESEER_TIER_METADATA = Object.freeze({
  APEX_9_10: Object.freeze({
    tierKey: 'APEX_9_10',
    label: '9th-10th Apex',
    rank: 5,
    weight: 5.0,
  }),
  MAJOR_7_8: Object.freeze({
    tierKey: 'MAJOR_7_8',
    label: '7th-8th Major',
    rank: 4,
    weight: 4.0,
  }),
  MID_5_6: Object.freeze({
    tierKey: 'MID_5_6',
    label: '5th-6th Mid',
    rank: 3,
    weight: 3.0,
  }),
  LOW_3_4: Object.freeze({
    tierKey: 'LOW_3_4',
    label: '3rd-4th Low',
    rank: 2,
    weight: 2.0,
  }),
  BASE_2: Object.freeze({
    tierKey: 'BASE_2',
    label: '2nd Base',
    rank: 1,
    weight: 1.0,
  }),
});

const TABLE_COLUMNS = new Set(['F', 'G', 'H', 'I', 'J', 'K', 'L']);

function classifyGameSeerFill(fill) {
  if (!fill || fill.patternType === 'none') {
    return GAMESEER_TIER_METADATA.BASE_2;
  }
  const fg = fill.fgColor || {};
  if (fg.theme === '4' && !fg.tint) {
    return GAMESEER_TIER_METADATA.APEX_9_10;
  }
  if (fg.theme === '7') {
    return GAMESEER_TIER_METADATA.MAJOR_7_8;
  }
  const rgb = String(fg.rgb || '').toUpperCase();
  if (rgb === 'FFFFC7CE') {
    return GAMESEER_TIER_METADATA.MID_5_6;
  }
  if (rgb === 'FFFFEB9C') {
    return GAMESEER_TIER_METADATA.LOW_3_4;
  }
  return GAMESEER_TIER_METADATA.BASE_2;
}

let cachedCatalog = null;

/**
 * Parse `GameSeer_(6).xlsx` and return the complete 285-number catalog with
 * 5-tier Excel style metadata.
 *
 * @param {string} [xlsxPath]
 */
export function loadGameSeer285Catalog(xlsxPath = DEFAULT_GAMESEER_XLSX_PATH) {
  if (xlsxPath === DEFAULT_GAMESEER_XLSX_PATH && cachedCatalog) {
    return cachedCatalog;
  }

  const wb = readXlsxFile(xlsxPath);
  const rows = wb.sheets.Sheet1 || [];
  const byValue = new Map();

  for (const row of rows) {
    for (const [col, cell] of Object.entries(row.cells)) {
      if (!TABLE_COLUMNS.has(col)) continue;
      if (cell.value == null) continue;
      const match = /^(\d+)(f?)$/.exec(String(cell.value).trim());
      if (!match) continue;
      const num = Number.parseInt(match[1], 10);
      const isFibonacci = match[2] === 'f';
      const tier = classifyGameSeerFill(cell.fill);

      byValue.set(num, {
        value: num,
        isFibonacci,
        tierKey: tier.tierKey,
        tierLabel: tier.label,
        rank: tier.rank,
        weight: tier.weight,
        cellRef: cell.ref,
      });
    }
  }

  const entries = [...byValue.values()].sort((a, b) => a.value - b.value);
  const tierCounts = {
    APEX_9_10: 0,
    MAJOR_7_8: 0,
    MID_5_6: 0,
    LOW_3_4: 0,
    BASE_2: 0,
  };
  for (const e of entries) {
    tierCounts[e.tierKey] += 1;
  }

  const result = {
    count: entries.length,
    minNumber: entries[0]?.value ?? null,
    maxNumber: entries[entries.length - 1]?.value ?? null,
    tierCounts,
    fibonacciNumbers: entries.filter((e) => e.isFibonacci).map((e) => e.value),
    entries,
    byValue,
    lookup(days) {
      return byValue.get(days) || null;
    },
  };

  if (xlsxPath === DEFAULT_GAMESEER_XLSX_PATH) {
    cachedCatalog = result;
  }
  return result;
}

/**
 * Evaluate GameSeer 285 direct elapsed-day matches (`DAYS(Target, PastX)`)
 * between a target date and an array of strictly prior X-dates.
 *
 * @param {string | number} targetDate
 * @param {Array<string | number>} pastXDates
 * @param {{
 *   catalog?: ReturnType<typeof loadGameSeer285Catalog>,
 *   maxDays?: number,
 *   tierWeights?: Record<string, number>,
 * }} [options]
 */
export function evaluateGameSeerDirect(
  targetDate,
  pastXDates = [],
  {
    catalog = loadGameSeer285Catalog(),
    maxDays = 2559,
    tierWeights = null,
  } = {},
) {
  const targetDay = toUtcDayNumber(targetDate);
  const matches = [];
  let weightedScore = 0;
  let maxRank = 0;
  let apexHits = 0;
  let majorHits = 0;

  for (let i = 0; i < pastXDates.length; i += 1) {
    const xDay = toUtcDayNumber(pastXDates[i]);
    const elapsed = targetDay - xDay;
    if (elapsed <= 0 || elapsed > maxDays) continue;
    const hit = catalog.byValue.get(elapsed);
    if (!hit) continue;
    const w =
      tierWeights && tierWeights[hit.tierKey] !== undefined
        ? tierWeights[hit.tierKey]
        : hit.weight;
    weightedScore += w;
    if (hit.rank > maxRank) maxRank = hit.rank;
    if (hit.tierKey === 'APEX_9_10') apexHits += 1;
    if (hit.tierKey === 'MAJOR_7_8') majorHits += 1;
    matches.push({
      elapsedDays: elapsed,
      tierKey: hit.tierKey,
      rank: hit.rank,
      weight: w,
      isFibonacci: hit.isFibonacci,
    });
  }

  return {
    hitCount: matches.length,
    weightedScore: Math.round(weightedScore * 100) / 100,
    maxRank,
    apexHits,
    majorHits,
    matches,
  };
}
