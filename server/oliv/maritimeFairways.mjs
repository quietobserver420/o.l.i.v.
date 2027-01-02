/**
 * Stage 3.0.4 — High-Res Peninsula Land-Mask & Water-Fairway Maritime Router
 * (`server/oliv/maritimeFairways.mjs`).
 *
 * Pure ES module with zero npm dependencies:
 *  - Loads compact `server/oliv/tracks/maritime_fairways_compact.json` (`<= 45 KB`,
 *    outside `server/oliv/ophis/data/`) containing multi-vertex peninsula polygons
 *    accurate down to `1.5–2 km` coastal spits (Mornington Peninsula to Point Nepean
 *    `-38.303, 144.650`, Bellarine Peninsula to Point Lonsdale `-38.293, 144.614`,
 *    Phillip & French Islands, Yorke/Fleurieu/Kangaroo/Lefevre Peninsulas, Sydney,
 *    Moreton Bay, Fremantle, and global strategic straits) plus water-fairway graph.
 *  - Detects overland AIS chord crossings whenever `dt > 15 min` or `dist > 1.5 km`.
 *  - Routes around headlands through the water-fairway graph via A* / Dijkstra,
 *    emitting dashed `ESTIMATED_CHANNEL` segments between solid `OBSERVED` water
 *    segments (or cleanly splitting when `dt > 12h` or no water path exists within
 *    `3.2x` chord distance).
 *  - Evaluates the `3 km` port/coastline & `<= 2.0 kt` departure origin gate to
 *    suppress false open-water `<SHIP> DEP` banners (`YUAN HE WAN`).
 */

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
export const MARITIME_FAIRWAYS_PATH = path.join(
  THIS_DIR,
  'tracks',
  'maritime_fairways_compact.json',
);

const EARTH_RADIUS_M = 6_378_137.0;
const METERS_PER_DEG_LAT = 111_319.49079327358;
export const LAND_CROSSING_MIN_GAP_SEC = 0; // Stage 3.0.7: run on every sparse gap regardless of dt
export const LAND_CROSSING_MIN_DIST_M = 300; // Legacy lower bound for explicit checks
export const OBSERVED_HARBOUR_CONTINUITY_MAX_DIST_M = 6_000; // Stage 3.1 Gate 1B: never drop/split/land-clip consecutive observed AIS fixes <= 6 km
export const MARITIME_DASHED_BLACKOUT_MIN_SEC = 25 * 60; // 25 min -> dashed ESTIMATED_CHANNEL
export const MARITIME_DASHED_BLACKOUT_MIN_DIST_M = 10_000; // 10 km -> dashed ESTIMATED_CHANNEL
export const MARITIME_CURVE_MIN_TURN_DEG = 4;
export const MARITIME_CORNER_SMOOTH_MIN_TURN_DEG = 15;
export const MARITIME_CORNER_SMOOTH_MAX_TURN_DEG = 115;
export const MARITIME_OFFSHORE_HOLDING_MAX_TURN_DEG = 155;
export const MARITIME_CORNER_SMOOTH_MIN_LEG_M = 250;
export const MARITIME_TELEPORT_SPLIT_MAX_KT = 55;
export const MARITIME_GEODESIC_MAX_CHORD_M = 2_000; // Stage 3.1 Gate 1B: subdivide all wake chords at <= 2 km geodesic steps
export const MARITIME_CURVE_MIN_SUBVERTICES = 6;
export const MARITIME_CURVE_MAX_SUBVERTICES = 8;
export const MARITIME_JITTER_MIN_POINTS = 5;
export const MARITIME_JITTER_MAX_TURN_DEG = 18;
export const MARITIME_JITTER_MAX_XTE_M = 180;
export const MARITIME_SPLIT_MAX_GAP_SEC = 12 * 3_600; // 12 hours
export const MARITIME_MAX_DETOUR_RATIO = 3.2;
export const DEP_COAST_MAX_DISTANCE_M = 3_000; // 3 km
export const DEP_UNDERWAY_MIN_SPEED_KT = 2.0;
export const DEP_ORIGIN_MAX_SPEED_KT = 2.0;
export const DEP_RECENT_WINDOW_SEC = 12 * 3_600; // 12 hours

let cachedDataset = null;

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

function loadMaritimeFairwaysData() {
  if (cachedDataset) return cachedDataset;
  if (!existsSync(MARITIME_FAIRWAYS_PATH)) {
    cachedDataset = {
      landPolygons: [],
      nodeById: new Map(),
      nodes: [],
      adjacency: new Map(),
      ports: [],
    };
    return cachedDataset;
  }
  const raw = JSON.parse(readFileSync(MARITIME_FAIRWAYS_PATH, 'utf8'));
  const landPolygons = (raw.landPolygons || []).map((poly) => {
    const ring = Array.isArray(poly.ring) ? poly.ring : [];
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLon = Infinity;
    let maxLon = -Infinity;
    for (const [lat, lon] of ring) {
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
    }
    return {
      id: String(poly.id || ''),
      name: String(poly.name || ''),
      ring,
      minLat,
      maxLat,
      minLon,
      maxLon,
    };
  });

  const nodes = (raw.fairwayNodes || []).map((n) => ({
    id: String(n.id),
    lat: Number(n.lat),
    lon: Number(n.lon),
    name: String(n.name || n.id),
  }));
  const nodeById = new Map();
  const adjacency = new Map();
  for (const n of nodes) {
    nodeById.set(n.id, n);
    adjacency.set(n.id, []);
  }
  for (const edge of raw.fairwayEdges || []) {
    if (!Array.isArray(edge) || edge.length < 2) continue;
    const a = nodeById.get(String(edge[0]));
    const b = nodeById.get(String(edge[1]));
    if (!a || !b) continue;
    const distM = haversineMeters(a.lat, a.lon, b.lat, b.lon);
    adjacency.get(a.id).push({ to: b.id, distM });
    adjacency.get(b.id).push({ to: a.id, distM });
  }
  const ports = (raw.ports || [])
    .filter((p) => Array.isArray(p) && p.length >= 3)
    .map((p) => ({ name: String(p[0]), lat: Number(p[1]), lon: Number(p[2]) }));

  cachedDataset = {
    landPolygons,
    nodeById,
    nodes,
    adjacency,
    ports,
  };
  return cachedDataset;
}

/**
 * Expose loaded maritime fairways dataset for diagnostics and unit tests.
 */
export function getMaritimeFairwaysDataset() {
  return loadMaritimeFairwaysData();
}

function orientation(ax, ay, bx, by, cx, cy) {
  const val = (by - ay) * (cx - bx) - (bx - ax) * (cy - by);
  if (Math.abs(val) < 1e-12) return 0;
  return val > 0 ? 1 : 2;
}

function onSegment(ax, ay, bx, by, cx, cy) {
  return (
    bx <= Math.max(ax, cx) + 1e-12 &&
    bx >= Math.min(ax, cx) - 1e-12 &&
    by <= Math.max(ay, cy) + 1e-12 &&
    by >= Math.min(ay, cy) - 1e-12
  );
}

function segmentsIntersect2D(ax, ay, bx, by, cx, cy, dx, dy) {
  const o1 = orientation(ax, ay, bx, by, cx, cy);
  const o2 = orientation(ax, ay, bx, by, dx, dy);
  const o3 = orientation(cx, cy, dx, dy, ax, ay);
  const o4 = orientation(cx, cy, dx, dy, bx, by);
  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && onSegment(ax, ay, cx, cy, bx, by)) return true;
  if (o2 === 0 && onSegment(ax, ay, dx, dy, bx, by)) return true;
  if (o3 === 0 && onSegment(cx, cy, ax, ay, dx, dy)) return true;
  if (o4 === 0 && onSegment(cx, cy, bx, by, dx, dy)) return true;
  return false;
}

/**
 * Ray-casting point-in-polygon check (`ring` entries are `[lat, lon]`).
 */
export function pointInPolygon(lat, lon, ring) {
  if (!Array.isArray(ring) || ring.length < 3) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const yi = ring[i][0];
    const xi = ring[i][1];
    const yj = ring[j][0];
    const xj = ring[j][1];
    const intersects =
      yi > lat !== yj > lat &&
      lon < ((xj - xi) * (lat - yi)) / (yj - yi || 1e-15) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

/**
 * Test whether the straight chord from `a` to `b` intersects a land polygon.
 */
export function segmentIntersectsPolygon(a, b, poly) {
  const ring = poly?.ring;
  if (!Array.isArray(ring) || ring.length < 3) return false;
  const minLat = Math.min(a.lat, b.lat);
  const maxLat = Math.max(a.lat, b.lat);
  const minLon = Math.min(a.lon, b.lon);
  const maxLon = Math.max(a.lon, b.lon);
  if (
    maxLat < poly.minLat ||
    minLat > poly.maxLat ||
    maxLon < poly.minLon ||
    minLon > poly.maxLon
  ) {
    return false;
  }
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    if (
      segmentsIntersect2D(
        a.lon,
        a.lat,
        b.lon,
        b.lat,
        ring[j][1],
        ring[j][0],
        ring[i][1],
        ring[i][0],
      )
    ) {
      return true;
    }
  }
  const midLat = (a.lat + b.lat) * 0.5;
  const midLon = (a.lon + b.lon) * 0.5;
  return pointInPolygon(midLat, midLon, ring);
}

/**
 * Check whether the straight chord from `a` to `b` crosses any coastal land-mask
 * polygon. Returns the first intersected polygon or `null` if open water.
 */
export function findLandCrossing(a, b, dataset = loadMaritimeFairwaysData()) {
  if (!a || !b) return null;
  // Guard antimeridian wrap chords against false planar AABB hits
  if (Math.abs(a.lon - b.lon) > 120) return null;
  for (const poly of dataset.landPolygons) {
    if (segmentIntersectsPolygon(a, b, poly)) return poly;
  }
  return null;
}

export function segmentCrossesLand(a, b, dataset = loadMaritimeFairwaysData()) {
  return findLandCrossing(a, b, dataset) !== null;
}

/**
 * Phase 3B.1 — Midpoint land-mask check for `1.5..6 km` coastal AIS chords:
 * Detects chords whose geometric midpoint `(a + b) / 2` lands strictly inside
 * a coastal land polygon (e.g. Sorrento / Mornington Peninsula spit) while
 * both endpoints `a` and `b` lie in open water outside that polygon.
 * Preserves open-water narrow-harbour chords (midpoint in water) untouched.
 */
export function findMidpointLandCrossing(
  a,
  b,
  dataset = loadMaritimeFairwaysData(),
) {
  if (!a || !b) return null;
  if (Math.abs(a.lon - b.lon) > 120) return null;
  const midLat = (a.lat + b.lat) * 0.5;
  const midLon = (a.lon + b.lon) * 0.5;
  for (const poly of dataset.landPolygons) {
    if (
      midLat < poly.minLat ||
      midLat > poly.maxLat ||
      midLon < poly.minLon ||
      midLon > poly.maxLon
    ) {
      continue;
    }
    if (
      pointInPolygon(midLat, midLon, poly.ring) &&
      !pointInPolygon(a.lat, a.lon, poly.ring) &&
      !pointInPolygon(b.lat, b.lon, poly.ring)
    ) {
      return poly;
    }
  }
  return null;
}

/**
 * Convenience graph accessor returning `{ polygons, nodes, adj, ports }` alongside
 * the underlying `landPolygons` / `nodeById` / `adjacency` dataset fields.
 */
export function loadMaritimeFairwayGraph() {
  const ds = loadMaritimeFairwaysData();
  return {
    ...ds,
    polygons: ds.landPolygons,
    nodes: ds.nodeById,
    adj: ds.adjacency,
  };
}

/**
 * Structured land-mask intersection check returning `{ intersects, polygonId, polygonName }`.
 */
export function segmentIntersectsLandMask(
  a,
  b,
  dataset = loadMaritimeFairwaysData(),
) {
  const ds =
    dataset && Array.isArray(dataset.landPolygons)
      ? dataset
      : loadMaritimeFairwaysData();
  const hit = findLandCrossing(a, b, ds);
  return {
    intersects: hit !== null,
    polygonId: hit?.id || null,
    polygonName: hit?.name || null,
  };
}

/**
 * Minimum distance in meters from `(lat, lon)` to a 2D polyline segment `(a -> b)`
 * in local equirectangular tangent coordinates.
 */
function pointToSegmentMeters(lat, lon, lat1, lon1, lat2, lon2) {
  const cosLat = Math.max(0.05, Math.cos((lat * Math.PI) / 180));
  const mPerDegLat = 111_320;
  const mPerDegLon = 111_320 * cosLat;
  const px = 0;
  const py = 0;
  const ax = (lon1 - lon) * mPerDegLon;
  const ay = (lat1 - lat) * mPerDegLat;
  const bx = (lon2 - lon) * mPerDegLon;
  const by = (lat2 - lat) * mPerDegLat;
  const abx = bx - ax;
  const aby = by - ay;
  const abLenSq = abx * abx + aby * aby;
  if (abLenSq < 1e-6) return Math.hypot(px - ax, py - ay);
  const t = Math.max(
    0,
    Math.min(1, ((px - ax) * abx + (py - ay) * aby) / abLenSq),
  );
  const projX = ax + t * abx;
  const projY = ay + t * aby;
  return Math.hypot(px - projX, py - projY);
}

/**
 * Compute approximate distance in meters to the nearest modeled coastline
 * polygon edge or port anchor (used for the `<= 3 km` port/coast `<SHIP> DEP` gate).
 */
export function distanceToCoastOrPortMeters(
  lat,
  lon,
  dataset = loadMaritimeFairwaysData(),
) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return Infinity;
  let bestM = Infinity;
  for (const port of dataset.ports) {
    const d = haversineMeters(lat, lon, port.lat, port.lon);
    if (d < bestM) bestM = d;
  }
  for (const poly of dataset.landPolygons) {
    // Quick bounding-box pre-check (~0.25 deg margin ~27 km)
    if (
      lat < poly.minLat - 0.25 ||
      lat > poly.maxLat + 0.25 ||
      lon < poly.minLon - 0.35 ||
      lon > poly.maxLon + 0.35
    ) {
      continue;
    }
    if (pointInPolygon(lat, lon, poly.ring)) return 0;
    const ring = poly.ring;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const d = pointToSegmentMeters(
        lat,
        lon,
        ring[j][0],
        ring[j][1],
        ring[i][0],
        ring[i][1],
      );
      if (d < bestM) bestM = d;
    }
  }
  return Math.round(bestM);
}

/**
 * Pure JS A* shortest-path maritime water-fairway router between two AIS fixes
 * whose direct chord crosses a coastal land-mask polygon.
 *
 * Returns `{ path, distanceMeters, chordMeters, detourRatio, nodeIds }` when a
 * water-clear path exists within `maxDetourRatio * chordMeters`, or `null` when
 * the caller should cleanly split the polyline.
 */
export function routeWaterFairway(
  a,
  b,
  {
    dataset = loadMaritimeFairwaysData(),
    maxDetourRatio = MARITIME_MAX_DETOUR_RATIO,
    maxSnapDistM = null,
  } = {},
) {
  if (!a || !b || !dataset.nodes.length) return null;
  const chordMeters = haversineMeters(a.lat, a.lon, b.lat, b.lon);
  if (chordMeters < 50) return null;

  const snapRadiusM =
    Number.isFinite(maxSnapDistM) && maxSnapDistM > 0
      ? maxSnapDistM
      : Math.max(90_000, Math.min(600_000, chordMeters * 2.0));

  const startEdges = [];
  const goalEdges = new Map();
  for (const node of dataset.nodes) {
    const dStart = haversineMeters(a.lat, a.lon, node.lat, node.lon);
    if (dStart <= snapRadiusM && !segmentCrossesLand(a, node, dataset)) {
      startEdges.push({ id: node.id, distM: dStart });
    }
    const dGoal = haversineMeters(node.lat, node.lon, b.lat, b.lon);
    if (dGoal <= snapRadiusM && !segmentCrossesLand(node, b, dataset)) {
      goalEdges.set(node.id, dGoal);
    }
  }
  if (startEdges.length === 0 || goalEdges.size === 0) return null;

  // Keep closest water-clear attachment nodes (up to 10) for crisp routing
  startEdges.sort((x, y) => x.distM - y.distM);
  const prunedStarts = startEdges.slice(0, 10);

  const START = '__START__';
  const GOAL = '__GOAL__';
  const gScore = new Map([[START, 0]]);
  const fScore = new Map([[START, chordMeters]]);
  const cameFrom = new Map();
  const open = new Set([START]);
  const closed = new Set();
  const maxAllowedM = Math.max(
    chordMeters * maxDetourRatio,
    chordMeters + 4_000,
  );

  while (open.size > 0) {
    let current = null;
    let bestF = Infinity;
    for (const id of open) {
      const f = fScore.get(id) ?? Infinity;
      if (f < bestF) {
        bestF = f;
        current = id;
      }
    }
    if (current === null || bestF > maxAllowedM) break;
    if (current === GOAL) {
      const totalDistM = gScore.get(GOAL);
      if (!(totalDistM <= maxAllowedM)) return null;
      const nodeIds = [];
      let cur = cameFrom.get(GOAL);
      while (cur && cur !== START) {
        nodeIds.push(cur);
        cur = cameFrom.get(cur);
      }
      nodeIds.reverse();
      if (nodeIds.length === 0) return null;
      const waypoints = nodeIds.map((nid) => {
        const n = dataset.nodeById.get(nid);
        return { lat: n.lat, lon: n.lon, nodeId: n.id, nodeName: n.name };
      });
      return {
        waypoints,
        nodeIds,
        distanceMeters: Math.round(totalDistM),
        chordMeters: Math.round(chordMeters),
        detourRatio: Math.round((totalDistM / chordMeters) * 100) / 100,
      };
    }

    open.delete(current);
    closed.add(current);
    const curG = gScore.get(current) ?? Infinity;

    const neighbors = [];
    if (current === START) {
      for (const se of prunedStarts) {
        neighbors.push({ to: se.id, distM: se.distM });
      }
    } else {
      const adj = dataset.adjacency.get(current) || [];
      for (const edge of adj) {
        neighbors.push(edge);
      }
      if (goalEdges.has(current)) {
        neighbors.push({ to: GOAL, distM: goalEdges.get(current) });
      }
    }

    for (const { to, distM } of neighbors) {
      if (closed.has(to)) continue;
      const tentativeG = curG + distM;
      if (tentativeG > maxAllowedM) continue;
      if (tentativeG < (gScore.get(to) ?? Infinity)) {
        cameFrom.set(to, current);
        gScore.set(to, tentativeG);
        let h = 0;
        if (to !== GOAL) {
          const n = dataset.nodeById.get(to);
          h = n ? haversineMeters(n.lat, n.lon, b.lat, b.lon) : 0;
        }
        fScore.set(to, tentativeG + h);
        open.add(to);
      }
    }
  }

  return null;
}

function wrapLon180(lon) {
  if (!Number.isFinite(lon)) return 0;
  let v = ((((lon + 180) % 360) + 360) % 360) - 180;
  if (v === -180 && lon > 0) v = 180;
  return v;
}

function shortestDeltaLon(lonA, lonB) {
  let d = wrapLon180(lonB) - wrapLon180(lonA);
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
}

function initialBearingDeg(a, b) {
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const dLon = (shortestDeltaLon(a.lon, b.lon) * Math.PI) / 180;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function angleDiffDeg(a, b) {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  const d = Math.abs(((((a - b) % 360) + 540) % 360) - 180);
  return d;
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
 * Stage 3.0.9 — AIS GPS Stair-Step Denoiser (`AFRICAN REDWING` fix):
 * 1-pass water-verified 3-point binomial filter (`0.25 * P_{i-1} + 0.50 * P_i +
 * 0.25 * P_{i+1}`) applied strictly to straight-run interior fixes (`>= 5`
 * points, turn `< 18°`, cross-track offset `< 180 m`, endpoints pinned) ahead
 * of water-safe centripetal Catmull-Rom curve smoothing.
 */
export function denoiseVesselTrackJitter(
  points = [],
  {
    dataset = loadMaritimeFairwaysData(),
    maxTurnDeg = MARITIME_JITTER_MAX_TURN_DEG,
    maxCrossTrackM = MARITIME_JITTER_MAX_XTE_M,
  } = {},
) {
  if (!Array.isArray(points) || points.length < MARITIME_JITTER_MIN_POINTS) {
    return {
      points: Array.isArray(points) ? [...points] : [],
      denoisedCount: 0,
      landSafeSkippedCount: 0,
    };
  }
  const n = points.length;
  const uLons = new Array(n);
  uLons[0] = wrapLon180(points[0].lon);
  for (let i = 1; i < n; i += 1) {
    uLons[i] = uLons[i - 1] + shortestDeltaLon(uLons[i - 1], points[i].lon);
  }

  const out = new Array(n);
  out[0] = points[0];
  out[n - 1] = points[n - 1];
  let denoisedCount = 0;
  let landSafeSkippedCount = 0;

  for (let i = 1; i < n - 1; i += 1) {
    const prev = points[i - 1];
    const cur = points[i];
    const next = points[i + 1];
    const dPrevCur = haversineMeters(prev.lat, prev.lon, cur.lat, cur.lon);
    const dCurNext = haversineMeters(cur.lat, cur.lon, next.lat, next.lon);
    if (dPrevCur < 5 || dCurNext < 5) {
      out[i] = cur;
      continue;
    }
    const bIn = initialBearingDeg(prev, cur);
    const bOut = initialBearingDeg(cur, next);
    const turnDeg = angleDiffDeg(bIn, bOut);
    if (!(turnDeg < maxTurnDeg)) {
      out[i] = cur;
      continue;
    }

    const lat0 = (prev.lat + next.lat) * 0.5;
    const cosLat0 = Math.max(1e-4, Math.cos((lat0 * Math.PI) / 180));
    const mPerDegLon = METERS_PER_DEG_LAT * cosLat0;
    const x0 = uLons[i - 1] * mPerDegLon;
    const y0 = prev.lat * METERS_PER_DEG_LAT;
    const x1 = uLons[i] * mPerDegLon;
    const y1 = cur.lat * METERS_PER_DEG_LAT;
    const x2 = uLons[i + 1] * mPerDegLon;
    const y2 = next.lat * METERS_PER_DEG_LAT;
    const chordM = Math.hypot(x2 - x0, y2 - y0);
    if (chordM < 10) {
      out[i] = cur;
      continue;
    }
    const crossTrackM =
      Math.abs((x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0)) / chordM;
    if (!(crossTrackM < maxCrossTrackM)) {
      out[i] = cur;
      continue;
    }

    const candLat =
      Math.round((0.25 * prev.lat + 0.5 * cur.lat + 0.25 * next.lat) * 1e6) /
      1e6;
    const candLon =
      Math.round(
        wrapLon180(0.25 * uLons[i - 1] + 0.5 * uLons[i] + 0.25 * uLons[i + 1]) *
          1e6,
      ) / 1e6;
    const candidate = {
      ...cur,
      lat: candLat,
      lon: candLon,
    };

    const crossesLand =
      Boolean(findLandCrossing(out[i - 1], candidate, dataset)) ||
      Boolean(findLandCrossing(candidate, next, dataset));
    if (crossesLand) {
      out[i] = cur;
      landSafeSkippedCount += 1;
      continue;
    }

    out[i] = candidate;
    denoisedCount += 1;
  }

  return {
    points: out,
    denoisedCount,
    landSafeSkippedCount,
  };
}

/**
 * Stage 3.1 Gate 1B — Geodesic Ocean Wake Chord Subdivision (`MSC KATYA R.`):
 * Subdivides every maritime wake chord longer than `maxStepM` (`2,000 m`) using
 * unit-sphere SLERP so zoomed-out ocean wakes stay locked to Earth's curved
 * waterline height `h_vessel_scene` without sagging below the depth buffer.
 */
export function densifyGeodesicWakeChords(
  points = [],
  { maxStepM = MARITIME_GEODESIC_MAX_CHORD_M, maxTotalPoints = 1_536 } = {},
) {
  if (!Array.isArray(points) || points.length < 2) {
    return Array.isArray(points) ? [...points] : [];
  }
  const stepLimitM = Math.max(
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
    if (distM > stepLimitM && out.length < maxTotalPoints) {
      const remainingBudget = Math.max(
        1,
        maxTotalPoints - out.length - (points.length - i),
      );
      const segmentsNeeded = Math.min(
        Math.ceil(distM / stepLimitM),
        Math.max(1, remainingBudget + 1),
      );
      if (segmentsNeeded >= 2) {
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
        for (let k = 1; k < segmentsNeeded; k += 1) {
          const u = k / segmentsNeeded;
          let latDeg;
          let lonDeg;
          if (sinOmega < 1e-6) {
            latDeg = a.lat + (b.lat - a.lat) * u;
            lonDeg = wrapLon180(a.lon + shortestDeltaLon(a.lon, b.lon) * u);
          } else {
            const w1 = Math.sin((1 - u) * omega) / sinOmega;
            const w2 = Math.sin(u * omega) / sinOmega;
            const x = w1 * x1 + w2 * x2;
            const y = w1 * y1 + w2 * y2;
            const z = w1 * z1 + w2 * z2;
            latDeg = Math.atan2(z, Math.hypot(x, y)) * toDeg;
            lonDeg = wrapLon180(Math.atan2(y, x) * toDeg);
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

/**
 * Stage 3.0.7 / 3.1 — Water-Verified Centripetal Catmull-Rom Maritime Turn Smoothing:
 *  - Smooths maritime wake turns (`>= 4°`, and explicitly `15°..115°` turns on
 *    `> 250 m` legs for angular harbour S-turns like `GRAND WINNER 2`) using
 *    centripetal Catmull-Rom (`6–8` sub-vertices in local East-North meters).
 *  - Respects the Stage 3.1 Observed-AIS Harbour Continuity Law: for consecutive
 *    observed AIS legs `<= 6 km`, preserves smooth corner curves without
 *    coarse-polygon clipping; for `> 6 km` sparse/fairway chords, verifies EVERY
 *    curved sub-segment against the coastal land-mask, falling back cleanly to
 *    the straight water-fairway chord if ANY curve point touches land.
 */
export function smoothWaterSafeMaritimeSegment(
  points = [],
  {
    dataset = loadMaritimeFairwaysData(),
    minTurnDeg = MARITIME_CURVE_MIN_TURN_DEG,
    cornerSmoothMinTurnDeg = MARITIME_CORNER_SMOOTH_MIN_TURN_DEG,
    cornerSmoothMaxTurnDeg = MARITIME_CORNER_SMOOTH_MAX_TURN_DEG,
    offshoreHoldingMaxTurnDeg = MARITIME_OFFSHORE_HOLDING_MAX_TURN_DEG,
    cornerSmoothMinLegM = MARITIME_CORNER_SMOOTH_MIN_LEG_M,
    observedContinuityMaxDistM = OBSERVED_HARBOUR_CONTINUITY_MAX_DIST_M,
    minSubvertices = MARITIME_CURVE_MIN_SUBVERTICES,
    maxSubvertices = MARITIME_CURVE_MAX_SUBVERTICES,
  } = {},
) {
  if (!Array.isArray(points) || points.length < 3) {
    return {
      points: Array.isArray(points) ? points : [],
      smoothedTurnCount: 0,
      landSafeFallbackCount: 0,
    };
  }
  const n = points.length;
  const uLons = new Array(n);
  uLons[0] = wrapLon180(points[0].lon);
  for (let i = 1; i < n; i += 1) {
    uLons[i] = uLons[i - 1] + shortestDeltaLon(uLons[i - 1], points[i].lon);
  }
  const segBearings = new Array(n - 1);
  const segDists = new Array(n - 1);
  for (let i = 0; i < n - 1; i += 1) {
    const d = haversineMeters(
      points[i].lat,
      points[i].lon,
      points[i + 1].lat,
      points[i + 1].lon,
    );
    segDists[i] = d;
    segBearings[i] = d >= 5 ? initialBearingDeg(points[i], points[i + 1]) : NaN;
  }
  const cornerDefl = new Array(n).fill(0);
  for (let i = 1; i < n - 1; i += 1) {
    if (
      Number.isFinite(segBearings[i - 1]) &&
      Number.isFinite(segBearings[i])
    ) {
      cornerDefl[i] = angleDiffDeg(segBearings[i - 1], segBearings[i]);
    }
  }

  const out = [points[0]];
  let smoothedTurnCount = 0;
  let landSafeFallbackCount = 0;

  for (let i = 0; i < n - 1; i += 1) {
    const p1 = points[i];
    const p2 = points[i + 1];
    const turnA = i > 0 ? cornerDefl[i] : 0;
    const turnB = i + 1 < n - 1 ? cornerDefl[i + 1] : 0;
    const segTurn = Math.max(turnA, turnB);
    const isHarbourCornerSTurn =
      segDists[i] > cornerSmoothMinLegM &&
      segTurn >= cornerSmoothMinTurnDeg &&
      segTurn <= cornerSmoothMaxTurnDeg;
    const isWideOffshoreHoldingTurn =
      segDists[i] > cornerSmoothMinLegM &&
      segTurn > cornerSmoothMaxTurnDeg &&
      segTurn <= offshoreHoldingMaxTurnDeg &&
      !findLandCrossing(p1, p2, dataset);
    const shouldSmooth =
      (isHarbourCornerSTurn ||
        isWideOffshoreHoldingTurn ||
        (segTurn >= minTurnDeg && segTurn <= cornerSmoothMaxTurnDeg)) &&
      segDists[i] >= 25;
    if (shouldSmooth) {
      const subCount = Math.max(
        minSubvertices,
        Math.min(maxSubvertices, Math.ceil(segTurn / 8) + 4),
      );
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
        i > 0 ? (points[i - 1].lat - lat0) * METERS_PER_DEG_LAT : 2 * y1 - y2;
      const x3 = i + 2 < n ? (uLons[i + 2] - uLon0) * mPerDegLon : 2 * x2 - x1;
      const y3 =
        i + 2 < n
          ? (points[i + 2].lat - lat0) * METERS_PER_DEG_LAT
          : 2 * y2 - y1;

      const t1 = Number.isFinite(p1.t) ? p1.t : 0;
      const t2 = Number.isFinite(p2.t) ? p2.t : t1;

      const candidates = [];
      const isFinalSternSegment = i === n - 2;
      if (isFinalSternSegment && segDists[i] > 1) {
        // Phase 3B.3.1 (1A): Clamp final stern-approach spline tangents to
        // <= 0.28 * lastSegmentMeters so slow 4.8 kt channel turns (`ICS TENACIOUS`)
        // join the stern smoothly without wide J-hooks.
        const maxTan = segDists[i] * 0.28;
        const dxChord = x2 - x1;
        const dyChord = y2 - y1;
        const chordLen = Math.max(1e-6, Math.hypot(dxChord, dyChord));
        const uxC = dxChord / chordLen;
        const uyC = dyChord / chordLen;
        let m0x = x2 - x0;
        let m0y = y2 - y0;
        const m0Len = Math.hypot(m0x, m0y);
        if (m0Len > 1e-6) {
          const scale0 = Math.min(maxTan, m0Len * 0.28) / m0Len;
          m0x *= scale0;
          m0y *= scale0;
        } else {
          m0x = uxC * maxTan;
          m0y = uyC * maxTan;
        }
        const m1x = uxC * maxTan;
        const m1y = uyC * maxTan;
        for (let k = 1; k < subCount; k += 1) {
          const u = k / subCount;
          const u2 = u * u;
          const u3 = u2 * u;
          const h00 = 2 * u3 - 3 * u2 + 1;
          const h10 = u3 - 2 * u2 + u;
          const h01 = -2 * u3 + 3 * u2;
          const h11 = u3 - u2;
          const hx = h00 * x1 + h10 * m0x + h01 * x2 + h11 * m1x;
          const hy = h00 * y1 + h10 * m0y + h01 * y2 + h11 * m1y;
          candidates.push({
            t: Math.round((t1 + (t2 - t1) * u) * 10) / 10,
            lat: Math.round((lat0 + hy / METERS_PER_DEG_LAT) * 1e6) / 1e6,
            lon: Math.round(wrapLon180(uLon0 + hx / mPerDegLon) * 1e6) / 1e6,
            altMeters: 0,
            source: 'maritime_damped_stern_hermite',
          });
        }
      } else {
        for (let k = 1; k < subCount; k += 1) {
          const u = k / subCount;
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
          candidates.push({
            t: Math.round((t1 + (t2 - t1) * u) * 10) / 10,
            lat: Math.round((lat0 + xy.y / METERS_PER_DEG_LAT) * 1e6) / 1e6,
            lon: Math.round(wrapLon180(uLon0 + xy.x / mPerDegLon) * 1e6) / 1e6,
            altMeters: 0,
            source: 'maritime_catmull_rom',
          });
        }
      }

      // Enforce coastal land-mask check on non-harbour segments; for observed
      // narrow-harbour legs <= 6 km where straight chord itself was preserved by
      // Observed-AIS Harbour Continuity, allow corner smoothing unless it crosses
      // land when the straight chord did NOT cross land.
      const chordCrossesLand = Boolean(findLandCrossing(p1, p2, dataset));
      const enforceLandCheck =
        segDists[i] > observedContinuityMaxDistM || !chordCrossesLand;
      let touchesLand = false;
      if (enforceLandCheck) {
        let prevC = p1;
        for (let k = 0; k < candidates.length; k += 1) {
          const curC = candidates[k];
          if (findLandCrossing(prevC, curC, dataset)) {
            touchesLand = true;
            break;
          }
          prevC = curC;
        }
        if (!touchesLand && findLandCrossing(prevC, p2, dataset)) {
          touchesLand = true;
        }
      }

      if (!touchesLand) {
        for (let k = 0; k < candidates.length; k += 1) {
          out.push(candidates[k]);
        }
        smoothedTurnCount += 1;
      } else {
        landSafeFallbackCount += 1;
      }
    }
    out.push(p2);
  }

  return {
    points: out,
    smoothedTurnCount,
    landSafeFallbackCount,
  };
}

/**
 * Transform chronological AIS vessel points into water-respecting curved wakes:
 *  - Phase 3B.4.1 (3A) Teleport & Overland Jump Split: breaks wake polylines
 *    across any `> 55 kt` implied inter-fix teleport OR overland chord jump
 *    (`isOverlandPoint`) so cyan wakes never slice across desert mountains.
 *  - Stage 3.1 Gate 1B Observed-AIS Harbour Continuity Law: NEVER drop, split,
 *    or land-clip consecutive observed AIS transponder fixes spaced `<= 6 km`
 *    apart inside narrow bays, river mouths, or channels (`GRAND WINNER 2`,
 *    `THERESA MICRONESIA`, `ICS TENACIOUS`, `EAGLE HANOVER`, `GASCHEM ODYSSEY`).
 *  - Strictly on `> 6 km` sparse reception gaps, invoke the coastal land-mask &
 *    water-safe fairway router (including Curtis Island / Gladstone fairways)
 *    and keep wakes continuously connected (solid `OBSERVED` for normal intervals,
 *    dashed `ESTIMATED_CHANNEL` for genuine long blackouts `> 25 min` or `> 10 km`,
 *    splitting ONLY when `dt > 12h` or no water detour exists within `3.2x` chord).
 *  - Applies AIS GPS stair-step denoiser + Centripetal Catmull-Rom smoothing on
 *    harbour S-turns (`15°..115°`) and wide offshore holding turns (`<= 155°`,
 *    `MARI JONE`) + `<= 2 km` geodesic chord subdivision so zoomed-out ocean
 *    wakes never sag below Earth's curved depth buffer.
 */
export function buildMaritimeWakeSegments(
  points = [],
  {
    dataset = loadMaritimeFairwaysData(),
    minDistM = OBSERVED_HARBOUR_CONTINUITY_MAX_DIST_M,
    observedContinuityMaxDistM = null,
    dashedBlackoutMinSec = MARITIME_DASHED_BLACKOUT_MIN_SEC,
    dashedBlackoutMinDistM = MARITIME_DASHED_BLACKOUT_MIN_DIST_M,
    maxGapSplitSec = MARITIME_SPLIT_MAX_GAP_SEC,
    maxTeleportSpeedKt = MARITIME_TELEPORT_SPLIT_MAX_KT,
    isOverlandPoint = null,
    maxDetourRatio = MARITIME_MAX_DETOUR_RATIO,
    smoothCurves = true,
    densifyChords = true,
    maxGeodesicChordM = MARITIME_GEODESIC_MAX_CHORD_M,
  } = {},
) {
  const effectiveLandCheckMinDistM =
    observedContinuityMaxDistM !== null &&
    observedContinuityMaxDistM !== undefined &&
    Number.isFinite(Number(observedContinuityMaxDistM)) &&
    Number(observedContinuityMaxDistM) >= 0
      ? Number(observedContinuityMaxDistM)
      : Math.max(0, Number(minDistM) || 0);
  const effectiveTeleportMaxKt =
    Number.isFinite(Number(maxTeleportSpeedKt)) &&
    Number(maxTeleportSpeedKt) > 0
      ? Number(maxTeleportSpeedKt)
      : MARITIME_TELEPORT_SPLIT_MAX_KT;
  const checkOverland =
    typeof isOverlandPoint === 'function' ? isOverlandPoint : null;
  const chordCrossesDeepOverland = (a, b) => {
    if (!checkOverland || !a || !b) return false;
    if (checkOverland(a.lat, a.lon) || checkOverland(b.lat, b.lon)) return true;
    if (Math.abs(a.lon - b.lon) > 120) return false;
    for (const frac of [0.25, 0.5, 0.75]) {
      const sLat = a.lat + (b.lat - a.lat) * frac;
      const sLon = a.lon + (b.lon - a.lon) * frac;
      if (checkOverland(sLat, sLon)) return true;
    }
    return false;
  };
  const sorted = Array.isArray(points)
    ? [...points]
        .filter((p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon))
        .sort((a, b) => (a.t || 0) - (b.t || 0))
    : [];

  if (sorted.length < 2) {
    const cleanSingle =
      sorted.length === 1 &&
      !(checkOverland && checkOverland(sorted[0].lat, sorted[0].lon))
        ? sorted
        : [];
    return {
      segments:
        cleanSingle.length === 1
          ? [{ kind: 'OBSERVED', points: cleanSingle }]
          : [],
      points: cleanSingle,
      landCrossingsSuppressed: 0,
      harbourObservedContinuityCount: 0,
      midpointLandChecksTriggered: 0,
      fairwayGuidedCount: 0,
      estimatedChannelCount: 0,
      smoothedTurnCount: 0,
      landSafeFallbackCount: 0,
      geodesicSubdividedCount: 0,
      splitCount: 0,
      teleportSplitCount: 0,
      overlandTeleportSplitCount: 0,
      crossedPolygons: [],
    };
  }

  const rawSegments = [];
  let currentObserved =
    checkOverland && checkOverland(sorted[0].lat, sorted[0].lon)
      ? []
      : [sorted[0]];
  let landCrossingsSuppressed = 0;
  let harbourObservedContinuityCount = 0;
  let midpointLandChecksTriggered = 0;
  let fairwayGuidedCount = 0;
  let estimatedChannelCount = 0;
  let splitCount = 0;
  let teleportSplitCount = 0;
  let overlandTeleportSplitCount = 0;
  const crossedPolygons = [];

  const flushObserved = () => {
    if (currentObserved.length >= 2) {
      rawSegments.push({ kind: 'OBSERVED', points: currentObserved });
    }
    currentObserved = [];
  };

  for (let i = 1; i < sorted.length; i += 1) {
    const prev = sorted[i - 1];
    const next = sorted[i];
    if (checkOverland && checkOverland(next.lat, next.lon)) {
      flushObserved();
      splitCount += 1;
      overlandTeleportSplitCount += 1;
      continue;
    }
    if (currentObserved.length === 0) {
      currentObserved = [next];
      continue;
    }
    const anchor = currentObserved[currentObserved.length - 1];
    const dtSec = Math.max(0, (next.t || 0) - (anchor.t || 0));
    const distM = haversineMeters(anchor.lat, anchor.lon, next.lat, next.lon);

    if (dtSec > maxGapSplitSec) {
      flushObserved();
      splitCount += 1;
      currentObserved = [next];
      continue;
    }

    // Phase 3B.4.1 (3A) — Implied inter-fix teleport speed gate (> 55 kt) &
    // deep-overland mountain/desert chord jump gate: split cleanly instead of
    // slicing cyan wakes across desert/mountain terrain.
    const impliedKt =
      dtSec > 0
        ? (distM / dtSec) * 1.94384449244
        : distM > 5_000
          ? Infinity
          : 0;
    if (impliedKt > effectiveTeleportMaxKt && distM > 2_000) {
      flushObserved();
      splitCount += 1;
      teleportSplitCount += 1;
      currentObserved = [next];
      continue;
    }
    if (chordCrossesDeepOverland(anchor, next)) {
      flushObserved();
      splitCount += 1;
      overlandTeleportSplitCount += 1;
      currentObserved = [next];
      continue;
    }

    // Stage 3.1 Gate 1B + Phase 3B.1 Midpoint Land-Mask Guard:
    // Keep consecutive observed AIS fixes <= 1.5 km untouched; across
    // 1.5..6 km coastal chords, apply a midpoint land-mask check so wakes
    // route around thin spits like Sorrento (Mornington Peninsula) while
    // open-water narrow-harbour legs (midpoint in water) stay continuous.
    let midLandCrossed = null;
    if (distM <= effectiveLandCheckMinDistM) {
      if (distM >= 1_500) {
        midLandCrossed = findMidpointLandCrossing(anchor, next, dataset);
      }
      if (!midLandCrossed) {
        harbourObservedContinuityCount += 1;
        currentObserved.push(next);
        continue;
      }
      midpointLandChecksTriggered += 1;
    }

    // Test coastal land-mask & route through water-safe fairways as ONE
    // continuous connected wake.
    const crossed = midLandCrossed || findLandCrossing(anchor, next, dataset);
    if (!crossed) {
      currentObserved.push(next);
      continue;
    }

    landCrossingsSuppressed += 1;
    if (crossed.id && !crossedPolygons.includes(crossed.id)) {
      crossedPolygons.push(crossed.id);
    }

    const routed = routeWaterFairway(anchor, next, {
      dataset,
      maxDetourRatio: midLandCrossed
        ? Math.max(maxDetourRatio, 6.5)
        : maxDetourRatio,
    });

    const isLongBlackout =
      dtSec > dashedBlackoutMinSec || distM > dashedBlackoutMinDistM;

    if (routed && routed.waypoints.length > 0 && !isLongBlackout) {
      // Normal sparse interval (6 km < dist <= 10 km, dt <= 25 min): guide
      // continuously around headland inside ONE connected solid OBSERVED wake
      const totalSteps = routed.waypoints.length + 1;
      for (let w = 0; w < routed.waypoints.length; w += 1) {
        const wp = routed.waypoints[w];
        const frac = (w + 1) / totalSteps;
        const interpT = Math.round((anchor.t || 0) + dtSec * frac);
        currentObserved.push({
          t: interpT,
          lat: wp.lat,
          lon: wp.lon,
          altMeters: 0,
          fairwayGuided: true,
          nodeId: wp.nodeId,
          source: 'maritime_fairway_solid',
        });
      }
      currentObserved.push(next);
      fairwayGuidedCount += 1;
      continue;
    }

    flushObserved();

    if (routed && routed.waypoints.length > 0) {
      // Genuine long AIS blackout (dt > 25 min OR dist > 10 km) -> connected dashed ESTIMATED_CHANNEL
      const estPoints = [anchor];
      const totalSteps = routed.waypoints.length + 1;
      for (let w = 0; w < routed.waypoints.length; w += 1) {
        const wp = routed.waypoints[w];
        const frac = (w + 1) / totalSteps;
        const interpT = Math.round((anchor.t || 0) + dtSec * frac);
        estPoints.push({
          t: interpT,
          lat: wp.lat,
          lon: wp.lon,
          altMeters: 0,
          estimatedChannel: true,
          nodeId: wp.nodeId,
          source: 'maritime_fairway_router',
        });
      }
      estPoints.push(next);
      rawSegments.push({
        kind: 'ESTIMATED_CHANNEL',
        crossedPolygon: crossed.id,
        nodeIds: routed.nodeIds,
        detourRatio: routed.detourRatio,
        points: estPoints,
      });
      estimatedChannelCount += 1;
    } else {
      splitCount += 1;
    }

    currentObserved = [next];
  }

  flushObserved();

  // Stage 3.0.9 AIS GPS stair-step denoiser (`>= 5` points, turn < 18°, XTE < 180 m,
  // water-verified) -> Stage 3.1 Catmull-Rom corner smoothing -> <= 2 km geodesic chords.
  let denoisedJitterCount = 0;
  let denoiseLandSafeSkippedCount = 0;
  let smoothedTurnCount = 0;
  let landSafeFallbackCount = 0;
  let geodesicSubdividedCount = 0;
  const segments = rawSegments.map((seg) => {
    if (!Array.isArray(seg.points) || seg.points.length < 2) {
      return seg;
    }
    let workPoints = seg.points;
    if (
      seg.kind === 'OBSERVED' &&
      workPoints.length >= MARITIME_JITTER_MIN_POINTS
    ) {
      const dn = denoiseVesselTrackJitter(workPoints, { dataset });
      workPoints = dn.points;
      denoisedJitterCount += dn.denoisedCount;
      denoiseLandSafeSkippedCount += dn.landSafeSkippedCount;
    }
    if (smoothCurves && workPoints.length >= 3) {
      const sm = smoothWaterSafeMaritimeSegment(workPoints, {
        dataset,
        observedContinuityMaxDistM: effectiveLandCheckMinDistM,
      });
      smoothedTurnCount += sm.smoothedTurnCount;
      landSafeFallbackCount += sm.landSafeFallbackCount;
      workPoints = sm.points;
    }
    if (densifyChords && workPoints.length >= 2) {
      const beforeLen = workPoints.length;
      workPoints = densifyGeodesicWakeChords(workPoints, {
        maxStepM: maxGeodesicChordM,
      });
      if (workPoints.length > beforeLen) {
        geodesicSubdividedCount += workPoints.length - beforeLen;
      }
    }
    return workPoints === seg.points ? seg : { ...seg, points: workPoints };
  });

  // Flatten segments while keeping unique vertex sequence for backward-compatible callers
  const flattened = [];
  for (const seg of segments) {
    for (const pt of seg.points) {
      const last = flattened[flattened.length - 1];
      if (
        last &&
        last.lat === pt.lat &&
        last.lon === pt.lon &&
        last.t === pt.t
      ) {
        continue;
      }
      flattened.push(pt);
    }
  }

  return {
    segments,
    points: flattened.length >= 2 ? flattened : sorted,
    landCrossingsSuppressed,
    harbourObservedContinuityCount,
    midpointLandChecksTriggered,
    fairwayGuidedCount,
    estimatedChannelCount,
    denoisedJitterCount,
    denoiseLandSafeSkippedCount,
    smoothedTurnCount,
    landSafeFallbackCount,
    geodesicSubdividedCount,
    splitCount,
    teleportSplitCount,
    overlandTeleportSplitCount,
    crossedPolygons,
  };
}

/**
 * Determine whether an actively underway vessel qualifies for a `<SHIP> DEP`
 * departure banner:
 *  - Vessel must be actively underway (`currentSpeedKt > 2.0`).
 *  - Earliest recent (`<= 12h` prior to latest fix) wake point must have
 *    started slow/stationary (`<= 2.0 kt`) within `3 km` of a port/coastline.
 *  - Open-water vessels (`YUAN HE WAN` at `11.9 kt` in Bass Strait) fail this
 *    gate -> render at most a subtle `5px` start dot with NO `DEP` text banner.
 */
export function evaluateVesselDepBanner(
  points = [],
  {
    currentSpeedKt = null,
    isAnchored = false,
    isAton = false,
    dataset = loadMaritimeFairwaysData(),
  } = {},
) {
  if (isAnchored || isAton) {
    return {
      showDepBanner: false,
      omitDepBanner: true,
      reason: isAton ? 'aton' : 'anchored',
      startCoastDistanceM: null,
    };
  }
  const list = Array.isArray(points) ? points : [];
  if (list.length < 2) {
    return {
      showDepBanner: false,
      omitDepBanner: true,
      reason: 'insufficient_points',
      startCoastDistanceM: null,
    };
  }
  const latest = list[list.length - 1];
  const earliest = list[0];
  const effSpeed =
    currentSpeedKt !== null && Number.isFinite(Number(currentSpeedKt))
      ? Number(currentSpeedKt)
      : Number.isFinite(latest?.speed)
        ? latest.speed
        : null;
  if (effSpeed === null || effSpeed <= DEP_UNDERWAY_MIN_SPEED_KT) {
    return {
      showDepBanner: false,
      omitDepBanner: true,
      reason: 'not_underway',
      startCoastDistanceM: null,
    };
  }
  const spanSec = Math.max(0, (latest?.t || 0) - (earliest?.t || 0));
  if (spanSec > DEP_RECENT_WINDOW_SEC) {
    return {
      showDepBanner: false,
      omitDepBanner: true,
      reason: 'earliest_older_than_12h',
      startCoastDistanceM: null,
    };
  }
  const startSpeed = Number.isFinite(earliest?.speed) ? earliest.speed : null;
  if (startSpeed === null || startSpeed > DEP_ORIGIN_MAX_SPEED_KT) {
    return {
      showDepBanner: false,
      omitDepBanner: true,
      reason: 'started_underway_open_water',
      startCoastDistanceM: distanceToCoastOrPortMeters(
        earliest.lat,
        earliest.lon,
        dataset,
      ),
    };
  }
  const startCoastDistanceM = distanceToCoastOrPortMeters(
    earliest.lat,
    earliest.lon,
    dataset,
  );
  if (startCoastDistanceM > DEP_COAST_MAX_DISTANCE_M) {
    return {
      showDepBanner: false,
      omitDepBanner: true,
      reason: 'far_from_port_or_coast',
      startCoastDistanceM,
    };
  }
  return {
    showDepBanner: true,
    omitDepBanner: false,
    reason: 'verified_port_departure',
    startCoastDistanceM,
  };
}
