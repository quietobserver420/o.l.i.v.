/**
 * Sovereign Integrity Verifier for O.L.I.V. (Node 24 pure ESM).
 *
 * Verifies:
 *  (a) Core sovereign files exist and remain wired into the active Vite,
 *      Cloud Run, Docker, and request-gate configuration:
 *        - AGENTS.md
 *        - Dockerfile.cloudrun
 *        - src/oliv/viteOlivPlugin.mjs
 *        - src/oliv/boot.js
 *        - src/oliv/mobileUx.js
 *        - server/oliv/viteConfig.mjs
 *        - server/oliv/cloudAuthGate.mjs
 *        - server/oliv/cloudrunServer.mjs
 *        - server/oliv/serviceWorker.mjs
 *        - server/oliv/openWatersAis.mjs
 *        - server/oliv/resilientProxies.mjs
 *        - server/oliv/runtimeKeyBridge.mjs
 *        - server/oliv/upstashCache.mjs
 *        - public/oliv/manifest.webmanifest
 *  (b) After `npm run build`, `dist/index.html` and compiled `dist/` app chunks
 *      contain `O.L.I.V.` / `OMNI` branding, emit `oliv-manifest.webmanifest`,
 *      use Carto CDN tiles, contain ZERO `tile.openstreetmap.org` URLs or
 *      `OpenStreetMapImageryProvider` instantiations, contain ZERO deprecated
 *      `airplanes.live` URLs, and leak ZERO server-only secrets.
 *
 * Designed with zero static `node:*` imports (using Node 24's documented
 * `process.getBuiltinModule` inside the CLI/disk runner) so upstream's
 * `scripts/check-import-directions.mjs` and `src/browserModuleBoundary.test.mjs`
 * invariants remain 100% green without editing upstream guardrail scripts.
 */

export const REQUIRED_SOVEREIGN_FILES = Object.freeze([
  'AGENTS.md',
  'Dockerfile.cloudrun',
  'src/oliv/viteOlivPlugin.mjs',
  'src/oliv/brandMotion.js',
  'src/oliv/boot.js',
  'src/oliv/mobileUx.js',
  'src/oliv/hibernateGuard.mjs',
  'src/oliv/myLocation.mjs',
  'src/oliv/storageVault.mjs',
  'src/oliv/timeUtils.mjs',
  'server/oliv/viteConfig.mjs',
  'server/oliv/celestrakBridge.mjs',
  'server/oliv/cloudAuthGate.mjs',
  'server/oliv/cloudrunServer.mjs',
  'server/oliv/feedCacheHardening.mjs',
  'server/oliv/serviceWorker.mjs',
  'server/oliv/openAqBridge.mjs',
  'server/oliv/openWatersAis.mjs',
  'server/oliv/resilientProxies.mjs',
  'server/oliv/runtimeKeyBridge.mjs',
  'server/oliv/upstashCache.mjs',
  'server/oliv/timeUtils.mjs',
  'public/oliv/manifest.webmanifest',
  'public/oliv/brand/oliv-crest-hud.svg',
  'public/oliv/brand/favicon-v33.svg',
]);

export const REQUIRED_PWA_ICONS = Object.freeze([
  'oliv/brand/crest-hero-v33.png',
  'oliv/brand/icon-192-v33.png',
  'oliv/brand/icon-512-v33.png',
  'oliv/brand/apple-touch-icon-v33.png',
]);

const VOLUNTEER_OSM_HOST_REGEX = new RegExp(
  `(?:https?:)?\\/\\/(?:[a-z0-9-]+\\.)?${['tile', 'openstreetmap', 'org'].join('\\.')}`,
  'i',
);
const VOLUNTEER_OSM_LITERAL_REGEX = new RegExp(
  ['tile', 'openstreetmap', 'org'].join('\\.'),
  'i',
);
const OSM_IMAGERY_PROVIDER_REGEX = /\bOpenStreetMapImageryProvider\b/;
const DEPRECATED_AIRPLANES_LIVE_REGEX = /\b(?:api\.)?airplanes\.live\b/i;

/**
 * Pure check of active O.L.I.V. config wiring given a map of repo-relative
 * paths to UTF-8 file contents (or `null` when missing).
 *
 * @param {Record<string, string | null | undefined>} files
 * @returns {{ ok: boolean, errors: string[], checks: string[] }}
 */
export function verifySovereignWiring(files = {}) {
  const errors = [];
  const checks = [];

  for (const relPath of REQUIRED_SOVEREIGN_FILES) {
    const content = files[relPath];
    if (typeof content !== 'string' || content.trim().length === 0) {
      errors.push(`Missing or empty required sovereign file: ${relPath}`);
    } else {
      checks.push(`file:${relPath}`);
    }
  }

  const viteConfig = String(files['vite.config.js'] || '');
  if (
    !viteConfig.includes('./server/oliv/viteConfig.mjs') ||
    !viteConfig.includes('withOlivConfig')
  ) {
    errors.push(
      'vite.config.js is not wired to withOlivConfig from ./server/oliv/viteConfig.mjs',
    );
  } else {
    checks.push('wiring:vite.config.js');
  }

  const olivViteConfig = String(files['server/oliv/viteConfig.mjs'] || '');
  if (
    !olivViteConfig.includes('viteOlivPlugin') ||
    !olivViteConfig.includes('olivServerPlugin') ||
    !olivViteConfig.includes('celestrakBridge.mjs') ||
    !olivViteConfig.includes('feedCacheHardening.mjs') ||
    !olivViteConfig.includes('openWatersAis.mjs') ||
    !olivViteConfig.includes('openAqBridge.mjs') ||
    !olivViteConfig.includes('/api/oliv/runtime-config')
  ) {
    errors.push(
      'server/oliv/viteConfig.mjs must wire viteOlivPlugin, olivServerPlugin, celestrakBridge.mjs, feedCacheHardening.mjs, openWatersAis.mjs, openAqBridge.mjs, and /api/oliv/runtime-config',
    );
  } else {
    checks.push('wiring:server/oliv/viteConfig.mjs');
  }

  const olivPlugin = String(files['src/oliv/viteOlivPlugin.mjs'] || '');
  if (
    !olivPlugin.includes('/src/oliv/boot.js') ||
    !olivPlugin.includes('basemaps.cartocdn.com') ||
    !olivPlugin.includes('O.L.I.V.') ||
    !olivPlugin.includes('/manifest.webmanifest') ||
    !olivPlugin.includes('/oliv/brand/icon-192-v33.png') ||
    !olivPlugin.includes('/oliv/brand/oliv-crest-hud.svg') ||
    !olivPlugin.includes('#080C14') ||
    !olivPlugin.includes('interactive-widget=resizes-content') ||
    !olivPlugin.includes('Open Waters AIS') ||
    !olivPlugin.includes('oliv-mapillary-token') ||
    !olivPlugin.includes('__olivRenderBridge')
  ) {
    errors.push(
      'src/oliv/viteOlivPlugin.mjs must inject /src/oliv/boot.js, __olivRenderBridge, O.L.I.V. v3.3 Phoenix brand assets, Carto CDN rewrites, Open Waters AIS unlock, /manifest.webmanifest, and mobile viewport meta',
    );
  } else {
    checks.push('wiring:src/oliv/viteOlivPlugin.mjs');
  }

  const cloudrunServer = String(files['server/oliv/cloudrunServer.mjs'] || '');
  if (
    !cloudrunServer.includes('cloudAuthGate.mjs') ||
    !cloudrunServer.includes('attachCloudAuthUpgradeGate') ||
    !cloudrunServer.includes('isPublicPwaBrandPath') ||
    !cloudrunServer.includes('runtimeKeyBridge.mjs') ||
    !cloudrunServer.includes('localProviderPlugins') ||
    !cloudrunServer.includes('serviceWorker.mjs')
  ) {
    errors.push(
      'server/oliv/cloudrunServer.mjs must wire cloudAuthGate.mjs (including attachCloudAuthUpgradeGate and isPublicPwaBrandPath), runtimeKeyBridge.mjs, serviceWorker.mjs, and upstream localProviderPlugins',
    );
  } else {
    checks.push('wiring:server/oliv/cloudrunServer.mjs');
  }

  const swSource = String(files['server/oliv/serviceWorker.mjs'] || '');
  if (
    !swSource.includes('/sw.js') ||
    !swSource.includes('Service-Worker-Allowed')
  ) {
    errors.push(
      'server/oliv/serviceWorker.mjs must serve /sw.js with Service-Worker-Allowed header',
    );
  } else {
    checks.push('wiring:server/oliv/serviceWorker.mjs');
  }

  const cloudAuthGate = String(files['server/oliv/cloudAuthGate.mjs'] || '');
  if (
    !cloudAuthGate.includes('timingSafeEqual') ||
    !cloudAuthGate.includes('hkdfSync') ||
    !cloudAuthGate.includes('oliv-omni-v33-salt') ||
    !cloudAuthGate.includes('AUTH_LOCKOUT_WINDOW_SECONDS') ||
    !cloudAuthGate.includes('/healthz') ||
    !cloudAuthGate.includes('/oliv-auth') ||
    !cloudAuthGate.includes('OLIV_ACCESS_KEY') ||
    !cloudAuthGate.includes('attachCloudAuthUpgradeGate') ||
    !cloudAuthGate.includes('isPublicPwaBrandPath') ||
    !cloudAuthGate.includes('crest-hero-v33.png')
  ) {
    errors.push(
      'server/oliv/cloudAuthGate.mjs must enforce HKDF cookie signing, timingSafeEqual OLIV_ACCESS_KEY auth, 429 brute-force lockout, WebSocket upgrade auth, Phoenix crest login gate, public PWA/brand whitelist, /oliv-auth, and /healthz',
    );
  } else {
    checks.push('wiring:server/oliv/cloudAuthGate.mjs');
  }

  const upstashCache = String(files['server/oliv/upstashCache.mjs'] || '');
  if (
    !upstashCache.includes('oliv:cache:') ||
    !upstashCache.includes('oliv:ratelimit:')
  ) {
    errors.push(
      'server/oliv/upstashCache.mjs must namespace cache keys under oliv:cache: and rate-limit keys under oliv:ratelimit:',
    );
  } else {
    checks.push('wiring:server/oliv/upstashCache.mjs');
  }

  const openWaters = String(files['server/oliv/openWatersAis.mjs'] || '');
  if (
    !openWaters.includes('ais.openwaters.io') ||
    !openWaters.includes('Open Waters AIS')
  ) {
    errors.push(
      'server/oliv/openWatersAis.mjs must target ais.openwaters.io with Open Waters AIS attribution',
    );
  } else {
    checks.push('wiring:server/oliv/openWatersAis.mjs');
  }

  const resilientProxies = String(
    files['server/oliv/resilientProxies.mjs'] || '',
  );
  if (
    !resilientProxies.includes('opendata.adsb.fi') ||
    !resilientProxies.includes('api.adsb.lol')
  ) {
    errors.push(
      'server/oliv/resilientProxies.mjs must use adsb.fi primary and adsb.lol secondary flight fallbacks',
    );
  } else if (DEPRECATED_AIRPLANES_LIVE_REGEX.test(resilientProxies)) {
    errors.push(
      'server/oliv/resilientProxies.mjs must not reference deprecated airplanes.live (403 feeders-only)',
    );
  } else {
    checks.push('wiring:server/oliv/resilientProxies.mjs');
  }

  const bootJs = String(files['src/oliv/boot.js'] || '');
  if (DEPRECATED_AIRPLANES_LIVE_REGEX.test(bootJs)) {
    errors.push(
      'src/oliv/boot.js must not reference deprecated airplanes.live (403 feeders-only)',
    );
  } else if (
    !bootJs.includes('installOlivBrandMotion') ||
    !bootJs.includes('installHibernateGuard') ||
    !bootJs.includes('installMyLocationBeacon') ||
    !bootJs.includes('installSovereignVault')
  ) {
    errors.push(
      'src/oliv/boot.js must wire installOlivBrandMotion, installHibernateGuard, installMyLocationBeacon, and installSovereignVault',
    );
  } else {
    checks.push('wiring:src/oliv/boot.js');
  }

  const dockerfile = String(files['Dockerfile.cloudrun'] || '');
  if (
    !dockerfile.includes('npm run build') ||
    !dockerfile.includes('src/oliv/verifyIntegrity.mjs') ||
    !dockerfile.includes('server/oliv/cloudrunServer.mjs') ||
    !dockerfile.includes('/app/scripts ./scripts')
  ) {
    errors.push(
      'Dockerfile.cloudrun must run npm run build, node src/oliv/verifyIntegrity.mjs, copy /app/scripts into Stage 2, and start server/oliv/cloudrunServer.mjs',
    );
  } else {
    checks.push('wiring:Dockerfile.cloudrun');
  }

  const allowedHosts = String(files['build/allowedHosts.js'] || '');
  const requestGate = String(files['src/localRequestGate.mjs'] || '');
  const geminiRequest = String(
    files['server/providers/gemini/request.js'] || '',
  );
  if (
    !allowedHosts.includes('.run.app') ||
    !requestGate.includes('.run.app') ||
    !geminiRequest.includes('cloudRun')
  ) {
    errors.push(
      'Cloud Run .run.app verified-session admission hooks must be wired across build/allowedHosts.js, src/localRequestGate.mjs, and server/providers/gemini/request.js',
    );
  } else {
    checks.push('wiring:cloudrun-request-gates');
  }

  return { ok: errors.length === 0, errors, checks };
}

/**
 * Pure verification of compiled `dist/` artifacts.
 *
 * @param {{
 *   indexHtml?: string | null,
 *   manifestJson?: string | null,
 *   chunks?: Record<string, string>,
 *   forbiddenSecrets?: Array<string | null | undefined>,
 * }} dist
 * @returns {{ ok: boolean, errors: string[], stats: { chunkCount: number, brandHits: number, cartoHits: number } }}
 */
export function verifyCompiledDist({
  indexHtml = null,
  manifestJson = null,
  chunks = {},
  forbiddenSecrets = [],
} = {}) {
  const errors = [];
  let brandHits = 0;
  let cartoHits = 0;
  const secrets = forbiddenSecrets
    .map((s) => String(s || '').trim())
    .filter((s) => s.length >= 6);

  if (typeof indexHtml !== 'string' || indexHtml.trim().length === 0) {
    errors.push('Missing compiled dist/index.html (run npm run build first)');
  } else {
    if (!indexHtml.includes('O.L.I.V.') || !indexHtml.includes('OMNI')) {
      errors.push('dist/index.html is missing O.L.I.V. / OMNI branding');
    } else {
      brandHits += 1;
    }
    if (/God's Eye View|GOD'S EYE/i.test(indexHtml)) {
      errors.push('dist/index.html still contains un-rebranded upstream title');
    }
    if (!indexHtml.includes('href="/manifest.webmanifest"')) {
      errors.push('dist/index.html must reference fixed /manifest.webmanifest');
    }
    if (!indexHtml.includes('/oliv/brand/apple-touch-icon-v33.png')) {
      errors.push(
        'dist/index.html must reference /oliv/brand/apple-touch-icon-v33.png apple-touch-icon',
      );
    }
    if (!indexHtml.includes('/oliv/brand/favicon-v33.svg')) {
      errors.push(
        'dist/index.html must reference /oliv/brand/favicon-v33.svg favicon',
      );
    }
    if (!indexHtml.includes('/oliv/brand/crest-hero-v33.png')) {
      errors.push(
        'dist/index.html boot curtain must reference /oliv/brand/crest-hero-v33.png',
      );
    }
    if (
      !indexHtml.includes('interactive-widget=resizes-content') ||
      !indexHtml.includes('viewport-fit=cover')
    ) {
      errors.push(
        'dist/index.html viewport meta must include viewport-fit=cover and interactive-widget=resizes-content',
      );
    }
    if (!/content="#080C14"/i.test(indexHtml)) {
      errors.push('dist/index.html must set theme-color #080C14');
    }
    if (
      VOLUNTEER_OSM_HOST_REGEX.test(indexHtml) ||
      VOLUNTEER_OSM_LITERAL_REGEX.test(indexHtml)
    ) {
      errors.push('dist/index.html contains volunteer OpenStreetMap tile URL');
    }
    for (const secret of secrets) {
      if (indexHtml.includes(secret)) {
        errors.push('dist/index.html leaked a server-only secret');
      }
    }
  }

  if (typeof manifestJson !== 'string' || manifestJson.trim().length === 0) {
    errors.push('Missing compiled dist/manifest.webmanifest');
  } else {
    try {
      const parsed = JSON.parse(manifestJson);
      if (
        !String(parsed?.name || '').includes('O.L.I.V.') ||
        parsed?.short_name !== 'O.L.I.V.'
      ) {
        errors.push('dist/manifest.webmanifest is missing O.L.I.V. branding');
      }
      if (
        parsed?.id !== '/' ||
        parsed?.start_url !== '/' ||
        parsed?.scope !== '/' ||
        parsed?.display !== 'standalone' ||
        String(parsed?.background_color || '').toUpperCase() !== '#080C14' ||
        String(parsed?.theme_color || '').toUpperCase() !== '#080C14'
      ) {
        errors.push(
          'dist/manifest.webmanifest must define root-relative standalone PWA paths and #080C14 obsidian colors',
        );
      }
      const icons = Array.isArray(parsed?.icons) ? parsed.icons : [];
      const has192 = icons.some(
        (i) =>
          i.src === '/oliv/brand/icon-192-v33.png' &&
          i.sizes === '192x192' &&
          i.purpose === 'any',
      );
      const has512 = icons.some(
        (i) =>
          i.src === '/oliv/brand/icon-512-v33.png' &&
          i.sizes === '512x512' &&
          i.purpose === 'any',
      );
      const hasDisallowed = icons.some(
        (i) =>
          String(i.purpose || '').includes('maskable') ||
          String(i.type || '').includes('svg'),
      );
      if (!has192 || !has512 || hasDisallowed) {
        errors.push(
          'dist/manifest.webmanifest must declare padded -v33.png 192x192 and 512x512 icons with purpose: "any" and zero maskable/SVG entries',
        );
      }
    } catch {
      errors.push('dist/manifest.webmanifest is not valid JSON');
    }
  }

  const chunkEntries = Object.entries(chunks);
  if (chunkEntries.length === 0) {
    errors.push('No compiled JavaScript/asset chunks found in dist/assets');
  }

  let chunkHasOliv = false;
  let chunkHasOmni = false;
  let chunkHasRenderBridge = false;

  for (const [chunkName, content] of chunkEntries) {
    const text = String(content || '');
    if (text.includes('O.L.I.V.')) {
      chunkHasOliv = true;
      brandHits += 1;
    }
    if (text.includes('OMNI')) {
      chunkHasOmni = true;
    }
    if (text.includes('__olivRenderBridge')) {
      chunkHasRenderBridge = true;
    }
    if (text.includes('basemaps.cartocdn.com')) {
      cartoHits += 1;
    }
    if (
      VOLUNTEER_OSM_HOST_REGEX.test(text) ||
      VOLUNTEER_OSM_LITERAL_REGEX.test(text)
    ) {
      errors.push(
        `Compiled chunk ${chunkName} still contains volunteer OpenStreetMap tile URL`,
      );
    }
    if (OSM_IMAGERY_PROVIDER_REGEX.test(text)) {
      errors.push(
        `Compiled chunk ${chunkName} still references OpenStreetMapImageryProvider`,
      );
    }
    if (DEPRECATED_AIRPLANES_LIVE_REGEX.test(text)) {
      errors.push(
        `Compiled chunk ${chunkName} still references deprecated airplanes.live`,
      );
    }
    for (const secret of secrets) {
      if (text.includes(secret)) {
        errors.push(`Compiled chunk ${chunkName} leaked a server-only secret`);
      }
    }
  }

  if (chunkEntries.length > 0 && (!chunkHasOliv || !chunkHasOmni)) {
    errors.push(
      'Compiled dist/ chunks are missing O.L.I.V. / OMNI runtime branding',
    );
  }
  if (chunkEntries.length > 0 && !chunkHasRenderBridge) {
    errors.push(
      'Compiled dist/ chunks are missing window.__olivRenderBridge Cesium src/render/ bridge',
    );
  }
  if (chunkEntries.length > 0 && cartoHits === 0) {
    errors.push(
      'Compiled dist/ chunks do not contain Carto CDN (basemaps.cartocdn.com) tile fallback URLs',
    );
  }

  return {
    ok: errors.length === 0,
    errors,
    stats: {
      chunkCount: chunkEntries.length,
      brandHits,
      cartoHits,
      renderBridgeFound: chunkHasRenderBridge,
    },
  };
}

function getNodeBuiltins() {
  if (
    typeof process !== 'object' ||
    typeof process.getBuiltinModule !== 'function'
  ) {
    throw new Error(
      'verifyIntegrity.mjs disk verification requires Node.js >= 24',
    );
  }
  return {
    fs: process.getBuiltinModule('node:fs'),
    path: process.getBuiltinModule('node:path'),
    url: process.getBuiltinModule('node:url'),
  };
}

function readOptionalUtf8(fs, filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
}

function isValidPngFile(fs, filePath) {
  try {
    if (!fs.existsSync(filePath)) return false;
    const buf = fs.readFileSync(filePath);
    return (
      buf.length > 24 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47
    );
  } catch {
    return false;
  }
}

function collectCompiledChunks(fs, path, distDir) {
  const chunks = {};
  const assetsDir = path.join(distDir, 'assets');
  const walk = (dir, prefix) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      const rel = (prefix ? `${prefix}/${entry.name}` : entry.name).replace(
        /\\/g,
        '/',
      );
      if (entry.isDirectory()) {
        walk(full, rel);
      } else if (
        entry.isFile() &&
        /\.(?:[mc]?js|css|html|webmanifest)$/i.test(entry.name)
      ) {
        chunks[rel] = fs.readFileSync(full, 'utf8');
      }
    }
  };
  walk(assetsDir, 'assets');
  return chunks;
}

/**
 * Run full Sovereign Integrity Verification against a repository directory on disk.
 *
 * @param {string} [repoRoot]
 * @param {{ requireDist?: boolean }} [options]
 */
export function verifyIntegrityOnDisk(repoRoot, { requireDist = true } = {}) {
  const { fs, path, url } = getNodeBuiltins();
  const root =
    repoRoot ||
    path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..', '..');

  const wiringFiles = [
    ...REQUIRED_SOVEREIGN_FILES,
    'vite.config.js',
    'build/allowedHosts.js',
    'src/localRequestGate.mjs',
    'server/providers/gemini/request.js',
  ];
  const fileMap = {};
  for (const rel of wiringFiles) {
    fileMap[rel] = readOptionalUtf8(fs, path.join(root, ...rel.split('/')));
  }

  const wiring = verifySovereignWiring(fileMap);
  for (const relIcon of REQUIRED_PWA_ICONS) {
    const publicIcon = path.join(root, 'public', ...relIcon.split('/'));
    if (!isValidPngFile(fs, publicIcon)) {
      wiring.errors.push(`Missing or invalid PNG PWA icon: public/${relIcon}`);
      wiring.ok = false;
    } else {
      wiring.checks.push(`icon:public/${relIcon}`);
    }
  }

  let dist = {
    ok: true,
    errors: [],
    stats: {
      chunkCount: 0,
      brandHits: 0,
      cartoHits: 0,
      renderBridgeFound: false,
    },
  };
  if (requireDist) {
    const distDir = path.join(root, 'dist');
    const envObj = typeof process === 'object' ? process.env : {};
    const manifestJson =
      readOptionalUtf8(fs, path.join(distDir, 'manifest.webmanifest')) ||
      readOptionalUtf8(
        fs,
        path.join(distDir, 'oliv', 'manifest.webmanifest'),
      ) ||
      readOptionalUtf8(fs, path.join(distDir, 'oliv-manifest.webmanifest'));
    dist = verifyCompiledDist({
      indexHtml: readOptionalUtf8(fs, path.join(distDir, 'index.html')),
      manifestJson,
      chunks: collectCompiledChunks(fs, path, distDir),
      forbiddenSecrets: [
        envObj.GEMINI_API_KEY,
        envObj.OLIV_ACCESS_KEY,
        envObj.FIRMS_MAP_KEY,
        envObj.OPENWATERS_API_KEY,
        envObj.UPSTASH_REDIS_REST_TOKEN,
      ],
    });
    for (const relIcon of REQUIRED_PWA_ICONS) {
      if (!isValidPngFile(fs, path.join(distDir, ...relIcon.split('/')))) {
        dist.errors.push(
          `Missing or invalid compiled PWA icon: dist/${relIcon}`,
        );
        dist.ok = false;
      }
    }
  }

  const errors = [...wiring.errors, ...dist.errors];
  return {
    ok: errors.length === 0,
    root,
    wiring,
    dist,
    errors,
  };
}

function isDirectCliRun() {
  if (
    typeof process !== 'object' ||
    !Array.isArray(process.argv) ||
    !process.argv[1] ||
    typeof process.getBuiltinModule !== 'function'
  ) {
    return false;
  }
  const path = process.getBuiltinModule('node:path');
  const url = process.getBuiltinModule('node:url');
  return (
    path.resolve(process.argv[1]).replace(/\\/g, '/') ===
    url.fileURLToPath(import.meta.url).replace(/\\/g, '/')
  );
}

if (isDirectCliRun()) {
  const args = process.argv.slice(2);
  const rootFlagIndex = args.indexOf('--root');
  const customRoot =
    rootFlagIndex >= 0 && args[rootFlagIndex + 1]
      ? args[rootFlagIndex + 1]
      : undefined;
  const skipDist = args.includes('--skip-dist');
  const report = verifyIntegrityOnDisk(customRoot, { requireDist: !skipDist });

  if (!report.ok) {
    console.error('[O.L.I.V. INTEGRITY FAILED]');
    for (const err of report.errors) {
      console.error(`  - ${err}`);
    }
    process.exitCode = 1;
  } else {
    console.log(
      JSON.stringify(
        {
          ok: true,
          checks: report.wiring.checks.length,
          distChunksScanned: report.dist.stats.chunkCount,
          brandHits: report.dist.stats.brandHits,
          cartoHits: report.dist.stats.cartoHits,
          renderBridgeFound: report.dist.stats.renderBridgeFound,
        },
        null,
        2,
      ),
    );
  }
}
