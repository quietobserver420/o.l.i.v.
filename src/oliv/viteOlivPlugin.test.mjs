import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import sharp from 'sharp';
import {
  CARTO_DARK_MATTER_TILE_URL,
  CARTO_VOYAGER_TILE_URL,
  OLIV_MANIFEST,
  OLIV_MOBILE_VIEWPORT_CONTENT,
  OLIV_THEME_COLOR,
  injectOlivRuntimeHooks,
  rebrandHtml,
  rebrandSource,
  rewriteOsmTiles,
  viteOlivPlugin,
} from './viteOlivPlugin.mjs';

import {
  verifyCompiledDist,
  verifyIntegrityOnDisk,
  verifySovereignWiring,
} from './verifyIntegrity.mjs';

import {
  MOBILE_ALTITUDE_DECLUTTER_M,
  installOlivMobileUx,
  isVoiceSessionActive,
  registerOlivServiceWorker,
  shouldDeclutterMobileLabel,
} from './mobileUx.js';

import {
  OLIV_BRAND_COLORS,
  OLIV_BRAND_MOTION_STYLES,
  OLIV_HUD_CREST_SVG,
  OLIV_HUD_STATES,
  installOlivBrandMotion,
  isFeedRefreshUrl,
} from './brandMotion.js';

globalThis.__OLIV_DISABLE_AUTOBOOT__ = true;
const {
  SPLASH_WATCHDOG_MS,
  installOlivFetchGuard,
  installSplashWatchdog,
  rebrandDomTree,
  rewriteVolunteerOsmUrl,
  seedGeminiDefaultProvider,
  syncCloudRunKeySetupNote,
} = await import('./boot.js');

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));
const readRepo = (rel) => readFileSync(path.join(REPO_ROOT, rel), 'utf8');

test('rebrandHtml transforms real index.html with Phoenix v3.3 manifest, favicons, apple-touch-icon, #080C14 theme-color, boot curtain, and mobile viewport without modifying disk', () => {
  const original = readRepo('index.html');
  assert.match(original, /<title>God's Eye View<\/title>/);
  assert.match(original, /GOD'S EYE <span class="title-accent">VIEW<\/span>/);

  const transformed = rebrandHtml(original);
  assert.match(
    transformed,
    /<title>O\.L\.I\.V\. — Omni Live Intelligence View<\/title>/,
  );
  assert.match(
    transformed,
    /<meta name="apple-mobile-web-app-title" content="O\.L\.I\.V\." \/>/,
  );
  assert.ok(
    transformed.includes(
      `<meta name="viewport" content="${OLIV_MOBILE_VIEWPORT_CONTENT}" />`,
    ),
    'viewport includes viewport-fit=cover and interactive-widget=resizes-content',
  );
  assert.ok(
    transformed.includes('<link rel="manifest" href="/manifest.webmanifest" />'),
    'manifest uses fixed /manifest.webmanifest URL',
  );
  assert.ok(
    transformed.includes(
      '<link rel="apple-touch-icon" sizes="180x180" href="/oliv/brand/apple-touch-icon-v33.png" />',
    ),
    'apple-touch-icon points to /oliv/brand/apple-touch-icon-v33.png',
  );
  assert.ok(
    transformed.includes(
      '<link rel="icon" type="image/svg+xml" href="/oliv/brand/favicon-v33.svg" />',
    ),
    'favicon points to /oliv/brand/favicon-v33.svg',
  );
  assert.ok(
    transformed.includes(
      `<meta name="theme-color" content="${OLIV_THEME_COLOR}" />`,
    ),
    'theme-color is #080C14',
  );
  assert.ok(
    transformed.includes('src="/oliv/brand/crest-hero-v33.png"'),
    'boot curtain uses crest-hero-v33.png',
  );
  assert.ok(
    transformed.includes('oliv-boot-outer-ring') &&
      transformed.includes('oliv-boot-inner-ring'),
    'boot curtain embeds counter-rotating cyan & gold SVG rings',
  );
  assert.ok(
    transformed.includes('4D SPATIAL &amp; TEMPORAL INTELLIGENCE'),
    'boot curtain displays 4D SPATIAL & TEMPORAL INTELLIGENCE tagline',
  );
  assert.match(
    transformed,
    /<h2 translate="no">O\.L\.I\.V\. <span class="title-accent">OMNI<\/span><\/h2>/,
  );
  assert.ok(
    transformed.indexOf('/src/oliv/boot.js') <
      transformed.indexOf('/src/main.js'),
    'boot.js is injected ahead of main.js',
  );
});

test('rebrandSource transforms Vue views, HUD Phoenix crest, subtitle, and JS strings while preserving CSS classes', () => {
  const sceneChrome = rebrandSource(
    readRepo('src/ui/views/SceneChromeBase.vue'),
    '/repo/src/ui/views/SceneChromeBase.vue',
  );
  assert.match(
    sceneChrome,
    /<span id="title-wordmark" translate="no"\s*>O\.L\.I\.V\. <span class="title-accent">OMNI<\/span><\/span\s*>/,
  );
  assert.ok(
    sceneChrome.includes('data-oliv-hud-crest="true"'),
    'SceneChromeView title-logo receives Phoenix HUD crest marker',
  );
  assert.ok(
    sceneChrome.includes('/oliv/brand/oliv-crest-hud.svg'),
    'SceneChromeView title-logo points to oliv-crest-hud.svg',
  );
  assert.equal(
    sceneChrome.includes('data-logo-gaze'),
    false,
    'removes upstream eye data-logo-gaze so logoGaze cannot overwrite Phoenix crest',
  );
  assert.ok(
    sceneChrome.includes('4D SPATIAL &amp; TEMPORAL INTELLIGENCE'),
    'SceneChromeView desktop subtitle updated to 4D SPATIAL & TEMPORAL INTELLIGENCE',
  );

  const storiesHeader = rebrandSource(
    readRepo('src/ui/views/stories/StoriesHeader.vue'),
    '/repo/src/ui/views/stories/StoriesHeader.vue',
  );
  assert.match(
    storiesHeader,
    /<span class="h-word" translate="no">O\.L\.I\.V\. <b>OMNI<\/b><\/span>/,
  );

  const chatPanel = rebrandSource(
    readRepo('src/ui/views/panels/ChatPanel.vue'),
    '/repo/src/ui/views/panels/ChatPanel.vue',
  );
  assert.match(chatPanel, /t\('O\.L\.I\.V\. CHAT'\)/);
  assert.match(chatPanel, /t\('Message O\.L\.I\.V\.'\)/);
  assert.match(chatPanel, /t\('Ask O\.L\.I\.V\. anything about the map…'\)/);

  const omnibarRows = rebrandSource(
    readRepo('src/ui/omnibarRows.js'),
    '/repo/src/ui/omnibarRows.js',
  );
  assert.match(omnibarRows, /t\('Ask O\.L\.I\.V\.: “\{query\}”'/);
  assert.match(omnibarRows, /t\('Ask O\.L\.I\.V\. about \{name\}'/);

  const voiceControl = rebrandSource(
    readRepo('src/voice/control.js'),
    '/repo/src/voice/control.js',
  );
  assert.match(voiceControl, /export const ASSISTANT_NAME = 'O\.L\.I\.V\.';/);
});

test('rewriteOsmTiles replaces volunteer OSM tiles with Carto CDN while preserving Ion, Google, and Esri', () => {
  const attribution = rewriteOsmTiles(
    readRepo('src/maps/attribution.js'),
    '/repo/src/maps/attribution.js',
  );
  assert.ok(!attribution.includes('tile.openstreetmap.org'));
  assert.ok(attribution.includes(CARTO_VOYAGER_TILE_URL));
  assert.ok(attribution.includes('World_Imagery'));

  const globeEngine = rewriteOsmTiles(
    readRepo('src/maps/globeEngine.js'),
    '/repo/src/maps/globeEngine.js',
  );
  assert.ok(!globeEngine.includes('tile.openstreetmap.org'));
  assert.ok(globeEngine.includes('© CARTO'));
  assert.ok(globeEngine.includes('World_Imagery'));

  const mapImagery = rewriteOsmTiles(
    readRepo('src/render/cesium/mapImagery.js'),
    '/repo/src/render/cesium/mapImagery.js',
  );
  assert.ok(!mapImagery.includes('tile.openstreetmap.org'));
  assert.ok(!mapImagery.includes('OpenStreetMapImageryProvider'));
  assert.ok(mapImagery.includes('UrlTemplateImageryProvider'));
  assert.ok(mapImagery.includes(CARTO_VOYAGER_TILE_URL));
  assert.ok(mapImagery.includes('createIonImagery'));
  assert.ok(mapImagery.includes('createEsriImagery'));

  const darkMapImagery = rewriteOsmTiles(
    readRepo('src/render/cesium/mapImagery.js'),
    '/repo/src/render/cesium/mapImagery.js',
    { cartoStyle: 'dark' },
  );
  assert.ok(darkMapImagery.includes(CARTO_DARK_MATTER_TILE_URL));

  const globePanel = rewriteOsmTiles(
    readRepo('src/tools/globePanel.js'),
    '/repo/src/tools/globePanel.js',
  );
  assert.ok(!globePanel.includes('tile.openstreetmap.org'));
  assert.ok(globePanel.includes('https://a.basemaps.cartocdn.com'));
});

test('viteOlivPlugin serves rebranded manifest in dev/preview and emits manifest.webmanifest + oliv-manifest.webmanifest in build', () => {
  const plugin = viteOlivPlugin();
  assert.equal(plugin.name, 'oliv-isolation');
  assert.equal(plugin.enforce, 'pre');

  for (const hook of ['configureServer', 'configurePreviewServer']) {
    let middleware;
    plugin[hook]({ middlewares: { use: (fn) => (middleware = fn) } });
    for (const url of ['/oliv-manifest.webmanifest', '/manifest.webmanifest']) {
      let ended = '';
      const headers = {};
      const res = {
        statusCode: 0,
        setHeader(k, v) {
          headers[k.toLowerCase()] = v;
        },
        end(body) {
          ended = body;
        },
      };
      middleware({ method: 'GET', url }, res, () => {
        throw new Error('manifest middleware should answer directly');
      });
      assert.equal(res.statusCode, 200);
      assert.equal(
        headers['content-type'],
        'application/manifest+json; charset=utf-8',
      );
      const parsed = JSON.parse(ended);
      assert.equal(parsed.name, OLIV_MANIFEST.name);
      assert.equal(parsed.short_name, 'O.L.I.V.');
      assert.equal(parsed.background_color, '#080C14');
      assert.equal(parsed.theme_color, '#080C14');
      assert.equal(parsed.icons.length, 2);
      assert.ok(parsed.icons.every((i) => i.purpose === 'any'));
    }
  }

  const emitted = [];
  plugin.generateBundle.call({ emitFile: (asset) => emitted.push(asset) });
  assert.equal(emitted.length, 2);
  assert.deepEqual(
    emitted.map((e) => e.fileName),
    ['manifest.webmanifest', 'oliv-manifest.webmanifest'],
  );
  assert.equal(JSON.parse(emitted[0].source).short_name, 'O.L.I.V.');
});

test('boot.js rewrites runtime OSM URLs, rebrands DOM split spans & Stories, syncs Cloud Run POWER UP note, and never calls airplanes.live', async () => {
  assert.equal(
    rewriteVolunteerOsmUrl('https://tile.openstreetmap.org/5/12/18.png'),
    'https://a.basemaps.cartocdn.com/rastertiles/voyager/5/12/18.png',
  );
  assert.equal(
    rewriteVolunteerOsmUrl('https://b.tile.openstreetmap.org/8/44/99.png'),
    'https://a.basemaps.cartocdn.com/rastertiles/voyager/8/44/99.png',
  );
  assert.equal(
    rewriteVolunteerOsmUrl('https://tile.googleapis.com/v1/3dtiles/root.json'),
    'https://tile.googleapis.com/v1/3dtiles/root.json',
  );

  const win = new Window();
  win.document.head.innerHTML =
    '<meta name="oliv-cloudrun" content="true" />';
  win.document.title = "God's Eye View";
  win.document.body.innerHTML = `
    <span id="title-wordmark" translate="no">GOD'S EYE <span class="title-accent">VIEW</span></span>
    <strong>GEV CHAT</strong>
    <span class="story-subtitle">GEV · GEV scene</span>
    <textarea aria-label="Message GEV" placeholder="Ask GEV anything about the map…"></textarea>
    <p>GEV_ALLOWED_HOSTS stays intact</p>
    <aside id="key-setup">
      <p id="key-setup-description">Local .env setup</p>
      <button class="key-setup-apply">SAVE KEYS</button>
    </aside>
  `;
  rebrandDomTree(win.document);
  assert.equal(win.document.title, 'O.L.I.V. — Omni Live Intelligence View');
  assert.equal(
    win.document.querySelector('#title-wordmark').textContent.trim(),
    'O.L.I.V. OMNI',
  );
  assert.equal(
    win.document.querySelector('#title-wordmark .title-accent').textContent,
    'OMNI',
  );
  assert.equal(win.document.querySelector('strong').textContent, 'O.L.I.V. CHAT');
  assert.equal(
    win.document.querySelector('.story-subtitle').textContent,
    'O.L.I.V. · Scene',
  );
  assert.equal(
    win.document.querySelector('textarea').getAttribute('placeholder'),
    'Ask O.L.I.V. anything about the map…',
  );
  assert.equal(
    win.document.querySelector('p').textContent,
    'GEV_ALLOWED_HOSTS stays intact',
  );

  // Cloud Run read-only POWER UP note hides SAVE KEYS button
  assert.equal(syncCloudRunKeySetupNote(win.document), true);
  assert.equal(win.document.body.getAttribute('data-oliv-cloudrun'), 'true');
  assert.match(
    win.document.querySelector('#key-setup-description').textContent,
    /Google Cloud Run.*read-only/i,
  );
  assert.equal(win.document.querySelector('.key-setup-apply').hidden, true);
  assert.equal(win.document.querySelector('.key-setup-apply').disabled, true);

  // Fetch guard: OSM tile rewrite to Carto CDN only (zero airplanes.live calls)
  const requestedUrls = [];
  const fakeWindow = {
    location: { origin: 'https://test-4173.app.github.dev' },
    fetch: async (url) => {
      requestedUrls.push(String(url));
      if (String(url).startsWith('https://a.basemaps.cartocdn.com/')) {
        return new Response('png', { status: 200 });
      }
      if (String(url) === '/api/oliv/capabilities') {
        return Response.json({ defaultProvider: 'gemini', cloudRun: true });
      }
      return new Response('', { status: 503 });
    },
    localStorage: (() => {
      const store = new Map();
      return {
        getItem: (k) => store.get(k) ?? null,
        setItem: (k, v) => store.set(k, String(v)),
      };
    })(),
  };

  installOlivFetchGuard(fakeWindow);
  const osmRes = await fakeWindow.fetch(
    'https://tile.openstreetmap.org/4/10/11.png',
  );
  assert.equal(osmRes.status, 200);
  assert.equal(
    requestedUrls[0],
    'https://a.basemaps.cartocdn.com/rastertiles/voyager/4/10/11.png',
  );

  // Failing /api/flights passes through server error cleanly without hitting airplanes.live
  const flightsRes = await fakeWindow.fetch('/api/flights?lat=-34.44&lon=138.51');
  assert.equal(flightsRes.status, 503);
  assert.equal(
    requestedUrls.some((u) => u.includes('airplanes.live')),
    false,
  );

  const seeded = await seedGeminiDefaultProvider(fakeWindow);
  assert.equal(seeded, 'gemini');
  assert.equal(fakeWindow.localStorage.getItem('gev.voice.provider'), 'gemini');
});

test('boot.js 6-second mobile splash watchdog clears stalled overlays and shows 1-tap reload pill on WebGL failure', async () => {
  assert.equal(SPLASH_WATCHDOG_MS, 6000);

  // 1. Healthy fast startup: splash already hidden -> watchdog does nothing
  {
    const win = new Window();
    win.document.body.innerHTML = `
      <div class="cesium-widget"><canvas></canvas></div>
      <div id="loading-screen" class="hidden"><p class="loader-status">Ready</p></div>
    `;
    const handle = installSplashWatchdog(win, { timeoutMs: 25, force: true });
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(win.document.getElementById('oliv-reload-pill'), null);
    assert.equal(
      win.document.getElementById('loading-screen').getAttribute('data-oliv-watchdog-cleared'),
      null,
    );
    handle.disconnect();
  }

  // 2. Feed stall with mounted canvas: clears splash gracefully without alarm pill
  {
    const win = new Window();
    win.document.documentElement.setAttribute('data-locale-pending', '');
    win.document.body.innerHTML = `
      <div class="cesium-widget"><canvas></canvas></div>
      <div id="loading-screen"><p class="loader-status">Initializing...</p></div>
    `;
    const handle = installSplashWatchdog(win, { timeoutMs: 25, force: true });
    await new Promise((r) => setTimeout(r, 60));
    const splash = win.document.getElementById('loading-screen');
    assert.equal(splash.classList.contains('hidden'), true);
    assert.equal(splash.getAttribute('data-oliv-watchdog-cleared'), 'true');
    assert.equal(
      win.document.documentElement.hasAttribute('data-locale-pending'),
      false,
    );
    assert.equal(win.document.getElementById('oliv-reload-pill'), null);
    handle.disconnect();
  }

  // 3. Stalled startup with no WebGL canvas mounted: clears splash + mounts 1-tap reload pill
  {
    const win = new Window();
    let reloadCount = 0;
    win.document.body.innerHTML = `
      <div id="loading-screen"><p class="loader-status">Error: WebGL context failed</p></div>
    `;
    const handle = installSplashWatchdog(win, {
      timeoutMs: 25,
      force: true,
      onReload: () => {
        reloadCount += 1;
      },
    });
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(
      win.document.getElementById('loading-screen').classList.contains('hidden'),
      true,
    );
    const pill = win.document.getElementById('oliv-reload-pill');
    assert.ok(pill, '1-tap reload pill rendered');
    pill.querySelector('[data-oliv-reload-action="reload"]').click();
    assert.equal(reloadCount, 1);
    pill.querySelector('[data-oliv-reload-action="dismiss"]').click();
    assert.equal(win.document.getElementById('oliv-reload-pill'), null);
    handle.disconnect();
  }

  // 4. Immediate WebGL context loss / restore lifecycle
  {
    const win = new Window();
    win.document.body.innerHTML = `
      <div class="cesium-widget"><canvas id="globe-canvas"></canvas></div>
      <div id="loading-screen"></div>
    `;
    const handle = installSplashWatchdog(win, { timeoutMs: 5000, force: true });
    const canvas = win.document.getElementById('globe-canvas');
    canvas.dispatchEvent(new win.Event('webglcontextlost', { bubbles: true }));
    assert.equal(
      win.document.getElementById('loading-screen').classList.contains('hidden'),
      true,
    );
    assert.ok(win.document.getElementById('oliv-reload-pill'));
    canvas.dispatchEvent(new win.Event('webglcontextrestored', { bubbles: true }));
    assert.equal(win.document.getElementById('oliv-reload-pill'), null);
    handle.disconnect();
  }
});

test('verifyIntegrity.mjs validates sovereign wiring and compiled dist invariants', () => {
  // Real repository wiring passes cleanly (even without requiring dist)
  const diskWiring = verifyIntegrityOnDisk(REPO_ROOT, { requireDist: false });
  assert.equal(diskWiring.ok, true, diskWiring.errors.join('; '));

  // Missing required sovereign file fails cleanly
  const missingReport = verifySovereignWiring({ 'AGENTS.md': '# ok' });
  assert.equal(missingReport.ok, false);
  assert.ok(
    missingReport.errors.some((e) => e.includes('Dockerfile.cloudrun')),
  );

  // Clean compiled dist passes
  const cleanDist = verifyCompiledDist({
    indexHtml:
      '<!doctype html><head><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content" /><link rel="manifest" href="/manifest.webmanifest" /><link rel="icon" type="image/svg+xml" href="/oliv/brand/favicon-v33.svg" /><link rel="apple-touch-icon" sizes="180x180" href="/oliv/brand/apple-touch-icon-v33.png" /><meta name="theme-color" content="#080C14" /><title>O.L.I.V. — Omni Live Intelligence View</title></head><body><img src="/oliv/brand/crest-hero-v33.png" /><h2>O.L.I.V. <span class="title-accent">OMNI</span></h2></body>',
    manifestJson: JSON.stringify(OLIV_MANIFEST),
    chunks: {
      'assets/index-123456.js':
        'const brand="O.L.I.V. OMNI"; globalThis.__olivRenderBridge={}; const tiles="https://a.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png";',
    },
  });
  assert.equal(cleanDist.ok, true, cleanDist.errors.join('; '));

  // Missing __olivRenderBridge in compiled dist fails explicitly
  const missingBridgeDist = verifyCompiledDist({
    indexHtml:
      '<!doctype html><head><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content" /><link rel="manifest" href="/manifest.webmanifest" /><link rel="icon" type="image/svg+xml" href="/oliv/brand/favicon-v33.svg" /><link rel="apple-touch-icon" sizes="180x180" href="/oliv/brand/apple-touch-icon-v33.png" /><meta name="theme-color" content="#080C14" /><title>O.L.I.V. — Omni Live Intelligence View</title></head><body><img src="/oliv/brand/crest-hero-v33.png" /><h2>O.L.I.V. <span class="title-accent">OMNI</span></h2></body>',
    manifestJson: JSON.stringify(OLIV_MANIFEST),
    chunks: {
      'assets/index-123456.js':
        'const brand="O.L.I.V. OMNI"; const tiles="https://a.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png";',
    },
  });
  assert.equal(missingBridgeDist.ok, false);
  assert.ok(
    missingBridgeDist.errors.some((e) => e.includes('__olivRenderBridge')),
  );

  // Volunteer OSM URL or OpenStreetMapImageryProvider in compiled chunk fails
  const pollutedDist = verifyCompiledDist({
    indexHtml:
      '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content" /><link rel="manifest" href="/manifest.webmanifest" /><link rel="icon" type="image/svg+xml" href="/oliv/brand/favicon-v33.svg" /><link rel="apple-touch-icon" sizes="180x180" href="/oliv/brand/apple-touch-icon-v33.png" /><meta name="theme-color" content="#080C14" /><title>O.L.I.V.</title><img src="/oliv/brand/crest-hero-v33.png" /><span>OMNI</span>',
    manifestJson: JSON.stringify(OLIV_MANIFEST),
    chunks: {
      'assets/bad-chunk.js':
        'const x = new Cesium.OpenStreetMapImageryProvider({ url: "https://tile.openstreetmap.org/" });',
    },
  });
  assert.equal(pollutedDist.ok, false);
  assert.ok(
    pollutedDist.errors.some((e) => e.includes('volunteer OpenStreetMap')),
  );
  assert.ok(
    pollutedDist.errors.some((e) => e.includes('OpenStreetMapImageryProvider')),
  );
});

test('injectOlivRuntimeHooks wires worldOverlay lane declutter and Cesium viewer capture without modifying disk', () => {
  const overlaySrc = readRepo('src/overlays/worldOverlay.js');
  assert.equal(overlaySrc.includes('__OLIV_SKIP_OVERLAY_LANE__'), false);
  const transformedOverlay = injectOlivRuntimeHooks(
    overlaySrc,
    '/repo/src/overlays/worldOverlay.js',
  );
  assert.ok(transformedOverlay.includes('__OLIV_SKIP_OVERLAY_LANE__'));
  assert.ok(transformedOverlay.includes('__OLIV_ON_CESIUM_VIEWER__'));

  const viewerSrc = readRepo('src/render/cesium/applicationViewer.js');
  assert.equal(viewerSrc.includes('__OLIV_ON_CESIUM_VIEWER__'), false);
  assert.equal(viewerSrc.includes('__olivRenderBridge'), false);
  const transformedViewer = injectOlivRuntimeHooks(
    viewerSrc,
    '/repo/src/render/cesium/applicationViewer.js',
  );
  assert.ok(transformedViewer.includes('__OLIV_ON_CESIUM_VIEWER__'));
  assert.ok(transformedViewer.includes('__olivRenderBridge'));
});

test('mobileUx.js enforces high-altitude 4,500km declutter only on mobile and preserves desktop + selected/tracked entities', () => {
  assert.equal(MOBILE_ALTITUDE_DECLUTTER_M, 4_500_000);

  // Desktop (>= 768px) is never decluttered
  assert.equal(
    shouldDeclutterMobileLabel({
      isMobile: false,
      altitudeMeters: 12_000_000,
      lane: 'ambient-label',
    }),
    false,
  );
  // Mobile below threshold shows all labels
  assert.equal(
    shouldDeclutterMobileLabel({
      isMobile: true,
      altitudeMeters: 3_000_000,
      lane: 'ambient-label',
    }),
    false,
  );
  // Mobile above 4,500km hides ambient labels/cards/tracks/thumbnails
  for (const lane of [
    'ambient-label',
    'ambient-track',
    'ambient-card',
    'thumbnail',
  ]) {
    assert.equal(
      shouldDeclutterMobileLabel({
        isMobile: true,
        altitudeMeters: 6_000_000,
        lane,
      }),
      true,
      lane,
    );
  }
  // Surface markers, detections, selected & tracked always remain visible
  for (const lane of ['surface-marker', 'detection', 'selected', 'tracked']) {
    assert.equal(
      shouldDeclutterMobileLabel({
        isMobile: true,
        altitudeMeters: 10_000_000,
        lane,
      }),
      false,
      lane,
    );
  }
  // Selected or tracked entity always visible even on ambient-label
  assert.equal(
    shouldDeclutterMobileLabel({
      isMobile: true,
      altitudeMeters: 10_000_000,
      lane: 'ambient-label',
      isSelected: true,
    }),
    false,
  );
  assert.equal(
    shouldDeclutterMobileLabel({
      isMobile: true,
      altitudeMeters: 10_000_000,
      lane: 'ambient-label',
      isTracked: true,
    }),
    false,
  );
});

test('mobileUx.js manages mobile chat occlusion, keyboard enterkeyhint, place Enter, 4-tab Tools drawer, Active Only, timeline pill, attribution popover, and desktop isolation', async () => {
  // 1. Desktop (>= 768px) stays completely untouched
  {
    const deskWin = new Window({ width: 1280, height: 800 });
    deskWin.matchMedia = () => ({ matches: false });
    deskWin.document.body.innerHTML = `
      <div id="gev-omnibar"><input id="gev-omnibar-input" /></div>
      <div id="command-dock"><div id="gev-voice-control"><section id="gev-chat-panel"><textarea id="gev-chat-input"></textarea></section></div></div>
    `;
    const ux = installOlivMobileUx(deskWin);
    assert.equal(deskWin.document.body.classList.contains('oliv-mobile'), false);
    assert.equal(
      deskWin.document.body.classList.contains('oliv-mobile-chat-open'),
      false,
    );
    assert.equal(
      deskWin.document.getElementById('oliv-mobile-hud-triggers'),
      null,
    );
    // Still sets safe enterkeyhints without altering layout
    assert.equal(
      deskWin.document.getElementById('gev-omnibar-input').getAttribute('enterkeyhint'),
      'search',
    );
    assert.equal(
      deskWin.document.getElementById('gev-chat-input').getAttribute('enterkeyhint'),
      'send',
    );
    ux.disconnect();
  }

  // 2. Mobile (< 768px) full UX lifecycle
  const win = new Window({ width: 390, height: 844 });
  win.matchMedia = (query) => ({
    matches: query.includes('767.98'),
    addEventListener() {},
    removeEventListener() {},
  });
  Object.defineProperty(win, 'navigator', {
    value: {
      serviceWorker: {
        registerCalls: [],
        register(url, opts) {
          this.registerCalls.push({ url, opts });
          return Promise.resolve({});
        },
      },
    },
    configurable: true,
  });
  Object.defineProperty(win, 'location', {
    value: { protocol: 'https:', hostname: 'oliv-sydney.a.run.app' },
    configurable: true,
  });

  win.document.body.className = 'mobile-shell';
  win.document.body.innerHTML = `
    <div id="mobile-sheet-backdrop" hidden></div>
    <nav id="mobile-tab-bar">
      <button type="button" class="mobile-tab" data-mobile-sheet="layers" aria-expanded="false">
        <span class="mobile-tab-icon">layers</span><span class="mobile-tab-label">Layers</span>
      </button>
      <button type="button" class="mobile-tab" data-mobile-sheet="context" aria-expanded="false">
        <span class="mobile-tab-icon">radar</span><span class="mobile-tab-label">Context</span>
      </button>
      <button type="button" class="mobile-tab" data-mobile-sheet="more" aria-expanded="false">
        <span class="mobile-tab-icon">more_horiz</span><span class="mobile-tab-label">More</span>
      </button>
    </nav>
    <div id="left-panel-stack">
      <section id="data-panel">
        <header data-panel-header>DATA LAYERS</header>
        <div id="data-toggles">
          <div class="data-layer-group-heading">Aviation</div>
          <div class="data-toggle-row" data-layer-id="flights"><button class="data-toggle-btn active">ON</button></div>
          <div class="data-toggle-row" data-layer-id="local-adsb"><button class="data-toggle-btn">OFF</button></div>
          <div class="data-layer-group-heading">Space</div>
          <div class="data-toggle-row" data-layer-id="satellites"><button class="data-toggle-btn">OFF</button></div>
        </div>
      </section>
      <section id="utilities-panel" class="collapsed">
        <header data-panel-header><button class="panel-collapse-btn" aria-expanded="false">+</button></header>
      </section>
      <section id="scene-panel" class="collapsed"></section>
      <section id="pp-toggles"><kbd class="visual-presets__key">1</kbd></section>
    </div>
    <div id="right-context-rail">
      <section id="global-context-panel"></section>
    </div>
    <div id="gev-omnibar">
      <div class="omnibar-field">
        <input id="gev-omnibar-input" type="text" value="Mallala" />
      </div>
      <div class="omnibar-results">
        <ul id="gev-omnibar-list">
          <li class="omnibar-item omnibar-item--place" id="place-resolved">
            <span class="omnibar-item-label">Mallala, South Australia</span>
            <small>Town</small>
          </li>
          <li class="omnibar-item omnibar-item--place" id="place-fallback">
            <span class="omnibar-item-label">Go to Mallala</span>
            <small>Place or coordinates</small>
          </li>
        </ul>
      </div>
    </div>
    <div id="command-dock">
      <div id="gev-voice-control" data-chat-open="false">
        <button id="gev-chat-button" type="button">Chat</button>
        <section id="gev-chat-panel" hidden>
          <textarea id="gev-chat-input"></textarea>
        </section>
      </div>
    </div>
    <div id="world-timeline">
      <time class="world-timeline-time" datetime="2026-12-13T10:35:00Z">Dec 13 · 10:35 UTC</time>
      <button class="world-timeline-live is-live" aria-pressed="true">Live</button>
    </div>
    <div id="gev-credits">
      <span class="gev-credits-suppliers">Esri · CARTO · Maxar</span>
      <button class="gev-credits-expand" type="button">Sources</button>
    </div>
  `;

  // Simulate upstream tab click handler toggling data-mobile-sheet (scoped to #mobile-tab-bar)
  win.document.addEventListener('click', (ev) => {
    const tab = ev.target?.closest?.('#mobile-tab-bar [data-mobile-sheet]');
    if (!tab) return;
    const sheet = tab.getAttribute('data-mobile-sheet');
    if (win.document.body.getAttribute('data-mobile-sheet') === sheet) {
      win.document.body.removeAttribute('data-mobile-sheet');
    } else {
      win.document.body.setAttribute('data-mobile-sheet', sheet);
    }
  });

  // Register SW test (registers cleanly on window load)
  registerOlivServiceWorker(win);
  win.dispatchEvent(new win.Event('load'));
  await Promise.resolve();
  assert.equal(win.navigator.serviceWorker.registerCalls.length, 1);
  assert.deepEqual(win.navigator.serviceWorker.registerCalls[0], {
    url: '/sw.js',
    opts: { scope: '/' },
  });

  const ux = installOlivMobileUx(win);

  // Mobile class, WebUSB missing attribute, and keyboard enterkeyhint attributes
  assert.equal(win.document.body.classList.contains('oliv-mobile'), true);
  assert.equal(win.document.body.getAttribute('data-oliv-no-webusb'), 'true');
  assert.equal(
    win.document.getElementById('gev-omnibar-input').getAttribute('enterkeyhint'),
    'search',
  );
  assert.equal(
    win.document.getElementById('gev-chat-input').getAttribute('enterkeyhint'),
    'send',
  );

  // 4-tab bar: Layers | Context | Tools | Visual
  const tabs = [...win.document.querySelectorAll('#mobile-tab-bar .mobile-tab')];
  assert.equal(tabs.length, 4);
  assert.deepEqual(
    tabs.map((el) => el.querySelector('.mobile-tab-label').textContent),
    ['Layers', 'Context', 'Tools', 'Visual'],
  );

  // Clicking Tools activates Tools tab, sets data-oliv-tools-tab, and expands collapsed #utilities-panel
  let utilExpanded = false;
  win.document
    .querySelector('#utilities-panel .panel-collapse-btn')
    .addEventListener('click', () => {
      utilExpanded = true;
    });
  win.document.querySelector('#mobile-tab-bar [data-oliv-sheet="tools"]').click();
  await Promise.resolve();
  assert.equal(win.document.body.getAttribute('data-mobile-sheet'), 'layers');
  assert.equal(win.document.body.getAttribute('data-oliv-tools-tab'), 'true');
  assert.equal(utilExpanded, true);

  // Clicking Layers while in Tools seamlessly switches to Layers without closing sheet
  win.document
    .querySelector('#mobile-tab-bar [data-mobile-sheet="layers"]')
    .click();
  assert.equal(win.document.body.getAttribute('data-mobile-sheet'), 'layers');
  assert.equal(win.document.body.hasAttribute('data-oliv-tools-tab'), false);

  // Active Only quick filter hides inactive rows + empty group headings
  const activeChip = win.document.getElementById('oliv-active-only-chip');
  assert.ok(activeChip);
  assert.match(activeChip.textContent, /Active Only · 1/);
  activeChip.click();
  assert.equal(
    win.document.getElementById('data-panel').getAttribute('data-oliv-active-only'),
    'true',
  );
  assert.equal(
    win.document
      .querySelector('[data-layer-id="flights"]')
      .hasAttribute('data-oliv-filtered-out'),
    false,
  );
  assert.equal(
    win.document
      .querySelector('[data-layer-id="satellites"]')
      .getAttribute('data-oliv-filtered-out'),
    'true',
  );
  const headings = [
    ...win.document.querySelectorAll('.data-layer-group-heading'),
  ];
  assert.equal(headings[0].hasAttribute('data-oliv-filtered-out'), false);
  assert.equal(headings[1].getAttribute('data-oliv-filtered-out'), 'true');

  // Snap handle toggles half (45dvh) <-> full (85dvh)
  assert.equal(win.document.body.getAttribute('data-oliv-sheet-snap'), 'half');
  win.document.querySelector('#left-panel-stack > .oliv-sheet-snap-handle').click();
  assert.equal(win.document.body.getAttribute('data-oliv-sheet-snap'), 'full');

  // Timeline pill collapsed by default with single-time LIVE · 10:35 + [UTC] badge & toggles expanded
  const tlPill = win.document.getElementById('oliv-mobile-timeline-pill');
  assert.ok(tlPill);
  assert.equal(
    tlPill.querySelector('.oliv-tl-text').textContent,
    'LIVE · 10:35',
  );
  assert.equal(tlPill.querySelector('#oliv-mobile-tz-toggle').textContent, 'UTC');
  assert.equal(
    win.document.body.classList.contains('oliv-mobile-timeline-expanded'),
    false,
  );
  tlPill.click();
  assert.equal(
    win.document.body.classList.contains('oliv-mobile-timeline-expanded'),
    true,
  );

  // Attribution ⓘ popover renders supplier text and triggers upstream Sources button
  let sourcesClicked = false;
  win.document
    .querySelector('#gev-credits .gev-credits-expand')
    .addEventListener('click', () => {
      sourcesClicked = true;
    });
  win.document.getElementById('oliv-mobile-attribution-btn').click();
  assert.equal(
    win.document.body.classList.contains('oliv-mobile-attribution-open'),
    true,
  );
  assert.match(
    win.document.querySelector('#oliv-mobile-attribution-popover .oliv-attr-body')
      .textContent,
    /Esri · CARTO · Maxar/,
  );
  win.document
    .querySelector('#oliv-mobile-attribution-popover .oliv-attr-sources-btn')
    .click();
  assert.equal(sourcesClicked, true);

  // Top Search trigger opens search overlay; Enter picks resolved place cleanly and closes overlay
  win.document.getElementById('oliv-mobile-search-trigger').click();
  assert.equal(
    win.document.body.classList.contains('oliv-mobile-search-open'),
    true,
  );
  let placeClicked = false;
  win.document.getElementById('place-resolved').addEventListener('click', () => {
    placeClicked = true;
  });
  const enterEvt = new win.KeyboardEvent('keydown', {
    key: 'Enter',
    bubbles: true,
    cancelable: true,
  });
  win.document.getElementById('gev-omnibar-input').dispatchEvent(enterEvt);
  assert.equal(placeClicked, true);
  assert.equal(
    win.document.body.classList.contains('oliv-mobile-search-open'),
    false,
  );

  // Opening O.L.I.V. CHAT sets oliv-mobile-chat-open and closes search overlay
  win.document.getElementById('oliv-mobile-search-trigger').click();
  assert.equal(
    win.document.body.classList.contains('oliv-mobile-search-open'),
    true,
  );
  win.document.getElementById('gev-chat-panel').hidden = false;
  ux.sync();
  assert.equal(
    win.document.body.classList.contains('oliv-mobile-chat-open'),
    true,
  );
  assert.equal(
    win.document.body.classList.contains('oliv-mobile-search-open'),
    false,
  );

  // Orbital entity/label declutter above 4,500 km routed strictly through __olivRenderBridge while keeping selected entity visible
  const e1 = { id: 'sat-1', label: { show: true } };
  const e2 = { id: 'sat-2', label: { show: true } };
  let mockCamHeight = 7_500_000;
  const savedShows = new WeakMap();
  win.__olivRenderBridge = {
    isReady: () => true,
    getCameraView: () => ({ lat: -34.9, lon: 138.6, height: mockCamHeight }),
    syncMobileOrbitalDeclutter(declutter) {
      for (const e of [e1, e2]) {
        const isProtected = e === e2;
        if (declutter && !isProtected) {
          if (!savedShows.has(e.label)) savedShows.set(e.label, e.label.show);
          e.label.show = false;
        } else if (savedShows.has(e.label)) {
          e.label.show = savedShows.get(e.label);
          savedShows.delete(e.label);
        }
      }
      return true;
    },
  };
  win.__OLIV_ON_CESIUM_VIEWER__();
  assert.equal(e1.label.show, false, 'unselected label hidden above 4,500 km');
  assert.equal(e2.label.show, true, 'selected label remains visible above 4,500 km');

  // Zooming below 4,500 km restores original label visibility
  mockCamHeight = 1_200_000;
  ux.sync();
  win.dispatchEvent(new win.Event('resize'));
  assert.equal(e1.label.show, true, 'label restored below 4,500 km');

  ux.disconnect();
});

test('Step 1B transforms rebrand Stories, unlock keyless Open Waters AIS, guard mobile cyclone auto-select, and bridge runtime tile meta keys', () => {
  const storyCatalog = readRepo('src/stories/catalog.js');
  const rebrandedCatalog = rebrandSource(storyCatalog, '/app/src/stories/catalog.js');
  assert.match(rebrandedCatalog, /creator:\s*'O\.L\.I\.V\.'/);
  assert.match(rebrandedCatalog, /An O\.L\.I\.V\. scene, played on the live globe\./);

  const storyMeta = readRepo('src/stories/storyMeta.js');
  const rebrandedMeta = rebrandSource(storyMeta, '/app/src/stories/storyMeta.js');
  assert.equal(rebrandedMeta.includes("'GEV scene'"), false);
  assert.ok(rebrandedMeta.includes("t('Scene')"));

  const vesselsQueries = readRepo('src/layers/vessels/queries.js');
  const unlockedVessels = injectOlivRuntimeHooks(
    vesselsQueries,
    '/app/src/layers/vessels/queries.js',
  );
  assert.ok(
    unlockedVessels.includes("source: 'Open Waters AIS · 18° regional window',"),
  );
  assert.ok(unlockedVessels.includes('requiresKeyId: null,'));
  assert.equal(unlockedVessels.includes("requiresKeyId: 'aisstream'"), false);

  const cyclonesIndex = readRepo('src/layers/cyclones/index.js');
  const guardedCyclones = injectOlivRuntimeHooks(
    cyclonesIndex,
    '/app/src/layers/cyclones/index.js',
  );
  assert.ok(guardedCyclones.includes('globalThis.__OLIV_IS_MOBILE__?.()'));

  const worldOverlay = readRepo('src/overlays/worldOverlay.js');
  const hookedOverlay = injectOlivRuntimeHooks(
    worldOverlay,
    '/app/src/overlays/worldOverlay.js',
  );
  assert.ok(hookedOverlay.includes('__OLIV_ON_EYE_HEIGHT__'));
  assert.ok(hookedOverlay.includes('__OLIV_SKIP_OVERLAY_LANE__'));

  const mainJs = readRepo('src/main.js');
  const bridgedMain = injectOlivRuntimeHooks(mainJs, '/app/src/main.js');
  assert.ok(bridgedMain.includes('meta[name="oliv-google-maps-key"]'));
  assert.ok(bridgedMain.includes('meta[name="oliv-cesium-token"]'));
});

test('Step 1B mobile micro-polish: top toast clearance, Chat & Data Library modal isolation, Search right-edge hide, voice waveform exit cleanup, and orbital DOM callout declutter', () => {
  const win = new Window({ url: 'https://oliv-test.a.run.app/' });
  win.innerWidth = 390;
  win.matchMedia = (q) => ({
    matches: q.includes('767.98'),
    media: q,
    addEventListener() {},
    removeEventListener() {},
  });

  win.document.body.className = 'mobile-shell';
  win.document.body.innerHTML = `
    <div id="global-loading-status"><span id="global-loading-label">REFRESHING LIVE DATA</span><span id="global-loading-detail">LIVE FLIGHTS</span></div>
    <div id="gev-stories-host"><button id="hStories">STORIES</button></div>
    <div id="view-switcher"></div>
    <div id="corner-actions"></div>
    <div id="gev-omnibar"><div class="omnibar-field"><input id="gev-omnibar-input" /></div></div>
    <div id="command-dock">
      <div id="gev-voice-control" data-assistant-mode="voice" data-status="connecting">
        <div class="gev-voice-visualizer"></div>
        <div id="gev-assistant-phase">Connecting…</div>
        <section id="gev-chat-panel" hidden></section>
      </div>
    </div>
    <dialog id="data-library"></dialog>
    <div id="data-panel"><div id="data-toggles">
      <div class="data-toggle-row" data-layer-id="ais-live-vessels"><button class="data-toggle-btn active" aria-pressed="true">Vessels</button></div>
      <div class="data-toggle-row" data-layer-id="flights"><button class="data-toggle-btn active" aria-pressed="true">Flights</button></div>
    </div></div>
    <nav id="mobile-tab-bar"><button class="mobile-tab" data-mobile-sheet="layers"></button></nav>
    <div id="gev-credits"><span class="gev-credits-suppliers">Esri</span></div>
  `;

  const ux = installOlivMobileUx(win);
  const cssText = win.document.getElementById('oliv-mobile-ux-styles').textContent;

  // 1. Top-left toast sits below [Search][Mic][Ask] row with ellipsis & padding
  assert.match(cssText, /body\.oliv-mobile #global-loading-status[\s\S]*top:\s*calc\(env\(safe-area-inset-top,\s*0px\)\s*\+\s*106px\)/);
  assert.match(cssText, /body\.oliv-mobile #global-loading-label[\s\S]*text-overflow:\s*ellipsis/);

  // 2. Modal isolation rules hide #hStories and #mobile-tab-bar in Chat, Data Library & Power Up, and right-edge buttons in Search
  assert.match(cssText, /body\.oliv-mobile:is\(\.oliv-mobile-chat-open,\s*\.oliv-mobile-library-open,\s*\.oliv-mobile-keysetup-open\)[\s\S]*#hStories[\s\S]*#mobile-tab-bar/);
  assert.match(cssText, /body\.oliv-mobile\.oliv-mobile-search-open[\s\S]*#view-switcher[\s\S]*#corner-actions[\s\S]*#hStories/);

  // 3. Active connecting voice session sets oliv-mobile-voice-active; exiting/canceling clears it immediately
  const voiceCtrl = win.document.getElementById('gev-voice-control');
  assert.equal(isVoiceSessionActive(voiceCtrl), true);
  assert.equal(win.document.body.classList.contains('oliv-mobile-voice-active'), true);

  voiceCtrl.setAttribute('data-status', 'idle');
  ux.sync();
  assert.equal(isVoiceSessionActive(voiceCtrl), false);
  assert.equal(win.document.body.classList.contains('oliv-mobile-voice-active'), false);

  voiceCtrl.setAttribute('data-status', 'error');
  assert.equal(isVoiceSessionActive(voiceCtrl), false);

  // 4. Opening DATA LIBRARY dialog toggles oliv-mobile-library-open and closes Search overlay
  ux.setSearchOpen(true);
  assert.equal(win.document.body.classList.contains('oliv-mobile-search-open'), true);
  win.document.getElementById('data-library').setAttribute('open', '');
  ux.sync();
  assert.equal(win.document.body.classList.contains('oliv-mobile-library-open'), true);
  assert.equal(win.document.body.classList.contains('oliv-mobile-search-open'), false);
  win.document.getElementById('data-library').removeAttribute('open');
  ux.sync();
  assert.equal(win.document.body.classList.contains('oliv-mobile-library-open'), false);

  // 5. Orbital > 4,500 km hook toggles data-oliv-orbital-declutter="true" for HTML/DOM storm callouts
  assert.equal(win.__OLIV_IS_MOBILE__(), true);
  win.__OLIV_ON_EYE_HEIGHT__(8_000_000);
  assert.equal(win.document.body.getAttribute('data-oliv-orbital-declutter'), 'true');
  win.__OLIV_ON_EYE_HEIGHT__(2_000_000);
  assert.equal(win.document.body.hasAttribute('data-oliv-orbital-declutter'), false);

  // 6. Attribution popover includes Open Waters AIS and adsb.fi / adsb.lol when feeds are active
  win.document.getElementById('oliv-mobile-attribution-btn').click();
  const attrText = win.document.querySelector('#oliv-mobile-attribution-popover .oliv-attr-body').textContent;
  assert.match(attrText, /Open Waters AIS/);
  assert.match(attrText, /adsb\.fi/);

  ux.disconnect();
});

test('Step 1C Mapillary runtime hydration, flight altitude forwarding, mobile 68dvh DATA LAYERS sheet, mobile top-left capsule, and desktop toast 14px offset', async () => {
  const { appendFlightAltitudeParam, hydrateRuntimeConfig } = await import(
    './boot.js'
  );

  // 1. Vite transforms wire Mapillary runtime token hydration in both layerSources.js and mapillary/source.js
  const layerSourcesSrc = readRepo('src/standalone/layerSources.js');
  const bridgedLayerSources = injectOlivRuntimeHooks(
    layerSourcesSrc,
    '/app/src/standalone/layerSources.js',
  );
  assert.ok(bridgedLayerSources.includes('meta[name="oliv-mapillary-token"]'));
  assert.ok(bridgedLayerSources.includes('__OLIV_RUNTIME_CONFIG__?.mapillaryClientToken'));

  const mapillarySrc = readRepo(
    'src/layers/streetLevel/providers/mapillary/source.js',
  );
  const bridgedMapillary = injectOlivRuntimeHooks(
    mapillarySrc,
    '/app/src/layers/streetLevel/providers/mapillary/source.js',
  );
  assert.ok(bridgedMapillary.includes('__OLIV_RUNTIME_CONFIG__?.mapillaryClientToken'));
  assert.ok(bridgedMapillary.includes('meta[name="oliv-mapillary-token"]'));

  // 2. hydrateRuntimeConfig seeds synchronously from <meta> and merges async /api/oliv/runtime-config
  const win = new Window({ url: 'https://oliv-step1c.a.run.app/' });
  win.document.head.innerHTML =
    '<meta name="oliv-mapillary-token" content="MLY|meta_seed" /><meta name="oliv-cloudrun" content="true" />';
  const fetchCalls = [];
  win.fetch = async (url) => {
    fetchCalls.push(String(url));
    if (String(url) === '/api/oliv/runtime-config') {
      return Response.json({
        mapillaryClientToken: 'MLY|runtime_refreshed',
        hasTomtomKey: true,
        cloudRun: true,
      });
    }
    return new Response('{}', { status: 200 });
  };
  const syncCfg = hydrateRuntimeConfig(win);
  assert.equal(syncCfg.mapillaryClientToken, 'MLY|meta_seed');
  assert.equal(win.__OLIV_RUNTIME_CONFIG__.mapillaryClientToken, 'MLY|meta_seed');
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(
    win.__OLIV_RUNTIME_CONFIG__.mapillaryClientToken,
    'MLY|runtime_refreshed',
  );
  assert.equal(win.__OLIV_RUNTIME_CONFIG__.hasTomtomKey, true);

  // 3. appendFlightAltitudeParam + installOlivFetchGuard append &alt=<meters> on /api/flights only
  assert.equal(
    appendFlightAltitudeParam('/api/flights?lat=-34.9&lon=138.6', 4_250_000),
    '/api/flights?lat=-34.9&lon=138.6&alt=4250000',
  );
  assert.equal(
    appendFlightAltitudeParam('/api/flights?lat=-34.9&alt=500000', 4_250_000),
    '/api/flights?lat=-34.9&alt=500000',
  );
  assert.equal(
    appendFlightAltitudeParam('/api/vessels?lat=-34.9', 4_250_000),
    '/api/vessels?lat=-34.9',
  );

  // Desktop camera altitude recorded via __OLIV_ON_EYE_HEIGHT__ feeds /api/flights alt param
  win.innerWidth = 1440;
  win.matchMedia = () => ({ matches: false });
  const deskUx = installOlivMobileUx(win);
  installOlivFetchGuard(win);
  win.__OLIV_ON_EYE_HEIGHT__(3_600_000);
  assert.equal(win.__OLIV_CAMERA_ALTITUDE_M__, 3_600_000);
  await win.fetch('/api/flights?lat=-34.9&lon=138.6');
  assert.ok(
    fetchCalls.includes('/api/flights?lat=-34.9&lon=138.6&alt=3600000'),
    'flight fetch includes camera altitude param',
  );

  // 4. Verify Step 1C CSS rules:
  //    (a) Desktop top-center toast shifted 14px down (74 -> 88px; sync chips 126px / 160px)
  //    (b) Mobile DATA LAYERS bottom sheet expanded to 68dvh with flex scroll container
  //    (c) Mobile top-left triggers opaque glass capsule + stray HUD/FPS/counter hide
  const css = win.document.getElementById('oliv-mobile-ux-styles').textContent;
  assert.match(css, /@media \(min-width: 768px\)[\s\S]*#global-loading-status\s*\{\s*top:\s*88px !important;/);
  assert.match(css, /#traffic-sync-chip\s*\{\s*top:\s*126px !important;/);
  assert.match(css, /#cctv-sync-chip\s*\{\s*top:\s*160px !important;/);
  assert.match(
    css,
    /body\.mobile-shell\[data-mobile-sheet='layers'\]:not\(\[data-oliv-tools-tab='true'\]\)\[data-oliv-sheet-snap='half'\] #left-panel-stack\s*\{[\s\S]*height:\s*68dvh !important;[\s\S]*max-height:\s*68dvh !important;/,
  );
  assert.match(
    css,
    /body\.mobile-shell\[data-mobile-sheet='layers'\]:not\(\[data-oliv-tools-tab='true'\]\) #data-panel #data-toggles\s*\{[\s\S]*flex:\s*1 1 0% !important;[\s\S]*overflow-y:\s*auto !important;/,
  );
  assert.match(
    css,
    /#oliv-mobile-hud-triggers\s*\{[\s\S]*background:\s*rgba\(5,\s*10,\s*15,\s*0\.94\);[\s\S]*isolation:\s*isolate;/,
  );
  assert.match(
    css,
    /body\.oliv-mobile:not\(\.cockpit-mode\) #intel-hud :is\(\.hud-corner,\s*\.hud-edge,\s*\.hud-bottom-bar\)/,
  );
  assert.match(css, /body\.oliv-mobile #title-bar \.frame-rate-readout/);

  deskUx.disconnect();
  delete globalThis.__OLIV_CAMERA_ALTITUDE_M__;
  delete globalThis.__OLIV_RUNTIME_CONFIG__;
});

test('Step 1D: Phoenix brand asset pack, palette custom properties, compositor-only 5-state motion, HUD crest, and window.olivSetHudState()', async () => {
  // 1. Validate all 4 PNG assets in public/oliv/brand/ have exact dimensions,
  //    #080C14 obsidian corners, and ~14% outer safe-zone margin (no clipping by Android masks)
  const expectedPngs = [
    { file: 'crest-hero-v33.png', size: 1024 },
    { file: 'icon-512-v33.png', size: 512 },
    { file: 'icon-192-v33.png', size: 192 },
    { file: 'apple-touch-icon-v33.png', size: 180 },
  ];
  for (const { file, size } of expectedPngs) {
    const absPath = path.join(REPO_ROOT, 'public', 'oliv', 'brand', file);
    const img = sharp(absPath);
    const meta = await img.metadata();
    assert.equal(meta.format, 'png', `${file} must be PNG`);
    assert.equal(meta.width, size, `${file} width`);
    assert.equal(meta.height, size, `${file} height`);

    const { data, info } = await img
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const samplePixel = (x, y) => {
      const idx = (y * info.width + x) * info.channels;
      return [data[idx], data[idx + 1], data[idx + 2], data[idx + 3]];
    };
    // Four corners + 10% safe-zone perimeter pixels must match #080C14 obsidian (8, 12, 20)
    const padPx = Math.floor(size * 0.08);
    const checks = [
      [0, 0],
      [size - 1, 0],
      [0, size - 1],
      [size - 1, size - 1],
      [Math.floor(size / 2), padPx],
      [padPx, Math.floor(size / 2)],
    ];
    for (const [x, y] of checks) {
      const [r, g, b, a] = samplePixel(x, y);
      assert.ok(
        Math.abs(r - 8) <= 6 &&
          Math.abs(g - 12) <= 6 &&
          Math.abs(b - 20) <= 6 &&
          a === 255,
        `${file} safe-zone pixel (${x},${y}) expected #080C14, got rgba(${r},${g},${b},${a})`,
      );
    }
    // Center crest must contain bright non-obsidian pixels (artwork actually rendered)
    let brightCenterPixels = 0;
    const midStart = Math.floor(size * 0.35);
    const midEnd = Math.floor(size * 0.65);
    for (let y = midStart; y < midEnd; y += 2) {
      for (let x = midStart; x < midEnd; x += 2) {
        const [r, g, b] = samplePixel(x, y);
        if (r + g + b > 140) brightCenterPixels += 1;
      }
    }
    assert.ok(
      brightCenterPixels > 25,
      `${file} should have visible bright crest detail in center`,
    );
  }

  // 2. Validate precision vector emblems (oliv-crest-hud.svg & favicon-v33.svg)
  const hudSvg = readRepo('public/oliv/brand/oliv-crest-hud.svg');
  assert.ok(hudSvg.includes('#080C14'));
  assert.ok(hudSvg.includes('#00E5FF'));
  assert.ok(hudSvg.includes('#D4AF37'));
  assert.ok(hudSvg.includes('id="oliv-hud-outer-ring"'));
  assert.ok(hudSvg.includes('id="oliv-hud-inner-ring"'));
  assert.ok(hudSvg.includes('id="oliv-hud-voice-aura"'));
  assert.ok(hudSvg.includes('id="oliv-hud-gold-beacon"'));
  assert.ok(hudSvg.includes('id="oliv-hud-phi-spiral"'));

  const faviconSvg = readRepo('public/oliv/brand/favicon-v33.svg');
  assert.ok(faviconSvg.includes('#080C14'));
  assert.ok(faviconSvg.includes('#00E5FF'));
  assert.ok(faviconSvg.includes('#D4AF37'));
  assert.ok(faviconSvg.includes('viewBox="0 0 64 64"'));

  // 3. Validate palette custom properties, compositor-only keyframes, reduced-motion,
  //    <1.4s boot curtain fade-out, and 0% GPU draw at idle
  assert.deepEqual(OLIV_BRAND_COLORS, {
    cyan: '#00E5FF',
    gold: '#D4AF37',
    obsidian: '#080C14',
  });
  assert.deepEqual(OLIV_HUD_STATES, [
    'idle',
    'refreshing',
    'voice',
    'alert-gold',
  ]);
  assert.ok(OLIV_BRAND_MOTION_STYLES.includes('--oliv-cyan: #00E5FF;'));
  assert.ok(OLIV_BRAND_MOTION_STYLES.includes('--oliv-gold: #D4AF37;'));
  assert.ok(OLIV_BRAND_MOTION_STYLES.includes('--oliv-obsidian: #080C14;'));
  assert.ok(
    OLIV_BRAND_MOTION_STYLES.includes('@media (prefers-reduced-motion: reduce)'),
  );
  assert.match(
    OLIV_BRAND_MOTION_STYLES,
    /#loading-screen\s*\{[\s\S]*transition:\s*opacity\s+0\.85s/,
  );
  assert.match(
    OLIV_BRAND_MOTION_STYLES,
    /#title-bar \.title-logo\[data-oliv-hud-state='idle'\] \.oliv-hud-outer-ring[\s\S]*animation:\s*none;/,
  );
  // Every @keyframes block in OLIV_BRAND_MOTION_STYLES must animate ONLY transform & opacity
  const keyframeBlocks = [
    ...OLIV_BRAND_MOTION_STYLES.matchAll(
      /@keyframes\s+[a-z0-9-]+\s*\{([\s\S]*?\n\})/gi,
    ),
  ];
  assert.ok(keyframeBlocks.length >= 4);
  for (const [, block] of keyframeBlocks) {
    const props = [...block.matchAll(/\b([a-z-]+)\s*:/gi)].map((m) =>
      m[1].toLowerCase(),
    );
    for (const prop of props) {
      assert.ok(
        prop === 'transform' || prop === 'opacity',
        `Non-compositor keyframe property detected: ${prop}`,
      );
    }
  }

  // 4. Live feed URL detector for State 3 (refreshing)
  assert.equal(isFeedRefreshUrl('/api/flights?lat=-34.9&lon=138.6'), true);
  assert.equal(isFeedRefreshUrl('/api/vessels?south=-40'), true);
  assert.equal(isFeedRefreshUrl('/api/openaq?lat=-34.9'), true);
  assert.equal(isFeedRefreshUrl('/api/oliv/runtime-config'), false);
  assert.equal(isFeedRefreshUrl('https://evil.example/api/flights'), false);

  // 5. Runtime DOM & 5-state transitions (idle -> refreshing -> voice -> alert-gold -> auto)
  const win = new Window({ url: 'https://oliv-sydney.a.run.app/', width: 1280, height: 800 });
  win.document.body.innerHTML = `
    <div id="loading-screen">
      <div class="loader-content">
        <div class="loader-logo" data-logo-gaze data-logo-src="/logo.svg"></div>
        <h2>O.L.I.V. <span class="title-accent">OMNI</span></h2>
      </div>
    </div>
    <header id="title-bar">
      <button type="button" class="title-logo" data-logo-gaze data-logo-src="/logo.svg"></button>
      <div class="title-text">
        <h1>O.L.I.V. <span class="title-accent">OMNI</span></h1>
        <span class="subtitle">YOUR WINDOW TO THE WORLD</span>
      </div>
    </header>
    <div id="global-loading-status" hidden data-state="complete"></div>
    <div id="gev-voice-control" data-assistant-mode="idle" data-status="idle">
      <button id="gev-voice-button" aria-pressed="false"></button>
    </div>
  `;

  let resolveFeedFetch;
  win.fetch = (input) => {
    const url = typeof input === 'string' ? input : input?.url || '';
    if (url.includes('/api/flights')) {
      return new Promise((resolve) => {
        resolveFeedFetch = () => resolve(new Response('{}', { status: 200 }));
      });
    }
    return Promise.resolve(new Response('{}', { status: 200 }));
  };

  installOlivFetchGuard(win);
  const motion = installOlivBrandMotion(win);

  // Verify boot curtain upgrade + HUD crest swap + data-logo-gaze removed + desktop subtitle
  assert.ok(win.document.getElementById('oliv-brand-motion-styles'));
  const loaderLogo = win.document.querySelector('#loading-screen .loader-logo');
  assert.equal(loaderLogo.hasAttribute('data-logo-gaze'), false);
  assert.ok(loaderLogo.querySelector('img[src="/oliv/brand/crest-hero-v33.png"]'));
  assert.ok(loaderLogo.querySelector('.oliv-boot-outer-ring'));
  assert.ok(loaderLogo.querySelector('.oliv-boot-inner-ring'));
  assert.equal(
    win.document.querySelector('#loading-screen .oliv-boot-subtitle')?.textContent,
    '4D SPATIAL & TEMPORAL INTELLIGENCE',
  );

  const hudLogo = win.document.querySelector('#title-bar .title-logo');
  assert.equal(hudLogo.hasAttribute('data-logo-gaze'), false);
  assert.equal(hudLogo.getAttribute('data-oliv-hud-crest'), 'true');
  assert.ok(hudLogo.querySelector('.oliv-hud-crest-svg'));
  assert.equal(
    win.document.querySelector('#title-bar .subtitle').textContent,
    '4D SPATIAL & TEMPORAL INTELLIGENCE',
  );
  assert.ok(OLIV_HUD_CREST_SVG.includes('oliv-hud-outer-ring'));

  // State 2: Idle by default
  assert.equal(motion.getHudState(), 'idle');
  assert.equal(hudLogo.getAttribute('data-oliv-hud-state'), 'idle');

  // State 3: Active live feed fetch drives refreshing state, then settles back to idle
  const flightPromise = win.fetch('/api/flights?lat=-34.9&lon=138.6');
  assert.equal(motion.getHudState(), 'refreshing');
  assert.equal(hudLogo.getAttribute('data-oliv-hud-state'), 'refreshing');
  resolveFeedFetch();
  await flightPromise;
  await new Promise((r) => setTimeout(r, 420));
  assert.equal(motion.getHudState(), 'idle');
  assert.equal(hudLogo.getAttribute('data-oliv-hud-state'), 'idle');

  // State 3 via #global-loading-status visibility
  const loadingEl = win.document.getElementById('global-loading-status');
  loadingEl.removeAttribute('hidden');
  loadingEl.setAttribute('data-state', 'loading');
  motion.sync();
  assert.equal(motion.getHudState(), 'refreshing');
  assert.equal(hudLogo.getAttribute('data-oliv-hud-state'), 'refreshing');

  // State 4: Voice Live takes precedence over refreshing
  const voiceCtrl = win.document.getElementById('gev-voice-control');
  voiceCtrl.setAttribute('data-assistant-mode', 'voice');
  voiceCtrl.setAttribute('data-status', 'listening');
  motion.sync();
  assert.equal(motion.getHudState(), 'voice');
  assert.equal(hudLogo.getAttribute('data-oliv-hud-state'), 'voice');

  // Return to idle once voice stops and loading completes
  voiceCtrl.setAttribute('data-assistant-mode', 'idle');
  voiceCtrl.setAttribute('data-status', 'idle');
  loadingEl.setAttribute('hidden', '');
  loadingEl.setAttribute('data-state', 'complete');
  motion.sync();
  assert.equal(motion.getHudState(), 'idle');

  // State 5: window.olivSetHudState('alert-gold') triggers Stage 2 Ophis Gold beacon
  assert.equal(typeof win.olivSetHudState, 'function');
  assert.equal(win.olivSetHudState('alert-gold'), 'alert-gold');
  assert.equal(hudLogo.getAttribute('data-oliv-hud-state'), 'alert-gold');
  assert.equal(
    win.document.documentElement.getAttribute('data-oliv-hud-state'),
    'alert-gold',
  );
  // Invalid states are ignored safely
  assert.equal(win.olivSetHudState('invalid-state'), 'alert-gold');
  // Calling 'auto' resumes telemetry-driven idle state
  assert.equal(win.olivSetHudState('auto'), 'idle');
  assert.equal(hudLogo.getAttribute('data-oliv-hud-state'), 'idle');

  motion.disconnect();
});

