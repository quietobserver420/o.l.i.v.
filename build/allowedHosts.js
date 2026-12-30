/**
 * Host header allowlist for the Vite dev/preview server. The configuration
 * factory passes the configured names in; this module reads no environment.
 *
 * Binding to a wildcard interface only controls which network interfaces accept
 * connections. It must not turn into a wildcard Host-header policy: this server
 * brokers configured API keys through local proxy routes.
 */

import { isIP } from 'node:net';

export const DEFAULT_ALLOWED_HOSTS = Object.freeze(['localhost', '127.0.0.1']);

const CODESPACES_HOST_SUFFIXES = Object.freeze([
  '.app.github.dev',
  '.github.dev',
]);
const CLOUD_RUN_HOST_SUFFIX = '.run.app';
const SAFE_CODESPACES_DOMAIN = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;

function normalizeCodespacesSuffix(domain) {
  const cleaned = String(domain ?? '')
    .trim()
    .toLowerCase()
    .replace(/^\.+/, '');
  return SAFE_CODESPACES_DOMAIN.test(cleaned) ? `.${cleaned}` : '';
}

/**
 * Extract GitHub Codespaces forwarding options from an environment object.
 * Kept separate from `resolveAllowedHosts` so `resolveAllowedHosts()` remains
 * pure and reads no environment on its own.
 *
 * @param {Record<string, string|undefined>} [env]
 * @returns {{ codespaces: boolean, codespacesDomain: string }}
 */
export function codespacesOptionsFromEnv(env = {}) {
  const codespaces =
    String(env?.CODESPACES ?? '')
      .trim()
      .toLowerCase() === 'true';
  const codespacesDomain = String(
    env?.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN ?? '',
  ).trim();
  return { codespaces, codespacesDomain };
}

/**
 * Extract Google Cloud Run (`.run.app`) host-allowlist option from an
 * environment object. Strictly disabled unless `OLIV_ACCESS_KEY` is configured
 * alongside `K_SERVICE` (Cloud Run) or an explicit `.run.app` host entry.
 *
 * @param {Record<string, string|undefined>} [env]
 * @returns {{ cloudRun: boolean }}
 */
export function cloudRunOptionsFromEnv(env = {}) {
  const hasAccessKey = String(env?.OLIV_ACCESS_KEY ?? '').trim() !== '';
  if (!hasAccessKey) return { cloudRun: false };
  const isCloudRun = String(env?.K_SERVICE ?? '').trim() !== '';
  const explicitRunApp = String(env?.GEV_ALLOWED_HOSTS ?? '')
    .split(',')
    .some((entry) => {
      const host = entry.trim().toLowerCase();
      return (
        host === CLOUD_RUN_HOST_SUFFIX || host.endsWith(CLOUD_RUN_HOST_SUFFIX)
      );
    });
  return { cloudRun: isCloudRun || explicitRunApp };
}

/**
 * Resolve Vite's allowedHosts setting from an optional comma-separated list.
 * Empty entries and arbitrary suffix/wildcard entries are ignored; repeated
 * names keep their first occurrence. Only explicit GitHub Codespaces
 * port-forwarding suffixes (`.app.github.dev`, `.github.dev`, or the
 * configured `GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN`) or `.run.app` when
 * explicitly enabled via `options.cloudRun` are admitted as suffix entries.
 *
 * @param {string|undefined|null} configuredHosts
 * @param {{ codespaces?: boolean, codespacesDomain?: string, cloudRun?: boolean }} [options]
 * @returns {string[]}
 */
export function resolveAllowedHosts(configuredHosts, options = {}) {
  const customSuffix = normalizeCodespacesSuffix(options?.codespacesDomain);
  const allowedSuffixes = new Set([
    ...CODESPACES_HOST_SUFFIXES,
    ...(customSuffix ? [customSuffix] : []),
    ...(options?.cloudRun === true ? [CLOUD_RUN_HOST_SUFFIX] : []),
  ]);
  const hosts = String(configuredHosts ?? '')
    .split(',')
    .map((host) => host.trim())
    .filter((host) => {
      if (!host || host.includes('*')) return false;
      if (host.startsWith('.')) return allowedSuffixes.has(host.toLowerCase());
      return true;
    })
    .map((host) => (host.startsWith('.') ? host.toLowerCase() : host));
  const codespacesAutoHosts =
    options?.codespaces === true || customSuffix
      ? [...CODESPACES_HOST_SUFFIXES, ...(customSuffix ? [customSuffix] : [])]
      : [];
  const cloudRunAutoHosts =
    options?.cloudRun === true ? [CLOUD_RUN_HOST_SUFFIX] : [];
  return [
    ...new Set([
      ...DEFAULT_ALLOWED_HOSTS,
      ...hosts,
      ...codespacesAutoHosts,
      ...cloudRunAutoHosts,
    ]),
  ];
}

/**
 * Whether a Host header names a host the server answers, by Vite's own rule:
 * IP addresses, `localhost` and `*.localhost` always; then `additional` names
 * (the configured server host) and `allowedHosts` (a leading dot allows a
 * domain and its subdomains). `allowedHosts === true` allows every host.
 *
 * @param {string|undefined} hostHeader
 * @param {string[]|true} allowedHosts
 * @param {string[]} [additional]
 * @returns {boolean}
 */
export function isAllowedHost(hostHeader, allowedHosts, additional = []) {
  if (allowedHosts === true) return true;
  const host = String(hostHeader ?? '').trim();
  if (!host) return false;
  if (host[0] === '[') {
    const end = host.indexOf(']');
    return end > 0 && isIP(host.slice(1, end)) === 6;
  }
  const colon = host.indexOf(':');
  const hostname = (colon === -1 ? host : host.slice(0, colon)).toLowerCase();
  if (isIP(hostname) === 4) return true;
  if (hostname === 'localhost' || hostname.endsWith('.localhost')) return true;
  if (additional.includes(hostname)) return true;
  return (allowedHosts || []).some(
    (allowed) =>
      allowed === hostname ||
      (allowed[0] === '.' &&
        (allowed.slice(1) === hostname || hostname.endsWith(allowed))),
  );
}

/**
 * Vite plugin that applies the Host check before every other middleware.
 * The browser config runs plugin middleware ahead of Vite's own (see
 * `build/vite.js`), Vite's Host check included, so without this the app's
 * `/api` routes would answer any Host, including a DNS-rebinding name. It runs
 * first (`enforce: 'pre'`) and uses the same allowed hosts as Vite, on the dev
 * and preview servers.
 */
export function hostCheckPlugin() {
  const middleware = (config, preview) => {
    const allowed = preview
      ? config.preview.allowedHosts
      : config.server.allowedHosts;
    const additional = [config.server.host, config.preview.host].filter(
      (value) => typeof value === 'string' && value,
    );
    return (req, res, next) => {
      if (isAllowedHost(req.headers.host, allowed, additional)) return next();
      res.writeHead(403, { 'Content-Type': 'text/plain' });
      res.end('Blocked request. This host is not allowed.');
    };
  };
  return {
    name: 'host-check',
    enforce: 'pre',
    configureServer(server) {
      server.middlewares.use(middleware(server.config, false));
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware(server.config, true));
    },
  };
}
