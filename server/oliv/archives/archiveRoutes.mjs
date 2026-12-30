/**
 * Phase 3B.1 — Authenticated H3 Historical Archive Catalogs & Spec-Compliant
 * PMTiles v3 HTTP `206` Byte-Range Middleware (`server/oliv/archives/archiveRoutes.mjs`).
 *
 * Mounted at `/api/oliv/archives` inside `olivServerPlugin` (strictly behind
 * `cloudAuthGate.mjs` + `sameSiteGated`):
 *   - `GET /api/oliv/archives/catalogs` — returns Primary Antiquarian + 6
 *     Multi-Millennial H3-indexed catalogs with optional `?catalog=`,
 *     `?epistemic=`, `?h3Res4=`, `?lat=&lon=&radiusKm=` filters.
 *   - `GET /api/oliv/archives/nearest?lat=&lon=` — returns nearest H3 archive
 *     node, nearest intraplate critical infrastructure node, H3 Res-4/Res-7,
 *     and Great Pyramid geodetic resonance metrics.
 *   - `GET|HEAD /api/oliv/archives/pmtiles/:name` — streams genuine binary
 *     PMTiles v3 archives (`127-byte` `"PMTiles\x03"` header + Hilbert
 *     directories + tiles) honoring RFC 9110 `Range: bytes=start-end` with
 *     `HTTP 206 Partial Content`, `Accept-Ranges: bytes`, and `Content-Range`.
 */

import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sameSiteGated } from '../../providers/common/same-site.js';
import {
  isAuthGateEnabled,
  OLIV_CLOUD_AUTH_VERIFIED,
} from '../cloudAuthGate.mjs';
import {
  computeGreatPyramidGeodesy,
  findNearestIntraplateInfra,
  haversineKm,
  resolveH3Pair,
  spatialJoinByH3,
} from '../h3PlanetaryGrid.mjs';
import { parseHttpByteRange } from './pmtilesV3Codec.mjs';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, '..', '..', '..');
export const ARCHIVE_CATALOGS_PATH = path.join(
  THIS_DIR,
  'h3_reference_catalogs.json',
);
export const PUBLIC_OLIV_DIR = path.join(REPO_ROOT, 'public', 'oliv');

const SAFE_PMTILES_NAME_RE = /^[a-z0-9][a-z0-9._-]{0,80}\.pmtiles$/i;

let cachedCatalogDataset = null;

/**
 * Load the H3-indexed Primary Antiquarian & 6 Multi-Millennial reference catalogs.
 */
export function loadReferenceCatalogs({ forceReload = false } = {}) {
  if (cachedCatalogDataset && !forceReload) return cachedCatalogDataset;
  if (!existsSync(ARCHIVE_CATALOGS_PATH)) {
    cachedCatalogDataset = {
      schemaVersion: 'oliv.phase3b1.h3_reference_catalogs.v1',
      catalogCount: 0,
      nodeCount: 0,
      catalogs: [],
      nodes: [],
    };
    return cachedCatalogDataset;
  }
  cachedCatalogDataset = JSON.parse(
    readFileSync(ARCHIVE_CATALOGS_PATH, 'utf8'),
  );
  return cachedCatalogDataset;
}

function sendJson(res, statusCode, payload) {
  if (res.destroyed || res.writableEnded) return;
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

function resolvePmtilesFilePath(
  fileName,
  { pmtilesDir = PUBLIC_OLIV_DIR } = {},
) {
  const clean = String(fileName || '').trim();
  if (!SAFE_PMTILES_NAME_RE.test(clean) || clean.includes('..')) {
    return null;
  }
  const baseDir = path.resolve(pmtilesDir);
  const candidate = path.resolve(baseDir, clean);
  if (!candidate.startsWith(`${baseDir}${path.sep}`)) return null;
  if (existsSync(candidate)) return candidate;
  const distCandidate = path.resolve(REPO_ROOT, 'dist', 'oliv', clean);
  if (
    distCandidate.startsWith(
      `${path.resolve(REPO_ROOT, 'dist', 'oliv')}${path.sep}`,
    ) &&
    existsSync(distCandidate)
  ) {
    return distCandidate;
  }
  return null;
}

/**
 * Stream a binary `.pmtiles` file honoring RFC 9110 `Range: bytes=start-end`
 * with `HTTP 206 Partial Content`, `Accept-Ranges: bytes`, and `Content-Range`.
 */
export function servePmtilesWithByteRange(req, res, filePath) {
  const stats = statSync(filePath);
  const totalSize = stats.size;
  const method = String(req.method || 'GET').toUpperCase();
  res.setHeader('Content-Type', 'application/vnd.pmtiles');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const rangeHeader = req.headers?.range;
  if (rangeHeader) {
    const parsed = parseHttpByteRange(rangeHeader, totalSize);
    if (!parsed.ok) {
      res.statusCode = 416;
      res.setHeader('Content-Range', `bytes */${totalSize}`);
      res.end();
      return;
    }
    const { start, end } = parsed;
    const chunkLen = end - start + 1;
    res.statusCode = 206;
    res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
    res.setHeader('Content-Length', String(chunkLen));
    if (method === 'HEAD') {
      res.end();
      return;
    }
    createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  res.statusCode = 200;
  res.setHeader('Content-Length', String(totalSize));
  if (method === 'HEAD') {
    res.end();
    return;
  }
  createReadStream(filePath).pipe(res);
}

/**
 * Create the `/api/oliv/archives/*` Express/Connect middleware.
 */
export function createArchiveRoutesMiddleware({
  env = () => process.env,
  pmtilesDir = PUBLIC_OLIV_DIR,
} = {}) {
  const handler = async (req, res) => {
    const currentEnv = env() || {};
    if (isAuthGateEnabled(currentEnv) && !req[OLIV_CLOUD_AUTH_VERIFIED]) {
      return sendJson(res, 401, {
        error: 'Authentication required',
        code: 'OLIV_AUTH_REQUIRED',
      });
    }

    const method = String(req.method || 'GET').toUpperCase();
    const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = parsedUrl.pathname.replace(/\/+$/, '') || '/';

    // 1. GET /api/oliv/archives/catalogs
    if (pathname === '/catalogs') {
      if (method !== 'GET') {
        res.setHeader('Allow', 'GET');
        return sendJson(res, 405, { error: 'Method not allowed' });
      }
      const dataset = loadReferenceCatalogs();
      const catalogFilter = String(
        parsedUrl.searchParams.get('catalog') || '',
      ).trim();
      const epistemicFilter = String(
        parsedUrl.searchParams.get('epistemic') || '',
      ).trim();
      const h3Res4Filter = String(parsedUrl.searchParams.get('h3Res4') || '')
        .trim()
        .toLowerCase();
      const latParam = parsedUrl.searchParams.get('lat');
      const lonParam = parsedUrl.searchParams.get('lon');
      const radiusKm = Number(parsedUrl.searchParams.get('radiusKm') || '0');

      let nodes = Array.isArray(dataset.nodes) ? dataset.nodes : [];
      if (catalogFilter && catalogFilter !== 'ALL') {
        const allowed = new Set(
          catalogFilter
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        );
        nodes = nodes.filter((n) => allowed.has(n.catalogId));
      }
      if (epistemicFilter && epistemicFilter !== 'ALL') {
        nodes = nodes.filter((n) => n.epistemicBadge === epistemicFilter);
      }
      if (h3Res4Filter) {
        nodes = nodes.filter(
          (n) => String(n.h3Res4 || '').toLowerCase() === h3Res4Filter,
        );
      }
      if (
        latParam !== null &&
        lonParam !== null &&
        Number.isFinite(Number(latParam)) &&
        Number.isFinite(Number(lonParam)) &&
        radiusKm > 0
      ) {
        const lat = Number(latParam);
        const lon = Number(lonParam);
        nodes = nodes.filter(
          (n) => haversineKm(lat, lon, n.lat, n.lon) <= radiusKm,
        );
      }

      return sendJson(res, 200, {
        ok: true,
        schemaVersion: dataset.schemaVersion,
        h3Engine: dataset.h3Engine,
        catalogCount: dataset.catalogCount,
        totalNodeCount: dataset.nodeCount,
        filteredNodeCount: nodes.length,
        pmtilesUrl: '/api/oliv/archives/pmtiles/historical_nodes.pmtiles',
        czmlUrl: '/oliv/historical_nodes.czml',
        catalogs: dataset.catalogs,
        nodes,
      });
    }

    // 2. GET /api/oliv/archives/nearest?lat=&lon=
    if (pathname === '/nearest') {
      if (method !== 'GET') {
        res.setHeader('Allow', 'GET');
        return sendJson(res, 405, { error: 'Method not allowed' });
      }
      const lat = Number(parsedUrl.searchParams.get('lat'));
      const lon = Number(parsedUrl.searchParams.get('lon'));
      if (
        !Number.isFinite(lat) ||
        !Number.isFinite(lon) ||
        lat < -90 ||
        lat > 90 ||
        lon < -180 ||
        lon > 180
      ) {
        return sendJson(res, 400, {
          ok: false,
          error: 'Valid lat (-90..90) and lon (-180..180) required',
        });
      }
      const dataset = loadReferenceCatalogs();
      const join = spatialJoinByH3(lat, lon, dataset.nodes || [], {
        res: 4,
        kRing: 2,
        limit: 5,
      });
      const top = join.matches[0] || null;
      const nearestArchiveNode = top
        ? {
            ...top.record,
            distanceKm: top.distanceKm,
            bearingDeg: top.bearingDeg,
            cardinal: top.cardinal,
            exactH3Res4Match: top.exactCellMatch,
            ringH3Res4Match: top.ringMatch,
          }
        : null;
      return sendJson(res, 200, {
        ok: true,
        coordinates: {
          lat: Math.round(lat * 1e6) / 1e6,
          lon: Math.round(lon * 1e6) / 1e6,
        },
        h3: resolveH3Pair(lat, lon),
        greatPyramid: computeGreatPyramidGeodesy(lat, lon),
        nearestArchiveNode,
        nearestIntraplateInfra: findNearestIntraplateInfra(lat, lon),
        nearbyArchiveNodes: join.matches.map((m) => ({
          id: m.record.id,
          catalogId: m.record.catalogId,
          title: m.record.title,
          displayDate: m.record.displayDate,
          epistemicBadge: m.record.epistemicBadge,
          distanceKm: m.distanceKm,
          cardinal: m.cardinal,
        })),
      });
    }

    // 3. GET|HEAD /api/oliv/archives/pmtiles/:name (HTTP 206 Byte-Range Streamer)
    if (pathname.startsWith('/pmtiles/')) {
      if (method !== 'GET' && method !== 'HEAD') {
        res.setHeader('Allow', 'GET, HEAD');
        return sendJson(res, 405, { error: 'Method not allowed' });
      }
      const rawName = decodeURIComponent(pathname.slice('/pmtiles/'.length));
      const filePath = resolvePmtilesFilePath(rawName, { pmtilesDir });
      if (!filePath) {
        return sendJson(res, 404, {
          ok: false,
          error: 'PMTiles archive not found',
        });
      }
      return servePmtilesWithByteRange(req, res, filePath);
    }

    return sendJson(res, 404, {
      ok: false,
      error: 'Archive endpoint not found',
      path: pathname,
    });
  };

  return sameSiteGated(handler);
}
