/**
 * Stage 3.1 Gate 2C — Zero-Lag `28 px` Multi-Hit Contact Disambiguator
 * (`src/oliv/multiHitSelector.mjs`).
 *
 * Strictly isolated pure browser ES module (`0x0` closed-boot DOM footprint,
 * zero `cesium` / `node:*` / `server/*` imports, zero emoji/pictographs,
 * zero inline `onclick=`).
 *
 * Behavior:
 *  - On clean stationary `pointerdown` -> `pointerup` (`drift < 8 px`,
 *    `< 450 ms`, `Draw` mode `OFF`, reticle mode `OFF`, map canvas target),
 *    queries detectable aircraft, military, vessels, and Field Pins within
 *    a `28 px` CSS radius via `window.__olivRenderBridge.queryScreenContactsNear`.
 *  - `0` or `1` hits: passes straight through to stock selection with `0 ms`
 *    delay (zero interference with normal single-contact tapping).
 *  - `>= 2` overlapping contacts within `28 px`: intercepts cleanly and opens
 *    a compact touch chip popover (`max 6`, sorted by pixel distance: badge,
 *    callsign/name, flight level or knots, pixel/km offset) selecting the
 *    tapped contact cleanly via stock's selection API.
 */

import { createOlivNode } from './domKit.mjs';
import { isDrawModeActive } from './placePinAnywhere.mjs';

export const MULTI_HIT_RADIUS_PX = 28;
export const MULTI_HIT_MAX_CHIPS = 6;
export const MULTI_HIT_MAX_DRIFT_PX = 8;
export const MULTI_HIT_MAX_TAP_MS = 450;

const MULTI_HIT_SYMBOL = Symbol.for('oliv.multiHitSelector.v31');
const STYLE_ID = 'oliv-multihit-style';
const POPOVER_ID = 'oliv-multihit-popover';

const MULTI_HIT_CSS = `
#${POPOVER_ID}[hidden] {
  display: none !important;
  visibility: hidden !important;
  pointer-events: none !important;
}
#${POPOVER_ID} {
  position: fixed;
  z-index: 1330;
  width: min(268px, calc(100vw - 24px));
  border-radius: 12px;
  background: rgba(8, 13, 22, 0.96);
  border: 1px solid rgba(0, 229, 255, 0.44);
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.78);
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 5px;
  box-sizing: border-box;
  font-family: var(--font-mono, ui-monospace, monospace);
  color: #f1f5f9;
}
#${POPOVER_ID} .omh-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 2px 4px 4px;
  border-bottom: 1px solid rgba(148, 163, 184, 0.18);
  font-size: 10px;
  letter-spacing: 0.08em;
  color: #94a3b8;
  text-transform: uppercase;
}
#${POPOVER_ID} .omh-close {
  appearance: none;
  border: 0;
  background: transparent;
  color: #94a3b8;
  font: 700 11px/1 var(--font-mono, ui-monospace, monospace);
  cursor: pointer;
  padding: 2px 6px;
}
#${POPOVER_ID} .omh-chip {
  appearance: none;
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 9px;
  border-radius: 8px;
  border: 1px solid rgba(148, 163, 184, 0.22);
  background: rgba(15, 23, 42, 0.86);
  color: #f8fafc;
  font: 600 11px/1.25 var(--font-mono, ui-monospace, monospace);
  text-align: left;
  cursor: pointer;
}
#${POPOVER_ID} .omh-chip:hover,
#${POPOVER_ID} .omh-chip:focus-visible {
  border-color: #00e5ff;
  background: rgba(0, 229, 255, 0.16);
  outline: none;
}
#${POPOVER_ID} .omh-left {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  flex: 1 1 auto;
}
#${POPOVER_ID} .omh-badge {
  flex: 0 0 auto;
  padding: 2px 5px;
  border-radius: 4px;
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.06em;
  background: rgba(0, 229, 255, 0.18);
  color: #67e8f9;
}
#${POPOVER_ID} .omh-badge--mil {
  background: rgba(245, 158, 11, 0.22);
  color: #fcd34d;
}
#${POPOVER_ID} .omh-badge--sea {
  background: rgba(56, 189, 248, 0.2);
  color: #7dd3fc;
}
#${POPOVER_ID} .omh-badge--pin {
  background: rgba(212, 175, 55, 0.22);
  color: #fde68a;
}
#${POPOVER_ID} .omh-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
#${POPOVER_ID} .omh-meta {
  flex: 0 0 auto;
  font-size: 10px;
  color: #94a3b8;
  white-space: nowrap;
}
`;

/**
 * Pure disambiguation policy: returns `{ action: 'passthrough', hits }` for
 * `0` or `1` hits (0 ms lag) and `{ action: 'disambiguate', hits }` (sorted
 * by pixel distance, capped at `maxItems`) when `>= 2` contacts overlap.
 */
export function disambiguateScreenHits(
  hits,
  maxItems = MULTI_HIT_MAX_CHIPS,
  radiusPx = MULTI_HIT_RADIUS_PX,
) {
  if (!Array.isArray(hits) || hits.length === 0) {
    return { action: 'passthrough', hits: [] };
  }
  const within = hits
    .filter((h) => h && Number.isFinite(h.pxDist) && h.pxDist <= radiusPx)
    .sort(
      (a, b) =>
        a.pxDist - b.pxDist ||
        String(a.label || '').localeCompare(String(b.label || '')),
    );
  if (within.length <= 1) {
    return { action: 'passthrough', hits: within };
  }
  return {
    action: 'disambiguate',
    hits: within.slice(0, Math.max(2, Math.min(12, maxItems))),
  };
}

/**
 * Format compact right-hand telemetry summary for a disambiguator chip
 * (flight level for air/mil, knots for vessels, pixel offset for all).
 */
export function formatContactTelemetryChip(hit) {
  if (!hit) return '';
  const parts = [];
  if (hit.kind === 'flights' || hit.kind === 'military') {
    if (Number.isFinite(hit.altFt)) {
      parts.push(
        hit.altFt >= 10000
          ? `FL${Math.round(hit.altFt / 100)}`
          : `${Math.round(hit.altFt)}ft`,
      );
    }
  } else if (hit.kind === 'vessels') {
    if (Number.isFinite(hit.speedKt)) {
      parts.push(`${Number(hit.speedKt).toFixed(1)}kt`);
    }
  }
  if (Number.isFinite(hit.pxDist)) {
    parts.push(`${Math.round(hit.pxDist)}px`);
  }
  return parts.join(' · ');
}

/**
 * Install the Stage 3.1 Zero-Lag `28 px` Multi-Hit Contact Disambiguator.
 */
export function installMultiHitSelector(
  targetWindow = globalThis,
  options = {},
) {
  if (!targetWindow) return null;
  if (targetWindow[MULTI_HIT_SYMBOL] && !options.forceReinstall) {
    return targetWindow[MULTI_HIT_SYMBOL];
  }

  const doc = targetWindow.document;
  if (!doc || !doc.body) return null;

  if (!doc.getElementById(STYLE_ID)) {
    const style = doc.createElement('style');
    style.id = STYLE_ID;
    style.textContent = MULTI_HIT_CSS;
    doc.head?.appendChild(style);
  }

  let popover = doc.getElementById(POPOVER_ID);
  if (!popover) {
    popover = createOlivNode(doc, 'div', {
      id: POPOVER_ID,
      role: 'menu',
      'aria-label': 'Overlapping Contacts', // i18n-ignore: O.L.I.V. multi-hit selector
    });
    popover.hidden = true;
    doc.body.appendChild(popover);
  }

  let activeHits = [];
  let tapStart = null;
  let suppressNextCanvasClickUntil = 0;

  const closePopover = () => {
    popover.hidden = true;
    activeHits = [];
    popover.textContent = '';
  };

  const openPopover = (clientX, clientY, hits) => {
    activeHits = hits.slice(0, MULTI_HIT_MAX_CHIPS);
    popover.textContent = '';
    const head = createOlivNode(doc, 'div', { className: 'omh-head' });
    const title = createOlivNode(doc, 'span', {
      textContent: `SELECT CONTACT (${activeHits.length})`, // i18n-ignore: O.L.I.V. multi-hit selector
    });
    const closeBtn = createOlivNode(doc, 'button', {
      type: 'button',
      className: 'omh-close',
      'data-action': 'close',
      'aria-label': 'Close contact selector', // i18n-ignore: O.L.I.V. multi-hit selector
      textContent: 'X', // i18n-ignore: O.L.I.V. close label
    });
    head.append(title, closeBtn);
    popover.appendChild(head);

    for (let i = 0; i < activeHits.length; i += 1) {
      const h = activeHits[i];
      const badgeMod =
        h.kind === 'military'
          ? 'omh-badge--mil'
          : h.kind === 'vessels'
            ? 'omh-badge--sea'
            : h.kind === 'pin'
              ? 'omh-badge--pin'
              : '';
      const chip = createOlivNode(doc, 'button', {
        type: 'button',
        role: 'menuitem',
        className: 'omh-chip',
        'data-hit-index': String(i),
      });
      const left = createOlivNode(doc, 'span', { className: 'omh-left' });
      const badge = createOlivNode(doc, 'span', {
        className: badgeMod ? `omh-badge ${badgeMod}` : 'omh-badge',
        textContent: h.badge || h.kind.toUpperCase(),
      });
      const label = createOlivNode(doc, 'span', {
        className: 'omh-label',
        textContent: h.label || h.id,
      });
      left.append(badge, label);
      const meta = createOlivNode(doc, 'span', {
        className: 'omh-meta',
        textContent: formatContactTelemetryChip(h),
      });
      chip.append(left, meta);
      popover.appendChild(chip);
    }

    const vw =
      doc.documentElement?.clientWidth || targetWindow.innerWidth || 1280;
    const vh =
      doc.documentElement?.clientHeight || targetWindow.innerHeight || 720;
    popover.style.left = '12px';
    popover.style.top = '104px';
    popover.hidden = false;
    const rect = popover.getBoundingClientRect?.() || {
      width: 268,
      height: 38 + activeHits.length * 36,
    };
    const popW = Math.ceil(rect.width) || 268;
    const popH = Math.ceil(rect.height) || 38 + activeHits.length * 36;
    const maxLeft = Math.max(12, vw - popW - 12);
    const maxTop = Math.max(104, vh - popH - 92);
    const rawLeft =
      clientX + 12 + popW <= vw - 12
        ? clientX + 12
        : Math.round(clientX - popW / 2);
    const leftPx = Math.min(Math.max(12, rawLeft), maxLeft);
    const topPx = Math.min(Math.max(104, Math.round(clientY - 24)), maxTop);
    popover.style.left = `${leftPx}px`;
    popover.style.top = `${topPx}px`;
  };

  const evaluateTapAt = (clientX, clientY, explicitHits = null) => {
    if (
      isDrawModeActive(targetWindow) ||
      targetWindow.__OLIV_PIN_RETICLE_ACTIVE__ === true
    ) {
      return { action: 'passthrough', hits: [] };
    }
    const rawHits = Array.isArray(explicitHits)
      ? explicitHits
      : targetWindow.__olivRenderBridge?.queryScreenContactsNear?.(
          clientX,
          clientY,
          MULTI_HIT_RADIUS_PX,
          MULTI_HIT_MAX_CHIPS,
        ) || [];
    const decision = disambiguateScreenHits(
      rawHits,
      MULTI_HIT_MAX_CHIPS,
      MULTI_HIT_RADIUS_PX,
    );
    if (decision.action === 'disambiguate') {
      openPopover(clientX, clientY, decision.hits);
      suppressNextCanvasClickUntil = Date.now() + 300;
    }
    return decision;
  };

  const isMapCanvas = (target) =>
    Boolean(
      target &&
      !popover.contains(target) &&
      (target.tagName === 'CANVAS' ||
        target.closest?.('#cesiumContainer, .cesium-widget')),
    );

  const onPointerDown = (ev) => {
    if (!popover.hidden && !popover.contains(ev.target)) {
      closePopover();
    }
    if (ev.button !== undefined && ev.button !== 0) return;
    if (!isMapCanvas(ev.target)) {
      tapStart = null;
      return;
    }
    tapStart = {
      x: Number(ev.clientX),
      y: Number(ev.clientY),
      t: Date.now(),
    };
  };

  const onPointerUp = (ev) => {
    if (!tapStart) return;
    const start = tapStart;
    tapStart = null;
    const dt = Date.now() - start.t;
    const drift = Math.hypot(
      Number(ev.clientX) - start.x,
      Number(ev.clientY) - start.y,
    );
    if (dt >= MULTI_HIT_MAX_TAP_MS || drift >= MULTI_HIT_MAX_DRIFT_PX) return;
    if (!isMapCanvas(ev.target)) return;
    evaluateTapAt(Number(ev.clientX), Number(ev.clientY));
  };

  const onClickCapture = (ev) => {
    if (
      Date.now() < suppressNextCanvasClickUntil &&
      isMapCanvas(ev.target) &&
      !popover.hidden
    ) {
      ev.stopImmediatePropagation?.();
      ev.stopPropagation?.();
      ev.preventDefault?.();
    }
  };

  const onPopoverClick = (ev) => {
    const closeEl = ev.target?.closest?.('[data-action="close"]');
    if (closeEl) {
      closePopover();
      return;
    }
    const chip = ev.target?.closest?.('[data-hit-index]');
    if (!chip) return;
    const idx = Number(chip.getAttribute('data-hit-index'));
    const chosen = Number.isInteger(idx) ? activeHits[idx] : null;
    closePopover();
    if (!chosen) return;
    targetWindow.__olivRenderBridge?.selectContactByKindAndId?.(
      chosen.kind,
      chosen.id,
    );
  };

  const onKeyDown = (ev) => {
    if (ev.key === 'Escape' && !popover.hidden) {
      closePopover();
    }
  };

  doc.addEventListener('pointerdown', onPointerDown, true);
  doc.addEventListener('pointerup', onPointerUp, true);
  doc.addEventListener('click', onClickCapture, true);
  doc.addEventListener('keydown', onKeyDown);
  popover.addEventListener('click', onPopoverClick);

  const api = {
    evaluateTapAt,
    closePopover,
    isOpen: () => !popover.hidden,
    getActiveHits: () => activeHits.slice(),
    disconnect() {
      closePopover();
      doc.removeEventListener('pointerdown', onPointerDown, true);
      doc.removeEventListener('pointerup', onPointerUp, true);
      doc.removeEventListener('click', onClickCapture, true);
      doc.removeEventListener('keydown', onKeyDown);
      popover.removeEventListener('click', onPopoverClick);
      popover.remove();
      delete targetWindow[MULTI_HIT_SYMBOL];
      if (targetWindow.olivMultiHit === api) {
        delete targetWindow.olivMultiHit;
      }
    },
  };

  targetWindow[MULTI_HIT_SYMBOL] = api;
  targetWindow.olivMultiHit = api;
  return api;
}
