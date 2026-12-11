import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import {
  CARTO_DARK_MATTER_TILE_URL,
  CARTO_VOYAGER_TILE_URL,
  OLIV_MANIFEST,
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

globalThis.__OLIV_DISABLE_AUTOBOOT__ = true;
const {
  SPLASH_WATCHDOG_MS,
  installOlivFetchGuard,
  installSplashWatchdog,
  normalizeAirplanesLivePointToOpenSky,
  rebrandDomTree,
  rewriteVolunteerOsmUrl,
  seedGeminiDefaultProvider,
} = await import('./boot.js');

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));
const readRepo = (rel) => readFileSync(path.join(REPO_ROOT, rel), 'utf8');

test('rebrandHtml transforms real index.html without modifying it on disk', () => {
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
  assert.match(
    transformed,
    /<link rel="manifest" href="\/oliv-manifest\.webmanifest" \/>/,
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

test('rebrandSource transforms Vue views and JS strings while preserving CSS classes', () => {
  const sceneChrome = rebrandSource(
    readRepo('src/ui/views/SceneChromeView.vue'),
    '/repo/src/ui/views/SceneChromeView.vue',
  );
  assert.match(
    sceneChrome,
    /<span id="title-wordmark" translate="no">O\.L\.I\.V\. <span class="title-accent">OMNI<\/span><\/span>/,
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

test('viteOlivPlugin serves rebranded manifest in dev/preview and emits it in build', () => {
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
    }
  }

  const emitted = [];
  plugin.generateBundle.call({ emitFile: (asset) => emitted.push(asset) });
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0].fileName, 'oliv-manifest.webmanifest');
  assert.equal(JSON.parse(emitted[0].source).short_name, 'O.L.I.V.');
});

test('boot.js rewrites runtime OSM URLs, rebrands DOM split spans, and falls back to airplanes.live', async () => {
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

  const normalized = normalizeAirplanesLivePointToOpenSky({
    now: 1733212800000,
    ac: [
      {
        hex: '7C1234',
        flight: 'QFA401 ',
        lat: -34.44,
        lon: 138.51,
        alt_baro: 10000,
        gs: 250,
        track: 180,
        t: 'B738',
        category: 'A3',
      },
    ],
  });
  assert.equal(normalized.states.length, 1);
  assert.equal(normalized.states[0][0], '7c1234');
  assert.equal(normalized.states[0][1], 'QFA401');
  assert.equal(normalized.typeByIcao['7c1234'], 'B738');

  const win = new Window();
  win.document.title = "God's Eye View";
  win.document.body.innerHTML = `
    <span id="title-wordmark" translate="no">GOD'S EYE <span class="title-accent">VIEW</span></span>
    <strong>GEV CHAT</strong>
    <textarea aria-label="Message GEV" placeholder="Ask GEV anything about the map…"></textarea>
    <p>GEV_ALLOWED_HOSTS stays intact</p>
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
    win.document.querySelector('textarea').getAttribute('placeholder'),
    'Ask O.L.I.V. anything about the map…',
  );
  assert.equal(
    win.document.querySelector('p').textContent,
    'GEV_ALLOWED_HOSTS stays intact',
  );

  // Fetch guard: OSM tile rewrite + airplanes.live browser failover
  const requestedUrls = [];
  const fakeWindow = {
    location: { origin: 'https://test-4173.app.github.dev' },
    fetch: async (url) => {
      requestedUrls.push(String(url));
      if (String(url).startsWith('https://a.basemaps.cartocdn.com/')) {
        return new Response('png', { status: 200 });
      }
      if (String(url).includes('/api/flights')) {
        return new Response('{"error":"throttled"}', {
          status: 503,
          headers: { 'X-Oliv-Client-Fallback': 'airplanes.live' },
        });
      }
      if (String(url).startsWith('https://api.airplanes.live/v2/point/')) {
        return Response.json({
          now: 1733212800,
          ac: [{ hex: 'abc001', lat: -34.5, lon: 138.5, alt_baro: 5000 }],
        });
      }
      if (String(url) === '/api/oliv/capabilities') {
        return Response.json({ defaultProvider: 'gemini' });
      }
      return new Response('', { status: 404 });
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

  const flightsRes = await fakeWindow.fetch('/api/flights?lat=-34.44&lon=138.51');
  assert.equal(flightsRes.status, 200);
  assert.equal(flightsRes.headers.get('x-flight-source'), 'airplanes.live');
  const flightsBody = await flightsRes.json();
  assert.equal(flightsBody.states[0][0], 'abc001');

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
      '<!doctype html><title>O.L.I.V. — Omni Live Intelligence View</title><link rel="manifest" href="/oliv-manifest.webmanifest" /><h2>O.L.I.V. <span class="title-accent">OMNI</span></h2>',
    manifestJson: JSON.stringify(OLIV_MANIFEST),
    chunks: {
      'assets/index-123456.js':
        'const brand="O.L.I.V. OMNI"; const tiles="https://a.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png";',
    },
  });
  assert.equal(cleanDist.ok, true, cleanDist.errors.join('; '));

  // Volunteer OSM URL or OpenStreetMapImageryProvider in compiled chunk fails
  const pollutedDist = verifyCompiledDist({
    indexHtml:
      '<!doctype html><title>O.L.I.V.</title><link rel="manifest" href="/oliv-manifest.webmanifest" /><span>OMNI</span>',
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
