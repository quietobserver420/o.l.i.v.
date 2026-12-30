/**
 * Stage 3.0.1-RC1 — Mobile UX, Seed Hydration, Full Takeoff/Departure Trails,
 * Hidable Clustered Field Pins, 3-State Free-Explore GPS & Dormant Hypothesis
 * Vault Sandbox Dry-Run Suite (`server/oliv/stage301PolishSandboxDryRun.test.mjs`).
 *
 * IMPORTANT: Run `npm run build` as a CLI step prior to executing this test.
 * Never invokes `npm run build` inside `*.test.mjs`.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';

import { createCloudRunServer } from './cloudrunServer.mjs';
import {
  isAllowedOlivRepoPath,
  shouldSkipMissingDistInCi,
} from './ciDistGuard.mjs';
import {
  TRACK_CACHE_MAX_BYTES,
  TRACK_CACHE_MAX_ENTRIES,
  TRACK_CACHE_TTL_MS,
  createBoundedTrackCache,
  createCraftTracksMiddleware,
  mergeChronologicalTrackPoints,
} from './craftTracks.mjs';
import { resolveCsepTectonicRegion } from './ophis/csepTectonicRegions.mjs';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const OPHIS_DATA_DIR = path.join(REPO_ROOT, 'server/oliv/ophis/data');

function findChromeExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    process.env.PUPPETEER_EXECUTABLE_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  return undefined;
}

const CHROME_EXECUTABLE_PATH = findChromeExecutable();
const PREWARMED_BROWSER_PROMISE = CHROME_EXECUTABLE_PATH
  ? puppeteer.launch({
      executablePath: CHROME_EXECUTABLE_PATH,
      headless: true,
      defaultViewport: {
        width: 390,
        height: 844,
        deviceScaleFactor: 1,
        isMobile: true,
        hasTouch: true,
      },
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-extensions',
        '--disable-background-networking',
        '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding',
        '--disable-sync',
        '--disable-default-apps',
        '--no-first-run',
        '--mute-audio',
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--disable-gl-drawing-for-tests',
      ],
    })
  : null;

after(async () => {
  if (PREWARMED_BROWSER_PROMISE) {
    try {
      const browser = await PREWARMED_BROWSER_PROMISE;
      await browser.close();
    } catch {
      /* ignore teardown errors */
    }
  }
});

function rectsOverlap(a, b, pad = 0) {
  if (!a || !b) return false;
  if (a.width <= 0 || a.height <= 0 || b.width <= 0 || b.height <= 0) {
    return false;
  }
  return !(
    a.right <= b.left + pad ||
    a.left >= b.right - pad ||
    a.bottom <= b.top + pad ||
    a.top >= b.bottom - pad
  );
}

/* ============================================================================
 * 1. ZERO UPSTREAM DIFFS, SEED BUDGET (< 600 KB) & 532 NAMED TECTONIC REGIONS
 * ============================================================================ */

test('Stage 3.0.1 Gate 1: Zero tracked upstream diffs, combined stateless seeds < 600 KB, and 532 deterministic Tectonic Region Names', () => {
  const diffRaw = execFileSync('git', ['diff', '--name-only'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  }).trim();
  const modifiedFiles = diffRaw ? diffRaw.split('\n').filter(Boolean) : [];
  for (const rel of modifiedFiles) {
    const allowed =
      isAllowedOlivRepoPath(rel) ||
      rel === 'AGENTS.md';
    assert.equal(
      allowed,
      true,
      `Zero-Touch Upstream Isolation violated by tracked file: ${rel}`,
    );
  }

  const seedFiles = [
    'stage24_sealed_production_manifest.json',
    'csep532_live_seed.json',
    'sports_team_state_seed.json',
    'csep532_infra_index.json',
  ];
  let combinedBytes = 0;
  for (const name of seedFiles) {
    const full = path.join(OPHIS_DATA_DIR, name);
    assert.equal(existsSync(full), true, `Missing seed file: ${name}`);
    combinedBytes += statSync(full).size;
  }
  assert.ok(
    combinedBytes < 600 * 1024,
    `Combined 4 stateless seeds must be < 600 KB (got ${(combinedBytes / 1024).toFixed(2)} KB)`,
  );

  // Verify all 532 active CSEP cells map deterministically to named regions
  const csepSeed = JSON.parse(
    readFileSync(path.join(OPHIS_DATA_DIR, 'csep532_live_seed.json'), 'utf8'),
  );
  const seedCells = csepSeed.seismic?.cells || [];
  assert.equal(seedCells.length, 532);
  const uniqueRegions = new Set();
  for (const row of seedCells) {
    const [cellKey, lat, lon] = row;
    const region = resolveCsepTectonicRegion(lat, lon);
    assert.equal(typeof region, 'string');
    assert.ok(region.length >= 4, `Empty region for cell ${cellKey}`);
    uniqueRegions.add(region);
  }
  assert.ok(
    uniqueRegions.size >= 30,
    `Expected >= 30 distinct tectonic regions across 532 cells (got ${uniqueRegions.size})`,
  );

  // Verify buffered infra index has non-zero submarine cable + coastal-buffered counts
  const infra = JSON.parse(
    readFileSync(path.join(OPHIS_DATA_DIR, 'csep532_infra_index.json'), 'utf8'),
  );
  assert.equal(infra.zoneLabel, 'Cell + Coastal Zone');
  assert.equal(infra.bufferDeg, 1.5);
  assert.ok(infra.cellsWithInfrastructure >= 250);
  assert.ok(infra.sourceTotals.submarineCables > 0);
  assert.ok(infra.sourceTotals.dataCenters > 0);
  assert.ok(infra.sourceTotals.militarySites > 0);
});

/* ============================================================================
 * 2. BOUNDED CRAFT TRACKS UNIT & FALLBACK CHAIN (<= 256 ENTRIES / <= 12 MB)
 * ============================================================================ */

test('Stage 3.0.1 Gate 2: Craft track bounded LRU cache (<=256 entries / <=12MB / 15-min TTL) and Tier 1/2/3 merge chain', async () => {
  let fakeNow = 1_760_000_000_000;
  const cache = createBoundedTrackCache({
    maxEntries: TRACK_CACHE_MAX_ENTRIES,
    maxBytes: TRACK_CACHE_MAX_BYTES,
    ttlMs: TRACK_CACHE_TTL_MS,
    now: () => fakeNow,
  });
  for (let i = 0; i < 310; i += 1) {
    cache.set(`aircraft:${i.toString(16).padStart(6, '0')}`, {
      points: [{ t: 1_760_000_000 + i, lat: -34.9, lon: 138.6 }],
    });
  }
  const stats = cache.stats();
  assert.ok(
    stats.entries <= 256,
    `LRU entries must stay <= 256 (got ${stats.entries})`,
  );
  assert.ok(
    stats.bytes <= 12 * 1024 * 1024,
    `LRU bytes must stay <= 12 MB (got ${stats.bytes})`,
  );
  // Advance past 15-min TTL -> entries expire cleanly
  fakeNow += TRACK_CACHE_TTL_MS + 1000;
  assert.equal(cache.stats().entries, 0);

  // Chronological deduped merge across Tier 1 + Tier 2 + Tier 3
  const merged = mergeChronologicalTrackPoints([
    [
      { t: 1_760_000_000, lat: -34.945, lon: 138.53, altMeters: 50, source: 'opensky' },
      { t: 1_760_000_120, lat: -34.81, lon: 138.62, altMeters: 3200, source: 'opensky' },
    ],
    [
      { t: 1_760_000_121, lat: -34.8101, lon: 138.6201, altMeters: 3200, source: 'rolling_cache' },
      { t: 1_760_000_240, lat: -34.55, lon: 138.85, altMeters: 8400, source: 'adsb_fi' },
    ],
    [
      { t: 1_760_000_360, lat: -34.2, lon: 139.15, altMeters: 10500, source: 'client_live' },
    ],
  ]);
  assert.equal(merged.length, 4, 'Near-duplicate timestamps/coords must deduplicate');
  assert.ok(merged[0].t < merged[1].t && merged[1].t < merged[2].t && merged[2].t < merged[3].t);

  // Direct middleware unit test for Tier 1 OpenSky OAuth2 + Tier 2 adsb.fi failover + Vessel Open Waters REST
  const fetchLog = [];
  const mw = createCraftTracksMiddleware({
    env: () => ({
      OPENSKY_CLIENT_ID: 'client-id-demo',
      OPENSKY_CLIENT_SECRET: 'client-secret-demo',
      OPENWATERS_API_KEY: 'ow-key-demo',
    }),
    resolveOpenSkyToken: async () => 'mock-oauth-token',
    getFlightRollingTrack: (icao) =>
      icao === '7c6b02'
        ? [{ t: 1_760_000_050, lat: -34.9, lon: 138.6, altMeters: 1200 }]
        : [],
    getVesselRollingTrack: (mmsi) =>
      mmsi === '503123456'
        ? [{ t: 1_760_000_010, lat: -34.78, lon: 138.48 }]
        : [],
    fetchImpl: async (url) => {
      const u = String(url);
      fetchLog.push(u);
      if (u.includes('opensky-network.org/api/tracks/all?icao24=7c6b01')) {
        return new Response(
          JSON.stringify({
            icao24: '7c6b01',
            callsign: 'QFA682',
            path: [
              [1_760_000_000, -34.945, 138.53, 20, 45, true],
              [1_760_000_180, -34.65, 138.75, 4500, 52, false],
              [1_760_000_360, -34.25, 139.12, 9600, 55, false],
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (u.includes('opensky-network.org/api/tracks/all?icao24=7c6b02')) {
        return new Response('Not found', { status: 404 });
      }
      if (u.includes('opendata.adsb.fi/api/v3/icao/7c6b02')) {
        return new Response(
          JSON.stringify({
            now: 1_760_000_200,
            ac: [{ hex: '7c6b02', flight: 'VOZ215', lat: -34.75, lon: 138.71, alt_baro: 18000, track: 90 }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (u.includes('ais.openwaters.io/v1/vessels/503123456/track')) {
        return new Response(
          JSON.stringify({
            vessel: { name: 'MV SOUTHERN CROSS', destination: 'PORT ADELAIDE' },
            samples: [
              { t: 1_760_000_000, lat: -35.05, lon: 138.22 },
              { t: 1_760_000_300, lat: -34.82, lon: 138.47 },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 404 });
    },
  });

  const invoke = async (reqUrl) => {
    let body = '';
    const headers = {};
    const res = {
      statusCode: 200,
      setHeader(k, v) {
        headers[k.toLowerCase()] = v;
      },
      end(chunk) {
        if (chunk) body += String(chunk);
        this.writableEnded = true;
      },
    };
    await mw(
      { method: 'GET', url: reqUrl, headers: { host: '127.0.0.1' } },
      res,
      () => {},
    );
    return { status: res.statusCode, json: JSON.parse(body) };
  };

  // Tier 1 OpenSky OAuth2 success
  const t1 = await invoke('/aircraft?icao24=7C6B01');
  assert.equal(t1.status, 200);
  assert.equal(t1.json.callsign, 'QFA682');
  assert.equal(t1.json.source, 'opensky_oauth2_tracks');
  assert.equal(t1.json.points.length, 3);

  // Tier 2 failover to adsb.fi + rolling cache merge
  const t2 = await invoke('/aircraft?icao24=7c6b02');
  assert.equal(t2.status, 200);
  assert.equal(t2.json.callsign, 'VOZ215');
  assert.ok(t2.json.tiersUsed.includes('adsb_fi'));
  assert.ok(t2.json.tiersUsed.includes('server_rolling_cache'));
  assert.equal(t2.json.points.length, 2);

  // Vessel Tier 1 Open Waters REST + rolling AIS cache merge
  const v1 = await invoke('/vessel?mmsi=503123456');
  assert.equal(v1.status, 200);
  assert.equal(v1.json.vesselName, 'MV SOUTHERN CROSS');
  assert.equal(v1.json.points.length, 3);
  assert.ok(v1.json.tiersUsed.includes('openwaters_rest_keyed'));
  assert.ok(v1.json.tiersUsed.includes('server_rolling_ais_cache'));
});

/* ============================================================================
 * 3. FULL CLOUD RUN SANDBOX & HEADLESS CHROME E2E DRY-RUN (390x844 & 1440x900)
 * ============================================================================ */

test('Stage 3.0.1 Gate 3–5: Production Cloud Run + Headless Chrome 390x844 & 1440x900 full polish dry-run', async (t) => {
  if (shouldSkipMissingDistInCi(DIST_DIR)) {
    t.skip('Skipping compiled dist/index.html E2E in GitHub Actions unit-only shard');
    return;
  }
  assert.equal(
    existsSync(path.join(DIST_DIR, 'index.html')),
    true,
    'Pre-built dist/index.html is required. Run `npm run build` first.',
  );
  if (!CHROME_EXECUTABLE_PATH) {
    t.skip('Headless Chrome executable not found on host');
    return;
  }

  const accessKey = 'oliv-stage301-dryrun-key-999';
  const runtimeEnv = {
    NODE_ENV: 'production',
    OLIV_STATELESS_NO_CACHE: '1',
    OLIV_ACCESS_KEY: accessKey,
    OPENSKY_CLIENT_ID: 'demo-opensky-id',
    OPENSKY_CLIENT_SECRET: 'demo-opensky-secret',
    OPENWATERS_API_KEY: 'demo-openwaters-key',
    GEMINI_API_KEY: 'demo-gemini-key',
    FIRMS_MAP_KEY: 'demo-firms-key',
  };

  const mockFetch = async (url) => {
    const u = String(url);
    if (u.includes('auth.opensky-network.org')) {
      return new Response(
        JSON.stringify({ access_token: 'mock-os-token', expires_in: 1800 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (u.includes('opensky-network.org/api/tracks/all')) {
      return new Response(
        JSON.stringify({
          icao24: '7c6b01',
          callsign: 'QFA682',
          path: [
            [1_760_000_000, -34.945, 138.53, 25, 42, true],
            [1_760_000_300, -34.55, 138.88, 6200, 48, false],
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (u.includes('ais.openwaters.io/v1/vessels/503123456')) {
      return new Response(
        JSON.stringify({
          vessel: { name: 'MV ADELAIDE STAR', destination: 'PORT ADELAIDE' },
          samples: [
            { t: 1_760_000_000, lat: -35.02, lon: 138.25 },
            { t: 1_760_000_300, lat: -34.81, lon: 138.48 },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (u.includes('api.squiggle.com.au')) {
      return new Response(JSON.stringify({ games: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const server = createCloudRunServer({
    distDir: DIST_DIR,
    env: () => runtimeEnv,
    fetchImpl: mockFetch,
    includeProviders: true,
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  t.after(() => new Promise((resolve) => server.close(() => resolve())));

  // Unauthenticated 401 gate checks on new endpoints
  for (const p of [
    '/api/oliv/chronos/health',
    '/api/oliv/tracks/aircraft?icao24=7c6b01',
    '/api/oliv/tracks/vessel?mmsi=503123456',
  ]) {
    const r = await fetch(`${baseUrl}${p}`);
    assert.equal(r.status, 401, `Unauthenticated ${p} must return 401`);
  }

  // Authenticate via POST /oliv-auth
  const loginRes = await fetch(`${baseUrl}/oliv-auth`, {
    method: 'POST',
    headers: {
      Origin: baseUrl,
      Referer: `${baseUrl}/`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: `passcode=${encodeURIComponent(accessKey)}&next=/`,
    redirect: 'manual',
  });
  assert.equal(loginRes.status, 303);
  const rawCookie = loginRes.headers.get('set-cookie');
  const cookiePair = rawCookie.split(';')[0];
  const authedHeaders = {
    Cookie: cookiePair,
    Origin: baseUrl,
    Referer: `${baseUrl}/`,
    Accept: 'application/json',
  };

  // Verify /api/oliv/chronos/health exposes boolean flags ONLY (zero secret values!)
  const healthRes = await fetch(`${baseUrl}/api/oliv/chronos/health`, {
    headers: authedHeaders,
  });
  assert.equal(healthRes.status, 200);
  const healthText = await healthRes.text();
  assert.equal(healthText.includes('demo-opensky-secret'), false);
  assert.equal(healthText.includes('demo-openwaters-key'), false);
  assert.equal(healthText.includes('demo-gemini-key'), false);
  const healthJson = JSON.parse(healthText);
  assert.equal(healthJson.providerKeysConfigured.openSkyOAuth, true);
  assert.equal(healthJson.providerKeysConfigured.openWatersApiKey, true);
  assert.equal(healthJson.providerKeysConfigured.geminiApiKey, true);
  for (const v of Object.values(healthJson.providerKeysConfigured)) {
    assert.equal(typeof v, 'boolean');
  }

  // Verify /api/oliv/chronos/manifest returns both dormantVault and backward-compatible necropolis
  const manifestRes = await fetch(`${baseUrl}/api/oliv/chronos/manifest`, {
    headers: authedHeaders,
  });
  assert.equal(manifestRes.status, 200);
  const manifestJson = await manifestRes.json();
  assert.ok(Array.isArray(manifestJson.dormantVault) && manifestJson.dormantVault.length >= 6);
  assert.ok(Array.isArray(manifestJson.necropolis) && manifestJson.necropolis.length === manifestJson.dormantVault.length);
  assert.ok(manifestJson.dormantVault.every((d) => typeof d.candidateCofactor === 'string' && d.candidateCofactor.length > 10));

  // Verify /api/oliv/chronos/live-radar returns numeric bValue/etasScore, regionName, and non-zero active infra
  const radarRes = await fetch(`${baseUrl}/api/oliv/chronos/live-radar`, {
    headers: authedHeaders,
  });
  assert.equal(radarRes.status, 200);
  const radarJson = await radarRes.json();
  assert.ok(radarJson.seismic.topAlerts.length > 0);
  for (const alert of radarJson.seismic.topAlerts) {
    assert.equal(Number.isFinite(alert.bValue), true);
    assert.equal(Number.isFinite(alert.etasScore), true);
    assert.ok(typeof alert.regionName === 'string' && alert.regionName.length > 2);
  }
  const activeInfra = radarJson.seismic.infrastructureSummary.activeAlertCellsInfra;
  assert.ok(activeInfra.total > 0, 'Active cells must show non-zero buffered global infra');
  assert.ok(activeInfra.cables > 0, 'Active cells must intersect submarine cables');

  // Verify authenticated /api/oliv/tracks/aircraft & /vessel endpoints
  const trackAirRes = await fetch(`${baseUrl}/api/oliv/tracks/aircraft?icao24=7c6b01`, {
    headers: authedHeaders,
  });
  assert.equal(trackAirRes.status, 200);
  const trackAirJson = await trackAirRes.json();
  assert.ok(trackAirJson.points.length >= 2);

  const trackVesRes = await fetch(`${baseUrl}/api/oliv/tracks/vessel?mmsi=503123456`, {
    headers: authedHeaders,
  });
  assert.equal(trackVesRes.status, 200);
  const trackVesJson = await trackVesRes.json();
  assert.ok(trackVesJson.points.length >= 2);

  // Boot real headless Google Chrome at 390x844
  const browser = await PREWARMED_BROWSER_PROMISE;
  const page = (await browser.pages())[0] || (await browser.newPage());
  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(String(err?.message || err)));

  const cdp = await page.createCDPSession();
  await cdp.send('Fetch.enable', { patterns: [{ urlPattern: 'https://*' }] });
  cdp.on('Fetch.requestPaused', async ({ requestId, request }) => {
    const u = String(request?.url || '');
    const isCss = u.includes('fonts.googleapis.com') || u.endsWith('.css');
    const isMedia = /\.(png|jpg|jpeg|webp|svg|ico)(\?|$)/i.test(u) || u.includes('tile');
    try {
      await cdp.send('Fetch.fulfillRequest', {
        requestId,
        responseCode: isMedia ? 204 : 200,
        responseHeaders: [
          { name: 'Access-Control-Allow-Origin', value: '*' },
          { name: 'Content-Type', value: isCss ? 'text/css' : 'application/json' },
        ],
        body: isMedia ? '' : Buffer.from(isCss ? '' : '{}', 'utf8').toString('base64'),
      });
    } catch {
      /* ignore teardown races */
    }
  });

  await page.evaluateOnNewDocument(() => {
    const quietViewer = (v) => {
      if (!v) return;
      try {
        if (v.scene) {
          v.scene.requestRenderMode = true;
          v.scene.maximumRenderTimeChange = Infinity;
        }
        if (v.clock) v.clock.shouldAnimate = false;
        if ('useDefaultRenderLoop' in v) v.useDefaultRenderLoop = false;
      } catch {
        /* ignore */
      }
    };
    window.__OLIV_ON_CESIUM_VIEWER__ = (viewer) => {
      quietViewer(viewer);
      setTimeout(() => quietViewer(viewer), 0);
    };
    window.addEventListener('oliv:render-bridge-ready', () => {
      quietViewer(window.__OLIV_ACTIVE_VIEWER__);
    });
  });

  const [cookieName, cookieVal] = cookiePair.split('=');
  await page.setCookie({
    name: cookieName,
    value: cookieVal,
    url: baseUrl,
    httpOnly: true,
    sameSite: 'Lax',
  });

  const navRes = await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
  assert.equal(navRes?.status(), 200);
  await page.waitForFunction(
    () =>
      Boolean(
        window.olivChronosStudio &&
          window.olivVault &&
          window.olivPinsManager &&
          window.olivCraftTrails &&
          document.getElementById('oliv-my-location-btn') &&
          document.getElementById('oliv-crest-menu-trigger'),
      ),
    { polling: 50, timeout: 10_000 },
  );
  await page.evaluate(() => {
    const ls = document.getElementById('loading-screen');
    if (ls) {
      ls.classList.add('hidden');
      ls.style.display = 'none';
    }
    const welcome = document.getElementById('welcome-screen');
    if (welcome) welcome.style.display = 'none';
  });

  // Closed-boot 390x844 HUD non-overlap check
  const mobileBootRects = await page.evaluate(() => {
    const grab = (sel) => {
      const n = document.querySelector(sel);
      if (!n) return null;
      const st = getComputedStyle(n);
      if (st.display === 'none' || st.visibility === 'hidden') return null;
      const r = n.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    };
    return {
      studioHidden: !document.getElementById('oliv-chronos-studio') || document.getElementById('oliv-chronos-studio').hidden,
      titleLogo: grab('#title-bar .title-logo'),
      crestTrigger: grab('#oliv-crest-menu-trigger'),
      gpsBtn: grab('#oliv-my-location-btn'),
      livePill: grab('#oliv-mobile-timeline-pill'),
      tabBar: grab('#mobile-tab-bar'),
    };
  });
  assert.equal(mobileBootRects.studioHidden, true);
  assert.equal(rectsOverlap(mobileBootRects.gpsBtn, mobileBootRects.livePill), false);
  assert.equal(rectsOverlap(mobileBootRects.gpsBtn, mobileBootRects.tabBar), false);
  assert.ok(mobileBootRects.gpsBtn.width >= 30 && mobileBootRects.gpsBtn.width <= 38);

  // Open Studio at 390x844 and verify sticky header seal, status badge, dynamic future Match Date,
  // scrollWidth <= clientWidth across all 4 tabs, Tab 3 hydration, 1-tap Scriptorium locks,
  // Multi-Engine Leaderboard, Dormant Vault, and enriched v3.0.1 export payload
  const studioAudit = await page.evaluate(async () => {
    await window.olivChronosStudio.open('ophis');
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const waitForEl = async (selector, timeoutMs = 4000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const el = document.querySelector(selector);
        if (el) return el;
        await wait(25);
      }
      return document.querySelector(selector);
    };
    await waitForEl('#oliv-chronos-sticky-top');

    const stickyEl = document.getElementById('oliv-chronos-sticky-top');
    const stickyStyle = getComputedStyle(stickyEl);
    const statusBadge = document.getElementById('oliv-chronos-status-badge')?.textContent;
    const bodyEl = document.querySelector('#oliv-chronos-studio .ocs-body');

    const overflowByTab = {};
    const checkOverflow = (name) => {
      const dialog = document.querySelector('#oliv-chronos-studio .ocs-dialog');
      overflowByTab[name] = {
        bodyScrollW: bodyEl.scrollWidth,
        bodyClientW: bodyEl.clientWidth,
        dialogScrollW: dialog.scrollWidth,
        dialogClientW: dialog.clientWidth,
      };
    };

    // Tab 1: run Z-Inversion + 1-tap Lock to Scriptorium
    (await waitForEl('#oliv-chronos-run-zinversion')).click();
    const lockZinvBtn = await waitForEl('#oliv-oph-lock-zinv');
    checkOverflow('ophis');
    const tab1HelperCount = document.querySelectorAll('#oliv-chronos-panel-ophis .ocs-helper').length;
    lockZinvBtn.click();
    await wait(60);

    // Tab 2: verify dynamic future Match Date, full-width mobile selects, scan + 1-tap Lock
    window.olivChronosStudio.switchTab('sports');
    await waitForEl('#oliv-sports-date');
    const matchDateVal = document.getElementById('oliv-sports-date').value;
    const leagueSelectWidth = Math.round(document.getElementById('oliv-sports-league').getBoundingClientRect().width);
    document.getElementById('oliv-chronos-scan-sports').click();
    const lockSportsBtn = await waitForEl('#oliv-sports-lock-scriptorium');
    checkOverflow('sports');
    lockSportsBtn.click();
    await wait(60);

    // Tab 3: verify hydrated numeric b(t) & ETAS (zero 'n/a'), named regions, buffered infra banner, 1-tap Lock
    window.olivChronosStudio.switchTab('radar');
    const firstCellLockBtn = await waitForEl('#oliv-radar-cells button[data-lock-cell]');
    const radarSummaryText = document.getElementById('oliv-radar-summary')?.textContent || '';
    const radarCellsText = document.getElementById('oliv-radar-cells')?.textContent || '';
    checkOverflow('radar');

    // Verify de-cluttered 3D Stress-Cell render-bridge stats
    let chronos3dStats = null;
    if (window.__olivRenderBridge?.syncChronosOverlays) {
      window.__olivRenderBridge.syncChronosOverlays({
        stressCells: [
          { cellKey: '2083', lat: 52.5, lon: 157.5, tier: 'WARNING', regionName: 'Kamchatka Trench' },
          { cellKey: '2084', lat: 52.5, lon: 162.5, tier: 'WARNING', regionName: 'Kamchatka Trench' },
          { cellKey: '792', lat: -32.5, lon: -177.5, tier: 'WATCH', regionName: 'Kermadec Trench' },
        ],
        arcs: [],
      });
      chronos3dStats = window.__olivRenderBridge.getChronosOverlayStats?.() || null;
    }

    firstCellLockBtn?.click();
    await wait(60);
    window.olivChronosStudio.switchTab('radar');
    const lockG2Btn = await waitForEl('#oliv-radar-lock-g2');
    lockG2Btn?.click();
    await wait(40);
    if (lockG2Btn?.dataset?.confirmArmed === 'true') {
      lockG2Btn.click();
    }
    await wait(60);

    // Tab 4: Scriptorium Leaderboard + Closing Odds CLV grading + Dormant Hypothesis Vault + v3.0.1 export
    window.olivChronosStudio.switchTab('scriptorium');
    await waitForEl('#oliv-scr-ledger button[data-grade-outcome="HIT"]');
    const tab4Label = document.getElementById('oliv-chronos-tab-scriptorium')?.textContent;
    const dormantHeading = document.getElementById('oliv-dormant-vault-heading')?.textContent;
    const dormantText = document.getElementById('oliv-necro-list')?.textContent || '';

    // Grade first row HIT with closing odds to exercise CLV + Leaderboard roll-up
    const firstCloseInput = document.querySelector('#oliv-scr-ledger input[data-close-odds-for]');
    if (firstCloseInput) firstCloseInput.value = '1.72';
    const firstHitBtn = document.querySelector('#oliv-scr-ledger button[data-grade-outcome="HIT"]');
    firstHitBtn?.click();
    await wait(80);
    checkOverflow('scriptorium');

    const leaderboardCards = document.querySelectorAll('#oliv-scr-leaderboard .ocs-lb-card').length;
    const exportPayload = window.olivChronosStudio.buildScriptoriumExportPayload();

    window.olivChronosStudio.close();

    return {
      stickyBg: stickyStyle.backgroundColor,
      stickyZ: Number(stickyStyle.zIndex) || 0,
      statusBadge,
      tab1HelperCount,
      matchDateVal,
      leagueSelectWidth,
      radarSummaryText,
      radarCellsText,
      chronos3dStats,
      tab4Label,
      dormantHeading,
      dormantText,
      leaderboardCards,
      exportPayload,
      overflowByTab,
    };
  });

  // Sticky opaque header & badge
  assert.equal(studioAudit.stickyBg, 'rgb(6, 11, 20)');
  assert.ok(studioAudit.stickyZ >= 20);
  assert.match(studioAudit.statusBadge, /^(?:STAGE 3\.(?:0\.\d+|[1-9]\d*(?:\.\d+)?)|PHASE 3B\.\d+(?:\.\d+)?) · 8 ENGINES$/);
  assert.ok(studioAudit.tab1HelperCount >= 2);

  // Dynamic future Tab 2 Match Date (strictly > today UTC, never 2026-04-18)
  const todayUtc = new Date().toISOString().slice(0, 10);
  assert.ok(
    studioAudit.matchDateVal > todayUtc,
    `Tab 2 Match Date must be dynamic future UTC > ${todayUtc} (got ${studioAudit.matchDateVal})`,
  );
  assert.notEqual(studioAudit.matchDateVal, '2026-04-18');
  assert.ok(
    studioAudit.leagueSelectWidth >= 300,
    `Mobile <=540px select must stack full-width (got ${studioAudit.leagueSelectWidth}px)`,
  );

  // Zero horizontal overflow across ALL 4 open Studio tabs at 390x844
  for (const [tabName, dims] of Object.entries(studioAudit.overflowByTab)) {
    assert.ok(
      dims.bodyScrollW <= dims.bodyClientW + 1,
      `Tab ${tabName} body overflowed horizontally at 390px: scrollWidth=${dims.bodyScrollW} > clientWidth=${dims.bodyClientW}`,
    );
    assert.ok(
      dims.dialogScrollW <= dims.dialogClientW + 1,
      `Tab ${tabName} dialog overflowed horizontally at 390px: scrollWidth=${dims.dialogScrollW} > clientWidth=${dims.dialogClientW}`,
    );
  }

  // Tab 3 hydration, named tectonic regions, coastal-buffered infra & 3D label merging
  assert.equal(studioAudit.radarCellsText.includes('n/a'), false, 'Tab 3 cards must have zero n/a strings');
  assert.match(studioAudit.radarCellsText, /b\(t\)=\d+\.\d{3} · ETAS=-?\d+\.\d{3}/);
  assert.match(studioAudit.radarCellsText, /Cell #\d+/);
  assert.match(studioAudit.radarSummaryText, /Cell \+ Coastal Zone/);
  assert.doesNotMatch(
    studioAudit.radarSummaryText,
    /0 submarine cables · 0 dams · 0 data centers · 0 military sites/,
  );
  if (studioAudit.chronos3dStats) {
    assert.equal(studioAudit.chronos3dStats.totalCells, 3);
    assert.equal(studioAudit.chronos3dStats.regionClusterLabels, 1);
    assert.equal(studioAudit.chronos3dStats.singleCellLabels, 1);
  }

  // Dormant Hypothesis Vault reframing
  assert.equal(studioAudit.tab4Label, '4 · Scriptorium & Dormant Vault');
  assert.equal(studioAudit.dormantHeading, 'DORMANT HYPOTHESIS VAULT — AWAITING CO-FACTORS');
  assert.match(studioAudit.dormantText, /DORMANT_STANDALONE · AWAITING_COFACTORS/);
  assert.match(studioAudit.dormantText, /SUBSUMED_BY_BARTELS_27D/);
  assert.match(studioAudit.dormantText, /DATA_GUARD_ACTIVE/);
  assert.match(studioAudit.dormantText, /Co-Factor Re-Test:/);

  // 1-tap Scriptorium locks, Multi-Engine Leaderboard & enriched v3.0.1 export
  assert.equal(studioAudit.leaderboardCards, 9);
  assert.equal(studioAudit.exportPayload.schemaVersion, '3.0.1');
  assert.equal(studioAudit.exportPayload.engineLeaderboard.length, 9);
  assert.ok(studioAudit.exportPayload.records.length >= 4);
  const requiredSnapKeys = [
    'bValue',
    'etasScore',
    'infraCounts',
    'hawkesMomentum',
    'hawkesStrain',
    'ophisScore',
    'hurst126d',
    'openOdds',
    'closeOdds',
    'openLine',
    'closeLine',
    'lineAdjustedClv',
    'bakerMcHaleStake',
    'conformalBand80',
    'conformalBand90',
    'sha256',
    'createdAt',
    'targetWindowStart',
    'outcome',
  ];
  for (const rec of studioAudit.exportPayload.records) {
    assert.ok(Date.parse(rec.createdAt) < Date.parse(rec.targetWindowStart), 'Strict createdAt < targetWindowStart');
    assert.match(rec.sha256, /^[0-9a-f]{64}$/);
    for (const key of requiredSnapKeys) {
      assert.equal(key in rec.telemetrySnapshot, true, `Missing telemetrySnapshot.${key}`);
    }
  }

  // Test Field Pins lossless migration, Hide/Show All Pins (dimmed pill with identical bounding box),
  // Category filter, Altitude Clustering, On-Demand Craft Backfill Trails, and 3-State Free-Explore GPS
  const fieldAndGpsAudit = await page.evaluate(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    await window.olivPinsManager.clearAllPins();

    // Seed two untagged legacy SA waypoints directly into olivVault (no category / visible fields)
    await window.olivVault.put('waypoints', {
      id: 'legacy-sa-1',
      label: 'Mallala Shed',
      lat: -34.4374,
      lon: 138.5099,
      createdAt: '2026-01-01T00:00:00Z',
    });
    await window.olivVault.put('waypoints', {
      id: 'legacy-sa-2',
      label: 'Two Wells Grain',
      lat: -34.593,
      lon: 138.516,
      createdAt: '2026-01-02T00:00:00Z',
    });
    await window.olivPinsManager.refresh();
    await wait(50);

    const migrated = window.olivPinsManager.getWaypoints();
    const clusterStats = window.olivPinsManager.getClusterStats();

    // Capture Pins pill outer bounding box before & after Hide All Pins
    const pill = document.getElementById('oliv-pins-manager-btn');
    const pillRectBefore = pill.getBoundingClientRect();
    await window.olivPinsManager.setAllPinsVisible(false);
    await wait(40);
    const pillHiddenAttr = pill.getAttribute('data-pins-hidden');
    const pillRectAfter = pill.getBoundingClientRect();
    const hiddenVisibleCount = window.olivPinsManager.getVisibleWaypoints().length;

    // Toggle back on via Sovereign Command Menu item
    document.querySelector('#title-bar .title-logo')?.click();
    await wait(40);
    const menuVisBadgeBefore = document.getElementById('oliv-menu-pins-vis-badge')?.textContent;
    document.getElementById('oliv-menu-toggle-pins-visibility')?.click();
    await wait(50);
    const menuVisBadgeAfter = document.getElementById('oliv-menu-pins-vis-badge')?.textContent;
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    // Re-categorize 1 pin to 'SA Regional' and toggle 'SA Regional' off
    await window.olivPinsManager.setPinCategory('legacy-sa-1', 'SA Regional');
    await window.olivPinsManager.setCategoryVisible('SA Regional', false);
    const filteredAfterCatOff = window.olivPinsManager.getVisibleWaypoints().length;
    await window.olivPinsManager.setCategoryVisible('SA Regional', true);

    // On-Demand Craft Backfill Trails via upstream selection events
    window.dispatchEvent(
      new CustomEvent('gev:awareness-subject-selected', {
        detail: {
          layerId: 'flights',
          id: '7c6b01',
          label: 'QFA682',
          position: { lat: -34.2, lon: 139.2, altMeters: 9200 },
        },
      }),
    );
    window.dispatchEvent(
      new CustomEvent('gev:entity-selected', {
        detail: {
          layerId: 'ais-live-vessels',
          id: 'ais-503123456',
          name: 'MV ADELAIDE STAR',
          latitude: -34.77,
          longitude: 138.5,
          properties: { mmsi: '503123456' },
        },
      }),
    );
    await wait(160);
    const trailState = window.olivCraftTrails.getState();

    // 3-State Free-Explore Live GPS test with mock geolocation + flight counter
    let flyCount = 0;
    let watchCalls = 0;
    let clearWatchCalls = 0;
    const realBridge = window.__olivRenderBridge;
    if (realBridge?.flyToDegrees) {
      const origFly = realBridge.flyToDegrees.bind(realBridge);
      realBridge.flyToDegrees = (opts) => {
        flyCount += 1;
        return origFly(opts);
      };
    }
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        watchPosition(ok) {
          watchCalls += 1;
          ok({
            coords: {
              latitude: -34.4374,
              longitude: 138.5099,
              accuracy: 15,
              altitude: 42,
              heading: 90,
              speed: 0,
            },
            timestamp: Date.now(),
          });
          return 100 + watchCalls;
        },
        clearWatch() {
          clearWatchCalls += 1;
        },
      },
    });

    const gpsBtn = document.getElementById('oliv-my-location-btn');
    // Tap 1 -> LIVE_FREE_EXPLORE (watchPosition active, camera unlocked: flyCount === 0!)
    gpsBtn.click();
    await wait(40);
    const mode1 = gpsBtn.getAttribute('data-gps-mode');
    const flyAfter1 = flyCount;

    // Tap 2 -> LIVE_FOLLOW_LOCK (centres camera: flyCount >= 1)
    gpsBtn.click();
    await wait(40);
    const mode2 = gpsBtn.getAttribute('data-gps-mode');
    const flyAfter2 = flyCount;

    // Simulate manual globe drag (>= 18px) -> automatically drops back to LIVE_FREE_EXPLORE
    document.dispatchEvent(new PointerEvent('pointerdown', { clientX: 180, clientY: 360, bubbles: true }));
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 230, clientY: 360, bubbles: true }));
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 230, clientY: 360, bubbles: true }));
    await wait(40);
    const modeAfterDrag = gpsBtn.getAttribute('data-gps-mode');
    const clearCallsAfterDrag = clearWatchCalls;

    // Tap 2 again -> LIVE_FOLLOW_LOCK, Tap 3 -> GPS_OFF (clearWatch called!)
    gpsBtn.click();
    await wait(30);
    gpsBtn.click();
    await wait(30);
    const mode3 = gpsBtn.getAttribute('data-gps-mode');

    return {
      migrated,
      clusterStats,
      pillHiddenAttr,
      pillDimsEqual:
        Math.round(pillRectBefore.width) === Math.round(pillRectAfter.width) &&
        Math.round(pillRectBefore.height) === Math.round(pillRectAfter.height),
      hiddenVisibleCount,
      menuVisBadgeBefore,
      menuVisBadgeAfter,
      filteredAfterCatOff,
      trailState,
      mode1,
      flyAfter1,
      mode2,
      flyAfter2,
      modeAfterDrag,
      clearCallsAfterDrag,
      mode3,
      watchCalls,
      clearWatchCalls,
    };
  });

  // Assert Field Pin lossless migration, clustering, hide/show & category filters
  assert.equal(fieldAndGpsAudit.migrated.length, 2);
  assert.equal(fieldAndGpsAudit.migrated[0].category, 'General');
  assert.equal(fieldAndGpsAudit.migrated[0].visible, true);
  if (fieldAndGpsAudit.clusterStats) {
    assert.equal(fieldAndGpsAudit.clusterStats.clusterCount, 1);
    assert.equal(fieldAndGpsAudit.clusterStats.clusteredPinCount, 2);
  }
  assert.equal(fieldAndGpsAudit.pillHiddenAttr, 'true');
  assert.equal(fieldAndGpsAudit.pillDimsEqual, true, 'Dimming Pins (N) pill must not alter its outer bounding box');
  assert.equal(fieldAndGpsAudit.hiddenVisibleCount, 0);
  assert.equal(fieldAndGpsAudit.menuVisBadgeBefore, 'HIDDEN');
  assert.equal(fieldAndGpsAudit.menuVisBadgeAfter, 'SHOWN');
  assert.equal(fieldAndGpsAudit.filteredAfterCatOff, 1);

  // Assert On-Demand Craft Backfill Trails
  assert.ok(fieldAndGpsAudit.trailState.aircraft?.pointCount >= 3);
  assert.ok(fieldAndGpsAudit.trailState.vessel?.pointCount >= 3);
  assert.equal(fieldAndGpsAudit.trailState.fetchCount, 2, 'Strictly on-demand: exactly 2 fetches for 2 selected crafts');

  // Assert 3-State Free-Explore Live GPS + Drag-to-Unlock
  assert.equal(fieldAndGpsAudit.mode1, 'LIVE_FREE_EXPLORE');
  assert.equal(fieldAndGpsAudit.flyAfter1, 0, 'Tap 1 LIVE_FREE_EXPLORE must keep camera unlocked (0 flyTo)');
  assert.equal(fieldAndGpsAudit.mode2, 'LIVE_FOLLOW_LOCK');
  assert.ok(fieldAndGpsAudit.flyAfter2 >= 1, 'Tap 2 LIVE_FOLLOW_LOCK must centre camera');
  assert.equal(fieldAndGpsAudit.modeAfterDrag, 'LIVE_FREE_EXPLORE', 'Manual globe drag must drop FOLLOW_LOCK back to LIVE_FREE_EXPLORE');
  assert.equal(fieldAndGpsAudit.clearCallsAfterDrag, 0, 'Drag-to-unlock must keep watchPosition alive');
  assert.equal(fieldAndGpsAudit.mode3, 'GPS_OFF');
  assert.ok(fieldAndGpsAudit.watchCalls >= 1);
  assert.ok(fieldAndGpsAudit.clearWatchCalls >= 1);

  // Desktop 1440x900 closed-boot HUD non-overlap verification
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  await new Promise((r) => setTimeout(r, 120));
  const desktopRects = await page.evaluate(() => {
    const grab = (sel) => {
      const n = document.querySelector(sel);
      if (!n) return null;
      const st = getComputedStyle(n);
      if (st.display === 'none' || st.visibility === 'hidden') return null;
      const r = n.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    };
    return {
      titleLogo: grab('#title-bar .title-logo'),
      crestTrigger: grab('#oliv-crest-menu-trigger'),
      gpsBtn: grab('#oliv-my-location-btn'),
    };
  });
  assert.ok(desktopRects.titleLogo && desktopRects.gpsBtn);
  assert.equal(rectsOverlap(desktopRects.titleLogo, desktopRects.gpsBtn), false);

  assert.deepEqual(pageErrors, [], `Zero uncaught pageerrors expected: ${pageErrors.join('; ')}`);
  assert.deepEqual(
    consoleErrors.filter((m) => !/Failed to load resource|ERR_/i.test(m)),
    [],
    `Zero unexpected console errors expected: ${consoleErrors.join('; ')}`,
  );
});
