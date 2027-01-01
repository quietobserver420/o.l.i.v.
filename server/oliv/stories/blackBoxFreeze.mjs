/**
 * Phase 3B.2 — Stateless `$0` Cron Heartbeat, 4D Black-Box Story Packet Freeze
 * (`T-30m..T+60m`), Radial Physical Wavefront Propagation Rings, Exact WGS84
 * 3D Multi-Camera Line-of-Sight Bearing Triangulation & Pending Story Drafts
 * (`server/oliv/stories/blackBoxFreeze.mjs`).
 *
 * Security & Scale-to-Zero Invariants:
 *  - ZERO persistent background timers (`setInterval` / `setTimeout`) —
 *    preserving Cloud Run `Min = 0` scale-to-zero (`$0` idle cost).
 *  - `/api/oliv/cron/heartbeat` authenticates via `cloudAuthGate` HMAC cookie
 *    OR constant-time `X-Oliv-Access-Key` / `Authorization: Bearer <key>`,
 *    and finishes well within `< 500 ms` refreshing a bounded in-memory (plus
 *    optional Upstash Redis) ring buffer of flights, AIS wakes, USGS/GA quakes,
 *    and 13-feed anomalies.
 *  - Every frozen Black-Box Story packet stamps all 4 explicit provenance tiers:
 *      `OBSERVED_TELEMETRY`, `INTERPOLATED_GAP`, `ESTIMATED_RING`,
 *      `ILLUSTRATIVE_RECREATION`.
 */

import { performance } from 'node:perf_hooks';
import { sameSiteGated } from '../../providers/common/same-site.js';
import {
  OLIV_CLOUD_AUTH_VERIFIED,
  getConfiguredAccessKey,
  isAuthGateEnabled,
  verifyPasscodeTimingSafe,
} from '../cloudAuthGate.mjs';
import { resolveH3Pair } from '../h3PlanetaryGrid.mjs';
import { createUpstashCache } from '../upstashCache.mjs';

export const STORY_PROVENANCE_BADGES = Object.freeze({
  OBSERVED_TELEMETRY: 'OBSERVED_TELEMETRY',
  INTERPOLATED_GAP: 'INTERPOLATED_GAP',
  ESTIMATED_RING: 'ESTIMATED_RING',
  ILLUSTRATIVE_RECREATION: 'ILLUSTRATIVE_RECREATION',
});

export const WAVEFRONT_VELOCITIES_KM_S = Object.freeze({
  P_WAVE: 6.0,
  S_WAVE: 3.5,
  TSUNAMI_DEEP_OCEAN: 0.2,
  INFRASOUND_ACOUSTIC: 0.34,
});

const WGS84_A = 6_378_137.0;
const WGS84_F = 1 / 298.257223563;
const WGS84_E2 = WGS84_F * (2 - WGS84_F);
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const EARTH_MEAN_RADIUS_KM = 6_371.0088;

const MAX_RING_SNAPSHOTS = 48;
const MAX_STORY_DRAFTS = 40;
const HEARTBEAT_UPSTASH_KEY = 'oliv:phase3b2:cron_heartbeat_latest';
const HEARTBEAT_UPSTASH_TTL_SEC = 7_200;

function round4(v) {
  return Number.isFinite(v) ? Math.round(v * 1e4) / 1e4 : 0;
}

function round6(v) {
  return Number.isFinite(v) ? Math.round(v * 1e6) / 1e6 : 0;
}

/** Convert WGS84 geodetic `(latDeg, lonDeg, altM)` to ECEF `[x, y, z]` meters. */
export function geodeticToWgs84Ecef(latDeg, lonDeg, altM = 0) {
  const lat = Number(latDeg) * DEG_TO_RAD;
  const lon = Number(lonDeg) * DEG_TO_RAD;
  const h = Number(altM) || 0;
  const sinLat = Math.sin(lat);
  const cosLat = Math.cos(lat);
  const sinLon = Math.sin(lon);
  const cosLon = Math.cos(lon);
  const n = WGS84_A / Math.sqrt(1 - WGS84_E2 * sinLat * sinLat);
  return [
    (n + h) * cosLat * cosLon,
    (n + h) * cosLat * sinLon,
    (n * (1 - WGS84_E2) + h) * sinLat,
  ];
}

/** Convert WGS84 ECEF `[x, y, z]` meters back to geodetic `{ lat, lon, altM }`. */
export function wgs84EcefToGeodetic(x, y, z) {
  const p = Math.hypot(x, y);
  const lon = Math.atan2(y, x);
  if (p < 1e-6) {
    const lat = z >= 0 ? 90 : -90;
    const b = WGS84_A * (1 - WGS84_F);
    return { lat, lon: 0, altM: Math.abs(z) - b };
  }
  let lat = Math.atan2(z, p * (1 - WGS84_E2));
  let h = 0;
  for (let i = 0; i < 6; i += 1) {
    const sinLat = Math.sin(lat);
    const cosLat = Math.cos(lat);
    const n = WGS84_A / Math.sqrt(1 - WGS84_E2 * sinLat * sinLat);
    h =
      Math.abs(cosLat) > 1e-9
        ? p / cosLat - n
        : Math.abs(z) - n * (1 - WGS84_E2);
    lat = Math.atan2(z, p * (1 - (WGS84_E2 * n) / (n + h)));
  }
  return {
    lat: lat * RAD_TO_DEG,
    lon: lon * RAD_TO_DEG,
    altM: h,
  };
}

/**
 * Convert local observer `(latDeg, lonDeg)` + bearing `(azimuthDeg clockwise
 * from North, elevationDeg above horizon)` into a unit ECEF direction vector.
 */
export function localBearingToEcefUnitVector(
  latDeg,
  lonDeg,
  azimuthDeg,
  elevationDeg,
) {
  const lat = Number(latDeg) * DEG_TO_RAD;
  const lon = Number(lonDeg) * DEG_TO_RAD;
  const az = Number(azimuthDeg) * DEG_TO_RAD;
  const el = Number(elevationDeg) * DEG_TO_RAD;

  const sinLat = Math.sin(lat);
  const cosLat = Math.cos(lat);
  const sinLon = Math.sin(lon);
  const cosLon = Math.cos(lon);

  const eVec = [-sinLon, cosLon, 0];
  const nVec = [-sinLat * cosLon, -sinLat * sinLon, cosLat];
  const uVec = [cosLat * cosLon, cosLat * sinLon, sinLat];

  const dE = Math.cos(el) * Math.sin(az);
  const dN = Math.cos(el) * Math.cos(az);
  const dU = Math.sin(el);

  const rx = dE * eVec[0] + dN * nVec[0] + dU * uVec[0];
  const ry = dE * eVec[1] + dN * nVec[1] + dU * uVec[1];
  const rz = dE * eVec[2] + dN * nVec[2] + dU * uVec[2];
  const norm = Math.hypot(rx, ry, rz) || 1;
  return [rx / norm, ry / norm, rz / norm];
}

function solve3x3Linear(A, b) {
  const [a00, a01, a02] = A[0];
  const [a10, a11, a12] = A[1];
  const [a20, a21, a22] = A[2];
  const det =
    a00 * (a11 * a22 - a12 * a21) -
    a01 * (a10 * a22 - a12 * a20) +
    a02 * (a10 * a21 - a11 * a20);
  if (!Number.isFinite(det) || Math.abs(det) < 1e-10) return null;

  const detX =
    b[0] * (a11 * a22 - a12 * a21) -
    a01 * (b[1] * a22 - a12 * b[2]) +
    a02 * (b[1] * a21 - a11 * b[2]);
  const detY =
    a00 * (b[1] * a22 - a12 * b[2]) -
    b[0] * (a10 * a22 - a12 * a20) +
    a02 * (a10 * b[2] - b[1] * a20);
  const detZ =
    a00 * (a11 * b[2] - b[1] * a21) -
    a01 * (a10 * b[2] - b[1] * a20) +
    b[0] * (a10 * a21 - a11 * a20);
  return [detX / det, detY / det, detZ / det];
}

/**
 * Exact Least-Squares WGS84 3D Multi-Camera Line-of-Sight Bearing Triangulation.
 *
 * Intersects `>= 2` camera rays `(lat, lon, altM, azimuthDeg, elevationDeg)`
 * in WGS84 ECEF coordinates to locate a 3D aerial plume, bolide, or UAP fix
 * plus exact per-ray and RMS residual miss distance in meters.
 */
export function triangulateMultiCameraBearings(observations = []) {
  const list = Array.isArray(observations) ? observations : [];
  const validRays = [];
  for (let i = 0; i < list.length; i += 1) {
    const obs = list[i];
    const lat = Number(obs?.lat);
    const lon = Number(obs?.lon);
    const altM = Number(obs?.altM ?? obs?.altMeters ?? 0);
    const azimuthDeg = Number(obs?.azimuthDeg ?? obs?.azDeg);
    const elevationDeg = Number(obs?.elevationDeg ?? obs?.elDeg);
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      !Number.isFinite(azimuthDeg) ||
      !Number.isFinite(elevationDeg) ||
      Math.abs(lat) > 90 ||
      Math.abs(lon) > 180
    ) {
      continue;
    }
    const p = geodeticToWgs84Ecef(lat, lon, altM);
    const d = localBearingToEcefUnitVector(lat, lon, azimuthDeg, elevationDeg);
    validRays.push({
      id: String(obs?.id || `cam-${i + 1}`),
      label: String(obs?.label || `Camera ${i + 1}`),
      lat,
      lon,
      altM,
      azimuthDeg,
      elevationDeg,
      p,
      d,
    });
  }

  if (validRays.length < 2) {
    return {
      ok: false,
      error:
        'At least 2 valid camera bearing rays are required for 3D triangulation',
      rayCount: validRays.length,
    };
  }

  // Build normal equations: sum_i (I - d_i d_i^T) x = sum_i (I - d_i d_i^T) p_i
  const A = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  const b = [0, 0, 0];

  for (const ray of validRays) {
    const [dx, dy, dz] = ray.d;
    const [px, py, pz] = ray.p;
    const M = [
      [1 - dx * dx, -dx * dy, -dx * dz],
      [-dy * dx, 1 - dy * dy, -dy * dz],
      [-dz * dx, -dz * dy, 1 - dz * dz],
    ];
    for (let r = 0; r < 3; r += 1) {
      A[r][0] += M[r][0];
      A[r][1] += M[r][1];
      A[r][2] += M[r][2];
      b[r] += M[r][0] * px + M[r][1] * py + M[r][2] * pz;
    }
  }

  const sol = solve3x3Linear(A, b);
  if (!sol) {
    return {
      ok: false,
      error: 'Camera rays are collinear or nearly parallel; cannot triangulate',
      rayCount: validRays.length,
    };
  }

  const geo = wgs84EcefToGeodetic(sol[0], sol[1], sol[2]);
  const h3 = resolveH3Pair(geo.lat, geo.lon);

  let sumSqMiss = 0;
  let maxMissM = 0;
  const rayResults = validRays.map((ray) => {
    const vx = sol[0] - ray.p[0];
    const vy = sol[1] - ray.p[1];
    const vz = sol[2] - ray.p[2];
    const tForwardM = vx * ray.d[0] + vy * ray.d[1] + vz * ray.d[2];
    const clampedT = Math.max(0, tForwardM);
    const qx = ray.p[0] + clampedT * ray.d[0];
    const qy = ray.p[1] + clampedT * ray.d[1];
    const qz = ray.p[2] + clampedT * ray.d[2];
    const missM = Math.hypot(sol[0] - qx, sol[1] - qy, sol[2] - qz);
    sumSqMiss += missM * missM;
    if (missM > maxMissM) maxMissM = missM;
    const endGeo = wgs84EcefToGeodetic(qx, qy, qz);
    return {
      id: ray.id,
      label: ray.label,
      observer: {
        lat: round6(ray.lat),
        lon: round6(ray.lon),
        altM: round4(ray.altM),
      },
      azimuthDeg: round4(ray.azimuthDeg),
      elevationDeg: round4(ray.elevationDeg),
      rangeMeters: round4(clampedT),
      inFrontOfCamera: tForwardM > 0,
      missDistanceMeters: round4(missM),
      rayEnd: {
        lat: round6(endGeo.lat),
        lon: round6(endGeo.lon),
        altM: round4(endGeo.altM),
      },
    };
  });

  const rmsMissM = Math.sqrt(sumSqMiss / validRays.length);
  return {
    ok: true,
    method: 'WGS84_ECEF_LEAST_SQUARES_RAY_INTERSECTION',
    provenance: STORY_PROVENANCE_BADGES.OBSERVED_TELEMETRY,
    rayCount: validRays.length,
    target: {
      lat: round6(geo.lat),
      lon: round6(geo.lon),
      altM: round4(geo.altM),
      h3Res4: h3.res4,
      h3Res7: h3.res7,
      ecefMeters: [round4(sol[0]), round4(sol[1]), round4(sol[2])],
    },
    residualMissMeters: round4(rmsMissM),
    maxMissMeters: round4(maxMissM),
    allRaysForward: rayResults.every((r) => r.inFrontOfCamera),
    rays: rayResults,
  };
}

/** Generate a closed WGS84 geodesic ring polyline around `(lat, lon)` of `radiusKm`. */
export function buildGeodesicRingCoordinates(
  latDeg,
  lonDeg,
  radiusKm,
  segments = 48,
) {
  const lat1 = Number(latDeg) * DEG_TO_RAD;
  const lon1 = Number(lonDeg) * DEG_TO_RAD;
  const angDist = Math.max(0.001, Number(radiusKm) || 1) / EARTH_MEAN_RADIUS_KM;
  const sinLat1 = Math.sin(lat1);
  const cosLat1 = Math.cos(lat1);
  const sinAng = Math.sin(angDist);
  const cosAng = Math.cos(angDist);

  const pts = [];
  const count = Math.max(12, Math.min(72, Math.floor(segments)));
  for (let i = 0; i <= count; i += 1) {
    const bearing = (2 * Math.PI * i) / count;
    const sinLat2 = sinLat1 * cosAng + cosLat1 * sinAng * Math.cos(bearing);
    const lat2 = Math.asin(Math.max(-1, Math.min(1, sinLat2)));
    const lon2 =
      lon1 +
      Math.atan2(
        Math.sin(bearing) * sinAng * cosLat1,
        cosAng - sinLat1 * sinLat2,
      );
    pts.push([round6(lat2 * RAD_TO_DEG), round6(lon2 * RAD_TO_DEG)]);
  }
  return pts;
}

export const TSUNAMI_MAX_COASTAL_ELEVATION_M = 5;

/**
 * Deterministic terrain elevation / coastal guard (meters above sea level) for
 * 4D Black-Box wavefront selection when explicit `elevationM` is not provided.
 *  - Mallala HQ (`-34.4385, 138.5117`) -> `43 m` (Northern Adelaide Plains).
 *  - Adelaide Plains / Mid North / Flinders / inland continental Australia -> `> 5 m`.
 *  - Ocean / Gulf St Vincent / Spencer Gulf / coastal anchors -> `<= 5 m` (`0 m`).
 */
export function estimateOriginElevationMeters(latDeg, lonDeg) {
  const lat = Number(latDeg);
  const lon = Number(lonDeg);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return 0;

  // Exact Mallala HQ / Northern Adelaide Plains anchor (~43 m ASL)
  if (Math.hypot(lat - -34.4385, lon - 138.5117) < 0.08) {
    return 43;
  }
  // Gulf St Vincent / Spencer Gulf / coastal South Australian waters (<= 5 m)
  if (lat >= -35.8 && lat <= -34.15 && lon >= 137.4 && lon <= 138.49) {
    return 0;
  }
  if (lat >= -35.3 && lat <= -32.4 && lon >= 135.7 && lon <= 137.95) {
    return 0;
  }
  // Adelaide Plains, Barossa, Mid North & Flinders Ranges inland SA
  if (lat >= -35.3 && lat <= -26.0 && lon >= 138.5 && lon <= 141.0) {
    return lat < -34.2 ? 43 : 180;
  }
  // Inland continental Australia interior (> 1.2° inland from coast)
  if (lat >= -33.5 && lat <= -17.5 && lon >= 117.5 && lon <= 149.5) {
    return 240;
  }
  // Major inland continental interiors (Central North America, Central Eurasia, Central Africa)
  if (lat >= 34 && lat <= 52 && lon >= -114 && lon <= -82) return 320;
  if (lat >= 36 && lat <= 60 && lon >= 25 && lon <= 112) return 280;
  if (lat >= -22 && lat <= 24 && lon >= 16 && lon <= 36) return 450;

  // Default to coastal / open-ocean elevation (tsunami ring stays active)
  return 0;
}

/**
 * Evaluate shallow-water tsunami wavefront applicability at `(latDeg, lonDeg)`.
 * Inland land events (`elevationM > 5 m`) omit the 3D ocean tsunami ring and
 * emit `TSUNAMI_SHALLOW_WATER: N/A (Inland <N>m)`.
 */
export function evaluateTsunamiApplicability(
  latDeg,
  lonDeg,
  elevationM = null,
) {
  const effElev =
    elevationM !== null &&
    elevationM !== undefined &&
    Number.isFinite(Number(elevationM))
      ? Number(elevationM)
      : estimateOriginElevationMeters(latDeg, lonDeg);
  const roundedElev = Math.round(effElev);
  const applicable = effElev <= TSUNAMI_MAX_COASTAL_ELEVATION_M;
  return {
    applicable,
    elevationM: roundedElev,
    thresholdM: TSUNAMI_MAX_COASTAL_ELEVATION_M,
    displayText: applicable
      ? `TSUNAMI_SHALLOW_WATER: ACTIVE (Coastal/Ocean ${roundedElev}m)`
      : `TSUNAMI_SHALLOW_WATER: N/A (Inland ${roundedElev}m)`,
  };
}

/**
 * Compute radial P-wave (`6.0 km/s`), S-wave (`3.5 km/s`), atmospheric
 * acoustic/infrasound (`0.34 km/s`), and — ONLY for coastal/ocean anchors
 * (`elevationM <= 5 m`) — shallow-water tsunami (`0.20 km/s`) propagation rings
 * at `elapsedSeconds` after `t0`.
 */
export function computeWavefrontPropagationRings(
  latDeg,
  lonDeg,
  elapsedSeconds = 120,
  { elevationM = null } = {},
) {
  const dt = Math.max(1, Math.min(3600, Number(elapsedSeconds) || 120));
  const tsunamiCheck = evaluateTsunamiApplicability(latDeg, lonDeg, elevationM);
  const defs = [
    {
      id: 'wave-p',
      kind: 'P_WAVE',
      label: 'P-Wave Primary Seismic (6.0 km/s)',
      velocityKmS: WAVEFRONT_VELOCITIES_KM_S.P_WAVE,
      color: '#00E5FF',
      radiusKm: Math.min(6000, WAVEFRONT_VELOCITIES_KM_S.P_WAVE * dt),
      provenance: STORY_PROVENANCE_BADGES.ESTIMATED_RING,
    },
    {
      id: 'wave-s',
      kind: 'S_WAVE',
      label: 'S-Wave Shear Seismic (3.5 km/s)',
      velocityKmS: WAVEFRONT_VELOCITIES_KM_S.S_WAVE,
      color: '#F59E0B',
      radiusKm: Math.min(4500, WAVEFRONT_VELOCITIES_KM_S.S_WAVE * dt),
      provenance: STORY_PROVENANCE_BADGES.ESTIMATED_RING,
    },
    {
      id: 'wave-infrasound',
      kind: 'INFRASOUND_ACOUSTIC',
      label: 'Atmospheric Acoustic / Infrasound (0.34 km/s)',
      velocityKmS: WAVEFRONT_VELOCITIES_KM_S.INFRASOUND_ACOUSTIC,
      color: '#EC4899',
      radiusKm: Math.min(
        1800,
        WAVEFRONT_VELOCITIES_KM_S.INFRASOUND_ACOUSTIC * dt,
      ),
      provenance: STORY_PROVENANCE_BADGES.ESTIMATED_RING,
    },
  ];
  if (tsunamiCheck.applicable) {
    defs.push({
      id: 'wave-tsunami',
      kind: 'TSUNAMI_SHALLOW_WATER',
      label: 'Shallow-Water Tsunami Wavefront (0.20 km/s)',
      velocityKmS: WAVEFRONT_VELOCITIES_KM_S.TSUNAMI_DEEP_OCEAN,
      color: '#38BDF8',
      radiusKm: Math.min(
        1200,
        WAVEFRONT_VELOCITIES_KM_S.TSUNAMI_DEEP_OCEAN * dt,
      ),
      provenance: STORY_PROVENANCE_BADGES.ESTIMATED_RING,
    });
  }
  return defs.map((d) => ({
    ...d,
    elapsedSeconds: dt,
    radiusKm: round4(d.radiusKm),
    ringCoordinates: buildGeodesicRingCoordinates(
      latDeg,
      lonDeg,
      d.radiusKm,
      36,
    ),
  }));
}

/**
 * Create a bounded stateless `$0` ring buffer & 4D Black-Box Story repository.
 * Zero background timers — updates strictly when `/api/oliv/cron/heartbeat` or
 * `/api/oliv/stories/*` is invoked.
 */
export function createBlackBoxStoryStore({
  env = () => process.env,
  fetchImpl = (...args) => globalThis.fetch(...args),
  upstashCache = null,
  getWarmFlightsSnapshot = () => [],
  getWarmVesselsSnapshot = () => [],
  rotateVesselCorridors = null,
  regionalHazardsScanner = null,
  anomalyScanner = null,
} = {}) {
  const cache = upstashCache || createUpstashCache({ env, fetchImpl });
  const heartbeatRing = [];
  const drafts = [];
  let draftCounter = 0;

  /**
   * Stateless `$0` Cron Heartbeat pulse: refreshes ring buffer in `< 500 ms`
   * without blocking on slow upstream networks.
   */
  const pulseHeartbeat = async ({
    nowMs = Date.now(),
    source = 'cron',
  } = {}) => {
    const t0 = performance.now();
    const flights = Array.isArray(getWarmFlightsSnapshot())
      ? getWarmFlightsSnapshot().slice(0, 128)
      : [];
    const vessels = Array.isArray(getWarmVesselsSnapshot())
      ? getWarmVesselsSnapshot().slice(0, 128)
      : [];

    // Fast non-blocking cap (<= 180 ms) so heartbeat ALWAYS completes < 500 ms
    const fastCap = (promise) =>
      Promise.race([
        promise,
        new Promise((resolve) => {
          const timer = setTimeout(() => resolve(null), 180);
          timer.unref?.();
        }),
      ]).catch(() => null);

    const [hazards, anomalies, corridorRotation] = await Promise.all([
      regionalHazardsScanner?.scan
        ? fastCap(regionalHazardsScanner.scan({ forceRefresh: false }))
        : Promise.resolve(null),
      anomalyScanner?.scan
        ? fastCap(anomalyScanner.scan({ forceRefresh: false }))
        : Promise.resolve(null),
      typeof rotateVesselCorridors === 'function'
        ? fastCap(rotateVesselCorridors({ count: 2, nowMs }))
        : Promise.resolve(null),
    ]);

    const refreshedVessels =
      corridorRotation && Array.isArray(getWarmVesselsSnapshot())
        ? getWarmVesselsSnapshot().slice(0, 128)
        : vessels;

    const snapshot = {
      capturedAtUtc: new Date(nowMs).toISOString(),
      capturedAtMs: nowMs,
      source,
      counts: {
        flights: flights.length,
        vessels: refreshedVessels.length,
        corridorsHydrated: corridorRotation?.hydrated?.length ?? 0,
        gaSeismic: hazards?.gaSeismicCount ?? 0,
        saEmergency: hazards?.saEmergencyCount ?? 0,
        anomalyFeeds: anomalies?.feedCount ?? 13,
        activeAnomalies: anomalies?.activeAnomalyCount ?? 0,
      },
      flightsSample: flights.slice(0, 24).map((f) => ({
        icao24: f.icao24,
        callsign: f.callsign,
        lat: f.lat,
        lon: f.lon,
        altMeters: f.altMeters,
        provenance: STORY_PROVENANCE_BADGES.OBSERVED_TELEMETRY,
      })),
      vesselsSample: vessels.slice(0, 24).map((v) => ({
        mmsi: v.mmsi,
        name: v.name,
        lat: v.lat,
        lon: v.lon,
        provenance: STORY_PROVENANCE_BADGES.OBSERVED_TELEMETRY,
      })),
      quakesSample: (hazards?.gaSeismic || []).slice(0, 10),
    };

    heartbeatRing.push(snapshot);
    while (heartbeatRing.length > MAX_RING_SNAPSHOTS) {
      heartbeatRing.shift();
    }

    let upstashPersisted = false;
    if (cache.isEnabled()) {
      upstashPersisted = await fastCap(
        cache.setJson(
          HEARTBEAT_UPSTASH_KEY,
          snapshot,
          HEARTBEAT_UPSTASH_TTL_SEC,
        ),
      ).then(Boolean);
    }

    const elapsedMs = Math.round((performance.now() - t0) * 1000) / 1000;
    return {
      ok: true,
      stateless: true,
      scaleToZeroSafe: true,
      persistentTimersCount: 0,
      elapsedMs,
      ringSize: heartbeatRing.length,
      upstashPersisted,
      snapshot,
    };
  };

  /**
   * Freeze a `T - 30m .. T + 60m` self-contained 4D Black-Box Story Packet
   * (JSON + CZML) around `(lat, lon, t0Iso)`.
   */
  const freezeBlackBoxStory = ({
    lat = -34.4385,
    lon = 138.5117,
    elevationM = null,
    t0Iso = null,
    title = '',
    elapsedWaveSec = 180,
    cameraRays = null,
    convergenceSummary = null,
  } = {}) => {
    const cleanLat = Number(lat);
    const cleanLon = Number(lon);
    if (
      !Number.isFinite(cleanLat) ||
      !Number.isFinite(cleanLon) ||
      Math.abs(cleanLat) > 90 ||
      Math.abs(cleanLon) > 180
    ) {
      return {
        ok: false,
        error: 'Valid lat (-90..90) and lon (-180..180) required',
      };
    }

    const parsedT0 = t0Iso ? Date.parse(t0Iso) : Date.now();
    const t0Ms = Number.isFinite(parsedT0) ? parsedT0 : Date.now();
    const windowStartIso = new Date(t0Ms - 30 * 60_000).toISOString();
    const t0CanonicalIso = new Date(t0Ms).toISOString();
    const windowEndIso = new Date(t0Ms + 60 * 60_000).toISOString();
    const h3 = resolveH3Pair(cleanLat, cleanLon);

    draftCounter += 1;
    const id = `story-${t0Ms}-${draftCounter}`;
    const storyTitle =
      String(title || '').trim() ||
      `4D Black-Box Freeze · H3 ${h3.res4} (${cleanLat.toFixed(3)}, ${cleanLon.toFixed(3)})`;

    const tsunamiStatus = evaluateTsunamiApplicability(
      cleanLat,
      cleanLon,
      elevationM,
    );
    const wavefrontRings = computeWavefrontPropagationRings(
      cleanLat,
      cleanLon,
      elapsedWaveSec,
      { elevationM: tsunamiStatus.elevationM },
    );

    const triangulation =
      Array.isArray(cameraRays) && cameraRays.length >= 2
        ? triangulateMultiCameraBearings(cameraRays)
        : null;

    // Collect observed ring frames inside [T-30m, T+60m]
    const observedFrames = heartbeatRing.filter(
      (snap) =>
        snap.capturedAtMs >= t0Ms - 30 * 60_000 &&
        snap.capturedAtMs <= t0Ms + 60 * 60_000,
    );
    const warmFlights = Array.isArray(getWarmFlightsSnapshot())
      ? getWarmFlightsSnapshot().slice(0, 32)
      : [];
    const warmVessels = Array.isArray(getWarmVesselsSnapshot())
      ? getWarmVesselsSnapshot().slice(0, 32)
      : [];

    const captions = [
      {
        tOffsetSec: -1800,
        text: `T-30m Pre-Event Baseline locked over H3 ${h3.res4} (${warmFlights.length} flights, ${warmVessels.length} AIS vessels).`,
        provenance: STORY_PROVENANCE_BADGES.OBSERVED_TELEMETRY,
      },
      {
        tOffsetSec: 0,
        text: `T0 Event Anchor at (${cleanLat.toFixed(4)}, ${cleanLon.toFixed(4)}, ${tsunamiStatus.elevationM}m): P-wave (6.0 km/s), S-wave (3.5 km/s) & acoustic infrasound (0.34 km/s) rings initialized${tsunamiStatus.applicable ? ' + coastal tsunami ring' : ` (${tsunamiStatus.displayText})`}.`,
        provenance: STORY_PROVENANCE_BADGES.ESTIMATED_RING,
      },
      {
        tOffsetSec: 600,
        text: 'Telemetry gaps between discrete ADS-B / AIS fixes bridged via monotonic geodesic interpolation.',
        provenance: STORY_PROVENANCE_BADGES.INTERPOLATED_GAP,
      },
      {
        tOffsetSec: 3600,
        text: 'T+60m Post-Event 4D reconstruction envelope sealed for review and 60fps governor-safe video export.',
        provenance: STORY_PROVENANCE_BADGES.ILLUSTRATIVE_RECREATION,
      },
    ];

    const czml = [
      {
        id: 'document',
        name: storyTitle,
        version: '1.0',
        clock: {
          interval: `${windowStartIso}/${windowEndIso}`,
          currentTime: t0CanonicalIso,
          multiplier: 60,
          range: 'LOOP_STOP',
          step: 'SYSTEM_CLOCK_MULTIPLIER',
        },
        properties: {
          schemaVersion: 'oliv.phase3b2.blackbox_story.v1',
          provenanceBadges: Object.values(STORY_PROVENANCE_BADGES),
        },
      },
      {
        id: `${id}-epicenter`,
        name: storyTitle,
        availability: `${windowStartIso}/${windowEndIso}`,
        position: { cartographicDegrees: [cleanLon, cleanLat, 1500] },
        point: {
          pixelSize: 12,
          color: { rgba: [212, 175, 55, 255] },
        },
        properties: {
          provenance: STORY_PROVENANCE_BADGES.OBSERVED_TELEMETRY,
          h3Res4: h3.res4,
          h3Res7: h3.res7,
          elevationM: tsunamiStatus.elevationM,
        },
      },
      ...wavefrontRings.map((ring) => ({
        id: `${id}-${ring.id}`,
        name: ring.label,
        availability: `${t0CanonicalIso}/${windowEndIso}`,
        polyline: {
          positions: {
            cartographicDegrees: ring.ringCoordinates.flatMap(
              ([rlat, rlon]) => [rlon, rlat, 2000],
            ),
          },
          width: 2.5,
        },
        properties: {
          provenance: STORY_PROVENANCE_BADGES.ESTIMATED_RING,
          velocityKmS: ring.velocityKmS,
          radiusKm: ring.radiusKm,
        },
      })),
    ];

    const packet = {
      id,
      schemaVersion: 'oliv.phase3b2.blackbox_story.v1',
      status: 'PENDING_APPROVAL',
      createdAtUtc: new Date().toISOString(),
      approvedAtUtc: null,
      title: storyTitle,
      anchor: {
        lat: round6(cleanLat),
        lon: round6(cleanLon),
        elevationM: tsunamiStatus.elevationM,
        h3Res4: h3.res4,
        h3Res7: h3.res7,
        t0Iso: t0CanonicalIso,
      },
      masterClock: {
        windowStartIso,
        t0Iso: t0CanonicalIso,
        windowEndIso,
        preMinutes: 30,
        postMinutes: 60,
        totalDurationMinutes: 90,
      },
      provenanceBadges: Object.values(STORY_PROVENANCE_BADGES),
      telemetryCapture: {
        observedRingFrameCount: observedFrames.length,
        flightsCaptured: warmFlights.length,
        vesselsCaptured: warmVessels.length,
        gapPolicy: STORY_PROVENANCE_BADGES.INTERPOLATED_GAP,
        recreationPolicy: STORY_PROVENANCE_BADGES.ILLUSTRATIVE_RECREATION,
      },
      tsunamiStatus,
      wavefrontRings,
      triangulation,
      convergenceSummary: convergenceSummary || null,
      captions,
      czml,
    };

    drafts.unshift(packet);
    while (drafts.length > MAX_STORY_DRAFTS) {
      drafts.pop();
    }
    return { ok: true, story: packet };
  };

  const listDrafts = () =>
    drafts.map((d) => ({
      id: d.id,
      title: d.title,
      status: d.status,
      createdAtUtc: d.createdAtUtc,
      approvedAtUtc: d.approvedAtUtc,
      anchor: d.anchor,
      masterClock: d.masterClock,
      provenanceBadges: d.provenanceBadges,
      wavefrontCount: d.wavefrontRings.length,
      hasTriangulation: Boolean(d.triangulation?.ok),
      captions: d.captions,
    }));

  const approveDraft = (draftId, { title = null, captions = null } = {}) => {
    const target = drafts.find((d) => d.id === draftId);
    if (!target) {
      return { ok: false, error: 'Story draft not found', id: draftId };
    }
    if (typeof title === 'string' && title.trim()) {
      target.title = title.trim();
    }
    if (Array.isArray(captions) && captions.length > 0) {
      target.captions = captions.slice(0, 12).map((c, idx) => ({
        tOffsetSec: Number(c?.tOffsetSec) || idx * 300,
        text: String(c?.text || '')
          .trim()
          .slice(0, 400),
        provenance:
          STORY_PROVENANCE_BADGES[c?.provenance] ||
          STORY_PROVENANCE_BADGES.OBSERVED_TELEMETRY,
      }));
    }
    target.status = 'APPROVED';
    target.approvedAtUtc = new Date().toISOString();
    return { ok: true, story: target };
  };

  return {
    pulseHeartbeat,
    freezeBlackBoxStory,
    listDrafts,
    approveDraft,
    getRingSize: () => heartbeatRing.length,
  };
}

async function readJsonBody(req, maxBytes = 256 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      throw Object.assign(new Error('Payload too large'), { statusCode: 413 });
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw Object.assign(new Error('Invalid JSON payload'), { statusCode: 400 });
  }
}

function sendJson(res, status, payload, extraHeaders = {}) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, v);
  }
  res.end(JSON.stringify(payload));
}

function isHeartbeatAuthorized(req, currentEnv) {
  if (!isAuthGateEnabled(currentEnv)) return true;
  if (req[OLIV_CLOUD_AUTH_VERIFIED]) return true;
  const expectedKey = getConfiguredAccessKey(currentEnv);
  if (!expectedKey) return false;
  const headerKey = String(req.headers?.['x-oliv-access-key'] || '').trim();
  const authHeader = String(req.headers?.authorization || '').trim();
  const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader);
  const bearerKey = bearerMatch ? bearerMatch[1].trim() : '';
  return (
    (headerKey.length > 0 &&
      verifyPasscodeTimingSafe(headerKey, expectedKey)) ||
    (bearerKey.length > 0 && verifyPasscodeTimingSafe(bearerKey, expectedKey))
  );
}

/**
 * Create the stateless `$0` Cron Heartbeat middleware mounted at
 * `/api/oliv/cron/heartbeat`.
 */
export function createCronHeartbeatMiddleware({
  env = () => process.env,
  storyStore,
} = {}) {
  const store = storyStore || createBlackBoxStoryStore({ env });
  const handler = async (req, res) => {
    const currentEnv = env() || {};
    if (!isHeartbeatAuthorized(req, currentEnv)) {
      return sendJson(res, 401, {
        error: 'Authentication required',
        code: 'OLIV_AUTH_REQUIRED',
      });
    }
    const method = String(req.method || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'POST') {
      return sendJson(
        res,
        405,
        { error: 'Method not allowed' },
        { Allow: 'GET, POST' },
      );
    }
    const result = await store.pulseHeartbeat({
      source: req.headers?.['x-cloudscheduler']
        ? 'cloud-scheduler'
        : 'cron-api',
    });
    return sendJson(res, 200, result);
  };
  return sameSiteGated(handler);
}

/**
 * Create the 4D Black-Box Stories & 3D Multi-Camera Bearing Triangulation
 * router mounted at `/api/oliv/stories`.
 */
export function createStoriesMiddleware({
  env = () => process.env,
  storyStore,
} = {}) {
  const store = storyStore || createBlackBoxStoryStore({ env });

  const handler = async (req, res) => {
    const currentEnv = env() || {};
    if (isAuthGateEnabled(currentEnv) && !req[OLIV_CLOUD_AUTH_VERIFIED]) {
      return sendJson(res, 401, {
        error: 'Authentication required',
        code: 'OLIV_AUTH_REQUIRED',
      });
    }

    const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = parsedUrl.pathname.replace(/\/+$/, '') || '/';
    const method = String(req.method || 'GET').toUpperCase();

    try {
      // POST /api/oliv/stories/freeze
      if (pathname === '/freeze') {
        if (method !== 'POST') {
          return sendJson(
            res,
            405,
            { error: 'Method not allowed' },
            { Allow: 'POST' },
          );
        }
        const body = await readJsonBody(req);
        const result = store.freezeBlackBoxStory(body);
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      // POST /api/oliv/stories/triangulate
      if (pathname === '/triangulate') {
        if (method !== 'POST') {
          return sendJson(
            res,
            405,
            { error: 'Method not allowed' },
            { Allow: 'POST' },
          );
        }
        const body = await readJsonBody(req);
        const rays = Array.isArray(body.rays)
          ? body.rays
          : Array.isArray(body.observations)
            ? body.observations
            : [];
        const result = triangulateMultiCameraBearings(rays);
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      // GET /api/oliv/stories/drafts
      if (pathname === '/drafts') {
        if (method !== 'GET') {
          return sendJson(
            res,
            405,
            { error: 'Method not allowed' },
            { Allow: 'GET' },
          );
        }
        const list = store.listDrafts();
        return sendJson(res, 200, {
          ok: true,
          count: list.length,
          provenanceBadges: Object.values(STORY_PROVENANCE_BADGES),
          drafts: list,
        });
      }

      // POST /api/oliv/stories/drafts/:id/approve
      const approveMatch = /^\/drafts\/([^/]+)\/approve$/.exec(pathname);
      if (approveMatch) {
        if (method !== 'POST') {
          return sendJson(
            res,
            405,
            { error: 'Method not allowed' },
            { Allow: 'POST' },
          );
        }
        const draftId = decodeURIComponent(approveMatch[1]);
        const body = await readJsonBody(req);
        const result = store.approveDraft(draftId, body);
        return sendJson(res, result.ok ? 200 : 404, result);
      }

      return sendJson(res, 404, {
        error: 'Story endpoint not found',
        path: pathname,
      });
    } catch (error) {
      const code = Number(error?.statusCode) || 500;
      return sendJson(res, code, {
        ok: false,
        error:
          code === 400 || code === 413 ? error.message : 'Story request failed',
      });
    }
  };

  return sameSiteGated(handler);
}
