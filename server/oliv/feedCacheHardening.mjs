/**
 * Cloud Run Ephemeral-Cache Hardening for Keyless Upstream Feeds.
 *
 * Wraps server-cached keyless feeds with Upstash Redis primary + 72-hour
 * stale-on-error persistence (`oliv:cache:feeds:*`) without modifying any
 * tracked upstream `server/providers/*` files:
 *  - Launch Library 2 (`/api/launches`)
 *  - NIFC WFIGS Fire Perimeters (`/api/fire-perimeters`)
 *  - S2 GhostMaps Catalog (`/api/ghostmaps/catalog`, bypassing SSE & KMZ files)
 *  - GDELT News (`/api/news/*`)
 *  - Open-Meteo Weather Effects (`/api/weather-effects`, bypassing `exactPoint=1`)
 *  - Open-Meteo Air Quality Model (`/api/air-quality/model`)
 *  - NOAA Weather Manifest (`/api/weather/manifest`)
 *  - USGS Earthquakes (`/api/oliv/usgs-earthquakes` dedicated proxy)
 */

import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { encodedBody, gzipBody } from '../providers/common/compress.js';
import {
  coalesceProxyRequest,
  readResponseTextCapped,
} from '../providers/common/http.js';
import { admitSameSiteKeyless } from '../providers/common/same-site.js';
import { createUpstashCache } from './upstashCache.mjs';

export const FEED_STALE_TTL_SEC = 259_200; // 72 hours
const MAX_CAPTURE_BYTES = 12 * 1024 * 1024;
const MAX_MEM_ENTRIES = 160;
const USGS_ALL_DAY_URL =
  'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson';
const USGS_PRIMARY_TTL_SEC = 300;
const USGS_TIMEOUT_MS = 10_000;
const USGS_USER_AGENT =
  'OLIV-Omni-USGS-Bridge/3.3 (+https://github.com/quietobserver420/o.l.i.v.)';

function safeJsonParse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function roundedCoordKey(searchParams) {
  const latRaw = searchParams.get('lat') ?? searchParams.get('latitude');
  const lonRaw = searchParams.get('lon') ?? searchParams.get('longitude');
  const lat = Number(latRaw);
  const lon = Number(lonRaw);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    Math.abs(lat) > 90 ||
    Math.abs(lon) > 180
  ) {
    return null;
  }
  const rLat = (Math.round(lat * 10) / 10).toFixed(1);
  const rLon = (Math.round(lon * 10) / 10).toFixed(1);
  return `${rLat},${rLon}`;
}

function hashQuery(pathname, searchParams) {
  const sorted = [...searchParams.entries()].sort(([a], [b]) =>
    a.localeCompare(b),
  );
  const canonical = `${pathname}?${sorted.map(([k, v]) => `${k}=${v}`).join('&')}`;
  return createHash('sha256').update(canonical).digest('hex').slice(0, 20);
}

/**
 * Policy table matching keyless JSON feed routes safe to cache in Upstash
 * Redis with 72h stale-on-error retention.
 */
export function matchHardenedFeedPolicy(req) {
  if (String(req?.method || 'GET').toUpperCase() !== 'GET') return null;
  const fullUrl = String(req?.originalUrl || req?.url || '/');
  let parsed;
  try {
    parsed = new URL(fullUrl, 'http://localhost');
  } catch {
    return null;
  }
  const pathname = parsed.pathname;

  // 1. Launch Library 2
  if (pathname === '/api/launches' || pathname === '/api/launches/') {
    return {
      feedName: 'launches',
      cacheKey: 'feeds:launches:recent',
      primaryTtlSec: 900,
      staleTtlSec: FEED_STALE_TTL_SEC,
      validate: (json) => Array.isArray(json?.results),
    };
  }

  // 2. NIFC WFIGS Fire Perimeters
  if (
    pathname === '/api/fire-perimeters' ||
    pathname === '/api/fire-perimeters/'
  ) {
    return {
      feedName: 'fire-perimeters',
      cacheKey: 'feeds:wfigs:perimeters',
      primaryTtlSec: 300,
      staleTtlSec: FEED_STALE_TTL_SEC,
      validate: (json) => Array.isArray(json?.rows),
    };
  }
  if (pathname === '/api/fire-perimeters/inciweb/index') {
    return {
      feedName: 'fire-perimeters-inciweb',
      cacheKey: 'feeds:wfigs:inciweb:index',
      primaryTtlSec: 3600,
      staleTtlSec: FEED_STALE_TTL_SEC,
      validate: (json) => Array.isArray(json),
    };
  }
  const inciwebPub =
    /^\/api\/fire-perimeters\/inciweb\/publication\/(\d+)$/.exec(pathname);
  if (inciwebPub) {
    return {
      feedName: 'fire-perimeters-pub',
      cacheKey: `feeds:wfigs:inciweb:pub:${inciwebPub[1]}`,
      primaryTtlSec: 1800,
      staleTtlSec: FEED_STALE_TTL_SEC,
      validate: (json) =>
        Boolean(json && typeof json === 'object' && !json.error),
    };
  }

  // 3. S2 GhostMaps Catalog (strictly skips SSE `/events` and binary `/file/*`)
  if (pathname === '/api/ghostmaps/catalog') {
    return {
      feedName: 'ghostmaps',
      cacheKey: 'feeds:ghostmaps:catalog',
      primaryTtlSec: 300,
      staleTtlSec: FEED_STALE_TTL_SEC,
      // Treat uninitialized cold-start `{ commit: null }` as cache miss so
      // Upstash stale catalog immediately populates GhostMaps on scale-to-zero.
      validate: (json) =>
        Boolean(json?.commit) && Array.isArray(json?.products),
    };
  }

  // 4. GDELT / News proxy routes
  if (pathname === '/api/news' || pathname.startsWith('/api/news/')) {
    return {
      feedName: 'gdelt-news',
      cacheKey: `feeds:news:${hashQuery(pathname, parsed.searchParams)}`,
      primaryTtlSec: 300,
      staleTtlSec: FEED_STALE_TTL_SEC,
      validate: (json) =>
        Boolean(
          json &&
          typeof json === 'object' &&
          !json.error &&
          json.status !== 'unavailable',
        ),
    };
  }

  // 5. Open-Meteo Weather Effects (strictly bypasses `exactPoint=1` privacy queries)
  if (
    pathname === '/api/weather-effects' ||
    pathname === '/api/weather-effects/'
  ) {
    if (parsed.searchParams.get('exactPoint') === '1') return null;
    const coord = roundedCoordKey(parsed.searchParams);
    if (!coord) return null;
    return {
      feedName: 'open-meteo-weather',
      cacheKey: `feeds:openmeteo:weather:${coord}`,
      primaryTtlSec: 300,
      staleTtlSec: FEED_STALE_TTL_SEC,
      validate: (json) =>
        Boolean(json?.weather && typeof json.weather === 'object'),
    };
  }

  // 6. Open-Meteo Air Quality Model (CAMS global)
  if (
    pathname === '/api/air-quality/model' ||
    pathname === '/api/air-quality/model/'
  ) {
    const coord = roundedCoordKey(parsed.searchParams);
    if (!coord) return null;
    return {
      feedName: 'open-meteo-aq',
      cacheKey: `feeds:openmeteo:aq:${coord}`,
      primaryTtlSec: 1800,
      staleTtlSec: FEED_STALE_TTL_SEC,
      validate: (json) =>
        Boolean(json?.reading && typeof json.reading === 'object'),
    };
  }

  // 7. NOAA Weather Manifest (skips image tile routes)
  if (pathname === '/api/weather/manifest') {
    const product = String(parsed.searchParams.get('product') || 'all').replace(
      /[^a-z0-9_-]/gi,
      '',
    );
    return {
      feedName: 'noaa-weather-manifest',
      cacheKey: `feeds:weather:manifest:${product || 'all'}`,
      primaryTtlSec: 300,
      staleTtlSec: FEED_STALE_TTL_SEC,
      validate: (json) =>
        Boolean(
          json &&
          typeof json === 'object' &&
          !json.error &&
          json.unavailable !== true,
        ),
    };
  }

  return null;
}

/**
 * Connect middleware that wraps keyless upstream JSON feeds with Upstash Redis
 * primary + 72-hour stale-on-error caching so Cloud Run scale-to-zero restarts
 * never flash `UNAVAILABLE`.
 */
export function createUpstashStaleFeedMiddleware({
  env = () => process.env,
  fetchImpl = (...args) => globalThis.fetch(...args),
  now = () => Date.now(),
  upstashCache = null,
} = {}) {
  const redis =
    upstashCache || createUpstashCache({ env, fetchImpl, timeoutMs: 2500 });
  const mem = new Map(); // cacheKey -> { body, contentType, cachedAt, primaryTtlMs }

  function storeMem(key, record) {
    mem.delete(key);
    mem.set(key, record);
    while (mem.size > MAX_MEM_ENTRIES) {
      mem.delete(mem.keys().next().value);
    }
  }

  async function readStaleBackup(policy) {
    const local = mem.get(policy.cacheKey);
    if (local?.body) {
      return local;
    }
    if (redis.isEnabled()) {
      const remote = await redis.getBlobJson(`${policy.cacheKey}:stale`);
      if (remote && typeof remote.body === 'string') {
        const record = {
          body: remote.body,
          contentType: remote.contentType || 'application/json; charset=utf-8',
          cachedAt: Number.isFinite(remote.cachedAt) ? remote.cachedAt : now(),
          primaryTtlMs: policy.primaryTtlSec * 1000,
        };
        storeMem(policy.cacheKey, record);
        return record;
      }
    }
    return null;
  }

  function sendCached(res, record, cacheStatus, policy) {
    if (res.headersSent || res.writableEnded) return;
    res.writeHead(200, {
      'Content-Type': record.contentType || 'application/json; charset=utf-8',
      'Cache-Control':
        cacheStatus === 'STALE-ERROR' ? 'no-store' : 'public, max-age=60',
      'X-OLIV-Feed-Cache': cacheStatus,
      'X-OLIV-Feed-Name': policy.feedName,
      'X-OLIV-Cached-At': new Date(record.cachedAt || now()).toISOString(),
    });
    res.end(record.body);
  }

  return async (req, res, next) => {
    const policy = matchHardenedFeedPolicy(req);
    if (!policy) {
      return next();
    }

    // 1. Check fresh local memory cache first.
    const currentNow = now();
    const local = mem.get(policy.cacheKey);
    if (local && currentNow - local.cachedAt < policy.primaryTtlSec * 1000) {
      sendCached(res, local, 'HIT', policy);
      return undefined;
    }

    // 2. Check Upstash primary cache (instant warm response after cold start).
    if (redis.isEnabled()) {
      const remotePrimary = await redis.getBlobJson(policy.cacheKey);
      if (remotePrimary && typeof remotePrimary.body === 'string') {
        const parsed = safeJsonParse(remotePrimary.body);
        if (parsed && policy.validate(parsed)) {
          const record = {
            body: remotePrimary.body,
            contentType:
              remotePrimary.contentType || 'application/json; charset=utf-8',
            cachedAt: Number.isFinite(remotePrimary.cachedAt)
              ? remotePrimary.cachedAt
              : currentNow,
            primaryTtlMs: policy.primaryTtlSec * 1000,
          };
          storeMem(policy.cacheKey, record);
          sendCached(res, record, 'UPSTASH-HIT', policy);
          return undefined;
        }
      }
    }

    // 3. Intercept downstream upstream-provider response to populate Upstash
    //    primary + 72h stale backup, or serve 72h stale backup on failure.
    const origWriteHead = res.writeHead.bind(res);
    const origSetHeader = res.setHeader.bind(res);
    const origGetHeader = res.getHeader.bind(res);
    const origRemoveHeader = res.removeHeader.bind(res);
    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);

    let capturedStatus = 200;
    let capturedReason = undefined;
    const capturedHeaders = new Map();
    const chunks = [];
    let totalBytes = 0;
    let passthrough = false;
    let finalized = false;

    const restoreMethods = () => {
      res.writeHead = origWriteHead;
      res.setHeader = origSetHeader;
      res.getHeader = origGetHeader;
      res.removeHeader = origRemoveHeader;
      res.write = origWrite;
      res.end = origEnd;
    };

    const recordHeader = (name, value) => {
      const lower = String(name || '').toLowerCase();
      if (!lower) return;
      capturedHeaders.set(lower, { name, value });
    };

    const flushPassthrough = () => {
      if (passthrough) return;
      passthrough = true;
      restoreMethods();
      const hdrObj = {};
      for (const { name, value } of capturedHeaders.values()) {
        hdrObj[name] = value;
      }
      if (!res.headersSent) {
        if (capturedReason !== undefined) {
          origWriteHead(capturedStatus, capturedReason, hdrObj);
        } else {
          origWriteHead(capturedStatus, hdrObj);
        }
      }
      for (const chunk of chunks) {
        origWrite(chunk);
      }
      chunks.length = 0;
    };

    res.setHeader = (name, value) => {
      if (passthrough) return origSetHeader(name, value);
      recordHeader(name, value);
      return res;
    };

    res.getHeader = (name) => {
      if (passthrough) return origGetHeader(name);
      return capturedHeaders.get(String(name || '').toLowerCase())?.value;
    };

    res.removeHeader = (name) => {
      if (passthrough) return origRemoveHeader(name);
      capturedHeaders.delete(String(name || '').toLowerCase());
      return res;
    };

    res.writeHead = (statusCode, statusMessage, headers) => {
      if (passthrough) {
        return headers !== undefined
          ? origWriteHead(statusCode, statusMessage, headers)
          : origWriteHead(statusCode, statusMessage);
      }
      capturedStatus = Number(statusCode) || 200;
      let hdrs = headers;
      if (typeof statusMessage === 'string') {
        capturedReason = statusMessage;
      } else {
        hdrs = statusMessage;
      }
      if (hdrs && typeof hdrs === 'object') {
        if (Array.isArray(hdrs)) {
          for (let i = 0; i + 1 < hdrs.length; i += 2) {
            recordHeader(hdrs[i], hdrs[i + 1]);
          }
        } else {
          for (const [k, v] of Object.entries(hdrs)) {
            recordHeader(k, v);
          }
        }
      }
      return res;
    };

    res.write = (chunk, encoding, cb) => {
      if (passthrough) return origWrite(chunk, encoding, cb);
      const buf = Buffer.isBuffer(chunk)
        ? chunk
        : Buffer.from(
            String(chunk ?? ''),
            typeof encoding === 'string' ? encoding : 'utf8',
          );
      totalBytes += buf.length;
      if (totalBytes > MAX_CAPTURE_BYTES) {
        flushPassthrough();
        return origWrite(buf, cb);
      }
      chunks.push(buf);
      if (typeof encoding === 'function') encoding();
      else if (typeof cb === 'function') cb();
      return true;
    };

    res.end = (chunk, encoding, cb) => {
      if (passthrough) return origEnd(chunk, encoding, cb);
      if (finalized) return res;
      finalized = true;

      if (
        chunk !== undefined &&
        chunk !== null &&
        typeof chunk !== 'function'
      ) {
        const buf = Buffer.isBuffer(chunk)
          ? chunk
          : Buffer.from(
              String(chunk),
              typeof encoding === 'string' ? encoding : 'utf8',
            );
        chunks.push(buf);
      }
      const doneCb =
        typeof chunk === 'function'
          ? chunk
          : typeof encoding === 'function'
            ? encoding
            : cb;

      const finish = async () => {
        restoreMethods();
        const rawBuffer = Buffer.concat(chunks);
        const contentEncoding = String(
          capturedHeaders.get('content-encoding')?.value || '',
        ).toLowerCase();
        const contentType = String(
          capturedHeaders.get('content-type')?.value ||
            'application/json; charset=utf-8',
        );
        const effectiveStatus = capturedStatus || Number(res.statusCode) || 200;

        let plainText = null;
        try {
          plainText =
            contentEncoding === 'gzip'
              ? gunzipSync(rawBuffer).toString('utf8')
              : rawBuffer.toString('utf8');
        } catch {
          plainText = null;
        }

        const parsedJson = plainText ? safeJsonParse(plainText) : null;
        const isValidSuccess =
          effectiveStatus >= 200 &&
          effectiveStatus < 300 &&
          parsedJson !== null &&
          policy.validate(parsedJson);

        if (isValidSuccess) {
          const record = {
            body: plainText,
            contentType,
            cachedAt: now(),
            primaryTtlMs: policy.primaryTtlSec * 1000,
          };
          storeMem(policy.cacheKey, record);
          if (redis.isEnabled()) {
            const payload = {
              body: plainText,
              contentType,
              cachedAt: record.cachedAt,
            };
            void Promise.allSettled([
              redis.setBlobJson(policy.cacheKey, payload, policy.primaryTtlSec),
              redis.setBlobJson(
                `${policy.cacheKey}:stale`,
                payload,
                policy.staleTtlSec,
              ),
            ]);
          }
          const hdrObj = {};
          for (const { name, value } of capturedHeaders.values()) {
            hdrObj[name] = value;
          }
          hdrObj['X-OLIV-Feed-Cache'] = 'MISS';
          hdrObj['X-OLIV-Feed-Name'] = policy.feedName;
          if (!res.headersSent) {
            origWriteHead(effectiveStatus, hdrObj);
          }
          origEnd(rawBuffer, doneCb);
          return;
        }

        // Upstream failed (4xx/5xx) or returned an uninitialized cold-boot
        // payload (e.g. GhostMaps `commit: null`) — serve 72h stale backup if present.
        const shouldAttemptStale =
          effectiveStatus >= 429 ||
          effectiveStatus === 403 ||
          effectiveStatus === 404 ||
          (effectiveStatus === 200 && !isValidSuccess);
        if (shouldAttemptStale) {
          const stale = await readStaleBackup(policy);
          if (stale) {
            sendCached(res, stale, 'STALE-ERROR', policy);
            if (typeof doneCb === 'function') doneCb();
            return;
          }
        }

        // No stale backup available; forward downstream response untouched.
        const hdrObj = {};
        for (const { name, value } of capturedHeaders.values()) {
          hdrObj[name] = value;
        }
        if (!res.headersSent) {
          origWriteHead(effectiveStatus, hdrObj);
        }
        origEnd(rawBuffer, doneCb);
      };

      void finish();
      return res;
    };

    return next();
  };
}

/**
 * Dedicated `/api/oliv/usgs-earthquakes` proxy backed by Upstash Redis
 * (`300s` primary + `259200s` 72-hour stale-on-error backup) so USGS GeoJSON
 * earthquakes survive Cloud Run cold starts and upstream blips without
 * flashing `UNAVAILABLE`.
 */
export function createUsgsEarthquakesMiddleware({
  env = () => process.env,
  fetchImpl = (...args) => globalThis.fetch(...args),
  now = () => Date.now(),
  upstashCache = null,
  primaryTtlSec = USGS_PRIMARY_TTL_SEC,
  staleTtlSec = FEED_STALE_TTL_SEC,
  timeoutMs = USGS_TIMEOUT_MS,
} = {}) {
  const redis =
    upstashCache || createUpstashCache({ env, fetchImpl, timeoutMs: 2500 });
  const cacheKey = 'feeds:usgs:all_day';
  const staleKey = `${cacheKey}:stale`;
  let memEntry = null;
  const inFlight = new Map();

  async function readRedis(key) {
    if (!redis.isEnabled()) return null;
    const saved = await redis.getBlobJson(key);
    if (!saved || typeof saved.body !== 'string') return null;
    const parsed = safeJsonParse(saved.body);
    if (!Array.isArray(parsed?.features)) return null;
    return {
      body: saved.body,
      gzip: await gzipBody(saved.body).catch(() => null),
      cachedAt: Number.isFinite(saved.cachedAt) ? saved.cachedAt : now(),
    };
  }

  function sendEntry(req, res, entry, cacheStatus) {
    const encoded = encodedBody(req, entry.body, entry.gzip);
    res.writeHead(200, {
      'Content-Type': 'application/geo+json; charset=utf-8',
      'Cache-Control':
        cacheStatus === 'STALE-ERROR' ? 'no-store' : 'public, max-age=60',
      'X-OLIV-Feed-Cache': cacheStatus,
      'X-OLIV-Feed-Name': 'usgs-earthquakes',
      'X-OLIV-Cached-At': new Date(entry.cachedAt).toISOString(),
      ...encoded.headers,
    });
    res.end(encoded.body);
  }

  return async (req, res) => {
    if (admitSameSiteKeyless(req, res)) return;
    if (req.method !== 'GET') {
      res.writeHead(405, {
        Allow: 'GET',
        'Content-Type': 'application/json; charset=utf-8',
      });
      res.end(JSON.stringify({ error: 'Method Not Allowed' }));
      return;
    }

    const currentNow = now();
    if (memEntry && currentNow - memEntry.cachedAt < primaryTtlSec * 1000) {
      sendEntry(req, res, memEntry, 'HIT');
      return;
    }

    const redisPrimary = await readRedis(cacheKey);
    if (redisPrimary) {
      memEntry = redisPrimary;
      sendEntry(req, res, redisPrimary, 'UPSTASH-HIT');
      return;
    }

    try {
      const fresh = await coalesceProxyRequest(inFlight, 'usgs', async () => {
        const signal = AbortSignal.timeout(timeoutMs);
        const upstream = await fetchImpl(USGS_ALL_DAY_URL, {
          signal,
          headers: {
            Accept: 'application/json',
            'User-Agent': USGS_USER_AGENT,
          },
        });
        if (!upstream.ok) {
          void upstream.body?.cancel?.().catch?.(() => {});
          throw new Error(`USGS HTTP ${upstream.status}`);
        }
        const body = await readResponseTextCapped(
          upstream,
          8 * 1024 * 1024,
          signal,
        );
        const parsed = safeJsonParse(body);
        if (!Array.isArray(parsed?.features)) {
          throw new Error('Malformed USGS GeoJSON');
        }
        const entry = {
          body,
          gzip: await gzipBody(body).catch(() => null),
          cachedAt: now(),
        };
        memEntry = entry;
        if (redis.isEnabled()) {
          const payload = { body, cachedAt: entry.cachedAt };
          void Promise.allSettled([
            redis.setBlobJson(cacheKey, payload, primaryTtlSec),
            redis.setBlobJson(staleKey, payload, staleTtlSec),
          ]);
        }
        return entry;
      }).promise;

      sendEntry(req, res, fresh, 'MISS');
      return;
    } catch {
      const stale = memEntry || (await readRedis(staleKey));
      if (stale) {
        memEntry = stale;
        sendEntry(req, res, stale, 'STALE-ERROR');
        return;
      }
      res.writeHead(502, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-OLIV-Feed-Cache': 'NONE',
      });
      res.end(JSON.stringify({ error: 'USGS earthquake feed unavailable' }));
    }
  };
}
