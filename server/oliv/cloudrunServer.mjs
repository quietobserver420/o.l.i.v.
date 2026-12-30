/**
 * Production Google Cloud Run HTTP Server for O.L.I.V. OMNI (pure Node 24).
 *
 * Serves pre-compiled static `dist/` assets with MIME types, caching headers,
 * Brotli/gzip compression, and SPA fallback alongside 100% of upstream `/api/*`
 * preview provider middlewares and O.L.I.V.'s Stage 1 resilient proxies +
 * Gemini HUD summary fallback — with ZERO runtime dependency on `vite dev`.
 *
 * Security & Admission Pipeline:
 *  1. Unauthenticated `GET /healthz` (`200 OK` JSON) + fail-closed
 *     `OLIV_ACCESS_KEY` passcode gate (`server/oliv/cloudAuthGate.mjs`).
 *  2. API response hardening headers (`API_CSP` + `X-Content-Type-Options`).
 *  3. Host-header allowlist (`localhost`, `127.0.0.1`, `GEV_ALLOWED_HOSTS`,
 *     Codespaces when enabled, and `.run.app` only for verified sessions).
 *  4. O.L.I.V. server spine (`olivServerPlugin`) + rebranded web manifest.
 *  5. All upstream preview provider plugins (`localProviderPlugins`,
 *     `localMcpPlugin`, `googleTokenUnavailablePlugin`, `apiNotFoundPlugin`,
 *     `embedFramingPlugin`) — excluding development-only `gev-key-setup`.
 *  6. Pre-compiled static `dist/` file server with compression & SPA fallback.
 */

import { AsyncLocalStorage } from 'node:async_hooks';
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  constants as zlibConstants,
  createBrotliCompress,
  createGzip,
} from 'node:zlib';
import {
  cloudRunOptionsFromEnv,
  codespacesOptionsFromEnv,
  isAllowedHost,
  resolveAllowedHosts,
} from '../../build/allowedHosts.js';
import { embedFramingPlugin } from '../../build/embed-framing.js';
import {
  admitSameSiteRequest,
  isCloudRunHost,
  isCloudRunProxyEnabled,
} from '../../src/localRequestGate.mjs';
import { OLIV_MANIFEST } from '../../src/oliv/viteOlivPlugin.mjs';
import { createMcpHttpHandler } from '../../src/tools/mcp/index.js';
import { localMcpPlugin } from '../mcp/plugin.js';
import { createLocalMcpServer } from '../mcp/server.js';
import { readRequestBody } from '../providers/common/request.js';
import { sameSiteGateInput } from '../providers/common/same-site.js';
import { localProviderPlugins } from '../providers/local.js';
import { apiNotFoundPlugin } from '../standalone/api-not-found.js';
import { googleTokenUnavailablePlugin } from '../standalone/google-token-unavailable.js';
import { standaloneVoiceTools } from '../standalone/voiceTools.js';
import {
  attachCloudAuthUpgradeGate,
  createCloudAuthGateMiddleware,
  isCloudRunEnvironment,
  isProtectedApiPath,
  isPublicPwaBrandPath,
  OLIV_CLOUD_AUTH_VERIFIED,
} from './cloudAuthGate.mjs';
import {
  appendCspScriptHash,
  createCloudRunKeySetupMiddleware,
  injectRuntimeClientBootstrap,
  sanitizeRuntimeEnvKeys,
} from './runtimeKeyBridge.mjs';
import { createOlivServiceWorkerMiddleware } from './serviceWorker.mjs';
import { closeAllSseStreams } from './sseDeltaStream.mjs';
import { olivServerPlugin } from './viteConfig.mjs';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const DEFAULT_DIST_DIR = path.join(REPO_ROOT, 'dist');
const OLIV_MANIFEST_JSON = `${JSON.stringify(OLIV_MANIFEST, null, 2)}\n`;

// Mirrors `build/vite.js` BROWSER_CSP / BROWSER_HEADERS / API_CSP so production
// serving requires zero Vite devDependencies at runtime.
export const CLOUDRUN_BROWSER_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-eval' blob: https://www.youtube.com https://connect.facebook.net https://platform.twitter.com https://maps.googleapis.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob: https:",
  "connect-src 'self' blob: data: https: wss: ws:",
  "worker-src 'self' blob:",
  "child-src 'self' blob:",
  "frame-src 'self' blob: https://www.youtube-nocookie.com https://www.youtube.com https://www.facebook.com https://platform.twitter.com",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

export const CLOUDRUN_BROWSER_HEADERS = Object.freeze({
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': CLOUDRUN_BROWSER_CSP,
  'X-Content-Type-Options': 'nosniff',
});

export const CLOUDRUN_API_CSP = "default-src 'none'; sandbox";

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.b3dm': 'application/octet-stream',
  '.i3dm': 'application/octet-stream',
  '.pnts': 'application/octet-stream',
  '.cmpt': 'application/octet-stream',
  '.czml': 'application/json; charset=utf-8',
  '.geojson': 'application/geo+json; charset=utf-8',
  '.kml': 'application/vnd.google-earth.kml+xml',
  '.pbf': 'application/x-protobuf',
  '.mvt': 'application/vnd.mapbox-vector-tile',
  '.pmtiles': 'application/vnd.pmtiles',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.bin': 'application/octet-stream',
});

const COMPRESSIBLE_EXTENSIONS = new Set([
  '.html',
  '.js',
  '.mjs',
  '.css',
  '.json',
  '.webmanifest',
  '.svg',
  '.wasm',
  '.gltf',
  '.czml',
  '.geojson',
  '.kml',
  '.xml',
  '.txt',
  '.map',
]);

const MIN_COMPRESS_BYTES = 1024;

/**
 * Connect/Vite-compatible middleware stack supporting both global
 * `use(fn)` and prefix-mounted `use('/api/foo', fn)` handlers with URL
 * stripping and restoration on `next()`.
 */
export function createMiddlewareStack() {
  const layers = [];

  const use = (routeOrHandler, maybeHandler) => {
    if (typeof routeOrHandler === 'function') {
      layers.push({ prefix: '', handler: routeOrHandler });
      return;
    }
    const rawPrefix = String(routeOrHandler || '');
    const normalized =
      rawPrefix.endsWith('/') && rawPrefix.length > 1
        ? rawPrefix.slice(0, -1)
        : rawPrefix;
    layers.push({
      prefix: normalized === '/' ? '' : normalized.toLowerCase(),
      handler: maybeHandler,
    });
  };

  const handle = (req, res, finalHandler) => {
    let index = 0;

    const dispatch = (err) => {
      if (err) {
        if (!res.headersSent && !res.writableEnded) {
          const api = isProtectedApiPath(req.originalUrl || req.url);
          res.writeHead(500, {
            'Content-Type': api
              ? 'application/json; charset=utf-8'
              : 'text/plain; charset=utf-8',
            'Cache-Control': 'no-store',
          });
          res.end(
            api
              ? JSON.stringify({ error: 'Internal server error' })
              : 'Internal server error',
          );
        }
        return;
      }

      if (res.writableEnded || res.destroyed) return;

      while (index < layers.length) {
        const layer = layers[index++];
        const originalUrl = req.url || '/';

        if (!layer.prefix) {
          try {
            const result = layer.handler(req, res, dispatch);
            if (result && typeof result.then === 'function') {
              result.catch(dispatch);
            }
          } catch (error) {
            dispatch(error);
          }
          return;
        }

        const qIndex = originalUrl.indexOf('?');
        const pathname =
          qIndex === -1 ? originalUrl : originalUrl.slice(0, qIndex);
        const search = qIndex === -1 ? '' : originalUrl.slice(qIndex);
        const lowerPath = pathname.toLowerCase();

        if (!lowerPath.startsWith(layer.prefix)) continue;
        const boundaryChar = pathname.charAt(layer.prefix.length);
        if (
          boundaryChar !== '' &&
          boundaryChar !== '/' &&
          boundaryChar !== '.'
        ) {
          continue;
        }

        const strippedPath = pathname.slice(layer.prefix.length) || '/';
        const savedUrl = req.url;
        if (!req.originalUrl) req.originalUrl = originalUrl;
        req.url = strippedPath.startsWith('/')
          ? `${strippedPath}${search}`
          : `/${strippedPath}${search}`;

        const next = (nextErr) => {
          req.url = savedUrl;
          dispatch(nextErr);
        };

        try {
          const result = layer.handler(req, res, next);
          if (result && typeof result.then === 'function') {
            result.catch(next);
          }
        } catch (error) {
          next(error);
        }
        return;
      }

      if (finalHandler) finalHandler(req, res);
    };

    dispatch();
  };

  return { use, handle };
}

function selectCompression(req, ext, sizeBytes) {
  if (req.method === 'HEAD') return null;
  if (sizeBytes < MIN_COMPRESS_BYTES || !COMPRESSIBLE_EXTENSIONS.has(ext)) {
    return null;
  }
  const accept = String(req.headers?.['accept-encoding'] || '').toLowerCase();
  if (/\bbr\b/.test(accept)) return 'br';
  if (/\bgzip\b/.test(accept)) return 'gzip';
  return null;
}

function resolveSafeStaticPath(distDir, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return null;
  const relative = decoded.replace(/^\/+/, '');
  const resolvedRoot = path.resolve(distDir);
  const candidate = path.resolve(resolvedRoot, relative);
  if (
    candidate !== resolvedRoot &&
    !candidate.startsWith(`${resolvedRoot}${path.sep}`)
  ) {
    return null;
  }
  return candidate;
}

function createStaticDistHandler({
  distDir = DEFAULT_DIST_DIR,
  env = () => process.env,
} = {}) {
  const resolvedDist = path.resolve(distDir);

  return (req, res) => {
    const method = String(req.method || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      res.writeHead(405, {
        Allow: 'GET, HEAD',
        'Content-Type': 'text/plain; charset=utf-8',
      });
      res.end('Method Not Allowed');
      return;
    }

    const rawUrl = String(req.url || '/');
    const pathname = rawUrl.split(/[?#]/, 1)[0] || '/';
    let filePath = resolveSafeStaticPath(resolvedDist, pathname);
    if (!filePath) {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad Request');
      return;
    }

    let stats = null;
    try {
      if (existsSync(filePath)) {
        stats = statSync(filePath);
        if (stats.isDirectory()) {
          filePath = path.join(filePath, 'index.html');
          stats = existsSync(filePath) ? statSync(filePath) : null;
        }
      }
    } catch {
      stats = null;
    }

    // SPA fallback for client routes (e.g. `/`, `/share/...`) without a file extension.
    if (!stats || !stats.isFile()) {
      const hasExtension = path.posix.basename(pathname).includes('.');
      if (hasExtension) {
        res.writeHead(404, {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end('Not Found');
        return;
      }
      const indexFile = path.join(resolvedDist, 'index.html');
      if (!existsSync(indexFile)) {
        res.writeHead(503, {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end('Build output dist/index.html is missing.');
        return;
      }
      filePath = indexFile;
      stats = statSync(indexFile);
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const isHtml = ext === '.html';
    const relPosix = path
      .relative(resolvedDist, filePath)
      .split(path.sep)
      .join('/');
    const isHashedAsset =
      relPosix.startsWith('assets/') &&
      /-[a-zA-Z0-9_-]{6,}\.[^/]+$/.test(relPosix);

    const cacheControl =
      isHtml || ext === '.webmanifest'
        ? 'no-cache'
        : isHashedAsset
          ? 'public, max-age=31536000, immutable'
          : 'public, max-age=3600';

    if (isHtml) {
      const rawHtml = readFileSync(filePath, 'utf8');
      const { html: finalHtml, scriptCspHash } = injectRuntimeClientBootstrap(
        rawHtml,
        env(),
      );
      for (const [header, value] of Object.entries(CLOUDRUN_BROWSER_HEADERS)) {
        res.setHeader(
          header,
          header === 'Content-Security-Policy'
            ? appendCspScriptHash(value, scriptCspHash)
            : value,
        );
      }
      const bodyBuffer = Buffer.from(finalHtml, 'utf8');
      const encoding = selectCompression(req, ext, bodyBuffer.length);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', cacheControl);
      res.setHeader('Vary', 'Accept-Encoding');

      if (method === 'HEAD') {
        res.setHeader('Content-Length', String(bodyBuffer.length));
        res.statusCode = 200;
        res.end();
        return;
      }

      if (encoding === 'br') {
        res.setHeader('Content-Encoding', 'br');
        res.statusCode = 200;
        const stream = createBrotliCompress({
          params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 1 },
        });
        stream.pipe(res);
        stream.end(bodyBuffer);
        return;
      }
      if (encoding === 'gzip') {
        res.setHeader('Content-Encoding', 'gzip');
        res.statusCode = 200;
        const stream = createGzip({ level: 1 });
        stream.pipe(res);
        stream.end(bodyBuffer);
        return;
      }

      res.setHeader('Content-Length', String(bodyBuffer.length));
      res.statusCode = 200;
      res.end(bodyBuffer);
      return;
    }

    const etag = `W/"${stats.size}-${Math.floor(stats.mtimeMs)}"`;
    if (req.headers?.['if-none-match'] === etag) {
      res.writeHead(304, { ETag: etag, 'Cache-Control': cacheControl });
      res.end();
      return;
    }

    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', cacheControl);
    res.setHeader('ETag', etag);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (ext === '.pmtiles') {
      res.setHeader('Accept-Ranges', 'bytes');
      const rangeHeader = req.headers?.range;
      if (rangeHeader) {
        const match = /^bytes=(\d*)-(\d*)$/i.exec(String(rangeHeader).trim());
        const total = stats.size;
        let start = -1;
        let end = -1;
        if (match && (match[1] || match[2])) {
          if (!match[1]) {
            const suf = Number.parseInt(match[2], 10);
            if (suf > 0) {
              start = Math.max(0, total - suf);
              end = total - 1;
            }
          } else {
            start = Number.parseInt(match[1], 10);
            end = match[2] ? Number.parseInt(match[2], 10) : total - 1;
          }
        }
        if (start < 0 || start >= total || end < start) {
          res.statusCode = 416;
          res.setHeader('Content-Range', `bytes */${total}`);
          res.end();
          return;
        }
        end = Math.min(end, total - 1);
        res.statusCode = 206;
        res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
        res.setHeader('Content-Length', String(end - start + 1));
        if (method === 'HEAD') {
          res.end();
          return;
        }
        createReadStream(filePath, { start, end }).pipe(res);
        return;
      }
    }

    if (method === 'HEAD') {
      res.setHeader('Content-Length', String(stats.size));
      res.statusCode = 200;
      res.end();
      return;
    }

    const encoding = selectCompression(req, ext, stats.size);
    if (encoding) {
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Encoding', encoding);
      res.statusCode = 200;
      const compressor =
        encoding === 'br'
          ? createBrotliCompress({
              params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 1 },
            })
          : createGzip({ level: 1 });
      createReadStream(filePath).pipe(compressor).pipe(res);
      return;
    }

    res.setHeader('Content-Length', String(stats.size));
    res.statusCode = 200;
    createReadStream(filePath).pipe(res);
  };
}

/**
 * Create the production Cloud Run HTTP server wiring 100% of upstream preview
 * `/api/*` middlewares, O.L.I.V. Stage 1 proxies, fail-closed `OLIV_ACCESS_KEY`
 * authentication, `/healthz`, and pre-compiled `dist/` static serving.
 */
export function createCloudRunServer({
  distDir = DEFAULT_DIST_DIR,
  env = () => process.env,
  now = () => Date.now(),
  fetchImpl,
  upstashCache = null,
  authRateLimiter = null,
  nominatimStorageDir,
  layerCountWarmup = false,
  includeProviders = true,
} = {}) {
  sanitizeRuntimeEnvKeys(env());
  const stack = createMiddlewareStack();
  const staticHandler = createStaticDistHandler({ distDir, env });
  const httpServer = createServer((req, res) => {
    stack.handle(req, res, staticHandler);
  });

  // 0. WebSocket / HTTP Upgrade HMAC cookie authentication gate (runs before any upgrade listener).
  attachCloudAuthUpgradeGate(httpServer, { env, now });

  // 1. Healthcheck + fail-closed Cloud Run passcode gate (always runs first).
  stack.use(
    createCloudAuthGateMiddleware({
      env,
      now,
      ...(fetchImpl ? { fetchImpl } : {}),
      ...(authRateLimiter ? { authRateLimiter } : {}),
    }),
  );

  // 2. API response hardening headers (matching build/vite.js).
  stack.use((req, res, next) => {
    if (!isProtectedApiPath(req.url)) return next();
    res.setHeader('Content-Security-Policy', CLOUDRUN_API_CSP);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const setHeader = res.setHeader.bind(res);
    res.setHeader = (name, value) =>
      String(name).toLowerCase() === 'content-security-policy' &&
      String(value) !== CLOUDRUN_API_CSP
        ? setHeader(name, `${CLOUDRUN_API_CSP}, ${value}`)
        : setHeader(name, value);
    next();
  });

  // 3. Host allowlist check (admits .run.app for verified Cloud Run sessions,
  //    plus strictly whitelisted public PWA/brand GET/HEAD assets for Android
  //    WebAPK icon minting and the Passcode Gate crest; foreign hosts stay 403).
  stack.use((req, res, next) => {
    const currentEnv = env();
    const hostHeader = req.headers?.host;
    const method = String(req.method || 'GET').toUpperCase();
    const publicBrandOnCloudRun =
      isCloudRunEnvironment(currentEnv) &&
      isCloudRunHost(hostHeader) &&
      (method === 'GET' || method === 'HEAD') &&
      isPublicPwaBrandPath(req.url);
    const verifiedCloudRun =
      isCloudRunHost(hostHeader) && Boolean(req[OLIV_CLOUD_AUTH_VERIFIED]);
    const cloudRunAllowed =
      publicBrandOnCloudRun ||
      (verifiedCloudRun && cloudRunOptionsFromEnv(currentEnv).cloudRun);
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
    if (isAllowedHost(hostHeader, allowedHosts, additional)) {
      next();
      return;
    }
    res.writeHead(403, {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end('Blocked request. This host is not allowed.');
  });

  // 3b. Verified Cloud Run multi-hop GFE proxy protocol normalization:
  //     When `cloudAuthGate` cryptographically verified the session cookie and
  //     `admitSameSiteRequest` accepts the Cloud Run GFE headers, collapse
  //     multi-hop `X-Forwarded-Proto` (`https, http`) or RFC 7239 `Forwarded:
  //     proto=https` to single `https` so upstream keyless routes (`/api/cctv`,
  //     `/api/terrain/heights`, `/api/overpass`) never return false 403s for
  //     Galaxy S26 Ultra WebAPK or Brax3 (stripped Sec-Fetch-Site) origins.
  stack.use((req, res, next) => {
    const currentEnv = env();
    if (
      !req[OLIV_CLOUD_AUTH_VERIFIED] ||
      !isCloudRunHost(req.headers?.host) ||
      !isCloudRunProxyEnabled(currentEnv)
    ) {
      next();
      return;
    }
    const verdict = admitSameSiteRequest({
      ...sameSiteGateInput(req),
      cloudRunSessionVerified: true,
      env: currentEnv,
    });
    if (!verdict.ok) {
      next();
      return;
    }
    const rawProto = String(req.headers?.['x-forwarded-proto'] || '').trim();
    const firstProto = rawProto
      ? rawProto.split(',', 1)[0].trim().toLowerCase()
      : '';
    const fwdMatch = /(?:^|[;,\s])proto=(?:"?)(https?)(?:"?)(?:$|[;,\s])/i.exec(
      String(req.headers?.forwarded || ''),
    );
    const resolvedProto =
      firstProto || (fwdMatch ? fwdMatch[1].toLowerCase() : '');
    if (
      (resolvedProto === 'https' || resolvedProto === 'http') &&
      rawProto.toLowerCase() !== resolvedProto
    ) {
      req.headers['x-forwarded-proto'] = resolvedProto;
    }
    next();
  });

  // 4. Rebranded O.L.I.V. web app manifest & network-only PWA service worker.
  const serviceWorkerMiddleware = createOlivServiceWorkerMiddleware();
  stack.use(serviceWorkerMiddleware);
  stack.use((req, res, next) => {
    const pathname = String(req.url || '/').split('?', 1)[0];
    if (
      (req.method === 'GET' || req.method === 'HEAD') &&
      (pathname === '/oliv/manifest.webmanifest' ||
        pathname === '/oliv-manifest.webmanifest' ||
        pathname === '/manifest.webmanifest')
    ) {
      let manifestBody = OLIV_MANIFEST_JSON;
      const diskManifest = path.join(distDir, 'oliv', 'manifest.webmanifest');
      if (existsSync(diskManifest)) {
        try {
          manifestBody = readFileSync(diskManifest, 'utf8');
        } catch {
          manifestBody = OLIV_MANIFEST_JSON;
        }
      }
      res.writeHead(200, {
        'Content-Type': 'application/manifest+json; charset=utf-8',
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(req.method === 'HEAD' ? undefined : manifestBody);
      return;
    }
    next();
  });

  const serverShim = {
    middlewares: { use: stack.use },
    httpServer,
    config: {
      server: { host: '0.0.0.0', allowedHosts: [] },
      preview: { host: '0.0.0.0', allowedHosts: [] },
    },
  };

  // 4b. Read-only Cloud Run POWER UP status & write refusal (`/api/setup/*`).
  stack.use('/api/setup', createCloudRunKeySetupMiddleware({ env }));

  // 5. O.L.I.V. Stage 1 server spine (Open Waters AIS, resilient proxies, CelesTrak/feed caches, Gemini HUD, capabilities).
  olivServerPlugin({
    env,
    ...(fetchImpl ? { fetchImpl } : {}),
    ...(upstashCache ? { upstashCache } : {}),
  }).configurePreviewServer(serverShim);

  // Ensure ephemeral /tmp runtime directories exist (Cloud Run mounts a fresh
  // in-memory tmpfs on /tmp at container boot, backing /app/.gev-cache and
  // /app/.gev-logs symlinks without touching /app).
  const runtimeTempBase = tmpdir();
  const ephemeralDirs = [
    path.join(runtimeTempBase, 'oliv-cache'),
    path.join(runtimeTempBase, 'oliv-logs'),
    path.join(runtimeTempBase, 'oliv-nominatim'),
  ];
  for (const dir of ephemeralDirs) {
    try {
      mkdirSync(dir, { recursive: true });
    } catch {
      /* non-fatal: providers degrade to in-memory caches */
    }
  }

  // 6. 100% of upstream preview provider middlewares (excluding dev-only key-setup).
  if (includeProviders) {
    const currentEnv = env();
    const effectiveNominatimDir =
      nominatimStorageDir ||
      (isCloudRunEnvironment(currentEnv)
        ? path.join(runtimeTempBase, 'oliv-nominatim')
        : undefined);
    const tools = standaloneVoiceTools();
    const providerPlugins = localProviderPlugins({
      realtime: { tools },
      gemini: { tools },
      ...(effectiveNominatimDir
        ? { nominatimStorageDir: effectiveNominatimDir }
        : {}),
      layerCountWarmup,
    });
    // Guard `/api/cctv` on verified Cloud Run sessions against disallowed CDN
    // headers / cross-origin calls while preserving keyless multi-hop GFE admission.
    stack.use('/api/cctv', (req, res, next) => {
      const activeEnv = env();
      if (
        !req[OLIV_CLOUD_AUTH_VERIFIED] ||
        !isCloudRunHost(req.headers?.host) ||
        !isCloudRunProxyEnabled(activeEnv)
      ) {
        next();
        return;
      }
      const verdict = admitSameSiteRequest({
        ...sameSiteGateInput(req),
        cloudRunSessionVerified: true,
        env: activeEnv,
      });
      if (!verdict.ok) {
        res.writeHead(verdict.status, {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        });
        res.end(JSON.stringify({ error: verdict.error }));
        return;
      }
      next();
    });
    for (const plugin of providerPlugins) {
      if (
        typeof plugin?.apply === 'function' &&
        plugin.apply({}, { command: 'serve', isPreview: true }) === false
      ) {
        continue;
      }
      plugin?.configurePreviewServer?.(serverShim);
    }
    // Verified Cloud Run `/mcp` bridge (runs before upstream `localMcpPlugin`,
    // which requires loopback host/socket and zero proxy headers). Unauthenticated
    // or non-Cloud-Run requests pass directly to `localMcpPlugin` (403 on proxy headers).
    const cloudMcpCookieStore = new AsyncLocalStorage();
    const cloudMcpHandlers = new Map();
    const MCP_MAX_BODY_BYTES = 1024 * 1024;
    const MCP_BODY_TIMEOUT_MS = 30 * 1000;
    const getCloudMcpHandler = (apiBase) => {
      if (!cloudMcpHandlers.has(apiBase)) {
        const baseOrigin = new URL(apiBase).origin;
        const baseFetch = fetchImpl || ((...args) => globalThis.fetch(...args));
        const loopbackFetch = (input, init) => {
          const targetUrl = String(
            input instanceof Request ? input.url : input,
          );
          let sameLoopback = false;
          try {
            sameLoopback = new URL(targetUrl, apiBase).origin === baseOrigin;
          } catch {
            sameLoopback = false;
          }
          const cookie = sameLoopback ? cloudMcpCookieStore.getStore() : '';
          if (!cookie) return baseFetch(input, init);
          const headers = new Headers(
            init?.headers || (input instanceof Request ? input.headers : {}),
          );
          if (!headers.has('cookie')) headers.set('cookie', cookie);
          return baseFetch(input, { ...init, headers });
        };
        cloudMcpHandlers.set(
          apiBase,
          createMcpHttpHandler(
            createLocalMcpServer({ apiBase, fetchImpl: loopbackFetch }),
          ),
        );
      }
      return cloudMcpHandlers.get(apiBase);
    };
    stack.use('/mcp', async (req, res, next) => {
      const activeEnv = env();
      const host = String(req.headers?.host || '');
      if (
        !req[OLIV_CLOUD_AUTH_VERIFIED] ||
        !isCloudRunHost(host) ||
        !isCloudRunProxyEnabled(activeEnv)
      ) {
        next();
        return;
      }
      const verdict = admitSameSiteRequest({
        ...sameSiteGateInput(req),
        cloudRunSessionVerified: true,
        env: activeEnv,
      });
      if (!verdict.ok) {
        res.writeHead(verdict.status, {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        });
        res.end(JSON.stringify({ error: verdict.error }));
        return;
      }
      const disconnect = new AbortController();
      const onClose = () => {
        if (!res.writableFinished) disconnect.abort();
      };
      res.on('close', onClose);
      try {
        const body =
          req.method === 'POST'
            ? await readRequestBody(
                req,
                MCP_MAX_BODY_BYTES,
                AbortSignal.timeout(MCP_BODY_TIMEOUT_MS),
              )
            : undefined;
        const localPort =
          req.socket?.localPort || resolveListenPort(activeEnv.PORT);
        const apiBase = `http://127.0.0.1:${localPort}`;
        const request = new Request(`https://${host}/mcp`, {
          method: req.method,
          headers: Object.entries(req.headers).flatMap(([name, value]) =>
            value === undefined ? [] : [[name, String(value)]],
          ),
          body,
          signal: disconnect.signal,
        });
        const response = await cloudMcpCookieStore.run(
          String(req.headers?.cookie || ''),
          () => getCloudMcpHandler(apiBase)(request),
        );
        res.writeHead(response.status, Object.fromEntries(response.headers));
        res.end(Buffer.from(await response.arrayBuffer()));
      } catch (error) {
        if (disconnect.signal.aborted) return;
        if (res.headersSent) return res.destroy();
        const [status, message] =
          error?.code === 'BODY_TOO_LARGE'
            ? [413, 'Request too large']
            : error?.name === 'TimeoutError'
              ? [408, 'Request timed out']
              : [400, 'Bad request'];
        res.writeHead(status, {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        });
        res.end(JSON.stringify({ error: message }));
      } finally {
        res.off('close', onClose);
      }
    });
    localMcpPlugin().configurePreviewServer?.(serverShim);
    googleTokenUnavailablePlugin().configurePreviewServer?.(serverShim);
    apiNotFoundPlugin().configurePreviewServer?.(serverShim);
    embedFramingPlugin({
      ancestors: currentEnv.GEV_EMBED_FRAME_ANCESTORS || '',
    }).configurePreviewServer?.(serverShim);
  } else {
    apiNotFoundPlugin().configurePreviewServer?.(serverShim);
  }

  const originalClose = httpServer.close.bind(httpServer);
  httpServer.close = function closeWithSseDrain(callback) {
    const result = originalClose(callback);
    closeAllSseStreams();
    httpServer.closeIdleConnections?.();
    return result;
  };

  httpServer.once('close', () => {
    closeAllSseStreams();
  });

  return httpServer;
}

/** Resolve listening port for Cloud Run (`Number(PORT) || 8080`). */
export function resolveListenPort(rawPort = process.env.PORT) {
  const numeric = Number(rawPort);
  if (Number.isInteger(numeric) && numeric >= 0 && numeric <= 65535) {
    return numeric === 0 && rawPort === undefined ? 8080 : numeric || 8080;
  }
  return 8080;
}

/**
 * Start the production Cloud Run server bound to `0.0.0.0:${PORT:-8080}` with
 * graceful `SIGTERM`/`SIGINT` shutdown.
 */
export function startCloudRunServer({
  host = process.env.HOST || '0.0.0.0',
  port = resolveListenPort(process.env.PORT),
  distDir = DEFAULT_DIST_DIR,
} = {}) {
  // Sanitize Cloud Run Secret Manager / env keys (including `AQ.` Gemini keys)
  // before upstream provider middlewares initialize.
  sanitizeRuntimeEnvKeys(process.env);
  const server = createCloudRunServer({ distDir });
  server.listen(port, host, () => {
    const mode = process.env.K_SERVICE ? 'cloudrun' : 'standalone';
    const authState = process.env.OLIV_ACCESS_KEY
      ? 'locked (OLIV_ACCESS_KEY)'
      : isCloudRunEnvironment(process.env)
        ? 'FAIL-CLOSED (OLIV_ACCESS_KEY missing)'
        : 'local-open';
    console.log(
      `[O.L.I.V. OMNI] Listening on http://${host}:${port} (mode=${mode}, auth=${authState})`,
    );
  });

  const shutdown = (signal) => {
    console.log(`[O.L.I.V. OMNI] Received ${signal}; closing server...`);
    closeAllSseStreams();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 8000).unref();
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));

  return server;
}

const invoked = process.argv[1]
  ? pathToFileURL(path.resolve(process.argv[1])).href
  : '';
if (import.meta.url === invoked) {
  startCloudRunServer();
}
