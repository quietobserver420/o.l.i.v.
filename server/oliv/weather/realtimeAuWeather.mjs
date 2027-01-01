/**
 * Phase 3B.4 — Radial-Only Cosine-Exact BoM `.T.` Radar, NASA GIBS Himawari-L6 /
 * Completed-Pass VIIRS-L9 Clouds & `HTTP 204`-Safe Live METAR Weather Engine
 * (`server/oliv/weather/realtimeAuWeather.mjs`).
 *
 * Mounted at `/api/oliv/weather` inside `olivServerPlugin` (identical in Vite
 * dev & production `cloudrunServer.mjs`), behind `cloudAuthGate` +
 * defense-in-depth `sameSiteGated` and `OLIV_CLOUD_AUTH_VERIFIED`:
 *  - `GET /bom-radar`       — `3m`-cached single-site centered `512×512` `.T.`
 *                             radial radar domes (`IDR643`, `IDR642`, `IDR023`,
 *                             `IDR713`, `IDR663`, `IDR703`, `IDR633`, `IDR763`,
 *                             `IDR403` — NEVER non-radial bannered `IDR00004`!)
 *                             with exact latitude cosine bounds (`dLat = R/111.132`,
 *                             `dLon = R/(111.320 * cos(lat))`), paired with
 *                             RainViewer `z <= 7` global mosaic & Open-Meteo
 *                             regional precipitation grid fallback.
 *  - `GET /bom-radar/frame` — Proxies validated single-site `.T.<YYYYMMDDHHMM>.png`
 *                             radar transparency frames (`User-Agent` compliant).
 *  - `GET /clouds`          — NASA GIBS `Time = "default"` Himawari-9 10m Clean IR
 *                             (`GoogleMapsCompatible_Level6`) + Completed-Pass
 *                             (`now - 28h`) VIIRS True-Color (`Level9`) configs.
 *  - `GET /metar`           — `3m`-cached `aviationweather.gov` JSON METAR/SPECI
 *                             (`YPED`, `YPAD`, `YPPF`, `YPWR`, `YMML`, `YSSY`,
 *                             `YBBN`, `YPPH`, `YPDN`, `YSCB`, `YMHB`) guarding
 *                             `HTTP 204` or empty body cleanly as `[]` BEFORE
 *                             `JSON.parse`, with Open-Meteo QNH fallback and
 *                             `getNearestMetarStation(lat, lon)` for Omni-Probe.
 */

import { sameSiteGated } from '../../providers/common/same-site.js';
import { OLIV_PLANETARY_USER_AGENT } from '../adsbFeedShield.mjs';
import {
  OLIV_CLOUD_AUTH_VERIFIED,
  isAuthGateEnabled,
} from '../cloudAuthGate.mjs';
import { haversineKm } from '../h3PlanetaryGrid.mjs';

export const WEATHER_USER_AGENT = OLIV_PLANETARY_USER_AGENT;
export const WEATHER_CACHE_TTL_MS = 3 * 60_000;
export const RAINVIEWER_MAPS_URL =
  'https://api.rainviewer.com/public/weather-maps.json';
export const AVIATION_WEATHER_METAR_IDS = Object.freeze([
  'YPED',
  'YPAD',
  'YPPF',
  'YPWR',
  'YMML',
  'YSSY',
  'YBBN',
  'YPPH',
  'YPDN',
  'YSCB',
  'YMHB',
]);
export const AVIATION_WEATHER_METAR_URL = `https://aviationweather.gov/api/data/metar?ids=${AVIATION_WEATHER_METAR_IDS.join(',')}&format=json`;

/**
 * Strictly centered single-site `512×512` BoM `.T.` radial Doppler radar domes.
 * Non-radial national composites (`IDR00004`) are explicitly excluded so radial
 * `rangeKm` geometry is always mathematically exact.
 */
export const BOM_RADIAL_RADARS = Object.freeze([
  Object.freeze({
    id: 'IDR643',
    name: 'Adelaide Buckland Park (128 km)',
    region: 'SA',
    centerLat: -34.6169,
    centerLon: 138.4689,
    rangeKm: 128,
    minZoom: 7,
    maxZoom: 14,
  }),
  Object.freeze({
    id: 'IDR642',
    name: 'Adelaide Buckland Park (256 km)',
    region: 'SA',
    centerLat: -34.6169,
    centerLon: 138.4689,
    rangeKm: 256,
    minZoom: 6,
    maxZoom: 12,
  }),
  Object.freeze({
    id: 'IDR023',
    name: 'Melbourne Laverton (128 km)',
    region: 'VIC',
    centerLat: -37.8553,
    centerLon: 144.7555,
    rangeKm: 128,
    minZoom: 7,
    maxZoom: 14,
  }),
  Object.freeze({
    id: 'IDR713',
    name: 'Sydney Terrey Hills (128 km)',
    region: 'NSW',
    centerLat: -33.7008,
    centerLon: 151.2094,
    rangeKm: 128,
    minZoom: 7,
    maxZoom: 14,
  }),
  Object.freeze({
    id: 'IDR663',
    name: 'Brisbane Mt Stapylton (128 km)',
    region: 'QLD',
    centerLat: -27.7178,
    centerLon: 153.24,
    rangeKm: 128,
    minZoom: 7,
    maxZoom: 14,
  }),
  Object.freeze({
    id: 'IDR703',
    name: 'Perth Serpentine (128 km)',
    region: 'WA',
    centerLat: -32.3917,
    centerLon: 115.867,
    rangeKm: 128,
    minZoom: 7,
    maxZoom: 14,
  }),
  Object.freeze({
    id: 'IDR633',
    name: 'Darwin Berrimah (128 km)',
    region: 'NT',
    centerLat: -12.4572,
    centerLon: 130.9253,
    rangeKm: 128,
    minZoom: 7,
    maxZoom: 14,
  }),
  Object.freeze({
    id: 'IDR763',
    name: 'Hobart Mt Koonya (128 km)',
    region: 'TAS',
    centerLat: -43.1122,
    centerLon: 147.8058,
    rangeKm: 128,
    minZoom: 7,
    maxZoom: 14,
  }),
  Object.freeze({
    id: 'IDR403',
    name: 'Canberra Captains Flat (128 km)',
    region: 'ACT',
    centerLat: -35.6614,
    centerLon: 149.5122,
    rangeKm: 128,
    minZoom: 7,
    maxZoom: 14,
  }),
]);

export const AU_METAR_STATION_CATALOG = Object.freeze({
  YPED: {
    name: 'RAAF Base Edinburgh',
    lat: -34.7025,
    lon: 138.6208,
    elevM: 20,
  },
  YPAD: { name: 'Adelaide Airport', lat: -34.945, lon: 138.5306, elevM: 6 },
  YPPF: { name: 'Parafield Airport', lat: -34.7933, lon: 138.6331, elevM: 17 },
  YPWR: { name: 'Woomera Airfield', lat: -31.1442, lon: 136.8169, elevM: 167 },
  YMML: {
    name: 'Melbourne Tullamarine',
    lat: -37.6733,
    lon: 144.8433,
    elevM: 132,
  },
  YSSY: {
    name: 'Sydney Kingsford Smith',
    lat: -33.9461,
    lon: 151.1772,
    elevM: 6,
  },
  YBBN: { name: 'Brisbane Airport', lat: -27.3842, lon: 153.1175, elevM: 4 },
  YPPH: { name: 'Perth Airport', lat: -31.9403, lon: 115.9669, elevM: 20 },
  YPDN: {
    name: 'Darwin International',
    lat: -12.4147,
    lon: 130.8767,
    elevM: 31,
  },
  YSCB: { name: 'Canberra Airport', lat: -35.3069, lon: 149.195, elevM: 575 },
  YMHB: { name: 'Hobart Airport', lat: -42.8361, lon: 147.5103, elevM: 4 },
});

/**
 * Compute exact WGS84 bounding rectangle for a centered single-site radial
 * radar dome using latitude cosine scaling:
 *   `dLat = rangeKm / 111.132`
 *   `dLon = rangeKm / (111.320 * Math.cos(centerLat * Math.PI / 180))`
 */
export function computeRadialRadarBounds(centerLat, centerLon, rangeKm) {
  const lat = Number(centerLat);
  const lon = Number(centerLon);
  const rKm = Math.max(10, Number(rangeKm) || 128);
  const dLat = rKm / 111.132;
  const cosLat = Math.max(0.15, Math.cos((lat * Math.PI) / 180));
  const dLon = rKm / (111.32 * cosLat);
  return {
    dLat: Math.round(dLat * 1e6) / 1e6,
    dLon: Math.round(dLon * 1e6) / 1e6,
    south: Math.round((lat - dLat) * 1e6) / 1e6,
    north: Math.round((lat + dLat) * 1e6) / 1e6,
    west: Math.round((lon - dLon) * 1e6) / 1e6,
    east: Math.round((lon + dLon) * 1e6) / 1e6,
  };
}

/**
 * Extract pure `.T.<YYYYMMDDHHMM>.png` radial frame timestamps from a BoM
 * `IDRxxx.loop.shtml` page HTML string.
 */
export function extractBomLoopTimestamps(html, radarId) {
  const id = String(radarId || '').toUpperCase();
  if (!/^IDR\d{3}$/.test(id)) return [];
  const re = new RegExp(`${id}\\.T\\.(\\d{12})\\.png`, 'g');
  const seen = new Set();
  const list = [];
  let match;
  while ((match = re.exec(String(html || ''))) !== null) {
    const ts = match[1];
    if (!seen.has(ts)) {
      seen.add(ts);
      list.push(ts);
    }
  }
  return list.sort();
}

/**
 * Build NASA GIBS `Time = "default"` Himawari-9 10m Clean IR (`Level6`) and
 * Completed-Pass (`now - 28h`) VIIRS True-Color (`Level9`) WMTS layer configs.
 */
export function buildGibsCloudLayerConfigs(nowMs = Date.now()) {
  const completedUtcDate = new Date(nowMs - 28 * 3_600_000)
    .toISOString()
    .slice(0, 10);
  return {
    generatedAtUtc: new Date(nowMs).toISOString(),
    completedUtcDate,
    himawariIr: {
      id: 'Himawari_AHI_Band13_Clean_Infrared',
      label: 'Himawari-9 AHI Band 13 Clean IR (10m Geostationary)',
      timeToken: 'default',
      tileMatrixSet: 'GoogleMapsCompatible_Level6',
      maximumLevel: 6,
      alpha: 0.62,
      urlTemplate:
        'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/Himawari_AHI_Band13_Clean_Infrared/default/default/GoogleMapsCompatible_Level6/{z}/{y}/{x}.png',
    },
    viirsTrueColor: {
      id: 'VIIRS_SNPP_CorrectedReflectance_TrueColor',
      label: `VIIRS SNPP TrueColor Completed Pass (${completedUtcDate})`,
      timeToken: completedUtcDate,
      tileMatrixSet: 'GoogleMapsCompatible_Level9',
      maximumLevel: 9,
      alpha: 0.58,
      urlTemplate: `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_SNPP_CorrectedReflectance_TrueColor/default/${completedUtcDate}/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg`,
    },
  };
}

/**
 * Safely parse an `aviationweather.gov` METAR JSON HTTP response, explicitly
 * guarding `HTTP 204 No Content` and empty bodies as `[]` BEFORE `JSON.parse`.
 */
export async function parseMetarResponseSafe(resp) {
  if (!resp || resp.status === 204) return [];
  if (!resp.ok) {
    void resp.body?.cancel?.().catch?.(() => {});
    return [];
  }
  const text = (await resp.text()).trim();
  if (!text) return [];
  try {
    const parsed = JSON.parse(text);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function normalizeMetarStationRows(
  rawRows = [],
  provenance = 'LIVE_REMOTE_200',
) {
  const out = [];
  for (let i = 0; i < rawRows.length; i += 1) {
    const r = rawRows[i];
    if (!r || typeof r !== 'object') continue;
    const icaoId = String(r.icaoId || r.station_id || r.id || '')
      .trim()
      .toUpperCase();
    const meta = AU_METAR_STATION_CATALOG[icaoId];
    const lat = Number(r.lat ?? meta?.lat);
    const lon = Number(r.lon ?? meta?.lon);
    if (!icaoId || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const altim = Number(r.altim ?? r.qnhHpa ?? r.pressureHpa);
    const qnhHpa =
      Number.isFinite(altim) && altim > 800 && altim < 1100
        ? Math.round(altim * 10) / 10
        : Number.isFinite(altim) && altim > 25 && altim < 35
          ? Math.round(altim * 33.8639 * 10) / 10
          : null;
    const tempC = Number.isFinite(Number(r.temp)) ? Number(r.temp) : null;
    const dewpC = Number.isFinite(Number(r.dewp)) ? Number(r.dewp) : null;
    const wdirDeg = Number.isFinite(Number(r.wdir)) ? Number(r.wdir) : null;
    const wspdKt = Number.isFinite(Number(r.wspd)) ? Number(r.wspd) : null;
    const wgstKt = Number.isFinite(Number(r.wgst)) ? Number(r.wgst) : null;
    out.push({
      icaoId,
      name: meta?.name || String(r.name || icaoId),
      lat: Math.round(lat * 1e4) / 1e4,
      lon: Math.round(lon * 1e4) / 1e4,
      elevM: Number.isFinite(Number(r.elev))
        ? Number(r.elev)
        : (meta?.elevM ?? 0),
      tempC,
      dewpC,
      wdirDeg,
      wspdKt,
      wgstKt,
      qnhHpa,
      fltCat: String(r.fltCat || r.fltcat || 'VFR').toUpperCase(),
      rawOb: String(r.rawOb || '').trim(),
      reportTime: r.reportTime || r.obsTime || null,
      provenance,
    });
  }
  return out;
}

function sendJson(res, status, payload, extraHeaders = {}) {
  if (res.destroyed || res.writableEnded) return;
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, v);
  }
  res.end(JSON.stringify(payload));
}

/**
 * Create the authenticated `/api/oliv/weather` router middleware.
 */
export function createRealtimeAuWeatherMiddleware({
  env = () => process.env,
  fetchImpl = (...args) => globalThis.fetch(...args),
  now = () => Date.now(),
} = {}) {
  let radarCache = { atMs: 0, data: null };
  let metarCache = { atMs: 0, data: null };
  const radarById = new Map(BOM_RADIAL_RADARS.map((r) => [r.id, r]));

  async function handleBomRadar(parsedUrl, currentEnv) {
    const tsMs = now();
    const reqSite = String(parsedUrl.searchParams.get('site') || 'IDR643')
      .trim()
      .toUpperCase();
    const disableExternal = currentEnv?.OLIV_DISABLE_EXTERNAL_FEEDS === '1';

    if (
      radarCache.data &&
      tsMs - radarCache.atMs < WEATHER_CACHE_TTL_MS &&
      radarCache.data.primarySite === reqSite
    ) {
      return { ...radarCache.data, cached: true };
    }

    const activeRadar = radarById.get(reqSite) || BOM_RADIAL_RADARS[0];
    let bomTimestamps = [];
    let bomProvenance = 'CLEAR_SKY_0_ECHO';
    if (!disableExternal) {
      try {
        const loopUrl = `https://reg.bom.gov.au/products/${activeRadar.id}.loop.shtml`;
        const resp = await fetchImpl(loopUrl, {
          headers: {
            Accept: 'text/html',
            'User-Agent': WEATHER_USER_AGENT,
          },
          signal: AbortSignal.timeout(3_500),
        });
        if (resp.ok) {
          const html = await resp.text();
          bomTimestamps = extractBomLoopTimestamps(html, activeRadar.id);
          if (bomTimestamps.length > 0) {
            bomProvenance = 'LIVE_REMOTE_200';
          }
        } else {
          void resp.body?.cancel?.().catch?.(() => {});
        }
      } catch {
        /* datacenter WAF or offline -> fall back cleanly to RainViewer + Open-Meteo */
      }
    }

    // RainViewer global z <= 7 mosaic
    let rainViewer = {
      available: false,
      maxNativeZoom: 7,
      tileUrlTemplate: null,
      frameTimeUtc: null,
      provenance: 'REFERENCE_BASELINE',
    };
    if (!disableExternal) {
      try {
        const resp = await fetchImpl(RAINVIEWER_MAPS_URL, {
          headers: {
            Accept: 'application/json',
            'User-Agent': WEATHER_USER_AGENT,
          },
          signal: AbortSignal.timeout(3_500),
        });
        if (resp.ok) {
          const rv = await resp.json();
          const host = String(
            rv?.host || 'https://tilecache.rainviewer.com',
          ).replace(/\/+$/, '');
          const past = Array.isArray(rv?.radar?.past) ? rv.radar.past : [];
          const latest = past[past.length - 1];
          if (latest?.path) {
            rainViewer = {
              available: true,
              maxNativeZoom: 7,
              tileUrlTemplate: `${host}${latest.path}/256/{z}/{x}/{y}/2/1_1.png`,
              frameTimeUtc: Number.isFinite(Number(latest.time))
                ? new Date(Number(latest.time) * 1000).toISOString()
                : null,
              provenance: 'LIVE_REMOTE_200',
            };
          }
        } else {
          void resp.body?.cancel?.().catch?.(() => {});
        }
      } catch {
        /* non-fatal */
      }
    }

    // Open-Meteo regional precip grid fallback when BoM direct PNGs are unavailable
    let precipFallback = null;
    if (!disableExternal && bomTimestamps.length === 0) {
      try {
        const omUrl =
          `https://api.open-meteo.com/v1/forecast?latitude=${activeRadar.centerLat}&longitude=${activeRadar.centerLon}` +
          '&current=precipitation,rain,cloud_cover,surface_pressure';
        const resp = await fetchImpl(omUrl, {
          headers: {
            Accept: 'application/json',
            'User-Agent': WEATHER_USER_AGENT,
          },
          signal: AbortSignal.timeout(2_500),
        });
        if (resp.ok) {
          const om = await resp.json();
          const precipMm = Number(om?.current?.precipitation ?? 0);
          precipFallback = {
            provenance:
              precipMm > 0 ? 'LIVE_PRECIP_GRID_FALLBACK' : 'CLEAR_SKY_0_ECHO',
            precipitationMm: precipMm,
            rainMm: Number(om?.current?.rain ?? 0),
            cloudCoverPct: Number(om?.current?.cloud_cover ?? 0),
          };
          bomProvenance = precipFallback.provenance;
        } else {
          void resp.body?.cancel?.().catch?.(() => {});
        }
      } catch {
        /* retain CLEAR_SKY_0_ECHO */
      }
    }

    const latestTs = bomTimestamps[bomTimestamps.length - 1] || null;
    const domes = BOM_RADIAL_RADARS.map((r) => {
      const bounds = computeRadialRadarBounds(
        r.centerLat,
        r.centerLon,
        r.rangeKm,
      );
      const isPrimary = r.id === activeRadar.id;
      const frameUrl =
        isPrimary && latestTs
          ? `/api/oliv/weather/bom-radar/frame?id=${encodeURIComponent(r.id)}&ts=${encodeURIComponent(latestTs)}`
          : null;
      return {
        ...r,
        bounds,
        latestTimestamp: isPrimary ? latestTs : null,
        frameUrl,
        framesCount: isPrimary ? bomTimestamps.length : 0,
      };
    });

    const packed = {
      ok: true,
      timestampUtc: new Date(tsMs).toISOString(),
      cacheTtlSec: WEATHER_CACHE_TTL_MS / 1000,
      primarySite: activeRadar.id,
      radialOnly: true,
      excludedNonRadial: ['IDR00004'],
      provenance: bomProvenance,
      domes,
      rainViewer,
      precipFallback,
      cached: false,
    };
    radarCache = { atMs: tsMs, data: packed };
    return packed;
  }

  async function handleMetar(currentEnv) {
    const tsMs = now();
    if (metarCache.data && tsMs - metarCache.atMs < WEATHER_CACHE_TTL_MS) {
      return { ...metarCache.data, cached: true };
    }

    let stations = [];
    let provenance = 'REFERENCE_BASELINE';
    let upstreamStatus = null;
    if (currentEnv?.OLIV_DISABLE_EXTERNAL_FEEDS !== '1') {
      try {
        const resp = await fetchImpl(AVIATION_WEATHER_METAR_URL, {
          headers: {
            Accept: 'application/json',
            'User-Agent': WEATHER_USER_AGENT,
          },
          signal: AbortSignal.timeout(3_500),
        });
        upstreamStatus = resp.status;
        const rawList = await parseMetarResponseSafe(resp);
        if (rawList.length > 0) {
          stations = normalizeMetarStationRows(rawList, 'LIVE_REMOTE_200');
          provenance = 'LIVE_REMOTE_200';
        }
      } catch {
        /* fall through to Open-Meteo / baseline */
      }

      if (stations.length === 0) {
        try {
          const omUrl =
            'https://api.open-meteo.com/v1/forecast?latitude=-34.7025&longitude=138.6208&current=temperature_2m,pressure_msl,wind_speed_10m,wind_direction_10m&wind_speed_unit=kn';
          const resp = await fetchImpl(omUrl, {
            headers: {
              Accept: 'application/json',
              'User-Agent': WEATHER_USER_AGENT,
            },
            signal: AbortSignal.timeout(2_500),
          });
          if (resp.ok) {
            const om = await resp.json();
            const c = om?.current;
            if (c) {
              stations = normalizeMetarStationRows(
                [
                  {
                    icaoId: 'YPED',
                    temp: c.temperature_2m,
                    altim: c.pressure_msl,
                    wdir: c.wind_direction_10m,
                    wspd: c.wind_speed_10m,
                    fltCat: 'VFR',
                    reportTime: c.time || new Date(tsMs).toISOString(),
                    rawOb: `OPEN-METEO YPED QNH ${Math.round(Number(c.pressure_msl) || 1013)} hPa`,
                  },
                ],
                'OPEN_METEO_FALLBACK',
              );
              provenance = 'OPEN_METEO_FALLBACK';
            }
          } else {
            void resp.body?.cancel?.().catch?.(() => {});
          }
        } catch {
          /* retain baseline */
        }
      }
    }

    if (stations.length === 0) {
      stations = normalizeMetarStationRows(
        [
          {
            icaoId: 'YPED',
            temp: 22.4,
            dewp: 11.2,
            wdir: 210,
            wspd: 11,
            altim: 1015.4,
            fltCat: 'VFR',
            reportTime: new Date(tsMs).toISOString(),
            rawOb: 'METAR YPED AUTO 21011KT CAVOK 22/11 Q1015',
          },
          {
            icaoId: 'YPAD',
            temp: 21.8,
            dewp: 12.0,
            wdir: 205,
            wspd: 13,
            altim: 1015.6,
            fltCat: 'VFR',
            reportTime: new Date(tsMs).toISOString(),
            rawOb: 'METAR YPAD AUTO 20513KT CAVOK 22/12 Q1016',
          },
          {
            icaoId: 'YPPF',
            temp: 22.1,
            dewp: 11.5,
            wdir: 215,
            wspd: 10,
            altim: 1015.5,
            fltCat: 'VFR',
            reportTime: new Date(tsMs).toISOString(),
            rawOb: 'METAR YPPF AUTO 21510KT CAVOK 22/12 Q1016',
          },
          {
            icaoId: 'YPWR',
            temp: 26.8,
            dewp: 5.4,
            wdir: 190,
            wspd: 9,
            altim: 1014.2,
            fltCat: 'VFR',
            reportTime: new Date(tsMs).toISOString(),
            rawOb: 'METAR YPWR AUTO 19009KT CAVOK 27/05 Q1014',
          },
        ],
        'REFERENCE_BASELINE',
      );
    }

    const packed = {
      ok: true,
      timestampUtc: new Date(tsMs).toISOString(),
      cacheTtlSec: WEATHER_CACHE_TTL_MS / 1000,
      upstreamStatus,
      provenance,
      stationCount: stations.length,
      stations,
      cached: false,
    };
    metarCache = { atMs: tsMs, data: packed };
    return packed;
  }

  /**
   * Return the closest cached (or baseline) METAR station within `maxDistKm`
   * for zero-latency `Omni-Probe` surface QNH hydration.
   */
  function getNearestMetarStation(lat, lon, maxDistKm = 180) {
    const stations = metarCache.data?.stations;
    if (!Array.isArray(stations) || stations.length === 0) return null;
    let best = null;
    let bestDist = Infinity;
    for (let i = 0; i < stations.length; i += 1) {
      const s = stations[i];
      if (!Number.isFinite(s.qnhHpa)) continue;
      const d = haversineKm(lat, lon, s.lat, s.lon);
      if (d <= maxDistKm && d < bestDist) {
        bestDist = d;
        best = { ...s, distanceKm: Math.round(d * 10) / 10 };
      }
    }
    return best;
  }

  const handler = async (req, res) => {
    const currentEnv = env() || {};
    if (isAuthGateEnabled(currentEnv) && !req[OLIV_CLOUD_AUTH_VERIFIED]) {
      return sendJson(res, 401, {
        error: 'Authentication required',
        code: 'OLIV_AUTH_REQUIRED',
      });
    }

    const method = String(req.method || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      return sendJson(
        res,
        405,
        { error: 'Method not allowed' },
        { Allow: 'GET, HEAD' },
      );
    }

    const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = parsedUrl.pathname.replace(/\/+$/, '') || '/';

    if (pathname === '/bom-radar') {
      const data = await handleBomRadar(parsedUrl, currentEnv);
      return sendJson(res, 200, data);
    }

    if (pathname === '/bom-radar/frame') {
      const id = String(parsedUrl.searchParams.get('id') || '')
        .trim()
        .toUpperCase();
      const ts = String(parsedUrl.searchParams.get('ts') || '').trim();
      if (!radarById.has(id) || !/^\d{12}$/.test(ts)) {
        return sendJson(res, 400, {
          ok: false,
          error:
            'Valid single-site radial radar id and 12-digit timestamp required',
        });
      }
      try {
        const frameUrl = `https://reg.bom.gov.au/radar/${id}.T.${ts}.png`;
        const resp = await fetchImpl(frameUrl, {
          headers: { Accept: 'image/png', 'User-Agent': WEATHER_USER_AGENT },
          signal: AbortSignal.timeout(4_000),
        });
        if (!resp.ok) {
          void resp.body?.cancel?.().catch?.(() => {});
          return sendJson(res, 502, {
            ok: false,
            error: `BoM radar frame unavailable (HTTP ${resp.status})`,
          });
        }
        const bytes = Buffer.from(await resp.arrayBuffer());
        res.statusCode = 200;
        res.setHeader('Content-Type', 'image/png');
        res.setHeader('Cache-Control', 'public, max-age=180');
        res.setHeader('Content-Length', String(bytes.byteLength));
        res.end(method === 'HEAD' ? undefined : bytes);
        return undefined;
      } catch {
        return sendJson(res, 504, {
          ok: false,
          error: 'BoM radar frame proxy timeout',
        });
      }
    }

    if (pathname === '/clouds') {
      const clouds = buildGibsCloudLayerConfigs(now());
      return sendJson(res, 200, {
        ok: true,
        provenance: 'LIVE_REMOTE_200',
        ...clouds,
      });
    }

    if (pathname === '/metar') {
      const data = await handleMetar(currentEnv);
      return sendJson(res, 200, data);
    }

    return sendJson(res, 404, {
      error: 'Weather endpoint not found',
      path: pathname,
    });
  };

  const gated = sameSiteGated(handler);
  gated.getNearestMetarStation = getNearestMetarStation;
  gated.refreshMetar = () => handleMetar(env() || {});
  return gated;
}
