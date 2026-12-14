/**
 * Non-invasive Vite build/dev/preview plugin enforcing O.L.I.V. Zero-Touch
 * Upstream Isolation:
 *  - Rebrands split "GOD'S EYE" + "VIEW" spans, <title>, manifest titles,
 *    "GEV CHAT", "Ask GEV", Stories ("O.L.I.V. · Scene"), and assistant
 *    identifiers to O.L.I.V. / OMNI without modifying tracked upstream HTML,
 *    Vue, or JS files on disk.
 *  - Rewrites volunteer `tile.openstreetmap.org` / `OpenStreetMapImageryProvider`
 *    URLs (which return 403 Access Blocked on `.app.github.dev`) to Carto CDN
 *    while preserving Cesium Ion (`CESIUM_ION_TOKEN` / `VITE_CESIUM_ION_TOKEN`),
 *    Google Maps (`GOOGLE_MAPS_API_KEY`), and Esri World Imagery paths.
 *  - Unlocks keyless Open Waters AIS (`openwaters.io`) for `Live Vessels`,
 *    bridges runtime Cloud Run `<meta>` client tile keys into `src/main.js`,
 *    and injects high-altitude mobile label/cyclone declutter hooks cleanly
 *    in memory.
 *
 * Pure ESM with zero Node builtins or `server/` imports so upstream's
 * `scripts/check-import-directions.mjs` and `browserModuleBoundary.test.mjs`
 * invariants remain strictly satisfied.
 */

import { OLIV_BOOT_RINGS_SVG } from './brandMotion.js';

export const CARTO_VOYAGER_TILE_URL =
  'https://a.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png';
export const CARTO_DARK_MATTER_TILE_URL =
  'https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png';

export const OLIV_THEME_COLOR = '#080C14';

export const OLIV_MANIFEST = Object.freeze({
  id: '/',
  name: 'O.L.I.V. — Omni Live Intelligence View',
  short_name: 'O.L.I.V.',
  description: '4D Spatial & Temporal Intelligence.',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  display_override: ['standalone', 'minimal-ui'],
  orientation: 'any',
  background_color: '#080C14',
  theme_color: '#080C14',
  icons: [
    {
      src: '/oliv/brand/icon-192-v33.png',
      sizes: '192x192',
      type: 'image/png',
      purpose: 'any',
    },
    {
      src: '/oliv/brand/icon-512-v33.png',
      sizes: '512x512',
      type: 'image/png',
      purpose: 'any',
    },
  ],
});

const OLIV_MANIFEST_JSON = `${JSON.stringify(OLIV_MANIFEST, null, 2)}\n`;

export const OLIV_MOBILE_VIEWPORT_CONTENT =
  'width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content';

function normalizeModuleId(id) {
  return String(id || '')
    .split('?', 1)[0]
    .replace(/\\/g, '/');
}

function upsertHeadTag(html, pattern, tag) {
  if (pattern.test(html)) {
    return html.replace(pattern, tag);
  }
  if (/<\/head>/i.test(html)) {
    return html.replace(/<\/head>/i, `  ${tag}\n</head>`);
  }
  return html;
}

/**
 * Rebrand index.html in-memory during Vite dev/build while preserving every
 * upstream CSS class, CSP rule, and layout marker.
 *
 * Also enforces:
 *  - Mobile keyboard-safe viewport (`viewport-fit=cover, interactive-widget=resizes-content`)
 *  - Fixed `/manifest.webmanifest` URL with `#080C14` obsidian theme color and v3.3 Phoenix icons
 *  - Apple touch icon (`/oliv/brand/apple-touch-icon-v33.png`) & SVG favicon (`/oliv/brand/favicon-v33.svg`)
 *  - State 1 Phoenix First-Paint Boot Curtain (`crest-hero-v33.png` + counter-rotating SVG rings)
 */
export function rebrandHtml(html) {
  let out = String(html || '');
  out = out.replace(
    /<title>\s*God's Eye View\s*<\/title>/i,
    '<title>O.L.I.V. — Omni Live Intelligence View</title>',
  );
  out = upsertHeadTag(
    out,
    /<meta\s+name="viewport"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="viewport" content="${OLIV_MOBILE_VIEWPORT_CONTENT}" />`,
  );
  out = out.replace(
    /(<meta\s+name="apple-mobile-web-app-title"\s+content=")God's Eye("\s*\/?>)/i,
    '$1O.L.I.V.$2',
  );
  out = upsertHeadTag(
    out,
    /<link\s+rel="icon"\s+type="image\/png"[^>]*\/?>/i,
    '<link rel="icon" type="image/png" sizes="192x192" href="/oliv/brand/icon-192-v33.png" />',
  );
  out = upsertHeadTag(
    out,
    /<link\s+rel="icon"\s+type="image\/svg\+xml"[^>]*\/?>/i,
    '<link rel="icon" type="image/svg+xml" href="/oliv/brand/favicon-v33.svg" />',
  );
  out = upsertHeadTag(
    out,
    /<link\s+rel="apple-touch-icon"[^>]*\/?>/i,
    '<link rel="apple-touch-icon" sizes="180x180" href="/oliv/brand/apple-touch-icon-v33.png" />',
  );
  out = upsertHeadTag(
    out,
    /<link\s+rel="manifest"[^>]*\/?>/i,
    '<link rel="manifest" href="/manifest.webmanifest" />',
  );
  out = upsertHeadTag(
    out,
    /<meta\s+name="theme-color"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="theme-color" content="${OLIV_THEME_COLOR}" />`,
  );
  out = out.replace(
    /<span\s+class="loader-logo brand-logo"[^>]*>\s*<img[^>]*src="\/logo\.svg"[^>]*\/?>\s*<\/span>/i,
    `<span class="loader-logo brand-logo oliv-boot-crest" aria-hidden="true"><span class="oliv-boot-aura" aria-hidden="true"></span><img class="oliv-boot-hero-img" src="/oliv/brand/crest-hero-v33.png" alt="" width="220" height="220" decoding="async" fetchpriority="high" />${OLIV_BOOT_RINGS_SVG}</span>`,
  );
  out = out.replace(
    /GOD'S EYE\s*(<span\s+class="title-accent">)\s*VIEW\s*(<\/span>)/g,
    'O.L.I.V. $1OMNI$2',
  );
  if (
    out.includes('id="loading-screen"') &&
    !out.includes('oliv-boot-subtitle')
  ) {
    out = out.replace(
      /(<h2\b[^>]*>O\.L\.I\.V\.\s*<span\s+class="title-accent">OMNI<\/span><\/h2>)/,
      '$1\n      <p class="oliv-boot-subtitle" translate="no">4D SPATIAL &amp; TEMPORAL INTELLIGENCE</p>',
    );
  }
  if (!out.includes('/src/oliv/boot.js')) {
    out = out.replace(
      /(<script\s+type="module"\s+src="\/src\/main\.js"><\/script>)/,
      '<script type="module" src="/src/oliv/boot.js"></script>\n  $1',
    );
  }
  return out;
}

const SOURCE_REBRAND_REPLACEMENTS = Object.freeze([
  // Top-left HUD crest replacement (desktop & mobile) + subtitle update.
  [
    /class="title-logo brand-logo"\s+data-logo-gaze\s+data-logo-src="\/logo\.svg"/g,
    'class="title-logo brand-logo" data-oliv-hud-crest="true" data-oliv-hud-state="idle" data-logo-src="/oliv/brand/oliv-crest-hud.svg"',
  ],
  [
    /<img\s+src="\/logo\.svg"\s+alt=""\s*\/>/g,
    '<img src="/oliv/brand/oliv-crest-hud.svg" alt="" />',
  ],
  [
    /\{\{\s*t\('YOUR WINDOW TO THE WORLD'\)\s*\}\}/g,
    '4D SPATIAL &amp; TEMPORAL INTELLIGENCE',
  ],
  // Split wordmarks preserving existing CSS classes and bold wrappers.
  [
    /GOD'S EYE\s*(<span\s+class="title-accent">)\s*VIEW\s*(<\/span>)/g,
    'O.L.I.V. $1OMNI$2',
  ],
  [/GOD'S EYE\s*(<b>)\s*VIEW\s*(<\/b>)/g, 'O.L.I.V. $1OMNI$2'],
  // Chat, Omnibar, Entity Card, and Voice UI labels.
  [/'GEV CHAT'/g, "'O.L.I.V. CHAT'"],
  [/'Message GEV'/g, "'Message O.L.I.V.'"],
  [
    /'Ask GEV anything about the map…'/g,
    "'Ask O.L.I.V. anything about the map…'",
  ],
  [/'Ask GEV: “\{query\}”'/g, "'Ask O.L.I.V.: “{query}”'"],
  [/'Ask GEV about \{name\}'/g, "'Ask O.L.I.V. about {name}'"],
  [
    /'Search places, layers and things on the map, or ask GEV'/g,
    "'Search places, layers and things on the map, or ask O.L.I.V.'",
  ],
  [
    /'Search places, layers, flights… or ask GEV  ·  > for commands'/g,
    "'Search places, layers, flights… or ask O.L.I.V.  ·  > for commands'",
  ],
  [/'Talk to GEV'/g, "'Talk to O.L.I.V.'"],
  // Welcome and Stories surfaces (`GEV · GEV scene` -> `O.L.I.V. · Scene`).
  [/'Welcome to God\\'s Eye View'/g, "'Welcome to O.L.I.V.'"],
  [/"Welcome to God's Eye View"/g, '"Welcome to O.L.I.V."'],
  [/'GEV Stories'/g, "'O.L.I.V. Stories'"],
  [/>GEV Stories</g, '>O.L.I.V. Stories<'],
  [/'GEV Stories explore'/g, "'O.L.I.V. Stories explore'"],
  [/'GEV Story'/g, "'O.L.I.V. Story'"],
  [/\bcreator:\s*'GEV'/g, "creator: 'O.L.I.V.'"],
  [/'GEV scene'/g, "'Scene'"],
  [
    /'A GEV scene, played on the live globe\.'/g,
    "'An O.L.I.V. scene, played on the live globe.'",
  ],
  [/'Back to GEV'/g, "'Back to O.L.I.V.'"],
  [/'Opened in GEV'/g, "'Opened in O.L.I.V.'"],
  [/'Open this moment in GEV'/g, "'Open this moment in O.L.I.V.'"],
  [/'The studio behind GEV'/g, "'The studio behind O.L.I.V.'"],
]);

const REBRAND_TARGET_PATTERNS = Object.freeze([
  '/src/ui/views/',
  '/src/ui/omnibarRows.js',
  '/src/stories/',
  '/src/voice/control.js',
  '/src/main.js',
]);

/**
 * Rebrand targeted upstream Vue SFCs and JS modules in Vite's transform pipeline.
 */
export function rebrandSource(code, id) {
  const normalized = normalizeModuleId(id);
  if (
    !normalized ||
    normalized.includes('/node_modules/') ||
    normalized.includes('/src/oliv/')
  ) {
    return code;
  }
  if (!REBRAND_TARGET_PATTERNS.some((part) => normalized.includes(part))) {
    return code;
  }
  let next = code;
  for (const [pattern, replacement] of SOURCE_REBRAND_REPLACEMENTS) {
    next = next.replace(pattern, replacement);
  }
  if (normalized.endsWith('/src/voice/control.js')) {
    next = next.replace(
      /export const ASSISTANT_NAME = 'GEV';/,
      "export const ASSISTANT_NAME = 'O.L.I.V.';",
    );
  }
  if (normalized.endsWith('/src/main.js')) {
    next = next.replace(
      /"God's Eye View initialization failed:"/,
      '"O.L.I.V. initialization failed:"',
    );
  }
  return next;
}

/**
 * Rewrite volunteer tile.openstreetmap.org / OpenStreetMapImageryProvider URLs
 * to Carto CDN so Codespaces `.app.github.dev` Referer headers never trigger
 * 403 Access Blocked tile responses.
 */
export function rewriteOsmTiles(code, id, options = {}) {
  const normalized = normalizeModuleId(id);
  if (
    !normalized ||
    normalized.includes('/node_modules/') ||
    normalized.includes('/src/oliv/')
  ) {
    return code;
  }
  const tileUrl =
    options.cartoStyle === 'dark'
      ? CARTO_DARK_MATTER_TILE_URL
      : options.tileUrl || CARTO_VOYAGER_TILE_URL;
  let next = code;

  if (
    normalized.endsWith('/src/maps/attribution.js') ||
    normalized.endsWith('/src/maps/globeEngine.js')
  ) {
    next = next.replace(
      /['"]https:\/\/tile\.openstreetmap\.org\/\{z\}\/\{x\}\/\{y\}\.png['"]/g,
      JSON.stringify(tileUrl),
    );
    next = next.replace(
      /const OSM_CREDIT = '© OpenStreetMap contributors';/,
      "const OSM_CREDIT = '© OpenStreetMap contributors · © CARTO';",
    );
  }

  if (normalized.endsWith('/src/render/cesium/mapImagery.js')) {
    next = next.replace(
      /new\s+Cesium\.OpenStreetMapImageryProvider\s*\(\s*\{[\s\S]*?tile\.openstreetmap\.org[\s\S]*?\}\s*\)/,
      `new Cesium.UrlTemplateImageryProvider({ url: ${JSON.stringify(tileUrl)}, maximumLevel: 19, credit: '© OpenStreetMap contributors · © CARTO' })`,
    );
  }

  if (normalized.endsWith('/src/tools/globePanel.js')) {
    next = next.replace(
      /'https:\/\/tile\.openstreetmap\.org'/g,
      "'https://a.basemaps.cartocdn.com', 'https://b.basemaps.cartocdn.com', 'https://c.basemaps.cartocdn.com', 'https://d.basemaps.cartocdn.com'",
    );
  }

  return next;
}

/**
 * Inject minimal, zero-touch runtime hooks into upstream modules in memory so
 * O.L.I.V. never dirties tracked upstream `src/` files on disk:
 *  - `src/overlays/worldOverlay.js` + `src/render/cesium/applicationViewer.js`
 *    + `src/layers/cyclones/index.js`: high-altitude (`> 4,500 km`) mobile
 *    label & storm-callout decluttering while preserving explicit selections.
 *  - `src/layers/vessels/queries.js`: unlocks `Live Vessels` keyless via Open
 *    Waters AIS (`openwaters.io`) without requiring `AISSTREAM_API_KEY`.
 *  - `src/main.js`: reads Cloud Run runtime `<meta>` fallbacks for explicitly
 *    domain-restricted browser tile keys (`CESIUM_ION_TOKEN`, `GOOGLE_MAPS_API_KEY`).
 */
export function injectOlivRuntimeHooks(code, id) {
  const normalized = normalizeModuleId(id);
  if (
    !normalized ||
    normalized.includes('/node_modules/') ||
    normalized.includes('/src/oliv/')
  ) {
    return code;
  }
  let next = code;

  if (normalized.endsWith('/src/overlays/worldOverlay.js')) {
    if (
      next.includes('_eyeHeight = pose.height;') &&
      !next.includes('__OLIV_ON_EYE_HEIGHT__')
    ) {
      next = next.replace(
        '_eyeHeight = pose.height;',
        '_eyeHeight = pose.height;\n  globalThis.__OLIV_ON_EYE_HEIGHT__?.(_eyeHeight);',
      );
    }
    const laneLoop =
      'for (let lane = 0; lane < WORLD_OVERLAY_PAINT_LANES.length; lane++) {';
    if (
      next.includes(laneLoop) &&
      !next.includes('__OLIV_SKIP_OVERLAY_LANE__')
    ) {
      next = next.replace(
        laneLoop,
        `${laneLoop}\n    if (globalThis.__OLIV_SKIP_OVERLAY_LANE__?.(WORLD_OVERLAY_PAINT_LANES[lane], _eyeHeight)) {\n      while (itemIndex < _paintCount && _paintQueue[itemIndex].lane === lane) {\n        itemIndex++;\n      }\n      continue;\n    }`,
      );
    }
    if (
      next.includes('_viewer = viewer;') &&
      !next.includes('__OLIV_ON_CESIUM_VIEWER__')
    ) {
      next = next.replace(
        '_viewer = viewer;',
        '_viewer = viewer;\n  globalThis.__OLIV_ON_CESIUM_VIEWER__?.(viewer);',
      );
    }
  }

  if (normalized.endsWith('/src/render/cesium/applicationViewer.js')) {
    if (
      next.includes('return viewer;') &&
      !next.includes('__OLIV_ON_CESIUM_VIEWER__')
    ) {
      next = next.replace(
        'return viewer;',
        'globalThis.__OLIV_ON_CESIUM_VIEWER__?.(viewer, { fromDegrees: Cesium.Cartesian3.fromDegrees.bind(Cesium.Cartesian3), fromCssColorString: Cesium.Color.fromCssColorString.bind(Cesium.Color), toRadians: Cesium.Math.toRadians, toDegrees: Cesium.Math.toDegrees, clampToGround: Cesium.HeightReference.CLAMP_TO_GROUND });\n    return viewer;',
      );
    }
  }

  // Prevent cyclones from auto-selecting storm[0] on mobile (which would promote
  // unselected storm banners like `Bertrand TC` into the `selected` lane and
  // bypass the > 4,500 km orbital declutter rule). Desktop stays unchanged.
  if (normalized.endsWith('/src/layers/cyclones/index.js')) {
    next = next.replace(
      /selectionIntent === 'cleared'\s*\?\s*null\s*:\s*snapshot\.storms\[0\]\?\.id \|\| null/,
      "selectionIntent === 'cleared' || (selectionIntent === 'auto' && globalThis.__OLIV_IS_MOBILE__?.()) ? null : snapshot.storms[0]?.id || null",
    );
  }

  // Unlock keyless Open Waters AIS (`openwaters.io`) for Live Vessels with a
  // clear 18° regional window subtitle without gating on deprecated AISStream.
  if (normalized.endsWith('/src/layers/vessels/queries.js')) {
    next = next.replace(
      /source:\s*'AISStream',/,
      "source: 'Open Waters AIS · 18° regional window',",
    );
    next = next.replace(
      /requiresKeyId:\s*'aisstream',/,
      'requiresKeyId: null,',
    );
  }

  // Hydrate Mapillary client token at runtime identically to CESIUM_ION_TOKEN
  // via `<meta name="oliv-mapillary-token">` and `/api/oliv/runtime-config`
  // so `Street Level -> MAPILLARY` unlocks without build-time env baking.
  if (normalized.endsWith('/src/standalone/layerSources.js')) {
    next = next.replace(
      /token:\s*import\.meta\.env\?\.MAPILLARY_CLIENT_TOKEN\s*\|\|\s*'',/,
      "token: import.meta.env?.MAPILLARY_CLIENT_TOKEN || globalThis.__OLIV_RUNTIME_CONFIG__?.mapillaryClientToken || (typeof document !== 'undefined' ? document.querySelector('meta[name=\"oliv-mapillary-token\"]')?.getAttribute('content') || '' : ''),",
    );
  }

  if (
    normalized.endsWith(
      '/src/layers/streetLevel/providers/mapillary/source.js',
    ) &&
    !next.includes('__OLIV_RUNTIME_CONFIG__')
  ) {
    next = next.replace(
      'const graphBase = endpointBase(graphEndpoint);',
      "const graphBase = endpointBase(graphEndpoint);\n  const resolveRuntimeToken = () => token || globalThis.__OLIV_RUNTIME_CONFIG__?.mapillaryClientToken || (typeof document !== 'undefined' ? document.querySelector('meta[name=\"oliv-mapillary-token\"]')?.getAttribute('content') || '' : '');",
    );
    next = next.replace(
      'if (!token)\n      throw new MapillarySourceError(',
      'const activeToken = resolveRuntimeToken();\n    if (!activeToken)\n      throw new MapillarySourceError(',
    );
    next = next.replace(
      'const search = new URLSearchParams({ access_token: token, ...params });',
      'const search = new URLSearchParams({ access_token: activeToken, ...params });',
    );
    next = next.replace(
      'get token() {\n      return token;\n    },',
      'get token() {\n      return resolveRuntimeToken();\n    },',
    );
    next = next.replace(
      'hasToken: () => Boolean(token),',
      'hasToken: () => Boolean(resolveRuntimeToken()),',
    );
  }

  // Bridge Cloud Run runtime `<meta>` tags and `/api/oliv/runtime-config` for
  // explicitly browser-exposed, domain-restricted 3D tile keys without
  // rebuilding the container image.
  if (normalized.endsWith('/src/main.js')) {
    next = next.replace(
      /googleApiKey:\s*import\.meta\.env\.GOOGLE_MAPS_API_KEY,/,
      "googleApiKey: import.meta.env.GOOGLE_MAPS_API_KEY || globalThis.__OLIV_RUNTIME_CONFIG__?.googleMapsApiKey || (typeof document !== 'undefined' ? document.querySelector('meta[name=\"oliv-google-maps-key\"]')?.getAttribute('content') || '' : ''),",
    );
    next = next.replace(
      /cesiumToken:\s*import\.meta\.env\.CESIUM_ION_TOKEN,/,
      "cesiumToken: import.meta.env.CESIUM_ION_TOKEN || globalThis.__OLIV_RUNTIME_CONFIG__?.cesiumIonToken || (typeof document !== 'undefined' ? document.querySelector('meta[name=\"oliv-cesium-token\"]')?.getAttribute('content') || '' : ''),",
    );
  }

  return next;
}

function installManifestMiddleware(middlewares) {
  middlewares.use((req, res, next) => {
    const pathname = String(req.url || '/').split('?', 1)[0];
    if (
      (req.method === 'GET' || req.method === 'HEAD') &&
      (pathname === '/oliv/manifest.webmanifest' ||
        pathname === '/oliv-manifest.webmanifest' ||
        pathname === '/manifest.webmanifest')
    ) {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.end(req.method === 'HEAD' ? undefined : OLIV_MANIFEST_JSON);
      return;
    }
    next();
  });
}

/**
 * Create the isolated O.L.I.V. Vite plugin.
 * @param {{ tileUrl?: string, cartoStyle?: 'voyager'|'dark' }} [options]
 */
export function viteOlivPlugin(options = {}) {
  return {
    name: 'oliv-isolation',
    enforce: 'pre',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        return rebrandHtml(html);
      },
    },
    transform(code, id) {
      let next = rebrandSource(code, id);
      next = rewriteOsmTiles(next, id, options);
      next = injectOlivRuntimeHooks(next, id);
      if (next === code) return null;
      return { code: next, map: null };
    },
    configureServer(server) {
      installManifestMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      installManifestMiddleware(server.middlewares);
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'manifest.webmanifest',
        source: OLIV_MANIFEST_JSON,
      });
      this.emitFile({
        type: 'asset',
        fileName: 'oliv-manifest.webmanifest',
        source: OLIV_MANIFEST_JSON,
      });
    },
  };
}
