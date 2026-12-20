import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Window } from 'happy-dom';
import {
  AUSTRALIA_ORBIT_PRESET,
  CREST_MENU_OUTSIDE_DEBOUNCE_MS,
  installCrestQuickMenu,
  MALLALA_OVERHEAD_PRESET,
  SA_REGIONAL_PRESET,
} from '../../src/oliv/boot.js';
import { installOlivMobileUx } from '../../src/oliv/mobileUx.js';
import {
  GPS_FALLBACK_QUERY_OPTIONS,
  GPS_HIGH_ACCURACY_TIMEOUT_MS,
  GPS_LOCATE_HIGH_ACCURACY_OPTIONS,
  installMyLocationBeacon,
} from '../../src/oliv/myLocation.mjs';
import { installSovereignVault } from '../../src/oliv/storageVault.mjs';
import {
  formatExpandedSaSuffix,
  formatSingleClockTime,
} from '../../src/oliv/timeUtils.mjs';
import {
  verifyCompiledDist,
  verifyIntegrityOnDisk,
} from '../../src/oliv/verifyIntegrity.mjs';
import {
  buildOlivRenderBridgeSnippet,
  injectOlivRuntimeHooks,
} from '../../src/oliv/viteOlivPlugin.mjs';

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

function createMockCesiumRuntime() {
  const entitiesMap = new Map();
  const flyCalls = [];
  let cancelFlightCalls = 0;
  let requestRenderCalls = 0;
  let destroyed = false;

  const mockCesium = {
    Cartesian3: {
      fromDegrees: (lon, lat, height = 0) => ({ lon, lat, height }),
    },
    Cartesian2: class Cartesian2 {
      constructor(x, y) {
        this.x = x;
        this.y = y;
      }
    },
    Color: {
      fromCssColorString: (hex) => ({
        hex,
        alpha: 1,
        withAlpha(alpha) {
          return { hex, alpha };
        },
      }),
    },
    Math: {
      toRadians: (deg) => (deg * Math.PI) / 180,
      toDegrees: (rad) => (rad * 180) / Math.PI,
    },
    HeightReference: {
      CLAMP_TO_GROUND: 'CLAMP_TO_GROUND',
    },
    ClassificationType: {
      BOTH: 'BOTH',
    },
    CallbackProperty: class CallbackProperty {
      constructor(fn, isConstant) {
        this.fn = fn;
        this.isConstant = isConstant;
      }
    },
  };

  const mockViewer = {
    trackedEntity: { id: 'tracked-aircraft-1' },
    isDestroyed: () => destroyed,
    destroy: () => {
      destroyed = true;
    },
    camera: {
      positionCartographic: {
        latitude: (-34.4374 * Math.PI) / 180,
        longitude: (138.5099 * Math.PI) / 180,
        height: 48_000,
      },
      heading: (15 * Math.PI) / 180,
      pitch: (-75 * Math.PI) / 180,
      cancelFlight: () => {
        cancelFlightCalls += 1;
      },
      flyTo: (opts) => {
        flyCalls.push(opts);
        opts.complete?.();
      },
    },
    entities: {
      add: (spec) => {
        entitiesMap.set(spec.id, spec);
        return spec;
      },
      removeById: (id) => entitiesMap.delete(id),
      getById: (id) => entitiesMap.get(id) || null,
      get values() {
        return [...entitiesMap.values()];
      },
    },
    scene: {
      requestRender: () => {
        requestRenderCalls += 1;
      },
    },
  };

  return {
    mockCesium,
    mockViewer,
    entitiesMap,
    flyCalls,
    getCancelFlightCalls: () => cancelFlightCalls,
    getRequestRenderCalls: () => requestRenderCalls,
  };
}

test('Step 1F.1: __olivRenderBridge injects cleanly into src/render/cesium/applicationViewer.js, executes camera/GPS/waypoint bridge methods, and is verified by verifyIntegrity', () => {
  const viewerFilePath = path.join(
    REPO_ROOT,
    'src/render/cesium/applicationViewer.js',
  );
  const rawSource = readFileSync(viewerFilePath, 'utf8');
  // Zero-Touch Upstream Isolation: tracked upstream file stays untouched on disk
  assert.equal(rawSource.includes('__olivRenderBridge'), false);

  const transformed = injectOlivRuntimeHooks(
    rawSource,
    '/repo/src/render/cesium/applicationViewer.js',
  );
  assert.ok(transformed.includes('globalThis.__olivRenderBridge = olivBridge'));
  assert.ok(transformed.includes('oliv:render-bridge-ready'));

  // Execute the injected bridge snippet against a faithful Cesium + Viewer runtime
  const runtime = createMockCesiumRuntime();
  const prevBridge = globalThis.__olivRenderBridge;
  const prevDispatch = globalThis.dispatchEvent;
  let readyEventBridge = null;
  globalThis.dispatchEvent = (ev) => {
    if (ev?.type === 'oliv:render-bridge-ready') {
      readyEventBridge = ev.detail || null;
    }
    return true;
  };
  try {
    const runner = new Function(
      'Cesium',
      'viewer',
      buildOlivRenderBridgeSnippet(),
    );
    runner(runtime.mockCesium, runtime.mockViewer);

    const bridge = globalThis.__olivRenderBridge;
    assert.ok(bridge, '__olivRenderBridge mounted on globalThis');
    assert.equal(bridge.isReady(), true);
    assert.equal(readyEventBridge, bridge);

    // 1. flyToDegrees clears trackedEntity, cancels active flight, flies with radians, and requests render
    const flew = bridge.flyToDegrees({
      lon: 138.5099,
      lat: -34.4374,
      height: 1800,
      headingDeg: 10,
      pitchDeg: -85,
      duration: 1.2,
    });
    assert.equal(flew, true);
    assert.equal(runtime.mockViewer.trackedEntity, undefined);
    assert.equal(runtime.getCancelFlightCalls(), 1);
    assert.equal(runtime.flyCalls.length, 1);
    assert.deepEqual(runtime.flyCalls[0].destination, {
      lon: 138.5099,
      lat: -34.4374,
      height: 1800,
    });
    assert.ok(
      Math.abs(runtime.flyCalls[0].orientation.pitch - (-85 * Math.PI) / 180) <
        1e-9,
    );
    assert.ok(runtime.getRequestRenderCalls() >= 1);

    // 2. getCameraView reads degrees/meters cleanly
    const view = bridge.getCameraView();
    assert.deepEqual(view, {
      lat: -34.4374,
      lon: 138.5099,
      height: 48000,
      headingDeg: 15,
      pitchDeg: -75,
    });

    // 3. setGpsBeacon renders 3D-Tiles-safe CLAMP_TO_GROUND + POSITIVE_INFINITY beacon, pulse, accuracy circle & heading
    const beforeRender = runtime.getRequestRenderCalls();
    const okBeacon = bridge.setGpsBeacon({
      lon: 138.5099,
      lat: -34.4374,
      accuracyMeters: 35,
      headingDeg: 45,
      visible: true,
    });
    assert.equal(okBeacon, true);
    assert.ok(runtime.getRequestRenderCalls() > beforeRender);
    const beacon = runtime.entitiesMap.get('oliv-user-gps-beacon');
    const core = runtime.entitiesMap.get('oliv-user-gps-core');
    const pulse = runtime.entitiesMap.get('oliv-user-gps-pulse');
    const accuracy = runtime.entitiesMap.get('oliv-user-gps-accuracy');
    const heading = runtime.entitiesMap.get('oliv-user-gps-heading');
    assert.ok(beacon && core && pulse && accuracy && heading);
    assert.equal(beacon.point.heightReference, 'CLAMP_TO_GROUND');
    assert.equal(
      beacon.point.disableDepthTestDistance,
      Number.POSITIVE_INFINITY,
    );
    assert.equal(beacon.point.color.hex, '#00E5FF');
    assert.equal(beacon.point.outlineColor.hex, '#FFFFFF');
    assert.equal(beacon.point.eyeOffset.z, -5);
    assert.equal(core.point.color.hex, '#FFFFFF');
    assert.equal(core.point.eyeOffset.z, -6);
    assert.equal(accuracy.ellipse.semiMajorAxis, 35);
    assert.equal(accuracy.ellipse.heightReference, 'CLAMP_TO_GROUND');
    assert.equal(accuracy.ellipse.classificationType, 'BOTH');
    assert.equal(heading.polyline.clampToGround, true);

    // Clearing GPS beacon removes all 5 entities
    bridge.setGpsBeacon({ visible: false });
    assert.equal(runtime.entitiesMap.has('oliv-user-gps-core'), false);
    assert.equal(runtime.entitiesMap.has('oliv-user-gps-beacon'), false);
    assert.equal(runtime.entitiesMap.has('oliv-user-gps-pulse'), false);
    assert.equal(runtime.entitiesMap.has('oliv-user-gps-accuracy'), false);
    assert.equal(runtime.entitiesMap.has('oliv-user-gps-heading'), false);

    // 4. syncVaultWaypoints renders Ophis Gold pins with standardized oliv-waypoint-* IDs below GPS eyeOffset
    const renderedCount = bridge.syncVaultWaypoints([
      {
        id: 'wp-mallala',
        lat: -34.4374,
        lon: 138.5099,
        label: 'Mallala Gate',
      },
    ]);
    assert.equal(renderedCount, 1);
    const wpEntity = runtime.entitiesMap.get('oliv-waypoint-wp-mallala');
    assert.ok(wpEntity);
    assert.equal(wpEntity.point.color.hex, '#D4AF37');
    assert.equal(wpEntity.point.heightReference, 'CLAMP_TO_GROUND');
    assert.equal(wpEntity.point.eyeOffset.z, 0);
    assert.equal(
      wpEntity.point.disableDepthTestDistance,
      Number.POSITIVE_INFINITY,
    );
    assert.equal(
      wpEntity.label.disableDepthTestDistance,
      Number.POSITIVE_INFINITY,
    );

    // Destroyed viewer reports isReady() === false
    runtime.mockViewer.destroy();
    assert.equal(bridge.isReady(), false);
  } finally {
    if (prevDispatch !== undefined) {
      globalThis.dispatchEvent = prevDispatch;
    } else {
      delete globalThis.dispatchEvent;
    }
    if (prevBridge !== undefined) {
      globalThis.__olivRenderBridge = prevBridge;
    } else {
      delete globalThis.__olivRenderBridge;
    }
  }

  // verifyIntegrity enforces __olivRenderBridge in compiled dist chunks
  const missingBridge = verifyCompiledDist({
    indexHtml:
      '<!doctype html><head><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content" /><link rel="manifest" href="/manifest.webmanifest" /><link rel="icon" href="/oliv/brand/favicon-v33.svg" /><link rel="apple-touch-icon" href="/oliv/brand/apple-touch-icon-v33.png" /><meta name="theme-color" content="#080C14" /><title>O.L.I.V. OMNI</title></head><body><img src="/oliv/brand/crest-hero-v33.png" /></body>',
    manifestJson: JSON.stringify({
      name: 'O.L.I.V. OMNI',
      short_name: 'O.L.I.V.',
      id: '/',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      background_color: '#080C14',
      theme_color: '#080C14',
      icons: [
        {
          src: '/oliv/brand/icon-192-v33.png',
          sizes: '192x192',
          purpose: 'any',
        },
        {
          src: '/oliv/brand/icon-512-v33.png',
          sizes: '512x512',
          purpose: 'any',
        },
      ],
    }),
    chunks: {
      'assets/index.js': 'O.L.I.V. OMNI basemaps.cartocdn.com',
    },
  });
  assert.equal(missingBridge.ok, false);
  assert.ok(missingBridge.errors.some((e) => e.includes('__olivRenderBridge')));

  const wiring = verifyIntegrityOnDisk(REPO_ROOT, { requireDist: false });
  assert.equal(wiring.ok, true, wiring.errors.join('; '));
});

test('Step 1F.2: myLocation.mjs shows LOCATING GPS..., falls back after 7s high-accuracy timeout, hydrates vault pins on boot, uses __olivRenderBridge, and positions Drop Pin above #oliv-my-location-btn', async () => {
  assert.equal(GPS_HIGH_ACCURACY_TIMEOUT_MS, 7_000);
  assert.deepEqual(GPS_LOCATE_HIGH_ACCURACY_OPTIONS, {
    enableHighAccuracy: true,
    timeout: 7_000,
    maximumAge: 5_000,
  });
  assert.equal(GPS_FALLBACK_QUERY_OPTIONS.enableHighAccuracy, false);

  const win = new Window({
    url: 'https://oliv-sydney.a.run.app/',
    width: 390,
    height: 844,
  });
  const vault = installSovereignVault(win, { indexedDB: null });
  // Pre-seed a saved field waypoint before boot to test boot hydration
  await vault.put('waypoints', {
    id: 'saved-wp-1',
    type: 'gps-waypoint',
    label: 'Mallala Shed',
    lat: -34.4374,
    lon: 138.5099,
  });

  const bridgeCalls = {
    flyTo: [],
    beacon: [],
    waypoints: [],
  };
  let cameraHeight = 45_000;
  win.__olivRenderBridge = {
    isReady: () => true,
    getCameraView: () => ({
      lat: -34.4374,
      lon: 138.5099,
      height: cameraHeight,
      headingDeg: 0,
      pitchDeg: -90,
    }),
    flyToDegrees: (opts) => {
      bridgeCalls.flyTo.push(opts);
      return true;
    },
    setGpsBeacon: (opts) => {
      bridgeCalls.beacon.push(opts);
      return true;
    },
    syncVaultWaypoints: (list) => {
      bridgeCalls.waypoints.push(list);
      return list.length;
    },
  };

  // Simulate high-accuracy timeout (code 3) -> automatic low-accuracy fallback
  const geoCalls = [];
  let triggerFallbackFix = null;
  let watchSeq = 0;
  Object.defineProperty(win.navigator, 'geolocation', {
    value: {
      watchPosition(success, err, opts) {
        watchSeq += 1;
        geoCalls.push(opts);
        if (opts.enableHighAccuracy === true) {
          // Wait until caller inspects LOCATING GPS... toast, then fire timeout
          queueMicrotask(() => err({ code: 3, message: 'Timeout expired' }));
        } else {
          triggerFallbackFix = () =>
            success({
              coords: {
                latitude: -34.4374,
                longitude: 138.5099,
                accuracy: 28,
                altitude: 42,
                heading: null,
                speed: 0,
              },
              timestamp: Date.now(),
            });
        }
        return watchSeq;
      },
      clearWatch: () => {},
    },
    configurable: true,
  });

  const gps = installMyLocationBeacon(win, { vault });
  await new Promise((r) => setTimeout(r, 15));

  // Boot hydrated saved vault waypoint onto __olivRenderBridge
  assert.ok(bridgeCalls.waypoints.length >= 1);
  assert.equal(bridgeCalls.waypoints[0].length, 1);
  assert.equal(bridgeCalls.waypoints[0][0].id, 'saved-wp-1');

  // Tap My Location -> immediately shows LOCATING GPS... toast (LIVE_FREE_EXPLORE)
  win.document.getElementById('oliv-my-location-btn').click();
  assert.equal(
    win.document.getElementById('oliv-hud-toast')?.textContent,
    'LOCATING GPS...',
  );

  // High-accuracy timed out -> fallback called with enableHighAccuracy: false
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(geoCalls.length, 2);
  assert.equal(geoCalls[0].enableHighAccuracy, true);
  assert.equal(geoCalls[0].timeout, 7_000);
  assert.equal(geoCalls[1].enableHighAccuracy, false);
  assert.equal(typeof triggerFallbackFix, 'function');

  // Fallback fix arrives in LIVE_FREE_EXPLORE -> renders beacon via __olivRenderBridge while keeping camera unlocked
  triggerFallbackFix();
  assert.equal(bridgeCalls.flyTo.length, 0);
  assert.equal(bridgeCalls.beacon.at(-1).visible, true);
  assert.equal(bridgeCalls.beacon.at(-1).accuracyMeters, 28);

  // 2nd tap -> LIVE_FOLLOW_LOCK centres & flies to 1500m
  win.document.getElementById('oliv-my-location-btn').click();
  assert.equal(gps.getMode(), 'LIVE_FOLLOW_LOCK');
  assert.equal(bridgeCalls.flyTo.length, 1);
  assert.equal(bridgeCalls.flyTo[0].lat, -34.4374);
  assert.equal(bridgeCalls.flyTo[0].lon, 138.5099);
  assert.equal(bridgeCalls.flyTo[0].height, 1500);

  // Drop Pin button becomes visible and saves + syncs all vault waypoints
  const dropBtn = win.document.getElementById('oliv-drop-gps-pin-btn');
  assert.equal(dropBtn.hidden, false);
  await gps.dropPin();
  assert.equal(bridgeCalls.waypoints.at(-1).length, 2);

  // CSS places Drop Pin + Pins (N) row cleanly above #oliv-my-location-btn without covering bottom LIVE clock pill
  const css = win.document.getElementById('oliv-my-location-styles').textContent;
  assert.match(
    css,
    /body\.oliv-mobile #oliv-gps-pin-row\s*\{[\s\S]*position:\s*fixed;[\s\S]*right:\s*12px;[\s\S]*bottom:\s*calc\(var\(--mobile-nav-h,\s*58px\)\s*\+\s*52px/,
  );

  gps.disconnect();
});

test('Step 1F.3: 1-tap Phoenix crest menu suppresses upstream globe reset, survives 0.5s-2s hold/release without flashing closed, and routes all 5 camera commands through __olivRenderBridge', async () => {
  assert.equal(CREST_MENU_OUTSIDE_DEBOUNCE_MS, 400);
  const win = new Window({
    url: 'https://oliv-sydney.a.run.app/',
    width: 390,
    height: 844,
  });
  let upstreamResetCalls = 0;
  win.document.body.innerHTML = `
    <div id="title-bar">
      <h1><button type="button" class="title-logo brand-logo"></button></h1>
    </div>
    <div id="outside-map"></div>
  `;
  const logoBtn = win.document.querySelector('#title-bar .title-logo');
  // Upstream's bubble-phase globe reset click handler
  logoBtn.addEventListener('click', () => {
    upstreamResetCalls += 1;
  });

  const flyCalls = [];
  win.__olivRenderBridge = {
    isReady: () => true,
    flyToDegrees: (opts) => {
      flyCalls.push(opts);
      return true;
    },
    getCameraView: () => ({
      lat: -34.9285,
      lon: 138.6007,
      height: 3200,
      headingDeg: 12,
      pitchDeg: -80,
    }),
  };

  let clockNow = 10_000;
  const vault = installSovereignVault(win, { indexedDB: null });
  const menu = installCrestQuickMenu(win, {
    vault,
    now: () => clockNow,
  });

  // CSS suppresses mobile touch callout & user selection on Phoenix crest
  const css = win.document.getElementById('oliv-crest-menu-styles').textContent;
  assert.match(
    css,
    /#title-bar \.title-logo\s*\{[\s\S]*-webkit-touch-callout:\s*none !important;[\s\S]*user-select:\s*none !important;/,
  );

  // 1-tap opens menu immediately & suppresses upstream reset handler
  logoBtn.click();
  const menuEl = win.document.getElementById('oliv-crest-menu');
  assert.equal(menuEl.hidden, false);
  assert.equal(upstreamResetCalls, 0);

  // Outside pointerdown within 400ms debounce NEVER closes the menu
  clockNow += 250;
  win.document
    .getElementById('outside-map')
    .dispatchEvent(new win.Event('pointerdown', { bubbles: true }));
  assert.equal(menuEl.hidden, false);

  // Outside pointerdown AFTER 400ms debounce closes cleanly
  clockNow += 250;
  win.document
    .getElementById('outside-map')
    .dispatchEvent(new win.Event('pointerdown', { bubbles: true }));
  assert.equal(menuEl.hidden, true);

  // Long hold (0.5s-2s): contextmenu fires + is prevented + opens menu, trailing release click NEVER closes it!
  clockNow += 1_000;
  const ctxEv = new win.Event('contextmenu', {
    bubbles: true,
    cancelable: true,
  });
  logoBtn.dispatchEvent(ctxEv);
  assert.equal(ctxEv.defaultPrevented, true);
  assert.equal(menuEl.hidden, false);
  // Finger releases 200ms later triggering trailing click -> stays open!
  clockNow += 200;
  logoBtn.click();
  assert.equal(menuEl.hidden, false);
  assert.equal(upstreamResetCalls, 0);

  // Exercise all 5 camera actions through __olivRenderBridge
  win.document.getElementById('oliv-menu-sa-regional').click();
  assert.equal(flyCalls.length, 1);
  assert.equal(flyCalls[0].lat, SA_REGIONAL_PRESET.lat);
  assert.equal(flyCalls[0].height, SA_REGIONAL_PRESET.heightM);

  clockNow += 600;
  logoBtn.click();
  win.document.getElementById('oliv-menu-mallala').click();
  assert.equal(flyCalls.length, 2);
  assert.equal(flyCalls[1].height, MALLALA_OVERHEAD_PRESET.heightM);

  clockNow += 600;
  logoBtn.click();
  win.document.getElementById('oliv-menu-set-home').click();
  await new Promise((r) => setTimeout(r, 15));
  const storedHome = await vault.getPreference('custom_home');
  assert.equal(storedHome.lat, -34.9285);
  assert.equal(storedHome.heightM, 3200);

  clockNow += 600;
  logoBtn.click();
  win.document.getElementById('oliv-menu-jump-home').click();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(flyCalls.length, 3);
  assert.equal(flyCalls[2].lat, -34.9285);
  assert.equal(flyCalls[2].height, 3200);

  clockNow += 600;
  logoBtn.click();
  win.document.getElementById('oliv-menu-reset-australia').click();
  assert.equal(flyCalls.length, 4);
  assert.equal(flyCalls[3].lat, AUSTRALIA_ORBIT_PRESET.lat);
  assert.equal(flyCalls[3].lon, AUSTRALIA_ORBIT_PRESET.lon);
  assert.equal(flyCalls[3].height, AUSTRALIA_ORBIT_PRESET.heightM);

  menu.disconnect();
});

test('Step 1F.4: #key-setup mobile CSS prevents 38px crushed cards with flex: 0 0 auto + overflow: visible on every provider row', () => {
  const win = new Window({ width: 390, height: 844 });
  win.matchMedia = (q) => ({
    matches: q.includes('767.98'),
    addEventListener() {},
    removeEventListener() {},
  });
  win.document.body.className = 'mobile-shell';
  win.document.body.innerHTML = `<aside id="key-setup" class="visible"><div class="key-setup-rows"><section class="key-setup-row"></section></div></aside>`;
  const ux = installOlivMobileUx(win);
  const css = win.document.getElementById('oliv-mobile-ux-styles').textContent;

  // Outer modal / rows container owns vertical scroll with horizontal overflow hidden
  assert.match(
    css,
    /body\.oliv-mobile #key-setup\s*\{[\s\S]*overflow-y:\s*auto !important;[\s\S]*overflow-x:\s*hidden !important;/,
  );
  assert.match(
    css,
    /body\.oliv-mobile #key-setup \.key-setup-rows\s*\{[\s\S]*display:\s*flex !important;[\s\S]*flex-direction:\s*column !important;[\s\S]*overflow-y:\s*auto !important;[\s\S]*overflow-x:\s*hidden !important;/,
  );

  // Every individual provider card expands naturally with ZERO per-card scrollbars
  const rowRuleMatch =
    /body\.oliv-mobile #key-setup \.key-setup-row\s*\{([^}]+)\}/.exec(css);
  assert.ok(rowRuleMatch, '.key-setup-row mobile rule present');
  const rowRule = rowRuleMatch[1];
  assert.match(rowRule, /flex:\s*0 0 auto !important;/);
  assert.match(rowRule, /height:\s*auto !important;/);
  assert.match(rowRule, /max-height:\s*none !important;/);
  assert.match(rowRule, /overflow:\s*visible !important;/);
  assert.equal(
    /overflow-x:\s*hidden/.test(rowRule),
    false,
    'Individual provider cards must NEVER set overflow-x: hidden (which forces overflow-y: auto mini-scrollbars)',
  );

  // Header rows wrap cleanly without clipping
  const headRuleMatch =
    /body\.oliv-mobile #key-setup \.key-setup-row-head,\s*body\.oliv-mobile #key-setup \.key-setup-cloud-auth\s*\{([^}]+)\}/.exec(
      css,
    );
  assert.ok(headRuleMatch);
  assert.match(headRuleMatch[1], /flex-wrap:\s*wrap !important;/);
  assert.match(headRuleMatch[1], /min-width:\s*0 !important;/);
  assert.match(headRuleMatch[1], /overflow:\s*visible !important;/);

  ux.disconnect();
});

test('Step 1F.5: Clock layout removes overlapping slider badge, appends SA suffix inside expanded time header pill, and switches collapsed mobile LIVE pill cleanly UTC <-> ACDT/ACST', async () => {
  // Pure helpers: summer ACDT (+10:30) and winter ACST (+09:30)
  assert.deepEqual(formatSingleClockTime('2026-12-14T07:57:00Z', 'utc'), {
    time: '07:57',
    badge: 'UTC',
    utcOffsetLabel: 'UTC+00:00',
    mode: 'utc',
  });
  assert.deepEqual(formatSingleClockTime('2026-12-14T07:57:00Z', 'adelaide'), {
    time: '18:27',
    badge: 'ACDT',
    utcOffsetLabel: 'UTC+10:30',
    mode: 'adelaide',
  });
  assert.equal(
    formatExpandedSaSuffix('2026-12-14T07:57:00Z'),
    ' · 18:27 ACDT',
  );
  assert.deepEqual(formatSingleClockTime('2026-07-15T07:57:00Z', 'adelaide'), {
    time: '17:27',
    badge: 'ACST',
    utcOffsetLabel: 'UTC+09:30',
    mode: 'adelaide',
  });
  assert.equal(
    formatExpandedSaSuffix('2026-07-15T07:57:00Z'),
    ' · 17:27 ACST',
  );

  // Live DOM check on mobile < 768px with real WorldTimeline DOM structure
  const win = new Window({ width: 390, height: 844 });
  win.matchMedia = (q) => ({
    matches: q.includes('767.98'),
    addEventListener() {},
    removeEventListener() {},
  });
  win.document.body.className = 'mobile-shell';
  win.document.body.innerHTML = `
    <div id="world-timeline">
      <div class="world-timeline-track">
        <div class="world-timeline-fill"></div>
        <time class="world-timeline-time" datetime="2026-12-14T07:57:00Z">Dec 14 · 07:57 UTC</time>
      </div>
      <button class="world-timeline-live is-live" aria-pressed="true">Live</button>
    </div>
  `;
  const ux = installOlivMobileUx(win);

  // Zero #oliv-desktop-tz-toggle injected into .world-timeline-track
  assert.equal(win.document.getElementById('oliv-desktop-tz-toggle'), null);
  const trackChildren = [
    ...win.document.querySelector('.world-timeline-track').children,
  ];
  assert.equal(
    trackChildren.some((el) => el.tagName === 'BUTTON'),
    false,
    'No timezone button should be injected inside .world-timeline-track',
  );

  // Expanded header timestamp pill cleanly reads `Dec 14 · 07:57 UTC · 18:27 ACDT`
  const timeEl = win.document.querySelector('time.world-timeline-time');
  assert.equal(timeEl.textContent, 'Dec 14 · 07:57 UTC · 18:27 ACDT');
  assert.equal(
    timeEl.querySelector('.oliv-tl-sa-inline')?.textContent,
    ' · 18:27 ACDT',
  );

  // Collapsed mobile LIVE pill switches cleanly: `LIVE · 07:57` + [UTC] <-> `LIVE · 18:27` + gold [ACDT]
  const tlText = win.document.querySelector(
    '#oliv-mobile-timeline-pill .oliv-tl-text',
  );
  const tzChip = win.document.getElementById('oliv-mobile-tz-toggle');
  assert.equal(tlText.textContent, 'LIVE · 07:57');
  assert.equal(tzChip.textContent, 'UTC');
  assert.equal(tzChip.getAttribute('data-tz-mode'), 'utc');

  tzChip.click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(tlText.textContent, 'LIVE · 18:27');
  assert.equal(tzChip.textContent, 'ACDT');
  assert.equal(tzChip.getAttribute('data-tz-mode'), 'adelaide');

  // Tap again -> returns cleanly to single-time UTC
  tzChip.click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(tlText.textContent, 'LIVE · 07:57');
  assert.equal(tzChip.textContent, 'UTC');
  assert.equal(tzChip.getAttribute('data-tz-mode'), 'utc');

  ux.disconnect();
});
