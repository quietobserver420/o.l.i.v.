/**
 * Sovereign Client-Side 3-State Free-Explore GPS Beacon & Categorized Field
 * Pins Manager for O.L.I.V. OMNI (Stage 3.0.1).
 *
 * Strict Privacy & Zero-Telemetry Law:
 *  - OFF on boot (0% GPS draw, zero geolocation queries until user taps).
 *  - Coordinates NEVER leave the browser: zero `fetch`, `sendBeacon`,
 *    `WebSocket`, Upstash Redis, or console logging of user lat/lon.
 *  - Deterministic 3-State Free-Explore GPS Cycle:
 *      0. `off` (`GPS_OFF`)            — idle, zero watchers/entities (`window.olivGetUserLocation() === null`).
 *      1. `locate` (`LIVE_FREE_EXPLORE`) — Tap 1: continuous `watchPosition` updating live dot,
 *                    accuracy circle, and heading while leaving the 3D camera completely unlocked
 *                    to spin, pan, and explore anywhere on Earth.
 *      2. `follow` (`LIVE_FOLLOW_LOCK`)  — Tap 2: centres & follows live GPS movement, automatically
 *                    dropping back to `LIVE_FREE_EXPLORE` whenever the user drags/pans the globe
 *                    past the drag threshold (`18px`).
 *      3. `off` (`GPS_OFF`)            — Tap 3 or long-press (`>= 550ms`): `clearWatch()`, remove
 *                    orientation & drag listeners, clear beacon/accuracy/heading entities.
 *  - Categorized, Hidable & Zoom-Clustered Field Pins:
 *      * Master `Show / Hide All Pins` toggle in Field Pins drawer, Tap-on-Map popover,
 *        and Sovereign Command menu (persisted in `olivVault` + `localStorage`).
 *      * Categories: `SA Regional`, `Geology & Resources`, `Anomalies`, `Personal`, `General`,
 *        with lossless migration of untagged pins to `General` (`visible: true`).
 *      * Camera-altitude clustering via `window.__olivRenderBridge.syncVaultWaypoints`.
 *
 * Pure browser ESM with zero Node builtins, zero `server/` imports, and zero
 * direct renderer-library namespace bindings.
 */

import { createOlivNode } from './domKit.mjs';
import { showOlivHudToast } from './hibernateGuard.mjs';

export const GPS_STATES = Object.freeze(['off', 'locate', 'follow']);
export const GPS_MODES = Object.freeze({
  off: 'GPS_OFF',
  locate: 'LIVE_FREE_EXPLORE',
  follow: 'LIVE_FOLLOW_LOCK',
});
export const GPS_DRAG_UNLOCK_THRESHOLD_PX = 18;
export const PIN_CATEGORIES = Object.freeze([
  'SA Regional',
  'Geology & Resources',
  'Anomalies',
  'Personal',
  'General',
]);
export const DEFAULT_PIN_CATEGORY = 'General';
const PINS_VISIBLE_PREF_KEY = 'oliv_pins_visible_v1';
const PINS_CATEGORY_VIS_PREF_KEY = 'oliv_pins_category_visibility_v1';
const PINS_VISIBLE_LS_KEY = 'oliv.pins.visible.v1';
const PINS_CATEGORY_LS_KEY = 'oliv.pins.categoryVisibility.v1';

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
export const GPS_LIVE_TOAST_DURATION_MS = 3_500;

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

function readCameraAltitudeMeters(renderBridge, targetWindow) {
  if (renderBridge?.isReady?.()) {
    const view = renderBridge.getCameraView?.();
    if (Number.isFinite(view?.height) && view.height >= 0) {
      return view.height;
    }
  }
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

#oliv-pins-manager-btn[data-pins-hidden='true'] {
  opacity: 0.48;
  border-color: rgba(148, 163, 184, 0.36);
  color: #94a3b8;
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
  margin-bottom: 8px;
}

.oliv-wp-pop-cat-row {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 8px;
}

.oliv-pin-cat-select {
  flex: 1 1 auto;
  min-width: 0;
  height: 28px;
  padding: 0 7px;
  border-radius: 6px;
  border: 1px solid rgba(0, 229, 255, 0.34);
  background: rgba(14, 21, 35, 0.96);
  color: #e2e8f0;
  font: 600 11px/1.2 var(--font-mono, ui-monospace, monospace);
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

.oliv-pins-toolbar {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(255, 255, 255, 0.02);
}

.oliv-pins-toolbar-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-start;
  gap: 6px;
}

.oliv-pins-cat-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.oliv-pin-cat-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  border-radius: 999px;
  border: 1.5px solid #00E5FF;
  background: rgba(0, 229, 255, 0.22);
  color: #f0fdff;
  box-shadow: 0 0 10px rgba(0, 229, 255, 0.26);
  font: 700 10.5px/1.2 var(--font-mono, ui-monospace, monospace);
  letter-spacing: 0.02em;
  cursor: pointer;
  transition: background 140ms ease, border-color 140ms ease, color 140ms ease, opacity 140ms ease, box-shadow 140ms ease;
}

.oliv-pin-cat-chip[data-active='true'] {
  border-style: solid;
  border-color: #00E5FF;
  background: rgba(0, 229, 255, 0.24);
  color: #f0fdff;
  opacity: 1;
}

.oliv-pin-cat-chip[data-active='false'] {
  opacity: 0.58;
  border: 1.5px dashed rgba(148, 163, 184, 0.48);
  background: rgba(15, 23, 42, 0.85);
  color: #64748b;
  box-shadow: none;
  text-decoration: line-through;
}

.oliv-pin-cat-badge {
  display: inline-block;
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: 999px;
  border: 1px solid rgba(212, 175, 55, 0.38);
  background: rgba(212, 175, 55, 0.12);
  color: #f3d77c;
  font: 600 9.5px/1.3 var(--font-mono, ui-monospace, monospace);
  vertical-align: middle;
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
  transition: opacity 140ms ease, border-color 140ms ease;
}

.oliv-pin-row[data-category-hidden='true'] {
  opacity: 0.45;
  border-style: dashed;
  border-color: rgba(148, 163, 184, 0.25);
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
  flex-wrap: wrap;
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
      getMode: () => GPS_MODES.off,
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
  let pausedStateForHibernate = null;
  let currentFix = null;
  let compassHeadingDeg = null;
  let orientationAttached = false;
  let dragUnlockAttached = false;
  let dragStartPoint = null;
  let lastCoarseWarnedAt = 0;
  let longPressTimer = null;
  let suppressNextClick = false;
  let locateRequestSeq = 0;
  let cachedWaypoints = [];
  let activePopoverWaypoint = null;
  let clearAllArmedUntil = 0;
  let clearAllTimer = null;
  let pinsVisible = true;
  let pinsPrefsHydrated = false;
  const categoryVisibility = Object.fromEntries(
    PIN_CATEGORIES.map((cat) => [cat, true]),
  );
  const waypointEntityIds = new Set();

  const normalizePinCategory = (raw) =>
    PIN_CATEGORIES.includes(raw) ? raw : DEFAULT_PIN_CATEGORY;

  // Synchronously seed visibility preferences from localStorage if available
  try {
    const lsVis = targetWindow.localStorage?.getItem?.(PINS_VISIBLE_LS_KEY);
    if (lsVis === 'false') pinsVisible = false;
    else if (lsVis === 'true') pinsVisible = true;
    const lsCats = targetWindow.localStorage?.getItem?.(PINS_CATEGORY_LS_KEY);
    if (lsCats) {
      const parsed = JSON.parse(lsCats);
      if (parsed && typeof parsed === 'object') {
        for (const cat of PIN_CATEGORIES) {
          if (typeof parsed[cat] === 'boolean') {
            categoryVisibility[cat] = parsed[cat];
          }
        }
      }
    }
  } catch {
    /* localStorage optional in sandboxed runtimes */
  }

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

  const persistPinVisibilityPrefs = async () => {
    try {
      targetWindow.localStorage?.setItem?.(
        PINS_VISIBLE_LS_KEY,
        String(pinsVisible),
      );
      targetWindow.localStorage?.setItem?.(
        PINS_CATEGORY_LS_KEY,
        JSON.stringify(categoryVisibility),
      );
    } catch {
      /* ignore localStorage quota/privacy errors */
    }
    const activeVault = getActiveVault();
    if (activeVault?.setPreference) {
      try {
        await activeVault.setPreference(PINS_VISIBLE_PREF_KEY, pinsVisible);
        await activeVault.setPreference(PINS_CATEGORY_VIS_PREF_KEY, {
          ...categoryVisibility,
        });
      } catch {
        /* ignore vault pref write errors */
      }
    }
  };

  const hydratePinVisibilityPrefs = async () => {
    if (pinsPrefsHydrated) return;
    pinsPrefsHydrated = true;
    const activeVault = getActiveVault();
    if (!activeVault?.getPreference) return;
    try {
      const savedVis = await activeVault.getPreference(
        PINS_VISIBLE_PREF_KEY,
        null,
      );
      if (typeof savedVis === 'boolean') {
        pinsVisible = savedVis;
      }
      const savedCats = await activeVault.getPreference(
        PINS_CATEGORY_VIS_PREF_KEY,
        null,
      );
      if (savedCats && typeof savedCats === 'object') {
        for (const cat of PIN_CATEGORIES) {
          if (typeof savedCats[cat] === 'boolean') {
            categoryVisibility[cat] = savedCats[cat];
          }
        }
      }
    } catch {
      /* retain localStorage / default visibility state */
    }
  };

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
              pinsVisible,
              categoryVisibility: { ...categoryVisibility },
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
      mode: GPS_MODES[state],
    });
  };

  const removeBeaconEntities = () => {
    const bridge = getRenderBridge();
    if (bridge?.isReady?.() && typeof bridge.setGpsBeacon === 'function') {
      bridge.setGpsBeacon({ visible: false });
    }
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
        headingDeg: Number.isFinite(heading) ? heading : null,
        visible: true,
      });
    }
  };

  const getFilteredVisibleWaypoints = (waypoints = cachedWaypoints) => {
    const list = Array.isArray(waypoints) ? waypoints : [];
    if (!pinsVisible) return [];
    return list.filter((w) => {
      if (!w || w.visible === false) return false;
      if (!Number.isFinite(w.lat) || !Number.isFinite(w.lon)) return false;
      const cat = normalizePinCategory(w.category);
      return categoryVisibility[cat] !== false;
    });
  };

  const renderWaypointsToScene = (waypoints) => {
    const list = getFilteredVisibleWaypoints(waypoints);
    const bridge = getRenderBridge();
    if (
      bridge?.isReady?.() &&
      typeof bridge.syncVaultWaypoints === 'function'
    ) {
      return bridge.syncVaultWaypoints(list, {
        visible: pinsVisible,
        cluster: true,
      });
    }
    return list.length;
  };

  const syncSavedWaypoints = async () => {
    if (disposed) return 0;
    await hydratePinVisibilityPrefs();
    const activeVault = getActiveVault();
    if (activeVault?.getAll) {
      try {
        const list = await activeVault.getAll('waypoints');
        const migrated = [];
        const toPersist = [];
        for (const raw of Array.isArray(list) ? list : []) {
          if (!raw || !Number.isFinite(raw.lat) || !Number.isFinite(raw.lon)) {
            continue;
          }
          const hasValidCat = PIN_CATEGORIES.includes(raw.category);
          const hasVisible = typeof raw.visible === 'boolean';
          const normalized =
            hasValidCat && hasVisible
              ? raw
              : {
                  ...raw,
                  category: hasValidCat ? raw.category : DEFAULT_PIN_CATEGORY,
                  visible: hasVisible ? raw.visible : true,
                };
          if (!hasValidCat || !hasVisible) {
            toPersist.push(normalized);
          }
          migrated.push(normalized);
        }
        if (toPersist.length > 0 && activeVault?.put) {
          for (const rec of toPersist) {
            try {
              await activeVault.put('waypoints', rec);
            } catch {
              /* non-fatal lossless migration write */
            }
          }
        }
        cachedWaypoints = migrated.sort((a, b) =>
          String(b.createdAt || '').localeCompare(String(a.createdAt || '')),
        );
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
    return false;
  };

  const flyToFix = (fix) => {
    if (!fix) return false;
    const bridge = getRenderBridge();
    const currentAlt = readCameraAltitudeMeters(bridge, targetWindow);
    const targetAlt = resolveGpsFlyAltitude(currentAlt);
    return flyToCoordinates(fix.lat, fix.lon, targetAlt);
  };

  // ── Field Pin CRUD, Category & Visibility Operations ────────────────────

  const setPinCategory = async (waypointId, nextCategory) => {
    const cleanCat = normalizePinCategory(nextCategory);
    if (!waypointId) return null;
    const idx = cachedWaypoints.findIndex((w) => w.id === waypointId);
    const target = idx >= 0 ? cachedWaypoints[idx] : null;
    if (!target) return null;
    const updated = {
      ...target,
      category: cleanCat,
      visible: target.visible !== false,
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
      const catSel = doc.getElementById('oliv-wp-pop-category');
      if (catSel) catSel.value = cleanCat;
    }
    return updated;
  };

  const setAllPinsVisible = async (nextVisible) => {
    pinsVisible = Boolean(nextVisible);
    renderWaypointsToScene(cachedWaypoints);
    syncUi();
    renderPinsDrawerList();
    notifyWaypointsChanged();
    const popToggle = doc.getElementById('oliv-wp-pop-toggle-all');
    if (popToggle) {
      popToggle.textContent = pinsVisible ? 'Hide All Pins' : 'Show All Pins'; // i18n-ignore: O.L.I.V. Field Pins visibility toggle
    }
    showOlivHudToast(
      doc,
      pinsVisible ? 'FIELD PINS SHOWN' : 'FIELD PINS HIDDEN',
      { durationMs: 2000, tone: pinsVisible ? 'gold' : 'cyan' },
    );
    try {
      await persistPinVisibilityPrefs();
    } catch {
      /* non-fatal preference persistence error */
    }
    return pinsVisible;
  };

  const toggleAllPinsVisible = () => setAllPinsVisible(!pinsVisible);

  const setCategoryVisible = async (category, nextVisible) => {
    const cleanCat = normalizePinCategory(category);
    categoryVisibility[cleanCat] = Boolean(nextVisible);
    renderWaypointsToScene(cachedWaypoints);
    syncUi();
    renderPinsDrawerList();
    notifyWaypointsChanged();
    try {
      await persistPinVisibilityPrefs();
    } catch {
      /* non-fatal preference persistence error */
    }
    return categoryVisibility[cleanCat];
  };

  const toggleCategoryVisible = (category) => {
    const cleanCat = normalizePinCategory(category);
    return setCategoryVisible(cleanCat, categoryVisibility[cleanCat] === false);
  };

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
    const closeBtn = createOlivNode(doc, 'button');
    closeBtn.id = 'oliv-wp-pop-close';
    closeBtn.type = 'button';
    closeBtn.className = 'oliv-wp-pop-close';
    closeBtn.setAttribute('aria-label', 'Close Field Pin Inspector'); // i18n-ignore: O.L.I.V. Field Pin inspector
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

    const catRow = doc.createElement('div');
    catRow.className = 'oliv-wp-pop-cat-row';
    const catSelect = createOlivNode(doc, 'select');
    catSelect.id = 'oliv-wp-pop-category';
    catSelect.className = 'oliv-pin-cat-select';
    catSelect.setAttribute('aria-label', 'Field Pin Category'); // i18n-ignore: O.L.I.V. Field Pin inspector
    for (const cat of PIN_CATEGORIES) {
      const opt = doc.createElement('option');
      opt.value = cat;
      opt.textContent = cat;
      catSelect.appendChild(opt);
    }
    catSelect.addEventListener('change', () => {
      if (activePopoverWaypoint) {
        void setPinCategory(activePopoverWaypoint.id, catSelect.value);
      }
    });
    catRow.appendChild(catSelect);

    const renameRow = doc.createElement('div');
    renameRow.id = 'oliv-wp-pop-rename-row';
    renameRow.className = 'oliv-wp-pop-rename-row';
    renameRow.hidden = true;

    const renameInput = createOlivNode(doc, 'input');
    renameInput.id = 'oliv-wp-pop-rename-input';
    renameInput.type = 'text';
    renameInput.className = 'oliv-wp-pop-input';
    renameInput.maxLength = 80;
    renameInput.setAttribute('aria-label', 'New Field Pin name'); // i18n-ignore: O.L.I.V. Field Pin inspector

    const saveRenameBtn = createOlivNode(doc, 'button');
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

    const renameBtn = createOlivNode(doc, 'button');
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

    const copyBtn = createOlivNode(doc, 'button');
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

    const toggleAllBtn = createOlivNode(doc, 'button');
    toggleAllBtn.id = 'oliv-wp-pop-toggle-all';
    toggleAllBtn.type = 'button';
    toggleAllBtn.className = 'oliv-wp-btn';
    // i18n-ignore: O.L.I.V. show/hide all pins action
    toggleAllBtn.textContent = pinsVisible ? 'Hide All Pins' : 'Show All Pins';
    toggleAllBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      void toggleAllPinsVisible();
    });

    const deleteBtn = createOlivNode(doc, 'button');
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

    const probeBtn = createOlivNode(doc, 'button');
    probeBtn.id = 'oliv-wp-pop-probe';
    probeBtn.type = 'button';
    probeBtn.className = 'oliv-wp-btn oliv-wp-btn-gold';
    // i18n-ignore: O.L.I.V. inspect omni-probe action
    probeBtn.textContent = 'Inspect Omni-Probe';
    probeBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (!activePopoverWaypoint) return;
      const wp = activePopoverWaypoint;
      closePopover();
      void targetWindow.olivOmniProbe?.inspect?.(wp.lat, wp.lon, {
        // i18n-ignore: O.L.I.V. Field Pin default label
        label: wp.label || 'Field Pin',
      });
    });

    const chronosBtn = createOlivNode(doc, 'button');
    chronosBtn.id = 'oliv-wp-pop-chronos';
    chronosBtn.type = 'button';
    chronosBtn.className = 'oliv-wp-btn';
    // i18n-ignore: O.L.I.V. send to chronos studio action
    chronosBtn.textContent = 'Chronos Studio';
    chronosBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (!activePopoverWaypoint) return;
      const wp = activePopoverWaypoint;
      const payload = {
        lat: wp.lat,
        lon: wp.lon,
        // i18n-ignore: O.L.I.V. Field Pin default label
        label: wp.label || 'Field Pin',
        createdAt: wp.createdAt || '',
        source: 'pin_popup',
      };
      closePopover();
      if (typeof targetWindow.__olivOpenChronosWithPin === 'function') {
        void targetWindow.__olivOpenChronosWithPin(payload);
      } else if (typeof targetWindow.CustomEvent === 'function') {
        targetWindow.dispatchEvent?.(
          new targetWindow.CustomEvent('oliv:chronos-load-pin', {
            detail: payload,
          }),
        );
      } else {
        void targetWindow.olivChronosStudio?.openWithCoordinates?.(payload);
      }
    });

    actions.append(
      renameBtn,
      copyBtn,
      probeBtn,
      chronosBtn,
      toggleAllBtn,
      deleteBtn,
    );
    pop.append(head, meta, catRow, renameRow, actions);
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
    const catSel = doc.getElementById('oliv-wp-pop-category');
    const toggleAllBtn = doc.getElementById('oliv-wp-pop-toggle-all');
    const renameRow = doc.getElementById('oliv-wp-pop-rename-row');
    if (titleEl) titleEl.textContent = resolved.label || 'Field Pin'; // i18n-ignore: O.L.I.V. Field Pin default label
    if (metaEl) {
      metaEl.textContent = `${formatWaypointCoords(resolved.lat, resolved.lon)} · ${formatWaypointTime(resolved.createdAt)}`;
    }
    if (catSel) catSel.value = normalizePinCategory(resolved.category);
    if (toggleAllBtn) {
      // i18n-ignore: O.L.I.V. Field Pins visibility toggle
      toggleAllBtn.textContent = pinsVisible
        ? 'Hide All Pins' // i18n-ignore: O.L.I.V. Field Pins visibility toggle
        : 'Show All Pins'; // i18n-ignore: O.L.I.V. Field Pins visibility toggle
    }
    if (renameRow) renameRow.hidden = true;

    const vw =
      Number(doc.documentElement?.clientWidth) ||
      Number(targetWindow.innerWidth) ||
      390;
    const vh =
      Number(doc.documentElement?.clientHeight) ||
      Number(targetWindow.innerHeight) ||
      844;
    pop.style.left = '12px';
    pop.style.top = '104px';
    pop.hidden = false;
    const rect = pop.getBoundingClientRect?.() || {
      width: Math.min(296, vw - 24),
      height: 196,
    };
    const cardW = Math.ceil(rect.width) || Math.min(296, vw - 24);
    const cardH = Math.ceil(rect.height) || 196;
    const rawX = Number.isFinite(screenPosition?.x)
      ? screenPosition.x - cardW / 2
      : (vw - cardW) / 2;
    const rawY = Number.isFinite(screenPosition?.y)
      ? screenPosition.y - cardH - 18
      : Math.round(vh * 0.32);
    const clampedX = Math.max(
      12,
      Math.min(Math.max(12, vw - cardW - 12), Math.round(rawX)),
    );
    const clampedY = Math.max(
      104,
      Math.min(Math.max(104, vh - cardH - 92), Math.round(rawY)),
    );

    pop.style.left = `${clampedX}px`;
    pop.style.top = `${clampedY}px`;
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
    const closeBtn = createOlivNode(doc, 'button');
    closeBtn.id = 'oliv-pins-drawer-close';
    closeBtn.type = 'button';
    closeBtn.className = 'oliv-wp-pop-close';
    closeBtn.setAttribute('aria-label', 'Close Field Pins Manager'); // i18n-ignore: O.L.I.V. Field Pins Manager
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      closePinsDrawer();
    });
    header.append(title, closeBtn);

    const toolbar = doc.createElement('div');
    toolbar.id = 'oliv-pins-toolbar';
    toolbar.className = 'oliv-pins-toolbar';

    const toolbarRow = doc.createElement('div');
    toolbarRow.className = 'oliv-pins-toolbar-row';
    const toggleVisBtn = createOlivNode(doc, 'button');
    toggleVisBtn.id = 'oliv-pins-toggle-visible';
    toggleVisBtn.type = 'button';
    toggleVisBtn.className = 'oliv-wp-btn oliv-wp-btn-gold';
    toggleVisBtn.style.flex = '0 0 auto';
    toggleVisBtn.textContent = pinsVisible ? 'Hide All Pins' : 'Show All Pins'; // i18n-ignore: O.L.I.V. Field Pins visibility toggle
    toggleVisBtn.setAttribute('aria-pressed', String(pinsVisible));
    toggleVisBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      void toggleAllPinsVisible();
    });
    const visHint = doc.createElement('span');
    visHint.id = 'oliv-pins-vis-hint';
    visHint.className = 'oliv-pin-coords';
    // i18n-ignore: O.L.I.V. Field Pins visibility hint
    visHint.textContent = pinsVisible
      ? 'Pins visible · auto-clusters at altitude' // i18n-ignore: O.L.I.V. Field Pins visibility hint
      : 'All Field Pins hidden on globe'; // i18n-ignore: O.L.I.V. Field Pins visibility hint
    const placePinMapBtn = createOlivNode(doc, 'button');
    placePinMapBtn.id = 'oliv-pins-place-on-map';
    placePinMapBtn.type = 'button';
    placePinMapBtn.className = 'oliv-wp-btn';
    placePinMapBtn.style.flex = '0 0 auto';
    // i18n-ignore: O.L.I.V. Place Pin on Map button
    placePinMapBtn.textContent = '+ Place Pin on Map';
    placePinMapBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      closePinsDrawer();
      targetWindow.olivPlacePin?.enterReticleMode?.();
    });

    const coordModalBtn = createOlivNode(doc, 'button');
    coordModalBtn.id = 'oliv-pins-open-coord-modal';
    coordModalBtn.type = 'button';
    coordModalBtn.className = 'oliv-wp-btn';
    coordModalBtn.style.flex = '0 0 auto';
    // i18n-ignore: O.L.I.V. Lat Lon DMS coordinate modal button
    coordModalBtn.textContent = 'Lat, Lon / DMS';
    coordModalBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      closePinsDrawer();
      targetWindow.olivPlacePin?.openCoordModal?.();
    });

    toolbarRow.append(toggleVisBtn, placePinMapBtn, coordModalBtn, visHint);

    const catChips = doc.createElement('div');
    catChips.id = 'oliv-pins-category-chips';
    catChips.className = 'oliv-pins-cat-chips';
    toolbar.append(toolbarRow, catChips);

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

    const clearAllBtn = createOlivNode(doc, 'button');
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
    panel.append(header, toolbar, list, footer);
    drawer.appendChild(panel);
    doc.body.appendChild(drawer);
    return drawer;
  };

  function renderPinsDrawerList() {
    const title = doc.getElementById('oliv-pins-drawer-title');
    const toggleVisBtn = doc.getElementById('oliv-pins-toggle-visible');
    const visHint = doc.getElementById('oliv-pins-vis-hint');
    const chipsEl = doc.getElementById('oliv-pins-category-chips');
    const listEl = doc.getElementById('oliv-pins-drawer-list');
    const clearAllBtn = doc.getElementById('oliv-pins-clear-all');
    if (title) {
      // i18n-ignore: O.L.I.V. Field Pins Manager heading
      title.textContent = `FIELD PINS (${cachedWaypoints.length})`;
    }
    if (toggleVisBtn) {
      // i18n-ignore: O.L.I.V. Field Pins visibility toggle
      toggleVisBtn.textContent = pinsVisible
        ? 'Hide All Pins' // i18n-ignore: O.L.I.V. Field Pins visibility toggle
        : 'Show All Pins'; // i18n-ignore: O.L.I.V. Field Pins visibility toggle
      toggleVisBtn.setAttribute('aria-pressed', String(pinsVisible));
    }
    if (visHint) {
      // i18n-ignore: O.L.I.V. Field Pins visibility hint
      visHint.textContent = pinsVisible
        ? 'Pins visible · auto-clusters at altitude' // i18n-ignore: O.L.I.V. Field Pins visibility hint
        : 'All Field Pins hidden on globe'; // i18n-ignore: O.L.I.V. Field Pins visibility hint
    }
    if (chipsEl) {
      chipsEl.innerHTML = '';
      const catCounts = Object.fromEntries(PIN_CATEGORIES.map((c) => [c, 0]));
      for (const wp of cachedWaypoints) {
        const cat = normalizePinCategory(wp.category);
        catCounts[cat] = (catCounts[cat] || 0) + 1;
      }
      for (const cat of PIN_CATEGORIES) {
        const chip = createOlivNode(doc, 'button');
        chip.type = 'button';
        chip.className = 'oliv-pin-cat-chip';
        chip.setAttribute('data-pin-category', cat);
        const active = pinsVisible && categoryVisibility[cat] !== false;
        chip.setAttribute('data-active', String(active));
        chip.setAttribute('aria-pressed', String(active));
        const dot = String.fromCodePoint(active ? 0x25cf : 0x25cb);
        chip.textContent = `${dot} ${cat} (${catCounts[cat] || 0})${active ? '' : ' · OFF'}`;
        chip.addEventListener('click', (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          void toggleCategoryVisible(cat);
        });
        chipsEl.appendChild(chip);
      }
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
      empty.textContent =
        'No Field Pins saved yet. Tap My Location (target icon) and tap "Drop Pin at My GPS" to save a sovereign local waypoint.'; // i18n-ignore: O.L.I.V. empty Field Pins state
      listEl.appendChild(empty);
      return;
    }

    for (const wp of cachedWaypoints) {
      const cat = normalizePinCategory(wp.category);
      const isRowHidden = !pinsVisible || categoryVisibility[cat] === false;
      const row = doc.createElement('div');
      row.className = 'oliv-pin-row';
      row.setAttribute('data-waypoint-id', wp.id);
      row.setAttribute('data-pin-category', cat);
      row.setAttribute('data-category-hidden', String(isRowHidden));

      const top = doc.createElement('div');
      top.className = 'oliv-pin-row-top';
      const info = doc.createElement('div');
      const nameEl = doc.createElement('div');
      nameEl.className = 'oliv-pin-name';
      nameEl.textContent = wp.label || 'Field Pin'; // i18n-ignore: O.L.I.V. Field Pin default label
      const catBadge = doc.createElement('span');
      catBadge.className = 'oliv-pin-cat-badge';
      catBadge.textContent = isRowHidden ? `${cat} · HIDDEN` : cat; // i18n-ignore: O.L.I.V. hidden pin category badge
      nameEl.appendChild(catBadge);
      const coordsEl = doc.createElement('div');
      coordsEl.className = 'oliv-pin-coords';
      coordsEl.textContent = `${formatWaypointCoords(wp.lat, wp.lon)} · ${formatWaypointTime(wp.createdAt)}`;
      info.append(nameEl, coordsEl);

      const delBtn = createOlivNode(doc, 'button');
      delBtn.type = 'button';
      delBtn.className = 'oliv-wp-btn oliv-wp-btn-danger';
      delBtn.style.flex = '0 0 auto';
      delBtn.setAttribute('data-action', 'delete');
      delBtn.setAttribute('aria-label', `Delete ${wp.label || 'Field Pin'}`); // i18n-ignore: O.L.I.V. Field Pin delete button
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
      const renameInput = createOlivNode(doc, 'input');
      renameInput.type = 'text';
      renameInput.className = 'oliv-wp-pop-input';
      renameInput.value = wp.label || '';
      renameInput.maxLength = 80;
      const saveBtn = createOlivNode(doc, 'button');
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

      const catSelect = createOlivNode(doc, 'select');
      catSelect.className = 'oliv-pin-cat-select';
      catSelect.setAttribute('data-action', 'category');
      catSelect.setAttribute(
        'aria-label',
        `Category for ${wp.label || 'Field Pin'}`, // i18n-ignore: O.L.I.V. Field Pin category select
      );
      for (const optCat of PIN_CATEGORIES) {
        const opt = doc.createElement('option');
        opt.value = optCat;
        opt.textContent = optCat;
        catSelect.appendChild(opt);
      }
      catSelect.value = cat;
      catSelect.addEventListener('change', () => {
        void setPinCategory(wp.id, catSelect.value);
      });

      const flyBtn = createOlivNode(doc, 'button');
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

      const renameBtn = createOlivNode(doc, 'button');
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

      const copyBtn = createOlivNode(doc, 'button');
      copyBtn.type = 'button';
      copyBtn.className = 'oliv-wp-btn';
      copyBtn.setAttribute('data-action', 'copy');
      copyBtn.textContent = 'Copy'; // i18n-ignore: O.L.I.V. copy pin coords action
      copyBtn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        void copyWaypointCoords(wp);
      });

      const probeRowBtn = createOlivNode(doc, 'button');
      probeRowBtn.type = 'button';
      probeRowBtn.className = 'oliv-wp-btn oliv-wp-btn-gold';
      probeRowBtn.setAttribute('data-action', 'omni-probe');
      probeRowBtn.textContent = 'Omni-Probe'; // i18n-ignore: O.L.I.V. omni-probe row action
      probeRowBtn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        closePinsDrawer();
        void targetWindow.olivOmniProbe?.inspect?.(wp.lat, wp.lon, {
          // i18n-ignore: O.L.I.V. Field Pin default label
          label: wp.label || 'Field Pin',
        });
      });

      const chronosRowBtn = createOlivNode(doc, 'button');
      chronosRowBtn.type = 'button';
      chronosRowBtn.className = 'oliv-wp-btn';
      chronosRowBtn.setAttribute('data-action', 'chronos');
      chronosRowBtn.textContent = 'Chronos'; // i18n-ignore: O.L.I.V. chronos row action
      chronosRowBtn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const payload = {
          lat: wp.lat,
          lon: wp.lon,
          // i18n-ignore: O.L.I.V. Field Pin default label
          label: wp.label || 'Field Pin',
          createdAt: wp.createdAt || '',
          source: 'field_pins_modal',
        };
        closePinsDrawer();
        if (typeof targetWindow.__olivOpenChronosWithPin === 'function') {
          void targetWindow.__olivOpenChronosWithPin(payload);
        } else if (typeof targetWindow.CustomEvent === 'function') {
          targetWindow.dispatchEvent?.(
            new targetWindow.CustomEvent('oliv:chronos-load-pin', {
              detail: payload,
            }),
          );
        } else {
          void targetWindow.olivChronosStudio?.openWithCoordinates?.(payload);
        }
      });

      actions.append(
        catSelect,
        flyBtn,
        probeRowBtn,
        chronosRowBtn,
        renameBtn,
        copyBtn,
      );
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
      btn.setAttribute('data-gps-mode', GPS_MODES[state] || 'GPS_OFF');
      btn.setAttribute('aria-pressed', String(state !== 'off'));
      const label =
        state === 'off'
          ? 'My Location (GPS Off — tap for Free-Explore Live GPS)' // i18n-ignore: O.L.I.V. GPS button label
          : state === 'locate'
            ? 'My Location (Live Free-Explore — camera unlocked, tap for Follow Lock)' // i18n-ignore: O.L.I.V. GPS button label
            : 'My Location (Live Follow Lock — pan globe to unlock, tap for GPS Off)'; // i18n-ignore: O.L.I.V. GPS button label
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
      mgrBtn.setAttribute('data-pins-hidden', String(!pinsVisible));
      // i18n-ignore: O.L.I.V. compact Field Pins pill
      mgrBtn.textContent = `Pins (${cachedWaypoints.length})`;
    }
    if (pinRow) {
      pinRow.hidden = !showDrop && !showMgr;
    }
  }

  const dispatchGpsModeChanged = (reason = 'tap') => {
    try {
      if (typeof targetWindow.CustomEvent === 'function') {
        targetWindow.dispatchEvent?.(
          new targetWindow.CustomEvent('oliv:gps-mode-changed', {
            detail: { state, mode: GPS_MODES[state], reason },
          }),
        );
      }
    } catch {
      /* ignore event dispatch errors */
    }
  };

  const onDeviceOrientation = (event) => {
    if (disposed || state === 'off') return;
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

  const isOverlayUiTarget = (target) => {
    if (!target || typeof target.closest !== 'function') return false;
    return Boolean(
      target.closest('#oliv-gps-dock') ||
      target.closest('#oliv-crest-menu') ||
      target.closest('#oliv-chronos-studio') ||
      target.closest('#oliv-pins-manager-drawer') ||
      target.closest('#oliv-waypoint-popover'),
    );
  };

  const extractPointerXY = (ev) => {
    const touch = ev?.touches?.[0] || ev?.changedTouches?.[0] || null;
    const x = Number(touch ? touch.clientX : ev?.clientX);
    const y = Number(touch ? touch.clientY : ev?.clientY);
    return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
  };

  const dropToFreeExplore = (reason = 'user-drag') => {
    if (disposed || state !== 'follow') return state;
    state = 'locate';
    detachDragUnlock();
    syncUi();
    renderBeaconEntities();
    // i18n-ignore: O.L.I.V. GPS drag unlock toast
    showOlivHudToast(doc, 'FREE-EXPLORE MODE — CAMERA UNLOCKED', {
      durationMs: 2200,
      tone: 'cyan',
    });
    dispatchGpsModeChanged(reason);
    return state;
  };

  const onDragStart = (ev) => {
    if (disposed || state !== 'follow') return;
    if (isOverlayUiTarget(ev?.target)) return;
    dragStartPoint = extractPointerXY(ev);
  };

  const onDragMove = (ev) => {
    if (disposed || state !== 'follow' || !dragStartPoint) return;
    const cur = extractPointerXY(ev);
    if (!cur) return;
    const dist = Math.hypot(cur.x - dragStartPoint.x, cur.y - dragStartPoint.y);
    if (dist >= GPS_DRAG_UNLOCK_THRESHOLD_PX) {
      dragStartPoint = null;
      dropToFreeExplore('user-drag');
    }
  };

  const onDragEnd = () => {
    dragStartPoint = null;
  };

  const attachDragUnlock = () => {
    if (dragUnlockAttached) return;
    dragUnlockAttached = true;
    dragStartPoint = null;
    doc.addEventListener?.('pointerdown', onDragStart, { passive: true });
    doc.addEventListener?.('pointermove', onDragMove, { passive: true });
    doc.addEventListener?.('pointerup', onDragEnd, { passive: true });
    doc.addEventListener?.('pointercancel', onDragEnd, { passive: true });
    doc.addEventListener?.('touchstart', onDragStart, { passive: true });
    doc.addEventListener?.('touchmove', onDragMove, { passive: true });
    doc.addEventListener?.('touchend', onDragEnd, { passive: true });
  };

  const detachDragUnlock = () => {
    if (!dragUnlockAttached) return;
    dragUnlockAttached = false;
    dragStartPoint = null;
    doc.removeEventListener?.('pointerdown', onDragStart);
    doc.removeEventListener?.('pointermove', onDragMove);
    doc.removeEventListener?.('pointerup', onDragEnd);
    doc.removeEventListener?.('pointercancel', onDragEnd);
    doc.removeEventListener?.('touchstart', onDragStart);
    doc.removeEventListener?.('touchmove', onDragMove);
    doc.removeEventListener?.('touchend', onDragEnd);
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
      showOlivHudToast(
        doc,
        state === 'follow'
          ? 'GPS FOLLOW LOCK ACTIVE'
          : 'GPS LIVE (FREE-EXPLORE) — CAMERA UNLOCKED',
        {
          durationMs: GPS_LIVE_TOAST_DURATION_MS,
          tone: 'cyan',
        },
      );
    }

    renderBeaconEntities();
    // Only centre/follow camera in LIVE_FOLLOW_LOCK (`state === 'follow'`)
    if (state === 'follow' && fly) {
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

  const startLiveWatch = (
    reqSeq,
    options = GPS_LOCATE_HIGH_ACCURACY_OPTIONS,
  ) => {
    const geoApi = getGeolocation();
    if (!geoApi) return false;
    if (typeof geoApi.watchPosition === 'function') {
      clearGpsWatch();
      watchId = geoApi.watchPosition(
        (pos) => {
          if (disposed || state === 'off' || reqSeq !== locateRequestSeq) {
            return;
          }
          handlePositionFix(pos, { fly: state === 'follow' });
        },
        (err) => {
          if (disposed || state === 'off' || reqSeq !== locateRequestSeq) {
            return;
          }
          if (
            Number(err?.code) === 3 &&
            options?.enableHighAccuracy === true &&
            !currentFix
          ) {
            startLiveWatch(reqSeq, GPS_FALLBACK_QUERY_OPTIONS);
            return;
          }
          handlePositionError(err);
        },
        options,
      );
      return true;
    }
    if (typeof geoApi.getCurrentPosition === 'function') {
      geoApi.getCurrentPosition(
        (pos) => {
          if (disposed || state === 'off' || reqSeq !== locateRequestSeq) {
            return;
          }
          handlePositionFix(pos, { fly: state === 'follow' });
        },
        (err) => {
          if (disposed || state === 'off' || reqSeq !== locateRequestSeq) {
            return;
          }
          if (Number(err?.code) === 3 && options?.enableHighAccuracy === true) {
            startLiveWatch(reqSeq, GPS_FALLBACK_QUERY_OPTIONS);
            return;
          }
          handlePositionError(err);
        },
        options,
      );
      return true;
    }
    return false;
  };

  // State 1 (`LIVE_FREE_EXPLORE` — Tap 1): continuous watchPosition updating live
  // dot/accuracy/heading while leaving the 3D camera completely unlocked.
  const startLocate = () => {
    const geoApi = getGeolocation();
    if (
      !geoApi ||
      (typeof geoApi.watchPosition !== 'function' &&
        typeof geoApi.getCurrentPosition !== 'function')
    ) {
      // i18n-ignore: O.L.I.V. GPS unsupported toast
      showOlivHudToast(doc, 'GEOLOCATION UNAVAILABLE ON THIS DEVICE', {
        durationMs: 3000,
        tone: 'gold',
      });
      return 'off';
    }
    detachDragUnlock();
    state = 'locate';
    attachOrientation();
    locateRequestSeq += 1;
    const reqSeq = locateRequestSeq;
    syncUi();
    // i18n-ignore: O.L.I.V. GPS locating toast
    showOlivHudToast(doc, 'LOCATING GPS...', {
      durationMs: GPS_LIVE_TOAST_DURATION_MS,
      tone: 'cyan',
    });
    startLiveWatch(reqSeq, GPS_LOCATE_HIGH_ACCURACY_OPTIONS);
    dispatchGpsModeChanged('tap-free-explore');
    return state;
  };

  // State 2 (`LIVE_FOLLOW_LOCK` — Tap 2): centres and follows live GPS movement,
  // automatically dropping back to LIVE_FREE_EXPLORE when user pans/drags the globe.
  const startFollow = () => {
    const geoApi = getGeolocation();
    if (
      !geoApi ||
      (typeof geoApi.watchPosition !== 'function' &&
        typeof geoApi.getCurrentPosition !== 'function')
    ) {
      return state;
    }
    state = 'follow';
    attachOrientation();
    attachDragUnlock();
    syncUi();
    // i18n-ignore: O.L.I.V. GPS follow mode toast
    showOlivHudToast(doc, 'GPS FOLLOW LOCK ACTIVE', {
      durationMs: GPS_LIVE_TOAST_DURATION_MS,
      tone: 'gold',
    });
    if (currentFix) {
      renderBeaconEntities();
      flyToFix(currentFix);
    }
    if (watchId === null) {
      locateRequestSeq += 1;
      startLiveWatch(locateRequestSeq, GPS_QUERY_OPTIONS);
    }
    dispatchGpsModeChanged('tap-follow-lock');
    return state;
  };

  // State 3 (`GPS_OFF` — Tap 3 or long-press): stops geolocation polling & clears beacon.
  const turnOff = ({ silent = false } = {}) => {
    locateRequestSeq += 1;
    clearGpsWatch();
    detachOrientation();
    detachDragUnlock();
    pausedStateForHibernate = null;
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
    dispatchGpsModeChanged('tap-off');
    return state;
  };

  const tap = () => {
    if (disposed) return 'off';
    if (state === 'off') return startLocate();
    if (state === 'locate') return startFollow();
    return turnOff();
  };

  const dropPin = async ({ category = DEFAULT_PIN_CATEGORY } = {}) => {
    const fix = getUserLocation();
    if (!fix) return null;
    const activeVault = getActiveVault();
    const createdAt = new Date().toISOString();
    const record = {
      id: `gps-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: 'gps-waypoint',
      // i18n-ignore: O.L.I.V. local GPS waypoint label
      label: `Field Pin (${fix.lat.toFixed(4)}, ${fix.lon.toFixed(4)})`,
      category: normalizePinCategory(category),
      visible: true,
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

    const mgrBtn = createOlivNode(doc, 'button');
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

    const pinBtn = createOlivNode(doc, 'button');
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

    const btn = createOlivNode(doc, 'button');
    btn.id = 'oliv-my-location-btn';
    btn.type = 'button';
    btn.setAttribute('data-gps-state', 'off');
    btn.setAttribute('data-gps-mode', GPS_MODES.off);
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
  // hidden and resumes smoothly in whichever active GPS state was running.
  const activeHibernate = hibernateGuard || targetWindow.olivHibernate || null;
  const unregisterHibernate =
    activeHibernate?.registerHook?.({
      onHibernate() {
        if (state === 'locate' || state === 'follow') {
          pausedStateForHibernate = state;
          clearGpsWatch();
          detachOrientation();
          detachDragUnlock();
        }
      },
      onResume() {
        const resumeState = pausedStateForHibernate;
        pausedStateForHibernate = null;
        if (resumeState === 'follow' && state === 'follow') {
          startFollow();
        } else if (resumeState === 'locate' && state === 'locate') {
          startLocate();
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
    getVisibleWaypoints: () =>
      getFilteredVisibleWaypoints(cachedWaypoints).map((w) => ({ ...w })),
    getCount: () => cachedWaypoints.length,
    getCategories: () => [...PIN_CATEGORIES],
    isAllPinsVisible: () => pinsVisible,
    setAllPinsVisible,
    toggleAllPinsVisible,
    getCategoryVisibility: () => ({ ...categoryVisibility }),
    setCategoryVisible,
    toggleCategoryVisible,
    setPinCategory,
    getClusterStats: () =>
      getRenderBridge()?.getWaypointClusterStats?.() || null,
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
    getMode: () => GPS_MODES[state] || 'GPS_OFF',
    getUserLocation,
    tap,
    startLocate,
    startFollow,
    dropToFreeExplore,
    turnOff,
    dropPin,
    renamePin,
    setPinCategory,
    setAllPinsVisible,
    toggleAllPinsVisible,
    isAllPinsVisible: () => pinsVisible,
    setCategoryVisible,
    toggleCategoryVisible,
    getCategoryVisibility: () => ({ ...categoryVisibility }),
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
