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
  OPENWATERS_SOURCE_LABEL,
  OPENWATERS_USER_AGENT,
  createOpenWatersVesselsMiddleware,
  normalizeOpenWatersPayload,
  normalizeOpenWatersStreamEvent,
} from './openWatersAis.mjs';
import {
  createResilientFlightsMiddleware,
  createResilientMilitaryMiddleware,
  createResilientNewsPlugin,
  fetchResilientRegionalNews,
  normalizeReadsbPointResponse,
} from './resilientProxies.mjs';
import { createUpstashCache } from './upstashCache.mjs';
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
  const capsBody = JSON.parse(capsRes.body);
  assert.deepEqual(capsBody.providers, { gemini: true, openai: false });
  assert.equal(capsBody.defaultProvider, 'gemini');
  assert.equal(capsBody.hudSummaryProvider, 'gemini');
  assert.equal(capsBody.codespaces, false);
  assert.equal(capsBody.feeds.openWaters, true);
  assert.deepEqual(capsBody.feeds.flightsFallback, ['adsb.fi', 'adsb.lol']);
});

test('resilient flights fail over from OpenSky to adsb.fi primary (60s 4xx/429 breaker) and adsb.lol secondary (15s 429 cooldown) with 12s cache and zero airplanes.live', async () => {
  // Verify normalizer handles both adsb.fi (`aircraft`) and adsb.lol (`ac`)
  const fromFi = normalizeReadsbPointResponse({
    now: 1733212800,
    aircraft: [
      { hex: '7c6b01', flight: 'QFA731 ', lat: -34.44, lon: 138.51, alt_baro: 12000, t: 'B738' },
    ],
  });
  assert.equal(fromFi.states.length, 1);
  assert.equal(fromFi.states[0][0], '7c6b01');
  assert.equal(fromFi.typeByIcao['7c6b01'], 'B738');

  let clock = 1_733_212_800_000;
  const called = [];
  let fiStatus = 200;
  let lolStatus = 200;

  const mockFetch = async (url, init) => {
    const href = String(url);
    called.push({ url: href, at: clock });
    assert.equal(href.includes('airplanes.live'), false, 'must never call deprecated airplanes.live');
    if (href.includes('opensky-network.org')) {
      return new Response('', { status: 429 });
    }
    if (href.startsWith('https://opendata.adsb.fi/api/v3/lat/')) {
      if (fiStatus !== 200) return new Response('', { status: fiStatus });
      return Response.json({
        now: Math.floor(clock / 1000),
        aircraft: [{ hex: '7c6b01', flight: 'QFA731', lat: -34.44, lon: 138.51, alt_baro: 12000 }],
      });
    }
    if (href.startsWith('https://api.adsb.lol/v2/point/')) {
      if (lolStatus !== 200) return new Response('', { status: lolStatus });
      return Response.json({
        now: Math.floor(clock / 1000),
        ac: [{ hex: '7c9999', flight: 'VOZ202', lat: -34.44, lon: 138.51, alt_baro: 15000 }],
      });
    }
    if (href.startsWith('https://api.adsb.lol/v2/mil')) {
      return new Response('', { status: 429 });
    }
    if (href.startsWith('https://opendata.adsb.fi/api/v3/mil')) {
      return Response.json({
        now: Math.floor(clock / 1000),
        aircraft: [{ hex: '7cf800', flight: 'ASY01', lat: -34.7, lon: 138.6, alt_baro: 18000 }],
      });
    }
    throw new Error(`Unexpected URL ${href}`);
  };

  const flights = createResilientFlightsMiddleware({
    fetchImpl: mockFetch,
    env: () => ({ OPENSKY_AUTH_MODE: 'anon' }),
    now: () => clock,
    timeoutMs: 120,
    sleep: async (ms) => {
      clock += ms;
    },
  });

  // 1. OpenSky returns 429 -> adsb.fi primary answers with attribution
  const firstRes = await invokeMiddleware(flights, {
    url: '/?lat=-34.44&lon=138.51&dist=999',
  });
  assert.equal(firstRes.statusCode, 200);
  assert.equal(firstRes.headers['x-flight-source'], 'adsb.fi');
  assert.equal(firstRes.headers['x-flight-attribution'], 'adsb.fi Open Data');
  assert.equal(firstRes.headers['x-flight-coverage'], '250nm regional fallback');
  assert.equal(JSON.parse(firstRes.body).states[0][0], '7c6b01');
  assert.ok(
    called.some((c) => c.url.endsWith('/dist/250')),
    'adsb.fi radius clamped to 250 nm',
  );

  // 2. Within 12s cache window -> HIT without calling adsb.fi again
  const callsBeforeCache = called.length;
  clock += 5_000;
  const cachedRes = await invokeMiddleware(flights, {
    url: '/?lat=-34.44&lon=138.51&dist=250',
  });
  assert.equal(cachedRes.statusCode, 200);
  assert.equal(cachedRes.headers['x-opensky-cache'], 'HIT');
  assert.equal(called.length, callsBeforeCache);

  // 3. After 12s cache expires, adsb.fi returns 429 -> trips 60s circuit breaker & falls back to adsb.lol
  clock += 10_000;
  fiStatus = 429;
  const lolRes = await invokeMiddleware(flights, {
    url: '/?lat=-34.44&lon=138.51',
  });
  assert.equal(lolRes.statusCode, 200);
  assert.equal(lolRes.headers['x-flight-source'], 'adsb.lol');
  assert.equal(lolRes.headers['x-flight-attribution'], 'adsb.lol');
  assert.equal(JSON.parse(lolRes.body).states[0][0], '7c9999');

  // 4. Subsequent request at different anchor within 60s skips adsb.fi completely and paces adsb.lol >= 2s
  const fiCallsBeforeSkip = called.filter((c) => c.url.includes('adsb.fi')).length;
  const lolPrevAt = called.filter((c) => c.url.includes('adsb.lol')).at(-1).at;
  clock += 500;
  const secondLolRes = await invokeMiddleware(flights, {
    url: '/?lat=-33.86&lon=151.20',
  });
  assert.equal(secondLolRes.statusCode, 200);
  assert.equal(secondLolRes.headers['x-flight-source'], 'adsb.lol');
  assert.equal(
    called.filter((c) => c.url.includes('adsb.fi')).length,
    fiCallsBeforeSkip,
    'adsb.fi skipped during 60s circuit-breaker cooldown',
  );
  const lolNowAt = called.filter((c) => c.url.includes('adsb.lol')).at(-1).at;
  assert.ok(lolNowAt - lolPrevAt >= 2000, 'adsb.lol strictly paced >= 2s');

  // 5. adsb.lol returns 429 -> trips 15s cooldown cleanly, zero airplanes.live header
  clock += 15_000;
  lolStatus = 429;
  const deadRes = await invokeMiddleware(flights, {
    url: '/?lat=-37.81&lon=144.96',
  });
  assert.equal(deadRes.statusCode, 503);
  assert.equal(deadRes.headers['x-oliv-client-fallback'], undefined);

  // Track subpath passes through to upstream tracks proxy
  const trackPass = await invokeMiddleware(flights, { url: '/track?icao24=7c6b01' });
  assert.equal(trackPass.handled, false);

  // 6. Military adsb.lol returns 429 -> falls back to adsb.fi/api/v3/mil cleanly
  const military = createResilientMilitaryMiddleware({
    fetchImpl: mockFetch,
    now: () => clock,
    timeoutMs: 120,
    sleep: async (ms) => {
      clock += ms;
    },
  });
  const milRes = await invokeMiddleware(military, { url: '/' });
  assert.equal(milRes.statusCode, 200);
  assert.equal(milRes.headers['x-feed-source'], 'adsb.fi');
  assert.equal(JSON.parse(milRes.body).ac[0].hex, '7cf800');

  // 7. GDELT News stalls -> fails over within bounded firstAnswerMs without hanging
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

  // 8. Regional briefing news stalls -> returns unavailable cleanly within timeoutMs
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

test('Open Waters AIS adapter serves keyless Live Vessels GeoJSON snapshots, optional Bearer token mode, track endpoint, and Upstash cache', async () => {
  // Stream event normalizer supports both keyless /v1/stream and v0 envelopes
  const v1Row = normalizeOpenWatersStreamEvent({
    type: 'event',
    msg_type: 1,
    mmsi: '503000111',
    lat: -34.78,
    lon: 138.48,
    time: '2026-12-13T11:30:00Z',
    message: { name: 'INVESTIGATOR', sog: 11.4, cog: 270, ship_type: 70 },
  });
  assert.equal(v1Row.mmsi, '503000111');
  assert.equal(v1Row.name, 'INVESTIGATOR');
  assert.equal(v1Row.speed, 11.4);

  const normalized = normalizeOpenWatersPayload({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [138.48, -34.78] },
        properties: {
          mmsi: 503123456,
          name: 'PORT ADELAIDE SPIRIT',
          imo: '9876543',
          ship_type: 'Cargo',
          sog: 12.5,
          cog: 185.2,
          heading: 184,
          destination: 'ADELAIDE',
          length: 190,
          beam: 30,
          time: '2026-12-13T11:45:00Z',
        },
      },
    ],
  });
  assert.equal(normalized.rows.length, 1);
  assert.equal(normalized.rows[0].mmsi, '503123456');
  assert.equal(normalized.rows[0].lat, -34.78);
  assert.equal(normalized.rows[0].lon, 138.48);

  let clock = 1_797_162_000_000;
  let currentEnv = {};
  const requests = [];
  const redisStore = new Map();

  const mockFetch = async (url, init = {}) => {
    const href = String(url);
    requests.push({ url: href, headers: init.headers || {} });
    if (href.startsWith('https://upstash.example.test/get/')) {
      const k = decodeURIComponent(href.split('/get/')[1]);
      return Response.json({ result: redisStore.get(k) ?? null });
    }
    if (href === 'https://upstash.example.test') {
      const [, k, val] = JSON.parse(init.body);
      redisStore.set(k, val);
      return Response.json({ result: 'OK' });
    }
    if (href.startsWith('https://ais.openwaters.io/v1/vessels/503123456/track')) {
      return Response.json({
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [138.45, -34.8] },
            properties: { time: '2026-12-13T11:20:00Z' },
          },
        ],
      });
    }
    if (href.startsWith('https://ais.openwaters.io/v1/vessels')) {
      return Response.json({
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [138.48, -34.78] },
            properties: {
              mmsi: '503123456',
              name: 'PORT ADELAIDE SPIRIT',
              sog: 12.5,
              cog: 185,
              time: '2026-12-13T11:45:00Z',
            },
          },
        ],
      });
    }
    throw new Error(`Unexpected Open Waters URL: ${href}`);
  };

  // 1. Keyless mode (zero API key required)
  const vessels = createOpenWatersVesselsMiddleware({
    env: () => currentEnv,
    fetchImpl: mockFetch,
    now: () => clock,
    sleep: async (ms) => {
      clock += ms;
    },
  });

  const keylessRes = await invokeMiddleware(vessels, {
    url: '/?maxRows=500&lat=-34.8&lon=138.5&radius_km=250',
  });
  assert.equal(keylessRes.statusCode, 200);
  assert.equal(keylessRes.headers['x-feed-source'], OPENWATERS_SOURCE_LABEL);
  assert.equal(keylessRes.headers['x-oliv-vessel-auth-mode'], 'keyless');
  assert.equal(requests[0].headers['User-Agent'], OPENWATERS_USER_AGENT);
  assert.equal(requests[0].headers.Authorization, undefined);
  const keylessPayload = JSON.parse(keylessRes.body);
  assert.equal(keylessPayload.status, 'live');
  assert.equal(keylessPayload.source, 'Open Waters AIS');
  assert.equal(keylessPayload.rows[0].mmsi, '503123456');

  // 2. Server cache hit within 20s window
  clock += 5_000;
  const hitRes = await invokeMiddleware(vessels, {
    url: '/?maxRows=500&lat=-34.8&lon=138.5&radius_km=250',
  });
  assert.equal(hitRes.statusCode, 200);
  assert.equal(hitRes.headers['x-feed-cache'], 'HIT');
  assert.equal(requests.length, 1);

  // 3. Optional token mode sends Authorization: Bearer ak1...
  currentEnv = { OPENWATERS_API_KEY: 'ak1_test_openwaters_token' };
  clock += 25_000;
  const tokenRes = await invokeMiddleware(vessels, {
    url: '/?maxRows=500&lat=-33.8&lon=151.2&radius_km=200',
  });
  assert.equal(tokenRes.statusCode, 200);
  assert.equal(tokenRes.headers['x-oliv-vessel-auth-mode'], 'token');
  assert.equal(
    requests.at(-1).headers.Authorization,
    'Bearer ak1_test_openwaters_token',
  );

  // 4. Track endpoint returns normalized { lat, lon, t } samples
  clock += 2_000;
  const trackRes = await invokeMiddleware(vessels, {
    url: '/track?mmsi=503123456',
  });
  assert.equal(trackRes.statusCode, 200);
  const trackPayload = JSON.parse(trackRes.body);
  assert.equal(trackPayload.mmsi, '503123456');
  assert.equal(trackPayload.source, 'Open Waters AIS');
  assert.equal(trackPayload.samples[0].lat, -34.8);
  assert.ok(Number.isFinite(trackPayload.samples[0].t));

  // 5. Optional Upstash Redis cache warms cold instance
  const upstashEnv = {
    UPSTASH_REDIS_REST_URL: 'https://upstash.example.test',
    UPSTASH_REDIS_REST_TOKEN: 'upstash_token_demo',
  };
  const upstash = createUpstashCache({
    env: () => upstashEnv,
    fetchImpl: mockFetch,
  });
  assert.equal(upstash.isEnabled(), true);
  await upstash.setJson('vessels:global-corridors', {
    rows: [{ mmsi: '503999000', lat: -35.0, lon: 138.0, name: 'CACHED SHIP' }],
    newestPositionAt: clock,
  }, 20);
  const coldVessels = createOpenWatersVesselsMiddleware({
    env: () => upstashEnv,
    fetchImpl: mockFetch,
    now: () => clock,
    upstashCache: upstash,
  });
  const coldRes = await invokeMiddleware(coldVessels, { url: '/' });
  assert.equal(coldRes.statusCode, 200);
  assert.equal(coldRes.headers['x-feed-cache'], 'UPSTASH-HIT');
  assert.equal(JSON.parse(coldRes.body).rows[0].mmsi, '503999000');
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
