/**
 * Authenticated Runtime Capability & Key Bridge for O.L.I.V. on Cloud Run.
 *
 * Responsibilities:
 *  1. Sanitize server-side API keys (including 2026 `AQ.` Gemini Auth Keys
 *     from Cloud Run Secret Manager) of stray whitespace, newlines, or
 *     surrounding quotes without altering the `generativelanguage.googleapis.com`
 *     endpoint or leaking any key material to clients.
 *  2. Inject ONLY explicitly browser-side (`clientExposed`), domain-restricted
 *     runtime tokens (`CESIUM_ION_TOKEN`, `GOOGLE_MAPS_API_KEY`) and
 *     non-sensitive runtime flags (`oliv-default-provider`, `oliv-cloudrun`)
 *     as HTML `<meta>` tags on authenticated `index.html` responses — zero
 *     inline `<script>` (100% CSP compliant) and zero server-secret exposure.
 *  3. Expose an authenticated, read-only Cloud Run `/api/setup/status` view
 *     so the `POWER UP` panel reflects live Cloud Run env capabilities (Gemini,
 *     FIRMS, Cesium Ion, Google Maps, Open Waters AIS) and cleanly refuses
 *     local `.env` writes (`POST /api/setup/keys` -> `403 cloudrun-readonly`).
 */

import { createHash } from 'node:crypto';
import { keySetupStatus } from '../../src/keySetupCore.mjs';
import { isCodespacesProxyEnabled } from '../../src/localRequestGate.mjs';
import { sameSiteGated } from '../providers/common/same-site.js';
import { isCloudRunEnvironment } from './cloudAuthGate.mjs';
import {
  OPENWATERS_ATTRIBUTION,
  OPENWATERS_SOURCE_LABEL,
} from './openWatersAis.mjs';
import { isUpstashConfigured, sanitizeEnvSecret } from './upstashCache.mjs';

const SANITIZED_ENV_KEYS = Object.freeze([
  'GEMINI_API_KEY',
  'OPENAI_API_KEY',
  'FIRMS_MAP_KEY',
  'CESIUM_ION_TOKEN',
  'VITE_CESIUM_ION_TOKEN',
  'GOOGLE_MAPS_API_KEY',
  'GOOGLE_MAPS_SERVER_API_KEY',
  'MAPILLARY_CLIENT_TOKEN',
  'TOMTOM_API_KEY',
  'OPENAQ_API_KEY',
  'OPENWATERS_API_KEY',
  'UPSTASH_REDIS_REST_URL',
  'UPSTASH_REDIS_REST_TOKEN',
  'OLIV_ACCESS_KEY',
  'OPENSKY_CLIENT_ID',
  'OPENSKY_CLIENT_SECRET',
]);

export const CLOUDRUN_KEY_SETUP_NOTICE =
  'Keys are managed by Google Cloud Run environment variables / Secret Manager. Local .env writes are disabled.';

/**
 * Sanitize a Gemini API key (both legacy `AIza...` and 2026 `AQ.` Google Auth
 * Keys) by trimming whitespace, CR/LF, and stray matching quotes.
 */
export function sanitizeGeminiApiKey(raw) {
  return sanitizeEnvSecret(raw);
}

/**
 * Normalize known key env vars in-place on `targetEnv` (typically `process.env`
 * on Cloud Run boot) so upstream providers (`server/providers/gemini/*`,
 * `server/providers/firms.js`, `server/providers/traffic.js`,
 * `server/providers/openAq.js`) never fail with `API_KEY_INVALID` / `403` due
 * to stray quotes or trailing newlines from Secret Manager mounts.
 */
export function sanitizeRuntimeEnvKeys(targetEnv = process.env) {
  if (!targetEnv || typeof targetEnv !== 'object') return;
  for (const name of SANITIZED_ENV_KEYS) {
    if (typeof targetEnv[name] === 'string') {
      const cleaned = sanitizeEnvSecret(targetEnv[name]);
      if (cleaned !== targetEnv[name]) {
        targetEnv[name] = cleaned;
      }
    }
  }
}

/**
 * Resolve ONLY the explicitly browser-exposed, domain-restricted client keys
 * (`CESIUM_ION_TOKEN`, `GOOGLE_MAPS_API_KEY`, `MAPILLARY_CLIENT_TOKEN`) from
 * runtime env.
 * Server-only secrets (`GEMINI_API_KEY`, `FIRMS_MAP_KEY`, `TOMTOM_API_KEY`,
 * `OPENAQ_API_KEY`, `OLIV_ACCESS_KEY`, `OPENWATERS_API_KEY`,
 * `UPSTASH_REDIS_REST_TOKEN`, `OPENSKY_CLIENT_SECRET`) are NEVER returned here.
 */
export function resolveRuntimeClientKeys(currentEnv = process.env) {
  const cesiumIonToken =
    sanitizeEnvSecret(currentEnv?.CESIUM_ION_TOKEN) ||
    sanitizeEnvSecret(currentEnv?.VITE_CESIUM_ION_TOKEN);
  const googleMapsApiKey = sanitizeEnvSecret(currentEnv?.GOOGLE_MAPS_API_KEY);
  const mapillaryClientToken = sanitizeEnvSecret(
    currentEnv?.MAPILLARY_CLIENT_TOKEN,
  );
  return {
    cesiumIonToken,
    googleMapsApiKey,
    mapillaryClientToken,
  };
}

/**
 * Build the passcode-protected runtime configuration payload shared identically
 * between synchronous `<head>` injection (`window.__OLIV_RUNTIME_CONFIG__`)
 * and `GET /api/oliv/runtime-config`.
 *
 * Exposes ONLY domain-restricted client tokens (`cesiumIonToken`,
 * `googleMapsApiKey`, `mapillaryClientToken`) and boolean server-key readiness
 * flags (`hasTomtomKey`, `hasOpenAqKey`, `hasFirmsKey`, `hasOpenWatersKey`,
 * `hasOpenSkyKey`, `hasGeminiKey`, `cloudRun`) — ZERO server-only secret values.
 */
export function buildOlivRuntimeConfig(currentEnv = process.env) {
  const { cesiumIonToken, googleMapsApiKey, mapillaryClientToken } =
    resolveRuntimeClientKeys(currentEnv);
  const hasTomtomKey = Boolean(sanitizeEnvSecret(currentEnv?.TOMTOM_API_KEY));
  const hasOpenAqKey = Boolean(sanitizeEnvSecret(currentEnv?.OPENAQ_API_KEY));
  const hasFirmsKey = Boolean(sanitizeEnvSecret(currentEnv?.FIRMS_MAP_KEY));
  const hasOpenWatersKey = Boolean(
    sanitizeEnvSecret(currentEnv?.OPENWATERS_API_KEY),
  );
  const hasOpenSkyKey = Boolean(
    sanitizeEnvSecret(currentEnv?.OPENSKY_CLIENT_ID) &&
    sanitizeEnvSecret(currentEnv?.OPENSKY_CLIENT_SECRET),
  );
  const hasGeminiKey = Boolean(
    sanitizeGeminiApiKey(currentEnv?.GEMINI_API_KEY),
  );
  return {
    cesiumIonToken,
    googleMapsApiKey,
    mapillaryClientToken,
    hasTomtomKey,
    hasOpenAqKey,
    hasFirmsKey,
    hasOpenWatersKey,
    hasOpenSkyKey,
    hasGeminiKey,
    cloudRun: isCloudRunEnvironment(currentEnv),
  };
}

/**
 * Build the non-sensitive `/api/oliv/capabilities` JSON payload.
 * Contains ONLY boolean/provider-label capability flags — zero key values.
 */
export function buildOlivCapabilities(currentEnv = process.env) {
  const hasGemini = Boolean(sanitizeGeminiApiKey(currentEnv?.GEMINI_API_KEY));
  const hasOpenAi = Boolean(sanitizeEnvSecret(currentEnv?.OPENAI_API_KEY));
  const hasFirms = Boolean(sanitizeEnvSecret(currentEnv?.FIRMS_MAP_KEY));
  const hasTomtom = Boolean(sanitizeEnvSecret(currentEnv?.TOMTOM_API_KEY));
  const hasOpenAq = Boolean(sanitizeEnvSecret(currentEnv?.OPENAQ_API_KEY));
  const hasOpenWatersToken = Boolean(
    sanitizeEnvSecret(currentEnv?.OPENWATERS_API_KEY),
  );
  const { cesiumIonToken, googleMapsApiKey, mapillaryClientToken } =
    resolveRuntimeClientKeys(currentEnv);
  const upstashRedis = isUpstashConfigured(currentEnv);
  const cloudRun = isCloudRunEnvironment(currentEnv);

  return {
    providers: {
      gemini: hasGemini,
      openai: hasOpenAi,
    },
    defaultProvider: hasGemini && !hasOpenAi ? 'gemini' : 'openai',
    hudSummaryProvider: hasOpenAi ? 'openai' : hasGemini ? 'gemini' : 'none',
    feeds: {
      vessels: 'openwaters',
      vesselsSource: OPENWATERS_SOURCE_LABEL,
      vesselsAttribution: OPENWATERS_ATTRIBUTION,
      openWaters: true,
      openWatersToken: hasOpenWatersToken,
      firms: hasFirms,
      tomtom: hasTomtom,
      mapillary: Boolean(mapillaryClientToken),
      openaq: hasOpenAq,
      flightsFallback: ['adsb.fi', 'adsb.lol'],
    },
    tiles: {
      cesiumIon: Boolean(cesiumIonToken),
      googleMaps: Boolean(googleMapsApiKey),
    },
    cache: {
      upstashRedis,
    },
    cloudRun,
    codespaces: isCodespacesProxyEnabled(currentEnv),
  };
}

function escapeHtmlAttr(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function serializeSafeInlineJson(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/**
 * Build the synchronous inline `<script>` body seeding
 * `window.__OLIV_RUNTIME_CONFIG__` and its exact SHA-256 CSP hash (zero
 * `'unsafe-inline'` required).
 */
export function buildRuntimeBootstrapScript(currentEnv = process.env) {
  const config = buildOlivRuntimeConfig(currentEnv);
  const scriptBody = `window.__OLIV_RUNTIME_CONFIG__ = ${serializeSafeInlineJson(config)};`;
  const digest = createHash('sha256')
    .update(scriptBody, 'utf8')
    .digest('base64');
  return {
    config,
    scriptBody,
    scriptTag: `<script id="oliv-runtime-config">${scriptBody}</script>`,
    scriptCspHash: `sha256-${digest}`,
  };
}

/**
 * Append a SHA-256 script hash (`'sha256-...'`) into the `script-src` directive
 * of a Content-Security-Policy header without weakening CSP to `'unsafe-inline'`.
 */
export function appendCspScriptHash(cspHeader, scriptCspHash) {
  const csp = String(cspHeader || '');
  const hash = String(scriptCspHash || '').trim();
  if (!csp || !hash) return csp;
  const token = `'${hash}'`;
  if (csp.includes(token)) return csp;
  if (/\bscript-src\b/i.test(csp)) {
    return csp.replace(/(\bscript-src\b[^;]*)/i, `$1 ${token}`);
  }
  return `${csp}; script-src 'self' ${token}`;
}

/**
 * Inject CSP-safe `<meta>` runtime tags into authenticated `index.html`:
 *  - `oliv-default-provider="gemini"` when Gemini is configured without OpenAI
 *  - `oliv-cloudrun="true"` when running on Cloud Run
 *  - `oliv-cesium-token` / `oliv-google-maps-key` / `oliv-mapillary-token` when
 *    those browser-exposed client keys are provided as Cloud Run runtime env vars
 *
 * NEVER writes server secrets.
 */
export function injectRuntimeClientMeta(html, currentEnv = process.env) {
  let out = String(html || '');
  if (!/<\/head>/i.test(out)) return out;

  const tags = [];
  const hasGemini = Boolean(sanitizeGeminiApiKey(currentEnv?.GEMINI_API_KEY));
  const hasOpenAi = Boolean(sanitizeEnvSecret(currentEnv?.OPENAI_API_KEY));
  if (
    hasGemini &&
    !hasOpenAi &&
    !out.includes('name="oliv-default-provider"')
  ) {
    tags.push('  <meta name="oliv-default-provider" content="gemini" />');
  }

  if (
    isCloudRunEnvironment(currentEnv) &&
    !out.includes('name="oliv-cloudrun"')
  ) {
    tags.push('  <meta name="oliv-cloudrun" content="true" />');
  }

  const { cesiumIonToken, googleMapsApiKey, mapillaryClientToken } =
    resolveRuntimeClientKeys(currentEnv);
  if (cesiumIonToken && !out.includes('name="oliv-cesium-token"')) {
    tags.push(
      `  <meta name="oliv-cesium-token" content="${escapeHtmlAttr(cesiumIonToken)}" />`,
    );
  }
  if (googleMapsApiKey && !out.includes('name="oliv-google-maps-key"')) {
    tags.push(
      `  <meta name="oliv-google-maps-key" content="${escapeHtmlAttr(googleMapsApiKey)}" />`,
    );
  }
  if (mapillaryClientToken && !out.includes('name="oliv-mapillary-token"')) {
    tags.push(
      `  <meta name="oliv-mapillary-token" content="${escapeHtmlAttr(mapillaryClientToken)}" />`,
    );
  }

  if (tags.length === 0) return out;
  return out.replace(/<\/head>/i, `${tags.join('\n')}\n</head>`);
}

/**
 * Inject BOTH `<meta>` runtime tags AND a synchronous `<script id="oliv-runtime-config">`
 * block into `<head>` BEFORE any module `<script>` tag executes, eliminating
 * cold-boot races where upstream layers/providers evaluate before
 * `fetch('/api/oliv/runtime-config')` settles.
 *
 * Returns `{ html, scriptCspHash, config }` so the caller can whitelist the
 * exact SHA-256 hash in the response's `Content-Security-Policy` header.
 */
export function injectRuntimeClientBootstrap(html, currentEnv = process.env) {
  let out = injectRuntimeClientMeta(html, currentEnv);
  const { config, scriptTag, scriptCspHash } =
    buildRuntimeBootstrapScript(currentEnv);
  if (!/<\/head>/i.test(out)) {
    return { html: out, scriptCspHash, config };
  }

  // Strip any stale injected bootstrap script before re-injecting.
  out = out.replace(
    /\s*<script\s+id="oliv-runtime-config">[\s\S]*?<\/script>\s*/gi,
    '\n',
  );

  // Inject inside <head> strictly BEFORE the first <script tag in <head> (or before </head>).
  const headCloseIdx = out.search(/<\/head>/i);
  const headSection = out.slice(0, headCloseIdx);
  const firstScriptInHead = headSection.search(/<script\b/i);
  if (firstScriptInHead >= 0) {
    out =
      out.slice(0, firstScriptInHead) +
      `${scriptTag}\n  ` +
      out.slice(firstScriptInHead);
  } else {
    out = out.replace(/<\/head>/i, `  ${scriptTag}\n</head>`);
  }

  return { html: out, scriptCspHash, config };
}

/**
 * Build the read-only Cloud Run `/api/setup/status` payload so `POWER UP`
 * reflects real server/runtime key availability without enabling local `.env`
 * writes or falsely flagging `Live Vessels` as missing an `AISSTREAM_API_KEY`.
 */
export function buildCloudRunKeySetupStatus(currentEnv = process.env) {
  const normalizedEnv = { ...(currentEnv || {}) };
  for (const name of SANITIZED_ENV_KEYS) {
    if (typeof normalizedEnv[name] === 'string') {
      normalizedEnv[name] = sanitizeEnvSecret(normalizedEnv[name]);
    }
  }
  if (!normalizedEnv.CESIUM_ION_TOKEN && normalizedEnv.VITE_CESIUM_ION_TOKEN) {
    normalizedEnv.CESIUM_ION_TOKEN = normalizedEnv.VITE_CESIUM_ION_TOKEN;
  }

  const base = keySetupStatus(normalizedEnv);
  const keys = base.keys.map((entry) => {
    if (entry.id === 'aisstream') {
      return {
        ...entry,
        title: 'OPEN WATERS AIS',
        unlocks:
          'Superseded by Open Waters AIS (healthy; aisstream.io retired Dec 31, 2026; optional OPENWATERS_API_KEY enables /v0/stream & higher limits)',
        getUrl: 'https://openwaters.io/api/ais/',
        envVars: ['OPENWATERS_API_KEY'],
        set: true,
        status: 'superseded_healthy',
        supersededBy: 'Open Waters AIS',
        managed: 'external',
      };
    }
    return {
      ...entry,
      managed: 'external',
    };
  });

  return {
    keys,
    setCount: keys.filter((k) => k.set).length,
    total: keys.length,
    store: 'cloudrun-env',
    readOnly: true,
    cloudRun: true,
    notice: CLOUDRUN_KEY_SETUP_NOTICE,
  };
}

function sendJson(res, statusCode, payload) {
  if (res.destroyed || res.writableEnded) return;
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(payload));
}

/**
 * Passcode-protected `GET /api/oliv/runtime-config` middleware exposing
 * runtime client tokens (`mapillaryClientToken`, `cesiumIonToken`,
 * `googleMapsApiKey`) and `hasTomtomKey` behind `cloudAuthGate.mjs` and
 * `sameSiteGated`.
 */
export function createOlivRuntimeConfigHandler({
  env = () => process.env,
} = {}) {
  return sameSiteGated((req, res) => {
    const method = String(req.method || 'GET').toUpperCase();
    if (method !== 'GET') {
      res.setHeader('Allow', 'GET');
      sendJson(res, 405, { error: 'Method Not Allowed' });
      return;
    }
    sendJson(res, 200, buildOlivRuntimeConfig(env() || {}));
  });
}

/**
 * Lightweight pre-handler mounted ahead of upstream `/api/tomtom` ensuring
 * `process.env.TOMTOM_API_KEY` is synced and sanitized from runtime `env()`
 * before upstream `tomtomProxy()` evaluates `/status` or legacy -> Orbis
 * flow-tile fallback.
 */
export function createTomTomEnvSanitizerMiddleware({
  env = () => process.env,
} = {}) {
  const syncKey = () => {
    const currentEnv = env() || {};
    const cleaned = sanitizeEnvSecret(currentEnv.TOMTOM_API_KEY);
    if (cleaned && process.env.TOMTOM_API_KEY !== cleaned) {
      process.env.TOMTOM_API_KEY = cleaned;
    }
  };
  syncKey();
  return (_req, _res, next) => {
    syncKey();
    next();
  };
}

/**
 * Authenticated Cloud Run `/api/setup` middleware:
 *  - Active only when running on Cloud Run (`isCloudRunEnvironment(env)`).
 *  - Serves read-only `GET /api/setup/status` (no `.env` file touch).
 *  - Refuses `POST /api/setup/keys` cleanly with `403 cloudrun-readonly`.
 */
export function createCloudRunKeySetupMiddleware({
  env = () => process.env,
} = {}) {
  const gatedHandler = sameSiteGated((req, res, next) => {
    const currentEnv = env() || {};
    if (!isCloudRunEnvironment(currentEnv)) {
      return next();
    }
    const pathname = String(req.url || '/').split('?', 1)[0];
    const method = String(req.method || 'GET').toUpperCase();

    if (pathname === '/status') {
      if (method !== 'GET') {
        res.setHeader('Allow', 'GET');
        sendJson(res, 405, { error: 'Method not allowed', code: 'method' });
        return undefined;
      }
      sendJson(res, 200, buildCloudRunKeySetupStatus(currentEnv));
      return undefined;
    }

    if (pathname === '/keys') {
      sendJson(res, 403, {
        error: CLOUDRUN_KEY_SETUP_NOTICE,
        code: 'cloudrun-readonly',
      });
      return undefined;
    }

    return next();
  });

  return (req, res, next) => {
    if (!isCloudRunEnvironment(env() || {})) {
      return next();
    }
    return gatedHandler(req, res, next);
  };
}
