/**
 * Stage 3.0.1 — Stateless 532-Cell Critical Infrastructure Index Builder
 * (Polyline Segment Intersection + ±1.5° Coastal Shaking/Tsunami Buffer).
 *
 * Scans O.L.I.V.'s bundled geospatial critical infrastructure datasets under
 * `src/data/local_data/` (`telegeography_submarine_cables`, `dams`,
 * `datacenters`, and `osm_military_names`) across every active `5° × 5°`
 * tectonic cell in `server/oliv/ophis/data/csep532_live_seed.json`:
 *   - Submarine cables: exact polyline segment-to-cell bounding intersection
 *     (antimeridian-safe Liang-Barsky clip) across every `5° × 5°` cell
 *     traversed by a cable segment (not just raw vertices).
 *   - Dams, data centers, and military installations: `5° × 5°` cell plus a
 *     `±1.5°` coastal shaking/tsunami impact buffer (`±4.0°` from cell center,
 *     labeled `Cell + Coastal Zone`).
 *
 * Emits a compact Git-tracked lookup index (`server/oliv/ophis/data/csep532_infra_index.json`)
 * keeping all 4 files under `server/oliv/ophis/data/` strictly `< 600 KB` combined.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, '../../..');
const CSEP_SEED_PATH = path.join(
  REPO_ROOT,
  'server/oliv/ophis/data/csep532_live_seed.json',
);
const OUTPUT_PATH = path.join(
  REPO_ROOT,
  'server/oliv/ophis/data/csep532_infra_index.json',
);

const CELL_DEG = 5;
const HALF_CELL_DEG = CELL_DEG / 2; // 2.5°
const COASTAL_BUFFER_DEG = 1.5; // ±1.5° coastal shaking / tsunami zone
const BUFFERED_HALF_SPAN = HALF_CELL_DEG + COASTAL_BUFFER_DEG; // 4.0°
const N_LAT = Math.ceil(180 / CELL_DEG); // 36
const N_LON = Math.ceil(360 / CELL_DEG); // 72

function normalizeLon(lon) {
  let v = ((((lon + 180) % 360) + 360) % 360) - 180;
  if (v === -180 && lon > 0) v = 180;
  return v;
}

function wrappedLonDelta(a, b) {
  let d = Math.abs(normalizeLon(a) - normalizeLon(b));
  if (d > 180) d = 360 - d;
  return d;
}

/**
 * Exact Liang-Barsky 2D segment-vs-AABB intersection check.
 */
function segmentIntersectsBox(x0, y0, x1, y1, minX, maxX, minY, maxY) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  let t0 = 0;
  let t1 = 1;
  const clip = (p, q) => {
    if (p === 0) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  return (
    clip(-dx, x0 - minX) &&
    clip(dx, maxX - x0) &&
    clip(-dy, y0 - minY) &&
    clip(dy, maxY - y0)
  );
}

/**
 * Split a geographic segment across the ±180° antimeridian if it wraps around
 * the date line (`|lon1 - lon0| > 180`), returning 1 or 2 monotonic segments.
 */
function splitAntimeridianSegment(lon0, lat0, lon1, lat1) {
  const a = normalizeLon(lon0);
  const b = normalizeLon(lon1);
  const diff = b - a;
  if (Math.abs(diff) <= 180) {
    return [[a, lat0, b, lat1]];
  }
  // Unwrap across ±180°
  const bUnwrapped = diff > 180 ? b - 360 : b + 360;
  const edge = bUnwrapped > 180 ? 180 : -180;
  const frac = (edge - a) / (bUnwrapped - a);
  const latMid = lat0 + frac * (lat1 - lat0);
  const oppositeEdge = -edge;
  return [
    [a, lat0, edge, latMid],
    [oppositeEdge, latMid, b, lat1],
  ];
}

function extractRepresentativePoint(geom) {
  if (!geom || !geom.coordinates) return null;
  const t = geom.type;
  if (t === 'Point') {
    const [lon, lat] = geom.coordinates;
    return Number.isFinite(lat) && Number.isFinite(lon) ? [lat, lon] : null;
  }
  if (t === 'Polygon' && Array.isArray(geom.coordinates[0]?.[0])) {
    const [lon, lat] = geom.coordinates[0][0];
    return Number.isFinite(lat) && Number.isFinite(lon) ? [lat, lon] : null;
  }
  if (t === 'MultiPolygon' && Array.isArray(geom.coordinates[0]?.[0]?.[0])) {
    const [lon, lat] = geom.coordinates[0][0][0];
    return Number.isFinite(lat) && Number.isFinite(lon) ? [lat, lon] : null;
  }
  if (t === 'LineString' && Array.isArray(geom.coordinates[0])) {
    const [lon, lat] = geom.coordinates[0];
    return Number.isFinite(lat) && Number.isFinite(lon) ? [lat, lon] : null;
  }
  return null;
}

function buildIndex() {
  const seed = JSON.parse(fs.readFileSync(CSEP_SEED_PATH, 'utf8'));
  const activeCells = [];
  const buckets = new Map();
  // Spatial lookup: latBin -> array of active cell descriptors for fast ±4.0° buffer match
  const byLatBin = Array.from({ length: N_LAT }, () => []);

  for (const tup of seed.seismic.cells) {
    const cellKey = Number(tup[0]);
    const lat = Number(tup[1]);
    const lon = Number(tup[2]);
    const latBin = Math.max(
      0,
      Math.min(N_LAT - 1, Math.floor((lat + 90) / CELL_DEG)),
    );
    const cell = {
      cellKey,
      lat,
      lon,
      latMin: lat - HALF_CELL_DEG,
      latMax: lat + HALF_CELL_DEG,
      lonMin: lon - HALF_CELL_DEG,
      lonMax: lon + HALF_CELL_DEG,
      latBin,
    };
    activeCells.push(cell);
    byLatBin[latBin].push(cell);
    buckets.set(cellKey, {
      cables: new Set(),
      dams: 0,
      datacenters: 0,
      military: 0,
      samples: [],
    });
  }

  const pushSample = (bucket, tag) => {
    if (bucket.samples.length < 3 && tag && !bucket.samples.includes(tag)) {
      bucket.samples.push(tag);
    }
  };

  // Helper: find all active cells within ±4.0° (5°×5° cell + ±1.5° coastal shaking/tsunami buffer)
  const forEachBufferedCell = (lat, lon, fn) => {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    const minBin = Math.max(
      0,
      Math.floor((lat - BUFFERED_HALF_SPAN + 90) / CELL_DEG),
    );
    const maxBin = Math.min(
      N_LAT - 1,
      Math.floor((lat + BUFFERED_HALF_SPAN + 90) / CELL_DEG),
    );
    for (let bin = minBin; bin <= maxBin; bin += 1) {
      const candidates = byLatBin[bin];
      for (let i = 0; i < candidates.length; i += 1) {
        const cell = candidates[i];
        if (
          Math.abs(lat - cell.lat) <= BUFFERED_HALF_SPAN &&
          wrappedLonDelta(lon, cell.lon) <= BUFFERED_HALF_SPAN
        ) {
          fn(buckets.get(cell.cellKey));
        }
      }
    }
  };

  // 1. Submarine Cables (TeleGeography MultiLineString — exact polyline segment-vs-5°×5° box clip)
  const cablePath = path.join(
    REPO_ROOT,
    'src/data/local_data/telegeography_submarine_cables/cable-geo.json',
  );
  let totalCablesParsed = 0;
  if (fs.existsSync(cablePath)) {
    const fc = JSON.parse(fs.readFileSync(cablePath, 'utf8'));
    for (const f of fc.features || []) {
      totalCablesParsed += 1;
      const cableId = String(
        f.properties?.id || f.properties?.name || totalCablesParsed,
      );
      const cableName = String(f.properties?.name || '').trim();
      const geom = f.geometry;
      if (!geom) continue;
      const lines =
        geom.type === 'MultiLineString'
          ? geom.coordinates
          : geom.type === 'LineString'
            ? [geom.coordinates]
            : [];
      for (const line of lines) {
        if (!Array.isArray(line) || line.length === 0) continue;
        // Single-point line guard + full consecutive segment clipping
        const segCount = Math.max(1, line.length - 1);
        for (let i = 0; i < segCount; i += 1) {
          const p0 = line[i];
          const p1 = line[Math.min(i + 1, line.length - 1)];
          if (
            !Array.isArray(p0) ||
            p0.length < 2 ||
            !Array.isArray(p1) ||
            p1.length < 2
          ) {
            continue;
          }
          const lon0 = Number(p0[0]);
          const lat0 = Number(p0[1]);
          const lon1 = Number(p1[0]);
          const lat1 = Number(p1[1]);
          if (
            !Number.isFinite(lon0) ||
            !Number.isFinite(lat0) ||
            !Number.isFinite(lon1) ||
            !Number.isFinite(lat1)
          ) {
            continue;
          }
          const subSegs = splitAntimeridianSegment(lon0, lat0, lon1, lat1);
          for (const [x0, y0, x1, y1] of subSegs) {
            const segLatMin = Math.min(y0, y1);
            const segLatMax = Math.max(y0, y1);
            const segLonMin = Math.min(x0, x1);
            const segLonMax = Math.max(x0, x1);
            const bMin = Math.max(0, Math.floor((segLatMin + 90) / CELL_DEG));
            const bMax = Math.min(
              N_LAT - 1,
              Math.floor((segLatMax + 90) / CELL_DEG),
            );
            for (let bin = bMin; bin <= bMax; bin += 1) {
              const candidates = byLatBin[bin];
              for (let c = 0; c < candidates.length; c += 1) {
                const cell = candidates[c];
                if (
                  cell.lonMax < segLonMin ||
                  cell.lonMin > segLonMax ||
                  cell.latMax < segLatMin ||
                  cell.latMin > segLatMax
                ) {
                  continue;
                }
                if (
                  segmentIntersectsBox(
                    x0,
                    y0,
                    x1,
                    y1,
                    cell.lonMin,
                    cell.lonMax,
                    cell.latMin,
                    cell.latMax,
                  )
                ) {
                  const b = buckets.get(cell.cellKey);
                  if (b && !b.cables.has(cableId)) {
                    b.cables.add(cableId);
                    if (cableName) {
                      pushSample(b, `Cable:${cableName.slice(0, 26)}`);
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }

  // 2. Dams (GeoJSONL — 5°×5° cell + ±1.5° coastal shaking/tsunami buffer)
  const damsPath = path.join(
    REPO_ROOT,
    'src/data/local_data/dams/dams.geojsonl',
  );
  let totalDamsParsed = 0;
  if (fs.existsSync(damsPath)) {
    const lines = fs.readFileSync(damsPath, 'utf8').split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i].trim();
      if (!line) continue;
      try {
        const f = JSON.parse(line);
        totalDamsParsed += 1;
        const pt = extractRepresentativePoint(f.geometry);
        if (!pt) continue;
        const nm = String(f.properties?.name || '').trim();
        forEachBufferedCell(pt[0], pt[1], (b) => {
          b.dams += 1;
          if (nm) pushSample(b, `Dam:${nm.slice(0, 24)}`);
        });
      } catch {
        /* ignore malformed line */
      }
    }
  }

  // 3. Data Centers (GeoJSONL — 5°×5° cell + ±1.5° coastal buffer)
  const dcPath = path.join(
    REPO_ROOT,
    'src/data/local_data/datacenters/datacenters.geojsonl',
  );
  let totalDatacentersParsed = 0;
  if (fs.existsSync(dcPath)) {
    const lines = fs.readFileSync(dcPath, 'utf8').split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i].trim();
      if (!line) continue;
      try {
        const f = JSON.parse(line);
        totalDatacentersParsed += 1;
        const pt = extractRepresentativePoint(f.geometry);
        if (!pt) continue;
        const nm = String(
          f.properties?.tags?.name || f.properties?.name || '',
        ).trim();
        forEachBufferedCell(pt[0], pt[1], (b) => {
          b.datacenters += 1;
          if (nm) pushSample(b, `DC:${nm.slice(0, 24)}`);
        });
      } catch {
        /* ignore malformed line */
      }
    }
  }

  // 4. Military Installations (`osm_military_names/names.json` — 5°×5° cell + ±1.5° coastal buffer)
  const milPath = path.join(
    REPO_ROOT,
    'src/data/local_data/osm_military_names/names.json',
  );
  let totalMilitaryParsed = 0;
  if (fs.existsSync(milPath)) {
    const parsed = JSON.parse(fs.readFileSync(milPath, 'utf8'));
    for (const row of parsed.records || []) {
      totalMilitaryParsed += 1;
      const lon = Number(row[2]);
      const lat = Number(row[3]);
      const nm = String(row[1] || '').trim();
      forEachBufferedCell(lat, lon, (b) => {
        b.military += 1;
        if (nm) pushSample(b, `Mil:${nm.slice(0, 24)}`);
      });
    }
  }

  // Compact object keyed by cellKey -> [submarineCables, dams, dataCenters, militarySites, samples]
  const byCell = {};
  let cellsWithInfra = 0;
  for (const [ck, b] of buckets.entries()) {
    const cCount = b.cables.size;
    if (cCount + b.dams + b.datacenters + b.military > 0) {
      cellsWithInfra += 1;
      byCell[String(ck)] = [
        cCount,
        b.dams,
        b.datacenters,
        b.military,
        b.samples,
      ];
    }
  }

  const out = {
    schemaVersion: 'oliv.stage301.csep532_infra_index.v2',
    generatedAt: new Date().toISOString(),
    cellDeg: CELL_DEG,
    bufferDeg: COASTAL_BUFFER_DEG,
    zoneLabel: 'Cell + Coastal Zone',
    cableIntersectionMode: 'POLYLINE_SEGMENT_AABB',
    activeCellsTotal: activeCells.length,
    cellsWithInfrastructure: cellsWithInfra,
    sourceTotals: {
      submarineCables: totalCablesParsed,
      dams: totalDamsParsed,
      dataCenters: totalDatacentersParsed,
      militarySites: totalMilitaryParsed,
    },
    tupleSchema: [
      'submarineCables',
      'dams',
      'dataCenters',
      'militarySites',
      'samples',
    ],
    byCell,
  };

  const json = JSON.stringify(out);
  fs.writeFileSync(OUTPUT_PATH, json, 'utf8');
  console.log(
    JSON.stringify(
      {
        outputPath: path.relative(REPO_ROOT, OUTPUT_PATH),
        bytes: Buffer.byteLength(json, 'utf8'),
        kb: Math.round((Buffer.byteLength(json, 'utf8') / 1024) * 100) / 100,
        activeCellsTotal: out.activeCellsTotal,
        cellsWithInfrastructure: cellsWithInfra,
        sourceTotals: out.sourceTotals,
      },
      null,
      2,
    ),
  );
}

buildIndex();
