import assert from 'node:assert/strict';
import { hkdfSync } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';

import {
  HIBERNATE_DELAY_MS,
  installHibernateGuard,
} from '../../src/oliv/hibernateGuard.mjs';
import { installOlivMobileUx } from '../../src/oliv/mobileUx.js';
import {
  GPS_COARSE_ACCURACY_M,
  GPS_FLY_DEFAULT_ALTITUDE_M,
  GPS_QUERY_OPTIONS,
  formatCoarseAccuracyWarning,
  installMyLocationBeacon,
  resolveGpsFlyAltitude,
} from '../../src/oliv/myLocation.mjs';
import {
  OLIV_VAULT_DB_NAME,
  OLIV_VAULT_SCHEMA_VERSION,
  OLIV_VAULT_STORES,
  createSovereignVault,
  installSovereignVault,
} from '../../src/oliv/storageVault.mjs';
import * as clientTimeUtils from '../../src/oliv/timeUtils.mjs';
import {
  AUTH_LOCKOUT_WINDOW_SECONDS,
  AUTH_MAX_FAILED_ATTEMPTS,
  OLIV_SESSION_HKDF_INFO,
  OLIV_SESSION_HKDF_SALT,
  createAuthBruteForceLimiter,
  createSessionToken,
  deriveSessionHmacKey,
  verifyPasscodeTimingSafe,
  verifySessionToken,
} from './cloudAuthGate.mjs';
import { createCloudRunServer } from './cloudrunServer.mjs';
import {
  GEMINI_HUD_FLASH_LITE_MODEL,
  createGeminiHudSummaryHandler,
  resolveFlashLiteHudModel,
} from './geminiHudSummary.mjs';
import { createOpenWatersVesselsMiddleware } from './openWatersAis.mjs';
import * as serverTimeUtils from './timeUtils.mjs';
import {
  OLIV_CACHE_KEY_PREFIX,
  createUpstashCache,
  createUpstashRateLimiter,
  normalizeCacheKey,
} from './upstashCache.mjs';

globalThis.__OLIV_DISABLE_AUTOBOOT__ = true;
const {
  HUD_SUMMARY_MIN_PAN_KM,
  HUD_SUMMARY_SETTLE_MS,
  MALLALA_OVERHEAD_PRESET,
  SA_REGIONAL_PRESET,
  classifyAltitudeTier,
  createHudSummaryQuotaGuard,
  installCrestQuickMenu,
  installOlivFetchGuard,
} = await import('../../src/oliv/boot.js');

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));

function sendHttp({
  port,
  method = 'GET',
  reqPath = '/',
  headers = {},
  body = '',
}) {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      { hostname: '127.0.0.1', port, method, path: reqPath, headers },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.once('end', () =>
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        );
        res.once('error', reject);
      },
    );
    req.once('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

function makeMinimalDist(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'oliv-seal-dist-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(
    path.join(dir, 'index.html'),
    '<!doctype html><html><head><title>O.L.I.V. OMNI</title></head><body>OK</body></html>',
    'utf8',
  );
  return dir;
}

function createFakeViewer(initialHeight = 120_000) {
  const entityMap = new Map();
  const flyCalls = [];
  let renderRequests = 0;
  const viewer = {
    flyCalls,
    entityMap,
    get renderRequests() {
      return renderRequests;
    },
    camera: {
      positionCartographic: {
        latitude: (-34.9285 * Math.PI) / 180,
        longitude: (138.6007 * Math.PI) / 180,
        height: initialHeight,
      },
      flyTo(opts) {
        flyCalls.push(opts);
      },
    },
    entities: {
      add(spec) {
        entityMap.set(spec.id, spec);
        return spec;
      },
      removeById(id) {
        return entityMap.delete(id);
      },
      getById(id) {
        return entityMap.get(id) || null;
      },
    },
    scene: {
      requestRender() {
        renderRequests += 1;
      },
    },
  };
  viewer.renderBridge = {
    isReady: () => true,
    getCameraView: () => ({
      lat: -34.9285,
      lon: 138.6007,
      height: viewer.camera.positionCartographic.height,
      headingDeg: 0,
      pitchDeg: -90,
    }),
    flyToDegrees(opts) {
      flyCalls.push(opts);
      renderRequests += 1;
      return true;
    },
    setGpsBeacon({ lon, lat, accuracyMeters, headingDeg, visible } = {}) {
      entityMap.delete('oliv-user-gps-beacon');
      entityMap.delete('oliv-user-gps-accuracy');
      entityMap.delete('oliv-user-gps-heading');
      if (visible) {
        entityMap.set('oliv-user-gps-beacon', { id: 'oliv-user-gps-beacon', lon, lat });
        entityMap.set('oliv-user-gps-accuracy', {
          id: 'oliv-user-gps-accuracy',
          ellipse: { semiMajorAxis: Math.max(12, Number(accuracyMeters) || 25) },
        });
        if (Number.isFinite(headingDeg)) {
          entityMap.set('oliv-user-gps-heading', { id: 'oliv-user-gps-heading', headingDeg });
        }
      }
      renderRequests += 1;
      return true;
    },
    syncVaultWaypoints(list = []) {
      for (const id of [...entityMap.keys()]) {
        if (id.startsWith('oliv-waypoint-')) entityMap.delete(id);
      }
      for (const wp of list) {
        entityMap.set(`oliv-waypoint-${wp.id}`, wp);
      }
      renderRequests += 1;
      return list.length;
    },
  };
  return viewer;
}

function createMemoryIndexedDb() {
  const dbs = new Map();
  return {
    open(name, version) {
      const req = {
        result: null,
        error: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
      };
      queueMicrotask(() => {
        let entry = dbs.get(name);
        const needsUpgrade = !entry || entry.version < version;
        if (!entry) {
          entry = { version, stores: new Map() };
          dbs.set(name, entry);
        }
        const db = {
          name,
          version,
          objectStoreNames: {
            contains: (s) => entry.stores.has(s),
          },
          createObjectStore(storeName) {
            if (!entry.stores.has(storeName)) {
              entry.stores.set(storeName, new Map());
            }
          },
          transaction(storeName) {
            const tx = { oncomplete: null, onerror: null, onabort: null };
            const storeMap = entry.stores.get(storeName);
            const wrapReq = (fn) => {
              const opReq = { result: undefined, onsuccess: null, onerror: null };
              queueMicrotask(() => {
                try {
                  opReq.result = fn();
                  opReq.onsuccess?.();
                  tx.oncomplete?.();
                } catch (err) {
                  opReq.error = err;
                  opReq.onerror?.();
                  tx.onerror?.();
                }
              });
              return opReq;
            };
            tx.objectStore = () => ({
              get: (key) => wrapReq(() => storeMap.get(key)),
              put: (val) => wrapReq(() => {
                storeMap.set(val.id, structuredClone(val));
                return val.id;
              }),
              delete: (key) => wrapReq(() => storeMap.delete(key)),
              getAll: () => wrapReq(() => [...storeMap.values()].map((v) => structuredClone(v))),
              clear: () => wrapReq(() => storeMap.clear()),
            });
            return tx;
          },
          close() {},
        };
        req.result = db;
        if (needsUpgrade) {
          entry.version = version;
          req.onupgradeneeded?.();
        }
        req.onsuccess?.();
      });
      return req;
    },
  };
}

test('Step 1E.1: 3-minute auto-hibernate closes WS/polling/GPS, shows resume toast, and strictly bypasses Voice and 4K TV / ?tv=1', async () => {
  assert.equal(HIBERNATE_DELAY_MS, 180_000);

  // A. Standard hidden tab enters hibernate after delay, closes WS/EventSource, pauses timers/GPS, resumes on visible
  {
    const win = new Window({ url: 'https://oliv-sydney.a.run.app/' });
    let visibility = 'visible';
    Object.defineProperty(win.document, 'visibilityState', {
      get: () => visibility,
      configurable: true,
    });

    const closedSockets = [];
    const beacons = [];
    class FakeWebSocket {
      constructor(url) {
        this.url = url;
        this.readyState = 1;
        this.listeners = new Map();
      }
      addEventListener(type, fn) {
        this.listeners.set(type, fn);
      }
      close(code, reason) {
        this.readyState = 3;
        closedSockets.push({ url: this.url, code, reason });
        this.listeners.get('close')?.();
      }
    }
    win.WebSocket = FakeWebSocket;
    Object.defineProperty(win.navigator, 'sendBeacon', {
      value: (url) => {
        beacons.push(url);
        return true;
      },
      configurable: true,
    });

    const vault = installSovereignVault(win, { indexedDB: null });
    const guard = installHibernateGuard(win, {
      delayMs: 40,
      vault,
      toastDurationMs: 500,
    });
    let fetchCalls = 0;
    win.fetch = async () => {
      fetchCalls += 1;
      return new Response('{}', { status: 200 });
    };
    installOlivFetchGuard(win);

    // Open an active WS & register a GPS/feed hook + periodic poll timer
    const ws = new win.WebSocket('wss://ais.openwaters.io/v0/stream');
    assert.equal(ws.readyState, 1);

    let hookHibernated = 0;
    let hookResumed = 0;
    guard.registerHook({
      onHibernate: () => {
        hookHibernated += 1;
      },
      onResume: () => {
        hookResumed += 1;
      },
    });

    // Transition to hidden -> enters hibernate after 40ms
    visibility = 'hidden';
    win.document.dispatchEvent(new win.Event('visibilitychange'));
    await new Promise((r) => setTimeout(r, 75));

    assert.equal(guard.isHibernated(), true);
    assert.equal(
      win.document.documentElement.getAttribute('data-oliv-hibernated'),
      'true',
    );
    assert.equal(closedSockets.length, 1);
    assert.equal(closedSockets[0].url, 'wss://ais.openwaters.io/v0/stream');
    assert.equal(hookHibernated, 1);
    assert.ok(beacons.includes('/api/vessels/hibernate'));

    // Reconnect attempt during hibernate is short-circuited (no live socket opened)
    const reconnectWs = new win.WebSocket('wss://ais.openwaters.io/v0/stream');
    assert.equal(reconnectWs.readyState, 3);

    // Periodic live-feed GET polls are paused during hibernate (no Cloud Run CPU hit)
    const blockedRes = await win.fetch('/api/flights?lat=-34.9&lon=138.6');
    assert.equal(blockedRes.status, 204);
    assert.equal(fetchCalls, 0);

    // Return to visible -> immediate resume + RESUMING LIVE TELEMETRY toast
    visibility = 'visible';
    win.document.dispatchEvent(new win.Event('visibilitychange'));
    assert.equal(guard.isHibernated(), false);
    assert.equal(
      win.document.documentElement.hasAttribute('data-oliv-hibernated'),
      false,
    );
    assert.equal(hookResumed, 1);
    const toast = win.document.getElementById('oliv-hud-toast');
    assert.ok(toast);
    assert.equal(toast.textContent, 'RESUMING LIVE TELEMETRY');

    guard.disconnect();
  }

  // B. Bypass #1: Active Gemini Live Voice (data-oliv-hud-state="voice") NEVER hibernates
  {
    const win = new Window({ url: 'https://oliv-sydney.a.run.app/' });
    let visibility = 'visible';
    Object.defineProperty(win.document, 'visibilityState', {
      get: () => visibility,
      configurable: true,
    });
    win.document.documentElement.setAttribute('data-oliv-hud-state', 'voice');
    const guard = installHibernateGuard(win, { delayMs: 30, wrapTimers: false });

    visibility = 'hidden';
    win.document.dispatchEvent(new win.Event('visibilitychange'));
    await new Promise((r) => setTimeout(r, 70));
    assert.equal(
      guard.isHibernated(),
      false,
      'Voice Live must strictly bypass 3-minute auto-hibernate',
    );
    guard.disconnect();
  }

  // C. Bypass #2: Unattended / 4K TV Command Mode (?tv=1 or window.olivKeepAwake === true) NEVER hibernates
  {
    const win = new Window({ url: 'https://oliv-sydney.a.run.app/?tv=1' });
    let visibility = 'visible';
    Object.defineProperty(win.document, 'visibilityState', {
      get: () => visibility,
      configurable: true,
    });
    const guard = installHibernateGuard(win, { delayMs: 30, wrapTimers: false });
    assert.equal(guard.isKeepAwake(), true);
    assert.equal(win.olivKeepAwake, true);

    visibility = 'hidden';
    win.document.dispatchEvent(new win.Event('visibilitychange'));
    await new Promise((r) => setTimeout(r, 70));
    assert.equal(
      guard.isHibernated(),
      false,
      '?tv=1 Command Mode must strictly bypass auto-hibernate',
    );
    guard.disconnect();
  }

  // D. Server POST /api/vessels/hibernate immediately closes Open Waters AIS WS stream
  {
    const sockets = [];
    class FakeServerWs extends EventEmitter {
      constructor(url) {
        super();
        this.url = url;
        this.readyState = 1;
        this.closed = false;
        sockets.push(this);
        queueMicrotask(() => this.emit('open'));
      }
      send() {}
      close() {
        this.closed = true;
        this.readyState = 3;
      }
    }
    const middleware = createOpenWatersVesselsMiddleware({
      env: () => ({ OPENWATERS_API_KEY: 'ak1_test' }),
      webSocketImpl: FakeServerWs,
      enableStream: true,
      fetchImpl: async () =>
        new Response(JSON.stringify({ type: 'FeatureCollection', features: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    });

    // Seed stream via initial GET
    await new Promise((resolve) => {
      const res = {
        writeHead() {},
        end: () => resolve(),
      };
      void middleware(
        { method: 'GET', url: '/?south=-38&north=-32&west=135&east=141', headers: {} },
        res,
        () => resolve(),
      );
    });
    assert.equal(sockets.length, 1);
    assert.equal(sockets[0].closed, false);

    // POST /hibernate immediately closes outbound Open Waters WS
    let hibernateStatus = 0;
    await new Promise((resolve) => {
      const res = {
        writeHead(code) {
          hibernateStatus = code;
        },
        end: () => resolve(),
      };
      void middleware({ method: 'POST', url: '/hibernate', headers: {} }, res, () =>
        resolve(),
      );
    });
    assert.equal(hibernateStatus, 204);
    assert.equal(sockets[0].closed, true);
  }
});

test('Step 1E.2: Sovereign client-side GPS 3-state beacon, zero network coordinate egress, coarse VPN warning, and local vault pin drop', async () => {
  assert.deepEqual(GPS_QUERY_OPTIONS, {
    enableHighAccuracy: true,
    timeout: 10_000,
    maximumAge: 5_000,
  });
  assert.equal(resolveGpsFlyAltitude(50_000), GPS_FLY_DEFAULT_ALTITUDE_M);
  assert.equal(resolveGpsFlyAltitude(1_200), 1_200);
  assert.equal(formatCoarseAccuracyWarning(4_999), null);
  assert.match(
    formatCoarseAccuracyWarning(7_400),
    /COARSE NETWORK FIX \(±7\.4 km\) — GPS unavailable or VPN active/,
  );
  assert.match(
    formatCoarseAccuracyWarning(GPS_COARSE_ACCURACY_M + 7400),
    /COARSE NETWORK FIX \(±12 km\) — GPS unavailable or VPN active/,
  );

  const win = new Window({ url: 'https://oliv-sydney.a.run.app/' });
  const viewer = createFakeViewer(85_000);
  const vault = installSovereignVault(win, { indexedDB: null });

  // Spy on ALL network egress + console logs to prove ZERO GPS coordinate transmission
  const networkPayloads = [];
  win.fetch = async (url, init) => {
    networkPayloads.push(`${String(url)} ${String(init?.body || '')}`);
    return new Response('{}', { status: 200 });
  };
  Object.defineProperty(win.navigator, 'sendBeacon', {
    value: (url, data) => {
      networkPayloads.push(`${String(url)} ${String(data || '')}`);
      return true;
    },
    configurable: true,
  });

  let watchPosCalls = 0;
  let clearWatchCalls = 0;
  let activeWatchCb = null;
  const mockGeo = {
    watchPosition(success, _err, opts) {
      watchPosCalls += 1;
      assert.equal(opts.enableHighAccuracy, true);
      activeWatchCb = success;
      if (watchPosCalls === 1) {
        success({
          coords: {
            latitude: -34.43741,
            longitude: 138.50992,
            accuracy: 12_400, // Coarse fix triggers VPN/IP warning
            altitude: 42,
            heading: null,
            speed: 0,
          },
          timestamp: 1_765_000_000_000,
        });
      }
      return 77;
    },
    clearWatch(id) {
      clearWatchCalls += 1;
      assert.equal(id, 77);
      activeWatchCb = null;
    },
  };
  Object.defineProperty(win.navigator, 'geolocation', {
    value: mockGeo,
    configurable: true,
  });

  const gps = installMyLocationBeacon(win, {
    getRenderBridge: () => viewer.renderBridge,
    vault,
    longPressMs: 35,
  });

  // OFF on boot: 0% draw, null user location, zero geolocation calls
  assert.equal(gps.getState(), 'off');
  assert.equal(gps.getMode(), 'GPS_OFF');
  assert.equal(win.olivGetUserLocation(), null);
  assert.equal(watchPosCalls, 0);
  assert.equal(viewer.entityMap.size, 0);

  // State 1 (LIVE_FREE_EXPLORE — 1st tap): continuous watchPosition, beacon + meter-scaled accuracy circle, camera UNLOCKED (0 flyTo), coarse VPN warning
  const btn = win.document.getElementById('oliv-my-location-btn');
  assert.ok(btn);
  btn.click();
  assert.equal(gps.getState(), 'locate');
  assert.equal(gps.getMode(), 'LIVE_FREE_EXPLORE');
  assert.equal(watchPosCalls, 1);
  assert.equal(viewer.flyCalls.length, 0);
  assert.ok(viewer.entityMap.has('oliv-user-gps-beacon'));
  assert.ok(viewer.entityMap.has('oliv-user-gps-accuracy'));
  assert.equal(
    viewer.entityMap.get('oliv-user-gps-accuracy').ellipse.semiMajorAxis,
    12_400,
  );
  assert.match(
    win.document.getElementById('oliv-hud-toast').textContent,
    /COARSE NETWORK FIX \(±12 km\)/,
  );

  // State 2 (LIVE_FOLLOW_LOCK — 2nd tap): centres & follows live GPS + compass heading wedge + window.olivGetUserLocation()
  btn.click();
  assert.equal(gps.getState(), 'follow');
  assert.equal(gps.getMode(), 'LIVE_FOLLOW_LOCK');
  assert.ok(viewer.flyCalls.length >= 1);
  activeWatchCb({
    coords: {
      latitude: -34.43755,
      longitude: 138.51011,
      accuracy: 12,
      altitude: 44,
      heading: 92,
      speed: 3.1,
    },
    timestamp: 1_765_000_005_000,
  });
  const liveLoc = win.olivGetUserLocation();
  assert.equal(liveLoc.lat, -34.43755);
  assert.equal(liveLoc.lon, 138.51011);
  assert.equal(liveLoc.accuracy, 12);
  assert.equal(liveLoc.heading, 92);
  assert.equal(liveLoc.state, 'follow');
  assert.equal(liveLoc.mode, 'LIVE_FOLLOW_LOCK');
  assert.ok(viewer.entityMap.has('oliv-user-gps-heading'));

  // 1-tap Drop Pin at My GPS saves timestamped waypoint strictly into local olivVault
  const pinBtn = win.document.getElementById('oliv-drop-gps-pin-btn');
  assert.equal(pinBtn.hidden, false);
  const pinRecord = await gps.dropPin();
  assert.equal(pinRecord.lat, -34.43755);
  assert.equal(pinRecord.lon, 138.51011);
  const savedWaypoints = await vault.getAll('waypoints');
  assert.equal(savedWaypoints.length, 1);
  assert.equal(savedWaypoints[0].id, pinRecord.id);

  // State 3 (STEALTH OFF — 3rd tap): clearWatch, clear beacon/accuracy/heading, null user location
  btn.click();
  assert.equal(gps.getState(), 'off');
  assert.equal(gps.getMode(), 'GPS_OFF');
  assert.equal(clearWatchCalls, 1);
  assert.equal(win.olivGetUserLocation(), null);
  assert.equal(viewer.entityMap.has('oliv-user-gps-beacon'), false);
  assert.equal(viewer.entityMap.has('oliv-user-gps-accuracy'), false);
  assert.equal(viewer.entityMap.has('oliv-user-gps-heading'), false);
  assert.equal(pinBtn.hidden, true);

  // Long-press from LOCATE also immediately drops to STEALTH OFF
  btn.click();
  assert.equal(gps.getState(), 'locate');
  btn.dispatchEvent(new win.Event('pointerdown'));
  await new Promise((r) => setTimeout(r, 60));
  btn.dispatchEvent(new win.Event('pointerup'));
  assert.equal(gps.getState(), 'off');

  // Verify ZERO network egress ever carried user coordinates
  assert.equal(networkPayloads.length, 0);

  gps.disconnect();
});

test('Step 1E.3: Deterministic HKDF cookie persistence across scale-to-zero cold starts & IP brute-force HTTP 429 Retry-After: 900 lockout', async (t) => {
  const accessKey = 'sovereign-hkdf-secret-2026!';

  // 1. Exact HKDF-SHA256 derivation parity with crypto.hkdfSync
  const expectedHmacKey = Buffer.from(
    hkdfSync(
      'sha256',
      accessKey,
      OLIV_SESSION_HKDF_SALT,
      OLIV_SESSION_HKDF_INFO,
      32,
    ),
  );
  assert.deepEqual(deriveSessionHmacKey(accessKey), expectedHmacKey);
  assert.equal(verifyPasscodeTimingSafe(accessKey, accessKey), true);
  assert.equal(verifyPasscodeTimingSafe('wrong-key', accessKey), false);

  const distDir = makeMinimalDist(t);
  const runHost = 'oliv-seal-test.a.run.app';
  const envA = { K_SERVICE: 'oliv-omni', OLIV_ACCESS_KEY: accessKey };

  // 2. Cold-start persistence: cookie minted on Instance A survives complete server restart on Instance B
  const serverA = createCloudRunServer({
    distDir,
    env: () => envA,
    includeProviders: false,
  });
  serverA.listen(0, '127.0.0.1');
  await once(serverA, 'listening');
  const portA = serverA.address().port;

  const loginA = await sendHttp({
    port: portA,
    method: 'POST',
    reqPath: '/oliv-auth',
    headers: {
      host: runHost,
      'x-forwarded-for': '198.51.100.10',
      'content-type': 'application/json',
      'sec-fetch-site': 'same-origin',
    },
    body: JSON.stringify({ passcode: accessKey }),
  });
  assert.equal(loginA.status, 200);
  const cookiePair = String(loginA.headers['set-cookie']).split(';', 1)[0];
  await new Promise((r) => serverA.close(r));

  // Spin up completely fresh cold-start Instance B with same OLIV_ACCESS_KEY
  const serverB = createCloudRunServer({
    distDir,
    env: () => ({ K_SERVICE: 'oliv-omni', OLIV_ACCESS_KEY: accessKey }),
    includeProviders: false,
  });
  serverB.listen(0, '127.0.0.1');
  await once(serverB, 'listening');
  t.after(() => new Promise((r) => serverB.close(r)));
  const portB = serverB.address().port;

  const afterRestart = await sendHttp({
    port: portB,
    reqPath: '/',
    headers: { host: runHost, cookie: cookiePair },
  });
  assert.equal(
    afterRestart.status,
    200,
    'HKDF-signed 90-day session cookie must survive Cloud Run scale-to-zero restart',
  );
  assert.equal(
    verifySessionToken(cookiePair.split('=')[1], accessKey),
    true,
  );
  // Sanity: token signed with a different key is rejected
  const otherToken = createSessionToken('other-key-999');
  assert.equal(verifySessionToken(otherToken, accessKey), false);

  // 3. IP brute-force lockout (5 failed attempts -> HTTP 429 + Retry-After: 900)
  assert.equal(AUTH_MAX_FAILED_ATTEMPTS, 5);
  assert.equal(AUTH_LOCKOUT_WINDOW_SECONDS, 900);
  const attackerIp = '203.0.113.99';
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    const res = await sendHttp({
      port: portB,
      method: 'POST',
      reqPath: '/oliv-auth',
      headers: {
        host: runHost,
        'x-forwarded-for': attackerIp,
        'content-type': 'application/json',
        'sec-fetch-site': 'same-origin',
      },
      body: JSON.stringify({ passcode: `bad-guess-${attempt}` }),
    });
    assert.equal(res.status, 401, `Attempt ${attempt} should return 401`);
  }

  // 5th failed attempt triggers immediate HTTP 429 lockout with Retry-After: 900
  const fifth = await sendHttp({
    port: portB,
    method: 'POST',
    reqPath: '/oliv-auth',
    headers: {
      host: runHost,
      'x-forwarded-for': attackerIp,
      'content-type': 'application/json',
      'sec-fetch-site': 'same-origin',
    },
    body: JSON.stringify({ passcode: 'bad-guess-5' }),
  });
  assert.equal(fifth.status, 429);
  assert.equal(fifth.headers['retry-after'], '900');

  // Even a valid passcode from the locked-out IP stays 429 until window expires
  const lockedValid = await sendHttp({
    port: portB,
    method: 'POST',
    reqPath: '/oliv-auth',
    headers: {
      host: runHost,
      'x-forwarded-for': attackerIp,
      'content-type': 'application/json',
      'sec-fetch-site': 'same-origin',
    },
    body: JSON.stringify({ passcode: accessKey }),
  });
  assert.equal(lockedValid.status, 429);
  assert.equal(lockedValid.headers['retry-after'], '900');

  // A different IP is unaffected and logs in cleanly
  const cleanIpLogin = await sendHttp({
    port: portB,
    method: 'POST',
    reqPath: '/oliv-auth',
    headers: {
      host: runHost,
      'x-forwarded-for': '198.51.100.77',
      'content-type': 'application/json',
      'sec-fetch-site': 'same-origin',
    },
    body: JSON.stringify({ passcode: accessKey }),
  });
  assert.equal(cleanIpLogin.status, 200);

  // 4. Upstash Redis `oliv:ratelimit:*` backing with explicit 900s TTL
  const redisStore = new Map();
  const redisCommands = [];
  const upstashFetch = async (url, init) => {
    const href = String(url);
    if (init?.method === 'GET') {
      const key = decodeURIComponent(href.split('/get/')[1] || '');
      return Response.json({ result: redisStore.get(key) ?? null });
    }
    const cmd = JSON.parse(init.body);
    redisCommands.push(cmd);
    if (cmd[0] === 'INCR') {
      const next = (Number(redisStore.get(cmd[1])) || 0) + 1;
      redisStore.set(cmd[1], String(next));
      return Response.json({ result: next });
    }
    if (cmd[0] === 'EXPIRE') {
      return Response.json({ result: 1 });
    }
    if (cmd[0] === 'DEL') {
      redisStore.delete(cmd[1]);
      return Response.json({ result: 1 });
    }
    return Response.json({ result: 'OK' });
  };

  const upstashLimiter = createAuthBruteForceLimiter({
    env: () => ({
      UPSTASH_REDIS_REST_URL: 'https://redis.upstash.example',
      UPSTASH_REDIS_REST_TOKEN: 'upstash-token',
    }),
    fetchImpl: upstashFetch,
  });

  for (let i = 1; i <= 5; i += 1) {
    const outcome = await upstashLimiter.recordFailure('203.0.113.55');
    assert.equal(outcome.backend, 'upstash');
    assert.equal(outcome.lockedOut, i >= 5);
  }
  assert.equal(await upstashLimiter.isLockedOut('203.0.113.55'), true);
  assert.ok(
    redisCommands.some(
      (c) => c[0] === 'INCR' && c[1].startsWith('oliv:ratelimit:auth:'),
    ),
  );
  assert.ok(
    redisCommands.some(
      (c) =>
        c[0] === 'EXPIRE' &&
        c[1].startsWith('oliv:ratelimit:auth:') &&
        c[2] === '900',
    ),
  );
  await upstashLimiter.reset('203.0.113.55');
  assert.equal(await upstashLimiter.isLockedOut('203.0.113.55'), false);

  // Verify standalone createUpstashRateLimiter prefix guard
  const rawRl = createUpstashRateLimiter({
    env: () => ({
      UPSTASH_REDIS_REST_URL: 'https://redis.upstash.example',
      UPSTASH_REDIS_REST_TOKEN: 'upstash-token',
    }),
    keyPrefix: 'bad:prefix:',
    fetchImpl: upstashFetch,
  });
  assert.equal(rawRl.keyPrefix, 'oliv:ratelimit:');
});

test('Step 1E.4: Dual-tier storage — Upstash oliv:cache:* TTL namespace & oliv_sovereign_vault IndexedDB/localStorage backup round-trips', async () => {
  // 1. Upstash live-feed cache enforces oliv:cache:* prefix and explicit EX TTL
  const seenCommands = [];
  const cache = createUpstashCache({
    env: () => ({
      UPSTASH_REDIS_REST_URL: 'https://redis.upstash.example',
      UPSTASH_REDIS_REST_TOKEN: 'test-token',
    }),
    keyPrefix: 'unauthorized:prefix:', // Must be coerced back to oliv:cache:
    fetchImpl: async (_url, init) => {
      if (init?.body) seenCommands.push(JSON.parse(init.body));
      return Response.json({ result: 'OK' });
    },
  });
  assert.equal(cache.keyPrefix, OLIV_CACHE_KEY_PREFIX);
  assert.equal(normalizeCacheKey('flights:au'), 'oliv:cache:flights:au');
  assert.equal(
    normalizeCacheKey('oliv:cache:vessels:sa'),
    'oliv:cache:vessels:sa',
  );
  await cache.setJson('flights:au', { count: 42 }, 15);
  assert.deepEqual(seenCommands[0], [
    'SET',
    'oliv:cache:flights:au',
    JSON.stringify({ count: 42 }),
    'EX',
    '15',
  ]);

  // 2. Browser Sovereign Vault (IndexedDB driver) CRUD + JSON backup export/import across all 5 stores
  assert.equal(OLIV_VAULT_DB_NAME, 'oliv_sovereign_vault');
  assert.equal(OLIV_VAULT_SCHEMA_VERSION, 1);
  assert.deepEqual(OLIV_VAULT_STORES, [
    'preferences',
    'oph_containers',
    'watches',
    'waypoints',
    'ledgers',
  ]);

  const idb = createMemoryIndexedDb();
  const vault = createSovereignVault({ indexedDB: idb, localStorage: null });
  assert.equal(await vault.ready(), 'indexedDB');

  await vault.setPreference('custom_home', {
    lat: -34.4374,
    lon: 138.5099,
    heightM: 1800,
  });
  await vault.put('oph_containers', { id: 'oph-1', name: 'Phoenix 138' });
  await vault.put('watches', { id: 'watch-1', domain: 'solar' });
  await vault.put('waypoints', {
    id: 'wp-1',
    lat: -34.4374,
    lon: 138.5099,
    label: 'Mallala',
  });
  await vault.put('ledgers', { id: 'ledger-1', accuracy: 0.78 });

  const backupJson = await vault.exportBackupJson();
  const parsed = JSON.parse(backupJson);
  assert.equal(parsed.schema, 'oliv-sovereign-vault');
  assert.equal(parsed.version, 1);
  assert.equal(parsed.stores.waypoints.length, 1);

  // Import into a clean localStorage-fallback vault and verify lossless round-trip
  const win = new Window({ url: 'https://oliv-sydney.a.run.app/' });
  const fallbackVault = createSovereignVault({
    indexedDB: null,
    localStorage: win.localStorage,
  });
  assert.equal(fallbackVault.driver, 'localStorage');
  const imported = await fallbackVault.importBackup(backupJson, {
    merge: false,
  });
  assert.equal(imported.ok, true);
  assert.equal(imported.counts.preferences, 1);
  assert.equal(imported.counts.oph_containers, 1);
  assert.equal(imported.counts.watches, 1);
  assert.equal(imported.counts.waypoints, 1);
  assert.equal(imported.counts.ledgers, 1);
  assert.deepEqual(await fallbackVault.getPreference('custom_home'), {
    lat: -34.4374,
    lon: 138.5099,
    heightM: 1800,
  });

  // Invalid backup schema is rejected cleanly
  await assert.rejects(
    () => fallbackVault.importBackup('{"schema":"bad"}'),
    /Unrecognized O\.L\.I\.V\. vault backup schema/,
  );
  await vault.close();
});

test('Step 1E.5: Australia/Adelaide fractional offset (UTC+09:30 ACST / UTC+10:30 ACDT), DST cutovers, exact JDN math, and HUD clock toggle', async () => {
  // 1. Client/server parity
  assert.equal(
    serverTimeUtils.getAdelaideOffsetMinutes,
    clientTimeUtils.getAdelaideOffsetMinutes,
  );
  assert.equal(serverTimeUtils.dateToJdn, clientTimeUtils.dateToJdn);

  // 2. Winter ACST (UTC+09:30 = +570 min — NO integer-hour truncation!)
  const winter = clientTimeUtils.resolveAdelaideTime('2026-07-15T00:00:00Z');
  assert.equal(winter.offsetMinutes, 570);
  assert.equal(winter.offsetHours, 9.5);
  assert.equal(winter.offsetString, '+09:30');
  assert.equal(winter.abbreviation, 'ACST');
  assert.equal(winter.isDst, false);
  assert.equal(winter.hhmm, '09:30');

  // 3. Summer ACDT (UTC+10:30 = +630 min)
  const summer = clientTimeUtils.resolveAdelaideTime('2026-12-14T00:00:00Z');
  assert.equal(summer.offsetMinutes, 630);
  assert.equal(summer.offsetHours, 10.5);
  assert.equal(summer.offsetString, '+10:30');
  assert.equal(summer.abbreviation, 'ACDT');
  assert.equal(summer.isDst, true);
  assert.equal(summer.hhmm, '10:30');

  // 4. Exact DST transition boundaries in 2026 (first Sunday in Oct & first Sunday in Apr)
  const beforeSpringDst = clientTimeUtils.resolveAdelaideTime(
    '2026-10-03T16:29:59Z',
  );
  const afterSpringDst = clientTimeUtils.resolveAdelaideTime(
    '2026-10-03T16:30:00Z',
  );
  assert.equal(beforeSpringDst.abbreviation, 'ACST');
  assert.equal(beforeSpringDst.hhmmss, '01:59:59');
  assert.equal(afterSpringDst.abbreviation, 'ACDT');
  assert.equal(afterSpringDst.hhmmss, '03:00:00');

  const beforeFallDst = clientTimeUtils.resolveAdelaideTime(
    '2026-04-04T16:29:59Z',
  );
  const afterFallDst = clientTimeUtils.resolveAdelaideTime(
    '2026-04-04T16:30:00Z',
  );
  assert.equal(beforeFallDst.abbreviation, 'ACDT');
  assert.equal(beforeFallDst.hhmmss, '02:59:59');
  assert.equal(afterFallDst.abbreviation, 'ACST');
  assert.equal(afterFallDst.hhmmss, '02:00:00');

  // 5. Exact astronomical Julian Day Number (JDN) without UTC-midnight drift
  assert.equal(
    clientTimeUtils.gregorianToJdn(2000, 1, 1, { hour: 12 }),
    2_451_545.0,
  );
  assert.equal(
    clientTimeUtils.dateToJdn('1970-01-01T00:00:00Z'),
    2_440_587.5,
  );
  // Historical Julian -> Gregorian reform: 1582-10-04 Julian immediately precedes 1582-10-15 Gregorian
  const julianLast = clientTimeUtils.calendarToJdn(1582, 10, 4, {
    hour: 12,
    calendar: 'historical',
  });
  const gregorianFirst = clientTimeUtils.calendarToJdn(1582, 10, 15, {
    hour: 12,
    calendar: 'historical',
  });
  assert.equal(julianLast, 2_299_160.0);
  assert.equal(gregorianFirst, 2_299_161.0);
  assert.equal(gregorianFirst - julianLast, 1);

  // Near-midnight round-trip preserves exact UTC date/time
  const nearMidnight = '2026-12-13T23:45:30Z';
  const jdn = clientTimeUtils.dateToJdn(nearMidnight);
  const back = clientTimeUtils.jdnToCalendarDate(jdn);
  assert.equal(back.year, 2026);
  assert.equal(back.month, 12);
  assert.equal(back.day, 13);
  assert.equal(back.hour, 23);
  assert.equal(back.minute, 45);
  assert.equal(back.second, 30);

  // 6. Tap-to-toggle mobile & desktop LIVE clock pill persisted in olivVault
  const win = new Window({ width: 390, height: 844 });
  win.matchMedia = (q) => ({
    matches: q.includes('767.98'),
    addEventListener() {},
    removeEventListener() {},
  });
  win.document.body.className = 'mobile-shell';
  win.document.body.innerHTML = `
    <div id="world-timeline">
      <time class="world-timeline-time" datetime="2026-12-13T10:35:00Z">Dec 13 · 10:35 UTC</time>
      <button class="world-timeline-live is-live" aria-pressed="true">Live</button>
    </div>
  `;
  const vault = installSovereignVault(win, { indexedDB: null });
  const ux = installOlivMobileUx(win);

  const tlText = win.document.querySelector(
    '#oliv-mobile-timeline-pill .oliv-tl-text',
  );
  const tzChip = win.document.getElementById('oliv-mobile-tz-toggle');
  assert.equal(tlText.textContent, 'LIVE · 10:35');
  assert.equal(tzChip.textContent, 'UTC');

  // Tap timezone badge -> switches cleanly to single-time 21:05 + gold [ACDT] badge and persists to olivVault
  tzChip.click();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(ux.getClockTimezone(), 'adelaide');
  assert.equal(tlText.textContent, 'LIVE · 21:05');
  assert.equal(tzChip.textContent, 'ACDT');
  assert.equal(tzChip.getAttribute('data-tz-mode'), 'adelaide');
  assert.equal(await vault.getPreference('clock_tz_mode'), 'adelaide');

  // Tapping timezone chip must NOT expand the timeline scrubber
  assert.equal(
    win.document.body.classList.contains('oliv-mobile-timeline-expanded'),
    false,
  );
  ux.disconnect();
});

test('Step 1E.6: Phoenix crest quick menu, HUD quota guard (debounce/pan/Flash-Lite), and mobile #key-setup wrapping & z-index above [▶]', async () => {
  // 1. Phoenix crest quick menu (SA Regional, Mallala Overhead, local-only Custom Home, Keep-Awake, Vault JSON Export)
  const win = new Window({
    url: 'https://oliv-sydney.a.run.app/',
    width: 390,
    height: 844,
  });
  win.matchMedia = (q) => ({
    matches: q.includes('767.98'),
    addEventListener() {},
    removeEventListener() {},
  });
  win.document.body.className = 'mobile-shell';
  let homeTapCount = 0;
  win.document.body.innerHTML = `
    <div id="title-bar">
      <h1><button type="button" class="title-logo brand-logo"></button></h1>
    </div>
    <div id="gev-stories"><button id="hPop">▶</button></div>
    <aside id="key-setup" class="visible">
      <div class="key-setup-rows">
        <section class="key-setup-row">
          <div class="key-setup-row-head">
            <strong>GOOGLE MAPS</strong>
            <span class="key-setup-exposed">BROWSER-SIDE</span>
            <span class="key-setup-external">CONFIGURED EXTERNALLY</span>
            <a class="key-setup-get" href="#">MANAGE ↗</a>
          </div>
          <div class="key-setup-cloud-auth">
            <span class="key-setup-cloud-auth-state">VOICE AUTH · API KEY</span>
            <button class="key-setup-cloud-auth-toggle">USE CHATGPT OAUTH</button>
          </div>
        </section>
      </div>
    </aside>
  `;
  const logoBtn = win.document.querySelector('#title-bar .title-logo');
  logoBtn.addEventListener('click', () => {
    homeTapCount += 1;
  });

  const viewer = createFakeViewer(12_000);
  const vault = installSovereignVault(win, { indexedDB: null });
  const hibernateGuard = installHibernateGuard(win, {
    delayMs: 180_000,
    vault,
    wrapTimers: false,
    wrapSockets: false,
  });
  const menu = installCrestQuickMenu(win, {
    getRenderBridge: () => viewer.renderBridge,
    vault,
    hibernateGuard,
  });

  // 1-tap on Phoenix crest opens O.L.I.V. SOVEREIGN COMMAND and suppresses upstream globe reset
  logoBtn.click();
  assert.equal(homeTapCount, 0);
  const menuEl = win.document.getElementById('oliv-crest-menu');
  assert.equal(menuEl.hidden, false);

  // Dedicated trigger toggles it closed and back open cleanly
  const trigger = win.document.getElementById('oliv-crest-menu-trigger');
  assert.ok(trigger);
  trigger.click();
  assert.equal(menuEl.hidden, true);
  trigger.click();
  assert.equal(menuEl.hidden, false);

  // SA Regional & Mallala Overhead flyTo presets
  assert.deepEqual(SA_REGIONAL_PRESET, {
    lat: -34.4374,
    lon: 138.5099,
    heightM: 85_000,
  });
  assert.deepEqual(MALLALA_OVERHEAD_PRESET, {
    lat: -34.4374,
    lon: 138.5099,
    heightM: 1_800,
  });
  win.document.getElementById('oliv-menu-sa-regional').click();
  assert.equal(viewer.flyCalls.length, 1);
  trigger.click();
  win.document.getElementById('oliv-menu-mallala').click();
  assert.equal(viewer.flyCalls.length, 2);

  // Set Current View as Custom Home -> stored strictly in local olivVault -> Jump to Custom Home flies there
  const savedHome = await menu.setCurrentViewAsCustomHome();
  assert.ok(savedHome);
  assert.ok(Math.abs(savedHome.lat - -34.9285) < 0.001);
  assert.deepEqual(await vault.getPreference('custom_home'), savedHome);
  assert.equal(await menu.jumpToCustomHome(), true);
  assert.equal(viewer.flyCalls.length, 3);

  // 4K TV / Keep-Awake toggle inside menu updates hibernateGuard + vault
  trigger.click();
  win.document.getElementById('oliv-menu-keep-awake').click();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(hibernateGuard.isKeepAwake(), true);
  assert.equal(await vault.getPreference('keep_awake'), true);

  // 2. Mobile < 768px Provider Settings (#key-setup) wrapping & z-index layering above [▶]
  const ux = installOlivMobileUx(win);
  assert.equal(
    win.document.body.classList.contains('oliv-mobile-keysetup-open'),
    true,
  );
  const css = win.document.getElementById('oliv-mobile-ux-styles').textContent;
  assert.match(
    css,
    /body\.oliv-mobile #key-setup\s*\{[\s\S]*z-index:\s*1350 !important;[\s\S]*overflow-x:\s*hidden !important;/,
  );
  assert.match(
    css,
    /body\.oliv-mobile #key-setup \.key-setup-row-head,[\s\S]*flex-wrap:\s*wrap !important;/,
  );
  assert.match(
    css,
    /body\.oliv-mobile:is\(\.oliv-mobile-chat-open,\s*\.oliv-mobile-library-open,\s*\.oliv-mobile-keysetup-open\) :is\([\s\S]*#gev-stories,[\s\S]*#hStories,[\s\S]*#hPop,[\s\S]*#view-switcher/,
  );

  // 3. Client HUD Quota Guard (>= 2500ms debounce, < 5km same-tier pan skip, hidden/hibernated suppression)
  assert.equal(HUD_SUMMARY_SETTLE_MS, 2_500);
  assert.equal(HUD_SUMMARY_MIN_PAN_KM, 5);
  assert.equal(classifyAltitudeTier(20_000), 'local');
  assert.equal(classifyAltitudeTier(250_000), 'regional');
  assert.equal(classifyAltitudeTier(2_500_000), 'orbital');

  let clockMs = 10_000;
  const quotaGuard = createHudSummaryQuotaGuard({ now: () => clockMs });
  // Hidden / hibernated suppressed
  assert.equal(
    quotaGuard.evaluate({ visibilityState: 'hidden' }).allow,
    false,
  );
  assert.equal(quotaGuard.evaluate({ hibernated: true }).allow, false);
  // First visible call allowed
  const firstEval = quotaGuard.evaluate({
    bodyString: JSON.stringify({ lat: -34.9, lon: 138.6, altitude: 85_000 }),
  });
  assert.equal(firstEval.allow, true);
  quotaGuard.recordDispatched(
    firstEval.context,
    { summary: 'ADELAIDE CLEAR SKIES', feedState: 'live' },
    firstEval.dispatchedAt,
  );
  // Within 2500ms settle window -> debounced
  clockMs += 1_500;
  assert.equal(
    quotaGuard.evaluate({
      bodyString: JSON.stringify({ lat: -33.8, lon: 151.2, altitude: 85_000 }),
    }).reason,
    'debounced',
  );
  // After 2500ms, < 5 km pan at same altitude tier -> skipped
  clockMs += 2_000;
  assert.equal(
    quotaGuard.evaluate({
      bodyString: JSON.stringify({ lat: -34.91, lon: 138.61, altitude: 90_000 }),
    }).reason,
    'pan-under-threshold',
  );
  // >= 5 km pan after settle window -> allowed
  assert.equal(
    quotaGuard.evaluate({
      bodyString: JSON.stringify({ lat: -34.43, lon: 138.51, altitude: 90_000 }),
    }).allow,
    true,
  );
  // Different altitude tier (orbital) even at same lat/lon -> allowed
  assert.equal(
    quotaGuard.evaluate({
      bodyString: JSON.stringify({
        lat: -34.9,
        lon: 138.6,
        altitude: 2_500_000,
      }),
    }).allow,
    true,
  );

  // 4. Server geminiHudSummary strictly locks background HUD readouts to Flash-Lite tier
  assert.equal(resolveFlashLiteHudModel(''), GEMINI_HUD_FLASH_LITE_MODEL);
  assert.equal(
    resolveFlashLiteHudModel('gemini-2.5-pro'),
    GEMINI_HUD_FLASH_LITE_MODEL,
  );
  assert.equal(
    resolveFlashLiteHudModel('gemini-2.5-flash-lite'),
    'gemini-2.5-flash-lite',
  );
  const calledEndpoints = [];
  const hudHandler = createGeminiHudSummaryHandler({
    env: () => ({
      GEMINI_API_KEY: 'AQ.test_key_value',
      GEMINI_CHAT_MODEL: 'gemini-2.5-pro',
      GEMINI_HUD_SUMMARY_MODEL: 'gemini-2.5-pro',
    }),
    fetchImpl: async (url) => {
      calledEndpoints.push(String(url));
      return Response.json({
        candidates: [
          {
            content: {
              parts: [
                { text: JSON.stringify({ summary: 'ADELAIDE CLEAR', feedState: 'live' }) },
              ],
            },
          },
        ],
      });
    },
  });
  await new Promise((resolve) => {
    const req = new EventEmitter();
    req.method = 'POST';
    req.url = '/';
    req.headers = {
      host: 'localhost:4173',
      origin: 'http://localhost:4173',
      'sec-fetch-site': 'same-origin',
    };
    req.socket = { remoteAddress: '127.0.0.1' };
    const res = {
      statusCode: 200,
      headers: {},
      setHeader(k, v) {
        this.headers[k] = v;
      },
      end: () => resolve(),
    };
    void hudHandler(req, res);
    queueMicrotask(() => {
      req.emit('data', Buffer.from(JSON.stringify({ locale: 'en' })));
      req.emit('end');
    });
  });
  assert.equal(calledEndpoints.length, 1);
  assert.match(calledEndpoints[0], /flash-lite:generateContent$/);

  menu.disconnect();
  ux.disconnect();
  hibernateGuard.disconnect();
});

test('Step 1E.7: .github/workflows/upstream-sync.yml pins Node 24, fetch-depth 0, workflow_dispatch, boundary/integrity/guardrail gates, and never auto-merges main', () => {
  const workflow = readFileSync(
    path.join(REPO_ROOT, '.github', 'workflows', 'upstream-sync.yml'),
    'utf8',
  );
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /fetch-depth:\s*0/);
  assert.match(workflow, /node-version:\s*['"]24['"]/);
  assert.match(workflow, /npm run check:boundaries/);
  assert.match(workflow, /node src\/oliv\/verifyIntegrity\.mjs/);
  assert.match(workflow, /server\/oliv\/\*\.test\.mjs/);
  assert.match(workflow, /gh pr create/);
  assert.equal(
    /git push[^\n]*:main\b|git push origin main\b/.test(workflow),
    false,
    'upstream-sync.yml must NEVER push or auto-merge directly to main',
  );
});
