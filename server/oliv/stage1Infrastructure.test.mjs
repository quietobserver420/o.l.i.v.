import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import {
  codespacesOptionsFromEnv,
  isAllowedHost,
  resolveAllowedHosts,
} from '../../build/allowedHosts.js';
import {
  admitSameSiteRequest,
  isCodespacesHost,
  isCodespacesProxyEnabled,
} from '../../src/localRequestGate.mjs';
import { isGeminiRequestOriginAllowed } from '../providers/gemini/request.js';
import {
  createGeminiHudSummaryHandler,
  createOlivCapabilitiesHandler,
  createOpenAiHudSummaryFallbackMiddleware,
} from './geminiHudSummary.mjs';
import {
  createResilientFlightsMiddleware,
  createResilientMilitaryMiddleware,
  createResilientNewsPlugin,
  fetchResilientRegionalNews,
} from './resilientProxies.mjs';
import { withOlivConfig } from './viteConfig.mjs';

function invokeMiddleware(middleware, { method = 'GET', url = '/', headers = {}, body = '' } = {}) {
  return new Promise((resolve, reject) => {
    const req = Object.assign(new PassThrough(), {
      method,
      url,
      headers: { host: 'localhost:4173', ...headers },
      socket: { remoteAddress: '127.0.0.1', encrypted: false },
    });
    const resHeaders = {};
    const chunks = [];
    const res = Object.assign(new EventEmitter(), {
      statusCode: 200,
      writableEnded: false,
      destroyed: false,
      setHeader(name, value) {
        resHeaders[name.toLowerCase()] = value;
      },
      writeHead(code, hdrs = {}) {
        this.statusCode = code;
        for (const [k, v] of Object.entries(hdrs)) {
          resHeaders[k.toLowerCase()] = v;
        }
      },
      end(chunk) {
        if (chunk !== undefined) chunks.push(Buffer.from(chunk));
        this.writableEnded = true;
        resolve({
          handled: true,
          statusCode: this.statusCode,
          headers: resHeaders,
          body: Buffer.concat(chunks).toString('utf8'),
        });
      },
    });
    const next = () => resolve({ handled: false });
    Promise.resolve(middleware(req, res, next)).catch(reject);
    if (body) req.end(body);
    else req.end();
  });
}

test('Codespaces host allowlist admits *.app.github.dev and *.github.dev while staying strict outside Codespaces', () => {
  // Outside Codespaces: pure local defaults and arbitrary suffix rejection
  assert.deepEqual(resolveAllowedHosts(''), ['localhost', '127.0.0.1']);
  assert.deepEqual(resolveAllowedHosts('.local,*.example,globe.lan'), [
    'localhost',
    '127.0.0.1',
    'globe.lan',
  ]);

  // Explicit GEV_ALLOWED_HOSTS=.app.github.dev
  const explicit = resolveAllowedHosts('.app.github.dev');
  assert.ok(explicit.includes('.app.github.dev'));
  assert.equal(isAllowedHost('canberra-oliv-4173.app.github.dev', explicit), true);
  assert.equal(isAllowedHost('evil.example', explicit), false);
  assert.equal(isAllowedHost('app.github.dev.evil.example', explicit), false);

  // CODESPACES=true
  const fromFlag = resolveAllowedHosts(
    '',
    codespacesOptionsFromEnv({ CODESPACES: 'true' }),
  );
  assert.ok(fromFlag.includes('.app.github.dev'));
  assert.ok(fromFlag.includes('.github.dev'));
  assert.equal(isAllowedHost('my-space-4173.app.github.dev', fromFlag), true);
  assert.equal(isAllowedHost('my-space.github.dev', fromFlag), true);

  // GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN
  const fromDomain = resolveAllowedHosts(
    '',
    codespacesOptionsFromEnv({
      GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN: 'preview.app.github.dev',
    }),
  );
  assert.equal(
    isAllowedHost('oliv-4173.preview.app.github.dev', fromDomain),
    true,
  );
});

test('localRequestGate and Gemini origin check admit verified Codespaces HTTPS proxy requests and block everything else', () => {
  const csHost = 'canberra-oliv-4173.app.github.dev';
  const csReq = {
    hostHeader: csHost,
    protocol: 'http:',
    origin: `https://${csHost}`,
    secFetchSite: 'same-origin',
    proxyHeaders: {
      'x-forwarded-for': '203.0.113.10',
      'x-forwarded-proto': 'https',
      'x-forwarded-host': csHost,
    },
  };

  // Outside Codespaces: MUST refuse proxied request
  assert.equal(isCodespacesProxyEnabled({}), false);
  assert.equal(admitSameSiteRequest({ ...csReq, env: {} }).ok, false);

  // Inside Codespaces via each of the 3 triggers: MUST admit
  for (const env of [
    { CODESPACES: 'true' },
    { GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN: 'app.github.dev' },
    { GEV_ALLOWED_HOSTS: '.app.github.dev' },
  ]) {
    assert.equal(isCodespacesProxyEnabled(env), true);
    assert.equal(isCodespacesHost(csHost, env), true);
    assert.equal(admitSameSiteRequest({ ...csReq, env }).ok, true);

    // Cross-origin, cross-site, same-site, mismatched X-Forwarded-Host, CDN headers, or localhost still refused
    assert.equal(
      admitSameSiteRequest({ ...csReq, origin: 'https://evil.example', env }).ok,
      false,
    );
    assert.equal(
      admitSameSiteRequest({ ...csReq, secFetchSite: 'cross-site', env }).ok,
      false,
    );
    assert.equal(
      admitSameSiteRequest({ ...csReq, secFetchSite: 'same-site', env }).ok,
      false,
    );
    assert.equal(
      admitSameSiteRequest({
        ...csReq,
        proxyHeaders: { ...csReq.proxyHeaders, 'x-forwarded-host': 'other.app.github.dev' },
        env,
      }).ok,
      false,
    );
    assert.equal(
      admitSameSiteRequest({
        ...csReq,
        proxyHeaders: { ...csReq.proxyHeaders, 'cf-connecting-ip': '1.2.3.4' },
        env,
      }).ok,
      false,
    );
    assert.equal(
      admitSameSiteRequest({
        hostHeader: 'localhost:4173',
        protocol: 'http:',
        origin: 'http://localhost:4173',
        secFetchSite: 'same-origin',
        proxyHeaders: { 'x-forwarded-for': '1.2.3.4' },
        env,
      }).ok,
      false,
    );
  }

  // Gemini /api/gemini/chat & /api/gemini/token origin check in Codespaces vs outside
  const rawReq = {
    headers: {
      host: csHost,
      origin: `https://${csHost}`,
      'sec-fetch-site': 'same-origin',
      'x-forwarded-for': '203.0.113.10',
      'x-forwarded-proto': 'https',
    },
    socket: { encrypted: false },
  };
  assert.equal(isGeminiRequestOriginAllowed(rawReq, '', '', {}), false);
  assert.equal(
    isGeminiRequestOriginAllowed(rawReq, '', '.app.github.dev', {}),
    true,
  );
  assert.equal(
    isGeminiRequestOriginAllowed(rawReq, '', '', { CODESPACES: 'true' }),
    true,
  );
});

test('Gemini HUD summary middleware powers summaries without OPENAI_API_KEY and falls back cleanly', async () => {
  const secret = 'gemini-secret-never-leak';
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    return Response.json({
      candidates: [
        {
          content: {
            role: 'model',
            parts: [
              {
                text: JSON.stringify({
                  summary: 'Mallala Adelaide Plains Live Flights',
                  feedState: 'nominal',
                }),
              },
            ],
          },
        },
      ],
    });
  };

  // Gemini-only mode intercepts /api/openai/hud-summary transparently
  const geminiOnlyEnv = () => ({ GEMINI_API_KEY: secret });
  const fallbackMiddleware = createOpenAiHudSummaryFallbackMiddleware({
    env: geminiOnlyEnv,
    fetchImpl,
  });

  const statusRes = await invokeMiddleware(fallbackMiddleware, {
    method: 'GET',
    url: '/status',
  });
  assert.equal(statusRes.handled, true);
  assert.equal(statusRes.statusCode, 200);
  assert.deepEqual(JSON.parse(statusRes.body), {
    configured: true,
    provider: 'gemini',
  });

  const postRes = await invokeMiddleware(fallbackMiddleware, {
    method: 'POST',
    url: '/',
    headers: {
      origin: 'http://localhost:4173',
      'sec-fetch-site': 'same-origin',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      locale: 'en',
      placeLabels: ['Mallala', 'Adelaide Plains'],
      enabledLayerLabels: ['Live Flights'],
      feedProvenance: { overall: 'nominal' },
    }),
  });
  assert.equal(postRes.handled, true);
  assert.equal(postRes.statusCode, 200);
  assert.equal(postRes.body.includes(secret), false);
  assert.deepEqual(JSON.parse(postRes.body), {
    summary: 'Mallala Adelaide Plains Live Flights',
    feedState: 'nominal',
    error: null,
  });
  assert.match(calls[0].url, /generativelanguage\.googleapis\.com/);
  assert.equal(calls[0].headers['x-goog-api-key'], secret);

  // Keyless mode passes through (next) so upstream returns graceful OPENAI_NOT_CONFIGURED
  const keylessMiddleware = createOpenAiHudSummaryFallbackMiddleware({
    env: () => ({}),
    fetchImpl,
  });
  assert.equal((await invokeMiddleware(keylessMiddleware, { url: '/status' })).handled, false);

  // Direct /api/gemini/hud-summary in keyless mode also returns graceful 200 unconfigured
  const directKeyless = createGeminiHudSummaryHandler({ env: () => ({}) });
  const keylessPost = await invokeMiddleware(directKeyless, {
    method: 'POST',
    url: '/',
  });
  assert.equal(keylessPost.statusCode, 200);
  assert.equal(JSON.parse(keylessPost.body).code, 'OPENAI_NOT_CONFIGURED');

  // Capabilities endpoint exposes non-sensitive defaults only
  const caps = createOlivCapabilitiesHandler({ env: geminiOnlyEnv });
  const capsRes = await invokeMiddleware(caps, { method: 'GET', url: '/' });
  assert.equal(capsRes.statusCode, 200);
  assert.equal(capsRes.body.includes(secret), false);
  assert.deepEqual(JSON.parse(capsRes.body), {
    providers: { gemini: true, openai: false },
    defaultProvider: 'gemini',
    hudSummaryProvider: 'gemini',
    codespaces: false,
  });
});

test('resilient flights, military, and GDELT news proxies fail over cleanly within tight timeout budgets', async () => {
  // 1. OpenSky stalls -> fails over to api.airplanes.live/v2/point within timeoutMs
  const stalledFetch = async (url, init) => {
    if (String(url).includes('opensky-network.org') || String(url).includes('api.adsb.lol')) {
      return new Promise((_, reject) => {
        init.signal?.addEventListener('abort', () =>
          reject(new DOMException('Timed out', 'TimeoutError')),
        );
      });
    }
    if (String(url).includes('api.airplanes.live/v2/point/')) {
      return Response.json({
        now: 1733212800,
        ac: [{ hex: '7c6b01', flight: 'QFA731', lat: -34.44, lon: 138.51, alt_baro: 12000 }],
      });
    }
    if (String(url).includes('api.airplanes.live/v2/mil')) {
      return Response.json({
        now: 1733212800,
        ac: [{ hex: '7cf800', flight: 'ASY01', lat: -34.7, lon: 138.6, alt_baro: 18000 }],
      });
    }
    throw new Error(`Unexpected URL ${url}`);
  };

  const flights = createResilientFlightsMiddleware({
    fetchImpl: stalledFetch,
    env: () => ({ OPENSKY_AUTH_MODE: 'anon' }),
    timeoutMs: 120,
  });
  const t0 = Date.now();
  const flightRes = await invokeMiddleware(flights, {
    url: '/?lat=-34.44&lon=138.51',
  });
  assert.equal(flightRes.statusCode, 200);
  assert.equal(flightRes.headers['x-flight-source'], 'airplanes.live');
  assert.equal(JSON.parse(flightRes.body).states[0][0], '7c6b01');
  assert.ok(Date.now() - t0 < 2000, 'failover completed rapidly');

  // Track subpath passes through to upstream tracks proxy
  const trackPass = await invokeMiddleware(flights, { url: '/track?icao24=7c6b01' });
  assert.equal(trackPass.handled, false);

  // 2. Military adsb.lol stalls -> api.airplanes.live/v2/mil wins immediately
  const military = createResilientMilitaryMiddleware({
    fetchImpl: stalledFetch,
    timeoutMs: 120,
  });
  const milRes = await invokeMiddleware(military, { url: '/' });
  assert.equal(milRes.statusCode, 200);
  assert.equal(milRes.headers['x-feed-source'], 'airplanes.live');
  assert.equal(JSON.parse(milRes.body).ac[0].hex, '7cf800');

  // 3. All flight upstreams dead -> signals client browser fallback cleanly
  const allDead = createResilientFlightsMiddleware({
    fetchImpl: async () => new Response('', { status: 429 }),
    env: () => ({ OPENSKY_AUTH_MODE: 'anon' }),
    timeoutMs: 100,
  });
  const deadRes = await invokeMiddleware(allDead, {
    url: '/?lat=-34.44&lon=138.51',
  });
  assert.equal(deadRes.statusCode, 503);
  assert.equal(deadRes.headers['x-oliv-client-fallback'], 'airplanes.live');

  // 4. GDELT News stalls -> fails over within bounded firstAnswerMs without hanging
  let newsMiddleware;
  const newsPlugin = createResilientNewsPlugin({
    env: () => ({}),
    log: () => {},
    timeoutMs: 100,
    firstAnswerMs: 120,
    fetchImpl: (_url, init) =>
      new Promise((_, reject) => {
        init.signal?.addEventListener('abort', () =>
          reject(new DOMException('Timed out', 'TimeoutError')),
        );
      }),
  });
  newsPlugin.configureServer({
    middlewares: { use: (_route, handler) => (newsMiddleware = handler) },
  });
  const tNews = Date.now();
  const newsRes = await invokeMiddleware(newsMiddleware, { url: '/hotspots' });
  assert.equal(newsRes.statusCode, 502);
  assert.ok(Date.now() - tNews < 2000, 'GDELT news timed out swiftly');

  // 5. Regional briefing news stalls -> returns unavailable cleanly within timeoutMs
  const regionalNews = await fetchResilientRegionalNews(
    { locality: 'Mallala' },
    {
      timeoutMs: 80,
      fetchImpl: (_url, init) =>
        new Promise((_, reject) => {
          init.signal?.addEventListener('abort', () =>
            reject(new DOMException('Timed out', 'TimeoutError')),
          );
        }),
    },
  );
  assert.equal(regionalNews.status, 'unavailable');
});

test('withOlivConfig wires plugins, Codespaces dev/preview allowedHosts, and VITE_CESIUM_ION_TOKEN while preserving test mode', () => {
  const base = {
    plugins: [
      { name: 'api-response-headers' },
      { name: 'host-check' },
      { name: 'vite-plugin-cesium' },
      { name: 'vite:vue' },
      { name: 'opensky-proxy' },
    ],
    server: { allowedHosts: ['localhost', '127.0.0.1'] },
    preview: { headers: {} },
    define: {
      'import.meta.env.GOOGLE_MAPS_API_KEY': '"gmaps-key"',
      'import.meta.env.CESIUM_ION_TOKEN': 'undefined',
    },
  };

  // Upstream positional test mode passes through untouched
  assert.equal(withOlivConfig(base, { mode: 'test' }), base);

  // Dev/build mode attaches O.L.I.V. plugins, preview allowedHosts, and VITE_CESIUM_ION_TOKEN
  const wired = withOlivConfig(
    base,
    { command: 'serve', mode: 'development' },
    {
      CODESPACES: 'true',
      VITE_CESIUM_ION_TOKEN: 'vite-ion-token',
    },
  );
  const names = wired.plugins.map((p) => p.name);
  assert.equal(names.indexOf('oliv-isolation') < names.indexOf('vite:vue'), true);
  assert.equal(
    names.indexOf('oliv-server-spine') > names.indexOf('vite:vue') &&
      names.indexOf('oliv-server-spine') < names.indexOf('opensky-proxy'),
    true,
  );
  assert.ok(wired.server.allowedHosts.includes('.app.github.dev'));
  assert.ok(wired.preview.allowedHosts.includes('.app.github.dev'));
  assert.equal(
    wired.define['import.meta.env.CESIUM_ION_TOKEN'],
    '"vite-ion-token"',
  );
  assert.equal(
    wired.define['import.meta.env.GOOGLE_MAPS_API_KEY'],
    '"gmaps-key"',
  );
});
