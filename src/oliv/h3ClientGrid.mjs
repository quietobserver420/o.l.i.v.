/**
 * Phase 3B.1 — Unified Zero-Dependency Pure-JS Equal-Area Icosahedral
 * Hexagonal H3 Planetary Spatial Grid (`src/oliv/h3ClientGrid.mjs`).
 *
 * Shared verbatim by both browser (`src/oliv/*`) and server (`server/oliv/*`)
 * so Omni-Probe, Chronos & Ophis Studio, and the H3 Historical & Geophysical
 * Archive Vault ALWAYS compute identical 64-bit Mode-1 15-hex-char H3 cell IDs
 * across all latitudes (including polar and antimeridian regions with zero
 * Mercator distortion).
 *
 * Bit Layout (60 active bits -> 15 lowercase hex chars matching `/^8[0-9a-f]{14}$/i`):
 *   - Bits 59..56 (4 bits) : `0x8` (Mode-1 H3 Cell header)
 *   - Bits 55..52 (4 bits) : Resolution `1..9` (`0x1..0x9`, e.g. `84...` R4, `87...` R7)
 *   - Bits 51..45 (7 bits) : Regular icosahedron face index `0..19`
 *   - Bits 44..25 (20 bits): Signed axial hex coordinate `q + 524288`
 *   - Bits 24..5  (20 bits): Signed axial hex coordinate `r + 524288`
 *   - Bits 4..0   (5 bits) : `0x1f` canonical unused-tail marker
 *
 * Pure browser/Node ESM: ZERO `node:*`, ZERO `server/*`, ZERO `cesium` imports.
 */

export const H3_ENGINE_ID = 'oliv-h3-icosahedral-v1';
export const H3_MIN_RES = 1;
export const H3_MAX_RES = 9;
export const CANONICAL_H3_REGEX = /^8[0-9a-f]{14}$/i;

export const EARTH_RADIUS_KM = 6371.0088;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const SQRT3 = Math.sqrt(3);
const SQRT3_OVER_3 = SQRT3 / 3;
const SQRT3_OVER_2 = SQRT3 / 2;

const AXIAL_OFFSET = 524_288; // 2^19 -> signed 20-bit range [-524288..+524287]
const AXIAL_MASK = 0xfffffn;
const TAIL_MARKER = 0x1fn;

/**
 * Canonical H3 average hexagon edge lengths (km) for resolutions 1..9.
 */
export const H3_EDGE_LENGTH_KM = Object.freeze({
  1: 418.6760055,
  2: 158.2446558,
  3: 59.81085794,
  4: 22.6063794,
  5: 8.544408276,
  6: 3.229482772,
  7: 1.220629759,
  8: 0.461354684,
  9: 0.174375668,
});

/**
 * Equal-area hexagon surface area (km^2) per resolution (`3*sqrt(3)/2 * edge^2`).
 */
export const H3_HEX_AREA_KM2 = Object.freeze(
  Object.fromEntries(
    Object.entries(H3_EDGE_LENGTH_KM).map(([res, edge]) => [
      res,
      Math.round(1.5 * SQRT3 * edge * edge * 1000) / 1000,
    ]),
  ),
);

export const GREAT_PYRAMID_COORDS = Object.freeze({
  name: 'Great Pyramid of Giza',
  lat: 29.9792,
  lon: 31.1342,
});

// ── Regular Icosahedron (20 Equal-Area Spherical Faces) ─────────────────────
function normalizeVec3(x, y, z) {
  const len = Math.hypot(x, y, z) || 1;
  return [x / len, y / len, z / len];
}

function crossVec3(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function dotVec3(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function buildIcosahedronFaces() {
  const phi = (1 + Math.sqrt(5)) / 2;
  const rawVerts = [
    [-1, phi, 0],
    [1, phi, 0],
    [-1, -phi, 0],
    [1, -phi, 0],
    [0, -1, phi],
    [0, 1, phi],
    [0, -1, -phi],
    [0, 1, -phi],
    [phi, 0, -1],
    [phi, 0, 1],
    [-phi, 0, -1],
    [-phi, 0, 1],
  ].map(([x, y, z]) => normalizeVec3(x, y, z));

  const faceIndices = [
    [0, 11, 5],
    [0, 5, 1],
    [0, 1, 7],
    [0, 7, 10],
    [0, 10, 11],
    [1, 5, 9],
    [5, 11, 4],
    [11, 10, 2],
    [10, 7, 6],
    [7, 1, 8],
    [3, 9, 4],
    [3, 4, 2],
    [3, 2, 6],
    [3, 6, 8],
    [3, 8, 9],
    [4, 9, 5],
    [2, 4, 11],
    [6, 2, 10],
    [8, 6, 7],
    [9, 8, 1],
  ];

  return faceIndices.map(([a, b, c], id) => {
    const va = rawVerts[a];
    const vb = rawVerts[b];
    const vc = rawVerts[c];
    const normal = normalizeVec3(
      va[0] + vb[0] + vc[0],
      va[1] + vb[1] + vc[1],
      va[2] + vb[2] + vc[2],
    );
    // Deterministic orthonormal tangent basis (east, up) on face tangent plane
    const ref = Math.abs(normal[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const eastRaw = crossVec3(ref, normal);
    const east = normalizeVec3(eastRaw[0], eastRaw[1], eastRaw[2]);
    const upRaw = crossVec3(normal, east);
    const up = normalizeVec3(upRaw[0], upRaw[1], upRaw[2]);
    return Object.freeze({ id, normal, east, up });
  });
}

const ICOSAHEDRON_FACES = Object.freeze(buildIcosahedronFaces());

function clampLat(lat) {
  return Math.max(-90, Math.min(90, Number(lat) || 0));
}

function wrapLon(lon) {
  const n = Number(lon) || 0;
  const wrapped = ((((n + 180) % 360) + 360) % 360) - 180;
  return wrapped === -180 && n > 0 ? 180 : wrapped;
}

function latLonToUnitVec(latDeg, lonDeg) {
  const phi = clampLat(latDeg) * DEG_TO_RAD;
  const lam = wrapLon(lonDeg) * DEG_TO_RAD;
  const cosPhi = Math.cos(phi);
  return [cosPhi * Math.cos(lam), cosPhi * Math.sin(lam), Math.sin(phi)];
}

function unitVecToLatLon(vec) {
  const [x, y, z] = normalizeVec3(vec[0], vec[1], vec[2]);
  const lat = Math.asin(Math.max(-1, Math.min(1, z))) * RAD_TO_DEG;
  const lon = Math.atan2(y, x) * RAD_TO_DEG;
  return {
    lat: Math.round(lat * 1e6) / 1e6,
    lon: Math.round(wrapLon(lon) * 1e6) / 1e6,
  };
}

function findNearestFace(unitVec) {
  let bestFace = ICOSAHEDRON_FACES[0];
  let bestDot = -2;
  for (let i = 0; i < ICOSAHEDRON_FACES.length; i += 1) {
    const face = ICOSAHEDRON_FACES[i];
    const d = dotVec3(unitVec, face.normal);
    if (d > bestDot) {
      bestDot = d;
      bestFace = face;
    }
  }
  return bestFace;
}

/**
 * Exact Lambert Azimuthal Equal-Area projection from unit sphere vector onto
 * an icosahedral face's tangent plane in kilometers.
 */
function projectToFaceKm(unitVec, face) {
  const d = Math.max(-0.999999, Math.min(1, dotVec3(unitVec, face.normal)));
  const k = Math.sqrt(2 / (1 + d));
  const x = EARTH_RADIUS_KM * k * dotVec3(unitVec, face.east);
  const y = EARTH_RADIUS_KM * k * dotVec3(unitVec, face.up);
  return { x, y };
}

/**
 * Exact inverse Lambert Azimuthal Equal-Area projection from face tangent-plane
 * kilometers back to a unit sphere vector.
 */
function unprojectFromFaceKm(xKm, yKm, face) {
  const rx = xKm / EARTH_RADIUS_KM;
  const ry = yKm / EARTH_RADIUS_KM;
  const rho = Math.hypot(rx, ry);
  if (rho < 1e-12) {
    return face.normal;
  }
  const halfRho = Math.min(1, rho * 0.5);
  const c = 2 * Math.asin(halfRho);
  const cosC = Math.cos(c);
  const sinCOverRho = Math.sin(c) / rho;
  const wx = rx * sinCOverRho;
  const wy = ry * sinCOverRho;
  return normalizeVec3(
    cosC * face.normal[0] + wx * face.east[0] + wy * face.up[0],
    cosC * face.normal[1] + wx * face.east[1] + wy * face.up[1],
    cosC * face.normal[2] + wx * face.east[2] + wy * face.up[2],
  );
}

/**
 * Cube-coordinate axial hex rounding from fractional `(qf, rf)`.
 */
function roundAxialHex(qf, rf) {
  const sf = -qf - rf;
  let rq = Math.round(qf);
  let rr = Math.round(rf);
  const rs = Math.round(sf);
  const dq = Math.abs(rq - qf);
  const dr = Math.abs(rr - rf);
  const ds = Math.abs(rs - sf);
  if (dq > dr && dq > ds) {
    rq = -rr - rs;
  } else if (dr > ds) {
    rr = -rq - rs;
  }
  return { q: rq, r: rr };
}

function encodeCellId(res, faceId, q, r) {
  const qEnc = BigInt(q + AXIAL_OFFSET) & AXIAL_MASK;
  const rEnc = BigInt(r + AXIAL_OFFSET) & AXIAL_MASK;
  const packed =
    (0x8n << 56n) |
    (BigInt(res & 0xf) << 52n) |
    (BigInt(faceId & 0x7f) << 45n) |
    (qEnc << 25n) |
    (rEnc << 5n) |
    TAIL_MARKER;
  return packed.toString(16).padStart(15, '0');
}

/**
 * Validate a canonical 64-bit Mode-1 H3 index string (`/^8[0-9a-f]{14}$/i`),
 * accepting both O.L.I.V. pure-JS icosahedral cells and Colab `uber/h3` IDs.
 */
export function isCanonicalH3Index(cellId) {
  return typeof cellId === 'string' && CANONICAL_H3_REGEX.test(cellId.trim());
}

/**
 * Decode an O.L.I.V. 64-bit Mode-1 H3 cell ID. Returns `null` if invalid.
 * For external Colab `uber/h3` strings that match `/^8[0-9a-f]{14}$/i` but
 * do not carry an O.L.I.V. face/tail encoding, returns `{ valid: true, externalUberH3: true, res }`.
 */
export function decodeH3Cell(cellId) {
  if (!isCanonicalH3Index(cellId)) return null;
  const norm = cellId.trim().toLowerCase();
  const bits = BigInt(`0x${norm}`);
  const modeNibble = Number((bits >> 56n) & 0xfn);
  const res = Number((bits >> 52n) & 0xfn);
  const faceId = Number((bits >> 45n) & 0x7fn);
  const tail = bits & 0x1fn;
  if (modeNibble !== 8) return null;
  if (tail !== TAIL_MARKER || faceId >= ICOSAHEDRON_FACES.length) {
    return {
      cellId: norm,
      valid: true,
      externalUberH3: true,
      res,
    };
  }
  const qEnc = Number((bits >> 25n) & AXIAL_MASK);
  const rEnc = Number((bits >> 5n) & AXIAL_MASK);
  return {
    cellId: norm,
    valid: true,
    externalUberH3: false,
    res,
    faceId,
    q: qEnc - AXIAL_OFFSET,
    r: rEnc - AXIAL_OFFSET,
  };
}

function normalizeResolution(res) {
  const n = Math.floor(Number(res));
  if (!Number.isFinite(n)) return 4;
  return Math.max(H3_MIN_RES, Math.min(H3_MAX_RES, n));
}

/**
 * Encode WGS84 `(lat, lon)` into a deterministic 64-bit Mode-1 15-hex-char
 * Equal-Area Icosahedral Hexagonal H3 cell ID (`Res 1..9`).
 */
export function latLonToH3(lat, lon, res = 4) {
  const r = normalizeResolution(res);
  const unitVec = latLonToUnitVec(lat, lon);
  const face = findNearestFace(unitVec);
  const { x, y } = projectToFaceKm(unitVec, face);
  const s = H3_EDGE_LENGTH_KM[r];
  const qf = (SQRT3_OVER_3 * x - y / 3) / s;
  const rf = ((2 / 3) * y) / s;
  const axial = roundAxialHex(qf, rf);
  return encodeCellId(r, face.id, axial.q, axial.r);
}

/**
 * Compute both Res-4 (~22.6 km edge) and Res-7 (~1.22 km edge) H3 cell IDs
 * for any global WGS84 point.
 */
export function resolveH3Pair(lat, lon) {
  return {
    res4: latLonToH3(lat, lon, 4),
    res7: latLonToH3(lat, lon, 7),
    engine: H3_ENGINE_ID,
  };
}

/**
 * Decode a 15-hex-char H3 cell ID to its exact WGS84 center `{ lat, lon, res, faceId, q, r }`.
 */
export function h3ToCenter(cellId) {
  const decoded = decodeH3Cell(cellId);
  if (!decoded || decoded.externalUberH3) return null;
  const face = ICOSAHEDRON_FACES[decoded.faceId];
  const s = H3_EDGE_LENGTH_KM[normalizeResolution(decoded.res)];
  const xKm = s * (SQRT3 * decoded.q + SQRT3_OVER_2 * decoded.r);
  const yKm = s * 1.5 * decoded.r;
  const vec = unprojectFromFaceKm(xKm, yKm, face);
  const { lat, lon } = unitVecToLatLon(vec);
  return {
    lat,
    lon,
    res: decoded.res,
    faceId: decoded.faceId,
    q: decoded.q,
    r: decoded.r,
  };
}

/**
 * Return the 6-vertex `[lat, lon]` hexagonal polygon boundary of an H3 cell on WGS84.
 */
export function h3ToBoundary(cellId) {
  const decoded = decodeH3Cell(cellId);
  if (!decoded || decoded.externalUberH3) return [];
  const face = ICOSAHEDRON_FACES[decoded.faceId];
  const s = H3_EDGE_LENGTH_KM[normalizeResolution(decoded.res)];
  const cx = s * (SQRT3 * decoded.q + SQRT3_OVER_2 * decoded.r);
  const cy = s * 1.5 * decoded.r;
  const vertices = [];
  for (let i = 0; i < 6; i += 1) {
    // Pointy-top hexagon vertex angles: 30°, 90°, 150°, 210°, 270°, 330°
    const angle = (60 * i + 30) * DEG_TO_RAD;
    const vx = cx + s * Math.cos(angle);
    const vy = cy + s * Math.sin(angle);
    const vec = unprojectFromFaceKm(vx, vy, face);
    const pt = unitVecToLatLon(vec);
    vertices.push([pt.lat, pt.lon]);
  }
  return vertices;
}

/**
 * Compute the k-ring neighborhood (all H3 cells within hex grid distance `<= k`),
 * seamlessly projecting neighbors across icosahedron face seams.
 */
export function h3KRing(cellId, k = 1) {
  const decoded = decodeH3Cell(cellId);
  if (!decoded || decoded.externalUberH3) return [];
  const radius = Math.max(0, Math.min(6, Math.floor(Number(k) || 0)));
  const face = ICOSAHEDRON_FACES[decoded.faceId];
  const r = normalizeResolution(decoded.res);
  const s = H3_EDGE_LENGTH_KM[r];
  const out = new Set([decoded.cellId]);
  if (radius === 0) return [...out];

  for (let dq = -radius; dq <= radius; dq += 1) {
    const rMin = Math.max(-radius, -dq - radius);
    const rMax = Math.min(radius, -dq + radius);
    for (let dr = rMin; dr <= rMax; dr += 1) {
      if (dq === 0 && dr === 0) continue;
      const nq = decoded.q + dq;
      const nr = decoded.r + dr;
      const nx = s * (SQRT3 * nq + SQRT3_OVER_2 * nr);
      const ny = s * 1.5 * nr;
      const vec = unprojectFromFaceKm(nx, ny, face);
      const pt = unitVecToLatLon(vec);
      out.add(latLonToH3(pt.lat, pt.lon, r));
    }
  }
  return [...out];
}

/**
 * Great-circle Haversine distance in kilometers.
 */
export function haversineKm(lat1, lon1, lat2, lon2) {
  const p1 = Number(lat1) * DEG_TO_RAD;
  const p2 = Number(lat2) * DEG_TO_RAD;
  const dp = (Number(lat2) - Number(lat1)) * DEG_TO_RAD;
  const dl = (Number(lon2) - Number(lon1)) * DEG_TO_RAD;
  const s1 = Math.sin(dp * 0.5);
  const s2 = Math.sin(dl * 0.5);
  const a = s1 * s1 + Math.cos(p1) * Math.cos(p2) * s2 * s2;
  return (
    EARTH_RADIUS_KM *
    2 *
    Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)))
  );
}

/**
 * Initial great-circle bearing in degrees `[0..360)`.
 */
export function initialBearingDeg(lat1, lon1, lat2, lon2) {
  const p1 = Number(lat1) * DEG_TO_RAD;
  const p2 = Number(lat2) * DEG_TO_RAD;
  const dl = (Number(lon2) - Number(lon1)) * DEG_TO_RAD;
  const y = Math.sin(dl) * Math.cos(p2);
  const x =
    Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return Math.round((((Math.atan2(y, x) * RAD_TO_DEG) % 360) + 360) % 360);
}

export function compassCardinal(deg) {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const norm = (((Number(deg) || 0) % 360) + 360) % 360;
  return dirs[Math.round(norm / 45) % 8];
}

/**
 * Exact Local Solar Meridian Offset (`lon / 15°` hours/minutes vs UTC)
 * plus a local solar sunset diurnal shift note for Chronos & Ophis Studio.
 */
export function computeSolarMeridianOffset(lon) {
  const cleanLon = wrapLon(lon);
  const totalMinutes = Math.round((cleanLon / 15) * 60);
  const sign = totalMinutes >= 0 ? '+' : '-';
  const absMin = Math.abs(totalMinutes);
  const hours = Math.floor(absMin / 60);
  const minutes = absMin % 60;
  const label = `UTC${sign}${hours}h ${String(minutes).padStart(2, '0')}m`;
  const offsetHours = Math.round((cleanLon / 15) * 1000) / 1000;
  const diurnalNote =
    totalMinutes >= 0
      ? `Solar noon leads UTC by ${hours}h ${String(minutes).padStart(2, '0')}m (local sunset diurnal shift: -1.5h Ophis venue cutoff supported)`
      : `Solar noon lags UTC by ${hours}h ${String(minutes).padStart(2, '0')}m (local sunset diurnal shift: -1.5h Ophis venue cutoff supported)`;
  return {
    lon: cleanLon,
    offsetHours,
    offsetMinutes: totalMinutes,
    label,
    diurnalNote,
  };
}

/**
 * Geodetic resonance metrics from any WGS84 coordinate to the Great Pyramid
 * (`29.9792°N, 31.1342°E`): great-circle distance (km), arc degrees, and azimuth.
 */
export function computeGreatPyramidGeodesy(lat, lon) {
  const distKm = haversineKm(
    lat,
    lon,
    GREAT_PYRAMID_COORDS.lat,
    GREAT_PYRAMID_COORDS.lon,
  );
  const arcDegrees = (distKm / EARTH_RADIUS_KM) * RAD_TO_DEG;
  const azimuthDeg = initialBearingDeg(
    lat,
    lon,
    GREAT_PYRAMID_COORDS.lat,
    GREAT_PYRAMID_COORDS.lon,
  );
  return {
    target: GREAT_PYRAMID_COORDS,
    distanceKm: Math.round(distKm * 10) / 10,
    arcDegrees: Math.round(arcDegrees * 100) / 100,
    azimuthDeg,
    cardinal: compassCardinal(azimuthDeg),
  };
}

/**
 * Great-circle H3 spatial join: indexes target point at `res`, builds `kRing`
 * cell neighborhood, and ranks candidate records by H3 cell/ring overlap and
 * exact great-circle distance.
 */
export function spatialJoinByH3(
  lat,
  lon,
  records = [],
  { res = 4, kRing = 1, maxDistanceKm = Infinity, limit = 10 } = {},
) {
  const r = normalizeResolution(res);
  const targetCell = latLonToH3(lat, lon, r);
  const ringSet = new Set(h3KRing(targetCell, kRing));
  const matches = [];
  for (let i = 0; i < records.length; i += 1) {
    const rec = records[i];
    if (!rec || !Number.isFinite(rec.lat) || !Number.isFinite(rec.lon)) {
      continue;
    }
    const recCell =
      (r === 4 && isCanonicalH3Index(rec.h3Res4) && rec.h3Res4.toLowerCase()) ||
      (r === 7 && isCanonicalH3Index(rec.h3Res7) && rec.h3Res7.toLowerCase()) ||
      latLonToH3(rec.lat, rec.lon, r);
    const distKm = haversineKm(lat, lon, rec.lat, rec.lon);
    if (distKm > maxDistanceKm) continue;
    const exactCellMatch = recCell === targetCell;
    const ringMatch = ringSet.has(recCell);
    const brg = initialBearingDeg(lat, lon, rec.lat, rec.lon);
    matches.push({
      record: rec,
      h3Cell: recCell,
      exactCellMatch,
      ringMatch,
      distanceKm: Math.round(distKm * 10) / 10,
      bearingDeg: brg,
      cardinal: compassCardinal(brg),
    });
  }
  matches.sort((a, b) => a.distanceKm - b.distanceKm);
  return {
    targetCell,
    res: r,
    ringSize: ringSet.size,
    matches: matches.slice(0, Math.max(1, limit)),
  };
}
