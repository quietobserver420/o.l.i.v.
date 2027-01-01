/**
 * Stage 3.0.2 — Multi-Source Full Takeoff Flight Trails, Departure-Airport
 * Origin Arcs, Anchored Vessel Jitter Suppression & Zero-Allocation Port-Berth
 * Label De-Cluttering (`src/oliv/craftTrails.mjs`).
 *
 * Strictly isolated pure browser ES module (zero Node builtins, zero server
 * imports, zero renderer-library namespace bindings — all rendering flows
 * through `window.__olivRenderBridge.setCraftBackfillTrail` using pre-allocated
 * buffers):
 *  - Listens to upstream selection events (`gev:awareness-subject-selected`,
 *    `gev:awareness-subject-cleared`, `gev:entity-selected`,
 *    `gev:entity-selection-cleared`).
 *  - Fetches `/api/oliv/tracks/aircraft?icao24=<hex>&callsign=&origin=&dest=`
 *    or `/api/oliv/tracks/vessel?mmsi=<mmsi>&speed=<kt>` strictly on demand.
 *  - Enforces honest `TAKEOFF` (`onGround || alt <= 1500 ft`) vs
 *    `TRACK START · FLxxx / xxxx ft` labeling and renders dashed geodesic
 *    departure-airport origin arcs (`<ORIGIN> DEP` -> `TRACK START`) whenever
 *    origin airport coordinates are known and the earliest radar fix is
 *    airborne `> 15 km` away.
 *  - Requests extended `72h–168h` Open Waters history for anchored vessels
 *    (`speed < 0.5 kt`), suppresses `< 80 m` anchor-swing jitter spikes, and
 *    renders a clean offset `ANCHORED` badge when filtered displacement is
 *    `< 300 m`.
 *  - Installs zero-allocation `window.__OLIV_DECLUTTER_VESSEL_LABELS__` to
 *    suppress overlapping stationary moored vessel nameplates in crowded ports
 *    while preserving moving and selected vessels.
 */

import {
  isAmsaAtonContact,
  isStationaryBeaconText,
  shouldSuppressFarUnnamedOrBeaconPill,
} from './overlayStabilizer.mjs';

const CONTROLLER_SYMBOL = Symbol.for('oliv.craftTrails.v301');
const MAX_CLIENT_CRAFTS = 64;
const MAX_CLIENT_POINTS_PER_CRAFT = 120;
const MAX_MERGED_CLIENT_POINTS = 1024;
const FEET_PER_METER = 3.280839895;
const EARTH_RADIUS_M = 6_378_137.0;
const EARTH_RADIUS_KM = 6_371.0088;
const CLIENT_ROUTE_CACHE_TTL_MS = 6 * 3_600_000;
const CLIENT_ROUTE_TIMEOUT_MS = 2_500;
const CLIENT_TRACE_TIMEOUT_MS = 4_500;
const ANCHOR_DEST_RE = /FOR\s*ORDER|ORDERS|ANCHOR/i;

export const PASSIVE_TAP_MAX_CONTACTS = 2_500;
export const PASSIVE_TAP_MAX_POINTS = 160;
export const PASSIVE_TAP_MIN_CADENCE_MS = 3_000;

export const NOSE_PLANE_CLIP_RADIUS_M = 120_000;
export const ICON_TAIL_MIN_SEP_M = 60;
export const AIRCRAFT_ANCHOR_CLEARANCE_M = 150;
export const TAIL_TRIM_MAX_POLL_FIXES = 2;
export const TAIL_TRIM_MAX_DT_SEC = 15;
export const TAIL_TRIM_MAX_DIST_M = 1_200;
export const TAIL_TRIM_MAX_DEFLECTION_DEG = 25;
export const ORIGIN_ARC_ADVANCE_PROMOTE_M = 100;
export const LIVE_HEAD_SYNC_MIN_STEP_M = 50;
export const TURN_LOOP_MIN_POINTS = 3;

export const SPLINE_TURN_MIN_DEFLECTION_DEG = 3;
export const SPLINE_MIN_SUBVERTICES = 6;
export const SPLINE_MAX_SUBVERTICES = 12;
export const HAIRPIN_MIN_TRACK_DIFF_DEG = 25;
export const HAIRPIN_MAX_DT_SEC = 90;
export const HAIRPIN_SUBDIVISIONS = 14;
export const SPARSE_CLIMB_GAP_MIN_SEC = 180;
export const SPARSE_CLIMB_GAP_MIN_DIST_M = 18_000;
export const SPARSE_CLIMB_GAP_SUBDIVISIONS = 14;
export const LIVE_TAIL_VERTEX_COUNT = 8;
export const LIVE_TAIL_MAX_DEFLECTION_DEG = 65;
export const LIVE_TAIL_TANGENT_SCALE = 0.35;
export const LIVE_TAIL_PRE_RENDER_MIN_MOVE_SQ_M = 0.25; // 0.5 m squared
export const ALTITUDE_BAND_THRESHOLDS_M = Object.freeze([500, 1_500, 3_000]);
export const ALTITUDE_BAND_COLORS = Object.freeze([
  '#ff5e57',
  '#ffaa33',
  '#ffd84d',
  '#29e3ff',
]);
export const ORIGIN_ARC_MAX_STEP_KM = 20;
export const ORIGIN_ARC_MAX_VERTICES = 192;
export const ORIGIN_ARC_CLIMB_DIST_KM = 150;
export const TMA_SID_EXEMPT_RADIUS_KM = 65;
export const TMA_SID_EXEMPT_MAX_ALT_FT = 22_000;
export const TMA_SID_MIN_ROUTE_DIST_KM = 80;
export const RUNWAY_RAMP_MAX_DIST_KM = 45;
export const RUNWAY_RAMP_MAX_ALT_FT = 18_000;
export const RUNWAY_RAMP_SUBDIVISIONS = 14;
export const PICKUP_DOT_HIDE_PX = 18;
export const PICKUP_DOT_HIDE_METERS = 2_500;
export const ANCHOR_VHOOK_MAX_ANGLE_DEG = 40;
export const WGS84_SEMI_MAJOR_M = 6_378_137.0;
export const WGS84_SEMI_MINOR_M = 6_356_752.314245179;
export const WGS84_SILHOUETTE_SCALE = 0.9995;
export const SILHOUETTE_CLIP_MIN_ALT_M = 1_200;
export const MARITIME_GEODESIC_MAX_CHORD_M = 2_000;
export const OCEANIA_BOUNDS = Object.freeze({
  minLon: 105,
  maxLon: 180,
  minLat: -50,
  maxLat: -8,
});

export const FIXED_WING_MIN_SPEED_KT = 110;
export const LIGHT_AIRCRAFT_MIN_SPACING_M = 120;
export const SPIKE_TIME_DEDUP_SEC = 1.5;
export const SPIKE_WINDOW_MAX_SEC = 20;
export const SPIKE_MIN_IMPOSSIBLE_KT = 680;
export const SPIKE_SPEED_MULT = 2.4;
export const SPIKE_MIN_DT_SEC = 2;
export const SPIKE_TURN_IN_MIN_DEG = 130;
export const SPIKE_TURN_OUT_MIN_DEG = 110;
export const SPIKE_SNAP_BACK_MAX_DEG = 25;
export const SPIKE_REVERSAL_DEG = 130;
export const SPIKE_CROSS_TRACK_M = 350;
export const WAKE_UTURN_MIN_DEG = 110;
export const WAKE_UTURN_MIN_SEGMENTS = 2;
export const WAKE_TERMINAL_APPROACH_MAX_FIXES = 2;
export const WAKE_BOW_CLIP_AHEAD_M = -150;
export const WAKE_BOW_CLIP_XTRACK_M = 3_500;
export const WAKE_SHORT_HIDE_DOT_KM = 1.5;

export const TAKEOFF_GROUND_ALT_FEET = 2_500;
export const TAKEOFF_MAX_FIRST_ALT_FEET = 400;
export const TAKEOFF_AIRFIELD_RADIUS_KM = 8;
export const TAKEOFF_MIN_AIRBORNE_ALT_FT = 100;
export const AIRCRAFT_STAGNANT_MIN_MOVE_M = 45;
export const PLACEHOLDER_CALLSIGN_RE =
  /^([0@\s_\u0000-]+|N\/?A|NONE|NULL|\?+)$/i;
export const ORIGIN_ARC_MIN_DISTANCE_KM = 15;
export const ROTORCRAFT_LOW_SPEED_KT = 25;
export const ROTORCRAFT_HOVER_DEDUPE_M = 45;
export const ANCHOR_SPEED_THRESHOLD_KT = 0.5;
export const ANCHOR_SWELL_SPEED_KT = 1.8;
export const ANCHOR_ORDER_SPEED_KT = 2.2;
export const ANCHOR_HARD_SPEED_GUARD_KT = 2.2;
export const ANCHOR_LOW_SPEED_KT = 2.5;
export const ANCHOR_JITTER_RADIUS_M = 80;
export const ANCHOR_SWING_RADIUS_M = 2_000;
export const ANCHOR_BOUNDING_RADIUS_M = 1_800;
export const ANCHOR_MIN_SPAN_SEC = 600;
export const ANCHOR_MIN_DISPLACEMENT_M = 5_000;
export const ANCHOR_TRANSIT_MIN_FIXES = 4;
export const ANCHOR_TRANSIT_MIN_SPEED_KT = 4.0;
export const ANCHOR_TRANSIT_MIN_DISPLACEMENT_M = 5_000;
export const ANCHOR_APPROACH_DROP_SPEED_KT = 3.0;
export const ANCHOR_APPROACH_ZONE_RADIUS_M = 2_000;
export const ANCHOR_MIN_DWELL_SEC = 30 * 60;
export const ANCHOR_PRE_HISTORY_MAX_SEC = 6 * 3_600;
export const STALE_POS_THRESHOLD_SEC = 30 * 60;

// Reusable module-level numeric Set for zero-allocation per-frame vessel label declutter
const _occupiedVesselCells = new Set();

function finiteNum(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function haversineMeters(lat1, lon1, lat2, lon2) {
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const r1 = lat1 * toRad;
  const r2 = lat2 * toRad;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(r1) * Math.cos(r2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return (
    2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)))
  );
}

function haversineKm(a, b) {
  if (
    !a ||
    !b ||
    !Number.isFinite(a.lat) ||
    !Number.isFinite(a.lon) ||
    !Number.isFinite(b.lat) ||
    !Number.isFinite(b.lon)
  ) {
    return NaN;
  }
  return haversineMeters(a.lat, a.lon, b.lat, b.lon) / 1000;
}

function initialBearingDeg(a, b) {
  if (
    !a ||
    !b ||
    !Number.isFinite(a.lat) ||
    !Number.isFinite(a.lon) ||
    !Number.isFinite(b.lat) ||
    !Number.isFinite(b.lon)
  ) {
    return NaN;
  }
  const toRad = Math.PI / 180;
  const lat1 = a.lat * toRad;
  const lat2 = b.lat * toRad;
  const dLon = (b.lon - a.lon) * toRad;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function angleDiffDeg(aDeg, bDeg) {
  if (!Number.isFinite(aDeg) || !Number.isFinite(bDeg)) return NaN;
  return Math.abs(((((aDeg - bDeg) % 360) + 540) % 360) - 180);
}

function crossTrackDistanceKm(point, origin, dest) {
  const d13 = haversineKm(origin, point) / EARTH_RADIUS_KM;
  const b13 = (initialBearingDeg(origin, point) * Math.PI) / 180;
  const b12 = (initialBearingDeg(origin, dest) * Math.PI) / 180;
  if (!Number.isFinite(d13) || !Number.isFinite(b13) || !Number.isFinite(b12)) {
    return NaN;
  }
  const s = Math.max(-1, Math.min(1, Math.sin(d13) * Math.sin(b13 - b12)));
  return Math.abs(Math.asin(s) * EARTH_RADIUS_KM);
}

/**
 * Stage 3.0.6 — Exact Altitude-Scale Parity (`8TO` 1,775 ft float fix):
 * Stock `gods-eye-view` renders aircraft at exact 1:1 WGS84 ellipsoidal height
 * (`renderAltitudeM = geoAltM ?? baroAltM + geoidN`, zero extra exaggeration).
 * Derive the datum offset strictly from the SAME-FIX rendered mesh height vs
 * same-fix barometric altitude (never subtracting a stale historical climb
 * point) and clamp to realistic geoid/QNH bounds `[-350, +350]` m.
 */
export function computeMeshAltitudeParity({
  meshHeightM = null,
  baroAltM = null,
  onGround = false,
} = {}) {
  if (onGround === true) {
    return { altitudeScale: 1, altitudeOffsetM: 0 };
  }
  const hMesh = finiteNum(meshHeightM);
  const hBaro = finiteNum(baroAltM);
  if (hMesh === null || hBaro === null) {
    return { altitudeScale: 1, altitudeOffsetM: 0 };
  }
  const delta = hMesh - hBaro;
  const altitudeOffsetM = Math.max(-350, Math.min(350, delta));
  return {
    altitudeScale: 1,
    altitudeOffsetM: Math.round(altitudeOffsetM * 10) / 10,
  };
}

/**
 * Stage 3.1 Gate 1C — Stock Visual-Altitude Scaling Curve Parity (`VPCYG`,
 * `VUAUH`, `R215`): mirrors stock `pickRenderAltitudeM` (`onGround && surfaceM`
 * -> `geoAltM` -> `baroAltM + geoidN`) + optional clamped mesh datum offset so
 * historical and live aircraft vertices share identical 3D pitch & elevation.
 */
export function computeVisualAltitudeParityM({
  geoAltM = null,
  baroAltM = null,
  onGround = false,
  surfaceM = null,
  geoidN = 0,
  datumOffsetM = 0,
} = {}) {
  const gnd = finiteNum(surfaceM);
  if (onGround === true) {
    return gnd !== null ? gnd : 0;
  }
  const geo = finiteNum(geoAltM);
  if (geo !== null) {
    return Math.max(0, geo);
  }
  const baro = finiteNum(baroAltM);
  if (baro !== null) {
    const n = finiteNum(geoidN) ?? 0;
    const off = Math.max(-350, Math.min(350, finiteNum(datumOffsetM) ?? 0));
    return Math.max(0, baro + n + off);
  }
  return 0;
}

/**
 * Stage 3.1 Gate 1C — Close-Range 3D glTF Aft Tailcone Anchor (`QFA7398`):
 * Shifts a 3D airliner center point aft by `tailconeOffsetM` meters opposite
 * `headingDeg` when direct model-matrix `trailAnchorNative` ECEF is unavailable.
 */
export function applyAftTailconeOffset(
  point,
  { headingDeg = null, tailconeOffsetM = 0 } = {},
) {
  if (!point || !Number.isFinite(point.lat) || !Number.isFinite(point.lon)) {
    return point;
  }
  const offsetM = finiteNum(tailconeOffsetM);
  const hdg = finiteNum(headingDeg);
  if (offsetM === null || offsetM <= 0 || hdg === null) {
    return { ...point };
  }
  const aftRad = (((hdg + 180) % 360) * Math.PI) / 180;
  const latRad = (point.lat * Math.PI) / 180;
  const cosLat = Math.max(1e-4, Math.cos(latRad));
  const dLatDeg = (Math.cos(aftRad) * offsetM) / METERS_PER_DEG_LAT;
  const dLonDeg = (Math.sin(aftRad) * offsetM) / (METERS_PER_DEG_LAT * cosLat);
  return {
    ...point,
    lat: Math.max(-89.999, Math.min(89.999, point.lat + dLatDeg)),
    lon: wrapLongitude180(point.lon + dLonDeg),
    tailconeOffsetAppliedM: Math.round(offsetM * 10) / 10,
  };
}

/**
 * Stage 3.1 Gate 1A — Client Historical Per-Point `baroAltM` Normalizer:
 * Maps `"ground"` / `<= 0` -> `0`, converts feet -> meters `baroAltM`, and
 * interpolates isolated missing interior points strictly between adjacent
 * historical waypoints (never pulling cruise FL370 onto climb vertices).
 */
export function normalizeHistoricalBaroAltitudes(points = []) {
  if (!Array.isArray(points) || points.length === 0) return [];
  const out = points.map((pt) => {
    if (!pt || typeof pt !== 'object') return pt;
    const rawStr = String(pt.alt_baro ?? pt.alt ?? '')
      .trim()
      .toLowerCase();
    const isGnd = pt.onGround === true || rawStr === 'ground';
    let baroM = null;
    if (isGnd) {
      baroM = 0;
    } else if (finiteNum(pt.baroAltM) !== null) {
      baroM = Math.max(0, Math.round(finiteNum(pt.baroAltM) * 10) / 10);
    } else if (finiteNum(pt.baroAltFt ?? pt.altFt ?? pt.alt_baro) !== null) {
      const ft = finiteNum(pt.baroAltFt ?? pt.altFt ?? pt.alt_baro);
      baroM = ft <= 0 ? 0 : Math.round(ft * 0.3048 * 10) / 10;
    } else if (finiteNum(pt.altMeters) !== null) {
      const am = finiteNum(pt.altMeters);
      baroM = am <= 0 ? 0 : Math.round(am * 10) / 10;
    }
    if (baroM === null) return { ...pt };
    return {
      ...pt,
      altMeters: Math.max(0, Math.round(baroM)),
      baroAltM: baroM,
      baroAltFt: Math.round(baroM * FEET_PER_METER),
      ...(isGnd ? { onGround: true } : {}),
    };
  });
  for (let i = 0; i < out.length; i += 1) {
    const cur = out[i];
    if (!cur || finiteNum(cur.baroAltM) !== null) continue;
    let prevIdx = -1;
    for (let p = i - 1; p >= 0; p -= 1) {
      if (out[p] && finiteNum(out[p].baroAltM) !== null) {
        prevIdx = p;
        break;
      }
    }
    let nextIdx = -1;
    for (let q = i + 1; q < out.length; q += 1) {
      if (out[q] && finiteNum(out[q].baroAltM) !== null) {
        nextIdx = q;
        break;
      }
    }
    if (prevIdx >= 0 && nextIdx >= 0) {
      const a = out[prevIdx];
      const b = out[nextIdx];
      const spanT = (b.t || nextIdx) - (a.t || prevIdx);
      const frac =
        spanT > 0
          ? Math.max(0, Math.min(1, ((cur.t || i) - (a.t || prevIdx)) / spanT))
          : (i - prevIdx) / (nextIdx - prevIdx);
      const interpM =
        Math.round((a.baroAltM + (b.baroAltM - a.baroAltM) * frac) * 10) / 10;
      cur.baroAltM = Math.max(0, interpM);
      cur.altMeters = Math.max(0, Math.round(interpM));
      cur.baroAltFt = Math.round(cur.baroAltM * FEET_PER_METER);
    } else if (prevIdx >= 0) {
      cur.baroAltM = out[prevIdx].baroAltM;
      cur.altMeters = Math.round(out[prevIdx].baroAltM);
      cur.baroAltFt = Math.round(cur.baroAltM * FEET_PER_METER);
    }
  }
  return out;
}

/**
 * Stage 3.1 Gate 1B — Client Geodesic Wake Chord Subdivision (`<= 2 km`) so
 * zoomed-out ocean wakes never sag below Earth's curved depth buffer.
 */
export function densifyClientGeodesicWakeChords(
  points = [],
  { maxStepM = MARITIME_GEODESIC_MAX_CHORD_M, maxTotalPoints = 1_536 } = {},
) {
  if (!Array.isArray(points) || points.length < 2) {
    return Array.isArray(points) ? [...points] : [];
  }
  const limitM = Math.max(
    250,
    Number(maxStepM) || MARITIME_GEODESIC_MAX_CHORD_M,
  );
  const toRad = Math.PI / 180;
  const toDeg = 180 / Math.PI;
  const out = [points[0]];
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    if (
      !a ||
      !b ||
      !Number.isFinite(a.lat) ||
      !Number.isFinite(a.lon) ||
      !Number.isFinite(b.lat) ||
      !Number.isFinite(b.lon)
    ) {
      continue;
    }
    const distM = haversineMeters(a.lat, a.lon, b.lat, b.lon);
    if (distM > limitM && out.length < maxTotalPoints) {
      const rem = Math.max(
        1,
        maxTotalPoints - out.length - (points.length - i),
      );
      const steps = Math.min(Math.ceil(distM / limitM), Math.max(1, rem + 1));
      if (steps >= 2) {
        const lat1 = a.lat * toRad;
        const lon1 = a.lon * toRad;
        const lat2 = b.lat * toRad;
        const lon2 = b.lon * toRad;
        const x1 = Math.cos(lat1) * Math.cos(lon1);
        const y1 = Math.cos(lat1) * Math.sin(lon1);
        const z1 = Math.sin(lat1);
        const x2 = Math.cos(lat2) * Math.cos(lon2);
        const y2 = Math.cos(lat2) * Math.sin(lon2);
        const z2 = Math.sin(lat2);
        const dot = Math.max(-1, Math.min(1, x1 * x2 + y1 * y2 + z1 * z2));
        const omega = Math.acos(dot);
        const sinOmega = Math.sin(omega);
        const t1 = Number.isFinite(a.t) ? a.t : 0;
        const t2 = Number.isFinite(b.t) ? b.t : t1;
        for (let k = 1; k < steps; k += 1) {
          const u = k / steps;
          let latDeg;
          let lonDeg;
          if (sinOmega < 1e-6) {
            latDeg = a.lat + (b.lat - a.lat) * u;
            lonDeg = wrapLongitude180(
              a.lon + shortestDeltaLon(a.lon, b.lon) * u,
            );
          } else {
            const w1 = Math.sin((1 - u) * omega) / sinOmega;
            const w2 = Math.sin(u * omega) / sinOmega;
            const x = w1 * x1 + w2 * x2;
            const y = w1 * y1 + w2 * y2;
            const z = w1 * z1 + w2 * z2;
            latDeg = Math.atan2(z, Math.hypot(x, y)) * toDeg;
            lonDeg = wrapLongitude180(Math.atan2(y, x) * toDeg);
          }
          out.push({
            t: Math.round((t1 + (t2 - t1) * u) * 10) / 10,
            lat: Math.round(latDeg * 1e6) / 1e6,
            lon: Math.round(lonDeg * 1e6) / 1e6,
            altMeters: 0,
            source: 'maritime_geodesic_subdiv',
          });
        }
      }
    }
    out.push(b);
  }
  return out;
}

const METERS_PER_DEG_LAT = (EARTH_RADIUS_M * Math.PI) / 180;
const INV_WGS84_A = 1 / WGS84_SEMI_MAJOR_M;
const INV_WGS84_B = 1 / WGS84_SEMI_MINOR_M;
const INV_WGS84_SILHOUETTE_A =
  1 / (WGS84_SILHOUETTE_SCALE * WGS84_SEMI_MAJOR_M);
const INV_WGS84_SILHOUETTE_B =
  1 / (WGS84_SILHOUETTE_SCALE * WGS84_SEMI_MINOR_M);

/**
 * Wrap any longitude in degrees cleanly into `[-180, 180]`.
 */
export function wrapLongitude180(lon) {
  if (!Number.isFinite(lon)) return 0;
  let v = ((((lon + 180) % 360) + 360) % 360) - 180;
  if (v === -180 && lon > 0) v = 180;
  return v;
}

/**
 * Smallest signed longitude difference `(lonB - lonA)` in `[-180, 180]` across
 * the `±180°` antimeridian.
 */
export function shortestDeltaLon(lonA, lonB) {
  let d = lonB - lonA;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
}

/**
 * Smallest signed angular delta `(bDeg - aDeg)` in `[-180, 180]`.
 */
function signedAngleDeltaDeg(aDeg, bDeg) {
  let d = ((((bDeg - aDeg) % 360) + 540) % 360) - 180;
  if (d < -180) d += 360;
  return d;
}

/**
 * Unwrap sequential longitudes across `±180°` so trans-Pacific tracks (`QFA94`)
 * never wrap or kink at the antimeridian.
 */
export function unwrapLongitudes(points = []) {
  const n = Array.isArray(points) ? points.length : 0;
  if (n === 0) return [];
  const out = new Array(n);
  out[0] = Number(points[0]?.lon) || 0;
  for (let i = 1; i < n; i += 1) {
    const lon = Number(points[i]?.lon) || 0;
    out[i] = out[i - 1] + shortestDeltaLon(wrapLongitude180(out[i - 1]), lon);
  }
  return out;
}

/**
 * Fritsch-Carlson (1980) monotone piecewise cubic Hermite (PCHIP) tangent
 * slopes for altitude array `ys` over strictly increasing `xs`. Guarantees
 * smooth 3D climbs/descents with ZERO ground underflow (`< 0 m`) and ZERO
 * cruise-altitude overshoot.
 */
export function computePchipSlopes(xs = [], ys = []) {
  const n = Math.min(xs.length, ys.length);
  const m = new Array(n).fill(0);
  if (n < 2) return m;
  const h = new Array(n - 1);
  const delta = new Array(n - 1);
  for (let i = 0; i < n - 1; i += 1) {
    const dx = xs[i + 1] - xs[i];
    h[i] = dx > 1e-6 ? dx : 1e-6;
    delta[i] = (ys[i + 1] - ys[i]) / h[i];
  }
  if (n === 2) {
    m[0] = delta[0];
    m[1] = delta[0];
    return m;
  }
  for (let i = 1; i < n - 1; i += 1) {
    const d0 = delta[i - 1];
    const d1 = delta[i];
    if (d0 === 0 || d1 === 0 || d0 > 0 !== d1 > 0) {
      m[i] = 0;
    } else {
      const w1 = 2 * h[i] + h[i - 1];
      const w2 = h[i] + 2 * h[i - 1];
      m[i] = (w1 + w2) / (w1 / d0 + w2 / d1);
    }
  }
  const clampEndpointSlope = (s, d0, d1) => {
    if (d0 === 0 || Math.sign(s) !== Math.sign(d0)) return 0;
    if (Math.sign(d0) !== Math.sign(d1) && Math.abs(s) > Math.abs(3 * d0)) {
      return 3 * d0;
    }
    if (Math.abs(s) > Math.abs(3 * d0)) return 3 * d0;
    return s;
  };
  const s0 = ((2 * h[0] + h[1]) * delta[0] - h[0] * delta[1]) / (h[0] + h[1]);
  m[0] = clampEndpointSlope(s0, delta[0], delta[1]);
  const sLast =
    ((2 * h[n - 2] + h[n - 3]) * delta[n - 2] - h[n - 2] * delta[n - 3]) /
    (h[n - 2] + h[n - 3]);
  m[n - 1] = clampEndpointSlope(sLast, delta[n - 2], delta[n - 3]);
  return m;
}

/**
 * Evaluate monotone cubic Hermite (PCHIP) on `[x0, x1]` at `u in [0, 1]`,
 * strictly clamped to `[Math.max(0, min(y0, y1)), max(y0, y1)]`.
 */
export function evaluatePchipInterval(x0, x1, y0, y1, m0, m1, u) {
  const uu = Math.max(0, Math.min(1, u));
  const h = Math.max(1e-6, x1 - x0);
  const u2 = uu * uu;
  const u3 = u2 * uu;
  const h00 = 2 * u3 - 3 * u2 + 1;
  const h10 = u3 - 2 * u2 + uu;
  const h01 = -2 * u3 + 3 * u2;
  const h11 = u3 - u2;
  const val = h00 * y0 + h10 * h * m0 + h01 * y1 + h11 * h * m1;
  const lo = Math.max(0, Math.min(y0, y1));
  const hi = Math.max(lo, Math.max(y0, y1));
  return Math.max(lo, Math.min(hi, val));
}

function evalCentripetalCatmullRom2D(
  p0x,
  p0y,
  p1x,
  p1y,
  p2x,
  p2y,
  p3x,
  p3y,
  u,
) {
  const d01 = Math.hypot(p1x - p0x, p1y - p0y);
  const d12 = Math.hypot(p2x - p1x, p2y - p1y);
  const d23 = Math.hypot(p3x - p2x, p3y - p2y);
  const t0 = 0;
  const t1 = t0 + Math.sqrt(Math.max(1e-3, d01));
  const t2 = t1 + Math.sqrt(Math.max(1e-3, d12));
  const t3 = t2 + Math.sqrt(Math.max(1e-3, d23));
  const t = t1 + u * (t2 - t1);

  const a1x = ((t1 - t) * p0x + (t - t0) * p1x) / (t1 - t0);
  const a1y = ((t1 - t) * p0y + (t - t0) * p1y) / (t1 - t0);
  const a2x = ((t2 - t) * p1x + (t - t1) * p2x) / (t2 - t1);
  const a2y = ((t2 - t) * p1y + (t - t1) * p2y) / (t2 - t1);
  const a3x = ((t3 - t) * p2x + (t - t2) * p3x) / (t3 - t2);
  const a3y = ((t3 - t) * p2y + (t - t2) * p3y) / (t3 - t2);

  const b1x = ((t2 - t) * a1x + (t - t0) * a2x) / (t2 - t0);
  const b1y = ((t2 - t) * a1y + (t - t0) * a2y) / (t2 - t0);
  const b2x = ((t3 - t) * a2x + (t - t1) * a3x) / (t3 - t1);
  const b2y = ((t3 - t) * a2y + (t - t1) * a3y) / (t3 - t1);

  return {
    x: ((t2 - t) * b1x + (t - t1) * b2x) / (t2 - t1),
    y: ((t2 - t) * b1y + (t - t1) * b2y) / (t2 - t1),
  };
}

function resolveVertexBaroAltM(pt) {
  if (!pt || typeof pt !== 'object') return 0;
  const directBaro = finiteNum(pt.baroAltM ?? pt.baroAltitudeM);
  if (directBaro !== null) return Math.max(0, directBaro);
  const directBaroFt = finiteNum(pt.baroAltFt ?? pt.altFt);
  if (directBaroFt !== null) return Math.max(0, directBaroFt * 0.3048);
  const fallback = finiteNum(pt.altMeters ?? pt.alt);
  return fallback !== null ? Math.max(0, fallback) : 0;
}

function resolveVertexRenderAltM(pt) {
  if (!pt || typeof pt !== 'object') return 0;
  const directRender = finiteNum(pt.renderAltM ?? pt.renderAltitudeM);
  if (directRender !== null) return Math.max(0, directRender);
  const fallback = finiteNum(pt.altMeters ?? pt.alt);
  if (fallback !== null) return Math.max(0, fallback);
  return resolveVertexBaroAltM(pt);
}

function resolveVertexTrackDeg(pt) {
  if (!pt || typeof pt !== 'object') return null;
  const raw = finiteNum(pt.trackDeg ?? pt.heading ?? pt.track ?? pt.true_track);
  if (raw === null) return null;
  return ((raw % 360) + 360) % 360;
}

/**
 * Stage 3.0.7 / 3.0.8 — Smooth Sparse-Gap Climb Subdivision (`VOZ9393` Mid-Air
 * Elbow Fix): Whenever consecutive airborne fixes span a sparse climb/turn gap
 * (`dt > 180 s` and `dist > 18 km`), subdivide into `14` smooth 3D Hermite/PCHIP
 * intervals matching entry/exit track bearings while preserving decoupled
 * `baroAltM` and `renderAltM`.
 */
export function subdivideSparseClimbGaps(
  points = [],
  {
    minGapSec = SPARSE_CLIMB_GAP_MIN_SEC,
    minGapDistM = SPARSE_CLIMB_GAP_MIN_DIST_M,
    subdivisions = SPARSE_CLIMB_GAP_SUBDIVISIONS,
    maxDeflectionDeg = LIVE_TAIL_MAX_DEFLECTION_DEG,
  } = {},
) {
  const valid = Array.isArray(points)
    ? points.filter(
        (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon),
      )
    : [];
  if (valid.length < 2) {
    return { points: valid, sparseGapCount: 0 };
  }

  const uLons = unwrapLongitudes(valid);
  const cumDist = new Array(valid.length);
  const alts = new Array(valid.length);
  const baroAlts = new Array(valid.length);
  cumDist[0] = 0;
  alts[0] = resolveVertexRenderAltM(valid[0]);
  baroAlts[0] = resolveVertexBaroAltM(valid[0]);
  for (let i = 1; i < valid.length; i += 1) {
    const d = haversineMeters(
      valid[i - 1].lat,
      valid[i - 1].lon,
      valid[i].lat,
      valid[i].lon,
    );
    cumDist[i] = cumDist[i - 1] + Math.max(1, d);
    alts[i] = resolveVertexRenderAltM(valid[i]);
    baroAlts[i] = resolveVertexBaroAltM(valid[i]);
  }
  const altSlopes = computePchipSlopes(cumDist, alts);
  const baroSlopes = computePchipSlopes(cumDist, baroAlts);

  const steps = Math.max(4, Math.round(subdivisions));
  const out = [valid[0]];
  let sparseGapCount = 0;

  for (let i = 0; i < valid.length - 1; i += 1) {
    const a = valid[i];
    const b = valid[i + 1];
    const dt = (b.t || 0) - (a.t || 0);
    const distM = haversineMeters(a.lat, a.lon, b.lat, b.lon);
    const bothGround = a.onGround === true && b.onGround === true;
    const isAirborneGap =
      !bothGround &&
      (alts[i] > 0 || alts[i + 1] > 0 || !a.onGround || !b.onGround);

    if (isAirborneGap && dt > minGapSec && distM > minGapDistM) {
      sparseGapCount += 1;
      const lat0 = (a.lat + b.lat) * 0.5;
      const uLon0 = (uLons[i] + uLons[i + 1]) * 0.5;
      const cosLat0 = Math.max(1e-4, Math.cos((lat0 * Math.PI) / 180));
      const mPerDegLon = METERS_PER_DEG_LAT * cosLat0;

      const ax = (uLons[i] - uLon0) * mPerDegLon;
      const ay = (a.lat - lat0) * METERS_PER_DEG_LAT;
      const bx = (uLons[i + 1] - uLon0) * mPerDegLon;
      const by = (b.lat - lat0) * METERS_PER_DEG_LAT;
      const chordDist = Math.hypot(bx - ax, by - ay);
      const chordBearing =
        ((Math.atan2(bx - ax, by - ay) * 180) / Math.PI + 360) % 360;

      let entryBearing = chordBearing;
      const aTrack = resolveVertexTrackDeg(a);
      if (
        i > 0 &&
        haversineMeters(valid[i - 1].lat, valid[i - 1].lon, a.lat, a.lon) >= 50
      ) {
        entryBearing = initialBearingDeg(valid[i - 1], a);
      } else if (aTrack !== null) {
        entryBearing = aTrack;
      }

      let exitBearing = chordBearing;
      const bTrack = resolveVertexTrackDeg(b);
      if (
        i + 2 < valid.length &&
        haversineMeters(b.lat, b.lon, valid[i + 2].lat, valid[i + 2].lon) >= 50
      ) {
        exitBearing = initialBearingDeg(b, valid[i + 2]);
      } else if (bTrack !== null) {
        exitBearing = bTrack;
      }

      const d0Deg = Math.max(
        -maxDeflectionDeg,
        Math.min(
          maxDeflectionDeg,
          signedAngleDeltaDeg(chordBearing, entryBearing),
        ),
      );
      const d1Deg = Math.max(
        -maxDeflectionDeg,
        Math.min(
          maxDeflectionDeg,
          signedAngleDeltaDeg(chordBearing, exitBearing),
        ),
      );
      const b0Rad = ((chordBearing + d0Deg) * Math.PI) / 180;
      const b1Rad = ((chordBearing + d1Deg) * Math.PI) / 180;
      const mag0 =
        0.9 * chordDist * Math.cos((Math.abs(d0Deg) * Math.PI) / 360);
      const mag1 =
        0.9 * chordDist * Math.cos((Math.abs(d1Deg) * Math.PI) / 360);
      const t0x = Math.sin(b0Rad) * mag0;
      const t0y = Math.cos(b0Rad) * mag0;
      const t1x = Math.sin(b1Rad) * mag1;
      const t1y = Math.cos(b1Rad) * mag1;

      for (let k = 1; k < steps; k += 1) {
        const u = k / steps;
        const u2 = u * u;
        const u3 = u2 * u;
        const h00 = 2 * u3 - 3 * u2 + 1;
        const h10 = u3 - 2 * u2 + u;
        const h01 = -2 * u3 + 3 * u2;
        const h11 = u3 - u2;
        const ex = h00 * ax + h10 * t0x + h01 * bx + h11 * t1x;
        const ey = h00 * ay + h10 * t0y + h01 * by + h11 * t1y;
        const lat = Math.max(
          -89.999,
          Math.min(89.999, lat0 + ey / METERS_PER_DEG_LAT),
        );
        const lon = wrapLongitude180(uLon0 + ex / mPerDegLon);
        const altM = evaluatePchipInterval(
          cumDist[i],
          cumDist[i + 1],
          alts[i],
          alts[i + 1],
          altSlopes[i],
          altSlopes[i + 1],
          u,
        );
        const baroM = evaluatePchipInterval(
          cumDist[i],
          cumDist[i + 1],
          baroAlts[i],
          baroAlts[i + 1],
          baroSlopes[i],
          baroSlopes[i + 1],
          u,
        );
        const rAlt = Math.max(0, Math.round(altM * 10) / 10);
        const bAlt = Math.max(0, Math.round(baroM * 10) / 10);
        out.push({
          t: Math.round(((a.t || 0) + dt * u) * 10) / 10,
          lat: Math.round(lat * 1e6) / 1e6,
          lon: Math.round(lon * 1e6) / 1e6,
          altMeters: rAlt,
          renderAltM: rAlt,
          baroAltM: bAlt,
          ...(a.altDatum === 'ellipsoidal' && b.altDatum === 'ellipsoidal'
            ? { altDatum: 'ellipsoidal' }
            : {}),
          source: 'sparse_climb_hermite',
          _fromSparseGap: true,
        });
      }
    }
    out.push(b);
  }

  return { points: out, sparseGapCount };
}

/**
 * Stage 3.0.7 / 3.0.8 — Anti-Cusp 8-Vertex Hermite Live Tail (`P_anchor -> P_mesh`):
 * Computes an 8-vertex cubic Hermite curve in local East-North-Up meters with
 * decoupled `renderAltM` (3D welded world height) and `baroAltM` (barometric
 * band altitude):
 *  - Entry tangent from static spline end bearing at `P_anchor` (clamped `<= 65°`
 *    relative to chord),
 *  - Exit tangent from live ground-track course `trackDeg` (clamped `<= 65°`
 *    relative to chord; falls back to chord bearing when missing),
 *  - Tangent scale `0.35 * chordDist * Math.cos(deflectionRad * 0.5)` proving
 *    strict forward monotonicity along the chord (loops/cusps impossible).
 */
export function computeAntiCuspHermiteTailVertices(
  anchorPt,
  meshPt,
  {
    anchorBearingDeg = null,
    liveTrackDeg = null,
    vertexCount = LIVE_TAIL_VERTEX_COUNT,
    maxDeflectionDeg = LIVE_TAIL_MAX_DEFLECTION_DEG,
    tangentScale = LIVE_TAIL_TANGENT_SCALE,
  } = {},
) {
  if (
    !anchorPt ||
    !meshPt ||
    !Number.isFinite(anchorPt.lat) ||
    !Number.isFinite(anchorPt.lon) ||
    !Number.isFinite(meshPt.lat) ||
    !Number.isFinite(meshPt.lon)
  ) {
    return [];
  }
  const count = Math.max(2, Math.round(vertexCount));
  const dLon = shortestDeltaLon(anchorPt.lon, meshPt.lon);
  const lat0 = (anchorPt.lat + meshPt.lat) * 0.5;
  const uLon0 = anchorPt.lon + dLon * 0.5;
  const cosLat0 = Math.max(1e-4, Math.cos((lat0 * Math.PI) / 180));
  const mPerDegLon = METERS_PER_DEG_LAT * cosLat0;

  const ax = -dLon * 0.5 * mPerDegLon;
  const ay = (anchorPt.lat - lat0) * METERS_PER_DEG_LAT;
  const bx = dLon * 0.5 * mPerDegLon;
  const by = (meshPt.lat - lat0) * METERS_PER_DEG_LAT;
  const chordDist = Math.hypot(bx - ax, by - ay);
  const chordBearing =
    chordDist > 1e-3
      ? ((Math.atan2(bx - ax, by - ay) * 180) / Math.PI + 360) % 360
      : 0;

  const effAnchorBearing =
    finiteNum(anchorBearingDeg) !== null
      ? ((finiteNum(anchorBearingDeg) % 360) + 360) % 360
      : chordBearing;
  const effLiveTrack =
    finiteNum(liveTrackDeg) !== null
      ? ((finiteNum(liveTrackDeg) % 360) + 360) % 360
      : chordBearing;

  const d0Deg = Math.max(
    -maxDeflectionDeg,
    Math.min(
      maxDeflectionDeg,
      signedAngleDeltaDeg(chordBearing, effAnchorBearing),
    ),
  );
  const tAnchorVal = finiteNum(anchorPt.t);
  const tMeshVal = finiteNum(meshPt.t);
  const dtSec =
    tAnchorVal !== null && tMeshVal !== null
      ? Math.abs(tMeshVal - tAnchorVal)
      : null;
  const isStraightOrGentleCruise =
    Math.abs(d0Deg) < 18 || (dtSec !== null && dtSec > 25);
  const d1Deg = isStraightOrGentleCruise
    ? 0
    : Math.max(
        -maxDeflectionDeg,
        Math.min(
          maxDeflectionDeg,
          signedAngleDeltaDeg(chordBearing, effLiveTrack),
        ),
      );
  const b0Rad = ((chordBearing + d0Deg) * Math.PI) / 180;
  const b1Rad = ((chordBearing + d1Deg) * Math.PI) / 180;
  const mag0 =
    tangentScale * chordDist * Math.cos((Math.abs(d0Deg) * Math.PI) / 360);
  const mag1 =
    tangentScale * chordDist * Math.cos((Math.abs(d1Deg) * Math.PI) / 360);

  const t0x = Math.sin(b0Rad) * mag0;
  const t0y = Math.cos(b0Rad) * mag0;
  const t1x = Math.sin(b1Rad) * mag1;
  const t1y = Math.cos(b1Rad) * mag1;

  const altA = resolveVertexRenderAltM(anchorPt);
  const altB =
    finiteNum(
      meshPt.renderAltM ??
        meshPt.renderAltitudeM ??
        meshPt.altMeters ??
        meshPt.alt,
    ) !== null
      ? resolveVertexRenderAltM(meshPt)
      : altA;
  const baroA = resolveVertexBaroAltM(anchorPt);
  const baroB =
    finiteNum(
      meshPt.baroAltM ??
        meshPt.baroAltitudeM ??
        meshPt.baroAltFt ??
        meshPt.altFt ??
        meshPt.altMeters ??
        meshPt.alt,
    ) !== null
      ? resolveVertexBaroAltM(meshPt)
      : baroA;
  const tA = finiteNum(anchorPt.t) ?? 0;
  const tB = finiteNum(meshPt.t) ?? tA;

  const out = new Array(count);
  for (let k = 0; k < count; k += 1) {
    if (k === 0) {
      out[k] = {
        t: tA,
        lat: anchorPt.lat,
        lon: wrapLongitude180(anchorPt.lon),
        altMeters: altA,
        renderAltM: altA,
        baroAltM: baroA,
        source: 'live_hermite_tail',
      };
      continue;
    }
    if (k === count - 1) {
      out[k] = {
        t: tB,
        lat: meshPt.lat,
        lon: wrapLongitude180(meshPt.lon),
        altMeters: altB,
        renderAltM: altB,
        baroAltM: baroB,
        source: 'live_hermite_tail',
      };
      continue;
    }
    const u = k / (count - 1);
    const u2 = u * u;
    const u3 = u2 * u;
    const h00 = 2 * u3 - 3 * u2 + 1;
    const h10 = u3 - 2 * u2 + u;
    const h01 = -2 * u3 + 3 * u2;
    const h11 = u3 - u2;
    const ex = h00 * ax + h10 * t0x + h01 * bx + h11 * t1x;
    const ey = h00 * ay + h10 * t0y + h01 * by + h11 * t1y;
    const lat = Math.max(
      -89.999,
      Math.min(89.999, lat0 + ey / METERS_PER_DEG_LAT),
    );
    const lon = wrapLongitude180(uLon0 + ex / mPerDegLon);
    const smoothU = 3 * u2 - 2 * u3;
    const altM = Math.max(
      0,
      Math.round((altA + (altB - altA) * smoothU) * 10) / 10,
    );
    const baroM = Math.max(
      0,
      Math.round((baroA + (baroB - baroA) * smoothU) * 10) / 10,
    );
    out[k] = {
      t: Math.round((tA + (tB - tA) * u) * 10) / 10,
      lat: Math.round(lat * 1e6) / 1e6,
      lon: Math.round(lon * 1e6) / 1e6,
      altMeters: altM,
      renderAltM: altM,
      baroAltM: baroM,
      source: 'live_hermite_tail',
    };
  }
  return out;
}

/**
 * Compute maximum consecutive bearing deflection (degrees) across a track's
 * non-degenerate segments (`>= 10 m`), antimeridian-safe.
 */
export function computeMaxSegmentDeflectionDeg(points = []) {
  if (!Array.isArray(points) || points.length < 3) return 0;
  let maxDefl = 0;
  let prevBearing = null;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    if (
      !a ||
      !b ||
      !Number.isFinite(a.lat) ||
      !Number.isFinite(a.lon) ||
      !Number.isFinite(b.lat) ||
      !Number.isFinite(b.lon)
    ) {
      continue;
    }
    if (haversineMeters(a.lat, a.lon, b.lat, b.lon) < 10) continue;
    const brg = initialBearingDeg(a, b);
    if (!Number.isFinite(brg)) continue;
    if (prevBearing !== null) {
      const diff = angleDiffDeg(prevBearing, brg);
      if (Number.isFinite(diff) && diff > maxDefl) maxDefl = diff;
    }
    prevBearing = brg;
  }
  return maxDefl;
}

/**
 * Stage 3.0.7 / 3.0.8 — Antimeridian-Safe Local-Meter ENU Centripetal
 * Catmull-Rom (`alpha = 0.5`) + Heading-Tangent Guided 14-Step Hairpin Curves
 * (`OXK` `144 kt` fix) + Monotone PCHIP Decoupled `renderAltM`/`baroAltM` +
 * Circuit-Loop-Safe Tail-Anchor Clearance Trimming (`OXJ` fix, strictly capped
 * to the final 1–2 poll fixes immediately preceding `P_mesh` with `dt <= 15s`,
 * `distFromMesh < 1,200 m`, and local deflection `< 25°`). Runs strictly at
 * poll/selection time (NEVER inside `preRender`).
 */
export function buildAerodynamicAircraftSpline(
  points = [],
  {
    meshPoint = null,
    liveTrackDeg = null,
    turnMinDeflectionDeg = SPLINE_TURN_MIN_DEFLECTION_DEG,
    minSubvertices = SPLINE_MIN_SUBVERTICES,
    maxSubvertices = SPLINE_MAX_SUBVERTICES,
    anchorClearanceM = AIRCRAFT_ANCHOR_CLEARANCE_M,
    subdivideSparseGaps = true,
  } = {},
) {
  const rawValid = Array.isArray(points)
    ? points.filter(
        (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon),
      )
    : [];
  if (rawValid.length < 2) {
    return {
      points: rawValid,
      staticPoints: rawValid,
      anchorPoint: rawValid[0] || null,
      anchorBearingDeg: finiteNum(liveTrackDeg),
      meshPoint: meshPoint || rawValid[rawValid.length - 1] || null,
      liveTailPoints: [],
      subdividedTurnCount: 0,
      hairpinGuidedCount: 0,
      sparseClimbGapCount: 0,
      trimmedAnchorClearanceCount: 0,
      maxConsecutiveDeflectionDeg: 0,
    };
  }

  // Tag raw poll indices so tail-anchor clearance trimming NEVER touches historical circuit loops
  const taggedRaw = rawValid.map((pt, idx) => ({ ...pt, _rawPollIdx: idx }));
  const rawCount = taggedRaw.length;
  const tailEligiblePollStart = Math.max(
    0,
    rawCount - TAIL_TRIM_MAX_POLL_FIXES,
  );

  // Step 1: Smooth sparse climb/turn gaps (`dt > 180s` and `dist > 18 km`) into 14 Hermite/PCHIP intervals
  const gapRes = subdivideSparseGaps
    ? subdivideSparseClimbGaps(taggedRaw)
    : { points: taggedRaw, sparseGapCount: 0 };
  const basePts = gapRes.points;
  const n = basePts.length;

  // Propagate `_rawPollIdx` onto any sparse-gap interior vertices
  let lastRawIdx = 0;
  for (let i = 0; i < n; i += 1) {
    if (Number.isInteger(basePts[i]._rawPollIdx)) {
      lastRawIdx = basePts[i]._rawPollIdx;
    } else {
      basePts[i]._rawPollIdx = lastRawIdx;
    }
  }

  // Step 2: Unwrap longitudes across ±180° and compute per-vertex PCHIP renderAltM & baroAltM slopes
  const uLons = unwrapLongitudes(basePts);
  const cumDist = new Array(n);
  const alts = new Array(n);
  const baroAlts = new Array(n);
  cumDist[0] = 0;
  alts[0] = resolveVertexRenderAltM(basePts[0]);
  baroAlts[0] = resolveVertexBaroAltM(basePts[0]);
  const segBearings = new Array(n - 1);
  const segDists = new Array(n - 1);
  for (let i = 1; i < n; i += 1) {
    const d = haversineMeters(
      basePts[i - 1].lat,
      basePts[i - 1].lon,
      basePts[i].lat,
      basePts[i].lon,
    );
    segDists[i - 1] = d;
    segBearings[i - 1] =
      d >= 1 ? initialBearingDeg(basePts[i - 1], basePts[i]) : NaN;
    cumDist[i] = cumDist[i - 1] + Math.max(1, d);
    alts[i] = resolveVertexRenderAltM(basePts[i]);
    baroAlts[i] = resolveVertexBaroAltM(basePts[i]);
  }
  const altSlopes = computePchipSlopes(cumDist, alts);
  const baroSlopes = computePchipSlopes(cumDist, baroAlts);

  // Compute interior corner bearing deflections
  const cornerDefl = new Array(n).fill(0);
  for (let i = 1; i < n - 1; i += 1) {
    const bPrev = segBearings[i - 1];
    const bNext = segBearings[i];
    if (Number.isFinite(bPrev) && Number.isFinite(bNext)) {
      cornerDefl[i] = angleDiffDeg(bPrev, bNext);
    }
  }

  // Step 3: Heading-Tangent Guided 14-Step Hairpin Curves (when consecutive fixes carry
  // transponder `trackDeg` differing >= 25° across dt <= 90s) + Centripetal Catmull-Rom (`alpha = 0.5`)
  const splined = [
    {
      ...basePts[0],
      altMeters: alts[0],
      renderAltM: alts[0],
      baroAltM: baroAlts[0],
    },
  ];
  let subdividedTurnCount = 0;
  let hairpinGuidedCount = 0;

  for (let i = 0; i < n - 1; i += 1) {
    const p1 = basePts[i];
    const p2 = basePts[i + 1];
    const dtSeg = (finiteNum(p2.t) ?? 0) - (finiteNum(p1.t) ?? 0);
    const h1 = resolveVertexTrackDeg(p1);
    const h2 = resolveVertexTrackDeg(p2);
    const trackDiffDeg = h1 !== null && h2 !== null ? angleDiffDeg(h1, h2) : 0;
    const segTurnDeg = Math.max(
      i > 0 ? cornerDefl[i] : 0,
      i + 1 < n - 1 ? cornerDefl[i + 1] : 0,
    );
    const alreadySmoothGap =
      p1._fromSparseGap === true &&
      p2._fromSparseGap === true &&
      segTurnDeg < 6 &&
      trackDiffDeg < HAIRPIN_MIN_TRACK_DIFF_DEG;

    const wantsHairpinHermite =
      h1 !== null &&
      h2 !== null &&
      trackDiffDeg >= HAIRPIN_MIN_TRACK_DIFF_DEG &&
      dtSeg >= 0 &&
      dtSeg <= HAIRPIN_MAX_DT_SEC &&
      segDists[i] >= 5 &&
      !alreadySmoothGap;

    let emittedHairpin = false;
    if (wantsHairpinHermite) {
      const lat0 = (p1.lat + p2.lat) * 0.5;
      const uLon0 = (uLons[i] + uLons[i + 1]) * 0.5;
      const cosLat0 = Math.max(1e-4, Math.cos((lat0 * Math.PI) / 180));
      const mPerDegLon = METERS_PER_DEG_LAT * cosLat0;
      const x1 = (uLons[i] - uLon0) * mPerDegLon;
      const y1 = (p1.lat - lat0) * METERS_PER_DEG_LAT;
      const x2 = (uLons[i + 1] - uLon0) * mPerDegLon;
      const y2 = (p2.lat - lat0) * METERS_PER_DEG_LAT;
      const chordDist = Math.hypot(x2 - x1, y2 - y1);
      const chordBrg =
        chordDist > 1e-3
          ? ((Math.atan2(x2 - x1, y2 - y1) * 180) / Math.PI + 360) % 360
          : h1;
      const d1Rad = (signedAngleDeltaDeg(chordBrg, h1) * Math.PI) / 180;
      const d2Rad = (signedAngleDeltaDeg(chordBrg, h2) * Math.PI) / 180;
      // Sanity check that transponder headings are forward-consistent with chord displacement
      if (chordDist >= 5 && Math.cos(d1Rad) + Math.cos(d2Rad) >= -0.25) {
        emittedHairpin = true;
        hairpinGuidedCount += 1;
        subdividedTurnCount += 1;
        // Exact circular-arc cubic Hermite tangent magnitude: m = C / cos²(θ / 4)
        // Guarantees circular turning arcs even for 180° hairpin reversals (m = 2C = 4R).
        const sweepRad = Math.min(Math.PI, (trackDiffDeg * Math.PI) / 180);
        const cosQuarter = Math.max(0.7, Math.cos(sweepRad * 0.25));
        const hermiteMag = Math.min(
          2.05 * chordDist,
          chordDist / (cosQuarter * cosQuarter),
        );
        const h1Rad = (h1 * Math.PI) / 180;
        const h2Rad = (h2 * Math.PI) / 180;
        const t0x = Math.sin(h1Rad) * hermiteMag;
        const t0y = Math.cos(h1Rad) * hermiteMag;
        const t1x = Math.sin(h2Rad) * hermiteMag;
        const t1y = Math.cos(h2Rad) * hermiteMag;

        // 14-step Hermite arc (scales smoothly up to 30 steps for >84° single-gap reversals so deflection stays <= 8°)
        const steps = Math.max(
          HAIRPIN_SUBDIVISIONS,
          Math.min(30, Math.ceil(trackDiffDeg / 6)),
        );
        const t1 = finiteNum(p1.t) ?? 0;
        const t2 = finiteNum(p2.t) ?? t1;
        const pollTag = p1._rawPollIdx ?? i;

        for (let k = 1; k < steps; k += 1) {
          const u = k / steps;
          const u2 = u * u;
          const u3 = u2 * u;
          const h00 = 2 * u3 - 3 * u2 + 1;
          const h10 = u3 - 2 * u2 + u;
          const h01 = -2 * u3 + 3 * u2;
          const h11 = u3 - u2;
          const ex = h00 * x1 + h10 * t0x + h01 * x2 + h11 * t1x;
          const ey = h00 * y1 + h10 * t0y + h01 * y2 + h11 * t1y;
          const lat = Math.max(
            -89.999,
            Math.min(89.999, lat0 + ey / METERS_PER_DEG_LAT),
          );
          const lon = wrapLongitude180(uLon0 + ex / mPerDegLon);
          const altM = evaluatePchipInterval(
            cumDist[i],
            cumDist[i + 1],
            alts[i],
            alts[i + 1],
            altSlopes[i],
            altSlopes[i + 1],
            u,
          );
          const baroM = evaluatePchipInterval(
            cumDist[i],
            cumDist[i + 1],
            baroAlts[i],
            baroAlts[i + 1],
            baroSlopes[i],
            baroSlopes[i + 1],
            u,
          );
          const rAlt = Math.max(0, Math.round(altM * 10) / 10);
          const bAlt = Math.max(0, Math.round(baroM * 10) / 10);
          splined.push({
            t: Math.round((t1 + (t2 - t1) * u) * 10) / 10,
            lat: Math.round(lat * 1e6) / 1e6,
            lon: Math.round(lon * 1e6) / 1e6,
            altMeters: rAlt,
            renderAltM: rAlt,
            baroAltM: bAlt,
            ...(p1.altDatum === 'ellipsoidal' && p2.altDatum === 'ellipsoidal'
              ? { altDatum: 'ellipsoidal' }
              : {}),
            source: 'hairpin_hermite_spline',
            _rawPollIdx: pollTag,
          });
        }
      }
    }

    if (
      !emittedHairpin &&
      segTurnDeg >= turnMinDeflectionDeg &&
      segDists[i] >= 5 &&
      !alreadySmoothGap
    ) {
      subdividedTurnCount += 1;
      const baseSubCount = Math.max(
        minSubvertices,
        Math.min(maxSubvertices, Math.ceil(segTurnDeg / 4)),
      );
      const subCount =
        segTurnDeg > 48
          ? Math.max(baseSubCount, Math.min(18, Math.ceil(segTurnDeg / 3.2)))
          : baseSubCount;
      const lat0 = (p1.lat + p2.lat) * 0.5;
      const uLon0 = (uLons[i] + uLons[i + 1]) * 0.5;
      const cosLat0 = Math.max(1e-4, Math.cos((lat0 * Math.PI) / 180));
      const mPerDegLon = METERS_PER_DEG_LAT * cosLat0;

      const x1 = (uLons[i] - uLon0) * mPerDegLon;
      const y1 = (p1.lat - lat0) * METERS_PER_DEG_LAT;
      const x2 = (uLons[i + 1] - uLon0) * mPerDegLon;
      const y2 = (p2.lat - lat0) * METERS_PER_DEG_LAT;

      const x0 = i > 0 ? (uLons[i - 1] - uLon0) * mPerDegLon : 2 * x1 - x2;
      const y0 =
        i > 0 ? (basePts[i - 1].lat - lat0) * METERS_PER_DEG_LAT : 2 * y1 - y2;
      let x3;
      let y3;
      if (i + 2 < n) {
        x3 = (uLons[i + 2] - uLon0) * mPerDegLon;
        y3 = (basePts[i + 2].lat - lat0) * METERS_PER_DEG_LAT;
      } else if (
        meshPoint &&
        Number.isFinite(meshPoint.lat) &&
        Number.isFinite(meshPoint.lon) &&
        haversineMeters(p2.lat, p2.lon, meshPoint.lat, meshPoint.lon) >=
          anchorClearanceM
      ) {
        const meshULon = uLons[i + 1] + shortestDeltaLon(p2.lon, meshPoint.lon);
        x3 = (meshULon - uLon0) * mPerDegLon;
        y3 = (meshPoint.lat - lat0) * METERS_PER_DEG_LAT;
      } else {
        x3 = 2 * x2 - x1;
        y3 = 2 * y2 - y1;
      }

      const t1 = finiteNum(p1.t) ?? 0;
      const t2 = finiteNum(p2.t) ?? t1;
      const pollTag = p1._rawPollIdx ?? i;

      for (let k = 1; k <= subCount; k += 1) {
        const u = k / (subCount + 1);
        const xy = evalCentripetalCatmullRom2D(
          x0,
          y0,
          x1,
          y1,
          x2,
          y2,
          x3,
          y3,
          u,
        );
        const lat = Math.max(
          -89.999,
          Math.min(89.999, lat0 + xy.y / METERS_PER_DEG_LAT),
        );
        const lon = wrapLongitude180(uLon0 + xy.x / mPerDegLon);
        const altM = evaluatePchipInterval(
          cumDist[i],
          cumDist[i + 1],
          alts[i],
          alts[i + 1],
          altSlopes[i],
          altSlopes[i + 1],
          u,
        );
        const baroM = evaluatePchipInterval(
          cumDist[i],
          cumDist[i + 1],
          baroAlts[i],
          baroAlts[i + 1],
          baroSlopes[i],
          baroSlopes[i + 1],
          u,
        );
        const rAlt = Math.max(0, Math.round(altM * 10) / 10);
        const bAlt = Math.max(0, Math.round(baroM * 10) / 10);
        splined.push({
          t: Math.round((t1 + (t2 - t1) * u) * 10) / 10,
          lat: Math.round(lat * 1e6) / 1e6,
          lon: Math.round(lon * 1e6) / 1e6,
          altMeters: rAlt,
          renderAltM: rAlt,
          baroAltM: bAlt,
          ...(p1.altDatum === 'ellipsoidal' && p2.altDatum === 'ellipsoidal'
            ? { altDatum: 'ellipsoidal' }
            : {}),
          source: 'aerodynamic_spline',
          _rawPollIdx: pollTag,
        });
      }
    }
    splined.push({
      ...p2,
      altMeters: alts[i + 1],
      renderAltM: alts[i + 1],
      baroAltM: baroAlts[i + 1],
    });
  }

  // Step 4: Stage 3.0.8 Circuit-Loop-Safe Tail-Anchor Clearance Trimming (`OXJ` fix):
  // NEVER filter historical breadcrumbs by `dot(P_i - P_icon, u_heading) > 0`!
  // Apply tail-anchor clearance trimming ONLY to the final 1–2 poll fixes immediately
  // preceding `P_mesh` (`_rawPollIdx >= N - 2` where `dt <= 15s`, `distFromMesh < 1,200 m`,
  // and local segment deflection `< 25°`).
  const effMeshRaw =
    meshPoint &&
    Number.isFinite(meshPoint.lat) &&
    Number.isFinite(meshPoint.lon)
      ? meshPoint
      : splined[splined.length - 1];
  const effMesh = {
    ...effMeshRaw,
    altMeters: resolveVertexRenderAltM(effMeshRaw),
    renderAltM: resolveVertexRenderAltM(effMeshRaw),
    baroAltM: resolveVertexBaroAltM(effMeshRaw),
  };

  const effTrack = finiteNum(liveTrackDeg ?? effMesh?.heading);
  const effMeshT = finiteNum(effMesh.t ?? splined[splined.length - 1]?.t);
  const cosMesh = Math.cos((effMesh.lat * Math.PI) / 180);
  const mPerDegLonMesh = METERS_PER_DEG_LAT * Math.max(1e-4, cosMesh);
  const hasHdg = effTrack !== null;
  const hdgRad = hasHdg ? (effTrack * Math.PI) / 180 : 0;
  const uEast = hasHdg ? Math.sin(hdgRad) : 0;
  const uNorth = hasHdg ? Math.cos(hdgRad) : 0;

  let staticEnd = splined.length;
  let trimmedAnchorClearanceCount = 0;
  while (staticEnd > 1) {
    const cand = splined[staticEnd - 1];
    const pollIdx = Number.isInteger(cand._rawPollIdx) ? cand._rawPollIdx : 0;
    if (pollIdx < tailEligiblePollStart) break;

    const candT = finiteNum(cand.t);
    const dtFromMesh =
      effMeshT !== null && candT !== null ? effMeshT - candT : 0;
    if (dtFromMesh > TAIL_TRIM_MAX_DT_SEC) break;

    const distM = haversineMeters(cand.lat, cand.lon, effMesh.lat, effMesh.lon);
    if (distM >= TAIL_TRIM_MAX_DIST_M) break;

    let localDeflDeg = 0;
    if (staticEnd >= 2 && hasHdg) {
      const prevCand = splined[staticEnd - 2];
      const segD = haversineMeters(
        prevCand.lat,
        prevCand.lon,
        cand.lat,
        cand.lon,
      );
      if (segD >= 5) {
        localDeflDeg = angleDiffDeg(
          initialBearingDeg(prevCand, cand),
          effTrack,
        );
      }
    }

    const eastM = shortestDeltaLon(effMesh.lon, cand.lon) * mPerDegLonMesh;
    const northM = (cand.lat - effMesh.lat) * METERS_PER_DEG_LAT;
    const aheadOfNose =
      hasHdg &&
      localDeflDeg < TAIL_TRIM_MAX_DEFLECTION_DEG &&
      eastM * uEast + northM * uNorth > 0;
    const nearAnchor =
      distM < anchorClearanceM &&
      (!hasHdg || localDeflDeg < TAIL_TRIM_MAX_DEFLECTION_DEG || distM < 40);

    if (nearAnchor || aheadOfNose) {
      staticEnd -= 1;
      trimmedAnchorClearanceCount += 1;
    } else {
      break;
    }
  }

  // Strip internal `_fromSparseGap` and `_rawPollIdx` markers cleanly
  const stripInternal = (pt) => {
    if (!pt._fromSparseGap && pt._rawPollIdx === undefined) return pt;
    const copy = { ...pt };
    delete copy._fromSparseGap;
    delete copy._rawPollIdx;
    return copy;
  };
  const cleanSplined = splined.map(stripInternal);
  const staticPoints = cleanSplined.slice(0, staticEnd);
  const anchorPoint = staticPoints[staticPoints.length - 1] || cleanSplined[0];
  let anchorBearingDeg = null;
  for (let i = staticPoints.length - 2; i >= 0; i -= 1) {
    if (
      haversineMeters(
        staticPoints[i].lat,
        staticPoints[i].lon,
        anchorPoint.lat,
        anchorPoint.lon,
      ) >= 10
    ) {
      anchorBearingDeg = initialBearingDeg(staticPoints[i], anchorPoint);
      break;
    }
  }
  if (anchorBearingDeg === null) {
    anchorBearingDeg =
      resolveVertexTrackDeg(anchorPoint) ??
      (haversineMeters(
        anchorPoint.lat,
        anchorPoint.lon,
        effMesh.lat,
        effMesh.lon,
      ) >= 1
        ? initialBearingDeg(anchorPoint, effMesh)
        : effTrack);
  }

  const liveTailPoints =
    haversineMeters(
      anchorPoint.lat,
      anchorPoint.lon,
      effMesh.lat,
      effMesh.lon,
    ) >= 1
      ? computeAntiCuspHermiteTailVertices(anchorPoint, effMesh, {
          anchorBearingDeg,
          liveTrackDeg: effTrack,
        })
      : [];

  const combined =
    liveTailPoints.length >= 2
      ? [...staticPoints, ...liveTailPoints.slice(1)]
      : cleanSplined;

  return {
    points: combined,
    staticPoints,
    anchorPoint,
    anchorBearingDeg,
    meshPoint: effMesh,
    liveTailPoints,
    subdividedTurnCount,
    hairpinGuidedCount,
    sparseClimbGapCount: gapRes.sparseGapCount,
    trimmedAnchorClearanceCount,
    maxConsecutiveDeflectionDeg:
      Math.round(computeMaxSegmentDeflectionDeg(combined) * 100) / 100,
  };
}

/**
 * Determine 4-band altitude index (`0..3`) for a given altitude in meters:
 *  - Band 0 (`< 500 m`): `#ff5e57` coral
 *  - Band 1 (`500 – 1,500 m`): `#ffaa33` amber
 *  - Band 2 (`1,500 – 3,000 m`): `#ffd84d` gold
 *  - Band 3 (`> 3,000 m`): `#29e3ff` cyan
 */
export function altitudeBandIndexForMeters(altMeters) {
  const a = Number.isFinite(altMeters) ? altMeters : 0;
  if (a < 500) return 0;
  if (a < 1_500) return 1;
  if (a <= 3_000) return 2;
  return 3;
}

/**
 * Stage 3.0.7 / 3.0.8 — Barometric-Exact Altitude-Threshold Plane Splitting
 * (`500 m` / `1,500 m` / `3,000 m`) for 3D Color Ramps (`VOZ9393`, `MAS139`,
 * & `8PO` mountain-descent fix):
 *  - Decouples `baroAltM` (`baroAltFt * 0.3048`) from `renderAltM` (3D
 *    mesh-welded ellipsoid height) on every vertex.
 *  - Evaluates and splits all 4 altitude color bands **exclusively by `baroAltM`**
 *    at `500 m` (`#ff5e57`), `1,500 m` (`#ffaa33`), and `3,000 m` (`#ffd84d`
 *    below, `#29e3ff` above), interpolating BOTH `baroAltM` and `renderAltM`
 *    together at every crossed `baroAltM` threshold (`t = (th - baroA) / (baroB - baroA)`).
 *  - Antimeridian-safe longitude interpolation across `±180°`.
 */
export function splitTrackByAltitudeBands(
  points = [],
  {
    altitudeOffsetM = 0,
    altitudeScale = 1,
    thresholds = ALTITUDE_BAND_THRESHOLDS_M,
    colors = ALTITUDE_BAND_COLORS,
  } = {},
) {
  const offset = Number.isFinite(altitudeOffsetM) ? altitudeOffsetM : 0;
  const scale =
    Number.isFinite(altitudeScale) && altitudeScale > 0 ? altitudeScale : 1;
  const pts = [];
  for (let i = 0; i < (Array.isArray(points) ? points.length : 0); i += 1) {
    const p = points[i];
    if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) continue;
    const explicitBaroM =
      finiteNum(p.baroAltM) ??
      (finiteNum(p.baroAltFt) !== null
        ? finiteNum(p.baroAltFt) * 0.3048
        : finiteNum(p.altFt) !== null
          ? finiteNum(p.altFt) * 0.3048
          : null);
    const rawAlt = Math.max(
      0,
      finiteNum(p.renderAltM ?? p.altMeters ?? p.alt) ?? explicitBaroM ?? 0,
    );
    const alreadyEllipsoidal =
      p.renderAltM !== undefined ||
      p.altDatum === 'ellipsoidal' ||
      p.source === 'rendered_icon_lock' ||
      p.source === 'live_hermite_tail' ||
      p.source === 'runway_climb_ramp';
    const renderAltM =
      p.onGround === true || alreadyEllipsoidal
        ? rawAlt
        : Math.max(0, rawAlt * scale + offset);
    const baroAltM =
      p.onGround === true
        ? 0
        : explicitBaroM !== null
          ? Math.max(0, explicitBaroM)
          : Math.max(
              0,
              finiteNum(p.altMeters ?? p.alt) !== null
                ? alreadyEllipsoidal
                  ? finiteNum(p.altMeters ?? p.alt)
                  : renderAltM
                : renderAltM,
            );
    pts.push({
      t: finiteNum(p.t) ?? 0,
      lat: p.lat,
      lon: wrapLongitude180(p.lon),
      altMeters: renderAltM,
      alt: renderAltM,
      renderAltM,
      baroAltM,
      rawAlt: baroAltM,
    });
  }
  if (pts.length < 2) {
    return { points: pts, bands: [], insertedBoundaryCount: 0 };
  }

  // Insert exact boundary vertices at every strictly crossed `baroAltM` threshold in traversal order
  const splitPts = [pts[0]];
  let insertedBoundaryCount = 0;
  for (let i = 1; i < pts.length; i += 1) {
    const a = pts[i - 1];
    const b = pts[i];
    const baroA = a.baroAltM;
    const baroB = b.baroAltM;
    const dBaro = baroB - baroA;
    if (Math.abs(dBaro) > 1e-6) {
      const crossed = [];
      if (dBaro > 0) {
        for (let k = 0; k < thresholds.length; k += 1) {
          const th = thresholds[k];
          if (baroA < th && th < baroB) crossed.push(th);
        }
      } else {
        for (let k = thresholds.length - 1; k >= 0; k -= 1) {
          const th = thresholds[k];
          if (baroB < th && th < baroA) crossed.push(th);
        }
      }
      const dLon = shortestDeltaLon(a.lon, b.lon);
      for (let c = 0; c < crossed.length; c += 1) {
        const th = crossed[c];
        const frac = Math.max(0, Math.min(1, (th - baroA) / dBaro));
        const interpRenderM =
          a.renderAltM + (b.renderAltM - a.renderAltM) * frac;
        const bnd = {
          t: Math.round((a.t + (b.t - a.t) * frac) * 10) / 10,
          lat: a.lat + (b.lat - a.lat) * frac,
          lon: wrapLongitude180(a.lon + dLon * frac),
          altMeters: interpRenderM,
          alt: interpRenderM,
          renderAltM: interpRenderM,
          baroAltM: th,
          rawAlt: th,
          isBandBoundary: true,
        };
        splitPts.push(bnd);
        insertedBoundaryCount += 1;
      }
    }
    splitPts.push(b);
  }

  // Group sub-segments by midpoint `baroAltM` band, sharing exact boundary vertices
  const bands = [];
  let curBand = -1;
  let curPts = [];
  for (let i = 1; i < splitPts.length; i += 1) {
    const prev = splitPts[i - 1];
    const next = splitPts[i];
    const midBaro = (prev.baroAltM + next.baroAltM) * 0.5;
    const segBand = altitudeBandIndexForMeters(midBaro);
    if (curBand === -1) {
      curBand = segBand;
      curPts = [prev, next];
    } else if (segBand === curBand) {
      curPts.push(next);
    } else {
      bands.push({
        band: curBand,
        color: colors[curBand] || '#29e3ff',
        points: curPts,
      });
      curBand = segBand;
      curPts = [prev, next];
    }
  }
  if (curPts.length >= 2) {
    bands.push({
      band: curBand,
      color: colors[curBand] || '#29e3ff',
      points: curPts,
    });
  }

  return {
    points: splitPts,
    bands,
    insertedBoundaryCount,
  };
}

/**
 * Convert WGS84 geodetic coordinates `(latDeg, lonDeg, heightM)` into ECEF `{ x, y, z }`
 * meters using pure math (no Cesium import outside the render bridge).
 */
export function geodeticToWgs84Ecef(latDeg, lonDeg, heightM = 0) {
  const lat = (latDeg * Math.PI) / 180;
  const lon = (lonDeg * Math.PI) / 180;
  const sinLat = Math.sin(lat);
  const cosLat = Math.cos(lat);
  const sinLon = Math.sin(lon);
  const cosLon = Math.cos(lon);
  const a = WGS84_SEMI_MAJOR_M;
  const b = WGS84_SEMI_MINOR_M;
  const e2 = 1 - (b * b) / (a * a);
  const n = a / Math.sqrt(Math.max(1e-12, 1 - e2 * sinLat * sinLat));
  const h = Number.isFinite(heightM) ? heightM : 0;
  return {
    x: (n + h) * cosLat * cosLon,
    y: (n + h) * cosLat * sinLon,
    z: (n * (1 - e2) + h) * sinLat,
  };
}

/**
 * Stage 3.0.7 — Zero-Allocation Analytical WGS84 Ellipsoid Horizon Occlusion Gate:
 * Maps camera ECEF `cameraEcef` and surface/target ECEF `targetEcef` into
 * scaled WGS84 unit-sphere space and tests ray-segment intersection with the
 * unit sphere. Returns `true` when `targetEcef` lies behind Earth's horizon
 * limb (`SIN DEP`, `KUL DEP`, `LAX DEP` from local AU camera) and `false` when
 * visible above Earth's limb (`ADL DEP`, `MEL DEP`). Performs 0 heap allocations.
 */
export function isWgs84EllipsoidOccluded(cameraEcef, targetEcef) {
  if (!cameraEcef || !targetEcef) return false;
  const cx = cameraEcef.x * INV_WGS84_A;
  const cy = cameraEcef.y * INV_WGS84_A;
  const cz = cameraEcef.z * INV_WGS84_B;
  const px = targetEcef.x * INV_WGS84_A;
  const py = targetEcef.y * INV_WGS84_A;
  const pz = targetEcef.z * INV_WGS84_B;
  if (
    !Number.isFinite(cx) ||
    !Number.isFinite(cy) ||
    !Number.isFinite(cz) ||
    !Number.isFinite(px) ||
    !Number.isFinite(py) ||
    !Number.isFinite(pz)
  ) {
    return false;
  }
  const cSq = cx * cx + cy * cy + cz * cz;
  const pSq = px * px + py * py + pz * pz;
  const cDotP = cx * px + cy * py + cz * pz;
  if (cSq <= 1.0) {
    return cDotP < 1.0;
  }
  if (cDotP >= 1.0) {
    return false;
  }
  const vx = px - cx;
  const vy = py - cy;
  const vz = pz - cz;
  const vSq = vx * vx + vy * vy + vz * vz;
  if (vSq <= 1e-18) return false;
  const t = -(cx * vx + cy * vy + cz * vz) / vSq;
  if (t <= 0) return false;
  if (t >= 1) return pSq < 1.0 - 1e-9;
  const mx = cx + t * vx;
  const my = cy + t * vy;
  const mz = cz + t * vz;
  return mx * mx + my * my + mz * mz < 1.0 - 1e-9;
}

/**
 * Stage 3.1 Gate 1C — Closed-Form WGS84 Globe-Silhouette Ray Clipping (`QFA941`,
 * `CSN3052`, `RCH1802`):
 * Maps camera ECEF `C` and elevated vertex ECEF `P` into `0.9995`-scaled WGS84
 * unit-sphere coordinates (`x~ = x / (0.9995*a)`, `y~ = y / (0.9995*a)`,
 * `z~ = z / (0.9995*b)`) and evaluates ray `R~(t) = C~ + t * (P~ - C~)`:
 *   `A = D~ . D~`, `B = 2 * (C~ . D~)`, `C0 = C~ . C~ - 1`, `Delta = B^2 - 4 A C0`.
 * A vertex is visible ONLY when `Delta >= 0 && B < 0 && (-B - sqrt(Delta)) / (2 A) >= 1.0`,
 * guaranteeing vertices neither bleed through Earth's far side nor float in black
 * starry sky above the horizon limb. Performs 0 heap allocations.
 */
export function isVertexVisibleOnWgs84Silhouette(
  cameraEcef,
  vertexEcef,
  { scale = WGS84_SILHOUETTE_SCALE } = {},
) {
  if (!cameraEcef || !vertexEcef) return true;
  const invA =
    scale === WGS84_SILHOUETTE_SCALE
      ? INV_WGS84_SILHOUETTE_A
      : 1 / (scale * WGS84_SEMI_MAJOR_M);
  const invB =
    scale === WGS84_SILHOUETTE_SCALE
      ? INV_WGS84_SILHOUETTE_B
      : 1 / (scale * WGS84_SEMI_MINOR_M);
  const cx = cameraEcef.x * invA;
  const cy = cameraEcef.y * invA;
  const cz = cameraEcef.z * invB;
  const px = vertexEcef.x * invA;
  const py = vertexEcef.y * invA;
  const pz = vertexEcef.z * invB;
  if (
    !Number.isFinite(cx) ||
    !Number.isFinite(cy) ||
    !Number.isFinite(cz) ||
    !Number.isFinite(px) ||
    !Number.isFinite(py) ||
    !Number.isFinite(pz)
  ) {
    return true;
  }
  const dx = px - cx;
  const dy = py - cy;
  const dz = pz - cz;
  const A = dx * dx + dy * dy + dz * dz;
  if (A <= 1e-18) return true;
  const B = 2 * (cx * dx + cy * dy + cz * dz);
  const C0 = cx * cx + cy * cy + cz * cz - 1;
  const delta = B * B - 4 * A * C0;
  if (delta < 0 || B >= 0) return false;
  const t1 = (-B - Math.sqrt(delta)) / (2 * A);
  return t1 >= 1.0;
}

/**
 * Filter/clip elevated (`> 1,200 m`) vertices against the closed-form WGS84
 * globe-silhouette ray test so distant high-altitude trail and origin-arc
 * vertices never float in starry sky above the horizon limb or bleed through Earth.
 */
export function clipElevatedVerticesToWgs84Silhouette(
  vertices = [],
  cameraEcef = null,
  { minAltM = SILHOUETTE_CLIP_MIN_ALT_M, scale = WGS84_SILHOUETTE_SCALE } = {},
) {
  if (!Array.isArray(vertices) || vertices.length === 0) {
    return { visibleVertices: [], clippedCount: 0, limbClipped: false };
  }
  if (!cameraEcef) {
    return {
      visibleVertices: vertices.slice(),
      clippedCount: 0,
      limbClipped: false,
    };
  }
  const visibleVertices = [];
  let clippedCount = 0;
  for (let i = 0; i < vertices.length; i += 1) {
    const v = vertices[i];
    if (!v || !Number.isFinite(v.lat) || !Number.isFinite(v.lon)) continue;
    const altM = resolveVertexRenderAltM(v);
    const ecef = geodeticToWgs84Ecef(v.lat, v.lon, altM);
    const ok =
      altM > minAltM
        ? isVertexVisibleOnWgs84Silhouette(cameraEcef, ecef, { scale })
        : !isWgs84EllipsoidOccluded(cameraEcef, ecef);
    if (ok) {
      visibleVertices.push(v);
    } else {
      clippedCount += 1;
    }
  }
  return {
    visibleVertices,
    clippedCount,
    limbClipped: clippedCount > 0,
  };
}

/**
 * Stage 3.1 Gate 1C — Viewport Horizontal & Top-Left Toast Clamps (`VGA DEP`, `DUKE50`):
 *  - Clamps `DEP` / `TAKEOFF` pill screen X horizontally within
 *    `[Math.ceil(pillHalfW + 12), viewportWidth - Math.ceil(pillHalfW + 12)]`.
 *  - Hides the pill cleanly when `screenY < 104 px` OR when overlapping active
 *    top-left status/toast banners (`screenY < 235 px && screenX < 320 px`).
 */
export function computeClampedTrailPillScreenPos({
  screenX,
  screenY,
  pillWidthPx = 76,
  viewportWidth = 1440,
  minTopY = 104,
  toastMaxY = 235,
  toastMaxX = 320,
  edgeMarginPx = 12,
  activeTopLeftToast = true,
} = {}) {
  if (!Number.isFinite(screenX) || !Number.isFinite(screenY)) {
    return {
      visible: false,
      hiddenByTopHud: false,
      hiddenByToast: false,
      clampedX: NaN,
      clampedY: NaN,
      pixelOffsetAdjustX: 0,
    };
  }
  const hiddenByTopHud = screenY < minTopY;
  const hiddenByToast = Boolean(
    activeTopLeftToast && screenY < toastMaxY && screenX < toastMaxX,
  );
  if (hiddenByTopHud || hiddenByToast) {
    return {
      visible: false,
      hiddenByTopHud,
      hiddenByToast,
      clampedX: screenX,
      clampedY: screenY,
      pixelOffsetAdjustX: 0,
    };
  }
  const pillHalfW = Math.max(8, (Number(pillWidthPx) || 76) * 0.5);
  const pad = Math.ceil(pillHalfW + edgeMarginPx);
  const vpW = Math.max(pad * 2, Number(viewportWidth) || 1440);
  const minX = pad;
  const maxX = Math.max(minX, vpW - pad);
  const clampedX = Math.max(minX, Math.min(maxX, screenX));
  return {
    visible: true,
    hiddenByTopHud: false,
    hiddenByToast: false,
    clampedX,
    clampedY: screenY,
    pixelOffsetAdjustX: Math.round((clampedX - screenX) * 10) / 10,
    horizontallyClamped: Math.abs(clampedX - screenX) > 0.5,
  };
}

/**
 * Stage 3.0.8 — Surface-Subpoint `EllipsoidalOccluder` Geodesic-Shell Origin Arc
 * (`JST185` `PER -> CHC` FL350 horizon sky-hook fix):
 *  - Samples `<ORIGIN> DEP` great-circle arcs at `<= 20 km` geodesic steps (up to
 *    `192` vertices, minimum `25` vertices) using unit-sphere SLERP.
 *  - Applies a smooth `150 km` initial climb profile onto a constant-altitude WGS84
 *    geodesic shell to `P_0`.
 *  - Clips far-side arc vertices by testing each vertex's **sea-level surface
 *    subpoint `(lon, lat, 0)`** against `isWgs84EllipsoidOccluded(cameraEcef, ...)`
 *    and bisection-interpolates the exact sea-level horizon-limb termination vertex
 *    so origin arcs sweep smoothly to Earth's visible limb with 0 sky-triangle hooks.
 */
export function buildSurfaceClippedOriginArc({
  fromLat,
  fromLon,
  fromAltM = 0,
  toLat,
  toLon,
  toAltM = 0,
  cameraEcef = null,
  maxStepKm = ORIGIN_ARC_MAX_STEP_KM,
  maxVertices = ORIGIN_ARC_MAX_VERTICES,
  climbDistKm = ORIGIN_ARC_CLIMB_DIST_KM,
} = {}) {
  if (
    !Number.isFinite(fromLat) ||
    !Number.isFinite(fromLon) ||
    !Number.isFinite(toLat) ||
    !Number.isFinite(toLon)
  ) {
    return {
      fullVertices: [],
      visibleVertices: [],
      clippedCount: 0,
      limbVertex: null,
      totalDistKm: 0,
      stepKm: 0,
    };
  }
  const totalDistKm = haversineMeters(fromLat, fromLon, toLat, toLon) / 1000;
  const clampedMaxVerts = Math.max(
    25,
    Math.min(ORIGIN_ARC_MAX_VERTICES, maxVertices),
  );
  const steps = Math.max(
    24,
    Math.min(
      clampedMaxVerts - 1,
      Math.ceil(totalDistKm / Math.max(1, maxStepKm)),
    ),
  );
  const toRad = Math.PI / 180;
  const toDeg = 180 / Math.PI;
  const lat1 = fromLat * toRad;
  const lon1 = fromLon * toRad;
  const lat2 = toLat * toRad;
  const lon2 = toLon * toRad;
  const x1 = Math.cos(lat1) * Math.cos(lon1);
  const y1 = Math.cos(lat1) * Math.sin(lon1);
  const z1 = Math.sin(lat1);
  const x2 = Math.cos(lat2) * Math.cos(lon2);
  const y2 = Math.cos(lat2) * Math.sin(lon2);
  const z2 = Math.sin(lat2);
  const dot = Math.max(-1, Math.min(1, x1 * x2 + y1 * y2 + z1 * z2));
  const omega = Math.acos(dot);
  const sinOmega = Math.sin(omega);
  const effFromAltM = Math.max(0, Number.isFinite(fromAltM) ? fromAltM : 0);
  const effToAltM = Math.max(0, Number.isFinite(toAltM) ? toAltM : 0);
  const effClimbKm = Math.min(
    Math.max(1, climbDistKm),
    Math.max(1, totalDistKm),
  );

  const sampleAt = (u) => {
    const cu = Math.max(0, Math.min(1, u));
    let latDeg;
    let lonDeg;
    if (sinOmega < 1e-6) {
      latDeg = fromLat + (toLat - fromLat) * cu;
      lonDeg = wrapLongitude180(
        fromLon + shortestDeltaLon(fromLon, toLon) * cu,
      );
    } else {
      const w1 = Math.sin((1 - cu) * omega) / sinOmega;
      const w2 = Math.sin(cu * omega) / sinOmega;
      const x = w1 * x1 + w2 * x2;
      const y = w1 * y1 + w2 * y2;
      const z = w1 * z1 + w2 * z2;
      latDeg = Math.atan2(z, Math.hypot(x, y)) * toDeg;
      lonDeg = Math.atan2(y, x) * toDeg;
    }
    const distKm = cu * totalDistKm;
    const climbU = Math.min(1, distKm / effClimbKm);
    const climbFrac = 1 - Math.pow(1 - climbU, 1.85);
    const altM = effFromAltM + (effToAltM - effFromAltM) * climbFrac;
    return {
      u: cu,
      lat: latDeg,
      lon: wrapLongitude180(lonDeg),
      altMeters: altM,
      renderAltM: altM,
      baroAltM: altM,
    };
  };

  const fullVertices = new Array(steps + 1);
  for (let i = 0; i <= steps; i += 1) {
    fullVertices[i] = sampleAt(i / steps);
  }

  if (!cameraEcef) {
    return {
      fullVertices,
      visibleVertices: fullVertices.slice(),
      clippedCount: 0,
      limbVertex: null,
      totalDistKm: Math.round(totalDistKm * 10) / 10,
      stepKm: Math.round((totalDistKm / steps) * 100) / 100,
    };
  }

  const isSurfaceOccluded = (pt) => {
    if (
      isWgs84EllipsoidOccluded(
        cameraEcef,
        geodeticToWgs84Ecef(pt.lat, pt.lon, 0),
      )
    ) {
      return true;
    }
    const altM = resolveVertexRenderAltM(pt);
    if (altM > SILHOUETTE_CLIP_MIN_ALT_M) {
      return !isVertexVisibleOnWgs84Silhouette(
        cameraEcef,
        geodeticToWgs84Ecef(pt.lat, pt.lon, altM),
      );
    }
    return false;
  };

  // Walk backward from visible aircraft end (`steps`) toward origin (`0`) so
  // any far-side origin behind Earth's sea-level limb clips cleanly at the limb.
  const occludedFlags = new Array(fullVertices.length);
  for (let i = 0; i < fullVertices.length; i += 1) {
    occludedFlags[i] = isSurfaceOccluded(fullVertices[i]);
  }

  if (!occludedFlags[0] && !occludedFlags[fullVertices.length - 1]) {
    // Check if any middle segment dips below horizon (rare grazing case)
    const anyOcc = occludedFlags.some(Boolean);
    if (!anyOcc) {
      return {
        fullVertices,
        visibleVertices: fullVertices.slice(),
        clippedCount: 0,
        limbVertex: null,
        totalDistKm: Math.round(totalDistKm * 10) / 10,
        stepKm: Math.round((totalDistKm / steps) * 100) / 100,
      };
    }
  }

  // Locate contiguous visible tail terminating at the aircraft end
  let lastVisible = fullVertices.length - 1;
  while (lastVisible >= 0 && occludedFlags[lastVisible]) {
    lastVisible -= 1;
  }
  if (lastVisible < 0) {
    return {
      fullVertices,
      visibleVertices: [],
      clippedCount: fullVertices.length,
      limbVertex: null,
      totalDistKm: Math.round(totalDistKm * 10) / 10,
      stepKm: Math.round((totalDistKm / steps) * 100) / 100,
    };
  }
  let firstVisible = lastVisible;
  while (firstVisible > 0 && !occludedFlags[firstVisible - 1]) {
    firstVisible -= 1;
  }

  const visibleVertices = [];
  let limbVertex = null;
  if (firstVisible > 0 && occludedFlags[firstVisible - 1]) {
    // Bisect sea-level surface horizon crossing between occluded (firstVisible - 1) and visible (firstVisible)
    let lo = fullVertices[firstVisible - 1].u;
    let hi = fullVertices[firstVisible].u;
    for (let iter = 0; iter < 12; iter += 1) {
      const mid = (lo + hi) * 0.5;
      if (isSurfaceOccluded(sampleAt(mid))) {
        lo = mid;
      } else {
        hi = mid;
      }
    }
    limbVertex = { ...sampleAt(hi), isHorizonLimb: true };
    visibleVertices.push(limbVertex);
  }
  for (let i = firstVisible; i <= lastVisible; i += 1) {
    visibleVertices.push(fullVertices[i]);
  }
  if (lastVisible < fullVertices.length - 1 && occludedFlags[lastVisible + 1]) {
    let lo = fullVertices[lastVisible].u;
    let hi = fullVertices[lastVisible + 1].u;
    for (let iter = 0; iter < 12; iter += 1) {
      const mid = (lo + hi) * 0.5;
      if (isSurfaceOccluded(sampleAt(mid))) {
        hi = mid;
      } else {
        lo = mid;
      }
    }
    const endLimb = { ...sampleAt(lo), isHorizonLimb: true };
    if (!limbVertex) limbVertex = endLimb;
    visibleVertices.push(endLimb);
  }

  const clippedCount = Math.max(
    0,
    firstVisible + (fullVertices.length - 1 - lastVisible),
  );
  return {
    fullVertices,
    visibleVertices,
    clippedCount,
    limbVertex,
    totalDistKm: Math.round(totalDistKm * 10) / 10,
    stepKm: Math.round((totalDistKm / steps) * 100) / 100,
  };
}

/**
 * Stage 3.0.8 — Curved 4-Band 3D TMA SID Runway Climb Ramp (`TGW59` `MEL -> SIN` fix):
 * When a validated departure's earliest airborne fix `P_0` is within `<= 45 km` of
 * `ORIGIN` and `P_0.baroAltFt <= 18,000 ft`, builds a smooth local-meter cubic Hermite
 * climb ramp from `ORIGIN` (`baroAltM = 0`, `renderAltM = 0`, `onGround: true`) into `P_0`
 * so `splitTrackByAltitudeBands` renders all crossed coral -> amber -> gold -> cyan bands
 * and displays `<ORIGIN> DEP` cleanly at the runway.
 */
export function buildRunwayClimbRamp(
  originAirport,
  firstFix,
  {
    nextFix = null,
    steps = RUNWAY_RAMP_SUBDIVISIONS,
    maxDistKm = RUNWAY_RAMP_MAX_DIST_KM,
    maxAltFt = RUNWAY_RAMP_MAX_ALT_FT,
  } = {},
) {
  if (
    !originAirport ||
    !firstFix ||
    !Number.isFinite(originAirport.lat) ||
    !Number.isFinite(originAirport.lon) ||
    !Number.isFinite(firstFix.lat) ||
    !Number.isFinite(firstFix.lon)
  ) {
    return null;
  }
  const distM = haversineMeters(
    originAirport.lat,
    originAirport.lon,
    firstFix.lat,
    firstFix.lon,
  );
  const distKm = distM / 1000;
  const p0BaroM = resolveVertexBaroAltM(firstFix);
  const p0RenderM = resolveVertexRenderAltM(firstFix);
  const p0BaroFt = p0BaroM * FEET_PER_METER;
  if (distKm < 0.5 || distKm > maxDistKm || p0BaroFt > maxAltFt) {
    return null;
  }

  const refLat = (originAirport.lat + firstFix.lat) * 0.5;
  const cosRef = Math.cos((refLat * Math.PI) / 180);
  const mPerDegLon = METERS_PER_DEG_LAT * Math.max(1e-4, cosRef);
  const dxM = shortestDeltaLon(originAirport.lon, firstFix.lon) * mPerDegLon;
  const dyM = (firstFix.lat - originAirport.lat) * METERS_PER_DEG_LAT;
  const chordM = Math.hypot(dxM, dyM);
  if (chordM < 50) return null;

  const chordBrg = initialBearingDeg(originAirport, firstFix);
  let arrivalBrg = resolveVertexTrackDeg(firstFix);
  if (
    arrivalBrg === null &&
    nextFix &&
    Number.isFinite(nextFix.lat) &&
    Number.isFinite(nextFix.lon) &&
    haversineMeters(firstFix.lat, firstFix.lon, nextFix.lat, nextFix.lon) >= 200
  ) {
    arrivalBrg = initialBearingDeg(firstFix, nextFix);
  }
  if (arrivalBrg === null) arrivalBrg = chordBrg;

  // Smooth departure tangent from runway transitioning into arrival track at P_0
  const turnDelta = angleDiffDeg(chordBrg, arrivalBrg);
  const departBrg = turnDelta <= 45 ? chordBrg : chordBrg;
  const depRad = (departBrg * Math.PI) / 180;
  const arrRad = (arrivalBrg * Math.PI) / 180;
  const tangentMag = chordM * (turnDelta > 35 ? 0.58 : 0.45);
  const t0x = Math.sin(depRad) * tangentMag;
  const t0y = Math.cos(depRad) * tangentMag;
  const t1x = Math.sin(arrRad) * tangentMag;
  const t1y = Math.cos(arrRad) * tangentMag;

  const effSteps = Math.max(6, Math.min(24, Math.round(steps)));
  const p0T = finiteNum(firstFix.t) ?? Math.floor(Date.now() / 1000);
  const estClimbSec = Math.max(60, Math.round(distM / 115)); // ~220 kt avg climb speed
  const depT = p0T - estClimbSec;
  const rampPoints = [];
  for (let s = 0; s <= effSteps; s += 1) {
    const u = s / effSteps;
    const u2 = u * u;
    const u3 = u2 * u;
    const h00 = 2 * u3 - 3 * u2 + 1;
    const h10 = u3 - 2 * u2 + u;
    const h01 = -2 * u3 + 3 * u2;
    const h11 = u3 - u2;
    const mx = h00 * 0 + h10 * t0x + h01 * dxM + h11 * t1x;
    const my = h00 * 0 + h10 * t0y + h01 * dyM + h11 * t1y;
    const climbCurve = Math.pow(u, 0.92);
    const baroAltM = Math.max(0, p0BaroM * climbCurve);
    const renderAltM = Math.max(0, p0RenderM * climbCurve);
    rampPoints.push({
      t: Math.round((depT + estClimbSec * u) * 10) / 10,
      lat: originAirport.lat + my / METERS_PER_DEG_LAT,
      lon: wrapLongitude180(originAirport.lon + mx / mPerDegLon),
      altMeters: renderAltM,
      renderAltM,
      baroAltM,
      ...(s === 0 ? { onGround: true } : {}),
      source: 'runway_climb_ramp',
    });
  }
  const depCode =
    originAirport.iata || originAirport.icao || originAirport.code || 'DEP';
  return {
    points: rampPoints,
    originMarker: {
      code: depCode,
      name: originAirport.name || depCode,
      lat: originAirport.lat,
      lon: originAirport.lon,
      label: `${depCode} DEP`, // i18n-ignore: aviation departure code
    },
    distanceKm: Math.round(distKm * 10) / 10,
  };
}

/**
 * Stage 3.0.8 — Hide intermediate pickup dot `P_0` whenever its screen distance
 * from the rendered aircraft icon is `< 18 px` OR ground distance `< 2.5 km`
 * (`VOZ684` fix).
 */
export function shouldHidePickupDot(distMeters = NaN, screenDistPx = NaN) {
  if (Number.isFinite(distMeters) && distMeters < PICKUP_DOT_HIDE_METERS) {
    return true;
  }
  if (Number.isFinite(screenDistPx) && screenDistPx < PICKUP_DOT_HIDE_PX) {
    return true;
  }
  return false;
}

/**
 * Stage 3.0.8 / 3.1 Gate 1B — AIS 6-bit vessel name & destination sanitizer
 * (`SUSANI???0` -> `SUSANI`, `MEL\uFFFDGEX` -> `MEL GEX`):
 * Strips/replaces `\uFFFD` replacement diamonds, C0/C1 control artifacts,
 * trailing `@` padding, and corrupt `???` transponder decode tails.
 */
export function sanitizeClientVesselName(rawName) {
  if (rawName === null || rawName === undefined) return '';
  return String(rawName)
    .replace(/\s*<(?:=|-)?\s*>\s*/g, ' ↔ ')
    .replace(/[\uFFFD\x00-\x1F\x7F-\x9F]+/g, ' ')
    .replace(/@+$/g, '')
    .replace(/\s*\?{2,}[0-9@?]*$/g, '')
    .replace(/\?{2,}/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export const sanitizeClientAisText = sanitizeClientVesselName;

/**
 * Stage 3.0.8 — Unclipped Top-Right Vessel Card Header Status Formatter:
 *  - Unconditionally refuses `ANCHORED` / `ATON` whenever `speedKt > 2.2 kt`.
 *  - Underway & `POS` age `> 30m` (`V GAS OHIO` `15.3 kt`, `11h` old): `STALE · 11h`.
 *  - Anchored & `POS` age `<= 30m` (`NORD MIYABI`, `CSK VALIANT`): `ANCHORED`.
 *  - Anchored & `POS` age `> 30m` (`NIKOLAOS A`, `POAVOSA WISDOM`): `ANCHORED · Xh`.
 */
export function formatVesselCardHeaderStatus({
  isAton = false,
  isAnchored = false,
  isStationaryBeacon = false,
  speedKt = null,
  posEpochSec = null,
  nowSec = Math.floor(Date.now() / 1000),
  stalePill = '',
} = {}) {
  const spd = finiteNum(speedKt);
  const physicalUnderway = spd !== null && spd > ANCHOR_HARD_SPEED_GUARD_KT;
  const effAton = Boolean(isAton) && !physicalUnderway && spd !== null;
  if (effAton) return 'NAVIGATION AID (ATON)';

  let ageTag = '';
  const rawPos = finiteNum(posEpochSec);
  if (rawPos !== null) {
    const pos =
      rawPos > 10_000_000_000 ? Math.floor(rawPos / 1000) : Math.floor(rawPos);
    const ageSec = Math.floor(nowSec) - pos;
    if (ageSec > STALE_POS_THRESHOLD_SEC) {
      ageTag =
        ageSec >= 3_600
          ? `${Math.floor(ageSec / 3_600)}h`
          : `${Math.max(30, Math.floor(ageSec / 60))}m`;
    }
  } else if (typeof stalePill === 'string' && stalePill.trim()) {
    const m = stalePill.trim().match(/^STALE\s*·\s*(.+)$/i);
    if (m) ageTag = m[1].trim();
  }

  const effAnchored = Boolean(isAnchored) && !physicalUnderway && spd !== null;
  if (effAnchored) {
    const base = isStationaryBeacon ? 'STATIONARY' : 'ANCHORED';
    return ageTag ? `${base} · ${ageTag}` : base;
  }
  if (ageTag) return `STALE · ${ageTag}`;
  return '';
}

/**
 * Stage 3.0.9 — Placeholder `00000` / `N/A` / `NONE` / `NULL` / `???` callsign
 * fallback: resolves to aircraft registration/serial (e.g. `22-14545`) or
 * uppercase `ICAO24` whenever raw callsign is a transponder placeholder.
 */
export function sanitizeAircraftDisplayCallsign(
  rawCallsign,
  { registration = '', icao24 = '' } = {},
) {
  const clean = String(rawCallsign || '')
    .trim()
    .toUpperCase();
  if (clean && !PLACEHOLDER_CALLSIGN_RE.test(clean)) {
    return clean;
  }
  const cleanReg = String(registration || '')
    .trim()
    .toUpperCase();
  if (cleanReg && !PLACEHOLDER_CALLSIGN_RE.test(cleanReg)) {
    return cleanReg;
  }
  const cleanHex = String(icao24 || '')
    .trim()
    .toUpperCase();
  return cleanHex || '';
}

const CLIENT_CARRIER_ALIAS_MAP = Object.freeze({
  QLK: Object.freeze(['QFA', 'NWK']),
  QFA: Object.freeze(['QLK', 'NWK', 'JTE']),
  NWK: Object.freeze(['QFA', 'QLK']),
  JTE: Object.freeze(['QFA', 'QLK']),
  VOZ: Object.freeze(['VARA']),
  VARA: Object.freeze(['VOZ']),
  RXA: Object.freeze(['ZL']),
  ZL: Object.freeze(['RXA']),
});

/**
 * Stage 3.0.7 / 3.1 Gate 1A — Expand bidirectional regional subsidiary,
 * leading-zero, and Oceania `VH-` GA registration aliases for browser route
 * lookup fallback (strictly gated through the 3-invariant kinematic validator):
 *  - `QLK#### <-> QFA####`, `VOZ <-> VARA`, `JTE`, `NWK`, `RXA <-> ZL`
 *  - Leading-zero flight numbers (`VOZ092 -> VOZ92`, `QLK0154 -> QFA154`)
 *  - 3-letter AU `VH-` GA suffixes inside Oceania (`lon 105..180, lat -50..-8`, e.g. `UZY -> VH-UZY`)
 */
export function expandClientCallsignAliases(
  rawCallsign,
  { lat = null, lon = null, registration = '' } = {},
) {
  const rawUpper = String(rawCallsign || '')
    .trim()
    .toUpperCase();
  const clean = rawUpper.replace(/[^A-Z0-9]/g, '');
  if (!clean || PLACEHOLDER_CALLSIGN_RE.test(clean)) return [];
  const aliases = [];
  const addAlias = (cand) => {
    const token = String(cand || '')
      .trim()
      .toUpperCase();
    if (
      token &&
      token !== clean &&
      token !== rawUpper &&
      !aliases.includes(token)
    ) {
      aliases.push(token);
    }
  };
  const leadZeroMatch = clean.match(/^([A-Z]{2,4})0+(\d+[A-Z]?)$/);
  if (leadZeroMatch) {
    addAlias(`${leadZeroMatch[1]}${leadZeroMatch[2]}`);
  }
  const carrierMatch = clean.match(
    /^(QLK|QFA|NWK|JTE|VOZ|VARA|RXA|ZL)(\d{1,4}[A-Z]?)$/,
  );
  if (carrierMatch) {
    const prefix = carrierMatch[1];
    const flightNum = carrierMatch[2];
    const strippedNum = flightNum.replace(/^0+(?=\d)/, '');
    const targets = CLIENT_CARRIER_ALIAS_MAP[prefix] || [];
    for (let i = 0; i < targets.length; i += 1) {
      addAlias(`${targets[i]}${flightNum}`);
      if (strippedNum && strippedNum !== flightNum) {
        addAlias(`${targets[i]}${strippedNum}`);
      }
    }
  }
  const latNum = finiteNum(lat);
  const lonNum = finiteNum(lon);
  const inOceania =
    latNum !== null &&
    lonNum !== null &&
    lonNum >= OCEANIA_BOUNDS.minLon &&
    lonNum <= OCEANIA_BOUNDS.maxLon &&
    latNum >= OCEANIA_BOUNDS.minLat &&
    latNum <= OCEANIA_BOUNDS.maxLat;
  const vhMatch =
    rawUpper.match(/^VH-?([A-Z]{3})$/) || clean.match(/^VH([A-Z]{3})$/);
  if (vhMatch) {
    addAlias(`VH-${vhMatch[1]}`);
    addAlias(`VH${vhMatch[1]}`);
    addAlias(vhMatch[1]);
  } else if (inOceania && /^[A-Z]{3}$/.test(clean)) {
    addAlias(`VH-${clean}`);
    addAlias(`VH${clean}`);
  }
  const cleanReg = String(registration || '')
    .trim()
    .toUpperCase();
  if (cleanReg && !PLACEHOLDER_CALLSIGN_RE.test(cleanReg)) {
    addAlias(cleanReg);
    addAlias(cleanReg.replace(/[^A-Z0-9]/g, ''));
  }
  return aliases;
}

/**
 * Stage 3.0.6 / 3.0.8 — Transponder-Time Deduplication & Turn-Apex-Safe
 * Kinematic Spike Filter (`FIN146` & `OXK` `144 kt` fix):
 *  - Sorts monotonically by transponder fix time and deduplicates within `<= 1.5s`.
 *  - Protects `110–180 kt` banked turn apexes (`OXK` banking `3.5°/s`): NEVER drops
 *    fixes merely for turning `> 100°` or `> 350 m` cross-track within `25s`.
 *  - Drops a fixed-wing breadcrumb as an ADS-B spike ONLY when it shows either:
 *    (a) physically impossible groundspeed (`impliedSpeedKt > Math.max(680, 2.4 * craftSpeedKt)`
 *        over `dt >= 2s`), OR
 *    (b) a true single-fix out-and-back glitch (`turnIn > 130°` AND `turnOut > 110°`
 *        snapping back within `< 25°` of `P_{i-1} -> P_{i+1}` inside `20s`).
 *  - Low-speed light aircraft / helicopters (`< 110 kts`, e.g., `8TO`): requires
 *    `>= 120 m` minimum spacing between consecutive passive/interior points.
 */
export function filterAircraftKinematicSpikes(
  points = [],
  {
    speedKt = null,
    dedupSec = SPIKE_TIME_DEDUP_SEC,
    fixedWingMinKt = FIXED_WING_MIN_SPEED_KT,
    lightMinSpacingM = LIGHT_AIRCRAFT_MIN_SPACING_M,
    spikeWindowSec = SPIKE_WINDOW_MAX_SEC,
    minImpossibleKt = SPIKE_MIN_IMPOSSIBLE_KT,
    speedMultiplier = SPIKE_SPEED_MULT,
    turnInMinDeg = SPIKE_TURN_IN_MIN_DEG,
    turnOutMinDeg = SPIKE_TURN_OUT_MIN_DEG,
    snapBackMaxDeg = SPIKE_SNAP_BACK_MAX_DEG,
  } = {},
) {
  const valid = Array.isArray(points)
    ? points
        .filter((p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon))
        .sort((a, b) => (a.t || 0) - (b.t || 0))
    : [];
  if (valid.length <= 1) {
    return {
      points: valid,
      dedupedTimeCount: 0,
      removedSpikeCount: 0,
      removedSpacingCount: 0,
      isFixedWing:
        finiteNum(speedKt) !== null && Number(speedKt) >= fixedWingMinKt,
    };
  }

  // 1. Deduplicate timestamps within <= 1.5s while keeping monotonic order
  const deduped = [valid[0]];
  let dedupedTimeCount = 0;
  for (let i = 1; i < valid.length; i += 1) {
    const pt = valid[i];
    const prev = deduped[deduped.length - 1];
    const dt = (pt.t || 0) - (prev.t || 0);
    if (dt <= dedupSec) {
      dedupedTimeCount += 1;
      if (
        (prev.altMeters === undefined && pt.altMeters !== undefined) ||
        (!prev.onGround && pt.onGround)
      ) {
        deduped[deduped.length - 1] = { ...prev, ...pt, t: prev.t };
      }
      continue;
    }
    deduped.push(pt);
  }

  // Determine speed class (fixed-wing >= 110 kt vs low-speed < 110 kt)
  const knownSpeeds = [];
  for (let i = 0; i < deduped.length; i += 1) {
    const s = finiteNum(deduped[i].speed);
    if (s !== null && s >= 0) knownSpeeds.push(s);
  }
  const explicitSpd = finiteNum(speedKt);
  let effSpeedKt = explicitSpd;
  if (effSpeedKt === null && knownSpeeds.length > 0) {
    knownSpeeds.sort((a, b) => a - b);
    effSpeedKt = knownSpeeds[Math.floor(knownSpeeds.length / 2)];
  }
  // If speed is unknown, infer from median segment ground speed
  if (effSpeedKt === null && deduped.length >= 2) {
    const segKts = [];
    for (let i = 1; i < deduped.length; i += 1) {
      const dt = (deduped[i].t || 0) - (deduped[i - 1].t || 0);
      if (dt > 0 && dt <= 120) {
        const dM = haversineMeters(
          deduped[i - 1].lat,
          deduped[i - 1].lon,
          deduped[i].lat,
          deduped[i].lon,
        );
        segKts.push((dM / dt) * 1.943844);
      }
    }
    if (segKts.length > 0) {
      segKts.sort((a, b) => a - b);
      effSpeedKt = segKts[Math.floor(segKts.length / 2)];
    }
  }

  const isFixedWing = effSpeedKt === null || effSpeedKt >= fixedWingMinKt;
  let removedSpikeCount = 0;
  let removedSpacingCount = 0;

  if (isFixedWing) {
    const maxAllowedKt = Math.max(
      minImpossibleKt,
      speedMultiplier * (effSpeedKt ?? 0),
    );
    const cleaned = [deduped[0]];
    for (let i = 1; i < deduped.length; i += 1) {
      const cur = deduped[i];
      if (i === deduped.length - 1) {
        cleaned.push(cur);
        continue;
      }
      const prev = cleaned[cleaned.length - 1];
      const next = deduped[i + 1];
      const dtIn = (cur.t || 0) - (prev.t || 0);
      const dtOut = (next.t || 0) - (cur.t || 0);
      const dtSpan = (next.t || 0) - (prev.t || 0);
      const dPrevCur = haversineMeters(prev.lat, prev.lon, cur.lat, cur.lon);
      const dCurNext = haversineMeters(cur.lat, cur.lon, next.lat, next.lon);
      const dPrevNext = haversineMeters(prev.lat, prev.lon, next.lat, next.lon);

      let isSpike = false;

      // (a) Physically impossible groundspeed over dt >= 2s
      const impliedInKt =
        dtIn >= SPIKE_MIN_DT_SEC ? (dPrevCur / dtIn) * 1.943844 : 0;
      const impliedOutKt =
        dtOut >= SPIKE_MIN_DT_SEC ? (dCurNext / dtOut) * 1.943844 : 0;
      const impliedSpanKt =
        dtSpan >= SPIKE_MIN_DT_SEC ? (dPrevNext / dtSpan) * 1.943844 : 0;
      if (
        (dtIn >= SPIKE_MIN_DT_SEC && impliedInKt > maxAllowedKt) ||
        (dtOut >= SPIKE_MIN_DT_SEC &&
          impliedOutKt > maxAllowedKt &&
          impliedSpanKt <= maxAllowedKt)
      ) {
        isSpike = true;
      }

      // (b) True single-fix out-and-back glitch inside 20s:
      // turnIn > 130° AND turnOut > 110° snapping back within < 25° of prev -> next
      if (
        !isSpike &&
        dtSpan > 0 &&
        dtSpan <= spikeWindowSec &&
        dPrevCur >= 20 &&
        dCurNext >= 20 &&
        dPrevNext >= 20
      ) {
        const bPrevCur = initialBearingDeg(prev, cur);
        const bCurNext = initialBearingDeg(cur, next);
        const bBase = initialBearingDeg(prev, next);
        let bIncoming = bBase;
        let hasPrevPrev = false;
        if (cleaned.length >= 2) {
          const prevPrev = cleaned[cleaned.length - 2];
          if (
            haversineMeters(prevPrev.lat, prevPrev.lon, prev.lat, prev.lon) >=
            20
          ) {
            bIncoming = initialBearingDeg(prevPrev, prev);
            hasPrevPrev = true;
          }
        }
        const turnIn = angleDiffDeg(bIncoming, bPrevCur);
        const turnOut = angleDiffDeg(bPrevCur, bCurNext);
        let snapBackDeg = angleDiffDeg(bCurNext, bBase);
        if (hasPrevPrev) {
          snapBackDeg = angleDiffDeg(bIncoming, bBase);
        } else if (i + 2 < deduped.length) {
          const nextNext = deduped[i + 2];
          if (
            haversineMeters(next.lat, next.lon, nextNext.lat, nextNext.lon) >=
            20
          ) {
            snapBackDeg = angleDiffDeg(
              bBase,
              initialBearingDeg(next, nextNext),
            );
          }
        }
        if (
          turnIn > turnInMinDeg &&
          turnOut > turnOutMinDeg &&
          snapBackDeg < snapBackMaxDeg
        ) {
          isSpike = true;
        }
      }

      // Lookahead guard: if `cur` lies smoothly on `prev -> cur -> nextNext` at valid speed,
      // `next` (not `cur`) is the glitch.
      if (isSpike && i + 2 < deduped.length && impliedInKt <= maxAllowedKt) {
        const nextNext = deduped[i + 2];
        const dtCurNN = (nextNext.t || 0) - (cur.t || 0);
        if (dtCurNN >= SPIKE_MIN_DT_SEC && dtCurNN <= spikeWindowSec * 2) {
          const dCurNN = haversineMeters(
            cur.lat,
            cur.lon,
            nextNext.lat,
            nextNext.lon,
          );
          const impliedCurNNKt = (dCurNN / dtCurNN) * 1.943844;
          if (
            impliedCurNNKt <= maxAllowedKt &&
            dPrevCur >= 20 &&
            dCurNN >= 20 &&
            angleDiffDeg(
              initialBearingDeg(prev, cur),
              initialBearingDeg(cur, nextNext),
            ) <= 45
          ) {
            isSpike = false;
          }
        }
      }

      if (isSpike) {
        removedSpikeCount += 1;
        continue;
      }
      cleaned.push(cur);
    }
    return {
      points: cleaned,
      dedupedTimeCount,
      removedSpikeCount,
      removedSpacingCount,
      isFixedWing: true,
    };
  }

  // Low-speed light aircraft / helicopters (< 110 kts, e.g. 8TO): require >= 120 m spacing
  const spaced = [deduped[0]];
  for (let i = 1; i < deduped.length; i += 1) {
    const cur = deduped[i];
    const isLast = i === deduped.length - 1;
    const prev = spaced[spaced.length - 1];
    if (
      !isLast &&
      haversineMeters(prev.lat, prev.lon, cur.lat, cur.lon) < lightMinSpacingM
    ) {
      removedSpacingCount += 1;
      continue;
    }
    spaced.push(cur);
  }
  return {
    points: spaced,
    dedupedTimeCount,
    removedSpikeCount,
    removedSpacingCount,
    isFixedWing: false,
  };
}

/**
 * Total cumulative geodesic wake length in kilometers.
 */
export function computeWakeLengthKm(points = []) {
  if (!Array.isArray(points) || points.length < 2) return 0;
  let totalM = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    if (
      !a ||
      !b ||
      !Number.isFinite(a.lat) ||
      !Number.isFinite(a.lon) ||
      !Number.isFinite(b.lat) ||
      !Number.isFinite(b.lon)
    ) {
      continue;
    }
    totalM += haversineMeters(a.lat, a.lon, b.lat, b.lon);
  }
  return totalM / 1000;
}

/**
 * Stage 3.0.6 / 3.1 Gate 1B — Terminal Hull-Approach U-Turn Trim (`PV WARNA`
 * harbour pilot-boat wake retention) & Short-Wake Start-Dot Suppression
 * (`YANGZE 51` `< 1.5 km`):
 *  - Restricts `> 110°` U-turn trimming strictly to the final 1–2 hull-approach
 *    fixes (`terminalApproachMaxFixes = 2`) so multi-trip harbour pilot boats
 *    (`PV WARNA`) and coastal ferries keep their full observed wakes intact.
 *  - When an immediate terminal hull-approach reversal is detected within the
 *    final `<= 2` fixes (or explicit `fullRacetrackScan: true`), clips any
 *    pre-reversal vertices protruding into the forward bow half-plane corridor
 *    and emits non-overlapping prior segments as `PRE_REVERSAL_DIM`.
 *  - Sets `hideStartDot: true` whenever rendered wake length `< 1.5 km`.
 */
export function trimMaritimeRacetrackWake(
  points = [],
  {
    headingDeg = null,
    uturnDeg = WAKE_UTURN_MIN_DEG,
    minReversalSegments = WAKE_UTURN_MIN_SEGMENTS,
    terminalApproachMaxFixes = WAKE_TERMINAL_APPROACH_MAX_FIXES,
    fullRacetrackScan = false,
    bowAheadMinM = WAKE_BOW_CLIP_AHEAD_M,
    bowCrossTrackMaxM = WAKE_BOW_CLIP_XTRACK_M,
    shortWakeHideDotKm = WAKE_SHORT_HIDE_DOT_KM,
  } = {},
) {
  const valid = Array.isArray(points)
    ? points.filter(
        (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon),
      )
    : [];
  if (valid.length < 2) {
    return {
      hasReversal: false,
      reversalIndex: -1,
      activePoints: valid,
      clippedBowVertexCount: 0,
      dimSegments: [],
      segments: valid.length >= 2 ? [{ kind: 'OBSERVED', points: valid }] : [],
      totalWakeLengthKm: 0,
      hideStartDot: true,
    };
  }

  const hull = valid[valid.length - 1];
  const segList = [];
  for (let i = 1; i < valid.length; i += 1) {
    const a = valid[i - 1];
    const b = valid[i];
    const distM = haversineMeters(a.lat, a.lon, b.lat, b.lon);
    if (distM < 35) continue;
    const bearing = initialBearingDeg(a, b);
    if (!Number.isFinite(bearing)) continue;
    segList.push({ startIdx: i - 1, endIdx: i, bearing, distM });
  }

  let effHeading = finiteNum(headingDeg);
  if (effHeading === null && Number.isFinite(hull.heading)) {
    effHeading = hull.heading;
  }
  if (effHeading === null && segList.length > 0) {
    effHeading = segList[segList.length - 1].bearing;
  }
  if (effHeading !== null) effHeading = ((effHeading % 360) + 360) % 360;

  // Stage 3.1 Gate 1B: Restrict > 110 deg U-turn trimming strictly to the final
  // 1-2 hull-approach fixes so multi-trip harbour pilot boats (PV WARNA) retain
  // their complete multi-leg wakes.
  let reversalIndex = -1;
  const maxApproachFixes = fullRacetrackScan
    ? Infinity
    : Math.max(
        1,
        Number(terminalApproachMaxFixes) || WAKE_TERMINAL_APPROACH_MAX_FIXES,
      );
  if (!fullRacetrackScan && effHeading !== null && segList.length >= 2) {
    // Check ONLY the final 1-2 hull-approach fixes for a > 110 deg terminal hook
    const minSegIdx = Math.max(0, segList.length - maxApproachFixes);
    let terminalTrimStartIdx = -1;
    for (let s = segList.length - 1; s >= minSegIdx; s -= 1) {
      const diff = angleDiffDeg(segList[s].bearing, effHeading);
      if (diff > uturnDeg) {
        terminalTrimStartIdx = segList[s].startIdx;
      } else {
        break;
      }
    }
    if (
      terminalTrimStartIdx > 0 &&
      valid.length - 1 - terminalTrimStartIdx <= maxApproachFixes
    ) {
      // Trim strictly the final 1-2 reversed hull-approach fixes while keeping
      // the rest of the observed wake cleanly connected to the hull!
      const trimmedObserved = [...valid.slice(0, terminalTrimStartIdx), hull];
      const totalWakeLengthKm = computeWakeLengthKm(trimmedObserved);
      return {
        hasReversal: true,
        terminalApproachTrimmed: true,
        trimmedTerminalFixCount: valid.length - trimmedObserved.length,
        reversalIndex: terminalTrimStartIdx,
        activePoints: trimmedObserved,
        clippedBowVertexCount: valid.length - trimmedObserved.length,
        dimSegments: [],
        segments:
          trimmedObserved.length >= 2
            ? [{ kind: 'OBSERVED', points: trimmedObserved }]
            : [],
        totalWakeLengthKm,
        hideStartDot: totalWakeLengthKm < shortWakeHideDotKm,
      };
    }
  } else if (
    fullRacetrackScan &&
    effHeading !== null &&
    segList.length >= minReversalSegments + 1
  ) {
    let reversedRun = 0;
    let firstReversedSegPos = -1;
    for (let s = segList.length - 1; s >= 0; s -= 1) {
      const diff = angleDiffDeg(segList[s].bearing, effHeading);
      if (diff > uturnDeg) {
        if (reversedRun === 0) firstReversedSegPos = s;
        reversedRun += 1;
        if (reversedRun >= minReversalSegments) {
          const nextSeg = segList[firstReversedSegPos + 1];
          reversalIndex = nextSeg
            ? nextSeg.startIdx
            : segList[firstReversedSegPos].endIdx;
          break;
        }
      } else {
        reversedRun = 0;
        firstReversedSegPos = -1;
      }
    }
  }

  if (reversalIndex <= 0 || reversalIndex >= valid.length - 1) {
    const totalWakeLengthKm = computeWakeLengthKm(valid);
    return {
      hasReversal: false,
      terminalApproachTrimmed: false,
      trimmedTerminalFixCount: 0,
      reversalIndex: -1,
      activePoints: valid,
      clippedBowVertexCount: 0,
      dimSegments: [],
      segments: [{ kind: 'OBSERVED', points: valid }],
      totalWakeLengthKm,
      hideStartDot: totalWakeLengthKm < shortWakeHideDotKm,
    };
  }

  const activePoints = valid.slice(reversalIndex);
  const prePoints = valid.slice(0, reversalIndex + 1);

  const cosLat = Math.cos((hull.lat * Math.PI) / 180);
  const degToRad = Math.PI / 180;
  const hdgRad = effHeading * degToRad;
  const uEast = Math.sin(hdgRad);
  const uNorth = Math.cos(hdgRad);

  const dimSegments = [];
  let currentRun = [];
  let clippedBowVertexCount = 0;

  for (let i = 0; i < prePoints.length; i += 1) {
    const pt = prePoints[i];
    const eastM = (pt.lon - hull.lon) * degToRad * EARTH_RADIUS_M * cosLat;
    const northM = (pt.lat - hull.lat) * degToRad * EARTH_RADIUS_M;
    const alongM = eastM * uEast + northM * uNorth;
    const crossM = Math.abs(eastM * uNorth - northM * uEast);
    const inBowCorridor = alongM > bowAheadMinM && crossM <= bowCrossTrackMaxM;
    if (inBowCorridor) {
      clippedBowVertexCount += 1;
      if (currentRun.length >= 2) {
        dimSegments.push({ kind: 'PRE_REVERSAL_DIM', points: currentRun });
      }
      currentRun = [];
    } else {
      currentRun.push(pt);
    }
  }
  if (currentRun.length >= 2) {
    dimSegments.push({ kind: 'PRE_REVERSAL_DIM', points: currentRun });
  }

  const segments = [
    ...dimSegments,
    ...(activePoints.length >= 2
      ? [{ kind: 'OBSERVED', points: activePoints }]
      : []),
  ];
  const totalWakeLengthKm = computeWakeLengthKm(activePoints);

  return {
    hasReversal: true,
    terminalApproachTrimmed: false,
    trimmedTerminalFixCount: 0,
    reversalIndex,
    activePoints,
    clippedBowVertexCount,
    dimSegments,
    segments,
    totalWakeLengthKm,
    hideStartDot: totalWakeLengthKm < shortWakeHideDotKm,
  };
}

/**
 * Pure browser mirror of the 3-Invariant Kinematic Route Gate (Invariants A–C
 * + Inbound Multi-Leg Recovery) so browser-side CORS fallbacks can never
 * bypass stale-schedule rejection.
 */
export function validateClientRouteKinematics(
  candidate,
  { p0 = null, pNow = null, liveTrackDeg = null, points = [] } = {},
) {
  if (
    !candidate ||
    (!candidate.originAirport && !candidate.destinationAirport)
  ) {
    return {
      valid: false,
      reason: 'missing_airports',
      inboundOnly: false,
      inboundAirport: null,
    };
  }
  const validPoints = Array.isArray(points)
    ? points.filter(
        (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon),
      )
    : [];
  const effPNow =
    pNow && Number.isFinite(pNow.lat) && Number.isFinite(pNow.lon)
      ? pNow
      : validPoints.length > 0
        ? validPoints[validPoints.length - 1]
        : p0;
  if (!effPNow) {
    return {
      valid: true,
      reason: 'no_position_context',
      inboundOnly: false,
      inboundAirport: null,
    };
  }
  const effP0 =
    p0 && Number.isFinite(p0.lat) && Number.isFinite(p0.lon)
      ? p0
      : validPoints.length > 0
        ? validPoints[0]
        : effPNow;
  const p0ToNowKm = haversineKm(effP0, effPNow);
  let effLiveTrack = finiteNum(liveTrackDeg);
  if (effLiveTrack !== null) effLiveTrack = ((effLiveTrack % 360) + 360) % 360;
  if (effLiveTrack === null && Number.isFinite(effPNow.heading)) {
    effLiveTrack = ((effPNow.heading % 360) + 360) % 360;
  }
  if (effLiveTrack === null && validPoints.length >= 2) {
    const prev = validPoints[validPoints.length - 2];
    if (haversineKm(prev, effPNow) >= 1) {
      effLiveTrack = initialBearingDeg(prev, effPNow);
    }
  }
  if (effLiveTrack === null && p0ToNowKm >= 1) {
    effLiveTrack = initialBearingDeg(effP0, effPNow);
  }
  const trackDeg =
    p0ToNowKm >= 15 ? initialBearingDeg(effP0, effPNow) : effLiveTrack;
  const origin = candidate.originAirport || null;
  const dest = candidate.destinationAirport || null;

  const checkInbound = (reason) => {
    if (!Number.isFinite(effLiveTrack)) {
      return {
        valid: false,
        reason,
        inboundOnly: false,
        inboundAirport: null,
        routeLabel: null,
      };
    }
    for (const ap of [origin, dest]) {
      if (!ap) continue;
      const d = haversineKm(effPNow, ap);
      const b = initialBearingDeg(effPNow, ap);
      if (d > 5 && d < 15_000 && angleDiffDeg(effLiveTrack, b) <= 25) {
        return {
          valid: false,
          reason,
          inboundOnly: true,
          inboundAirport: ap,
          routeLabel: `→ ${ap.code}`,
        };
      }
    }
    return {
      valid: false,
      reason,
      inboundOnly: false,
      inboundAirport: null,
      routeLabel: null,
    };
  };

  if (origin) {
    const dOP0 = haversineKm(origin, effP0);
    const dON = haversineKm(origin, effPNow);
    const p0AltFt =
      finiteNum(effP0.baroAltFt ?? effP0.altFt) ??
      (finiteNum(effP0.baroAltM ?? effP0.altMeters) !== null
        ? finiteNum(effP0.baroAltM ?? effP0.altMeters) * FEET_PER_METER
        : null);
    const nowAltFt =
      finiteNum(effPNow.baroAltFt ?? effPNow.altFt) ??
      (finiteNum(effPNow.baroAltM ?? effPNow.altMeters) !== null
        ? finiteNum(effPNow.baroAltM ?? effPNow.altMeters) * FEET_PER_METER
        : null);
    // Stage 3.0.6: Reject impossible > 1,000 ft/km climb gradients (`> 31,000 ft` within `< 32 km`).
    if (
      (p0AltFt !== null && p0AltFt > 31_000 && dOP0 < 32) ||
      (nowAltFt !== null && nowAltFt > 31_000 && dON < 32)
    ) {
      return checkInbound('invariant_c_high_cruise_overflight');
    }

    // Stage 3.0.8: `65 km` TMA SID Exemption (`TGW59` Runway-16-to-NW SID turn fix):
    // Within `65 km` of candidate `ORIGIN` at `baroAltFt <= 22,000 ft` (requiring
    // non-overflight `baroAltFt <= 31,000 || dO0 >= 32` and `dOD > 80 km`), exempt
    // `ORIGIN` from Invariants A & B angular corridor rejections.
    const dOD = dest ? haversineKm(origin, dest) : null;
    const inTmaSidZone =
      dON <= TMA_SID_EXEMPT_RADIUS_KM &&
      (nowAltFt === null || nowAltFt <= TMA_SID_EXEMPT_MAX_ALT_FT) &&
      (p0AltFt === null || p0AltFt <= TMA_SID_EXEMPT_MAX_ALT_FT) &&
      (dOD === null || dOD > TMA_SID_MIN_ROUTE_DIST_KM);

    if (!inTmaSidZone) {
      if (dOP0 > 45) {
        if (dOP0 > dON + 25)
          return checkInbound('invariant_a_distance_regression');
        if (Number.isFinite(trackDeg)) {
          const kink = angleDiffDeg(initialBearingDeg(origin, effP0), trackDeg);
          if (kink > 55)
            return checkInbound(`invariant_a_kink_${Math.round(kink)}deg`);
        }
        if (Number.isFinite(effLiveTrack)) {
          const liveDiff = angleDiffDeg(
            initialBearingDeg(origin, effPNow),
            effLiveTrack,
          );
          if (liveDiff > 60)
            return checkInbound(`invariant_a_live_${Math.round(liveDiff)}deg`);
        }
      }
      if (dest) {
        const dND = haversineKm(effPNow, dest);
        if (dON > 60 && dOD > 1) {
          const corridorDiff = angleDiffDeg(
            initialBearingDeg(origin, effPNow),
            initialBearingDeg(origin, dest),
          );
          if (corridorDiff > 40) {
            return checkInbound(
              `invariant_b_corridor_${Math.round(corridorDiff)}deg`,
            );
          }
          const xTrack = crossTrackDistanceKm(effPNow, origin, dest);
          if (Number.isFinite(xTrack) && xTrack > Math.max(140, 0.18 * dOD)) {
            return checkInbound(`invariant_b_xtrack_${Math.round(xTrack)}km`);
          }
          if (dON + dND > Math.max(dOD * 1.3, dOD + 160)) {
            return checkInbound('invariant_b_detour_sum');
          }
        }
        if (dND > 50 && Number.isFinite(effLiveTrack)) {
          const destDiff = angleDiffDeg(
            effLiveTrack,
            initialBearingDeg(effPNow, dest),
          );
          if (destDiff > 55)
            return checkInbound(`invariant_b_dest_${Math.round(destDiff)}deg`);
        }
      }
    }
    return {
      valid: true,
      reason: inTmaSidZone ? 'tma_sid_departure_ok' : 'kinematic_corridor_ok',
      tmaSidExempt: inTmaSidZone,
      inboundOnly: false,
      inboundAirport: null,
      routeLabel:
        origin?.code && dest?.code
          ? `${origin.code} → ${dest.code}`
          : origin?.code
            ? `${origin.code} DEP`
            : dest?.code
              ? `→ ${dest.code}`
              : null,
    };
  }
  return {
    valid: true,
    reason: 'kinematic_corridor_ok',
    tmaSidExempt: false,
    inboundOnly: false,
    inboundAirport: null,
    routeLabel:
      origin?.code && dest?.code
        ? `${origin.code} → ${dest.code}`
        : origin?.code
          ? `${origin.code} DEP`
          : dest?.code
            ? `→ ${dest.code}`
            : null,
  };
}

/**
 * Pure browser mirror of low-speed rotorcraft / coastal helicopter orbit
 * smoothing (`groundSpeed < 25 kts`, e.g., `LIFE30`): monotonic timestamp
 * sorting, `< 45 m` hover deduplication, and single-sample vertical spike smoothing.
 */
export function smoothLowSpeedClientAircraftTrack(
  points = [],
  {
    speedKt = null,
    lowSpeedKt = ROTORCRAFT_LOW_SPEED_KT,
    hoverDedupeM = ROTORCRAFT_HOVER_DEDUPE_M,
  } = {},
) {
  const valid = Array.isArray(points)
    ? points
        .filter((p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon))
        .sort((a, b) => (a.t || 0) - (b.t || 0))
    : [];
  if (valid.length <= 1) {
    return {
      points: valid,
      isLowSpeed: finiteNum(speedKt) !== null && Number(speedKt) < lowSpeedKt,
      removedHoverCount: 0,
      smoothedVerticalSpikes: 0,
    };
  }
  const monotonic = [];
  for (let i = 0; i < valid.length; i += 1) {
    const pt = valid[i];
    const prev = monotonic[monotonic.length - 1];
    if (prev && (pt.t || 0) <= (prev.t || 0)) {
      if (prev.altMeters === undefined && pt.altMeters !== undefined) {
        monotonic[monotonic.length - 1] = { ...prev, ...pt, t: prev.t };
      }
      continue;
    }
    monotonic.push(pt);
  }
  const knownSpeeds = [];
  for (let i = 0; i < monotonic.length; i += 1) {
    const s = finiteNum(monotonic[i].speed);
    if (s !== null && s >= 0) knownSpeeds.push(s);
  }
  const explicitSpd = finiteNum(speedKt);
  if (explicitSpd !== null && explicitSpd >= 0) knownSpeeds.push(explicitSpd);

  let isLowSpeed = false;
  if (explicitSpd !== null && explicitSpd < lowSpeedKt) {
    isLowSpeed = true;
  } else if (knownSpeeds.length > 0) {
    knownSpeeds.sort((a, b) => a - b);
    if (knownSpeeds[Math.floor(knownSpeeds.length / 2)] < lowSpeedKt) {
      isLowSpeed = true;
    }
  }
  if (!isLowSpeed) {
    return {
      points: monotonic,
      isLowSpeed: false,
      removedHoverCount: 0,
      smoothedVerticalSpikes: 0,
    };
  }
  const deduped = [monotonic[0]];
  let removedHoverCount = 0;
  for (let i = 1; i < monotonic.length; i += 1) {
    const pt = monotonic[i];
    const isLast = i === monotonic.length - 1;
    const prev = deduped[deduped.length - 1];
    if (
      !isLast &&
      haversineMeters(prev.lat, prev.lon, pt.lat, pt.lon) < hoverDedupeM
    ) {
      removedHoverCount += 1;
      continue;
    }
    deduped.push(pt);
  }
  const smoothed = deduped.map((pt) => ({ ...pt }));
  let smoothedVerticalSpikes = 0;
  for (let i = 1; i < smoothed.length - 1; i += 1) {
    const prev = smoothed[i - 1];
    const cur = smoothed[i];
    const next = smoothed[i + 1];
    if (
      !Number.isFinite(prev.altMeters) ||
      !Number.isFinite(cur.altMeters) ||
      !Number.isFinite(next.altMeters)
    ) {
      continue;
    }
    const dtSpan = (next.t || 0) - (prev.t || 0);
    if (dtSpan <= 0 || dtSpan > 60) continue;
    const frac = Math.max(
      0,
      Math.min(1, ((cur.t || 0) - (prev.t || 0)) / dtSpan),
    );
    const interpAlt = prev.altMeters + (next.altMeters - prev.altMeters) * frac;
    const neighborDiff = Math.abs(next.altMeters - prev.altMeters);
    const spikeDelta = Math.abs(cur.altMeters - interpAlt);
    if (spikeDelta > 90 && spikeDelta > neighborDiff * 1.8) {
      cur.altMeters = Math.max(0, Math.round(interpAlt));
      smoothedVerticalSpikes += 1;
    }
  }
  return {
    points: smoothed,
    isLowSpeed: true,
    removedHoverCount,
    smoothedVerticalSpikes,
  };
}

/**
 * Pure browser AMSA-style ATON classification helper with Stage 3.0.8 hard
 * `2.2 kt` physical speed guard (`!Number.isFinite(speedKt) || speedKt > 2.2`
 * NEVER classifies as ATON).
 */
export function classifyClientVesselAton({
  mmsi = '',
  name = '',
  shipType = '',
  aisMsgType = null,
  speedKt = null,
  isVirtual = false,
} = {}) {
  const spd = finiteNum(speedKt);
  if (spd === null || spd > ANCHOR_HARD_SPEED_GUARD_KT) {
    return {
      isAton: false,
      cardStatusBadge: null,
    };
  }
  const isAton = isAmsaAtonContact(
    name,
    shipType,
    isVirtual,
    mmsi,
    spd,
    aisMsgType ?? 0,
  );
  return {
    isAton,
    cardStatusBadge: isAton ? 'NAVIGATION AID (ATON)' : null,
  };
}

/**
 * Pure browser in-card staleness pill formatter (`STALE · Xh` / `STALE · Xm`)
 * when AIS `POS` age exceeds `30 minutes`.
 */
export function formatClientStalePill(
  posEpochSec,
  nowSec = Math.floor(Date.now() / 1000),
) {
  const rawPos = finiteNum(posEpochSec);
  if (rawPos === null) return null;
  const pos =
    rawPos > 10_000_000_000 ? Math.floor(rawPos / 1000) : Math.floor(rawPos);
  const ageSec = Math.floor(nowSec) - pos;
  if (ageSec <= STALE_POS_THRESHOLD_SEC) return null;
  if (ageSec >= 3_600) return `STALE · ${Math.floor(ageSec / 3_600)}h`;
  return `STALE · ${Math.max(30, Math.floor(ageSec / 60))}m`;
}

function normalizeClientPoint(pt, defaultSource = 'client_live') {
  if (!pt || typeof pt !== 'object') return null;
  const lat = finiteNum(pt.lat ?? pt.latitude);
  const lon = finiteNum(pt.lon ?? pt.lng ?? pt.longitude);
  if (
    lat === null ||
    lon === null ||
    Math.abs(lat) > 90 ||
    Math.abs(lon) > 180 ||
    (lat === 0 && lon === 0)
  ) {
    return null;
  }
  const rawT = finiteNum(pt.t ?? pt.time ?? pt.timestamp);
  const t =
    rawT !== null
      ? rawT > 10_000_000_000
        ? Math.round((rawT / 1000) * 10) / 10
        : Math.round(rawT * 10) / 10
      : Math.floor(Date.now() / 1000);
  const altMeters = finiteNum(pt.altMeters ?? pt.alt ?? pt.altitude);
  const baroAltM =
    finiteNum(pt.baroAltM) ??
    (finiteNum(pt.baroAltFt ?? pt.altFt) !== null
      ? finiteNum(pt.baroAltFt ?? pt.altFt) * 0.3048
      : null);
  const renderAltM = finiteNum(pt.renderAltM);
  const speed = finiteNum(pt.speed ?? pt.sog ?? pt.gs);
  const heading = finiteNum(pt.trackDeg ?? pt.heading ?? pt.track ?? pt.cog);
  const onGround = Boolean(pt.onGround ?? pt.on_ground ?? false);
  const altDatum = pt.altDatum === 'ellipsoidal' ? 'ellipsoidal' : null;
  return {
    t,
    lat: Math.round(lat * 1e5) / 1e5,
    lon: Math.round(lon * 1e5) / 1e5,
    ...(altMeters !== null
      ? { altMeters: Math.max(0, Math.round(altMeters)) }
      : {}),
    ...(baroAltM !== null
      ? { baroAltM: Math.max(0, Math.round(baroAltM * 10) / 10) }
      : {}),
    ...(renderAltM !== null
      ? { renderAltM: Math.max(0, Math.round(renderAltM * 10) / 10) }
      : {}),
    ...(altDatum ? { altDatum } : {}),
    ...(heading !== null
      ? {
          heading: Math.round(heading * 10) / 10,
          trackDeg: Math.round(heading * 10) / 10,
        }
      : {}),
    ...(speed !== null ? { speed: Math.round(speed * 10) / 10 } : {}),
    ...(onGround ? { onGround: true } : {}),
    source: String(pt.source || defaultSource),
  };
}

/**
 * Parse route strings like `"MEL → ADL"`, `"MEL -> ADL"`, `"YMML - YPAD"`
 * into `{ origin, dest }`.
 */
export function parseRouteCodes(rawRoute) {
  if (!rawRoute || typeof rawRoute !== 'string') {
    return { origin: '', dest: '' };
  }
  const m = rawRoute
    .trim()
    .toUpperCase()
    .match(/\b([A-Z0-9]{3,4})\s*(?:→|->|—|–|-|TO)\s*([A-Z0-9]{3,4})\b/);
  if (!m) return { origin: '', dest: '' };
  return { origin: m[1], dest: m[2] };
}

/**
 * Stage 3.0.5 / 3.0.6 — Passive Client Session Breadcrumb Tap (`>= 3s` cadence,
 * NEVER per-frame). Uses true transponder fix timestamps (`newestFixMs`,
 * `time_position`, or `pollEpoch - seen_pos`), deduplicates within `<= 1.5s`,
 * enforces `>= 120 m` spacing for low-speed `< 110 kts` craft (`8TO`), and
 * preserves barometric vs ellipsoidal altitude datum cleanly.
 */
export function createPassiveClientBreadcrumbTap({
  maxContacts = PASSIVE_TAP_MAX_CONTACTS,
  maxPoints = PASSIVE_TAP_MAX_POINTS,
  minCadenceMs = PASSIVE_TAP_MIN_CADENCE_MS,
  now = () => Date.now(),
} = {}) {
  const contacts = new Map(); // `${kind}:${id}` -> { tuples: [[tsSec, lon, lat, altM, speedKt, headingDeg, altDatum]], updatedAt }
  const lastTapAt = { aircraft: -Infinity, vessel: -Infinity };
  let totalSamplesRecorded = 0;

  function recordTuple(kind, id, tuple, tsMs) {
    const cleanId = String(id || '')
      .trim()
      .toLowerCase();
    if (!cleanId) return false;
    const [tsSec, lon, lat, altM, speedKt, headingDeg, altDatum = null] = tuple;
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      Math.abs(lat) > 90 ||
      Math.abs(lon) > 180 ||
      (lat === 0 && lon === 0)
    ) {
      return false;
    }
    const key = `${kind}:${cleanId}`;
    let entry = contacts.get(key);
    if (!entry) {
      if (contacts.size >= maxContacts) {
        const oldestKey = contacts.keys().next().value;
        if (oldestKey !== undefined) contacts.delete(oldestKey);
      }
      entry = { tuples: [], updatedAt: tsMs };
    } else {
      contacts.delete(key);
    }
    const tuples = entry.tuples;
    const last = tuples[tuples.length - 1];
    const qLon = Math.round(lon * 1e5) / 1e5;
    const qLat = Math.round(lat * 1e5) / 1e5;
    const qAlt = Number.isFinite(altM) ? Math.max(0, Math.round(altM)) : 0;
    const qSpd = Number.isFinite(speedKt)
      ? Math.round(speedKt * 10) / 10
      : null;
    const qHdg = Number.isFinite(headingDeg)
      ? Math.round((((headingDeg % 360) + 360) % 360) * 10) / 10
      : null;

    // Monotonic transponder fix-time gate + <= 1.5s dedup (skips non-advancing time_position/seen_pos)
    if (last && tsSec - last[0] <= SPIKE_TIME_DEDUP_SEC) {
      contacts.set(key, entry);
      return false;
    }

    const moveDistM = last
      ? haversineMeters(last[2], last[1], qLat, qLon)
      : Infinity;

    // Stage 3.0.9 (AMX090 / ANA107 fix): skip stagnant aircraft transponder fixes
    // whenever horizontal movement < 45 m (or < 120 m for low-speed < 110 kt craft).
    if (last && kind === 'aircraft') {
      if (moveDistM < AIRCRAFT_STAGNANT_MIN_MOVE_M) {
        entry.updatedAt = tsMs;
        contacts.set(key, entry);
        return false;
      }
      if (
        qSpd !== null &&
        qSpd < FIXED_WING_MIN_SPEED_KT &&
        moveDistM < LIGHT_AIRCRAFT_MIN_SPACING_M
      ) {
        entry.updatedAt = tsMs;
        contacts.set(key, entry);
        return false;
      }
    }

    const moved =
      !last ||
      (kind === 'aircraft'
        ? moveDistM >= AIRCRAFT_STAGNANT_MIN_MOVE_M
        : Math.abs(last[1] - qLon) >= 0.00025 ||
          Math.abs(last[2] - qLat) >= 0.00025 ||
          Math.abs((last[3] || 0) - qAlt) >= 35);
    const dt = last ? tsSec - last[0] : Infinity;
    if (!last || (dt >= 3 && moved)) {
      tuples.push([tsSec, qLon, qLat, qAlt, qSpd, qHdg, altDatum || null]);
      if (tuples.length > maxPoints) {
        tuples.splice(0, tuples.length - maxPoints);
      }
      totalSamplesRecorded += 1;
      entry.updatedAt = tsMs;
      contacts.set(key, entry);
      return true;
    }
    entry.updatedAt = tsMs;
    contacts.set(key, entry);
    return false;
  }

  function tapSnapshot(
    kind,
    recordsIterable,
    { force = false, getVisual = null } = {},
  ) {
    const k = kind === 'vessel' ? 'vessel' : 'aircraft';
    const tsMs = now();
    if (!force && tsMs - lastTapAt[k] < minCadenceMs) {
      return {
        recorded: 0,
        totalContacts: contacts.size,
        throttled: true,
      };
    }
    lastTapAt[k] = tsMs;
    const fallbackSec = Math.round((tsMs / 1000) * 10) / 10;
    let recorded = 0;
    if (!recordsIterable) {
      return { recorded: 0, totalContacts: contacts.size, throttled: false };
    }

    const iterateItem = (idKey, rec) => {
      if (!rec || typeof rec !== 'object') return;
      if (k === 'aircraft') {
        const icao = String(rec.icao24 || rec.hex || idKey || '')
          .trim()
          .toLowerCase();
        if (!/^[0-9a-f]{4,8}$/.test(icao)) return;
        const lat = finiteNum(rec.rawLat ?? rec.lat ?? rec.latitude);
        const lon = finiteNum(rec.rawLon ?? rec.lon ?? rec.longitude);
        if (lat === null || lon === null) return;
        // True transponder fix time: prefer newestFixMs / time_position / (pollEpoch - seen_pos)
        // over raw arrival time so delayed polls never stamp stale fixes out of chronological order.
        let tsSec = null;
        const fixMs = finiteNum(
          rec.newestFixMs ?? rec.positionTimeMs ?? rec.fixEpochMs,
        );
        if (fixMs !== null && fixMs > 0) {
          tsSec =
            fixMs > 10_000_000_000
              ? Math.round((fixMs / 1000) * 10) / 10
              : Math.round(fixMs * 10) / 10;
        }
        if (tsSec === null) {
          const timePos = finiteNum(rec.time_position);
          if (timePos !== null && timePos > 0) {
            tsSec =
              timePos > 10_000_000_000
                ? Math.round((timePos / 1000) * 10) / 10
                : Math.round(timePos * 10) / 10;
          }
        }
        if (tsSec === null) {
          const seenPos = finiteNum(rec.seen_pos);
          if (seenPos !== null && seenPos >= 0) {
            const pollRefSec =
              finiteNum(rec.pollServerEpoch ?? rec.now) ?? fallbackSec;
            const refSec =
              pollRefSec > 10_000_000_000 ? pollRefSec / 1000 : pollRefSec;
            tsSec = Math.round((refSec - seenPos) * 10) / 10;
          }
        }
        if (tsSec === null) {
          const rawTs = finiteNum(rec.last_contact ?? rec.timestamp ?? rec.t);
          tsSec =
            rawTs !== null
              ? rawTs > 10_000_000_000
                ? Math.round((rawTs / 1000) * 10) / 10
                : Math.round(rawTs * 10) / 10
              : fallbackSec;
        }
        const baroM =
          finiteNum(rec.altitude) ??
          (finiteNum(rec.altitudeFt) !== null
            ? finiteNum(rec.altitudeFt) * 0.3048
            : finiteNum(rec.altMeters));
        const renderM = finiteNum(rec.renderAltitudeM);
        const altM = baroM !== null ? baroM : (renderM ?? 0);
        const altDatum =
          baroM !== null ? 'baro' : renderM !== null ? 'ellipsoidal' : 'baro';
        const speedMps = finiteNum(rec.velocity ?? rec.speedMps);
        const speedKt =
          finiteNum(rec.speedKt) ??
          (speedMps !== null ? speedMps * 1.943844 : null);
        const headingDeg = finiteNum(
          rec.true_track ?? rec.track ?? rec.heading,
        );
        if (
          recordTuple(
            'aircraft',
            icao,
            [tsSec, lon, lat, altM, speedKt, headingDeg, altDatum],
            tsMs,
          )
        ) {
          recorded += 1;
        }
      } else {
        const mmsi = String(rec.mmsi || rec.id || idKey || '')
          .replace(/\D/g, '')
          .trim();
        if (!/^\d{5,10}$/.test(mmsi)) return;
        const vis = typeof getVisual === 'function' ? getVisual(rec) : null;
        const lat = finiteNum(vis?.drawnLat ?? rec.lat ?? rec.latitude);
        const lon = finiteNum(vis?.drawnLon ?? rec.lon ?? rec.longitude);
        if (lat === null || lon === null) return;
        const rawTs = finiteNum(
          rec.lastPositionEpoch ?? rec.posEpochSec ?? rec.timestamp ?? rec.t,
        );
        const tsSec =
          rawTs !== null
            ? rawTs > 10_000_000_000
              ? Math.floor(rawTs / 1000)
              : Math.floor(rawTs)
            : Math.floor(fallbackSec);
        const speedKt = finiteNum(rec.speed ?? rec.speedKt ?? rec.sog);
        const headingDeg = finiteNum(rec.heading ?? rec.course ?? rec.cog);
        if (
          recordTuple(
            'vessel',
            mmsi,
            [tsSec, lon, lat, 0, speedKt, headingDeg, null],
            tsMs,
          )
        ) {
          recorded += 1;
        }
      }
    };

    if (recordsIterable instanceof Map) {
      for (const [idKey, rec] of recordsIterable.entries()) {
        iterateItem(idKey, rec);
      }
    } else if (Array.isArray(recordsIterable)) {
      for (let i = 0; i < recordsIterable.length; i += 1) {
        iterateItem(null, recordsIterable[i]);
      }
    }
    return {
      recorded,
      totalContacts: contacts.size,
      throttled: false,
    };
  }

  function getPoints(kind, id) {
    const k = kind === 'vessel' ? 'vessel' : 'aircraft';
    const key = `${k}:${String(id || '')
      .trim()
      .toLowerCase()}`;
    const entry = contacts.get(key);
    if (!entry || entry.tuples.length === 0) return [];
    const out = [];
    for (let i = 0; i < entry.tuples.length; i += 1) {
      const tup = entry.tuples[i];
      const altVal = tup[3] ?? 0;
      out.push({
        t: tup[0],
        lon: tup[1],
        lat: tup[2],
        altMeters: altVal,
        ...(tup[6] === 'ellipsoidal'
          ? { altDatum: 'ellipsoidal', renderAltM: altVal }
          : { baroAltM: altVal }),
        ...(tup[4] !== null && tup[4] !== undefined ? { speed: tup[4] } : {}),
        ...(tup[5] !== null && tup[5] !== undefined
          ? { heading: tup[5], trackDeg: tup[5] }
          : {}),
        source: 'passive_client_tap',
      });
    }
    return out;
  }

  function getStats() {
    return {
      contactCount: contacts.size,
      maxContacts,
      maxPoints,
      minCadenceMs,
      totalSamplesRecorded,
      lastTapAt: { ...lastTapAt },
    };
  }

  function clear() {
    contacts.clear();
    lastTapAt.aircraft = -Infinity;
    lastTapAt.vessel = -Infinity;
  }

  return {
    tapSnapshot,
    recordTuple,
    getPoints,
    getStats,
    clear,
  };
}

/**
 * Stage 3.0.5 / 3.0.8 — Circuit-Loop-Safe Hard-Lock Trail Geometry to Rendered
 * Craft Icon (`P_icon`, `OXJ` fix):
 *  1. Timestamp clip: discard any breadcrumb with `t_i > t_icon` (when `t_icon > 0`).
 *  2. NEVER delete historical breadcrumbs in the forward half-plane (`dot > 0`)!
 *     Apply tail-anchor clearance trimming ONLY to the final 1–2 poll fixes
 *     immediately preceding `P_icon` (`index >= N - 2`, `dt <= 15s`,
 *     `distFromMesh < 1,200 m`, and local segment deflection `< 25°`) so
 *     `90°–360°` training circuits, holding patterns, SID turns, and helicopter
 *     orbits remain 100% intact when an aircraft turns back toward earlier fixes.
 *  3. Exact tail termination (zero gap): whenever `>= 1` valid prior breadcrumb
 *     remains, append `P_icon` (preserving decoupled `renderAltM` and `baroAltM`)
 *     as the exact final vertex so the polyline meets the 3D icon flush (`0.0 m`).
 *  4. 1-Point Direct Origin-Arc Continuity (`CES740` fix): when `0` distinct prior
 *     breadcrumbs remain, set `directOriginArcToIcon: true`.
 */
export function lockTrailToRenderedIcon(
  points = [],
  iconState = null,
  {
    maxTailPollFixes = TAIL_TRIM_MAX_POLL_FIXES,
    maxTailDtSec = TAIL_TRIM_MAX_DT_SEC,
    maxTailDistM = TAIL_TRIM_MAX_DIST_M,
    maxTailDeflectionDeg = TAIL_TRIM_MAX_DEFLECTION_DEG,
    minSepM = ICON_TAIL_MIN_SEP_M,
  } = {},
) {
  const valid = Array.isArray(points)
    ? points
        .filter((p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon))
        .sort((a, b) => (a.t || 0) - (b.t || 0))
    : [];

  const iconLat = finiteNum(iconState?.lat ?? iconState?.latitude);
  const iconLon = finiteNum(iconState?.lon ?? iconState?.longitude);
  if (
    iconLat === null ||
    iconLon === null ||
    Math.abs(iconLat) > 90 ||
    Math.abs(iconLon) > 180 ||
    (iconLat === 0 && iconLon === 0)
  ) {
    return {
      points: valid,
      priorCount: valid.length,
      iconPoint: null,
      directOriginArcToIcon: false,
      strippedFutureCount: 0,
      strippedNoseOvershootCount: 0,
      strippedNearIconCount: 0,
      tailGapMeters: 0,
    };
  }

  const iconAltM =
    finiteNum(
      iconState?.renderAltitudeM ?? iconState?.altMeters ?? iconState?.altitude,
    ) ??
    (valid.length > 0 && Number.isFinite(valid[valid.length - 1].altMeters)
      ? valid[valid.length - 1].altMeters
      : 0);
  const iconBaroAltM =
    finiteNum(
      iconState?.baroAltM ??
        iconState?.baroAltitudeM ??
        (finiteNum(iconState?.baroAltFt ?? iconState?.altFt) !== null
          ? finiteNum(iconState?.baroAltFt ?? iconState?.altFt) * 0.3048
          : null),
    ) ??
    (valid.length > 0
      ? resolveVertexBaroAltM(valid[valid.length - 1])
      : iconAltM);
  const rawTIcon = finiteNum(
    iconState?.tIconSec ?? iconState?.t ?? iconState?.lastPositionEpoch,
  );
  const tIconSec =
    rawTIcon !== null && rawTIcon > 0
      ? rawTIcon > 10_000_000_000
        ? Math.floor(rawTIcon / 1000)
        : Math.floor(rawTIcon)
      : 0;
  const rawHeading = finiteNum(
    iconState?.headingDeg ??
      iconState?.trackDeg ??
      iconState?.heading ??
      iconState?.track ??
      iconState?.course,
  );
  const headingDeg =
    rawHeading !== null ? ((rawHeading % 360) + 360) % 360 : null;

  const iconPoint = {
    t: tIconSec > 0 ? tIconSec : Math.floor(Date.now() / 1000),
    lat: Math.round(iconLat * 1e6) / 1e6,
    lon: Math.round(iconLon * 1e6) / 1e6,
    altMeters: Math.max(0, Math.round(iconAltM)),
    renderAltM: Math.max(0, Math.round(iconAltM * 10) / 10),
    baroAltM:
      iconState?.onGround === true
        ? 0
        : Math.max(0, Math.round(iconBaroAltM * 10) / 10),
    ...(headingDeg !== null
      ? {
          heading: Math.round(headingDeg * 10) / 10,
          trackDeg: Math.round(headingDeg * 10) / 10,
        }
      : {}),
    ...(iconState?.onGround === true ? { onGround: true } : {}),
    source: 'rendered_icon_lock',
  };

  // 1. Timestamp clip: discard any server/Upstash breadcrumb newer than t_icon
  const timeValid = [];
  let strippedFutureCount = 0;
  for (let i = 0; i < valid.length; i += 1) {
    const pt = valid[i];
    if (tIconSec > 0 && Number.isFinite(pt.t) && pt.t > tIconSec) {
      strippedFutureCount += 1;
      continue;
    }
    timeValid.push(pt);
  }

  // 2. Stage 3.0.8 Circuit-Loop-Safe Tail-Anchor Clearance Trimming:
  // ONLY inspect the final 1–2 poll fixes (`index >= N - 2`) within `dt <= 15s`,
  // `dist < 1,200 m`, and local segment deflection `< 25°`. NEVER scan backward
  // through historical breadcrumbs in the forward half-plane!
  const cosLat = Math.cos((iconLat * Math.PI) / 180);
  const degToRad = Math.PI / 180;
  const hasHeading = headingDeg !== null;
  const hdgRad = hasHeading ? headingDeg * degToRad : 0;
  const uEast = hasHeading ? Math.sin(hdgRad) : 0;
  const uNorth = hasHeading ? Math.cos(hdgRad) : 0;

  const dotAheadOfIcon = (pt) => {
    const eastM =
      shortestDeltaLon(iconLon, pt.lon) * degToRad * EARTH_RADIUS_M * cosLat;
    const northM = (pt.lat - iconLat) * degToRad * EARTH_RADIUS_M;
    return eastM * uEast + northM * uNorth;
  };

  const rawCount = timeValid.length;
  const tailFloorIdx = Math.max(
    0,
    rawCount - Math.max(1, Math.round(maxTailPollFixes)),
  );
  let endIdx = rawCount;
  let strippedNearIconCount = 0;
  let strippedNoseOvershootCount = 0;

  while (endIdx > tailFloorIdx) {
    const pt = timeValid[endIdx - 1];
    const distM = haversineMeters(pt.lat, pt.lon, iconLat, iconLon);
    const dtFromIcon =
      tIconSec > 0 && Number.isFinite(pt.t) ? tIconSec - pt.t : 0;
    if (dtFromIcon > maxTailDtSec) break;

    if (distM < minSepM) {
      endIdx -= 1;
      strippedNearIconCount += 1;
      continue;
    }

    if (hasHeading && distM < maxTailDistM && dotAheadOfIcon(pt) > 0) {
      let localDeflDeg = 0;
      if (endIdx >= 2) {
        const prevPt = timeValid[endIdx - 2];
        if (haversineMeters(prevPt.lat, prevPt.lon, pt.lat, pt.lon) >= 5) {
          localDeflDeg = angleDiffDeg(
            initialBearingDeg(prevPt, pt),
            headingDeg,
          );
        }
      }
      if (localDeflDeg < maxTailDeflectionDeg) {
        endIdx -= 1;
        strippedNoseOvershootCount += 1;
        continue;
      }
    }
    break;
  }

  const priorPoints = timeValid.slice(0, endIdx);
  const priorCount = priorPoints.length;

  // 3 & 4. Exact tail termination vs 1-Point Direct Origin-Arc Continuity
  if (priorCount === 0) {
    return {
      points: [iconPoint],
      priorCount: 0,
      iconPoint,
      directOriginArcToIcon: true,
      strippedFutureCount,
      strippedNoseOvershootCount,
      strippedNearIconCount,
      tailGapMeters: 0,
    };
  }

  const locked = [...priorPoints, iconPoint];
  return {
    points: locked,
    priorCount,
    iconPoint,
    directOriginArcToIcon: false,
    strippedFutureCount,
    strippedNoseOvershootCount,
    strippedNearIconCount,
    tailGapMeters: 0,
  };
}

/**
 * Stage 3.0.5 / 3.1 Gate 1C — Honest Airborne-Only `TAKEOFF` vs `<ORIGIN> DEP`
 * vs `TRACK START · FLxxx / xxxx ft` classification and departure-airport
 * dashed geodesic origin arc builder:
 *  - Renders `<CALLSIGN> TAKEOFF` ONLY when the aircraft is currently airborne
 *    (`!onGround && altFt > 100`, blocking parked/landed airframes like `MMF19`)
 *    AND its earliest observed fix began `<= 400 ft` within `8 km` of an
 *    airport/helipad.
 *  - Prefers `<ORIGIN> DEP` whenever an origin airport is resolved (`JST577`).
 */
export function classifyAircraftOrigin(
  points = [],
  {
    callsign = '',
    originAirport = null,
    serverOriginStatus = null,
    arcColor = '#F59E0B',
    directOriginArcToIcon = false,
    iconPoint = null,
    currentOnGround = null,
    currentAltFt = null,
    isCurrentlyAirborne = null,
    nearestAirfieldDistKm = null,
    altitudeScale = 1,
    altitudeOffsetM = 0,
  } = {},
) {
  const list = Array.isArray(points) ? points : [];
  const first =
    directOriginArcToIcon &&
    iconPoint &&
    Number.isFinite(iconPoint.lat) &&
    Number.isFinite(iconPoint.lon)
      ? iconPoint
      : list.length > 0
        ? list[0]
        : iconPoint &&
            Number.isFinite(iconPoint.lat) &&
            Number.isFinite(iconPoint.lon)
          ? iconPoint
          : null;
  const latest =
    iconPoint &&
    Number.isFinite(iconPoint.lat) &&
    Number.isFinite(iconPoint.lon)
      ? iconPoint
      : list.length > 0
        ? list[list.length - 1]
        : first;
  const cleanCall = sanitizeAircraftDisplayCallsign(callsign);
  const prefix = cleanCall ? `${cleanCall} ` : '';
  if (!first) {
    return {
      startsOnGround: false,
      isCurrentlyAirborne: false,
      suppressTakeoffPill: false,
      preferOriginDep: false,
      firstAltFeet: null,
      labelKind: 'TRACK_START',
      originLabel: `${prefix}TRACK START`,
      originArc: null,
    };
  }
  const firstBaroM =
    finiteNum(first.baroAltM) ??
    (finiteNum(first.altMeters) !== null ? finiteNum(first.altMeters) : null);
  const firstAltFeet =
    first.onGround === true
      ? 0
      : finiteNum(first.baroAltFt) !== null
        ? Math.round(finiteNum(first.baroAltFt))
        : firstBaroM !== null
          ? Math.round(firstBaroM * FEET_PER_METER)
          : null;

  const latestBaroM = latest
    ? (finiteNum(latest.baroAltM) ??
      (finiteNum(latest.altMeters) !== null
        ? finiteNum(latest.altMeters)
        : null))
    : null;
  const effCurrentAltFt =
    finiteNum(currentAltFt) ??
    (latest?.onGround === true
      ? 0
      : finiteNum(latest?.baroAltFt) !== null
        ? Math.round(finiteNum(latest.baroAltFt))
        : latestBaroM !== null
          ? Math.round(latestBaroM * FEET_PER_METER)
          : null);
  const effOnGround =
    currentOnGround === true ||
    (currentOnGround !== false &&
      (latest?.onGround === true ||
        (effCurrentAltFt !== null &&
          effCurrentAltFt <= TAKEOFF_MIN_AIRBORNE_ALT_FT)));
  const effAirborne =
    typeof isCurrentlyAirborne === 'boolean'
      ? isCurrentlyAirborne && !effOnGround
      : !effOnGround &&
        (effCurrentAltFt === null ||
          effCurrentAltFt > TAKEOFF_MIN_AIRBORNE_ALT_FT);

  const originDistKm =
    originAirport &&
    Number.isFinite(originAirport.lat) &&
    Number.isFinite(originAirport.lon)
      ? haversineMeters(
          originAirport.lat,
          originAirport.lon,
          first.lat,
          first.lon,
        ) / 1000
      : null;
  const withinAirfieldRadius = Number.isFinite(nearestAirfieldDistKm)
    ? nearestAirfieldDistKm <= TAKEOFF_AIRFIELD_RADIUS_KM
    : originDistKm !== null
      ? originDistKm <= TAKEOFF_AIRFIELD_RADIUS_KM
      : typeof serverOriginStatus?.nearAirfield === 'boolean'
        ? serverOriginStatus.nearAirfield
        : true;

  const firstWithinTakeoffThreshold = Boolean(
    first.onGround === true ||
    (firstAltFeet !== null && firstAltFeet <= TAKEOFF_MAX_FIRST_ALT_FEET),
  );
  const startsOnGround = Boolean(
    !directOriginArcToIcon &&
    effAirborne &&
    firstWithinTakeoffThreshold &&
    withinAirfieldRadius,
  );

  const depCode =
    originAirport &&
    Number.isFinite(originAirport.lat) &&
    Number.isFinite(originAirport.lon)
      ? originAirport.iata || originAirport.icao || originAirport.code || ''
      : '';
  const preferOriginDep = Boolean(startsOnGround && depCode);

  let labelKind = 'TRACK_START';
  let originLabel = `${prefix}TAKEOFF`;
  let suppressTakeoffPill = false;
  if (!effAirborne) {
    labelKind = 'GROUNDED';
    originLabel = '';
    suppressTakeoffPill = true;
  } else if (preferOriginDep) {
    labelKind = 'ORIGIN_DEP';
    originLabel = `${depCode} DEP`; // i18n-ignore: aviation departure code
  } else if (startsOnGround) {
    labelKind = 'TAKEOFF';
    originLabel = `${prefix}TAKEOFF`;
  } else {
    labelKind = 'TRACK_START';
    if (firstAltFeet !== null && firstAltFeet >= 10_000) {
      const fl = String(Math.round(firstAltFeet / 100)).padStart(3, '0');
      originLabel = `${prefix}TRACK START · FL${fl}`;
    } else if (firstAltFeet !== null && firstAltFeet > 0) {
      originLabel = `${prefix}TRACK START · ${firstAltFeet} ft`;
    } else {
      originLabel = `${prefix}TRACK START`;
    }
  }

  const effAltScale =
    Number.isFinite(altitudeScale) && altitudeScale > 0 ? altitudeScale : 1;
  const effAltOffset = Number.isFinite(altitudeOffsetM) ? altitudeOffsetM : 0;
  const rawFirstAltM = resolveVertexRenderAltM(first);
  const fallbackLatestAltM = latest ? resolveVertexRenderAltM(latest) : 0;
  const baseJoinAltM =
    rawFirstAltM > 0 ? rawFirstAltM : Math.max(0, fallbackLatestAltM);
  const matchedJoinAltM = Math.max(
    0,
    Math.round(baseJoinAltM * effAltScale + effAltOffset),
  );

  let originArc = null;
  if (effAirborne && !startsOnGround) {
    if (
      originAirport &&
      Number.isFinite(originAirport.lat) &&
      Number.isFinite(originAirport.lon)
    ) {
      const distKm =
        originDistKm !== null
          ? originDistKm
          : haversineMeters(
              originAirport.lat,
              originAirport.lon,
              first.lat,
              first.lon,
            ) / 1000;
      if (distKm > ORIGIN_ARC_MIN_DISTANCE_KM) {
        const effDep = depCode || 'DEP';
        originArc = {
          fromCode: effDep,
          fromName: originAirport.name || effDep,
          fromLat: originAirport.lat,
          fromLon: originAirport.lon,
          toLat: first.lat,
          toLon: first.lon,
          toAltMeters: matchedJoinAltM,
          joinAltitudeMatched: true,
          distanceKm: Math.round(distKm * 10) / 10,
          label: `${effDep} DEP`, // i18n-ignore: aviation departure code
          color: arcColor,
          directToIcon: Boolean(directOriginArcToIcon),
        };
      }
    } else if (
      serverOriginStatus?.originArc &&
      Number.isFinite(serverOriginStatus.originArc.fromLat) &&
      Number.isFinite(serverOriginStatus.originArc.fromLon)
    ) {
      const sArc = serverOriginStatus.originArc;
      const distKm =
        haversineMeters(sArc.fromLat, sArc.fromLon, first.lat, first.lon) /
        1000;
      if (distKm > ORIGIN_ARC_MIN_DISTANCE_KM) {
        originArc = {
          fromCode: sArc.fromCode || '',
          fromName: sArc.fromName || '',
          fromLat: sArc.fromLat,
          fromLon: sArc.fromLon,
          toLat: first.lat,
          toLon: first.lon,
          toAltMeters: matchedJoinAltM,
          joinAltitudeMatched: true,
          distanceKm: Math.round(distKm * 10) / 10,
          label: sArc.label || `${sArc.fromCode || 'ORIG'} DEP`, // i18n-ignore: aviation departure code
          color: arcColor,
          directToIcon: Boolean(directOriginArcToIcon),
        };
      }
    }
  }

  return {
    startsOnGround,
    isCurrentlyAirborne: effAirborne,
    suppressTakeoffPill,
    preferOriginDep,
    originDepMarker:
      preferOriginDep && originAirport
        ? {
            code: depCode,
            label: `${depCode} DEP`, // i18n-ignore: aviation departure code
            lat: originAirport.lat,
            lon: originAirport.lon,
          }
        : null,
    firstAltFeet,
    labelKind,
    originLabel,
    originArc,
  };
}

/**
 * Stage 3.0.5 / 3.0.8 — Hard `2.2 kt` Physical Guard + Strict `>= 5.0 km / >= 4.0 kt`
 * Transit Gate on `ANCHORED` Vessels & AMSA ATON Beacons (`MSC KATYA R.`,
 * `V GAS OHIO`, & `CLEAROCEAN MARAUDER` fix):
 *  - UNCONDITIONAL HARD PHYSICAL SPEED GUARD: if `!Number.isFinite(speedKt) || speedKt > 2.2`,
 *    NEVER classify as `ANCHORED` or `ATON` regardless of `navStatus`, `destination`,
 *    or point spread!
 *  - Below `<= 2.2 kt` (non-ATON), classifies `ANCHORED` ONLY when:
 *    `(speedKt <= 1.8 || ((navStatus in [1, 5] || FOR_ORDER/ANCHOR dest) && speedKt <= 2.2))`
 *    AND `(speedKt <= 0.5 || navStatus in [1, 5] || (distinctFixes >= 2 && spanSec >= 600 && boundingRadiusM <= 1800))`.
 *  - Requires `>= 4` consecutive fixes with `speed >= 4.0 kt` covering `>= 5.0 km`
 *    net displacement away from the current hull within the past `6 hours`.
 */
export function filterClientVesselAnchorJitter(
  points = [],
  speedKt = null,
  {
    jitterRadiusM = ANCHOR_JITTER_RADIUS_M,
    swingRadiusM = ANCHOR_APPROACH_ZONE_RADIUS_M,
    minDisplacementM = ANCHOR_TRANSIT_MIN_DISPLACEMENT_M,
    transitMinFixes = ANCHOR_TRANSIT_MIN_FIXES,
    transitMinSpeedKt = ANCHOR_TRANSIT_MIN_SPEED_KT,
    approachDropSpeedKt = ANCHOR_APPROACH_DROP_SPEED_KT,
    anchorSpeedKt = ANCHOR_SPEED_THRESHOLD_KT,
    swellSpeedKt = ANCHOR_SWELL_SPEED_KT,
    orderSpeedKt = ANCHOR_ORDER_SPEED_KT,
    preHistoryMaxSec = ANCHOR_PRE_HISTORY_MAX_SEC,
    isStationaryBeacon = false,
    mmsi = '',
    name = '',
    destination = '',
    navStatus = null,
    shipType = '',
    aisMsgType = null,
    isVirtual = false,
    nowSec = null,
  } = {},
) {
  const sorted = Array.isArray(points)
    ? [...points]
        .filter((p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon))
        .sort((a, b) => (a.t || 0) - (b.t || 0))
    : [];
  const latestSpeed =
    speedKt !== null &&
    speedKt !== undefined &&
    Number.isFinite(Number(speedKt))
      ? Number(speedKt)
      : sorted.length > 0 && Number.isFinite(sorted[sorted.length - 1].speed)
        ? sorted[sorted.length - 1].speed
        : null;

  // Stage 3.0.8 UNCONDITIONAL PHYSICAL SPEED GUARD:
  // If `!Number.isFinite(speedKt) || speedKt > 2.2`, NEVER classify as ANCHORED or ATON!
  const physicallyBlockedFromAnchor =
    latestSpeed === null ||
    !Number.isFinite(latestSpeed) ||
    latestSpeed > ANCHOR_HARD_SPEED_GUARD_KT;

  if (!physicallyBlockedFromAnchor) {
    const aton = classifyClientVesselAton({
      mmsi,
      name,
      shipType,
      aisMsgType,
      speedKt: latestSpeed,
      isVirtual,
    });
    if (aton.isAton) {
      const anchorRef = sorted.length > 0 ? sorted[sorted.length - 1] : null;
      return {
        points: [],
        isAton: true,
        isAnchored: true,
        totalDisplacementMeters: 0,
        suppressWakeSpike: true,
        hasExternalApproach: false,
        hasVerifiedRecentTransit: false,
        hideStartDot: true,
        anchorPosition: anchorRef,
        statusBadge: 'NAVIGATION AID (ATON)',
        cardStatusBadge: 'NAVIGATION AID (ATON)',
        suppressAnchoredBillboard: true,
      };
    }
  }

  const navStatusNum = finiteNum(navStatus);
  const isNavAnchored = navStatusNum === 1 || navStatusNum === 5;
  const isOrderDest = ANCHOR_DEST_RE.test(String(destination || ''));

  const anchorRef = sorted.length > 0 ? sorted[sorted.length - 1] : null;
  let distinctFixes = 0;
  let boundingRadiusM = 0;
  for (let i = 0; i < sorted.length; i += 1) {
    const pt = sorted[i];
    if (
      i === 0 ||
      Math.abs((pt.t || 0) - (sorted[i - 1].t || 0)) >= 1 ||
      pt.lat !== sorted[i - 1].lat ||
      pt.lon !== sorted[i - 1].lon
    ) {
      distinctFixes += 1;
    }
    if (anchorRef) {
      const d = haversineMeters(pt.lat, pt.lon, anchorRef.lat, anchorRef.lon);
      if (d > boundingRadiusM) boundingRadiusM = d;
    }
  }
  const spanSec =
    sorted.length >= 2
      ? Math.max(0, (sorted[sorted.length - 1].t || 0) - (sorted[0].t || 0))
      : 0;

  const isAnchored =
    !physicallyBlockedFromAnchor &&
    (Boolean(isStationaryBeacon) ||
      ((latestSpeed <= swellSpeedKt ||
        ((isNavAnchored || isOrderDest) && latestSpeed <= orderSpeedKt)) &&
        (latestSpeed <= anchorSpeedKt ||
          isNavAnchored ||
          (distinctFixes >= 2 &&
            spanSec >= ANCHOR_MIN_SPAN_SEC &&
            boundingRadiusM <= ANCHOR_BOUNDING_RADIUS_M))));

  const badgeLabel = isAnchored
    ? isStationaryBeacon
      ? 'STATIONARY'
      : 'ANCHORED'
    : null;

  if (sorted.length === 0) {
    return {
      points: [],
      isAton: false,
      isAnchored,
      totalDisplacementMeters: 0,
      suppressWakeSpike: isAnchored,
      hasExternalApproach: false,
      hasVerifiedRecentTransit: false,
      hideStartDot: isAnchored,
      anchorPosition: null,
      statusBadge: badgeLabel,
      cardStatusBadge: badgeLabel,
      suppressAnchoredBillboard: isAnchored,
    };
  }

  if (!isAnchored) {
    const microFiltered = [];
    for (let i = 0; i < sorted.length; i += 1) {
      const pt = sorted[i];
      if (microFiltered.length === 0) {
        microFiltered.push(pt);
        continue;
      }
      const prev = microFiltered[microFiltered.length - 1];
      const stepM = haversineMeters(prev.lat, prev.lon, pt.lat, pt.lon);
      const ptStationary =
        pt.speed !== undefined && pt.speed !== null && pt.speed < anchorSpeedKt;
      if (ptStationary && stepM < jitterRadiusM) continue;
      microFiltered.push(pt);
    }
    let maxDispM = 0;
    for (let i = 0; i < microFiltered.length; i += 1) {
      const d = haversineMeters(
        microFiltered[i].lat,
        microFiltered[i].lon,
        anchorRef.lat,
        anchorRef.lon,
      );
      if (d > maxDispM) maxDispM = d;
    }
    return {
      points: microFiltered,
      isAton: false,
      isAnchored: false,
      totalDisplacementMeters: Math.round(maxDispM),
      suppressWakeSpike: false,
      hasExternalApproach: false,
      hasVerifiedRecentTransit: false,
      hideStartDot: false,
      anchorPosition: anchorRef,
      statusBadge: null,
      cardStatusBadge: null,
      suppressAnchoredBillboard: false,
    };
  }

  let rawMaxDispM = 0;
  for (let i = 0; i < sorted.length; i += 1) {
    const d = haversineMeters(
      sorted[i].lat,
      sorted[i].lon,
      anchorRef.lat,
      anchorRef.lon,
    );
    if (d > rawMaxDispM) rawMaxDispM = d;
  }

  const effNowSec =
    finiteNum(nowSec) !== null
      ? Math.max(finiteNum(nowSec), anchorRef.t || 0)
      : anchorRef.t || Math.floor(Date.now() / 1000);
  const cutoffSec = effNowSec - preHistoryMaxSec;

  const recentFixes = [];
  for (let i = 0; i < sorted.length; i += 1) {
    const pt = sorted[i];
    if (Number.isFinite(pt.t) && pt.t >= cutoffSec) {
      recentFixes.push(pt);
    }
  }

  const fixSpeeds = new Array(recentFixes.length);
  for (let i = 0; i < recentFixes.length; i += 1) {
    const pt = recentFixes[i];
    const explicitSpd = finiteNum(pt.speed);
    if (explicitSpd !== null && explicitSpd >= 0) {
      fixSpeeds[i] = explicitSpd;
      continue;
    }
    if (i > 0) {
      const prev = recentFixes[i - 1];
      const dt = (pt.t || 0) - (prev.t || 0);
      if (dt > 0 && dt <= 3_600) {
        const distM = haversineMeters(prev.lat, prev.lon, pt.lat, pt.lon);
        fixSpeeds[i] = (distM / dt) * 1.943844;
        continue;
      }
    }
    fixSpeeds[i] = 0;
  }

  let bestRunStart = -1;
  let bestRunEnd = -1;
  let runStart = -1;
  let runMaxHullDist = 0;

  const flushRun = (startIdx, endIdx, maxHullDist) => {
    const len = endIdx - startIdx + 1;
    if (len >= transitMinFixes && maxHullDist >= minDisplacementM) {
      bestRunStart = startIdx;
      bestRunEnd = endIdx;
    }
  };

  for (let i = 0; i < recentFixes.length; i += 1) {
    if (fixSpeeds[i] >= transitMinSpeedKt) {
      if (runStart === -1) {
        runStart = i;
        runMaxHullDist = 0;
      }
      const dHull = haversineMeters(
        recentFixes[i].lat,
        recentFixes[i].lon,
        anchorRef.lat,
        anchorRef.lon,
      );
      if (dHull > runMaxHullDist) runMaxHullDist = dHull;
    } else if (runStart !== -1) {
      flushRun(runStart, i - 1, runMaxHullDist);
      runStart = -1;
      runMaxHullDist = 0;
    }
  }
  if (runStart !== -1) {
    flushRun(runStart, recentFixes.length - 1, runMaxHullDist);
  }

  if (bestRunStart === -1) {
    return {
      points: [],
      isAton: false,
      isAnchored: true,
      totalDisplacementMeters: Math.round(rawMaxDispM),
      suppressWakeSpike: true,
      hasExternalApproach: false,
      hasVerifiedRecentTransit: false,
      hideStartDot: true,
      anchorPosition: anchorRef,
      statusBadge: badgeLabel,
      cardStatusBadge: badgeLabel,
      suppressAnchoredBillboard: true,
    };
  }

  let approachEndIdx = bestRunEnd;
  for (let i = bestRunEnd + 1; i < recentFixes.length - 1; i += 1) {
    const pt = recentFixes[i];
    const distToHullM = haversineMeters(
      pt.lat,
      pt.lon,
      anchorRef.lat,
      anchorRef.lon,
    );
    if (distToHullM <= swingRadiusM && fixSpeeds[i] < approachDropSpeedKt) {
      break;
    }
    if (fixSpeeds[i] < approachDropSpeedKt) {
      break;
    }
    approachEndIdx = i;
  }

  const approach = recentFixes.slice(bestRunStart, approachEndIdx + 1);
  // Strip any trailing < 3.0 kt fixes inside the 2,000 m anchorage radius
  while (approach.length > 1) {
    const lastIdx = bestRunStart + approach.length - 1;
    const lastPt = approach[approach.length - 1];
    const distToHullM = haversineMeters(
      lastPt.lat,
      lastPt.lon,
      anchorRef.lat,
      anchorRef.lon,
    );
    if (
      distToHullM <= swingRadiusM &&
      (fixSpeeds[lastIdx] < approachDropSpeedKt || distToHullM < 25)
    ) {
      approach.pop();
    } else {
      break;
    }
  }

  // Stage 3.0.7 — Anchor-Set Hull V-Hook Trim (`CSK VALIANT` fix):
  // Drop any final pre-hull vertex inside the anchorage approach zone that
  // creates a `> 40°` course-reversal V-hook against the swung hull icon.
  let trimmedAnchorVHookCount = 0;
  while (approach.length >= 2) {
    const preHull = approach[approach.length - 1];
    const prevPre = approach[approach.length - 2];
    const distToHullM = haversineMeters(
      preHull.lat,
      preHull.lon,
      anchorRef.lat,
      anchorRef.lon,
    );
    if (distToHullM < 15) {
      approach.pop();
      continue;
    }
    if (distToHullM > 3_500) break;
    const segDistM = haversineMeters(
      prevPre.lat,
      prevPre.lon,
      preHull.lat,
      preHull.lon,
    );
    if (segDistM < 10) {
      approach.pop();
      continue;
    }
    const approachBrg = initialBearingDeg(prevPre, preHull);
    const finalLegBrg = initialBearingDeg(preHull, anchorRef);
    const hookAngleDeg = angleDiffDeg(approachBrg, finalLegBrg);
    if (hookAngleDeg > ANCHOR_VHOOK_MAX_ANGLE_DEG) {
      approach.pop();
      trimmedAnchorVHookCount += 1;
    } else {
      break;
    }
  }

  const tail = approach[approach.length - 1];
  if (
    !tail ||
    tail.lat !== anchorRef.lat ||
    tail.lon !== anchorRef.lon ||
    tail.t !== anchorRef.t
  ) {
    approach.push(anchorRef);
  }

  let maxApproachDispM = 0;
  for (let i = 0; i < approach.length; i += 1) {
    const d = haversineMeters(
      approach[i].lat,
      approach[i].lon,
      anchorRef.lat,
      anchorRef.lon,
    );
    if (d > maxApproachDispM) maxApproachDispM = d;
  }

  return {
    points: approach,
    isAton: false,
    isAnchored: true,
    totalDisplacementMeters: Math.round(maxApproachDispM),
    suppressWakeSpike: false,
    hasExternalApproach: true,
    hasVerifiedRecentTransit: true,
    hideStartDot: false,
    anchorPosition: anchorRef,
    statusBadge: badgeLabel,
    cardStatusBadge: badgeLabel,
    suppressAnchoredBillboard: true,
    trimmedAnchorVHookCount,
  };
}

/**
 * Zero-allocation in-place de-cluttering of overlapping stationary (`< 0.5 kt`)
 * port-berth vessel detection callouts (`P.T. KOTOR` harbor pile-ups) plus
 * AMSA ATON suppression above `25 km` slant range and far-slant (`> 90 km`)
 * unnamed `MMSI <digits>` text pill suppression while keeping all icons
 * interactive on tap.
 */
export function declutterStationaryVesselLabels(
  objects,
  selectedId = null,
  cameraHeightM = 20_000,
) {
  if (!Array.isArray(objects) || objects.length === 0) return 0;
  const altM =
    typeof cameraHeightM === 'number' && Number.isFinite(cameraHeightM)
      ? cameraHeightM
      : 20_000;
  if (altM < 1_500) return 0;

  let cellDeg = 0.008;
  if (altM >= 350_000) cellDeg = 0.35;
  else if (altM >= 80_000) cellDeg = 0.12;
  else if (altM >= 15_000) cellDeg = 0.035;

  const invCell = 1 / cellDeg;
  let suppressed = 0;
  _occupiedVesselCells.clear();

  for (let i = 0; i < objects.length; i += 1) {
    const obj = objects[i];
    if (!obj || obj.skipLabel) continue;
    if (selectedId != null && obj.sourceId === selectedId) continue;

    // Phase 3B.3 / 3B.3.1 (1G / 2B): Suppress unselected background vessel pills
    // behind the bottom-center LIVE clock pill OR top-left Search bar (`x < 350 && y < 138`).
    if (
      typeof obj.lat === 'number' &&
      typeof obj.lon === 'number' &&
      ((typeof globalThis.__OLIV_IS_IN_LIVE_CLOCK_ZONE__ === 'function' &&
        globalThis.__OLIV_IS_IN_LIVE_CLOCK_ZONE__(obj.lat, obj.lon)) ||
        (typeof globalThis.__OLIV_IS_IN_TOP_LEFT_SEARCH_ZONE__ === 'function' &&
          globalThis.__OLIV_IS_IN_TOP_LEFT_SEARCH_ZONE__(obj.lat, obj.lon)))
    ) {
      obj.skipLabel = true;
      suppressed += 1;
      continue;
    }

    // Suppress AMSA ATON pills (> 25 km slant) and far unnamed MMSI pills (> 90 km slant)
    const labelText =
      typeof obj.name === 'string' && obj.name.length > 0
        ? obj.name
        : typeof obj.id === 'string'
          ? obj.id
          : '';
    const slantM = typeof obj._olivRangeM === 'number' ? obj._olivRangeM : NaN;
    if (
      shouldSuppressFarUnnamedOrBeaconPill(
        labelText,
        obj.shipType || obj.typeBroad || '',
        obj.virtual === true,
        slantM,
        altM,
        obj.mmsi || obj.sourceId || '',
        obj._labelSpeed,
      )
    ) {
      obj.skipLabel = true;
      suppressed += 1;
      continue;
    }

    const spd = obj._labelSpeed;
    // Always preserve moving vessels (`>= 0.5 kt`)
    if (
      typeof spd === 'number' &&
      Number.isFinite(spd) &&
      spd >= ANCHOR_SPEED_THRESHOLD_KT
    ) {
      continue;
    }
    const lat = obj.lat;
    const lon = obj.lon;
    if (typeof lat !== 'number' || typeof lon !== 'number') continue;
    const latBin = Math.floor((lat + 90) * invCell);
    const lonBin = Math.floor((lon + 180) * invCell);
    const cellKey = latBin * 1_048_576 + lonBin;
    if (_occupiedVesselCells.has(cellKey)) {
      obj.skipLabel = true;
      suppressed += 1;
    } else {
      _occupiedVesselCells.add(cellKey);
    }
  }
  _occupiedVesselCells.clear();
  return suppressed;
}

/**
 * Tier 3 chronological deduplicated merge combining server history points and
 * client live session points.
 */
export function mergeClientAndServerTrackPoints(
  serverPoints = [],
  clientPoints = [],
  maxPoints = MAX_MERGED_CLIENT_POINTS,
) {
  const combined = [];
  for (const raw of Array.isArray(serverPoints) ? serverPoints : []) {
    const pt = normalizeClientPoint(raw, 'server_history');
    if (pt) combined.push(pt);
  }
  for (const raw of Array.isArray(clientPoints) ? clientPoints : []) {
    const pt = normalizeClientPoint(raw, 'client_live');
    if (pt) combined.push(pt);
  }
  if (combined.length === 0) return [];
  combined.sort((a, b) => a.t - b.t);

  const deduped = [];
  for (const pt of combined) {
    const prev = deduped[deduped.length - 1];
    if (
      prev &&
      Math.abs(pt.t - prev.t) <= 2 &&
      Math.abs(pt.lat - prev.lat) < 0.00025 &&
      Math.abs(pt.lon - prev.lon) < 0.00025
    ) {
      if (
        (prev.altMeters === undefined && pt.altMeters !== undefined) ||
        (!prev.onGround && pt.onGround)
      ) {
        deduped[deduped.length - 1] = pt;
      }
      continue;
    }
    deduped.push(pt);
  }

  if (deduped.length <= maxPoints) return deduped;
  const thinned = [];
  const step = (deduped.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints; i += 1) {
    const idx = i === maxPoints - 1 ? deduped.length - 1 : Math.floor(i * step);
    thinned.push(deduped[idx]);
  }
  return thinned;
}

export const VESSEL_STERN_WELD_LOOKBACK_FIXES = 3;
export const VESSEL_STERN_WELD_REVERSAL_DEG = 130;
export const VESSEL_STERN_WELD_MAX_JUMP_KT = 45;
export const VESSEL_FUTURE_SKEW_MS = 60_000;
const VESSEL_KNOTS_TO_MPS = 0.514444;

/**
 * Phase 3B.2 (1A) — Normalize any client AIS fix timestamp to epoch milliseconds
 * (`t > 0 && t < 1e11 ? Math.round(t * 1000) : Math.round(t)`), discarding
 * un-timestamped (`<= 0`) or future-skewed (`> nowMs + 60_000`) fixes.
 */
export function normalizeVesselEpochMs(rawT, { nowMs = Date.now() } = {}) {
  let num = null;
  if (typeof rawT === 'number' && Number.isFinite(rawT)) {
    num = rawT;
  } else if (typeof rawT === 'string' && rawT.trim()) {
    const asNum = Number(rawT.trim());
    if (Number.isFinite(asNum)) {
      num = asNum;
    } else {
      const parsed = Date.parse(rawT.trim());
      if (Number.isFinite(parsed)) num = parsed;
    }
  }
  if (num === null || !(num > 0)) return null;
  const tMs = num < 1e11 ? Math.round(num * 1000) : Math.round(num);
  if (!(tMs > 0)) return null;
  if (Number.isFinite(nowMs) && tMs > nowMs + VESSEL_FUTURE_SKEW_MS) {
    return null;
  }
  return tMs;
}

/**
 * Phase 3B.2 (1A) — Drop trailing outlier fixes within the last 3 points
 * before appending the live stern-weld hull vertex whenever a trailing point
 * creates a sharp `> 130°` V-reversal spike or `> 45 kt` jump velocity.
 */
export function trimTrailingVesselSternWeldSpikes(
  points = [],
  hullPoint = null,
  {
    maxLookback = VESSEL_STERN_WELD_LOOKBACK_FIXES,
    maxReversalDeg = VESSEL_STERN_WELD_REVERSAL_DEG,
    maxJumpKt = VESSEL_STERN_WELD_MAX_JUMP_KT,
    nowMs = Date.now(),
  } = {},
) {
  const out = Array.isArray(points) ? points.filter(Boolean).slice() : [];
  if (out.length < 2) return out;
  const maxSpeedMps = maxJumpKt * VESSEL_KNOTS_TO_MPS;
  const anchor =
    hullPoint &&
    Number.isFinite(hullPoint.lat) &&
    Number.isFinite(hullPoint.lon)
      ? hullPoint
      : out[out.length - 1];
  const anchorIsExternal = anchor !== out[out.length - 1];
  const anchorTMs = normalizeVesselEpochMs(
    anchor.tMs ?? anchor.t ?? anchor.tIconSec,
    { nowMs },
  );

  let trimmed = 0;
  while (trimmed < maxLookback && out.length >= (anchorIsExternal ? 2 : 3)) {
    const tailIdx = anchorIsExternal ? out.length - 1 : out.length - 2;
    const prevIdx = tailIdx - 1;
    if (prevIdx < 0) break;
    const prev = out[prevIdx];
    const cur = out[tailIdx];
    const next = anchorIsExternal ? anchor : out[out.length - 1];

    const dAB = haversineMeters(prev.lat, prev.lon, cur.lat, cur.lon);
    const dBC = haversineMeters(cur.lat, cur.lon, next.lat, next.lon);
    const dAC = haversineMeters(prev.lat, prev.lon, next.lat, next.lon);
    const tPrevMs = normalizeVesselEpochMs(prev.tMs ?? prev.t, { nowMs });
    const tCurMs = normalizeVesselEpochMs(cur.tMs ?? cur.t, { nowMs });
    const tNextMs = anchorIsExternal
      ? anchorTMs
      : normalizeVesselEpochMs(next.tMs ?? next.t, { nowMs });

    const dtABMs =
      tPrevMs !== null && tCurMs !== null ? Math.abs(tCurMs - tPrevMs) : null;
    const dtBCMs =
      tCurMs !== null && tNextMs !== null ? Math.abs(tNextMs - tCurMs) : null;
    const dtABSec = dtABMs !== null && dtABMs >= 2000 ? dtABMs / 1000 : null;
    const dtBCSec = dtBCMs !== null && dtBCMs >= 2000 ? dtBCMs / 1000 : null;

    let turnDeg = 0;
    let isSharpVSpike = false;
    if (dAB >= 20 && dBC >= 20) {
      const b1 = initialBearingDeg(prev, cur);
      const b2 = initialBearingDeg(cur, next);
      turnDeg = angleDiffDeg(b1, b2);
      if (turnDeg > maxReversalDeg && dAC < Math.max(dAB, dBC) * 1.35) {
        isSharpVSpike = true;
      }
    }

    const deviatesFromChord = turnDeg > 25 || dAB + dBC > dAC * 1.12;
    const isJumpOutlier =
      deviatesFromChord &&
      ((dAB >= 40 && dtABSec !== null && dAB / dtABSec > maxSpeedMps) ||
        (dBC >= 40 && dtBCSec !== null && dBC / dtBCSec > maxSpeedMps));

    if (isJumpOutlier || isSharpVSpike) {
      out.splice(tailIdx, 1);
      trimmed += 1;
      continue;
    }
    break;
  }

  return out;
}

/**
 * Phase 3B.1 / 3B.2 (1A) — Strictly monotonic client-side vessel splice
 * (`24h /track` + live rolling AIS fixes): normalizes timestamps to epoch ms,
 * discards un-timestamped or future-skewed (`> now + 60_000`) fixes, enforces
 * strictly ascending timestamps (`p[i].t > p[i-1].t`), deduplicates `<= 5 s`
 * fixes preferring live points, and strips splice-zone + trailing last-3
 * stern-weld V-spikes (`> 130°` or `> 45 kt` jump).
 */
export function mergeMonotonicVesselClientPoints(
  serverPoints = [],
  clientPoints = [],
  {
    maxPoints = MAX_MERGED_CLIENT_POINTS,
    overlapSec = 5,
    nowMs = Date.now(),
    liveHullPoint = null,
  } = {},
) {
  const tagged = [];
  const pushNorm = (rawList, tier, sourceLabel) => {
    for (const raw of Array.isArray(rawList) ? rawList : []) {
      if (!raw || typeof raw !== 'object') continue;
      const tMs = normalizeVesselEpochMs(
        raw.tMs ?? raw.t ?? raw.time ?? raw.timestamp,
        { nowMs },
      );
      if (tMs === null) continue;
      const pt = normalizeClientPoint(
        { ...raw, t: Math.round(tMs / 100) / 10 },
        sourceLabel,
      );
      if (pt) {
        pt.tMs = tMs;
        tagged.push({ pt, tier, tMs });
      }
    }
  };
  pushNorm(serverPoints, 1, 'server_history');
  pushNorm(clientPoints, 2, 'client_live');
  if (tagged.length === 0) return [];
  tagged.sort((a, b) => a.tMs - b.tMs || a.tier - b.tier);

  const monotonic = [];
  const winMs = Math.max(0, Number(overlapSec) || 0) * 1000;
  for (const entry of tagged) {
    const prev = monotonic[monotonic.length - 1];
    if (prev && entry.tMs - prev.tMs <= winMs) {
      if (entry.tier >= prev.tier) {
        monotonic[monotonic.length - 1] = entry;
      }
      continue;
    }
    monotonic.push(entry);
  }

  const cleaned = [];
  for (let i = 0; i < monotonic.length; i += 1) {
    const cur = monotonic[i];
    if (i > 0 && i < monotonic.length - 1) {
      const prev = cleaned[cleaned.length - 1];
      const next = monotonic[i + 1];
      const spansSplice = prev.tier !== cur.tier || cur.tier !== next.tier;
      if (spansSplice || (next.tMs - prev.tMs) / 1000 <= 240) {
        const dAB = haversineMeters(
          prev.pt.lat,
          prev.pt.lon,
          cur.pt.lat,
          cur.pt.lon,
        );
        const dBC = haversineMeters(
          cur.pt.lat,
          cur.pt.lon,
          next.pt.lat,
          next.pt.lon,
        );
        const dAC = haversineMeters(
          prev.pt.lat,
          prev.pt.lon,
          next.pt.lat,
          next.pt.lon,
        );
        if (dAB >= 25 && dBC >= 25) {
          const turnDeg = angleDiffDeg(
            initialBearingDeg(prev.pt, cur.pt),
            initialBearingDeg(cur.pt, next.pt),
          );
          if (turnDeg >= 125 && dAC < Math.min(dAB, dBC) * 1.25) {
            continue;
          }
        }
      }
    }
    cleaned.push(cur);
  }

  const pts = trimTrailingVesselSternWeldSpikes(
    cleaned.map((e) => e.pt),
    liveHullPoint,
    { nowMs },
  );
  if (pts.length <= maxPoints) return pts;
  const thinned = [];
  const step = (pts.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints; i += 1) {
    const idx = i === maxPoints - 1 ? pts.length - 1 : Math.floor(i * step);
    thinned.push(pts[idx]);
  }
  return thinned;
}

export const VESSEL_BERTH_DWELL_MAX_SPEED_KT = 0.7;
export const VESSEL_BERTH_DWELL_CLUSTER_M = 220;
export const VESSEL_BERTH_DWELL_MIN_MS = 15 * 60_000;
export const VESSEL_COASTAL_GAP_MIN_MS = 75 * 60_000;
export const VESSEL_COASTAL_GAP_OPPOSITE_DEG = 110;
export const VESSEL_SLOW_REVERSAL_DEG = 130;
export const VESSEL_SLOW_REVERSAL_MAX_SPEED_KT = 1.8;
export const VESSEL_BOW_GHOST_MIN_SPEED_KT = 2.0;
export const VESSEL_BOW_GHOST_MAX_ANGLE_DEG = 70;
export const VESSEL_BOW_GHOST_MIN_DIST_M = 120;

function resolveClientVesselPointTimeMs(pt, fallbackIdx = 0) {
  const tMs = normalizeVesselEpochMs(pt?.tMs ?? pt?.t, { nowMs: Number.NaN });
  return tMs !== null ? tMs : fallbackIdx * 60_000;
}

function resolveClientVesselSpeedKt(pts, idx) {
  const pt = pts[idx];
  const explicit = finiteNum(pt?.speed ?? pt?.sog ?? pt?.speedKt);
  if (explicit !== null && explicit >= 0) return explicit;
  if (idx > 0) {
    const prev = pts[idx - 1];
    const dtSec =
      (resolveClientVesselPointTimeMs(pt, idx) -
        resolveClientVesselPointTimeMs(prev, idx - 1)) /
      1000;
    if (dtSec >= 2 && dtSec <= 7_200) {
      return (
        (haversineMeters(prev.lat, prev.lon, pt.lat, pt.lon) / dtSec) * 1.943844
      );
    }
  }
  return null;
}

function resolveClientSustainedBearing(pts, idx, direction, minDistM = 150) {
  const anchor = pts[idx];
  if (!anchor) return NaN;
  const maxStep = 6;
  if (direction < 0) {
    for (let k = idx - 1; k >= Math.max(0, idx - maxStep); k -= 1) {
      const p = pts[k];
      if (!p) continue;
      if (haversineMeters(p.lat, p.lon, anchor.lat, anchor.lon) >= minDistM) {
        return initialBearingDeg(p, anchor);
      }
    }
    return finiteNum(anchor.heading ?? anchor.cog) ?? NaN;
  }
  for (let k = idx + 1; k <= Math.min(pts.length - 1, idx + maxStep); k += 1) {
    const p = pts[k];
    if (!p) continue;
    if (haversineMeters(anchor.lat, anchor.lon, p.lat, p.lon) >= minDistM) {
      return initialBearingDeg(anchor, p);
    }
  }
  return finiteNum(anchor.heading ?? anchor.cog) ?? NaN;
}

/**
 * Phase 3B.3 (1A) — Active-Voyage Berth/Turnaround Splitter (`YAMPU`,
 * `PM EMPRESS`): walks backward from the latest live fix and cuts at the start
 * of the current active voyage leg whenever (a) a port/anchorage dwell keeps
 * speed <= 0.7 kt or fixes clustered <= 220 m across >= 15 min, (b) a > 75 min
 * coastal gap precedes an opposite-heading (> 110°) departure, or (c) a
 * sustained > 130° course reversal occurs with speed < 1.8 kt. Preserves
 * continuous inbound wakes up to anchorage entry on newly anchored ships.
 */
export function splitActiveMaritimeVoyageLeg(
  points = [],
  {
    currentSpeedKt = null,
    isAnchored = false,
    dwellSpeedKt = VESSEL_BERTH_DWELL_MAX_SPEED_KT,
    dwellRadiusM = VESSEL_BERTH_DWELL_CLUSTER_M,
    dwellMinMs = VESSEL_BERTH_DWELL_MIN_MS,
    coastalGapMinMs = VESSEL_COASTAL_GAP_MIN_MS,
    coastalOppositeDeg = VESSEL_COASTAL_GAP_OPPOSITE_DEG,
    reversalDeg = VESSEL_SLOW_REVERSAL_DEG,
    reversalSpeedKt = VESSEL_SLOW_REVERSAL_MAX_SPEED_KT,
    isNearCoast = null,
  } = {},
) {
  const pts = Array.isArray(points)
    ? points.filter(
        (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon),
      )
    : [];
  const n = pts.length;
  if (n < 3) {
    return {
      points: pts,
      splitApplied: false,
      splitIndex: 0,
      reason: null,
      droppedCount: 0,
    };
  }

  const times = new Array(n);
  const speeds = new Array(n);
  for (let i = 0; i < n; i += 1) {
    times[i] = resolveClientVesselPointTimeMs(pts[i], i);
    speeds[i] = resolveClientVesselSpeedKt(pts, i);
  }

  const latestSpd = finiteNum(currentSpeedKt) ?? speeds[n - 1];
  const terminalAnchored =
    Boolean(isAnchored) || (latestSpd !== null && latestSpd <= dwellSpeedKt);
  let activeEnd = n - 1;
  if (terminalAnchored) {
    const tailRef = pts[n - 1];
    while (activeEnd > 1) {
      const spd = speeds[activeEnd];
      const d = haversineMeters(
        pts[activeEnd].lat,
        pts[activeEnd].lon,
        tailRef.lat,
        tailRef.lon,
      );
      if ((spd !== null && spd <= reversalSpeedKt) || d <= dwellRadiusM) {
        activeEnd -= 1;
      } else {
        break;
      }
    }
  }

  let splitIndex = 0;
  let splitReason = null;

  for (let j = activeEnd - 1; j >= 1; j -= 1) {
    // Condition (b): > 75 min coastal gap followed by opposite-heading (> 110°) departure
    const dtNextMs = times[j + 1] - times[j];
    if (dtNextMs > coastalGapMinMs) {
      const nearCoast =
        typeof isNearCoast === 'function'
          ? Boolean(isNearCoast(pts[j]) || isNearCoast(pts[j + 1]))
          : pts[j]?.isCoastal !== false && pts[j + 1]?.isCoastal !== false;
      if (nearCoast) {
        const bIn = resolveClientSustainedBearing(pts, j, -1, 120);
        const bOut = resolveClientSustainedBearing(pts, j + 1, 1, 120);
        if (
          Number.isFinite(bIn) &&
          Number.isFinite(bOut) &&
          angleDiffDeg(bIn, bOut) > coastalOppositeDeg
        ) {
          splitIndex = j + 1;
          splitReason = 'coastal_gap_opposite_departure';
          break;
        }
      }
    }

    // Condition (a): Port/anchorage dwell (speed <= 0.7 kt OR clustered <= 220 m across >= 15 min)
    const spdJ = speeds[j];
    if (spdJ !== null && spdJ <= dwellSpeedKt) {
      let k = j;
      while (k > 0) {
        const spPrev = speeds[k - 1];
        if (spPrev !== null && spPrev <= dwellSpeedKt) {
          k -= 1;
        } else {
          break;
        }
      }
      if (times[j] - times[k] >= dwellMinMs) {
        splitIndex = j;
        splitReason = 'port_berth_speed_dwell';
        break;
      }
    }
    {
      let k = j;
      while (k > 0) {
        const dCluster = haversineMeters(
          pts[k - 1].lat,
          pts[k - 1].lon,
          pts[j].lat,
          pts[j].lon,
        );
        if (dCluster <= dwellRadiusM) {
          k -= 1;
        } else {
          break;
        }
      }
      if (k < j && times[j] - times[k] >= dwellMinMs) {
        splitIndex = j;
        splitReason = 'port_berth_cluster_dwell';
        break;
      }
    }

    // Condition (c): Sustained > 130° course reversal where speed dropped < 1.8 kt
    const minLocalSpeed = Math.min(
      speeds[j] ?? Infinity,
      speeds[j - 1] ?? Infinity,
      speeds[Math.min(n - 1, j + 1)] ?? Infinity,
    );
    if (minLocalSpeed < reversalSpeedKt) {
      const bIn = resolveClientSustainedBearing(pts, j, -1, 200);
      const bOut = resolveClientSustainedBearing(pts, j, 1, 200);
      if (
        Number.isFinite(bIn) &&
        Number.isFinite(bOut) &&
        angleDiffDeg(bIn, bOut) > reversalDeg
      ) {
        splitIndex = j;
        splitReason = 'slow_course_reversal';
        break;
      }
    }
  }

  if (!splitReason || splitIndex <= 0 || n - splitIndex < 2) {
    return {
      points: pts,
      splitApplied: false,
      splitIndex: 0,
      reason: null,
      droppedCount: 0,
    };
  }
  return {
    points: pts.slice(splitIndex),
    splitApplied: true,
    splitIndex,
    reason: splitReason,
    droppedCount: splitIndex,
  };
}

export const VESSEL_STERN_TANGENT_MAX_RATIO = 0.28;
export const VESSEL_COG_LEADER_MAX_M = 1_800;
export const VESSEL_COG_LEADER_MIN_SPEED_KT = 2.0;

/**
 * Phase 3B.3.1 (1A) — Exact vessel stern-offset anchor (`hullCenter - halfHullLengthM * unitHeadingVec`).
 * NEVER falls back to due-north (`0°`) when heading is missing during turns.
 */
export function computeVesselSternPoint(
  hullPoint,
  { headingDeg = null, hullLengthM = null, prevPoint = null } = {},
) {
  if (
    !hullPoint ||
    !Number.isFinite(hullPoint.lat) ||
    !Number.isFinite(hullPoint.lon)
  ) {
    return hullPoint || null;
  }
  const rawLen = finiteNum(
    hullLengthM ?? hullPoint.length ?? hullPoint.hullLengthM,
  );
  const halfHullLengthM =
    rawLen !== null && rawLen > 0 ? Math.min(200, rawLen * 0.5) : 0;
  let effHeading = finiteNum(
    headingDeg ??
      hullPoint.headingDeg ??
      hullPoint.heading ??
      hullPoint.cog ??
      hullPoint.course,
  );
  if (
    effHeading !== null &&
    (effHeading < 0 || effHeading >= 360.5 || effHeading === 511)
  ) {
    effHeading = null;
  }
  if (
    effHeading === null &&
    prevPoint &&
    Number.isFinite(prevPoint.lat) &&
    Number.isFinite(prevPoint.lon) &&
    haversineMeters(
      prevPoint.lat,
      prevPoint.lon,
      hullPoint.lat,
      hullPoint.lon,
    ) >= 15
  ) {
    const derived = initialBearingDeg(prevPoint, hullPoint);
    if (Number.isFinite(derived)) effHeading = derived;
  }
  if (effHeading === null || halfHullLengthM <= 0) {
    return {
      ...hullPoint,
      sternOffsetM: 0,
      usedHeadingDeg: effHeading,
    };
  }
  const hdgNorm = ((effHeading % 360) + 360) % 360;
  const hdgRad = (hdgNorm * Math.PI) / 180;
  const dNorthM = -halfHullLengthM * Math.cos(hdgRad);
  const dEastM = -halfHullLengthM * Math.sin(hdgRad);
  const cosLat = Math.max(0.05, Math.cos((hullPoint.lat * Math.PI) / 180));
  const sternLat = hullPoint.lat + dNorthM / 111_320;
  const sternLon =
    ((((hullPoint.lon + dEastM / (111_320 * cosLat) + 180) % 360) + 360) %
      360) -
    180;
  return {
    ...hullPoint,
    lat: Math.round(sternLat * 1e6) / 1e6,
    lon: Math.round(sternLon * 1e6) / 1e6,
    sternOffsetM: Math.round(halfHullLengthM * 10) / 10,
    usedHeadingDeg: Math.round(hdgNorm * 10) / 10,
  };
}

/**
 * Phase 3B.3.1 (1A) — Damped Stern-Weld Spline Builder (`ICS TENACIOUS` 4.8 kt
 * 114° channel turn fix): clamps stern-weld spline tangents strictly to
 * `<= 0.28 * lastSegmentMeters` (`<= 0.22` when `< 6 kt`) and enforces zero
 * forward-of-stern bulge or due-north `0°` fallback fin.
 */
export function buildDampedMaritimeSternWeld(
  points = [],
  {
    shipPoint = null,
    headingDeg = null,
    speedKt = null,
    hullLengthM = null,
    maxTangentRatio = VESSEL_STERN_TANGENT_MAX_RATIO,
    steps = 4,
  } = {},
) {
  const pts = Array.isArray(points)
    ? points.filter(
        (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon),
      )
    : [];
  if (pts.length < 2) {
    return {
      points: pts,
      tangentRatioUsed: 0,
      tangentMeters: 0,
      lastSegmentMeters: 0,
      sternPoint: pts[pts.length - 1] || null,
    };
  }
  const baseHull =
    shipPoint &&
    Number.isFinite(shipPoint.lat) &&
    Number.isFinite(shipPoint.lon)
      ? shipPoint
      : pts[pts.length - 1];
  const prevRef = pts[pts.length - 2];
  const stern = computeVesselSternPoint(baseHull, {
    headingDeg,
    hullLengthM,
    prevPoint: prevRef,
  });
  const lastSegM = haversineMeters(
    prevRef.lat,
    prevRef.lon,
    stern.lat,
    stern.lon,
  );
  const ratioCap = Math.min(
    VESSEL_STERN_TANGENT_MAX_RATIO,
    Number.isFinite(Number(maxTangentRatio)) && Number(maxTangentRatio) > 0
      ? Number(maxTangentRatio)
      : VESSEL_STERN_TANGENT_MAX_RATIO,
  );
  const effSpd = finiteNum(speedKt ?? baseHull.speed ?? baseHull.speedKt);
  const appliedRatio =
    effSpd !== null && effSpd < 6.0 ? Math.min(ratioCap, 0.22) : ratioCap;
  const tangentM = lastSegM * appliedRatio;
  if (lastSegM < 25 || steps < 2) {
    return {
      points: [...pts.slice(0, -1), stern],
      tangentRatioUsed: appliedRatio,
      tangentMeters: Math.round(tangentM * 100) / 100,
      lastSegmentMeters: Math.round(lastSegM * 100) / 100,
      sternPoint: stern,
    };
  }
  const lat0 = (prevRef.lat + stern.lat) * 0.5;
  const lon0 = (prevRef.lon + stern.lon) * 0.5;
  const cosLat = Math.max(0.05, Math.cos((lat0 * Math.PI) / 180));
  const mPerDegLon = 111_320 * cosLat;
  const toXY = (p) => ({
    x: (p.lon - lon0) * mPerDegLon,
    y: (p.lat - lat0) * 111_320,
  });
  const p1 = toXY(prevRef);
  const p2 = toXY(stern);
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const chord = Math.max(1e-6, Math.hypot(dx, dy));
  const uxC = dx / chord;
  const uyC = dy / chord;

  let m0x = uxC * tangentM;
  let m0y = uyC * tangentM;
  if (pts.length >= 3) {
    const p0 = toXY(pts[pts.length - 3]);
    const tx = p2.x - p0.x;
    const ty = p2.y - p0.y;
    const tLen = Math.hypot(tx, ty);
    if (tLen > 1e-6) {
      const u0x = tx / tLen;
      const u0y = ty / tLen;
      if (u0x * uxC + u0y * uyC > 0.15) {
        m0x = u0x * tangentM;
        m0y = u0y * tangentM;
      }
    }
  }

  let m1x = uxC * tangentM;
  let m1y = uyC * tangentM;
  const usedHdg = stern.usedHeadingDeg;
  if (usedHdg !== null && Number.isFinite(usedHdg)) {
    const rad = (usedHdg * Math.PI) / 180;
    const hx = Math.sin(rad);
    const hy = Math.cos(rad);
    if (hx * uxC + hy * uyC > 0.1) {
      m1x = hx * tangentM;
      m1y = hy * tangentM;
    }
  }

  const welded = pts.slice(0, -1);
  const t1 = Number.isFinite(prevRef.t) ? prevRef.t : 0;
  const t2 = Number.isFinite(stern.t) ? stern.t : t1;
  const uEastH =
    usedHdg !== null && Number.isFinite(usedHdg)
      ? Math.sin((usedHdg * Math.PI) / 180)
      : uxC;
  const uNorthH =
    usedHdg !== null && Number.isFinite(usedHdg)
      ? Math.cos((usedHdg * Math.PI) / 180)
      : uyC;

  for (let k = 1; k < steps; k += 1) {
    const u = k / steps;
    const u2 = u * u;
    const u3 = u2 * u;
    const h00 = 2 * u3 - 3 * u2 + 1;
    const h10 = u3 - 2 * u2 + u;
    const h01 = -2 * u3 + 3 * u2;
    const h11 = u3 - u2;
    let hx = h00 * p1.x + h10 * m0x + h01 * p2.x + h11 * m1x;
    let hy = h00 * p1.y + h10 * m0y + h01 * p2.y + h11 * m1y;
    const aheadM = (hx - p2.x) * uEastH + (hy - p2.y) * uNorthH;
    if (aheadM > 0) {
      hx -= aheadM * uEastH;
      hy -= aheadM * uNorthH;
    }
    welded.push({
      t: Math.round((t1 + (t2 - t1) * u) * 10) / 10,
      lat: Math.round((lat0 + hy / 111_320) * 1e6) / 1e6,
      lon: Math.round((lon0 + hx / mPerDegLon) * 1e6) / 1e6,
      altMeters: 0,
      source: 'damped_stern_weld',
    });
  }
  welded.push(stern);
  return {
    points: welded,
    tangentRatioUsed: appliedRatio,
    tangentMeters: Math.round(tangentM * 100) / 100,
    lastSegmentMeters: Math.round(lastSegM * 100) / 100,
    sternPoint: stern,
  };
}

/**
 * Phase 3B.3 / 3B.3.1 (1A) — Underway Forward-of-Stern Ghost Filter (`PM EMPRESS`,
 * `RIO GRANDE`, `SEVEN SEAS EXPLORER`, `CANVASBACK`):
 * For underway ships (`speed >= 2.0 kt` with valid `cog`/`heading`), strips
 * ANY historical/cached vertex lying forward of the vessel's stern plane so
 * O.L.I.V.'s solid cyan wake + slate under-wake contain ZERO points forward
 * of the vessel's stern.
 */
export function stripUnderwayForwardOfBowGhosts(
  points = [],
  {
    shipPoint = null,
    speedKt = null,
    headingDeg = null,
    hullLengthM = null,
    minSpeedKt = VESSEL_BOW_GHOST_MIN_SPEED_KT,
    maxForwardAngleDeg = VESSEL_BOW_GHOST_MAX_ANGLE_DEG,
    minDistanceM = VESSEL_BOW_GHOST_MIN_DIST_M,
    sternToleranceM = 5,
  } = {},
) {
  const pts = Array.isArray(points)
    ? points.filter(
        (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon),
      )
    : [];
  if (pts.length < 2) {
    return { points: pts, strippedCount: 0 };
  }
  const ref =
    shipPoint &&
    Number.isFinite(shipPoint.lat) &&
    Number.isFinite(shipPoint.lon)
      ? shipPoint
      : pts[pts.length - 1];
  const refIsLast = ref === pts[pts.length - 1];
  const effSpeed =
    finiteNum(speedKt) ??
    finiteNum(ref.speed ?? ref.sog ?? ref.speedKt) ??
    resolveClientVesselSpeedKt(pts, pts.length - 1);
  const effHeading =
    finiteNum(headingDeg) ??
    finiteNum(ref.headingDeg ?? ref.heading ?? ref.cog ?? ref.course);

  if (
    effSpeed === null ||
    effSpeed < minSpeedKt ||
    effHeading === null ||
    effHeading < 0 ||
    effHeading >= 360.5 ||
    effHeading === 511
  ) {
    return { points: pts, strippedCount: 0 };
  }

  const sternRef = computeVesselSternPoint(ref, {
    headingDeg: effHeading,
    hullLengthM,
    prevPoint: pts.length >= 2 ? pts[pts.length - 2] : null,
  });
  const hdgRad = ((((effHeading % 360) + 360) % 360) * Math.PI) / 180;
  const uEast = Math.sin(hdgRad);
  const uNorth = Math.cos(hdgRad);
  const cosLat = Math.max(0.05, Math.cos((sternRef.lat * Math.PI) / 180));
  const degToRad = Math.PI / 180;

  const kept = [];
  let strippedCount = 0;
  const lastIdx = pts.length - 1;
  for (let i = 0; i < pts.length; i += 1) {
    const pt = pts[i];
    if (refIsLast && i === lastIdx) {
      if (sternRef && sternRef.sternOffsetM > 0) {
        kept.push({
          ...pt,
          lat: sternRef.lat,
          lon: sternRef.lon,
          sternOffsetM: sternRef.sternOffsetM,
          usedHeadingDeg: sternRef.usedHeadingDeg,
        });
      } else {
        kept.push(pt);
      }
      continue;
    }
    const distM = haversineMeters(sternRef.lat, sternRef.lon, pt.lat, pt.lon);
    const eastM =
      shortestDeltaLon(sternRef.lon, pt.lon) *
      degToRad *
      EARTH_RADIUS_M *
      cosLat;
    const northM = (pt.lat - sternRef.lat) * degToRad * EARTH_RADIUS_M;
    const alongHeadingM = eastM * uEast + northM * uNorth;
    if (alongHeadingM > sternToleranceM) {
      strippedCount += 1;
      continue;
    }
    if (distM > minDistanceM) {
      const brg = initialBearingDeg(sternRef, pt);
      if (
        Number.isFinite(brg) &&
        angleDiffDeg(brg, effHeading) < maxForwardAngleDeg
      ) {
        strippedCount += 1;
        continue;
      }
    }
    kept.push(pt);
  }
  return {
    points: kept.length >= 1 ? kept : pts.slice(-1),
    strippedCount,
    sternPoint: sternRef,
  };
}

function extractIcao24(detail) {
  const raw = String(
    detail?.icao24 ?? detail?.properties?.icao24 ?? detail?.id ?? '',
  )
    .replace(/^flight[-_:]/i, '')
    .replace(/^mil[-_:]/i, '')
    .trim()
    .toLowerCase();
  return /^[0-9a-f]{4,8}$/.test(raw) ? raw : null;
}

function extractMmsi(detail) {
  const raw = String(
    detail?.mmsi ??
      detail?.properties?.mmsi ??
      detail?.properties?.vesselId ??
      detail?.id ??
      '',
  )
    .replace(/\D/g, '')
    .trim();
  return /^\d{5,10}$/.test(raw) ? raw : null;
}

function readFlightContextRoute(targetWindow, icao24) {
  try {
    const entities = targetWindow?.__gevContextStore?.entities;
    const entry =
      entities?.get?.(icao24) ||
      entities?.get?.(String(icao24 || '').toUpperCase()) ||
      null;
    const props = entry?.properties || {};
    const parsed = parseRouteCodes(props.route || '');
    return {
      callsign: String(props.callsign || entry?.title || '').trim(),
      origin: String(props.origin || parsed.origin || '').trim(),
      dest: String(props.destination || props.dest || parsed.dest || '').trim(),
    };
  } catch {
    return { callsign: '', origin: '', dest: '' };
  }
}

/**
 * Install the on-demand craft backfill trail listener and zero-allocation
 * port-berth vessel label declutter hook onto `targetWindow`.
 */
export function installCraftTrails(
  targetWindow = globalThis,
  { fetchImpl = null } = {},
) {
  if (!targetWindow) return null;
  if (targetWindow[CONTROLLER_SYMBOL]) return targetWindow[CONTROLLER_SYMBOL];

  const doFetch = (...args) => {
    const fn =
      fetchImpl || targetWindow.fetch?.bind(targetWindow) || globalThis.fetch;
    return fn(...args);
  };
  const getRenderBridge = () => targetWindow.__olivRenderBridge || null;

  // Expose zero-allocation stationary port-berth vessel label declutterer
  targetWindow.__OLIV_DECLUTTER_VESSEL_LABELS__ =
    declutterStationaryVesselLabels;
  if (globalThis !== targetWindow) {
    globalThis.__OLIV_DECLUTTER_VESSEL_LABELS__ =
      declutterStationaryVesselLabels;
  }

  const passiveTap = createPassiveClientBreadcrumbTap();
  const liveSessionPoints = new Map();
  const activeControllers = {
    aircraft: null,
    vessel: null,
  };
  const activeSyncState = {
    aircraft: null,
    vessel: null,
  };
  const selectionGeneration = {
    aircraft: 0,
    vessel: 0,
  };
  const selectedId = {
    aircraft: null,
    vessel: null,
  };
  const isStaleGeneration = (kind, gen, id) =>
    disposed || selectionGeneration[kind] !== gen || selectedId[kind] !== id;
  let routeRecheckTimer = null;
  let activeAircraftId = null;
  const state = {
    aircraft: null,
    vessel: null,
    fetchCount: 0,
  };
  let disposed = false;

  const recordLivePoint = (kind, id, point) => {
    const key = `${kind}:${String(id || '').toLowerCase()}`;
    const norm = normalizeClientPoint(point, 'client_live');
    if (!key || !norm) return [];
    let list = liveSessionPoints.get(key);
    if (!list) {
      if (liveSessionPoints.size >= MAX_CLIENT_CRAFTS) {
        const oldestKey = liveSessionPoints.keys().next().value;
        if (oldestKey !== undefined) liveSessionPoints.delete(oldestKey);
      }
      list = [];
    } else {
      liveSessionPoints.delete(key);
    }
    const last = list[list.length - 1];
    if (
      !last ||
      Math.abs(norm.t - last.t) >= 2 ||
      Math.abs(norm.lat - last.lat) >= 0.0003 ||
      Math.abs(norm.lon - last.lon) >= 0.0003
    ) {
      list.push(norm);
      if (list.length > MAX_CLIENT_POINTS_PER_CRAFT) {
        list.splice(0, list.length - MAX_CLIENT_POINTS_PER_CRAFT);
      }
    }
    liveSessionPoints.set(key, list);
    return [...list];
  };

  const getLivePoints = (kind, id) => {
    const key = `${kind}:${String(id || '').toLowerCase()}`;
    const list = liveSessionPoints.get(key);
    const passivePts = passiveTap.getPoints(kind, id);
    if (!Array.isArray(list) || list.length === 0) return passivePts;
    if (passivePts.length === 0) return [...list];
    return [...passivePts, ...list];
  };

  const clientRouteCache = new Map();
  // Stage 3.0.5: One-time session capability flag — trips off permanently for
  // the session on the first CORS/network/403/429 failure to keep console & sockets clean.
  let browserGlobeAdsbLolTraceCapable = true;
  targetWindow.__OLIV_BROWSER_TRACE_CAPABLE__ = true;

  const parseTar1090BrowserTrace = (payload) => {
    if (!payload || !Array.isArray(payload.trace))
      return { callsign: '', points: [] };
    const rawTs = finiteNum(payload.timestamp ?? payload.now);
    const baseSec =
      rawTs !== null
        ? rawTs > 10_000_000_000
          ? Math.floor(rawTs / 1000)
          : Math.floor(rawTs)
        : Math.floor(Date.now() / 1000);
    let callsign = String(payload.flight || payload.r || '').trim();
    const pts = [];
    for (let i = 0; i < payload.trace.length; i += 1) {
      const row = payload.trace[i];
      if (!Array.isArray(row) || row.length < 3) continue;
      const dt = finiteNum(row[0]);
      const lat = finiteNum(row[1]);
      const lon = finiteNum(row[2]);
      if (lat === null || lon === null) continue;
      const onGround = row[3] === 'ground';
      const altFt = onGround ? 0 : finiteNum(row[3]);
      const spd = finiteNum(row[4]);
      const hdg = finiteNum(row[5]);
      if (row[8] && typeof row[8] === 'object' && row[8].flight) {
        callsign = String(row[8].flight).trim();
      }
      pts.push({
        t: dt !== null ? Math.floor(baseSec + dt) : baseSec,
        lat: Math.round(lat * 1e5) / 1e5,
        lon: Math.round(lon * 1e5) / 1e5,
        ...(altFt !== null
          ? { altMeters: Math.max(0, Math.round(altFt * 0.3048)) }
          : {}),
        ...(spd !== null ? { speed: Math.round(spd * 10) / 10 } : {}),
        ...(hdg !== null ? { heading: Math.round(hdg * 10) / 10 } : {}),
        ...(onGround ? { onGround: true } : {}),
        source: 'browser_globe_adsb_lol_cors',
      });
    }
    return { callsign, points: pts };
  };

  /**
   * Browser-side residential/5G CORS trace check gated behind a one-time
   * session capability flag that trips off permanently on the first CORS or
   * network failure (keeping browser console and sockets clean).
   */
  const fetchClientBrowserTrace = async (icao24, signal) => {
    if (!icao24 || !browserGlobeAdsbLolTraceCapable) {
      return { callsign: '', points: [], disabledForSession: true };
    }
    if (!fetchImpl && targetWindow.location?.protocol === 'file:') {
      return { callsign: '', points: [] };
    }
    const last2 = icao24.slice(-2);
    const urls = [
      `https://globe.adsb.lol/data/traces/${encodeURIComponent(last2)}/${encodeURIComponent(icao24)}.json`,
      `https://globe.adsb.lol/data/traces/${encodeURIComponent(last2)}/trace_recent_${encodeURIComponent(icao24)}.json`,
    ];
    for (let i = 0; i < urls.length; i += 1) {
      try {
        const timeoutSignal =
          typeof AbortSignal !== 'undefined' &&
          typeof AbortSignal.timeout === 'function'
            ? AbortSignal.timeout(CLIENT_TRACE_TIMEOUT_MS)
            : null;
        const combinedSignal =
          signal && timeoutSignal && typeof AbortSignal.any === 'function'
            ? AbortSignal.any([signal, timeoutSignal])
            : timeoutSignal || signal;
        const resp = await doFetch(urls[i], {
          mode: 'cors',
          headers: { Accept: 'application/json' },
          ...(combinedSignal ? { signal: combinedSignal } : {}),
        });
        if (!resp || !resp.ok) {
          if (!resp || resp.status === 403 || resp.status === 429) {
            browserGlobeAdsbLolTraceCapable = false;
            targetWindow.__OLIV_BROWSER_TRACE_CAPABLE__ = false;
            return { callsign: '', points: [], disabledForSession: true };
          }
          continue;
        }
        const data = await resp.json().catch(() => null);
        const parsed = parseTar1090BrowserTrace(data);
        if (parsed.points.length > 0) return parsed;
      } catch (err) {
        if (err?.name === 'AbortError' && signal?.aborted) {
          return { callsign: '', points: [] };
        }
        // First CORS / network / timeout error permanently disables browser CORS trace probes for this session
        browserGlobeAdsbLolTraceCapable = false;
        targetWindow.__OLIV_BROWSER_TRACE_CAPABLE__ = false;
        return { callsign: '', points: [], disabledForSession: true };
      }
    }
    return { callsign: '', points: [] };
  };

  const mapVrsOrAdsbdbAirport = (ap) => {
    if (!ap || typeof ap !== 'object') return null;
    const iata = String(ap.iata_code || ap.iata || '')
      .trim()
      .toUpperCase();
    const icao = String(ap.icao_code || ap.icao || '')
      .trim()
      .toUpperCase();
    const code =
      iata ||
      icao ||
      String(ap.code || '')
        .trim()
        .toUpperCase();
    const lat = finiteNum(ap.latitude ?? ap.lat);
    const lon = finiteNum(ap.longitude ?? ap.lon ?? ap.lng);
    if (!code || lat === null || lon === null) return null;
    return {
      code,
      iata: iata || null,
      icao: icao || null,
      name: String(ap.name || code).trim(),
      lat,
      lon,
    };
  };

  const parseVrsClientRoutePayload = (data, candidate, clean) => {
    if (!data || typeof data !== 'object') return null;
    const rawList = Array.isArray(data)
      ? data
      : Array.isArray(data._airports)
        ? data._airports
        : Array.isArray(data.airports)
          ? data.airports
          : Array.isArray(data.route_airports)
            ? data.route_airports
            : Array.isArray(data.stops)
              ? data.stops
              : [];
    const airports = rawList.map(mapVrsOrAdsbdbAirport).filter(Boolean);
    if (airports.length >= 2) {
      const multiLegs = [];
      for (let k = 0; k < airports.length - 1; k += 1) {
        multiLegs.push({
          originAirport: airports[k],
          destinationAirport: airports[k + 1],
        });
      }
      return {
        originAirport: airports[0],
        destinationAirport: airports[airports.length - 1],
        multiLegs,
        source:
          candidate !== clean
            ? 'browser_vrs_standing_data_alias'
            : 'browser_vrs_standing_data',
        ...(candidate !== clean ? { resolvedAlias: candidate } : {}),
      };
    }
    const originAirport = mapVrsOrAdsbdbAirport(data.origin);
    const destinationAirport = mapVrsOrAdsbdbAirport(data.destination);
    if (originAirport || destinationAirport) {
      return {
        originAirport,
        destinationAirport,
        source:
          candidate !== clean
            ? 'browser_vrs_standing_data_alias'
            : 'browser_vrs_standing_data',
        ...(candidate !== clean ? { resolvedAlias: candidate } : {}),
      };
    }
    return null;
  };

  const fetchClientCallsignRoute = async (
    rawCallsign,
    signal,
    { lat = null, lon = null } = {},
  ) => {
    const clean = String(rawCallsign || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    if (!clean || clean.length < 3 || clean.length > 10) return null;
    const cached = clientRouteCache.get(clean);
    if (cached && Date.now() - cached.at < CLIENT_ROUTE_CACHE_TTL_MS) {
      return cached.value;
    }
    const candidates = [
      clean,
      ...expandClientCallsignAliases(clean, { lat, lon }),
    ];
    for (let i = 0; i < candidates.length; i += 1) {
      const candidate = candidates[i];
      try {
        const timeoutSignal =
          typeof AbortSignal !== 'undefined' &&
          typeof AbortSignal.timeout === 'function'
            ? AbortSignal.timeout(CLIENT_ROUTE_TIMEOUT_MS)
            : null;
        const combinedSignal =
          signal && timeoutSignal && typeof AbortSignal.any === 'function'
            ? AbortSignal.any([signal, timeoutSignal])
            : timeoutSignal || signal;

        const prefix2 = candidate.slice(0, 2);
        const vrsPromise = (async () => {
          const resp = await doFetch(
            `https://vrs-standing-data.adsb.lol/routes/${encodeURIComponent(prefix2)}/${encodeURIComponent(candidate)}.json`,
            {
              headers: { Accept: 'application/json' },
              ...(combinedSignal ? { signal: combinedSignal } : {}),
            },
          );
          if (!resp || !resp.ok) return null;
          const data = await resp.json().catch(() => null);
          return parseVrsClientRoutePayload(data, candidate, clean);
        })().catch(() => null);

        const adsbdbPromise = (async () => {
          const resp = await doFetch(
            `https://api.adsbdb.com/v0/callsign/${encodeURIComponent(candidate)}`,
            {
              headers: { Accept: 'application/json' },
              ...(combinedSignal ? { signal: combinedSignal } : {}),
            },
          );
          if (!resp || !resp.ok) return null;
          const data = await resp.json().catch(() => null);
          const fr = data?.response?.flightroute || data?.flightroute || null;
          if (!fr || typeof fr !== 'object') return null;
          const originAirport = mapVrsOrAdsbdbAirport(fr.origin);
          const destinationAirport = mapVrsOrAdsbdbAirport(fr.destination);
          if (!originAirport && !destinationAirport) return null;
          return {
            originAirport,
            destinationAirport,
            source:
              candidate !== clean
                ? 'browser_adsbdb_cors_alias'
                : 'browser_adsbdb_cors',
            ...(candidate !== clean ? { resolvedAlias: candidate } : {}),
          };
        })().catch(() => null);

        const [vrsRes, adsbdbRes] = await Promise.all([
          vrsPromise,
          adsbdbPromise,
        ]);
        const value = vrsRes || adsbdbRes;
        if (!value) continue;
        clientRouteCache.set(clean, { at: Date.now(), value });
        if (clientRouteCache.size > 128) {
          clientRouteCache.delete(clientRouteCache.keys().next().value);
        }
        return value;
      } catch {
        if (signal?.aborted) return null;
      }
    }
    return null;
  };

  const renderBackfill = ({
    kind,
    id,
    callsign = '',
    points,
    rawPointCount = null,
    staticPoints = null,
    anchorBearingDeg = null,
    liveTrackDeg = null,
    preSplined = false,
    splineMeta = null,
    segments = null,
    color,
    source,
    originLabel,
    originArc = null,
    runwayOriginMarker = null,
    directOriginArcToIcon = false,
    originPixelOffset = null,
    anchoredOnly = false,
    hideStartDot = false,
    isAton = false,
    statusBadge = '',
    cardStatusBadge = '',
    headerStatusBadge = '',
    stalePill = '',
    posEpochSec = null,
    routeLabel = '',
    inboundOnly = false,
    rejectedAll = false,
    anchorPosition = null,
    originStatus = null,
    lookbackHours = null,
    omitTrackStartBanner = false,
    omitDepBanner = false,
    suppressAnchoredBillboard = false,
    altitudeOffsetM = 0,
    altitudeScale = 1,
    meshAltitudeM = null,
    meshBaroAltM = null,
    finalPosition = null,
    finalCartesian = null,
    totalWakeLengthKm = null,
    vesselSpeedKt = null,
    vesselHeadingDeg = null,
    hullLengthM = null,
    iconLockMeta = null,
    landCrossingsSuppressed = 0,
    estimatedChannelCount = 0,
  }) => {
    const bridge = getRenderBridge();
    const renderedCount =
      bridge?.setCraftBackfillTrail?.({
        kind,
        id,
        points,
        staticPoints,
        anchorBearingDeg,
        liveTrackDeg,
        preSplined,
        segments,
        color,
        source,
        originLabel,
        originArc,
        runwayOriginMarker,
        directOriginArcToIcon,
        originPixelOffset,
        anchoredOnly,
        hideStartDot,
        isAton,
        statusBadge,
        anchorPosition,
        omitTrackStartBanner,
        omitDepBanner,
        suppressAnchoredBillboard,
        altitudeOffsetM,
        altitudeScale,
        meshAltitudeM,
        meshBaroAltM,
        finalPosition,
        finalCartesian,
        totalWakeLengthKm,
        vesselSpeedKt,
        vesselHeadingDeg,
        hullLengthM,
      }) ?? 0;
    if (kind === 'aircraft') {
      if (routeLabel || rejectedAll) {
        targetWindow.__OLIV_SELECTED_FLIGHT_ROUTE__ = {
          icao24: id,
          callsign: callsign || '',
          routeLabel: routeLabel || '',
          inboundOnly: Boolean(inboundOnly),
          rejectedAll: Boolean(rejectedAll),
        };
      } else if (targetWindow.__OLIV_SELECTED_FLIGHT_ROUTE__?.icao24 === id) {
        delete targetWindow.__OLIV_SELECTED_FLIGHT_ROUTE__;
      }
      const headPos =
        finalPosition || (points.length > 0 ? points[points.length - 1] : null);
      activeSyncState.aircraft = headPos
        ? {
            id,
            callsign,
            color,
            source,
            originLabel,
            originArc: originArc ? { ...originArc } : null,
            runwayOriginMarker: runwayOriginMarker
              ? { ...runwayOriginMarker }
              : null,
            directOriginArcToIcon: Boolean(directOriginArcToIcon),
            originPromoteAnchor: directOriginArcToIcon ? { ...headPos } : null,
            lastSyncedHead: { ...headPos },
            routeLabel,
            inboundOnly: Boolean(inboundOnly),
            rejectedAll: Boolean(rejectedAll),
            altitudeOffsetM,
            altitudeScale,
            meshAltitudeM,
            meshBaroAltM,
            omitTrackStartBanner: Boolean(omitTrackStartBanner),
          }
        : null;
    } else if (kind === 'vessel') {
      const resolvedHeaderBadge =
        headerStatusBadge || cardStatusBadge || stalePill || '';
      if (resolvedHeaderBadge || cardStatusBadge || stalePill || isAton) {
        targetWindow.__OLIV_SELECTED_VESSEL_STATUS__ = {
          mmsi: id,
          badge: cardStatusBadge || '',
          headerBadge: resolvedHeaderBadge,
          isAton: Boolean(isAton),
          isAnchored: Boolean(anchoredOnly || cardStatusBadge === 'ANCHORED'),
          anchoredOnly: Boolean(anchoredOnly),
          hideStartDot: Boolean(hideStartDot),
          stalePill: stalePill || '',
          posEpochSec,
        };
      } else if (targetWindow.__OLIV_SELECTED_VESSEL_STATUS__?.mmsi === id) {
        delete targetWindow.__OLIV_SELECTED_VESSEL_STATUS__;
      }
      const headPos =
        !anchoredOnly && !isAton && points.length >= 2
          ? points[points.length - 1]
          : null;
      activeSyncState.vessel = headPos
        ? {
            id,
            anchoredOnly: false,
            lastSyncedHead: { ...headPos },
          }
        : null;
    }
    state[kind] = {
      kind,
      id,
      pointCount: Number.isFinite(rawPointCount)
        ? rawPointCount
        : points.length,
      splinedPointCount: points.length,
      renderedCount,
      source: source || 'unknown',
      originLabel: originLabel || '',
      hasOriginArc: Boolean(originArc),
      hasRunwayRamp: Boolean(runwayOriginMarker),
      runwayOriginMarker: runwayOriginMarker ? { ...runwayOriginMarker } : null,
      directOriginArcToIcon: Boolean(directOriginArcToIcon),
      originArc: originArc ? { ...originArc } : null,
      originStatus: originStatus ? { ...originStatus } : null,
      iconLockMeta: iconLockMeta ? { ...iconLockMeta } : null,
      splineMeta: splineMeta ? { ...splineMeta } : null,
      routeLabel: routeLabel || '',
      inboundOnly: Boolean(inboundOnly),
      rejectedAll: Boolean(rejectedAll),
      anchoredOnly: Boolean(anchoredOnly),
      hideStartDot: Boolean(hideStartDot),
      totalWakeLengthKm: Number.isFinite(totalWakeLengthKm)
        ? Number(totalWakeLengthKm.toFixed(3))
        : null,
      isAton: Boolean(isAton),
      statusBadge: statusBadge || '',
      cardStatusBadge: cardStatusBadge || '',
      headerStatusBadge:
        headerStatusBadge || cardStatusBadge || stalePill || '',
      stalePill: stalePill || '',
      posEpochSec,
      omitTrackStartBanner: Boolean(omitTrackStartBanner),
      omitDepBanner: Boolean(omitDepBanner),
      suppressAnchoredBillboard: Boolean(suppressAnchoredBillboard),
      segmentCount: Array.isArray(segments) ? segments.length : 0,
      landCrossingsSuppressed: Number(landCrossingsSuppressed) || 0,
      estimatedChannelCount: Number(estimatedChannelCount) || 0,
      lookbackHours,
      altitudeOffsetM,
      altitudeScale,
      meshBaroAltM,
      updatedAt: Date.now(),
    };
    return state[kind];
  };

  /**
   * Poll-cadence (`>= 3s`, NEVER per-frame) Live Position Sync:
   * When the currently selected entity's rendered icon position advances
   * `>= 50 m`, update the final `P_mesh` trail vertex cleanly in place via
   * `bridge.updateCraftTrailHeadPosition(...)` (or promote from 1-point
   * direct origin arc once the aircraft advances `>= 100 m`).
   */
  const syncSelectedHeadFromSnapshot = (kind) => {
    if (disposed) return false;
    const sync = activeSyncState[kind];
    if (!sync || !sync.id || !sync.lastSyncedHead) return false;
    if (selectedId[kind] !== sync.id) return false;
    const bridge = getRenderBridge();
    if (!bridge) return false;

    if (kind === 'aircraft') {
      const live = targetWindow.__OLIV_GET_SELECTED_AIRCRAFT_STATE__?.();
      if (!live || String(live.icao24 || '').toLowerCase() !== sync.id) {
        return false;
      }
      const nextLat = finiteNum(live.lat);
      const nextLon = finiteNum(live.lon);
      if (nextLat === null || nextLon === null) return false;
      const nextAltM =
        finiteNum(
          live.meshHeightM ?? live.renderAltitudeM ?? live.baroAltitudeM,
        ) ??
        sync.lastSyncedHead.altMeters ??
        0;
      const nextBaroAltM =
        finiteNum(live.baroAltitudeM ?? live.baroAltM) ??
        sync.lastSyncedHead.baroAltM ??
        nextAltM;
      const stepM = haversineMeters(
        sync.lastSyncedHead.lat,
        sync.lastSyncedHead.lon,
        nextLat,
        nextLon,
      );
      if (stepM < LIVE_HEAD_SYNC_MIN_STEP_M) return false;

      const nextHead = {
        t: finiteNum(live.tIconSec) ?? Math.floor(Date.now() / 1000),
        lat: nextLat,
        lon: nextLon,
        altMeters: Math.max(0, Math.round(nextAltM)),
        renderAltM: Math.max(0, Math.round(nextAltM * 10) / 10),
        baroAltM: Math.max(0, Math.round(nextBaroAltM * 10) / 10),
        ...(live.meshCartesian &&
        Number.isFinite(live.meshCartesian.x) &&
        Number.isFinite(live.meshCartesian.y) &&
        Number.isFinite(live.meshCartesian.z)
          ? {
              x: live.meshCartesian.x,
              y: live.meshCartesian.y,
              z: live.meshCartesian.z,
            }
          : {}),
        source: 'rendered_icon_lock',
      };
      if (
        sync.directOriginArcToIcon &&
        sync.originPromoteAnchor &&
        haversineMeters(
          sync.originPromoteAnchor.lat,
          sync.originPromoteAnchor.lon,
          nextLat,
          nextLon,
        ) >= ORIGIN_ARC_ADVANCE_PROMOTE_M
      ) {
        // Aircraft advanced >= 100 m since selection: promote cleanly to solid trail + origin arc to P_0
        const anchorPt = sync.originPromoteAnchor;
        const syncAltScale =
          Number.isFinite(sync.altitudeScale) && sync.altitudeScale > 0
            ? sync.altitudeScale
            : 1;
        const syncAltOffset = Number.isFinite(sync.altitudeOffsetM)
          ? sync.altitudeOffsetM
          : 0;
        const anchorJoinAltM = Math.max(
          0,
          Math.round(
            resolveVertexRenderAltM(anchorPt) * syncAltScale + syncAltOffset,
          ),
        );
        const promotedArc = sync.originArc
          ? {
              ...sync.originArc,
              toLat: anchorPt.lat,
              toLon: anchorPt.lon,
              toAltMeters: anchorJoinAltM,
              joinAltitudeMatched: true,
              directToIcon: false,
            }
          : null;
        const liveTrack = finiteNum(
          live.headingDeg ?? live.trackDeg ?? live.track,
        );
        renderBackfill({
          kind: 'aircraft',
          id: sync.id,
          callsign: sync.callsign,
          points: [anchorPt, nextHead],
          staticPoints: [anchorPt],
          liveTrackDeg: liveTrack,
          preSplined: true,
          color: sync.color,
          source: sync.source,
          originLabel: sync.originLabel,
          originArc: promotedArc,
          directOriginArcToIcon: false,
          originPixelOffset: { x: 22, y: -26 },
          routeLabel: sync.routeLabel,
          inboundOnly: sync.inboundOnly,
          rejectedAll: sync.rejectedAll,
          altitudeOffsetM: syncAltOffset,
          altitudeScale: syncAltScale,
          meshAltitudeM: nextHead.altMeters,
          finalPosition: nextHead,
          finalCartesian: live.meshCartesian || null,
          omitTrackStartBanner: sync.omitTrackStartBanner,
        });
        return true;
      }
      if (typeof bridge.updateCraftTrailHeadPosition === 'function') {
        const updated = bridge.updateCraftTrailHeadPosition(
          'aircraft',
          sync.id,
          nextHead,
        );
        if (updated) {
          sync.lastSyncedHead.lat = nextHead.lat;
          sync.lastSyncedHead.lon = nextHead.lon;
          sync.lastSyncedHead.altMeters = nextHead.altMeters;
          sync.lastSyncedHead.t = nextHead.t;
          return true;
        }
      }
      return false;
    }

    if (kind === 'vessel' && !sync.anchoredOnly) {
      const live = targetWindow.__OLIV_GET_SELECTED_VESSEL_STATE__?.();
      if (!live || String(live.mmsi || '').replace(/\D/g, '') !== sync.id) {
        return false;
      }
      const nextLat = finiteNum(live.lat);
      const nextLon = finiteNum(live.lon);
      if (nextLat === null || nextLon === null) return false;
      const stepM = haversineMeters(
        sync.lastSyncedHead.lat,
        sync.lastSyncedHead.lon,
        nextLat,
        nextLon,
      );
      if (stepM < LIVE_HEAD_SYNC_MIN_STEP_M) return false;
      const nextHead = {
        t:
          finiteNum(live.tIconSec ?? live.lastPositionEpoch) ??
          Math.floor(Date.now() / 1000),
        lat: nextLat,
        lon: nextLon,
        altMeters: 0,
        ...(live.meshCartesian &&
        Number.isFinite(live.meshCartesian.x) &&
        Number.isFinite(live.meshCartesian.y) &&
        Number.isFinite(live.meshCartesian.z)
          ? {
              x: live.meshCartesian.x,
              y: live.meshCartesian.y,
              z: live.meshCartesian.z,
            }
          : {}),
        source: 'rendered_icon_lock',
      };
      if (typeof bridge.updateCraftTrailHeadPosition === 'function') {
        const updated = bridge.updateCraftTrailHeadPosition(
          'vessel',
          sync.id,
          nextHead,
        );
        if (updated) {
          sync.lastSyncedHead.lat = nextHead.lat;
          sync.lastSyncedHead.lon = nextHead.lon;
          sync.lastSyncedHead.t = nextHead.t;
          return true;
        }
      }
    }
    return false;
  };

  // Expose poll-cadence passive snapshot tap hooks (NEVER called per-frame)
  const tapFlightSnapshot = (records, meta = {}) => {
    const res = passiveTap.tapSnapshot('aircraft', records, {
      force: Boolean(meta?.force),
    });
    if (!res.throttled) {
      syncSelectedHeadFromSnapshot('aircraft');
    }
    return res;
  };
  const tapVesselSnapshot = (records, meta = {}) => {
    const res = passiveTap.tapSnapshot('vessel', records, {
      force: Boolean(meta?.force),
      getVisual: meta?.getVisual || null,
    });
    if (!res.throttled) {
      syncSelectedHeadFromSnapshot('vessel');
    }
    return res;
  };
  targetWindow.__OLIV_TAP_FLIGHT_SNAPSHOT__ = tapFlightSnapshot;
  targetWindow.__OLIV_TAP_VESSEL_SNAPSHOT__ = tapVesselSnapshot;
  if (globalThis !== targetWindow) {
    globalThis.__OLIV_TAP_FLIGHT_SNAPSHOT__ = tapFlightSnapshot;
    globalThis.__OLIV_TAP_VESSEL_SNAPSHOT__ = tapVesselSnapshot;
  }

  const fetchAndRender = async ({
    kind,
    id,
    generation,
    endpoint,
    color,
    callsign = '',
    vesselLabel = '',
    vesselType = '',
    vesselDestination = '',
    navStatus = null,
    aisMsgType = null,
    posEpochSec = null,
    isVirtual = false,
    speedKt = null,
    liveTrackDeg = null,
    livePoint = null,
    clientPoints = null,
    meshState = null,
  }) => {
    const gen = Number.isFinite(generation)
      ? generation
      : selectionGeneration[kind];
    if (isStaleGeneration(kind, gen, id) || !id) return null;
    getRenderBridge()?.suppressStockTrail?.(kind, true);
    if (livePoint) recordLivePoint(kind, id, livePoint);
    if (Array.isArray(clientPoints)) {
      for (const cp of clientPoints) {
        recordLivePoint(kind, id, cp);
      }
    }
    try {
      activeControllers[kind]?.abort?.();
    } catch {
      /* ignore abort errors */
    }
    const ac =
      typeof AbortController === 'function' ? new AbortController() : null;
    activeControllers[kind] = ac;
    state.fetchCount += 1;

    try {
      // Gated by one-time session capability flag (`browserGlobeAdsbLolTraceCapable`)
      const browserTracePromise =
        kind === 'aircraft' && browserGlobeAdsbLolTraceCapable
          ? fetchClientBrowserTrace(id, ac?.signal).catch(() => ({
              callsign: '',
              points: [],
            }))
          : null;

      let serverPoints = [];
      let source = 'client_live_only';
      const fallbackReg = String(meshState?.registration || '').trim();
      let resolvedCallsign =
        kind === 'aircraft'
          ? sanitizeAircraftDisplayCallsign(callsign, {
              registration: fallbackReg,
              icao24: id,
            })
          : String(callsign || '').trim();
      let resolvedVesselName = String(vesselLabel || '').trim();
      let resolvedDestination = String(vesselDestination || '').trim();
      let serverOriginAirport = null;
      let serverDestAirport = null;
      let serverOriginStatus = null;
      let serverRouteLabel = '';
      let serverInboundOnly = false;
      let serverRouteRejected = false;
      let serverAnchoredSuppressed = false;
      let serverIsAton = false;
      let serverCardStatusBadge = '';
      let serverStalePill = '';
      let serverPosEpochSec = posEpochSec;
      let serverSegments = null;
      let serverOmitDepBanner = null;
      let serverLandCrossingsSuppressed = 0;
      let serverEstimatedChannelCount = 0;
      let serverLookbackHours = null;

      try {
        const resp = await doFetch(endpoint, {
          credentials: 'same-origin',
          headers: { Accept: 'application/json' },
          ...(ac ? { signal: ac.signal } : {}),
        });
        if (isStaleGeneration(kind, gen, id) || ac?.signal?.aborted)
          return null;
        if (resp && resp.ok) {
          const data = await resp.json().catch(() => null);
          if (isStaleGeneration(kind, gen, id) || ac?.signal?.aborted) {
            return null;
          }
          if (data && Array.isArray(data.points)) {
            serverPoints = data.points;
            source = data.source || source;
            if (kind === 'aircraft') {
              if (data.callsign) {
                const srvCs = sanitizeAircraftDisplayCallsign(data.callsign, {
                  registration: fallbackReg,
                  icao24: id,
                });
                if (srvCs) resolvedCallsign = srvCs;
              }
              if (data.originAirport) serverOriginAirport = data.originAirport;
              if (data.destinationAirport) {
                serverDestAirport = data.destinationAirport;
              }
              if (data.originStatus) serverOriginStatus = data.originStatus;
              if (data.route?.label)
                serverRouteLabel = String(data.route.label);
              if (data.inboundOnly) serverInboundOnly = true;
              if (data.routeRejected) serverRouteRejected = true;
            } else if (kind === 'vessel') {
              if (data.vesselName) {
                resolvedVesselName = String(data.vesselName).trim();
              }
              if (data.destination) {
                resolvedDestination = String(data.destination).trim();
              }
              if (data.anchoredSuppressed) serverAnchoredSuppressed = true;
              if (data.isAton) serverIsAton = true;
              if (data.cardStatusBadge) {
                serverCardStatusBadge = String(data.cardStatusBadge);
              }
              if (data.stalePill) serverStalePill = String(data.stalePill);
              if (finiteNum(data.posEpochSec) !== null) {
                serverPosEpochSec = finiteNum(data.posEpochSec);
              }
              if (Array.isArray(data.segments) && data.segments.length > 0) {
                serverSegments = data.segments;
              }
              if (typeof data.omitDepBanner === 'boolean') {
                serverOmitDepBanner = data.omitDepBanner;
              }
              if (Number.isFinite(Number(data.landCrossingsSuppressed))) {
                serverLandCrossingsSuppressed = Number(
                  data.landCrossingsSuppressed,
                );
              }
              if (Number.isFinite(Number(data.estimatedChannelCount))) {
                serverEstimatedChannelCount = Number(
                  data.estimatedChannelCount,
                );
              }
              if (Number.isFinite(Number(data.lookbackHours))) {
                serverLookbackHours = Number(data.lookbackHours);
              }
            }
          }
        }
      } catch (err) {
        if (
          err?.name === 'AbortError' ||
          ac?.signal?.aborted ||
          isStaleGeneration(kind, gen, id)
        ) {
          return null;
        }
        /* fall back cleanly to client passive + live points */
      }

      if (isStaleGeneration(kind, gen, id) || ac?.signal?.aborted) return null;

      // If server had sparse points (< 4), await parallel browser CORS trace fetch (when capable)
      let browserTracePoints = [];
      if (browserTracePromise && serverPoints.length < 4) {
        const bTrace = await browserTracePromise;
        if (isStaleGeneration(kind, gen, id) || ac?.signal?.aborted)
          return null;
        if (bTrace?.points?.length > 0) {
          browserTracePoints = bTrace.points;
          if (!resolvedCallsign && bTrace.callsign) {
            resolvedCallsign = bTrace.callsign;
          }
          if (source === 'client_live_only') {
            source = 'browser_globe_adsb_lol_cors';
          }
        }
      }

      const passiveAndLive = getLivePoints(kind, id);
      const mergedRaw =
        kind === 'vessel'
          ? mergeMonotonicVesselClientPoints(serverPoints, passiveAndLive)
          : mergeClientAndServerTrackPoints(
              browserTracePoints.length > 0
                ? [...serverPoints, ...browserTracePoints]
                : serverPoints,
              passiveAndLive,
            );

      if (kind === 'aircraft') {
        const effSpeedKt = finiteNum(speedKt ?? meshState?.speedKt);
        // Stage 3.1 Gate 1A: Normalize per-point historical baroAltM before spike/band splitting
        const baroNormalizedRaw = normalizeHistoricalBaroAltitudes(mergedRaw);
        // Stage 3.0.6: Transponder-time dedup (<= 1.5s) + 1-pass kinematic spike filter
        const spikeCleaned = filterAircraftKinematicSpikes(baroNormalizedRaw, {
          speedKt: effSpeedKt,
        });
        const smoothed = smoothLowSpeedClientAircraftTrack(
          spikeCleaned.points,
          {
            speedKt: effSpeedKt,
          },
        );

        // Stage 3.0.5 / 3.0.6 / 3.1: Lock deterministically to live rendered 3D mesh P_mesh
        // with exact 1:1 visual-altitude parity and close-up glTF aft tailcone lock.
        const latestMesh =
          targetWindow.__OLIV_GET_SELECTED_AIRCRAFT_STATE__?.() ||
          meshState ||
          null;
        const meshMatches =
          latestMesh &&
          (!latestMesh.icao24 ||
            String(latestMesh.icao24).toLowerCase() === id);
        const renderAltM =
          meshMatches &&
          Number.isFinite(
            Number(latestMesh.meshHeightM ?? latestMesh.renderAltitudeM),
          )
            ? Number(latestMesh.meshHeightM ?? latestMesh.renderAltitudeM)
            : finiteNum(livePoint?.altMeters);
        const sameFixBaroAltM =
          meshMatches && Number.isFinite(Number(latestMesh.baroAltitudeM))
            ? Number(latestMesh.baroAltitudeM)
            : null;
        const parity = computeMeshAltitudeParity({
          meshHeightM: renderAltM,
          baroAltM: sameFixBaroAltM,
          onGround: Boolean(meshMatches && latestMesh.onGround === true),
        });
        const altitudeOffsetM = parity.altitudeOffsetM;
        const altitudeScale = parity.altitudeScale;

        const effHeading = finiteNum(
          (meshMatches
            ? (latestMesh.headingDeg ?? latestMesh.trackDeg ?? latestMesh.track)
            : null) ??
            liveTrackDeg ??
            livePoint?.heading ??
            smoothed.points[smoothed.points.length - 1]?.heading,
        );
        const iconState =
          meshMatches &&
          Number.isFinite(Number(latestMesh.lat)) &&
          Number.isFinite(Number(latestMesh.lon))
            ? {
                lat: Number(latestMesh.lat),
                lon: Number(latestMesh.lon),
                renderAltitudeM:
                  renderAltM !== null ? renderAltM : (sameFixBaroAltM ?? 0),
                baroAltM:
                  sameFixBaroAltM ??
                  finiteNum(livePoint?.baroAltM ?? livePoint?.altMeters) ??
                  renderAltM ??
                  0,
                tIconSec: finiteNum(latestMesh.tIconSec) ?? 0,
                headingDeg: effHeading,
                onGround: latestMesh.onGround === true,
              }
            : livePoint &&
                Number.isFinite(Number(livePoint.lat)) &&
                Number.isFinite(Number(livePoint.lon))
              ? {
                  lat: Number(livePoint.lat),
                  lon: Number(livePoint.lon),
                  renderAltitudeM:
                    finiteNum(livePoint.renderAltM ?? livePoint.altMeters) ?? 0,
                  baroAltM:
                    finiteNum(livePoint.baroAltM ?? livePoint.altMeters) ?? 0,
                  tIconSec: finiteNum(livePoint.t) ?? 0,
                  headingDeg: effHeading,
                  onGround: livePoint.onGround === true,
                }
              : null;

        // Apply Timestamp + Circuit-Loop-Safe Tail Trim + Exact Tail Termination + 1-Point Direct Origin-Arc Continuity
        const locked = lockTrailToRenderedIcon(smoothed.points, iconState);
        const merged = locked.points;
        const finalPositionRaw = locked.iconPoint
          ? {
              lat: locked.iconPoint.lat,
              lon: locked.iconPoint.lon,
              altMeters: locked.iconPoint.altMeters,
              renderAltM: locked.iconPoint.renderAltM,
              baroAltM: locked.iconPoint.baroAltM,
            }
          : null;
        const finalCartesian =
          meshMatches &&
          latestMesh?.meshCartesian &&
          Number.isFinite(latestMesh.meshCartesian.x) &&
          Number.isFinite(latestMesh.meshCartesian.y) &&
          Number.isFinite(latestMesh.meshCartesian.z)
            ? latestMesh.meshCartesian
            : null;
        const finalPosition =
          finalPositionRaw &&
          !finalCartesian &&
          meshMatches &&
          Number.isFinite(Number(latestMesh?.tailconeOffsetM)) &&
          Number(latestMesh.tailconeOffsetM) > 0
            ? applyAftTailconeOffset(finalPositionRaw, {
                headingDeg: effHeading,
                tailconeOffsetM: Number(latestMesh.tailconeOffsetM),
              })
            : finalPositionRaw;

        // Browser-side CORS route fallback (`vrs-standing-data.adsb.lol` + `adsbdb.com`) —
        // strictly gated through the 3-Invariant Kinematic Gate (+ 65 km TMA SID exemption)!
        if (!serverOriginAirport && !serverInboundOnly && resolvedCallsign) {
          const refPos =
            finalPosition || merged[merged.length - 1] || livePoint || null;
          const clientRoute = await fetchClientCallsignRoute(
            resolvedCallsign,
            ac?.signal,
            {
              lat: refPos?.lat ?? null,
              lon: refPos?.lon ?? null,
            },
          );
          if (isStaleGeneration(kind, gen, id) || ac?.signal?.aborted) {
            return null;
          }
          if (clientRoute) {
            const legCandidates =
              Array.isArray(clientRoute.multiLegs) &&
              clientRoute.multiLegs.length > 0
                ? clientRoute.multiLegs
                : [clientRoute];
            let matchedLeg = null;
            let bestInbound = null;
            for (let li = 0; li < legCandidates.length; li += 1) {
              const leg = legCandidates[li];
              const verdict = validateClientRouteKinematics(leg, {
                p0: merged[0] || livePoint || null,
                pNow:
                  finalPosition ||
                  merged[merged.length - 1] ||
                  livePoint ||
                  null,
                liveTrackDeg: effHeading,
                points: merged,
              });
              if (verdict.valid) {
                matchedLeg = leg;
                break;
              }
              if (
                !bestInbound &&
                verdict.inboundOnly &&
                verdict.inboundAirport
              ) {
                bestInbound = verdict;
              }
            }
            if (matchedLeg) {
              serverRouteRejected = false;
              if (matchedLeg.originAirport) {
                serverOriginAirport = matchedLeg.originAirport;
              }
              if (!serverDestAirport && matchedLeg.destinationAirport) {
                serverDestAirport = matchedLeg.destinationAirport;
              }
            } else if (bestInbound) {
              serverOriginAirport = null;
              serverDestAirport = bestInbound.inboundAirport;
              serverInboundOnly = true;
              serverRouteRejected = false;
              serverRouteLabel =
                bestInbound.routeLabel ||
                `→ ${bestInbound.inboundAirport.code}`;
            } else {
              serverRouteRejected = true;
            }
          }
        }

        if (isStaleGeneration(kind, gen, id) || ac?.signal?.aborted) {
          return null;
        }

        const currentBaroM =
          finalPosition?.baroAltM ?? sameFixBaroAltM ?? renderAltM ?? null;
        const currentAltFt =
          currentBaroM !== null
            ? Math.round(currentBaroM * FEET_PER_METER)
            : null;
        const originMeta = classifyAircraftOrigin(merged, {
          callsign: resolvedCallsign,
          originAirport: serverInboundOnly ? null : serverOriginAirport,
          serverOriginStatus: serverInboundOnly ? null : serverOriginStatus,
          arcColor: '#F59E0B',
          directOriginArcToIcon: locked.directOriginArcToIcon,
          iconPoint: locked.iconPoint,
          currentOnGround: Boolean(iconState?.onGround === true),
          currentAltFt,
          altitudeScale,
          altitudeOffsetM,
        });

        // Stage 3.0.8 TMA SID 4-Band 3D Runway Climb Ramp (`TGW59` `MEL -> SIN` fix):
        // Whenever a validated departure's earliest airborne fix P_0 is within
        // <= 45 km of ORIGIN and <= 18,000 ft barometric, prepend a curved 4-band
        // 3D climb ramp from ORIGIN (baroAltM = 0) into P_0 and display `<ORIGIN> DEP`.
        const runwayRamp =
          !serverInboundOnly &&
          serverOriginAirport &&
          originMeta.isCurrentlyAirborne &&
          !originMeta.startsOnGround &&
          merged.length >= 1
            ? buildRunwayClimbRamp(serverOriginAirport, merged[0], {
                nextFix: merged[1] || null,
              })
            : null;
        const runwayOriginMarker =
          runwayRamp?.originMarker || originMeta.originDepMarker || null;
        let effectiveOriginArc =
          serverInboundOnly || runwayRamp ? null : originMeta.originArc;
        // Phase 3B.1: Retain origin-to-first-fix dashed segment with matched join
        // altitude when partial outback flight traces hydrate over an active arc.
        if (
          !effectiveOriginArc &&
          !serverInboundOnly &&
          !runwayRamp &&
          !originMeta.startsOnGround &&
          originMeta.isCurrentlyAirborne &&
          merged.length >= 1 &&
          activeSyncState.aircraft?.id === id &&
          activeSyncState.aircraft?.originArc &&
          Number.isFinite(activeSyncState.aircraft.originArc.fromLat) &&
          Number.isFinite(activeSyncState.aircraft.originArc.fromLon)
        ) {
          const prevArc = activeSyncState.aircraft.originArc;
          const p0 = merged[0];
          const p0DistKm =
            haversineMeters(prevArc.fromLat, prevArc.fromLon, p0.lat, p0.lon) /
            1000;
          if (p0DistKm > ORIGIN_ARC_MIN_DISTANCE_KM) {
            const p0JoinAltM = Math.max(
              0,
              Math.round(
                resolveVertexRenderAltM(p0) *
                  (Number.isFinite(altitudeScale) && altitudeScale > 0
                    ? altitudeScale
                    : 1) +
                  (Number.isFinite(altitudeOffsetM) ? altitudeOffsetM : 0),
              ),
            );
            effectiveOriginArc = {
              ...prevArc,
              toLat: p0.lat,
              toLon: p0.lon,
              toAltMeters: p0JoinAltM,
              joinAltitudeMatched: true,
              distanceKm: Math.round(p0DistKm * 10) / 10,
              directToIcon: Boolean(locked.directOriginArcToIcon),
            };
          }
        }
        const directOriginArcActive = Boolean(
          !runwayRamp &&
          locked.directOriginArcToIcon &&
          !serverInboundOnly &&
          effectiveOriginArc,
        );
        const origCode = serverInboundOnly
          ? ''
          : serverOriginAirport?.code ||
            serverOriginAirport?.iata ||
            effectiveOriginArc?.fromCode ||
            '';
        const destCode =
          serverDestAirport?.code || serverDestAirport?.iata || '';
        const routeLabel = serverInboundOnly
          ? serverRouteLabel || (destCode ? `→ ${destCode}` : '')
          : serverRouteLabel ||
            (origCode && destCode
              ? `${origCode} → ${destCode}`
              : origCode
                ? `${origCode} DEP`
                : destCode
                  ? `→ ${destCode}`
                  : '');
        const splineInput = runwayRamp
          ? [...runwayRamp.points.slice(0, -1), ...merged]
          : merged;
        const splineRes =
          !directOriginArcActive && splineInput.length >= 2
            ? buildAerodynamicAircraftSpline(splineInput, {
                meshPoint: finalPosition || splineInput[splineInput.length - 1],
                liveTrackDeg: effHeading,
              })
            : null;
        const anchorClearanceM =
          splineRes?.anchorPoint && splineRes?.meshPoint
            ? Math.round(
                haversineMeters(
                  splineRes.anchorPoint.lat,
                  splineRes.anchorPoint.lon,
                  splineRes.meshPoint.lat,
                  splineRes.meshPoint.lon,
                ),
              )
            : null;
        return renderBackfill({
          kind: 'aircraft',
          id,
          callsign: resolvedCallsign,
          points: splineRes ? splineRes.points : splineInput,
          rawPointCount: merged.length,
          staticPoints: splineRes ? splineRes.staticPoints : null,
          anchorBearingDeg: splineRes ? splineRes.anchorBearingDeg : null,
          liveTrackDeg: effHeading,
          preSplined: Boolean(splineRes),
          splineMeta: splineRes
            ? {
                subdividedTurnCount: splineRes.subdividedTurnCount,
                hairpinGuidedCount: splineRes.hairpinGuidedCount || 0,
                sparseClimbGapCount: splineRes.sparseClimbGapCount,
                trimmedAnchorClearanceCount:
                  splineRes.trimmedAnchorClearanceCount,
                maxConsecutiveDeflectionDeg:
                  splineRes.maxConsecutiveDeflectionDeg,
                anchorClearanceM,
              }
            : null,
          color,
          source,
          originLabel: runwayOriginMarker
            ? runwayOriginMarker.label
            : originMeta.originLabel,
          originArc: effectiveOriginArc,
          runwayOriginMarker,
          directOriginArcToIcon: directOriginArcActive,
          originPixelOffset: { x: 22, y: -26 },
          originStatus: originMeta,
          routeLabel,
          inboundOnly: serverInboundOnly,
          rejectedAll: serverRouteRejected && !routeLabel,
          altitudeOffsetM,
          altitudeScale,
          meshAltitudeM: renderAltM,
          meshBaroAltM:
            finalPosition?.baroAltM ?? sameFixBaroAltM ?? renderAltM ?? null,
          finalPosition,
          finalCartesian,
          iconLockMeta: {
            priorCount: locked.priorCount,
            strippedFutureCount: locked.strippedFutureCount,
            strippedNoseOvershootCount: locked.strippedNoseOvershootCount,
            strippedNearIconCount: locked.strippedNearIconCount,
            removedSpikeCount: spikeCleaned.removedSpikeCount,
            removedSpacingCount: spikeCleaned.removedSpacingCount,
            directOriginArcToIcon: directOriginArcActive,
            tailGapMeters: locked.tailGapMeters,
          },
          omitTrackStartBanner:
            originMeta.suppressTakeoffPill ||
            originMeta.preferOriginDep ||
            (!originMeta.startsOnGround && !runwayRamp),
        });
      }

      // Vessel AMSA ATON & Stage 3.0.8 / 3.1 Hard `2.2 kt` Physical Guard + AIS Text Sanitizer
      resolvedVesselName = sanitizeClientVesselName(resolvedVesselName);
      resolvedDestination = sanitizeClientVesselName(resolvedDestination);
      const nowSec = Math.floor(Date.now() / 1000);
      const vesselSpeedVal = finiteNum(speedKt);
      const physicallyUnderway =
        vesselSpeedVal === null || vesselSpeedVal > ANCHOR_HARD_SPEED_GUARD_KT;
      const isBeacon =
        !physicallyUnderway &&
        isStationaryBeaconText(
          resolvedVesselName,
          vesselType,
          isVirtual,
          id,
          vesselSpeedVal,
        );
      const jitter = filterClientVesselAnchorJitter(mergedRaw, vesselSpeedVal, {
        isStationaryBeacon: isBeacon,
        mmsi: id,
        name: resolvedVesselName,
        destination: resolvedDestination,
        navStatus,
        shipType: vesselType,
        aisMsgType,
        isVirtual,
        nowSec,
      });
      const isAton =
        !physicallyUnderway && Boolean(serverIsAton || jitter.isAton);
      const effPosEpochSec =
        serverPosEpochSec ??
        (mergedRaw.length > 0 ? mergedRaw[mergedRaw.length - 1].t : null);
      const stalePill =
        serverStalePill || formatClientStalePill(effPosEpochSec, nowSec) || '';
      const rawCardBadge = physicallyUnderway
        ? ''
        : isAton
          ? 'NAVIGATION AID (ATON)'
          : serverCardStatusBadge ||
            jitter.cardStatusBadge ||
            jitter.statusBadge ||
            (isBeacon ? 'STATIONARY' : '');
      const specialMmsi = (() => {
        const d = String(id || '').replace(/\D/g, '');
        if (/^99\d{7}$/.test(d)) {
          return {
            code: 'ATON',
            type: 'AID TO NAV (ATON)',
            badge: 'ATON BEACON',
            stationary: true,
            suppressWake: true,
            isAton: true,
          };
        }
        if (/^00\d{7}$/.test(d)) {
          return {
            code: 'COAST_STATION',
            type: 'COAST STATION',
            badge: 'SHORE STATION',
            stationary: true,
            suppressWake: true,
            isAton: false,
          };
        }
        if (/^98\d{7}$/.test(d)) {
          return {
            code: 'AUXILIARY_CRAFT',
            type: 'AUXILIARY CRAFT',
            badge: 'AUXILIARY CRAFT',
            stationary: false,
            suppressWake: false,
            isAton: false,
          };
        }
        if (/^(970|972|974)\d{6}$/.test(d)) {
          return {
            code: 'DISTRESS_BEACON',
            type: 'AIS-SART / MOB / EPIRB',
            badge: 'AIS-SART / MOB / EPIRB',
            stationary: false,
            suppressWake: true,
            isAton: false,
          };
        }
        if (/^111\d{6}$/.test(d)) {
          return {
            code: 'SAR_AIRCRAFT',
            type: 'SAR AIRCRAFT',
            badge: 'SAR AIRCRAFT',
            stationary: false,
            suppressWake: false,
            isAton: false,
          };
        }
        return null;
      })();
      const effectiveIsAton = Boolean(isAton || specialMmsi?.isAton);
      const cardBadge =
        specialMmsi?.badge ||
        (physicallyUnderway &&
        /ANCHORED|STATIONARY|ATON|NAVIGATION AID/i.test(rawCardBadge)
          ? ''
          : rawCardBadge);
      const headerStatusBadge =
        specialMmsi?.badge ||
        formatVesselCardHeaderStatus({
          isAton: effectiveIsAton,
          isAnchored: Boolean(
            !physicallyUnderway &&
            (jitter.isAnchored || cardBadge === 'ANCHORED'),
          ),
          isStationaryBeacon: isBeacon || Boolean(specialMmsi?.stationary),
          speedKt: vesselSpeedVal,
          posEpochSec: effPosEpochSec,
          nowSec,
          stalePill,
        });

      const shouldSuppressSpike =
        Boolean(specialMmsi?.suppressWake) ||
        (!physicallyUnderway &&
          (effectiveIsAton ||
            jitter.suppressWakeSpike ||
            (serverAnchoredSuppressed && !jitter.hasVerifiedRecentTransit)));

      if (isStaleGeneration(kind, gen, id) || ac?.signal?.aborted) return null;

      if (shouldSuppressSpike) {
        const anchorPt =
          jitter.anchorPosition ||
          livePoint ||
          mergedRaw[mergedRaw.length - 1] ||
          null;
        const badgeWord =
          specialMmsi?.badge ||
          (effectiveIsAton
            ? 'ATON BEACON'
            : cardBadge || (isBeacon ? 'STATIONARY' : 'ANCHORED'));
        const badge = resolvedVesselName
          ? `${resolvedVesselName} · ${badgeWord}`
          : badgeWord;
        return renderBackfill({
          kind: 'vessel',
          id,
          points: [],
          segments: [],
          color,
          source,
          originLabel: badge,
          anchoredOnly: true,
          hideStartDot: true,
          isAton: effectiveIsAton,
          statusBadge: badge,
          cardStatusBadge: badgeWord,
          headerStatusBadge,
          stalePill,
          posEpochSec: effPosEpochSec,
          anchorPosition: anchorPt,
          originPixelOffset: { x: 28, y: -26 },
          lookbackHours: serverLookbackHours,
          omitDepBanner: true,
          suppressAnchoredBillboard: true,
        });
      }

      // Lock moving/verified-transit vessel wake flush to rendered hull stern
      const liveVesselState =
        targetWindow.__OLIV_GET_SELECTED_VESSEL_STATE__?.() || null;
      const hullLengthM = finiteNum(
        liveVesselState?.length ?? liveVesselState?.hullLengthM,
      );
      const vesselIconState =
        liveVesselState &&
        String(liveVesselState.mmsi || '').replace(/\D/g, '') === id &&
        Number.isFinite(Number(liveVesselState.lat)) &&
        Number.isFinite(Number(liveVesselState.lon))
          ? {
              lat: Number(liveVesselState.lat),
              lon: Number(liveVesselState.lon),
              renderAltitudeM: 0,
              tIconSec:
                finiteNum(
                  liveVesselState.tIconSec ?? liveVesselState.lastPositionEpoch,
                ) ?? 0,
              headingDeg: finiteNum(
                liveVesselState.headingDeg ?? liveVesselState.course,
              ),
              hullLengthM,
            }
          : null;
      const voyageSplit = splitActiveMaritimeVoyageLeg(jitter.points, {
        currentSpeedKt: vesselSpeedVal,
        isAnchored: jitter.isAnchored,
      });
      const bowFiltered = stripUnderwayForwardOfBowGhosts(voyageSplit.points, {
        shipPoint: vesselIconState,
        speedKt: vesselSpeedVal,
        headingDeg: vesselIconState?.headingDeg ?? null,
        hullLengthM,
      });
      const sternCleanedVesselPoints = vesselIconState
        ? trimTrailingVesselSternWeldSpikes(bowFiltered.points, vesselIconState)
        : trimTrailingVesselSternWeldSpikes(bowFiltered.points);
      const vesselLocked = vesselIconState
        ? lockTrailToRenderedIcon(sternCleanedVesselPoints, vesselIconState)
        : {
            points: sternCleanedVesselPoints,
            priorCount: sternCleanedVesselPoints.length,
            iconPoint: null,
          };
      const rawFinalVesselPoints =
        vesselLocked.priorCount >= 1
          ? vesselLocked.points
          : sternCleanedVesselPoints;
      const dampedStern = buildDampedMaritimeSternWeld(rawFinalVesselPoints, {
        shipPoint: vesselIconState,
        headingDeg: vesselIconState?.headingDeg ?? null,
        speedKt: vesselSpeedVal,
        hullLengthM,
      });
      const finalVesselPoints =
        dampedStern.points.length >= 2
          ? dampedStern.points
          : rawFinalVesselPoints;

      // Stage 3.1 Gate 1B: Terminal 1-2 fix hull-approach U-turn trim (`PV WARNA`
      // wake retention) + <= 2 km geodesic ocean chord subdivision (`MSC KATYA R.`)
      const racetrack = trimMaritimeRacetrackWake(finalVesselPoints, {
        headingDeg: vesselIconState?.headingDeg ?? null,
      });
      const clientTrimmedLeg =
        voyageSplit.splitApplied || bowFiltered.strippedCount > 0;
      const rawResolvedVesselSegments =
        racetrack.hasReversal || clientTrimmedLeg
          ? racetrack.segments
          : serverSegments && serverSegments.length > 0
            ? serverSegments.map((seg, idx, arr) => {
                const segCleaned = stripUnderwayForwardOfBowGhosts(
                  seg.points || [],
                  {
                    shipPoint: vesselIconState,
                    speedKt: vesselSpeedVal,
                    headingDeg: vesselIconState?.headingDeg ?? null,
                    hullLengthM,
                  },
                ).points;
                const weldedSegPts =
                  idx === arr.length - 1 && seg.kind !== 'PRE_REVERSAL_DIM'
                    ? buildDampedMaritimeSternWeld(segCleaned, {
                        shipPoint: vesselIconState,
                        headingDeg: vesselIconState?.headingDeg ?? null,
                        speedKt: vesselSpeedVal,
                        hullLengthM,
                      }).points
                    : segCleaned;
                return { ...seg, points: weldedSegPts };
              })
            : racetrack.segments;
      const resolvedVesselSegments = rawResolvedVesselSegments
        .map((seg) => ({
          ...seg,
          points: densifyClientGeodesicWakeChords(seg.points || []),
        }))
        .filter((seg) => seg.points.length >= 2);
      const totalWakeLengthKm = racetrack.totalWakeLengthKm;

      const depLabel = resolvedVesselName
        ? `${resolvedVesselName} DEP`
        : 'DEPARTURE';
      const omitDepBanner =
        serverOmitDepBanner !== null
          ? serverOmitDepBanner
          : jitter.isAnchored ||
            (vesselSpeedVal !== null && vesselSpeedVal <= 2.0);

      if (isStaleGeneration(kind, gen, id) || ac?.signal?.aborted) return null;

      return renderBackfill({
        kind: 'vessel',
        id,
        points: racetrack.hasReversal
          ? racetrack.activePoints
          : finalVesselPoints,
        segments: resolvedVesselSegments,
        color,
        source,
        originLabel: depLabel,
        originPixelOffset: { x: 22, y: -22 },
        isAton: false,
        hideStartDot: racetrack.hideStartDot,
        totalWakeLengthKm,
        vesselSpeedKt: vesselSpeedVal,
        vesselHeadingDeg: vesselIconState?.headingDeg ?? null,
        hullLengthM,
        finalCartesian:
          vesselIconState && liveVesselState?.meshCartesian
            ? liveVesselState.meshCartesian
            : null,
        statusBadge: jitter.statusBadge || '',
        cardStatusBadge: cardBadge,
        headerStatusBadge,
        stalePill,
        posEpochSec: effPosEpochSec,
        lookbackHours: serverLookbackHours,
        omitDepBanner,
        landCrossingsSuppressed: serverLandCrossingsSuppressed,
        estimatedChannelCount: serverEstimatedChannelCount,
        suppressAnchoredBillboard: Boolean(jitter.isAnchored),
      });
    } finally {
      if (activeControllers[kind] === ac) {
        activeControllers[kind] = null;
      }
    }
  };

  const selectAircraft = (icao24, opts = {}) => {
    const clean = extractIcao24({ icao24 });
    if (!clean) return Promise.resolve(null);
    const gen =
      Number.isFinite(opts._generation) &&
      selectionGeneration.aircraft === opts._generation &&
      selectedId.aircraft === clean
        ? opts._generation
        : ++selectionGeneration.aircraft;
    selectedId.aircraft = clean;
    activeAircraftId = clean;
    const ctxMeta = readFlightContextRoute(targetWindow, clean);
    const meshState =
      targetWindow.__OLIV_GET_SELECTED_AIRCRAFT_STATE__?.() || null;
    const parsedRoute = parseRouteCodes(opts.route || '');
    const callsign = String(
      opts.callsign ||
        opts.label ||
        meshState?.callsign ||
        ctxMeta.callsign ||
        '',
    ).trim();
    const origin = String(
      opts.origin || parsedRoute.origin || ctxMeta.origin || '',
    )
      .trim()
      .toUpperCase();
    const dest = String(opts.dest || parsedRoute.dest || ctxMeta.dest || '')
      .trim()
      .toUpperCase();
    const liveLat = finiteNum(
      opts.lat ?? opts.livePoint?.lat ?? meshState?.lat,
    );
    const liveLon = finiteNum(
      opts.lon ?? opts.livePoint?.lon ?? meshState?.lon,
    );
    const liveTrackDeg = finiteNum(
      opts.track ??
        opts.heading ??
        opts.livePoint?.heading ??
        meshState?.headingDeg ??
        meshState?.trackDeg ??
        meshState?.track,
    );
    const liveAltFt = finiteNum(
      opts.altFt ??
        meshState?.altFt ??
        (finiteNum(
          opts.livePoint?.baroAltM ??
            meshState?.baroAltitudeM ??
            opts.livePoint?.altMeters ??
            meshState?.renderAltitudeM,
        ) !== null
          ? Math.round(
              finiteNum(
                opts.livePoint?.baroAltM ??
                  meshState?.baroAltitudeM ??
                  opts.livePoint?.altMeters ??
                  meshState?.renderAltitudeM,
              ) * FEET_PER_METER,
            )
          : null),
    );
    const speedKt = finiteNum(
      opts.speedKt ?? opts.speed ?? opts.livePoint?.speed ?? meshState?.speedKt,
    );

    const params = new URLSearchParams({ icao24: clean });
    if (callsign) params.set('callsign', callsign);
    if (origin) params.set('origin', origin);
    if (dest) params.set('dest', dest);
    if (liveLat !== null)
      params.set('lat', String(Math.round(liveLat * 1e4) / 1e4));
    if (liveLon !== null)
      params.set('lon', String(Math.round(liveLon * 1e4) / 1e4));
    if (liveTrackDeg !== null)
      params.set('track', String(Math.round(liveTrackDeg)));
    if (liveAltFt !== null) params.set('altFt', String(Math.round(liveAltFt)));
    if (speedKt !== null)
      params.set('speedKt', String(Math.round(speedKt * 10) / 10));

    return fetchAndRender({
      kind: 'aircraft',
      id: clean,
      generation: gen,
      endpoint: `/api/oliv/tracks/aircraft?${params.toString()}`,
      color: opts.isMilitary ? '#F59E0B' : '#38BDF8',
      callsign,
      speedKt,
      liveTrackDeg,
      livePoint: opts.livePoint || null,
      clientPoints: opts.clientPoints || null,
      meshState,
    });
  };

  const selectVessel = (mmsi, opts = {}) => {
    const clean = extractMmsi({ mmsi });
    if (!clean) return Promise.resolve(null);
    const gen = ++selectionGeneration.vessel;
    selectedId.vessel = clean;
    const liveState =
      targetWindow.__OLIV_GET_SELECTED_VESSEL_STATE__?.() || null;
    const stateMatch =
      liveState && String(liveState.mmsi || '').replace(/\D/g, '') === clean
        ? liveState
        : null;
    const speedKt = finiteNum(
      opts.speedKt ?? opts.speed ?? stateMatch?.speedKt,
    );
    const vesselLabel = sanitizeClientVesselName(
      opts.label || opts.name || stateMatch?.name || '',
    );
    const vesselType = String(
      opts.type ||
        opts.shipType ||
        stateMatch?.shipType ||
        stateMatch?.type ||
        '',
    ).trim();
    const vesselDestination = String(
      opts.destination || opts.dest || stateMatch?.destination || '',
    ).trim();
    const navStatus = finiteNum(opts.navStatus ?? stateMatch?.navStatus);
    const aisMsgType = finiteNum(
      opts.aisMsgType ?? stateMatch?.msgType ?? stateMatch?.aisMsgType,
    );
    const posEpochSec = finiteNum(
      opts.posEpochSec ??
        stateMatch?.lastPositionEpoch ??
        stateMatch?.posEpochSec,
    );
    const isVirtual = Boolean(opts.virtual ?? stateMatch?.virtual);
    const canBeAnchoredOrBeacon =
      speedKt !== null && speedKt <= ANCHOR_HARD_SPEED_GUARD_KT;
    const isBeacon =
      canBeAnchoredOrBeacon &&
      (Boolean(opts.isStationaryBeacon) ||
        isStationaryBeaconText(
          vesselLabel,
          vesselType,
          isVirtual,
          clean,
          speedKt,
        ));
    const vesselHeading = finiteNum(
      opts.headingDeg ??
        opts.heading ??
        opts.cog ??
        stateMatch?.headingDeg ??
        stateMatch?.course,
    );
    const params = new URLSearchParams({ mmsi: clean });
    if (speedKt !== null) params.set('speed', String(speedKt));
    if (vesselHeading !== null && vesselHeading >= 0 && vesselHeading < 360.5) {
      params.set('heading', String(Math.round(vesselHeading)));
    }
    if (isBeacon) params.set('beacon', '1');
    if (vesselLabel) params.set('name', vesselLabel.slice(0, 64));
    if (vesselType) params.set('type', vesselType.slice(0, 32));
    if (vesselDestination) params.set('dest', vesselDestination.slice(0, 64));
    if (navStatus !== null) params.set('navStatus', String(navStatus));
    if (aisMsgType !== null) params.set('msgType', String(aisMsgType));
    if (posEpochSec !== null)
      params.set('posEpoch', String(Math.floor(posEpochSec)));
    if (opts.hours && Number.isFinite(Number(opts.hours))) {
      params.set('hours', String(Math.round(Number(opts.hours))));
    } else if (
      canBeAnchoredOrBeacon &&
      (isBeacon ||
        navStatus === 1 ||
        navStatus === 5 ||
        speedKt <= ANCHOR_SWELL_SPEED_KT)
    ) {
      params.set('hours', '168');
    }
    return fetchAndRender({
      kind: 'vessel',
      id: clean,
      generation: gen,
      endpoint: `/api/oliv/tracks/vessel?${params.toString()}`,
      color: '#22D3EE',
      vesselLabel,
      vesselType,
      vesselDestination,
      navStatus,
      aisMsgType,
      posEpochSec,
      isVirtual,
      speedKt,
      livePoint: opts.livePoint || null,
      clientPoints: opts.clientPoints || null,
    });
  };

  const clear = (kind = null) => {
    const kinds = kind ? [kind] : ['aircraft', 'vessel'];
    for (const k of kinds) {
      selectionGeneration[k] += 1;
      selectedId[k] = null;
      if (k === 'aircraft') {
        activeAircraftId = null;
        delete targetWindow.__OLIV_SELECTED_FLIGHT_ROUTE__;
        targetWindow.__OLIV_CLEAR_ORIGIN_PILL_RECT__?.();
        targetWindow.__OLIV_CLEAR_CUSTOM_TRAIL_PILL_RECT__?.(-1);
        if (routeRecheckTimer !== null) {
          clearTimeout(routeRecheckTimer);
          routeRecheckTimer = null;
        }
      } else if (k === 'vessel') {
        delete targetWindow.__OLIV_SELECTED_VESSEL_STATUS__;
        targetWindow.__OLIV_CLEAR_CUSTOM_TRAIL_PILL_RECT__?.(1);
      }
      try {
        activeControllers[k]?.abort?.();
      } catch {
        /* ignore abort errors */
      }
      activeControllers[k] = null;
      activeSyncState[k] = null;
      state[k] = null;
      getRenderBridge()?.clearCraftBackfillTrail?.(k);
    }
  };

  const onAwarenessSelected = (ev) => {
    const detail = ev?.detail;
    if (!detail) return;
    const layerId = String(detail.layerId || '').toLowerCase();
    if (layerId !== 'flights' && layerId !== 'military') return;
    const icao24 = extractIcao24(detail);
    if (!icao24) return;
    // Capture monotonic selectionGeneration synchronously BEFORE queueMicrotask so
    // an immediate deselect/switch aborts and suppresses any queued microtask callback.
    const capturedGen = ++selectionGeneration.aircraft;
    selectedId.aircraft = icao24;
    activeAircraftId = icao24;
    const pos = detail.position || null;
    const parsedRoute = parseRouteCodes(
      detail.route || detail.properties?.route || '',
    );
    const initialOrigin =
      detail.origin || detail.properties?.origin || parsedRoute.origin || '';
    const initialDest =
      detail.dest ||
      detail.destination ||
      detail.properties?.dest ||
      detail.properties?.destination ||
      parsedRoute.dest ||
      '';
    const livePoint = pos
      ? {
          lat: pos.lat ?? pos.latitude,
          lon: pos.lon ?? pos.longitude,
          altMeters: pos.altMeters ?? pos.altitude ?? 0,
          heading:
            detail.heading ??
            detail.track ??
            detail.properties?.heading ??
            detail.properties?.track ??
            undefined,
          speed:
            detail.speedKt ??
            detail.speed ??
            detail.properties?.speedKt ??
            detail.properties?.gs ??
            undefined,
        }
      : null;

    if (routeRecheckTimer !== null) {
      clearTimeout(routeRecheckTimer);
      routeRecheckTimer = null;
    }

    queueMicrotask(() => {
      if (isStaleGeneration('aircraft', capturedGen, icao24)) return;
      const ctx = readFlightContextRoute(targetWindow, icao24);
      const resolvedOrigin = initialOrigin || ctx.origin;
      const resolvedDest = initialDest || ctx.dest;
      void selectAircraft(icao24, {
        _generation: capturedGen,
        isMilitary: layerId === 'military',
        label: detail.label || ctx.callsign || '',
        origin: resolvedOrigin,
        dest: resolvedDest,
        livePoint,
      });
      // One lightweight re-check after async adsbdb route enrichment settles
      if (!resolvedOrigin) {
        const setT =
          typeof targetWindow.setTimeout === 'function'
            ? targetWindow.setTimeout.bind(targetWindow)
            : setTimeout;
        routeRecheckTimer = setT(() => {
          routeRecheckTimer = null;
          if (
            isStaleGeneration('aircraft', capturedGen, icao24) ||
            activeAircraftId !== icao24
          ) {
            return;
          }
          const lateCtx = readFlightContextRoute(targetWindow, icao24);
          if (lateCtx.origin) {
            void selectAircraft(icao24, {
              isMilitary: layerId === 'military',
              label: detail.label || lateCtx.callsign || '',
              origin: lateCtx.origin,
              dest: lateCtx.dest,
              livePoint,
            });
          }
        }, 1600);
      }
    });
  };

  const onAwarenessCleared = (ev) => {
    const layerId = String(ev?.detail?.layerId || '').toLowerCase();
    if (!layerId || layerId === 'flights' || layerId === 'military') {
      clear('aircraft');
    }
  };

  const onEntitySelected = (ev) => {
    const detail = ev?.detail;
    if (!detail) return;
    const layerId = String(detail.layerId || '').toLowerCase();
    if (layerId === 'ais-live-vessels' || layerId === 'vessels') {
      const mmsi = extractMmsi(detail);
      if (!mmsi) return;
      const speedKt = finiteNum(
        detail.speedKt ??
          detail.properties?.speedKt ??
          detail.properties?.speed ??
          detail.properties?.sog,
      );
      void selectVessel(mmsi, {
        label: detail.name || detail.properties?.name || '',
        type: detail.type || detail.properties?.type || '',
        shipType: detail.shipType || detail.properties?.shipType || '',
        destination:
          detail.destination ||
          detail.properties?.destination ||
          detail.properties?.dest ||
          '',
        navStatus:
          detail.navStatus ??
          detail.properties?.navStatus ??
          detail.properties?.nav_status ??
          null,
        aisMsgType:
          detail.aisMsgType ??
          detail.properties?.aisMsgType ??
          detail.properties?.msg_type ??
          null,
        posEpochSec:
          detail.posEpochSec ??
          detail.properties?.posEpochSec ??
          detail.properties?.timestamp ??
          null,
        virtual: Boolean(detail.virtual ?? detail.properties?.virtual),
        speedKt,
        livePoint:
          Number.isFinite(detail.latitude) && Number.isFinite(detail.longitude)
            ? {
                lat: detail.latitude,
                lon: detail.longitude,
                altMeters: 0,
                ...(speedKt !== null ? { speed: speedKt } : {}),
              }
            : null,
      });
    }
  };

  const onEntityCleared = (ev) => {
    const detail = ev?.detail || {};
    const layerId = String(detail.layerId || '').toLowerCase();
    if (!layerId || layerId === 'ais-live-vessels' || layerId === 'vessels') {
      clear('vessel');
    } else if (layerId === 'flights' || layerId === 'military') {
      clear('aircraft');
    }
  };

  targetWindow.addEventListener?.(
    'gev:awareness-subject-selected',
    onAwarenessSelected,
  );
  targetWindow.addEventListener?.(
    'gev:awareness-subject-cleared',
    onAwarenessCleared,
  );
  targetWindow.addEventListener?.('gev:entity-selected', onEntitySelected);
  targetWindow.addEventListener?.(
    'gev:entity-selection-cleared',
    onEntityCleared,
  );

  const controller = {
    selectAircraft,
    selectVessel,
    recordLivePoint,
    tapFlightSnapshot,
    tapVesselSnapshot,
    syncSelectedHeadFromSnapshot,
    getPassiveTapStats: () => passiveTap.getStats(),
    getPassivePoints: (kind, id) => passiveTap.getPoints(kind, id),
    getSelectionGeneration: () => ({ ...selectionGeneration }),
    isBrowserTraceCapable: () => browserGlobeAdsbLolTraceCapable,
    declutterStationaryVesselLabels,
    clear,
    getState: () => ({
      aircraft: state.aircraft ? { ...state.aircraft } : null,
      vessel: state.vessel ? { ...state.vessel } : null,
      fetchCount: state.fetchCount,
      selectionGeneration: { ...selectionGeneration },
      browserTraceCapable: browserGlobeAdsbLolTraceCapable,
      passiveTap: passiveTap.getStats(),
    }),
    disconnect() {
      if (disposed) return;
      disposed = true;
      clear();
      passiveTap.clear();
      targetWindow.removeEventListener?.(
        'gev:awareness-subject-selected',
        onAwarenessSelected,
      );
      targetWindow.removeEventListener?.(
        'gev:awareness-subject-cleared',
        onAwarenessCleared,
      );
      targetWindow.removeEventListener?.(
        'gev:entity-selected',
        onEntitySelected,
      );
      targetWindow.removeEventListener?.(
        'gev:entity-selection-cleared',
        onEntityCleared,
      );
      delete targetWindow.__OLIV_TAP_FLIGHT_SNAPSHOT__;
      delete targetWindow.__OLIV_TAP_VESSEL_SNAPSHOT__;
      delete targetWindow.__OLIV_BROWSER_TRACE_CAPABLE__;
      delete targetWindow.__OLIV_CRAFT_TRAILS_ACTIVE__;
      if (globalThis !== targetWindow) {
        delete globalThis.__OLIV_TAP_FLIGHT_SNAPSHOT__;
        delete globalThis.__OLIV_TAP_VESSEL_SNAPSHOT__;
        delete globalThis.__OLIV_CRAFT_TRAILS_ACTIVE__;
      }
      delete targetWindow[CONTROLLER_SYMBOL];
      if (targetWindow.olivCraftTrails === controller) {
        delete targetWindow.olivCraftTrails;
      }
    },
  };

  targetWindow.__OLIV_CRAFT_TRAILS_ACTIVE__ = true;
  if (globalThis !== targetWindow) {
    globalThis.__OLIV_CRAFT_TRAILS_ACTIVE__ = true;
  }
  targetWindow[CONTROLLER_SYMBOL] = controller;
  targetWindow.olivCraftTrails = controller;
  return controller;
}
