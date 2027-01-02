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
  [
    /'A scene you made in GEV, played on the live globe\.'/g,
    "'A scene you made in O.L.I.V., played on the live globe.'",
  ],
  [/'Back to GEV'/g, "'Back to O.L.I.V.'"],
  [/'Opened in GEV'/g, "'Opened in O.L.I.V.'"],
  [/'Open this moment in GEV'/g, "'Open this moment in O.L.I.V.'"],
  [/'The studio behind GEV'/g, "'The studio behind O.L.I.V.'"],
  [/'GEV news'/g, "'O.L.I.V. news'"],
  [/"GEV news"/g, '"O.L.I.V. news"'],
]);

const REBRAND_TARGET_PATTERNS = Object.freeze([
  '/src/ui/views/',
  '/src/ui/omnibarRows.js',
  '/src/stories/',
  '/src/voice/control.js',
  '/src/layers/news/',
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
 * Construct the in-memory runtime snippet injected inside
 * `src/render/cesium/applicationViewer.js` (where `Cesium` and `viewer` are
 * natively in scope, keeping zero `cesium` imports inside `src/oliv/`).
 */
export function buildOlivRenderBridgeSnippet() {
  return `(() => {
      const olivVaultWaypointIds = new Set();
      const olivWaypointRecords = new Map();
      const olivWaypointClusterRecords = new Map();
      let olivWaypointClusterStats = {
        totalPins: 0,
        visiblePins: 0,
        clusterCount: 0,
        clusteredPinCount: 0,
        unclusteredPinCount: 0,
        hidden: false,
      };
      const OLIV_MARKER_SCALE = {
        nearM: 15_000,
        farM: 2_500_000,
        gpsBeaconPx: 23,
        gpsBeaconFarScale: 0.39,
        gpsPulsePx: 26,
        gpsPulseFarScale: 0.36,
        gpsCorePx: 7,
        gpsCoreFarScale: 0.42,
        pinPx: 22,
        pinFarScale: 0.4,
        clusterPx: 24,
        clusterFarScale: 0.38,
        clusterLabelFarScale: 0.56,
        pinLabelFarScale: 0.52,
      };
      const OLIV_TIER_RI_GAIN = {
        CRITICAL_LAIC: 4.78,
        WARNING: 4.14,
        WATCH: 1.66,
        NOMINAL: 1.0,
      };
      const olivChronosEntityIds = new Set();
      const olivChronosRegionClusters = new Map();
      const olivChronosCellRecords = new Map();
      const olivChronosCullItems = [];
      const OLIV_CSEP_LOW_ALT_M = 400_000;
      const OLIV_CSEP_LOW_ALT_MAX_DIST_M = 2_500_000;
      const olivHorizonCamScratch =
        typeof Cesium.Cartesian3 === 'function'
          ? new Cesium.Cartesian3()
          : { x: 0, y: 0, z: 0 };
      const olivHorizonPtScratch =
        typeof Cesium.Cartesian3 === 'function'
          ? new Cesium.Cartesian3()
          : { x: 0, y: 0, z: 0 };
      let olivHorizonOccluder = null;
      let olivChronosOverlayStats = {
        totalCells: 0,
        regionClusterLabels: 0,
        singleCellLabels: 0,
        individualPinBadges: 0,
        arcCount: 0,
        visibleEntities: 0,
        culledEntities: 0,
      };
      const OLIV_MAX_TRAIL_POINTS = 2048;
      const OLIV_LIVE_TAIL_VERTS = 8;
      const OLIV_LIVE_TAIL_MAX_BAND_VERTS = 12;
      const OLIV_MAX_ORIGIN_ARC_VERTS = 192;
      const OLIV_ORIGIN_ARC_MAX_STEP_KM = 20;
      const OLIV_ORIGIN_ARC_CLIMB_KM = 150;
      const OLIV_PICKUP_DOT_HIDE_PX = 18;
      const OLIV_PICKUP_DOT_HIDE_M = 2_500;
      const OLIV_INV_WGS84_A = 1 / 6378137.0;
      const OLIV_INV_WGS84_B = 1 / 6356752.314245179;
      const OLIV_INV_WGS84_SIL_A = 1 / (0.9995 * 6378137.0);
      const OLIV_INV_WGS84_SIL_B = 1 / (0.9995 * 6356752.314245179);
      const OLIV_SILHOUETTE_MIN_ALT_M = 1200;
      const OLIV_ALT_BAND_COLORS = ['#ff5e57', '#ffaa33', '#ffd84d', '#29e3ff'];
      const OLIV_ALT_BAND_THRESHOLDS = [500, 1500, 3000];
      const olivAircraftScratch = new Array(OLIV_MAX_TRAIL_POINTS);
      const olivVesselScratch = new Array(OLIV_MAX_TRAIL_POINTS);
      const olivOriginArcScratch = new Array(OLIV_MAX_ORIGIN_ARC_VERTS);
      const olivOriginArcSurfaceScratch = new Array(OLIV_MAX_ORIGIN_ARC_VERTS);
      const olivOriginArcVisiblePositions = [];
      const olivOriginArcLats = new Float64Array(OLIV_MAX_ORIGIN_ARC_VERTS);
      const olivOriginArcLons = new Float64Array(OLIV_MAX_ORIGIN_ARC_VERTS);
      const olivOriginArcAlts = new Float64Array(OLIV_MAX_ORIGIN_ARC_VERTS);
      const olivOriginArcMeta = {
        active: false,
        entityId: '',
        totalCount: 0,
        visibleCount: 0,
        clippedCount: 0,
        limbClipped: false,
      };
      const olivAircraftBandRecords = [];
      const olivOriginArcLimbPt =
        typeof Cesium.Cartesian3 === 'function'
          ? new Cesium.Cartesian3()
          : { x: 0, y: 0, z: 0 };
      const olivOriginArcTestSurf =
        typeof Cesium.Cartesian3 === 'function'
          ? new Cesium.Cartesian3()
          : { x: 0, y: 0, z: 0 };
      const olivOriginArcTestElev =
        typeof Cesium.Cartesian3 === 'function'
          ? new Cesium.Cartesian3()
          : { x: 0, y: 0, z: 0 };
      let olivOriginArcOccluder = null;
      const olivLiveTailPositions = new Array(OLIV_LIVE_TAIL_VERTS);
      const olivLiveTailBaroScratch = new Float64Array(OLIV_LIVE_TAIL_VERTS);
      const olivLiveTailBandBuffers = [
        new Array(OLIV_LIVE_TAIL_MAX_BAND_VERTS),
        new Array(OLIV_LIVE_TAIL_MAX_BAND_VERTS),
        new Array(OLIV_LIVE_TAIL_MAX_BAND_VERTS),
        new Array(OLIV_LIVE_TAIL_MAX_BAND_VERTS),
      ];
      const olivLiveTailBandVisible = [[], [], [], []];
      const olivLiveTailBandCounts = new Int32Array(4);
      const olivLiveTailBandEntities = [null, null, null, null];
      const OLIV_LIVE_TAIL_BAND_IDS = [
        'oliv-craft-backfill-aircraft-live-tail-band-0',
        'oliv-craft-backfill-aircraft-live-tail-band-1',
        'oliv-craft-backfill-aircraft-live-tail-band-2',
        'oliv-craft-backfill-aircraft-live-tail-band-3',
      ];
      if (typeof Cesium.Cartesian3 === 'function') {
        for (let i = 0; i < OLIV_MAX_TRAIL_POINTS; i += 1) {
          olivAircraftScratch[i] = new Cesium.Cartesian3();
          olivVesselScratch[i] = new Cesium.Cartesian3();
        }
        for (let i = 0; i < OLIV_MAX_ORIGIN_ARC_VERTS; i += 1) {
          olivOriginArcScratch[i] = new Cesium.Cartesian3();
          olivOriginArcSurfaceScratch[i] = new Cesium.Cartesian3();
        }
        for (let i = 0; i < OLIV_LIVE_TAIL_VERTS; i += 1) {
          olivLiveTailPositions[i] = new Cesium.Cartesian3();
        }
        for (let b = 0; b < 4; b += 1) {
          for (let j = 0; j < OLIV_LIVE_TAIL_MAX_BAND_VERTS; j += 1) {
            olivLiveTailBandBuffers[b][j] = new Cesium.Cartesian3();
          }
        }
      } else {
        for (let i = 0; i < OLIV_MAX_ORIGIN_ARC_VERTS; i += 1) {
          olivOriginArcScratch[i] = { x: 0, y: 0, z: 0 };
          olivOriginArcSurfaceScratch[i] = { x: 0, y: 0, z: 0 };
        }
        for (let i = 0; i < OLIV_LIVE_TAIL_VERTS; i += 1) {
          olivLiveTailPositions[i] = { x: 0, y: 0, z: 0 };
        }
        for (let b = 0; b < 4; b += 1) {
          for (let j = 0; j < OLIV_LIVE_TAIL_MAX_BAND_VERTS; j += 1) {
            olivLiveTailBandBuffers[b][j] = { x: 0, y: 0, z: 0 };
          }
        }
      }
      const olivLiveTailAnchorEcef =
        typeof Cesium.Cartesian3 === 'function'
          ? new Cesium.Cartesian3()
          : { x: 0, y: 0, z: 0 };
      const olivLiveTailEast =
        typeof Cesium.Cartesian3 === 'function'
          ? new Cesium.Cartesian3()
          : { x: 1, y: 0, z: 0 };
      const olivLiveTailNorth =
        typeof Cesium.Cartesian3 === 'function'
          ? new Cesium.Cartesian3()
          : { x: 0, y: 1, z: 0 };
      const olivLiveTailUp =
        typeof Cesium.Cartesian3 === 'function'
          ? new Cesium.Cartesian3()
          : { x: 0, y: 0, z: 1 };
      const olivLiveMeshScratch =
        typeof Cesium.Cartesian3 === 'function'
          ? new Cesium.Cartesian3()
          : { x: 0, y: 0, z: 0 };
      const olivLiveCartoScratch =
        typeof Cesium.Cartographic === 'function'
          ? new Cesium.Cartographic()
          : { longitude: 0, latitude: 0, height: 0 };
      const olivWakeScreenA =
        typeof Cesium.Cartesian2 === 'function'
          ? new Cesium.Cartesian2()
          : { x: 0, y: 0 };
      const olivWakeScreenB =
        typeof Cesium.Cartesian2 === 'function'
          ? new Cesium.Cartesian2()
          : { x: 0, y: 0 };
      const olivPickupDotWorldPos =
        typeof Cesium.Cartesian3 === 'function'
          ? new Cesium.Cartesian3()
          : { x: 0, y: 0, z: 0 };
      const olivPickupDotScreenA =
        typeof Cesium.Cartesian2 === 'function'
          ? new Cesium.Cartesian2()
          : { x: 0, y: 0 };
      const olivPickupDotScreenB =
        typeof Cesium.Cartesian2 === 'function'
          ? new Cesium.Cartesian2()
          : { x: 0, y: 0 };
      const olivOriginPillWorldPos =
        typeof Cesium.Cartesian3 === 'function'
          ? new Cesium.Cartesian3()
          : { x: 0, y: 0, z: 0 };
      const olivTakeoffPillWorldPos =
        typeof Cesium.Cartesian3 === 'function'
          ? new Cesium.Cartesian3()
          : { x: 0, y: 0, z: 0 };
      const olivOriginPillScreenScratch =
        typeof Cesium.Cartesian2 === 'function'
          ? new Cesium.Cartesian2()
          : { x: 0, y: 0 };
      const olivDepLabelOffsetScratch =
        typeof Cesium.Cartesian2 === 'function'
          ? new Cesium.Cartesian2(0, -18)
          : { x: 0, y: -18 };
      const olivTakeoffLabelOffsetScratch =
        typeof Cesium.Cartesian2 === 'function'
          ? new Cesium.Cartesian2(18, -22)
          : { x: 18, y: -22 };
      const OLIV_TOP_HUD_DEP_MIN_Y_PX = 104;
      const OLIV_TOP_HUD_TOAST_MAX_Y_PX = 235;
      const OLIV_TOP_HUD_TOAST_MAX_X_PX = 320;
      const OLIV_PILL_EDGE_MARGIN_PX = 12;
      let olivOriginPillActive = false;
      let olivOriginPillLabel = '';
      let olivOriginPillWidthPx = 68;
      let olivOriginPillHeightPx = 22;
      let olivDepPinEntity = null;
      let olivDepHorizonOccluded = false;
      let olivDepTopHudClamped = false;
      let olivDepHorizontallyClamped = false;
      let olivPickupDotEntity = null;
      let olivPickupDotActive = false;
      let olivPickupDotGroundDistM = Number.POSITIVE_INFINITY;
      let olivPickupDotHidden = false;
      let olivTakeoffPinEntity = null;
      let olivTakeoffPillActive = false;
      let olivTakeoffPillLabel = '';
      let olivTakeoffPillWidthPx = 82;
      let olivTakeoffPillHeightPx = 22;
      let olivTakeoffPillOffX = 18;
      let olivTakeoffPillOffY = -22;
      const olivActiveTrailHeadRef = { aircraft: null, vessel: null };
      const olivAltBandIndex = (altM) => {
        const a = Number.isFinite(altM) ? altM : 0;
        if (a < 500) return 0;
        if (a < 1500) return 1;
        if (a <= 3000) return 2;
        return 3;
      };
      // Zero-allocation analytical WGS84 ellipsoid ray-horizon occlusion gate
      const olivIsWgs84EllipsoidOccluded = (camEcef, ptEcef) => {
        if (!camEcef || !ptEcef) return false;
        const cx = camEcef.x * OLIV_INV_WGS84_A;
        const cy = camEcef.y * OLIV_INV_WGS84_A;
        const cz = camEcef.z * OLIV_INV_WGS84_B;
        const px = ptEcef.x * OLIV_INV_WGS84_A;
        const py = ptEcef.y * OLIV_INV_WGS84_A;
        const pz = ptEcef.z * OLIV_INV_WGS84_B;
        if (
          !Number.isFinite(cx) ||
          !Number.isFinite(cy) ||
          !Number.isFinite(cz) ||
          !Number.isFinite(px) ||
          !Number.isFinite(py) ||
          !Number.isFinite(pz)
        ) {
          return false;
        }
        const cSq = cx * cx + cy * cy + cz * cz;
        const pSq = px * px + py * py + pz * pz;
        const cDotP = cx * px + cy * py + cz * pz;
        if (cSq <= 1.0) return cDotP < 1.0;
        if (cDotP >= 1.0) return false;
        const vx = px - cx;
        const vy = py - cy;
        const vz = pz - cz;
        const vSq = vx * vx + vy * vy + vz * vz;
        if (vSq <= 1e-18) return false;
        const t = -(cx * vx + cy * vy + cz * vz) / vSq;
        if (t <= 0) return false;
        if (t >= 1) return pSq < 1.0 - 1e-9;
        const mx = cx + t * vx;
        const my = cy + t * vy;
        const mz = cz + t * vz;
        return mx * mx + my * my + mz * mz < 1.0 - 1e-9;
      };
      // Stage 3.1 Gate 1C — Closed-Form 0.9995 WGS84 Globe-Silhouette Ray Clipping
      // (QFA941 / CSN3052 / RCH1802): requires Delta >= 0 && B < 0 && (-B - sqrt(Delta))/(2A) >= 1.0
      // so elevated (> 1,200 m) arc & trail vertices neither bleed through Earth nor float in starry sky.
      const olivIsVertexVisibleOnWgs84Silhouette = (camEcef, ptEcef) => {
        if (!camEcef || !ptEcef) return true;
        const cx = camEcef.x * OLIV_INV_WGS84_SIL_A;
        const cy = camEcef.y * OLIV_INV_WGS84_SIL_A;
        const cz = camEcef.z * OLIV_INV_WGS84_SIL_B;
        const px = ptEcef.x * OLIV_INV_WGS84_SIL_A;
        const py = ptEcef.y * OLIV_INV_WGS84_SIL_A;
        const pz = ptEcef.z * OLIV_INV_WGS84_SIL_B;
        if (
          !Number.isFinite(cx) ||
          !Number.isFinite(cy) ||
          !Number.isFinite(cz) ||
          !Number.isFinite(px) ||
          !Number.isFinite(py) ||
          !Number.isFinite(pz)
        ) {
          return true;
        }
        const dx = px - cx;
        const dy = py - cy;
        const dz = pz - cz;
        const A = dx * dx + dy * dy + dz * dz;
        if (A <= 1e-18) return true;
        const B = 2 * (cx * dx + cy * dy + cz * dz);
        const C0 = cx * cx + cy * cy + cz * cz - 1;
        const delta = B * B - 4 * A * C0;
        if (delta < 0 || B >= 0) return false;
        const t1 = (-B - Math.sqrt(delta)) / (2 * A);
        return t1 >= 1.0;
      };
      // Zero-allocation surface-subpoint + closed-form silhouette check for elevated origin arcs
      const olivIsSurfaceSubpointVisible = (camPos, surfPt, useOccluder, elevPt = null, altM = 0) => {
        if (!camPos || !surfPt) return true;
        if (olivIsWgs84EllipsoidOccluded(camPos, surfPt)) return false;
        const dot =
          surfPt.x * camPos.x + surfPt.y * camPos.y + surfPt.z * camPos.z;
        const pSq =
          surfPt.x * surfPt.x + surfPt.y * surfPt.y + surfPt.z * surfPt.z;
        if (!(dot > pSq)) return false;
        if (useOccluder && olivOriginArcOccluder) {
          if (!olivOriginArcOccluder.isPointVisible(surfPt)) return false;
        }
        if (elevPt && altM > OLIV_SILHOUETTE_MIN_ALT_M) {
          return olivIsVertexVisibleOnWgs84Silhouette(camPos, elevPt);
        }
        return true;
      };
      const olivUpdateOriginArcHorizonClip = (camOverride = null) => {
        if (!olivOriginArcMeta.active || olivOriginArcMeta.totalCount < 2) {
          olivOriginArcVisiblePositions.length = 0;
          olivOriginArcMeta.visibleCount = 0;
          olivOriginArcMeta.clippedCount = 0;
          olivOriginArcMeta.limbClipped = false;
          return { visibleCount: 0, clippedCount: 0, limbClipped: false };
        }
        const total = olivOriginArcMeta.totalCount;
        const camPos =
          camOverride || viewer?.camera?.positionWC || viewer?.camera?.position;
        if (!camPos || !Number.isFinite(camPos.x)) {
          for (let i = 0; i < total; i += 1) {
            olivOriginArcVisiblePositions[i] = olivOriginArcScratch[i];
          }
          olivOriginArcVisiblePositions.length = total;
          olivOriginArcMeta.visibleCount = total;
          olivOriginArcMeta.clippedCount = 0;
          olivOriginArcMeta.limbClipped = false;
          return { visibleCount: total, clippedCount: 0, limbClipped: false };
        }
        const useOccluder =
          typeof Cesium.EllipsoidalOccluder === 'function' &&
          Boolean(Cesium.Ellipsoid?.WGS84);
        if (useOccluder) {
          if (!olivOriginArcOccluder) {
            olivOriginArcOccluder = new Cesium.EllipsoidalOccluder(
              Cesium.Ellipsoid.WGS84,
              camPos,
            );
          } else {
            olivOriginArcOccluder.cameraPosition = camPos;
          }
        }
        const endVis = olivIsSurfaceSubpointVisible(
          camPos,
          olivOriginArcSurfaceScratch[total - 1],
          useOccluder,
          olivOriginArcScratch[total - 1],
          olivOriginArcAlts[total - 1],
        );
        const startVis = olivIsSurfaceSubpointVisible(
          camPos,
          olivOriginArcSurfaceScratch[0],
          useOccluder,
          olivOriginArcScratch[0],
          olivOriginArcAlts[0],
        );
        let firstVis = -1;
        let lastVis = -1;
        if (endVis) {
          lastVis = total - 1;
          firstVis = total - 1;
          for (let i = total - 2; i >= 0; i -= 1) {
            if (
              olivIsSurfaceSubpointVisible(
                camPos,
                olivOriginArcSurfaceScratch[i],
                useOccluder,
                olivOriginArcScratch[i],
                olivOriginArcAlts[i],
              )
            ) {
              firstVis = i;
            } else {
              break;
            }
          }
        } else if (startVis) {
          firstVis = 0;
          lastVis = 0;
          for (let i = 1; i < total; i += 1) {
            if (
              olivIsSurfaceSubpointVisible(
                camPos,
                olivOriginArcSurfaceScratch[i],
                useOccluder,
                olivOriginArcScratch[i],
                olivOriginArcAlts[i],
              )
            ) {
              lastVis = i;
            } else {
              break;
            }
          }
        } else {
          for (let i = 0; i < total; i += 1) {
            if (
              olivIsSurfaceSubpointVisible(
                camPos,
                olivOriginArcSurfaceScratch[i],
                useOccluder,
                olivOriginArcScratch[i],
                olivOriginArcAlts[i],
              )
            ) {
              if (firstVis === -1) firstVis = i;
              lastVis = i;
            } else if (firstVis !== -1) {
              break;
            }
          }
        }

        let outLen = 0;
        let limbClipped = false;
        if (firstVis === -1 || lastVis === -1) {
          olivOriginArcVisiblePositions.length = 0;
          olivOriginArcMeta.visibleCount = 0;
          olivOriginArcMeta.clippedCount = total;
          olivOriginArcMeta.limbClipped = true;
        } else {
          if (firstVis > 0 && typeof Cesium.Cartesian3?.fromDegrees === 'function') {
            const hIdx = firstVis - 1;
            const vIdx = firstVis;
            const dLon = olivShortestDeltaLon(
              olivOriginArcLons[hIdx],
              olivOriginArcLons[vIdx],
            );
            let lo = 0;
            let hi = 1;
            for (let iter = 0; iter < 6; iter += 1) {
              const mid = (lo + hi) * 0.5;
              const latM =
                olivOriginArcLats[hIdx] +
                (olivOriginArcLats[vIdx] - olivOriginArcLats[hIdx]) * mid;
              const lonM = olivWrapLon180(olivOriginArcLons[hIdx] + dLon * mid);
              const altM =
                olivOriginArcAlts[hIdx] +
                (olivOriginArcAlts[vIdx] - olivOriginArcAlts[hIdx]) * mid;
              Cesium.Cartesian3.fromDegrees(lonM, latM, 0, undefined, olivOriginArcTestSurf);
              Cesium.Cartesian3.fromDegrees(lonM, latM, altM, undefined, olivOriginArcTestElev);
              if (
                olivIsSurfaceSubpointVisible(
                  camPos,
                  olivOriginArcTestSurf,
                  useOccluder,
                  olivOriginArcTestElev,
                  altM,
                )
              ) {
                hi = mid;
              } else {
                lo = mid;
              }
            }
            const limbLat =
              olivOriginArcLats[hIdx] +
              (olivOriginArcLats[vIdx] - olivOriginArcLats[hIdx]) * hi;
            const limbLon = olivWrapLon180(olivOriginArcLons[hIdx] + dLon * hi);
            const limbAlt =
              olivOriginArcAlts[hIdx] +
              (olivOriginArcAlts[vIdx] - olivOriginArcAlts[hIdx]) * hi;
            Cesium.Cartesian3.fromDegrees(
              limbLon,
              limbLat,
              limbAlt,
              undefined,
              olivOriginArcLimbPt,
            );
            olivOriginArcVisiblePositions[outLen] = olivOriginArcLimbPt;
            outLen += 1;
            limbClipped = true;
          }
          for (let i = firstVis; i <= lastVis; i += 1) {
            olivOriginArcVisiblePositions[outLen] = olivOriginArcScratch[i];
            outLen += 1;
          }
          if (
            lastVis < total - 1 &&
            !limbClipped &&
            typeof Cesium.Cartesian3?.fromDegrees === 'function'
          ) {
            const vIdx = lastVis;
            const hIdx = lastVis + 1;
            const dLon = olivShortestDeltaLon(
              olivOriginArcLons[vIdx],
              olivOriginArcLons[hIdx],
            );
            let lo = 0;
            let hi = 1;
            for (let iter = 0; iter < 6; iter += 1) {
              const mid = (lo + hi) * 0.5;
              const latM =
                olivOriginArcLats[vIdx] +
                (olivOriginArcLats[hIdx] - olivOriginArcLats[vIdx]) * mid;
              const lonM = olivWrapLon180(olivOriginArcLons[vIdx] + dLon * mid);
              const altM =
                olivOriginArcAlts[vIdx] +
                (olivOriginArcAlts[hIdx] - olivOriginArcAlts[vIdx]) * mid;
              Cesium.Cartesian3.fromDegrees(lonM, latM, 0, undefined, olivOriginArcTestSurf);
              Cesium.Cartesian3.fromDegrees(lonM, latM, altM, undefined, olivOriginArcTestElev);
              if (
                olivIsSurfaceSubpointVisible(
                  camPos,
                  olivOriginArcTestSurf,
                  useOccluder,
                  olivOriginArcTestElev,
                  altM,
                )
              ) {
                lo = mid;
              } else {
                hi = mid;
              }
            }
            const limbLat =
              olivOriginArcLats[vIdx] +
              (olivOriginArcLats[hIdx] - olivOriginArcLats[vIdx]) * lo;
            const limbLon = olivWrapLon180(olivOriginArcLons[vIdx] + dLon * lo);
            const limbAlt =
              olivOriginArcAlts[vIdx] +
              (olivOriginArcAlts[hIdx] - olivOriginArcAlts[vIdx]) * lo;
            Cesium.Cartesian3.fromDegrees(
              limbLon,
              limbLat,
              limbAlt,
              undefined,
              olivOriginArcLimbPt,
            );
            olivOriginArcVisiblePositions[outLen] = olivOriginArcLimbPt;
            outLen += 1;
            limbClipped = true;
          }
          olivOriginArcVisiblePositions.length = outLen >= 2 ? outLen : 0;
          olivOriginArcMeta.visibleCount = olivOriginArcVisiblePositions.length;
          olivOriginArcMeta.clippedCount = Math.max(
            0,
            total - (lastVis - firstVis + 1),
          );
          olivOriginArcMeta.limbClipped =
            limbClipped || olivOriginArcMeta.clippedCount > 0;
        }
        const ent =
          olivOriginArcMeta.entityId &&
          viewer?.entities?.getById?.(olivOriginArcMeta.entityId);
        if (ent) {
          const shouldShow = olivOriginArcVisiblePositions.length >= 2;
          if (ent.show !== shouldShow) ent.show = shouldShow;
          if (
            typeof Cesium.CallbackProperty !== 'function' &&
            ent.polyline &&
            shouldShow
          ) {
            ent.polyline.positions = olivOriginArcVisiblePositions;
          }
        }
        const st = olivCraftBackfillState.aircraft;
        if (st) {
          st.originArcVisibleVertexCount = olivOriginArcMeta.visibleCount;
          st.originArcClippedVertexCount = olivOriginArcMeta.clippedCount;
          st.originArcLimbClipped = olivOriginArcMeta.limbClipped;
        }
        return {
          visibleCount: olivOriginArcMeta.visibleCount,
          clippedCount: olivOriginArcMeta.clippedCount,
          limbClipped: olivOriginArcMeta.limbClipped,
        };
      };
      // Stage 3.1 Gate 1C: Clip distant high-altitude (> 1,200 m) aircraft trail band
      // vertices against the 0.9995 WGS84 globe silhouette on camera move so cruise trails
      // never float in starry sky above the horizon limb (QFA941 / CSN3052 / RCH1802).
      const olivUpdateAircraftTrailSilhouetteClip = (camOverride = null) => {
        if (!olivAircraftBandRecords.length) return 0;
        const camPos =
          camOverride || viewer?.camera?.positionWC || viewer?.camera?.position;
        if (!camPos || !Number.isFinite(camPos.x)) return 0;
        let totalClipped = 0;
        for (let r = 0; r < olivAircraftBandRecords.length; r += 1) {
          const rec = olivAircraftBandRecords[r];
          if (!rec || !rec.entity || !Array.isArray(rec.fullPositions)) continue;
          const full = rec.fullPositions;
          const alts = rec.fullAlts;
          const vis = rec.visiblePositions;
          let outLen = 0;
          let clippedHere = 0;
          for (let i = 0; i < full.length; i += 1) {
            const p = full[i];
            const altM = alts[i] || 0;
            const ok =
              altM > OLIV_SILHOUETTE_MIN_ALT_M
                ? olivIsVertexVisibleOnWgs84Silhouette(camPos, p)
                : !olivIsWgs84EllipsoidOccluded(camPos, p);
            if (ok) {
              vis[outLen] = p;
              outLen += 1;
            } else {
              clippedHere += 1;
            }
          }
          vis.length = outLen >= 2 ? outLen : 0;
          totalClipped += clippedHere;
          const shouldShow = vis.length >= 2;
          if (rec.entity.show !== shouldShow) rec.entity.show = shouldShow;
          if (
            typeof Cesium.CallbackProperty !== 'function' &&
            rec.entity.polyline &&
            shouldShow
          ) {
            rec.entity.polyline.positions = vis;
          }
        }
        const st = olivCraftBackfillState.aircraft;
        if (st) {
          st.trailSilhouetteClippedVertexCount = totalClipped;
        }
        return totalClipped;
      };
      const OLIV_VESSEL_WAKE_MIN_CLEARANCE_M = 3.5;
      const OLIV_VESSEL_WAKE_WATERLINE_OFFSET_M = 1.5;
      const OLIV_VESSEL_COG_LEADER_MAX_M = 1800;
      const olivVesselSegmentRecords = [];
      let olivVesselWakePrimitive = null;
      let olivVesselWakePrimitiveHash = '';
      const olivDestroyVesselWakePrimitive = () => {
        if (olivVesselWakePrimitive) {
          try {
            viewer.scene?.primitives?.remove?.(olivVesselWakePrimitive);
          } catch {
            /* ignore */
          }
          try {
            if (!olivVesselWakePrimitive.isDestroyed?.()) {
              olivVesselWakePrimitive.destroy?.();
            }
          } catch {
            /* ignore */
          }
          olivVesselWakePrimitive = null;
        }
        olivVesselWakePrimitiveHash = '';
      };
      const olivCanBuildVesselWakePrimitive = () =>
        Boolean(
          viewer?.scene?.primitives &&
            typeof viewer.scene.primitives.add === 'function' &&
            typeof Cesium.Primitive === 'function' &&
            typeof Cesium.GeometryInstance === 'function' &&
            typeof Cesium.PolylineGeometry === 'function' &&
            typeof Cesium.PolylineColorAppearance === 'function' &&
            typeof Cesium.ColorGeometryInstanceAttribute?.fromColor === 'function',
        );
      // Dirty-hash-cached front-hemisphere maritime wake Primitive with
      // renderState: { depthTest: { enabled: false }, depthMask: false } so
      // Photorealistic 3D water tiles NEVER swallow top-down wakes (ICS TENACIOUS)
      // while 0.9995 horizon clipping blocks far-side bleed. 0 allocs when unchanged.
      const olivRebuildVesselWakePrimitive = () => {
        if (!olivCanBuildVesselWakePrimitive()) return false;
        let hashAcc = String(olivVesselSegmentRecords.length);
        let validRecCount = 0;
        for (let r = 0; r < olivVesselSegmentRecords.length; r += 1) {
          const rec = olivVesselSegmentRecords[r];
          const vis = rec?.visiblePositions;
          const vLen = Array.isArray(vis) ? vis.length : 0;
          if (vLen < 2) continue;
          validRecCount += 1;
          const p0 = vis[0];
          const pm = vis[vLen >> 1];
          const p1 = vis[vLen - 1];
          hashAcc +=
            '|' +
            rec.kind +
            ':' +
            vLen +
            ':' +
            Math.round(p0.x) +
            ',' +
            Math.round(p0.y) +
            ',' +
            Math.round(p0.z) +
            ':' +
            Math.round(pm.x) +
            ',' +
            Math.round(pm.y) +
            ':' +
            Math.round(p1.x) +
            ',' +
            Math.round(p1.y) +
            ',' +
            Math.round(p1.z);
        }
        if (validRecCount === 0) {
          olivDestroyVesselWakePrimitive();
          return true;
        }
        if (olivVesselWakePrimitive && hashAcc === olivVesselWakePrimitiveHash) {
          return true;
        }
        olivDestroyVesselWakePrimitive();
        const instances = [];
        for (let r = 0; r < olivVesselSegmentRecords.length; r += 1) {
          const rec = olivVesselSegmentRecords[r];
          const vis = rec?.visiblePositions;
          if (!Array.isArray(vis) || vis.length < 2) continue;
          const isEst = rec.kind === 'ESTIMATED_CHANNEL';
          const isDim = rec.kind === 'PRE_REVERSAL_DIM';
          if (!isEst && !isDim) {
            const underCol = olivCssColor('#334155', 0.46);
            if (underCol) {
              instances.push(
                new Cesium.GeometryInstance({
                  id: 'oliv-wake-prim-under-' + r,
                  geometry: new Cesium.PolylineGeometry({
                    positions: vis.slice(),
                    width: 5.6,
                    vertexFormat: Cesium.PolylineColorAppearance.VERTEX_FORMAT,
                    ...(Cesium.ArcType?.GEODESIC !== undefined
                      ? { arcType: Cesium.ArcType.GEODESIC }
                      : {}),
                  }),
                  attributes: {
                    color: Cesium.ColorGeometryInstanceAttribute.fromColor(underCol),
                  },
                }),
              );
            }
          }
          const mainCol = isDim
            ? olivCssColor('#94A3B8', 0.24)
            : olivCssColor(
                isEst ? '#38BDF8' : rec.trailHex || '#22D3EE',
                isEst ? 0.84 : 1.0,
              );
          if (mainCol) {
            instances.push(
              new Cesium.GeometryInstance({
                id: 'oliv-wake-prim-main-' + r,
                geometry: new Cesium.PolylineGeometry({
                  positions: vis.slice(),
                  width: isDim ? 1.8 : isEst ? 2.4 : 2.8,
                  vertexFormat: Cesium.PolylineColorAppearance.VERTEX_FORMAT,
                  ...(Cesium.ArcType?.GEODESIC !== undefined
                    ? { arcType: Cesium.ArcType.GEODESIC }
                    : {}),
                }),
                attributes: {
                  color: Cesium.ColorGeometryInstanceAttribute.fromColor(mainCol),
                },
              }),
            );
          }
        }
        if (instances.length === 0) return false;
        try {
          olivVesselWakePrimitive = new Cesium.Primitive({
            geometryInstances: instances,
            appearance: new Cesium.PolylineColorAppearance({
              flat: true,
              renderState: {
                depthTest: { enabled: false },
                depthMask: false,
              },
            }),
            asynchronous: false,
            releaseGeometryInstances: true,
          });
          viewer.scene.primitives.add(olivVesselWakePrimitive);
          olivVesselWakePrimitiveHash = hashAcc;
          return true;
        } catch {
          olivDestroyVesselWakePrimitive();
          return false;
        }
      };
      // Phase 3B.3 (1A): Closed-form 0.9995 WGS84 globe-horizon ray clipping for
      // maritime wakes so depthTest-disabled primitives / translucent depthFailMaterial
      // clear coastal 3D tiles without EVER allowing far-side wakes to bleed through Earth.
      const olivIsVesselWakeVertexVisible = (camPos, ptEcef) => {
        if (!camPos || !ptEcef || !Number.isFinite(camPos.x)) return true;
        if (olivIsWgs84EllipsoidOccluded(camPos, ptEcef)) return false;
        const cx = camPos.x * OLIV_INV_WGS84_SIL_A;
        const cy = camPos.y * OLIV_INV_WGS84_SIL_A;
        const cz = camPos.z * OLIV_INV_WGS84_SIL_B;
        const px = ptEcef.x * OLIV_INV_WGS84_SIL_A;
        const py = ptEcef.y * OLIV_INV_WGS84_SIL_A;
        const pz = ptEcef.z * OLIV_INV_WGS84_SIL_B;
        const dx = px - cx;
        const dy = py - cy;
        const dz = pz - cz;
        const A = dx * dx + dy * dy + dz * dz;
        if (A <= 1e-18) return true;
        const B = 2 * (cx * dx + cy * dy + cz * dz);
        const C0 = cx * cx + cy * cy + cz * cz - 1;
        const delta = B * B - 4 * A * C0;
        if (delta >= 0 && B < 0) {
          const t1 = (-B - Math.sqrt(delta)) / (2 * A);
          if (t1 > 0 && t1 < 1.0) return false;
        }
        return true;
      };
      const olivUpdateVesselWakeHorizonClip = (camOverride = null) => {
        if (!olivVesselSegmentRecords.length) return 0;
        const camPos =
          camOverride || viewer?.camera?.positionWC || viewer?.camera?.position;
        let totalClipped = 0;
        for (let r = 0; r < olivVesselSegmentRecords.length; r += 1) {
          const rec = olivVesselSegmentRecords[r];
          if (!rec || !Array.isArray(rec.fullPositions)) continue;
          const full = rec.fullPositions;
          const vis = rec.visiblePositions;
          let outLen = 0;
          let clippedHere = 0;
          for (let i = 0; i < full.length; i += 1) {
            const p = full[i];
            if (!camPos || !Number.isFinite(camPos.x) || olivIsVesselWakeVertexVisible(camPos, p)) {
              vis[outLen] = p;
              outLen += 1;
            } else {
              clippedHere += 1;
            }
          }
          vis.length = outLen >= 2 ? outLen : 0;
          totalClipped += clippedHere;
        }
        const primActive = olivRebuildVesselWakePrimitive();
        for (let r = 0; r < olivVesselSegmentRecords.length; r += 1) {
          const rec = olivVesselSegmentRecords[r];
          if (!rec) continue;
          const vis = rec.visiblePositions;
          const shouldShowEntity = !primActive && vis.length >= 2;
          if (rec.entity && rec.entity.show !== shouldShowEntity) {
            rec.entity.show = shouldShowEntity;
          }
          if (rec.underwakeEntity && rec.underwakeEntity.show !== shouldShowEntity) {
            rec.underwakeEntity.show = shouldShowEntity;
          }
          if (typeof Cesium.CallbackProperty !== 'function' && shouldShowEntity) {
            if (rec.entity?.polyline) rec.entity.polyline.positions = vis;
            if (rec.underwakeEntity?.polyline) {
              rec.underwakeEntity.polyline.positions = vis;
            }
          }
        }
        const st = olivCraftBackfillState.vessel;
        if (st) {
          st.wakeHorizonClippedVertexCount = totalClipped;
          st.wakeRenderMode = primActive
            ? 'primitive_depth_test_disabled'
            : 'entity_fallback';
          st.wakeDepthTestEnabled = !primActive;
        }
        return totalClipped;
      };
      const olivGetViewportWidthPx = () => {
        const cw = viewer?.scene?.canvas?.clientWidth || viewer?.canvas?.clientWidth;
        if (Number.isFinite(cw) && cw > 0) return cw;
        const iw = globalThis.innerWidth;
        return Number.isFinite(iw) && iw > 0 ? iw : 1440;
      };
      const olivHasActiveTopLeftToast = () => {
        if (typeof document === 'undefined') return false;
        const toast = document.querySelector?.(
          '#global-loading-status:not([hidden]), #cctv-sync-chip:not([hidden]), [data-oliv-sync-toast="true"]:not([hidden]), .loading-status:not([hidden]), .status-toast:not([hidden])',
        );
        if (!toast) return false;
        const rect = toast.getBoundingClientRect?.();
        if (!rect || rect.width <= 0 || rect.height <= 0) return false;
        const st = globalThis.getComputedStyle?.(toast);
        return !st || (st.display !== 'none' && st.visibility !== 'hidden' && Number(st.opacity) > 0.05);
      };
      const olivUpdateDepHorizonVisibility = (camOverride = null) => {
        if (!olivOriginPillActive || !olivDepPinEntity) {
          olivDepHorizonOccluded = false;
          olivDepTopHudClamped = false;
          olivDepHorizontallyClamped = false;
          return false;
        }
        const camPos =
          camOverride || viewer?.camera?.positionWC || viewer?.camera?.position;
        const occluded = camPos
          ? olivIsWgs84EllipsoidOccluded(camPos, olivOriginPillWorldPos)
          : false;
        let topHudClamped = false;
        let horizClamped = false;
        if (!occluded && !camOverride) {
          const projector =
            viewer?.scene &&
            (Cesium.SceneTransforms?.worldToWindowCoordinates ||
              Cesium.SceneTransforms?.wgs84ToWindowCoordinates);
          if (typeof projector === 'function') {
            try {
              const scr = projector(
                viewer.scene,
                olivOriginPillWorldPos,
                olivOriginPillScreenScratch,
              );
              if (scr && Number.isFinite(scr.x) && Number.isFinite(scr.y)) {
                const toastActive = olivHasActiveTopLeftToast();
                if (
                  scr.y < OLIV_TOP_HUD_DEP_MIN_Y_PX ||
                  (toastActive &&
                    scr.y < OLIV_TOP_HUD_TOAST_MAX_Y_PX &&
                    scr.x < OLIV_TOP_HUD_TOAST_MAX_X_PX)
                ) {
                  topHudClamped = true;
                } else {
                  const vpW = olivGetViewportWidthPx();
                  const halfW = Math.ceil(olivOriginPillWidthPx * 0.5);
                  const minX = Math.ceil(halfW + OLIV_PILL_EDGE_MARGIN_PX);
                  const maxX = Math.max(minX, vpW - minX);
                  const clampedX = Math.max(minX, Math.min(maxX, scr.x));
                  const adjX = clampedX - scr.x;
                  horizClamped = Math.abs(adjX) > 0.5;
                  if (olivDepPinEntity.label) {
                    olivDepLabelOffsetScratch.x = adjX;
                    olivDepLabelOffsetScratch.y = -18;
                    olivDepPinEntity.label.pixelOffset = olivDepLabelOffsetScratch;
                  }
                }
              }
            } catch {
              /* ignore screen projection failure */
            }
          }
        }
        olivDepHorizonOccluded = occluded;
        olivDepTopHudClamped = topHudClamped;
        olivDepHorizontallyClamped = horizClamped;
        const shouldShow = !occluded && !topHudClamped;
        if (olivDepPinEntity.show !== shouldShow) {
          olivDepPinEntity.show = shouldShow;
        }
        const st = olivCraftBackfillState.aircraft;
        if (st) {
          st.depMarkerHorizonOccluded = occluded;
          st.depMarkerTopHudClamped = topHudClamped;
          st.depMarkerHorizontallyClamped = horizClamped;
          st.isDepMarkerVisible = shouldShow;
        }
        return occluded || topHudClamped;
      };
      // Zero-allocation < 18px / < 2.5km intermediate pickup-dot auto-hide (VOZ684 fix)
      const olivUpdatePickupDotVisibility = () => {
        if (!olivPickupDotActive || !olivPickupDotEntity) {
          olivPickupDotHidden = false;
          return false;
        }
        let hide = olivPickupDotGroundDistM < OLIV_PICKUP_DOT_HIDE_M;
        if (!hide) {
          const airRef = olivActiveTrailHeadRef.aircraft;
          const projector =
            viewer?.scene &&
            (Cesium.SceneTransforms?.worldToWindowCoordinates ||
              Cesium.SceneTransforms?.wgs84ToWindowCoordinates);
          if (
            airRef &&
            Number.isFinite(airRef.lastX) &&
            Number.isFinite(airRef.lastY) &&
            Number.isFinite(airRef.lastZ) &&
            typeof projector === 'function'
          ) {
            try {
              olivLiveMeshScratch.x = airRef.lastX;
              olivLiveMeshScratch.y = airRef.lastY;
              olivLiveMeshScratch.z = airRef.lastZ;
              const sA = projector(
                viewer.scene,
                olivPickupDotWorldPos,
                olivPickupDotScreenA,
              );
              const sB = projector(
                viewer.scene,
                olivLiveMeshScratch,
                olivPickupDotScreenB,
              );
              if (
                sA &&
                sB &&
                Number.isFinite(sA.x) &&
                Number.isFinite(sA.y) &&
                Number.isFinite(sB.x) &&
                Number.isFinite(sB.y)
              ) {
                const dx = sA.x - sB.x;
                const dy = sA.y - sB.y;
                if (dx * dx + dy * dy < OLIV_PICKUP_DOT_HIDE_PX * OLIV_PICKUP_DOT_HIDE_PX) {
                  hide = true;
                }
              }
            } catch {
              /* ignore screen projection failure */
            }
          }
        }
        olivPickupDotHidden = hide;
        const shouldShow = !hide;
        if (olivPickupDotEntity.show !== shouldShow) {
          olivPickupDotEntity.show = shouldShow;
        }
        const st = olivCraftBackfillState.aircraft;
        if (st) {
          st.pickupDotHidden = hide;
          st.hasPickupDot = shouldShow;
        }
        return hide;
      };
      // Pre-allocate 4 live-tail polyline primitives ONCE at initialization (0 per-frame allocs).
      const olivEnsureLiveTailBandEntities = () => {
        if (!viewer?.entities) return false;
        let ready = true;
        for (let b = 0; b < 4; b += 1) {
          const bid = OLIV_LIVE_TAIL_BAND_IDS[b];
          let ent = olivLiveTailBandEntities[b] || viewer.entities.getById?.(bid) || null;
          if (!ent) {
            const bandIndex = b;
            const posProp =
              typeof Cesium.CallbackProperty === 'function'
                ? new Cesium.CallbackProperty(
                    () => olivLiveTailBandVisible[bandIndex],
                    false,
                  )
                : olivLiveTailBandVisible[bandIndex];
            ent = viewer.entities.add({
              id: bid,
              name: \`Flight Transponder Trail [live-tail-band-\${bandIndex}]\`,
              show: false,
              polyline: {
                positions: posProp,
                width: 2.8,
                material: olivCssColor(OLIV_ALT_BAND_COLORS[bandIndex], 0.94),
                clampToGround: false,
                ...(Cesium.ArcType?.GEODESIC !== undefined
                  ? { arcType: Cesium.ArcType.GEODESIC }
                  : {}),
              },
            });
          }
          olivLiveTailBandEntities[b] = ent;
          if (!ent) ready = false;
        }
        return ready;
      };
      const olivHideLiveTailBandEntities = () => {
        for (let b = 0; b < 4; b += 1) {
          olivLiveTailBandCounts[b] = 0;
          olivLiveTailBandVisible[b].length = 0;
          const ent = olivLiveTailBandEntities[b];
          if (ent && ent.show !== false) ent.show = false;
        }
      };
      const olivAppendLiveTailBandVert = (bandIdx, x, y, z) => {
        const cnt = olivLiveTailBandCounts[bandIdx];
        if (cnt >= OLIV_LIVE_TAIL_MAX_BAND_VERTS) return;
        const vis = olivLiveTailBandVisible[bandIdx];
        if (cnt > 0) {
          const prev = vis[cnt - 1];
          const dx = x - prev.x;
          const dy = y - prev.y;
          const dz = z - prev.z;
          if (dx * dx + dy * dy + dz * dz < 1e-6) return;
        }
        const slot = olivLiveTailBandBuffers[bandIdx][cnt];
        slot.x = x;
        slot.y = y;
        slot.z = z;
        vis[cnt] = slot;
        olivLiveTailBandCounts[bandIdx] = cnt + 1;
      };
      // Zero-allocation 8-vertex anti-cusp Hermite live tail evaluator + 4-band baroAltM
      // splitter (8PO mountain descent fix): mutates olivLiveTailPositions[0..7] AND
      // splits into the 4 pre-allocated live-tail band buffers strictly by baroAltM
      // across 500 / 1,500 / 3,000 m with ZERO heap allocations per frame.
      const olivFillHermiteLiveTailInPlace = (
        ref,
        mx,
        my,
        mz,
        courseDeg,
        liveBaroAltM = NaN,
      ) => {
        const positions = ref.positions;
        const ax = olivLiveTailAnchorEcef.x;
        const ay = olivLiveTailAnchorEcef.y;
        const az = olivLiveTailAnchorEcef.z;
        const rx = mx - ax;
        const ry = my - ay;
        const rz = mz - az;
        const dxE =
          rx * olivLiveTailEast.x +
          ry * olivLiveTailEast.y +
          rz * olivLiveTailEast.z;
        const dyN =
          rx * olivLiveTailNorth.x +
          ry * olivLiveTailNorth.y +
          rz * olivLiveTailNorth.z;
        const dzU =
          rx * olivLiveTailUp.x +
          ry * olivLiveTailUp.y +
          rz * olivLiveTailUp.z;
        const chordDist = Math.hypot(dxE, dyN);
        const chordBrgRad = chordDist > 1e-3 ? Math.atan2(dxE, dyN) : 0;
        const maxDeflRad = 1.1344640137963142; // 65 deg in radians
        let d0Rad = Number.isFinite(ref.anchorBearingRad)
          ? ref.anchorBearingRad - chordBrgRad
          : 0;
        while (d0Rad > Math.PI) d0Rad -= Math.PI * 2;
        while (d0Rad < -Math.PI) d0Rad += Math.PI * 2;
        if (d0Rad > maxDeflRad) d0Rad = maxDeflRad;
        else if (d0Rad < -maxDeflRad) d0Rad = -maxDeflRad;

        const d0DegAbs = Math.abs(d0Rad) * 57.29577951308232;
        const anchorDtSec = Number.isFinite(ref.anchorDtSec)
          ? ref.anchorDtSec
          : Number.isFinite(ref.anchorTimeSec) && ref.anchorTimeSec > 0
            ? Math.max(0, Date.now() * 0.001 - ref.anchorTimeSec)
            : 0;
        const isStraightOrGentleCruise = d0DegAbs < 18 || anchorDtSec > 25;

        let d1Rad = 0;
        const effCourse = Number.isFinite(courseDeg) ? courseDeg : ref.liveTrackDeg;
        if (!isStraightOrGentleCruise && Number.isFinite(effCourse)) {
          const exitBrgRad =
            (((effCourse % 360) + 360) % 360) * 0.017453292519943295;
          d1Rad = exitBrgRad - chordBrgRad;
          while (d1Rad > Math.PI) d1Rad -= Math.PI * 2;
          while (d1Rad < -Math.PI) d1Rad += Math.PI * 2;
          if (d1Rad > maxDeflRad) d1Rad = maxDeflRad;
          else if (d1Rad < -maxDeflRad) d1Rad = -maxDeflRad;
        }

        const b0Rad = chordBrgRad + d0Rad;
        const b1Rad = chordBrgRad + d1Rad;
        const mag0 = 0.35 * chordDist * Math.cos(Math.abs(d0Rad) * 0.5);
        const mag1 = 0.35 * chordDist * Math.cos(Math.abs(d1Rad) * 0.5);
        const t0E = Math.sin(b0Rad) * mag0;
        const t0N = Math.cos(b0Rad) * mag0;
        const t1E = Math.sin(b1Rad) * mag1;
        const t1N = Math.cos(b1Rad) * mag1;

        const startBaroM = Number.isFinite(ref.anchorBaroAltM)
          ? Math.max(0, ref.anchorBaroAltM)
          : 0;
        const endBaroM = Number.isFinite(liveBaroAltM)
          ? Math.max(0, liveBaroAltM)
          : Number.isFinite(ref.liveBaroAltM)
            ? Math.max(0, ref.liveBaroAltM)
            : startBaroM;
        ref.liveBaroAltM = endBaroM;
        const dBaroTotal = endBaroM - startBaroM;

        const p0 = positions[0];
        p0.x = ax;
        p0.y = ay;
        p0.z = az;
        olivLiveTailBaroScratch[0] = startBaroM;
        const lastIdx = OLIV_LIVE_TAIL_VERTS - 1;
        for (let k = 1; k < lastIdx; k += 1) {
          const u = k / lastIdx;
          const u2 = u * u;
          const u3 = u2 * u;
          const h10 = u3 - 2 * u2 + u;
          const h01 = -2 * u3 + 3 * u2;
          const h11 = u3 - u2;
          const e = h10 * t0E + h01 * dxE + h11 * t1E;
          const n = h10 * t0N + h01 * dyN + h11 * t1N;
          const up = h01 * dzU;
          const slot = positions[k];
          slot.x =
            ax +
            e * olivLiveTailEast.x +
            n * olivLiveTailNorth.x +
            up * olivLiveTailUp.x;
          slot.y =
            ay +
            e * olivLiveTailEast.y +
            n * olivLiveTailNorth.y +
            up * olivLiveTailUp.y;
          slot.z =
            az +
            e * olivLiveTailEast.z +
            n * olivLiveTailNorth.z +
            up * olivLiveTailUp.z;
          olivLiveTailBaroScratch[k] = startBaroM + dBaroTotal * h01;
        }
        const pLast = positions[lastIdx];
        pLast.x = mx;
        pLast.y = my;
        pLast.z = mz;
        olivLiveTailBaroScratch[lastIdx] = endBaroM;

        // Split the 8-vertex Hermite tail strictly by baroAltM across 500 / 1,500 / 3,000 m
        // into the 4 pre-allocated live-tail band slots (0 heap allocations).
        olivLiveTailBandCounts[0] = 0;
        olivLiveTailBandCounts[1] = 0;
        olivLiveTailBandCounts[2] = 0;
        olivLiveTailBandCounts[3] = 0;
        for (let k = 1; k <= lastIdx; k += 1) {
          const prevP = positions[k - 1];
          const nextP = positions[k];
          const bPrev = olivLiveTailBaroScratch[k - 1];
          const bNext = olivLiveTailBaroScratch[k];
          const dBaro = bNext - bPrev;
          let cx = prevP.x;
          let cy = prevP.y;
          let cz = prevP.z;
          let cb = bPrev;
          if (Math.abs(dBaro) > 1e-6) {
            if (dBaro > 0) {
              for (let t = 0; t < OLIV_ALT_BAND_THRESHOLDS.length; t += 1) {
                const th = OLIV_ALT_BAND_THRESHOLDS[t];
                if (bPrev < th && th < bNext) {
                  const frac = Math.max(0, Math.min(1, (th - bPrev) / dBaro));
                  const sx = prevP.x + (nextP.x - prevP.x) * frac;
                  const sy = prevP.y + (nextP.y - prevP.y) * frac;
                  const sz = prevP.z + (nextP.z - prevP.z) * frac;
                  const segBand = olivAltBandIndex((cb + th) * 0.5);
                  olivAppendLiveTailBandVert(segBand, cx, cy, cz);
                  olivAppendLiveTailBandVert(segBand, sx, sy, sz);
                  cx = sx;
                  cy = sy;
                  cz = sz;
                  cb = th;
                }
              }
            } else {
              for (let t = OLIV_ALT_BAND_THRESHOLDS.length - 1; t >= 0; t -= 1) {
                const th = OLIV_ALT_BAND_THRESHOLDS[t];
                if (bNext < th && th < bPrev) {
                  const frac = Math.max(0, Math.min(1, (th - bPrev) / dBaro));
                  const sx = prevP.x + (nextP.x - prevP.x) * frac;
                  const sy = prevP.y + (nextP.y - prevP.y) * frac;
                  const sz = prevP.z + (nextP.z - prevP.z) * frac;
                  const segBand = olivAltBandIndex((cb + th) * 0.5);
                  olivAppendLiveTailBandVert(segBand, cx, cy, cz);
                  olivAppendLiveTailBandVert(segBand, sx, sy, sz);
                  cx = sx;
                  cy = sy;
                  cz = sz;
                  cb = th;
                }
              }
            }
          }
          const tailBand = olivAltBandIndex((cb + bNext) * 0.5);
          olivAppendLiveTailBandVert(tailBand, cx, cy, cz);
          olivAppendLiveTailBandVert(tailBand, nextP.x, nextP.y, nextP.z);
        }

        let activeBandsMask = 0;
        for (let b = 0; b < 4; b += 1) {
          const cnt = olivLiveTailBandCounts[b];
          const shouldShow = cnt >= 2;
          olivLiveTailBandVisible[b].length = shouldShow ? cnt : 0;
          if (shouldShow) activeBandsMask |= 1 << b;
          const ent = olivLiveTailBandEntities[b];
          if (ent) {
            if (ent.show !== shouldShow) ent.show = shouldShow;
            if (!ref.dynamicProperty && shouldShow && ent.polyline) {
              ent.polyline.positions = olivLiveTailBandVisible[b];
            }
          }
        }
        ref.activeBandsMask = activeBandsMask;
      };
      const olivSyncOriginPillOcclusionRect = () => {
        const projector =
          viewer?.scene &&
          (Cesium.SceneTransforms?.worldToWindowCoordinates ||
            Cesium.SceneTransforms?.wgs84ToWindowCoordinates);
        let syncedAny = false;
        const depOccluded = olivUpdateDepHorizonVisibility();
        if (!olivOriginPillActive || depOccluded || typeof projector !== 'function') {
          globalThis.__OLIV_CLEAR_ORIGIN_PILL_RECT__?.();
        } else {
          try {
            const out = projector(
              viewer.scene,
              olivOriginPillWorldPos,
              olivOriginPillScreenScratch,
            );
            if (
              !out ||
              !Number.isFinite(out.x) ||
              !Number.isFinite(out.y) ||
              out.y < OLIV_TOP_HUD_DEP_MIN_Y_PX
            ) {
              if (out && Number.isFinite(out.y) && out.y < OLIV_TOP_HUD_DEP_MIN_Y_PX) {
                olivDepTopHudClamped = true;
                if (olivDepPinEntity && olivDepPinEntity.show !== false) {
                  olivDepPinEntity.show = false;
                }
                const st = olivCraftBackfillState.aircraft;
                if (st) {
                  st.depMarkerTopHudClamped = true;
                  st.isDepMarkerVisible = false;
                }
              }
              globalThis.__OLIV_CLEAR_ORIGIN_PILL_RECT__?.();
            } else {
              // Cover BOTH the airport dot at (out.x, out.y) AND the offset DEP pill with +14px padding
              const pillLeft = out.x - olivOriginPillWidthPx * 0.5;
              const pillTop = out.y - 18 - olivOriginPillHeightPx * 0.5;
              const combinedBottom = Math.max(
                pillTop + olivOriginPillHeightPx,
                out.y + 5,
              );
              globalThis.__OLIV_SET_ORIGIN_PILL_RECT__?.(
                pillLeft,
                pillTop,
                olivOriginPillWidthPx,
                combinedBottom - pillTop,
                olivOriginPillLabel,
                14,
              );
              syncedAny = true;
            }
          } catch {
            globalThis.__OLIV_CLEAR_ORIGIN_PILL_RECT__?.();
          }
        }
        if (!olivTakeoffPillActive || typeof projector !== 'function') {
          globalThis.__OLIV_CLEAR_CUSTOM_TRAIL_PILL_RECT__?.(1);
        } else {
          try {
            const camPos2 =
              viewer?.camera?.positionWC || viewer?.camera?.position;
            const takeoffOccluded = camPos2
              ? olivIsWgs84EllipsoidOccluded(camPos2, olivTakeoffPillWorldPos)
              : false;
            const out2 = takeoffOccluded
              ? null
              : projector(
                  viewer.scene,
                  olivTakeoffPillWorldPos,
                  olivOriginPillScreenScratch,
                );
            const toastActive2 = olivHasActiveTopLeftToast();
            const takeoffTopBlocked =
              !out2 ||
              !Number.isFinite(out2.x) ||
              !Number.isFinite(out2.y) ||
              out2.y < OLIV_TOP_HUD_DEP_MIN_Y_PX ||
              (toastActive2 &&
                out2.y < OLIV_TOP_HUD_TOAST_MAX_Y_PX &&
                out2.x < OLIV_TOP_HUD_TOAST_MAX_X_PX);
            if (takeoffOccluded || takeoffTopBlocked) {
              if (olivTakeoffPinEntity && olivTakeoffPinEntity.show !== false) {
                olivTakeoffPinEntity.show = false;
              }
              globalThis.__OLIV_CLEAR_CUSTOM_TRAIL_PILL_RECT__?.(1);
            } else {
              if (olivTakeoffPinEntity && olivTakeoffPinEntity.show !== true) {
                olivTakeoffPinEntity.show = true;
              }
              const vpW2 = olivGetViewportWidthPx();
              const halfW2 = Math.ceil(olivTakeoffPillWidthPx * 0.5);
              const minX2 = Math.ceil(halfW2 + OLIV_PILL_EDGE_MARGIN_PX);
              const maxX2 = Math.max(minX2, vpW2 - minX2);
              const rawCenterX2 = out2.x + olivTakeoffPillOffX;
              const clampedCenterX2 = Math.max(minX2, Math.min(maxX2, rawCenterX2));
              const effOffX2 = clampedCenterX2 - out2.x;
              if (olivTakeoffPinEntity?.label) {
                olivTakeoffLabelOffsetScratch.x = effOffX2;
                olivTakeoffLabelOffsetScratch.y = olivTakeoffPillOffY;
                olivTakeoffPinEntity.label.pixelOffset =
                  olivTakeoffLabelOffsetScratch;
              }
              // Cover BOTH the TAKEOFF/DEP dot and the clamped offset pill with +14px padding
              const pillLeft2 = clampedCenterX2 - olivTakeoffPillWidthPx * 0.5;
              const pillTop2 =
                out2.y + olivTakeoffPillOffY - olivTakeoffPillHeightPx * 0.5;
              const minLeft2 = Math.min(pillLeft2, out2.x - 5);
              const minTop2 = Math.min(pillTop2, out2.y - 5);
              const maxRight2 = Math.max(
                pillLeft2 + olivTakeoffPillWidthPx,
                out2.x + 5,
              );
              const maxBottom2 = Math.max(
                pillTop2 + olivTakeoffPillHeightPx,
                out2.y + 5,
              );
              globalThis.__OLIV_SET_CUSTOM_TRAIL_PILL_RECT__?.(
                1,
                minLeft2,
                minTop2,
                maxRight2 - minLeft2,
                maxBottom2 - minTop2,
                olivTakeoffPillLabel,
                14,
              );
              syncedAny = true;
            }
          } catch {
            globalThis.__OLIV_CLEAR_CUSTOM_TRAIL_PILL_RECT__?.(1);
          }
        }
        return syncedAny;
      };
      globalThis.__OLIV_SYNC_ORIGIN_PILL_RECT__ = olivSyncOriginPillOcclusionRect;
      const olivAircraftBandEntityIds = new Set();
      const olivVesselSegmentEntityIds = new Set();
      const olivH3VaultEntityIds = new Set();
      const olivH3VaultRecords = new Map();
      const olivH3VaultNodeEntities = [];
      const olivH3LabelScratch2d =
        typeof Cesium.Cartesian2 === 'function' ? new Cesium.Cartesian2() : { x: 0, y: 0 };
      const olivH3PlacedBoxes = new Float64Array(256 * 4);
      let olivLastH3DeclutterMs = 0;
      let olivLastH3DeclutterResult = { shown: 0, hidden: 0 };
      const olivLiveClockWorldScratch =
        typeof Cesium.Cartesian3 === 'function' ? new Cesium.Cartesian3() : { x: 0, y: 0, z: 0 };
      const olivLiveClockScreenScratch =
        typeof Cesium.Cartesian2 === 'function' ? new Cesium.Cartesian2() : { x: 0, y: 0 };
      globalThis.__OLIV_IS_IN_LIVE_CLOCK_ZONE__ = (lat, lon) => {
        if (!olivBridge.isReady() || !viewer?.scene) return false;
        const toWin =
          Cesium.SceneTransforms?.worldToWindowCoordinates ||
          Cesium.SceneTransforms?.wgs84ToWindowCoordinates;
        if (typeof toWin !== 'function' || typeof Cesium.Cartesian3?.fromDegrees !== 'function') {
          return false;
        }
        try {
          const wp = Cesium.Cartesian3.fromDegrees(
            lon,
            lat,
            0,
            undefined,
            olivLiveClockWorldScratch,
          );
          const sp = toWin(viewer.scene, wp, olivLiveClockScreenScratch);
          if (!sp || !Number.isFinite(sp.x) || !Number.isFinite(sp.y)) return false;
          const canvasEl = viewer.scene?.canvas || viewer.canvas;
          const vw = Number(canvasEl?.clientWidth) || Number(globalThis.innerWidth) || 1440;
          const vh = Number(canvasEl?.clientHeight) || Number(globalThis.innerHeight) || 900;
          return (
            sp.x >= vw * 0.5 - 124 &&
            sp.x <= vw * 0.5 + 124 &&
            sp.y >= vh - 112 &&
            sp.y <= vh
          );
        } catch {
          return false;
        }
      };
      globalThis.__OLIV_IS_IN_TOP_LEFT_SEARCH_ZONE__ = (lat, lon) => {
        if (!olivBridge.isReady() || !viewer?.scene) return false;
        const toWin =
          Cesium.SceneTransforms?.worldToWindowCoordinates ||
          Cesium.SceneTransforms?.wgs84ToWindowCoordinates;
        if (typeof toWin !== 'function' || typeof Cesium.Cartesian3?.fromDegrees !== 'function') {
          return false;
        }
        try {
          const wp = Cesium.Cartesian3.fromDegrees(
            lon,
            lat,
            0,
            undefined,
            olivLiveClockWorldScratch,
          );
          const sp = toWin(viewer.scene, wp, olivLiveClockScreenScratch);
          if (!sp || !Number.isFinite(sp.x) || !Number.isFinite(sp.y)) return false;
          return sp.x >= 0 && sp.x < 358 && sp.y >= 0 && sp.y < 138;
        } catch {
          return false;
        }
      };
      const olivLivingWorldGroups = new Map();
      const olivRfSpectrumGroups = new Map();
      const olivWeatherImageryLayers = new Map();
      const olivWeatherMetarEntityIds = new Set();
      const olivWeatherHazardEntityIds = new Set();
      const olivWeatherMetarRecords = [];
      const olivRfLabelRecords = [];
      const olivLwLabelRecords = [];
      const olivWsprArcRecords = [];
      let olivWeatherPrimitivesListener = null;
      let olivWeatherPostRenderListener = null;
      const olivDrapedWeatherTilesets = new WeakSet();
      const olivPhase3b4EntityMeta = new Map();
      const olivInspectPoints = new Map();
      const olivInspectPolylines = new Map();
      const olivInspectPolygons = new Map();
      let olivInspectorBracketEntity = null;
      let olivLastWeatherAltitudeState = {
        camAltAGL: 500_000,
        stockSatelliteOn: false,
        cloudAlpha: 0.78,
        radarAlpha: 0.7,
      };
      const olivMoveEndListeners = new Set();

      const olivSmoothstep = (e0, e1, x) => {
        if (e1 <= e0) return x >= e1 ? 1 : 0;
        const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
        return t * t * (3 - 2 * t);
      };

      const olivClearInspectGroup = (groupName) => {
        if (!groupName) {
          olivInspectPoints.clear();
          olivInspectPolylines.clear();
          olivInspectPolygons.clear();
          return;
        }
        const g = String(groupName);
        for (const [k, v] of olivInspectPoints) {
          if (v.group === g) olivInspectPoints.delete(k);
        }
        for (const [k, v] of olivInspectPolylines) {
          if (v.group === g) olivInspectPolylines.delete(k);
        }
        for (const [k, v] of olivInspectPolygons) {
          if (v.group === g) olivInspectPolygons.delete(k);
        }
      };

      const olivClearEntityMetaSet = (idSet) => {
        if (!idSet) return;
        for (const eid of idSet) {
          olivPhase3b4EntityMeta.delete(eid);
        }
      };

      const olivSampleSurfaceHeightM = (lat, lon) => {
        if (
          typeof viewer?.scene?.sampleHeight === 'function' &&
          typeof Cesium.Cartographic?.fromDegrees === 'function'
        ) {
          try {
            const c = Cesium.Cartographic.fromDegrees(
              lon,
              lat,
              0,
              olivOntologyHorizonCartoScratch,
            );
            const sh = viewer.scene.sampleHeight(c);
            if (Number.isFinite(sh) && sh > -120 && sh < 9000) {
              return Math.max(0, sh);
            }
          } catch {
            /* fallback to verified groundElevM */
          }
        }
        return 0;
      };

      const olivBuildGeodesicCirclePositions = (lat, lon, radiusM, altM, steps = 72) => {
        const pts = [];
        const R = 6371008.8;
        const angDist = Math.max(100, Number(radiusM) || 400_000) / R;
        const lat1 = (lat * Math.PI) / 180;
        const lon1 = (lon * Math.PI) / 180;
        const sinLat1 = Math.sin(lat1);
        const cosLat1 = Math.cos(lat1);
        const sinAd = Math.sin(angDist);
        const cosAd = Math.cos(angDist);
        const ringLatLon = [];
        for (let s = 0; s <= steps; s += 1) {
          const brg = (s / steps) * Math.PI * 2;
          const sinLat2 = sinLat1 * cosAd + cosLat1 * sinAd * Math.cos(brg);
          const lat2 = Math.asin(Math.max(-1, Math.min(1, sinLat2)));
          const lon2 =
            lon1 +
            Math.atan2(
              Math.sin(brg) * sinAd * cosLat1,
              cosAd - sinLat1 * sinLat2,
            );
          const dLat = (lat2 * 180) / Math.PI;
          const dLon = olivWrapLon180((lon2 * 180) / Math.PI);
          pts.push(Cesium.Cartesian3.fromDegrees(dLon, dLat, altM));
          if (s < steps) ringLatLon.push([dLon, dLat]);
        }
        return { positions: pts, ringLatLon };
      };

      const olivBuildCanvasPillProps = ({
        text,
        dotColor = null,
        borderColor = 'rgba(0, 229, 255, 0.48)',
        textColor = '#F8FAFC',
        bgColor = 'rgba(6, 10, 18, 0.92)',
        fontSize = 10.5,
        pixelOffsetY = -15,
        maxSlantM = null,
        foreground = false,
        depthTest = false,
      }) => {
        const cleanText = String(text || '').trim();
        if (!cleanText) return null;
        const atlas = globalThis.__OLIV_PILL_ATLAS__;
        const sprite = atlas?.getPillSprite?.({
          text: cleanText,
          dotColor,
          borderColor,
          textColor,
          bgColor,
          fontSize,
          scale: 2,
        });
        if (sprite && sprite.image) {
          return {
            isPillBillboard: true,
            width: sprite.width,
            height: sprite.height,
            billboard: {
              image: sprite.image,
              width: sprite.width,
              height: sprite.height,
              horizontalOrigin: Cesium.HorizontalOrigin?.CENTER,
              verticalOrigin: Cesium.VerticalOrigin?.BOTTOM,
              pixelOffset:
                typeof Cesium.Cartesian2 === 'function'
                  ? new Cesium.Cartesian2(0, pixelOffsetY)
                  : undefined,
              ...(foreground ? { eyeOffset: olivEyeOffset(-60) } : {}),
              ...(maxSlantM && typeof Cesium.DistanceDisplayCondition === 'function'
                ? { distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, maxSlantM) }
                : {}),
              ...(depthTest
                ? {}
                : { disableDepthTestDistance: Number.POSITIVE_INFINITY }),
            },
          };
        }
        return {
          isPillBillboard: false,
          width: Math.max(48, Math.ceil(cleanText.length * 6.5 + 16)),
          height: 20,
          label: {
            text: cleanText,
            font: '700 10px ui-monospace, monospace',
            fillColor: olivCssColor(textColor || '#F8FAFC', 0.98),
            outlineColor: olivCssColor('#050A0F', 0.96),
            outlineWidth: 2,
            showBackground: true,
            backgroundColor: olivCssColor('#060A12', 0.9),
            backgroundPadding:
              typeof Cesium.Cartesian2 === 'function'
                ? new Cesium.Cartesian2(6, 3)
                : undefined,
            style: Cesium.LabelStyle?.FILL_AND_OUTLINE,
            pixelOffset:
              typeof Cesium.Cartesian2 === 'function'
                ? new Cesium.Cartesian2(0, pixelOffsetY)
                : undefined,
            ...(foreground ? { eyeOffset: olivEyeOffset(-60) } : {}),
            ...(maxSlantM && typeof Cesium.DistanceDisplayCondition === 'function'
              ? { distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, maxSlantM) }
              : {}),
            ...(depthTest
              ? {}
              : { disableDepthTestDistance: Number.POSITIVE_INFINITY }),
          },
        };
      };

      const olivPointToSegmentDistPx = (px, py, x1, y1, x2, y2) => {
        const dx = x2 - x1;
        const dy = y2 - y1;
        const lenSq = dx * dx + dy * dy;
        if (lenSq <= 1e-6) return Math.hypot(px - x1, py - y1);
        const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
        return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
      };

      const olivPointInPolygonLatLon = (lat, lon, ring) => {
        if (!Array.isArray(ring) || ring.length < 3) return false;
        let inside = false;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const pi = ring[i];
          const pj = ring[j];
          const xi = Number(Array.isArray(pi) ? pi[0] : pi?.lon);
          const yi = Number(Array.isArray(pi) ? pi[1] : pi?.lat);
          const xj = Number(Array.isArray(pj) ? pj[0] : pj?.lon);
          const yj = Number(Array.isArray(pj) ? pj[1] : pj?.lat);
          if (
            !Number.isFinite(xi) ||
            !Number.isFinite(yi) ||
            !Number.isFinite(xj) ||
            !Number.isFinite(yj)
          ) {
            continue;
          }
          const intersects =
            yi > lat !== yj > lat &&
            lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
          if (intersects) inside = !inside;
        }
        return inside;
      };

      const olivIsStockSatelliteOn = () => {
        const dm = globalThis.__OLIV_DATA_MANAGER__;
        if (dm && typeof dm.isEnabled === 'function') {
          try {
            if (
              dm.isEnabled('weather-satellite') ||
              dm.isEnabled('satellite-clouds') ||
              dm.isEnabled('clouds')
            ) {
              return true;
            }
          } catch {
            /* ignore */
          }
        }
        return false;
      };

      const olivComputeCamAltAglM = () => {
        const pos = viewer?.camera?.positionCartographic;
        const rawH = Number(pos?.height);
        if (!Number.isFinite(rawH)) return 500_000;
        let groundM = 0;
        if (
          rawH < 120_000 &&
          Number.isFinite(pos?.latitude) &&
          Number.isFinite(pos?.longitude)
        ) {
          groundM = olivSampleSurfaceHeightM(
            Cesium.Math.toDegrees(pos.latitude),
            Cesium.Math.toDegrees(pos.longitude),
          );
        }
        return Math.max(0, rawH - groundM);
      };

      const olivComputeWeatherSlotAlpha = (cfg, camAltAGL, stockSatOn) => {
        const isCloud = Boolean(
          cfg?.isCloudLayer ||
            cfg?.cloudAlphaShade ||
            cfg?.layerKey === 'global-ir' ||
            cfg?.layerKey === 'viirs-truecolor',
        );
        const base = Number.isFinite(Number(cfg?.alpha))
          ? Math.max(0.05, Math.min(1, Number(cfg.alpha)))
          : isCloud
            ? 0.78
            : 0.7;
        if (isCloud) {
          const effBase = base * (stockSatOn ? 0.5 : 1.0);
          return effBase * olivSmoothstep(10_000, 65_000, camAltAGL);
        }
        return base * (0.28 + 0.72 * olivSmoothstep(500, 8_000, camAltAGL));
      };

      const olivUpdateWeatherAltitudeFade = () => {
        if (olivWeatherImageryLayers.size === 0) return olivLastWeatherAltitudeState;
        const camAltAGL = olivComputeCamAltAglM();
        const stockSatOn = olivIsStockSatelliteOn();
        let cloudAlphaOut = 0;
        let radarAlphaOut = 0;
        let changed = false;
        for (const rec of olivWeatherImageryLayers.values()) {
          if (!rec?.config || !Array.isArray(rec.entries)) continue;
          const nextAlpha = olivComputeWeatherSlotAlpha(
            rec.config,
            camAltAGL,
            stockSatOn,
          );
          const isCloud = Boolean(
            rec.config.isCloudLayer ||
              rec.config.cloudAlphaShade ||
              rec.config.layerKey === 'global-ir' ||
              rec.config.layerKey === 'viirs-truecolor',
          );
          if (isCloud) cloudAlphaOut = Math.max(cloudAlphaOut, nextAlpha);
          else radarAlphaOut = Math.max(radarAlphaOut, nextAlpha);
          const shouldShow = nextAlpha > 0.004;
          for (let i = 0; i < rec.entries.length; i += 1) {
            const entry = rec.entries[i];
            if (
              !entry?.layer ||
              entry.collection?.isDestroyed?.() ||
              entry.tileset?.isDestroyed?.()
            ) {
              continue;
            }
            if (Math.abs((entry.layer.alpha ?? 1) - nextAlpha) > 0.003) {
              entry.layer.alpha = nextAlpha;
              changed = true;
            }
            if (entry.layer.show !== shouldShow) {
              entry.layer.show = shouldShow;
              changed = true;
            }
          }
        }
        olivLastWeatherAltitudeState = {
          camAltAGL: Math.round(camAltAGL),
          stockSatelliteOn: stockSatOn,
          cloudAlpha: Math.round(cloudAlphaOut * 1000) / 1000,
          radarAlpha: Math.round(radarAlphaOut * 1000) / 1000,
        };
        if (changed) olivRequestRender('oliv-weather-altitude-fade');
        return olivLastWeatherAltitudeState;
      };
      const olivOntologyEntityIds = new Set();
      const olivOntologyArcRecords = [];
      const olivOntologyNodeRecords = [];
      const olivOntologyHorizonMidScratch =
        typeof Cesium.Cartesian3 === 'function'
          ? new Cesium.Cartesian3()
          : { x: 0, y: 0, z: 0 };
      const olivOntologyHorizonCartoScratch =
        typeof Cesium.Cartographic === 'function'
          ? new Cesium.Cartographic()
          : { longitude: 0, latitude: 0, height: 0 };
      let olivOntologyGlobeStats = {
        active: false,
        arcCount: 0,
        nodeCount: 0,
        entityCount: 0,
        maxPeakAltM: 0,
        nodeElevationM: 0,
        culledNodeCount: 0,
        horizonSplitArcCount: 0,
        arcsMeta: [],
      };
      const olivComputeOntologyNodeOffsetM = (camHeightM) => {
        const h = Number.isFinite(camHeightM) && camHeightM > 0 ? camHeightM : 5000;
        return Math.max(12, Math.min(1200, h * 0.0012));
      };
      // Phase 3B.4 (1B) softens Phase 3B.3.1 Math.min(280_000, Math.max(45, d * 22))
      // to a lower-grazing mid-range profile: Math.min(190_000, Math.max(35, d * 15)).
      const olivComputeOntologyArcPeakAltM = (distKm) => {
        const d = Number.isFinite(distKm) && distKm > 0 ? distKm : 0;
        return Math.min(190_000, Math.max(35, d * 15));
      };
      const olivFindHorizonBoundaryPoint = (pVis, pOcc, camPos, out) => {
        let lo = 0;
        let hi = 1;
        const target =
          out ||
          (typeof Cesium.Cartesian3 === 'function'
            ? new Cesium.Cartesian3()
            : { x: 0, y: 0, z: 0 });
        for (let iter = 0; iter < 6; iter += 1) {
          const mid = (lo + hi) * 0.5;
          olivOntologyHorizonMidScratch.x = pVis.x + (pOcc.x - pVis.x) * mid;
          olivOntologyHorizonMidScratch.y = pVis.y + (pOcc.y - pVis.y) * mid;
          olivOntologyHorizonMidScratch.z = pVis.z + (pOcc.z - pVis.z) * mid;
          if (olivIsVesselWakeVertexVisible(olivOntologyHorizonMidScratch, camPos)) {
            lo = mid;
          } else {
            hi = mid;
          }
        }
        target.x = pVis.x + (pOcc.x - pVis.x) * lo;
        target.y = pVis.y + (pOcc.y - pVis.y) * lo;
        target.z = pVis.z + (pOcc.z - pVis.z) * lo;
        return target;
      };
      const olivUpdateOntologyHorizonCulling = () => {
        if (!olivBridge.isReady()) return { culledNodes: 0, splitArcs: 0 };
        const camPos = viewer.camera?.positionWC;
        const hasCam =
          camPos &&
          Number.isFinite(camPos.x) &&
          Number.isFinite(camPos.y) &&
          Number.isFinite(camPos.z);
        const camHeightM = viewer.camera?.positionCartographic?.height;
        const nodeOffsetM = olivComputeOntologyNodeOffsetM(camHeightM);
        let culledNodes = 0;
        for (let i = 0; i < olivOntologyNodeRecords.length; i += 1) {
          const rec = olivOntologyNodeRecords[i];
          if (!rec || !rec.entity) continue;
          const targetAltM = (Number.isFinite(rec.surfaceHeightM) ? rec.surfaceHeightM : 0) + nodeOffsetM;
          if (
            Math.abs(targetAltM - rec.lastAltM) >= 2 &&
            typeof Cesium.Cartesian3?.fromDegrees === 'function'
          ) {
            Cesium.Cartesian3.fromDegrees(
              rec.lon,
              rec.lat,
              targetAltM,
              undefined,
              rec.position,
            );
            rec.lastAltM = targetAltM;
            rec.entity.position = rec.position;
          }
          const visible = !hasCam || olivIsVesselWakeVertexVisible(rec.position, camPos);
          rec.entity.show = visible;
          if (!visible) culledNodes += 1;
        }
        let splitArcs = 0;
        for (let a = 0; a < olivOntologyArcRecords.length; a += 1) {
          const rec = olivOntologyArcRecords[a];
          if (!rec || !Array.isArray(rec.fullPositions) || rec.fullPositions.length < 2) {
            continue;
          }
          const full = rec.fullPositions;
          const vis = rec.visiblePositions;
          vis.length = 0;
          if (!hasCam) {
            for (let j = 0; j < full.length; j += 1) vis.push(full[j]);
            if (rec.entity) rec.entity.show = vis.length >= 2;
            continue;
          }
          // Split into contiguous front-hemisphere runs with exact 0.9995 horizon tangent boundary
          const runs = [];
          let currentRun = null;
          let prevVisible = false;
          let anyOccluded = false;
          for (let j = 0; j < full.length; j += 1) {
            const pt = full[j];
            const isVis = olivIsVesselWakeVertexVisible(pt, camPos);
            if (!isVis) anyOccluded = true;
            if (isVis) {
              if (!currentRun) {
                currentRun = [];
                if (j > 0 && !prevVisible) {
                  currentRun.push(
                    olivFindHorizonBoundaryPoint(pt, full[j - 1], camPos, null),
                  );
                }
              }
              currentRun.push(pt);
            } else if (currentRun) {
              currentRun.push(
                olivFindHorizonBoundaryPoint(full[j - 1], pt, camPos, null),
              );
              if (currentRun.length >= 2) runs.push(currentRun);
              currentRun = null;
            }
            prevVisible = isVis;
          }
          if (currentRun && currentRun.length >= 2) runs.push(currentRun);
          if (anyOccluded) splitArcs += 1;
          let bestRun = null;
          for (let r = 0; r < runs.length; r += 1) {
            if (!bestRun || runs[r].length > bestRun.length) {
              bestRun = runs[r];
            }
          }
          if (bestRun && bestRun.length >= 2) {
            for (let k = 0; k < bestRun.length; k += 1) vis.push(bestRun[k]);
            if (rec.entity) rec.entity.show = true;
          } else if (rec.entity) {
            rec.entity.show = false;
          }
        }
        olivOntologyGlobeStats.nodeElevationM = Math.round(nodeOffsetM * 10) / 10;
        olivOntologyGlobeStats.culledNodeCount = culledNodes;
        olivOntologyGlobeStats.horizonSplitArcCount = splitArcs;
        return { culledNodes, splitArcs, nodeOffsetM };
      };
      const olivAnomalyEntityIds = new Set();
      const olivAnomalyRecords = new Map();
      const olivStoryEntityIds = new Set();
      const olivHiddenDuplicateEntities = new Map();
      const olivHiddenDuplicatePrimitives = new Map();
      const olivStockTrailSuppressed = { aircraft: false, vessel: false };
      const olivRequestRender = (reason = 'oliv-bridge') => {
        try {
          if (typeof governorRequestRender === 'function') {
            governorRequestRender(reason);
          }
        } catch {
          /* ignore if renderGovernor is not installed */
        }
        viewer?.scene?.requestRender?.();
      };
      const olivIsStockOwnedTrailDrawSet = (did) => {
        if (typeof did !== 'string' || !did) return false;
        if (did.startsWith('transit-trail:')) return false;
        return (
          (did.length > 6 && did.charCodeAt(0) === 116 && did.startsWith('trail:')) ||
          did.startsWith('contact-trail:aircraft:') ||
          did.startsWith('contact-trail:vessel:')
        );
      };
      const olivSyncStockTrailPrimitivesVisibility = (hideFlag, clearSaved = false) => {
        const collections = [
          viewer?.scene?.primitives,
          viewer?.scene?.groundPrimitives,
        ];
        let hiddenCount = 0;
        for (let c = 0; c < collections.length; c += 1) {
          const prims = collections[c];
          const len =
            prims && typeof prims.length === 'number' ? prims.length : 0;
          for (let i = 0; i < len; i += 1) {
            const p =
              typeof prims.get === 'function' ? prims.get(i) : prims[i];
            const did = typeof p?.drawSetId === 'string' ? p.drawSetId : '';
            if (!olivIsStockOwnedTrailDrawSet(did)) {
              continue;
            }
            if (hideFlag) {
              if (!olivHiddenDuplicatePrimitives.has(p)) {
                olivHiddenDuplicatePrimitives.set(p, p.show !== false);
              }
              if (p.show !== false) p.show = false;
              hiddenCount += 1;
            } else if (clearSaved) {
              if (p.show !== false) p.show = false;
              olivHiddenDuplicatePrimitives.delete(p);
            } else if (olivHiddenDuplicatePrimitives.has(p)) {
              p.show = olivHiddenDuplicatePrimitives.get(p);
              olivHiddenDuplicatePrimitives.delete(p);
            }
          }
        }
        if (clearSaved) {
          olivHiddenDuplicatePrimitives.clear();
        }
        return hiddenCount;
      };
      const olivSuppressStockTrail = (kind, active, { forceHideOnRelease = false } = {}) => {
        const key = kind === 'vessel' ? 'vessel' : 'aircraft';
        const flag = Boolean(active);
        olivStockTrailSuppressed[key] = flag;
        const globalMap =
          globalThis.__OLIV_STOCK_TRAIL_SUPPRESSED_KINDS__ ||
          (globalThis.__OLIV_STOCK_TRAIL_SUPPRESSED_KINDS__ = {
            aircraft: false,
            vessel: false,
          });
        globalMap[key] = flag;
        globalThis.__OLIV_SET_STOCK_TRAIL_SUPPRESSED__?.(key, flag);
        globalThis.__OLIV_SET_CONTACT_TRAIL_SUPPRESSED__?.(key, flag);
        // Hide stock native trail:* scene/ground primitives (findDraw(viewer).lines({ id: 'trail:N' }))
        // so military/flight/vessel contacts NEVER draw a duplicate grey/inner line.
        const anySuppressed =
          olivStockTrailSuppressed.aircraft || olivStockTrailSuppressed.vessel;
        olivSyncStockTrailPrimitivesVisibility(
          flag || anySuppressed,
          !flag && forceHideOnRelease,
        );
        // Defensively hide any stray ground-clamped shadow / duplicate stock track entities
        // and restore their exact visibility cleanly on deselect.
        const entities = viewer?.entities?.values;
        if (Array.isArray(entities)) {
          for (let i = 0; i < entities.length; i += 1) {
            const ent = entities[i];
            const eid = typeof ent?.id === 'string' ? ent.id : '';
            if (!eid || eid.startsWith('oliv-')) continue;
            const isStockDup =
              eid.startsWith('gev-trail:') ||
              eid.includes('ground-shadow') ||
              eid.includes('trail-shadow');
            if (!isStockDup) continue;
            if (flag) {
              if (!olivHiddenDuplicateEntities.has(ent)) {
                olivHiddenDuplicateEntities.set(ent, ent.show !== false);
              }
              ent.show = false;
            } else if (olivHiddenDuplicateEntities.has(ent)) {
              ent.show = forceHideOnRelease
                ? false
                : olivHiddenDuplicateEntities.get(ent);
              olivHiddenDuplicateEntities.delete(ent);
            }
          }
        }
      };
      const olivWrapLon180 = (lon) => {
        if (!Number.isFinite(lon)) return 0;
        let v = ((lon + 180) % 360 + 360) % 360 - 180;
        if (v === -180 && lon > 0) v = 180;
        return v;
      };
      const olivShortestDeltaLon = (lonA, lonB) => {
        let d = olivWrapLon180(lonB) - olivWrapLon180(lonA);
        if (d > 180) d -= 360;
        if (d < -180) d += 360;
        return d;
      };
      const olivExtractPointBaroM = (p, fallbackAlt) => {
        if (!p) return Math.max(0, Number.isFinite(fallbackAlt) ? fallbackAlt : 0);
        if (p.onGround === true) return 0;
        if (Number.isFinite(p.baroAltM)) return Math.max(0, p.baroAltM);
        if (Number.isFinite(p.baroAltFt)) return Math.max(0, p.baroAltFt * 0.3048);
        if (Number.isFinite(p.altFt)) return Math.max(0, p.altFt * 0.3048);
        return Math.max(0, Number.isFinite(fallbackAlt) ? fallbackAlt : 0);
      };
      const olivBuild4BandAircraftSegments = (rawPoints, {
        altitudeOffsetM = 0,
        altitudeScale = 1,
        meshAltitudeM = null,
        meshBaroAltM = null,
        finalPosition = null,
      } = {}) => {
        const offset = Number.isFinite(altitudeOffsetM) ? altitudeOffsetM : 0;
        const scale =
          Number.isFinite(altitudeScale) && altitudeScale > 0
            ? altitudeScale
            : 1;
        const pts = [];
        for (let i = 0; i < rawPoints.length; i += 1) {
          const p = rawPoints[i];
          if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) continue;
          const rawAlt = Math.max(
            0,
            Number.isFinite(p.renderAltM)
              ? p.renderAltM
              : Number.isFinite(p.altMeters)
                ? p.altMeters
                : Number(p.alt) || 0,
          );
          const alreadyEllipsoidal =
            Number.isFinite(p.renderAltM) ||
            p.altDatum === 'ellipsoidal' ||
            p.source === 'rendered_icon_lock' ||
            p.source === 'live_hermite_tail';
          const renderAlt =
            p.onGround === true || alreadyEllipsoidal
              ? rawAlt
              : Math.max(0, rawAlt * scale + offset);
          const baroAlt = olivExtractPointBaroM(
            p,
            Number.isFinite(p.altMeters) ? p.altMeters : rawAlt,
          );
          pts.push({
            lat: p.lat,
            lon: olivWrapLon180(p.lon),
            alt: renderAlt,
            baroAlt,
            rawAlt: baroAlt,
          });
        }
        if (
          finalPosition &&
          Number.isFinite(finalPosition.lat) &&
          Number.isFinite(finalPosition.lon)
        ) {
          const liveRenderAlt = Math.max(
            0,
            Number.isFinite(meshAltitudeM)
              ? meshAltitudeM
              : Number.isFinite(finalPosition.renderAltM)
                ? finalPosition.renderAltM
                : Number.isFinite(finalPosition.altMeters)
                  ? finalPosition.altMeters
                  : pts.length > 0
                    ? pts[pts.length - 1].alt
                    : 0,
          );
          const liveBaroAlt = Math.max(
            0,
            Number.isFinite(meshBaroAltM)
              ? meshBaroAltM
              : olivExtractPointBaroM(
                  finalPosition,
                  Number.isFinite(finalPosition.altMeters)
                    ? finalPosition.altMeters
                    : pts.length > 0
                      ? pts[pts.length - 1].baroAlt
                      : liveRenderAlt,
                ),
          );
          const last = pts[pts.length - 1];
          if (
            last &&
            olivHaversineM(last.lat, last.lon, finalPosition.lat, finalPosition.lon) < 120
          ) {
            last.lat = finalPosition.lat;
            last.lon = olivWrapLon180(finalPosition.lon);
            last.alt = liveRenderAlt;
            last.baroAlt = liveBaroAlt;
          } else {
            pts.push({
              lat: finalPosition.lat,
              lon: olivWrapLon180(finalPosition.lon),
              alt: liveRenderAlt,
              baroAlt: liveBaroAlt,
              rawAlt: liveBaroAlt,
            });
          }
        } else if (pts.length > 0) {
          if (Number.isFinite(meshAltitudeM)) {
            pts[pts.length - 1].alt = Math.max(0, meshAltitudeM);
          }
          if (Number.isFinite(meshBaroAltM)) {
            pts[pts.length - 1].baroAlt = Math.max(0, meshBaroAltM);
          }
        }
        if (pts.length < 2) {
          return { points: pts, bands: [], insertedBoundaryCount: 0 };
        }

        // Stage 3.0.8 — Decoupled Barometric-Exact Threshold Plane Splitting (8PO mountain fix):
        // Position world Cartesian3 using renderAltM (alt), while evaluating and splitting
        // all 4 altitude color bands EXCLUSIVELY by baroAltM at 500 / 1,500 / 3,000 m,
        // linearly interpolating BOTH baroAlt and renderAlt together at every crossed plane.
        const splitPts = [pts[0]];
        let insertedBoundaryCount = 0;
        for (let i = 1; i < pts.length; i += 1) {
          const prev = pts[i - 1];
          const next = pts[i];
          const dBaro = next.baroAlt - prev.baroAlt;
          if (Math.abs(dBaro) > 1e-6) {
            const dLon = olivShortestDeltaLon(prev.lon, next.lon);
            if (dBaro > 0) {
              for (let t = 0; t < OLIV_ALT_BAND_THRESHOLDS.length; t += 1) {
                const th = OLIV_ALT_BAND_THRESHOLDS[t];
                if (prev.baroAlt < th && th < next.baroAlt) {
                  const frac = Math.max(0, Math.min(1, (th - prev.baroAlt) / dBaro));
                  splitPts.push({
                    lat: prev.lat + (next.lat - prev.lat) * frac,
                    lon: olivWrapLon180(prev.lon + dLon * frac),
                    alt: prev.alt + (next.alt - prev.alt) * frac,
                    baroAlt: th,
                    rawAlt: th,
                    isBandBoundary: true,
                  });
                  insertedBoundaryCount += 1;
                }
              }
            } else {
              for (let t = OLIV_ALT_BAND_THRESHOLDS.length - 1; t >= 0; t -= 1) {
                const th = OLIV_ALT_BAND_THRESHOLDS[t];
                if (next.baroAlt < th && th < prev.baroAlt) {
                  const frac = Math.max(0, Math.min(1, (th - prev.baroAlt) / dBaro));
                  splitPts.push({
                    lat: prev.lat + (next.lat - prev.lat) * frac,
                    lon: olivWrapLon180(prev.lon + dLon * frac),
                    alt: prev.alt + (next.alt - prev.alt) * frac,
                    baroAlt: th,
                    rawAlt: th,
                    isBandBoundary: true,
                  });
                  insertedBoundaryCount += 1;
                }
              }
            }
          }
          splitPts.push(next);
        }

        const bands = [];
        let curBand = -1;
        let curPts = [];
        for (let i = 1; i < splitPts.length; i += 1) {
          const prev = splitPts[i - 1];
          const next = splitPts[i];
          const midBaro = (prev.baroAlt + next.baroAlt) * 0.5;
          const segBand = olivAltBandIndex(midBaro);
          if (curBand === -1) {
            curBand = segBand;
            curPts = [prev, next];
          } else if (segBand === curBand) {
            curPts.push(next);
          } else {
            bands.push({
              band: curBand,
              color: OLIV_ALT_BAND_COLORS[curBand] || '#29e3ff',
              points: curPts,
            });
            curBand = segBand;
            curPts = [prev, next];
          }
        }
        if (curPts.length >= 2) {
          bands.push({
            band: curBand,
            color: OLIV_ALT_BAND_COLORS[curBand] || '#29e3ff',
            points: curPts,
          });
        }
        return { points: splitPts, bands, insertedBoundaryCount };
      };
      // Stage 3.0.8 — Geodesic-Shell Origin Arc Sampler (JST185 horizon sky-hook fix):
      // Samples great-circle arcs at <= 20 km geodesic steps (25..192 vertices) with a smooth
      // 150 km initial climb onto a constant-altitude WGS84 shell and populates both
      // elevated (olivOriginArcScratch) and sea-level surface subpoint (olivOriginArcSurfaceScratch)
      // buffers for zero-allocation EllipsoidalOccluder limb clipping.
      const olivBuildSmooth3DOriginArc = (
        fromLat,
        fromLon,
        fromAltM,
        toLat,
        toLon,
        toAltM,
        steps = null,
      ) => {
        const toRad = Math.PI / 180;
        const toDeg = 180 / Math.PI;
        const lat1 = fromLat * toRad;
        const lon1 = fromLon * toRad;
        const lat2 = toLat * toRad;
        const lon2 = toLon * toRad;
        const x1 = Math.cos(lat1) * Math.cos(lon1);
        const y1 = Math.cos(lat1) * Math.sin(lon1);
        const z1 = Math.sin(lat1);
        const x2 = Math.cos(lat2) * Math.cos(lon2);
        const y2 = Math.cos(lat2) * Math.sin(lon2);
        const z2 = Math.sin(lat2);
        const dot = Math.max(-1, Math.min(1, x1 * x2 + y1 * y2 + z1 * z2));
        const omega = Math.acos(dot);
        const sinOmega = Math.sin(omega);
        const totalDistKm = (omega * 6378137.0) / 1000;
        const startAlt = Math.max(0, Number.isFinite(fromAltM) ? fromAltM : 0);
        const endAlt = Math.max(0, Number.isFinite(toAltM) ? toAltM : 0);
        const autoSteps = Math.max(
          24,
          Math.min(
            OLIV_MAX_ORIGIN_ARC_VERTS - 1,
            Math.ceil(totalDistKm / OLIV_ORIGIN_ARC_MAX_STEP_KM),
          ),
        );
        const count =
          Number.isFinite(steps) && steps >= 24
            ? Math.min(OLIV_MAX_ORIGIN_ARC_VERTS - 1, Math.round(steps))
            : autoSteps;
        const climbKm = Math.min(OLIV_ORIGIN_ARC_CLIMB_KM, Math.max(1, totalDistKm));
        const cartesians = [];
        const altitudes = [];
        for (let i = 0; i <= count; i += 1) {
          const u = i / count;
          let latDeg;
          let lonDeg;
          if (sinOmega < 1e-6) {
            latDeg = fromLat + (toLat - fromLat) * u;
            lonDeg = fromLon + (toLon - fromLon) * u;
          } else {
            const w1 = Math.sin((1 - u) * omega) / sinOmega;
            const w2 = Math.sin(u * omega) / sinOmega;
            const x = w1 * x1 + w2 * x2;
            const y = w1 * y1 + w2 * y2;
            const z = w1 * z1 + w2 * z2;
            latDeg = Math.atan2(z, Math.sqrt(x * x + y * y)) * toDeg;
            lonDeg = Math.atan2(y, x) * toDeg;
          }
          const distKm = u * totalDistKm;
          const climbU = Math.min(1, distKm / climbKm);
          const climbFrac =
            i === 0
              ? 0
              : i === count || climbU >= 1
                ? 1
                : 1 - Math.pow(1 - climbU, 1.85);
          const altM = startAlt + (endAlt - startAlt) * climbFrac;
          olivOriginArcLats[i] = latDeg;
          olivOriginArcLons[i] = lonDeg;
          olivOriginArcAlts[i] = altM;
          const elevPt =
            typeof Cesium.Cartesian3.fromDegrees === 'function'
              ? Cesium.Cartesian3.fromDegrees(
                  lonDeg,
                  latDeg,
                  altM,
                  undefined,
                  olivOriginArcScratch[i],
                )
              : olivOriginArcScratch[i];
          if (typeof Cesium.Cartesian3.fromDegrees === 'function') {
            Cesium.Cartesian3.fromDegrees(
              lonDeg,
              latDeg,
              0,
              undefined,
              olivOriginArcSurfaceScratch[i],
            );
          }
          olivOriginArcScratch[i] = elevPt;
          altitudes.push(Math.round(altM));
          cartesians.push(elevPt);
        }
        olivOriginArcMeta.totalCount = count + 1;
        return {
          cartesians,
          altitudes,
          startAltM: startAlt,
          endAltM: endAlt,
          vertexCount: count + 1,
        };
      };
      const olivCraftBackfillState = {
        aircraft: null,
        vessel: null,
      };
      const OLIV_PIN_CATEGORY_COLORS = {
        'SA Regional': '#00E5FF',
        'Geology & Resources': '#F59E0B',
        Anomalies: '#C084FC',
        Personal: '#34D399',
        General: '#D4AF37',
      };
      const olivHaversineM = (lat1, lon1, lat2, lon2) => {
        const R = 6378137.0;
        const dLat = ((lat2 - lat1) * Math.PI) / 180;
        const dLon = ((lon2 - lon1) * Math.PI) / 180;
        const r1 = (lat1 * Math.PI) / 180;
        const r2 = (lat2 * Math.PI) / 180;
        const a =
          Math.sin(dLat / 2) * Math.sin(dLat / 2) +
          Math.cos(r1) * Math.cos(r2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
        return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
      };
      const olivOffsetDeg = (latDeg, lonDeg, bearingDeg, distMeters) => {
        const R = 6378137.0;
        const ad = distMeters / R;
        const br = (bearingDeg * Math.PI) / 180;
        const lat1 = (latDeg * Math.PI) / 180;
        const lon1 = (lonDeg * Math.PI) / 180;
        const sinLat1 = Math.sin(lat1);
        const cosLat1 = Math.cos(lat1);
        const sinAd = Math.sin(ad);
        const cosAd = Math.cos(ad);
        const lat2 = Math.asin(sinLat1 * cosAd + cosLat1 * sinAd * Math.cos(br));
        const lon2 =
          lon1 +
          Math.atan2(
            Math.sin(br) * sinAd * cosLat1,
            cosAd - sinLat1 * Math.sin(lat2),
          );
        return {
          lat: (lat2 * 180) / Math.PI,
          lon: (((lon2 * 180) / Math.PI + 540) % 360) - 180,
        };
      };
      const olivCssColor = (hex, alpha = 1) => {
        const base = Cesium.Color.fromCssColorString(hex);
        return typeof alpha === 'number' && alpha < 1 && typeof base?.withAlpha === 'function'
          ? base.withAlpha(alpha)
          : base;
      };
      const olivEyeOffset = (z) =>
        typeof Cesium.Cartesian3 === 'function'
          ? new Cesium.Cartesian3(0, 0, z)
          : { x: 0, y: 0, z };
      const olivScaleByDistance = (near, nearVal, far, farVal) =>
        typeof Cesium.NearFarScalar === 'function'
          ? new Cesium.NearFarScalar(near, nearVal, far, farVal)
          : undefined;
      const olivDistanceCondition = (near, far) =>
        typeof Cesium.DistanceDisplayCondition === 'function'
          ? new Cesium.DistanceDisplayCondition(near, far)
          : undefined;
      const olivCircularMeanLon = (lons) => {
        let sx = 0;
        let sy = 0;
        for (let i = 0; i < lons.length; i += 1) {
          const rad = (lons[i] * Math.PI) / 180;
          sx += Math.cos(rad);
          sy += Math.sin(rad);
        }
        return (Math.atan2(sy, sx) * 180) / Math.PI;
      };
      const olivLonGapDeg = (lonA, lonB) => {
        const raw = Math.abs(lonA - lonB);
        return Math.min(raw, Math.abs(360 - raw));
      };
      const olivEvaluateCsepCellVisibility = ({
        cameraLat,
        cameraLon,
        cameraHeightM,
        cameraCartesian = null,
        cellLat,
        cellLon,
        cellCartesian = null,
      } = {}) => {
        if (
          !Number.isFinite(cameraLat) ||
          !Number.isFinite(cameraLon) ||
          !Number.isFinite(cameraHeightM) ||
          !Number.isFinite(cellLat) ||
          !Number.isFinite(cellLon)
        ) {
          return { visible: true, reason: 'unknown-camera', surfaceDistM: 0 };
        }
        const surfaceDistM = olivHaversineM(cameraLat, cameraLon, cellLat, cellLon);
        // Low-altitude distance fade: whenever camera altitude < 400 km, hide
        // distant > 2,500 km stress cells so far-side Indonesian/Pacific trenches
        // never float across tilted local views.
        if (
          cameraHeightM < OLIV_CSEP_LOW_ALT_M &&
          surfaceDistM > OLIV_CSEP_LOW_ALT_MAX_DIST_M
        ) {
          return {
            visible: false,
            reason: 'low-alt-distance-fade',
            surfaceDistM,
          };
        }
        const camC =
          cameraCartesian ||
          Cesium.Cartesian3.fromDegrees(
            cameraLon,
            cameraLat,
            Math.max(1, cameraHeightM),
            undefined,
            olivHorizonCamScratch,
          );
        const ptC =
          cellCartesian ||
          Cesium.Cartesian3.fromDegrees(
            cellLon,
            cellLat,
            0,
            undefined,
            olivHorizonPtScratch,
          );
        // Exact surface-normal horizon dot-product test (zero allocation):
        // point is above Earth's geometric horizon iff p · c > |p|^2.
        const dot = ptC.x * camC.x + ptC.y * camC.y + ptC.z * camC.z;
        const pSq = ptC.x * ptC.x + ptC.y * ptC.y + ptC.z * ptC.z;
        if (!(dot > pSq)) {
          return {
            visible: false,
            reason: 'horizon-occluded',
            surfaceDistM,
          };
        }
        // Authoritative Cesium EllipsoidalOccluder check when available.
        if (
          typeof Cesium.EllipsoidalOccluder === 'function' &&
          Cesium.Ellipsoid?.WGS84
        ) {
          if (!olivHorizonOccluder) {
            olivHorizonOccluder = new Cesium.EllipsoidalOccluder(
              Cesium.Ellipsoid.WGS84,
              camC,
            );
          } else {
            olivHorizonOccluder.cameraPosition = camC;
          }
          if (!olivHorizonOccluder.isPointVisible(ptC)) {
            return {
              visible: false,
              reason: 'ellipsoidal-occluded',
              surfaceDistM,
            };
          }
        }
        return { visible: true, reason: 'visible', surfaceDistM };
      };
      const olivUpdateChronosHorizonCulling = () => {
        if (!olivChronosCullItems.length) {
          olivChronosOverlayStats.visibleEntities = 0;
          olivChronosOverlayStats.culledEntities = 0;
          return { visible: 0, culled: 0 };
        }
        const carto = viewer?.camera?.positionCartographic;
        const camPos = viewer?.camera?.positionWC || viewer?.camera?.position;
        if (!carto || !camPos || !Number.isFinite(carto.height)) {
          return {
            visible: olivChronosCullItems.length,
            culled: 0,
          };
        }
        const camLat = Cesium.Math.toDegrees(carto.latitude);
        const camLon = Cesium.Math.toDegrees(carto.longitude);
        const camHeightM = Math.max(1, carto.height);
        const useOccluder =
          typeof Cesium.EllipsoidalOccluder === 'function' &&
          Boolean(Cesium.Ellipsoid?.WGS84);
        if (useOccluder) {
          if (!olivHorizonOccluder) {
            olivHorizonOccluder = new Cesium.EllipsoidalOccluder(
              Cesium.Ellipsoid.WGS84,
              camPos,
            );
          } else {
            olivHorizonOccluder.cameraPosition = camPos;
          }
        }
        let visibleCount = 0;
        let culledCount = 0;
        for (let i = 0; i < olivChronosCullItems.length; i += 1) {
          const item = olivChronosCullItems[i];
          if (!item || !item.entity) continue;
          let show = true;
          if (camHeightM < OLIV_CSEP_LOW_ALT_M) {
            const distM = olivHaversineM(camLat, camLon, item.lat, item.lon);
            if (distM > OLIV_CSEP_LOW_ALT_MAX_DIST_M) show = false;
          }
          if (show && item.cartesian) {
            const pt = item.cartesian;
            const dot =
              pt.x * camPos.x + pt.y * camPos.y + pt.z * camPos.z;
            const pSq = pt.x * pt.x + pt.y * pt.y + pt.z * pt.z;
            if (!(dot > pSq)) {
              show = false;
            } else if (
              useOccluder &&
              !olivHorizonOccluder.isPointVisible(pt)
            ) {
              show = false;
            }
          }
          item.entity.show = show;
          if (show) visibleCount += 1;
          else culledCount += 1;
        }
        olivChronosOverlayStats.visibleEntities = visibleCount;
        olivChronosOverlayStats.culledEntities = culledCount;
        return { visible: visibleCount, culled: culledCount };
      };
      const dispatchWaypointPicked = (waypoint, screenPosition) => {
        if (!waypoint) return false;
        try {
          if (typeof globalThis.CustomEvent === 'function') {
            globalThis.dispatchEvent?.(
              new globalThis.CustomEvent('oliv:waypoint-picked', {
                detail: {
                  waypoint: { ...waypoint },
                  screenPosition: screenPosition || null,
                },
              }),
            );
            return true;
          }
        } catch {
          /* ignore event dispatch errors in headless runtimes */
        }
        return false;
      };
      const dispatchWaypointClusterPicked = (cluster, screenPosition) => {
        if (!cluster) return false;
        try {
          if (typeof globalThis.CustomEvent === 'function') {
            globalThis.dispatchEvent?.(
              new globalThis.CustomEvent('oliv:waypoint-cluster-picked', {
                detail: {
                  cluster: { ...cluster },
                  screenPosition: screenPosition || null,
                },
              }),
            );
            return true;
          }
        } catch {
          /* ignore event dispatch errors in headless runtimes */
        }
        return false;
      };
      const dispatchChronosCellPicked = (payload) => {
        if (!payload) return false;
        try {
          if (typeof globalThis.CustomEvent === 'function') {
            globalThis.dispatchEvent?.(
              new globalThis.CustomEvent('oliv:chronos-cell-picked', {
                detail: payload,
              }),
            );
            return true;
          }
        } catch {
          /* ignore event dispatch errors in headless runtimes */
        }
        return false;
      };
      const dispatchH3ArchivePicked = (record) => {
        if (!record) return false;
        try {
          if (typeof globalThis.CustomEvent === 'function') {
            globalThis.dispatchEvent?.(
              new globalThis.CustomEvent('oliv:h3-archive-picked', {
                detail: { ...record },
              }),
            );
            return true;
          }
        } catch {
          /* ignore event dispatch errors in headless runtimes */
        }
        return false;
      };
      let olivPickHandler = null;
      try {
        if (
          typeof Cesium.ScreenSpaceEventHandler === 'function' &&
          Cesium.ScreenSpaceEventType?.LEFT_CLICK !== undefined &&
          viewer?.scene?.canvas &&
          typeof viewer?.scene?.pick === 'function'
        ) {
          olivPickHandler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
          olivPickHandler.setInputAction((movement) => {
            if (!movement?.position) return;
            let picked = null;
            try {
              picked = viewer.scene.pick(movement.position);
            } catch {
              return;
            }
            const rawId = picked?.id?.id ?? picked?.id;
            const entityId = typeof rawId === 'string' ? rawId : '';
            if (!entityId) return;
            const screenPos = {
              x: Number(movement.position.x) || 0,
              y: Number(movement.position.y) || 0,
            };
            const h3ArchiveNode = olivH3VaultRecords.get(entityId);
            if (h3ArchiveNode) {
              dispatchH3ArchivePicked(h3ArchiveNode);
              return;
            }
            const regionCluster = olivChronosRegionClusters.get(entityId);
            if (regionCluster) {
              dispatchChronosCellPicked({
                kind: 'region',
                region: {
                  ...regionCluster,
                  cells: (regionCluster.cells || []).map((c) => ({ ...c })),
                },
                cell: regionCluster.cells?.[0]
                  ? { ...regionCluster.cells[0] }
                  : null,
                screenPosition: screenPos,
              });
              return;
            }
            const chronosCell = olivChronosCellRecords.get(entityId);
            if (chronosCell) {
              const parentRegion = chronosCell.regionId
                ? olivChronosRegionClusters.get(chronosCell.regionId) || null
                : null;
              dispatchChronosCellPicked({
                kind: 'cell',
                cell: { ...chronosCell },
                region: parentRegion
                  ? {
                      ...parentRegion,
                      cells: (parentRegion.cells || []).map((c) => ({ ...c })),
                    }
                  : null,
                screenPosition: screenPos,
              });
              return;
            }
            const wpCluster = olivWaypointClusterRecords.get(entityId);
            if (wpCluster) {
              olivBridge.flyToDegrees({
                lon: wpCluster.lon,
                lat: wpCluster.lat,
                height: wpCluster.zoomHeightM || 14_000,
                duration: 1.05,
              });
              dispatchWaypointClusterPicked(wpCluster, screenPos);
              return;
            }
            const record = olivWaypointRecords.get(entityId);
            if (record) {
              dispatchWaypointPicked(record, screenPos);
            }
          }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
        }
      } catch {
        olivPickHandler = null;
      }
      const olivBridge = {
        isReady() {
          return Boolean(
            viewer && !viewer.isDestroyed?.() && viewer.camera && viewer.scene,
          );
        },
        getMarkerScaleConfig() {
          return { ...OLIV_MARKER_SCALE };
        },
        flyToDegrees({
          lon,
          lat,
          height,
          headingDeg = 0,
          pitchDeg = -90,
          duration = 1.4,
        } = {}) {
          if (
            !olivBridge.isReady() ||
            !Number.isFinite(lon) ||
            !Number.isFinite(lat) ||
            !Number.isFinite(height)
          ) {
            return false;
          }
          viewer.trackedEntity = undefined;
          viewer.camera.cancelFlight?.();
          viewer.camera.flyTo({
            destination: Cesium.Cartesian3.fromDegrees(lon, lat, height),
            orientation: {
              heading: Cesium.Math.toRadians(Number.isFinite(headingDeg) ? headingDeg : 0),
              pitch: Cesium.Math.toRadians(Number.isFinite(pitchDeg) ? pitchDeg : -90),
              roll: 0,
            },
            duration: Number.isFinite(duration) ? duration : 1.4,
            complete: () => viewer.scene?.requestRender?.(),
            cancel: () => viewer.scene?.requestRender?.(),
          });
          viewer.scene?.requestRender?.();
          return true;
        },
        getCameraView() {
          if (!olivBridge.isReady()) return null;
          const c = viewer.camera.positionCartographic;
          if (!c || !Number.isFinite(c.latitude) || !Number.isFinite(c.longitude)) {
            return null;
          }
          return {
            lat: Number(Cesium.Math.toDegrees(c.latitude).toFixed(6)),
            lon: Number(Cesium.Math.toDegrees(c.longitude).toFixed(6)),
            height: Math.max(50, Math.round(Number.isFinite(c.height) ? c.height : 10000)),
            headingDeg: Number(
              Cesium.Math.toDegrees(
                Number.isFinite(viewer.camera.heading) ? viewer.camera.heading : 0,
              ).toFixed(2),
            ),
            pitchDeg: Number(
              Cesium.Math.toDegrees(
                Number.isFinite(viewer.camera.pitch) ? viewer.camera.pitch : -Math.PI / 2,
              ).toFixed(2),
            ),
          };
        },
        setGpsBeacon({
          lon,
          lat,
          accuracyMeters = 25,
          headingDeg = null,
          visible = true,
        } = {}) {
          if (!olivBridge.isReady() || !viewer.entities) return false;
          viewer.entities.removeById?.('oliv-user-gps-core');
          viewer.entities.removeById?.('oliv-user-gps-beacon');
          viewer.entities.removeById?.('oliv-user-gps-pulse');
          viewer.entities.removeById?.('oliv-user-gps-accuracy');
          viewer.entities.removeById?.('oliv-user-gps-heading');
          if (!visible || !Number.isFinite(lon) || !Number.isFinite(lat)) {
            viewer.scene?.requestRender?.();
            return true;
          }
          const pos = Cesium.Cartesian3.fromDegrees(lon, lat, 0);
          const radiusM = Math.max(12, Number.isFinite(accuracyMeters) ? accuracyMeters : 25);
          const clamp = Cesium.HeightReference.CLAMP_TO_GROUND;
          const depthOff = Number.POSITIVE_INFINITY;
          const pulseScale = olivScaleByDistance(
            OLIV_MARKER_SCALE.nearM,
            1.0,
            OLIV_MARKER_SCALE.farM,
            OLIV_MARKER_SCALE.gpsPulseFarScale,
          );
          const beaconScale = olivScaleByDistance(
            OLIV_MARKER_SCALE.nearM,
            1.0,
            OLIV_MARKER_SCALE.farM,
            OLIV_MARKER_SCALE.gpsBeaconFarScale,
          );
          const coreScale = olivScaleByDistance(
            OLIV_MARKER_SCALE.nearM,
            1.0,
            OLIV_MARKER_SCALE.farM,
            OLIV_MARKER_SCALE.gpsCoreFarScale,
          );
          viewer.entities.add({
            id: 'oliv-user-gps-accuracy',
            name: 'O.L.I.V. GPS Accuracy',
            position: pos,
            ellipse: {
              semiMajorAxis: radiusM,
              semiMinorAxis: radiusM,
              material: olivCssColor('#00E5FF', 0.18),
              outline: true,
              outlineColor: olivCssColor('#00E5FF', 0.85),
              outlineWidth: 2,
              heightReference: clamp,
              ...(Cesium.ClassificationType?.BOTH !== undefined
                ? { classificationType: Cesium.ClassificationType.BOTH }
                : {}),
            },
          });
          const pulseSize =
            typeof Cesium.CallbackProperty === 'function'
              ? new Cesium.CallbackProperty(
                  () =>
                    OLIV_MARKER_SCALE.gpsPulsePx +
                    4 * Math.sin(((Date.now() % 1800) / 1800) * Math.PI * 2),
                  false,
                )
              : OLIV_MARKER_SCALE.gpsPulsePx;
          viewer.entities.add({
            id: 'oliv-user-gps-pulse',
            name: 'O.L.I.V. GPS Pulse Halo',
            position: pos,
            point: {
              pixelSize: pulseSize,
              color: olivCssColor('#00E5FF', 0.22),
              outlineColor: olivCssColor('#00E5FF', 0.92),
              outlineWidth: 2,
              heightReference: clamp,
              eyeOffset: olivEyeOffset(-4),
              disableDepthTestDistance: depthOff,
              ...(pulseScale ? { scaleByDistance: pulseScale } : {}),
            },
          });
          const puckSize =
            typeof Cesium.CallbackProperty === 'function'
              ? new Cesium.CallbackProperty(
                  () =>
                    OLIV_MARKER_SCALE.gpsBeaconPx +
                    1.5 * Math.sin(((Date.now() % 1800) / 1800) * Math.PI * 2),
                  false,
                )
              : OLIV_MARKER_SCALE.gpsBeaconPx;
          viewer.entities.add({
            id: 'oliv-user-gps-beacon',
            name: 'My Location (Local GPS)',
            position: pos,
            point: {
              pixelSize: puckSize,
              color: olivCssColor('#00E5FF', 1),
              outlineColor: olivCssColor('#FFFFFF', 0.96),
              outlineWidth: 2.5,
              heightReference: clamp,
              eyeOffset: olivEyeOffset(-5),
              disableDepthTestDistance: depthOff,
              ...(beaconScale ? { scaleByDistance: beaconScale } : {}),
            },
          });
          viewer.entities.add({
            id: 'oliv-user-gps-core',
            name: 'My Location Core',
            position: pos,
            point: {
              pixelSize: OLIV_MARKER_SCALE.gpsCorePx,
              color: olivCssColor('#FFFFFF', 1),
              outlineColor: olivCssColor('#00E5FF', 0.85),
              outlineWidth: 1,
              heightReference: clamp,
              eyeOffset: olivEyeOffset(-6),
              disableDepthTestDistance: depthOff,
              ...(coreScale ? { scaleByDistance: coreScale } : {}),
            },
          });
          if (Number.isFinite(headingDeg)) {
            const wedgeLen = Math.max(45, Math.min(2500, radiusM * 1.6));
            const left = olivOffsetDeg(lat, lon, headingDeg - 18, wedgeLen);
            const tip = olivOffsetDeg(lat, lon, headingDeg, wedgeLen * 1.15);
            const right = olivOffsetDeg(lat, lon, headingDeg + 18, wedgeLen);
            viewer.entities.add({
              id: 'oliv-user-gps-heading',
              name: 'My Heading',
              polyline: {
                positions: [
                  pos,
                  Cesium.Cartesian3.fromDegrees(left.lon, left.lat, 0),
                  Cesium.Cartesian3.fromDegrees(tip.lon, tip.lat, 0),
                  Cesium.Cartesian3.fromDegrees(right.lon, right.lat, 0),
                  pos,
                ],
                width: 2.5,
                material: olivCssColor('#00E5FF', 0.88),
                clampToGround: true,
              },
            });
          }
          viewer.scene?.requestRender?.();
          return true;
        },
        syncVaultWaypoints(waypoints = [], options = {}) {
          if (!olivBridge.isReady() || !viewer.entities) return 0;
          for (const prevId of olivVaultWaypointIds) {
            viewer.entities.removeById?.(prevId);
          }
          olivVaultWaypointIds.clear();
          olivWaypointRecords.clear();
          olivWaypointClusterRecords.clear();
          olivClearInspectGroup('waypoints');
          const list = Array.isArray(waypoints) ? waypoints : [];
          if (options && options.visible === false) {
            olivWaypointClusterStats = {
              totalPins: list.length,
              visiblePins: 0,
              clusterCount: 0,
              clusteredPinCount: 0,
              unclusteredPinCount: 0,
              hidden: true,
            };
            viewer.scene?.requestRender?.();
            return 0;
          }
          const clamp = Cesium.HeightReference.CLAMP_TO_GROUND;
          const depthOff = Number.POSITIVE_INFINITY;
          const valid = [];
          for (const wp of list) {
            if (
              !wp ||
              wp.visible === false ||
              !Number.isFinite(wp.lat) ||
              !Number.isFinite(wp.lon)
            ) {
              continue;
            }
            valid.push(wp);
          }
          const enableCluster = options?.cluster !== false;
          const clusterRadiusDeg = Number.isFinite(options?.clusterRadiusDeg)
            ? options.clusterRadiusDeg
            : 1.35;
          const clusterAltitudeM = Number.isFinite(options?.clusterAltitudeM)
            ? options.clusterAltitudeM
            : 45_000;
          const visited = new Uint8Array(valid.length);
          const groups = [];
          for (let i = 0; i < valid.length; i += 1) {
            if (visited[i]) continue;
            visited[i] = 1;
            const group = [valid[i]];
            if (enableCluster) {
              const queue = [valid[i]];
              while (queue.length > 0) {
                const cur = queue.shift();
                for (let j = 0; j < valid.length; j += 1) {
                  if (visited[j]) continue;
                  const cand = valid[j];
                  const dLat = Math.abs(cur.lat - cand.lat);
                  const dLon = olivLonGapDeg(cur.lon, cand.lon);
                  if (dLat <= clusterRadiusDeg && dLon <= clusterRadiusDeg) {
                    visited[j] = 1;
                    group.push(cand);
                    queue.push(cand);
                  }
                }
              }
            }
            groups.push(group);
          }

          let clusterCount = 0;
          let clusteredPinCount = 0;
          let unclusteredPinCount = 0;
          const highAltCond = olivDistanceCondition(clusterAltitudeM, 50_000_000);
          const lowAltCond = olivDistanceCondition(0, clusterAltitudeM);
          const clusterPointScale = olivScaleByDistance(
            OLIV_MARKER_SCALE.nearM,
            1.0,
            OLIV_MARKER_SCALE.farM,
            OLIV_MARKER_SCALE.clusterFarScale,
          );
          const clusterLabelScale = olivScaleByDistance(
            OLIV_MARKER_SCALE.nearM,
            1.0,
            OLIV_MARKER_SCALE.farM,
            OLIV_MARKER_SCALE.clusterLabelFarScale,
          );
          const clusterOffsetScale = olivScaleByDistance(
            OLIV_MARKER_SCALE.nearM,
            1.0,
            OLIV_MARKER_SCALE.farM,
            0.46,
          );
          const pinPointScale = olivScaleByDistance(
            OLIV_MARKER_SCALE.nearM,
            1.0,
            OLIV_MARKER_SCALE.farM,
            OLIV_MARKER_SCALE.pinFarScale,
          );
          const pinLabelScale = olivScaleByDistance(
            OLIV_MARKER_SCALE.nearM,
            1.0,
            OLIV_MARKER_SCALE.farM,
            OLIV_MARKER_SCALE.pinLabelFarScale,
          );
          const pinOffsetScale = olivScaleByDistance(
            OLIV_MARKER_SCALE.nearM,
            1.0,
            OLIV_MARKER_SCALE.farM,
            0.48,
          );

          for (let g = 0; g < groups.length; g += 1) {
            const group = groups[g];
            const isClustered = enableCluster && group.length >= 2;
            if (isClustered) {
              clusterCount += 1;
              clusteredPinCount += group.length;
              let latSum = 0;
              const lons = [];
              for (const member of group) {
                latSum += member.lat;
                lons.push(member.lon);
              }
              const cLat = latSum / group.length;
              const cLon = olivCircularMeanLon(lons);
              let maxDistM = 0;
              for (const member of group) {
                const d = olivHaversineM(cLat, cLon, member.lat, member.lon);
                if (d > maxDistM) maxDistM = d;
              }
              const zoomHeightM = Math.max(
                3_500,
                Math.min(
                  Math.max(4_000, Math.round(clusterAltitudeM * 0.78)),
                  Math.round(maxDistM * 2.4 + 3_500),
                ),
              );
              const clusterId = 'oliv-waypoint-cluster-' + g;
              olivVaultWaypointIds.add(clusterId);
              olivWaypointClusterRecords.set(clusterId, {
                id: clusterId,
                lat: cLat,
                lon: cLon,
                count: group.length,
                boundingRadiusM: Math.round(maxDistM),
                zoomHeightM,
                ids: group.map((m) => String(m.id || '')),
              });
              viewer.entities.removeById?.(clusterId);
              viewer.entities.add({
                id: clusterId,
                name: \`Field Pin Cluster (\${group.length})\`,
                position: Cesium.Cartesian3.fromDegrees(cLon, cLat, 0),
                point: {
                  pixelSize: OLIV_MARKER_SCALE.clusterPx,
                  color: olivCssColor('#D4AF37', 0.96),
                  outlineColor: olivCssColor('#080C14', 1),
                  outlineWidth: 2,
                  heightReference: clamp,
                  eyeOffset: olivEyeOffset(-3),
                  disableDepthTestDistance: depthOff,
                  ...(highAltCond ? { distanceDisplayCondition: highAltCond } : {}),
                  ...(clusterPointScale ? { scaleByDistance: clusterPointScale } : {}),
                },
                label: {
                  text: \`\${group.length} PINS\`,
                  font: '700 10.5px ui-monospace, monospace',
                  fillColor: olivCssColor('#080C14', 1),
                  showBackground: true,
                  backgroundColor: olivCssColor('#D4AF37', 0.94),
                  heightReference: clamp,
                  eyeOffset: olivEyeOffset(-3),
                  disableDepthTestDistance: depthOff,
                  ...(highAltCond ? { distanceDisplayCondition: highAltCond } : {}),
                  ...(clusterLabelScale ? { scaleByDistance: clusterLabelScale } : {}),
                  ...(clusterOffsetScale
                    ? { pixelOffsetScaleByDistance: clusterOffsetScale }
                    : {}),
                  ...(typeof Cesium.Cartesian2 === 'function'
                    ? { pixelOffset: new Cesium.Cartesian2(0, -22) }
                    : {}),
                },
              });
            } else {
              unclusteredPinCount += group.length;
            }

            for (const wp of group) {
              const rawKey = String(wp.id || \`\${wp.lat}_\${wp.lon}\`);
              const entityId = rawKey.startsWith('oliv-waypoint-')
                ? rawKey
                : 'oliv-waypoint-' + rawKey;
              const legacyId = 'oliv-vault-wp-' + rawKey;
              const category = String(wp.category || 'General');
              const pinHex = OLIV_PIN_CATEGORY_COLORS[category] || '#D4AF37';
              olivVaultWaypointIds.add(entityId);
              olivWaypointRecords.set(entityId, { ...wp, category, entityId });
              viewer.entities.removeById?.(legacyId);
              viewer.entities.removeById?.(entityId);
              const wpPos = Cesium.Cartesian3.fromDegrees(wp.lon, wp.lat, 0);
              const entitySpec = {
                id: entityId,
                name: String(wp.label || 'Field Pin'),
                position: wpPos,
                point: {
                  pixelSize: OLIV_MARKER_SCALE.pinPx,
                  color: olivCssColor(pinHex, 1),
                  outlineColor: olivCssColor('#080C14', 1),
                  outlineWidth: 2,
                  heightReference: clamp,
                  eyeOffset: olivEyeOffset(0),
                  disableDepthTestDistance: depthOff,
                  ...(pinPointScale ? { scaleByDistance: pinPointScale } : {}),
                  ...(isClustered && lowAltCond
                    ? { distanceDisplayCondition: lowAltCond }
                    : {}),
                },
              };
              if (wp.label) {
                entitySpec.label = {
                  text: String(wp.label),
                  font: '600 11px ui-monospace, monospace',
                  fillColor: olivCssColor(pinHex, 1),
                  showBackground: true,
                  backgroundColor: olivCssColor('#080C14', 0.86),
                  heightReference: clamp,
                  eyeOffset: olivEyeOffset(0),
                  disableDepthTestDistance: depthOff,
                  ...(pinLabelScale ? { scaleByDistance: pinLabelScale } : {}),
                  ...(pinOffsetScale
                    ? { pixelOffsetScaleByDistance: pinOffsetScale }
                    : {}),
                  ...(isClustered && lowAltCond
                    ? { distanceDisplayCondition: lowAltCond }
                    : {}),
                  ...(typeof Cesium.Cartesian2 === 'function'
                    ? { pixelOffset: new Cesium.Cartesian2(0, -20) }
                    : {}),
                };
              }
              const wpEnt = viewer.entities.add(entitySpec);
              const wpInspect = wp.inspect || {
                layerId: 'oliv-field-pins',
                category: 'FIELD PIN · ' + category.toUpperCase(),
                provenance: 'LOCAL_VAULT',
                title: String(wp.label || 'Field Pin'),
                lat: wp.lat,
                lon: wp.lon,
                altM: 0,
                color: pinHex,
                metrics: [
                  { k: 'Category', v: category },
                  { k: 'Pin ID', v: rawKey },
                  { k: 'Notes', v: String(wp.note || wp.notes || 'Saved Field Pin') },
                ],
                rawText: String(wp.note || wp.notes || wp.label || 'O.L.I.V. Field Pin'),
              };
              if (wpEnt) wpEnt.__olivInspect = wpInspect;
              olivInspectPoints.set(entityId, {
                id: entityId,
                group: 'waypoints',
                position: wpPos,
                lat: wp.lat,
                lon: wp.lon,
                altM: 0,
                entity: wpEnt,
                inspect: wpInspect,
                priority: 9,
              });
            }
          }
          olivWaypointClusterStats = {
            totalPins: list.length,
            visiblePins: valid.length,
            clusterCount,
            clusteredPinCount,
            unclusteredPinCount,
            hidden: false,
          };
          viewer.scene?.requestRender?.();
          return olivWaypointRecords.size;
        },
        getWaypoints() {
          return [...olivWaypointRecords.values()];
        },
        getWaypointClusters() {
          return [...olivWaypointClusterRecords.values()];
        },
        getWaypointClusterStats() {
          return { ...olivWaypointClusterStats };
        },
        pickWaypointById(waypointId, screenPosition = null) {
          const raw = String(waypointId || '');
          const entityId = raw.startsWith('oliv-waypoint-')
            ? raw
            : 'oliv-waypoint-' + raw;
          const record = olivWaypointRecords.get(entityId);
          return record ? dispatchWaypointPicked(record, screenPosition) : false;
        },
        pickWaypointClusterById(clusterId, screenPosition = null) {
          const raw = String(clusterId || '');
          const entityId = raw.startsWith('oliv-waypoint-cluster-')
            ? raw
            : 'oliv-waypoint-cluster-' + raw;
          const wpCluster =
            olivWaypointClusterRecords.get(entityId) ||
            olivWaypointClusterRecords.values().next().value;
          if (!wpCluster) return false;
          olivBridge.flyToDegrees({
            lon: wpCluster.lon,
            lat: wpCluster.lat,
            height: wpCluster.zoomHeightM || 14_000,
            duration: 1.05,
          });
          dispatchWaypointClusterPicked(wpCluster, screenPosition);
          return wpCluster;
        },
        syncChronosOverlays({ stressCells = [], arcs = [] } = {}) {
          if (!olivBridge.isReady() || !viewer.entities) return 0;
          for (const prevId of olivChronosEntityIds) {
            viewer.entities.removeById?.(prevId);
          }
          olivChronosEntityIds.clear();
          olivChronosRegionClusters.clear();
          olivChronosCellRecords.clear();
          olivChronosCullItems.length = 0;
          const clamp = Cesium.HeightReference.CLAMP_TO_GROUND;
          const depthOff = Number.POSITIVE_INFINITY;
          const tierColor = (tier) =>
            tier === 'CRITICAL_LAIC'
              ? '#EF4444'
              : tier === 'WARNING'
                ? '#F59E0B'
                : '#00E5FF';
          const tierShort = (tier) =>
            tier === 'CRITICAL_LAIC'
              ? 'CRIT'
              : tier === 'WARNING'
                ? 'WARN'
                : 'WATCH';
          const rawList = Array.isArray(stressCells) ? stressCells.slice(0, 40) : [];
          const list = rawList.filter(
            (cell) => cell && Number.isFinite(cell.lat) && Number.isFinite(cell.lon),
          );

          // Group adjacent contiguous 5°×5° cells sharing tier + regionName
          const visited = new Uint8Array(list.length);
          const groups = [];
          for (let i = 0; i < list.length; i += 1) {
            if (visited[i]) continue;
            visited[i] = 1;
            const seed = list[i];
            const group = [seed];
            const seedRegion = String(seed.regionName || '').trim();
            const seedTier = String(seed.tier || 'WATCH');
            if (seedRegion) {
              const queue = [seed];
              while (queue.length > 0) {
                const cur = queue.shift();
                for (let j = 0; j < list.length; j += 1) {
                  if (visited[j]) continue;
                  const cand = list[j];
                  if (
                    String(cand.tier || 'WATCH') === seedTier &&
                    String(cand.regionName || '').trim() === seedRegion &&
                    Math.abs(cur.lat - cand.lat) <= 5.5 &&
                    olivLonGapDeg(cur.lon, cand.lon) <= 5.5
                  ) {
                    visited[j] = 1;
                    group.push(cand);
                    queue.push(cand);
                  }
                }
              }
            }
            groups.push(group);
          }

          const regionalLabelDist = olivDistanceCondition(2_200_000, 48_000_000);
          const regionalLabelScale = olivScaleByDistance(2_200_000, 1.0, 24_000_000, 0.72);
          const zoomInCellDist = olivDistanceCondition(0, 2_200_000);
          const zoomInCellScale = olivScaleByDistance(150_000, 1.0, 2_200_000, 0.82);
          const singleCellDist = olivDistanceCondition(0, 38_000_000);
          const singleCellScale = olivScaleByDistance(300_000, 1.0, 24_000_000, 0.72);

          let regionClusterLabels = 0;
          let singleCellLabels = 0;
          let individualPinBadges = 0;

          const normalizeCellMeta = (cell, regionId = null) => {
            const tier = String(cell.tier || 'WATCH');
            const riGain = Number.isFinite(Number(cell.riGain))
              ? Number(cell.riGain)
              : OLIV_TIER_RI_GAIN[tier] || 1.66;
            const bVal = Number(cell.bValue ?? cell.bShort);
            const etasVal = Number(
              cell.etasScore ?? cell.etasIntensity ?? cell.etasLog,
            );
            const inf = cell.infra && typeof cell.infra === 'object' ? cell.infra : {};
            return {
              cellKey: String(cell.cellKey || \`\${cell.lat}_\${cell.lon}\`),
              regionName: String(cell.regionName || 'Active Tectonic Arc').trim(),
              lat: Number(cell.lat),
              lon: Number(cell.lon),
              tier,
              riGain,
              bValue: Number.isFinite(bVal) ? bVal : 0,
              etasScore: Number.isFinite(etasVal) ? etasVal : 0,
              hazardScore: Number.isFinite(Number(cell.hazardScore))
                ? Number(cell.hazardScore)
                : 0,
              infra: {
                cables: Number(inf.cables) || 0,
                dams: Number(inf.dams) || 0,
                datacenters: Number(inf.datacenters) || 0,
                military: Number(inf.military) || 0,
                zoneLabel: String(inf.zoneLabel || 'Cell + Coastal Zone'),
              },
              antipode: cell.antipode || null,
              label: cell.label || '',
              regionId,
            };
          };

          for (let g = 0; g < groups.length; g += 1) {
            const group = groups[g];
            const isMergedGroup = group.length >= 2;
            const head = group[0];
            const groupTier = String(head.tier || 'WATCH');
            const groupHex = tierColor(groupTier);
            const groupRegion = String(head.regionName || '').trim();
            const regionId = isMergedGroup ? 'oliv-chronos-region-' + g : null;
            const normalizedGroup = group.map((c) => normalizeCellMeta(c, regionId));

            if (isMergedGroup && regionId) {
              regionClusterLabels += 1;
              let latSum = 0;
              const lons = [];
              const aggInfra = {
                cables: 0,
                dams: 0,
                datacenters: 0,
                military: 0,
                zoneLabel: 'Cell + Coastal Zone',
              };
              let maxRiGain = OLIV_TIER_RI_GAIN[groupTier] || 1.66;
              for (const m of normalizedGroup) {
                latSum += m.lat;
                lons.push(m.lon);
                aggInfra.cables += m.infra.cables;
                aggInfra.dams += m.infra.dams;
                aggInfra.datacenters += m.infra.datacenters;
                aggInfra.military += m.infra.military;
                if (m.riGain > maxRiGain) maxRiGain = m.riGain;
              }
              const avgLat = latSum / normalizedGroup.length;
              const avgLon = olivCircularMeanLon(lons);
              olivChronosEntityIds.add(regionId);
              olivChronosRegionClusters.set(regionId, {
                id: regionId,
                lat: avgLat,
                lon: avgLon,
                regionName: groupRegion,
                tier: groupTier,
                riGain: maxRiGain,
                count: normalizedGroup.length,
                cellKeys: normalizedGroup.map((c) => c.cellKey),
                cells: normalizedGroup,
                infra: aggInfra,
              });
              viewer.entities.removeById?.(regionId);
              const regionPos = Cesium.Cartesian3.fromDegrees(avgLon, avgLat, 0);
              const regionEnt = viewer.entities.add({
                id: regionId,
                name: \`\${groupRegion} (\${normalizedGroup.length} cells)\`,
                position: regionPos,
                label: {
                  text: \`\${groupRegion} (\${normalizedGroup.length} · \${tierShort(groupTier)})\`,
                  font: '700 11px ui-monospace, monospace',
                  fillColor: olivCssColor(groupHex, 1),
                  showBackground: true,
                  backgroundColor: olivCssColor('#080C14', 0.9),
                  heightReference: clamp,
                  eyeOffset: olivEyeOffset(-4),
                  disableDepthTestDistance: depthOff,
                  ...(regionalLabelDist
                    ? { distanceDisplayCondition: regionalLabelDist }
                    : {}),
                  ...(regionalLabelScale
                    ? { scaleByDistance: regionalLabelScale }
                    : {}),
                  ...(typeof Cesium.Cartesian2 === 'function'
                    ? { pixelOffset: new Cesium.Cartesian2(0, -34) }
                    : {}),
                },
              });
              if (regionEnt) {
                olivChronosCullItems.push({
                  entity: regionEnt,
                  lat: avgLat,
                  lon: avgLon,
                  cartesian: regionPos,
                });
              }
            } else {
              singleCellLabels += 1;
            }

            for (const cell of normalizedGroup) {
              const hex = tierColor(cell.tier);
              const cellKeyStr = cell.cellKey;
              const cellId = 'oliv-chronos-cell-' + cellKeyStr;
              const pinId = cellId + '-pin';
              const west = Math.max(-180, cell.lon - 2.5);
              const east = Math.min(180, cell.lon + 2.5);
              const south = Math.max(-89, cell.lat - 2.5);
              const north = Math.min(89, cell.lat + 2.5);
              const cellPos = Cesium.Cartesian3.fromDegrees(cell.lon, cell.lat, 0);
              viewer.entities.removeById?.(cellId);
              viewer.entities.removeById?.(pinId);
              olivChronosCellRecords.set(cellId, cell);
              olivChronosCellRecords.set(pinId, cell);
              if (typeof Cesium.Rectangle?.fromDegrees === 'function') {
                olivChronosEntityIds.add(cellId);
                const rectEnt = viewer.entities.add({
                  id: cellId,
                  name: \`CSEP-532 \${cellKeyStr} (\${cell.tier || 'WATCH'})\`,
                  rectangle: {
                    coordinates: Cesium.Rectangle.fromDegrees(west, south, east, north),
                    material: olivCssColor(hex, cell.tier === 'CRITICAL_LAIC' ? 0.34 : 0.2),
                    outline: true,
                    outlineColor: olivCssColor(hex, 0.92),
                    outlineWidth: cell.tier === 'CRITICAL_LAIC' ? 2.5 : 1.5,
                    heightReference: clamp,
                  },
                });
                if (rectEnt) {
                  olivChronosCullItems.push({
                    entity: rectEnt,
                    lat: cell.lat,
                    lon: cell.lon,
                    cartesian: cellPos,
                  });
                }
              }
              olivChronosEntityIds.add(pinId);
              individualPinBadges += 1;
              const regionPrefix = String(cell.regionName || '').trim();
              const badgeText = regionPrefix
                ? \`\${regionPrefix} · #\${cellKeyStr}\`
                : String(cell.label || \`\${cell.tier || 'WATCH'} \${cellKeyStr}\`);
              const labelDist = isMergedGroup ? zoomInCellDist : singleCellDist;
              const labelScale = isMergedGroup ? zoomInCellScale : singleCellScale;
              const pinEnt = viewer.entities.add({
                id: pinId,
                name: badgeText,
                position: cellPos,
                point: {
                  pixelSize: cell.tier === 'CRITICAL_LAIC' ? 10 : 7.5,
                  color: olivCssColor(hex, 1),
                  outlineColor: olivCssColor('#080C14', 1),
                  outlineWidth: 2,
                  heightReference: clamp,
                  eyeOffset: olivEyeOffset(-2),
                  disableDepthTestDistance: depthOff,
                },
                label: {
                  text: badgeText,
                  font: '600 10.5px ui-monospace, monospace',
                  fillColor: olivCssColor(hex, 1),
                  showBackground: true,
                  backgroundColor: olivCssColor('#080C14', 0.88),
                  heightReference: clamp,
                  eyeOffset: olivEyeOffset(-2),
                  disableDepthTestDistance: depthOff,
                  ...(labelDist ? { distanceDisplayCondition: labelDist } : {}),
                  ...(labelScale ? { scaleByDistance: labelScale } : {}),
                  ...(typeof Cesium.Cartesian2 === 'function'
                    ? { pixelOffset: new Cesium.Cartesian2(0, isMergedGroup ? -28 : -30) }
                    : {}),
                },
              });
              if (pinEnt) {
                olivChronosCullItems.push({
                  entity: pinEnt,
                  lat: cell.lat,
                  lon: cell.lon,
                  cartesian: cellPos,
                });
              }
            }
          }

          const arcList = Array.isArray(arcs) ? arcs.slice(0, 12) : [];
          let arcCount = 0;
          for (let i = 0; i < arcList.length; i += 1) {
            const arc = arcList[i];
            if (
              !arc ||
              !Number.isFinite(arc.fromLat) ||
              !Number.isFinite(arc.fromLon) ||
              !Number.isFinite(arc.toLat) ||
              !Number.isFinite(arc.toLon)
            ) {
              continue;
            }
            const arcId = 'oliv-chronos-arc-' + String(arc.id || i);
            olivChronosEntityIds.add(arcId);
            arcCount += 1;
            viewer.entities.removeById?.(arcId);
            viewer.entities.add({
              id: arcId,
              name: String(arc.label || 'Geodetic Corridor'),
              polyline: {
                positions: Cesium.Cartesian3.fromDegreesArray([
                  arc.fromLon,
                  arc.fromLat,
                  arc.toLon,
                  arc.toLat,
                ]),
                width: 2,
                material: olivCssColor(arc.color || '#D4AF37', 0.8),
                ...(Cesium.ArcType?.GEODESIC !== undefined
                  ? { arcType: Cesium.ArcType.GEODESIC }
                  : {}),
              },
            });
          }
          olivChronosOverlayStats = {
            totalCells: list.length,
            regionClusterLabels,
            singleCellLabels,
            individualPinBadges,
            arcCount,
            visibleEntities: 0,
            culledEntities: 0,
          };
          olivUpdateChronosHorizonCulling();
          viewer.scene?.requestRender?.();
          return olivChronosEntityIds.size;
        },
        evaluateCsepCellVisibility(params) {
          return olivEvaluateCsepCellVisibility(params);
        },
        updateChronosHorizonCulling() {
          const res = olivUpdateChronosHorizonCulling();
          viewer.scene?.requestRender?.();
          return res;
        },
        getChronosOverlayStats() {
          return { ...olivChronosOverlayStats };
        },
        getChronosStressCells() {
          const seen = new Set();
          const out = [];
          for (const rec of olivChronosCellRecords.values()) {
            if (seen.has(rec.cellKey)) continue;
            seen.add(rec.cellKey);
            out.push({ ...rec });
          }
          return out;
        },
        getChronosRegionClusters() {
          return [...olivChronosRegionClusters.values()].map((r) => ({
            ...r,
            cells: (r.cells || []).map((c) => ({ ...c })),
          }));
        },
        pickChronosCellById(idOrKey, screenPosition = null) {
          const raw = String(idOrKey || '').trim();
          if (!raw) return false;
          const regionCluster = olivChronosRegionClusters.get(raw);
          if (regionCluster) {
            return dispatchChronosCellPicked({
              kind: 'region',
              region: {
                ...regionCluster,
                cells: (regionCluster.cells || []).map((c) => ({ ...c })),
              },
              cell: regionCluster.cells?.[0]
                ? { ...regionCluster.cells[0] }
                : null,
              screenPosition,
            });
          }
          const cell =
            olivChronosCellRecords.get(raw) ||
            olivChronosCellRecords.get('oliv-chronos-cell-' + raw) ||
            olivChronosCellRecords.get('oliv-chronos-cell-' + raw + '-pin');
          if (!cell) return false;
          const parentRegion = cell.regionId
            ? olivChronosRegionClusters.get(cell.regionId) || null
            : null;
          return dispatchChronosCellPicked({
            kind: 'cell',
            cell: { ...cell },
            region: parentRegion
              ? {
                  ...parentRegion,
                  cells: (parentRegion.cells || []).map((c) => ({ ...c })),
                }
              : null,
            screenPosition,
          });
        },
        clearChronosOverlays() {
          if (!olivBridge.isReady() || !viewer.entities) return false;
          for (const prevId of olivChronosEntityIds) {
            viewer.entities.removeById?.(prevId);
          }
          olivChronosEntityIds.clear();
          olivChronosRegionClusters.clear();
          olivChronosCellRecords.clear();
          olivChronosCullItems.length = 0;
          olivChronosOverlayStats = {
            totalCells: 0,
            regionClusterLabels: 0,
            singleCellLabels: 0,
            individualPinBadges: 0,
            arcCount: 0,
            visibleEntities: 0,
            culledEntities: 0,
          };
          viewer.scene?.requestRender?.();
          return true;
        },
        setCraftBackfillTrail({
          kind = 'aircraft',
          id = '',
          points = [],
          staticPoints = null,
          anchorBearingDeg = null,
          liveTrackDeg = null,
          preSplined = false,
          segments = null,
          color = '',
          source = '',
          originLabel = '',
          originArc = null,
          runwayOriginMarker = null,
          directOriginArcToIcon = false,
          originPixelOffset = null,
          anchoredOnly = false,
          hideStartDot = false,
          isAton = false,
          statusBadge = '',
          anchorPosition = null,
          suppressAnchoredBillboard = true,
          omitTrackStartBanner = false,
          omitDepBanner = false,
          altitudeOffsetM = 0,
          altitudeScale = 1,
          meshAltitudeM = null,
          meshBaroAltM = null,
          finalPosition = null,
          finalCartesian = null,
          totalWakeLengthKm = null,
          vesselSpeedKt = null,
          vesselHeadingDeg = null,
          hullLengthM = null,
        } = {}) {
          if (!olivBridge.isReady() || !viewer.entities) return 0;
          const isVessel = kind === 'vessel';
          const lineId = isVessel
            ? 'oliv-craft-backfill-vessel'
            : 'oliv-craft-backfill-aircraft';
          const originId = lineId + '-origin';
          const originArcId = lineId + '-origin-arc';
          const depPinId = lineId + '-dep';
          const liveTailId = lineId + '-live-tail';
          const activeIdSet = isVessel
            ? olivVesselSegmentEntityIds
            : olivAircraftBandEntityIds;
          for (const prevId of activeIdSet) {
            viewer.entities.removeById?.(prevId);
          }
          activeIdSet.clear();
          if (isVessel) {
            olivDestroyVesselWakePrimitive();
            olivVesselSegmentRecords.length = 0;
          }
          viewer.entities.removeById?.(lineId);
          viewer.entities.removeById?.(liveTailId);
          viewer.entities.removeById?.(originId);
          viewer.entities.removeById?.(originArcId);
          viewer.entities.removeById?.(depPinId);
          olivActiveTrailHeadRef[isVessel ? 'vessel' : 'aircraft'] = null;
          olivTakeoffPillActive = false;
          olivTakeoffPillLabel = '';
          globalThis.__OLIV_CLEAR_CUSTOM_TRAIL_PILL_RECT__?.(1);
          if (!isVessel) {
            olivHideLiveTailBandEntities();
            olivOriginPillActive = false;
            olivOriginPillLabel = '';
            olivDepPinEntity = null;
            olivDepHorizonOccluded = false;
            olivOriginArcMeta.active = false;
            olivOriginArcMeta.entityId = '';
            olivOriginArcMeta.totalCount = 0;
            olivOriginArcMeta.visibleCount = 0;
            olivOriginArcMeta.clippedCount = 0;
            olivOriginArcMeta.limbClipped = false;
            olivOriginArcVisiblePositions.length = 0;
            olivPickupDotEntity = null;
            olivPickupDotActive = false;
            olivPickupDotGroundDistM = Number.POSITIVE_INFINITY;
            olivPickupDotHidden = false;
            globalThis.__OLIV_CLEAR_ORIGIN_PILL_RECT__?.();
          }

          const trailHex = color || (isVessel ? '#22D3EE' : '#29e3ff');
          const idLower = String(id || '').toLowerCase();
          const currentSelectedLayerId = isVessel
            ? globalThis.__OLIV_GET_SELECTED_VESSEL_ID__?.()
            : globalThis.__OLIV_GET_SELECTED_AIRCRAFT_ID__?.();
          const hadLiveLayerSelection = Boolean(
            currentSelectedLayerId &&
              idLower &&
              String(currentSelectedLayerId).toLowerCase() === idLower,
          );

          // Anchored / stationary / ATON vessel mode:
          // suppress BOTH O.L.I.V. wake AND stock gods-eye-view vessel trail so anchored craft
          // and fixed ATON beacons render 0 wake vertices and 0 start dots.
          if (isVessel && (anchoredOnly || isAton)) {
            olivSuppressStockTrail('vessel', true);
            let hasAnchoredBillboard = false;
            if (!suppressAnchoredBillboard && !isAton && !hideStartDot) {
              const posPt =
                anchorPosition &&
                Number.isFinite(anchorPosition.lat) &&
                Number.isFinite(anchorPosition.lon)
                  ? anchorPosition
                  : Array.isArray(points) && points.length > 0
                    ? points[points.length - 1]
                    : null;
              if (posPt && Number.isFinite(posPt.lat) && Number.isFinite(posPt.lon)) {
                const badgeText = String(statusBadge || originLabel || 'ANCHORED');
                const originDist = olivDistanceCondition(0, 3_500_000);
                const offX = Number.isFinite(originPixelOffset?.x)
                  ? originPixelOffset.x
                  : 28;
                const offY = Number.isFinite(originPixelOffset?.y)
                  ? originPixelOffset.y
                  : -26;
                viewer.entities.add({
                  id: originId,
                  name: badgeText,
                  position: Cesium.Cartesian3.fromDegrees(posPt.lon, posPt.lat, 0),
                  label: { // i18n-ignore: O.L.I.V. anchored vessel status badge
                    text: badgeText, // i18n-ignore: O.L.I.V. anchored vessel status badge
                    font: '700 10px ui-monospace, monospace',
                    fillColor: olivCssColor('#F59E0B', 1),
                    showBackground: true,
                    backgroundColor: olivCssColor('#080C14', 0.9),
                    heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
                    disableDepthTestDistance: Number.POSITIVE_INFINITY,
                    ...(originDist ? { distanceDisplayCondition: originDist } : {}),
                    ...(typeof Cesium.Cartesian2 === 'function'
                      ? { pixelOffset: new Cesium.Cartesian2(offX, offY) }
                      : {}),
                  },
                });
                hasAnchoredBillboard = true;
              }
            }
            olivCraftBackfillState.vessel = {
              kind: 'vessel',
              id: String(id || ''),
              pointCount: 0,
              segmentCount: 0,
              observedSegmentCount: 0,
              estimatedChannelCount: 0,
              dimSegmentCount: 0,
              segmentEntityIds: [],
              stockTrailSuppressed: true,
              duplicateGroundShadowCount: 0,
              source: String(source || ''),
              color: trailHex,
              originLabel: String(statusBadge || (isAton ? 'NAVIGATION AID (ATON)' : 'ANCHORED')),
              hasOriginArc: false,
              originArcLabel: '',
              hasDepBanner: false,
              hasStartDot: false,
              anchoredOnly: true,
              hideStartDot: true,
              isAton: Boolean(isAton),
              hasAnchoredBillboard,
              statusBadge: String(statusBadge || (isAton ? 'NAVIGATION AID (ATON)' : 'ANCHORED')),
              headSyncCount: 0,
              liveMeshLocked: false,
              updatedAt: Date.now(),
            };
            viewer.scene?.requestRender?.();
            return 0;
          }

          if (isVessel) {
            const rawSegments =
              Array.isArray(segments) && segments.length > 0
                ? segments
                : Array.isArray(points) && points.length >= 2
                  ? [{ kind: 'OBSERVED', points }]
                  : [];

            // Stage 3.0.9 Exact Scene Waterline Height (h_vessel_scene) & Live Hull Weld
            // (LS CYAN PHOENIX / AFRICAN REDWING fix): extract exact rendered 3D
            // Cartesian3 (P_vessel_mesh) and ellipsoid height h_vessel_scene via
            // pre-allocated scratch Cartographic (0 allocations).
            let hasMeshHead = false;
            let meshHeadX = NaN;
            let meshHeadY = NaN;
            let meshHeadZ = NaN;
            let meshHeadLat = NaN;
            let meshHeadLon = NaN;
            let hVesselScene = Number.isFinite(meshAltitudeM)
              ? meshAltitudeM
              : Number.isFinite(finalPosition?.renderAltM)
                ? finalPosition.renderAltM
                : Number.isFinite(finalPosition?.altMeters)
                  ? finalPosition.altMeters
                  : 0;
            const liveVesselEcef =
              hadLiveLayerSelection &&
              typeof globalThis.__OLIV_READ_SELECTED_VESSEL_ECEF__ === 'function'
                ? globalThis.__OLIV_READ_SELECTED_VESSEL_ECEF__(olivLiveMeshScratch)
                : null;
            const explicitVesselCartesian =
              finalCartesian &&
              Number.isFinite(finalCartesian.x) &&
              Number.isFinite(finalCartesian.y) &&
              Number.isFinite(finalCartesian.z)
                ? finalCartesian
                : finalPosition?.cartesian &&
                    Number.isFinite(finalPosition.cartesian.x) &&
                    Number.isFinite(finalPosition.cartesian.y) &&
                    Number.isFinite(finalPosition.cartesian.z)
                  ? finalPosition.cartesian
                  : null;
            if (
              liveVesselEcef &&
              Number.isFinite(liveVesselEcef.x) &&
              Number.isFinite(liveVesselEcef.y) &&
              Number.isFinite(liveVesselEcef.z)
            ) {
              hasMeshHead = true;
              meshHeadX = liveVesselEcef.x;
              meshHeadY = liveVesselEcef.y;
              meshHeadZ = liveVesselEcef.z;
            } else if (explicitVesselCartesian) {
              hasMeshHead = true;
              meshHeadX = explicitVesselCartesian.x;
              meshHeadY = explicitVesselCartesian.y;
              meshHeadZ = explicitVesselCartesian.z;
              olivLiveMeshScratch.x = meshHeadX;
              olivLiveMeshScratch.y = meshHeadY;
              olivLiveMeshScratch.z = meshHeadZ;
            }
            if (
              hasMeshHead &&
              typeof Cesium.Cartographic?.fromCartesian === 'function'
            ) {
              const vCarto = Cesium.Cartographic.fromCartesian(
                olivLiveMeshScratch,
                undefined,
                olivLiveCartoScratch,
              );
              if (vCarto && Number.isFinite(vCarto.height)) {
                hVesselScene = vCarto.height;
                meshHeadLat = Cesium.Math.toDegrees(vCarto.latitude);
                meshHeadLon = Cesium.Math.toDegrees(vCarto.longitude);
              }
            }
            // Phase 3B.3 / 3B.3.1 (1B): Sample live 3D-tile water surface height + 1.5 m
            // (min OLIV_VESSEL_WAKE_MIN_CLEARANCE_M = 3.5 m) while preserving exact lifted
            // vessel mesh height (hVesselScene, e.g. +28.0 m LS CYAN PHOENIX) so nadir 3D
            // water tiles NEVER swallow wakes and oblique views weld flush with the hull.
            let sampledTileWaterM = null;
            if (
              hasMeshHead &&
              Number.isFinite(meshHeadLat) &&
              Number.isFinite(meshHeadLon) &&
              typeof viewer?.scene?.sampleHeight === 'function' &&
              typeof Cesium.Cartographic?.fromDegrees === 'function'
            ) {
              try {
                const sh = viewer.scene.sampleHeight(
                  Cesium.Cartographic.fromDegrees(meshHeadLon, meshHeadLat),
                );
                if (Number.isFinite(sh) && sh > -100 && sh < 150) {
                  sampledTileWaterM = sh;
                }
              } catch {
                /* sampleHeight optional */
              }
            }
            const hVesselWake = Math.max(
              OLIV_VESSEL_WAKE_MIN_CLEARANCE_M,
              Number.isFinite(hVesselScene) ? hVesselScene : 0,
              sampledTileWaterM !== null
                ? sampledTileWaterM + OLIV_VESSEL_WAKE_WATERLINE_OFFSET_M
                : 0,
            );
            const effVesselHdg =
              Number.isFinite(Number(vesselHeadingDeg)) &&
              Number(vesselHeadingDeg) >= 0 &&
              Number(vesselHeadingDeg) < 360.5 &&
              Number(vesselHeadingDeg) !== 511
                ? ((Number(vesselHeadingDeg) % 360) + 360) % 360
                : null;
            const effHalfHullM =
              Number.isFinite(Number(hullLengthM)) && Number(hullLengthM) > 0
                ? Math.min(200, Number(hullLengthM) * 0.5)
                : 0;
            let sternHeadLat = meshHeadLat;
            let sternHeadLon = meshHeadLon;
            if (
              hasMeshHead &&
              effHalfHullM > 0 &&
              effVesselHdg !== null &&
              Number.isFinite(meshHeadLat) &&
              Number.isFinite(meshHeadLon)
            ) {
              const hRad = (effVesselHdg * Math.PI) / 180;
              const dNorthM = -effHalfHullM * Math.cos(hRad);
              const dEastM = -effHalfHullM * Math.sin(hRad);
              const cLat = Math.max(
                0.05,
                Math.cos((meshHeadLat * Math.PI) / 180),
              );
              sternHeadLat = meshHeadLat + dNorthM / 111320;
              sternHeadLon = olivWrapLon180(
                meshHeadLon + dEastM / (111320 * cLat),
              );
            }
            let wakeHeadX = meshHeadX;
            let wakeHeadY = meshHeadY;
            let wakeHeadZ = meshHeadZ;
            if (
              hasMeshHead &&
              Number.isFinite(sternHeadLat) &&
              Number.isFinite(sternHeadLon) &&
              typeof Cesium.Cartesian3?.fromDegrees === 'function'
            ) {
              const liftedHead = Cesium.Cartesian3.fromDegrees(
                sternHeadLon,
                sternHeadLat,
                hVesselWake,
              );
              if (liftedHead && Number.isFinite(liftedHead.x)) {
                wakeHeadX = liftedHead.x;
                wakeHeadY = liftedHead.y;
                wakeHeadZ = liftedHead.z;
              }
            }

            // Phase 3B.4.1 (3B): Trim wake vertices within 165 m of hull center when
            // drifting/weathervaning (SOG < 3.5 kt) so depthFailMaterial wakes never
            // slice across 3D tanker decks (BARRAMUNDI).
            const effVesselSpeedKt =
              vesselSpeedKt !== null &&
              vesselSpeedKt !== undefined &&
              vesselSpeedKt !== '' &&
              Number.isFinite(Number(vesselSpeedKt))
                ? Number(vesselSpeedKt)
                : finalPosition?.speed !== null &&
                    finalPosition?.speed !== undefined &&
                    finalPosition?.speed !== '' &&
                    Number.isFinite(Number(finalPosition.speed))
                  ? Number(finalPosition.speed)
                  : null;
            const isDriftingVessel =
              effVesselSpeedKt !== null &&
              effVesselSpeedKt >= 0 &&
              effVesselSpeedKt < 3.5;
            const rawLastSeg = rawSegments[rawSegments.length - 1];
            const rawLastPt = Array.isArray(rawLastSeg?.points)
              ? rawLastSeg.points[rawLastSeg.points.length - 1]
              : null;
            const hullCenterLat =
              hasMeshHead && Number.isFinite(meshHeadLat)
                ? meshHeadLat
                : Number.isFinite(finalPosition?.lat)
                  ? finalPosition.lat
                  : Number.isFinite(rawLastPt?.lat)
                    ? rawLastPt.lat
                    : NaN;
            const hullCenterLon =
              hasMeshHead && Number.isFinite(meshHeadLon)
                ? meshHeadLon
                : Number.isFinite(finalPosition?.lon)
                  ? finalPosition.lon
                  : Number.isFinite(rawLastPt?.lon)
                    ? rawLastPt.lon
                    : NaN;
            const DRIFT_DECK_CLEARANCE_M = 165;
            let deckTrimmedVertices = 0;

            olivVesselSegmentRecords.length = 0;
            const validSegments = [];
            let firstLat = null;
            let firstLon = null;
            let firstPosRef = null;
            let lastLat = null;
            let lastLon = null;
            let lastPosRef = null;
            let totalRenderedPoints = 0;
            let scratchOffset = 0;
            for (let s = 0; s < rawSegments.length; s += 1) {
              const seg = rawSegments[s];
              const segPts = Array.isArray(seg?.points) ? seg.points : [];
              if (segPts.length < 2) continue;
              const segKind =
                seg.kind === 'ESTIMATED_CHANNEL'
                  ? 'ESTIMATED_CHANNEL'
                  : seg.kind === 'PRE_REVERSAL_DIM'
                    ? 'PRE_REVERSAL_DIM'
                    : 'OBSERVED';
              const segPositions = [];
              for (let i = 0; i < segPts.length && scratchOffset < OLIV_MAX_TRAIL_POINTS; i += 1) {
                const pt = segPts[i];
                if (!pt || !Number.isFinite(pt.lat) || !Number.isFinite(pt.lon)) continue;
                if (
                  isDriftingVessel &&
                  Number.isFinite(hullCenterLat) &&
                  Number.isFinite(hullCenterLon) &&
                  olivHaversineM(pt.lat, pt.lon, hullCenterLat, hullCenterLon) <
                    DRIFT_DECK_CLEARANCE_M
                ) {
                  deckTrimmedVertices += 1;
                  continue;
                }
                const existing = olivVesselScratch[scratchOffset];
                const pos =
                  existing && typeof Cesium.Cartesian3.fromDegrees === 'function'
                    ? Cesium.Cartesian3.fromDegrees(
                        pt.lon,
                        pt.lat,
                        hVesselWake,
                        undefined,
                        existing,
                      )
                    : Cesium.Cartesian3.fromDegrees(pt.lon, pt.lat, hVesselWake);
                olivVesselScratch[scratchOffset] = pos;
                scratchOffset += 1;
                if (firstLat === null) {
                  firstLat = pt.lat;
                  firstLon = pt.lon;
                  firstPosRef = pos;
                }
                if (segKind === 'OBSERVED' || lastLat === null) {
                  lastLat = pt.lat;
                  lastLon = pt.lon;
                  lastPosRef = pos;
                }
                segPositions.push(pos);
              }
              if (segPositions.length >= 2) {
                validSegments.push({
                  kind: segKind,
                  positions: segPositions,
                });
                totalRenderedPoints += segPositions.length;
              }
            }
            if (validSegments.length === 0) {
              olivSuppressStockTrail('vessel', false);
              olivCraftBackfillState.vessel = null;
              viewer.scene?.requestRender?.();
              return 0;
            }
            // Authoritative O.L.I.V. vessel trail active -> suppress stock gods-eye-view parallel line
            olivSuppressStockTrail('vessel', true);
            let observedSegmentCount = 0;
            let estimatedChannelCount = 0;
            let dimSegmentCount = 0;
            let underwakeSegmentCount = 0;
            const segmentEntityIds = [];
            let activeHeadSegIdx = -1;
            for (let s = validSegments.length - 1; s >= 0; s -= 1) {
              if (validSegments[s].kind === 'OBSERVED') {
                activeHeadSegIdx = s;
                break;
              }
            }
            if (activeHeadSegIdx < 0) activeHeadSegIdx = validSegments.length - 1;

            // Weld live wake head cleanly into the hull's stern anchor (skip welding inside
            // 165 m clearance zone when drifting/weathervaning at SOG < 3.5 kt)
            if (hasMeshHead && !isDriftingVessel && validSegments[activeHeadSegIdx]) {
              const headPositions = validSegments[activeHeadSegIdx].positions;
              const lastV = headPositions[headPositions.length - 1];
              const headDistM =
                Number.isFinite(lastLat) &&
                Number.isFinite(lastLon) &&
                Number.isFinite(sternHeadLat) &&
                Number.isFinite(sternHeadLon)
                  ? olivHaversineM(lastLat, lastLon, sternHeadLat, sternHeadLon)
                  : 0;
              if (headDistM <= 500 && lastV) {
                lastV.x = wakeHeadX;
                lastV.y = wakeHeadY;
                lastV.z = wakeHeadZ;
                lastPosRef = lastV;
              } else if (scratchOffset < OLIV_MAX_TRAIL_POINTS) {
                const slot =
                  olivVesselScratch[scratchOffset] ||
                  (typeof Cesium.Cartesian3 === 'function'
                    ? new Cesium.Cartesian3()
                    : { x: 0, y: 0, z: 0 });
                slot.x = wakeHeadX;
                slot.y = wakeHeadY;
                slot.z = wakeHeadZ;
                olivVesselScratch[scratchOffset] = slot;
                scratchOffset += 1;
                headPositions.push(slot);
                totalRenderedPoints += 1;
                lastPosRef = slot;
              } else if (lastV) {
                lastV.x = wakeHeadX;
                lastV.y = wakeHeadY;
                lastV.z = wakeHeadZ;
                lastPosRef = lastV;
              }
              if (Number.isFinite(sternHeadLat)) lastLat = sternHeadLat;
              if (Number.isFinite(sternHeadLon)) lastLon = sternHeadLon;
            }

            let lastSegId = lineId;
            let lastSegPositions = null;
            let lastSegDynamic = false;
            const camPosNow =
              viewer?.camera?.positionWC || viewer?.camera?.position || null;
            for (let s = 0; s < validSegments.length; s += 1) {
              const seg = validSegments[s];
              const segId = s === 0 ? lineId : lineId + '-seg-' + s;
              const isEstimated = seg.kind === 'ESTIMATED_CHANNEL';
              const isDimPreReversal = seg.kind === 'PRE_REVERSAL_DIM';
              if (isEstimated) estimatedChannelCount += 1;
              else if (isDimPreReversal) dimSegmentCount += 1;
              else observedSegmentCount += 1;
              const segColor = isDimPreReversal
                ? olivCssColor('#94A3B8', 0.22)
                : olivCssColor(isEstimated ? '#38BDF8' : trailHex, isEstimated ? 0.82 : 1.0);
              const segDepthFailMat = isDimPreReversal
                ? olivCssColor('#94A3B8', 0.14)
                : olivCssColor(
                    isEstimated ? '#38BDF8' : trailHex,
                    isEstimated ? 0.48 : 0.62,
                  );
              const segMaterial =
                isEstimated && typeof Cesium.PolylineDashMaterialProperty === 'function'
                  ? new Cesium.PolylineDashMaterialProperty({
                      color: segColor,
                      dashLength: 14,
                    })
                  : segColor;
              // Pre-clip vertices against the 0.9995 WGS84 globe horizon BEFORE geometry emission
              const visiblePositions = [];
              for (let vi = 0; vi < seg.positions.length; vi += 1) {
                const vp = seg.positions[vi];
                if (
                  !camPosNow ||
                  !Number.isFinite(camPosNow.x) ||
                  olivIsVesselWakeVertexVisible(camPosNow, vp)
                ) {
                  visiblePositions.push(vp);
                }
              }
              if (visiblePositions.length < 2) {
                visiblePositions.length = 0;
              }
              const useDynamicPos =
                typeof Cesium.CallbackProperty === 'function';
              const segPosProp = useDynamicPos
                ? new Cesium.CallbackProperty(() => visiblePositions, false)
                : visiblePositions;
              let underwakeEnt = null;
              // Phase 3B.1 / 3B.3: subtle concentric slate under-wake with translucent depthFailMaterial
              if (!isEstimated && !isDimPreReversal) {
                const underwakeId = segId + '-underwake';
                underwakeEnt = viewer.entities.add({
                  id: underwakeId,
                  name: 'Vessel Under-Wake ' + String(id || ''),
                  show: visiblePositions.length >= 2,
                  polyline: {
                    positions: segPosProp,
                    width: 5.6,
                    material: olivCssColor('#334155', 0.42),
                    depthFailMaterial: olivCssColor('#334155', 0.22),
                    clampToGround: false,
                    ...(Cesium.ArcType?.GEODESIC !== undefined
                      ? { arcType: Cesium.ArcType.GEODESIC }
                      : {}),
                  },
                });
                olivVesselSegmentEntityIds.add(underwakeId);
                underwakeSegmentCount += 1;
              }
              const mainSegEnt = viewer.entities.add({
                id: segId,
                name: \`Vessel \${isEstimated ? 'Estimated Fairway' : isDimPreReversal ? 'Pre-Turn Wake' : 'Departure Wake'} \${id}\`.trim(),
                show: visiblePositions.length >= 2,
                polyline: {
                  positions: segPosProp,
                  width: isDimPreReversal ? 1.8 : isEstimated ? 2.4 : 2.6,
                  material: segMaterial,
                  depthFailMaterial: segDepthFailMat,
                  clampToGround: false,
                  ...(Cesium.ArcType?.GEODESIC !== undefined
                    ? { arcType: Cesium.ArcType.GEODESIC }
                    : {}),
                },
              });
              olivVesselSegmentEntityIds.add(segId);
              segmentEntityIds.push(segId);
              olivVesselSegmentRecords.push({
                kind: seg.kind,
                trailHex,
                entity: mainSegEnt,
                underwakeEntity: underwakeEnt,
                fullPositions: seg.positions,
                visiblePositions,
              });
              if (s === activeHeadSegIdx) {
                lastSegId = segId;
                lastSegPositions = seg.positions;
                lastSegDynamic = useDynamicPos;
              }
            }
            // Phase 3B.3.1 (1A): Optional short (<= 1.8 km) subtle dashed amber/white
            // forward COG heading leader strictly for underway selected vessels (>= 2.0 kt),
            // visually distinct from the solid cyan historical aft wake.
            let hasForwardCogLeader = false;
            let forwardCogLeaderLengthM = 0;
            const effSpdKt = Number(vesselSpeedKt);
            const leaderBaseLat = Number.isFinite(meshHeadLat) ? meshHeadLat : lastLat;
            const leaderBaseLon = Number.isFinite(meshHeadLon) ? meshHeadLon : lastLon;
            if (
              Number.isFinite(effSpdKt) &&
              effSpdKt >= 2.0 &&
              effVesselHdg !== null &&
              Number.isFinite(leaderBaseLat) &&
              Number.isFinite(leaderBaseLon) &&
              typeof Cesium.Cartesian3?.fromDegrees === 'function'
            ) {
              forwardCogLeaderLengthM = Math.round(
                Math.min(
                  OLIV_VESSEL_COG_LEADER_MAX_M,
                  Math.max(350, effSpdKt * 0.514444 * 180),
                ),
              );
              const hRad = (effVesselHdg * Math.PI) / 180;
              const cosLat = Math.max(
                0.05,
                Math.cos((leaderBaseLat * Math.PI) / 180),
              );
              const bowLat =
                leaderBaseLat +
                ((effHalfHullM * Math.cos(hRad)) / 111320);
              const bowLon = olivWrapLon180(
                leaderBaseLon +
                  ((effHalfHullM * Math.sin(hRad)) / (111320 * cosLat)),
              );
              const tipLat =
                bowLat + (forwardCogLeaderLengthM * Math.cos(hRad)) / 111320;
              const tipLon = olivWrapLon180(
                bowLon +
                  (forwardCogLeaderLengthM * Math.sin(hRad)) / (111320 * cosLat),
              );
              const cogId = lineId + '-cog-leader';
              const cogColor = olivCssColor('#FCD34D', 0.62);
              const cogMaterial =
                typeof Cesium.PolylineDashMaterialProperty === 'function'
                  ? new Cesium.PolylineDashMaterialProperty({
                      color: cogColor,
                      gapColor: olivCssColor('#F8FAFC', 0.0),
                      dashLength: 10,
                    })
                  : cogColor;
              viewer.entities.add({
                id: cogId,
                name: 'Vessel Heading Leader ' + String(id || ''),
                polyline: {
                  positions: [
                    Cesium.Cartesian3.fromDegrees(bowLon, bowLat, hVesselWake),
                    Cesium.Cartesian3.fromDegrees(tipLon, tipLat, hVesselWake),
                  ],
                  width: 1.6,
                  material: cogMaterial,
                  depthFailMaterial: olivCssColor('#FCD34D', 0.34),
                  clampToGround: false,
                  ...(Cesium.ArcType?.GEODESIC !== undefined
                    ? { arcType: Cesium.ArcType.GEODESIC }
                    : {}),
                },
              });
              olivVesselSegmentEntityIds.add(cogId);
              hasForwardCogLeader = true;
            }
            const finalVesselVert =
              lastSegPositions && lastSegPositions.length >= 2
                ? lastSegPositions[lastSegPositions.length - 1]
                : lastPosRef;
            if (lastSegPositions && lastSegPositions.length >= 2) {
              olivActiveTrailHeadRef.vessel = {
                id: String(id || ''),
                idLower,
                entityId: lastSegId,
                positions: lastSegPositions,
                allSegments: validSegments,
                dynamicProperty: lastSegDynamic,
                waterlineHeightM: hVesselWake,
                halfHullLengthM: effHalfHullM,
                headingDeg: effVesselHdg,
                hadLiveLayerSelection,
                lastX: Number(finalVesselVert?.x) || 0,
                lastY: Number(finalVesselVert?.y) || 0,
                lastZ: Number(finalVesselVert?.z) || 0,
              };
            }
            // Compute projected wake length in screen px so very short wakes (< 28 px or < 1.5 km)
            // hide departure markers and never crowd the vessel hull icon.
            let wakeScreenLenPx = Infinity;
            const wakeProjector =
              viewer?.scene &&
              (Cesium.SceneTransforms?.worldToWindowCoordinates ||
                Cesium.SceneTransforms?.wgs84ToWindowCoordinates);
            if (typeof wakeProjector === 'function' && firstPosRef && lastPosRef) {
              try {
                const pA = wakeProjector(viewer.scene, firstPosRef, olivWakeScreenA);
                const pB = wakeProjector(viewer.scene, lastPosRef, olivWakeScreenB);
                if (
                  pA &&
                  pB &&
                  Number.isFinite(pA.x) &&
                  Number.isFinite(pA.y) &&
                  Number.isFinite(pB.x) &&
                  Number.isFinite(pB.y)
                ) {
                  wakeScreenLenPx = Math.hypot(pB.x - pA.x, pB.y - pA.y);
                }
              } catch {
                wakeScreenLenPx = Infinity;
              }
            }
            const effectiveHideStartDot =
              Boolean(hideStartDot) ||
              Boolean(omitDepBanner) ||
              (Number.isFinite(totalWakeLengthKm) && totalWakeLengthKm < 1.5) ||
              (Number.isFinite(wakeScreenLenPx) && wakeScreenLenPx < 28);
            let hasDepBanner = false;
            let hasStartDot = false;
            // Stage 3.0.9: Never render a circular ring/dot at arbitrary mid-ocean pickup P_0
            // (LS CYAN PHOENIX fix); show departure dot + banner ONLY for verified port departures.
            if (
              !omitDepBanner &&
              !effectiveHideStartDot &&
              firstLat !== null &&
              firstLon !== null
            ) {
              const originDist = olivDistanceCondition(0, 6_000_000);
              const offX = Number.isFinite(originPixelOffset?.x) ? originPixelOffset.x : 22;
              const offY = Number.isFinite(originPixelOffset?.y) ? originPixelOffset.y : -22;
              hasDepBanner = true;
              hasStartDot = true;
              const depPos = Cesium.Cartesian3.fromDegrees(
                firstLon,
                firstLat,
                hVesselWake,
                undefined,
                olivTakeoffPillWorldPos,
              );
              olivTakeoffPinEntity = viewer.entities.add({
                id: originId,
                name: originLabel || 'Departure Origin',
                position: depPos,
                point: {
                  pixelSize: 7,
                  color: olivCssColor(trailHex, 1),
                  outlineColor: olivCssColor('#080C14', 1),
                  outlineWidth: 2,
                  eyeOffset: olivEyeOffset(-12),
                  disableDepthTestDistance: Number.POSITIVE_INFINITY,
                },
                label: { // i18n-ignore: O.L.I.V. vessel departure origin label
                  text: originLabel || 'DEPARTURE', // i18n-ignore: O.L.I.V. vessel departure origin label
                  font: '700 10px ui-monospace, monospace',
                  fillColor: olivCssColor(trailHex, 1),
                  showBackground: true,
                  backgroundColor: olivCssColor('#080C14', 0.88),
                  eyeOffset: olivEyeOffset(-12),
                  disableDepthTestDistance: Number.POSITIVE_INFINITY,
                  ...(originDist ? { distanceDisplayCondition: originDist } : {}),
                  ...(typeof Cesium.Cartesian2 === 'function'
                    ? { pixelOffset: new Cesium.Cartesian2(offX, offY) }
                    : {}),
                },
              });
              olivTakeoffPillActive = true;
              olivTakeoffPillLabel = String(originLabel || 'DEPARTURE');
              olivTakeoffPillWidthPx = Math.max(58, olivTakeoffPillLabel.length * 7 + 16);
              olivTakeoffPillHeightPx = 22;
              olivTakeoffPillOffX = offX;
              olivTakeoffPillOffY = offY;
              olivSyncOriginPillOcclusionRect();
            }
            const clippedWakeCount = olivUpdateVesselWakeHorizonClip();
            olivCraftBackfillState.vessel = {
              kind: 'vessel',
              id: String(id || ''),
              pointCount: totalRenderedPoints,
              segmentCount: validSegments.length,
              observedSegmentCount,
              estimatedChannelCount,
              dimSegmentCount,
              underwakeSegmentCount,
              segmentEntityIds,
              stockTrailSuppressed: true,
              duplicateGroundShadowCount: 0,
              source: String(source || ''),
              color: trailHex,
              originLabel: String(originLabel || ''),
              hasOriginArc: false,
              originArcLabel: '',
              hasTrackStartBanner: hasDepBanner,
              hasDepBanner,
              hasStartDot,
              anchoredOnly: false,
              hideStartDot: effectiveHideStartDot,
              totalWakeLengthKm: Number.isFinite(totalWakeLengthKm)
                ? Number(totalWakeLengthKm.toFixed(3))
                : null,
              wakeScreenLenPx: Number.isFinite(wakeScreenLenPx)
                ? Math.round(wakeScreenLenPx)
                : null,
              isAton: false,
              hasAnchoredBillboard: false,
              statusBadge: String(statusBadge || ''),
              clampToGround: false,
              waterlineHeightM: Math.round(hVesselWake * 100) / 100,
              wakeWaterClearanceM: OLIV_VESSEL_WAKE_MIN_CLEARANCE_M,
              wakeWaterlineAnchorOffsetM: OLIV_VESSEL_WAKE_WATERLINE_OFFSET_M,
              wakeRenderMode: olivVesselWakePrimitive
                ? 'primitive_depth_test_disabled'
                : 'entity_fallback',
              wakeDepthTestEnabled: !olivVesselWakePrimitive,
              hasForwardCogLeader,
              forwardCogLeaderLengthM,
              forwardCogLeaderMaxM: OLIV_VESSEL_COG_LEADER_MAX_M,
              hasDepthFailMaterial: true,
              wakeHorizonClippedVertexCount: clippedWakeCount,
              finalVertexAltM: Math.round(hVesselWake * 100) / 100,
              finalVertexLat: lastLat,
              finalVertexLon: lastLon,
              finalVertexCartesian: finalVesselVert
                ? {
                    x: finalVesselVert.x,
                    y: finalVesselVert.y,
                    z: finalVesselVert.z,
                  }
                : null,
              headSyncCount: 0,
              liveMeshLocked: hasMeshHead || Boolean(lastSegPositions),
              updatedAt: Date.now(),
            };
            viewer.scene?.requestRender?.();
            return totalRenderedPoints;
          }

          // Helper to register the <ORIGIN> DEP airport marker, WGS84 horizon visibility gate & zero-alloc screen occlusion bbox
          const attachOriginAirportMarker = (arcObj, fromAltM, arcLabel) => {
            const depDist = olivDistanceCondition(0, 12_000_000);
            const worldPos = Cesium.Cartesian3.fromDegrees(
              arcObj.fromLon,
              arcObj.fromLat,
              fromAltM,
              undefined,
              olivOriginPillWorldPos,
            );
            olivDepPinEntity = viewer.entities.add({
              id: depPinId,
              name: arcLabel,
              position: worldPos,
              point: {
                pixelSize: 8,
                color: olivCssColor(arcObj.color || '#F59E0B', 1),
                outlineColor: olivCssColor('#080C14', 1),
                outlineWidth: 2,
                heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
                eyeOffset: olivEyeOffset(-12),
                disableDepthTestDistance: Number.POSITIVE_INFINITY,
              },
              label: { // i18n-ignore: O.L.I.V. departure airport marker
                text: arcLabel, // i18n-ignore: O.L.I.V. departure airport marker
                font: '700 10px ui-monospace, monospace',
                fillColor: olivCssColor(arcObj.color || '#F59E0B', 1),
                showBackground: true,
                backgroundColor: olivCssColor('#080C14', 0.9),
                heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
                eyeOffset: olivEyeOffset(-12),
                disableDepthTestDistance: Number.POSITIVE_INFINITY,
                ...(depDist ? { distanceDisplayCondition: depDist } : {}),
                ...(typeof Cesium.Cartesian2 === 'function'
                  ? { pixelOffset: new Cesium.Cartesian2(0, -18) }
                  : {}),
              },
            });
            olivOriginPillActive = true;
            olivOriginPillLabel = arcLabel;
            olivOriginPillWidthPx = Math.max(54, arcLabel.length * 7 + 16);
            olivOriginPillHeightPx = 22;
            olivUpdateDepHorizonVisibility();
            olivSyncOriginPillOcclusionRect();
          };

          const hasLiveCartesian =
            finalCartesian &&
            Number.isFinite(finalCartesian.x) &&
            Number.isFinite(finalCartesian.y) &&
            Number.isFinite(finalCartesian.z);

          // Stage 3.0.5 / 3.0.6 / 3.0.8 — 1-Point Direct Origin-Arc Continuity (CES740 & JST185 Fix):
          // When 0 distinct prior breadcrumbs (>= 60 m from P_icon) exist and a validated
          // ORIGIN DEP airport resolves, draw ONLY the 3D geodesic-shell dashed arc directly
          // from ORIGIN to P_mesh, clipped at Earth's sea-level surface subpoint limb.
          if (
            directOriginArcToIcon &&
            originArc &&
            Number.isFinite(originArc.fromLat) &&
            Number.isFinite(originArc.fromLon)
          ) {
            const targetLat = Number.isFinite(finalPosition?.lat)
              ? finalPosition.lat
              : Number.isFinite(originArc.toLat)
                ? originArc.toLat
                : points[0]?.lat;
            const targetLon = Number.isFinite(finalPosition?.lon)
              ? finalPosition.lon
              : Number.isFinite(originArc.toLon)
                ? originArc.toLon
                : points[0]?.lon;
            const targetAltM = Math.max(
              0,
              Number.isFinite(meshAltitudeM)
                ? meshAltitudeM
                : Number.isFinite(finalPosition?.renderAltM)
                  ? finalPosition.renderAltM
                  : Number.isFinite(finalPosition?.altMeters)
                    ? finalPosition.altMeters
                    : Number.isFinite(originArc.toAltMeters)
                      ? originArc.toAltMeters
                      : 0,
            );
            if (Number.isFinite(targetLat) && Number.isFinite(targetLon)) {
              olivSuppressStockTrail('aircraft', true);
              const originArcLabel = String(originArc.label || 'DEP');
              const arcColor = olivCssColor(originArc.color || '#F59E0B', 0.88);
              const dashMaterial =
                typeof Cesium.PolylineDashMaterialProperty === 'function'
                  ? new Cesium.PolylineDashMaterialProperty({
                      color: arcColor,
                      dashLength: 16,
                    })
                  : arcColor;
              const fromAltM = Number.isFinite(originArc.fromAltMeters)
                ? Math.max(0, originArc.fromAltMeters)
                : 0;
              const climbArc = olivBuildSmooth3DOriginArc(
                originArc.fromLat,
                originArc.fromLon,
                fromAltM,
                targetLat,
                targetLon,
                targetAltM,
                null,
              );
              const arcPositions = climbArc.cartesians;
              if (hasLiveCartesian && arcPositions.length > 0) {
                const tip = arcPositions[arcPositions.length - 1];
                tip.x = finalCartesian.x;
                tip.y = finalCartesian.y;
                tip.z = finalCartesian.z;
              }
              olivOriginArcMeta.active = true;
              olivOriginArcMeta.entityId = originArcId;
              const clipStats = olivUpdateOriginArcHorizonClip();
              const arcPositionsProp =
                typeof Cesium.CallbackProperty === 'function'
                  ? new Cesium.CallbackProperty(
                      () => olivOriginArcVisiblePositions,
                      false,
                    )
                  : olivOriginArcVisiblePositions;
              viewer.entities.add({
                id: originArcId,
                name: \`Departure Origin Arc \${originArcLabel}\`,
                show: olivOriginArcVisiblePositions.length >= 2,
                polyline: {
                  positions: arcPositionsProp,
                  width: 2.2,
                  material: dashMaterial,
                  clampToGround: false,
                  ...(Cesium.ArcType?.GEODESIC !== undefined
                    ? { arcType: Cesium.ArcType.GEODESIC }
                    : {}),
                },
              });
              attachOriginAirportMarker(originArc, fromAltM, originArcLabel);
              const tipV = arcPositions[arcPositions.length - 1];
              olivActiveTrailHeadRef.aircraft = {
                id: String(id || ''),
                idLower,
                directOriginArc: true,
                dynamicProperty: typeof Cesium.CallbackProperty === 'function',
                hadLiveLayerSelection,
                entityId: originArcId,
                fromLat: originArc.fromLat,
                fromLon: originArc.fromLon,
                fromAltM,
                positions: arcPositions,
                lastX: Number(tipV?.x) || 0,
                lastY: Number(tipV?.y) || 0,
                lastZ: Number(tipV?.z) || 0,
              };
              olivCraftBackfillState.aircraft = {
                kind: 'aircraft',
                id: String(id || ''),
                pointCount: 1,
                bandCount: 0,
                bandsUsed: [],
                bandEntityIds: [],
                stockTrailSuppressed: true,
                duplicateGroundShadowCount: 0,
                source: String(source || ''),
                color: trailHex,
                originLabel: String(originLabel || ''),
                hasOriginArc: true,
                hasRunwayRamp: false,
                directOriginArcToIcon: true,
                hasPickupDot: false,
                pickupDotHidden: true,
                originArcLabel,
                originArcVertexCount: arcPositions.length,
                originArcVisibleVertexCount: clipStats.visibleCount,
                originArcClippedVertexCount: clipStats.clippedCount,
                originArcLimbClipped: clipStats.limbClipped,
                originArcStartAltM: Math.round(climbArc.startAltM),
                originArcEndAltM: Math.round(climbArc.endAltM),
                firstVertexAltM: Math.round(targetAltM),
                finalVertexAltM: Math.round(targetAltM),
                finalVertexLat: targetLat,
                finalVertexLon: targetLon,
                finalVertexCartesian: tipV
                  ? { x: tipV.x, y: tipV.y, z: tipV.z }
                  : null,
                matchedMeshAltM: Math.round(targetAltM),
                altitudeScale: Number.isFinite(altitudeScale) ? altitudeScale : 1,
                liveMeshLocked: true,
                hasTrackStartBanner: false,
                anchoredOnly: false,
                hasAnchoredBillboard: false,
                depMarkerHorizonOccluded: olivDepHorizonOccluded,
                isDepMarkerVisible: !olivDepHorizonOccluded,
                statusBadge: String(statusBadge || ''),
                headSyncCount: 0,
                updatedAt: Date.now(),
              };
              viewer.scene?.requestRender?.();
              return 1;
            }
          }

          // Aircraft 3D 4-band barometric-exact trail + 4 pre-allocated Hermite live-tail band slots
          if (!Array.isArray(points) || points.length < 2) {
            olivSuppressStockTrail('aircraft', false);
            olivCraftBackfillState.aircraft = null;
            viewer.scene?.requestRender?.();
            return 0;
          }
          const samplePointsList = (srcPts) => {
            const total = srcPts.length;
            const out = [];
            if (total > OLIV_MAX_TRAIL_POINTS) {
              const step = (total - 1) / (OLIV_MAX_TRAIL_POINTS - 1);
              for (let i = 0; i < OLIV_MAX_TRAIL_POINTS; i += 1) {
                const idx =
                  i === OLIV_MAX_TRAIL_POINTS - 1 ? total - 1 : Math.floor(i * step);
                out.push(srcPts[idx]);
              }
            } else {
              for (let i = 0; i < total; i += 1) out.push(srcPts[i]);
            }
            return out;
          };
          const sampledPts = samplePointsList(points);
          const fullBuilt = olivBuild4BandAircraftSegments(sampledPts, {
            altitudeOffsetM,
            altitudeScale,
            meshAltitudeM,
            meshBaroAltM,
            finalPosition,
          });
          if (fullBuilt.points.length < 2) {
            olivSuppressStockTrail('aircraft', false);
            olivCraftBackfillState.aircraft = null;
            viewer.scene?.requestRender?.();
            return 0;
          }

          // Resolve exact P_mesh coordinates and static spline points ending at P_anchor (>= 150 m clearance)
          const meshPt = fullBuilt.points[fullBuilt.points.length - 1];
          const meshLat = meshPt.lat;
          const meshLon = meshPt.lon;
          const meshAlt = Math.max(
            0,
            Number.isFinite(meshAltitudeM) ? meshAltitudeM : meshPt.alt,
          );
          const meshBaroAlt = Math.max(
            0,
            Number.isFinite(meshBaroAltM)
              ? meshBaroAltM
              : Number.isFinite(meshPt.baroAlt)
                ? meshPt.baroAlt
                : meshAlt,
          );
          let staticBuilt = null;
          let anchorPt = null;
          if (Array.isArray(staticPoints) && staticPoints.length >= 2) {
            staticBuilt = olivBuild4BandAircraftSegments(
              samplePointsList(staticPoints),
              { altitudeOffsetM, altitudeScale },
            );
            anchorPt =
              staticBuilt.points[staticBuilt.points.length - 1] ||
              fullBuilt.points[0];
          } else if (Array.isArray(staticPoints) && staticPoints.length === 1) {
            const sp0 = staticPoints[0];
            const rawAlt0 = Math.max(
              0,
              Number.isFinite(sp0?.renderAltM)
                ? sp0.renderAltM
                : Number.isFinite(sp0?.altMeters)
                  ? sp0.altMeters
                  : Number(sp0?.alt) || 0,
            );
            const alreadyEllip0 =
              Number.isFinite(sp0?.renderAltM) ||
              sp0?.altDatum === 'ellipsoidal' ||
              sp0?.source === 'rendered_icon_lock';
            const scaledAlt0 =
              sp0?.onGround === true || alreadyEllip0
                ? rawAlt0
                : Math.max(
                    0,
                    rawAlt0 *
                      (Number.isFinite(altitudeScale) && altitudeScale > 0
                        ? altitudeScale
                        : 1) +
                      (Number.isFinite(altitudeOffsetM) ? altitudeOffsetM : 0),
                  );
            const baroAlt0 = olivExtractPointBaroM(
              sp0,
              Number.isFinite(sp0?.altMeters) ? sp0.altMeters : rawAlt0,
            );
            anchorPt = {
              lat: Number.isFinite(sp0?.lat) ? sp0.lat : fullBuilt.points[0].lat,
              lon: olivWrapLon180(
                Number.isFinite(sp0?.lon) ? sp0.lon : fullBuilt.points[0].lon,
              ),
              alt: scaledAlt0,
              baroAlt: baroAlt0,
              rawAlt: baroAlt0,
            };
            staticBuilt = {
              points: [anchorPt],
              bands: [],
              insertedBoundaryCount: 0,
            };
          } else {
            // Trim trailing vertices within < 150 m of P_mesh so P_anchor stays clear of P_mesh
            let staticEnd = fullBuilt.points.length - 1;
            while (staticEnd > 1) {
              const cand = fullBuilt.points[staticEnd - 1];
              if (olivHaversineM(cand.lat, cand.lon, meshLat, meshLon) < 150) {
                staticEnd -= 1;
              } else {
                break;
              }
            }
            const trimmedStatic = fullBuilt.points.slice(0, staticEnd);
            anchorPt =
              trimmedStatic[trimmedStatic.length - 1] || fullBuilt.points[0];
            staticBuilt =
              trimmedStatic.length >= 2
                ? olivBuild4BandAircraftSegments(
                    trimmedStatic.map((p) => ({
                      lat: p.lat,
                      lon: p.lon,
                      altMeters: p.alt,
                      renderAltM: p.alt,
                      baroAltM: p.baroAlt,
                      altDatum: 'ellipsoidal',
                    })),
                    { altitudeOffsetM: 0, altitudeScale: 1 },
                  )
                : { points: trimmedStatic, bands: [], insertedBoundaryCount: 0 };
          }

          // Authoritative O.L.I.V. 4-band 3D flight trail active -> suppress stock duplicate track & shadows
          olivSuppressStockTrail('aircraft', true);

          olivAircraftBandRecords.length = 0;
          let scratchIdx = 0;
          const bandEntityIds = [];
          const bandsUsed = [];
          for (let b = 0; b < staticBuilt.bands.length; b += 1) {
            const seg = staticBuilt.bands[b];
            const bandPositions = [];
            const bandAlts = [];
            for (let j = 0; j < seg.points.length; j += 1) {
              const bp = seg.points[j];
              const existing =
                scratchIdx < OLIV_MAX_TRAIL_POINTS ? olivAircraftScratch[scratchIdx] : null;
              const pos =
                existing && typeof Cesium.Cartesian3.fromDegrees === 'function'
                  ? Cesium.Cartesian3.fromDegrees(bp.lon, bp.lat, bp.alt, undefined, existing)
                  : Cesium.Cartesian3.fromDegrees(bp.lon, bp.lat, bp.alt);
              if (scratchIdx < OLIV_MAX_TRAIL_POINTS) {
                olivAircraftScratch[scratchIdx] = pos;
                scratchIdx += 1;
              }
              bandPositions.push(pos);
              bandAlts.push(Number.isFinite(bp.alt) ? bp.alt : 0);
            }
            if (bandPositions.length < 2) continue;
            const visiblePositions = bandPositions.slice();
            const bandId = b === 0 ? lineId : lineId + '-band-' + b;
            const bandColor = olivCssColor(seg.color, 0.94);
            const bandPosProp =
              typeof Cesium.CallbackProperty === 'function'
                ? new Cesium.CallbackProperty(() => visiblePositions, false)
                : visiblePositions;
            const bandEnt = viewer.entities.add({
              id: bandId,
              name: \`Flight Transponder Trail \${id} [band \${seg.band}]\`.trim(),
              polyline: {
                positions: bandPosProp,
                width: 2.8,
                material: bandColor,
                clampToGround: false,
                ...(Cesium.ArcType?.GEODESIC !== undefined
                  ? { arcType: Cesium.ArcType.GEODESIC }
                  : {}),
              },
            });
            if (bandEnt) {
              olivAircraftBandRecords.push({
                entity: bandEnt,
                fullPositions: bandPositions,
                fullAlts: bandAlts,
                visiblePositions,
              });
            }
            olivAircraftBandEntityIds.add(bandId);
            bandEntityIds.push(bandId);
            if (!bandsUsed.includes(seg.color)) bandsUsed.push(seg.color);
          }
          const trailSilhouetteClippedVertexCount =
            olivUpdateAircraftTrailSilhouetteClip();

          // Stage 3.0.8 — 4 Pre-Allocated Live-Tail Band Slots (8PO baro mountain split):
          // Ensures the 4 live-tail polyline primitives exist (allocated ONCE at init)
          // and splits P_anchor -> P_mesh strictly by baroAltM with ZERO per-frame allocs.
          olivEnsureLiveTailBandEntities();
          Cesium.Cartesian3.fromDegrees(
            anchorPt.lon,
            anchorPt.lat,
            anchorPt.alt,
            undefined,
            olivLiveTailAnchorEcef,
          );
          const aLatR = (anchorPt.lat * Math.PI) / 180;
          const aLonR = (anchorPt.lon * Math.PI) / 180;
          const sinLat = Math.sin(aLatR);
          const cosLat = Math.cos(aLatR);
          const sinLon = Math.sin(aLonR);
          const cosLon = Math.cos(aLonR);
          olivLiveTailEast.x = -sinLon;
          olivLiveTailEast.y = cosLon;
          olivLiveTailEast.z = 0;
          olivLiveTailNorth.x = -sinLat * cosLon;
          olivLiveTailNorth.y = -sinLat * sinLon;
          olivLiveTailNorth.z = cosLat;
          olivLiveTailUp.x = cosLat * cosLon;
          olivLiveTailUp.y = cosLat * sinLon;
          olivLiveTailUp.z = sinLat;

          let resolvedAnchorBrgRad = Number.isFinite(anchorBearingDeg)
            ? (((anchorBearingDeg % 360) + 360) % 360) * 0.017453292519943295
            : NaN;
          if (!Number.isFinite(resolvedAnchorBrgRad) && staticBuilt.points.length >= 2) {
            for (let s = staticBuilt.points.length - 2; s >= 0; s -= 1) {
              const prevSp = staticBuilt.points[s];
              if (olivHaversineM(prevSp.lat, prevSp.lon, anchorPt.lat, anchorPt.lon) >= 20) {
                const dE =
                  olivShortestDeltaLon(prevSp.lon, anchorPt.lon) *
                  Math.max(1e-4, Math.cos((anchorPt.lat * Math.PI) / 180));
                const dN = anchorPt.lat - prevSp.lat;
                resolvedAnchorBrgRad = Math.atan2(dE, dN);
                break;
              }
            }
          }

          if (hasLiveCartesian) {
            olivLiveMeshScratch.x = finalCartesian.x;
            olivLiveMeshScratch.y = finalCartesian.y;
            olivLiveMeshScratch.z = finalCartesian.z;
          } else {
            Cesium.Cartesian3.fromDegrees(
              meshLon,
              meshLat,
              meshAlt,
              undefined,
              olivLiveMeshScratch,
            );
          }

          const initCourseDeg = Number.isFinite(liveTrackDeg)
            ? liveTrackDeg
            : globalThis.__OLIV_READ_SELECTED_AIRCRAFT_COURSE__?.();
          const anchorBaroAlt = Number.isFinite(anchorPt.baroAlt)
            ? anchorPt.baroAlt
            : anchorPt.alt;
          const anchorTimeSec = Number.isFinite(anchorPt.t) ? anchorPt.t : NaN;
          const meshTimeSec = Number.isFinite(finalPosition?.t)
            ? finalPosition.t
            : NaN;
          const anchorDtSec =
            Number.isFinite(anchorTimeSec) && Number.isFinite(meshTimeSec)
              ? Math.max(0, meshTimeSec - anchorTimeSec)
              : NaN;
          olivActiveTrailHeadRef.aircraft = {
            id: String(id || ''),
            idLower,
            directOriginArc: false,
            isHermiteLiveTail: true,
            dynamicProperty: typeof Cesium.CallbackProperty === 'function',
            hadLiveLayerSelection,
            entityId: OLIV_LIVE_TAIL_BAND_IDS[olivAltBandIndex(meshBaroAlt)],
            positions: olivLiveTailPositions,
            anchorBearingRad: resolvedAnchorBrgRad,
            anchorTimeSec,
            anchorDtSec,
            anchorBaroAltM: anchorBaroAlt,
            liveBaroAltM: meshBaroAlt,
            activeBandsMask: 0,
            liveTrackDeg: Number.isFinite(initCourseDeg) ? initCourseDeg : NaN,
            lastX: olivLiveMeshScratch.x,
            lastY: olivLiveMeshScratch.y,
            lastZ: olivLiveMeshScratch.z,
          };
          olivFillHermiteLiveTailInPlace(
            olivActiveTrailHeadRef.aircraft,
            olivLiveMeshScratch.x,
            olivLiveMeshScratch.y,
            olivLiveMeshScratch.z,
            initCourseDeg,
            meshBaroAlt,
          );
          const liveTailActiveBands = [];
          const bandIterOrder =
            anchorBaroAlt > meshBaroAlt ? [3, 2, 1, 0] : [0, 1, 2, 3];
          for (let oi = 0; oi < bandIterOrder.length; oi += 1) {
            const b = bandIterOrder[oi];
            if (olivLiveTailBandCounts[b] >= 2) {
              const bColor = OLIV_ALT_BAND_COLORS[b];
              liveTailActiveBands.push(b);
              bandEntityIds.push(OLIV_LIVE_TAIL_BAND_IDS[b]);
              if (!bandsUsed.includes(bColor)) bandsUsed.push(bColor);
            }
          }
          const finalTipVec = olivLiveTailPositions[OLIV_LIVE_TAIL_VERTS - 1];

          const firstPt =
            staticBuilt.points[0] || fullBuilt.points[0];
          const firstLat = firstPt.lat;
          const firstLon = firstPt.lon;
          const firstAlt = firstPt.alt;
          const firstBaroAlt = Number.isFinite(firstPt.baroAlt)
            ? firstPt.baroAlt
            : firstAlt;

          let hasOriginArc = false;
          let hasRunwayRamp = false;
          let originArcLabel = '';
          let originArcVertexCount = 0;
          let originArcVisibleVertexCount = 0;
          let originArcClippedVertexCount = 0;
          let originArcLimbClipped = false;
          let originArcStartAltM = 0;
          let originArcEndAltM = 0;
          if (
            originArc &&
            Number.isFinite(originArc.fromLat) &&
            Number.isFinite(originArc.fromLon) &&
            Number.isFinite(originArc.toLat) &&
            Number.isFinite(originArc.toLon)
          ) {
            hasOriginArc = true;
            originArcLabel = String(originArc.label || 'DEP');
            const arcColor = olivCssColor(originArc.color || '#F59E0B', 0.88);
            const dashMaterial =
              typeof Cesium.PolylineDashMaterialProperty === 'function'
                ? new Cesium.PolylineDashMaterialProperty({
                    color: arcColor,
                    dashLength: 16,
                  })
                : arcColor;
            // Interpolate smooth 150 km climb onto constant-altitude geodesic shell
            // and clip far-side vertices using sea-level surface subpoints (JST185 fix).
            const fromAltM = Number.isFinite(originArc.fromAltMeters)
              ? Math.max(0, originArc.fromAltMeters)
              : 0;
            const toAltM = firstAlt;
            const climbArc = olivBuildSmooth3DOriginArc(
              originArc.fromLat,
              originArc.fromLon,
              fromAltM,
              firstLat,
              firstLon,
              toAltM,
              null,
            );
            originArcVertexCount = climbArc.cartesians.length;
            originArcStartAltM = climbArc.startAltM;
            originArcEndAltM = climbArc.endAltM;
            olivOriginArcMeta.active = true;
            olivOriginArcMeta.entityId = originArcId;
            const clipStats = olivUpdateOriginArcHorizonClip();
            originArcVisibleVertexCount = clipStats.visibleCount;
            originArcClippedVertexCount = clipStats.clippedCount;
            originArcLimbClipped = clipStats.limbClipped;
            const arcPositionsProp =
              typeof Cesium.CallbackProperty === 'function'
                ? new Cesium.CallbackProperty(
                    () => olivOriginArcVisiblePositions,
                    false,
                  )
                : olivOriginArcVisiblePositions;
            viewer.entities.add({
              id: originArcId,
              name: \`Departure Origin Arc \${originArcLabel}\`,
              show: olivOriginArcVisiblePositions.length >= 2,
              polyline: {
                positions: arcPositionsProp,
                width: 2.2,
                material: dashMaterial,
                clampToGround: false,
                ...(Cesium.ArcType?.GEODESIC !== undefined
                  ? { arcType: Cesium.ArcType.GEODESIC }
                  : {}),
              },
            });
            attachOriginAirportMarker(originArc, fromAltM, originArcLabel);
          } else if (
            runwayOriginMarker &&
            Number.isFinite(runwayOriginMarker.lat) &&
            Number.isFinite(runwayOriginMarker.lon)
          ) {
            // Stage 3.0.8 — 4-Band TMA Runway Climb Ramp Origin Marker (TGW59 MEL DEP fix):
            // The 4-band runway climb ramp starts on the runway, so mount the <ORIGIN> DEP
            // airport marker cleanly without drawing a redundant dashed arc.
            hasRunwayRamp = true;
            originArcLabel = String(
              runwayOriginMarker.label || \`\${runwayOriginMarker.code || 'DEP'} DEP\`,
            );
            attachOriginAirportMarker(
              {
                fromLat: runwayOriginMarker.lat,
                fromLon: runwayOriginMarker.lon,
                color: '#F59E0B',
              },
              0,
              originArcLabel,
            );
          }

          let hasTrackStartBanner = false;
          let hasPickupDot = false;
          const hideBulkyBanner =
            omitTrackStartBanner ||
            hasOriginArc ||
            hasRunwayRamp ||
            String(originLabel || '').includes('TRACK START');
          const originDist = olivDistanceCondition(0, 6_000_000);
          const offX = Number.isFinite(originPixelOffset?.x) ? originPixelOffset.x : 18;
          const offY = Number.isFinite(originPixelOffset?.y) ? originPixelOffset.y : -22;
          const startBandHex =
            OLIV_ALT_BAND_COLORS[olivAltBandIndex(firstBaroAlt)] || trailHex;
          if (hasRunwayRamp || hideBulkyBanner) {
            // Stage 3.0.9 (VOZ723 / QFA782 / AER43 / ANA107 fix):
            // Never render circular mid-air pickup rings at arbitrary P_0; weld the dashed
            // <ORIGIN> DEP arc seamlessly into P_0 of the solid trail. Circular dots appear
            // ONLY at actual airports (<ORIGIN> DEP) or genuine < 2,500 ft TAKEOFF points.
            hasPickupDot = false;
            olivPickupDotEntity = null;
            olivPickupDotActive = false;
            olivPickupDotHidden = true;
          } else {
            hasTrackStartBanner = true;
            hasPickupDot = true;
            const takeoffPos = Cesium.Cartesian3.fromDegrees(
              firstLon,
              firstLat,
              firstAlt,
              undefined,
              olivTakeoffPillWorldPos,
            );
            const takeoffText = String(originLabel || 'TRACK START');
            olivTakeoffPinEntity = viewer.entities.add({
              id: originId,
              name: takeoffText,
              position: takeoffPos,
              point: {
                pixelSize: 7,
                color: olivCssColor(startBandHex, 1),
                outlineColor: olivCssColor('#080C14', 1),
                outlineWidth: 2,
                eyeOffset: olivEyeOffset(-12),
                disableDepthTestDistance: Number.POSITIVE_INFINITY,
              },
              label: { // i18n-ignore: O.L.I.V. craft trail origin label
                text: takeoffText, // i18n-ignore: O.L.I.V. craft trail origin label
                font: '700 10px ui-monospace, monospace',
                fillColor: olivCssColor(startBandHex, 1),
                showBackground: true,
                backgroundColor: olivCssColor('#080C14', 0.88),
                eyeOffset: olivEyeOffset(-12),
                disableDepthTestDistance: Number.POSITIVE_INFINITY,
                ...(originDist ? { distanceDisplayCondition: originDist } : {}),
                ...(typeof Cesium.Cartesian2 === 'function'
                  ? { pixelOffset: new Cesium.Cartesian2(offX, offY) }
                  : {}),
              },
            });
            // Register <CALLSIGN> TAKEOFF in overlayStabilizer occlusion slot 1 (+14px dot+pill)
            olivTakeoffPillActive = true;
            olivTakeoffPillLabel = takeoffText;
            olivTakeoffPillWidthPx = Math.max(58, takeoffText.length * 7 + 16);
            olivTakeoffPillHeightPx = 22;
            olivTakeoffPillOffX = offX;
            olivTakeoffPillOffY = offY;
            olivSyncOriginPillOcclusionRect();
          }

          olivCraftBackfillState.aircraft = {
            kind: 'aircraft',
            id: String(id || ''),
            pointCount: staticBuilt.points.length + OLIV_LIVE_TAIL_VERTS - 1,
            bandCount: bandEntityIds.length,
            bandsUsed,
            bandEntityIds,
            liveTailActiveBands,
            liveTailBandCount: liveTailActiveBands.length,
            insertedBoundaryCount: Math.max(
              fullBuilt.insertedBoundaryCount || 0,
              staticBuilt.insertedBoundaryCount || 0,
            ),
            liveTailVertexCount: OLIV_LIVE_TAIL_VERTS,
            anchorClearanceMeters: Math.round(
              olivHaversineM(anchorPt.lat, anchorPt.lon, meshLat, meshLon),
            ),
            stockTrailSuppressed: true,
            hiddenStockTrailPrimitiveCount: olivHiddenDuplicatePrimitives.size,
            duplicateGroundShadowCount: 0,
            source: String(source || ''),
            color: trailHex,
            originLabel: String(originLabel || ''),
            hasOriginArc,
            hasRunwayRamp,
            directOriginArcToIcon: false,
            hasPickupDot,
            pickupDotHidden: olivPickupDotHidden,
            originArcLabel,
            originArcVertexCount,
            originArcVisibleVertexCount,
            originArcClippedVertexCount,
            originArcLimbClipped,
            trailSilhouetteClippedVertexCount,
            originArcStartAltM: Math.round(originArcStartAltM),
            originArcEndAltM: Math.round(originArcEndAltM),
            depMarkerHorizonOccluded: olivDepHorizonOccluded,
            depMarkerTopHudClamped: olivDepTopHudClamped,
            depMarkerHorizontallyClamped: olivDepHorizontallyClamped,
            isDepMarkerVisible:
              hasOriginArc || hasRunwayRamp
                ? !olivDepHorizonOccluded && !olivDepTopHudClamped
                : false,
            firstVertexAltM: Math.round(firstAlt),
            firstVertexBaroAltM: Math.round(firstBaroAlt),
            finalVertexAltM: Math.round(meshAlt),
            finalVertexBaroAltM: Math.round(meshBaroAlt),
            finalVertexLat: meshLat,
            finalVertexLon: meshLon,
            finalVertexCartesian: finalTipVec
              ? { x: finalTipVec.x, y: finalTipVec.y, z: finalTipVec.z }
              : null,
            matchedMeshAltM: Math.round(meshAlt),
            altitudeScale: Number.isFinite(altitudeScale) ? altitudeScale : 1,
            liveMeshLocked: true,
            hasTrackStartBanner,
            anchoredOnly: false,
            hasAnchoredBillboard: false,
            statusBadge: String(statusBadge || ''),
            headSyncCount: 0,
            updatedAt: Date.now(),
          };
          viewer.scene?.requestRender?.();
          return olivCraftBackfillState.aircraft.pointCount;
        },
        /**
         * Zero-allocation live head sync: mutates the 4 pre-allocated barometric
         * Hermite live-tail band slots (aircraft) or final P_mesh vertex
         * (vessel / origin arc) in place without rebuilding entities or allocating.
         */
        updateCraftTrailHeadPosition(kind, id, nextHead) {
          if (!olivBridge.isReady() || !viewer.entities || !nextHead) return false;
          const k = kind === 'vessel' ? 'vessel' : 'aircraft';
          const ref = olivActiveTrailHeadRef[k];
          if (!ref || ref.id !== String(id || '')) return false;
          const hasXyz =
            Number.isFinite(nextHead.x) &&
            Number.isFinite(nextHead.y) &&
            Number.isFinite(nextHead.z);
          let lat = Number(nextHead.lat);
          let lon = Number(nextHead.lon);
          let alt =
            k === 'vessel'
              ? Number.isFinite(nextHead.renderAltM ?? nextHead.altMeters)
                ? Number(nextHead.renderAltM ?? nextHead.altMeters)
                : Number.isFinite(ref.waterlineHeightM)
                  ? ref.waterlineHeightM
                  : 0
              : Math.max(0, Number(nextHead.renderAltM ?? nextHead.altMeters) || 0);
          const nextBaro =
            k === 'vessel'
              ? 0
              : Number.isFinite(nextHead.baroAltM)
                ? Math.max(0, nextHead.baroAltM)
                : Number.isFinite(nextHead.baroAltFt)
                  ? Math.max(0, nextHead.baroAltFt * 0.3048)
                  : NaN;
          if (
            hasXyz &&
            (k === 'vessel' || !Number.isFinite(lat) || !Number.isFinite(lon))
          ) {
            olivLiveMeshScratch.x = nextHead.x;
            olivLiveMeshScratch.y = nextHead.y;
            olivLiveMeshScratch.z = nextHead.z;
            if (typeof Cesium.Cartographic?.fromCartesian === 'function') {
              const carto = Cesium.Cartographic.fromCartesian(
                olivLiveMeshScratch,
                undefined,
                olivLiveCartoScratch,
              );
              if (carto) {
                if (!Number.isFinite(lat)) lat = Cesium.Math.toDegrees(carto.latitude);
                if (!Number.isFinite(lon)) lon = Cesium.Math.toDegrees(carto.longitude);
                if (Number.isFinite(carto.height)) {
                  alt = k === 'vessel' ? carto.height : Math.max(0, carto.height);
                }
              }
            }
          }
          if (!hasXyz && (!Number.isFinite(lat) || !Number.isFinite(lon))) {
            return false;
          }

          if (ref.directOriginArc && Array.isArray(ref.positions)) {
            const ent = viewer.entities.getById?.(ref.entityId);
            if (!ent || !ent.polyline) return false;
            if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
            const steps = Math.max(2, ref.positions.length - 1);
            const totalDistKm =
              olivHaversineM(ref.fromLat, ref.fromLon, lat, lon) / 1000;
            const climbKm = Math.min(OLIV_ORIGIN_ARC_CLIMB_KM, Math.max(1, totalDistKm));
            for (let i = 0; i <= steps; i += 1) {
              const u = i / steps;
              const pLat = ref.fromLat + (lat - ref.fromLat) * u;
              const pLon = olivWrapLon180(
                ref.fromLon + olivShortestDeltaLon(ref.fromLon, lon) * u,
              );
              const climbU = Math.min(1, (u * totalDistKm) / climbKm);
              const climbFrac =
                i === 0 ? 0 : i === steps || climbU >= 1 ? 1 : 1 - Math.pow(1 - climbU, 1.85);
              const pAlt = Math.max(
                0,
                ref.fromAltM + (alt - ref.fromAltM) * climbFrac,
              );
              olivOriginArcLats[i] = pLat;
              olivOriginArcLons[i] = pLon;
              olivOriginArcAlts[i] = pAlt;
              const slot = olivOriginArcScratch[i] || ref.positions[i];
              const pt =
                slot && typeof Cesium.Cartesian3.fromDegrees === 'function'
                  ? Cesium.Cartesian3.fromDegrees(pLon, pLat, pAlt, undefined, slot)
                  : Cesium.Cartesian3.fromDegrees(pLon, pLat, pAlt);
              if (typeof Cesium.Cartesian3.fromDegrees === 'function') {
                Cesium.Cartesian3.fromDegrees(
                  pLon,
                  pLat,
                  0,
                  undefined,
                  olivOriginArcSurfaceScratch[i],
                );
              }
              olivOriginArcScratch[i] = pt;
              ref.positions[i] = pt;
            }
            if (hasXyz) {
              const tip = ref.positions[steps];
              tip.x = nextHead.x;
              tip.y = nextHead.y;
              tip.z = nextHead.z;
            }
            olivOriginArcMeta.totalCount = steps + 1;
            olivUpdateOriginArcHorizonClip();
            const tip = ref.positions[steps];
            ref.lastX = tip.x;
            ref.lastY = tip.y;
            ref.lastZ = tip.z;
          } else if (ref.isHermiteLiveTail && Array.isArray(ref.positions)) {
            if (hasXyz) {
              olivLiveMeshScratch.x = nextHead.x;
              olivLiveMeshScratch.y = nextHead.y;
              olivLiveMeshScratch.z = nextHead.z;
            } else {
              Cesium.Cartesian3.fromDegrees(
                lon,
                lat,
                alt,
                undefined,
                olivLiveMeshScratch,
              );
            }
            const courseDeg = Number.isFinite(nextHead.heading)
              ? nextHead.heading
              : globalThis.__OLIV_READ_SELECTED_AIRCRAFT_COURSE__?.();
            const liveBaro = Number.isFinite(nextBaro)
              ? nextBaro
              : globalThis.__OLIV_READ_SELECTED_AIRCRAFT_BARO_ALT_M__?.();
            if (Number.isFinite(courseDeg)) ref.liveTrackDeg = courseDeg;
            olivFillHermiteLiveTailInPlace(
              ref,
              olivLiveMeshScratch.x,
              olivLiveMeshScratch.y,
              olivLiveMeshScratch.z,
              courseDeg,
              liveBaro,
            );
            ref.lastX = olivLiveMeshScratch.x;
            ref.lastY = olivLiveMeshScratch.y;
            ref.lastZ = olivLiveMeshScratch.z;
          } else if (Array.isArray(ref.positions) && ref.positions.length >= 2) {
            const ent = viewer.entities.getById?.(ref.entityId);
            if (!ent || !ent.polyline) return false;
            const lastIdx = ref.positions.length - 1;
            const slot = ref.positions[lastIdx];
            if (hasXyz && slot) {
              slot.x = nextHead.x;
              slot.y = nextHead.y;
              slot.z = nextHead.z;
            } else {
              ref.positions[lastIdx] =
                slot && typeof Cesium.Cartesian3.fromDegrees === 'function'
                  ? Cesium.Cartesian3.fromDegrees(lon, lat, alt, undefined, slot)
                  : Cesium.Cartesian3.fromDegrees(lon, lat, alt);
            }
            if (k === 'vessel' && Number.isFinite(alt)) {
              ref.waterlineHeightM = alt;
            }
            if (!ref.dynamicProperty) {
              ent.polyline.positions = ref.positions;
            }
            const tip = ref.positions[lastIdx];
            ref.lastX = tip.x;
            ref.lastY = tip.y;
            ref.lastZ = tip.z;
          } else {
            return false;
          }
          const st = olivCraftBackfillState[k];
          if (st) {
            if (Number.isFinite(lat)) st.finalVertexLat = lat;
            if (Number.isFinite(lon)) st.finalVertexLon = lon;
            if (k === 'aircraft' && Number.isFinite(alt)) {
              st.finalVertexAltM = Math.round(alt);
              st.matchedMeshAltM = Math.round(alt);
            } else if (k === 'vessel' && Number.isFinite(alt)) {
              st.waterlineHeightM = Math.round(alt * 100) / 100;
              st.finalVertexAltM = Math.round(alt * 100) / 100;
            }
            if (k === 'aircraft' && Number.isFinite(ref.liveBaroAltM)) {
              st.finalVertexBaroAltM = Math.round(ref.liveBaroAltM);
            }
            if (st.finalVertexCartesian) {
              st.finalVertexCartesian.x = ref.lastX;
              st.finalVertexCartesian.y = ref.lastY;
              st.finalVertexCartesian.z = ref.lastZ;
            }
            st.headSyncCount = (st.headSyncCount || 0) + 1;
            st.updatedAt = Date.now();
          }
          viewer.scene?.requestRender?.();
          return true;
        },
        syncLiveTrailHeadNow() {
          return olivSyncLiveTrailHeadPerFrame();
        },
        updateDepHorizonVisibility(camOverride = null) {
          return olivUpdateDepHorizonVisibility(camOverride);
        },
        updateOriginArcHorizonClip(camOverride = null) {
          return olivUpdateOriginArcHorizonClip(camOverride);
        },
        updatePickupDotVisibility() {
          return olivUpdatePickupDotVisibility();
        },
        getOriginArcPositions() {
          const out = [];
          for (let i = 0; i < olivOriginArcVisiblePositions.length; i += 1) {
            const p = olivOriginArcVisiblePositions[i];
            if (p) out.push({ x: p.x, y: p.y, z: p.z });
          }
          return {
            active: olivOriginArcMeta.active,
            totalCount: olivOriginArcMeta.totalCount,
            visibleCount: olivOriginArcMeta.visibleCount,
            clippedCount: olivOriginArcMeta.clippedCount,
            limbClipped: olivOriginArcMeta.limbClipped,
            positions: out,
          };
        },
        getLiveTailBandState() {
          const bands = [];
          for (let b = 0; b < 4; b += 1) {
            const ent = olivLiveTailBandEntities[b];
            const vis = olivLiveTailBandVisible[b];
            const pts = [];
            for (let j = 0; j < vis.length; j += 1) {
              const p = vis[j];
              if (p) pts.push({ x: p.x, y: p.y, z: p.z });
            }
            bands.push({
              band: b,
              id: OLIV_LIVE_TAIL_BAND_IDS[b],
              color: OLIV_ALT_BAND_COLORS[b],
              preAllocated: Boolean(ent),
              show: Boolean(ent?.show),
              vertexCount: vis.length,
              positions: pts,
            });
          }
          return {
            preAllocatedSlotCount: olivLiveTailBandEntities.filter(Boolean).length,
            activeBandsMask: olivActiveTrailHeadRef.aircraft?.activeBandsMask || 0,
            anchorBaroAltM: olivActiveTrailHeadRef.aircraft?.anchorBaroAltM ?? null,
            liveBaroAltM: olivActiveTrailHeadRef.aircraft?.liveBaroAltM ?? null,
            bands,
          };
        },
        isWgs84EllipsoidOccluded(camEcef, ptEcef) {
          return olivIsWgs84EllipsoidOccluded(camEcef, ptEcef);
        },
        isVertexVisibleOnWgs84Silhouette(camEcef, ptEcef) {
          return olivIsVertexVisibleOnWgs84Silhouette(camEcef, ptEcef);
        },
        updateAircraftTrailSilhouetteClip(camOverride = null) {
          return olivUpdateAircraftTrailSilhouetteClip(camOverride);
        },
        updateVesselWakeHorizonClip(camOverride = null) {
          return olivUpdateVesselWakeHorizonClip(camOverride);
        },
        pickScreenLatLon(clientX, clientY) {
          if (!olivBridge.isReady() || !viewer?.scene || !viewer?.camera) return null;
          if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return null;
          const canvas = viewer.scene.canvas || viewer.canvas;
          const rect = canvas?.getBoundingClientRect?.();
          const x = rect ? clientX - rect.left : clientX;
          const y = rect ? clientY - rect.top : clientY;
          if (
            rect &&
            (x < 0 || y < 0 || x > rect.width || y > rect.height)
          ) {
            return null;
          }
          const winPos =
            typeof Cesium.Cartesian2 === 'function'
              ? new Cesium.Cartesian2(x, y)
              : { x, y };
          let world = null;
          try {
            if (
              viewer.scene.pickPositionSupported !== false &&
              typeof viewer.scene.pickPosition === 'function'
            ) {
              world = viewer.scene.pickPosition(winPos);
            }
          } catch {
            world = null;
          }
          if (!world || !Number.isFinite(world.x)) {
            try {
              world = viewer.camera.pickEllipsoid?.(
                winPos,
                viewer.scene.globe?.ellipsoid || Cesium.Ellipsoid?.WGS84,
              );
            } catch {
              world = null;
            }
          }
          if (!world || !Number.isFinite(world.x)) return null;
          const carto =
            typeof Cesium.Cartographic?.fromCartesian === 'function'
              ? Cesium.Cartographic.fromCartesian(world)
              : null;
          if (!carto || !Number.isFinite(carto.latitude) || !Number.isFinite(carto.longitude)) {
            return null;
          }
          return {
            lat: Cesium.Math.toDegrees(carto.latitude),
            lon: Cesium.Math.toDegrees(carto.longitude),
            heightM: Number.isFinite(carto.height) ? carto.height : 0,
            cartesian: { x: world.x, y: world.y, z: world.z },
          };
        },
        projectLatLonToScreen(lat, lon, heightM = 0) {
          if (!olivBridge.isReady() || !viewer?.scene) return null;
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
          const projector =
            Cesium.SceneTransforms?.worldToWindowCoordinates ||
            Cesium.SceneTransforms?.wgs84ToWindowCoordinates;
          if (typeof projector !== 'function') return null;
          const world = Cesium.Cartesian3.fromDegrees(
            lon,
            lat,
            Number.isFinite(heightM) ? heightM : 0,
          );
          const camPos = viewer.camera?.positionWC || viewer.camera?.position;
          const occluded = camPos
            ? olivIsWgs84EllipsoidOccluded(camPos, world)
            : false;
          if (occluded) return null;
          let scr = null;
          try {
            scr = projector(viewer.scene, world);
          } catch {
            scr = null;
          }
          if (!scr || !Number.isFinite(scr.x) || !Number.isFinite(scr.y)) {
            return null;
          }
          const canvas = viewer.scene.canvas || viewer.canvas;
          const rect = canvas?.getBoundingClientRect?.();
          return {
            x: scr.x,
            y: scr.y,
            clientX: rect ? rect.left + scr.x : scr.x,
            clientY: rect ? rect.top + scr.y : scr.y,
            visible: true,
          };
        },
        queryScreenContactsNear(clientX, clientY, radiusPx = 28, maxResults = 6) {
          if (!olivBridge.isReady() || !viewer?.scene) return [];
          if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return [];
          const projector =
            Cesium.SceneTransforms?.worldToWindowCoordinates ||
            Cesium.SceneTransforms?.wgs84ToWindowCoordinates;
          if (typeof projector !== 'function') return [];
          const canvas = viewer.scene.canvas || viewer.canvas;
          const rect = canvas?.getBoundingClientRect?.();
          const cx = rect ? clientX - rect.left : clientX;
          const cy = rect ? clientY - rect.top : clientY;
          const rPx = Math.max(4, Math.min(96, Number(radiusPx) || 28));
          const rSq = rPx * rPx;
          const maxN = Math.max(1, Math.min(12, Math.floor(Number(maxResults) || 6)));
          const camPos = viewer.camera?.positionWC || viewer.camera?.position;
          const hits = [];
          const seenKeys = new Set();
          const scrScratch =
            typeof Cesium.Cartesian2 === 'function'
              ? new Cesium.Cartesian2()
              : { x: 0, y: 0 };
          const worldScratch =
            typeof Cesium.Cartesian3 === 'function'
              ? new Cesium.Cartesian3()
              : { x: 0, y: 0, z: 0 };
          const consider = (kind, id, label, badge, lat, lon, altM, altFt, speedKt) => {
            if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
            const key = kind + ':' + String(id || '');
            if (seenKeys.has(key)) return;
            Cesium.Cartesian3.fromDegrees(
              lon,
              lat,
              Number.isFinite(altM) ? altM : 0,
              undefined,
              worldScratch,
            );
            if (camPos && olivIsWgs84EllipsoidOccluded(camPos, worldScratch)) return;
            let scr = null;
            try {
              scr = projector(viewer.scene, worldScratch, scrScratch);
            } catch {
              scr = null;
            }
            if (!scr || !Number.isFinite(scr.x) || !Number.isFinite(scr.y)) return;
            const dx = scr.x - cx;
            const dy = scr.y - cy;
            const dSq = dx * dx + dy * dy;
            if (dSq > rSq) return;
            seenKeys.add(key);
            hits.push({
              kind,
              id: String(id || ''),
              label: String(label || id || ''),
              badge: String(badge || kind.toUpperCase()),
              altFt: Number.isFinite(altFt) ? Math.round(altFt) : null,
              speedKt: Number.isFinite(speedKt) ? Math.round(speedKt * 10) / 10 : null,
              lat,
              lon,
              pxDist: Math.round(Math.sqrt(dSq) * 10) / 10,
              screenX: scr.x,
              screenY: scr.y,
            });
          };
          const layerSources = globalThis.__OLIV_LAYER_RECORDS__ || {};
          const scanFlights = (layerKey, badge) => {
            const reader = layerSources[layerKey];
            const map = typeof reader === 'function' ? reader() : null;
            if (!map || typeof map.forEach !== 'function') return;
            map.forEach((rec, icao) => {
              if (!rec) return;
              const lat = Number.isFinite(rec.rawLat) ? rec.rawLat : rec.lat;
              const lon = Number.isFinite(rec.rawLon) ? rec.rawLon : rec.lon;
              const altM = Number.isFinite(rec.renderAltitudeM)
                ? rec.renderAltitudeM
                : Number.isFinite(rec.altitude)
                  ? rec.altitude
                  : 0;
              const baroM = Number.isFinite(rec.altitude) ? rec.altitude : NaN;
              const altFt = Number.isFinite(rec.altitudeFt)
                ? rec.altitudeFt
                : Number.isFinite(baroM)
                  ? baroM / 0.3048
                  : NaN;
              const speedKt = Number.isFinite(rec.velocity)
                ? rec.velocity * 1.943844
                : Number.isFinite(rec.speedMps)
                  ? rec.speedMps * 1.943844
                  : NaN;
              const cs = String(rec.callsign || '').trim();
              const safeCs =
                cs && !/^(0+|N\\/?A|NONE|NULL|\\?+)$/i.test(cs) ? cs : '';
              const label =
                safeCs ||
                String(rec.registration || '').trim() ||
                String(icao || '').toUpperCase();
              consider(layerKey, icao, label, badge, lat, lon, altM, altFt, speedKt);
            });
          };
          scanFlights('flights', 'AIR');
          scanFlights('military', 'MIL');
          const vesselMap =
            typeof layerSources.vessels === 'function'
              ? layerSources.vessels()
              : null;
          if (vesselMap && typeof vesselMap.forEach === 'function') {
            vesselMap.forEach((rec, id) => {
              if (!rec) return;
              const name = String(rec.name || '')
                .replace(/\\uFFFD/g, ' ')
                .replace(/[\\x00-\\x1F\\x7F-\\x9F]/g, ' ')
                .replace(/\\s{2,}/g, ' ')
                .trim();
              consider(
                'vessels',
                rec.id || id,
                name || String(rec.mmsi || id),
                'SEA',
                rec.lat,
                rec.lon,
                0,
                NaN,
                rec.speed,
              );
            });
          }
          for (const [wpId, wp] of olivWaypointRecords.entries()) {
            if (!wp) continue;
            consider(
              'pin',
              wp.id || wpId,
              wp.label || wp.name || 'Field Pin',
              'PIN',
              wp.lat,
              wp.lon,
              0,
              NaN,
              NaN,
            );
          }
          hits.sort((a, b) => a.pxDist - b.pxDist || a.label.localeCompare(b.label));
          return hits.slice(0, maxN);
        },
        selectContactByKindAndId(kind, id) {
          const k = String(kind || '').toLowerCase();
          const targetId = String(id || '');
          if (!targetId) return false;
          if (k === 'pin') {
            const wp =
              olivWaypointRecords.get(targetId) ||
              olivWaypointRecords.get('oliv-vault-wp-' + targetId);
            if (wp && typeof globalThis.CustomEvent === 'function') {
              globalThis.dispatchEvent?.(
                new globalThis.CustomEvent('oliv:pin-selected', { detail: { ...wp } }),
              );
              return true;
            }
            return false;
          }
          const fn = globalThis.__OLIV_SELECT_LAYER_CONTACT__?.[k];
          if (typeof fn === 'function') {
            return Boolean(fn(targetId));
          }
          return false;
        },
        applyKinematicsTip(kind, tip) {
          if (!olivBridge.isReady() || !tip) return false;
          const k = kind === 'vessel' ? 'vessel' : 'aircraft';
          // Phase 3B.3.1 (1A): Upstream v0.4.0 renders vessel hulls at their newest AIS fix
          // (no forward dead-reckoning past the fix). Never drag the solid-cyan historical
          // vessel wake forward ahead of the hull along COG.
          if (k === 'vessel') return false;
          const ref = olivActiveTrailHeadRef[k];
          if (!ref) return false;
          if (tip.id && String(tip.id) !== ref.id && String(tip.id).toLowerCase() !== ref.idLower) {
            return false;
          }
          let lat = Number(tip.lat);
          let lon = Number(tip.lon);
          const altM = Number(tip.renderAltM ?? tip.altMeters ?? 0);
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
          const tailOffsetM =
            k === 'aircraft' && Number.isFinite(tip.tailconeOffsetM) && tip.tailconeOffsetM > 0
              ? tip.tailconeOffsetM
              : 0;
          if (tailOffsetM > 0 && Number.isFinite(tip.headingDeg)) {
            const revRad = (((tip.headingDeg + 180) % 360) * Math.PI) / 180;
            const dLat = (tailOffsetM * Math.cos(revRad)) / 111320;
            const cosLat = Math.max(0.05, Math.cos((lat * Math.PI) / 180));
            const dLon = (tailOffsetM * Math.sin(revRad)) / (111320 * cosLat);
            lat += dLat;
            lon = olivWrapLon180(lon + dLon);
          }
          Cesium.Cartesian3.fromDegrees(
            lon,
            lat,
            Number.isFinite(altM) ? altM : 0,
            undefined,
            olivLiveMeshScratch,
          );
          if (k === 'aircraft' && ref.isHermiteLiveTail) {
            const baroM = Number.isFinite(tip.baroAltM) ? tip.baroAltM : ref.liveBaroAltM;
            olivFillHermiteLiveTailInPlace(
              ref,
              olivLiveMeshScratch.x,
              olivLiveMeshScratch.y,
              olivLiveMeshScratch.z,
              Number.isFinite(tip.headingDeg) ? tip.headingDeg : ref.liveTrackDeg,
              baroM,
            );
            ref.lastX = olivLiveMeshScratch.x;
            ref.lastY = olivLiveMeshScratch.y;
            ref.lastZ = olivLiveMeshScratch.z;
          } else if (Array.isArray(ref.positions) && ref.positions.length >= 2) {
            const tailTip = ref.positions[ref.positions.length - 1];
            if (tailTip) {
              tailTip.x = olivLiveMeshScratch.x;
              tailTip.y = olivLiveMeshScratch.y;
              tailTip.z = olivLiveMeshScratch.z;
              ref.lastX = tailTip.x;
              ref.lastY = tailTip.y;
              ref.lastZ = tailTip.z;
            }
          }
          const st = olivCraftBackfillState[k];
          if (st) {
            st.finalVertexLat = lat;
            st.finalVertexLon = lon;
            st.headSyncCount = (st.headSyncCount || 0) + 1;
          }
          return true;
        },
        getCraftBackfillTrailPositions(kind = 'aircraft') {
          const k = kind === 'vessel' ? 'vessel' : 'aircraft';
          const ref = olivActiveTrailHeadRef[k];
          if (!ref || !Array.isArray(ref.positions)) return [];
          const out = [];
          for (let i = 0; i < ref.positions.length; i += 1) {
            const p = ref.positions[i];
            if (p) out.push({ x: p.x, y: p.y, z: p.z });
          }
          return out;
        },
        suppressStockTrail(kind = 'aircraft', active = true) {
          olivSuppressStockTrail(kind, active);
          return olivHiddenDuplicatePrimitives.size;
        },
        clearCraftBackfillTrail(kind = null) {
          if (!olivBridge.isReady() || !viewer.entities) return false;
          const kinds = kind ? [kind] : ['aircraft', 'vessel'];
          for (const k of kinds) {
            const isVessel = k === 'vessel';
            const lineId = isVessel
              ? 'oliv-craft-backfill-vessel'
              : 'oliv-craft-backfill-aircraft';
            const activeIdSet = isVessel
              ? olivVesselSegmentEntityIds
              : olivAircraftBandEntityIds;
            for (const prevId of activeIdSet) {
              viewer.entities.removeById?.(prevId);
            }
            activeIdSet.clear();
            viewer.entities.removeById?.(lineId);
            viewer.entities.removeById?.(lineId + '-live-tail');
            viewer.entities.removeById?.(lineId + '-origin');
            viewer.entities.removeById?.(lineId + '-origin-arc');
            viewer.entities.removeById?.(lineId + '-dep');
            // Clear any stranded stock trail geometry AND keep native trail:* primitives
            // hidden on deselect so deselecting never flashes or leaves orphaned stock lines behind.
            globalThis.__OLIV_CLEAR_STOCK_TRAIL__?.(k);
            globalThis.__OLIV_CLEAR_CONTACT_TRAIL__?.(k);
            olivSuppressStockTrail(k, false, { forceHideOnRelease: true });
            olivActiveTrailHeadRef[isVessel ? 'vessel' : 'aircraft'] = null;
            olivTakeoffPinEntity = null;
            olivTakeoffPillActive = false;
            olivTakeoffPillLabel = '';
            globalThis.__OLIV_CLEAR_CUSTOM_TRAIL_PILL_RECT__?.(isVessel ? 1 : -1);
            if (isVessel) {
              olivVesselSegmentRecords.length = 0;
              olivDestroyVesselWakePrimitive();
            }
            if (!isVessel) {
              olivAircraftBandRecords.length = 0;
              olivHideLiveTailBandEntities();
              olivOriginPillActive = false;
              olivOriginPillLabel = '';
              olivDepPinEntity = null;
              olivDepHorizonOccluded = false;
              olivDepTopHudClamped = false;
              olivDepHorizontallyClamped = false;
              olivOriginArcMeta.active = false;
              olivOriginArcMeta.entityId = '';
              olivOriginArcMeta.totalCount = 0;
              olivOriginArcMeta.visibleCount = 0;
              olivOriginArcMeta.clippedCount = 0;
              olivOriginArcMeta.limbClipped = false;
              olivOriginArcVisiblePositions.length = 0;
              olivPickupDotEntity = null;
              olivPickupDotActive = false;
              olivPickupDotGroundDistM = Number.POSITIVE_INFINITY;
              olivPickupDotHidden = false;
              globalThis.__OLIV_CLEAR_ORIGIN_PILL_RECT__?.();
            }
            olivCraftBackfillState[isVessel ? 'vessel' : 'aircraft'] = null;
          }
          olivRequestRender('oliv-clear-craft-trail');
          return true;
        },
        getCraftBackfillTrailState() {
          return {
            aircraft: olivCraftBackfillState.aircraft
              ? { ...olivCraftBackfillState.aircraft }
              : null,
            vessel: olivCraftBackfillState.vessel
              ? { ...olivCraftBackfillState.vessel }
              : null,
            stockTrailSuppressed: { ...olivStockTrailSuppressed },
            hiddenStockTrailPrimitiveCount: olivHiddenDuplicatePrimitives.size,
          };
        },
        syncMobileOrbitalDeclutter(declutter) {
          if (!olivBridge.isReady()) return false;
          const active = Boolean(declutter);
          const selectedEntity = viewer.selectedEntity ?? null;
          const trackedEntity = viewer.trackedEntity ?? null;
          const selectedId = selectedEntity?.id ?? selectedEntity ?? null;
          const trackedId = trackedEntity?.id ?? trackedEntity ?? null;
          const applyEntityLabel = (entity) => {
            if (!entity?.label) return;
            const isProtected = entity === selectedEntity || entity === trackedEntity;
            if (active && !isProtected) {
              if (!olivSavedOrbitalLabels.has(entity.label)) {
                olivSavedOrbitalLabels.set(entity.label, entity.label.show ?? true);
              }
              entity.label.show = false;
            } else if (olivSavedOrbitalLabels.has(entity.label)) {
              entity.label.show = olivSavedOrbitalLabels.get(entity.label);
              olivSavedOrbitalLabels.delete(entity.label);
            }
          };
          const applyPrimitives = (collection) => {
            const len = Number(collection?.length || 0);
            for (let i = 0; i < len; i += 1) {
              const item = collection.get?.(i);
              if (!item) continue;
              const isLabelCol =
                item.constructor?.name === 'LabelCollection' ||
                (item.length > 0 && typeof item.get?.(0)?.text === 'string');
              if (
                typeof item.get === 'function' &&
                typeof item.length === 'number' &&
                !isLabelCol &&
                !item.add
              ) {
                applyPrimitives(item);
                continue;
              }
              if (
                typeof item.get === 'function' &&
                typeof item.length === 'number' &&
                isLabelCol
              ) {
                for (let j = 0; j < item.length; j += 1) {
                  const lbl = item.get(j);
                  if (!lbl || typeof lbl.show !== 'boolean') continue;
                  const lblId = lbl.id;
                  const isProtected =
                    (selectedId != null && lblId === selectedId) ||
                    (trackedId != null && lblId === trackedId);
                  if (active && !isProtected) {
                    if (!olivSavedOrbitalLabels.has(lbl)) {
                      olivSavedOrbitalLabels.set(lbl, lbl.show);
                    }
                    lbl.show = false;
                  } else if (olivSavedOrbitalLabels.has(lbl)) {
                    lbl.show = olivSavedOrbitalLabels.get(lbl);
                    olivSavedOrbitalLabels.delete(lbl);
                  }
                }
              }
            }
          };
          const entities = viewer.entities?.values;
          if (Array.isArray(entities)) {
            for (const entity of entities) applyEntityLabel(entity);
          }
          const dsCount = Number(viewer.dataSources?.length || 0);
          for (let i = 0; i < dsCount; i += 1) {
            const ds = viewer.dataSources.get?.(i);
            const dsEntities = ds?.entities?.values;
            if (Array.isArray(dsEntities)) {
              for (const entity of dsEntities) applyEntityLabel(entity);
            }
          }
          if (viewer.scene?.primitives) {
            applyPrimitives(viewer.scene.primitives);
          }
          olivRequestRender('oliv-orbital-declutter');
          return true;
        },
        clearH3VaultOverlays() {
          if (!olivBridge.isReady() || !viewer.entities) {
            olivH3VaultEntityIds.clear();
            olivH3VaultRecords.clear();
            olivH3VaultNodeEntities.length = 0;
            return 0;
          }
          const removed = olivH3VaultEntityIds.size;
          for (const prevId of olivH3VaultEntityIds) {
            viewer.entities.removeById(prevId);
          }
          olivH3VaultEntityIds.clear();
          olivH3VaultRecords.clear();
          olivH3VaultNodeEntities.length = 0;
          if (removed > 0) {
            olivRequestRender('oliv-h3-vault-clear');
          }
          return removed;
        },
        declutterH3VaultLabels({
          selectedNodeId = null,
          hoveredNodeId = null,
          force = false,
          externalBoxes = null,
        } = {}) {
          if (!olivBridge.isReady() || olivH3VaultNodeEntities.length === 0) {
            return { shown: 0, hidden: 0 };
          }
          const nowMs = Date.now();
          if (
            !force &&
            !selectedNodeId &&
            !hoveredNodeId &&
            nowMs - olivLastH3DeclutterMs < 250
          ) {
            return olivLastH3DeclutterResult;
          }
          olivLastH3DeclutterMs = nowMs;

          const camH = Number(
            viewer.camera?.positionCartographic?.height ??
              globalThis.__OLIV_CAMERA_ALTITUDE_M__ ??
              0,
          );
          const isOrbital = Number.isFinite(camH) && camH > 6_500_000;
          const scene = viewer.scene;
          const toWin = Cesium.SceneTransforms?.worldToWindowCoordinates;
          const canvasEl = viewer.scene?.canvas || viewer.canvas;
          const vw =
            Number(canvasEl?.clientWidth) ||
            Number(globalThis.innerWidth) ||
            1440;
          const vh =
            Number(canvasEl?.clientHeight) ||
            Number(globalThis.innerHeight) ||
            900;
          const liveClockMinX = vw * 0.5 - 122;
          const liveClockMaxX = vw * 0.5 + 122;
          const liveClockMinY = vh - 112;
          const selId = selectedNodeId
            ? 'oliv-h3-node-' + String(selectedNodeId)
            : null;
          const hovId = hoveredNodeId
            ? 'oliv-h3-node-' + String(hoveredNodeId)
            : null;
          let placed = 0;
          let shown = 0;
          let hidden = 0;

          // Phase 3B.3 (1G): Seed occupied screen rectangles from visible DOM
          // aircraft/vessel/quake pills and optional explicit external boxes.
          if (Array.isArray(externalBoxes)) {
            for (let e = 0; e < externalBoxes.length && placed < 256; e += 1) {
              const bx = externalBoxes[e];
              if (!bx) continue;
              const l = Number(bx.left ?? bx.minX ?? bx[0]);
              const t = Number(bx.top ?? bx.minY ?? bx[1]);
              const r = Number(bx.right ?? bx.maxX ?? bx[2]);
              const b = Number(bx.bottom ?? bx.maxY ?? bx[3]);
              if (
                Number.isFinite(l) &&
                Number.isFinite(t) &&
                Number.isFinite(r) &&
                Number.isFinite(b) &&
                r > l &&
                b > t
              ) {
                const base = placed * 4;
                olivH3PlacedBoxes[base] = l - 4;
                olivH3PlacedBoxes[base + 1] = t - 4;
                olivH3PlacedBoxes[base + 2] = r + 4;
                olivH3PlacedBoxes[base + 3] = b + 4;
                placed += 1;
              }
            }
          }
          if (typeof document !== 'undefined' && placed < 220) {
            const domPills = document.querySelectorAll?.(
              '[class*="pill"]:not([hidden]), .cesium-widget [class*="label"]:not([hidden]), .cesium-widget [class*="badge"]:not([hidden])',
            );
            if (domPills && domPills.length > 0) {
              for (let p = 0; p < domPills.length && placed < 220; p += 1) {
                const el = domPills[p];
                if (!el || el.closest?.('[hidden]')) continue;
                const rect = el.getBoundingClientRect?.();
                if (
                  !rect ||
                  rect.width < 12 ||
                  rect.height < 10 ||
                  rect.width > vw * 0.6 ||
                  rect.height > vh * 0.35
                ) {
                  continue;
                }
                const base = placed * 4;
                olivH3PlacedBoxes[base] = rect.left - 4;
                olivH3PlacedBoxes[base + 1] = rect.top - 4;
                olivH3PlacedBoxes[base + 2] = rect.right + 4;
                olivH3PlacedBoxes[base + 3] = rect.bottom + 4;
                placed += 1;
              }
            }
          }

          for (let pass = 0; pass < 2; pass += 1) {
            for (let i = 0; i < olivH3VaultNodeEntities.length; i += 1) {
              const entry = olivH3VaultNodeEntities[i];
              if (!entry || !entry.entity?.label) continue;
              const isFocus =
                (selId && entry.id === selId) ||
                (hovId && entry.id === hovId) ||
                entry.highlighted === true;
              if (pass === 0 && !isFocus) continue;
              if (pass === 1 && isFocus) continue;
              if (pass === 1 && isOrbital) {
                entry.entity.label.show = false;
                hidden += 1;
                continue;
              }
              let wx = Number.NaN;
              let wy = Number.NaN;
              if (typeof toWin === 'function' && scene && entry.position) {
                try {
                  const pt = toWin(scene, entry.position, olivH3LabelScratch2d);
                  if (pt && Number.isFinite(pt.x) && Number.isFinite(pt.y)) {
                    wx = pt.x;
                    wy = pt.y;
                  }
                } catch {
                  wx = Number.NaN;
                }
              }
              if (pass === 0) {
                entry.entity.label.show = true;
                shown += 1;
                if (placed < 256 && Number.isFinite(wx) && Number.isFinite(wy)) {
                  const base = placed * 4;
                  const halfW = entry.halfW + 4;
                  olivH3PlacedBoxes[base] = wx - halfW;
                  olivH3PlacedBoxes[base + 1] = wy - 30;
                  olivH3PlacedBoxes[base + 2] = wx + halfW;
                  olivH3PlacedBoxes[base + 3] = wy - 6;
                  placed += 1;
                }
                continue;
              }
              if (!Number.isFinite(wx) || !Number.isFinite(wy)) {
                entry.entity.label.show = false;
                hidden += 1;
                continue;
              }
              const halfW = entry.halfW + 4;
              const minX = wx - halfW;
              const minY = wy - 30;
              const maxX = wx + halfW;
              const maxY = wy - 6;
              if (
                minX < 12 ||
                maxX > vw - 12 ||
                minY < 108 ||
                maxY > vh - 110 ||
                (minX < liveClockMaxX &&
                  maxX > liveClockMinX &&
                  maxY > liveClockMinY &&
                  minY < vh) ||
                (wx < 330 && wy < 125) ||
                (minX < 330 && maxX > 0 && minY < 125 && maxY > 0)
              ) {
                entry.entity.label.show = false;
                hidden += 1;
                continue;
              }
              let collides = false;
              for (let j = 0; j < placed; j += 1) {
                const base = j * 4;
                if (
                  minX < olivH3PlacedBoxes[base + 2] &&
                  maxX > olivH3PlacedBoxes[base] &&
                  minY < olivH3PlacedBoxes[base + 3] &&
                  maxY > olivH3PlacedBoxes[base + 1]
                ) {
                  collides = true;
                  break;
                }
              }
              if (collides) {
                entry.entity.label.show = false;
                hidden += 1;
                continue;
              }
              entry.entity.label.show = true;
              shown += 1;
              if (placed < 256) {
                const base = placed * 4;
                olivH3PlacedBoxes[base] = minX;
                olivH3PlacedBoxes[base + 1] = minY;
                olivH3PlacedBoxes[base + 2] = maxX;
                olivH3PlacedBoxes[base + 3] = maxY;
                placed += 1;
              }
            }
          }
          olivLastH3DeclutterResult = { shown, hidden };
          return olivLastH3DeclutterResult;
        },
        syncH3VaultOverlays({
          nodes = [],
          hexOutlines = [],
          selectedNodeId = null,
          hoveredNodeId = null,
          highlightNodeIds = null,
        } = {}) {
          if (!olivBridge.isReady() || !viewer.entities) return 0;
          for (const prevId of olivH3VaultEntityIds) {
            viewer.entities.removeById(prevId);
          }
          olivH3VaultEntityIds.clear();
          olivH3VaultRecords.clear();
          olivH3VaultNodeEntities.length = 0;
          olivClearInspectGroup('h3-vault');
          const highlightSet =
            highlightNodeIds instanceof Set
              ? highlightNodeIds
              : Array.isArray(highlightNodeIds)
                ? new Set(highlightNodeIds.map(String))
                : null;
          const listHex = Array.isArray(hexOutlines) ? hexOutlines : [];
          for (let i = 0; i < listHex.length; i += 1) {
            const hex = listHex[i];
            if (!hex || !Array.isArray(hex.boundary) || hex.boundary.length < 3) {
              continue;
            }
            const ringPositions = [];
            for (let k = 0; k < hex.boundary.length; k += 1) {
              const pt = hex.boundary[k];
              if (!Array.isArray(pt) || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) {
                continue;
              }
              ringPositions.push(Cesium.Cartesian3.fromDegrees(pt[1], pt[0], 1800));
            }
            if (ringPositions.length < 3) continue;
            ringPositions.push(ringPositions[0]);
            const hexId = 'oliv-h3-hex-' + String(hex.h3Cell || i);
            if (olivH3VaultEntityIds.has(hexId)) continue;
            viewer.entities.add({
              id: hexId,
              name: 'H3 Cell ' + String(hex.h3Cell || ''),
              polyline: {
                positions: ringPositions,
                width: hex.highlighted ? 2.8 : 1.6,
                material: olivCssColor(
                  hex.color || '#00E5FF',
                  hex.highlighted ? 0.92 : 0.62,
                ),
                clampToGround: true,
                ...(Cesium.ArcType?.GEODESIC !== undefined
                  ? { arcType: Cesium.ArcType.GEODESIC }
                  : {}),
              },
            });
            olivH3VaultEntityIds.add(hexId);
          }
          const listNodes = Array.isArray(nodes) ? nodes : [];
          const labelDist = olivDistanceCondition(0, 6_500_000);
          for (let i = 0; i < listNodes.length; i += 1) {
            const node = listNodes[i];
            if (!node || !Number.isFinite(node.lat) || !Number.isFinite(node.lon)) {
              continue;
            }
            const entityId = 'oliv-h3-node-' + String(node.id || i);
            if (olivH3VaultEntityIds.has(entityId)) continue;
            const isHighlighted = Boolean(
              highlightSet && highlightSet.has(String(node.id || '')),
            );
            const nodeColor = isHighlighted ? '#FACC15' : node.color || '#00E5FF';
            const pos = Cesium.Cartesian3.fromDegrees(node.lon, node.lat, 2400);
            const labelTxt = String(node.title || node.id || '').slice(0, 32);
            const ent = viewer.entities.add({
              id: entityId,
              name: String(node.title || node.id || 'H3 Archive Node'),
              position: pos,
              point: {
                pixelSize: isHighlighted ? 13 : 9,
                color: olivCssColor(nodeColor, 0.96),
                outlineColor: olivCssColor(
                  isHighlighted ? '#FDE047' : '#080C14',
                  1,
                ),
                outlineWidth: isHighlighted ? 3 : 2,
                disableDepthTestDistance: Number.POSITIVE_INFINITY,
              },
              label: { // i18n-ignore: O.L.I.V. H3 archive node 3D label
                text: labelTxt, // i18n-ignore: O.L.I.V. H3 archive node 3D label
                font: '700 10px ui-monospace, monospace',
                fillColor: olivCssColor(
                  isHighlighted ? '#FEF08A' : '#F8FAFC',
                  0.95,
                ),
                showBackground: true,
                backgroundColor: olivCssColor('#080C14', 0.84),
                disableDepthTestDistance: Number.POSITIVE_INFINITY,
                ...(labelDist ? { distanceDisplayCondition: labelDist } : {}),
                ...(typeof Cesium.Cartesian2 === 'function'
                  ? { pixelOffset: new Cesium.Cartesian2(0, -16) }
                  : {}),
              },
            });
            const h3Inspect = node.inspect || {
              layerId: 'oliv-h3-vault',
              category: 'H3 HISTORICAL VAULT',
              provenance: String(node.provenance || 'CHRONICON_VAULT'),
              title: String(node.title || node.id || 'H3 Archive Node'),
              lat: node.lat,
              lon: node.lon,
              altM: 2400,
              color: nodeColor,
              metrics: [
                { k: 'Node ID', v: String(node.id || i) },
                { k: 'Epoch / Year', v: String(node.year ?? node.epoch ?? '--') },
                { k: 'Domain', v: String(node.domain || node.category || 'Archive') },
                { k: 'H3 Index', v: String(node.h3Cell || node.h3Res4 || '--') },
              ],
              rawText: String(node.summary || node.description || node.title || 'H3 Vault Node'),
            };
            if (ent) ent.__olivInspect = h3Inspect;
            olivInspectPoints.set(entityId, {
              id: entityId,
              group: 'h3-vault',
              position: pos,
              lat: node.lat,
              lon: node.lon,
              altM: 2400,
              entity: ent,
              inspect: h3Inspect,
              priority: isHighlighted ? 12 : 7,
            });
            olivH3VaultEntityIds.add(entityId);
            olivH3VaultRecords.set(entityId, { ...node });
            olivH3VaultNodeEntities.push({
              id: entityId,
              entity: ent,
              position: pos,
              halfW: Math.max(40, labelTxt.length * 3.4 + 10),
              highlighted: isHighlighted,
            });
          }
          olivBridge.declutterH3VaultLabels({
            selectedNodeId,
            hoveredNodeId,
            force: true,
          });
          olivRequestRender('oliv-h3-vault-sync');
          return olivH3VaultEntityIds.size;
        },
        getH3VaultOverlayStats() {
          return {
            entityCount: olivH3VaultEntityIds.size,
            nodeCount: olivH3VaultRecords.size,
            hexCount: Math.max(0, olivH3VaultEntityIds.size - olivH3VaultRecords.size),
          };
        },
        clearAnomalyOverlays() {
          olivClearInspectGroup('anomalies');
          if (!viewer?.entities) return 0;
          let removed = 0;
          for (const prevId of [...olivAnomalyEntityIds]) {
            if (prevId.startsWith('oliv-anom-')) {
              viewer.entities.removeById(prevId);
              olivAnomalyEntityIds.delete(prevId);
              removed += 1;
            }
          }
          if (removed > 0) olivRequestRender('oliv-anomaly-clear');
          return removed;
        },
        syncAnomalyOverlays({ markers = [] } = {}) {
          if (!olivBridge.isReady() || !viewer.entities) return 0;
          olivBridge.clearAnomalyOverlays();
          const list = Array.isArray(markers) ? markers : [];
          for (let i = 0; i < list.length; i += 1) {
            const m = list[i];
            if (!m || !Number.isFinite(m.lat) || !Number.isFinite(m.lon)) continue;
            const id = 'oliv-anom-' + String(m.id || i);
            if (olivAnomalyEntityIds.has(id)) continue;
            const pos = Cesium.Cartesian3.fromDegrees(m.lon, m.lat, 3200);
            const ent = viewer.entities.add({
              id,
              name: String(m.label || m.feedId || 'Anomaly Marker'),
              position: pos,
              point: {
                pixelSize: m.anomalyActive ? 11 : 8,
                color: olivCssColor(m.color || '#00E5FF', m.masked ? 0.45 : 0.94),
                outlineColor: olivCssColor(m.masked ? '#94A3B8' : '#080C14', 1),
                outlineWidth: 2,
                disableDepthTestDistance: Number.POSITIVE_INFINITY,
              },
              label: { // i18n-ignore: O.L.I.V. 3D anomaly marker label
                text: String(m.label || '').slice(0, 34), // i18n-ignore: O.L.I.V. 3D anomaly marker label
                font: '700 10px ui-monospace, monospace',
                fillColor: olivCssColor(m.masked ? '#CBD5E1' : '#F8FAFC', 0.92),
                showBackground: true,
                backgroundColor: olivCssColor('#080C14', 0.84),
                disableDepthTestDistance: Number.POSITIVE_INFINITY,
                distanceDisplayCondition: olivDistanceCondition(0, 9_500_000),
                ...(typeof Cesium.Cartesian2 === 'function'
                  ? { pixelOffset: new Cesium.Cartesian2(0, -16) }
                  : {}),
              },
            });
            const anomInspect = m.inspect || {
              layerId: 'oliv-anomalies',
              category: '13-FEED ANOMALY MONITOR',
              provenance: String(m.provenance || 'LIVE_REMOTE_200'),
              title: String(m.label || m.feedId || 'Anomaly Marker'),
              lat: m.lat,
              lon: m.lon,
              altM: 3200,
              color: m.color || '#00E5FF',
              metrics: [
                { k: 'Feed', v: String(m.feedId || m.source || '--') },
                { k: 'State', v: m.anomalyActive ? 'ANOMALY ACTIVE' : m.masked ? 'MASKED' : 'NOMINAL' },
                { k: 'Score', v: m.score != null ? String(m.score) : '--' },
                { k: 'Magnitude', v: m.value != null ? String(m.value) : '--' },
              ],
              rawText: String(m.detail || m.summary || m.label || 'O.L.I.V. 13-Feed Anomaly'),
            };
            if (ent) ent.__olivInspect = anomInspect;
            olivInspectPoints.set(id, {
              id,
              group: 'anomalies',
              position: pos,
              lat: m.lat,
              lon: m.lon,
              altM: 3200,
              entity: ent,
              inspect: anomInspect,
              priority: m.anomalyActive ? 11 : 6,
            });
            olivAnomalyEntityIds.add(id);
          }
          olivRequestRender('oliv-anomaly-sync');
          return olivAnomalyEntityIds.size;
        },
        syncSiderealSkyMarkers({ targets = [], gmstDeg = 0 } = {}) {
          if (!olivBridge.isReady() || !viewer.entities) return 0;
          olivClearInspectGroup('sidereal-sky');
          for (const prevId of [...olivAnomalyEntityIds]) {
            if (prevId.startsWith('oliv-sidereal-')) {
              viewer.entities.removeById(prevId);
              olivAnomalyEntityIds.delete(prevId);
            }
          }
          const list = Array.isArray(targets) ? targets : [];
          let added = 0;
          for (let i = 0; i < list.length; i += 1) {
            const t = list[i];
            if (
              !t ||
              !Number.isFinite(t.ecefLonDeg) ||
              !Number.isFinite(t.ecefLatDeg)
            ) {
              continue;
            }
            const id = 'oliv-sidereal-' + String(t.id || i);
            const skyAltM = Number(t.celestialRadiusMeters) || 18_500_000;
            const subPos = Cesium.Cartesian3.fromDegrees(t.ecefLonDeg, t.ecefLatDeg, 0);
            const skyPos = Cesium.Cartesian3.fromDegrees(
              t.ecefLonDeg,
              t.ecefLatDeg,
              skyAltM,
            );
            const ent = viewer.entities.add({
              id,
              name: String(t.name || t.shortLabel || 'Sidereal Sky Aperture'),
              position: skyPos,
              point: {
                pixelSize: t.category === 'SIDEREAL_APEX' ? 14 : 11,
                color: olivCssColor(t.color || '#D4AF37', 0.98),
                outlineColor: olivCssColor('#FFFFFF', 0.95),
                outlineWidth: 2,
                disableDepthTestDistance: Number.POSITIVE_INFINITY,
              },
              polyline: {
                positions: [subPos, skyPos],
                width: 1.6,
                material: olivCssColor(t.color || '#D4AF37', 0.45),
              },
              label: { // i18n-ignore: O.L.I.V. GMST sidereal sky marker label
                text:
                  String(t.shortLabel || 'SKY') +
                  ' (GMST ' +
                  String(Math.round(Number(gmstDeg) * 10) / 10) +
                  '°)', // i18n-ignore: O.L.I.V. GMST sidereal sky marker label
                font: '700 10px ui-monospace, monospace',
                fillColor: olivCssColor(t.color || '#FDE68A', 0.98),
                showBackground: true,
                backgroundColor: olivCssColor('#080C14', 0.86),
                disableDepthTestDistance: Number.POSITIVE_INFINITY,
                ...(typeof Cesium.Cartesian2 === 'function'
                  ? { pixelOffset: new Cesium.Cartesian2(0, -18) }
                  : {}),
              },
            });
            const skyInspect = t.inspect || {
              layerId: 'oliv-sidereal-sky',
              category: 'SIDEREAL SKY APEX',
              provenance: 'EPHEMERIS_GMST',
              title: String(t.name || t.shortLabel || 'Sidereal Sky Aperture'),
              lat: t.ecefLatDeg,
              lon: t.ecefLonDeg,
              altM: skyAltM,
              color: t.color || '#D4AF37',
              metrics: [
                { k: 'GMST', v: String(Math.round(Number(gmstDeg) * 10) / 10) + '°' },
                { k: 'RA / Dec', v: (t.raDeg ?? '--') + '° / ' + (t.decDeg ?? '--') + '°' },
                { k: 'Category', v: String(t.category || 'SIDEREAL_APEX') },
                { k: 'Projection Alt', v: Math.round(skyAltM / 1000) + ' km' },
              ],
              rawText: String(t.description || t.name || 'Sidereal Sky Projection'),
            };
            if (ent) ent.__olivInspect = skyInspect;
            olivInspectPoints.set(id, {
              id,
              group: 'sidereal-sky',
              position: skyPos,
              lat: t.ecefLatDeg,
              lon: t.ecefLonDeg,
              altM: skyAltM,
              entity: ent,
              inspect: skyInspect,
              priority: 9,
            });
            olivAnomalyEntityIds.add(id);
            added += 1;
          }
          olivRequestRender('oliv-sidereal-sync');
          return added;
        },
        syncEmergencyProceduralMarkers({ markers = [] } = {}) {
          if (!olivBridge.isReady() || !viewer.entities) return 0;
          olivClearInspectGroup('emergency-markers');
          for (const prevId of [...olivAnomalyEntityIds]) {
            if (prevId.startsWith('oliv-emg-')) {
              viewer.entities.removeById(prevId);
              olivAnomalyEntityIds.delete(prevId);
            }
          }
          const list = Array.isArray(markers) ? markers : [];
          let added = 0;
          for (let i = 0; i < list.length; i += 1) {
            const m = list[i];
            if (!m || !Number.isFinite(m.lat) || !Number.isFinite(m.lon)) continue;
            const id = 'oliv-emg-' + String(m.id || i);
            const altM = Number(m.altMeters) || 350;
            const color = m.color || '#F43F5E';
            const kindTag = String(m.kind || 'EMERGENCY_AIR');
            const shapeSvg =
              kindTag === 'ROTORCRAFT'
                ? 'data:image/svg+xml,' +
                  encodeURIComponent(
                    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><circle cx="12" cy="12" r="5" fill="' +
                      color +
                      '" stroke="#080C14" stroke-width="2"/><path d="M3 12h18M12 3v18" stroke="#F8FAFC" stroke-width="2"/></svg>',
                  )
                : kindTag === 'UAV'
                  ? 'data:image/svg+xml,' +
                    encodeURIComponent(
                      '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><polygon points="12,3 21,19 12,15 3,19" fill="' +
                        color +
                        '" stroke="#080C14" stroke-width="2"/></svg>',
                    )
                  : kindTag === 'RAIL'
                    ? 'data:image/svg+xml,' +
                      encodeURIComponent(
                        '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><rect x="4" y="6" width="16" height="12" rx="3" fill="' +
                          color +
                          '" stroke="#080C14" stroke-width="2"/></svg>',
                      )
                    : 'data:image/svg+xml,' +
                      encodeURIComponent(
                        '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><polygon points="12,2 22,12 12,22 2,12" fill="' +
                          color +
                          '" stroke="#F8FAFC" stroke-width="2"/></svg>',
                      );
            const pos = Cesium.Cartesian3.fromDegrees(m.lon, m.lat, altM);
            const ent = viewer.entities.add({
              id,
              name: String(m.label || m.callsign || kindTag),
              position: pos,
              billboard: {
                image: shapeSvg,
                width: 22,
                height: 22,
                disableDepthTestDistance: Number.POSITIVE_INFINITY,
              },
              label: { // i18n-ignore: O.L.I.V. procedural emergency marker label
                text: String(m.label || m.callsign || kindTag).slice(0, 28), // i18n-ignore: O.L.I.V. procedural emergency marker label
                font: '700 10px ui-monospace, monospace',
                fillColor: olivCssColor('#F8FAFC', 0.96),
                showBackground: true,
                backgroundColor: olivCssColor('#080C14', 0.85),
                disableDepthTestDistance: Number.POSITIVE_INFINITY,
                distanceDisplayCondition: olivDistanceCondition(0, 3_500_000),
                ...(typeof Cesium.Cartesian2 === 'function'
                  ? { pixelOffset: new Cesium.Cartesian2(0, -18) }
                  : {}),
              },
            });
            const emgInspect = m.inspect || {
              layerId: 'oliv-emergency-markers',
              category: 'EMERGENCY / ASSET · ' + kindTag,
              provenance: 'LIVE_REMOTE_200',
              title: String(m.label || m.callsign || kindTag),
              lat: m.lat,
              lon: m.lon,
              altM,
              color,
              metrics: [
                { k: 'Class', v: kindTag },
                { k: 'Callsign', v: String(m.callsign || m.id || '--') },
                { k: 'Altitude', v: Math.round(altM) + ' m' },
                { k: 'Agency / Source', v: String(m.agency || m.source || 'Emergency Feed') },
              ],
              rawText: String(m.detail || m.label || kindTag),
            };
            if (ent) ent.__olivInspect = emgInspect;
            olivInspectPoints.set(id, {
              id,
              group: 'emergency-markers',
              position: pos,
              lat: m.lat,
              lon: m.lon,
              altM,
              entity: ent,
              inspect: emgInspect,
              priority: 10,
            });
            olivAnomalyEntityIds.add(id);
            added += 1;
          }
          olivRequestRender('oliv-emergency-markers-sync');
          return added;
        },
        clearStoryBlackBoxOverlays() {
          olivClearInspectGroup('story-wavefronts');
          if (!viewer?.entities) return 0;
          let removed = 0;
          for (const prevId of [...olivStoryEntityIds]) {
            viewer.entities.removeById(prevId);
            olivStoryEntityIds.delete(prevId);
            removed += 1;
          }
          if (removed > 0) olivRequestRender('oliv-story-clear');
          return removed;
        },
        syncStoryBlackBoxOverlays({
          anchor = null,
          wavefrontRings = [],
          triangulation = null,
        } = {}) {
          if (!olivBridge.isReady() || !viewer.entities) return 0;
          olivBridge.clearStoryBlackBoxOverlays();
          if (
            anchor &&
            Number.isFinite(anchor.lat) &&
            Number.isFinite(anchor.lon)
          ) {
            const anchorId = 'oliv-story-anchor';
            const anchorPos = Cesium.Cartesian3.fromDegrees(anchor.lon, anchor.lat, 1800);
            const anchorEnt = viewer.entities.add({
              id: anchorId,
              name: '4D Black-Box Story Anchor',
              position: anchorPos,
              point: {
                pixelSize: 13,
                color: olivCssColor('#D4AF37', 0.98),
                outlineColor: olivCssColor('#00E5FF', 1),
                outlineWidth: 3,
                disableDepthTestDistance: Number.POSITIVE_INFINITY,
              },
            });
            const anchorInspect = {
              layerId: 'oliv-story-wavefronts',
              category: '4D WAVEFRONT ANCHOR',
              provenance: 'BLACK_BOX_FORENSIC',
              title: String(anchor.title || anchor.label || '4D Black-Box Story Anchor'),
              lat: anchor.lat,
              lon: anchor.lon,
              altM: 1800,
              color: '#D4AF37',
              metrics: [
                { k: 'Event Epoch', v: String(anchor.timeUtc || anchor.year || 'Active Scene') },
                { k: 'Wavefront Rings', v: String((wavefrontRings || []).length) },
              ],
              rawText: String(anchor.summary || anchor.title || '4D Black-Box Forensic Anchor'),
            };
            if (anchorEnt) anchorEnt.__olivInspect = anchorInspect;
            olivInspectPoints.set(anchorId, {
              id: anchorId,
              group: 'story-wavefronts',
              position: anchorPos,
              lat: anchor.lat,
              lon: anchor.lon,
              altM: 1800,
              entity: anchorEnt,
              inspect: anchorInspect,
              priority: 10,
            });
            olivStoryEntityIds.add(anchorId);
          }
          const rings = Array.isArray(wavefrontRings) ? wavefrontRings : [];
          for (let i = 0; i < rings.length; i += 1) {
            const r = rings[i];
            if (!r || !Array.isArray(r.ringCoordinates) || r.ringCoordinates.length < 3) {
              continue;
            }
            const pts = [];
            for (let k = 0; k < r.ringCoordinates.length; k += 1) {
              const pair = r.ringCoordinates[k];
              if (!Array.isArray(pair) || !Number.isFinite(pair[0]) || !Number.isFinite(pair[1])) {
                continue;
              }
              pts.push(Cesium.Cartesian3.fromDegrees(pair[1], pair[0], 2200));
            }
            if (pts.length < 3) continue;
            const rid = 'oliv-story-ring-' + String(r.id || i);
            const ringEnt = viewer.entities.add({
              id: rid,
              name: String(r.label || r.kind || 'Wavefront Ring'),
              polyline: {
                positions: pts,
                width: 2.6,
                material: olivCssColor(r.color || '#00E5FF', 0.85),
                ...(Cesium.ArcType?.GEODESIC !== undefined
                  ? { arcType: Cesium.ArcType.GEODESIC }
                  : {}),
              },
            });
            const ringInspect = {
              layerId: 'oliv-story-wavefronts',
              category: '4D PROPAGATION WAVEFRONT',
              provenance: 'PHYSICS_WAVEFRONT',
              title: String(r.label || r.kind || 'Wavefront Ring'),
              lat: Number(anchor?.lat ?? r.ringCoordinates[0]?.[0] ?? 0),
              lon: Number(anchor?.lon ?? r.ringCoordinates[0]?.[1] ?? 0),
              altM: 2200,
              color: r.color || '#00E5FF',
              metrics: [
                { k: 'Wave Mode', v: String(r.kind || 'Acoustic / Seismic') },
                { k: 'Radius', v: r.radiusKm ? Math.round(r.radiusKm) + ' km' : '--' },
              ],
              rawText: String(r.label || r.kind || '4D Wavefront Ring'),
            };
            if (ringEnt) ringEnt.__olivInspect = ringInspect;
            olivInspectPolylines.set(rid, {
              id: rid,
              group: 'story-wavefronts',
              positions: pts,
              entity: ringEnt,
              inspect: ringInspect,
              priority: 6,
            });
            olivStoryEntityIds.add(rid);
          }
          if (triangulation?.ok && Array.isArray(triangulation.rays)) {
            const tgt = triangulation.target;
            if (tgt && Number.isFinite(tgt.lat) && Number.isFinite(tgt.lon)) {
              const fixId = 'oliv-story-tri-fix';
              const fixPos = Cesium.Cartesian3.fromDegrees(
                tgt.lon,
                tgt.lat,
                Number(tgt.altM) || 5000,
              );
              const fixEnt = viewer.entities.add({
                id: fixId,
                name: '3D Triangulated Bearing Fix',
                position: fixPos,
                point: {
                  pixelSize: 12,
                  color: olivCssColor('#EC4899', 0.98),
                  outlineColor: olivCssColor('#FFFFFF', 1),
                  outlineWidth: 2,
                  disableDepthTestDistance: Number.POSITIVE_INFINITY,
                },
              });
              const fixInspect = {
                layerId: 'oliv-story-wavefronts',
                category: '3D TRIANGULATION FIX',
                provenance: 'MULTI_RAY_SOLVER',
                // i18n-ignore: O.L.I.V. telemetry dossier title
                title: '3D Triangulated Bearing Fix',
                lat: tgt.lat,
                lon: tgt.lon,
                altM: Number(tgt.altM) || 5000,
                color: '#EC4899',
                metrics: [
                  { k: 'Rays', v: String(triangulation.rays.length) },
                  { k: 'Altitude', v: Math.round(Number(tgt.altM) || 5000) + ' m' },
                ],
                rawText: '3D Triangulated Fix at ' + tgt.lat + ', ' + tgt.lon,
              };
              if (fixEnt) fixEnt.__olivInspect = fixInspect;
              olivInspectPoints.set(fixId, {
                id: fixId,
                group: 'story-wavefronts',
                position: fixPos,
                lat: tgt.lat,
                lon: tgt.lon,
                altM: Number(tgt.altM) || 5000,
                entity: fixEnt,
                inspect: fixInspect,
                priority: 11,
              });
              olivStoryEntityIds.add(fixId);
              for (let i = 0; i < triangulation.rays.length; i += 1) {
                const ray = triangulation.rays[i];
                if (!ray?.observer) continue;
                const rayId = 'oliv-story-tri-ray-' + String(ray.id || i);
                const obsPos = Cesium.Cartesian3.fromDegrees(
                  ray.observer.lon,
                  ray.observer.lat,
                  Number(ray.observer.altM) || 50,
                );
                viewer.entities.add({
                  id: rayId,
                  name: 'Camera Bearing Ray ' + String(ray.label || i + 1),
                  polyline: {
                    positions: [obsPos, fixPos],
                    width: 2.2,
                    material: olivCssColor('#FACC15', 0.9),
                  },
                });
                olivStoryEntityIds.add(rayId);
              }
            }
          }
          olivRequestRender('oliv-story-sync');
          return olivStoryEntityIds.size;
        },
        clearOntologyGlobeArcs() {
          olivClearInspectGroup('ontology');
          if (!viewer?.entities) {
            olivOntologyEntityIds.clear();
            olivOntologyArcRecords.length = 0;
            olivOntologyNodeRecords.length = 0;
            olivOntologyGlobeStats = {
              active: false,
              arcCount: 0,
              nodeCount: 0,
              entityCount: 0,
              maxPeakAltM: 0,
              nodeElevationM: 0,
              culledNodeCount: 0,
              horizonSplitArcCount: 0,
              arcsMeta: [],
            };
            return 0;
          }
          const removed = olivOntologyEntityIds.size;
          for (const prevId of olivOntologyEntityIds) {
            viewer.entities.removeById(prevId);
          }
          olivOntologyEntityIds.clear();
          olivOntologyArcRecords.length = 0;
          olivOntologyNodeRecords.length = 0;
          olivOntologyGlobeStats = {
            active: false,
            arcCount: 0,
            nodeCount: 0,
            entityCount: 0,
            maxPeakAltM: 0,
            nodeElevationM: 0,
            culledNodeCount: 0,
            horizonSplitArcCount: 0,
            arcsMeta: [],
          };
          if (removed > 0) {
            olivRequestRender('oliv-ontology-arcs-clear');
          }
          return removed;
        },
        computeOntologyArcProfile(latA, lonA, latB, lonB, opts = {}) {
          const distM = olivHaversineM(latA, lonA, latB, lonB);
          const distKm = Number.isFinite(distM) ? distM / 1000 : 0;
          const camH = Number.isFinite(opts?.camHeightM)
            ? opts.camHeightM
            : viewer.camera?.positionCartographic?.height;
          const nodeOffsetM = olivComputeOntologyNodeOffsetM(camH);
          const startSurfaceM = Number.isFinite(opts?.startSurfaceM)
            ? opts.startSurfaceM
            : 0;
          const endSurfaceM = Number.isFinite(opts?.endSurfaceM)
            ? opts.endSurfaceM
            : 0;
          const peakAltM = olivComputeOntologyArcPeakAltM(distKm);
          return {
            distKm: Math.round(distKm * 100) / 100,
            peakAltM: Math.round(peakAltM * 10) / 10,
            nodeOffsetM: Math.round(nodeOffsetM * 10) / 10,
            startAltM: Math.round((startSurfaceM + nodeOffsetM) * 10) / 10,
            endAltM: Math.round((endSurfaceM + nodeOffsetM) * 10) / 10,
          };
        },
        updateOntologyHorizonCulling() {
          return olivUpdateOntologyHorizonCulling();
        },
        syncOntologyGlobeArcs({
          anchor = null,
          nodes = [],
          links = [],
          highlightedPathNodeIds = null,
        } = {}) {
          if (!olivBridge.isReady() || !viewer.entities) return 0;
          olivClearInspectGroup('ontology');
          for (const prevId of olivOntologyEntityIds) {
            viewer.entities.removeById(prevId);
          }
          olivOntologyEntityIds.clear();
          olivOntologyArcRecords.length = 0;
          olivOntologyNodeRecords.length = 0;

          const pathSet =
            highlightedPathNodeIds instanceof Set
              ? highlightedPathNodeIds
              : Array.isArray(highlightedPathNodeIds)
                ? new Set(highlightedPathNodeIds.map(String))
                : null;
          const classColors = {
            H3_CELL: '#00E5FF',
            INFRASTRUCTURE_ASSET: '#38BDF8',
            HISTORICAL_CHRONICLE: '#D4AF37',
            CHRONOS_MIRROR_EPOCH: '#A855F7',
            LIVE_SENSOR_ANOMALY: '#F97316',
            SCRIPTORIUM_FORECAST: '#10B981',
          };

          const camHeightM = viewer.camera?.positionCartographic?.height;
          const nodeOffsetM = olivComputeOntologyNodeOffsetM(camHeightM);
          const sampleSurfaceM = olivSampleSurfaceHeightM;

          const geoNodeById = new Map();
          const listNodes = Array.isArray(nodes) ? nodes : [];
          let renderedNodeCount = 0;
          for (let i = 0; i < listNodes.length && renderedNodeCount < 64; i += 1) {
            const n = listNodes[i];
            if (!n || !Number.isFinite(Number(n.lat)) || !Number.isFinite(Number(n.lon))) {
              continue;
            }
            const lat = Number(n.lat);
            const lon = Number(n.lon);
            const nid = String(n.key || n.id || i);
            const surfaceHeightM = sampleSurfaceM(lat, lon);
            const nodeAltM = surfaceHeightM + nodeOffsetM;
            geoNodeById.set(nid, { ...n, lat, lon, surfaceHeightM, nodeAltM });
            const isAnchor = Boolean(
              anchor && String(anchor.key || anchor.id || '') === nid,
            );
            const inPath = Boolean(pathSet && pathSet.has(nid));
            const hexCol = inPath
              ? '#FACC15'
              : n.color || classColors[n.nodeClass] || '#00E5FF';
            const entId = 'oliv-onto-node-' + nid;
            if (olivOntologyEntityIds.has(entId)) continue;
            const nodePos = Cesium.Cartesian3.fromDegrees(lon, lat, nodeAltM);
            const nodeEnt = viewer.entities.add({
              id: entId,
              name: String(n.label || nid),
              position: nodePos,
              point: {
                pixelSize: isAnchor ? 13 : inPath ? 11 : 8,
                color: olivCssColor(hexCol, 0.96),
                outlineColor: olivCssColor(inPath ? '#FFFFFF' : '#080C14', 1),
                outlineWidth: isAnchor || inPath ? 2.5 : 1.5,
                disableDepthTestDistance: Number.POSITIVE_INFINITY,
              },
            });
            const ontoNodeInspect = n.inspect || {
              layerId: 'oliv-ontology-arcs',
              category: '3D ONTOLOGY NODE · ' + String(n.nodeClass || 'ENTITY'),
              provenance: 'ONTOLOGY_GRAPH',
              title: String(n.label || nid),
              lat,
              lon,
              altM: Math.round(nodeAltM),
              color: hexCol,
              metrics: [
                { k: 'Node Class', v: String(n.nodeClass || 'ENTITY') },
                { k: 'Key', v: nid },
                { k: 'Surface Elev', v: Math.round(surfaceHeightM) + ' m' },
                { k: 'Graph Role', v: isAnchor ? 'Anchor' : inPath ? 'Highlighted Path' : 'Linked Node' },
              ],
              rawText: String(n.summary || n.label || nid),
            };
            if (nodeEnt) nodeEnt.__olivInspect = ontoNodeInspect;
            olivInspectPoints.set(entId, {
              id: entId,
              group: 'ontology',
              position: nodePos,
              lat,
              lon,
              altM: nodeAltM,
              entity: nodeEnt,
              inspect: ontoNodeInspect,
              priority: isAnchor ? 11 : 7,
            });
            olivOntologyEntityIds.add(entId);
            olivOntologyNodeRecords.push({
              id: nid,
              entity: nodeEnt,
              lat,
              lon,
              surfaceHeightM,
              lastAltM: nodeAltM,
              position: nodePos,
            });
            renderedNodeCount += 1;
          }

          const anchorLat = Number(anchor?.lat);
          const anchorLon = Number(anchor?.lon);
          const hasAnchor = Number.isFinite(anchorLat) && Number.isFinite(anchorLon);
          const anchorSurfaceM = hasAnchor ? sampleSurfaceM(anchorLat, anchorLon) : 0;
          const listLinks = Array.isArray(links) ? links : [];
          let arcCount = 0;
          let maxPeakAltM = 0;
          const arcsMeta = [];

          // Phase 3B.3.1 (3A): True great-circle spherical slerp with smooth
          // distance-proportional low-profile altitude peak:
          // peakAltM = Math.min(280_000, Math.max(45, distKm * 22))
          const buildArcPositions = (
            latA,
            lonA,
            startAltM,
            latB,
            lonB,
            endAltM,
          ) => {
            const distM = olivHaversineM(latA, lonA, latB, lonB);
            if (!Number.isFinite(distM) || distM < 250) return null;
            const distKm = distM / 1000;
            const peakAltM = olivComputeOntologyArcPeakAltM(distKm);
            const steps = Math.max(20, Math.min(72, Math.ceil(distKm / 220)));
            const toRad = Math.PI / 180;
            const toDeg = 180 / Math.PI;
            const rLat1 = latA * toRad;
            const rLon1 = lonA * toRad;
            const rLat2 = latB * toRad;
            const rLon2 = lonB * toRad;
            const x1 = Math.cos(rLat1) * Math.cos(rLon1);
            const y1 = Math.cos(rLat1) * Math.sin(rLon1);
            const z1 = Math.sin(rLat1);
            const x2 = Math.cos(rLat2) * Math.cos(rLon2);
            const y2 = Math.cos(rLat2) * Math.sin(rLon2);
            const z2 = Math.sin(rLat2);
            const dot = Math.max(-1, Math.min(1, x1 * x2 + y1 * y2 + z1 * z2));
            const omega = Math.acos(dot);
            const sinOmega = Math.sin(omega);
            const dLon = olivShortestDeltaLon(lonA, lonB);
            const out = [];
            for (let s = 0; s <= steps; s += 1) {
              const u = s / steps;
              let pLat;
              let pLon;
              if (sinOmega > 1e-6) {
                const w1 = Math.sin((1 - u) * omega) / sinOmega;
                const w2 = Math.sin(u * omega) / sinOmega;
                const vx = w1 * x1 + w2 * x2;
                const vy = w1 * y1 + w2 * y2;
                const vz = w1 * z1 + w2 * z2;
                pLat = Math.atan2(vz, Math.hypot(vx, vy)) * toDeg;
                pLon = olivWrapLon180(Math.atan2(vy, vx) * toDeg);
              } else {
                pLat = latA + (latB - latA) * u;
                pLon = olivWrapLon180(lonA + dLon * u);
              }
              const baseAltM = startAltM + (endAltM - startAltM) * u;
              const altM = baseAltM + Math.sin(Math.PI * u) * peakAltM;
              out.push(Cesium.Cartesian3.fromDegrees(pLon, pLat, altM));
            }
            return { positions: out, distKm, peakAltM };
          };

          for (let i = 0; i < listLinks.length && arcCount < 48; i += 1) {
            const lnk = listLinks[i];
            if (!lnk) continue;
            const src = geoNodeById.get(String(lnk.source || ''));
            const tgt = geoNodeById.get(String(lnk.target || ''));
            const fromLat = src ? src.lat : hasAnchor ? anchorLat : NaN;
            const fromLon = src ? src.lon : hasAnchor ? anchorLon : NaN;
            const fromAltM = src ? src.nodeAltM : anchorSurfaceM + nodeOffsetM;
            const toLat = tgt ? tgt.lat : NaN;
            const toLon = tgt ? tgt.lon : NaN;
            const toAltM = tgt ? tgt.nodeAltM : nodeOffsetM;
            if (
              !Number.isFinite(fromLat) ||
              !Number.isFinite(fromLon) ||
              !Number.isFinite(toLat) ||
              !Number.isFinite(toLon)
            ) {
              continue;
            }
            const built = buildArcPositions(
              fromLat,
              fromLon,
              fromAltM,
              toLat,
              toLon,
              toAltM,
            );
            if (!built || built.positions.length < 2) continue;
            const isPathEdge = Boolean(
              pathSet &&
                pathSet.has(String(lnk.source || '')) &&
                pathSet.has(String(lnk.target || '')),
            );
            const arcColor = isPathEdge
              ? '#FACC15'
              : lnk.color ||
                classColors[tgt?.nodeClass] ||
                '#00E5FF';
            const arcId = 'oliv-onto-arc-' + String(lnk.key || i);
            if (olivOntologyEntityIds.has(arcId)) continue;
            const visiblePositions = built.positions.slice();
            const posProp =
              typeof Cesium.CallbackProperty === 'function'
                ? new Cesium.CallbackProperty(() => visiblePositions, false)
                : visiblePositions;
            const arcEnt = viewer.entities.add({
              id: arcId,
              name: String(lnk.relation || 'ONTOLOGY_LINK'),
              polyline: {
                positions: posProp,
                width: isPathEdge ? 3.2 : 1.9,
                material: olivCssColor(arcColor, isPathEdge ? 0.96 : 0.72),
                clampToGround: false,
                ...(Cesium.ArcType?.NONE !== undefined
                  ? { arcType: Cesium.ArcType.NONE }
                  : {}),
              },
            });
            const arcInspect = {
              layerId: 'oliv-ontology-arcs',
              category: '3D ONTOLOGY ARC',
              provenance: 'ONTOLOGY_GRAPH',
              title: String(lnk.relation || 'ONTOLOGY_LINK') + ' (' + String(src?.label || lnk.source || '') + ' -> ' + String(tgt?.label || lnk.target || '') + ')',
              lat: (fromLat + toLat) * 0.5,
              lon: (fromLon + toLon) * 0.5,
              altM: Math.round(built.peakAltM),
              color: arcColor,
              metrics: [
                { k: 'Relation', v: String(lnk.relation || 'LINKED') },
                { k: 'Great-Circle Span', v: Math.round(built.distKm) + ' km' },
                { k: 'Arc Apex', v: Math.round(built.peakAltM) + ' m' },
                { k: 'Source -> Target', v: String(lnk.source || '') + ' -> ' + String(lnk.target || '') },
              ],
              rawText: String(lnk.relation || 'ONTOLOGY_LINK') + ' · ' + Math.round(built.distKm) + ' km',
            };
            if (arcEnt) arcEnt.__olivInspect = arcInspect;
            olivInspectPolylines.set(arcId, {
              id: arcId,
              group: 'ontology',
              positions: visiblePositions,
              entity: arcEnt,
              inspect: arcInspect,
              priority: isPathEdge ? 9 : 5,
            });
            olivOntologyEntityIds.add(arcId);
            olivOntologyArcRecords.push({
              id: arcId,
              entity: arcEnt,
              distKm: built.distKm,
              peakAltM: built.peakAltM,
              fullPositions: built.positions,
              visiblePositions,
            });
            if (built.peakAltM > maxPeakAltM) maxPeakAltM = built.peakAltM;
            arcsMeta.push({
              key: String(lnk.key || i),
              distKm: Math.round(built.distKm * 10) / 10,
              peakAltM: Math.round(built.peakAltM * 10) / 10,
            });
            arcCount += 1;
          }

          olivOntologyGlobeStats = {
            active: olivOntologyEntityIds.size > 0,
            arcCount,
            nodeCount: renderedNodeCount,
            entityCount: olivOntologyEntityIds.size,
            maxPeakAltM: Math.round(maxPeakAltM * 10) / 10,
            nodeElevationM: Math.round(nodeOffsetM * 10) / 10,
            culledNodeCount: 0,
            horizonSplitArcCount: 0,
            arcsMeta,
          };
          olivUpdateOntologyHorizonCulling();
          olivRequestRender('oliv-ontology-arcs');
          return olivOntologyEntityIds.size;
        },
        getOntologyGlobeStats() {
          return {
            ...olivOntologyGlobeStats,
            arcsMeta: Array.isArray(olivOntologyGlobeStats.arcsMeta)
              ? olivOntologyGlobeStats.arcsMeta.map((m) => ({ ...m }))
              : [],
          };
        },
        getViewportEnvelope() {
          if (!olivBridge.isReady() || !viewer?.camera) return null;
          const pos = viewer.camera.positionCartographic;
          const lat = pos && Number.isFinite(pos.latitude) ? Cesium.Math.toDegrees(pos.latitude) : -34.4385;
          const lon = pos && Number.isFinite(pos.longitude) ? Cesium.Math.toDegrees(pos.longitude) : 138.5117;
          const heightM = pos && Number.isFinite(pos.height) ? pos.height : 120_000;
          let bbox = null;
          try {
            const rect = viewer.camera.computeViewRectangle?.();
            if (rect) {
              const south = Math.max(-85, Math.min(85, Cesium.Math.toDegrees(rect.south)));
              const west = Math.max(-180, Math.min(180, Cesium.Math.toDegrees(rect.west)));
              const north = Math.max(-85, Math.min(85, Cesium.Math.toDegrees(rect.north)));
              const east = Math.max(-180, Math.min(180, Cesium.Math.toDegrees(rect.east)));
              if (
                Number.isFinite(south) &&
                Number.isFinite(west) &&
                Number.isFinite(north) &&
                Number.isFinite(east)
              ) {
                bbox = [
                  Math.round(south * 1000) / 1000,
                  Math.round(west * 1000) / 1000,
                  Math.round(north * 1000) / 1000,
                  Math.round(east * 1000) / 1000,
                ];
              }
            }
          } catch {
            bbox = null;
          }
          if (!bbox) {
            const spanLat = Math.max(1.2, Math.min(72, (heightM / 111_320) * 0.9));
            const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
            const spanLon = Math.max(1.2, Math.min(140, spanLat / cosLat));
            bbox = [
              Math.round(Math.max(-85, lat - spanLat) * 1000) / 1000,
              Math.round(Math.max(-180, lon - spanLon) * 1000) / 1000,
              Math.round(Math.min(85, lat + spanLat) * 1000) / 1000,
              Math.round(Math.min(180, lon + spanLon) * 1000) / 1000,
            ];
          }
          return {
            lat: Math.round(lat * 10000) / 10000,
            lon: Math.round(lon * 10000) / 10000,
            heightM: Math.round(heightM),
            bbox,
          };
        },
        onCameraMoveEnd(callback) {
          if (typeof callback !== 'function') return () => {};
          olivMoveEndListeners.add(callback);
          return () => {
            olivMoveEndListeners.delete(callback);
          };
        },
        clearLivingWorldOverlay(groupKey = null) {
          if (groupKey) {
            olivClearInspectGroup('lw-' + String(groupKey));
          } else {
            for (const k of olivLivingWorldGroups.keys()) {
              olivClearInspectGroup('lw-' + String(k));
            }
          }
          if (!viewer?.entities) {
            if (groupKey) olivLivingWorldGroups.delete(String(groupKey));
            else olivLivingWorldGroups.clear();
            olivLwLabelRecords.length = 0;
            return 0;
          }
          let removed = 0;
          const keys = groupKey ? [String(groupKey)] : [...olivLivingWorldGroups.keys()];
          const removedSet = new Set();
          for (const k of keys) {
            const ids = olivLivingWorldGroups.get(k);
            if (!ids) continue;
            for (const eid of ids) {
              removedSet.add(eid);
              if (viewer.entities.removeById(eid)) removed += 1;
            }
            olivLivingWorldGroups.delete(k);
          }
          if (removedSet.size > 0) {
            olivClearEntityMetaSet(removedSet);
            for (let i = olivLwLabelRecords.length - 1; i >= 0; i -= 1) {
              if (removedSet.has(olivLwLabelRecords[i].id)) {
                olivLwLabelRecords.splice(i, 1);
              }
            }
          }
          if (removed > 0) olivRequestRender('oliv-living-world-clear');
          return removed;
        },
        syncLivingWorldOverlay(groupKeyOrPayload, maybePayload = null) {
          if (!olivBridge.isReady() || !viewer?.entities) return 0;
          const hasGroup = typeof groupKeyOrPayload === 'string';
          const gk = hasGroup ? String(groupKeyOrPayload || 'default') : 'default';
          const payload = (hasGroup ? maybePayload : groupKeyOrPayload) || {};
          olivBridge.clearLivingWorldOverlay(gk);
          const ids = new Set();
          const inspectGroup = 'lw-' + gk;
          const pts = Array.isArray(payload.points) ? payload.points : [];
          for (let i = 0; i < pts.length && i < 600; i += 1) {
            const p = pts[i];
            const lat = Number(p?.lat);
            const lon = Number(p?.lon);
            if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
            const altM = Number.isFinite(Number(p.altM)) ? Number(p.altM) : 35;
            const eid = 'oliv-lw-' + gk + '-pt-' + String(p.id || i);
            if (ids.has(eid)) continue;
            const pos = Cesium.Cartesian3.fromDegrees(lon, lat, altM);
            const maxCamAltM = Number.isFinite(Number(p.labelMaxCameraAltM))
              ? Number(p.labelMaxCameraAltM)
              : null;
            const maxSlantM = Number.isFinite(Number(p.labelMaxDistM))
              ? Number(p.labelMaxDistM)
              : 350_000;
            const entityMaxCamAltM = Number.isFinite(Number(p.entityMaxCameraAltM))
              ? Number(p.entityMaxCameraAltM)
              : null;
            const ptInspect = p.inspect || {
              layerId: 'oliv-living-world-' + gk,
              category: String(p.category || 'LIVING WORLD · ' + gk.toUpperCase()),
              provenance: String(p.provenance || 'LIVE_REMOTE_200'),
              title: String(p.name || p.label || eid),
              lat,
              lon,
              altM: Math.round(altM),
              color: p.color || '#00E5FF',
              metrics: [
                { k: 'Group', v: gk },
                { k: 'Label', v: String(p.label || p.name || eid) },
              ],
              rawText: String(p.rawText || p.name || p.label || eid),
            };
            let ent = null;
            if (p.isChevron) {
              const chev = globalThis.__OLIV_PILL_ATLAS__?.getChevronSprite?.({
                color: p.color || '#F97316',
                bearingDeg: Number(p.bearingDeg) || 0,
                size: Number(p.size) || 16,
                scale: 2,
              });
              const chevSpec = {
                id: eid,
                name: String(p.name || p.label || eid),
                position: pos,
              };
              if (chev && chev.image) {
                chevSpec.billboard = {
                  image: chev.image,
                  width: chev.width,
                  height: chev.height,
                  disableDepthTestDistance: Number.POSITIVE_INFINITY,
                };
              } else {
                chevSpec.point = {
                  pixelSize: 7,
                  color: olivCssColor(p.color || '#F97316', 0.94),
                  outlineColor: olivCssColor('#080C14', 0.95),
                  outlineWidth: 1.5,
                  disableDepthTestDistance: Number.POSITIVE_INFINITY,
                };
              }
              ent = viewer.entities.add(chevSpec);
            } else {
              const fullLabel = p.label ? String(p.label).slice(0, 64) : '';
              const entSpec = {
                id: eid,
                name: String(p.name || fullLabel || eid),
                position: pos,
                point: {
                  pixelSize: Number(p.pixelSize ?? p.size) || 8,
                  color: olivCssColor(p.color || '#00E5FF', 0.94),
                  outlineColor: olivCssColor('#080C14', 0.95),
                  outlineWidth: 1.5,
                  ...(p.pillForeground ? { eyeOffset: olivEyeOffset(-50) } : {}),
                  disableDepthTestDistance: Number.POSITIVE_INFINITY,
                },
              };
              let pillInfo = null;
              if (fullLabel) {
                pillInfo = olivBuildCanvasPillProps({
                  text: fullLabel,
                  dotColor: p.useCanvasPill ? p.color || '#00E5FF' : null,
                  borderColor: p.color || 'rgba(0, 229, 255, 0.5)',
                  textColor: p.labelColor || '#F8FAFC',
                  fontSize: 10.5,
                  pixelOffsetY: -15,
                  maxSlantM,
                  foreground: Boolean(p.pillForeground),
                  depthTest: false,
                });
                if (pillInfo?.billboard) entSpec.billboard = pillInfo.billboard;
                else if (pillInfo?.label) entSpec.label = pillInfo.label;
              }
              ent = viewer.entities.add(entSpec);
              if (fullLabel && ent) {
                olivLwLabelRecords.push({
                  id: eid,
                  group: gk,
                  entity: ent,
                  position: pos,
                  text: fullLabel,
                  isPillBillboard: Boolean(pillInfo?.isPillBillboard),
                  pillWidth: pillInfo?.width || Math.max(48, fullLabel.length * 6.4 + 14),
                  maxCameraAltM: maxCamAltM,
                  maxSlantM: maxSlantM,
                  isRadarPin: Boolean(p.isRadarPin),
                  priority: Number(p.priority) || 1,
                });
              }
            }
            if (ent) {
              ent.__olivInspect = ptInspect;
              if (entityMaxCamAltM !== null) {
                olivPhase3b4EntityMeta.set(eid, {
                  entity: ent,
                  position: pos,
                  entityMaxCameraAltM: entityMaxCamAltM,
                  horizonCullLowPitchM: null,
                });
              }
            }
            olivInspectPoints.set(eid, {
              id: eid,
              group: inspectGroup,
              position: pos,
              lat,
              lon,
              altM,
              entity: ent,
              inspect: ptInspect,
              priority: Number(p.priority) || (p.isChevron ? 6 : 8),
            });
            ids.add(eid);
          }
          const lines = Array.isArray(payload.polylines)
            ? payload.polylines
            : Array.isArray(payload.lines)
              ? payload.lines
              : [];
          for (let i = 0; i < lines.length && i < 240; i += 1) {
            const ln = lines[i];
            const coords = Array.isArray(ln?.coords) ? ln.coords : [];
            if (coords.length < 2) continue;
            const positions = [];
            let sumLat = 0;
            let sumLon = 0;
            let validCount = 0;
            for (let j = 0; j < coords.length; j += 1) {
              const c = coords[j];
              let lat;
              let lon;
              if (Array.isArray(c)) {
                if (Math.abs(Number(c[0])) <= 90 && Math.abs(Number(c[1])) > 90) {
                  lat = Number(c[0]);
                  lon = Number(c[1]);
                } else {
                  lat = Number(c[1]);
                  lon = Number(c[0]);
                }
              } else {
                lat = Number(c?.lat);
                lon = Number(c?.lon);
              }
              const altM = Number(c?.altM ?? ln.altM ?? 40);
              if (Number.isFinite(lat) && Number.isFinite(lon)) {
                positions.push(Cesium.Cartesian3.fromDegrees(lon, lat, Number.isFinite(altM) ? altM : 40));
                sumLat += lat;
                sumLon += lon;
                validCount += 1;
              }
            }
            if (positions.length < 2) continue;
            const eid = 'oliv-lw-' + gk + '-ln-' + String(ln.id || i);
            if (ids.has(eid)) continue;
            const baseCol = olivCssColor(ln.color || '#38BDF8', Number(ln.alpha) || 0.8);
            const mat =
              ln.dashed && typeof Cesium.PolylineDashMaterialProperty === 'function'
                ? new Cesium.PolylineDashMaterialProperty({ color: baseCol, dashLength: 14 })
                : baseCol;
            const lnEnt = viewer.entities.add({
              id: eid,
              name: String(ln.label || eid),
              polyline: {
                positions,
                width: Number(ln.width) || 2.2,
                material: mat,
                clampToGround: Boolean(ln.clampToGround),
                ...(Cesium.ArcType?.GEODESIC !== undefined ? { arcType: Cesium.ArcType.GEODESIC } : {}),
              },
            });
            const lnInspect = ln.inspect || {
              layerId: 'oliv-living-world-' + gk,
              category: 'CORRIDOR · ' + gk.toUpperCase(),
              provenance: 'LIVE_REMOTE_200',
              title: String(ln.label || eid),
              lat: validCount > 0 ? sumLat / validCount : -34.4385,
              lon: validCount > 0 ? sumLon / validCount : 138.5117,
              altM: Number(ln.altM) || 40,
              color: ln.color || '#38BDF8',
              metrics: [
                { k: 'Corridor', v: String(ln.label || eid) },
                { k: 'Waypoints', v: String(positions.length) },
              ],
              rawText: String(ln.label || eid),
            };
            if (lnEnt) {
              lnEnt.__olivInspect = lnInspect;
              if (Number.isFinite(Number(ln.entityMaxCameraAltM))) {
                olivPhase3b4EntityMeta.set(eid, {
                  entity: lnEnt,
                  position: positions[positions.length >> 1],
                  entityMaxCameraAltM: Number(ln.entityMaxCameraAltM),
                  horizonCullLowPitchM: null,
                });
              }
            }
            olivInspectPolylines.set(eid, {
              id: eid,
              group: inspectGroup,
              positions,
              entity: lnEnt,
              inspect: lnInspect,
              priority: 5,
            });
            if (Array.isArray(ln.polygonRing) && ln.polygonRing.length >= 3) {
              olivInspectPolygons.set(eid, {
                id: eid,
                group: inspectGroup,
                ring: ln.polygonRing,
                entity: lnEnt,
                inspect: lnInspect,
                priority: 5,
              });
            }
            ids.add(eid);
          }
          const polys = Array.isArray(payload.polygons) ? payload.polygons : [];
          for (let i = 0; i < polys.length && i < 80; i += 1) {
            const pg = polys[i];
            const ring = Array.isArray(pg?.ring) ? pg.ring : [];
            if (ring.length < 3) continue;
            const flat = [];
            const normRing = [];
            let sLat = 0;
            let sLon = 0;
            for (let j = 0; j < ring.length; j += 1) {
              const c = ring[j];
              const lat = Number(c?.lat ?? c?.[1]);
              const lon = Number(c?.lon ?? c?.[0]);
              if (Number.isFinite(lat) && Number.isFinite(lon)) {
                flat.push(lon, lat);
                normRing.push([lon, lat]);
                sLat += lat;
                sLon += lon;
              }
            }
            if (flat.length < 6) continue;
            const eid = 'oliv-lw-' + gk + '-pg-' + String(pg.id || i);
            if (ids.has(eid)) continue;
            const pgEnt = viewer.entities.add({
              id: eid,
              name: String(pg.label || eid),
              polygon: {
                hierarchy: Cesium.Cartesian3.fromDegreesArray(flat),
                height: Number(pg.minAltM) || 0,
                extrudedHeight: Number(pg.maxAltM) || 2500,
                material: olivCssColor(pg.color || '#F59E0B', 0.16),
                outline: true,
                outlineColor: olivCssColor(pg.color || '#F59E0B', 0.72),
              },
            });
            const pgInspect = pg.inspect || {
              layerId: 'oliv-living-world-' + gk,
              category: 'AIRSPACE / ZONE · ' + gk.toUpperCase(),
              provenance: 'LIVE_REMOTE_200',
              title: String(pg.label || eid),
              lat: sLat / normRing.length,
              lon: sLon / normRing.length,
              altM: Number(pg.maxAltM) || 2500,
              color: pg.color || '#F59E0B',
              metrics: [
                { k: 'Zone', v: String(pg.label || eid) },
                { k: 'Ceiling', v: Math.round(Number(pg.maxAltM) || 2500) + ' m' },
              ],
              rawText: String(pg.label || eid),
            };
            if (pgEnt) pgEnt.__olivInspect = pgInspect;
            olivInspectPolygons.set(eid, {
              id: eid,
              group: inspectGroup,
              ring: normRing,
              entity: pgEnt,
              inspect: pgInspect,
              priority: 5,
            });
            ids.add(eid);
          }
          if (ids.size > 0) olivLivingWorldGroups.set(gk, ids);
          olivBridge.declutterPhase3b4Labels?.();
          olivRequestRender('oliv-living-world');
          return ids.size;
        },
        clearRfSpectrumOverlay(groupKey = null) {
          if (groupKey) {
            olivClearInspectGroup('rf-' + String(groupKey));
          } else {
            for (const k of olivRfSpectrumGroups.keys()) {
              olivClearInspectGroup('rf-' + String(k));
            }
          }
          if (!viewer?.entities) {
            if (groupKey) olivRfSpectrumGroups.delete(String(groupKey));
            else olivRfSpectrumGroups.clear();
            olivRfLabelRecords.length = 0;
            olivWsprArcRecords.length = 0;
            return 0;
          }
          let removed = 0;
          const keys = groupKey ? [String(groupKey)] : [...olivRfSpectrumGroups.keys()];
          const removedSet = new Set();
          for (const k of keys) {
            const ids = olivRfSpectrumGroups.get(k);
            if (!ids) continue;
            for (const eid of ids) {
              removedSet.add(eid);
              if (viewer.entities.removeById(eid)) removed += 1;
            }
            olivRfSpectrumGroups.delete(k);
          }
          if (removedSet.size > 0) {
            olivClearEntityMetaSet(removedSet);
            for (let i = olivRfLabelRecords.length - 1; i >= 0; i -= 1) {
              if (removedSet.has(olivRfLabelRecords[i].id)) {
                olivRfLabelRecords.splice(i, 1);
              }
            }
            for (let i = olivWsprArcRecords.length - 1; i >= 0; i -= 1) {
              if (removedSet.has(olivWsprArcRecords[i].id)) {
                olivWsprArcRecords.splice(i, 1);
              }
            }
          }
          if (removed > 0) olivRequestRender('oliv-rf-spectrum-clear');
          return removed;
        },
        syncRfSpectrumOverlay(groupKeyOrPayload, maybePayload = null) {
          if (!olivBridge.isReady() || !viewer?.entities) return 0;
          const hasGroup = typeof groupKeyOrPayload === 'string';
          const gk = hasGroup ? String(groupKeyOrPayload || 'rf') : 'rf';
          const payload = (hasGroup ? maybePayload : groupKeyOrPayload) || {};
          olivBridge.clearRfSpectrumOverlay(gk);
          const ids = new Set();
          const inspectGroup = 'rf-' + gk;
          const toRad = Math.PI / 180;
          const toDeg = 180 / Math.PI;
          const buildSlerpPositions = (latA, lonA, altA, latB, lonB, altB, peakM, steps, exponent) => {
            const la1 = latA * toRad;
            const lo1 = lonA * toRad;
            const la2 = latB * toRad;
            const lo2 = lonB * toRad;
            const x1 = Math.cos(la1) * Math.cos(lo1);
            const y1 = Math.cos(la1) * Math.sin(lo1);
            const z1 = Math.sin(la1);
            const x2 = Math.cos(la2) * Math.cos(lo2);
            const y2 = Math.cos(la2) * Math.sin(lo2);
            const z2 = Math.sin(la2);
            const dot = Math.max(-1, Math.min(1, x1 * x2 + y1 * y2 + z1 * z2));
            const omega = Math.acos(dot);
            const sinOmega = Math.sin(omega);
            const positions = [];
            const dLon = olivShortestDeltaLon(lonA, lonB);
            for (let s = 0; s <= steps; s += 1) {
              const t = s / steps;
              let pLat;
              let pLon;
              if (sinOmega < 1e-6) {
                pLat = latA + (latB - latA) * t;
                pLon = olivWrapLon180(lonA + dLon * t);
              } else {
                const w1 = Math.sin((1 - t) * omega) / sinOmega;
                const w2 = Math.sin(t * omega) / sinOmega;
                const ux = w1 * x1 + w2 * x2;
                const uy = w1 * y1 + w2 * y2;
                const uz = w1 * z1 + w2 * z2;
                pLat = Math.atan2(uz, Math.hypot(ux, uy)) * toDeg;
                pLon = olivWrapLon180(Math.atan2(uy, ux) * toDeg);
              }
              const lift = Math.pow(Math.sin(Math.PI * t), exponent) * peakM;
              const pAlt = altA + (altB - altA) * t + lift;
              positions.push(Cesium.Cartesian3.fromDegrees(pLon, pLat, pAlt));
            }
            return positions;
          };
          const addArc = (eid, name, latA, lonA, altA, latB, lonB, altB, peakM, color, width, dashed, alphaVal, inspectObj) => {
            if (ids.has(eid)) return null;
            const steps = peakM > 50_000 ? 48 : 20;
            const positions = buildSlerpPositions(latA, lonA, altA, latB, lonB, altB, peakM, steps, 1.0);
            const col = olivCssColor(color || '#00E5FF', Number.isFinite(Number(alphaVal)) ? Number(alphaVal) : 0.88);
            const mat =
              dashed && typeof Cesium.PolylineDashMaterialProperty === 'function'
                ? new Cesium.PolylineDashMaterialProperty({ color: col, dashLength: 12 })
                : col;
            const ent = viewer.entities.add({
              id: eid,
              name,
              polyline: {
                positions,
                width: Number(width) || 2.0,
                material: mat,
                clampToGround: false,
                ...(Cesium.ArcType?.NONE !== undefined ? { arcType: Cesium.ArcType.NONE } : {}),
              },
            });
            const resolvedInspect = inspectObj || {
              layerId: 'oliv-rf-' + gk,
              category: 'RF LINK',
              provenance: 'ACMA_RRL',
              title: name,
              lat: (latA + latB) * 0.5,
              lon: (lonA + lonB) * 0.5,
              altM: Math.round((altA + altB) * 0.5 + peakM),
              color: color || '#00E5FF',
              metrics: [
                { k: 'End A Elev', v: Math.round(altA) + ' m ASL' },
                { k: 'End B Elev', v: Math.round(altB) + ' m ASL' },
              ],
              rawText: name,
            };
            if (ent) ent.__olivInspect = resolvedInspect;
            olivInspectPolylines.set(eid, {
              id: eid,
              group: inspectGroup,
              positions,
              entity: ent,
              inspect: resolvedInspect,
              priority: 7,
            });
            ids.add(eid);
            return ent;
          };
          const towers = Array.isArray(payload.towers) ? payload.towers : [];
          for (let i = 0; i < towers.length && i < 400; i += 1) {
            const t = towers[i];
            const lat = Number(t?.lat);
            const lon = Number(t?.lon);
            if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
            const eid = 'oliv-rf-' + gk + '-tw-' + String(t.id || i);
            if (ids.has(eid)) continue;
            const isHandset = t.category === 'handset';
            const sampledM = olivSampleSurfaceHeightM(lat, lon);
            const groundM = Math.max(Number(t.groundElevM) || 0, sampledM);
            const mastM = Number.isFinite(Number(t.mastHeightM))
              ? Number(t.mastHeightM)
              : isHandset
                ? 1.8
                : 36;
            const topAltM = Number.isFinite(Number(t.groundElevM))
              ? groundM + mastM
              : Math.max(Number(t.altM) || 45, groundM + mastM);
            const pos = Cesium.Cartesian3.fromDegrees(lon, lat, topAltM);
            const maxSlantM = Number.isFinite(Number(t.labelMaxDistM))
              ? Number(t.labelMaxDistM)
              : 35_000;
            const maxCamAltM = Number.isFinite(Number(t.labelMaxCameraAltM))
              ? Number(t.labelMaxCameraAltM)
              : 18_000;
            const entityMaxCamAltM = Number.isFinite(Number(t.entityMaxCameraAltM))
              ? Number(t.entityMaxCameraAltM)
              : null;
            const fullLabel = t.label ? String(t.label).slice(0, 64) : '';
            const pillInfo = fullLabel
              ? olivBuildCanvasPillProps({
                  text: fullLabel,
                  dotColor: t.color || '#00E5FF',
                  borderColor: t.color || '#00E5FF',
                  textColor: '#F8FAFC',
                  fontSize: 10.5,
                  pixelOffsetY: -15,
                  maxSlantM,
                  foreground: Boolean(t.pillForeground),
                  depthTest: !isHandset && !t.pillForeground,
                })
              : null;
            const twSpec = {
              id: eid,
              name: String(t.name || fullLabel || eid),
              position: pos,
              point: {
                pixelSize: Number(t.pixelSize ?? t.size) || 8,
                color: olivCssColor(t.color || '#00E5FF', 0.96),
                outlineColor: olivCssColor('#080C14', 0.96),
                outlineWidth: 1.5,
                // Natural 3D depth/terrain occlusion on RF masts & relay pips (zero horizon sky-dots)
                ...(isHandset
                  ? { disableDepthTestDistance: Number.POSITIVE_INFINITY }
                  : { disableDepthTestDistance: 0 }),
              },
            };
            if (pillInfo?.billboard) twSpec.billboard = pillInfo.billboard;
            else if (pillInfo?.label) twSpec.label = pillInfo.label;
            const ent = viewer.entities.add(twSpec);
            const twInspect = t.inspect || {
              layerId: 'oliv-rf-' + gk,
              category: 'ACMA RF SITE',
              provenance: 'ACMA_RRL',
              title: String(t.name || fullLabel || eid),
              lat,
              lon,
              altM: Math.round(topAltM),
              color: t.color || '#00E5FF',
              metrics: [
                { k: 'Ground Elev', v: Math.round(groundM) + ' m ASL' },
                { k: 'Mast Height', v: Math.round(mastM) + ' m AGL' },
                { k: 'Masthead ASL', v: Math.round(topAltM) + ' m' },
              ],
              rawText: String(t.name || fullLabel || eid),
            };
            if (ent) {
              ent.__olivInspect = twInspect;
              if (!isHandset) {
                olivPhase3b4EntityMeta.set(eid, {
                  entity: ent,
                  position: pos,
                  entityMaxCameraAltM: entityMaxCamAltM,
                  horizonCullLowPitchM: 55_000,
                });
              }
            }
            olivInspectPoints.set(eid, {
              id: eid,
              group: inspectGroup,
              position: pos,
              lat,
              lon,
              altM: topAltM,
              entity: ent,
              inspect: twInspect,
              priority: Number(t.priority) || (isHandset ? 14 : 8),
            });
            if (fullLabel && ent) {
              olivRfLabelRecords.push({
                id: eid,
                group: gk,
                entity: ent,
                position: pos,
                text: fullLabel,
                isPillBillboard: Boolean(pillInfo?.isPillBillboard),
                pillWidth: pillInfo?.width || Math.max(48, fullLabel.length * 6.4 + 14),
                maxCameraAltM: maxCamAltM,
                maxSlantM: maxSlantM,
                isRadarPin: Boolean(t.isRadarPin),
                priority: Number(t.priority) || 2,
              });
            }
            ids.add(eid);
            // Vertical 3D mast stem polyline from ground surface to masthead
            if (t.drawMastStem && mastM >= 4) {
              const stemId = eid + '-stem';
              const stemPositions = [
                Cesium.Cartesian3.fromDegrees(lon, lat, groundM),
                pos,
              ];
              const stemEnt = viewer.entities.add({
                id: stemId,
                name: String(t.name || eid) + ' Mast Stem',
                polyline: {
                  positions: stemPositions,
                  width: 2.2,
                  material: olivCssColor(t.color || '#00E5FF', 0.8),
                  clampToGround: false,
                },
              });
              if (stemEnt) {
                stemEnt.__olivInspect = twInspect;
                olivPhase3b4EntityMeta.set(stemId, {
                  entity: stemEnt,
                  position: pos,
                  entityMaxCameraAltM: entityMaxCamAltM,
                  horizonCullLowPitchM: 55_000,
                });
              }
              ids.add(stemId);
            }
          }
          const beams = Array.isArray(payload.beams) ? payload.beams : [];
          for (let i = 0; i < beams.length && i < 200; i += 1) {
            const b = beams[i];
            if (
              !Number.isFinite(Number(b?.fromLat)) ||
              !Number.isFinite(Number(b?.fromLon)) ||
              !Number.isFinite(Number(b?.toLat)) ||
              !Number.isFinite(Number(b?.toLon))
            ) {
              continue;
            }
            const fLat = Number(b.fromLat);
            const fLon = Number(b.fromLon);
            const tLat = Number(b.toLat);
            const tLon = Number(b.toLon);
            const fGround = Math.max(Number(b.fromGroundElevM) || 0, olivSampleSurfaceHeightM(fLat, fLon));
            const tGround = Math.max(Number(b.toGroundElevM) || 0, olivSampleSurfaceHeightM(tLat, tLon));
            const fAlt = Number.isFinite(Number(b.fromGroundElevM))
              ? fGround + (Number(b.fromMastHeightM) || 38)
              : Number(b.fromAltM) || 55;
            const tAlt = Number.isFinite(Number(b.toGroundElevM))
              ? tGround + (Number(b.toMastHeightM) || 38)
              : Number(b.toAltM) || 55;
            addArc(
              'oliv-rf-' + gk + '-bm-' + String(b.id || i),
              String(b.label || 'P2P Microwave'),
              fLat,
              fLon,
              fAlt,
              tLat,
              tLon,
              tAlt,
              Number(b.peakAltM) || 28,
              b.color || '#F59E0B',
              Number(b.width) || 2.1,
              Boolean(b.dashed),
              0.88,
              b.inspect,
            );
          }
          // Phase 3B.4.1 (3C): 48-pt 3D unit-vector shortest-arc WSPR slerp splines
          const skipArcs = Array.isArray(payload.skipArcs) ? payload.skipArcs : [];
          const camPosNow = viewer?.camera?.positionWC || viewer?.camera?.position || null;
          const camAltNow = Number(viewer?.camera?.positionCartographic?.height ?? 1_500_000);
          const wsprFadeNow =
            camAltNow < 18_000
              ? 0
              : camAltNow < 85_000
                ? Math.max(0, Math.min(1, (camAltNow - 18_000) / 67_000))
                : 1;
          for (let i = 0; i < skipArcs.length && i < 40; i += 1) {
            const s = skipArcs[i];
            if (
              !Number.isFinite(Number(s?.txLat)) ||
              !Number.isFinite(Number(s?.txLon)) ||
              !Number.isFinite(Number(s?.rxLat)) ||
              !Number.isFinite(Number(s?.rxLon))
            ) {
              continue;
            }
            const eid = 'oliv-rf-' + gk + '-sk-' + String(s.id || i);
            if (ids.has(eid)) continue;
            const fullPositions = buildSlerpPositions(
              Number(s.txLat),
              Number(s.txLon),
              30,
              Number(s.rxLat),
              Number(s.rxLon),
              30,
              Number(s.peakAltM) || 280_000,
              48,
              1.15,
            );
            const baseAlpha = Number.isFinite(Number(s.alpha))
              ? Number(s.alpha)
              : 0.36;
            const baseColorHex = s.color || '#A855F7';
            const visiblePositions = [];
            const clipArcToHorizon = (camPos) => {
              visiblePositions.length = 0;
              if (!camPos || !Number.isFinite(camPos.x)) {
                for (let k = 0; k < fullPositions.length; k += 1) {
                  visiblePositions.push(fullPositions[k]);
                }
                return;
              }
              let bestRun = [];
              let curRun = [];
              let prevVis = false;
              let prevPt = null;
              for (let k = 0; k < fullPositions.length; k += 1) {
                const pt = fullPositions[k];
                const vis = olivIsVesselWakeVertexVisible(pt, camPos);
                if (vis) {
                  if (!prevVis && prevPt) {
                    curRun.push(olivFindHorizonBoundaryPoint(pt, prevPt, camPos));
                  }
                  curRun.push(pt);
                } else {
                  if (prevVis && prevPt && curRun.length > 0) {
                    curRun.push(olivFindHorizonBoundaryPoint(prevPt, pt, camPos));
                  }
                  if (curRun.length > bestRun.length) bestRun = curRun;
                  curRun = [];
                }
                prevVis = vis;
                prevPt = pt;
              }
              if (curRun.length > bestRun.length) bestRun = curRun;
              if (bestRun.length >= 2) {
                for (let k = 0; k < bestRun.length; k += 1) {
                  visiblePositions.push(bestRun[k]);
                }
              }
            };
            clipArcToHorizon(camPosNow);
            const useDyn = typeof Cesium.CallbackProperty === 'function';
            const posProp = useDyn
              ? new Cesium.CallbackProperty(() => visiblePositions, false)
              : visiblePositions;
            const ent = viewer.entities.add({
              id: eid,
              name: String(s.label || 'WSPR HF Skip'),
              show: wsprFadeNow > 0.02 && visiblePositions.length >= 2,
              polyline: {
                positions: posProp,
                width: Number(s.width) || 1.7,
                material: olivCssColor(baseColorHex, baseAlpha * Math.max(0.05, wsprFadeNow)),
                clampToGround: false,
                ...(Cesium.ArcType?.NONE !== undefined ? { arcType: Cesium.ArcType.NONE } : {}),
              },
            });
            const skInspect = s.inspect || {
              layerId: 'oliv-rf-wspr-hf',
              category: 'WSPR HF SKIP ARC',
              provenance: 'LIVE_REMOTE_200',
              title: String(s.label || 'WSPR HF Skip'),
              lat: (Number(s.txLat) + Number(s.rxLat)) * 0.5,
              lon: (Number(s.txLon) + Number(s.rxLon)) * 0.5,
              altM: Number(s.peakAltM) || 280_000,
              color: baseColorHex,
              metrics: [{ k: 'Apex', v: Math.round((Number(s.peakAltM) || 280_000) / 1000) + ' km' }],
              rawText: String(s.label || 'WSPR HF Skip'),
            };
            if (ent) ent.__olivInspect = skInspect;
            olivInspectPolylines.set(eid, {
              id: eid,
              group: inspectGroup,
              positions: visiblePositions,
              entity: ent,
              inspect: skInspect,
              priority: 5,
            });
            olivWsprArcRecords.push({
              id: eid,
              entity: ent,
              baseColorHex,
              baseAlpha,
              fullPositions,
              visiblePositions,
              clipArcToHorizon,
            });
            ids.add(eid);
          }
          const handsetBeams = Array.isArray(payload.handsetBeams) ? payload.handsetBeams : [];
          for (let i = 0; i < handsetBeams.length && i < 40; i += 1) {
            const hb = handsetBeams[i];
            if (
              !Number.isFinite(Number(hb?.fromLat)) ||
              !Number.isFinite(Number(hb?.fromLon)) ||
              !Number.isFinite(Number(hb?.toLat)) ||
              !Number.isFinite(Number(hb?.toLon))
            ) {
              continue;
            }
            const fLat = Number(hb.fromLat);
            const fLon = Number(hb.fromLon);
            const tLat = Number(hb.toLat);
            const tLon = Number(hb.toLon);
            const fromGround = Math.max(Number(hb.fromGroundElevM) || 42, olivSampleSurfaceHeightM(fLat, fLon));
            const toGround = Math.max(Number(hb.toGroundElevM) || 42, olivSampleSurfaceHeightM(tLat, tLon));
            const fromAlt = fromGround + 1.8;
            const toAlt = Number.isFinite(Number(hb.toGroundElevM))
              ? toGround + (Number(hb.toMastHeightM) || 36)
              : Number(hb.towerAltM) || toGround + 36;
            const fresnelLift = Number.isFinite(Number(hb.peakAltM))
              ? Math.min(24, Math.max(4, Number(hb.peakAltM)))
              : hb.serving
                ? 14
                : 10;
            addArc(
              'oliv-rf-' + gk + '-hb-' + String(hb.id || i),
              String(hb.label || 'Handset RF Beam'),
              fLat,
              fLon,
              fromAlt,
              tLat,
              tLon,
              toAlt,
              fresnelLift,
              hb.color || '#10B981',
              hb.serving ? 3.0 : 1.8,
              !hb.serving,
              0.94,
              hb.inspect,
            );
          }
          const ionosondes = Array.isArray(payload.ionosondes) ? payload.ionosondes : [];
          for (let i = 0; i < ionosondes.length && i < 96; i += 1) {
            const st = ionosondes[i];
            if (!Number.isFinite(Number(st?.lat)) || !Number.isFinite(Number(st?.lon))) continue;
            const eid = 'oliv-rf-' + gk + '-io-' + String(st.id || i);
            if (ids.has(eid)) continue;
            const stLat = Number(st.lat);
            const stLon = Number(st.lon);
            const pos = Cesium.Cartesian3.fromDegrees(stLon, stLat, 120);
            const isRef = Boolean(st.isReference);
            const colHex = isRef ? '#00E5FF' : '#38BDF8';
            const lbl = String(st.label || '').slice(0, 56);
            const pillInfo = olivBuildCanvasPillProps({
              text: lbl,
              dotColor: colHex,
              borderColor: colHex,
              textColor: '#E0F2FE',
              fontSize: 10.5,
              pixelOffsetY: -16,
              foreground: isRef,
              depthTest: false,
            });
            const ioSpec = {
              id: eid,
              name: String(st.label || st.code || eid),
              position: pos,
              point: {
                pixelSize: isRef ? 10 : 7,
                color: olivCssColor(colHex, 0.96),
                outlineColor: olivCssColor('#FFFFFF', 0.95),
                outlineWidth: isRef ? 2 : 1.5,
                disableDepthTestDistance: Number.POSITIVE_INFINITY,
              },
            };
            if (pillInfo?.billboard) ioSpec.billboard = pillInfo.billboard;
            else if (pillInfo?.label) ioSpec.label = pillInfo.label;
            const ent = viewer.entities.add(ioSpec);
            const ioInspect = st.inspect || {
              layerId: 'oliv-rf-handset-elf',
              category: isRef ? 'GIRO REFERENCE IONOSONDE' : 'GIRO GLOBAL IONOSONDE',
              provenance: 'LIVE_REMOTE_200',
              title: lbl || String(st.code || eid),
              lat: stLat,
              lon: stLon,
              altM: 120,
              color: colHex,
              metrics: [
                { k: 'URSI Code', v: String(st.code || '--') },
                { k: 'foF2', v: st.fof2MHz != null ? st.fof2MHz + ' MHz' : '--' },
              ],
              rawText: lbl || String(st.code || eid),
            };
            if (ent) ent.__olivInspect = ioInspect;
            olivInspectPoints.set(eid, {
              id: eid,
              group: inspectGroup,
              position: pos,
              lat: stLat,
              lon: stLon,
              altM: 120,
              entity: ent,
              inspect: ioInspect,
              priority: isRef ? 13 : 8,
            });
            if (ent) {
              olivRfLabelRecords.push({
                id: eid,
                group: gk,
                entity: ent,
                position: pos,
                text: lbl,
                isPillBillboard: Boolean(pillInfo?.isPillBillboard),
                pillWidth: pillInfo?.width || Math.max(56, lbl.length * 6.4 + 14),
                maxCameraAltM: null,
                maxSlantM: null,
                isRadarPin: false,
                priority: isRef ? 14 : 9,
              });
            }
            ids.add(eid);
          }
          // Phase 3B.4.2 (4C): 65 km D-region lower-ionosphere Schumann cavity rings
          // (3 clean concentric geodesic wave polylines at 65,000 m, zero ground z-fighting)
          const schumannChimneys = Array.isArray(payload.schumannChimneys)
            ? payload.schumannChimneys
            : [];
          for (let i = 0; i < schumannChimneys.length && i < 16; i += 1) {
            const ch = schumannChimneys[i];
            const lat = Number(ch?.lat);
            const lon = Number(ch?.lon);
            if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
            const eid = 'oliv-rf-' + gk + '-elf-' + String(ch.id || i);
            if (ids.has(eid)) continue;
            const cavityAltM = Number(ch.altitudeM) || 65_000;
            const pos = Cesium.Cartesian3.fromDegrees(lon, lat, cavityAltM);
            const radiusM = Number(ch.radiusM) || 680_000;
            const colHex = ch.color || '#A78BFA';
            const chLabel = String(ch.label || ch.name || eid).slice(0, 56);
            const pillInfo = olivBuildCanvasPillProps({
              text: chLabel,
              dotColor: colHex,
              borderColor: colHex,
              textColor: '#EDE9FE',
              fontSize: 10.5,
              pixelOffsetY: -16,
              foreground: false,
              depthTest: false,
            });
            const chInspect = ch.inspect || {
              layerId: 'oliv-rf-handset-elf',
              category: 'SCHUMANN 7.83 HZ CAVITY',
              provenance: 'REFERENCE_BASELINE',
              title: chLabel,
              lat,
              lon,
              altM: cavityAltM,
              color: colHex,
              metrics: [
                { k: 'Cavity Altitude', v: Math.round(cavityAltM / 1000) + ' km D-Region' },
                { k: 'Fundamental', v: '7.83 Hz' },
              ],
              rawText: chLabel,
            };
            const centerSpec = {
              id: eid,
              name: chLabel,
              position: pos,
              point: {
                pixelSize: 9,
                color: olivCssColor(colHex, 0.96),
                outlineColor: olivCssColor('#080C14', 0.96),
                outlineWidth: 2,
                disableDepthTestDistance: Number.POSITIVE_INFINITY,
              },
            };
            if (pillInfo?.billboard) centerSpec.billboard = pillInfo.billboard;
            else if (pillInfo?.label) centerSpec.label = pillInfo.label;
            const ent = viewer.entities.add(centerSpec);
            if (ent) ent.__olivInspect = chInspect;
            olivInspectPoints.set(eid, {
              id: eid,
              group: inspectGroup,
              position: pos,
              lat,
              lon,
              altM: cavityAltM,
              entity: ent,
              inspect: chInspect,
              priority: 9,
            });
            const ringFracs = Number(ch.ringCount) === 2 ? [0.55, 1.0] : [0.42, 0.72, 1.0];
            const ringAlphas = [0.78, 0.56, 0.36];
            for (let rIdx = 0; rIdx < ringFracs.length; rIdx += 1) {
              const rEid = eid + '-ring-' + rIdx;
              const builtRing = olivBuildGeodesicCirclePositions(
                lat,
                lon,
                radiusM * ringFracs[rIdx],
                cavityAltM,
                72,
              );
              const rEnt = viewer.entities.add({
                id: rEid,
                name: chLabel + ' Wave Ring ' + (rIdx + 1),
                polyline: {
                  positions: builtRing.positions,
                  width: rIdx === 0 ? 2.2 : 1.6,
                  material: olivCssColor(colHex, ringAlphas[rIdx] || 0.45),
                  clampToGround: false,
                  ...(Cesium.ArcType?.GEODESIC !== undefined ? { arcType: Cesium.ArcType.GEODESIC } : {}),
                },
              });
              if (rEnt) rEnt.__olivInspect = chInspect;
              if (rIdx === ringFracs.length - 1) {
                olivInspectPolygons.set(rEid, {
                  id: rEid,
                  group: inspectGroup,
                  ring: builtRing.ringLatLon,
                  entity: rEnt,
                  inspect: chInspect,
                  priority: 4,
                });
              }
              ids.add(rEid);
            }
            if (ent) {
              olivRfLabelRecords.push({
                id: eid,
                group: gk,
                entity: ent,
                position: pos,
                text: chLabel,
                isPillBillboard: Boolean(pillInfo?.isPillBillboard),
                pillWidth: pillInfo?.width || Math.max(56, chLabel.length * 6.4 + 14),
                maxCameraAltM: null,
                maxSlantM: null,
                isRadarPin: false,
                priority: 8,
              });
            }
            ids.add(eid);
          }
          if (ids.size > 0) olivRfSpectrumGroups.set(gk, ids);
          olivBridge.declutterPhase3b4Labels?.();
          olivRequestRender('oliv-rf-spectrum');
          return ids.size;
        },
        clearWeatherImageryOverlay(slotKey = null) {
          const keys = slotKey ? [String(slotKey)] : [...olivWeatherImageryLayers.keys()];
          let removed = 0;
          for (const k of keys) {
            const record = olivWeatherImageryLayers.get(k);
            const entries = Array.isArray(record?.entries)
              ? record.entries
              : record && viewer?.imageryLayers
                ? [{ collection: viewer.imageryLayers, layer: record }]
                : [];
            for (let i = 0; i < entries.length; i += 1) {
              const entry = entries[i];
              const col = entry?.collection;
              const ts = entry?.tileset;
              if (
                entry?.layer &&
                col &&
                typeof col.remove === 'function' &&
                !col.isDestroyed?.() &&
                (!ts || !ts.isDestroyed?.())
              ) {
                try {
                  col.remove(entry.layer, true);
                  removed += 1;
                } catch {
                  /* non-fatal imagery removal */
                }
              }
            }
            olivWeatherImageryLayers.delete(k);
          }
          if (removed > 0) olivRequestRender('oliv-weather-imagery-clear');
          return removed;
        },
        syncWeatherImageryOverlay(slotKeyOrList, config = null) {
          const globeCol = viewer?.scene?.imageryLayers || viewer?.imageryLayers;
          if (!olivBridge.isReady() || !globeCol) return false;

          const createIndependentProvider = (cfg) => {
            let provider = null;
            const maxLevel = Number.isFinite(Number(cfg.maximumLevel))
              ? Number(cfg.maximumLevel)
              : 7;
            if (
              cfg.kind === 'singleTile' &&
              cfg.bounds &&
              typeof Cesium.SingleTileImageryProvider === 'function' &&
              typeof Cesium.Rectangle?.fromDegrees === 'function'
            ) {
              const b = cfg.bounds;
              const rect = Cesium.Rectangle.fromDegrees(
                Number(b.west),
                Number(b.south),
                Number(b.east),
                Number(b.north),
              );
              provider = new Cesium.SingleTileImageryProvider({
                url: String(cfg.url),
                rectangle: rect,
                tileWidth: Number(cfg.tileWidth) || 512,
                tileHeight: Number(cfg.tileHeight) || 512,
              });
            } else if (typeof Cesium.UrlTemplateImageryProvider === 'function') {
              provider = new Cesium.UrlTemplateImageryProvider({
                url: String(cfg.url),
                tileWidth: Number(cfg.tileWidth) || 256,
                tileHeight: Number(cfg.tileHeight) || 256,
                minimumLevel: Number(cfg.minimumLevel) || 0,
                maximumLevel: maxLevel,
                tilingScheme:
                  typeof Cesium.WebMercatorTilingScheme === 'function'
                    ? new Cesium.WebMercatorTilingScheme()
                    : undefined,
                credit: cfg.credit || '',
              });
              // Phase 3B.4.2 (1B): Zero-main-thread-alloc OffscreenCanvas Worker
              // chroma/thermal cloud alpha shader with polar feathering (replaces binary colorToAlpha)
              if (cfg.cloudAlphaShade && typeof provider.requestImage === 'function') {
                const origRequestImage = provider.requestImage.bind(provider);
                const tplUrl = String(cfg.url || '');
                const isGeo = Boolean(cfg.isGeostationary);
                provider.requestImage = (x, y, level, request) => {
                  const pool = globalThis.__OLIV_CLOUD_ALPHA_POOL__;
                  if (!pool || typeof pool.shadeTileUrl !== 'function') {
                    return origRequestImage(x, y, level, request);
                  }
                  const tileUrl = tplUrl
                    .replace(/\{z\}/g, String(level))
                    .replace(/\{x\}/g, String(x))
                    .replace(/\{y\}/g, String(y));
                  return pool
                    .shadeTileUrl(tileUrl, {
                      z: level,
                      y,
                      isGeostationary: isGeo,
                    })
                    .then((bmp) => bmp || origRequestImage(x, y, level, request))
                    .catch(() => origRequestImage(x, y, level, request));
                };
              }
            }
            if (provider) {
              provider.errorEvent?.addEventListener?.(() => {});
            }
            return provider;
          };

          const attachToCollection = (collection, cfg, tileset = null) => {
            if (
              !collection ||
              typeof collection.addImageryProvider !== 'function' ||
              collection.isDestroyed?.() ||
              tileset?.isDestroyed?.()
            ) {
              return null;
            }
            try {
              const provider = createIndependentProvider(cfg);
              if (!provider) return null;
              const layer = collection.addImageryProvider(provider);
              if (!layer) return null;
              if (Cesium.TextureMagnificationFilter?.LINEAR !== undefined) {
                layer.magnificationFilter = Cesium.TextureMagnificationFilter.LINEAR;
              }
              const initAlpha = olivComputeWeatherSlotAlpha(
                cfg,
                olivComputeCamAltAglM(),
                olivIsStockSatelliteOn(),
              );
              layer.alpha = initAlpha;
              layer.show = initAlpha > 0.004;
              return { collection, layer, tileset };
            } catch {
              return null;
            }
          };

          const collectTargetCollections = () => {
            const targets = [];
            if (globeCol && !globeCol.isDestroyed?.()) {
              targets.push({ collection: globeCol, tileset: null });
            }
            const prims = viewer?.scene?.primitives;
            const len = Number(prims?.length) || 0;
            for (let i = 0; i < len; i += 1) {
              const p = typeof prims.get === 'function' ? prims.get(i) : prims[i];
              if (
                p &&
                !p.isDestroyed?.() &&
                p.imageryLayers &&
                p.imageryLayers !== globeCol &&
                !p.imageryLayers.isDestroyed?.() &&
                typeof p.imageryLayers.addImageryProvider === 'function'
              ) {
                olivDrapedWeatherTilesets.add(p);
                targets.push({ collection: p.imageryLayers, tileset: p });
              }
            }
            return targets;
          };

          const drapeSingleTileset = (primitive) => {
            if (
              !primitive ||
              primitive.isDestroyed?.() ||
              !primitive.imageryLayers ||
              primitive.imageryLayers === globeCol ||
              primitive.imageryLayers.isDestroyed?.() ||
              typeof primitive.imageryLayers.addImageryProvider !== 'function'
            ) {
              return false;
            }
            olivDrapedWeatherTilesets.add(primitive);
            let attachedAny = false;
            for (const rec of olivWeatherImageryLayers.values()) {
              if (!rec?.config || !Array.isArray(rec.entries)) continue;
              if (rec.entries.some((e) => e.collection === primitive.imageryLayers)) {
                continue;
              }
              const added = attachToCollection(
                primitive.imageryLayers,
                rec.config,
                primitive,
              );
              if (added) {
                rec.entries.push(added);
                attachedAny = true;
              }
            }
            return attachedAny;
          };

          // Hook primitiveAdded + WeakSet postRender tracking so newly mounted/toggled
          // Google 3D Tilesets immediately receive independent weather drapes.
          if (
            !olivWeatherPrimitivesListener &&
            viewer?.scene?.primitives?.primitiveAdded?.addEventListener
          ) {
            olivWeatherPrimitivesListener = (primitive) => {
              if (olivWeatherImageryLayers.size === 0) return;
              if (drapeSingleTileset(primitive)) {
                olivUpdateWeatherAltitudeFade();
                olivRequestRender('oliv-weather-tileset-drape');
              }
            };
            viewer.scene.primitives.primitiveAdded.addEventListener(
              olivWeatherPrimitivesListener,
            );
          }

          if (
            !olivWeatherPostRenderListener &&
            viewer?.scene?.postRender?.addEventListener
          ) {
            olivWeatherPostRenderListener = () => {
              if (olivWeatherImageryLayers.size === 0) return;
              const prims = viewer?.scene?.primitives;
              const len = Number(prims?.length) || 0;
              let attachedAny = false;
              for (let i = 0; i < len; i += 1) {
                const p = typeof prims.get === 'function' ? prims.get(i) : prims[i];
                if (
                  p &&
                  !olivDrapedWeatherTilesets.has(p) &&
                  !p.isDestroyed?.() &&
                  p.imageryLayers &&
                  p.imageryLayers !== globeCol &&
                  !p.imageryLayers.isDestroyed?.()
                ) {
                  if (drapeSingleTileset(p)) attachedAny = true;
                }
              }
              if (attachedAny) {
                olivUpdateWeatherAltitudeFade();
                olivRequestRender('oliv-weather-postrender-drape');
              }
            };
            viewer.scene.postRender.addEventListener(
              olivWeatherPostRenderListener,
            );
          }

          if (Array.isArray(slotKeyOrList)) {
            olivBridge.clearWeatherImageryOverlay();
            let added = 0;
            for (let i = 0; i < slotKeyOrList.length; i += 1) {
              const item = slotKeyOrList[i];
              if (!item || !item.url) continue;
              const bounds =
                item.bounds ||
                (Number.isFinite(item.west)
                  ? {
                      west: item.west,
                      south: item.south,
                      east: item.east,
                      north: item.north,
                    }
                  : null);
              if (
                olivBridge.syncWeatherImageryOverlay(
                  String(item.id || 'wx-' + i),
                  { ...item, ...(bounds ? { bounds } : {}) },
                )
              ) {
                added += 1;
              }
            }
            return added > 0;
          }
          const sk = String(slotKeyOrList || 'weather');
          olivBridge.clearWeatherImageryOverlay(sk);
          if (!config || !config.url) return false;
          const targets = collectTargetCollections();
          const entries = [];
          for (let i = 0; i < targets.length; i += 1) {
            const attached = attachToCollection(
              targets[i].collection,
              config,
              targets[i].tileset,
            );
            if (attached) entries.push(attached);
          }
          if (entries.length > 0) {
            olivWeatherImageryLayers.set(sk, { config, entries });
            olivUpdateWeatherAltitudeFade();
            olivRequestRender('oliv-weather-imagery');
            return true;
          }
          return false;
        },
        clearWeatherMetarOverlay() {
          olivClearInspectGroup('weather-metar');
          olivClearInspectGroup('weather-hazards');
          if (!viewer?.entities) {
            olivWeatherMetarEntityIds.clear();
            olivWeatherHazardEntityIds.clear();
            olivWeatherMetarRecords.length = 0;
            return 0;
          }
          let removed = 0;
          for (const eid of olivWeatherMetarEntityIds) {
            if (viewer.entities.removeById(eid)) removed += 1;
          }
          for (const hid of olivWeatherHazardEntityIds) {
            if (viewer.entities.removeById(hid)) removed += 1;
          }
          olivWeatherMetarEntityIds.clear();
          olivWeatherHazardEntityIds.clear();
          olivWeatherMetarRecords.length = 0;
          if (removed > 0) olivRequestRender('oliv-weather-metar-clear');
          return removed;
        },
        syncWeatherMetarOverlay(stations = [], hazards = [], extra = {}) {
          if (!olivBridge.isReady() || !viewer?.entities) return 0;
          olivBridge.clearWeatherMetarOverlay();
          const list = Array.isArray(stations) ? stations : [];
          const catColors = {
            VFR: '#10B981',
            MVFR: '#38BDF8',
            IFR: '#F97316',
            LIFR: '#EF4444',
          };
          for (let i = 0; i < list.length && i < 140; i += 1) {
            const st = list[i];
            const lat = Number(st?.lat);
            const lon = Number(st?.lon);
            if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
            const icao = String(st.icaoId || st.id || i).toUpperCase();
            const eid = 'oliv-metar-' + icao;
            if (olivWeatherMetarEntityIds.has(eid)) continue;
            const fltCat = String(st.fltCat || 'VFR').toUpperCase();
            const col = st.color || catColors[fltCat] || '#38BDF8';
            const rawTemp = Number(st.temp ?? st.tempC);
            const rawQnh = Number(st.altim ?? st.qnhHpa);
            const tempStr = Number.isFinite(rawTemp) ? Math.round(rawTemp) + '°C' : '';
            const qnhStr = Number.isFinite(rawQnh) ? Math.round(rawQnh) + ' hPa' : '';
            const macroLbl =
              st.macroLabel ||
              [icao, tempStr, qnhStr].filter(Boolean).join(' · ') ||
              icao;
            const localLbl =
              st.localLabel ||
              st.label ||
              [icao, tempStr, st.windLabel || '', qnhStr].filter(Boolean).join(' · ') ||
              macroLbl;
            const pos = Cesium.Cartesian3.fromDegrees(lon, lat, Number(st.altM) || 60);
            // Phase 3B.4.2 (2B): Crisp 2x canvas-billboard pill with integrated status dot
            const pillInfo = olivBuildCanvasPillProps({
              text: macroLbl,
              dotColor: col,
              borderColor: col,
              textColor: '#F8FAFC',
              fontSize: 10.5,
              pixelOffsetY: -14,
              depthTest: false,
            });
            const metarSpec = {
              id: eid,
              name: (icao + ' ' + (st.name || '') + ' (' + fltCat + ')').trim(),
              position: pos,
              point: {
                pixelSize: 6,
                color: olivCssColor(col, 0.96),
                outlineColor: olivCssColor('#060A12', 0.98),
                outlineWidth: 1.8,
                disableDepthTestDistance: Number.POSITIVE_INFINITY,
              },
            };
            if (pillInfo?.billboard) metarSpec.billboard = pillInfo.billboard;
            else if (pillInfo?.label) metarSpec.label = pillInfo.label;
            const ent = viewer.entities.add(metarSpec);
            const stInspect = st.inspect || {
              layerId: 'oliv-metar-weather',
              category: 'METAR / AWS · ' + fltCat,
              provenance: 'LIVE_REMOTE_200',
              // i18n-ignore: O.L.I.V. telemetry dossier title
              title: (icao + ' · ' + (st.name || 'Weather Station')).trim(),
              lat,
              lon,
              altM: Number(st.altM) || 60,
              color: col,
              metrics: [
                { k: 'ICAO', v: icao },
                { k: 'Flight Cat', v: fltCat },
                { k: 'Temp', v: tempStr || '--' },
                { k: 'QNH', v: qnhStr || '--' },
                { k: 'Wind', v: st.windLabel || 'Calm' },
              ],
              rawText: String(st.rawOb || localLbl),
            };
            if (ent) ent.__olivInspect = stInspect;
            olivInspectPoints.set(eid, {
              id: eid,
              group: 'weather-metar',
              position: pos,
              lat,
              lon,
              altM: Number(st.altM) || 60,
              entity: ent,
              inspect: stInspect,
              priority: icao === 'YPAD' ? 12 : 9,
            });
            olivWeatherMetarEntityIds.add(eid);
            if (ent) {
              olivWeatherMetarRecords.push({
                id: eid,
                icao,
                dotColor: col,
                entity: ent,
                position: pos,
                macroLabel: macroLbl,
                localLabel: localLbl,
                activePillText: macroLbl,
                isPillBillboard: Boolean(pillInfo?.isPillBillboard),
                pillWidth: pillInfo?.width || Math.max(54, macroLbl.length * 6.4 + 22),
                maxCameraAltM: null,
                maxSlantM: null,
                isRadarPin: false,
                priority: icao === 'YPAD' ? 12 : icao === 'YPED' ? 4 : 8,
              });
            }
          }
          // Phase 3B.4.2 (2B): Single-shell constant-altitude (9,500 m) geodesic ISIGMET /
          // AIRSIGMET / WMO CAP polygons + single clean outline + compact tappable center pill
          const hzList = Array.isArray(hazards) ? hazards : [];
          for (let i = 0; i < hzList.length && i < 80; i += 1) {
            const hz = hzList[i];
            const ring = Array.isArray(hz?.ring) ? hz.ring : [];
            if (ring.length < 3) continue;
            const flat = [];
            const outlinePositions = [];
            const normRing = [];
            let sumLat = 0;
            let sumLon = 0;
            for (let j = 0; j < ring.length; j += 1) {
              const pt = ring[j];
              const lat = Number(pt?.lat ?? pt?.[1]);
              const lon = Number(pt?.lon ?? pt?.[0]);
              if (Number.isFinite(lat) && Number.isFinite(lon)) {
                flat.push(lon, lat);
                outlinePositions.push(Cesium.Cartesian3.fromDegrees(lon, lat, 9_500));
                normRing.push([lon, lat]);
                sumLat += lat;
                sumLon += lon;
              }
            }
            if (flat.length < 6) continue;
            outlinePositions.push(outlinePositions[0]);
            const cLat = sumLat / normRing.length;
            const cLon = sumLon / normRing.length;
            const hid = 'oliv-wx-hazard-' + String(hz.id || i);
            if (olivWeatherHazardEntityIds.has(hid)) continue;
            const colHex = hz.color || '#F59E0B';
            const hzInspect = hz.inspect || {
              layerId: 'oliv-metar-weather',
              category: 'WEATHER HAZARD · ' + String(hz.source || 'ISIGMET'),
              provenance: hz.source === 'WMO_CAP' ? 'LIBREWXR_CC_BY_4' : 'LIVE_REMOTE_200',
              title: String(hz.label || hz.hazard || hid),
              lat: cLat,
              lon: cLon,
              altM: 9_500,
              color: colHex,
              metrics: [
                { k: 'Hazard', v: String(hz.hazard || 'SEVERE') },
                { k: 'Source', v: String(hz.source || 'ISIGMET') },
                { k: 'Shell Alt', v: '9,500 m (Single-Shell)' },
              ],
              rawText: String(hz.rawText || hz.label || hid),
            };
            const pgEnt = viewer.entities.add({
              id: hid,
              name: String(hz.label || hz.hazard || hid),
              polygon: {
                hierarchy: Cesium.Cartesian3.fromDegreesArray(flat),
                height: 9_500,
                material: olivCssColor(colHex, 0.16),
                outline: false,
                ...(Cesium.ArcType?.GEODESIC !== undefined
                  ? { arcType: Cesium.ArcType.GEODESIC }
                  : {}),
              },
            });
            if (pgEnt) pgEnt.__olivInspect = hzInspect;
            olivWeatherHazardEntityIds.add(hid);
            olivInspectPolygons.set(hid, {
              id: hid,
              group: 'weather-hazards',
              ring: normRing,
              entity: pgEnt,
              inspect: hzInspect,
              priority: 6,
            });
            // Single clean geodesic outline at 9,500 m (zero double-extruded wireframes)
            const outId = hid + '-outline';
            const outEnt = viewer.entities.add({
              id: outId,
              name: String(hz.label || hz.hazard || hid) + ' Outline',
              polyline: {
                positions: outlinePositions,
                width: 2.0,
                material: olivCssColor(colHex, 0.85),
                clampToGround: false,
                ...(Cesium.ArcType?.GEODESIC !== undefined
                  ? { arcType: Cesium.ArcType.GEODESIC }
                  : {}),
              },
            });
            if (outEnt) outEnt.__olivInspect = hzInspect;
            olivWeatherHazardEntityIds.add(outId);
            // Compact tappable center pill (⚡ TS · FL450 / 🌀 TC / 🌋 VA / ⚠ SEVERE)
            const pillTxt =
              globalThis.__OLIV_PILL_ATLAS__?.formatCompactHazardPill?.(hz) ||
              String(hz.hazard || 'ALERT');
            const centerPos = Cesium.Cartesian3.fromDegrees(cLon, cLat, 9_500);
            const pillId = hid + '-pill';
            const hzPill = olivBuildCanvasPillProps({
              text: pillTxt,
              dotColor: colHex,
              borderColor: colHex,
              textColor: '#FEF3C7',
              fontSize: 10.5,
              pixelOffsetY: -6,
              depthTest: false,
            });
            const pillSpec = {
              id: pillId,
              name: pillTxt,
              position: centerPos,
            };
            if (hzPill?.billboard) pillSpec.billboard = hzPill.billboard;
            else if (hzPill?.label) pillSpec.label = hzPill.label;
            const pillEnt = viewer.entities.add(pillSpec);
            if (pillEnt) pillEnt.__olivInspect = hzInspect;
            olivWeatherHazardEntityIds.add(pillId);
            olivInspectPoints.set(pillId, {
              id: pillId,
              group: 'weather-hazards',
              position: centerPos,
              lat: cLat,
              lon: cLon,
              altM: 9_500,
              entity: pillEnt,
              inspect: hzInspect,
              priority: 9,
            });
          }
          // LibreWXR Convective Storm Cells (core marker + motion vector + tappable pill)
          const stormCells = Array.isArray(extra?.stormCells) ? extra.stormCells : [];
          for (let i = 0; i < stormCells.length && i < 60; i += 1) {
            const sc = stormCells[i];
            const lat = Number(sc?.lat);
            const lon = Number(sc?.lon);
            if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
            const scId = 'oliv-wx-cell-' + String(sc.id || i);
            if (olivWeatherHazardEntityIds.has(scId)) continue;
            const colHex = sc.color || '#EF4444';
            const pos = Cesium.Cartesian3.fromDegrees(lon, lat, 4_500);
            const lbl = String(sc.label || 'Storm Cell');
            const scPill = olivBuildCanvasPillProps({
              text: lbl,
              dotColor: colHex,
              borderColor: colHex,
              textColor: '#FEE2E2',
              fontSize: 10,
              pixelOffsetY: -12,
              depthTest: false,
            });
            const scSpec = {
              id: scId,
              name: lbl,
              position: pos,
              point: {
                pixelSize: 8,
                color: olivCssColor(colHex, 0.96),
                outlineColor: olivCssColor('#080C14', 0.98),
                outlineWidth: 2,
                disableDepthTestDistance: Number.POSITIVE_INFINITY,
              },
            };
            if (scPill?.billboard) scSpec.billboard = scPill.billboard;
            else if (scPill?.label) scSpec.label = scPill.label;
            const scEnt = viewer.entities.add(scSpec);
            const scInspect = sc.inspect || {
              layerId: 'oliv-metar-weather',
              category: 'CONVECTIVE STORM CELL',
              provenance: 'LIBREWXR_CC_BY_4',
              title: lbl,
              lat,
              lon,
              altM: 4_500,
              color: colHex,
              metrics: [
                { k: 'Reflectivity', v: sc.dbz != null ? sc.dbz + ' dBZ' : '--' },
                { k: 'Motion', v: (sc.speedKt ?? '--') + ' kt @ ' + (sc.headingDeg ?? '--') + '°' },
              ],
              rawText: lbl,
            };
            if (scEnt) scEnt.__olivInspect = scInspect;
            olivWeatherHazardEntityIds.add(scId);
            olivInspectPoints.set(scId, {
              id: scId,
              group: 'weather-hazards',
              position: pos,
              lat,
              lon,
              altM: 4_500,
              entity: scEnt,
              inspect: scInspect,
              priority: 10,
            });
            if (Number.isFinite(Number(sc.headingDeg))) {
              const vecId = scId + '-vec';
              const brgRad = (Number(sc.headingDeg) * Math.PI) / 180;
              const lenKm = Math.max(18, Math.min(80, (Number(sc.speedKt) || 25) * 1.4));
              const endLat = lat + (lenKm * Math.cos(brgRad)) / 111.132;
              const endLon = olivWrapLon180(
                lon + (lenKm * Math.sin(brgRad)) / (111.32 * Math.max(0.2, Math.cos((lat * Math.PI) / 180))),
              );
              const vecEnt = viewer.entities.add({
                id: vecId,
                name: lbl + ' Track Vector',
                polyline: {
                  positions: [pos, Cesium.Cartesian3.fromDegrees(endLon, endLat, 4_500)],
                  width: 2.2,
                  material: olivCssColor('#FACC15', 0.88),
                  clampToGround: false,
                },
              });
              if (vecEnt) vecEnt.__olivInspect = scInspect;
              olivWeatherHazardEntityIds.add(vecId);
            }
          }
          // LibreWXR GOES/Meteosat Lightning Strike Clusters
          const lightningList = Array.isArray(extra?.lightning) ? extra.lightning : [];
          for (let i = 0; i < lightningList.length && i < 80; i += 1) {
            const lt = lightningList[i];
            const lat = Number(lt?.lat);
            const lon = Number(lt?.lon);
            if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
            const ltId = 'oliv-wx-ltg-' + String(lt.id || i);
            if (olivWeatherHazardEntityIds.has(ltId)) continue;
            const pos = Cesium.Cartesian3.fromDegrees(lon, lat, 3_000);
            const ltEnt = viewer.entities.add({
              id: ltId,
              name: String(lt.label || 'Lightning Cluster'),
              position: pos,
              point: {
                pixelSize: 7,
                color: olivCssColor('#FDE047', 0.96),
                outlineColor: olivCssColor('#B45309', 0.96),
                outlineWidth: 1.5,
                disableDepthTestDistance: Number.POSITIVE_INFINITY,
              },
            });
            const ltInspect = lt.inspect || {
              layerId: 'oliv-metar-weather',
              category: 'GOES / METEOSAT LIGHTNING',
              provenance: 'LIBREWXR_CC_BY_4',
              title: String(lt.label || 'Lightning Strike Cluster'),
              lat,
              lon,
              altM: 3_000,
              color: '#FDE047',
              metrics: [{ k: 'Strikes', v: String(lt.strikes || 1) }],
              rawText: String(lt.label || 'Lightning Cluster'),
            };
            if (ltEnt) ltEnt.__olivInspect = ltInspect;
            olivWeatherHazardEntityIds.add(ltId);
            olivInspectPoints.set(ltId, {
              id: ltId,
              group: 'weather-hazards',
              position: pos,
              lat,
              lon,
              altM: 3_000,
              entity: ltEnt,
              inspect: ltInspect,
              priority: 7,
            });
          }
          olivBridge.declutterPhase3b4Labels?.();
          olivRequestRender('oliv-weather-metar');
          return olivWeatherMetarEntityIds.size + olivWeatherHazardEntityIds.size;
        },
        declutterPhase3b4Labels() {
          if (!olivBridge.isReady() || !viewer?.scene) return { shown: 0, hidden: 0 };
          const camPos = viewer.camera?.positionWC || viewer.camera?.position || null;
          const camAltM = Number(viewer.camera?.positionCartographic?.height ?? 500_000);
          const camPitch = Number(viewer.camera?.pitch ?? -1.57);
          const isLowPitch = Number.isFinite(camPitch) && camPitch > -0.35;
          const canvas = viewer.scene.canvas;
          const vw = Number(canvas?.clientWidth || globalThis.innerWidth || 1280);
          const vh = Number(canvas?.clientHeight || globalThis.innerHeight || 720);
          const isMobile = vw < 768;
          const toWin =
            Cesium.SceneTransforms?.worldToWindowCoordinates ||
            Cesium.SceneTransforms?.wgs84ToWindowCoordinates;

          // 1. Update WSPR 48-pt slerp arc horizon limb splits & < 85 km local-zoom fade
          if (olivWsprArcRecords.length > 0) {
            const wsprFade =
              camAltM < 18_000
                ? 0
                : camAltM < 85_000
                  ? Math.max(0, Math.min(1, (camAltM - 18_000) / 67_000))
                  : 1;
            for (let i = 0; i < olivWsprArcRecords.length; i += 1) {
              const rec = olivWsprArcRecords[i];
              rec.clipArcToHorizon(camPos);
              const showArc = wsprFade > 0.02 && rec.visiblePositions.length >= 2;
              if (rec.entity) {
                rec.entity.show = showArc;
                if (showArc && rec.entity.polyline) {
                  rec.entity.polyline.material = olivCssColor(
                    rec.baseColorHex,
                    rec.baseAlpha * wsprFade,
                  );
                }
              }
            }
          }

          // 1B. Orbital altitude fades (600 km SA road/rail, 650 km local cell sites)
          //     & low-pitch < 55 km slant horizon cull preventing distant RF sky-dots
          if (olivPhase3b4EntityMeta.size > 0) {
            for (const meta of olivPhase3b4EntityMeta.values()) {
              const ent = meta?.entity;
              if (!ent) continue;
              let vis = true;
              if (meta.entityMaxCameraAltM !== null && camAltM > meta.entityMaxCameraAltM) {
                vis = false;
              }
              if (
                vis &&
                meta.horizonCullLowPitchM !== null &&
                camPos &&
                Number.isFinite(camPos.x) &&
                meta.position
              ) {
                if (!olivIsVesselWakeVertexVisible(meta.position, camPos)) {
                  vis = false;
                } else if (
                  isLowPitch &&
                  typeof Cesium.Cartesian3?.distance === 'function'
                ) {
                  const slant = Cesium.Cartesian3.distance(camPos, meta.position);
                  if (Number.isFinite(slant) && slant > meta.horizonCullLowPitchM) {
                    vis = false;
                  }
                }
              }
              if (ent.show !== vis) ent.show = vis;
            }
          }

          // 2. Shared 2D screen-space AABB collision + viewport/HUD exclusion pass
          const placedBoxes = [];
          const overlapsBox = (x1, y1, x2, y2) => {
            for (let b = 0; b < placedBoxes.length; b += 1) {
              const pb = placedBoxes[b];
              if (x1 <= pb[2] && x2 >= pb[0] && y1 <= pb[3] && y2 >= pb[1]) {
                return true;
              }
            }
            return false;
          };
          const inHudExclusion = (cx, cy, halfW) => {
            const left = cx - halfW;
            const right = cx + halfW;
            if (left < 22 || right > vw - 22) return true;
            if (cy < (isMobile ? 112 : 84)) return true;
            if (right > vw - 66 && cy < 230) return true;
            if (cy > vh - (isMobile ? 112 : 76)) return true;
            return false;
          };

          const setPillShow = (rec, val) => {
            const ent = rec.entity;
            if (!ent) return;
            if (rec.isPillBillboard && ent.billboard) {
              ent.billboard.show = val;
            } else if (ent.label) {
              ent.label.show = val;
            }
          };

          const metarDotPx = camAltM > 3_000_000 ? 4.5 : camAltM < 800_000 ? 7 : 5.5;
          let hasYpad = false;
          for (let i = 0; i < olivWeatherMetarRecords.length; i += 1) {
            if (olivWeatherMetarRecords[i].icao === 'YPAD') {
              hasYpad = true;
              break;
            }
          }

          let shown = 0;
          let hidden = 0;
          const processRecord = (rec, textVal, isMetar) => {
            const ent = rec.entity;
            if (!ent || (!ent.label && !(rec.isPillBillboard && ent.billboard))) return;
            if (isMetar && ent.point) {
              ent.point.pixelSize = metarDotPx;
            }
            if (rec.isRadarPin) {
              ent.show = camAltM <= 350_000;
              if (!ent.show) {
                hidden += 1;
                return;
              }
            }
            if (ent.show === false) {
              setPillShow(rec, false);
              hidden += 1;
              return;
            }
            if (isMetar && camAltM > 220_000 && rec.icao === 'YPED' && hasYpad) {
              setPillShow(rec, false);
              hidden += 1;
              return;
            }
            if (rec.maxCameraAltM !== null && camAltM > rec.maxCameraAltM) {
              setPillShow(rec, false);
              hidden += 1;
              return;
            }
            if (
              camPos &&
              Number.isFinite(camPos.x) &&
              rec.position &&
              !olivIsVesselWakeVertexVisible(rec.position, camPos)
            ) {
              setPillShow(rec, false);
              hidden += 1;
              return;
            }
            if (
              rec.maxSlantM !== null &&
              camPos &&
              Number.isFinite(camPos.x) &&
              rec.position &&
              typeof Cesium.Cartesian3?.distance === 'function'
            ) {
              const slant = Cesium.Cartesian3.distance(camPos, rec.position);
              if (Number.isFinite(slant) && slant > rec.maxSlantM) {
                setPillShow(rec, false);
                hidden += 1;
                return;
              }
            }
            if (isMetar && rec.activePillText !== textVal) {
              rec.activePillText = textVal;
              if (rec.isPillBillboard && ent.billboard) {
                const nextSprite = globalThis.__OLIV_PILL_ATLAS__?.getPillSprite?.({
                  text: textVal,
                  dotColor: rec.dotColor || '#38BDF8',
                  borderColor: rec.dotColor || '#38BDF8',
                  textColor: '#F8FAFC',
                  fontSize: 10.5,
                  scale: 2,
                });
                if (nextSprite && nextSprite.image) {
                  ent.billboard.image = nextSprite.image;
                  ent.billboard.width = nextSprite.width;
                  ent.billboard.height = nextSprite.height;
                  rec.pillWidth = nextSprite.width;
                }
              } else if (ent.label) {
                ent.label.text = textVal;
              }
            }
            if (typeof toWin !== 'function') {
              setPillShow(rec, true);
              shown += 1;
              return;
            }
            try {
              const sp = toWin(viewer.scene, rec.position, olivLiveClockScreenScratch);
              if (!sp || !Number.isFinite(sp.x) || !Number.isFinite(sp.y)) {
                setPillShow(rec, false);
                hidden += 1;
                return;
              }
              const estWidth =
                Number(rec.pillWidth) ||
                Math.max(48, String(textVal || '').length * 6.4 + 18);
              const halfW = estWidth * 0.5;
              const topY = sp.y - 30;
              const botY = sp.y - 4;
              if (inHudExclusion(sp.x, sp.y - 14, halfW)) {
                setPillShow(rec, false);
                hidden += 1;
                return;
              }
              if (overlapsBox(sp.x - halfW - 4, topY - 3, sp.x + halfW + 4, botY + 3)) {
                setPillShow(rec, false);
                hidden += 1;
                return;
              }
              placedBoxes.push([sp.x - halfW - 4, topY - 3, sp.x + halfW + 4, botY + 3]);
              setPillShow(rec, true);
              shown += 1;
            } catch {
              setPillShow(rec, true);
              shown += 1;
            }
          };

          const useLocalMetarText = camAltM < 350_000;
          const sortedMetars = olivWeatherMetarRecords
            .slice()
            .sort((a, b) => (b.priority || 0) - (a.priority || 0));
          for (let i = 0; i < sortedMetars.length; i += 1) {
            const m = sortedMetars[i];
            processRecord(m, useLocalMetarText ? m.localLabel : m.macroLabel, true);
          }
          const sortedLw = olivLwLabelRecords
            .slice()
            .sort((a, b) => (b.priority || 0) - (a.priority || 0));
          for (let i = 0; i < sortedLw.length; i += 1) {
            const l = sortedLw[i];
            processRecord(l, l.text, false);
          }
          const sortedRf = olivRfLabelRecords
            .slice()
            .sort((a, b) => (b.priority || 0) - (a.priority || 0));
          for (let i = 0; i < sortedRf.length; i += 1) {
            const r = sortedRf[i];
            processRecord(r, r.text, false);
          }
          return { shown, hidden };
        },
        getPhase3b4OverlayStats() {
          let lwCount = 0;
          for (const ids of olivLivingWorldGroups.values()) lwCount += ids.size;
          let rfCount = 0;
          for (const ids of olivRfSpectrumGroups.values()) rfCount += ids.size;
          let wxLayerInstances = 0;
          for (const rec of olivWeatherImageryLayers.values()) {
            wxLayerInstances += Array.isArray(rec?.entries) ? rec.entries.length : 1;
          }
          return {
            livingWorldGroups: [...olivLivingWorldGroups.keys()],
            livingWorldEntities: lwCount,
            rfGroups: [...olivRfSpectrumGroups.keys()],
            rfEntities: rfCount,
            wsprArcCount: olivWsprArcRecords.length,
            weatherImagerySlots: [...olivWeatherImageryLayers.keys()],
            weatherImageryInstances: wxLayerInstances,
            weatherMetarEntities: olivWeatherMetarEntityIds.size,
            weatherHazardEntities: olivWeatherHazardEntityIds.size,
            inspectPoints: olivInspectPoints.size,
            inspectPolylines: olivInspectPolylines.size,
            inspectPolygons: olivInspectPolygons.size,
          };
        },
        getWeatherAltitudeState() {
          return { ...olivLastWeatherAltitudeState };
        },
        getCanvas() {
          return viewer?.scene?.canvas || viewer?.canvas || null;
        },
        setInspectorBracket(target = null) {
          if (olivInspectorBracketEntity && viewer?.entities) {
            viewer.entities.removeById('oliv-inspector-bracket');
            olivInspectorBracketEntity = null;
          }
          if (!target || !viewer?.entities) {
            olivRequestRender('oliv-inspector-bracket-clear');
            return false;
          }
          const lat = Number(target.lat);
          const lon = Number(target.lon);
          const altM = Number.isFinite(Number(target.altM)) ? Number(target.altM) : 0;
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
          const col = String(target.color || '#00E5FF');
          const bracketSvg =
            'data:image/svg+xml,' +
            encodeURIComponent(
              '<svg xmlns="http://www.w3.org/2000/svg" width="44" height="44" viewBox="0 0 44 44">' +
                '<path d="M4 14V4h10M30 4h10v10M40 30v10H30M14 40H4V30" fill="none" stroke="' +
                col +
                '" stroke-width="2.6" stroke-linecap="round"/>' +
                '<circle cx="22" cy="22" r="3" fill="#F59E0B" stroke="#080C14" stroke-width="1.2"/>' +
                '</svg>',
            );
          olivInspectorBracketEntity = viewer.entities.add({
            id: 'oliv-inspector-bracket',
            name: 'O.L.I.V. Selection Bracket',
            position: Cesium.Cartesian3.fromDegrees(lon, lat, altM),
            billboard: {
              image: bracketSvg,
              width: 44,
              height: 44,
              disableDepthTestDistance: Number.POSITIVE_INFINITY,
            },
          });
          olivRequestRender('oliv-inspector-bracket');
          return true;
        },
        pickOlivEntityAtScreen(clientX, clientY, opts = {}) {
          if (!olivBridge.isReady() || !viewer?.scene) return null;
          const canvas = viewer.scene.canvas || viewer.canvas;
          const rect = canvas?.getBoundingClientRect?.() || { left: 0, top: 0 };
          const lx = Number(clientX) - Number(rect.left || 0);
          const ly = Number(clientY) - Number(rect.top || 0);
          if (!Number.isFinite(lx) || !Number.isFinite(ly)) return null;
          const pointRadiusPx = Number(opts.pointRadiusPx) || (opts.isTouch ? 28 : 18);
          const polylineRadiusPx = Number(opts.polylineRadiusPx) || 24;

          // 1. GPU drillPick (checks __olivInspect vs higher-priority stock entities)
          let stockHitFirst = false;
          if (
            typeof viewer.scene.drillPick === 'function' &&
            typeof Cesium.Cartesian2 === 'function'
          ) {
            try {
              const picks = viewer.scene.drillPick(
                new Cesium.Cartesian2(lx, ly),
                16,
                24,
                24,
              );
              if (Array.isArray(picks) && picks.length > 0) {
                for (let i = 0; i < picks.length; i += 1) {
                  const pk = picks[i];
                  const obj = pk?.id || pk?.primitive?.id || null;
                  if (!obj) continue;
                  const insp = obj.__olivInspect || pk?.primitive?.__olivInspect || null;
                  if (insp) {
                    if (stockHitFirst) return { stockPriority: true };
                    return { inspect: insp, source: 'drillPick', distancePx: 0 };
                  }
                  const oid = String(obj.id || obj || '');
                  if (
                    oid &&
                    !oid.startsWith('oliv-') &&
                    !oid.includes('oliv-inspector-bracket')
                  ) {
                    stockHitFirst = true;
                  }
                }
              }
            } catch {
              /* fall back to 2D spatial hit-tester */
            }
          }
          if (stockHitFirst) return { stockPriority: true };

          // 2. Fast 2D screen-space spatial fallback for touch/mobile taps
          const toWin =
            Cesium.SceneTransforms?.worldToWindowCoordinates ||
            Cesium.SceneTransforms?.wgs84ToWindowCoordinates;
          const camPos = viewer.camera?.positionWC || viewer.camera?.position || null;
          if (typeof toWin === 'function') {
            let bestPoint = null;
            let bestScore = Number.POSITIVE_INFINITY;
            for (const rec of olivInspectPoints.values()) {
              if (!rec?.position || !rec?.inspect) continue;
              if (rec.entity && rec.entity.show === false) continue;
              if (
                camPos &&
                Number.isFinite(camPos.x) &&
                !olivIsVesselWakeVertexVisible(rec.position, camPos)
              ) {
                continue;
              }
              try {
                const sp = toWin(viewer.scene, rec.position, olivLiveClockScreenScratch);
                if (!sp || !Number.isFinite(sp.x) || !Number.isFinite(sp.y)) continue;
                const d = Math.hypot(sp.x - lx, sp.y - ly);
                if (d <= pointRadiusPx) {
                  const score = d - (Number(rec.priority) || 0) * 0.45;
                  if (score < bestScore) {
                    bestScore = score;
                    bestPoint = { inspect: rec.inspect, source: 'spatial-point', distancePx: Math.round(d * 10) / 10 };
                  }
                }
              } catch {
                /* ignore projection error */
              }
            }
            if (bestPoint) return bestPoint;

            let bestLine = null;
            let bestLineDist = polylineRadiusPx + 1;
            const prevScreen = typeof Cesium.Cartesian2 === 'function' ? new Cesium.Cartesian2() : { x: 0, y: 0 };
            const curScreen = typeof Cesium.Cartesian2 === 'function' ? new Cesium.Cartesian2() : { x: 0, y: 0 };
            for (const rec of olivInspectPolylines.values()) {
              if (!Array.isArray(rec?.positions) || rec.positions.length < 2 || !rec.inspect) continue;
              if (rec.entity && rec.entity.show === false) continue;
              let prevOk = false;
              for (let k = 0; k < rec.positions.length; k += 1) {
                try {
                  const sp = toWin(viewer.scene, rec.positions[k], curScreen);
                  const ok = Boolean(sp && Number.isFinite(sp.x) && Number.isFinite(sp.y));
                  if (ok && prevOk) {
                    const d = olivPointToSegmentDistPx(lx, ly, prevScreen.x, prevScreen.y, sp.x, sp.y);
                    if (d <= polylineRadiusPx && d < bestLineDist) {
                      bestLineDist = d;
                      bestLine = { inspect: rec.inspect, source: 'spatial-polyline', distancePx: Math.round(d * 10) / 10 };
                    }
                  }
                  if (ok) {
                    prevScreen.x = sp.x;
                    prevScreen.y = sp.y;
                    prevOk = true;
                  } else {
                    prevOk = false;
                  }
                } catch {
                  prevOk = false;
                }
              }
            }
            if (bestLine) return bestLine;
          }

          // 3. Polygon containment test (ISIGMET / WMO CAP / Airservices PRD / Schumann)
          if (olivInspectPolygons.size > 0 && typeof Cesium.Cartesian2 === 'function') {
            try {
              const pickCart =
                viewer.camera?.pickEllipsoid?.(
                  new Cesium.Cartesian2(lx, ly),
                  viewer.scene.globe?.ellipsoid || Cesium.Ellipsoid?.WGS84,
                ) || null;
              if (pickCart && typeof Cesium.Cartographic?.fromCartesian === 'function') {
                const carto = Cesium.Cartographic.fromCartesian(pickCart);
                if (carto && Number.isFinite(carto.latitude) && Number.isFinite(carto.longitude)) {
                  const hitLat = Cesium.Math.toDegrees(carto.latitude);
                  const hitLon = Cesium.Math.toDegrees(carto.longitude);
                  let bestPoly = null;
                  let bestPrio = -1;
                  for (const rec of olivInspectPolygons.values()) {
                    if (!Array.isArray(rec?.ring) || !rec.inspect) continue;
                    if (rec.entity && rec.entity.show === false) continue;
                    if (olivPointInPolygonLatLon(hitLat, hitLon, rec.ring)) {
                      const pr = Number(rec.priority) || 0;
                      if (pr >= bestPrio) {
                        bestPrio = pr;
                        bestPoly = { inspect: rec.inspect, source: 'spatial-polygon', distancePx: 0 };
                      }
                    }
                  }
                  if (bestPoly) return bestPoly;
                }
              }
            } catch {
              /* ignore ellipsoid pick error */
            }
          }
          return null;
        },
        dispose() {
          try {
            viewer.scene?.preRender?.removeEventListener?.(
              olivSyncLiveTrailHeadPerFrame,
            );
            if (olivWeatherPrimitivesListener) {
              viewer.scene?.primitives?.primitiveAdded?.removeEventListener?.(
                olivWeatherPrimitivesListener,
              );
              olivWeatherPrimitivesListener = null;
            }
            if (olivWeatherPostRenderListener) {
              viewer.scene?.postRender?.removeEventListener?.(
                olivWeatherPostRenderListener,
              );
              olivWeatherPostRenderListener = null;
            }
          } catch {
            /* ignore listener teardown errors */
          }
          olivMoveEndListeners.clear();
          olivBridge.setInspectorBracket(null);
          olivClearInspectGroup(null);
          olivPhase3b4EntityMeta.clear();
          olivBridge.clearLivingWorldOverlay();
          olivBridge.clearRfSpectrumOverlay();
          olivBridge.clearWeatherImageryOverlay();
          olivBridge.clearWeatherMetarOverlay();
          delete globalThis.__OLIV_IS_IN_LIVE_CLOCK_ZONE__;
          delete globalThis.__OLIV_IS_IN_TOP_LEFT_SEARCH_ZONE__;
          for (const prevId of olivOntologyEntityIds) {
            viewer.entities?.removeById?.(prevId);
          }
          olivOntologyEntityIds.clear();
          olivOntologyArcRecords.length = 0;
          olivOntologyNodeRecords.length = 0;
          olivOntologyGlobeStats = {
            active: false,
            arcCount: 0,
            nodeCount: 0,
            entityCount: 0,
            maxPeakAltM: 0,
            nodeElevationM: 0,
            culledNodeCount: 0,
            horizonSplitArcCount: 0,
            arcsMeta: [],
          };
          for (const prevId of olivH3VaultEntityIds) {
            viewer.entities?.removeById?.(prevId);
          }
          olivH3VaultEntityIds.clear();
          olivH3VaultRecords.clear();
          olivH3VaultNodeEntities.length = 0;
          for (const prevId of olivAnomalyEntityIds) {
            viewer.entities?.removeById?.(prevId);
          }
          olivAnomalyEntityIds.clear();
          for (const prevId of olivStoryEntityIds) {
            viewer.entities?.removeById?.(prevId);
          }
          olivStoryEntityIds.clear();
          for (const prevId of olivChronosEntityIds) {
            viewer.entities?.removeById?.(prevId);
          }
          olivChronosEntityIds.clear();
          olivChronosRegionClusters.clear();
          olivChronosCellRecords.clear();
          olivChronosCullItems.length = 0;
          for (const prevId of olivVaultWaypointIds) {
            viewer.entities?.removeById?.(prevId);
          }
          olivVaultWaypointIds.clear();
          olivWaypointRecords.clear();
          olivWaypointClusterRecords.clear();
          for (const prevId of olivAircraftBandEntityIds) {
            viewer.entities?.removeById?.(prevId);
          }
          olivAircraftBandEntityIds.clear();
          olivAircraftBandRecords.length = 0;
          for (let b = 0; b < 4; b += 1) {
            viewer.entities?.removeById?.(OLIV_LIVE_TAIL_BAND_IDS[b]);
            olivLiveTailBandEntities[b] = null;
            olivLiveTailBandCounts[b] = 0;
            olivLiveTailBandVisible[b].length = 0;
          }
          for (const prevId of olivVesselSegmentEntityIds) {
            viewer.entities?.removeById?.(prevId);
          }
          olivVesselSegmentEntityIds.clear();
          olivVesselSegmentRecords.length = 0;
          olivDestroyVesselWakePrimitive();
          viewer.entities?.removeById?.('oliv-craft-backfill-aircraft');
          viewer.entities?.removeById?.('oliv-craft-backfill-aircraft-live-tail');
          viewer.entities?.removeById?.('oliv-craft-backfill-aircraft-origin');
          viewer.entities?.removeById?.('oliv-craft-backfill-aircraft-origin-arc');
          viewer.entities?.removeById?.('oliv-craft-backfill-aircraft-dep');
          viewer.entities?.removeById?.('oliv-craft-backfill-vessel');
          viewer.entities?.removeById?.('oliv-craft-backfill-vessel-origin');
          globalThis.__OLIV_CLEAR_STOCK_TRAIL__?.('aircraft');
          globalThis.__OLIV_CLEAR_STOCK_TRAIL__?.('vessel');
          globalThis.__OLIV_CLEAR_CONTACT_TRAIL__?.('aircraft');
          globalThis.__OLIV_CLEAR_CONTACT_TRAIL__?.('vessel');
          olivSuppressStockTrail('aircraft', false);
          olivSuppressStockTrail('vessel', false);
          olivActiveTrailHeadRef.aircraft = null;
          olivActiveTrailHeadRef.vessel = null;
          olivOriginPillActive = false;
          olivOriginPillLabel = '';
          olivDepPinEntity = null;
          olivDepHorizonOccluded = false;
          olivDepTopHudClamped = false;
          olivDepHorizontallyClamped = false;
          olivOriginArcMeta.active = false;
          olivOriginArcMeta.entityId = '';
          olivOriginArcVisiblePositions.length = 0;
          olivPickupDotEntity = null;
          olivPickupDotActive = false;
          olivTakeoffPinEntity = null;
          olivTakeoffPillActive = false;
          olivTakeoffPillLabel = '';
          globalThis.__OLIV_CLEAR_CUSTOM_TRAIL_PILL_RECT__?.(-1);
          globalThis.__OLIV_CLEAR_ORIGIN_PILL_RECT__?.();
          delete globalThis.__OLIV_SYNC_ORIGIN_PILL_RECT__;
          olivCraftBackfillState.aircraft = null;
          olivCraftBackfillState.vessel = null;
          try {
            olivPickHandler?.destroy?.();
          } catch {
            /* ignore handler teardown errors */
          }
          olivPickHandler = null;
        },
      };
      const olivSyncLiveTrailHeadPerFrame = () => {
        if (!olivBridge.isReady()) return false;
        let updated = false;
        const airRef = olivActiveTrailHeadRef.aircraft;
        if (
          airRef &&
          Array.isArray(airRef.positions) &&
          airRef.positions.length >= 2
        ) {
          const activeId = globalThis.__OLIV_GET_SELECTED_AIRCRAFT_ID__?.() || null;
          const matchesAir =
            !activeId ||
            activeId === airRef.id ||
            (airRef.idLower && activeId === airRef.idLower);
          if (airRef.hadLiveLayerSelection && (!activeId || !matchesAir)) {
            olivBridge.clearCraftBackfillTrail('aircraft');
          } else if (
            matchesAir &&
            typeof globalThis.__OLIV_READ_SELECTED_AIRCRAFT_ECEF__ === 'function'
          ) {
            const p =
              globalThis.__OLIV_READ_SELECTED_AIRCRAFT_ECEF__(olivLiveMeshScratch);
            if (
              p &&
              Number.isFinite(p.x) &&
              Number.isFinite(p.y) &&
              Number.isFinite(p.z)
            ) {
              const dx = p.x - airRef.lastX;
              const dy = p.y - airRef.lastY;
              const dz = p.z - airRef.lastZ;
              const liveBaro =
                airRef.isHermiteLiveTail &&
                typeof globalThis.__OLIV_READ_SELECTED_AIRCRAFT_BARO_ALT_M__ ===
                  'function'
                  ? globalThis.__OLIV_READ_SELECTED_AIRCRAFT_BARO_ALT_M__()
                  : NaN;
              const baroChanged =
                Number.isFinite(liveBaro) &&
                Number.isFinite(airRef.liveBaroAltM) &&
                Math.abs(liveBaro - airRef.liveBaroAltM) >= 1.0;
              // Early-return with 0 buffer writes when P_mesh moved < 0.5 m (distSq < 0.25) and baro unchanged
              if (dx * dx + dy * dy + dz * dz >= 0.25 || baroChanged) {
                if (airRef.directOriginArc) {
                  if (typeof Cesium.Cartographic?.fromCartesian === 'function') {
                    const carto = Cesium.Cartographic.fromCartesian(
                      p,
                      undefined,
                      olivLiveCartoScratch,
                    );
                    if (carto) {
                      const lat = Cesium.Math.toDegrees(carto.latitude);
                      const lon = Cesium.Math.toDegrees(carto.longitude);
                      const alt = Math.max(0, carto.height);
                      const steps = Math.max(2, airRef.positions.length - 1);
                      const totalDistKm =
                        olivHaversineM(airRef.fromLat, airRef.fromLon, lat, lon) / 1000;
                      const climbKm = Math.min(
                        OLIV_ORIGIN_ARC_CLIMB_KM,
                        Math.max(1, totalDistKm),
                      );
                      const dLonTotal = olivShortestDeltaLon(airRef.fromLon, lon);
                      for (let i = 0; i <= steps; i += 1) {
                        const u = i / steps;
                        const pLat = airRef.fromLat + (lat - airRef.fromLat) * u;
                        const pLon = olivWrapLon180(airRef.fromLon + dLonTotal * u);
                        const climbU = Math.min(1, (u * totalDistKm) / climbKm);
                        const climbFrac =
                          i === 0
                            ? 0
                            : i === steps || climbU >= 1
                              ? 1
                              : 1 - Math.pow(1 - climbU, 1.85);
                        const pAlt = Math.max(
                          0,
                          airRef.fromAltM + (alt - airRef.fromAltM) * climbFrac,
                        );
                        olivOriginArcLats[i] = pLat;
                        olivOriginArcLons[i] = pLon;
                        olivOriginArcAlts[i] = pAlt;
                        const slot = olivOriginArcScratch[i] || airRef.positions[i];
                        if (
                          slot &&
                          typeof Cesium.Cartesian3.fromDegrees === 'function'
                        ) {
                          Cesium.Cartesian3.fromDegrees(
                            pLon,
                            pLat,
                            pAlt,
                            undefined,
                            slot,
                          );
                          Cesium.Cartesian3.fromDegrees(
                            pLon,
                            pLat,
                            0,
                            undefined,
                            olivOriginArcSurfaceScratch[i],
                          );
                          airRef.positions[i] = slot;
                        }
                      }
                    }
                  }
                  const tip = airRef.positions[airRef.positions.length - 1];
                  if (tip) {
                    tip.x = p.x;
                    tip.y = p.y;
                    tip.z = p.z;
                  }
                  olivUpdateOriginArcHorizonClip();
                } else if (airRef.isHermiteLiveTail) {
                  const liveCourse =
                    typeof globalThis.__OLIV_READ_SELECTED_AIRCRAFT_COURSE__ ===
                    'function'
                      ? globalThis.__OLIV_READ_SELECTED_AIRCRAFT_COURSE__()
                      : NaN;
                  if (Number.isFinite(liveCourse)) {
                    airRef.liveTrackDeg = liveCourse;
                  }
                  olivFillHermiteLiveTailInPlace(
                    airRef,
                    p.x,
                    p.y,
                    p.z,
                    liveCourse,
                    liveBaro,
                  );
                } else {
                  const tip = airRef.positions[airRef.positions.length - 1];
                  if (tip) {
                    tip.x = p.x;
                    tip.y = p.y;
                    tip.z = p.z;
                  }
                }
                airRef.lastX = p.x;
                airRef.lastY = p.y;
                airRef.lastZ = p.z;
                if (!airRef.dynamicProperty && !airRef.isHermiteLiveTail && !airRef.directOriginArc) {
                  const ent = viewer.entities?.getById?.(airRef.entityId);
                  if (ent?.polyline) ent.polyline.positions = airRef.positions;
                }
                const st = olivCraftBackfillState.aircraft;
                if (st) {
                  if (st.finalVertexCartesian) {
                    st.finalVertexCartesian.x = p.x;
                    st.finalVertexCartesian.y = p.y;
                    st.finalVertexCartesian.z = p.z;
                  }
                  if (Number.isFinite(airRef.liveBaroAltM)) {
                    st.finalVertexBaroAltM = Math.round(airRef.liveBaroAltM);
                  }
                  st.headSyncCount = (st.headSyncCount || 0) + 1;
                }
                updated = true;
              }
            }
          }
        }
        const vesRef = olivActiveTrailHeadRef.vessel;
        if (
          vesRef &&
          Array.isArray(vesRef.positions) &&
          vesRef.positions.length >= 2
        ) {
          const activeVesId = globalThis.__OLIV_GET_SELECTED_VESSEL_ID__?.() || null;
          const matchesVes =
            !activeVesId ||
            activeVesId === vesRef.id ||
            (vesRef.idLower && activeVesId === vesRef.idLower);
          if (vesRef.hadLiveLayerSelection && (!activeVesId || !matchesVes)) {
            olivBridge.clearCraftBackfillTrail('vessel');
          } else if (
            matchesVes &&
            typeof globalThis.__OLIV_READ_SELECTED_VESSEL_ECEF__ === 'function'
          ) {
            const p =
              globalThis.__OLIV_READ_SELECTED_VESSEL_ECEF__(olivLiveMeshScratch);
            if (
              p &&
              Number.isFinite(p.x) &&
              Number.isFinite(p.y) &&
              Number.isFinite(p.z)
            ) {
              const dx = p.x - vesRef.lastX;
              const dy = p.y - vesRef.lastY;
              const dz = p.z - vesRef.lastZ;
              if (dx * dx + dy * dy + dz * dz >= 0.25) {
                let sternApplied = false;
                if (
                  typeof Cesium.Cartographic?.fromCartesian === 'function' &&
                  typeof Cesium.Cartesian3?.fromRadians === 'function'
                ) {
                  const headCarto = Cesium.Cartographic.fromCartesian(
                    p,
                    undefined,
                    olivLiveCartoScratch,
                  );
                  if (headCarto && Number.isFinite(headCarto.height)) {
                    const headLatDeg = Cesium.Math.toDegrees(headCarto.latitude);
                    const headLonDeg = Cesium.Math.toDegrees(headCarto.longitude);
                    const nextH = Math.max(
                      headCarto.height,
                      OLIV_VESSEL_WAKE_MIN_CLEARANCE_M,
                    );
                    const prevH = Number.isFinite(vesRef.waterlineHeightM)
                      ? vesRef.waterlineHeightM
                      : 0;
                    if (Math.abs(nextH - prevH) >= 1.0) {
                      vesRef.waterlineHeightM = nextH;
                      const segs = Array.isArray(vesRef.allSegments)
                        ? vesRef.allSegments
                        : null;
                      if (segs) {
                        for (let s = 0; s < segs.length; s += 1) {
                          const pts = segs[s]?.positions;
                          if (!Array.isArray(pts)) continue;
                          for (let i = 0; i < pts.length; i += 1) {
                            const v = pts[i];
                            if (!v) continue;
                            const vc = Cesium.Cartographic.fromCartesian(
                              v,
                              undefined,
                              olivLiveCartoScratch,
                            );
                            if (vc) {
                              Cesium.Cartesian3.fromRadians(
                                vc.longitude,
                                vc.latitude,
                                nextH,
                                undefined,
                                v,
                              );
                            }
                          }
                        }
                      }
                    }
                    const tip = vesRef.positions[vesRef.positions.length - 1];
                    if (tip && typeof Cesium.Cartesian3?.fromDegrees === 'function') {
                      let tipLat = headLatDeg;
                      let tipLon = headLonDeg;
                      const halfHull =
                        Number.isFinite(vesRef.halfHullLengthM) &&
                        vesRef.halfHullLengthM > 0
                          ? vesRef.halfHullLengthM
                          : 0;
                      if (halfHull > 0 && Number.isFinite(vesRef.headingDeg)) {
                        const aftRad =
                          (((vesRef.headingDeg + 180) % 360) * Math.PI) / 180;
                        const cosL = Math.max(
                          0.05,
                          Math.cos((headLatDeg * Math.PI) / 180),
                        );
                        tipLat = headLatDeg + (halfHull * Math.cos(aftRad)) / 111320;
                        tipLon = olivWrapLon180(
                          headLonDeg + (halfHull * Math.sin(aftRad)) / (111320 * cosL),
                        );
                      }
                      Cesium.Cartesian3.fromDegrees(
                        tipLon,
                        tipLat,
                        Number.isFinite(vesRef.waterlineHeightM)
                          ? vesRef.waterlineHeightM
                          : nextH,
                        undefined,
                        tip,
                      );
                      sternApplied = true;
                    }
                  }
                }
                const tip = vesRef.positions[vesRef.positions.length - 1];
                if (!sternApplied && tip) {
                  tip.x = p.x;
                  tip.y = p.y;
                  tip.z = p.z;
                }
                vesRef.lastX = p.x;
                vesRef.lastY = p.y;
                vesRef.lastZ = p.z;
                olivUpdateVesselWakeHorizonClip();
                if (!vesRef.dynamicProperty) {
                  const ent = viewer.entities?.getById?.(vesRef.entityId);
                  if (ent?.polyline) ent.polyline.positions = vesRef.positions;
                }
                const st = olivCraftBackfillState.vessel;
                if (st) {
                  if (Number.isFinite(vesRef.waterlineHeightM)) {
                    st.waterlineHeightM =
                      Math.round(vesRef.waterlineHeightM * 100) / 100;
                    st.finalVertexAltM = st.waterlineHeightM;
                  }
                  if (st.finalVertexCartesian && tip) {
                    st.finalVertexCartesian.x = tip.x;
                    st.finalVertexCartesian.y = tip.y;
                    st.finalVertexCartesian.z = tip.z;
                  }
                  st.headSyncCount = (st.headSyncCount || 0) + 1;
                }
                updated = true;
              }
            }
          }
        }
        if (
          olivStockTrailSuppressed.aircraft ||
          olivStockTrailSuppressed.vessel
        ) {
          const prims = viewer?.scene?.primitives;
          const pLen =
            prims && typeof prims.length === 'number' ? prims.length : 0;
          for (let i = 0; i < pLen; i += 1) {
            const pr =
              typeof prims.get === 'function' ? prims.get(i) : prims[i];
            const did = typeof pr?.drawSetId === 'string' ? pr.drawSetId : '';
            if (olivIsStockOwnedTrailDrawSet(did) && pr.show !== false) {
              pr.show = false;
            }
          }
          const gPrims = viewer?.scene?.groundPrimitives;
          const gLen =
            gPrims && typeof gPrims.length === 'number' ? gPrims.length : 0;
          for (let i = 0; i < gLen; i += 1) {
            const pr =
              typeof gPrims.get === 'function' ? gPrims.get(i) : gPrims[i];
            const did = typeof pr?.drawSetId === 'string' ? pr.drawSetId : '';
            if (olivIsStockOwnedTrailDrawSet(did) && pr.show !== false) {
              pr.show = false;
            }
          }
        }
        if (olivOriginPillActive || olivTakeoffPillActive) {
          olivSyncOriginPillOcclusionRect();
        }
        return updated;
      };
      const olivSavedOrbitalLabels = new WeakMap();
      const olivNotifyBridgeAltitude = () => {
        if (!olivBridge.isReady()) return;
        const h = viewer.camera?.positionCartographic?.height;
        if (Number.isFinite(h) && h >= 0) {
          globalThis.__OLIV_CAMERA_ALTITUDE_M__ = h;
          globalThis.__OLIV_ON_EYE_HEIGHT__?.(h);
        }
        olivUpdateChronosHorizonCulling();
        olivUpdateDepHorizonVisibility();
        olivUpdateOriginArcHorizonClip();
        olivUpdateAircraftTrailSilhouetteClip();
        olivUpdateVesselWakeHorizonClip();
        olivUpdatePickupDotVisibility();
        if (olivOntologyNodeRecords.length > 0 || olivOntologyArcRecords.length > 0) {
          olivUpdateOntologyHorizonCulling();
        }
        if (olivH3VaultNodeEntities.length > 0) {
          olivBridge.declutterH3VaultLabels();
        }
        if (olivWeatherImageryLayers.size > 0) {
          olivUpdateWeatherAltitudeFade();
        }
        if (
          olivWeatherMetarRecords.length > 0 ||
          olivLwLabelRecords.length > 0 ||
          olivRfLabelRecords.length > 0 ||
          olivWsprArcRecords.length > 0 ||
          olivPhase3b4EntityMeta.size > 0
        ) {
          olivBridge.declutterPhase3b4Labels();
        }
      };
      // Pre-allocate the 4 barometric live-tail polyline primitives ONCE at bridge init
      olivEnsureLiveTailBandEntities();
      const olivNotifyMoveEnd = () => {
        if (!olivBridge.isReady()) return;
        const env = olivBridge.getViewportEnvelope();
        for (const fn of olivMoveEndListeners) {
          try {
            fn(env);
          } catch {
            /* isolate moveEnd listener errors */
          }
        }
        try {
          if (typeof globalThis.CustomEvent === 'function') {
            globalThis.dispatchEvent?.(
              new globalThis.CustomEvent('oliv:camera-move-end', { detail: env }),
            );
          }
        } catch {
          /* ignore headless CustomEvent issues */
        }
      };
      viewer.scene?.preRender?.addEventListener?.(olivSyncLiveTrailHeadPerFrame);
      viewer.camera?.changed?.addEventListener?.(olivNotifyBridgeAltitude);
      viewer.camera?.moveEnd?.addEventListener?.(olivNotifyMoveEnd);
      viewer.selectedEntityChanged?.addEventListener?.(olivNotifyBridgeAltitude);
      viewer.trackedEntityChanged?.addEventListener?.(olivNotifyBridgeAltitude);
      globalThis.__olivRenderBridge = olivBridge;
      globalThis.__OLIV_ON_CESIUM_VIEWER__?.(viewer, {
        fromDegrees: Cesium.Cartesian3.fromDegrees.bind(Cesium.Cartesian3),
        fromCssColorString: Cesium.Color.fromCssColorString.bind(Cesium.Color),
        toRadians: Cesium.Math.toRadians,
        toDegrees: Cesium.Math.toDegrees,
        clampToGround: Cesium.HeightReference.CLAMP_TO_GROUND,
      });
      try {
        if (typeof globalThis.CustomEvent === 'function') {
          globalThis.dispatchEvent?.(
            new globalThis.CustomEvent('oliv:render-bridge-ready', { detail: olivBridge }),
          );
        }
      } catch {
        /* ignore event dispatch errors in headless runtimes */
      }
    })();`;
}

/**
 * Inject minimal, zero-touch runtime hooks into upstream modules in memory so
 * O.L.I.V. never dirties tracked upstream `src/` files on disk:
 *  - `src/overlays/worldOverlay.js` + `src/data/detection.js` +
 *    `src/render/cesium/applicationViewer.js` + `src/layers/cyclones/index.js`:
 *    high-altitude (`> 4,500 km`) mobile decluttering, zero-alloc selected
 *    info-card vertical hysteresis lock (`60px` deadband + `600ms` cooldown +
 *    integer pixel snap + `+12px` card occlusion priority + `+10px` `<ORIGIN> DEP`
 *    occlusion priority), mobile (`<= 20`) / desktop (`<= 40`) unselected pill
 *    budget, and `window.__olivRenderBridge` with `CSEP-532` horizon culling.
 *  - `src/layers/flights/tracking.js`, `src/layers/military/tracking.js`,
 *    `src/layers/vessels/selection.js`, and the 3 `snapshotRenderer.js` files:
 *    expose exact live rendered `P_icon` / `t_icon` / `u_heading` and poll-cadence
 *    passive client session breadcrumb taps (`>= 3s`, zero per-frame allocations).
 *  - `src/layers/vessels/queries.js` + `src/layers/vessels/cards.js`: unlocks
 *    `Live Vessels` keyless via Open Waters AIS (`openwaters.io`), tracks
 *    slant range for far unnamed MMSI / ATON suppression, and surfaces
 *    `ANCHORED` / `STATIONARY` cleanly inside the vessel info card header.
 *  - `src/data/trackedReadout.js`: surfaces resolved `ORIGIN → DEST` inside
 *    the selected aircraft info card.
 *  - `src/layers/traffic/state.js` + `src/layers/traffic/flow.js`: reads
 *    synchronous `window.__OLIV_RUNTIME_CONFIG__.hasTomtomKey`, activates live
 *    TomTom flow without stalling on missing status promises, and prioritizes
 *    live `directFlow` TomTom roads over simulated OSM fill roads.
 *  - `src/main.js`: reads synchronous `window.__OLIV_RUNTIME_CONFIG__` and
 *    `<meta>` fallbacks for explicitly domain-restricted browser tile keys
 *    (`CESIUM_ION_TOKEN`, `GOOGLE_MAPS_API_KEY`).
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
    // Zero-allocation selected entity vertical hysteresis lock, >= 28px reticle clearance & background occlusion
    if (
      next.includes('placementVariants(input, record.placements);') &&
      !next.includes('__OLIV_STABILIZE_SELECTED_PLACEMENT__')
    ) {
      next = next.replace(
        '  input.preferred = preferred;\n  input.verticalOnly = entry.verticalOnly;\n  input.viewportMargin = entry.viewportMargin;\n  placementVariants(input, record.placements);',
        '  let olivLockedSide = null;\n  if (globalThis.__OLIV_OVERLAY_STABILIZER_ACTIVE__ && isProtected(entry)) {\n    olivLockedSide = globalThis.__OLIV_STABILIZE_SELECTED_PLACEMENT__(\n      record.key,\n      input.anchorY,\n      input.viewportHeight,\n      performance.now(),\n    );\n    preferred = olivLockedSide;\n    globalThis.__OLIV_APPLY_SELECTED_RETICLE_GAP__?.(input);\n  }\n  input.preferred = preferred;\n  input.verticalOnly = olivLockedSide ? true : entry.verticalOnly;\n  input.viewportMargin = entry.viewportMargin;\n  placementVariants(input, record.placements);\n  if (olivLockedSide) {\n    globalThis.__OLIV_LOCK_SELECTED_PLACEMENTS__(record.placements, olivLockedSide, input.anchorX, input.anchorY);\n  }',
      );
      next = next.replace(
        '    if (overlayRectIntersectsAny(placement.rect, _uiOcclusionRects)) continue;',
        '    if (!olivLockedSide && overlayRectIntersectsAny(placement.rect, _uiOcclusionRects)) continue;',
      );
    }
    if (
      next.includes(
        'function collectFrameCandidates(keyhole, viewProjection) {\n  resetFrameDomains();',
      ) &&
      !next.includes('__OLIV_CLEAR_SELECTED_CARD_RECT__')
    ) {
      next = next.replace(
        'function collectFrameCandidates(keyhole, viewProjection) {\n  resetFrameDomains();',
        'function collectFrameCandidates(keyhole, viewProjection) {\n  resetFrameDomains();\n  if (globalThis.__OLIV_OVERLAY_STABILIZER_ACTIVE__) {\n    globalThis.__OLIV_CLEAR_SELECTED_CARD_RECT__();\n    globalThis.__OLIV_SYNC_ORIGIN_PILL_RECT__?.();\n  }',
      );
      next = next.replace(
        "      domain.capacity =\n        domainId === 'ambient-card'\n          ? Math.min(\n              AMBIENT_CARD_COLLISION_CAPACITY,\n              domain.capacity + source.options.collisionCapacity,\n            )",
        "      const olivAmbientCap = globalThis.__OLIV_OVERLAY_STABILIZER_ACTIVE__\n        ? Math.min(AMBIENT_CARD_COLLISION_CAPACITY, globalThis.__OLIV_PILL_BUDGET_FOR_WIDTH__(_canvasWidth))\n        : AMBIENT_CARD_COLLISION_CAPACITY;\n      domain.capacity =\n        domainId === 'ambient-card'\n          ? Math.min(\n              olivAmbientCap,\n              domain.capacity + source.options.collisionCapacity,\n            )",
      );
      next = next.replace(
        '      if (placement)\n        domain.protectedRects[domain.protectedRectCount++] = placement.rect;',
        "      if (placement) {\n        domain.protectedRects[domain.protectedRectCount++] = placement.rect;\n        if (globalThis.__OLIV_OVERLAY_STABILIZER_ACTIVE__) {\n          globalThis.__OLIV_SET_SELECTED_CARD_RECT__(\n            placement.rect.x,\n            placement.rect.y,\n            placement.rect.w,\n            placement.rect.h,\n            candidate.key || '',\n            12,\n            _frameStamp,\n          );\n        }\n      }",
      );
      next = next.replace(
        '        if (\n          overlayRectIntersectsAny(\n            placement.rect,\n            domain.protectedRects,\n            domain.protectedRectCount,\n          )\n        )\n          continue;',
        '        if (\n          overlayRectIntersectsAny(\n            placement.rect,\n            domain.protectedRects,\n            domain.protectedRectCount,\n          ) ||\n          (globalThis.__OLIV_OVERLAY_STABILIZER_ACTIVE__ &&\n            (globalThis.__OLIV_OVERLAPS_SELECTED_CARD__(\n              placement.rect.x,\n              placement.rect.y,\n              placement.rect.w,\n              placement.rect.h,\n            ) ||\n              globalThis.__OLIV_OVERLAPS_ORIGIN_PILL__?.(\n                placement.rect.x,\n                placement.rect.y,\n                placement.rect.w,\n                placement.rect.h,\n              ) ||\n              globalThis.__OLIV_IS_IN_HUD_EXCLUSION_ZONE__?.(\n                placement.rect.x,\n                placement.rect.y,\n                placement.rect.w,\n                placement.rect.h,\n                _canvasWidth,\n                _canvasHeight,\n              )))\n        )\n          continue;',
      );
    }
  }

  // Zero-allocation screen-space background pill budget, selected-card occlusion &
  // transit/airport cluster number badge occlusion around TAKEOFF, DEP & HUD zones
  if (normalized.endsWith('/src/data/detection.js')) {
    if (!next.includes('__OLIV_BUDGET_DETECTION_CALLOUTS__')) {
      next = next.replace(
        '  // Sort active callout rows back-to-front by altitude stratum (zero-alloc\n  // insertion sort over bounded `_calloutCount <= 140`).\n  for (let i = 1; i < _calloutCount; i++) {',
        '  if (globalThis.__OLIV_OVERLAY_STABILIZER_ACTIVE__ && _calloutCount > 0) {\n    _calloutCount = globalThis.__OLIV_BUDGET_DETECTION_CALLOUTS__(\n      _calloutPool,\n      _calloutCount,\n      frame.width,\n      frame.height,\n      globalThis.__OLIV_CAMERA_ALTITUDE_M__,\n    );\n  }\n  // Sort active callout rows back-to-front by altitude stratum (zero-alloc\n  // insertion sort over bounded `_calloutCount <= 140`).\n  for (let i = 1; i < _calloutCount; i++) {',
      );
    }
    const clusterBadgeAnchor =
      '    const bx = c.x - c.hw + 1;\n    const by = c.y - c.hh + 1;\n    const bw = c.hw * 2 - 2;\n    const bh = c.hh * 2 - 2;';
    if (
      next.includes(clusterBadgeAnchor) &&
      !next.includes('__OLIV_SHOULD_OCCLUDE_CLUSTER_BADGE__')
    ) {
      next = next.replace(
        clusterBadgeAnchor,
        `${clusterBadgeAnchor}\n    if (globalThis.__OLIV_OVERLAY_STABILIZER_ACTIVE__ && globalThis.__OLIV_SHOULD_OCCLUDE_CLUSTER_BADGE__?.(bx, by, bw, bh, frame.width, frame.height)) continue;`,
      );
    }
  }

  // Phase 3B.4 (3A): Exempt user-enabled Live Vessels / Global Maritime Corridors
  // from Smart Layers altitude/budget shutoff (passive — zero cold-boot network calls).
  if (
    normalized.endsWith('/src/smartLayers/controller.js') &&
    !next.includes('__OLIV_KEEP_VESSELS_ACTIVE__')
  ) {
    next = next.replace(
      '          if (normalizeProtectedIds(selectionLayerId?.()).has(id)) {',
      "          if (\n            normalizeProtectedIds(selectionLayerId?.()).has(id) ||\n            (id === 'ais-live-vessels' && globalThis.__OLIV_KEEP_VESSELS_ACTIVE__ === true)\n          ) {",
    );
  }

  // Phase 3B.4 (3A): Passive full-hemisphere bounds + 650ms debounced moveEnd refresh
  // strictly while Live Vessels is active (`state.feed.enabled === true`).
  if (
    normalized.endsWith('/src/layers/vessels/lifecycle.js') &&
    !next.includes('__OLIV_VESSELS_ENABLED__')
  ) {
    next = next.replace(
      '      state.feed.enabled = true;',
      '      state.feed.enabled = true;\n      globalThis.__OLIV_VESSELS_ENABLED__ = true;\n      globalThis.__OLIV_KEEP_VESSELS_ACTIVE__ = true;',
    );
    next = next.replace(
      `      if (camera)
        state.feed.removeViewListener = camera.on('moveEnd', () => {
          components.ingestion.refreshIfMoved(activeViewer);
          components.rendering.updateVisibility(true);
        });`,
      `      let _olivMoveDebounce = null;
      if (camera) {
        const _olivOffMove = camera.on('moveEnd', () => {
          components.ingestion.refreshIfMoved(activeViewer);
          components.rendering.updateVisibility(true);
          if (!state.feed.enabled) return;
          if (_olivMoveDebounce !== null) globalThis.clearTimeout(_olivMoveDebounce);
          _olivMoveDebounce = globalThis.setTimeout(() => {
            _olivMoveDebounce = null;
            if (state.feed.enabled) {
              void components.ingestion.loadLivePositions(activeViewer);
            }
          }, 650);
        });
        state.feed.removeViewListener = () => {
          if (_olivMoveDebounce !== null) {
            globalThis.clearTimeout(_olivMoveDebounce);
            _olivMoveDebounce = null;
          }
          _olivOffMove?.();
        };
      }`,
    );
    next = next.replace(
      '      state.feed.enabled = false;',
      '      state.feed.enabled = false;\n      globalThis.__OLIV_VESSELS_ENABLED__ = false;\n      globalThis.__OLIV_KEEP_VESSELS_ACTIVE__ = false;',
    );
  }

  if (
    normalized.endsWith('/src/sources/live/standalone.js') &&
    !next.includes('__OLIV_VESSELS_ENABLED__')
  ) {
    next = next.replace(
      `      if (
        Number.isFinite(area?.lat) &&
        Number.isFinite(area?.lon) &&
        Number.isFinite(area?.radiusKm)
      ) {
        url.searchParams.set('lat', area.lat.toFixed(5));
        url.searchParams.set('lon', area.lon.toFixed(5));
        url.searchParams.set('radius_km', area.radiusKm.toFixed(1));
      }`,
      `      if (
        Number.isFinite(area?.lat) &&
        Number.isFinite(area?.lon) &&
        Number.isFinite(area?.radiusKm)
      ) {
        url.searchParams.set('lat', area.lat.toFixed(5));
        url.searchParams.set('lon', area.lon.toFixed(5));
        url.searchParams.set('radius_km', area.radiusKm.toFixed(1));
      }
      if (globalThis.__OLIV_VESSELS_ENABLED__ === true) {
        const _olivEnv = globalThis.__olivRenderBridge?.getViewportEnvelope?.();
        if (_olivEnv && Array.isArray(_olivEnv.bbox) && _olivEnv.bbox.length === 4) {
          url.searchParams.set('bbox', _olivEnv.bbox.join(','));
          url.searchParams.set('hemisphere', '1');
          if (!url.searchParams.has('lat') && Number.isFinite(_olivEnv.lat)) {
            url.searchParams.set('lat', _olivEnv.lat.toFixed(4));
          }
          if (!url.searchParams.has('lon') && Number.isFinite(_olivEnv.lon)) {
            url.searchParams.set('lon', _olivEnv.lon.toFixed(4));
          }
        }
      }`,
    );
  }

  if (normalized.endsWith('/src/render/cesium/applicationViewer.js')) {
    if (
      next.includes("import { frameRateCap } from '../../renderGovernor.js';")
    ) {
      next = next.replace(
        "import { frameRateCap } from '../../renderGovernor.js';",
        "import { frameRateCap, governorRequestRender } from '../../renderGovernor.js';",
      );
    }
    if (
      next.includes('return viewer;') &&
      !next.includes('__olivRenderBridge')
    ) {
      next = next.replace(
        'return viewer;',
        `${buildOlivRenderBridgeSnippet()}\n    return viewer;`,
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
  // clear 18° regional window subtitle without gating on deprecated AISStream,
  // treat valid empty inland viewports (`features: []` / `rows: []`, `200 OK`)
  // as authoritative without falling through to dead `aisstream.io`, and
  // restore zero-alloc `_olivRangeM` + `__OLIV_DECLUTTER_VESSEL_LABELS__`
  // on v0.4.0 `DetectableVessel` + `state._detectionResult` + `sizer.view`.
  if (normalized.endsWith('/src/layers/vessels/queries.js')) {
    next = next.replace(
      /source:\s*'AISStream',/,
      "source: 'Open Waters AIS · 18° regional window',",
    );
    next = next.replace(
      /requiresKeyId:\s*'aisstream',/,
      'requiresKeyId: null,',
    );
    if (!next.includes('emptyViewportAuthoritative')) {
      next = next.replace(
        `    const emptyCoverage =
      rawRows.length === 0 &&
      payload?.rawRowCount === 0 &&
      payload?.complete === true &&
      payload?.freshness === 'current' &&
      AIS_HEALTHY_STATUSES.has(transportStatus) &&
      Number.isFinite(Number(lastMessageAt)) &&
      Number(lastMessageAt) > 0;`,
        `    const olivEmptyOpenWaters =
      rawRows.length === 0 &&
      (payload?.emptyViewportAuthoritative === true ||
        (Array.isArray(payload?.features) &&
          payload.features.length === 0 &&
          (!transportStatus || AIS_HEALTHY_STATUSES.has(transportStatus))) ||
        (typeof payload?.source === 'string' &&
          payload.source.includes('Open Waters') &&
          payload?.error == null &&
          payload?.degraded !== true));
    const emptyCoverage =
      olivEmptyOpenWaters ||
      (rawRows.length === 0 &&
        payload?.rawRowCount === 0 &&
        payload?.complete === true &&
        payload?.freshness === 'current' &&
        AIS_HEALTHY_STATUSES.has(transportStatus) &&
        Number.isFinite(Number(lastMessageAt)) &&
        Number(lastMessageAt) > 0);`,
      );
    }
    if (
      next.includes('class DetectableVessel {') &&
      !next.includes('this._olivRangeM')
    ) {
      next = next.replace(
        '    declareDetectionFields(this);',
        '    this._olivRangeM = Number.NaN;\n    declareDetectionFields(this);',
      );
    }
    if (!next.includes('object._olivRangeM =')) {
      next = next.replace(
        '    if (camPos === undefined) {\n      const eye = readCameraPosition();\n      sizer.view(view.pose, eye, view.viewportHeight);\n    }\n    object.position = position;',
        '    let _olivEyePos = camPos;\n    if (camPos === undefined) {\n      _olivEyePos = readCameraPosition();\n      sizer.view(view.pose, _olivEyePos, view.viewportHeight);\n    }\n    object._olivRangeM = _olivEyePos ? distance(_olivEyePos, position) : Number.NaN;\n    object.position = position;',
      );
    }
    if (!next.includes('object._olivRangeM =')) {
      next = next.replace(
        'const rangeM = eyePos ? distance(eyePos, position) : NaN;\n    object.position = position;',
        'const rangeM = eyePos ? distance(eyePos, position) : NaN;\n    object._olivRangeM = rangeM;\n    object.position = position;',
      );
    }
    if (!next.includes('__OLIV_DECLUTTER_VESSEL_LABELS__')) {
      next = next.replace(
        '      if (result.length !== count) result.length = count;\n      return result;',
        '      if (result.length !== count) result.length = count;\n      globalThis.__OLIV_DECLUTTER_VESSEL_LABELS__?.(result, selected?.id ?? null, view.pose?.height ?? globalThis.__OLIV_CAMERA_ALTITUDE_M__);\n      return result;',
      );
    }
    if (!next.includes('__OLIV_DECLUTTER_VESSEL_LABELS__')) {
      next = next.replace(
        'const object = detectableObject(record, camPos);\n        if (object) result.push(object);\n      }\n      return result;',
        'const object = detectableObject(record, camPos);\n        if (object) result.push(object);\n      }\n      globalThis.__OLIV_DECLUTTER_VESSEL_LABELS__?.(result, selected?.id ?? null, view.pose?.height ?? globalThis.__OLIV_CAMERA_ALTITUDE_M__);\n      return result;',
      );
    }
  }

  // Single-primitive trail deduplication: allow O.L.I.V.'s render bridge to cleanly
  // hide/restore stock gods-eye-view aircraft & vessel trails while O.L.I.V.'s
  // 4-band / fairway trail (or anchored/ATON suppression) is active. Zero per-frame allocs.
  if (
    normalized.endsWith('/src/data/trailRenderer.js') &&
    !next.includes('__OLIV_SET_STOCK_TRAIL_SUPPRESSED__')
  ) {
    next = next.replace(
      'export function createTrail(viewer, { color, width = 2.5 }) {',
      `export function createTrail(viewer, { color, width = 2.5, olivKind = '' }) {
  const _olivKind =
    olivKind === 'vessel' || olivKind === 'aircraft'
      ? olivKind
      : String(color || '').toLowerCase() === '#39ffd5'
        ? 'vessel'
        : 'aircraft';
  const _olivSuppressedMap =
    globalThis.__OLIV_STOCK_TRAIL_SUPPRESSED_KINDS__ ||
    (globalThis.__OLIV_STOCK_TRAIL_SUPPRESSED_KINDS__ = {
      aircraft: false,
      vessel: false,
    });
  let olivSuppressed = Boolean(_olivSuppressedMap[_olivKind]);`,
    );
    next = next.replace(
      '        show: visible,\n        drawOrder: TRAIL_DRAW_ORDER,',
      '        show: visible && !olivSuppressed,\n        drawOrder: TRAIL_DRAW_ORDER,',
    );
    next = next.replace(
      "  function draw(id, positions, alpha, occludedAlpha, mode = 'geodesic') {\n    if (destroyed || !viewer || viewer.isDestroyed?.()) return;",
      `  function draw(id, positions, alpha, occludedAlpha, mode = 'geodesic') {
    if (destroyed || !viewer || viewer.isDestroyed?.()) return;
    if (olivSuppressed) {
      if (set && set.show !== false) set.show = false;
      return;
    }`,
    );
    next = next.replace(
      '  function setSegments(list) {\n    if (destroyed || !viewer || viewer.isDestroyed?.()) return;',
      `  function setSegments(list) {
    if (destroyed || !viewer || viewer.isDestroyed?.()) return;
    if (olivSuppressed) {
      if (set && set.show !== false) set.show = false;
      return;
    }`,
    );
    next = next.replace(
      '  function setHead(cartesians) {\n    if (!visible) {',
      '  function setHead(cartesians) {\n    if (olivSuppressed) { if (set && set.show !== false) set.show = false; pendingHead = null; return; }\n    if (!visible) {',
    );
    next = next.replace(
      '    setVisible(nextVisible) {\n      visible = nextVisible !== false;\n      if (set) set.show = visible;\n      if (visible && pendingHead) setHead(pendingHead);\n    },',
      `    setVisible(nextVisible) {
      visible = nextVisible !== false;
      if (set) set.show = visible && !olivSuppressed;
      if (visible && !olivSuppressed && pendingHead) setHead(pendingHead);
    },`,
    );
    next = next.replace(
      '  return {\n    /**\n     * Replace the trail geometry with a chronological position list',
      `  const _olivRegistry =
    globalThis.__OLIV_STOCK_TRAIL_REGISTRY__ ||
    (globalThis.__OLIV_STOCK_TRAIL_REGISTRY__ = new Map());
  const _olivClearNow = () => {
    pendingHead = null;
    if (
      !destroyed &&
      set &&
      !viewer?.isDestroyed?.() &&
      (drawn.size || chunks.length)
    ) {
      drawn.clear();
      chunks = [];
      set.clear();
    }
  };
  const _olivApplySuppressed = (flag) => {
    olivSuppressed = Boolean(flag);
    if (olivSuppressed) {
      _olivClearNow();
      if (set) set.show = false;
      return;
    }
    if (set) set.show = visible && !olivSuppressed && (drawn.size > 0 || chunks.length > 0);
    if (visible && !olivSuppressed && pendingHead) setHead(pendingHead);
  };
  _olivRegistry.set(seq, {
    kind: _olivKind,
    setSuppressed: _olivApplySuppressed,
    clear: _olivClearNow,
  });
  globalThis.__OLIV_SET_STOCK_TRAIL_SUPPRESSED__ = (kind, suppressed) => {
    const k = kind === 'vessel' ? 'vessel' : 'aircraft';
    const flag = Boolean(suppressed);
    _olivSuppressedMap[k] = flag;
    for (const entry of _olivRegistry.values()) {
      if (entry.kind === k) entry.setSuppressed(flag);
    }
    globalThis.__OLIV_SET_CONTACT_TRAIL_SUPPRESSED__?.(k, flag);
  };
  globalThis.__OLIV_CLEAR_STOCK_TRAIL__ = (kind = null) => {
    const target = kind ? (kind === 'vessel' ? 'vessel' : 'aircraft') : null;
    for (const entry of _olivRegistry.values()) {
      if (!target || entry.kind === target) entry.clear?.();
    }
    globalThis.__OLIV_CLEAR_CONTACT_TRAIL__?.(target);
  };

  return {
    /**
     * Replace the trail geometry with a chronological position list`,
    );
    next = next.replace(
      '    destroy() {\n      destroyed = true;',
      '    destroy() {\n      _olivRegistry.delete(seq);\n      destroyed = true;',
    );
  }

  // Stage 3.0.10: Extend native grey selected-contact trail suppression to
  // `src/data/contactTrailRenderer.js` for O.L.I.V.-owned aircraft/vessel trails
  // while keeping native transit (`olivKind: 'transit'`) & non-O.L.I.V. trails intact.
  if (
    normalized.endsWith('/src/data/contactTrailRenderer.js') &&
    !next.includes('__OLIV_SET_CONTACT_TRAIL_SUPPRESSED__')
  ) {
    next = next.replace(
      'export function createContactTrailRenderer(viewer) {',
      `export function createContactTrailRenderer(viewer, olivOptions = {}) {
  const _olivRawKind = String(
    olivOptions?.olivKind || olivOptions?.kind || 'transit',
  ).toLowerCase();
  const _olivKind =
    _olivRawKind === 'aircraft' || _olivRawKind === 'vessel'
      ? _olivRawKind
      : 'transit';
  const _olivSuppressedMap =
    globalThis.__OLIV_STOCK_TRAIL_SUPPRESSED_KINDS__ ||
    (globalThis.__OLIV_STOCK_TRAIL_SUPPRESSED_KINDS__ = {
      aircraft: false,
      vessel: false,
    });
  let olivSuppressed =
    (_olivKind === 'aircraft' || _olivKind === 'vessel') &&
    Boolean(_olivSuppressedMap[_olivKind]);`,
    );
    next = next.replace(
      '  const prefix = `transit-trail:${++trailSeq}`;',
      `  const prefix =
    _olivKind === 'transit'
      ? \`transit-trail:\${++trailSeq}\`
      : \`contact-trail:\${_olivKind}:\${++trailSeq}\`;`,
    );
    next = next.replace(
      '  const body =\n    draw?.lines({\n      id: `${prefix}:body`,\n      pickable: false,\n      drawOrder: TRAIL_DRAW_ORDER,\n    }) ?? null;',
      `  const body =
    draw?.lines({
      id: \`\${prefix}:body\`,
      pickable: false,
      show: !olivSuppressed,
      drawOrder: TRAIL_DRAW_ORDER,
    }) ?? null;`,
    );
    next = next.replace(
      '  function replaceHistory(next) {\n    if (next.revision === revision) return;',
      `  function replaceHistory(next) {
    if (olivSuppressed) {
      showHead(false);
      headLines?.clear();
      if (body) {
        if (body.show !== false) body.show = false;
        body.clear();
      }
      return;
    }
    if (next.revision === revision) return;`,
    );
    next = next.replace(
      '  function setDisplaySample(sample, renderedPosition) {\n    if (!sample || !renderedPosition) {',
      `  function setDisplaySample(sample, renderedPosition) {
    if (olivSuppressed) {
      showHead(false);
      if (body && body.show !== false) body.show = false;
      return;
    }
    if (!sample || !renderedPosition) {`,
    );
    next = next.replace(
      '    setVisible(next) {\n      visible = next;\n      if (body && body.show !== next) body.show = next;\n      if (!next) showHead(false);\n    },',
      `    setVisible(next) {
      visible = next;
      const effectiveShow = Boolean(next) && !olivSuppressed;
      if (body && body.show !== effectiveShow) body.show = effectiveShow;
      if (!effectiveShow) showHead(false);
    },`,
    );
    next = next.replace(
      '  return {\n    replaceHistory,',
      `  const _olivContactRegistry =
    globalThis.__OLIV_CONTACT_TRAIL_REGISTRY__ ||
    (globalThis.__OLIV_CONTACT_TRAIL_REGISTRY__ = new Map());
  const _olivContactClear = () => {
    revision = -1;
    segments = [];
    runs = [];
    completed = -1;
    lastSecond = -1;
    active = null;
    revealed = -1;
    showHead(false);
    headLines?.clear();
    body?.clear();
  };
  const _olivContactApplySuppressed = (flag) => {
    if (_olivKind !== 'aircraft' && _olivKind !== 'vessel') return;
    olivSuppressed = Boolean(flag);
    if (olivSuppressed) {
      _olivContactClear();
      if (body && body.show !== false) body.show = false;
      return;
    }
    if (body) body.show = Boolean(visible) && runs.length > 0;
  };
  _olivContactRegistry.set(prefix, {
    kind: _olivKind,
    setSuppressed: _olivContactApplySuppressed,
    clear: _olivContactClear,
  });
  globalThis.__OLIV_SET_CONTACT_TRAIL_SUPPRESSED__ = (kind, suppressed) => {
    if (kind !== 'aircraft' && kind !== 'vessel') return;
    const flag = Boolean(suppressed);
    _olivSuppressedMap[kind] = flag;
    for (const entry of _olivContactRegistry.values()) {
      if (entry.kind === kind) entry.setSuppressed(flag);
    }
  };
  globalThis.__OLIV_CLEAR_CONTACT_TRAIL__ = (kind = null) => {
    const target =
      kind === 'aircraft' || kind === 'vessel' ? kind : null;
    for (const entry of _olivContactRegistry.values()) {
      if (
        (entry.kind === 'aircraft' || entry.kind === 'vessel') &&
        (!target || entry.kind === target)
      ) {
        entry.clear?.();
      }
    }
  };

  return {
    replaceHistory,`,
    );
    next = next.replace(
      '    destroy() {\n      body?.dispose();',
      '    destroy() {\n      _olivContactRegistry.delete(prefix);\n      body?.dispose();',
    );
  }

  // Tag stock aircraft/military trails as `aircraft` and expose exact live rendered
  // 3D aircraft mesh/icon ECEF position `P_mesh` (zero-alloc per-frame reader) and
  // geodetic telemetry snapshot (`renderAltitudeM`, `baroAltitudeM`, `meshCartesian`).
  if (
    (normalized.endsWith('/src/layers/flights/tracking.js') ||
      normalized.endsWith('/src/layers/military/tracking.js')) &&
    !next.includes('__OLIV_GET_SELECTED_AIRCRAFT_STATE__')
  ) {
    const olivLayerKey = normalized.endsWith('/src/layers/military/tracking.js')
      ? 'military'
      : 'flights';
    next = next.replace(
      '      flightState._trail = createTrail(flightState._viewer, {\n        color: TRAIL_COLOR,\n        width: 2.5,\n      });',
      "      flightState._trail = createTrail(flightState._viewer, {\n        color: TRAIL_COLOR,\n        width: 2.5,\n        olivKind: 'aircraft',\n      });",
    );
    next = next.replace(
      '    selectTrackedSubjectContext(_contextSubjectMetadata(icao24));',
      `    const _olivReaders =
      globalThis.__OLIV_AIRCRAFT_READERS__ ||
      (globalThis.__OLIV_AIRCRAFT_READERS__ = { flights: null, military: null });
    const _olivReadActiveEcef = (out) => {
      const activeIcao = flightState._trackedIcao;
      if (!activeIcao) return null;
      const p =
        parts.motion?._trackedTrailCached?.() ||
        parts.motion?._trackedVisualCached?.() ||
        parts.motion?._trackedDisplayCached?.() ||
        parts.motion?._trackedDisplayPosition?.(activeIcao) ||
        null;
      if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) {
        return null;
      }
      if (out) {
        out.x = p.x;
        out.y = p.y;
        out.z = p.z;
        return out;
      }
      return p;
    };
    const _olivReadState = () => {
      const activeIcao = flightState._trackedIcao || icao24;
      if (!activeIcao) return null;
      const rec = flightState.records.data.get(activeIcao);
      if (!rec) return null;
      const drawnEcef = _olivReadActiveEcef(null);
      const drawnGeod = drawnEcef ? toLonLatH(drawnEcef) : null;
      const drawnCourse = parts.motion?._trackedDisplayCourse?.();
      const displayMs =
        typeof _trailDisplayMs === 'function' ? _trailDisplayMs() : Date.now();
      const rawTrack = Number.isFinite(rec.true_track)
        ? rec.true_track
        : Number.isFinite(rec.track)
          ? rec.track
          : null;
      const headingDeg = Number.isFinite(drawnCourse) ? drawnCourse : rawTrack;
      const lat =
        drawnGeod && Number.isFinite(drawnGeod.lat)
          ? drawnGeod.lat
          : Number.isFinite(rec.rawLat)
            ? rec.rawLat
            : null;
      const lon =
        drawnGeod && Number.isFinite(drawnGeod.lon)
          ? drawnGeod.lon
          : Number.isFinite(rec.rawLon)
            ? rec.rawLon
            : null;
      const meshHeightM =
        drawnGeod && Number.isFinite(drawnGeod.height)
          ? drawnGeod.height
          : Number.isFinite(rec.renderAltitudeM)
            ? rec.renderAltitudeM
            : null;
      const baroAltitudeM = Number.isFinite(rec.altitude)
        ? rec.altitude
        : Number.isFinite(rec.altitudeFt)
          ? rec.altitudeFt * 0.3048
          : null;
      const speedMps = Number.isFinite(rec.velocity)
        ? rec.velocity
        : Number.isFinite(rec.speedMps)
          ? rec.speedMps
          : null;
      const fixTimeSec =
        Number.isFinite(rec.newestFixMs) && rec.newestFixMs > 0
          ? Math.floor(rec.newestFixMs / 1000)
          : null;
      const _olivRawCs = String(rec.callsign || '').trim();
      const _olivSafeCs =
        _olivRawCs && !/^(0+|N\\/?A|NONE|NULL|\\?+)$/i.test(_olivRawCs)
          ? _olivRawCs
          : '';
      const _olivModelSpec = parts.rendering?._modelSpec?.(rec) || null;
      const _olivAnchor = _olivModelSpec?.trailAnchorNative;
      const _olivAnchorDist = Array.isArray(_olivAnchor)
        ? Math.hypot(
            Number(_olivAnchor[0]) || 0,
            Number(_olivAnchor[1]) || 0,
            Number(_olivAnchor[2]) || 0,
          )
        : 0;
      const has3dModel = Boolean(_olivModelSpec?.model || _olivAnchorDist > 0);
      return {
        icao24: activeIcao,
        layer: '${olivLayerKey}',
        callsign: _olivSafeCs,
        registration: String(rec.registration || '').trim(),
        lat,
        lon,
        rawLat: Number.isFinite(rec.rawLat) ? rec.rawLat : null,
        rawLon: Number.isFinite(rec.rawLon) ? rec.rawLon : null,
        renderAltitudeM: meshHeightM,
        meshHeightM,
        meshCartesian: drawnEcef
          ? { x: drawnEcef.x, y: drawnEcef.y, z: drawnEcef.z }
          : null,
        baroAltitudeM,
        geoAltitudeM: Number.isFinite(rec.geoAltitudeM)
          ? rec.geoAltitudeM
          : null,
        fixTimeSec,
        tIconSec:
          Number.isFinite(displayMs) && displayMs > 0
            ? Math.floor(displayMs / 1000)
            : Math.floor(Date.now() / 1000),
        headingDeg,
        trackDeg: headingDeg,
        speedKt: Number.isFinite(speedMps)
          ? Math.round(speedMps * 1.943844 * 10) / 10
          : null,
        onGround: rec.onGround === true,
        has3dModel,
        tailconeOffsetM: _olivAnchorDist > 0 ? Math.round(_olivAnchorDist * 100) / 100 : 0,
      };
    };
    const _olivReadActiveCourse = () => {
      const activeIcao = flightState._trackedIcao;
      if (!activeIcao) return NaN;
      const drawnCourse = parts.motion?._trackedDisplayCourse?.();
      if (Number.isFinite(drawnCourse)) return drawnCourse;
      const rec = flightState.records.data.get(activeIcao);
      if (!rec) return NaN;
      return Number.isFinite(rec.true_track)
        ? rec.true_track
        : Number.isFinite(rec.track)
          ? rec.track
          : NaN;
    };
    const _olivReadActiveBaroAltM = () => {
      const activeIcao = flightState._trackedIcao;
      if (!activeIcao) return NaN;
      const rec = flightState.records.data.get(activeIcao);
      if (!rec) return NaN;
      if (rec.onGround === true) return 0;
      return Number.isFinite(rec.altitude)
        ? rec.altitude
        : Number.isFinite(rec.altitudeFt)
          ? rec.altitudeFt * 0.3048
          : NaN;
    };
    _olivReaders['${olivLayerKey}'] = {
      getSelectedId: () => flightState._trackedIcao || null,
      readEcef: _olivReadActiveEcef,
      readCourse: _olivReadActiveCourse,
      readBaroAltM: _olivReadActiveBaroAltM,
      getState: _olivReadState,
    };
    globalThis.__OLIV_GET_SELECTED_AIRCRAFT_ID__ = () =>
      _olivReaders.flights?.getSelectedId?.() ||
      _olivReaders.military?.getSelectedId?.() ||
      null;
    globalThis.__OLIV_READ_SELECTED_AIRCRAFT_ECEF__ = (out) => {
      if (_olivReaders.flights?.getSelectedId?.()) {
        return _olivReaders.flights.readEcef(out);
      }
      if (_olivReaders.military?.getSelectedId?.()) {
        return _olivReaders.military.readEcef(out);
      }
      return null;
    };
    globalThis.__OLIV_READ_SELECTED_AIRCRAFT_COURSE__ = () => {
      if (_olivReaders.flights?.getSelectedId?.()) {
        return _olivReaders.flights.readCourse();
      }
      if (_olivReaders.military?.getSelectedId?.()) {
        return _olivReaders.military.readCourse();
      }
      return NaN;
    };
    globalThis.__OLIV_READ_SELECTED_AIRCRAFT_BARO_ALT_M__ = () => {
      if (_olivReaders.flights?.getSelectedId?.()) {
        return _olivReaders.flights.readBaroAltM();
      }
      if (_olivReaders.military?.getSelectedId?.()) {
        return _olivReaders.military.readBaroAltM();
      }
      return NaN;
    };
    globalThis.__OLIV_GET_SELECTED_AIRCRAFT_STATE__ = () => {
      if (_olivReaders.flights?.getSelectedId?.()) {
        return _olivReaders.flights.getState();
      }
      if (_olivReaders.military?.getSelectedId?.()) {
        return _olivReaders.military.getState();
      }
      return null;
    };
    selectTrackedSubjectContext(_contextSubjectMetadata(icao24));`,
    );
    next = next.replace(
      '    if (flightState._trail) flightState._trail.clear();',
      `    if (flightState._trail) flightState._trail.clear();
    if (globalThis.__OLIV_AIRCRAFT_READERS__) {
      globalThis.__OLIV_AIRCRAFT_READERS__['${olivLayerKey}'] = null;
    }`,
    );
    next = next.replace(
      '  return {\n    _resetTrackedSelectionState,',
      `  const _olivLayerRecs =
    globalThis.__OLIV_LAYER_RECORDS__ ||
    (globalThis.__OLIV_LAYER_RECORDS__ = {});
  _olivLayerRecs['${olivLayerKey}'] = () => flightState.records?.data ?? null;
  const _olivLayerSels =
    globalThis.__OLIV_SELECT_LAYER_CONTACT__ ||
    (globalThis.__OLIV_SELECT_LAYER_CONTACT__ = {});
  _olivLayerSels['${olivLayerKey}'] = (targetId) => {
    if (!targetId) return false;
    _trackFlight(String(targetId), { origin: 'user', follow: false });
    return true;
  };
  return {\n    _resetTrackedSelectionState,`,
    );
    next = next.replace(
      '  return {\n    _isExplicitTrackingOrigin,',
      `  const _olivLayerRecs =
    globalThis.__OLIV_LAYER_RECORDS__ ||
    (globalThis.__OLIV_LAYER_RECORDS__ = {});
  _olivLayerRecs['${olivLayerKey}'] = () => flightState.records?.data ?? null;
  const _olivLayerSels =
    globalThis.__OLIV_SELECT_LAYER_CONTACT__ ||
    (globalThis.__OLIV_SELECT_LAYER_CONTACT__ = {});
  _olivLayerSels['${olivLayerKey}'] = (targetId) => {
    if (!targetId) return false;
    _trackFlight(String(targetId), { origin: 'user', follow: false });
    return true;
  };
  return {\n    _isExplicitTrackingOrigin,`,
    );
    if (normalized.endsWith('/src/layers/military/tracking.js')) {
      next = next.replace(
        '      (parts.queries._toCleanText(info?.callsign) ||\n        parts.queries._toCleanText(info?.registration) ||\n        icao24) + stale;',
        `      (((_cs) => (_cs && !/^(0+|N\\/?A|NONE|NULL|\\?+)$/i.test(_cs) ? _cs : ''))(parts.queries._toCleanText(info?.callsign)) ||
        parts.queries._toCleanText(info?.registration) ||
        String(icao24 || '').toUpperCase()) + stale;`,
      );
    }
  }

  // Stage 3.0.9 — Placeholder `00000` / `N/A` / `NONE` / `NULL` / `???` callsign
  // fallback (`106693.jpg` fix): normalize placeholder callsigns to `null` at record
  // ingestion and fall back cleanly to registration/serial (`22-14545`) or uppercase ICAO24.
  if (
    normalized.endsWith('/src/layers/military/records.js') &&
    !next.includes('_olivPlaceholderCallsignRe')
  ) {
    next = next.replace(
      '    const callsign = aircraft.callsign;',
      "    const _olivPlaceholderCallsignRe = /^(0+|N\\/?A|NONE|NULL|\\?+)$/i;\n    const callsign = _olivPlaceholderCallsignRe.test(String(aircraft.callsign || '').trim()) ? null : aircraft.callsign;",
    );
  }
  if (
    normalized.endsWith('/src/layers/flights/records.js') &&
    !next.includes('_olivPlaceholderCallsignRe')
  ) {
    next = next.replace(
      '    const nextCallsign = stickyText(callsign, airframe?.callsign);',
      "    const _olivPlaceholderCallsignRe = /^([0@\\s_-]+|N\\/?A|NONE|NULL|\\?+)$/i;\n    const _olivNormCs = (v) => { const t = String(v || '').replace(/[\\u0000@]+$/g, '').trim(); return !t || _olivPlaceholderCallsignRe.test(t) ? null : t; };\n    const _olivCleanCallsign = _olivNormCs(callsign);\n    const _olivPrevCallsign = _olivNormCs(airframe?.callsign);\n    const nextCallsign = stickyText(_olivCleanCallsign, _olivPrevCallsign);",
    );
  }
  if (
    normalized.endsWith('/src/layers/flights/queries.js') &&
    !next.includes('_olivSafeContactCallsign')
  ) {
    next = next.replace(
      '  function _contactLabel(icao24, info) {\n    return (\n      _toCleanText(info?.callsign) || _toCleanText(info?.registration) || icao24\n    );\n  }',
      `  function _olivSafeContactCallsign(raw) {
    const t = _toCleanText(String(raw ?? '').replace(/[\\u0000@]+$/g, ''));
    return t && !/^([0@\\s_-]+|N\\/?A|NONE|NULL|\\?+)$/i.test(t) ? t : null;
  }
  function _contactLabel(icao24, info) {
    return (
      _olivSafeContactCallsign(info?.callsign) ||
      _toCleanText(info?.registration) ||
      String(icao24 || '').toUpperCase()
    );
  }`,
    );
    next = next.replace(
      '    const named =\n      _toCleanText(info?.callsign) ||\n      _toCleanText(info?.registration) ||\n      _toCleanText(info?.typeCode);',
      '    const named =\n      _olivSafeContactCallsign(info?.callsign) ||\n      _toCleanText(info?.registration) ||\n      _toCleanText(info?.typeCode);',
    );
    next = next.replace(
      '        object.id = label ?? icao24;',
      "        object.id = label ?? String(icao24 || '').toUpperCase();",
    );
    next = next.replace(
      "      object.callsign = callsign || '';",
      "      object.callsign = _olivSafeContactCallsign(callsign) || '';",
    );
  }
  if (
    normalized.endsWith('/src/layers/military/queries.js') &&
    !next.includes('_olivSafeMilCallsign')
  ) {
    next = next.replace(
      '        label: described.callsign || described.registration || described.icao24,',
      `        label:
          ((_cs) => { const _t = String(_cs || '').replace(/[\\u0000@]+$/g, '').trim(); return _t && !/^([0@\\s_-]+|N\\/?A|NONE|NULL|\\?+)$/i.test(_t) ? _t : ''; })(described.callsign) ||
          described.registration ||
          String(described.icao24 || '').toUpperCase(),`,
    );
    next = next.replace(
      '      const callsign = info?.callsign?.trim();\n      const registration = info?.registration?.trim();',
      `      const _olivSafeMilCallsign = String(info?.callsign || '').replace(/[\\u0000@]+$/g, '').trim();
      const callsign = _olivSafeMilCallsign && !/^([0@\\s_-]+|N\\/?A|NONE|NULL|\\?+)$/i.test(_olivSafeMilCallsign) ? _olivSafeMilCallsign : '';
      const registration = info?.registration?.trim();`,
    );
    next = next.replace(
      '      const id = callsign || registration || icao24;',
      "      const id = callsign || registration || String(icao24 || '').toUpperCase();",
    );
  }

  // Passive Client Session Breadcrumb Tap on live snapshot polls ONLY (`>= 3s` cadence, NEVER per-frame)
  if (
    normalized.endsWith('/src/layers/flights/snapshotRenderer.js') &&
    !next.includes('__OLIV_TAP_FLIGHT_SNAPSHOT__')
  ) {
    next = next.replace(
      '    return { count: flightState._icons.count, ids: acceptedSnapshotIcaos };',
      "    globalThis.__OLIV_TAP_FLIGHT_SNAPSHOT__?.(flightState.records.data, { kind: 'flights', ids: acceptedSnapshotIcaos });\n    return { count: flightState._icons.count, ids: acceptedSnapshotIcaos };",
    );
  }
  if (
    normalized.endsWith('/src/layers/military/snapshotRenderer.js') &&
    !next.includes('__OLIV_TAP_FLIGHT_SNAPSHOT__')
  ) {
    next = next.replace(
      '    return { count: flightState._icons.count, ids: currentIcaos };',
      "    globalThis.__OLIV_TAP_FLIGHT_SNAPSHOT__?.(flightState.records.data, { kind: 'military', ids: currentIcaos });\n    return { count: flightState._icons.count, ids: currentIcaos };",
    );
  }
  if (
    normalized.endsWith('/src/layers/vessels/snapshotRenderer.js') &&
    !next.includes('__OLIV_TAP_VESSEL_SNAPSHOT__')
  ) {
    next = next.replace(
      '          if (record.id === state.trailId)\n            tracking.appendSelectedVesselTrailFix(record);',
      '          if (\n            record.id === state.trailId &&\n            !globalThis.__OLIV_CRAFT_TRAILS_ACTIVE__ &&\n            !globalThis.__OLIV_STOCK_TRAIL_SUPPRESSED_KINDS__?.vessel\n          )\n            tracking.appendSelectedVesselTrailFix(record);',
    );
    next = next.replace(
      '    rendering.updateVisibility(true);',
      "    globalThis.__OLIV_TAP_VESSEL_SNAPSHOT__?.(state.records.byId, { kind: 'vessels', getVisual: rendering.getVisual });\n    rendering.updateVisibility(true);",
    );
  }

  // Stage 3.1 Gate 1B: Dedicated stock vessel-layer grey `/api/vessels/track` polyline
  // suppression across `src/layers/vessels/tracking.js` whenever O.L.I.V. owns vessel wakes.
  if (
    normalized.endsWith('/src/layers/vessels/tracking.js') &&
    !next.includes("olivKind: 'vessel'")
  ) {
    next = next.replace(
      '  function startSelectedVesselTrail(record) {',
      `  const _olivSuppressStockVesselTrail = () =>
    Boolean(
      globalThis.__OLIV_CRAFT_TRAILS_ACTIVE__ ||
        globalThis.__OLIV_STOCK_TRAIL_SUPPRESSED_KINDS__?.vessel,
    );

  function startSelectedVesselTrail(record) {
    if (_olivSuppressStockVesselTrail()) {
      clearSelectedVesselTrail();
      return;
    }`,
    );
    next = next.replace(
      '      state.trail = createTrail(state.viewer, {\n        color: TRAIL_COLOR,\n        width: 2.5,\n      });',
      "      state.trail = createTrail(state.viewer, {\n        color: TRAIL_COLOR,\n        width: 2.5,\n        olivKind: 'vessel',\n      });",
    );
    next = next.replace(
      '  function drawTrailBody() {\n    if (!state.trail) return;',
      '  function drawTrailBody() {\n    if (!state.trail) return;\n    if (_olivSuppressStockVesselTrail()) {\n      state.trail.clear();\n      state.trail.setVisible?.(false);\n      return;\n    }',
    );
    next = next.replace(
      '  function drawSelectedVesselTrail() {\n    // On update frames only, as the vessels move (renderGovernor.js).\n    if (!state.trail || !state.trailId || !isUpdateFrame()) return;',
      '  function drawSelectedVesselTrail() {\n    if (_olivSuppressStockVesselTrail()) {\n      if (state.trail) {\n        state.trail.clear();\n        state.trail.setVisible?.(false);\n      }\n      return;\n    }\n    // On update frames only, as the vessels move (renderGovernor.js).\n    if (!state.trail || !state.trailId || !isUpdateFrame()) return;',
    );
    next = next.replace(
      '  async function backfillVesselTrail(\n    id,\n    reference = id,\n    { replace = false } = {},\n  ) {',
      '  async function backfillVesselTrail(\n    id,\n    reference = id,\n    { replace = false } = {},\n  ) {\n    if (_olivSuppressStockVesselTrail()) return;',
    );
    next = next.replace(
      '  function appendSelectedVesselTrailFix(record) {\n    if (!state.trail) return;',
      '  function appendSelectedVesselTrailFix(record) {\n    if (!state.trail || _olivSuppressStockVesselTrail()) return;',
    );
  }

  if (
    normalized.endsWith('/src/layers/vessels/selection.js') &&
    !next.includes('__OLIV_GET_SELECTED_VESSEL_STATE__')
  ) {
    next = next.replace(
      '    state.selectedRecord = record;',
      `    state.selectedRecord = record;
    globalThis.__OLIV_GET_SELECTED_VESSEL_ID__ = () =>
      state.selectedRecord
        ? String(state.selectedRecord.mmsi || state.selectedRecord.id || '')
        : null;
    globalThis.__OLIV_READ_SELECTED_VESSEL_ECEF__ = (out) => {
      const rec = state.selectedRecord;
      if (!rec) return null;
      const vis = components.rendering.getVisual?.(rec);
      if (vis?.groundUnknown === true) return null;
      const p =
        (vis?.modelOwnsVisual && vis?.waterline) ||
        (vis?.iconId &&
          state.icons?.position?.(vis.iconId, vesselState.worldNow(), out)) ||
        vis?.position ||
        vis?.waterline ||
        components.rendering.drawnPositionNow?.(rec) ||
        null;
      if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) {
        return null;
      }
      if (out && p !== out) {
        out.x = p.x;
        out.y = p.y;
        out.z = p.z;
        return out;
      }
      return p;
    };
    globalThis.__OLIV_GET_SELECTED_VESSEL_STATE__ = () => {
      const rec = state.selectedRecord || record;
      if (!rec) return null;
      const vis = components.rendering.getVisual?.(rec);
      const drawnEcef = globalThis.__OLIV_READ_SELECTED_VESSEL_ECEF__?.(null) || null;
      const lat = Number.isFinite(vis?.drawnLat)
        ? vis.drawnLat
        : Number.isFinite(rec.lat)
          ? rec.lat
          : null;
      const lon = Number.isFinite(vis?.drawnLon)
        ? vis.drawnLon
        : Number.isFinite(rec.lon)
          ? rec.lon
          : null;
      const headingDeg = Number.isFinite(rec.heading)
        ? rec.heading
        : Number.isFinite(rec.course)
          ? rec.course
          : null;
      return {
        mmsi: String(rec.mmsi || rec.id || ''),
        name: String(rec.name || '')
          .replace(/\\uFFFD/g, ' ')
          .replace(/[\\x00-\\x1F\\x7F-\\x9F]/g, ' ')
          .replace(/\\s*<(?:=|-)?\\s*>\\s*/g, ' ↔ ')
          .replace(/@+$/g, '')
          .replace(/\\s{2,}/g, ' ')
          .trim(),
        type: String(rec.type || '').trim(),
        virtual: rec.virtual === true,
        length: Number.isFinite(rec.length) ? rec.length : null,
        speedKt: Number.isFinite(rec.speed) ? rec.speed : null,
        course: Number.isFinite(rec.course) ? rec.course : null,
        headingDeg,
        destination: String(rec.destination || '')
          .replace(/\\uFFFD/g, ' ')
          .replace(/[\\x00-\\x1F\\x7F-\\x9F]/g, ' ')
          .replace(/\\s*<(?:=|-)?\\s*>\\s*/g, ' ↔ ')
          .replace(/@+$/g, '')
          .replace(/\\s{2,}/g, ' ')
          .trim(),
        navStatus: rec.nav_status ?? rec.navStatus ?? null,
        msgType: rec.msg_type ?? rec.msgType ?? null,
        lastPositionEpoch: Number.isFinite(rec.lastPositionEpoch)
          ? rec.lastPositionEpoch
          : null,
        tIconSec: Number.isFinite(rec.lastPositionEpoch)
          ? Math.floor(rec.lastPositionEpoch)
          : Math.floor(Date.now() / 1000),
        meshCartesian: drawnEcef
          ? { x: drawnEcef.x, y: drawnEcef.y, z: drawnEcef.z }
          : null,
        lat,
        lon,
      };
    };`,
    );
    next = next.replace(
      '    if (reuseTrail) {\n      components.tracking.appendSelectedVesselTrailFix(record);\n    } else {\n      components.tracking.startSelectedVesselTrail(record);\n    }',
      '    if (\n      globalThis.__OLIV_CRAFT_TRAILS_ACTIVE__ ||\n      globalThis.__OLIV_STOCK_TRAIL_SUPPRESSED_KINDS__?.vessel\n    ) {\n      components.tracking.clearSelectedVesselTrail();\n    } else if (reuseTrail) {\n      components.tracking.appendSelectedVesselTrailFix(record);\n    } else {\n      components.tracking.startSelectedVesselTrail(record);\n    }',
    );
    next = next.replace(
      '    state.selectedRecord = null;',
      '    state.selectedRecord = null;\n    delete globalThis.__OLIV_GET_SELECTED_VESSEL_STATE__;\n    delete globalThis.__OLIV_READ_SELECTED_VESSEL_ECEF__;\n    delete globalThis.__OLIV_GET_SELECTED_VESSEL_ID__;',
    );
    next = next.replace(
      '  return {\n    installInteraction,',
      `  const _olivVesselRecs =
    globalThis.__OLIV_LAYER_RECORDS__ ||
    (globalThis.__OLIV_LAYER_RECORDS__ = {});
  _olivVesselRecs.vessels = () => state.records?.byId ?? null;
  const _olivVesselSels =
    globalThis.__OLIV_SELECT_LAYER_CONTACT__ ||
    (globalThis.__OLIV_SELECT_LAYER_CONTACT__ = {});
  _olivVesselSels.vessels = (targetId) => {
    const rec = state.records?.byId?.get(String(targetId || ''));
    if (!rec) return false;
    return Boolean(selectAndFocusVessel(rec));
  };
  return {\n    installInteraction,`,
    );
  }

  // Phase 3B.3.1 (1C): Normalize AIS shuttle tokens (`MEL<>GEX` -> `MEL ↔ GEX`) and strip
  // `\uFFFD`/control/`@` noise inside `vesselFacts.js` so Context cards, Nearby rows, and
  // map callouts all agree without font-ligature diamonds.
  if (
    normalized.endsWith('/src/data/vesselFacts.js') &&
    !next.includes('_olivCleanAisField')
  ) {
    next = next.replace(
      "const text = (value) => String(value ?? '').trim();",
      `const text = (value) => String(value ?? '').trim();
const _olivCleanAisField = (value) =>
  String(value ?? '')
    .replace(/\\uFFFD/g, ' ')
    .replace(/[\\x00-\\x1F\\x7F-\\x9F]/g, ' ')
    .replace(/\\s*<(?:=|-)?\\s*>\\s*/g, ' ↔ ')
    .replace(/@+$/g, '')
    .replace(/\\s*\\?{2,}[0-9@?]*$/g, '')
    .replace(/\\?{2,}/g, ' ')
    .replace(/\\s{2,}/g, ' ')
    .trim();`,
    );
    next = next.replace(
      '    destination: text(record?.destination),',
      '    destination: _olivCleanAisField(record?.destination),',
    );
  }

  // Stage 3.0.8 / 3.0.10 / 3.1 Gate 1B / Phase 3B.3.1:
  // Hard 2.2 kt physical guard on ANCHORED/ATON, ITU-R M.585 special MMSI classification
  // (`99xxxxxxx` AtoN -> `ATON BEACON` + `STATIONARY`, `00xxxxxxx` Coast Station, `98xxxxxxx`
  // Auxiliary Craft, `970/972/974` SART/MOB/EPIRB, `111xxxxxx` SAR Aircraft),
  // AIS 6-bit & `\uFFFD` + `MEL<>GEX -> MEL ↔ GEX` sanitizer, and unclipped freshness pills.
  if (
    normalized.endsWith('/src/layers/vessels/cards.js') &&
    !next.includes('__OLIV_SELECTED_VESSEL_STATUS__')
  ) {
    next = next.replace(
      '  function buildVesselCard(record) {',
      `  function _olivClassifySpecialMmsi(mmsi) {
    const d = String(mmsi || '').replace(/\\D/g, '');
    if (/^99\\d{7}$/.test(d)) {
      return {
        kind: 'aid',
        typeLabel: 'AID TO NAV (ATON)',
        badge: 'ATON BEACON',
        stationary: true,
        suppressWake: true,
      };
    }
    if (/^00\\d{7}$/.test(d)) {
      return {
        kind: 'station',
        typeLabel: 'COAST STATION',
        badge: 'SHORE STATION',
        stationary: true,
        suppressWake: true,
      };
    }
    if (/^98\\d{7}$/.test(d)) {
      return {
        kind: 'auxiliary',
        typeLabel: 'AUXILIARY CRAFT',
        badge: 'AUXILIARY CRAFT',
        stationary: false,
        suppressWake: false,
      };
    }
    if (/^(970|972|974)\\d{6}$/.test(d)) {
      return {
        kind: 'beacon',
        typeLabel: 'AIS-SART / MOB / EPIRB',
        badge: 'AIS-SART / MOB / EPIRB',
        stationary: false,
        suppressWake: true,
      };
    }
    if (/^111\\d{6}$/.test(d)) {
      return {
        kind: 'aircraft',
        typeLabel: 'SAR AIRCRAFT',
        badge: 'SAR AIRCRAFT',
        stationary: false,
        suppressWake: false,
      };
    }
    return null;
  }

  function buildVesselCard(record) {`,
    );
    next = next.replace(
      "    if (type) parts.push(type);\n    if (record.virtual === true) parts.push(t('VIRTUAL'));\n    if (!fixed && record.speed !== null && record.speed !== undefined)\n      parts.push(formatSpeed(record.speed));\n    const direction = calloutDirection(record);\n    if (!fixed && direction !== null) parts.push(`${direction}°`);",
      `    const _olivSpec = _olivClassifySpecialMmsi(record?.mmsi || record?.id);
    if (_olivSpec?.stationary) {
      parts.push(_olivSpec.badge);
      parts.push('STATIONARY');
    } else {
      if (type && type !== 'OTHER') parts.push(type);
      else if (_olivSpec?.typeLabel) parts.push(_olivSpec.typeLabel);
      else if (type) parts.push(type);
      if (record.virtual === true) parts.push(t('VIRTUAL'));
      if (!fixed && record.speed !== null && record.speed !== undefined)
        parts.push(formatSpeed(record.speed));
      const direction = calloutDirection(record);
      if (!fixed && direction !== null) parts.push(\`\${direction}°\`);
    }`,
    );
    next = next.replace(
      '      title: trimHudValue(displayVesselName(record), 26),',
      `      title: trimHudValue(
        String(displayVesselName(record) || '')
          .replace(/\\uFFFD/g, ' ')
          .replace(/[\\x00-\\x1F\\x7F-\\x9F]/g, ' ')
          .replace(/\\s*<(?:=|-)?\\s*>\\s*/g, ' ↔ ')
          .replace(/@+$/g, '')
          .replace(/\\s*\\?{2,}[0-9@?]*$/g, '')
          .replace(/\\?{2,}/g, ' ')
          .replace(/\\s{2,}/g, ' ')
          .trim(),
        26,
      ),`,
    );
    next = next.replace(
      "    const details = [\n      isFixedMarkKind(mark)\n        ? aidKind(\n            vesselTypeShort(record, mark) ||\n              markLabel({ mark, mmsi: record.mmsi }, t),\n            record,\n          )\n        : [\n            vesselTypeShort(record, mark) ||\n              (mark ? markLabel({ mark, mmsi: record.mmsi }, t) : t('VESSEL')),\n            formatSpeed(facts.speedKn),\n            `${calloutDirection(record) ?? '--'}°`,\n          ].join(' · '),\n    ];",
      `    const _olivSelSpec = _olivClassifySpecialMmsi(record?.mmsi || record?.id);
    const _olivBaseTypeShort = vesselTypeShort(record, mark);
    const details = [
      _olivSelSpec?.stationary
        ? \`\${_olivSelSpec.typeLabel} · STATIONARY\`
        : isFixedMarkKind(mark)
          ? aidKind(
              _olivBaseTypeShort ||
                markLabel({ mark, mmsi: record.mmsi }, t),
              record,
            )
          : [
              (_olivBaseTypeShort && _olivBaseTypeShort !== 'OTHER'
                ? _olivBaseTypeShort
                : _olivSelSpec?.typeLabel || _olivBaseTypeShort) ||
                (mark ? markLabel({ mark, mmsi: record.mmsi }, t) : t('VESSEL')),
              formatSpeed(facts.speedKn),
              \`\${calloutDirection(record) ?? '--'}°\`,
            ].join(' · '),
    ];`,
    );
    next = next.replace(
      '    if (facts.destination)\n      details.push(`→ ${trimHudValue(facts.destination, 24)}`);',
      `    if (facts.destination) {
      const olivCleanDest = String(facts.destination)
        .replace(/[\\uFFFD\\x00-\\x1F\\x7F-\\x9F]+/g, ' ')
        .replace(/\\s*<(?:=|-)?\\s*>\\s*/g, ' ↔ ')
        .replace(/@+$/g, '')
        .replace(/\\s*\\?{2,}[0-9@?]*$/g, '')
        .replace(/\\?{2,}/g, ' ')
        .replace(/\\s{2,}/g, ' ')
        .trim();
      if (olivCleanDest) details.push(\`→ \${trimHudValue(olivCleanDest, 24)}\`);
    }`,
    );
    const olivVesselMetaPrelude = `    const olivVesMeta =
      globalThis.__OLIV_SELECTED_VESSEL_STATUS__?.mmsi ===
      String(record.mmsi || record.id || '')
        ? globalThis.__OLIV_SELECTED_VESSEL_STATUS__
        : null;
    const olivPosEpoch = Number.isFinite(record.lastPositionEpoch)
      ? record.lastPositionEpoch
      : Number.isFinite(olivVesMeta?.posEpochSec)
        ? olivVesMeta.posEpochSec
        : null;
    const olivNormPosEpoch =
      olivPosEpoch && olivPosEpoch > 10_000_000_000
        ? Math.floor(olivPosEpoch / 1000)
        : olivPosEpoch;
    const olivAgeSec =
      olivNormPosEpoch && olivNormPosEpoch > 1_000_000_000
        ? Math.max(0, Math.floor(Date.now() / 1000) - olivNormPosEpoch)
        : 0;
    const olivAgeTag =
      olivAgeSec > 1800
        ? olivAgeSec >= 3600
          ? \`\${Math.floor(olivAgeSec / 3600)}h\`
          : \`\${Math.max(30, Math.floor(olivAgeSec / 60))}m\`
        : typeof olivVesMeta?.stalePill === 'string' &&
            /^STALE\\s*·\\s*(.+)$/i.test(olivVesMeta.stalePill.trim())
          ? olivVesMeta.stalePill.trim().replace(/^STALE\\s*·\\s*/i, '').trim()
          : '';
    const olivStalePill = olivAgeTag ? \`STALE · \${olivAgeTag}\` : '';
    const stale = (record.missedRefreshes || 0) > 0;
    // Strip trailing \`· STALE ...\` from bottom row so MMSI/POS never truncates to \`S...\`
    details.push(
      \`MMSI \${facts.mmsi || '--'} · \${formatPositionTime(facts.positionTime)}\`,
    );`;

    if (
      next.includes(
        'if (stale) details.push(vesselFixAgeLine(record, fixAgeNow()));',
      )
    ) {
      next = next.replace(
        "    const stale = (record.missedRefreshes || 0) > 0;\n    details.push(\n      `MMSI ${facts.mmsi || '--'} · ${formatPositionTime(facts.positionTime)}`,\n    );\n    // The fix's age on a line of its own, so the card's width never cuts it.\n    if (stale) details.push(vesselFixAgeLine(record, fixAgeNow()));",
        `${olivVesselMetaPrelude}\n    // The fix's age on a line of its own when no top-right freshness pill is active.\n    if (stale && !olivStalePill) details.push(vesselFixAgeLine(record, fixAgeNow()));`,
      );
    }
    if (!next.includes('const olivVesMeta =')) {
      next = next.replace(
        /    const stale = \(record\.missedRefreshes \|\| 0\) > 0;\n    details\.push\(\n      `MMSI \$\{facts\.mmsi \|\| '--'\} · \$\{formatPositionTime\(facts\.positionTime\)\}\$\{stale \? ` · \$\{t\('STALE'\)\}` : ''\}`,\n    \);/,
        olivVesselMetaPrelude,
      );
    }
    next = next.replace(
      '      title: trimHudValue(displayVesselName(record), 32),\n      details,\n      selected: true,',
      `      title: trimHudValue(
        String(displayVesselName(record) || '')
          .replace(/\\uFFFD/g, ' ')
          .replace(/[\\x00-\\x1F\\x7F-\\x9F]/g, ' ')
          .replace(/\\s*<(?:=|-)?\\s*>\\s*/g, ' ↔ ')
          .replace(/@+$/g, '')
          .replace(/\\s*\\?{2,}[0-9@?]*$/g, '')
          .replace(/\\?{2,}/g, ' ')
          .replace(/\\s{2,}/g, ' ')
          .trim(),
        32,
      ),
      ...(() => {
        const mmsiStr = String(record.mmsi || record.id || '');
        const specMmsi = _olivClassifySpecialMmsi(mmsiStr);
        const vesName = String(record.name || '')
          .replace(/\\uFFFD/g, ' ')
          .replace(/[\\x00-\\x1F\\x7F-\\x9F]/g, ' ')
          .replace(/\\s*<(?:=|-)?\\s*>\\s*/g, ' ↔ ')
          .replace(/@+$/g, '')
          .replace(/\\s*\\?{2,}[0-9@?]*$/g, '')
          .replace(/\\?{2,}/g, ' ')
          .trim();
        const vesType = String(record.type || '');
        const speedKn =
          facts.speedKn !== null &&
          facts.speedKn !== undefined &&
          Number.isFinite(Number(facts.speedKn))
            ? Number(facts.speedKn)
            : null;
        // Unconditional hard 2.2 kt physical speed guard: underway or unknown-speed
        // vessels NEVER classify as ANCHORED or ATON regardless of navStatus/dest.
        // ITU-R M.585 special prefixes (99xxxxxxx AtoN, 00xxxxxxx Coast Station)
        // classify deterministically via specMmsi before physicalUnderway.
        const physicalUnderway = speedKn === null || speedKn > 2.2;
        const isFixedMark =
          typeof isFixedMarkKind === 'function'
            ? isFixedMarkKind(mark)
            : typeof isFixed === 'function'
              ? isFixed(mark)
              : false;
        const isAton =
          specMmsi?.kind === 'aid' ||
          (!physicalUnderway &&
            (olivVesMeta?.isAton === true ||
              isFixedMark ||
              record.virtual === true ||
              globalThis.__OLIV_IS_AMSA_ATON__?.(
                vesName,
                vesType,
                record.virtual === true,
                mmsiStr,
                speedKn,
                record.msg_type ?? record.msgType ?? 0,
              ) === true));
        const navSt = Number(record.nav_status ?? record.navStatus ?? NaN);
        const destForOrder = /FOR\\s*ORDER|ORDERS|ANCHOR/i.test(
          String(facts.destination || ''),
        );
        const isAnchored =
          !physicalUnderway &&
          !isAton &&
          !specMmsi &&
          (olivVesMeta?.isAnchored === true ||
            olivVesMeta?.anchoredOnly === true ||
            ((speedKn <= 1.8 ||
              ((navSt === 1 || navSt === 5 || destForOrder) && speedKn <= 2.2)) &&
              (speedKn <= 0.5 || navSt === 1 || navSt === 5)));
        const st =
          specMmsi?.badge &&
          !(specMmsi.kind === 'aid' && record.virtual === true)
            ? specMmsi.badge
            : isAton
              ? 'NAVIGATION AID (ATON)'
              : isAnchored
                ? olivAgeTag
                  ? \`ANCHORED · \${olivAgeTag}\`
                  : 'ANCHORED'
                : olivStalePill || (stale ? 'STALE' : null);
        return st ? { status: st } : {};
      })(),
      details,
      selected: true,`,
    );
  }

  // Stage 3.1 Gate 2B: Expose stock Draw mode active flag and stock Pins store
  // so Place Pin Anywhere auto-disables during Draw mode and bridges with Pins.
  if (
    normalized.endsWith('/src/ui/stores/display.js') &&
    !next.includes('__OLIV_DRAW_MODE_ACTIVE__')
  ) {
    next = next.replace(
      '  function publishDraw(next) {\n    draw.value = markRaw(next);\n  }',
      '  function publishDraw(next) {\n    draw.value = markRaw(next);\n    globalThis.__OLIV_DRAW_MODE_ACTIVE__ = Boolean(next?.active);\n  }',
    );
  }
  if (
    normalized.endsWith('/src/ui/stores/pinned.js') &&
    !next.includes('__OLIV_PINNED_STORE__')
  ) {
    next = next.replace(
      '  return {\n    pins,\n    tab,',
      '  const _olivPinnedApi = {\n    pins,\n    tab,',
    );
    next = next.replace(
      '    holdNotice,\n    releaseNotice,\n  };\n});',
      '    holdNotice,\n    releaseNotice,\n  };\n  globalThis.__OLIV_PINNED_STORE__ = _olivPinnedApi;\n  return _olivPinnedApi;\n});',
    );
  }

  // Surface kinematically verified ORIGIN → DEST (or inbound-only → DEST) route inside the selected aircraft info card
  if (
    normalized.endsWith('/src/data/trackedReadout.js') &&
    !next.includes('__OLIV_SELECTED_FLIGHT_ROUTE__')
  ) {
    next = next.replace(
      '    details: Array.isArray(model.details)\n      ? model.details.map((line) => String(line))\n      : [],',
      `    details: (() => {
      const baseDetails = Array.isArray(model.details)
        ? model.details.map((line) => String(line))
        : [];
      const routeInfo = globalThis.__OLIV_SELECTED_FLIGHT_ROUTE__;
      if (routeInfo) {
        const keyUpper = String(id || '').toUpperCase();
        const titleUpper = String(title || '').toUpperCase();
        const matchIcao =
          routeInfo.icao24 &&
          keyUpper.includes(String(routeInfo.icao24).toUpperCase());
        const matchCall =
          routeInfo.callsign &&
          titleUpper.includes(String(routeInfo.callsign).toUpperCase());
        if (matchIcao || matchCall) {
          const existingIdx = baseDetails.findIndex(
            (l) => l.includes('→') || l.includes('->'),
          );
          if (routeInfo.routeLabel) {
            if (existingIdx >= 0) {
              baseDetails[existingIdx] = String(routeInfo.routeLabel);
            } else {
              baseDetails.unshift(String(routeInfo.routeLabel));
            }
          } else if (routeInfo.rejectedAll && existingIdx >= 0) {
            baseDetails.splice(existingIdx, 1);
          }
        }
      }
      return baseDetails;
    })(),`,
    );
  }

  // Seed Street Traffic live mode synchronously from `window.__OLIV_RUNTIME_CONFIG__.hasTomtomKey`
  // so cold loads never flash `SIMULATED · FLOW 0%` while `/api/tomtom/status` settles.
  if (
    normalized.endsWith('/src/layers/traffic/state.js') &&
    !next.includes('__OLIV_RUNTIME_CONFIG__')
  ) {
    next = next.replace(
      'layerState._liveMode = false;',
      'layerState._liveMode = Boolean(globalThis.__OLIV_RUNTIME_CONFIG__?.hasTomtomKey);',
    );
  }

  if (
    normalized.endsWith('/src/layers/traffic/flow.js') &&
    !next.includes('__OLIV_RUNTIME_CONFIG__')
  ) {
    next = next.replace(
      'layerState._liveMode = Boolean(status?.hasKey);',
      'layerState._liveMode = Boolean(status?.hasKey || globalThis.__OLIV_RUNTIME_CONFIG__?.hasTomtomKey);',
    );
    next = next.replace(
      'layerState._liveMode = false;\n          layerState._flowStatusUnavailable = true;',
      'const olivBootHasTomtom = Boolean(globalThis.__OLIV_RUNTIME_CONFIG__?.hasTomtomKey);\n          layerState._liveMode = olivBootHasTomtom;\n          layerState._flowStatusUnavailable = !olivBootHasTomtom;\n          if (olivBootHasTomtom) {\n            layerState._flowStatusPromise = null;\n            registerDynamicCredit(layerState._viewer, TOMTOM_CREDIT);\n          }',
    );
    next = next.replace(
      'if (!layerState._flowStatusPromise) return; // status check not started — sim mode',
      'if (!layerState._flowStatusPromise) {\n        if (layerState._liveMode || globalThis.__OLIV_RUNTIME_CONFIG__?.hasTomtomKey) {\n          ensureFlowStatus(signal);\n        } else {\n          return; // status check not started — sim mode\n        }\n      }',
    );
    next = next.replace(
      '    if (camera)\n      admitted.sort(\n        (a, b) =>\n          distanceSquared(camera, a.waypoints[0]) -\n          distanceSquared(camera, b.waypoints[0]),\n      );',
      '    if (camera)\n      admitted.sort(\n        (a, b) =>\n          (layerState._liveMode\n            ? (a.simulatedOnly ? 1 : 0) - (b.simulatedOnly ? 1 : 0)\n            : 0) ||\n          distanceSquared(camera, a.waypoints[0]) -\n            distanceSquared(camera, b.waypoints[0]),\n      );',
    );
  }

  // Hydrate Mapillary client token at runtime identically to CESIUM_ION_TOKEN
  // via synchronous `window.__OLIV_RUNTIME_CONFIG__`, `<meta name="oliv-mapillary-token">`,
  // and `/api/oliv/runtime-config` so `Street Level -> MAPILLARY` unlocks on frame 1.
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

  // Bridge Cloud Run synchronous `window.__OLIV_RUNTIME_CONFIG__` and `<meta>`
  // tags for explicitly browser-exposed, domain-restricted 3D tile keys without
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

  // Expose stock LayerLifecycle `dataManager` in memory so O.L.I.V. can flip
  // stock 3D `transit`/`rail` layers ON cleanly and halve cloud base alpha
  // whenever stock `Satellite clouds` is simultaneously active.
  if (
    normalized.endsWith('/src/app/data.js') &&
    !next.includes('__OLIV_DATA_MANAGER__')
  ) {
    next = next.replace(
      'return { dataManager, catalog, presentation };',
      'globalThis.__OLIV_DATA_MANAGER__ = dataManager;\n  defer(() => { if (globalThis.__OLIV_DATA_MANAGER__ === dataManager) delete globalThis.__OLIV_DATA_MANAGER__; });\n  return { dataManager, catalog, presentation };',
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
