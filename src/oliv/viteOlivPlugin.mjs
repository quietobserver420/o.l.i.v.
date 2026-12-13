/**
 * Non-invasive Vite build/dev/preview plugin enforcing O.L.I.V. Zero-Touch
 * Upstream Isolation:
 *  - Rebrands split "GOD'S EYE" + "VIEW" spans, <title>, manifest titles,
 *    "GEV CHAT", "Ask GEV", and assistant identifiers to O.L.I.V. / OMNI
 *    without modifying tracked upstream HTML, Vue, or JS files on disk.
 *  - Rewrites volunteer `tile.openstreetmap.org` / `OpenStreetMapImageryProvider`
 *    URLs (which return 403 Access Blocked on `.app.github.dev`) to Carto CDN
 *    while preserving Cesium Ion (`CESIUM_ION_TOKEN` / `VITE_CESIUM_ION_TOKEN`),
 *    Google Maps (`GOOGLE_MAPS_API_KEY`), and Esri World Imagery paths.
 *
 * Pure ESM with zero Node builtins or `server/` imports so upstream's
 * `scripts/check-import-directions.mjs` and `browserModuleBoundary.test.mjs`
 * invariants remain strictly satisfied.
 */

export const CARTO_VOYAGER_TILE_URL =
  'https://a.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png';
export const CARTO_DARK_MATTER_TILE_URL =
  'https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png';

export const OLIV_MANIFEST = Object.freeze({
  id: '/',
  name: 'O.L.I.V. — Omni Live Intelligence View',
  short_name: 'O.L.I.V.',
  description: 'Sovereign live spatial intelligence in the browser.',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  display_override: ['standalone', 'minimal-ui'],
  orientation: 'any',
  background_color: '#050a0f',
  theme_color: '#050a0f',
  icons: [
    {
      src: '/oliv/icon-192.png',
      sizes: '192x192',
      type: 'image/png',
      purpose: 'any',
    },
    {
      src: '/oliv/icon-512.png',
      sizes: '512x512',
      type: 'image/png',
      purpose: 'any',
    },
    {
      src: '/oliv/icon-512-maskable.png',
      sizes: '512x512',
      type: 'image/png',
      purpose: 'maskable',
    },
  ],
});

const OLIV_MANIFEST_JSON = `${JSON.stringify(OLIV_MANIFEST, null, 2)}\n`;

export const OLIV_MOBILE_VIEWPORT_CONTENT =
  'width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content';
export const OLIV_THEME_COLOR = '#050a0f';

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
 *  - Authenticated PWA manifest (`crossorigin="use-credentials"` -> `/oliv/manifest.webmanifest`)
 *  - O.L.I.V. PNG Apple touch icon (`/oliv/icon-192.png`) and `#050a0f` theme color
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
    /<link\s+rel="apple-touch-icon"[^>]*\/?>/i,
    '<link rel="apple-touch-icon" sizes="192x192" href="/oliv/icon-192.png" />',
  );
  out = upsertHeadTag(
    out,
    /<link\s+rel="manifest"[^>]*\/?>/i,
    '<link rel="manifest" href="/oliv/manifest.webmanifest" crossorigin="use-credentials" />',
  );
  out = upsertHeadTag(
    out,
    /<meta\s+name="theme-color"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="theme-color" content="${OLIV_THEME_COLOR}" />`,
  );
  out = out.replace(
    /GOD'S EYE\s*(<span\s+class="title-accent">)\s*VIEW\s*(<\/span>)/g,
    'O.L.I.V. $1OMNI$2',
  );
  if (!out.includes('/src/oliv/boot.js')) {
    out = out.replace(
      /(<script\s+type="module"\s+src="\/src\/main\.js"><\/script>)/,
      '<script type="module" src="/src/oliv/boot.js"></script>\n  $1',
    );
  }
  return out;
}

const SOURCE_REBRAND_REPLACEMENTS = Object.freeze([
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
  // Welcome and Stories surfaces.
  [/'Welcome to God\\'s Eye View'/g, "'Welcome to O.L.I.V.'"],
  [/"Welcome to God's Eye View"/g, '"Welcome to O.L.I.V."'],
  [/'GEV Stories'/g, "'O.L.I.V. Stories'"],
  [/>GEV Stories</g, '>O.L.I.V. Stories<'],
  [/'GEV Stories explore'/g, "'O.L.I.V. Stories explore'"],
  [/'GEV Story'/g, "'O.L.I.V. Story'"],
  [/'Back to GEV'/g, "'Back to O.L.I.V.'"],
  [/'Opened in GEV'/g, "'Opened in O.L.I.V.'"],
  [/'Open this moment in GEV'/g, "'Open this moment in O.L.I.V.'"],
  [/'The studio behind GEV'/g, "'The studio behind O.L.I.V.'"],
]);

const REBRAND_TARGET_PATTERNS = Object.freeze([
  '/src/ui/views/',
  '/src/ui/omnibarRows.js',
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
 * Inject minimal, zero-touch runtime hooks into upstream Cesium Viewer and
 * worldOverlay modules in memory so `src/oliv/mobileUx.js` can declutter
 * unselected labels above regional altitude on mobile without modifying
 * tracked upstream files on disk.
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
        'globalThis.__OLIV_ON_CESIUM_VIEWER__?.(viewer);\n    return viewer;',
      );
    }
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
        fileName: 'oliv-manifest.webmanifest',
        source: OLIV_MANIFEST_JSON,
      });
    },
  };
}
