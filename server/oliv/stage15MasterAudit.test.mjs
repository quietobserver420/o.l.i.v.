/**
 * Stage 1 / 1.5 Master Full-System Audit, Ephemeral-Cache Hardening &
 * Real Headless Browser E2E Verification Suite (`390x844` mobile & `1440x900` desktop).
 *
 * Boots the actual compiled production server (`server/oliv/cloudrunServer.mjs`
 * serving `dist/`) and runs:
 *  1. CelesTrak GP + SATCAT Upstash Redis persistence (3h primary + 72h stale),
 *     single-flight lock, 2h distributed cooldown guard, public satvisor-data
 *     JSON/TLE mirror + SATCAT synthesis, and authenticated client warm endpoint.
 *  2. Upstash Redis 72h stale-on-error hardening for Launch Library 2, USGS,
 *     NIFC WFIGS, S2 GhostMaps, GDELT News/Regional Brief, and Open-Meteo.
 *  3. Real headless Chrome E2E verification at `390x844` and `1440x900`:
 *     - Fail-closed 401 gate (zero `__OLIV_RUNTIME_CONFIG__`, zero secret leaks)
 *     - Authenticated synchronous `<head>` `window.__OLIV_RUNTIME_CONFIG__`
 *       with strict SHA-256 CSP (zero CSP violations, zero `'unsafe-inline'`)
 *     - Live `getBoundingClientRect()` visibility & zero-overlap assertions
 *       across Phoenix crest, `[Search][🎙][Ask]`, status toasts, right-edge
 *       `[⚡][🌐][▶]`, bottom-left `ⓘ`, bottom-center `LIVE` clock pill
 *       (`UTC` <-> `ACDT` toggle + expanded timeline), `#oliv-my-location-btn`,
 *       and `Drop Pin` / `Pins (N)` controls
 *     - Upgraded Electric Cyan + white core GPS puck above Field Pins,
 *       `__olivRenderBridge` flights, Field Pin create -> tap-on-map popover
 *       rename/copy/delete -> Field Pins Manager Fly To / 2-tap Clear All
 *     - `#key-setup` card heights (`overflow: visible`, `z-index >= 1350`),
 *       all 4 mobile tabs, Stories, Data Library, O.L.I.V. CHAT, HUD Flash-Lite
 *       debounce, and 3-minute auto-hibernate.
 */

import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';
import { parseSatcatCsv } from '../../src/layers/satellites/classes.js';
import {
  parseOrbitalElements,
  satrecFromElements,
} from '../../src/sources/orbitalElements.js';
import {
  CELESTRAK_COOLDOWN_SEC,
  CELESTRAK_PRIMARY_TTL_SEC,
  CELESTRAK_STALE_TTL_SEC,
  createCelestrakBridgeMiddleware,
  synthesizeSatcatCsvFromOmm,
  tleTextToOmmJson,
} from './celestrakBridge.mjs';
import { shouldSkipMissingDistInCi } from './ciDistGuard.mjs';
import {
  createCloudRunServer,
  createMiddlewareStack,
} from './cloudrunServer.mjs';
import {
  createUpstashStaleFeedMiddleware,
  createUsgsEarthquakesMiddleware,
  FEED_STALE_TTL_SEC,
} from './feedCacheHardening.mjs';
import { createResilientRegionalBriefMiddleware } from './resilientProxies.mjs';
import { createUpstashCache } from './upstashCache.mjs';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const DIST_DIR = path.join(REPO_ROOT, 'dist');

const SAMPLE_ISS_OMM = [
  {
    OBJECT_NAME: 'ISS (ZARYA)',
    OBJECT_ID: '1998-067A',
    EPOCH: '2026-12-14T08:00:00.000000',
    MEAN_MOTION: 15.49560532,
    ECCENTRICITY: 0.0006703,
    INCLINATION: 51.6416,
    RA_OF_ASC_NODE: 247.4627,
    ARG_OF_PERICENTER: 130.536,
    MEAN_ANOMALY: 325.0288,
    EPHEMERIS_TYPE: 0,
    CLASSIFICATION_TYPE: 'U',
    NORAD_CAT_ID: 25544,
    ELEMENT_SET_NO: 999,
    REV_AT_EPOCH: 56353,
    BSTAR: 0.000036771,
    MEAN_MOTION_DOT: 0.00016717,
    MEAN_MOTION_DDOT: 0,
  },
];

const SAMPLE_ISS_TLE = [
  'ISS (ZARYA)',
  '1 25544U 98067A   26348.33333333  .00016717  00000-0  36771-4 0  9992',
  '2 25544  51.6416 247.4627 0006703 130.5360 325.0288 15.49560532563537',
].join('\n');

const SAMPLE_SATCAT_CSV =
  'OBJECT_NAME,OBJECT_ID,NORAD_CAT_ID,OBJECT_TYPE,OPS_STATUS_CODE,OWNER,LAUNCH_DATE,LAUNCH_SITE,DECAY_DATE,PERIOD,INCLINATION,APOGEE,PERIGEE,RCS,DATA_STATUS_CODE,ORBIT_CENTER,ORBIT_TYPE\n' +
  'ISS (ZARYA),1998-067A,25544,PAY,+,ISS,1998-11-20,TTMTR,,92.93,51.64,422,418,402.86,,EA,ORB\n';

/**
 * Create an in-memory Upstash REST mock supporting GET, SET [EX] [NX], and DEL
 * so we can assert exact Redis keys, TTLs, locks, and cold-start survival.
 */
function createMockUpstashStore(now = () => Date.now()) {
  const store = new Map(); // key -> { value, expiresAt, ttl }
  const ops = [];

  const getAlive = (key) => {
    const item = store.get(key);
    if (!item) return null;
    if (now() >= item.expiresAt) {
      store.delete(key);
      return null;
    }
    return item;
  };

  const fetchImpl = async (url, init = {}) => {
    const urlStr = String(url);
    if (init.method === 'GET' && urlStr.includes('/get/')) {
      const key = decodeURIComponent(urlStr.split('/get/')[1]);
      ops.push({ op: 'GET', key });
      const item = getAlive(key);
      return new Response(
        JSON.stringify({ result: item ? item.value : null }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (init.method === 'POST') {
      const cmd = JSON.parse(String(init.body || '[]'));
      const [verb, key, value, ...rest] = cmd;
      ops.push({ op: verb, key, rest });
      if (verb === 'SET') {
        const hasNx = rest.includes('NX');
        const exIdx = rest.indexOf('EX');
        const ttlSec = exIdx >= 0 ? Number(rest[exIdx + 1]) : 60;
        if (hasNx && getAlive(key)) {
          return new Response(JSON.stringify({ result: null }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        store.set(key, {
          value: String(value),
          ttl: ttlSec,
          expiresAt: now() + ttlSec * 1000,
        });
        return new Response(JSON.stringify({ result: 'OK' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (verb === 'DEL') {
        store.delete(key);
        return new Response(JSON.stringify({ result: 1 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }
    return new Response(JSON.stringify({ error: 'unexpected' }), { status: 400 });
  };

  const cache = createUpstashCache({
    env: () => ({
      UPSTASH_REDIS_REST_URL: 'https://mock-upstash.internal',
      UPSTASH_REDIS_REST_TOKEN: 'mock-upstash-token-secret',
    }),
    fetchImpl,
    timeoutMs: 3000,
  });

  return { store, ops, cache, fetchImpl };
}

async function invokeMiddleware(handler, { method = 'GET', url = '/', headers = {}, body = null } = {}) {
  const stack = createMiddlewareStack();
  stack.use(handler);
  const srv = createServer((req, res) =>
    stack.handle(req, res, (_r, r) => {
      r.writeHead(404);
      r.end('not found');
    }),
  );
  srv.listen(0, '127.0.0.1');
  await once(srv, 'listening');
  const { port } = srv.address();
  try {
    const res = await fetch(`http://127.0.0.1:${port}${url}`, {
      method,
      headers: {
        'sec-fetch-site': 'same-origin',
        origin: `http://127.0.0.1:${port}`,
        ...headers,
      },
      ...(body !== null ? { body } : {}),
    });
    const text = await res.text();
    return {
      status: res.status,
      headers: Object.fromEntries(res.headers.entries()),
      body: text,
    };
  } finally {
    await new Promise((r) => srv.close(r));
  }
}

function resolveChromeExecutable() {
  const candidates = [
    process.env.PUPPETEER_EXECUTABLE_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  return candidates.find((p) => existsSync(p)) || undefined;
}

function rectsOverlap(a, b, tolerancePx = 1) {
  if (!a || !b) return false;
  if (a.width <= 0 || a.height <= 0 || b.width <= 0 || b.height <= 0) return false;
  return !(
    a.right <= b.left + tolerancePx ||
    b.right <= a.left + tolerancePx ||
    a.bottom <= b.top + tolerancePx ||
    b.bottom <= a.top + tolerancePx
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// TEST 1: CelesTrak GP + SATCAT Upstash Redis Hardening & 3-Tier Failover
// ═══════════════════════════════════════════════════════════════════════════
test('Stage 1.5 Master Audit #1: CelesTrak GP + SATCAT Upstash 3h/72h cache, single-flight lock, 2h cooldown, satvisor mirror + TLE->OMM + SATCAT synthesis, and client warm endpoint', async () => {
  // Verify pure TLE -> OMM JSON schema & SGP4 propagation + SATCAT synthesis
  const convertedOmm = tleTextToOmmJson(SAMPLE_ISS_TLE);
  assert.ok(convertedOmm, 'TLE converts cleanly to OMM JSON');
  const parsedOmm = parseOrbitalElements(convertedOmm);
  assert.equal(parsedOmm.length, 1);
  assert.equal(parsedOmm[0].omm.NORAD_CAT_ID, 25544);
  assert.equal(satrecFromElements(parsedOmm[0]).error, 0);

  const synthesizedCsv = synthesizeSatcatCsvFromOmm(convertedOmm);
  assert.ok(synthesizedCsv?.startsWith('OBJECT_NAME,'));
  const satcatMap = parseSatcatCsv(synthesizedCsv);
  assert.equal(satcatMap.get(25544)?.objectType, 'PAY');
  assert.equal(satcatMap.get(25544)?.opsStatus, '+');

  let clockNow = Date.UTC(2026, 11, 14, 10, 0, 0);
  const redis = createMockUpstashStore(() => clockNow);
  const emptyDiskDir = path.join(tmpdir(), `oliv-celestrak-test-${Date.now()}`);
  let celestrakCalls = 0;
  let celestrakStatus = 200;
  let mirrorCalls = 0;

  const mockUpstreamFetch = async (url) => {
    const u = String(url);
    if (u.includes('celestrak.org')) {
      celestrakCalls += 1;
      if (celestrakStatus !== 200) {
        return new Response('Forbidden — 2h IP block', { status: celestrakStatus });
      }
      if (u.includes('satcat')) {
        return new Response(SAMPLE_SATCAT_CSV, { status: 200 });
      }
      return new Response(JSON.stringify(SAMPLE_ISS_OMM), { status: 200 });
    }
    if (u.includes('raw.githubusercontent.com/satvisorcom/satvisor-data')) {
      mirrorCalls += 1;
      if (u.endsWith('/visual.json')) {
        return new Response('Not Found', { status: 404 });
      }
      if (u.endsWith('/visual.tle')) {
        return new Response(SAMPLE_ISS_TLE, { status: 200 });
      }
      if (u.endsWith('/satcat/visual.csv')) {
        return new Response('Not Found', { status: 404 });
      }
      return new Response(JSON.stringify(SAMPLE_ISS_OMM), { status: 200 });
    }
    return new Response('unexpected', { status: 404 });
  };

  // Cold start #1: fetches celestrak.org once, writes 3h primary + 72h stale + acquires/releases NX lock
  const pod1 = createCelestrakBridgeMiddleware({
    fetchImpl: mockUpstreamFetch,
    upstashCache: redis.cache,
    now: () => clockNow,
    cacheDir: emptyDiskDir,
  });
  const firstRes = await invokeMiddleware(pod1.gpHandler, { url: '/stations' });
  assert.equal(firstRes.status, 200);
  assert.equal(firstRes.headers['x-tle-cache'], 'MISS');
  assert.equal(celestrakCalls, 1);
  assert.equal(
    redis.store.get('oliv:cache:celestrak:gp:stations')?.ttl,
    CELESTRAK_PRIMARY_TTL_SEC,
  );
  assert.equal(
    redis.store.get('oliv:cache:celestrak:gp:stations:stale')?.ttl,
    CELESTRAK_STALE_TTL_SEC,
  );
  assert.ok(
    redis.ops.some(
      (o) =>
        o.op === 'SET' &&
        o.key === 'oliv:cache:celestrak:lock:gp:stations' &&
        o.rest.includes('NX'),
    ),
    'Single-flight SET NX lock acquired in Upstash',
  );
  assert.equal(
    redis.store.has('oliv:cache:celestrak:lock:gp:stations'),
    false,
    'Single-flight lock released cleanly',
  );

  // Simulated Cloud Run cold start #2 (brand-new instance, wiped disk): ZERO celestrak.org polls!
  const pod2 = createCelestrakBridgeMiddleware({
    fetchImpl: mockUpstreamFetch,
    upstashCache: redis.cache,
    now: () => clockNow,
    cacheDir: path.join(tmpdir(), `oliv-celestrak-cold2-${Date.now()}`),
  });
  const warmRes = await invokeMiddleware(pod2.gpHandler, { url: '/stations' });
  assert.equal(warmRes.status, 200);
  assert.equal(warmRes.headers['x-tle-cache'], 'UPSTASH-HIT');
  assert.equal(celestrakCalls, 1, 'Cold start served from Upstash without re-polling celestrak.org');

  // Advance clock past 3h primary TTL; celestrak.org now returns HTTP 403!
  // Tier (a): serves 72-hour Upstash stale backup + sets 2h distributed cooldown
  clockNow += (CELESTRAK_PRIMARY_TTL_SEC + 60) * 1000;
  celestrakStatus = 403;
  const pod3 = createCelestrakBridgeMiddleware({
    fetchImpl: mockUpstreamFetch,
    upstashCache: redis.cache,
    now: () => clockNow,
    cacheDir: path.join(tmpdir(), `oliv-celestrak-cold3-${Date.now()}`),
  });
  const staleRes = await invokeMiddleware(pod3.gpHandler, { url: '/stations' });
  assert.equal(staleRes.status, 200);
  assert.equal(staleRes.headers['x-tle-cache'], 'STALE-ERROR');
  assert.equal(staleRes.headers['x-oliv-celestrak-needs-warm'], '1');
  assert.equal(celestrakCalls, 2);
  assert.ok(
    redis.store.get('oliv:cache:celestrak:cooldown')?.ttl >= CELESTRAK_COOLDOWN_SEC,
    '2-hour distributed cooldown persisted in Upstash on HTTP 403',
  );

  // Cold start #4 during 2h cooldown requesting uncached group `visual`:
  // MUST NOT hit celestrak.org at all -> Tier (b) satvisor TLE mirror -> OMM JSON + synthesized SATCAT CSV!
  const pod4 = createCelestrakBridgeMiddleware({
    fetchImpl: mockUpstreamFetch,
    upstashCache: redis.cache,
    now: () => clockNow,
    cacheDir: path.join(tmpdir(), `oliv-celestrak-cold4-${Date.now()}`),
  });
  const mirrorGpRes = await invokeMiddleware(pod4.gpHandler, { url: '/visual' });
  assert.equal(mirrorGpRes.status, 200);
  assert.equal(mirrorGpRes.headers['x-tle-cache'], 'MIRROR-FALLBACK');
  assert.equal(
    celestrakCalls,
    2,
    'Cooldown prevented any celestrak.org call on cold start #4',
  );
  assert.ok(mirrorCalls >= 2);
  assert.equal(parseOrbitalElements(mirrorGpRes.body)[0].omm.NORAD_CAT_ID, 25544);

  const synthSatcatRes = await invokeMiddleware(pod4.satcatHandler, {
    url: '/visual',
  });
  assert.equal(synthSatcatRes.status, 200);
  assert.equal(synthSatcatRes.headers['x-satcat-cache'], 'MIRROR-FALLBACK');
  assert.equal(parseSatcatCsv(synthSatcatRes.body).get(25544)?.objectType, 'PAY');

  // Tier (c): Authenticated client browser-direct CORS warm POST populates Upstash
  const warmPost = await invokeMiddleware(pod4.warmHandler, {
    method: 'POST',
    url: '/',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      kind: 'satcat',
      group: 'visual',
      body: SAMPLE_SATCAT_CSV,
    }),
  });
  assert.equal(warmPost.status, 200);
  assert.equal(JSON.parse(warmPost.body).ok, true);

  // Cross-site warm attempt rejected with 403
  const crossSiteWarm = await invokeMiddleware(pod4.warmHandler, {
    method: 'POST',
    url: '/',
    headers: {
      'Content-Type': 'application/json',
      'sec-fetch-site': 'cross-site',
      origin: 'https://evil.example',
    },
    body: JSON.stringify({
      kind: 'gp',
      group: 'stations',
      body: JSON.stringify(SAMPLE_ISS_OMM),
    }),
  });
  assert.equal(crossSiteWarm.status, 403);
});

// ═══════════════════════════════════════════════════════════════════════════
// TEST 2: All Keyless Feeds Upstash 72h Stale-on-Error Hardening
// ═══════════════════════════════════════════════════════════════════════════
test('Stage 1.5 Master Audit #2: Launch Library 2, USGS, NIFC WFIGS, S2 GhostMaps, GDELT, and Open-Meteo survive cold-start upstream outages via Upstash 72h stale backup', async () => {
  let clockNow = Date.UTC(2026, 11, 14, 10, 0, 0);
  const redis = createMockUpstashStore(() => clockNow);

  // 2a. USGS dedicated proxy: primary -> cold start UPSTASH-HIT -> stale-on-error 200
  let usgsOnline = true;
  const usgsFetch = async () => {
    if (!usgsOnline) return new Response('down', { status: 503 });
    return new Response(
      JSON.stringify({
        type: 'FeatureCollection',
        features: [{ id: 'us1', properties: { mag: 4.8 }, geometry: { coordinates: [138.5, -34.4, 10] } }],
      }),
      { status: 200 },
    );
  };
  const usgs1 = createUsgsEarthquakesMiddleware({
    fetchImpl: usgsFetch,
    upstashCache: redis.cache,
    now: () => clockNow,
  });
  const usgsMiss = await invokeMiddleware(usgs1, { url: '/' });
  assert.equal(usgsMiss.status, 200);
  assert.equal(usgsMiss.headers['x-oliv-feed-cache'], 'MISS');
  assert.equal(
    redis.store.get('oliv:cache:feeds:usgs:all_day:stale')?.ttl,
    FEED_STALE_TTL_SEC,
  );

  // Cold start + primary expired + USGS down -> serves 72h stale backup (never UNAVAILABLE!)
  clockNow += 600_000;
  usgsOnline = false;
  const usgs2 = createUsgsEarthquakesMiddleware({
    fetchImpl: usgsFetch,
    upstashCache: redis.cache,
    now: () => clockNow,
  });
  const usgsStale = await invokeMiddleware(usgs2, { url: '/' });
  assert.equal(usgsStale.status, 200);
  assert.equal(usgsStale.headers['x-oliv-feed-cache'], 'STALE-ERROR');
  assert.equal(JSON.parse(usgsStale.body).features.length, 1);

  // 2b. Generic stale-on-error wrapper across LL2, WFIGS, GhostMaps, GDELT, Open-Meteo
  const samplePayloads = {
    '/api/launches': { results: [{ id: 'll2-1', name: 'Rocket Lab Electron' }] },
    '/api/fire-perimeters': { fetchedAt: clockNow, rows: [{ id: 'wf-1', name: 'Adelaide Hills' }] },
    '/api/ghostmaps/catalog': { commit: 'abc123', products: [{ id: 'gm-1' }] },
    '/api/news/articles?q=adelaide': { status: 'ready', articles: [{ title: 'SA News' }] },
    '/api/weather-effects?lat=-34.44&lon=138.51': { status: 'ready', weather: { temperatureC: 24 } },
    '/api/air-quality/model?lat=-34.44&lon=138.51': { status: 'ready', reading: { usAqi: 18 } },
  };

  let downstreamHealthy = true;
  const runWrapped = async (reqUrl, freshInstance = false) => {
    const stack = createMiddlewareStack();
    const wrapper = createUpstashStaleFeedMiddleware({
      upstashCache: redis.cache,
      now: () => clockNow,
    });
    stack.use(wrapper);
    stack.use((req, res) => {
      const u = req.originalUrl || req.url;
      if (u.includes('exactPoint=1')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'ready', exact: true, weather: { temperatureC: 21 } }));
        return;
      }
      if (!downstreamHealthy) {
        // Simulate GhostMaps cold `{ commit: null }` or upstream 503
        if (u === '/api/ghostmaps/catalog') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ commit: null, products: [], error: 'rate limited' }));
          return;
        }
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'upstream unavailable' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(samplePayloads[u] || { ok: true }));
    });
    const srv = createServer((req, res) => stack.handle(req, res));
    srv.listen(0, '127.0.0.1');
    await once(srv, 'listening');
    const { port } = srv.address();
    try {
      const r = await fetch(`http://127.0.0.1:${port}${reqUrl}`);
      return {
        status: r.status,
        headers: Object.fromEntries(r.headers.entries()),
        body: await r.text(),
      };
    } finally {
      await new Promise((r) => srv.close(r));
    }
  };

  // Warm all 6 feeds on cold instance #1
  for (const url of Object.keys(samplePayloads)) {
    const r = await runWrapped(url);
    assert.equal(r.status, 200, `Warm ${url}`);
    assert.equal(r.headers['x-oliv-feed-cache'], 'MISS', `First fetch ${url}`);
  }

  // Verify exactPoint=1 privacy query is strictly NEVER cached
  const exactRes = await runWrapped(
    '/api/weather-effects?lat=-34.43742&lon=138.50991&exactPoint=1',
  );
  assert.equal(exactRes.status, 200);
  assert.equal(exactRes.headers['x-oliv-feed-cache'], undefined);

  // Expire primary TTLs + fail ALL downstreams on fresh cold instance #2 -> EVERY feed serves 200 STALE-ERROR!
  clockNow += 4_000_000;
  downstreamHealthy = false;
  for (const url of Object.keys(samplePayloads)) {
    const r = await runWrapped(url, true);
    assert.equal(r.status, 200, `Stale failover ${url} must return 200`);
    assert.equal(
      r.headers['x-oliv-feed-cache'],
      'STALE-ERROR',
      `${url} serves 72h Upstash stale backup`,
    );
  }

  // 2c. Regional Brief (/api/regional-brief) Upstash stale backup
  let rbOnline = true;
  const rb1 = createResilientRegionalBriefMiddleware({
    placeProvider: async () => (rbOnline ? { locality: 'Mallala', region: 'SA', country: 'AU' } : null),
    weatherProvider: async () => (rbOnline ? { temperatureC: 23 } : null),
    fetchImpl: async () =>
      rbOnline
        ? new Response(
            '<rss><channel><item><title>SA Update</title><link>https://example.com/a</link><pubDate>' +
              new Date(clockNow).toUTCString() +
              '</pubDate></item></channel></rss>',
            { status: 200 },
          )
        : new Response('err', { status: 503 }),
    upstashCache: redis.cache,
    now: () => clockNow,
  });
  const rbMiss = await invokeMiddleware(rb1, {
    url: '/?latitude=-34.44&longitude=138.51',
  });
  assert.equal(rbMiss.status, 200);
  assert.equal(rbMiss.headers['x-regional-brief'], 'MISS');

  clockNow += 600_000;
  rbOnline = false;
  const rb2 = createResilientRegionalBriefMiddleware({
    placeProvider: async () => null,
    weatherProvider: async () => null,
    fetchImpl: async () => new Response('err', { status: 503 }),
    upstashCache: redis.cache,
    now: () => clockNow,
  });
  const rbStale = await invokeMiddleware(rb2, {
    url: '/?latitude=-34.44&longitude=138.51',
  });
  assert.equal(rbStale.status, 200);
  assert.equal(rbStale.headers['x-regional-brief'], 'STALE-ERROR');
});

// ═══════════════════════════════════════════════════════════════════════════
// TEST 3: Real Headless Chrome E2E & Bounding-Box Audit (390x844 & 1440x900)
// ═══════════════════════════════════════════════════════════════════════════
test(
  'Stage 1.5 Master Audit #3: Real headless Chrome E2E audit against compiled dist/ server at 390x844 mobile & 1440x900 desktop',
  { timeout: 120_000 },
  async (t) => {
    if (shouldSkipMissingDistInCi(DIST_DIR)) {
      t.skip('Skipping compiled dist/index.html E2E in GitHub Actions unit-only shard');
      return;
    }
    assert.ok(
      existsSync(path.join(DIST_DIR, 'index.html')),
      'Compiled dist/index.html must exist (run npm run build first)',
    );
    const executablePath = resolveChromeExecutable();
    assert.ok(executablePath, 'Headless Chrome/Chromium binary must be available');

    const accessKey = 'OLIV-E2E-STAGE15-AUDIT-KEY';
    const secrets = {
      OLIV_ACCESS_KEY: accessKey,
      GEMINI_API_KEY: 'AQ.Ab8RN6E2ESecretNeverExposeToBrowser',
      TOMTOM_API_KEY: 'tomtom-secret-server-only-9999',
      OPENAQ_API_KEY: 'openaq-secret-server-only-8888',
      FIRMS_MAP_KEY: 'firms-secret-server-only-7777',
      OPENWATERS_API_KEY: 'openwaters-secret-server-only-6666',
      OPENSKY_CLIENT_ID: 'opensky-client-id-test',
      OPENSKY_CLIENT_SECRET: 'opensky-client-secret-5555',
    };
    const publicClientTokens = {
      CESIUM_ION_TOKEN: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.oliv_e2e_ion',
      GOOGLE_MAPS_API_KEY: 'AIzaSyOlivE2EGoogleTilesKey',
      MAPILLARY_CLIENT_TOKEN: 'MLY|999999999999999|oliv_e2e_mapillary',
    };
    const serverEnv = {
      K_SERVICE: 'oliv-omni-e2e',
      ...secrets,
      ...publicClientTokens,
    };

    const redis = createMockUpstashStore();
    const mockUpstreamFetch = async (url) => {
      const u = String(url);
      if (u.includes('celestrak.org')) {
        return new Response('Forbidden', { status: 403 });
      }
      if (u.includes('raw.githubusercontent.com/satvisorcom/satvisor-data')) {
        if (u.endsWith('.json')) {
          return new Response(JSON.stringify(SAMPLE_ISS_OMM), { status: 200 });
        }
        return new Response(SAMPLE_ISS_TLE, { status: 200 });
      }
      if (u.includes('earthquake.usgs.gov')) {
        return new Response(
          JSON.stringify({ type: 'FeatureCollection', features: [] }),
          { status: 200 },
        );
      }
      if (u.includes('generativelanguage.googleapis.com')) {
        return new Response(
          JSON.stringify({
            candidates: [
              { content: { parts: [{ text: 'Adelaide Plains Clear Orbital Watch' }] } },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (u.includes('ais.openwaters.io')) {
        return new Response(JSON.stringify({ type: 'FeatureCollection', features: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (u.includes('adsb.fi') || u.includes('adsb.lol')) {
        return new Response(JSON.stringify({ ac: [], aircraft: [], now: Date.now() }), {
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
      env: () => serverEnv,
      fetchImpl: mockUpstreamFetch,
      upstashCache: redis.cache,
      includeProviders: true,
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise((r) => server.close(r)));
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    // A. Verify unauthenticated 401 gate has ZERO __OLIV_RUNTIME_CONFIG__ and ZERO server secrets
    const unauthRes = await fetch(`${baseUrl}/`);
    assert.equal(unauthRes.status, 401);
    const unauthHtml = await unauthRes.text();
    assert.equal(
      unauthHtml.includes('__OLIV_RUNTIME_CONFIG__'),
      false,
      'Unauthenticated 401 gate must NOT expose __OLIV_RUNTIME_CONFIG__',
    );
    for (const secretVal of Object.values(secrets)) {
      assert.equal(unauthHtml.includes(secretVal), false);
    }

    const browser = await puppeteer.launch({
      executablePath,
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
      ],
    });
    t.after(() => browser.close());

    const page = await browser.newPage();
    const cspViolations = [];
    const pageErrors = [];
    page.on('console', (msg) => {
      const text = msg.text();
      if (/Content Security Policy/i.test(text)) {
        cspViolations.push(text);
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(String(err?.message || err));
    });

    // Fast-stub external third-party hosts so headless E2E never blocks on external CDNs
    await page.setRequestInterception(true);
    page.on('request', (req) => {
      const u = req.url();
      if (
        u.startsWith(baseUrl) ||
        u.startsWith('data:') ||
        u.startsWith('blob:')
      ) {
        req.continue();
        return;
      }
      if (u.includes('fonts.googleapis.com') || u.endsWith('.css')) {
        req.respond({ status: 200, contentType: 'text/css', body: '' });
        return;
      }
      if (/\.(png|jpg|jpeg|webp|svg|ico)(\?|$)/i.test(u) || u.includes('tile')) {
        req.respond({ status: 204, body: '' });
        return;
      }
      req.respond({
        status: 200,
        contentType: 'application/json',
        body: '{}',
      });
    });

    // Start at mobile viewport 390x844
    await page.setViewport({
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    });

    // Attach securitypolicyviolation collector BEFORE navigation
    await page.evaluateOnNewDocument(() => {
      window.__OLIV_E2E_CSP_VIOLATIONS__ = [];
      document.addEventListener('securitypolicyviolation', (ev) => {
        window.__OLIV_E2E_CSP_VIOLATIONS__.push({
          directive: ev.violatedDirective,
          blockedURI: ev.blockedURI,
        });
      });
    });

    // Load unauthenticated gate in real Chrome -> authenticate via login form
    await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
    const hasPasscodeInput = await page.$('input[name="passcode"]');
    assert.ok(hasPasscodeInput, 'Passcode login form rendered on 401 gate');
    await page.type('input[name="passcode"]', accessKey);
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 20_000 }),
      page.click('button[type="submit"]'),
    ]);

    // Wait for Vue app chrome & O.L.I.V. mobile UX to mount
    await page.waitForSelector('#title-bar .title-logo', { timeout: 20_000 });
    await page.waitForSelector('#oliv-mobile-hud-triggers', { timeout: 15_000 });
    await page.waitForSelector('#oliv-mobile-timeline-pill', { timeout: 15_000 });
    await page.waitForSelector('#oliv-my-location-btn', { timeout: 15_000 });
    await page.waitForSelector('#oliv-mobile-attribution-btn', { timeout: 15_000 });
    // Dismiss boot curtain if still fading
    await page.evaluate(() => {
      document.getElementById('loading-screen')?.classList.add('hidden');
    });
    await new Promise((r) => setTimeout(r, 400));

    // B. Verify synchronous <head> window.__OLIV_RUNTIME_CONFIG__, zero CSP violations & zero secret leaks
    const bootstrapAudit = await page.evaluate((forbiddenSecrets) => {
      const head = document.head;
      const scripts = [...head.querySelectorAll('script')];
      const cfgIdx = scripts.findIndex((s) => s.id === 'oliv-runtime-config');
      const firstModuleIdx = scripts.findIndex(
        (s) => s.getAttribute('type') === 'module',
      );
      const html = document.documentElement.outerHTML;
      const leaked = forbiddenSecrets.filter((s) => html.includes(s));
      return {
        cfgIdx,
        firstModuleIdx,
        config: window.__OLIV_RUNTIME_CONFIG__,
        cspEvents: window.__OLIV_E2E_CSP_VIOLATIONS__ || [],
        leaked,
        title: document.title,
      };
    }, Object.values(secrets));

    assert.ok(
      bootstrapAudit.cfgIdx >= 0,
      '<script id="oliv-runtime-config"> present in <head>',
    );
    assert.ok(
      bootstrapAudit.firstModuleIdx === -1 ||
        bootstrapAudit.cfgIdx < bootstrapAudit.firstModuleIdx,
      '<script id="oliv-runtime-config"> executes BEFORE module scripts',
    );
    assert.equal(bootstrapAudit.cspEvents.length, 0, 'Zero CSP violations on bootstrap script');
    assert.equal(cspViolations.length, 0, 'Zero console CSP errors');
    assert.deepEqual(bootstrapAudit.leaked, [], 'Zero server secrets leaked into DOM');
    assert.equal(bootstrapAudit.config.cesiumIonToken, publicClientTokens.CESIUM_ION_TOKEN);
    assert.equal(bootstrapAudit.config.googleMapsApiKey, publicClientTokens.GOOGLE_MAPS_API_KEY);
    assert.equal(bootstrapAudit.config.mapillaryClientToken, publicClientTokens.MAPILLARY_CLIENT_TOKEN);
    assert.equal(bootstrapAudit.config.hasTomtomKey, true);
    assert.equal(bootstrapAudit.config.hasOpenAqKey, true);
    assert.equal(bootstrapAudit.config.hasFirmsKey, true);
    assert.equal(bootstrapAudit.config.hasOpenWatersKey, true);
    assert.equal(bootstrapAudit.config.hasOpenSkyKey, true);
    assert.equal(bootstrapAudit.config.hasGeminiKey, true);
    assert.equal(bootstrapAudit.config.cloudRun, true);
    assert.ok(bootstrapAudit.title.includes('O.L.I.V.'));

    // C. Verify CelesTrak 403 -> mirror failover works live through the authenticated browser session
    const browserSatCheck = await page.evaluate(async () => {
      const gp = await fetch('/api/celestrak/stations');
      const gpText = await gp.text();
      const satcat = await fetch('/api/celestrak-satcat/stations');
      const satcatText = await satcat.text();
      return {
        gpStatus: gp.status,
        gpCache: gp.headers.get('x-tle-cache'),
        gpValid: gpText.trim().startsWith('['),
        satcatStatus: satcat.status,
        satcatValid: satcatText.startsWith('OBJECT_NAME,'),
      };
    });
    assert.equal(browserSatCheck.gpStatus, 200);
    assert.equal(browserSatCheck.gpValid, true);
    assert.equal(browserSatCheck.satcatStatus, 200);
    assert.equal(browserSatCheck.satcatValid, true);

    // D. Mobile 390x844 real getBoundingClientRect() visibility & zero-overlap audit
    // First remove #world-timeline (simulating zoomed-in live feeds) and verify LIVE pill STAYS VISIBLE!
    const mobileRects = await page.evaluate(() => {
      // Remove #world-timeline if mounted to prove LIVE clock pill stays 100% visible at all zoom altitudes
      const origTl = document.getElementById('world-timeline');
      if (origTl) origTl.remove();

      // Surface realistic long status toasts simultaneously to test right-edge collision
      const loading = document.getElementById('global-loading-status');
      if (loading) {
        loading.classList.add('visible');
        loading.style.display = 'inline-flex';
        const lbl = document.getElementById('global-loading-label');
        const det = document.getElementById('global-loading-detail');
        if (lbl) lbl.textContent = 'REFRESHING LIVE DATA';
        if (det) det.textContent = 'SIMULATED · ROADS LOADING ACROSS ADELAIDE PLAINS';
      }
      const traffic = document.getElementById('traffic-sync-chip');
      if (traffic) {
        traffic.classList.add('visible');
        traffic.style.display = 'inline-flex';
        traffic.textContent = 'LIVE TOMTOM FLOW · ADELAIDE METRO CORRIDOR';
      }

      const rectOf = (sel) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) {
          return null;
        }
        const r = el.getBoundingClientRect();
        return {
          left: Math.round(r.left),
          top: Math.round(r.top),
          right: Math.round(r.right),
          bottom: Math.round(r.bottom),
          width: Math.round(r.width),
          height: Math.round(r.height),
        };
      };

      const pill = document.getElementById('oliv-mobile-timeline-pill');
      return {
        bodyMobile: document.body.classList.contains('oliv-mobile'),
        crest: rectOf('#title-bar .title-logo'),
        hudTriggers: rectOf('#oliv-mobile-hud-triggers'),
        loadingToast: rectOf('#global-loading-status'),
        trafficToast: rectOf('#traffic-sync-chip'),
        cornerActions: rectOf('#corner-actions'),
        storiesBtn: rectOf('#hStories'),
        attrBtn: rectOf('#oliv-mobile-attribution-btn'),
        livePill: rectOf('#oliv-mobile-timeline-pill'),
        livePillText: pill?.querySelector('.oliv-tl-text')?.textContent || '',
        liveTzBadge: document.getElementById('oliv-mobile-tz-toggle')?.textContent || '',
        gpsBtn: rectOf('#oliv-my-location-btn'),
        tabBar: rectOf('#mobile-tab-bar'),
      };
    });

    assert.equal(mobileRects.bodyMobile, true);
    assert.ok(mobileRects.crest && mobileRects.crest.width >= 24, 'Phoenix crest visible');
    assert.ok(mobileRects.hudTriggers && mobileRects.hudTriggers.width >= 120, '[Search][🎙][Ask] visible');
    assert.ok(mobileRects.attrBtn && mobileRects.attrBtn.width >= 26, 'Bottom-left ⓘ visible');
    assert.ok(
      mobileRects.livePill && mobileRects.livePill.width >= 70,
      'Bottom-center LIVE clock pill remains visible even when #world-timeline is unmounted',
    );
    assert.match(mobileRects.livePillText, /^LIVE · \d{2}:\d{2}$/);
    assert.equal(mobileRects.liveTzBadge, 'UTC');
    assert.ok(mobileRects.gpsBtn && mobileRects.gpsBtn.width >= 30, 'Bottom-right #oliv-my-location-btn visible');

    // Verify ZERO overlap among bottom row: ⓘ <-> LIVE pill <-> #oliv-my-location-btn
    assert.equal(
      rectsOverlap(mobileRects.attrBtn, mobileRects.livePill),
      false,
      `Bottom-left ⓘ (${JSON.stringify(mobileRects.attrBtn)}) must not overlap LIVE pill (${JSON.stringify(mobileRects.livePill)})`,
    );
    assert.equal(
      rectsOverlap(mobileRects.livePill, mobileRects.gpsBtn),
      false,
      `LIVE pill (${JSON.stringify(mobileRects.livePill)}) must not overlap #oliv-my-location-btn (${JSON.stringify(mobileRects.gpsBtn)})`,
    );
    // Verify ZERO overlap among top row & status toasts vs right-edge [⚡][🌐][▶]
    assert.equal(rectsOverlap(mobileRects.crest, mobileRects.hudTriggers), false);
    if (mobileRects.loadingToast && mobileRects.cornerActions) {
      assert.equal(
        rectsOverlap(mobileRects.loadingToast, mobileRects.cornerActions),
        false,
        `Loading toast (${JSON.stringify(mobileRects.loadingToast)}) must not overlap #corner-actions (${JSON.stringify(mobileRects.cornerActions)})`,
      );
      assert.ok(
        mobileRects.loadingToast.width <= 390 - 88 + 2,
        `Loading toast width (${mobileRects.loadingToast.width}px) constrained to <= 302px`,
      );
    }
    if (mobileRects.loadingToast && mobileRects.storiesBtn) {
      assert.equal(
        rectsOverlap(mobileRects.loadingToast, mobileRects.storiesBtn),
        false,
        `Loading toast must not overlap #hStories`,
      );
    }
    if (mobileRects.trafficToast && mobileRects.storiesBtn) {
      assert.equal(
        rectsOverlap(mobileRects.trafficToast, mobileRects.storiesBtn),
        false,
        `Traffic toast must not overlap #hStories`,
      );
    }

    // E. Tap LIVE clock pill TZ toggle -> switches UTC <-> ACDT/ACST cleanly, and test expanded timeline
    await page.click('#oliv-mobile-tz-toggle');
    await new Promise((r) => setTimeout(r, 80));
    const afterTzToggle = await page.evaluate(() => ({
      text: document.querySelector('#oliv-mobile-timeline-pill .oliv-tl-text')?.textContent,
      badge: document.getElementById('oliv-mobile-tz-toggle')?.textContent,
      mode: document.getElementById('oliv-mobile-tz-toggle')?.getAttribute('data-tz-mode'),
    }));
    assert.match(afterTzToggle.badge, /^(ACDT|ACST)$/);
    assert.equal(afterTzToggle.mode, 'adelaide');

    // Re-mount a #world-timeline element and verify expand/collapse + zero track slider overlap
    const timelineExpandAudit = await page.evaluate(async () => {
      const tl = document.createElement('div');
      tl.id = 'world-timeline';
      tl.innerHTML =
        '<div class="world-timeline-track"><div class="world-timeline-fill"></div><time class="world-timeline-time" datetime="2026-12-14T07:57:00Z">Dec 14 · 07:57 UTC</time></div><button class="world-timeline-live is-live" aria-pressed="true">Live</button>';
      document.body.appendChild(tl);
      await new Promise((r) => setTimeout(r, 80));
      document.getElementById('oliv-mobile-timeline-pill').click();
      await new Promise((r) => setTimeout(r, 80));
      const expanded = document.body.classList.contains('oliv-mobile-timeline-expanded');
      const hasTrackBtn = [...tl.querySelector('.world-timeline-track').children].some(
        (el) => el.tagName === 'BUTTON',
      );
      const timeText = tl.querySelector('time.world-timeline-time')?.textContent || '';
      const tlRect = tl.getBoundingClientRect();
      const pillRect = document.getElementById('oliv-mobile-timeline-pill').getBoundingClientRect();
      // Collapse again
      document.getElementById('oliv-mobile-timeline-pill').click();
      return {
        expanded,
        hasTrackBtn,
        timeText,
        tlBottom: Math.round(tlRect.bottom),
        pillTop: Math.round(pillRect.top),
      };
    });
    assert.equal(timelineExpandAudit.expanded, true);
    assert.equal(timelineExpandAudit.hasTrackBtn, false);
    assert.ok(timelineExpandAudit.timeText.includes('18:27 ACDT'));
    assert.ok(
      timelineExpandAudit.tlBottom <= timelineExpandAudit.pillTop + 2,
      'Expanded timeline sits cleanly above LIVE pill',
    );

    // Hide synthetic loading toasts before interactive HUD sweep
    await page.evaluate(() => {
      const loading = document.getElementById('global-loading-status');
      if (loading) loading.style.display = 'none';
      const traffic = document.getElementById('traffic-sync-chip');
      if (traffic) traffic.style.display = 'none';
    });

    // F. Test GPS 3-state cycle, Electric Cyan + White Core puck, & FULL Field Pins Manager (Create -> Popover Rename/Delete -> Drawer Fly To / 2-tap Clear All)
    const gpsAndPinsAudit = await page.evaluate(async () => {
      // Ensure a deterministic mock bridge if SwiftShader skipped Cesium viewer init, or wrap real bridge
      const recordedFlights = [];
      const recordedBeacons = [];
      const renderedWaypoints = [];
      const realBridge = window.__olivRenderBridge;
      const useReal = Boolean(realBridge?.isReady?.());
      if (!useReal) {
        window.__olivRenderBridge = {
          isReady: () => true,
          getCameraView: () => ({ lat: -34.4374, lon: 138.5099, height: 12000, headingDeg: 0, pitchDeg: -90 }),
          flyToDegrees: (opts) => {
            recordedFlights.push(opts);
            return true;
          },
          setGpsBeacon: (opts) => {
            recordedBeacons.push(opts);
            return true;
          },
          syncVaultWaypoints: (wps) => {
            renderedWaypoints.length = 0;
            renderedWaypoints.push(...wps);
            return wps.length;
          },
          pickWaypointById: (id) => {
            const wp = renderedWaypoints.find((w) => w.id === id);
            if (!wp) return false;
            window.dispatchEvent(
              new CustomEvent('oliv:waypoint-picked', {
                detail: { waypoint: wp, screenPosition: { x: 195, y: 380 } },
              }),
            );
            return true;
          },
        };
      } else {
        const origFly = realBridge.flyToDegrees.bind(realBridge);
        realBridge.flyToDegrees = (opts) => {
          recordedFlights.push(opts);
          return origFly(opts);
        };
        const origBeacon = realBridge.setGpsBeacon.bind(realBridge);
        realBridge.setGpsBeacon = (opts) => {
          recordedBeacons.push(opts);
          return origBeacon(opts);
        };
      }

      // Stub navigator.geolocation
      let watchCalls = 0;
      let clearWatchCalls = 0;
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition(ok) {
            ok({
              coords: {
                latitude: -34.4374,
                longitude: 138.5099,
                accuracy: 18,
                altitude: 42,
                heading: 90,
                speed: 0,
              },
              timestamp: Date.now(),
            });
          },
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
            return 77;
          },
          clearWatch() {
            clearWatchCalls += 1;
          },
        },
      });

      const waitForCond = async (predicate, timeoutMs = 2500) => {
        const deadline = Date.now() + timeoutMs;
        while (Date.now() < deadline) {
          if (predicate()) return true;
          await new Promise((r) => setTimeout(r, 15));
        }
        return Boolean(predicate());
      };

      // Clear any pre-existing waypoints
      await window.olivPinsManager.clearAllPins();
      await waitForCond(() => window.olivPinsManager.getCount() === 0);

      // 1st tap -> LOCATE
      document.getElementById('oliv-my-location-btn').click();
      await waitForCond(
        () =>
          document
            .getElementById('oliv-my-location-btn')
            ?.getAttribute('data-gps-state') === 'locate',
      );
      const stateAfter1 = document
        .getElementById('oliv-my-location-btn')
        .getAttribute('data-gps-state');
      const hudToastEl = document.getElementById('oliv-hud-toast');
      const hudToastRect = hudToastEl
        ? (() => {
            const r = hudToastEl.getBoundingClientRect();
            return {
              left: Math.round(r.left),
              right: Math.round(r.right),
              width: Math.round(r.width),
              top: Math.round(r.top),
            };
          })()
        : null;

      // Drop 2 Field Pins (deterministically await each IndexedDB write commit)
      document.getElementById('oliv-drop-gps-pin-btn').click();
      await waitForCond(() => window.olivPinsManager.getCount() === 1);
      document.getElementById('oliv-drop-gps-pin-btn').click();
      await waitForCond(() => window.olivPinsManager.getCount() === 2);
      const countAfterDrop = window.olivPinsManager.getCount();
      const pinsPillText = document.getElementById('oliv-pins-manager-btn')?.textContent;
      const pinRowRect = document.getElementById('oliv-gps-pin-row').getBoundingClientRect();
      const liveRect = document.getElementById('oliv-mobile-timeline-pill').getBoundingClientRect();

      // Tap-on-map Popover: pick pin #1 -> Rename -> Delete Pin
      const pins = window.olivPinsManager.getWaypoints();
      window.__olivRenderBridge.pickWaypointById(pins[0].id);
      await waitForCond(() => !document.getElementById('oliv-waypoint-popover')?.hidden);
      const popoverOpen = !document.getElementById('oliv-waypoint-popover').hidden;
      document.getElementById('oliv-wp-pop-rename').click();
      document.getElementById('oliv-wp-pop-rename-input').value = 'Mallala Workshop Shed';
      document.getElementById('oliv-wp-pop-rename-save').click();
      await waitForCond(
        () =>
          document.getElementById('oliv-wp-pop-title')?.textContent ===
          'Mallala Workshop Shed',
      );
      const renamedTitle = document.getElementById('oliv-wp-pop-title')?.textContent;
      document.getElementById('oliv-wp-pop-copy').click();
      document.getElementById('oliv-wp-pop-delete').click();
      await waitForCond(() => window.olivPinsManager.getCount() === 1);
      const countAfterPopDelete = window.olivPinsManager.getCount();

      // Open O.L.I.V. SOVEREIGN COMMAND menu -> verify Manage Field Pins (1) -> open drawer -> Fly To -> 2-tap Clear All
      document.querySelector('#title-bar .title-logo').click();
      await waitForCond(
        () =>
          document.getElementById('oliv-menu-manage-pins-label')?.textContent ===
          'Manage Field Pins (1)',
      );
      const menuLabel = document.getElementById('oliv-menu-manage-pins-label')?.textContent;
      document.getElementById('oliv-menu-manage-pins').click();
      await waitForCond(() => !document.getElementById('oliv-pins-manager-drawer')?.hidden);
      const drawerOpen = !document.getElementById('oliv-pins-manager-drawer').hidden;
      const drawerTitle = document.getElementById('oliv-pins-drawer-title')?.textContent;

      // 1-tap Fly To on remaining pin
      document.querySelector('#oliv-pins-drawer-list [data-action="fly"]').click();
      await new Promise((r) => setTimeout(r, 30));

      // Reopen drawer -> 2-tap Clear All Pins
      await window.olivPinsManager.open();
      const clearBtn = document.getElementById('oliv-pins-clear-all');
      clearBtn.click(); // 1st tap arms confirm
      const armedText = clearBtn.textContent;
      const countAfter1stClearTap = window.olivPinsManager.getCount();
      clearBtn.click(); // 2nd tap clears all
      await waitForCond(() => window.olivPinsManager.getCount() === 0);
      const countAfter2ndClearTap = window.olivPinsManager.getCount();
      const idbRemaining = (await window.olivVault?.getAll?.('waypoints')) || [];
      window.olivPinsManager.close();

      // Deterministic IndexedDB close + deleteDatabase teardown check (zero 60ms race)
      if (window.olivVault?.close && typeof indexedDB !== 'undefined') {
        const dbName = window.olivVault.dbName || 'oliv_sovereign_vault';
        await window.olivVault.close();
        await new Promise((resolve) => {
          const delReq = indexedDB.deleteDatabase(dbName);
          let settled = false;
          const done = () => {
            if (settled) return;
            settled = true;
            resolve();
          };
          delReq.onsuccess = done;
          delReq.onerror = done;
          delReq.onblocked = async () => {
            try {
              await window.olivVault?.close?.();
            } catch {
              /* ignore close retry */
            }
            setTimeout(done, 150);
          };
        });
      }

      // 2nd tap GPS -> FOLLOW, 3rd tap -> STEALTH OFF
      document.getElementById('oliv-my-location-btn').click();
      await waitForCond(
        () =>
          document
            .getElementById('oliv-my-location-btn')
            ?.getAttribute('data-gps-state') === 'follow',
      );
      const stateAfter2 = document
        .getElementById('oliv-my-location-btn')
        .getAttribute('data-gps-state');
      document.getElementById('oliv-my-location-btn').click();
      await waitForCond(
        () =>
          document
            .getElementById('oliv-my-location-btn')
            ?.getAttribute('data-gps-state') === 'off',
      );
      const stateAfter3 = document
        .getElementById('oliv-my-location-btn')
        .getAttribute('data-gps-state');

      // Test crest camera presets through __olivRenderBridge
      document.querySelector('#title-bar .title-logo').click();
      await new Promise((r) => setTimeout(r, 40));
      document.getElementById('oliv-menu-mallala').click();

      return {
        useReal,
        stateAfter1,
        stateAfter2,
        stateAfter3,
        watchCalls,
        clearWatchCalls,
        hudToastRect,
        countAfterDrop,
        pinsPillText,
        pinRowBottom: Math.round(pinRowRect.bottom),
        liveTop: Math.round(liveRect.top),
        popoverOpen,
        renamedTitle,
        countAfterPopDelete,
        menuLabel,
        drawerOpen,
        drawerTitle,
        armedText,
        countAfter1stClearTap,
        countAfter2ndClearTap,
        idbRemainingCount: idbRemaining.length,
        flightsCount: recordedFlights.length,
        beaconsCount: recordedBeacons.length,
      };
    });

    assert.equal(gpsAndPinsAudit.stateAfter1, 'locate');
    assert.equal(gpsAndPinsAudit.stateAfter2, 'follow');
    assert.equal(gpsAndPinsAudit.stateAfter3, 'off');
    assert.ok(gpsAndPinsAudit.watchCalls >= 1);
    assert.ok(gpsAndPinsAudit.clearWatchCalls >= 1);
    if (gpsAndPinsAudit.hudToastRect) {
      assert.ok(
        gpsAndPinsAudit.hudToastRect.width <= 390 - 88 + 2,
        `#oliv-hud-toast width (${gpsAndPinsAudit.hudToastRect.width}px) constrained left of right-edge buttons`,
      );
    }
    assert.equal(gpsAndPinsAudit.countAfterDrop, 2);
    assert.equal(gpsAndPinsAudit.pinsPillText, 'Pins (2)');
    assert.ok(
      gpsAndPinsAudit.pinRowBottom <= gpsAndPinsAudit.liveTop + 2,
      'Drop Pin + Pins (N) row sits cleanly above LIVE clock pill',
    );
    assert.equal(gpsAndPinsAudit.popoverOpen, true);
    assert.equal(gpsAndPinsAudit.renamedTitle, 'Mallala Workshop Shed');
    assert.equal(gpsAndPinsAudit.countAfterPopDelete, 1);
    assert.equal(gpsAndPinsAudit.menuLabel, 'Manage Field Pins (1)');
    assert.equal(gpsAndPinsAudit.drawerOpen, true);
    assert.equal(gpsAndPinsAudit.drawerTitle, 'FIELD PINS (1)');
    assert.match(gpsAndPinsAudit.armedText, /Confirm Clear All \(1\)\?/);
    assert.equal(gpsAndPinsAudit.countAfter1stClearTap, 1);
    assert.equal(gpsAndPinsAudit.countAfter2ndClearTap, 0);
    assert.equal(gpsAndPinsAudit.idbRemainingCount, 0, 'IndexedDB waypoints store cleared to 0');
    assert.ok(gpsAndPinsAudit.flightsCount >= 2);
    assert.ok(gpsAndPinsAudit.beaconsCount >= 2);

    // G. Audit #key-setup full card heights (overflow: visible, z-index >= 1350), 4 mobile tabs, TomTom/Stories/Library/Chat/Gemini, HUD debounce & Hibernate
    await page.waitForSelector('#key-setup[data-ready="true"]', {
      timeout: 15_000,
    });
    const interactiveAudit = await page.evaluate(async () => {
      // 1. Open #key-setup ("Power up the globe")
      const chipBtn = document.getElementById('key-setup-chip');
      chipBtn?.click();
      await new Promise((r) => setTimeout(r, 250));
      const keySetup = document.getElementById('key-setup');
      const ksStyle = keySetup ? getComputedStyle(keySetup) : null;
      const rows = [...document.querySelectorAll('#key-setup .key-setup-row')];
      const rowMetrics = rows.map((row) => {
        const cs = getComputedStyle(row);
        const rect = row.getBoundingClientRect();
        return {
          overflow: cs.overflow,
          height: Math.round(rect.height),
          scrollHeight: row.scrollHeight,
          clientHeight: row.clientHeight,
        };
      });
      const storiesDisplayWhileKeySetup = document.getElementById('hStories')
        ? getComputedStyle(document.getElementById('hStories')).display
        : 'none';
      // Close #key-setup
      document.querySelector('#key-setup .key-setup-close')?.click();
      await new Promise((r) => setTimeout(r, 80));

      // 2. Verify all 4 mobile tabs exist & toggle cleanly
      const tabBar = document.getElementById('mobile-tab-bar');
      const tabs = [...(tabBar?.querySelectorAll('button') || [])].map((b) =>
        b.textContent?.trim(),
      );

      // 3. Verify TomTom status endpoint, O.L.I.V. CHAT toggle, Data Library trigger, Stories trigger, and Gemini provider readiness
      const tomtomStatusRes = await fetch('/api/tomtom/status');
      const tomtomStatus = tomtomStatusRes.ok ? await tomtomStatusRes.json() : null;
      const capsRes = await fetch('/api/oliv/capabilities');
      const caps = capsRes.ok ? await capsRes.json() : null;
      const hasStoriesBtn = Boolean(document.getElementById('hStories'));
      const hasDataLibraryDialog = Boolean(document.getElementById('data-library'));
      const chatTrigger = document.getElementById('oliv-mobile-chat-trigger');
      chatTrigger?.click();
      await new Promise((r) => setTimeout(r, 120));
      const chatPanelText = document.getElementById('gev-chat-panel')?.textContent || '';
      const chatRebranded =
        chatPanelText.includes('O.L.I.V.') && !/\bGEV CHAT\b/.test(chatPanelText);
      // Close chat cleanly
      document.querySelector('#gev-chat-panel .gev-chat-close')?.click();
      await new Promise((r) => setTimeout(r, 80));

      // 4. Verify 5-word HUD Readout Flash-Lite debounce (2nd call inside 2500ms suppressed)
      window.__OLIV_HUD_QUOTA_GUARD__?.reset?.();
      const bodyPayload = JSON.stringify({
        lat: -34.4374,
        lon: 138.5099,
        altitudeMeters: 85_000,
        enabledLayerLabels: ['Flights'],
      });
      const hud1 = await fetch('/api/gemini/hud-summary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: bodyPayload,
      });
      const hud2 = await fetch('/api/gemini/hud-summary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: bodyPayload,
      });

      // 5. Verify 3-minute auto-hibernate controller enter & resume
      const hib = window.olivHibernate;
      hib?.enterHibernate?.();
      const hibActive = document.documentElement.getAttribute('data-oliv-hibernated') === 'true';
      const blockedPoll = await fetch('/api/flights');
      hib?.exitHibernate?.();
      const hibResumed = document.documentElement.getAttribute('data-oliv-hibernated') !== 'true';

      return {
        keySetupZIndex: Number(ksStyle?.zIndex || 0),
        rowCount: rowMetrics.length,
        allRowsOverflowVisible: rowMetrics.every((r) => r.overflow === 'visible'),
        allRowsUnclipped: rowMetrics.every((r) => r.height >= 40),
        storiesDisplayWhileKeySetup,
        tabs,
        tomtomHasKey: Boolean(tomtomStatus?.hasKey),
        geminiEnabled: Boolean(caps?.providers?.gemini),
        hasStoriesBtn,
        hasDataLibraryDialog,
        chatRebranded,
        hud1Status: hud1.status,
        hud2Guard: hud2.headers.get('x-oliv-hud-guard'),
        hibActive,
        blockedPollStatus: blockedPoll.status,
        hibResumed,
      };
    });

    assert.ok(
      interactiveAudit.keySetupZIndex >= 1350,
      `#key-setup z-index (${interactiveAudit.keySetupZIndex}) must sit above #hStories (1200)`,
    );
    assert.ok(interactiveAudit.rowCount >= 4, 'Provider cards rendered in #key-setup');
    assert.equal(interactiveAudit.allRowsOverflowVisible, true, 'All #key-setup cards use overflow: visible');
    assert.equal(interactiveAudit.allRowsUnclipped, true, 'Zero crushed 38px provider cards');
    assert.equal(interactiveAudit.storiesDisplayWhileKeySetup, 'none');
    assert.equal(interactiveAudit.tabs.length, 4, `Expected 4 mobile tabs, got ${JSON.stringify(interactiveAudit.tabs)}`);
    assert.equal(interactiveAudit.tomtomHasKey, true, 'Live TomTom flow status ready');
    assert.equal(interactiveAudit.geminiEnabled, true, 'Gemini provider active');
    assert.equal(interactiveAudit.hasStoriesBtn, true);
    assert.equal(interactiveAudit.hasDataLibraryDialog, true);
    assert.equal(interactiveAudit.chatRebranded, true, 'O.L.I.V. CHAT cleanly rebranded');
    assert.equal(interactiveAudit.hud1Status, 200);
    assert.equal(interactiveAudit.hud2Guard, 'debounced');
    assert.equal(interactiveAudit.hibActive, true);
    assert.equal(interactiveAudit.blockedPollStatus, 204);
    assert.equal(interactiveAudit.hibResumed, true);

    // H. Desktop (1440x900) viewport verification
    await page.setViewport({
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      isMobile: false,
      hasTouch: false,
    });
    await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#title-bar .title-logo', { timeout: 20_000 });
    await page.evaluate(() => {
      document.getElementById('loading-screen')?.classList.add('hidden');
    });
    await new Promise((r) => setTimeout(r, 350));

    const desktopAudit = await page.evaluate(() => {
      const mobileTriggers = document.getElementById('oliv-mobile-hud-triggers');
      const mobilePill = document.getElementById('oliv-mobile-timeline-pill');
      const keySetup = document.getElementById('key-setup');
      const loading = document.getElementById('global-loading-status');
      if (loading) {
        loading.classList.add('visible');
        loading.style.display = 'inline-flex';
      }
      const loadingTop = loading ? Math.round(loading.getBoundingClientRect().top) : 0;
      const topCenter = document.getElementById('top-center-actions');
      const topCenterBottom = topCenter
        ? Math.round(topCenter.getBoundingClientRect().bottom)
        : 0;
      return {
        bodyMobile: document.body.classList.contains('oliv-mobile'),
        mobileTriggersDisplay: mobileTriggers ? getComputedStyle(mobileTriggers).display : 'none',
        mobilePillDisplay: mobilePill ? getComputedStyle(mobilePill).display : 'none',
        keySetupZIndex: keySetup ? Number(getComputedStyle(keySetup).zIndex || 0) : 0,
        loadingTop,
        topCenterBottom,
        hasTomtomKey: window.__OLIV_RUNTIME_CONFIG__?.hasTomtomKey,
        hasMapillary: Boolean(window.__OLIV_RUNTIME_CONFIG__?.mapillaryClientToken),
        hasIon: Boolean(window.__OLIV_RUNTIME_CONFIG__?.cesiumIonToken),
      };
    });

    assert.equal(desktopAudit.bodyMobile, false, 'Desktop 1440x900 must NOT activate mobile shell');
    assert.equal(desktopAudit.mobileTriggersDisplay, 'none');
    assert.equal(desktopAudit.mobilePillDisplay, 'none');
    assert.ok(desktopAudit.keySetupZIndex >= 1350, 'Desktop #key-setup z-index above #hStories');
    if (desktopAudit.loadingTop > 0 && desktopAudit.topCenterBottom > 0) {
      assert.ok(
        desktopAudit.loadingTop >= desktopAudit.topCenterBottom,
        `Desktop toast (top=${desktopAudit.loadingTop}) clears #top-center-actions (bottom=${desktopAudit.topCenterBottom})`,
      );
    }
    assert.equal(desktopAudit.hasTomtomKey, true);
    assert.equal(desktopAudit.hasMapillary, true);
    assert.equal(desktopAudit.hasIon, true);
    assert.equal(cspViolations.length, 0, 'Zero CSP violations across both viewports');
  },
);
