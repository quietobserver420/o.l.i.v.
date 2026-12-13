/**
 * Isolated O.L.I.V. OpenAQ v3 Viewport-Priority & 300s Upstash Cache Bridge.
 *
 * Mounted at `/api/openaq` ahead of upstream `openAqProxy()` so wide-angle
 * orbital/continental views prioritize stations around the camera center and
 * visible bounds instead of exhausting OpenAQ's 60 req/min quota on global
 * pagination, backed by a 300-second in-memory + Upstash Redis cache.
 *
 * Delegates actual OpenAQ v3 acquisition and US AQI NowCast calculation to
 * upstream `createOpenAqAcquisition` (`server/providers/openAq.js`) with zero
 * edits to tracked upstream files.
 */

import { encodedBody, gzipBody } from '../providers/common/compress.js';
import { coalesceProxyRequest } from '../providers/common/http.js';
import { sameSiteGated } from '../providers/common/same-site.js';
import {
  createOpenAqAcquisition,
  openAqHourAt,
  parseOpenAqView,
} from '../providers/openAq.js';
import { createUpstashCache, sanitizeEnvSecret } from './upstashCache.mjs';

export const OPENAQ_CACHE_TTL_MS = 300_000;
export const OPENAQ_CACHE_TTL_SEC = 300;
export const OPENAQ_PRIORITY_MAX_SPAN_LON = 16;
export const OPENAQ_PRIORITY_MAX_SPAN_LAT = 14;
const OPENAQ_MEM_MAX_ENTRIES = 96;

function clampLat(v) {
  return Math.max(-85, Math.min(85, Number(v.toFixed(4))));
}

function clampLon(v) {
  return Math.max(-180, Math.min(180, Number(v.toFixed(4))));
}

/**
 * Scope an OpenAQ `[w, s, e, n, lon, lat]` viewport so wide-angle views
 * prioritize local stations around camera center `(lon, lat)` first rather
 * than paginating global bounding boxes. Narrow viewports pass through as-is.
 *
 * @param {number[]} view
 * @returns {{ view: number[], scoped: boolean, cacheKey: string }}
 */
export function scopeOpenAqViewport(view) {
  const [w, s, e, n, lon, lat] = view;
  const spanLon = Math.abs(e - w);
  const spanLat = Math.abs(n - s);

  const halfLon = OPENAQ_PRIORITY_MAX_SPAN_LON / 2;
  const halfLat = OPENAQ_PRIORITY_MAX_SPAN_LAT / 2;
  const needsScope =
    spanLon > OPENAQ_PRIORITY_MAX_SPAN_LON ||
    spanLat > OPENAQ_PRIORITY_MAX_SPAN_LAT;

  let scopedView;
  if (needsScope) {
    const focusW = clampLon(Math.max(w, lon - halfLon));
    const focusE = clampLon(Math.min(e, lon + halfLon));
    const focusS = clampLat(Math.max(s, lat - halfLat));
    const focusN = clampLat(Math.min(n, lat + halfLat));
    // Ensure a non-degenerate box if center lies near a requested edge.
    const finalW = focusW < focusE ? focusW : clampLon(lon - halfLon);
    const finalE = focusW < focusE ? focusE : clampLon(lon + halfLon);
    const finalS = focusS < focusN ? focusS : clampLat(lat - halfLat);
    const finalN = focusS < focusN ? focusN : clampLat(lat + halfLat);
    scopedView = [finalW, finalS, finalE, finalN, clampLon(lon), clampLat(lat)];
  } else {
    scopedView = [w, s, e, n, lon, lat];
  }

  // Quantize to 0.5° grid for high cache hit ratio on minor camera pans.
  const q = (v) => (Math.round(v * 2) / 2).toFixed(1);
  const cacheKey = `${q(scopedView[0])},${q(scopedView[1])},${q(scopedView[2])},${q(scopedView[3])}@${q(scopedView[4])},${q(scopedView[5])}`;

  return { view: scopedView, scoped: needsScope, cacheKey };
}

/**
 * Create the `/api/openaq` viewport-prioritized + 300s Upstash-cached bridge
 * middleware mounted ahead of upstream `openAqProxy()`.
 */
export function createOpenAqBridgeMiddleware({
  env = () => process.env,
  fetchImpl = (...args) => globalThis.fetch(...args),
  now = () => Date.now(),
  cacheTtlMs = OPENAQ_CACHE_TTL_MS,
  upstashCache = null,
  acquisition = null,
} = {}) {
  const memCache = new Map();
  const inFlight = new Map();
  const redis = upstashCache || createUpstashCache({ env, fetchImpl });

  const source =
    acquisition ||
    createOpenAqAcquisition({
      fetchImpl,
      getKey: () => sanitizeEnvSecret(env()?.OPENAQ_API_KEY),
      now,
    });

  const sendJson = (req, res, statusCode, bodyText, gzipBuf, extraHeaders) => {
    if (res.destroyed || res.writableEnded) return;
    const encoded = encodedBody(req, bodyText, gzipBuf);
    res.writeHead(statusCode, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      ...extraHeaders,
      ...encoded.headers,
    });
    res.end(encoded.body);
  };

  return sameSiteGated(async (req, res) => {
    const sendError = (statusCode, payload) => {
      if (res.destroyed || res.writableEnded) return;
      res.writeHead(statusCode, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      });
      res.end(JSON.stringify(payload));
    };

    if (req.method !== 'GET') {
      return sendError(405, { error: 'method_not_allowed' });
    }

    const controller = new AbortController();
    const disconnect = () => {
      if (!res.writableEnded) controller.abort();
    };
    res.once?.('close', disconnect);

    try {
      const url = new URL(req.url || '/', 'http://localhost');
      if (
        url.pathname !== '/' ||
        [...url.searchParams.keys()].some(
          (k) => !['view', 'parameter', 'mode', 'at'].includes(k),
        ) ||
        url.searchParams.getAll('at').length > 1 ||
        (url.searchParams.has('at') &&
          !/^\d{1,15}$/.test(url.searchParams.get('at'))) ||
        url.searchParams.getAll('view').length > 1 ||
        url.searchParams.getAll('parameter').length > 1 ||
        url.searchParams.getAll('mode').length > 1
      ) {
        return sendError(400, { error: 'invalid_air_quality_query' });
      }

      const rawView = url.searchParams.has('view')
        ? parseOpenAqView(url.searchParams.get('view'))
        : null;
      if (!rawView) {
        return sendError(400, { error: 'Viewport required' });
      }

      const parameter = url.searchParams.get('parameter') ?? undefined;
      const mode = url.searchParams.get('mode') ?? undefined;
      const rawAt = url.searchParams.has('at')
        ? Number(url.searchParams.get('at'))
        : undefined;
      const normalizedAt = openAqHourAt(rawAt, now());
      if (normalizedAt !== null && !parameter && mode !== 'aqi') {
        return sendError(400, { error: 'A past hour needs a pollutant' });
      }

      const {
        view: scopedView,
        scoped,
        cacheKey,
      } = scopeOpenAqViewport(rawView);
      const fullKey = `${cacheKey}|p=${parameter || ''}|m=${mode || ''}|at=${normalizedAt ?? 'live'}`;
      const scopeHeader = scoped ? 'viewport-priority' : 'exact';

      const mem = memCache.get(fullKey);
      if (mem && now() - mem.cachedAt < cacheTtlMs) {
        return sendJson(req, res, 200, mem.body, mem.gzip, {
          'X-Feed-Cache': 'HIT',
          'X-OpenAQ-Scope': scopeHeader,
        });
      }

      if (!mem && redis.isEnabled()) {
        const remote = await redis.getJson(`openaq:v3:${fullKey}`);
        if (remote && typeof remote.body === 'string') {
          const gzip = await gzipBody(remote.body);
          const entry = { body: remote.body, gzip, cachedAt: now() };
          memCache.set(fullKey, entry);
          return sendJson(req, res, 200, entry.body, entry.gzip, {
            'X-Feed-Cache': 'UPSTASH-HIT',
            'X-OpenAQ-Scope': scopeHeader,
          });
        }
      }

      const job = coalesceProxyRequest(inFlight, fullKey, async () => {
        const snapshot = await source.getSnapshot({
          view: scopedView,
          parameter,
          mode,
          at: rawAt,
          signal: controller.signal,
        });
        const body = JSON.stringify(snapshot);
        const gzip = await gzipBody(body);
        const entry = { body, gzip, cachedAt: now() };

        // Cache settled snapshots for 300s (avoid pinning transient empty
        // rate-limited retries longer than necessary).
        const hasRetryBackoff =
          Number.isFinite(snapshot?.retryAt) && snapshot.retryAt > now();
        if (!hasRetryBackoff) {
          memCache.delete(fullKey);
          memCache.set(fullKey, entry);
          while (memCache.size > OPENAQ_MEM_MAX_ENTRIES) {
            memCache.delete(memCache.keys().next().value);
          }
          if (redis.isEnabled()) {
            void redis.setJson(
              `openaq:v3:${fullKey}`,
              { body },
              Math.max(30, Math.round(cacheTtlMs / 1000)),
            );
          }
        }
        return entry;
      });

      const fresh = await job.promise;
      return sendJson(req, res, 200, fresh.body, fresh.gzip, {
        'X-Feed-Cache': job.shared ? 'INFLIGHT' : 'MISS',
        'X-OpenAQ-Scope': scopeHeader,
      });
    } catch (err) {
      if (err?.name === 'AbortError') return undefined;
      const status =
        Number.isInteger(err?.status) && err.status >= 400 && err.status < 600
          ? err.status
          : 502;
      return sendError(status, {
        error: err?.message || 'Air quality unavailable',
        ...(err?.retryAt ? { retryAt: err.retryAt } : {}),
      });
    } finally {
      res.off?.('close', disconnect);
    }
  });
}
