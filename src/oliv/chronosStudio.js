/**
 * Stage 3.0 — Sovereign `Chronos & Ophis Studio` HUD (`src/oliv/chronosStudio.js`).
 *
 * Strictly isolated pure browser ES module:
 *  - Boots strictly `closed` (`hidden`, zero DOM layout footprint at boot).
 *  - Launches from BOTH the Top-Left Phoenix Sovereign Command Menu AND the
 *    `< 768px` mobile `Tools` tab.
 *  - Zero Node builtins, zero server imports, zero external browser `fetch()`,
 *    zero inline `onclick=` handlers, zero per-frame allocations, and strictly
 *    delegates all 3D globe camera flights & overlays to `window.__olivRenderBridge`.
 *  - Persists `.oph` containers and WebCrypto `SHA-256` `Scriptorium` forward
 *    ledgers inside `olivVault` IndexedDB with optional authenticated Upstash
 *    Redis mirror sync (`/api/oliv/chronos/vault-sync`).
 */

const STUDIO_SYMBOL = Symbol.for('oliv.chronosStudio.v30');
const STYLE_ID = 'oliv-chronos-studio-style';
const ROOT_ID = 'oliv-chronos-studio';
const OPH_PREF_KEY = 'chronos_oph_containers_v1';
const SCRIPTORIUM_PREF_KEY = 'chronos_scriptorium_ledger_v1';

const STUDIO_CSS = `
#${ROOT_ID}[hidden] {
  display: none !important;
  visibility: hidden !important;
  pointer-events: none !important;
}
#${ROOT_ID} {
  position: fixed;
  inset: 0;
  z-index: 1420;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: max(12px, env(safe-area-inset-top, 0px)) 12px max(12px, env(safe-area-inset-bottom, 0px));
  background: rgba(3, 7, 14, 0.78);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  box-sizing: border-box;
  font-family: var(--font-sans, system-ui, -apple-system, sans-serif);
  color: #e2e8f0;
}
#${ROOT_ID} .ocs-dialog {
  width: min(1040px, 100%);
  height: min(820px, 100%);
  max-height: 100%;
  display: flex;
  flex-direction: column;
  border-radius: 14px;
  border: 1px solid rgba(0, 229, 255, 0.34);
  background: linear-gradient(180deg, rgba(8, 13, 24, 0.98), rgba(5, 9, 17, 0.99));
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.76), 0 0 0 1px rgba(212, 175, 55, 0.14) inset;
  overflow: hidden;
}
@media (max-width: 767px) {
  #${ROOT_ID} {
    padding: 0;
  }
  #${ROOT_ID} .ocs-dialog {
    width: 100vw;
    height: 100dvh;
    max-height: 100dvh;
    border-radius: 0;
    border: 0;
    padding-top: env(safe-area-inset-top, 0px);
    padding-bottom: env(safe-area-inset-bottom, 0px);
  }
}
#${ROOT_ID} .ocs-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 16px;
  border-bottom: 1px solid rgba(0, 229, 255, 0.2);
  background: rgba(6, 11, 20, 0.95);
  flex: 0 0 auto;
}
#${ROOT_ID} .ocs-title-wrap {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
#${ROOT_ID} .ocs-kicker {
  font: 700 10px/1.2 var(--font-mono, ui-monospace, monospace);
  letter-spacing: 0.14em;
  color: #d4af37;
  text-transform: uppercase;
}
#${ROOT_ID} .ocs-title {
  margin: 0;
  font: 700 15px/1.25 var(--font-sans, system-ui, sans-serif);
  letter-spacing: 0.04em;
  color: #f8fafc;
}
#${ROOT_ID} .ocs-header-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
#${ROOT_ID} .ocs-close-btn {
  width: 34px;
  height: 34px;
  border-radius: 8px;
  border: 1px solid rgba(148, 163, 184, 0.32);
  background: rgba(15, 23, 42, 0.85);
  color: #e2e8f0;
  font: 700 16px/1 var(--font-mono, ui-monospace, monospace);
  cursor: pointer;
}
#${ROOT_ID} .ocs-close-btn:hover {
  border-color: rgba(0, 229, 255, 0.65);
  color: #00e5ff;
}
#${ROOT_ID} .ocs-tabs {
  display: flex;
  gap: 4px;
  padding: 8px 12px 0;
  border-bottom: 1px solid rgba(0, 229, 255, 0.16);
  background: rgba(7, 12, 22, 0.92);
  overflow-x: auto;
  flex: 0 0 auto;
}
#${ROOT_ID} .ocs-tab {
  appearance: none;
  border: 1px solid transparent;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: #94a3b8;
  padding: 8px 12px;
  border-radius: 8px 8px 0 0;
  font: 600 11.5px/1.2 var(--font-mono, ui-monospace, monospace);
  letter-spacing: 0.04em;
  white-space: nowrap;
  cursor: pointer;
}
#${ROOT_ID} .ocs-tab[aria-selected='true'] {
  color: #00e5ff;
  background: rgba(0, 229, 255, 0.08);
  border-color: rgba(0, 229, 255, 0.22);
  border-bottom-color: #00e5ff;
}
#${ROOT_ID} .ocs-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 14px 16px 20px;
  -webkit-overflow-scrolling: touch;
}
#${ROOT_ID} .ocs-panel[hidden] {
  display: none !important;
}
#${ROOT_ID} .ocs-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
  gap: 12px;
}
#${ROOT_ID} .ocs-card {
  border: 1px solid rgba(148, 163, 184, 0.2);
  border-radius: 10px;
  background: rgba(11, 18, 32, 0.85);
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
#${ROOT_ID} .ocs-card h3 {
  margin: 0;
  font: 700 12px/1.25 var(--font-mono, ui-monospace, monospace);
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #d4af37;
}
#${ROOT_ID} .ocs-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}
#${ROOT_ID} .ocs-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1 1 130px;
  min-width: 110px;
}
#${ROOT_ID} .ocs-field label {
  font: 600 10.5px/1.2 var(--font-mono, ui-monospace, monospace);
  color: #94a3b8;
  letter-spacing: 0.04em;
}
#${ROOT_ID} input,
#${ROOT_ID} select,
#${ROOT_ID} textarea {
  width: 100%;
  box-sizing: border-box;
  border-radius: 7px;
  border: 1px solid rgba(148, 163, 184, 0.3);
  background: rgba(5, 9, 17, 0.94);
  color: #f8fafc;
  padding: 7px 9px;
  font: 500 13px/1.3 var(--font-mono, ui-monospace, monospace);
}
#${ROOT_ID} textarea {
  min-height: 76px;
  resize: vertical;
}
#${ROOT_ID} .ocs-btn {
  appearance: none;
  border-radius: 7px;
  border: 1px solid rgba(0, 229, 255, 0.42);
  background: rgba(0, 229, 255, 0.14);
  color: #e0faff;
  padding: 7px 12px;
  font: 600 11.5px/1.2 var(--font-mono, ui-monospace, monospace);
  letter-spacing: 0.04em;
  cursor: pointer;
}
#${ROOT_ID} .ocs-btn:hover {
  background: rgba(0, 229, 255, 0.24);
}
#${ROOT_ID} .ocs-btn-gold {
  border-color: rgba(212, 175, 55, 0.55);
  background: rgba(212, 175, 55, 0.16);
  color: #fde68a;
}
#${ROOT_ID} .ocs-btn-ghost {
  border-color: rgba(148, 163, 184, 0.32);
  background: rgba(15, 23, 42, 0.65);
  color: #cbd5e1;
}
#${ROOT_ID} .ocs-btn-danger {
  border-color: rgba(239, 68, 68, 0.5);
  background: rgba(239, 68, 68, 0.16);
  color: #fecaca;
}
#${ROOT_ID} .ocs-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 7px;
  border-radius: 999px;
  font: 700 10px/1.3 var(--font-mono, ui-monospace, monospace);
  letter-spacing: 0.05em;
  border: 1px solid rgba(148, 163, 184, 0.35);
  background: rgba(30, 41, 59, 0.7);
  color: #e2e8f0;
}
#${ROOT_ID} .ocs-badge-core {
  border-color: rgba(16, 185, 129, 0.55);
  background: rgba(16, 185, 129, 0.16);
  color: #6ee7b7;
}
#${ROOT_ID} .ocs-badge-exp {
  border-color: rgba(245, 158, 11, 0.55);
  background: rgba(245, 158, 11, 0.16);
  color: #fcd34d;
}
#${ROOT_ID} .ocs-badge-warn {
  border-color: rgba(239, 68, 68, 0.6);
  background: rgba(239, 68, 68, 0.18);
  color: #fca5a5;
}
#${ROOT_ID} .ocs-badge-cyan {
  border-color: rgba(0, 229, 255, 0.5);
  background: rgba(0, 229, 255, 0.14);
  color: #7dd3fc;
}
#${ROOT_ID} .ocs-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
#${ROOT_ID} .ocs-item {
  border: 1px solid rgba(148, 163, 184, 0.18);
  border-radius: 8px;
  background: rgba(6, 11, 20, 0.78);
  padding: 9px 10px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
#${ROOT_ID} .ocs-mono {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 11.5px;
  color: #cbd5e1;
  word-break: break-word;
}
#${ROOT_ID} .ocs-meter {
  height: 8px;
  border-radius: 999px;
  background: rgba(30, 41, 59, 0.9);
  overflow: hidden;
  border: 1px solid rgba(148, 163, 184, 0.25);
}
#${ROOT_ID} .ocs-meter-fill {
  height: 100%;
  background: linear-gradient(90deg, #00e5ff, #10b981);
  transition: width 180ms ease;
}
#${ROOT_ID} .ocs-meter-fill[data-state='decay'] {
  background: linear-gradient(90deg, #ef4444, #f59e0b);
}
#${ROOT_ID} .ocs-check {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font: 600 11.5px/1.2 var(--font-mono, ui-monospace, monospace);
  color: #cbd5e1;
  cursor: pointer;
}
#${ROOT_ID} .ocs-check input {
  width: auto;
}
`;

function clampProb(p) {
  if (!Number.isFinite(p)) return 0.5;
  return Math.max(0.005, Math.min(0.995, p));
}

function logitFn(p) {
  const c = clampProb(p);
  return Math.log(c / (1 - c));
}

function sigmoidFn(x) {
  if (x >= 0) {
    const z = Math.exp(-x);
    return 1 / (1 + z);
  }
  const z = Math.exp(x);
  return z / (1 + z);
}

/**
 * Pure client-side Logit-Offset Ville e-Process & Wald Decay Circuit-Breaker
 * matching `server/oliv/ophis/onlineRiskLaws.mjs` identically.
 */
export function computeClientVilleEProcess(
  records = [],
  defaultDeltaEta = 0.2,
) {
  let logM = 0;
  let wins = 0;
  let losses = 0;
  let pushes = 0;
  let pending = 0;
  for (const rec of records) {
    if (!rec) continue;
    const outcome = String(rec.outcome || 'PENDING').toUpperCase();
    const pMkt = clampProb(Number(rec.pMkt ?? 0.5));
    const eta = Number.isFinite(Number(rec.deltaEta))
      ? Number(rec.deltaEta)
      : defaultDeltaEta;
    const pModel = sigmoidFn(logitFn(pMkt) + eta);
    let deltaLogM = 0;
    if (outcome === 'HIT' || outcome === 'WIN') {
      wins += 1;
      deltaLogM = Math.log(pModel / pMkt);
    } else if (outcome === 'MISS' || outcome === 'LOSS') {
      losses += 1;
      deltaLogM = Math.log((1 - pModel) / (1 - pMkt));
    } else if (outcome === 'PUSH' || outcome === 'VOID') {
      pushes += 1;
      deltaLogM = 0;
    } else {
      pending += 1;
    }
    logM = Math.max(-50, Math.min(50, logM + deltaLogM));
  }
  const mValue = Math.exp(logM);
  const promotionFlag = mValue >= 20.0;
  const decayQuarantine = mValue <= 0.05;
  const status = decayQuarantine
    ? 'REGIME_DECAY_QUARANTINE'
    : promotionFlag
      ? 'ANYTIME_VALID_PROMOTED'
      : mValue >= 5.0
        ? 'ELEVATED_POSITIVE_DRIFT'
        : mValue <= 0.2
          ? 'DECAY_WARNING'
          : 'MONITORING';
  return {
    wins,
    losses,
    pushes,
    pending,
    gradedCount: wins + losses,
    logM: Math.round(logM * 10000) / 10000,
    mValue: Math.round(mValue * 10000) / 10000,
    promotionFlag,
    decayQuarantine,
    status,
  };
}

/**
 * Deterministic SHA-256 hex digest using WebCrypto (`globalThis.crypto.subtle`).
 */
export async function computeSha256Hex(payload) {
  const canonical =
    typeof payload === 'string' ? payload : JSON.stringify(payload);
  const subtle = globalThis.crypto?.subtle;
  if (!subtle || typeof TextEncoder === 'undefined') {
    throw new Error(
      'WebCrypto subtle.digest is required for Scriptorium SHA-256',
    );
  }
  const bytes = new TextEncoder().encode(canonical);
  const hashBuffer = await subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function el(doc, tag, props = {}, children = []) {
  const node = doc.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null) continue;
    if (k === 'className') node.className = v;
    else if (k === 'textContent') node.textContent = String(v);
    else if (k === 'style') node.setAttribute('style', String(v));
    else if (k === 'dataset' && typeof v === 'object') {
      for (const [dk, dv] of Object.entries(v)) {
        node.dataset[dk] = String(dv);
      }
    } else if (k in node && k !== 'list' && k !== 'type') {
      node[k] = v;
    } else {
      node.setAttribute(k, String(v));
    }
  }
  for (const child of children) {
    if (child == null) continue;
    node.appendChild(
      typeof child === 'string' ? doc.createTextNode(child) : child,
    );
  }
  return node;
}

function badgeClass(badgeText) {
  const s = String(badgeText || '').toUpperCase();
  if (s.includes('VERIFIED_CORE') || s.includes('OUTCOME_AND_ROI')) {
    return 'ocs-badge ocs-badge-core';
  }
  if (
    s.includes('EXPERIMENTAL') ||
    s.includes('WARNING') ||
    s.includes('OPENING_CLV')
  ) {
    return 'ocs-badge ocs-badge-exp';
  }
  if (
    s.includes('QUARANTINED') ||
    s.includes('CRITICAL') ||
    s.includes('DECAY')
  ) {
    return 'ocs-badge ocs-badge-warn';
  }
  return 'ocs-badge ocs-badge-cyan';
}

async function fetchChronosJson(targetWindow, url, options = {}) {
  const fetchFn = targetWindow.fetch?.bind(targetWindow) || globalThis.fetch;
  const resp = await fetchFn(url, {
    credentials: 'same-origin',
    ...options,
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });
  const data = await resp
    .json()
    .catch(() => ({ ok: false, error: `HTTP ${resp.status}` }));
  if (!resp.ok) {
    throw new Error(data?.error || `HTTP ${resp.status}`);
  }
  return data;
}

/**
 * Install the Sovereign `Chronos & Ophis Studio` HUD onto `targetWindow`.
 * Boots strictly `closed` (`hidden`) with zero DOM footprint until opened.
 */
export function installChronosStudio(
  targetWindow = globalThis,
  { vault = null } = {},
) {
  if (!targetWindow?.document) return null;
  if (targetWindow[STUDIO_SYMBOL]) return targetWindow[STUDIO_SYMBOL];

  const doc = targetWindow.document;
  const getVault = () => vault || targetWindow.olivVault || null;
  const getRenderBridge = () => targetWindow.__olivRenderBridge || null;

  let isOpen = false;
  let activeTab = 'ophis';
  let manifestData = null;
  let radarData = null;
  let macroData = null;
  let lastSportsScan = null;
  let ophContainers = [];
  let scriptoriumRecords = [];
  let appendedHomeResults = [];
  let appendedAwayResults = [];
  let disposed = false;

  const ensureStyle = () => {
    if (doc.getElementById(STYLE_ID)) return;
    const style = doc.createElement('style');
    style.id = STYLE_ID;
    style.textContent = STUDIO_CSS;
    (doc.head || doc.documentElement).appendChild(style);
  };

  const loadPersistedState = async () => {
    const v = getVault();
    if (!v?.getPreference) return;
    try {
      const savedOph = await v.getPreference(OPH_PREF_KEY, []);
      if (Array.isArray(savedOph)) ophContainers = savedOph;
      const savedScrip = await v.getPreference(SCRIPTORIUM_PREF_KEY, []);
      if (Array.isArray(savedScrip)) scriptoriumRecords = savedScrip;
    } catch {
      /* retain in-memory fallback */
    }
  };

  const persistOphContainers = async () => {
    const v = getVault();
    if (v?.setPreference) {
      await v.setPreference(OPH_PREF_KEY, ophContainers);
    }
  };

  const persistScriptorium = async () => {
    const v = getVault();
    if (v?.setPreference) {
      await v.setPreference(SCRIPTORIUM_PREF_KEY, scriptoriumRecords);
    }
  };

  // Lazy DOM construction on first open OR pre-built hidden root with zero layout footprint
  const refs = {};

  const ensureRootDom = () => {
    ensureStyle();
    let root = doc.getElementById(ROOT_ID);
    if (root) return root;

    root = el(doc, 'div', {
      id: ROOT_ID,
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': 'O.L.I.V. Chronos & Ophis Studio',
      hidden: true,
    });

    const closeBtn = el(doc, 'button', {
      id: 'oliv-chronos-close',
      type: 'button',
      className: 'ocs-close-btn',
      'aria-label': 'Close Chronos & Ophis Studio',
      textContent: '×',
    });
    closeBtn.addEventListener('click', () => close());

    const statusBadge = el(doc, 'span', {
      id: 'oliv-chronos-status-badge',
      className: 'ocs-badge ocs-badge-cyan',
      textContent: 'STAGE 3.0 · SEALED 8 ENGINES',
    });

    const header = el(doc, 'header', { className: 'ocs-header' }, [
      el(doc, 'div', { className: 'ocs-title-wrap' }, [
        el(doc, 'span', {
          className: 'ocs-kicker',
          textContent:
            'SOVEREIGN PLANETARY MATHEMATICAL ENGINE · ZERO LLM MENTAL MATH',
        }),
        el(doc, 'h2', {
          className: 'ocs-title',
          textContent: 'CHRONOS & OPHIS STUDIO',
        }),
      ]),
      el(doc, 'div', { className: 'ocs-header-actions' }, [
        statusBadge,
        closeBtn,
      ]),
    ]);

    const tabDefs = [
      { id: 'ophis', label: '1 · .oph Vault & Z-Inversion' },
      { id: 'sports', label: '2 · 181-Club Sports & CLV' },
      { id: 'radar', label: '3 · CSEP-532 / G2+ & Hurst DCA' },
      { id: 'scriptorium', label: '4 · Scriptorium / Necropolis' },
    ];

    const tabButtons = {};
    const tabPanels = {};
    const tabsBar = el(doc, 'div', {
      className: 'ocs-tabs',
      role: 'tablist',
      'aria-label': 'Chronos Studio Tabs',
    });
    const body = el(doc, 'div', { className: 'ocs-body' });

    for (const def of tabDefs) {
      const btn = el(doc, 'button', {
        id: `oliv-chronos-tab-${def.id}`,
        type: 'button',
        className: 'ocs-tab',
        role: 'tab',
        'aria-selected': String(def.id === activeTab),
        'aria-controls': `oliv-chronos-panel-${def.id}`,
        dataset: { tab: def.id },
        textContent: def.label,
      });
      btn.addEventListener('click', () => switchTab(def.id));
      tabButtons[def.id] = btn;
      tabsBar.appendChild(btn);

      const panel = el(doc, 'section', {
        id: `oliv-chronos-panel-${def.id}`,
        className: 'ocs-panel',
        role: 'tabpanel',
        hidden: def.id !== activeTab,
      });
      tabPanels[def.id] = panel;
      body.appendChild(panel);
    }

    const dialog = el(doc, 'div', { className: 'ocs-dialog' }, [
      header,
      tabsBar,
      body,
    ]);
    root.appendChild(dialog);
    root.addEventListener('click', (ev) => {
      if (ev.target === root) close();
    });

    refs.root = root;
    refs.statusBadge = statusBadge;
    refs.tabButtons = tabButtons;
    refs.tabPanels = tabPanels;

    buildTab1Ophis(tabPanels.ophis);
    buildTab2Sports(tabPanels.sports);
    buildTab3Radar(tabPanels.radar);
    buildTab4Scriptorium(tabPanels.scriptorium);

    doc.body.appendChild(root);
    return root;
  };

  /* ── TAB 1: 3-LAYER .OPH VAULT & Z-INVERSION WORKBENCH ── */
  const buildTab1Ophis = (panel) => {
    const nameInput = el(doc, 'input', {
      id: 'oliv-oph-name',
      type: 'text',
      value: 'Planetary Chronos Anchor',
      enterkeyhint: 'go',
    });
    const layerSelect = el(doc, 'select', { id: 'oliv-oph-layer' }, [
      el(doc, 'option', {
        value: 'OBJECTIVE_EVENT',
        textContent: 'OBJECTIVE_EVENT (Historical/Fixture)',
      }),
      el(doc, 'option', {
        value: 'OBJECTIVE_MARKET',
        textContent: 'OBJECTIVE_MARKET (Macro Regime)',
      }),
      el(doc, 'option', {
        value: 'SUBJECTIVE_OPERATOR',
        textContent: 'SUBJECTIVE_OPERATOR (X_last = Eval Date)',
      }),
    ]);
    const tolSelect = el(doc, 'select', { id: 'oliv-oph-tolerance' }, [
      el(doc, 'option', {
        value: 'EXACT_INTEGER_TENTHS',
        textContent: 'EXACT_INTEGER_TENTHS (24/24)',
      }),
      el(doc, 'option', {
        value: 'V12_LEGACY_IEEE754',
        textContent: 'V12_LEGACY_IEEE754 (v12 Parity)',
      }),
    ]);
    const scoringSelect = el(doc, 'select', { id: 'oliv-oph-scoring' }, [
      el(doc, 'option', {
        value: 'SCORING_SYSTEM__GTE_V8',
        textContent: 'GTE_V8 (Modern v12)',
      }),
      el(doc, 'option', {
        value: 'SCORING_SYSTEM__LTE_V7',
        textContent: 'LTE_V7 (Legacy)',
      }),
    ]);
    const datesArea = el(doc, 'textarea', {
      id: 'oliv-oph-dates',
      value:
        '2024-03-14\n2024-06-21\n2024-09-22\n2024-12-21\n2025-03-20\n2025-06-21\n2025-09-22\n2025-12-21',
    });
    const f8Check = el(doc, 'input', { id: 'oliv-oph-f8', type: 'checkbox' });
    const sunsetCheck = el(doc, 'input', {
      id: 'oliv-oph-sunset',
      type: 'checkbox',
    });

    const runForwardBtn = el(doc, 'button', {
      id: 'oliv-oph-run-forward',
      type: 'button',
      className: 'ocs-btn',
      textContent: 'Evaluate Genuine Ophis v12',
    });
    const saveContainerBtn = el(doc, 'button', {
      id: 'oliv-oph-save-vault',
      type: 'button',
      className: 'ocs-btn ocs-btn-gold',
      textContent: 'Save .oph to Vault',
    });
    const exportOphBtn = el(doc, 'button', {
      id: 'oliv-oph-export-json',
      type: 'button',
      className: 'ocs-btn ocs-btn-ghost',
      textContent: 'Export .oph JSON',
    });

    const zTargetInput = el(doc, 'input', {
      id: 'oliv-zinv-target',
      type: 'text',
      value: '2026-07-20',
      enterkeyhint: 'go',
    });
    const zAnchorInput = el(doc, 'input', {
      id: 'oliv-zinv-anchor',
      type: 'text',
      value: '2026-07-13',
      enterkeyhint: 'go',
    });
    const zMaxYInput = el(doc, 'input', {
      id: 'oliv-zinv-maxy',
      type: 'number',
      value: '2559',
      enterkeyhint: 'go',
    });
    const runZInvBtn = el(doc, 'button', {
      id: 'oliv-chronos-run-zinversion',
      type: 'button',
      className: 'ocs-btn ocs-btn-gold',
      textContent: 'Run Backward Z-Inversion',
    });

    const outputBox = el(doc, 'div', {
      id: 'oliv-oph-output',
      className: 'ocs-list',
    });
    const savedVaultList = el(doc, 'div', {
      id: 'oliv-oph-saved-list',
      className: 'ocs-list',
    });

    const renderSavedOph = () => {
      savedVaultList.replaceChildren();
      if (ophContainers.length === 0) {
        savedVaultList.appendChild(
          el(doc, 'div', {
            className: 'ocs-mono',
            textContent: 'No saved .oph containers yet in olivVault.',
          }),
        );
        return;
      }
      for (const item of ophContainers.slice(0, 20)) {
        const loadBtn = el(doc, 'button', {
          type: 'button',
          className: 'ocs-btn ocs-btn-ghost',
          textContent: 'Load',
        });
        loadBtn.addEventListener('click', () => {
          nameInput.value = item.name || '';
          layerSelect.value = item.layer || 'OBJECTIVE_EVENT';
          datesArea.value = (item.dates || []).join('\n');
        });
        savedVaultList.appendChild(
          el(doc, 'div', { className: 'ocs-item' }, [
            el(doc, 'div', { className: 'ocs-row' }, [
              el(doc, 'strong', { textContent: item.name }),
              el(doc, 'span', {
                className: badgeClass(item.layer),
                textContent: item.layer,
              }),
              loadBtn,
            ]),
            el(doc, 'div', {
              className: 'ocs-mono',
              textContent: `${(item.dates || []).length} X-dates · saved ${item.savedAt || ''}`,
            }),
          ]),
        );
      }
    };

    const renderOphisResult = (res) => {
      outputBox.replaceChildren();
      if (!res?.ok) {
        outputBox.appendChild(
          el(doc, 'div', {
            className: 'ocs-item ocs-mono',
            textContent: `Error: ${res?.error || 'Evaluation failed'}`,
          }),
        );
        return;
      }
      if (res.mode === 'Z_INVERSION') {
        outputBox.appendChild(
          el(doc, 'div', { className: 'ocs-item' }, [
            el(doc, 'div', { className: 'ocs-row' }, [
              el(doc, 'span', {
                className: 'ocs-badge ocs-badge-cyan',
                textContent: 'Z-INVERSION',
              }),
              el(doc, 'span', {
                className: badgeClass(res.epistemicBadge),
                textContent: res.epistemicBadge,
              }),
              el(doc, 'span', {
                className: 'ocs-mono',
                textContent: `Target Z=${res.targetDate} · Anchor X2=${res.anchorX2} · ${res.solutionCount} solved X1 pairs (${res.latencyMs}ms)`,
              }),
            ]),
          ]),
        );
        for (const sol of (res.solutions || []).slice(0, 10)) {
          const fam = sol.sixFilters?.matchedFamilies?.join(', ') || 'BASE';
          outputBox.appendChild(
            el(doc, 'div', { className: 'ocs-item' }, [
              el(doc, 'div', { className: 'ocs-row' }, [
                el(doc, 'strong', {
                  textContent: `X1=${sol.x1} -> X2=${sol.x2} (Y=${sol.yDays}d)`,
                }),
                el(doc, 'span', {
                  className: 'ocs-badge ocs-badge-cyan',
                  textContent: fam,
                }),
              ]),
              el(doc, 'div', {
                className: 'ocs-mono',
                textContent: (sol.matchedOps || [])
                  .map((o) => `${o.id}:${o.equation}`)
                  .join(' | '),
              }),
            ]),
          );
        }
        return;
      }

      const caution = res.smallMsrfCaution;
      outputBox.appendChild(
        el(doc, 'div', { className: 'ocs-item' }, [
          el(doc, 'div', { className: 'ocs-row' }, [
            el(doc, 'span', {
              className: badgeClass(res.epistemicBadge),
              textContent: res.epistemicBadge,
            }),
            el(doc, 'span', {
              className: 'ocs-badge ocs-badge-cyan',
              textContent: `${res.vortexToleranceMode}`,
            }),
            el(doc, 'span', {
              className: caution?.cautionActive
                ? 'ocs-badge ocs-badge-exp'
                : 'ocs-badge ocs-badge-core',
              textContent: caution?.cautionActive
                ? `SMALL-MSRF <=45 LIVE-WIRE 0.5x [${caution.opposingSmallMsrfNumbers.join(',')}]`
                : 'SMALL-MSRF CLEAR (1.0x)',
            }),
          ]),
          el(doc, 'div', {
            className: 'ocs-mono',
            textContent: `Layer=${res.layer} · X=${res.xCount} · Projected=${res.totalProjectedDates} dates · ${res.latencyMs}ms`,
          }),
        ]),
      );
      for (const hit of (res.topHits || []).slice(0, 8)) {
        const tagLabels = (hit.sixFilterTags || [])
          .map(
            (t) =>
              `${t.number}[${(t.matchedFamilies || []).join('/') || 'STD'}]`,
          )
          .join(', ');
        outputBox.appendChild(
          el(doc, 'div', { className: 'ocs-item' }, [
            el(doc, 'div', { className: 'ocs-row' }, [
              el(doc, 'strong', {
                textContent: `${hit.date} · Score ${hit.score}`,
              }),
              el(doc, 'span', {
                className: 'ocs-badge ocs-badge-cyan',
                textContent: `Hits ${hit.hitCount} · MSRF ${hit.msrfHits}`,
              }),
              hit.hasTierVIIApex
                ? el(doc, 'span', {
                    className: 'ocs-badge ocs-badge-exp',
                    textContent: 'TIER VII APEX',
                  })
                : null,
            ]),
            tagLabels
              ? el(doc, 'div', {
                  className: 'ocs-mono',
                  textContent: `631-MSRF 6-Filter: ${tagLabels}`,
                })
              : null,
          ]),
        );
      }
    };

    const executeForward = async () => {
      const dates = datesArea.value
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      try {
        const res = await fetchChronosJson(
          targetWindow,
          '/api/oliv/chronos/ophis-eval',
          {
            method: 'POST',
            body: JSON.stringify({
              mode: 'FORWARD',
              name: nameInput.value.trim(),
              layer: layerSelect.value,
              vortexToleranceMode: tolSelect.value,
              scoringSystem: scoringSelect.value,
              dates,
              filters: { f8MsrfRequired: f8Check.checked },
              applyVenueSunsetShift: sunsetCheck.checked,
              venue: sunsetCheck.checked
                ? { lat: -37.82, lon: 144.983, tz: 'Australia/Melbourne' }
                : null,
            }),
          },
        );
        renderOphisResult(res);
      } catch (err) {
        renderOphisResult({ ok: false, error: err.message });
      }
    };

    const executeZInversion = async () => {
      try {
        const res = await fetchChronosJson(
          targetWindow,
          '/api/oliv/chronos/ophis-eval',
          {
            method: 'POST',
            body: JSON.stringify({
              mode: 'Z_INVERSION',
              targetDate: zTargetInput.value.trim(),
              anchorX2: zAnchorInput.value.trim(),
              maxY: Number.parseInt(zMaxYInput.value, 10) || 2559,
              vortexToleranceMode: tolSelect.value,
            }),
          },
        );
        renderOphisResult(res);
      } catch (err) {
        renderOphisResult({ ok: false, error: err.message });
      }
    };

    runForwardBtn.addEventListener('click', () => void executeForward());
    runZInvBtn.addEventListener('click', () => void executeZInversion());
    zTargetInput.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') void executeZInversion();
    });
    saveContainerBtn.addEventListener('click', async () => {
      const dates = datesArea.value
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      ophContainers.unshift({
        id: `oph-${Date.now()}`,
        name: nameInput.value.trim() || 'Untitled .oph',
        layer: layerSelect.value,
        dates,
        savedAt: new Date().toISOString().slice(0, 19),
      });
      ophContainers = ophContainers.slice(0, 50);
      await persistOphContainers();
      renderSavedOph();
    });
    exportOphBtn.addEventListener('click', () => {
      const payload = JSON.stringify(
        {
          schema: 'oliv.oph.vault.v1',
          exportedAt: new Date().toISOString(),
          containers: ophContainers,
        },
        null,
        2,
      );
      if (typeof Blob !== 'undefined' && targetWindow.URL?.createObjectURL) {
        const url = targetWindow.URL.createObjectURL(
          new Blob([payload], { type: 'application/json' }),
        );
        const a = el(doc, 'a', { href: url, download: 'oliv-oph-vault.json' });
        a.click();
        targetWindow.URL.revokeObjectURL(url);
      }
    });

    panel.appendChild(
      el(doc, 'div', { className: 'ocs-grid' }, [
        el(doc, 'div', { className: 'ocs-card' }, [
          el(doc, 'h3', { textContent: '3-Layer .oph Container Workbench' }),
          el(doc, 'div', { className: 'ocs-row' }, [
            el(doc, 'div', { className: 'ocs-field' }, [
              el(doc, 'label', {
                htmlFor: 'oliv-oph-name',
                textContent: 'Container Name',
              }),
              nameInput,
            ]),
            el(doc, 'div', { className: 'ocs-field' }, [
              el(doc, 'label', {
                htmlFor: 'oliv-oph-layer',
                textContent: 'Protocol Prime Layer',
              }),
              layerSelect,
            ]),
          ]),
          el(doc, 'div', { className: 'ocs-row' }, [
            el(doc, 'div', { className: 'ocs-field' }, [
              el(doc, 'label', {
                htmlFor: 'oliv-oph-tolerance',
                textContent: 'Vortex Tolerance',
              }),
              tolSelect,
            ]),
            el(doc, 'div', { className: 'ocs-field' }, [
              el(doc, 'label', {
                htmlFor: 'oliv-oph-scoring',
                textContent: 'Scoring System',
              }),
              scoringSelect,
            ]),
          ]),
          el(doc, 'div', { className: 'ocs-field' }, [
            el(doc, 'label', {
              htmlFor: 'oliv-oph-dates',
              textContent: 'Historical X-Dates (YYYY-MM-DD, 8–15 recommended)',
            }),
            datesArea,
          ]),
          el(doc, 'div', { className: 'ocs-row' }, [
            el(doc, 'label', { className: 'ocs-check' }, [
              f8Check,
              'F8 MSRF Ghost Filter',
            ]),
            el(doc, 'label', { className: 'ocs-check' }, [
              sunsetCheck,
              '-1.5h Venue Sunset Shift',
            ]),
          ]),
          el(doc, 'div', { className: 'ocs-row' }, [
            runForwardBtn,
            saveContainerBtn,
            exportOphBtn,
          ]),
        ]),
        el(doc, 'div', { className: 'ocs-card' }, [
          el(doc, 'h3', { textContent: 'Backward Z-Inversion Solver' }),
          el(doc, 'div', { className: 'ocs-row' }, [
            el(doc, 'div', { className: 'ocs-field' }, [
              el(doc, 'label', {
                htmlFor: 'oliv-zinv-target',
                textContent: 'Target Z-Date',
              }),
              zTargetInput,
            ]),
            el(doc, 'div', { className: 'ocs-field' }, [
              el(doc, 'label', {
                htmlFor: 'oliv-zinv-anchor',
                textContent: 'Anchor X2 (< Z)',
              }),
              zAnchorInput,
            ]),
            el(doc, 'div', { className: 'ocs-field' }, [
              el(doc, 'label', {
                htmlFor: 'oliv-zinv-maxy',
                textContent: 'Max Y (days)',
              }),
              zMaxYInput,
            ]),
          ]),
          el(doc, 'div', { className: 'ocs-row' }, [runZInvBtn]),
          el(doc, 'h3', { textContent: 'Saved .oph Vault (IndexedDB)' }),
          savedVaultList,
        ]),
      ]),
    );
    panel.appendChild(
      el(doc, 'div', { className: 'ocs-card', style: 'margin-top:12px;' }, [
        el(doc, 'h3', { textContent: 'Ophis v12 & Z-Inversion Output' }),
        outputBox,
      ]),
    );
    refs.renderSavedOph = renderSavedOph;
  };

  /* ── TAB 2: PRE-HYDRATED 181-CLUB ENG_01..ENG_06 SPORTS & 4-WAY CLV DESK ── */
  const buildTab2Sports = (panel) => {
    const leagueSelect = el(doc, 'select', { id: 'oliv-sports-league' }, [
      el(doc, 'option', {
        value: 'AFL',
        textContent: 'AFL (18 clubs · ENG_01/05/06)',
      }),
      el(doc, 'option', {
        value: 'AFLW',
        textContent: 'AFLW (18 clubs · ENG_01)',
      }),
      el(doc, 'option', {
        value: 'NRL',
        textContent: 'NRL (17 clubs · ENG_02/03/04)',
      }),
      el(doc, 'option', {
        value: 'NFL',
        textContent: 'NFL (32 clubs · Experimental)',
      }),
      el(doc, 'option', {
        value: 'EURO5',
        textContent: 'Euro-5 Soccer (96 clubs · Experimental)',
      }),
    ]);
    const homeSelect = el(doc, 'select', { id: 'oliv-sports-home' });
    const awaySelect = el(doc, 'select', { id: 'oliv-sports-away' });
    const matchDateInput = el(doc, 'input', {
      id: 'oliv-sports-date',
      type: 'text',
      value: '2026-04-18',
      enterkeyhint: 'go',
    });
    const homeOddsInput = el(doc, 'input', {
      id: 'oliv-sports-home-odds',
      type: 'number',
      step: '0.01',
      value: '1.85',
      enterkeyhint: 'go',
    });
    const awayOddsInput = el(doc, 'input', {
      id: 'oliv-sports-away-odds',
      type: 'number',
      step: '0.01',
      value: '1.98',
      enterkeyhint: 'go',
    });
    const totalLineInput = el(doc, 'input', {
      id: 'oliv-sports-total-line',
      type: 'number',
      step: '0.5',
      value: '164.5',
      enterkeyhint: 'go',
    });
    const closeHomeOddsInput = el(doc, 'input', {
      id: 'oliv-sports-close-home',
      type: 'number',
      step: '0.01',
      placeholder: 'Optional Close Home',
      enterkeyhint: 'go',
    });
    const closeAwayOddsInput = el(doc, 'input', {
      id: 'oliv-sports-close-away',
      type: 'number',
      step: '0.01',
      placeholder: 'Optional Close Away',
      enterkeyhint: 'go',
    });

    const scanBtn = el(doc, 'button', {
      id: 'oliv-chronos-scan-sports',
      type: 'button',
      className: 'ocs-btn',
      textContent: 'Scan Sealed ENG_01..ENG_06',
    });
    const aflAutofillBtn = el(doc, 'button', {
      id: 'oliv-sports-afl-autofill',
      type: 'button',
      className: 'ocs-btn ocs-btn-gold',
      textContent: 'Server-Cached AFL Round Autofill',
    });
    const appendHomeWinBtn = el(doc, 'button', {
      id: 'oliv-sports-append-home-win',
      type: 'button',
      className: 'ocs-btn ocs-btn-ghost',
      textContent: '+1 Home Win',
    });
    const appendAwayWinBtn = el(doc, 'button', {
      id: 'oliv-sports-append-away-win',
      type: 'button',
      className: 'ocs-btn ocs-btn-ghost',
      textContent: '+1 Away Win',
    });

    const fixturesList = el(doc, 'div', {
      id: 'oliv-sports-fixtures',
      className: 'ocs-row',
    });
    const resultsBox = el(doc, 'div', {
      id: 'oliv-sports-output',
      className: 'ocs-list',
    });

    const populateClubs = () => {
      const lg = leagueSelect.value;
      const list = manifestData?.sportsDirectory?.leagues?.[lg] || [];
      homeSelect.replaceChildren();
      awaySelect.replaceChildren();
      for (const c of list) {
        const label = c.subLeague
          ? `${c.name} (${c.subLeague} · Elo ${c.elo})`
          : `${c.name} (Elo ${c.elo})`;
        homeSelect.appendChild(
          el(doc, 'option', { value: c.name, textContent: label }),
        );
        awaySelect.appendChild(
          el(doc, 'option', { value: c.name, textContent: label }),
        );
      }
      if (awaySelect.options.length > 1) awaySelect.selectedIndex = 1;
      const defaultTotals = {
        AFL: '164.5',
        AFLW: '74.5',
        NRL: '43.5',
        NFL: '45.5',
        EURO5: '2.5',
      };
      totalLineInput.value = defaultTotals[lg] || '44.5';
      appendedHomeResults = [];
      appendedAwayResults = [];
    };

    leagueSelect.addEventListener('change', populateClubs);

    appendHomeWinBtn.addEventListener('click', () => {
      appendedHomeResults.push({
        date: matchDateInput.value.trim(),
        result: 'WIN',
        location: 'HOME',
      });
      appendHomeWinBtn.textContent = `+1 Home Win (${appendedHomeResults.length})`;
    });
    appendAwayWinBtn.addEventListener('click', () => {
      appendedAwayResults.push({
        date: matchDateInput.value.trim(),
        result: 'WIN',
        location: 'AWAY',
      });
      appendAwayWinBtn.textContent = `+1 Away Win (${appendedAwayResults.length})`;
    });

    const runSportsScan = async () => {
      try {
        const res = await fetchChronosJson(
          targetWindow,
          '/api/oliv/chronos/sports-scanner',
          {
            method: 'POST',
            body: JSON.stringify({
              league: leagueSelect.value,
              homeTeam: homeSelect.value,
              awayTeam: awaySelect.value,
              matchDate: matchDateInput.value.trim(),
              homeOdds: Number(homeOddsInput.value),
              awayOdds: Number(awayOddsInput.value),
              totalOpenLine: Number(totalLineInput.value) || null,
              closeHomeOdds: Number(closeHomeOddsInput.value) || null,
              closeAwayOdds: Number(closeAwayOddsInput.value) || null,
              nLiveScriptorium: scriptoriumRecords.filter(
                (r) => r.outcome === 'HIT' || r.outcome === 'MISS',
              ).length,
              appendedHomeResults,
              appendedAwayResults,
            }),
          },
        );
        lastSportsScan = res;
        renderSportsResult(res);
      } catch (err) {
        resultsBox.replaceChildren(
          el(doc, 'div', {
            className: 'ocs-item ocs-mono',
            textContent: `Scan error: ${err.message}`,
          }),
        );
      }
    };

    const renderSportsResult = (res) => {
      resultsBox.replaceChildren();
      if (!res?.ok) {
        resultsBox.appendChild(
          el(doc, 'div', {
            className: 'ocs-item ocs-mono',
            textContent: res?.reason || res?.error || 'PASS',
          }),
        );
        return;
      }

      const logBtn = el(doc, 'button', {
        type: 'button',
        className: 'ocs-btn ocs-btn-gold',
        textContent: 'Pre-Register to Scriptorium (SHA-256)',
      });
      logBtn.addEventListener('click', async () => {
        const top = res.signals?.[0];
        const futureIso = new Date(Date.now() + 86_400_000).toISOString();
        await registerForecast({
          engineId: top?.engineId || 'ENG_01_AFLW_CONSENSUS_HAWKES_ML',
          targetLabel: `${res.league}: ${res.home?.name} vs ${res.away?.name} (${top ? `${top.market} ${top.side}` : 'WATCH'})`,
          targetWindowStart: futureIso,
          pMkt: top?.pMkt ?? res.marketProbs?.pHome ?? 0.5,
          deltaEta: top?.deltaEta ?? 0.25,
          killCriterion: `Overround ${res.overround} · Baker-McHale ${top?.recommendedStakeUnits ?? 0}u · Conformal80 [${res.conformal?.marginHome?.band80?.join(', ')}]`,
        });
        switchTab('scriptorium');
      });

      const margin80 = res.conformal?.marginHome?.band80?.join(' to ') ?? 'n/a';
      const margin90 = res.conformal?.marginHome?.band90?.join(' to ') ?? 'n/a';
      const tot80 = res.conformal?.gameTotal?.band80?.join(' to ') ?? 'n/a';
      const tot90 = res.conformal?.gameTotal?.band90?.join(' to ') ?? 'n/a';

      resultsBox.appendChild(
        el(doc, 'div', { className: 'ocs-item' }, [
          el(doc, 'div', { className: 'ocs-row' }, [
            el(doc, 'strong', {
              textContent: `${res.league} · ${res.home?.name} vs ${res.away?.name}`,
            }),
            el(doc, 'span', {
              className: badgeClass(res.epistemicBadge),
              textContent: res.epistemicBadge,
            }),
            el(doc, 'span', {
              className: 'ocs-badge ocs-badge-cyan',
              textContent: `Total Stake: ${res.totalRecommendedUnits}u (<=3.0u Cap)`,
            }),
            logBtn,
          ]),
          el(doc, 'div', {
            className: 'ocs-mono',
            textContent: `Diurnal(-1.5h)=${res.effectiveDiurnalDate} · Overround=${res.overround} · Consensus=${res.consensus?.alignmentTier}(${res.consensus?.pick || 'PASS'}) · F8=${res.ophisDualTrack?.f8Pick || 'NONE'} · ΔElo=${res.hawkes?.deltaElo} · Pace=${res.hawkes?.combinedScoringPace}`,
          }),
          el(doc, 'div', {
            className: 'ocs-mono',
            textContent: `Split Conformal Margin: 80% [${margin80}] | 90% [${margin90}] · Game Total (>=0 clip): 80% [${tot80}] | 90% [${tot90}]`,
          }),
          res.clv?.moneylineHome
            ? el(doc, 'div', {
                className: 'ocs-mono',
                textContent: `4-Way Line-Adjusted CLV: Home ${res.clv.moneylineHome.clvProbPct}% | Away ${res.clv.moneylineAway?.clvProbPct ?? 'n/a'}%`,
              })
            : null,
        ]),
      );

      if (Array.isArray(res.signals) && res.signals.length > 0) {
        for (const sig of res.signals) {
          resultsBox.appendChild(
            el(doc, 'div', { className: 'ocs-item' }, [
              el(doc, 'div', { className: 'ocs-row' }, [
                el(doc, 'strong', {
                  textContent: `${sig.engineId} · ${sig.side} @ ${sig.decimalOdds}`,
                }),
                el(doc, 'span', {
                  className: badgeClass(sig.badge),
                  textContent: sig.badge,
                }),
                el(doc, 'span', {
                  className: 'ocs-badge ocs-badge-core',
                  textContent: `Baker-McHale ${sig.recommendedStakeUnits}u`,
                }),
              ]),
              el(doc, 'div', {
                className: 'ocs-mono',
                textContent: `${sig.rationale} · pMkt=${sig.pMkt} -> pModel=${sig.pModel} (Δη=${sig.deltaEta}, S_BM=${sig.bakerMcHale?.shrinkageFactor})`,
              }),
            ]),
          );
        }
      } else {
        resultsBox.appendChild(
          el(doc, 'div', {
            className: 'ocs-item ocs-mono',
            textContent:
              'DISPOSITION: PASS — No sealed ENG_01..ENG_06 or Experimental threshold triggered (Conformal bands & Hawkes telemetry still logged above).',
          }),
        );
      }
    };

    aflAutofillBtn.addEventListener('click', async () => {
      try {
        const res = await fetchChronosJson(
          targetWindow,
          '/api/oliv/chronos/afl-fixtures?year=2026&round=6',
        );
        fixturesList.replaceChildren();
        for (const fx of (res.fixtures || []).slice(0, 6)) {
          const btn = el(doc, 'button', {
            type: 'button',
            className: 'ocs-btn ocs-btn-ghost',
            textContent: `${fx.homeTeam} v ${fx.awayTeam}`,
          });
          btn.addEventListener('click', () => {
            leagueSelect.value = 'AFL';
            populateClubs();
            homeSelect.value = fx.homeTeam;
            awaySelect.value = fx.awayTeam;
            if (fx.date) matchDateInput.value = fx.date;
          });
          fixturesList.appendChild(btn);
        }
      } catch (err) {
        fixturesList.replaceChildren(
          el(doc, 'span', {
            className: 'ocs-mono',
            textContent: `Fixtures unavailable: ${err.message}`,
          }),
        );
      }
    });

    scanBtn.addEventListener('click', () => void runSportsScan());

    panel.appendChild(
      el(doc, 'div', { className: 'ocs-card' }, [
        el(doc, 'h3', {
          textContent:
            'Pre-Hydrated 181-Club Sports, Totals & 4-Way CLV Desk (MLB Locked PASS)',
        }),
        el(doc, 'div', { className: 'ocs-row' }, [
          el(doc, 'div', { className: 'ocs-field' }, [
            el(doc, 'label', {
              htmlFor: 'oliv-sports-league',
              textContent: 'League',
            }),
            leagueSelect,
          ]),
          el(doc, 'div', { className: 'ocs-field' }, [
            el(doc, 'label', {
              htmlFor: 'oliv-sports-home',
              textContent: 'Home Club',
            }),
            homeSelect,
          ]),
          el(doc, 'div', { className: 'ocs-field' }, [
            el(doc, 'label', {
              htmlFor: 'oliv-sports-away',
              textContent: 'Away Club',
            }),
            awaySelect,
          ]),
          el(doc, 'div', { className: 'ocs-field' }, [
            el(doc, 'label', {
              htmlFor: 'oliv-sports-date',
              textContent: 'Match Date',
            }),
            matchDateInput,
          ]),
        ]),
        el(doc, 'div', { className: 'ocs-row' }, [
          el(doc, 'div', { className: 'ocs-field' }, [
            el(doc, 'label', {
              htmlFor: 'oliv-sports-home-odds',
              textContent: 'Home Open Odds',
            }),
            homeOddsInput,
          ]),
          el(doc, 'div', { className: 'ocs-field' }, [
            el(doc, 'label', {
              htmlFor: 'oliv-sports-away-odds',
              textContent: 'Away Open Odds',
            }),
            awayOddsInput,
          ]),
          el(doc, 'div', { className: 'ocs-field' }, [
            el(doc, 'label', {
              htmlFor: 'oliv-sports-total-line',
              textContent: 'Total Open Line',
            }),
            totalLineInput,
          ]),
          el(doc, 'div', { className: 'ocs-field' }, [
            el(doc, 'label', {
              htmlFor: 'oliv-sports-close-home',
              textContent: 'Close Home (CLV)',
            }),
            closeHomeOddsInput,
          ]),
          el(doc, 'div', { className: 'ocs-field' }, [
            el(doc, 'label', {
              htmlFor: 'oliv-sports-close-away',
              textContent: 'Close Away (CLV)',
            }),
            closeAwayOddsInput,
          ]),
        ]),
        el(doc, 'div', { className: 'ocs-row' }, [
          scanBtn,
          aflAutofillBtn,
          appendHomeWinBtn,
          appendAwayWinBtn,
        ]),
        fixturesList,
      ]),
    );
    panel.appendChild(
      el(doc, 'div', { className: 'ocs-card', style: 'margin-top:12px;' }, [
        el(doc, 'h3', {
          textContent:
            'Sealed Engine Signal, Baker-McHale Kelly & Split Conformal Bands',
        }),
        resultsBox,
      ]),
    );
    refs.populateClubs = populateClubs;
  };

  /* ── TAB 3: ENG_07 / ENG_08 CSEP-532, G2+ GIC, INFRASTRUCTURE & HURST DCA ── */
  const flyToStressCell = (cell) => {
    if (!cell || !Number.isFinite(cell.lat) || !Number.isFinite(cell.lon)) {
      return false;
    }
    const bridge = getRenderBridge();
    const cellsToDraw = radarData?.seismic?.topAlerts?.slice(0, 20) || [cell];
    const arcs = cell.antipode
      ? [
          {
            id: `antipode-${cell.cellKey}`,
            fromLat: cell.lat,
            fromLon: cell.lon,
            toLat: cell.antipode.lat,
            toLon: cell.antipode.lon,
            color: '#D4AF37',
            label: `Antipode ${cell.cellKey}`,
          },
        ]
      : [];
    bridge?.syncChronosOverlays?.({ stressCells: cellsToDraw, arcs });
    const flown =
      bridge?.flyToDegrees?.({
        lon: cell.lon,
        lat: cell.lat,
        height: 2_800_000,
        headingDeg: 0,
        pitchDeg: -72,
        duration: 1.4,
      }) ?? false;
    targetWindow.__OLIV_LAST_CHRONOS_FLIGHT__ = {
      cellKey: cell.cellKey,
      lat: cell.lat,
      lon: cell.lon,
      tier: cell.tier,
      bridgeReady: Boolean(bridge?.isReady?.()),
      flown,
      at: Date.now(),
    };
    close();
    return flown || true;
  };

  const buildTab3Radar = (panel) => {
    const refreshLiveBtn = el(doc, 'button', {
      id: 'oliv-radar-refresh-live',
      type: 'button',
      className: 'ocs-btn',
      textContent: 'Refresh Live USGS/NOAA Delta',
    });
    const clearOverlaysBtn = el(doc, 'button', {
      id: 'oliv-radar-clear-3d',
      type: 'button',
      className: 'ocs-btn ocs-btn-ghost',
      textContent: 'Clear 3D Stress Overlays',
    });
    const assetSelect = el(
      doc,
      'select',
      { id: 'oliv-macro-asset' },
      ['GOLD', 'SILVER', 'COPPER', 'OIL', 'URANIUM', 'BTC', 'SPX', 'AXJO'].map(
        (code) => el(doc, 'option', { value: code, textContent: code }),
      ),
    );
    const yearInput = el(doc, 'input', {
      id: 'oliv-chronicon-year',
      type: 'number',
      value: '2040',
      enterkeyhint: 'go',
    });
    const evalMacroBtn = el(doc, 'button', {
      id: 'oliv-macro-eval-btn',
      type: 'button',
      className: 'ocs-btn ocs-btn-gold',
      textContent: 'Compute Hurst DCA & 8-Vector Chronicon',
    });

    const radarSummary = el(doc, 'div', {
      id: 'oliv-radar-summary',
      className: 'ocs-list',
    });
    const stressCellsList = el(doc, 'div', {
      id: 'oliv-radar-cells',
      className: 'ocs-list',
    });
    const macroBox = el(doc, 'div', {
      id: 'oliv-macro-output',
      className: 'ocs-list',
    });

    const renderRadar = (data) => {
      radarSummary.replaceChildren();
      stressCellsList.replaceChildren();
      if (!data?.ok) return;
      const c = data.seismic?.counts || {};
      const g2 = data.spaceWeatherG2?.today || {};
      const infraTot =
        data.seismic?.infrastructureSummary?.activeAlertCellsInfra || {};
      radarSummary.appendChild(
        el(doc, 'div', { className: 'ocs-item' }, [
          el(doc, 'div', { className: 'ocs-row' }, [
            el(doc, 'span', {
              className: 'ocs-badge ocs-badge-core',
              textContent: 'ENG_07 CSEP-532 (532 ACTIVE CELLS)',
            }),
            el(doc, 'span', {
              className: 'ocs-badge ocs-badge-warn',
              textContent: `CRIT ${c.CRITICAL_LAIC ?? 0}`,
            }),
            el(doc, 'span', {
              className: 'ocs-badge ocs-badge-exp',
              textContent: `WARN ${c.WARNING ?? 0}`,
            }),
            el(doc, 'span', {
              className: 'ocs-badge ocs-badge-cyan',
              textContent: `WATCH ${c.WATCH ?? 0}`,
            }),
          ]),
          el(doc, 'div', {
            className: 'ocs-mono',
            textContent: `ENG_08 NOAA G2+ (27.2753d Bartels): ${g2.status || 'QUIET'} (score ${g2.bartelsScore ?? 0}/${g2.thresholdQ80 ?? 1.13}) · A-Seq O(1) Sentinel: ${data.aSeqSentinel?.status || 'NOMINAL'}`,
          }),
          el(doc, 'div', {
            className: 'ocs-mono',
            textContent: `Critical Infra inside Active Cells: ${infraTot.cables ?? 0} submarine cables · ${infraTot.dams ?? 0} dams · ${infraTot.datacenters ?? 0} data centers · ${infraTot.military ?? 0} military sites`,
          }),
        ]),
      );

      for (const cell of (data.seismic?.topAlerts || []).slice(0, 10)) {
        const flyBtn = el(doc, 'button', {
          type: 'button',
          className: 'ocs-btn ocs-btn-gold',
          dataset: { flyCell: cell.cellKey },
          textContent: 'Fly to Stress Cell',
        });
        flyBtn.addEventListener('click', () => flyToStressCell(cell));
        const inf = cell.infra || {};
        stressCellsList.appendChild(
          el(doc, 'div', { className: 'ocs-item' }, [
            el(doc, 'div', { className: 'ocs-row' }, [
              el(doc, 'strong', {
                textContent: `${cell.cellKey} (${cell.lat}°, ${cell.lon}°)`,
              }),
              el(doc, 'span', {
                className: badgeClass(cell.tier),
                textContent: cell.tier,
              }),
              flyBtn,
            ]),
            el(doc, 'div', {
              className: 'ocs-mono',
              textContent: `b(t)=${cell.bValue ?? 'n/a'} · ETAS=${cell.etasIntensity ?? 'n/a'} · Infra: cables=${inf.cables ?? 0}, dams=${inf.dams ?? 0}, DC=${inf.datacenters ?? 0}, mil=${inf.military ?? 0}`,
            }),
          ]),
        );
      }
    };

    const renderMacro = (data) => {
      macroBox.replaceChildren();
      if (!data?.ok) return;
      const dca = data.macroDca;
      const chr = data.chronicon;
      const locks = (chr?.isometricMatrix?.locks || [])
        .map((l) => `${l.mirrorYear} (${l.vectors.join('+')})`)
        .join(' · ');
      macroBox.appendChild(
        el(doc, 'div', { className: 'ocs-item' }, [
          el(doc, 'div', { className: 'ocs-row' }, [
            el(doc, 'strong', {
              textContent: `${dca.assetName} · Tranche DCA ${dca.trancheMultiplier}x`,
            }),
            el(doc, 'span', {
              className: dca.randomWalkVeto
                ? 'ocs-badge ocs-badge-exp'
                : 'ocs-badge ocs-badge-core',
              textContent: dca.randomWalkVeto
                ? 'RANDOM_WALK_VETO (1.0x HOLD)'
                : dca.regimeGate,
            }),
            el(doc, 'span', {
              className: 'ocs-badge ocs-badge-cyan',
              textContent: '8/8 Holdout Sortino Lift',
            }),
          ]),
          el(doc, 'div', {
            className: 'ocs-mono',
            textContent: `H(126d)=${dca.hurst126?.h} · H(252d)=${dca.hurst252?.h} · Bounds [0.5x–2.0x] · Gann/ZigZag Sniping Permanently Blocked`,
          }),
          el(doc, 'div', {
            className: 'ocs-mono',
            textContent: `Chronicon ${chr.chroniconReset.equation} (${chr.chroniconReset.triadTotalYears}yr / ${chr.chroniconReset.triadSacred360Years} sacred-360yr) · Year ${chr.targetYear} Locks: ${locks || 'None'}`,
          }),
        ]),
      );
    };

    const loadRadar = async (live = false) => {
      try {
        radarData = await fetchChronosJson(
          targetWindow,
          `/api/oliv/chronos/live-radar${live ? '?live=1' : ''}`,
        );
        renderRadar(radarData);
      } catch (err) {
        radarSummary.replaceChildren(
          el(doc, 'div', {
            className: 'ocs-item ocs-mono',
            textContent: `Radar error: ${err.message}`,
          }),
        );
      }
    };

    const loadMacro = async () => {
      try {
        macroData = await fetchChronosJson(
          targetWindow,
          '/api/oliv/chronos/macro-chronicon',
          {
            method: 'POST',
            body: JSON.stringify({
              asset: assetSelect.value,
              year: Number.parseInt(yearInput.value, 10) || 2040,
            }),
          },
        );
        renderMacro(macroData);
      } catch (err) {
        macroBox.replaceChildren(
          el(doc, 'div', {
            className: 'ocs-item ocs-mono',
            textContent: `Macro error: ${err.message}`,
          }),
        );
      }
    };

    refreshLiveBtn.addEventListener('click', () => void loadRadar(true));
    clearOverlaysBtn.addEventListener('click', () => {
      getRenderBridge()?.clearChronosOverlays?.();
    });
    evalMacroBtn.addEventListener('click', () => void loadMacro());

    panel.appendChild(
      el(doc, 'div', { className: 'ocs-card' }, [
        el(doc, 'h3', {
          textContent:
            'ENG_07 CSEP-532 Seismic, ENG_08 G2+ GIC & Critical Infrastructure Fusion',
        }),
        el(doc, 'div', { className: 'ocs-row' }, [
          refreshLiveBtn,
          clearOverlaysBtn,
        ]),
        radarSummary,
        stressCellsList,
      ]),
    );
    panel.appendChild(
      el(doc, 'div', { className: 'ocs-card', style: 'margin-top:12px;' }, [
        el(doc, 'h3', {
          textContent:
            '8-Vector Isometric Chronicon & Rolling Hurst 0.5x–2.0x Weekly Tranche DCA',
        }),
        el(doc, 'div', { className: 'ocs-row' }, [
          el(doc, 'div', { className: 'ocs-field' }, [
            el(doc, 'label', {
              htmlFor: 'oliv-macro-asset',
              textContent: 'Macro Asset (8/8 Holdout)',
            }),
            assetSelect,
          ]),
          el(doc, 'div', { className: 'ocs-field' }, [
            el(doc, 'label', {
              htmlFor: 'oliv-chronicon-year',
              textContent: 'Isometric Year',
            }),
            yearInput,
          ]),
          evalMacroBtn,
        ]),
        macroBox,
      ]),
    );

    refs.loadRadar = loadRadar;
    refs.loadMacro = loadMacro;
  };

  /* ── TAB 4: SCRIPTORIUM / NECROPOLIS WEBCRYPTO SHA-256 FORWARD LEDGER ── */
  const registerForecast = async ({
    engineId,
    targetLabel,
    targetWindowStart,
    pMkt = 0.5,
    deltaEta = 0.25,
    killCriterion = 'Wald M_t <= 0.05 decay quarantine',
  }) => {
    const createdAt = new Date().toISOString();
    const startMs = Date.parse(targetWindowStart);
    const createdMs = Date.parse(createdAt);
    if (!Number.isFinite(startMs) || createdMs >= startMs) {
      throw new Error(
        'Strict pre-registration rule: createdAt must be strictly earlier than targetWindowStart.',
      );
    }
    const corePayload = {
      engineId: String(engineId || 'ENG_01_AFLW_CONSENSUS_HAWKES_ML'),
      targetLabel: String(targetLabel || 'Forward Planetary Forecast').trim(),
      createdAt,
      targetWindowStart: new Date(startMs).toISOString(),
      pMkt: clampProb(Number(pMkt)),
      deltaEta: Number.isFinite(Number(deltaEta)) ? Number(deltaEta) : 0.25,
      killCriterion: String(killCriterion || '').trim(),
    };
    const sha256 = await computeSha256Hex(corePayload);
    const record = {
      id: `scr-${Date.now()}-${sha256.slice(0, 8)}`,
      ...corePayload,
      sha256,
      outcome: 'PENDING',
      clvPct: null,
      gradedAt: null,
    };
    scriptoriumRecords.unshift(record);
    scriptoriumRecords = scriptoriumRecords.slice(0, 500);
    await persistScriptorium();
    refs.renderScriptorium?.();
    return record;
  };

  const gradeForecast = async (recordId, outcome, clvPct = null) => {
    const rec = scriptoriumRecords.find((r) => r.id === recordId);
    if (!rec) return null;
    rec.outcome = String(outcome || 'PENDING').toUpperCase();
    rec.gradedAt = new Date().toISOString();
    if (clvPct !== null && Number.isFinite(Number(clvPct))) {
      rec.clvPct = Number(clvPct);
    }
    await persistScriptorium();
    refs.renderScriptorium?.();
    return rec;
  };

  const buildTab4Scriptorium = (panel) => {
    const engInput = el(
      doc,
      'select',
      { id: 'oliv-scr-engine' },
      [
        'ENG_01_AFLW_CONSENSUS_HAWKES_ML',
        'ENG_02_NRL_HCAP_STRAIN_ELO_OPEN_CLV',
        'ENG_03_NRL_HCAP_ALIGNED_HAWKES_OPEN_CLV',
        'ENG_04_NRL_ML_STRAIN_ELO_OPEN_CLV',
        'ENG_05_AFL_TOTALS_MARVEL_INDOOR_OVER',
        'ENG_06_AFL_TOTALS_LOW_PACE_UNDER',
        'ENG_07_CSEP532_SEISMIC_ETAS_BDROP_LAIC',
        'ENG_08_GFZ_G2_BARTELS_27D_SPACE_WEATHER',
      ].map((id) => el(doc, 'option', { value: id, textContent: id })),
    );

    const labelInput = el(doc, 'input', {
      id: 'oliv-scr-label',
      type: 'text',
      placeholder: 'Forecast description (e.g. ENG_01 Geelong ML)',
      enterkeyhint: 'go',
    });
    const windowInput = el(doc, 'input', {
      id: 'oliv-scr-window',
      type: 'text',
      value: new Date(Date.now() + 86_400_000).toISOString().slice(0, 16) + 'Z',
      enterkeyhint: 'go',
    });
    const pmktInput = el(doc, 'input', {
      id: 'oliv-scr-pmkt',
      type: 'number',
      step: '0.01',
      value: '0.55',
      enterkeyhint: 'go',
    });
    const killInput = el(doc, 'input', {
      id: 'oliv-scr-kill',
      type: 'text',
      value: 'Auto-quarantine if Ville M_t <= 0.05',
      enterkeyhint: 'go',
    });
    const regBtn = el(doc, 'button', {
      id: 'oliv-scr-register-btn',
      type: 'button',
      className: 'ocs-btn ocs-btn-gold',
      textContent: 'Pre-Register (WebCrypto SHA-256)',
    });
    const syncUpstashBtn = el(doc, 'button', {
      id: 'oliv-scr-sync-upstash',
      type: 'button',
      className: 'ocs-btn ocs-btn-ghost',
      textContent: 'Sync Vault -> Upstash',
    });
    const exportScrBtn = el(doc, 'button', {
      id: 'oliv-scr-export',
      type: 'button',
      className: 'ocs-btn ocs-btn-ghost',
      textContent: 'Export Ledger JSON',
    });
    const scrStatusMsg = el(doc, 'div', {
      id: 'oliv-scr-status',
      className: 'ocs-mono',
    });
    const villeBox = el(doc, 'div', {
      id: 'oliv-scr-ville-meter',
      className: 'ocs-item',
    });
    const ledgerList = el(doc, 'div', {
      id: 'oliv-scr-ledger',
      className: 'ocs-list',
    });

    const necroSearchInput = el(doc, 'input', {
      id: 'oliv-necro-search',
      type: 'search',
      placeholder: 'Filter Necropolis (e.g. MLB, Rule 54, SSB, Gann)...',
      enterkeyhint: 'go',
    });
    const necroList = el(doc, 'div', {
      id: 'oliv-necro-list',
      className: 'ocs-list',
    });

    const renderNecropolis = () => {
      necroList.replaceChildren();
      const q = necroSearchInput.value.trim().toLowerCase();
      const items = (manifestData?.necropolis || []).filter(
        (item) =>
          !q ||
          item.id.toLowerCase().includes(q) ||
          item.domain.toLowerCase().includes(q) ||
          item.summary.toLowerCase().includes(q),
      );
      for (const item of items) {
        necroList.appendChild(
          el(doc, 'div', { className: 'ocs-item' }, [
            el(doc, 'div', { className: 'ocs-row' }, [
              el(doc, 'strong', { textContent: item.id }),
              el(doc, 'span', {
                className: 'ocs-badge ocs-badge-warn',
                textContent: item.status,
              }),
            ]),
            el(doc, 'div', {
              className: 'ocs-mono',
              textContent: `${item.summary} (${item.evidence})`,
            }),
          ]),
        );
      }
    };

    const renderScriptorium = () => {
      const ville = computeClientVilleEProcess(scriptoriumRecords);
      const pct = Math.max(
        4,
        Math.min(100, Math.round(((ville.logM + 3.0) / 6.0) * 100)),
      );
      villeBox.replaceChildren(
        el(doc, 'div', { className: 'ocs-row' }, [
          el(doc, 'strong', {
            id: 'oliv-ville-m-value',
            textContent: `Ville Logit-Offset e-Process M_t = ${ville.mValue} (logM = ${ville.logM})`,
          }),
          el(doc, 'span', {
            id: 'oliv-ville-status-badge',
            className: badgeClass(ville.status),
            textContent: ville.status,
          }),
        ]),
        el(doc, 'div', { className: 'ocs-meter' }, [
          el(doc, 'div', {
            className: 'ocs-meter-fill',
            style: `width:${pct}%`,
            dataset: { state: ville.mValue < 1 ? 'decay' : 'edge' },
          }),
        ]),
        el(doc, 'div', {
          className: 'ocs-mono',
          textContent: `W=${ville.wins} · L=${ville.losses} · PUSH=${ville.pushes} (ΔlogM=0) · Pending=${ville.pending} · Promotion >= 20.0 (α<=0.05) · Wald Decay <= 0.05`,
        }),
      );

      ledgerList.replaceChildren();
      if (scriptoriumRecords.length === 0) {
        ledgerList.appendChild(
          el(doc, 'div', {
            className: 'ocs-mono',
            textContent:
              'No forward predictions pre-registered in Scriptorium yet.',
          }),
        );
        return;
      }

      for (const rec of scriptoriumRecords.slice(0, 40)) {
        const hitBtn = el(doc, 'button', {
          type: 'button',
          className: 'ocs-btn',
          dataset: { gradeId: rec.id, gradeOutcome: 'HIT' },
          textContent: 'HIT',
        });
        const missBtn = el(doc, 'button', {
          type: 'button',
          className: 'ocs-btn ocs-btn-danger',
          dataset: { gradeId: rec.id, gradeOutcome: 'MISS' },
          textContent: 'MISS',
        });
        const pushBtn = el(doc, 'button', {
          type: 'button',
          className: 'ocs-btn ocs-btn-ghost',
          dataset: { gradeId: rec.id, gradeOutcome: 'PUSH' },
          textContent: 'PUSH',
        });
        hitBtn.addEventListener(
          'click',
          () => void gradeForecast(rec.id, 'HIT'),
        );
        missBtn.addEventListener(
          'click',
          () => void gradeForecast(rec.id, 'MISS'),
        );
        pushBtn.addEventListener(
          'click',
          () => void gradeForecast(rec.id, 'PUSH'),
        );

        ledgerList.appendChild(
          el(
            doc,
            'div',
            { className: 'ocs-item', dataset: { recordId: rec.id } },
            [
              el(doc, 'div', { className: 'ocs-row' }, [
                el(doc, 'strong', { textContent: rec.targetLabel }),
                el(doc, 'span', {
                  className: badgeClass(rec.outcome),
                  textContent: rec.outcome,
                }),
                el(doc, 'span', {
                  className: 'ocs-badge ocs-badge-cyan',
                  textContent: rec.engineId,
                }),
              ]),
              el(doc, 'div', {
                className: 'ocs-mono',
                textContent: `SHA-256: ${rec.sha256} · pMkt=${rec.pMkt} · Created ${rec.createdAt} < Window ${rec.targetWindowStart}`,
              }),
              el(doc, 'div', { className: 'ocs-row' }, [
                hitBtn,
                missBtn,
                pushBtn,
              ]),
            ],
          ),
        );
      }
    };

    regBtn.addEventListener('click', async () => {
      try {
        const rec = await registerForecast({
          engineId: engInput.value,
          targetLabel:
            labelInput.value.trim() || `${engInput.value} Forward Call`,
          targetWindowStart: windowInput.value.trim(),
          pMkt: Number(pmktInput.value) || 0.55,
          deltaEta:
            manifestData?.engineCalibration?.[engInput.value]?.deltaEta ?? 0.25,
          killCriterion: killInput.value.trim(),
        });
        scrStatusMsg.textContent = `Sealed SHA-256 ${rec.sha256.slice(0, 16)}… in olivVault`;
      } catch (err) {
        scrStatusMsg.textContent = `Blocked: ${err.message}`;
      }
    });

    syncUpstashBtn.addEventListener('click', async () => {
      try {
        const res = await fetchChronosJson(
          targetWindow,
          '/api/oliv/chronos/vault-sync',
          {
            method: 'POST',
            body: JSON.stringify({
              ophContainers,
              scriptorium: scriptoriumRecords,
            }),
          },
        );
        scrStatusMsg.textContent = res.synced
          ? `Synced ${res.savedCount} entries to Upstash Redis`
          : `Local-only vault active (${res.mode})`;
      } catch (err) {
        scrStatusMsg.textContent = `Sync notice: ${err.message}`;
      }
    });

    exportScrBtn.addEventListener('click', () => {
      const payload = JSON.stringify(
        {
          schema: 'oliv.scriptorium.v1',
          exportedAt: new Date().toISOString(),
          ville: computeClientVilleEProcess(scriptoriumRecords),
          records: scriptoriumRecords,
        },
        null,
        2,
      );
      if (typeof Blob !== 'undefined' && targetWindow.URL?.createObjectURL) {
        const url = targetWindow.URL.createObjectURL(
          new Blob([payload], { type: 'application/json' }),
        );
        const a = el(doc, 'a', {
          href: url,
          download: 'oliv-scriptorium-ledger.json',
        });
        a.click();
        targetWindow.URL.revokeObjectURL(url);
      }
    });

    necroSearchInput.addEventListener('input', renderNecropolis);

    panel.appendChild(
      el(doc, 'div', { className: 'ocs-grid' }, [
        el(doc, 'div', { className: 'ocs-card' }, [
          el(doc, 'h3', {
            textContent:
              'Scriptorium — WebCrypto SHA-256 Forward Pre-Registration',
          }),
          el(doc, 'div', { className: 'ocs-field' }, [
            el(doc, 'label', {
              htmlFor: 'oliv-scr-engine',
              textContent: 'Canonical Engine',
            }),
            engInput,
          ]),
          el(doc, 'div', { className: 'ocs-field' }, [
            el(doc, 'label', {
              htmlFor: 'oliv-scr-label',
              textContent: 'Forward Forecast Label',
            }),
            labelInput,
          ]),
          el(doc, 'div', { className: 'ocs-row' }, [
            el(doc, 'div', { className: 'ocs-field' }, [
              el(doc, 'label', {
                htmlFor: 'oliv-scr-window',
                textContent: 'Target Window Start (UTC ISO)',
              }),
              windowInput,
            ]),
            el(doc, 'div', { className: 'ocs-field' }, [
              el(doc, 'label', {
                htmlFor: 'oliv-scr-pmkt',
                textContent: 'Market Prob p_mkt',
              }),
              pmktInput,
            ]),
          ]),
          el(doc, 'div', { className: 'ocs-field' }, [
            el(doc, 'label', {
              htmlFor: 'oliv-scr-kill',
              textContent: 'Kill Criterion',
            }),
            killInput,
          ]),
          el(doc, 'div', { className: 'ocs-row' }, [
            regBtn,
            syncUpstashBtn,
            exportScrBtn,
          ]),
          scrStatusMsg,
          villeBox,
          ledgerList,
        ]),
        el(doc, 'div', { className: 'ocs-card' }, [
          el(doc, 'h3', {
            textContent: 'Necropolis — Permanently Quarantined Protocols',
          }),
          necroSearchInput,
          necroList,
        ]),
      ]),
    );
    refs.renderScriptorium = renderScriptorium;
    refs.renderNecropolis = renderNecropolis;
  };

  const refreshManifest = async () => {
    try {
      manifestData = await fetchChronosJson(
        targetWindow,
        '/api/oliv/chronos/manifest',
      );
      refs.populateClubs?.();
      refs.renderNecropolis?.();
    } catch {
      /* offline/auth guard handled gracefully */
    }
    return manifestData;
  };

  const switchTab = (tabId) => {
    if (!refs.tabButtons?.[tabId]) return;
    activeTab = tabId;
    for (const [id, btn] of Object.entries(refs.tabButtons)) {
      btn.setAttribute('aria-selected', String(id === activeTab));
    }
    for (const [id, panel] of Object.entries(refs.tabPanels)) {
      panel.hidden = id !== activeTab;
    }
    if (tabId === 'radar' && !radarData) {
      void refs.loadRadar?.(false);
      void refs.loadMacro?.();
    }
    if (tabId === 'scriptorium') {
      refs.renderScriptorium?.();
      refs.renderNecropolis?.();
    }
  };

  const open = async (tabId = null) => {
    if (disposed || !doc.body) return;
    const root = ensureRootDom();
    isOpen = true;
    root.hidden = false;
    doc.body.classList?.add('oliv-mobile-chronos-open');
    if (tabId) switchTab(tabId);
    await loadPersistedState();
    refs.renderSavedOph?.();
    refs.renderScriptorium?.();
    if (!manifestData) {
      await refreshManifest();
    }
    if (activeTab === 'radar' && !radarData) {
      void refs.loadRadar?.(false);
      void refs.loadMacro?.();
    }
  };

  const close = () => {
    isOpen = false;
    const root = doc.getElementById(ROOT_ID);
    if (root) root.hidden = true;
    doc.body?.classList?.remove('oliv-mobile-chronos-open');
  };

  const toggle = (tabId = null) => {
    if (isOpen) close();
    else void open(tabId);
  };

  const onKeyDown = (ev) => {
    if (isOpen && ev.key === 'Escape') {
      ev.preventDefault();
      close();
    }
  };
  targetWindow.addEventListener?.('keydown', onKeyDown);

  const controller = {
    open,
    close,
    toggle,
    switchTab,
    isOpen: () => isOpen,
    refreshManifest,
    flyToStressCell,
    registerForecast,
    gradeForecast,
    getVilleSummary: () => computeClientVilleEProcess(scriptoriumRecords),
    getLastSportsScan: () => lastSportsScan,
    getScriptoriumRecords: () => [...scriptoriumRecords],
    disconnect() {
      if (disposed) return;
      disposed = true;
      close();
      targetWindow.removeEventListener?.('keydown', onKeyDown);
      doc.getElementById(ROOT_ID)?.remove?.();
      doc.getElementById(STYLE_ID)?.remove?.();
      delete targetWindow[STUDIO_SYMBOL];
      if (targetWindow.olivChronosStudio === controller) {
        delete targetWindow.olivChronosStudio;
      }
    },
  };

  targetWindow[STUDIO_SYMBOL] = controller;
  targetWindow.olivChronosStudio = controller;
  return controller;
}
