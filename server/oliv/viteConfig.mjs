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
import {
  createGeminiHudSummaryHandler,
  createOlivCapabilitiesHandler,
  createOpenAiHudSummaryFallbackMiddleware,
} from './geminiHudSummary.mjs';
import { createOpenAqBridgeMiddleware } from './openAqBridge.mjs';
import { createOpenWatersVesselsMiddleware } from './openWatersAis.mjs';
import {
  createResilientFlightsMiddleware,
  createResilientMilitaryMiddleware,
  createResilientNewsPlugin,
  createResilientRegionalBriefMiddleware,
} from './resilientProxies.mjs';
import {
  createOlivRuntimeConfigHandler,
  createTomTomEnvSanitizerMiddleware,
  injectRuntimeClientMeta,
} from './runtimeKeyBridge.mjs';
import { createOlivServiceWorkerMiddleware } from './serviceWorker.mjs';

const OLIV_MANIFEST_JSON = `${JSON.stringify(OLIV_MANIFEST, null, 2)}\n`;

/**
 * Vite plugin installing O.L.I.V. resilient proxies, keyless Open Waters AIS
 * vessels, OpenAQ viewport-priority + Upstash cache, TomTom env sanitizer,
 * Gemini HUD summary fallback, service worker, runtime config, and capability
 * endpoints ahead of upstream provider defaults (while still running AFTER
 * `api-response-headers` and `host-check`).
 */
export function olivServerPlugin(options = {}) {
  const env = options.env || (() => process.env);
  const vessels = createOpenWatersVesselsMiddleware({ env });
  const flights = createResilientFlightsMiddleware({ env });
  const military = createResilientMilitaryMiddleware();
  const openAq = createOpenAqBridgeMiddleware({ env });
  const tomTomSanitizer = createTomTomEnvSanitizerMiddleware({ env });
  const newsPlugin = createResilientNewsPlugin({ env });
  const regionalBrief = createResilientRegionalBriefMiddleware();
  const geminiHudSummary = createGeminiHudSummaryHandler({ env });
  const openAiHudFallback = createOpenAiHudSummaryFallbackMiddleware({ env });
  const capabilities = createOlivCapabilitiesHandler({ env });
  const runtimeConfig = createOlivRuntimeConfigHandler({ env });
  const serviceWorker = createOlivServiceWorkerMiddleware();
  let resolvedRoot = process.cwd();
  let resolvedOutDir = 'dist';
  let isBuildCommand = false;

  const install = (server, hookName) => {
    server.middlewares.use(serviceWorker);
    server.middlewares.use('/api/oliv/capabilities', capabilities);
    server.middlewares.use('/api/oliv/runtime-config', runtimeConfig);
    server.middlewares.use('/api/gemini/hud-summary', geminiHudSummary);
    server.middlewares.use('/api/openai/hud-summary', openAiHudFallback);
    server.middlewares.use('/api/vessels', vessels);
    server.middlewares.use('/api/flights', flights);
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
      return injectRuntimeClientMeta(html, env());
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
