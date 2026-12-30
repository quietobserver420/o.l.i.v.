/**
 * Phase 3B.1 — Server Equal-Area H3 Planetary Spatial Grid & Australian /
 * Global Intraplate Critical-Infrastructure Index (`server/oliv/h3PlanetaryGrid.mjs`).
 *
 * Re-exports the exact pure-JS Equal-Area Icosahedral Hexagonal H3 grid from
 * `src/oliv/h3ClientGrid.mjs` so server (`omniProbeRoutes.mjs`, archive routes,
 * Colab delta watcher) and browser (`omniProbe.mjs`, `chronosStudio.js`,
 * `h3ArchiveLayer.mjs`) always produce 100% identical H3 Res 1..9 cell IDs.
 */

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CANONICAL_H3_REGEX,
  compassCardinal,
  computeGreatPyramidGeodesy,
  computeSolarMeridianOffset,
  decodeH3Cell,
  EARTH_RADIUS_KM,
  GREAT_PYRAMID_COORDS,
  H3_EDGE_LENGTH_KM,
  H3_ENGINE_ID,
  H3_HEX_AREA_KM2,
  H3_MAX_RES,
  H3_MIN_RES,
  h3KRing,
  h3ToBoundary,
  h3ToCenter,
  haversineKm,
  initialBearingDeg,
  isCanonicalH3Index,
  latLonToH3,
  resolveH3Pair,
  spatialJoinByH3,
} from '../../src/oliv/h3ClientGrid.mjs';

export {
  CANONICAL_H3_REGEX,
  compassCardinal,
  computeGreatPyramidGeodesy,
  computeSolarMeridianOffset,
  decodeH3Cell,
  EARTH_RADIUS_KM,
  GREAT_PYRAMID_COORDS,
  H3_EDGE_LENGTH_KM,
  H3_ENGINE_ID,
  H3_HEX_AREA_KM2,
  H3_MAX_RES,
  H3_MIN_RES,
  h3KRing,
  h3ToBoundary,
  h3ToCenter,
  haversineKm,
  initialBearingDeg,
  isCanonicalH3Index,
  latLonToH3,
  resolveH3Pair,
  spatialJoinByH3,
};

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
export const INTRAPLATE_INFRA_PATH = path.join(
  THIS_DIR,
  'archives',
  'h3_intraplate_infra_compact.json',
);

let cachedIntraplateIndex = null;

/**
 * Load and H3-index the Australian & global intraplate critical-infrastructure
 * supplement (`server/oliv/archives/h3_intraplate_infra_compact.json`).
 */
export function loadIntraplateInfraIndex({ forceReload = false } = {}) {
  if (cachedIntraplateIndex && !forceReload) {
    return cachedIntraplateIndex;
  }
  if (!existsSync(INTRAPLATE_INFRA_PATH)) {
    cachedIntraplateIndex = {
      schemaVersion: 'oliv.phase3b1.intraplate_infra.v1',
      nodes: [],
      byH3Res4: new Map(),
      byH3Res7: new Map(),
    };
    return cachedIntraplateIndex;
  }
  const raw = JSON.parse(readFileSync(INTRAPLATE_INFRA_PATH, 'utf8'));
  const byH3Res4 = new Map();
  const byH3Res7 = new Map();
  const nodes = (Array.isArray(raw.nodes) ? raw.nodes : [])
    .filter((n) => n && Number.isFinite(n.lat) && Number.isFinite(n.lon))
    .map((n) => {
      const h3Res4 = latLonToH3(n.lat, n.lon, 4);
      const h3Res7 = latLonToH3(n.lat, n.lon, 7);
      const enriched = {
        ...n,
        h3Res4,
        h3Res7,
      };
      if (!byH3Res4.has(h3Res4)) byH3Res4.set(h3Res4, []);
      byH3Res4.get(h3Res4).push(enriched);
      if (!byH3Res7.has(h3Res7)) byH3Res7.set(h3Res7, []);
      byH3Res7.get(h3Res7).push(enriched);
      return enriched;
    });
  cachedIntraplateIndex = {
    schemaVersion: raw.schemaVersion || 'oliv.phase3b1.intraplate_infra.v1',
    updatedAt: raw.updatedAt || null,
    nodes,
    byH3Res4,
    byH3Res7,
  };
  return cachedIntraplateIndex;
}

/**
 * Find the nearest critical-infrastructure node from the H3-indexed Australian
 * & global intraplate supplement.
 */
export function findNearestIntraplateInfra(
  lat,
  lon,
  { index = loadIntraplateInfraIndex(), maxDistanceKm = Infinity } = {},
) {
  const nodes = Array.isArray(index?.nodes) ? index.nodes : [];
  if (nodes.length === 0) return null;
  const join = spatialJoinByH3(lat, lon, nodes, {
    res: 4,
    kRing: 2,
    maxDistanceKm,
    limit: 5,
  });
  const best = join.matches[0];
  if (!best) return null;
  const rec = best.record;
  return {
    id: rec.id,
    name: rec.name,
    kind: rec.kind,
    region: rec.region || 'Intraplate',
    country: rec.country || '',
    lat: rec.lat,
    lon: rec.lon,
    h3Res4: rec.h3Res4,
    h3Res7: rec.h3Res7,
    distanceKm: best.distanceKm,
    bearingDeg: best.bearingDeg,
    cardinal: best.cardinal,
    exactH3Res4Match: best.exactCellMatch,
    ringH3Res4Match: best.ringMatch,
    source: 'h3_intraplate_infra_compact',
    notes: rec.notes || '',
    nearbyNodes: join.matches.slice(0, 5).map((m) => ({
      name: m.record.name,
      kind: m.record.kind,
      distanceKm: m.distanceKm,
      cardinal: m.cardinal,
    })),
  };
}
