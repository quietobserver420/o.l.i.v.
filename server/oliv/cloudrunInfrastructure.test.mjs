import assert from 'node:assert/strict';
import { once } from 'node:events';
import {
  copyFileSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { request as httpRequest } from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import {
  cloudRunOptionsFromEnv,
  isAllowedHost,
  resolveAllowedHosts,
} from '../../build/allowedHosts.js';
import {
  admitSameSiteRequest,
  CLOUD_RUN_AUTH_SYMBOL,
  isCloudRunHost,
  isCloudRunProxyEnabled,
} from '../../src/localRequestGate.mjs';
import { isGeminiRequestOriginAllowed } from '../providers/gemini/request.js';
import {
  buildSessionSetCookieHeader,
  createSessionToken,
  isPublicPwaBrandPath,
  OLIV_CLOUD_AUTH_VERIFIED,
  OLIV_SESSION_COOKIE_NAME,
  OLIV_SESSION_MAX_AGE_SECONDS,
  verifyPasscodeTimingSafe,
  verifySessionToken,
  verifyUpgradeRequestAuth,
} from './cloudAuthGate.mjs';
import { ensurePinokioSharingBoundary } from '../../scripts/pinokio-environment.mjs';
import { createCloudRunServer, resolveListenPort } from './cloudrunServer.mjs';
import { createGeminiHudSummaryHandler } from './geminiHudSummary.mjs';
import {
  sanitizeGeminiApiKey,
  sanitizeRuntimeEnvKeys,
} from './runtimeKeyBridge.mjs';
import {
  OLIV_SW_PATH,
  OLIV_SW_PATHS,
  OLIV_SW_SOURCE,
} from './serviceWorker.mjs';

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url));

function sendRawHttp({
  port,
  method = 'GET',
  reqPath = '/',
  headers = {},
  body = '',
}) {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        hostname: '127.0.0.1',
        port,
        method,
        path: reqPath,
        headers,
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.once('end', () => {
          const rawBuffer = Buffer.concat(chunks);
          const encoding = String(res.headers['content-encoding'] || '');
          const decoded =
            encoding === 'gzip'
              ? gunzipSync(rawBuffer).toString('utf8')
              : rawBuffer.toString('utf8');
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: decoded,
            rawBuffer,
          });
        });
        res.once('error', reject);
      },
    );
    req.once('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

function makeTempDist(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'oliv-cloudrun-dist-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(path.join(dir, 'assets'), { recursive: true });
  mkdirSync(path.join(dir, 'oliv', 'brand'), { recursive: true });
  copyFileSync(
    path.join(REPO_ROOT, 'public', 'oliv', 'manifest.webmanifest'),
    path.join(dir, 'oliv', 'manifest.webmanifest'),
  );
  for (const name of [
    'crest-hero-v33.png',
    'icon-192-v33.png',
    'icon-512-v33.png',
    'apple-touch-icon-v33.png',
    'oliv-crest-hud.svg',
    'favicon-v33.svg',
  ]) {
    copyFileSync(
      path.join(REPO_ROOT, 'public', 'oliv', 'brand', name),
      path.join(dir, 'oliv', 'brand', name),
    );
  }
  writeFileSync(
    path.join(dir, 'index.html'),
    `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content" /><link rel="manifest" href="/manifest.webmanifest" /><link rel="icon" type="image/svg+xml" href="/oliv/brand/favicon-v33.svg" /><link rel="apple-touch-icon" sizes="180x180" href="/oliv/brand/apple-touch-icon-v33.png" /><meta name="theme-color" content="#080C14" /><title>O.L.I.V. — Omni Live Intelligence View</title></head><body><h2>O.L.I.V. <span class="title-accent">OMNI</span></h2>${' '.repeat(1200)}</body></html>`,
    'utf8',
  );
  writeFileSync(
    path.join(dir, 'assets', 'app-abc12345.js'),
    `console.log("O.L.I.V. OMNI"); // ${'x'.repeat(1400)}\n`,
    'utf8',
  );
  return dir;
}

test('cloudAuthGate timing-safe passcode check and HMAC-signed 90-day session cookie', () => {
  const secret = 'sovereign-mallala-key-2026!';
  assert.equal(verifyPasscodeTimingSafe(secret, secret), true);
  assert.equal(verifyPasscodeTimingSafe('wrong', secret), false);
  assert.equal(verifyPasscodeTimingSafe(`${secret}x`, secret), false);
  assert.equal(verifyPasscodeTimingSafe('', secret), false);
  assert.equal(verifyPasscodeTimingSafe(secret, ''), false);

  const nowSec = 1_796_000_000;
  const token = createSessionToken(secret, { nowSec });
  assert.equal(verifySessionToken(token, secret, { nowSec }), true);
  assert.equal(
    verifySessionToken(token, secret, {
      nowSec: nowSec + OLIV_SESSION_MAX_AGE_SECONDS - 1,
    }),
    true,
  );
  // Expired after 90 days
  assert.equal(
    verifySessionToken(token, secret, {
      nowSec: nowSec + OLIV_SESSION_MAX_AGE_SECONDS + 1,
    }),
    false,
  );
  // Rotating OLIV_ACCESS_KEY invalidates existing tokens immediately
  assert.equal(verifySessionToken(token, 'rotated-key', { nowSec }), false);
  // Tampered signature rejected
  const tampered = `${token.slice(0, -2)}00`;
  assert.equal(
    verifySessionToken(tampered === token ? `${token.slice(0, -2)}ff` : tampered, secret, { nowSec }),
    false,
  );

  const setCookie = buildSessionSetCookieHeader(token);
  assert.match(setCookie, new RegExp(`^${OLIV_SESSION_COOKIE_NAME}=`));
  assert.ok(setCookie.includes('Path=/'));
  assert.ok(setCookie.includes('HttpOnly'));
  assert.ok(setCookie.includes('Secure'));
  assert.ok(setCookie.includes('SameSite=Lax'));
  assert.ok(setCookie.includes('Max-Age=7776000'));
});

test('Cloud Run .run.app admission requires verified OLIV_ACCESS_KEY session and stays locked down elsewhere', () => {
  const runHost = 'oliv-sydney-77ab12-ts.a.run.app';
  const accessKey = 'cloudrun-pass-420';
  const cloudEnv = { K_SERVICE: 'oliv-omni', OLIV_ACCESS_KEY: accessKey };

  // 1. Outside Cloud Run / without OLIV_ACCESS_KEY: .run.app is refused
  assert.deepEqual(resolveAllowedHosts('.run.app'), ['localhost', '127.0.0.1']);
  assert.equal(cloudRunOptionsFromEnv({}).cloudRun, false);
  assert.equal(cloudRunOptionsFromEnv({ K_SERVICE: 'oliv-omni' }).cloudRun, false);
  assert.equal(isCloudRunProxyEnabled({}), false);
  assert.equal(isCloudRunProxyEnabled({ K_SERVICE: 'oliv-omni' }), false);

  // 2. With K_SERVICE + OLIV_ACCESS_KEY: allowedHosts admits *.run.app only when cloudRun: true
  assert.equal(cloudRunOptionsFromEnv(cloudEnv).cloudRun, true);
  const runAllowed = resolveAllowedHosts('', cloudRunOptionsFromEnv(cloudEnv));
  assert.equal(isAllowedHost(runHost, runAllowed), true);
  assert.equal(isAllowedHost('run.app.evil.example', runAllowed), false);
  assert.equal(isCloudRunHost(runHost), true);
  assert.equal(isCloudRunHost('run.app'), false);

  // 3. localRequestGate: unverified .run.app request is REFUSED even on Cloud Run
  const proxiedBase = {
    hostHeader: runHost,
    protocol: 'http:',
    origin: `https://${runHost}`,
    secFetchSite: 'same-origin',
    proxyHeaders: {
      'x-forwarded-for': '203.0.113.44',
      'x-forwarded-proto': 'https',
      forwarded: 'for="203.0.113.44";proto=https',
    },
    env: cloudEnv,
  };
  assert.equal(admitSameSiteRequest(proxiedBase).ok, false);

  // Verified session passes same-origin proxy admission
  assert.equal(
    admitSameSiteRequest({ ...proxiedBase, cloudRunSessionVerified: true }).ok,
    true,
  );
  // Non-enumerable Symbol proof on proxyHeaders also passes (used by upstream same-site.js)
  const stampedHeaders = { ...proxiedBase.proxyHeaders };
  Object.defineProperty(stampedHeaders, CLOUD_RUN_AUTH_SYMBOL, {
    value: true,
    enumerable: false,
  });
  assert.equal(
    admitSameSiteRequest({ ...proxiedBase, proxyHeaders: stampedHeaders }).ok,
    true,
  );

  // Cross-origin, cross-site, or disallowed CDN header still REFUSED even with verified session
  assert.equal(
    admitSameSiteRequest({
      ...proxiedBase,
      cloudRunSessionVerified: true,
      origin: 'https://evil.example',
    }).ok,
    false,
  );
  assert.equal(
    admitSameSiteRequest({
      ...proxiedBase,
      cloudRunSessionVerified: true,
      secFetchSite: 'cross-site',
    }).ok,
    false,
  );
  assert.equal(
    admitSameSiteRequest({
      ...proxiedBase,
      cloudRunSessionVerified: true,
      proxyHeaders: {
        ...proxiedBase.proxyHeaders,
        'cf-connecting-ip': '1.2.3.4',
      },
    }).ok,
    false,
  );

  // 4. server/providers/gemini/request.js: admits .run.app with valid HMAC cookie, rejects without
  const validToken = createSessionToken(accessKey);
  const geminiReq = {
    headers: {
      host: runHost,
      origin: `https://${runHost}`,
      'sec-fetch-site': 'same-origin',
      'x-forwarded-for': '203.0.113.44',
      'x-forwarded-proto': 'https',
      forwarded: 'for="203.0.113.44";proto=https',
      cookie: `${OLIV_SESSION_COOKIE_NAME}=${validToken}`,
    },
    socket: { encrypted: false, remoteAddress: '169.254.1.1' },
  };
  assert.equal(isGeminiRequestOriginAllowed(geminiReq, '', '', cloudEnv), true);
  // Missing cookie -> refused
  assert.equal(
    isGeminiRequestOriginAllowed(
      { ...geminiReq, headers: { ...geminiReq.headers, cookie: '' } },
      '',
      '',
      cloudEnv,
    ),
    false,
  );
  // Wrong/forged cookie -> refused
  assert.equal(
    isGeminiRequestOriginAllowed(
      {
        ...geminiReq,
        headers: {
          ...geminiReq.headers,
          cookie: `${OLIV_SESSION_COOKIE_NAME}=v1.9999999999.aaaaaaaaaaaaaaaa.bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb`,
        },
      },
      '',
      '',
      cloudEnv,
    ),
    false,
  );
  // Outside Cloud Run env -> refused even with cookie
  assert.equal(isGeminiRequestOriginAllowed(geminiReq, '', '', {}), false);
});

test('cloudrunServer.mjs enforces fail-closed 503 when K_SERVICE is set without OLIV_ACCESS_KEY', async (t) => {
  const distDir = makeTempDist(t);
  const server = createCloudRunServer({
    distDir,
    env: () => ({ K_SERVICE: 'oliv-sydney' }),
    includeProviders: false,
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const { port } = server.address();

  // /healthz still returns 200 OK unauthenticated
  const health = await sendRawHttp({ port, reqPath: '/healthz' });
  assert.equal(health.status, 200);
  const healthBody = JSON.parse(health.body);
  assert.equal(healthBody.ok, true);
  assert.equal(healthBody.authConfigured, false);

  // /api/* fails closed with 503 JSON
  const api = await sendRawHttp({ port, reqPath: '/api/oliv/capabilities' });
  assert.equal(api.status, 503);
  assert.match(JSON.parse(api.body).error, /OLIV_ACCESS_KEY/);

  // Browser request gets 503 setup notice page
  const page = await sendRawHttp({ port, reqPath: '/' });
  assert.equal(page.status, 503);
  assert.match(page.body, /O\.L\.I\.V\./);
  assert.match(page.body, /OLIV_ACCESS_KEY/);
});

test('cloudrunServer.mjs full Cloud Run auth flow: healthz 200, unauth /api 401, login Set-Cookie, authed dist + /api admission', async (t) => {
  const distDir = makeTempDist(t);
  const accessKey = 'mallala-omni-passcode-99';
  const geminiKey = 'fake-gemini-key-do-not-leak';
  const runHost = 'oliv-prod-australia-southeast1.a.run.app';
  const runtimeEnv = {
    K_SERVICE: 'oliv-prod',
    OLIV_ACCESS_KEY: accessKey,
    GEMINI_API_KEY: geminiKey,
  };

  // Mirror process.env so upstream unmodified same-site.js / localRequestGate sees Cloud Run env
  const saved = {
    K_SERVICE: process.env.K_SERVICE,
    OLIV_ACCESS_KEY: process.env.OLIV_ACCESS_KEY,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
  };
  process.env.K_SERVICE = runtimeEnv.K_SERVICE;
  process.env.OLIV_ACCESS_KEY = runtimeEnv.OLIV_ACCESS_KEY;
  process.env.GEMINI_API_KEY = runtimeEnv.GEMINI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  t.after(() => {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  const nominatimStorageDir = mkdtempSync(
    path.join(os.tmpdir(), 'oliv-cloudrun-nom-'),
  );
  t.after(() => rmSync(nominatimStorageDir, { recursive: true, force: true }));

  const server = createCloudRunServer({
    distDir,
    env: () => runtimeEnv,
    nominatimStorageDir,
    layerCountWarmup: false,
    includeProviders: true,
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const { port } = server.address();

  // 1. Unauthenticated /healthz -> 200 OK JSON
  const health = await sendRawHttp({ port, reqPath: '/healthz' });
  assert.equal(health.status, 200);
  assert.equal(JSON.parse(health.body).ok, true);
  assert.equal(JSON.parse(health.body).authConfigured, true);

  // 2. Unauthenticated /api/* -> immediate 401 Unauthorized JSON
  for (const apiPath of [
    '/api/oliv/capabilities',
    '/api/gemini/chat',
    '/api/flights',
    '/api/does-not-exist',
  ]) {
    const res = await sendRawHttp({
      port,
      reqPath: apiPath,
      headers: { host: runHost },
    });
    assert.equal(res.status, 401, apiPath);
    assert.equal(JSON.parse(res.body).error, 'Unauthorized');
  }

  // 3. Unauthenticated browser request -> 401 dark O.L.I.V. OMNI passcode gate
  const loginPage = await sendRawHttp({
    port,
    reqPath: '/',
    headers: { host: runHost, accept: 'text/html' },
  });
  assert.equal(loginPage.status, 401);
  assert.match(loginPage.body, /O\.L\.I\.V\./);
  assert.match(loginPage.body, /OMNI/);
  assert.match(loginPage.body, /action="\/oliv-auth"/);

  // 4. Wrong passcode -> 401, no Set-Cookie
  const badLogin = await sendRawHttp({
    port,
    method: 'POST',
    reqPath: '/oliv-auth',
    headers: {
      host: runHost,
      'content-type': 'application/x-www-form-urlencoded',
      'sec-fetch-site': 'same-origin',
    },
    body: 'passcode=wrong-key',
  });
  assert.equal(badLogin.status, 401);
  assert.equal(badLogin.headers['set-cookie'], undefined);

  // 5. Valid passcode -> 303 redirect + 90-day HttpOnly Secure SameSite=Lax cookie
  const goodLogin = await sendRawHttp({
    port,
    method: 'POST',
    reqPath: '/oliv-auth',
    headers: {
      host: runHost,
      'content-type': 'application/x-www-form-urlencoded',
      'sec-fetch-site': 'same-origin',
    },
    body: `passcode=${encodeURIComponent(accessKey)}`,
  });
  assert.equal(goodLogin.status, 303);
  assert.equal(goodLogin.headers.location, '/');
  const setCookieHeader = Array.isArray(goodLogin.headers['set-cookie'])
    ? goodLogin.headers['set-cookie'][0]
    : goodLogin.headers['set-cookie'];
  assert.ok(setCookieHeader, 'Set-Cookie returned on login');
  assert.ok(setCookieHeader.includes('HttpOnly'));
  assert.ok(setCookieHeader.includes('Secure'));
  assert.ok(setCookieHeader.includes('SameSite=Lax'));
  assert.ok(setCookieHeader.includes('Max-Age=7776000'));
  const cookiePair = setCookieHeader.split(';', 1)[0];

  const cloudRunHeaders = {
    host: runHost,
    origin: `https://${runHost}`,
    'sec-fetch-site': 'same-origin',
    'x-forwarded-for': '203.0.113.18',
    'x-forwarded-proto': 'https',
    forwarded: 'for="203.0.113.18";proto=https',
    cookie: cookiePair,
  };

  // 6. Authenticated dist/index.html served compressed with security headers & Gemini default meta
  const indexRes = await sendRawHttp({
    port,
    reqPath: '/',
    headers: { ...cloudRunHeaders, 'accept-encoding': 'gzip' },
  });
  assert.equal(indexRes.status, 200);
  assert.equal(indexRes.headers['content-encoding'], 'gzip');
  assert.equal(indexRes.headers['x-frame-options'], 'DENY');
  assert.ok(indexRes.headers['content-security-policy'].includes("default-src 'self'"));
  assert.match(indexRes.body, /O\.L\.I\.V\./);
  assert.match(indexRes.body, /name="oliv-default-provider" content="gemini"/);

  // 7. Authenticated hashed static asset gets immutable caching & proper MIME
  const assetRes = await sendRawHttp({
    port,
    reqPath: '/assets/app-abc12345.js',
    headers: cloudRunHeaders,
  });
  assert.equal(assetRes.status, 200);
  assert.match(assetRes.headers['content-type'], /application\/javascript/);
  assert.match(assetRes.headers['cache-control'], /immutable/);

  // 8. Authenticated manifest returns rebranded O.L.I.V. manifest
  const manifestRes = await sendRawHttp({
    port,
    reqPath: '/oliv-manifest.webmanifest',
    headers: cloudRunHeaders,
  });
  assert.equal(manifestRes.status, 200);
  assert.equal(JSON.parse(manifestRes.body).short_name, 'O.L.I.V.');

  // 9. Authenticated /api/oliv/capabilities passes same-site + Cloud Run proxy gate
  const capsRes = await sendRawHttp({
    port,
    reqPath: '/api/oliv/capabilities',
    headers: cloudRunHeaders,
  });
  assert.equal(capsRes.status, 200);
  assert.equal(capsRes.body.includes(geminiKey), false);
  assert.equal(capsRes.body.includes(accessKey), false);
  assert.equal(JSON.parse(capsRes.body).defaultProvider, 'gemini');

  // 10. Upstream preview API routes mounted (e.g. /api/overpass/status, /api/gemini/hud-summary/status, /api/does-not-exist)
  const overpassStatus = await sendRawHttp({
    port,
    reqPath: '/api/overpass/status',
    headers: cloudRunHeaders,
  });
  assert.equal(overpassStatus.status, 200);

  const hudStatus = await sendRawHttp({
    port,
    reqPath: '/api/gemini/hud-summary/status',
    headers: cloudRunHeaders,
  });
  assert.equal(hudStatus.status, 200);
  assert.equal(JSON.parse(hudStatus.body).configured, true);

  // Unknown API route returns 404 JSON
  const unknownApi = await sendRawHttp({
    port,
    reqPath: '/api/does-not-exist',
    headers: cloudRunHeaders,
  });
  assert.equal(unknownApi.status, 404);
  assert.deepEqual(JSON.parse(unknownApi.body), { error: 'Unknown API route' });

  // Cloud Run /api/setup/status returns read-only external key status; POST /api/setup/keys is refused
  const setupRoute = await sendRawHttp({
    port,
    reqPath: '/api/setup/status',
    headers: cloudRunHeaders,
  });
  assert.equal(setupRoute.status, 200);
  const setupJson = JSON.parse(setupRoute.body);
  assert.equal(setupJson.readOnly, true);
  assert.equal(setupJson.cloudRun, true);
  assert.equal(setupJson.store, 'cloudrun-env');
  assert.ok(setupJson.keys.every((k) => k.managed === 'external'));
  assert.equal(
    setupJson.keys.find((k) => k.id === 'aisstream')?.set,
    true,
    'Open Waters keyless vessels unlocks Live Vessels row',
  );
  const setupWriteRefused = await sendRawHttp({
    port,
    method: 'POST',
    reqPath: '/api/setup/keys',
    headers: { ...cloudRunHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({ GEMINI_API_KEY: 'cannot-write' }),
  });
  assert.equal(setupWriteRefused.status, 403);
  assert.equal(JSON.parse(setupWriteRefused.body).code, 'cloudrun-readonly');

  // Foreign Host even with valid cookie is rejected with 403
  const evilHost = await sendRawHttp({
    port,
    reqPath: '/api/oliv/capabilities',
    headers: { ...cloudRunHeaders, host: 'evil.example' },
  });
  assert.equal(evilHost.status, 403);

  // Path traversal blocked
  const traversal = await sendRawHttp({
    port,
    reqPath: '/..%2fpackage.json',
    headers: cloudRunHeaders,
  });
  assert.ok([400, 404].includes(traversal.status));
});

test('Pinokio sharing boundary does not throw ENOENT when /app/pinokio directory does not exist', () => {
  const missingPath = path.join(
    os.tmpdir(),
    `oliv-nonexistent-pinokio-${Date.now()}`,
    'pinokio',
    'ENVIRONMENT',
  );
  const result = ensurePinokioSharingBoundary(missingPath);
  assert.equal(result.PINOKIO_SHARE_CLOUDFLARE, 'false');
  assert.equal(result.PINOKIO_SHARE_LOCAL, 'false');
});

test('Cloud Run stateless HMAC session survives scale-to-zero restart, OLIV_REQUIRE_AUTH=1 fails closed, and AQ. GEMINI_API_KEY never leaks', async (t) => {
  assert.equal(resolveListenPort(undefined), 8080);
  assert.equal(resolveListenPort(''), 8080);
  assert.equal(resolveListenPort('invalid'), 8080);
  assert.equal(resolveListenPort('8080'), 8080);
  assert.equal(resolveListenPort('9090'), 9090);

  const distDir = makeTempDist(t);

  // 1. OLIV_REQUIRE_AUTH=1 without OLIV_ACCESS_KEY (even without K_SERVICE) fails closed with 503
  {
    const lockedSrv = createCloudRunServer({
      distDir,
      env: () => ({ OLIV_REQUIRE_AUTH: '1' }),
      includeProviders: false,
    });
    lockedSrv.listen(0, '127.0.0.1');
    await once(lockedSrv, 'listening');
    const port = lockedSrv.address().port;
    const res = await sendRawHttp({ port, reqPath: '/api/oliv/capabilities' });
    assert.equal(res.status, 503);
    await new Promise((r) => lockedSrv.close(r));
  }

  // 2. Stateless HMAC session issued on Instance A survives full shutdown and cold boot on Instance B
  const accessKey = 'stateless-scale-to-zero-key';
  const aqGeminiKey = 'AQ.Ab8RN6DummyServerOnlyGeminiKeyValue999';
  const envA = {
    OLIV_REQUIRE_AUTH: '1',
    OLIV_ACCESS_KEY: accessKey,
    GEMINI_API_KEY: aqGeminiKey,
  };

  const serverA = createCloudRunServer({
    distDir,
    env: () => envA,
    includeProviders: false,
  });
  serverA.listen(0, '127.0.0.1');
  await once(serverA, 'listening');
  const portA = serverA.address().port;

  const login = await sendRawHttp({
    port: portA,
    method: 'POST',
    reqPath: '/oliv-auth',
    headers: {
      'content-type': 'application/json',
      'sec-fetch-site': 'same-origin',
    },
    body: JSON.stringify({ passcode: accessKey }),
  });
  assert.equal(login.status, 200);
  const rawSetCookie = Array.isArray(login.headers['set-cookie'])
    ? login.headers['set-cookie'][0]
    : login.headers['set-cookie'];
  const cookiePair = rawSetCookie.split(';', 1)[0];

  // Simulate Cloud Run scaling down to 0 instances
  await new Promise((r) => serverA.close(r));

  // Simulate brand-new cold instance B booting with same OLIV_ACCESS_KEY + AQ. GEMINI_API_KEY
  const serverB = createCloudRunServer({
    distDir,
    env: () => ({ ...envA }),
    includeProviders: false,
  });
  serverB.listen(0, '127.0.0.1');
  await once(serverB, 'listening');
  t.after(() => new Promise((r) => serverB.close(r)));
  const portB = serverB.address().port;

  const pageB = await sendRawHttp({
    port: portB,
    reqPath: '/',
    headers: { cookie: cookiePair },
  });
  assert.equal(pageB.status, 200);
  assert.equal(pageB.body.includes(aqGeminiKey), false);
  assert.equal(pageB.body.includes(accessKey), false);
  assert.match(pageB.body, /name="oliv-default-provider" content="gemini"/);

  const capsB = await sendRawHttp({
    port: portB,
    reqPath: '/api/oliv/capabilities',
    headers: { cookie: cookiePair },
  });
  assert.equal(capsB.status, 200);
  assert.equal(capsB.body.includes(aqGeminiKey), false);
  assert.equal(capsB.body.includes(accessKey), false);
  assert.deepEqual(JSON.parse(capsB.body).providers, {
    gemini: true,
    openai: false,
  });
});

test('Step 1D PWA manifest, /oliv/brand/* icons, /sw.js whitelist, Phoenix Auth Gate, and strict secret isolation behind cloudAuthGate.mjs', async (t) => {
  // 0. Unit checks on strict public brand/PWA path allowlist
  for (const allowed of [
    '/manifest.webmanifest',
    '/oliv/manifest.webmanifest',
    '/oliv-manifest.webmanifest',
    '/sw.js',
    '/oliv/sw.js',
    '/oliv/brand/crest-hero-v33.png',
    '/oliv/brand/icon-192-v33.png',
    '/oliv/brand/icon-512-v33.png',
    '/oliv/brand/apple-touch-icon-v33.png',
    '/oliv/brand/oliv-crest-hud.svg',
    '/oliv/brand/favicon-v33.svg',
  ]) {
    assert.equal(
      isPublicPwaBrandPath(allowed),
      true,
      `${allowed} must be whitelisted for WebAPK/Auth Gate`,
    );
  }
  for (const blocked of [
    '/',
    '/index.html',
    '/assets/app-abc12345.js',
    '/api/oliv/runtime-config',
    '/api/flights',
    '/oliv/brand/../index.html',
    '/oliv/brand/%2e%2e/index.html',
    '/oliv/brand/shell.js',
    '/oliv/brand/sub/icon.png',
    '/oliv/brand/..\\index.html',
  ]) {
    assert.equal(
      isPublicPwaBrandPath(blocked),
      false,
      `${blocked} must NEVER bypass passcode gate`,
    );
  }

  const distDir = makeTempDist(t);
  const accessKey = 'pwa-auth-gate-test-key';
  const runHost = 'oliv-pwa-test-ts.a.run.app';
  const runtimeEnv = {
    K_SERVICE: 'oliv-pwa',
    OLIV_ACCESS_KEY: accessKey,
  };

  const server = createCloudRunServer({
    distDir,
    env: () => runtimeEnv,
    includeProviders: false,
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((r) => server.close(r)));
  const { port } = server.address();

  // 1. Whitelisted public WebAPK manifest, /sw.js, and /oliv/brand/* assets
  //    return 200 OK unauthenticated on .run.app (never 401 during Android WebAPK minting)
  const manifestUnauth = await sendRawHttp({
    port,
    reqPath: '/manifest.webmanifest',
    headers: { host: runHost },
  });
  assert.equal(manifestUnauth.status, 200);
  assert.match(
    manifestUnauth.headers['content-type'],
    /application\/manifest\+json/,
  );
  const manifest = JSON.parse(manifestUnauth.body);
  assert.equal(manifest.id, '/');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.background_color, '#080C14');
  assert.equal(manifest.theme_color, '#080C14');
  assert.equal(manifest.icons.length, 2);
  assert.deepEqual(
    manifest.icons.map((i) => ({
      src: i.src,
      sizes: i.sizes,
      type: i.type,
      purpose: i.purpose,
    })),
    [
      {
        src: '/oliv/brand/icon-192-v33.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/oliv/brand/icon-512-v33.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
    ],
  );
  assert.equal(
    manifest.icons.some(
      (i) => /maskable/i.test(i.purpose || '') || /svg/i.test(i.type || ''),
    ),
    false,
    'Manifest omits maskable/SVG entries for clean Chrome WebAPK updates',
  );

  for (const pngPath of [
    '/oliv/brand/crest-hero-v33.png',
    '/oliv/brand/icon-192-v33.png',
    '/oliv/brand/icon-512-v33.png',
    '/oliv/brand/apple-touch-icon-v33.png',
  ]) {
    const iconRes = await sendRawHttp({
      port,
      reqPath: pngPath,
      headers: { host: runHost },
    });
    assert.equal(iconRes.status, 200, pngPath);
    assert.equal(iconRes.headers['content-type'], 'image/png', pngPath);
    assert.equal(iconRes.rawBuffer[0], 0x89, `${pngPath} PNG magic byte 0`);
    assert.equal(iconRes.rawBuffer[1], 0x50, `${pngPath} PNG magic byte 1`);
    assert.equal(iconRes.rawBuffer[2], 0x4e, `${pngPath} PNG magic byte 2`);
    assert.equal(iconRes.rawBuffer[3], 0x47, `${pngPath} PNG magic byte 3`);
  }

  for (const svgPath of [
    '/oliv/brand/oliv-crest-hud.svg',
    '/oliv/brand/favicon-v33.svg',
  ]) {
    const svgRes = await sendRawHttp({
      port,
      reqPath: svgPath,
      headers: { host: runHost },
    });
    assert.equal(svgRes.status, 200, svgPath);
    assert.match(svgRes.headers['content-type'], /image\/svg\+xml/);
    assert.ok(svgRes.body.includes('<svg'), svgPath);
  }

  for (const swPath of OLIV_SW_PATHS) {
    const swRes = await sendRawHttp({
      port,
      reqPath: swPath,
      headers: { host: runHost },
    });
    assert.equal(swRes.status, 200, swPath);
    assert.match(swRes.headers['content-type'], /application\/javascript/);
    assert.equal(swRes.headers['service-worker-allowed'], '/');
    assert.match(swRes.headers['cache-control'], /no-store/);
    assert.equal(swRes.body, OLIV_SW_SOURCE);
    assert.equal(swRes.body.includes('caches.open'), false);
    assert.equal(swRes.body.includes('.put('), false);
    assert.ok(swRes.body.includes('event.respondWith(fetch(request))'));
  }
  assert.equal(OLIV_SW_PATH, '/sw.js');

  // 2. App HTML, compiled JS assets, APIs, runtime-config, and traversal attempts
  //    remain strictly fail-closed with 401 without session
  for (const gatedPath of [
    '/assets/app-abc12345.js',
    '/api/oliv/runtime-config',
    '/api/flights',
    '/oliv/brand/../index.html',
    '/oliv/brand/%2e%2e/index.html',
  ]) {
    const res = await sendRawHttp({
      port,
      reqPath: gatedPath,
      headers: { host: runHost },
    });
    assert.equal(res.status, 401, `${gatedPath} must stay passcode-gated`);
    assert.match(res.headers['cache-control'] || '', /no-store/);
  }

  // 3. Foreign hosts are still blocked with 403 even on whitelisted PWA/brand paths
  for (const publicPath of [
    '/manifest.webmanifest',
    '/oliv/brand/icon-192-v33.png',
    '/sw.js',
  ]) {
    const foreignRes = await sendRawHttp({
      port,
      reqPath: publicPath,
      headers: { host: 'evil.example' },
    });
    assert.equal(
      foreignRes.status,
      403,
      `Foreign host must be rejected on ${publicPath}`,
    );
  }

  // 4. Unauthenticated browser request renders Step 1D animated Phoenix Passcode Gate
  const loginPage = await sendRawHttp({
    port,
    reqPath: '/',
    headers: { host: runHost, accept: 'text/html' },
  });
  assert.equal(loginPage.status, 401);
  assert.ok(loginPage.body.includes('/oliv/brand/crest-hero-v33.png'));
  assert.ok(loginPage.body.includes('4D SPATIAL &amp; TEMPORAL INTELLIGENCE'));
  assert.ok(loginPage.body.includes('crest-outer-ring'));
  assert.ok(loginPage.body.includes('crest-inner-ring'));
  assert.ok(loginPage.body.includes('#080C14'));
  assert.ok(loginPage.body.includes('#00E5FF'));
  assert.ok(loginPage.body.includes('#D4AF37'));
  assert.match(
    loginPage.headers['content-security-policy'] || '',
    /default-src 'none'/,
  );
  assert.match(
    loginPage.headers['content-security-policy'] || '',
    /img-src 'self' data:/,
  );
  assert.match(
    loginPage.headers['content-security-policy'] || '',
    /manifest-src 'self'/,
  );

  // 5. Establish authenticated session via POST /oliv-auth
  const login = await sendRawHttp({
    port,
    method: 'POST',
    reqPath: '/oliv-auth',
    headers: {
      host: runHost,
      'content-type': 'application/json',
      'sec-fetch-site': 'same-origin',
    },
    body: JSON.stringify({ passcode: accessKey }),
  });
  assert.equal(login.status, 200);
  const rawSetCookie = Array.isArray(login.headers['set-cookie'])
    ? login.headers['set-cookie'][0]
    : login.headers['set-cookie'];
  const cookiePair = rawSetCookie.split(';', 1)[0];
  const authedHeaders = {
    host: runHost,
    origin: `https://${runHost}`,
    'sec-fetch-site': 'same-origin',
    'x-forwarded-for': '203.0.113.21',
    'x-forwarded-proto': 'https',
    forwarded: 'for="203.0.113.21";proto=https',
    cookie: cookiePair,
  };

  // 6. Authenticated index.html contains fixed /manifest.webmanifest, v3.3 icons & mobile viewport
  const htmlRes = await sendRawHttp({
    port,
    reqPath: '/',
    headers: authedHeaders,
  });
  assert.equal(htmlRes.status, 200);
  assert.ok(htmlRes.body.includes('<link rel="manifest" href="/manifest.webmanifest"'));
  assert.ok(htmlRes.body.includes('interactive-widget=resizes-content'));
  assert.ok(htmlRes.body.includes('/oliv/brand/apple-touch-icon-v33.png'));
  assert.ok(htmlRes.body.includes('/oliv/brand/favicon-v33.svg'));
  assert.ok(htmlRes.body.includes('#080C14'));

  // Confirm public/oliv/manifest.webmanifest matches served manifest
  const diskManifest = JSON.parse(
    readFileSync(
      path.join(REPO_ROOT, 'public', 'oliv', 'manifest.webmanifest'),
      'utf8',
    ),
  );
  assert.deepEqual(manifest, diskManifest);
});

function sendRawUpgrade({ port, reqPath = '/ws', headers = {} }) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1');
    const chunks = [];
    socket.on('connect', () => {
      const headerLines = Object.entries({
        Host: `127.0.0.1:${port}`,
        Upgrade: 'websocket',
        Connection: 'Upgrade',
        'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==',
        'Sec-WebSocket-Version': '13',
        ...headers,
      })
        .map(([k, v]) => `${k}: ${v}`)
        .join('\r\n');
      socket.write(`GET ${reqPath} HTTP/1.1\r\n${headerLines}\r\n\r\n`);
    });
    socket.on('data', (chunk) => chunks.push(chunk));
    socket.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    socket.on('close', () => resolve(Buffer.concat(chunks).toString('utf8')));
    socket.on('error', reject);
  });
}

test('Cloud Run WebSocket HTTP Upgrade gate enforces 90-day HttpOnly HMAC session cookie before downstream upgrade listeners', async (t) => {
  const distDir = makeTempDist(t);
  const accessKey = 'ws-upgrade-auth-key-2026';
  const runHost = 'oliv-ws-test-ts.a.run.app';
  let currentEnv = {
    K_SERVICE: 'oliv-ws',
    OLIV_ACCESS_KEY: accessKey,
  };

  // Pure unit verdict check
  assert.equal(
    verifyUpgradeRequestAuth(
      { headers: { host: runHost } },
      { env: () => ({ K_SERVICE: 'oliv-ws' }) },
    ).status,
    503,
  );
  assert.equal(
    verifyUpgradeRequestAuth(
      { headers: { host: runHost } },
      { env: () => currentEnv },
    ).status,
    401,
  );

  const server = createCloudRunServer({
    distDir,
    env: () => currentEnv,
    includeProviders: false,
  });

  const admittedUpgrades = [];
  server.on('upgrade', (req, socket) => {
    admittedUpgrades.push({
      url: req.url,
      verified: Boolean(req[OLIV_CLOUD_AUTH_VERIFIED]),
    });
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n',
    );
    socket.end();
  });

  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((r) => server.close(r)));
  const { port } = server.address();

  // 1. Unauthenticated WebSocket upgrade is rejected with 401 and never reaches downstream listener
  const unauthResp = await sendRawUpgrade({
    port,
    reqPath: '/api/live-voice',
    headers: { Host: runHost },
  });
  assert.match(unauthResp, /^HTTP\/1\.1 401 Unauthorized/);
  assert.equal(admittedUpgrades.length, 0);

  // 2. Missing OLIV_ACCESS_KEY on Cloud Run fails closed with 503
  currentEnv = { K_SERVICE: 'oliv-ws' };
  const lockedResp = await sendRawUpgrade({
    port,
    reqPath: '/api/live-voice',
    headers: { Host: runHost },
  });
  assert.match(lockedResp, /^HTTP\/1\.1 503 Service Unavailable/);
  assert.equal(admittedUpgrades.length, 0);

  // 3. Valid 90-day HMAC cookie on foreign Host is rejected with 403
  currentEnv = { K_SERVICE: 'oliv-ws', OLIV_ACCESS_KEY: accessKey };
  const token = createSessionToken(accessKey);
  const evilResp = await sendRawUpgrade({
    port,
    reqPath: '/api/live-voice',
    headers: {
      Host: 'evil.example',
      Cookie: `${OLIV_SESSION_COOKIE_NAME}=${token}`,
    },
  });
  assert.match(evilResp, /^HTTP\/1\.1 403 Forbidden/);
  assert.equal(admittedUpgrades.length, 0);

  // 4. Valid 90-day HMAC cookie on .run.app is admitted and stamped with OLIV_CLOUD_AUTH_VERIFIED
  const okResp = await sendRawUpgrade({
    port,
    reqPath: '/api/live-voice',
    headers: {
      Host: runHost,
      Cookie: `${OLIV_SESSION_COOKIE_NAME}=${token}`,
    },
  });
  assert.match(okResp, /^HTTP\/1\.1 101 Switching Protocols/);
  assert.equal(admittedUpgrades.length, 1);
  assert.equal(admittedUpgrades[0].verified, true);
});

test('Gemini AQ. key sanitization, runtime tile key meta bridge, FIRMS/Upstash capabilities, and zero server-secret exposure', async (t) => {
  // Sanitizer removes accidental quotes & newlines from 2026 AQ. Gemini keys
  assert.equal(
    sanitizeGeminiApiKey('  "AQ.Ab8RN6CleanTestKey123"\r\n '),
    'AQ.Ab8RN6CleanTestKey123',
  );
  const envCopy = {
    GEMINI_API_KEY: " 'AQ.Ab8RN6QuotedKey999'\n",
    FIRMS_MAP_KEY: ' "firms_key_123" ',
  };
  sanitizeRuntimeEnvKeys(envCopy);
  assert.equal(envCopy.GEMINI_API_KEY, 'AQ.Ab8RN6QuotedKey999');
  assert.equal(envCopy.FIRMS_MAP_KEY, 'firms_key_123');

  // Gemini HUD summary handler uses sanitized AQ. key on generativelanguage.googleapis.com via x-goog-api-key
  let capturedEndpoint = '';
  let capturedKeyHeader = '';
  const hudHandler = createGeminiHudSummaryHandler({
    env: () => ({ GEMINI_API_KEY: '"AQ.Ab8RN6HudSummaryKey777"\n' }),
    fetchImpl: async (url, init) => {
      capturedEndpoint = String(url);
      capturedKeyHeader = init?.headers?.['x-goog-api-key'] || '';
      return Response.json({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    summary: 'CLEAR SKIES OVER ADELAIDE',
                    feedState: 'live',
                  }),
                },
              ],
            },
          },
        ],
      });
    },
  });

  // Test runtime key bridge end-to-end over Cloud Run HTTP server
  const distDir = makeTempDist(t);
  const accessKey = 'bridge-access-key';
  const runHost = 'oliv-bridge-ts.a.run.app';
  const serverSecrets = {
    GEMINI_API_KEY: '"AQ.Ab8RN6ServerSecretNeverClient"\n',
    FIRMS_MAP_KEY: 'firms_secret_map_key_999',
    OPENWATERS_API_KEY: 'ak1_secret_openwaters_token',
    UPSTASH_REDIS_REST_URL: 'https://redis.upstash.example',
    UPSTASH_REDIS_REST_TOKEN: 'upstash_secret_token_888',
  };
  const clientTileKeys = {
    CESIUM_ION_TOKEN: 'eyJ_domain_restricted_cesium_ion_token',
    GOOGLE_MAPS_API_KEY: 'AIza_domain_restricted_browser_maps_key',
  };
  const bridgeEnv = {
    K_SERVICE: 'oliv-bridge',
    OLIV_ACCESS_KEY: accessKey,
    ...serverSecrets,
    ...clientTileKeys,
  };
  const savedProcessEnv = {
    K_SERVICE: process.env.K_SERVICE,
    OLIV_ACCESS_KEY: process.env.OLIV_ACCESS_KEY,
  };
  process.env.K_SERVICE = bridgeEnv.K_SERVICE;
  process.env.OLIV_ACCESS_KEY = bridgeEnv.OLIV_ACCESS_KEY;
  t.after(() => {
    for (const [k, v] of Object.entries(savedProcessEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  const server = createCloudRunServer({
    distDir,
    env: () => bridgeEnv,
    includeProviders: false,
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((r) => server.close(r)));
  const { port } = server.address();

  const token = createSessionToken(accessKey);
  const authedHeaders = {
    host: runHost,
    origin: `https://${runHost}`,
    'sec-fetch-site': 'same-origin',
    'x-forwarded-for': '203.0.113.55',
    'x-forwarded-proto': 'https',
    forwarded: 'for="203.0.113.55";proto=https',
    cookie: `${OLIV_SESSION_COOKIE_NAME}=${token}`,
  };

  // Authenticated HTML injects ONLY domain-restricted tile meta tags & non-secret flags — ZERO server secrets
  const htmlRes = await sendRawHttp({
    port,
    reqPath: '/',
    headers: authedHeaders,
  });
  assert.equal(htmlRes.status, 200);
  assert.ok(htmlRes.body.includes('name="oliv-cloudrun" content="true"'));
  assert.ok(htmlRes.body.includes('name="oliv-default-provider" content="gemini"'));
  assert.ok(
    htmlRes.body.includes(
      `name="oliv-cesium-token" content="${clientTileKeys.CESIUM_ION_TOKEN}"`,
    ),
  );
  assert.ok(
    htmlRes.body.includes(
      `name="oliv-google-maps-key" content="${clientTileKeys.GOOGLE_MAPS_API_KEY}"`,
    ),
  );
  for (const secretVal of [
    'AQ.Ab8RN6ServerSecretNeverClient',
    serverSecrets.FIRMS_MAP_KEY,
    serverSecrets.OPENWATERS_API_KEY,
    serverSecrets.UPSTASH_REDIS_REST_TOKEN,
    accessKey,
  ]) {
    assert.equal(
      htmlRes.body.includes(secretVal),
      false,
      `HTML must never leak server secret ${secretVal.slice(0, 8)}`,
    );
  }

  // Capabilities endpoint exposes boolean readiness for FIRMS, tiles, Open Waters, Upstash, and Cloud Run
  const capsRes = await sendRawHttp({
    port,
    reqPath: '/api/oliv/capabilities',
    headers: authedHeaders,
  });
  assert.equal(capsRes.status, 200);
  const caps = JSON.parse(capsRes.body);
  assert.equal(caps.cloudRun, true);
  assert.equal(caps.providers.gemini, true);
  assert.equal(caps.feeds.openWaters, true);
  assert.equal(caps.feeds.openWatersToken, true);
  assert.equal(caps.feeds.firms, true);
  assert.deepEqual(caps.feeds.flightsFallback, ['adsb.fi', 'adsb.lol']);
  assert.equal(caps.tiles.cesiumIon, true);
  assert.equal(caps.tiles.googleMaps, true);
  assert.equal(caps.cache.upstashRedis, true);
  assert.equal(capsRes.body.includes('AQ.Ab8RN6ServerSecretNeverClient'), false);
  assert.equal(capsRes.body.includes(serverSecrets.FIRMS_MAP_KEY), false);

  // Verify Gemini HUD summary handler directly against mock endpoint with AQ. key
  const { PassThrough } = await import('node:stream');
  const { EventEmitter } = await import('node:events');
  const hudResult = await new Promise((resolve) => {
    const req = Object.assign(new PassThrough(), {
      method: 'POST',
      url: '/',
      headers: {
        host: 'localhost:4173',
        origin: 'http://localhost:4173',
        'sec-fetch-site': 'same-origin',
        'content-type': 'application/json',
      },
      socket: { remoteAddress: '127.0.0.1', encrypted: false },
    });
    const chunks = [];
    const res = Object.assign(new EventEmitter(), {
      statusCode: 200,
      writableEnded: false,
      destroyed: false,
      setHeader() {},
      writeHead(code) {
        this.statusCode = code;
      },
      end(chunk) {
        if (chunk) chunks.push(Buffer.from(chunk));
        this.writableEnded = true;
        resolve({
          statusCode: this.statusCode,
          body: Buffer.concat(chunks).toString('utf8'),
        });
      },
    });
    hudHandler(req, res, () => {});
    req.end(JSON.stringify({ locale: 'en' }));
  });
  assert.equal(hudResult.statusCode, 200);
  assert.ok(
    capturedEndpoint.startsWith('https://generativelanguage.googleapis.com/v1beta/models/'),
  );
  assert.equal(capturedKeyHeader, 'AQ.Ab8RN6HudSummaryKey777');
  assert.equal(JSON.parse(hudResult.body).summary, 'CLEAR SKIES OVER ADELAIDE');
});

test('Step 1C runtime-config, Mapillary token meta bridge, TomTom runtime key sanitization, and legacy 403 -> Orbis traffic flow fallback', async (t) => {
  const distDir = makeTempDist(t);
  const accessKey = 'step1c-runtime-bridge-key';
  const runHost = 'oliv-step1c-ts.a.run.app';
  const mapillaryToken = 'MLY|999999999999999|step1c_client_token_clean';
  const rawTomtomKey = ' "tt_live_secret_key_step1c"\n';
  const cleanTomtomKey = 'tt_live_secret_key_step1c';
  const runtimeEnv = {
    K_SERVICE: 'oliv-step1c',
    OLIV_ACCESS_KEY: accessKey,
    GEMINI_API_KEY: 'AQ.Ab8RN6Step1cSecretGemini',
    FIRMS_MAP_KEY: 'firms_step1c_secret',
    OPENAQ_API_KEY: 'openaq_step1c_secret',
    OPENWATERS_API_KEY: 'ak1_step1c_secret',
    TOMTOM_API_KEY: rawTomtomKey,
    MAPILLARY_CLIENT_TOKEN: ` "${mapillaryToken}"\r\n`,
    CESIUM_ION_TOKEN: 'eyJ_step1c_cesium_token',
    GOOGLE_MAPS_API_KEY: 'AIza_step1c_google_maps',
  };

  const savedEnv = {
    K_SERVICE: process.env.K_SERVICE,
    OLIV_ACCESS_KEY: process.env.OLIV_ACCESS_KEY,
    TOMTOM_API_KEY: process.env.TOMTOM_API_KEY,
  };
  process.env.K_SERVICE = runtimeEnv.K_SERVICE;
  process.env.OLIV_ACCESS_KEY = runtimeEnv.OLIV_ACCESS_KEY;
  process.env.TOMTOM_API_KEY = rawTomtomKey;
  t.after(() => {
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  const nominatimStorageDir = mkdtempSync(
    path.join(os.tmpdir(), 'oliv-step1c-nom-'),
  );
  t.after(() => rmSync(nominatimStorageDir, { recursive: true, force: true }));

  // Intercept global fetch for TomTom legacy 403 -> Orbis fallback verification
  const originalFetch = globalThis.fetch;
  const tomtomCalls = [];
  globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    if (href.startsWith('https://api.tomtom.com/traffic/map/4/tile/flow/')) {
      tomtomCalls.push({ kind: 'legacy', url: href });
      return new Response('Forbidden', { status: 403 });
    }
    if (href.startsWith('https://api.tomtom.com/maps/orbis/traffic/flow/vector/tile/')) {
      tomtomCalls.push({ kind: 'orbis', url: href, headers: init.headers || {} });
      return new Response(new Uint8Array([0x1a, 0x03, 0x6f, 0x6b, 0x21]), {
        status: 200,
        headers: { 'Content-Type': 'application/x-protobuf' },
      });
    }
    return originalFetch(url, init);
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  const server = createCloudRunServer({
    distDir,
    env: () => runtimeEnv,
    nominatimStorageDir,
    layerCountWarmup: false,
    includeProviders: true,
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((r) => server.close(r)));
  const { port } = server.address();

  // 1. Unauthenticated /api/oliv/runtime-config is rejected with 401
  const unauthCfg = await sendRawHttp({
    port,
    reqPath: '/api/oliv/runtime-config',
    headers: { host: runHost },
  });
  assert.equal(unauthCfg.status, 401);

  const token = createSessionToken(accessKey);
  const authedHeaders = {
    host: runHost,
    origin: `https://${runHost}`,
    'sec-fetch-site': 'same-origin',
    'x-forwarded-for': '203.0.113.77',
    'x-forwarded-proto': 'https',
    forwarded: 'for="203.0.113.77";proto=https',
    cookie: `${OLIV_SESSION_COOKIE_NAME}=${token}`,
  };

  // 2. Authenticated /api/oliv/runtime-config returns sanitized Mapillary token + hasTomtomKey with zero server secrets
  const cfgRes = await sendRawHttp({
    port,
    reqPath: '/api/oliv/runtime-config',
    headers: authedHeaders,
  });
  assert.equal(cfgRes.status, 200);
  const cfg = JSON.parse(cfgRes.body);
  assert.equal(cfg.mapillaryClientToken, mapillaryToken);
  assert.equal(cfg.hasTomtomKey, true);
  assert.equal(cfg.cesiumIonToken, 'eyJ_step1c_cesium_token');
  assert.equal(cfg.googleMapsApiKey, 'AIza_step1c_google_maps');
  assert.equal(cfg.cloudRun, true);
  for (const secretVal of [
    cleanTomtomKey,
    'AQ.Ab8RN6Step1cSecretGemini',
    'firms_step1c_secret',
    'openaq_step1c_secret',
    'ak1_step1c_secret',
    accessKey,
  ]) {
    assert.equal(
      cfgRes.body.includes(secretVal),
      false,
      `/api/oliv/runtime-config must never leak ${secretVal.slice(0, 10)}`,
    );
  }

  // 3. Authenticated HTML injects <meta name="oliv-mapillary-token"> cleanly
  const htmlRes = await sendRawHttp({
    port,
    reqPath: '/',
    headers: authedHeaders,
  });
  assert.equal(htmlRes.status, 200);
  assert.ok(
    htmlRes.body.includes(
      `name="oliv-mapillary-token" content="${mapillaryToken}"`,
    ),
  );
  assert.equal(htmlRes.body.includes(cleanTomtomKey), false);

  // 4. TomTom runtime status unlocks live mode with sanitized TOMTOM_API_KEY
  const ttStatus = await sendRawHttp({
    port,
    reqPath: '/api/tomtom/status',
    headers: authedHeaders,
  });
  assert.equal(ttStatus.status, 200);
  assert.equal(JSON.parse(ttStatus.body).hasKey, true);
  assert.equal(process.env.TOMTOM_API_KEY, cleanTomtomKey);

  // 5. TomTom flow tile falls back seamlessly from legacy 403 to Orbis endpoint with TomTom-Api-Key header
  const testTileCachePath = path.join(
    REPO_ROOT,
    '.gev-cache',
    'tomtom',
    'flow-12-3626-2478.pbf',
  );
  rmSync(testTileCachePath, { force: true });
  t.after(() => rmSync(testTileCachePath, { force: true }));

  const ttTile = await sendRawHttp({
    port,
    reqPath: '/api/tomtom/flow/12/3626/2478.pbf',
    headers: authedHeaders,
  });
  assert.equal(ttTile.status, 200);
  assert.match(ttTile.headers['content-type'] || '', /protobuf/);
  assert.ok(tomtomCalls.some((c) => c.kind === 'legacy'));
  const orbisCall = tomtomCalls.find((c) => c.kind === 'orbis');
  assert.ok(orbisCall, 'Orbis fallback called after legacy 403');
  assert.equal(
    orbisCall.url,
    'https://api.tomtom.com/maps/orbis/traffic/flow/vector/tile/12/3626/2478?apiVersion=2',
  );
  assert.equal(orbisCall.headers['TomTom-Api-Key'], cleanTomtomKey);
});
