/**
 * Stage 3.0.2 — Built-In WebAPK Provider & Live Feed Diagnostics Endpoint
 * (`server/oliv/diagnosticsRoutes.mjs`).
 *
 * Exposes authenticated server endpoint `/api/oliv/diagnostics/ping` (GET/POST):
 *  - Reports strictly boolean configuration status (`true` / `false`, NEVER
 *    secret values, prefixes, or hashes) across all 12 Cloud Run environment
 *    keys.
 *  - Probes live reachability, HTTP status, and round-trip latency (`ms`) for:
 *      1. `adsb.fi` tar1090 trace shards
 *      2. OpenSky OAuth2 token / OpenID endpoint
 *      3. Open Waters AIS REST API
 *      4. USGS / NOAA CSEP live delta feeds
 *      5. Upstash Redis REST `/ping`
 *
 * Strictly protected by `cloudAuthGate` + internal defense-in-depth
 * `sameSiteGated` and `OLIV_CLOUD_AUTH_VERIFIED` 401 checks.
 */

import { performance } from 'node:perf_hooks';
import { sameSiteGated } from '../providers/common/same-site.js';
import {
  OLIV_CLOUD_AUTH_VERIFIED,
  isAuthGateEnabled,
} from './cloudAuthGate.mjs';
import {
  OPENWATERS_USER_AGENT,
  OPENWATERS_VESSELS_URL,
} from './openWatersAis.mjs';
import { sanitizeEnvSecret } from './upstashCache.mjs';

export const DIAGNOSTIC_PING_TIMEOUT_MS = 3_500;

export const CLOUDRUN_DIAGNOSTIC_KEYS = Object.freeze([
  'GEMINI_API_KEY',
  'OLIV_ACCESS_KEY',
  'CESIUM_ION_TOKEN',
  'OPENSKY_CLIENT_ID',
  'OPENSKY_CLIENT_SECRET',
  'OPENWATERS_API_KEY',
  'UPSTASH_REDIS_REST_URL',
  'UPSTASH_REDIS_REST_TOKEN',
  'FIRMS_MAP_KEY',
  'OPENAQ_API_KEY',
  'TOMTOM_API_KEY',
  'MAPILLARY_CLIENT_TOKEN',
]);

const DIAG_USER_AGENT =
  'OLIV-Omni/3.3 (+https://oliv-omni-950765575257.australia-southeast1.run.app)';
const ADSB_FI_TRACE_PROBE_URL =
  'https://globe.adsb.fi/data/traces/00/trace_recent_7c0000.json';
const OPENSKY_OAUTH_TOKEN_URL =
  'https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token';
const OPENSKY_OIDC_DISCOVERY_URL =
  'https://auth.opensky-network.org/auth/realms/opensky-network/.well-known/openid-configuration';
const USGS_CSEP_PROBE_URL =
  'https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&limit=1';
const NOAA_SCALES_PROBE_URL =
  'https://services.swpc.noaa.gov/products/noaa-scales.json';

/**
 * Inspect all 12 Cloud Run environment keys and return strictly boolean
 * presence flags (zero secret characters, lengths, or prefixes ever exposed).
 */
export function inspectCloudRunEnvKeys(currentEnv = process.env) {
  const e = currentEnv || {};
  return {
    GEMINI_API_KEY: Boolean(sanitizeEnvSecret(e.GEMINI_API_KEY)),
    OLIV_ACCESS_KEY: Boolean(sanitizeEnvSecret(e.OLIV_ACCESS_KEY)),
    CESIUM_ION_TOKEN: Boolean(
      sanitizeEnvSecret(e.CESIUM_ION_TOKEN || e.VITE_CESIUM_ION_TOKEN),
    ),
    OPENSKY_CLIENT_ID: Boolean(sanitizeEnvSecret(e.OPENSKY_CLIENT_ID)),
    OPENSKY_CLIENT_SECRET: Boolean(sanitizeEnvSecret(e.OPENSKY_CLIENT_SECRET)),
    OPENWATERS_API_KEY: Boolean(sanitizeEnvSecret(e.OPENWATERS_API_KEY)),
    UPSTASH_REDIS_REST_URL: Boolean(
      sanitizeEnvSecret(e.UPSTASH_REDIS_REST_URL),
    ),
    UPSTASH_REDIS_REST_TOKEN: Boolean(
      sanitizeEnvSecret(e.UPSTASH_REDIS_REST_TOKEN),
    ),
    FIRMS_MAP_KEY: Boolean(sanitizeEnvSecret(e.FIRMS_MAP_KEY)),
    OPENAQ_API_KEY: Boolean(sanitizeEnvSecret(e.OPENAQ_API_KEY)),
    TOMTOM_API_KEY: Boolean(sanitizeEnvSecret(e.TOMTOM_API_KEY)),
    MAPILLARY_CLIENT_TOKEN: Boolean(
      sanitizeEnvSecret(e.MAPILLARY_CLIENT_TOKEN),
    ),
  };
}

function sendJson(res, statusCode, payload) {
  if (res.destroyed || res.writableEnded) return;
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

async function timedProbe(id, label, fn) {
  const t0 = performance.now();
  try {
    const out = await fn();
    const latencyMs = Math.max(0, Math.round(performance.now() - t0));
    return {
      id,
      label,
      reachable: Boolean(out?.reachable),
      status: Number.isFinite(Number(out?.status)) ? Number(out.status) : null,
      latencyMs,
      detail: String(out?.detail || (out?.reachable ? 'OK' : 'UNREACHABLE')),
    };
  } catch (err) {
    const latencyMs = Math.max(0, Math.round(performance.now() - t0));
    const reason =
      err?.name === 'TimeoutError' || err?.name === 'AbortError'
        ? 'TIMEOUT'
        : 'NETWORK_ERROR';
    return {
      id,
      label,
      reachable: false,
      status: null,
      latencyMs,
      detail: reason,
    };
  }
}

/**
 * Run bounded live probes across all 5 operational feeds.
 * Never logs or returns secret credentials, tokens, or private Redis URLs.
 */
export async function runLiveFeedDiagnostics({
  currentEnv = process.env,
  fetchImpl = null,
  timeoutMs = DIAGNOSTIC_PING_TIMEOUT_MS,
  allowNetwork = true,
} = {}) {
  const envKeys = inspectCloudRunEnvKeys(currentEnv);
  const activeFetch =
    typeof fetchImpl === 'function'
      ? fetchImpl
      : (...args) => globalThis.fetch(...args);

  if (!allowNetwork && typeof fetchImpl !== 'function') {
    return {
      ok: true,
      checkedAt: new Date().toISOString(),
      statelessMode: true,
      envKeys,
      feeds: [
        {
          id: 'adsb_fi_traces',
          label: 'adsb.fi Trace Shards',
          reachable: false,
          status: null,
          latencyMs: 0,
          detail: 'STATELESS_OFFLINE_DRY_RUN',
        },
        {
          id: 'opensky_oauth2',
          label: 'OpenSky OAuth2',
          reachable: false,
          status: null,
          latencyMs: 0,
          detail:
            envKeys.OPENSKY_CLIENT_ID && envKeys.OPENSKY_CLIENT_SECRET
              ? 'STATELESS_OFFLINE_DRY_RUN'
              : 'MISSING_ENV',
        },
        {
          id: 'openwaters_ais',
          label: 'Open Waters AIS REST',
          reachable: false,
          status: null,
          latencyMs: 0,
          detail: 'STATELESS_OFFLINE_DRY_RUN',
        },
        {
          id: 'usgs_noaa_csep',
          label: 'USGS / NOAA CSEP Delta',
          reachable: false,
          status: null,
          latencyMs: 0,
          detail: 'STATELESS_OFFLINE_DRY_RUN',
        },
        {
          id: 'upstash_redis',
          label: 'Upstash Redis',
          reachable: false,
          status: null,
          latencyMs: 0,
          detail:
            envKeys.UPSTASH_REDIS_REST_URL && envKeys.UPSTASH_REDIS_REST_TOKEN
              ? 'STATELESS_OFFLINE_DRY_RUN'
              : 'MISSING_ENV',
        },
      ],
    };
  }

  const probes = await Promise.all([
    // 1. adsb.fi tar1090 historical trace shard CDN
    timedProbe('adsb_fi_traces', 'adsb.fi Trace Shards', async () => {
      const resp = await activeFetch(ADSB_FI_TRACE_PROBE_URL, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'User-Agent': DIAG_USER_AGENT,
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      void resp.body?.cancel?.().catch?.(() => {});
      // 200 (trace exists) or 404 (valid CDN response for synthetic hex) confirms reachability
      const reachable = resp.status >= 200 && resp.status < 500;
      return {
        reachable,
        status: resp.status,
        detail:
          resp.status === 200
            ? 'TRACE_CDN_OK'
            : resp.status === 404
              ? 'TRACE_CDN_REACHABLE'
              : `HTTP_${resp.status}`,
      };
    }),

    // 2. OpenSky OAuth2
    timedProbe('opensky_oauth2', 'OpenSky OAuth2', async () => {
      const clientId = sanitizeEnvSecret(currentEnv?.OPENSKY_CLIENT_ID);
      const clientSecret = sanitizeEnvSecret(currentEnv?.OPENSKY_CLIENT_SECRET);
      if (clientId && clientSecret) {
        const resp = await activeFetch(OPENSKY_OAUTH_TOKEN_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'User-Agent': DIAG_USER_AGENT,
          },
          body: `grant_type=client_credentials&client_id=${encodeURIComponent(clientId)}&client_secret=${encodeURIComponent(clientSecret)}`,
          signal: AbortSignal.timeout(timeoutMs),
        });
        void resp.body?.cancel?.().catch?.(() => {});
        return {
          reachable: resp.ok,
          status: resp.status,
          detail: resp.ok ? 'OAUTH2_TOKEN_OK' : `OAUTH2_HTTP_${resp.status}`,
        };
      }
      const resp = await activeFetch(OPENSKY_OIDC_DISCOVERY_URL, {
        method: 'GET',
        headers: { Accept: 'application/json', 'User-Agent': DIAG_USER_AGENT },
        signal: AbortSignal.timeout(timeoutMs),
      });
      void resp.body?.cancel?.().catch?.(() => {});
      return {
        reachable: resp.ok,
        status: resp.status,
        detail: resp.ok ? 'ENDPOINT_OK_NO_KEYS' : `HTTP_${resp.status}_NO_KEYS`,
      };
    }),

    // 3. Open Waters AIS REST
    timedProbe('openwaters_ais', 'Open Waters AIS REST', async () => {
      const apiKey = sanitizeEnvSecret(currentEnv?.OPENWATERS_API_KEY);
      const resp = await activeFetch(`${OPENWATERS_VESSELS_URL}?limit=1`, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'User-Agent': OPENWATERS_USER_AGENT,
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      void resp.body?.cancel?.().catch?.(() => {});
      return {
        reachable: resp.status >= 200 && resp.status < 500,
        status: resp.status,
        detail: resp.ok
          ? apiKey
            ? 'KEYED_REST_OK'
            : 'KEYLESS_REST_OK'
          : `HTTP_${resp.status}`,
      };
    }),

    // 4. USGS / NOAA CSEP delta
    timedProbe('usgs_noaa_csep', 'USGS / NOAA CSEP Delta', async () => {
      const [usgsRes, noaaRes] = await Promise.allSettled([
        activeFetch(USGS_CSEP_PROBE_URL, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'User-Agent': DIAG_USER_AGENT,
          },
          signal: AbortSignal.timeout(timeoutMs),
        }),
        activeFetch(NOAA_SCALES_PROBE_URL, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'User-Agent': DIAG_USER_AGENT,
          },
          signal: AbortSignal.timeout(timeoutMs),
        }),
      ]);
      const usgsStatus =
        usgsRes.status === 'fulfilled' ? usgsRes.value.status : null;
      const noaaStatus =
        noaaRes.status === 'fulfilled' ? noaaRes.value.status : null;
      if (usgsRes.status === 'fulfilled') {
        void usgsRes.value.body?.cancel?.().catch?.(() => {});
      }
      if (noaaRes.status === 'fulfilled') {
        void noaaRes.value.body?.cancel?.().catch?.(() => {});
      }
      const usgsOk =
        usgsStatus !== null && usgsStatus >= 200 && usgsStatus < 300;
      const noaaOk =
        noaaStatus !== null && noaaStatus >= 200 && noaaStatus < 300;
      return {
        reachable: usgsOk || noaaOk,
        status: usgsStatus ?? noaaStatus,
        detail: `USGS:${usgsStatus ?? 'ERR'} · NOAA:${noaaStatus ?? 'ERR'}`,
      };
    }),

    // 5. Upstash Redis REST
    timedProbe('upstash_redis', 'Upstash Redis', async () => {
      const rawUrl = sanitizeEnvSecret(currentEnv?.UPSTASH_REDIS_REST_URL);
      const token = sanitizeEnvSecret(currentEnv?.UPSTASH_REDIS_REST_TOKEN);
      if (!rawUrl || !token) {
        return {
          reachable: false,
          status: null,
          detail: 'MISSING_ENV',
        };
      }
      const baseUrl = rawUrl.replace(/\/+$/, '');
      const resp = await activeFetch(`${baseUrl}/ping`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      void resp.body?.cancel?.().catch?.(() => {});
      return {
        reachable: resp.ok,
        status: resp.status,
        detail: resp.ok ? 'PONG' : `HTTP_${resp.status}`,
      };
    }),
  ]);

  return {
    ok: true,
    checkedAt: new Date().toISOString(),
    statelessMode: false,
    envKeys,
    feeds: probes,
  };
}

/**
 * Create the authenticated `/api/oliv/diagnostics/*` middleware.
 */
export function createDiagnosticsMiddleware({
  env = () => process.env,
  fetchImpl = null,
  timeoutMs = DIAGNOSTIC_PING_TIMEOUT_MS,
} = {}) {
  return sameSiteGated(async (req, res, next) => {
    const currentEnv = env() || {};
    if (isAuthGateEnabled(currentEnv) && !req[OLIV_CLOUD_AUTH_VERIFIED]) {
      return sendJson(res, 401, {
        error: 'Authentication required',
        code: 'OLIV_AUTH_REQUIRED',
      });
    }

    const method = String(req.method || 'GET').toUpperCase();
    const parsedUrl = new URL(req.url || '/', 'http://localhost');
    const pathname = parsedUrl.pathname.replace(/\/+$/, '') || '/';

    if (pathname === '/ping') {
      if (method !== 'GET' && method !== 'POST') {
        res.setHeader('Allow', 'GET, POST');
        return sendJson(res, 405, { error: 'Method not allowed' });
      }
      const forceLive = parsedUrl.searchParams.get('live') === '1';
      const allowNetwork =
        forceLive || currentEnv.OLIV_STATELESS_NO_CACHE !== '1';
      const report = await runLiveFeedDiagnostics({
        currentEnv,
        fetchImpl,
        timeoutMs,
        allowNetwork,
      });
      return sendJson(res, 200, report);
    }

    return next ? next() : sendJson(res, 404, { error: 'Not found' });
  });
}
