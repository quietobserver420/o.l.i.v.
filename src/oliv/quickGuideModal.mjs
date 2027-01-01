/**
 * Phase 3B.3 — Master `? Quick Guide & 1-Tap Demo Presets` Hub
 * (`src/oliv/quickGuideModal.mjs`).
 *
 * Pure browser ES module (`0x0` closed-boot DOM footprint, zero cold-boot network
 * traffic, zero Node/server/Cesium/JSON imports, integrated with
 * `window.__olivCloseCompetingDrawers`).
 *
 * Explains every O.L.I.V. drawer, mathematical mode, provenance badge, and
 * cross-drawer workflow in clear plain English, and provides 4 live 1-tap
 * interactive Demo Presets that configure and launch the target modules live.
 */

import { createOlivNode } from './domKit.mjs';

const QUICK_GUIDE_SYMBOL = Symbol.for('oliv.quickGuideModalInstalled');
const STYLE_ID = 'oliv-quick-guide-style';
const MODAL_ID = 'oliv-quick-guide-modal';

const GUIDE_STYLES = `
#oliv-quick-guide-modal[hidden] {
  display: none !important;
  width: 0 !important;
  height: 0 !important;
}
#oliv-quick-guide-modal {
  position: fixed;
  right: 14px;
  bottom: 20px;
  z-index: 1320;
  width: min(520px, calc(100vw - 24px));
  max-height: min(84vh, 720px);
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 13px;
  border-radius: 14px;
  border: 1px solid rgba(212, 175, 55, 0.48);
  background: rgba(8, 12, 20, 0.97);
  color: #e2e8f0;
  font: 500 11.5px/1.44 var(--font-mono, ui-monospace, monospace);
  box-shadow: 0 20px 52px rgba(0, 0, 0, 0.78);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  box-sizing: border-box;
  overflow-y: auto;
  overscroll-behavior: contain;
}
@media (max-width: 767.98px) {
  #oliv-quick-guide-modal {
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
.oliv-qg-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  border-bottom: 1px solid rgba(212, 175, 55, 0.28);
  padding-bottom: 8px;
}
.oliv-qg-kicker {
  font-size: 9px;
  letter-spacing: 0.11em;
  color: #d4af37;
  text-transform: uppercase;
}
.oliv-qg-title {
  font-size: 13.5px;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: #f8fafc;
}
.oliv-qg-btn {
  border-radius: 7px;
  border: 1px solid rgba(0, 229, 255, 0.36);
  background: rgba(12, 22, 38, 0.92);
  color: #e2e8f0;
  font: 700 10px/1.2 var(--font-mono, ui-monospace, monospace);
  padding: 5px 9px;
  cursor: pointer;
}
.oliv-qg-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
.oliv-qg-tab {
  border-radius: 999px;
  border: 1px solid rgba(148, 163, 184, 0.32);
  background: rgba(15, 23, 42, 0.78);
  color: #cbd5e1;
  font: 700 9.5px/1.15 var(--font-mono, ui-monospace, monospace);
  padding: 5px 9px;
  cursor: pointer;
}
.oliv-qg-tab[aria-pressed='true'] {
  border-color: #00e5ff;
  background: rgba(0, 229, 255, 0.16);
  color: #f8fafc;
}
.oliv-qg-presets {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 9px 10px;
  border-radius: 10px;
  border: 1px solid rgba(0, 229, 255, 0.3);
  background: rgba(10, 18, 32, 0.88);
}
.oliv-qg-section-label {
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: #d4af37;
  text-transform: uppercase;
}
.oliv-qg-preset-btn {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  text-align: left;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid rgba(0, 229, 255, 0.32);
  background: linear-gradient(135deg, rgba(12, 24, 42, 0.94), rgba(0, 229, 255, 0.1));
  color: #f8fafc;
  font: 700 10.5px/1.28 var(--font-mono, ui-monospace, monospace);
  cursor: pointer;
  box-sizing: border-box;
}
.oliv-qg-preset-btn span:last-child {
  flex: none;
  color: #00e5ff;
  font-size: 9.5px;
}
.oliv-qg-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.oliv-qg-card {
  border-radius: 9px;
  border: 1px solid rgba(148, 163, 184, 0.22);
  background: rgba(15, 23, 42, 0.72);
  padding: 9px 10px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.oliv-qg-card h4 {
  margin: 0;
  font-size: 11px;
  font-weight: 700;
  color: #00e5ff;
  letter-spacing: 0.03em;
}
.oliv-qg-card p {
  margin: 0;
  font-size: 10.5px;
  color: #cbd5e1;
  overflow-wrap: anywhere;
}
.oliv-qg-badge-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
  gap: 6px;
}
.oliv-qg-badge-row {
  border-radius: 7px;
  border: 1px solid rgba(148, 163, 184, 0.2);
  background: rgba(8, 12, 20, 0.72);
  padding: 6px 8px;
  font-size: 10px;
}
.oliv-qg-badge-row strong {
  display: block;
  color: #fde68a;
  font-size: 9.5px;
  margin-bottom: 2px;
}
`;

const GUIDE_SECTIONS = Object.freeze({
  overview: {
    id: 'overview',
    tabLabel: 'Overview',
    cards: [
      {
        title: 'What O.L.I.V. Does', // i18n-ignore: O.L.I.V. guide card title
        body: 'O.L.I.V. combines live 3D geospatial OSINT (flights, AIS ships, earthquakes, satellites, weather, infrastructure) with deterministic chronological math, an 82-node (10-catalog) H3 historical archive streamed via HTTP 206 PMTiles v3, a 13-feed geophysical anomaly hunter, 4D black-box replay, and a 6-class Object Ontology graph.',
      },
      {
        title: 'Strict Epistemic & Provenance Separation', // i18n-ignore: O.L.I.V. guide card title
        body: 'Every number carries a provenance tag so live telemetry is never confused with arithmetic cycle hypotheses or cached baselines. No LLM performs mental math — all projections execute deterministically on the Node server or pure ES browser modules.',
      },
    ],
    badges: [
      [
        'LIVE_REMOTE_200',
        'Fresh verified response received directly from the upstream telemetry endpoint.',
      ],
      [
        'CACHED_TTL',
        'Recent live observation served within its bounded TTL cache window.',
      ],
      [
        'REFERENCE_BASELINE',
        'Deterministic fallback baseline used when an upstream network endpoint is offline or rate-limited.',
      ],
      [
        'VERIFIED_TELEMETRY',
        'Direct measured geophysical, maritime, aviation, or seismic sensor reading.',
      ],
      [
        'VERIFIED_ARITHMETIC_IDENTITY',
        "Exact closed-form mathematical computation (H3 cell index, J2000 GMST, palindromic mirror T'=2E-T).",
      ],
      [
        'EXPERIMENTAL_OPT_IN',
        'Forward hypothesis logged to the SHA-256 Scriptorium for statistical Ville M_t grading.',
      ],
    ],
  },
  chronos: {
    id: 'chronos',
    tabLabel: 'Chronos Studio',
    cards: [
      {
        title: 'Tab 1 — Ophis v12 Forward & Year-Unit Engine', // i18n-ignore: O.L.I.V. guide card title
        body: 'Enter ISO dates (Day mode) or toggle "1d = 1yr Historical Scale" for multi-century years (e.g. 1764, 1833, 1859, 1902, 1908). Use the 3-mode Z-Horizon Filter (After Latest X default, Future Only >= current year, or All) and read the Formula Provenance line on every Z-card to inspect the exact (X1 -> X2, Y) pair behind each projection. Half-year .5 fractal outputs are labeled ~Mid-Year, and Holoflective Sums stay strictly limited to the 63 canonical pairs (with MSRF-631 reversals separated).',
      },
      {
        title: 'Tabs 2–4 — Sports, Seismic/Hurst Radar & Scriptorium', // i18n-ignore: O.L.I.V. guide card title
        body: 'Tab 2 runs 181-Club Sports (ENG_01..ENG_06) fixture calibration, venue solar alignment, and CLV tracking. Tab 3 runs Seismic & G2+ Radar + Hurst Weekly DCA (ENG_07..ENG_08) for live plate-boundary stress, Bartels 27d space weather, and bullion/macro regimes. Tab 4 is the WebCrypto SHA-256 pre-registration ledger: every locked forecast stores a cryptographic hash, target window (e.g. 7d H3 Convergence), and Ville Martingale M_t score. Resolved/VOID cards lock grading buttons permanently.',
      },
    ],
  },
  scrubber: {
    id: 'scrubber',
    tabLabel: '4D Scrubber',
    cards: [
      {
        title: "Palindromic Mirror Engine (T' = 2E - T)", // i18n-ignore: O.L.I.V. guide card title
        body: 'Scrub forward year T (with the slider or -1y / +1y fine-step buttons) across active Epicenters E (such as 1971 CE or 1656.5 CE). The Piecewise 13-Baktun clock computes exact remaining years to Oct 2046 (365.25d solar year) relative to active T.',
      },
      {
        title: 'Clickable Mirror Matches & Holoflective Tags', // i18n-ignore: O.L.I.V. guide card title
        body: 'Matched historical archive records (such as Mount Pelée 1902 CE mirroring 2040 across E=1971) appear in the bottom match list with [HOLO] interval tags. Tap any match row to fly the 3D globe directly to its H3 node or launch its Object Ontology constellation.',
      },
    ],
  },
  anomaly: {
    id: 'anomaly',
    tabLabel: 'Anomaly Hunter',
    cards: [
      {
        title: '13-Feed H3 Spatial Convergence & Live J2000 GMST', // i18n-ignore: O.L.I.V. guide card title
        body: 'Polls 13 planetary, atmospheric, seismic, and space-weather feeds across 4 domains, scoring spatial H3 cell convergence against a Monte Carlo Poisson null model. While open, the client clock dynamically recomputes J2000 GMST, Local Sidereal Time, and Dorado/Mensa azimuth/elevation every 15s (zero background timers when closed).',
      },
      {
        title: '7-Day Scriptorium Lock & Multi-Endpoint Resilience', // i18n-ignore: O.L.I.V. guide card title
        body: 'Lock any convergence alert to Tab 4 Scriptorium with a 7-day verification window (+5 min to +7d). Feed #3 formats NMDB barometric correction to -0.70%/hPa; Feed #4 merges OpenAQ v3 + keyless Open-Meteo SO2/AOD; Feed #11 queries GA FDSN + USGS Australia + EarthScope IRIS in parallel.',
      },
    ],
  },
  blackbox: {
    id: 'blackbox',
    tabLabel: '4D Black-Box',
    cards: [
      {
        title: 'Deterministic Multi-Physics Wavefront Replay', // i18n-ignore: O.L.I.V. guide card title
        body: 'Freezes a T0 geographic anchor with live flights, AIS vessels, and seismic telemetry into an immutable 4D story snapshot, projecting seismic P-wave, S-wave, atmospheric acoustic, and shallow-water tsunami propagation rings.',
      },
      {
        title: 'Inland Elevation Guard', // i18n-ignore: O.L.I.V. guide card title
        body: 'Origins above +5 m elevation (such as Mallala HQ at 43 m inland) automatically suppress the ocean tsunami ring and display TSUNAMI_SHALLOW_WATER: N/A (Inland 43m), while coastal/oceanic events (<= 5 m) keep full shallow-water tsunami propagation active.',
      },
    ],
  },
  ontology: {
    id: 'ontology',
    tabLabel: 'Ontology Graph',
    cards: [
      {
        title: '6-Class Self-Hosted WebGL2 / HiDPI Constellation', // i18n-ignore: O.L.I.V. guide card title
        body: 'Synthesizes a 28-to-64-node Graphology multi-graph around any pinned location or camera center across 6 classes: H3_CELL, INFRASTRUCTURE_ASSET, HISTORICAL_CHRONICLE, CHRONOS_MIRROR_EPOCH, LIVE_SENSOR_ANOMALY, and hydrated client SCRIPTORIUM_FORECAST records.',
      },
      {
        title: 'Shortest-Path Link Tracer & 3D Globe Geodesic Arcs', // i18n-ignore: O.L.I.V. guide card title
        body: 'Drag to pan, scroll/pinch to zoom, filter by class pills, or enable Trace Path to highlight the weighted Dijkstra shortest path between any two entities. Toggle "3D Globe Link Arcs: ON" to project color-coded elevated geodesic arcs directly onto the 3D Cesium globe with zero idle render loops.',
      },
    ],
  },
});

const GUIDE_TAB_ORDER = Object.freeze([
  'overview',
  'chronos',
  'scrubber',
  'anomaly',
  'blackbox',
  'ontology',
]);

export function installQuickGuideModal(targetWindow = globalThis) {
  if (!targetWindow || !targetWindow.document) return null;
  if (targetWindow[QUICK_GUIDE_SYMBOL]) return targetWindow[QUICK_GUIDE_SYMBOL];

  const doc = targetWindow.document;
  let isOpen = false;
  let disposed = false;
  let activeSection = 'overview';
  let lastExecutedPreset = null;
  let refs = {};

  const ensureStyles = () => {
    if (!doc.head || doc.getElementById(STYLE_ID)) return;
    const style = doc.createElement('style');
    style.id = STYLE_ID;
    style.textContent = GUIDE_STYLES;
    doc.head.appendChild(style);
  };

  const runDemoPreset = async (presetId) => {
    const id = String(presetId || '');
    lastExecutedPreset = id;
    close();

    if (id === 'demo_1_phoenix_year_scale' || id === '1') {
      if (targetWindow.olivChronosStudio?.runTab1Preset) {
        await targetWindow.olivChronosStudio.runTab1Preset('phoenix_1833_1908');
      } else {
        await targetWindow.olivChronosStudio?.open?.('ophis');
      }
      return { ok: true, preset: 'demo_1_phoenix_year_scale' };
    }

    if (id === 'demo_2_scrubber_2040_pelee' || id === '2') {
      const scrubber = targetWindow.olivSimulacrumScrubber;
      if (scrubber) {
        await scrubber.open?.();
        scrubber.setEpicenters?.([1971, 1656.5]);
        scrubber.setForwardYear?.(2040);
      }
      return { ok: true, preset: 'demo_2_scrubber_2040_pelee' };
    }

    if (id === 'demo_3_mallala_ontology_arcs' || id === '3') {
      const onto = targetWindow.olivOntologyGraph;
      if (onto) {
        await onto.open?.({
          lat: -34.4385,
          lon: 138.5117,
          label: 'Mallala HQ (SA)', // i18n-ignore: O.L.I.V. Demo Preset 3 label
          targetYear: 2040,
          epicenter: 1971,
          enableGlobeArcs: true,
          forceRefresh: true,
        });
      }
      return { ok: true, preset: 'demo_3_mallala_ontology_arcs' };
    }

    if (id === 'demo_4_giza_sidereal_apex' || id === '4') {
      const hunter = targetWindow.olivAnomalyHunter;
      if (hunter) {
        await hunter.open?.();
        hunter.setSiderealSkyEnabled?.(true);
        await hunter.scan?.({ forceRefresh: false });
      }
      return { ok: true, preset: 'demo_4_giza_sidereal_apex' };
    }

    return { ok: false, preset: id };
  };

  const renderSection = () => {
    const body = refs.body;
    const tabsRow = refs.tabsRow;
    if (!body || !tabsRow) return;

    for (const btn of tabsRow.querySelectorAll('.oliv-qg-tab')) {
      btn.setAttribute(
        'aria-pressed',
        String(btn.getAttribute('data-section') === activeSection),
      );
    }

    const sec = GUIDE_SECTIONS[activeSection] || GUIDE_SECTIONS.overview;
    body.textContent = '';

    for (const card of sec.cards || []) {
      const wrap = doc.createElement('div');
      wrap.className = 'oliv-qg-card';
      const h4 = doc.createElement('h4');
      h4.textContent = card.title;
      const p = doc.createElement('p');
      p.textContent = card.body;
      wrap.append(h4, p);
      body.appendChild(wrap);
    }

    if (Array.isArray(sec.badges) && sec.badges.length > 0) {
      const badgeCard = doc.createElement('div');
      badgeCard.className = 'oliv-qg-card';
      const h4 = doc.createElement('h4');
      // i18n-ignore: O.L.I.V. guide heading
      h4.textContent = 'Provenance & Epistemic Badges';
      const grid = doc.createElement('div');
      grid.className = 'oliv-qg-badge-grid';
      for (const [name, desc] of sec.badges) {
        const row = doc.createElement('div');
        row.className = 'oliv-qg-badge-row';
        const st = doc.createElement('strong');
        st.textContent = name;
        const txt = doc.createTextNode(desc);
        row.append(st, txt);
        grid.appendChild(row);
      }
      badgeCard.append(h4, grid);
      body.appendChild(badgeCard);
    }
  };

  const ensureModalDom = () => {
    ensureStyles();
    let root = doc.getElementById(MODAL_ID);
    if (root) return root;

    root = doc.createElement('section');
    root.id = MODAL_ID;
    root.setAttribute('role', 'dialog');
    root.setAttribute(
      'aria-label',
      // i18n-ignore: O.L.I.V. Quick Guide dialog
      'O.L.I.V. Quick Guide and Interactive Demo Presets',
    );
    root.hidden = true;

    const head = doc.createElement('div');
    head.className = 'oliv-qg-head';
    const titleWrap = doc.createElement('div');
    const kicker = doc.createElement('div');
    kicker.className = 'oliv-qg-kicker';
    // i18n-ignore: O.L.I.V. Quick Guide kicker
    kicker.textContent = 'PHASE 3B.3 · FIELD MANUAL & LIVE INTERACTIVE DEMOS';
    const title = doc.createElement('div');
    title.className = 'oliv-qg-title';
    // i18n-ignore: O.L.I.V. Quick Guide title
    title.textContent = '? QUICK GUIDE & 1-TAP DEMO PRESETS';
    titleWrap.append(kicker, title);

    const closeBtn = createOlivNode(doc, 'button', {
      id: 'oliv-quick-guide-close',
      type: 'button',
      className: 'oliv-qg-btn',
      textContent: 'Close', // i18n-ignore: O.L.I.V. close button
    });
    closeBtn.addEventListener('click', () => close());
    head.append(titleWrap, closeBtn);

    // 4 One-Tap Live Interactive Demo Presets
    const presetsBox = doc.createElement('div');
    presetsBox.className = 'oliv-qg-presets';
    const presetsLbl = doc.createElement('div');
    presetsLbl.className = 'oliv-qg-section-label';
    // i18n-ignore: O.L.I.V. presets header
    presetsLbl.textContent = '4 ONE-TAP LIVE INTERACTIVE DEMO PRESETS';
    presetsBox.appendChild(presetsLbl);

    const presetDefs = [
      {
        btnId: 'oliv-demo-preset-1',
        presetId: 'demo_1_phoenix_year_scale',
        label: 'Run Demo 1: Phoenix 1764–1908 → 1971/1998/2040 Year Scale', // i18n-ignore: O.L.I.V. Demo Preset 1
        tag: 'TAB 1', // i18n-ignore: O.L.I.V. preset tag
      },
      {
        btnId: 'oliv-demo-preset-2',
        presetId: 'demo_2_scrubber_2040_pelee',
        label: 'Run Demo 2: 4D Scrubber 2040 ↔ 1902 Pelée Mirror', // i18n-ignore: O.L.I.V. Demo Preset 2
        tag: '2E-T', // i18n-ignore: O.L.I.V. preset tag
      },
      {
        btnId: 'oliv-demo-preset-3',
        presetId: 'demo_3_mallala_ontology_arcs',
        label: 'Run Demo 3: Mallala HQ 6-Class Object Ontology & 3D Globe Arcs', // i18n-ignore: O.L.I.V. Demo Preset 3
        tag: 'LINK+3D', // i18n-ignore: O.L.I.V. preset tag
      },
      {
        btnId: 'oliv-demo-preset-4',
        presetId: 'demo_4_giza_sidereal_apex',
        label:
          'Run Demo 4: Giza–Nazca–Angkor Great-Circle & Sidereal Apex Check', // i18n-ignore: O.L.I.V. Demo Preset 4
        tag: 'GMST', // i18n-ignore: O.L.I.V. preset tag
      },
    ];

    for (const p of presetDefs) {
      const btn = createOlivNode(doc, 'button', {
        id: p.btnId,
        type: 'button',
        className: 'oliv-qg-preset-btn',
      });
      const left = doc.createElement('span');
      left.textContent = p.label;
      const right = doc.createElement('span');
      right.textContent = p.tag;
      btn.append(left, right);
      btn.addEventListener('click', () => {
        void runDemoPreset(p.presetId);
      });
      presetsBox.appendChild(btn);
    }

    const tabsRow = doc.createElement('div');
    tabsRow.className = 'oliv-qg-tabs';
    for (const secId of GUIDE_TAB_ORDER) {
      const sec = GUIDE_SECTIONS[secId];
      const tab = createOlivNode(doc, 'button', {
        id: `oliv-qg-tab-${secId}`,
        type: 'button',
        className: 'oliv-qg-tab',
        textContent: sec.tabLabel,
      });
      tab.setAttribute('data-section', secId);
      tab.setAttribute('aria-pressed', String(secId === activeSection));
      tab.addEventListener('click', () => {
        activeSection = secId;
        renderSection();
      });
      tabsRow.appendChild(tab);
    }

    const body = doc.createElement('div');
    body.className = 'oliv-qg-body';

    root.append(head, presetsBox, tabsRow, body);
    doc.body.appendChild(root);
    refs = { root, tabsRow, body };
    renderSection();
    return root;
  };

  const open = (section = 'overview') => {
    targetWindow.__olivCloseCompetingDrawers?.(MODAL_ID);
    const root = ensureModalDom();
    if (!root) return false;
    activeSection = GUIDE_SECTIONS[section] ? section : 'overview';
    isOpen = true;
    root.hidden = false;
    renderSection();
    return true;
  };

  const close = () => {
    isOpen = false;
    const root = doc.getElementById(MODAL_ID);
    if (root) root.hidden = true;
  };

  const toggle = (section = 'overview') => (isOpen ? close() : open(section));

  const onKeyDown = (ev) => {
    if (isOpen && ev.key === 'Escape') close();
  };
  targetWindow.addEventListener?.('keydown', onKeyDown);

  const controller = {
    open,
    close,
    toggle,
    isOpen: () => isOpen,
    getActiveSection: () => activeSection,
    runDemoPreset,
    getLastExecutedPreset: () => lastExecutedPreset,
    disconnect() {
      if (disposed) return;
      disposed = true;
      close();
      targetWindow.removeEventListener?.('keydown', onKeyDown);
      doc.getElementById(MODAL_ID)?.remove?.();
      doc.getElementById(STYLE_ID)?.remove?.();
      delete targetWindow[QUICK_GUIDE_SYMBOL];
      if (targetWindow.olivQuickGuide === controller) {
        delete targetWindow.olivQuickGuide;
      }
    },
  };

  targetWindow[QUICK_GUIDE_SYMBOL] = controller;
  targetWindow.olivQuickGuide = controller;
  return controller;
}
