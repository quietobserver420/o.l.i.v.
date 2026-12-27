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
    if (
      href.startsWith('https://opendata.adsb.fi/api/v2/mil') ||
      href.startsWith('https://opendata.adsb.fi/api/v3/mil')
    ) {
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

  // 1. OpenSky returns 429 -> adsb.fi primary answers with clean live status & attribution
  const firstRes = await invokeMiddleware(flights, {
    url: '/?lat=-34.44&lon=138.51&dist=999&alt=450000',
  });
  assert.equal(firstRes.statusCode, 200);
  assert.equal(firstRes.headers['x-flight-source'], 'adsb.fi');
  assert.equal(firstRes.headers['x-flight-attribution'], 'adsb.fi Open Data');
  assert.equal(firstRes.headers['x-flight-coverage'], '250nm regional');
  assert.equal(JSON.parse(firstRes.body).states[0][0], '7c6b01');
  assert.ok(
    called.some((c) => c.url.endsWith('/dist/250')),
    'adsb.fi radius clamped to 250 nm',
  );

  // 2. Within 12s cache window -> HIT without calling adsb.fi again
  const callsBeforeCache = called.length;
  clock += 5_000;
  const cachedRes = await invokeMiddleware(flights, {
    url: '/?lat=-34.44&lon=138.51&dist=250&alt=450000',
  });
  assert.equal(cachedRes.statusCode, 200);
  assert.equal(cachedRes.headers['x-opensky-cache'], 'HIT');
  assert.equal(called.length, callsBeforeCache);

  // 3. After 12s cache expires, adsb.fi returns 429 -> trips 60s circuit breaker & falls back to adsb.lol
  clock += 10_000;
  fiStatus = 429;
  const lolRes = await invokeMiddleware(flights, {
    url: '/?lat=-34.44&lon=138.51&alt=450000',
  });
  assert.equal(lolRes.statusCode, 200);
  assert.equal(lolRes.headers['x-flight-source'], 'ADS-B Live');
  assert.equal(lolRes.headers['x-flight-attribution'], 'adsb.lol');
  assert.equal(JSON.parse(lolRes.body).states[0][0], '7c9999');

  // 4. Subsequent request at different anchor within 60s skips adsb.fi completely and paces adsb.lol >= 2s
  const fiCallsBeforeSkip = called.filter((c) => c.url.includes('adsb.fi')).length;
  const lolPrevAt = called.filter((c) => c.url.includes('adsb.lol')).at(-1).at;
  clock += 500;
  const secondLolRes = await invokeMiddleware(flights, {
    url: '/?lat=-33.86&lon=151.20&alt=450000',
  });
  assert.equal(secondLolRes.statusCode, 200);
  assert.equal(secondLolRes.headers['x-flight-source'], 'ADS-B Live');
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
    url: '/?lat=-37.81&lon=144.96&alt=450000',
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
  assert.equal(keylessPayload.source, OPENWATERS_SOURCE_LABEL);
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

  // 4. Exact-path /api/vessels shield passes /track through via next(), and dedicated trackHandler returns normalized { lat, lon, t } samples
  clock += 2_000;
  const passThroughRes = await invokeMiddleware(vessels, {
    url: '/track?mmsi=503123456',
  });
  assert.equal(passThroughRes.handled, false);
  const trackRes = await invokeMiddleware(vessels.trackHandler, {
    url: '/?mmsi=503123456',
  });
  assert.equal(trackRes.statusCode, 200);
  const trackPayload = JSON.parse(trackRes.body);
  assert.equal(trackPayload.mmsi, '503123456');
  assert.equal(trackPayload.source, OPENWATERS_SOURCE_LABEL);
  assert.equal(trackPayload.samples[0].lat, -34.8);
  assert.ok(Number.isFinite(trackPayload.samples[0].t));

  // 5. Optional Upstash Redis cache warms cold instance (18° SA coastal default key)
  const upstashEnv = {
    UPSTASH_REDIS_REST_URL: 'https://upstash.example.test',
    UPSTASH_REDIS_REST_TOKEN: 'upstash_token_demo',
  };
  const upstash = createUpstashCache({
    env: () => upstashEnv,
    fetchImpl: mockFetch,
  });
  assert.equal(upstash.isEnabled(), true);
  await upstash.setJson('vessels:sa-coastal-18deg', {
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

test('Step 1C LIVE FLIGHTS: Cloud Run OpenSky 1800ms timeout + 15-min shared breaker, >=1,000km multi-hub Oceania/global mesh, dedup, 15s Upstash cache, and nominal status', async () => {
  const { layerFeedState } = await import('../../src/data/feedState.js');
  const {
    OPENSKY_CONNECT_TIMEOUT_MS,
    OPENSKY_DATACENTER_COOLDOWN_MS,
    REGIONAL_MESH_CACHE_MS,
    WIDE_AREA_MAX_CELLS,
    mergeAndDeduplicateFlightStates,
    selectAdsbMeshHubs,
  } = await import('./resilientProxies.mjs');

  assert.equal(OPENSKY_CONNECT_TIMEOUT_MS, 1800);
  assert.equal(OPENSKY_DATACENTER_COOLDOWN_MS, 15 * 60_000);
  assert.equal(REGIONAL_MESH_CACHE_MS, 15_000);
  assert.equal(WIDE_AREA_MAX_CELLS, 6);

  // Altitude < 1,000 km uses single-cell; >= 1,000 km selects <= 6-hub Oceania or global mesh
  assert.equal(
    selectAdsbMeshHubs({ latitude: -34.9, longitude: 138.6, altitudeMeters: 500_000 }),
    null,
  );
  const oceaniaMesh = selectAdsbMeshHubs({
    latitude: -30.0,
    longitude: 138.5,
    altitudeMeters: 4_200_000,
  });
  assert.equal(oceaniaMesh.region, 'oceania');
  assert.equal(oceaniaMesh.hubs.length, 6);
  for (const city of ['Adelaide', 'Melbourne', 'Sydney', 'Brisbane', 'Perth']) {
    assert.ok(
      oceaniaMesh.hubs.some((h) => h.name === city),
      `Oceania mesh includes ${city}`,
    );
  }
  const globalMesh = selectAdsbMeshHubs({
    latitude: 48.85,
    longitude: 2.35,
    altitudeMeters: 3_000_000,
  });
  assert.equal(globalMesh.region, 'global');
  assert.ok(globalMesh.hubs.length >= 4 && globalMesh.hubs.length <= 6);

  // Deduplication keeps freshest observation per ICAO24
  const deduped = mergeAndDeduplicateFlightStates([
    {
      time: 100,
      states: [['7c6b01', 'QFA731', 'AU', 90, 90, 138.5, -34.9, 10000]],
      typeByIcao: { '7c6b01': 'B738' },
    },
    {
      time: 105,
      states: [
        ['7c6b01', 'QFA731', 'AU', 104, 104, 138.6, -34.8, 10100],
        ['7c9999', 'VOZ202', 'AU', 105, 105, 144.9, -37.8, 11000],
      ],
      typeByIcao: { '7c9999': 'B738' },
    },
  ]);
  assert.equal(deduped.states.length, 2);
  assert.equal(
    deduped.states.find((s) => s[0] === '7c6b01')[4],
    104,
    'retains fresher duplicate observation',
  );

  // Live middleware test: OpenSky blackhole timeout on Cloud Run trips 30-min breaker,
  // wide-area mesh fans out <= 6 hubs, caches 15s in Upstash, and renders nominal status.
  let clock = 1_797_165_000_000;
  let openSkyCalls = 0;
  let adsbCalls = 0;
  const redisStore = new Map();
  const mockFetch = async (url, init = {}) => {
    const href = String(url);
    if (href.startsWith('https://upstash.example.test/get/')) {
      const k = decodeURIComponent(href.split('/get/')[1]);
      return Response.json({ result: redisStore.get(k) ?? null });
    }
    if (href === 'https://upstash.example.test') {
      const [, k, val] = JSON.parse(init.body);
      redisStore.set(k, val);
      return Response.json({ result: 'OK' });
    }
    if (href.includes('opensky-network.org')) {
      openSkyCalls += 1;
      return new Promise((_, reject) => {
        init.signal?.addEventListener('abort', () =>
          reject(new DOMException('OpenSky blackhole timeout', 'TimeoutError')),
        );
      });
    }
    if (href.startsWith('https://opendata.adsb.fi/api/v3/lat/')) {
      adsbCalls += 1;
      const m = /lat\/([^/]+)\/lon\/([^/]+)\//.exec(href);
      const lat = Number(m[1]);
      const lon = Number(m[2]);
      return Response.json({
        now: Math.floor(clock / 1000),
        aircraft: [
          { hex: `7c${String(adsbCalls).padStart(4, '0')}`, flight: `QFA${adsbCalls}`, lat, lon, alt_baro: 32000 },
          { hex: '7cshared', flight: 'QFA1', lat: -34.9, lon: 138.6, alt_baro: 35000 },
        ],
      });
    }
    if (href.startsWith('https://api.adsb.lol/v2/point/')) {
      adsbCalls += 1;
      const m = /point\/([^/]+)\/([^/]+)\//.exec(href);
      const lat = Number(m[1]);
      const lon = Number(m[2]);
      return Response.json({
        now: Math.floor(clock / 1000),
        ac: [
          { hex: `7d${String(adsbCalls).padStart(4, '0')}`, flight: `VOZ${adsbCalls}`, lat, lon, alt_baro: 34000 },
          { hex: '7cshared', flight: 'QFA1', lat: -34.9, lon: 138.6, alt_baro: 35000 },
        ],
      });
    }
    throw new Error(`Unexpected URL ${href}`);
  };

  const cloudEnv = {
    K_SERVICE: 'oliv-omni',
    OPENSKY_AUTH_MODE: 'anon',
    UPSTASH_REDIS_REST_URL: 'https://upstash.example.test',
    UPSTASH_REDIS_REST_TOKEN: 'upstash_token',
  };
  const upstash = createUpstashCache({ env: () => cloudEnv, fetchImpl: mockFetch });
  const flights = createResilientFlightsMiddleware({
    fetchImpl: mockFetch,
    env: () => cloudEnv,
    now: () => clock,
    openSkyTimeoutMs: 60,
    upstashCache: upstash,
    sleep: async (ms) => {
      clock += ms;
    },
  });

  const meshRes = await invokeMiddleware(flights, {
    url: '/?lat=-30.0&lon=138.5&alt=4200000',
  });
  assert.equal(meshRes.statusCode, 200);
  assert.equal(openSkyCalls, 1, 'OpenSky attempted once before tripping 30-min breaker');
  assert.equal(adsbCalls, 6, 'wide-area Oceania mesh queries 6 hubs');
  const meshPayload = JSON.parse(meshRes.body);
  assert.equal(meshPayload.states.length, 7, '6 unique hub aircraft + 1 deduplicated shared aircraft');
  assert.equal(meshRes.headers['x-flight-source'], 'ADS-B Live Mesh');
  assert.equal(meshRes.headers['x-flight-coverage'], 'Oceania 6-hub ADS-B mesh');

  // Verify upstream layerFeedState renders healthy nominal (NOT amber FALLBACK alarm!)
  assert.equal(
    layerFeedState({
      source: meshRes.headers['x-flight-source'],
      coverage: meshRes.headers['x-flight-coverage'],
      count: meshPayload.states.length,
    }),
    'nominal',
  );

  // Within 30-minute Cloud Run circuit breaker: OpenSky is NOT retried at all
  clock += 20_000;
  const openSkyBefore = openSkyCalls;
  const secondRes = await invokeMiddleware(flights, {
    url: '/?lat=-34.93&lon=138.6&alt=400000',
  });
  assert.equal(secondRes.statusCode, 200);
  assert.equal(
    openSkyCalls,
    openSkyBefore,
    'OpenSky skipped cleanly during 30-minute datacenter circuit breaker',
  );

  // Cold instance reads 15s Upstash cache hit for the Oceania mesh
  const coldFlights = createResilientFlightsMiddleware({
    fetchImpl: mockFetch,
    env: () => cloudEnv,
    now: () => clock,
    openSkyTimeoutMs: 60,
    upstashCache: upstash,
    sleep: async (ms) => {
      clock += ms;
    },
  });
  const adsbBeforeCold = adsbCalls;
  const coldMeshRes = await invokeMiddleware(coldFlights, {
    url: '/?lat=-30.0&lon=138.5&alt=4200000',
  });
  assert.equal(coldMeshRes.statusCode, 200);
  assert.equal(coldMeshRes.headers['x-opensky-cache'], 'UPSTASH-HIT');
  assert.equal(adsbCalls, adsbBeforeCold);
});

test('Step 1C LIVE VESSELS: Open Waters compliant User-Agent, 18°x18° bbox clamp, orbital Oceania -> SA coastal lanes default, and /v0/stream live vessel merge', async () => {
  const {
    MAX_BBOX_SPAN_DEG,
    OPENWATERS_SA_DEFAULT_BBOX,
    clampOpenWatersBbox,
    resolveOpenWatersBboxes,
  } = await import('./openWatersAis.mjs');

  assert.equal(
    OPENWATERS_USER_AGENT,
    'OLIV-Planetary-Engine/3.0 (+https://github.com/quietobserver420/o.l.i.v.)',
  );
  assert.equal(MAX_BBOX_SPAN_DEG, 18);
  assert.equal(OPENWATERS_SOURCE_LABEL, 'Open Waters AIS · 18° regional window');

  // Oversized 60°x90° bbox strictly clamped to <= 18°x18° centered on crosshair
  const [[s, w, n, e]] = clampOpenWatersBbox(-50, 100, 10, 190);
  assert.ok(n - s <= 18.001, `lat span ${n - s} <= 18°`);
  assert.ok(e - w <= 18.001, `lon span ${e - w} <= 18°`);
  assert.equal((s + n) / 2, -20);
  assert.equal((w + e) / 2, 145);

  // Full Oceania orbital view defaults to South Australian coastal shipping lanes
  const orbitalAu = resolveOpenWatersBboxes(
    new URLSearchParams('lat=-25&lon=134&radius_km=3500'),
  );
  assert.deepEqual(orbitalAu.bboxes[0], [...OPENWATERS_SA_DEFAULT_BBOX]);
  assert.equal(orbitalAu.cacheKey, 'sa-coastal-18deg');

  // Fake WebSocket capturing /v0/stream subscription with APIKey + User-Agent + clamped BoundingBoxes
  const wsConnections = [];
  class FakeWebSocket extends EventEmitter {
    constructor(url, options) {
      super();
      this.url = url;
      this.options = options;
      this.readyState = 1;
      this.sent = [];
      wsConnections.push(this);
      queueMicrotask(() => {
        this.emit('open');
        this.emit(
          'message',
          JSON.stringify({
            MessageType: 'PositionReport',
            MetaData: {
              MMSI: 503777888,
              ShipName: 'SPENCER GULF TRADER',
              latitude: -35.15,
              longitude: 137.85,
              time_utc: '2026-12-13T12:00:00Z',
            },
            Message: {
              PositionReport: { Sog: 14.2, Cog: 112, TrueHeading: 110 },
            },
          }),
        );
      });
    }
    send(payload) {
      this.sent.push(JSON.parse(payload));
    }
    close() {
      this.readyState = 3;
      this.emit('close');
    }
  }

  let clock = 1_797_166_000_000;
  const vessels = createOpenWatersVesselsMiddleware({
    env: () => ({ OPENWATERS_API_KEY: 'ak1_stream_test_key' }),
    webSocketImpl: FakeWebSocket,
    enableStream: true,
    now: () => clock,
    fetchImpl: async (url, init) => {
      assert.equal(init.headers['User-Agent'], OPENWATERS_USER_AGENT);
      assert.equal(init.headers.Authorization, 'Bearer ak1_stream_test_key');
      const parsedUrl = new URL(url);
      const bboxParts = parsedUrl.searchParams.get('bbox').split(',').map(Number);
      assert.ok(bboxParts[2] - bboxParts[0] <= 18.001);
      assert.ok(bboxParts[3] - bboxParts[1] <= 18.001);
      return Response.json({
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [138.48, -34.78] },
            properties: { mmsi: '503123456', name: 'ADELAIDE SEED', sog: 10 },
          },
        ],
      });
    },
  });

  // First request seeds instantly via REST and starts /v0/stream
  const seedRes = await invokeMiddleware(vessels, {
    url: '/?lat=-25&lon=134&radius_km=3500',
  });
  assert.equal(seedRes.statusCode, 200);
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(wsConnections.length, 1);
  assert.equal(wsConnections[0].url, 'wss://ais.openwaters.io/v0/stream');
  assert.equal(
    wsConnections[0].options?.headers?.['User-Agent'],
    OPENWATERS_USER_AGENT,
  );
  assert.equal(wsConnections[0].sent[0].APIKey, 'ak1_stream_test_key');
  assert.deepEqual(wsConnections[0].sent[0].BoundingBoxes, [
    [
      [-44, 129],
      [-26, 147],
    ],
  ]);

  // Next poll merges the live /v0/stream vessel alongside the REST snapshot
  clock += 2_000;
  const mergedRes = await invokeMiddleware(vessels, {
    url: '/?lat=-25&lon=134&radius_km=3500',
  });
  const mergedBody = JSON.parse(mergedRes.body);
  assert.ok(mergedBody.rows.some((r) => r.mmsi === '503123456'));
  assert.ok(mergedBody.rows.some((r) => r.mmsi === '503777888'));
});

test('Step 1C OPENAQ: viewport-priority scoping around camera center & 300s memory + Upstash Redis cache', async () => {
  const {
    OPENAQ_CACHE_TTL_MS,
    OPENAQ_PRIORITY_MAX_SPAN_LAT,
    OPENAQ_PRIORITY_MAX_SPAN_LON,
    createOpenAqBridgeMiddleware,
    scopeOpenAqViewport,
  } = await import('./openAqBridge.mjs');

  assert.equal(OPENAQ_CACHE_TTL_MS, 300_000);

  // Oversized Oceania/global viewport is clamped around Adelaide crosshair first
  const wide = scopeOpenAqViewport([90, -55, 175, 10, 138.6, -34.93]);
  assert.equal(wide.scoped, true);
  assert.ok(wide.view[2] - wide.view[0] <= OPENAQ_PRIORITY_MAX_SPAN_LON + 0.01);
  assert.ok(wide.view[3] - wide.view[1] <= OPENAQ_PRIORITY_MAX_SPAN_LAT + 0.01);
  assert.equal(wide.view[4], 138.6);
  assert.equal(wide.view[5], -34.93);

  // Narrow regional viewport passes through untouched
  const narrow = scopeOpenAqViewport([137, -36, 140, -33, 138.6, -34.93]);
  assert.equal(narrow.scoped, false);
  assert.deepEqual(narrow.view, [137, -36, 140, -33, 138.6, -34.93]);

  let clock = 1_797_167_000_000;
  const acqCalls = [];
  const redisStore = new Map();
  const upstashFetch = async (url, init = {}) => {
    const href = String(url);
    if (href.startsWith('https://upstash.example.test/get/')) {
      const k = decodeURIComponent(href.split('/get/')[1]);
      return Response.json({ result: redisStore.get(k) ?? null });
    }
    if (href === 'https://upstash.example.test') {
      const [, k, val, exFlag, ttl] = JSON.parse(init.body);
      assert.equal(exFlag, 'EX');
      assert.equal(ttl, '300');
      redisStore.set(k, val);
      return Response.json({ result: 'OK' });
    }
    throw new Error(`Unexpected URL ${href}`);
  };
  const upstashEnv = {
    UPSTASH_REDIS_REST_URL: 'https://upstash.example.test',
    UPSTASH_REDIS_REST_TOKEN: 'upstash_openaq_token',
  };
  const upstash = createUpstashCache({ env: () => upstashEnv, fetchImpl: upstashFetch });

  const fakeAcquisition = {
    async getSnapshot(args) {
      acqCalls.push(args);
      return {
        stations: [{ id: 1, name: 'Adelaide CBD', lat: -34.93, lon: 138.6, aqi: 24 }],
        updatedAt: clock,
      };
    },
  };

  const bridge = createOpenAqBridgeMiddleware({
    env: () => upstashEnv,
    now: () => clock,
    upstashCache: upstash,
    acquisition: fakeAcquisition,
  });

  const sameSiteHeaders = {
    origin: 'http://localhost:4173',
    'sec-fetch-site': 'same-origin',
  };

  // 1. Wide-angle Oceania request is scoped around Adelaide & cached for 300s
  const missRes = await invokeMiddleware(bridge, {
    url: '/?view=90,-55,175,10,138.6,-34.93&mode=aqi',
    headers: sameSiteHeaders,
  });
  assert.equal(missRes.statusCode, 200);
  assert.equal(missRes.headers['x-feed-cache'], 'MISS');
  assert.equal(missRes.headers['x-openaq-scope'], 'viewport-priority');
  assert.equal(acqCalls.length, 1);
  assert.ok(acqCalls[0].view[2] - acqCalls[0].view[0] <= 16.01);

  // 2. Subsequent request within 300s hits memory cache cleanly
  clock += 120_000;
  const hitRes = await invokeMiddleware(bridge, {
    url: '/?view=90,-55,175,10,138.6,-34.93&mode=aqi',
    headers: sameSiteHeaders,
  });
  assert.equal(hitRes.statusCode, 200);
  assert.equal(hitRes.headers['x-feed-cache'], 'HIT');
  assert.equal(acqCalls.length, 1);

  // 3. Cold instance hits 300s Upstash Redis cache without invoking OpenAQ upstream
  await new Promise((r) => setTimeout(r, 10));
  const coldBridge = createOpenAqBridgeMiddleware({
    env: () => upstashEnv,
    now: () => clock,
    upstashCache: upstash,
    acquisition: fakeAcquisition,
  });
  const redisRes = await invokeMiddleware(coldBridge, {
    url: '/?view=90,-55,175,10,138.6,-34.93&mode=aqi',
    headers: sameSiteHeaders,
  });
  assert.equal(redisRes.statusCode, 200);
  assert.equal(redisRes.headers['x-feed-cache'], 'UPSTASH-HIT');
  assert.equal(acqCalls.length, 1);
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
