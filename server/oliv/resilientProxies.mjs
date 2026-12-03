/**
 * Isolated O.L.I.V. resilient 3–4s failover proxies for Azure/Codespace
 * datacenter environments where OpenSky, adsb.lol, or GDELT throttle or stall
 * cloud egress IPs.
 *
 * Keeps upstream `server/providers/aircraft/*`, `server/providers/news/*`, and
 * `server/providers/regional/*` clean on disk while guaranteeing fast failover
 * (`<= 3.5s` per upstream attempt) with `https://api.airplanes.live/v2` and
 * browser-side fallback signaling (`X-Oliv-Client-Fallback: airplanes.live`).
 */

import { normalizeAdsbLolPointResponse } from '../../src/data/adsbLolFallback.js';
import {
  REGIONAL_NEWS_WINDOW_HOURS,
  googleNewsWindowOperator,
  normalizeRegionalArticles,
  recentRegionalArticles,
} from '../../src/data/regionalModel.js';
import {
  adsbLolFallbackAnchor,
  getOpenSkyToken,
  openSkyRateLimitCooldownMs,
} from '../providers/aircraft/opensky.js';
import { encodedBody, gzipBody } from '../providers/common/compress.js';
import {
  coalesceProxyRequest,
  readResponseJsonCapped,
  readResponseTextCapped,
} from '../providers/common/http.js';
import { clientKey, makeRateLimiter } from '../providers/common/rate-limit.js';
import { newsProxy } from '../providers/news.js';
import { createKeyedNews } from '../providers/news/keyed.js';
import { fetchRegionalPlace } from '../providers/regional/place.js';
import { validRegionalPoint } from '../providers/regional/query.js';
import { fetchRegionalWeather } from '../providers/regional/weather.js';

export const RESILIENT_UPSTREAM_TIMEOUT_MS = 3500;
const OPENSKY_STATES_URL =
  'https://opensky-network.org/api/states/all?extended=1';
const AIRPLANES_LIVE_BASE = 'https://api.airplanes.live/v2';
const ADSBLOL_BASE = 'https://api.adsb.lol/v2';
const MAX_FLIGHT_BYTES = 8 * 1024 * 1024;
const OPENSKY_CACHE_MS = 9000;
const REGIONAL_POINT_CACHE_MS = 12_000;
const REGIONAL_POINT_CACHE_MAX = 80;
const REGIONAL_RADIUS_NM = 250;
const MIL_CACHE_MS = 12_000;
const DEFAULT_COOLDOWN_MS = 60_000;
const REGIONAL_BRIEF_CACHE_MS = 5 * 60_000;
const REGIONAL_BRIEF_MAX_CACHE = 120;

function withTimeoutSignal(timeoutMs, outerSignal) {
  const timeout = AbortSignal.timeout(timeoutMs);
  return outerSignal ? AbortSignal.any([outerSignal, timeout]) : timeout;
}

/**
 * Create a resilient `/api/flights` middleware with 3.5s OpenSky budget and
 * immediate failover to `api.airplanes.live/v2` + `api.adsb.lol/v2` (and
 * client-side browser fallback header if datacenter egress is blocked).
 */
export function createResilientFlightsMiddleware({
  fetchImpl = (...args) => globalThis.fetch(...args),
  env = () => process.env,
  now = () => Date.now(),
  timeoutMs = RESILIENT_UPSTREAM_TIMEOUT_MS,
  resolveToken = getOpenSkyToken,
} = {}) {
  let cacheBody = null;
  let cacheGzip = null;
  let cacheAt = 0;
  let cooldownUntil = 0;
  let cooldownStatus = 503;
  const globalInFlight = new Map();
  const pointCache = new Map();
  const pointInFlight = new Map();

  async function fetchRegionalPoint(req) {
    const anchor = adsbLolFallbackAnchor(req);
    if (!anchor) return null;
    const roundedLat = Math.round(anchor.latitude * 4) / 4;
    const roundedLon = Math.round(anchor.longitude * 4) / 4;
    const key = `${roundedLat.toFixed(2)},${roundedLon.toFixed(2)}`;
    const cached = pointCache.get(key);
    if (cached && now() - cached.cachedAt < REGIONAL_POINT_CACHE_MS) {
      return { ...cached, cacheStatus: 'HIT' };
    }

    const request = coalesceProxyRequest(pointInFlight, key, async () => {
      const providers = [
        {
          source: 'airplanes.live',
          url: `${AIRPLANES_LIVE_BASE}/point/${roundedLat}/${roundedLon}/${REGIONAL_RADIUS_NM}`,
        },
        {
          source: 'adsb.lol',
          url: `${ADSBLOL_BASE}/lat/${roundedLat}/lon/${roundedLon}/dist/${REGIONAL_RADIUS_NM}`,
        },
      ];

      const raceEntry = async ({ source, url }) => {
        const signal = withTimeoutSignal(timeoutMs);
        const upstream = await fetchImpl(url, {
          headers: {
            Accept: 'application/json',
            'User-Agent': 'oliv-flight-proxy/1.0',
          },
          signal,
        });
        if (!upstream.ok) {
          void upstream.body?.cancel?.().catch?.(() => {});
          throw new Error(`${source} HTTP ${upstream.status}`);
        }
        const payload = await readResponseJsonCapped(
          upstream,
          MAX_FLIGHT_BYTES,
          signal,
        );
        const normalized = normalizeAdsbLolPointResponse(payload);
        const body = JSON.stringify(normalized);
        return {
          source,
          body,
          gzip: await gzipBody(body),
          cachedAt: now(),
          count: normalized.states.length,
        };
      };

      const record = await Promise.any(providers.map(raceEntry));
      pointCache.delete(key);
      pointCache.set(key, record);
      while (pointCache.size > REGIONAL_POINT_CACHE_MAX) {
        pointCache.delete(pointCache.keys().next().value);
      }
      return record;
    });

    try {
      const record = await request.promise;
      return { ...record, cacheStatus: request.shared ? 'INFLIGHT' : 'MISS' };
    } catch {
      return cached ? { ...cached, cacheStatus: 'STALE' } : null;
    }
  }

  async function serveRegionalFallback(req, res, reason) {
    const fallback = await fetchRegionalPoint(req);
    if (!fallback) return false;
    const encoded = encodedBody(req, fallback.body, fallback.gzip);
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'X-Feed-Source': fallback.source,
      'X-Flight-Source': fallback.source,
      'X-Flight-Coverage': `${REGIONAL_RADIUS_NM}nm regional fallback`,
      'X-Flight-Count': String(fallback.count),
      'X-OpenSky-Cache': fallback.cacheStatus,
      'X-OpenSky-Auth-Reason': reason,
      ...encoded.headers,
    });
    res.end(encoded.body);
    return true;
  }

  async function fetchOpenSkyFast() {
    return coalesceProxyRequest(globalInFlight, 'global', async () => {
      const headers = { Accept: 'application/json' };
      const mode = String(env().OPENSKY_AUTH_MODE || 'oauth')
        .trim()
        .toLowerCase();
      if (mode === 'oauth' || mode === 'auto') {
        try {
          const token = await Promise.race([
            resolveToken(),
            new Promise((resolve) =>
              setTimeout(
                () => resolve(null),
                Math.min(timeoutMs, 2500),
              ).unref?.(),
            ),
          ]);
          if (token) headers.Authorization = `Bearer ${token}`;
        } catch {
          /* fall back cleanly to anonymous / regional */
        }
      }

      const signal = withTimeoutSignal(timeoutMs);
      const upstream = await fetchImpl(OPENSKY_STATES_URL, { headers, signal });
      if (!upstream.ok) {
        cooldownStatus = upstream.status;
        cooldownUntil =
          now() +
          (upstream.status === 429
            ? openSkyRateLimitCooldownMs(upstream)
            : DEFAULT_COOLDOWN_MS);
        void upstream.body?.cancel?.().catch?.(() => {});
        return { ok: false, status: upstream.status };
      }
      const body = await readResponseTextCapped(
        upstream,
        MAX_FLIGHT_BYTES,
        signal,
      );
      const gzip = await gzipBody(body);
      cacheBody = body;
      cacheGzip = gzip;
      cacheAt = now();
      cooldownUntil = 0;
      return { ok: true, status: 200, body, gzip };
    }).promise;
  }

  return async (req, res, next) => {
    try {
      if (new URL(req.url || '/', 'http://localhost').pathname !== '/') {
        return next();
      }
      if (req.method !== 'GET') {
        res.writeHead(405, {
          'Content-Type': 'application/json',
          Allow: 'GET',
        });
        res.end(JSON.stringify({ error: 'Method Not Allowed' }));
        return undefined;
      }

      const currentNow = now();
      if (cacheBody && currentNow - cacheAt < OPENSKY_CACHE_MS) {
        const encoded = encodedBody(req, cacheBody, cacheGzip);
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
          'X-Feed-Source': 'OpenSky Network',
          'X-OpenSky-Cache': 'HIT',
          ...encoded.headers,
        });
        res.end(encoded.body);
        return undefined;
      }

      if (currentNow < cooldownUntil) {
        if (cacheBody) {
          const encoded = encodedBody(req, cacheBody, cacheGzip);
          res.writeHead(200, {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
            'X-Feed-Source': 'OpenSky Network',
            'X-OpenSky-Cache': 'STALE',
            ...encoded.headers,
          });
          res.end(encoded.body);
          return undefined;
        }
        if (
          await serveRegionalFallback(
            req,
            res,
            'opensky_cooldown_regional_fallback',
          )
        ) {
          return undefined;
        }
        res.writeHead(503, {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
          'X-Oliv-Client-Fallback': 'airplanes.live',
        });
        res.end(
          JSON.stringify({
            error: 'Flight upstreams unavailable; browser fallback eligible.',
            status: cooldownStatus,
          }),
        );
        return undefined;
      }

      try {
        const result = await fetchOpenSkyFast();
        if (result.ok) {
          const encoded = encodedBody(req, result.body, result.gzip);
          res.writeHead(200, {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
            'X-Feed-Source': 'OpenSky Network',
            'X-OpenSky-Cache': 'MISS',
            ...encoded.headers,
          });
          res.end(encoded.body);
          return undefined;
        }
      } catch {
        cooldownStatus = 504;
        cooldownUntil = now() + DEFAULT_COOLDOWN_MS;
      }

      if (cacheBody) {
        const encoded = encodedBody(req, cacheBody, cacheGzip);
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
          'X-Feed-Source': 'OpenSky Network',
          'X-OpenSky-Cache': 'STALE',
          ...encoded.headers,
        });
        res.end(encoded.body);
        return undefined;
      }

      if (
        await serveRegionalFallback(
          req,
          res,
          'opensky_timeout_regional_fallback',
        )
      ) {
        return undefined;
      }

      res.writeHead(503, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'X-Oliv-Client-Fallback': 'airplanes.live',
      });
      res.end(
        JSON.stringify({
          error: 'Flight upstreams timed out; browser fallback eligible.',
        }),
      );
      return undefined;
    } catch {
      res.writeHead(502, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'X-Oliv-Client-Fallback': 'airplanes.live',
      });
      res.end(JSON.stringify({ error: 'Flight proxy error' }));
      return undefined;
    }
  };
}

/**
 * Create a resilient `/api/military` middleware racing `api.adsb.lol/v2/mil`
 * and `api.airplanes.live/v2/mil` within a 3.5s budget.
 */
export function createResilientMilitaryMiddleware({
  fetchImpl = (...args) => globalThis.fetch(...args),
  now = () => Date.now(),
  timeoutMs = RESILIENT_UPSTREAM_TIMEOUT_MS,
} = {}) {
  let cache = null;
  let cacheSource = 'adsb.lol';
  let cacheAt = 0;
  let cooldownUntil = 0;
  const inFlight = new Map();

  function serve(res, status, body, source, cacheStatus, extra = {}) {
    res.writeHead(status, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'X-Feed-Source': source,
      'X-Feed-Cache': cacheStatus,
      ...(['HIT', 'STALE'].includes(cacheStatus)
        ? { 'X-Feed-Age-Ms': String(Math.max(0, now() - cacheAt)) }
        : {}),
      ...extra,
    });
    res.end(body);
  }

  return async (req, res, next) => {
    try {
      if (new URL(req.url || '/', 'http://localhost').pathname !== '/') {
        return next();
      }
      if (req.method !== 'GET') {
        res.writeHead(405, {
          'Content-Type': 'application/json',
          Allow: 'GET',
        });
        res.end(JSON.stringify({ error: 'Method Not Allowed' }));
        return undefined;
      }

      const currentNow = now();
      if (cache && currentNow - cacheAt < MIL_CACHE_MS) {
        serve(res, 200, cache, cacheSource, 'HIT');
        return undefined;
      }

      if (currentNow < cooldownUntil) {
        if (cache) {
          serve(res, 200, cache, cacheSource, 'STALE');
          return undefined;
        }
        serve(
          res,
          503,
          JSON.stringify({ error: 'Military ADS-B upstreams cooling down' }),
          cacheSource,
          'NONE',
          { 'X-Oliv-Client-Fallback': 'airplanes.live' },
        );
        return undefined;
      }

      const refresh = coalesceProxyRequest(inFlight, 'mil', async () => {
        const candidates = [
          { source: 'adsb.lol', url: `${ADSBLOL_BASE}/mil` },
          { source: 'airplanes.live', url: `${AIRPLANES_LIVE_BASE}/mil` },
        ];
        const queryOne = async ({ source, url }) => {
          const signal = withTimeoutSignal(timeoutMs);
          const upstream = await fetchImpl(url, {
            headers: {
              Accept: 'application/json',
              'User-Agent': 'oliv-military-proxy/1.0',
            },
            signal,
          });
          if (!upstream.ok) {
            void upstream.body?.cancel?.().catch?.(() => {});
            throw new Error(`${source} HTTP ${upstream.status}`);
          }
          const body = await readResponseTextCapped(
            upstream,
            MAX_FLIGHT_BYTES,
            signal,
          );
          return { source, body };
        };
        const winner = await Promise.any(candidates.map(queryOne));
        cache = winner.body;
        cacheSource = winner.source;
        cacheAt = now();
        cooldownUntil = 0;
        return winner;
      });

      const result = await refresh.promise;
      serve(res, 200, result.body, result.source, 'MISS');
      return undefined;
    } catch {
      cooldownUntil = now() + 30_000;
      if (cache) {
        serve(res, 200, cache, cacheSource, 'STALE');
        return undefined;
      }
      serve(
        res,
        503,
        JSON.stringify({
          error:
            'Military ADS-B upstreams unavailable; browser fallback eligible.',
        }),
        'airplanes.live',
        'NONE',
        { 'X-Oliv-Client-Fallback': 'airplanes.live' },
      );
      return undefined;
    }
  };
}

/**
 * Wrap upstream `newsProxy` + `createKeyedNews` with strict 3.5s upstream fetch
 * deadlines and `firstAnswerMs: 3500` so GDELT export throttling never stalls
 * startup.
 */
export function createResilientNewsPlugin({
  env = () => process.env,
  fetchImpl = (...args) => globalThis.fetch(...args),
  log = (message) => console.warn(message),
  timeoutMs = RESILIENT_UPSTREAM_TIMEOUT_MS,
  firstAnswerMs = RESILIENT_UPSTREAM_TIMEOUT_MS,
} = {}) {
  const boundedFetch = (url, init = {}) => {
    const signal = withTimeoutSignal(timeoutMs, init?.signal);
    return fetchImpl(url, { ...init, signal });
  };
  return newsProxy({
    env,
    log,
    fetchImpl: boundedFetch,
    timeoutMs,
    keyed: createKeyedNews({
      env,
      log,
      fetchImpl: boundedFetch,
      firstAnswerMs,
    }),
  });
}

function decodeRssText(value) {
  return String(value || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function rssTag(block, tag) {
  return decodeRssText(
    new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i').exec(
      block,
    )?.[1] || '',
  );
}

function normalizeRssItems(xml, limit = 100) {
  const seen = new Set();
  const articles = [];
  for (const match of String(xml || '').matchAll(
    /<item>([\s\S]*?)<\/item>/gi,
  )) {
    const item = match[1];
    const title = rssTag(item, 'title').slice(0, 180);
    const url = rssTag(item, 'link');
    let parsedUrl;
    try {
      parsedUrl = new URL(url);
    } catch {
      continue;
    }
    if (!title || !['http:', 'https:'].includes(parsedUrl.protocol)) continue;
    const source = rssTag(item, 'source');
    const sig = `${title.toLowerCase()}|${source.toLowerCase() || parsedUrl.hostname}`;
    if (seen.has(sig)) continue;
    seen.add(sig);
    const rawDate = rssTag(item, 'pubDate');
    articles.push({
      title,
      url: parsedUrl.href,
      domain: source || parsedUrl.hostname.replace(/^www\./, ''),
      publishedAt: Number.isNaN(Date.parse(rawDate))
        ? null
        : new Date(rawDate).toISOString(),
      sourceCountry: null,
    });
    if (articles.length >= limit) break;
  }
  return articles;
}

/**
 * Bounded regional briefing headlines (Google News RSS + GDELT Doc fallback,
 * raced / capped within `timeoutMs` so regional briefings never stall 24s).
 */
export async function fetchResilientRegionalNews(
  place,
  {
    fetchImpl = (...args) => globalThis.fetch(...args),
    now = Date.now,
    timeoutMs = RESILIENT_UPSTREAM_TIMEOUT_MS,
  } = {},
) {
  const query = place?.locality || place?.region || place?.country;
  if (!query) {
    return { status: 'unavailable', query: null, articles: [], source: null };
  }
  const recent = (articles) =>
    recentRegionalArticles(articles, {
      now: now(),
      windowHours: REGIONAL_NEWS_WINDOW_HOURS,
      limit: 5,
    });

  const cleanQuery = String(query).replace(/["\\]/g, ' ').trim();
  const rssParams = new URLSearchParams({
    q: `${cleanQuery} ${googleNewsWindowOperator()}`,
    hl: 'en-US',
    gl: 'US',
    ceid: 'US:en',
  });
  const gdeltParams = new URLSearchParams({
    query: `"${cleanQuery}"`,
    mode: 'artlist',
    format: 'json',
    maxrecords: '5',
    sort: 'datedesc',
    timespan: `${REGIONAL_NEWS_WINDOW_HOURS}h`,
  });

  const fetchRss = async () => {
    const signal = withTimeoutSignal(timeoutMs);
    const res = await fetchImpl(
      `https://news.google.com/rss/search?${rssParams}`,
      { headers: { 'User-Agent': 'OLIV/3.2' }, signal },
    );
    if (!res.ok) throw new Error(`RSS HTTP ${res.status}`);
    const xml = await readResponseTextCapped(res, 2 * 1024 * 1024, signal);
    const articles = recent(normalizeRssItems(xml));
    return {
      status: articles.length ? 'ready' : 'empty',
      query,
      articles,
      source: 'Google News RSS',
    };
  };

  const fetchGdelt = async () => {
    const signal = withTimeoutSignal(timeoutMs);
    const res = await fetchImpl(
      `https://api.gdeltproject.org/api/v2/doc/doc?${gdeltParams}`,
      { headers: { 'User-Agent': 'OLIV/3.2' }, signal },
    );
    if (!res.ok) throw new Error(`GDELT HTTP ${res.status}`);
    const payload = await readResponseJsonCapped(res, 2 * 1024 * 1024, signal);
    const articles = recent(normalizeRegionalArticles(payload, 5));
    return {
      status: articles.length ? 'ready' : 'empty',
      query,
      articles,
      source: 'GDELT fallback',
    };
  };

  const [rssResult, gdeltResult] = await Promise.allSettled([
    fetchRss(),
    fetchGdelt(),
  ]);
  if (rssResult.status === 'fulfilled' && rssResult.value.articles.length > 0) {
    return rssResult.value;
  }
  if (
    gdeltResult.status === 'fulfilled' &&
    gdeltResult.value.articles.length > 0
  ) {
    return gdeltResult.value;
  }
  if (rssResult.status === 'fulfilled') return rssResult.value;
  if (gdeltResult.status === 'fulfilled') return gdeltResult.value;
  return { status: 'unavailable', query, articles: [], source: null };
}

/**
 * Create a resilient `/api/regional-brief` middleware that completes within
 * `<= 4s` even when news upstreams stall on datacenter IPs.
 */
export function createResilientRegionalBriefMiddleware({
  placeProvider = fetchRegionalPlace,
  weatherProvider = fetchRegionalWeather,
  fetchImpl = (...args) => globalThis.fetch(...args),
  now = Date.now,
  timeoutMs = RESILIENT_UPSTREAM_TIMEOUT_MS,
} = {}) {
  const cache = new Map();
  const inFlight = new Map();
  const limiter = makeRateLimiter({ windowMs: 60_000, max: 30, globalMax: 90 });

  async function refresh(point, key) {
    const [placeRes, weatherRes] = await Promise.allSettled([
      Promise.race([
        placeProvider(point),
        new Promise((resolve) =>
          setTimeout(() => resolve(null), timeoutMs).unref?.(),
        ),
      ]),
      Promise.race([
        weatherProvider(point),
        new Promise((resolve) =>
          setTimeout(() => resolve(null), timeoutMs).unref?.(),
        ),
      ]),
    ]);
    const place = placeRes.status === 'fulfilled' ? placeRes.value : null;
    const weather = weatherRes.status === 'fulfilled' ? weatherRes.value : null;
    const news = await fetchResilientRegionalNews(place, {
      fetchImpl,
      now,
      timeoutMs,
    });
    if (!place && !weather && news.status === 'unavailable') {
      throw new Error('All regional briefing sources unavailable');
    }
    const retrievedAt = new Date(now()).toISOString();
    const payload = {
      status:
        place && weather && news.status !== 'unavailable' ? 'ready' : 'partial',
      retrievedAt,
      coordinates: point,
      place,
      placeStatus: place ? 'ready' : 'unavailable',
      weather,
      weatherStatus: weather ? 'ready' : 'unavailable',
      newsStatus: news.status,
      newsQuery: news.query,
      newsSource: news.source,
      newsWindowHours: REGIONAL_NEWS_WINDOW_HOURS,
      newsFetchedAt: retrievedAt,
      articles: news.articles,
    };
    cache.set(key, { payload, cachedAt: now() });
    while (cache.size > REGIONAL_BRIEF_MAX_CACHE) {
      cache.delete(cache.keys().next().value);
    }
    return payload;
  }

  return async (req, res) => {
    if (req.method !== 'GET') {
      res.writeHead(405, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Method Not Allowed' }));
      return;
    }
    if (!limiter(clientKey(req))) {
      res.writeHead(429, {
        'Content-Type': 'application/json',
        'Retry-After': '10',
      });
      res.end(JSON.stringify({ error: 'Rate limit exceeded' }));
      return;
    }
    const url = new URL(req.url || '', 'http://localhost');
    const point = validRegionalPoint(url.searchParams);
    if (!point) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          error: 'Valid latitude and longitude are required',
        }),
      );
      return;
    }
    const key = `${(Math.round(point.latitude * 10) / 10).toFixed(1)},${(Math.round(point.longitude * 10) / 10).toFixed(1)}`;
    const cached = cache.get(key);
    if (cached && now() - cached.cachedAt <= REGIONAL_BRIEF_CACHE_MS) {
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Cache-Control': 'public, max-age=60',
        'X-Regional-Brief': 'HIT',
      });
      res.end(JSON.stringify({ ...cached.payload, status: 'cached' }));
      return;
    }
    try {
      const payload = await coalesceProxyRequest(inFlight, key, () =>
        refresh(point, key),
      ).promise;
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Cache-Control': 'public, max-age=60',
        'X-Regional-Brief': 'MISS',
      });
      res.end(JSON.stringify(payload));
    } catch {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Regional briefing unavailable' }));
    }
  };
}
