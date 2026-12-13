/**
 * Optional Upstash Redis REST cold-start feed cache for O.L.I.V.
 *
 * Uses native Node 24 `fetch` with a tight timeout and fail-open behavior so
 * missing credentials (`UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`)
 * or transient network blips seamlessly degrade to local in-memory caches
 * without ever failing a live feed request.
 */

const DEFAULT_TIMEOUT_MS = 1500;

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

/**
 * Create a lightweight fail-open Upstash Redis REST JSON cache client.
 */
export function createUpstashCache({
  env = () => process.env,
  fetchImpl = (...args) => globalThis.fetch(...args),
  timeoutMs = DEFAULT_TIMEOUT_MS,
  keyPrefix = 'oliv:feed:',
} = {}) {
  const resolveCredentials = () => {
    const current = env() || {};
    const url = sanitizeEnvSecret(current.UPSTASH_REDIS_REST_URL).replace(
      /\/+$/,
      '',
    );
    const token = sanitizeEnvSecret(current.UPSTASH_REDIS_REST_TOKEN);
    if (!url || !token || !/^https?:\/\//i.test(url)) return null;
    return { url, token };
  };

  return {
    isEnabled() {
      return resolveCredentials() !== null;
    },

    async getJson(key) {
      const creds = resolveCredentials();
      if (!creds || !key) return null;
      try {
        const fullKey = `${keyPrefix}${key}`;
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

    async setJson(key, value, ttlSeconds = 20) {
      const creds = resolveCredentials();
      if (!creds || !key) return false;
      try {
        const fullKey = `${keyPrefix}${key}`;
        const ttl = Math.max(1, Math.round(Number(ttlSeconds) || 20));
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
