/**
 * Sovereign O.L.I.V. Phoenix Brand & 5-State GPU-Accelerated Motion Engine.
 *
 * Strictly compositor-only animations (`transform` and `opacity` only, with
 * full `prefers-reduced-motion` support and 0% GPU draw at idle):
 *  - State 1: First-Paint Boot Curtain (`#loading-screen` <1.4s fade-out once
 *             globe mounts, with `crest-hero-v33.png` + counter-rotating cyan &
 *             gold SVG rings + soft breathing aura).
 *  - State 2: HUD Idle (`data-oliv-hud-state="idle"` — static 0% GPU draw).
 *  - State 3: Refreshing Feeds (`data-oliv-hud-state="refreshing"` — smooth
 *             electric cyan outer compass ring rotation).
 *  - State 4: Voice Live (`data-oliv-hud-state="voice"` — pulsing electric cyan
 *             `#00E5FF` harmonic ring aura while Gemini Live Voice is active).
 *  - State 5: Cycle / Convergence Alert (`data-oliv-hud-state="alert-gold"` —
 *             harmonic Ophis Gold `#D4AF37` beacon pulse & counter-rotating
 *             ring flare triggered via `window.olivSetHudState(state)`).
 *
 * Pure browser ESM with zero Node builtins or `server/` imports.
 */

import { isVoiceSessionActive } from './mobileUx.js';

export const OLIV_BRAND_COLORS = Object.freeze({
  cyan: '#00E5FF',
  gold: '#D4AF37',
  obsidian: '#080C14',
});

export const OLIV_HUD_STATES = Object.freeze([
  'idle',
  'refreshing',
  'voice',
  'alert-gold',
]);

const VALID_HUD_STATE_SET = new Set(OLIV_HUD_STATES);
const BRAND_MOTION_SYMBOL = Symbol.for('oliv.brandMotionInstalled');
const FEED_FETCH_SETTLE_MS = 350;

const LIVE_FEED_PATH_PATTERN =
  /^\/api\/(?:flights|military|vessels|openaq|firms|earthquakes|satellites|news|regional|tomtom|overpass|weather|cyclones|launches|space|transit|rail|cctv|bikeshare|gnss|wildlife|perimeters|alpr|radio)(?:\/|$|\?)/i;

const TERMINAL_LOADING_STATES = new Set([
  'complete',
  'cancelled',
  'error',
  'key-required',
  'last-known',
]);

/**
 * Determine whether a same-origin request URL is a live data feed refresh
 * that should engage HUD State 3 (`refreshing`).
 */
export function isFeedRefreshUrl(rawUrl, origin = 'http://localhost') {
  if (typeof rawUrl !== 'string' || !rawUrl) return false;
  let parsed;
  try {
    parsed = new URL(rawUrl, origin);
  } catch {
    return false;
  }
  const isRelative = rawUrl.startsWith('/');
  if (!isRelative && parsed.origin !== origin) return false;
  return LIVE_FEED_PATH_PATTERN.test(parsed.pathname);
}

/**
 * Inline precision vector emblem matching `public/oliv/brand/oliv-crest-hud.svg`
 * with separable GPU-animatable layers (`#oliv-hud-outer-ring`,
 * `#oliv-hud-inner-ring`, `#oliv-hud-voice-aura`, `#oliv-hud-gold-beacon`).
 */
export const OLIV_HUD_CREST_SVG = `<svg class="oliv-hud-crest-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128" fill="none" aria-hidden="true" focusable="false">
  <defs>
    <radialGradient id="oliv-obsidian-core" cx="50%" cy="46%" r="54%">
      <stop offset="0%" stop-color="#11243b" />
      <stop offset="62%" stop-color="#091322" />
      <stop offset="100%" stop-color="#080C14" />
    </radialGradient>
    <radialGradient id="oliv-cyan-halo" cx="50%" cy="50%" r="50%">
      <stop offset="56%" stop-color="#00E5FF" stop-opacity="0" />
      <stop offset="82%" stop-color="#00E5FF" stop-opacity="0.34" />
      <stop offset="100%" stop-color="#00E5FF" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="oliv-gold-halo" cx="50%" cy="50%" r="50%">
      <stop offset="52%" stop-color="#D4AF37" stop-opacity="0" />
      <stop offset="80%" stop-color="#D4AF37" stop-opacity="0.46" />
      <stop offset="100%" stop-color="#D4AF37" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="oliv-gold-stroke" x1="18%" y1="15%" x2="85%" y2="88%">
      <stop offset="0%" stop-color="#F7E08B" />
      <stop offset="50%" stop-color="#D4AF37" />
      <stop offset="100%" stop-color="#A8821D" />
    </linearGradient>
    <linearGradient id="oliv-cyan-stroke" x1="10%" y1="10%" x2="90%" y2="90%">
      <stop offset="0%" stop-color="#7AF3FF" />
      <stop offset="50%" stop-color="#00E5FF" />
      <stop offset="100%" stop-color="#009EC2" />
    </linearGradient>
    <clipPath id="oliv-globe-clip">
      <circle cx="64" cy="64" r="33.5" />
    </clipPath>
  </defs>
  <g id="oliv-hud-voice-aura" class="oliv-hud-voice-aura">
    <circle cx="64" cy="64" r="62" fill="url(#oliv-cyan-halo)" />
    <circle cx="64" cy="64" r="60" stroke="#00E5FF" stroke-width="2" stroke-opacity="0.88" />
  </g>
  <g id="oliv-hud-gold-beacon" class="oliv-hud-gold-beacon">
    <circle cx="64" cy="64" r="62" fill="url(#oliv-gold-halo)" />
    <circle cx="64" cy="64" r="59.5" stroke="#D4AF37" stroke-width="2.2" stroke-opacity="0.94" />
  </g>
  <g id="oliv-hud-core" class="oliv-hud-core">
    <circle cx="64" cy="64" r="57" fill="#080C14" />
    <circle cx="64" cy="64" r="45.5" fill="url(#oliv-obsidian-core)" />
  </g>
  <g id="oliv-hud-outer-ring" class="oliv-hud-outer-ring">
    <circle cx="64" cy="64" r="56.5" stroke="url(#oliv-cyan-stroke)" stroke-width="2.5" />
    <circle cx="64" cy="64" r="51.5" stroke="#00E5FF" stroke-width="1.1" stroke-opacity="0.6" stroke-dasharray="16 5 6 5" />
    <g stroke="#00E5FF" stroke-width="1.35" stroke-linecap="round" opacity="0.92">
      <line x1="64" y1="7.5" x2="64" y2="13.5" />
      <line x1="64" y1="114.5" x2="64" y2="120.5" />
      <line x1="7.5" y1="64" x2="13.5" y2="64" />
      <line x1="114.5" y1="64" x2="120.5" y2="64" />
      <line x1="64" y1="8.5" x2="64" y2="12.5" transform="rotate(30 64 64)" />
      <line x1="64" y1="8.5" x2="64" y2="12.5" transform="rotate(60 64 64)" />
      <line x1="64" y1="8.5" x2="64" y2="12.5" transform="rotate(120 64 64)" />
      <line x1="64" y1="8.5" x2="64" y2="12.5" transform="rotate(150 64 64)" />
      <line x1="64" y1="8.5" x2="64" y2="12.5" transform="rotate(210 64 64)" />
      <line x1="64" y1="8.5" x2="64" y2="12.5" transform="rotate(240 64 64)" />
      <line x1="64" y1="8.5" x2="64" y2="12.5" transform="rotate(300 64 64)" />
      <line x1="64" y1="8.5" x2="64" y2="12.5" transform="rotate(330 64 64)" />
    </g>
    <path d="M64 14.5 L67.2 20 L60.8 20 Z" fill="#00E5FF" />
    <path d="M64 113.5 L67.2 108 L60.8 108 Z" fill="#D4AF37" />
    <path d="M14.5 64 L20 60.8 L20 67.2 Z" fill="#D4AF37" />
    <path d="M113.5 64 L108 60.8 L108 67.2 Z" fill="#D4AF37" />
  </g>
  <g id="oliv-hud-inner-ring" class="oliv-hud-inner-ring">
    <circle cx="64" cy="64" r="44" stroke="url(#oliv-gold-stroke)" stroke-width="2.1" />
    <circle cx="64" cy="64" r="39.8" stroke="#D4AF37" stroke-width="1" stroke-opacity="0.52" stroke-dasharray="4 3.5" />
    <g fill="url(#oliv-gold-stroke)">
      <path d="M23.5 40.5 L31 27.5 L36.5 29.8 L29.2 38.2 L38.5 34.4 L32.2 41.2 L26.2 43.2 Z" />
      <path d="M104.5 40.5 L97 27.5 L91.5 29.8 L98.8 38.2 L89.5 34.4 L95.8 41.2 L101.8 43.2 Z" />
    </g>
    <g stroke="#00E5FF" stroke-width="1.15" stroke-linecap="round" opacity="0.9">
      <path d="M26.5 39.2 L32.2 30.8" />
      <path d="M101.5 39.2 L95.8 30.8" />
    </g>
  </g>
  <g id="oliv-hud-globe" class="oliv-hud-globe" clip-path="url(#oliv-globe-clip)">
    <circle cx="64" cy="64" r="33.5" fill="#091628" />
    <g stroke="#00E5FF" stroke-width="1.15" stroke-opacity="0.48">
      <line x1="30.5" y1="64" x2="97.5" y2="64" />
      <line x1="64" y1="30.5" x2="64" y2="97.5" />
      <ellipse cx="64" cy="64" rx="16.5" ry="33.5" />
      <ellipse cx="64" cy="64" rx="27.5" ry="33.5" stroke-opacity="0.28" />
      <path d="M33.5 49 Q64 56 94.5 49" />
      <path d="M33.5 79 Q64 72 94.5 79" />
    </g>
    <path d="M32 79 C47 72 74 59 95 43" stroke="#7AF3FF" stroke-width="1.2" stroke-opacity="0.62" />
    <circle cx="64" cy="64" r="33" stroke="#00E5FF" stroke-width="1.9" stroke-opacity="0.92" />
  </g>
  <g id="oliv-hud-phi-spiral" class="oliv-hud-phi-spiral">
    <path d="M64 95 A31 31 0 0 0 95 64 A21.5 21.5 0 0 0 73.5 42.5 A13.8 13.8 0 0 0 59.7 56.3 A8.6 8.6 0 0 0 68.3 64.9 A5.3 5.3 0 0 0 73.6 59.6 A3.3 3.3 0 0 0 70.3 56.3 A2.1 2.1 0 0 0 68.2 58.4" stroke="url(#oliv-gold-stroke)" stroke-width="3.3" stroke-linecap="round" />
    <circle cx="69.2" cy="58.7" r="2.3" fill="#F7E08B" />
  </g>
</svg>`;

/**
 * Layered counter-rotating cyan & gold SVG ring overlay framing
 * `crest-hero-v33.png` on the First-Paint Boot Curtain.
 */
export const OLIV_BOOT_RINGS_SVG = `<svg class="oliv-boot-rings-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="240" height="240" fill="none" aria-hidden="true" focusable="false">
  <g class="oliv-boot-outer-ring">
    <circle cx="120" cy="120" r="113" stroke="#00E5FF" stroke-width="1.4" stroke-opacity="0.72" stroke-dasharray="28 8 10 8" />
    <circle cx="120" cy="120" r="106" stroke="#00E5FF" stroke-width="0.9" stroke-opacity="0.38" stroke-dasharray="4 6" />
    <g stroke="#00E5FF" stroke-width="1.5" stroke-linecap="round" stroke-opacity="0.85">
      <line x1="120" y1="3" x2="120" y2="11" />
      <line x1="120" y1="229" x2="120" y2="237" />
      <line x1="3" y1="120" x2="11" y2="120" />
      <line x1="229" y1="120" x2="237" y2="120" />
    </g>
  </g>
  <g class="oliv-boot-inner-ring">
    <circle cx="120" cy="120" r="97" stroke="#D4AF37" stroke-width="1.35" stroke-opacity="0.78" stroke-dasharray="14 7 4 7" />
    <circle cx="120" cy="120" r="91" stroke="#D4AF37" stroke-width="0.8" stroke-opacity="0.42" stroke-dasharray="2 6" />
  </g>
</svg>`;

export const OLIV_BRAND_MOTION_STYLES = `
/* ── O.L.I.V. Sovereign Brand Palette (scoped for O.L.I.V. chrome, drawers & Stage 2/3 panels) ── */
:root {
  --oliv-cyan: #00E5FF;
  --oliv-gold: #D4AF37;
  --oliv-obsidian: #080C14;
}

/* ── Compositor-Only Keyframes (strictly transform & opacity) ── */
@keyframes oliv-spin-cw {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

@keyframes oliv-spin-ccw {
  from { transform: rotate(360deg); }
  to { transform: rotate(0deg); }
}

@keyframes oliv-boot-aura-breathe {
  0%, 100% {
    opacity: 0.42;
    transform: scale(0.96);
  }
  50% {
    opacity: 0.88;
    transform: scale(1.04);
  }
}

@keyframes oliv-voice-aura-pulse {
  0%, 100% {
    opacity: 0.28;
    transform: scale(0.96);
  }
  50% {
    opacity: 0.96;
    transform: scale(1.07);
  }
}

@keyframes oliv-gold-beacon-pulse {
  0%, 100% {
    opacity: 0.34;
    transform: scale(0.95);
  }
  50% {
    opacity: 1;
    transform: scale(1.09);
  }
}

/* ── State 1: First-Paint Boot Curtain (<1.4s smooth fade-out once globe mounts) ── */
#loading-screen {
  background: radial-gradient(circle at 50% 42%, rgba(0, 229, 255, 0.08), transparent 48%),
    radial-gradient(circle at 50% 42%, rgba(212, 175, 55, 0.06), transparent 60%),
    var(--oliv-obsidian) !important;
  transition: opacity 0.85s cubic-bezier(0.22, 1, 0.36, 1), visibility 0.85s ease !important;
}

#loading-screen .loader-logo.oliv-boot-crest {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: min(220px, 56vw);
  height: min(220px, 56vw);
  aspect-ratio: 1 / 1;
  margin: 0 auto 20px;
  border-radius: 50%;
  animation: none !important;
  filter: none !important;
}

#loading-screen .oliv-boot-aura {
  position: absolute;
  inset: -14%;
  border-radius: 50%;
  pointer-events: none;
  background:
    radial-gradient(circle, rgba(0, 229, 255, 0.22) 0%, rgba(212, 175, 55, 0.14) 44%, transparent 72%);
  will-change: transform, opacity;
  animation: oliv-boot-aura-breathe 3.6s ease-in-out infinite;
}

#loading-screen .oliv-boot-hero-img {
  position: relative;
  z-index: 1;
  display: block;
  width: 86%;
  height: 86%;
  border-radius: 50%;
  object-fit: contain;
}

#loading-screen .oliv-boot-rings-svg {
  position: absolute;
  inset: 0;
  z-index: 2;
  width: 100%;
  height: 100%;
  pointer-events: none;
  overflow: visible;
}

#loading-screen .oliv-boot-outer-ring {
  transform-origin: 120px 120px;
  will-change: transform;
  animation: oliv-spin-cw 28s linear infinite;
}

#loading-screen .oliv-boot-inner-ring {
  transform-origin: 120px 120px;
  will-change: transform;
  animation: oliv-spin-ccw 20s linear infinite;
}

#loading-screen .oliv-boot-subtitle {
  margin: -4px 0 12px;
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 10px;
  font-weight: 500;
  letter-spacing: 0.24em;
  color: rgba(212, 175, 55, 0.88);
  text-transform: uppercase;
}

/* Halt boot animations immediately once curtain is hidden (0% background GPU) */
#loading-screen.hidden .oliv-boot-aura,
#loading-screen.hidden .oliv-boot-outer-ring,
#loading-screen.hidden .oliv-boot-inner-ring {
  animation: none !important;
  will-change: auto !important;
}

/* ── Top-Left HUD Phoenix Crest Button (Desktop >= 768px & Mobile < 768px) ── */
#title-bar .title-logo[data-oliv-hud-crest='true'] {
  aspect-ratio: 1 / 1 !important;
  width: 42px !important;
  height: 42px !important;
  border-radius: 50%;
  overflow: visible;
  filter: drop-shadow(0 0 8px rgba(0, 229, 255, 0.34)) drop-shadow(0 0 4px rgba(212, 175, 55, 0.24));
}

@media (max-width: 767.98px) {
  body.mobile-shell #title-bar .title-logo[data-oliv-hud-crest='true'] {
    width: 38px !important;
    height: 38px !important;
  }
}

#title-bar .title-logo[data-oliv-hud-crest='true'] .oliv-hud-crest-svg {
  display: block;
  width: 100%;
  height: 100%;
  overflow: visible;
}

#title-bar .title-logo[data-oliv-hud-crest='true'] .oliv-hud-outer-ring,
#title-bar .title-logo[data-oliv-hud-crest='true'] .oliv-hud-inner-ring,
#title-bar .title-logo[data-oliv-hud-crest='true'] .oliv-hud-voice-aura,
#title-bar .title-logo[data-oliv-hud-crest='true'] .oliv-hud-gold-beacon {
  transform-origin: 64px 64px;
}

/* State 2 — HUD Idle: static 0% GPU draw */
#title-bar .title-logo[data-oliv-hud-state='idle'] .oliv-hud-outer-ring,
#title-bar .title-logo[data-oliv-hud-state='idle'] .oliv-hud-inner-ring,
#title-bar .title-logo[data-oliv-hud-state='idle'] .oliv-hud-voice-aura,
#title-bar .title-logo[data-oliv-hud-state='idle'] .oliv-hud-gold-beacon {
  animation: none;
  will-change: auto;
}

#title-bar .title-logo[data-oliv-hud-crest='true'] .oliv-hud-voice-aura,
#title-bar .title-logo[data-oliv-hud-crest='true'] .oliv-hud-gold-beacon {
  opacity: 0;
  transition: opacity 220ms ease;
}

/* State 3 — Refreshing Feeds: smooth outer cyan compass rotation */
#title-bar .title-logo[data-oliv-hud-state='refreshing'] .oliv-hud-outer-ring {
  will-change: transform;
  animation: oliv-spin-cw 3.2s linear infinite;
}

/* State 4 — Voice Live: electric cyan (#00E5FF) harmonic ring aura pulse */
#title-bar .title-logo[data-oliv-hud-state='voice'] .oliv-hud-voice-aura {
  will-change: transform, opacity;
  animation: oliv-voice-aura-pulse 1.55s ease-in-out infinite;
}

#title-bar .title-logo[data-oliv-hud-state='voice'] .oliv-hud-outer-ring {
  will-change: transform;
  animation: oliv-spin-cw 14s linear infinite;
}

/* State 5 — Stage 2 Cycle / Convergence Alert: Ophis Gold (#D4AF37) beacon + counter-rotating rings */
#title-bar .title-logo[data-oliv-hud-state='alert-gold'] .oliv-hud-gold-beacon {
  will-change: transform, opacity;
  animation: oliv-gold-beacon-pulse 1.3s ease-in-out infinite;
}

#title-bar .title-logo[data-oliv-hud-state='alert-gold'] .oliv-hud-outer-ring {
  will-change: transform;
  animation: oliv-spin-cw 4.2s linear infinite;
}

#title-bar .title-logo[data-oliv-hud-state='alert-gold'] .oliv-hud-inner-ring {
  will-change: transform;
  animation: oliv-spin-ccw 3.2s linear infinite;
}

/* Respect prefers-reduced-motion across all 5 states */
@media (prefers-reduced-motion: reduce) {
  #loading-screen .oliv-boot-aura,
  #loading-screen .oliv-boot-outer-ring,
  #loading-screen .oliv-boot-inner-ring,
  #title-bar .title-logo[data-oliv-hud-crest='true'] .oliv-hud-outer-ring,
  #title-bar .title-logo[data-oliv-hud-crest='true'] .oliv-hud-inner-ring,
  #title-bar .title-logo[data-oliv-hud-crest='true'] .oliv-hud-voice-aura,
  #title-bar .title-logo[data-oliv-hud-crest='true'] .oliv-hud-gold-beacon {
    animation: none !important;
    will-change: auto !important;
  }

  #title-bar .title-logo[data-oliv-hud-state='voice'] .oliv-hud-voice-aura {
    opacity: 0.78;
  }

  #title-bar .title-logo[data-oliv-hud-state='alert-gold'] .oliv-hud-gold-beacon {
    opacity: 0.9;
  }
}
`;

function isGlobalLoadingRefreshing(doc) {
  const statusEl = doc?.getElementById?.('global-loading-status');
  if (statusEl && !statusEl.hidden && !statusEl.hasAttribute?.('hidden')) {
    const state = String(statusEl.getAttribute?.('data-state') || '')
      .trim()
      .toLowerCase();
    if (!TERMINAL_LOADING_STATES.has(state)) {
      return true;
    }
  }
  const trafficChip = doc?.getElementById?.('traffic-sync-chip');
  if (trafficChip?.classList?.contains?.('visible')) return true;
  const cctvChip = doc?.getElementById?.('cctv-sync-chip');
  if (cctvChip?.classList?.contains?.('visible')) return true;
  return false;
}

function isVoiceLive(doc) {
  const voiceCtrl = doc?.getElementById?.('gev-voice-control');
  if (isVoiceSessionActive(voiceCtrl)) return true;
  if (doc?.body?.classList?.contains?.('oliv-mobile-voice-active')) return true;
  const voiceBtn = doc?.getElementById?.('gev-voice-button');
  if (voiceBtn?.getAttribute?.('aria-pressed') === 'true') return true;
  return false;
}

/**
 * Install the O.L.I.V. Phoenix Brand & 5-State GPU-Accelerated Motion runtime
 * controller on `targetWindow`, exposing `targetWindow.olivSetHudState(state)`.
 */
export function installOlivBrandMotion(targetWindow = globalThis) {
  const doc = targetWindow?.document;
  if (!targetWindow || !doc) {
    return {
      setHudState: () => 'idle',
      getHudState: () => 'idle',
      notifyFeedFetchStart: () => {},
      notifyFeedFetchEnd: () => {},
      sync: () => {},
      disconnect: () => {},
    };
  }
  if (targetWindow[BRAND_MOTION_SYMBOL]) {
    return targetWindow[BRAND_MOTION_SYMBOL];
  }

  let disposed = false;
  let manualOverride = null;
  let activeState = 'idle';
  let activeFeedFetches = 0;
  let feedSettleTimer = null;
  let syncScheduled = false;
  let observer = null;

  const scheduleTimer =
    typeof targetWindow.setTimeout === 'function'
      ? targetWindow.setTimeout.bind(targetWindow)
      : setTimeout;
  const cancelTimer =
    typeof targetWindow.clearTimeout === 'function'
      ? targetWindow.clearTimeout.bind(targetWindow)
      : clearTimeout;

  const ensureStylesheet = () => {
    if (!doc.head || doc.getElementById('oliv-brand-motion-styles')) return;
    const style = doc.createElement('style');
    style.id = 'oliv-brand-motion-styles';
    style.textContent = OLIV_BRAND_MOTION_STYLES;
    doc.head.appendChild(style);
  };

  const upgradeBootCurtain = () => {
    const loader = doc.getElementById?.('loading-screen');
    if (!loader) return;
    const logo = loader.querySelector?.('.loader-logo');
    if (logo && !logo.classList.contains('oliv-boot-crest')) {
      logo.removeAttribute('data-logo-gaze');
      logo.removeAttribute('data-logo-src');
      logo.classList.add('oliv-boot-crest');
      logo.innerHTML = `<span class="oliv-boot-aura" aria-hidden="true"></span><img class="oliv-boot-hero-img" src="/oliv/brand/crest-hero-v33.png" alt="" width="220" height="220" decoding="async" />${OLIV_BOOT_RINGS_SVG}`;
    }
    const content = loader.querySelector?.('.loader-content');
    const heading = content?.querySelector?.('h2');
    if (content && heading && !content.querySelector?.('.oliv-boot-subtitle')) {
      const sub = doc.createElement('p');
      sub.className = 'oliv-boot-subtitle';
      sub.setAttribute('translate', 'no');
      // i18n-ignore: O.L.I.V. brand tagline
      sub.textContent = '4D SPATIAL & TEMPORAL INTELLIGENCE';
      heading.insertAdjacentElement('afterend', sub);
    }
  };

  const upgradeTitleBarCrest = () => {
    const titleBar = doc.getElementById?.('title-bar');
    if (!titleBar) return null;

    const subtitle = titleBar.querySelector?.('.subtitle');
    if (subtitle) {
      // i18n-ignore: O.L.I.V. brand tagline
      const targetSubtitle = '4D SPATIAL & TEMPORAL INTELLIGENCE';
      if (subtitle.textContent !== targetSubtitle) {
        subtitle.textContent = targetSubtitle;
      }
    }

    const logoBtn = titleBar.querySelector?.('.title-logo');
    if (!logoBtn) return null;

    if (logoBtn.hasAttribute('data-logo-gaze')) {
      logoBtn.removeAttribute('data-logo-gaze');
    }
    if (
      logoBtn.getAttribute('data-logo-src') !== '/oliv/brand/oliv-crest-hud.svg'
    ) {
      logoBtn.setAttribute('data-logo-src', '/oliv/brand/oliv-crest-hud.svg');
    }
    if (logoBtn.getAttribute('data-oliv-hud-crest') !== 'true') {
      logoBtn.setAttribute('data-oliv-hud-crest', 'true');
    }
    if (!logoBtn.querySelector?.('.oliv-hud-crest-svg')) {
      logoBtn.innerHTML = OLIV_HUD_CREST_SVG;
    }
    return logoBtn;
  };

  const computeEffectiveState = () => {
    if (manualOverride) return manualOverride;
    if (isVoiceLive(doc)) return 'voice';
    if (activeFeedFetches > 0 || isGlobalLoadingRefreshing(doc)) {
      return 'refreshing';
    }
    return 'idle';
  };

  const applyStateToDom = (nextState) => {
    activeState = nextState;
    if (
      doc.documentElement?.getAttribute?.('data-oliv-hud-state') !== nextState
    ) {
      doc.documentElement?.setAttribute?.('data-oliv-hud-state', nextState);
    }
    const logoBtn = doc.querySelector?.('#title-bar .title-logo');
    if (
      logoBtn &&
      logoBtn.getAttribute?.('data-oliv-hud-state') !== nextState
    ) {
      logoBtn.setAttribute('data-oliv-hud-state', nextState);
    }
  };

  const sync = () => {
    syncScheduled = false;
    if (disposed || !doc.body) return;
    ensureStylesheet();
    upgradeBootCurtain();
    upgradeTitleBarCrest();
    applyStateToDom(computeEffectiveState());
  };

  const scheduleSync = () => {
    if (disposed || syncScheduled) return;
    syncScheduled = true;
    queueMicrotask(sync);
  };

  /**
   * Public Stage 2/3 & runtime HUD state API (`window.olivSetHudState(state)`).
   * Pass `'idle'`, `'refreshing'`, `'voice'`, or `'alert-gold'`; pass `'auto'`
   * or `null` to resume automatic telemetry-driven transitions.
   */
  const setHudState = (state) => {
    if (state === null || state === undefined || state === 'auto') {
      manualOverride = null;
      const next = computeEffectiveState();
      applyStateToDom(next);
      return next;
    }
    const normalized = String(state).trim().toLowerCase();
    if (!VALID_HUD_STATE_SET.has(normalized)) {
      return activeState;
    }
    if (normalized === 'idle') {
      manualOverride = null;
      applyStateToDom('idle');
      return 'idle';
    }
    manualOverride = normalized;
    applyStateToDom(normalized);
    return normalized;
  };

  const notifyFeedFetchStart = () => {
    if (disposed) return;
    activeFeedFetches += 1;
    if (feedSettleTimer !== null) {
      cancelTimer(feedSettleTimer);
      feedSettleTimer = null;
    }
    if (!manualOverride) {
      applyStateToDom(computeEffectiveState());
    }
  };

  const notifyFeedFetchEnd = () => {
    if (disposed) return;
    activeFeedFetches = Math.max(0, activeFeedFetches - 1);
    if (activeFeedFetches === 0) {
      if (feedSettleTimer !== null) cancelTimer(feedSettleTimer);
      feedSettleTimer = scheduleTimer(() => {
        feedSettleTimer = null;
        if (!disposed && !manualOverride) {
          applyStateToDom(computeEffectiveState());
        }
      }, FEED_FETCH_SETTLE_MS);
    }
  };

  const prevSetHudState = targetWindow.olivSetHudState;
  targetWindow.olivSetHudState = setHudState;
  if (globalThis !== targetWindow) {
    globalThis.olivSetHudState = setHudState;
  }

  const ObserverCtor = targetWindow.MutationObserver;
  if (typeof ObserverCtor === 'function' && doc.documentElement) {
    observer = new ObserverCtor((mutations) => {
      for (const m of mutations) {
        if (
          m.type === 'childList' ||
          (m.type === 'attributes' &&
            (m.attributeName === 'hidden' ||
              m.attributeName === 'class' ||
              m.attributeName === 'data-state' ||
              m.attributeName === 'data-status' ||
              m.attributeName === 'data-assistant-mode' ||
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
        'class',
        'data-state',
        'data-status',
        'data-assistant-mode',
        'aria-pressed',
      ],
    });
  }

  if (doc.readyState === 'loading') {
    doc.addEventListener?.('DOMContentLoaded', sync, { once: true });
  } else {
    sync();
  }

  const controller = {
    setHudState,
    getHudState: () => activeState,
    notifyFeedFetchStart,
    notifyFeedFetchEnd,
    sync,
    disconnect() {
      if (disposed) return;
      disposed = true;
      if (feedSettleTimer !== null) {
        cancelTimer(feedSettleTimer);
        feedSettleTimer = null;
      }
      observer?.disconnect();
      if (prevSetHudState) targetWindow.olivSetHudState = prevSetHudState;
      else delete targetWindow.olivSetHudState;
      if (globalThis !== targetWindow) {
        if (prevSetHudState) globalThis.olivSetHudState = prevSetHudState;
        else delete globalThis.olivSetHudState;
      }
      delete targetWindow[BRAND_MOTION_SYMBOL];
    },
  };

  targetWindow[BRAND_MOTION_SYMBOL] = controller;
  return controller;
}
