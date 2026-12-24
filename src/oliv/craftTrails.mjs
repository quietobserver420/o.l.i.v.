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
export const ORIGIN_ARC_ADVANCE_PROMOTE_M = 100;
export const LIVE_HEAD_SYNC_MIN_STEP_M = 50;
export const TURN_LOOP_MIN_POINTS = 3;

export const SPLINE_TURN_MIN_DEFLECTION_DEG = 3;
export const SPLINE_MIN_SUBVERTICES = 6;
export const SPLINE_MAX_SUBVERTICES = 12;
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
export const ANCHOR_VHOOK_MAX_ANGLE_DEG = 40;
export const WGS84_SEMI_MAJOR_M = 6_378_137.0;
export const WGS84_SEMI_MINOR_M = 6_356_752.314245179;

export const FIXED_WING_MIN_SPEED_KT = 110;
export const LIGHT_AIRCRAFT_MIN_SPACING_M = 120;
export const SPIKE_TIME_DEDUP_SEC = 1.5;
export const SPIKE_WINDOW_MAX_SEC = 25;
export const SPIKE_REVERSAL_DEG = 100;
export const SPIKE_CROSS_TRACK_M = 350;
export const WAKE_UTURN_MIN_DEG = 110;
export const WAKE_UTURN_MIN_SEGMENTS = 2;
export const WAKE_BOW_CLIP_AHEAD_M = -150;
export const WAKE_BOW_CLIP_XTRACK_M = 3_500;
export const WAKE_SHORT_HIDE_DOT_KM = 1.5;

export const TAKEOFF_GROUND_ALT_FEET = 1_500;
export const ORIGIN_ARC_MIN_DISTANCE_KM = 15;
export const ROTORCRAFT_LOW_SPEED_KT = 25;
export const ROTORCRAFT_HOVER_DEDUPE_M = 45;
export const ANCHOR_SPEED_THRESHOLD_KT = 0.5;
export const ANCHOR_SWELL_SPEED_KT = 1.8;
export const ANCHOR_ORDER_SPEED_KT = 2.2;
export const ANCHOR_LOW_SPEED_KT = 2.5;
export const ANCHOR_JITTER_RADIUS_M = 80;
export const ANCHOR_SWING_RADIUS_M = 2_000;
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

const METERS_PER_DEG_LAT = (EARTH_RADIUS_M * Math.PI) / 180;
const INV_WGS84_A = 1 / WGS84_SEMI_MAJOR_M;
const INV_WGS84_B = 1 / WGS84_SEMI_MINOR_M;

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

/**
 * Stage 3.0.7 — Smooth Sparse-Gap Climb Subdivision (`VOZ9393` Mid-Air Elbow Fix):
 * Whenever consecutive airborne fixes span a sparse climb/turn gap
 * (`dt > 180 s` and `dist > 18 km`), subdivide into `14` smooth 3D Hermite/PCHIP
 * intervals matching entry/exit track bearings so steep climb-outs have no
 * mid-air stick kink.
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
  cumDist[0] = 0;
  alts[0] = Math.max(0, finiteNum(valid[0].altMeters ?? valid[0].alt) ?? 0);
  for (let i = 1; i < valid.length; i += 1) {
    const d = haversineMeters(
      valid[i - 1].lat,
      valid[i - 1].lon,
      valid[i].lat,
      valid[i].lon,
    );
    cumDist[i] = cumDist[i - 1] + Math.max(1, d);
    alts[i] = Math.max(0, finiteNum(valid[i].altMeters ?? valid[i].alt) ?? 0);
  }
  const altSlopes = computePchipSlopes(cumDist, alts);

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
      if (
        i > 0 &&
        haversineMeters(valid[i - 1].lat, valid[i - 1].lon, a.lat, a.lon) >= 50
      ) {
        entryBearing = initialBearingDeg(valid[i - 1], a);
      } else if (finiteNum(a.heading) !== null) {
        entryBearing = ((finiteNum(a.heading) % 360) + 360) % 360;
      }

      let exitBearing = chordBearing;
      if (
        i + 2 < valid.length &&
        haversineMeters(b.lat, b.lon, valid[i + 2].lat, valid[i + 2].lon) >= 50
      ) {
        exitBearing = initialBearingDeg(b, valid[i + 2]);
      } else if (finiteNum(b.heading) !== null) {
        exitBearing = ((finiteNum(b.heading) % 360) + 360) % 360;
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
        out.push({
          t: Math.round(((a.t || 0) + dt * u) * 10) / 10,
          lat: Math.round(lat * 1e6) / 1e6,
          lon: Math.round(lon * 1e6) / 1e6,
          altMeters: Math.max(0, Math.round(altM * 10) / 10),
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
 * Stage 3.0.7 — Anti-Cusp 8-Vertex Hermite Live Tail (`P_anchor -> P_mesh`):
 * Computes an 8-vertex cubic Hermite curve in local East-North-Up meters with:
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
  const d1Deg = Math.max(
    -maxDeflectionDeg,
    Math.min(maxDeflectionDeg, signedAngleDeltaDeg(chordBearing, effLiveTrack)),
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

  const altA = Math.max(0, finiteNum(anchorPt.altMeters ?? anchorPt.alt) ?? 0);
  const altB = Math.max(0, finiteNum(meshPt.altMeters ?? meshPt.alt) ?? altA);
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
    const altM = altA + (altB - altA) * (3 * u2 - 2 * u3);
    out[k] = {
      t: Math.round((tA + (tB - tA) * u) * 10) / 10,
      lat: Math.round(lat * 1e6) / 1e6,
      lon: Math.round(lon * 1e6) / 1e6,
      altMeters: Math.max(0, Math.round(altM * 10) / 10),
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
 * Stage 3.0.7 — Antimeridian-Safe Local-Meter ENU Centripetal Catmull-Rom
 * (`alpha = 0.5`) + Monotone PCHIP Altitude + Sparse-Gap Climb Subdivision
 * + `>= 150 m` Anti-Loop Anchor Clearance (`QLK1950`, `MAS139`, `QFA94`, `UJI`,
 * `VOZ9393` fix). Runs strictly at poll/selection time (NEVER inside `preRender`).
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
      sparseClimbGapCount: 0,
      trimmedAnchorClearanceCount: 0,
      maxConsecutiveDeflectionDeg: 0,
    };
  }

  // Step 1: Smooth sparse climb/turn gaps (`dt > 180s` and `dist > 18 km`) into 14 Hermite/PCHIP intervals
  const gapRes = subdivideSparseGaps
    ? subdivideSparseClimbGaps(rawValid)
    : { points: rawValid, sparseGapCount: 0 };
  const basePts = gapRes.points;
  const n = basePts.length;

  // Step 2: Unwrap longitudes across ±180° and compute per-vertex PCHIP altitude slopes
  const uLons = unwrapLongitudes(basePts);
  const cumDist = new Array(n);
  const alts = new Array(n);
  cumDist[0] = 0;
  alts[0] = Math.max(0, finiteNum(basePts[0].altMeters ?? basePts[0].alt) ?? 0);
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
    alts[i] = Math.max(
      0,
      finiteNum(basePts[i].altMeters ?? basePts[i].alt) ?? 0,
    );
  }
  const altSlopes = computePchipSlopes(cumDist, alts);

  // Compute interior corner bearing deflections
  const cornerDefl = new Array(n).fill(0);
  for (let i = 1; i < n - 1; i += 1) {
    const bPrev = segBearings[i - 1];
    const bNext = segBearings[i];
    if (Number.isFinite(bPrev) && Number.isFinite(bNext)) {
      cornerDefl[i] = angleDiffDeg(bPrev, bNext);
    }
  }

  // Step 3: Local-meter ENU Centripetal Catmull-Rom (`alpha = 0.5`) on turning segments (`>= 3°`)
  const splined = [basePts[0]];
  let subdividedTurnCount = 0;

  for (let i = 0; i < n - 1; i += 1) {
    const p1 = basePts[i];
    const p2 = basePts[i + 1];
    const segTurnDeg = Math.max(
      i > 0 ? cornerDefl[i] : 0,
      i + 1 < n - 1 ? cornerDefl[i + 1] : 0,
    );
    const alreadySmoothGap =
      p1._fromSparseGap === true &&
      p2._fromSparseGap === true &&
      segTurnDeg < 6;

    if (
      segTurnDeg >= turnMinDeflectionDeg &&
      segDists[i] >= 5 &&
      !alreadySmoothGap
    ) {
      subdividedTurnCount += 1;
      const baseSubCount = Math.max(
        minSubvertices,
        Math.min(maxSubvertices, Math.ceil(segTurnDeg / 4)),
      );
      // Tight banking orbits (> 48 deg corner) can peak ~1.5x average curvature near
      // knots under centripetal parameterization; allow extra refinement up to 18
      // sub-vertices on sharp corners so consecutive sub-segments stay <= 8 deg.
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

      // Phantom reflection at track endpoints; when meshPoint is provided and
      // >= 150 m ahead of the final static point, use it as the P3 lookahead
      // so the static spline banks tangentially into the Hermite live tail.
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
        splined.push({
          t: Math.round((t1 + (t2 - t1) * u) * 10) / 10,
          lat: Math.round(lat * 1e6) / 1e6,
          lon: Math.round(lon * 1e6) / 1e6,
          altMeters: Math.max(0, Math.round(altM * 10) / 10),
          ...(p1.altDatum === 'ellipsoidal' && p2.altDatum === 'ellipsoidal'
            ? { altDatum: 'ellipsoidal' }
            : {}),
          source: 'aerodynamic_spline',
        });
      }
    }
    splined.push(p2);
  }

  // Strip internal `_fromSparseGap` markers cleanly
  const cleanSplined = splined.map((pt) => {
    if (!pt._fromSparseGap) return pt;
    const copy = { ...pt };
    delete copy._fromSparseGap;
    return copy;
  });

  // Step 4: Enforce >= 150 m anti-loop anchor clearance between final static
  // spline vertex P_anchor and live rendered 3D mesh P_mesh
  const effMesh =
    meshPoint &&
    Number.isFinite(meshPoint.lat) &&
    Number.isFinite(meshPoint.lon)
      ? meshPoint
      : cleanSplined[cleanSplined.length - 1];

  const effTrack = finiteNum(liveTrackDeg ?? effMesh?.heading);
  const cosMesh = Math.cos((effMesh.lat * Math.PI) / 180);
  const mPerDegLonMesh = METERS_PER_DEG_LAT * Math.max(1e-4, cosMesh);
  const hasHdg = effTrack !== null;
  const hdgRad = hasHdg ? (effTrack * Math.PI) / 180 : 0;
  const uEast = hasHdg ? Math.sin(hdgRad) : 0;
  const uNorth = hasHdg ? Math.cos(hdgRad) : 0;

  let staticEnd = cleanSplined.length;
  let trimmedAnchorClearanceCount = 0;
  while (staticEnd > 1) {
    const cand = cleanSplined[staticEnd - 1];
    const distM = haversineMeters(cand.lat, cand.lon, effMesh.lat, effMesh.lon);
    const eastM = shortestDeltaLon(effMesh.lon, cand.lon) * mPerDegLonMesh;
    const northM = (cand.lat - effMesh.lat) * METERS_PER_DEG_LAT;
    const aheadOfNose =
      hasHdg &&
      distM <= NOSE_PLANE_CLIP_RADIUS_M &&
      eastM * uEast + northM * uNorth > 0;
    if (distM < anchorClearanceM || aheadOfNose) {
      staticEnd -= 1;
      trimmedAnchorClearanceCount += 1;
    } else {
      break;
    }
  }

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
      finiteNum(anchorPoint?.heading) ??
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
 * Stage 3.0.7 — Exact Altitude-Threshold Plane Splitting (`500m` / `1,500m` / `3,000m`)
 * for 3D Color Ramps (`VOZ9393` & `MAS139` fix):
 *  - Scans every consecutive vertex pair `(V_a, V_b)` and linearly inserts exact
 *    boundary vertices wherever `altMeters` crosses `500 m`, `1,500 m`, or `3,000 m`,
 *    sorted in traversal order (`t = (thresholdM - altA) / (altB - altA)`).
 *  - Antimeridian-safe longitude interpolation across `±180°`.
 *  - Classifies each contiguous sub-polyline strictly by its midpoint altitude
 *    so shared boundary vertices guarantee zero color bleed or band misses.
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
    const rawAlt = Math.max(0, finiteNum(p.altMeters ?? p.alt) ?? 0);
    const alreadyEllipsoidal =
      p.altDatum === 'ellipsoidal' ||
      p.source === 'rendered_icon_lock' ||
      p.source === 'live_hermite_tail';
    const scaledAlt =
      p.onGround === true || alreadyEllipsoidal
        ? rawAlt
        : Math.max(0, rawAlt * scale + offset);
    pts.push({
      t: finiteNum(p.t) ?? 0,
      lat: p.lat,
      lon: wrapLongitude180(p.lon),
      altMeters: scaledAlt,
      alt: scaledAlt,
      rawAlt,
    });
  }
  if (pts.length < 2) {
    return { points: pts, bands: [], insertedBoundaryCount: 0 };
  }

  // Insert exact boundary vertices at every strictly crossed threshold in traversal order
  const splitPts = [pts[0]];
  let insertedBoundaryCount = 0;
  for (let i = 1; i < pts.length; i += 1) {
    const a = pts[i - 1];
    const b = pts[i];
    const altA = a.altMeters;
    const altB = b.altMeters;
    const dAlt = altB - altA;
    if (Math.abs(dAlt) > 1e-6) {
      const crossed = [];
      if (dAlt > 0) {
        for (let k = 0; k < thresholds.length; k += 1) {
          const th = thresholds[k];
          if (altA < th && th < altB) crossed.push(th);
        }
      } else {
        for (let k = thresholds.length - 1; k >= 0; k -= 1) {
          const th = thresholds[k];
          if (altB < th && th < altA) crossed.push(th);
        }
      }
      const dLon = shortestDeltaLon(a.lon, b.lon);
      for (let c = 0; c < crossed.length; c += 1) {
        const th = crossed[c];
        const frac = Math.max(0, Math.min(1, (th - altA) / dAlt));
        const bnd = {
          t: Math.round((a.t + (b.t - a.t) * frac) * 10) / 10,
          lat: a.lat + (b.lat - a.lat) * frac,
          lon: wrapLongitude180(a.lon + dLon * frac),
          altMeters: th,
          alt: th,
          rawAlt: th,
          isBandBoundary: true,
        };
        splitPts.push(bnd);
        insertedBoundaryCount += 1;
      }
    }
    splitPts.push(b);
  }

  // Group sub-segments by midpoint altitude band, sharing exact boundary vertices
  const bands = [];
  let curBand = -1;
  let curPts = [];
  for (let i = 1; i < splitPts.length; i += 1) {
    const prev = splitPts[i - 1];
    const next = splitPts[i];
    const midAlt = (prev.altMeters + next.altMeters) * 0.5;
    const segBand = altitudeBandIndexForMeters(midAlt);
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
 * Stage 3.0.7 — Zero-Allocation Analytical WGS84 Ellipsoid Horizon Occlusion Gate:
 * Maps camera ECEF `cameraEcef` and surface airport ECEF `targetEcef` into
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
 * Expand Australian regional airline callsign aliases (`QLKxxxx -> QFAxxxx`,
 * `NWKxxxx -> QFAxxxx`) for route lookup fallback (strictly gated through the
 * 3-invariant kinematic corridor validator).
 */
export function expandClientCallsignAliases(rawCallsign) {
  const clean = String(rawCallsign || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (!clean) return [];
  const aliases = [];
  const qLinkMatch = clean.match(/^(?:QLK|NWK)(\d{1,4}[A-Z]?)$/);
  if (qLinkMatch) {
    aliases.push(`QFA${qLinkMatch[1]}`);
  }
  return aliases;
}

/**
 * Local flat-ENU perpendicular distance (meters) from point `cur` to segment `prev -> next`.
 */
function pointToSegmentCrossTrackMeters(prev, cur, next) {
  const cosLat = Math.cos(((prev.lat + next.lat) * 0.5 * Math.PI) / 180);
  const degToRad = Math.PI / 180;
  const ax = 0;
  const ay = 0;
  const bx = (next.lon - prev.lon) * degToRad * EARTH_RADIUS_M * cosLat;
  const by = (next.lat - prev.lat) * degToRad * EARTH_RADIUS_M;
  const px = (cur.lon - prev.lon) * degToRad * EARTH_RADIUS_M * cosLat;
  const py = (cur.lat - prev.lat) * degToRad * EARTH_RADIUS_M;
  const lenSq = bx * bx + by * by;
  if (lenSq < 1) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, (px * bx + py * by) / lenSq));
  const projX = t * bx;
  const projY = t * by;
  return Math.hypot(px - projX, py - projY);
}

/**
 * Stage 3.0.6 — Transponder-Time Deduplication & 1-Pass Kinematic Spike Filter:
 *  - Sorts monotonically by transponder fix time and deduplicates within `<= 1.5s`.
 *  - Fixed-wing (`>= 110 kts`, e.g., `FIN146`): drops single-point lateral /
 *    backtrack spikes within `25s` that reverse `> 100°` or jump `> 350 m`
 *    cross-track from the local `prev -> next` segment.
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
    reversalDeg = SPIKE_REVERSAL_DEG,
    crossTrackM = SPIKE_CROSS_TRACK_M,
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
    const cleaned = [deduped[0]];
    for (let i = 1; i < deduped.length; i += 1) {
      const cur = deduped[i];
      if (i === deduped.length - 1) {
        cleaned.push(cur);
        continue;
      }
      const prev = cleaned[cleaned.length - 1];
      const next = deduped[i + 1];
      const dtSpan = (next.t || 0) - (prev.t || 0);
      if (dtSpan > 0 && dtSpan <= spikeWindowSec) {
        const dPrevCur = haversineMeters(prev.lat, prev.lon, cur.lat, cur.lon);
        const dCurNext = haversineMeters(cur.lat, cur.lon, next.lat, next.lon);
        const dPrevNext = haversineMeters(
          prev.lat,
          prev.lon,
          next.lat,
          next.lon,
        );
        let isSpike = false;
        if (dPrevCur >= 20 && dCurNext >= 20) {
          const b1 = initialBearingDeg(prev, cur);
          const b2 = initialBearingDeg(cur, next);
          if (angleDiffDeg(b1, b2) > reversalDeg) {
            isSpike = true;
          }
        }
        if (!isSpike) {
          const xTrackM = pointToSegmentCrossTrackMeters(prev, cur, next);
          if (
            Number.isFinite(xTrackM) &&
            xTrackM > crossTrackM &&
            dPrevCur + dCurNext > dPrevNext + crossTrackM * 0.5
          ) {
            isSpike = true;
          }
        }
        if (isSpike && i + 2 < deduped.length) {
          const nextNext = deduped[i + 2];
          const dtLook = (nextNext.t || 0) - (prev.t || 0);
          if (dtLook > 0 && dtLook <= spikeWindowSec * 2) {
            const dCurNN = haversineMeters(
              cur.lat,
              cur.lon,
              nextNext.lat,
              nextNext.lon,
            );
            const xTrackNN = pointToSegmentCrossTrackMeters(
              prev,
              cur,
              nextNext,
            );
            const bCurNN =
              dCurNN >= 20 ? initialBearingDeg(cur, nextNext) : null;
            const bPrevCur =
              dPrevCur >= 20 ? initialBearingDeg(prev, cur) : null;
            if (
              bPrevCur !== null &&
              bCurNN !== null &&
              angleDiffDeg(bPrevCur, bCurNN) <= 45 &&
              Number.isFinite(xTrackNN) &&
              xTrackNN <= crossTrackM
            ) {
              // `cur` lies smoothly on `prev -> cur -> nextNext`; `next` is the actual spike.
              isSpike = false;
            }
          }
        }
        if (isSpike) {
          removedSpikeCount += 1;
          continue;
        }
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
 * Stage 3.0.6 — Maritime Racetrack U-Turn Bow Trim (`W TRADER` Newcastle fix)
 * & Short-Wake Start-Dot Suppression (`YANGZE 51` `< 1.5 km` fix):
 *  - Scans wake history backward from the hull for any major course reversal
 *    (`turn angle > 110°` sustained across `>= 2` segments).
 *  - Renders ONLY the active post-reversal leg in bright cyan (`OBSERVED`, alpha `1.0`).
 *  - Clips/suppresses older pre-reversal vertices lying in the forward bow
 *    half-plane corridor (`dot(P_i - P_hull, u_heading) > -150 m` within
 *    `3.5 km` cross-track of the forward bow ray).
 *  - Emits any remaining non-overlapping pre-reversal tail as `PRE_REVERSAL_DIM`
 *    (dim slate `alpha 0.22`) so bright cyan wakes NEVER project ahead of a ship's bow.
 *  - Sets `hideStartDot: true` whenever rendered wake length `< 1.5 km`.
 */
export function trimMaritimeRacetrackWake(
  points = [],
  {
    headingDeg = null,
    uturnDeg = WAKE_UTURN_MIN_DEG,
    minReversalSegments = WAKE_UTURN_MIN_SEGMENTS,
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

  // Scan backward from hull to locate sustained (> 110 deg across >= 2 segments) reversal
  let reversalIndex = -1;
  if (effHeading !== null && segList.length >= minReversalSegments + 1) {
    let reversedRun = 0;
    let firstReversedSegPos = -1;
    for (let s = segList.length - 1; s >= 0; s -= 1) {
      const diff = angleDiffDeg(segList[s].bearing, effHeading);
      if (diff > uturnDeg) {
        if (reversedRun === 0) firstReversedSegPos = s;
        reversedRun += 1;
        if (reversedRun >= minReversalSegments) {
          // Apex where post-reversal active leg begins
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
      finiteNum(effP0.altFt) ??
      (finiteNum(effP0.altMeters) !== null
        ? finiteNum(effP0.altMeters) * FEET_PER_METER
        : null);
    // Stage 3.0.6: Relax Invariant C to reject only impossible > 1,000 ft/km climb gradients
    // (`> 31,000 ft` within `< 32 km`), restoring `ADL DEP` on fast domestic climb-outs like `JST775`.
    if (p0AltFt !== null && p0AltFt > 31_000 && dOP0 < 32) {
      return checkInbound('invariant_c_high_cruise_overflight');
    }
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
      const dOD = haversineKm(origin, dest);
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
    reason: 'kinematic_corridor_ok',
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
 * Pure browser AMSA-style ATON classification helper.
 */
export function classifyClientVesselAton({
  mmsi = '',
  name = '',
  shipType = '',
  aisMsgType = null,
  speedKt = null,
  isVirtual = false,
} = {}) {
  const isAton = isAmsaAtonContact(
    name,
    shipType,
    isVirtual,
    mmsi,
    speedKt !== null && speedKt !== undefined ? Number(speedKt) : NaN,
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
  const speed = finiteNum(pt.speed ?? pt.sog ?? pt.gs);
  const heading = finiteNum(pt.heading ?? pt.track ?? pt.cog);
  const onGround = Boolean(pt.onGround ?? pt.on_ground ?? false);
  const altDatum = pt.altDatum === 'ellipsoidal' ? 'ellipsoidal' : null;
  return {
    t,
    lat: Math.round(lat * 1e5) / 1e5,
    lon: Math.round(lon * 1e5) / 1e5,
    ...(altMeters !== null
      ? { altMeters: Math.max(0, Math.round(altMeters)) }
      : {}),
    ...(altDatum ? { altDatum } : {}),
    ...(heading !== null ? { heading: Math.round(heading * 10) / 10 } : {}),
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

    // Monotonic transponder fix-time gate + <= 1.5s dedup
    if (last && tsSec - last[0] <= SPIKE_TIME_DEDUP_SEC) {
      contacts.set(key, entry);
      return false;
    }

    // Low-speed light aircraft / helicopter (< 110 kts, e.g., 8TO): require >= 120 m spacing
    if (
      last &&
      kind === 'aircraft' &&
      qSpd !== null &&
      qSpd < FIXED_WING_MIN_SPEED_KT &&
      haversineMeters(last[2], last[1], qLat, qLon) <
        LIGHT_AIRCRAFT_MIN_SPACING_M
    ) {
      entry.updatedAt = tsMs;
      contacts.set(key, entry);
      return false;
    }

    const moved =
      !last ||
      Math.abs(last[1] - qLon) >= 0.00025 ||
      Math.abs(last[2] - qLat) >= 0.00025 ||
      Math.abs((last[3] || 0) - qAlt) >= 35;
    const dt = last ? tsSec - last[0] : Infinity;
    if (!last || (dt >= 3 && (moved || dt >= 30))) {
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
      out.push({
        t: tup[0],
        lon: tup[1],
        lat: tup[2],
        altMeters: tup[3] ?? 0,
        ...(tup[6] === 'ellipsoidal' ? { altDatum: 'ellipsoidal' } : {}),
        ...(tup[4] !== null && tup[4] !== undefined ? { speed: tup[4] } : {}),
        ...(tup[5] !== null && tup[5] !== undefined ? { heading: tup[5] } : {}),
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
 * Determine if a contiguous slice of `>= 3` points ahead of the nose forms a
 * genuine verified curved turn loop (`>= 90°` cumulative bearing turn AND
 * heading divergence from `headingDeg`), rather than straight-line server
 * nose-overshoot along `u_heading`.
 */
function isVerifiedTurnLoopSlice(slice, headingDeg) {
  if (!Array.isArray(slice) || slice.length < TURN_LOOP_MIN_POINTS) {
    return false;
  }
  const bearings = [];
  for (let i = 1; i < slice.length; i += 1) {
    if (
      haversineMeters(
        slice[i - 1].lat,
        slice[i - 1].lon,
        slice[i].lat,
        slice[i].lon,
      ) < 50
    ) {
      continue;
    }
    const b = initialBearingDeg(slice[i - 1], slice[i]);
    if (Number.isFinite(b)) bearings.push(b);
  }
  if (bearings.length < 2) return false;
  let cumulativeTurn = 0;
  let maxDivergence = 0;
  for (let i = 0; i < bearings.length; i += 1) {
    if (Number.isFinite(headingDeg)) {
      const div = angleDiffDeg(bearings[i], headingDeg);
      if (Number.isFinite(div) && div > maxDivergence) maxDivergence = div;
    }
    if (i > 0) {
      const stepTurn = angleDiffDeg(bearings[i - 1], bearings[i]);
      if (Number.isFinite(stepTurn)) cumulativeTurn += stepTurn;
    }
  }
  return cumulativeTurn >= 90 && maxDivergence >= 75;
}

/**
 * Stage 3.0.5 — Hard-Lock Trail Geometry to Rendered Craft Icon (`P_icon`):
 *  1. Timestamp clip: discard any breadcrumb with `t_i > t_icon` (when `t_icon > 0`).
 *  2. Forward nose-plane clip: clip trailing breadcrumbs within `120 km` of `P_icon`
 *     whose local East-North vector from `P_icon` projects ahead of the craft's nose
 *     (`dot(P_i - P_icon, u_heading) > 0` without a verified `>= 3`-point turn loop)
 *     OR lies within `< 60 m` of `P_icon`.
 *  3. Exact tail termination (zero gap): whenever `>= 1` valid prior breadcrumb
 *     (`>= 60 m` from `P_icon`) remains, append `P_icon` as the exact final vertex
 *     so the polyline meets the rendered 3D icon flush (`0.0 m` gap).
 *  4. 1-Point Direct Origin-Arc Continuity (`CES740` fix): when `0` distinct prior
 *     breadcrumbs (`>= 60 m` from `P_icon`) exist, set `directOriginArcToIcon: true`
 *     so the dashed `ORIGIN DEP` geodesic arc connects directly from `ORIGIN` to
 *     `P_icon` with zero floating pickup dot or turnaround hook under the craft.
 */
export function lockTrailToRenderedIcon(
  points = [],
  iconState = null,
  {
    noseClipRadiusM = NOSE_PLANE_CLIP_RADIUS_M,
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
    ...(headingDeg !== null
      ? { heading: Math.round(headingDeg * 10) / 10 }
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

  // 2. Forward nose-plane clip & `< 60 m` near-icon clip from trailing end
  const cosLat = Math.cos((iconLat * Math.PI) / 180);
  const degToRad = Math.PI / 180;
  const hasHeading = headingDeg !== null;
  const hdgRad = hasHeading ? headingDeg * degToRad : 0;
  const uEast = hasHeading ? Math.sin(hdgRad) : 0;
  const uNorth = hasHeading ? Math.cos(hdgRad) : 0;

  const dotAheadOfIcon = (pt) => {
    const eastM = (pt.lon - iconLon) * degToRad * EARTH_RADIUS_M * cosLat;
    const northM = (pt.lat - iconLat) * degToRad * EARTH_RADIUS_M;
    return eastM * uEast + northM * uNorth;
  };

  let endIdx = timeValid.length;
  let strippedNearIconCount = 0;
  let strippedNoseOvershootCount = 0;

  // First trim any trailing points within `< 60 m` of `P_icon`
  while (endIdx > 0) {
    const pt = timeValid[endIdx - 1];
    const distM = haversineMeters(pt.lat, pt.lon, iconLat, iconLon);
    if (distM < minSepM) {
      endIdx -= 1;
      strippedNearIconCount += 1;
    } else {
      break;
    }
  }

  // Next identify trailing contiguous run within `<= 120 km` projecting ahead
  // of `P_icon`'s nose (`dot(P_i - P_icon, u_heading) > 0`).
  if (hasHeading && endIdx > 0) {
    let aheadStart = endIdx;
    while (aheadStart > 0) {
      const pt = timeValid[aheadStart - 1];
      const distM = haversineMeters(pt.lat, pt.lon, iconLat, iconLon);
      if (distM < minSepM) {
        aheadStart -= 1;
        continue;
      }
      if (distM <= noseClipRadiusM && dotAheadOfIcon(pt) > 0) {
        aheadStart -= 1;
      } else {
        break;
      }
    }
    if (aheadStart < endIdx) {
      const trailingAheadSlice = timeValid.slice(aheadStart, endIdx);
      if (!isVerifiedTurnLoopSlice(trailingAheadSlice, headingDeg)) {
        for (let i = aheadStart; i < endIdx; i += 1) {
          const distM = haversineMeters(
            timeValid[i].lat,
            timeValid[i].lon,
            iconLat,
            iconLon,
          );
          if (distM < minSepM) strippedNearIconCount += 1;
          else strippedNoseOvershootCount += 1;
        }
        endIdx = aheadStart;
      }
    }
    // Re-strip any newly exposed trailing `< 60 m` points
    while (endIdx > 0) {
      const pt = timeValid[endIdx - 1];
      if (haversineMeters(pt.lat, pt.lon, iconLat, iconLon) < minSepM) {
        endIdx -= 1;
        strippedNearIconCount += 1;
      } else {
        break;
      }
    }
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
 * Honest `TAKEOFF` vs `TRACK START · FLxxx / xxxx ft` label classification and
 * departure-airport dashed geodesic origin arc builder (including Stage 3.0.5
 * 1-point direct `ORIGIN DEP -> P_icon` continuity).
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
  } = {},
) {
  const first =
    directOriginArcToIcon &&
    iconPoint &&
    Number.isFinite(iconPoint.lat) &&
    Number.isFinite(iconPoint.lon)
      ? iconPoint
      : Array.isArray(points) && points.length > 0
        ? points[0]
        : iconPoint &&
            Number.isFinite(iconPoint.lat) &&
            Number.isFinite(iconPoint.lon)
          ? iconPoint
          : null;
  const cleanCall = String(callsign || '').trim();
  const prefix = cleanCall ? `${cleanCall} ` : '';
  if (!first) {
    return {
      startsOnGround: false,
      firstAltFeet: null,
      labelKind: 'TRACK_START',
      originLabel: `${prefix}TRACK START`,
      originArc: null,
    };
  }
  const firstAltFeet =
    first.altMeters !== undefined && first.altMeters !== null
      ? Math.round(first.altMeters * FEET_PER_METER)
      : null;
  const startsOnGround = Boolean(
    !directOriginArcToIcon &&
    (first.onGround === true ||
      (firstAltFeet !== null && firstAltFeet <= TAKEOFF_GROUND_ALT_FEET)),
  );

  let originLabel = `${prefix}TAKEOFF`;
  if (!startsOnGround) {
    if (firstAltFeet !== null && firstAltFeet >= 10_000) {
      const fl = String(Math.round(firstAltFeet / 100)).padStart(3, '0');
      originLabel = `${prefix}TRACK START · FL${fl}`;
    } else if (firstAltFeet !== null && firstAltFeet > 0) {
      originLabel = `${prefix}TRACK START · ${firstAltFeet} ft`;
    } else {
      originLabel = `${prefix}TRACK START`;
    }
  }

  let originArc = null;
  if (!startsOnGround) {
    if (
      originAirport &&
      Number.isFinite(originAirport.lat) &&
      Number.isFinite(originAirport.lon)
    ) {
      const distKm =
        haversineMeters(
          originAirport.lat,
          originAirport.lon,
          first.lat,
          first.lon,
        ) / 1000;
      if (distKm > ORIGIN_ARC_MIN_DISTANCE_KM) {
        const depCode =
          originAirport.iata ||
          originAirport.icao ||
          originAirport.code ||
          'DEP';
        originArc = {
          fromCode: depCode,
          fromName: originAirport.name || depCode,
          fromLat: originAirport.lat,
          fromLon: originAirport.lon,
          toLat: first.lat,
          toLon: first.lon,
          toAltMeters: first.altMeters ?? 0,
          distanceKm: Math.round(distKm * 10) / 10,
          label: `${depCode} DEP`, // i18n-ignore: aviation departure code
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
          toAltMeters: first.altMeters ?? 0,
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
    firstAltFeet,
    labelKind: startsOnGround ? 'TAKEOFF' : 'TRACK_START',
    originLabel,
    originArc,
  };
}

/**
 * Stage 3.0.5 — Strict `>= 5.0 km / >= 4.0 kt` Transit Gate on `ANCHORED`
 * Vessels & AMSA ATON Beacons (`CLEAROCEAN MARAUDER` fix):
 *  - Detects AMSA ATON contacts -> `NAVIGATION AID (ATON)` card badge, `points: []`,
 *    `hideStartDot: true`.
 *  - Classifies `ANCHORED` when `speed <= 1.8 kt`, `navStatus in [1, 5]`, or
 *    `FOR ORDER`/`ORDERS`/`ANCHOR` destination with `speed <= 2.2 kt`.
 *  - Requires `>= 4` consecutive fixes with `speed >= 4.0 kt` covering `>= 5.0 km`
 *    net displacement away from the current hull within the past `6 hours`.
 *  - Without a verified recent transit, clears wake polyline to `[]` and hides
 *    the start dot completely (`hideStartDot: true`).
 *  - When a genuine recent transit exists, truncates cleanly where speed dropped
 *    `< 3.0 kt` entering the `2,000 m` anchorage zone and connects one straight
 *    segment directly to the hull (zero post-arrival chain squiggles).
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
    speedKt !== null && Number.isFinite(Number(speedKt))
      ? Number(speedKt)
      : sorted.length > 0 && Number.isFinite(sorted[sorted.length - 1].speed)
        ? sorted[sorted.length - 1].speed
        : null;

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

  const navStatusNum = finiteNum(navStatus);
  const isNavAnchored = navStatusNum === 1 || navStatusNum === 5;
  const isOrderDest = ANCHOR_DEST_RE.test(String(destination || ''));

  const isAnchored =
    Boolean(isStationaryBeacon) ||
    isNavAnchored ||
    (latestSpeed !== null && latestSpeed <= swellSpeedKt) ||
    (isOrderDest && (latestSpeed === null || latestSpeed <= orderSpeedKt));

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
  const anchorRef = sorted[sorted.length - 1];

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

  const fetchClientCallsignRoute = async (rawCallsign, signal) => {
    const clean = String(rawCallsign || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    if (!clean || clean.length < 3 || clean.length > 10) return null;
    const cached = clientRouteCache.get(clean);
    if (cached && Date.now() - cached.at < CLIENT_ROUTE_CACHE_TTL_MS) {
      return cached.value;
    }
    const candidates = [clean, ...expandClientCallsignAliases(clean)];
    const mapAp = (ap) => {
      if (!ap || typeof ap !== 'object') return null;
      const iata = String(ap.iata_code || ap.iata || '')
        .trim()
        .toUpperCase();
      const icao = String(ap.icao_code || ap.icao || '')
        .trim()
        .toUpperCase();
      const code = iata || icao;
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
        const resp = await doFetch(
          `https://api.adsbdb.com/v0/callsign/${encodeURIComponent(candidate)}`,
          {
            headers: { Accept: 'application/json' },
            ...(combinedSignal ? { signal: combinedSignal } : {}),
          },
        );
        if (!resp || !resp.ok) continue;
        const data = await resp.json().catch(() => null);
        const fr = data?.response?.flightroute || data?.flightroute || null;
        if (!fr || typeof fr !== 'object') continue;
        const originAirport = mapAp(fr.origin);
        const destinationAirport = mapAp(fr.destination);
        if (!originAirport && !destinationAirport) continue;
        const value = {
          originAirport,
          destinationAirport,
          source:
            candidate !== clean
              ? 'browser_adsbdb_cors_alias'
              : 'browser_adsbdb_cors',
          ...(candidate !== clean ? { resolvedAlias: candidate } : {}),
        };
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
    directOriginArcToIcon = false,
    originPixelOffset = null,
    anchoredOnly = false,
    hideStartDot = false,
    isAton = false,
    statusBadge = '',
    cardStatusBadge = '',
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
    finalPosition = null,
    finalCartesian = null,
    totalWakeLengthKm = null,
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
        finalPosition,
        finalCartesian,
        totalWakeLengthKm,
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
            directOriginArcToIcon: Boolean(directOriginArcToIcon),
            originPromoteAnchor: directOriginArcToIcon ? { ...headPos } : null,
            lastSyncedHead: { ...headPos },
            routeLabel,
            inboundOnly: Boolean(inboundOnly),
            rejectedAll: Boolean(rejectedAll),
            altitudeOffsetM,
            altitudeScale,
            meshAltitudeM,
            omitTrackStartBanner: Boolean(omitTrackStartBanner),
          }
        : null;
    } else if (kind === 'vessel') {
      if (cardStatusBadge || stalePill || isAton) {
        targetWindow.__OLIV_SELECTED_VESSEL_STATUS__ = {
          mmsi: id,
          badge: cardStatusBadge || '',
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
        const promotedArc = sync.originArc
          ? {
              ...sync.originArc,
              toLat: anchorPt.lat,
              toLon: anchorPt.lon,
              toAltMeters: anchorPt.altMeters ?? 0,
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
          altitudeOffsetM: 0,
          altitudeScale: 1,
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
      let resolvedCallsign = String(callsign || '').trim();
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
              if (data.callsign)
                resolvedCallsign = String(data.callsign).trim();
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
      const mergedRaw = mergeClientAndServerTrackPoints(
        browserTracePoints.length > 0
          ? [...serverPoints, ...browserTracePoints]
          : serverPoints,
        passiveAndLive,
      );

      if (kind === 'aircraft') {
        const effSpeedKt = finiteNum(speedKt ?? meshState?.speedKt);
        // Stage 3.0.6: Transponder-time dedup (<= 1.5s) + 1-pass kinematic spike filter
        // (drops fixed-wing >100° reversals / >350m cross-track spikes; enforces >=120m spacing <110kt)
        const spikeCleaned = filterAircraftKinematicSpikes(mergedRaw, {
          speedKt: effSpeedKt,
        });
        const smoothed = smoothLowSpeedClientAircraftTrack(
          spikeCleaned.points,
          {
            speedKt: effSpeedKt,
          },
        );

        // Stage 3.0.5 / 3.0.6: Lock deterministically to live rendered 3D mesh P_mesh
        // with exact 1:1 altitude-scale parity (no vertical float on low-alt light craft like 8TO).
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
                  renderAltitudeM: finiteNum(livePoint.altMeters) ?? 0,
                  tIconSec: finiteNum(livePoint.t) ?? 0,
                  headingDeg: effHeading,
                  onGround: livePoint.onGround === true,
                }
              : null;

        // Apply Timestamp + Forward Nose-Plane Clip + Exact Tail Termination + 1-Point Direct Origin-Arc Continuity
        const locked = lockTrailToRenderedIcon(smoothed.points, iconState);
        const merged = locked.points;
        const finalPosition = locked.iconPoint
          ? {
              lat: locked.iconPoint.lat,
              lon: locked.iconPoint.lon,
              altMeters: locked.iconPoint.altMeters,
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

        // Browser-side CORS route fallback — strictly gated through the 3-Invariant Kinematic Gate!
        if (!serverOriginAirport && !serverInboundOnly && resolvedCallsign) {
          const clientRoute = await fetchClientCallsignRoute(
            resolvedCallsign,
            ac?.signal,
          );
          if (isStaleGeneration(kind, gen, id) || ac?.signal?.aborted) {
            return null;
          }
          if (clientRoute) {
            const verdict = validateClientRouteKinematics(clientRoute, {
              p0: merged[0] || livePoint || null,
              pNow:
                finalPosition || merged[merged.length - 1] || livePoint || null,
              liveTrackDeg: effHeading,
              points: merged,
            });
            if (verdict.valid) {
              serverRouteRejected = false;
              if (clientRoute.originAirport) {
                serverOriginAirport = clientRoute.originAirport;
              }
              if (!serverDestAirport && clientRoute.destinationAirport) {
                serverDestAirport = clientRoute.destinationAirport;
              }
            } else if (verdict.inboundOnly && verdict.inboundAirport) {
              serverOriginAirport = null;
              serverDestAirport = verdict.inboundAirport;
              serverInboundOnly = true;
              serverRouteRejected = false;
              serverRouteLabel =
                verdict.routeLabel || `→ ${verdict.inboundAirport.code}`;
            } else {
              serverRouteRejected = true;
            }
          }
        }

        if (isStaleGeneration(kind, gen, id) || ac?.signal?.aborted) {
          return null;
        }

        const originMeta = classifyAircraftOrigin(merged, {
          callsign: resolvedCallsign,
          originAirport: serverInboundOnly ? null : serverOriginAirport,
          serverOriginStatus: serverInboundOnly ? null : serverOriginStatus,
          arcColor: '#F59E0B',
          directOriginArcToIcon: locked.directOriginArcToIcon,
          iconPoint: locked.iconPoint,
        });
        const directOriginArcActive = Boolean(
          locked.directOriginArcToIcon &&
          !serverInboundOnly &&
          originMeta.originArc,
        );
        const origCode = serverInboundOnly
          ? ''
          : serverOriginAirport?.code ||
            serverOriginAirport?.iata ||
            originMeta.originArc?.fromCode ||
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
        // Stage 3.0.7: Antimeridian-safe local-meter ENU Centripetal Catmull-Rom +
        // Monotone PCHIP altitude + Sparse-Gap Climb Subdivision + >= 150 m
        // anti-loop anchor clearance (poll/select time ONLY, never per-frame)
        const splineRes =
          !directOriginArcActive && merged.length >= 2
            ? buildAerodynamicAircraftSpline(merged, {
                meshPoint: finalPosition || merged[merged.length - 1],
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
          points: splineRes ? splineRes.points : merged,
          rawPointCount: merged.length,
          staticPoints: splineRes ? splineRes.staticPoints : null,
          anchorBearingDeg: splineRes ? splineRes.anchorBearingDeg : null,
          liveTrackDeg: effHeading,
          preSplined: Boolean(splineRes),
          splineMeta: splineRes
            ? {
                subdividedTurnCount: splineRes.subdividedTurnCount,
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
          originLabel: originMeta.originLabel,
          originArc: serverInboundOnly ? null : originMeta.originArc,
          directOriginArcToIcon: directOriginArcActive,
          originPixelOffset: { x: 22, y: -26 },
          originStatus: originMeta,
          routeLabel,
          inboundOnly: serverInboundOnly,
          rejectedAll: serverRouteRejected && !routeLabel,
          altitudeOffsetM,
          altitudeScale,
          meshAltitudeM: renderAltM,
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
          omitTrackStartBanner: !originMeta.startsOnGround,
        });
      }

      // Vessel AMSA ATON & strict Stage 3.0.5 >= 5.0 km / >= 4.0 kt / 4-fix 6h anchored gate
      const nowSec = Math.floor(Date.now() / 1000);
      const isBeacon = isStationaryBeaconText(
        resolvedVesselName,
        vesselType,
        isVirtual,
        id,
        speedKt,
      );
      const jitter = filterClientVesselAnchorJitter(mergedRaw, speedKt, {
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
      const isAton = Boolean(serverIsAton || jitter.isAton);
      const stalePill =
        serverStalePill ||
        formatClientStalePill(
          serverPosEpochSec ??
            (mergedRaw.length > 0 ? mergedRaw[mergedRaw.length - 1].t : null),
          nowSec,
        ) ||
        '';
      const cardBadge = isAton
        ? 'NAVIGATION AID (ATON)'
        : serverCardStatusBadge ||
          jitter.cardStatusBadge ||
          jitter.statusBadge ||
          (isBeacon ? 'STATIONARY' : '');

      const shouldSuppressSpike =
        isAton ||
        jitter.suppressWakeSpike ||
        (serverAnchoredSuppressed && !jitter.hasVerifiedRecentTransit);

      if (isStaleGeneration(kind, gen, id) || ac?.signal?.aborted) return null;

      if (shouldSuppressSpike) {
        const anchorPt =
          jitter.anchorPosition ||
          livePoint ||
          mergedRaw[mergedRaw.length - 1] ||
          null;
        const badgeWord = isAton
          ? 'NAVIGATION AID (ATON)'
          : cardBadge || (isBeacon ? 'STATIONARY' : 'ANCHORED');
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
          isAton,
          statusBadge: badge,
          cardStatusBadge: badgeWord,
          stalePill,
          posEpochSec: serverPosEpochSec,
          anchorPosition: anchorPt,
          originPixelOffset: { x: 28, y: -26 },
          lookbackHours: serverLookbackHours,
          omitDepBanner: true,
          suppressAnchoredBillboard: true,
        });
      }

      // Lock moving/verified-transit vessel wake flush to rendered hull P_icon
      const liveVesselState =
        targetWindow.__OLIV_GET_SELECTED_VESSEL_STATE__?.() || null;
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
            }
          : null;
      const vesselLocked = vesselIconState
        ? lockTrailToRenderedIcon(jitter.points, vesselIconState)
        : {
            points: jitter.points,
            priorCount: jitter.points.length,
            iconPoint: null,
          };
      const finalVesselPoints =
        vesselLocked.priorCount >= 1 ? vesselLocked.points : jitter.points;

      // Stage 3.0.6: Maritime Racetrack U-Turn Bow Trim (`W TRADER`) & Short-Wake
      // Start-Dot Suppression (`YANGZE 51` < 1.5 km)
      const racetrack = trimMaritimeRacetrackWake(finalVesselPoints, {
        headingDeg: vesselIconState?.headingDeg ?? null,
      });
      const resolvedVesselSegments = racetrack.hasReversal
        ? racetrack.segments
        : serverSegments && serverSegments.length > 0
          ? serverSegments
          : racetrack.segments;
      const totalWakeLengthKm = racetrack.totalWakeLengthKm;

      const depLabel = resolvedVesselName
        ? `${resolvedVesselName} DEP`
        : 'DEPARTURE';
      const omitDepBanner =
        serverOmitDepBanner !== null
          ? serverOmitDepBanner
          : jitter.isAnchored ||
            (finiteNum(speedKt) !== null && finiteNum(speedKt) <= 2.0);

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
        finalCartesian:
          vesselIconState && liveVesselState?.meshCartesian
            ? liveVesselState.meshCartesian
            : null,
        statusBadge: jitter.statusBadge || '',
        cardStatusBadge: cardBadge,
        stalePill,
        posEpochSec: serverPosEpochSec,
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
        (finiteNum(opts.livePoint?.altMeters ?? meshState?.renderAltitudeM) !==
        null
          ? Math.round(
              finiteNum(
                opts.livePoint?.altMeters ?? meshState?.renderAltitudeM,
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
    const vesselLabel = String(
      opts.label || opts.name || stateMatch?.name || '',
    ).trim();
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
    const isBeacon =
      Boolean(opts.isStationaryBeacon) ||
      isStationaryBeaconText(
        vesselLabel,
        vesselType,
        isVirtual,
        clean,
        speedKt,
      );
    const params = new URLSearchParams({ mmsi: clean });
    if (speedKt !== null) params.set('speed', String(speedKt));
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
      isBeacon ||
      navStatus === 1 ||
      navStatus === 5 ||
      (speedKt !== null && speedKt <= ANCHOR_SWELL_SPEED_KT)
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
      if (globalThis !== targetWindow) {
        delete globalThis.__OLIV_TAP_FLIGHT_SNAPSHOT__;
        delete globalThis.__OLIV_TAP_VESSEL_SNAPSHOT__;
      }
      delete targetWindow[CONTROLLER_SYMBOL];
      if (targetWindow.olivCraftTrails === controller) {
        delete targetWindow.olivCraftTrails;
      }
    },
  };

  targetWindow[CONTROLLER_SYMBOL] = controller;
  targetWindow.olivCraftTrails = controller;
  return controller;
}
