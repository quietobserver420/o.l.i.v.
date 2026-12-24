/**
 * Optional Upstash Redis REST cold-start feed cache & rate-limit counters for O.L.I.V.
 *
 * Dual-Tier Storage Discipline:
 *  - ALL live-feed cache entries live strictly under `oliv:cache:*` with
 *    explicit positive integer `EX` TTLs so Redis LRU eviction never touches
 *    durable user state (which lives client-side in IndexedDB `oliv_sovereign_vault`).
 *  - Auth brute-force counters live strictly under `oliv:ratelimit:*` with
 *    explicit `EX` TTLs (e.g. 900s / 15 min).
 *
 * Uses native Node 24 `fetch` with a tight timeout and fail-open behavior so
 * missing credentials (`UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`)
 * or transient network blips seamlessly degrade to bounded in-memory stores.
 */

import { gunzipSync, gzipSync } from 'node:zlib';

export const OLIV_CACHE_KEY_PREFIX = 'oliv:cache:';
export const OLIV_RATELIMIT_KEY_PREFIX = 'oliv:ratelimit:';
const DEFAULT_TIMEOUT_MS = 1500;
const DEFAULT_CACHE_TTL_SECONDS = 20;
const BLOB_GZIP_PREFIX = 'oliv-gz1:';
const DEFAULT_MAX_BLOB_ENCODED_BYTES = 920_000;

/**
 * Strip whitespace, CR/LF, and accidental matching surrounding quotes that
 * Secret Manager / `.env` pastes sometimes introduce.
 */
export function sanitizeEnvSecret(raw) {
  let value = String(raw ?? '')
    .replace(/[\r\n]/g, '')
    .trim();
  if (
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'")))
  ) {
    value = value.slice(1, -1).trim();
  }
  return value;
}

/** Whether both Upstash REST URL and token are configured. */
export function isUpstashConfigured(env = process.env) {
  const url = sanitizeEnvSecret(env?.UPSTASH_REDIS_REST_URL);
  const token = sanitizeEnvSecret(env?.UPSTASH_REDIS_REST_TOKEN);
  return Boolean(url && token && /^https?:\/\//i.test(url));
}

function resolveUpstashCredentials(env) {
  const current = (typeof env === 'function' ? env() : env) || {};
  const url = sanitizeEnvSecret(current.UPSTASH_REDIS_REST_URL).replace(
    /\/+$/,
    '',
  );
  const token = sanitizeEnvSecret(current.UPSTASH_REDIS_REST_TOKEN);
  if (!url || !token || !/^https?:\/\//i.test(url)) return null;
  return { url, token };
}

/**
 * Normalize a cache key so it ALWAYS resides under `oliv:cache:*`.
 */
export function normalizeCacheKey(rawKey, prefix = OLIV_CACHE_KEY_PREFIX) {
  const safePrefix = String(prefix || OLIV_CACHE_KEY_PREFIX).startsWith(
    OLIV_CACHE_KEY_PREFIX,
  )
    ? String(prefix || OLIV_CACHE_KEY_PREFIX)
    : OLIV_CACHE_KEY_PREFIX;
  const key = String(rawKey || '').trim();
  if (!key) return '';
  if (key.startsWith(OLIV_CACHE_KEY_PREFIX)) return key;
  return `${safePrefix}${key.replace(/^:+/, '')}`;
}

/**
 * Create a lightweight fail-open Upstash Redis REST JSON cache client enforcing
 * `oliv:cache:*` key namespacing and explicit positive `EX` TTLs.
 */
export function createUpstashCache({
  env = () => process.env,
  fetchImpl = (...args) => globalThis.fetch(...args),
  timeoutMs = DEFAULT_TIMEOUT_MS,
  keyPrefix = OLIV_CACHE_KEY_PREFIX,
} = {}) {
  const getRawString = async (key, callTimeoutMs = timeoutMs) => {
    const creds = resolveUpstashCredentials(env);
    const fullKey = normalizeCacheKey(key, keyPrefix);
    if (!creds || !fullKey) return null;
    try {
      const response = await fetchImpl(
        `${creds.url}/get/${encodeURIComponent(fullKey)}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${creds.token}`,
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(callTimeoutMs),
        },
      );
      if (!response.ok) return null;
      const payload = await response.json();
      const raw = payload?.result;
      return typeof raw === 'string' && raw ? raw : null;
    } catch {
      return null;
    }
  };

  const setRawString = async (
    key,
    rawValue,
    ttlSeconds = DEFAULT_CACHE_TTL_SECONDS,
    { nx = false, callTimeoutMs = timeoutMs } = {},
  ) => {
    const creds = resolveUpstashCredentials(env);
    const fullKey = normalizeCacheKey(key, keyPrefix);
    if (!creds || !fullKey) return false;
    const ttl = Math.max(
      1,
      Math.round(Number(ttlSeconds) || DEFAULT_CACHE_TTL_SECONDS),
    );
    const command = ['SET', fullKey, String(rawValue), 'EX', String(ttl)];
    if (nx) command.push('NX');
    try {
      const response = await fetchImpl(creds.url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${creds.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(command),
        signal: AbortSignal.timeout(callTimeoutMs),
      });
      if (!response?.ok) return false;
      if (!nx) return true;
      const payload = await response.json();
      return payload?.result === 'OK';
    } catch {
      return false;
    }
  };

  return {
    keyPrefix: String(keyPrefix || OLIV_CACHE_KEY_PREFIX).startsWith(
      OLIV_CACHE_KEY_PREFIX,
    )
      ? String(keyPrefix || OLIV_CACHE_KEY_PREFIX)
      : OLIV_CACHE_KEY_PREFIX,

    isEnabled() {
      return resolveUpstashCredentials(env) !== null;
    },

    async getJson(key) {
      const raw = await getRawString(key);
      if (!raw) return null;
      try {
        return JSON.parse(raw);
      } catch {
        return null;
      }
    },

    async setJson(key, value, ttlSeconds = DEFAULT_CACHE_TTL_SECONDS) {
      return setRawString(key, JSON.stringify(value), ttlSeconds);
    },

    async setNx(key, value, ttlSeconds = DEFAULT_CACHE_TTL_SECONDS) {
      return setRawString(key, String(value ?? '1'), ttlSeconds, { nx: true });
    },

    async del(key) {
      const creds = resolveUpstashCredentials(env);
      const fullKey = normalizeCacheKey(key, keyPrefix);
      if (!creds || !fullKey) return false;
      try {
        const response = await fetchImpl(creds.url, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${creds.token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(['DEL', fullKey]),
          signal: AbortSignal.timeout(timeoutMs),
        });
        return Boolean(response?.ok);
      } catch {
        return false;
      }
    },

    async getBlobJson(key, { callTimeoutMs = Math.max(timeoutMs, 3500) } = {}) {
      const raw = await getRawString(key, callTimeoutMs);
      if (!raw) return null;
      try {
        if (raw.startsWith(BLOB_GZIP_PREFIX)) {
          const decoded = gunzipSync(
            Buffer.from(raw.slice(BLOB_GZIP_PREFIX.length), 'base64'),
          ).toString('utf8');
          return JSON.parse(decoded);
        }
        return JSON.parse(raw);
      } catch {
        return null;
      }
    },

    async setBlobJson(
      key,
      value,
      ttlSeconds = DEFAULT_CACHE_TTL_SECONDS,
      {
        maxEncodedBytes = DEFAULT_MAX_BLOB_ENCODED_BYTES,
        callTimeoutMs = Math.max(timeoutMs, 3500),
      } = {},
    ) {
      try {
        const serialized = JSON.stringify(value);
        const encoded =
          serialized.length > 2048
            ? `${BLOB_GZIP_PREFIX}${gzipSync(Buffer.from(serialized, 'utf8'), { level: 6 }).toString('base64')}`
            : serialized;
        if (Buffer.byteLength(encoded, 'utf8') > maxEncodedBytes) {
          return false;
        }
        return setRawString(key, encoded, ttlSeconds, { callTimeoutMs });
      } catch {
        return false;
      }
    },
  };
}

/**
 * Create a lightweight Upstash Redis REST counter client scoped strictly under
 * `oliv:ratelimit:*` with explicit `EX` TTLs for auth brute-force protection.
 */
export function createUpstashRateLimiter({
  env = () => process.env,
  fetchImpl = (...args) => globalThis.fetch(...args),
  timeoutMs = DEFAULT_TIMEOUT_MS,
  keyPrefix = OLIV_RATELIMIT_KEY_PREFIX,
} = {}) {
  const safePrefix = String(keyPrefix || OLIV_RATELIMIT_KEY_PREFIX).startsWith(
    OLIV_RATELIMIT_KEY_PREFIX,
  )
    ? String(keyPrefix || OLIV_RATELIMIT_KEY_PREFIX)
    : OLIV_RATELIMIT_KEY_PREFIX;

  const formatKey = (key) => {
    const clean = String(key || '').trim();
    if (!clean) return '';
    return clean.startsWith(OLIV_RATELIMIT_KEY_PREFIX)
      ? clean
      : `${safePrefix}${clean.replace(/^:+/, '')}`;
  };

  const runCommand = async (creds, command) => {
    const response = await fetchImpl(creds.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${creds.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(command),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response?.ok) return null;
    const payload = await response.json();
    return payload?.result ?? null;
  };

  return {
    keyPrefix: safePrefix,

    isEnabled() {
      return resolveUpstashCredentials(env) !== null;
    },

    async getCount(key) {
      const creds = resolveUpstashCredentials(env);
      const fullKey = formatKey(key);
      if (!creds || !fullKey) return null;
      try {
        const response = await fetchImpl(
          `${creds.url}/get/${encodeURIComponent(fullKey)}`,
          {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${creds.token}`,
              Accept: 'application/json',
            },
            signal: AbortSignal.timeout(timeoutMs),
          },
        );
        if (!response?.ok) return null;
        const payload = await response.json();
        if (payload?.result === null || payload?.result === undefined) return 0;
        const num = Number(payload.result);
        return Number.isFinite(num) ? Math.max(0, Math.floor(num)) : 0;
      } catch {
        return null;
      }
    },

    async increment(key, ttlSeconds = 900) {
      const creds = resolveUpstashCredentials(env);
      const fullKey = formatKey(key);
      if (!creds || !fullKey) return null;
      const ttl = Math.max(1, Math.round(Number(ttlSeconds) || 900));
      try {
        const countRaw = await runCommand(creds, ['INCR', fullKey]);
        const count = Number(countRaw);
        if (!Number.isFinite(count)) return null;
        if (count === 1) {
          await runCommand(creds, ['EXPIRE', fullKey, String(ttl)]);
        }
        return Math.floor(count);
      } catch {
        return null;
      }
    },

    async reset(key) {
      const creds = resolveUpstashCredentials(env);
      const fullKey = formatKey(key);
      if (!creds || !fullKey) return false;
      try {
        await runCommand(creds, ['DEL', fullKey]);
        return true;
      } catch {
        return false;
      }
    },
  };
}

export const OLIV_FTRACK_KEY_PREFIX = 'oliv:ftrack:';
export const OLIV_VTRACK_KEY_PREFIX = 'oliv:vtrack:';
export const OLIV_OPENSKY_OAUTH_TOKEN_KEY = 'oliv:opensky:oauth_token';
export const OLIV_VESSELS_WARM_SNAPSHOT_KEY = 'oliv:vessels:warm_snapshot';
const MAX_TRACK_VALUE_BYTES = 32 * 1024;
const MAX_PIPELINE_COMMANDS = 40;

/**
 * Create an optional Upstash Redis REST track & token store for regional aircraft
 * (`oliv:ftrack:<icao24>`, 6h TTL), vessel (`oliv:vtrack:<mmsi>`, 12h TTL)
 * breadcrumb ring buffers, OpenSky OAuth2 tokens (`oliv:opensky:oauth_token`),
 * and throttled rolling warm vessel snapshots (`oliv:vessels:warm_snapshot`, 30m TTL),
 * using Upstash `/pipeline` batching to stay well within free-tier command limits.
 */
export function createUpstashTrackStore({
  env = () => process.env,
  fetchImpl = (...args) => globalThis.fetch(...args),
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
  const formatTrackKey = (kind, id) => {
    const clean = String(id || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '');
    if (!clean) return '';
    return kind === 'vessel'
      ? `${OLIV_VTRACK_KEY_PREFIX}${clean}`
      : `${OLIV_FTRACK_KEY_PREFIX}${clean}`;
  };

  return {
    isEnabled() {
      return resolveUpstashCredentials(env) !== null;
    },

    formatTrackKey,

    async getOAuthToken(key = OLIV_OPENSKY_OAUTH_TOKEN_KEY) {
      const creds = resolveUpstashCredentials(env);
      const fullKey = String(key || OLIV_OPENSKY_OAUTH_TOKEN_KEY).trim();
      if (!creds || !fullKey) return null;
      try {
        const response = await fetchImpl(
          `${creds.url}/get/${encodeURIComponent(fullKey)}`,
          {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${creds.token}`,
              Accept: 'application/json',
            },
            signal: AbortSignal.timeout(timeoutMs),
          },
        );
        if (!response?.ok) return null;
        const payload = await response.json();
        const raw = payload?.result;
        if (typeof raw !== 'string' || !raw) return null;
        return JSON.parse(raw);
      } catch {
        return null;
      }
    },

    async setOAuthToken(
      value,
      ttlSeconds = 1680,
      key = OLIV_OPENSKY_OAUTH_TOKEN_KEY,
    ) {
      const creds = resolveUpstashCredentials(env);
      const fullKey = String(key || OLIV_OPENSKY_OAUTH_TOKEN_KEY).trim();
      if (!creds || !fullKey || !value) return false;
      const ttl = Math.max(
        30,
        Math.min(86_400, Math.round(Number(ttlSeconds) || 1680)),
      );
      try {
        const response = await fetchImpl(creds.url, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${creds.token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify([
            'SET',
            fullKey,
            JSON.stringify(value),
            'EX',
            String(ttl),
          ]),
          signal: AbortSignal.timeout(timeoutMs),
        });
        return Boolean(response?.ok);
      } catch {
        return false;
      }
    },

    async getWarmVesselSnapshot(key = OLIV_VESSELS_WARM_SNAPSHOT_KEY) {
      const creds = resolveUpstashCredentials(env);
      const fullKey = String(key || OLIV_VESSELS_WARM_SNAPSHOT_KEY).trim();
      if (!creds || !fullKey) return null;
      try {
        const response = await fetchImpl(
          `${creds.url}/get/${encodeURIComponent(fullKey)}`,
          {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${creds.token}`,
              Accept: 'application/json',
            },
            signal: AbortSignal.timeout(Math.max(timeoutMs, 2000)),
          },
        );
        if (!response?.ok) return null;
        const payload = await response.json();
        const raw = payload?.result;
        if (typeof raw !== 'string' || !raw) return null;
        if (raw.startsWith(BLOB_GZIP_PREFIX)) {
          const decoded = gunzipSync(
            Buffer.from(raw.slice(BLOB_GZIP_PREFIX.length), 'base64'),
          ).toString('utf8');
          return JSON.parse(decoded);
        }
        return JSON.parse(raw);
      } catch {
        return null;
      }
    },

    async setWarmVesselSnapshot(
      value,
      ttlSeconds = 1800,
      key = OLIV_VESSELS_WARM_SNAPSHOT_KEY,
    ) {
      const creds = resolveUpstashCredentials(env);
      const fullKey = String(key || OLIV_VESSELS_WARM_SNAPSHOT_KEY).trim();
      if (!creds || !fullKey || !value) return false;
      const ttl = Math.max(
        60,
        Math.min(7200, Math.round(Number(ttlSeconds) || 1800)),
      );
      try {
        const serialized = JSON.stringify(value);
        const encoded =
          serialized.length > 2048
            ? `${BLOB_GZIP_PREFIX}${gzipSync(Buffer.from(serialized, 'utf8'), { level: 6 }).toString('base64')}`
            : serialized;
        if (
          Buffer.byteLength(encoded, 'utf8') > DEFAULT_MAX_BLOB_ENCODED_BYTES
        ) {
          return false;
        }
        const response = await fetchImpl(creds.url, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${creds.token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(['SET', fullKey, encoded, 'EX', String(ttl)]),
          signal: AbortSignal.timeout(Math.max(timeoutMs, 2500)),
        });
        return Boolean(response?.ok);
      } catch {
        return false;
      }
    },

    async getTrack(kind, id) {
      const creds = resolveUpstashCredentials(env);
      const fullKey = formatTrackKey(kind, id);
      if (!creds || !fullKey) return null;
      try {
        const response = await fetchImpl(
          `${creds.url}/get/${encodeURIComponent(fullKey)}`,
          {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${creds.token}`,
              Accept: 'application/json',
            },
            signal: AbortSignal.timeout(timeoutMs),
          },
        );
        if (!response?.ok) return null;
        const payload = await response.json();
        const raw = payload?.result;
        if (typeof raw !== 'string' || !raw) return null;
        return JSON.parse(raw);
      } catch {
        return null;
      }
    },

    async batchSetTracks(entries = []) {
      const creds = resolveUpstashCredentials(env);
      if (!creds || !Array.isArray(entries) || entries.length === 0) {
        return false;
      }
      const commands = [];
      for (const entry of entries) {
        if (commands.length >= MAX_PIPELINE_COMMANDS) break;
        const fullKey = formatTrackKey(entry?.kind, entry?.id);
        if (!fullKey || !entry?.value) continue;
        const serialized = JSON.stringify(entry.value);
        if (Buffer.byteLength(serialized, 'utf8') > MAX_TRACK_VALUE_BYTES) {
          continue;
        }
        const defaultTtl = entry?.kind === 'vessel' ? 12 * 3600 : 6 * 3600;
        const ttl = Math.max(
          60,
          Math.min(
            24 * 3600,
            Math.round(Number(entry.ttlSeconds) || defaultTtl),
          ),
        );
        commands.push(['SET', fullKey, serialized, 'EX', String(ttl)]);
      }
      if (commands.length === 0) return false;
      try {
        const response = await fetchImpl(`${creds.url}/pipeline`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${creds.token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(commands),
          signal: AbortSignal.timeout(Math.max(timeoutMs, 2500)),
        });
        return Boolean(response?.ok);
      } catch {
        return false;
      }
    },
  };
}
