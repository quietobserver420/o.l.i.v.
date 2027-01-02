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

import { installAnomalyLayer } from './anomalyLayer.mjs';
import {
  installOlivBrandMotion,
  isFeedRefreshUrl,
  OLIV_BRAND_COLORS,
  OLIV_HUD_STATES,
} from './brandMotion.js';
import { installChronosStudio } from './chronosStudio.js';
import { installCraftTrails } from './craftTrails.mjs';
import { installDiagnosticsModal } from './diagnosticsModal.mjs';
import { createOlivNode } from './domKit.mjs';
import { installEntityInspector } from './entityInspector.mjs';
import { installH3ArchiveLayer } from './h3ArchiveLayer.mjs';
import {
  HIBERNATE_DELAY_MS,
  installHibernateGuard,
  showOlivHudToast,
} from './hibernateGuard.mjs';
import { installKinematicsBridge } from './kinematicsBridge.mjs';
import { installLayersMenuIntegration } from './layersMenuIntegration.mjs';
import { installLivingWorldLayer } from './livingWorldLayer.mjs';
import { installOlivMobileUx, registerOlivServiceWorker } from './mobileUx.js';
import { installMultiHitSelector } from './multiHitSelector.mjs';
import {
  geodeticToCartesian3,
  haversineDistanceKm,
  installMyLocationBeacon,
} from './myLocation.mjs';
import { installOmniProbe } from './omniProbe.mjs';
import { installOntologyDrawer } from './ontologyDrawer.mjs';
import { installOverlayStabilizer } from './overlayStabilizer.mjs';
import { installPillBillboardAtlas } from './pillBillboardAtlas.mjs';
import { installPlacePinAnywhere } from './placePinAnywhere.mjs';
import { installQuickGuideModal } from './quickGuideModal.mjs';
import { installRealtimeWeatherLayer } from './realtimeWeatherLayer.mjs';
import { installRfSpectrumLayer } from './rfSpectrumLayer.mjs';
import { installSimulacrumScrubber } from './simulacrumScrubber.mjs';
import { installSseDeltaClient } from './sseDeltaClient.mjs';
import { installSovereignVault } from './storageVault.mjs';
import { installStoryStudio } from './storyStudio.mjs';

export {
  HIBERNATE_DELAY_MS,
  installAnomalyLayer,
  installChronosStudio,
  installCraftTrails,
  installDiagnosticsModal,
  installEntityInspector,
  installH3ArchiveLayer,
  installHibernateGuard,
  installKinematicsBridge,
  installLayersMenuIntegration,
  installLivingWorldLayer,
  installMultiHitSelector,
  installMyLocationBeacon,
  installOlivBrandMotion,
  installOmniProbe,
  installOntologyDrawer,
  installOverlayStabilizer,
  installPillBillboardAtlas,
  installPlacePinAnywhere,
  installQuickGuideModal,
  installRealtimeWeatherLayer,
  installRfSpectrumLayer,
  installSimulacrumScrubber,
  installSovereignVault,
  installSseDeltaClient,
  installStoryStudio,
  isFeedRefreshUrl,
  OLIV_BRAND_COLORS,
  OLIV_HUD_STATES,
  showOlivHudToast,
};

export const SA_REGIONAL_PRESET = Object.freeze({
  lat: -34.4374,
  lon: 138.5099,
  heightM: 85_000,
});
export const MALLALA_OVERHEAD_PRESET = Object.freeze({
  lat: -34.4374,
  lon: 138.5099,
  heightM: 1_800,
});
export const AUSTRALIA_ORBIT_PRESET = Object.freeze({
  lat: -25.2744,
  lon: 133.7751,
  heightM: 6_500_000,
});
export const CREST_MENU_OUTSIDE_DEBOUNCE_MS = 400;
export const HUD_SUMMARY_SETTLE_MS = 2_500;
export const HUD_SUMMARY_MIN_PAN_KM = 5;

const FETCH_GUARD_SYMBOL = Symbol.for('oliv.fetchGuardInstalled');
const WATCHDOG_SYMBOL = Symbol.for('oliv.splashWatchdogInstalled');
const CREST_MENU_SYMBOL = Symbol.for('oliv.crestQuickMenuInstalled');
const BOOT_SYMBOL = Symbol.for('oliv.runtimeBooted');
const VOICE_PROVIDER_KEY = 'gev.voice.provider';
const CUSTOM_HOME_PREF_ID = 'custom_home';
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
    .replace(/\bOpen this moment in GEV\b/g, 'Open this moment in O.L.I.V.')
    .replace(/\bGEV news\b/gi, 'O.L.I.V. news');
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
    cesiumIonToken: existing.cesiumIonToken || readMeta('oliv-cesium-token'),
    googleMapsApiKey:
      existing.googleMapsApiKey || readMeta('oliv-google-maps-key'),
    mapillaryClientToken:
      existing.mapillaryClientToken || readMeta('oliv-mapillary-token'),
    hasTomtomKey: Boolean(existing.hasTomtomKey),
    hasOpenAqKey: Boolean(existing.hasOpenAqKey),
    hasFirmsKey: Boolean(existing.hasFirmsKey),
    hasOpenWatersKey: Boolean(existing.hasOpenWatersKey),
    hasOpenSkyKey: Boolean(existing.hasOpenSkyKey),
    hasGeminiKey: Boolean(existing.hasGeminiKey),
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
          ...(typeof remote.hasOpenAqKey === 'boolean'
            ? { hasOpenAqKey: remote.hasOpenAqKey }
            : {}),
          ...(typeof remote.hasFirmsKey === 'boolean'
            ? { hasFirmsKey: remote.hasFirmsKey }
            : {}),
          ...(typeof remote.hasOpenWatersKey === 'boolean'
            ? { hasOpenWatersKey: remote.hasOpenWatersKey }
            : {}),
          ...(typeof remote.hasOpenSkyKey === 'boolean'
            ? { hasOpenSkyKey: remote.hasOpenSkyKey }
            : {}),
          ...(typeof remote.hasGeminiKey === 'boolean'
            ? { hasGeminiKey: remote.hasGeminiKey }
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
 * Classify camera altitude into coarse operational tiers so HUD summary quota
 * guarding skips minor pans (< 5 km) within the same altitude tier while
 * allowing genuine zoom transitions.
 */
export function classifyAltitudeTier(altitudeMeters) {
  const h = Number(altitudeMeters);
  if (!Number.isFinite(h) || h < 0) return 'unknown';
  if (h < 50_000) return 'local';
  if (h < 1_000_000) return 'regional';
  return 'orbital';
}

function isHudSummaryEndpoint(rawUrl, origin = 'http://localhost') {
  if (typeof rawUrl !== 'string' || !rawUrl) return false;
  try {
    const parsed = new URL(rawUrl, origin);
    const isRelative = rawUrl.startsWith('/');
    if (!isRelative && parsed.origin !== origin) return false;
    return (
      parsed.pathname === '/api/openai/hud-summary' ||
      parsed.pathname === '/api/gemini/hud-summary'
    );
  } catch {
    return false;
  }
}

function extractHudSummaryCameraContext(bodyString, targetWindow) {
  let payload = null;
  if (typeof bodyString === 'string' && bodyString.trim()) {
    try {
      payload = JSON.parse(bodyString);
    } catch {
      payload = null;
    }
  }
  const lat = Number(
    payload?.lat ??
      payload?.latitude ??
      payload?.camera?.lat ??
      payload?.camera?.latitude ??
      payload?.view?.lat,
  );
  const lon = Number(
    payload?.lon ??
      payload?.lng ??
      payload?.longitude ??
      payload?.camera?.lon ??
      payload?.camera?.longitude ??
      payload?.view?.lon,
  );
  const alt = Number(
    payload?.altitude ??
      payload?.altitudeMeters ??
      payload?.eyeHeight ??
      payload?.height ??
      payload?.camera?.height ??
      payload?.camera?.altitude ??
      targetWindow?.__OLIV_CAMERA_ALTITUDE_M__,
  );
  const layersKey = Array.isArray(payload?.enabledLayerLabels)
    ? payload.enabledLayerLabels.join('|')
    : Array.isArray(payload?.layers)
      ? payload.layers.join('|')
      : '';
  return {
    lat: Number.isFinite(lat) ? lat : null,
    lon: Number.isFinite(lon) ? lon : null,
    altitude: Number.isFinite(alt) ? alt : null,
    tier: classifyAltitudeTier(alt),
    layersKey,
  };
}

/**
 * Create a client-side AI HUD summary quota guard:
 *  - Suppresses automatic HUD readouts while hidden or hibernated.
 *  - Enforces `>= 2500ms` settle time between requests.
 *  - Skips `< 5 km` pans at the same altitude tier (and unchanged layers),
 *    returning the cached readout instead of burning Gemini Flash-Lite quota.
 */
export function createHudSummaryQuotaGuard({
  settleMs = HUD_SUMMARY_SETTLE_MS,
  minPanKm = HUD_SUMMARY_MIN_PAN_KM,
  now = () => Date.now(),
} = {}) {
  let lastDispatchedAt = -Infinity;
  let lastContext = null;
  let lastPayload = { summary: null, feedState: null, cached: true };

  return {
    evaluate({
      bodyString = '',
      visibilityState = 'visible',
      hibernated = false,
      targetWindow = null,
    } = {}) {
      if (hibernated || visibilityState === 'hidden') {
        return {
          allow: false,
          reason: hibernated ? 'hibernated' : 'hidden',
          cachedPayload: lastPayload,
        };
      }
      const ts = now();
      const ctx = extractHudSummaryCameraContext(bodyString, targetWindow);
      if (ts - lastDispatchedAt < settleMs) {
        return {
          allow: false,
          reason: 'debounced',
          cachedPayload: lastPayload,
        };
      }
      if (
        lastContext &&
        ctx.lat !== null &&
        ctx.lon !== null &&
        lastContext.lat !== null &&
        lastContext.lon !== null &&
        ctx.tier === lastContext.tier &&
        ctx.layersKey === lastContext.layersKey
      ) {
        const distKm = haversineDistanceKm(
          lastContext.lat,
          lastContext.lon,
          ctx.lat,
          ctx.lon,
        );
        if (distKm < minPanKm) {
          return {
            allow: false,
            reason: 'pan-under-threshold',
            distanceKm: distKm,
            cachedPayload: lastPayload,
          };
        }
      }
      return { allow: true, context: ctx, dispatchedAt: ts };
    },
    recordDispatched(context, payload, dispatchedAt = now()) {
      lastDispatchedAt = dispatchedAt;
      if (context) lastContext = context;
      if (payload && typeof payload === 'object') {
        lastPayload = payload;
      }
    },
    reset() {
      lastDispatchedAt = -Infinity;
      lastContext = null;
      lastPayload = { summary: null, feedState: null, cached: true };
    },
  };
}

/**
 * Install an idempotent fetch guard that:
 *  1. Rewrites volunteer `tile.openstreetmap.org` tiles to Carto CDN.
 *  2. Forwards current camera altitude (`alt=<meters>`) on same-origin
 *     `/api/flights` requests to enable wide-area multi-cell ADS-B mesh routing.
 *  3. Enforces HUD summary quota guarding (`>= 2500ms` settle time, `< 5 km`
 *     same-tier pan skip, hidden/hibernated suppression).
 *  4. Pauses periodic live-feed polling while hibernated (`data-oliv-hibernated`).
 *
 * Flight failovers (`adsb.fi` + `adsb.lol`) and keyless maritime AIS
 * (`openwaters.io`) run strictly server-side with pacing and circuit breakers.
 */
export function installOlivFetchGuard(
  targetWindow = globalThis,
  { hudQuotaGuard = createHudSummaryQuotaGuard() } = {},
) {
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
  targetWindow.__OLIV_HUD_QUOTA_GUARD__ = hudQuotaGuard;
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

    const doc = targetWindow.document;
    const hibernated =
      doc?.documentElement?.getAttribute?.('data-oliv-hibernated') === 'true';
    const method = String(
      init?.method || (typeof input === 'object' ? input?.method : '') || 'GET',
    ).toUpperCase();

    // Suppress AI HUD summaries when hidden/hibernated, debounced < 2500ms, or < 5km same-tier pan
    if (
      method === 'POST' &&
      isHudSummaryEndpoint(rawUrl, targetWindow.location?.origin)
    ) {
      const bodyStr = typeof init?.body === 'string' ? init.body : '';
      const decision = hudQuotaGuard.evaluate({
        bodyString: bodyStr,
        visibilityState: doc?.visibilityState || 'visible',
        hibernated,
        targetWindow,
      });
      if (!decision.allow) {
        return new Response(
          JSON.stringify({
            ...decision.cachedPayload,
            suppressed: decision.reason,
          }),
          {
            status: 200,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'X-OLIV-HUD-Guard': decision.reason,
            },
          },
        );
      }
      const res = await nativeFetch(nextInput, init);
      try {
        const cloned = res.clone();
        const json = await cloned.json();
        hudQuotaGuard.recordDispatched(
          decision.context,
          json,
          decision.dispatchedAt,
        );
      } catch {
        hudQuotaGuard.recordDispatched(
          decision.context,
          null,
          decision.dispatchedAt,
        );
      }
      return res;
    }

    // While hibernated, block periodic live-feed GET polls so Cloud Run scales to zero
    if (
      hibernated &&
      method === 'GET' &&
      isFeedRefreshUrl(rawUrl, targetWindow.location?.origin)
    ) {
      return new Response(null, {
        status: 204,
        headers: { 'X-OLIV-Hibernated': 'true' },
      });
    }

    // Route USGS all_day GeoJSON through our Upstash-backed proxy first so
    // Cloud Run cold starts and upstream blips serve cached earthquakes cleanly,
    // falling back to direct browser fetch if the proxy is unavailable.
    if (
      method === 'GET' &&
      /^https:\/\/earthquake\.usgs\.gov\/earthquakes\/feed\/v1\.0\/summary\/all_day\.geojson(?:[?#].*)?$/i.test(
        rawUrl,
      )
    ) {
      const controller = notifyFeed(rawUrl);
      try {
        const proxied = await nativeFetch('/api/oliv/usgs-earthquakes', {
          credentials: 'same-origin',
          headers: { Accept: 'application/json' },
          ...(init?.signal ? { signal: init.signal } : {}),
        });
        if (proxied?.ok) return proxied;
      } catch {
        /* fall back cleanly to direct USGS fetch */
      } finally {
        controller?.notifyFeedFetchEnd();
      }
      return nativeFetch(nextInput, init);
    }

    // Detect same-origin CelesTrak GP & SATCAT requests for Tier (c) browser-direct
    // CORS fallback & background session warm while datacenter IP is cooling down.
    let celestrakReq = null;
    if (method === 'GET') {
      try {
        const parsed = new URL(
          rawUrl,
          targetWindow.location?.origin || 'http://localhost',
        );
        const isSameOrigin =
          rawUrl.startsWith('/') ||
          parsed.origin ===
            (targetWindow.location?.origin || 'http://localhost');
        if (isSameOrigin) {
          const gpMatch = /^\/api\/celestrak\/([A-Za-z0-9-]+)$/.exec(
            parsed.pathname,
          );
          const satcatMatch = /^\/api\/celestrak-satcat\/([A-Za-z0-9-]+)$/.exec(
            parsed.pathname,
          );
          if (gpMatch) celestrakReq = { kind: 'gp', group: gpMatch[1] };
          else if (satcatMatch)
            celestrakReq = { kind: 'satcat', group: satcatMatch[1] };
        }
      } catch {
        /* ignore malformed URL */
      }
    }

    const warmCelesTrakFromBrowser = async ({ kind, group }) => {
      const candidates =
        kind === 'gp'
          ? [
              `https://celestrak.org/NORAD/elements/gp.php?GROUP=${encodeURIComponent(group)}&FORMAT=json`,
              `https://raw.githubusercontent.com/satvisorcom/satvisor-data/master/celestrak/json/${encodeURIComponent(group)}.json`,
              `https://raw.githubusercontent.com/satvisorcom/satvisor-data/master/celestrak/${encodeURIComponent(group)}.tle`,
            ]
          : [
              `https://celestrak.org/satcat/records.php?GROUP=${encodeURIComponent(group)}&FORMAT=CSV`,
              `https://raw.githubusercontent.com/satvisorcom/satvisor-data/master/celestrak/satcat/${encodeURIComponent(group)}.csv`,
            ];
      for (const candidateUrl of candidates) {
        try {
          const direct = await nativeFetch(candidateUrl, {
            mode: 'cors',
            credentials: 'omit',
            signal: AbortSignal.timeout(8_000),
          });
          if (!direct?.ok) continue;
          const body = await direct.text();
          const valid =
            kind === 'gp'
              ? /^\s*\[/.test(body) || /^1\s+\d/m.test(body)
              : /^OBJECT_NAME,/.test(body);
          if (!valid) continue;
          void nativeFetch('/api/oliv/celestrak-warm', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ kind, group, body }),
          }).catch(() => {});
          return body;
        } catch {
          /* try next candidate */
        }
      }
      return null;
    };

    const controller = notifyFeed(rawUrl);
    try {
      const response = await nativeFetch(nextInput, init);
      if (celestrakReq) {
        const warmKey = `${celestrakReq.kind}:${celestrakReq.group}`;
        targetWindow.__OLIV_CELESTRAK_WARMED__ ||= new Set();
        if (!response?.ok) {
          const directBody = await warmCelesTrakFromBrowser(celestrakReq);
          if (directBody) {
            targetWindow.__OLIV_CELESTRAK_WARMED__.add(warmKey);
            return new Response(directBody, {
              status: 200,
              headers: {
                'Content-Type':
                  celestrakReq.kind === 'gp'
                    ? 'application/json; charset=utf-8'
                    : 'text/plain; charset=utf-8',
                'X-OLIV-Celestrak-Source': 'client-cors-fallback',
              },
            });
          }
        } else if (
          response.headers?.get?.('X-OLIV-Celestrak-Needs-Warm') === '1' &&
          !targetWindow.__OLIV_CELESTRAK_WARMED__.has(warmKey)
        ) {
          targetWindow.__OLIV_CELESTRAK_WARMED__.add(warmKey);
          void warmCelesTrakFromBrowser(celestrakReq);
        }
      }
      return response;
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

    const reloadBtn = createOlivNode(doc, 'button');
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

    const dismissBtn = createOlivNode(doc, 'button');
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

const CREST_MENU_STYLES = `
/* ── O.L.I.V. Top-Left Phoenix Crest Quick-Action Menu ── */
#title-bar .title-logo {
  -webkit-touch-callout: none !important;
  user-select: none !important;
  -webkit-user-select: none !important;
  touch-action: manipulation !important;
}

#oliv-crest-menu-trigger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  margin-left: 2px;
  padding: 0;
  border-radius: 999px;
  border: 1px solid rgba(0, 229, 255, 0.34);
  background: rgba(8, 12, 20, 0.88);
  color: var(--oliv-cyan, #00E5FF);
  font: 700 10px/1 var(--font-mono, ui-monospace, monospace);
  cursor: pointer;
  flex-shrink: 0;
  vertical-align: middle;
}

#oliv-crest-menu-trigger:hover,
#oliv-crest-menu-trigger:focus-visible {
  border-color: var(--oliv-gold, #D4AF37);
  color: var(--oliv-gold, #D4AF37);
  outline: none;
}

#oliv-crest-menu,
#oliv-sovereign-menu {
  position: fixed;
  top: max(62px, calc(env(safe-area-inset-top, 0px) + 56px));
  left: 12px;
  z-index: 1380;
  width: min(296px, calc(100vw - 24px));
  max-height: calc(100dvh - 136px);
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  padding: 0 8px 14px;
  border-radius: 12px;
  border: 1px solid rgba(0, 229, 255, 0.38);
  background: rgba(8, 12, 20, 0.96);
  color: #e8f1f8;
  box-shadow: 0 18px 44px rgba(0, 0, 0, 0.72), 0 0 24px rgba(0, 229, 255, 0.12);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  display: flex;
  flex-direction: column;
  gap: 4px;
  box-sizing: border-box;
  font-family: var(--font-mono, ui-monospace, monospace);
}

#oliv-crest-menu[hidden],
#oliv-sovereign-menu[hidden] {
  display: none !important;
  width: 0 !important;
  height: 0 !important;
}

#oliv-crest-menu .oliv-menu-kicker {
  position: sticky;
  top: 0;
  z-index: 5;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 9.5px;
  letter-spacing: 0.16em;
  color: var(--oliv-gold, #D4AF37);
  background: #080c14;
  padding: 10px 8px 8px;
  margin: 0 -8px 4px;
  border-bottom: 1px solid rgba(0, 229, 255, 0.18);
  flex: 0 0 auto;
}

#oliv-crest-menu .oliv-menu-close {
  appearance: none;
  border: 1px solid rgba(0, 229, 255, 0.34);
  border-radius: 6px;
  background: rgba(12, 22, 38, 0.94);
  color: #e2e8f0;
  font: 700 12px/1 var(--font-mono, ui-monospace, monospace);
  width: 22px;
  height: 22px;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex: 0 0 auto;
}

#oliv-crest-menu .oliv-menu-close:hover,
#oliv-crest-menu .oliv-menu-close:focus-visible {
  border-color: var(--oliv-gold, #D4AF37);
  color: var(--oliv-gold, #D4AF37);
  outline: none;
}

#oliv-crest-menu .oliv-menu-section {
  font-size: 8.5px;
  font-weight: 700;
  letter-spacing: 0.14em;
  color: rgba(148, 163, 184, 0.88);
  padding: 6px 8px 3px;
  margin-top: 3px;
  border-top: 1px solid rgba(148, 163, 184, 0.16);
  text-transform: uppercase;
  flex: 0 0 auto;
}

#oliv-crest-menu .oliv-menu-section:first-of-type {
  border-top: 0;
  margin-top: 0;
  padding-top: 2px;
}

#oliv-crest-menu .oliv-menu-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  flex: 0 0 auto;
  padding: 8px 10px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: rgba(16, 26, 40, 0.6);
  color: #e2f1f8;
  font: 500 11px/1.3 var(--font-mono, ui-monospace, monospace);
  text-align: left;
  cursor: pointer;
}

#oliv-crest-menu .oliv-menu-item:hover,
#oliv-crest-menu .oliv-menu-item:focus-visible {
  border-color: rgba(0, 229, 255, 0.5);
  background: rgba(0, 229, 255, 0.12);
  color: #ffffff;
  outline: none;
}

#oliv-crest-menu .oliv-menu-badge {
  font-size: 9.5px;
  padding: 2px 6px;
  border-radius: 999px;
  border: 1px solid rgba(0, 229, 255, 0.4);
  color: var(--oliv-cyan, #00E5FF);
  flex-shrink: 0;
}

#oliv-crest-menu .oliv-menu-badge[data-active='true'] {
  border-color: var(--oliv-gold, #D4AF37);
  color: var(--oliv-gold, #D4AF37);
}

/* Phase 3B.3.1 (1C): Disable JetBrains Mono contextual ligatures on telemetry cards & overlay canvas so <> never morphs into a hollow diamond */
#entity-card,
.entity-card,
.entity-card *,
.tracked-readout,
.tracked-readout *,
.nearby-lists,
.nearby-lists *,
#selected-vessel-hud,
#selected-flight-hud,
canvas {
  font-variant-ligatures: none !important;
  font-feature-settings: "calt" 0, "liga" 0 !important;
}
`;

/**
 * Attach the compact 1-tap `O.L.I.V. SOVEREIGN COMMAND` quick-action menu to
 * the top-left O.L.I.V. Phoenix HUD crest (suppressing upstream's redundant
 * globe-reset tap via capture `stopImmediatePropagation`, preventing mobile
 * touch callouts/contextmenu, and guarding outside dismissal with a 400ms
 * debounce so holding & releasing never flashes/auto-closes the menu).
 */
export function installCrestQuickMenu(
  targetWindow = globalThis,
  {
    getRenderBridge = () =>
      targetWindow.__olivRenderBridge || globalThis.__olivRenderBridge || null,
    vault = null,
    hibernateGuard = null,
    outsideDismissDebounceMs = CREST_MENU_OUTSIDE_DEBOUNCE_MS,
    now = () => Date.now(),
  } = {},
) {
  const doc = targetWindow?.document;
  if (!targetWindow || !doc) {
    return {
      open: () => {},
      close: () => {},
      toggle: () => {},
      isOpen: () => false,
      sync: () => {},
      setCurrentViewAsCustomHome: async () => null,
      jumpToCustomHome: async () => false,
      disconnect: () => {},
    };
  }
  if (targetWindow[CREST_MENU_SYMBOL]) {
    return targetWindow[CREST_MENU_SYMBOL];
  }

  let disposed = false;
  let isOpen = false;
  let openedAt = 0;
  let suppressClickUntil = 0;
  let boundLogo = null;

  const getVault = () => vault || targetWindow.olivVault || null;
  const getHibernate = () =>
    hibernateGuard || targetWindow.olivHibernate || null;

  const ensureStyles = () => {
    if (!doc.head || doc.getElementById('oliv-crest-menu-styles')) return;
    const style = doc.createElement('style');
    style.id = 'oliv-crest-menu-styles';
    style.textContent = CREST_MENU_STYLES;
    doc.head.appendChild(style);
  };

  const flyToPreset = (preset, label) => {
    const bridge = getRenderBridge();
    let ok = false;
    if (bridge?.isReady?.() && typeof bridge.flyToDegrees === 'function') {
      ok = Boolean(
        bridge.flyToDegrees({
          lon: preset.lon,
          lat: preset.lat,
          height: preset.heightM ?? preset.height,
          headingDeg: preset.headingDeg ?? 0,
          pitchDeg: preset.pitchDeg ?? -90,
          duration: preset.duration ?? 1.4,
        }),
      );
    }
    // i18n-ignore: O.L.I.V. crest menu toast
    showOlivHudToast(
      doc,
      ok ? `FLYING TO ${label}` : `${label} — GLOBE NOT READY`,
      {
        durationMs: 2400,
        tone: ok ? 'cyan' : 'gold',
      },
    );
    return ok;
  };

  const readCurrentCameraView = () => {
    const bridge = getRenderBridge();
    if (bridge?.isReady?.() && typeof bridge.getCameraView === 'function') {
      const bridgeView = bridge.getCameraView();
      if (
        bridgeView &&
        Number.isFinite(bridgeView.lat) &&
        Number.isFinite(bridgeView.lon)
      ) {
        return {
          lat: bridgeView.lat,
          lon: bridgeView.lon,
          heightM: Number.isFinite(bridgeView.height)
            ? bridgeView.height
            : 10_000,
          headingDeg: Number.isFinite(bridgeView.headingDeg)
            ? bridgeView.headingDeg
            : 0,
          pitchDeg: Number.isFinite(bridgeView.pitchDeg)
            ? bridgeView.pitchDeg
            : -90,
        };
      }
    }
    return null;
  };

  const setCurrentViewAsCustomHome = async () => {
    const view = readCurrentCameraView();
    if (!view) {
      // i18n-ignore: O.L.I.V. custom home toast
      showOlivHudToast(doc, 'CAMERA VIEW NOT READY YET', {
        durationMs: 2400,
        tone: 'gold',
      });
      return null;
    }
    const v = getVault();
    if (v?.setPreference) {
      await v.setPreference(CUSTOM_HOME_PREF_ID, view);
    }
    // i18n-ignore: O.L.I.V. custom home saved toast
    showOlivHudToast(doc, 'CUSTOM HOME SAVED TO LOCAL VAULT', {
      durationMs: 2600,
      tone: 'gold',
    });
    return view;
  };

  const jumpToCustomHome = async () => {
    const v = getVault();
    const saved = v?.getPreference
      ? await v.getPreference(CUSTOM_HOME_PREF_ID, null)
      : null;
    if (!saved || !Number.isFinite(saved.lat) || !Number.isFinite(saved.lon)) {
      // i18n-ignore: O.L.I.V. custom home missing toast
      showOlivHudToast(doc, 'NO CUSTOM HOME SAVED YET', {
        durationMs: 2600,
        tone: 'gold',
      });
      return false;
    }
    return flyToPreset(
      {
        lat: saved.lat,
        lon: saved.lon,
        heightM: Number.isFinite(saved.heightM)
          ? saved.heightM
          : Number.isFinite(saved.height)
            ? saved.height
            : 2_500,
        headingDeg: Number.isFinite(saved.headingDeg) ? saved.headingDeg : 0,
        pitchDeg: Number.isFinite(saved.pitchDeg) ? saved.pitchDeg : -90,
      },
      'CUSTOM HOME',
    );
  };

  const updateKeepAwakeBadge = () => {
    const badge = doc.getElementById('oliv-menu-keep-awake-badge');
    if (!badge) return;
    const active = Boolean(getHibernate()?.isKeepAwake?.());
    badge.setAttribute('data-active', String(active));
    // i18n-ignore: O.L.I.V. keep awake state badge
    badge.textContent = active ? 'ON' : 'OFF';
  };

  const updatePinsBadge = async () => {
    const badge = doc.getElementById('oliv-menu-pins-badge');
    const labelSpan = doc.getElementById('oliv-menu-manage-pins-label');
    const visBadge = doc.getElementById('oliv-menu-pins-vis-badge');
    const visLabel = doc.getElementById('oliv-menu-toggle-pins-vis-label');
    let count = Number(targetWindow.olivPinsManager?.getCount?.());
    if (!Number.isFinite(count)) {
      try {
        const list = await getVault()?.getAll?.('waypoints');
        count = Array.isArray(list) ? list.length : 0;
      } catch {
        count = 0;
      }
    }
    count = Math.max(0, Math.floor(count || 0));
    if (labelSpan) {
      // i18n-ignore: O.L.I.V. Field Pins menu row label
      labelSpan.textContent = `Manage Field Pins (${count})`;
    }
    if (badge) {
      badge.setAttribute('data-active', String(count > 0));
      badge.textContent = String(count);
    }
    const visible =
      typeof targetWindow.olivPinsManager?.isAllPinsVisible === 'function'
        ? Boolean(targetWindow.olivPinsManager.isAllPinsVisible())
        : true;
    if (visLabel) {
      // i18n-ignore: O.L.I.V. Field Pins visibility menu row label
      visLabel.textContent = visible
        ? 'Hide All Field Pins'
        : 'Show All Field Pins';
    }
    if (visBadge) {
      visBadge.setAttribute('data-active', String(visible));
      visBadge.textContent = visible ? 'SHOWN' : 'HIDDEN'; // i18n-ignore: O.L.I.V. Field Pins visibility badge
    }
  };

  const ensureMenuDom = () => {
    if (!doc.body) return null;
    ensureStyles();
    let menu = doc.getElementById('oliv-crest-menu');
    if (menu) return menu;

    menu = doc.createElement('div');
    menu.id = 'oliv-crest-menu';
    menu.className = 'oliv-sovereign-menu';
    menu.setAttribute('data-oliv-sovereign-menu', 'true');
    menu.setAttribute('role', 'menu');
    // i18n-ignore: O.L.I.V. quick action menu
    menu.setAttribute('aria-label', 'O.L.I.V. Quick Actions');
    menu.hidden = true;

    const kicker = doc.createElement('div');
    kicker.className = 'oliv-menu-kicker';
    const kickerTitle = doc.createElement('span');
    kickerTitle.className = 'oliv-menu-kicker-title';
    // i18n-ignore: O.L.I.V. quick action menu kicker
    kickerTitle.textContent = 'O.L.I.V. SOVEREIGN COMMAND';
    const closeBtn = createOlivNode(doc, 'button', {
      id: 'oliv-crest-menu-close',
      type: 'button',
      className: 'oliv-menu-close',
      'aria-label': 'Close O.L.I.V. command menu', // i18n-ignore: O.L.I.V. crest menu close button
      textContent: '×', // i18n-ignore: O.L.I.V. crest menu close button
    });
    closeBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      close();
    });
    kicker.append(kickerTitle, closeBtn);
    menu.appendChild(kicker);

    const addSectionHeader = (title) => {
      const sec = doc.createElement('div');
      sec.className = 'oliv-menu-section';
      sec.setAttribute('role', 'presentation');
      sec.textContent = title;
      menu.appendChild(sec);
      return sec;
    };

    const addItem = (id, label, onClick, badgeEl = null, labelId = null) => {
      const btn = createOlivNode(doc, 'button');
      btn.id = id;
      btn.type = 'button';
      btn.className = 'oliv-menu-item';
      btn.setAttribute('role', 'menuitem');
      const text = doc.createElement('span');
      if (labelId) text.id = labelId;
      text.textContent = label;
      btn.appendChild(text);
      if (badgeEl) btn.appendChild(badgeEl);
      btn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        void onClick();
      });
      menu.appendChild(btn);
      return btn;
    };

    // i18n-ignore: O.L.I.V. Sovereign Command section 1
    addSectionHeader('NAVIGATION & DISPLAY');

    // i18n-ignore: O.L.I.V. SA Regional preset
    addItem(
      'oliv-menu-sa-regional',
      'Fly to SA Regional (Adelaide Plains)',
      () => {
        flyToPreset(SA_REGIONAL_PRESET, 'SA REGIONAL');
        close();
      },
    );

    // i18n-ignore: O.L.I.V. Mallala preset
    addItem('oliv-menu-mallala', 'Fly to Mallala Overhead', () => {
      flyToPreset(MALLALA_OVERHEAD_PRESET, 'MALLALA OVERHEAD');
      close();
    });

    // i18n-ignore: O.L.I.V. Jump to Custom Home
    addItem('oliv-menu-jump-home', 'Jump to Custom Home', async () => {
      await jumpToCustomHome();
      close();
    });

    // i18n-ignore: O.L.I.V. Set Current View as Custom Home
    addItem(
      'oliv-menu-set-home',
      'Set Current View as Custom Home',
      async () => {
        await setCurrentViewAsCustomHome();
        close();
      },
    );

    // i18n-ignore: O.L.I.V. Reset Globe to Australia Orbit
    addItem(
      'oliv-menu-reset-australia',
      'Reset Globe (Australia Orbit)',
      () => {
        flyToPreset(AUSTRALIA_ORBIT_PRESET, 'AUSTRALIA ORBIT');
        close();
      },
    );

    const keepAwakeBadge = doc.createElement('span');
    keepAwakeBadge.id = 'oliv-menu-keep-awake-badge';
    keepAwakeBadge.className = 'oliv-menu-badge';
    keepAwakeBadge.textContent = 'OFF'; // i18n-ignore: O.L.I.V. state badge
    // i18n-ignore: O.L.I.V. 4K TV Keep-Awake toggle
    addItem(
      'oliv-menu-keep-awake',
      '4K TV / Keep-Awake Mode',
      async () => {
        const hg = getHibernate();
        const next = !hg?.isKeepAwake?.();
        await hg?.setKeepAwake?.(next);
        updateKeepAwakeBadge();
        showOlivHudToast(
          doc,
          // i18n-ignore: O.L.I.V. keep awake toast
          next ? '4K TV KEEP-AWAKE ENABLED' : 'AUTO-HIBERNATE ENABLED (3 MIN)',
          { durationMs: 2400, tone: next ? 'gold' : 'cyan' },
        );
      },
      keepAwakeBadge,
    );

    // i18n-ignore: O.L.I.V. Sovereign Command section 2
    addSectionHeader('INTELLIGENCE WORKBENCHES');

    const chronosBadge = doc.createElement('span');
    chronosBadge.id = 'oliv-menu-chronos-badge';
    chronosBadge.className = 'oliv-menu-badge';
    chronosBadge.setAttribute('data-active', 'true');
    chronosBadge.textContent = '8 ENG'; // i18n-ignore: O.L.I.V. Chronos Studio badge
    // i18n-ignore: O.L.I.V. Chronos & Ophis Studio launcher
    addItem(
      'oliv-menu-chronos-studio',
      'Chronos & Ophis Studio',
      async () => {
        close();
        await targetWindow.olivChronosStudio?.open?.();
      },
      chronosBadge,
    );

    const diagBadge = doc.createElement('span');
    diagBadge.id = 'oliv-menu-diagnostics-badge';
    diagBadge.className = 'oliv-menu-badge';
    diagBadge.setAttribute('data-active', 'true');
    diagBadge.textContent = '12 KEYS'; // i18n-ignore: O.L.I.V. Diagnostics badge
    // i18n-ignore: O.L.I.V. Provider & Feed Diagnostics launcher
    addItem(
      'oliv-menu-diagnostics',
      'Provider & Feed Diagnostics',
      async () => {
        close();
        await targetWindow.olivDiagnostics?.open?.();
      },
      diagBadge,
    );

    const probeBadge = doc.createElement('span');
    probeBadge.className = 'oliv-menu-badge';
    probeBadge.setAttribute('data-active', 'true');
    probeBadge.textContent = 'H3'; // i18n-ignore: O.L.I.V. Omni-Probe badge
    // i18n-ignore: O.L.I.V. Universal Omni-Probe menu launcher
    addItem(
      'oliv-menu-omni-probe',
      'Omni-Probe · Column Slice',
      async () => {
        close();
        await targetWindow.olivOmniProbe?.inspectCameraCenter?.();
      },
      probeBadge,
    );

    const h3VaultBadge = doc.createElement('span');
    h3VaultBadge.className = 'oliv-menu-badge';
    h3VaultBadge.setAttribute('data-active', 'true');
    h3VaultBadge.textContent = 'H3 · 206'; // i18n-ignore: O.L.I.V. H3 Archive Vault badge
    // i18n-ignore: O.L.I.V. H3 Historical & Geophysical Archive Vault menu launcher
    addItem(
      'oliv-menu-h3-vault',
      'H3 Archive Vault',
      async () => {
        close();
        await targetWindow.olivH3Vault?.openDrawer?.();
      },
      h3VaultBadge,
    );

    const scrubberBadge = doc.createElement('span');
    scrubberBadge.className = 'oliv-menu-badge';
    scrubberBadge.setAttribute('data-active', 'true');
    scrubberBadge.textContent = '2E-T'; // i18n-ignore: O.L.I.V. 4D Simulacrum Scrubber badge
    // i18n-ignore: O.L.I.V. 4D Dual-Cursor Simulacrum Scrubber menu launcher
    addItem(
      'oliv-menu-simulacrum-scrubber',
      '4D Simulacrum Scrubber',
      async () => {
        close();
        await targetWindow.olivSimulacrumScrubber?.open?.();
      },
      scrubberBadge,
    );

    const anomalyBadge = doc.createElement('span');
    anomalyBadge.className = 'oliv-menu-badge';
    anomalyBadge.setAttribute('data-active', 'true');
    anomalyBadge.textContent = '13 FEEDS'; // i18n-ignore: O.L.I.V. Anomaly Hunter badge
    // i18n-ignore: O.L.I.V. 13-Feed Anomaly Hunter menu launcher
    addItem(
      'oliv-menu-anomaly-hunter',
      '13-Feed Anomaly Hunter',
      async () => {
        close();
        await targetWindow.olivAnomalyHunter?.open?.();
      },
      anomalyBadge,
    );

    const storyBadge = doc.createElement('span');
    storyBadge.className = 'oliv-menu-badge';
    storyBadge.setAttribute('data-active', 'true');
    storyBadge.textContent = '60FPS'; // i18n-ignore: O.L.I.V. 4D Black-Box Stories badge
    // i18n-ignore: O.L.I.V. 4D Black-Box Stories menu launcher
    addItem(
      'oliv-menu-story-studio',
      '4D Black-Box Stories',
      async () => {
        close();
        await targetWindow.olivStoryStudio?.open?.();
      },
      storyBadge,
    );

    const ontologyBadge = doc.createElement('span');
    ontologyBadge.className = 'oliv-menu-badge';
    ontologyBadge.setAttribute('data-active', 'true');
    ontologyBadge.textContent = 'LINK'; // i18n-ignore: O.L.I.V. Object Ontology Graph badge
    // i18n-ignore: O.L.I.V. Object Ontology Graph menu launcher
    addItem(
      'oliv-menu-ontology-graph',
      'Object Ontology Graph',
      async () => {
        close();
        await targetWindow.olivOntologyGraph?.open?.();
      },
      ontologyBadge,
    );

    const rfMonitorBadge = doc.createElement('span');
    rfMonitorBadge.className = 'oliv-menu-badge';
    rfMonitorBadge.setAttribute('data-active', 'true');
    rfMonitorBadge.textContent = '0.1Hz-6G'; // i18n-ignore: O.L.I.V. RF Monitor badge
    // i18n-ignore: O.L.I.V. RF & Ionosphere Monitor launcher
    addItem(
      'oliv-menu-rf-monitor',
      'RF & Ionosphere Monitor',
      async () => {
        close();
        await targetWindow.olivRfSpectrum?.openDrawer?.();
      },
      rfMonitorBadge,
    );

    const guideBadge = doc.createElement('span');
    guideBadge.className = 'oliv-menu-badge';
    guideBadge.setAttribute('data-active', 'true');
    guideBadge.textContent = '? DEMO'; // i18n-ignore: O.L.I.V. Quick Guide badge
    // i18n-ignore: O.L.I.V. Quick Guide & Demo Presets menu launcher
    addItem(
      'oliv-menu-quick-guide',
      'Quick Guide & Demo Presets',
      () => {
        close();
        targetWindow.olivQuickGuide?.open?.('overview');
      },
      guideBadge,
    );

    // i18n-ignore: O.L.I.V. Sovereign Command section 3
    addSectionHeader('FIELD PINS & VAULT BACKUP');

    const pinsBadge = doc.createElement('span');
    pinsBadge.id = 'oliv-menu-pins-badge';
    pinsBadge.className = 'oliv-menu-badge';
    pinsBadge.textContent = '0';
    // i18n-ignore: O.L.I.V. Manage Field Pins
    addItem(
      'oliv-menu-manage-pins',
      'Manage Field Pins (0)',
      async () => {
        close();
        await targetWindow.olivPinsManager?.open?.();
      },
      pinsBadge,
      'oliv-menu-manage-pins-label',
    );

    const placePinBadge = doc.createElement('span');
    placePinBadge.className = 'oliv-menu-badge';
    placePinBadge.setAttribute('data-active', 'true');
    placePinBadge.textContent = '3-WAY'; // i18n-ignore: O.L.I.V. Place Pin badge
    // i18n-ignore: O.L.I.V. Place Pin on Map menu launcher
    addItem(
      'oliv-menu-place-pin',
      '+ Place Pin on Map',
      () => {
        close();
        targetWindow.olivPlacePin?.enterReticleMode?.();
      },
      placePinBadge,
    );

    const pinsVisBadge = doc.createElement('span');
    pinsVisBadge.id = 'oliv-menu-pins-vis-badge';
    pinsVisBadge.className = 'oliv-menu-badge';
    pinsVisBadge.setAttribute('data-active', 'true');
    pinsVisBadge.textContent = 'SHOWN'; // i18n-ignore: O.L.I.V. pin visibility badge
    // i18n-ignore: O.L.I.V. Show / Hide All Field Pins menu toggle
    addItem(
      'oliv-menu-toggle-pins-visibility',
      'Hide All Field Pins',
      async () => {
        await targetWindow.olivPinsManager?.toggleAllPinsVisible?.();
        void updatePinsBadge();
      },
      pinsVisBadge,
      'oliv-menu-toggle-pins-vis-label',
    );

    // i18n-ignore: O.L.I.V. Export Vault Backup
    addItem(
      'oliv-menu-export-vault',
      'Export Vault Backup (.json)',
      async () => {
        const v = getVault();
        if (v?.downloadBackupFile) {
          await v.downloadBackupFile(targetWindow);
          // i18n-ignore: O.L.I.V. vault export toast
          showOlivHudToast(doc, 'VAULT BACKUP EXPORTED (.JSON)', {
            durationMs: 2600,
            tone: 'cyan',
          });
        }
        close();
      },
    );

    const fileInput = createOlivNode(doc, 'input');
    fileInput.id = 'oliv-menu-import-file';
    fileInput.type = 'file';
    fileInput.accept = '.json,application/json';
    fileInput.setAttribute('aria-label', 'Import Vault Backup JSON'); // i18n-ignore: O.L.I.V. file input label
    fileInput.hidden = true;
    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      fileInput.value = '';
      if (!file) return;
      try {
        const text = await file.text();
        const v = getVault();
        await v?.importBackup?.(text, { merge: true });
        if (targetWindow.olivPinsManager?.refresh) {
          await targetWindow.olivPinsManager.refresh();
        } else {
          const bridge = getRenderBridge();
          if (
            v?.getAll &&
            bridge?.isReady?.() &&
            typeof bridge.syncVaultWaypoints === 'function'
          ) {
            const waypoints = await v.getAll('waypoints');
            bridge.syncVaultWaypoints(waypoints);
          }
        }
        void updatePinsBadge();
        // i18n-ignore: O.L.I.V. vault import toast
        showOlivHudToast(doc, 'VAULT BACKUP IMPORTED', {
          durationMs: 2800,
          tone: 'gold',
        });
      } catch {
        // i18n-ignore: O.L.I.V. vault import error toast
        showOlivHudToast(doc, 'INVALID VAULT BACKUP JSON', {
          durationMs: 3000,
          tone: 'gold',
        });
      }
      close();
    });
    menu.appendChild(fileInput);

    // i18n-ignore: O.L.I.V. Import Vault Backup
    addItem('oliv-menu-import-vault', 'Import Vault Backup (.json)', () => {
      fileInput.click?.();
    });

    doc.body.appendChild(menu);
    updateKeepAwakeBadge();
    void updatePinsBadge();
    return menu;
  };

  const syncExpandedAttrs = (expanded) => {
    const val = String(Boolean(expanded));
    boundLogo?.setAttribute?.('aria-expanded', val);
    doc
      .getElementById('oliv-crest-menu-trigger')
      ?.setAttribute?.('aria-expanded', val);
  };

  const open = () => {
    const menu = ensureMenuDom();
    if (!menu) return;
    isOpen = true;
    openedAt = now();
    menu.hidden = false;
    updateKeepAwakeBadge();
    void updatePinsBadge();
    syncExpandedAttrs(true);
  };

  const onWaypointsChanged = () => {
    void updatePinsBadge();
  };
  targetWindow.addEventListener?.('oliv:waypoints-changed', onWaypointsChanged);

  const close = () => {
    isOpen = false;
    const menu = doc.getElementById('oliv-crest-menu');
    if (menu) menu.hidden = true;
    syncExpandedAttrs(false);
  };

  const toggle = () => {
    if (isOpen) close();
    else open();
  };

  const onDocumentPointerDown = (ev) => {
    if (!isOpen) return;
    if (now() - openedAt < outsideDismissDebounceMs) {
      return;
    }
    const target = ev.target;
    if (
      target?.closest?.('#oliv-crest-menu') ||
      target?.closest?.('#title-bar .title-logo') ||
      target?.closest?.('#oliv-crest-menu-trigger')
    ) {
      return;
    }
    close();
  };

  const onKeyDown = (ev) => {
    if (isOpen && ev.key === 'Escape') {
      close();
    }
  };

  const onLogoContextMenu = (ev) => {
    ev.preventDefault();
    ev.stopImmediatePropagation?.();
    ev.stopPropagation();
    if (!isOpen) {
      open();
    }
    suppressClickUntil = now() + outsideDismissDebounceMs + 100;
  };

  const onLogoClickCapture = (ev) => {
    ev.preventDefault();
    ev.stopImmediatePropagation?.();
    ev.stopPropagation();
    if (now() < suppressClickUntil) {
      suppressClickUntil = 0;
      return;
    }
    toggle();
  };

  const sync = () => {
    if (disposed || !doc.body) return;
    ensureStyles();
    const logoBtn = doc.querySelector?.('#title-bar .title-logo');
    if (logoBtn && logoBtn !== boundLogo) {
      if (boundLogo) {
        boundLogo.removeEventListener('contextmenu', onLogoContextMenu, true);
        boundLogo.removeEventListener('click', onLogoClickCapture, true);
      }
      boundLogo = logoBtn;
      logoBtn.setAttribute('aria-haspopup', 'menu');
      logoBtn.setAttribute('aria-controls', 'oliv-crest-menu');
      logoBtn.setAttribute('aria-expanded', String(isOpen));
      logoBtn.addEventListener('contextmenu', onLogoContextMenu, true);
      logoBtn.addEventListener('click', onLogoClickCapture, true);
    }

    if (logoBtn && !doc.getElementById('oliv-crest-menu-trigger')) {
      const trigger = createOlivNode(doc, 'button');
      trigger.id = 'oliv-crest-menu-trigger';
      trigger.type = 'button';
      trigger.setAttribute('aria-haspopup', 'menu');
      trigger.setAttribute('aria-expanded', String(isOpen));
      trigger.setAttribute('aria-controls', 'oliv-crest-menu');
      trigger.setAttribute(
        'aria-label',
        // i18n-ignore: O.L.I.V. quick menu button label
        'O.L.I.V. quick navigation and vault menu',
      );
      const svgNs = 'http://www.w3.org/2000/svg';
      if (typeof doc.createElementNS === 'function') {
        const svg = doc.createElementNS(svgNs, 'svg');
        svg.setAttribute('viewBox', '0 0 10 6');
        svg.setAttribute('width', '9');
        svg.setAttribute('height', '6');
        svg.setAttribute('aria-hidden', 'true');
        const path = doc.createElementNS(svgNs, 'path');
        path.setAttribute('d', 'M1 1.25L5 4.75L9 1.25');
        path.setAttribute('fill', 'none');
        path.setAttribute('stroke', 'currentColor');
        path.setAttribute('stroke-width', '1.6');
        path.setAttribute('stroke-linecap', 'round');
        path.setAttribute('stroke-linejoin', 'round');
        svg.appendChild(path);
        trigger.appendChild(svg);
      } else {
        trigger.textContent = 'v';
      }
      trigger.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        toggle();
      });
      logoBtn.insertAdjacentElement('afterend', trigger);
    }
  };

  doc.addEventListener?.('pointerdown', onDocumentPointerDown);
  targetWindow.addEventListener?.('keydown', onKeyDown);
  if (doc.readyState === 'loading') {
    doc.addEventListener?.('DOMContentLoaded', sync, { once: true });
  } else {
    sync();
  }

  const controller = {
    open,
    close,
    toggle,
    isOpen: () => isOpen,
    sync,
    setCurrentViewAsCustomHome,
    jumpToCustomHome,
    disconnect() {
      if (disposed) return;
      disposed = true;
      doc.removeEventListener?.('pointerdown', onDocumentPointerDown);
      targetWindow.removeEventListener?.('keydown', onKeyDown);
      targetWindow.removeEventListener?.(
        'oliv:waypoints-changed',
        onWaypointsChanged,
      );
      if (boundLogo) {
        boundLogo.removeEventListener('contextmenu', onLogoContextMenu, true);
        boundLogo.removeEventListener('click', onLogoClickCapture, true);
        boundLogo = null;
      }
      doc.getElementById('oliv-crest-menu')?.remove?.();
      doc.getElementById('oliv-crest-menu-trigger')?.remove?.();
      delete targetWindow[CREST_MENU_SYMBOL];
    },
  };

  targetWindow[CREST_MENU_SYMBOL] = controller;
  return controller;
}

/**
 * Boot O.L.I.V. client runtime guards and DOM observer.
 */
export function bootOliv(targetWindow = globalThis) {
  if (!targetWindow || targetWindow[BOOT_SYMBOL]) return null;
  targetWindow[BOOT_SYMBOL] = true;

  const vault = installSovereignVault(targetWindow);
  installOlivFetchGuard(targetWindow);
  hydrateRuntimeConfig(targetWindow);
  void seedGeminiDefaultProvider(targetWindow);
  registerOlivServiceWorker(targetWindow);

  const doc = targetWindow.document;
  if (!doc) return { disconnect() {} };

  const hibernateGuard = installHibernateGuard(targetWindow, { vault });
  const watchdog = installSplashWatchdog(targetWindow);
  const mobileUx = installOlivMobileUx(targetWindow);
  const brandMotion = installOlivBrandMotion(targetWindow);

  // Chain the global viewer capture hook so myLocation & crestQuickMenu always
  // see the mounted 3D viewer and plain geo helper adapter cleanly.
  const prevViewerHook = targetWindow.__OLIV_ON_CESIUM_VIEWER__;
  targetWindow.__OLIV_ON_CESIUM_VIEWER__ = (viewer, geoBridge) => {
    if (viewer) {
      targetWindow.__OLIV_ACTIVE_VIEWER__ = viewer;
    }
    if (geoBridge && typeof geoBridge === 'object') {
      targetWindow.__OLIV_GLOBE_GEO__ = geoBridge;
    }
    if (typeof prevViewerHook === 'function') {
      prevViewerHook(viewer, geoBridge);
    }
  };
  if (globalThis !== targetWindow) {
    globalThis.__OLIV_ON_CESIUM_VIEWER__ =
      targetWindow.__OLIV_ON_CESIUM_VIEWER__;
  }

  const overlayStabilizer = installOverlayStabilizer(targetWindow);
  const myLocation = installMyLocationBeacon(targetWindow, {
    vault,
    hibernateGuard,
  });
  const craftTrails = installCraftTrails(targetWindow);
  const kinematicsBridge = installKinematicsBridge(targetWindow);
  const placePinAnywhere = installPlacePinAnywhere(targetWindow, { vault });
  const multiHitSelector = installMultiHitSelector(targetWindow);
  const omniProbe = installOmniProbe(targetWindow);
  const h3ArchiveLayer = installH3ArchiveLayer(targetWindow);
  const simulacrumScrubber = installSimulacrumScrubber(targetWindow);
  const anomalyLayer = installAnomalyLayer(targetWindow);
  const storyStudio = installStoryStudio(targetWindow);
  const ontologyDrawer = installOntologyDrawer(targetWindow);
  const livingWorldLayer = installLivingWorldLayer();
  const pillBillboardAtlas = installPillBillboardAtlas();
  const entityInspector = installEntityInspector();
  const rfSpectrumLayer = installRfSpectrumLayer();
  const realtimeWeatherLayer = installRealtimeWeatherLayer();
  const layersMenuIntegration = installLayersMenuIntegration(targetWindow);
  const quickGuideModal = installQuickGuideModal(targetWindow);
  const sseDeltaClient = installSseDeltaClient(targetWindow);
  const diagnosticsModal = installDiagnosticsModal(targetWindow);
  const chronosStudio = installChronosStudio(targetWindow, { vault });
  const crestQuickMenu = installCrestQuickMenu(targetWindow, {
    vault,
    hibernateGuard,
  });

  let observer = null;
  let scheduled = false;
  const applyBrand = () => {
    scheduled = false;
    rebrandDomTree(doc);
    syncCloudRunKeySetupNote(doc);
    brandMotion?.sync?.();
    crestQuickMenu?.sync?.();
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
    vault,
    hibernateGuard,
    overlayStabilizer,
    myLocation,
    craftTrails,
    kinematicsBridge,
    placePinAnywhere,
    multiHitSelector,
    omniProbe,
    h3ArchiveLayer,
    simulacrumScrubber,
    anomalyLayer,
    storyStudio,
    ontologyDrawer,
    livingWorldLayer,
    pillBillboardAtlas,
    entityInspector,
    rfSpectrumLayer,
    realtimeWeatherLayer,
    layersMenuIntegration,
    quickGuideModal,
    sseDeltaClient,
    diagnosticsModal,
    chronosStudio,
    crestQuickMenu,
    disconnect() {
      observer?.disconnect();
      crestQuickMenu?.disconnect();
      chronosStudio?.disconnect();
      diagnosticsModal?.disconnect();
      sseDeltaClient?.disconnect();
      quickGuideModal?.disconnect();
      layersMenuIntegration?.disconnect();
      realtimeWeatherLayer?.disconnect();
      rfSpectrumLayer?.disconnect();
      entityInspector?.disconnect();
      pillBillboardAtlas?.clear?.();
      livingWorldLayer?.disconnect();
      ontologyDrawer?.disconnect();
      storyStudio?.disconnect();
      anomalyLayer?.disconnect();
      simulacrumScrubber?.disconnect();
      h3ArchiveLayer?.disconnect();
      omniProbe?.disconnect();
      multiHitSelector?.disconnect();
      placePinAnywhere?.disconnect();
      kinematicsBridge?.disconnect();
      craftTrails?.disconnect();
      myLocation?.disconnect();
      overlayStabilizer?.disconnect();
      watchdog?.disconnect();
      mobileUx?.disconnect();
      brandMotion?.disconnect();
      hibernateGuard?.disconnect();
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
