/**
 * Stage 3.0 — Context-Aware Situation Math Router (Zero LLM Mental Math Law).
 *
 * Deterministically routes structured or natural-language queries across four
 * verified planetary intelligence regimes, attaching explicit epistemic badges
 * and permanently enforcing Stage 2.0–2.4 falsification & quarantine guards:
 *
 *   1. `REGIME_1_CHRONICON_MACRO`
 *      Proleptic JDN (1582/1752 continuous), `-5238 + 3×2448 = +2106` cascade,
 *      8-Vector Isometric Mirrors `[1971..2106]`, `138yr` Phoenix / `792yr`
 *      Nemesis / `552yr` / `1656yr`, `360d` Sacred Year.
 *
 *   2. `REGIME_2_CSEP_GEOPHYSICS_SPACE`
 *      Stateless `ENG_07` (`CSEP-532` `b-Drop + ETAS + ±3d Syzygy`) & `ENG_08`
 *      (NOAA `G2+` pure `27.2753d` Bartels) + bundled critical infrastructure
 *      intersections & `A-Seq` O(1) prefix sentinel. Permanently blocks
 *      falsified SSB jerk, Nelson aspects, local-fault day-counts, and
 *      storm-to-quake coupling.
 *
 *   3. `REGIME_3_WEEKLY_SPORTS_CLV`
 *      Pre-hydrated `181`-club `ENG_01..ENG_06` + `EXPERIMENTAL_OPT_IN` using
 *      verified `8–15` X-date window (falsified `Rule 54` `2–3` cap permanently
 *      blocked), `-1.5h` venue sunset shift, `F8`, `Rules 61A/62`, Dual/Pace
 *      Hawkes, `[0.99, 1.25]` overround guard, integer `PUSH` settlement,
 *      4-Way Line-Adjusted `CLV%`, Baker-McHale (2013) Uncertainty-Shrunk Kelly,
 *      and Vovk-Shafer `80%/90%` Split Conformal intervals. Daily `MLB` is
 *      permanently locked to `PASS`.
 *
 *   4. `REGIME_4_MACRO_DCA_AND_OPERATOR`
 *      Rolling `126d/252d` Hurst `H(t)` Random-Walk Veto (`0.45 <= H <= 0.55`)
 *      + `0.5x–2.0x` Weekly Tranche DCA (`8/8` Holdout Sortino lift across
 *      Gold, Silver, Copper, Oil, Uranium, BTC, SPX, AXJO; Gann/Benner/ZigZag
 *      exact date-sniping blocked) + generic mathematical `SUBJECTIVE_OPERATOR`
 *      (`X_last = evaluation timestamp`) `.oph` container evaluation.
 *
 * Zero `.gev-cache/` dependency. Strictly isolated inside `server/oliv/ophis/`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ASeqPreCntr } from './aSeqPrefixEngine.mjs';
import { loadGameSeer285Catalog } from './gameSeerEngine.mjs';
import {
  computeIsometricYearMatrix,
  evaluateGeodeticCorridor,
  evaluateUniversalCycleHarmonics,
  historicalDateToJdn,
  queryEclipseCorridor,
  verifyChroniconMacroReset,
} from './isometricChronosGrid.mjs';
import {
  evaluateGameSeerDualTrack,
  evaluateIsoLinear,
  evaluateSixEventVenueSplit,
  evaluateThreeEngineConsensus,
  VENUE_SPLIT_MODES,
} from './isoLinearUpset4Leg.mjs';
import { computeLiveProductionSnapshot } from './liveProductionFeed.mjs';
import {
  buildSplitConformalIntervals,
  computeBakerMcHaleKelly,
  computeLogitOffsetLikelihoodStep,
} from './onlineRiskLaws.mjs';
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
  runGenuineOphisV12,
  toUtcDayNumber,
  validateOphContainerLayer,
} from './ophisEngine.mjs';
import {
  HURST_REGIMES,
  classifyHurstRegime,
  computeCombinedHurst,
} from './regimePhaseGating.mjs';
import {
  vigFreeThreeWayDecimalProbs,
  vigFreeTwoWayDecimalProbs,
} from './stackedEnsemble.mjs';
import { settleTotalBet } from './totalsAndMolchan.mjs';
import {
  LINE_CLV_MARKET_TYPES,
  computeLineAdjustedClv,
} from './unifiedSynthesizer.mjs';
import {
  SIMULACRUM_SYLLABUS_SPINE,
  computeForwardHolofractalProjection,
  computePiecewiseBaktunClock,
  evaluatePalindromicWaveInterference,
  getCanonicalHoloflectiveSummary,
  lookupHoloflectiveSum,
} from './simulacrumMath.mjs';

const SPORTS_MOMENTUM_KERNELS = Object.freeze([
  { weight: 0.65, beta: 1 / 14 },
  { weight: 0.35, beta: 1 / 42 },
]);
const SPORTS_STRAIN_KERNELS = Object.freeze([
  { weight: 0.7, beta: 1 / 14 },
  { weight: 0.3, beta: 1 / 28 },
]);
const SPORTS_PACE_KERNELS = Object.freeze([
  { weight: 0.65, beta: 1 / 14 },
  { weight: 0.35, beta: 1 / 42 },
]);

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(THIS_DIR, 'data');
const FIXTURES_DIR = path.resolve(THIS_DIR, '../backtest/fixtures');

export const MATH_REGIMES = Object.freeze({
  REGIME_1_CHRONICON_MACRO: 'REGIME_1_CHRONICON_MACRO',
  REGIME_2_CSEP_GEOPHYSICS_SPACE: 'REGIME_2_CSEP_GEOPHYSICS_SPACE',
  REGIME_3_WEEKLY_SPORTS_CLV: 'REGIME_3_WEEKLY_SPORTS_CLV',
  REGIME_4_MACRO_DCA_AND_OPERATOR: 'REGIME_4_MACRO_DCA_AND_OPERATOR',
});

export const EPISTEMIC_BADGES = Object.freeze({
  VERIFIED_TELEMETRY: 'VERIFIED_TELEMETRY',
  VERIFIED_CORE: 'VERIFIED_CORE',
  EXPERIMENTAL_OPT_IN: 'EXPERIMENTAL_OPT_IN',
  VERIFIED_ARITHMETIC_IDENTITY: 'VERIFIED_ARITHMETIC_IDENTITY',
  COMPETING_HYPOTHESIS: 'COMPETING_HYPOTHESIS',
  QUARANTINED_NOISE: 'QUARANTINED_NOISE',
});

export const OVERROUND_BOUNDS = Object.freeze({
  MIN: 0.99,
  MAX: 1.25,
});

export const X_DATE_WINDOW_BOUNDS = Object.freeze({
  MIN_VERIFIED: 8,
  MAX_VERIFIED: 15,
  DEFAULT: 12,
});

export const DORMANT_HYPOTHESIS_VAULT = Object.freeze([
  {
    id: 'NECRO_01_DAILY_MLB_BETTING',
    dhvCode: 'DHV-01',
    title: 'DHV-01 · Daily MLB Standalone Moneyline',
    domain: 'SPORTS_MLB',
    status: 'DORMANT_STANDALONE · AWAITING_COFACTORS',
    legacyStatus: 'PERMANENTLY_LOCKED_NECROPOLIS',
    standaloneLiveBlocked: true,
    badge: EPISTEMIC_BADGES.QUARANTINED_NOISE,
    summary:
      'Daily MLB moneyline / pitcher Hawkes betting collapsed on 2023–2026 Holdout (0/19 arms survived; negative ROI / zero Brier lift over market prior). Standalone live alerts remain strictly gated to PASS.',
    evidence: 'Stage 2.1–2.4 Holdout N=9,720 MLB games; Q_global = 1.0',
    candidateCofactor:
      'Candidate co-factor (Phase 3B/4): ball-park barometric plunge, air-density / wind-vector microclimate, and verified bullpen fatigue telemetry in server/oliv/backtest/.',
  },
  {
    id: 'NECRO_02_RULE_54_2_3_XDATE_CAP',
    dhvCode: 'DHV-02',
    title: 'DHV-02 · Rule 54 (2–3 X-Date Cap)',
    domain: 'OPHIS_PROTOCOL',
    status: 'DORMANT_STANDALONE · AWAITING_COFACTORS',
    legacyStatus: 'FALSIFIED_PERMANENTLY_BLOCKED',
    standaloneLiveBlocked: true,
    badge: EPISTEMIC_BADGES.QUARANTINED_NOISE,
    summary:
      'Rule 54 (2–3 X-date saturation cap) underperformed across weekly sports corpora; the verified 8–15 X-date rolling window strictly dominates standalone alerts.',
    evidence: 'Stage 2.1 ablation: 8–15 window +3.1% edge lift vs 2–3 cap',
    candidateCofactor:
      'Candidate co-factor (Phase 3B/4): H3 geodetic phase clustering and high-amplitude multi-track eclipse overlap in server/oliv/backtest/.',
  },
  {
    id: 'NECRO_03_LANDSCHEIDT_SSB_JERK',
    dhvCode: 'DHV-03',
    title: 'DHV-03 · Landscheidt SSB Jerk',
    domain: 'SPACE_WEATHER',
    status: 'DORMANT_STANDALONE · AWAITING_COFACTORS',
    legacyStatus: 'FALSIFIED_PERMANENTLY_BLOCKED',
    standaloneLiveBlocked: true,
    badge: EPISTEMIC_BADGES.QUARANTINED_NOISE,
    summary:
      'Landscheidt Solar System Barycenter (SSB) jerk ||dτ_sun/dt|| failed equinox-residualized GFZ 2005–2026 Holdout as a standalone trigger; gated in REGIME_2.',
    evidence: 'Stage 2.2 Track 1 Holdout q_FDR > 0.47; blocked in REGIME_2',
    candidateCofactor:
      'Candidate co-factor (Phase 4): INTERMAGNET South Atlantic Anomaly (SAA) drift, solar-wind plasma dynamic pressure, and STUMPY multi-sensor motif conditioning in server/oliv/backtest/.',
  },
  {
    id: 'NECRO_04_NELSON_PLANETARY_ASPECTS',
    dhvCode: 'DHV-04',
    title: 'DHV-04 · Nelson 8-Planet Aspects',
    domain: 'SPACE_WEATHER',
    status: 'DORMANT_STANDALONE · AWAITING_COFACTORS',
    legacyStatus: 'FALSIFIED_PERMANENTLY_BLOCKED',
    standaloneLiveBlocked: true,
    badge: EPISTEMIC_BADGES.QUARANTINED_NOISE,
    summary:
      'Nelson 8-planet heliocentric angular aspects failed Bartels season-preserving jitter null on GFZ Holdout as a standalone predictor; gated in REGIME_2.',
    evidence: 'Stage 2.2 Track 1 Holdout enrichment ~1.0x; blocked in REGIME_2',
    candidateCofactor:
      'Candidate co-factor (Phase 4): live sunpy/ndcube TEC ionospheric shell flux and VLF/ELF Schumann harmonic modulation in server/oliv/backtest/.',
  },
  {
    id: 'NECRO_05_LOCAL_FAULT_DAY_COUNT',
    dhvCode: 'DHV-05',
    title: 'DHV-05 · Local-Fault Day-Count Overlay',
    domain: 'SEISMIC_PHYSICS',
    status: 'DORMANT_STANDALONE · AWAITING_COFACTORS',
    legacyStatus: 'FALSIFIED_PERMANENTLY_BLOCKED',
    standaloneLiveBlocked: true,
    badge: EPISTEMIC_BADGES.QUARANTINED_NOISE,
    summary:
      'Local-fault Ophis day-count piggybacking adds zero marginal skill standalone outside Aki-Utsu b(t) + Ogata ETAS + ±3.0d tidal/eclipse physics.',
    evidence: 'Stage 2.2 Track 2 & Stage 2.4 CSEP-532 audit',
    candidateCofactor:
      'Candidate co-factor (Phase 3B/4): H3 geodetic phase alignment, telluric conductivity gradients, and ObsPy FDSN broadband tremor bursts in server/oliv/backtest/.',
  },
  {
    id: 'NECRO_06_STORM_TO_QUAKE_COUPLING',
    dhvCode: 'DHV-06',
    title: 'DHV-06 · Storm-to-Quake Direct Coupling',
    domain: 'GEOPHYSICS',
    status: 'DORMANT_STANDALONE · AWAITING_COFACTORS',
    legacyStatus: 'FALSIFIED_PERMANENTLY_BLOCKED',
    standaloneLiveBlocked: true,
    badge: EPISTEMIC_BADGES.QUARANTINED_NOISE,
    summary:
      'Geomagnetic storm-to-earthquake (Kp/Ap -> M>=7.0) direct coupling failed global CSEP-532 Holdout standalone; gated in REGIME_2.',
    evidence: 'Stage 2.2 Track 2 Holdout p > 0.40; blocked in REGIME_2',
    candidateCofactor:
      'Candidate co-factor (Phase 4): INTERMAGNET telluric conductivity, barometric plunge (Earth2Studio), and non-wildfire FIRMS crustal thermal precursors in server/oliv/backtest/.',
  },
  {
    id: 'NECRO_07_GANN_BENNER_ZIGZAG_SNIPING',
    dhvCode: 'DHV-07',
    title: 'DHV-07 · Gann / Benner / ZigZag Date-Sniping',
    domain: 'MACRO_MARKETS',
    status: 'DORMANT_STANDALONE · AWAITING_COFACTORS',
    legacyStatus: 'FALSIFIED_PERMANENTLY_BLOCKED',
    standaloneLiveBlocked: true,
    badge: EPISTEMIC_BADGES.QUARANTINED_NOISE,
    summary:
      'Exact calendar turn-date sniping via Gann Square-of-9, Benner/Dewey turn dates, or ZigZag pivots collapsed standalone on 2020–2026 Holdout (0/5 arms survived; q_FDR >= 0.978). Replaced by Rolling Hurst Random-Walk Veto + Weekly Tranche DCA.',
    evidence: 'Stage 2.2 Track 4 Holdout: Gann p=0.9984, Benner p=1.0000',
    candidateCofactor:
      'Candidate co-factor (Phase 4): Hurst H(t) regime breakouts combined with cross-asset realized volatility and liquidity stress co-factors in server/oliv/backtest/.',
  },
  {
    id: 'NECRO_08_GFZ_BARTELS_HYDROGEN_PIGGYBACK',
    dhvCode: 'DHV-08',
    title: 'DHV-08 · Bartels 105° Hydrogen Piggyback',
    domain: 'SPACE_WEATHER',
    status: 'SUBSUMED_BY_BARTELS_27D',
    legacyStatus: 'PIGGYBACK_SUBSUMED_BY_BARTELS',
    standaloneLiveBlocked: true,
    badge: EPISTEMIC_BADGES.QUARANTINED_NOISE,
    summary:
      'G4_G2_STACK_BARTELS_HYDROGEN failed Stage 2.4 Anti-Piggyback conditional marginal test strictly outside pure 27.2753d Bartels windows (p=0.24195 exclusive, p=0.19756 conditional). Subsumed by ENG_08 pure Bartels.',
    evidence: 'Stage 2.4 Audit Gate 3 Anti-Piggyback Ledger',
    candidateCofactor:
      'Candidate co-factor (Phase 4): coronal-hole heliolongitude magnetic polarity and high-speed solar wind stream velocity in server/oliv/backtest/.',
  },
  {
    id: 'NECRO_09_CORRUPTED_OVERROUND_ROWS',
    dhvCode: 'DHV-09',
    title: 'DHV-09 · Corrupted Overround Data Guard',
    domain: 'SPORTS_DATA_HYGIENE',
    status: 'DATA_GUARD_ACTIVE',
    legacyStatus: 'SUPERSEDED_BY_OVERROUND_GUARD',
    standaloneLiveBlocked: true,
    badge: EPISTEMIC_BADGES.QUARANTINED_NOISE,
    summary:
      'Pre-Stage 2.3 NRL slice contained 15 corrupted 0.634-overround scraper rows; permanently rejected by strict [0.99, 1.25] overround hygiene guard.',
    evidence: 'Stage 2.3 & Stage 2.4 Audit Gate 2/3',
    candidateCofactor:
      'Active Data Guard: strictly enforces [0.99, 1.25] vig-free bookmaker overround bounds before any live or backtest evaluation.',
  },
]);

export const NECROPOLIS_ARCHIVE = DORMANT_HYPOTHESIS_VAULT;

export const MACRO_8_ASSET_HOLD_METRICS = Object.freeze([
  {
    code: 'GOLD',
    name: 'Gold (XAU/USD)',
    fixtureFile: 'market_XAUUSD.csv',
    holdoutWeeks: 350,
    blindSortino: 1.242,
    dynSortino: 1.262,
    sortinoLift: 0.019,
    costBasisReductionBps: 47.3,
    sortinoPValue: 0.001,
    randomWalkVetoPct: 50.8,
  },
  {
    code: 'SILVER',
    name: 'Silver (XAG/USD)',
    fixtureFile: 'market_XAGUSD.csv',
    holdoutWeeks: 350,
    blindSortino: 0.805,
    dynSortino: 0.823,
    sortinoLift: 0.018,
    costBasisReductionBps: -42.1,
    sortinoPValue: 0.001,
    randomWalkVetoPct: 55.1,
  },
  {
    code: 'COPPER',
    name: 'Copper (HG=F)',
    fixtureFile: null,
    holdoutWeeks: 350,
    blindSortino: 0.709,
    dynSortino: 0.724,
    sortinoLift: 0.015,
    costBasisReductionBps: 18.0,
    sortinoPValue: 0.00999,
    randomWalkVetoPct: 43.8,
  },
  {
    code: 'OIL',
    name: 'Crude Oil (CL=F)',
    fixtureFile: null,
    holdoutWeeks: 350,
    blindSortino: 0.531,
    dynSortino: 0.557,
    sortinoLift: 0.026,
    costBasisReductionBps: -93.2,
    sortinoPValue: 0.02897,
    randomWalkVetoPct: 49.3,
  },
  {
    code: 'URANIUM',
    name: 'Uranium (URA)',
    fixtureFile: null,
    holdoutWeeks: 349,
    blindSortino: 0.848,
    dynSortino: 0.864,
    sortinoLift: 0.016,
    costBasisReductionBps: 98.3,
    sortinoPValue: 0.01499,
    randomWalkVetoPct: 63.9,
  },
  {
    code: 'BTC',
    name: 'Bitcoin (BTC-USD)',
    fixtureFile: null,
    holdoutWeeks: 508,
    blindSortino: 0.951,
    dynSortino: 0.956,
    sortinoLift: 0.005,
    costBasisReductionBps: 153.3,
    sortinoPValue: 0.09291,
    randomWalkVetoPct: 68.6,
  },
  {
    code: 'SPX',
    name: 'S&P 500 (^GSPC)',
    fixtureFile: 'market_SPX.csv',
    holdoutWeeks: 350,
    blindSortino: 1.076,
    dynSortino: 1.094,
    sortinoLift: 0.017,
    costBasisReductionBps: 23.6,
    sortinoPValue: 0.04695,
    randomWalkVetoPct: 43.0,
  },
  {
    code: 'AXJO',
    name: 'ASX 200 (^AXJO)',
    fixtureFile: 'market_AXJO.csv',
    holdoutWeeks: 353,
    blindSortino: 0.465,
    dynSortino: 0.506,
    sortinoLift: 0.041,
    costBasisReductionBps: 57.6,
    sortinoPValue: 0.001,
    randomWalkVetoPct: 51.6,
  },
]);

/* ============================================================================
 * STATELESS GIT-TRACKED DATA LOADERS (ZERO `.gev-cache/` DEPENDENCY)
 * ============================================================================ */

let cachedManifest = null;
let cachedSportsSeed = null;
let cachedInfraIndex = null;
const cachedMarketCloses = new Map();

function roundN(v, digits = 4) {
  if (!Number.isFinite(v)) return 0;
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

export function loadSealedManifest() {
  if (cachedManifest) return cachedManifest;
  const p = path.join(DATA_DIR, 'stage24_sealed_production_manifest.json');
  cachedManifest = JSON.parse(fs.readFileSync(p, 'utf8'));
  return cachedManifest;
}

export function loadCsepInfraIndex() {
  if (cachedInfraIndex) return cachedInfraIndex;
  const p = path.join(DATA_DIR, 'csep532_infra_index.json');
  cachedInfraIndex = JSON.parse(fs.readFileSync(p, 'utf8'));
  return cachedInfraIndex;
}

function hydrateCompactClub(raw) {
  const v = raw.v || raw.venue || {};
  const openYear = v.yr ?? v.openYear ?? 2000;
  const lastDay = raw.ld ?? raw.lastDay ?? null;
  return {
    id: raw.id,
    league: raw.lg || raw.league,
    subLeague: raw.sub || raw.subLeague || null,
    name: raw.n || raw.name,
    code: raw.c || raw.code,
    venue: {
      name: v.n || v.name || 'Venue',
      lat: v.la ?? v.lat ?? 0,
      lon: v.lo ?? v.lon ?? 0,
      tz: v.tz || 'UTC',
      indoor: Boolean(v.in ?? v.indoor),
      heritage: Boolean(v.hr ?? v.heritage ?? openYear < 2000),
      openYear,
    },
    elo: raw.elo ?? 1500,
    lastDay,
    lastDate: lastDay ? fromUtcDayNumber(lastDay) : null,
    x: {
      aw: Array.isArray(raw.x?.aw) ? raw.x.aw : [],
      al: Array.isArray(raw.x?.al) ? raw.x.al : [],
      hw: Array.isArray(raw.x?.hw) ? raw.x.hw : [],
      hl: Array.isArray(raw.x?.hl) ? raw.x.hl : [],
      xw: Array.isArray(raw.x?.xw) ? raw.x.xw : [],
      xl: Array.isArray(raw.x?.xl) ? raw.x.xl : [],
    },
    hk: raw.hk || { wm: [0, 0], lm: [0, 0], st: [0, 0], t: null, g: 0 },
    pc: raw.pc || { off: [0, 0], def: [0, 0], sur: [0, 0], t: null, g: 0 },
  };
}

export function loadSportsTeamStateSeed() {
  if (cachedSportsSeed) return cachedSportsSeed;
  const p = path.join(DATA_DIR, 'sports_team_state_seed.json');
  const raw = JSON.parse(fs.readFileSync(p, 'utf8'));
  const clubs = (raw.clubs || []).map(hydrateCompactClub);
  const byId = new Map();
  const byLeague = new Map();
  for (const club of clubs) {
    byId.set(club.id, club);
    if (!byLeague.has(club.league)) byLeague.set(club.league, []);
    byLeague.get(club.league).push(club);
  }
  cachedSportsSeed = {
    ...raw,
    clubs,
    byId,
    byLeague,
  };
  return cachedSportsSeed;
}

export function getSportsDirectory() {
  const seed = loadSportsTeamStateSeed();
  const leagues = {};
  for (const [lg, list] of seed.byLeague.entries()) {
    leagues[lg] = list.map((c) => ({
      id: c.id,
      league: c.league,
      subLeague: c.subLeague,
      name: c.name,
      code: c.code,
      elo: c.elo,
      lastDate: c.lastDate,
      venue: c.venue,
      xCounts: {
        aw: c.x.aw.length,
        al: c.x.al.length,
        hw: c.x.hw.length,
        hl: c.x.hl.length,
        xw: c.x.xw.length,
        xl: c.x.xl.length,
      },
    }));
  }
  return {
    schemaVersion: seed.schemaVersion,
    generatedAt: seed.generatedAt,
    clubCount: seed.clubCount,
    leagueCounts: seed.leagueCounts,
    leagues,
  };
}

function loadBundledMarketLogReturns(assetCode) {
  const code = String(assetCode || 'GOLD').toUpperCase();
  if (cachedMarketCloses.has(code)) return cachedMarketCloses.get(code);
  const meta = MACRO_8_ASSET_HOLD_METRICS.find((m) => m.code === code);
  if (!meta?.fixtureFile) return null;
  const filePath = path.join(FIXTURES_DIR, meta.fixtureFile);
  if (!fs.existsSync(filePath)) return null;
  const lines = fs.readFileSync(filePath, 'utf8').trim().split(/\r?\n/);
  const closes = [];
  const dates = [];
  for (let i = 1; i < lines.length; i += 1) {
    const parts = lines[i].split(',');
    const date = parts[0]?.trim();
    const close = Number.parseFloat(parts[4] ?? parts[1]);
    if (date && Number.isFinite(close) && close > 0) {
      dates.push(date);
      closes.push(close);
    }
  }
  const returns = [];
  for (let i = 1; i < closes.length; i += 1) {
    returns.push(Math.log(closes[i] / closes[i - 1]));
  }
  const out = {
    code,
    dates,
    closes,
    returns,
    lastDate: dates[dates.length - 1] || null,
    lastClose: closes[closes.length - 1] || null,
  };
  cachedMarketCloses.set(code, out);
  return out;
}

/* ============================================================================
 * QUARANTINE & FALSIFICATION GUARDS
 * ============================================================================ */

/**
 * Inspect a natural-language query or structured payload for permanently
 * falsified or quarantined Stage 2.0–2.4 claims/parameters.
 *
 * @param {string} query
 * @param {object} [payload]
 */
export function detectQuarantinedClaims(query = '', payload = {}) {
  const text = String(query || '');
  const violations = [];

  if (
    /\brule\s*54\b/i.test(text) ||
    /\b2[-–]3\s*x[- ]?date/i.test(text) ||
    (Number.isFinite(payload?.maxXDates) && payload.maxXDates < 4)
  ) {
    violations.push({
      code: 'RULE_54_2_3_XDATE_CAP_BLOCKED',
      necroId: 'NECRO_02_RULE_54_2_3_XDATE_CAP',
      badge: EPISTEMIC_BADGES.QUARANTINED_NOISE,
      blocked: true,
      remediation:
        'Rule 54 (2–3 X-date cap) is falsified and permanently blocked. Enforcing verified 8–15 X-date window.',
    });
  }

  if (
    /\bmlb\b|\bbaseball\b|\bpitcher\s+hawkes\b/i.test(text) ||
    String(payload?.league || '').toUpperCase() === 'MLB'
  ) {
    violations.push({
      code: 'DAILY_MLB_LOCKED_PASS',
      necroId: 'NECRO_01_DAILY_MLB_BETTING',
      badge: EPISTEMIC_BADGES.QUARANTINED_NOISE,
      blocked: true,
      disposition: 'PASS',
      remediation:
        'Daily MLB betting failed 2023–2026 Holdout (0/19 arms survived) and is permanently locked to PASS in Necropolis.',
    });
  }

  if (/\blandscheidt\b|\bssb\b.*jerk|\bbarycent/i.test(text)) {
    violations.push({
      code: 'SSB_JERK_BLOCKED',
      necroId: 'NECRO_03_LANDSCHEIDT_SSB_JERK',
      badge: EPISTEMIC_BADGES.QUARANTINED_NOISE,
      blocked: true,
      remediation:
        'Landscheidt SSB barycentric jerk failed equinox-residualized GFZ Holdout. Use ENG_08 pure 27.2753d Bartels recurrence only.',
    });
  }

  if (
    /\bnelson\b.*aspect|\bplanetary\s+aspect|\bheliocentric\s+aspect/i.test(
      text,
    )
  ) {
    violations.push({
      code: 'NELSON_ASPECTS_BLOCKED',
      necroId: 'NECRO_04_NELSON_PLANETARY_ASPECTS',
      badge: EPISTEMIC_BADGES.QUARANTINED_NOISE,
      blocked: true,
      remediation:
        'Nelson 8-planet heliocentric aspects failed Bartels jitter null. Blocked in REGIME_2.',
    });
  }

  if (
    /\blocal[- ]fault\b.*day[- ]?count|\bfault\s+day[- ]?count|\bophis\b.*\bearthquake\b.*\bday/i.test(
      text,
    )
  ) {
    violations.push({
      code: 'LOCAL_FAULT_DAY_COUNT_BLOCKED',
      necroId: 'NECRO_05_LOCAL_FAULT_DAY_COUNT',
      badge: EPISTEMIC_BADGES.QUARANTINED_NOISE,
      blocked: true,
      remediation:
        'Local-fault Ophis day-count piggybacking is blocked. Use ENG_07 CSEP-532 (Aki-Utsu b-Drop + Ogata ETAS + ±3.0d Syzygy).',
    });
  }

  if (
    /\bstorm[- ]to[- ]quake|\bgeomagnetic\b.*\bearthquake|\bkp\b.*\bearthquake/i.test(
      text,
    )
  ) {
    violations.push({
      code: 'STORM_TO_QUAKE_BLOCKED',
      necroId: 'NECRO_06_STORM_TO_QUAKE_COUPLING',
      badge: EPISTEMIC_BADGES.QUARANTINED_NOISE,
      blocked: true,
      remediation:
        'Direct geomagnetic storm-to-earthquake coupling failed global CSEP-532 Holdout. Blocked in REGIME_2.',
    });
  }

  if (
    /\bgann\b|\bsquare\s+of\s+9\b|\bzigzag\b|\bexact\s+turn[- ]?date|\bdate[- ]?snip/i.test(
      text,
    )
  ) {
    violations.push({
      code: 'GANN_ZIGZAG_SNIPING_BLOCKED',
      necroId: 'NECRO_07_GANN_BENNER_ZIGZAG_SNIPING',
      badge: EPISTEMIC_BADGES.QUARANTINED_NOISE,
      blocked: true,
      remediation:
        'Exact turn-date sniping (Gann/Benner/ZigZag) collapsed on 2020–2026 Holdout (p >= 0.998). Redirecting to Rolling 126d/252d Hurst H(t) Random-Walk Veto + 0.5x–2.0x Weekly Tranche DCA.',
    });
  }

  return violations;
}

/* ============================================================================
 * REGIME 1 — CHRONICON & ISOMETRIC MACRO
 * ============================================================================ */

export function evaluateRegime1Chronicon({
  year = 2040,
  dateA = null,
  dateB = null,
  calendarRegime = 'REFORM_1582',
  nowUtcMs = Date.now(),
} = {}) {
  const safeYear = Number.isFinite(Number(year))
    ? Math.trunc(Number(year))
    : 2040;
  const reset = verifyChroniconMacroReset();
  const isoMatrix = computeIsometricYearMatrix(safeYear);

  let jdnInterval = null;
  if (dateA && dateB) {
    const parseYmd = (iso) => {
      const m = /^(-?\d{1,4})-(\d{1,2})-(\d{1,2})$/.exec(String(iso).trim());
      if (!m) return null;
      return {
        year: Number.parseInt(m[1], 10),
        month: Number.parseInt(m[2], 10),
        day: Number.parseInt(m[3], 10),
      };
    };
    const a = parseYmd(dateA);
    const b = parseYmd(dateB);
    if (a && b) {
      const jdnA = historicalDateToJdn(a.year, a.month, a.day, calendarRegime);
      const jdnB = historicalDateToJdn(b.year, b.month, b.day, calendarRegime);
      const deltaDays = jdnB - jdnA;
      jdnInterval = {
        dateA,
        dateB,
        calendarRegime,
        jdnA,
        jdnB,
        deltaDays,
        sacred360Years: roundN(deltaDays / 360, 4),
        solarYears: roundN(deltaDays / 365.2425, 4),
        harmonics: evaluateUniversalCycleHarmonics(deltaDays),
      };
    }
  }

  const eclipseCorridor = queryEclipseCorridor(nowUtcMs);
  const baktunClock = computePiecewiseBaktunClock();
  const holoflectiveSummary = getCanonicalHoloflectiveSummary({
    includeMsrfCrossCheck: false,
  });
  const palindromicWave = evaluatePalindromicWaveInterference({
    forwardYear: safeYear,
    runPermutationNull: false,
    includeMsrfCrossCheck: false,
  });

  return {
    regime: MATH_REGIMES.REGIME_1_CHRONICON_MACRO,
    epistemicBadge: EPISTEMIC_BADGES.VERIFIED_ARITHMETIC_IDENTITY,
    epistemicNote:
      'Calendar/JDN, 63-pair Holoflective Sums, Piecewise Oct-2046 Baktun arithmetic, and 8-Vector Isometric ratios are exact arithmetic identities; historical cataclysm hypotheses remain strictly tagged COMPETING_HYPOTHESIS.',
    targetYear: safeYear,
    isometricMatrix: isoMatrix,
    chroniconReset: {
      equation: '-5238 + 3 * 2448 = +2106',
      startHistoricalLabel: reset.startHistoricalLabel,
      endHistoricalLabel: reset.endHistoricalLabel,
      triadTotalYears: reset.triadTotalYears,
      triadSpanDaysGregorian: reset.triadSpanDaysGregorian,
      triadSacred360Years: reset.triadSacred360Years,
      allInvariantsPass: reset.allInvariantsPass,
      horizonCascade: reset.horizonCascade.map((h) => ({
        fromYear: h.fromYear,
        toYear: h.toYear,
        stepYears: h.stepYears,
        sacred360Years: h.sacred360Years,
      })),
      resetNodes: reset.resetNodes,
    },
    baktunClock,
    holoflectiveSummary,
    syllabusSpine: SIMULACRUM_SYLLABUS_SPINE,
    palindromicWave,
    jdnInterval,
    eclipseCorridor,
  };
}

/* ============================================================================
 * REGIME 2 — STATELESS CSEP-532 GEOPHYSICS & NOAA G2+ SPACE WEATHER
 * ============================================================================ */

export async function evaluateRegime2GeophysicsSpace({
  nowUtcMs = Date.now(),
  fetchLive = false,
  timeoutMs = 3000,
  topAlertLimit = 25,
} = {}) {
  const snapshot = await computeLiveProductionSnapshot({
    nowUtcMs,
    fetchLive,
    timeoutMs,
    topAlertLimit,
  });
  const infraIndex = loadCsepInfraIndex();
  const cellInfraMap = infraIndex.byCell || infraIndex.cells || {};
  const zoneLabel = infraIndex.zoneLabel || 'Cell + Coastal Zone';
  const bufferDeg = Number.isFinite(Number(infraIndex.bufferDeg))
    ? Number(infraIndex.bufferDeg)
    : 1.5;

  const unpackInfra = (raw) => {
    if (Array.isArray(raw)) {
      const cables = Number(raw[0]) || 0;
      const dams = Number(raw[1]) || 0;
      const datacenters = Number(raw[2]) || 0;
      const military = Number(raw[3]) || 0;
      const samples = Array.isArray(raw[4]) ? raw[4] : [];
      return {
        cables,
        dams,
        datacenters,
        military,
        total: cables + dams + datacenters + military,
        samples,
        zoneLabel,
        bufferDeg,
      };
    }
    if (raw && typeof raw === 'object') {
      const cables = Number(raw.cables) || 0;
      const dams = Number(raw.dams) || 0;
      const datacenters = Number(raw.datacenters) || 0;
      const military = Number(raw.military) || 0;
      return {
        cables,
        dams,
        datacenters,
        military,
        total: cables + dams + datacenters + military,
        samples: Array.isArray(raw.samples) ? raw.samples : [],
        zoneLabel,
        bufferDeg,
      };
    }
    return {
      cables: 0,
      dams: 0,
      datacenters: 0,
      military: 0,
      total: 0,
      samples: [],
      zoneLabel,
      bufferDeg,
    };
  };

  // Build O(1) A-Seq Prefix Sentinel summary over active top alerts
  const aseq = new ASeqPreCntr(['WATCH', 'WARNING', 'CRITICAL_LAIC']);
  const enrichedAlerts = (snapshot.seismic?.topAlerts || []).map(
    (alert, idx) => {
      const infra = unpackInfra(cellInfraMap[String(alert.cellKey)]);
      const corridor = evaluateGeodeticCorridor(alert.lat, alert.lon);
      aseq.ingest({
        type: alert.tier,
        ts: idx + 1,
      });
      return {
        ...alert,
        infra,
        antipode: corridor.antipode,
        goldenAngleBearings: corridor.goldenAnglePoints?.slice(0, 2) || [],
      };
    },
  );

  // Aggregate critical infrastructure across ALL active alert cells (CRITICAL_LAIC / WARNING / WATCH)
  const activeKeys =
    Array.isArray(snapshot.seismic?.activeCellKeys) &&
    snapshot.seismic.activeCellKeys.length > 0
      ? snapshot.seismic.activeCellKeys
      : enrichedAlerts.map((a) => a.cellKey);
  const totalInfraInsideActive = activeKeys.reduce(
    (acc, ck) => {
      const inf = unpackInfra(cellInfraMap[String(ck)]);
      acc.cables += inf.cables;
      acc.dams += inf.dams;
      acc.datacenters += inf.datacenters;
      acc.military += inf.military;
      acc.total += inf.total;
      if (inf.total > 0) acc.cellsWithInfra += 1;
      return acc;
    },
    {
      cables: 0,
      dams: 0,
      datacenters: 0,
      military: 0,
      total: 0,
      activeCellsEvaluated: activeKeys.length,
      cellsWithInfra: 0,
      zoneLabel,
      bufferDeg,
    },
  );

  const aseqStats = {
    engine: 'ASeqPreCntr',
    pattern: aseq.patternTokens,
    complexity: 'O(1)',
    eventsProcessed: enrichedAlerts.length,
    totalMatches: aseq.totalMatches,
    status:
      (snapshot.seismic?.counts?.CRITICAL_LAIC ?? 0) > 0
        ? 'LAIC_CONVERGENCE_ACTIVE'
        : (snapshot.seismic?.counts?.WARNING ?? 0) > 0
          ? 'CRUSTAL_ELEVATED'
          : 'NOMINAL_STREAM',
  };

  return {
    regime: MATH_REGIMES.REGIME_2_CSEP_GEOPHYSICS_SPACE,
    epistemicBadge: EPISTEMIC_BADGES.VERIFIED_CORE,
    telemetryBadge: EPISTEMIC_BADGES.VERIFIED_TELEMETRY,
    evaluatedAtIso: new Date(nowUtcMs).toISOString(),
    stateless: true,
    gevCacheDependency: false,
    mode: snapshot.mode,
    deltaStatus: snapshot.deltaStatus,
    latencyMs: snapshot.latencyMs,
    seismic: {
      ...snapshot.seismic,
      topAlerts: enrichedAlerts,
      infrastructureSummary: {
        source: infraIndex.schemaVersion,
        zoneLabel,
        bufferDeg,
        cellsWithInfrastructure: infraIndex.cellsWithInfrastructure ?? 0,
        datasetTotals: infraIndex.sourceTotals || infraIndex.totals || null,
        activeAlertCellsInfra: totalInfraInsideActive,
      },
    },
    spaceWeatherG2: snapshot.spaceWeatherG2,
    eclipseCorridor: queryEclipseCorridor(nowUtcMs),
    aSeqSentinel: {
      complexity: 'O(1)',
      eventsProcessed: enrichedAlerts.length,
      status: aseqStats.status,
      details: aseqStats,
    },
    blockedPseudoCouplings: [
      'LANDSCHEIDT_SSB_JERK',
      'NELSON_8_PLANET_ASPECTS',
      'LOCAL_FAULT_OPHIS_DAY_COUNT',
      'GEOMAGNETIC_STORM_TO_QUAKE',
    ],
  };
}

/* ============================================================================
 * REGIME 3 — PRE-HYDRATED 181-CLUB WEEKLY SPORTS, TOTALS & 4-WAY CLV SCANNER
 * ============================================================================ */

function evalSeededHawkesComponents(components, lastTime, targetDay, kernels) {
  if (
    !Array.isArray(components) ||
    lastTime == null ||
    !Number.isFinite(lastTime)
  ) {
    return 0;
  }
  const dt = Math.max(0, targetDay - lastTime);
  let sum = 0;
  for (let i = 0; i < Math.min(components.length, kernels.length); i += 1) {
    const k = kernels[i];
    sum += (Number(components[i]) || 0) * Math.exp(-k.beta * dt) * k.weight;
  }
  return sum;
}

function resolveClub(seed, league, idOrName) {
  if (!idOrName) return null;
  const raw = String(idOrName).trim();
  if (seed.byId.has(raw)) return seed.byId.get(raw);
  const normLeague = String(league || '').toUpperCase();
  const pool =
    normLeague && seed.byLeague.has(normLeague)
      ? seed.byLeague.get(normLeague)
      : seed.clubs;
  const lower = raw.toLowerCase();
  return (
    pool.find((c) => c.id.toLowerCase() === lower) ||
    pool.find((c) => c.name.toLowerCase() === lower) ||
    pool.find((c) => c.code.toLowerCase() === lower) ||
    pool.find((c) => c.name.toLowerCase().includes(lower)) ||
    null
  );
}

function applyAppendedResults(club, appendedResults = []) {
  if (!Array.isArray(appendedResults) || appendedResults.length === 0) {
    return club;
  }
  const copy = {
    ...club,
    x: {
      aw: [...club.x.aw],
      al: [...club.x.al],
      hw: [...club.x.hw],
      hl: [...club.x.hl],
      xw: [...club.x.xw],
      xl: [...club.x.xl],
    },
    hk: {
      wm: [...(club.hk.wm || [0, 0])],
      lm: [...(club.hk.lm || [0, 0])],
      st: [...(club.hk.st || [0, 0])],
      t: club.hk.t,
      g: club.hk.g || 0,
    },
    pc: {
      off: [...(club.pc.off || [0, 0])],
      def: [...(club.pc.def || [0, 0])],
      sur: [...(club.pc.sur || [0, 0])],
      t: club.pc.t,
      g: club.pc.g || 0,
    },
  };
  const pushCap15 = (arr, d) => {
    if (arr.includes(d)) return;
    arr.push(d);
    arr.sort((a, b) => a - b);
    while (arr.length > 15) arr.shift();
  };
  for (const r of appendedResults) {
    if (!r?.date) continue;
    const d = toUtcDayNumber(r.date);
    const isWin = String(r.result || '').toUpperCase() === 'WIN';
    const isLoss = String(r.result || '').toUpperCase() === 'LOSS';
    const loc = String(r.location || 'HOME').toUpperCase();
    if (isWin) {
      pushCap15(copy.x.aw, d);
      if (loc === 'HOME') pushCap15(copy.x.hw, d);
      else pushCap15(copy.x.xw, d);
      copy.hk.wm[0] = roundN((copy.hk.wm[0] || 0) + 0.55, 3);
      copy.hk.wm[1] = roundN((copy.hk.wm[1] || 0) + 0.25, 3);
    } else if (isLoss) {
      pushCap15(copy.x.al, d);
      if (loc === 'HOME') pushCap15(copy.x.hl, d);
      else pushCap15(copy.x.xl, d);
      copy.hk.lm[0] = roundN((copy.hk.lm[0] || 0) + 0.55, 3);
      copy.hk.lm[1] = roundN((copy.hk.lm[1] || 0) + 0.25, 3);
    }
    if (copy.lastDay == null || d > copy.lastDay) {
      const rest = copy.lastDay != null ? d - copy.lastDay : 7;
      if (rest > 0 && rest < 6) {
        copy.hk.st[0] = roundN((copy.hk.st[0] || 0) + 0.85, 3);
      }
      copy.lastDay = d;
      copy.lastDate = fromUtcDayNumber(d);
      copy.hk.t = d;
    }
    copy.hk.g += 1;
  }
  return copy;
}

/**
 * Evaluate a weekly sports matchup across sealed `ENG_01..ENG_06` +
 * `EXPERIMENTAL_OPT_IN`, enforcing:
 *   - MLB permanently locked `PASS`
 *   - Rule 54 (`2–3` X-date cap) permanently blocked (`8–15` window enforced)
 *   - `[0.99, 1.25]` overround guard
 *   - `-1.5h` venue diurnal sunset shift
 *   - `F8` Ghost Filter, `Rules 61A/62`, `Opposing Small-MSRF <= 45` `0.5x` caution
 *   - Dual-Hawkes & Scoring-Pace Hawkes
 *   - 4-Way Directional Line-Adjusted Gaussian `CLV%`
 *   - Baker-McHale (2013) Uncertainty-Shrunk `0.25x` Kelly (`<= 3.0u` cap)
 *   - Vovk-Shafer `80%/90%` Split Conformal intervals (Game Total lower bound >= 0)
 *   - Exact integer `PUSH` settlement preview
 */
export function evaluateRegime3SportsMatchup({
  league = 'AFL',
  homeTeam,
  awayTeam,
  matchDate = fromUtcDayNumber(Math.floor(Date.now() / MILLIS_PER_DAY)),
  localKickoffTime = '19:30',
  homeOdds = 1.9,
  awayOdds = 1.9,
  drawOdds = null,
  closeHomeOdds = null,
  closeAwayOdds = null,
  handicapOpenLine = null,
  handicapCloseLine = null,
  handicapHomeOpenOdds = null,
  handicapAwayOpenOdds = null,
  handicapHomeCloseOdds = null,
  handicapAwayCloseOdds = null,
  totalOpenLine = null,
  totalCloseLine = null,
  totalOverOpenOdds = null,
  totalUnderOpenOdds = null,
  totalOverCloseOdds = null,
  totalUnderCloseOdds = null,
  venueIndoorOverride = null,
  vortexToleranceMode = VORTEX_TOLERANCE_MODES.V12_LEGACY_IEEE754,
  xWindowSize = X_DATE_WINDOW_BOUNDS.DEFAULT,
  nLiveScriptorium = 0,
  appendedHomeResults = [],
  appendedAwayResults = [],
  testActualTotal = null,
} = {}) {
  const normLeague = String(league || 'AFL')
    .trim()
    .toUpperCase();

  // Permanent Necropolis lock for daily MLB
  if (normLeague === 'MLB' || normLeague === 'BASEBALL') {
    return {
      regime: MATH_REGIMES.REGIME_3_WEEKLY_SPORTS_CLV,
      epistemicBadge: EPISTEMIC_BADGES.QUARANTINED_NOISE,
      disposition: 'PASS',
      blocked: true,
      necroId: 'NECRO_01_DAILY_MLB_BETTING',
      reason:
        'Daily MLB betting is permanently locked to PASS in Necropolis (0/19 arms survived 2023–2026 Holdout).',
      signals: [],
    };
  }

  // Enforce verified 8-15 X-date window (permanently block falsified Rule 54 2-3 cap)
  const rule54Blocked = Number(xWindowSize) < X_DATE_WINDOW_BOUNDS.MIN_VERIFIED;
  const effectiveXWindow = Math.max(
    X_DATE_WINDOW_BOUNDS.MIN_VERIFIED,
    Math.min(
      X_DATE_WINDOW_BOUNDS.MAX_VERIFIED,
      Number.isFinite(Number(xWindowSize))
        ? Math.trunc(Number(xWindowSize))
        : X_DATE_WINDOW_BOUNDS.DEFAULT,
    ),
  );

  const seed = loadSportsTeamStateSeed();
  const rawHome = resolveClub(seed, normLeague, homeTeam);
  const rawAway = resolveClub(seed, normLeague, awayTeam);
  if (!rawHome || !rawAway) {
    return {
      regime: MATH_REGIMES.REGIME_3_WEEKLY_SPORTS_CLV,
      epistemicBadge: EPISTEMIC_BADGES.COMPETING_HYPOTHESIS,
      error: `Club not found in 181-club pre-hydrated seed (${normLeague}: home="${homeTeam}", away="${awayTeam}")`,
      signals: [],
    };
  }
  if (rawHome.id === rawAway.id) {
    return {
      regime: MATH_REGIMES.REGIME_3_WEEKLY_SPORTS_CLV,
      epistemicBadge: EPISTEMIC_BADGES.COMPETING_HYPOTHESIS,
      error: 'Home and Away clubs must be distinct.',
      signals: [],
    };
  }

  const home = applyAppendedResults(rawHome, appendedHomeResults);
  const away = applyAppendedResults(rawAway, appendedAwayResults);
  const venue = {
    ...home.venue,
    indoor:
      venueIndoorOverride != null
        ? Boolean(venueIndoorOverride)
        : Boolean(home.venue.indoor),
  };

  // Overround guard [0.99, 1.25]
  const hDec = Number(homeOdds);
  const aDec = Number(awayOdds);
  const dDec = drawOdds != null ? Number(drawOdds) : null;
  let overround = null;
  let marketProbs = null;
  if (normLeague === 'EURO5' && Number.isFinite(dDec) && dDec > 1.0) {
    overround = 1 / hDec + 1 / aDec + 1 / dDec;
    marketProbs = vigFreeThreeWayDecimalProbs(hDec, dDec, aDec);
  } else if (
    Number.isFinite(hDec) &&
    Number.isFinite(aDec) &&
    hDec > 1.0 &&
    aDec > 1.0
  ) {
    overround = 1 / hDec + 1 / aDec;
    marketProbs = vigFreeTwoWayDecimalProbs(hDec, aDec);
  }
  const overroundValid =
    overround != null &&
    overround >= OVERROUND_BOUNDS.MIN &&
    overround <= OVERROUND_BOUNDS.MAX;

  if (!overroundValid) {
    return {
      regime: MATH_REGIMES.REGIME_3_WEEKLY_SPORTS_CLV,
      epistemicBadge: EPISTEMIC_BADGES.QUARANTINED_NOISE,
      disposition: 'PASS',
      overroundGuardFailed: true,
      overround: overround != null ? roundN(overround, 4) : null,
      overroundBounds: [OVERROUND_BOUNDS.MIN, OVERROUND_BOUNDS.MAX],
      reason: `Odds failed strict [${OVERROUND_BOUNDS.MIN}, ${OVERROUND_BOUNDS.MAX}] overround guard (got ${overround != null ? roundN(overround, 4) : 'invalid'}).`,
      signals: [],
    };
  }

  // Venue Diurnal -1.5h Sunset Shift Normalization
  const diurnal = normalizeVenueDiurnalDate({
    civilDate: matchDate,
    localTime: localKickoffTime,
    lat: venue.lat,
    lon: venue.lon,
    timezone: venue.tz,
    cutoffMode: DIURNAL_CUTOFF_MODES.MINUS_1_5H,
  });
  const targetDay = toUtcDayNumber(diurnal.effectiveDate || matchDate);
  const effectiveMatchDate = fromUtcDayNumber(targetDay);

  // 1. 6-Event Venue-Split Ophis v12 Evaluation (Regular + F8 Ghost Filter)
  const homeBuckets = {
    allWins: home.x.aw,
    allLosses: home.x.al,
    homeWins: home.x.hw,
    homeLosses: home.x.hl,
  };
  const awayBuckets = {
    allWins: away.x.aw,
    allLosses: away.x.al,
    awayWins: away.x.xw,
    awayLosses: away.x.xl,
  };

  const ophisRegular = evaluateSixEventVenueSplit({
    targetDate: targetDay,
    homeBuckets,
    awayBuckets,
    mode: VENUE_SPLIT_MODES.BLENDED_50_50,
    maxDates: effectiveXWindow,
    profile: OPERATION_PROFILES.V12_DEFAULT_16,
    scoringSystem: SCORING_SYSTEMS.GTE_V8,
    vortexToleranceMode,
    f8MsrfRequired: false,
  });
  const ophisF8 = evaluateSixEventVenueSplit({
    targetDate: targetDay,
    homeBuckets,
    awayBuckets,
    mode: VENUE_SPLIT_MODES.BLENDED_50_50,
    maxDates: effectiveXWindow,
    profile: OPERATION_PROFILES.V12_DEFAULT_16,
    scoringSystem: SCORING_SYSTEMS.GTE_V8,
    vortexToleranceMode,
    f8MsrfRequired: true,
  });

  // 2. GameSeer 285 ECHO & IsoLinear CONFIRM
  const gsCatalog = loadGameSeer285Catalog();
  const gsDual = evaluateGameSeerDualTrack(
    targetDay,
    {
      homeWins: home.x.aw.slice(-effectiveXWindow),
      homeLosses: home.x.al.slice(-effectiveXWindow),
      awayWins: away.x.aw.slice(-effectiveXWindow),
      awayLosses: away.x.al.slice(-effectiveXWindow),
    },
    gsCatalog,
  );
  const isoHW = evaluateIsoLinear(
    targetDay,
    home.x.aw.slice(-effectiveXWindow),
  );
  const isoHL = evaluateIsoLinear(
    targetDay,
    home.x.al.slice(-effectiveXWindow),
  );
  const isoAW = evaluateIsoLinear(
    targetDay,
    away.x.aw.slice(-effectiveXWindow),
  );
  const isoAL = evaluateIsoLinear(
    targetDay,
    away.x.al.slice(-effectiveXWindow),
  );
  const isoHomeRes = isoHW.hitCount + isoAL.hitCount;
  const isoAwayRes = isoAW.hitCount + isoHL.hitCount;

  // 3. 3-Engine Consensus (Regular & F8)
  const consensus = evaluateThreeEngineConsensus({
    ophisMatrix: ophisRegular.activeMatrix,
    gameSeerHomeSignal: gsDual.homeSignal,
    gameSeerAwaySignal: gsDual.awaySignal,
    isoLinearHomeResonance: isoHomeRes,
    isoLinearAwayResonance: isoAwayRes,
  });
  const f8Pick =
    ophisF8.activeMatrix.favoredSide !== 'NEUTRAL'
      ? ophisF8.activeMatrix.favoredSide
      : null;
  const f8Aligned = Boolean(
    consensus.pick && f8Pick && f8Pick === consensus.pick,
  );

  // Rules 61A/62: Dual-Track margin separation & Inverse Convergence clean polarity
  const mat = ophisRegular.activeMatrix;
  const rule61aActive =
    Math.abs(mat.homeSignal - mat.awaySignal) >= 2.0 ||
    mat.inverseConvergence === true ||
    mat.verdict === 'STRONG_HOME' ||
    mat.verdict === 'STRONG_AWAY';
  const rule62Clean =
    (consensus.pick === 'HOME' && mat.homeVPlus >= mat.awayVPlus) ||
    (consensus.pick === 'AWAY' && mat.awayVPlus >= mat.homeVPlus);

  // Opposing Small-MSRF (<= 45) Live-Wire Caution (0.5x multiplier, NEVER hard veto!)
  const smallMsrfCaution = evaluateOpposingSmallMsrfCaution({
    favoredSide: consensus.pick || mat.favoredSide || 'NEUTRAL',
    homeMsrfNumbers: mat.homeMsrfNumbers || [],
    awayMsrfNumbers: mat.awayMsrfNumbers || [],
  });

  // 4. Dual-Hawkes Momentum & Short-Rest Strain + Scoring-Pace Hawkes
  const homeWinMom = evalSeededHawkesComponents(
    home.hk.wm,
    home.hk.t,
    targetDay,
    SPORTS_MOMENTUM_KERNELS,
  );
  const homeLossMom = evalSeededHawkesComponents(
    home.hk.lm,
    home.hk.t,
    targetDay,
    SPORTS_MOMENTUM_KERNELS,
  );
  const homeStrain = evalSeededHawkesComponents(
    home.hk.st,
    home.hk.t,
    targetDay,
    SPORTS_STRAIN_KERNELS,
  );
  const awayWinMom = evalSeededHawkesComponents(
    away.hk.wm,
    away.hk.t,
    targetDay,
    SPORTS_MOMENTUM_KERNELS,
  );
  const awayLossMom = evalSeededHawkesComponents(
    away.hk.lm,
    away.hk.t,
    targetDay,
    SPORTS_MOMENTUM_KERNELS,
  );
  const awayStrain = evalSeededHawkesComponents(
    away.hk.st,
    away.hk.t,
    targetDay,
    SPORTS_STRAIN_KERNELS,
  );

  const homeRestDays =
    home.lastDay != null ? Math.max(1, targetDay - home.lastDay) : 7;
  const awayRestDays =
    away.lastDay != null ? Math.max(1, targetDay - away.lastDay) : 7;
  const homeShortRest = homeRestDays < 6;
  const awayShortRest = awayRestDays < 6;

  const homeNetMom = homeWinMom - homeLossMom;
  const awayNetMom = awayWinMom - awayLossMom;
  const deltaHawkesMom = homeNetMom - awayNetMom;
  const deltaHawkesStrain = awayStrain - homeStrain; // positive favors HOME (away more strained)
  const deltaElo = home.elo - away.elo;

  const homePaceSur = evalSeededHawkesComponents(
    home.pc.sur,
    home.pc.t,
    targetDay,
    SPORTS_PACE_KERNELS,
  );
  const awayPaceSur = evalSeededHawkesComponents(
    away.pc.sur,
    away.pc.t,
    targetDay,
    SPORTS_PACE_KERNELS,
  );
  const combinedScoringPace = roundN(homePaceSur + awayPaceSur, 4);

  // 5. Vovk-Shafer Split Conformal Intervals (80% & 90%, non-negative Game Totals)
  const confCfg = seed.conformal?.[normLeague] || seed.conformal.AFL;
  const eloProbHome = 1 / (1 + 10 ** (-(deltaElo + 32) / 400));
  const mktProbHome = marketProbs.pHome;
  const blendedProbHome = 0.7 * mktProbHome + 0.3 * eloProbHome;
  const marginScaleByLeague = {
    AFL: 72,
    AFLW: 48,
    NRL: 36,
    NFL: 28,
    EURO5: 3.1,
  };
  const paceScaleByLeague = {
    AFL: 8.5,
    AFLW: 4.5,
    NRL: 3.2,
    NFL: 3.0,
    EURO5: 0.35,
  };
  const expectedMarginHome = roundN(
    (blendedProbHome - 0.5) * (marginScaleByLeague[normLeague] || 30),
    2,
  );
  const baselineTotal =
    Number.isFinite(Number(totalOpenLine)) && Number(totalOpenLine) > 0
      ? Number(totalOpenLine)
      : confCfg.total.baselineTotal;
  const expectedTotal = roundN(
    Math.max(
      0,
      baselineTotal +
        combinedScoringPace * (paceScaleByLeague[normLeague] || 3.0),
    ),
    2,
  );

  const conformalMargin = buildSplitConformalIntervals({
    pointEstimate: expectedMarginHome,
    q80: confCfg.margin.q80,
    q90: confCfg.margin.q90,
    isGameTotal: false,
    calibrationN: confCfg.margin.n,
  });
  const conformalTotal = buildSplitConformalIntervals({
    pointEstimate: expectedTotal,
    q80: confCfg.total.q80,
    q90: confCfg.total.q90,
    isGameTotal: true,
    calibrationN: confCfg.total.n,
  });

  // 6. 4-Way Directional Line-Adjusted Gaussian Opening-to-Closing CLV%
  const disp = seed.frozenDiscoveryDispersion || {};
  const sigmaMargin = disp.sigmaMargin?.[normLeague]?.sigma ?? 16.5;
  const sigmaTotal = disp.sigmaTotals?.[normLeague]?.sigma ?? 13.5;

  const clv = {
    moneylineHome:
      closeHomeOdds && closeAwayOdds
        ? computeLineAdjustedClv({
            marketType: LINE_CLV_MARKET_TYPES.MONEYLINE,
            openOdds: hDec,
            openOppOdds: aDec,
            closeOdds: Number(closeHomeOdds),
            closeOppOdds: Number(closeAwayOdds),
          })
        : null,
    moneylineAway:
      closeHomeOdds && closeAwayOdds
        ? computeLineAdjustedClv({
            marketType: LINE_CLV_MARKET_TYPES.MONEYLINE,
            openOdds: aDec,
            openOppOdds: hDec,
            closeOdds: Number(closeAwayOdds),
            closeOppOdds: Number(closeHomeOdds),
          })
        : null,
    handicapHome:
      handicapHomeOpenOdds &&
      handicapAwayOpenOdds &&
      handicapHomeCloseOdds &&
      handicapAwayCloseOdds &&
      handicapOpenLine != null &&
      handicapCloseLine != null
        ? computeLineAdjustedClv({
            marketType: LINE_CLV_MARKET_TYPES.HANDICAP_HOME,
            openOdds: Number(handicapHomeOpenOdds),
            openOppOdds: Number(handicapAwayOpenOdds),
            closeOdds: Number(handicapHomeCloseOdds),
            closeOppOdds: Number(handicapAwayCloseOdds),
            openLine: Number(handicapOpenLine),
            closeLine: Number(handicapCloseLine),
            sigma: sigmaMargin,
          })
        : null,
    handicapAway:
      handicapHomeOpenOdds &&
      handicapAwayOpenOdds &&
      handicapHomeCloseOdds &&
      handicapAwayCloseOdds &&
      handicapOpenLine != null &&
      handicapCloseLine != null
        ? computeLineAdjustedClv({
            marketType: LINE_CLV_MARKET_TYPES.HANDICAP_AWAY,
            openOdds: Number(handicapAwayOpenOdds),
            openOppOdds: Number(handicapHomeOpenOdds),
            closeOdds: Number(handicapAwayCloseOdds),
            closeOppOdds: Number(handicapHomeCloseOdds),
            openLine: Number(handicapOpenLine),
            closeLine: Number(handicapCloseLine),
            sigma: sigmaMargin,
          })
        : null,
    totalOver:
      totalOverOpenOdds &&
      totalUnderOpenOdds &&
      totalOverCloseOdds &&
      totalUnderCloseOdds &&
      totalOpenLine != null &&
      totalCloseLine != null
        ? computeLineAdjustedClv({
            marketType: LINE_CLV_MARKET_TYPES.TOTAL_OVER,
            openOdds: Number(totalOverOpenOdds),
            openOppOdds: Number(totalUnderOpenOdds),
            closeOdds: Number(totalOverCloseOdds),
            closeOppOdds: Number(totalUnderCloseOdds),
            openLine: Number(totalOpenLine),
            closeLine: Number(totalCloseLine),
            sigma: sigmaTotal,
          })
        : null,
    totalUnder:
      totalOverOpenOdds &&
      totalUnderOpenOdds &&
      totalOverCloseOdds &&
      totalUnderCloseOdds &&
      totalOpenLine != null &&
      totalCloseLine != null
        ? computeLineAdjustedClv({
            marketType: LINE_CLV_MARKET_TYPES.TOTAL_UNDER,
            openOdds: Number(totalUnderOpenOdds),
            openOppOdds: Number(totalOverOpenOdds),
            closeOdds: Number(totalUnderCloseOdds),
            closeOppOdds: Number(totalOverCloseOdds),
            openLine: Number(totalOpenLine),
            closeLine: Number(totalCloseLine),
            sigma: sigmaTotal,
          })
        : null,
  };

  // 7. Evaluate Sealed ENG_01..ENG_06 + EXPERIMENTAL_OPT_IN with Single-Shot Caps
  const engCfg = seed.engines || {};
  const signals = [];

  const buildSignal = ({
    engineMeta,
    tier,
    side,
    market,
    decimalOdds,
    pMkt,
    rationale,
    maxUnitsOverride = null,
    applySmallMsrf = false,
  }) => {
    const logitStep = computeLogitOffsetLikelihoodStep({
      pMkt,
      deltaEta: engineMeta.deltaEta,
      outcome: 'PENDING',
    });
    const kelly = computeBakerMcHaleKelly({
      decimalOdds,
      pModel: logitStep.pModel,
      sigmaEst: engineMeta.sigmaEst,
      nHold: engineMeta.nHold,
      nLiveScriptorium,
      kellyFraction: engineMeta.kellyFraction,
      maxStakeUnits: maxUnitsOverride ?? engineMeta.maxUnits,
      smallMsrfMultiplier: applySmallMsrf
        ? smallMsrfCaution.recommendedSizeMultiplier
        : 1.0,
    });
    return {
      engineId: engineMeta.engineId,
      tier,
      badge: engineMeta.productionBadge,
      market,
      side,
      decimalOdds: roundN(decimalOdds, 3),
      pMkt: logitStep.pMkt,
      pModel: logitStep.pModel,
      deltaEta: engineMeta.deltaEta,
      muEv: kelly.muEv,
      bakerMcHale: kelly,
      recommendedStakeUnits: kelly.stakeUnits,
      smallMsrfCautionApplied: Boolean(
        applySmallMsrf && smallMsrfCaution.cautionActive,
      ),
      rationale,
    };
  };

  // ENG_01 — AFL / AFLW Three-Engine Consensus x Dual-Hawkes Moneyline (Single-Shot Hierarchy)
  if (normLeague === 'AFL' || normLeague === 'AFLW') {
    const pickSide = consensus.pick;
    const hawkesSupportsPick =
      (pickSide === 'HOME' && deltaHawkesMom >= -0.05) ||
      (pickSide === 'AWAY' && deltaHawkesMom <= 0.05);
    if (pickSide && hawkesSupportsPick && (rule61aActive || rule62Clean)) {
      const aligned =
        consensus.alignmentTier === 'TRIPLE_AGREE' ||
        consensus.alignmentTier === 'CORE_CONFIRM_ECHO_DRAW';
      if (aligned) {
        const isApex = f8Aligned;
        const tier = isApex ? 'TIER_1_APEX' : 'TIER_2_BASE';
        const meta = engCfg.ENG_01_AFLW_CONSENSUS_HAWKES_ML;
        const sideOdds = pickSide === 'HOME' ? hDec : aDec;
        const sidePMkt =
          pickSide === 'HOME' ? marketProbs.pHome : marketProbs.pAway;
        signals.push(
          buildSignal({
            engineMeta: meta,
            tier,
            side: pickSide,
            market: 'MONEYLINE',
            decimalOdds: sideOdds,
            pMkt: sidePMkt,
            maxUnitsOverride: isApex ? meta.maxUnits : meta.tier2MaxUnits,
            applySmallMsrf: true,
            rationale: isApex
              ? `ENG_01 Apex: ${consensus.alignmentTier} + F8 Ghost Filter + Rules 61A/62 + Δλ_Hawkes`
              : `ENG_01 Tier-2 Base: ${consensus.alignmentTier} + Rules 61A/62 + Δλ_Hawkes (F8 inactive)`,
          }),
        );
      }
    }

    // ENG_05 / ENG_06 — AFL Totals Opening CLV (Structurally Disjoint OVER vs UNDER)
    if (normLeague === 'AFL') {
      const ovOdds = Number(totalOverOpenOdds) || 1.9;
      const unOdds = Number(totalUnderOpenOdds) || 1.9;
      const totProbs = vigFreeTwoWayDecimalProbs(ovOdds, unOdds);
      if (venue.indoor && combinedScoringPace > 0) {
        signals.push(
          buildSignal({
            engineMeta: engCfg.ENG_05_AFL_TOTALS_MARVEL_INDOOR_OVER,
            tier: 'TIER_1_APEX',
            side: 'OVER',
            market: 'TOTALS_OVER_OPEN',
            decimalOdds: ovOdds,
            pMkt: totProbs.pHome,
            rationale: `ENG_05 Apex: Indoor Roof (${venue.name}) + Positive Scoring-Pace Hawkes (${combinedScoringPace})`,
          }),
        );
      } else if (
        combinedScoringPace <=
        (engCfg.ENG_06_AFL_TOTALS_LOW_PACE_UNDER?.lowPaceQ30Threshold ?? -0.28)
      ) {
        signals.push(
          buildSignal({
            engineMeta: engCfg.ENG_06_AFL_TOTALS_LOW_PACE_UNDER,
            tier: 'TIER_2_BASE',
            side: 'UNDER',
            market: 'TOTALS_UNDER_OPEN',
            decimalOdds: unOdds,
            pMkt: totProbs.pAway,
            rationale: `ENG_06 Base: Low Scoring-Pace Hawkes (${combinedScoringPace} <= q30)`,
          }),
        );
      }
    }
  }

  // ENG_02 / ENG_03 / ENG_04 — NRL Short-Rest Strain + Elo / Consensus Opening CLV
  if (normLeague === 'NRL') {
    const hcapSide =
      awayShortRest && deltaElo > 15
        ? 'HOME'
        : homeShortRest && deltaElo < -15
          ? 'AWAY'
          : null;
    const hcapHomeDec = Number(handicapHomeOpenOdds) || 1.9;
    const hcapAwayDec = Number(handicapAwayOpenOdds) || 1.9;
    const hcapProbs = vigFreeTwoWayDecimalProbs(hcapHomeDec, hcapAwayDec);

    let eng02Fired = false;
    if (hcapSide) {
      eng02Fired = true;
      const sideOdds = hcapSide === 'HOME' ? hcapHomeDec : hcapAwayDec;
      const sideP = hcapSide === 'HOME' ? hcapProbs.pHome : hcapProbs.pAway;
      signals.push(
        buildSignal({
          engineMeta: engCfg.ENG_02_NRL_HCAP_STRAIN_ELO_OPEN_CLV,
          tier: 'TIER_1_APEX',
          side: hcapSide,
          market: 'HANDICAP_OPEN',
          decimalOdds: sideOdds,
          pMkt: sideP,
          rationale: `ENG_02 Apex: Opponent Short-Rest (<6d) Strain + Rolling Elo Edge (ΔElo=${roundN(deltaElo, 1)})`,
        }),
      );
      const mlSideOdds = hcapSide === 'HOME' ? hDec : aDec;
      const mlSideP =
        hcapSide === 'HOME' ? marketProbs.pHome : marketProbs.pAway;
      signals.push(
        buildSignal({
          engineMeta: engCfg.ENG_04_NRL_ML_STRAIN_ELO_OPEN_CLV,
          tier: 'TIER_1_APEX',
          side: hcapSide,
          market: 'MONEYLINE_OPEN',
          decimalOdds: mlSideOdds,
          pMkt: mlSideP,
          rationale: `ENG_04 Apex: Cleaned Short-Rest Strain + Elo Opening CLV (shared <= 3.0u cap with ENG_02)`,
        }),
      );
    }

    // ENG_03 strictly suppressed when ENG_02 active!
    if (
      !eng02Fired &&
      consensus.pick &&
      (consensus.alignmentTier === 'TRIPLE_AGREE' ||
        consensus.alignmentTier === 'CORE_CONFIRM_ECHO_DRAW')
    ) {
      const sideOdds = consensus.pick === 'HOME' ? hcapHomeDec : hcapAwayDec;
      const sideP =
        consensus.pick === 'HOME' ? hcapProbs.pHome : hcapProbs.pAway;
      signals.push(
        buildSignal({
          engineMeta: engCfg.ENG_03_NRL_HCAP_ALIGNED_HAWKES_OPEN_CLV,
          tier: 'TIER_2_BASE',
          side: consensus.pick,
          market: 'HANDICAP_OPEN',
          decimalOdds: sideOdds,
          pMkt: sideP,
          rationale: `ENG_03 Base: ${consensus.alignmentTier} + Dual-Hawkes Opening CLV (ENG_02 inactive)`,
        }),
      );
    }

    // Experimental Opt-In: NRL High Scoring Pace OVER
    if (combinedScoringPace >= 0.45) {
      const ovOdds = Number(totalOverOpenOdds) || 1.9;
      const unOdds = Number(totalUnderOpenOdds) || 1.9;
      const totProbs = vigFreeTwoWayDecimalProbs(ovOdds, unOdds);
      signals.push(
        buildSignal({
          engineMeta: engCfg.EXP_NRL_HIGH_PACE_OVER,
          tier: 'SHADOW_OPT_IN',
          side: 'OVER',
          market: 'TOTALS_OVER_OPEN',
          decimalOdds: ovOdds,
          pMkt: totProbs.pHome,
          rationale: `Experimental Opt-In: NRL High Scoring-Pace Hawkes OVER (${combinedScoringPace})`,
        }),
      );
    }
  }

  // Experimental Opt-In — NFL Aligned + Dual-Hawkes
  if (normLeague === 'NFL' && consensus.pick) {
    const aligned =
      consensus.alignmentTier === 'TRIPLE_AGREE' ||
      consensus.alignmentTier === 'CORE_CONFIRM_ECHO_DRAW';
    if (aligned) {
      const sideOdds = consensus.pick === 'HOME' ? hDec : aDec;
      const sideP =
        consensus.pick === 'HOME' ? marketProbs.pHome : marketProbs.pAway;
      signals.push(
        buildSignal({
          engineMeta: engCfg.EXP_NFL_ALIGNED_HAWKES,
          tier: 'SHADOW_OPT_IN',
          side: consensus.pick,
          market: 'MONEYLINE',
          decimalOdds: sideOdds,
          pMkt: sideP,
          applySmallMsrf: true,
          rationale: `Experimental Opt-In: NFL ${consensus.alignmentTier} (-1.5h Sun) + Δλ_Hawkes`,
        }),
      );
    }
  }

  // Experimental Opt-In — Euro-5 Low Pace UNDER
  if (normLeague === 'EURO5' && combinedScoringPace <= -0.25) {
    const ovOdds = Number(totalOverOpenOdds) || 1.9;
    const unOdds = Number(totalUnderOpenOdds) || 1.9;
    const totProbs = vigFreeTwoWayDecimalProbs(ovOdds, unOdds);
    signals.push(
      buildSignal({
        engineMeta: engCfg.EXP_EURO5_LOW_PACE_UNDER,
        tier: 'SHADOW_OPT_IN',
        side: 'UNDER',
        market: 'TOTALS_UNDER_OPEN',
        decimalOdds: unOdds,
        pMkt: totProbs.pAway,
        rationale: `Experimental Opt-In: Euro-5 Low Scoring-Pace Hawkes UNDER (${combinedScoringPace})`,
      }),
    );
  }

  // Enforce global cross-market Single-Match Stake Cap <= 3.0u
  let cumulativeUnits = 0;
  for (const sig of signals) {
    const remaining = Math.max(0, roundN(3.0 - cumulativeUnits, 3));
    if (sig.recommendedStakeUnits > remaining) {
      sig.recommendedStakeUnits = remaining;
      sig.crossMarketCapped = true;
    }
    cumulativeUnits = roundN(cumulativeUnits + sig.recommendedStakeUnits, 3);
  }

  // Optional integer PUSH settlement preview
  let pushSettlementPreview = null;
  if (
    Number.isFinite(Number(testActualTotal)) &&
    Number.isFinite(Number(totalOpenLine))
  ) {
    pushSettlementPreview = {
      over: settleTotalBet(
        Number(testActualTotal),
        Number(totalOpenLine),
        'OVER',
        Number(totalOverOpenOdds) || 1.9,
      ),
      under: settleTotalBet(
        Number(testActualTotal),
        Number(totalOpenLine),
        'UNDER',
        Number(totalUnderOpenOdds) || 1.9,
      ),
    };
  }

  const topSignal = signals[0] || null;
  const overallBadge = topSignal ? topSignal.badge : 'PASS';

  return {
    regime: MATH_REGIMES.REGIME_3_WEEKLY_SPORTS_CLV,
    epistemicBadge: overallBadge,
    league: normLeague,
    matchDate,
    effectiveDiurnalDate: effectiveMatchDate,
    diurnalShiftApplied: diurnal.shifted,
    venue,
    home: {
      id: home.id,
      name: home.name,
      code: home.code,
      elo: home.elo,
      restDays: homeRestDays,
      shortRest: homeShortRest,
      netHawkesMomentum: roundN(homeNetMom, 3),
      hawkesStrain: roundN(homeStrain, 3),
      scoringPace: roundN(homePaceSur, 3),
      lastDate: home.lastDate,
    },
    away: {
      id: away.id,
      name: away.name,
      code: away.code,
      elo: away.elo,
      restDays: awayRestDays,
      shortRest: awayShortRest,
      netHawkesMomentum: roundN(awayNetMom, 3),
      hawkesStrain: roundN(awayStrain, 3),
      scoringPace: roundN(awayPaceSur, 3),
      lastDate: away.lastDate,
    },
    xWindowEnforced: effectiveXWindow,
    rule54Blocked,
    overround: roundN(overround, 4),
    marketProbs: {
      pHome: roundN(marketProbs.pHome, 4),
      pAway: roundN(marketProbs.pAway, 4),
      ...(marketProbs.pDraw != null
        ? { pDraw: roundN(marketProbs.pDraw, 4) }
        : {}),
    },
    ophisDualTrack: {
      vortexToleranceMode,
      verdict: mat.verdict,
      favoredSide: mat.favoredSide,
      homeSignal: roundN(mat.homeSignal, 2),
      awaySignal: roundN(mat.awaySignal, 2),
      homeVPlus: roundN(mat.homeVPlus, 2),
      homeVMinus: roundN(mat.homeVMinus, 2),
      awayVPlus: roundN(mat.awayVPlus, 2),
      awayVMinus: roundN(mat.awayVMinus, 2),
      inverseConvergence: Boolean(mat.inverseConvergence),
      f8Pick,
      f8Aligned,
      rule61aActive,
      rule62Clean,
      smallMsrfCaution,
    },
    consensus,
    hawkes: {
      deltaElo: roundN(deltaElo, 1),
      deltaMomentum: roundN(deltaHawkesMom, 3),
      deltaStrain: roundN(deltaHawkesStrain, 3),
      combinedScoringPace,
    },
    conformal: {
      marginHome: conformalMargin,
      gameTotal: conformalTotal,
    },
    clv,
    signals,
    totalRecommendedUnits: cumulativeUnits,
    disposition: signals.length > 0 ? 'ACTIONABLE_SIGNAL' : 'PASS',
    pushSettlementPreview,
  };
}

/* ============================================================================
 * REGIME 4 — ROLLING HURST RANDOM-WALK VETO + 0.5x–2.0x WEEKLY DCA + SUBJECTIVE
 * ============================================================================ */

export function evaluateRegime4MacroDcaAndOperator({
  asset = 'GOLD',
  returns = null,
  prices = null,
  year = new Date().getUTCFullYear(),
  operatorContainer = null,
  targetDate = fromUtcDayNumber(Math.floor(Date.now() / MILLIS_PER_DAY)),
  vortexToleranceMode = VORTEX_TOLERANCE_MODES.EXACT_INTEGER_TENTHS,
} = {}) {
  const assetCode = String(asset || 'GOLD')
    .trim()
    .toUpperCase();
  const assetRef =
    MACRO_8_ASSET_HOLD_METRICS.find((m) => m.code === assetCode) ||
    MACRO_8_ASSET_HOLD_METRICS[0];

  let logReturns = Array.isArray(returns)
    ? returns.filter(Number.isFinite)
    : null;
  let lastClose = null;
  let lastDate = null;
  let source = 'CUSTOM_SERIES';

  if (!logReturns && Array.isArray(prices) && prices.length >= 25) {
    logReturns = [];
    for (let i = 1; i < prices.length; i += 1) {
      if (prices[i] > 0 && prices[i - 1] > 0) {
        logReturns.push(Math.log(prices[i] / prices[i - 1]));
      }
    }
    lastClose = prices[prices.length - 1];
  }

  if (!logReturns) {
    const bundled = loadBundledMarketLogReturns(assetRef.code);
    if (bundled) {
      logReturns = bundled.returns;
      lastClose = bundled.lastClose;
      lastDate = bundled.lastDate;
      source = `BUNDLED_FIXTURE:${assetRef.fixtureFile}`;
    } else {
      source = 'STAGE22_HOLDOUT_CALIBRATED_REFERENCE';
    }
  }

  let hurst126 = null;
  let hurst252 = null;
  if (logReturns && logReturns.length >= 40) {
    const slice126 = logReturns.slice(-Math.min(126, logReturns.length));
    const slice252 = logReturns.slice(-Math.min(252, logReturns.length));
    hurst126 = computeCombinedHurst(slice126);
    hurst252 = computeCombinedHurst(slice252);
  } else {
    // Calibrated reference Hurst from Stage 2.2 empirical Holdout distribution
    const hEst = assetRef.randomWalkVetoPct > 55 ? 0.505 : 0.435;
    hurst126 = {
      h: hEst,
      hRS: hEst,
      hDfa: hEst,
      regime: classifyHurstRegime(hEst),
    };
    hurst252 = {
      h: hEst,
      hRS: hEst,
      hDfa: hEst,
      regime: classifyHurstRegime(hEst),
    };
  }

  const hActive = hurst126.h;
  const regimeGate = classifyHurstRegime(hActive);
  const randomWalkVeto = regimeGate === HURST_REGIMES.RANDOM_WALK_VETO;

  // Compute deterministic 0.5x–2.0x Weekly Tranche DCA tilt
  // In RANDOM_WALK_VETO (0.45 <= H <= 0.55): strictly hold neutral 1.0x equal-dollar DCA!
  let trancheMultiplier = 1.0;
  let dcaGuidance = 'NEUTRAL_1_0X_RANDOM_WALK_VETO';
  if (!randomWalkVeto) {
    if (regimeGate === HURST_REGIMES.MEAN_REVERTING) {
      // Check trailing 20-bar drawdown / z-score if prices available
      let tilt = 1.25;
      if (logReturns && logReturns.length >= 20) {
        const recent20 = logReturns.slice(-20).reduce((a, b) => a + b, 0);
        // Buy deeper on dips (up to 2.0x), trim into spikes (down to 0.5x)
        tilt = Math.max(0.5, Math.min(2.0, 1.0 - recent20 * 6.5));
      }
      trancheMultiplier = roundN(tilt, 2);
      dcaGuidance =
        trancheMultiplier > 1.1
          ? 'ACCUMULATE_DIP_MEAN_REVERTING'
          : trancheMultiplier < 0.9
            ? 'TRIM_SPIKE_MEAN_REVERTING'
            : 'BASE_1_0X_MEAN_REVERTING';
    } else {
      // Persistent trend (>0.55): steady disciplined accumulation 1.0x–1.35x
      trancheMultiplier = roundN(
        Math.min(2.0, 1.0 + (hActive - 0.55) * 2.5),
        2,
      );
      dcaGuidance = 'PERSISTENT_TREND_DISCIPLINED_TILT';
    }
  }

  // Optional generic mathematical SUBJECTIVE_OPERATOR (.oph) evaluation (X_last = evaluation timestamp)
  let subjectiveOperatorEval = null;
  if (operatorContainer && Array.isArray(operatorContainer.dates)) {
    const evalDate = fromUtcDayNumber(toUtcDayNumber(targetDate));
    const datesWithAnchor = [...operatorContainer.dates];
    if (datesWithAnchor[datesWithAnchor.length - 1] !== evalDate) {
      datesWithAnchor.push(evalDate);
    }
    const container = buildLayeredOphContainer({
      layer: OPH_CONTAINER_LAYERS.SUBJECTIVE_OPERATOR,
      name: operatorContainer.name || 'Generic Subjective Operator',
      evaluationDate: evalDate,
      tracks: [
        {
          name:
            operatorContainer.trackName || 'Operator Mathematical Anchor Track',
          dates: datesWithAnchor,
        },
      ],
    });
    const validation = validateOphContainerLayer(container);
    const v12 = runGenuineOphisV12({
      dates: datesWithAnchor,
      scoringSystem: SCORING_SYSTEMS.GTE_V8,
      vortexToleranceMode,
    });
    subjectiveOperatorEval = {
      layer: OPH_CONTAINER_LAYERS.SUBJECTIVE_OPERATOR,
      epistemicBadge: EPISTEMIC_BADGES.COMPETING_HYPOTHESIS,
      evaluationAnchorXLast: evalDate,
      validation,
      topHits: (v12.processed || []).slice(0, 10),
    };
  }

  return {
    regime: MATH_REGIMES.REGIME_4_MACRO_DCA_AND_OPERATOR,
    epistemicBadge: EPISTEMIC_BADGES.VERIFIED_CORE,
    asset: assetRef.code,
    assetName: assetRef.name,
    source,
    lastDate,
    lastClose: lastClose != null ? roundN(lastClose, 4) : null,
    hurst126,
    hurst252,
    regimeGate,
    randomWalkVeto,
    trancheMultiplier,
    trancheBounds: [0.5, 2.0],
    dcaGuidance,
    all8AssetsHoldoutSummary: MACRO_8_ASSET_HOLD_METRICS,
    holdoutSortinoPositiveCount: '8/8',
    isometricYear: computeIsometricYearMatrix(
      Number.isFinite(Number(year)) ? Math.trunc(Number(year)) : 2026,
    ),
    gannZigZagBlocked: true,
    subjectiveOperatorEval,
  };
}

/* ============================================================================
 * UNIFIED CONTEXT-AWARE SITUATION MATH ROUTER (ZERO LLM MENTAL MATH)
 * ============================================================================ */

/**
 * Classify a natural-language query into one of the 4 verified planetary
 * math regimes. Returns `null` if the query is non-Chronos general globe chat.
 *
 * @param {string} query
 */
export function classifyChronosRegime(query = '') {
  const q = String(query || '').trim();
  if (!q) return null;

  if (
    /\bchronicon\b|\bisometric\b|\b5239\s*bce\b|\b-5238\b|\b2106\b|\b2040\b|\b2046\b|\b713\s*bce\b|\b2178\b|\bphoenix\s*138|\b792\s*yr|\bnemesis\b|\b552\s*yr|\b1656\s*yr|\bsacred\s+year|\b360d\b|\bjdn\b|\b1582\b|\b1752\b|\bholoflective\b|\bholofractal\b|\bbaktun\b|\bepicenter\b|\bpalindromic\b|\b2e\s*-\s*t\b|\bsimulacrum\b|\bvapor\s+canopy\b|\bsumerian\s+shar\b|\b670\s*yr\b|\b1229\s*yr\b|\byear[- ]unit\b/i.test(
      q,
    )
  ) {
    return MATH_REGIMES.REGIME_1_CHRONICON_MACRO;
  }

  if (
    /\bcsep\b|\bcsep-?532\b|\bseismic\b|\bearthquake|\bb-?drop|\baki-?utsu|\betas\b|\blaic\b|\bbartels\b|\bg2\+|\bgic\b|\bkp\b|\bgeomagnetic|\bspace\s+weather|\bsyzygy\b|\beclipse\b|\blandscheidt|\bssb\b|\bnelson\b|\bstorm[- ]to[- ]quake/i.test(
      q,
    )
  ) {
    return MATH_REGIMES.REGIME_2_CSEP_GEOPHYSICS_SPACE;
  }

  if (
    /\baflw?\b|\bnrl\b|\bnfl\b|\beuro-?5\b|\bmlb\b|\bbaseball\b|\bclv\b|\bhandicap\b|\bmoneyline\b|\bover\/under|\btotals?\b|\bkelly\b|\bbaker[- ]mchale|\bconformal\b|\bville\b|\be-?process|\brule\s*54\b|\brule\s*61|\bgameseer\b|\bisolinear\b|\bhawkes\b|\bscriptorium\b|\bnecropolis\b|\bdormant\s+vault\b|\bophis\b|\bmsrf\b|\bz-?inversion/i.test(
      q,
    )
  ) {
    return MATH_REGIMES.REGIME_3_WEEKLY_SPORTS_CLV;
  }

  if (
    /\bhurst\b|\brandom[- ]walk\s+veto|\bdca\b|\btranche\b|\bgold\b|\bsilver\b|\bcopper\b|\buranium\b|\baxjo\b|\bspx\b|\bbtc\b|\bgann\b|\bzigzag\b|\bbenner\b|\bsubjective_operator\b|\bsortino\b/i.test(
      q,
    )
  ) {
    return MATH_REGIMES.REGIME_4_MACRO_DCA_AND_OPERATOR;
  }

  return null;
}

/**
 * Main Context-Aware Situation Math Router entry point.
 * Enforces the Zero LLM Mental Math Law: executes deterministic JavaScript math
 * and returns a structured result + compact deterministic grounding summary.
 *
 * @param {{
 *   query?: string,
 *   regime?: string | null,
 *   payload?: object,
 *   nowUtcMs?: number,
 * }} params
 */
export async function routeSituationMathQuery({
  query = '',
  regime = null,
  payload = {},
  nowUtcMs = Date.now(),
} = {}) {
  const quarantines = detectQuarantinedClaims(query, payload);
  const resolvedRegime =
    regime && MATH_REGIMES[regime]
      ? MATH_REGIMES[regime]
      : classifyChronosRegime(query) || MATH_REGIMES.REGIME_1_CHRONICON_MACRO;

  let result = null;
  let epistemicBadge = EPISTEMIC_BADGES.VERIFIED_CORE;
  let groundingLines = [];

  // Hard short-circuit if daily MLB is requested directly
  const mlbViolation = quarantines.find(
    (v) => v.code === 'DAILY_MLB_LOCKED_PASS',
  );
  if (mlbViolation) {
    epistemicBadge = EPISTEMIC_BADGES.QUARANTINED_NOISE;
    result = {
      regime: MATH_REGIMES.REGIME_3_WEEKLY_SPORTS_CLV,
      disposition: 'PASS',
      blocked: true,
      quarantine: mlbViolation,
    };
    groundingLines = [
      `REGIME=REGIME_3_WEEKLY_SPORTS_CLV BADGE=QUARANTINED_NOISE DISPOSITION=PASS`,
      mlbViolation.remediation,
    ];
    return {
      ok: true,
      zeroLlmMentalMath: true,
      regime: MATH_REGIMES.REGIME_3_WEEKLY_SPORTS_CLV,
      epistemicBadge,
      quarantines,
      result,
      groundingSummary: groundingLines.join(' | '),
    };
  }

  if (resolvedRegime === MATH_REGIMES.REGIME_1_CHRONICON_MACRO) {
    const yearMatch = /\b(1\d{3}|20\d{2}|21\d{2})\b/.exec(query);
    const targetYear =
      payload?.year ?? (yearMatch ? Number(yearMatch[1]) : 2040);
    result = evaluateRegime1Chronicon({
      year: targetYear,
      dateA: payload?.dateA ?? null,
      dateB: payload?.dateB ?? null,
      calendarRegime: payload?.calendarRegime ?? 'REFORM_1582',
      nowUtcMs,
    });
    const numMatch = /\b(\d{2,4})\b/.exec(query);
    if (numMatch) {
      const holoHit = lookupHoloflectiveSum(Number(numMatch[1]));
      if (holoHit.matched) {
        result.queriedHoloflectiveHit = holoHit;
      }
    }
    if (payload?.x1 && payload?.x2) {
      result.holofractalProjection = computeForwardHolofractalProjection({
        x1: payload.x1,
        x2: payload.x2,
        mode: payload.mode || 'DAYS',
      });
    }
    epistemicBadge = result.epistemicBadge;
    const locks = result.isometricMatrix.locks
      .map((l) => `${l.mirrorYear}(${l.vectors.join('+')})`)
      .join(', ');
    const baktun = result.baktunClock;
    groundingLines = [
      `REGIME=REGIME_1_CHRONICON_MACRO BADGE=${epistemicBadge}`,
      `Chronicon: -5238 + 3*2448 = +2106 (${result.chroniconReset.triadTotalYears}yr, ${result.chroniconReset.triadSacred360Years} sacred-360yr)`,
      `Piecewise 13-Baktun: -3113 + 864000/360 = -713.0 -> Julian +${baktun.segment2.julianEndYear} CE / Tropical +${baktun.segment2.tropicalEndYear} CE (Oct 2046, 0 slip)`,
      `Holoflective 63-Pair Catalog (9 Major* + Immortal Loop 2178*4=8712); Year ${result.targetYear} 8-Vector Isometric Mirrors: [1971]=${result.isometricMatrix.vectors['[1971]']}, [2178]=${result.isometricMatrix.vectors['[2178]']}, [138yr]=${result.isometricMatrix.vectors['[138yr]']}${locks ? `; Locks: ${locks}` : ''}`,
    ];
  } else if (resolvedRegime === MATH_REGIMES.REGIME_2_CSEP_GEOPHYSICS_SPACE) {
    result = await evaluateRegime2GeophysicsSpace({
      nowUtcMs,
      fetchLive: Boolean(payload?.fetchLive),
      topAlertLimit: payload?.topAlertLimit ?? 15,
    });
    epistemicBadge =
      quarantines.length > 0
        ? EPISTEMIC_BADGES.QUARANTINED_NOISE
        : EPISTEMIC_BADGES.VERIFIED_CORE;
    const c = result.seismic.counts;
    const g2 = result.spaceWeatherG2.today;
    const topCell = result.seismic.topAlerts[0];
    groundingLines = [
      `REGIME=REGIME_2_CSEP_GEOPHYSICS_SPACE BADGE=${epistemicBadge}`,
      `ENG_07 CSEP-532 (532 active cells): CRITICAL_LAIC=${c.CRITICAL_LAIC}, WARNING=${c.WARNING}, WATCH=${c.WATCH}${topCell ? `; Top=${topCell.regionName || 'Tectonic Belt'} #${topCell.cellKey} (${topCell.tier}, b(t)=${topCell.bValue}, ETAS=${topCell.etasScore}, infra=${topCell.infra.total})` : ''}`,
      `ENG_08 NOAA G2+ (27.2753d Bartels): ${g2.status} score=${g2.bartelsScore}/${g2.thresholdQ80}`,
    ];
  } else if (resolvedRegime === MATH_REGIMES.REGIME_3_WEEKLY_SPORTS_CLV) {
    if (payload?.homeTeam && payload?.awayTeam) {
      result = evaluateRegime3SportsMatchup({
        ...payload,
        xWindowSize: quarantines.some(
          (v) => v.code === 'RULE_54_2_3_XDATE_CAP_BLOCKED',
        )
          ? X_DATE_WINDOW_BOUNDS.DEFAULT
          : payload?.xWindowSize,
      });
      epistemicBadge =
        quarantines.length > 0 && result.signals?.length === 0
          ? EPISTEMIC_BADGES.QUARANTINED_NOISE
          : result.epistemicBadge;
      groundingLines = [
        `REGIME=REGIME_3_WEEKLY_SPORTS_CLV BADGE=${epistemicBadge}`,
        `${result.league}: ${result.home?.name} vs ${result.away?.name} (${result.effectiveDiurnalDate})`,
        `Consensus=${result.consensus?.alignmentTier}(${result.consensus?.pick || 'PASS'}), Signals=${result.signals?.length || 0}, TotalStake=${result.totalRecommendedUnits || 0}u`,
      ];
    } else {
      const seed = loadSportsTeamStateSeed();
      result = {
        regime: MATH_REGIMES.REGIME_3_WEEKLY_SPORTS_CLV,
        clubCount: seed.clubCount,
        leagueCounts: seed.leagueCounts,
        xDateWindowPolicy: `${X_DATE_WINDOW_BOUNDS.MIN_VERIFIED}–${X_DATE_WINDOW_BOUNDS.MAX_VERIFIED} verified (Rule 54 2–3 cap permanently blocked)`,
        overroundGuard: [OVERROUND_BOUNDS.MIN, OVERROUND_BOUNDS.MAX],
        mlbDisposition: 'PERMANENTLY_LOCKED_PASS',
        sealedSportsEngines: [
          'ENG_01_AFLW_CONSENSUS_HAWKES_ML',
          'ENG_02_NRL_HCAP_STRAIN_ELO_OPEN_CLV',
          'ENG_03_NRL_HCAP_ALIGNED_HAWKES_OPEN_CLV',
          'ENG_04_NRL_ML_STRAIN_ELO_OPEN_CLV',
          'ENG_05_AFL_TOTALS_MARVEL_INDOOR_OVER',
          'ENG_06_AFL_TOTALS_LOW_PACE_UNDER',
        ],
      };
      epistemicBadge =
        quarantines.length > 0
          ? EPISTEMIC_BADGES.QUARANTINED_NOISE
          : EPISTEMIC_BADGES.VERIFIED_CORE;
      groundingLines = [
        `REGIME=REGIME_3_WEEKLY_SPORTS_CLV BADGE=${epistemicBadge}`,
        `Pre-hydrated ${seed.clubCount} clubs (AFL/AFLW/NRL/NFL/Euro-5), verified 8–15 X-date window, [0.99,1.25] overround guard, MLB locked PASS`,
      ];
    }
  } else {
    const assetMatch =
      /\b(gold|xau|silver|xag|copper|oil|uranium|btc|bitcoin|spx|axjo|asx)\b/i.exec(
        query,
      );
    const mapAsset = (tok) => {
      const t = String(tok || '').toUpperCase();
      if (t === 'XAU') return 'GOLD';
      if (t === 'XAG') return 'SILVER';
      if (t === 'BITCOIN') return 'BTC';
      if (t === 'ASX') return 'AXJO';
      return t;
    };
    const chosenAsset =
      payload?.asset || (assetMatch ? mapAsset(assetMatch[1]) : 'GOLD');
    result = evaluateRegime4MacroDcaAndOperator({
      asset: chosenAsset,
      returns: payload?.returns ?? null,
      prices: payload?.prices ?? null,
      year: payload?.year ?? new Date(nowUtcMs).getUTCFullYear(),
      operatorContainer: payload?.operatorContainer ?? null,
      targetDate:
        payload?.targetDate ??
        fromUtcDayNumber(Math.floor(nowUtcMs / MILLIS_PER_DAY)),
    });
    epistemicBadge =
      quarantines.length > 0
        ? EPISTEMIC_BADGES.QUARANTINED_NOISE
        : EPISTEMIC_BADGES.VERIFIED_CORE;
    groundingLines = [
      `REGIME=REGIME_4_MACRO_DCA_AND_OPERATOR BADGE=${epistemicBadge}`,
      `${result.assetName}: H(126d)=${result.hurst126.h} (${result.regimeGate}), RandomWalkVeto=${result.randomWalkVeto}, WeeklyTrancheDCA=${result.trancheMultiplier}x [0.5x–2.0x] (8/8 Holdout Sortino lift)`,
    ];
  }

  if (quarantines.length > 0) {
    groundingLines.push(
      `QUARANTINE_GUARDS_TRIGGERED=${quarantines.map((q) => q.code).join(',')}`,
    );
  }

  return {
    ok: true,
    zeroLlmMentalMath: true,
    regime: resolvedRegime,
    epistemicBadge,
    quarantines,
    result,
    groundingSummary: groundingLines.join(' | '),
  };
}
