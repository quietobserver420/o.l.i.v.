/**
 * Sovereign Client-Side GPS "My Location" Beacon for O.L.I.V. OMNI.
 *
 * Strict Privacy & Zero-Telemetry Law:
 *  - OFF on boot (0% GPS draw, zero geolocation queries until user taps).
 *  - Coordinates NEVER leave the browser: zero `fetch`, `sendBeacon`,
 *    `WebSocket`, Upstash Redis, or console logging of user lat/lon.
 *  - 3-State Tactical Cycle:
 *      0. `off`    — idle, zero watchers/entities (`window.olivGetUserLocation() === null`).
 *      1. `locate` — 1st tap: single high-accuracy fix (`getCurrentPosition`),
 *                    Electric Cyan (`#00E5FF`) + Ophis Gold (`#D4AF37`) beacon
 *                    + true meter-scaled geodetic accuracy circle, smooth fly-to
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
 *  - 1-Tap `Drop Pin at My GPS`: saves timestamped local waypoint into
 *    `window.olivVault` (`waypoints` store).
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
/* ── O.L.I.V. Sovereign Client-Side GPS Reticle & Drop Pin Controls ── */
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
  body.oliv-mobile #oliv-drop-gps-pin-btn {
    position: fixed;
    right: 12px;
    bottom: calc(var(--mobile-nav-h, 58px) + 58px + env(safe-area-inset-bottom, 0px));
    z-index: 167;
  }
  body.oliv-mobile[data-mobile-sheet] #oliv-gps-dock,
  body.oliv-mobile[data-mobile-sheet] #oliv-drop-gps-pin-btn {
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
  box-shadow: 0 0 14px rgba(0, 229, 255, 0.35), 0 4px 14px rgba(0, 0, 0, 0.5);
}

#oliv-my-location-btn[data-gps-state='follow'] {
  border-color: var(--oliv-gold, #D4AF37);
  color: var(--oliv-gold, #D4AF37);
  box-shadow: 0 0 16px rgba(212, 175, 55, 0.45), 0 0 8px rgba(0, 229, 255, 0.32);
}

#oliv-drop-gps-pin-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid rgba(212, 175, 55, 0.52);
  background: rgba(8, 12, 20, 0.92);
  color: var(--oliv-gold, #D4AF37);
  font: 600 10.5px/1 var(--font-mono, ui-monospace, monospace);
  letter-spacing: 0.06em;
  white-space: nowrap;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.48);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  cursor: pointer;
}

#oliv-drop-gps-pin-btn[hidden] {
  display: none;
}
`;

const RETICLE_SVG = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="5.5"></circle><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"></circle><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"></path></svg>`;

/**
 * Install the sovereign client-side GPS "My Location" controller on
 * `targetWindow`, exposing client-only `window.olivGetUserLocation()`.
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
    entities.removeById(BEACON_ENTITY_ID);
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
    const radiusM = Math.max(10, Number.isFinite(accuracy) ? accuracy : 25);

    entities.removeById?.(BEACON_ENTITY_ID);
    entities.removeById?.(ACCURACY_ENTITY_ID);
    entities.removeById?.(HEADING_ENTITY_ID);

    // True meter-scaled geodetic accuracy circle
    entities.add({
      id: ACCURACY_ENTITY_ID,
      name: 'O.L.I.V. GPS Accuracy', // i18n-ignore: O.L.I.V. local GPS entity
      position: pos,
      ellipse: {
        semiMajorAxis: radiusM,
        semiMinorAxis: radiusM,
        material: resolveColor('#00E5FF', 0.14, geo),
        outline: true,
        outlineColor: resolveColor('#D4AF37', 0.72, geo),
        outlineWidth: 1.5,
        ...(geo?.clampToGround !== undefined
          ? { heightReference: geo.clampToGround }
          : { height: 0 }),
      },
    });

    // Electric Cyan core + Ophis Gold tactical ring beacon
    entities.add({
      id: BEACON_ENTITY_ID,
      name: 'My Location (Local GPS)', // i18n-ignore: O.L.I.V. local GPS entity
      position: pos,
      point: {
        pixelSize: state === 'follow' ? 12 : 10,
        color: resolveColor('#00E5FF', 1.0, geo),
        outlineColor: resolveColor('#D4AF37', 1.0, geo),
        outlineWidth: 3,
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
          width: 2,
          material: resolveColor('#00E5FF', 0.85, geo),
          clampToGround: true,
        },
      });
    }

    viewer?.scene?.requestRender?.();
  };

  const syncSavedWaypoints = async () => {
    if (disposed) return 0;
    const activeVault = getActiveVault();
    if (!activeVault?.getAll) return 0;
    let waypoints = [];
    try {
      waypoints = (await activeVault.getAll('waypoints')) || [];
    } catch {
      return 0;
    }
    if (!Array.isArray(waypoints)) return 0;

    const bridge = getRenderBridge();
    if (
      bridge?.isReady?.() &&
      typeof bridge.syncVaultWaypoints === 'function'
    ) {
      return bridge.syncVaultWaypoints(waypoints);
    }

    const viewer = getViewer();
    const geo = getGeoBridge();
    if (!viewer?.entities?.add) return 0;
    for (const prevId of waypointEntityIds) {
      viewer.entities.removeById?.(prevId);
    }
    waypointEntityIds.clear();
    for (const record of waypoints) {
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
          pixelSize: 9,
          color: resolveColor('#D4AF37', 1.0, geo),
          outlineColor: resolveColor('#080C14', 1.0, geo),
          outlineWidth: 2,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
      });
    }
    viewer.scene?.requestRender?.();
    return waypointEntityIds.size;
  };

  const flyToFix = (fix) => {
    if (!fix) return false;
    const bridge = getRenderBridge();
    const viewer = getViewer();
    const currentAlt = readCameraAltitudeMeters(bridge, viewer, targetWindow);
    const targetAlt = resolveGpsFlyAltitude(currentAlt);
    if (bridge?.isReady?.() && typeof bridge.flyToDegrees === 'function') {
      return bridge.flyToDegrees({
        lon: fix.lon,
        lat: fix.lat,
        height: targetAlt,
        headingDeg: 0,
        pitchDeg: -90,
        duration: 1.35,
      });
    }
    if (!viewer?.camera?.flyTo) return false;
    const geo = getGeoBridge();
    const destination = geodeticToCartesian3(fix.lon, fix.lat, targetAlt, geo);
    viewer.camera.flyTo({
      destination,
      duration: 1.35,
    });
    viewer.scene?.requestRender?.();
    return true;
  };

  const syncUi = () => {
    const btn = doc.getElementById('oliv-my-location-btn');
    const pinBtn = doc.getElementById('oliv-drop-gps-pin-btn');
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
    if (pinBtn) {
      pinBtn.hidden = state === 'off' || !currentFix;
    }
  };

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
      showOlivHudToast(doc, 'GPS BEACON LOCKED', {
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
      const bridge = getRenderBridge();
      if (
        bridge?.isReady?.() &&
        typeof bridge.syncVaultWaypoints === 'function'
      ) {
        bridge.syncVaultWaypoints([record]);
      } else {
        const viewer = getViewer();
        const geo = getGeoBridge();
        if (viewer?.entities?.add) {
          const entityId = `oliv-waypoint-${record.id}`;
          waypointEntityIds.add(entityId);
          viewer.entities.add({
            id: entityId,
            name: record.label,
            position: geodeticToCartesian3(record.lon, record.lat, 0, geo),
            point: {
              pixelSize: 9,
              color: resolveColor('#D4AF37', 1.0, geo),
              outlineColor: resolveColor('#080C14', 1.0, geo),
              outlineWidth: 2,
              disableDepthTestDistance: Number.POSITIVE_INFINITY,
            },
          });
          viewer.scene?.requestRender?.();
        }
      }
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

    dock.append(pinBtn, btn);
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

  targetWindow.addEventListener?.(
    'oliv:render-bridge-ready',
    onRenderBridgeReady,
  );
  if (globalThis !== targetWindow) {
    globalThis.addEventListener?.(
      'oliv:render-bridge-ready',
      onRenderBridgeReady,
    );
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

  const prevGetUserLocation = targetWindow.olivGetUserLocation;
  targetWindow.olivGetUserLocation = getUserLocation;
  if (globalThis !== targetWindow) {
    globalThis.olivGetUserLocation = getUserLocation;
  }

  const controller = {
    getState: () => state,
    getUserLocation,
    tap,
    startLocate,
    startFollow,
    turnOff,
    dropPin,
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
      if (globalThis !== targetWindow) {
        globalThis.removeEventListener?.(
          'oliv:render-bridge-ready',
          onRenderBridgeReady,
        );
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
      if (prevGetUserLocation) {
        targetWindow.olivGetUserLocation = prevGetUserLocation;
      } else {
        delete targetWindow.olivGetUserLocation;
      }
      if (globalThis !== targetWindow) {
        if (prevGetUserLocation) {
          globalThis.olivGetUserLocation = prevGetUserLocation;
        } else {
          delete globalThis.olivGetUserLocation;
        }
      }
      delete targetWindow[MY_LOCATION_SYMBOL];
    },
  };

  targetWindow[MY_LOCATION_SYMBOL] = controller;
  return controller;
}
