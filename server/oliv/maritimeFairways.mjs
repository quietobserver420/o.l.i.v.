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
export const LAND_CROSSING_MIN_GAP_SEC = 15 * 60; // 15 min
export const LAND_CROSSING_MIN_DIST_M = 1_500; // 1.5 km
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

/**
 * Transform chronological AIS vessel points into water-respecting segments:
 *  - Normal water-clear fixes form solid `OBSERVED` segments.
 *  - Any gap `dt > 12h` splits cleanly into separate `OBSERVED` segments.
 *  - Any chord with `dt > 15 min` OR `dist > 1.5 km` crossing a land-mask
 *    polygon suppresses the overland chord and either inserts a dashed
 *    `ESTIMATED_CHANNEL` water-fairway detour (`<= 3.2x` chord) or cleanly
 *    splits the polyline when no feasible water detour exists.
 */
export function buildMaritimeWakeSegments(
  points = [],
  {
    dataset = loadMaritimeFairwaysData(),
    minGapSec = LAND_CROSSING_MIN_GAP_SEC,
    minDistM = LAND_CROSSING_MIN_DIST_M,
    maxGapSplitSec = MARITIME_SPLIT_MAX_GAP_SEC,
    maxDetourRatio = MARITIME_MAX_DETOUR_RATIO,
  } = {},
) {
  const sorted = Array.isArray(points)
    ? [...points]
        .filter((p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon))
        .sort((a, b) => (a.t || 0) - (b.t || 0))
    : [];

  if (sorted.length < 2) {
    return {
      segments:
        sorted.length === 1 ? [{ kind: 'OBSERVED', points: sorted }] : [],
      points: sorted,
      landCrossingsSuppressed: 0,
      estimatedChannelCount: 0,
      splitCount: 0,
      crossedPolygons: [],
    };
  }

  const segments = [];
  let currentObserved = [sorted[0]];
  let landCrossingsSuppressed = 0;
  let estimatedChannelCount = 0;
  let splitCount = 0;
  const crossedPolygons = [];

  const flushObserved = () => {
    if (currentObserved.length >= 2) {
      segments.push({ kind: 'OBSERVED', points: currentObserved });
    }
    currentObserved = [];
  };

  for (let i = 1; i < sorted.length; i += 1) {
    const prev = sorted[i - 1];
    const next = sorted[i];
    const dtSec = Math.max(0, (next.t || 0) - (prev.t || 0));
    const distM = haversineMeters(prev.lat, prev.lon, next.lat, next.lon);

    if (dtSec > maxGapSplitSec) {
      flushObserved();
      splitCount += 1;
      currentObserved = [next];
      continue;
    }

    const shouldCheckLand = dtSec > minGapSec || distM > minDistM;
    const crossed = shouldCheckLand
      ? findLandCrossing(prev, next, dataset)
      : null;

    if (!crossed) {
      currentObserved.push(next);
      continue;
    }

    landCrossingsSuppressed += 1;
    if (crossed.id && !crossedPolygons.includes(crossed.id)) {
      crossedPolygons.push(crossed.id);
    }

    const routed = routeWaterFairway(prev, next, {
      dataset,
      maxDetourRatio,
    });

    flushObserved();

    if (routed && routed.waypoints.length > 0) {
      const estPoints = [prev];
      const totalSteps = routed.waypoints.length + 1;
      for (let w = 0; w < routed.waypoints.length; w += 1) {
        const wp = routed.waypoints[w];
        const frac = (w + 1) / totalSteps;
        const interpT = Math.round((prev.t || 0) + dtSec * frac);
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
      segments.push({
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
    estimatedChannelCount,
    splitCount,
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
