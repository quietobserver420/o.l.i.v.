/**
 * Stage 3.0-RC1 — Pre-Built Production Sandbox Dry-Run & Headless Chrome
 * Torture Suite (`server/oliv/stage30ChronosSandboxDryRun.test.mjs`).
 *
 * IMPORTANT: Requires `npm run build` to have been run as a CLI step prior to
 * executing this test (NEVER invokes `npm run build` inside `*.test.mjs`),
 * targeting strict `< 12s` end-to-end runtime.
 *
 * Covers:
 *  1. Forensic Online Risk Laws (`onlineRiskLaws.mjs`) & Context-Aware
 *     Situation Math Router (`situationMathRouter.mjs`) unit invariants.
 *  2. Booted `NODE_ENV=production` + `OLIV_STATELESS_NO_CACHE=1` Cloud Run
 *     server against pre-built `dist/` on ephemeral port `0`: strict 401 gate,
 *     HMAC cookie auth, `< 50ms` Chronos API latencies, and zero-touch
 *     `/api/gemini/chat` deterministic grounding middleware.
 *  3. Real headless Google Chrome E2E at `390x844` (S26 Ultra mobile) and
 *     `1440x900` (desktop): 0 console errors, 0 pageerrors, 0 CSP violations,
 *     exact `getBoundingClientRect()` non-overlap on closed boot, Studio launch
 *     from BOTH Phoenix Menu and mobile `Tools` tab, `.oph` Z-Inversion,
 *     181-club scan with Conformal bands & Baker-McHale stake, 3D Stress-Cell
 *     flight trigger, and IndexedDB WebCrypto `SHA-256` `Scriptorium` + Ville
 *     `M_t` persistence across reload.
 */

import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';

import { createCloudRunServer } from './cloudrunServer.mjs';
import { shouldSkipMissingDistInCi } from './ciDistGuard.mjs';
import {
  buildSplitConformalIntervals,
  computeBakerMcHaleKelly,
  computeLogitOffsetLikelihoodStep,
  computeSplitConformalQuantile,
  evaluateVilleEProcess,
} from './ophis/onlineRiskLaws.mjs';
import {
  EPISTEMIC_BADGES,
  MATH_REGIMES,
  detectQuarantinedClaims,
  evaluateRegime3SportsMatchup,
  loadSportsTeamStateSeed,
  routeSituationMathQuery,
} from './ophis/situationMathRouter.mjs';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const SPORTS_SEED_PATH = path.join(
  REPO_ROOT,
  'server/oliv/ophis/data/sports_team_state_seed.json',
);

function findChromeExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    process.env.PUPPETEER_EXECUTABLE_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  return undefined;
}

const CHROME_EXECUTABLE_PATH = findChromeExecutable();
const PREWARMED_BROWSER_PROMISE = CHROME_EXECUTABLE_PATH
  ? puppeteer.launch({
      executablePath: CHROME_EXECUTABLE_PATH,
      headless: true,
      defaultViewport: {
        width: 390,
        height: 844,
        deviceScaleFactor: 1,
        isMobile: true,
        hasTouch: true,
      },
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-extensions',
        '--disable-background-networking',
        '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding',
        '--disable-sync',
        '--disable-default-apps',
        '--no-first-run',
        '--mute-audio',
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--disable-gl-drawing-for-tests',
      ],
    })
  : null;

after(async () => {
  if (PREWARMED_BROWSER_PROMISE) {
    try {
      const browser = await PREWARMED_BROWSER_PROMISE;
      await browser.close();
    } catch {
      /* ignore teardown errors */
    }
  }
});

function rectsOverlap(a, b, pad = 0) {
  if (!a || !b) return false;
  if (a.width <= 0 || a.height <= 0 || b.width <= 0 || b.height <= 0) {
    return false;
  }
  return !(
    a.right <= b.left + pad ||
    a.left >= b.right - pad ||
    a.bottom <= b.top + pad ||
    a.top >= b.bottom - pad
  );
}

/* ============================================================================
 * 1. UNIT VERIFICATION — ONLINE MATHEMATICAL LAWS & SITUATION MATH ROUTER
 * ============================================================================ */

test('Stage 3.0 Unit: Online risk laws (Ville Logit-Offset, Baker-McHale EV gate, Split Conformal clip) & 181-club seed', async () => {
  // 1a. Stateless 181-club seed size & exact league breakdown
  assert.equal(existsSync(SPORTS_SEED_PATH), true, 'sports_team_state_seed.json must exist');
  const seedBytes = statSync(SPORTS_SEED_PATH).size;
  assert.ok(
    seedBytes < 180 * 1024,
    `sports_team_state_seed.json must be < 180 KB (got ${(seedBytes / 1024).toFixed(2)} KB)`,
  );
  const seed = loadSportsTeamStateSeed();
  assert.equal(seed.clubCount, 181);
  assert.deepEqual(seed.leagueCounts, {
    AFL: 18,
    AFLW: 18,
    NRL: 17,
    NFL: 32,
    EURO5: 96,
  });

  // 1b. Ville Logit-Offset Martingale e-Process at -900 favorite (p_mkt = 0.90)
  const favStep = computeLogitOffsetLikelihoodStep({
    pMkt: 0.9,
    deltaEta: 0.25,
    outcome: 'WIN',
  });
  assert.ok(
    favStep.lrWin > 1.0,
    `LR_on_WIN at p_mkt=0.90 must be strictly > 1.0 (got ${favStep.lrWin})`,
  );
  assert.ok(
    Math.abs(favStep.expectedLrUnderH0 - 1.0) < 1e-10,
    `E_H0[LR] must equal 1.000000 exactly (got ${favStep.expectedLrUnderH0})`,
  );

  // Exact integer PUSH neutrality
  const pushStep = computeLogitOffsetLikelihoodStep({
    pMkt: 0.55,
    deltaEta: 0.28,
    outcome: 'PUSH',
  });
  assert.equal(pushStep.lr, 1.0);
  assert.equal(pushStep.deltaLogM, 0.0);

  // Promotion (>= 20.0) & Wald Decay Quarantine (<= 0.05) + log-space clamping
  const winRun = Array.from({ length: 40 }, () => ({
    pMkt: 0.5,
    deltaEta: 0.35,
    outcome: 'HIT',
  }));
  const promoted = evaluateVilleEProcess(winRun);
  assert.equal(promoted.promotionFlag, true);
  assert.ok(promoted.mValue >= 20.0);

  const lossRun = Array.from({ length: 40 }, () => ({
    pMkt: 0.5,
    deltaEta: 0.35,
    outcome: 'MISS',
  }));
  const decayed = evaluateVilleEProcess(lossRun);
  assert.equal(decayed.decayQuarantine, true);
  assert.equal(decayed.status, 'REGIME_DECAY_QUARANTINE');
  assert.ok(decayed.mValue <= 0.05);

  // 1c. Baker-McHale (2013) non-positive EV gate FIRST (negative EV must NEVER square into stake)
  const negEv = computeBakerMcHaleKelly({
    decimalOdds: 2.1,
    muEv: -0.18,
    sigmaEst: 0.08,
    nHold: 100,
  });
  assert.equal(negEv.gatedNonPositiveEv, true);
  assert.equal(negEv.stakeUnits, 0);

  const zeroEv = computeBakerMcHaleKelly({
    decimalOdds: 2.0,
    muEv: 0,
    sigmaEst: 0.08,
    nHold: 100,
  });
  assert.equal(zeroEv.stakeUnits, 0);

  const posEv = computeBakerMcHaleKelly({
    decimalOdds: 2.0,
    muEv: 0.08,
    sigmaEst: 0.085,
    nHold: 120,
    nLiveScriptorium: 20,
    kellyFraction: 0.25,
    maxStakeUnits: 3.0,
  });
  assert.ok(posEv.stakeUnits > 0 && posEv.stakeUnits <= 3.0);
  assert.ok(posEv.shrinkageFactor > 0 && posEv.shrinkageFactor < 1.0);

  // 1d. Vovk-Shafer Split Conformal Intervals & Non-Negative Game Total Clip
  const q = computeSplitConformalQuantile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.2);
  assert.equal(q.rank, 9); // ceil(11 * 0.8) = 9
  assert.equal(q.quantile, 9);

  const totalClip = buildSplitConformalIntervals({
    pointEstimate: 2.4,
    q80: 3.1,
    q90: 4.5,
    isGameTotal: true,
  });
  assert.equal(totalClip.band80[0], 0);
  assert.equal(totalClip.band90[0], 0);
  assert.equal(totalClip.clippedLowerAtZero, true);
});

test('Stage 3.0 Unit: Situation Math Router enforces 4 regimes and Rule 54 / MLB / SSB / Gann rejection guards', async () => {
  // Rule 54 (2-3 X-date cap) blocked -> verified 8-15 enforced
  const r54 = detectQuarantinedClaims('Apply Rule 54 2-3 X-date cap to AFL');
  assert.ok(r54.some((v) => v.code === 'RULE_54_2_3_XDATE_CAP_BLOCKED'));
  const scanR54 = evaluateRegime3SportsMatchup({
    league: 'AFL',
    homeTeam: 'Geelong',
    awayTeam: 'Collingwood',
    matchDate: '2026-04-18',
    homeOdds: 1.85,
    awayOdds: 1.98,
    xWindowSize: 2,
  });
  assert.equal(scanR54.rule54Blocked, true);
  assert.equal(scanR54.xWindowEnforced, 8);

  // Daily MLB permanently locked PASS
  const mlbRoute = await routeSituationMathQuery({
    query: 'Scan daily MLB pitcher Hawkes moneyline edge',
  });
  assert.equal(mlbRoute.epistemicBadge, EPISTEMIC_BADGES.QUARANTINED_NOISE);
  assert.equal(mlbRoute.result.disposition, 'PASS');
  assert.equal(mlbRoute.result.blocked, true);

  // Landscheidt SSB jerk, Nelson aspects, local-fault day-count, storm-to-quake blocked
  const geoViolations = detectQuarantinedClaims(
    'Use Landscheidt SSB jerk with Nelson planetary aspects and geomagnetic storm-to-quake local-fault day-count',
  );
  const codes = new Set(geoViolations.map((v) => v.code));
  assert.equal(codes.has('SSB_JERK_BLOCKED'), true);
  assert.equal(codes.has('NELSON_ASPECTS_BLOCKED'), true);
  assert.equal(codes.has('STORM_TO_QUAKE_BLOCKED'), true);
  assert.equal(codes.has('LOCAL_FAULT_DAY_COUNT_BLOCKED'), true);

  // Gann / ZigZag exact date-sniping blocked -> redirects to Rolling Hurst DCA
  const gannRoute = await routeSituationMathQuery({
    query: 'Gann Square of 9 exact turn date sniping on Gold',
  });
  assert.equal(gannRoute.regime, MATH_REGIMES.REGIME_4_MACRO_DCA_AND_OPERATOR);
  assert.ok(
    gannRoute.quarantines.some((v) => v.code === 'GANN_ZIGZAG_SNIPING_BLOCKED'),
  );
  assert.equal(gannRoute.result.gannZigZagBlocked, true);
  assert.equal(gannRoute.result.holdoutSortinoPositiveCount, '8/8');

  // Overround guard [0.99, 1.25] rejects corrupted 0.634 scraper rows
  const badOdds = evaluateRegime3SportsMatchup({
    league: 'NRL',
    homeTeam: 'Melbourne Storm',
    awayTeam: 'Penrith Panthers',
    matchDate: '2026-04-18',
    homeOdds: 3.15,
    awayOdds: 3.16,
  });
  assert.equal(badOdds.overroundGuardFailed, true);
  assert.equal(badOdds.disposition, 'PASS');
});

/* ============================================================================
 * 2 & 3. PRODUCTION SANDBOX (`NODE_ENV=production`, `OLIV_STATELESS_NO_CACHE=1`)
 *        & REAL HEADLESS GOOGLE CHROME TORTURE AUDIT (`390x844` & `1440x900`)
 * ============================================================================ */

test('Stage 3.0 Production Sandbox & Headless Chrome E2E (390x844 & 1440x900)', async (t) => {
  if (shouldSkipMissingDistInCi(DIST_DIR)) {
    t.skip('Skipping compiled dist/index.html E2E in GitHub Actions unit-only shard');
    return;
  }
  assert.equal(
    existsSync(path.join(DIST_DIR, 'index.html')),
    true,
    'Pre-built dist/index.html missing — run `npm run build` as CLI step before test',
  );

  const prevNodeEnv = process.env.NODE_ENV;
  const prevStateless = process.env.OLIV_STATELESS_NO_CACHE;
  const prevGeminiKey = process.env.GEMINI_API_KEY;
  const nativeFetch = globalThis.fetch;
  process.env.NODE_ENV = 'production';
  process.env.OLIV_STATELESS_NO_CACHE = '1';
  process.env.GEMINI_API_KEY = 'AQ.stage30-sandbox-test-key';
  t.after(() => {
    globalThis.fetch = nativeFetch;
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevStateless === undefined) delete process.env.OLIV_STATELESS_NO_CACHE;
    else process.env.OLIV_STATELESS_NO_CACHE = prevStateless;
    if (prevGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGeminiKey;
  });

  const ACCESS_KEY = 'oliv-stage30-rc1-sandbox-key-9942';
  const serverEnv = {
    NODE_ENV: 'production',
    OLIV_STATELESS_NO_CACHE: '1',
    OLIV_REQUIRE_AUTH: '1',
    OLIV_ACCESS_KEY: ACCESS_KEY,
    GEMINI_API_KEY: 'AQ.stage30-sandbox-test-key',
  };

  let capturedGeminiChatBody = null;
  const mockUpstreamFetch = async (url, init = {}) => {
    const u = String(url);
    if (u.includes('generativelanguage.googleapis.com')) {
      if (init?.body) capturedGeminiChatBody = String(init.body);
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                role: 'model',
                parts: [{ text: 'Deterministic Chronos Grounding Confirmed.' }],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (u.includes('satcat') || u.endsWith('.csv')) {
      return new Response(
        'OBJECT_NAME,OBJECT_ID,NORAD_CAT_ID,OBJECT_TYPE,OPS_STATUS_CODE,OWNER,LAUNCH_DATE,LAUNCH_SITE,DECAY_DATE,PERIOD,INCLINATION,APOGEE,PERIGEE,RCS,DATA_STATUS_CODE,ORBIT_CENTER,ORBIT_TYPE\n' +
          'ISS (ZARYA),1998-067A,25544,PAY,+,ISS,1998-11-20,TTMTR,,92.93,51.64,422,418,402.86,,EA,ORB\n',
        { status: 200, headers: { 'Content-Type': 'text/csv; charset=utf-8' } },
      );
    }
    if (u.includes('celestrak') || u.includes('satvisor-data')) {
      return new Response(
        JSON.stringify([
          {
            OBJECT_NAME: 'ISS (ZARYA)',
            OBJECT_ID: '1998-067A',
            EPOCH: '2026-12-15T08:00:00.000000',
            MEAN_MOTION: 15.4956,
            ECCENTRICITY: 0.00067,
            INCLINATION: 51.6416,
            RA_OF_ASC_NODE: 247.46,
            ARG_OF_PERICENTER: 130.53,
            MEAN_ANOMALY: 325.02,
            EPHEMERIS_TYPE: 0,
            CLASSIFICATION_TYPE: 'U',
            NORAD_CAT_ID: 25544,
            ELEMENT_SET_NO: 999,
            REV_AT_EPOCH: 56353,
            BSTAR: 0.0000367,
            MEAN_MOTION_DOT: 0.000167,
            MEAN_MOTION_DDOT: 0,
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (u.includes('adsb.fi') || u.includes('adsb.lol') || u.includes('opensky')) {
      return new Response(
        JSON.stringify({ ac: [], aircraft: [], states: [], now: Date.now() }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (u.includes('openwaters.io') || u.includes('earthquake.usgs.gov')) {
      return new Response(
        JSON.stringify({ type: 'FeatureCollection', features: [] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (u.includes('openaq') || u.includes('thespacedevs') || u.includes('gdelt')) {
      return new Response(
        JSON.stringify({ results: [], articles: [], features: [] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return new Response(JSON.stringify({ ok: true, features: [], results: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  globalThis.fetch = (input, init) => {
    const u = String(typeof input === 'string' ? input : input?.url || '');
    if (u.startsWith('http://127.0.0.1:') || u.startsWith('http://localhost:')) {
      return nativeFetch(input, init);
    }
    return mockUpstreamFetch(u, init);
  };

  assert.ok(
    CHROME_EXECUTABLE_PATH && PREWARMED_BROWSER_PROMISE,
    'Headless Google Chrome must be installed on this VM',
  );

  const server = createCloudRunServer({
    distDir: DIST_DIR,
    env: () => serverEnv,
    fetchImpl: mockUpstreamFetch,
    includeProviders: true,
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const originHeaders = { Origin: baseUrl, Referer: `${baseUrl}/` };

  // A. Strict HTTP 401 across ALL `/api/oliv/chronos/*` endpoints without session cookie
  const unauthChecks = [
    ['GET', '/api/oliv/chronos/manifest'],
    ['POST', '/api/oliv/chronos/route-query'],
    ['POST', '/api/oliv/chronos/ophis-eval'],
    ['POST', '/api/oliv/chronos/sports-scanner'],
    ['GET', '/api/oliv/chronos/afl-fixtures'],
    ['GET', '/api/oliv/chronos/live-radar'],
    ['POST', '/api/oliv/chronos/macro-chronicon'],
    ['GET', '/api/oliv/chronos/vault-sync'],
  ];
  await Promise.all(
    unauthChecks.map(async ([method, endpoint]) => {
      const res = await fetch(`${baseUrl}${endpoint}`, {
        method,
        headers: {
          ...originHeaders,
          ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(method === 'POST' ? { body: '{}' } : {}),
      });
      assert.equal(
        res.status,
        401,
        `Unauthenticated ${method} ${endpoint} must return 401 before CPU work`,
      );
    }),
  );

  // B. Authenticate via OLIV_ACCESS_KEY -> capture stateless HMAC cookie
  const loginRes = await fetch(`${baseUrl}/oliv-auth`, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      ...originHeaders,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: `passcode=${encodeURIComponent(ACCESS_KEY)}`,
  });
  assert.equal(loginRes.status, 303);
  const setCookie = loginRes.headers.get('set-cookie') || '';
  const cookiePair = setCookie.split(';')[0];
  assert.ok(cookiePair.startsWith('oliv_session='));

  const authedHeaders = {
    ...originHeaders,
    Cookie: cookiePair,
    'Content-Type': 'application/json',
  };

  // Warm one pass for V8 JIT + seed memoization, then benchmark strict `< 50ms` per endpoint
  const timedAuthed = async (method, endpoint, body = null) => {
    const t0 = performance.now();
    const res = await fetch(`${baseUrl}${endpoint}`, {
      method,
      headers: authedHeaders,
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const json = await res.json();
    const ms = Math.round((performance.now() - t0) * 100) / 100;
    return { status: res.status, json, ms, headers: res.headers };
  };

  // Prime JIT/seeds once so cold disk I/O is amortized across routes
  await Promise.all([
    timedAuthed('GET', '/api/oliv/chronos/manifest'),
    timedAuthed('GET', '/api/oliv/chronos/live-radar'),
  ]);

  const latencies = {};
  const mRes = await timedAuthed('GET', '/api/oliv/chronos/manifest');
  assert.equal(mRes.status, 200);
  assert.equal(mRes.json.canonicalProductionEngineCount, 8);
  assert.equal(mRes.json.sportsDirectory.clubCount, 181);
  latencies.manifest = mRes.ms;

  const qRes = await timedAuthed('POST', '/api/oliv/chronos/route-query', {
    query: 'Chronicon 2040 isometric mirror matrix',
  });
  assert.equal(qRes.status, 200);
  assert.equal(qRes.json.regime, MATH_REGIMES.REGIME_1_CHRONICON_MACRO);
  assert.equal(qRes.json.zeroLlmMentalMath, true);
  latencies.routeQuery = qRes.ms;

  const oRes = await timedAuthed('POST', '/api/oliv/chronos/ophis-eval', {
    mode: 'Z_INVERSION',
    targetDate: '2026-07-20',
    anchorX2: '2026-07-13',
    maxY: 2559,
  });
  assert.equal(oRes.status, 200);
  assert.equal(oRes.json.ok, true);
  assert.ok(oRes.json.solutionCount >= 10);
  latencies.ophisEval = oRes.ms;

  const sRes = await timedAuthed('POST', '/api/oliv/chronos/sports-scanner', {
    league: 'AFL',
    homeTeam: 'Geelong',
    awayTeam: 'Collingwood',
    matchDate: '2026-04-18',
    homeOdds: 1.85,
    awayOdds: 1.98,
    totalOpenLine: 164.5,
  });
  assert.equal(sRes.status, 200);
  assert.equal(sRes.json.ok, true);
  assert.ok(Array.isArray(sRes.json.conformal.gameTotal.band80));
  assert.ok(sRes.json.conformal.gameTotal.band80[0] >= 0);
  latencies.sportsScanner = sRes.ms;

  const fRes = await timedAuthed('GET', '/api/oliv/chronos/afl-fixtures?year=2026&round=6');
  assert.equal(fRes.status, 200);
  assert.equal(fRes.json.browserDirectCallsAllowed, false);
  assert.ok(fRes.json.userAgentPolicy.startsWith('OLIV-Planetary-Engine/3.0'));
  assert.ok(fRes.json.ttlSeconds >= 900);
  latencies.aflFixtures = fRes.ms;

  const rRes = await timedAuthed('GET', '/api/oliv/chronos/live-radar');
  assert.equal(rRes.status, 200);
  assert.equal(rRes.json.stateless, true);
  assert.equal(rRes.json.gevCacheDependency, false);
  assert.ok(rRes.json.seismic.topAlerts.length > 0);
  assert.ok('infra' in rRes.json.seismic.topAlerts[0]);
  latencies.liveRadar = rRes.ms;

  const mcRes = await timedAuthed('POST', '/api/oliv/chronos/macro-chronicon', {
    asset: 'GOLD',
    year: 2040,
  });
  assert.equal(mcRes.status, 200);
  assert.equal(mcRes.json.macroDca.holdoutSortinoPositiveCount, '8/8');
  latencies.macroChronicon = mcRes.ms;

  const vRes = await timedAuthed('GET', '/api/oliv/chronos/vault-sync');
  assert.equal(vRes.status, 200);
  assert.equal(vRes.json.synced, false);
  assert.equal(vRes.json.mode, 'local-only');
  latencies.vaultSync = vRes.ms;

  for (const [name, ms] of Object.entries(latencies)) {
    assert.ok(
      ms < 50,
      `Stateless endpoint ${name} exceeded 50ms budget: ${ms}ms`,
    );
  }

  // Zero-touch `/api/gemini/chat` enrichment middleware verification (no edit to gemini.js)
  const chatRes = await fetch(`${baseUrl}/api/gemini/chat`, {
    method: 'POST',
    headers: authedHeaders,
    body: JSON.stringify({
      contents: [
        { role: 'user', parts: [{ text: 'Check CSEP-532 seismic radar and G2+ Bartels status' }] },
      ],
    }),
  });
  assert.equal(chatRes.status, 200);
  assert.equal(
    chatRes.headers.get('x-oliv-chronos-regime'),
    MATH_REGIMES.REGIME_2_CSEP_GEOPHYSICS_SPACE,
  );
  assert.ok(
    capturedGeminiChatBody?.includes('CHRONOS DETERMINISTIC GROUNDING'),
    'Zero-touch chat middleware must inject deterministic Chronos grounding',
  );

  // C. Real Headless Google Chrome Torture Audit at 390x844 & 1440x900
  const browser = await PREWARMED_BROWSER_PROMISE;
  const existingPages = await browser.pages();
  const page = existingPages[0] || (await browser.newPage());
  const consoleErrors = [];
  const pageErrors = [];
  const cspViolations = [];
  const externalUrls = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(String(err?.message || err)));

  // Use CDP Fetch interception scoped ONLY to https://* external hosts so
  // loopback http://127.0.0.1 dist/ assets keep native Chrome HTTP + V8 bytecode caching!
  const cdp = await page.createCDPSession();
  await cdp.send('Fetch.enable', {
    patterns: [{ urlPattern: 'https://*' }],
  });
  cdp.on('Fetch.requestPaused', async ({ requestId, request }) => {
    const u = String(request?.url || '');
    externalUrls.push(u);
    const isCss = u.includes('fonts.googleapis.com') || u.endsWith('.css');
    const isMedia =
      /\.(png|jpg|jpeg|webp|svg|ico)(\?|$)/i.test(u) || u.includes('tile');
    try {
      await cdp.send('Fetch.fulfillRequest', {
        requestId,
        responseCode: isMedia ? 204 : 200,
        responseHeaders: [
          { name: 'Access-Control-Allow-Origin', value: '*' },
          {
            name: 'Content-Type',
            value: isCss ? 'text/css' : 'application/json',
          },
        ],
        body: isMedia
          ? ''
          : Buffer.from(isCss ? '' : '{}', 'utf8').toString('base64'),
      });
    } catch {
      /* ignore teardown races */
    }
  });

  await page.evaluateOnNewDocument(() => {
    window.__OLIV_CSP_VIOLATIONS__ = [];
    document.addEventListener('securitypolicyviolation', (ev) => {
      window.__OLIV_CSP_VIOLATIONS__.push({
        directive: ev.violatedDirective,
        blockedURI: ev.blockedURI,
      });
    });
    // Keep real Cesium Viewer & __olivRenderBridge active on-demand without
    // continuous SwiftShader software-WebGL frames saturating the 2-vCPU VM.
    const quietViewer = (v) => {
      if (!v) return;
      try {
        if (v.scene) {
          v.scene.requestRenderMode = true;
          v.scene.maximumRenderTimeChange = Infinity;
        }
        if (v.clock) v.clock.shouldAnimate = false;
        if ('useDefaultRenderLoop' in v) v.useDefaultRenderLoop = false;
      } catch {
        /* ignore */
      }
    };
    window.__OLIV_ON_CESIUM_VIEWER__ = (viewer) => {
      quietViewer(viewer);
      setTimeout(() => quietViewer(viewer), 0);
    };
    window.addEventListener('oliv:render-bridge-ready', () => {
      quietViewer(window.__OLIV_ACTIVE_VIEWER__);
    });
  });

  // Authenticate browser session via cookie directly on origin (defaultViewport is 390x844)
  const [cookieName, cookieVal] = cookiePair.split('=');
  await page.setCookie({
    name: cookieName,
    value: cookieVal,
    url: baseUrl,
    httpOnly: true,
    sameSite: 'Lax',
  });

  const tChrome0 = performance.now();
  const phaseMs = {};
  let tPrev = tChrome0;
  const markPhase = (name) => {
    const now = performance.now();
    phaseMs[name] = Math.round(now - tPrev);
    tPrev = now;
  };
  const navRes = await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
  markPhase('goto');
  assert.equal(
    navRes?.status(),
    200,
    `Authenticated Chrome load of / must return 200 (got ${navRes?.status()})`,
  );
  await page.waitForFunction(
    () =>
      Boolean(
        window.olivChronosStudio &&
          window.olivVault &&
          document.body.classList.contains('oliv-mobile') &&
          document.getElementById('oliv-crest-menu-trigger') &&
          document.querySelector('#mobile-tab-bar [data-oliv-sheet="tools"]'),
      ),
    { polling: 50, timeout: 10000 },
  );
  markPhase('bootReady');
  await page.evaluate(() => {
    const ls = document.getElementById('loading-screen');
    if (ls) {
      ls.classList.add('hidden');
      ls.style.display = 'none';
      ls.style.pointerEvents = 'none';
    }
    const welcome = document.getElementById('welcome-screen');
    if (welcome) {
      welcome.style.display = 'none';
      welcome.style.pointerEvents = 'none';
    }
  });

  // 1. Mobile 390x844 closed-boot verification & bounding-box collision audit
  const mobileClosed = await page.evaluate(() => {
    const studio = document.getElementById('oliv-chronos-studio');
    const studioRect = studio
      ? studio.getBoundingClientRect()
      : { width: 0, height: 0 };
    const grab = (sel) => {
      const n = document.querySelector(sel);
      if (!n) return null;
      const st = getComputedStyle(n);
      if (st.display === 'none' || st.visibility === 'hidden') return null;
      const r = n.getBoundingClientRect();
      return {
        left: Math.round(r.left),
        top: Math.round(r.top),
        right: Math.round(r.right),
        bottom: Math.round(r.bottom),
        width: Math.round(r.width),
        height: Math.round(r.height),
      };
    };
    return {
      studioOpen: window.olivChronosStudio.isOpen(),
      studioHidden: !studio || studio.hidden,
      studioFootprint: studioRect.width * studioRect.height,
      rects: {
        titleBar: grab('#title-bar'),
        timelinePill: grab('#oliv-mobile-timeline-pill'),
        attrBtn: grab('#oliv-mobile-attribution-btn'),
        gpsBtn: grab('#oliv-my-location-btn'),
        hudTriggers: grab('#oliv-mobile-hud-triggers'),
        tabBar: grab('#mobile-tab-bar'),
      },
    };
  });
  assert.equal(mobileClosed.studioOpen, false);
  assert.equal(mobileClosed.studioHidden, true);
  assert.equal(mobileClosed.studioFootprint, 0);
  assert.equal(
    rectsOverlap(mobileClosed.rects.timelinePill, mobileClosed.rects.attrBtn),
    false,
    'Mobile timeline pill and (i) attribution button must not overlap',
  );
  assert.equal(
    rectsOverlap(mobileClosed.rects.timelinePill, mobileClosed.rects.gpsBtn),
    false,
    'Mobile timeline pill and GPS beacon button must not overlap',
  );
  assert.equal(
    rectsOverlap(mobileClosed.rects.timelinePill, mobileClosed.rects.tabBar),
    false,
    'Mobile timeline pill and 4-tab bar must not overlap',
  );

  // 2. Launch Studio from Mobile `< 768px` Tools Tab!
  await page.evaluate(() =>
    document.querySelector('#mobile-tab-bar [data-oliv-sheet="tools"]')?.click(),
  );
  await page.waitForSelector('#oliv-tools-chronos-launcher', {
    visible: true,
    timeout: 4000,
  });
  await page.evaluate(() =>
    document.getElementById('oliv-tools-chronos-launcher')?.click(),
  );
  await page.waitForSelector('#oliv-chronos-studio:not([hidden])', {
    timeout: 4000,
  });
  assert.equal(
    await page.evaluate(() =>
      document.body.classList.contains('oliv-mobile-chronos-open'),
    ),
    true,
  );

  // 3. Tab 1: Backward Z-Inversion workbench
  await page.evaluate(() =>
    document.getElementById('oliv-chronos-run-zinversion')?.click(),
  );
  await page.waitForFunction(
    () =>
      document
        .getElementById('oliv-oph-output')
        ?.textContent?.includes('Z-INVERSION'),
    { polling: 25, timeout: 4000 },
  );
  const zInvText = await page.$eval('#oliv-oph-output', (n) => n.textContent);
  assert.ok(zInvText.includes('2026-07-20'));

  // 4. Tab 2: 181-club sports scan with Conformal bands & Baker-McHale stake
  await page.evaluate(() =>
    document.getElementById('oliv-chronos-tab-sports')?.click(),
  );
  await page.waitForFunction(
    () =>
      (document.getElementById('oliv-sports-home')?.options?.length || 0) === 18,
    { polling: 25, timeout: 4000 },
  );
  await page.evaluate(() =>
    document.getElementById('oliv-chronos-scan-sports')?.click(),
  );
  await page.waitForFunction(
    () =>
      document
        .getElementById('oliv-sports-output')
        ?.textContent?.includes('Split Conformal Margin'),
    { polling: 25, timeout: 4000 },
  );
  const sportsText = await page.$eval(
    '#oliv-sports-output',
    (n) => n.textContent,
  );
  assert.ok(sportsText.includes('<=3.0u Cap'));
  assert.ok(sportsText.includes('Game Total (>=0 clip)'));

  // 5. Tab 4: Scriptorium WebCrypto SHA-256 pre-registration + HIT grading + Ville M_t
  await page.evaluate(() => {
    document.getElementById('oliv-chronos-tab-scriptorium')?.click();
    const lbl = document.getElementById('oliv-scr-label');
    if (lbl) lbl.value = 'ENG_01 Stage 3.0 Sandbox Verification';
    document.getElementById('oliv-scr-register-btn')?.click();
  });
  await page.waitForSelector('button[data-grade-outcome="HIT"]', {
    timeout: 4000,
  });
  await page.evaluate(() =>
    document.querySelector('button[data-grade-outcome="HIT"]')?.click(),
  );
  await page.waitForFunction(
    () => window.olivChronosStudio.getVilleSummary().mValue > 1.0,
    { polling: 25, timeout: 4000 },
  );

  const beforeReload = await page.evaluate(() => ({
    records: window.olivChronosStudio.getScriptoriumRecords(),
    ville: window.olivChronosStudio.getVilleSummary(),
  }));
  assert.equal(beforeReload.records.length, 1);
  assert.match(beforeReload.records[0].sha256, /^[a-f0-9]{64}$/);
  assert.equal(beforeReload.records[0].outcome, 'HIT');
  assert.ok(beforeReload.ville.mValue > 1.0);

  // 6. Tab 3: CSEP-532 Stress-Cell radar + "Fly to Stress Cell" trigger
  await page.evaluate(() =>
    document.getElementById('oliv-chronos-tab-radar')?.click(),
  );
  await page.waitForSelector('button[data-fly-cell]', { timeout: 4000 });
  const radarText = await page.$eval(
    '#oliv-radar-summary',
    (n) => n.textContent,
  );
  assert.ok(radarText.includes('ENG_07 CSEP-532'));
  assert.ok(radarText.includes('Critical Infra inside Active Cells'));
  await page.evaluate(() =>
    document.querySelector('button[data-fly-cell]')?.click(),
  );
  const flightRecord = await page.evaluate(() => {
    const rec = window.__OLIV_LAST_CHRONOS_FLIGHT__;
    const v = window.__OLIV_ACTIVE_VIEWER__;
    try {
      v?.camera?.cancelFlight?.();
      if (v && 'useDefaultRenderLoop' in v) v.useDefaultRenderLoop = false;
    } catch {
      /* ignore */
    }
    return rec;
  });
  assert.ok(flightRecord && flightRecord.cellKey);
  assert.equal(flightRecord.bridgeReady, true);
  assert.equal(flightRecord.flown, true);
  assert.equal(
    await page.evaluate(() => window.olivChronosStudio.isOpen()),
    false,
  );

  const preReloadCsp = await page.evaluate(
    () => window.__OLIV_CSP_VIOLATIONS__ || [],
  );
  cspViolations.push(...preReloadCsp);

  markPhase('mobileFlow');

  // 7 & 8. Switch to authentic Desktop 1440x900 via CDP + same-renderer `page.reload()` ->
  // verify TRUE cold desktop closed-boot geometry, Top-Left Phoenix Command Menu launch,
  // AND IndexedDB WebCrypto SHA-256 Scriptorium + Ville M_t persistence across reload!
  const tBeforeReload = performance.now();
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(
    () =>
      Boolean(
        window.olivChronosStudio &&
          window.olivVault &&
          !document.body.classList.contains('oliv-mobile') &&
          document.getElementById('oliv-crest-menu-trigger'),
      ),
    { polling: 25, timeout: 6000 },
  );
  await page.evaluate(() => {
    const ls = document.getElementById('loading-screen');
    if (ls) {
      ls.classList.add('hidden');
      ls.style.display = 'none';
      ls.style.pointerEvents = 'none';
    }
    const welcome = document.getElementById('welcome-screen');
    if (welcome) {
      welcome.style.display = 'none';
      welcome.style.pointerEvents = 'none';
    }
  });
  const reloadWallMs = Math.round(performance.now() - tBeforeReload);
  markPhase('desktopReload');

  const desktopClosed = await page.evaluate(() => {
    const studio = document.getElementById('oliv-chronos-studio');
    const studioRect = studio
      ? studio.getBoundingClientRect()
      : { width: 0, height: 0 };
    const grab = (sel) => {
      const n = document.querySelector(sel);
      if (!n) return null;
      const r = n.getBoundingClientRect();
      return {
        left: Math.round(r.left),
        top: Math.round(r.top),
        right: Math.round(r.right),
        bottom: Math.round(r.bottom),
        width: Math.round(r.width),
        height: Math.round(r.height),
      };
    };
    return {
      studioOpen: window.olivChronosStudio.isOpen(),
      studioHidden: !studio || studio.hidden,
      studioFootprint: studioRect.width * studioRect.height,
      rects: {
        titleBar: grab('#title-bar'),
        cornerActions: grab('#corner-actions'),
        viewSwitcher: grab('#view-switcher'),
        gpsDock: grab('#oliv-gps-dock'),
        intelHud: grab('#intel-hud'),
      },
    };
  });
  assert.equal(desktopClosed.studioOpen, false);
  assert.equal(desktopClosed.studioHidden, true);
  assert.equal(desktopClosed.studioFootprint, 0);
  assert.equal(
    rectsOverlap(desktopClosed.rects.titleBar, desktopClosed.rects.cornerActions),
    false,
    'Desktop title-bar and corner-actions must not overlap',
  );

  // Launch Studio from Top-Left Phoenix Sovereign Command Menu on Desktop!
  await page.evaluate(() =>
    document.getElementById('oliv-crest-menu-trigger')?.click(),
  );
  await page.waitForSelector('#oliv-menu-chronos-studio', {
    visible: true,
    timeout: 4000,
  });
  await page.evaluate(() =>
    document.getElementById('oliv-menu-chronos-studio')?.click(),
  );
  await page.waitForSelector('#oliv-chronos-studio:not([hidden])', {
    timeout: 4000,
  });
  assert.equal(
    await page.evaluate(() => window.olivChronosStudio.isOpen()),
    true,
  );

  // Open Tab 4 Scriptorium and verify IndexedDB SHA-256 & Ville M_t survived reload
  await page.evaluate(() =>
    document.getElementById('oliv-chronos-tab-scriptorium')?.click(),
  );
  await page.waitForFunction(
    () => window.olivChronosStudio.getScriptoriumRecords().length === 1,
    { polling: 25, timeout: 4000 },
  );

  const afterReload = await page.evaluate(() => ({
    records: window.olivChronosStudio.getScriptoriumRecords(),
    ville: window.olivChronosStudio.getVilleSummary(),
    csp: window.__OLIV_CSP_VIOLATIONS__ || [],
  }));
  assert.equal(afterReload.records[0].sha256, beforeReload.records[0].sha256);
  assert.equal(afterReload.ville.mValue, beforeReload.ville.mValue);
  markPhase('desktopChecks');

  // Zero browser calls to Squiggle, zero console errors, zero pageerrors, zero CSP violations
  const squiggleCalls = externalUrls.filter((u) =>
    u.includes('squiggle.com.au'),
  );
  assert.equal(
    squiggleCalls.length,
    0,
    'Browser must NEVER fetch api.squiggle.com.au directly',
  );
  cspViolations.push(...afterReload.csp);
  assert.deepEqual(
    cspViolations,
    [],
    `Unexpected CSP violations: ${JSON.stringify(cspViolations)}`,
  );
  assert.deepEqual(
    pageErrors,
    [],
    `Unexpected pageerrors: ${JSON.stringify(pageErrors)}`,
  );
  assert.deepEqual(
    consoleErrors,
    [],
    `Unexpected console errors: ${JSON.stringify(consoleErrors)}`,
  );

  const chromeWallMs = Math.round(performance.now() - tChrome0);
  // Emit structured metrics summary for STAGE30_RC1_SANDBOX_DRYRUN_REPORT.md
  console.log(
    '[STAGE30_SANDBOX_METRICS]',
    JSON.stringify({
      chromeWallMs,
      phaseMs,
      reloadWallMs,
      latenciesMs: latencies,
      desktopClosedRects: desktopClosed.rects,
      mobileClosedRects: mobileClosed.rects,
      flightRecord,
      scriptoriumSha256: afterReload.records[0].sha256,
      villeAfterReload: afterReload.ville,
    }),
  );
});
