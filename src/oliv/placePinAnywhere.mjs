/**
 * Stage 3.1 Gate 2B — 3-Way Native-Integrated `Place Pin Anywhere`
 * (`src/oliv/placePinAnywhere.mjs`).
 *
 * Strictly isolated pure browser ES module (`0x0` closed-boot DOM footprint,
 * zero `cesium` / `node:*` / `server/*` imports, zero bare `<select>` or
 * `type="checkbox"` / `type="search"`, zero emoji/pictographs, zero inline
 * `onclick=`, auto-disabled whenever `Tools -> Draw` mode is `ON`).
 *
 * Three arbitrary global pin-drop workflows:
 *  1. `+ Place Pin on Map` mode: precision center-screen SVG reticle +
 *     compact `Drop Pin Here` / `Cancel` bar.
 *  2. `600 ms` Stationary Touch Long-Press: stationary pointer hold
 *     (`< 10 px` drift over `600 ms`, canceled immediately on camera pan,
 *     multi-touch pinch-zoom, or `Draw` mode) surfaces a floating
 *     `Drop Pin (lat, lon)` pill with 1-tap `Drop Pin` & `Inspect Omni-Probe`.
 *  3. `Lat, Lon / DMS` Coordinate Modal: accepts decimal (`-34.4331, 138.5085`)
 *     and DMS (`34°25'59"S 138°30'31"E`), custom label + category chip buttons,
 *     persists in `olivVault` (`FIELD PINS`), bridges cleanly with stock's
 *     `usePinnedStore` (`__OLIV_PINNED_STORE__`), computes live range & bearing
 *     to any selected craft, and exposes 1-tap `Inspect Omni-Probe` and
 *     `Send to Chronos Studio` actions.
 */

import { createOlivNode } from './domKit.mjs';
import { showOlivHudToast } from './hibernateGuard.mjs';

export const LONG_PRESS_DURATION_MS = 600;
export const LONG_PRESS_MAX_DRIFT_PX = 10;
export const PIN_CATEGORIES = Object.freeze([
  'FIELD',
  'OBSERVATION',
  'HARBOUR',
  'HAZARD',
  'CHRONOS',
]);

const PLACE_PIN_SYMBOL = Symbol.for('oliv.placePinAnywhere.v31');
const STYLE_ID = 'oliv-place-pin-style';
const RETICLE_ID = 'oliv-pin-reticle-overlay';
const PILL_ID = 'oliv-pin-longpress-pill';
const TARGET_DOT_ID = 'oliv-pin-longpress-target';
const MODAL_ID = 'oliv-pin-coord-modal';

const EARTH_RADIUS_KM = 6371.0088;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

const PLACE_PIN_CSS = `
#${RETICLE_ID}[hidden],
#${PILL_ID}[hidden],
#${TARGET_DOT_ID}[hidden],
#${MODAL_ID}[hidden] {
  display: none !important;
  visibility: hidden !important;
  pointer-events: none !important;
}
#${RETICLE_ID} {
  position: fixed;
  inset: 0;
  z-index: 1290;
  pointer-events: none;
  font-family: var(--font-mono, ui-monospace, monospace);
}
#${RETICLE_ID} .opp-crosshair {
  position: fixed;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  width: 44px;
  height: 44px;
  color: #00e5ff;
  filter: drop-shadow(0 0 8px rgba(0, 229, 255, 0.72));
  pointer-events: none;
}
#${RETICLE_ID} .opp-bar {
  position: fixed;
  left: 50%;
  bottom: max(22px, env(safe-area-inset-bottom, 0px) + 14px);
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border-radius: 12px;
  background: rgba(8, 13, 22, 0.94);
  border: 1px solid rgba(0, 229, 255, 0.42);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.68);
  pointer-events: auto;
  max-width: calc(100vw - 24px);
  box-sizing: border-box;
}
#${RETICLE_ID} .opp-coords {
  font-size: 11px;
  color: #e2e8f0;
  letter-spacing: 0.04em;
  white-space: nowrap;
}
#${RETICLE_ID} .opp-btn,
#${PILL_ID} .opp-btn,
#${MODAL_ID} .opp-btn {
  appearance: none;
  border: 1px solid rgba(0, 229, 255, 0.4);
  background: rgba(0, 229, 255, 0.14);
  color: #e0faff;
  border-radius: 8px;
  padding: 6px 10px;
  font: 700 11px/1.2 var(--font-mono, ui-monospace, monospace);
  letter-spacing: 0.05em;
  cursor: pointer;
  white-space: nowrap;
}
#${PILL_ID} .opp-btn {
  padding: 5px 8px;
  font-size: 10.5px;
  flex-shrink: 1;
  min-width: 0;
}
#${RETICLE_ID} .opp-btn--ghost,
#${PILL_ID} .opp-btn--ghost,
#${MODAL_ID} .opp-btn--ghost {
  border-color: rgba(148, 163, 184, 0.34);
  background: rgba(15, 23, 42, 0.72);
  color: #cbd5e1;
}
#${RETICLE_ID} .opp-btn--gold,
#${PILL_ID} .opp-btn--gold,
#${MODAL_ID} .opp-btn--gold {
  border-color: rgba(212, 175, 55, 0.52);
  background: rgba(212, 175, 55, 0.16);
  color: #fde68a;
}
#${PILL_ID} {
  position: fixed;
  z-index: 1310;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 6px 8px;
  border-radius: 10px;
  background: rgba(8, 13, 22, 0.96);
  border: 1px solid rgba(0, 229, 255, 0.45);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.72);
  color: #f1f5f9;
  font: 600 11px/1.25 var(--font-mono, ui-monospace, monospace);
  max-width: calc(100vw - 24px);
  box-sizing: border-box;
}
#${TARGET_DOT_ID} {
  position: fixed;
  z-index: 1309;
  width: 14px;
  height: 14px;
  border-radius: 999px;
  border: 2px solid #00e5ff;
  background: rgba(0, 229, 255, 0.22);
  box-shadow: 0 0 10px rgba(0, 229, 255, 0.85), 0 0 0 1px rgba(8, 13, 22, 0.9);
  transform: translate(-50%, -50%);
  pointer-events: none;
  box-sizing: border-box;
}
#${TARGET_DOT_ID}::after {
  content: '';
  position: absolute;
  left: 50%;
  top: 50%;
  width: 4px;
  height: 4px;
  border-radius: 999px;
  background: #e0faff;
  transform: translate(-50%, -50%);
}
#${MODAL_ID} {
  position: fixed;
  inset: 0;
  z-index: 1410;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: rgba(3, 7, 14, 0.78);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  box-sizing: border-box;
  font-family: var(--font-sans, system-ui, -apple-system, sans-serif);
  color: #e2e8f0;
}
#${MODAL_ID} .opp-card {
  width: min(440px, 100%);
  border-radius: 14px;
  background: #080d16;
  border: 1px solid rgba(0, 229, 255, 0.36);
  box-shadow: 0 22px 54px rgba(0, 0, 0, 0.78);
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  box-sizing: border-box;
}
#${MODAL_ID} .opp-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
#${MODAL_ID} .opp-title {
  margin: 0;
  font: 700 13px/1.2 var(--font-mono, ui-monospace, monospace);
  letter-spacing: 0.08em;
  color: #00e5ff;
  text-transform: uppercase;
}
#${MODAL_ID} .opp-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
#${MODAL_ID} .opp-label {
  font: 600 10px/1.2 var(--font-mono, ui-monospace, monospace);
  letter-spacing: 0.08em;
  color: #94a3b8;
  text-transform: uppercase;
}
#${MODAL_ID} .opp-input {
  width: 100%;
  box-sizing: border-box;
  border-radius: 8px;
  border: 1px solid rgba(148, 163, 184, 0.32);
  background: #0c1422;
  color: #f8fafc;
  padding: 8px 10px;
  font: 500 12px/1.3 var(--font-mono, ui-monospace, monospace);
}
#${MODAL_ID} .opp-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
#${MODAL_ID} .opp-chip {
  appearance: none;
  border: 1px solid rgba(148, 163, 184, 0.3);
  background: rgba(15, 23, 42, 0.75);
  color: #cbd5e1;
  border-radius: 999px;
  padding: 4px 9px;
  font: 700 10px/1.2 var(--font-mono, ui-monospace, monospace);
  letter-spacing: 0.05em;
  cursor: pointer;
}
#${MODAL_ID} .opp-chip[aria-pressed='true'] {
  border-color: #00e5ff;
  background: rgba(0, 229, 255, 0.18);
  color: #e0faff;
}
#${MODAL_ID} .opp-meta {
  font: 500 11px/1.4 var(--font-mono, ui-monospace, monospace);
  color: #94a3b8;
  padding: 8px 10px;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.65);
  border: 1px solid rgba(148, 163, 184, 0.16);
}
#${MODAL_ID} .opp-error {
  font: 600 11px/1.3 var(--font-mono, ui-monospace, monospace);
  color: #fca5a5;
  min-height: 15px;
}
#${MODAL_ID} .opp-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: flex-end;
}
`;

const RETICLE_SVG =
  '<svg viewBox="0 0 44 44" width="44" height="44" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">' +
  '<circle cx="22" cy="22" r="11" stroke-dasharray="3 3"></circle>' +
  '<circle cx="22" cy="22" r="2.2" fill="currentColor"></circle>' +
  '<path d="M22 2v9M22 33v9M2 22h9M33 22h9"></path>' +
  '</svg>';

/**
 * Check whether upstream `Tools -> Draw` mode is currently active so
 * `Place Pin Anywhere` yields cleanly without ever competing with drawing.
 */
export function isDrawModeActive(targetWindow = globalThis) {
  if (!targetWindow) return false;
  if (targetWindow.__OLIV_DRAW_MODE_ACTIVE__ === true) return true;
  const doc = targetWindow.document;
  if (!doc) return false;
  return Boolean(
    doc.body?.classList?.contains('draw-mode') ||
    doc.querySelector?.('[data-draw-active="true"]'),
  );
}

/**
 * Parse decimal (`-34.4331, 138.5085` or `-34.4331 138.5085`) or DMS
 * (`34°25'59"S 138°30'31"E`, `34 25 59.1 S, 138 30 31.2 E`, `S34°25.98' E138°30.52'`)
 * coordinate strings into `{ lat, lon, format }`. Returns `null` if invalid.
 */
export function parseLatLonOrDms(rawInput) {
  const raw = String(rawInput || '').trim();
  if (!raw) return null;

  // 1. Plain signed decimal pair: `-34.4331, 138.5085` or `-34.4331 138.5085`
  const decMatch =
    /^([+-]?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*([+-]?\d{1,3}(?:\.\d+)?)$/.exec(raw);
  if (decMatch) {
    const lat = Number(decMatch[1]);
    const lon = Number(decMatch[2]);
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lon) &&
      lat >= -90 &&
      lat <= 90 &&
      lon >= -180 &&
      lon <= 180
    ) {
      return {
        lat: Math.round(lat * 1e6) / 1e6,
        lon: Math.round(lon * 1e6) / 1e6,
        format: 'decimal',
      };
    }
    return null;
  }

  // 2. Hemisphere-suffixed or prefixed decimal (`34.4331S 138.5085E`)
  const hemiDecMatch =
    /^([NS])?\s*(\d{1,2}(?:\.\d+)?)\s*°?\s*([NS])?\s*[,;\s]+\s*([EW])?\s*(\d{1,3}(?:\.\d+)?)\s*°?\s*([EW])?$/i.exec(
      raw,
    );
  if (
    hemiDecMatch &&
    (hemiDecMatch[1] || hemiDecMatch[3]) &&
    (hemiDecMatch[4] || hemiDecMatch[6])
  ) {
    const latHemi = String(hemiDecMatch[1] || hemiDecMatch[3]).toUpperCase();
    const lonHemi = String(hemiDecMatch[4] || hemiDecMatch[6]).toUpperCase();
    const latMag = Number(hemiDecMatch[2]);
    const lonMag = Number(hemiDecMatch[5]);
    if (latMag <= 90 && lonMag <= 180) {
      const lat = latHemi === 'S' ? -latMag : latMag;
      const lon = lonHemi === 'W' ? -lonMag : lonMag;
      return {
        lat: Math.round(lat * 1e6) / 1e6,
        lon: Math.round(lon * 1e6) / 1e6,
        format: 'decimal-hemi',
      };
    }
    return null;
  }

  // 3. DMS or DDM (`34°25'59"S 138°30'31"E`, `34°25'59.1"S, 138°30'31.2"E`)
  const dmsTokenRe =
    /([NSWE])?\s*(\d{1,3})\s*(?:°|d|\s)\s*(\d{1,2}(?:\.\d+)?)\s*(?:'|′|m|\s)?(?:\s*(\d{1,2}(?:\.\d+)?)\s*(?:"|″|''|s)?)?\s*([NSWE])?/gi;
  const tokens = [];
  let match = dmsTokenRe.exec(raw);
  while (match !== null) {
    const hemi = String(match[1] || match[5] || '').toUpperCase();
    const deg = Number(match[2]);
    const min = Number(match[3]);
    const sec = match[4] !== undefined ? Number(match[4]) : 0;
    if (
      Number.isFinite(deg) &&
      Number.isFinite(min) &&
      Number.isFinite(sec) &&
      min >= 0 &&
      min < 60 &&
      sec >= 0 &&
      sec < 60
    ) {
      const val = deg + min / 60 + sec / 3600;
      tokens.push({ hemi, val });
    }
    match = dmsTokenRe.exec(raw);
  }
  if (tokens.length === 2) {
    let latTok = tokens[0];
    let lonTok = tokens[1];
    if (
      (latTok.hemi === 'E' || latTok.hemi === 'W') &&
      (lonTok.hemi === 'N' || lonTok.hemi === 'S')
    ) {
      const tmp = latTok;
      latTok = lonTok;
      lonTok = tmp;
    }
    const lat = latTok.hemi === 'S' ? -latTok.val : latTok.val;
    const lon = lonTok.hemi === 'W' ? -lonTok.val : lonTok.val;
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lon) &&
      lat >= -90 &&
      lat <= 90 &&
      lon >= -180 &&
      lon <= 180
    ) {
      return {
        lat: Math.round(lat * 1e6) / 1e6,
        lon: Math.round(lon * 1e6) / 1e6,
        format: 'dms',
      };
    }
  }
  return null;
}

/**
 * Compute great-circle distance (km) and initial true bearing (deg 0..360)
 * between two WGS84 coordinates.
 */
export function computeRangeAndBearingKm(lat1, lon1, lat2, lon2) {
  if (
    !Number.isFinite(lat1) ||
    !Number.isFinite(lon1) ||
    !Number.isFinite(lat2) ||
    !Number.isFinite(lon2)
  ) {
    return null;
  }
  const phi1 = lat1 * DEG_TO_RAD;
  const phi2 = lat2 * DEG_TO_RAD;
  const dPhi = (lat2 - lat1) * DEG_TO_RAD;
  const dLam = (lon2 - lon1) * DEG_TO_RAD;
  const sinDPhi = Math.sin(dPhi * 0.5);
  const sinDLam = Math.sin(dLam * 0.5);
  const a =
    sinDPhi * sinDPhi + Math.cos(phi1) * Math.cos(phi2) * sinDLam * sinDLam;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  const distanceKm = Math.round(EARTH_RADIUS_KM * c * 100) / 100;

  const y = Math.sin(dLam) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLam);
  const bearingDeg = Math.round(
    (((Math.atan2(y, x) * RAD_TO_DEG) % 360) + 360) % 360,
  );
  return {
    distanceKm,
    bearingDeg,
    cardinal: formatCompassCardinal(bearingDeg),
  };
}

export function formatCompassCardinal(deg) {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const norm = (((Number(deg) || 0) % 360) + 360) % 360;
  return dirs[Math.round(norm / 45) % 8];
}

function readSelectedCraftTelemetry(targetWindow) {
  const air = targetWindow.__OLIV_GET_SELECTED_AIRCRAFT_STATE__?.();
  if (air && Number.isFinite(air.lat) && Number.isFinite(air.lon)) {
    return {
      kind: 'aircraft',
      // i18n-ignore: O.L.I.V. fallback craft label
      label: air.callsign || air.registration || air.icao24 || 'Aircraft',
      lat: air.lat,
      lon: air.lon,
    };
  }
  const ves = targetWindow.__OLIV_GET_SELECTED_VESSEL_STATE__?.();
  if (ves && Number.isFinite(ves.lat) && Number.isFinite(ves.lon)) {
    return {
      kind: 'vessel',
      // i18n-ignore: O.L.I.V. fallback vessel label
      label: ves.name || ves.mmsi || 'Vessel',
      lat: ves.lat,
      lon: ves.lon,
    };
  }
  return null;
}

/**
 * Install 3-Way Native-Integrated `Place Pin Anywhere`.
 */
export function installPlacePinAnywhere(
  targetWindow = globalThis,
  options = {},
) {
  if (!targetWindow) return null;
  if (targetWindow[PLACE_PIN_SYMBOL] && !options.forceReinstall) {
    return targetWindow[PLACE_PIN_SYMBOL];
  }

  const doc = targetWindow.document;
  if (!doc || !doc.body) return null;
  const vault = options.vault || targetWindow.olivVault || null;

  if (!doc.getElementById(STYLE_ID)) {
    const style = doc.createElement('style');
    style.id = STYLE_ID;
    style.textContent = PLACE_PIN_CSS;
    doc.head?.appendChild(style);
  }

  // 1. Reticle overlay (closed/hidden at boot -> 0x0 footprint)
  let reticleRoot = doc.getElementById(RETICLE_ID);
  if (!reticleRoot) {
    reticleRoot = createOlivNode(doc, 'div', {
      id: RETICLE_ID,
      role: 'region',
      'aria-label': 'Place Pin on Map', // i18n-ignore: O.L.I.V. pin reticle
    });
    reticleRoot.hidden = true;
    const crosshair = createOlivNode(doc, 'div', {
      className: 'opp-crosshair',
      'aria-hidden': 'true',
    });
    crosshair.innerHTML = RETICLE_SVG;
    const bar = createOlivNode(doc, 'div', { className: 'opp-bar' });
    const coordsSpan = createOlivNode(doc, 'span', {
      className: 'opp-coords',
      'data-role': 'reticle-coords',
      textContent: 'AIM CENTER TO DROP PIN', // i18n-ignore: O.L.I.V. pin reticle
    });
    const dropBtn = createOlivNode(doc, 'button', {
      type: 'button',
      className: 'opp-btn',
      'data-action': 'drop-reticle-pin',
      textContent: 'Drop Pin Here', // i18n-ignore: O.L.I.V. pin reticle
    });
    const cancelBtn = createOlivNode(doc, 'button', {
      type: 'button',
      className: 'opp-btn opp-btn--ghost',
      'data-action': 'cancel-reticle',
      textContent: 'Cancel', // i18n-ignore: O.L.I.V. pin reticle
    });
    bar.append(coordsSpan, dropBtn, cancelBtn);
    reticleRoot.append(crosshair, bar);
    doc.body.appendChild(reticleRoot);
  }

  // 2. Stationary 600ms long-press floating pill (hidden at boot -> 0x0)
  let pillRoot = doc.getElementById(PILL_ID);
  if (!pillRoot) {
    pillRoot = createOlivNode(doc, 'div', {
      id: PILL_ID,
      role: 'dialog',
      'aria-label': 'Drop Pin Quick Action', // i18n-ignore: O.L.I.V. long-press pill
    });
    pillRoot.hidden = true;
    const pillDropBtn = createOlivNode(doc, 'button', {
      type: 'button',
      className: 'opp-btn',
      'data-action': 'pill-drop',
      textContent: 'Drop Pin', // i18n-ignore: O.L.I.V. long-press pill
    });
    const pillProbeBtn = createOlivNode(doc, 'button', {
      type: 'button',
      className: 'opp-btn opp-btn--gold',
      'data-action': 'pill-probe',
      textContent: 'Omni-Probe', // i18n-ignore: O.L.I.V. long-press pill
    });
    const pillCloseBtn = createOlivNode(doc, 'button', {
      type: 'button',
      className: 'opp-btn opp-btn--ghost',
      'data-action': 'pill-close',
      'aria-label': 'Dismiss pin pill', // i18n-ignore: O.L.I.V. long-press pill
      textContent: 'X', // i18n-ignore: O.L.I.V. close label
    });
    pillRoot.append(pillDropBtn, pillProbeBtn, pillCloseBtn);
    doc.body.appendChild(pillRoot);
  }

  let targetDot = doc.getElementById(TARGET_DOT_ID);
  if (!targetDot) {
    targetDot = createOlivNode(doc, 'div', {
      id: TARGET_DOT_ID,
      'aria-hidden': 'true',
    });
    targetDot.hidden = true;
    doc.body.appendChild(targetDot);
  }

  // 3. Lat, Lon / DMS Coordinate Modal (hidden at boot -> 0x0)
  let modalRoot = doc.getElementById(MODAL_ID);
  if (!modalRoot) {
    modalRoot = createOlivNode(doc, 'div', {
      id: MODAL_ID,
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': 'Place Pin Coordinates', // i18n-ignore: O.L.I.V. coord modal
    });
    modalRoot.hidden = true;
    const card = createOlivNode(doc, 'div', { className: 'opp-card' });
    const head = createOlivNode(doc, 'div', { className: 'opp-head' });
    const title = createOlivNode(doc, 'h3', {
      className: 'opp-title',
      textContent: 'PLACE PIN ANYWHERE · LAT, LON / DMS', // i18n-ignore: O.L.I.V. coord modal
    });
    const closeBtn = createOlivNode(doc, 'button', {
      type: 'button',
      className: 'opp-btn opp-btn--ghost',
      'data-action': 'close-modal',
      'aria-label': 'Close coordinate modal', // i18n-ignore: O.L.I.V. coord modal
      textContent: 'Close', // i18n-ignore: O.L.I.V. coord modal
    });
    head.append(title, closeBtn);

    const coordField = createOlivNode(doc, 'div', { className: 'opp-field' });
    const coordLbl = createOlivNode(doc, 'label', {
      className: 'opp-label',
      for: 'oliv-pin-coord-input',
      textContent: 'COORDINATES (DECIMAL OR DMS)', // i18n-ignore: O.L.I.V. coord modal
    });
    const coordInput = createOlivNode(doc, 'input', {
      id: 'oliv-pin-coord-input',
      type: 'text',
      className: 'opp-input',
      placeholder: '-34.4331, 138.5085  or  34°25\'59"S 138°30\'31"E', // i18n-ignore: O.L.I.V. coord example
    });
    coordField.append(coordLbl, coordInput);

    const nameField = createOlivNode(doc, 'div', { className: 'opp-field' });
    const nameLbl = createOlivNode(doc, 'label', {
      className: 'opp-label',
      for: 'oliv-pin-label-input',
      textContent: 'PIN LABEL', // i18n-ignore: O.L.I.V. coord modal
    });
    const nameInput = createOlivNode(doc, 'input', {
      id: 'oliv-pin-label-input',
      type: 'text',
      className: 'opp-input',
      placeholder: 'Mallala Station / Target Node', // i18n-ignore: O.L.I.V. pin placeholder
    });
    nameField.append(nameLbl, nameInput);

    const catField = createOlivNode(doc, 'div', { className: 'opp-field' });
    const catLbl = createOlivNode(doc, 'span', {
      className: 'opp-label',
      textContent: 'CATEGORY', // i18n-ignore: O.L.I.V. coord modal
    });
    const chipsWrap = createOlivNode(doc, 'div', { className: 'opp-chips' });
    for (let i = 0; i < PIN_CATEGORIES.length; i += 1) {
      const cat = PIN_CATEGORIES[i];
      const chip = createOlivNode(doc, 'button', {
        type: 'button',
        className: 'opp-chip',
        'data-category': cat,
        'aria-pressed': i === 0 ? 'true' : 'false',
        textContent: cat, // i18n-ignore: O.L.I.V. pin category
      });
      chipsWrap.appendChild(chip);
    }
    catField.append(catLbl, chipsWrap);

    const metaBox = createOlivNode(doc, 'div', {
      className: 'opp-meta',
      'data-role': 'craft-bearing',
      textContent:
        'No craft selected — live range & bearing activates when an aircraft or vessel is tracked.', // i18n-ignore: O.L.I.V. coord modal
    });
    const errBox = createOlivNode(doc, 'div', {
      className: 'opp-error',
      'data-role': 'coord-error',
    });

    const actions = createOlivNode(doc, 'div', { className: 'opp-actions' });
    const probeBtn = createOlivNode(doc, 'button', {
      type: 'button',
      className: 'opp-btn opp-btn--gold',
      'data-action': 'modal-probe',
      textContent: 'Inspect Omni-Probe', // i18n-ignore: O.L.I.V. coord modal
    });
    const chronosBtn = createOlivNode(doc, 'button', {
      type: 'button',
      className: 'opp-btn opp-btn--ghost',
      'data-action': 'modal-chronos',
      textContent: 'Send to Chronos Studio', // i18n-ignore: O.L.I.V. coord modal
    });
    const saveBtn = createOlivNode(doc, 'button', {
      type: 'button',
      className: 'opp-btn',
      'data-action': 'modal-save',
      textContent: 'Save Field Pin', // i18n-ignore: O.L.I.V. coord modal
    });
    actions.append(probeBtn, chronosBtn, saveBtn);
    card.append(
      head,
      coordField,
      nameField,
      catField,
      metaBox,
      errBox,
      actions,
    );
    modalRoot.appendChild(card);
    doc.body.appendChild(modalRoot);
  }

  let reticleActive = false;
  let selectedCategory = PIN_CATEGORIES[0];
  let longPressTimer = null;
  let longPressCoord = null;
  let pointerStart = null;
  const activePointers = new Set();
  let reticleRaf = 0;

  const setSelectedCategory = (cat) => {
    const normalized = PIN_CATEGORIES.includes(cat) ? cat : PIN_CATEGORIES[0];
    selectedCategory = normalized;
    const chips = modalRoot.querySelectorAll('.opp-chip');
    for (const chip of chips) {
      chip.setAttribute(
        'aria-pressed',
        chip.getAttribute('data-category') === normalized ? 'true' : 'false',
      );
    }
  };

  const updateModalRangeBearing = (parsed) => {
    const metaBox = modalRoot.querySelector('[data-role="craft-bearing"]');
    if (!metaBox) return;
    const craft = readSelectedCraftTelemetry(targetWindow);
    if (!craft || !parsed) {
      metaBox.textContent =
        'No craft selected — live range & bearing activates when an aircraft or vessel is tracked.'; // i18n-ignore: O.L.I.V. coord modal
      return;
    }
    const rb = computeRangeAndBearingKm(
      parsed.lat,
      parsed.lon,
      craft.lat,
      craft.lon,
    );
    if (!rb) return;
    metaBox.textContent = `Selected ${craft.label}: ${rb.distanceKm.toFixed(1)} km · BRG ${rb.bearingDeg}° (${rb.cardinal})`; // i18n-ignore: O.L.I.V. coord modal
  };

  const pickCenterGlobeLatLon = () => {
    const w = targetWindow.innerWidth || 1280;
    const h = targetWindow.innerHeight || 720;
    const picked = targetWindow.__olivRenderBridge?.pickScreenLatLon?.(
      w * 0.5,
      h * 0.5,
    );
    if (picked && Number.isFinite(picked.lat) && Number.isFinite(picked.lon)) {
      return picked;
    }
    const camPose = targetWindow.__olivRenderBridge?.getCameraPosition?.();
    if (
      camPose &&
      Number.isFinite(camPose.lat) &&
      Number.isFinite(camPose.lon)
    ) {
      return { lat: camPose.lat, lon: camPose.lon, heightM: 0 };
    }
    return null;
  };

  const syncReticleCoords = () => {
    reticleRaf = 0;
    if (!reticleActive) return;
    if (isDrawModeActive(targetWindow)) {
      exitReticleMode();
      return;
    }
    const span = reticleRoot.querySelector('[data-role="reticle-coords"]');
    const p = pickCenterGlobeLatLon();
    if (span) {
      // i18n-ignore: O.L.I.V. pin reticle
      span.textContent = p
        ? `${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}`
        : 'AIM CENTER ON GLOBE';
    }
  };

  const hideLongPressPill = () => {
    pillRoot.hidden = true;
    targetDot.hidden = true;
    longPressCoord = null;
  };

  const cancelLongPressTimer = () => {
    if (longPressTimer) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
    pointerStart = null;
  };

  const persistPin = async ({
    lat,
    lon,
    label = '',
    category = selectedCategory,
  }) => {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    const cleanLat = Math.round(lat * 1e6) / 1e6;
    const cleanLon = Math.round(lon * 1e6) / 1e6;
    const cleanCat = PIN_CATEGORIES.includes(category)
      ? category
      : PIN_CATEGORIES[0];
    const cleanLabel =
      String(label || '').trim() ||
      `Pin ${cleanLat.toFixed(4)}, ${cleanLon.toFixed(4)}`;
    const id = `pin-${Date.now()}-${Math.floor(Math.random() * 1e4)}`;
    const pinRecord = {
      id,
      name: cleanLabel,
      label: cleanLabel,
      category: cleanCat,
      lat: cleanLat,
      lon: cleanLon,
      altitudeM: 0,
      createdAt: new Date().toISOString(),
      source: 'place_pin_anywhere',
    };

    // 1. Persist in O.L.I.V. sovereign vault (`FIELD PINS` -> `waypoints` store)
    if (vault) {
      try {
        if (typeof vault.put === 'function') {
          await vault.put('waypoints', pinRecord);
        } else if (typeof vault.saveWaypoint === 'function') {
          await vault.saveWaypoint(pinRecord);
        }
      } catch {
        /* non-fatal in ephemeral contexts */
      }
    }
    // 2. Render pin marker on 3D globe via render bridge & refresh Field Pins Manager
    try {
      if (typeof targetWindow.olivPinsManager?.refresh === 'function') {
        await targetWindow.olivPinsManager.refresh();
      } else {
        const existing = (typeof vault?.getAll === 'function'
          ? await vault.getAll('waypoints')
          : await vault?.listWaypoints?.()) || [pinRecord];
        targetWindow.__olivRenderBridge?.syncVaultWaypoints?.(existing);
      }
    } catch {
      /* ignore if bridge not ready */
    }
    // 3. Bridge cleanly into stock `usePinnedStore` (`Pins` tab)
    try {
      const pinnedStore = targetWindow.__OLIV_PINNED_STORE__;
      if (pinnedStore && typeof pinnedStore.pin === 'function') {
        pinnedStore.pin({
          key: `oliv-pin:${id}`,
          title: cleanLabel,
          subtitle: `${cleanCat} · ${cleanLat.toFixed(4)}, ${cleanLon.toFixed(4)}`,
          layerId: 'oliv-field-pins',
          latitude: cleanLat,
          longitude: cleanLon,
          lat: cleanLat,
          lon: cleanLon,
        });
      }
    } catch {
      /* non-fatal if pinned store schema differs */
    }

    if (typeof targetWindow.CustomEvent === 'function') {
      targetWindow.dispatchEvent?.(
        new targetWindow.CustomEvent('oliv:field-pin-added', {
          detail: pinRecord,
        }),
      );
    }
    showOlivHudToast?.(doc, `FIELD PIN SAVED: ${cleanLabel}`, {
      durationMs: 2400,
      tone: 'cyan',
    });
    return pinRecord;
  };

  const enterReticleMode = () => {
    if (isDrawModeActive(targetWindow)) {
      showOlivHudToast?.(doc, 'DISABLE DRAW MODE TO PLACE FIELD PINS', {
        durationMs: 2200,
        tone: 'gold',
      });
      return false;
    }
    hideLongPressPill();
    closeCoordModal();
    reticleActive = true;
    targetWindow.__OLIV_PIN_RETICLE_ACTIVE__ = true;
    reticleRoot.hidden = false;
    syncReticleCoords();
    return true;
  };

  const exitReticleMode = () => {
    reticleActive = false;
    targetWindow.__OLIV_PIN_RETICLE_ACTIVE__ = false;
    reticleRoot.hidden = true;
    if (reticleRaf && typeof targetWindow.cancelAnimationFrame === 'function') {
      targetWindow.cancelAnimationFrame(reticleRaf);
      reticleRaf = 0;
    }
  };

  const openCoordModal = ({ lat = null, lon = null, label = '' } = {}) => {
    if (isDrawModeActive(targetWindow)) return false;
    exitReticleMode();
    hideLongPressPill();
    const coordInput = doc.getElementById('oliv-pin-coord-input');
    const nameInput = doc.getElementById('oliv-pin-label-input');
    const errBox = modalRoot.querySelector('[data-role="coord-error"]');
    if (errBox) errBox.textContent = '';
    if (coordInput) {
      coordInput.value =
        Number.isFinite(lat) && Number.isFinite(lon)
          ? `${lat.toFixed(5)}, ${lon.toFixed(5)}`
          : '';
    }
    if (nameInput) {
      nameInput.value = String(label || '');
    }
    setSelectedCategory(PIN_CATEGORIES[0]);
    updateModalRangeBearing(
      Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null,
    );
    modalRoot.hidden = false;
    coordInput?.focus?.();
    return true;
  };

  const closeCoordModal = () => {
    modalRoot.hidden = true;
  };

  const showLongPressPill = (clientX, clientY, coord) => {
    if (!coord || isDrawModeActive(targetWindow) || reticleActive) return;
    longPressCoord = {
      lat: Math.round(coord.lat * 1e6) / 1e6,
      lon: Math.round(coord.lon * 1e6) / 1e6,
    };
    const dropBtn = pillRoot.querySelector('[data-action="pill-drop"]');
    if (dropBtn) {
      dropBtn.textContent = `Drop Pin (${longPressCoord.lat.toFixed(3)}, ${longPressCoord.lon.toFixed(3)})`; // i18n-ignore: O.L.I.V. long-press pill
    }

    const vw =
      doc.documentElement?.clientWidth || targetWindow.innerWidth || 390;
    const vh =
      doc.documentElement?.clientHeight || targetWindow.innerHeight || 844;

    // 1. Render lightweight 14 px cyan target ring at the exact long-press touch point
    const dotX = Math.max(7, Math.min(vw - 7, Math.round(clientX)));
    const dotY = Math.max(7, Math.min(vh - 7, Math.round(clientY)));
    targetDot.style.left = `${dotX}px`;
    targetDot.style.top = `${dotY}px`;
    targetDot.hidden = false;

    // 2. Make bar visible FIRST so getBoundingClientRect() measures real laid-out width/height
    pillRoot.style.left = '12px';
    pillRoot.style.top = '112px';
    pillRoot.hidden = false;
    const rect = pillRoot.getBoundingClientRect?.() || {
      width: 340,
      height: 40,
    };
    const barW = Math.ceil(rect.width) || 340;
    const barH = Math.ceil(rect.height) || 40;

    // 3. Center around touch X & clamp strictly inside [12, vw - barW - 12]
    const maxLeft = Math.max(12, vw - barW - 12);
    const left = Math.min(
      Math.max(12, Math.round(clientX - barW / 2)),
      maxLeft,
    );

    // 4. Position above finger (flipping below when clientY < 170 near Search/Ask bar)
    //    and clamp inside [112, vh - barH - 96] clear of top HUD & bottom LIVE/4-tab bar
    const rawTop = clientY < 170 ? clientY + 22 : clientY - barH - 18;
    const maxTop = Math.max(112, vh - barH - 96);
    const top = Math.min(Math.max(112, Math.round(rawTop)), maxTop);

    pillRoot.style.left = `${left}px`;
    pillRoot.style.top = `${top}px`;
  };

  const isMapCanvasTarget = (target) => {
    if (!target) return false;
    if (
      reticleRoot.contains(target) ||
      pillRoot.contains(target) ||
      modalRoot.contains(target)
    ) {
      return false;
    }
    return (
      target.tagName === 'CANVAS' ||
      Boolean(target.closest?.('#cesiumContainer, .cesium-widget'))
    );
  };

  const onPointerDown = (ev) => {
    if (ev.button !== undefined && ev.button !== 0) return;
    activePointers.add(ev.pointerId ?? 1);
    // Cancel immediately on multi-touch pinch-zoom or Draw mode or reticle mode
    if (
      activePointers.size > 1 ||
      isDrawModeActive(targetWindow) ||
      reticleActive ||
      !isMapCanvasTarget(ev.target)
    ) {
      cancelLongPressTimer();
      return;
    }
    hideLongPressPill();
    const startX = Number(ev.clientX);
    const startY = Number(ev.clientY);
    pointerStart = { x: startX, y: startY, pointerId: ev.pointerId ?? 1 };
    longPressTimer = setTimeout(() => {
      longPressTimer = null;
      if (
        !pointerStart ||
        activePointers.size !== 1 ||
        isDrawModeActive(targetWindow) ||
        reticleActive
      ) {
        return;
      }
      const picked = targetWindow.__olivRenderBridge?.pickScreenLatLon?.(
        pointerStart.x,
        pointerStart.y,
      );
      if (
        picked &&
        Number.isFinite(picked.lat) &&
        Number.isFinite(picked.lon)
      ) {
        showLongPressPill(pointerStart.x, pointerStart.y, picked);
      }
    }, LONG_PRESS_DURATION_MS);
    longPressTimer?.unref?.();
  };

  const onPointerMove = (ev) => {
    if (
      reticleActive &&
      !reticleRaf &&
      typeof targetWindow.requestAnimationFrame === 'function'
    ) {
      reticleRaf = targetWindow.requestAnimationFrame(syncReticleCoords);
    }
    if (!pointerStart) return;
    const dx = Number(ev.clientX) - pointerStart.x;
    const dy = Number(ev.clientY) - pointerStart.y;
    if (Math.hypot(dx, dy) >= LONG_PRESS_MAX_DRIFT_PX) {
      cancelLongPressTimer();
    }
  };

  const onPointerUpOrCancel = (ev) => {
    activePointers.delete(ev.pointerId ?? 1);
    cancelLongPressTimer();
  };

  const onWheel = () => {
    cancelLongPressTimer();
    if (reticleActive) syncReticleCoords();
  };

  const onReticleClick = async (ev) => {
    const action = ev.target
      ?.closest?.('[data-action]')
      ?.getAttribute('data-action');
    if (action === 'cancel-reticle') {
      exitReticleMode();
      return;
    }
    if (action === 'drop-reticle-pin') {
      const p = pickCenterGlobeLatLon();
      if (!p) {
        showOlivHudToast?.(doc, 'AIM RETICLE OVER GLOBE SURFACE', {
          durationMs: 2200,
          tone: 'gold',
        });
        return;
      }
      exitReticleMode();
      openCoordModal({ lat: p.lat, lon: p.lon });
    }
  };

  const onPillClick = async (ev) => {
    const action = ev.target
      ?.closest?.('[data-action]')
      ?.getAttribute('data-action');
    if (!action) return;
    const coord = longPressCoord ? { ...longPressCoord } : null;
    hideLongPressPill();
    if (action === 'pill-close' || !coord) return;
    if (action === 'pill-drop') {
      openCoordModal({ lat: coord.lat, lon: coord.lon });
      return;
    }
    if (action === 'pill-probe') {
      targetWindow.olivOmniProbe?.inspect?.(coord.lat, coord.lon, {
        // i18n-ignore: O.L.I.V. long-press probe label
        label: `Probe ${coord.lat.toFixed(4)}, ${coord.lon.toFixed(4)}`,
      });
    }
  };

  const readModalParsed = () => {
    const coordInput = doc.getElementById('oliv-pin-coord-input');
    const errBox = modalRoot.querySelector('[data-role="coord-error"]');
    const parsed = parseLatLonOrDms(coordInput?.value || '');
    if (!parsed) {
      if (errBox) {
        errBox.textContent =
          // i18n-ignore: O.L.I.V. coord modal
          'Enter valid decimal (-34.4331, 138.5085) or DMS (34°25′59″S 138°30′31″E).';
      }
      return null;
    }
    if (errBox) errBox.textContent = '';
    return parsed;
  };

  const onModalInput = () => {
    const coordInput = doc.getElementById('oliv-pin-coord-input');
    const parsed = parseLatLonOrDms(coordInput?.value || '');
    updateModalRangeBearing(parsed);
  };

  const onModalClick = async (ev) => {
    if (ev.target === modalRoot) {
      closeCoordModal();
      return;
    }
    const chip = ev.target?.closest?.('[data-category]');
    if (chip) {
      setSelectedCategory(chip.getAttribute('data-category'));
      return;
    }
    const action = ev.target
      ?.closest?.('[data-action]')
      ?.getAttribute('data-action');
    if (!action) return;
    if (action === 'close-modal') {
      closeCoordModal();
      return;
    }
    const parsed = readModalParsed();
    if (!parsed) return;
    const nameInput = doc.getElementById('oliv-pin-label-input');
    const label = String(nameInput?.value || '').trim();
    if (action === 'modal-save') {
      await persistPin({
        lat: parsed.lat,
        lon: parsed.lon,
        label,
        category: selectedCategory,
      });
      closeCoordModal();
      return;
    }
    const fallbackPinLabel = `Pin ${parsed.lat.toFixed(4)}, ${parsed.lon.toFixed(4)}`; // i18n-ignore: O.L.I.V. modal pin label
    if (action === 'modal-probe') {
      closeCoordModal();
      targetWindow.olivOmniProbe?.inspect?.(parsed.lat, parsed.lon, {
        label: label || fallbackPinLabel,
      });
      return;
    }
    if (action === 'modal-chronos') {
      const payload = {
        lat: parsed.lat,
        lon: parsed.lon,
        label: label || fallbackPinLabel,
        source: 'place_pin_modal',
      };
      closeCoordModal();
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
    }
  };

  const onKeyDown = (ev) => {
    if (ev.key !== 'Escape') return;
    if (reticleActive) exitReticleMode();
    if (!pillRoot.hidden) hideLongPressPill();
    if (!modalRoot.hidden) closeCoordModal();
  };

  doc.addEventListener('pointerdown', onPointerDown, true);
  doc.addEventListener('pointermove', onPointerMove, true);
  doc.addEventListener('pointerup', onPointerUpOrCancel, true);
  doc.addEventListener('pointercancel', onPointerUpOrCancel, true);
  doc.addEventListener('wheel', onWheel, { passive: true });
  doc.addEventListener('keydown', onKeyDown);
  reticleRoot.addEventListener('click', onReticleClick);
  pillRoot.addEventListener('click', onPillClick);
  modalRoot.addEventListener('click', onModalClick);
  modalRoot.addEventListener('input', onModalInput);

  const api = {
    enterReticleMode,
    exitReticleMode,
    openCoordModal,
    closeCoordModal,
    hideLongPressPill,
    persistPin,
    triggerLongPressAt(clientX, clientY, coordOverride = null) {
      if (isDrawModeActive(targetWindow) || reticleActive) return false;
      const coord =
        coordOverride ||
        targetWindow.__olivRenderBridge?.pickScreenLatLon?.(clientX, clientY);
      if (
        !coord ||
        !Number.isFinite(coord.lat) ||
        !Number.isFinite(coord.lon)
      ) {
        return false;
      }
      showLongPressPill(clientX, clientY, coord);
      return true;
    },
    isReticleActive: () => reticleActive,
    isModalOpen: () => !modalRoot.hidden,
    isPillOpen: () => !pillRoot.hidden,
    disconnect() {
      cancelLongPressTimer();
      exitReticleMode();
      hideLongPressPill();
      closeCoordModal();
      doc.removeEventListener('pointerdown', onPointerDown, true);
      doc.removeEventListener('pointermove', onPointerMove, true);
      doc.removeEventListener('pointerup', onPointerUpOrCancel, true);
      doc.removeEventListener('pointercancel', onPointerUpOrCancel, true);
      doc.removeEventListener('wheel', onWheel);
      doc.removeEventListener('keydown', onKeyDown);
      reticleRoot.removeEventListener('click', onReticleClick);
      pillRoot.removeEventListener('click', onPillClick);
      modalRoot.removeEventListener('click', onModalClick);
      modalRoot.removeEventListener('input', onModalInput);
      reticleRoot.remove();
      pillRoot.remove();
      targetDot.remove();
      modalRoot.remove();
      delete targetWindow[PLACE_PIN_SYMBOL];
      if (targetWindow.olivPlacePin === api) {
        delete targetWindow.olivPlacePin;
      }
    },
  };

  targetWindow[PLACE_PIN_SYMBOL] = api;
  targetWindow.olivPlacePin = api;
  return api;
}
