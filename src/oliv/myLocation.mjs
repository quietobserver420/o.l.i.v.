/**
 * Sovereign Client-Side GPS "My Location" Beacon & Field Pins Manager for
 * O.L.I.V. OMNI.
 *
 * Strict Privacy & Zero-Telemetry Law:
 *  - OFF on boot (0% GPS draw, zero geolocation queries until user taps).
 *  - Coordinates NEVER leave the browser: zero `fetch`, `sendBeacon`,
 *    `WebSocket`, Upstash Redis, or console logging of user lat/lon.
 *  - 3-State Tactical Cycle:
 *      0. `off`    — idle, zero watchers/entities (`window.olivGetUserLocation() === null`).
 *      1. `locate` — 1st tap: single high-accuracy fix (`getCurrentPosition`),
 *                    pulsing Electric Cyan (`#00E5FF`) puck + bright white inner
 *                    core + outer cyan halo + ground-clamped accuracy circle
 *                    rendered cleanly ABOVE saved yellow Field Pins, smooth fly-to
 *                    at `1500m` unless already zoomed `< 3000m`.
 *      2. `follow` — 2nd tap: continuous `watchPosition` + optional compass
 *                    heading wedge (`DeviceOrientationEvent`), exposing client-only
 *                    `window.olivGetUserLocation()` for distance readouts &
 *                    Stage 2 local astronomical sunset calculations.
 *      3. `off`    — 3rd tap or long-press (`>= 550ms`): `clearWatch()`, remove
 *                    orientation listeners, clear beacon/accuracy/heading
 *                    entities (`0%` idle GPS draw).
 *  - Coarse VPN/IP Guard: warns with non-blocking HUD toast whenever
 *    `coords.accuracy > 5000` meters.
 *  - Full Field Pins Manager:
 *      * 1-Tap `Drop Pin at My GPS` saved to local IndexedDB `window.olivVault`.
 *      * Tap-on-Map Pin Popover (`#oliv-waypoint-popover`) triggered via
 *        `oliv:waypoint-picked` from `__olivRenderBridge` with Rename,
 *        Copy Coords, and Delete Pin.
 *      * Compact `Pins (N)` pill beside `Drop Pin at My GPS` + `Field Pins
 *        Manager` drawer (`#oliv-pins-manager-drawer`) with 1-tap Fly To,
 *        Rename, Delete (`×`), and 2-tap confirm Clear All Pins.
 *
 * Pure browser ESM with zero Node builtins, zero `server/` imports, and zero
 * direct renderer-library namespace bindings.
 */

import { showOlivHudToast } from './hibernateGuard.mjs';

export const GPS_STATES = Object.freeze(['off', 'locate', 'follow']);
export const GPS_HIGH_ACCURACY_TIMEOUT_MS = 7_000;
export const GPS_LOCATE_HIGH_ACCURACY_OPTIONS = Object.freeze({
  enableHighAccuracy: true,
  timeout: GPS_HIGH_ACCURACY_TIMEOUT_MS,
  maximumAge: 5_000,
});
export const GPS_FALLBACK_QUERY_OPTIONS = Object.freeze({
  enableHighAccuracy: false,
  timeout: 10_000,
  maximumAge: 30_000,
});
export const GPS_QUERY_OPTIONS = Object.freeze({
  enableHighAccuracy: true,
  timeout: 10_000,
  maximumAge: 5_000,
});
export const GPS_FLY_DEFAULT_ALTITUDE_M = 1_500;
export const GPS_FLY_KEEP_THRESHOLD_M = 3_000;
export const GPS_COARSE_ACCURACY_M = 5_000;
export const GPS_LONG_PRESS_MS = 550;

const MY_LOCATION_SYMBOL = Symbol.for('oliv.myLocationInstalled');
const WGS84_A = 6_378_137.0;
const WGS84_E2 = 0.006694379990141316;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

const BEACON_ENTITY_ID = 'oliv-user-gps-beacon';
const CORE_ENTITY_ID = 'oliv-user-gps-core';
const PULSE_ENTITY_ID = 'oliv-user-gps-pulse';
const ACCURACY_ENTITY_ID = 'oliv-user-gps-accuracy';
const HEADING_ENTITY_ID = 'oliv-user-gps-heading';

/**
 * Pure WGS84 geodetic (lon, lat, heightMeters) -> ECEF Cartesian3 `{ x, y, z }`.
 * Uses the injected globe adapter's native `fromDegrees` when mounted so
 * prototype checks inside the 3D engine pass seamlessly.
 */
export function geodeticToCartesian3(lonDeg, latDeg, heightM = 0, geoBridge) {
  if (typeof geoBridge?.fromDegrees === 'function') {
    return geoBridge.fromDegrees(lonDeg, latDeg, heightM);
  }
  const lat = latDeg * DEG_TO_RAD;
  const lon = lonDeg * DEG_TO_RAD;
  const sinLat = Math.sin(lat);
  const cosLat = Math.cos(lat);
  const n = WGS84_A / Math.sqrt(1 - WGS84_E2 * sinLat * sinLat);
  return {
    x: (n + heightM) * cosLat * Math.cos(lon),
    y: (n + heightM) * cosLat * Math.sin(lon),
    z: (n * (1 - WGS84_E2) + heightM) * sinLat,
  };
}

/**
 * Compute destination geodetic point `(lat, lon)` displaced by `distanceMeters`
 * along `bearingDeg` (clockwise from true North) for compass heading rays.
 */
export function offsetGeodeticPoint(
  latDeg,
  lonDeg,
  bearingDeg,
  distanceMeters,
) {
  const angularDist = distanceMeters / WGS84_A;
  const brng = bearingDeg * DEG_TO_RAD;
  const lat1 = latDeg * DEG_TO_RAD;
  const lon1 = lonDeg * DEG_TO_RAD;
  const sinLat1 = Math.sin(lat1);
  const cosLat1 = Math.cos(lat1);
  const sinAd = Math.sin(angularDist);
  const cosAd = Math.cos(angularDist);

  const lat2 = Math.asin(sinLat1 * cosAd + cosLat1 * sinAd * Math.cos(brng));
  const lon2 =
    lon1 +
    Math.atan2(
      Math.sin(brng) * sinAd * cosLat1,
      cosAd - sinLat1 * Math.sin(lat2),
    );
  return {
    lat: lat2 * RAD_TO_DEG,
    lon: ((lon2 * RAD_TO_DEG + 540) % 360) - 180,
  };
}

/**
 * Great-circle Haversine distance in kilometers between two WGS84 points.
 */
export function haversineDistanceKm(lat1, lon1, lat2, lon2) {
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLon = (lon2 - lon1) * DEG_TO_RAD;
  const rLat1 = lat1 * DEG_TO_RAD;
  const rLat2 = lat2 * DEG_TO_RAD;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(rLat1) * Math.cos(rLat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return (WGS84_A / 1000) * c;
}

/**
 * Compute target camera altitude on GPS fix:
 * fly to `1500m` (1.5 km) unless already zoomed below `3000m` (3 km).
 */
export function resolveGpsFlyAltitude(currentAltitudeMeters) {
  if (
    Number.isFinite(currentAltitudeMeters) &&
    currentAltitudeMeters > 0 &&
    currentAltitudeMeters < GPS_FLY_KEEP_THRESHOLD_M
  ) {
    return currentAltitudeMeters;
  }
  return GPS_FLY_DEFAULT_ALTITUDE_M;
}

/**
 * Format coarse accuracy warning when accuracy exceeds 5,000 meters.
 */
export function formatCoarseAccuracyWarning(accuracyMeters) {
  if (
    !Number.isFinite(accuracyMeters) ||
    accuracyMeters <= GPS_COARSE_ACCURACY_M
  ) {
    return null;
  }
  const km =
    accuracyMeters >= 10_000
      ? Math.round(accuracyMeters / 1000)
      : Number((accuracyMeters / 1000).toFixed(1));
  // i18n-ignore: O.L.I.V. sovereign GPS coarse VPN/IP warning
  return `COARSE NETWORK FIX (±${km} km) — GPS unavailable or VPN active`;
}

function formatWaypointCoords(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return '—';
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(5)}°${ns}, ${Math.abs(lon).toFixed(5)}°${ew}`;
}

function formatWaypointTime(iso) {
  if (!iso) return 'Saved locally';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return String(iso);
  }
}

function resolveColor(hex, alpha, geoBridge) {
  if (typeof geoBridge?.fromCssColorString === 'function') {
    const base = geoBridge.fromCssColorString(hex);
    if (typeof alpha === 'number' && typeof base?.withAlpha === 'function') {
      return base.withAlpha(alpha);
    }
    return base;
  }
  return { css: hex, alpha: alpha ?? 1 };
}

function readCameraAltitudeMeters(renderBridge, viewer, targetWindow) {
  if (renderBridge?.isReady?.()) {
    const view = renderBridge.getCameraView?.();
    if (Number.isFinite(view?.height) && view.height >= 0) {
      return view.height;
    }
  }
  const height = viewer?.camera?.positionCartographic?.height;
  if (Number.isFinite(height) && height >= 0) return height;
  const fallback =
    targetWindow?.__OLIV_CAMERA_ALTITUDE_M__ ??
    globalThis.__OLIV_CAMERA_ALTITUDE_M__;
  return Number.isFinite(fallback) ? fallback : null;
}

const MY_LOCATION_STYLES = `
/* ── O.L.I.V. Sovereign Client-Side GPS Reticle & Field Pins Manager ── */
#oliv-gps-dock {
  position: fixed;
  z-index: 166;
  display: inline-flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
  right: 16px;
  bottom: 124px;
  pointer-events: auto;
}

#oliv-gps-pin-row {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  flex-wrap: nowrap;
}

#oliv-gps-pin-row[hidden] {
  display: none !important;
}

body:is(.cockpit-mode, .scene-playback-mode, .ui-clean-view, .recording-mode, .oliv-mobile-chat-open, .oliv-mobile-library-open, .oliv-mobile-search-open, .oliv-mobile-keysetup-open) #oliv-gps-dock {
  display: none !important;
  pointer-events: none !important;
}

@media (max-width: 767.98px) {
  body.oliv-mobile #oliv-gps-dock {
    right: 12px;
    bottom: calc(var(--mobile-nav-h, 58px) + env(safe-area-inset-bottom, 0px) + 10px);
    flex-direction: column;
    align-items: flex-end;
  }
  body.oliv-mobile #oliv-gps-pin-row {
    position: fixed;
    right: 12px;
    bottom: calc(var(--mobile-nav-h, 58px) + 52px + env(safe-area-inset-bottom, 0px));
    max-width: calc(100vw - 24px);
    z-index: 167;
  }
  body.oliv-mobile[data-mobile-sheet] #oliv-gps-dock,
  body.oliv-mobile[data-mobile-sheet] #oliv-gps-pin-row,
  body.oliv-mobile.oliv-mobile-timeline-expanded #oliv-gps-pin-row {
    display: none !important;
  }
}

#oliv-my-location-btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  padding: 0;
  border-radius: 999px;
  border: 1px solid rgba(0, 229, 255, 0.34);
  background: rgba(8, 12, 20, 0.9);
  color: rgba(226, 244, 252, 0.9);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.45);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  cursor: pointer;
  touch-action: manipulation;
  transition: border-color 160ms ease, color 160ms ease, transform 140ms ease;
}

#oliv-my-location-btn:hover,
#oliv-my-location-btn:focus-visible {
  border-color: var(--oliv-cyan, #00E5FF);
  color: var(--oliv-cyan, #00E5FF);
  outline: none;
}

#oliv-my-location-btn[data-gps-state='locate'] {
  border-color: var(--oliv-cyan, #00E5FF);
  color: var(--oliv-cyan, #00E5FF);
  box-shadow: 0 0 14px rgba(0, 229, 255, 0.42), 0 4px 14px rgba(0, 0, 0, 0.5);
}

#oliv-my-location-btn[data-gps-state='follow'] {
  border-color: var(--oliv-gold, #D4AF37);
  color: var(--oliv-gold, #D4AF37);
  box-shadow: 0 0 16px rgba(212, 175, 55, 0.5), 0 0 8px rgba(0, 229, 255, 0.35);
}

#oliv-drop-gps-pin-btn,
#oliv-pins-manager-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  padding: 0 10px;
  border-radius: 999px;
  background: rgba(8, 12, 20, 0.92);
  font: 600 10.5px/1 var(--font-mono, ui-monospace, monospace);
  letter-spacing: 0.05em;
  white-space: nowrap;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.48);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  cursor: pointer;
  touch-action: manipulation;
}

#oliv-drop-gps-pin-btn {
  border: 1px solid rgba(212, 175, 55, 0.55);
  color: var(--oliv-gold, #D4AF37);
}

#oliv-pins-manager-btn {
  border: 1px solid rgba(0, 229, 255, 0.48);
  color: var(--oliv-cyan, #00E5FF);
}

#oliv-drop-gps-pin-btn[hidden],
#oliv-pins-manager-btn[hidden] {
  display: none !important;
}

/* ── Tap-on-Map Field Pin Floating Popover ── */
#oliv-waypoint-popover {
  position: fixed;
  z-index: 1280;
  width: min(296px, calc(100vw - 24px));
  padding: 12px 13px;
  border-radius: 12px;
  border: 1px solid rgba(212, 175, 55, 0.55);
  background: rgba(8, 12, 20, 0.96);
  color: #eef4fa;
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(0, 229, 255, 0.14);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  font-family: var(--font-sans, system-ui, -apple-system, sans-serif);
}

#oliv-waypoint-popover[hidden] {
  display: none !important;
}

.oliv-wp-pop-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}

.oliv-wp-pop-title {
  font-size: 13px;
  font-weight: 700;
  color: #D4AF37;
  line-height: 1.3;
  word-break: break-word;
}

.oliv-wp-pop-close {
  flex: 0 0 auto;
  width: 24px;
  height: 24px;
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.05);
  color: #c8d6e5;
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
}

.oliv-wp-pop-meta {
  font: 500 11px/1.45 var(--font-mono, ui-monospace, monospace);
  color: #9fb2c8;
  margin-bottom: 10px;
}

.oliv-wp-pop-rename-row {
  display: flex;
  gap: 6px;
  margin-bottom: 10px;
}

.oliv-wp-pop-rename-row[hidden] {
  display: none !important;
}

.oliv-wp-pop-input {
  flex: 1 1 auto;
  min-width: 0;
  height: 30px;
  padding: 0 8px;
  border-radius: 6px;
  border: 1px solid rgba(0, 229, 255, 0.45);
  background: rgba(14, 21, 35, 0.95);
  color: #f4f8fc;
  font-size: 12px;
}

.oliv-wp-pop-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.oliv-wp-btn {
  flex: 1 1 auto;
  min-height: 30px;
  padding: 0 9px;
  border-radius: 7px;
  border: 1px solid rgba(0, 229, 255, 0.34);
  background: rgba(0, 229, 255, 0.08);
  color: #d9f6ff;
  font: 600 11px/1 var(--font-mono, ui-monospace, monospace);
  letter-spacing: 0.03em;
  cursor: pointer;
  white-space: nowrap;
}

.oliv-wp-btn-gold {
  border-color: rgba(212, 175, 55, 0.46);
  background: rgba(212, 175, 55, 0.12);
  color: #f5d877;
}

.oliv-wp-btn-danger {
  border-color: rgba(255, 82, 82, 0.52);
  background: rgba(255, 82, 82, 0.14);
  color: #ff9a9a;
}

/* ── Field Pins Manager Drawer ── */
#oliv-pins-manager-drawer {
  position: fixed;
  inset: 0;
  z-index: 1320;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: rgba(4, 7, 13, 0.72);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
}

#oliv-pins-manager-drawer[hidden] {
  display: none !important;
}

.oliv-pins-panel {
  width: min(440px, 100%);
  max-height: min(82vh, 620px);
  display: flex;
  flex-direction: column;
  border-radius: 14px;
  border: 1px solid rgba(212, 175, 55, 0.45);
  background: rgba(8, 12, 20, 0.97);
  color: #eef4fa;
  box-shadow: 0 22px 60px rgba(0, 0, 0, 0.75);
  overflow: hidden;
}

.oliv-pins-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 13px 15px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
}

.oliv-pins-title {
  font: 700 12px/1 var(--font-mono, ui-monospace, monospace);
  letter-spacing: 0.12em;
  color: #D4AF37;
  text-transform: uppercase;
}

.oliv-pins-list {
  flex: 1 1 auto;
  overflow-y: auto;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.oliv-pins-empty {
  padding: 24px 12px;
  text-align: center;
  color: #8fa3bc;
  font-size: 12.5px;
  line-height: 1.5;
}

.oliv-pin-row {
  padding: 10px 11px;
  border-radius: 9px;
  border: 1px solid rgba(255, 255, 255, 0.09);
  background: rgba(255, 255, 255, 0.03);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.oliv-pin-row-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.oliv-pin-name {
  font-size: 12.5px;
  font-weight: 600;
  color: #f3d77c;
  word-break: break-word;
}

.oliv-pin-coords {
  font: 500 10.5px/1.35 var(--font-mono, ui-monospace, monospace);
  color: #8fa6bf;
}

.oliv-pin-row-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.oliv-pins-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 11px 14px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(255, 255, 255, 0.02);
}
`;

const RETICLE_SVG = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="5.5"></circle><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"></circle><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"></path></svg>`;

/**
 * Install the sovereign client-side GPS "My Location" controller & Field Pins
 * Manager on `targetWindow`, exposing client-only `window.olivGetUserLocation()`
 * and `window.olivPinsManager`.
 */
export function installMyLocationBeacon(
  targetWindow = globalThis,
  {
    getRenderBridge = () =>
      targetWindow.__olivRenderBridge || globalThis.__olivRenderBridge || null,
    getViewer = () => targetWindow.__OLIV_ACTIVE_VIEWER__ || null,
    getGeoBridge = () => targetWindow.__OLIV_GLOBE_GEO__ || null,
    vault = null,
    hibernateGuard = null,
    longPressMs = GPS_LONG_PRESS_MS,
  } = {},
) {
  const doc = targetWindow?.document;
  if (!targetWindow || !doc) {
    return {
      getState: () => 'off',
      getUserLocation: () => null,
      tap: () => 'off',
      turnOff: () => 'off',
      dropPin: async () => null,
      syncSavedWaypoints: async () => 0,
      disconnect: () => {},
    };
  }
  if (targetWindow[MY_LOCATION_SYMBOL]) {
    return targetWindow[MY_LOCATION_SYMBOL];
  }

  let disposed = false;
  let state = 'off';
  let watchId = null;
  let pausedFollowForHibernate = false;
  let currentFix = null;
  let compassHeadingDeg = null;
  let orientationAttached = false;
  let lastCoarseWarnedAt = 0;
  let longPressTimer = null;
  let suppressNextClick = false;
  let locateRequestSeq = 0;
  let cachedWaypoints = [];
  let activePopoverWaypoint = null;
  let clearAllArmedUntil = 0;
  let clearAllTimer = null;
  const waypointEntityIds = new Set();

  const scheduleTimer =
    typeof targetWindow.setTimeout === 'function'
      ? targetWindow.setTimeout.bind(targetWindow)
      : setTimeout;
  const cancelTimer =
    typeof targetWindow.clearTimeout === 'function'
      ? targetWindow.clearTimeout.bind(targetWindow)
      : clearTimeout;

  const getGeolocation = () => targetWindow.navigator?.geolocation || null;
  const getActiveVault = () => vault || targetWindow.olivVault || null;

  const ensureStyles = () => {
    if (!doc.head || doc.getElementById('oliv-my-location-styles')) return;
    const style = doc.createElement('style');
    style.id = 'oliv-my-location-styles';
    style.textContent = MY_LOCATION_STYLES;
    doc.head.appendChild(style);
  };

  const notifyWaypointsChanged = () => {
    try {
      if (typeof targetWindow.CustomEvent === 'function') {
        targetWindow.dispatchEvent?.(
          new targetWindow.CustomEvent('oliv:waypoints-changed', {
            detail: {
              count: cachedWaypoints.length,
              waypoints: cachedWaypoints.map((w) => ({ ...w })),
            },
          }),
        );
      }
    } catch {
      /* ignore event dispatch errors */
    }
  };

  const getUserLocation = () => {
    if (state === 'off' || !currentFix) return null;
    return Object.freeze({
      lat: currentFix.lat,
      lon: currentFix.lon,
      accuracy: currentFix.accuracy,
      altitude: currentFix.altitude,
      heading: Number.isFinite(compassHeadingDeg)
        ? compassHeadingDeg
        : currentFix.heading,
      speed: currentFix.speed,
      timestamp: currentFix.timestamp,
      state,
    });
  };

  const removeBeaconEntities = () => {
    const bridge = getRenderBridge();
    if (bridge?.isReady?.() && typeof bridge.setGpsBeacon === 'function') {
      bridge.setGpsBeacon({ visible: false });
      return;
    }
    const viewer = getViewer();
    const entities = viewer?.entities;
    if (!entities?.removeById) return;
    entities.removeById(CORE_ENTITY_ID);
    entities.removeById(BEACON_ENTITY_ID);
    entities.removeById(PULSE_ENTITY_ID);
    entities.removeById(ACCURACY_ENTITY_ID);
    entities.removeById(HEADING_ENTITY_ID);
    viewer?.scene?.requestRender?.();
  };

  const renderBeaconEntities = () => {
    if (state === 'off' || !currentFix) {
      removeBeaconEntities();
      return;
    }
    const heading = Number.isFinite(compassHeadingDeg)
      ? compassHeadingDeg
      : currentFix.heading;
    const bridge = getRenderBridge();
    if (bridge?.isReady?.() && typeof bridge.setGpsBeacon === 'function') {
      bridge.setGpsBeacon({
        lon: currentFix.lon,
        lat: currentFix.lat,
        accuracyMeters: currentFix.accuracy,
        headingDeg: state === 'follow' ? heading : null,
        visible: true,
      });
      return;
    }

    const viewer = getViewer();
    const entities = viewer?.entities;
    if (!entities?.add) return;
    const geo = getGeoBridge();
    const { lat, lon, accuracy } = currentFix;
    const pos = geodeticToCartesian3(lon, lat, 0, geo);
    const radiusM = Math.max(12, Number.isFinite(accuracy) ? accuracy : 25);

    entities.removeById?.(CORE_ENTITY_ID);
    entities.removeById?.(BEACON_ENTITY_ID);
    entities.removeById?.(PULSE_ENTITY_ID);
    entities.removeById?.(ACCURACY_ENTITY_ID);
    entities.removeById?.(HEADING_ENTITY_ID);

    // Ground-clamped Electric Cyan accuracy circle
    entities.add({
      id: ACCURACY_ENTITY_ID,
      name: 'O.L.I.V. GPS Accuracy', // i18n-ignore: O.L.I.V. local GPS entity
      position: pos,
      ellipse: {
        semiMajorAxis: radiusM,
        semiMinorAxis: radiusM,
        material: resolveColor('#00E5FF', 0.18, geo),
        outline: true,
        outlineColor: resolveColor('#00E5FF', 0.85, geo),
        outlineWidth: 2,
        ...(geo?.clampToGround !== undefined
          ? { heightReference: geo.clampToGround }
          : { height: 0 }),
      },
    });

    // Outer cyan halo ring drawn above Field Pins
    entities.add({
      id: PULSE_ENTITY_ID,
      name: 'O.L.I.V. GPS Pulse Halo', // i18n-ignore: O.L.I.V. local GPS entity
      position: pos,
      point: {
        pixelSize: 28,
        color: resolveColor('#00E5FF', 0.22, geo),
        outlineColor: resolveColor('#00E5FF', 0.92, geo),
        outlineWidth: 2,
        eyeOffset: { x: 0, y: 0, z: -4 },
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      },
    });

    // Electric Cyan live GPS puck drawn cleanly above yellow Field Pins
    entities.add({
      id: BEACON_ENTITY_ID,
      name: 'My Location (Local GPS)', // i18n-ignore: O.L.I.V. local GPS entity
      position: pos,
      point: {
        pixelSize: state === 'follow' ? 16 : 15,
        color: resolveColor('#00E5FF', 1.0, geo),
        outlineColor: resolveColor('#FFFFFF', 0.96, geo),
        outlineWidth: 2.5,
        eyeOffset: { x: 0, y: 0, z: -5 },
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      },
    });

    // Crisp bright white inner core
    entities.add({
      id: CORE_ENTITY_ID,
      name: 'My Location Core', // i18n-ignore: O.L.I.V. local GPS entity
      position: pos,
      point: {
        pixelSize: 6,
        color: resolveColor('#FFFFFF', 1.0, geo),
        outlineColor: resolveColor('#00E5FF', 0.85, geo),
        outlineWidth: 1,
        eyeOffset: { x: 0, y: 0, z: -6 },
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      },
    });

    // Optional compass heading wedge/ray in FOLLOW state
    if (state === 'follow' && Number.isFinite(heading)) {
      const wedgeLen = Math.max(45, Math.min(2500, radiusM * 1.6));
      const leftEdge = offsetGeodeticPoint(lat, lon, heading - 18, wedgeLen);
      const tipEdge = offsetGeodeticPoint(lat, lon, heading, wedgeLen * 1.15);
      const rightEdge = offsetGeodeticPoint(lat, lon, heading + 18, wedgeLen);
      entities.add({
        id: HEADING_ENTITY_ID,
        name: 'My Heading', // i18n-ignore: O.L.I.V. local GPS entity
        polyline: {
          positions: [
            pos,
            geodeticToCartesian3(leftEdge.lon, leftEdge.lat, 2, geo),
            geodeticToCartesian3(tipEdge.lon, tipEdge.lat, 2, geo),
            geodeticToCartesian3(rightEdge.lon, rightEdge.lat, 2, geo),
            pos,
          ],
          width: 2.5,
          material: resolveColor('#00E5FF', 0.88, geo),
          clampToGround: true,
        },
      });
    }

    viewer?.scene?.requestRender?.();
  };

  const renderWaypointsToScene = (waypoints) => {
    const list = Array.isArray(waypoints) ? waypoints : [];
    const bridge = getRenderBridge();
    if (
      bridge?.isReady?.() &&
      typeof bridge.syncVaultWaypoints === 'function'
    ) {
      return bridge.syncVaultWaypoints(list);
    }

    const viewer = getViewer();
    const geo = getGeoBridge();
    if (!viewer?.entities?.add) return list.length;
    for (const prevId of waypointEntityIds) {
      viewer.entities.removeById?.(prevId);
    }
    waypointEntityIds.clear();
    for (const record of list) {
      if (
        !record ||
        !Number.isFinite(record.lat) ||
        !Number.isFinite(record.lon)
      ) {
        continue;
      }
      const entityId = `oliv-waypoint-${record.id}`;
      waypointEntityIds.add(entityId);
      viewer.entities.removeById?.(entityId);
      viewer.entities.add({
        id: entityId,
        name: record.label,
        position: geodeticToCartesian3(record.lon, record.lat, 0, geo),
        point: {
          pixelSize: 10,
          color: resolveColor('#D4AF37', 1.0, geo),
          outlineColor: resolveColor('#080C14', 1.0, geo),
          outlineWidth: 2.5,
          eyeOffset: { x: 0, y: 0, z: 0 },
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
      });
    }
    viewer.scene?.requestRender?.();
    return waypointEntityIds.size;
  };

  const syncSavedWaypoints = async () => {
    if (disposed) return 0;
    const activeVault = getActiveVault();
    if (activeVault?.getAll) {
      try {
        const list = await activeVault.getAll('waypoints');
        cachedWaypoints = Array.isArray(list)
          ? list
              .filter(
                (w) => w && Number.isFinite(w.lat) && Number.isFinite(w.lon),
              )
              .sort((a, b) =>
                String(b.createdAt || '').localeCompare(
                  String(a.createdAt || ''),
                ),
              )
          : [];
      } catch {
        /* retain last known list */
      }
    }
    const rendered = renderWaypointsToScene(cachedWaypoints);
    syncUi();
    renderPinsDrawerList();
    notifyWaypointsChanged();
    return rendered;
  };

  const flyToCoordinates = (
    lat,
    lon,
    altitudeM = GPS_FLY_DEFAULT_ALTITUDE_M,
  ) => {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
    const bridge = getRenderBridge();
    const viewer = getViewer();
    if (bridge?.isReady?.() && typeof bridge.flyToDegrees === 'function') {
      return bridge.flyToDegrees({
        lon,
        lat,
        height: altitudeM,
        headingDeg: 0,
        pitchDeg: -90,
        duration: 1.35,
      });
    }
    if (!viewer?.camera?.flyTo) return false;
    const geo = getGeoBridge();
    const destination = geodeticToCartesian3(lon, lat, altitudeM, geo);
    viewer.camera.flyTo({
      destination,
      duration: 1.35,
    });
    viewer.scene?.requestRender?.();
    return true;
  };

  const flyToFix = (fix) => {
    if (!fix) return false;
    const bridge = getRenderBridge();
    const viewer = getViewer();
    const currentAlt = readCameraAltitudeMeters(bridge, viewer, targetWindow);
    const targetAlt = resolveGpsFlyAltitude(currentAlt);
    return flyToCoordinates(fix.lat, fix.lon, targetAlt);
  };

  // ── Field Pin CRUD Operations ──────────────────────────────────────────

  const renamePin = async (waypointId, nextLabel) => {
    const clean = String(nextLabel || '').trim();
    if (!waypointId || !clean) return null;
    const idx = cachedWaypoints.findIndex((w) => w.id === waypointId);
    const target = idx >= 0 ? cachedWaypoints[idx] : null;
    if (!target) return null;
    const updated = {
      ...target,
      label: clean.slice(0, 80),
      updatedAt: new Date().toISOString(),
    };
    const activeVault = getActiveVault();
    if (activeVault?.put) {
      await activeVault.put('waypoints', updated);
      await syncSavedWaypoints();
    } else {
      cachedWaypoints[idx] = updated;
      renderWaypointsToScene(cachedWaypoints);
      syncUi();
      renderPinsDrawerList();
      notifyWaypointsChanged();
    }
    if (activePopoverWaypoint?.id === waypointId) {
      activePopoverWaypoint = updated;
      const titleEl = doc.getElementById('oliv-wp-pop-title');
      if (titleEl) titleEl.textContent = updated.label;
    }
    // i18n-ignore: O.L.I.V. pin renamed toast
    showOlivHudToast(doc, 'FIELD PIN RENAMED', {
      durationMs: 2000,
      tone: 'gold',
    });
    return updated;
  };

  const deletePin = async (waypointId) => {
    if (!waypointId) return false;
    const activeVault = getActiveVault();
    if (activeVault?.delete) {
      await activeVault.delete('waypoints', waypointId);
      await syncSavedWaypoints();
    } else {
      cachedWaypoints = cachedWaypoints.filter((w) => w.id !== waypointId);
      renderWaypointsToScene(cachedWaypoints);
      syncUi();
      renderPinsDrawerList();
      notifyWaypointsChanged();
    }
    if (activePopoverWaypoint?.id === waypointId) {
      closePopover();
    }
    // i18n-ignore: O.L.I.V. pin deleted toast
    showOlivHudToast(doc, 'FIELD PIN DELETED', {
      durationMs: 2000,
      tone: 'cyan',
    });
    return true;
  };

  const clearAllPins = async () => {
    cachedWaypoints = [];
    renderWaypointsToScene([]);
    closePopover();
    clearAllArmedUntil = 0;
    if (clearAllTimer !== null) {
      cancelTimer(clearAllTimer);
      clearAllTimer = null;
    }
    syncUi();
    renderPinsDrawerList();
    notifyWaypointsChanged();
    const activeVault = getActiveVault();
    if (activeVault?.clear) {
      await activeVault.clear('waypoints');
    }
    // i18n-ignore: O.L.I.V. all pins cleared toast
    showOlivHudToast(doc, 'ALL FIELD PINS CLEARED', {
      durationMs: 2200,
      tone: 'cyan',
    });
    return true;
  };

  const copyWaypointCoords = async (waypoint) => {
    if (
      !waypoint ||
      !Number.isFinite(waypoint.lat) ||
      !Number.isFinite(waypoint.lon)
    ) {
      return false;
    }
    const coordsText = `${waypoint.lat.toFixed(6)}, ${waypoint.lon.toFixed(6)}`;
    try {
      if (targetWindow.navigator?.clipboard?.writeText) {
        await targetWindow.navigator.clipboard.writeText(coordsText);
      }
    } catch {
      /* clipboard permission optional in headless browsers */
    }
    // i18n-ignore: O.L.I.V. coords copied toast
    showOlivHudToast(doc, `COORDS COPIED: ${coordsText}`, {
      durationMs: 2200,
      tone: 'cyan',
    });
    return true;
  };

  // ── Tap-on-Map Field Pin Popover ───────────────────────────────────────

  const ensurePopoverDom = () => {
    if (!doc.body) return null;
    ensureStyles();
    let pop = doc.getElementById('oliv-waypoint-popover');
    if (pop) return pop;

    pop = doc.createElement('div');
    pop.id = 'oliv-waypoint-popover';
    pop.setAttribute('role', 'dialog');
    // i18n-ignore: O.L.I.V. field pin popover label
    pop.setAttribute('aria-label', 'Field Pin Inspector');
    pop.hidden = true;

    const head = doc.createElement('div');
    head.className = 'oliv-wp-pop-head';
    const title = doc.createElement('div');
    title.id = 'oliv-wp-pop-title';
    title.className = 'oliv-wp-pop-title';
    const closeBtn = doc.createElement('button');
    closeBtn.id = 'oliv-wp-pop-close';
    closeBtn.type = 'button';
    closeBtn.className = 'oliv-wp-pop-close';
    closeBtn.setAttribute('aria-label', 'Close Field Pin Inspector');
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      closePopover();
    });
    head.append(title, closeBtn);

    const meta = doc.createElement('div');
    meta.id = 'oliv-wp-pop-meta';
    meta.className = 'oliv-wp-pop-meta';

    const renameRow = doc.createElement('div');
    renameRow.id = 'oliv-wp-pop-rename-row';
    renameRow.className = 'oliv-wp-pop-rename-row';
    renameRow.hidden = true;

    const renameInput = doc.createElement('input');
    renameInput.id = 'oliv-wp-pop-rename-input';
    renameInput.type = 'text';
    renameInput.className = 'oliv-wp-pop-input';
    renameInput.maxLength = 80;
    renameInput.setAttribute('aria-label', 'New Field Pin name');

    const saveRenameBtn = doc.createElement('button');
    saveRenameBtn.id = 'oliv-wp-pop-rename-save';
    saveRenameBtn.type = 'button';
    saveRenameBtn.className = 'oliv-wp-btn oliv-wp-btn-gold';
    saveRenameBtn.style.flex = '0 0 auto';
    // i18n-ignore: O.L.I.V. save rename action
    saveRenameBtn.textContent = 'Save';

    const commitRename = async () => {
      if (!activePopoverWaypoint) return;
      const val = renameInput.value.trim();
      if (!val) return;
      await renamePin(activePopoverWaypoint.id, val);
      renameRow.hidden = true;
    };
    saveRenameBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      void commitRename();
    });
    renameInput.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        void commitRename();
      } else if (ev.key === 'Escape') {
        renameRow.hidden = true;
      }
    });
    renameRow.append(renameInput, saveRenameBtn);

    const actions = doc.createElement('div');
    actions.className = 'oliv-wp-pop-actions';

    const renameBtn = doc.createElement('button');
    renameBtn.id = 'oliv-wp-pop-rename';
    renameBtn.type = 'button';
    renameBtn.className = 'oliv-wp-btn oliv-wp-btn-gold';
    // i18n-ignore: O.L.I.V. rename pin action
    renameBtn.textContent = 'Rename';
    renameBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (!activePopoverWaypoint) return;
      renameRow.hidden = !renameRow.hidden;
      if (!renameRow.hidden) {
        renameInput.value = activePopoverWaypoint.label || '';
        renameInput.focus?.();
        renameInput.select?.();
      }
    });

    const copyBtn = doc.createElement('button');
    copyBtn.id = 'oliv-wp-pop-copy';
    copyBtn.type = 'button';
    copyBtn.className = 'oliv-wp-btn';
    // i18n-ignore: O.L.I.V. copy coords action
    copyBtn.textContent = 'Copy Coords';
    copyBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (activePopoverWaypoint) void copyWaypointCoords(activePopoverWaypoint);
    });

    const deleteBtn = doc.createElement('button');
    deleteBtn.id = 'oliv-wp-pop-delete';
    deleteBtn.type = 'button';
    deleteBtn.className = 'oliv-wp-btn oliv-wp-btn-danger';
    // i18n-ignore: O.L.I.V. delete pin action
    deleteBtn.textContent = 'Delete Pin';
    deleteBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (activePopoverWaypoint) void deletePin(activePopoverWaypoint.id);
    });

    actions.append(renameBtn, copyBtn, deleteBtn);
    pop.append(head, meta, renameRow, actions);
    doc.body.appendChild(pop);
    return pop;
  };

  const openPopover = (waypoint, screenPosition = null) => {
    if (!waypoint) return false;
    const pop = ensurePopoverDom();
    if (!pop) return false;
    const resolved =
      cachedWaypoints.find((w) => w.id === waypoint.id) || waypoint;
    activePopoverWaypoint = resolved;

    const titleEl = doc.getElementById('oliv-wp-pop-title');
    const metaEl = doc.getElementById('oliv-wp-pop-meta');
    const renameRow = doc.getElementById('oliv-wp-pop-rename-row');
    if (titleEl) titleEl.textContent = resolved.label || 'Field Pin';
    if (metaEl) {
      metaEl.textContent = `${formatWaypointCoords(resolved.lat, resolved.lon)} · ${formatWaypointTime(resolved.createdAt)}`;
    }
    if (renameRow) renameRow.hidden = true;

    const vw = Number(targetWindow.innerWidth) || 390;
    const vh = Number(targetWindow.innerHeight) || 844;
    const cardW = Math.min(296, vw - 24);
    const cardH = 160;
    const rawX = Number.isFinite(screenPosition?.x)
      ? screenPosition.x - cardW / 2
      : (vw - cardW) / 2;
    const rawY = Number.isFinite(screenPosition?.y)
      ? screenPosition.y - cardH - 18
      : Math.round(vh * 0.32);
    const clampedX = Math.max(12, Math.min(vw - cardW - 12, Math.round(rawX)));
    const clampedY = Math.max(88, Math.min(vh - cardH - 96, Math.round(rawY)));

    pop.style.left = `${clampedX}px`;
    pop.style.top = `${clampedY}px`;
    pop.hidden = false;
    return true;
  };

  const closePopover = () => {
    activePopoverWaypoint = null;
    const pop = doc.getElementById('oliv-waypoint-popover');
    if (pop) pop.hidden = true;
  };

  // ── Field Pins Manager Drawer ──────────────────────────────────────────

  const ensurePinsDrawerDom = () => {
    if (!doc.body) return null;
    ensureStyles();
    let drawer = doc.getElementById('oliv-pins-manager-drawer');
    if (drawer) return drawer;

    drawer = doc.createElement('div');
    drawer.id = 'oliv-pins-manager-drawer';
    drawer.setAttribute('role', 'dialog');
    drawer.setAttribute('aria-modal', 'true');
    // i18n-ignore: O.L.I.V. Field Pins Manager dialog label
    drawer.setAttribute('aria-label', 'Field Pins Manager');
    drawer.hidden = true;

    drawer.addEventListener('click', (ev) => {
      if (ev.target === drawer) closePinsDrawer();
    });

    const panel = doc.createElement('div');
    panel.className = 'oliv-pins-panel';

    const header = doc.createElement('div');
    header.className = 'oliv-pins-header';
    const title = doc.createElement('div');
    title.id = 'oliv-pins-drawer-title';
    title.className = 'oliv-pins-title';
    // i18n-ignore: O.L.I.V. Field Pins Manager title
    title.textContent = 'FIELD PINS (0)';
    const closeBtn = doc.createElement('button');
    closeBtn.id = 'oliv-pins-drawer-close';
    closeBtn.type = 'button';
    closeBtn.className = 'oliv-wp-pop-close';
    closeBtn.setAttribute('aria-label', 'Close Field Pins Manager');
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      closePinsDrawer();
    });
    header.append(title, closeBtn);

    const list = doc.createElement('div');
    list.id = 'oliv-pins-drawer-list';
    list.className = 'oliv-pins-list';

    const footer = doc.createElement('div');
    footer.className = 'oliv-pins-footer';
    const countNote = doc.createElement('span');
    countNote.id = 'oliv-pins-footer-note';
    countNote.className = 'oliv-pin-coords';
    // i18n-ignore: O.L.I.V. local vault storage note
    countNote.textContent = 'Stored locally in IndexedDB';

    const clearAllBtn = doc.createElement('button');
    clearAllBtn.id = 'oliv-pins-clear-all';
    clearAllBtn.type = 'button';
    clearAllBtn.className = 'oliv-wp-btn oliv-wp-btn-danger';
    clearAllBtn.style.flex = '0 0 auto';
    // i18n-ignore: O.L.I.V. clear all pins button
    clearAllBtn.textContent = 'Clear All Pins';
    clearAllBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (cachedWaypoints.length === 0) return;
      const nowMs = Date.now();
      if (nowMs < clearAllArmedUntil) {
        void clearAllPins();
        return;
      }
      clearAllArmedUntil = nowMs + 4_000;
      clearAllBtn.setAttribute('data-confirm-armed', 'true');
      // i18n-ignore: O.L.I.V. confirm clear all pins button
      clearAllBtn.textContent = `Confirm Clear All (${cachedWaypoints.length})?`;
      if (clearAllTimer !== null) cancelTimer(clearAllTimer);
      clearAllTimer = scheduleTimer(() => {
        clearAllTimer = null;
        clearAllArmedUntil = 0;
        clearAllBtn.removeAttribute('data-confirm-armed');
        // i18n-ignore: O.L.I.V. clear all pins button
        clearAllBtn.textContent = 'Clear All Pins';
      }, 4_000);
    });

    footer.append(countNote, clearAllBtn);
    panel.append(header, list, footer);
    drawer.appendChild(panel);
    doc.body.appendChild(drawer);
    return drawer;
  };

  function renderPinsDrawerList() {
    const title = doc.getElementById('oliv-pins-drawer-title');
    const listEl = doc.getElementById('oliv-pins-drawer-list');
    const clearAllBtn = doc.getElementById('oliv-pins-clear-all');
    if (title) {
      // i18n-ignore: O.L.I.V. Field Pins Manager heading
      title.textContent = `FIELD PINS (${cachedWaypoints.length})`;
    }
    if (clearAllBtn) {
      clearAllBtn.disabled = cachedWaypoints.length === 0;
      if (Date.now() >= clearAllArmedUntil) {
        clearAllBtn.removeAttribute('data-confirm-armed');
        // i18n-ignore: O.L.I.V. clear all pins button
        clearAllBtn.textContent = 'Clear All Pins';
      }
    }
    if (!listEl) return;
    listEl.innerHTML = '';

    if (cachedWaypoints.length === 0) {
      const empty = doc.createElement('div');
      empty.className = 'oliv-pins-empty';
      // i18n-ignore: O.L.I.V. empty Field Pins state
      empty.textContent =
        'No Field Pins saved yet. Tap My Location (target icon) and tap "Drop Pin at My GPS" to save a sovereign local waypoint.';
      listEl.appendChild(empty);
      return;
    }

    for (const wp of cachedWaypoints) {
      const row = doc.createElement('div');
      row.className = 'oliv-pin-row';
      row.setAttribute('data-waypoint-id', wp.id);

      const top = doc.createElement('div');
      top.className = 'oliv-pin-row-top';
      const info = doc.createElement('div');
      const nameEl = doc.createElement('div');
      nameEl.className = 'oliv-pin-name';
      nameEl.textContent = wp.label || 'Field Pin';
      const coordsEl = doc.createElement('div');
      coordsEl.className = 'oliv-pin-coords';
      coordsEl.textContent = `${formatWaypointCoords(wp.lat, wp.lon)} · ${formatWaypointTime(wp.createdAt)}`;
      info.append(nameEl, coordsEl);

      const delBtn = doc.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'oliv-wp-btn oliv-wp-btn-danger';
      delBtn.style.flex = '0 0 auto';
      delBtn.setAttribute('data-action', 'delete');
      delBtn.setAttribute('aria-label', `Delete ${wp.label || 'Field Pin'}`);
      delBtn.textContent = '×';
      delBtn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        void deletePin(wp.id);
      });
      top.append(info, delBtn);

      const renameWrap = doc.createElement('div');
      renameWrap.className = 'oliv-wp-pop-rename-row';
      renameWrap.hidden = true;
      const renameInput = doc.createElement('input');
      renameInput.type = 'text';
      renameInput.className = 'oliv-wp-pop-input';
      renameInput.value = wp.label || '';
      renameInput.maxLength = 80;
      const saveBtn = doc.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'oliv-wp-btn oliv-wp-btn-gold';
      saveBtn.style.flex = '0 0 auto';
      saveBtn.textContent = 'Save'; // i18n-ignore: O.L.I.V. save rename action
      const commit = async () => {
        const next = renameInput.value.trim();
        if (!next) return;
        await renamePin(wp.id, next);
      };
      saveBtn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        void commit();
      });
      renameInput.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          void commit();
        } else if (ev.key === 'Escape') {
          renameWrap.hidden = true;
        }
      });
      renameWrap.append(renameInput, saveBtn);

      const actions = doc.createElement('div');
      actions.className = 'oliv-pin-row-actions';

      const flyBtn = doc.createElement('button');
      flyBtn.type = 'button';
      flyBtn.className = 'oliv-wp-btn';
      flyBtn.setAttribute('data-action', 'fly');
      flyBtn.textContent = 'Fly To'; // i18n-ignore: O.L.I.V. fly to pin action
      flyBtn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        flyToCoordinates(wp.lat, wp.lon, GPS_FLY_DEFAULT_ALTITUDE_M);
        closePinsDrawer();
        showOlivHudToast(
          doc,
          `FLYING TO ${String(wp.label || 'FIELD PIN').toUpperCase()}`,
          {
            durationMs: 2200,
            tone: 'cyan',
          },
        );
      });

      const renameBtn = doc.createElement('button');
      renameBtn.type = 'button';
      renameBtn.className = 'oliv-wp-btn oliv-wp-btn-gold';
      renameBtn.setAttribute('data-action', 'rename');
      renameBtn.textContent = 'Rename'; // i18n-ignore: O.L.I.V. rename pin action
      renameBtn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        renameWrap.hidden = !renameWrap.hidden;
        if (!renameWrap.hidden) {
          renameInput.value = wp.label || '';
          renameInput.focus?.();
          renameInput.select?.();
        }
      });

      const copyBtn = doc.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'oliv-wp-btn';
      copyBtn.setAttribute('data-action', 'copy');
      copyBtn.textContent = 'Copy'; // i18n-ignore: O.L.I.V. copy pin coords action
      copyBtn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        void copyWaypointCoords(wp);
      });

      actions.append(flyBtn, renameBtn, copyBtn);
      row.append(top, renameWrap, actions);
      listEl.appendChild(row);
    }
  }

  const openPinsDrawer = async () => {
    const drawer = ensurePinsDrawerDom();
    if (!drawer) return false;
    closePopover();
    await syncSavedWaypoints();
    clearAllArmedUntil = 0;
    renderPinsDrawerList();
    drawer.hidden = false;
    return true;
  };

  const closePinsDrawer = () => {
    clearAllArmedUntil = 0;
    if (clearAllTimer !== null) {
      cancelTimer(clearAllTimer);
      clearAllTimer = null;
    }
    const drawer = doc.getElementById('oliv-pins-manager-drawer');
    if (drawer) drawer.hidden = true;
  };

  function syncUi() {
    const btn = doc.getElementById('oliv-my-location-btn');
    const pinRow = doc.getElementById('oliv-gps-pin-row');
    const pinBtn = doc.getElementById('oliv-drop-gps-pin-btn');
    const mgrBtn = doc.getElementById('oliv-pins-manager-btn');
    if (btn) {
      btn.setAttribute('data-gps-state', state);
      btn.setAttribute('aria-pressed', String(state !== 'off'));
      const label =
        state === 'off'
          ? 'My Location (Off — tap to locate)' // i18n-ignore: O.L.I.V. GPS button label
          : state === 'locate'
            ? 'My Location (Located — tap to follow, hold to turn off)' // i18n-ignore: O.L.I.V. GPS button label
            : 'My Location (Following — tap or hold for stealth off)'; // i18n-ignore: O.L.I.V. GPS button label
      btn.setAttribute('aria-label', label);
      btn.setAttribute('title', label);
    }
    const showDrop = state !== 'off' && Boolean(currentFix);
    const showMgr = cachedWaypoints.length > 0 || showDrop;
    if (pinBtn) {
      pinBtn.hidden = !showDrop;
    }
    if (mgrBtn) {
      mgrBtn.hidden = !showMgr;
      // i18n-ignore: O.L.I.V. compact Field Pins pill
      mgrBtn.textContent = `Pins (${cachedWaypoints.length})`;
    }
    if (pinRow) {
      pinRow.hidden = !showDrop && !showMgr;
    }
  }

  const onDeviceOrientation = (event) => {
    if (disposed || state !== 'follow') return;
    let heading = null;
    if (Number.isFinite(event?.webkitCompassHeading)) {
      heading = event.webkitCompassHeading;
    } else if (Number.isFinite(event?.alpha)) {
      heading = (360 - event.alpha) % 360;
    }
    if (Number.isFinite(heading)) {
      compassHeadingDeg = ((heading % 360) + 360) % 360;
      renderBeaconEntities();
    }
  };

  const attachOrientation = () => {
    if (orientationAttached) return;
    orientationAttached = true;
    targetWindow.addEventListener?.(
      'deviceorientationabsolute',
      onDeviceOrientation,
      { passive: true },
    );
    targetWindow.addEventListener?.('deviceorientation', onDeviceOrientation, {
      passive: true,
    });
  };

  const detachOrientation = () => {
    if (!orientationAttached) return;
    orientationAttached = false;
    targetWindow.removeEventListener?.(
      'deviceorientationabsolute',
      onDeviceOrientation,
    );
    targetWindow.removeEventListener?.(
      'deviceorientation',
      onDeviceOrientation,
    );
    compassHeadingDeg = null;
  };

  const clearGpsWatch = () => {
    const geoApi = getGeolocation();
    if (watchId !== null && geoApi?.clearWatch) {
      try {
        geoApi.clearWatch(watchId);
      } catch {
        /* ignore clearWatch error */
      }
    }
    watchId = null;
  };

  const handlePositionFix = (position, { fly = false } = {}) => {
    if (disposed || state === 'off') return;
    const coords = position?.coords;
    if (
      !coords ||
      !Number.isFinite(coords.latitude) ||
      !Number.isFinite(coords.longitude)
    ) {
      return;
    }
    const hadPreviousFix = Boolean(currentFix);
    currentFix = {
      lat: coords.latitude,
      lon: coords.longitude,
      accuracy: Number.isFinite(coords.accuracy) ? coords.accuracy : 0,
      altitude: Number.isFinite(coords.altitude) ? coords.altitude : null,
      heading: Number.isFinite(coords.heading) ? coords.heading : null,
      speed: Number.isFinite(coords.speed) ? coords.speed : null,
      timestamp: Number.isFinite(position.timestamp)
        ? position.timestamp
        : Date.now(),
    };

    const coarseMsg = formatCoarseAccuracyWarning(currentFix.accuracy);
    if (coarseMsg && Date.now() - lastCoarseWarnedAt > 15_000) {
      lastCoarseWarnedAt = Date.now();
      showOlivHudToast(doc, coarseMsg, { durationMs: 4200, tone: 'gold' });
    } else if (!hadPreviousFix) {
      // i18n-ignore: O.L.I.V. GPS locked toast
      showOlivHudToast(doc, 'GPS LOCKED', {
        durationMs: 1800,
        tone: 'cyan',
      });
    }

    renderBeaconEntities();
    if (fly || state === 'follow') {
      flyToFix(currentFix);
    }
    syncUi();
  };

  const handlePositionError = (err) => {
    if (disposed) return;
    const code = Number(err?.code);
    const msg =
      code === 1
        ? 'GPS PERMISSION DENIED' // i18n-ignore: O.L.I.V. GPS error toast
        : code === 3
          ? 'GPS FIX TIMED OUT' // i18n-ignore: O.L.I.V. GPS error toast
          : 'GPS POSITION UNAVAILABLE'; // i18n-ignore: O.L.I.V. GPS error toast
    showOlivHudToast(doc, msg, { durationMs: 3200, tone: 'gold' });
    if (state === 'locate' && !currentFix) {
      turnOff({ silent: true });
    }
  };

  const startLocate = () => {
    const geoApi = getGeolocation();
    if (!geoApi || typeof geoApi.getCurrentPosition !== 'function') {
      // i18n-ignore: O.L.I.V. GPS unsupported toast
      showOlivHudToast(doc, 'GEOLOCATION UNAVAILABLE ON THIS DEVICE', {
        durationMs: 3000,
        tone: 'gold',
      });
      return 'off';
    }
    clearGpsWatch();
    detachOrientation();
    state = 'locate';
    locateRequestSeq += 1;
    const reqSeq = locateRequestSeq;
    syncUi();
    // i18n-ignore: O.L.I.V. GPS locating toast
    showOlivHudToast(doc, 'LOCATING GPS...', {
      durationMs: GPS_HIGH_ACCURACY_TIMEOUT_MS,
      tone: 'cyan',
    });
    geoApi.getCurrentPosition(
      (pos) => {
        if (disposed || state === 'off' || reqSeq !== locateRequestSeq) return;
        handlePositionFix(pos, { fly: true });
      },
      (err) => {
        if (disposed || state === 'off' || reqSeq !== locateRequestSeq) return;
        if (Number(err?.code) === 3) {
          geoApi.getCurrentPosition(
            (pos) => {
              if (disposed || state === 'off' || reqSeq !== locateRequestSeq) {
                return;
              }
              handlePositionFix(pos, { fly: true });
            },
            (fallbackErr) => {
              if (disposed || state === 'off' || reqSeq !== locateRequestSeq) {
                return;
              }
              handlePositionError(fallbackErr);
            },
            GPS_FALLBACK_QUERY_OPTIONS,
          );
          return;
        }
        handlePositionError(err);
      },
      GPS_LOCATE_HIGH_ACCURACY_OPTIONS,
    );
    return state;
  };

  const startFollow = () => {
    const geoApi = getGeolocation();
    if (!geoApi || typeof geoApi.watchPosition !== 'function') {
      return state;
    }
    clearGpsWatch();
    state = 'follow';
    attachOrientation();
    syncUi();
    // i18n-ignore: O.L.I.V. GPS follow mode toast
    showOlivHudToast(doc, 'GPS FOLLOW MODE ACTIVE', {
      durationMs: 2200,
      tone: 'gold',
    });
    if (currentFix) {
      renderBeaconEntities();
    }
    watchId = geoApi.watchPosition(
      (pos) => handlePositionFix(pos, { fly: true }),
      handlePositionError,
      GPS_QUERY_OPTIONS,
    );
    return state;
  };

  const turnOff = ({ silent = false } = {}) => {
    locateRequestSeq += 1;
    clearGpsWatch();
    detachOrientation();
    pausedFollowForHibernate = false;
    state = 'off';
    currentFix = null;
    lastCoarseWarnedAt = 0;
    removeBeaconEntities();
    syncUi();
    if (!silent) {
      // i18n-ignore: O.L.I.V. GPS stealth off toast
      showOlivHudToast(doc, 'GPS BEACON STEALTH OFF', {
        durationMs: 2000,
        tone: 'cyan',
      });
    }
    return state;
  };

  const tap = () => {
    if (disposed) return 'off';
    if (state === 'off') return startLocate();
    if (state === 'locate') return startFollow();
    return turnOff();
  };

  const dropPin = async () => {
    const fix = getUserLocation();
    if (!fix) return null;
    const activeVault = getActiveVault();
    const createdAt = new Date().toISOString();
    const record = {
      id: `gps-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: 'gps-waypoint',
      // i18n-ignore: O.L.I.V. local GPS waypoint label
      label: `Field Pin (${fix.lat.toFixed(4)}, ${fix.lon.toFixed(4)})`,
      lat: fix.lat,
      lon: fix.lon,
      accuracy: fix.accuracy,
      altitude: fix.altitude,
      heading: fix.heading,
      createdAt,
    };
    if (activeVault?.put) {
      await activeVault.put('waypoints', record);
      await syncSavedWaypoints();
    } else {
      cachedWaypoints = [record, ...cachedWaypoints];
      renderWaypointsToScene(cachedWaypoints);
      syncUi();
      renderPinsDrawerList();
      notifyWaypointsChanged();
    }
    // i18n-ignore: O.L.I.V. local GPS pin confirmation toast
    showOlivHudToast(doc, 'PIN SAVED TO LOCAL VAULT', {
      durationMs: 2600,
      tone: 'gold',
    });
    return record;
  };

  const ensureControls = () => {
    if (!doc.body || doc.getElementById('oliv-gps-dock')) return;
    ensureStyles();
    const dock = doc.createElement('div');
    dock.id = 'oliv-gps-dock';
    dock.setAttribute('role', 'group');
    // i18n-ignore: O.L.I.V. local GPS dock
    dock.setAttribute('aria-label', 'My Location GPS');

    const pinRow = doc.createElement('div');
    pinRow.id = 'oliv-gps-pin-row';
    pinRow.hidden = true;

    const mgrBtn = doc.createElement('button');
    mgrBtn.id = 'oliv-pins-manager-btn';
    mgrBtn.type = 'button';
    mgrBtn.hidden = true;
    // i18n-ignore: O.L.I.V. compact Field Pins pill
    mgrBtn.textContent = 'Pins (0)';
    mgrBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      void openPinsDrawer();
    });

    const pinBtn = doc.createElement('button');
    pinBtn.id = 'oliv-drop-gps-pin-btn';
    pinBtn.type = 'button';
    pinBtn.hidden = true;
    // i18n-ignore: O.L.I.V. local GPS pin action
    pinBtn.textContent = 'Drop Pin at My GPS';
    pinBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      void dropPin();
    });

    pinRow.append(mgrBtn, pinBtn);

    const btn = doc.createElement('button');
    btn.id = 'oliv-my-location-btn';
    btn.type = 'button';
    btn.setAttribute('data-gps-state', 'off');
    btn.setAttribute('aria-pressed', 'false');
    btn.innerHTML = RETICLE_SVG;

    const clearLongPress = () => {
      if (longPressTimer !== null) {
        cancelTimer(longPressTimer);
        longPressTimer = null;
      }
    };
    btn.addEventListener('pointerdown', () => {
      clearLongPress();
      suppressNextClick = false;
      longPressTimer = scheduleTimer(() => {
        longPressTimer = null;
        if (state !== 'off') {
          suppressNextClick = true;
          turnOff();
        }
      }, longPressMs);
    });
    btn.addEventListener('pointerup', clearLongPress);
    btn.addEventListener('pointerleave', clearLongPress);
    btn.addEventListener('pointercancel', clearLongPress);
    btn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (suppressNextClick) {
        suppressNextClick = false;
        return;
      }
      tap();
    });

    dock.append(pinRow, btn);
    doc.body.appendChild(dock);
    syncUi();
  };

  const onRenderBridgeReady = () => {
    if (disposed) return;
    void syncSavedWaypoints();
    if (state !== 'off' && currentFix) {
      renderBeaconEntities();
    }
  };

  const onWaypointPicked = (ev) => {
    if (disposed) return;
    const wp = ev?.detail?.waypoint;
    if (!wp) return;
    openPopover(wp, ev?.detail?.screenPosition || null);
  };

  const onGlobalKeyDown = (ev) => {
    if (ev.key === 'Escape') {
      closePopover();
      closePinsDrawer();
    }
  };

  targetWindow.addEventListener?.(
    'oliv:render-bridge-ready',
    onRenderBridgeReady,
  );
  targetWindow.addEventListener?.('oliv:waypoint-picked', onWaypointPicked);
  targetWindow.addEventListener?.('keydown', onGlobalKeyDown);
  if (globalThis !== targetWindow) {
    globalThis.addEventListener?.(
      'oliv:render-bridge-ready',
      onRenderBridgeReady,
    );
    globalThis.addEventListener?.('oliv:waypoint-picked', onWaypointPicked);
  }

  if (doc.readyState === 'loading') {
    doc.addEventListener?.('DOMContentLoaded', ensureControls, { once: true });
  } else {
    ensureControls();
  }
  void syncSavedWaypoints();

  // Integrate with 3-minute auto-hibernate guard so watchPosition pauses when
  // hidden and resumes smoothly if FOLLOW mode was active.
  const activeHibernate = hibernateGuard || targetWindow.olivHibernate || null;
  const unregisterHibernate =
    activeHibernate?.registerHook?.({
      onHibernate() {
        if (state === 'follow') {
          pausedFollowForHibernate = true;
          clearGpsWatch();
          detachOrientation();
        }
      },
      onResume() {
        if (pausedFollowForHibernate && state === 'follow') {
          pausedFollowForHibernate = false;
          startFollow();
        }
      },
    }) || (() => {});

  const pinsManager = {
    open: openPinsDrawer,
    close: closePinsDrawer,
    toggle: () => {
      const drawer = doc.getElementById('oliv-pins-manager-drawer');
      if (drawer && !drawer.hidden) {
        closePinsDrawer();
        return false;
      }
      return openPinsDrawer();
    },
    refresh: syncSavedWaypoints,
    getWaypoints: () => cachedWaypoints.map((w) => ({ ...w })),
    getCount: () => cachedWaypoints.length,
    renamePin,
    deletePin,
    clearAllPins,
    flyToPin: (waypointId) => {
      const wp = cachedWaypoints.find((w) => w.id === waypointId);
      if (!wp) return false;
      return flyToCoordinates(wp.lat, wp.lon, GPS_FLY_DEFAULT_ALTITUDE_M);
    },
    openPopover,
    closePopover,
  };

  const prevGetUserLocation = targetWindow.olivGetUserLocation;
  const prevPinsManager = targetWindow.olivPinsManager;
  targetWindow.olivGetUserLocation = getUserLocation;
  targetWindow.olivPinsManager = pinsManager;
  if (globalThis !== targetWindow) {
    globalThis.olivGetUserLocation = getUserLocation;
    globalThis.olivPinsManager = pinsManager;
  }

  const controller = {
    getState: () => state,
    getUserLocation,
    tap,
    startLocate,
    startFollow,
    turnOff,
    dropPin,
    renamePin,
    deletePin,
    clearAllPins,
    openPopover,
    closePopover,
    openPinsDrawer,
    closePinsDrawer,
    pinsManager,
    renderBeaconEntities,
    syncSavedWaypoints,
    disconnect() {
      if (disposed) return;
      disposed = true;
      unregisterHibernate();
      targetWindow.removeEventListener?.(
        'oliv:render-bridge-ready',
        onRenderBridgeReady,
      );
      targetWindow.removeEventListener?.(
        'oliv:waypoint-picked',
        onWaypointPicked,
      );
      targetWindow.removeEventListener?.('keydown', onGlobalKeyDown);
      if (globalThis !== targetWindow) {
        globalThis.removeEventListener?.(
          'oliv:render-bridge-ready',
          onRenderBridgeReady,
        );
        globalThis.removeEventListener?.(
          'oliv:waypoint-picked',
          onWaypointPicked,
        );
      }
      if (clearAllTimer !== null) {
        cancelTimer(clearAllTimer);
        clearAllTimer = null;
      }
      turnOff({ silent: true });
      const bridge = getRenderBridge();
      if (
        bridge?.isReady?.() &&
        typeof bridge.syncVaultWaypoints === 'function'
      ) {
        bridge.syncVaultWaypoints([]);
      }
      const viewer = getViewer();
      if (viewer?.entities?.removeById) {
        for (const id of waypointEntityIds) {
          viewer.entities.removeById(id);
        }
      }
      waypointEntityIds.clear();
      doc.getElementById('oliv-gps-dock')?.remove?.();
      doc.getElementById('oliv-waypoint-popover')?.remove?.();
      doc.getElementById('oliv-pins-manager-drawer')?.remove?.();
      if (prevGetUserLocation) {
        targetWindow.olivGetUserLocation = prevGetUserLocation;
      } else {
        delete targetWindow.olivGetUserLocation;
      }
      if (prevPinsManager) {
        targetWindow.olivPinsManager = prevPinsManager;
      } else {
        delete targetWindow.olivPinsManager;
      }
      if (globalThis !== targetWindow) {
        if (prevGetUserLocation) {
          globalThis.olivGetUserLocation = prevGetUserLocation;
        } else {
          delete globalThis.olivGetUserLocation;
        }
        if (prevPinsManager) {
          globalThis.olivPinsManager = prevPinsManager;
        } else {
          delete globalThis.olivPinsManager;
        }
      }
      delete targetWindow[MY_LOCATION_SYMBOL];
    },
  };

  targetWindow[MY_LOCATION_SYMBOL] = controller;
  return controller;
}
