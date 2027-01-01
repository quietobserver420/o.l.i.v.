/**
 * Stage 3.0 — Authenticated Chronos & Ophis API Routes + Zero-Touch Chat
 * Enrichment Middleware (`server/oliv/chronosRoutes.mjs`).
 *
 * Security & Isolation Guarantees:
 *  - Every `/api/oliv/chronos/*` route sits strictly behind `cloudAuthGate.mjs`
 *    (strict HTTP 401 before CPU work when `OLIV_ACCESS_KEY` / Cloud Run auth
 *    is active) AND enforces defense-in-depth `sameSiteGated` + verified auth
 *    checks internally.
 *  - Zero `.gev-cache/` dependency: reads ONLY Git-tracked stateless seeds in
 *    `server/oliv/ophis/data/`.
 *  - Zero edits to `server/providers/gemini.js`: enriches Chronos-related
 *    `/api/gemini/chat` requests strictly via a pre-handler body-replay
 *    middleware registered inside `olivServerPlugin`.
 *  - Server-side `GET /api/oliv/chronos/afl-fixtures` uses the neutral
 *    `User-Agent: OLIV-Planetary-Engine/3.0 (+https://github.com/quietobserver420/o.l.i.v.)`
 *    with `>= 15 min` (`900s`) server + Upstash Redis TTL cache — ZERO browser
 *    requests to `api.squiggle.com.au`.
 */

import { performance } from 'node:perf_hooks';
import { readRequestBody } from '../providers/common/request.js';
import { sameSiteGated } from '../providers/common/same-site.js';
import {
  OLIV_CLOUD_AUTH_VERIFIED,
  isAuthGateEnabled,
} from './cloudAuthGate.mjs';
import { inspectCloudRunEnvKeys } from './diagnosticsRoutes.mjs';
import { evaluateMidpointVerifierPayload } from './ophis/midpointVerifier.mjs';
import { classifyMsrfSixFilters } from './ophis/msrf631Hierarchy.mjs';
import { evaluateVilleEProcess } from './ophis/onlineRiskLaws.mjs';
import {
  DIURNAL_CUTOFF_MODES,
  MILLIS_PER_DAY,
  OPH_CONTAINER_LAYERS,
  OPERATION_PROFILES,
  SCORING_SYSTEMS,
  VORTEX_TOLERANCE_MODES,
  buildLayeredOphContainer,
  evaluateOpposingSmallMsrfCaution,
  fromUtcDayNumber,
  normalizeVenueDiurnalDate,
  parseOphContainer,
  runGenuineOphisV12,
  toUtcDayNumber,
  validateOphContainerLayer,
} from './ophis/ophisEngine.mjs';
import {
  DORMANT_HYPOTHESIS_VAULT,
  EPISTEMIC_BADGES,
  MACRO_8_ASSET_HOLD_METRICS,
  MATH_REGIMES,
  NECROPOLIS_ARCHIVE,
  classifyChronosRegime,
  evaluateRegime1Chronicon,
  evaluateRegime2GeophysicsSpace,
  evaluateRegime3SportsMatchup,
  evaluateRegime4MacroDcaAndOperator,
  getSportsDirectory,
  loadSealedManifest,
  loadSportsTeamStateSeed,
  routeSituationMathQuery,
} from './ophis/situationMathRouter.mjs';
import {
  solveBackwardFromAnchorX1,
  solveBackwardFromAnchorX2,
} from './ophis/zInversionSolver.mjs';
import {
  createUpstashCache,
  isUpstashConfigured,
  sanitizeEnvSecret,
} from './upstashCache.mjs';
import { evaluateH3MultiDomainConvergence } from './anomalies/convergencePredictor.mjs';
import { loadReferenceCatalogs } from './archives/archiveRoutes.mjs';
import {
  CANONICAL_HOLOFLECTIVE_SUM_PAIRS,
  EPICENTER_LATTICE_14,
  IMMORTAL_LOOP_2178,
  RESET_TAXONOMY,
  SIMULACRUM_SYLLABUS_SPINE,
  computeForwardHolofractalProjection,
  computePiecewiseBaktunClock,
  evaluateOphisYearUnitMode,
  evaluatePalindromicWaveInterference,
  getCanonicalHoloflectiveSummary,
  getMsrf631ReversibleExtraPairs,
  lookupHoloflectiveSum,
} from './ophis/simulacrumMath.mjs';

export const OLIV_PLANETARY_UA =
  'OLIV-Planetary-Engine/3.0 (+https://github.com/quietobserver420/o.l.i.v.)';

const AFL_FIXTURES_TTL_SECONDS = 900; // >= 15 minutes
const LIVE_RADAR_DELTA_TTL_MS = 120_000; // 2 minutes for live USGS/NOAA delta
const VAULT_SYNC_TTL_SECONDS = 2_592_000; // 30 days under oliv:cache:*
const MAX_JSON_BODY_BYTES = 256 * 1024;
const NOAA_SCALES_URL =
  'https://services.swpc.noaa.gov/products/noaa-scales.json';

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  if (res.destroyed || res.writableEnded) return;
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, v);
  }
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req, maxBytes = MAX_JSON_BODY_BYTES) {
  const raw = await readRequestBody(req, maxBytes);
  if (!raw || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    const err = new Error('Invalid JSON request payload');
    err.statusCode = 400;
    throw err;
  }
}

function buildOfflineAflRoundFallback(year, round) {
  const seed = loadSportsTeamStateSeed();
  const aflClubs = seed.byLeague.get('AFL') || [];
  const fixtures = [];
  const tomorrow = new Date(Date.now() + 86_400_000);
  const baseDate = tomorrow.toISOString().slice(0, 10);
  for (let i = 0; i + 1 < aflClubs.length; i += 2) {
    const h = aflClubs[i];
    const a = aflClubs[i + 1];
    fixtures.push({
      id: `fallback-${year}-r${round || 1}-${i / 2 + 1}`,
      year,
      round: round || 1,
      date: baseDate,
      localTime: '19:30',
      homeTeam: h.name,
      awayTeam: a.name,
      venue: h.venue.name,
      indoor: h.venue.indoor,
      complete: 0,
      source: 'OFFLINE_SCHEDULE_FALLBACK',
    });
  }
  return fixtures;
}

/**
 * Evaluate a 3-Layer `.oph` container (`OBJECTIVE_EVENT`, `OBJECTIVE_MARKET`,
 * generic `SUBJECTIVE_OPERATOR`) in genuine Ophis v12 with 631-MSRF 6-Filter
 * tags, Small-MSRF `<= 45` `0.5x` caution, `-1.5h` venue diurnal sunset shift,
 * and optional backward `Z-Inversion`.
 */
export function evaluateChronosOphisPayload(body = {}) {
  const t0 = performance.now();
  const mode = String(body.mode || 'FORWARD').toUpperCase();
  const vortexToleranceMode =
    body.vortexToleranceMode === VORTEX_TOLERANCE_MODES.V12_LEGACY_IEEE754
      ? VORTEX_TOLERANCE_MODES.V12_LEGACY_IEEE754
      : VORTEX_TOLERANCE_MODES.EXACT_INTEGER_TENTHS;
  const scoringSystem =
    body.scoringSystem === SCORING_SYSTEMS.LTE_V7 ||
    body.scoringSystem === 'LTE_V7'
      ? SCORING_SYSTEMS.LTE_V7
      : SCORING_SYSTEMS.GTE_V8;
  const profile =
    OPERATION_PROFILES[body.profile] || OPERATION_PROFILES.V12_DEFAULT_16;
  const layer =
    OPH_CONTAINER_LAYERS[body.layer] || OPH_CONTAINER_LAYERS.OBJECTIVE_EVENT;

  // Backward Z-Inversion Workbench mode
  if (mode === 'Z_INVERSION') {
    const targetDate = String(body.targetDate || '').trim();
    const anchorX2 = body.anchorX2 ? String(body.anchorX2).trim() : null;
    const anchorX1 = body.anchorX1 ? String(body.anchorX1).trim() : null;
    const maxY = Math.max(
      10,
      Math.min(2559, Number.parseInt(body.maxY ?? '2559', 10) || 2559),
    );
    if (!targetDate) {
      return {
        ok: false,
        error: 'targetDate (YYYY-MM-DD) is required for Z_INVERSION mode.',
      };
    }
    const solved = anchorX2
      ? solveBackwardFromAnchorX2(targetDate, anchorX2, { profile, maxY })
      : anchorX1
        ? solveBackwardFromAnchorX1(targetDate, anchorX1, { profile })
        : solveBackwardFromAnchorX2(
            targetDate,
            fromUtcDayNumber(toUtcDayNumber(targetDate) - 7),
            { profile, maxY },
          );
    const msrfTags = solved.solutions.slice(0, 60).map((s) => ({
      ...s,
      sixFilters: classifyMsrfSixFilters(s.yDays),
    }));
    return {
      ok: true,
      mode: 'Z_INVERSION',
      profile,
      vortexToleranceMode,
      epistemicBadge: EPISTEMIC_BADGES.VERIFIED_ARITHMETIC_IDENTITY,
      targetDate: solved.targetDate,
      anchorX2: solved.anchorX2 ?? null,
      anchorX1: solved.anchorX1 ?? null,
      solutionCount: solved.solutions.length,
      uniqueDates: solved.uniqueDates.slice(0, 80),
      solutions: msrfTags,
      latencyMs: Math.round((performance.now() - t0) * 1000) / 1000,
    };
  }

  // True Year-Unit `1 Axial Rotation = 1 Year` Fractal Year Scale Mode
  const isYearUnitMode =
    body.yearUnitMode === true ||
    String(body.unitScale || '').toUpperCase() === 'YEAR_UNIT';
  if (isYearUnitMode && mode !== 'Z_INVERSION') {
    const rawInputs = Array.isArray(body.years)
      ? body.years
      : Array.isArray(body.dates)
        ? body.dates
        : Array.isArray(body.tracks) && Array.isArray(body.tracks[0]?.dates)
          ? body.tracks[0].dates
          : [];
    const yrRes = evaluateOphisYearUnitMode({
      inputs: rawInputs,
      name: String(body.name || 'O.L.I.V. Year-Unit Fractal Container').trim(),
      layer,
      referenceNow: body.referenceNow ?? null,
    });
    return {
      ...yrRes,
      epistemicBadge: EPISTEMIC_BADGES.VERIFIED_ARITHMETIC_IDENTITY,
      vortexToleranceMode,
      scoringSystem,
      profile,
      latencyMs: Math.round((performance.now() - t0) * 1000) / 1000,
    };
  }

  // Forward 3-Layer .oph Container Evaluation
  let parsedTracks = [];
  let containerName = String(body.name || 'O.L.I.V. Chronos Container').trim();
  if (typeof body.rawOphText === 'string' && body.rawOphText.trim()) {
    const parsed = parseOphContainer(body.rawOphText);
    parsedTracks = parsed.tracks || [];
    if (parsed.name) containerName = parsed.name;
  } else if (Array.isArray(body.tracks) && body.tracks.length > 0) {
    parsedTracks = body.tracks.map((tr, i) => ({
      name: String(tr.name || `Track ${i + 1}`),
      dates: Array.isArray(tr.dates) ? tr.dates.filter(Boolean) : [],
    }));
  } else if (Array.isArray(body.dates) && body.dates.length > 0) {
    parsedTracks = [
      {
        name: String(body.trackName || 'Primary Event Track'),
        dates: body.dates.filter(Boolean),
      },
    ];
  }

  const evalDate = String(
    body.evaluationDate ||
      fromUtcDayNumber(Math.floor(Date.now() / MILLIS_PER_DAY)),
  ).trim();

  // Optional -1.5h venue diurnal sunset shift applied to dated timestamps
  const venue =
    body.venue && typeof body.venue === 'object' ? body.venue : null;
  const applySunsetShift = Boolean(body.applyVenueSunsetShift && venue);
  const normalizeDates = (rawDates) =>
    rawDates.map((d) => {
      const s = String(d).trim();
      if (applySunsetShift && /^\d{4}-\d{2}-\d{2}/.test(s)) {
        const civilDate = s.slice(0, 10);
        const localTime = /^\d{2}:\d{2}/.test(s.slice(11, 16))
          ? s.slice(11, 16)
          : body.localTime || '19:30';
        const norm = normalizeVenueDiurnalDate({
          civilDate,
          localTime,
          lat: Number(venue.lat) || -34.9285,
          lon: Number(venue.lon) || 138.6007,
          timezone: venue.tz || 'Australia/Adelaide',
          cutoffMode: DIURNAL_CUTOFF_MODES.MINUS_1_5H,
        });
        return norm.effectiveDate;
      }
      return s.slice(0, 10);
    });

  const normalizedTracks = parsedTracks.map((tr) => {
    const dates = normalizeDates(tr.dates);
    if (
      layer === OPH_CONTAINER_LAYERS.SUBJECTIVE_OPERATOR &&
      body.autoAnchorEvaluationDate !== false &&
      dates.length > 0 &&
      dates[dates.length - 1] !== evalDate
    ) {
      dates.push(evalDate);
    }
    return { name: tr.name, dates };
  });

  const container = buildLayeredOphContainer({
    layer,
    name: containerName,
    evaluationDate: evalDate,
    tracks: normalizedTracks,
  });
  const validation = validateOphContainerLayer(container);

  const primaryDates = normalizedTracks[0]?.dates || [];
  if (primaryDates.length < 2) {
    return {
      ok: false,
      error: 'At least 2 historical X-dates (YYYY-MM-DD) are required.',
      validation,
    };
  }

  const filters = {
    f1OnlyVortex: Boolean(body.filters?.f1OnlyVortex),
    f2OnlyNonVortex: Boolean(body.filters?.f2OnlyNonVortex),
    f3MinScore: Number(body.filters?.f3MinScore) || 0,
    f4MinHits: Number(body.filters?.f4MinHits) || 0,
    f5OnlyLunar: Boolean(body.filters?.f5OnlyLunar),
    f6OnlyEclipse: Boolean(body.filters?.f6OnlyEclipse),
    f7OnlyLeapYear: Boolean(body.filters?.f7OnlyLeapYear),
    f8MsrfRequired: Boolean(body.filters?.f8MsrfRequired),
  };

  const targetWindowDays = body.targetDate
    ? new Set([toUtcDayNumber(body.targetDate)])
    : null;

  const v12 = runGenuineOphisV12({
    dates: primaryDates,
    profile,
    scoringSystem,
    vortexToleranceMode,
    filters,
    ...(targetWindowDays ? { targetDayNumbers: targetWindowDays } : {}),
  });

  const sortedPrimaryDates = [...primaryDates]
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d)))
    .sort();
  const xLatestDate =
    sortedPrimaryDates.length > 0
      ? sortedPrimaryDates[sortedPrimaryDates.length - 1]
      : null;
  const xLatestDayNum = xLatestDate ? toUtcDayNumber(xLatestDate) : null;

  const topHits = (v12.processed || []).slice(0, 48).map((hit) => {
    const msrfNumbers = Array.isArray(hit.msrfNumbers) ? hit.msrfNumbers : [];
    const sixFilterTags = msrfNumbers.map((num) => ({
      number: num,
      ...classifyMsrfSixFilters(num),
    }));
    const hitDate = hit.date || fromUtcDayNumber(hit.dayNum ?? hit.dayNumber);
    const hitDayNum = Number.isFinite(hit.dayNumber)
      ? hit.dayNumber
      : toUtcDayNumber(hitDate);
    const msrfMatches = Array.isArray(hit.msrfMatches) ? hit.msrfMatches : [];
    const provList = [];
    for (const m of msrfMatches.slice(0, 2)) {
      const zRot = Number(m.rotationCountZ);
      if (Number.isFinite(zRot) && zRot > 0) {
        const anchorDate = fromUtcDayNumber(hitDayNum - Math.round(zRot));
        provList.push(
          `From ${anchorDate}→${hitDate} (+${Math.round(zRot)}d, MSRF ${m.msrfNumber} ${m.category || ''})`.trim(),
        );
      }
    }
    if (
      provList.length === 0 &&
      xLatestDate &&
      Number.isFinite(xLatestDayNum)
    ) {
      const deltaFromLatest = hitDayNum - xLatestDayNum;
      const sign = deltaFromLatest >= 0 ? '+' : '';
      provList.push(
        `From X_last=${xLatestDate} (${sign}${deltaFromLatest}d): ${hit.opHits ?? hit.hitCount} v12 ops → ${hitDate}`,
      );
    }
    const formulaProvenance = [...new Set(provList)];
    return {
      date: hitDate,
      afterLatestX: xLatestDayNum === null ? true : hitDayNum > xLatestDayNum,
      score: hit.score,
      hitCount: hit.hitCount,
      msrfHits: hit.msrfHits,
      msrfNumbers,
      sixFilterTags,
      formulaProvenance,
      primaryProvenance: formulaProvenance[0] || '',
      hasTierVIIApex: Boolean(hit.hasTierVIIApex),
      lunarMatch: Boolean(hit.lunarMatch),
      eclipseMatch: Boolean(hit.eclipseMatch),
    };
  });

  // Opposing Small-MSRF (<= 45) 0.5x Caution preview when 2 tracks provided
  const primaryMsrf = topHits.flatMap((h) => h.msrfNumbers);
  let opposingMsrf = Array.isArray(body.opposingMsrfNumbers)
    ? body.opposingMsrfNumbers.map(Number).filter(Number.isFinite)
    : [];
  if (opposingMsrf.length === 0 && normalizedTracks[1]?.dates?.length >= 2) {
    const oppRes = runGenuineOphisV12({
      dates: normalizedTracks[1].dates,
      profile,
      scoringSystem,
      vortexToleranceMode,
      ...(targetWindowDays ? { targetDayNumbers: targetWindowDays } : {}),
    });
    opposingMsrf = (oppRes.processed || [])
      .slice(0, 10)
      .flatMap((h) => h.msrfNumbers || []);
  }
  const smallMsrfCaution = evaluateOpposingSmallMsrfCaution({
    favoredSide: 'HOME',
    homeMsrfNumbers: primaryMsrf,
    awayMsrfNumbers: opposingMsrf,
  });

  return {
    ok: true,
    mode: 'FORWARD',
    layer,
    epistemicBadge:
      layer === OPH_CONTAINER_LAYERS.SUBJECTIVE_OPERATOR
        ? EPISTEMIC_BADGES.COMPETING_HYPOTHESIS
        : EPISTEMIC_BADGES.VERIFIED_ARITHMETIC_IDENTITY,
    profile,
    scoringSystem,
    vortexToleranceMode,
    applyVenueSunsetShift: applySunsetShift,
    filters,
    validation,
    container,
    xCount: primaryDates.length,
    xLatestDate,
    totalProjectedDates: v12.processed?.length ?? 0,
    topHits,
    smallMsrfCaution,
    latencyMs: Math.round((performance.now() - t0) * 1000) / 1000,
  };
}

/**
 * Create the `/api/oliv/chronos/*` middleware router.
 *
 * Mounted at `/api/oliv/chronos` inside `olivServerPlugin` (which runs AFTER
 * `cloudAuthGate.mjs` in `cloudrunServer.mjs`).
 */
export function createChronosRoutesMiddleware({
  env = () => process.env,
  fetchImpl = (...args) => globalThis.fetch(...args),
  upstashCache = null,
  anomalyScanner = null,
} = {}) {
  const cache = upstashCache || createUpstashCache({ env, fetchImpl });
  const memoryAflCache = new Map();
  let memoryLiveDelta = null;

  const handler = async (req, res) => {
    const currentEnv = env();
    // Defense-in-depth auth guard (cloudAuthGate already blocks unauthenticated /api/* with 401)
    if (isAuthGateEnabled(currentEnv) && !req[OLIV_CLOUD_AUTH_VERIFIED]) {
      return sendJson(res, 401, {
        error: 'Authentication required',
        code: 'OLIV_AUTH_REQUIRED',
      });
    }

    const rawUrl = String(req.url || '/');
    const parsedUrl = new URL(rawUrl, 'http://localhost');
    const pathname = parsedUrl.pathname.replace(/\/+$/, '') || '/';
    const method = String(req.method || 'GET').toUpperCase();

    try {
      // 0. GET /api/oliv/chronos/health
      if (pathname === '/health') {
        if (method !== 'GET') {
          res.setHeader('Allow', 'GET');
          return sendJson(res, 405, { error: 'Method not allowed' });
        }
        const manifest = loadSealedManifest();
        const envKeys = inspectCloudRunEnvKeys(currentEnv);
        return sendJson(res, 200, {
          ok: true,
          stage: '3.0.2',
          canonicalProductionEngineCount:
            manifest.canonicalProductionEngineCount,
          stateless: true,
          gevCacheDependency: false,
          envKeys,
          providerKeysConfigured: {
            openSkyOAuth: Boolean(
              envKeys.OPENSKY_CLIENT_ID && envKeys.OPENSKY_CLIENT_SECRET,
            ),
            openWatersApiKey: envKeys.OPENWATERS_API_KEY,
            geminiApiKey: envKeys.GEMINI_API_KEY,
            firmsMapKey: envKeys.FIRMS_MAP_KEY,
            upstashRedis: isUpstashConfigured(currentEnv),
            cesiumIonToken: envKeys.CESIUM_ION_TOKEN,
            tomtomApiKey: envKeys.TOMTOM_API_KEY,
            mapillaryClientToken: envKeys.MAPILLARY_CLIENT_TOKEN,
            openAqApiKey: envKeys.OPENAQ_API_KEY,
          },
        });
      }

      // 1. GET /api/oliv/chronos/manifest
      if (pathname === '/manifest') {
        if (method !== 'GET') {
          res.setHeader('Allow', 'GET');
          return sendJson(res, 405, { error: 'Method not allowed' });
        }
        const manifest = loadSealedManifest();
        const seed = loadSportsTeamStateSeed();
        const directory = getSportsDirectory();
        return sendJson(res, 200, {
          ok: true,
          schemaVersion: 'oliv.stage301.chronos_manifest.v1',
          stage: '3.0.1',
          sealedAt: manifest.sealedAt,
          canonicalProductionEngineCount:
            manifest.canonicalProductionEngineCount,
          canonicalProductionEngines: manifest.canonicalProductionEngines,
          supersededAndDemotedProtocols: manifest.supersededAndDemotedProtocols,
          experimentalOptInEngines: Object.values(seed.engines || {}).filter(
            (e) => e.productionBadge === 'EXPERIMENTAL_OPT_IN',
          ),
          onlineRiskLaws: {
            ville: {
              name: "Ville's Anytime-Valid Logit-Offset Martingale e-Process",
              promotionThresholdM: 20.0,
              decayQuarantineThresholdM: 0.05,
              logSpaceClamp: [-50, 50],
              pushNeutrality: 'deltaLogM === 0.0 (LR = 1.0)',
            },
            bakerMcHale: {
              name: 'Baker-McHale (2013) Uncertainty-Shrunk Kelly',
              nonPositiveEvFirstGate: true,
              defaultKellyFraction: 0.25,
              hardSingleMatchCapUnits: 3.0,
            },
            splitConformal: {
              name: 'Vovk-Shafer Split Conformal Intervals',
              coverages: [0.8, 0.9],
              nonNegativeGameTotalsClip: true,
            },
          },
          engineCalibration: seed.engines,
          conformalQuantiles: seed.conformal,
          frozenDiscoveryDispersion: manifest.frozenDiscoveryDispersion,
          macroHoldoutSummary: MACRO_8_ASSET_HOLD_METRICS,
          sportsDirectory: directory,
          dormantVault: DORMANT_HYPOTHESIS_VAULT,
          necropolis: NECROPOLIS_ARCHIVE,
          upstashConfigured: isUpstashConfigured(currentEnv),
        });
      }

      // 2. POST /api/oliv/chronos/route-query
      if (pathname === '/route-query') {
        if (method !== 'POST') {
          res.setHeader('Allow', 'POST');
          return sendJson(res, 405, { error: 'Method not allowed' });
        }
        const body = await readJsonBody(req);
        const routed = await routeSituationMathQuery({
          query: body.query || '',
          regime: body.regime || null,
          payload: body.payload || {},
          nowUtcMs: Number.isFinite(Number(body.nowUtcMs))
            ? Number(body.nowUtcMs)
            : Date.now(),
        });
        return sendJson(res, 200, routed);
      }

      // 3. POST /api/oliv/chronos/ophis-eval
      if (pathname === '/ophis-eval') {
        if (method !== 'POST') {
          res.setHeader('Allow', 'POST');
          return sendJson(res, 405, { error: 'Method not allowed' });
        }
        const body = await readJsonBody(req);
        const result = evaluateChronosOphisPayload(body);
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      // 4. POST /api/oliv/chronos/sports-scanner
      if (pathname === '/sports-scanner') {
        if (method !== 'POST') {
          res.setHeader('Allow', 'POST');
          return sendJson(res, 405, { error: 'Method not allowed' });
        }
        const t0 = performance.now();
        const body = await readJsonBody(req);
        const result = evaluateRegime3SportsMatchup(body);
        return sendJson(res, result.error ? 400 : 200, {
          ok: !result.error,
          latencyMs: Math.round((performance.now() - t0) * 1000) / 1000,
          ...result,
        });
      }

      // 5. GET /api/oliv/chronos/afl-fixtures (Server-side cached Squiggle proxy >= 15 min)
      if (pathname === '/afl-fixtures') {
        if (method !== 'GET') {
          res.setHeader('Allow', 'GET');
          return sendJson(res, 405, { error: 'Method not allowed' });
        }
        const year =
          Number.parseInt(parsedUrl.searchParams.get('year') || '', 10) ||
          new Date().getUTCFullYear();
        const roundRaw = parsedUrl.searchParams.get('round');
        const round = roundRaw ? Number.parseInt(roundRaw, 10) : null;
        const cacheKey = `chronos:afl-fixtures:${year}:${round ?? 'all'}`;
        const nowMs = Date.now();

        // 1. In-memory TTL check (>= 15 min)
        const memHit = memoryAflCache.get(cacheKey);
        if (memHit && memHit.expiresAt > nowMs) {
          return sendJson(res, 200, {
            ...memHit.payload,
            cacheStatus: 'MEMORY_HIT',
          });
        }

        // 2. Upstash Redis TTL check
        if (cache.isEnabled()) {
          const redisHit = await cache.getJson(cacheKey);
          if (redisHit && Array.isArray(redisHit.fixtures)) {
            memoryAflCache.set(cacheKey, {
              expiresAt: nowMs + AFL_FIXTURES_TTL_SECONDS * 1000,
              payload: redisHit,
            });
            return sendJson(res, 200, {
              ...redisHit,
              cacheStatus: 'UPSTASH_HIT',
            });
          }
        }

        // 3. Server-only fetch to Squiggle with neutral OLIV-Planetary-Engine/3.0 UA
        let fixtures = null;
        let source = 'SQUIGGLE_SERVER_PROXY';
        const allowNetwork =
          currentEnv.OLIV_STATELESS_NO_CACHE !== '1' &&
          parsedUrl.searchParams.get('offline') !== '1';
        if (allowNetwork && typeof fetchImpl === 'function') {
          try {
            const sqUrl = `https://api.squiggle.com.au/?q=games;year=${year}${
              round ? `;round=${round}` : ''
            };format=json`;
            const resp = await fetchImpl(sqUrl, {
              headers: {
                'User-Agent': OLIV_PLANETARY_UA,
                Accept: 'application/json',
              },
              signal: AbortSignal.timeout(3000),
            });
            if (resp.ok) {
              const data = await resp.json();
              const games = Array.isArray(data?.games) ? data.games : [];
              fixtures = games.slice(0, 60).map((g) => ({
                id: g.id,
                year: g.year,
                round: g.round,
                date: String(g.localtime || g.date || '').slice(0, 10),
                localTime:
                  String(g.localtime || g.date || '').slice(11, 16) || '19:30',
                homeTeam: g.hteam,
                awayTeam: g.ateam,
                venue: g.venue || '',
                complete: g.complete ?? 0,
                homeScore: g.hscore ?? null,
                awayScore: g.ascore ?? null,
              }));
            }
          } catch {
            fixtures = null;
          }
        }

        if (!fixtures || fixtures.length === 0) {
          fixtures = buildOfflineAflRoundFallback(year, round);
          source = 'OFFLINE_SCHEDULE_FALLBACK';
        }

        const payload = {
          ok: true,
          year,
          round,
          source,
          ttlSeconds: AFL_FIXTURES_TTL_SECONDS,
          userAgentPolicy: OLIV_PLANETARY_UA,
          browserDirectCallsAllowed: false,
          count: fixtures.length,
          fixtures,
        };
        memoryAflCache.set(cacheKey, {
          expiresAt: nowMs + AFL_FIXTURES_TTL_SECONDS * 1000,
          payload,
        });
        if (cache.isEnabled() && source === 'SQUIGGLE_SERVER_PROXY') {
          await cache.setJson(cacheKey, payload, AFL_FIXTURES_TTL_SECONDS);
        }
        return sendJson(res, 200, { ...payload, cacheStatus: 'MISS' });
      }

      // 6. GET /api/oliv/chronos/live-radar
      if (pathname === '/live-radar') {
        if (method !== 'GET') {
          res.setHeader('Allow', 'GET');
          return sendJson(res, 405, { error: 'Method not allowed' });
        }
        const wantLive =
          parsedUrl.searchParams.get('live') === '1' &&
          currentEnv.OLIV_STATELESS_NO_CACHE !== '1';
        const topAlertLimit = Math.max(
          5,
          Math.min(
            50,
            Number.parseInt(parsedUrl.searchParams.get('limit') || '25', 10) ||
              25,
          ),
        );
        const nowMs = Date.now();
        if (
          wantLive &&
          memoryLiveDelta &&
          memoryLiveDelta.expiresAt > nowMs &&
          memoryLiveDelta.limit === topAlertLimit
        ) {
          return sendJson(res, 200, {
            ok: true,
            cacheStatus: 'LIVE_DELTA_TTL_HIT',
            ...memoryLiveDelta.payload,
          });
        }

        const radar = await evaluateRegime2GeophysicsSpace({
          nowUtcMs: nowMs,
          fetchLive: wantLive,
          timeoutMs: 2500,
          topAlertLimit,
        });

        // Optional NOAA SWPC scales status when live=1
        let noaaScales = null;
        if (wantLive && typeof fetchImpl === 'function') {
          try {
            const resp = await fetchImpl(NOAA_SCALES_URL, {
              headers: { 'User-Agent': OLIV_PLANETARY_UA },
              signal: AbortSignal.timeout(2000),
            });
            if (resp.ok) {
              const sc = await resp.json();
              noaaScales = sc?.['0'] || null;
            }
          } catch {
            noaaScales = null;
          }
        }

        const payload = {
          ...radar,
          noaaScales,
        };
        if (wantLive) {
          memoryLiveDelta = {
            expiresAt: nowMs + LIVE_RADAR_DELTA_TTL_MS,
            limit: topAlertLimit,
            payload,
          };
        }
        return sendJson(res, 200, { ok: true, ...payload });
      }

      // 7. POST /api/oliv/chronos/macro-chronicon
      if (pathname === '/macro-chronicon') {
        if (method !== 'POST') {
          res.setHeader('Allow', 'POST');
          return sendJson(res, 405, { error: 'Method not allowed' });
        }
        const t0 = performance.now();
        const body = await readJsonBody(req);
        const year = Number.isFinite(Number(body.year))
          ? Math.trunc(Number(body.year))
          : 2040;
        const chronicon = evaluateRegime1Chronicon({
          year,
          dateA: body.dateA ?? null,
          dateB: body.dateB ?? null,
          calendarRegime: body.calendarRegime ?? 'REFORM_1582',
        });
        const macroDca = evaluateRegime4MacroDcaAndOperator({
          asset: body.asset || 'GOLD',
          returns: body.returns ?? null,
          prices: body.prices ?? null,
          year,
          operatorContainer: body.operatorContainer ?? null,
          targetDate: body.targetDate,
        });
        return sendJson(res, 200, {
          ok: true,
          latencyMs: Math.round((performance.now() - t0) * 1000) / 1000,
          chronicon,
          macroDca,
        });
      }

      // 8. GET & POST /api/oliv/chronos/vault-sync
      if (pathname === '/vault-sync') {
        const scope = String(
          parsedUrl.searchParams.get('scope') || 'default',
        ).replace(/[^a-zA-Z0-9_-]/g, '');
        const key = `chronos:vault:${scope || 'default'}`;

        if (method === 'GET') {
          if (!cache.isEnabled()) {
            return sendJson(res, 200, {
              ok: true,
              synced: false,
              mode: 'local-only',
              scope,
              snapshot: null,
            });
          }
          const snapshot = await cache.getJson(key);
          return sendJson(res, 200, {
            ok: true,
            synced: true,
            mode: 'upstash-redis',
            scope,
            snapshot,
          });
        }

        if (method === 'POST') {
          const body = await readJsonBody(req, 512 * 1024);
          const recordsCount = Array.isArray(body.scriptorium)
            ? body.scriptorium.length
            : Array.isArray(body.ophContainers)
              ? body.ophContainers.length
              : 0;
          if (!cache.isEnabled()) {
            return sendJson(res, 200, {
              ok: true,
              synced: false,
              mode: 'local-only',
              scope,
              savedCount: recordsCount,
            });
          }
          const stored = await cache.setJson(
            key,
            {
              updatedAt: new Date().toISOString(),
              ophContainers: Array.isArray(body.ophContainers)
                ? body.ophContainers.slice(0, 100)
                : [],
              scriptorium: Array.isArray(body.scriptorium)
                ? body.scriptorium.slice(0, 500)
                : [],
            },
            VAULT_SYNC_TTL_SECONDS,
          );
          return sendJson(res, 200, {
            ok: true,
            synced: stored,
            mode: stored ? 'upstash-redis' : 'local-only',
            scope,
            savedCount: recordsCount,
          });
        }

        res.setHeader('Allow', 'GET, POST');
        return sendJson(res, 405, { error: 'Method not allowed' });
      }

      // 9. POST /api/oliv/chronos/ville-eval (Scriptorium online e-Process check)
      if (pathname === '/ville-eval') {
        if (method !== 'POST') {
          res.setHeader('Allow', 'POST');
          return sendJson(res, 405, { error: 'Method not allowed' });
        }
        const body = await readJsonBody(req);
        const result = evaluateVilleEProcess(
          Array.isArray(body.records) ? body.records : [],
          {
            defaultDeltaEta: Number.isFinite(Number(body.defaultDeltaEta))
              ? Number(body.defaultDeltaEta)
              : 0.15,
          },
        );
        return sendJson(res, 200, { ok: true, ...result });
      }

      // 10. POST /api/oliv/chronos/verify-midpoints (Phase 3B.1 Dual-Epoch & Macro Anchors)
      if (pathname === '/verify-midpoints') {
        if (method !== 'POST') {
          res.setHeader('Allow', 'POST');
          return sendJson(res, 405, { error: 'Method not allowed' });
        }
        const t0 = performance.now();
        const body = await readJsonBody(req);
        const result = evaluateMidpointVerifierPayload(body);
        return sendJson(res, 200, {
          ...result,
          latencyMs: Math.round((performance.now() - t0) * 1000) / 1000,
        });
      }

      // 11. POST /api/oliv/chronos/simulacrum-eval (Phase 3B.2 63-Pair Holoflective, Oct-2046 Baktun, T'=2E-T & N=1,000 Permutation Null)
      if (pathname === '/simulacrum-eval') {
        if (method !== 'POST') {
          res.setHeader('Allow', 'POST');
          return sendJson(res, 405, { error: 'Method not allowed' });
        }
        const t0 = performance.now();
        const body = await readJsonBody(req);
        const catalogs = loadReferenceCatalogs();
        const forwardYear = Number.isFinite(Number(body.forwardYear))
          ? Number(body.forwardYear)
          : 2040;
        const requestedEpicenters =
          Array.isArray(body.epicenters) && body.epicenters.length > 0
            ? body.epicenters
            : EPICENTER_LATTICE_14;
        const waveInterference = evaluatePalindromicWaveInterference({
          forwardYear,
          epicenters: requestedEpicenters,
          customEpicenter: body.customEpicenter ?? null,
          catalogNodes: catalogs.nodes || [],
          toleranceYears: Number(body.toleranceYears) || 2.0,
          runPermutationNull: body.runPermutationNull !== false,
          permutations: Number(body.permutations) || 1000,
          seed: Number(body.seed) || 2046,
        });
        const baktunClock = computePiecewiseBaktunClock({
          currentYear: Number.isFinite(Number(body.currentYear))
            ? Number(body.currentYear)
            : null,
        });
        const lookupNumber =
          body.lookupNumber !== undefined && body.lookupNumber !== null
            ? lookupHoloflectiveSum(body.lookupNumber)
            : null;
        const holofractalProjection =
          body.projection && typeof body.projection === 'object'
            ? computeForwardHolofractalProjection(body.projection)
            : body.x1 && body.x2
              ? computeForwardHolofractalProjection({
                  x1: body.x1,
                  x2: body.x2,
                  mode: body.projectionMode || body.mode || 'DAYS',
                })
              : null;

        return sendJson(res, 200, {
          ok: true,
          epistemicBadge: EPISTEMIC_BADGES.VERIFIED_ARITHMETIC_IDENTITY,
          zeroLlmMentalMath: true,
          holoflectiveCatalog: {
            ...getCanonicalHoloflectiveSummary(),
            pairs:
              body.includeFullCatalog === true
                ? CANONICAL_HOLOFLECTIVE_SUM_PAIRS
                : undefined,
            msrf631ExtraPairs:
              body.includeFullCatalog === true
                ? getMsrf631ReversibleExtraPairs().pairs
                : undefined,
            immortalLoop: IMMORTAL_LOOP_2178,
          },
          lookupNumber,
          holofractalProjection,
          baktunClock,
          resetTaxonomy: RESET_TAXONOMY,
          syllabusSpine: SIMULACRUM_SYLLABUS_SPINE,
          epicenterLattice: EPICENTER_LATTICE_14,
          waveInterference,
          latencyMs: Math.round((performance.now() - t0) * 1000) / 1000,
        });
      }

      // 12. POST /api/oliv/chronos/h3-convergence (Phase 3B.2 Multi-Domain H3 Convergence -> Poisson-Null Ville M_t)
      if (pathname === '/h3-convergence') {
        if (method !== 'POST') {
          res.setHeader('Allow', 'POST');
          return sendJson(res, 405, { error: 'Method not allowed' });
        }
        const t0 = performance.now();
        const body = await readJsonBody(req);
        let anomalyScan = body.anomalyScan || null;
        if (!anomalyScan && anomalyScanner?.scan) {
          try {
            anomalyScan = await anomalyScanner.scan({
              observerLat: Number.isFinite(Number(body.lat))
                ? Number(body.lat)
                : -34.4385,
              observerLon: Number.isFinite(Number(body.lon))
                ? Number(body.lon)
                : 138.5117,
              forceRefresh: false,
            });
          } catch {
            anomalyScan = null;
          }
        }
        const result = await evaluateH3MultiDomainConvergence({
          lat: body.lat ?? -34.4385,
          lon: body.lon ?? 138.5117,
          label: body.label || '',
          windowDays: body.windowDays ?? 7,
          lambda0PerDay: body.lambda0PerDay ?? 0.025,
          qnhDeltaHpa: body.qnhDeltaHpa ?? 0,
          forwardYear: body.forwardYear ?? 2040,
          ophisYears: body.ophisYears,
          anomalyScan,
        });
        return sendJson(res, result.ok ? 200 : 400, {
          ...result,
          latencyMs: Math.round((performance.now() - t0) * 1000) / 1000,
        });
      }

      return sendJson(res, 404, {
        error: 'Chronos endpoint not found',
        path: pathname,
      });
    } catch (error) {
      const code = Number(error?.statusCode) || 500;
      return sendJson(res, code, {
        ok: false,
        error: code === 400 ? error.message : 'Chronos request failed',
      });
    }
  };

  return sameSiteGated(handler);
}

/**
 * Replay a buffered UTF-8 body transparently onto an `IncomingMessage` instance
 * so downstream upstream handlers (`readRequestBody(req, ...)`) consume the
 * enriched JSON stream without touching `server/providers/gemini.js`.
 */
function attachReplayBody(req, buffer) {
  const listeners = { data: [], end: [], error: [], close: [] };
  let flushed = false;
  const triggerFlush = () => {
    if (flushed) return;
    if (listeners.data.length === 0 && listeners.end.length === 0) return;
    flushed = true;
    queueMicrotask(() => {
      for (const fn of [...listeners.data]) {
        try {
          fn(buffer);
        } catch {
          /* downstream handles its own error path */
        }
      }
      for (const fn of [...listeners.end]) {
        try {
          fn();
        } catch {
          /* downstream handles its own error path */
        }
      }
    });
  };
  const register = (event, fn) => {
    if (event in listeners && typeof fn === 'function') {
      listeners[event].push(fn);
      if (event === 'end') triggerFlush();
      return req;
    }
    return req;
  };
  req.on = register;
  req.addListener = register;
  req.once = register;
  req.off = (event, fn) => {
    if (event in listeners) {
      listeners[event] = listeners[event].filter((item) => item !== fn);
    }
    return req;
  };
  req.removeListener = req.off;
  try {
    Object.defineProperty(req, 'destroyed', {
      value: false,
      configurable: true,
      writable: true,
    });
  } catch {
    /* ignore non-configurable runtime shims */
  }
  if (req.headers) {
    req.headers['content-length'] = String(buffer.length);
  }
}

/**
 * Zero-Touch `/api/gemini/chat` Deterministic Chronos Grounding Middleware.
 *
 * Mounted strictly inside `olivServerPlugin` BEFORE upstream `localProviderPlugins`
 * (ZERO edits to `server/providers/gemini.js`). Inspects incoming chat messages;
 * if the latest user turn asks a Chronos / Ophis / CSEP-532 / G2+ / Sports CLV /
 * Hurst DCA query, deterministically computes the exact result via
 * `situationMathRouter.mjs` and appends a concise `[CHRONOS DETERMINISTIC GROUNDING]`
 * text part so Gemini NEVER performs LLM mental math.
 */
export function createChronosChatEnrichmentMiddleware() {
  return async (req, res, next) => {
    const pathname = String(req.url || '/').split('?', 1)[0];
    if (req.method !== 'POST' || (pathname !== '/' && pathname !== '')) {
      return next();
    }

    let rawBody;
    try {
      rawBody = await readRequestBody(req, 512 * 1024);
    } catch (err) {
      return next(err);
    }

    let outBuffer = Buffer.from(rawBody || '', 'utf8');
    try {
      const parsed = JSON.parse(rawBody || '{}');
      const contents = Array.isArray(parsed?.contents) ? parsed.contents : null;
      if (contents && contents.length > 0) {
        let lastUserIdx = -1;
        for (let i = contents.length - 1; i >= 0; i -= 1) {
          if (contents[i]?.role === 'user') {
            lastUserIdx = i;
            break;
          }
        }
        if (lastUserIdx >= 0) {
          const parts = Array.isArray(contents[lastUserIdx].parts)
            ? contents[lastUserIdx].parts
            : [];
          const userText = parts
            .map((p) => (typeof p?.text === 'string' ? p.text : ''))
            .join('\n')
            .trim();
          const detectedRegime = classifyChronosRegime(userText);
          if (detectedRegime) {
            const routed = await routeSituationMathQuery({
              query: userText,
              regime: detectedRegime,
            });
            res.setHeader('X-OLIV-Chronos-Regime', routed.regime);
            res.setHeader('X-OLIV-Chronos-Badge', routed.epistemicBadge);
            const enrichedParts = [
              ...parts,
              {
                text:
                  `\n[CHRONOS DETERMINISTIC GROUNDING — ZERO LLM MENTAL MATH]\n` +
                  `${routed.groundingSummary}\n` +
                  `Cite these exact deterministic values and epistemic badge without recalculating.`,
              },
            ];
            contents[lastUserIdx] = {
              ...contents[lastUserIdx],
              parts: enrichedParts,
            };
            outBuffer = Buffer.from(JSON.stringify(parsed), 'utf8');
          }
        }
      }
    } catch {
      // Preserve untouched original JSON on parse/router fault
    }

    attachReplayBody(req, outBuffer);
    return next();
  };
}
