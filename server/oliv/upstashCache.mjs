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

export const OLIV_CACHE_KEY_PREFIX = 'oliv:cache:';
export const OLIV_RATELIMIT_KEY_PREFIX = 'oliv:ratelimit:';
const DEFAULT_TIMEOUT_MS = 1500;
const DEFAULT_CACHE_TTL_SECONDS = 20;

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
            signal: AbortSignal.timeout(timeoutMs),
          },
        );
        if (!response.ok) return null;
        const payload = await response.json();
        const raw = payload?.result;
        if (typeof raw !== 'string' || !raw) return null;
        return JSON.parse(raw);
      } catch {
        return null;
      }
    },

    async setJson(key, value, ttlSeconds = DEFAULT_CACHE_TTL_SECONDS) {
      const creds = resolveUpstashCredentials(env);
      const fullKey = normalizeCacheKey(key, keyPrefix);
      if (!creds || !fullKey) return false;
      const ttl = Math.max(
        1,
        Math.round(Number(ttlSeconds) || DEFAULT_CACHE_TTL_SECONDS),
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
