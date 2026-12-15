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
 * Construct the in-memory runtime snippet injected inside
 * `src/render/cesium/applicationViewer.js` (where `Cesium` and `viewer` are
 * natively in scope, keeping zero `cesium` imports inside `src/oliv/`).
 */
export function buildOlivRenderBridgeSnippet() {
  return `(() => {
      const olivVaultWaypointIds = new Set();
      const olivWaypointRecords = new Map();
      const olivChronosEntityIds = new Set();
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
            const record = olivWaypointRecords.get(entityId);
            if (record) {
              dispatchWaypointPicked(record, {
                x: Number(movement.position.x) || 0,
                y: Number(movement.position.y) || 0,
              });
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
                  () => 26 + 7 * Math.sin(((Date.now() % 1800) / 1800) * Math.PI * 2),
                  false,
                )
              : 28;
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
            },
          });
          const puckSize =
            typeof Cesium.CallbackProperty === 'function'
              ? new Cesium.CallbackProperty(
                  () => 15 + 1.5 * Math.sin(((Date.now() % 1800) / 1800) * Math.PI * 2),
                  false,
                )
              : 15;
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
            },
          });
          viewer.entities.add({
            id: 'oliv-user-gps-core',
            name: 'My Location Core',
            position: pos,
            point: {
              pixelSize: 6,
              color: olivCssColor('#FFFFFF', 1),
              outlineColor: olivCssColor('#00E5FF', 0.85),
              outlineWidth: 1,
              heightReference: clamp,
              eyeOffset: olivEyeOffset(-6),
              disableDepthTestDistance: depthOff,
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
        syncVaultWaypoints(waypoints = []) {
          if (!olivBridge.isReady() || !viewer.entities) return 0;
          for (const prevId of olivVaultWaypointIds) {
            viewer.entities.removeById?.(prevId);
          }
          olivVaultWaypointIds.clear();
          olivWaypointRecords.clear();
          const clamp = Cesium.HeightReference.CLAMP_TO_GROUND;
          const depthOff = Number.POSITIVE_INFINITY;
          const list = Array.isArray(waypoints) ? waypoints : [];
          for (const wp of list) {
            if (!wp || !Number.isFinite(wp.lat) || !Number.isFinite(wp.lon)) continue;
            const rawKey = String(wp.id || \`\${wp.lat}_\${wp.lon}\`);
            const entityId = rawKey.startsWith('oliv-waypoint-')
              ? rawKey
              : 'oliv-waypoint-' + rawKey;
            const legacyId = 'oliv-vault-wp-' + rawKey;
            olivVaultWaypointIds.add(entityId);
            olivWaypointRecords.set(entityId, { ...wp, entityId });
            viewer.entities.removeById?.(legacyId);
            viewer.entities.removeById?.(entityId);
            const entitySpec = {
              id: entityId,
              name: String(wp.label || 'Field Pin'),
              position: Cesium.Cartesian3.fromDegrees(wp.lon, wp.lat, 0),
              point: {
                pixelSize: 10,
                color: olivCssColor('#D4AF37', 1),
                outlineColor: olivCssColor('#080C14', 1),
                outlineWidth: 2.5,
                heightReference: clamp,
                eyeOffset: olivEyeOffset(0),
                disableDepthTestDistance: depthOff,
              },
            };
            if (wp.label) {
              entitySpec.label = {
                text: String(wp.label),
                font: '600 11px ui-monospace, monospace',
                fillColor: olivCssColor('#D4AF37', 1),
                showBackground: true,
                backgroundColor: olivCssColor('#080C14', 0.86),
                heightReference: clamp,
                eyeOffset: olivEyeOffset(0),
                disableDepthTestDistance: depthOff,
                ...(typeof Cesium.Cartesian2 === 'function'
                  ? { pixelOffset: new Cesium.Cartesian2(0, -18) }
                  : {}),
              };
            }
            viewer.entities.add(entitySpec);
          }
          viewer.scene?.requestRender?.();
          return olivVaultWaypointIds.size;
        },
        getWaypoints() {
          return [...olivWaypointRecords.values()];
        },
        pickWaypointById(waypointId, screenPosition = null) {
          const raw = String(waypointId || '');
          const entityId = raw.startsWith('oliv-waypoint-')
            ? raw
            : 'oliv-waypoint-' + raw;
          const record = olivWaypointRecords.get(entityId);
          return record ? dispatchWaypointPicked(record, screenPosition) : false;
        },
        syncChronosOverlays({ stressCells = [], arcs = [] } = {}) {
          if (!olivBridge.isReady() || !viewer.entities) return 0;
          for (const prevId of olivChronosEntityIds) {
            viewer.entities.removeById?.(prevId);
          }
          olivChronosEntityIds.clear();
          const clamp = Cesium.HeightReference.CLAMP_TO_GROUND;
          const depthOff = Number.POSITIVE_INFINITY;
          const tierColor = (tier) =>
            tier === 'CRITICAL_LAIC'
              ? '#EF4444'
              : tier === 'WARNING'
                ? '#F59E0B'
                : '#00E5FF';
          const list = Array.isArray(stressCells) ? stressCells.slice(0, 40) : [];
          for (const cell of list) {
            if (!cell || !Number.isFinite(cell.lat) || !Number.isFinite(cell.lon)) {
              continue;
            }
            const hex = tierColor(cell.tier);
            const cellId = 'oliv-chronos-cell-' + String(cell.cellKey || \`\${cell.lat}_\${cell.lon}\`);
            const pinId = cellId + '-pin';
            const west = Math.max(-180, cell.lon - 2.5);
            const east = Math.min(180, cell.lon + 2.5);
            const south = Math.max(-89, cell.lat - 2.5);
            const north = Math.min(89, cell.lat + 2.5);
            viewer.entities.removeById?.(cellId);
            viewer.entities.removeById?.(pinId);
            if (typeof Cesium.Rectangle?.fromDegrees === 'function') {
              olivChronosEntityIds.add(cellId);
              viewer.entities.add({
                id: cellId,
                name: \`CSEP-532 \${cell.cellKey || ''} (\${cell.tier || 'WATCH'})\`,
                rectangle: {
                  coordinates: Cesium.Rectangle.fromDegrees(west, south, east, north),
                  material: olivCssColor(hex, cell.tier === 'CRITICAL_LAIC' ? 0.34 : 0.2),
                  outline: true,
                  outlineColor: olivCssColor(hex, 0.92),
                  outlineWidth: cell.tier === 'CRITICAL_LAIC' ? 2.5 : 1.5,
                  heightReference: clamp,
                },
              });
            }
            olivChronosEntityIds.add(pinId);
            viewer.entities.add({
              id: pinId,
              name: String(cell.label || cell.cellKey || 'Stress Cell'),
              position: Cesium.Cartesian3.fromDegrees(cell.lon, cell.lat, 0),
              point: {
                pixelSize: cell.tier === 'CRITICAL_LAIC' ? 11 : 8,
                color: olivCssColor(hex, 1),
                outlineColor: olivCssColor('#080C14', 1),
                outlineWidth: 2,
                heightReference: clamp,
                eyeOffset: olivEyeOffset(-2),
                disableDepthTestDistance: depthOff,
              },
              label: {
                text: String(cell.label || \`\${cell.tier || 'WATCH'} \${cell.cellKey || ''}\`),
                font: '600 10.5px ui-monospace, monospace',
                fillColor: olivCssColor(hex, 1),
                showBackground: true,
                backgroundColor: olivCssColor('#080C14', 0.86),
                heightReference: clamp,
                eyeOffset: olivEyeOffset(-2),
                disableDepthTestDistance: depthOff,
                ...(typeof Cesium.Cartesian2 === 'function'
                  ? { pixelOffset: new Cesium.Cartesian2(0, -16) }
                  : {}),
              },
            });
          }
          const arcList = Array.isArray(arcs) ? arcs.slice(0, 12) : [];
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
          viewer.scene?.requestRender?.();
          return olivChronosEntityIds.size;
        },
        clearChronosOverlays() {
          if (!olivBridge.isReady() || !viewer.entities) return false;
          for (const prevId of olivChronosEntityIds) {
            viewer.entities.removeById?.(prevId);
          }
          olivChronosEntityIds.clear();
          viewer.scene?.requestRender?.();
          return true;
        },
        dispose() {
          for (const prevId of olivChronosEntityIds) {
            viewer.entities?.removeById?.(prevId);
          }
          olivChronosEntityIds.clear();
          try {
            olivPickHandler?.destroy?.();
          } catch {
            /* ignore handler teardown errors */
          }
          olivPickHandler = null;
        },
      };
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
 *  - `src/overlays/worldOverlay.js` + `src/render/cesium/applicationViewer.js`
 *    + `src/layers/cyclones/index.js`: high-altitude (`> 4,500 km`) mobile
 *    label & storm-callout decluttering while preserving explicit selections,
 *    plus `window.__olivRenderBridge` inside `applicationViewer.js`.
 *  - `src/layers/vessels/queries.js`: unlocks `Live Vessels` keyless via Open
 *    Waters AIS (`openwaters.io`) without requiring `AISSTREAM_API_KEY`.
 *  - `src/layers/traffic/state.js` + `src/layers/traffic/flow.js`: reads
 *    synchronous `window.__OLIV_RUNTIME_CONFIG__.hasTomtomKey` so Street
 *    Traffic boots straight into live TomTom mode without cold-boot simulation flash.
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
  }

  if (normalized.endsWith('/src/render/cesium/applicationViewer.js')) {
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
      'const olivBootHasTomtom = Boolean(globalThis.__OLIV_RUNTIME_CONFIG__?.hasTomtomKey);\n          layerState._liveMode = olivBootHasTomtom;\n          layerState._flowStatusUnavailable = !olivBootHasTomtom;\n          if (olivBootHasTomtom) registerDynamicCredit(layerState._viewer, TOMTOM_CREDIT);',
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
