/**
 * Lightweight browser-side O.L.I.V. runtime guard injected via
 * `src/oliv/viteOlivPlugin.mjs`.
 *
 * Responsibilities:
 *  1. Runtime OSM 403 tile fallback: rewrites any dynamic volunteer
 *     `tile.openstreetmap.org` tile URL to Carto CDN.
 *  2. Client-side ADS-B fallback: when an Azure/datacenter proxy cannot reach
 *     OpenSky or adsb.lol within budget, seamlessly falls back from the user's
 *     browser to `https://api.airplanes.live/v2` and normalizes point responses
 *     into the OpenSky state-vector schema.
 *  3. Gemini-first default provider bootstrap: when only `GEMINI_API_KEY` is
 *     configured on the server and no provider preference is saved locally,
 *     seeds `gev.voice.provider` to `gemini` so O.L.I.V. CHAT & Gemini Live
 *     work out of the box without requiring an OpenAI key.
 *  4. Idempotent DOM branding observer: catches any dynamic or non-English
 *     fallback branding strings while preserving all upstream CSS classes.
 */

import { installOlivMobileUx, registerOlivServiceWorker } from './mobileUx.js';

const FETCH_GUARD_SYMBOL = Symbol.for('oliv.fetchGuardInstalled');
const WATCHDOG_SYMBOL = Symbol.for('oliv.splashWatchdogInstalled');
const BOOT_SYMBOL = Symbol.for('oliv.runtimeBooted');
const VOICE_PROVIDER_KEY = 'gev.voice.provider';
const CLIENT_FALLBACK_TIMEOUT_MS = 3800;
const CAPABILITIES_TIMEOUT_MS = 800;
export const SPLASH_WATCHDOG_MS = 6000;
const DEFAULT_CARTO_TILE_BASE =
  'https://a.basemaps.cartocdn.com/rastertiles/voyager';
const AIRPLANES_LIVE_BASE = 'https://api.airplanes.live/v2';
const FOOT_M = 0.3048;
const KNOT_MPS = 0.514444;
const FPM_TO_MPS = 0.00508;

const VOLUNTEER_OSM_HOST_PARTS = Object.freeze([
  'tile',
  'openstreetmap',
  'org',
]);
const VOLUNTEER_OSM_TILE_PATTERN = new RegExp(
  `^https?:\\/\\/(?:[abc]\\.)?${VOLUNTEER_OSM_HOST_PARTS.join('\\.')}\\/(\\d+\\/\\d+\\/\\d+\\.png)(?:[?#].*)?$`,
  'i',
);

const EMITTER_CATEGORY_CODES = Object.freeze({
  A0: 1,
  A1: 2,
  A2: 3,
  A3: 4,
  A4: 5,
  A5: 6,
  A6: 7,
  A7: 8,
  B0: 9,
  B1: 10,
  B2: 11,
  B3: 12,
  B4: 13,
  B6: 14,
  B7: 15,
  C1: 16,
  C2: 17,
  C3: 18,
});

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

function finiteNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * Normalize an `api.airplanes.live/v2/point/...` readsb payload into the
 * OpenSky `{ time, states }` structure consumed by the Flights layer.
 */
export function normalizeAirplanesLivePointToOpenSky(payload) {
  const responseNow = finiteNumber(payload?.now);
  const nowSeconds =
    responseNow === null
      ? Math.floor(Date.now() / 1000)
      : Math.floor(
          responseNow > 10_000_000_000 ? responseNow / 1000 : responseNow,
        );
  const aircraft = Array.isArray(payload?.ac) ? payload.ac : [];
  const states = [];
  const emergencyByIcao = {};
  const typeByIcao = {};
  const seenHex = new Set();

  for (const row of aircraft) {
    const hex = String(row?.hex || '')
      .trim()
      .toLowerCase();
    const lat = finiteNumber(row?.lat);
    const lon = finiteNumber(row?.lon);
    if (
      !hex ||
      lat === null ||
      lon === null ||
      Math.abs(lat) > 90 ||
      Math.abs(lon) > 180 ||
      seenHex.has(hex)
    ) {
      continue;
    }
    seenHex.add(hex);
    const seenPos = Math.max(
      0,
      finiteNumber(row?.seen_pos) ?? finiteNumber(row?.seen) ?? 0,
    );
    const seen = Math.max(0, finiteNumber(row?.seen) ?? seenPos);
    const onGround = row?.alt_baro === 'ground';
    const altBaroFt = onGround ? null : finiteNumber(row?.alt_baro);
    const altGeomFt = finiteNumber(row?.alt_geom);
    const gsKt = finiteNumber(row?.gs);
    const vrFpm =
      finiteNumber(row?.baro_rate) ?? finiteNumber(row?.geom_rate) ?? null;
    const track =
      finiteNumber(row?.track) ?? finiteNumber(row?.true_heading) ?? null;
    const categoryKey = String(row?.category || '')
      .trim()
      .toUpperCase();

    states.push([
      hex,
      String(row?.flight || row?.r || '').trim() || null,
      null,
      Math.max(0, nowSeconds - seenPos),
      Math.max(0, nowSeconds - seen),
      lon,
      lat,
      altBaroFt === null ? null : altBaroFt * FOOT_M,
      onGround,
      gsKt === null ? null : gsKt * KNOT_MPS,
      track,
      vrFpm === null ? null : vrFpm * FPM_TO_MPS,
      null,
      altGeomFt === null ? null : altGeomFt * FOOT_M,
      row?.squawk || null,
      row?.spi === 1,
      0,
      EMITTER_CATEGORY_CODES[categoryKey] || 0,
    ]);

    if (typeof row?.emergency === 'string' && row.emergency.trim()) {
      emergencyByIcao[hex] = row.emergency.trim().toLowerCase();
    }
    if (typeof row?.t === 'string' && row.t.trim()) {
      typeByIcao[hex] = row.t.trim().toUpperCase();
    }
  }

  return {
    time: nowSeconds,
    states,
    ...(Object.keys(emergencyByIcao).length ? { emergencyByIcao } : {}),
    ...(Object.keys(typeByIcao).length ? { typeByIcao } : {}),
  };
}

/**
 * Rebrand runtime UI text without altering env var tokens like `GEV_ALLOWED_HOSTS`.
 */
export function rebrandText(value) {
  if (typeof value !== 'string' || !value) return value;
  return value
    .replace(/\bGOD'S EYE VIEW\b/g, 'O.L.I.V. OMNI')
    .replace(/\bGod's Eye View\b/g, 'O.L.I.V.')
    .replace(/\bGEV CHAT\b/g, 'O.L.I.V. CHAT')
    .replace(/\bAsk GEV\b/g, 'Ask O.L.I.V.')
    .replace(/\bask GEV\b/g, 'ask O.L.I.V.')
    .replace(/\bMessage GEV\b/g, 'Message O.L.I.V.')
    .replace(/\bTalk to GEV\b/g, 'Talk to O.L.I.V.')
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

function parseRequestUrl(input, baseOrigin = 'http://localhost') {
  try {
    if (typeof input === 'string') return new URL(input, baseOrigin);
    if (input instanceof URL) return input;
    if (typeof input?.url === 'string') return new URL(input.url, baseOrigin);
  } catch {
    return null;
  }
  return null;
}

async function fetchBrowserAirplanesLiveFlights(url, nativeFetch, signal) {
  const lat = finiteNumber(url.searchParams.get('lat'));
  const lon = finiteNumber(url.searchParams.get('lon'));
  if (lat === null || lon === null) return null;
  const roundedLat = Math.round(lat * 4) / 4;
  const roundedLon = Math.round(lon * 4) / 4;
  const timeout = AbortSignal.timeout(CLIENT_FALLBACK_TIMEOUT_MS);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const upstream = await nativeFetch(
    `${AIRPLANES_LIVE_BASE}/point/${roundedLat}/${roundedLon}/250`,
    {
      headers: { Accept: 'application/json' },
      credentials: 'omit',
      signal: combined,
    },
  );
  if (!upstream.ok) return null;
  const payload = await upstream.json();
  const normalized = normalizeAirplanesLivePointToOpenSky(payload);
  return new Response(JSON.stringify(normalized), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Feed-Source': 'airplanes.live (browser)',
      'X-Flight-Source': 'airplanes.live',
      'X-Flight-Coverage': '250nm browser fallback',
      'X-Flight-Count': String(normalized.states.length),
    },
  });
}

async function fetchBrowserAirplanesLiveMilitary(nativeFetch, signal) {
  const timeout = AbortSignal.timeout(CLIENT_FALLBACK_TIMEOUT_MS);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const upstream = await nativeFetch(`${AIRPLANES_LIVE_BASE}/mil`, {
    headers: { Accept: 'application/json' },
    credentials: 'omit',
    signal: combined,
  });
  if (!upstream.ok) return null;
  const body = await upstream.text();
  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Feed-Source': 'airplanes.live',
      'X-Feed-Cache': 'MISS',
    },
  });
}

/**
 * Install an idempotent fetch guard that:
 *  - Rewrites volunteer `tile.openstreetmap.org` tiles to Carto CDN.
 *  - Provides browser-side `api.airplanes.live/v2` failover for `/api/flights`
 *    and `/api/military` when server-side datacenter IPs are throttled.
 */
export function installOlivFetchGuard(targetWindow = globalThis) {
  if (!targetWindow || typeof targetWindow.fetch !== 'function') return false;
  if (targetWindow[FETCH_GUARD_SYMBOL]) return false;
  const nativeFetch = targetWindow.fetch.bind(targetWindow);
  const baseOrigin = targetWindow.location?.origin || 'http://localhost';

  targetWindow[FETCH_GUARD_SYMBOL] = true;
  targetWindow.fetch = async (input, init) => {
    if (typeof input === 'string') {
      const rewritten = rewriteVolunteerOsmUrl(input);
      if (rewritten !== input) return nativeFetch(rewritten, init);
    } else if (input instanceof URL) {
      const rewritten = rewriteVolunteerOsmUrl(input.href);
      if (rewritten !== input.href) return nativeFetch(rewritten, init);
    } else if (typeof input?.url === 'string') {
      const rewritten = rewriteVolunteerOsmUrl(input.url);
      if (rewritten !== input.url && typeof Request !== 'undefined') {
        return nativeFetch(new Request(rewritten, input), init);
      }
    }

    const parsed = parseRequestUrl(input, baseOrigin);
    const method = String(init?.method || input?.method || 'GET').toUpperCase();
    const isFlights =
      method === 'GET' &&
      parsed?.origin === baseOrigin &&
      parsed.pathname === '/api/flights';
    const isMilitary =
      method === 'GET' &&
      parsed?.origin === baseOrigin &&
      parsed.pathname === '/api/military';

    if (!isFlights && !isMilitary) {
      return nativeFetch(input, init);
    }

    const signal = init?.signal ?? input?.signal;
    let response = null;
    let firstError = null;
    try {
      response = await nativeFetch(input, init);
      if (response.ok) return response;
    } catch (error) {
      if (signal?.aborted) throw error;
      firstError = error;
    }

    const fallbackAllowed =
      firstError !== null ||
      [429, 502, 503, 504].includes(response?.status) ||
      response?.headers?.get?.('x-oliv-client-fallback') === 'airplanes.live';

    if (fallbackAllowed) {
      try {
        const direct = isFlights
          ? await fetchBrowserAirplanesLiveFlights(parsed, nativeFetch, signal)
          : await fetchBrowserAirplanesLiveMilitary(nativeFetch, signal);
        if (direct) return direct;
      } catch {
        /* preserve original server response or error */
      }
    }

    if (response) return response;
    throw firstError;
  };
  return true;
}

/**
 * Auto-select Gemini as default voice/chat provider when only GEMINI_API_KEY
 * is configured on the server and the user has not stored a preference yet.
 */
export async function seedGeminiDefaultProvider(targetWindow = globalThis) {
  try {
    const storage = targetWindow?.localStorage;
    if (!storage || storage.getItem(VOICE_PROVIDER_KEY)) return null;
    const metaProvider = targetWindow?.document
      ?.querySelector?.('meta[name="oliv-default-provider"]')
      ?.getAttribute?.('content');
    if (metaProvider === 'gemini') {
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
    if (
      data?.defaultProvider === 'gemini' &&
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
  void seedGeminiDefaultProvider(targetWindow);
  registerOlivServiceWorker(targetWindow);

  const doc = targetWindow.document;
  if (!doc) return { disconnect() {} };

  const watchdog = installSplashWatchdog(targetWindow);
  const mobileUx = installOlivMobileUx(targetWindow);

  let observer = null;
  let scheduled = false;
  const applyBrand = () => {
    scheduled = false;
    rebrandDomTree(doc);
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
