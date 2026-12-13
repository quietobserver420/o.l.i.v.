/**
 * Lightweight browser-side O.L.I.V. runtime guard injected via
 * `src/oliv/viteOlivPlugin.mjs`.
 *
 * Responsibilities:
 *  1. Runtime OSM 403 tile fallback: rewrites any dynamic volunteer
 *     `tile.openstreetmap.org` tile URL to Carto CDN.
 *  2. Gemini-first default provider bootstrap + Cloud Run capability sync:
 *     seeds `gev.voice.provider` to `gemini` when only `GEMINI_API_KEY` is
 *     configured, and reflects Cloud Run read-only key management inside the
 *     `POWER UP` (`#key-setup`) drawer without touching local `.env` files.
 *  3. Idempotent DOM branding observer: catches any dynamic or non-English
 *     fallback branding strings (including `O.L.I.V. · Scene` in Stories)
 *     while preserving all upstream CSS classes.
 *  4. 6-second mobile splash watchdog: clears stalled splash overlays and
 *     surfaces a compact 1-tap reload pill if WebGL fails to mount.
 */

import {
  installOlivBrandMotion,
  isFeedRefreshUrl,
  OLIV_BRAND_COLORS,
  OLIV_HUD_STATES,
} from './brandMotion.js';
import { installOlivMobileUx, registerOlivServiceWorker } from './mobileUx.js';

export {
  installOlivBrandMotion,
  isFeedRefreshUrl,
  OLIV_BRAND_COLORS,
  OLIV_HUD_STATES,
};

const FETCH_GUARD_SYMBOL = Symbol.for('oliv.fetchGuardInstalled');
const WATCHDOG_SYMBOL = Symbol.for('oliv.splashWatchdogInstalled');
const BOOT_SYMBOL = Symbol.for('oliv.runtimeBooted');
const VOICE_PROVIDER_KEY = 'gev.voice.provider';
const CAPABILITIES_TIMEOUT_MS = 800;
export const SPLASH_WATCHDOG_MS = 6000;
const DEFAULT_CARTO_TILE_BASE =
  'https://a.basemaps.cartocdn.com/rastertiles/voyager';

const VOLUNTEER_OSM_HOST_PARTS = Object.freeze([
  'tile',
  'openstreetmap',
  'org',
]);
const VOLUNTEER_OSM_TILE_PATTERN = new RegExp(
  `^https?:\\/\\/(?:[abc]\\.)?${VOLUNTEER_OSM_HOST_PARTS.join('\\.')}\\/(\\d+\\/\\d+\\/\\d+\\.png)(?:[?#].*)?$`,
  'i',
);

/**
 * Rewrite volunteer tile.openstreetmap.org tile URLs to Carto CDN.
 * Non-OSM URLs (Cesium Ion, Google Maps, Esri, local APIs) pass through unchanged.
 */
export function rewriteVolunteerOsmUrl(
  url,
  tileBase = DEFAULT_CARTO_TILE_BASE,
) {
  if (typeof url !== 'string' || !url) return url;
  const match = VOLUNTEER_OSM_TILE_PATTERN.exec(url);
  if (!match) return url;
  return `${String(tileBase).replace(/\/+$/, '')}/${match[1]}`;
}

/**
 * Rebrand runtime UI text without altering env var tokens like `GEV_ALLOWED_HOSTS`.
 */
export function rebrandText(value) {
  if (typeof value !== 'string' || !value) return value;
  return value
    .replace(/\bGOD'S EYE VIEW\b/g, 'O.L.I.V. OMNI')
    .replace(/\bGod's Eye View\b/g, 'O.L.I.V.')
    .replace(
      /\bYOUR WINDOW TO THE WORLD\b/gi,
      '4D SPATIAL & TEMPORAL INTELLIGENCE',
    )
    .replace(/\bGEV CHAT\b/g, 'O.L.I.V. CHAT')
    .replace(/\bAsk GEV\b/g, 'Ask O.L.I.V.')
    .replace(/\bask GEV\b/g, 'ask O.L.I.V.')
    .replace(/\bMessage GEV\b/g, 'Message O.L.I.V.')
    .replace(/\bTalk to GEV\b/g, 'Talk to O.L.I.V.')
    .replace(/\bGEV\s*·\s*GEV scene\b/g, 'O.L.I.V. · Scene')
    .replace(/\bGEV scene\b/g, 'Scene')
    .replace(/\bGEV Stories\b/g, 'O.L.I.V. Stories')
    .replace(/\bGEV Story\b/g, 'O.L.I.V. Story')
    .replace(/\bBack to GEV\b/g, 'Back to O.L.I.V.')
    .replace(/\bOpened in GEV\b/g, 'Opened in O.L.I.V.')
    .replace(/\bOpen this moment in GEV\b/g, 'Open this moment in O.L.I.V.');
}

function rebrandSplitWordmark(container) {
  if (!container) return;
  for (const child of container.childNodes || []) {
    if (child.nodeType === 3 && /GOD'S EYE/i.test(child.nodeValue || '')) {
      child.nodeValue = child.nodeValue.replace(/GOD'S EYE/gi, 'O.L.I.V.');
    } else if (
      child.nodeType === 1 &&
      (child.classList?.contains('title-accent') ||
        child.tagName === 'B' ||
        child.tagName === 'SPAN') &&
      /^\s*VIEW\s*$/i.test(child.textContent || '')
    ) {
      child.textContent = 'OMNI'; // i18n-ignore: O.L.I.V. brand wordmark
    }
  }
}

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'CODE', 'PRE']);
const REBRAND_ATTRS = ['placeholder', 'aria-label', 'title'];

/**
 * Rebrand split wordmarks, document title, text nodes, and accessible labels
 * inside `root` while preserving all upstream CSS classes and DOM structure.
 */
export function rebrandDomTree(root) {
  if (!root) return;
  const doc = root.ownerDocument || (root.nodeType === 9 ? root : null);
  if (doc && typeof doc.title === 'string' && /God's Eye/i.test(doc.title)) {
    doc.title = 'O.L.I.V. — Omni Live Intelligence View'; // i18n-ignore: O.L.I.V. brand title
  }

  if (typeof root.querySelectorAll === 'function') {
    for (const el of root.querySelectorAll(
      '#title-wordmark, #loading-screen h2, .h-word',
    )) {
      rebrandSplitWordmark(el);
    }
  }

  const visitElement = (el) => {
    if (!el || el.nodeType !== 1 || SKIP_TAGS.has(el.tagName)) return;
    if (
      el.id === 'title-wordmark' ||
      el.classList?.contains('h-word') ||
      (el.tagName === 'H2' && el.closest?.('#loading-screen'))
    ) {
      rebrandSplitWordmark(el);
    }
    for (const attr of REBRAND_ATTRS) {
      const current = el.getAttribute?.(attr);
      if (current) {
        const next = rebrandText(current);
        if (next !== current) el.setAttribute(attr, next);
      }
    }
    for (const child of el.childNodes || []) {
      if (child.nodeType === 3) {
        const current = child.nodeValue;
        const next = rebrandText(current);
        if (next !== current) child.nodeValue = next;
      } else if (child.nodeType === 1) {
        visitElement(child);
      }
    }
  };

  if (root.nodeType === 9) {
    if (root.body) visitElement(root.body);
  } else if (root.nodeType === 1) {
    visitElement(root);
  }
}

/**
 * Replace local `.env` save messaging inside `#key-setup` ("POWER UP") when
 * running on Google Cloud Run (`meta[name="oliv-cloudrun"]` or
 * `body[data-oliv-cloudrun="true"]`).
 */
export function syncCloudRunKeySetupNote(doc) {
  if (!doc?.body) return false;
  const isCloudRun =
    doc.body.getAttribute?.('data-oliv-cloudrun') === 'true' ||
    doc
      .querySelector?.('meta[name="oliv-cloudrun"]')
      ?.getAttribute?.('content') === 'true';
  if (!isCloudRun) return false;

  if (doc.body.getAttribute?.('data-oliv-cloudrun') !== 'true') {
    doc.body.setAttribute?.('data-oliv-cloudrun', 'true');
  }

  const keySetup = doc.getElementById?.('key-setup');
  if (!keySetup) return true;

  const desc = keySetup.querySelector?.('#key-setup-description');
  const cloudRunCopy =
    'Running on Google Cloud Run (read-only configuration). Manage GEMINI_API_KEY, FIRMS_MAP_KEY, CESIUM_ION_TOKEN, GOOGLE_MAPS_API_KEY, MAPILLARY_CLIENT_TOKEN, TOMTOM_API_KEY, OPENAQ_API_KEY, OPENWATERS_API_KEY, and Upstash Redis variables in Cloud Run / Secret Manager; local .env writes are disabled.'; // i18n-ignore: O.L.I.V. Cloud Run setup
  if (desc && desc.textContent !== cloudRunCopy) {
    desc.textContent = cloudRunCopy;
  }

  const applyBtn = keySetup.querySelector?.('.key-setup-apply');
  if (applyBtn) {
    applyBtn.hidden = true;
    applyBtn.disabled = true;
  }

  return true;
}

/**
 * Synchronously seed `targetWindow.__OLIV_RUNTIME_CONFIG__` from CSP-safe
 * `<meta>` tags (zero inline scripts), then asynchronously refresh from the
 * passcode-protected `/api/oliv/runtime-config` endpoint so Mapillary,
 * TomTom readiness, and domain-restricted tile tokens unlock at runtime
 * without build-time env baking.
 */
export function hydrateRuntimeConfig(targetWindow = globalThis) {
  if (!targetWindow) return null;
  const doc = targetWindow.document;
  const readMeta = (name) =>
    String(
      doc?.querySelector?.(`meta[name="${name}"]`)?.getAttribute?.('content') ||
        '',
    ).trim();

  const existing =
    targetWindow.__OLIV_RUNTIME_CONFIG__ &&
    typeof targetWindow.__OLIV_RUNTIME_CONFIG__ === 'object'
      ? targetWindow.__OLIV_RUNTIME_CONFIG__
      : {};

  const config = {
    mapillaryClientToken:
      existing.mapillaryClientToken || readMeta('oliv-mapillary-token'),
    hasTomtomKey: Boolean(existing.hasTomtomKey),
    cesiumIonToken: existing.cesiumIonToken || readMeta('oliv-cesium-token'),
    googleMapsApiKey:
      existing.googleMapsApiKey || readMeta('oliv-google-maps-key'),
    cloudRun: existing.cloudRun || readMeta('oliv-cloudrun') === 'true',
  };

  targetWindow.__OLIV_RUNTIME_CONFIG__ = config;
  if (globalThis !== targetWindow) {
    globalThis.__OLIV_RUNTIME_CONFIG__ = config;
  }

  if (typeof targetWindow.fetch === 'function') {
    void targetWindow
      .fetch('/api/oliv/runtime-config', {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(CAPABILITIES_TIMEOUT_MS),
      })
      .then((res) => (res.ok ? res.json() : null))
      .then((remote) => {
        if (!remote || typeof remote !== 'object') return;
        const merged = {
          ...targetWindow.__OLIV_RUNTIME_CONFIG__,
          ...(typeof remote.mapillaryClientToken === 'string' &&
          remote.mapillaryClientToken
            ? { mapillaryClientToken: remote.mapillaryClientToken }
            : {}),
          ...(typeof remote.hasTomtomKey === 'boolean'
            ? { hasTomtomKey: remote.hasTomtomKey }
            : {}),
          ...(typeof remote.cesiumIonToken === 'string' && remote.cesiumIonToken
            ? { cesiumIonToken: remote.cesiumIonToken }
            : {}),
          ...(typeof remote.googleMapsApiKey === 'string' &&
          remote.googleMapsApiKey
            ? { googleMapsApiKey: remote.googleMapsApiKey }
            : {}),
          ...(typeof remote.cloudRun === 'boolean'
            ? { cloudRun: remote.cloudRun }
            : {}),
        };
        targetWindow.__OLIV_RUNTIME_CONFIG__ = merged;
        if (globalThis !== targetWindow) {
          globalThis.__OLIV_RUNTIME_CONFIG__ = merged;
        }
        if (merged.cloudRun && doc?.body) {
          doc.body.setAttribute?.('data-oliv-cloudrun', 'true');
          syncCloudRunKeySetupNote(doc);
        }
      })
      .catch(() => {
        /* runtime-config refresh is optional and non-blocking */
      });
  }

  return config;
}

/**
 * Append camera altitude (`alt=<meters>`) to same-origin `/api/flights` calls
 * when available so the server can select single-cell (< 1,000 km) vs
 * wide-area multi-hub ADS-B mesh (>= 1,000 km) without modifying upstream
 * `src/sources/live/standalone.js`.
 */
export function appendFlightAltitudeParam(url, altitudeMeters, origin) {
  if (typeof url !== 'string' || !url) return url;
  if (!Number.isFinite(altitudeMeters) || altitudeMeters < 0) return url;
  const baseOrigin = origin || 'http://localhost';
  let parsed;
  try {
    parsed = new URL(url, baseOrigin);
  } catch {
    return url;
  }
  const isRelative = url.startsWith('/');
  if (!isRelative && parsed.origin !== baseOrigin) return url;
  if (parsed.pathname !== '/api/flights') return url;
  if (parsed.searchParams.has('alt')) return url;
  parsed.searchParams.set('alt', String(Math.round(altitudeMeters)));
  return isRelative ? `${parsed.pathname}${parsed.search}` : parsed.toString();
}

/**
 * Install an idempotent fetch guard that:
 *  1. Rewrites volunteer `tile.openstreetmap.org` tiles to Carto CDN.
 *  2. Forwards current camera altitude (`alt=<meters>`) on same-origin
 *     `/api/flights` requests to enable wide-area multi-cell ADS-B mesh routing.
 *
 * Flight failovers (`adsb.fi` + `adsb.lol`) and keyless maritime AIS
 * (`openwaters.io`) run strictly server-side with pacing and circuit breakers.
 */
export function installOlivFetchGuard(targetWindow = globalThis) {
  if (!targetWindow || typeof targetWindow.fetch !== 'function') return false;
  if (targetWindow[FETCH_GUARD_SYMBOL]) return false;
  const nativeFetch = targetWindow.fetch.bind(targetWindow);

  const rewriteUrl = (rawUrl) => {
    const afterOsm = rewriteVolunteerOsmUrl(rawUrl);
    const alt =
      targetWindow.__OLIV_CAMERA_ALTITUDE_M__ ??
      globalThis.__OLIV_CAMERA_ALTITUDE_M__;
    return appendFlightAltitudeParam(
      afterOsm,
      alt,
      targetWindow.location?.origin,
    );
  };

  const BRAND_MOTION_SYMBOL = Symbol.for('oliv.brandMotionInstalled');
  const notifyFeed = (rawUrl) => {
    const controller = targetWindow[BRAND_MOTION_SYMBOL];
    if (
      !controller ||
      !isFeedRefreshUrl(rawUrl, targetWindow.location?.origin)
    ) {
      return null;
    }
    controller.notifyFeedFetchStart();
    return controller;
  };

  targetWindow[FETCH_GUARD_SYMBOL] = true;
  targetWindow.fetch = async (input, init) => {
    let rawUrl = '';
    let nextInput = input;
    if (typeof input === 'string') {
      rawUrl = input;
      const rewritten = rewriteUrl(input);
      if (rewritten !== input) nextInput = rewritten;
    } else if (input instanceof URL) {
      rawUrl = input.href;
      const rewritten = rewriteUrl(input.href);
      if (rewritten !== input.href) nextInput = rewritten;
    } else if (typeof input?.url === 'string') {
      rawUrl = input.url;
      const rewritten = rewriteUrl(input.url);
      if (rewritten !== input.url && typeof Request !== 'undefined') {
        nextInput = new Request(rewritten, input);
      }
    }
    const controller = notifyFeed(rawUrl);
    try {
      return await nativeFetch(nextInput, init);
    } finally {
      controller?.notifyFeedFetchEnd();
    }
  };
  return true;
}

/**
 * Auto-select Gemini as default voice/chat provider when only GEMINI_API_KEY
 * is configured on the server and the user has not stored a preference yet,
 * and mirror Cloud Run capability flags onto `document.body`.
 */
export async function seedGeminiDefaultProvider(targetWindow = globalThis) {
  try {
    const doc = targetWindow?.document;
    const storage = targetWindow?.localStorage;
    const isCloudRunMeta =
      doc
        ?.querySelector?.('meta[name="oliv-cloudrun"]')
        ?.getAttribute?.('content') === 'true';
    if (isCloudRunMeta) {
      doc?.body?.setAttribute?.('data-oliv-cloudrun', 'true');
      syncCloudRunKeySetupNote(doc);
    }

    const metaProvider = doc
      ?.querySelector?.('meta[name="oliv-default-provider"]')
      ?.getAttribute?.('content');
    if (
      metaProvider === 'gemini' &&
      storage &&
      !storage.getItem(VOICE_PROVIDER_KEY)
    ) {
      storage.setItem(VOICE_PROVIDER_KEY, 'gemini');
      return 'gemini';
    }
    if (typeof targetWindow?.fetch !== 'function') return null;
    const response = await targetWindow.fetch('/api/oliv/capabilities', {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(CAPABILITIES_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const data = await response.json();
    if (data?.cloudRun && doc?.body) {
      doc.body.setAttribute?.('data-oliv-cloudrun', 'true');
      syncCloudRunKeySetupNote(doc);
    }
    if (
      data?.defaultProvider === 'gemini' &&
      storage &&
      !storage.getItem(VOICE_PROVIDER_KEY)
    ) {
      storage.setItem(VOICE_PROVIDER_KEY, 'gemini');
      return 'gemini';
    }
  } catch {
    /* capability probe is optional and non-blocking */
  }
  return null;
}

const WEBGL_ERROR_PATTERN =
  /webgl|cesium|context\s*(?:lost|creation)|shader|gpu|rendering/i;

function isSplashBlocking(doc) {
  const splash = doc?.getElementById?.('loading-screen');
  return Boolean(splash && !splash.classList?.contains?.('hidden'));
}

function hasLoaderErrorText(doc) {
  const status = doc?.querySelector?.('#loading-screen .loader-status');
  if (!status) return false;
  const text = String(status.textContent || '').trim();
  if (/^error\s*:/i.test(text)) return true;
  const color = String(status.style?.color || '')
    .trim()
    .toLowerCase();
  return color === '#ff4444' || color === 'rgb(255, 68, 68)';
}

function hasMountedCanvas(doc) {
  return Boolean(doc?.querySelector?.('.cesium-widget canvas, canvas'));
}

function clearBlockingSplash(doc) {
  if (!doc) return false;
  doc.documentElement?.removeAttribute?.('data-locale-pending');
  doc.documentElement?.classList?.remove?.('loading-screen-shown');
  doc.body?.classList?.remove?.('loading-screen-shown');
  const splash = doc.getElementById?.('loading-screen');
  if (!splash) return false;
  splash.classList?.add?.('hidden');
  splash.setAttribute?.('data-oliv-watchdog-cleared', 'true');
  if (splash.style) {
    splash.style.pointerEvents = 'none';
  }
  return true;
}

function removeReloadPill(doc) {
  const existing = doc?.getElementById?.('oliv-reload-pill');
  existing?.remove?.();
}

function showReloadPill(doc, { message, onReload } = {}) {
  if (!doc?.body || typeof doc.createElement !== 'function') return null;
  let pill = doc.getElementById?.('oliv-reload-pill');
  if (!pill) {
    pill = doc.createElement('div');
    pill.id = 'oliv-reload-pill';
    pill.setAttribute('role', 'status');
    pill.setAttribute('aria-live', 'polite');
    pill.setAttribute('data-oliv-reload-pill', 'true');
    Object.assign(pill.style, {
      position: 'fixed',
      left: '50%',
      bottom: 'max(18px, env(safe-area-inset-bottom, 18px))',
      transform: 'translateX(-50%)',
      zIndex: '2000',
      display: 'flex',
      alignItems: 'center',
      gap: '10px',
      maxWidth: 'calc(100vw - 24px)',
      padding: '8px 10px 8px 14px',
      borderRadius: '999px',
      background: 'rgba(10, 14, 24, 0.94)',
      border: '1px solid rgba(56, 189, 248, 0.45)',
      boxShadow: '0 10px 28px rgba(0, 0, 0, 0.55)',
      color: '#e2e8f0',
      fontFamily: "ui-monospace, 'JetBrains Mono', monospace",
      fontSize: '12px',
      lineHeight: '1.2',
      backdropFilter: 'blur(10px)',
    });

    const label = doc.createElement('span');
    label.setAttribute('data-oliv-reload-label', 'true');
    label.style.whiteSpace = 'nowrap';
    label.style.overflow = 'hidden';
    label.style.textOverflow = 'ellipsis';
    pill.appendChild(label);

    const reloadBtn = doc.createElement('button');
    reloadBtn.type = 'button';
    reloadBtn.setAttribute('data-oliv-reload-action', 'reload');
    reloadBtn.textContent = 'Reload'; // i18n-ignore: O.L.I.V. pre-catalog boot watchdog
    Object.assign(reloadBtn.style, {
      minHeight: '32px',
      padding: '0 12px',
      border: '0',
      borderRadius: '999px',
      background: '#0ea5e9',
      color: '#f8fafc',
      font: 'inherit',
      fontWeight: '600',
      letterSpacing: '0.06em',
      cursor: 'pointer',
      flexShrink: '0',
    });
    reloadBtn.addEventListener('click', () => {
      if (typeof onReload === 'function') {
        onReload();
      } else {
        doc.defaultView?.location?.reload?.();
      }
    });
    pill.appendChild(reloadBtn);

    const dismissBtn = doc.createElement('button');
    dismissBtn.type = 'button';
    dismissBtn.setAttribute('data-oliv-reload-action', 'dismiss');
    dismissBtn.setAttribute('aria-label', 'Dismiss'); // i18n-ignore: O.L.I.V. pre-catalog boot watchdog
    dismissBtn.textContent = '×'; // i18n-ignore: O.L.I.V. pre-catalog boot watchdog
    Object.assign(dismissBtn.style, {
      width: '28px',
      height: '28px',
      border: '0',
      borderRadius: '999px',
      background: 'transparent',
      color: '#94a3b8',
      fontSize: '16px',
      lineHeight: '1',
      cursor: 'pointer',
      flexShrink: '0',
    });
    dismissBtn.addEventListener('click', () => pill.remove());
    pill.appendChild(dismissBtn);

    doc.body.appendChild(pill);
  }

  const labelEl = pill.querySelector?.('[data-oliv-reload-label]');
  if (labelEl) {
    // i18n-ignore: O.L.I.V. pre-catalog boot watchdog
    labelEl.textContent = message || 'Globe display stalled';
  }
  return pill;
}

/**
 * Non-invasive 6-second mobile splash watchdog:
 *  - If CesiumJS or initial feeds stall past `timeoutMs` (default 6000 ms),
 *    clears the blocking `#loading-screen` overlay and `data-locale-pending`
 *    gracefully so the user is never frozen on the `O.L.I.V. OMNI` splash.
 *  - If WebGL fails to mount (context creation error, context loss, boot error,
 *    or missing canvas at deadline), surfaces a compact 1-tap reload pill.
 *  - If startup completes normally before `timeoutMs`, performs zero DOM edits.
 */
export function installSplashWatchdog(
  targetWindow = globalThis,
  { timeoutMs = SPLASH_WATCHDOG_MS, onReload, force = false } = {},
) {
  const doc = targetWindow?.document;
  if (!targetWindow || !doc) return { disconnect() {} };
  if (!force && targetWindow[WATCHDOG_SYMBOL]) return { disconnect() {} };
  targetWindow[WATCHDOG_SYMBOL] = true;

  let disposed = false;
  let webglFailed = false;
  let failureMessage = '';

  const triggerReload = () => {
    if (typeof onReload === 'function') {
      onReload();
    } else {
      targetWindow.location?.reload?.();
    }
  };

  const handleWebglFailure = (reason) => {
    if (disposed) return;
    webglFailed = true;
    failureMessage = reason || 'WebGL display unavailable'; // i18n-ignore: O.L.I.V. pre-catalog boot watchdog
    if (isSplashBlocking(doc)) {
      clearBlockingSplash(doc);
    }
    showReloadPill(doc, { message: failureMessage, onReload: triggerReload });
  };

  const onContextError = () => {
    // i18n-ignore: O.L.I.V. pre-catalog boot watchdog
    handleWebglFailure('WebGL mount failed');
  };

  const onContextLost = () => {
    // i18n-ignore: O.L.I.V. pre-catalog boot watchdog
    handleWebglFailure('WebGL context lost');
  };

  const onContextRestored = () => {
    if (disposed) return;
    webglFailed = false;
    failureMessage = '';
    removeReloadPill(doc);
  };

  const onWindowError = (event) => {
    const detail = String(event?.message || event?.error?.message || '');
    if (
      WEBGL_ERROR_PATTERN.test(detail) ||
      (isSplashBlocking(doc) && detail.length > 0)
    ) {
      webglFailed = true;
      // i18n-ignore: O.L.I.V. pre-catalog boot watchdog
      failureMessage = 'WebGL mount failed';
    }
  };

  const onUnhandledRejection = (event) => {
    const detail = String(event?.reason?.message || event?.reason || '');
    if (
      WEBGL_ERROR_PATTERN.test(detail) ||
      (isSplashBlocking(doc) && detail.length > 0)
    ) {
      webglFailed = true;
      // i18n-ignore: O.L.I.V. pre-catalog boot watchdog
      failureMessage = 'WebGL mount failed';
    }
  };

  doc.addEventListener?.('webglcontextcreationerror', onContextError, true);
  doc.addEventListener?.('webglcontextlost', onContextLost, true);
  doc.addEventListener?.('webglcontextrestored', onContextRestored, true);
  targetWindow.addEventListener?.('error', onWindowError);
  targetWindow.addEventListener?.('unhandledrejection', onUnhandledRejection);

  const scheduleTimer =
    typeof targetWindow.setTimeout === 'function'
      ? targetWindow.setTimeout.bind(targetWindow)
      : setTimeout;
  const cancelTimer =
    typeof targetWindow.clearTimeout === 'function'
      ? targetWindow.clearTimeout.bind(targetWindow)
      : clearTimeout;

  const timerId = scheduleTimer(() => {
    if (disposed) return;
    const blocking = isSplashBlocking(doc);
    const loaderError = hasLoaderErrorText(doc);
    if (!blocking && !webglFailed && !loaderError) {
      return;
    }
    if (blocking) {
      clearBlockingSplash(doc);
    }
    if (webglFailed || loaderError || !hasMountedCanvas(doc)) {
      showReloadPill(doc, {
        // i18n-ignore: O.L.I.V. pre-catalog boot watchdog
        message: failureMessage || 'Globe display stalled',
        onReload: triggerReload,
      });
    }
  }, timeoutMs);

  return {
    disconnect() {
      if (disposed) return;
      disposed = true;
      cancelTimer(timerId);
      doc.removeEventListener?.(
        'webglcontextcreationerror',
        onContextError,
        true,
      );
      doc.removeEventListener?.('webglcontextlost', onContextLost, true);
      doc.removeEventListener?.(
        'webglcontextrestored',
        onContextRestored,
        true,
      );
      targetWindow.removeEventListener?.('error', onWindowError);
      targetWindow.removeEventListener?.(
        'unhandledrejection',
        onUnhandledRejection,
      );
      delete targetWindow[WATCHDOG_SYMBOL];
    },
  };
}

/**
 * Boot O.L.I.V. client runtime guards and DOM observer.
 */
export function bootOliv(targetWindow = globalThis) {
  if (!targetWindow || targetWindow[BOOT_SYMBOL]) return null;
  targetWindow[BOOT_SYMBOL] = true;

  installOlivFetchGuard(targetWindow);
  hydrateRuntimeConfig(targetWindow);
  void seedGeminiDefaultProvider(targetWindow);
  registerOlivServiceWorker(targetWindow);

  const doc = targetWindow.document;
  if (!doc) return { disconnect() {} };

  const watchdog = installSplashWatchdog(targetWindow);
  const mobileUx = installOlivMobileUx(targetWindow);
  const brandMotion = installOlivBrandMotion(targetWindow);

  let observer = null;
  let scheduled = false;
  const applyBrand = () => {
    scheduled = false;
    rebrandDomTree(doc);
    syncCloudRunKeySetupNote(doc);
    brandMotion?.sync?.();
  };
  const scheduleBrand = () => {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(applyBrand);
  };

  if (doc.readyState === 'loading') {
    doc.addEventListener('DOMContentLoaded', applyBrand, { once: true });
  } else {
    applyBrand();
  }

  const ObserverCtor = targetWindow.MutationObserver;
  if (typeof ObserverCtor === 'function' && doc.documentElement) {
    observer = new ObserverCtor((mutations) => {
      for (const mutation of mutations) {
        if (
          mutation.type === 'childList' &&
          mutation.addedNodes &&
          mutation.addedNodes.length > 0
        ) {
          scheduleBrand();
          return;
        }
      }
    });
    observer.observe(doc.documentElement, {
      childList: true,
      subtree: true,
    });
  }

  return {
    disconnect() {
      observer?.disconnect();
      watchdog?.disconnect();
      mobileUx?.disconnect();
      brandMotion?.disconnect();
    },
  };
}

if (
  typeof window !== 'undefined' &&
  typeof document !== 'undefined' &&
  !globalThis.__OLIV_DISABLE_AUTOBOOT__
) {
  bootOliv(window);
}
