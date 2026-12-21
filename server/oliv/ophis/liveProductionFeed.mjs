/**
 * Stage 2.4 — Audit Gate 5: Stateless Google Cloud Run Cold-Start Live Production
 * Feed Adapter (Zero `.gev-cache/` Dependency).
 *
 * Computes live CSEP-532 `WATCH / WARNING / CRITICAL_LAIC` seismic hazard alerts
 * and NOAA `G2+` (`Kp >= 6.0 / Ap >= 48`) `27.2753d` Bartels Coronal-Hole
 * Recurrence alerts in `< 250ms` using ONLY the Git-tracked compact seed
 * (`server/oliv/ophis/data/csep532_live_seed.json`, `< 350 KB`), plus optional
 * single-request trailing USGS FDSN `M >= 5.0` and NOAA SWPC `Kp` delta fetches
 * that gracefully fall back to the committed seed when offline.
 *
 * Strictly isolated inside `server/oliv/ophis/` — never reads `.gev-cache/`.
 */
import fs from 'node:fs';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

import { resolveCsepTectonicRegion } from './csepTectonicRegions.mjs';
import {
  DEFAULT_ETAS_KERNELS,
  haversineDistanceKm,
} from './hawkesPointProcess.mjs';
import {
  MILLIS_PER_DAY,
  evaluateV12LunarAndEclipseWindow,
  fromUtcDayNumber,
} from './ophisEngine.mjs';
import { BARTELS_ROTATION_DAYS } from './totalsAndMolchan.mjs';

export const DEFAULT_CSEP532_SEED_URL = new URL(
  './data/csep532_live_seed.json',
  import.meta.url,
);

export const LIVE_DELTA_ENDPOINTS = Object.freeze({
  USGS_M50_FDSN_GEOJSON: 'https://earthquake.usgs.gov/fdsnws/event/1/query',
  NOAA_SWPC_PLANETARY_KP:
    'https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json',
});

let cachedSeed = null;
let cachedSeedPath = null;

/**
 * Encode an array of trailing `M >= 5.0` magnitudes (chronological oldest -> newest,
 * up to 150 entries) as compact `Uint16LE` hundredths (`round(mag * 100)`) base64.
 * Exact to `0.01` magnitude precision (zero quantization loss on USGS ComCat).
 *
 * @param {ArrayLike<number>} magnitudes
 * @returns {string}
 */
export function encodeMagRingBase64(magnitudes) {
  const n = Math.min(150, magnitudes.length);
  const offset = magnitudes.length - n;
  const buf = Buffer.allocUnsafe(n * 2);
  for (let i = 0; i < n; i += 1) {
    const m = magnitudes[offset + i];
    const scaled = Math.max(0, Math.min(65535, Math.round(m * 100)));
    buf.writeUInt16LE(scaled, i * 2);
  }
  return buf.toString('base64');
}

/**
 * Decode a compact `Uint16LE` hundredths base64 magnitude ring buffer back to
 * a `Float64Array` of magnitudes in chronological order (oldest -> newest).
 *
 * @param {string} b64
 * @returns {Float64Array}
 */
export function decodeMagRingBase64(b64) {
  if (!b64) return new Float64Array(0);
  const buf = Buffer.from(b64, 'base64');
  const n = Math.floor(buf.length / 2);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    out[i] = buf.readUInt16LE(i * 2) / 100;
  }
  return out;
}

/**
 * Load and parse the Git-tracked CSEP-532 + GFZ G2+ stateless cold-start seed.
 * Never reads `.gev-cache/` regardless of environment flags.
 *
 * @param {{ seedPath?: string | URL, forceReload?: boolean }} [options]
 */
export function loadStatelessLiveSeed({
  seedPath = DEFAULT_CSEP532_SEED_URL,
  forceReload = false,
} = {}) {
  const resolvedPath =
    seedPath instanceof URL ? fileURLToPath(seedPath) : String(seedPath);
  if (!forceReload && cachedSeed && cachedSeedPath === resolvedPath) {
    return cachedSeed;
  }
  const raw = fs.readFileSync(resolvedPath, 'utf8');
  const parsed = JSON.parse(raw);
  cachedSeed = parsed;
  cachedSeedPath = resolvedPath;
  return parsed;
}

/**
 * Clear the in-process memoized seed cache (useful for cold-start benchmarks
 * and stateless tests).
 */
export function clearStatelessSeedCache() {
  cachedSeed = null;
  cachedSeedPath = null;
}

/**
 * Parse a USGS FDSN GeoJSON response into sorted `M >= 5.0` delta events
 * strictly newer than `minTimeDays` and strictly earlier than `maxTimeDays`.
 *
 * @param {object} geojson
 * @param {{ minTimeDays?: number, maxTimeDays?: number, minMag?: number }} [options]
 */
export function parseUsgsGeoJsonDelta(
  geojson,
  { minTimeDays = -Infinity, maxTimeDays = Infinity, minMag = 5.0 } = {},
) {
  const features = Array.isArray(geojson?.features) ? geojson.features : [];
  const events = [];
  for (let i = 0; i < features.length; i += 1) {
    const f = features[i];
    const props = f?.properties;
    const coords = f?.geometry?.coordinates;
    if (!props || !Array.isArray(coords) || coords.length < 2) continue;
    const mag = Number(props.mag);
    const timeMs = Number(props.time);
    const lon = Number(coords[0]);
    const lat = Number(coords[1]);
    if (
      !Number.isFinite(mag) ||
      mag < minMag ||
      !Number.isFinite(timeMs) ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lon)
    ) {
      continue;
    }
    const timeDays = timeMs / MILLIS_PER_DAY;
    if (timeDays <= minTimeDays || timeDays >= maxTimeDays) continue;
    events.push({ timeDays, lat, lon, mag });
  }
  events.sort((a, b) => a.timeDays - b.timeDays);
  return events;
}

/**
 * Parse NOAA SWPC 3-hour Planetary Kp JSON rows into daily max-Kp `G2+` storm
 * candidates (`Kp >= 6.0`) strictly newer than `minDayNum`.
 *
 * @param {Array<Array<string | number>>} swpcRows
 * @param {{ minDayNum?: number, kpThreshold?: number }} [options]
 */
export function parseNoaaSwpcKpDelta(
  swpcRows,
  { minDayNum = -Infinity, kpThreshold = 6.0 } = {},
) {
  if (!Array.isArray(swpcRows) || swpcRows.length < 2) return [];
  const dailyMaxKp = new Map();
  // Row 0 is header: ["time_tag", "Kp", "a_running", "station_count"]
  for (let i = 1; i < swpcRows.length; i += 1) {
    const row = swpcRows[i];
    if (!Array.isArray(row) || row.length < 2) continue;
    const tag = String(row[0] || '').trim();
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(tag);
    if (!m) continue;
    const kp = Number.parseFloat(row[1]);
    if (!Number.isFinite(kp)) continue;
    const dayNum = Math.floor(
      Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / MILLIS_PER_DAY,
    );
    if (dayNum <= minDayNum) continue;
    const prev = dailyMaxKp.get(dayNum);
    if (prev === undefined || kp > prev) dailyMaxKp.set(dayNum, kp);
  }

  const out = [];
  for (const [dayNum, maxKp] of [...dailyMaxKp.entries()].sort(
    (a, b) => a[0] - b[0],
  )) {
    if (maxKp >= kpThreshold) {
      out.push({
        dayNum,
        date: fromUtcDayNumber(dayNum),
        maxKp: Math.round(maxKp * 100) / 100,
        severity: Math.max(1.0, (maxKp - 5.0) * 0.75),
      });
    }
  }
  return out;
}

/**
 * Evaluate live CSEP-532 seismic hazard tiers (`WATCH / WARNING / CRITICAL_LAIC`)
 * across all `532` active tectonic `5° × 5°` cells using ONLY the stateless seed
 * plus optional strictly causal `M >= 5.0` delta events (`> seedCutoffTimeDays`
 * and `< nowUtcMs / MILLIS_PER_DAY`).
 *
 * Exact algebraic equivalence to sweeping from 1973 because exponential Hawkes/ETAS
 * kernels satisfy the semigroup decay property and Aki-Utsu `b(t)` depends only
 * on the trailing 150 `M >= 5.0` magnitudes within `R = 500 km`.
 *
 * @param {{
 *   seed: object,
 *   nowUtcMs?: number,
 *   deltaEvents?: Array<{ timeDays: number, lat: number, lon: number, mag: number }>,
 *   topAlertLimit?: number,
 *   includeAllCells?: boolean,
 * }} params
 */
export function evaluateStatelessSeismicAlerts({
  seed,
  nowUtcMs = Date.now(),
  deltaEvents = [],
  topAlertLimit = 25,
  includeAllCells = false,
}) {
  const t0 = performance.now();
  const seis = seed.seismic;
  const queryTimeDays = nowUtcMs / MILLIS_PER_DAY;
  const cutoffTimeDays = seis.seedCutoffTimeDays;
  const radiusKm = seis.radiusKm ?? 500;
  const minEvents = seis.minEvents ?? 40;
  const mc = seis.mc ?? 5.0;
  const deltaM = seis.deltaM ?? 0.1;
  const d0Sq = (seis.d0Km ?? 50) * (seis.d0Km ?? 50);
  const kernels = DEFAULT_ETAS_KERNELS;
  const nK = kernels.length;

  const { etasQ65, etasQ75, burstQ75 } = seis.frozenThresholds;
  const { etasMu, etasSd, burstMu, burstSd } = seis.frozenDiscoveryScoring;

  // Strictly causal filter & sort of incoming delta M>=5.0 quakes
  const validDelta = [];
  for (let i = 0; i < deltaEvents.length; i += 1) {
    const ev = deltaEvents[i];
    if (
      ev &&
      Number.isFinite(ev.timeDays) &&
      ev.timeDays > cutoffTimeDays &&
      ev.timeDays < queryTimeDays &&
      Number.isFinite(ev.lat) &&
      Number.isFinite(ev.lon) &&
      Number.isFinite(ev.mag) &&
      ev.mag >= mc
    ) {
      validDelta.push(ev);
    }
  }
  validDelta.sort((a, b) => a.timeDays - b.timeDays);

  // Genuine v12 ±3.0d Eclipse / Syzygy tidal window at evaluation timestamp
  const tidalWin = evaluateV12LunarAndEclipseWindow(nowUtcMs, {
    lunarToleranceDays: 3.0,
    eclipseToleranceDays: 3.0,
  });
  const tidal3d = Boolean(tidalWin.inEclipseWindow || tidalWin.inSyzygyWindow);

  const cells = seis.cells;
  const nCells = cells.length;
  const counts = {
    CRITICAL_LAIC: 0,
    WARNING: 0,
    WATCH: 0,
    NOMINAL: 0,
  };
  const alerts = [];
  const allEvaluated = includeAllCells ? new Array(nCells) : null;
  const latDegCutoff = radiusKm / 111.0 + 0.5;

  for (let i = 0; i < nCells; i += 1) {
    // Tuple schema:
    // [cellKey, lat, lon, discBoxCount, discNeighborhoodCount, lastT, c0, c1, c2, c3, magCount, magRingB64]
    const tup = cells[i];
    const cellKey = tup[0];
    const lat = tup[1];
    const lon = tup[2];
    const discBoxCount = tup[3];
    let lastT = tup[5];
    const comp0 = tup[6];
    const comp1 = tup[7];
    const comp2 = tup[8];
    const comp3 = tup[9];
    const comp = [comp0, comp1, comp2, comp3];
    let magCount = tup[10];
    const baseRing = decodeMagRingBase64(tup[11]);

    // Apply any causal delta events strictly inside R = 500 km of this cell
    let extraMags = null;
    if (validDelta.length > 0) {
      for (let d = 0; d < validDelta.length; d += 1) {
        const ev = validDelta[d];
        if (Math.abs(ev.lat - lat) > latDegCutoff) continue;
        const distKm = haversineDistanceKm(lat, lon, ev.lat, ev.lon);
        if (distKm > radiusKm) continue;

        if (lastT !== null && ev.timeDays > lastT) {
          const dt = ev.timeDays - lastT;
          for (let k = 0; k < nK; k += 1) {
            comp[k] *= Math.exp(-kernels[k].beta * dt);
          }
        }
        const kappa = Math.exp(Math.min(3.5, Math.max(0, ev.mag - mc)));
        const spatialG = 1 / (1 + (distKm * distKm) / d0Sq);
        const baseWeight = kappa * spatialG;
        for (let k = 0; k < nK; k += 1) {
          comp[k] += baseWeight * kernels[k].weight;
        }
        lastT = ev.timeDays;
        if (!extraMags) extraMags = [];
        extraMags.push(ev.mag);
        magCount += 1;
      }
    }

    // Decay recursive Ogata ETAS state to `queryTimeDays`
    let etasIntensity = 0;
    let etasShort = 0;
    let etasLong = 0;
    if (lastT !== null) {
      const dt = Math.max(0, queryTimeDays - lastT);
      for (let k = 0; k < nK; k += 1) {
        const val = comp[k] * Math.exp(-kernels[k].beta * dt);
        etasIntensity += val;
        if (k <= 1) etasShort += val;
        if (k === nK - 1) etasLong += val;
      }
    }
    const etasLog = Math.log1p(etasIntensity);
    const etasBurstRatio = etasShort / (etasLong + 0.05);

    // Exact Aki-Utsu bShort (last 50) & bLong (last 150) over combined ring
    const extraLen = extraMags ? extraMags.length : 0;
    const totalAvail = Math.min(150, baseRing.length + extraLen);
    const useLong = totalAvail;
    const useShort = Math.min(50, totalAvail);
    let sumShort = 0;
    let sumLong = 0;
    for (let j = 0; j < useLong; j += 1) {
      let mVal;
      if (j < extraLen) {
        mVal = extraMags[extraLen - 1 - j];
      } else {
        mVal = baseRing[baseRing.length - 1 - (j - extraLen)];
      }
      sumLong += mVal;
      if (j < useShort) sumShort += mVal;
    }

    let bShort = NaN;
    let bLong = NaN;
    let deltaB = 0;
    let zB = 0;
    let isBValueDrop = false;
    if (useLong >= minEvents) {
      const meanShort = sumShort / useShort;
      const meanLong = sumLong / useLong;
      const denomS = meanShort - (mc - deltaM / 2);
      const denomL = meanLong - (mc - deltaM / 2);
      if (denomS > 1e-6 && denomL > 1e-6) {
        bShort = Math.LOG10E / denomS;
        bLong = Math.LOG10E / denomL;
        const sigS = bShort / Math.sqrt(useShort);
        const sigL = bLong / Math.sqrt(useLong);
        deltaB = bShort - bLong;
        zB = deltaB / Math.sqrt(sigS * sigS + sigL * sigL);
        isBValueDrop = deltaB <= -0.15 || zB <= -1.5;
      }
    }

    const isWatch = etasLog >= etasQ75 || etasBurstRatio >= burstQ75;
    const isWarning = isBValueDrop && etasLog >= etasQ65;
    const isCritical = isWarning && tidal3d;
    const tier = isCritical
      ? 'CRITICAL_LAIC'
      : isWarning
        ? 'WARNING'
        : isWatch
          ? 'WATCH'
          : 'NOMINAL';
    counts[tier] += 1;

    const zEtas = (etasLog - etasMu) / etasSd;
    const zBurst =
      (Math.log1p(Math.max(0, etasBurstRatio)) - burstMu) / burstSd;
    const bStress = isBValueDrop
      ? 1.2 + Math.min(2.0, Math.max(0, -zB - 1.0) * 0.5)
      : Math.max(0, -zB) * 0.35;
    const tidalBoost = tidal3d && isBValueDrop ? 0.5 : tidal3d ? 0.05 : 0;
    const hazardScore =
      0.55 * zEtas + 0.3 * zBurst + 0.45 * bStress + tidalBoost;

    const riGain =
      tier === 'CRITICAL_LAIC'
        ? 4.78
        : tier === 'WARNING'
          ? 4.14
          : tier === 'WATCH'
            ? 1.66
            : 1.0;

    if (tier !== 'NOMINAL' || includeAllCells) {
      const bShortRounded = Number.isFinite(bShort)
        ? Math.round(bShort * 1000) / 1000
        : null;
      const bLongRounded = Number.isFinite(bLong)
        ? Math.round(bLong * 1000) / 1000
        : null;
      const etasLogRounded = Math.round(etasLog * 10000) / 10000;
      const etasIntensityRounded = Math.round(etasIntensity * 10000) / 10000;
      const regionName = resolveCsepTectonicRegion(lat, lon);
      const rec = {
        cellKey,
        regionName,
        lat,
        lon,
        tier,
        riGain,
        discBoxCount,
        hazardScore: Math.round(hazardScore * 10000) / 10000,
        etasIntensity: etasIntensityRounded,
        etasScore: etasLogRounded,
        etasLog: etasLogRounded,
        etasBurstRatio: Math.round(etasBurstRatio * 10000) / 10000,
        bValue: bShortRounded ?? bLongRounded,
        bShort: bShortRounded,
        bLong: bLongRounded,
        deltaB: Math.round(deltaB * 1000) / 1000,
        zB: Math.round(zB * 1000) / 1000,
        isBValueDrop,
        tidal3d,
        magCount,
      };
      if (tier !== 'NOMINAL') alerts.push(rec);
      if (includeAllCells) allEvaluated[i] = rec;
    }
  }

  const tierRank = { CRITICAL_LAIC: 3, WARNING: 2, WATCH: 1, NOMINAL: 0 };
  alerts.sort((a, b) => {
    if (tierRank[b.tier] !== tierRank[a.tier]) {
      return tierRank[b.tier] - tierRank[a.tier];
    }
    return b.hazardScore - a.hazardScore;
  });

  const computeMs = Math.round((performance.now() - t0) * 1000) / 1000;
  return {
    evaluatedAtIso: new Date(nowUtcMs).toISOString(),
    seedCutoffIso: seis.seedCutoffIso,
    activeCellsTotal: nCells,
    deltaEventsApplied: validDelta.length,
    tidal3d,
    counts,
    activeCellKeys: alerts.map((a) => a.cellKey),
    topAlerts: alerts.slice(0, topAlertLimit),
    allCells: includeAllCells ? allEvaluated : undefined,
    computeMs,
  };
}

/**
 * Evaluate live NOAA `G2+` (`Kp >= 6.0 / Ap >= 48`) `27.2753d` Bartels
 * Coronal-Hole Recurrence alert status (plus 7-day causal outlook) using ONLY
 * the committed seed plus optional trailing NOAA SWPC `Kp` storm days.
 *
 * @param {{
 *   seed: object,
 *   nowUtcMs?: number,
 *   deltaStormOnsets?: Array<{ dayNum: number, date?: string, maxKp?: number, severity?: number }>,
 *   forecastHorizonDays?: number,
 * }} params
 */
export function evaluateStatelessG2BartelsAlert({
  seed,
  nowUtcMs = Date.now(),
  deltaStormOnsets = [],
  forecastHorizonDays = 7,
}) {
  const t0 = performance.now();
  const g2 = seed.spaceWeatherG2;
  const minGapDays = g2.minGapDays ?? 4;
  const rotDays = g2.bartelsRotationDays ?? BARTELS_ROTATION_DAYS;
  const sigmaDays = g2.sigmaDays ?? 1.6;
  const rotDecay = g2.rotDecay ?? 0.72;
  const rotMax = g2.rotMax ?? 4;
  const maxDeltaDays = g2.maxDeltaDays ?? 6.0;
  const bartelsQ80 = g2.frozenDiscoveryThresholds.bartelsQ80;

  const targetDayNum = Math.floor(nowUtcMs / MILLIS_PER_DAY);

  // Merge seed onsets + strictly newer delta onsets preserving exact 4-day refractory gap
  const mergedOnsets = g2.recentOnsets.map((o) => ({
    dayNum: o[0],
    severity: o[1],
  }));
  let lastOnsetDay =
    mergedOnsets.length > 0
      ? mergedOnsets[mergedOnsets.length - 1].dayNum
      : -Infinity;

  const sortedDelta = [...deltaStormOnsets]
    .filter(
      (o) =>
        o &&
        Number.isFinite(o.dayNum) &&
        o.dayNum > g2.seedLastDayNum &&
        o.dayNum <= targetDayNum,
    )
    .sort((a, b) => a.dayNum - b.dayNum);

  let deltaOnsetsApplied = 0;
  for (let i = 0; i < sortedDelta.length; i += 1) {
    const o = sortedDelta[i];
    if (o.dayNum - lastOnsetDay >= minGapDays) {
      mergedOnsets.push({
        dayNum: o.dayNum,
        severity: o.severity ?? Math.max(1.0, ((o.maxKp ?? 6.0) - 5.0) * 0.75),
      });
      lastOnsetDay = o.dayNum;
      deltaOnsetsApplied += 1;
    }
  }

  const scoreDay = (curDay) => {
    let bartelsScore = 0;
    const contributors = [];
    for (let i = mergedOnsets.length - 1; i >= 0; i -= 1) {
      const o = mergedOnsets[i];
      const dt = curDay - o.dayNum;
      if (dt < minGapDays) continue;
      if (dt > 120) break;
      for (let rot = 1; rot <= rotMax; rot += 1) {
        const diff = dt - rot * rotDays;
        if (Math.abs(diff) <= maxDeltaDays) {
          const rotWeight = Math.pow(rotDecay, rot - 1);
          const contrib =
            o.severity *
            rotWeight *
            Math.exp(-0.5 * (diff / sigmaDays) * (diff / sigmaDays));
          bartelsScore += contrib;
          if (contrib >= 0.05) {
            contributors.push({
              onsetDate: fromUtcDayNumber(o.dayNum),
              rotation: rot,
              dtDays: dt,
              contribution: Math.round(contrib * 10000) / 10000,
            });
          }
        }
      }
    }
    const alertActive = bartelsScore >= bartelsQ80;
    return {
      dayNum: curDay,
      date: fromUtcDayNumber(curDay),
      bartelsScore: Math.round(bartelsScore * 10000) / 10000,
      thresholdQ80: bartelsQ80,
      alertActive,
      status: alertActive ? 'G2_BARTELS_ALERT' : 'QUIET',
      contributors,
    };
  };

  const today = scoreDay(targetDayNum);
  const outlook = [];
  for (let d = 0; d <= forecastHorizonDays; d += 1) {
    outlook.push(scoreDay(targetDayNum + d));
  }

  const computeMs = Math.round((performance.now() - t0) * 1000) / 1000;
  return {
    evaluatedAtIso: new Date(nowUtcMs).toISOString(),
    seedLastDate: g2.seedLastDate,
    deltaOnsetsApplied,
    canonicalEngineId: 'ENG_08_GFZ_G2_BARTELS_27D_SPACE_WEATHER',
    bartelsQ80,
    today,
    outlook,
    computeMs,
  };
}

/**
 * Optional single-request trailing USGS FDSN `M >= 5.0` & NOAA SWPC `Kp`
 * delta fetcher. Gracefully falls back with empty deltas if offline or timed out.
 *
 * @param {{
 *   seed: object,
 *   nowUtcMs?: number,
 *   timeoutMs?: number,
 *   fetchImpl?: typeof fetch,
 * }} params
 */
export async function fetchLiveDeltaFeeds({
  seed,
  nowUtcMs = Date.now(),
  timeoutMs = 3500,
  fetchImpl = globalThis.fetch,
}) {
  const result = {
    usgsDeltaEvents: [],
    noaaDeltaOnsets: [],
    usgsStatus: 'SKIPPED_OFFLINE',
    noaaStatus: 'SKIPPED_OFFLINE',
  };
  if (typeof fetchImpl !== 'function') return result;

  const queryTimeDays = nowUtcMs / MILLIS_PER_DAY;
  const usgsUrl =
    `${LIVE_DELTA_ENDPOINTS.USGS_M50_FDSN_GEOJSON}?format=geojson&minmagnitude=5.0` +
    `&starttime=${encodeURIComponent(seed.seismic.seedCutoffIso)}` +
    `&endtime=${encodeURIComponent(new Date(nowUtcMs).toISOString())}`;

  const fetchJson = async (url) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetchImpl(url, {
        signal: controller.signal,
        headers: { 'User-Agent': 'OLIV-Stage24-StatelessFeed/1.0' },
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      return await resp.json();
    } finally {
      clearTimeout(timer);
    }
  };

  const [usgsRes, noaaRes] = await Promise.allSettled([
    fetchJson(usgsUrl),
    fetchJson(LIVE_DELTA_ENDPOINTS.NOAA_SWPC_PLANETARY_KP),
  ]);

  if (usgsRes.status === 'fulfilled') {
    result.usgsDeltaEvents = parseUsgsGeoJsonDelta(usgsRes.value, {
      minTimeDays: seed.seismic.seedCutoffTimeDays,
      maxTimeDays: queryTimeDays,
      minMag: seed.seismic.mc ?? 5.0,
    });
    result.usgsStatus = `OK:${result.usgsDeltaEvents.length}`;
  } else {
    result.usgsStatus = `FALLBACK_SEED:${usgsRes.reason?.message || 'offline'}`;
  }

  if (noaaRes.status === 'fulfilled') {
    result.noaaDeltaOnsets = parseNoaaSwpcKpDelta(noaaRes.value, {
      minDayNum: seed.spaceWeatherG2.seedLastDayNum,
      kpThreshold: 6.0,
    });
    result.noaaStatus = `OK:${result.noaaDeltaOnsets.length}`;
  } else {
    result.noaaStatus = `FALLBACK_SEED:${noaaRes.reason?.message || 'offline'}`;
  }

  return result;
}

/**
 * End-to-end Stateless Cloud Run Cold-Start Live Production Snapshot.
 * Uses ONLY Git-tracked `csep532_live_seed.json` (zero `.gev-cache/` dependency)
 * plus optional single-request USGS/NOAA delta fetch with offline seed fallback.
 *
 * @param {{
 *   nowUtcMs?: number,
 *   fetchLive?: boolean,
 *   timeoutMs?: number,
 *   fetchImpl?: typeof fetch,
 *   seedPath?: string | URL,
 *   forceReloadSeed?: boolean,
 *   topAlertLimit?: number,
 * }} [options]
 */
export async function computeLiveProductionSnapshot({
  nowUtcMs = Date.now(),
  fetchLive = false,
  timeoutMs = 3500,
  fetchImpl = globalThis.fetch,
  seedPath = DEFAULT_CSEP532_SEED_URL,
  forceReloadSeed = false,
  topAlertLimit = 25,
} = {}) {
  const tStart = performance.now();
  const tLoad0 = performance.now();
  const seed = loadStatelessLiveSeed({
    seedPath,
    forceReload: forceReloadSeed,
  });
  const seedLoadMs = Math.round((performance.now() - tLoad0) * 1000) / 1000;

  let delta = {
    usgsDeltaEvents: [],
    noaaDeltaOnsets: [],
    usgsStatus: 'SEED_ONLY',
    noaaStatus: 'SEED_ONLY',
  };
  let deltaFetchMs = 0;

  if (fetchLive) {
    const tFetch0 = performance.now();
    delta = await fetchLiveDeltaFeeds({
      seed,
      nowUtcMs,
      timeoutMs,
      fetchImpl,
    });
    deltaFetchMs = Math.round((performance.now() - tFetch0) * 1000) / 1000;
  }

  const seismic = evaluateStatelessSeismicAlerts({
    seed,
    nowUtcMs,
    deltaEvents: delta.usgsDeltaEvents,
    topAlertLimit,
  });
  const spaceWeatherG2 = evaluateStatelessG2BartelsAlert({
    seed,
    nowUtcMs,
    deltaStormOnsets: delta.noaaDeltaOnsets,
  });

  const totalComputeMs =
    Math.round(
      (seedLoadMs + seismic.computeMs + spaceWeatherG2.computeMs) * 1000,
    ) / 1000;
  const totalWallMs = Math.round((performance.now() - tStart) * 1000) / 1000;

  return {
    schemaVersion: 'oliv.stage24.stateless_live_snapshot.v1',
    stateless: true,
    gevCacheDependency: false,
    statelessNoCacheEnv: process.env.OLIV_STATELESS_NO_CACHE === '1',
    mode: fetchLive ? 'SEED_PLUS_LIVE_DELTA' : 'SEED_ONLY_STATELESS',
    deltaStatus: {
      usgs: delta.usgsStatus,
      noaa: delta.noaaStatus,
    },
    latencyMs: {
      seedLoadMs,
      deltaFetchMs,
      seismicComputeMs: seismic.computeMs,
      g2ComputeMs: spaceWeatherG2.computeMs,
      totalComputeMs,
      totalWallMs,
    },
    seismic,
    spaceWeatherG2,
  };
}
