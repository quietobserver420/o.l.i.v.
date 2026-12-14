/**
 * Track 2 — Geophysical (1900–2026 USGS M7.0+) & Phoenix Chronos Bullion/Market Null Bench.
 *
 * Track 2A (Geophysical):
 *   - Uses USGS ComCat FDSN M7.0+ (1900–2026) catalog (supports live FDSN query
 *     with deterministic timeout + cached fixture at `fixtures/usgs_m7_1900_2026.csv`).
 *   - Tests M7.5+ global intervals, 15° tectonic/antipodal corridors, and
 *     ±137.50776° Golden-Angle corridors against:
 *       1. Tier VII (8D / 9D / 10D) exact 17-number MSRF intervals
 *       2. All 46 Diurnal Solar-Rotation Projections
 *       3. Genuine `./lib/` Saros (223mo) / Metonic (19yr) / Direct Eclipse windows
 *   - Benchmarks every hypothesis against 5,000 homogeneous Poisson synthetic
 *     catalogs and applies Benjamini-Hochberg FDR (`q < 0.05`).
 *
 * Track 2B (Phoenix Chronos Markets):
 *   - Uses daily historical Gold (`XAUUSD`), Silver (`XAGUSD`), S&P 500 (`SPX`),
 *     and ASX 200 (`AXJO`) series (`fixtures/market_*.csv`, 2011–2026).
 *   - Projects strict walk-forward Anchor Grid Rails (Ophis Core14 + V12 + Diurnal)
 *     from strictly prior realized 60-day major pivots (zero lookahead).
 *   - Grades `ON_TIME`, `LATE_OVERSHOOT (<= 3 trading days)`, and
 *     `NO_SIDE_REBOUND_VETO` against ordinary-day turn rates with BH-FDR.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  MILLIS_PER_DAY,
  OPERATION_PROFILES,
  fromUtcDayNumber,
  runOphisProjection,
  toUtcDayNumber,
} from '../ophis/ophisEngine.mjs';
import { loadMsrf631Hierarchy } from '../ophis/msrf631Hierarchy.mjs';
import { buildDiurnalSolarProjections } from '../ophis/holoflectiveAndDiurnal.mjs';
import {
  evaluateGeodeticCorridor,
  gradePhoenixChronosRail,
  queryEclipseCorridor,
} from '../ophis/isometricChronosGrid.mjs';
import {
  benjaminiHochbergFDR,
  createSeededRng,
  exactBinomialUpperTailP,
} from './stats.mjs';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
export const FIXTURES_DIR = path.join(THIS_DIR, 'fixtures');
export const DEFAULT_USGS_CSV = path.join(
  FIXTURES_DIR,
  'usgs_m7_1900_2026.csv',
);
export const USGS_FDSN_URL =
  'https://earthquake.usgs.gov/fdsnws/event/1/query?format=csv&starttime=1900-01-01&endtime=2026-12-01&minmagnitude=7.0&eventtype=earthquake&limit=20000';

function parseUsgsCsv(csvText) {
  const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const events = [];

  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i];
    // Fast split for first 5 standard USGS columns: time,latitude,longitude,depth,mag
    const parts = line.split(',');
    const timeStr = parts[0];
    const lat = Number.parseFloat(parts[1]);
    const lon = Number.parseFloat(parts[2]);
    const depth = Number.parseFloat(parts[3]);
    const mag = Number.parseFloat(parts[4]);
    const ms = Date.parse(timeStr);
    if (
      !Number.isFinite(ms) ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      !Number.isFinite(mag)
    ) {
      continue;
    }
    events.push({
      timeIso: timeStr,
      ms,
      dayNum: Math.floor(ms / MILLIS_PER_DAY),
      lat,
      lon,
      depth,
      mag,
    });
  }

  events.sort((a, b) => a.ms - b.ms);
  return events;
}

/**
 * Load USGS 1900–2026 M7.0+ catalog (tries live FDSN fetch if `allowLiveFetch`
 * is enabled, falling back cleanly to cached fixture on timeout/offline).
 */
export async function loadUsgsCatalog({
  csvPath = DEFAULT_USGS_CSV,
  allowLiveFetch = false,
  timeoutMs = 5000,
} = {}) {
  if (allowLiveFetch) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const res = await fetch(USGS_FDSN_URL, { signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) {
        const text = await res.text();
        const parsed = parseUsgsCsv(text);
        if (parsed.length >= 1000) {
          return { source: 'LIVE_USGS_FDSN', events: parsed };
        }
      }
    } catch {
      // Deterministic fixture fallback
    }
  }
  const text = fs.readFileSync(csvPath, 'utf8');
  return {
    source: 'CACHED_USGS_FDSN_FIXTURE',
    events: parseUsgsCsv(text),
  };
}

/**
 * Fast exact integer-day lookup mask for intervals `<= maxDays` with `±tol` day tolerance.
 */
function buildIntervalHitMask(targetValues, maxDays = 2559, tolDays = 1) {
  const mask = new Uint8Array(maxDays + 2);
  for (const val of targetValues) {
    const center = Math.round(val);
    for (
      let d = Math.max(1, center - tolDays);
      d <= Math.min(maxDays, center + tolDays);
      d += 1
    ) {
      mask[d] = 1;
    }
  }
  return mask;
}

/**
 * Count pair hits within `maxDays` on sorted `dayNums` (with optional geodetic filter).
 */
function countPairIntervalHits(
  events,
  mask,
  maxDays = 2559,
  pairFilter = null,
) {
  let pairsChecked = 0;
  let hits = 0;
  const n = events.length;

  for (let i = 0; i < n; i += 1) {
    const e1 = events[i];
    for (let j = i + 1; j < n; j += 1) {
      const e2 = events[j];
      const dt = e2.dayNum - e1.dayNum;
      if (dt > maxDays) break;
      if (dt < 1) continue;
      if (pairFilter && !pairFilter(e1, e2)) continue;
      pairsChecked += 1;
      if (mask[dt] === 1) hits += 1;
    }
  }
  return { pairsChecked, hits };
}

/**
 * Run 5,000-catalog homogeneous Poisson null benchmark for interval hits on
 * `N` events spanning `[minDay, maxDay]`.
 *
 * Notice: To benchmark 5,000 synthetic catalogs cleanly in < 2s while keeping
 * spatial geometry realistic for corridor tests, each synthetic catalog draws
 * `N` i.i.d. uniform timestamps across `[minDay, maxDay]` (exact Poisson
 * conditional distribution given `N` events) and preserves the empirical
 * spatial coordinates shuffled across timestamps!
 */
function runPoissonCatalogNull({
  events,
  mask,
  maxDays = 2559,
  pairFilter = null,
  trials = 5000,
  seed = 19002026,
}) {
  const n = events.length;
  if (n < 2) {
    return {
      observedHits: 0,
      observedPairs: 0,
      observedRate: 0,
      nullMeanRate: 0,
      nullMeanHits: 0,
      pValue: 1.0,
      trials,
    };
  }

  const obs = countPairIntervalHits(events, mask, maxDays, pairFilter);
  const obsRate = obs.pairsChecked > 0 ? obs.hits / obs.pairsChecked : 0;

  const minDay = events[0].dayNum;
  const maxDay = events[n - 1].dayNum;
  const span = Math.max(1, maxDay - minDay);

  // Precompute pairwise spatial mask once for O(1) lookup in corridor trials!
  // For N <= 400 (M7.5+ has ~360 quakes!), an N*N Uint8Array is only ~130 KB!
  let spatialAllow = null;
  if (pairFilter) {
    spatialAllow = new Uint8Array(n * n);
    for (let i = 0; i < n; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        if (pairFilter(events[i], events[j])) {
          spatialAllow[i * n + j] = 1;
          spatialAllow[j * n + i] = 1;
        }
      }
    }
  }

  const rng = createSeededRng(seed);
  const simDays = new Int32Array(n);
  const order = new Int32Array(n);
  let exceedOrEqual = 0;
  let sumNullRate = 0;
  let sumNullHits = 0;

  for (let t = 0; t < trials; t += 1) {
    for (let i = 0; i < n; i += 1) {
      simDays[i] = minDay + Math.floor(rng() * span);
    }
    simDays.sort();

    let simPairs = 0;
    let simHits = 0;

    if (!spatialAllow) {
      for (let i = 0; i < n; i += 1) {
        const d1 = simDays[i];
        for (let j = i + 1; j < n; j += 1) {
          const dt = simDays[j] - d1;
          if (dt > maxDays) break;
          if (dt < 1) continue;
          simPairs += 1;
          if (mask[dt] === 1) simHits += 1;
        }
      }
    } else {
      // Assign random permutation of spatial coordinates to sorted Poisson times
      for (let i = 0; i < n; i += 1) order[i] = i;
      for (let i = n - 1; i > 0; i -= 1) {
        const r = Math.floor(rng() * (i + 1));
        const tmp = order[i];
        order[i] = order[r];
        order[r] = tmp;
      }
      for (let i = 0; i < n; i += 1) {
        const d1 = simDays[i];
        const rowOff = order[i] * n;
        for (let j = i + 1; j < n; j += 1) {
          const dt = simDays[j] - d1;
          if (dt > maxDays) break;
          if (dt < 1) continue;
          if (spatialAllow[rowOff + order[j]] === 0) continue;
          simPairs += 1;
          if (mask[dt] === 1) simHits += 1;
        }
      }
    }

    const simRate = simPairs > 0 ? simHits / simPairs : 0;
    sumNullRate += simRate;
    sumNullHits += simHits;
    if (simRate >= obsRate) {
      exceedOrEqual += 1;
    }
  }

  return {
    observedHits: obs.hits,
    observedPairs: obs.pairsChecked,
    observedRate: Math.round(obsRate * 100000) / 100000,
    nullMeanRate: Math.round((sumNullRate / trials) * 100000) / 100000,
    nullMeanHits: Math.round((sumNullHits / trials) * 100) / 100,
    enrichmentRatio:
      sumNullRate > 0
        ? Math.round((obsRate / (sumNullRate / trials)) * 1000) / 1000
        : 1.0,
    pValue: Math.round(((exceedOrEqual + 1) / (trials + 1)) * 100000) / 100000,
    trials,
  };
}

/**
 * Evaluate Track 2A: USGS 1900–2026 M7.0+ / M7.5+ Geophysical Null Bench
 * against 5,000 Poisson synthetic catalogs with BH-FDR.
 */
export async function runGeophysicalBench({
  usgsCsvPath = DEFAULT_USGS_CSV,
  allowLiveFetch = false,
  poissonTrials = 5000,
} = {}) {
  const { source, events: allM7 } = await loadUsgsCatalog({
    csvPath: usgsCsvPath,
    allowLiveFetch,
  });
  const m75Events = allM7.filter((e) => e.mag >= 7.5);
  const msrf = loadMsrf631Hierarchy();
  const diurnal = buildDiurnalSolarProjections(2559);

  const tierVIIMask = buildIntervalHitMask(msrf.tierVII.all17, 2559, 1);
  const diurnalMask = buildIntervalHitMask(
    diurnal.projections.map((p) => p.roundedDays),
    2559,
    1,
  );

  const isTectonicOrAntipodal15 = (e1, e2) =>
    evaluateGeodeticCorridor(e1, e2, { corridorDeg: 15 }).inTectonicOrAntipodal;
  const isGoldenAngle15 = (e1, e2) =>
    evaluateGeodeticCorridor(e1, e2, { corridorDeg: 15 }).inGoldenAngleLon;

  const tests = [];

  // 1. Tier VII (8D/9D/10D) on Global M7.5+
  tests.push({
    id: 'USGS_M75_GLOBAL_TIERVII',
    label: 'USGS M7.5+ Global — Tier VII (8D/9D/10D) Intervals (±1d)',
    ...runPoissonCatalogNull({
      events: m75Events,
      mask: tierVIIMask,
      trials: poissonTrials,
      seed: 101,
    }),
  });

  // 2. Tier VII (8D/9D/10D) on 15° Tectonic / Antipodal Corridors
  tests.push({
    id: 'USGS_M75_TECTONIC_ANTIPODAL_TIERVII',
    label: 'USGS M7.5+ 15° Tectonic/Antipodal — Tier VII (8D/9D/10D)',
    ...runPoissonCatalogNull({
      events: m75Events,
      mask: tierVIIMask,
      pairFilter: isTectonicOrAntipodal15,
      trials: poissonTrials,
      seed: 102,
    }),
  });

  // 3. Tier VII (8D/9D/10D) on ±137.50776° Golden-Angle Corridors
  tests.push({
    id: 'USGS_M75_GOLDEN_ANGLE_TIERVII',
    label: 'USGS M7.5+ ±137.50776° Golden-Angle — Tier VII (8D/9D/10D)',
    ...runPoissonCatalogNull({
      events: m75Events,
      mask: tierVIIMask,
      pairFilter: isGoldenAngle15,
      trials: poissonTrials,
      seed: 103,
    }),
  });

  // 4. 46 Diurnal Solar Projections on Global M7.5+
  tests.push({
    id: 'USGS_M75_GLOBAL_DIURNAL46',
    label: 'USGS M7.5+ Global — 46 Diurnal Solar Projections (±1d)',
    ...runPoissonCatalogNull({
      events: m75Events,
      mask: diurnalMask,
      trials: poissonTrials,
      seed: 104,
    }),
  });

  // 5. 46 Diurnal Solar Projections on ±137.50776° Golden-Angle Corridors
  tests.push({
    id: 'USGS_M75_GOLDEN_ANGLE_DIURNAL46',
    label: 'USGS M7.5+ ±137.50776° Golden-Angle — 46 Diurnal Solar Projections',
    ...runPoissonCatalogNull({
      events: m75Events,
      mask: diurnalMask,
      pairFilter: isGoldenAngle15,
      trials: poissonTrials,
      seed: 105,
    }),
  });

  // 6. Genuine ./lib/ Direct + Saros/Metonic Eclipse Windows on Global M7.0+ & M7.5+ vs 5,000 Poisson catalogs
  const runEclipseNull = (evList, id, label, mode, seed) => {
    const minMs = evList[0].ms;
    const maxMs = evList[evList.length - 1].ms;
    const spanMs = Math.max(1, maxMs - minMs);
    const hitCheck = (ms) => {
      const q = queryEclipseCorridor(ms, { toleranceDays: 3.0 });
      if (mode === 'DIRECT') return q.inDirectEclipseWindow;
      if (mode === 'SAROS') return q.inSarosEcho;
      return q.inMetonicEcho;
    };

    // Precompute daily eclipse mask across [minDay..maxDay] for lightning-fast 5,000-trial MC!
    const minDay = Math.floor(minMs / MILLIS_PER_DAY);
    const maxDay = Math.floor(maxMs / MILLIS_PER_DAY);
    const totalDays = maxDay - minDay + 1;
    const dayMask = new Uint8Array(totalDays);
    let maskedDays = 0;
    for (let d = 0; d < totalDays; d += 1) {
      if (hitCheck((minDay + d) * MILLIS_PER_DAY + 43_200_000)) {
        dayMask[d] = 1;
        maskedDays += 1;
      }
    }

    let obsHits = 0;
    for (const e of evList) {
      const idx = e.dayNum - minDay;
      if (idx >= 0 && idx < totalDays && dayMask[idx] === 1) obsHits += 1;
    }
    const obsRate = obsHits / evList.length;

    const rng = createSeededRng(seed);
    let exceedOrEqual = 0;
    let sumSimHits = 0;
    for (let t = 0; t < poissonTrials; t += 1) {
      let sh = 0;
      for (let i = 0; i < evList.length; i += 1) {
        const dIdx = Math.floor(rng() * totalDays);
        if (dayMask[dIdx] === 1) sh += 1;
      }
      sumSimHits += sh;
      if (sh >= obsHits) exceedOrEqual += 1;
    }

    const nullMeanHits = sumSimHits / poissonTrials;
    const nullMeanRate = nullMeanHits / evList.length;

    return {
      id,
      label,
      observedHits: obsHits,
      observedPairs: evList.length,
      observedRate: Math.round(obsRate * 100000) / 100000,
      nullMeanRate: Math.round(nullMeanRate * 100000) / 100000,
      nullMeanHits: Math.round(nullMeanHits * 100) / 100,
      enrichmentRatio:
        nullMeanRate > 0
          ? Math.round((obsRate / nullMeanRate) * 1000) / 1000
          : 1.0,
      pValue:
        Math.round(((exceedOrEqual + 1) / (poissonTrials + 1)) * 100000) /
        100000,
      trials: poissonTrials,
      eclipseWindowCoveragePct:
        Math.round((maskedDays / totalDays) * 10000) / 100,
      spanYears: Math.round((spanMs / (365.25 * MILLIS_PER_DAY)) * 10) / 10,
    };
  };

  tests.push(
    runEclipseNull(
      allM7,
      'USGS_M70_DIRECT_ECLIPSE',
      'USGS M7.0+ (N=1,621) — Direct Solar/Lunar Eclipse Window (±3d)',
      'DIRECT',
      106,
    ),
  );
  tests.push(
    runEclipseNull(
      m75Events,
      'USGS_M75_SAROS_CORRIDOR',
      'USGS M7.5+ — 223mo Saros Eclipse Echo Corridor (±3d)',
      'SAROS',
      107,
    ),
  );
  tests.push(
    runEclipseNull(
      m75Events,
      'USGS_M75_METONIC_CORRIDOR',
      'USGS M7.5+ — 19yr Metonic Eclipse Echo Corridor (±3d)',
      'METONIC',
      108,
    ),
  );

  const fdrQs = benjaminiHochbergFDR(tests.map((t) => t.pValue));
  for (let i = 0; i < tests.length; i += 1) {
    tests[i].fdrQ = fdrQs[i];
  }

  return {
    source,
    totalM7Count: allM7.length,
    totalM75Count: m75Events.length,
    dateRange: {
      start: allM7[0]?.timeIso?.slice(0, 10) ?? null,
      end: allM7[allM7.length - 1]?.timeIso?.slice(0, 10) ?? null,
    },
    poissonTrials,
    tests,
  };
}

function loadMarketCsv(assetCode) {
  const filePath = path.join(FIXTURES_DIR, `market_${assetCode}.csv`);
  const raw = fs.readFileSync(filePath, 'utf8');
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const bars = [];
  for (let i = 1; i < lines.length; i += 1) {
    const [date, closeStr] = lines[i].split(',');
    const close = Number.parseFloat(closeStr);
    if (!date || !Number.isFinite(close)) continue;
    bars.push({
      date: date.trim(),
      close,
      dayNum: toUtcDayNumber(date.trim()),
    });
  }
  bars.sort((a, b) => a.dayNum - b.dayNum);
  return bars;
}

/**
 * Extract strictly walk-forward major 20-trading-day swing highs & lows as
 * historical anchor X-dates, then project forward Anchor Grid Rails strictly
 * out-of-sample (every Z-date strictly after the last anchor X-date + confirmation
 * lag of 20 bars so ZERO lookahead bias exists!).
 */
function buildWalkForwardChronosRail(bars, { profile, minScore = 2.0 }) {
  const pivotLag = 20;
  const highs = [];
  const lows = [];

  for (let i = pivotLag; i < bars.length - pivotLag; i += 1) {
    let isHigh = true;
    let isLow = true;
    for (let d = 1; d <= pivotLag; d += 1) {
      if (
        bars[i].close < bars[i - d].close ||
        bars[i].close < bars[i + d].close
      ) {
        isHigh = false;
      }
      if (
        bars[i].close > bars[i - d].close ||
        bars[i].close > bars[i + d].close
      ) {
        isLow = false;
      }
    }
    if (isHigh) {
      highs.push({
        date: bars[i].date,
        dayNum: bars[i].dayNum,
        confirmedAtDay: bars[i + pivotLag].dayNum,
      });
    } else if (isLow) {
      lows.push({
        date: bars[i].date,
        dayNum: bars[i].dayNum,
        confirmedAtDay: bars[i + pivotLag].dayNum,
      });
    }
  }

  // Rolling walk-forward projection: as each new major pivot confirms (strictly after `confirmedAtDay`),
  // take the most recent 10 confirmed major pivots and emit F8 MSRF-matched Z-dates strictly in the future
  // (up to next confirmation window, deduplicated per date).
  const railMap = new Map();

  const projectPivots = (pivots, expectedDirection) => {
    for (let idx = 3; idx < pivots.length; idx += 1) {
      const windowSlice = pivots.slice(Math.max(0, idx - 9), idx + 1);
      const confirmedDay = pivots[idx].confirmedAtDay;
      const horizonEnd =
        idx + 1 < pivots.length
          ? pivots[idx + 1].confirmedAtDay
          : bars[bars.length - 1].dayNum;
      const dates = windowSlice.map((p) => p.date);
      const proj = runOphisProjection({
        dates,
        profile,
        filters: { f1BeforeLastX: true, f5MaxDays: 2559, f8MsrfRequired: true },
      });
      for (const z of proj.processed) {
        if (z.dayNumber <= confirmedDay || z.dayNumber > horizonEnd) continue;
        if (z.score < minScore) continue;
        const key = `${z.date}:${expectedDirection}`;
        if (!railMap.has(key) || railMap.get(key).score < z.score) {
          railMap.set(key, {
            date: z.date,
            expectedDirection,
            score: z.score,
            provenance: `${profile}_F8_MSRF_ANCHOR_N${windowSlice.length}`,
          });
        }
      }
    }
  };

  projectPivots(highs, 'TOP');
  projectPivots(lows, 'BOTTOM');

  return [...railMap.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Evaluate Track 2B: Phoenix Chronos Bullion & Equity Null Bench across
 * Gold (`XAUUSD`), Silver (`XAGUSD`), S&P 500 (`SPX`), and ASX 200 (`AXJO`)
 * testing `ON_TIME`, `<= 3-Trading-Day Overshoot`, and `NO_SIDE_REBOUND_VETO`
 * against ordinary-day turn rates with BH-FDR.
 */
export function runChronosMarketBench() {
  const assets = [
    { code: 'XAUUSD', name: 'Gold (GC=F / XAUUSD)' },
    { code: 'XAGUSD', name: 'Silver (SI=F / XAGUSD)' },
    { code: 'SPX', name: 'S&P 500 (^GSPC)' },
    { code: 'AXJO', name: 'ASX 200 (^AXJO)' },
  ];

  const rows = [];

  for (const asset of assets) {
    const bars = loadMarketCsv(asset.code);
    for (const profile of [
      OPERATION_PROFILES.V12_DEFAULT_16,
      OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
    ]) {
      const rail = buildWalkForwardChronosRail(bars, {
        profile,
        minScore: 2.0,
      });

      const withVeto = gradePhoenixChronosRail({
        bars,
        anchorRail: rail,
        pivotWindow: 5,
        overshootMaxTradingDays: 3,
        applyReboundVeto: true,
      });
      const withoutVeto = gradePhoenixChronosRail({
        bars,
        anchorRail: rail,
        pivotWindow: 5,
        overshootMaxTradingDays: 3,
        applyReboundVeto: false,
      });

      // Exact binomial p-value of combined hits (ON_TIME + <=3d Overshoot) vs ordinary-day directional baseline
      const directionalBaselineWindow = withVeto.baselineWindowRate * 0.5;
      const directionalBaselineOnTime = withVeto.baselineOnTimeRate * 0.5;
      const pValueWindow = exactBinomialUpperTailP(
        withVeto.activeCalls,
        withVeto.combinedHits,
        directionalBaselineWindow,
      );
      const pValueOnTime = exactBinomialUpperTailP(
        withVeto.activeCalls,
        withVeto.onTimeHits,
        directionalBaselineOnTime,
      );

      rows.push({
        id: `CHRONOS_${asset.code}_${profile === OPERATION_PROFILES.V12_DEFAULT_16 ? 'V12' : 'CORE14'}`,
        assetCode: asset.code,
        assetName: asset.name,
        profile,
        barsCount: bars.length,
        dateRange: `${bars[0].date}..${bars[bars.length - 1].date}`,
        rawRailCalls: rail.length,
        activeCalls: withVeto.activeCalls,
        vetoedReboundCalls: withVeto.vetoedCount,
        onTimeHits: withVeto.onTimeHits,
        lateOvershootHits: withVeto.lateOvershootHits,
        combinedHits: withVeto.combinedHits,
        onTimeRatePct: Math.round(withVeto.onTimeRate * 10000) / 100,
        combinedRatePct: Math.round(withVeto.combinedRate * 10000) / 100,
        unvetoedCombinedRatePct:
          Math.round(withoutVeto.combinedRate * 10000) / 100,
        baselineOnTimePct: Math.round(directionalBaselineOnTime * 10000) / 100,
        baselineWindowPct: Math.round(directionalBaselineWindow * 10000) / 100,
        pValueOnTime: Math.round(pValueOnTime * 100000) / 100000,
        pValueWindow: Math.round(pValueWindow * 100000) / 100000,
      });
    }
  }

  const qWindow = benjaminiHochbergFDR(rows.map((r) => r.pValueWindow));
  const qOnTime = benjaminiHochbergFDR(rows.map((r) => r.pValueOnTime));
  for (let i = 0; i < rows.length; i += 1) {
    rows[i].fdrQWindow = qWindow[i];
    rows[i].fdrQOnTime = qOnTime[i];
  }

  return {
    assetsEvaluated: assets.map((a) => a.code),
    rows,
  };
}
