/**
 * Phase 3B.2 — Boot-Hidden (`0x0`), Touch-Isolated 4D Dual-Cursor
 * "Moving Forward in Reverse" Palindromic Scrubber (`src/oliv/simulacrumScrubber.mjs`).
 *
 * Strictly isolated pure browser ES module:
 *  - ZERO `node:*`, ZERO `server/*`, ZERO `cesium` imports, ZERO static JSON
 *    imports, ZERO `fetch()` at module-import or cold-boot time (lazy load on
 *    first drawer open), ZERO idle render holds, ZERO bare `<select>` /
 *    `type="checkbox"` / `type="search"`, ZERO pictographs/emoji, ZERO inline `onclick=`.
 *  - Scrubs forward year `T` (`2020..2106`, default `2026..2046`, start `2040`)
 *    and synchronously computes mirrored epoch `T' = 2E - T` across single or
 *    stacked Epicenters `E` (`1971`, `1998`, `1902`, `1656.5`, `1859`, `1908`,
 *    `522`, plus custom `E`), displaying Piecewise Oct-2046 Baktun countdown,
 *    Type I–IV Reset taxonomy, 63-pair Holoflective hits, and `N = 1,000`
 *    shifted-epicenter permutation p-values while highlighting matching 3D H3
 *    globe nodes via `rAF`-coalesced discrete `__olivRenderBridge` updates.
 */

import { createOlivNode } from './domKit.mjs';
import { h3ToBoundary, resolveH3Pair } from './h3ClientGrid.mjs';
import { showOlivHudToast } from './hibernateGuard.mjs';

const SCRUBBER_SYMBOL = Symbol.for('oliv.simulacrumScrubber.v3b2');
const STYLE_ID = 'oliv-scrubber-style';
const DRAWER_ID = 'oliv-simulacrum-scrubber';

export const SCRUBBER_MIN_YEAR = 2020;
export const SCRUBBER_MAX_YEAR = 2106;
export const SCRUBBER_DEFAULT_WINDOW = Object.freeze([2026, 2046]);

export const SCRUBBER_PRESET_EPICENTERS = Object.freeze([
  Object.freeze({ id: 'E_1971', year: 1971, label: '1971' }),
  Object.freeze({ id: 'E_1656_5', year: 1656.5, label: '1656.5' }),
  Object.freeze({ id: 'E_1998', year: 1998, label: '1998' }),
  Object.freeze({ id: 'E_1902', year: 1902, label: '1902' }),
  Object.freeze({ id: 'E_1908', year: 1908, label: '1908' }),
  Object.freeze({ id: 'E_1859', year: 1859, label: '1859' }),
  Object.freeze({ id: 'E_1290', year: 1290, label: '1290' }),
  Object.freeze({ id: 'E_522', year: 522, label: '522' }),
]);

/** Pure palindromic mirror computation: `T' = 2E - T`. */
export function computePalindromicMirrorYear(forwardYear, epicenterYear) {
  const T = Number(forwardYear);
  const E = Number(epicenterYear);
  if (!Number.isFinite(T) || !Number.isFinite(E)) return Number.NaN;
  return Math.round((2 * E - T) * 1000) / 1000;
}

const SCRUBBER_CSS = `
#${DRAWER_ID}[hidden] {
  display: none !important;
  visibility: hidden !important;
  pointer-events: none !important;
}
#${DRAWER_ID} {
  position: fixed;
  left: 50%;
  transform: translateX(-50%);
  bottom: max(12px, env(safe-area-inset-bottom, 0px) + 8px);
  z-index: 1385;
  width: min(560px, calc(100vw - 16px));
  max-height: min(64dvh, 520px);
  display: flex;
  flex-direction: column;
  border-radius: 14px;
  background: rgba(7, 12, 21, 0.96);
  border: 1px solid rgba(212, 175, 55, 0.52);
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.84), 0 0 0 1px rgba(0, 229, 255, 0.16) inset;
  color: #e2e8f0;
  font-family: var(--font-mono, ui-monospace, monospace);
  overflow: hidden;
  box-sizing: border-box;
  touch-action: pan-y;
}
#${DRAWER_ID} .oss-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 9px 12px;
  background: #0b1017;
  border-bottom: 1px solid rgba(212, 175, 55, 0.28);
  flex: 0 0 auto;
}
#${DRAWER_ID} .oss-kicker {
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.1em;
  color: #d4af37;
  text-transform: uppercase;
}
#${DRAWER_ID} .oss-title {
  margin: 2px 0 0;
  font-size: 12px;
  font-weight: 700;
  color: #f8fafc;
}
#${DRAWER_ID} .oss-body {
  padding: 10px 12px 12px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-height: 0;
}
#${DRAWER_ID} .oss-track-wrap {
  position: relative;
  border-radius: 10px;
  border: 1px solid rgba(0, 229, 255, 0.34);
  background: rgba(9, 15, 28, 0.94);
  padding: 8px 10px;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
}
#${DRAWER_ID} .oss-svg {
  display: block;
  width: 100%;
  height: 76px;
  touch-action: none;
  cursor: ew-resize;
}
#${DRAWER_ID} .oss-range {
  width: 100%;
  margin: 6px 0 2px;
  accent-color: #d4af37;
  touch-action: none;
}
#${DRAWER_ID} .oss-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
#${DRAWER_ID} .oss-chip {
  appearance: none;
  border: 1px solid rgba(148, 163, 184, 0.34);
  background: rgba(15, 23, 42, 0.85);
  color: #cbd5e1;
  border-radius: 999px;
  padding: 4px 8px;
  font: 700 9.5px/1.2 var(--font-mono, ui-monospace, monospace);
  cursor: pointer;
}
#${DRAWER_ID} .oss-chip[aria-pressed='true'] {
  border-color: #00e5ff;
  background: rgba(0, 229, 255, 0.2);
  color: #e0faff;
}
#${DRAWER_ID} .oss-btn {
  appearance: none;
  border: 1px solid rgba(0, 229, 255, 0.42);
  background: rgba(0, 229, 255, 0.14);
  color: #e0faff;
  border-radius: 8px;
  padding: 5px 9px;
  font: 700 10px/1.2 var(--font-mono, ui-monospace, monospace);
  cursor: pointer;
}
#${DRAWER_ID} .oss-btn--gold {
  border-color: rgba(212, 175, 55, 0.56);
  background: rgba(212, 175, 55, 0.18);
  color: #fde68a;
}
#${DRAWER_ID} .oss-btn--ghost {
  border-color: rgba(148, 163, 184, 0.34);
  background: rgba(15, 23, 42, 0.78);
  color: #cbd5e1;
}
#${DRAWER_ID} .oss-metrics {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}
#${DRAWER_ID} .oss-card {
  padding: 7px 9px;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.78);
  border: 1px solid rgba(148, 163, 184, 0.22);
  font-size: 10px;
  line-height: 1.38;
  min-width: 0;
  overflow-wrap: anywhere;
  word-break: break-word;
}
#${DRAWER_ID} .oss-card strong {
  display: block;
  font-size: 9px;
  letter-spacing: 0.08em;
  color: #d4af37;
  margin-bottom: 2px;
}
#${DRAWER_ID} .oss-holo-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  min-width: 0;
}
#${DRAWER_ID} .oss-holo-chip {
  display: inline-block;
  padding: 2px 6px;
  border-radius: 999px;
  border: 1px solid rgba(212, 175, 55, 0.55);
  background: rgba(212, 175, 55, 0.14);
  color: #fde68a;
  font-size: 9px;
  font-weight: 700;
  max-width: 100%;
  overflow-wrap: anywhere;
}
#${DRAWER_ID} .oss-slider-row {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
}
#${DRAWER_ID} .oss-slider-row .oss-range {
  flex: 1 1 auto;
  margin: 0;
}
#${DRAWER_ID} .oss-step-btn {
  flex: 0 0 auto;
  padding: 4px 8px;
  font-size: 9.5px;
}
#${DRAWER_ID} .oss-matches {
  display: flex;
  flex-direction: column;
  gap: 5px;
  max-height: 164px;
  overflow-y: auto;
  overscroll-behavior: contain;
}
#${DRAWER_ID} .oss-match-row {
  display: flex;
  align-items: stretch;
  gap: 5px;
}
#${DRAWER_ID} .oss-match-item {
  flex: 1 1 auto;
  min-width: 0;
  text-align: left;
  appearance: none;
  border: 1px solid rgba(212, 175, 55, 0.26);
  background: rgba(11, 18, 32, 0.9);
  border-radius: 8px;
  padding: 6px 8px;
  color: #f8fafc;
  font: 600 10px/1.32 var(--font-mono, ui-monospace, monospace);
  cursor: pointer;
  overflow-wrap: anywhere;
}
#${DRAWER_ID} .oss-match-onto {
  flex: 0 0 auto;
  border-radius: 8px;
  padding: 4px 7px;
  font-size: 9px;
}
#${DRAWER_ID} .oss-input {
  width: 78px;
  padding: 4px 6px;
  border-radius: 6px;
  border: 1px solid rgba(148, 163, 184, 0.35);
  background: rgba(11, 18, 32, 0.95);
  color: #f8fafc;
  font: 600 10px/1.2 var(--font-mono, ui-monospace, monospace);
}
@media (max-width: 767px) {
  #${DRAWER_ID} {
    left: 8px;
    right: 8px;
    transform: none;
    width: auto;
    bottom: 60px;
    max-height: calc(100dvh - 168px);
    overflow-y: auto;
    padding-bottom: 16px;
    overscroll-behavior: contain;
  }
}
`;

export function installSimulacrumScrubber(
  targetWindow = globalThis,
  options = {},
) {
  if (!targetWindow) return null;
  if (targetWindow[SCRUBBER_SYMBOL] && !options.forceReinstall) {
    return targetWindow[SCRUBBER_SYMBOL];
  }
  const doc = targetWindow.document;
  if (!doc || !doc.body) return null;
  const fetchImpl =
    options.fetchImpl || ((...args) => targetWindow.fetch?.(...args));

  if (!doc.getElementById(STYLE_ID)) {
    const style = doc.createElement('style');
    style.id = STYLE_ID;
    style.textContent = SCRUBBER_CSS;
    doc.head?.appendChild(style);
  }

  let isOpen = false;
  let forwardYear = 2040;
  let activeEpicenters = [1971, 1656.5];
  let customEpicenterVal = '';
  let catalogData = null;
  let lastEvalPayload = null;
  let highlightOnGlobe = true;
  let pendingRaf = null;
  let evalSeq = 0;

  let drawer = doc.getElementById(DRAWER_ID);
  if (!drawer) {
    drawer = createOlivNode(doc, 'aside', {
      id: DRAWER_ID,
      role: 'dialog',
      'aria-label': '4D Dual-Cursor Palindromic Scrubber', // i18n-ignore: O.L.I.V. 4D scrubber
    });
    drawer.hidden = true;

    const head = createOlivNode(doc, 'div', { className: 'oss-head' });
    const titleWrap = createOlivNode(doc, 'div');
    titleWrap.append(
      createOlivNode(doc, 'div', {
        className: 'oss-kicker',
        textContent: "PHASE 3B.3 · T' = 2E - T PALINDROMIC SCRUBBER", // i18n-ignore: O.L.I.V. 4D scrubber
      }),
      createOlivNode(doc, 'h4', {
        className: 'oss-title',
        textContent: 'MOVING FORWARD IN REVERSE (2020–2106)', // i18n-ignore: O.L.I.V. 4D scrubber
      }),
    );
    const headActions = createOlivNode(doc, 'div', { className: 'oss-row' });
    const guideBtn = createOlivNode(doc, 'button', {
      id: 'oliv-scrubber-guide-btn',
      type: 'button',
      className: 'oss-btn oss-btn--ghost',
      'data-action': 'open-guide',
      'aria-label': 'Open 4D Scrubber Quick Guide', // i18n-ignore: O.L.I.V. quick guide button
      textContent: '? Guide', // i18n-ignore: O.L.I.V. quick guide button
    });
    const closeBtn = createOlivNode(doc, 'button', {
      type: 'button',
      className: 'oss-btn oss-btn--ghost',
      'data-action': 'close-scrubber',
      'aria-label': 'Close 4D Scrubber', // i18n-ignore: O.L.I.V. 4D scrubber
      textContent: 'CLOSE', // i18n-ignore: O.L.I.V. 4D scrubber
    });
    headActions.append(guideBtn, closeBtn);
    head.append(titleWrap, headActions);

    const body = createOlivNode(doc, 'div', { className: 'oss-body' });

    // Touch-isolated SVG dual-cursor track + range slider + -1y/+1y fine steppers
    const trackWrap = createOlivNode(doc, 'div', {
      id: 'oliv-scrubber-track',
      className: 'oss-track-wrap',
    });
    const svgNs = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(svgNs, 'svg');
    svg.setAttribute('class', 'oss-svg');
    svg.setAttribute('viewBox', '0 0 500 76');
    svg.setAttribute('aria-label', 'Dual-Cursor Palindromic Timeline'); // i18n-ignore: O.L.I.V. 4D scrubber
    trackWrap.appendChild(svg);

    const sliderRow = createOlivNode(doc, 'div', {
      className: 'oss-slider-row',
    });
    const stepMinusBtn = createOlivNode(doc, 'button', {
      id: 'oliv-scrubber-step-minus',
      type: 'button',
      className: 'oss-btn oss-btn--ghost oss-step-btn',
      'data-action': 'step-minus-1y',
      'aria-label': 'Step Forward Year Backward 1 Year', // i18n-ignore: O.L.I.V. scrubber fine step
      textContent: '-1y', // i18n-ignore: O.L.I.V. scrubber fine step
    });
    const rangeInput = createOlivNode(doc, 'input', {
      id: 'oliv-scrubber-range',
      type: 'range',
      className: 'oss-range',
      min: String(SCRUBBER_MIN_YEAR),
      max: String(SCRUBBER_MAX_YEAR),
      step: '0.5',
      value: String(forwardYear),
      'aria-label': 'Forward Year T', // i18n-ignore: O.L.I.V. 4D scrubber
    });
    const stepPlusBtn = createOlivNode(doc, 'button', {
      id: 'oliv-scrubber-step-plus',
      type: 'button',
      className: 'oss-btn oss-btn--ghost oss-step-btn',
      'data-action': 'step-plus-1y',
      'aria-label': 'Step Forward Year Forward 1 Year', // i18n-ignore: O.L.I.V. scrubber fine step
      textContent: '+1y', // i18n-ignore: O.L.I.V. scrubber fine step
    });
    sliderRow.append(stepMinusBtn, rangeInput, stepPlusBtn);
    trackWrap.appendChild(sliderRow);

    // Preset & stacked epicenter chips + custom E input
    const epRow = createOlivNode(doc, 'div', {
      className: 'oss-row',
      'data-role': 'epicenter-row',
    });
    for (const ep of SCRUBBER_PRESET_EPICENTERS) {
      epRow.appendChild(
        createOlivNode(doc, 'button', {
          type: 'button',
          className: 'oss-chip',
          'data-epicenter-year': String(ep.year),
          'aria-pressed': activeEpicenters.includes(ep.year) ? 'true' : 'false',
          textContent: `E=${ep.label}`, // i18n-ignore: O.L.I.V. epicenter chip
        }),
      );
    }
    const customInput = createOlivNode(doc, 'input', {
      id: 'oliv-scrubber-custom-e',
      type: 'text',
      className: 'oss-input',
      placeholder: 'Custom E', // i18n-ignore: O.L.I.V. epicenter input
      'aria-label': 'Custom Epicenter Year', // i18n-ignore: O.L.I.V. epicenter input
    });
    const applyCustomBtn = createOlivNode(doc, 'button', {
      type: 'button',
      className: 'oss-btn oss-btn--gold',
      'data-action': 'add-custom-e',
      textContent: '+ E', // i18n-ignore: O.L.I.V. add epicenter
    });
    const globeBtn = createOlivNode(doc, 'button', {
      id: 'oliv-scrubber-globe-toggle',
      type: 'button',
      className: 'oss-btn',
      'data-action': 'toggle-globe',
      'aria-pressed': 'true',
      textContent: '3D H3 Pulse: ON', // i18n-ignore: O.L.I.V. 4D scrubber globe toggle
    });
    epRow.append(customInput, applyCustomBtn, globeBtn);

    const metricsGrid = createOlivNode(doc, 'div', {
      className: 'oss-metrics',
    });
    const mirrorCard = createOlivNode(doc, 'div', {
      id: 'oliv-scrubber-mirror-readout',
      className: 'oss-card',
    });
    const baktunCard = createOlivNode(doc, 'div', {
      id: 'oliv-scrubber-baktun-readout',
      className: 'oss-card',
    });
    const holoCard = createOlivNode(doc, 'div', {
      id: 'oliv-scrubber-holo-readout',
      className: 'oss-card',
    });
    const permCard = createOlivNode(doc, 'div', {
      id: 'oliv-scrubber-perm-readout',
      className: 'oss-card',
    });
    metricsGrid.append(mirrorCard, baktunCard, holoCard, permCard);

    const matchesEl = createOlivNode(doc, 'div', {
      id: 'oliv-scrubber-matches',
      className: 'oss-matches',
    });

    body.append(trackWrap, epRow, metricsGrid, matchesEl);
    drawer.append(head, body);
    doc.body.appendChild(drawer);
  }

  const svgNs = 'http://www.w3.org/2000/svg';
  const renderSvgCursors = () => {
    const svg = drawer.querySelector('.oss-svg');
    if (!svg) return;
    while (svg.firstChild) svg.removeChild(svg.firstChild);

    const mk = (tag, attrs = {}) => {
      const node = doc.createElementNS(svgNs, tag);
      for (const [k, v] of Object.entries(attrs)) {
        node.setAttribute(k, String(v));
      }
      return node;
    };

    const pct =
      (forwardYear - SCRUBBER_MIN_YEAR) /
      (SCRUBBER_MAX_YEAR - SCRUBBER_MIN_YEAR);
    const fwdX = Math.round((20 + pct * 460) * 10) / 10;
    const revX = Math.round((480 - pct * 460) * 10) / 10;

    // Upper forward track (2020 -> 2106)
    svg.appendChild(
      mk('line', {
        x1: 20,
        y1: 20,
        x2: 480,
        y2: 20,
        stroke: 'rgba(212,175,55,0.4)',
        'stroke-width': 3,
        'stroke-linecap': 'round',
      }),
    );
    // Reset taxonomy ticks (2040 Phoenix, Oct 2046 Baktun, 2052 Dark Sat, 2106 Cornerstone)
    for (const [yr, col] of [
      [2040, '#F43F5E'],
      [2046.75, '#FACC15'],
      [2052, '#A855F7'],
      [2106, '#00E5FF'],
    ]) {
      const tx =
        20 +
        ((yr - SCRUBBER_MIN_YEAR) / (SCRUBBER_MAX_YEAR - SCRUBBER_MIN_YEAR)) *
          460;
      svg.appendChild(
        mk('circle', { cx: tx.toFixed(1), cy: 20, r: 3.5, fill: col }),
      );
    }

    // Lower reverse mirrored track (T' = 2E - T moving backward as T advances)
    svg.appendChild(
      mk('line', {
        x1: 20,
        y1: 56,
        x2: 480,
        y2: 56,
        stroke: 'rgba(0,229,255,0.38)',
        'stroke-width': 3,
        'stroke-linecap': 'round',
      }),
    );

    // Connecting mirror beam
    svg.appendChild(
      mk('line', {
        x1: fwdX,
        y1: 20,
        x2: revX,
        y2: 56,
        stroke: 'rgba(250,204,21,0.55)',
        'stroke-width': 1.5,
        'stroke-dasharray': '4 3',
      }),
    );

    // Forward cursor T
    svg.appendChild(
      mk('circle', {
        cx: fwdX,
        cy: 20,
        r: 7,
        fill: '#D4AF37',
        stroke: '#080C14',
        'stroke-width': 2,
      }),
    );
    const fwdText = mk('text', {
      x: Math.min(440, Math.max(20, fwdX - 18)),
      y: 10,
      fill: '#FDE68A',
      'font-size': 10,
      'font-weight': 700,
    });
    fwdText.textContent = `T=${forwardYear}`;
    svg.appendChild(fwdText);

    // Primary Reverse Mirror cursor T'
    const primaryE = activeEpicenters[0] ?? 1971;
    const primaryMirror = computePalindromicMirrorYear(forwardYear, primaryE);
    svg.appendChild(
      mk('circle', {
        cx: revX,
        cy: 56,
        r: 7,
        fill: '#00E5FF',
        stroke: '#080C14',
        'stroke-width': 2,
      }),
    );
    const revText = mk('text', {
      x: Math.min(420, Math.max(20, revX - 24)),
      y: 72,
      fill: '#7DD3FC',
      'font-size': 10,
      'font-weight': 700,
    });
    revText.textContent = `T'=${primaryMirror} (E=${primaryE})`;
    svg.appendChild(revText);
    renderBaktunCard(lastEvalPayload?.baktunClock);
  };

  function renderBaktunCard(baktun = null) {
    const baktunCard = doc.getElementById('oliv-scrubber-baktun-readout');
    if (!baktunCard) return;
    const end36525 = Number(baktun?.segment2?.julianEndYear ?? 2046.7536);
    const trop = Number(baktun?.segment2?.tropicalEndYear ?? 2046.8126);
    const remDelta = end36525 - Number(forwardYear);
    const remLabel =
      remDelta >= 0
        ? `${remDelta.toFixed(2)} yr rem`
        : `+${Math.abs(remDelta).toFixed(2)} yr past`;
    baktunCard.replaceChildren(
      createOlivNode(doc, 'strong', {
        textContent: 'PIECEWISE 13-BAKTUN (713 BCE -> OCT 2046)', // i18n-ignore: O.L.I.V. 4D scrubber
      }),
      createOlivNode(doc, 'div', {
        // i18n-ignore: O.L.I.V. 4D scrubber Baktun countdown from active T
        textContent: `+${end36525.toFixed(4)} (365.25d) / +${trop.toFixed(4)} (Trop) · ${remLabel} from T=${forwardYear}`,
      }),
    );
  }

  const syncHighlightedGlobeNodes = (matchedIds = []) => {
    const bridge = targetWindow.__olivRenderBridge;
    if (!bridge || !highlightOnGlobe || !isOpen) return;
    if (
      pendingRaf !== null &&
      typeof targetWindow.cancelAnimationFrame === 'function'
    ) {
      targetWindow.cancelAnimationFrame(pendingRaf);
      pendingRaf = null;
    }
    const runSync = () => {
      pendingRaf = null;
      if (!isOpen || !highlightOnGlobe) return;
      const allNodes = Array.isArray(catalogData?.nodes)
        ? catalogData.nodes
        : [];
      if (allNodes.length === 0) return;
      const matchSet = new Set(matchedIds.map(String));
      const matchedNodes = allNodes.filter((n) => matchSet.has(String(n.id)));
      const displayNodes =
        matchedNodes.length > 0 ? matchedNodes : allNodes.slice(0, 16);
      const hexOutlines = [];
      const seenHex = new Set();
      for (const node of displayNodes) {
        const cell = node.h3Res4 || resolveH3Pair(node.lat, node.lon).res4;
        if (seenHex.has(cell)) continue;
        seenHex.add(cell);
        const boundary = h3ToBoundary(cell);
        if (boundary.length === 6) {
          hexOutlines.push({
            h3Cell: cell,
            color: matchSet.has(String(node.id)) ? '#FACC15' : '#00E5FF',
            highlighted: matchSet.has(String(node.id)),
            boundary,
          });
        }
      }
      bridge.syncH3VaultOverlays?.({
        nodes: displayNodes.map((n) => ({
          ...n,
          color: matchSet.has(String(n.id)) ? '#FACC15' : '#38BDF8',
        })),
        hexOutlines,
        highlightNodeIds: matchedIds,
      });
    };
    if (typeof targetWindow.requestAnimationFrame === 'function') {
      pendingRaf = targetWindow.requestAnimationFrame(runSync);
    } else {
      runSync();
    }
  };

  const renderEvaluation = (payload) => {
    lastEvalPayload = payload;
    renderSvgCursors();
    const mirrorCard = doc.getElementById('oliv-scrubber-mirror-readout');
    const holoCard = doc.getElementById('oliv-scrubber-holo-readout');
    const permCard = doc.getElementById('oliv-scrubber-perm-readout');
    const matchesEl = doc.getElementById('oliv-scrubber-matches');

    const waves = Array.isArray(payload?.waveInterference?.waves)
      ? payload.waveInterference.waves
      : activeEpicenters.map((e) => ({
          epicenterYear: e,
          mirrorYear: computePalindromicMirrorYear(forwardYear, e),
          matchedNodeCount: 0,
          matchedNodes: [],
          holoflectiveHalfSpan: null,
          holoflectiveFullSpan: null,
        }));

    if (mirrorCard) {
      mirrorCard.replaceChildren(
        createOlivNode(doc, 'strong', {
          textContent: "MIRROR EPOCHS (T' = 2E - T)", // i18n-ignore: O.L.I.V. 4D scrubber
        }),
        createOlivNode(doc, 'div', {
          textContent: waves
            .slice(0, 4)
            .map(
              (w) =>
                `E=${w.epicenterYear} -> T'=${w.mirrorYear} (${w.matchedNodeCount})`,
            )
            .join(' | '), // i18n-ignore: O.L.I.V. 4D scrubber
        }),
      );
    }

    renderBaktunCard(payload?.baktunClock);

    if (holoCard) {
      const holoChips = [];
      const seenHolo = new Set();
      for (const w of waves) {
        for (const h of [w.holoflectiveHalfSpan, w.holoflectiveFullSpan]) {
          if (!h?.matched) continue;
          const valKey = String(h.input);
          if (seenHolo.has(valKey)) continue;
          seenHolo.add(valKey);
          holoChips.push(`${h.input} [HOLO]`);
        }
      }
      holoCard.replaceChildren(
        createOlivNode(doc, 'strong', {
          textContent: '63-PAIR HOLOFLECTIVE & RESET TAXONOMY', // i18n-ignore: O.L.I.V. 4D scrubber
        }),
      );
      if (holoChips.length > 0) {
        const chipWrap = createOlivNode(doc, 'div', {
          className: 'oss-holo-chips',
        });
        for (const chipTxt of holoChips.slice(0, 6)) {
          chipWrap.appendChild(
            createOlivNode(doc, 'span', {
              className: 'oss-holo-chip',
              textContent: chipTxt, // i18n-ignore: O.L.I.V. compact holoflective chip
            }),
          );
        }
        holoCard.appendChild(chipWrap);
      } else {
        holoCard.appendChild(
          createOlivNode(doc, 'div', {
            textContent: `63 canonical pairs (9 Major*) · T=${forwardYear}`, // i18n-ignore: O.L.I.V. 4D scrubber
          }),
        );
      }
    }

    if (permCard) {
      const pn = payload?.waveInterference?.permutationNull;
      permCard.replaceChildren(
        createOlivNode(doc, 'strong', {
          textContent: 'SHIFTED-EPICENTER NULL (N = 1,000)', // i18n-ignore: O.L.I.V. 4D scrubber
        }),
        createOlivNode(doc, 'div', {
          textContent: pn
            ? `Hits=${pn.observedHits} (null ${pn.meanNullHits}) · p=${pn.empiricalPValue} · Z=${pn.zScore}` // i18n-ignore: O.L.I.V. 4D scrubber
            : 'Computing 1,000-trial null...', // i18n-ignore: O.L.I.V. 4D scrubber
        }),
      );
    }

    const matchedIds = payload?.waveInterference?.matchedNodeIds || [];
    const matchedNodes = [];
    const seen = new Set();
    for (const w of waves) {
      for (const n of w.matchedNodes || []) {
        if (!seen.has(n.id)) {
          seen.add(n.id);
          matchedNodes.push({
            ...n,
            viaEpicenter: w.epicenterYear,
            mirrorYear: w.mirrorYear,
          });
        }
      }
    }

    if (matchesEl) {
      matchesEl.replaceChildren();
      if (matchedNodes.length === 0) {
        matchesEl.appendChild(
          createOlivNode(doc, 'div', {
            className: 'oss-card',
            textContent: `No H3 catalog nodes within +/-2 yr of mirrored epochs for T=${forwardYear}. Scrub to 2040 (E=1971 -> 1902, E=1656.5) or stack epicenters.`, // i18n-ignore: O.L.I.V. 4D scrubber
          }),
        );
      } else {
        const CATALOG_DISPLAY_NAMES = {
          evolv2k_sulfate: 'eVolv2k',
          noaa_tsunami: 'NOAA Tsunami',
          smithsonian_gvp: 'Smithsonian GVP',
          gvp_volcanoes: 'GVP Volcanoes',
          noaa_ngdc_quakes: 'NOAA Quakes',
          usgs_historical_quakes: 'USGS Quakes',
          nasa_eclipses: 'NASA Eclipses',
          cneos_impacts: 'CNEOS Impacts',
          ground_megalithic: 'Megalithic',
          high_pressure_bio: 'High-Pressure Bio',
          archaix_antiquarian: 'Archaix Archive',
          solar_aurora: 'Solar & Aurora',
          chronicon_epochs: 'Chronicon',
        };
        const formatCatalogDisplay = (catId) => {
          const k = String(catId || '').trim();
          if (!k) return '';
          if (CATALOG_DISPLAY_NAMES[k]) return CATALOG_DISPLAY_NAMES[k];
          return k
            .replace(/_/g, ' ')
            .replace(/\b\w/g, (ch) => ch.toUpperCase());
        };
        const formatScrubberMatchRow = (mn) => {
          const catLabel = formatCatalogDisplay(mn.catalogId);
          const dateTag = String(mn.displayDate || '').trim();
          let cleanTitle = String(mn.title || '').trim();
          const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          if (mn.catalogId) {
            cleanTitle = cleanTitle.replace(
              new RegExp(
                `^${escapeRe(String(mn.catalogId))}\\s*[:·—–-]?\\s*`,
                'i',
              ),
              '',
            );
          }
          if (catLabel) {
            cleanTitle = cleanTitle.replace(
              new RegExp(`^${escapeRe(catLabel)}\\s*[:·—–-]?\\s*`, 'i'),
              '',
            );
          }
          if (dateTag) {
            cleanTitle = cleanTitle.replace(
              new RegExp(`^${escapeRe(dateTag)}\\s*[:·—–-]?\\s*`, 'i'),
              '',
            );
          }
          cleanTitle =
            cleanTitle.replace(/^[\s\-—–·:]+/, '').trim() ||
            String(mn.title || '');
          const headerParts = [catLabel, dateTag].filter(Boolean).join(' · ');
          return `[E=${mn.viaEpicenter} → ${mn.mirrorYear}] ${headerParts ? `${headerParts} — ` : ''}${cleanTitle}`;
        };
        const formatTitleWithoutDupYear = (rawTitle, displayDate, yearVal) => {
          const t = String(rawTitle || '').trim();
          const d = String(displayDate || '').trim();
          if (!d || t.toLowerCase().includes(d.toLowerCase())) return t;
          const yInt = Number.isFinite(Number(yearVal))
            ? Math.trunc(Number(yearVal))
            : NaN;
          if (
            Number.isFinite(yInt) &&
            Math.abs(yInt) >= 100 &&
            new RegExp(`\\b${Math.abs(yInt)}\\b`).test(t)
          ) {
            return t;
          }
          return `${t} (${d})`;
        };
        for (const mn of matchedNodes.slice(0, 12)) {
          const row = createOlivNode(doc, 'div', {
            className: 'oss-match-row',
          });
          const cleanLabelWithDate = formatTitleWithoutDupYear(
            mn.title,
            mn.displayDate,
            mn.year,
          );
          const itemBtn = createOlivNode(doc, 'button', {
            type: 'button',
            className: 'oss-match-item',
            'data-match-node-id': mn.id,
            textContent: formatScrubberMatchRow(mn), // i18n-ignore: O.L.I.V. 4D scrubber match
          });
          itemBtn.addEventListener('click', () => {
            targetWindow.__olivRenderBridge?.flyTo?.(
              mn.lat,
              mn.lon,
              650_000,
              0.9,
            );
            showOlivHudToast(
              doc,
              `FLYING TO MIRROR MATCH: ${cleanLabelWithDate}`, // i18n-ignore: O.L.I.V. scrubber match fly toast
              { durationMs: 2200, tone: 'cyan' },
            );
          });
          const ontoBtn = createOlivNode(doc, 'button', {
            type: 'button',
            className: 'oss-btn oss-btn--gold oss-match-onto',
            'data-action': 'open-match-ontology',
            'data-match-node-id': mn.id,
            // i18n-ignore: O.L.I.V. open ontology bridge button
            textContent: 'Ontology',
          });
          ontoBtn.addEventListener('click', () => {
            void targetWindow.olivOntologyGraph?.open?.({
              lat: mn.lat,
              lon: mn.lon,
              label: cleanLabelWithDate,
              targetYear: forwardYear,
              epicenter: mn.viaEpicenter,
            });
          });
          row.append(itemBtn, ontoBtn);
          matchesEl.appendChild(row);
        }
      }
    }

    syncHighlightedGlobeNodes(matchedIds);
  };

  const evaluateCurrentState = async () => {
    const seq = ++evalSeq;
    renderSvgCursors();
    try {
      if (!catalogData) {
        const cRes = await fetchImpl('/api/oliv/archives/catalogs', {
          credentials: 'same-origin',
          headers: { Accept: 'application/json' },
        });
        if (cRes?.ok) {
          catalogData = await cRes.json();
        }
      }
      const resp = await fetchImpl('/api/oliv/chronos/simulacrum-eval', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          forwardYear,
          epicenters: activeEpicenters,
          customEpicenter: customEpicenterVal || null,
          toleranceYears: 2.5,
          runPermutationNull: true,
          permutations: 1000,
        }),
      });
      if (seq !== evalSeq) return null;
      if (resp?.ok) {
        const data = await resp.json();
        renderEvaluation(data);
        return data;
      }
    } catch {
      /* offline graceful fallback */
    }
    renderEvaluation(null);
    return null;
  };

  const setForwardYear = async (yr) => {
    const clamped = Math.max(
      SCRUBBER_MIN_YEAR,
      Math.min(SCRUBBER_MAX_YEAR, Math.round(Number(yr) * 2) / 2),
    );
    if (!Number.isFinite(clamped)) return null;
    forwardYear = clamped;
    const range = doc.getElementById('oliv-scrubber-range');
    if (range) range.value = String(forwardYear);
    return evaluateCurrentState();
  };

  const setEpicenters = async (list = []) => {
    const clean = (Array.isArray(list) ? list : [list])
      .map(Number)
      .filter(Number.isFinite);
    if (clean.length === 0) return null;
    activeEpicenters = [...new Set(clean)];
    for (const chip of drawer.querySelectorAll('[data-epicenter-year]')) {
      const val = Number(chip.getAttribute('data-epicenter-year'));
      chip.setAttribute('aria-pressed', String(activeEpicenters.includes(val)));
    }
    return evaluateCurrentState();
  };

  // Touch-isolated pointer scrubbing on the SVG dual-cursor track
  let dragging = false;
  const updateFromClientX = (clientX) => {
    const svg = drawer.querySelector('.oss-svg');
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    if (!(rect.width > 0)) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const yr =
      SCRUBBER_MIN_YEAR + ratio * (SCRUBBER_MAX_YEAR - SCRUBBER_MIN_YEAR);
    const snapped = Math.round(yr * 2) / 2;
    if (snapped !== forwardYear) {
      forwardYear = snapped;
      const range = doc.getElementById('oliv-scrubber-range');
      if (range) range.value = String(forwardYear);
      renderSvgCursors();
    }
  };

  const trackWrap = doc.getElementById('oliv-scrubber-track');
  if (trackWrap) {
    trackWrap.addEventListener('pointerdown', (ev) => {
      ev.stopPropagation();
      if (ev.target?.tagName === 'INPUT' || ev.target?.tagName === 'BUTTON') {
        return;
      }
      dragging = true;
      trackWrap.setPointerCapture?.(ev.pointerId);
      updateFromClientX(ev.clientX);
    });
    trackWrap.addEventListener('pointermove', (ev) => {
      ev.stopPropagation();
      if (!dragging) return;
      updateFromClientX(ev.clientX);
    });
    const finishDrag = (ev) => {
      ev.stopPropagation();
      if (!dragging) return;
      dragging = false;
      void evaluateCurrentState();
    };
    trackWrap.addEventListener('pointerup', finishDrag);
    trackWrap.addEventListener('pointercancel', finishDrag);
  }

  const rangeEl = doc.getElementById('oliv-scrubber-range');
  if (rangeEl) {
    rangeEl.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    rangeEl.addEventListener('input', (ev) => {
      ev.stopPropagation();
      forwardYear = Number(rangeEl.value);
      renderSvgCursors();
    });
    rangeEl.addEventListener('change', (ev) => {
      ev.stopPropagation();
      void setForwardYear(Number(rangeEl.value));
    });
  }

  drawer.addEventListener('click', (ev) => {
    const btn = ev.target?.closest?.('button');
    if (!btn) return;
    const action = btn.getAttribute('data-action');
    if (action === 'close-scrubber') {
      close();
      return;
    }
    if (action === 'open-guide') {
      void targetWindow.olivQuickGuide?.open?.('scrubber');
      return;
    }
    if (action === 'step-minus-1y') {
      void setForwardYear(forwardYear - 1);
      return;
    }
    if (action === 'step-plus-1y') {
      void setForwardYear(forwardYear + 1);
      return;
    }
    if (action === 'toggle-globe') {
      highlightOnGlobe = !highlightOnGlobe;
      btn.setAttribute('aria-pressed', String(highlightOnGlobe));
      // i18n-ignore: O.L.I.V. 4D scrubber 3D pulse toggle
      btn.textContent = highlightOnGlobe
        ? '3D H3 Pulse: ON'
        : '3D H3 Pulse: OFF';
      if (!highlightOnGlobe) {
        targetWindow.__olivRenderBridge?.clearH3VaultOverlays?.();
      } else {
        syncHighlightedGlobeNodes(
          lastEvalPayload?.waveInterference?.matchedNodeIds || [],
        );
      }
      return;
    }
    if (action === 'add-custom-e') {
      const inp = doc.getElementById('oliv-scrubber-custom-e');
      const raw = String(inp?.value || '').trim();
      const num = Number(raw);
      if (Number.isFinite(num)) {
        customEpicenterVal = String(num);
        if (!activeEpicenters.includes(num)) {
          activeEpicenters = [...activeEpicenters, num];
        }
        void evaluateCurrentState();
      }
      return;
    }
    const epAttr = btn.getAttribute('data-epicenter-year');
    if (epAttr !== null) {
      const val = Number(epAttr);
      if (Number.isFinite(val)) {
        if (activeEpicenters.includes(val) && activeEpicenters.length > 1) {
          activeEpicenters = activeEpicenters.filter((e) => e !== val);
        } else if (!activeEpicenters.includes(val)) {
          activeEpicenters = [...activeEpicenters, val];
        }
        btn.setAttribute(
          'aria-pressed',
          String(activeEpicenters.includes(val)),
        );
        void evaluateCurrentState();
      }
    }
  });

  const open = async () => {
    targetWindow.__olivCloseCompetingDrawers?.(DRAWER_ID);
    isOpen = true;
    drawer.hidden = false;
    renderSvgCursors();
    const res = await evaluateCurrentState();
    showOlivHudToast(
      doc,
      `4D SCRUBBER ACTIVE · T=${forwardYear} · E=[${activeEpicenters.join(', ')}]`, // i18n-ignore: O.L.I.V. 4D scrubber toast
      { durationMs: 2000, tone: 'gold' },
    );
    return res;
  };

  const close = () => {
    isOpen = false;
    drawer.hidden = true;
    if (
      pendingRaf !== null &&
      typeof targetWindow.cancelAnimationFrame === 'function'
    ) {
      targetWindow.cancelAnimationFrame(pendingRaf);
      pendingRaf = null;
    }
    if (highlightOnGlobe) {
      targetWindow.__olivRenderBridge?.clearH3VaultOverlays?.();
    }
  };

  const toggle = () => (isOpen ? close() : void open());

  const controller = {
    open,
    close,
    toggle,
    isOpen: () => isOpen,
    setForwardYear,
    scrubTo: setForwardYear,
    setEpicenters,
    getState: () => ({
      isOpen,
      forwardYear,
      epicenters: [...activeEpicenters],
      mirrors: activeEpicenters.map((e) => ({
        epicenter: e,
        mirrorYear: computePalindromicMirrorYear(forwardYear, e),
      })),
      highlightOnGlobe,
      lastEvaluation: lastEvalPayload,
    }),
    disconnect() {
      close();
      doc.getElementById(DRAWER_ID)?.remove?.();
      doc.getElementById(STYLE_ID)?.remove?.();
      delete targetWindow[SCRUBBER_SYMBOL];
      if (targetWindow.olivSimulacrumScrubber === controller) {
        delete targetWindow.olivSimulacrumScrubber;
      }
    },
  };

  targetWindow[SCRUBBER_SYMBOL] = controller;
  targetWindow.olivSimulacrumScrubber = controller;
  return controller;
}
