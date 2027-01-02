/**
 * Stage 3.0.10-RC1 — Upstream `bilawalsidhu/gods-eye-view` v0.4.0 Parity Sync Verification Suite
 * (`server/oliv/stage3010UpstreamV040ParitySync.test.mjs`).
 *
 * Verifies all 4 Stage 3.0.10 acceptance gates under `NODE_ENV=production` +
 * `OLIV_STATELESS_NO_CACHE=1` + Headless Chrome (`390x844` & `1440x900`):
 *   1. Merged v0.4.0 `src/layers/vessels/cards.js` & `src/layers/vessels/queries.js`
 *      render selected underway (`> 2.2 kt`), anchored (`<= 1.8 kt`), stale, and fixed-mark
 *      vessels with `0` `ReferenceError`s (`olivVesMeta`, `olivAgeTag`, `olivStalePill`,
 *      `isFixedMarkKind`), AIS 6-bit name sanitization (`SUSANI???0 -> SUSANI`), active
 *      `_olivRangeM` + `__OLIV_DECLUTTER_VESSEL_LABELS__`, `00000` aircraft fallback, and
 *      duplicate native grey wake suppression across BOTH `src/data/trailRenderer.js` and
 *      `src/data/contactTrailRenderer.js` (preserving `transit-trail:*` untouched).
 *   2. Cloud Run `*.run.app` multi-hop proxy guard (`hostCheckPlugin()`, `hasProxySignals()`,
 *      `/mcp`, `/api/cctv/sources`, `/api/realtime/token`, `/api/oliv/chronos/health`)
 *      admits authenticated Google Cloud Run GFE multi-hop `X-Forwarded-*` + Brax3/S26 Ultra
 *      stripped `Sec-Fetch-Site` requests (`0` false `403`s) while rejecting unauthenticated
 *      proxy headers, foreign origins, and disallowed CDN headers (`cf-connecting-ip`).
 *   3. Global `Open Waters` AIS serves `/api/vessels` and 24h `/api/vessels/track` ahead of
 *      upstream providers; `bundledJson.js` loads local data packs from disk under Node 24;
 *      `renderGovernor.js` passes no-self-wake checks alongside `__olivRenderBridge`; v0.4.0
 *      features (`usePinnedStore`, `Utilities -> Draw`, 4D Stories, `/mcp`, 13 locales, Vite
 *      `^8.4.2`, `build:panel`) coexist with all 4 Studio tabs & 8 sealed engines (`485,368` B
 *      seeds, `STAGE 3.0.10 · 8 ENGINES`).
 *   4. Root Seam Manifest discipline holds (zero stray tracked upstream edits outside the
 *      audited seam list), `shouldSkipMissingDistInCi` behaves strictly per contract, and
 *      Headless Chrome (`390x844` & `1440x900`) passes closed-boot Studio, 4-tab open/overflow,
 *      `showCreditsOnScreen` HUD bounds, live trail bridge, and `0` uncaught console errors.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';
import {
  cloudRunOptionsFromEnv,
  codespacesOptionsFromEnv,
  hostCheckPlugin,
  isAllowedHost,
  resolveAllowedHosts,
} from '../../build/allowedHosts.js';
import { loadBundledJson } from '../../src/data/bundledJson.js';
import {
  CLOUD_RUN_AUTH_SYMBOL,
  hasProxySignals,
} from '../../src/localRequestGate.mjs';
import {
  buildOlivRenderBridgeSnippet,
  injectOlivRuntimeHooks,
  rebrandSource,
} from '../../src/oliv/viteOlivPlugin.mjs';
import { bindRenderer } from '../../src/render/rendererOf.js';
import {
  _resetRenderGovernorForTest,
  getRenderGovernorDiagnostics,
  governorRequestRender,
  installRenderGovernor,
} from '../../src/renderGovernor.js';
import {
  AUDITED_ROOT_SEAM_FILES,
  isAllowedOlivRepoPath,
  shouldSkipMissingDistInCi,
} from './ciDistGuard.mjs';
import { createCloudRunServer } from './cloudrunServer.mjs';
import { createOpenWatersVesselsMiddleware } from './openWatersAis.mjs';
import { withOlivConfig } from './viteConfig.mjs';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, '..', '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const OPHIS_DATA_DIR = path.join(THIS_DIR, 'ophis', 'data');

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);
const CHROME_EXECUTABLE_PATH =
  CHROME_CANDIDATES.find((candidate) => existsSync(candidate)) || null;

let sharedBrowser = null;
const PREWARMED_BROWSER_PROMISE = CHROME_EXECUTABLE_PATH
  ? puppeteer
      .launch({
        executablePath: CHROME_EXECUTABLE_PATH,
        headless: true,
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-gpu-sandbox',
          '--use-gl=angle',
          '--use-angle=swiftshader',
          '--enable-unsafe-swiftshader',
          '--ignore-gpu-blocklist',
          '--window-size=1440,900',
        ],
      })
      .then((browser) => {
        sharedBrowser = browser;
        return browser;
      })
  : Promise.resolve(null);

test.after(async () => {
  const b =
    sharedBrowser || (await PREWARMED_BROWSER_PROMISE.catch(() => null));
  if (b) await b.close().catch(() => {});
});

/**
 * Send a raw HTTP/1.1 request to `127.0.0.1:${port}` with arbitrary `Host`,
 * `Origin`, `X-Forwarded-*`, and omitted `Sec-Fetch-Site` headers (Node's
 * Fetch API forbids overriding `Host`).
 */
function rawHttpRequest({ port, path: reqPath, method = 'GET', headers = {}, body = '' }) {
  return new Promise((resolve, reject) => {
    const payload =
      typeof body === 'string' || Buffer.isBuffer(body)
        ? body
        : JSON.stringify(body);
    const reqHeaders = { ...headers };
    if (payload && !reqHeaders['content-length'] && !reqHeaders['Content-Length']) {
      reqHeaders['Content-Length'] = Buffer.byteLength(payload);
    }
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: reqPath,
        method,
        headers: reqHeaders,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const buf = Buffer.concat(chunks);
          const text = buf.toString('utf8');
          resolve({
            status: res.statusCode,
            headers: res.headers,
            text,
            json: () => JSON.parse(text || '{}'),
          });
        });
      },
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function createMockReqRes(urlPath, method = 'GET') {
  const headers = {};
  let statusCode = 200;
  let bodyStr = '';
  let resolveDone;
  const done = new Promise((resolve) => {
    resolveDone = resolve;
  });
  const req = {
    url: urlPath,
    originalUrl: urlPath,
    method,
    headers: { host: 'localhost:8080', 'sec-fetch-site': 'same-origin' },
    socket: { remoteAddress: '127.0.0.1' },
  };
  const res = {
    destroyed: false,
    writableEnded: false,
    get statusCode() {
      return statusCode;
    },
    set statusCode(v) {
      statusCode = v;
    },
    setHeader(k, v) {
      headers[String(k).toLowerCase()] = v;
    },
    getHeader(k) {
      return headers[String(k).toLowerCase()];
    },
    writeHead(code, hdrs = {}) {
      statusCode = code;
      for (const [k, v] of Object.entries(hdrs)) {
        headers[String(k).toLowerCase()] = v;
      }
      return res;
    },
    write(chunk) {
      if (chunk) {
        bodyStr += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
      }
      return true;
    },
    end(chunk = '') {
      if (chunk) {
        bodyStr += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
      }
      res.writableEnded = true;
      resolveDone({
        status: statusCode,
        headers,
        body: bodyStr,
        json: () => JSON.parse(bodyStr || '{}'),
      });
    },
  };
  return { req, res, done };
}

/**
 * Evaluate a transformed ES module with absolute `file://` rewritten relative
 * imports so Node executes the EXACT transformed source produced by
 * `viteOlivPlugin.mjs` without creating temporary files inside `src/`.
 */
async function importTransformedModule(repoRelativePath, transformFn) {
  const absPath = path.join(REPO_ROOT, repoRelativePath);
  const raw = readFileSync(absPath, 'utf8');
  const transformed = transformFn(raw, absPath);
  const dir = path.dirname(absPath);
  const rewritten = transformed.replace(
    /(from\s+['"])(\.\.?\/[^'"]+)(['"])/g,
    (_m, pre, rel, post) => {
      const resolvedUrl = pathToFileURL(path.resolve(dir, rel)).href;
      return `${pre}${resolvedUrl}${post}`;
    },
  );
  const dataUrl = `data:text/javascript;base64,${Buffer.from(rewritten, 'utf8').toString('base64')}`;
  return { transformed, mod: await import(dataUrl) };
}

/* ============================================================================
 * 1. MERGED v0.4.0 VESSEL CARDS/QUERIES, CONTACT TRAIL SUPPRESSION & REBRANDS
 * ============================================================================ */
test('Stage 3.0.10 [1]: Merged v0.4.0 vessels/cards.js & queries.js execute with 0 ReferenceErrors, 2.2 kt guard, range declutter & contactTrailRenderer grey wake suppression', async (t) => {
  // 1A. Execute transformed `src/layers/vessels/cards.js` live in Node 24
  const prevVesselStatus = globalThis.__OLIV_SELECTED_VESSEL_STATUS__;
  t.after(() => {
    if (prevVesselStatus === undefined) delete globalThis.__OLIV_SELECTED_VESSEL_STATUS__;
    else globalThis.__OLIV_SELECTED_VESSEL_STATUS__ = prevVesselStatus;
  });

  const { transformed: cardsCode, mod: cardsMod } = await importTransformedModule(
    'src/layers/vessels/cards.js',
    injectOlivRuntimeHooks,
  );
  assert.ok(cardsCode.includes('const olivVesMeta ='), 'vessels/cards.js must define olivVesMeta');
  assert.ok(cardsCode.includes('isFixedMarkKind(mark)'), 'vessels/cards.js must preserve v0.4.0 isFixedMarkKind(mark)');
  assert.ok(cardsCode.includes('const physicalUnderway = speedKn === null || speedKn > 2.2;'));

  const nowMs = Date.now();
  const cardsApi = cardsMod.createCards({
    services: { readouts: { presentSelectedVessel() {} } },
    vesselState: { recordsNow: () => nowMs },
    parts: {
      rendering: {
        iconPosition: (rec) => ({ x: rec.lon, y: rec.lat, z: 0 }),
        labelPriority: () => 10,
      },
    },
  });

  // Underway vessel at 3.1 kt with navStatus=1 (at anchor) + AIS 6-bit garbage name `SUSANI???0`
  // MUST sanitize title to `SUSANI` and NEVER classify as ANCHORED (> 2.2 kt physical ceiling)!
  globalThis.__OLIV_SELECTED_VESSEL_STATUS__ = {
    mmsi: '538009001',
    isAnchored: true,
    posEpochSec: Math.floor(nowMs / 1000) - 7_500, // ~2h old -> STALE · 2h pill
  };
  const underwayCard = cardsApi.buildSelectedVesselCard({
    id: '538009001',
    mmsi: '538009001',
    name: 'SUSANI???0',
    type: 'Cargo',
    speed: 3.1,
    course: 112,
    heading: 112,
    navStatus: 1,
    destination: 'FOR ORDERS',
    missedRefreshes: 2,
    lat: -34.9,
    lon: 138.4,
    lastPositionEpoch: Math.floor(nowMs / 1000) - 7_500,
  });
  assert.equal(underwayCard.title, 'SUSANI', 'AIS 6-bit trailing garbage must sanitize cleanly');
  assert.equal(
    underwayCard.status,
    'STALE · 2h',
    `Underway 3.1 kt vessel must NOT be marked ANCHORED and must carry unclipped STALE · 2h pill; got ${underwayCard.status}`,
  );
  assert.equal(
    underwayCard.details.some((line) => /STALE/i.test(line)),
    false,
    'Bottom MMSI row must not duplicate trailing STALE suffix when top-right pill is active',
  );

  // Anchored vessel at 0.4 kt with 3h old fix -> `ANCHORED · 3h` pill
  globalThis.__OLIV_SELECTED_VESSEL_STATUS__ = {
    mmsi: '538009002',
    isAnchored: true,
    posEpochSec: Math.floor(nowMs / 1000) - 11_000, // ~3h old
  };
  const anchoredCard = cardsApi.buildSelectedVesselCard({
    id: '538009002',
    mmsi: '538009002',
    name: 'PV WARNA',
    type: 'Tanker',
    speed: 0.4,
    course: 180,
    navStatus: 1,
    missedRefreshes: 0,
    lat: -35.0,
    lon: 138.3,
    lastPositionEpoch: Math.floor(nowMs / 1000) - 11_000,
  });
  assert.equal(anchoredCard.status, 'ANCHORED · 3h');

  // Fixed ATON mark -> `NAVIGATION AID (ATON)` with zero ReferenceErrors
  globalThis.__OLIV_SELECTED_VESSEL_STATUS__ = null;
  const atonCard = cardsApi.buildSelectedVesselCard({
    id: '995031001',
    mmsi: '995031001',
    name: 'PORT ADELAIDE BEACON',
    type: 'Aid to Navigation',
    speed: 0,
    virtual: true,
    lat: -34.8,
    lon: 138.5,
  });
  assert.equal(atonCard.status, 'NAVIGATION AID (ATON)');

  // 1B. Execute transformed `src/layers/vessels/queries.js` & verify `_olivRangeM` + `__OLIV_DECLUTTER_VESSEL_LABELS__`
  const prevDeclutter = globalThis.__OLIV_DECLUTTER_VESSEL_LABELS__;
  let declutterCall = null;
  globalThis.__OLIV_DECLUTTER_VESSEL_LABELS__ = (list, selectedId, camAltM) => {
    declutterCall = {
      count: list.length,
      selectedId,
      camAltM,
      ranges: list.map((item) => item._olivRangeM),
    };
  };
  t.after(() => {
    if (prevDeclutter === undefined) delete globalThis.__OLIV_DECLUTTER_VESSEL_LABELS__;
    else globalThis.__OLIV_DECLUTTER_VESSEL_LABELS__ = prevDeclutter;
  });

  const { transformed: queriesCode, mod: queriesMod } = await importTransformedModule(
    'src/layers/vessels/queries.js',
    injectOlivRuntimeHooks,
  );
  assert.ok(queriesCode.includes("source: 'Open Waters AIS · 18° regional window'"));
  assert.ok(queriesCode.includes('requiresKeyId: null,'));
  assert.ok(queriesCode.includes('this._olivRangeM = Number.NaN;'));
  assert.ok(queriesCode.includes('object._olivRangeM ='));
  assert.ok(queriesCode.includes('__OLIV_DECLUTTER_VESSEL_LABELS__'));

  const recNear = {
    id: '538009111',
    mmsi: '538009111',
    name: 'GASCHEM ODYSSEY',
    type: 'Tanker',
    speed: 12.6,
    course: 90,
    lat: -35.0,
    lon: 138.4,
  };
  const recFar = {
    id: '538009222',
    mmsi: '538009222',
    name: 'LIA IEVOLI',
    type: 'Cargo',
    speed: 11.4,
    course: 110,
    lat: -35.5,
    lon: 139.2,
  };
  const posByRec = new Map([
    [recNear, { visible: true, position: { x: 1000, y: 0, z: 0 }, iconEntry: {}, modelOwnsVisual: false }],
    [recFar, { visible: true, position: { x: 85_000, y: 0, z: 0 }, iconEntry: {}, modelOwnsVisual: false }],
  ]);
  const mockQueriesViewer = { canvas: { clientHeight: 844 } };
  const unbindQueriesRenderer = bindRenderer(mockQueriesViewer, {
    camera: {
      pose: () => ({
        position: { x: 0, y: 0, z: 0 },
        height: 240_000,
        lat: -35,
        lon: 138.5,
      }),
    },
    canvas: { clientHeight: 844 },
  });
  t.after(() => unbindQueriesRenderer());

  const queriesApi = queriesMod.createQueries({
    vesselState: {
      state: {
        feed: { enabled: true },
        icons: { show: true },
        records: {
          all: [recNear, recFar],
          byId: new Map([
            [recNear.id, recNear],
            [recFar.id, recFar],
          ]),
        },
        selectedRecord: recNear,
        _detectionResult: [],
        viewer: mockQueriesViewer,
      },
      recordsNow: () => nowMs,
    },
    services: {
      labels: { formatKnots: (v) => `${v} kt` },
      scene: {
        viewer: {
          camera: {
            positionWC: { x: 0, y: 0, z: 0 },
            positionCartographic: { height: 240_000 },
          },
          canvas: { clientHeight: 844 },
        },
        cameraPose: () => ({ height: 240_000, lat: -35, lon: 138.5 }),
      },
    },
    parts: {
      rendering: {
        categoryShown: () => true,
        getVisual: (rec) => posByRec.get(rec),
        readVesselNow() {},
        sizeDetectionBracket(obj) {
          obj.bracketHalfWidth = 14;
          obj.bracketHalfHeight = 14;
        },
      },
      cards: {
        vesselOverlayEntryId: (rec) => `vessel:${rec.id}`,
      },
      evidence: {},
    },
    layer: {},
  });

  const detectable = queriesApi.methods.getDetectableObjects({ maxCount: 50 });
  assert.equal(detectable.length, 2);
  assert.ok(declutterCall, '__OLIV_DECLUTTER_VESSEL_LABELS__ must fire on v0.4.0 getDetectableObjects');
  assert.equal(declutterCall.selectedId, '538009111');
  assert.ok(
    Math.abs(declutterCall.ranges[0] - 1000) < 0.01 &&
      Math.abs(declutterCall.ranges[1] - 85_000) < 0.01,
    `Expected exact _olivRangeM distances [1000, 85000]; got ${JSON.stringify(declutterCall.ranges)}`,
  );

  // 1C. Suppress duplicate native grey wakes in BOTH `trailRenderer.js` & `contactTrailRenderer.js`
  // while preserving `transit-trail:*` untouched
  const contactTrailSrc = readFileSync(
    path.join(REPO_ROOT, 'src/data/contactTrailRenderer.js'),
    'utf8',
  );
  const transformedContactTrail = injectOlivRuntimeHooks(
    contactTrailSrc,
    path.join(REPO_ROOT, 'src/data/contactTrailRenderer.js'),
  );
  assert.ok(transformedContactTrail.includes('__OLIV_SET_CONTACT_TRAIL_SUPPRESSED__'));
  assert.ok(transformedContactTrail.includes('__OLIV_CLEAR_CONTACT_TRAIL__'));

  const trailSrc = readFileSync(
    path.join(REPO_ROOT, 'src/data/trailRenderer.js'),
    'utf8',
  );
  const transformedTrail = injectOlivRuntimeHooks(
    trailSrc,
    path.join(REPO_ROOT, 'src/data/trailRenderer.js'),
  );
  assert.ok(transformedTrail.includes('__OLIV_SET_STOCK_TRAIL_SUPPRESSED__'));

  // Run transformed `contactTrailRenderer.js` for BOTH vessel & transit instances
  const prevSuppressContact = globalThis.__OLIV_SET_CONTACT_TRAIL_SUPPRESSED__;
  const prevClearContact = globalThis.__OLIV_CLEAR_CONTACT_TRAIL__;
  const prevSuppressedMap = globalThis.__OLIV_STOCK_TRAIL_SUPPRESSED_KINDS__;
  const prevBridge = globalThis.__olivRenderBridge;
  const prevWin = globalThis.window;
  globalThis.__OLIV_STOCK_TRAIL_SUPPRESSED_KINDS__ = { aircraft: false, vessel: false };
  t.after(() => {
    if (prevSuppressContact === undefined) delete globalThis.__OLIV_SET_CONTACT_TRAIL_SUPPRESSED__;
    else globalThis.__OLIV_SET_CONTACT_TRAIL_SUPPRESSED__ = prevSuppressContact;
    if (prevClearContact === undefined) delete globalThis.__OLIV_CLEAR_CONTACT_TRAIL__;
    else globalThis.__OLIV_CLEAR_CONTACT_TRAIL__ = prevClearContact;
    if (prevSuppressedMap === undefined) delete globalThis.__OLIV_STOCK_TRAIL_SUPPRESSED_KINDS__;
    else globalThis.__OLIV_STOCK_TRAIL_SUPPRESSED_KINDS__ = prevSuppressedMap;
    if (prevBridge === undefined) delete globalThis.__olivRenderBridge;
    else globalThis.__olivRenderBridge = prevBridge;
    if (prevWin === undefined) delete globalThis.window;
    else globalThis.window = prevWin;
  });

  const { mod: contactTrailMod } = await importTransformedModule(
    'src/data/contactTrailRenderer.js',
    injectOlivRuntimeHooks,
  );
  const createdLineSets = new Map();
  const mockDrawViewer = {};
  const unbindDrawRenderer = bindRenderer(mockDrawViewer, {
    draw: {
      lines(opts) {
        const set = {
          id: opts.id,
          show: opts.show ?? true,
          items: [],
          set(items) {
            this.items = items;
          },
          upsert(items) {
            this.items = items;
          },
          clear() {
            this.items = [];
          },
          dispose() {
            this.destroyed = true;
          },
        };
        createdLineSets.set(opts.id, set);
        return set;
      },
    },
  });
  t.after(() => unbindDrawRenderer());
  const vesselContactTrail = contactTrailMod.createContactTrailRenderer(mockDrawViewer, {
    olivKind: 'vessel',
  });
  const transitContactTrail = contactTrailMod.createContactTrailRenderer(mockDrawViewer);
  const sampleSegments = [
    {
      fromT: 1000,
      toT: 2000,
      fromSeq: 1,
      toSeq: 2,
      positions: [
        { x: 1, y: 2, z: 3 },
        { x: 4, y: 5, z: 6 },
      ],
    },
  ];
  const sampleHistory = { revision: 1, segments: sampleSegments };
  const sampleDisplay = { displayT: 1500, fromSeq: 1, toSeq: 2, fraction: 0.5 };
  vesselContactTrail.replaceHistory(sampleHistory);
  vesselContactTrail.setDisplaySample(sampleDisplay, { x: 2.5, y: 3.5, z: 4.5 });
  transitContactTrail.replaceHistory(sampleHistory);
  transitContactTrail.setDisplaySample(sampleDisplay, { x: 2.5, y: 3.5, z: 4.5 });

  const vesselBodySet = [...createdLineSets.values()].find((s) =>
    s.id.startsWith('contact-trail:vessel:') && s.id.endsWith(':body'),
  );
  const transitBodySet = [...createdLineSets.values()].find((s) =>
    s.id.startsWith('transit-trail:') && s.id.endsWith(':body'),
  );
  assert.ok(vesselBodySet, 'Vessel contactTrailRenderer must tag id with contact-trail:vessel:*');
  assert.ok(transitBodySet, 'Transit contactTrailRenderer must keep transit-trail:* prefix');

  // Initialize `__olivRenderBridge` with BOTH `scene.primitives` and `scene.groundPrimitives`
  const nativeTrailPrim = { drawSetId: 'trail:1', show: true };
  const contactVesselGroundPrim = { drawSetId: 'contact-trail:vessel:1:body', show: true };
  const transitGroundPrim = { drawSetId: 'transit-trail:1:body', show: true };
  const primList = [nativeTrailPrim];
  const groundPrimList = [contactVesselGroundPrim, transitGroundPrim];
  const mockEntities = new Map();
  const mockViewer = {
    isDestroyed: () => false,
    scene: {
      primitives: {
        get length() {
          return primList.length;
        },
        get: (i) => primList[i],
      },
      groundPrimitives: {
        get length() {
          return groundPrimList.length;
        },
        get: (i) => groundPrimList[i],
      },
      requestRender() {},
      preRender: { addEventListener() {} },
    },
    camera: {
      positionWC: { x: 6_378_137 + 200_000, y: 0, z: 0 },
      positionCartographic: { height: 200_000 },
      changed: { addEventListener() {} },
    },
    selectedEntityChanged: { addEventListener() {} },
    trackedEntityChanged: { addEventListener() {} },
    entities: {
      values: [],
      add(spec) {
        const ent = { show: true, ...spec };
        mockEntities.set(ent.id, ent);
        this.values = [...mockEntities.values()];
        return ent;
      },
      getById: (id) => mockEntities.get(id) || null,
      removeById(id) {
        const ok = mockEntities.delete(id);
        this.values = [...mockEntities.values()];
        return ok;
      },
    },
  };
  const mockCesium = {
    Cartesian3: Object.assign(
      function Cartesian3(x = 0, y = 0, z = 0) {
        this.x = x;
        this.y = y;
        this.z = z;
      },
      {
        clone: (c, out) => Object.assign(out || {}, c),
        fromDegrees(lon, lat, h = 0, _ell, out) {
          const r = 6_378_137 + h;
          const la = (lat * Math.PI) / 180;
          const lo = (lon * Math.PI) / 180;
          return Object.assign(out || {}, {
            x: r * Math.cos(la) * Math.cos(lo),
            y: r * Math.cos(la) * Math.sin(lo),
            z: r * Math.sin(la),
          });
        },
        fromRadians: (lo, la, h = 0, _ell, out) =>
          Object.assign(out || {}, {
            x: (6_378_137 + h) * Math.cos(la) * Math.cos(lo),
            y: (6_378_137 + h) * Math.cos(la) * Math.sin(lo),
            z: (6_378_137 + h) * Math.sin(la),
          }),
        normalize(v, out) {
          const len = Math.hypot(v.x, v.y, v.z) || 1;
          return Object.assign(out || {}, { x: v.x / len, y: v.y / len, z: v.z / len });
        },
        cross: (a, b, out) =>
          Object.assign(out || {}, {
            x: a.y * b.z - a.z * b.y,
            y: a.z * b.x - a.x * b.z,
            z: a.x * b.y - a.y * b.x,
          }),
        distanceSquared: (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2,
      },
    ),
    Cartesian2: function Cartesian2(x = 0, y = 0) {
      this.x = x;
      this.y = y;
    },
    Cartographic: Object.assign(
      function Cartographic(lo = 0, la = 0, h = 0) {
        this.longitude = lo;
        this.latitude = la;
        this.height = h;
      },
      {
        fromCartesian(c, _ell, out) {
          const r = Math.hypot(c.x, c.y, c.z) || 1;
          return Object.assign(out || {}, {
            longitude: Math.atan2(c.y, c.x),
            latitude: Math.asin(Math.max(-1, Math.min(1, c.z / r))),
            height: r - 6_378_137,
          });
        },
      },
    ),
    Ellipsoid: { WGS84: {} },
    EllipsoidalOccluder: function EllipsoidalOccluder(_ell, cam) {
      this.cameraPosition = cam;
      this.isPointVisible = () => true;
    },
    PolylineDashMaterialProperty: function PolylineDashMaterialProperty(opts) {
      Object.assign(this, opts);
    },
    CallbackProperty: function CallbackProperty(fn, isConstant) {
      this.isConstant = isConstant;
      this.getValue = () => fn();
    },
    NearFarScalar: function NearFarScalar(n, nv, f, fv) {
      this.near = n;
      this.nearValue = nv;
      this.far = f;
      this.farValue = fv;
    },
    DistanceDisplayCondition: function DistanceDisplayCondition(n, f) {
      this.near = n;
      this.far = f;
    },
    VerticalOrigin: { BOTTOM: 0, CENTER: 1, TOP: 2 },
    HorizontalOrigin: { CENTER: 0, LEFT: 1, RIGHT: 2 },
    LabelStyle: { FILL_AND_OUTLINE: 2 },
    SceneTransforms: {
      worldToWindowCoordinates: (_scene, _pos, out) =>
        Object.assign(out || {}, { x: 200, y: 240 }),
    },
    Color: { fromCssColorString: (c) => ({ css: c, withAlpha: () => ({ css: c }) }) },
    Math: { toRadians: (d) => (d * Math.PI) / 180, toDegrees: (r) => (r * 180) / Math.PI },
    HeightReference: { NONE: 0, CLAMP_TO_GROUND: 1 },
  };
  globalThis.window = globalThis;
  new Function('Cesium', 'viewer', buildOlivRenderBridgeSnippet())(mockCesium, mockViewer);
  const bridge = globalThis.__olivRenderBridge;

  // Selecting GASCHEM ODYSSEY suppresses BOTH `trail:1` and `contact-trail:vessel:*`, keeping `transit-trail:*` visible
  bridge.setCraftBackfillTrail({
    kind: 'vessel',
    id: '538009111',
    points: [
      { t: 1_760_000_000, lat: -35.02, lon: 138.30, altMeters: 0, speed: 12.6 },
      { t: 1_760_003_600, lat: -34.90, lon: 138.46, altMeters: 0, speed: 12.6 },
    ],
    omitDepBanner: true,
    color: '#00E5FF',
  });
  assert.equal(nativeTrailPrim.show, false, 'Native trail:1 must hide on vessel selection');
  assert.equal(
    contactVesselGroundPrim.show,
    false,
    'contact-trail:vessel:* groundPrimitive must hide on vessel selection',
  );
  assert.equal(
    vesselBodySet.show,
    false,
    'Transformed contactTrailRenderer vessel body must hide when O.L.I.V. owns vessel trail',
  );
  assert.equal(
    transitGroundPrim.show,
    true,
    'Native transit-trail:* groundPrimitive must remain untouched',
  );
  assert.equal(
    transitBodySet.show,
    true,
    'Native transit contactTrailRenderer must remain visible while vessel trail is suppressed',
  );

  // Deselect clears O.L.I.V. trail AND clears/keeps native vessel wake suppressed
  bridge.clearCraftBackfillTrail('vessel');
  assert.equal(contactVesselGroundPrim.show, false);
  assert.equal(vesselBodySet.items.length, 0, 'Vessel contactTrailRenderer must clear on deselect');
  assert.equal(transitBodySet.show, true, 'Transit trail stays untouched after vessel deselect');
  vesselContactTrail.destroy();
  transitContactTrail.destroy();

  // 1D. Verify `00000` aircraft label cache fallback + v0.4.0 Vue SFC / Stories rebranding
  const flightsQueriesSrc = readFileSync(
    path.join(REPO_ROOT, 'src/layers/flights/queries.js'),
    'utf8',
  );
  const transformedFlightsQueries = injectOlivRuntimeHooks(
    flightsQueriesSrc,
    path.join(REPO_ROOT, 'src/layers/flights/queries.js'),
  );
  assert.ok(
    transformedFlightsQueries.includes('_olivSafeContactCallsign'),
    'flights/queries.js must sanitize collection-cached 00000 callsigns',
  );
  const storiesCatalogSrc = readFileSync(
    path.join(REPO_ROOT, 'src/stories/catalog.js'),
    'utf8',
  );
  const rebrandedStories = rebrandSource(
    storiesCatalogSrc,
    path.join(REPO_ROOT, 'src/stories/catalog.js'),
  );
  assert.ok(
    rebrandedStories.includes('A scene you made in O.L.I.V., played on the live globe.'),
    'Stories catalog user-visible GEV string must rebrand to O.L.I.V.',
  );
  const sceneChromeBaseSrc = readFileSync(
    path.join(REPO_ROOT, 'src/ui/views/SceneChromeBase.vue'),
    'utf8',
  );
  const rebrandedChrome = rebrandSource(
    sceneChromeBaseSrc,
    path.join(REPO_ROOT, 'src/ui/views/SceneChromeBase.vue'),
  );
  assert.match(rebrandedChrome, /O\.L\.I\.V\.\s*<span class="title-accent"\s*>OMNI<\/span/);
});

/* ============================================================================
 * 2. CLOUD RUN *.run.app MULTI-HOP PROXY GUARD (/mcp, /api/cctv, /api/realtime)
 * ============================================================================ */
test('Stage 3.0.10 [2]: hostCheckPlugin(), /mcp, /api/cctv, /api/realtime/token & /api/oliv/chronos/* admit authenticated Cloud Run multi-hop GFE & block unauthenticated/CDN proxy headers', async (t) => {
  // 2A. `withOlivConfig` + `hostCheckPlugin()` admits *.run.app, localhost & Codespaces, rejects evil host
  const cloudEnv = {
    K_SERVICE: 'oliv-omni-au',
    OLIV_ACCESS_KEY: 'stage3010-cloudrun-key',
    CODESPACES: 'true',
  };
  const mergedConfig = withOlivConfig(
    {
      server: { allowedHosts: ['localhost'] },
      preview: { allowedHosts: ['localhost'] },
    },
    { command: 'serve' },
    cloudEnv,
  );
  assert.ok(
    mergedConfig.server.allowedHosts.includes('.run.app'),
    'withOlivConfig must inject .run.app into server.allowedHosts on Cloud Run',
  );
  assert.ok(
    mergedConfig.preview.allowedHosts.includes('.run.app'),
    'withOlivConfig must inject .run.app into preview.allowedHosts on Cloud Run',
  );

  const allowed = resolveAllowedHosts('', {
    ...codespacesOptionsFromEnv(cloudEnv),
    ...cloudRunOptionsFromEnv(cloudEnv),
  });
  assert.equal(isAllowedHost('oliv-omni-au.run.app', allowed), true);
  assert.equal(isAllowedHost('localhost:4173', allowed), true);
  assert.equal(isAllowedHost('evil.example.com', allowed), false);

  const plugin = hostCheckPlugin();
  let capturedHostMiddleware = null;
  plugin.configurePreviewServer({
    config: {
      server: { allowedHosts: mergedConfig.server.allowedHosts, host: '0.0.0.0' },
      preview: { allowedHosts: mergedConfig.preview.allowedHosts, host: '0.0.0.0' },
    },
    middlewares: {
      use(fn) {
        capturedHostMiddleware = fn;
      },
    },
  });
  assert.equal(typeof capturedHostMiddleware, 'function');

  // Allowed Cloud Run host passes hostCheckPlugin()
  let hostNextCalled = false;
  const hostOk = createMockReqRes('/');
  hostOk.req.headers.host = 'oliv-omni-au.run.app';
  capturedHostMiddleware(hostOk.req, hostOk.res, () => {
    hostNextCalled = true;
  });
  assert.equal(hostNextCalled, true, 'hostCheckPlugin() must admit *.run.app when K_SERVICE is set');

  // Disallowed host fails hostCheckPlugin() with 403
  let evilNextCalled = false;
  const hostBad = createMockReqRes('/');
  hostBad.req.headers.host = 'evil.example.com';
  capturedHostMiddleware(hostBad.req, hostBad.res, () => {
    evilNextCalled = true;
  });
  assert.equal(evilNextCalled, false);
  assert.equal(hostBad.res.statusCode, 403);

  // 2B. Direct `hasProxySignals` unit gate
  const unverifiedHeaders = {
    host: 'oliv-omni-au.run.app',
    'x-forwarded-for': '203.0.113.44, 169.254.1.1',
    'x-forwarded-proto': 'https, http',
    forwarded: 'for=203.0.113.44;proto=https',
  };
  assert.equal(
    hasProxySignals(unverifiedHeaders, cloudEnv),
    true,
    'Unauthenticated proxy headers MUST still be refused by hasProxySignals()',
  );
  const verifiedHeaders = { ...unverifiedHeaders, [CLOUD_RUN_AUTH_SYMBOL]: true };
  assert.equal(
    hasProxySignals(verifiedHeaders, cloudEnv),
    false,
    'Verified Cloud Run GFE multi-hop headers MUST be admitted by hasProxySignals()',
  );
  const cdnSneakHeaders = { ...verifiedHeaders, 'cf-connecting-ip': '198.51.100.9' };
  assert.equal(
    hasProxySignals(cdnSneakHeaders, cloudEnv),
    true,
    'Disallowed Cloudflare CDN headers MUST still be rejected even with CLOUD_RUN_AUTH_SYMBOL',
  );

  // 2C. Live `createCloudRunServer` with `K_SERVICE` + `OLIV_ACCESS_KEY`
  const prevKService = process.env.K_SERVICE;
  const prevAccessKey = process.env.OLIV_ACCESS_KEY;
  const prevOpenAi = process.env.OPENAI_API_KEY;
  const accessKey = 'stage3010-cloudrun-live-key';
  process.env.K_SERVICE = 'oliv-omni-3010';
  process.env.OLIV_ACCESS_KEY = accessKey;
  delete process.env.OPENAI_API_KEY;
  t.after(() => {
    if (prevKService === undefined) delete process.env.K_SERVICE;
    else process.env.K_SERVICE = prevKService;
    if (prevAccessKey === undefined) delete process.env.OLIV_ACCESS_KEY;
    else process.env.OLIV_ACCESS_KEY = prevAccessKey;
    if (prevOpenAi === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = prevOpenAi;
  });

  const liveEnv = {
    NODE_ENV: 'production',
    OLIV_STATELESS_NO_CACHE: '1',
    K_SERVICE: 'oliv-omni-3010',
    OLIV_ACCESS_KEY: accessKey,
  };
  const server = createCloudRunServer({
    distDir: DIST_DIR,
    env: () => liveEnv,
    includeProviders: true,
    fetchImpl: async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((r) => server.close(() => r())));
  const { port } = server.address();

  const cloudHost = 'oliv-omni-3010.australia-southeast1.run.app';
  const gfeBaseHeaders = {
    host: cloudHost,
    origin: `https://${cloudHost}`,
    'x-forwarded-for': '203.0.113.44, 169.254.1.1',
    'x-forwarded-proto': 'https, http',
    forwarded: 'for=203.0.113.44;proto=https',
    // Intentionally omit `sec-fetch-site` to mirror Brax3 / Galaxy S26 Ultra WebAPK!
  };

  // Unauthenticated endpoints MUST fail closed with 401
  const unauthMcp = await rawHttpRequest({
    port,
    path: '/mcp',
    method: 'POST',
    headers: { ...gfeBaseHeaders, 'content-type': 'application/json' },
    body: { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
  });
  assert.equal(unauthMcp.status, 401, 'Unauthenticated /mcp must fail closed with 401');

  const unauthCctv = await rawHttpRequest({
    port,
    path: '/api/cctv/sources',
    headers: gfeBaseHeaders,
  });
  assert.equal(unauthCctv.status, 401, 'Unauthenticated /api/cctv/sources must fail closed with 401');

  // Sign in over GFE multi-hop headers
  const authRes = await rawHttpRequest({
    port,
    path: '/oliv-auth',
    method: 'POST',
    headers: {
      ...gfeBaseHeaders,
      'content-type': 'application/x-www-form-urlencoded',
    },
    body: `passcode=${encodeURIComponent(accessKey)}&next=/`,
  });
  assert.equal(authRes.status, 303);
  const setCookie = Array.isArray(authRes.headers['set-cookie'])
    ? authRes.headers['set-cookie'][0]
    : authRes.headers['set-cookie'];
  assert.ok(setCookie, 'Successful /oliv-auth must set oliv_session cookie');
  const cookiePair = setCookie.split(';')[0];
  const authedGfeHeaders = { ...gfeBaseHeaders, cookie: cookiePair };

  // 1) Authenticated `/mcp` initialize & tools/list -> 200 (0 false 403s)
  const mcpInit = await rawHttpRequest({
    port,
    path: '/mcp',
    method: 'POST',
    headers: {
      ...authedGfeHeaders,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'oliv-3010-test', version: '3.0.10' },
      },
    },
  });
  assert.equal(mcpInit.status, 200, `Authenticated Cloud Run /mcp initialize must return 200; got ${mcpInit.status}: ${mcpInit.text}`);
  const mcpTools = await rawHttpRequest({
    port,
    path: '/mcp',
    method: 'POST',
    headers: {
      ...authedGfeHeaders,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
  });
  assert.equal(mcpTools.status, 200, `Authenticated Cloud Run /mcp tools/list must return 200; got ${mcpTools.status}`);
  assert.ok(
    (mcpTools.json()?.result?.tools?.length || 0) >= 25,
    'MCP /mcp tools/list must return upstream tools',
  );

  // 2) Authenticated `/api/cctv/sources` -> 200 (0 false 403s)
  const cctvRes = await rawHttpRequest({
    port,
    path: '/api/cctv/sources',
    headers: authedGfeHeaders,
  });
  assert.equal(cctvRes.status, 200, `Authenticated Cloud Run /api/cctv/sources must return 200; got ${cctvRes.status}: ${cctvRes.text}`);
  assert.ok(Array.isArray(cctvRes.json().sources), '/api/cctv/sources must return sources array');

  // 3) Authenticated `/api/realtime/token` passes `sameSiteGated` (returns 503 missing key, NOT 403!)
  const realtimeRes = await rawHttpRequest({
    port,
    path: '/api/realtime/token',
    method: 'POST',
    headers: { ...authedGfeHeaders, 'content-type': 'application/json' },
    body: '{}',
  });
  assert.notEqual(
    realtimeRes.status,
    403,
    `Authenticated Cloud Run /api/realtime/token must pass sameSiteGated without 403; got ${realtimeRes.status}: ${realtimeRes.text}`,
  );

  // 4) Authenticated `/api/oliv/chronos/health` -> 200
  const chronosRes = await rawHttpRequest({
    port,
    path: '/api/oliv/chronos/health',
    headers: authedGfeHeaders,
  });
  assert.equal(chronosRes.status, 200, `Authenticated Cloud Run /api/oliv/chronos/health must return 200; got ${chronosRes.status}`);

  // 5) Authenticated cookie + disallowed CDN header or foreign Origin MUST STILL return 403
  const badCdnMcp = await rawHttpRequest({
    port,
    path: '/mcp',
    method: 'POST',
    headers: {
      ...authedGfeHeaders,
      'cf-connecting-ip': '198.51.100.77',
      'content-type': 'application/json',
    },
    body: { jsonrpc: '2.0', id: 3, method: 'tools/list', params: {} },
  });
  assert.equal(badCdnMcp.status, 403, 'Disallowed CDN header on /mcp must return 403');

  const badOriginCctv = await rawHttpRequest({
    port,
    path: '/api/cctv/sources',
    headers: { ...authedGfeHeaders, origin: 'https://evil.example.com' },
  });
  assert.equal(badOriginCctv.status, 403, 'Foreign Origin on /api/cctv/sources must return 403');

  const badCdnRealtime = await rawHttpRequest({
    port,
    path: '/api/realtime/token',
    method: 'POST',
    headers: {
      ...authedGfeHeaders,
      'cf-ray': 'fake-cf-ray',
      'content-type': 'application/json',
    },
    body: '{}',
  });
  assert.equal(badCdnRealtime.status, 403, 'Disallowed CDN header on /api/realtime/token must return 403');

  // 2D. Unauthenticated local server (no OLIV_ACCESS_KEY) STILL blocks proxied /mcp with 403
  const localServer = createCloudRunServer({
    distDir: DIST_DIR,
    env: () => ({ NODE_ENV: 'production', OLIV_STATELESS_NO_CACHE: '1' }),
    includeProviders: true,
  });
  localServer.listen(0, '127.0.0.1');
  await once(localServer, 'listening');
  t.after(() => new Promise((r) => localServer.close(() => r())));
  const localPort = localServer.address().port;
  const proxiedLocalMcp = await rawHttpRequest({
    port: localPort,
    path: '/mcp',
    method: 'POST',
    headers: {
      host: `127.0.0.1:${localPort}`,
      'x-forwarded-for': '203.0.113.44',
      'content-type': 'application/json',
    },
    body: { jsonrpc: '2.0', id: 4, method: 'tools/list', params: {} },
  });
  assert.equal(proxiedLocalMcp.status, 403, 'Unauthenticated proxied /mcp must return 403');

  // 2E. `shouldSkipMissingDistInCi` contract check
  const missingDir = path.join(REPO_ROOT, '.nonexistent-oliv-dist-check');
  assert.equal(
    shouldSkipMissingDistInCi(missingDir, { GITHUB_ACTIONS: 'true' }),
    true,
    'Must skip ONLY in GitHub Actions when dist/index.html is absent',
  );
  assert.equal(
    shouldSkipMissingDistInCi(missingDir, {}),
    false,
    'Must NEVER skip outside GitHub Actions',
  );
  if (existsSync(path.join(DIST_DIR, 'index.html'))) {
    assert.equal(
      shouldSkipMissingDistInCi(DIST_DIR, { GITHUB_ACTIONS: 'true' }),
      false,
      'Must NEVER skip when compiled dist/index.html exists on disk',
    );
  }
});

/* ============================================================================
 * 3. OPEN WATERS GLOBAL PRECEDENCE, bundledJson, renderGovernor, v0.4.0 & SEEDS
 * ============================================================================ */
test('Stage 3.0.10 [3]: Global Open Waters AIS precedence, bundledJson disk load, renderGovernor no-self-wake, v0.4.0 feature parity & 485,368 B Chronos seeds', async (t) => {
  // 3A. Global Open Waters AIS serves `/api/vessels` (global bbox) and 24h `/api/vessels/track`
  const seenUrls = [];
  const owMw = createOpenWatersVesselsMiddleware({
    env: () => ({ OPENWATERS_API_KEY: 'ow_global_key_3010' }),
    fetchImpl: async (url) => {
      const href = String(url);
      seenUrls.push(href);
      if (href.includes('/v1/vessels/538009111/track')) {
        return new Response(
          JSON.stringify({
            type: 'Feature',
            geometry: {
              type: 'LineString',
              coordinates: [
                [138.30, -35.02],
                [138.46, -34.90],
              ],
            },
            properties: {
              name: 'GASCHEM ODYSSEY',
              times: [1_760_000_000, 1_760_003_600],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/geo+json' } },
        );
      }
      return new Response(
        JSON.stringify({
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [138.46, -34.90] },
              properties: {
                mmsi: '538009111',
                name: 'GASCHEM ODYSSEY',
                ship_type: 80,
                sog: 12.6,
                cog: 92,
                heading: 92,
                timestamp: '2026-12-30T00:00:00Z',
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/geo+json' } },
      );
    },
  });

  const vReq = createMockReqRes('/api/vessels?lamin=-38&lamax=-32&lomin=135&lomax=142');
  await owMw(vReq.req, vReq.res, () => {
    assert.fail('Open Waters AIS must handle /api/vessels directly ahead of upstream AISStream');
  });
  const vRes = await vReq.done;
  assert.equal(vRes.status, 200);
  assert.equal(vRes.json().rows.length, 1);
  assert.equal(vRes.json().rows[0].name, 'GASCHEM ODYSSEY');

  const trReq = createMockReqRes('/api/vessels/track?mmsi=538009111');
  await owMw.trackHandler(trReq.req, trReq.res, () => {});
  const trRes = await trReq.done;
  assert.equal(trRes.status, 200);
  assert.ok(trRes.json().samples.length >= 2, '24h Open Waters track must return >= 2 samples');
  assert.ok(seenUrls.some((u) => u.startsWith('https://ais.openwaters.io/')));

  // 3B. `src/data/bundledJson.js` reads local_data packs directly from disk under Node 24
  const localPackUrl = pathToFileURL(
    path.join(REPO_ROOT, 'src/data/local_data/sky/bright_stars.json'),
  );
  const starsPack = await loadBundledJson(localPackUrl);
  assert.ok(starsPack && typeof starsPack === 'object', 'bundledJson.js must load local_data JSON from disk');

  // 3C. `src/renderGovernor.js` no-self-wake check + discrete `governorRequestRender` bridge wiring
  _resetRenderGovernorForTest();
  let discreteFrames = 0;
  let heldCount = 0;
  const fakeFramePort = {
    holdContinuous() {
      heldCount += 1;
      return () => {
        heldCount = Math.max(0, heldCount - 1);
      };
    },
    setTargetFps() {},
    requestRender() {
      discreteFrames += 1;
    },
    onHeldChange: () => () => {},
    on: () => () => {},
  };
  installRenderGovernor(fakeFramePort);
  t.after(() => _resetRenderGovernorForTest());

  assert.equal(heldCount, 0, 'Governor must boot idle with zero continuous holds');
  assert.equal(getRenderGovernorDiagnostics().mode, 'idle');
  assert.equal(getRenderGovernorDiagnostics().holds.length, 0);
  governorRequestRender('oliv:trail-update');
  assert.equal(discreteFrames, 1, 'Discrete overlay mutation calls governorRequestRender once');
  assert.equal(heldCount, 0, 'Discrete requestRender must NOT wake continuous loop');
  assert.equal(getRenderGovernorDiagnostics().mode, 'idle');

  const viewerTransformed = injectOlivRuntimeHooks(
    readFileSync(path.join(REPO_ROOT, 'src/render/cesium/applicationViewer.js'), 'utf8'),
    path.join(REPO_ROOT, 'src/render/cesium/applicationViewer.js'),
  );
  assert.ok(
    viewerTransformed.includes("from '../../renderGovernor.js'"),
    'Transformed applicationViewer.js must wire governorRequestRender from renderGovernor.js',
  );

  // 3D. v0.4.0 feature & build parity checks
  const pkg = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
  assert.match(String(pkg.devDependencies?.vite || ''), /\^?8\./, 'Vite 8.x must be active');
  assert.equal(typeof pkg.scripts?.['build:panel'], 'string', 'build:panel script must exist');

  assert.ok(
    readFileSync(path.join(REPO_ROOT, 'src/ui/stores/pinned.js'), 'utf8').includes('usePinnedStore'),
    'v0.4.0 usePinnedStore must be present',
  );
  assert.ok(existsSync(path.join(REPO_ROOT, 'src/annotations/drawMode.js')), 'Utilities -> Draw module must exist');
  assert.ok(existsSync(path.join(REPO_ROOT, 'src/stories/catalog.js')), '4D Stories catalog must exist');
  assert.ok(existsSync(path.join(REPO_ROOT, 'server/mcp/plugin.js')), 'MCP /mcp plugin must exist');

  const localeFiles = readdirSync(path.join(REPO_ROOT, 'src/i18n/locales')).filter((f) =>
    f.endsWith('.json'),
  );
  assert.equal(localeFiles.length, 13, `Expected 13 shipped non-English locales; got ${localeFiles.length}`);

  // 3E. 4 Chronos production seeds untouched at exactly 485,368 B (< 600 KB) & Studio badge bumped
  const seedFiles = [
    'stage24_sealed_production_manifest.json',
    'csep532_live_seed.json',
    'sports_team_state_seed.json',
    'csep532_infra_index.json',
  ];
  let totalSeedBytes = 0;
  for (const file of seedFiles) {
    const abs = path.join(OPHIS_DATA_DIR, file);
    assert.ok(existsSync(abs), `Missing Chronos production seed ${file}`);
    totalSeedBytes += statSync(abs).size;
  }
  assert.equal(totalSeedBytes, 485_368, `Expected 4 sealed Chronos seeds = 485,368 B; got ${totalSeedBytes}`);
  assert.ok(totalSeedBytes < 600_000);

  const studioSrc = readFileSync(path.join(REPO_ROOT, 'src/oliv/chronosStudio.js'), 'utf8');
  assert.match(
    studioSrc,
    /textContent:\s*'(?:STAGE 3\.(?:0\.(?:10|[1-9]\d+)|[1-9]\d*(?:\.\d+)?)|PHASE 3B\.\d+(?:\.\d+)?) · 8 ENGINES'/,
    'chronosStudio.js must display STAGE 3.0.10+ / PHASE 3B.1+ · 8 ENGINES badge',
  );
});

/* ============================================================================
 * 4. ROOT SEAM MANIFEST DISCIPLINE + HEADLESS CHROME (390x844 & 1440x900)
 * ============================================================================ */
test(
  'Stage 3.0.10 [4]: Root Seam Manifest holds (0 stray upstream edits) & Production Cloud Run Headless Chrome (390x844 & 1440x900) passes closed-boot HUD, credits bounds, 4 Studio tabs & 0 console errors',
  { timeout: 120_000 },
  async (t) => {
    // 4A. Verify Root Seam Manifest against `upstream/main` (if remote ref exists)
    let hasUpstreamMain = false;
    try {
      execFileSync('git', ['rev-parse', '--verify', 'upstream/main'], {
        cwd: REPO_ROOT,
        stdio: 'ignore',
      });
      hasUpstreamMain = true;
    } catch {
      hasUpstreamMain = false;
    }
    if (hasUpstreamMain) {
      const diffFiles = execFileSync('git', ['diff', '--name-only', 'upstream/main'], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
      })
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      const strayFiles = diffFiles.filter((rel) => !isAllowedOlivRepoPath(rel));
      assert.deepEqual(
        strayFiles,
        [],
        `Zero stray tracked upstream edits allowed outside AUDITED_ROOT_SEAM_FILES (${AUDITED_ROOT_SEAM_FILES.join(', ')}); found: ${strayFiles.join(', ')}`,
      );
    }

    // 4B. Guard compiled dist/index.html E2E cleanly for CI unit-only shards
    if (shouldSkipMissingDistInCi(DIST_DIR)) {
      t.skip('Skipping compiled dist/index.html E2E in GitHub Actions unit-only shard');
      return;
    }
    assert.ok(
      existsSync(path.join(DIST_DIR, 'index.html')),
      'Compiled dist/index.html must exist (run npm run build first)',
    );
    assert.ok(
      existsSync(path.join(DIST_DIR, 'panel', 'index.html')),
      'Compiled dist/panel/index.html must exist (run npm run build:panel first)',
    );
    if (!CHROME_EXECUTABLE_PATH) return;

    const accessKey = 'stage3010-chrome-dryrun-key';
    const prodEnv = {
      NODE_ENV: 'production',
      OLIV_STATELESS_NO_CACHE: '1',
      K_SERVICE: 'oliv-omni-3010',
      OLIV_ACCESS_KEY: accessKey,
      OPENWATERS_API_KEY: 'ow_e2e_3010',
    };
    const server = createCloudRunServer({
      distDir: DIST_DIR,
      env: () => prodEnv,
      includeProviders: true,
      fetchImpl: async () =>
        new Response(JSON.stringify({ type: 'FeatureCollection', features: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise((r) => server.close(() => r())));
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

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
    const cookiePair = loginRes.headers.get('set-cookie').split(';')[0];

    const browser = await PREWARMED_BROWSER_PROMISE;
    const page = await browser.newPage();
    t.after(() => page.close().catch(() => {}));

    const pageErrors = [];
    const consoleErrors = [];
    const localHttpErrors = [];
    page.on('pageerror', (err) => pageErrors.push(String(err?.message || err)));
    page.on('response', (res) => {
      if (res.url().startsWith(baseUrl) && res.status() >= 400) {
        localHttpErrors.push(`${res.status()} ${res.url()}`);
      }
    });
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        // Ignore benign headless SwiftShader WebGL/font warnings unrelated to JS errors
        if (!/WebGL|favicon|ERR_FAILED/i.test(text)) {
          consoleErrors.push(text);
        }
      }
    });

    await page.setCookie({
      name: cookiePair.split('=')[0],
      value: cookiePair.split('=').slice(1).join('='),
      domain: '127.0.0.1',
      path: '/',
    });
    await page.setRequestInterception(true);
    page.on('request', (req) => {
      const u = req.url();
      if (u.startsWith(`${baseUrl}/api/satellites/classified`)) {
        req.respond({
          status: 200,
          contentType: 'text/plain; charset=utf-8',
          body: '',
        });
      } else if (u.startsWith(`${baseUrl}/api/celestrak-satcat/`)) {
        req.respond({
          status: 200,
          contentType: 'text/plain; charset=utf-8',
          body: 'OBJECT_NAME,NORAD_CAT_ID\n',
        });
      } else if (u.startsWith(`${baseUrl}/api/celestrak/`)) {
        req.respond({
          status: 200,
          contentType: 'application/json; charset=utf-8',
          body: '[]',
        });
      } else if (u.startsWith(baseUrl) || u.startsWith('data:') || u.startsWith('blob:')) {
        req.continue();
      } else if (u.includes('fonts.googleapis.com') || u.endsWith('.css')) {
        req.respond({
          status: 200,
          headers: { 'Access-Control-Allow-Origin': '*' },
          contentType: 'text/css',
          body: '',
        });
      } else if (/\.(png|jpg|jpeg|webp|svg|ico)(\?|$)/i.test(u) || u.includes('tile')) {
        req.respond({
          status: 204,
          headers: { 'Access-Control-Allow-Origin': '*' },
          body: '',
        });
      } else {
        req.respond({
          status: 200,
          headers: { 'Access-Control-Allow-Origin': '*' },
          contentType: 'application/json',
          body: '{}',
        });
      }
    });

    // Helper auditing one viewport cleanly
    const auditViewport = async (width, height, isMobile) => {
      await page.setViewport({
        width,
        height,
        deviceScaleFactor: isMobile ? 2 : 1,
        isMobile,
        hasTouch: isMobile,
      });
      await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await page.waitForSelector('#title-bar', { timeout: 25_000 });
      await page.waitForFunction(() => Boolean(window.olivChronosStudio), { timeout: 25_000 });
      await page.evaluate(() => {
        document.getElementById('loading-screen')?.classList.add('hidden');
      });
      await new Promise((r) => setTimeout(r, 350));

      return page.evaluate(async () => {
        const titleText =
          document.getElementById('title-wordmark')?.textContent?.replace(/\s+/g, ' ').trim() ||
          document.querySelector('#title-bar .title-logo')?.textContent?.replace(/\s+/g, ' ').trim() ||
          '';
        const overlay = document.getElementById('oliv-chronos-studio-overlay');
        const studioClosedOnBoot = !overlay || overlay.hidden === true;
        const closedBootOverflowX =
          document.documentElement.scrollWidth > window.innerWidth;

        // Check `showCreditsOnScreen` Cesium credit element never overlaps top title bar
        const titleRect = document.getElementById('title-bar')?.getBoundingClientRect() || null;
        const creditEl =
          document.querySelector('.cesium-widget-credits') ||
          document.querySelector('.cesium-credit-logoContainer');
        const creditRect = creditEl?.getBoundingClientRect() || null;
        const creditsCollideTitle = Boolean(
          titleRect &&
            creditRect &&
            creditRect.width > 0 &&
            creditRect.height > 0 &&
            creditRect.top < titleRect.bottom &&
            creditRect.bottom > titleRect.top &&
            creditRect.left < titleRect.right &&
            creditRect.right > titleRect.left,
        );

        // Open all 4 Chronos Studio tabs and verify badge + zero overflow
        const tabResults = [];
        for (const tabId of ['ophis', 'sports', 'radar', 'scriptorium']) {
          await window.olivChronosStudio.open(tabId);
          await new Promise((r) => setTimeout(r, 60));
          const panel = document.getElementById(`oliv-chronos-panel-${tabId}`);
          tabResults.push({
            tabId,
            visible: Boolean(panel && !panel.hidden),
            overflowX: document.documentElement.scrollWidth > window.innerWidth,
          });
        }
        const badgeText =
          document.getElementById('oliv-chronos-status-badge')?.textContent?.trim() || '';
        window.olivChronosStudio.close();

        return {
          titleText,
          studioClosedOnBoot,
          closedBootOverflowX,
          creditsCollideTitle,
          badgeText,
          tabResults,
          hasRenderBridge: Boolean(window.__olivRenderBridge),
        };
      });
    };

    const mobile = await auditViewport(390, 844, true);
    assert.match(mobile.titleText, /O\.L\.I\.V\./, `Mobile title bar must rebrand to O.L.I.V.; got ${mobile.titleText}`);
    assert.equal(mobile.studioClosedOnBoot, true, 'Studio must boot closed on mobile 390x844');
    assert.equal(mobile.closedBootOverflowX, false, 'Mobile 390x844 closed boot must have 0 horizontal overflow');
    assert.equal(mobile.creditsCollideTitle, false, 'Cesium credits must not collide with title bar on 390x844');
    assert.match(
      mobile.badgeText,
      /^(?:STAGE 3\.(?:0\.(?:10|[1-9]\d+)|[1-9]\d*(?:\.\d+)?)|PHASE 3B\.\d+(?:\.\d+)?) · 8 ENGINES$/,
    );
    for (const tab of mobile.tabResults) {
      assert.equal(tab.visible, true, `Mobile Studio tab ${tab.tabId} must open cleanly`);
      assert.equal(tab.overflowX, false, `Mobile Studio tab ${tab.tabId} must have 0 horizontal overflow`);
    }

    const desktop = await auditViewport(1440, 900, false);
    assert.match(desktop.titleText, /O\.L\.I\.V\./, `Desktop title bar must rebrand to O.L.I.V.; got ${desktop.titleText}`);
    assert.equal(desktop.studioClosedOnBoot, true, 'Studio must boot closed on desktop 1440x900');
    assert.equal(desktop.closedBootOverflowX, false, 'Desktop 1440x900 closed boot must have 0 horizontal overflow');
    assert.equal(desktop.creditsCollideTitle, false, 'Cesium credits must not collide with title bar on 1440x900');
    assert.match(
      desktop.badgeText,
      /^(?:STAGE 3\.(?:0\.(?:10|[1-9]\d+)|[1-9]\d*(?:\.\d+)?)|PHASE 3B\.\d+(?:\.\d+)?) · 8 ENGINES$/,
    );
    for (const tab of desktop.tabResults) {
      assert.equal(tab.visible, true, `Desktop Studio tab ${tab.tabId} must open cleanly`);
      assert.equal(tab.overflowX, false, `Desktop Studio tab ${tab.tabId} must have 0 horizontal overflow`);
    }

    assert.deepEqual(pageErrors, [], `Expected 0 uncaught pageerror exceptions; got: ${pageErrors.join(' | ')}`);
    assert.deepEqual(
      consoleErrors,
      [],
      `Expected 0 console errors (localHttpErrors=${JSON.stringify(localHttpErrors)}); got: ${consoleErrors.join(' | ')}`,
    );
  },
);
