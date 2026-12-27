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

import { brotliDecompressSync, gunzipSync, inflateSync } from 'node:zlib';
import {
  GNSS_CLASSIFIER,
  normalizeGnssAircraft,
} from '../../src/layers/gnss/records.js';
import {
  coalesceProxyRequest,
  readResponseJsonCapped,
} from '../providers/common/http.js';
import { gnssIntegrityAnchor } from '../providers/gnssIntegrity.js';
import { createUpstashCache } from './upstashCache.mjs';

export const OLIV_PLANETARY_USER_AGENT =
  'OLIV-Planetary-Engine/3.0 (+https://github.com/quietobserver420/o.l.i.v.)';

export const ADSB_FI_SERIALIZER_INTERVAL_MS = 1_100;
export const ADSB_FI_REQUEST_TIMEOUT_MS = 3_500;
export const ADSB_FI_BACKOFF_MS = 60_000;
export const ADSB_FI_FLIGHTS_CLEARANCE_MS = 1_350;
export const ADSB_FI_SOFT_429_RETRY_MS = 3_000;
export const ADSB_FI_SOFT_429_JITTER_MS = 500;
export const ADSB_FI_ESCALATED_429_COOLDOWN_MS = 30_000;
export const ADSB_FI_429_ESCALATION_COUNT = 3;
export const ADSB_FI_MAX_DIST_NM = 250;
export const ADSB_FI_V3_BASE = 'https://opendata.adsb.fi/api/v3';
export const ADSB_FI_V2_MIL_URL = 'https://opendata.adsb.fi/api/v2/mil';
export const ADSB_LOL_V2_MIL_URL = 'https://api.adsb.lol/v2/mil';
export const AIRPLANES_LIVE_MIL_URL = 'https://api.airplanes.live/v2/mil';
export const ADSB_ONE_MIL_URL = 'https://api.adsb.one/v2/mil';

export const ADSB_LOL_MIL_DAILY_BUDGET = 500;
export const MILITARY_AUTH_LOCKOUT_BASE_MS = 6 * 3_600_000; // 6h on HTTP 401/403
export const MILITARY_AUTH_LOCKOUT_MAX_MS = 24 * 3_600_000; // exponential cap 24h
export const MILITARY_FRESH_CACHE_MS = 30_000;
export const MILITARY_STALE_HEADER_THRESHOLD_MS = 120_000;
export const MILITARY_STALE_HEADER_AGE_MS = MILITARY_STALE_HEADER_THRESHOLD_MS;
export const MILITARY_STALE_MAX_MS = 15 * 60_000;
export const MILITARY_FAILOVER_TIMEOUT_MS = 3_800;
export const MILITARY_PROVIDER_MIN_INTERVAL_MS = 1_100;

export const GNSS_FRESH_CACHE_MS = 60_000;
export const GNSS_STALE_MAX_MS = 15 * 60_000;
export const GNSS_CACHE_MAX_ANCHORS = 64;

export const SMART_LAYER_SHIELD_PREFIXES = Object.freeze([
  '/api/gnss-integrity',
  '/api/military',
  '/api/flights',
  '/api/cctv',
  '/api/transit',
  '/api/gbfs',
  '/api/air-quality',
  '/api/news',
]);
export const SMART_LAYER_SHIELD_STALE_TTL_MS = 15 * 60_000;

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

function readRetryAfterRaw(responseOrHeaders) {
  const headers = responseOrHeaders?.headers || responseOrHeaders;
  return typeof headers?.get === 'function'
    ? headers.get('retry-after')
    : headers?.['retry-after'];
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
  const raw = readRetryAfterRaw(responseOrHeaders);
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
 * Stage 3.0.9 — Strictly validate `opendata.adsb.fi` `/api/v3/lat/{lat}/lon/{lon}/dist/{dist}`
 * parameters locally before issuing any HTTP request (rejects NaN / out-of-range
 * coordinates so `400`/`404` never count toward temporary IP limits).
 */
export function validateAdsbFiGeoParams(
  lat,
  lon,
  distNm = ADSB_FI_MAX_DIST_NM,
) {
  if (
    lat === null ||
    lat === undefined ||
    lat === '' ||
    lon === null ||
    lon === undefined ||
    lon === ''
  ) {
    return { valid: false, reason: 'missing_coordinates' };
  }
  const latNum = Number(lat);
  const lonNum = Number(lon);
  if (!Number.isFinite(latNum) || latNum < -90 || latNum > 90) {
    return { valid: false, reason: 'invalid_lat' };
  }
  if (!Number.isFinite(lonNum) || lonNum < -180 || lonNum > 180) {
    return { valid: false, reason: 'invalid_lon' };
  }
  const distRaw =
    distNm === null || distNm === undefined || distNm === ''
      ? ADSB_FI_MAX_DIST_NM
      : Number(distNm);
  if (!Number.isFinite(distRaw) || distRaw <= 0) {
    return { valid: false, reason: 'invalid_dist' };
  }
  const distInt = Math.max(
    1,
    Math.min(ADSB_FI_MAX_DIST_NM, Math.round(distRaw)),
  );
  return {
    valid: true,
    lat: latNum.toFixed(4),
    lon: lonNum.toFixed(4),
    dist: distInt,
  };
}

/**
 * Verify a candidate `opendata.adsb.fi` `/api/v3/lat/.../lon/.../dist/...` URL
 * carries strictly finite `lat` (`[-90, 90]`), `lon` (`[-180, 180]`), and
 * integer `dist` (`1..250`).
 */
export function isValidAdsbFiV3GeoUrl(href) {
  const s = String(href || '').trim();
  const match = s.match(
    /\/api\/v3\/lat\/([^/]+)\/lon\/([^/]+)\/dist\/([^/?#]+)(?:[/?#]|$)/i,
  );
  if (!match) return false;
  const latStr = match[1];
  const lonStr = match[2];
  const distStr = match[3];
  if (!/^-?\d+(?:\.\d+)?$/.test(latStr) || !/^-?\d+(?:\.\d+)?$/.test(lonStr)) {
    return false;
  }
  if (!/^\d+$/.test(distStr)) {
    return false;
  }
  const latNum = Number(latStr);
  const lonNum = Number(lonStr);
  const distNum = Number(distStr);
  return (
    Number.isFinite(latNum) &&
    latNum >= -90 &&
    latNum <= 90 &&
    Number.isFinite(lonNum) &&
    lonNum >= -180 &&
    lonNum <= 180 &&
    Number.isInteger(distNum) &&
    distNum >= 1 &&
    distNum <= ADSB_FI_MAX_DIST_NM
  );
}

/**
 * Build a compliant `opendata.adsb.fi` `/api/v3/lat/{lat}/lon/{lon}/dist/{dist}`
 * URL with `lat`/`lon` formatted to 4 decimals and integer `dist` strictly
 * clamped to `[1, 250]` nautical miles. Returns `null` on malformed inputs.
 */
export function buildAdsbFiV3GeoUrl(lat, lon, distNm = ADSB_FI_MAX_DIST_NM) {
  const checked = validateAdsbFiGeoParams(lat, lon, distNm);
  if (!checked.valid) return null;
  return `${ADSB_FI_V3_BASE}/lat/${checked.lat}/lon/${checked.lon}/dist/${checked.dist}`;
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
 *  - Tracks passive `/api/flights` start/end timestamps so `/api/military`
 *    requests stagger `>= 1,350 ms` clear of `/api/flights` traffic.
 *  - Sends compliant `User-Agent: OLIV-Planetary-Engine/3.0 (+https://github.com/quietobserver420/o.l.i.v.)`.
 *  - Applies `3,500 ms` default timeout (overrideable per call).
 *  - On `429` without explicit `Retry-After`: uses a `3,000 ms` jittered retry,
 *    escalating to `30s` only after `3` consecutive `429`s (honoring explicit
 *    `Retry-After` when present, and keeping `60s` backoff on `400/401/403/404`).
 *  - Permanently blocks any accidental request to `globe.adsb.fi`.
 */
export function createAdsbFiSerializer({
  minIntervalMs = ADSB_FI_SERIALIZER_INTERVAL_MS,
  timeoutMs = ADSB_FI_REQUEST_TIMEOUT_MS,
  backoffMs = ADSB_FI_BACKOFF_MS,
  flightsClearanceMs = ADSB_FI_FLIGHTS_CLEARANCE_MS,
  soft429RetryMs = ADSB_FI_SOFT_429_RETRY_MS,
  soft429JitterMs = ADSB_FI_SOFT_429_JITTER_MS,
  escalated429CooldownMs = ADSB_FI_ESCALATED_429_COOLDOWN_MS,
  escalation429Count = ADSB_FI_429_ESCALATION_COUNT,
  now = () => Date.now(),
  sleep = defaultSleep,
  random = () => Math.random(),
  fetchImpl = (...args) => globalThis.fetch(...args),
  userAgent = OLIV_PLANETARY_USER_AGENT,
} = {}) {
  const spacingMs = Math.max(
    ADSB_FI_SERIALIZER_INTERVAL_MS,
    Number(minIntervalMs) || ADSB_FI_SERIALIZER_INTERVAL_MS,
  );
  const clearanceMs = Math.max(
    0,
    Number.isFinite(Number(flightsClearanceMs))
      ? Number(flightsClearanceMs)
      : ADSB_FI_FLIGHTS_CLEARANCE_MS,
  );
  let lastRequestAt = -Infinity;
  let cooldownUntil = 0;
  let cooldownStatus = 0;
  let consecutive429Count = 0;
  let flightsInFlightCount = 0;
  let lastFlightsStartAt = -Infinity;
  let lastFlightsEndAt = -Infinity;
  let queueChain = Promise.resolve();
  let queueDepth = 0;
  let totalRequests = 0;
  let totalBlockedByCooldown = 0;
  let total429Count = 0;
  let lastSpacingMs = null;

  function isCoolingDown(atMs = now()) {
    return atMs < cooldownUntil;
  }

  function tripBackoff(
    statusCode,
    waitMs,
    atMs = now(),
    { exactDuration = false } = {},
  ) {
    const rawWait = Number(waitMs);
    const dur = exactDuration
      ? Math.max(0, Number.isFinite(rawWait) ? rawWait : backoffMs)
      : Math.max(backoffMs, Number.isFinite(rawWait) ? rawWait : backoffMs);
    cooldownUntil = Math.max(cooldownUntil, atMs + dur);
    cooldownStatus = Number(statusCode) || 429;
    if (statusCode === 429) total429Count += 1;
  }

  function noteFlightsStart(atMs = now()) {
    flightsInFlightCount += 1;
    if (Number.isFinite(atMs)) {
      lastFlightsStartAt = Math.max(lastFlightsStartAt, atMs);
    }
  }

  function noteFlightsEnd(atMs = now()) {
    flightsInFlightCount = Math.max(0, flightsInFlightCount - 1);
    if (Number.isFinite(atMs)) {
      lastFlightsEndAt = Math.max(lastFlightsEndAt, atMs);
    }
  }

  function latestFlightsActivityAt() {
    return Math.max(lastFlightsStartAt, lastFlightsEndAt);
  }

  function compute429WaitMs(resp, atMs) {
    consecutive429Count += 1;
    const rawRetryAfter = readRetryAfterRaw(resp);
    if (rawRetryAfter) {
      return {
        waitMs: parseRetryAfterMs(resp, backoffMs, atMs),
        exactDuration: false,
      };
    }
    if (consecutive429Count >= escalation429Count) {
      return { waitMs: escalated429CooldownMs, exactDuration: true };
    }
    const jitter = Math.floor(
      Math.max(0, Math.min(0.9999, Number(random()) || 0)) * soft429JitterMs,
    );
    return { waitMs: soft429RetryMs + jitter, exactDuration: true };
  }

  async function runSerialized(
    url,
    {
      fetchOverride = null,
      maxBytes = MAX_MIL_BYTES,
      rawResponse = false,
      timeoutOverrideMs = null,
      respectFlightsClearance = false,
    } = {},
  ) {
    const href = String(url || '').trim();
    if (
      !href ||
      (/\/api\/v3\/lat\//i.test(href) && !isValidAdsbFiV3GeoUrl(href))
    ) {
      return {
        ok: false,
        status: 400,
        localValidationRejected: true,
        coolingDown: false,
        data: null,
        response: null,
      };
    }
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
      let requiredWaitMs = 0;
      if (Number.isFinite(lastRequestAt)) {
        const elapsed = beforeNow - lastRequestAt;
        if (elapsed < spacingMs) {
          requiredWaitMs = Math.max(requiredWaitMs, spacingMs - elapsed);
        }
      }
      if (respectFlightsClearance && clearanceMs > 0) {
        const lastFlightAt = latestFlightsActivityAt();
        if (Number.isFinite(lastFlightAt)) {
          const flightElapsed = beforeNow - lastFlightAt;
          if (flightElapsed < clearanceMs) {
            requiredWaitMs = Math.max(
              requiredWaitMs,
              clearanceMs - flightElapsed,
            );
          }
        }
      }
      if (requiredWaitMs > 0) {
        await sleep(requiredWaitMs);
      }
      if (respectFlightsClearance && clearanceMs > 0) {
        const afterSleepNow = now();
        const latestFlightAt = latestFlightsActivityAt();
        if (Number.isFinite(latestFlightAt)) {
          const remainingClearance =
            clearanceMs - (afterSleepNow - latestFlightAt);
          if (remainingClearance > 0) {
            await sleep(Math.min(clearanceMs, remainingClearance));
          }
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
      const effectiveTimeoutMs =
        timeoutOverrideMs !== null &&
        Number.isFinite(Number(timeoutOverrideMs)) &&
        Number(timeoutOverrideMs) > 0
          ? Number(timeoutOverrideMs)
          : timeoutMs;
      const signal = AbortSignal.timeout(effectiveTimeoutMs);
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
            const atMs = now();
            const { waitMs, exactDuration } = compute429WaitMs(resp, atMs);
            tripBackoff(429, waitMs, atMs, { exactDuration });
          } else if (
            resp.status === 502 ||
            resp.status === 503 ||
            resp.status === 504
          ) {
            tripBackoff(resp.status, backoffMs, now());
          }
          // Stage 3.0.9: NEVER enter SERIALIZER_COOLDOWN on HTTP 400 or 404.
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
        consecutive429Count = 0;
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
    noteFlightsStart,
    noteFlightsEnd,
    isCoolingDown,
    tripBackoff,
    reset() {
      lastRequestAt = -Infinity;
      cooldownUntil = 0;
      cooldownStatus = 0;
      consecutive429Count = 0;
      flightsInFlightCount = 0;
      lastFlightsStartAt = -Infinity;
      lastFlightsEndAt = -Infinity;
    },
    getStats(atMs = now()) {
      return {
        minIntervalMs: spacingMs,
        flightsClearanceMs: clearanceMs,
        timeoutMs,
        backoffMs,
        queueDepth,
        totalRequests,
        totalBlockedByCooldown,
        total429Count,
        consecutive429Count,
        flightsInFlightCount,
        lastFlightsStartAt: Number.isFinite(lastFlightsStartAt)
          ? lastFlightsStartAt
          : null,
        lastFlightsEndAt: Number.isFinite(lastFlightsEndAt)
          ? lastFlightsEndAt
          : null,
        lastSpacingMs,
        coolingDown: atMs < cooldownUntil,
        cooldownStatus: atMs < cooldownUntil ? cooldownStatus : 0,
        cooldownRemainingMs: Math.max(0, cooldownUntil - atMs),
      };
    },
  };
}

/**
 * Inspect a readsb military JSON payload and detect soft rate-limit / error
 * responses (e.g. `{ msg: "rate-limit", aircraft: [] }`, `{ error: "..." }`)
 * while preserving normal readsb `{ msg: "No error", ac: [...] }` responses.
 */
export function isMilitarySoftMissPayload(raw) {
  if (!raw || typeof raw !== 'object') {
    return { softMiss: true, reason: 'non_object', ac: [] };
  }
  const ac = Array.isArray(raw.ac)
    ? raw.ac
    : Array.isArray(raw.aircraft)
      ? raw.aircraft
      : null;
  const msg = String(raw.msg || '').trim();
  const err = String(raw.error || '').trim();
  const isNormalMsg = !msg || /^no\s+error$/i.test(msg);
  const msgLooksError =
    !isNormalMsg &&
    /(rate[\s_-]*limit|too[\s_-]*many|blocked|denied|throttl|quota|error|fail|unavailable|limit)/i.test(
      msg,
    );
  if (
    err ||
    msgLooksError ||
    String(raw.status || '').toLowerCase() === 'error'
  ) {
    return {
      softMiss: true,
      reason: err || msg || 'error_payload',
      ac: ac || [],
    };
  }
  if (!ac) {
    return { softMiss: true, reason: 'missing_ac_array', ac: [] };
  }
  if (ac.length === 0) {
    return {
      softMiss: true,
      reason: 'empty_ac_array',
      ac: [],
      emptyValid: true,
    };
  }
  return { softMiss: false, reason: null, ac };
}

/**
 * Stage 3.0.8 — Verified `/api/military` Failover Mesh (`adsb.fi` + `adsb.lol`
 * `#2589` UA bypass + `6h`->`24h` `401/403` Lockout on optional tertiary hosts):
 *  - Single-flight request coalescing (`coalesceProxyRequest`)
 *  - `30s` fresh cache, `120s` non-stale grace window (omits `X-Data-Stale`
 *    while cached data is `<= 120s` old), `15m` stale-if-error cache
 *  - Provider order:
 *      1. `https://opendata.adsb.fi/api/v2/mil` (spaced `>= 1,350 ms` clear of `/api/flights`)
 *      2. `https://api.adsb.lol/v2/mil` with `OLIV-Planetary-Engine/3.0` UA
 *         (bypasses upstream Issue `#2589`, conserved strictly as failover
 *         within `500/day` rolling 24h budget)
 *      3. Optional tertiary providers (`airplanes.live` / `adsb.one`): any
 *         `HTTP 401` or `403` IMMEDIATELY parks the host for `6h` (exponential
 *         up to `24h`) so restricted/archived hosts are never polled repeatedly.
 */
export function createMilitaryShieldMiddleware({
  adsbFiSerializer = null,
  fetchImpl = (...args) => globalThis.fetch(...args),
  env = () => process.env,
  now = () => Date.now(),
  sleep = defaultSleep,
  random = () => Math.random(),
  timeoutMs = MILITARY_FAILOVER_TIMEOUT_MS,
  freshCacheMs = MILITARY_FRESH_CACHE_MS,
  staleHeaderThresholdMs = MILITARY_STALE_HEADER_THRESHOLD_MS,
  staleMaxMs = MILITARY_STALE_MAX_MS,
  providerMinIntervalMs = MILITARY_PROVIDER_MIN_INTERVAL_MS,
  airplanesCooldownMs = ADSB_FI_BACKOFF_MS,
  adsbLolDailyBudget = ADSB_LOL_MIL_DAILY_BUDGET,
  authLockoutBaseMs = MILITARY_AUTH_LOCKOUT_BASE_MS,
  authLockoutMaxMs = MILITARY_AUTH_LOCKOUT_MAX_MS,
  enableOptionalTertiary = true,
  upstashCache = null,
  onMilitaryAircraft = null,
  userAgent = OLIV_PLANETARY_USER_AGENT,
} = {}) {
  const serializer =
    adsbFiSerializer ||
    createAdsbFiSerializer({ fetchImpl, now, sleep, random, timeoutMs });
  const redis = upstashCache || createUpstashCache({ env, fetchImpl });

  let cacheBody = null;
  let cacheSource = 'adsb.fi';
  let cacheAt = 0;
  let cacheAircraftCount = 0;
  let coalescedHits = 0;
  let freshHits = 0;
  let graceFreshServes = 0;
  let staleServes = 0;
  let liveMisses = 0;
  let lastError = null;
  let lastLatencyMs = 0;
  const inFlight = new Map();

  function makeProviderLane(name, url, { dailyBudget = null } = {}) {
    let lastRequestAt = -Infinity;
    let cooldownUntil = 0;
    let authLockoutUntil = 0;
    let authLockoutStrikes = 0;
    let consecutive429 = 0;
    const dailyTimestamps = [];
    let chain = Promise.resolve();
    const stats = {
      name,
      url,
      attempts: 0,
      wins: 0,
      softMisses: 0,
      rateLimits: 0,
      authLockouts: 0,
      budgetSkips: 0,
      errors: 0,
    };

    function pruneDailyWindow(atMs) {
      if (!dailyBudget) return;
      const cutoff = atMs - 24 * 3_600_000;
      while (dailyTimestamps.length > 0 && dailyTimestamps[0] <= cutoff) {
        dailyTimestamps.shift();
      }
    }

    function isBudgetExhausted(atMs = now()) {
      if (!dailyBudget) return false;
      pruneDailyWindow(atMs);
      return dailyTimestamps.length >= dailyBudget;
    }

    async function pace() {
      let release;
      const prev = chain;
      chain = new Promise((resolve) => {
        release = resolve;
      });
      await prev;
      try {
        const elapsed = now() - lastRequestAt;
        if (Number.isFinite(lastRequestAt) && elapsed < providerMinIntervalMs) {
          await sleep(providerMinIntervalMs - elapsed);
        }
        const dispatchMs = now();
        lastRequestAt = dispatchMs;
        if (dailyBudget) {
          pruneDailyWindow(dispatchMs);
          dailyTimestamps.push(dispatchMs);
        }
      } finally {
        release();
      }
    }

    function record429(resp) {
      stats.rateLimits += 1;
      consecutive429 += 1;
      const atMs = now();
      if (readRetryAfterRaw(resp)) {
        cooldownUntil = Math.max(
          cooldownUntil,
          atMs + parseRetryAfterMs(resp, airplanesCooldownMs, atMs),
        );
        return;
      }
      if (consecutive429 >= ADSB_FI_429_ESCALATION_COUNT) {
        cooldownUntil = Math.max(
          cooldownUntil,
          atMs + ADSB_FI_ESCALATED_429_COOLDOWN_MS,
        );
        return;
      }
      const jitter = Math.floor(
        Math.max(0, Math.min(0.9999, Number(random()) || 0)) *
          ADSB_FI_SOFT_429_JITTER_MS,
      );
      cooldownUntil = Math.max(
        cooldownUntil,
        atMs + ADSB_FI_SOFT_429_RETRY_MS + jitter,
      );
    }

    function recordAuthLockout(atMs = now()) {
      stats.errors += 1;
      stats.authLockouts += 1;
      authLockoutStrikes += 1;
      const expWait = Math.min(
        authLockoutMaxMs,
        authLockoutBaseMs * Math.pow(2, authLockoutStrikes - 1),
      );
      authLockoutUntil = Math.max(authLockoutUntil, atMs + expWait);
      cooldownUntil = Math.max(cooldownUntil, authLockoutUntil);
      return expWait;
    }

    function recordSuccess() {
      consecutive429 = 0;
      authLockoutStrikes = 0;
      stats.wins += 1;
    }

    return {
      name,
      url,
      dailyBudget,
      stats,
      pace,
      record429,
      recordAuthLockout,
      recordSuccess,
      isBudgetExhausted,
      dailyUsed: (atMs = now()) => {
        pruneDailyWindow(atMs);
        return dailyTimestamps.length;
      },
      isCoolingDown: (atMs = now()) =>
        atMs < cooldownUntil || atMs < authLockoutUntil,
      cooldownRemainingMs: (atMs = now()) =>
        Math.max(0, Math.max(cooldownUntil, authLockoutUntil) - atMs),
      authLockoutRemainingMs: (atMs = now()) =>
        Math.max(0, authLockoutUntil - atMs),
      authLockoutStrikes: () => authLockoutStrikes,
      tripHardCooldown: (waitMs = airplanesCooldownMs, atMs = now()) => {
        cooldownUntil = Math.max(cooldownUntil, atMs + waitMs);
      },
      reset() {
        lastRequestAt = -Infinity;
        cooldownUntil = 0;
        authLockoutUntil = 0;
        authLockoutStrikes = 0;
        consecutive429 = 0;
        dailyTimestamps.length = 0;
      },
    };
  }

  const adsbFiStats = {
    name: 'adsb.fi',
    url: ADSB_FI_V2_MIL_URL,
    attempts: 0,
    wins: 0,
    softMisses: 0,
    rateLimits: 0,
    authLockouts: 0,
    errors: 0,
  };
  const adsbLolLane = makeProviderLane('adsb.lol', ADSB_LOL_V2_MIL_URL, {
    dailyBudget: adsbLolDailyBudget,
  });
  const airplanesLane = makeProviderLane(
    'airplanes.live',
    AIRPLANES_LIVE_MIL_URL,
  );
  const adsbOneLane = makeProviderLane('adsb.one', ADSB_ONE_MIL_URL);

  function normalizeMilPayload(raw, sourceName, acList = null) {
    const ac = Array.isArray(acList)
      ? acList
      : Array.isArray(raw?.ac)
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
    adsbFiStats.attempts += 1;
    const res = await serializer.fetchJson(ADSB_FI_V2_MIL_URL, {
      fetchOverride: fetchImpl,
      maxBytes: MAX_MIL_BYTES,
      timeoutOverrideMs: timeoutMs,
      respectFlightsClearance: true,
    });
    if (!res.ok || !res.data || typeof res.data !== 'object') {
      if (res.status === 429) adsbFiStats.rateLimits += 1;
      else adsbFiStats.errors += 1;
      return null;
    }
    const check = isMilitarySoftMissPayload(res.data);
    if (check.softMiss) {
      adsbFiStats.softMisses += 1;
      return check.emptyValid
        ? {
            emptyCandidate: normalizeMilPayload(res.data, 'adsb.fi', []),
          }
        : null;
    }
    adsbFiStats.wins += 1;
    return normalizeMilPayload(res.data, 'adsb.fi', check.ac);
  }

  async function queryOpenMilLane(lane) {
    const checkNow = now();
    if (lane.isCoolingDown(checkNow)) return null;
    if (lane.isBudgetExhausted(checkNow)) {
      lane.stats.budgetSkips += 1;
      return null;
    }
    lane.stats.attempts += 1;
    await lane.pace();
    if (lane.isCoolingDown(now())) return null;
    const signal = AbortSignal.timeout(timeoutMs);
    try {
      const resp = await fetchImpl(lane.url, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'User-Agent': userAgent,
        },
        signal,
      });
      if (!resp.ok) {
        if (resp.status === 429) {
          lane.record429(resp);
        } else if (resp.status === 401 || resp.status === 403) {
          // Stage 3.0.8: Immediate 6h -> 12h -> 24h exponential lockout on 401/403
          lane.recordAuthLockout(now());
        } else {
          lane.stats.errors += 1;
        }
        void resp.body?.cancel?.().catch?.(() => {});
        return null;
      }
      const raw = await readResponseJsonCapped(resp, MAX_MIL_BYTES, signal);
      const check = isMilitarySoftMissPayload(raw);
      if (check.softMiss) {
        lane.stats.softMisses += 1;
        if (
          typeof check.reason === 'string' &&
          /rate[\s_-]*limit|too[\s_-]*many|throttl/i.test(check.reason)
        ) {
          lane.record429(resp);
        }
        return check.emptyValid
          ? {
              emptyCandidate: normalizeMilPayload(raw, lane.name, []),
            }
          : null;
      }
      lane.recordSuccess();
      return normalizeMilPayload(raw, lane.name, check.ac);
    } catch {
      lane.stats.errors += 1;
      return null;
    }
  }

  function serve(res, status, body, source, cacheStatus, extra = {}) {
    const ageMs = cacheAt > 0 ? Math.max(0, now() - cacheAt) : 0;
    const isStaleStatus =
      cacheStatus === 'STALE' || cacheStatus === 'UPSTASH-STALE';
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Feed-Source': source,
      'X-Military-Provider': source,
      'X-Feed-Cache': cacheStatus,
      'X-Military-Shield': 'stage308-verified-mesh',
      ...(['HIT', 'UPSTASH-HIT', 'STALE', 'UPSTASH-STALE'].includes(cacheStatus)
        ? { 'X-Feed-Age-Ms': String(ageMs) }
        : {}),
      ...(isStaleStatus ? { 'X-Data-Stale': '1' } : {}),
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
        const runners = [
          () => queryAdsbFiV2Mil(),
          () => queryOpenMilLane(adsbLolLane),
          ...(enableOptionalTertiary
            ? [
                () => queryOpenMilLane(airplanesLane),
                () => queryOpenMilLane(adsbOneLane),
              ]
            : []),
        ];
        let winner = null;
        let emptyCandidate = null;
        for (let i = 0; i < runners.length; i += 1) {
          const out = await runners[i]();
          if (out && !out.emptyCandidate) {
            winner = out;
            break;
          }
          if (out?.emptyCandidate && !emptyCandidate) {
            emptyCandidate = out.emptyCandidate;
          }
        }
        // Only fall back to a 0-aircraft response if we have no cached data
        // to preserve and all providers returned empty/failed.
        if (!winner && emptyCandidate && !cacheBody) {
          winner = emptyCandidate;
        }
        if (!winner) {
          throw new Error('Military ADS-B verified mesh upstreams unavailable');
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
        const ageMs = Math.max(0, currentNow - cacheAt);
        req[OLIV_PASSIVE_TAP_RECORDED] = true;
        if (ageMs <= staleHeaderThresholdMs) {
          graceFreshServes += 1;
          serve(res, 200, cacheBody, cacheSource, 'HIT', {
            'X-Military-Grace': 'fresh-within-120s',
          });
          return undefined;
        }
        staleServes += 1;
        serve(res, 200, cacheBody, cacheSource, 'STALE');
        return undefined;
      }
      if (redis.isEnabled()) {
        try {
          const remote = await redis.getJson('military:shield:v2');
          const remoteCachedAt = Number(remote?.cachedAt || 0);
          if (
            remote &&
            typeof remote.body === 'string' &&
            currentNow - remoteCachedAt <= staleMaxMs
          ) {
            cacheBody = remote.body;
            cacheSource = remote.source || 'adsb.fi';
            cacheAt = remoteCachedAt || currentNow;
            cacheAircraftCount = Number(remote.count || 0);
            const remoteAgeMs = Math.max(0, currentNow - cacheAt);
            req[OLIV_PASSIVE_TAP_RECORDED] = true;
            if (remoteAgeMs <= staleHeaderThresholdMs) {
              graceFreshServes += 1;
              serve(res, 200, cacheBody, cacheSource, 'UPSTASH-HIT', {
                'X-Military-Grace': 'fresh-within-120s',
              });
              return undefined;
            }
            staleServes += 1;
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
    const isWithinGrace =
      cacheAgeMs !== null && cacheAgeMs <= staleHeaderThresholdMs;
    const isStaleUsable = cacheAgeMs !== null && cacheAgeMs <= staleMaxMs;
    return {
      ok: true,
      shield: 'military-verified-mesh-v308',
      providerOrder: enableOptionalTertiary
        ? ['adsb.fi', 'adsb.lol', 'airplanes.live', 'adsb.one']
        : ['adsb.fi', 'adsb.lol'],
      activeProvider: cacheBody ? cacheSource : null,
      primaryUrl: ADSB_FI_V2_MIL_URL,
      failoverUrl: ADSB_LOL_V2_MIL_URL,
      tertiaryUrls: enableOptionalTertiary
        ? [AIRPLANES_LIVE_MIL_URL, ADSB_ONE_MIL_URL]
        : [],
      cacheSource: cacheBody ? cacheSource : null,
      cacheFresh: isFresh,
      cacheWithinGrace: isWithinGrace,
      cacheStaleUsable: isStaleUsable,
      cacheAgeMs,
      aircraftCount: cacheAircraftCount,
      freshCacheMs,
      staleHeaderThresholdMs,
      staleMaxMs,
      freshHits,
      graceFreshServes,
      coalescedHits,
      liveMisses,
      staleServes,
      lastLatencyMs,
      lastError,
      adsbFiSerializer: serializer.getStats(atMs),
      adsbLolDailyBudget,
      adsbLolDailyUsed: adsbLolLane.dailyUsed(atMs),
      adsbLolCooldownRemainingMs: adsbLolLane.cooldownRemainingMs(atMs),
      airplanesCooldownRemainingMs: airplanesLane.cooldownRemainingMs(atMs),
      airplanesAuthLockoutRemainingMs:
        airplanesLane.authLockoutRemainingMs(atMs),
      adsbOneCooldownRemainingMs: adsbOneLane.cooldownRemainingMs(atMs),
      adsbOneAuthLockoutRemainingMs: adsbOneLane.authLockoutRemainingMs(atMs),
      providers: {
        'adsb.fi': {
          ...adsbFiStats,
          cooldownRemainingMs: serializer.getStats(atMs).cooldownRemainingMs,
        },
        'adsb.lol': {
          ...adsbLolLane.stats,
          dailyBudget: adsbLolDailyBudget,
          dailyUsed: adsbLolLane.dailyUsed(atMs),
          cooldownRemainingMs: adsbLolLane.cooldownRemainingMs(atMs),
          authLockoutRemainingMs: adsbLolLane.authLockoutRemainingMs(atMs),
        },
        'airplanes.live': {
          ...airplanesLane.stats,
          cooldownRemainingMs: airplanesLane.cooldownRemainingMs(atMs),
          authLockoutRemainingMs: airplanesLane.authLockoutRemainingMs(atMs),
          authLockoutStrikes: airplanesLane.authLockoutStrikes(),
        },
        'adsb.one': {
          ...adsbOneLane.stats,
          cooldownRemainingMs: adsbOneLane.cooldownRemainingMs(atMs),
          authLockoutRemainingMs: adsbOneLane.authLockoutRemainingMs(atMs),
          authLockoutStrikes: adsbOneLane.authLockoutStrikes(),
        },
      },
    };
  };

  middleware.clearCache = () => {
    cacheBody = null;
    cacheAt = 0;
    cacheAircraftCount = 0;
    adsbLolLane.reset();
    airplanesLane.reset();
    adsbOneLane.reset();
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
 * Create a non-invasive Buffer-Safe Passive Server Response Tap middleware
 * capturing 100% of flight (`/api/flights`, `/api/military`) and vessel
 * (`/api/vessels`) payloads flowing through `res.json`, `res.send`, or
 * `res.write`/`res.end(Buffer|Uint8Array|string)` into the bounded `<= 12 MB`
 * server LRU (`trackRecorder`) with throttled `15s` Upstash Redis `6h` flush.
 */
export function createPassiveResponseTapMiddleware({
  trackRecorder = null,
  onFlightStates = null,
  onVesselRows = null,
  adsbFiSerializer = null,
  now = () => Date.now(),
} = {}) {
  let tappedFlightsResponses = 0;
  let tappedMilitaryResponses = 0;
  let tappedVesselResponses = 0;
  let tappedAircraftSamples = 0;
  let tappedVesselSamples = 0;
  let tappedContactsTotal = 0;
  let tappedCount = 0;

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

  function tapParsedPayload(kind, parsed) {
    if (!parsed || typeof parsed !== 'object') return;
    const tsMs = now();
    if (kind === 'flights') {
      if (Array.isArray(parsed.states)) {
        tappedFlightsResponses += 1;
        const n = trackRecorder?.recordFlightStates?.(parsed.states, tsMs) || 0;
        const counted =
          n > 0 ? n : parsed.states.length > 0 ? parsed.states.length : 1;
        tappedAircraftSamples += n;
        tappedContactsTotal += n;
        tappedCount += counted;
        onFlightStates?.(parsed.states, parsed.time, 'passive_flights_tap');
      } else {
        const acList = Array.isArray(parsed.ac)
          ? parsed.ac
          : Array.isArray(parsed.aircraft)
            ? parsed.aircraft
            : [];
        if (acList.length > 0) {
          tappedFlightsResponses += 1;
          const rows = readsbAircraftToStateRows(acList, parsed.now);
          const n = trackRecorder?.recordFlightStates?.(rows, tsMs) || 0;
          const counted = n > 0 ? n : rows.length > 0 ? rows.length : 1;
          tappedAircraftSamples += n;
          tappedContactsTotal += n;
          tappedCount += counted;
          onFlightStates?.(rows, parsed.now, 'passive_flights_tap');
        }
      }
    } else if (kind === 'military') {
      const acList = Array.isArray(parsed.ac)
        ? parsed.ac
        : Array.isArray(parsed.aircraft)
          ? parsed.aircraft
          : [];
      if (acList.length > 0) {
        tappedMilitaryResponses += 1;
        const rows = readsbAircraftToStateRows(acList, parsed.now);
        const n = trackRecorder?.recordFlightStates?.(rows, tsMs) || 0;
        const counted = n > 0 ? n : rows.length > 0 ? rows.length : 1;
        tappedAircraftSamples += n;
        tappedContactsTotal += n;
        tappedCount += counted;
        onFlightStates?.(rows, parsed.now, 'passive_military_tap');
      }
    } else if (kind === 'vessels' && Array.isArray(parsed.rows)) {
      tappedVesselResponses += 1;
      const n = trackRecorder?.recordVesselRows?.(parsed.rows, tsMs) || 0;
      const counted =
        n > 0 ? n : parsed.rows.length > 0 ? parsed.rows.length : 1;
      tappedVesselSamples += n;
      tappedContactsTotal += n;
      tappedCount += counted;
      onVesselRows?.(parsed.rows, tsMs);
    }
  }

  function toSafeBuffer(chunk, encoding) {
    if (Buffer.isBuffer(chunk)) return chunk;
    if (ArrayBuffer.isView(chunk)) {
      return Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    }
    return Buffer.from(
      String(chunk),
      typeof encoding === 'string' ? encoding : 'utf8',
    );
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
      // Stage 3.0.9 Magic-Byte-Safe Decode: check actual payload magic bytes
      // before trusting Content-Encoding headers (handles gzip, br, deflate,
      // and mislabelled plain UTF-8 JSON safely).
      if (rawBuf.length >= 2 && rawBuf[0] === 0x1f && rawBuf[1] === 0x8b) {
        buf = gunzipSync(rawBuf);
      } else if (rawBuf[0] !== 0x7b && rawBuf[0] !== 0x5b) {
        if (enc.includes('br')) {
          buf = brotliDecompressSync(rawBuf);
        } else if (enc.includes('deflate')) {
          buf = inflateSync(rawBuf);
        }
      }
      const parsed = JSON.parse(buf.toString('utf8'));
      tapParsedPayload(kind, parsed);
    } catch {
      /* never disrupt HTTP response flow on non-JSON or truncated body */
    }
  }

  const middleware = (req, res, next) => {
    if (req.method !== 'GET') return next();
    const kind = classifyTapRoute(req);
    if (!kind) return next();

    let flightsEndNoted = false;
    const markFlightsEnd = () => {
      if (kind !== 'flights' || flightsEndNoted) return;
      flightsEndNoted = true;
      adsbFiSerializer?.noteFlightsEnd?.(now());
    };
    if (kind === 'flights') {
      adsbFiSerializer?.noteFlightsStart?.(now());
      res.on?.('close', markFlightsEnd);
    }

    const chunks = [];
    let totalBytes = 0;
    let overflowed = false;
    let recordedStatus = 200;
    let recordedHeaders = null;

    const origWriteHead = res.writeHead?.bind(res);
    const origWrite = res.write?.bind(res);
    const origEnd = res.end?.bind(res);
    const origJson = typeof res.json === 'function' ? res.json.bind(res) : null;
    const origSend = typeof res.send === 'function' ? res.send.bind(res) : null;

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

    if (origJson) {
      res.json = (body) => {
        const status = recordedStatus || res.statusCode || 200;
        const shouldTap =
          !req[OLIV_PASSIVE_TAP_RECORDED] &&
          status >= 200 &&
          status < 300 &&
          body &&
          typeof body === 'object';
        if (shouldTap) req[OLIV_PASSIVE_TAP_RECORDED] = true;
        markFlightsEnd();
        const result = origJson(body);
        if (shouldTap) {
          try {
            tapParsedPayload(kind, body);
          } catch {
            /* non-fatal passive tap */
          }
        }
        return result;
      };
    }

    if (origSend) {
      res.send = (body) => {
        const status = recordedStatus || res.statusCode || 200;
        const shouldTap =
          !req[OLIV_PASSIVE_TAP_RECORDED] &&
          status >= 200 &&
          status < 300 &&
          body !== undefined &&
          body !== null;
        if (shouldTap) req[OLIV_PASSIVE_TAP_RECORDED] = true;
        const contentEnc =
          recordedHeaders?.['Content-Encoding'] ??
          recordedHeaders?.['content-encoding'] ??
          res.getHeader?.('content-encoding') ??
          '';
        markFlightsEnd();
        const result = origSend(body);
        if (shouldTap) {
          try {
            if (
              typeof body === 'object' &&
              !Buffer.isBuffer(body) &&
              !ArrayBuffer.isView(body)
            ) {
              tapParsedPayload(kind, body);
            } else {
              decodeAndTap(kind, toSafeBuffer(body, 'utf8'), contentEnc);
            }
          } catch {
            /* non-fatal passive tap */
          }
        }
        return result;
      };
    }

    const pushChunk = (chunk, encoding) => {
      if (overflowed || !chunk || req[OLIV_PASSIVE_TAP_RECORDED]) return;
      const b = toSafeBuffer(chunk, encoding);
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
        const shouldTap =
          !overflowed &&
          !req[OLIV_PASSIVE_TAP_RECORDED] &&
          status >= 200 &&
          status < 300 &&
          chunks.length > 0;
        const contentEnc = shouldTap
          ? (recordedHeaders?.['Content-Encoding'] ??
            recordedHeaders?.['content-encoding'] ??
            res.getHeader?.('content-encoding') ??
            '')
          : '';
        const buf = shouldTap
          ? chunks.length === 1
            ? chunks[0]
            : Buffer.concat(chunks)
          : null;
        if (shouldTap) req[OLIV_PASSIVE_TAP_RECORDED] = true;
        markFlightsEnd();
        // Flush HTTP response bytes FIRST, then decode/tap off the write path
        const result = origEnd(chunk, encoding, cb);
        if (shouldTap && buf) {
          decodeAndTap(kind, buf, contentEnc);
        }
        return result;
      };
    }

    return next();
  };

  middleware.getStats = () => ({
    tappedFlightsResponses,
    tappedMilitaryResponses,
    tappedVesselResponses,
    tappedAircraftSamples,
    tappedVesselSamples,
    tappedContactsTotal,
    tappedCount,
  });

  return middleware;
}

/**
 * Stage 3.0.6 — Coalesced `/api/gnss-integrity` Shield (`adsb.fi` v3 serialized
 * backend defeating `api.adsb.lol` UA hang / `500 req/day` `HTTP 502` `LOAD FAILED`):
 *  - `60s` fresh cache + `15m` stale-if-error cache (`X-Data-Stale: 1`)
 *  - Single-flight per-anchor coalescing (`coalesceProxyRequest`)
 *  - Routes to serialized `opendata.adsb.fi/api/v3/lat/{lat}/lon/{lon}/dist/250`
 *    and maps `{ aircraft | ac }` into upstream's exact `normalizeGnssAircraft`
 *    response schema (`{ fetchedAt, anchor, radiusNm, classifier, rows, ageMs, stale }`).
 *  - Returns cached stale or schema-valid empty `HTTP 200` on upstream timeout
 *    instead of `HTTP 502` so zooming with `Smart layers: ON` never flashes `LOAD FAILED`.
 */
export function createGnssIntegrityShieldMiddleware({
  adsbFiSerializer = null,
  fetchImpl = null,
  env = () => process.env,
  now = () => Date.now(),
  timeoutMs = ADSB_FI_REQUEST_TIMEOUT_MS,
  freshCacheMs = GNSS_FRESH_CACHE_MS,
  staleMaxMs = GNSS_STALE_MAX_MS,
  maxAnchors = GNSS_CACHE_MAX_ANCHORS,
  upstashCache = null,
} = {}) {
  const effectiveFetch =
    typeof fetchImpl === 'function'
      ? fetchImpl
      : (...args) => globalThis.fetch(...args);
  const serializer =
    adsbFiSerializer ||
    createAdsbFiSerializer({ fetchImpl: effectiveFetch, now, timeoutMs });
  const redis =
    upstashCache || createUpstashCache({ env, fetchImpl: effectiveFetch });

  const anchorCache = new Map(); // `${lat},${lon}` -> { value, savedAt }
  const inFlight = new Map();
  let freshHits = 0;
  let coalescedHits = 0;
  let liveMisses = 0;
  let staleServes = 0;
  let emptyFallbackServes = 0;
  let lastError = null;
  let lastLatencyMs = 0;

  function serveJson(
    res,
    status,
    payload,
    { stale = false, cacheStatus = 'MISS', source = 'adsb.fi' } = {},
  ) {
    if (res.destroyed || res.writableEnded) return;
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...(status === 405 ? { Allow: 'GET' } : {}),
      'X-Feed-Source': source,
      'X-Feed-Cache': cacheStatus,
      'X-Gnss-Shield': 'stage306-adsb-fi',
      ...(stale ? { 'X-Data-Stale': '1' } : {}),
    });
    res.end(JSON.stringify(payload));
  }

  function extractGnssPayload(raw, anchor) {
    if (!raw || typeof raw !== 'object') return null;
    const ac = Array.isArray(raw.ac)
      ? raw.ac
      : Array.isArray(raw.aircraft)
        ? raw.aircraft
        : null;
    if (!ac) return null;
    const rows = normalizeGnssAircraft({ ...raw, ac });
    if (!rows) return null;
    const currentNow = now();
    const rawNow = Number(raw.now);
    const fetchedAt =
      Number.isFinite(rawNow) && rawNow > 0
        ? Math.min(currentNow, rawNow > 10_000_000_000 ? rawNow : rawNow * 1000)
        : currentNow;
    return {
      fetchedAt,
      anchor: { lat: anchor.lat, lon: anchor.lon },
      radiusNm: ADSB_FI_MAX_DIST_NM,
      classifier: GNSS_CLASSIFIER.id,
      rows,
    };
  }

  const middleware = async (req, res) => {
    if (req.method !== 'GET') {
      return serveJson(res, 405, { error: 'method_not_allowed' });
    }
    const reqPath = String(req.url || '/').split('?')[0];
    if (reqPath !== '/' && reqPath !== '') {
      return serveJson(res, 404, { error: 'unknown_route' });
    }
    const anchor = gnssIntegrityAnchor(req.url);
    if (!anchor) {
      return serveJson(res, 400, { error: 'invalid_anchor' });
    }

    const key = `${anchor.lat},${anchor.lon}`;
    const currentNow = now();
    const existing = anchorCache.get(key);
    if (existing && currentNow - existing.savedAt < freshCacheMs) {
      freshHits += 1;
      const ageMs = Math.max(0, currentNow - existing.value.fetchedAt);
      return serveJson(
        res,
        200,
        { ...existing.value, ageMs },
        { stale: false, cacheStatus: 'HIT', source: 'adsb.fi' },
      );
    }

    try {
      const t0 = now();
      const refresh = coalesceProxyRequest(inFlight, key, async () => {
        const url = buildAdsbFiV3GeoUrl(
          anchor.lat,
          anchor.lon,
          ADSB_FI_MAX_DIST_NM,
        );
        if (!url) {
          throw new Error('adsb_fi_invalid_geo_params');
        }
        const fiRes = await serializer.fetchJson(url, {
          ...(typeof fetchImpl === 'function'
            ? { fetchOverride: fetchImpl }
            : {}),
          maxBytes: MAX_MIL_BYTES,
        });
        if (!fiRes.ok || !fiRes.data) {
          throw new Error(
            fiRes.coolingDown
              ? 'adsb_fi_cooling_down'
              : `adsb_fi_http_${fiRes.status || 502}`,
          );
        }
        const value = extractGnssPayload(fiRes.data, anchor);
        if (!value) {
          throw new Error('gnss_invalid_payload');
        }
        const savedAt = now();
        const entry = { value, savedAt };
        anchorCache.delete(key);
        anchorCache.set(key, entry);
        while (anchorCache.size > maxAnchors) {
          anchorCache.delete(anchorCache.keys().next().value);
        }
        lastError = null;
        lastLatencyMs = Math.max(0, savedAt - t0);
        if (redis.isEnabled()) {
          void redis.setJson(
            `gnss:shield:${key}`,
            { value, savedAt },
            Math.round(staleMaxMs / 1000),
          );
        }
        return entry;
      });
      if (refresh.shared) coalescedHits += 1;

      const entry = await refresh.promise;
      liveMisses += 1;
      const ageMs = Math.max(0, now() - entry.value.fetchedAt);
      return serveJson(
        res,
        200,
        { ...entry.value, ageMs },
        {
          stale: false,
          cacheStatus: refresh.shared ? 'INFLIGHT' : 'MISS',
          source: 'adsb.fi',
        },
      );
    } catch (err) {
      lastError = String(err?.message || 'gnss_upstream_unavailable');
      const failNow = now();
      if (existing && failNow - existing.savedAt <= staleMaxMs) {
        staleServes += 1;
        const ageMs = Math.max(0, failNow - existing.value.fetchedAt);
        return serveJson(
          res,
          200,
          { ...existing.value, ageMs, stale: true },
          { stale: true, cacheStatus: 'STALE', source: 'adsb.fi' },
        );
      }
      if (redis.isEnabled()) {
        try {
          const remote = await redis.getJson(`gnss:shield:${key}`);
          if (
            remote?.value &&
            Array.isArray(remote.value.rows) &&
            failNow - Number(remote.savedAt || 0) <= staleMaxMs
          ) {
            const entry = {
              value: remote.value,
              savedAt: Number(remote.savedAt || failNow),
            };
            anchorCache.set(key, entry);
            staleServes += 1;
            const ageMs = Math.max(0, failNow - entry.value.fetchedAt);
            return serveJson(
              res,
              200,
              { ...entry.value, ageMs, stale: true },
              { stale: true, cacheStatus: 'UPSTASH-STALE', source: 'adsb.fi' },
            );
          }
        } catch {
          /* non-fatal redis stale lookup */
        }
      }
      // Never return HTTP 502 LOAD FAILED when upstream times out cold:
      // emit schema-valid empty 200 payload with X-Data-Stale: 1.
      emptyFallbackServes += 1;
      return serveJson(
        res,
        200,
        {
          fetchedAt: failNow,
          anchor: { lat: anchor.lat, lon: anchor.lon },
          radiusNm: ADSB_FI_MAX_DIST_NM,
          classifier: GNSS_CLASSIFIER.id,
          rows: [],
          ageMs: 0,
          stale: true,
        },
        { stale: true, cacheStatus: 'EMPTY-STALE', source: 'adsb.fi' },
      );
    }
  };

  middleware.getHealth = (atMs = now()) => ({
    ok: true,
    shield: 'gnss-coalesced-v306',
    cachedAnchors: anchorCache.size,
    freshCacheMs,
    staleMaxMs,
    freshHits,
    coalescedHits,
    liveMisses,
    staleServes,
    emptyFallbackServes,
    lastLatencyMs,
    lastError,
    adsbFiSerializer: serializer.getStats(atMs),
  });

  middleware.clearCache = () => {
    anchorCache.clear();
    inFlight.clear();
    lastError = null;
  };

  return middleware;
}

/**
 * Stage 3.0.6 — Non-Invasive Smart-Layer Response Error Shield:
 * Mounted ahead of optional viewport smart-layer routes (`/api/gnss-integrity`,
 * `/api/military`, `/api/flights`, `/api/cctv`, `/api/transit`, `/api/gbfs`,
 * `/api/air-quality`, `/api/news`). Caches valid `2xx` JSON payloads and
 * seamlessly serves last-known-good `HTTP 200` (`X-Data-Stale: 1`) whenever an
 * upstream provider throws transient `502`/`503`/`504`/`429`, preventing red
 * `LOAD FAILED` toasts during globe exploration.
 */
export function createSmartLayerErrorShieldMiddleware({
  now = () => Date.now(),
  prefixes = SMART_LAYER_SHIELD_PREFIXES,
  maxEntries = 256,
  maxBodyBytes = 4 * 1024 * 1024,
  staleTtlMs = SMART_LAYER_SHIELD_STALE_TTL_MS,
} = {}) {
  const exactCache = new Map(); // exactUrlKey -> { body, contentType, contentEncoding, cachedAt }
  const pathFallbackCache = new Map(); // pathname -> { body, contentType, contentEncoding, cachedAt }
  let cachedResponses = 0;
  let shieldedErrors = 0;

  function matchPrefix(pathname) {
    for (let i = 0; i < prefixes.length; i += 1) {
      const p = prefixes[i];
      if (pathname === p || pathname.startsWith(`${p}/`)) return p;
    }
    return null;
  }

  function storeLru(map, key, entry, cap) {
    map.delete(key);
    map.set(key, entry);
    while (map.size > cap) {
      map.delete(map.keys().next().value);
    }
  }

  function lookupStale(exactKey, pathname, atMs) {
    const exact = exactCache.get(exactKey);
    if (exact && atMs - exact.cachedAt <= staleTtlMs) {
      return exact;
    }
    const fallback = pathFallbackCache.get(pathname);
    if (fallback && atMs - fallback.cachedAt <= staleTtlMs) {
      return fallback;
    }
    return null;
  }

  function isJsonContentType(ct) {
    const lower = String(ct || '').toLowerCase();
    return lower.includes('application/json') || lower.includes('+json');
  }

  function isStreamingContentType(ct) {
    const lower = String(ct || '').toLowerCase();
    return (
      lower.includes('text/event-stream') ||
      lower.includes('image/') ||
      lower.includes('video/') ||
      lower.includes('application/octet-stream')
    );
  }

  const middleware = (req, res, next) => {
    if (String(req.method || 'GET').toUpperCase() !== 'GET') return next();
    const rawUrl = String(req.originalUrl || req.url || '/');
    let parsed;
    try {
      parsed = new URL(rawUrl, 'http://localhost');
    } catch {
      return next();
    }
    const pathname = parsed.pathname.replace(/\/+$/, '') || '/';
    if (!matchPrefix(pathname)) return next();

    const exactKey = `${pathname}${parsed.search}`;
    const origWriteHead = res.writeHead.bind(res);
    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);

    let capturedStatus = null;
    let capturedReason = undefined;
    let capturedHeaders = null;
    let passthrough = false;
    const chunks = [];
    let totalBytes = 0;

    const getHeaderCi = (name) => {
      const target = name.toLowerCase();
      if (capturedHeaders && typeof capturedHeaders === 'object') {
        for (const [k, v] of Object.entries(capturedHeaders)) {
          if (k.toLowerCase() === target) return v;
        }
      }
      return res.getHeader?.(target);
    };

    const flushPassthrough = () => {
      if (passthrough) return;
      passthrough = true;
      if (capturedStatus !== null) {
        if (capturedReason !== undefined && capturedHeaders !== null) {
          origWriteHead(capturedStatus, capturedReason, capturedHeaders);
        } else if (capturedHeaders !== null) {
          origWriteHead(capturedStatus, capturedHeaders);
        } else if (capturedReason !== undefined) {
          origWriteHead(capturedStatus, capturedReason);
        } else {
          origWriteHead(capturedStatus);
        }
      }
      for (let i = 0; i < chunks.length; i += 1) {
        origWrite(chunks[i]);
      }
      chunks.length = 0;
    };

    res.writeHead = (statusCode, reasonOrHeaders, maybeHeaders) => {
      if (passthrough) {
        return origWriteHead(statusCode, reasonOrHeaders, maybeHeaders);
      }
      capturedStatus = Number(statusCode) || 200;
      if (typeof reasonOrHeaders === 'string') {
        capturedReason = reasonOrHeaders;
        capturedHeaders =
          maybeHeaders && typeof maybeHeaders === 'object'
            ? maybeHeaders
            : null;
      } else if (reasonOrHeaders && typeof reasonOrHeaders === 'object') {
        capturedHeaders = reasonOrHeaders;
      }
      const ct = getHeaderCi('content-type');
      if (isStreamingContentType(ct)) {
        flushPassthrough();
      }
      return res;
    };

    res.write = (chunk, encoding, cb) => {
      if (passthrough) {
        return origWrite(chunk, encoding, cb);
      }
      if (chunk !== undefined && chunk !== null) {
        const b = Buffer.isBuffer(chunk)
          ? chunk
          : Buffer.from(
              String(chunk),
              typeof encoding === 'string' ? encoding : 'utf8',
            );
        totalBytes += b.length;
        if (totalBytes > maxBodyBytes) {
          flushPassthrough();
          return origWrite(b, undefined, cb);
        }
        chunks.push(b);
      }
      if (typeof encoding === 'function') encoding();
      else if (typeof cb === 'function') cb();
      return true;
    };

    res.end = (chunk, encoding, cb) => {
      if (passthrough) {
        return origEnd(chunk, encoding, cb);
      }
      let finalCb =
        typeof chunk === 'function'
          ? chunk
          : typeof encoding === 'function'
            ? encoding
            : cb;
      if (
        chunk !== undefined &&
        chunk !== null &&
        typeof chunk !== 'function'
      ) {
        const b = Buffer.isBuffer(chunk)
          ? chunk
          : Buffer.from(
              String(chunk),
              typeof encoding === 'string' ? encoding : 'utf8',
            );
        totalBytes += b.length;
        chunks.push(b);
      }
      const status = capturedStatus ?? res.statusCode ?? 200;
      const isTransientError =
        status === 429 || status === 502 || status === 503 || status === 504;
      const atMs = now();

      if (isTransientError) {
        const stale = lookupStale(exactKey, pathname, atMs);
        if (stale) {
          shieldedErrors += 1;
          passthrough = true;
          const headers = {
            'Content-Type':
              stale.contentType || 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Data-Stale': '1',
            'X-Smart-Layer-Shield': 'stale-cache-hit',
            'X-Upstream-Status': String(status),
            ...(stale.contentEncoding
              ? { 'Content-Encoding': stale.contentEncoding }
              : {}),
          };
          if (!stale.contentEncoding) {
            res.removeHeader?.('content-encoding');
          }
          origWriteHead(200, headers);
          return origEnd(stale.body, undefined, finalCb);
        }
      }

      const fullBuf =
        chunks.length === 0
          ? Buffer.alloc(0)
          : chunks.length === 1
            ? chunks[0]
            : Buffer.concat(chunks);
      const ct = getHeaderCi('content-type');
      const enc = getHeaderCi('content-encoding');
      if (
        status >= 200 &&
        status < 300 &&
        fullBuf.length > 0 &&
        fullBuf.length <= maxBodyBytes &&
        (!ct || isJsonContentType(ct))
      ) {
        const entry = {
          body: fullBuf,
          contentType: String(ct || 'application/json; charset=utf-8'),
          contentEncoding: enc ? String(enc) : '',
          cachedAt: atMs,
        };
        storeLru(exactCache, exactKey, entry, maxEntries);
        storeLru(pathFallbackCache, pathname, entry, prefixes.length * 4);
        cachedResponses += 1;
      }

      passthrough = true;
      if (capturedStatus !== null) {
        if (capturedReason !== undefined && capturedHeaders !== null) {
          origWriteHead(capturedStatus, capturedReason, capturedHeaders);
        } else if (capturedHeaders !== null) {
          origWriteHead(capturedStatus, capturedHeaders);
        } else if (capturedReason !== undefined) {
          origWriteHead(capturedStatus, capturedReason);
        } else {
          origWriteHead(capturedStatus);
        }
      }
      return origEnd(fullBuf, undefined, finalCb);
    };

    return next();
  };

  middleware.getStats = () => ({
    cachedExactEntries: exactCache.size,
    cachedPathEntries: pathFallbackCache.size,
    cachedResponses,
    shieldedErrors,
    staleTtlMs,
  });

  middleware.clearCache = () => {
    exactCache.clear();
    pathFallbackCache.clear();
  };

  return middleware;
}
