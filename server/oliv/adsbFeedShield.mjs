/**
 * Stage 3.0.5 — Upstream-Verified Feed Stability & Zero-Contention Shields
 * (`server/oliv/adsbFeedShield.mjs`).
 *
 * Addresses official upstream findings without editing any tracked upstream file:
 *  1. Upstream Issue #2589 (`api.adsb.lol/v2/mil` UA hang -> 12s HTTP 502
 *     `LOAD FAILED`): coalesced `/api/military` shield (`30s` fresh cache,
 *     `15m` stale-if-error cache with `X-Data-Stale: 1`) routing primary
 *     queries to `https://opendata.adsb.fi/api/v2/mil` via the global `1.1s`
 *     serializer and failing over cleanly to `https://api.airplanes.live/v2/mil`
 *     (`3,500 ms` timeout).
 *  2. `adsbfi/opendata` compliance: single global `1,100 ms` serialized
 *     token-bucket queue across all `server/oliv/` callers, `User-Agent:
 *     OLIV-Planetary-Engine/3.0 (+https://github.com/quietobserver420/o.l.i.v.)`,
 *     `3,500 ms` timeout, `60s` backoff on `400/401/403/404/429` / `Retry-After`,
 *     and canonical `/api/v3/lat/{lat}/lon/{lon}/dist/{dist}` (`dist <= 250`).
 *  3. Open Waters `/v1/` `<= 8 req/min` token-bucket + `Retry-After`
 *     circuit-breaker + `120s` cache + same-MMSI coalescing so vessel track
 *     clicks never trip Open Waters' `12/min` cap or `Live Vessels: STALE`.
 *  4. Passive Server Response Tap capturing `/api/flights`, `/api/military`,
 *     and `/api/vessels` Express JSON snapshots into the bounded `<= 12 MB`
 *     server LRU with 15s throttled Upstash Redis batch flushing.
 */

import { gunzipSync } from 'node:zlib';
import {
  coalesceProxyRequest,
  readResponseJsonCapped,
} from '../providers/common/http.js';
import { createUpstashCache } from './upstashCache.mjs';

export const OLIV_PLANETARY_USER_AGENT =
  'OLIV-Planetary-Engine/3.0 (+https://github.com/quietobserver420/o.l.i.v.)';

export const ADSB_FI_SERIALIZER_INTERVAL_MS = 1_100;
export const ADSB_FI_REQUEST_TIMEOUT_MS = 3_500;
export const ADSB_FI_BACKOFF_MS = 60_000;
export const ADSB_FI_MAX_DIST_NM = 250;
export const ADSB_FI_V3_BASE = 'https://opendata.adsb.fi/api/v3';
export const ADSB_FI_V2_MIL_URL = 'https://opendata.adsb.fi/api/v2/mil';
export const AIRPLANES_LIVE_MIL_URL = 'https://api.airplanes.live/v2/mil';

export const MILITARY_FRESH_CACHE_MS = 30_000;
export const MILITARY_STALE_MAX_MS = 15 * 60_000;
export const MILITARY_FAILOVER_TIMEOUT_MS = 3_500;

export const OPENWATERS_TRACK_MAX_PER_MIN = 8;
export const OPENWATERS_TRACK_WINDOW_MS = 60_000;
export const OPENWATERS_TRACK_CACHE_TTL_MS = 120_000;
export const OPENWATERS_TRACK_DEFAULT_COOLDOWN_MS = 60_000;

export const OLIV_PASSIVE_TAP_RECORDED = Symbol.for(
  'oliv.passiveResponseTap.recorded',
);

const MAX_MIL_BYTES = 8 * 1024 * 1024;
const MAX_TAP_PAYLOAD_BYTES = 10 * 1024 * 1024;
const MAX_RETRY_AFTER_MS = 300_000;

function defaultSleep(ms) {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    t.unref?.();
  });
}

/**
 * Parse an HTTP `Retry-After` response header (numeric seconds or HTTP-date)
 * into bounded milliseconds, falling back to `fallbackMs`.
 */
export function parseRetryAfterMs(
  responseOrHeaders,
  fallbackMs = ADSB_FI_BACKOFF_MS,
  nowMs = Date.now(),
) {
  const headers = responseOrHeaders?.headers || responseOrHeaders;
  const raw =
    typeof headers?.get === 'function'
      ? headers.get('retry-after')
      : headers?.['retry-after'];
  if (!raw) return fallbackMs;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(
      MAX_RETRY_AFTER_MS,
      Math.max(fallbackMs, Math.ceil(seconds * 1000)),
    );
  }
  const dateMs = Date.parse(String(raw));
  if (Number.isFinite(dateMs) && dateMs > nowMs) {
    return Math.min(
      MAX_RETRY_AFTER_MS,
      Math.max(fallbackMs, Math.ceil(dateMs - nowMs)),
    );
  }
  return fallbackMs;
}

/**
 * Build a compliant `opendata.adsb.fi` `/api/v3/lat/{lat}/lon/{lon}/dist/{dist}`
 * URL with radius strictly clamped to `[10, 250]` nautical miles.
 */
export function buildAdsbFiV3GeoUrl(lat, lon, distNm = ADSB_FI_MAX_DIST_NM) {
  const latNum = Number(lat);
  const lonNum = Number(lon);
  const clampedDist = Math.max(
    10,
    Math.min(
      ADSB_FI_MAX_DIST_NM,
      Math.round(
        Number.isFinite(Number(distNm)) && Number(distNm) > 0
          ? Number(distNm)
          : ADSB_FI_MAX_DIST_NM,
      ),
    ),
  );
  return `${ADSB_FI_V3_BASE}/lat/${latNum}/lon/${lonNum}/dist/${clampedDist}`;
}

/**
 * Convert readsb `ac` / `aircraft` rows (from `/api/military` or readsb JSON)
 * into OpenSky-shaped state vectors compatible with `trackRecorder.recordFlightStates`.
 */
export function readsbAircraftToStateRows(acList, fallbackTimeSec = null) {
  if (!Array.isArray(acList) || acList.length === 0) return [];
  const nowSec = Number.isFinite(fallbackTimeSec)
    ? Math.floor(fallbackTimeSec)
    : Math.floor(Date.now() / 1000);
  const out = [];
  for (let i = 0; i < acList.length; i += 1) {
    const ac = acList[i];
    if (!ac || typeof ac !== 'object') continue;
    const hex = String(ac.hex || ac.icao || '')
      .trim()
      .toLowerCase();
    if (!/^[0-9a-f]{6}$/.test(hex)) continue;
    const lat = Number(ac.lat);
    const lon = Number(ac.lon);
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      Math.abs(lat) > 90 ||
      Math.abs(lon) > 180 ||
      (lat === 0 && lon === 0)
    ) {
      continue;
    }
    const callsign = String(ac.flight || ac.r || '')
      .trim()
      .toUpperCase();
    const seenPos = Number(ac.seen_pos ?? ac.seen ?? 0);
    const tsSec =
      Number.isFinite(seenPos) && seenPos >= 0 && seenPos < 3600
        ? Math.floor(nowSec - seenPos)
        : nowSec;
    const onGround = ac.alt_baro === 'ground';
    const rawBaroFt = onGround ? 0 : Number(ac.alt_baro ?? ac.alt_geom);
    const baroAltM =
      !onGround && Number.isFinite(rawBaroFt)
        ? Math.round(rawBaroFt * 0.3048)
        : 0;
    const velMps = Number.isFinite(Number(ac.gs))
      ? Number(ac.gs) * 0.514444
      : null;
    const trackDeg = Number.isFinite(Number(ac.track))
      ? Number(ac.track)
      : null;
    out.push([
      hex,
      callsign,
      '',
      tsSec,
      tsSec,
      lon,
      lat,
      baroAltM,
      onGround,
      velMps,
      trackDeg,
    ]);
  }
  return out;
}

/**
 * Create a single global serialized token-bucket queue for `opendata.adsb.fi`:
 *  - Enforces strict `>= 1,100 ms` spacing between consecutive HTTP requests.
 *  - Sends compliant `User-Agent: OLIV-Planetary-Engine/3.0 (+https://github.com/quietobserver420/o.l.i.v.)`.
 *  - Applies `3,500 ms` timeout per call.
 *  - Trips a `>= 60s` backoff on `429` (honoring `Retry-After`) and on
 *    `400/401/403/404` ban-counter status codes or timeouts.
 *  - Permanently blocks any accidental request to `globe.adsb.fi`.
 */
export function createAdsbFiSerializer({
  minIntervalMs = ADSB_FI_SERIALIZER_INTERVAL_MS,
  timeoutMs = ADSB_FI_REQUEST_TIMEOUT_MS,
  backoffMs = ADSB_FI_BACKOFF_MS,
  now = () => Date.now(),
  sleep = defaultSleep,
  fetchImpl = (...args) => globalThis.fetch(...args),
  userAgent = OLIV_PLANETARY_USER_AGENT,
} = {}) {
  const spacingMs = Math.max(
    ADSB_FI_SERIALIZER_INTERVAL_MS,
    Number(minIntervalMs) || ADSB_FI_SERIALIZER_INTERVAL_MS,
  );
  let lastRequestAt = -Infinity;
  let cooldownUntil = 0;
  let cooldownStatus = 0;
  let queueChain = Promise.resolve();
  let queueDepth = 0;
  let totalRequests = 0;
  let totalBlockedByCooldown = 0;
  let total429Count = 0;
  let lastSpacingMs = null;

  function isCoolingDown(atMs = now()) {
    return atMs < cooldownUntil;
  }

  function tripBackoff(statusCode, waitMs, atMs = now()) {
    const dur = Math.max(backoffMs, Number(waitMs) || backoffMs);
    cooldownUntil = Math.max(cooldownUntil, atMs + dur);
    cooldownStatus = Number(statusCode) || 429;
    if (statusCode === 429) total429Count += 1;
  }

  async function runSerialized(
    url,
    {
      fetchOverride = null,
      maxBytes = MAX_MIL_BYTES,
      rawResponse = false,
    } = {},
  ) {
    const href = String(url || '');
    // Permanently block all server requests to `globe.adsb.fi` (prevents 403 ban penalties)
    if (/(?:^|\/\/)globe\.adsb\.fi(?:\/|$)/i.test(href)) {
      return {
        ok: false,
        status: 403,
        blockedHost: true,
        data: null,
        response: null,
      };
    }
    if (isCoolingDown(now())) {
      totalBlockedByCooldown += 1;
      return {
        ok: false,
        status: cooldownStatus || 429,
        coolingDown: true,
        data: null,
        response: null,
      };
    }

    queueDepth += 1;
    let release;
    const prev = queueChain;
    queueChain = new Promise((resolve) => {
      release = resolve;
    });

    await prev;
    try {
      const beforeNow = now();
      if (isCoolingDown(beforeNow)) {
        totalBlockedByCooldown += 1;
        return {
          ok: false,
          status: cooldownStatus || 429,
          coolingDown: true,
          data: null,
          response: null,
        };
      }
      if (Number.isFinite(lastRequestAt)) {
        const elapsed = beforeNow - lastRequestAt;
        if (elapsed < spacingMs) {
          await sleep(spacingMs - elapsed);
        }
      }
      const dispatchAt = now();
      if (isCoolingDown(dispatchAt)) {
        totalBlockedByCooldown += 1;
        return {
          ok: false,
          status: cooldownStatus || 429,
          coolingDown: true,
          data: null,
          response: null,
        };
      }
      if (Number.isFinite(lastRequestAt)) {
        lastSpacingMs = dispatchAt - lastRequestAt;
      }
      lastRequestAt = dispatchAt;
      totalRequests += 1;

      const activeFetch =
        typeof fetchOverride === 'function' ? fetchOverride : fetchImpl;
      const signal = AbortSignal.timeout(timeoutMs);
      try {
        const resp = await activeFetch(href, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'User-Agent': userAgent,
          },
          signal,
        });
        if (!resp.ok) {
          if (resp.status === 429) {
            tripBackoff(429, parseRetryAfterMs(resp, backoffMs, now()), now());
          } else if (
            resp.status === 400 ||
            resp.status === 401 ||
            resp.status === 403 ||
            resp.status === 404
          ) {
            tripBackoff(resp.status, backoffMs, now());
          }
          if (!rawResponse) {
            void resp.body?.cancel?.().catch?.(() => {});
          }
          return {
            ok: false,
            status: resp.status,
            coolingDown: false,
            data: null,
            response: rawResponse ? resp : null,
          };
        }
        if (rawResponse) {
          return {
            ok: true,
            status: resp.status,
            coolingDown: false,
            data: null,
            response: resp,
          };
        }
        const data = await readResponseJsonCapped(resp, maxBytes, signal);
        return {
          ok: true,
          status: resp.status,
          coolingDown: false,
          data,
          response: null,
        };
      } catch {
        tripBackoff(504, backoffMs, now());
        return {
          ok: false,
          status: 504,
          coolingDown: false,
          timeout: true,
          data: null,
          response: null,
        };
      }
    } finally {
      queueDepth = Math.max(0, queueDepth - 1);
      release();
    }
  }

  return {
    fetchJson: (url, opts = {}) =>
      runSerialized(url, { ...opts, rawResponse: false }),
    fetchRaw: (url, opts = {}) =>
      runSerialized(url, { ...opts, rawResponse: true }),
    isCoolingDown,
    tripBackoff,
    reset() {
      lastRequestAt = -Infinity;
      cooldownUntil = 0;
      cooldownStatus = 0;
    },
    getStats(atMs = now()) {
      return {
        minIntervalMs: spacingMs,
        timeoutMs,
        backoffMs,
        queueDepth,
        totalRequests,
        totalBlockedByCooldown,
        total429Count,
        lastSpacingMs,
        coolingDown: atMs < cooldownUntil,
        cooldownStatus: atMs < cooldownUntil ? cooldownStatus : 0,
        cooldownRemainingMs: Math.max(0, cooldownUntil - atMs),
      };
    },
  };
}

/**
 * Create the non-invasive coalesced `/api/military` shield middleware mounted
 * ahead of `/api/military` (prevents Upstream Issue #2589 `adsb.lol` 12s hang
 * and `HTTP 502` `LOAD FAILED`):
 *  - Single-flight request coalescing (`coalesceProxyRequest`)
 *  - `30s` fresh cache + `15m` stale-if-error cache (`X-Data-Stale: 1`)
 *  - Primary: `https://opendata.adsb.fi/api/v2/mil` via global `1,100 ms` serializer
 *  - Failover: `https://api.airplanes.live/v2/mil` (`3,500 ms` timeout)
 */
export function createMilitaryShieldMiddleware({
  adsbFiSerializer = null,
  fetchImpl = (...args) => globalThis.fetch(...args),
  env = () => process.env,
  now = () => Date.now(),
  timeoutMs = MILITARY_FAILOVER_TIMEOUT_MS,
  freshCacheMs = MILITARY_FRESH_CACHE_MS,
  staleMaxMs = MILITARY_STALE_MAX_MS,
  airplanesCooldownMs = ADSB_FI_BACKOFF_MS,
  upstashCache = null,
  onMilitaryAircraft = null,
  userAgent = OLIV_PLANETARY_USER_AGENT,
} = {}) {
  const serializer =
    adsbFiSerializer || createAdsbFiSerializer({ fetchImpl, now, timeoutMs });
  const redis = upstashCache || createUpstashCache({ env, fetchImpl });

  let cacheBody = null;
  let cacheSource = 'adsb.fi';
  let cacheAt = 0;
  let cacheAircraftCount = 0;
  let airplanesCooldownUntil = 0;
  let coalescedHits = 0;
  let freshHits = 0;
  let staleServes = 0;
  let liveMisses = 0;
  let lastError = null;
  let lastLatencyMs = 0;
  const inFlight = new Map();

  function normalizeMilPayload(raw, sourceName) {
    const ac = Array.isArray(raw?.ac)
      ? raw.ac
      : Array.isArray(raw?.aircraft)
        ? raw.aircraft
        : [];
    const nowSec = Number.isFinite(Number(raw?.now))
      ? Number(raw.now)
      : Math.floor(now() / 1000);
    const normalized = {
      ...(raw && typeof raw === 'object' ? raw : {}),
      now: nowSec,
      total: ac.length,
      ac,
    };
    return {
      source: sourceName,
      ac,
      nowSec,
      body: JSON.stringify(normalized),
    };
  }

  async function queryAdsbFiV2Mil() {
    const res = await serializer.fetchJson(ADSB_FI_V2_MIL_URL, {
      fetchOverride: fetchImpl,
      maxBytes: MAX_MIL_BYTES,
    });
    if (!res.ok || !res.data || typeof res.data !== 'object') {
      return null;
    }
    return normalizeMilPayload(res.data, 'adsb.fi');
  }

  async function queryAirplanesLiveMil() {
    if (now() < airplanesCooldownUntil) return null;
    const signal = AbortSignal.timeout(timeoutMs);
    try {
      const resp = await fetchImpl(AIRPLANES_LIVE_MIL_URL, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'User-Agent': userAgent,
        },
        signal,
      });
      if (!resp.ok) {
        if (resp.status === 403 || resp.status === 429) {
          airplanesCooldownUntil =
            now() + parseRetryAfterMs(resp, airplanesCooldownMs, now());
        }
        void resp.body?.cancel?.().catch?.(() => {});
        return null;
      }
      const raw = await readResponseJsonCapped(resp, MAX_MIL_BYTES, signal);
      if (!raw || typeof raw !== 'object') return null;
      return normalizeMilPayload(raw, 'airplanes.live');
    } catch {
      return null;
    }
  }

  function serve(res, status, body, source, cacheStatus, extra = {}) {
    const ageMs = cacheAt > 0 ? Math.max(0, now() - cacheAt) : 0;
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Feed-Source': source,
      'X-Feed-Cache': cacheStatus,
      'X-Military-Shield': 'stage305-coalesced',
      ...(['HIT', 'STALE', 'UPSTASH-STALE'].includes(cacheStatus)
        ? { 'X-Feed-Age-Ms': String(ageMs) }
        : {}),
      ...(cacheStatus === 'STALE' || cacheStatus === 'UPSTASH-STALE'
        ? { 'X-Data-Stale': '1' }
        : {}),
      ...extra,
    });
    res.end(body);
  }

  const middleware = async (req, res, next) => {
    try {
      if (new URL(req.url || '/', 'http://localhost').pathname !== '/') {
        return next();
      }
      if (req.method !== 'GET') {
        res.writeHead(405, {
          'Content-Type': 'application/json; charset=utf-8',
          Allow: 'GET',
        });
        res.end(JSON.stringify({ error: 'Method Not Allowed' }));
        return undefined;
      }

      const currentNow = now();
      if (cacheBody && currentNow - cacheAt < freshCacheMs) {
        freshHits += 1;
        req[OLIV_PASSIVE_TAP_RECORDED] = true;
        serve(res, 200, cacheBody, cacheSource, 'HIT');
        return undefined;
      }

      const t0 = now();
      const refresh = coalesceProxyRequest(inFlight, 'mil', async () => {
        let winner = await queryAdsbFiV2Mil();
        if (!winner) {
          winner = await queryAirplanesLiveMil();
        }
        if (!winner) {
          throw new Error('Military ADS-B shield upstreams unavailable');
        }
        cacheBody = winner.body;
        cacheSource = winner.source;
        cacheAt = now();
        cacheAircraftCount = winner.ac.length;
        lastError = null;
        lastLatencyMs = Math.max(0, now() - t0);
        if (typeof onMilitaryAircraft === 'function' && winner.ac.length > 0) {
          try {
            onMilitaryAircraft(winner.ac, winner.nowSec, winner.source);
          } catch {
            /* non-fatal passive tap hook */
          }
        }
        if (redis.isEnabled()) {
          void redis.setJson(
            'military:shield:v2',
            {
              source: winner.source,
              body: winner.body,
              cachedAt: cacheAt,
              count: winner.ac.length,
            },
            Math.round(staleMaxMs / 1000),
          );
        }
        return winner;
      });
      if (refresh.shared) coalescedHits += 1;

      const result = await refresh.promise;
      liveMisses += 1;
      req[OLIV_PASSIVE_TAP_RECORDED] = true;
      serve(
        res,
        200,
        result.body,
        result.source,
        refresh.shared ? 'INFLIGHT' : 'MISS',
      );
      return undefined;
    } catch (err) {
      lastError = String(err?.message || 'upstream_unavailable');
      const currentNow = now();
      if (cacheBody && currentNow - cacheAt <= staleMaxMs) {
        staleServes += 1;
        req[OLIV_PASSIVE_TAP_RECORDED] = true;
        serve(res, 200, cacheBody, cacheSource, 'STALE');
        return undefined;
      }
      if (redis.isEnabled()) {
        try {
          const remote = await redis.getJson('military:shield:v2');
          if (
            remote &&
            typeof remote.body === 'string' &&
            currentNow - Number(remote.cachedAt || 0) <= staleMaxMs
          ) {
            cacheBody = remote.body;
            cacheSource = remote.source || 'adsb.fi';
            cacheAt = Number(remote.cachedAt || currentNow);
            cacheAircraftCount = Number(remote.count || 0);
            staleServes += 1;
            req[OLIV_PASSIVE_TAP_RECORDED] = true;
            serve(res, 200, cacheBody, cacheSource, 'UPSTASH-STALE');
            return undefined;
          }
        } catch {
          /* non-fatal redis stale lookup */
        }
      }
      // Never return HTTP 502 LOAD FAILED when military upstreams hiccup cold:
      // emit clean 200 stale empty payload with X-Data-Stale: 1 so the globe HUD stays healthy.
      staleServes += 1;
      req[OLIV_PASSIVE_TAP_RECORDED] = true;
      serve(
        res,
        200,
        JSON.stringify({
          ac: [],
          now: Math.floor(currentNow / 1000),
          total: 0,
          stale: true,
        }),
        'adsb.fi',
        'STALE',
      );
      return undefined;
    }
  };

  middleware.getHealth = (atMs = now()) => {
    const cacheAgeMs = cacheAt > 0 ? Math.max(0, atMs - cacheAt) : null;
    const isFresh = cacheAgeMs !== null && cacheAgeMs < freshCacheMs;
    const isStaleUsable = cacheAgeMs !== null && cacheAgeMs <= staleMaxMs;
    return {
      ok: true,
      shield: 'military-coalesced-v305',
      primaryUrl: ADSB_FI_V2_MIL_URL,
      failoverUrl: AIRPLANES_LIVE_MIL_URL,
      cacheSource: cacheBody ? cacheSource : null,
      cacheFresh: isFresh,
      cacheStaleUsable: isStaleUsable,
      cacheAgeMs,
      aircraftCount: cacheAircraftCount,
      freshCacheMs,
      staleMaxMs,
      freshHits,
      coalescedHits,
      liveMisses,
      staleServes,
      lastLatencyMs,
      lastError,
      adsbFiSerializer: serializer.getStats(atMs),
      airplanesCooldownRemainingMs: Math.max(0, airplanesCooldownUntil - atMs),
    };
  };

  middleware.clearCache = () => {
    cacheBody = null;
    cacheAt = 0;
    cacheAircraftCount = 0;
    airplanesCooldownUntil = 0;
    lastError = null;
  };

  return middleware;
}

/**
 * Create a strict Open Waters `/v1/` track rate-limit guard:
 *  - Rolling `<= 8 req/min` token bucket (safely below Open Waters' `12/min` track cap)
 *  - `Retry-After` / `429` circuit-breaker
 *  - `120s` per-MMSI track result cache
 *  - Single-flight same-MMSI request coalescing
 */
export function createOpenWatersTrackGuard({
  maxPerMin = OPENWATERS_TRACK_MAX_PER_MIN,
  windowMs = OPENWATERS_TRACK_WINDOW_MS,
  cacheTtlMs = OPENWATERS_TRACK_CACHE_TTL_MS,
  defaultCooldownMs = OPENWATERS_TRACK_DEFAULT_COOLDOWN_MS,
  now = () => Date.now(),
} = {}) {
  const limit = Math.max(
    1,
    Math.min(OPENWATERS_TRACK_MAX_PER_MIN, Number(maxPerMin) || 8),
  );
  const requestTimestamps = [];
  const trackCache = new Map();
  const inFlight = new Map();
  let cooldownUntil = 0;
  let rateCappedCount = 0;
  let upstreamAllowedCount = 0;

  function pruneWindow(atMs) {
    const cutoff = atMs - windowMs;
    while (requestTimestamps.length > 0 && requestTimestamps[0] <= cutoff) {
      requestTimestamps.shift();
    }
  }

  function isCoolingDown(atMs = now()) {
    return atMs < cooldownUntil;
  }

  function remainingTokens(atMs = now()) {
    pruneWindow(atMs);
    return Math.max(0, limit - requestTimestamps.length);
  }

  function tryConsume(atMs = now()) {
    if (isCoolingDown(atMs)) {
      rateCappedCount += 1;
      return false;
    }
    pruneWindow(atMs);
    if (requestTimestamps.length >= limit) {
      rateCappedCount += 1;
      return false;
    }
    requestTimestamps.push(atMs);
    upstreamAllowedCount += 1;
    return true;
  }

  function tripCooldown(responseOrMs, atMs = now()) {
    const waitMs =
      typeof responseOrMs === 'number' && Number.isFinite(responseOrMs)
        ? Math.max(defaultCooldownMs, responseOrMs)
        : parseRetryAfterMs(responseOrMs, defaultCooldownMs, atMs);
    cooldownUntil = Math.max(cooldownUntil, atMs + waitMs);
    return cooldownUntil;
  }

  function getCached(mmsi, atMs = now()) {
    const key = String(mmsi || '').replace(/\D/g, '');
    if (!key) return null;
    const hit = trackCache.get(key);
    if (!hit) return null;
    if (atMs - hit.cachedAt >= cacheTtlMs) {
      trackCache.delete(key);
      return null;
    }
    return hit.value;
  }

  function setCached(mmsi, value, atMs = now()) {
    const key = String(mmsi || '').replace(/\D/g, '');
    if (!key) return;
    trackCache.delete(key);
    trackCache.set(key, { value, cachedAt: atMs });
    while (trackCache.size > 512) {
      trackCache.delete(trackCache.keys().next().value);
    }
  }

  function coalesce(mmsi, fn) {
    const key = String(mmsi || '').replace(/\D/g, '');
    return coalesceProxyRequest(inFlight, key || 'mmsi', fn);
  }

  return {
    tryConsume,
    isCoolingDown,
    remainingTokens,
    tripCooldown,
    getCached,
    setCached,
    coalesce,
    reset() {
      requestTimestamps.length = 0;
      trackCache.clear();
      inFlight.clear();
      cooldownUntil = 0;
      rateCappedCount = 0;
      upstreamAllowedCount = 0;
    },
    getStats(atMs = now()) {
      pruneWindow(atMs);
      return {
        maxPerMin: limit,
        windowMs,
        cacheTtlMs,
        usedInWindow: requestTimestamps.length,
        remainingTokens: Math.max(0, limit - requestTimestamps.length),
        coolingDown: atMs < cooldownUntil,
        cooldownRemainingMs: Math.max(0, cooldownUntil - atMs),
        cacheEntries: trackCache.size,
        inFlightCount: inFlight.size,
        upstreamAllowedCount,
        rateCappedCount,
      };
    },
  };
}

/**
 * Create a non-invasive Passive Server Response Tap middleware capturing
 * flight (`/api/flights`, `/api/military`) and vessel (`/api/vessels`) JSON
 * snapshots flowing through Express responses into the bounded `<= 12 MB`
 * server LRU (`trackRecorder`) with throttled `15s` Upstash Redis batch flush.
 */
export function createPassiveResponseTapMiddleware({
  trackRecorder = null,
  onFlightStates = null,
  onVesselRows = null,
  now = () => Date.now(),
} = {}) {
  let tappedFlightsResponses = 0;
  let tappedMilitaryResponses = 0;
  let tappedVesselResponses = 0;
  let tappedContactsTotal = 0;

  function classifyTapRoute(req) {
    const raw = String(req.originalUrl || req.url || '/');
    const pathname = raw.split(/[?#]/, 1)[0].toLowerCase();
    if (pathname === '/api/flights' || pathname === '/api/flights/') {
      return 'flights';
    }
    if (pathname === '/api/military' || pathname === '/api/military/') {
      return 'military';
    }
    if (pathname === '/api/vessels' || pathname === '/api/vessels/') {
      return 'vessels';
    }
    return null;
  }

  function decodeAndTap(kind, rawBuf, encodingHeader) {
    if (
      !rawBuf ||
      rawBuf.length === 0 ||
      rawBuf.length > MAX_TAP_PAYLOAD_BYTES
    ) {
      return;
    }
    try {
      let buf = rawBuf;
      const enc = String(encodingHeader || '').toLowerCase();
      if (enc.includes('gzip')) {
        buf = gunzipSync(rawBuf);
      } else if (enc.includes('br')) {
        return; // static assets only; JSON API responses use plain or gzip
      }
      const parsed = JSON.parse(buf.toString('utf8'));
      const tsMs = now();
      if (kind === 'flights' && Array.isArray(parsed?.states)) {
        tappedFlightsResponses += 1;
        const n = trackRecorder?.recordFlightStates?.(parsed.states, tsMs) || 0;
        tappedContactsTotal += n;
        onFlightStates?.(parsed.states, parsed.time, 'passive_flights_tap');
      } else if (kind === 'military') {
        const acList = Array.isArray(parsed?.ac)
          ? parsed.ac
          : Array.isArray(parsed?.aircraft)
            ? parsed.aircraft
            : [];
        if (acList.length > 0) {
          tappedMilitaryResponses += 1;
          const rows = readsbAircraftToStateRows(acList, parsed?.now);
          const n = trackRecorder?.recordFlightStates?.(rows, tsMs) || 0;
          tappedContactsTotal += n;
          onFlightStates?.(rows, parsed?.now, 'passive_military_tap');
        }
      } else if (kind === 'vessels' && Array.isArray(parsed?.rows)) {
        tappedVesselResponses += 1;
        const n = trackRecorder?.recordVesselRows?.(parsed.rows, tsMs) || 0;
        tappedContactsTotal += n;
        onVesselRows?.(parsed.rows, tsMs);
      }
    } catch {
      /* never disrupt HTTP response flow on non-JSON or truncated body */
    }
  }

  const middleware = (req, res, next) => {
    if (req.method !== 'GET') return next();
    const kind = classifyTapRoute(req);
    if (!kind) return next();

    const chunks = [];
    let totalBytes = 0;
    let overflowed = false;
    let recordedStatus = 200;
    let recordedHeaders = null;

    const origWriteHead = res.writeHead?.bind(res);
    const origWrite = res.write?.bind(res);
    const origEnd = res.end?.bind(res);

    if (origWriteHead) {
      res.writeHead = (statusCode, reasonOrHeaders, maybeHeaders) => {
        recordedStatus = Number(statusCode) || 200;
        if (reasonOrHeaders && typeof reasonOrHeaders === 'object') {
          recordedHeaders = reasonOrHeaders;
        } else if (maybeHeaders && typeof maybeHeaders === 'object') {
          recordedHeaders = maybeHeaders;
        }
        return origWriteHead(statusCode, reasonOrHeaders, maybeHeaders);
      };
    }

    const pushChunk = (chunk, encoding) => {
      if (overflowed || !chunk || req[OLIV_PASSIVE_TAP_RECORDED]) return;
      const b = Buffer.isBuffer(chunk)
        ? chunk
        : Buffer.from(
            String(chunk),
            typeof encoding === 'string' ? encoding : 'utf8',
          );
      totalBytes += b.length;
      if (totalBytes > MAX_TAP_PAYLOAD_BYTES) {
        overflowed = true;
        chunks.length = 0;
        return;
      }
      chunks.push(b);
    };

    if (origWrite) {
      res.write = (chunk, encoding, cb) => {
        pushChunk(chunk, encoding);
        return origWrite(chunk, encoding, cb);
      };
    }

    if (origEnd) {
      res.end = (chunk, encoding, cb) => {
        if (
          chunk !== undefined &&
          chunk !== null &&
          typeof chunk !== 'function'
        ) {
          pushChunk(chunk, typeof encoding === 'string' ? encoding : 'utf8');
        }
        const status = recordedStatus || res.statusCode || 200;
        if (
          !overflowed &&
          !req[OLIV_PASSIVE_TAP_RECORDED] &&
          status >= 200 &&
          status < 300 &&
          chunks.length > 0
        ) {
          const contentEnc =
            recordedHeaders?.['Content-Encoding'] ??
            recordedHeaders?.['content-encoding'] ??
            res.getHeader?.('content-encoding') ??
            '';
          const buf = chunks.length === 1 ? chunks[0] : Buffer.concat(chunks);
          req[OLIV_PASSIVE_TAP_RECORDED] = true;
          decodeAndTap(kind, buf, contentEnc);
        }
        return origEnd(chunk, encoding, cb);
      };
    }

    return next();
  };

  middleware.getStats = () => ({
    tappedFlightsResponses,
    tappedMilitaryResponses,
    tappedVesselResponses,
    tappedContactsTotal,
  });

  return middleware;
}
