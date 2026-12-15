/**
 * Stage 3.0-RC1 — Stateless 532-Cell Critical Infrastructure Index Builder.
 *
 * Scans O.L.I.V.'s bundled geospatial critical infrastructure datasets under
 * `src/data/local_data/` (`telegeography_submarine_cables`, `dams`,
 * `datacenters`, and `osm_military_names`) and aggregates exact feature counts
 * + top representative names inside every active `5° × 5°` tectonic cell in
 * `server/oliv/ophis/data/csep532_live_seed.json`.
 *
 * Emits a compact Git-tracked lookup index (`server/oliv/ophis/data/csep532_infra_index.json`,
 * `< 40 KB`) so Cloud Run `/api/oliv/chronos/live-radar` evaluates in `< 10 ms`
 * cold start without re-parsing 7.6 MB of GeoJSON per cold container.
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
const N_LAT = Math.ceil(180 / CELL_DEG); // 36
const N_LON = Math.ceil(360 / CELL_DEG); // 72

function latLonToCellKey(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return -1;
  const latBin = Math.max(
    0,
    Math.min(N_LAT - 1, Math.floor((lat + 90) / CELL_DEG)),
  );
  const wrappedLon = (((lon + 180) % 360) + 360) % 360;
  const lonBin = Math.max(
    0,
    Math.min(N_LON - 1, Math.floor(wrappedLon / CELL_DEG)),
  );
  return latBin * N_LON + lonBin;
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
  const activeKeySet = new Set();
  const buckets = new Map();

  for (const tup of seed.seismic.cells) {
    const cellKey = Number(tup[0]);
    activeKeySet.add(cellKey);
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

  // 1. Submarine Cables (TeleGeography MultiLineString)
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
        if (!Array.isArray(line)) continue;
        for (let i = 0; i < line.length; i += 1) {
          const pt = line[i];
          if (!Array.isArray(pt) || pt.length < 2) continue;
          const ck = latLonToCellKey(pt[1], pt[0]);
          const b = buckets.get(ck);
          if (b && !b.cables.has(cableId)) {
            b.cables.add(cableId);
            if (cableName) pushSample(b, `Cable:${cableName.slice(0, 28)}`);
          }
        }
      }
    }
  }

  // 2. Dams (GeoJSONL)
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
        const b = buckets.get(latLonToCellKey(pt[0], pt[1]));
        if (b) {
          b.dams += 1;
          const nm = String(f.properties?.name || '').trim();
          if (nm) pushSample(b, `Dam:${nm.slice(0, 26)}`);
        }
      } catch {
        /* ignore malformed line */
      }
    }
  }

  // 3. Data Centers (GeoJSONL)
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
        const b = buckets.get(latLonToCellKey(pt[0], pt[1]));
        if (b) {
          b.datacenters += 1;
          const nm = String(
            f.properties?.tags?.name || f.properties?.name || '',
          ).trim();
          if (nm) pushSample(b, `DC:${nm.slice(0, 26)}`);
        }
      } catch {
        /* ignore malformed line */
      }
    }
  }

  // 4. Military Installations (`osm_military_names/names.json`)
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
      const b = buckets.get(latLonToCellKey(lat, lon));
      if (b) {
        b.military += 1;
        const nm = String(row[1] || '').trim();
        if (nm) pushSample(b, `Mil:${nm.slice(0, 26)}`);
      }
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
    schemaVersion: 'oliv.stage30.csep532_infra_index.v1',
    generatedAt: new Date().toISOString(),
    cellDeg: CELL_DEG,
    activeCellsTotal: activeKeySet.size,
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
