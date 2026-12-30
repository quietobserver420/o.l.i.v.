/**
 * Fail-closed Google Cloud Run passcode authentication gate and `/healthz`
 * probe handler for O.L.I.V. OMNI.
 *
 * Security invariants:
 *  - `GET`/`HEAD /healthz` is always unauthenticated and returns `200 OK` JSON
 *    for Cloud Run startup and liveness probes.
 *  - When `K_SERVICE` (Cloud Run) is set OR `OLIV_ACCESS_KEY` is non-empty,
 *    every other route fails closed unless carrying a valid HMAC-SHA256 signed
 *    `oliv_session` cookie verified via `crypto.timingSafeEqual`.
 *  - When `K_SERVICE` is set WITHOUT `OLIV_ACCESS_KEY`, `/api/*` returns `503`
 *    JSON and browser requests render a dark setup notice instructing the owner
 *    to configure `OLIV_ACCESS_KEY`.
 *  - Unauthenticated `/api/*` (and `/mcp`) requests immediately receive `401`
 *    JSON with strict `API_CSP` and `Cache-Control: no-store`.
 *  - Unauthenticated browser requests render a sleek dark `O.L.I.V. OMNI`
 *    passcode login screen posting to `POST /oliv-auth`.
 *  - Valid passcodes are verified using constant-time HMAC + `timingSafeEqual`
 *    and mint a stateless 90-day (`Max-Age=7776000`) `HttpOnly; Secure;
 *    SameSite=Lax` cookie signed with `OLIV_ACCESS_KEY`.
 */

import {
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import {
  cloudRunOptionsFromEnv,
  codespacesOptionsFromEnv,
  isAllowedHost,
  resolveAllowedHosts,
} from '../../build/allowedHosts.js';
import {
  CLOUD_RUN_AUTH_SYMBOL,
  isCloudRunHost,
} from '../../src/localRequestGate.mjs';
import { createUpstashRateLimiter } from './upstashCache.mjs';

export const OLIV_SESSION_COOKIE_NAME = 'oliv_session';
export const OLIV_SESSION_MAX_AGE_SECONDS = 7_776_000; // 90 days
export const OLIV_CLOUD_AUTH_VERIFIED = CLOUD_RUN_AUTH_SYMBOL;
export const OLIV_SESSION_HKDF_SALT = 'oliv-omni-v33-salt';
export const OLIV_SESSION_HKDF_INFO = 'oliv-session-hmac';
export const AUTH_MAX_FAILED_ATTEMPTS = 5;
export const AUTH_LOCKOUT_WINDOW_SECONDS = 900; // 15 minutes

const SESSION_TOKEN_PATTERN =
  /^v1\.(\d{10,13})\.([a-f0-9]{16,64})\.([a-f0-9]{64})$/;
const MAX_AUTH_BODY_BYTES = 4096;
const API_CSP = "default-src 'none'; sandbox";
const LOGIN_CSP = [
  "default-src 'none'",
  "img-src 'self' data:",
  "manifest-src 'self'",
  "style-src 'unsafe-inline'",
  "form-action 'self'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
].join('; ');

const PUBLIC_PWA_EXACT_PATHS = new Set([
  '/manifest.webmanifest',
  '/oliv/manifest.webmanifest',
  '/oliv-manifest.webmanifest',
  '/sw.js',
  '/oliv/sw.js',
]);
const PUBLIC_BRAND_ASSET_PATTERN =
  /^\/oliv\/brand\/[a-z0-9][a-z0-9._-]*\.(?:png|svg|webp|ico)$/i;

/**
 * Whether a request targets a strictly whitelisted, read-only public PWA
 * install or static brand icon path (`/manifest.webmanifest`, `/sw.js`,
 * `/oliv/brand/*`) so Android Chrome WebAPK icon minting and the Passcode Gate
 * crest render cleanly without hitting HTTP 401.
 *
 * Explicitly rejects path traversal (`..`, `%`, backslashes) and never matches
 * app HTML, `/api/*`, `/assets/*`, or runtime config.
 */
export function isPublicPwaBrandPath(url) {
  const raw = String(url || '').split(/[?#]/, 1)[0];
  if (!raw || raw.includes('..') || raw.includes('\\') || raw.includes('%')) {
    return false;
  }
  if (PUBLIC_PWA_EXACT_PATHS.has(raw)) return true;
  return PUBLIC_BRAND_ASSET_PATTERN.test(raw);
}

/** Whether a request targets an `/api` or `/mcp` endpoint. */
export function isProtectedApiPath(url) {
  const raw = String(url || '/');
  const target = raw
    .trim()
    .split(/[?#]/, 1)[0]
    .replace(/\\/g, '/')
    .replace(/^[a-z][a-z0-9+.-]*:(?:\/\/[^/]*)?/i, '');
  let parsed = '';
  try {
    parsed = new URL(raw, 'http://localhost').pathname;
  } catch {
    /* keep raw/target checks */
  }
  return [raw.split(/[?#]/, 1)[0], target, parsed].some((pathname) =>
    /^\/(?:api|mcp)(?:$|[/.])/i.test(pathname),
  );
}

/** Whether the process is running inside Google Cloud Run (or fail-closed container mode). */
export function isCloudRunEnvironment(env = process.env) {
  return (
    String(env?.K_SERVICE || '').trim().length > 0 ||
    String(env?.OLIV_REQUIRE_AUTH || '').trim() === '1'
  );
}

/** Return the trimmed `OLIV_ACCESS_KEY`, or empty string when unset. */
export function getConfiguredAccessKey(env = process.env) {
  return String(env?.OLIV_ACCESS_KEY || '').trim();
}

/** Whether fail-closed auth enforcement is active. */
export function isAuthGateEnabled(env = process.env) {
  return isCloudRunEnvironment(env) || getConfiguredAccessKey(env).length > 0;
}

/**
 * Deterministically derive the 32-byte HMAC session signing key from
 * `OLIV_ACCESS_KEY` via HKDF-SHA256 so Cloud Run scale-to-zero container
 * restarts never invalidate active 90-day cookies.
 */
export function deriveSessionHmacKey(accessKey) {
  const key = String(accessKey || '').trim();
  if (!key) {
    throw new Error('Cannot derive session HMAC key without OLIV_ACCESS_KEY');
  }
  return Buffer.from(
    hkdfSync('sha256', key, OLIV_SESSION_HKDF_SALT, OLIV_SESSION_HKDF_INFO, 32),
  );
}

/**
 * Constant-time passcode verification over fixed-size SHA-256 digests via
 * `crypto.timingSafeEqual` so passcode length never leaks through timing.
 */
export function verifyPasscodeTimingSafe(candidate, expectedKey) {
  const actual = String(candidate ?? '');
  const expected = String(expectedKey ?? '').trim();
  if (!actual || !expected) return false;
  const actualDigest = createHash('sha256').update(actual, 'utf8').digest();
  const expectedDigest = createHash('sha256').update(expected, 'utf8').digest();
  return timingSafeEqual(actualDigest, expectedDigest);
}

/**
 * Create a stateless HKDF-derived HMAC-SHA256 signed session token valid for 90 days.
 */
export function createSessionToken(
  accessKey,
  {
    nowSec = Math.floor(Date.now() / 1000),
    maxAgeSec = OLIV_SESSION_MAX_AGE_SECONDS,
    nonce,
  } = {},
) {
  const hmacKey = deriveSessionHmacKey(accessKey);
  const expiresAt = Math.floor(nowSec) + Math.floor(maxAgeSec);
  const nonceHex = nonce || randomBytes(16).toString('hex');
  const payload = `v1.${expiresAt}.${nonceHex}`;
  const sigHex = createHmac('sha256', hmacKey)
    .update(`oliv-session:${payload}`)
    .digest('hex');
  return `${payload}.${sigHex}`;
}

/**
 * Verify an HKDF-derived HMAC-SHA256 signed session token using `crypto.timingSafeEqual`.
 */
export function verifySessionToken(
  token,
  accessKey,
  { nowSec = Math.floor(Date.now() / 1000) } = {},
) {
  const key = String(accessKey || '').trim();
  if (!key || typeof token !== 'string') return false;
  const match = SESSION_TOKEN_PATTERN.exec(token.trim());
  if (!match) return false;
  const expiresAt = Number(match[1]);
  if (!Number.isFinite(expiresAt) || expiresAt <= nowSec) return false;
  const hmacKey = deriveSessionHmacKey(key);
  const payload = `v1.${match[1]}.${match[2]}`;
  const expected = createHmac('sha256', hmacKey)
    .update(`oliv-session:${payload}`)
    .digest();
  const provided = Buffer.from(match[3], 'hex');
  if (provided.length !== expected.length) return false;
  return timingSafeEqual(provided, expected);
}

/** Parse an HTTP `Cookie` header into a Map<string, string>. */
export function parseCookieHeader(cookieHeader) {
  const cookies = new Map();
  if (typeof cookieHeader !== 'string' || !cookieHeader) return cookies;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (name && !cookies.has(name)) {
      cookies.set(name, value);
    }
  }
  return cookies;
}

/** Format the 90-day `Set-Cookie` header for a verified session token. */
export function buildSessionSetCookieHeader(
  token,
  { maxAgeSec = OLIV_SESSION_MAX_AGE_SECONDS } = {},
) {
  return `${OLIV_SESSION_COOKIE_NAME}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${Math.floor(maxAgeSec)}`;
}

/**
 * Stamp an unforgeable in-process verification Symbol onto `req` and
 * non-enumerably onto `req.headers` so downstream upstream request gates
 * (`same-site.js`, `localRequestGate.mjs`, `gemini/request.js`) can verify
 * that `cloudAuthGate` cryptographically authenticated this request.
 */
export function markRequestCloudAuthVerified(req) {
  if (!req || typeof req !== 'object') return;
  req[OLIV_CLOUD_AUTH_VERIFIED] = true;
  if (req.headers && typeof req.headers === 'object') {
    Object.defineProperty(req.headers, OLIV_CLOUD_AUTH_VERIFIED, {
      value: true,
      enumerable: false,
      configurable: true,
      writable: true,
    });
  }
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Render the obsidian `O.L.I.V. OMNI` Phoenix Passcode Gate (or Cloud Run
 * missing-key setup notice when `setupMissingKey` is true). Pure HTML + inline
 * CSS + compositor-only SVG ring overlays with zero inline scripts so it
 * renders cleanly under `default-src 'none'`.
 */
export function renderPasscodeLoginPage({
  errorMessage = '',
  setupMissingKey = false,
} = {}) {
  const heading = setupMissingKey
    ? 'ACCESS KEY REQUIRED'
    : '4D SPATIAL & TEMPORAL INTELLIGENCE';
  const subtitle = setupMissingKey
    ? 'Cloud Run fail-closed protection is active. Configure the OLIV_ACCESS_KEY environment variable or Secret Manager binding on this service to unlock O.L.I.V. OMNI.'
    : 'Enter your sovereign access key to establish a 90-day encrypted session.';

  const bodySection = setupMissingKey
    ? `<div class="notice notice-warn" role="alert">
        <strong>503 · OLIV_ACCESS_KEY not configured</strong>
        <p>Set <code>OLIV_ACCESS_KEY</code> in Google Cloud Run (<code>gcloud run services update ... --set-secrets=OLIV_ACCESS_KEY=...</code>) and reload.</p>
      </div>`
    : `${
        errorMessage
          ? `<div class="notice notice-err" role="alert">${escapeHtml(errorMessage)}</div>`
          : ''
      }
      <form method="POST" action="/oliv-auth" autocomplete="off">
        <label class="field-label" for="oliv-passcode">ACCESS KEY</label>
        <input
          id="oliv-passcode"
          name="passcode"
          type="password"
          required
          autofocus
          autocomplete="current-password"
          placeholder="Enter passcode"
        />
        <button type="submit">UNLOCK O.L.I.V. OMNI</button>
      </form>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content" />
  <meta name="theme-color" content="#080C14" />
  <link rel="manifest" href="/manifest.webmanifest" />
  <link rel="icon" type="image/svg+xml" href="/oliv/brand/favicon-v33.svg" />
  <link rel="apple-touch-icon" sizes="180x180" href="/oliv/brand/apple-touch-icon-v33.png" />
  <title>O.L.I.V. OMNI — Access Gate</title>
  <style>
    :root {
      color-scheme: dark;
      --oliv-cyan: #00E5FF;
      --oliv-gold: #D4AF37;
      --oliv-obsidian: #080C14;
      --panel: rgba(11, 17, 28, 0.92);
      --border: rgba(0, 229, 255, 0.24);
      --text: #e8f1f8;
      --muted: #94a3b8;
      --danger-bg: rgba(239, 68, 68, 0.14);
      --danger-border: rgba(248, 113, 113, 0.45);
      --warn-bg: rgba(212, 175, 55, 0.12);
      --warn-border: rgba(212, 175, 55, 0.48);
    }
    * { box-sizing: border-box; }
    @keyframes oliv-gate-spin-cw {
      from { transform: rotate(0deg); }
      to { transform: rotate(360deg); }
    }
    @keyframes oliv-gate-spin-ccw {
      from { transform: rotate(360deg); }
      to { transform: rotate(0deg); }
    }
    @keyframes oliv-gate-breathe {
      0%, 100% { opacity: 0.42; transform: scale(0.96); }
      50% { opacity: 0.88; transform: scale(1.04); }
    }
    html, body {
      margin: 0;
      min-height: 100%;
      background:
        radial-gradient(circle at 50% 18%, rgba(0, 229, 255, 0.12), transparent 52%),
        radial-gradient(circle at 50% 82%, rgba(212, 175, 55, 0.08), transparent 48%),
        var(--oliv-obsidian);
      color: var(--text);
      font-family: ui-monospace, 'JetBrains Mono', SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
    }
    .gate-card {
      width: 100%;
      max-width: 430px;
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 28px 26px 30px;
      box-shadow: 0 24px 64px rgba(0, 0, 0, 0.72), 0 0 36px rgba(0, 229, 255, 0.08);
    }
    .crest-stage {
      position: relative;
      width: 196px;
      height: 196px;
      margin: 0 auto 18px;
      display: flex;
      align-items: center;
      justify-content: center;
      border-radius: 50%;
    }
    .crest-aura {
      position: absolute;
      inset: -14%;
      border-radius: 50%;
      pointer-events: none;
      background: radial-gradient(circle, rgba(0, 229, 255, 0.24) 0%, rgba(212, 175, 55, 0.15) 45%, transparent 72%);
      will-change: transform, opacity;
      animation: oliv-gate-breathe 3.8s ease-in-out infinite;
    }
    .crest-hero {
      position: relative;
      z-index: 1;
      display: block;
      width: 86%;
      height: 86%;
      border-radius: 50%;
      object-fit: contain;
    }
    .crest-rings {
      position: absolute;
      inset: 0;
      z-index: 2;
      width: 100%;
      height: 100%;
      pointer-events: none;
      overflow: visible;
    }
    .crest-outer-ring {
      transform-origin: 120px 120px;
      will-change: transform;
      animation: oliv-gate-spin-cw 30s linear infinite;
    }
    .crest-inner-ring {
      transform-origin: 120px 120px;
      will-change: transform;
      animation: oliv-gate-spin-ccw 22s linear infinite;
    }
    .brand {
      display: flex;
      align-items: baseline;
      justify-content: center;
      gap: 10px;
      font-size: 22px;
      font-weight: 700;
      letter-spacing: 0.22em;
      margin: 0 0 6px;
    }
    .brand .accent {
      color: var(--oliv-cyan);
    }
    .eyebrow {
      text-align: center;
      font-size: 10.5px;
      letter-spacing: 0.18em;
      color: var(--oliv-gold);
      margin: 0 0 14px;
    }
    .subtitle {
      font-family: Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      font-size: 13px;
      line-height: 1.55;
      color: var(--muted);
      text-align: center;
      margin: 0 0 20px;
    }
    .field-label {
      display: block;
      font-size: 11px;
      letter-spacing: 0.14em;
      color: var(--muted);
      margin-bottom: 8px;
    }
    input[type="password"] {
      width: 100%;
      min-height: 46px;
      padding: 12px 14px;
      border-radius: 10px;
      border: 1px solid rgba(148, 163, 184, 0.28);
      background: rgba(8, 12, 20, 0.9);
      color: var(--text);
      font: inherit;
      font-size: 15px;
      outline: none;
      margin-bottom: 14px;
    }
    input[type="password"]:focus {
      border-color: var(--oliv-cyan);
      box-shadow: 0 0 0 3px rgba(0, 229, 255, 0.18);
    }
    button[type="submit"] {
      width: 100%;
      min-height: 46px;
      border: 1px solid rgba(0, 229, 255, 0.45);
      border-radius: 10px;
      background: linear-gradient(135deg, rgba(0, 229, 255, 0.24), rgba(14, 116, 144, 0.62));
      color: #f8fafc;
      font: inherit;
      font-size: 13px;
      font-weight: 600;
      letter-spacing: 0.16em;
      cursor: pointer;
    }
    button[type="submit"]:hover {
      background: linear-gradient(135deg, rgba(0, 229, 255, 0.34), rgba(14, 116, 144, 0.78));
    }
    .notice {
      border-radius: 10px;
      padding: 12px 14px;
      font-family: Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      font-size: 13px;
      line-height: 1.5;
      margin-bottom: 16px;
    }
    .notice-err {
      background: var(--danger-bg);
      border: 1px solid var(--danger-border);
      color: #fecaca;
    }
    .notice-warn {
      background: var(--warn-bg);
      border: 1px solid var(--warn-border);
      color: #fde68a;
    }
    .notice code {
      font-family: ui-monospace, 'JetBrains Mono', monospace;
      font-size: 12px;
      background: rgba(0, 0, 0, 0.35);
      padding: 2px 5px;
      border-radius: 4px;
    }
    .notice p { margin: 8px 0 0; }
    @media (prefers-reduced-motion: reduce) {
      .crest-aura, .crest-outer-ring, .crest-inner-ring {
        animation: none !important;
        will-change: auto !important;
      }
    }
  </style>
</head>
<body>
  <main class="gate-card">
    <div class="crest-stage" aria-hidden="true">
      <div class="crest-aura"></div>
      <img class="crest-hero" src="/oliv/brand/crest-hero-v33.png" alt="O.L.I.V. OMNI Phoenix Crest" width="168" height="168" decoding="async" />
      <svg class="crest-rings" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="196" height="196" fill="none">
        <g class="crest-outer-ring">
          <circle cx="120" cy="120" r="113" stroke="#00E5FF" stroke-width="1.4" stroke-opacity="0.74" stroke-dasharray="28 8 10 8" />
          <circle cx="120" cy="120" r="106" stroke="#00E5FF" stroke-width="0.9" stroke-opacity="0.38" stroke-dasharray="4 6" />
          <g stroke="#00E5FF" stroke-width="1.5" stroke-linecap="round" stroke-opacity="0.86">
            <line x1="120" y1="3" x2="120" y2="11" />
            <line x1="120" y1="229" x2="120" y2="237" />
            <line x1="3" y1="120" x2="11" y2="120" />
            <line x1="229" y1="120" x2="237" y2="120" />
          </g>
        </g>
        <g class="crest-inner-ring">
          <circle cx="120" cy="120" r="97" stroke="#D4AF37" stroke-width="1.35" stroke-opacity="0.78" stroke-dasharray="14 7 4 7" />
          <circle cx="120" cy="120" r="91" stroke="#D4AF37" stroke-width="0.8" stroke-opacity="0.42" stroke-dasharray="2 6" />
        </g>
      </svg>
    </div>
    <h1 class="brand" translate="no">O.L.I.V. <span class="accent">OMNI</span></h1>
    <p class="eyebrow" translate="no">${escapeHtml(heading)}</p>
    <p class="subtitle">${escapeHtml(subtitle)}</p>
    ${bodySection}
  </main>
</body>
</html>
`;
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  if (res.destroyed || res.writableEnded) return;
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Security-Policy': API_CSP,
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(JSON.stringify(payload));
}

function sendHtml(res, statusCode, html, extraHeaders = {}) {
  if (res.destroyed || res.writableEnded) return;
  res.writeHead(statusCode, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Security-Policy': LOGIN_CSP,
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(html);
}

function readAuthBody(req, maxBytes = MAX_AUTH_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    const onData = (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        req.off('data', onData);
        req.off('end', onEnd);
        req.off('error', onError);
        reject(
          Object.assign(new Error('Payload too large'), { code: 'TOO_LARGE' }),
        );
        return;
      }
      chunks.push(chunk);
    };
    const onEnd = () => resolve(Buffer.concat(chunks).toString('utf8'));
    const onError = (error) => reject(error);
    req.on('data', onData);
    req.once('end', onEnd);
    req.once('error', onError);
  });
}

function extractSubmittedPasscode(rawBody, contentType = '') {
  const type = String(contentType || '').toLowerCase();
  if (type.includes('application/json')) {
    try {
      const parsed = JSON.parse(rawBody || '{}');
      return String(parsed?.passcode ?? parsed?.key ?? parsed?.accessKey ?? '');
    } catch {
      return '';
    }
  }
  const params = new URLSearchParams(rawBody || '');
  return String(
    params.get('passcode') ??
      params.get('key') ??
      params.get('accessKey') ??
      '',
  );
}

function prefersJson(req) {
  const contentType = String(req.headers?.['content-type'] || '').toLowerCase();
  if (contentType.includes('application/json')) return true;
  const accept = String(req.headers?.accept || '').toLowerCase();
  return accept.includes('application/json') && !accept.includes('text/html');
}

/**
 * Extract normalized client IP for auth brute-force rate limiting (prefers
 * Cloud Run's leftmost `X-Forwarded-For` entry, falls back to socket peer).
 */
export function extractAuthClientIp(req) {
  const xff = String(req?.headers?.['x-forwarded-for'] || '').trim();
  const raw = xff
    ? xff.split(',', 1)[0].trim()
    : String(req?.socket?.remoteAddress || 'unknown').trim();
  return raw.replace(/^::ffff:/i, '') || 'unknown';
}

/**
 * Create a dual-backed IP brute-force limiter (`5` failed attempts per
 * `15 minutes` -> `HTTP 429` with `Retry-After: 900`). Uses Upstash Redis
 * `oliv:ratelimit:*` TTL keys when configured and a bounded in-memory Map
 * fallback (evicting expired / oldest entries) otherwise.
 */
export function createAuthBruteForceLimiter({
  env = () => process.env,
  fetchImpl = (...args) => globalThis.fetch(...args),
  now = () => Date.now(),
  maxAttempts = AUTH_MAX_FAILED_ATTEMPTS,
  windowSeconds = AUTH_LOCKOUT_WINDOW_SECONDS,
  maxMemoryEntries = 2048,
  upstashLimiter = null,
} = {}) {
  const redis = upstashLimiter || createUpstashRateLimiter({ env, fetchImpl });
  const memoryStore = new Map();
  const windowMs = windowSeconds * 1000;

  const ipHashKey = (ip) => {
    const digest = createHash('sha256')
      .update(`oliv-auth-ip:${String(ip || 'unknown')}`)
      .digest('hex')
      .slice(0, 24);
    return `auth:${digest}`;
  };

  const pruneMemory = (ts) => {
    for (const [k, entry] of memoryStore.entries()) {
      if (entry.expiresAt <= ts) {
        memoryStore.delete(k);
      }
    }
    while (memoryStore.size > maxMemoryEntries) {
      memoryStore.delete(memoryStore.keys().next().value);
    }
  };

  const readMemoryCount = (key, ts) => {
    const entry = memoryStore.get(key);
    if (!entry) return 0;
    if (entry.expiresAt <= ts) {
      memoryStore.delete(key);
      return 0;
    }
    return entry.count;
  };

  return {
    maxAttempts,
    windowSeconds,

    async isLockedOut(ip) {
      const key = ipHashKey(ip);
      const ts = now();
      if (redis.isEnabled()) {
        const remote = await redis.getCount(key);
        if (remote !== null) {
          return remote >= maxAttempts;
        }
      }
      return readMemoryCount(key, ts) >= maxAttempts;
    },

    async recordFailure(ip) {
      const key = ipHashKey(ip);
      const ts = now();
      pruneMemory(ts);

      let memCount = readMemoryCount(key, ts);
      const prev = memoryStore.get(key);
      const expiresAt =
        prev && prev.expiresAt > ts ? prev.expiresAt : ts + windowMs;
      memCount += 1;
      memoryStore.delete(key);
      memoryStore.set(key, { count: memCount, expiresAt });

      if (redis.isEnabled()) {
        const remoteCount = await redis.increment(key, windowSeconds);
        if (remoteCount !== null) {
          return {
            count: remoteCount,
            lockedOut: remoteCount >= maxAttempts,
            retryAfter: windowSeconds,
            backend: 'upstash',
          };
        }
      }
      return {
        count: memCount,
        lockedOut: memCount >= maxAttempts,
        retryAfter: windowSeconds,
        backend: 'memory',
      };
    },

    async reset(ip) {
      const key = ipHashKey(ip);
      memoryStore.delete(key);
      if (redis.isEnabled()) {
        await redis.reset(key);
      }
    },
  };
}

/**
 * Create the fail-closed Cloud Run authentication gate + `/healthz` middleware.
 *
 * @param {{
 *   env?: () => Record<string, string | undefined>,
 *   now?: () => number,
 *   fetchImpl?: typeof fetch,
 *   authRateLimiter?: ReturnType<typeof createAuthBruteForceLimiter>,
 * }} [options]
 */
export function createCloudAuthGateMiddleware({
  env = () => process.env,
  now = () => Date.now(),
  fetchImpl = (...args) => globalThis.fetch(...args),
  authRateLimiter = null,
} = {}) {
  const bruteForceLimiter =
    authRateLimiter || createAuthBruteForceLimiter({ env, fetchImpl, now });

  return async (req, res, next) => {
    const currentEnv = env();
    const pathname = String(req.url || '/').split(/[?#]/, 1)[0];
    const method = String(req.method || 'GET').toUpperCase();
    const isCloudRun = isCloudRunEnvironment(currentEnv);
    const accessKey = getConfiguredAccessKey(currentEnv);

    // 1. Unauthenticated Cloud Run healthcheck always succeeds with 200 OK JSON.
    if (pathname === '/healthz' && (method === 'GET' || method === 'HEAD')) {
      const payload = {
        ok: true,
        service: 'o.l.i.v.',
        mode: isCloudRun ? 'cloudrun' : 'standalone',
        authEnabled: isCloudRun || accessKey.length > 0,
        authConfigured: accessKey.length > 0,
        timestamp: new Date(now()).toISOString(),
      };
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(method === 'HEAD' ? undefined : JSON.stringify(payload));
      return;
    }

    // 1b. Whitelist read-only public PWA install metadata & Phoenix brand icons
    //     (`/manifest.webmanifest`, `/sw.js`, `/oliv/brand/*`) so Android Chrome
    //     WebAPK icon minting and the Auth Gate crest never hit HTTP 401.
    //     Note: does NOT stamp OLIV_CLOUD_AUTH_VERIFIED, keeping all app HTML,
    //     APIs, runtime-config, and WebSockets strictly passcode-gated.
    if (
      (method === 'GET' || method === 'HEAD') &&
      isPublicPwaBrandPath(req.url)
    ) {
      next();
      return;
    }

    // 2. Outside Cloud Run without OLIV_ACCESS_KEY: pass through cleanly.
    if (!isCloudRun && !accessKey) {
      next();
      return;
    }

    // 3. Fail-closed on Cloud Run when OLIV_ACCESS_KEY is missing.
    if (isCloudRun && !accessKey) {
      if (isProtectedApiPath(req.url)) {
        sendJson(res, 503, {
          error:
            'Service locked: set OLIV_ACCESS_KEY on this Cloud Run service to enable O.L.I.V. OMNI.',
        });
        return;
      }
      if (method === 'HEAD') {
        res.writeHead(503, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end();
        return;
      }
      sendHtml(res, 503, renderPasscodeLoginPage({ setupMissingKey: true }));
      return;
    }

    // 4. Handle passcode login submission at POST /oliv-auth.
    if (pathname === '/oliv-auth') {
      if (method === 'GET' || method === 'HEAD') {
        const cookies = parseCookieHeader(req.headers?.cookie);
        const nowSec = Math.floor(now() / 1000);
        if (
          verifySessionToken(cookies.get(OLIV_SESSION_COOKIE_NAME), accessKey, {
            nowSec,
          })
        ) {
          res.writeHead(303, { Location: '/', 'Cache-Control': 'no-store' });
          res.end();
          return;
        }
        sendHtml(res, 401, method === 'HEAD' ? '' : renderPasscodeLoginPage());
        return;
      }

      if (method !== 'POST') {
        sendJson(
          res,
          405,
          { error: 'Method not allowed' },
          { Allow: 'GET, POST' },
        );
        return;
      }

      const secFetchSite = String(req.headers?.['sec-fetch-site'] || '')
        .trim()
        .toLowerCase();
      if (
        secFetchSite &&
        secFetchSite !== 'same-origin' &&
        secFetchSite !== 'none'
      ) {
        sendJson(res, 403, { error: 'Cross-site auth requests are refused' });
        return;
      }

      const clientIp = extractAuthClientIp(req);
      const sendLockedOut = () => {
        const retryAfter = String(
          bruteForceLimiter.windowSeconds || AUTH_LOCKOUT_WINDOW_SECONDS,
        );
        if (prefersJson(req)) {
          sendJson(
            res,
            429,
            {
              ok: false,
              error: 'Too many failed access key attempts. Try again later.',
              retryAfter: Number(retryAfter),
            },
            { 'Retry-After': retryAfter },
          );
          return;
        }
        sendHtml(
          res,
          429,
          renderPasscodeLoginPage({
            errorMessage:
              'Too many failed attempts. Access locked for 15 minutes.',
          }),
          { 'Retry-After': retryAfter },
        );
      };

      if (await bruteForceLimiter.isLockedOut(clientIp)) {
        sendLockedOut();
        return;
      }

      let rawBody = '';
      try {
        rawBody = await readAuthBody(req);
      } catch (error) {
        const status = error?.code === 'TOO_LARGE' ? 413 : 400;
        sendJson(res, status, { error: 'Invalid auth payload' });
        return;
      }

      const candidate = extractSubmittedPasscode(
        rawBody,
        req.headers?.['content-type'],
      );
      if (!verifyPasscodeTimingSafe(candidate, accessKey)) {
        const outcome = await bruteForceLimiter.recordFailure(clientIp);
        if (outcome.lockedOut) {
          sendLockedOut();
          return;
        }
        if (prefersJson(req)) {
          sendJson(res, 401, { ok: false, error: 'Invalid access key' });
          return;
        }
        sendHtml(
          res,
          401,
          renderPasscodeLoginPage({
            errorMessage: 'Invalid access key. Please try again.',
          }),
        );
        return;
      }

      await bruteForceLimiter.reset(clientIp);

      const nowSec = Math.floor(now() / 1000);
      const token = createSessionToken(accessKey, { nowSec });
      const setCookie = buildSessionSetCookieHeader(token);

      if (prefersJson(req)) {
        sendJson(res, 200, { ok: true }, { 'Set-Cookie': setCookie });
        return;
      }
      res.writeHead(303, {
        Location: '/',
        'Set-Cookie': setCookie,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end();
      return;
    }

    // 5. Verify HMAC-signed session cookie on every protected route.
    const cookies = parseCookieHeader(req.headers?.cookie);
    const nowSec = Math.floor(now() / 1000);
    let valid = verifySessionToken(
      cookies.get(OLIV_SESSION_COOKIE_NAME),
      accessKey,
      { nowSec },
    );

    // 5b. Phase 3B.2: Stateless `$0` Cron Heartbeat endpoint also accepts
    //     constant-time `X-Oliv-Access-Key` or `Authorization: Bearer <key>`.
    if (
      !valid &&
      (pathname === '/api/oliv/cron/heartbeat' ||
        pathname === '/api/oliv/cron/heartbeat/')
    ) {
      const headerKey = String(req.headers?.['x-oliv-access-key'] || '').trim();
      const authHeader = String(req.headers?.authorization || '').trim();
      const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader);
      const bearerKey = bearerMatch ? bearerMatch[1].trim() : '';
      if (
        (headerKey && verifyPasscodeTimingSafe(headerKey, accessKey)) ||
        (bearerKey && verifyPasscodeTimingSafe(bearerKey, accessKey))
      ) {
        valid = true;
      }
    }

    if (valid) {
      markRequestCloudAuthVerified(req);
      next();
      return;
    }

    // 6. Unauthenticated API calls, non-GET/HEAD, and non-whitelisted machine
    //    subresources immediately return 401 JSON with no-store.
    const isProtectedSubresource = /^\/oliv\/icon-[^/]+\.png$/i.test(pathname);
    if (
      isProtectedApiPath(req.url) ||
      isProtectedSubresource ||
      (method !== 'GET' && method !== 'HEAD')
    ) {
      sendJson(res, 401, { error: 'Unauthorized' });
      return;
    }

    // 7. Unauthenticated browser GET/HEAD receives the obsidian Phoenix passcode gate.
    sendHtml(res, 401, method === 'HEAD' ? '' : renderPasscodeLoginPage());
  };
}

const HTTP_STATUS_TEXT = Object.freeze({
  401: 'Unauthorized',
  403: 'Forbidden',
  503: 'Service Unavailable',
});

/**
 * Evaluate an incoming HTTP `Upgrade` / WebSocket handshake request against
 * O.L.I.V.'s fail-closed Cloud Run HMAC session cookie gate and host allowlist.
 *
 * @returns {{ ok: true, verified: boolean } | { ok: false, status: number, message: string }}
 */
export function verifyUpgradeRequestAuth(
  req,
  { env = () => process.env, now = () => Date.now() } = {},
) {
  const currentEnv = env() || {};
  const isCloudRun = isCloudRunEnvironment(currentEnv);
  const accessKey = getConfiguredAccessKey(currentEnv);

  let verified = false;
  if (isCloudRun && !accessKey) {
    return {
      ok: false,
      status: 503,
      message: 'Service locked: OLIV_ACCESS_KEY not configured',
    };
  }

  if (isCloudRun || accessKey) {
    const cookies = parseCookieHeader(req?.headers?.cookie);
    const nowSec = Math.floor(now() / 1000);
    const valid = verifySessionToken(
      cookies.get(OLIV_SESSION_COOKIE_NAME),
      accessKey,
      { nowSec },
    );
    if (!valid) {
      return {
        ok: false,
        status: 401,
        message: 'Unauthorized',
      };
    }
    verified = true;
  }

  const hostHeader = req?.headers?.host;
  const verifiedCloudRun = isCloudRunHost(hostHeader) && verified;
  const cloudRunAllowed =
    verifiedCloudRun && cloudRunOptionsFromEnv(currentEnv).cloudRun;
  const allowedHosts = resolveAllowedHosts(currentEnv.GEV_ALLOWED_HOSTS, {
    ...codespacesOptionsFromEnv(currentEnv),
    cloudRun: cloudRunAllowed,
  });
  const additional = [currentEnv.HOST].filter(
    (value) =>
      typeof value === 'string' &&
      value &&
      value !== '0.0.0.0' &&
      value !== '::',
  );
  if (!isAllowedHost(hostHeader, allowedHosts, additional)) {
    return {
      ok: false,
      status: 403,
      message: 'Blocked upgrade request. This host is not allowed.',
    };
  }

  return { ok: true, verified };
}

function rejectUpgradeSocket(socket, status, message) {
  if (!socket || socket.destroyed) return;
  const reason = HTTP_STATUS_TEXT[status] || 'Forbidden';
  const body = String(message || reason);
  try {
    socket.write(
      `HTTP/1.1 ${status} ${reason}\r\n` +
        'Connection: close\r\n' +
        'Cache-Control: no-store\r\n' +
        'Content-Type: text/plain; charset=utf-8\r\n' +
        `Content-Length: ${Buffer.byteLength(body)}\r\n` +
        '\r\n' +
        body,
    );
  } catch {
    /* ignore write errors on closing sockets */
  }
  try {
    socket.destroy();
  } catch {
    /* ignore destroy errors */
  }
}

const UPGRADE_GATE_SYMBOL = Symbol.for('oliv.cloudAuthUpgradeGateAttached');

/**
 * Intercept HTTP `upgrade` events on `httpServer` BEFORE any downstream
 * WebSocket handler executes, authenticating the 90-day `HttpOnly` HMAC
 * `oliv_session` cookie and host allowlist and stamping
 * `OLIV_CLOUD_AUTH_VERIFIED` onto verified requests.
 */
export function attachCloudAuthUpgradeGate(
  httpServer,
  { env = () => process.env, now = () => Date.now() } = {},
) {
  if (!httpServer || typeof httpServer.emit !== 'function') return httpServer;
  if (httpServer[UPGRADE_GATE_SYMBOL]) return httpServer;
  httpServer[UPGRADE_GATE_SYMBOL] = true;

  const origEmit = httpServer.emit.bind(httpServer);
  httpServer.emit = (eventName, ...args) => {
    if (eventName === 'upgrade') {
      const [req, socket] = args;
      const verdict = verifyUpgradeRequestAuth(req, { env, now });
      if (!verdict.ok) {
        rejectUpgradeSocket(socket, verdict.status, verdict.message);
        return true;
      }
      if (verdict.verified) {
        markRequestCloudAuthVerified(req);
      }
      if (httpServer.listenerCount('upgrade') === 0) {
        rejectUpgradeSocket(socket, 404, 'Not Found');
        return true;
      }
    }
    return origEmit(eventName, ...args);
  };

  return httpServer;
}
