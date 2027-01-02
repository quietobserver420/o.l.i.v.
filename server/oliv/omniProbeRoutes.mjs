/**
 * Stage 3.1 Gate 2D — Boundary-Safe Universal Omni-Probe Vertical Column Slice
 * (`server/oliv/omniProbeRoutes.mjs`).
 *
 * Mounted at `GET /api/oliv/omni-probe?lat=&lon=[&elevM=]` strictly behind
 * `cloudAuthGate.mjs` (plus defense-in-depth `OLIV_CLOUD_AUTH_VERIFIED` and
 * `sameSiteGated` checks), returning a deterministic 5-layer vertical column
 * slice for any global WGS84 point:
 *   1. Terrain / ocean elevation approximation (or client-sampled height).
 *   2. Equal-Area H3 Res-4 & Res-7 hex indices (`h3-js` with pure-JS fallback)
 *      + `ENG_07` CSEP-532 tectonic cell state (`b(t)`, `RI` multiplier,
 *      `tier`, nearest active cell).
 *   3. Active airspace & maritime contact count within `50 km` from warm
 *      in-memory rolling flight/vessel stores (zero cold external queries).
 *   4. Nearest critical infrastructure / subsea cable asset from
 *      `csep532_infra_index.json` (`42,236` nodes: name, kind, distanceKm,
 *      bearingDeg).
 *   5. Local Open-Meteo wind & QNH sea-level pressure (`10 min` LRU cache,
 *      fast deterministic fallback if offline) + `ENG_08` G2+ Bartels
 *      space-weather status.
 */

import { sameSiteGated } from '../providers/common/same-site.js';
import {
  isAuthGateEnabled,
  OLIV_CLOUD_AUTH_VERIFIED,
} from './cloudAuthGate.mjs';
import {
  compassCardinal,
  findNearestIntraplateInfra,
  haversineKm,
  initialBearingDeg,
  latLonToH3,
  loadIntraplateInfraIndex,
  resolveH3Pair,
} from './h3PlanetaryGrid.mjs';
import { computeLiveProductionSnapshot } from './ophis/liveProductionFeed.mjs';
import { loadCsepInfraIndex } from './ophis/situationMathRouter.mjs';

export const OMNI_PROBE_CONTACT_RADIUS_KM = 50;
export const OPEN_METEO_CACHE_TTL_MS = 10 * 60_000; // 10 minutes
export const OPEN_METEO_TIMEOUT_MS = 1800;

const OPEN_METEO_MAX_CACHE = 256;

export { haversineKm, initialBearingDeg };

/**
 * Pure-JS deterministic Equal-Area Icosahedral Hexagonal H3 index
 * shared verbatim with `h3PlanetaryGrid.mjs` and `h3ClientGrid.mjs`.
 */
export function computePureJsH3Fallback(lat, lon, res) {
  return latLonToH3(lat, lon, res);
}

/**
 * Compute unified Equal-Area H3 Res-4 and Res-7 cell identifiers using
 * the shared O.L.I.V. icosahedral hexagonal grid (`h3PlanetaryGrid.mjs`).
 */
export async function resolveH3Indices(lat, lon) {
  return resolveH3Pair(lat, lon);
}

function parseInfraSampleLabel(rawSample) {
  const s = String(rawSample || '').trim();
  if (!s)
    return { kind: 'infrastructure', name: 'Critical Infrastructure Node' };
  const idx = s.indexOf(':');
  if (idx > 0) {
    const prefix = s.slice(0, idx).trim().toLowerCase();
    const name = s.slice(idx + 1).trim() || s;
    const kind =
      prefix === 'cable'
        ? 'submarine_cable'
        : prefix === 'dam'
          ? 'dam'
          : prefix === 'dc' || prefix === 'datacenter'
            ? 'data_center'
            : prefix === 'mil'
              ? 'military_site'
              : prefix;
    return { kind, name };
  }
  return { kind: 'infrastructure', name: s };
}

function unpackInfraTuple(raw) {
  if (!Array.isArray(raw)) {
    return {
      submarineCables: 0,
      dams: 0,
      dataCenters: 0,
      militarySites: 0,
      total: 0,
      samples: [],
    };
  }
  const submarineCables = Number(raw[0]) || 0;
  const dams = Number(raw[1]) || 0;
  const dataCenters = Number(raw[2]) || 0;
  const militarySites = Number(raw[3]) || 0;
  const samples = Array.isArray(raw[4]) ? raw[4] : [];
  return {
    submarineCables,
    dams,
    dataCenters,
    militarySites,
    total: submarineCables + dams + dataCenters + militarySites,
    samples,
  };
}

/**
 * Resolve nearest CSEP-532 tectonic cell and nearest critical infrastructure
 * / subsea cable asset from `csep532_infra_index.json` (`42,236` nodes).
 */
export function resolveCsepAndInfrastructure(lat, lon, snapshot, infraIndex) {
  const allCells = Array.isArray(snapshot?.seismic?.allCells)
    ? snapshot.seismic.allCells
    : Array.isArray(snapshot?.seismic?.topAlerts)
      ? snapshot.seismic.topAlerts
      : [];
  const byCell = infraIndex?.byCell || {};
  const totals = infraIndex?.sourceTotals || {
    submarineCables: 712,
    dams: 706,
    dataCenters: 4352,
    militarySites: 36466,
  };
  const totalIndexedNodes =
    (Number(totals.submarineCables) || 0) +
    (Number(totals.dams) || 0) +
    (Number(totals.dataCenters) || 0) +
    (Number(totals.militarySites) || 0);

  let nearestCell = null;
  let nearestCellDistKm = Infinity;
  let nearestInfraCell = null;
  let nearestInfraDistKm = Infinity;
  let nearestInfraUnpacked = null;

  for (let i = 0; i < allCells.length; i += 1) {
    const cell = allCells[i];
    if (!cell || !Number.isFinite(cell.lat) || !Number.isFinite(cell.lon))
      continue;
    const dKm = haversineKm(lat, lon, cell.lat, cell.lon);
    if (dKm < nearestCellDistKm) {
      nearestCellDistKm = dKm;
      nearestCell = cell;
    }
    const rawInfra = byCell[String(cell.cellKey)];
    if (rawInfra) {
      const unpacked = unpackInfraTuple(rawInfra);
      if (unpacked.total > 0 && dKm < nearestInfraDistKm) {
        nearestInfraDistKm = dKm;
        nearestInfraCell = cell;
        nearestInfraUnpacked = unpacked;
      }
    }
  }

  const csepState = nearestCell
    ? {
        cellKey: nearestCell.cellKey,
        regionName:
          nearestCell.regionName || `CSEP Cell #${nearestCell.cellKey}`,
        lat: nearestCell.lat,
        lon: nearestCell.lon,
        tier: nearestCell.tier || 'NOMINAL',
        bValue: Number.isFinite(nearestCell.bValue) ? nearestCell.bValue : null,
        deltaB: Number.isFinite(nearestCell.deltaB) ? nearestCell.deltaB : null,
        riMultiplier: Number.isFinite(nearestCell.riGain)
          ? nearestCell.riGain
          : 1.0,
        hazardScore: Number.isFinite(nearestCell.hazardScore)
          ? nearestCell.hazardScore
          : 0,
        isBValueDrop: Boolean(nearestCell.isBValueDrop),
        distanceKm: Math.round(nearestCellDistKm * 10) / 10,
        bearingDeg: initialBearingDeg(
          lat,
          lon,
          nearestCell.lat,
          nearestCell.lon,
        ),
      }
    : null;

  let nearestPlateAsset = null;
  if (nearestInfraCell && nearestInfraUnpacked) {
    // Prefer submarine cable sample if present in cell, else first sample
    const preferredSample =
      nearestInfraUnpacked.samples.find((s) =>
        String(s).toLowerCase().startsWith('cable:'),
      ) ||
      nearestInfraUnpacked.samples[0] ||
      (nearestInfraUnpacked.submarineCables > 0
        ? 'Cable:Subsea Fibre Corridor'
        : nearestInfraUnpacked.dataCenters > 0
          ? 'DC:Regional Data Centre'
          : nearestInfraUnpacked.dams > 0
            ? 'Dam:Hydro Infrastructure'
            : 'Mil:Strategic Facility');
    const parsed = parseInfraSampleLabel(preferredSample);
    const brg = initialBearingDeg(
      lat,
      lon,
      nearestInfraCell.lat,
      nearestInfraCell.lon,
    );
    nearestPlateAsset = {
      name: parsed.name,
      kind: parsed.kind,
      cellKey: nearestInfraCell.cellKey,
      regionName:
        nearestInfraCell.regionName || `CSEP Cell #${nearestInfraCell.cellKey}`,
      distanceKm: Math.round(nearestInfraDistKm * 10) / 10,
      bearingDeg: brg,
      cardinal: compassCardinal(brg),
      h3Res4: latLonToH3(nearestInfraCell.lat, nearestInfraCell.lon, 4),
      h3Res7: latLonToH3(nearestInfraCell.lat, nearestInfraCell.lon, 7),
      source: 'csep532_infra_index',
      cellCounts: {
        submarineCables: nearestInfraUnpacked.submarineCables,
        dams: nearestInfraUnpacked.dams,
        dataCenters: nearestInfraUnpacked.dataCenters,
        militarySites: nearestInfraUnpacked.militarySites,
        total: nearestInfraUnpacked.total,
      },
      samples: nearestInfraUnpacked.samples.slice(0, 5),
    };
  }

  const intraplateIndex = loadIntraplateInfraIndex();
  const intraplateNodesIndexed = intraplateIndex?.nodes?.length || 0;
  const nearestIntraplate = findNearestIntraplateInfra(lat, lon, {
    index: intraplateIndex,
  });

  // Choose the genuinely closest asset between plate-boundary CSEP-532 index
  // and H3-indexed intraplate supplement (prevents 3,200 km Banda Sea fallback
  // for South Australian & continental intraplate coordinates).
  const nearestAsset =
    nearestIntraplate &&
    (!nearestPlateAsset ||
      nearestIntraplate.distanceKm <= nearestPlateAsset.distanceKm)
      ? {
          id: nearestIntraplate.id,
          name: nearestIntraplate.name,
          kind: nearestIntraplate.kind,
          regionName: nearestIntraplate.region,
          country: nearestIntraplate.country,
          lat: nearestIntraplate.lat,
          lon: nearestIntraplate.lon,
          h3Res4: nearestIntraplate.h3Res4,
          h3Res7: nearestIntraplate.h3Res7,
          distanceKm: nearestIntraplate.distanceKm,
          bearingDeg: nearestIntraplate.bearingDeg,
          cardinal: nearestIntraplate.cardinal,
          source: 'h3_intraplate_infra_compact',
          notes: nearestIntraplate.notes,
          nearbyNodes: nearestIntraplate.nearbyNodes,
        }
      : nearestPlateAsset;

  return {
    csepState,
    infrastructure: {
      totalIndexedNodes,
      intraplateNodesIndexed,
      combinedIndexedNodes: totalIndexedNodes + intraplateNodesIndexed,
      sourceTotals: totals,
      nearestAsset,
      nearestIntraplateAsset: nearestIntraplate,
      nearestPlateBoundaryAsset: nearestPlateAsset,
    },
  };
}

function summarizeContactsWithinRadius(
  lat,
  lon,
  radiusKm,
  { getWarmFlightsSnapshot, getWarmVesselsSnapshot },
) {
  let aircraftCount = 0;
  let militaryCount = 0;
  let nearestAircraft = null;
  let nearestAirDistKm = Infinity;

  const flightList =
    typeof getWarmFlightsSnapshot === 'function'
      ? getWarmFlightsSnapshot()
      : [];
  if (Array.isArray(flightList)) {
    for (let i = 0; i < flightList.length; i += 1) {
      const f = flightList[i];
      if (!f || !Number.isFinite(f.lat) || !Number.isFinite(f.lon)) continue;
      const d = haversineKm(lat, lon, f.lat, f.lon);
      if (d <= radiusKm) {
        if (f.military) militaryCount += 1;
        else aircraftCount += 1;
        if (d < nearestAirDistKm) {
          nearestAirDistKm = d;
          nearestAircraft = {
            id: String(f.icao24 || f.id || ''),
            label: String(f.callsign || f.icao24 || f.id || '').trim(),
            distanceKm: Math.round(d * 10) / 10,
            altMeters: Number.isFinite(f.altMeters)
              ? Math.round(f.altMeters)
              : null,
            military: Boolean(f.military),
          };
        }
      }
    }
  }

  let vesselCount = 0;
  let nearestVessel = null;
  let nearestVesDistKm = Infinity;

  const vesselList =
    typeof getWarmVesselsSnapshot === 'function'
      ? getWarmVesselsSnapshot()
      : [];
  if (Array.isArray(vesselList)) {
    for (let i = 0; i < vesselList.length; i += 1) {
      const v = vesselList[i];
      if (!v || !Number.isFinite(v.lat) || !Number.isFinite(v.lon)) continue;
      const d = haversineKm(lat, lon, v.lat, v.lon);
      if (d <= radiusKm) {
        vesselCount += 1;
        if (d < nearestVesDistKm) {
          nearestVesDistKm = d;
          nearestVessel = {
            mmsi: String(v.mmsi || v.id || ''),
            name: String(v.name || v.mmsi || '').trim(),
            distanceKm: Math.round(d * 10) / 10,
            speedKt: Number.isFinite(v.speed) ? v.speed : null,
          };
        }
      }
    }
  }

  return {
    radiusKm,
    aircraftCount,
    militaryCount,
    vesselCount,
    totalContacts: aircraftCount + militaryCount + vesselCount,
    nearestAircraft,
    nearestVessel,
  };
}

function sendJson(res, statusCode, payload) {
  if (res.destroyed || res.writableEnded) return;
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

/**
 * Create the authenticated `GET /api/oliv/omni-probe?lat=&lon=` middleware.
 */
export function createOmniProbeMiddleware({
  env = () => process.env,
  fetchImpl = (...args) => globalThis.fetch(...args),
  getWarmFlightsSnapshot = () => [],
  getWarmVesselsSnapshot = () => [],
  getNearestMetarStation = null,
  findNearestGlobalMetar = null,
  getNearbyWeatherHazards = null,
} = {}) {
  const weatherCache = new Map();
  let cachedSnapshot = null;
  let cachedSnapshotAtMs = 0;

  const getCsepSnapshot = async () => {
    const now = Date.now();
    if (cachedSnapshot && now - cachedSnapshotAtMs < 60_000) {
      return cachedSnapshot;
    }
    cachedSnapshot = await computeLiveProductionSnapshot({
      nowUtcMs: now,
      fetchLive: false,
    });
    cachedSnapshotAtMs = now;
    return cachedSnapshot;
  };

  const fetchLocalOpenMeteo = async (lat, lon) => {
    const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
    const now = Date.now();
    const hit = weatherCache.get(key);
    if (hit && now - hit.atMs < OPEN_METEO_CACHE_TTL_MS) {
      return { ...hit.data, cached: true };
    }

    const fallback = {
      source: 'offline_isa_fallback',
      windSpeedKt: null,
      windSpeedKmh: null,
      windDirectionDeg: null,
      pressureMslHpa: 1013.25,
      temperatureC: null,
      cloudCoverPct: null,
      precipitationMm: null,
      weatherCode: null,
      elevationM: null,
      cached: false,
    };

    const currentEnv = env() || {};
    if (currentEnv.OLIV_DISABLE_EXTERNAL_WEATHER === '1') {
      return fallback;
    }

    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
      '&current=temperature_2m,pressure_msl,wind_speed_10m,wind_direction_10m,precipitation,cloud_cover,weather_code&wind_speed_unit=kn';
    try {
      const resp = await fetchImpl(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(OPEN_METEO_TIMEOUT_MS),
      });
      if (!resp || !resp.ok) return fallback;
      const rawJson = await resp.json();
      const json = Array.isArray(rawJson) ? rawJson[0] || {} : rawJson || {};
      const cur = json?.current || {};
      const windKt = Number.isFinite(Number(cur.wind_speed_10m))
        ? Math.round(Number(cur.wind_speed_10m) * 10) / 10
        : null;
      const windKmh =
        windKt !== null ? Math.round(windKt * 1.852 * 10) / 10 : null;
      const data = {
        source: 'open-meteo',
        windSpeedKt: windKt,
        windSpeedKmh: windKmh,
        windDirectionDeg: Number.isFinite(Number(cur.wind_direction_10m))
          ? Math.round(Number(cur.wind_direction_10m))
          : null,
        pressureMslHpa: Number.isFinite(Number(cur.pressure_msl))
          ? Math.round(Number(cur.pressure_msl) * 10) / 10
          : 1013.25,
        temperatureC: Number.isFinite(Number(cur.temperature_2m))
          ? Math.round(Number(cur.temperature_2m) * 10) / 10
          : null,
        cloudCoverPct: Number.isFinite(Number(cur.cloud_cover))
          ? Math.round(Number(cur.cloud_cover))
          : null,
        precipitationMm: Number.isFinite(Number(cur.precipitation))
          ? Math.round(Number(cur.precipitation) * 100) / 100
          : null,
        weatherCode: Number.isFinite(Number(cur.weather_code))
          ? Math.round(Number(cur.weather_code))
          : null,
        elevationM: Number.isFinite(Number(json?.elevation))
          ? Math.round(Number(json.elevation) * 10) / 10
          : null,
        cached: false,
      };
      if (weatherCache.size >= OPEN_METEO_MAX_CACHE) {
        const oldestKey = weatherCache.keys().next().value;
        if (oldestKey !== undefined) weatherCache.delete(oldestKey);
      }
      weatherCache.set(key, { atMs: now, data });
      return data;
    } catch {
      return fallback;
    }
  };

  const evaluateOmniProbe = async ({ lat, lon, elevM = null }) => {
    const [h3, snapshot, weather, metarStation, nearbyHazards] =
      await Promise.all([
        resolveH3Indices(lat, lon),
        getCsepSnapshot(),
        fetchLocalOpenMeteo(lat, lon),
        (async () => {
          if (typeof findNearestGlobalMetar === 'function') {
            try {
              return await findNearestGlobalMetar(lat, lon);
            } catch {
              /* fall back to sync cache */
            }
          }
          return typeof getNearestMetarStation === 'function'
            ? getNearestMetarStation(lat, lon)
            : null;
        })(),
        (async () => {
          if (typeof getNearbyWeatherHazards === 'function') {
            try {
              return await getNearbyWeatherHazards(lat, lon);
            } catch {
              return [];
            }
          }
          return [];
        })(),
      ]);
    const infraIndex = loadCsepInfraIndex();
    const { csepState, infrastructure } = resolveCsepAndInfrastructure(
      lat,
      lon,
      snapshot,
      infraIndex,
    );
    const contacts = summarizeContactsWithinRadius(
      lat,
      lon,
      OMNI_PROBE_CONTACT_RADIUS_KM,
      { getWarmFlightsSnapshot, getWarmVesselsSnapshot },
    );

    const resolvedElevM = Number.isFinite(elevM)
      ? Math.round(elevM * 10) / 10
      : Number.isFinite(weather.elevationM)
        ? weather.elevationM
        : 0;
    const elevSource = Number.isFinite(elevM)
      ? 'client_sampled'
      : Number.isFinite(weather.elevationM)
        ? 'open_meteo_dem'
        : 'wgs84_geoid_estimate';
    const sw = snapshot?.spaceWeatherG2 || {};
    const swToday = sw.today || {};
    const effectiveQnh = Number.isFinite(metarStation?.qnhHpa)
      ? metarStation.qnhHpa
      : weather.pressureMslHpa;
    const effectiveTempC = Number.isFinite(metarStation?.tempC)
      ? metarStation.tempC
      : weather.temperatureC;
    const effectiveWindKt = Number.isFinite(metarStation?.wspdKt)
      ? Math.round(metarStation.wspdKt * 10) / 10
      : weather.windSpeedKt;
    const effectiveWindKmh = Number.isFinite(metarStation?.wspdKt)
      ? Math.round(metarStation.wspdKt * 1.852 * 10) / 10
      : weather.windSpeedKmh;
    const effectiveWindDir = Number.isFinite(metarStation?.wdirDeg)
      ? metarStation.wdirDeg
      : weather.windDirectionDeg;
    const effectiveWindDirRaw = metarStation?.isVariableWind
      ? 'VRB'
      : effectiveWindDir;
    const hazardsList = Array.isArray(nearbyHazards) ? nearbyHazards : [];

    return {
      schemaVersion: 'oliv.stage31.omni_probe.v1',
      evaluatedAtIso: new Date().toISOString(),
      coordinates: {
        lat: Math.round(lat * 1e6) / 1e6,
        lon: Math.round(lon * 1e6) / 1e6,
      },
      elevation: {
        meters: resolvedElevM,
        surfaceKind: resolvedElevM <= 0 ? 'ocean_or_coastal' : 'land',
        source: elevSource,
      },
      h3: {
        res4: h3.res4,
        res7: h3.res7,
        engine: h3.engine,
      },
      tectonic: {
        engineId: 'ENG_07_CSEP532_BDROP_ETAS_SYZYGY',
        nearestCell: csepState,
      },
      trafficWithin50km: contacts,
      infrastructure,
      atmosphere: {
        source: metarStation ? `metar:${metarStation.icaoId}` : weather.source,
        cached: Boolean(weather.cached),
        windSpeedKt: effectiveWindKt,
        windSpeedKmh: effectiveWindKmh,
        windDirectionDeg: effectiveWindDir,
        windDirectionRaw: effectiveWindDirRaw,
        qnhPressureHpa: effectiveQnh,
        temperatureC: effectiveTempC,
        cloudCoverPct: weather.cloudCoverPct,
        precipitationMm: weather.precipitationMm,
        weatherCode: weather.weatherCode,
        hazards: hazardsList,
        ...(metarStation
          ? {
              metarStation: {
                icaoId: metarStation.icaoId,
                name: metarStation.name,
                distanceKm: metarStation.distanceKm,
                fltCat: metarStation.fltCat,
                qnhHpa: metarStation.qnhHpa,
                windLabel: metarStation.windLabel || null,
              },
            }
          : {}),
      },
      spaceWeather: {
        engineId:
          sw.canonicalEngineId || 'ENG_08_GFZ_G2_BARTELS_27D_SPACE_WEATHER',
        date: swToday.date || null,
        bartelsScore: Number.isFinite(swToday.bartelsScore)
          ? swToday.bartelsScore
          : 0,
        thresholdQ80: Number.isFinite(swToday.thresholdQ80)
          ? swToday.thresholdQ80
          : Number(sw.bartelsQ80) || 1.129922,
        status: swToday.status || 'QUIET',
        alertActive: Boolean(swToday.alertActive),
      },
    };
  };

  const middleware = sameSiteGated(async (req, res, next) => {
    const activeEnv = env() || {};
    if (isAuthGateEnabled(activeEnv) && !req[OLIV_CLOUD_AUTH_VERIFIED]) {
      sendJson(res, 401, {
        error: 'Authentication required for Omni-Probe vertical slice',
      });
      return;
    }
    const method = String(req.method || 'GET').toUpperCase();
    if (method !== 'GET') {
      sendJson(res, 405, { error: 'Method not allowed' });
      return;
    }
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (url.pathname !== '/' && url.pathname !== '') {
      next?.();
      return;
    }
    const lat = Number(url.searchParams.get('lat'));
    const lon = Number(url.searchParams.get('lon'));
    const elevRaw = url.searchParams.get('elevM');
    const elevM =
      elevRaw !== null && elevRaw !== '' && Number.isFinite(Number(elevRaw))
        ? Number(elevRaw)
        : null;
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      lat < -90 ||
      lat > 90 ||
      lon < -180 ||
      lon > 180
    ) {
      sendJson(res, 400, {
        error:
          'Valid lat (-90..90) and lon (-180..180) query parameters required',
      });
      return;
    }
    try {
      const result = await evaluateOmniProbe({ lat, lon, elevM });
      sendJson(res, 200, result);
    } catch (error) {
      sendJson(res, 500, {
        error: 'Omni-Probe evaluation failed',
        detail: String(error?.message || error),
      });
    }
  });

  middleware.evaluateOmniProbe = evaluateOmniProbe;
  middleware.clearWeatherCache = () => weatherCache.clear();
  return middleware;
}
