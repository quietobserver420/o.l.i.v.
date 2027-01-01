/**
 * Phase 3B.3 — Object Ontology Constellation Drawer & 3D Globe Geodesic Arcs
 * (`src/oliv/ontologyDrawer.mjs`).
 *
 * Pure browser ES module (`0x0` closed-boot DOM footprint, lazy `/api/oliv/ontology/subgraph`
 * fetch strictly on user open/recenter, ZERO cold-boot network traffic, ZERO
 * `cesium` imports — all 3D globe link arcs route cleanly through
 * `window.__olivRenderBridge.syncOntologyGlobeArcs`).
 */

import { createOlivNode } from './domKit.mjs';
import {
  ONTOLOGY_CLASS_ORDER,
  ONTOLOGY_NODE_CLASSES,
  OlivOntologyGraph,
} from './ontologyGraphEngine.mjs';
import { createOntologyConstellationRenderer } from './ontologyWebglRenderer.mjs';

const ONTOLOGY_SYMBOL = Symbol.for('oliv.ontologyDrawerInstalled');
const STYLE_ID = 'oliv-ontology-drawer-style';
const DRAWER_ID = 'oliv-ontology-drawer';

const DEFAULT_MALLALA_LAT = -34.4385;
const DEFAULT_MALLALA_LON = 138.5117;

const ONTOLOGY_STYLES = `
#oliv-ontology-drawer[hidden] {
  display: none !important;
  width: 0 !important;
  height: 0 !important;
}
#oliv-ontology-drawer {
  position: fixed;
  right: 14px;
  bottom: 20px;
  z-index: 1298;
  width: min(500px, calc(100vw - 24px));
  max-height: min(84vh, 720px);
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border-radius: 14px;
  border: 1px solid rgba(0, 229, 255, 0.34);
  background: rgba(8, 12, 20, 0.96);
  color: #e2e8f0;
  font: 500 11px/1.38 var(--font-mono, ui-monospace, monospace);
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.72);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  box-sizing: border-box;
  overflow-y: auto;
  overscroll-behavior: contain;
}
@media (max-width: 767.98px) {
  #oliv-ontology-drawer {
    left: 10px;
    right: 10px;
    bottom: 60px;
    width: auto;
    max-height: calc(100dvh - 168px);
    overflow-y: auto;
    padding-bottom: 16px;
    overscroll-behavior: contain;
  }
}
.oliv-onto-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  border-bottom: 1px solid rgba(0, 229, 255, 0.22);
  padding-bottom: 8px;
}
.oliv-onto-kicker {
  font-size: 9px;
  letter-spacing: 0.11em;
  color: #d4af37;
  text-transform: uppercase;
}
.oliv-onto-title {
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.05em;
  color: #f8fafc;
}
.oliv-onto-head-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}
.oliv-onto-btn {
  border-radius: 7px;
  border: 1px solid rgba(0, 229, 255, 0.34);
  background: rgba(12, 22, 38, 0.92);
  color: #e2e8f0;
  font: 700 10px/1.2 var(--font-mono, ui-monospace, monospace);
  padding: 5px 8px;
  cursor: pointer;
}
.oliv-onto-btn[aria-pressed='true'] {
  border-color: rgba(250, 204, 21, 0.85);
  background: rgba(250, 204, 21, 0.18);
  color: #fef08a;
}
.oliv-onto-btn[data-tone='gold'] {
  border-color: rgba(212, 175, 55, 0.56);
  color: #fde68a;
}
.oliv-onto-btn[data-tone='cyan'] {
  border-color: rgba(0, 229, 255, 0.58);
  color: #67e8f9;
}
.oliv-onto-btn:disabled {
  opacity: 0.42;
  pointer-events: none;
}
.oliv-onto-meta-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: 10px;
  color: #94a3b8;
  background: rgba(15, 23, 42, 0.72);
  border: 1px solid rgba(148, 163, 184, 0.18);
  border-radius: 8px;
  padding: 6px 8px;
}
.oliv-onto-meta-strip strong {
  color: #00e5ff;
}
.oliv-onto-classes {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
.oliv-onto-class-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 7px;
  border-radius: 999px;
  border: 1px solid rgba(148, 163, 184, 0.3);
  background: rgba(15, 23, 42, 0.76);
  color: #e2e8f0;
  font: 700 9.5px/1.1 var(--font-mono, ui-monospace, monospace);
  cursor: pointer;
}
.oliv-onto-class-pill[aria-pressed='false'] {
  opacity: 0.42;
}
.oliv-onto-swatch {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  display: inline-block;
  flex: none;
}
.oliv-onto-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
#oliv-ontology-stage {
  position: relative;
  width: 100%;
  height: 260px;
  min-height: 220px;
  border-radius: 10px;
  border: 1px solid rgba(0, 229, 255, 0.28);
  background: radial-gradient(circle at 50% 45%, #0c172b 0%, #050911 100%);
  overflow: hidden;
  touch-action: none;
  box-sizing: border-box;
}
@media (max-width: 767.98px) {
  #oliv-ontology-stage {
    height: 220px;
    min-height: 200px;
  }
}
#oliv-ontology-path-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 6px 8px;
  border-radius: 8px;
  border: 1px solid rgba(250, 204, 21, 0.52);
  background: rgba(250, 204, 21, 0.1);
  color: #fef08a;
  font-size: 10px;
  overflow-wrap: anywhere;
}
#oliv-ontology-path-banner[hidden] {
  display: none !important;
}
#oliv-ontology-node-pills {
  display: flex;
  flex-wrap: nowrap;
  gap: 5px;
  overflow-x: auto;
  padding-bottom: 2px;
  -webkit-overflow-scrolling: touch;
}
.oliv-onto-node-chip {
  flex: 0 0 auto;
  border-radius: 999px;
  border: 1px solid rgba(148, 163, 184, 0.28);
  background: rgba(15, 23, 42, 0.78);
  color: #cbd5e1;
  font: 600 9.5px/1.15 var(--font-mono, ui-monospace, monospace);
  padding: 4px 8px;
  cursor: pointer;
  white-space: nowrap;
}
.oliv-onto-node-chip[aria-pressed='true'] {
  border-color: #00e5ff;
  background: rgba(0, 229, 255, 0.16);
  color: #f8fafc;
}
#oliv-ontology-node-card {
  border-radius: 10px;
  border: 1px solid rgba(0, 229, 255, 0.28);
  background: rgba(10, 18, 32, 0.9);
  padding: 9px 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.oliv-onto-card-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.oliv-onto-card-title {
  font-size: 11.5px;
  font-weight: 700;
  color: #f8fafc;
  overflow-wrap: anywhere;
}
.oliv-onto-badge {
  display: inline-block;
  border-radius: 5px;
  padding: 2px 6px;
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.04em;
  border: 1px solid rgba(0, 229, 255, 0.35);
  color: #67e8f9;
  background: rgba(0, 229, 255, 0.1);
}
.oliv-onto-card-summary {
  font-size: 10px;
  color: #cbd5e1;
  overflow-wrap: anywhere;
}
.oliv-onto-card-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
`;

export function installOntologyDrawer(targetWindow = globalThis) {
  if (!targetWindow || !targetWindow.document) return null;
  if (targetWindow[ONTOLOGY_SYMBOL]) return targetWindow[ONTOLOGY_SYMBOL];

  const doc = targetWindow.document;
  let isOpen = false;
  let disposed = false;
  let loading = false;
  let lastError = null;
  let lastPayload = null;
  let activeGraph = null;
  let selectedNodeKey = null;
  let traceMode = false;
  let traceSourceKey = null;
  let activePath = null;
  let globeArcsEnabled = false;
  let visibleClasses = new Set(ONTOLOGY_CLASS_ORDER);
  let renderer = null;
  let lastQuery = {
    lat: DEFAULT_MALLALA_LAT,
    lon: DEFAULT_MALLALA_LON,
    label: 'Mallala HQ (SA)', // i18n-ignore: O.L.I.V. default anchor label
    h3Res4: null,
    targetYear: 2040,
    epicenter: 1971,
    kHop: 2,
  };

  let refs = {};

  const ensureStyles = () => {
    if (!doc.head || doc.getElementById(STYLE_ID)) return;
    const style = doc.createElement('style');
    style.id = STYLE_ID;
    style.textContent = ONTOLOGY_STYLES;
    doc.head.appendChild(style);
  };

  const sync3DGlobeArcs = () => {
    const bridge = targetWindow.__olivRenderBridge;
    if (!bridge) return 0;
    if (!globeArcsEnabled || !lastPayload?.globeArcs) {
      bridge.clearOntologyGlobeArcs?.();
      return 0;
    }
    const filteredNodes = (lastPayload.globeArcs.nodes || []).filter((n) =>
      visibleClasses.has(n.nodeClass),
    );
    const keepKeys = new Set(filteredNodes.map((n) => String(n.key)));
    const filteredLinks = (lastPayload.globeArcs.links || []).filter(
      (l) => keepKeys.has(String(l.source)) && keepKeys.has(String(l.target)),
    );
    return (
      bridge.syncOntologyGlobeArcs?.({
        anchor: lastPayload.globeArcs.anchor,
        nodes: filteredNodes,
        links: filteredLinks,
        highlightedPathNodeIds: activePath?.found ? activePath.nodes : null,
      }) || 0
    );
  };

  const renderPathBanner = () => {
    const banner = refs.pathBanner;
    if (!banner) return;
    if (!activePath || !activePath.found) {
      banner.hidden = true;
      banner.textContent = '';
      return;
    }
    banner.hidden = false;
    banner.textContent = '';
    const labels = activePath.nodes.map((k) => {
      const attrs = activeGraph?.getNodeAttributes?.(k);
      return attrs?.shortLabel || attrs?.label || k;
    });
    const text = doc.createElement('span');
    // i18n-ignore: O.L.I.V. shortest-path chain readout
    text.textContent = `SHORTEST PATH (${activePath.hopCount} hops · w=${activePath.totalWeight}): ${labels.join(' → ')}`;
    const clearBtn = createOlivNode(doc, 'button', {
      type: 'button',
      className: 'oliv-onto-btn',
      textContent: 'Clear Path', // i18n-ignore: O.L.I.V. ontology button
    });
    clearBtn.addEventListener('click', () => {
      clearShortestPath();
    });
    banner.append(text, clearBtn);
  };

  const renderNodeCard = () => {
    const card = refs.nodeCard;
    if (!card) return;
    card.textContent = '';

    if (loading) {
      const msg = doc.createElement('div');
      msg.className = 'oliv-onto-card-summary';
      msg.textContent =
        // i18n-ignore: O.L.I.V. loading status
        'Synthesizing 6-class spatio-temporal Object Ontology constellation...';
      card.appendChild(msg);
      return;
    }
    if (lastError) {
      const msg = doc.createElement('div');
      msg.className = 'oliv-onto-card-summary';
      msg.style.color = '#fda4af';
      // i18n-ignore: O.L.I.V. error text
      msg.textContent = `Ontology query error: ${lastError}`;
      card.appendChild(msg);
      return;
    }
    if (
      !activeGraph ||
      !selectedNodeKey ||
      !activeGraph.hasNode(selectedNodeKey)
    ) {
      const msg = doc.createElement('div');
      msg.className = 'oliv-onto-card-summary';
      msg.textContent =
        // i18n-ignore: O.L.I.V. prompt text
        'Select any node in the constellation to inspect links and actions.';
      card.appendChild(msg);
      return;
    }

    const attrs = activeGraph.getNodeAttributes(selectedNodeKey) || {};
    const clsMeta =
      ONTOLOGY_NODE_CLASSES[attrs.nodeClass] || ONTOLOGY_NODE_CLASSES.H3_CELL;
    const head = doc.createElement('div');
    head.className = 'oliv-onto-card-head';
    const dedupeYearSuffix = (rawLabel, yearVal) => {
      const label = String(rawLabel || '').trim();
      const yInt = Number.isFinite(Number(yearVal))
        ? Math.trunc(Number(yearVal))
        : NaN;
      if (!label || !Number.isFinite(yInt) || Math.abs(yInt) < 100) {
        return label;
      }
      const absY = String(Math.abs(yInt));
      const trailingRe = new RegExp(
        `\\s*\\(${absY}(?:\\s*(?:CE|BCE))?\\)$`,
        'i',
      );
      if (trailingRe.test(label)) {
        const prefix = label.replace(trailingRe, '').trim();
        if (new RegExp(`\\b${absY}\\b`).test(prefix)) {
          return prefix;
        }
      }
      return label;
    };
    const title = doc.createElement('div');
    title.className = 'oliv-onto-card-title';
    title.textContent = dedupeYearSuffix(
      attrs.label || selectedNodeKey,
      attrs.year,
    );
    const badges = doc.createElement('div');
    badges.style.display = 'inline-flex';
    badges.style.gap = '4px';
    badges.style.flexWrap = 'wrap';
    const clsBadge = doc.createElement('span');
    clsBadge.className = 'oliv-onto-badge';
    clsBadge.style.borderColor = clsMeta.color;
    clsBadge.style.color = clsMeta.color;
    clsBadge.textContent = clsMeta.label;
    badges.appendChild(clsBadge);
    if (attrs.epistemicBadge) {
      const ep = doc.createElement('span');
      ep.className = 'oliv-onto-badge';
      ep.textContent = String(attrs.epistemicBadge);
      badges.appendChild(ep);
    }
    head.append(title, badges);

    const summary = doc.createElement('div');
    summary.className = 'oliv-onto-card-summary';
    const hasCoords =
      Number.isFinite(Number(attrs.lat)) && Number.isFinite(Number(attrs.lon));
    const coordStr = hasCoords
      ? `${Number(attrs.lat).toFixed(4)}, ${Number(attrs.lon).toFixed(4)}`
      : 'Non-geodetic / temporal node'; // i18n-ignore: O.L.I.V. node metadata
    const deg = activeGraph.degree(selectedNodeKey);
    const cent = Number(attrs.centrality ?? 0).toFixed(3);
    // i18n-ignore: O.L.I.V. node metadata line
    summary.textContent = `${attrs.summary || clsMeta.label} · ${coordStr} · deg=${deg} · centrality=${cent}`;

    const actions = doc.createElement('div');
    actions.className = 'oliv-onto-card-actions';

    const flyBtn = createOlivNode(doc, 'button', {
      id: 'oliv-ontology-action-fly',
      type: 'button',
      className: 'oliv-onto-btn',
      textContent: 'Fly 3D Globe to Node', // i18n-ignore: O.L.I.V. ontology action
    });
    flyBtn.setAttribute('data-tone', 'cyan');
    flyBtn.disabled = !hasCoords;
    flyBtn.addEventListener('click', () => {
      if (!hasCoords) return;
      targetWindow.__olivRenderBridge?.flyToPoint?.({
        lat: Number(attrs.lat),
        lon: Number(attrs.lon),
        heightM: attrs.isAnchor ? 35_000 : 120_000,
      });
    });

    const recenterBtn = createOlivNode(doc, 'button', {
      id: 'oliv-ontology-action-recenter',
      type: 'button',
      className: 'oliv-onto-btn',
      textContent: 'Re-Center Ontology Here', // i18n-ignore: O.L.I.V. ontology action
    });
    recenterBtn.setAttribute('data-tone', 'gold');
    recenterBtn.addEventListener('click', () => {
      void recenter({
        lat: hasCoords ? Number(attrs.lat) : lastQuery.lat,
        lon: hasCoords ? Number(attrs.lon) : lastQuery.lon,
        label: String(attrs.label || lastQuery.label),
        h3Res4: attrs.h3Res4 || null,
        targetYear: Number.isFinite(Number(attrs.year))
          ? Number(attrs.year)
          : lastQuery.targetYear,
        epicenter: lastQuery.epicenter,
      });
    });

    const chronosBtn = createOlivNode(doc, 'button', {
      id: 'oliv-ontology-action-chronos',
      type: 'button',
      className: 'oliv-onto-btn',
      textContent: 'Send to Chronos Studio', // i18n-ignore: O.L.I.V. ontology action
    });
    chronosBtn.addEventListener('click', () => {
      close();
      if (hasCoords && targetWindow.olivChronosStudio?.openWithCoordinates) {
        void targetWindow.olivChronosStudio.openWithCoordinates({
          lat: Number(attrs.lat),
          lon: Number(attrs.lon),
          label: String(attrs.label || 'Ontology Node'),
        });
      } else {
        void targetWindow.olivChronosStudio?.open?.('ophis');
      }
    });

    const scrubberBtn = createOlivNode(doc, 'button', {
      id: 'oliv-ontology-action-scrubber',
      type: 'button',
      className: 'oliv-onto-btn',
      textContent: 'Mirror in 4D Scrubber', // i18n-ignore: O.L.I.V. ontology action
    });
    scrubberBtn.addEventListener('click', () => {
      close();
      void targetWindow.olivSimulacrumScrubber?.open?.().then(() => {
        const y = Number(attrs.year);
        if (Number.isFinite(y) && y >= 1950 && y <= 2150) {
          targetWindow.olivSimulacrumScrubber?.setForwardYear?.(Math.round(y));
        }
      });
    });

    const anchorKey = lastPayload?.anchorKey;
    const traceFromAnchorBtn = createOlivNode(doc, 'button', {
      id: 'oliv-ontology-action-trace-anchor',
      type: 'button',
      className: 'oliv-onto-btn',
      textContent: 'Trace Path from Anchor', // i18n-ignore: O.L.I.V. ontology action
    });
    traceFromAnchorBtn.disabled = !anchorKey || anchorKey === selectedNodeKey;
    traceFromAnchorBtn.addEventListener('click', () => {
      if (anchorKey && selectedNodeKey) {
        traceShortestPath(anchorKey, selectedNodeKey);
      }
    });

    actions.append(
      flyBtn,
      recenterBtn,
      chronosBtn,
      scrubberBtn,
      traceFromAnchorBtn,
    );
    card.append(head, summary, actions);
  };

  const renderNodeChips = () => {
    const strip = refs.nodePills;
    if (!strip || !activeGraph) return;
    strip.textContent = '';
    const keys = activeGraph
      .nodes()
      .filter((k) => {
        const attrs = activeGraph.getNodeAttributes(k);
        return attrs && visibleClasses.has(attrs.nodeClass);
      })
      .slice(0, 18);

    for (const k of keys) {
      const attrs = activeGraph.getNodeAttributes(k);
      const chip = createOlivNode(doc, 'button', {
        type: 'button',
        className: 'oliv-onto-node-chip',
        textContent: String(attrs?.shortLabel || attrs?.label || k),
      });
      chip.setAttribute('data-node-key', k);
      chip.setAttribute('aria-pressed', String(k === selectedNodeKey));
      chip.addEventListener('click', () => {
        handleNodeInteraction(k);
      });
      strip.appendChild(chip);
    }
  };

  const renderClassPills = () => {
    const row = refs.classRow;
    if (!row) return;
    row.textContent = '';
    const counts = lastPayload?.classCounts || {};
    for (const clsId of ONTOLOGY_CLASS_ORDER) {
      const meta = ONTOLOGY_NODE_CLASSES[clsId];
      const active = visibleClasses.has(clsId);
      const pill = createOlivNode(doc, 'button', {
        id: `oliv-ontology-class-${clsId}`,
        type: 'button',
        className: 'oliv-onto-class-pill',
      });
      pill.setAttribute('aria-pressed', String(active));
      const sw = doc.createElement('span');
      sw.className = 'oliv-onto-swatch';
      sw.style.background = meta.color;
      const lbl = doc.createElement('span');
      lbl.textContent = `${meta.shortLabel} (${counts[clsId] ?? 0})`;
      pill.append(sw, lbl);
      pill.addEventListener('click', () => {
        setClassVisible(clsId, !visibleClasses.has(clsId));
      });
      row.appendChild(pill);
    }
  };

  const renderMetaStrip = () => {
    const strip = refs.metaStrip;
    if (!strip) return;
    const stats = renderer?.getStats?.() || {};
    const backend = String(stats.renderBackend || 'canvas2d').toUpperCase();
    const anchor = lastPayload?.anchor;
    strip.textContent = '';
    const left = doc.createElement('span');
    if (anchor) {
      const strong = doc.createElement('strong');
      strong.textContent = anchor.label;
      left.append(
        strong,
        // i18n-ignore: O.L.I.V. ontology summary bar
        doc.createTextNode(
          ` · H3 ${anchor.h3Res4} · T=${anchor.targetYear} / E=${anchor.epicenter}`,
        ),
      );
    } else {
      // i18n-ignore: O.L.I.V. ontology summary bar
      left.textContent = 'Ready · Select an anchor to synthesize ontology';
    }
    const right = doc.createElement('span');
    // i18n-ignore: O.L.I.V. ontology node/edge stats
    right.textContent = `${lastPayload?.nodeCount ?? 0} nodes · ${lastPayload?.edgeCount ?? 0} edges · ${backend}`;
    strip.append(left, right);
  };

  const syncToolbarStates = () => {
    if (refs.traceToggle) {
      refs.traceToggle.setAttribute('aria-pressed', String(traceMode));
      // i18n-ignore: O.L.I.V. shortest-path toggle label
      refs.traceToggle.textContent = traceMode
        ? traceSourceKey
          ? 'Trace Path: PICK TARGET'
          : 'Trace Path: PICK START'
        : 'Trace Path: OFF';
    }
    if (refs.globeArcsToggle) {
      refs.globeArcsToggle.setAttribute(
        'aria-pressed',
        String(globeArcsEnabled),
      );
      // i18n-ignore: O.L.I.V. 3D globe arcs toggle
      refs.globeArcsToggle.textContent = globeArcsEnabled
        ? '3D Globe Link Arcs: ON'
        : '3D Globe Link Arcs: OFF';
    }
  };

  const handleNodeInteraction = (nodeKey) => {
    if (!activeGraph || !activeGraph.hasNode(nodeKey)) return;
    if (traceMode) {
      if (!traceSourceKey) {
        traceSourceKey = String(nodeKey);
        selectedNodeKey = traceSourceKey;
        renderer?.setSelectedNode(selectedNodeKey);
        syncToolbarStates();
        renderNodeChips();
        renderNodeCard();
        return;
      }
      const src = traceSourceKey;
      traceSourceKey = null;
      traceMode = false;
      selectedNodeKey = String(nodeKey);
      traceShortestPath(src, nodeKey);
      syncToolbarStates();
      return;
    }
    selectNode(nodeKey);
  };

  const ensureDrawerDom = () => {
    ensureStyles();
    let root = doc.getElementById(DRAWER_ID);
    if (root) return root;

    root = doc.createElement('section');
    root.id = DRAWER_ID;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', 'O.L.I.V. Object Ontology Constellation'); // i18n-ignore: O.L.I.V. ontology dialog
    root.hidden = true;

    const head = doc.createElement('div');
    head.className = 'oliv-onto-head';
    const titleWrap = doc.createElement('div');
    const kicker = doc.createElement('div');
    kicker.className = 'oliv-onto-kicker';
    // i18n-ignore: O.L.I.V. ontology kicker
    kicker.textContent = 'PHASE 3B.3 · WEBGL2 / HIDPI OBJECT ONTOLOGY';
    const title = doc.createElement('div');
    title.className = 'oliv-onto-title';
    // i18n-ignore: O.L.I.V. ontology title
    title.textContent = 'OBJECT ONTOLOGY CONSTELLATION';
    titleWrap.append(kicker, title);

    const headActions = doc.createElement('div');
    headActions.className = 'oliv-onto-head-actions';

    const guideBtn = createOlivNode(doc, 'button', {
      id: 'oliv-ontology-guide-btn',
      type: 'button',
      className: 'oliv-onto-btn',
      textContent: '? Guide', // i18n-ignore: O.L.I.V. Quick Guide button
    });
    guideBtn.setAttribute('data-tone', 'gold');
    guideBtn.addEventListener('click', () => {
      void targetWindow.olivQuickGuide?.open?.('ontology');
    });

    const closeBtn = createOlivNode(doc, 'button', {
      id: 'oliv-ontology-close-btn',
      type: 'button',
      className: 'oliv-onto-btn',
      textContent: 'Close', // i18n-ignore: O.L.I.V. close button
    });
    closeBtn.addEventListener('click', () => close());
    headActions.append(guideBtn, closeBtn);
    head.append(titleWrap, headActions);

    const metaStrip = doc.createElement('div');
    metaStrip.className = 'oliv-onto-meta-strip';
    metaStrip.id = 'oliv-ontology-meta-strip';

    const classRow = doc.createElement('div');
    classRow.className = 'oliv-onto-classes';
    classRow.id = 'oliv-ontology-class-filters';

    const toolbar = doc.createElement('div');
    toolbar.className = 'oliv-onto-toolbar';

    const traceToggle = createOlivNode(doc, 'button', {
      id: 'oliv-ontology-trace-toggle',
      type: 'button',
      className: 'oliv-onto-btn',
      textContent: 'Trace Path: OFF', // i18n-ignore: O.L.I.V. trace toggle
    });
    traceToggle.setAttribute('aria-pressed', 'false');
    traceToggle.addEventListener('click', () => {
      traceMode = !traceMode;
      traceSourceKey = traceMode ? selectedNodeKey || null : null;
      syncToolbarStates();
    });

    const globeArcsToggle = createOlivNode(doc, 'button', {
      id: 'oliv-ontology-globe-arcs-toggle',
      type: 'button',
      className: 'oliv-onto-btn',
      textContent: '3D Globe Link Arcs: OFF', // i18n-ignore: O.L.I.V. 3D globe arcs toggle
    });
    globeArcsToggle.setAttribute('data-tone', 'cyan');
    globeArcsToggle.setAttribute('aria-pressed', 'false');
    globeArcsToggle.addEventListener('click', () => {
      setGlobeArcsEnabled(!globeArcsEnabled);
    });

    const resetBtn = createOlivNode(doc, 'button', {
      id: 'oliv-ontology-reset-view',
      type: 'button',
      className: 'oliv-onto-btn',
      textContent: 'Reset View', // i18n-ignore: O.L.I.V. reset view button
    });
    resetBtn.addEventListener('click', () => {
      renderer?.resetView?.();
    });

    const exportBtn = createOlivNode(doc, 'button', {
      id: 'oliv-ontology-export-json',
      type: 'button',
      className: 'oliv-onto-btn',
      textContent: 'Export Graphology JSON', // i18n-ignore: O.L.I.V. export button
    });
    exportBtn.addEventListener('click', () => {
      downloadGraphologyJson();
    });

    toolbar.append(traceToggle, globeArcsToggle, resetBtn, exportBtn);

    const stage = doc.createElement('div');
    stage.id = 'oliv-ontology-stage';

    const pathBanner = doc.createElement('div');
    pathBanner.id = 'oliv-ontology-path-banner';
    pathBanner.hidden = true;

    const nodePills = doc.createElement('div');
    nodePills.id = 'oliv-ontology-node-pills';

    const nodeCard = doc.createElement('div');
    nodeCard.id = 'oliv-ontology-node-card';

    root.append(
      head,
      metaStrip,
      classRow,
      toolbar,
      stage,
      pathBanner,
      nodePills,
      nodeCard,
    );
    doc.body.appendChild(root);

    refs = {
      root,
      metaStrip,
      classRow,
      traceToggle,
      globeArcsToggle,
      stage,
      pathBanner,
      nodePills,
      nodeCard,
    };

    renderer = createOntologyConstellationRenderer(stage, {
      targetWindow,
      onSelectNode: (nodeKey) => handleNodeInteraction(nodeKey),
    });

    renderMetaStrip();
    renderClassPills();
    renderNodeCard();
    syncToolbarStates();
    return root;
  };

  const fetchSubgraph = async (query = {}) => {
    const pin = targetWindow.olivChronosStudio?.getLastPinnedCoordinates?.();
    const merged = {
      lat: Number.isFinite(Number(query.lat))
        ? Number(query.lat)
        : Number.isFinite(Number(pin?.lat))
          ? Number(pin.lat)
          : lastQuery.lat,
      lon: Number.isFinite(Number(query.lon))
        ? Number(query.lon)
        : Number.isFinite(Number(pin?.lon))
          ? Number(pin.lon)
          : lastQuery.lon,
      label:
        String(query.label || '').trim() ||
        String(pin?.label || '').trim() ||
        lastQuery.label,
      h3Res4: query.h3Res4 || null,
      targetYear: Number.isFinite(Number(query.targetYear))
        ? Number(query.targetYear)
        : lastQuery.targetYear,
      epicenter: Number.isFinite(Number(query.epicenter))
        ? Number(query.epicenter)
        : lastQuery.epicenter,
      kHop: Number.isFinite(Number(query.kHop)) ? Number(query.kHop) : 2,
    };
    lastQuery = merged;
    loading = true;
    lastError = null;
    renderNodeCard();

    const scriptoriumRecords =
      targetWindow.olivChronosStudio?.getScriptoriumRecords?.() || [];

    try {
      const res = await targetWindow.fetch('/api/oliv/ontology/subgraph', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          ...merged,
          scriptoriumRecords,
        }),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      if (!data || !data.graphology) {
        throw new Error('Malformed ontology subgraph response');
      }
      lastPayload = data;
      activeGraph = OlivOntologyGraph.importGraphologyJson(data.graphology);
      selectedNodeKey = data.anchorKey || activeGraph.nodes()[0] || null;
      activePath = null;
      traceMode = false;
      traceSourceKey = null;
      loading = false;

      renderer?.setVisibleClasses(visibleClasses);
      renderer?.setHighlightedPath(null);
      renderer?.setSelectedNode(selectedNodeKey);
      renderer?.setGraphData(data.graphology, { animate: true });

      renderMetaStrip();
      renderClassPills();
      renderPathBanner();
      renderNodeChips();
      renderNodeCard();
      syncToolbarStates();
      if (globeArcsEnabled) {
        sync3DGlobeArcs();
      }
      return data;
    } catch (err) {
      loading = false;
      // i18n-ignore: O.L.I.V. error fallback
      lastError = err?.message || 'Failed to load ontology graph';
      renderMetaStrip();
      renderNodeCard();
      return null;
    }
  };

  const selectNode = (nodeKey) => {
    if (!activeGraph || !activeGraph.hasNode(nodeKey)) return null;
    selectedNodeKey = String(nodeKey);
    renderer?.setSelectedNode(selectedNodeKey);
    renderNodeChips();
    renderNodeCard();
    return activeGraph.getNodeAttributes(selectedNodeKey);
  };

  const traceShortestPath = (sourceKey, targetKey) => {
    if (!activeGraph) return null;
    const result = activeGraph.shortestOntologyPath(sourceKey, targetKey);
    activePath = result?.found ? result : null;
    renderer?.setHighlightedPath(activePath);
    if (result?.found && targetKey && activeGraph.hasNode(targetKey)) {
      selectedNodeKey = String(targetKey);
      renderer?.setSelectedNode(selectedNodeKey);
    }
    renderPathBanner();
    renderNodeChips();
    renderNodeCard();
    if (globeArcsEnabled) {
      sync3DGlobeArcs();
    }
    return result;
  };

  const clearShortestPath = () => {
    activePath = null;
    traceMode = false;
    traceSourceKey = null;
    renderer?.setHighlightedPath(null);
    renderPathBanner();
    syncToolbarStates();
    if (globeArcsEnabled) {
      sync3DGlobeArcs();
    }
  };

  const setClassVisible = (nodeClass, visible) => {
    if (!ONTOLOGY_NODE_CLASSES[nodeClass]) return;
    if (visible) visibleClasses.add(nodeClass);
    else if (visibleClasses.size > 1) visibleClasses.delete(nodeClass);
    renderer?.setVisibleClasses(visibleClasses);
    renderClassPills();
    renderNodeChips();
    if (globeArcsEnabled) {
      sync3DGlobeArcs();
    }
  };

  const setGlobeArcsEnabled = (enabled) => {
    globeArcsEnabled = Boolean(enabled);
    syncToolbarStates();
    return sync3DGlobeArcs();
  };

  const exportGraphologyJson = () => {
    if (activeGraph) return activeGraph.exportGraphologyJson();
    return lastPayload?.graphology || null;
  };

  const downloadGraphologyJson = () => {
    const payload = exportGraphologyJson();
    if (!payload) return null;
    try {
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json',
      });
      const url = targetWindow.URL?.createObjectURL?.(blob);
      if (url) {
        const a = doc.createElement('a');
        a.href = url;
        a.download = 'oliv-ontology-graphology.json';
        doc.body.appendChild(a);
        a.click();
        a.remove();
        const t = setTimeout(() => {
          targetWindow.URL?.revokeObjectURL?.(url);
        }, 1200);
        t.unref?.();
      }
    } catch {
      /* non-fatal in headless environments without blob download */
    }
    return payload;
  };

  const open = async (options = {}) => {
    targetWindow.__olivCloseCompetingDrawers?.(DRAWER_ID);
    const root = ensureDrawerDom();
    if (!root) return null;
    isOpen = true;
    root.hidden = false;
    renderer?.resize?.();
    if (options && typeof options.enableGlobeArcs === 'boolean') {
      globeArcsEnabled = options.enableGlobeArcs;
      syncToolbarStates();
    }
    const shouldFetch =
      !lastPayload ||
      options.forceRefresh ||
      Number.isFinite(Number(options.lat)) ||
      Number.isFinite(Number(options.lon)) ||
      Boolean(options.label);
    if (shouldFetch) {
      return fetchSubgraph(options);
    }
    renderer?.renderOnce?.();
    if (globeArcsEnabled) {
      sync3DGlobeArcs();
    }
    return lastPayload;
  };

  const recenter = async (options = {}) => {
    if (!isOpen) return open({ ...options, forceRefresh: true });
    return fetchSubgraph(options);
  };

  const close = () => {
    isOpen = false;
    traceMode = false;
    traceSourceKey = null;
    const root = doc.getElementById(DRAWER_ID);
    if (root) root.hidden = true;
  };

  const toggle = async () => (isOpen ? close() : open());

  const onKeyDown = (ev) => {
    if (isOpen && ev.key === 'Escape') close();
  };
  targetWindow.addEventListener?.('keydown', onKeyDown);

  const controller = {
    open,
    close,
    toggle,
    isOpen: () => isOpen,
    recenter,
    selectNode,
    traceShortestPath,
    clearShortestPath,
    setClassVisible,
    setGlobeArcsEnabled,
    exportGraphologyJson,
    downloadGraphologyJson,
    getGraph: () => activeGraph,
    getState: () => ({
      isOpen,
      loading,
      lastError,
      anchor: lastPayload?.anchor || null,
      anchorKey: lastPayload?.anchorKey || null,
      nodeCount: activeGraph?.order ?? 0,
      edgeCount: activeGraph?.size ?? 0,
      classCounts: lastPayload?.classCounts || {},
      selectedNodeKey,
      activePath,
      globeArcsEnabled,
      visibleClasses: [...visibleClasses],
      renderer: renderer?.getStats?.() || null,
      globeStats:
        targetWindow.__olivRenderBridge?.getOntologyGlobeStats?.() || null,
    }),
    disconnect() {
      if (disposed) return;
      disposed = true;
      close();
      globeArcsEnabled = false;
      targetWindow.__olivRenderBridge?.clearOntologyGlobeArcs?.();
      targetWindow.removeEventListener?.('keydown', onKeyDown);
      renderer?.dispose?.();
      renderer = null;
      doc.getElementById(DRAWER_ID)?.remove?.();
      doc.getElementById(STYLE_ID)?.remove?.();
      delete targetWindow[ONTOLOGY_SYMBOL];
      if (targetWindow.olivOntologyGraph === controller) {
        delete targetWindow.olivOntologyGraph;
      }
    },
  };

  targetWindow[ONTOLOGY_SYMBOL] = controller;
  targetWindow.olivOntologyGraph = controller;
  return controller;
}
