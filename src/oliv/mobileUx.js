/**
 * Isolated O.L.I.V. Mobile UX, Chat/Keyboard Viewport, 4-Tab Drawer, and
 * High-Altitude 3D Globe Label Decluttering Engine.
 *
 * Strictly scoped to mobile viewports (`< 768px`) via `@media (max-width: 767.98px)`
 * and runtime viewport guards so Desktop viewports (`>= 768px`) remain 100%
 * unchanged. Pure browser ESM with zero Node builtins or `server/` imports.
 */

import { createOlivIconSpan, createOlivNode } from './domKit.mjs';
import {
  formatExpandedSaSuffix,
  formatSingleClockTime,
  resolveAdelaideTime,
} from './timeUtils.mjs';

export const MOBILE_VIEWPORT_BREAKPOINT = 768;
export const MOBILE_MEDIA_QUERY = '(max-width: 767.98px)';
export const MOBILE_ALTITUDE_DECLUTTER_M = 4_500_000;
export const MOBILE_DECLUTTERED_LANES = Object.freeze([
  'ambient-label',
  'ambient-track',
  'ambient-card',
  'thumbnail',
]);

const MOBILE_UX_SYMBOL = Symbol.for('oliv.mobileUxInstalled');
const SW_REGISTERED_SYMBOL = Symbol.for('oliv.serviceWorkerRegistered');
const CLOCK_TZ_PREF_ID = 'clock_tz_mode';
const CLOCK_TZ_STORAGE_KEY = 'oliv.clockTzMode';
const DECLUTTERED_LANE_SET = new Set(MOBILE_DECLUTTERED_LANES);
const OMNIBAR_PLACE_WAIT_MS = 380;
const OMNIBAR_POLL_MS = 50;

/**
 * Determine whether the current viewport is a mobile phone/narrow viewport
 * (`< 768px`). Desktop (`>= 768px`, including desktop touchscreens) returns false.
 */
export function isMobileViewport(targetWindow = globalThis) {
  if (!targetWindow) return false;
  if (typeof targetWindow.matchMedia === 'function') {
    const query = targetWindow.matchMedia(MOBILE_MEDIA_QUERY);
    if (query && typeof query.matches === 'boolean') {
      return query.matches;
    }
  }
  const width = Number(targetWindow.innerWidth);
  return (
    Number.isFinite(width) && width > 0 && width < MOBILE_VIEWPORT_BREAKPOINT
  );
}

/**
 * Decide whether an ambient 3D globe label / callout / storm banner should be
 * hidden on mobile at high orbital altitude (`> 4,500 km`).
 *
 * Always preserves:
 *  - Desktop viewports (`!isMobile`)
 *  - Selected or tracked entities (`isSelected || isTracked`)
 *  - Low/regional altitudes (`altitudeMeters <= 4_500_000`)
 *  - Surface markers, detection blips, selected, and tracked overlay lanes
 */
export function shouldDeclutterMobileLabel({
  isMobile = false,
  altitudeMeters = 0,
  lane = 'ambient-label',
  isSelected = false,
  isTracked = false,
} = {}) {
  if (!isMobile) return false;
  if (isSelected || isTracked) return false;
  if (
    !Number.isFinite(altitudeMeters) ||
    altitudeMeters <= MOBILE_ALTITUDE_DECLUTTER_M
  ) {
    return false;
  }
  if (lane && !DECLUTTERED_LANE_SET.has(lane)) {
    return false;
  }
  return true;
}

/**
 * Register the minimal network-only pass-through service worker at `/oliv/sw.js`
 * with root scope `/` so Android Chrome recognizes O.L.I.V. as an installable
 * standalone PWA behind `cloudAuthGate.mjs`.
 */
export function registerOlivServiceWorker(targetWindow = globalThis) {
  if (!targetWindow || targetWindow[SW_REGISTERED_SYMBOL]) return null;
  const sw = targetWindow.navigator?.serviceWorker;
  if (!sw || typeof sw.register !== 'function') return null;

  const protocol = String(targetWindow.location?.protocol || '');
  const host = String(targetWindow.location?.hostname || '');
  const secureOrigin =
    protocol === 'https:' ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1';
  if (!secureOrigin) return null;

  targetWindow[SW_REGISTERED_SYMBOL] = true;
  const doRegister = () =>
    sw.register('/sw.js', { scope: '/' }).catch(() => null);

  if (targetWindow.document?.readyState === 'complete') {
    return doRegister();
  }
  targetWindow.addEventListener?.('load', () => void doRegister(), {
    once: true,
  });
  return null;
}

const MOBILE_UX_STYLES = `
/* ── O.L.I.V. Cloud Run Read-Only POWER UP Guard & Modal Layering (all viewports) ── */
#key-setup {
  z-index: 1350 !important;
}

body[data-oliv-cloudrun='true'] #key-setup .key-setup-apply {
  display: none !important;
}

/* ── O.L.I.V. Single-Slot Non-Overlapping HUD Status Toast (eliminates SplitFlap dual-glyph overlap) ── */
#global-loading-status .gev-flap-cells {
  display: none !important;
}

#global-loading-status .gev-flap-host.gev-flap-active > .gev-flap-text {
  position: static !important;
  width: auto !important;
  height: auto !important;
  margin: 0 !important;
  clip: auto !important;
  clip-path: none !important;
  overflow: visible !important;
  white-space: nowrap !important;
}

#global-loading-status .gev-flap-host.gev-flap-sizing {
  width: auto !important;
  transition: none !important;
}

body[data-oliv-toast-active='true'] #global-loading-status {
  opacity: 0 !important;
  visibility: hidden !important;
  pointer-events: none !important;
}

/* ── O.L.I.V. Expanded Timeline Header South Australia Inline Suffix ── */
#world-timeline time.world-timeline-time {
  white-space: nowrap;
}

#world-timeline time.world-timeline-time .oliv-tl-sa-inline {
  color: var(--oliv-gold, #D4AF37);
  font-weight: 600;
  letter-spacing: 0.04em;
}

/* ── O.L.I.V. Desktop Top-Center Toast Clearance (14px below #top-center-actions) ── */
@media (min-width: 768px) {
  body:not(.cockpit-mode):not(.mobile-shell) #global-loading-status {
    top: 88px !important;
  }
  body:not(.cockpit-mode):not(.mobile-shell) #traffic-sync-chip {
    top: 126px !important;
  }
  body:not(.cockpit-mode):not(.mobile-shell) #cctv-sync-chip {
    top: 160px !important;
  }
}

@media (min-width: 768px) and (max-width: 1179.98px) {
  body:not(.mobile-shell):not(.cockpit-mode):not(.scene-playback-mode):not(.ui-clean-view):not(.recording-mode):where(.has-omnibar.dock-has-voice *) #global-loading-status {
    top: calc(clamp(86px, 9.55vh, 108px) + 56px) !important;
  }
  body:not(.mobile-shell):not(.cockpit-mode):not(.scene-playback-mode):not(.ui-clean-view):not(.recording-mode):where(.has-omnibar.dock-has-voice *) #traffic-sync-chip {
    top: calc(clamp(86px, 9.55vh, 108px) + 94px) !important;
  }
  body:not(.mobile-shell):not(.cockpit-mode):not(.scene-playback-mode):not(.ui-clean-view):not(.recording-mode):where(.has-omnibar.dock-has-voice *) #cctv-sync-chip {
    top: calc(clamp(86px, 9.55vh, 108px) + 128px) !important;
  }
}

/* ── O.L.I.V. Mobile UX Overhaul (strictly < 768px) ── */
#oliv-mobile-hud-triggers,
#oliv-mobile-search-backdrop,
#oliv-mobile-search-close,
#oliv-mobile-timeline-pill,
#oliv-mobile-attribution-btn,
#oliv-mobile-attribution-popover,
#oliv-mobile-layers-bar,
.oliv-sheet-snap-handle,
.oliv-layers-empty-note {
  display: none;
}

@media (max-width: 767.98px) {
  :root {
    --oliv-cyan: #00E5FF;
    --oliv-gold: #D4AF37;
    --oliv-obsidian: #080C14;
    --oliv-bg: var(--oliv-obsidian);
    --oliv-surface: rgba(8, 12, 20, 0.96);
    --oliv-border: rgba(0, 229, 255, 0.24);
    --oliv-accent: var(--oliv-cyan);
    --mobile-nav-h: var(--mobile-tab-height, 58px);
    --oliv-tab-space: calc(var(--mobile-nav-h) + env(safe-area-inset-bottom, 0px));
  }

  /* Ensure bottom nav always respects safe-area-inset-bottom cleanly */
  body.mobile-shell #mobile-tab-bar {
    height: var(--oliv-tab-space) !important;
    padding-bottom: env(safe-area-inset-bottom, 0px) !important;
    background: rgba(8, 12, 20, 0.96) !important;
    border-top: 1px solid rgba(0, 229, 255, 0.2) !important;
    z-index: 210 !important;
  }

  body.mobile-shell #mobile-tab-bar .mobile-tab {
    min-height: 48px;
    padding: 6px 2px 4px;
  }

  /* Compact logo clearance on narrow screens so top triggers fit comfortably */
  body.mobile-shell #title-bar {
    top: calc(env(safe-area-inset-top, 0px) + 12px) !important;
    inset-inline-start: 10px !important;
  }
  body.mobile-shell #title-bar .title-logo {
    width: 38px !important;
  }
  body.mobile-shell #top-center-actions {
    top: calc(env(safe-area-inset-top, 0px) + 12px) !important;
    inset-inline-end: 10px !important;
    gap: 4px !important;
  }

  /* ── 1. Top HUD Search / Voice / Chat Capsule (opaque dark-glass eliminates background bleed) ── */
  body.oliv-mobile:not(.cockpit-mode):not(.scene-playback-mode):not(.ui-clean-view):not(.recording-mode) #oliv-mobile-hud-triggers {
    position: fixed;
    top: calc(env(safe-area-inset-top, 0px) + 58px);
    inset-inline-start: 10px;
    z-index: 165;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px;
    border-radius: 999px;
    border: 1px solid var(--oliv-border);
    background: rgba(5, 10, 15, 0.94);
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.55);
    backdrop-filter: blur(18px);
    -webkit-backdrop-filter: blur(18px);
    isolation: isolate;
    pointer-events: auto;
  }

  #oliv-mobile-hud-triggers .oliv-hud-pill-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding: 0 11px;
    border-radius: 999px;
    border: 1px solid rgba(56, 189, 248, 0.22);
    background: rgba(15, 23, 42, 0.72);
    color: #e2e8f0;
    font: 500 12px/1 var(--font-mono, ui-monospace, monospace);
    letter-spacing: 0.04em;
    box-shadow: none;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }

  #oliv-mobile-hud-triggers .oliv-hud-pill-btn:active {
    background: rgba(56, 189, 248, 0.18);
    border-color: rgba(56, 189, 248, 0.55);
  }

  #oliv-mobile-hud-triggers .oliv-hud-pill-btn .oliv-svg-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--oliv-accent);
  }

  #oliv-mobile-hud-triggers .oliv-hud-pill-btn--icon {
    width: 32px;
    padding: 0;
    justify-content: center;
  }

  /* Hide stray HUD corner/MGRS readouts, FPS counters, panel-rail badges, and key-count labels behind top-left pills */
  body.oliv-mobile:not(.cockpit-mode) #intel-hud :is(.hud-corner, .hud-edge, .hud-bottom-bar),
  body.oliv-mobile #title-bar .frame-rate-readout,
  body.oliv-mobile #key-setup-chip [data-key-setup-chip-label],
  body.oliv-mobile #left-panel-stack > .gev-panel-rail,
  body.oliv-mobile #right-context-rail > .gev-panel-rail {
    display: none !important;
    visibility: hidden !important;
    pointer-events: none !important;
  }

  /* ── 1b. Live Loading & HUD Status Toast Clearance (strictly below [Search][Mic][Ask] and left of [⚡][🌐][▶]) ── */
  body.oliv-mobile #global-loading-status,
  body.oliv-mobile #traffic-sync-chip,
  body.oliv-mobile #cctv-sync-chip {
    top: calc(env(safe-area-inset-top, 0px) + 106px) !important;
    left: 12px !important;
    right: auto !important;
    transform: none !important;
    max-width: calc(100vw - 88px) !important;
    padding: 6px 11px !important;
    gap: 7px !important;
    box-sizing: border-box !important;
    overflow: hidden !important;
    justify-content: flex-start !important;
    text-align: left !important;
    z-index: 160 !important;
  }

  body.oliv-mobile #traffic-sync-chip {
    top: calc(env(safe-area-inset-top, 0px) + 140px) !important;
  }

  body.oliv-mobile #cctv-sync-chip {
    top: calc(env(safe-area-inset-top, 0px) + 174px) !important;
  }

  body.oliv-mobile #toast {
    top: calc(env(safe-area-inset-top, 0px) + 104px) !important;
    bottom: auto !important;
    left: 12px !important;
    right: auto !important;
    transform: none !important;
    max-width: calc(100vw - 88px) !important;
    box-sizing: border-box !important;
    text-align: left !important;
    white-space: normal !important;
    overflow-wrap: anywhere !important;
    line-height: 1.3 !important;
  }

  body.oliv-mobile #oliv-hud-toast-stack {
    left: 12px !important;
    right: auto !important;
    transform: none !important;
    max-width: calc(100vw - 88px) !important;
    box-sizing: border-box !important;
  }

  body.oliv-mobile #oliv-hud-toast {
    position: relative !important;
    top: auto !important;
    bottom: auto !important;
    left: auto !important;
    right: auto !important;
    transform: none !important;
    max-width: 100% !important;
    box-sizing: border-box !important;
    text-align: left !important;
    white-space: normal !important;
    overflow-wrap: anywhere !important;
    line-height: 1.3 !important;
  }

  body.oliv-mobile #global-loading-label {
    flex: 0 1 auto !important;
    min-width: 0 !important;
    overflow: hidden !important;
    text-overflow: ellipsis !important;
    white-space: nowrap !important;
  }

  body.oliv-mobile #global-loading-detail {
    flex: 1 1 auto !important;
    min-width: 0 !important;
    max-width: 100% !important;
    overflow: hidden !important;
    text-overflow: ellipsis !important;
    white-space: nowrap !important;
    text-align: left !important;
  }

  /* Collapse always-open bottom search dock by default on mobile */
  body.oliv-mobile:not(.oliv-mobile-search-open) #gev-omnibar {
    display: none !important;
  }

  /* Cleanly hide bottom voice waveform bar whenever voice is inactive / exited */
  body.oliv-mobile:not(.oliv-mobile-chat-open):not(.oliv-mobile-voice-active) #command-dock,
  body.oliv-mobile:not(.oliv-mobile-chat-open):not(.oliv-mobile-voice-active) #command-dock .gev-voice-visualizer,
  body.oliv-mobile:not(.oliv-mobile-chat-open):not(.oliv-mobile-voice-active) #command-dock #gev-assistant-phase {
    display: none !important;
    visibility: hidden !important;
    pointer-events: none !important;
  }

  /* Active voice dock sits cleanly above bottom tabs without colliding with pills */
  body.oliv-mobile.oliv-mobile-voice-active:not(.oliv-mobile-chat-open) #command-dock {
    position: fixed !important;
    left: 10px !important;
    right: 10px !important;
    bottom: calc(var(--oliv-tab-space) + 10px) !important;
    width: auto !important;
    max-width: none !important;
    transform: none !important;
    z-index: 225 !important;
  }

  body.oliv-mobile.oliv-mobile-voice-active:not(.oliv-mobile-chat-open) :is(
    #oliv-mobile-timeline-pill,
    #oliv-mobile-attribution-btn,
    #oliv-mobile-attribution-popover,
    #view-switcher
  ) {
    display: none !important;
  }

  /* Keep spotlight pill usable inside top area if search is closed */
  body.oliv-mobile.oliv-mobile-search-open #oliv-mobile-search-backdrop {
    position: fixed;
    inset: 0;
    z-index: 860;
    display: block;
    background: rgba(3, 7, 12, 0.62);
    backdrop-filter: blur(6px);
    -webkit-backdrop-filter: blur(6px);
  }

  body.oliv-mobile.oliv-mobile-search-open #gev-omnibar {
    position: fixed !important;
    top: calc(env(safe-area-inset-top, 0px) + 12px) !important;
    bottom: auto !important;
    left: 10px !important;
    right: 10px !important;
    width: auto !important;
    max-width: none !important;
    transform: none !important;
    z-index: 880 !important;
    display: block !important;
  }

  body.oliv-mobile.oliv-mobile-search-open #gev-omnibar .omnibar-field {
    height: 46px !important;
    background: rgba(7, 13, 21, 0.98) !important;
    border: 1px solid rgba(56, 189, 248, 0.48) !important;
    border-radius: 12px !important;
    padding-inline: 12px 6px !important;
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.65) !important;
  }

  body.oliv-mobile.oliv-mobile-search-open #gev-omnibar.has-results .omnibar-field {
    border-bottom-left-radius: 0 !important;
    border-bottom-right-radius: 0 !important;
  }

  body.oliv-mobile.oliv-mobile-search-open #gev-omnibar-input {
    font-size: 16px !important;
  }

  body.oliv-mobile.oliv-mobile-search-open #oliv-mobile-search-close {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    width: 34px;
    height: 34px;
    border: 0;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.08);
    color: #e2e8f0;
    cursor: pointer;
    padding: 0;
  }

  body.oliv-mobile.oliv-mobile-search-open #gev-omnibar .omnibar-results {
    position: static !important;
    inset-inline: 0 !important;
    width: 100% !important;
    max-height: calc(100dvh - 82px - env(safe-area-inset-top, 0px)) !important;
    background: rgba(7, 13, 21, 0.98) !important;
    border-color: rgba(56, 189, 248, 0.34) !important;
    border-radius: 0 0 12px 12px !important;
  }

  /* Hide right-edge floating globe/video/Stories buttons & status chips while Search is open */
  body.oliv-mobile.oliv-mobile-search-open :is(
    #oliv-mobile-hud-triggers,
    #oliv-mobile-timeline-pill,
    #world-timeline,
    #oliv-mobile-attribution-btn,
    #oliv-mobile-attribution-popover,
    #view-switcher,
    #corner-actions,
    #hStories,
    #hPop,
    #global-loading-status,
    #traffic-sync-chip,
    #cctv-sync-chip
  ) {
    display: none !important;
    visibility: hidden !important;
    pointer-events: none !important;
  }

  /* ── 2. O.L.I.V. CHAT & DATA LIBRARY Fullscreen Mobile Modal Isolation ── */
  body.oliv-mobile.oliv-mobile-chat-open #command-dock {
    position: fixed !important;
    inset: 0 !important;
    width: 100vw !important;
    height: 100dvh !important;
    bottom: 0 !important;
    left: 0 !important;
    right: 0 !important;
    top: 0 !important;
    transform: none !important;
    margin: 0 !important;
    padding: 0 !important;
    background: transparent !important;
    border: 0 !important;
    box-shadow: none !important;
    z-index: 1340 !important;
    display: block !important;
    pointer-events: auto !important;
  }

  body.oliv-mobile.oliv-mobile-chat-open #command-dock > #gev-voice-control {
    position: fixed !important;
    inset: 0 !important;
    width: 100% !important;
    height: 100dvh !important;
    margin: 0 !important;
    padding: 0 !important;
    background: transparent !important;
    border: 0 !important;
    box-shadow: none !important;
    z-index: 1345 !important;
    display: block !important;
  }

  body.oliv-mobile.oliv-mobile-chat-open #gev-voice-control > :not(#gev-chat-panel) {
    display: none !important;
  }

  body.oliv-mobile.oliv-mobile-chat-open #gev-chat-panel {
    position: fixed !important;
    inset: 0 !important;
    top: 0 !important;
    right: 0 !important;
    bottom: 0 !important;
    left: 0 !important;
    width: 100vw !important;
    max-width: 100vw !important;
    height: 100dvh !important;
    max-height: 100dvh !important;
    transform: none !important;
    margin: 0 !important;
    border: 0 !important;
    border-radius: 0 !important;
    z-index: 1350 !important;
    display: flex !important;
    flex-direction: column !important;
    background: #050a0f !important;
    padding-top: env(safe-area-inset-top, 0px) !important;
    padding-bottom: env(safe-area-inset-bottom, 0px) !important;
    box-sizing: border-box !important;
    box-shadow: none !important;
  }

  body.oliv-mobile.oliv-mobile-chat-open #gev-chat-panel .gev-chat-header {
    flex: 0 0 auto;
    background: rgba(7, 13, 21, 0.98);
    border-bottom: 1px solid rgba(56, 189, 248, 0.22);
    padding: 12px 14px;
  }

  body.oliv-mobile.oliv-mobile-chat-open #gev-chat-messages {
    flex: 1 1 auto !important;
    min-height: 0 !important;
    overflow-y: auto !important;
    -webkit-overflow-scrolling: touch;
  }

  body.oliv-mobile.oliv-mobile-chat-open #gev-chat-form {
    flex: 0 0 auto;
    background: rgba(7, 13, 21, 0.98);
    border-top: 1px solid rgba(56, 189, 248, 0.22);
    padding: 8px 10px;
  }

  body.oliv-mobile.oliv-mobile-chat-open #gev-chat-input {
    font-size: 16px !important;
  }

  body.oliv-mobile.oliv-mobile-library-open dialog#data-library[open] {
    z-index: 1350 !important;
    max-height: 100dvh !important;
    padding-bottom: env(safe-area-inset-bottom, 0px) !important;
  }

  /* ── 2a. Mobile Provider Settings (#key-setup / "Power up the globe") Overflow, Full Card Height & Layering Fix ── */
  body.oliv-mobile #key-setup {
    z-index: 1350 !important;
    width: calc(100vw - 16px) !important;
    max-width: calc(100vw - 16px) !important;
    max-height: calc(100dvh - 20px) !important;
    padding: 14px 12px !important;
    overflow-y: auto !important;
    overflow-x: hidden !important;
    -webkit-overflow-scrolling: touch;
    box-sizing: border-box !important;
  }

  body.oliv-mobile #key-setup :is(.key-setup-header, h2, #key-setup-description, .key-setup-footer) {
    flex: 0 0 auto !important;
  }

  body.oliv-mobile #key-setup .key-setup-rows {
    display: flex !important;
    flex-direction: column !important;
    gap: 8px !important;
    flex: 1 1 auto !important;
    min-height: 0 !important;
    overflow-y: auto !important;
    overflow-x: hidden !important;
    -webkit-overflow-scrolling: touch;
    max-width: 100% !important;
    min-width: 0 !important;
  }

  body.oliv-mobile #key-setup .key-setup-row {
    display: flex !important;
    flex-direction: column !important;
    gap: 6px !important;
    flex: 0 0 auto !important;
    height: auto !important;
    min-height: auto !important;
    max-height: none !important;
    overflow: visible !important;
    max-width: 100% !important;
    min-width: 0 !important;
    box-sizing: border-box !important;
  }

  body.oliv-mobile #key-setup .key-setup-row-head,
  body.oliv-mobile #key-setup .key-setup-cloud-auth {
    display: flex !important;
    flex-wrap: wrap !important;
    align-items: center !important;
    row-gap: 6px !important;
    column-gap: 6px !important;
    max-width: 100% !important;
    min-width: 0 !important;
    overflow: visible !important;
  }

  body.oliv-mobile #key-setup .key-setup-row-head strong,
  body.oliv-mobile #key-setup .key-setup-unlocks,
  body.oliv-mobile #key-setup #key-setup-description {
    min-width: 0 !important;
    max-width: 100% !important;
    overflow-wrap: anywhere !important;
  }

  body.oliv-mobile #key-setup :is(
    .key-setup-exposed,
    .key-setup-external,
    .key-setup-get,
    .key-setup-cloud-auth-state,
    .key-setup-cloud-auth-toggle
  ) {
    max-width: 100% !important;
    white-space: normal !important;
    overflow-wrap: anywhere !important;
    box-sizing: border-box !important;
  }

  body.oliv-mobile #key-setup :is(.key-setup-get, .key-setup-cloud-auth-toggle) {
    margin-left: 0 !important;
  }

  /* Occlude ALL background HUD chrome, STORIES/[▶] buttons, 4-tab bar, right-edge buttons, search, timeline, and credits while Chat, Data Library, Power Up, or Chronos Studio modal is open */
  body.oliv-mobile.oliv-mobile-chronos-open :is(
    #gev-omnibar,
    #gev-omnibar .omnibar-results,
    #oliv-mobile-search-backdrop,
    #oliv-mobile-hud-triggers,
    #gev-stories,
    #hStories,
    #hPop,
    #view-switcher,
    #corner-actions,
    #top-center-actions,
    #title-bar,
    #intel-hud,
    #global-loading-status,
    #traffic-sync-chip,
    #cctv-sync-chip,
    #mobile-tab-bar,
    #mobile-sheet-backdrop,
    #left-panel-stack,
    #right-context-rail,
    #world-timeline,
    #oliv-mobile-timeline-pill,
    #oliv-gps-dock,
    #gev-credits,
    #cesium-credits,
    #oliv-mobile-attribution-btn,
    #oliv-mobile-attribution-popover
  ),
  body.oliv-mobile:is(.oliv-mobile-chat-open, .oliv-mobile-library-open, .oliv-mobile-keysetup-open) :is(
    #gev-omnibar,
    #gev-omnibar .omnibar-results,
    #oliv-mobile-search-backdrop,
    #oliv-mobile-hud-triggers,
    #gev-stories,
    #hStories,
    #hPop,
    #view-switcher,
    #corner-actions,
    #top-center-actions,
    #title-bar,
    #intel-hud,
    #global-loading-status,
    #traffic-sync-chip,
    #cctv-sync-chip,
    #mobile-tab-bar,
    #mobile-sheet-backdrop,
    #left-panel-stack,
    #right-context-rail,
    #world-timeline,
    #oliv-mobile-timeline-pill,
    #oliv-gps-dock,
    #gev-credits,
    #cesium-credits,
    #oliv-mobile-attribution-btn,
    #oliv-mobile-attribution-popover
  ) {
    display: none !important;
    visibility: hidden !important;
    pointer-events: none !important;
  }

  /* ── 2b. Orbital (> 4,500 km) HTML/DOM Storm & Callout Decluttering ── */
  body.oliv-mobile[data-oliv-orbital-declutter='true'] :is(
    #world-overlay-root > :not(canvas):not([data-selected='true']):not(.is-selected),
    #world-overlay-action-list button:not([aria-pressed='true']),
    #military-awareness-direction-overlay .military-awareness-direction-marker:not([data-selected='true']),
    .gev-cyclone-callout:not(.is-selected):not([data-selected='true']),
    .storm-callout:not(.is-selected):not([data-selected='true'])
  ) {
    display: none !important;
    visibility: hidden !important;
    pointer-events: none !important;
  }

  /* ── 3. Collapsed Timeline Pill (● LIVE · HH:MM [UTC/ACDT/ACST]) — always visible across all zoom levels ── */
  body.oliv-mobile:not(.oliv-mobile-timeline-expanded) #world-timeline {
    display: none !important;
  }

  body.oliv-mobile:not([data-mobile-sheet]):not(.oliv-mobile-chat-open):not(.oliv-mobile-library-open):not(.oliv-mobile-keysetup-open):not(.oliv-mobile-search-open):not(.cockpit-mode):not(.recording-mode):not(.ui-clean-view) #oliv-mobile-timeline-pill {
    position: fixed;
    left: 50%;
    bottom: calc(var(--oliv-tab-space) + 10px);
    transform: translateX(-50%);
    z-index: 165;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 30px;
    max-width: calc(100vw - 112px);
    padding: 0 8px 0 10px;
    border-radius: 999px;
    border: 1px solid rgba(0, 229, 255, 0.34);
    background: rgba(8, 12, 20, 0.9);
    color: #e2e8f0;
    font: 600 10.5px/1 var(--font-mono, ui-monospace, monospace);
    letter-spacing: 0.05em;
    white-space: nowrap;
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.45);
    backdrop-filter: blur(14px);
    -webkit-backdrop-filter: blur(14px);
    cursor: pointer;
  }

  #oliv-mobile-timeline-pill .oliv-tl-text {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  #oliv-mobile-timeline-pill .oliv-tl-tz-chip {
    display: inline-flex;
    align-items: center;
    height: 18px;
    padding: 0 5px;
    border-radius: 999px;
    border: 1px solid rgba(0, 229, 255, 0.38);
    background: rgba(0, 229, 255, 0.1);
    color: var(--oliv-cyan, #00E5FF);
    font: 700 9px/1 var(--font-mono, ui-monospace, monospace);
    letter-spacing: 0.06em;
    flex: none;
    cursor: pointer;
  }

  #oliv-mobile-timeline-pill .oliv-tl-tz-chip[data-tz-mode='adelaide'] {
    border-color: rgba(212, 175, 55, 0.56);
    background: rgba(212, 175, 55, 0.14);
    color: var(--oliv-gold, #D4AF37);
  }

  #oliv-mobile-timeline-pill .oliv-tl-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: #f59e0b;
    flex: none;
  }

  #oliv-mobile-timeline-pill .oliv-tl-dot.is-live {
    background: #22c55e;
    box-shadow: 0 0 8px rgba(34, 197, 94, 0.85);
  }

  #oliv-mobile-timeline-pill .oliv-tl-caret {
    opacity: 0.7;
    font-size: 10px;
  }

  #oliv-mobile-timeline-pill .oliv-tl-caret[hidden] {
    display: none;
  }

  body.oliv-mobile.oliv-mobile-timeline-expanded:not([data-mobile-sheet]):not(.oliv-mobile-chat-open):not(.oliv-mobile-library-open):not(.oliv-mobile-keysetup-open):not(.oliv-mobile-search-open) #world-timeline {
    position: fixed !important;
    left: 10px !important;
    right: 10px !important;
    bottom: calc(var(--oliv-tab-space) + 46px) !important;
    width: auto !important;
    max-width: none !important;
    transform: none !important;
    z-index: 168 !important;
    background: rgba(8, 12, 20, 0.94) !important;
    border: 1px solid rgba(0, 229, 255, 0.32) !important;
    border-radius: 12px !important;
  }

  /* ── 4. Compact ⓘ Attribution Button & Popover (replaces wide Esri banner) ── */
  body.oliv-mobile #gev-credits,
  body.oliv-mobile #cesium-credits {
    position: fixed !important;
    left: -9999px !important;
    width: 1px !important;
    height: 1px !important;
    overflow: hidden !important;
    opacity: 0 !important;
    pointer-events: none !important;
  }

  body.oliv-mobile #gev-credits::before {
    display: none !important;
  }

  body.oliv-mobile:not([data-mobile-sheet]):not(.oliv-mobile-chat-open):not(.oliv-mobile-library-open):not(.oliv-mobile-search-open):not(.cockpit-mode):not(.recording-mode):not(.ui-clean-view) #oliv-mobile-attribution-btn {
    position: fixed;
    left: 10px;
    bottom: calc(var(--oliv-tab-space) + 10px);
    z-index: 165;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 30px;
    height: 30px;
    padding: 0;
    border-radius: 999px;
    border: 1px solid rgba(148, 163, 184, 0.35);
    background: rgba(5, 10, 15, 0.84);
    color: rgba(226, 232, 240, 0.9);
    font: 600 13px/1 var(--font-sans, sans-serif);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.4);
    cursor: pointer;
  }

  body.oliv-mobile.oliv-mobile-attribution-open:not([data-mobile-sheet]):not(.oliv-mobile-chat-open):not(.oliv-mobile-library-open):not(.oliv-mobile-search-open) #oliv-mobile-attribution-popover {
    position: fixed;
    left: 10px;
    right: 10px;
    bottom: calc(var(--oliv-tab-space) + 48px);
    z-index: 190;
    display: flex;
    flex-direction: column;
    gap: 8px;
    max-width: 340px;
    padding: 12px 14px;
    border-radius: 12px;
    border: 1px solid rgba(56, 189, 248, 0.3);
    background: rgba(5, 10, 15, 0.96);
    color: #cbd5e1;
    font: 400 11.5px/1.45 var(--font-sans, sans-serif);
    box-shadow: 0 14px 36px rgba(0, 0, 0, 0.65);
    backdrop-filter: blur(18px);
    -webkit-backdrop-filter: blur(18px);
  }

  #oliv-mobile-attribution-popover .oliv-attr-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font: 600 11px/1.2 var(--font-mono, ui-monospace, monospace);
    letter-spacing: 0.08em;
    color: var(--oliv-accent);
    text-transform: uppercase;
  }

  #oliv-mobile-attribution-popover .oliv-attr-close {
    border: 0;
    background: transparent;
    color: #94a3b8;
    font-size: 16px;
    line-height: 1;
    padding: 2px 6px;
    cursor: pointer;
  }

  #oliv-mobile-attribution-popover .oliv-attr-sources-btn {
    align-self: flex-start;
    padding: 6px 10px;
    border-radius: 8px;
    border: 1px solid rgba(56, 189, 248, 0.35);
    background: rgba(56, 189, 248, 0.12);
    color: #e0f2fe;
    font: 500 11px/1.2 var(--font-mono, ui-monospace, monospace);
    cursor: pointer;
  }

  /* Keep #view-switcher clear of #oliv-my-location-btn and collapsed bottom pill */
  body.mobile-shell:not(.cockpit-mode) #view-switcher {
    right: 12px !important;
    bottom: calc(var(--oliv-tab-space) + 56px) !important;
  }

  body.mobile-shell.oliv-mobile-timeline-expanded:not(.cockpit-mode) #view-switcher {
    bottom: calc(var(--oliv-tab-space) + 114px) !important;
  }

  body.mobile-shell[data-mobile-sheet] :is(#view-switcher, #oliv-mobile-hud-triggers, #oliv-mobile-timeline-pill, #oliv-mobile-attribution-btn, #oliv-mobile-attribution-popover) {
    display: none !important;
  }

  /* Phase 3B.4.1 (4): Hide bottom-left attribution button while any floating O.L.I.V. drawer/modal is open & suppress empty floating badges/toasts */
  body:has(
      #oliv-rf-spectrum-drawer:not([hidden]),
      #oliv-omni-probe-drawer:not([hidden]),
      #oliv-quick-guide-modal:not([hidden]),
      #oliv-chronos-studio-modal:not([hidden]),
      #oliv-anomaly-hunter-drawer:not([hidden]),
      #oliv-ontology-graph-drawer:not([hidden]),
      #oliv-simulacrum-scrubber:not([hidden]),
      #oliv-story-studio-drawer:not([hidden]),
      #oliv-h3-vault-drawer:not([hidden]),
      #oliv-pins-drawer:not([hidden])
    )
    :is(#oliv-mobile-attribution-btn, #oliv-mobile-attribution-popover) {
    display: none !important;
  }

  #oliv-hud-toast:empty,
  #oliv-hud-toast-stack:empty,
  #oliv-mobile-attribution-btn:empty {
    display: none !important;
  }

  /* ── 5. 4-Tab Drawer Isolation (Layers | Context | Tools | Visual) ── */
  #oliv-tools-chronos-launcher,
  #oliv-tools-secondary-grid {
    display: none !important;
  }
  body.mobile-shell[data-mobile-sheet='layers']:not([data-oliv-tools-tab='true']) #left-panel-stack > #data-panel {
    display: flex !important;
    flex-direction: column !important;
    flex: 1 1 0% !important;
    min-height: 0 !important;
    height: auto !important;
    max-height: 100% !important;
    box-sizing: border-box !important;
  }
  body.mobile-shell[data-mobile-sheet='layers']:not([data-oliv-tools-tab='true']) #left-panel-stack > #utilities-panel,
  body.mobile-shell[data-mobile-sheet='layers']:not([data-oliv-tools-tab='true']) #left-panel-stack > #scene-panel {
    display: none !important;
  }

  body.mobile-shell[data-mobile-sheet='layers'][data-oliv-tools-tab='true'] #left-panel-stack > #data-panel {
    display: none !important;
  }
  body.mobile-shell[data-mobile-sheet='layers'][data-oliv-tools-tab='true'] #left-panel-stack > #oliv-tools-chronos-launcher {
    display: flex !important;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    width: 100%;
    margin: 4px 0 5px;
    padding: 7px 10px;
    border-radius: 9px;
    border: 1px solid rgba(212, 175, 55, 0.56);
    background: linear-gradient(135deg, rgba(10, 18, 32, 0.96), rgba(0, 229, 255, 0.16));
    color: #f8fafc;
    font: 700 11px/1.2 var(--font-mono, ui-monospace, monospace);
    letter-spacing: 0.04em;
    cursor: pointer;
    box-sizing: border-box;
    text-align: left;
  }
  body.mobile-shell[data-mobile-sheet='layers'][data-oliv-tools-tab='true'] #left-panel-stack > #oliv-tools-secondary-grid {
    display: grid !important;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 5px;
    width: 100%;
    margin: 0 0 6px;
    box-sizing: border-box;
  }
  #oliv-tools-secondary-grid > button {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 4px;
    width: 100%;
    min-width: 0;
    padding: 6px 7px;
    border-radius: 8px;
    border: 1px solid rgba(0, 229, 255, 0.34);
    background: rgba(10, 18, 32, 0.94);
    color: #f8fafc;
    font: 700 9.5px/1.18 var(--font-mono, ui-monospace, monospace);
    letter-spacing: 0.02em;
    cursor: pointer;
    box-sizing: border-box;
    text-align: left;
    overflow: hidden;
  }
  #oliv-tools-secondary-grid > button > span:first-child {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  #oliv-tools-secondary-grid > button > span:last-child {
    flex: 0 0 auto;
    font-size: 8.5px;
    opacity: 0.92;
  }
  body.mobile-shell[data-mobile-sheet='layers'][data-oliv-tools-tab='true'] #left-panel-stack > #utilities-panel,
  body.mobile-shell[data-mobile-sheet='layers'][data-oliv-tools-tab='true'] #left-panel-stack > #scene-panel {
    display: block !important;
  }

  /* ── 6. Bottom Sheet Snap States (45dvh / 68dvh Layers / 85dvh), Sticky Headers & Safe-Area Bottom ── */
  body.mobile-shell[data-mobile-sheet='layers'] #left-panel-stack,
  body.mobile-shell[data-mobile-sheet='context'] #right-context-rail,
  body.mobile-shell[data-mobile-sheet='more'] #left-panel-stack {
    bottom: var(--oliv-tab-space) !important;
    background: var(--oliv-surface) !important;
    border-color: rgba(56, 189, 248, 0.24) !important;
    padding: 0 10px calc(16px + env(safe-area-inset-bottom, 0px)) !important;
    transition: height 180ms ease, max-height 180ms ease;
  }

  body.mobile-shell[data-mobile-sheet][data-oliv-sheet-snap='half'] #left-panel-stack,
  body.mobile-shell[data-mobile-sheet][data-oliv-sheet-snap='half'] #right-context-rail {
    height: 45dvh !important;
    max-height: 45dvh !important;
  }

  /* Expand DATA LAYERS default sheet height to 68dvh with compact chrome so 4-5 layer cards are visible at once */
  body.mobile-shell[data-mobile-sheet='layers']:not([data-oliv-tools-tab='true']) #left-panel-stack {
    display: flex !important;
    flex-direction: column !important;
    gap: 0 !important;
    overflow: hidden !important;
    padding: 0 8px calc(6px + env(safe-area-inset-bottom, 0px)) !important;
  }

  body.mobile-shell[data-mobile-sheet='layers']:not([data-oliv-tools-tab='true'])[data-oliv-sheet-snap='half'] #left-panel-stack {
    height: 68dvh !important;
    max-height: 68dvh !important;
  }

  body.mobile-shell[data-mobile-sheet][data-oliv-sheet-snap='full'] #left-panel-stack,
  body.mobile-shell[data-mobile-sheet][data-oliv-sheet-snap='full'] #right-context-rail {
    height: 85dvh !important;
    max-height: 85dvh !important;
  }

  body.mobile-shell[data-mobile-sheet='layers']:not([data-oliv-tools-tab='true']) #data-panel .data-panel-inner {
    display: flex !important;
    flex-direction: column !important;
    flex: 1 1 0% !important;
    min-height: 0 !important;
    height: 100% !important;
    max-height: 100% !important;
    padding: 6px 10px 6px !important;
    box-sizing: border-box !important;
    overflow: hidden !important;
  }

  body.mobile-shell[data-mobile-sheet='layers']:not([data-oliv-tools-tab='true']) #data-panel #data-toggles {
    flex: 1 1 0% !important;
    min-height: 0 !important;
    max-height: none !important;
    overflow-y: auto !important;
    -webkit-overflow-scrolling: touch;
  }

  body.mobile-shell[data-mobile-sheet='layers']:not([data-oliv-tools-tab='true']) .oliv-sheet-snap-handle {
    height: 20px !important;
    margin: 0 !important;
  }

  body.mobile-shell[data-mobile-sheet='layers']:not([data-oliv-tools-tab='true']) #data-panel [data-panel-header] {
    position: static !important;
    top: auto !important;
    min-height: 28px !important;
    padding: 2px 0 4px !important;
  }

  body.mobile-shell[data-mobile-sheet='layers']:not([data-oliv-tools-tab='true']) #data-panel .panel-divider {
    margin: 2px 0 4px !important;
  }

  body.mobile-shell[data-mobile-sheet='layers']:not([data-oliv-tools-tab='true']) #smart-layers-row {
    padding: 4px 2px !important;
    min-height: 28px !important;
    margin: 0 !important;
  }

  body.mobile-shell[data-mobile-sheet='layers']:not([data-oliv-tools-tab='true']) #oliv-mobile-layers-bar {
    padding: 4px 2px !important;
  }

  body.mobile-shell[data-mobile-sheet='layers']:not([data-oliv-tools-tab='true']) #oliv-active-only-chip {
    height: 26px !important;
    padding: 0 10px !important;
  }

  body.mobile-shell[data-mobile-sheet='layers']:not([data-oliv-tools-tab='true']) #data-panel .data-library-footer {
    flex: 0 0 auto !important;
    padding: 6px 0 2px !important;
    margin: 0 !important;
  }

  body.mobile-shell[data-mobile-sheet='layers']:not([data-oliv-tools-tab='true']) #data-toggles .data-toggle-row {
    padding: 6px 8px 5px !important;
  }

  body.mobile-shell[data-mobile-sheet] .oliv-sheet-snap-handle {
    position: sticky;
    top: 0;
    z-index: 65;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 28px;
    margin: 0 0 2px;
    padding: 0;
    border: 0;
    background: #0b1017 !important;
    backdrop-filter: none !important;
    -webkit-backdrop-filter: none !important;
    isolation: isolate;
    cursor: pointer;
    touch-action: none;
    flex: none;
  }

  body.mobile-shell[data-mobile-sheet] .oliv-sheet-snap-handle::after {
    content: '';
    width: 38px;
    height: 4px;
    border-radius: 999px;
    background: rgba(148, 163, 184, 0.55);
  }

  body.mobile-shell[data-mobile-sheet] [data-panel-header],
  body.mobile-shell[data-mobile-sheet='context'] #right-context-rail [data-panel-header],
  body.mobile-shell[data-mobile-sheet='context'] #global-context-panel [data-panel-header],
  body.mobile-shell[data-mobile-sheet='context'] #right-context-rail .panel-header,
  body.mobile-shell[data-mobile-sheet='context'] #global-context-panel .ui-panel-header {
    position: sticky !important;
    top: 28px !important;
    z-index: 60 !important;
    background: #0b1017 !important;
    backdrop-filter: none !important;
    -webkit-backdrop-filter: none !important;
    isolation: isolate !important;
    border-bottom: 1px solid rgba(56, 189, 248, 0.22) !important;
  }

  body.mobile-shell[data-mobile-sheet='context'] #context-body,
  body.mobile-shell[data-mobile-sheet='context'] #right-context-rail .cyber-panel-body {
    position: relative !important;
    z-index: 1 !important;
  }

  /* Stage 3.1 Gate 1C & Phase 3B.2 (1F): Auto-fade/tuck top-left LOADING /
     REFRESHING LIVE DATA / SYNCING FLOW status pills while a 3D projected CCTV
     viewshed frustum OR stock's interactive view-change Undo toast is active. */
  body[data-oliv-cctv-viewshed-active='true'] #global-loading-status,
  body[data-oliv-cctv-viewshed-active='true'] #cctv-sync-chip,
  body[data-oliv-cctv-viewshed-active='true'] [data-oliv-sync-toast='true'],
  body[data-oliv-cctv-viewshed-active='true'] .loading-status,
  body[data-oliv-cctv-viewshed-active='true'] .status-toast,
  body[data-oliv-cctv-viewshed-active='true'] .sync-status-pill,
  body[data-oliv-cctv-viewshed-active='true'] .live-refresh-pill,
  body[data-oliv-cctv-viewshed-active='true'] .flow-sync-pill,
  body[data-oliv-undo-toast-active='true'] #global-loading-status,
  body[data-oliv-undo-toast-active='true'] #cctv-sync-chip,
  body[data-oliv-undo-toast-active='true'] #traffic-sync-chip,
  body[data-oliv-undo-toast-active='true'] [data-oliv-sync-toast='true'],
  body[data-oliv-undo-toast-active='true'] .loading-status,
  body[data-oliv-undo-toast-active='true'] .status-toast,
  body[data-oliv-undo-toast-active='true'] .sync-status-pill,
  body[data-oliv-undo-toast-active='true'] .live-refresh-pill,
  body[data-oliv-undo-toast-active='true'] .flow-sync-pill {
    opacity: 0 !important;
    pointer-events: none !important;
  }

  /* ── 7. Layers Active Only Quick Filter + Unsupported WebUSB Hide ── */
  body.oliv-mobile #oliv-mobile-layers-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 4px 6px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  }

  #oliv-active-only-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 30px;
    padding: 0 12px;
    border-radius: 999px;
    border: 1px solid rgba(148, 163, 184, 0.35);
    background: rgba(255, 255, 255, 0.05);
    color: #cbd5e1;
    font: 600 11px/1 var(--font-mono, ui-monospace, monospace);
    letter-spacing: 0.04em;
    cursor: pointer;
  }

  #oliv-active-only-chip[aria-pressed='true'] {
    background: rgba(56, 189, 248, 0.2);
    border-color: rgba(56, 189, 248, 0.72);
    color: #e0f2fe;
  }

  body.oliv-mobile #data-panel[data-oliv-active-only='true'] .data-toggle-row[data-oliv-filtered-out='true'],
  body.oliv-mobile #data-panel[data-oliv-active-only='true'] .data-layer-group-heading[data-oliv-filtered-out='true'] {
    display: none !important;
  }

  body.oliv-mobile .oliv-layers-empty-note[data-visible='true'] {
    display: block;
    padding: 16px 8px;
    text-align: center;
    color: #94a3b8;
    font: 400 12px/1.4 var(--font-sans, sans-serif);
  }

  body.oliv-mobile[data-oliv-no-webusb='true'] .data-toggle-row[data-layer-id='local-adsb'] {
    display: none !important;
  }

  /* ── 8. Hide Desktop Keyboard Shortcut Badges (1-6) on Mobile Visual Cards ── */
  body.oliv-mobile #pp-toggles .visual-presets__key,
  body.oliv-mobile #pp-toggles kbd {
    display: none !important;
  }

  /* ── 9. Condense Context -> LAYER COUNTS into Single-Row Horizontal Chip Strip ── */
  body.oliv-mobile #view-context-counts .view-context__tiles--counts {
    display: flex !important;
    flex-wrap: nowrap !important;
    gap: 6px !important;
    overflow-x: auto !important;
    -webkit-overflow-scrolling: touch;
    scrollbar-width: none;
    padding: 2px 0 4px !important;
  }

  body.oliv-mobile #view-context-counts .view-context__tiles--counts::-webkit-scrollbar {
    display: none;
  }

  body.oliv-mobile #view-context-counts .view-context__tile--blank {
    display: none !important;
  }

  body.oliv-mobile #view-context-counts .view-context__tile {
    flex: 0 0 auto !important;
    display: inline-flex !important;
    flex-direction: row !important;
    align-items: center !important;
    gap: 6px !important;
    width: auto !important;
    min-width: 0 !important;
    min-height: 30px !important;
    padding: 4px 10px !important;
    border-radius: 999px !important;
    white-space: nowrap !important;
  }
}
`;

function extractTimelineDate(timelineEl) {
  const timeEl = timelineEl?.querySelector?.('time.world-timeline-time');
  const iso = timeEl?.getAttribute?.('datetime');
  if (iso) {
    const parsed = new Date(iso);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
  }
  return new Date();
}

function extractTimelineSingleClock(timelineEl, tzMode = 'utc') {
  const timeEl = timelineEl?.querySelector?.('time.world-timeline-time');
  const iso = timeEl?.getAttribute?.('datetime');
  if (iso) {
    const parsed = new Date(iso);
    if (!Number.isNaN(parsed.getTime())) {
      return formatSingleClockTime(parsed, tzMode);
    }
  }
  if (tzMode === 'adelaide') {
    return formatSingleClockTime(new Date(), 'adelaide');
  }
  const rawBaseText = String(
    timeEl?.firstChild?.nodeValue ?? timeEl?.textContent ?? '',
  ).trim();
  const match = /(\d{2}:\d{2})\s*UTC/i.exec(rawBaseText);
  if (match) {
    return {
      time: match[1],
      badge: 'UTC',
      utcOffsetLabel: 'UTC+00:00',
      mode: 'utc',
    };
  }
  return formatSingleClockTime(new Date(), 'utc');
}

function isTimelineLive(timelineEl) {
  const liveBtn = timelineEl?.querySelector?.('.world-timeline-live');
  if (!liveBtn) return true;
  if (liveBtn.classList?.contains('is-live')) return true;
  if (liveBtn.getAttribute?.('aria-pressed') === 'true') return true;
  if (liveBtn.disabled) return true;
  return false;
}

function isLayerRowActive(row) {
  const btn = row?.querySelector?.(
    '.data-toggle-btn, [data-oliv-role="toggle"]',
  );
  if (!btn) return false;
  return (
    btn.classList?.contains('active') ||
    btn.classList?.contains('enabling') ||
    btn.classList?.contains('transitioning') ||
    btn.getAttribute?.('aria-pressed') === 'true'
  );
}

const INACTIVE_VOICE_STATUSES = new Set([
  '',
  'idle',
  'off',
  'disconnected',
  'closed',
  'stopped',
  'error',
  'unavailable',
]);

/**
 * Determine whether a live voice session (connecting / listening / speaking)
 * is actively running so exiting/canceling voice mode immediately hides the
 * mobile bottom waveform bar without lingering over bottom HUD controls.
 */
export function isVoiceSessionActive(voiceCtrl) {
  if (!voiceCtrl) return false;
  if (voiceCtrl.getAttribute?.('data-assistant-mode') !== 'voice') {
    return false;
  }
  const status = String(voiceCtrl.getAttribute?.('data-status') || '')
    .trim()
    .toLowerCase();
  if (INACTIVE_VOICE_STATUSES.has(status)) {
    return false;
  }
  return true;
}

function extractAttributionText(doc) {
  const parts = [];
  const seen = new Set();
  const addText = (raw) => {
    const cleaned = String(raw || '')
      .replace(/\b(?:Data attribution|Sources|Map & Data Sources)\b/gi, '')
      .replace(/[·•|]+/g, ' · ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^[·•,\-\s]+|[·•,\-\s]+$/g, '');
    if (!cleaned || seen.has(cleaned.toLowerCase())) return;
    seen.add(cleaned.toLowerCase());
    parts.push(cleaned);
  };

  const gevSuppliers = doc.querySelector?.(
    '#gev-credits .gev-credits-suppliers',
  );
  if (gevSuppliers) addText(gevSuppliers.textContent);
  else {
    const gevCredits = doc.getElementById?.('gev-credits');
    if (gevCredits) addText(gevCredits.textContent);
  }

  const cesiumCredits = doc.getElementById?.('cesium-credits');
  if (cesiumCredits) {
    for (const img of cesiumCredits.querySelectorAll?.('img[alt]') || []) {
      addText(img.getAttribute('alt'));
    }
    addText(cesiumCredits.textContent);
  }

  const joinedLower = parts.join(' ').toLowerCase();
  const vesselsRow = doc.querySelector?.(
    '.data-toggle-row[data-layer-id="ais-live-vessels"]',
  );
  if (isLayerRowActive(vesselsRow) && !joinedLower.includes('open waters')) {
    // i18n-ignore: O.L.I.V. mobile UX
    addText('Open Waters AIS (openwaters.io)');
  }
  const flightsRow = doc.querySelector?.(
    '.data-toggle-row[data-layer-id="flights"]',
  );
  const milRow = doc.querySelector?.(
    '.data-toggle-row[data-layer-id="military"]',
  );
  if (
    (isLayerRowActive(flightsRow) || isLayerRowActive(milRow)) &&
    !joinedLower.includes('adsb.fi') &&
    !joinedLower.includes('adsb.lol')
  ) {
    // i18n-ignore: O.L.I.V. mobile UX
    addText('adsb.fi / adsb.lol');
  }

  // i18n-ignore: O.L.I.V. mobile UX
  return parts.length > 0
    ? parts.join(' · ')
    : 'Esri, CARTO, OpenStreetMap, Cesium, Open Waters AIS, adsb.fi';
}

function pickPrimaryOmnibarPlaceRow(listEl) {
  if (!listEl) return null;
  const placeRows = [
    ...(listEl.querySelectorAll?.(
      'li.omnibar-item.omnibar-item--place:not([aria-disabled="true"])',
    ) || []),
  ];
  if (placeRows.length === 0) return null;
  // Prefer a geocoder-resolved place suggestion (carries coordinates so it
  // flies straight there without hitting Nominatim fallback) over the generic
  // "Go to <typed>" placeholder row when both are present.
  const resolved = placeRows.find((row) => {
    const hint = String(row.querySelector?.('small')?.textContent || '').trim();
    const label = String(
      row.querySelector?.('.omnibar-item-label')?.textContent || '',
    ).trim();
    return !/^place or coordinates$/i.test(hint) && !/^go to\s+/i.test(label);
  });
  if (resolved) return resolved;
  const goTo = placeRows.find((row) =>
    /^go to\s+/i.test(
      String(
        row.querySelector?.('.omnibar-item-label')?.textContent || '',
      ).trim(),
    ),
  );
  return goTo || placeRows[0];
}

function hasResolvedPlaceRow(listEl) {
  if (!listEl) return false;
  const placeRows = [
    ...(listEl.querySelectorAll?.(
      'li.omnibar-item.omnibar-item--place:not([aria-disabled="true"])',
    ) || []),
  ];
  return placeRows.some((row) => {
    const hint = String(row.querySelector?.('small')?.textContent || '').trim();
    const label = String(
      row.querySelector?.('.omnibar-item-label')?.textContent || '',
    ).trim();
    return !/^place or coordinates$/i.test(hint) && !/^go to\s+/i.test(label);
  });
}

/**
 * Install the O.L.I.V. mobile UX controller, keyboard/chat fixes, 4-tab drawer,
 * collapsed bottom chrome, and high-altitude 3D globe label decluttering.
 */
export function installOlivMobileUx(targetWindow = globalThis) {
  const doc = targetWindow?.document;
  if (!targetWindow || !doc) {
    return {
      disconnect() {},
      sync() {},
      setSearchOpen() {},
      setTimelineExpanded() {},
      setSheetSnap() {},
      isMobile: () => false,
    };
  }
  if (targetWindow[MOBILE_UX_SYMBOL]) {
    return targetWindow[MOBILE_UX_SYMBOL];
  }

  let disposed = false;
  let searchOpen = false;
  let timelineExpanded = false;
  let attributionOpen = false;
  let activeOnlyEnabled = false;
  let sheetSnap = 'half';
  let clockTzMode = 'utc';
  try {
    if (
      targetWindow.localStorage?.getItem?.(CLOCK_TZ_STORAGE_KEY) === 'adelaide'
    ) {
      clockTzMode = 'adelaide';
    }
  } catch {
    /* localStorage optional */
  }
  let lastOmnibarInputAt = 0;
  let pendingPlaceTimer = null;
  let syncScheduled = false;

  const removers = [];

  const listen = (target, type, handler, options) => {
    if (!target || typeof target.addEventListener !== 'function') return;
    target.addEventListener(type, handler, options);
    removers.push(() => target.removeEventListener?.(type, handler, options));
  };

  // Inject mobile-only CSS stylesheet once (< 768px media-gated).
  const ensureStylesheet = () => {
    if (!doc.head || doc.getElementById('oliv-mobile-ux-styles')) return;
    const style = doc.createElement('style');
    style.id = 'oliv-mobile-ux-styles';
    style.textContent = MOBILE_UX_STYLES;
    doc.head.appendChild(style);
  };

  // ── High-Altitude Mobile Label Decluttering (via __olivRenderBridge) ──
  const recordCameraAltitude = (altitudeMeters) => {
    if (!Number.isFinite(altitudeMeters) || altitudeMeters < 0) return;
    targetWindow.__OLIV_CAMERA_ALTITUDE_M__ = altitudeMeters;
    if (globalThis !== targetWindow) {
      globalThis.__OLIV_CAMERA_ALTITUDE_M__ = altitudeMeters;
    }
  };

  const syncOrbitalDeclutterAttribute = (altitudeMeters) => {
    if (!doc.body) return false;
    const declutter =
      isMobileViewport(targetWindow) &&
      Number.isFinite(altitudeMeters) &&
      altitudeMeters > MOBILE_ALTITUDE_DECLUTTER_M;
    if (declutter) {
      if (doc.body.getAttribute('data-oliv-orbital-declutter') !== 'true') {
        doc.body.setAttribute('data-oliv-orbital-declutter', 'true');
      }
    } else if (doc.body.hasAttribute('data-oliv-orbital-declutter')) {
      doc.body.removeAttribute('data-oliv-orbital-declutter');
    }
    return declutter;
  };

  const syncAllCesiumViewers = (explicitHeight = null) => {
    const bridge =
      targetWindow.__olivRenderBridge || globalThis.__olivRenderBridge || null;
    const bridgeHeight = bridge?.isReady?.()
      ? bridge.getCameraView?.()?.height
      : null;
    const altitude =
      Number.isFinite(explicitHeight) && explicitHeight >= 0
        ? explicitHeight
        : Number.isFinite(bridgeHeight) && bridgeHeight >= 0
          ? bridgeHeight
          : Number(targetWindow.__OLIV_CAMERA_ALTITUDE_M__ ?? 0);
    if (Number.isFinite(altitude) && altitude >= 0) {
      recordCameraAltitude(altitude);
    }
    syncOrbitalDeclutterAttribute(altitude);
    const declutter = shouldDeclutterMobileLabel({
      isMobile: isMobileViewport(targetWindow),
      altitudeMeters: altitude,
      lane: 'ambient-label',
    });
    if (
      bridge?.isReady?.() &&
      typeof bridge.syncMobileOrbitalDeclutter === 'function'
    ) {
      bridge.syncMobileOrbitalDeclutter(declutter);
    }
  };

  // Expose zero-touch hooks called by injected Vite transforms in worldOverlay.js,
  // applicationViewer.js, and cyclones/index.js.
  const prevSkipHook = targetWindow.__OLIV_SKIP_OVERLAY_LANE__;
  const prevViewerHook = targetWindow.__OLIV_ON_CESIUM_VIEWER__;
  const prevEyeHeightHook = targetWindow.__OLIV_ON_EYE_HEIGHT__;
  const prevIsMobileHook = targetWindow.__OLIV_IS_MOBILE__;
  targetWindow.__OLIV_SKIP_OVERLAY_LANE__ = (laneId, eyeHeight) =>
    shouldDeclutterMobileLabel({
      isMobile: isMobileViewport(targetWindow),
      altitudeMeters: eyeHeight,
      lane: laneId,
    });
  targetWindow.__OLIV_ON_CESIUM_VIEWER__ = (...args) => {
    syncAllCesiumViewers();
    if (typeof prevViewerHook === 'function') prevViewerHook(...args);
  };
  targetWindow.__OLIV_ON_EYE_HEIGHT__ = (eyeHeight) => {
    syncAllCesiumViewers(eyeHeight);
    if (typeof prevEyeHeightHook === 'function') prevEyeHeightHook(eyeHeight);
  };
  targetWindow.__OLIV_IS_MOBILE__ = () => isMobileViewport(targetWindow);
  if (globalThis !== targetWindow) {
    globalThis.__OLIV_SKIP_OVERLAY_LANE__ =
      targetWindow.__OLIV_SKIP_OVERLAY_LANE__;
    globalThis.__OLIV_ON_CESIUM_VIEWER__ =
      targetWindow.__OLIV_ON_CESIUM_VIEWER__;
    globalThis.__OLIV_ON_EYE_HEIGHT__ = targetWindow.__OLIV_ON_EYE_HEIGHT__;
    globalThis.__OLIV_IS_MOBILE__ = targetWindow.__OLIV_IS_MOBILE__;
  }

  // ── Search Overlay Control ──
  const ensureSearchBackdrop = () => {
    if (!doc.body) return null;
    let el = doc.getElementById('oliv-mobile-search-backdrop');
    if (!el) {
      el = doc.createElement('div');
      el.id = 'oliv-mobile-search-backdrop';
      el.setAttribute('aria-hidden', 'true');
      el.addEventListener('click', () => setSearchOpen(false));
      doc.body.appendChild(el);
    }
    return el;
  };

  const ensureSearchCloseButton = () => {
    const field = doc.querySelector?.('#gev-omnibar .omnibar-field');
    if (!field || doc.getElementById('oliv-mobile-search-close')) return;
    const btn = createOlivNode(doc, 'button');
    btn.id = 'oliv-mobile-search-close';
    btn.type = 'button';
    btn.setAttribute('aria-label', 'Close search'); // i18n-ignore: O.L.I.V. mobile UX
    btn.textContent = '×'; // i18n-ignore: O.L.I.V. mobile UX
    btn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      setSearchOpen(false);
    });
    field.appendChild(btn);
  };

  const setSearchOpen = (next) => {
    const want = Boolean(next) && isMobileViewport(targetWindow);
    searchOpen = want;
    if (!doc.body) return;
    doc.body.classList.toggle('oliv-mobile-search-open', want);
    if (want) {
      attributionOpen = false;
      doc.body.classList.remove('oliv-mobile-attribution-open');
      ensureSearchBackdrop();
      ensureSearchCloseButton();
      // Close any open bottom sheet so search takes clean focus.
      if (doc.body.hasAttribute('data-mobile-sheet')) {
        doc.getElementById('mobile-sheet-backdrop')?.click?.();
      }
      const input = doc.getElementById('gev-omnibar-input');
      if (input) {
        input.removeAttribute('tabindex');
        input.focus?.();
      }
    } else {
      const input = doc.getElementById('gev-omnibar-input');
      if (input) {
        input.blur?.();
      }
    }
    syncInputHints();
  };

  // ── Top HUD Search / Voice / Chat Triggers ──
  const ensureTopHudTriggers = () => {
    if (!doc.body || doc.getElementById('oliv-mobile-hud-triggers')) return;
    const wrap = doc.createElement('div');
    wrap.id = 'oliv-mobile-hud-triggers';
    wrap.setAttribute('role', 'group');
    wrap.setAttribute('aria-label', 'Search and assistant'); // i18n-ignore: O.L.I.V. mobile UX

    const searchBtn = createOlivNode(doc, 'button');
    searchBtn.id = 'oliv-mobile-search-trigger';
    searchBtn.type = 'button';
    searchBtn.className = 'oliv-hud-pill-btn';
    searchBtn.setAttribute('aria-label', 'Search places or layers'); // i18n-ignore: O.L.I.V. mobile UX
    const searchIcon = createOlivIconSpan(doc, 'search', 'oliv-svg-icon');
    const searchText = doc.createElement('span');
    searchText.textContent = 'Search'; // i18n-ignore: O.L.I.V. mobile UX
    searchBtn.append(searchIcon, searchText);
    searchBtn.addEventListener('click', () => setSearchOpen(!searchOpen));

    const voiceBtn = createOlivNode(doc, 'button');
    voiceBtn.id = 'oliv-mobile-voice-trigger';
    voiceBtn.type = 'button';
    voiceBtn.className = 'oliv-hud-pill-btn oliv-hud-pill-btn--icon';
    voiceBtn.setAttribute('aria-label', 'Voice command'); // i18n-ignore: O.L.I.V. mobile UX
    voiceBtn.innerHTML =
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"></rect><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"></path></svg>';
    voiceBtn.addEventListener('click', () => {
      setSearchOpen(false);
      if (doc.body?.hasAttribute('data-mobile-sheet')) {
        doc.getElementById('mobile-sheet-backdrop')?.click?.();
      }
      const targetBtn =
        doc.getElementById('gev-voice-button') ||
        doc.querySelector?.('#gev-omnibar .omnibar-mic');
      targetBtn?.click?.();
    });

    const chatBtn = createOlivNode(doc, 'button');
    chatBtn.id = 'oliv-mobile-chat-trigger';
    chatBtn.type = 'button';
    chatBtn.className = 'oliv-hud-pill-btn';
    chatBtn.setAttribute('aria-label', 'Open O.L.I.V. Chat'); // i18n-ignore: O.L.I.V. mobile UX
    const chatIcon = createOlivIconSpan(doc, 'sparkle', 'oliv-svg-icon');
    const chatText = doc.createElement('span');
    chatText.textContent = 'Ask'; // i18n-ignore: O.L.I.V. mobile UX
    chatBtn.append(chatIcon, chatText);
    chatBtn.addEventListener('click', () => {
      setSearchOpen(false);
      if (doc.body?.hasAttribute('data-mobile-sheet')) {
        doc.getElementById('mobile-sheet-backdrop')?.click?.();
      }
      doc.getElementById('gev-chat-button')?.click?.();
    });

    wrap.append(searchBtn, voiceBtn, chatBtn);
    doc.body.appendChild(wrap);
  };

  // ── Collapsed Timeline Pill (● LIVE · HH:MM UTC) ──
  const setTimelineExpanded = (next) => {
    timelineExpanded = Boolean(next) && isMobileViewport(targetWindow);
    doc.body?.classList?.toggle(
      'oliv-mobile-timeline-expanded',
      timelineExpanded,
    );
    const pill = doc.getElementById('oliv-mobile-timeline-pill');
    if (pill) {
      pill.setAttribute('aria-expanded', String(timelineExpanded));
      const caret = pill.querySelector('.oliv-tl-caret');
      if (caret) {
        caret.setAttribute('data-dir', timelineExpanded ? 'down' : 'up');
        const chevronPath = caret.querySelector?.('path');
        if (chevronPath) {
          chevronPath.setAttribute(
            'd',
            timelineExpanded ? 'M1 1.5L5 4.75L9 1.5' : 'M1 4.75L5 1.5L9 4.75',
          );
        }
      }
    }
  };

  const setAttrIfChanged = (el, name, value) => {
    if (el && el.getAttribute?.(name) !== value) {
      el.setAttribute(name, value);
    }
  };

  const removeAttrIfPresent = (el, name) => {
    if (el && el.hasAttribute?.(name)) {
      el.removeAttribute(name);
    }
  };

  const setTextIfChanged = (el, value) => {
    if (el && el.textContent !== value) {
      el.textContent = value;
    }
  };

  const toggleClassIfChanged = (el, cls, force) => {
    if (!el?.classList) return;
    const want = Boolean(force);
    if (el.classList.contains(cls) !== want) {
      el.classList.toggle(cls, want);
    }
  };

  let isSyncing = false;
  let observer = null;

  const setClockTimezone = async (nextMode) => {
    const normalized = nextMode === 'adelaide' ? 'adelaide' : 'utc';
    clockTzMode = normalized;
    try {
      targetWindow.localStorage?.setItem?.(CLOCK_TZ_STORAGE_KEY, normalized);
    } catch {
      /* localStorage optional */
    }
    const vault = targetWindow.olivVault || globalThis.olivVault;
    if (vault?.setPreference) {
      await vault.setPreference(CLOCK_TZ_PREF_ID, normalized).catch(() => null);
    }
    syncTimelinePill();
    syncExpandedTimelineHeaderSaSuffix();
    return clockTzMode;
  };

  const toggleClockTimezone = () =>
    setClockTimezone(clockTzMode === 'adelaide' ? 'utc' : 'adelaide');

  // Hydrate persisted clock timezone preference asynchronously from olivVault.
  const initialVault = targetWindow.olivVault || globalThis.olivVault;
  if (initialVault?.getPreference) {
    void initialVault
      .getPreference(CLOCK_TZ_PREF_ID, null)
      .then((stored) => {
        if (disposed || (stored !== 'utc' && stored !== 'adelaide')) return;
        if (stored !== clockTzMode) {
          clockTzMode = stored;
          syncTimelinePill();
          syncExpandedTimelineHeaderSaSuffix();
        }
      })
      .catch(() => {
        /* vault hydration optional */
      });
  }

  // Append ` · HH:MM ACDT/ACST` cleanly INSIDE `<time class="world-timeline-time">`
  // so the expanded timeline header pill reads `Dec 14 · 07:57 UTC · 18:27 ACDT`
  // with ZERO badge injected into the horizontal `.world-timeline-track` slider.
  const syncExpandedTimelineHeaderSaSuffix = () => {
    doc.getElementById('oliv-desktop-tz-toggle')?.remove?.();
    const timelineEl = doc.getElementById('world-timeline');
    if (!timelineEl) return;
    const timeEl = timelineEl.querySelector?.('time.world-timeline-time');
    if (!timeEl) return;
    let saSpan = timeEl.querySelector?.(':scope > .oliv-tl-sa-inline');
    if (!saSpan) {
      saSpan = doc.createElement('span');
      saSpan.className = 'oliv-tl-sa-inline';
      timeEl.appendChild(saSpan);
    }
    const refDate = extractTimelineDate(timelineEl);
    const sa = resolveAdelaideTime(refDate);
    setTextIfChanged(saSpan, formatExpandedSaSuffix(refDate));
    // i18n-ignore: O.L.I.V. South Australia timezone tooltip
    setAttrIfChanged(
      saSpan,
      'title',
      `Australia/Adelaide (${sa.utcOffsetLabel} ${sa.abbreviation})`,
    );
  };

  const syncTimelinePill = () => {
    if (!doc.body) return;
    const timelineEl = doc.getElementById('world-timeline');
    const hasTimeline = Boolean(timelineEl);
    toggleClassIfChanged(doc.body, 'oliv-has-timeline', hasTimeline);
    if (!hasTimeline && timelineExpanded) {
      setTimelineExpanded(false);
    }

    let pill = doc.getElementById('oliv-mobile-timeline-pill');
    if (!pill) {
      pill = createOlivNode(doc, 'button');
      pill.id = 'oliv-mobile-timeline-pill';
      pill.type = 'button';
      pill.setAttribute('aria-expanded', 'false');
      pill.setAttribute('aria-controls', 'world-timeline');
      pill.setAttribute('aria-label', 'Live clock and world timeline'); // i18n-ignore: O.L.I.V. mobile UX

      const dot = doc.createElement('span');
      dot.className = 'oliv-tl-dot is-live';
      dot.setAttribute('aria-hidden', 'true');
      const label = doc.createElement('span');
      label.className = 'oliv-tl-text';
      const tzChip = doc.createElement('span');
      tzChip.id = 'oliv-mobile-tz-toggle';
      tzChip.className = 'oliv-tl-tz-chip';
      tzChip.setAttribute('role', 'button');
      tzChip.setAttribute('tabindex', '0');
      tzChip.setAttribute(
        'aria-label',
        // i18n-ignore: O.L.I.V. South Australia timezone toggle
        'Toggle UTC and South Australia local time',
      );
      tzChip.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        void toggleClockTimezone();
      });
      tzChip.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          ev.stopPropagation();
          void toggleClockTimezone();
        }
      });
      const caret = doc.createElement('span');
      caret.className = 'oliv-tl-caret';
      caret.setAttribute('aria-hidden', 'true');
      caret.setAttribute('data-dir', 'up');
      if (typeof doc.createElementNS === 'function') {
        const svgNs = 'http://www.w3.org/2000/svg';
        const svg = doc.createElementNS(svgNs, 'svg');
        svg.setAttribute('viewBox', '0 0 10 6');
        svg.setAttribute('width', '9');
        svg.setAttribute('height', '6');
        svg.setAttribute('aria-hidden', 'true');
        const path = doc.createElementNS(svgNs, 'path');
        path.setAttribute('d', 'M1 4.75L5 1.5L9 4.75');
        path.setAttribute('fill', 'none');
        path.setAttribute('stroke', 'currentColor');
        path.setAttribute('stroke-width', '1.6');
        path.setAttribute('stroke-linecap', 'round');
        path.setAttribute('stroke-linejoin', 'round');
        svg.appendChild(path);
        caret.appendChild(svg);
      }
      pill.append(dot, label, tzChip, caret);
      pill.addEventListener('click', () => {
        if (doc.getElementById('world-timeline')) {
          setTimelineExpanded(!timelineExpanded);
        } else {
          void toggleClockTimezone();
        }
      });
      doc.body.appendChild(pill);
    }

    const live = hasTimeline ? isTimelineLive(timelineEl) : true;
    const singleClock = hasTimeline
      ? extractTimelineSingleClock(timelineEl, clockTzMode)
      : formatSingleClockTime(new Date(), clockTzMode);
    const dot = pill.querySelector('.oliv-tl-dot');
    const text = pill.querySelector('.oliv-tl-text');
    const tzChip = pill.querySelector('#oliv-mobile-tz-toggle');
    const caret = pill.querySelector('.oliv-tl-caret');
    toggleClassIfChanged(dot, 'is-live', live);
    // i18n-ignore: O.L.I.V. mobile UX
    setTextIfChanged(
      text,
      live ? `LIVE · ${singleClock.time}` : singleClock.time,
    );
    if (tzChip) {
      setAttrIfChanged(tzChip, 'data-tz-mode', singleClock.mode);
      setAttrIfChanged(
        tzChip,
        'aria-pressed',
        String(singleClock.mode === 'adelaide'),
      );
      setTextIfChanged(tzChip, singleClock.badge);
    }
    if (caret) {
      caret.hidden = !hasTimeline;
    }
    setAttrIfChanged(pill, 'data-has-timeline', String(hasTimeline));
    if (hasTimeline) {
      syncExpandedTimelineHeaderSaSuffix();
    }
  };

  // ── Compact ⓘ Attribution Button & Popover ──
  const setAttributionOpen = (next) => {
    attributionOpen = Boolean(next) && isMobileViewport(targetWindow);
    toggleClassIfChanged(
      doc.body,
      'oliv-mobile-attribution-open',
      attributionOpen,
    );
    const btn = doc.getElementById('oliv-mobile-attribution-btn');
    setAttrIfChanged(btn, 'aria-expanded', String(attributionOpen));
    if (attributionOpen) {
      const bodyEl = doc.querySelector(
        '#oliv-mobile-attribution-popover .oliv-attr-body',
      );
      setTextIfChanged(bodyEl, extractAttributionText(doc));
    }
  };

  const ensureAttributionControl = () => {
    if (!doc.body) return;
    if (!doc.getElementById('oliv-mobile-attribution-btn')) {
      const btn = createOlivNode(doc, 'button');
      btn.id = 'oliv-mobile-attribution-btn';
      btn.type = 'button';
      btn.setAttribute('aria-label', 'Data attribution'); // i18n-ignore: O.L.I.V. mobile UX
      btn.setAttribute('aria-expanded', 'false');
      btn.setAttribute('aria-controls', 'oliv-mobile-attribution-popover');
      btn.appendChild(createOlivIconSpan(doc, 'info', 'oliv-svg-icon'));
      btn.addEventListener('click', (event) => {
        event.stopPropagation();
        setAttributionOpen(!attributionOpen);
      });
      doc.body.appendChild(btn);
    }

    if (!doc.getElementById('oliv-mobile-attribution-popover')) {
      const pop = doc.createElement('div');
      pop.id = 'oliv-mobile-attribution-popover';
      pop.setAttribute('role', 'dialog');
      pop.setAttribute('aria-label', 'Map and data attribution'); // i18n-ignore: O.L.I.V. mobile UX

      const head = doc.createElement('div');
      head.className = 'oliv-attr-head';
      const title = doc.createElement('span');
      title.textContent = 'Data Attribution'; // i18n-ignore: O.L.I.V. mobile UX
      const closeBtn = createOlivNode(doc, 'button');
      closeBtn.type = 'button';
      closeBtn.className = 'oliv-attr-close';
      closeBtn.setAttribute('aria-label', 'Close attribution'); // i18n-ignore: O.L.I.V. mobile UX
      closeBtn.textContent = '×'; // i18n-ignore: O.L.I.V. mobile UX
      closeBtn.addEventListener('click', () => setAttributionOpen(false));
      head.append(title, closeBtn);

      const bodyText = doc.createElement('div');
      bodyText.className = 'oliv-attr-body';
      bodyText.textContent = extractAttributionText(doc);

      const sourcesBtn = createOlivNode(doc, 'button');
      sourcesBtn.type = 'button';
      sourcesBtn.className = 'oliv-attr-sources-btn';
      sourcesBtn.textContent = 'Full Data Sources'; // i18n-ignore: O.L.I.V. mobile UX
      sourcesBtn.addEventListener('click', () => {
        setAttributionOpen(false);
        doc.querySelector?.('#gev-credits .gev-credits-expand')?.click?.();
      });

      pop.append(head, bodyText, sourcesBtn);
      doc.body.appendChild(pop);
    }
  };

  // ── 4-Tab Bottom Navigation (Layers | Context | Tools | Visual) ──
  const dismissMobileToolsSheet = () => {
    setToolsTabActive(false);
    const layersBtn = doc.querySelector(
      '#mobile-tab-bar [data-mobile-sheet="layers"]',
    );
    if (doc.body?.getAttribute('data-mobile-sheet') === 'layers') {
      layersBtn?.click?.();
    }
  };

  /**
   * Phase 3B.2 — Shared single-drawer exclusivity coordinator:
   * Closes every competing floating O.L.I.V. drawer/modal except `exceptId`
   * AND auto-minimizes the mobile `Tools` sheet underneath so the upper 3D
   * globe remains unobstructed.
   */
  const closeCompetingDrawers = (exceptId = null) => {
    const keep = exceptId ? String(exceptId) : '';
    const controllerMap = [
      ['oliv-chronos-studio', () => targetWindow.olivChronosStudio?.close?.()],
      ['oliv-h3-vault-drawer', () => targetWindow.olivH3Vault?.closeDrawer?.()],
      [
        'oliv-h3-dossier-card',
        () => targetWindow.olivH3Vault?.closeDossier?.(),
      ],
      [
        'oliv-simulacrum-scrubber',
        () => targetWindow.olivSimulacrumScrubber?.close?.(),
      ],
      [
        'oliv-anomaly-hunter-drawer',
        () => targetWindow.olivAnomalyHunter?.close?.(),
      ],
      [
        'oliv-story-studio-drawer',
        () => targetWindow.olivStoryStudio?.close?.(),
      ],
      ['oliv-ontology-drawer', () => targetWindow.olivOntologyGraph?.close?.()],
      [
        'oliv-rf-spectrum-drawer',
        () => targetWindow.olivRfSpectrum?.closeDrawer?.(),
      ],
      ['oliv-quick-guide-modal', () => targetWindow.olivQuickGuide?.close?.()],
      ['oliv-omni-probe-drawer', () => targetWindow.olivOmniProbe?.close?.()],
      [
        'oliv-pins-manager-drawer',
        () => targetWindow.olivPinsManager?.close?.(),
      ],
      [
        'oliv-multihit-popover',
        () => targetWindow.olivMultiHit?.closePopover?.(),
      ],
      ['oliv-diagnostics-modal', () => targetWindow.olivDiagnostics?.close?.()],
    ];
    for (const [id, fn] of controllerMap) {
      if (id === keep) continue;
      try {
        fn();
      } catch {
        /* non-fatal */
      }
      const el = doc.getElementById(id);
      if (el) el.hidden = true;
    }
    const auxiliaryIds = [
      'oliv-waypoint-popover',
      'oliv-pin-coord-modal',
      'oliv-pin-longpress-pill',
      'oliv-pin-longpress-target',
      'oliv-crest-menu',
    ];
    for (const id of auxiliaryIds) {
      if (id === keep) continue;
      const el = doc.getElementById(id);
      if (el) el.hidden = true;
    }
    if (
      doc.body?.getAttribute('data-oliv-tools-tab') === 'true' ||
      doc.body?.getAttribute('data-mobile-sheet') === 'layers'
    ) {
      dismissMobileToolsSheet();
    }
  };
  targetWindow.__olivCloseCompetingDrawers = closeCompetingDrawers;

  const ensureToolsChronosLauncher = () => {
    const stack = doc.getElementById('left-panel-stack');
    if (!stack || doc.getElementById('oliv-tools-chronos-launcher')) return;
    const btn = createOlivNode(doc, 'button');
    btn.id = 'oliv-tools-chronos-launcher';
    btn.type = 'button';
    btn.setAttribute('aria-label', 'Open Chronos & Ophis Studio'); // i18n-ignore: O.L.I.V. mobile UX
    const titleSpan = doc.createElement('span');
    titleSpan.textContent = 'Chronos & Ophis Studio'; // i18n-ignore: O.L.I.V. mobile UX
    const badgeSpan = doc.createElement('span');
    badgeSpan.style.color = '#d4af37';
    badgeSpan.textContent = '8 ENG · OPEN'; // i18n-ignore: O.L.I.V. mobile UX
    btn.append(titleSpan, badgeSpan);
    btn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      dismissMobileToolsSheet();
      void targetWindow.olivChronosStudio?.open?.();
    });
    const utilities = doc.getElementById('utilities-panel');
    const insertLauncher = (node) => {
      if (utilities && utilities.parentNode === stack) {
        stack.insertBefore(node, utilities);
      } else {
        stack.prepend(node);
      }
    };
    insertLauncher(btn);

    let grid = doc.getElementById('oliv-tools-secondary-grid');
    if (!grid) {
      grid = createOlivNode(doc, 'div');
      grid.id = 'oliv-tools-secondary-grid';
      grid.setAttribute('role', 'group');
      grid.setAttribute('aria-label', 'O.L.I.V. Intelligence Launchers'); // i18n-ignore: O.L.I.V. mobile UX
      insertLauncher(grid);
    }

    const addGridLauncher = (
      id,
      label,
      badge,
      badgeColor,
      ariaLabel,
      onClick,
    ) => {
      if (doc.getElementById(id)) return;
      const itemBtn = createOlivNode(doc, 'button');
      itemBtn.id = id;
      itemBtn.type = 'button';
      itemBtn.setAttribute('aria-label', ariaLabel);
      const tSpan = doc.createElement('span');
      tSpan.textContent = label;
      const bSpan = doc.createElement('span');
      bSpan.style.color = badgeColor;
      bSpan.textContent = badge;
      itemBtn.append(tSpan, bSpan);
      itemBtn.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        dismissMobileToolsSheet();
        void onClick();
      });
      grid.appendChild(itemBtn);
    };

    addGridLauncher(
      'oliv-tools-place-pin-launcher',
      '+ Place Pin', // i18n-ignore: O.L.I.V. mobile UX
      'PIN', // i18n-ignore: O.L.I.V. mobile UX
      '#00e5ff',
      'Place Pin on Map', // i18n-ignore: O.L.I.V. mobile UX
      () => targetWindow.olivPlacePin?.enterReticleMode?.(),
    );
    addGridLauncher(
      'oliv-tools-omni-probe-launcher',
      'Omni-Probe', // i18n-ignore: O.L.I.V. mobile UX
      'H3', // i18n-ignore: O.L.I.V. mobile UX
      '#d4af37',
      'Open Universal Omni-Probe', // i18n-ignore: O.L.I.V. mobile UX
      () => targetWindow.olivOmniProbe?.inspectCameraCenter?.(),
    );
    addGridLauncher(
      'oliv-tools-h3-vault-launcher',
      'H3 Archive Vault', // i18n-ignore: O.L.I.V. mobile UX
      '206', // i18n-ignore: O.L.I.V. mobile UX
      '#00e5ff',
      'Open H3 Historical Archive Vault', // i18n-ignore: O.L.I.V. mobile UX
      () => targetWindow.olivH3Vault?.openDrawer?.(),
    );
    addGridLauncher(
      'oliv-tools-scrubber-launcher',
      '4D Scrubber', // i18n-ignore: O.L.I.V. mobile UX
      '2E-T', // i18n-ignore: O.L.I.V. mobile UX
      '#d4af37',
      'Open 4D Dual-Cursor Scrubber', // i18n-ignore: O.L.I.V. mobile UX
      () => targetWindow.olivSimulacrumScrubber?.open?.(),
    );
    addGridLauncher(
      'oliv-tools-anomaly-launcher',
      'Anomaly Hunter', // i18n-ignore: O.L.I.V. mobile UX
      '13F', // i18n-ignore: O.L.I.V. mobile UX
      '#22c55e',
      'Open 13-Feed Anomaly Hunter', // i18n-ignore: O.L.I.V. mobile UX
      () => targetWindow.olivAnomalyHunter?.open?.(),
    );
    addGridLauncher(
      'oliv-tools-blackbox-launcher',
      '4D Black-Box', // i18n-ignore: O.L.I.V. mobile UX
      '60FPS', // i18n-ignore: O.L.I.V. mobile UX
      '#f43f5e',
      'Open 4D Black-Box Story Studio', // i18n-ignore: O.L.I.V. mobile UX
      () => targetWindow.olivStoryStudio?.open?.(),
    );
    addGridLauncher(
      'oliv-tools-ontology-launcher',
      'Ontology Graph', // i18n-ignore: O.L.I.V. mobile UX
      'LINK', // i18n-ignore: O.L.I.V. mobile UX
      '#a855f7',
      'Open Object Ontology Graph', // i18n-ignore: O.L.I.V. mobile UX
      () => targetWindow.olivOntologyGraph?.open?.(),
    );
    addGridLauncher(
      'oliv-tools-quick-guide-launcher',
      'Quick Guide & Demos', // i18n-ignore: O.L.I.V. mobile UX
      '?', // i18n-ignore: O.L.I.V. mobile UX
      '#fde68a',
      'Open Quick Guide and 1-Tap Demo Presets', // i18n-ignore: O.L.I.V. mobile UX
      () => targetWindow.olivQuickGuide?.open?.('overview'),
    );
  };

  const expandFirstToolsPanel = () => {
    ensureToolsChronosLauncher();
    const utilities = doc.getElementById('utilities-panel');
    const scene = doc.getElementById('scene-panel');
    const utilCollapsed = utilities?.classList?.contains('collapsed');
    const sceneCollapsed = scene?.classList?.contains('collapsed');
    if (utilities && utilCollapsed && (!scene || sceneCollapsed)) {
      utilities
        .querySelector?.('.panel-collapse-btn[aria-expanded="false"]')
        ?.click?.();
    }
  };

  const setToolsTabActive = (active) => {
    if (!doc.body) return;
    if (active) {
      ensureToolsChronosLauncher();
      setAttrIfChanged(doc.body, 'data-oliv-tools-tab', 'true');
    } else {
      removeAttrIfPresent(doc.body, 'data-oliv-tools-tab');
    }
    syncTabBarStates();
  };

  const syncTabBarStates = () => {
    const bar = doc.getElementById('mobile-tab-bar');
    if (!bar || !doc.body) return;
    const currentSheet = doc.body.getAttribute('data-mobile-sheet');
    if (currentSheet !== 'layers') {
      removeAttrIfPresent(doc.body, 'data-oliv-tools-tab');
    }
    const toolsActive =
      currentSheet === 'layers' &&
      doc.body.getAttribute('data-oliv-tools-tab') === 'true';

    // Relabel `more` tab -> `Visual` with tune icon.
    const moreBtn = bar.querySelector('[data-mobile-sheet="more"]');
    if (moreBtn) {
      const label = moreBtn.querySelector('.mobile-tab-label');
      setTextIfChanged(label, 'Visual'); // i18n-ignore: O.L.I.V. mobile UX
      const icon = moreBtn.querySelector('.mobile-tab-icon');
      setTextIfChanged(icon, 'tune'); // i18n-ignore: O.L.I.V. mobile UX
    }

    // Ensure `Tools` tab sits cleanly between `Context` and `Visual`.
    let toolsBtn = bar.querySelector('[data-oliv-sheet="tools"]');
    if (!toolsBtn) {
      toolsBtn = createOlivNode(doc, 'button');
      toolsBtn.type = 'button';
      toolsBtn.className = 'mobile-tab';
      toolsBtn.setAttribute('data-oliv-sheet', 'tools');
      toolsBtn.setAttribute('aria-expanded', 'false');

      const icon = createOlivIconSpan(
        doc,
        'tools',
        'oliv-svg-icon mobile-tab-icon',
      );

      const label = doc.createElement('span');
      label.className = 'mobile-tab-label';
      label.textContent = 'Tools'; // i18n-ignore: O.L.I.V. mobile UX

      toolsBtn.append(icon, label);
      toolsBtn.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        const sheetNow = doc.body.getAttribute('data-mobile-sheet');
        const wasTools =
          sheetNow === 'layers' &&
          doc.body.getAttribute('data-oliv-tools-tab') === 'true';
        const layersBtn = doc.querySelector(
          '#mobile-tab-bar [data-mobile-sheet="layers"]',
        );
        if (wasTools) {
          setToolsTabActive(false);
          layersBtn?.click?.();
        } else {
          if (sheetNow !== 'layers') {
            layersBtn?.click?.();
          }
          setToolsTabActive(true);
          queueMicrotask(expandFirstToolsPanel);
        }
      });

      if (moreBtn) {
        bar.insertBefore(toolsBtn, moreBtn);
      } else {
        bar.appendChild(toolsBtn);
      }
    }

    const layersBtn = bar.querySelector('[data-mobile-sheet="layers"]');
    setAttrIfChanged(
      layersBtn,
      'aria-expanded',
      String(currentSheet === 'layers' && !toolsActive),
    );
    setAttrIfChanged(toolsBtn, 'aria-expanded', String(toolsActive));
  };

  // ── Sheet Snap States (45dvh / 85dvh) ──
  const setSheetSnap = (snap) => {
    sheetSnap = snap === 'full' ? 'full' : 'half';
    setAttrIfChanged(doc.body, 'data-oliv-sheet-snap', sheetSnap);
    for (const handle of doc.querySelectorAll?.('.oliv-sheet-snap-handle') ||
      []) {
      setAttrIfChanged(
        handle,
        'aria-label',
        // i18n-ignore: O.L.I.V. mobile UX
        sheetSnap === 'full'
          ? 'Collapse sheet to half height'
          : 'Expand sheet height',
      );
      setAttrIfChanged(handle, 'aria-expanded', String(sheetSnap === 'full'));
    }
  };

  const ensureSheetSnapHandles = () => {
    for (const railId of ['left-panel-stack', 'right-context-rail']) {
      const rail = doc.getElementById(railId);
      if (!rail || rail.querySelector(':scope > .oliv-sheet-snap-handle'))
        continue;
      const handle = createOlivNode(doc, 'button');
      handle.type = 'button';
      handle.className = 'oliv-sheet-snap-handle';
      handle.setAttribute('aria-label', 'Expand sheet height'); // i18n-ignore: O.L.I.V. mobile UX
      handle.setAttribute('aria-expanded', 'false');

      let dragStartY = null;
      let dragged = false;

      handle.addEventListener('pointerdown', (event) => {
        dragStartY = event.clientY;
        dragged = false;
      });
      handle.addEventListener('pointermove', (event) => {
        if (dragStartY === null) return;
        const delta = event.clientY - dragStartY;
        if (Math.abs(delta) < 24) return;
        dragged = true;
        if (delta < -24) {
          setSheetSnap('full');
          dragStartY = null;
        } else if (delta > 28) {
          if (sheetSnap === 'full') {
            setSheetSnap('half');
          } else {
            doc.getElementById('mobile-sheet-backdrop')?.click?.();
          }
          dragStartY = null;
        }
      });
      handle.addEventListener('pointerup', () => {
        dragStartY = null;
      });
      handle.addEventListener('pointercancel', () => {
        dragStartY = null;
      });
      handle.addEventListener('click', () => {
        if (dragged) {
          dragged = false;
          return;
        }
        setSheetSnap(sheetSnap === 'full' ? 'half' : 'full');
      });

      rail.insertBefore(handle, rail.firstChild);
    }
    if (doc.body && !doc.body.hasAttribute('data-oliv-sheet-snap')) {
      setSheetSnap(sheetSnap);
    }
  };

  // ── Layers "Active Only" Quick Filter & WebUSB Hide ──
  const syncLayersFilter = () => {
    const dataPanel = doc.getElementById('data-panel');
    const togglesRoot = doc.getElementById('data-toggles');
    if (!dataPanel || !togglesRoot) return;

    if (!doc.getElementById('oliv-mobile-layers-bar')) {
      const bar = doc.createElement('div');
      bar.id = 'oliv-mobile-layers-bar';

      const chip = createOlivNode(doc, 'button');
      chip.id = 'oliv-active-only-chip';
      chip.type = 'button';
      chip.setAttribute('aria-pressed', String(activeOnlyEnabled));
      chip.textContent = 'Active Only'; // i18n-ignore: O.L.I.V. mobile UX
      chip.addEventListener('click', () => {
        activeOnlyEnabled = !activeOnlyEnabled;
        syncLayersFilter();
      });

      bar.appendChild(chip);
      togglesRoot.parentElement?.insertBefore(bar, togglesRoot);
    }

    let emptyNote = dataPanel.querySelector('.oliv-layers-empty-note');
    if (!emptyNote) {
      emptyNote = doc.createElement('p');
      emptyNote.className = 'oliv-layers-empty-note';
      emptyNote.setAttribute('data-visible', 'false');
      const emptyMessage =
        'No active layers. Tap Active Only to view all layers.'; // i18n-ignore: O.L.I.V. mobile UX
      emptyNote.textContent = emptyMessage;
      togglesRoot.parentElement?.insertBefore(
        emptyNote,
        togglesRoot.nextSibling,
      );
    }

    setAttrIfChanged(
      dataPanel,
      'data-oliv-active-only',
      String(activeOnlyEnabled),
    );
    const chip = doc.getElementById('oliv-active-only-chip');
    const noWebUsb = doc.body?.getAttribute('data-oliv-no-webusb') === 'true';

    let activeCount = 0;
    const children = [...(togglesRoot.children || [])];
    let currentHeading = null;
    let headingHasVisibleRow = false;

    const flushHeading = () => {
      if (!currentHeading) return;
      if (activeOnlyEnabled && !headingHasVisibleRow) {
        setAttrIfChanged(currentHeading, 'data-oliv-filtered-out', 'true');
      } else {
        removeAttrIfPresent(currentHeading, 'data-oliv-filtered-out');
      }
    };

    for (const child of children) {
      if (child.classList?.contains('data-layer-group-heading')) {
        flushHeading();
        currentHeading = child;
        headingHasVisibleRow = false;
        continue;
      }
      if (child.classList?.contains('data-toggle-row')) {
        const layerId = child.getAttribute('data-layer-id');
        if (
          noWebUsb &&
          layerId === 'local-adsb' &&
          isMobileViewport(targetWindow)
        ) {
          setAttrIfChanged(child, 'data-oliv-filtered-out', 'true');
          continue;
        }
        const active = isLayerRowActive(child);
        if (active) activeCount += 1;
        if (activeOnlyEnabled && !active) {
          setAttrIfChanged(child, 'data-oliv-filtered-out', 'true');
        } else {
          removeAttrIfPresent(child, 'data-oliv-filtered-out');
          headingHasVisibleRow = true;
        }
      }
    }
    flushHeading();

    if (chip) {
      setAttrIfChanged(chip, 'aria-pressed', String(activeOnlyEnabled));
      // i18n-ignore: O.L.I.V. mobile UX
      setTextIfChanged(
        chip,
        activeCount > 0 ? `Active Only · ${activeCount}` : 'Active Only',
      );
    }
    setAttrIfChanged(
      emptyNote,
      'data-visible',
      String(activeOnlyEnabled && activeCount === 0),
    );
  };

  // ── Keyboard Hints & Chat / Voice State Sync ──
  const syncInputHints = () => {
    const mobile = isMobileViewport(targetWindow);
    const omnibarInput = doc.getElementById('gev-omnibar-input');
    if (omnibarInput) {
      setAttrIfChanged(omnibarInput, 'enterkeyhint', 'search');
      if (mobile) {
        setAttrIfChanged(omnibarInput, 'inputmode', 'search');
        if (!searchOpen) {
          setAttrIfChanged(omnibarInput, 'tabindex', '-1');
        } else if (omnibarInput.getAttribute('tabindex') === '-1') {
          omnibarInput.removeAttribute('tabindex');
        }
      } else if (omnibarInput.getAttribute('tabindex') === '-1') {
        omnibarInput.removeAttribute('tabindex');
      }
    }

    const chatInput = doc.getElementById('gev-chat-input');
    setAttrIfChanged(chatInput, 'enterkeyhint', 'send');
  };

  const syncChatAndVoiceState = () => {
    if (!doc.body) return;
    const mobile = isMobileViewport(targetWindow);
    const chatPanel = doc.getElementById('gev-chat-panel');
    const voiceCtrl = doc.getElementById('gev-voice-control');
    const dataLibrary = doc.getElementById('data-library');
    const keySetup = doc.getElementById('key-setup');
    const chatOpen =
      mobile &&
      Boolean(chatPanel) &&
      !chatPanel.hidden &&
      chatPanel.getAttribute('data-minimized') !== 'true';
    const dataLibraryOpen =
      mobile && Boolean(dataLibrary?.hasAttribute?.('open'));
    const keySetupOpen =
      mobile &&
      Boolean(keySetup) &&
      !keySetup.hidden &&
      !keySetup.hasAttribute('hidden');
    const voiceActive = mobile && !chatOpen && isVoiceSessionActive(voiceCtrl);

    const wasChatOpen = doc.body.classList.contains('oliv-mobile-chat-open');
    const wasLibraryOpen = doc.body.classList.contains(
      'oliv-mobile-library-open',
    );
    const wasKeySetupOpen = doc.body.classList.contains(
      'oliv-mobile-keysetup-open',
    );
    toggleClassIfChanged(doc.body, 'oliv-mobile-chat-open', chatOpen);
    toggleClassIfChanged(doc.body, 'oliv-mobile-library-open', dataLibraryOpen);
    toggleClassIfChanged(doc.body, 'oliv-mobile-keysetup-open', keySetupOpen);
    toggleClassIfChanged(doc.body, 'oliv-mobile-voice-active', voiceActive);

    if (
      (chatOpen && !wasChatOpen) ||
      (dataLibraryOpen && !wasLibraryOpen) ||
      (keySetupOpen && !wasKeySetupOpen)
    ) {
      if (searchOpen) setSearchOpen(false);
      if (attributionOpen) setAttributionOpen(false);
    }
  };

  // ── Master Sync ──
  const sync = () => {
    syncScheduled = false;
    if (disposed || !doc.body || isSyncing) return;
    isSyncing = true;
    try {
      ensureStylesheet();

      const mobile = isMobileViewport(targetWindow);
      toggleClassIfChanged(doc.body, 'oliv-mobile', mobile);

      const hasWebUsb = typeof targetWindow.navigator?.usb !== 'undefined';
      if (!hasWebUsb) {
        setAttrIfChanged(doc.body, 'data-oliv-no-webusb', 'true');
      } else {
        removeAttrIfPresent(doc.body, 'data-oliv-no-webusb');
      }

      if (!mobile) {
        if (searchOpen) {
          searchOpen = false;
          toggleClassIfChanged(doc.body, 'oliv-mobile-search-open', false);
        }
        if (attributionOpen) {
          attributionOpen = false;
          toggleClassIfChanged(doc.body, 'oliv-mobile-attribution-open', false);
        }
        toggleClassIfChanged(doc.body, 'oliv-mobile-chat-open', false);
        toggleClassIfChanged(doc.body, 'oliv-mobile-library-open', false);
        toggleClassIfChanged(doc.body, 'oliv-mobile-keysetup-open', false);
        toggleClassIfChanged(doc.body, 'oliv-mobile-voice-active', false);
        toggleClassIfChanged(doc.body, 'oliv-mobile-timeline-expanded', false);
        removeAttrIfPresent(doc.body, 'data-oliv-orbital-declutter');
        syncExpandedTimelineHeaderSaSuffix();
        syncInputHints();
        syncAllCesiumViewers();
        return;
      }

      ensureTopHudTriggers();
      ensureSearchBackdrop();
      ensureSearchCloseButton();
      ensureAttributionControl();
      ensureSheetSnapHandles();
      syncTabBarStates();
      syncLayersFilter();
      syncTimelinePill();
      syncChatAndVoiceState();
      syncInputHints();
    } finally {
      observer?.takeRecords?.();
      isSyncing = false;
    }
  };

  const scheduleSync = () => {
    if (disposed || syncScheduled || isSyncing) return;
    syncScheduled = true;
    queueMicrotask(sync);
  };

  // ── Capture-Phase Mobile Keyboard & Place Submit Handlers ──
  listen(
    doc,
    'input',
    (event) => {
      if (event.target?.id === 'gev-omnibar-input') {
        lastOmnibarInputAt = Date.now();
      }
    },
    true,
  );

  listen(
    doc,
    'keydown',
    (event) => {
      if (!isMobileViewport(targetWindow)) return;
      const target = event.target;
      if (!target) return;

      // Prevent unintended Tab / Next focus jumps from search or chat inputs on mobile.
      if (
        event.key === 'Tab' &&
        (target.id === 'gev-omnibar-input' || target.id === 'gev-chat-input')
      ) {
        event.preventDefault();
        return;
      }

      if (
        target.id === 'gev-omnibar-input' &&
        event.key === 'Escape' &&
        searchOpen
      ) {
        setSearchOpen(false);
        return;
      }

      // On mobile search submit: prefer the primary "Go to ..." / resolved place
      // suggestion cleanly instead of misfiring a premature "Location not found" toast
      // while Photon suggestions are still debouncing.
      if (
        target.id === 'gev-omnibar-input' &&
        event.key === 'Enter' &&
        !event.isComposing &&
        event.keyCode !== 229 &&
        !event.shiftKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey
      ) {
        const queryText = String(target.value || '').trim();
        if (!queryText || queryText.startsWith('>')) return;

        const listEl = doc.getElementById('gev-omnibar-list');
        const placeRowNow = pickPrimaryOmnibarPlaceRow(listEl);
        const recentlyTyped =
          Date.now() - lastOmnibarInputAt < OMNIBAR_PLACE_WAIT_MS;
        const isBusy = target.getAttribute('aria-busy') === 'true';

        if (!placeRowNow && !recentlyTyped && !isBusy) {
          return;
        }

        event.preventDefault();
        event.stopImmediatePropagation();

        if (pendingPlaceTimer !== null) {
          clearTimeout(pendingPlaceTimer);
          pendingPlaceTimer = null;
        }

        const commitPlace = () => {
          pendingPlaceTimer = null;
          const latestList = doc.getElementById('gev-omnibar-list');
          const bestPlace = pickPrimaryOmnibarPlaceRow(latestList);
          const fallbackRow =
            latestList?.querySelector?.(
              'li.omnibar-item[aria-selected="true"]:not([aria-disabled="true"])',
            ) ||
            latestList?.querySelector?.(
              'li.omnibar-item:not([aria-disabled="true"])',
            );
          const chosen = bestPlace || fallbackRow;
          if (chosen) {
            chosen.click?.();
            setSearchOpen(false);
          }
        };

        // If a resolved geocoder place is already present, fire immediately.
        if (hasResolvedPlaceRow(listEl)) {
          commitPlace();
          return;
        }

        // Wait briefly for Photon suggestions to settle (max ~380ms) before picking
        // the resolved place or primary "Go to ..." row.
        const startedAt = Date.now();
        const waitForPlace = () => {
          if (disposed) return;
          const latestList = doc.getElementById('gev-omnibar-list');
          const busyNow = target.getAttribute('aria-busy') === 'true';
          if (
            hasResolvedPlaceRow(latestList) ||
            (!busyNow && Date.now() - startedAt >= OMNIBAR_PLACE_WAIT_MS)
          ) {
            commitPlace();
            return;
          }
          if (Date.now() - startedAt >= OMNIBAR_PLACE_WAIT_MS + 250) {
            commitPlace();
            return;
          }
          pendingPlaceTimer = setTimeout(waitForPlace, OMNIBAR_POLL_MS);
        };
        pendingPlaceTimer = setTimeout(waitForPlace, OMNIBAR_POLL_MS);
      }
    },
    true,
  );

  // Capture-phase clicks:
  //  - Clicking Layers while Tools is open switches seamlessly to Layers instead of closing.
  //  - Clicking an omnibar item closes our mobile search overlay cleanly.
  //  - Clicking outside the attribution popover closes it.
  listen(
    doc,
    'click',
    (event) => {
      const target = event.target;
      if (!target) return;

      if (
        attributionOpen &&
        !target.closest?.('#oliv-mobile-attribution-popover') &&
        !target.closest?.('#oliv-mobile-attribution-btn')
      ) {
        setAttributionOpen(false);
      }

      if (isMobileViewport(targetWindow)) {
        const layersBtn = target.closest?.(
          '#mobile-tab-bar [data-mobile-sheet="layers"]',
        );
        if (
          layersBtn &&
          doc.body?.getAttribute('data-mobile-sheet') === 'layers' &&
          doc.body?.getAttribute('data-oliv-tools-tab') === 'true'
        ) {
          event.preventDefault();
          event.stopImmediatePropagation();
          setToolsTabActive(false);
          return;
        }

        const otherTab = target.closest?.(
          '#mobile-tab-bar [data-mobile-sheet]:not([data-mobile-sheet="layers"])',
        );
        if (otherTab && doc.body?.hasAttribute('data-oliv-tools-tab')) {
          doc.body.removeAttribute('data-oliv-tools-tab');
        }

        if (target.id === 'mobile-sheet-backdrop') {
          doc.body?.removeAttribute('data-oliv-tools-tab');
        }

        if (
          searchOpen &&
          target.closest?.(
            '#gev-omnibar .omnibar-item, #gev-omnibar .omnibar-strip__chip',
          )
        ) {
          queueMicrotask(() => setSearchOpen(false));
        }
      }
    },
    true,
  );

  // Media query listener for clean mobile <-> desktop transitions.
  const media =
    typeof targetWindow.matchMedia === 'function'
      ? targetWindow.matchMedia(MOBILE_MEDIA_QUERY)
      : null;
  if (media) {
    const onMediaChange = () => {
      sync();
      syncAllCesiumViewers();
    };
    if (typeof media.addEventListener === 'function') {
      media.addEventListener('change', onMediaChange);
      removers.push(() => media.removeEventListener('change', onMediaChange));
    }
  }
  listen(targetWindow, 'resize', () => {
    scheduleSync();
    syncAllCesiumViewers();
  });

  // Observe DOM mutations so Vue re-renders (tabs, chat/library open/close,
  // voice status changes, timeline ticks, layer toggle updates, omnibar mounts)
  // stay continuously synced.
  const ObserverCtor = targetWindow.MutationObserver;
  if (typeof ObserverCtor === 'function' && doc.documentElement) {
    observer = new ObserverCtor((mutations) => {
      if (isSyncing) return;
      for (const m of mutations) {
        const targetId = m.target?.id || '';
        if (targetId.startsWith('oliv-')) continue;
        if (
          m.type === 'childList' ||
          (m.type === 'attributes' &&
            (m.attributeName === 'hidden' ||
              m.attributeName === 'open' ||
              m.attributeName === 'class' ||
              m.attributeName === 'data-mobile-sheet' ||
              m.attributeName === 'data-chat-open' ||
              m.attributeName === 'data-assistant-mode' ||
              m.attributeName === 'data-status' ||
              m.attributeName === 'data-minimized' ||
              m.attributeName === 'datetime' ||
              m.attributeName === 'aria-pressed'))
        ) {
          scheduleSync();
          return;
        }
      }
    });
    observer.observe(doc.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        'hidden',
        'open',
        'class',
        'data-mobile-sheet',
        'data-chat-open',
        'data-assistant-mode',
        'data-status',
        'data-minimized',
        'datetime',
        'aria-pressed',
      ],
    });
  }

  const setI =
    typeof targetWindow.setInterval === 'function'
      ? targetWindow.setInterval.bind(targetWindow)
      : setInterval;
  const clearI =
    typeof targetWindow.clearInterval === 'function'
      ? targetWindow.clearInterval.bind(targetWindow)
      : clearInterval;
  const clockTicker = setI(() => {
    if (
      disposed ||
      doc.visibilityState === 'hidden' ||
      doc.documentElement?.getAttribute?.('data-oliv-hibernated') === 'true'
    ) {
      return;
    }
    if (isMobileViewport(targetWindow)) {
      syncTimelinePill();
    }
  }, 15_000);
  clockTicker?.unref?.();

  let cctvViewshedSelected = false;
  const isInteractiveUndoToastVisible = () => {
    const toast = doc.getElementById('toast');
    if (!toast || toast.hidden) return false;
    const hasVisibleClass = Boolean(toast.classList?.contains?.('visible'));
    const cs = targetWindow.getComputedStyle?.(toast);
    if (
      !hasVisibleClass &&
      cs &&
      (cs.display === 'none' || cs.visibility === 'hidden')
    ) {
      return false;
    }
    const isShown =
      hasVisibleClass ||
      toast.style?.opacity === '1' ||
      (cs && Number(cs.opacity) > 0.05);
    if (!isShown) return false;
    const txt = String(toast.textContent || '').toUpperCase();
    const hasUndoBtn = Boolean(
      toast.classList?.contains?.('has-action') ||
      toast.querySelector?.('button') ||
      txt.includes('UNDO') ||
      txt.includes('DISTRICT VIEW') ||
      txt.includes('CONTINENTAL VIEW') ||
      txt.includes('LOCAL VIEW'),
    );
    return hasUndoBtn;
  };
  const syncCctvViewshedToastTuck = () => {
    if (!doc.body) return;
    const slottedCctvTools = doc.querySelector?.(
      '#cctv-tools-slot #cctv-tools',
    );
    const cctvTools = slottedCctvTools || doc.getElementById('cctv-tools');
    const isParkedHome = Boolean(cctvTools?.closest?.('.cctv-tools-home'));
    const cctvToolsVisible = Boolean(
      cctvTools &&
      !isParkedHome &&
      !cctvTools.hidden &&
      cctvTools.getAttribute?.('aria-hidden') !== 'true' &&
      cctvTools.style?.display !== 'none',
    );
    const active = Boolean(
      cctvViewshedSelected ||
      cctvToolsVisible ||
      doc.querySelector?.('[data-cctv-viewshed-active="true"]'),
    );
    if (active) {
      doc.body.dataset.olivCctvViewshedActive = 'true';
    } else {
      delete doc.body.dataset.olivCctvViewshedActive;
    }
    // Phase 3B.2 (1F): Detect active stock Undo toast (`DISTRICT VIEW` /
    // `CONTINENTAL VIEW` with `Undo` button) and hide overlapping background
    // `LOADING` / `REFRESHING` / `SYNCING FLOW` status pills.
    if (isInteractiveUndoToastVisible()) {
      doc.body.dataset.olivUndoToastActive = 'true';
    } else {
      delete doc.body.dataset.olivUndoToastActive;
    }
    // Tag any live LOADING / REFRESHING LIVE DATA / SYNCING FLOW top-left status toast nodes
    const candidates = doc.querySelectorAll?.(
      '#global-loading-status, #cctv-sync-chip, #traffic-sync-chip, .loading-status, .status-toast, .sync-status-pill, [role="status"]',
    );
    if (candidates) {
      for (const node of candidates) {
        if (node.id === 'toast') continue;
        const txt = String(node.textContent || '')
          .trim()
          .toUpperCase();
        if (
          txt.includes('REFRESHING') ||
          txt.includes('SYNCING FLOW') ||
          txt.includes('LOADING')
        ) {
          node.setAttribute('data-oliv-sync-toast', 'true');
        }
      }
    }
  };
  let undoToastObserver = null;
  const attachUndoToastObserver = () => {
    const ObserverCtor =
      targetWindow.MutationObserver || globalThis.MutationObserver;
    if (typeof ObserverCtor !== 'function' || undoToastObserver) return;
    const toastNode = doc.getElementById('toast');
    const targetNode = toastNode || doc.body;
    if (!targetNode) return;
    undoToastObserver = new ObserverCtor(() => {
      syncCctvViewshedToastTuck();
    });
    try {
      undoToastObserver.observe(targetNode, {
        attributes: true,
        attributeFilter: ['class', 'style', 'hidden'],
        childList: true,
        subtree: !toastNode,
      });
    } catch {
      /* mock DOM may omit observe */
    }
  };
  attachUndoToastObserver();
  targetWindow.__OLIV_SYNC_TOP_LEFT_TOASTS__ = syncCctvViewshedToastTuck;
  targetWindow.__OLIV_SYNC_ACTIVE_ONLY__ = syncLayersFilter;
  listen(targetWindow, 'oliv:layer-toggle', () => {
    syncLayersFilter();
  });
  listen(targetWindow, 'oliv:layers-state-sync', () => {
    syncLayersFilter();
  });
  listen(targetWindow, 'gev:entity-selected', (ev) => {
    const lid = String(
      ev?.detail?.layerId || ev?.detail?.layer || ev?.detail?.kind || '',
    ).toLowerCase();
    cctvViewshedSelected = lid.includes('cctv') || lid.includes('camera');
    syncCctvViewshedToastTuck();
  });
  listen(targetWindow, 'gev:cctv-selected', () => {
    cctvViewshedSelected = true;
    syncCctvViewshedToastTuck();
  });
  listen(targetWindow, 'gev:entity-selection-cleared', () => {
    cctvViewshedSelected = false;
    syncCctvViewshedToastTuck();
  });
  listen(targetWindow, 'gev:cctv-cleared', () => {
    cctvViewshedSelected = false;
    syncCctvViewshedToastTuck();
  });

  if (doc.readyState === 'loading') {
    listen(
      doc,
      'DOMContentLoaded',
      () => {
        sync();
        syncCctvViewshedToastTuck();
      },
      { once: true },
    );
  } else {
    sync();
    syncCctvViewshedToastTuck();
  }

  const controller = {
    sync: () => {
      sync();
      syncCctvViewshedToastTuck();
    },
    setCctvViewshedActive: (active) => {
      cctvViewshedSelected = Boolean(active);
      syncCctvViewshedToastTuck();
    },
    setSearchOpen,
    setTimelineExpanded,
    setSheetSnap,
    getClockTimezone: () => clockTzMode,
    setClockTimezone,
    toggleClockTimezone,
    isMobile: () => isMobileViewport(targetWindow),
    attachCesiumViewer: () => syncAllCesiumViewers(),
    disconnect() {
      if (disposed) return;
      disposed = true;
      if (doc.body) {
        delete doc.body.dataset.olivCctvViewshedActive;
      }
      clearI(clockTicker);
      if (pendingPlaceTimer !== null) {
        clearTimeout(pendingPlaceTimer);
        pendingPlaceTimer = null;
      }
      observer?.disconnect();
      for (const remove of removers.splice(0)) {
        try {
          remove();
        } catch {
          /* ignore cleanup errors */
        }
      }
      if (prevSkipHook) targetWindow.__OLIV_SKIP_OVERLAY_LANE__ = prevSkipHook;
      else delete targetWindow.__OLIV_SKIP_OVERLAY_LANE__;
      if (prevViewerHook)
        targetWindow.__OLIV_ON_CESIUM_VIEWER__ = prevViewerHook;
      else delete targetWindow.__OLIV_ON_CESIUM_VIEWER__;
      if (prevEyeHeightHook)
        targetWindow.__OLIV_ON_EYE_HEIGHT__ = prevEyeHeightHook;
      else delete targetWindow.__OLIV_ON_EYE_HEIGHT__;
      if (prevIsMobileHook) targetWindow.__OLIV_IS_MOBILE__ = prevIsMobileHook;
      else delete targetWindow.__OLIV_IS_MOBILE__;
      if (globalThis !== targetWindow) {
        if (prevSkipHook) globalThis.__OLIV_SKIP_OVERLAY_LANE__ = prevSkipHook;
        else delete globalThis.__OLIV_SKIP_OVERLAY_LANE__;
        if (prevViewerHook)
          globalThis.__OLIV_ON_CESIUM_VIEWER__ = prevViewerHook;
        else delete globalThis.__OLIV_ON_CESIUM_VIEWER__;
        if (prevEyeHeightHook)
          globalThis.__OLIV_ON_EYE_HEIGHT__ = prevEyeHeightHook;
        else delete globalThis.__OLIV_ON_EYE_HEIGHT__;
        if (prevIsMobileHook) globalThis.__OLIV_IS_MOBILE__ = prevIsMobileHook;
        else delete globalThis.__OLIV_IS_MOBILE__;
      }
      delete targetWindow[MOBILE_UX_SYMBOL];
    },
  };

  targetWindow[MOBILE_UX_SYMBOL] = controller;
  return controller;
}
