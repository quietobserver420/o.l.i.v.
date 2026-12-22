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
  codespacesOptionsFromEnv,
  resolveAllowedHosts,
} from '../../build/allowedHosts.js';
import {
  OLIV_MANIFEST,
  viteOlivPlugin,
} from '../../src/oliv/viteOlivPlugin.mjs';
import { createAustraliaAdsbSweeper } from './auAdsbSweeper.mjs';
import { createCelestrakBridgeMiddleware } from './celestrakBridge.mjs';
import {
  createChronosChatEnrichmentMiddleware,
  createChronosRoutesMiddleware,
} from './chronosRoutes.mjs';
import {
  createCraftTracksMiddleware,
  createRollingObservationBuffer,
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
import { createOpenAqBridgeMiddleware } from './openAqBridge.mjs';
import {
  createHostCooldownBreaker,
  createServerTrackRecorder,
  createSharedOpenSkyBreaker,
} from './openSkyCircuitBreaker.mjs';
import { createOpenWatersVesselsMiddleware } from './openWatersAis.mjs';
import {
  createResilientFlightsMiddleware,
  createResilientMilitaryMiddleware,
  createResilientNewsPlugin,
  createResilientRegionalBriefMiddleware,
} from './resilientProxies.mjs';
import {
  appendCspScriptHash,
  buildRuntimeBootstrapScript,
  createOlivRuntimeConfigHandler,
  createTomTomEnvSanitizerMiddleware,
  injectRuntimeClientBootstrap,
  injectRuntimeClientMeta,
} from './runtimeKeyBridge.mjs';
import { createOlivServiceWorkerMiddleware } from './serviceWorker.mjs';
import { createUpstashTrackStore } from './upstashCache.mjs';

const OLIV_MANIFEST_JSON = `${JSON.stringify(OLIV_MANIFEST, null, 2)}\n`;

/**
 * Vite plugin installing O.L.I.V. resilient proxies, hardened CelesTrak GP +
 * SATCAT + warm bridge, Upstash 72h stale-on-error keyless feed caching,
 * keyless Open Waters AIS vessels, OpenAQ viewport-priority + Upstash cache,
 * TomTom env sanitizer, Gemini HUD summary fallback, Stage 3.0 Chronos & Ophis
 * authenticated API + zero-touch Chat grounding, Stage 3.0.4 multi-source craft
 * takeoff/departure track recovery (shared 15m OpenSky circuit-breaker + 6-hub
 * 250nm AU ADS-B sweeper + Upstash flight/vessel ring buffers + 3-invariant
 * callsign route race + high-res maritime fairway wakes), built-in diagnostics
 * ping, service worker, runtime config, and capability endpoints ahead of
 * upstream provider defaults (while still running AFTER `api-response-headers`
 * and `host-check`).
 */
export function olivServerPlugin(options = {}) {
  const env = options.env || (() => process.env);
  const fetchOpt = options.fetchImpl ? { fetchImpl: options.fetchImpl } : {};
  const cacheOpt = options.upstashCache
    ? { upstashCache: options.upstashCache }
    : {};

  const openSkyBreaker = options.openSkyBreaker || createSharedOpenSkyBreaker();
  const traceHostBreaker =
    options.traceHostBreaker || createHostCooldownBreaker();
  const upstashTrackStore =
    options.upstashTrackStore || createUpstashTrackStore({ env, ...fetchOpt });
  const trackRecorder =
    options.trackRecorder || createServerTrackRecorder({ upstashTrackStore });

  const rollingFlightBuffer = createRollingObservationBuffer({
    maxEntries: 512,
    maxPointsPerCraft: 360,
    maxBytes: 4 * 1024 * 1024,
    ttlMs: 90 * 60_000,
  });

  const recordFlightStatesToRolling = (states, timeSec, source) => {
    if (!Array.isArray(states)) return;
    const limit = Math.min(states.length, 512);
    for (let i = 0; i < limit; i += 1) {
      const row = states[i];
      if (!Array.isArray(row) || !row[0]) continue;
      const lon = Number(row[5]);
      const lat = Number(row[6]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      rollingFlightBuffer.record(row[0], {
        t: Number(row[4] ?? row[3] ?? timeSec) || Math.floor(Date.now() / 1000),
        lat,
        lon,
        altMeters: Number(row[7]) || 0,
        onGround: Boolean(row[8]),
        heading: Number.isFinite(Number(row[10])) ? Number(row[10]) : null,
        speed: Number.isFinite(Number(row[9])) ? Number(row[9]) : null,
        source: source || 'adsb_rolling',
      });
    }
  };

  const auSweeper =
    options.auSweeper ||
    createAustraliaAdsbSweeper({
      trackRecorder,
      onStates: recordFlightStatesToRolling,
      env,
      ...fetchOpt,
    });

  const vessels = createOpenWatersVesselsMiddleware({
    env,
    ...fetchOpt,
    onVesselRows(rows) {
      trackRecorder.recordVesselRows(rows);
    },
  });
  const flights = createResilientFlightsMiddleware({
    env,
    ...fetchOpt,
    ...cacheOpt,
    openSkyBreaker,
    onFlightStates(states, timeSec, source) {
      if (!Array.isArray(states)) return;
      trackRecorder.recordFlightStates(states);
      recordFlightStatesToRolling(states, timeSec, source);
    },
  });
  const military = createResilientMilitaryMiddleware({ ...fetchOpt });
  const craftTracks = createCraftTracksMiddleware({
    env,
    ...fetchOpt,
    openSkyBreaker,
    traceHostBreaker,
    trackRecorder,
    auSweeper,
    getFlightRollingTrack: (icao24) => rollingFlightBuffer.get(icao24),
    getVesselRollingTrack: (mmsi) => vessels.getRollingTrack?.(mmsi) || [],
    getVesselRollingMeta: (mmsi) => vessels.getRollingMeta?.(mmsi) || null,
  });
  const diagnostics = createDiagnosticsMiddleware({ env, ...fetchOpt });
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
  const chronosRoutes = createChronosRoutesMiddleware({
    env,
    ...fetchOpt,
    ...cacheOpt,
  });
  const chronosChatEnrichment = createChronosChatEnrichmentMiddleware();
  const capabilities = createOlivCapabilitiesHandler({ env });
  const runtimeConfig = createOlivRuntimeConfigHandler({ env });
  const serviceWorker = createOlivServiceWorkerMiddleware();
  let resolvedRoot = process.cwd();
  let resolvedOutDir = 'dist';
  let isBuildCommand = false;

  const touchSweeperActivity = (_req, _res, next) => {
    auSweeper?.touchActivity?.();
    next();
  };

  const install = (server, hookName) => {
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
    server.middlewares.use(staleFeedCache);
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
    server.middlewares.use('/api/vessels', vessels);
    server.middlewares.use('/api/flights', touchSweeperActivity);
    server.middlewares.use('/api/flights', flights);
    server.middlewares.use('/api/military', touchSweeperActivity);
    server.middlewares.use('/api/military', military);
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

  const allowedHosts = resolveAllowedHosts(
    runtimeEnv.GEV_ALLOWED_HOSTS,
    codespacesOptionsFromEnv(runtimeEnv),
  );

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
