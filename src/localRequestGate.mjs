/**
 * Same-site request gate for the cost-bearing and log endpoints.
 *
 * The credential panel has its own stricter gate (`admitKeySetupRequest` in
 * keySetupCore.mjs): loopback socket + local Host + exact Origin + JSON
 * Content-Type. The endpoints behind this gate — `/api/realtime/token` (mints
 * an OpenAI Realtime token = spends money), `/api/openai/hud-summary` (OpenAI
 * spend), `/api/google/nearby-places` (Google spend),
 * `/api/realtime/debug-log` (appends to a local JSONL) and the quota-bearing
 * routes SECURITY.md lists with them — were previously ungated, so a hostile
 * web page open in the same browser could reach them cross-site: a `fetch`
 * carries a foreign `Origin`, and an `<img>`/navigation carries NO `Origin`
 * at all but does carry `Sec-Fetch-Site: cross-site`. The keyless map routes
 * (`/api/terrain/heights`, `/api/overpass`) reuse this core through
 * `admitSameSiteKeyless` with the forwarding-header refusal switched off.
 *
 * This module is the pure core that refuses those shapes while keeping the
 * documented `HOST=0.0.0.0` LAN opt-in and non-browser loopback tools (the two
 * repo QA harnesses POST the token endpoint from Node with no Origin) working.
 * It deliberately does NOT require a loopback remote address (that belongs only
 * to the credential panel), the presence of an `Origin`, or a JSON
 * Content-Type. It touches nothing but its arguments, so every refusal below is
 * pinned by a unit assertion.
 */
/**
 * Reverse-proxy / CDN forwarding headers. Their presence means the request did
 * not originate on this machine, whatever its socket says. This module owns
 * the list for every local gate (the credential panel and /mcp import
 * `hasProxySignals`), and has no imports so it can sit in any package boundary.
 */
export const PROXY_SIGNALS = Object.freeze([
  'forwarded',
  'via',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-port',
  'x-forwarded-proto',
  'x-real-ip',
  'cf-connecting-ip',
  'cf-ray',
]);

function hasAnyProxySignalHeader(headers = {}) {
  return PROXY_SIGNALS.some(
    (name) => String(headers[name] || '').trim() !== '',
  );
}

/**
 * Whether a request carries reverse-proxy or CDN forwarding headers. `headers`
 * is keyed by lower-case header name. Verified Cloud Run sessions carrying the
 * unforgeable in-process `CLOUD_RUN_AUTH_SYMBOL` stamped by `cloudAuthGate.mjs`
 * are admitted for trusted GFE `X-Forwarded-*` headers only (still refusing
 * unauthenticated proxy headers and disallowed CDN headers like Cloudflare).
 */
export function hasProxySignals(headers = {}, env) {
  if (
    headers?.[CLOUD_RUN_AUTH_SYMBOL] === true &&
    isTrustedCloudRunProxyRequest({
      hostHeader: headers?.host,
      proxyHeaders: headers,
      cloudRunSessionVerified: true,
      env:
        env ??
        (typeof globalThis.process === 'object' ? globalThis.process.env : {}),
    })
  ) {
    return false;
  }
  return hasAnyProxySignalHeader(headers);
}

/** A listed proxy may add one X-Forwarded-For and one HTTP(S) scheme. */
function isSingleHopForwarding(headers) {
  const proto = String(headers['x-forwarded-proto'] || '')
    .trim()
    .toLowerCase();
  if (String(headers['x-forwarded-for'] || '').includes(',')) return false;
  if (proto !== '' && proto !== 'http' && proto !== 'https') return false;
  const rest = { ...headers };
  delete rest['x-forwarded-for'];
  delete rest['x-forwarded-proto'];
  return !hasAnyProxySignalHeader(rest);
}

/**
 * Compute a request's own authority (an origin string) from its protocol and
 * Host header. Unlike the credential-panel gate's localhost-restricted
 * `localAuthority`, this returns whatever Host the request actually carries —
 * the LAN opt-in serves a non-loopback Host to LAN browsers, and a same-origin
 * fetch from such a page must still match. Malformed/missing input yields null.
 * @param {string} hostHeader e.g. `req.headers.host`
 * @param {string} protocol `http:` or `https:`
 * @returns {string|null}
 */
export function requestAuthority(hostHeader, protocol) {
  const raw = String(hostHeader || '')
    .trim()
    .toLowerCase();
  const scheme = String(protocol || '').toLowerCase();
  if (!raw || !['http:', 'https:'].includes(scheme) || /[\s/?#@]/.test(raw))
    return null;
  try {
    return new URL(`${scheme}//${raw}`).origin;
  } catch {
    return null;
  }
}

/**
 * Whether a parsed Origin is exactly `authority`: no credentials, path,
 * query or fragment, and the same scheme, host and port.
 * @param {URL} parsedOrigin
 * @param {string|null} authority
 * @returns {boolean}
 */
export function isExactOrigin(parsedOrigin, authority) {
  return (
    parsedOrigin.username === '' &&
    parsedOrigin.password === '' &&
    parsedOrigin.pathname === '/' &&
    parsedOrigin.search === '' &&
    parsedOrigin.hash === '' &&
    parsedOrigin.origin === authority
  );
}

const CODESPACES_DOMAIN_PATTERN = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
const CODESPACES_ALLOWED_PROXY_HEADERS = Object.freeze(
  new Set([
    'forwarded',
    'via',
    'x-forwarded-for',
    'x-forwarded-host',
    'x-forwarded-port',
    'x-forwarded-proto',
    'x-real-ip',
  ]),
);

function extractHostname(hostHeader) {
  const raw = String(hostHeader || '')
    .trim()
    .toLowerCase();
  if (!raw || /[\s/?#@\\]/.test(raw) || raw.startsWith('[')) return null;
  const colon = raw.indexOf(':');
  return colon === -1 ? raw : raw.slice(0, colon);
}

function codespacesSuffixes(env = {}) {
  const suffixes = ['.app.github.dev', '.github.dev'];
  const configured = String(env?.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN || '')
    .trim()
    .toLowerCase()
    .replace(/^\.+/, '');
  if (
    configured &&
    CODESPACES_DOMAIN_PATTERN.test(configured) &&
    !suffixes.includes(`.${configured}`)
  ) {
    suffixes.push(`.${configured}`);
  }
  return suffixes;
}

/**
 * Whether GitHub Codespaces reverse-proxy admission is enabled by environment
 * (`CODESPACES=true`, `GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN`, or
 * `.app.github.dev` / `.github.dev` in `GEV_ALLOWED_HOSTS`).
 */
export function isCodespacesProxyEnabled(env = {}) {
  if (
    String(env?.CODESPACES || '')
      .trim()
      .toLowerCase() === 'true'
  ) {
    return true;
  }
  const forwardingDomain = String(
    env?.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN || '',
  )
    .trim()
    .replace(/^\.+/, '');
  if (forwardingDomain && CODESPACES_DOMAIN_PATTERN.test(forwardingDomain)) {
    return true;
  }
  return String(env?.GEV_ALLOWED_HOSTS || '')
    .split(',')
    .some((entry) => {
      const host = entry.trim().toLowerCase();
      return (
        host === '.app.github.dev' ||
        host === '.github.dev' ||
        host.endsWith('.app.github.dev') ||
        host.endsWith('.github.dev')
      );
    });
}

/**
 * Whether a Host header names a GitHub Codespaces forwarded hostname.
 */
export function isCodespacesHost(hostHeader, env = {}) {
  const hostname = extractHostname(hostHeader);
  if (!hostname) return false;
  return codespacesSuffixes(env).some(
    (suffix) => hostname.endsWith(suffix) && hostname.length > suffix.length,
  );
}

function isTrustedCodespacesProxyRequest({
  hostHeader,
  proxyHeaders = {},
  env = {},
}) {
  if (!isCodespacesProxyEnabled(env) || !isCodespacesHost(hostHeader, env)) {
    return false;
  }
  for (const name of PROXY_SIGNALS) {
    if (
      String(proxyHeaders[name] || '').trim() !== '' &&
      !CODESPACES_ALLOWED_PROXY_HEADERS.has(name)
    ) {
      return false;
    }
  }
  const forwardedHost = String(proxyHeaders['x-forwarded-host'] || '').trim();
  if (forwardedHost) {
    const reqHost = extractHostname(hostHeader);
    const fwdHost = extractHostname(forwardedHost);
    if (!reqHost || !fwdHost || reqHost !== fwdHost) return false;
  }
  return true;
}

export const CLOUD_RUN_AUTH_SYMBOL = Symbol.for('oliv.cloudAuthVerified');
const CLOUD_RUN_SUFFIX = '.run.app';

/**
 * Whether Google Cloud Run reverse-proxy admission is enabled by environment
 * (`OLIV_ACCESS_KEY` must be configured alongside `K_SERVICE` or an explicit
 * `.run.app` entry in `GEV_ALLOWED_HOSTS`).
 */
export function isCloudRunProxyEnabled(env = {}) {
  if (String(env?.OLIV_ACCESS_KEY || '').trim() === '') {
    return false;
  }
  if (String(env?.K_SERVICE || '').trim() !== '') {
    return true;
  }
  return String(env?.GEV_ALLOWED_HOSTS || '')
    .split(',')
    .some((entry) => {
      const host = entry.trim().toLowerCase();
      return host === CLOUD_RUN_SUFFIX || host.endsWith(CLOUD_RUN_SUFFIX);
    });
}

/**
 * Whether a Host header names a Google Cloud Run (`*.run.app`) service host.
 */
export function isCloudRunHost(hostHeader) {
  const hostname = extractHostname(hostHeader);
  if (!hostname) return false;
  return (
    hostname.endsWith(CLOUD_RUN_SUFFIX) &&
    hostname.length > CLOUD_RUN_SUFFIX.length
  );
}

function firstForwardedProto(proxyHeaders = {}) {
  const raw = String(proxyHeaders['x-forwarded-proto'] || '').trim();
  if (raw) {
    return raw.split(',', 1)[0].trim().toLowerCase();
  }
  const forwarded = String(proxyHeaders.forwarded || '');
  const match = /(?:^|[;,\s])proto=(?:"?)(https?)(?:"?)(?:$|[;,\s])/i.exec(
    forwarded,
  );
  return match ? match[1].toLowerCase() : '';
}

function isTrustedCloudRunProxyRequest({
  hostHeader,
  proxyHeaders = {},
  cloudRunSessionVerified = false,
  env = {},
}) {
  const verified =
    cloudRunSessionVerified === true ||
    proxyHeaders?.[CLOUD_RUN_AUTH_SYMBOL] === true;
  if (
    !verified ||
    !isCloudRunProxyEnabled(env) ||
    !isCloudRunHost(hostHeader)
  ) {
    return false;
  }
  for (const name of PROXY_SIGNALS) {
    if (
      String(proxyHeaders[name] || '').trim() !== '' &&
      !CODESPACES_ALLOWED_PROXY_HEADERS.has(name)
    ) {
      return false;
    }
  }
  const forwardedProto = firstForwardedProto(proxyHeaders);
  if (
    forwardedProto !== '' &&
    forwardedProto !== 'http' &&
    forwardedProto !== 'https'
  ) {
    return false;
  }
  const forwardedHost = String(proxyHeaders['x-forwarded-host'] || '').trim();
  if (forwardedHost) {
    const reqHost = extractHostname(hostHeader);
    const fwdHost = extractHostname(forwardedHost);
    if (!reqHost || !fwdHost || reqHost !== fwdHost) return false;
  }
  return true;
}

/**
 * Decide whether a request to a cost-bearing/log endpoint is same-site enough
 * to admit. Pure: no I/O, no globals.
 *
 * Policy, in order:
 *  1. any reverse-proxy / CDN signal header present (PROXY_SIGNALS) → 403,
 *     except that a request the caller marks `isTrustedProxy` may carry one
 *     X-Forwarded-For address and one X-Forwarded-Proto of http/https (the
 *     caller passes the scheme as `protocol`), a request arriving over an
 *     explicitly enabled GitHub Codespaces port-forwarding hostname with
 *     matching forwarded host, or a `.run.app` Cloud Run request carrying an
 *     in-process verified `OLIV_ACCESS_KEY` session cookie;
 *  2. `Sec-Fetch-Site` present and not `same-origin` / `none` → 403 (this is
 *     what blocks `<img src=...>` and cross-site navigation, which carry no
 *     Origin but do carry `Sec-Fetch-Site: cross-site`);
 *  3. `Origin` present must exactly equal the request's own authority computed
 *     from protocol + Host — the same exact-origin comparison the credential
 *     gate uses (no userinfo, no path/search/hash). The literal string `null`
 *     is an opaque origin (sandboxed iframe / `data:` URL) and is refused;
 *  4. otherwise ok. Non-browser loopback tools and the LAN opt-in (which may
 *     carry neither `Origin` nor `Sec-Fetch-Site`) pass here.
 *
 * @param {{hostHeader?: string, protocol?: string, origin?: string, secFetchSite?: string, proxyHeaders?: Record<string,string>, isTrustedProxy?: boolean, cloudRunSessionVerified?: boolean, env?: Record<string,string|undefined>}} req
 * @returns {{ok: true} | {ok: false, status: 403, error: string}}
 */
export function admitSameSiteRequest({
  hostHeader,
  protocol = 'http:',
  origin,
  secFetchSite,
  proxyHeaders = {},
  isTrustedProxy = false,
  cloudRunSessionVerified = false,
  env,
} = {}) {
  const runtimeEnv =
    env ??
    (typeof globalThis.process === 'object' ? globalThis.process.env : {});
  const codespacesProxy = isTrustedCodespacesProxyRequest({
    hostHeader,
    proxyHeaders,
    env: runtimeEnv,
  });
  const cloudRunProxy = isTrustedCloudRunProxyRequest({
    hostHeader,
    proxyHeaders,
    cloudRunSessionVerified,
    env: runtimeEnv,
  });

  // (1) A request carrying reverse-proxy / CDN forwarding headers did not
  // originate on this machine. Only a proxy the caller marks trusted may
  // forward one hop (or an explicitly enabled Codespaces / verified Cloud Run
  // session request).
  const proxyAllowed =
    codespacesProxy ||
    cloudRunProxy ||
    (isTrustedProxy && isSingleHopForwarding(proxyHeaders));
  if (hasAnyProxySignalHeader(proxyHeaders) && !proxyAllowed) {
    return {
      ok: false,
      status: 403,
      error: 'Proxied requests are not accepted',
    };
  }

  // (2) The browser tells us when a request is cross-site. `none` is a typed
  // URL / bookmark; `same-origin` is the app itself. Anything else (cross-site,
  // same-site but cross-origin) is refused.
  const site = String(secFetchSite || '')
    .trim()
    .toLowerCase();
  if (site !== '' && site !== 'same-origin' && site !== 'none') {
    return {
      ok: false,
      status: 403,
      error: 'Cross-site requests are not accepted',
    };
  }
  // (3) If Origin is present it must exactly equal the request's own authority.
  if (origin !== undefined && origin !== null && origin !== '') {
    if (origin === 'null') {
      return {
        ok: false,
        status: 403,
        error: 'Opaque origins are not accepted',
      };
    }
    const forwardedProto =
      codespacesProxy || cloudRunProxy ? firstForwardedProto(proxyHeaders) : '';
    const effectiveProtocol = forwardedProto === 'https' ? 'https:' : protocol;
    const authority = requestAuthority(hostHeader, effectiveProtocol);
    let parsedOrigin;
    try {
      parsedOrigin = new URL(String(origin));
    } catch {
      return { ok: false, status: 403, error: 'Unrecognized Origin refused' };
    }
    if (!isExactOrigin(parsedOrigin, authority)) {
      return {
        ok: false,
        status: 403,
        error: 'Cross-origin requests are not accepted',
      };
    }
  }
  return { ok: true };
}
