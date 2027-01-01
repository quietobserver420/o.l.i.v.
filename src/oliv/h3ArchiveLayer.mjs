/**
 * Phase 3B.1 — Boot-Hidden (`0x0`, Default `OFF`) H3 Historical & Geophysical
 * Archive Vault Drawer & 3D Dossier Layer (`src/oliv/h3ArchiveLayer.mjs`).
 *
 * Strictly isolated pure browser ES module:
 *  - ZERO `node:*`, ZERO `server/*`, ZERO `cesium` imports, ZERO static JSON
 *    imports (`bundledJson.test.mjs` compliant), ZERO bare `<select>` /
 *    `type="checkbox"` / `type="search"`, ZERO emoji/pictographs, ZERO inline
 *    `onclick=`, ZERO idle timers or continuous render holds.
 *  - Boots closed (`hidden = true`) and layer `OFF` (`0x0` closed-boot DOM).
 *  - Accessible from BOTH `Tools` tab AND `O.L.I.V. Sovereign Command` menu.
 *  - Fetches H3 catalogs from `/api/oliv/archives/catalogs`, probes spec-
 *    compliant `127-byte` `"PMTiles\x03"` HTTP `206` byte-range slices via
 *    `src/oliv/pmtilesRangeReader.mjs`, renders H3 Res-4 hex outlines &
 *    clickable 3D dossier nodes strictly through `window.__olivRenderBridge`,
 *    and routes `Send to Chronos Studio` through the unified
 *    `window.__olivOpenChronosWithPin(payload)` / `oliv:chronos-load-pin` bridge.
 */

import { createOlivNode } from './domKit.mjs';
import { h3ToBoundary, resolveH3Pair } from './h3ClientGrid.mjs';
import { showOlivHudToast } from './hibernateGuard.mjs';
import { createPmtilesRangeReader } from './pmtilesRangeReader.mjs';

const VAULT_SYMBOL = Symbol.for('oliv.h3ArchiveLayer.v3b1');
const STYLE_ID = 'oliv-h3-vault-style';
const DRAWER_ID = 'oliv-h3-vault-drawer';
const DOSSIER_ID = 'oliv-h3-dossier-card';

export const H3_VAULT_ORBITAL_HIDE_HEIGHT_M = 6_500_000;
export const H3_VAULT_EMBLEM_EXCLUSION = Object.freeze({
  maxX: 330,
  maxY: 125,
});

// Pre-allocated flat Float64Array pool [minX, minY, maxX, maxY] x 256 boxes (0 heap allocs)
const _h3PlacedBoxes = new Float64Array(256 * 4);

/**
 * Phase 3B.3 (1G) — Zero-allocation screen-space bounding-box declutter pass
 * for H3 Vault 3D billboard labels:
 *  - Hides unselected labels at orbital zoom (`cameraHeightM > 6_500_000 m`).
 *  - Seeds occupied screen rectangles from external visible DOM pills
 *    (aircraft/vessel/quake labels) before placing unselected H3 labels.
 *  - Rejects any unselected label extending outside `[12, vw - 12]` /
 *    `[108, vh - 110]`, overlapping the bottom-center `LIVE` clock pill
 *    (`[vw/2 - 122, vw/2 + 122] x [vh - 112, vh]`), overlapping the top-left
 *    O.L.I.V. emblem/search exclusion zone (`x < 330 && y < 125`), OR colliding
 *    with any already-placed higher-priority label box, while keeping all 3D H3
 *    dots clickable.
 *
 * Mutates `candidate.showLabel` in place and returns `{ shown, hidden }`.
 */
export function declutterH3VaultScreenLabels(
  candidates = [],
  {
    cameraHeightM = 0,
    emblemMaxX = H3_VAULT_EMBLEM_EXCLUSION.maxX,
    emblemMaxY = H3_VAULT_EMBLEM_EXCLUSION.maxY,
    orbitalHideHeightM = H3_VAULT_ORBITAL_HIDE_HEIGHT_M,
    viewportWidth = 0,
    viewportHeight = 0,
    externalBoxes = null,
    padPx = 4,
  } = {},
) {
  const isOrbital =
    Number.isFinite(cameraHeightM) && cameraHeightM > orbitalHideHeightM;
  const hasViewport =
    Number.isFinite(viewportWidth) &&
    viewportWidth > 0 &&
    Number.isFinite(viewportHeight) &&
    viewportHeight > 0;
  const liveClockMinX = hasViewport ? viewportWidth * 0.5 - 122 : 0;
  const liveClockMaxX = hasViewport ? viewportWidth * 0.5 + 122 : 0;
  const liveClockMinY = hasViewport ? viewportHeight - 112 : 0;

  let placedCount = 0;
  let shown = 0;
  let hidden = 0;

  // Seed occupied boxes from visible external aircraft/vessel/quake pills
  if (Array.isArray(externalBoxes)) {
    for (let e = 0; e < externalBoxes.length && placedCount < 256; e += 1) {
      const box = externalBoxes[e];
      if (!box) continue;
      const bMinX = Number(box.left ?? box.minX ?? box[0]);
      const bMinY = Number(box.top ?? box.minY ?? box[1]);
      const bMaxX = Number(
        box.right ?? box.maxX ?? box[2] ?? bMinX + Number(box.width || 0),
      );
      const bMaxY = Number(
        box.bottom ?? box.maxY ?? box[3] ?? bMinY + Number(box.height || 0),
      );
      if (
        !Number.isFinite(bMinX) ||
        !Number.isFinite(bMinY) ||
        !Number.isFinite(bMaxX) ||
        !Number.isFinite(bMaxY) ||
        bMaxX <= bMinX ||
        bMaxY <= bMinY
      ) {
        continue;
      }
      const base = placedCount * 4;
      _h3PlacedBoxes[base] = bMinX - padPx;
      _h3PlacedBoxes[base + 1] = bMinY - padPx;
      _h3PlacedBoxes[base + 2] = bMaxX + padPx;
      _h3PlacedBoxes[base + 3] = bMaxY + padPx;
      placedCount += 1;
    }
  }

  // Pass 1: Selected / hovered labels always win priority and reserve their boxes
  for (let i = 0; i < candidates.length; i += 1) {
    const c = candidates[i];
    if (!c) continue;
    if (!(c.selected || c.hovered)) continue;
    c.showLabel = true;
    shown += 1;
    if (placedCount < 256 && Number.isFinite(c.x) && Number.isFinite(c.y)) {
      const halfW = (Number(c.width) || 140) * 0.5 + padPx;
      const h = (Number(c.height) || 20) + padPx * 2;
      const base = placedCount * 4;
      _h3PlacedBoxes[base] = c.x - halfW;
      _h3PlacedBoxes[base + 1] = c.y - h - 8;
      _h3PlacedBoxes[base + 2] = c.x + halfW;
      _h3PlacedBoxes[base + 3] = c.y - 8;
      placedCount += 1;
    }
  }

  // Pass 2: Unselected labels
  for (let i = 0; i < candidates.length; i += 1) {
    const c = candidates[i];
    if (!c || c.selected || c.hovered) continue;
    if (isOrbital || !Number.isFinite(c.x) || !Number.isFinite(c.y)) {
      c.showLabel = false;
      hidden += 1;
      continue;
    }
    const halfW = (Number(c.width) || 140) * 0.5 + padPx;
    const h = (Number(c.height) || 20) + padPx * 2;
    const minX = c.x - halfW;
    const minY = c.y - h - 8;
    const maxX = c.x + halfW;
    const maxY = c.y - 8;

    // Viewport safe-margin and bottom-center LIVE clock exclusion
    if (hasViewport) {
      const outsideSafeMargins =
        minX < 12 ||
        maxX > viewportWidth - 12 ||
        minY < 108 ||
        maxY > viewportHeight - 110;
      const hitsLiveClock =
        minX < liveClockMaxX &&
        maxX > liveClockMinX &&
        maxY > liveClockMinY &&
        minY < viewportHeight;
      if (outsideSafeMargins || hitsLiveClock) {
        c.showLabel = false;
        hidden += 1;
        continue;
      }
    }

    // Top-left O.L.I.V. emblem/search exclusion zone
    const hitsEmblem =
      (c.x < emblemMaxX && c.y < emblemMaxY) ||
      (minX < emblemMaxX && maxX > 0 && minY < emblemMaxY && maxY > 0);
    if (hitsEmblem) {
      c.showLabel = false;
      hidden += 1;
      continue;
    }

    let collides = false;
    for (let j = 0; j < placedCount; j += 1) {
      const base = j * 4;
      if (
        minX < _h3PlacedBoxes[base + 2] &&
        maxX > _h3PlacedBoxes[base] &&
        minY < _h3PlacedBoxes[base + 3] &&
        maxY > _h3PlacedBoxes[base + 1]
      ) {
        collides = true;
        break;
      }
    }
    if (collides) {
      c.showLabel = false;
      hidden += 1;
      continue;
    }

    c.showLabel = true;
    shown += 1;
    if (placedCount < 256) {
      const base = placedCount * 4;
      _h3PlacedBoxes[base] = minX;
      _h3PlacedBoxes[base + 1] = minY;
      _h3PlacedBoxes[base + 2] = maxX;
      _h3PlacedBoxes[base + 3] = maxY;
      placedCount += 1;
    }
  }

  return { shown, hidden };
}

const EPISTEMIC_FILTERS = Object.freeze([
  'ALL',
  'VERIFIED_TELEMETRY',
  'VERIFIED_ARITHMETIC_IDENTITY',
  'COMPETING_HYPOTHESIS',
]);

const H3_VAULT_CSS = `
#${DRAWER_ID}[hidden],
#${DOSSIER_ID}[hidden] {
  display: none !important;
  visibility: hidden !important;
  pointer-events: none !important;
}
#${DRAWER_ID} {
  position: fixed;
  right: 16px;
  bottom: max(18px, env(safe-area-inset-bottom, 0px) + 12px);
  z-index: 1380;
  width: min(420px, calc(100vw - 24px));
  max-height: min(78dvh, 640px);
  display: flex;
  flex-direction: column;
  border-radius: 14px;
  background: rgba(7, 12, 21, 0.97);
  border: 1px solid rgba(212, 175, 55, 0.48);
  box-shadow: 0 20px 54px rgba(0, 0, 0, 0.82), 0 0 0 1px rgba(0, 229, 255, 0.14) inset;
  color: #e2e8f0;
  font-family: var(--font-mono, ui-monospace, monospace);
  overflow: hidden;
  box-sizing: border-box;
}
#${DRAWER_ID} .ohv-head,
#${DOSSIER_ID} .ohv-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 14px;
  background: #0b1017;
  border-bottom: 1px solid rgba(212, 175, 55, 0.28);
  flex: 0 0 auto;
}
#${DRAWER_ID} .ohv-kicker,
#${DOSSIER_ID} .ohv-kicker {
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.1em;
  color: #d4af37;
  text-transform: uppercase;
}
#${DRAWER_ID} .ohv-title,
#${DOSSIER_ID} .ohv-title {
  margin: 2px 0 0;
  font-size: 12px;
  font-weight: 700;
  color: #f8fafc;
}
#${DRAWER_ID} .ohv-body {
  padding: 10px 12px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 9px;
  min-height: 0;
}
#${DRAWER_ID} .ohv-row,
#${DOSSIER_ID} .ohv-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
#${DRAWER_ID} .ohv-chip {
  appearance: none;
  border: 1px solid rgba(148, 163, 184, 0.34);
  background: rgba(15, 23, 42, 0.8);
  color: #cbd5e1;
  border-radius: 999px;
  padding: 4px 8px;
  font: 700 9.5px/1.2 var(--font-mono, ui-monospace, monospace);
  cursor: pointer;
}
#${DRAWER_ID} .ohv-chip[aria-pressed='true'] {
  border-color: #00e5ff;
  background: rgba(0, 229, 255, 0.18);
  color: #e0faff;
}
#${DRAWER_ID} .ohv-btn,
#${DOSSIER_ID} .ohv-btn {
  appearance: none;
  border: 1px solid rgba(0, 229, 255, 0.42);
  background: rgba(0, 229, 255, 0.14);
  color: #e0faff;
  border-radius: 8px;
  padding: 6px 10px;
  font: 700 10px/1.2 var(--font-mono, ui-monospace, monospace);
  letter-spacing: 0.04em;
  cursor: pointer;
}
#${DRAWER_ID} .ohv-btn--gold,
#${DOSSIER_ID} .ohv-btn--gold {
  border-color: rgba(212, 175, 55, 0.56);
  background: rgba(212, 175, 55, 0.18);
  color: #fde68a;
}
#${DRAWER_ID} .ohv-btn--ghost,
#${DOSSIER_ID} .ohv-btn--ghost {
  border-color: rgba(148, 163, 184, 0.34);
  background: rgba(15, 23, 42, 0.78);
  color: #cbd5e1;
}
#${DRAWER_ID} .ohv-status {
  padding: 7px 9px;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.76);
  border: 1px solid rgba(0, 229, 255, 0.22);
  font-size: 10px;
  line-height: 1.38;
  color: #93c5fd;
}
#${DRAWER_ID} .ohv-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
#${DRAWER_ID} .ohv-item {
  width: 100%;
  text-align: left;
  appearance: none;
  border: 1px solid rgba(148, 163, 184, 0.2);
  background: rgba(11, 18, 32, 0.88);
  border-radius: 8px;
  padding: 8px 9px;
  color: #f8fafc;
  display: flex;
  flex-direction: column;
  gap: 3px;
  cursor: pointer;
  font-family: var(--font-mono, ui-monospace, monospace);
}
#${DRAWER_ID} .ohv-item:hover {
  border-color: rgba(0, 229, 255, 0.55);
}
#${DRAWER_ID} .ohv-item-title {
  font-size: 11px;
  font-weight: 700;
  color: #f8fafc;
}
#${DRAWER_ID} .ohv-item-meta {
  font-size: 9.5px;
  color: #94a3b8;
}
#${DOSSIER_ID} {
  position: fixed;
  left: 16px;
  bottom: max(18px, env(safe-area-inset-bottom, 0px) + 12px);
  z-index: 1395;
  width: min(370px, calc(100vw - 24px));
  border-radius: 13px;
  background: rgba(7, 12, 21, 0.97);
  border: 1px solid rgba(0, 229, 255, 0.5);
  box-shadow: 0 20px 54px rgba(0, 0, 0, 0.84);
  color: #e2e8f0;
  font-family: var(--font-mono, ui-monospace, monospace);
  overflow: hidden;
  box-sizing: border-box;
}
#${DOSSIER_ID} .ohv-dossier-body {
  padding: 10px 14px 12px;
  display: flex;
  flex-direction: column;
  gap: 7px;
  font-size: 10.5px;
  line-height: 1.42;
}
#${DOSSIER_ID} .ohv-badge {
  display: inline-flex;
  padding: 2px 7px;
  border-radius: 999px;
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.05em;
  border: 1px solid rgba(0, 229, 255, 0.45);
  background: rgba(0, 229, 255, 0.14);
  color: #7dd3fc;
}
@media (max-width: 767px) {
  #${DRAWER_ID},
  #${DOSSIER_ID} {
    left: 8px;
    right: 8px;
    width: auto;
    bottom: 60px;
    max-height: calc(100dvh - 168px);
    overflow-y: auto;
    padding-bottom: 16px;
    overscroll-behavior: contain;
  }
}
`;

function dispatchOpenChronos(targetWindow, payload) {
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

/**
 * Install the boot-hidden (`0x0`, default `OFF`) H3 Historical & Geophysical
 * Archive Vault drawer, 3D overlay sync, and Dossier Card.
 */
export function installH3ArchiveLayer(targetWindow = globalThis, options = {}) {
  if (!targetWindow) return null;
  if (targetWindow[VAULT_SYMBOL] && !options.forceReinstall) {
    return targetWindow[VAULT_SYMBOL];
  }
  const doc = targetWindow.document;
  if (!doc || !doc.body) return null;
  const fetchImpl =
    options.fetchImpl || ((...args) => targetWindow.fetch?.(...args));

  if (!doc.getElementById(STYLE_ID)) {
    const style = doc.createElement('style');
    style.id = STYLE_ID;
    style.textContent = H3_VAULT_CSS;
    doc.head?.appendChild(style);
  }

  let layerEnabled = false;
  let activeCatalog = 'ALL';
  let activeEpistemic = 'ALL';
  let catalogData = null;
  let activeDossierNode = null;
  let pmtilesStatus = null;

  // 1. Drawer (closed & 0x0 on boot)
  let drawer = doc.getElementById(DRAWER_ID);
  if (!drawer) {
    drawer = createOlivNode(doc, 'aside', {
      id: DRAWER_ID,
      role: 'dialog',
      'aria-label': 'H3 Historical & Geophysical Vault', // i18n-ignore: O.L.I.V. H3 vault
    });
    drawer.hidden = true;

    const head = createOlivNode(doc, 'div', { className: 'ohv-head' });
    const titleWrap = createOlivNode(doc, 'div');
    titleWrap.append(
      createOlivNode(doc, 'div', {
        className: 'ohv-kicker',
        textContent: 'PHASE 3B.3 · EQUAL-AREA H3 + PMTILES V3', // i18n-ignore: O.L.I.V. H3 vault
      }),
      createOlivNode(doc, 'h4', {
        className: 'ohv-title',
        textContent: 'H3 HISTORICAL & GEOPHYSICAL VAULT', // i18n-ignore: O.L.I.V. H3 vault
      }),
    );
    const closeBtn = createOlivNode(doc, 'button', {
      type: 'button',
      className: 'ohv-btn ohv-btn--ghost',
      'data-action': 'close-drawer',
      'aria-label': 'Close H3 Archive Vault', // i18n-ignore: O.L.I.V. H3 vault
      textContent: 'CLOSE', // i18n-ignore: O.L.I.V. H3 vault
    });
    head.append(titleWrap, closeBtn);

    const body = createOlivNode(doc, 'div', { className: 'ohv-body' });

    const controlsRow = createOlivNode(doc, 'div', { className: 'ohv-row' });
    const toggleBtn = createOlivNode(doc, 'button', {
      id: 'oliv-h3-vault-toggle-btn',
      type: 'button',
      className: 'ohv-btn ohv-btn--gold',
      'data-action': 'toggle-layer',
      'aria-pressed': 'false',
      textContent: '3D H3 Vault Layer: OFF', // i18n-ignore: O.L.I.V. H3 vault
    });
    const probePmtilesBtn = createOlivNode(doc, 'button', {
      id: 'oliv-h3-vault-pmtiles-btn',
      type: 'button',
      className: 'ohv-btn',
      'data-action': 'probe-pmtiles',
      textContent: 'Verify PMTiles 206', // i18n-ignore: O.L.I.V. H3 vault
    });
    controlsRow.append(toggleBtn, probePmtilesBtn);

    const statusBox = createOlivNode(doc, 'div', {
      className: 'ohv-status',
      'data-role': 'vault-status',
      textContent:
        'Default OFF at boot (0 idle render holds). Enable to render Equal-Area H3 hex cells & clickable 3D archive nodes.', // i18n-ignore: O.L.I.V. H3 vault
    });

    const catRow = createOlivNode(doc, 'div', {
      className: 'ohv-row',
      'data-role': 'catalog-chips',
    });
    const epiRow = createOlivNode(doc, 'div', {
      className: 'ohv-row',
      'data-role': 'epistemic-chips',
    });
    for (const epi of EPISTEMIC_FILTERS) {
      epiRow.appendChild(
        createOlivNode(doc, 'button', {
          type: 'button',
          className: 'ohv-chip',
          'data-epistemic': epi,
          'aria-pressed': epi === 'ALL' ? 'true' : 'false',
          textContent: epi, // i18n-ignore: O.L.I.V. epistemic filter
        }),
      );
    }

    const listEl = createOlivNode(doc, 'div', {
      className: 'ohv-list',
      'data-role': 'node-list',
    });

    body.append(controlsRow, statusBox, catRow, epiRow, listEl);
    drawer.append(head, body);
    doc.body.appendChild(drawer);
  }

  // 2. Floating H3 Archive Dossier Card (hidden & 0x0 on boot)
  let dossier = doc.getElementById(DOSSIER_ID);
  if (!dossier) {
    dossier = createOlivNode(doc, 'aside', {
      id: DOSSIER_ID,
      role: 'dialog',
      'aria-label': 'H3 Archive Dossier Card', // i18n-ignore: O.L.I.V. H3 dossier
    });
    dossier.hidden = true;

    const dHead = createOlivNode(doc, 'div', { className: 'ohv-head' });
    const dTitleWrap = createOlivNode(doc, 'div');
    dTitleWrap.append(
      createOlivNode(doc, 'div', {
        className: 'ohv-kicker',
        textContent: 'H3 HISTORICAL ARCHIVE DOSSIER', // i18n-ignore: O.L.I.V. H3 dossier
      }),
      createOlivNode(doc, 'h4', {
        className: 'ohv-title',
        'data-role': 'dossier-title',
        textContent: 'Archive Node', // i18n-ignore: O.L.I.V. H3 dossier
      }),
    );
    const dClose = createOlivNode(doc, 'button', {
      type: 'button',
      className: 'ohv-btn ohv-btn--ghost',
      'data-action': 'close-dossier',
      'aria-label': 'Close H3 Dossier Card', // i18n-ignore: O.L.I.V. H3 dossier
      textContent: 'X', // i18n-ignore: O.L.I.V. close label
    });
    dHead.append(dTitleWrap, dClose);

    const dBody = createOlivNode(doc, 'div', {
      className: 'ohv-dossier-body',
      'data-role': 'dossier-body',
    });
    const dFoot = createOlivNode(doc, 'div', {
      className: 'ohv-row',
      style:
        'padding: 8px 14px 12px; justify-content: flex-end; border-top: 1px solid rgba(148,163,184,0.16);',
    });
    const flyBtn = createOlivNode(doc, 'button', {
      type: 'button',
      className: 'ohv-btn',
      'data-action': 'dossier-fly',
      textContent: 'Fly To Node', // i18n-ignore: O.L.I.V. H3 dossier
    });
    const ontologyBtn = createOlivNode(doc, 'button', {
      id: 'oliv-h3-dossier-open-ontology',
      type: 'button',
      className: 'ohv-btn',
      'data-action': 'dossier-ontology',
      textContent: 'Open Ontology', // i18n-ignore: O.L.I.V. H3 dossier ontology bridge
    });
    const chronosBtn = createOlivNode(doc, 'button', {
      id: 'oliv-h3-dossier-send-chronos',
      type: 'button',
      className: 'ohv-btn ohv-btn--gold',
      'data-action': 'dossier-chronos',
      textContent: 'Send to Chronos Studio', // i18n-ignore: O.L.I.V. H3 dossier
    });
    dFoot.append(flyBtn, ontologyBtn, chronosBtn);

    dossier.append(dHead, dBody, dFoot);
    doc.body.appendChild(dossier);
  }

  const getFilteredNodes = () => {
    const all = Array.isArray(catalogData?.nodes) ? catalogData.nodes : [];
    return all.filter((n) => {
      if (activeCatalog !== 'ALL' && n.catalogId !== activeCatalog)
        return false;
      if (activeEpistemic !== 'ALL' && n.epistemicBadge !== activeEpistemic) {
        return false;
      }
      return true;
    });
  };

  const sync3DOverlays = () => {
    const bridge = targetWindow.__olivRenderBridge;
    if (!layerEnabled) {
      bridge?.clearH3VaultOverlays?.();
      return 0;
    }
    const filtered = getFilteredNodes();
    const colorByCat = Object.fromEntries(
      (catalogData?.catalogs || []).map((c) => [c.id, c.color || '#00E5FF']),
    );
    const seenHex = new Set();
    const hexOutlines = [];
    for (const node of filtered) {
      const h3Cell = node.h3Res4 || resolveH3Pair(node.lat, node.lon).res4;
      if (!seenHex.has(h3Cell)) {
        seenHex.add(h3Cell);
        const boundary = h3ToBoundary(h3Cell);
        if (boundary.length === 6) {
          hexOutlines.push({
            h3Cell,
            color: colorByCat[node.catalogId] || '#00E5FF',
            boundary,
          });
        }
      }
    }
    const enrichedNodes = filtered.map((n) => ({
      ...n,
      color: colorByCat[n.catalogId] || '#00E5FF',
    }));
    return (
      bridge?.syncH3VaultOverlays?.({
        nodes: enrichedNodes,
        hexOutlines,
      }) ?? enrichedNodes.length
    );
  };

  const updateStatusText = () => {
    const box = drawer.querySelector('[data-role="vault-status"]');
    if (!box) return;
    const filtered = getFilteredNodes();
    const pmText = pmtilesStatus
      ? ` · PMTiles v${pmtilesStatus.specVersion} (${pmtilesStatus.headerBytes}B HTTP ${pmtilesStatus.httpStatus}, ${pmtilesStatus.tiles} tiles)`
      : '';
    // i18n-ignore: O.L.I.V. H3 vault status readout
    box.textContent = `Layer ${layerEnabled ? 'ON' : 'OFF'} · ${filtered.length}/${catalogData?.totalNodeCount ?? 0} H3 nodes across ${catalogData?.catalogCount ?? 7} catalogs${pmText}`;
  };

  const renderDrawerList = () => {
    const catRow = drawer.querySelector('[data-role="catalog-chips"]');
    if (catRow && catRow.childElementCount === 0 && catalogData?.catalogs) {
      const allBtn = createOlivNode(doc, 'button', {
        type: 'button',
        className: 'ohv-chip',
        'data-catalog': 'ALL',
        'aria-pressed': activeCatalog === 'ALL' ? 'true' : 'false',
        textContent: `ALL (${catalogData.totalNodeCount ?? 0})`, // i18n-ignore: O.L.I.V. H3 vault
      });
      catRow.appendChild(allBtn);
      for (const c of catalogData.catalogs) {
        catRow.appendChild(
          createOlivNode(doc, 'button', {
            type: 'button',
            className: 'ohv-chip',
            'data-catalog': c.id,
            'aria-pressed': activeCatalog === c.id ? 'true' : 'false',
            textContent: `${c.shortLabel || c.id} (${c.nodeCount})`,
          }),
        );
      }
    }
    const listEl = drawer.querySelector('[data-role="node-list"]');
    if (!listEl) return;
    listEl.textContent = '';
    const filtered = getFilteredNodes();
    const formatCleanTitle = (rawTitle, displayDate, yearVal) => {
      const t = String(rawTitle || '').trim();
      const d = String(displayDate || '').trim();
      const yInt = Number.isFinite(Number(yearVal))
        ? Math.trunc(Number(yearVal))
        : NaN;
      if (!t) return d;
      if (Number.isFinite(yInt) && Math.abs(yInt) >= 100) {
        const absY = String(Math.abs(yInt));
        const dupRe = new RegExp(`\\s*\\(${absY}(?:\\s*(?:CE|BCE))?\\)$`, 'i');
        if (dupRe.test(t)) {
          const base = t.replace(dupRe, '').trim();
          if (new RegExp(`\\b${absY}\\b`).test(base)) return base;
        }
      }
      return t;
    };
    for (const node of filtered.slice(0, 60)) {
      const btn = createOlivNode(doc, 'button', {
        type: 'button',
        className: 'ohv-item',
        'data-node-id': node.id,
      });
      btn.append(
        createOlivNode(doc, 'span', {
          className: 'ohv-item-title',
          textContent: formatCleanTitle(
            node.title,
            node.displayDate,
            node.year,
          ),
        }),
        createOlivNode(doc, 'span', {
          className: 'ohv-item-meta',
          textContent: `${node.displayDate} · [${node.epistemicBadge}] · H3 R4 ${node.h3Res4}`,
        }),
      );
      listEl.appendChild(btn);
    }
    updateStatusText();
  };

  const ensureLoaded = async () => {
    if (catalogData) return catalogData;
    const resp = await fetchImpl('/api/oliv/archives/catalogs', {
      headers: { Accept: 'application/json' },
      credentials: 'same-origin',
    });
    if (!resp || !resp.ok) {
      throw new Error(`HTTP ${resp?.status || 'ERR'}`);
    }
    catalogData = await resp.json();
    renderDrawerList();
    return catalogData;
  };

  const probePmtiles = async () => {
    const reader = createPmtilesRangeReader(
      '/api/oliv/archives/pmtiles/historical_nodes.pmtiles',
      { fetchImpl },
    );
    const hdr = await reader.getHeader();
    const tile0 = await reader.getTile(0, 0, 0);
    pmtilesStatus = {
      specVersion: hdr.specVersion,
      headerBytes: hdr.headerBytes,
      httpStatus: hdr.httpStatus,
      tiles: hdr.numTileEntries,
      tile0Features: tile0?.json?.features?.length ?? 0,
    };
    updateStatusText();
    return pmtilesStatus;
  };

  const setLayerEnabled = async (nextState) => {
    layerEnabled = Boolean(nextState);
    if (layerEnabled && !catalogData) {
      await ensureLoaded();
    }
    const toggleBtn = doc.getElementById('oliv-h3-vault-toggle-btn');
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-pressed', String(layerEnabled));
      // i18n-ignore: O.L.I.V. H3 vault toggle
      toggleBtn.textContent = layerEnabled
        ? '3D H3 Vault Layer: ON' // i18n-ignore: O.L.I.V. H3 vault toggle
        : '3D H3 Vault Layer: OFF'; // i18n-ignore: O.L.I.V. H3 vault toggle
    }
    sync3DOverlays();
    updateStatusText();
    showOlivHudToast?.(
      doc,
      layerEnabled ? 'H3 ARCHIVE VAULT LAYER ON' : 'H3 ARCHIVE VAULT LAYER OFF',
      { durationMs: 2000, tone: layerEnabled ? 'gold' : 'cyan' },
    );
    return layerEnabled;
  };

  const openDossier = (node) => {
    if (!node) return false;
    activeDossierNode = node;
    const titleEl = dossier.querySelector('[data-role="dossier-title"]');
    const bodyEl = dossier.querySelector('[data-role="dossier-body"]');
    if (titleEl) titleEl.textContent = node.title || node.id;
    if (bodyEl) {
      bodyEl.textContent = '';
      const badgeRow = createOlivNode(doc, 'div', { className: 'ohv-row' });
      badgeRow.append(
        createOlivNode(doc, 'span', {
          className: 'ohv-badge',
          textContent: node.epistemicBadge || 'ARCHIVE',
        }),
        createOlivNode(doc, 'span', {
          className: 'ohv-badge',
          textContent: node.displayDate || String(node.year || ''),
        }),
      );
      const h3Pair =
        node.h3Res4 && node.h3Res7
          ? { res4: node.h3Res4, res7: node.h3Res7 }
          : resolveH3Pair(node.lat, node.lon);
      bodyEl.append(
        badgeRow,
        createOlivNode(doc, 'div', {
          textContent: `Coords: ${Number(node.lat).toFixed(4)}, ${Number(node.lon).toFixed(4)} · H3 R4 ${h3Pair.res4} · R7 ${h3Pair.res7}`,
        }),
        createOlivNode(doc, 'div', {
          textContent: node.summary || '',
        }),
        createOlivNode(doc, 'div', {
          style: 'color:#94a3b8;font-size:9.5px;',
          textContent: `Source: ${node.primarySource || 'O.L.I.V. Reference Archive'}`,
        }),
      );
    }
    dossier.hidden = false;
    return true;
  };

  const closeDossier = () => {
    activeDossierNode = null;
    dossier.hidden = true;
  };

  const openDrawer = async () => {
    targetWindow.__olivCloseCompetingDrawers?.(DRAWER_ID);
    drawer.hidden = false;
    try {
      await ensureLoaded();
    } catch {
      updateStatusText();
    }
    return true;
  };

  const closeDrawer = () => {
    drawer.hidden = true;
  };

  const onDrawerClick = (ev) => {
    const action = ev.target
      ?.closest?.('[data-action]')
      ?.getAttribute('data-action');
    if (action === 'close-drawer') {
      closeDrawer();
      return;
    }
    if (action === 'toggle-layer') {
      void setLayerEnabled(!layerEnabled);
      return;
    }
    if (action === 'probe-pmtiles') {
      void probePmtiles().catch(() => {});
      return;
    }
    const catEl = ev.target?.closest?.('[data-catalog]');
    if (catEl) {
      activeCatalog = catEl.getAttribute('data-catalog') || 'ALL';
      for (const chip of drawer.querySelectorAll('[data-catalog]')) {
        chip.setAttribute(
          'aria-pressed',
          String(chip.getAttribute('data-catalog') === activeCatalog),
        );
      }
      renderDrawerList();
      if (layerEnabled) sync3DOverlays();
      return;
    }
    const epiEl = ev.target?.closest?.('[data-epistemic]');
    if (epiEl) {
      activeEpistemic = epiEl.getAttribute('data-epistemic') || 'ALL';
      for (const chip of drawer.querySelectorAll('[data-epistemic]')) {
        chip.setAttribute(
          'aria-pressed',
          String(chip.getAttribute('data-epistemic') === activeEpistemic),
        );
      }
      renderDrawerList();
      if (layerEnabled) sync3DOverlays();
      return;
    }
    const nodeBtn = ev.target?.closest?.('[data-node-id]');
    if (nodeBtn) {
      const nid = nodeBtn.getAttribute('data-node-id');
      const found = (catalogData?.nodes || []).find((n) => n.id === nid);
      if (found) openDossier(found);
    }
  };

  const onDossierClick = (ev) => {
    const action = ev.target
      ?.closest?.('[data-action]')
      ?.getAttribute('data-action');
    if (action === 'close-dossier') {
      closeDossier();
      return;
    }
    if (!activeDossierNode) return;
    if (action === 'dossier-fly') {
      const bridge = targetWindow.__olivRenderBridge;
      if (typeof bridge?.flyToDegrees === 'function') {
        bridge.flyToDegrees({
          lat: activeDossierNode.lat,
          lon: activeDossierNode.lon,
          height: 450_000,
          duration: 1.1,
        });
      } else {
        bridge?.flyTo?.({
          lat: activeDossierNode.lat,
          lon: activeDossierNode.lon,
          height: 450_000,
          duration: 1.1,
        });
      }
      return;
    }
    if (action === 'dossier-ontology') {
      const node = activeDossierNode;
      const h3Pair = resolveH3Pair(node.lat, node.lon);
      closeDossier();
      closeDrawer();
      void targetWindow.olivOntologyGraph?.open?.({
        lat: node.lat,
        lon: node.lon,
        label: node.title,
        h3Res4: node.h3Res4 || h3Pair.res4,
      });
      return;
    }
    if (action === 'dossier-chronos') {
      const node = activeDossierNode;
      const h3Pair = resolveH3Pair(node.lat, node.lon);
      const payload = {
        lat: node.lat,
        lon: node.lon,
        label: node.title,
        h3Res4: node.h3Res4 || h3Pair.res4,
        h3Res7: node.h3Res7 || h3Pair.res7,
        eventDate: node.eventDateIso || '',
        archiveNode: { ...node, distanceKm: 0 },
        source: 'h3_archive_dossier',
      };
      closeDossier();
      closeDrawer();
      dispatchOpenChronos(targetWindow, payload);
    }
  };

  const onArchivePicked = (ev) => {
    if (ev?.detail) openDossier(ev.detail);
  };

  const onChronosLoadPin = () => {
    closeDossier();
    closeDrawer();
  };

  const onKeyDown = (ev) => {
    if (ev.key !== 'Escape') return;
    if (!dossier.hidden) closeDossier();
    else if (!drawer.hidden) closeDrawer();
  };

  drawer.addEventListener('click', onDrawerClick);
  dossier.addEventListener('click', onDossierClick);
  targetWindow.addEventListener?.('oliv:h3-archive-picked', onArchivePicked);
  targetWindow.addEventListener?.('oliv:chronos-load-pin', onChronosLoadPin);
  doc.addEventListener('keydown', onKeyDown);

  const api = {
    openDrawer,
    closeDrawer,
    openDossier,
    closeDossier,
    setLayerEnabled,
    probePmtiles,
    isLayerEnabled: () => layerEnabled,
    isDrawerOpen: () => !drawer.hidden,
    isDossierOpen: () => !dossier.hidden,
    getCatalogData: () => catalogData,
    disconnect() {
      layerEnabled = false;
      closeDossier();
      closeDrawer();
      targetWindow.__olivRenderBridge?.clearH3VaultOverlays?.();
      drawer.removeEventListener('click', onDrawerClick);
      dossier.removeEventListener('click', onDossierClick);
      targetWindow.removeEventListener?.(
        'oliv:h3-archive-picked',
        onArchivePicked,
      );
      targetWindow.removeEventListener?.(
        'oliv:chronos-load-pin',
        onChronosLoadPin,
      );
      doc.removeEventListener('keydown', onKeyDown);
      drawer.remove();
      dossier.remove();
      delete targetWindow[VAULT_SYMBOL];
      if (targetWindow.olivH3Vault === api) {
        delete targetWindow.olivH3Vault;
      }
    },
  };

  targetWindow[VAULT_SYMBOL] = api;
  targetWindow.olivH3Vault = api;
  return api;
}
