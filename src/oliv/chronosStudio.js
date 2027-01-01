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

import {
  computeGreatPyramidGeodesy,
  computeSolarMeridianOffset,
  resolveH3Pair,
} from './h3ClientGrid.mjs';
import { showOlivHudToast } from './hibernateGuard.mjs';

const STUDIO_SYMBOL = Symbol.for('oliv.chronosStudio.v30');
const STYLE_ID = 'oliv-chronos-studio-style';
const ROOT_ID = 'oliv-chronos-studio';
const DOSSIER_ID = 'oliv-stress-dossier-card';
const OPH_PREF_KEY = 'chronos_oph_containers_v1';
const SCRIPTORIUM_PREF_KEY = 'chronos_scriptorium_ledger_v1';

const TIER_RI_GAIN_MAP = Object.freeze({
  CRITICAL_LAIC: 4.78,
  WARNING: 4.14,
  WATCH: 1.66,
  NOMINAL: 1.0,
});

/**
 * Phase 3B.3.1 (4D) — Dynamic UTC-clock Z-Horizon Filter & Forward/Retrodiction
 * Classifier (`Date.now()` live; optional `referenceNow` override for unit tests,
 * zero hardcoded 2026 cutoffs).
 */
export function isOphisHitForwardTarget(
  hit,
  { isYearUnit = false, referenceNow = Date.now() } = {},
) {
  const refMs = Number.isFinite(Number(referenceNow))
    ? Number(referenceNow)
    : Date.now();
  const refDate = new Date(refMs);
  if (isYearUnit) {
    const yr = Number(hit?.projectedYear);
    return Number.isFinite(yr) && yr >= refDate.getUTCFullYear();
  }
  const todayIso = refDate.toISOString().slice(0, 10);
  return String(hit?.date || '').slice(0, 10) >= todayIso;
}

export function filterOphisZHorizonHits(
  res,
  horizon = 'AFTER_LATEST_X',
  { referenceNow = Date.now() } = {},
) {
  const list = Array.isArray(res?.topHits) ? res.topHits : [];
  const isYr = res?.unitScale === 'YEAR_UNIT';
  const refMs = Number.isFinite(Number(referenceNow))
    ? Number(referenceNow)
    : Date.now();
  const refDate = new Date(refMs);
  const nowYear = refDate.getUTCFullYear();
  const todayIso = refDate.toISOString().slice(0, 10);
  const xLatestYr = Number.isFinite(Number(res?.xLatestYear))
    ? Number(res.xLatestYear)
    : null;
  const xLatestIso =
    typeof res?.xLatestDate === 'string' && res.xLatestDate
      ? res.xLatestDate
      : null;
  return list.filter((hit) => {
    if (horizon === 'ALL') return true;
    if (isYr) {
      const yr = Number(hit?.projectedYear);
      if (!Number.isFinite(yr)) return true;
      if (horizon === 'FUTURE_ONLY') return yr >= nowYear;
      return xLatestYr === null ? true : yr > xLatestYr;
    }
    const dStr = String(hit?.date || '').slice(0, 10);
    if (horizon === 'FUTURE_ONLY') return dStr >= todayIso;
    if (hit?.afterLatestX !== undefined) return Boolean(hit.afterLatestX);
    return xLatestIso === null ? true : dStr > xLatestIso;
  });
}

const DHV_FALLBACK_TITLES = Object.freeze({
  NECRO_01_DAILY_MLB_BETTING: 'DHV-01 · Daily MLB Standalone Moneyline',
  NECRO_02_RULE_54_2_3_XDATE_CAP: 'DHV-02 · Rule 54 (2–3 X-Date Cap)',
  NECRO_03_LANDSCHEIDT_SSB_JERK: 'DHV-03 · Landscheidt SSB Jerk',
  NECRO_04_NELSON_PLANETARY_ASPECTS: 'DHV-04 · Nelson 8-Planet Aspects',
  NECRO_05_LOCAL_FAULT_DAY_COUNT: 'DHV-05 · Local-Fault Day-Count Overlay',
  NECRO_06_STORM_TO_QUAKE_COUPLING: 'DHV-06 · Storm-to-Quake Direct Coupling',
  NECRO_07_GANN_BENNER_ZIGZAG_SNIPING:
    'DHV-07 · Gann / Benner / ZigZag Date-Sniping',
  NECRO_08_GFZ_BARTELS_HYDROGEN_PIGGYBACK:
    'DHV-08 · Bartels 105° Hydrogen Piggyback',
  NECRO_09_CORRUPTED_OVERROUND_ROWS: 'DHV-09 · Corrupted Overround Data Guard',
});

const STUDIO_CSS = `
#${ROOT_ID}[hidden],
#${DOSSIER_ID}[hidden] {
  display: none !important;
  visibility: hidden !important;
  pointer-events: none !important;
}
#${ROOT_ID} {
  position: fixed;
  inset: 0;
  z-index: 1520;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: max(12px, env(safe-area-inset-top, 0px)) 12px max(12px, env(safe-area-inset-bottom, 0px));
  background: rgba(3, 7, 14, 0.84);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  box-sizing: border-box;
  font-family: var(--font-sans, system-ui, -apple-system, sans-serif);
  color: #e2e8f0;
}
#${ROOT_ID} .ocs-pin-target-card {
  margin-bottom: 12px;
  border: 1px solid rgba(212, 175, 55, 0.58);
  background: linear-gradient(135deg, rgba(14, 24, 42, 0.96), rgba(9, 15, 28, 0.96));
  box-shadow: 0 0 0 1px rgba(0, 229, 255, 0.16) inset;
}
#${ROOT_ID} .ocs-pin-target-card[hidden] {
  display: none !important;
}
#${ROOT_ID} .ocs-pin-target-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
#${ROOT_ID} .ocs-pin-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
  gap: 8px;
}
#${ROOT_ID} .ocs-pin-kv {
  padding: 7px 9px;
  border-radius: 7px;
  border: 1px solid rgba(148, 163, 184, 0.2);
  background: rgba(5, 9, 18, 0.72);
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}
#${ROOT_ID} .ocs-pin-kv-label {
  font: 700 9.5px/1.2 var(--font-mono, ui-monospace, monospace);
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #67e8f9;
}
#${ROOT_ID} .ocs-mp-chip {
  appearance: none;
  border: 1px solid rgba(148, 163, 184, 0.34);
  background: rgba(15, 23, 42, 0.8);
  color: #cbd5e1;
  border-radius: 999px;
  padding: 4px 9px;
  font: 700 10px/1.25 var(--font-mono, ui-monospace, monospace);
  cursor: pointer;
}
#${ROOT_ID} .ocs-mp-chip[aria-pressed='true'] {
  border-color: #00e5ff;
  background: rgba(0, 229, 255, 0.18);
  color: #e0faff;
}
#${ROOT_ID} *,
#${ROOT_ID} *::before,
#${ROOT_ID} *::after,
#${DOSSIER_ID} *,
#${DOSSIER_ID} *::before,
#${DOSSIER_ID} *::after {
  box-sizing: border-box;
}
#${ROOT_ID} .ocs-dialog {
  width: min(1040px, 100%);
  max-width: 100%;
  height: min(840px, 100%);
  max-height: 100%;
  display: flex;
  flex-direction: column;
  border-radius: 14px;
  border: 1px solid rgba(0, 229, 255, 0.34);
  background: #060b14;
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.8), 0 0 0 1px rgba(212, 175, 55, 0.14) inset;
  overflow: hidden;
  isolation: isolate;
}
@media (max-width: 767px) {
  #${ROOT_ID} {
    padding: 0;
  }
  #${ROOT_ID} .ocs-dialog {
    width: 100vw;
    max-width: 100vw;
    height: 100dvh;
    max-height: 100dvh;
    border-radius: 0;
    border: 0;
    padding-top: env(safe-area-inset-top, 0px);
    padding-bottom: env(safe-area-inset-bottom, 0px);
  }
  #${ROOT_ID} textarea {
    resize: none !important;
  }
}
/* Non-scrolling flex header + tab bar sealed above dedicated overflow-y scroll body */
#${ROOT_ID} .ocs-sticky-top {
  position: relative;
  z-index: 30;
  background: #060b14;
  border-bottom: 1px solid rgba(0, 229, 255, 0.28);
  box-shadow: 0 6px 18px rgba(3, 7, 14, 0.92);
  flex: 0 0 auto;
  isolation: isolate;
  contain: paint;
}
#${ROOT_ID} .ocs-header {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 16px;
  border-bottom: 1px solid rgba(0, 229, 255, 0.16);
  background: #060b14;
  flex: 0 0 auto;
}
#${ROOT_ID} .ocs-title-wrap {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1 1 auto;
  order: 1;
}
#${ROOT_ID} .ocs-kicker {
  font: 700 10px/1.25 var(--font-mono, ui-monospace, monospace);
  letter-spacing: 0.1em;
  color: #d4af37;
  text-transform: uppercase;
  overflow-wrap: break-word;
  word-break: normal;
}
#${ROOT_ID} .ocs-title {
  margin: 0;
  font: 700 15px/1.25 var(--font-sans, system-ui, sans-serif);
  letter-spacing: 0.04em;
  color: #f8fafc;
  overflow-wrap: break-word;
  word-break: normal;
}
#${ROOT_ID} .ocs-header-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 0 0 auto;
  min-width: 0;
  order: 2;
}
#${ROOT_ID} .ocs-close-btn {
  width: 34px;
  height: 34px;
  flex: 0 0 34px;
  order: 3;
  border-radius: 8px;
  border: 1px solid rgba(148, 163, 184, 0.36);
  background: #0f172a;
  color: #e2e8f0;
  font: 700 16px/1 var(--font-mono, ui-monospace, monospace);
  cursor: pointer;
}
@media (max-width: 639.98px) {
  #${ROOT_ID} .ocs-header {
    flex-wrap: wrap;
    align-items: flex-start;
    padding: 10px 12px;
    gap: 6px 8px;
  }
  #${ROOT_ID} .ocs-title-wrap {
    flex: 1 1 calc(100% - 46px);
    order: 1;
  }
  #${ROOT_ID} .ocs-close-btn {
    order: 2;
    align-self: flex-start;
  }
  #${ROOT_ID} .ocs-header-actions {
    flex: 1 0 100%;
    order: 3;
    flex-wrap: wrap;
    justify-content: flex-start;
    gap: 6px;
    padding-top: 2px;
  }
}
#${ROOT_ID} .ocs-close-btn:hover {
  border-color: rgba(0, 229, 255, 0.65);
  color: #00e5ff;
}
#${ROOT_ID} .ocs-tabs {
  display: flex;
  gap: 4px;
  padding: 8px 12px 0;
  background: #070d18;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
  flex: 0 0 auto;
}
#${ROOT_ID} .ocs-tabs::-webkit-scrollbar {
  display: none;
}
#${ROOT_ID} .ocs-tab {
  appearance: none;
  border: 1px solid transparent;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: #94a3b8;
  padding: 8px 11px;
  border-radius: 8px 8px 0 0;
  font: 600 11.5px/1.2 var(--font-mono, ui-monospace, monospace);
  letter-spacing: 0.03em;
  white-space: nowrap;
  flex: 0 0 auto;
  cursor: pointer;
}
#${ROOT_ID} .ocs-tab[aria-selected='true'] {
  color: #00e5ff;
  background: #0c1728;
  border-color: rgba(0, 229, 255, 0.24);
  border-bottom-color: #00e5ff;
}
#${ROOT_ID} .ocs-body {
  position: relative;
  z-index: 1;
  flex: 1 1 auto;
  min-height: 0;
  min-width: 0;
  overflow-y: auto;
  overflow-x: hidden;
  contain: layout paint;
  isolation: isolate;
  padding: 14px 16px 24px;
  background: #050912;
  -webkit-overflow-scrolling: touch;
}
#${ROOT_ID} .ocs-panel {
  min-width: 0;
  max-width: 100%;
}
#${ROOT_ID} .ocs-panel[hidden] {
  display: none !important;
}
#${ROOT_ID} .ocs-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
  gap: 12px;
  min-width: 0;
  max-width: 100%;
}
#${ROOT_ID} .ocs-card {
  border: 1px solid rgba(148, 163, 184, 0.22);
  border-radius: 10px;
  background: #0b1220;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  max-width: 100%;
  overflow-wrap: break-word;
  word-break: normal;
}
#${ROOT_ID} .ocs-card h3 {
  margin: 0;
  font: 700 12px/1.3 var(--font-mono, ui-monospace, monospace);
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: #d4af37;
  min-width: 0;
  overflow-wrap: break-word;
  word-break: normal;
}
#${ROOT_ID} .ocs-helper {
  margin: -2px 0 2px;
  font: 400 11.5px/1.42 var(--font-sans, system-ui, -apple-system, sans-serif);
  color: #94a3b8;
  min-width: 0;
  overflow-wrap: break-word;
  word-break: normal;
}
#${ROOT_ID} .ocs-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  min-width: 0;
  max-width: 100%;
}
#${ROOT_ID} .ocs-row > * {
  min-width: 0;
  max-width: 100%;
}
#${ROOT_ID} .ocs-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1 1 150px;
  min-width: 0;
  max-width: 100%;
}
#${ROOT_ID} .ocs-field label {
  font: 600 10.5px/1.25 var(--font-mono, ui-monospace, monospace);
  color: #94a3b8;
  letter-spacing: 0.04em;
  overflow-wrap: break-word;
  word-break: normal;
}
#${ROOT_ID} input,
#${ROOT_ID} select,
#${ROOT_ID} textarea {
  width: 100%;
  max-width: 100%;
  min-width: 0;
  border-radius: 7px;
  border: 1px solid rgba(148, 163, 184, 0.3);
  background: #050911;
  color: #f8fafc;
  padding: 7px 9px;
  font: 500 13px/1.3 var(--font-mono, ui-monospace, monospace);
}
#${ROOT_ID} #oliv-scr-kill {
  font-size: 12.5px !important;
  padding-inline: 10px !important;
}
#${ROOT_ID} textarea {
  min-height: 76px;
  resize: none;
}
#${ROOT_ID} .ocs-btn,
#${DOSSIER_ID} .ocs-btn {
  appearance: none;
  border-radius: 7px;
  border: 1px solid rgba(0, 229, 255, 0.42);
  background: rgba(0, 229, 255, 0.14);
  color: #e0faff;
  padding: 7px 11px;
  font: 600 11.5px/1.25 var(--font-mono, ui-monospace, monospace);
  letter-spacing: 0.03em;
  cursor: pointer;
  white-space: normal;
  text-align: center;
  overflow-wrap: break-word;
  word-break: normal;
  max-width: 100%;
}
#${ROOT_ID} .ocs-btn:hover,
#${DOSSIER_ID} .ocs-btn:hover {
  background: rgba(0, 229, 255, 0.24);
}
#${ROOT_ID} .ocs-btn:disabled,
#${DOSSIER_ID} .ocs-btn:disabled {
  opacity: 0.38;
  cursor: not-allowed;
  filter: grayscale(0.4);
}
#${ROOT_ID} .ocs-btn-gold,
#${DOSSIER_ID} .ocs-btn-gold {
  border-color: rgba(212, 175, 55, 0.55);
  background: rgba(212, 175, 55, 0.16);
  color: #fde68a;
}
#${ROOT_ID} .ocs-btn-ghost,
#${DOSSIER_ID} .ocs-btn-ghost {
  border-color: rgba(148, 163, 184, 0.32);
  background: rgba(15, 23, 42, 0.72);
  color: #cbd5e1;
}
#${ROOT_ID} .ocs-btn-muted {
  border-color: rgba(148, 163, 184, 0.34);
  background: rgba(15, 23, 42, 0.78);
  color: #94a3b8;
}
#${ROOT_ID} .ocs-btn-muted[data-confirm-armed='true'] {
  border-color: rgba(245, 158, 11, 0.72);
  background: rgba(245, 158, 11, 0.2);
  color: #fde68a;
}
#${ROOT_ID} .ocs-btn-danger,
#${DOSSIER_ID} .ocs-btn-danger {
  border-color: rgba(239, 68, 68, 0.5);
  background: rgba(239, 68, 68, 0.16);
  color: #fecaca;
}
#${ROOT_ID} .ocs-badge,
#${DOSSIER_ID} .ocs-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 7px;
  border-radius: 999px;
  font: 700 10px/1.3 var(--font-mono, ui-monospace, monospace);
  letter-spacing: 0.04em;
  border: 1px solid rgba(148, 163, 184, 0.35);
  background: rgba(30, 41, 59, 0.8);
  color: #e2e8f0;
  max-width: 100%;
  white-space: normal;
  overflow-wrap: break-word;
  word-break: normal;
}
#${ROOT_ID} .ocs-badge-core,
#${DOSSIER_ID} .ocs-badge-core {
  border-color: rgba(16, 185, 129, 0.55);
  background: rgba(16, 185, 129, 0.16);
  color: #6ee7b7;
}
#${ROOT_ID} .ocs-badge-exp,
#${DOSSIER_ID} .ocs-badge-exp {
  border-color: rgba(245, 158, 11, 0.55);
  background: rgba(245, 158, 11, 0.16);
  color: #fcd34d;
}
#${ROOT_ID} .ocs-badge-warn,
#${DOSSIER_ID} .ocs-badge-warn {
  border-color: rgba(239, 68, 68, 0.6);
  background: rgba(239, 68, 68, 0.18);
  color: #fca5a5;
}
#${ROOT_ID} .ocs-badge-cyan,
#${DOSSIER_ID} .ocs-badge-cyan {
  border-color: rgba(0, 229, 255, 0.5);
  background: rgba(0, 229, 255, 0.14);
  color: #7dd3fc;
}
#${ROOT_ID} .ocs-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  max-width: 100%;
}
#${ROOT_ID} .ocs-item {
  border: 1px solid rgba(148, 163, 184, 0.18);
  border-radius: 8px;
  background: #070d18;
  padding: 9px 10px;
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
  max-width: 100%;
  overflow-wrap: break-word;
  word-break: normal;
}
#${ROOT_ID} .ocs-item strong {
  min-width: 0;
  max-width: 100%;
  overflow-wrap: break-word;
  word-break: normal;
}
#${ROOT_ID} .ocs-mono {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 11.5px;
  line-height: 1.4;
  color: #cbd5e1;
  min-width: 0;
  max-width: 100%;
  overflow-wrap: anywhere;
  word-break: normal;
}
#${ROOT_ID} .ocs-cofactor {
  font-family: var(--font-sans, system-ui, -apple-system, sans-serif);
  font-size: 11.5px;
  line-height: 1.4;
  color: #93c5fd;
  min-width: 0;
  max-width: 100%;
  overflow-wrap: break-word;
  word-break: normal;
}
/* Dormant Hypothesis Vault (DHV-01..09) clean human headings & zero mid-word chops */
#${ROOT_ID} .ocs-dhv-title {
  font: 700 13px/1.35 var(--font-sans, system-ui, -apple-system, sans-serif);
  color: #f8fafc;
  word-break: normal;
  overflow-wrap: break-word;
  hyphens: none;
}
#${ROOT_ID} .ocs-dhv-code {
  font: 500 10px/1.35 var(--font-mono, ui-monospace, monospace);
  color: #64748b;
  letter-spacing: 0.03em;
  word-break: normal;
  overflow-wrap: break-word;
  hyphens: none;
}
/* Full-height 9-row responsive Multi-Engine Diagnostic Leaderboard table */
#${ROOT_ID} .ocs-lb-table-wrap {
  display: block;
  flex: 0 0 auto;
  flex-shrink: 0;
  width: 100%;
  max-width: 100%;
  height: auto;
  max-height: none;
  overflow-y: visible;
  overflow-x: auto;
  border: 1px solid rgba(0, 229, 255, 0.22);
  border-radius: 8px;
  background: #060b14;
}
#${ROOT_ID} .ocs-lb-table {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
  font: 600 12px/1.35 var(--font-mono, ui-monospace, monospace);
  color: #cbd5e1;
}
#${ROOT_ID} .ocs-lb-table th {
  text-align: left;
  padding: 8px 6px;
  height: 34px;
  vertical-align: middle;
  border-bottom: 1px solid rgba(0, 229, 255, 0.24);
  color: #d4af37;
  font-size: 11px;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  background: #08101e;
}
#${ROOT_ID} .ocs-lb-table td {
  padding: 7px 6px;
  height: 34px;
  vertical-align: middle;
  border-bottom: 1px solid rgba(148, 163, 184, 0.14);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
#${ROOT_ID} .ocs-lb-table tbody tr:last-child td {
  border-bottom: 0;
}
#${ROOT_ID} .ocs-lb-row[data-has-pending='true'] td:nth-child(2) {
  color: #00e5ff;
  font-weight: 700;
}
#${ROOT_ID} .ocs-lb-state-pill {
  display: inline-block;
  padding: 1px 5px;
  border-radius: 999px;
  font-size: 9px;
  line-height: 1.3;
  border: 1px solid rgba(0, 229, 255, 0.35);
  background: rgba(0, 229, 255, 0.1);
  color: #7dd3fc;
}
#${ROOT_ID} .ocs-lb-state-pill[data-state='ANYTIME_VALID_PROMOTED'] {
  border-color: rgba(16, 185, 129, 0.55);
  background: rgba(16, 185, 129, 0.16);
  color: #6ee7b7;
}
#${ROOT_ID} .ocs-lb-state-pill[data-state='REGIME_DECAY_QUARANTINE'],
#${ROOT_ID} .ocs-lb-state-pill[data-state='DECAY_WARNING'] {
  border-color: rgba(239, 68, 68, 0.55);
  background: rgba(239, 68, 68, 0.16);
  color: #fca5a5;
}
#${ROOT_ID} .ocs-grade-input {
  width: 105px !important;
  flex: 0 1 115px;
  padding: 5px 7px !important;
  font-size: 11.5px !important;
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
  font: 600 11.5px/1.25 var(--font-mono, ui-monospace, monospace);
  color: #cbd5e1;
  cursor: pointer;
  min-width: 0;
  overflow-wrap: break-word;
  word-break: normal;
}
#${ROOT_ID} .ocs-check input {
  width: auto;
  flex: 0 0 auto;
}
/* ── Floating 3D Tectonic Stress Dossier Card (strictly boot-hidden, mobile-safe above bottom nav) ── */
#${DOSSIER_ID} {
  position: fixed;
  z-index: 1360;
  right: 18px;
  bottom: 24px;
  width: min(392px, calc(100vw - 24px));
  max-height: min(64dvh, 430px);
  overflow-y: auto;
  padding: 12px 14px;
  border-radius: 13px;
  border: 1px solid rgba(245, 158, 11, 0.58);
  background: rgba(6, 11, 20, 0.96);
  color: #eef4fa;
  box-shadow: 0 18px 46px rgba(0, 0, 0, 0.78), 0 0 0 1px rgba(0, 229, 255, 0.16) inset;
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  font-family: var(--font-sans, system-ui, -apple-system, sans-serif);
  display: flex;
  flex-direction: column;
  gap: 9px;
}
#${DOSSIER_ID} .osd-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}
#${DOSSIER_ID} .osd-kicker {
  font: 700 9.5px/1.2 var(--font-mono, ui-monospace, monospace);
  letter-spacing: 0.1em;
  color: #d4af37;
  text-transform: uppercase;
}
#${DOSSIER_ID} .osd-title {
  margin: 2px 0 0;
  font: 700 14px/1.25 var(--font-sans, system-ui, sans-serif);
  color: #f8fafc;
}
#${DOSSIER_ID} .osd-close {
  width: 28px;
  height: 28px;
  flex: 0 0 28px;
  border-radius: 7px;
  border: 1px solid rgba(148, 163, 184, 0.34);
  background: #0f172a;
  color: #e2e8f0;
  font: 700 15px/1 var(--font-mono, ui-monospace, monospace);
  cursor: pointer;
}
#${DOSSIER_ID} .osd-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
#${DOSSIER_ID} .osd-cell-pill {
  padding: 3px 8px;
  border-radius: 999px;
  border: 1px solid rgba(0, 229, 255, 0.36);
  background: rgba(15, 23, 42, 0.85);
  color: #cbd5e1;
  font: 600 10px/1.2 var(--font-mono, ui-monospace, monospace);
  cursor: pointer;
}
#${DOSSIER_ID} .osd-cell-pill[data-selected='true'] {
  border-color: #00e5ff;
  background: rgba(0, 229, 255, 0.22);
  color: #f0fdff;
}
#${DOSSIER_ID} .osd-metrics {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}
#${DOSSIER_ID} .osd-metric-box {
  padding: 6px 8px;
  border-radius: 8px;
  border: 1px solid rgba(148, 163, 184, 0.2);
  background: #0b1220;
}
#${DOSSIER_ID} .osd-metric-label {
  font: 600 9.5px/1.2 var(--font-mono, ui-monospace, monospace);
  color: #94a3b8;
  text-transform: uppercase;
}
#${DOSSIER_ID} .osd-metric-val {
  margin-top: 2px;
  font: 700 13px/1.2 var(--font-mono, ui-monospace, monospace);
  color: #00e5ff;
}
#${DOSSIER_ID} .osd-infra {
  padding: 7px 9px;
  border-radius: 8px;
  border: 1px solid rgba(148, 163, 184, 0.18);
  background: #09101d;
  font: 500 11px/1.4 var(--font-mono, ui-monospace, monospace);
  color: #cbd5e1;
}
#${DOSSIER_ID} .osd-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
#${DOSSIER_ID} .osd-actions .ocs-btn {
  flex: 1 1 auto;
  padding: 7px 9px;
  font-size: 11px;
}
@media (max-width: 767.98px) {
  #${DOSSIER_ID} {
    left: 12px;
    right: 12px;
    width: auto;
    bottom: calc(var(--mobile-nav-h, 58px) + env(safe-area-inset-bottom, 0px) + 12px);
    max-height: min(56dvh, 380px);
  }
}
#${ROOT_ID} .ocs-card > .ocs-field {
  flex: 0 0 auto;
  width: 100%;
}
#${ROOT_ID} .ocs-card > .ocs-lb-table-wrap,
#${ROOT_ID} .ocs-card > .ocs-list,
#${ROOT_ID} .ocs-card > .ocs-item {
  flex: 0 0 auto;
  flex-shrink: 0;
}
@media (max-width: 540px) {
  #${ROOT_ID} .ocs-header {
    padding: 10px 12px;
    gap: 6px;
  }
  #${ROOT_ID} .ocs-kicker {
    font-size: 9px;
    letter-spacing: 0.06em;
  }
  #${ROOT_ID} .ocs-title {
    font-size: 14px;
  }
  #${ROOT_ID} .ocs-body {
    padding: 12px 10px 24px;
  }
  #${ROOT_ID} .ocs-grid {
    grid-template-columns: 1fr;
  }
  #${ROOT_ID} .ocs-row > .ocs-field {
    flex: 1 1 100%;
    width: 100%;
    min-width: 0;
  }
  #${ROOT_ID} .ocs-card > .ocs-field {
    flex: 0 0 auto;
    width: 100%;
    min-width: 0;
  }
  #${ROOT_ID} .ocs-grade-input {
    width: 100% !important;
    flex: 1 1 100%;
  }
  #${ROOT_ID} .ocs-lb-table-wrap {
    flex: 0 0 auto;
    flex-shrink: 0;
    height: auto;
    max-height: none;
    overflow-y: visible;
    overflow-x: auto;
  }
  #${ROOT_ID} .ocs-lb-table {
    font-size: 12px;
  }
  #${ROOT_ID} .ocs-lb-table th {
    padding: 7px 4px;
    height: 34px;
    font-size: 10.5px;
  }
  #${ROOT_ID} .ocs-lb-table td {
    padding: 7px 4px;
    height: 34px;
  }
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
 * Identify ungraded accidental `QUIET` / `0.00` ENG_08 baseline-check entries
 * that may be cleaned up cleanly even after `targetWindowStart` passes.
 */
export function isQuietBaselineEntry(rec) {
  if (!rec || typeof rec !== 'object') return false;
  const eng = String(rec.engineId || '').toUpperCase();
  if (!eng.startsWith('ENG_08')) return false;
  const label = String(rec.targetLabel || rec.title || '');
  const signalClass = String(rec.signalClass || '').toUpperCase();
  const rawScore =
    rec.telemetrySnapshot?.ophisScore ??
    rec.telemetrySnapshot?.bartelsScore ??
    rec.bartelsScore ??
    rec.predictedValue;
  const hasNumericScore =
    rawScore !== null &&
    rawScore !== undefined &&
    rawScore !== '' &&
    Number.isFinite(Number(rawScore));
  const zeroScore = hasNumericScore && Number(rawScore) <= 0.0001;
  const labelHasQuiet = signalClass === 'QUIET' || /\bQUIET\b/i.test(label);
  const labelHasZero =
    /(?:Bartels\s*0(?:\.0+)?|\(0(?:\.0+)?\)|score\s*0(?:\.0+)?)/i.test(label);
  return (
    labelHasQuiet || (zeroScore && (labelHasZero || !/\bALERT\b/i.test(label)))
  );
}

/**
 * Strict forward-ledger void rule:
 *  - Real active forecasts are strictly locked once `targetWindowStart` passes
 *    (`status === "PENDING" && nowMs < Date.parse(targetWindowStart)`).
 *  - Ungraded (`PENDING`) ENG_08 `QUIET` / `0.00` baseline-check test entries
 *    remain voidable cleanly even after `targetWindowStart` passes.
 */
export function canVoidForecastRecord(rec, nowMs = Date.now()) {
  if (!rec) return false;
  const status = String(rec.outcome ?? rec.status ?? 'PENDING').toUpperCase();
  if (status !== 'PENDING') return false;
  if (isQuietBaselineEntry(rec)) return true;
  const startMs = Date.parse(rec.targetWindowStart);
  return Number.isFinite(startMs) && nowMs < startMs;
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
  let voided = 0;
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
    } else if (outcome === 'PUSH') {
      pushes += 1;
      deltaLogM = 0;
    } else if (outcome === 'VOID') {
      voided += 1;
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
    voided,
    pending,
    gradedCount: wins + losses,
    logM: Math.round(logM * 10000) / 10000,
    mValue: Math.round(mValue * 10000) / 10000,
    promotionFlag,
    decayQuarantine,
    status,
  };
}

function tomorrowUtcDateStr(nowMs = Date.now()) {
  return new Date(nowMs + 86_400_000).toISOString().slice(0, 10);
}

function deriveFutureWindowIso(
  dateOrIso,
  fallbackHours = 24,
  nowMs = Date.now(),
) {
  const raw = String(dateOrIso || '').trim();
  let parsedMs = NaN;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    parsedMs = Date.parse(`${raw}T12:00:00Z`);
  } else if (raw) {
    parsedMs = Date.parse(raw);
  }
  const minValidMs = nowMs + 60_000;
  if (Number.isFinite(parsedMs) && parsedMs > minValidMs) {
    return new Date(parsedMs).toISOString();
  }
  return new Date(nowMs + fallbackHours * 3_600_000).toISOString();
}

export const CANONICAL_LEADERBOARD_ENGINES = Object.freeze([
  { id: 'ENG_01_AFLW_CONSENSUS_HAWKES_ML', shortCode: 'ENG_01' },
  { id: 'ENG_02_NRL_HCAP_STRAIN_ELO_OPEN_CLV', shortCode: 'ENG_02' },
  { id: 'ENG_03_NRL_HCAP_ALIGNED_HAWKES_OPEN_CLV', shortCode: 'ENG_03' },
  { id: 'ENG_04_NRL_ML_STRAIN_ELO_OPEN_CLV', shortCode: 'ENG_04' },
  { id: 'ENG_05_AFL_TOTALS_MARVEL_INDOOR_OVER', shortCode: 'ENG_05' },
  { id: 'ENG_06_AFL_TOTALS_LOW_PACE_UNDER', shortCode: 'ENG_06' },
  { id: 'ENG_07_CSEP532_SEISMIC_ETAS_BDROP_LAIC', shortCode: 'ENG_07' },
  { id: 'ENG_08_GFZ_G2_BARTELS_27D_SPACE_WEATHER', shortCode: 'ENG_08' },
  { id: 'EXPERIMENTAL_OPT_IN', shortCode: 'EXP/.OPH' },
]);

const CANONICAL_ENGINE_ID_SET = new Set(
  CANONICAL_LEADERBOARD_ENGINES.map((entry) => entry.id),
);

function normalizeLeaderboardBucket(engineId) {
  const id = String(engineId || '').trim();
  if (CANONICAL_ENGINE_ID_SET.has(id)) return id;
  return 'EXPERIMENTAL_OPT_IN';
}

export function normalizeTelemetrySnapshot(rec = {}) {
  const snap =
    rec?.telemetrySnapshot && typeof rec.telemetrySnapshot === 'object'
      ? rec.telemetrySnapshot
      : {};
  const finiteOrNull = (val) => {
    if (val === null || val === undefined || val === '') return null;
    const n = Number(val);
    return Number.isFinite(n) ? n : null;
  };
  const openOdds = finiteOrNull(snap.openOdds);
  const closeOdds = finiteOrNull(snap.closeOdds);
  const openLine = finiteOrNull(snap.openLine);
  const closeLine = finiteOrNull(snap.closeLine);
  const lineAdjustedClv =
    finiteOrNull(snap.lineAdjustedClv) ?? finiteOrNull(rec.clvPct);
  return {
    bValue: finiteOrNull(snap.bValue),
    etasScore: finiteOrNull(snap.etasScore),
    infraCounts:
      snap.infraCounts && typeof snap.infraCounts === 'object'
        ? {
            cables: Number(snap.infraCounts.cables) || 0,
            dams: Number(snap.infraCounts.dams) || 0,
            datacenters: Number(snap.infraCounts.datacenters) || 0,
            military: Number(snap.infraCounts.military) || 0,
          }
        : null,
    hawkesMomentum: finiteOrNull(snap.hawkesMomentum),
    hawkesStrain: finiteOrNull(snap.hawkesStrain),
    ophisScore: finiteOrNull(snap.ophisScore),
    hurst126d: finiteOrNull(snap.hurst126d),
    openOdds,
    closeOdds,
    openLine,
    closeLine,
    lineAdjustedClv,
    bakerMcHaleStake: finiteOrNull(snap.bakerMcHaleStake),
    conformalBand80: Array.isArray(snap.conformalBand80)
      ? [...snap.conformalBand80]
      : null,
    conformalBand90: Array.isArray(snap.conformalBand90)
      ? [...snap.conformalBand90]
      : null,
    sha256: rec?.sha256 || null,
    createdAt: rec?.createdAt || null,
    targetWindowStart: rec?.targetWindowStart || null,
    targetWindowEnd: rec?.targetWindowEnd || snap.targetWindowEnd || null,
    windowDays: finiteOrNull(rec?.windowDays) ?? finiteOrNull(snap.windowDays),
    domainKind: rec?.domainKind || snap.domainKind || null,
    outcome: rec?.outcome || 'PENDING',
  };
}

/**
 * Compute per-engine diagnostic roll-up across ENG_01..ENG_08 + EXPERIMENTAL_OPT_IN/.oph.
 */
export function computeMultiEngineLeaderboard(records = []) {
  const buckets = new Map();
  for (const def of CANONICAL_LEADERBOARD_ENGINES) {
    buckets.set(def.id, []);
  }
  for (const rec of Array.isArray(records) ? records : []) {
    if (!rec) continue;
    const key = normalizeLeaderboardBucket(rec.engineId);
    buckets.get(key).push(rec);
  }
  return CANONICAL_LEADERBOARD_ENGINES.map((def) => {
    const list = buckets.get(def.id) || [];
    const ville = computeClientVilleEProcess(list);
    const clvVals = [];
    let totalStake = 0;
    let totalProfit = 0;
    for (const rec of list) {
      const snap = normalizeTelemetrySnapshot(rec);
      if (snap.lineAdjustedClv !== null) {
        clvVals.push(snap.lineAdjustedClv);
      }
      const outcome = String(rec.outcome || 'PENDING').toUpperCase();
      if (
        outcome === 'HIT' ||
        outcome === 'WIN' ||
        outcome === 'MISS' ||
        outcome === 'LOSS'
      ) {
        const stake =
          snap.bakerMcHaleStake !== null && snap.bakerMcHaleStake > 0
            ? snap.bakerMcHaleStake
            : 1.0;
        const odds =
          snap.openOdds !== null && snap.openOdds > 1.01
            ? snap.openOdds
            : 1 / clampProb(Number(rec.pMkt ?? 0.5));
        totalStake += stake;
        if (outcome === 'HIT' || outcome === 'WIN') {
          totalProfit += stake * (odds - 1);
        } else {
          totalProfit -= stake;
        }
      }
    }
    const gradedN = ville.gradedCount;
    const hitPct =
      gradedN > 0 ? Math.round((ville.wins / gradedN) * 1000) / 10 : null;
    const meanClvPct =
      clvVals.length > 0
        ? Math.round(
            (clvVals.reduce((acc, v) => acc + v, 0) / clvVals.length) * 100,
          ) / 100
        : null;
    const roiPct =
      totalStake > 0
        ? Math.round((totalProfit / totalStake) * 1000) / 10
        : null;
    return {
      engineId: def.id,
      shortCode: def.shortCode,
      totalN: list.length,
      gradedN,
      pendingN: ville.pending,
      wins: ville.wins,
      losses: ville.losses,
      pushes: ville.pushes,
      hitPct,
      meanClvPct,
      roiPct,
      villeM: ville.mValue,
      logM: ville.logM,
      regimeBadge: ville.status,
    };
  });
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
  if (
    s.includes('VERIFIED_CORE') ||
    s.includes('OUTCOME_AND_ROI') ||
    s.includes('ANYTIME_VALID_PROMOTED') ||
    s === 'HIT'
  ) {
    return 'ocs-badge ocs-badge-core';
  }
  if (
    s.includes('EXPERIMENTAL') ||
    s.includes('WARNING') ||
    s.includes('OPENING_CLV') ||
    s.includes('DORMANT') ||
    s.includes('DATA_GUARD')
  ) {
    return 'ocs-badge ocs-badge-exp';
  }
  if (
    s.includes('QUARANTINED') ||
    s.includes('CRITICAL') ||
    s.includes('DECAY') ||
    s === 'MISS'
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
      if (Array.isArray(savedOph) && savedOph.length > 0) {
        ophContainers = savedOph;
      }
      const savedScrip = await v.getPreference(SCRIPTORIUM_PREF_KEY, []);
      if (Array.isArray(savedScrip) && savedScrip.length > 0) {
        scriptoriumRecords = savedScrip;
      }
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
      textContent: 'PHASE 3B.3 · 8 ENGINES',
    });

    const subphaseBadge = el(doc, 'span', {
      id: 'oliv-chronos-subphase-badge',
      className: 'ocs-badge ocs-badge-gold',
      textContent: '3B.4', // i18n-ignore: O.L.I.V. subphase badge
    });

    const guideBtn = el(doc, 'button', {
      id: 'oliv-chronos-guide-btn',
      type: 'button',
      className: 'ocs-btn ocs-btn-ghost',
      'aria-label': 'Open Chronos Studio Quick Guide', // i18n-ignore: O.L.I.V. quick guide button
      textContent: '? Guide', // i18n-ignore: O.L.I.V. quick guide button
    });
    guideBtn.addEventListener('click', () => {
      void targetWindow.olivQuickGuide?.open?.('chronos');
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
        subphaseBadge,
        guideBtn,
      ]),
      closeBtn,
    ]);

    const tabDefs = [
      { id: 'ophis', label: '1 · .oph Vault & Z-Inversion' }, // i18n-ignore: O.L.I.V. Chronos Studio tab
      { id: 'sports', label: '2 · 181-Club Sports & CLV' }, // i18n-ignore: O.L.I.V. Chronos Studio tab
      { id: 'radar', label: '3 · CSEP-532 / G2+ & Hurst DCA' }, // i18n-ignore: O.L.I.V. Chronos Studio tab
      { id: 'scriptorium', label: '4 · Scriptorium & Dormant Vault' }, // i18n-ignore: O.L.I.V. Chronos Studio tab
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

    const stickyTop = el(
      doc,
      'div',
      { id: 'oliv-chronos-sticky-top', className: 'ocs-sticky-top' },
      [header, tabsBar],
    );

    const dialog = el(doc, 'div', { className: 'ocs-dialog' }, [
      stickyTop,
      body,
    ]);
    root.appendChild(dialog);
    root.addEventListener('click', (ev) => {
      if (ev.target === root) close();
    });

    refs.root = root;
    refs.body = body;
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
    const f8Check = el(doc, 'input', { id: 'oliv-oph-f8' });
    f8Check.setAttribute('type', 'checkbox');
    const sunsetCheck = el(doc, 'input', { id: 'oliv-oph-sunset' });
    sunsetCheck.setAttribute('type', 'checkbox');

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
        const lockZInvBtn = el(doc, 'button', {
          id: 'oliv-oph-lock-zinv',
          type: 'button',
          className: 'ocs-btn ocs-btn-gold',
          dataset: { lockScriptorium: 'ophis-zinv' },
          textContent: 'Lock to Scriptorium (SHA-256)',
        });
        lockZInvBtn.addEventListener('click', async () => {
          const targetWindowStart = deriveFutureWindowIso(res.targetDate, 24);
          await registerForecast({
            engineId: 'EXPERIMENTAL_OPT_IN',
            targetLabel: `Ophis Z-Inversion: Z=${res.targetDate} (X2=${res.anchorX2}, ${res.solutionCount} pairs)`,
            targetWindowStart,
            pMkt: 0.5,
            deltaEta: 0.2,
            killCriterion: `Z-Inversion ${res.targetDate} · ${res.solutionCount} solved X1 pairs · Ville M_t <= 0.05 quarantine`,
            telemetrySnapshot: {
              ophisScore: Number(res.solutionCount) || 0,
              hurst126d: macroData?.macroDca?.hurst126?.h ?? null,
            },
          });
          switchTab('scriptorium');
        });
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
              lockZInvBtn,
            ]),
            el(doc, 'div', {
              className: 'ocs-mono',
              textContent: `Target Z=${res.targetDate} · Anchor X2=${res.anchorX2} · ${res.solutionCount} solved X1 pairs (${res.latencyMs}ms)`,
            }),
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

      let activeZHorizon = 'AFTER_LATEST_X';
      let lastForwardOphisRes = null;

      const filterOphisTopHits = (res, horizon) =>
        filterOphisZHorizonHits(res, horizon);

      const zHorizonModes = [
        {
          id: 'AFTER_LATEST_X',
          btnId: 'oliv-oph-zfilter-after-x',
          label: 'After Latest X (Z > X_last)', // i18n-ignore: O.L.I.V. Z-horizon filter pill
        },
        {
          id: 'FUTURE_ONLY',
          btnId: 'oliv-oph-zfilter-future',
          label: 'Future Only (Z >= Current Year/Date)', // i18n-ignore: O.L.I.V. Z-horizon filter pill
        },
        {
          id: 'ALL',
          btnId: 'oliv-oph-zfilter-all',
          label: 'All (Retro + Future)', // i18n-ignore: O.L.I.V. Z-horizon filter pill
        },
      ];

      const renderFilteredForwardHits = (res) => {
        outputBox.replaceChildren();
        const caution = res.smallMsrfCaution;
        const isYearUnit = res.unitScale === 'YEAR_UNIT';
        const refNowMs = Date.now();
        const filteredHits = filterOphisZHorizonHits(res, activeZHorizon, {
          referenceNow: refNowMs,
        });
        const topHit = filteredHits[0] || res.topHits?.[0] || null;

        const lockFwdBtn = el(doc, 'button', {
          id: 'oliv-oph-lock-forward',
          type: 'button',
          className: 'ocs-btn ocs-btn-gold',
          dataset: { lockScriptorium: 'ophis-forward' },
          textContent: 'Lock to Scriptorium (SHA-256)',
        });
        lockFwdBtn.addEventListener('click', async () => {
          const targetWindowStart = deriveFutureWindowIso(
            isYearUnit ? null : topHit?.date,
            24,
          );
          await registerForecast({
            engineId: 'EXPERIMENTAL_OPT_IN',
            domainKind: 'OBJECTIVE_EVENT',
            targetLabel: `.oph ${res.name || nameInput.value.trim() || 'Projection'} -> ${topHit?.date || targetWindowStart.slice(0, 10)} (Score ${topHit?.score ?? 0})`,
            targetWindowStart,
            pMkt: 0.5,
            deltaEta: 0.2,
            killCriterion: `Layer ${res.layer} · ${isYearUnit ? 'YEAR_UNIT' : res.vortexToleranceMode} · Ville M_t <= 0.05 quarantine`,
            telemetrySnapshot: {
              ophisScore: Number(topHit?.score ?? 0),
              hurst126d: macroData?.macroDca?.hurst126?.h ?? null,
            },
          });
          switchTab('scriptorium');
        });

        const zFilterBar = el(doc, 'div', {
          id: 'oliv-oph-zhorizon-bar',
          className: 'ocs-row',
          style: 'margin-top:4px;',
        });
        for (const zm of zHorizonModes) {
          const zBtn = el(doc, 'button', {
            id: zm.btnId,
            type: 'button',
            className: 'ocs-mp-chip',
            dataset: { zHorizon: zm.id },
            'aria-pressed': String(activeZHorizon === zm.id),
            textContent: zm.label,
          });
          zBtn.addEventListener('click', () => {
            activeZHorizon = zm.id;
            if (lastForwardOphisRes) {
              renderFilteredForwardHits(lastForwardOphisRes);
            }
          });
          zFilterBar.appendChild(zBtn);
        }

        outputBox.appendChild(
          el(doc, 'div', { className: 'ocs-item' }, [
            el(doc, 'div', { className: 'ocs-row' }, [
              el(doc, 'span', {
                className: badgeClass(res.epistemicBadge),
                textContent: res.epistemicBadge,
              }),
              el(doc, 'span', {
                className: 'ocs-badge ocs-badge-cyan',
                textContent: isYearUnit
                  ? '1 AXIAL ROTATION = 1 YEAR'
                  : `${res.vortexToleranceMode}`,
              }),
              !isYearUnit
                ? el(doc, 'span', {
                    className: caution?.cautionActive
                      ? 'ocs-badge ocs-badge-exp'
                      : 'ocs-badge ocs-badge-core',
                    textContent: caution?.cautionActive
                      ? `SMALL-MSRF <=45 LIVE-WIRE 0.5x [${caution.opposingSmallMsrfNumbers.join(',')}]`
                      : 'SMALL-MSRF CLEAR (1.0x)',
                  })
                : el(doc, 'span', {
                    className: 'ocs-badge ocs-badge-exp',
                    textContent: 'FRACTAL YEAR SCALE · 63-PAIR HOLO', // i18n-ignore: O.L.I.V. year unit badge
                  }),
              lockFwdBtn,
            ]),
            el(doc, 'div', {
              className: 'ocs-mono',
              textContent: isYearUnit
                ? `Scale=1 Axial Rotation = 1 Year · X=${res.xCount} years (X_last=${res.xLatestYear ?? '--'}) · Showing ${Math.min(12, filteredHits.length)}/${filteredHits.length} matching Z-years · ${res.latencyMs}ms`
                : `Layer=${res.layer} · X=${res.xCount} (X_last=${res.xLatestDate ?? '--'}) · Showing ${Math.min(12, filteredHits.length)}/${filteredHits.length} matching dates · ${res.latencyMs}ms`,
            }),
            zFilterBar,
          ]),
        );

        if (filteredHits.length === 0) {
          outputBox.appendChild(
            el(doc, 'div', {
              className: 'ocs-item ocs-mono',
              // i18n-ignore: O.L.I.V. empty filtered Z-horizon message
              textContent:
                'No projected Z-dates fall inside this Z-Horizon filter. Switch to "After Latest X" or "All (Retro + Future)".',
            }),
          );
          return;
        }

        const isCanonicalHoloEntry = (h) =>
          Boolean(h && h.classification !== 'MSRF631_REVERSIBLE_PAIR');

        for (const hit of filteredHits.slice(0, 12)) {
          const isForwardTarget = isOphisHitForwardTarget(hit, {
            isYearUnit,
            referenceNow: refNowMs,
          });
          const isHalfYear = Boolean(
            isYearUnit &&
            (hit.isHalfYearFractal ||
              (Number.isFinite(Number(hit.projectedYear)) &&
                !Number.isInteger(Number(hit.projectedYear)))),
          );
          const tagLabels = (hit.sixFilterTags || [])
            .map(
              (t) =>
                `${t.number}[${(t.matchedFamilies || []).join('/') || 'STD'}]`,
            )
            .join(', ');
          const rawHoloList = Array.isArray(hit.holoflectiveHits)
            ? hit.holoflectiveHits
            : [];
          const canonicalHoloTags = rawHoloList
            .filter(isCanonicalHoloEntry)
            .map((h) => `${h.value}(${h.pair?.join('/') || h.classification})`);
          const holoLabels = [...new Set(canonicalHoloTags)]
            .slice(0, 6)
            .join(', ');
          const rawMsrfRevList = [
            ...(Array.isArray(hit.msrf631Reversals)
              ? hit.msrf631Reversals
              : []),
            ...rawHoloList.filter((h) => !isCanonicalHoloEntry(h)),
          ];
          const msrfRevTags = rawMsrfRevList.map((h) =>
            Array.isArray(h.pair) && h.pair.length >= 2
              ? `${h.pair[0]}↔${h.pair[1]}`
              : `${h.value}`,
          );
          const msrfRevLabels = [...new Set(msrfRevTags)]
            .slice(0, 6)
            .join(', ');
          const macroLabels = Array.isArray(hit.macroAnchors)
            ? hit.macroAnchors.join(', ')
            : '';
          const provLines = Array.isArray(hit.formulaProvenance)
            ? hit.formulaProvenance.slice(0, 2)
            : hit.primaryProvenance
              ? [hit.primaryProvenance]
              : [];

          outputBox.appendChild(
            el(
              doc,
              'div',
              {
                className: 'ocs-item',
                dataset: {
                  ophHitDate: String(hit.date || ''),
                  ophForwardTarget: String(isForwardTarget),
                },
              },
              [
                el(doc, 'div', { className: 'ocs-row' }, [
                  el(doc, 'strong', {
                    textContent: `${hit.date}${isHalfYear ? ' (~Mid-Year)' : ''} · Score ${hit.score}`,
                  }),
                  el(doc, 'span', {
                    className: isForwardTarget
                      ? 'ocs-badge ocs-badge-core'
                      : 'ocs-badge ocs-badge-exp',
                    // i18n-ignore: O.L.I.V. forward vs retrodiction badge
                    textContent: isForwardTarget
                      ? '[FORWARD TARGET]'
                      : '[RETRODICTION]',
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
                  macroLabels
                    ? el(doc, 'span', {
                        className: 'ocs-badge ocs-badge-gold',
                        textContent: `MACRO ${macroLabels}`, // i18n-ignore: O.L.I.V. macro anchor tag
                      })
                    : null,
                ]),
                provLines.length > 0
                  ? el(doc, 'div', {
                      className: 'ocs-mono ocs-formula-prov',
                      style: 'color:#cbd5e1;',
                      textContent: provLines.join(' · '),
                    })
                  : null,
                tagLabels
                  ? el(doc, 'div', {
                      className: 'ocs-mono',
                      textContent: `631-MSRF 6-Filter: ${tagLabels}`,
                    })
                  : null,
                holoLabels
                  ? el(doc, 'div', {
                      className: 'ocs-mono ocs-holoflective-line',
                      textContent: `Holoflective Sums/Projections: ${holoLabels}`, // i18n-ignore: O.L.I.V. holoflective readout
                    })
                  : null,
                msrfRevLabels
                  ? el(doc, 'div', {
                      className: 'ocs-mono ocs-msrf-reversals',
                      style: 'color:#94a3b8;',
                      textContent: `MSRF-631 Reversals: ${msrfRevLabels}`, // i18n-ignore: O.L.I.V. non-canonical MSRF reversal readout
                    })
                  : null,
              ],
            ),
          );
        }
      };

      lastForwardOphisRes = res;
      renderFilteredForwardHits(res);
    };

    let yearUnitScaleEnabled = false;
    const yearUnitToggleBtn = el(doc, 'button', {
      id: 'oliv-oph-year-unit-toggle',
      type: 'button',
      className: 'ocs-mp-chip',
      'aria-pressed': 'false',
      textContent: '1 Axial Rotation = 1 Year (Fractal Year Scale): OFF', // i18n-ignore: O.L.I.V. fractal year scale toggle
    });
    const datesFieldLabel = el(doc, 'label', {
      htmlFor: 'oliv-oph-dates',
      textContent: 'Historical X-Dates (YYYY-MM-DD, 8–15 recommended)',
    });
    const setYearUnitScale = (enabled) => {
      yearUnitScaleEnabled = Boolean(enabled);
      yearUnitToggleBtn.setAttribute(
        'aria-pressed',
        String(yearUnitScaleEnabled),
      );
      // i18n-ignore: O.L.I.V. fractal year scale toggle
      yearUnitToggleBtn.textContent = yearUnitScaleEnabled
        ? '1 Axial Rotation = 1 Year (Fractal Year Scale): ON'
        : '1 Axial Rotation = 1 Year (Fractal Year Scale): OFF';
      // i18n-ignore: O.L.I.V. year unit input label
      datesFieldLabel.textContent = yearUnitScaleEnabled
        ? 'Historical Years or Dates (e.g. 522, 1561, 1656.5, 2239 BCE, 1971 CE)'
        : 'Historical X-Dates (YYYY-MM-DD, 8–15 recommended)';
    };
    yearUnitToggleBtn.addEventListener('click', () => {
      setYearUnitScale(!yearUnitScaleEnabled);
    });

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
              yearUnitMode: yearUnitScaleEnabled,
              unitScale: yearUnitScaleEnabled ? 'YEAR_UNIT' : 'DAY_UNIT',
              name: nameInput.value.trim(),
              layer: layerSelect.value,
              vortexToleranceMode: tolSelect.value,
              scoringSystem: scoringSelect.value,
              dates,
              filters: { f8MsrfRequired: f8Check.checked },
              applyVenueSunsetShift:
                !yearUnitScaleEnabled && sunsetCheck.checked,
              venue:
                !yearUnitScaleEnabled && sunsetCheck.checked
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

    const tab1Presets = [
      {
        id: 'phoenix_1764_1908',
        aliases: ['phoenix_1833_1908'],
        btnId: 'oliv-oph-preset-phoenix',
        label: 'Preset: Phoenix Sky 1764–1908 (1d=1yr)', // i18n-ignore: O.L.I.V. Tab 1 preset chip
        name: 'Phoenix Sky 1764–1908 (1d=1yr)',
        yearUnit: true,
        dates: '1764\n1833\n1859\n1902\n1908',
      },
      {
        id: 'lisbon_1551_1755',
        aliases: [],
        btnId: 'oliv-oph-preset-lisbon',
        label: 'Preset: 1551–1755 Lisbon/Nuremberg (1d=1yr)', // i18n-ignore: O.L.I.V. Tab 1 preset chip
        name: '1551–1755 Lisbon/Nuremberg (1d=1yr)',
        yearUnit: true,
        dates: '1551\n1561\n1656.5\n1752\n1755',
      },
      {
        id: 'daily_8_sample',
        aliases: [],
        btnId: 'oliv-oph-preset-daily',
        label: 'Preset: Daily 8-Date Sample', // i18n-ignore: O.L.I.V. Tab 1 preset chip
        name: 'Daily 8-Date Equinox/Solstice',
        yearUnit: false,
        dates:
          '2024-03-14\n2024-06-21\n2024-09-22\n2024-12-21\n2025-03-20\n2025-06-21\n2025-09-22\n2025-12-21',
      },
    ];
    const applyTab1Preset = async (presetId) => {
      const p = tab1Presets.find(
        (item) =>
          item.id === presetId ||
          (Array.isArray(item.aliases) && item.aliases.includes(presetId)),
      );
      if (!p) return null;
      nameInput.value = p.name;
      datesArea.value = p.dates;
      setYearUnitScale(p.yearUnit);
      await executeForward();
      return p;
    };
    const presetChipsRow = el(
      doc,
      'div',
      {
        id: 'oliv-oph-presets-row',
        className: 'ocs-row',
        style: 'margin-bottom:4px;',
      },
      tab1Presets.map((p) => {
        const chip = el(doc, 'button', {
          id: p.btnId,
          type: 'button',
          className: 'ocs-mp-chip',
          dataset: { ophPreset: p.id },
          textContent: p.label,
        });
        chip.addEventListener('click', () => {
          void applyTab1Preset(p.id);
        });
        return chip;
      }),
    );
    refs.applyTab1Preset = applyTab1Preset;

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

    let activeGeodeticMeta = null;

    // Prominent dismissible ACTIVE GEODETIC PIN TARGET card at top of Tab 1
    const pinTargetTitle = el(doc, 'strong', {
      id: 'oliv-chronos-pin-title',
      textContent: 'ACTIVE GEODETIC PIN TARGET', // i18n-ignore: O.L.I.V. Chronos pin target
    });
    const pinCoordsVal = el(doc, 'div', {
      id: 'oliv-chronos-pin-coords',
      className: 'ocs-mono',
      textContent: '--',
    });
    const pinH3Val = el(doc, 'div', {
      id: 'oliv-chronos-pin-h3',
      className: 'ocs-mono',
      textContent: '--',
    });
    const pinSolarVal = el(doc, 'div', {
      id: 'oliv-chronos-pin-solar',
      className: 'ocs-mono',
      textContent: '--',
    });
    const pinPyramidVal = el(doc, 'div', {
      id: 'oliv-chronos-pin-pyramid',
      className: 'ocs-mono',
      textContent: '--',
    });
    const pinArchiveVal = el(doc, 'div', {
      id: 'oliv-chronos-pin-archive',
      className: 'ocs-mono',
      textContent: 'Resolving nearest H3 reference catalog node...', // i18n-ignore: O.L.I.V. Chronos pin target
    });
    const pinInfraVal = el(doc, 'div', {
      id: 'oliv-chronos-pin-infra',
      className: 'ocs-mono',
      textContent: 'Resolving nearest local infrastructure node...', // i18n-ignore: O.L.I.V. Chronos pin target
    });
    const pinCsepVal = el(doc, 'div', {
      id: 'oliv-chronos-pin-csep',
      className: 'ocs-mono',
      textContent: 'Resolving nearest ENG_07 CSEP-532 cell...', // i18n-ignore: O.L.I.V. Chronos pin target
    });
    const pinAppendDateBtn = el(doc, 'button', {
      id: 'oliv-chronos-pin-append-date',
      type: 'button',
      className: 'ocs-btn ocs-btn-gold',
      textContent: 'Append Pin/Event Date to X-Dates', // i18n-ignore: O.L.I.V. Chronos pin target
    });
    const pinViewCsepBtn = el(doc, 'button', {
      id: 'oliv-chronos-pin-view-csep',
      type: 'button',
      className: 'ocs-btn',
      textContent: 'View Cell in Tab 3', // i18n-ignore: O.L.I.V. Chronos pin target
    });
    const pinOpenOntologyBtn = el(doc, 'button', {
      id: 'oliv-chronos-pin-open-ontology',
      type: 'button',
      className: 'ocs-btn',
      textContent: 'Open Ontology', // i18n-ignore: O.L.I.V. Chronos pin ontology bridge
    });
    const pinDismissBtn = el(doc, 'button', {
      id: 'oliv-chronos-pin-dismiss',
      type: 'button',
      className: 'ocs-btn ocs-btn-ghost',
      'aria-label': 'Dismiss Active Geodetic Pin Target', // i18n-ignore: O.L.I.V. Chronos pin target
      textContent: 'Dismiss', // i18n-ignore: O.L.I.V. Chronos pin target
    });
    const pinTargetCard = el(
      doc,
      'div',
      {
        id: 'oliv-chronos-geodetic-pin-card',
        className: 'ocs-card ocs-pin-target-card',
        hidden: true,
      },
      [
        el(doc, 'div', { className: 'ocs-pin-target-head' }, [
          el(doc, 'div', { className: 'ocs-row' }, [
            el(doc, 'span', {
              className: 'ocs-badge ocs-badge-exp',
              textContent: 'ACTIVE GEODETIC PIN TARGET', // i18n-ignore: O.L.I.V. Chronos pin target
            }),
            pinTargetTitle,
          ]),
          pinDismissBtn,
        ]),
        el(doc, 'div', { className: 'ocs-pin-grid' }, [
          el(doc, 'div', { className: 'ocs-pin-kv' }, [
            el(doc, 'span', {
              className: 'ocs-pin-kv-label',
              textContent: 'COORDINATES & H3 EQUAL-AREA CELLS', // i18n-ignore: O.L.I.V. Chronos pin target
            }),
            pinCoordsVal,
            pinH3Val,
          ]),
          el(doc, 'div', { className: 'ocs-pin-kv' }, [
            el(doc, 'span', {
              className: 'ocs-pin-kv-label',
              textContent: 'LOCAL SOLAR MERIDIAN OFFSET', // i18n-ignore: O.L.I.V. Chronos pin target
            }),
            pinSolarVal,
          ]),
          el(doc, 'div', { className: 'ocs-pin-kv' }, [
            el(doc, 'span', {
              className: 'ocs-pin-kv-label',
              textContent: 'GREAT PYRAMID GEODESY (29.9792°N, 31.1342°E)', // i18n-ignore: O.L.I.V. Chronos pin target
            }),
            pinPyramidVal,
          ]),
          el(doc, 'div', { className: 'ocs-pin-kv' }, [
            el(doc, 'span', {
              className: 'ocs-pin-kv-label',
              textContent: 'NEAREST H3 ARCHIVE & INFRASTRUCTURE', // i18n-ignore: O.L.I.V. Chronos pin target
            }),
            pinArchiveVal,
            pinInfraVal,
          ]),
          el(doc, 'div', { className: 'ocs-pin-kv' }, [
            el(doc, 'span', {
              className: 'ocs-pin-kv-label',
              textContent: 'NEAREST ENG_07 CSEP-532 TECTONIC CELL', // i18n-ignore: O.L.I.V. Chronos pin target
            }),
            pinCsepVal,
          ]),
        ]),
        el(doc, 'div', { className: 'ocs-row' }, [
          pinAppendDateBtn,
          pinViewCsepBtn,
          pinOpenOntologyBtn,
        ]),
      ],
    );

    pinDismissBtn.addEventListener('click', () => {
      pinTargetCard.hidden = true;
    });
    pinOpenOntologyBtn.addEventListener('click', () => {
      if (!activeGeodeticMeta) return;
      const meta = { ...activeGeodeticMeta };
      close();
      void targetWindow.olivOntologyGraph?.open?.({
        lat: meta.lat,
        lon: meta.lon,
        label: meta.label,
        h3Res4: meta.h3Res4,
      });
    });
    pinAppendDateBtn.addEventListener('click', () => {
      const candidate =
        activeGeodeticMeta?.eventDate || new Date().toISOString().slice(0, 10);
      const currentLines = datesArea.value
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (!currentLines.includes(candidate)) {
        currentLines.push(candidate);
        datesArea.value = currentLines.join('\n');
        showOlivHudToast(doc, `APPENDED X-DATE: ${candidate}`, {
          durationMs: 2200,
          tone: 'cyan',
        });
      } else {
        showOlivHudToast(doc, `X-DATE ALREADY PRESENT: ${candidate}`, {
          durationMs: 2000,
          tone: 'gold',
        });
      }
    });
    pinViewCsepBtn.addEventListener('click', () => {
      switchTab('radar');
      const cell = activeGeodeticMeta?.nearestCsepCell;
      if (cell && Number.isFinite(cell.lat) && Number.isFinite(cell.lon)) {
        flyToStressCell(cell);
      }
    });

    const renderGeodeticPinTarget = (target) => {
      if (
        !target ||
        !Number.isFinite(target.lat) ||
        !Number.isFinite(target.lon)
      ) {
        pinTargetCard.hidden = true;
        return;
      }
      activeGeodeticMeta = { ...target };
      const label =
        target.label || `${target.lat.toFixed(4)}, ${target.lon.toFixed(4)}`;
      pinTargetTitle.textContent = label;
      // i18n-ignore: O.L.I.V. geodetic coordinates readout
      pinCoordsVal.textContent = `Lat ${target.lat.toFixed(5)}, Lon ${target.lon.toFixed(5)}`;
      pinH3Val.textContent = `H3 R4 ${target.h3Res4} · R7 ${target.h3Res7}`;
      const solar = computeSolarMeridianOffset(target.lon);
      pinSolarVal.textContent = `${solar.label} (${solar.offsetHours >= 0 ? '+' : ''}${solar.offsetHours}h) · ${solar.diurnalNote}`;
      const gp = computeGreatPyramidGeodesy(target.lat, target.lon);
      // i18n-ignore: O.L.I.V. Great Pyramid geodesy readout
      pinPyramidVal.textContent = `${gp.distanceKm.toLocaleString()} km (${gp.arcDegrees}° arc) · AZ ${gp.azimuthDeg}° ${gp.cardinal}`;

      if (target.nearestArchiveNode) {
        const an = target.nearestArchiveNode;
        const anTitle = String(an.title || '').trim();
        const rawDateTag = String(an.displayDate || an.year || '').trim();
        const yearInt = Number.isFinite(Number(an.year))
          ? Math.trunc(Number(an.year))
          : Number.parseInt(rawDateTag.replace(/[^0-9-]/g, ''), 10);
        const alreadyHasDate =
          !rawDateTag ||
          anTitle.toLowerCase().includes(rawDateTag.toLowerCase()) ||
          (Number.isFinite(yearInt) &&
            Math.abs(yearInt) >= 100 &&
            new RegExp(`\\b${Math.abs(yearInt)}\\b`).test(anTitle));
        const dateSuffix = alreadyHasDate ? '' : ` (${rawDateTag})`;
        // i18n-ignore: O.L.I.V. nearest H3 archive readout
        pinArchiveVal.textContent = `Archive: ${anTitle}${dateSuffix} · ${an.distanceKm ?? 0} km [${an.epistemicBadge || 'ARCHIVE'}]`;
      } else {
        pinArchiveVal.textContent =
          'Archive: Querying H3 Multi-Millennial & Antiquarian catalogs...'; // i18n-ignore: O.L.I.V. Chronos pin target
      }

      if (target.nearestInfraAsset) {
        const ia = target.nearestInfraAsset;
        // i18n-ignore: O.L.I.V. nearest infrastructure readout
        pinInfraVal.textContent = `Infra: ${ia.name} (${ia.kind}) · ${ia.distanceKm} km ${ia.cardinal || ''}`;
      } else {
        pinInfraVal.textContent =
          'Infra: Querying regional & intraplate critical infrastructure...'; // i18n-ignore: O.L.I.V. Chronos pin target
      }

      if (target.nearestCsepCell) {
        const cs = target.nearestCsepCell;
        // i18n-ignore: O.L.I.V. nearest ENG_07 CSEP cell readout
        pinCsepVal.textContent = `${cs.regionName || `Cell #${cs.cellKey}`} (#${cs.cellKey}, ${cs.tier || 'NOMINAL'}) · RI ${cs.riMultiplier ?? 1}x · ${cs.distanceKm ?? '--'} km`;
      } else {
        pinCsepVal.textContent =
          'Tectonic: Querying ENG_07 CSEP-532 active cell grid...'; // i18n-ignore: O.L.I.V. Chronos pin target
      }

      if (target.populateContainerName !== false) {
        const alreadyHasCoords =
          /[-+]?\d{1,2}\.\d{2,}\s*,\s*[-+]?\d{1,3}\.\d{2,}/.test(label) ||
          (label.includes(target.lat.toFixed(3)) &&
            label.includes(target.lon.toFixed(3)));
        nameInput.value = alreadyHasCoords
          ? label
          : `${label} (${target.lat.toFixed(4)}, ${target.lon.toFixed(4)})`;
      }
      pinTargetCard.hidden = false;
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
      const geodetic =
        activeGeodeticMeta &&
        Number.isFinite(activeGeodeticMeta.lat) &&
        Number.isFinite(activeGeodeticMeta.lon)
          ? {
              lat: activeGeodeticMeta.lat,
              lon: activeGeodeticMeta.lon,
              h3Res4: activeGeodeticMeta.h3Res4,
              h3Res7: activeGeodeticMeta.h3Res7,
            }
          : null;
      ophContainers.unshift({
        id: `oph-${Date.now()}`,
        name: nameInput.value.trim() || 'Untitled .oph',
        layer: layerSelect.value,
        dates,
        ...(geodetic ? { geodetic } : {}),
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
          ...(activeGeodeticMeta && Number.isFinite(activeGeodeticMeta.lat)
            ? {
                activeGeodeticTarget: {
                  lat: activeGeodeticMeta.lat,
                  lon: activeGeodeticMeta.lon,
                  h3Res4: activeGeodeticMeta.h3Res4,
                  h3Res7: activeGeodeticMeta.h3Res7,
                },
              }
            : {}),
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

    // Dual-Epoch Arithmetic Midpoint & 3024 / 20736 / 22680 Macro-Anchor Verifier
    let activeEpochConv = 'ASTRONOMICAL_YEAR_ZERO';
    const mpStartInput = el(doc, 'input', {
      id: 'oliv-mp-start',
      type: 'text',
      value: '566 CE',
      enterkeyhint: 'go',
    });
    const mpMidInput = el(doc, 'input', {
      id: 'oliv-mp-mid',
      type: 'text',
      value: '1306 CE',
      enterkeyhint: 'go',
    });
    const mpEndInput = el(doc, 'input', {
      id: 'oliv-mp-end',
      type: 'text',
      value: '2046 CE',
      enterkeyhint: 'go',
    });
    const mpConvAstroBtn = el(doc, 'button', {
      id: 'oliv-mp-conv-astro',
      type: 'button',
      className: 'ocs-mp-chip',
      'aria-pressed': 'true',
      textContent: 'ASTRONOMICAL_YEAR_ZERO (1 BCE = 0)', // i18n-ignore: O.L.I.V. epoch convention
    });
    const mpConvHistBtn = el(doc, 'button', {
      id: 'oliv-mp-conv-hist',
      type: 'button',
      className: 'ocs-mp-chip',
      'aria-pressed': 'false',
      textContent: 'SIGNED_HISTORICAL_NO_YEAR_ZERO (1 BCE = -1)', // i18n-ignore: O.L.I.V. epoch convention
    });
    const setEpochConv = (conv) => {
      activeEpochConv = conv;
      mpConvAstroBtn.setAttribute(
        'aria-pressed',
        String(conv === 'ASTRONOMICAL_YEAR_ZERO'),
      );
      mpConvHistBtn.setAttribute(
        'aria-pressed',
        String(conv === 'SIGNED_HISTORICAL_NO_YEAR_ZERO'),
      );
    };
    mpConvAstroBtn.addEventListener('click', () =>
      setEpochConv('ASTRONOMICAL_YEAR_ZERO'),
    );
    mpConvHistBtn.addEventListener('click', () =>
      setEpochConv('SIGNED_HISTORICAL_NO_YEAR_ZERO'),
    );
    const mpVerifyBtn = el(doc, 'button', {
      id: 'oliv-mp-verify-btn',
      type: 'button',
      className: 'ocs-btn ocs-btn-gold',
      textContent: 'Verify Midpoint & Macro Anchors', // i18n-ignore: O.L.I.V. midpoint verifier
    });
    const mpOutput = el(doc, 'div', {
      id: 'oliv-mp-output',
      className: 'ocs-list',
    });

    const renderMidpointResult = (res) => {
      mpOutput.replaceChildren();
      if (!res?.ok) {
        mpOutput.appendChild(
          el(doc, 'div', {
            className: 'ocs-item ocs-mono',
            textContent: `Error: ${res?.error || 'Midpoint verification failed'}`,
          }),
        );
        return;
      }
      if (res.customTriple && res.customTriple.ok) {
        const ct = res.customTriple;
        mpOutput.appendChild(
          el(doc, 'div', { className: 'ocs-item' }, [
            el(doc, 'div', { className: 'ocs-row' }, [
              el(doc, 'span', {
                className: ct.slipDetected
                  ? 'ocs-badge ocs-badge-warn'
                  : 'ocs-badge ocs-badge-core',
                textContent: ct.slipDetected
                  ? `SLIP FLAGGED (${ct.slipYears} yr)`
                  : 'EXACT MIDPOINT VERIFIED',
              }),
              el(doc, 'span', {
                className: 'ocs-badge ocs-badge-cyan',
                textContent: ct.convention,
              }),
            ]),
            el(doc, 'div', {
              className: 'ocs-mono',
              textContent: `Exact Midpoint: ${ct.exactMidpointYear} (${ct.exactMidpointDisplay}) · Half-Span ±${ct.halfSpanYears} yr · JDN ${ct.exactMidpointJdn} (${ct.exactMidpointIso})`,
            }),
            el(doc, 'div', {
              className: 'ocs-mono',
              textContent: ct.slipNote,
            }),
            ct.yearZeroWarning
              ? el(doc, 'div', {
                  className: 'ocs-mono',
                  textContent: ct.yearZeroWarning,
                })
              : null,
          ]),
        );
      }
      const progLine = (res.canonicalProgressions || [])
        .map((p) => `${p.convention}: ${p.equation}`)
        .join(' | ');
      if (progLine) {
        mpOutput.appendChild(
          el(doc, 'div', {
            className: 'ocs-item ocs-mono',
            textContent: `Dual-Epoch Locks: ${progLine}`,
          }),
        );
      }
    };

    const executeMidpointVerify = async () => {
      try {
        const res = await fetchChronosJson(
          targetWindow,
          '/api/oliv/chronos/verify-midpoints',
          {
            method: 'POST',
            body: JSON.stringify({
              start: mpStartInput.value.trim(),
              claimedMidpoint: mpMidInput.value.trim(),
              end: mpEndInput.value.trim(),
              convention: activeEpochConv,
            }),
          },
        );
        renderMidpointResult(res);
      } catch (err) {
        renderMidpointResult({ ok: false, error: err.message });
      }
    };
    mpVerifyBtn.addEventListener('click', () => void executeMidpointVerify());

    const mpPresetDefs = [
      {
        label: '566 -> 1306 -> 2046',
        s: '566 CE',
        m: '1306 CE',
        e: '2046 CE',
        c: 'ASTRONOMICAL_YEAR_ZERO',
      },
      {
        label: '1783 -> 1914.5 -> 2046',
        s: '1783 CE',
        m: '1914.5 CE',
        e: '2046 CE',
        c: 'ASTRONOMICAL_YEAR_ZERO',
      },
      {
        label: 'May 1919 -> late 1979 -> May 2040', // i18n-ignore: O.L.I.V. canonical midpoint triple
        s: 'May 1919 CE',
        m: 'late 1979 CE',
        e: 'May 2040 CE',
        c: 'ASTRONOMICAL_YEAR_ZERO',
      },
      {
        label: '5239 BCE (-5238) -> 2106', // i18n-ignore: O.L.I.V. dual-epoch identity preset
        s: '5239 BCE',
        m: '-1566',
        e: '2106 CE',
        c: 'ASTRONOMICAL_YEAR_ZERO',
      },
    ];
    const mpPresetsRow = el(doc, 'div', { className: 'ocs-row' });
    for (const pr of mpPresetDefs) {
      const pBtn = el(doc, 'button', {
        type: 'button',
        className: 'ocs-btn ocs-btn-ghost',
        textContent: pr.label, // i18n-ignore: O.L.I.V. canonical triple preset
      });
      pBtn.addEventListener('click', () => {
        mpStartInput.value = pr.s;
        mpMidInput.value = pr.m;
        mpEndInput.value = pr.e;
        setEpochConv(pr.c);
        void executeMidpointVerify();
      });
      mpPresetsRow.appendChild(pBtn);
    }

    panel.appendChild(pinTargetCard);
    panel.appendChild(
      el(doc, 'div', { className: 'ocs-grid' }, [
        el(doc, 'div', { className: 'ocs-card' }, [
          el(doc, 'h3', {
            textContent: '3-Layer .oph Container Workbench (Forward Ophis v12)',
          }),
          el(doc, 'p', {
            className: 'ocs-helper',
            textContent:
              'Project forward dates across three isolated .oph layers (Event, Market, or Subjective Operator). Exact Integer Tenths Vortex mode guarantees 24/24 deterministic parity.',
          }),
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
            datesFieldLabel,
            presetChipsRow,
            datesArea,
          ]),
          el(doc, 'div', { className: 'ocs-row' }, [yearUnitToggleBtn]),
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
          el(doc, 'h3', {
            textContent: 'Backward Z-Inversion Solver (Reverse Date Finder)',
          }),
          el(doc, 'p', {
            className: 'ocs-helper',
            textContent:
              'Solve backward from a target Z-date and anchor X2 to discover exact predecessor X1 dates and matching 631-MSRF interval families.',
          }),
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
      el(
        doc,
        'div',
        {
          id: 'oliv-midpoint-verifier-card',
          className: 'ocs-card',
          style: 'margin-top:12px;',
        },
        [
          el(doc, 'h3', {
            textContent:
              'Midpoint & Macro-Anchor Verifier (Dual-Epoch · 3024 / 20736 / 22680)', // i18n-ignore: O.L.I.V. midpoint verifier
          }),
          el(doc, 'p', {
            className: 'ocs-helper',
            textContent:
              'Deterministic JDN & decimal-year arithmetic midpoint checker with explicit Year-Zero BCE->CE slip protection. 6-of-6 MSRF Macro Anchors: 3024 (27×112), 20736 (144² = 12⁴), 22680 (27×840) · 7-Octave 3·6·9 Spine: 27 -> 54 -> 108 -> 216 -> 432 -> 864 -> 1728.', // i18n-ignore: O.L.I.V. midpoint verifier
          }),
          el(doc, 'div', { className: 'ocs-row' }, [
            mpConvAstroBtn,
            mpConvHistBtn,
          ]),
          el(doc, 'div', { className: 'ocs-row' }, [
            el(doc, 'div', { className: 'ocs-field' }, [
              el(doc, 'label', {
                htmlFor: 'oliv-mp-start',
                textContent: 'Start Epoch', // i18n-ignore: O.L.I.V. midpoint verifier
              }),
              mpStartInput,
            ]),
            el(doc, 'div', { className: 'ocs-field' }, [
              el(doc, 'label', {
                htmlFor: 'oliv-mp-mid',
                textContent: 'Claimed Midpoint', // i18n-ignore: O.L.I.V. midpoint verifier
              }),
              mpMidInput,
            ]),
            el(doc, 'div', { className: 'ocs-field' }, [
              el(doc, 'label', {
                htmlFor: 'oliv-mp-end',
                textContent: 'End Epoch', // i18n-ignore: O.L.I.V. midpoint verifier
              }),
              mpEndInput,
            ]),
          ]),
          mpPresetsRow,
          el(doc, 'div', { className: 'ocs-row' }, [mpVerifyBtn]),
          mpOutput,
        ],
      ),
    );
    panel.appendChild(
      el(doc, 'div', { className: 'ocs-card', style: 'margin-top:12px;' }, [
        el(doc, 'h3', { textContent: 'Ophis v12 & Z-Inversion Output' }),
        outputBox,
      ]),
    );
    refs.renderSavedOph = renderSavedOph;
    refs.renderGeodeticPinTarget = renderGeodeticPinTarget;
    refs.getActiveGeodeticMeta = () =>
      activeGeodeticMeta ? { ...activeGeodeticMeta } : null;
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
      value: tomorrowUtcDateStr(),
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
      placeholder: 'Optional Close Home', // i18n-ignore: O.L.I.V. Chronos Studio input
      enterkeyhint: 'go',
    });
    const closeAwayOddsInput = el(doc, 'input', {
      id: 'oliv-sports-close-away',
      type: 'number',
      step: '0.01',
      placeholder: 'Optional Close Away', // i18n-ignore: O.L.I.V. Chronos Studio input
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
      // i18n-ignore: O.L.I.V. Chronos Studio dynamic win counter
      appendHomeWinBtn.textContent = `+1 Home Win (${appendedHomeResults.length})`;
    });
    appendAwayWinBtn.addEventListener('click', () => {
      appendedAwayResults.push({
        date: matchDateInput.value.trim(),
        result: 'WIN',
        location: 'AWAY',
      });
      // i18n-ignore: O.L.I.V. Chronos Studio dynamic win counter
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
        id: 'oliv-sports-lock-scriptorium',
        type: 'button',
        className: 'ocs-btn ocs-btn-gold',
        dataset: { lockScriptorium: 'sports' },
        textContent: 'Lock to Scriptorium (SHA-256)',
      });
      logBtn.addEventListener('click', async () => {
        const top = res.signals?.[0];
        const openHome = Number(homeOddsInput.value) || null;
        const openAway = Number(awayOddsInput.value) || null;
        const isAwaySide = String(top?.side || '')
          .toUpperCase()
          .includes('AWAY');
        const openOdds =
          Number(top?.decimalOdds) || (isAwaySide ? openAway : openHome);
        const closeOdds = isAwaySide
          ? Number(closeAwayOddsInput.value) || null
          : Number(closeHomeOddsInput.value) || null;
        const openLine = Number(totalLineInput.value) || null;
        const impliedFromOpen =
          openOdds && openOdds > 1.01 ? clampProb(1 / openOdds) : 0.5;
        const pMkt =
          top?.pMkt ??
          (isAwaySide ? res.marketProbs?.pAway : res.marketProbs?.pHome) ??
          impliedFromOpen;
        const targetWindowStart = deriveFutureWindowIso(
          matchDateInput.value.trim(),
          24,
        );
        const lineAdjustedClv = isAwaySide
          ? (res.clv?.moneylineAway?.clvProbPct ?? null)
          : (res.clv?.moneylineHome?.clvProbPct ?? null);
        await registerForecast({
          engineId: top?.engineId || 'ENG_01_AFLW_CONSENSUS_HAWKES_ML',
          targetLabel: `${res.league}: ${res.home?.name} vs ${res.away?.name} (${top ? `${top.market} ${top.side}` : 'WATCH'})`,
          targetWindowStart,
          pMkt,
          deltaEta: top?.deltaEta ?? 0.25,
          killCriterion: `Overround ${res.overround} · Baker-McHale ${top?.recommendedStakeUnits ?? 0}u · Conformal80 [${res.conformal?.marginHome?.band80?.join(', ')}]`,
          telemetrySnapshot: {
            openOdds,
            closeOdds,
            openLine,
            closeLine: null,
            lineAdjustedClv,
            bakerMcHaleStake:
              top?.recommendedStakeUnits ?? res.totalRecommendedUnits ?? 0,
            conformalBand80: res.conformal?.marginHome?.band80 || null,
            conformalBand90: res.conformal?.marginHome?.band90 || null,
            hawkesMomentum:
              res.hawkes?.deltaMomentum ?? res.hawkes?.homeMomentum ?? null,
            hawkesStrain:
              res.hawkes?.deltaStrain ?? res.hawkes?.awayStrain ?? null,
            ophisScore:
              res.ophisDualTrack?.deltaScore ??
              res.ophisDualTrack?.homeScore ??
              null,
            hurst126d: macroData?.macroDca?.hurst126?.h ?? null,
          },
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
        const yearNow = new Date().getUTCFullYear();
        const res = await fetchChronosJson(
          targetWindow,
          `/api/oliv/chronos/afl-fixtures?year=${yearNow}&round=6`,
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
            'Pre-Hydrated 181-Club Sports, Totals & 4-Way CLV Desk (MLB Dormant)',
        }),
        el(doc, 'p', {
          className: 'ocs-helper',
          textContent:
            'Scan pre-hydrated Elo, Hawkes strain, and Ophis dual-track signals with Shrunk Baker-McHale Kelly staking (<=3.0u cap), Split Conformal 80%/90% bands, and 4-way CLV tracking.',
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
              textContent: 'Match Date (UTC)',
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
    const rawCells = radarData?.seismic?.topAlerts?.slice(0, 20) || [cell];
    const cellsToDraw = rawCells.map((c) => ({
      ...c,
      regionName: c.regionName || '',
      riGain: Number.isFinite(Number(c.riGain))
        ? Number(c.riGain)
        : TIER_RI_GAIN_MAP[c.tier] || 1.66,
      label: c.regionName
        ? `${c.regionName} · #${c.cellKey}`
        : `${c.tier || 'WATCH'} #${c.cellKey}`,
    }));
    const arcs = cell.antipode
      ? [
          {
            id: `antipode-${cell.cellKey}`,
            fromLat: cell.lat,
            fromLon: cell.lon,
            toLat: cell.antipode.lat,
            toLon: cell.antipode.lon,
            color: '#D4AF37',
            label: `Antipode ${cell.regionName || cell.cellKey}`, // i18n-ignore: O.L.I.V. Chronos Studio overlay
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
      regionName: cell.regionName || null,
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
      const infraSummary = data.seismic?.infrastructureSummary || {};
      const infraTot = infraSummary.activeAlertCellsInfra || {};
      const infraZoneLabel = infraSummary.zoneLabel || 'Cell + Coastal Zone';

      const g2Score = Number(g2.bartelsScore ?? 0);
      const isG2Quiet =
        !Number.isFinite(g2Score) ||
        g2Score <= 0 ||
        String(g2.status || 'QUIET').toUpperCase() === 'QUIET';
      const quietDefaultLabel = `G2+ Quiet (${(Number.isFinite(g2Score) ? g2Score : 0).toFixed(2)}) — Lock Baseline Check`;
      let g2ConfirmTimer = null;

      const lockG2Btn = el(doc, 'button', {
        id: 'oliv-radar-lock-g2',
        type: 'button',
        className: isG2Quiet
          ? 'ocs-btn ocs-btn-ghost ocs-btn-muted'
          : 'ocs-btn ocs-btn-gold',
        dataset: {
          lockScriptorium: 'eng08-g2',
          g2Quiet: String(isG2Quiet),
          confirmArmed: 'false',
        },
        textContent: isG2Quiet
          ? quietDefaultLabel
          : 'Lock G2+ Alert to Scriptorium (SHA-256)',
      });
      lockG2Btn.addEventListener('click', async () => {
        if (isG2Quiet && lockG2Btn.dataset.confirmArmed !== 'true') {
          lockG2Btn.dataset.confirmArmed = 'true';
          lockG2Btn.textContent =
            // i18n-ignore: O.L.I.V. quiet G2+ 2-tap confirmation
            'Tap Again to Confirm Quiet G2+ Baseline Lock';
          showOlivHudToast(
            doc,
            // i18n-ignore: O.L.I.V. quiet G2+ guard toast
            `ENG_08 G2+ IS QUIET (${(Number.isFinite(g2Score) ? g2Score : 0).toFixed(2)}) — TAP AGAIN TO LOCK BASELINE CHECK`,
            { durationMs: 3600, tone: 'cyan' },
          );
          if (g2ConfirmTimer) clearTimeout(g2ConfirmTimer);
          g2ConfirmTimer = setTimeout(() => {
            lockG2Btn.dataset.confirmArmed = 'false';
            lockG2Btn.textContent = quietDefaultLabel;
            g2ConfirmTimer = null;
          }, 5000);
          return;
        }
        if (g2ConfirmTimer) {
          clearTimeout(g2ConfirmTimer);
          g2ConfirmTimer = null;
        }
        lockG2Btn.dataset.confirmArmed = 'false';
        if (isG2Quiet) lockG2Btn.textContent = quietDefaultLabel;
        const targetWindowStart = deriveFutureWindowIso(null, 24);
        await registerForecast({
          engineId: 'ENG_08_GFZ_G2_BARTELS_27D_SPACE_WEATHER',
          targetLabel: `ENG_08 G2+ Geomagnetic Watch (${g2.status || 'QUIET'} · Bartels ${g2Score.toFixed(2)})`,
          targetWindowStart,
          pMkt: g2.status === 'G2_PLUS_ALERT' ? 0.25 : 0.12,
          deltaEta: 0.4,
          killCriterion: `NOAA/GFZ G2+ (Kp >= 6) within 24h window · Bartels q80=${g2.thresholdQ80 ?? 1.13}`,
          telemetrySnapshot: {
            ophisScore: g2Score,
            hurst126d: macroData?.macroDca?.hurst126?.h ?? null,
          },
        });
        switchTab('scriptorium');
      });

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
            lockG2Btn,
          ]),
          el(doc, 'div', {
            className: 'ocs-mono',
            textContent: `ENG_08 NOAA G2+ (27.2753d Bartels): ${g2.status || 'QUIET'} (score ${g2.bartelsScore ?? 0}/${g2.thresholdQ80 ?? 1.13}) · A-Seq O(1) Sentinel: ${data.aSeqSentinel?.status || 'NOMINAL'}`,
          }),
          el(doc, 'div', {
            className: 'ocs-mono',
            textContent: `Critical Infra inside Active Cells (${infraZoneLabel}): ${infraTot.cables ?? 0} submarine cables · ${infraTot.dams ?? 0} dams · ${infraTot.datacenters ?? 0} data centers · ${infraTot.military ?? 0} military sites`,
          }),
        ]),
      );

      for (const cell of (data.seismic?.topAlerts || []).slice(0, 10)) {
        const bValNum = Number(cell.bValue ?? cell.bShort);
        const etasValNum = Number(
          cell.etasScore ?? cell.etasIntensity ?? cell.etasLog,
        );
        const bDisplay = Number.isFinite(bValNum)
          ? bValNum.toFixed(3)
          : '0.000';
        const etasDisplay = Number.isFinite(etasValNum)
          ? etasValNum.toFixed(3)
          : '0.000';
        const regionLabel = cell.regionName || 'Active Tectonic Arc';
        const inf = cell.infra || {};
        const cellZoneLabel = inf.zoneLabel || infraZoneLabel;

        const flyBtn = el(doc, 'button', {
          type: 'button',
          className: 'ocs-btn ocs-btn-gold',
          dataset: { flyCell: cell.cellKey },
          textContent: 'Fly to Stress Cell',
        });
        flyBtn.addEventListener('click', () => flyToStressCell(cell));

        const lockCellBtn = el(doc, 'button', {
          type: 'button',
          className: 'ocs-btn',
          dataset: { lockCell: cell.cellKey, lockScriptorium: 'eng07-cell' },
          textContent: 'Lock to Scriptorium (SHA-256)',
        });
        lockCellBtn.addEventListener('click', async () => {
          const targetWindowStart = deriveFutureWindowIso(null, 72);
          await registerForecast({
            engineId: 'ENG_07_CSEP532_SEISMIC_ETAS_BDROP_LAIC',
            targetLabel: `${regionLabel} · Cell #${cell.cellKey} (${cell.tier})`,
            targetWindowStart,
            pMkt:
              cell.tier === 'CRITICAL_LAIC'
                ? 0.18
                : cell.tier === 'WARNING'
                  ? 0.12
                  : 0.08,
            deltaEta: 0.45,
            killCriterion: `M>=5.5 inside 5°x5° Cell #${cell.cellKey} (${regionLabel}) within 72h · b(t)=${bDisplay}, ETAS=${etasDisplay}`,
            telemetrySnapshot: {
              bValue: Number.isFinite(bValNum) ? bValNum : null,
              etasScore: Number.isFinite(etasValNum) ? etasValNum : null,
              infraCounts: {
                cables: Number(inf.cables) || 0,
                dams: Number(inf.dams) || 0,
                datacenters: Number(inf.datacenters) || 0,
                military: Number(inf.military) || 0,
              },
              hurst126d: macroData?.macroDca?.hurst126?.h ?? null,
            },
          });
          switchTab('scriptorium');
        });

        stressCellsList.appendChild(
          el(doc, 'div', { className: 'ocs-item' }, [
            el(doc, 'div', { className: 'ocs-row' }, [
              el(doc, 'strong', {
                textContent: `${regionLabel} · Cell #${cell.cellKey} (${cell.lat}°, ${cell.lon}°)`,
              }),
              el(doc, 'span', {
                className: badgeClass(cell.tier),
                textContent: cell.tier,
              }),
              flyBtn,
              lockCellBtn,
            ]),
            el(doc, 'div', {
              className: 'ocs-mono',
              textContent: `b(t)=${bDisplay} · ETAS=${etasDisplay} · Infra (${cellZoneLabel}): cables=${inf.cables ?? 0}, dams=${inf.dams ?? 0}, DC=${inf.datacenters ?? 0}, mil=${inf.military ?? 0}`,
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
            textContent: `H(126d)=${dca.hurst126?.h} · H(252d)=${dca.hurst252?.h} · Bounds [0.5x–2.0x] · Gann/ZigZag Standalone Dormant`,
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
        el(doc, 'p', {
          className: 'ocs-helper',
          textContent:
            'Tracks 532 active tectonic cells using CSEP-532 Reference-Intensity ETAS gain and Gutenberg-Richter b(t) drops, fused with 27.2753d Bartels G2+ alerts and Cell + Coastal Zone infrastructure.',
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
        el(doc, 'p', {
          className: 'ocs-helper',
          textContent:
            'Scales weekly accumulation across [0.5x–2.0x] using rolling Hurst memory; values inside the [0.45, 0.55] Random-Walk Veto hold flat at 1.0x.',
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

  /* ── TAB 4: SCRIPTORIUM & DORMANT HYPOTHESIS VAULT (WEBCRYPTO SHA-256) ── */
  const registerForecast = async ({
    engineId,
    targetLabel,
    targetWindowStart,
    targetWindowEnd = null,
    windowDays = null,
    domainKind = null,
    pMkt = 0.5,
    deltaEta = 0.25,
    killCriterion = 'Wald M_t <= 0.05 decay quarantine',
    telemetrySnapshot = null,
  }) => {
    const createdAt = new Date().toISOString();
    const startMs = Date.parse(targetWindowStart);
    const createdMs = Date.parse(createdAt);
    if (!Number.isFinite(startMs) || createdMs >= startMs) {
      throw new Error(
        'Strict pre-registration rule: createdAt must be strictly earlier than targetWindowStart.',
      );
    }
    const endMs = targetWindowEnd ? Date.parse(targetWindowEnd) : Number.NaN;
    const canonicalWindowEnd =
      Number.isFinite(endMs) && endMs > startMs
        ? new Date(endMs).toISOString()
        : null;
    const resolvedWindowDays =
      Number.isFinite(Number(windowDays)) && Number(windowDays) > 0
        ? Math.round(Number(windowDays))
        : canonicalWindowEnd
          ? Math.max(1, Math.round((endMs - startMs) / 86_400_000))
          : null;
    const corePayload = {
      engineId: String(engineId || 'ENG_01_AFLW_CONSENSUS_HAWKES_ML'),
      targetLabel: String(targetLabel || 'Forward Planetary Forecast').trim(),
      createdAt,
      targetWindowStart: new Date(startMs).toISOString(),
      ...(canonicalWindowEnd ? { targetWindowEnd: canonicalWindowEnd } : {}),
      ...(resolvedWindowDays ? { windowDays: resolvedWindowDays } : {}),
      ...(domainKind ? { domainKind: String(domainKind) } : {}),
      pMkt: clampProb(Number(pMkt)),
      deltaEta: Number.isFinite(Number(deltaEta)) ? Number(deltaEta) : 0.25,
      killCriterion: String(killCriterion || '').trim(),
    };
    const sha256 = await computeSha256Hex(corePayload);
    const baseRecord = {
      id: `scr-${Date.now()}-${sha256.slice(0, 8)}`,
      ...corePayload,
      sha256,
      outcome: 'PENDING',
      clvPct:
        telemetrySnapshot &&
        Number.isFinite(Number(telemetrySnapshot.lineAdjustedClv))
          ? Number(telemetrySnapshot.lineAdjustedClv)
          : null,
      gradedAt: null,
      telemetrySnapshot: telemetrySnapshot || {},
    };
    baseRecord.telemetrySnapshot = normalizeTelemetrySnapshot(baseRecord);
    scriptoriumRecords.unshift(baseRecord);
    scriptoriumRecords = scriptoriumRecords.slice(0, 500);
    refs.renderScriptorium?.();
    try {
      await persistScriptorium();
    } catch {
      /* retain in-memory record if IndexedDB write fails */
    }
    return baseRecord;
  };

  const gradeForecast = async (recordId, outcome, clvOrOpts = null) => {
    const rec = scriptoriumRecords.find((r) => r.id === recordId);
    if (!rec) return null;
    if (String(rec.outcome || 'PENDING').toUpperCase() !== 'PENDING') {
      return rec;
    }
    rec.outcome = String(outcome || 'PENDING').toUpperCase();
    rec.gradedAt = new Date().toISOString();
    const snap = normalizeTelemetrySnapshot(rec);
    let clvPct = null;
    if (clvOrOpts !== null && typeof clvOrOpts === 'object') {
      if (
        Number.isFinite(Number(clvOrOpts.closeOdds)) &&
        Number(clvOrOpts.closeOdds) > 1.01
      ) {
        snap.closeOdds = Number(clvOrOpts.closeOdds);
      }
      if (
        clvOrOpts.closeLine !== undefined &&
        clvOrOpts.closeLine !== null &&
        clvOrOpts.closeLine !== '' &&
        Number.isFinite(Number(clvOrOpts.closeLine))
      ) {
        snap.closeLine = Number(clvOrOpts.closeLine);
      }
      if (
        clvOrOpts.clvPct !== undefined &&
        clvOrOpts.clvPct !== null &&
        Number.isFinite(Number(clvOrOpts.clvPct))
      ) {
        clvPct = Number(clvOrOpts.clvPct);
      } else if (snap.closeOdds !== null) {
        const baseOpenOdds =
          snap.openOdds !== null && snap.openOdds > 1.01
            ? snap.openOdds
            : 1 / clampProb(Number(rec.pMkt ?? 0.5));
        const probEdge = (1 / snap.closeOdds - 1 / baseOpenOdds) * 100;
        const lineAdj =
          snap.openLine !== null && snap.closeLine !== null
            ? (snap.closeLine - snap.openLine) * 0.25
            : 0;
        clvPct = Math.round((probEdge + lineAdj) * 100) / 100;
      }
    } else if (clvOrOpts !== null && Number.isFinite(Number(clvOrOpts))) {
      clvPct = Number(clvOrOpts);
    }
    if (clvPct !== null) {
      rec.clvPct = clvPct;
      snap.lineAdjustedClv = clvPct;
    }
    snap.outcome = rec.outcome;
    rec.telemetrySnapshot = snap;
    refs.renderScriptorium?.();
    try {
      await persistScriptorium();
    } catch {
      /* retain in-memory graded state if IndexedDB write fails */
    }
    return rec;
  };

  const canVoidForecast = (rec, nowMs = Date.now()) =>
    canVoidForecastRecord(rec, nowMs);

  const voidForecast = async (recordId, nowMs = Date.now()) => {
    const rec = scriptoriumRecords.find((r) => r.id === recordId);
    if (!rec || !canVoidForecast(rec, nowMs)) return null;
    const wasQuietBaseline = isQuietBaselineEntry(rec);
    rec.outcome = 'VOID';
    rec.voidedAt = new Date(nowMs).toISOString();
    const snap = normalizeTelemetrySnapshot(rec);
    snap.outcome = 'VOID';
    rec.telemetrySnapshot = snap;
    refs.renderScriptorium?.();
    try {
      await persistScriptorium();
    } catch {
      /* retain in-memory voided state if IndexedDB write fails */
    }
    showOlivHudToast(
      doc,
      wasQuietBaseline
        ? 'QUIET (0.00) BASELINE CHECK VOIDED'
        : 'PENDING FORECAST VOIDED BEFORE WINDOW START',
      {
        durationMs: 2400,
        tone: 'cyan',
      },
    );
    return rec;
  };

  const buildScriptoriumExportPayload = () => ({
    schemaVersion: '3.0.1',
    schema: 'oliv.scriptorium.v301',
    exportedAt: new Date().toISOString(),
    ville: computeClientVilleEProcess(scriptoriumRecords),
    engineLeaderboard: computeMultiEngineLeaderboard(scriptoriumRecords),
    records: scriptoriumRecords.map((rec) => ({
      ...rec,
      telemetrySnapshot: normalizeTelemetrySnapshot(rec),
    })),
  });

  const shortRegimeState = (badge) => {
    const s = String(badge || 'MONITORING').toUpperCase();
    if (s === 'ANYTIME_VALID_PROMOTED') return 'PROMO';
    if (s === 'ELEVATED_POSITIVE_DRIFT') return 'DRIFT';
    if (s === 'DECAY_WARNING') return 'WARN';
    if (s === 'REGIME_DECAY_QUARANTINE') return 'QUAR';
    return 'MON';
  };

  const buildBreakableCodeNode = (codeText) => {
    const wrap = el(doc, 'div', { className: 'ocs-dhv-code' });
    const parts = String(codeText || '').split('_');
    for (let i = 0; i < parts.length; i += 1) {
      if (i > 0) {
        wrap.appendChild(doc.createTextNode('_'));
        wrap.appendChild(doc.createElement('wbr'));
      }
      wrap.appendChild(doc.createTextNode(parts[i]));
    }
    return wrap;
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
        'EXPERIMENTAL_OPT_IN',
      ].map((id) => el(doc, 'option', { value: id, textContent: id })),
    );

    const labelInput = el(doc, 'input', {
      id: 'oliv-scr-label',
      type: 'text',
      placeholder: 'Forecast description (e.g. ENG_01 Geelong ML)', // i18n-ignore: O.L.I.V. Chronos Studio input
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
      value: 'Auto-quarantine if Ville M_t ≤ 0.05',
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
    const diagBtn = el(doc, 'button', {
      id: 'oliv-scr-diagnostics-btn',
      type: 'button',
      className: 'ocs-btn ocs-btn-ghost',
      textContent: 'Diagnostics',
    });
    diagBtn.addEventListener('click', () => {
      void targetWindow.olivDiagnostics?.open?.();
    });
    const scrStatusMsg = el(doc, 'div', {
      id: 'oliv-scr-status',
      className: 'ocs-mono',
    });
    const villeBox = el(doc, 'div', {
      id: 'oliv-scr-ville-meter',
      className: 'ocs-item',
    });
    const leaderboardBox = el(doc, 'div', {
      id: 'oliv-scr-leaderboard',
      className: 'ocs-lb-table-wrap',
    });
    const ledgerList = el(doc, 'div', {
      id: 'oliv-scr-ledger',
      className: 'ocs-list',
    });

    const necroSearchInput = el(doc, 'input', {
      id: 'oliv-necro-search',
      type: 'text',
      role: 'searchbox',
      inputmode: 'search',
      placeholder: 'Filter Dormant Vault (e.g. MLB, Rule 54, SSB, Gann)...', // i18n-ignore: O.L.I.V. Chronos Studio search
      enterkeyhint: 'go',
    });
    const necroList = el(doc, 'div', {
      id: 'oliv-necro-list',
      className: 'ocs-list',
    });

    const renderNecropolis = () => {
      necroList.replaceChildren();
      const q = necroSearchInput.value.trim().toLowerCase();
      const rawItems =
        manifestData?.dormantVault || manifestData?.necropolis || [];
      const items = rawItems.filter((item) => {
        const humanTitle =
          item.title || DHV_FALLBACK_TITLES[item.id] || item.id;
        return (
          !q ||
          humanTitle.toLowerCase().includes(q) ||
          String(item.dhvCode || '')
            .toLowerCase()
            .includes(q) ||
          item.id.toLowerCase().includes(q) ||
          item.domain.toLowerCase().includes(q) ||
          item.summary.toLowerCase().includes(q) ||
          String(item.candidateCofactor || '')
            .toLowerCase()
            .includes(q)
        );
      });
      for (const item of items) {
        const statusText = String(
          item.status || 'DORMANT_STANDALONE · AWAITING_COFACTORS',
        );
        const statusBadgeCls = statusText.includes('SUBSUMED')
          ? 'ocs-badge ocs-badge-cyan'
          : 'ocs-badge ocs-badge-exp';
        const humanTitle =
          item.title || DHV_FALLBACK_TITLES[item.id] || item.id;
        necroList.appendChild(
          el(
            doc,
            'div',
            { className: 'ocs-item', dataset: { dhvId: item.id } },
            [
              el(doc, 'div', { className: 'ocs-row' }, [
                el(doc, 'strong', {
                  className: 'ocs-dhv-title',
                  textContent: humanTitle,
                }),
                el(doc, 'span', {
                  className: statusBadgeCls,
                  textContent: statusText,
                }),
              ]),
              buildBreakableCodeNode(item.id),
              el(doc, 'div', {
                className: 'ocs-mono',
                textContent: `${item.summary} (${item.evidence})`,
              }),
              item.candidateCofactor
                ? el(doc, 'div', {
                    className: 'ocs-cofactor',
                    textContent: `Co-Factor Re-Test: ${item.candidateCofactor}`,
                  })
                : null,
            ],
          ),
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
          textContent: `W=${ville.wins} · L=${ville.losses} · PUSH=${ville.pushes} (ΔlogM=0) · Pending=${ville.pending}${ville.voided ? ` · Void=${ville.voided}` : ''} · Promotion >= 20.0 (α<=0.05) · Wald Decay <= 0.05`,
        }),
      );

      // Compact 9-row responsive Multi-Engine Diagnostic Leaderboard table
      const lbRows = computeMultiEngineLeaderboard(scriptoriumRecords);
      const tbody = el(doc, 'tbody');
      for (const row of lbRows) {
        const wlp = `${row.wins}-${row.losses}-${row.pushes}`;
        const clvStr =
          row.meanClvPct !== null ? `${row.meanClvPct.toFixed(1)}%` : '—';
        const mStr = Number.isFinite(row.villeM)
          ? row.villeM.toFixed(2)
          : '1.00';
        tbody.appendChild(
          el(
            doc,
            'tr',
            {
              className: 'ocs-lb-row ocs-lb-card',
              dataset: {
                lbEngine: row.engineId,
                pendingCount: String(row.pendingN),
                hasPending: String(row.pendingN > 0),
              },
            },
            [
              el(doc, 'td', {
                title: row.engineId,
                textContent: row.shortCode,
              }),
              el(doc, 'td', {
                dataset: { lbPending: row.engineId },
                textContent: String(row.pendingN),
              }),
              el(doc, 'td', { textContent: wlp }),
              el(doc, 'td', { textContent: clvStr }),
              el(doc, 'td', { textContent: mStr }),
              el(doc, 'td', {}, [
                el(doc, 'span', {
                  className: 'ocs-lb-state-pill',
                  title: row.regimeBadge,
                  dataset: { state: row.regimeBadge },
                  textContent: shortRegimeState(row.regimeBadge),
                }),
              ]),
            ],
          ),
        );
      }
      const table = el(doc, 'table', { className: 'ocs-lb-table' }, [
        el(doc, 'thead', {}, [
          el(doc, 'tr', {}, [
            el(doc, 'th', { style: 'width:20%;', textContent: 'Engine' }),
            el(doc, 'th', { style: 'width:12%;', textContent: 'Pend' }),
            el(doc, 'th', { style: 'width:18%;', textContent: 'W-L-P' }),
            el(doc, 'th', { style: 'width:16%;', textContent: 'CLV%' }),
            el(doc, 'th', { style: 'width:16%;', textContent: 'M_t' }),
            el(doc, 'th', { style: 'width:18%;', textContent: 'State' }),
          ]),
        ]),
        tbody,
      ]);
      leaderboardBox.replaceChildren(table);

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

      const nowMs = Date.now();
      for (const rec of scriptoriumRecords.slice(0, 40)) {
        const snap = normalizeTelemetrySnapshot(rec);
        const recStatus = String(rec.outcome || 'PENDING').toUpperCase();
        const isLockedStatus = recStatus !== 'PENDING';
        const domainKind = String(
          rec.domainKind || snap.domainKind || '',
        ).toUpperCase();
        const engIdUpper = String(rec.engineId || '').toUpperCase();
        const isSportsCard =
          /^ENG_0[1-6]\b/.test(engIdUpper) &&
          domainKind !== 'H3_CONVERGENCE' &&
          domainKind !== 'OBJECTIVE_EVENT';

        const closeOddsIn = isSportsCard
          ? el(doc, 'input', {
              type: 'number',
              step: '0.01',
              className: 'ocs-grade-input',
              placeholder: 'Close Odds', // i18n-ignore: O.L.I.V. Chronos Studio grading input
              value: snap.closeOdds !== null ? String(snap.closeOdds) : '',
              disabled: isLockedStatus,
              dataset: { closeOddsFor: rec.id },
            })
          : null;
        const closeLineIn = isSportsCard
          ? el(doc, 'input', {
              type: 'number',
              step: '0.5',
              className: 'ocs-grade-input',
              placeholder: 'Close Line', // i18n-ignore: O.L.I.V. Chronos Studio grading input
              value: snap.closeLine !== null ? String(snap.closeLine) : '',
              disabled: isLockedStatus,
              dataset: { closeLineFor: rec.id },
            })
          : null;
        const collectGradeOpts = () => ({
          closeOdds:
            closeOddsIn && closeOddsIn.value.trim()
              ? Number(closeOddsIn.value)
              : null,
          closeLine:
            closeLineIn && closeLineIn.value.trim()
              ? Number(closeLineIn.value)
              : null,
        });
        const lockedBtnStyle = isLockedStatus
          ? 'opacity:0.42;pointer-events:none;'
          : null;
        const hitBtn = el(doc, 'button', {
          type: 'button',
          className: 'ocs-btn',
          disabled: isLockedStatus,
          ...(lockedBtnStyle ? { style: lockedBtnStyle } : {}),
          dataset: { gradeId: rec.id, gradeOutcome: 'HIT' },
          textContent: 'HIT',
        });
        const missBtn = el(doc, 'button', {
          type: 'button',
          className: 'ocs-btn ocs-btn-danger',
          disabled: isLockedStatus,
          ...(lockedBtnStyle ? { style: lockedBtnStyle } : {}),
          dataset: { gradeId: rec.id, gradeOutcome: 'MISS' },
          textContent: 'MISS',
        });
        const pushBtn = el(doc, 'button', {
          type: 'button',
          className: 'ocs-btn ocs-btn-ghost',
          disabled: isLockedStatus,
          ...(lockedBtnStyle ? { style: lockedBtnStyle } : {}),
          dataset: { gradeId: rec.id, gradeOutcome: 'PUSH' },
          textContent: 'PUSH',
        });
        const voidAllowed = !isLockedStatus && canVoidForecast(rec, nowMs);
        const voidBtn = el(doc, 'button', {
          type: 'button',
          className: 'ocs-btn ocs-btn-ghost',
          disabled: !voidAllowed,
          ...(!voidAllowed
            ? { style: 'opacity:0.42;pointer-events:none;' }
            : {}),
          // i18n-ignore: O.L.I.V. Scriptorium void guard tooltip
          title: voidAllowed
            ? 'Void pending prediction before targetWindowStart'
            : 'Permanently locked once target window starts or forecast is graded',
          dataset: { voidId: rec.id, voidAllowed: String(voidAllowed) },
          textContent: 'Void Pending',
        });
        hitBtn.addEventListener('click', () => {
          if (isLockedStatus) return;
          void gradeForecast(rec.id, 'HIT', collectGradeOpts());
        });
        missBtn.addEventListener('click', () => {
          if (isLockedStatus) return;
          void gradeForecast(rec.id, 'MISS', collectGradeOpts());
        });
        pushBtn.addEventListener('click', () => {
          if (isLockedStatus) return;
          void gradeForecast(rec.id, 'PUSH', collectGradeOpts());
        });
        voidBtn.addEventListener('click', () => {
          if (!isLockedStatus && canVoidForecast(rec, Date.now())) {
            void voidForecast(rec.id);
          }
        });

        const clvNote =
          snap.lineAdjustedClv !== null
            ? ` · CLV=${snap.lineAdjustedClv}%`
            : '';
        const winEnd = rec.targetWindowEnd || snap.targetWindowEnd || null;
        const winDays = rec.windowDays || snap.windowDays || null;
        const windowDisplay = winEnd
          ? `Created ${rec.createdAt} < ${rec.targetWindowStart} → ${winEnd}${winDays ? ` (${winDays}d)` : ''}`
          : `Created ${rec.createdAt} < Window ${rec.targetWindowStart}`;

        ledgerList.appendChild(
          el(
            doc,
            'div',
            {
              className: 'ocs-item',
              dataset: {
                recordId: rec.id,
                recordStatus: recStatus,
                sportsCard: String(isSportsCard),
              },
            },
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
                textContent: `SHA-256: ${rec.sha256} · pMkt=${rec.pMkt}${clvNote} · ${windowDisplay}`,
              }),
              el(
                doc,
                'div',
                { className: 'ocs-row' },
                [
                  closeOddsIn,
                  closeLineIn,
                  hitBtn,
                  missBtn,
                  pushBtn,
                  voidBtn,
                ].filter(Boolean),
              ),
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
        scrStatusMsg.textContent = `Sealed SHA-256 ${rec.sha256.slice(0, 16)}… in olivVault`; // i18n-ignore: O.L.I.V. Scriptorium status
      } catch (err) {
        scrStatusMsg.textContent = `Blocked: ${err.message}`; // i18n-ignore: O.L.I.V. Scriptorium status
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
        // i18n-ignore: O.L.I.V. Scriptorium sync status
        scrStatusMsg.textContent = res.synced
          ? `Synced ${res.savedCount} entries to Upstash Redis` // i18n-ignore: O.L.I.V. Scriptorium sync status
          : `Local-only vault active (${res.mode})`; // i18n-ignore: O.L.I.V. Scriptorium sync status
      } catch (err) {
        scrStatusMsg.textContent = `Sync notice: ${err.message}`; // i18n-ignore: O.L.I.V. Scriptorium sync status
      }
    });

    exportScrBtn.addEventListener('click', () => {
      const payload = JSON.stringify(buildScriptoriumExportPayload(), null, 2);
      if (typeof Blob !== 'undefined' && targetWindow.URL?.createObjectURL) {
        const url = targetWindow.URL.createObjectURL(
          new Blob([payload], { type: 'application/json' }),
        );
        const a = el(doc, 'a', {
          href: url,
          download: 'oliv-scriptorium-ledger-v301.json',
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
              'Scriptorium — WebCrypto SHA-256 Forward Ledger & Leaderboard',
          }),
          el(doc, 'p', {
            className: 'ocs-helper',
            textContent:
              'Lock predictions before event start with WebCrypto SHA-256. Ville e-Process M_t promotes proven edge at >= 20.0 and quarantines decay at <= 0.05.',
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
            diagBtn,
          ]),
          scrStatusMsg,
          villeBox,
          el(doc, 'h3', {
            textContent:
              'Multi-Engine Diagnostic Leaderboard (ENG_01..ENG_08 + .oph)',
          }),
          leaderboardBox,
          ledgerList,
        ]),
        el(doc, 'div', { className: 'ocs-card' }, [
          el(doc, 'h3', {
            id: 'oliv-dormant-vault-heading',
            textContent: 'DORMANT HYPOTHESIS VAULT — AWAITING CO-FACTORS',
          }),
          el(doc, 'p', {
            className: 'ocs-helper',
            textContent:
              'Protocols that showed zero standalone lift remain gated from live VERIFIED_CORE alerts until Phase 3B/4 physical co-factors (telluric, barometric, H3 phase) are re-tested in backtest.',
          }),
          necroSearchInput,
          necroList,
        ]),
      ]),
    );
    refs.renderScriptorium = renderScriptorium;
    refs.renderNecropolis = renderNecropolis;
  };

  /* ── FLOATING 3D CSEP-532 TECTONIC STRESS DOSSIER CARD (BOOT-HIDDEN) ── */
  let activeDossierState = null;

  const ensureStressDossierDom = () => {
    ensureStyle();
    let card = doc.getElementById(DOSSIER_ID);
    if (card) return card;
    card = el(doc, 'aside', {
      id: DOSSIER_ID,
      role: 'dialog',
      'aria-label': 'Tectonic Stress Dossier Card',
      hidden: true,
    });
    doc.body.appendChild(card);
    return card;
  };

  const closeStressDossier = () => {
    activeDossierState = null;
    const card = doc.getElementById(DOSSIER_ID);
    if (card) card.hidden = true;
  };

  const renderStressDossier = (state) => {
    if (!state?.cell || !doc.body) return false;
    const card = ensureStressDossierDom();
    const cell = state.cell;
    const region = state.region || null;
    const regionCells = Array.isArray(region?.cells) ? region.cells : [];
    const tier = String(cell.tier || 'WATCH');
    const riGain = Number.isFinite(Number(cell.riGain))
      ? Number(cell.riGain)
      : TIER_RI_GAIN_MAP[tier] || 1.66;
    const bVal = Number(cell.bValue ?? cell.bShort ?? 0);
    const etasVal = Number(
      cell.etasScore ?? cell.etasIntensity ?? cell.etasLog ?? 0,
    );
    const bStr = Number.isFinite(bVal) ? bVal.toFixed(3) : '0.000';
    const etasStr = Number.isFinite(etasVal) ? etasVal.toFixed(3) : '0.000';
    const inf = cell.infra && typeof cell.infra === 'object' ? cell.infra : {};
    const zoneLabel = inf.zoneLabel || 'Cell + Coastal Zone';
    const regionName =
      cell.regionName || region?.regionName || 'Active Tectonic Arc';
    const latStr = Number.isFinite(cell.lat) ? cell.lat.toFixed(2) : '0.00';
    const lonStr = Number.isFinite(cell.lon) ? cell.lon.toFixed(2) : '0.00';
    const tierBadgeText = `${tier} · ${riGain.toFixed(2)}x RI Gain`;

    const closeBtn = el(doc, 'button', {
      id: 'oliv-dossier-close',
      type: 'button',
      className: 'osd-close',
      'aria-label': 'Close Tectonic Stress Dossier',
      textContent: '×',
    });
    closeBtn.addEventListener('click', () => closeStressDossier());

    const zoomBtn = el(doc, 'button', {
      id: 'oliv-dossier-zoom',
      type: 'button',
      className: 'ocs-btn',
      textContent: 'Zoom to Cell',
    });
    zoomBtn.addEventListener('click', () => {
      getRenderBridge()?.flyToDegrees?.({
        lon: cell.lon,
        lat: cell.lat,
        height: 950_000,
        headingDeg: 0,
        pitchDeg: -72,
        duration: 1.15,
      });
    });

    const lockBtn = el(doc, 'button', {
      id: 'oliv-dossier-lock',
      type: 'button',
      className: 'ocs-btn ocs-btn-gold',
      textContent: 'Lock to Scriptorium (SHA-256)',
    });
    lockBtn.addEventListener('click', async () => {
      const targetWindowStart = deriveFutureWindowIso(null, 72);
      const rec = await registerForecast({
        engineId: 'ENG_07_CSEP532_SEISMIC_ETAS_BDROP_LAIC',
        targetLabel: `${regionName} · Cell #${cell.cellKey} (${tier})`,
        targetWindowStart,
        pMkt:
          tier === 'CRITICAL_LAIC' ? 0.18 : tier === 'WARNING' ? 0.12 : 0.08,
        deltaEta: 0.45,
        killCriterion: `M>=5.5 inside 5°x5° Cell #${cell.cellKey} (${regionName}) within 72h · b(t)=${bStr}, ETAS=${etasStr}`,
        telemetrySnapshot: {
          bValue: Number.isFinite(bVal) ? bVal : null,
          etasScore: Number.isFinite(etasVal) ? etasVal : null,
          infraCounts: {
            cables: Number(inf.cables) || 0,
            dams: Number(inf.dams) || 0,
            datacenters: Number(inf.datacenters) || 0,
            military: Number(inf.military) || 0,
          },
          hurst126d: macroData?.macroDca?.hurst126?.h ?? null,
        },
      });
      showOlivHudToast(
        doc,
        `LOCKED #${cell.cellKey} TO SCRIPTORIUM (${rec.sha256.slice(0, 10)}…)`,
        { durationMs: 2800, tone: 'gold' },
      );
      lockBtn.textContent = 'Locked to Scriptorium'; // i18n-ignore: O.L.I.V. stress dossier locked state
    });

    const openTab3Btn = el(doc, 'button', {
      id: 'oliv-dossier-open-tab3',
      type: 'button',
      className: 'ocs-btn ocs-btn-ghost',
      textContent: 'Open in Tab 3',
    });
    openTab3Btn.addEventListener('click', () => {
      closeStressDossier();
      void open('radar');
    });

    const hideOverlayBtn = el(doc, 'button', {
      id: 'oliv-dossier-hide-overlay',
      type: 'button',
      className: 'ocs-btn ocs-btn-danger',
      textContent: 'Hide 3D Overlay',
    });
    hideOverlayBtn.addEventListener('click', () => {
      getRenderBridge()?.clearChronosOverlays?.();
      closeStressDossier();
      showOlivHudToast(doc, 'CSEP-532 3D OVERLAY HIDDEN', {
        durationMs: 2400,
        tone: 'cyan',
      });
    });

    let pillsNode = null;
    if (regionCells.length >= 2) {
      const pillsWrap = el(doc, 'div', {
        id: 'oliv-dossier-cell-pills',
        className: 'osd-pills',
      });
      for (const rc of regionCells) {
        const pill = el(doc, 'button', {
          type: 'button',
          className: 'osd-cell-pill',
          dataset: {
            dossierCell: rc.cellKey,
            selected: String(String(rc.cellKey) === String(cell.cellKey)),
          },
          textContent: `#${rc.cellKey}`,
        });
        pill.addEventListener('click', () => {
          activeDossierState = { ...state, cell: rc };
          renderStressDossier(activeDossierState);
        });
        pillsWrap.appendChild(pill);
      }
      pillsNode = el(doc, 'div', {}, [
        el(doc, 'div', {
          className: 'osd-metric-label',
          style: 'margin-bottom:4px;',
          textContent: `Regional Cluster (${regionCells.length} active cells · tap cell to inspect)`,
        }),
        pillsWrap,
      ]);
    }

    card.dataset.cellKey = String(cell.cellKey || '');
    card.dataset.tier = tier;
    card.replaceChildren(
      el(doc, 'div', { className: 'osd-head' }, [
        el(doc, 'div', {}, [
          el(doc, 'div', {
            className: 'osd-kicker',
            textContent: `ENG_07 CSEP-532 · CELL #${cell.cellKey} (${latStr}°, ${lonStr}°)`,
          }),
          el(doc, 'h3', {
            id: 'oliv-dossier-region-title',
            className: 'osd-title',
            textContent: regionName,
          }),
        ]),
        closeBtn,
      ]),
      el(doc, 'div', { className: 'ocs-row' }, [
        el(doc, 'span', {
          id: 'oliv-dossier-tier-badge',
          className: badgeClass(tier),
          textContent: tierBadgeText,
        }),
      ]),
      pillsNode,
      el(doc, 'div', { className: 'osd-metrics' }, [
        el(doc, 'div', { className: 'osd-metric-box' }, [
          el(doc, 'div', {
            className: 'osd-metric-label',
            textContent: 'Gutenberg-Richter b(t)',
          }),
          el(doc, 'div', {
            id: 'oliv-dossier-bval',
            className: 'osd-metric-val',
            textContent: bStr,
          }),
        ]),
        el(doc, 'div', { className: 'osd-metric-box' }, [
          el(doc, 'div', {
            className: 'osd-metric-label',
            textContent: 'Ogata ETAS Intensity',
          }),
          el(doc, 'div', {
            id: 'oliv-dossier-etas',
            className: 'osd-metric-val',
            textContent: etasStr,
          }),
        ]),
      ]),
      el(doc, 'div', {
        id: 'oliv-dossier-infra',
        className: 'osd-infra',
        textContent: `${zoneLabel}: ${Number(inf.cables) || 0} submarine cables · ${Number(inf.dams) || 0} dams · ${Number(inf.datacenters) || 0} data centers · ${Number(inf.military) || 0} military sites`,
      }),
      el(doc, 'div', { className: 'osd-actions' }, [
        zoomBtn,
        lockBtn,
        openTab3Btn,
        hideOverlayBtn,
      ]),
    );
    card.hidden = false;
    return true;
  };

  const openStressDossier = (payload) => {
    if (disposed || !payload) return false;
    const cell = payload.cell || payload.region?.cells?.[0] || null;
    if (!cell) return false;
    activeDossierState = {
      kind: payload.kind || (payload.region ? 'region' : 'cell'),
      cell,
      region: payload.region || null,
    };
    return renderStressDossier(activeDossierState);
  };

  const onChronosCellPicked = (ev) => {
    if (ev?.detail) {
      openStressDossier(ev.detail);
    }
  };
  targetWindow.addEventListener?.(
    'oliv:chronos-cell-picked',
    onChronosCellPicked,
  );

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
    if (ev.key === 'Escape') {
      if (isOpen) {
        ev.preventDefault();
        close();
      } else if (activeDossierState) {
        ev.preventDefault();
        closeStressDossier();
      }
    }
  };
  targetWindow.addEventListener?.('keydown', onKeyDown);

  const closeAllCompetingModals = () => {
    try {
      closeStressDossier();
    } catch {
      /* non-fatal */
    }
    try {
      targetWindow.olivPinsManager?.close?.();
      targetWindow.olivPinsManager?.closePopover?.();
    } catch {
      /* non-fatal */
    }
    try {
      targetWindow.olivOmniProbe?.close?.();
    } catch {
      /* non-fatal */
    }
    try {
      targetWindow.olivPlacePin?.closeCoordModal?.();
      targetWindow.olivPlacePin?.hideLongPressPill?.();
      targetWindow.olivPlacePin?.exitReticleMode?.();
    } catch {
      /* non-fatal */
    }
    try {
      targetWindow.olivMultiHit?.closePopover?.();
    } catch {
      /* non-fatal */
    }
    try {
      targetWindow.__olivCloseCompetingDrawers?.(ROOT_ID);
    } catch {
      /* non-fatal */
    }
    try {
      targetWindow.olivH3Vault?.closeDossier?.();
      targetWindow.olivH3Vault?.closeDrawer?.();
      targetWindow.olivSimulacrumScrubber?.close?.();
      targetWindow.olivAnomalyHunter?.close?.();
      targetWindow.olivStoryStudio?.close?.();
      targetWindow.olivOntologyGraph?.close?.();
      targetWindow.olivQuickGuide?.close?.();
    } catch {
      /* non-fatal */
    }
    const modalIdsToHide = [
      'oliv-pins-manager-drawer',
      'oliv-waypoint-popover',
      'oliv-omni-probe-drawer',
      'oliv-pin-coord-modal',
      'oliv-pin-longpress-pill',
      'oliv-pin-longpress-target',
      'oliv-multihit-popover',
      'oliv-h3-dossier-card',
      'oliv-h3-vault-drawer',
      'oliv-simulacrum-scrubber',
      'oliv-anomaly-hunter-drawer',
      'oliv-story-studio-drawer',
      'oliv-ontology-drawer',
      'oliv-quick-guide-modal',
      'oliv-crest-menu',
    ];
    for (const mid of modalIdsToHide) {
      const node = doc.getElementById(mid);
      if (node) node.hidden = true;
    }
  };

  let lastPinnedCoordinates = null;
  let pinLoadSeq = 0;

  const openWithCoordinates = async (payload = {}) => {
    const seq = ++pinLoadSeq;
    const rawLat = Number(payload?.lat ?? payload?.latitude);
    const rawLon = Number(payload?.lon ?? payload?.longitude);
    const hasCoords = Number.isFinite(rawLat) && Number.isFinite(rawLon);

    // 1. Deterministically dismiss every competing modal / popover / drawer FIRST
    closeAllCompetingModals();

    let target = null;
    if (hasCoords) {
      const cleanLat = Math.round(rawLat * 1e6) / 1e6;
      const cleanLon = Math.round(rawLon * 1e6) / 1e6;
      const h3Pair = resolveH3Pair(cleanLat, cleanLon);
      const cleanLabel =
        String(
          payload?.label || payload?.name || payload?.title || '',
        ).trim() || `Pin ${cleanLat.toFixed(4)}, ${cleanLon.toFixed(4)}`;
      const probe =
        payload?.probePayload && typeof payload.probePayload === 'object'
          ? payload.probePayload
          : null;
      const rawEventDate = String(
        payload?.eventDate ||
          payload?.eventDateIso ||
          payload?.displayDate ||
          (typeof payload?.createdAt === 'string'
            ? payload.createdAt.slice(0, 10)
            : ''),
      ).trim();

      target = {
        lat: cleanLat,
        lon: cleanLon,
        label: cleanLabel,
        h3Res4: h3Pair.res4,
        h3Res7: h3Pair.res7,
        eventDate: /^\d{4}-\d{2}-\d{2}$/.test(rawEventDate)
          ? rawEventDate
          : new Date().toISOString().slice(0, 10),
        source: String(payload?.source || 'geodetic_pin'),
        nearestArchiveNode:
          payload?.archiveNode || payload?.nearestArchiveNode || null,
        nearestInfraAsset:
          payload?.nearestInfraAsset ||
          probe?.infrastructure?.nearestAsset ||
          null,
        nearestCsepCell:
          payload?.nearestCsepCell || probe?.tectonic?.nearestCell || null,
        receivedAt: new Date().toISOString(),
      };
      lastPinnedCoordinates = target;
    }

    // 2. Ensure DOM & render ACTIVE GEODETIC PIN TARGET synchronously BEFORE
    //    any async manifest/vault hydration so cold-open clicks show it at 0 ms.
    const root = ensureRootDom();
    isOpen = true;
    root.hidden = false;
    doc.body?.classList?.add('oliv-mobile-chronos-open');
    switchTab('ophis');
    if (target) {
      refs.renderGeodeticPinTarget?.(target);
    }
    if (refs.body) refs.body.scrollTop = 0;
    if (refs.root) refs.root.scrollTop = 0;

    // 3. Hydrate persisted vault & manifest asynchronously, re-asserting Tab 1 + top scroll
    await open('ophis');
    switchTab('ophis');
    if (target) {
      refs.renderGeodeticPinTarget?.({
        ...target,
        populateContainerName: false,
      });
    }
    if (refs.body) refs.body.scrollTop = 0;
    if (refs.root) refs.root.scrollTop = 0;

    if (target) {
      const toastHasCoords =
        /[-+]?\d{1,2}\.\d{2,}\s*,\s*[-+]?\d{1,3}\.\d{2,}/.test(
          String(target.label || ''),
        );
      showOlivHudToast(
        doc,
        toastHasCoords
          ? `CHRONOS TARGET: ${target.label}`
          : `CHRONOS TARGET: ${target.label} (${target.lat.toFixed(4)}, ${target.lon.toFixed(4)})`,
        { durationMs: 2600, tone: 'gold' },
      );

      // 3. Hydrate nearest H3 Archive catalog node + Omni-Probe infra/CSEP asynchronously
      const hydrateTasks = [];
      if (!target.nearestArchiveNode) {
        hydrateTasks.push(
          fetchChronosJson(
            targetWindow,
            `/api/oliv/archives/nearest?lat=${encodeURIComponent(String(target.lat))}&lon=${encodeURIComponent(String(target.lon))}`,
          )
            .then((res) => {
              if (seq !== pinLoadSeq || !res?.ok) return;
              if (res.nearestArchiveNode) {
                target = {
                  ...target,
                  nearestArchiveNode: res.nearestArchiveNode,
                  populateContainerName: false,
                };
                lastPinnedCoordinates = target;
                refs.renderGeodeticPinTarget?.(target);
              }
            })
            .catch(() => {
              /* offline graceful fallback */
            }),
        );
      }
      if (!target.nearestInfraAsset || !target.nearestCsepCell) {
        hydrateTasks.push(
          fetchChronosJson(
            targetWindow,
            `/api/oliv/omni-probe?lat=${encodeURIComponent(String(target.lat))}&lon=${encodeURIComponent(String(target.lon))}`,
          )
            .then((res) => {
              if (seq !== pinLoadSeq || !res) return;
              target = {
                ...target,
                nearestInfraAsset:
                  target.nearestInfraAsset ||
                  res.infrastructure?.nearestAsset ||
                  null,
                nearestCsepCell:
                  target.nearestCsepCell || res.tectonic?.nearestCell || null,
                populateContainerName: false,
              };
              lastPinnedCoordinates = target;
              refs.renderGeodeticPinTarget?.(target);
            })
            .catch(() => {
              /* offline graceful fallback */
            }),
        );
      }
      if (hydrateTasks.length > 0) {
        await Promise.allSettled(hydrateTasks);
      }
    }
    return lastPinnedCoordinates;
  };

  const onChronosLoadPin = (ev) => {
    const detail = ev?.detail;
    if (detail && typeof detail === 'object') {
      void openWithCoordinates(detail);
    }
  };
  targetWindow.addEventListener?.('oliv:chronos-load-pin', onChronosLoadPin);

  const controller = {
    open,
    openWithCoordinates,
    openChronosWithPin: openWithCoordinates,
    getLastPinnedCoordinates: () =>
      lastPinnedCoordinates ? { ...lastPinnedCoordinates } : null,
    getActiveGeodeticMeta: () => refs.getActiveGeodeticMeta?.() || null,
    close,
    toggle,
    switchTab,
    isOpen: () => isOpen,
    getActiveTab: () => activeTab,
    refreshManifest,
    flyToStressCell,
    openStressDossier,
    closeStressDossier,
    registerForecast,
    gradeForecast,
    voidForecast,
    canVoidForecast,
    buildScriptoriumExportPayload,
    getMultiEngineLeaderboard: () =>
      computeMultiEngineLeaderboard(scriptoriumRecords),
    getVilleSummary: () => computeClientVilleEProcess(scriptoriumRecords),
    getLastSportsScan: () => lastSportsScan,
    getScriptoriumRecords: () => [...scriptoriumRecords],
    runTab1Preset: async (presetId) => {
      await open('ophis');
      return refs.applyTab1Preset?.(presetId) || null;
    },
    disconnect() {
      if (disposed) return;
      disposed = true;
      close();
      closeStressDossier();
      targetWindow.removeEventListener?.('keydown', onKeyDown);
      targetWindow.removeEventListener?.(
        'oliv:chronos-cell-picked',
        onChronosCellPicked,
      );
      targetWindow.removeEventListener?.(
        'oliv:chronos-load-pin',
        onChronosLoadPin,
      );
      doc.getElementById(DOSSIER_ID)?.remove?.();
      doc.getElementById(ROOT_ID)?.remove?.();
      doc.getElementById(STYLE_ID)?.remove?.();
      delete targetWindow[STUDIO_SYMBOL];
      if (targetWindow.olivChronosStudio === controller) {
        delete targetWindow.olivChronosStudio;
      }
      if (targetWindow.__olivOpenChronosWithPin === openWithCoordinates) {
        delete targetWindow.__olivOpenChronosWithPin;
      }
    },
  };

  targetWindow[STUDIO_SYMBOL] = controller;
  targetWindow.olivChronosStudio = controller;
  targetWindow.__olivOpenChronosWithPin = openWithCoordinates;
  return controller;
}
