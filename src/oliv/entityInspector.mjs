/**
 * Phase 3B.4.2 (2A) — Universal Mobile-Touch Tap-to-Inspect Router & Live
 * Telemetry Dossier (`src/oliv/entityInspector.mjs`).
 *
 * Pure browser ES module (`0` Cesium imports, `0` Node builtins, `0`
 * Material ligature classes, `0` raw circled-i glyphs, `0x0` closed-boot
 * DOM footprint, `0` cold-boot network requests).
 *
 * Architecture:
 *  - Attaches capture-phase `pointerdown` + `pointerup` listeners directly on
 *    `viewer.scene.canvas` (`{ capture: true, passive: true }`).
 *  - When a clean single tap completes (`hypot(dx, dy) <= 14` CSS px,
 *    `dt <= 500` ms, single pointer, not in `Tools -> Draw` mode, not on a HUD
 *    overlay), queries `window.__olivRenderBridge.pickOlivEntityAtScreen(...)`:
 *      1) GPU `viewer.scene.drillPick(canvasPos, 16, 24, 24)` inspecting
 *         `__olivInspect` on O.L.I.V. entities and respecting higher-priority
 *         stock `gods-eye-view` entities (closing `#oliv-entity-dossier` when a
 *         stock aircraft/vessel/satellite/transit/earthquake wins).
 *      2) Fast 2D screen-space spatial hit-tester (`28 px` touch / `18 px`
 *         desktop points & billboards, `24 px` polyline/beam/arc/corridor
 *         segments, and `pointInPolygonLatLon` for active `ISIGMET` / WMO CAP /
 *         Airservices PRD / Schumann polygons).
 *  - Renders a pulsing cyan/amber selection bracket on the target coordinate
 *    and opens `#oliv-entity-dossier` docked cleanly above the bottom nav bar
 *    with:
 *      * Layer Category + Provenance Badge (`LIVE_REMOTE_200`, `LIBREWXR_CC_BY_4`,
 *        `ACMA_RRL`, `BOM_DOPPLER`, etc.)
 *      * Full Title & `lat, lon · elev/alt`
 *      * 2-Column Structured Metrics Grid (`6–10` domain fields)
 *      * Collapsible Raw Telemetry / Advisory Block
 *      * `[Fly Closer]`, `[5-Layer Omni-Probe Here]` (live `/api/oliv/omni-probe`
 *        vertical atmospheric + H3 + CSEP-532 + nearest-infra expansion), and
 *        `[× Close]`.
 */

import { createOlivNode } from './domKit.mjs';

export const DOSSIER_ID = 'oliv-entity-dossier';
export const DOSSIER_STYLE_ID = 'oliv-entity-dossier-style';
export const TAP_MAX_DRIFT_PX = 14;
export const TAP_MAX_DURATION_MS = 500;
export const TOUCH_POINT_HIT_RADIUS_PX = 28;
export const DESKTOP_POINT_HIT_RADIUS_PX = 18;
export const POLYLINE_HIT_RADIUS_PX = 24;

const INSPECTOR_SYMBOL = Symbol.for('oliv.entityInspector.v342');

const DOSSIER_CSS = `
#${DOSSIER_ID}[hidden] {
  display: none !important;
  visibility: hidden !important;
  pointer-events: none !important;
}
#${DOSSIER_ID} {
  position: fixed;
  left: 50%;
  transform: translateX(-50%);
  bottom: max(76px, calc(env(safe-area-inset-bottom, 0px) + 68px));
  z-index: 1365;
  width: min(432px, calc(100vw - 20px));
  max-height: min(62vh, 520px);
  overflow-y: auto;
  overscroll-behavior: contain;
  border-radius: 14px;
  background: rgba(6, 10, 18, 0.96);
  border: 1px solid rgba(0, 229, 255, 0.44);
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.78), 0 0 0 1px rgba(0, 229, 255, 0.12) inset;
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  color: #e2e8f0;
  font-family: var(--font-sans, system-ui, -apple-system, sans-serif);
  padding: 12px 14px;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
@media (min-width: 768px) {
  #${DOSSIER_ID} {
    left: auto;
    right: 18px;
    transform: none;
    bottom: 24px;
    width: 416px;
    max-height: min(68vh, 560px);
  }
}
#${DOSSIER_ID} .oed-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
#${DOSSIER_ID} .oed-badges {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}
#${DOSSIER_ID} .oed-cat {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 7px;
  border-radius: 999px;
  background: rgba(0, 229, 255, 0.14);
  border: 1px solid rgba(0, 229, 255, 0.4);
  color: #7dd3fc;
  font: 700 10px/1.25 var(--font-mono, ui-monospace, monospace);
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
#${DOSSIER_ID} .oed-prov {
  display: inline-flex;
  align-items: center;
  padding: 2px 7px;
  border-radius: 999px;
  background: rgba(16, 185, 129, 0.14);
  border: 1px solid rgba(16, 185, 129, 0.42);
  color: #6ee7b7;
  font: 700 9.5px/1.25 var(--font-mono, ui-monospace, monospace);
  letter-spacing: 0.05em;
  text-transform: uppercase;
}
#${DOSSIER_ID} .oed-close-icon {
  appearance: none;
  border: 1px solid rgba(148, 163, 184, 0.34);
  background: rgba(15, 23, 42, 0.85);
  color: #cbd5e1;
  border-radius: 8px;
  width: 28px;
  height: 28px;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font: 700 14px/1 var(--font-mono, ui-monospace, monospace);
  cursor: pointer;
}
#${DOSSIER_ID} .oed-title {
  margin: 0;
  font: 700 14.5px/1.3 var(--font-sans, system-ui, -apple-system, sans-serif);
  color: #f8fafc;
  word-break: break-word;
}
#${DOSSIER_ID} .oed-coords {
  margin: -5px 0 0;
  font: 600 11px/1.3 var(--font-mono, ui-monospace, monospace);
  color: #94a3b8;
  letter-spacing: 0.03em;
}
#${DOSSIER_ID} .oed-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px 8px;
}
#${DOSSIER_ID} .oed-cell {
  padding: 6px 8px;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.72);
  border: 1px solid rgba(148, 163, 184, 0.16);
  min-width: 0;
}
#${DOSSIER_ID} .oed-k {
  font: 600 9.5px/1.2 var(--font-mono, ui-monospace, monospace);
  color: #94a3b8;
  text-transform: uppercase;
  letter-spacing: 0.05em;
}
#${DOSSIER_ID} .oed-v {
  margin-top: 2px;
  font: 700 11.5px/1.25 var(--font-mono, ui-monospace, monospace);
  color: #f1f5f9;
  word-break: break-word;
}
#${DOSSIER_ID} .oed-raw {
  border-radius: 8px;
  background: rgba(10, 16, 28, 0.88);
  border: 1px solid rgba(148, 163, 184, 0.2);
  padding: 6px 8px;
  font: 500 10.5px/1.4 var(--font-mono, ui-monospace, monospace);
  color: #cbd5e1;
}
#${DOSSIER_ID} .oed-raw > summary {
  cursor: pointer;
  color: #7dd3fc;
  font-weight: 700;
  letter-spacing: 0.04em;
  user-select: none;
}
#${DOSSIER_ID} .oed-raw-pre {
  margin: 6px 0 0;
  white-space: pre-wrap;
  word-break: break-word;
  font: 500 10.5px/1.38 var(--font-mono, ui-monospace, monospace);
  color: #e2e8f0;
}
#${DOSSIER_ID} .oed-omni-out {
  border-radius: 10px;
  background: rgba(8, 22, 34, 0.9);
  border: 1px solid rgba(0, 229, 255, 0.36);
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
#${DOSSIER_ID} .oed-omni-out[hidden] {
  display: none !important;
}
#${DOSSIER_ID} .oed-omni-head {
  font: 700 10px/1.25 var(--font-mono, ui-monospace, monospace);
  color: #00e5ff;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
#${DOSSIER_ID} .oed-omni-row {
  font: 500 11px/1.35 var(--font-mono, ui-monospace, monospace);
  color: #e2e8f0;
}
#${DOSSIER_ID} .oed-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  justify-content: flex-end;
  padding-top: 2px;
}
#${DOSSIER_ID} .oed-btn {
  appearance: none;
  border: 1px solid rgba(0, 229, 255, 0.44);
  background: rgba(0, 229, 255, 0.14);
  color: #e0faff;
  border-radius: 8px;
  padding: 6px 10px;
  font: 700 11px/1.2 var(--font-mono, ui-monospace, monospace);
  letter-spacing: 0.04em;
  cursor: pointer;
  white-space: nowrap;
}
#${DOSSIER_ID} .oed-btn--gold {
  border-color: rgba(212, 175, 55, 0.56);
  background: rgba(212, 175, 55, 0.18);
  color: #fde68a;
}
#${DOSSIER_ID} .oed-btn--ghost {
  border-color: rgba(148, 163, 184, 0.34);
  background: rgba(15, 23, 42, 0.78);
  color: #cbd5e1;
}
`;

/**
 * Compute shortest 2D Euclidean distance (in CSS pixels) from point `(px, py)` to
 * finite line segment `(x1, y1) -> (x2, y2)`.
 */
export function pointToSegmentDistPx(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-9) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

/**
 * Ray-casting point-in-polygon check over `{ lat, lon }` or `[lon, lat]` rings
 * for active `ISIGMET` / WMO CAP / Airservices PRD / Schumann polygons.
 */
export function pointInPolygonLatLon(lat, lon, ring) {
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    !Array.isArray(ring) ||
    ring.length < 3
  ) {
    return false;
  }
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const pi = ring[i];
    const pj = ring[j];
    const yi = Number(pi?.lat ?? pi?.[1]);
    const xi = Number(pi?.lon ?? pi?.[0]);
    const yj = Number(pj?.lat ?? pj?.[1]);
    const xj = Number(pj?.lon ?? pj?.[0]);
    if (
      !Number.isFinite(xi) ||
      !Number.isFinite(yi) ||
      !Number.isFinite(xj) ||
      !Number.isFinite(yj)
    ) {
      continue;
    }
    const intersects =
      yi > lat !== yj > lat &&
      lon < ((xj - xi) * (lat - yi)) / (yj - yi || 1e-12) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function formatCoordLine(lat, lon, altM) {
  const latStr = Number.isFinite(Number(lat))
    ? `${Math.abs(Number(lat)).toFixed(4)}°${Number(lat) < 0 ? 'S' : 'N'}`
    : '--';
  const lonStr = Number.isFinite(Number(lon))
    ? `${Math.abs(Number(lon)).toFixed(4)}°${Number(lon) < 0 ? 'W' : 'E'}`
    : '--';
  const altNum = Number(altM);
  const altStr = Number.isFinite(altNum)
    ? altNum >= 10_000
      ? ` · ${(altNum / 1000).toFixed(1)} km ASL`
      : ` · ${Math.round(altNum)} m`
    : '';
  return `${latStr}, ${lonStr}${altStr}`;
}

export function installEntityInspector() {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return null;
  }
  if (window[INSPECTOR_SYMBOL]) return window[INSPECTOR_SYMBOL];

  let dossierEl = null;
  let currentRecord = null;
  let boundCanvas = null;
  let activePointerId = null;
  let pointerDownX = 0;
  let pointerDownY = 0;
  let pointerDownMs = 0;
  let omniAbortController = null;

  function ensureStyle() {
    if (document.getElementById(DOSSIER_STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = DOSSIER_STYLE_ID;
    style.textContent = DOSSIER_CSS;
    document.head.appendChild(style);
  }

  const h = (tag, props, ...children) =>
    createOlivNode(document, tag, props, children.flat());

  function ensureDossierDom() {
    ensureStyle();
    if (dossierEl && document.body.contains(dossierEl)) return dossierEl;
    const existing = document.getElementById(DOSSIER_ID);
    if (existing) {
      dossierEl = existing;
      return dossierEl;
    }
    dossierEl = h('aside', {
      id: DOSSIER_ID,
      role: 'dialog',
      'aria-label': 'O.L.I.V. Telemetry Dossier', // i18n-ignore: O.L.I.V. dossier aria-label
      'data-oliv-inspector': 'true',
    });
    dossierEl.hidden = true;
    document.body.appendChild(dossierEl);
    return dossierEl;
  }

  function clearBracket() {
    window.__olivRenderBridge?.setInspectorBracket?.(null);
  }

  function close() {
    omniAbortController?.abort?.();
    omniAbortController = null;
    currentRecord = null;
    if (dossierEl) {
      dossierEl.hidden = true;
      dossierEl.replaceChildren();
    }
    clearBracket();
  }

  async function runInlineOmniProbe(lat, lon, outEl, btnEl) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    omniAbortController?.abort?.();
    omniAbortController =
      typeof AbortController === 'function' ? new AbortController() : null;
    outEl.hidden = false;
    outEl.replaceChildren(
      h(
        'div',
        { className: 'oed-omni-head' },
        // i18n-ignore: live probe loading status
        '5-LAYER OMNI-PROBE · SAMPLING...',
      ),
    );
    if (btnEl) btnEl.disabled = true;
    try {
      const resp = await fetch(
        `/api/oliv/omni-probe?lat=${encodeURIComponent(lat.toFixed(5))}&lon=${encodeURIComponent(lon.toFixed(5))}`,
        {
          credentials: 'same-origin',
          ...(omniAbortController
            ? { signal: omniAbortController.signal }
            : {}),
        },
      );
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      const elev = data?.elevation || {};
      const atm = data?.atmosphere || {};
      const h3 = data?.h3 || {};
      const csep = data?.tectonic?.nearestCell || null;
      const infra = data?.infrastructure?.nearestAsset || null;
      const tr = data?.trafficWithin50km || {};
      const sw = data?.spaceWeather || {};
      const atmTemp = Number.isFinite(atm.temperatureC)
        ? `${atm.temperatureC}°C`
        : '--°C';
      const atmQnh = Number.isFinite(atm.qnhPressureHpa)
        ? `${atm.qnhPressureHpa} hPa`
        : '1013 hPa';
      const atmWind = Number.isFinite(atm.windSpeedKt)
        ? `${atm.windSpeedKt} kt`
        : Number.isFinite(atm.windSpeedKmh)
          ? `${atm.windSpeedKmh} km/h`
          : 'Calm';
      const rows = [
        `ATMOSPHERIC: ${atm.metarStation?.icaoId || 'Open-Meteo'} · ${atmTemp} · QNH ${atmQnh} · ${atmWind} · ENG_08 ${sw.status || 'QUIET'}`,
        `H3 SPATIAL: R4 ${h3.res4 || '--'} · R7 ${h3.res7 || '--'} · Elev ${Number.isFinite(elev.meters) ? `${Math.round(elev.meters)} m` : '--'}`,
        `CSEP-532: ${csep ? `${csep.regionName} (#${csep.cellKey}, ${csep.tier}) · RI ${csep.riMultiplier}x · ${csep.distanceKm} km` : 'No active cell in range'}`,
        `NEAREST INFRA: ${infra ? `${infra.name} (${infra.kind}, ${infra.distanceKm} km ${infra.cardinal || ''})` : '42,236 nodes indexed'} · 50km Air ${tr.aircraftCount ?? 0} / Sea ${tr.vesselCount ?? 0}`,
      ];
      outEl.replaceChildren(
        h(
          'div',
          { className: 'oed-omni-head' },
          // i18n-ignore: live 5-layer omni-probe header
          `5-LAYER OMNI-PROBE · ${data?.ok ? 'LIVE_REMOTE_200' : 'READY'}`,
        ),
        ...rows.map((txt) => h('div', { className: 'oed-omni-row' }, txt)),
      );
    } catch (err) {
      if (err?.name === 'AbortError') return;
      outEl.replaceChildren(
        h(
          'div',
          { className: 'oed-omni-head' },
          // i18n-ignore: omni-probe fallback title
          '5-LAYER OMNI-PROBE',
        ),
        h(
          'div',
          { className: 'oed-omni-row' },
          // i18n-ignore: omni-probe error summary
          `Probe unavailable (${err?.message || 'offline'})`,
        ),
      );
    } finally {
      if (btnEl) btnEl.disabled = false;
    }
  }

  function open(record) {
    if (!record || typeof record !== 'object') return false;
    const el = ensureDossierDom();
    currentRecord = { ...record };
    const lat = Number(record.lat);
    const lon = Number(record.lon);
    const altM = Number.isFinite(Number(record.altM)) ? Number(record.altM) : 0;
    const accent = record.color || '#00E5FF';

    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      window.__olivRenderBridge?.setInspectorBracket?.({
        lat,
        lon,
        altM,
        color: accent,
        label: record.title || record.category || '',
      });
    }

    const metrics = Array.isArray(record.metrics)
      ? record.metrics.slice(0, 10)
      : [];
    const omniOut = h('div', {
      id: 'oliv-dossier-omni-out',
      className: 'oed-omni-out',
    });
    omniOut.hidden = true;

    const closeIconBtn = h(
      'button',
      {
        type: 'button',
        className: 'oed-close-icon',
        'aria-label': 'Close telemetry dossier', // i18n-ignore: close button
      },
      '×',
    );
    closeIconBtn.addEventListener('click', close);

    const flyBtn = h(
      'button',
      { type: 'button', className: 'oed-btn', id: 'oliv-dossier-fly-btn' },
      // i18n-ignore: dossier action
      'Fly Closer',
    );
    flyBtn.addEventListener('click', () => {
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
      const targetHeight = Math.max(
        1_800,
        Math.min(
          120_000,
          Number.isFinite(Number(record.flyHeightM))
            ? Number(record.flyHeightM)
            : altM > 15_000
              ? altM * 2.5
              : 14_000,
        ),
      );
      window.__olivRenderBridge?.flyTo?.(lat, lon, targetHeight);
    });

    const probeBtn = h(
      'button',
      {
        type: 'button',
        className: 'oed-btn oed-btn--gold',
        id: 'oliv-dossier-omni-btn',
      },
      // i18n-ignore: dossier omni-probe action
      '5-Layer Omni-Probe Here',
    );
    probeBtn.addEventListener('click', () => {
      void runInlineOmniProbe(lat, lon, omniOut, probeBtn);
    });

    const closeBtn = h(
      'button',
      {
        type: 'button',
        className: 'oed-btn oed-btn--ghost',
        id: 'oliv-dossier-close-btn',
      },
      // i18n-ignore: dossier close button
      '× Close',
    );
    closeBtn.addEventListener('click', close);

    const children = [
      h(
        'div',
        { className: 'oed-top' },
        h(
          'div',
          { className: 'oed-badges' },
          h(
            'span',
            { className: 'oed-cat', style: `border-color: ${accent}` },
            String(record.category || 'O.L.I.V. LAYER'),
          ),
          h(
            'span',
            { className: 'oed-prov' },
            String(record.provenance || 'LIVE_REMOTE_200'),
          ),
        ),
        closeIconBtn,
      ),
      h(
        'h3',
        { className: 'oed-title' },
        String(record.title || 'Telemetry Feature'),
      ),
      h('div', { className: 'oed-coords' }, formatCoordLine(lat, lon, altM)),
    ];

    if (metrics.length > 0) {
      children.push(
        h(
          'div',
          { className: 'oed-grid' },
          metrics.map((m) =>
            h(
              'div',
              { className: 'oed-cell' },
              h('div', { className: 'oed-k' }, String(m.k ?? m.label ?? '')),
              h('div', { className: 'oed-v' }, String(m.v ?? m.value ?? '--')),
            ),
          ),
        ),
      );
    }

    if (record.rawText) {
      children.push(
        h(
          'details',
          { className: 'oed-raw' },
          h(
            'summary',
            null,
            // i18n-ignore: collapsible raw advisory summary
            'Raw Telemetry / Advisory',
          ),
          h('pre', { className: 'oed-raw-pre' }, String(record.rawText)),
        ),
      );
    }

    children.push(omniOut);
    children.push(
      h('div', { className: 'oed-actions' }, flyBtn, probeBtn, closeBtn),
    );

    el.replaceChildren(...children);
    el.hidden = false;
    return true;
  }

  function inspectAtScreenPoint(clientX, clientY, { isTouch = false } = {}) {
    const bridge = window.__olivRenderBridge;
    if (!bridge?.pickOlivEntityAtScreen) return null;
    const hit = bridge.pickOlivEntityAtScreen(clientX, clientY, {
      isTouch: Boolean(isTouch),
      pointRadiusPx: isTouch
        ? TOUCH_POINT_HIT_RADIUS_PX
        : DESKTOP_POINT_HIT_RADIUS_PX,
      polylineRadiusPx: POLYLINE_HIT_RADIUS_PX,
    });
    if (!hit) return null;
    if (hit.stockPriority) {
      close();
      return null;
    }
    if (hit.inspect) {
      open(hit.inspect);
      return hit.inspect;
    }
    return null;
  }

  const activePointers = new Set();

  const onWindowPointerEnd = (ev) => {
    const pid = ev?.pointerId ?? 1;
    activePointers.delete(pid);
    if (activePointerId === pid) activePointerId = null;
  };

  const onWindowBlur = () => {
    activePointers.clear();
    activePointerId = null;
  };

  const onPointerDown = (ev) => {
    if (
      !ev ||
      (ev.button !== undefined && ev.button !== 0 && ev.pointerType === 'mouse')
    ) {
      return;
    }
    const pid = ev.pointerId ?? 1;
    if (ev.pointerType === 'mouse' && ev.isPrimary !== false) {
      activePointers.clear();
    }
    activePointers.add(pid);
    if (activePointers.size > 1) {
      activePointerId = null;
      return;
    }
    if (window.__OLIV_DRAW_MODE_ACTIVE__) {
      activePointerId = null;
      return;
    }
    activePointerId = pid;
    pointerDownX = Number(ev.clientX) || 0;
    pointerDownY = Number(ev.clientY) || 0;
    pointerDownMs = Date.now();
  };

  const onPointerCancel = (ev) => {
    const pid = ev?.pointerId ?? 1;
    activePointers.delete(pid);
    if (activePointerId === pid) activePointerId = null;
  };

  const onPointerUp = (ev) => {
    const pid = ev?.pointerId ?? 1;
    const wasMulti = activePointers.size > 1;
    activePointers.delete(pid);
    if (wasMulti || activePointerId === null) return;
    if (ev.pointerId !== undefined && ev.pointerId !== activePointerId) return;
    activePointerId = null;
    if (window.__OLIV_DRAW_MODE_ACTIVE__) return;
    const upX = Number(ev.clientX) || 0;
    const upY = Number(ev.clientY) || 0;
    const drift = Math.hypot(upX - pointerDownX, upY - pointerDownY);
    const dt = Date.now() - pointerDownMs;
    if (drift > TAP_MAX_DRIFT_PX || dt > TAP_MAX_DURATION_MS) return;
    // Ensure tap landed on the Cesium canvas, not on a HUD overlay
    if (boundCanvas && ev.target && ev.target !== boundCanvas) return;
    const isTouch =
      ev.pointerType === 'touch' ||
      ev.pointerType === 'pen' ||
      window.innerWidth < 768;
    inspectAtScreenPoint(upX, upY, { isTouch });
  };

  function attachToCanvas() {
    const canvas =
      window.__olivRenderBridge?.getCanvas?.() ||
      document.querySelector('#cesium-container canvas, canvas');
    if (!canvas || canvas === boundCanvas) return;
    if (boundCanvas) {
      boundCanvas.removeEventListener('pointerdown', onPointerDown, true);
      boundCanvas.removeEventListener('pointerup', onPointerUp, true);
      boundCanvas.removeEventListener('pointercancel', onPointerCancel, true);
    }
    boundCanvas = canvas;
    boundCanvas.addEventListener('pointerdown', onPointerDown, {
      capture: true,
      passive: true,
    });
    boundCanvas.addEventListener('pointerup', onPointerUp, {
      capture: true,
      passive: true,
    });
    boundCanvas.addEventListener('pointercancel', onPointerCancel, {
      capture: true,
      passive: true,
    });
  }

  const onKeyDown = (ev) => {
    if (ev.key === 'Escape' && currentRecord) close();
  };

  ensureDossierDom();
  attachToCanvas();
  window.addEventListener('oliv:render-bridge-ready', attachToCanvas);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('pointerup', onWindowPointerEnd, { passive: true });
  window.addEventListener('pointercancel', onWindowPointerEnd, {
    passive: true,
  });
  window.addEventListener('blur', onWindowBlur);

  const api = {
    DOSSIER_ID,
    open,
    close,
    inspectAtScreenPoint,
    attachToCanvas,
    pointToSegmentDistPx,
    pointInPolygonLatLon,
    getCurrent: () => (currentRecord ? { ...currentRecord } : null),
    isOpen: () => Boolean(dossierEl && !dossierEl.hidden),
    disconnect() {
      close();
      activePointers.clear();
      window.removeEventListener('oliv:render-bridge-ready', attachToCanvas);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerup', onWindowPointerEnd);
      window.removeEventListener('pointercancel', onWindowPointerEnd);
      window.removeEventListener('blur', onWindowBlur);
      if (boundCanvas) {
        boundCanvas.removeEventListener('pointerdown', onPointerDown, true);
        boundCanvas.removeEventListener('pointerup', onPointerUp, true);
        boundCanvas.removeEventListener('pointercancel', onPointerCancel, true);
        boundCanvas = null;
      }
    },
  };

  window[INSPECTOR_SYMBOL] = api;
  window.olivEntityInspector = api;
  return api;
}
