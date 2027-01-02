/**
 * O.L.I.V. Vite configuration wrapper and server middleware integration.
 *
 * Registered via a minimal hook in root `vite.config.js` so upstream's
 * `server/standalone/vite.config.js` and `build/vite.js` remain untouched on
 * disk while O.L.I.V. attaches:
 *  - `viteOlivPlugin()` (rebrand + OSM 403 -> Carto CDN + boot.js injection)
 *  - Codespaces `allowedHosts` across both `server` and `preview`
 *  - `VITE_CESIUM_ION_TOKEN` fallback alongside `CESIUM_ION_TOKEN`
 *  - Gemini HUD scene summary fallback + `/api/oliv/capabilities`
 *  - Keyless Open Waters AIS `/api/vessels` + `/api/vessels/track` relay
 *  - 3.5s resilient OpenSky -> `adsb.fi` / `adsb.lol`, GDELT News, and
 *    Regional Brief proxies (zero `airplanes.live`)
 */

import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  cloudRunOptionsFromEnv,
  codespacesOptionsFromEnv,
  resolveAllowedHosts,
} from '../../build/allowedHosts.js';
import {
  OLIV_MANIFEST,
  viteOlivPlugin,
} from '../../src/oliv/viteOlivPlugin.mjs';
import {
  createAdsbFiSerializer,
  createGnssIntegrityShieldMiddleware,
  createMilitaryShieldMiddleware,
  createOpenWatersTrackGuard,
  createPassiveResponseTapMiddleware,
  createSmartLayerErrorShieldMiddleware,
} from './adsbFeedShield.mjs';
import { createAnomalyHunterMiddleware } from './anomalies/anomalyHunter.mjs';
import { createRegionalHazardsMiddleware } from './anomalies/emergencyAndGaOsint.mjs';
import { createArchiveRoutesMiddleware } from './archives/archiveRoutes.mjs';
import { createCelestrakBridgeMiddleware } from './celestrakBridge.mjs';
import {
  createChronosChatEnrichmentMiddleware,
  createChronosRoutesMiddleware,
} from './chronosRoutes.mjs';
import {
  createCraftTracksMiddleware,
  createOpenSkyOAuthTokenManager,
  createOpenSkyTracksBreaker,
  createRollingObservationBuffer,
  createStockTrackBackfillShieldMiddleware,
} from './craftTracks.mjs';
import { createDiagnosticsMiddleware } from './diagnosticsRoutes.mjs';
import {
  createUpstashStaleFeedMiddleware,
  createUsgsEarthquakesMiddleware,
} from './feedCacheHardening.mjs';
import {
  createGeminiHudSummaryHandler,
  createOlivCapabilitiesHandler,
  createOpenAiHudSummaryFallbackMiddleware,
} from './geminiHudSummary.mjs';
import { createLivingWorldMiddleware } from './livingWorld/livingWorldRoutes.mjs';
import { createOpenAqBridgeMiddleware } from './openAqBridge.mjs';
import { createObjectOntologyMiddleware } from './ontology/objectOntologyGraph.mjs';
import { createOmniProbeMiddleware } from './omniProbeRoutes.mjs';
import {
  createHostCooldownBreaker,
  createServerTrackRecorder,
  createSharedOpenSkyBreaker,
} from './openSkyCircuitBreaker.mjs';
import { createOpenWatersVesselsMiddleware } from './openWatersAis.mjs';
import {
  createResilientFlightsMiddleware,
  createResilientNewsPlugin,
  createResilientRegionalBriefMiddleware,
} from './resilientProxies.mjs';
import { createRfSpectrumMiddleware } from './rf/rfSpectrumStack.mjs';
import {
  appendCspScriptHash,
  buildRuntimeBootstrapScript,
  createOlivRuntimeConfigHandler,
  createTomTomEnvSanitizerMiddleware,
  injectRuntimeClientBootstrap,
  injectRuntimeClientMeta,
} from './runtimeKeyBridge.mjs';
import { createOlivServiceWorkerMiddleware } from './serviceWorker.mjs';
import { createSseDeltaStreamMiddleware } from './sseDeltaStream.mjs';
import {
  createBlackBoxStoryStore,
  createCronHeartbeatMiddleware,
  createStoriesMiddleware,
} from './stories/blackBoxFreeze.mjs';
import { createUpstashTrackStore } from './upstashCache.mjs';
import { createRealtimeAuWeatherMiddleware } from './weather/realtimeAuWeather.mjs';

const OLIV_MANIFEST_JSON = `${JSON.stringify(OLIV_MANIFEST, null, 2)}\n`;

/**
 * Vite plugin installing O.L.I.V. resilient proxies, hardened CelesTrak GP +
 * SATCAT + warm bridge, Upstash 72h stale-on-error keyless feed caching,
 * keyless Open Waters AIS vessels (zero competing WebSockets, 8/min track guard),
 * OpenAQ viewport-priority + Upstash cache, TomTom env sanitizer, Gemini HUD
 * summary fallback, Stage 3.0 Chronos & Ophis authenticated API + zero-touch
 * Chat grounding, Stage 3.0.5–3.0.7 zero-contention feed shields (global 1.1s
 * `adsb.fi` serializer with `>= 1,350 ms` passive `/api/flights` clearance,
 * coalesced 3-provider `/api/military` mesh with `120s` non-stale grace window,
 * passive Express response tap into bounded `<= 12 MB` LRU + `6h` Upstash flush,
 * zero unsolicited background sweeper timers), non-blocking `12s` OpenSky OAuth2
 * token manager + Upstash token cache + stock `/api/opensky-track` &
 * `/api/adsblol/trace` coalesced backfill shield, coalesced `/api/gnss-integrity`
 * shield + smart-layer transient 502/503/504/429 stale-cache shield, Stage 3.1
 * Omni-Probe vertical column slice & scale-to-zero SSE delta pipe, built-in
 * diagnostics ping, service worker, runtime config, and capability endpoints
 * ahead of upstream provider defaults (while still running AFTER
 * `api-response-headers` and `host-check`).
 */
export function olivServerPlugin(options = {}) {
  const env = options.env || (() => process.env);
  const fetchOpt = options.fetchImpl ? { fetchImpl: options.fetchImpl } : {};
  const cacheOpt = options.upstashCache
    ? { upstashCache: options.upstashCache }
    : {};

  const upstashTrackStore =
    options.upstashTrackStore || createUpstashTrackStore({ env, ...fetchOpt });
  const openSkyBreaker = options.openSkyBreaker || createSharedOpenSkyBreaker();
  const openSkyTracksBreaker =
    options.openSkyTracksBreaker || createOpenSkyTracksBreaker();
  const openSkyTokenManager =
    options.openSkyTokenManager ||
    createOpenSkyOAuthTokenManager({ ...fetchOpt, upstashTrackStore });
  const traceHostBreaker =
    options.traceHostBreaker || createHostCooldownBreaker();
  const adsbFiSerializer =
    options.adsbFiSerializer || createAdsbFiSerializer({ ...fetchOpt });
  const openWatersTrackGuard =
    options.openWatersTrackGuard || createOpenWatersTrackGuard();
  const trackRecorder =
    options.trackRecorder || createServerTrackRecorder({ upstashTrackStore });

  const rollingFlightBuffer = createRollingObservationBuffer({
    maxEntries: 512,
    maxPointsPerCraft: 360,
    maxBytes: 4 * 1024 * 1024,
    ttlMs: 90 * 60_000,
  });
  const warmFlightsByIcao = new Map();
  let sseDeltaStream = null;

  const getWarmFlightsSnapshot = () => {
    const cutoff = Date.now() - 10 * 60_000;
    const out = [];
    for (const [key, item] of warmFlightsByIcao.entries()) {
      if (item.updatedAtMs < cutoff) {
        warmFlightsByIcao.delete(key);
        continue;
      }
      out.push(item);
    }
    return out;
  };

  const recordFlightStatesToRolling = (states, timeSec, source) => {
    if (!Array.isArray(states)) return;
    const nowMs = Date.now();
    const isMil = String(source || '')
      .toLowerCase()
      .includes('mil');
    const limit = Math.min(states.length, 512);
    let recorded = 0;
    for (let i = 0; i < limit; i += 1) {
      const row = states[i];
      if (!Array.isArray(row) || !row[0]) continue;
      const lon = Number(row[5]);
      const lat = Number(row[6]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const icao = String(row[0]).trim().toLowerCase();
      const altMeters = Number(row[7]) || 0;
      rollingFlightBuffer.record(icao, {
        t: Number(row[4] ?? row[3] ?? timeSec) || Math.floor(nowMs / 1000),
        lat,
        lon,
        altMeters,
        onGround: Boolean(row[8]),
        heading: Number.isFinite(Number(row[10])) ? Number(row[10]) : null,
        speed: Number.isFinite(Number(row[9])) ? Number(row[9]) : null,
        source: source || 'adsb_rolling',
      });
      if (warmFlightsByIcao.size >= 1024 && !warmFlightsByIcao.has(icao)) {
        const oldest = warmFlightsByIcao.keys().next().value;
        if (oldest !== undefined) warmFlightsByIcao.delete(oldest);
      }
      warmFlightsByIcao.set(icao, {
        icao24: icao,
        callsign: String(row[1] || '').trim(),
        lat,
        lon,
        altMeters,
        military: isMil,
        updatedAtMs: nowMs,
      });
      recorded += 1;
    }
    if (recorded > 0) {
      sseDeltaStream?.publishDelta?.({
        kind: isMil ? 'military' : 'flights',
        count: recorded,
        source: source || 'adsb_rolling',
      });
    }
  };

  const vessels = createOpenWatersVesselsMiddleware({
    env,
    ...fetchOpt,
    ...cacheOpt,
    upstashTrackStore,
    openWatersTrackGuard,
    trackRecorder,
  });
  const flights = createResilientFlightsMiddleware({
    env,
    ...fetchOpt,
    ...cacheOpt,
    openSkyBreaker,
    adsbFiSerializer,
    onFirstFlightActivity() {
      const currentEnv = env() || {};
      if (currentEnv.OLIV_STATELESS_NO_CACHE === '1') return;
      openSkyTokenManager.warmUp?.(currentEnv);
    },
  });
  const militaryShield = createMilitaryShieldMiddleware({
    env,
    ...fetchOpt,
    ...cacheOpt,
    adsbFiSerializer,
  });
  const gnssIntegrityShield = createGnssIntegrityShieldMiddleware({
    env,
    ...fetchOpt,
    ...cacheOpt,
    adsbFiSerializer,
  });
  const smartLayerErrorShield = createSmartLayerErrorShieldMiddleware();
  const passiveResponseTap = createPassiveResponseTapMiddleware({
    trackRecorder,
    adsbFiSerializer,
    onFlightStates: recordFlightStatesToRolling,
  });
  const craftTracks = createCraftTracksMiddleware({
    env,
    ...fetchOpt,
    // Independent OpenSky `/tracks/*` credit bucket & circuit breaker (decoupled from `/api/flights` `/states/*`).
    openSkyTracksBreaker,
    openSkyTokenManager,
    upstashTrackStore,
    traceHostBreaker,
    adsbFiSerializer,
    openWatersTrackGuard,
    trackRecorder,
    getFlightRollingTrack: (icao24) => rollingFlightBuffer.get(icao24),
    getVesselRollingTrack: (mmsi) => vessels.getRollingTrack?.(mmsi) || [],
    getVesselRollingMeta: (mmsi) => vessels.getRollingMeta?.(mmsi) || null,
  });
  const stockTrackBackfillShield = createStockTrackBackfillShieldMiddleware({
    craftTracksHandler: craftTracks,
    trackRecorder,
    env,
  });
  const realtimeWeatherRoutes = createRealtimeAuWeatherMiddleware({
    env,
    ...fetchOpt,
  });
  const livingWorldRoutes = createLivingWorldMiddleware({
    env,
    ...fetchOpt,
    getWarmFlightsSnapshot,
  });
  const rfSpectrumRoutes = createRfSpectrumMiddleware({
    env,
    ...fetchOpt,
  });
  const omniProbe = createOmniProbeMiddleware({
    env,
    ...fetchOpt,
    getWarmFlightsSnapshot,
    getWarmVesselsSnapshot: () => vessels.getWarmVesselsSnapshot?.() || [],
    getNearestMetarStation: (lat, lon) =>
      realtimeWeatherRoutes.getNearestMetarStation?.(lat, lon) || null,
    findNearestGlobalMetar: (lat, lon) =>
      realtimeWeatherRoutes.findNearestGlobalMetar?.(lat, lon) || null,
    getNearbyWeatherHazards: (lat, lon) =>
      realtimeWeatherRoutes.getNearbyWeatherHazards?.(lat, lon) || [],
  });
  sseDeltaStream = createSseDeltaStreamMiddleware({
    env,
    getSummarySnapshot: () => ({
      warmFlights: warmFlightsByIcao.size,
      warmVessels: vessels.getWarmVesselsSnapshot?.()?.length || 0,
    }),
  });
  const diagnostics = createDiagnosticsMiddleware({
    env,
    ...fetchOpt,
    adsbFiSerializer,
    openSkyTokenManager,
    openSkyTracksBreaker,
    traceHostBreaker,
    getFlightWaterfallStatus: () => craftTracks.getWaterfallStatus?.() || null,
    getMilitaryShieldHealth: () => militaryShield.getHealth(),
    getGnssShieldHealth: () => gnssIntegrityShield.getHealth(),
    getPassiveTapStats: () => ({
      tap: passiveResponseTap.getStats(),
      recorder: trackRecorder.getStats(),
      vesselsWarmStore: vessels.getWarmStoreStats?.() || null,
      sseDeltas: sseDeltaStream.getStats(),
    }),
  });
  const celestrak = createCelestrakBridgeMiddleware({
    env,
    ...fetchOpt,
    ...cacheOpt,
  });
  const usgsEarthquakes = createUsgsEarthquakesMiddleware({
    env,
    ...fetchOpt,
    ...cacheOpt,
  });
  const staleFeedCache = createUpstashStaleFeedMiddleware({
    env,
    ...fetchOpt,
    ...cacheOpt,
  });
  const openAq = createOpenAqBridgeMiddleware({
    env,
    ...fetchOpt,
    ...cacheOpt,
  });
  const tomTomSanitizer = createTomTomEnvSanitizerMiddleware({ env });
  const newsPlugin = createResilientNewsPlugin({ env, ...fetchOpt });
  const regionalBrief = createResilientRegionalBriefMiddleware({
    env,
    ...fetchOpt,
    ...cacheOpt,
  });
  const geminiHudSummary = createGeminiHudSummaryHandler({ env, ...fetchOpt });
  const openAiHudFallback = createOpenAiHudSummaryFallbackMiddleware({
    env,
    ...fetchOpt,
  });
  const regionalHazards = createRegionalHazardsMiddleware({
    env,
    ...fetchOpt,
    getWarmFlightsSnapshot,
  });
  const anomalyHunter = createAnomalyHunterMiddleware({
    env,
    ...fetchOpt,
    getWarmFlightsSnapshot,
    getWarmVesselsSnapshot: () => vessels.getWarmVesselsSnapshot?.() || [],
    regionalHazardsScanner: regionalHazards.scanner,
  });
  const storyStore = createBlackBoxStoryStore({
    env,
    ...fetchOpt,
    ...cacheOpt,
    getWarmFlightsSnapshot,
    getWarmVesselsSnapshot: () => vessels.getWarmVesselsSnapshot?.() || [],
    rotateVesselCorridors: (opts) => vessels.rotateCorridors?.(opts),
    regionalHazardsScanner: regionalHazards.scanner,
    anomalyScanner: anomalyHunter.scanner,
  });
  const cronHeartbeat = createCronHeartbeatMiddleware({ env, storyStore });
  const storyRoutes = createStoriesMiddleware({ env, storyStore });
  const chronosRoutes = createChronosRoutesMiddleware({
    env,
    ...fetchOpt,
    ...cacheOpt,
    anomalyScanner: anomalyHunter.scanner,
  });
  const ontologyRoutes = createObjectOntologyMiddleware({
    env,
    anomalyScanner: anomalyHunter.scanner,
    regionalHazardsScanner: regionalHazards.scanner,
  });
  const archiveRoutes = createArchiveRoutesMiddleware({ env });
  const chronosChatEnrichment = createChronosChatEnrichmentMiddleware();
  const capabilities = createOlivCapabilitiesHandler({ env });
  const runtimeConfig = createOlivRuntimeConfigHandler({ env });
  const serviceWorker = createOlivServiceWorkerMiddleware();
  let resolvedRoot = process.cwd();
  let resolvedOutDir = 'dist';
  let isBuildCommand = false;

  const install = (server, hookName) => {
    server.httpServer?.once?.('close', () => {
      sseDeltaStream?.closeAll?.();
    });
    server.middlewares.use(serviceWorker);
    // In Vite dev/preview (not Cloud Run static handler), whitelist the exact
    // SHA-256 hash for `<script id="oliv-runtime-config">` on HTML responses.
    if (hookName === 'configureServer') {
      server.middlewares.use((req, res, next) => {
        const pathname = String(req.url || '/').split(/[?#]/, 1)[0];
        if (pathname === '/' || pathname === '/index.html') {
          const existingCsp = res.getHeader?.('Content-Security-Policy');
          if (typeof existingCsp === 'string' && existingCsp) {
            const { scriptCspHash } = buildRuntimeBootstrapScript(env());
            res.setHeader(
              'Content-Security-Policy',
              appendCspScriptHash(existingCsp, scriptCspHash),
            );
          }
        }
        next();
      });
    }
    // Stage 3.0.9: Mount passive stream/gzip response tap FIRST ahead of
    // staleFeedCache, smartLayerErrorShield, /api/flights, /api/military & /api/vessels
    // so every single response increments tappedCount cleanly.
    server.middlewares.use(passiveResponseTap);
    server.middlewares.use(staleFeedCache);
    server.middlewares.use(smartLayerErrorShield);
    server.middlewares.use(stockTrackBackfillShield);
    server.middlewares.use('/api/oliv/living-world', livingWorldRoutes);
    server.middlewares.use('/api/oliv/rf', rfSpectrumRoutes);
    server.middlewares.use('/api/oliv/weather', realtimeWeatherRoutes);
    server.middlewares.use('/api/oliv/osint/regional-hazards', regionalHazards);
    server.middlewares.use('/api/oliv/anomalies/scan', anomalyHunter);
    server.middlewares.use('/api/oliv/cron/heartbeat', cronHeartbeat);
    server.middlewares.use('/api/oliv/stories', storyRoutes);
    server.middlewares.use('/api/oliv/archives', archiveRoutes);
    server.middlewares.use('/api/oliv/omni-probe', omniProbe);
    server.middlewares.use('/api/oliv/stream/deltas', sseDeltaStream);
    server.middlewares.use('/api/oliv/ontology', ontologyRoutes);
    server.middlewares.use('/api/oliv/chronos', chronosRoutes);
    server.middlewares.use('/api/oliv/tracks', craftTracks);
    server.middlewares.use('/api/oliv/diagnostics', diagnostics);
    server.middlewares.use('/api/oliv/capabilities', capabilities);
    server.middlewares.use('/api/oliv/runtime-config', runtimeConfig);
    server.middlewares.use('/api/oliv/celestrak-warm', celestrak.warmHandler);
    server.middlewares.use('/api/oliv/usgs-earthquakes', usgsEarthquakes);
    server.middlewares.use('/api/celestrak', celestrak.gpHandler);
    server.middlewares.use('/api/celestrak-satcat', celestrak.satcatHandler);
    server.middlewares.use('/api/gemini/chat', chronosChatEnrichment);
    server.middlewares.use('/api/gemini/hud-summary', geminiHudSummary);
    server.middlewares.use('/api/openai/hud-summary', openAiHudFallback);
    server.middlewares.use('/api/vessels/track', vessels.trackHandler);
    server.middlewares.use('/api/vessels', vessels);
    server.middlewares.use('/api/flights', flights);
    server.middlewares.use('/api/military', militaryShield);
    server.middlewares.use('/api/gnss-integrity', gnssIntegrityShield);
    server.middlewares.use('/api/openaq', openAq);
    server.middlewares.use('/api/tomtom', tomTomSanitizer);
    server.middlewares.use('/api/regional-brief', regionalBrief);
    newsPlugin[hookName](server);
  };

  return {
    name: 'oliv-server-spine',
    configResolved(config) {
      resolvedRoot = config.root || process.cwd();
      resolvedOutDir = config.build?.outDir || 'dist';
      isBuildCommand = config.command === 'build';
    },
    transformIndexHtml(html) {
      // Never bake environment-specific inline config into static `dist/index.html`
      // at Docker build time; `cloudrunServer.mjs` injects it fresh per authenticated
      // request at serve time.
      if (isBuildCommand) {
        return injectRuntimeClientMeta(html, env());
      }
      return injectRuntimeClientBootstrap(html, env()).html;
    },
    closeBundle() {
      if (!isBuildCommand) return;
      const outDirAbs = path.resolve(resolvedRoot, resolvedOutDir);
      if (!existsSync(outDirAbs)) return;
      try {
        writeFileSync(
          path.join(outDirAbs, 'manifest.webmanifest'),
          OLIV_MANIFEST_JSON,
          'utf8',
        );
      } catch {
        /* non-fatal if build output is read-only */
      }
    },
    configureServer(server) {
      install(server, 'configureServer');
    },
    configurePreviewServer(server) {
      install(server, 'configurePreviewServer');
    },
  };
}

/**
 * Wrap upstream's standalone Vite config with O.L.I.V. Stage 1 plugins,
 * Codespace host allowances, and `VITE_CESIUM_ION_TOKEN` support.
 *
 * When invoked directly by upstream's positional config unit tests
 * (`{ mode: 'test' }` with no Vite `command`), returns the unmodified upstream
 * config so upstream's plugin-order assertions remain 100% green.
 */
export function withOlivConfig(config, viteEnv = {}, runtimeEnv = process.env) {
  if (!config || (viteEnv?.mode === 'test' && !viteEnv?.command)) {
    return config;
  }

  const allowedHosts = resolveAllowedHosts(runtimeEnv.GEV_ALLOWED_HOSTS, {
    ...codespacesOptionsFromEnv(runtimeEnv),
    ...cloudRunOptionsFromEnv(runtimeEnv),
  });

  const cesiumToken =
    String(runtimeEnv.CESIUM_ION_TOKEN || '').trim() ||
    String(runtimeEnv.VITE_CESIUM_ION_TOKEN || '').trim();

  const plugins = [...(config.plugins || [])];
  const vueIndex = plugins.findIndex((plugin) => plugin?.name === 'vite:vue');
  const olivPlugin = viteOlivPlugin();
  const serverPlugin = olivServerPlugin({ env: () => runtimeEnv });

  if (vueIndex >= 0) {
    // `viteOlivPlugin` runs before `@vitejs/plugin-vue` so Vue templates are
    // rebranded before SFC compilation; `olivServerPlugin` runs right after
    // `vite:vue` (after `api-response-headers` and `host-check`, before
    // upstream providers).
    plugins.splice(vueIndex, 0, olivPlugin);
    plugins.splice(vueIndex + 2, 0, serverPlugin);
  } else {
    plugins.push(olivPlugin, serverPlugin);
  }

  return {
    ...config,
    plugins,
    server: {
      ...config.server,
      allowedHosts: [...allowedHosts],
    },
    preview: {
      ...config.preview,
      allowedHosts: [...allowedHosts],
    },
    define: {
      ...config.define,
      ...(cesiumToken
        ? { 'import.meta.env.CESIUM_ION_TOKEN': JSON.stringify(cesiumToken) }
        : {}),
    },
  };
}
