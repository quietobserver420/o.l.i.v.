/**
 * Stage 2.3 — Cross-Stage 2.0 × 2.1 × 2.2 Unified Synthesis & Calibration Lab.
 *
 * Strictly enforces Anti-Overfit & Zero Holdout-Leakage Invariant:
 *   - All standardization (`means`, `stds`), dispersion parameters (`σ_tot`, `σ_margin`),
 *     threshold quantiles, Platt calibrators, and `L1/L2` Elastic-Net `(α, λ)`
 *     hyperparameters fit strictly inside Phase 1 Discovery (`pre-2022` Sports/Totals/CLV,
 *     `pre-2005` USGS/GFZ) via 5-Fold Purged Expanding-Window Walk-Forward CV.
 *   - At most `m <= 4` pre-specified protocols per track (and `m = 1` frozen Master
 *     Elastic-Net model per weekly sport in Gap 5) are frozen before touching Holdout once.
 *   - Evaluates BOTH full Locked Holdout (`2022–2026` / `2005–2026`) AND the
 *     explicit `2025–2026` Recent-Regime Stability Split.
 *   - Reuses `.gev-cache/stage21/` and `.gev-cache/stage22/` without mutating
 *     any existing Stage 2.0–2.2 module.
 *
 * Strictly isolated inside `server/oliv/backtest/`.
 */
import fs from 'node:fs';
import path from 'node:path';

import {
  DIURNAL_CUTOFF_MODES,
  MILLIS_PER_DAY,
  OPERATION_PROFILES,
  SCORING_SYSTEMS,
  VORTEX_TOLERANCE_MODES,
  evaluateV12LunarAndEclipseWindow,
  runOphisProjection,
  toUtcDayNumber,
} from '../ophis/ophisEngine.mjs';
import { loadGameSeer285Catalog } from '../ophis/gameSeerEngine.mjs';
import {
  evaluateDualTrackMatrix,
  evaluateFourLegModel,
  evaluateGameSeerDualTrack,
  evaluateIsoLinear,
  evaluateThirdObjectiveFile,
  evaluateThreeEngineConsensus,
} from '../ophis/isoLinearUpset4Leg.mjs';
import {
  RollingEloTracker,
  computeBrierSkillScore,
  computeKellyPortfolio,
  fitPlattCalibrator,
  logit,
  predictPlattProb,
  vigFreeThreeWayDecimalProbs,
  vigFreeTwoWayDecimalProbs,
} from '../ophis/stackedEnsemble.mjs';
import {
  SeismicSpatialGridIndex,
  SportsDualHawkesTracker,
  evaluateSpaceTimePermutationNull,
  haversineDistanceKm,
} from '../ophis/hawkesPointProcess.mjs';
import {
  computeBetClv,
  gradeClvProtocol,
  pairedOneSidedTTest,
  signFlipPermutationUpperTailP,
  wilcoxonSignedRankUpperTailP,
} from '../ophis/clvMicrostructure.mjs';
import {
  computeSliceQuantile,
  evaluateBartelsJitterNull,
} from '../ophis/heliocentricTorqueEngine.mjs';
import { readXlsxFile } from '../ophis/xlsxReader.mjs';
import {
  LINE_CLV_MARKET_TYPES,
  computeLineAdjustedClv,
  computeMulticlassBrierSkillScore,
  estimateDiscoveryDispersion,
  predictBinaryMarketOffsetProb,
  predictMulticlassMarketOffsetProbs,
  selectMarketOffsetElasticNetCV,
} from '../ophis/unifiedSynthesizer.mjs';
import {
  SportsScoringPaceHawkesTracker,
  buildActiveCellTimeMolchanPanel,
  buildG2SpaceWeatherSeries,
  buildLocalFaultResonanceMasks,
  computeCsepMolchanDiagram,
  gradeTotalsProtocol,
  nflAmericanTotalOddsToDecimal,
  normalizeNflWeather,
  queryLocalFaultResonance,
  settleTotalBet,
} from '../ophis/totalsAndMolchan.mjs';
import { canonicalFranchise, resolveNflVenue } from './nflVenues.mjs';
import {
  STAGE21_CACHE_DIR,
  excelFractionToHHmm,
  excelSerialToIsoDate,
  fastDiurnalDayNumber,
  parseCsvLineSafe,
} from './stage21Corpora.mjs';
import { STAGE22_CACHE_DIR } from './stage22Corpora.mjs';
import {
  benjaminiHochbergFDR,
  createSeededRng,
  exactPoissonBinomialUpperTailP,
  runSameWeekdayMonteCarlo,
} from './stats.mjs';

const GS_CATALOG = loadGameSeer285Catalog();

/* ============================================================================
 * 0. SHARED HELPERS & READ-ONLY EXTENDED CORPUS LOADERS (REUSING CACHES)
 * ============================================================================ */

function getOrCreateArr(map, key) {
  let a = map.get(key);
  if (!a) {
    a = [];
    map.set(key, a);
  }
  return a;
}

function sliceLastN(history, targetDay, maxCount = 12, maxAgeDays = 1095) {
  const out = [];
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const d = history[i];
    if (d >= targetDay) continue;
    if (targetDay - d > maxAgeDays) break;
    out.push(d);
    if (out.length >= maxCount) break;
  }
  out.reverse();
  return out;
}

/**
 * Single-target Ophis Core14 scoring returning raw score, F8 MSRF-only score,
 * and total energy count without repeating VM work.
 */
function scoreTrackStage23(
  dates,
  targetDay,
  profile = OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
  vortexToleranceMode = VORTEX_TOLERANCE_MODES.V12_LEGACY_IEEE754,
) {
  if (dates.length < 2) {
    return {
      score: 0,
      f8Score: 0,
      msrfHits: 0,
      hasApex: false,
      smallMsrfNumbers: [],
    };
  }
  const res = runOphisProjection({
    dates,
    profile,
    scoringSystem: SCORING_SYSTEMS.GTE_V8,
    targetDayNumbers: new Set([targetDay]),
    vortexToleranceMode,
  });
  const z = res.processed[0] || null;
  if (!z) {
    return {
      score: 0,
      f8Score: 0,
      msrfHits: 0,
      hasApex: false,
      smallMsrfNumbers: [],
    };
  }
  return {
    score: z.score,
    f8Score: z.msrfHits > 0 ? z.score : 0,
    msrfHits: z.msrfHits,
    hasApex: Boolean(z.hasTierVIIApex),
    smallMsrfNumbers: z.smallMsrfNumbers || [],
  };
}

/**
 * Compute full Cross-Stage 2.0/2.1 Three-Engine Consensus + F8 Ghost Filter +
 * Total System Energy (`Home_Ophis_Energy + Away_Ophis_Energy`, GameSeer &
 * IsoLinear Total Activity) in one pass.
 */
function computeUnifiedThreeEngine({
  homeWins,
  homeLosses,
  awayWins,
  awayLosses,
  targetDay,
  profile = OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
  vortexToleranceMode = VORTEX_TOLERANCE_MODES.V12_LEGACY_IEEE754,
  homeBonus = 0,
  awayBonus = 0,
  netMultiplier = 1.0,
  isoMaxDates = 60,
  isoMaxY = 2559,
}) {
  const hW = sliceLastN(homeWins, targetDay, 12);
  const hL = sliceLastN(homeLosses, targetDay, 12);
  const aW = sliceLastN(awayWins, targetDay, 12);
  const aL = sliceLastN(awayLosses, targetDay, 12);

  const sHW = scoreTrackStage23(hW, targetDay, profile, vortexToleranceMode);
  const sHL = scoreTrackStage23(hL, targetDay, profile, vortexToleranceMode);
  const sAW = scoreTrackStage23(aW, targetDay, profile, vortexToleranceMode);
  const sAL = scoreTrackStage23(aL, targetDay, profile, vortexToleranceMode);

  const rawCore = evaluateDualTrackMatrix({
    homeVPlus: sHW.score,
    homeVMinus: sHL.score,
    awayVPlus: sAW.score,
    awayVMinus: sAL.score,
  });
  const adjHomeSig = Math.max(
    0,
    (rawCore.homeSignal + homeBonus) * netMultiplier,
  );
  const adjAwaySig = Math.max(
    0,
    (rawCore.awaySignal + awayBonus) * netMultiplier,
  );
  const adjCore = {
    ...rawCore,
    homeSignal: adjHomeSig,
    awaySignal: adjAwaySig,
    favoredSide:
      adjHomeSig > adjAwaySig + 0.01
        ? 'HOME'
        : adjAwaySig > adjHomeSig + 0.01
          ? 'AWAY'
          : 'NEUTRAL',
  };

  // F8 Ghost Filter matrix (requires >=1 MSRF resonance hit per track)
  const f8Mat = evaluateDualTrackMatrix({
    homeVPlus: sHW.f8Score,
    homeVMinus: sHL.f8Score,
    awayVPlus: sAW.f8Score,
    awayVMinus: sAL.f8Score,
  });
  const f8HomeSig = Math.max(0, (f8Mat.homeSignal + homeBonus) * netMultiplier);
  const f8AwaySig = Math.max(0, (f8Mat.awaySignal + awayBonus) * netMultiplier);
  const f8Core = {
    ...f8Mat,
    homeSignal: f8HomeSig,
    awaySignal: f8AwaySig,
    favoredSide:
      f8HomeSig > f8AwaySig + 0.01
        ? 'HOME'
        : f8AwaySig > f8HomeSig + 0.01
          ? 'AWAY'
          : 'NEUTRAL',
  };

  const echo = evaluateGameSeerDualTrack(
    targetDay,
    {
      homeWins: homeWins.slice(-isoMaxDates),
      homeLosses: homeLosses.slice(-isoMaxDates),
      awayWins: awayWins.slice(-isoMaxDates),
      awayLosses: awayLosses.slice(-isoMaxDates),
    },
    GS_CATALOG,
  );

  const isoHW = evaluateIsoLinear(targetDay, homeWins.slice(-isoMaxDates), {
    maxY: isoMaxY,
  });
  const isoHL = evaluateIsoLinear(targetDay, homeLosses.slice(-isoMaxDates), {
    maxY: isoMaxY,
  });
  const isoAW = evaluateIsoLinear(targetDay, awayWins.slice(-isoMaxDates), {
    maxY: isoMaxY,
  });
  const isoAL = evaluateIsoLinear(targetDay, awayLosses.slice(-isoMaxDates), {
    maxY: isoMaxY,
  });
  const isoHomeRes = isoHW.hitCount + isoAL.hitCount;
  const isoAwayRes = isoAW.hitCount + isoHL.hitCount;

  const consensus = evaluateThreeEngineConsensus({
    ophisMatrix: adjCore,
    gameSeerHomeSignal: echo.homeSignal,
    gameSeerAwaySignal: echo.awaySignal,
    isoLinearHomeResonance: isoHomeRes,
    isoLinearAwayResonance: isoAwayRes,
  });

  const consensusF8 = evaluateThreeEngineConsensus({
    ophisMatrix: f8Core,
    gameSeerHomeSignal: echo.homeSignal,
    gameSeerAwaySignal: echo.awaySignal,
    isoLinearHomeResonance: isoHomeRes,
    isoLinearAwayResonance: isoAwayRes,
  });

  const isTriple = consensus.consensus === 'TRIPLE_AGREE';
  const isCoreConfirmEchoDraw = Boolean(consensus.coreConfirmEchoDraw);
  const alignedPick =
    isTriple || isCoreConfirmEchoDraw ? consensus.pick : 'DRAW';

  const isF8Triple = consensusF8.consensus === 'TRIPLE_AGREE';
  const isF8Aligned = isF8Triple || Boolean(consensusF8.coreConfirmEchoDraw);
  const f8AlignedPick = isF8Aligned ? consensusF8.pick : 'DRAW';

  const homeOphisEnergy = sHW.score + sHL.score;
  const awayOphisEnergy = sAW.score + sAL.score;
  const totalOphisEnergy = homeOphisEnergy + awayOphisEnergy;
  const gameSeerTotalActivity = echo.homeSignal + echo.awaySignal;
  const isoLinearTotalActivity = isoHomeRes + isoAwayRes;

  return {
    coreNetDiff: adjHomeSig - adjAwaySig,
    coreAbsMargin: Math.abs(adjHomeSig - adjAwaySig),
    f8NetDiff: f8HomeSig - f8AwaySig,
    f8AbsMargin: Math.abs(f8HomeSig - f8AwaySig),
    corePick: adjCore.favoredSide === 'NEUTRAL' ? 'DRAW' : adjCore.favoredSide,
    echoPick:
      consensus.votes.echo === 'NEUTRAL' ? 'DRAW' : consensus.votes.echo,
    echoNetDiff: echo.homeSignal - echo.awaySignal,
    confirmPick:
      consensus.votes.confirm === 'NEUTRAL' ? 'DRAW' : consensus.votes.confirm,
    confirmNetDiff: isoHomeRes - isoAwayRes,
    tripleAgree: isTriple,
    triplePick: isTriple ? consensus.pick : 'DRAW',
    coreConfirmEchoDraw: isCoreConfirmEchoDraw,
    alignedPick,
    f8TriplePick: isF8Triple ? consensusF8.pick : 'DRAW',
    f8AlignedPick,
    hasMsrfBoth: sHW.msrfHits + sHL.msrfHits + sAW.msrfHits + sAL.msrfHits > 0,
    homeOphisEnergy,
    awayOphisEnergy,
    totalOphisEnergy,
    gameSeerTotalActivity,
    isoLinearTotalActivity,
  };
}

function gradeAtsMargin(homeScore, awayScore, spreadHomeFav, pickSide) {
  if (!Number.isFinite(spreadHomeFav) || spreadHomeFav === 0) return null;
  const margin = homeScore - awayScore;
  if (margin === spreadHomeFav) return 'PUSH';
  const homeCovered = margin > spreadHomeFav;
  if (pickSide === 'HOME') return homeCovered ? 'WIN' : 'LOSS';
  if (pickSide === 'AWAY') return homeCovered ? 'LOSS' : 'WIN';
  return null;
}

/* ============================================================================
 * READ-ONLY EXTENDED CORPUS LOADERS (TOTALS, WEATHER & HANDICAP OPEN/CLOSE)
 * ============================================================================ */

/**
 * Load NFL 2015–2026 Totals, Weather (`roof`, `surface`, `temp`, `wind` with
 * dome/closed indoor imputation `temp=70, wind=0`), and American juice
 * (`over_odds`/`under_odds`, defaulting `NA` pre-2019 to `-110/-110`) directly
 * from cached `.gev-cache/stage21/nflverse_games.csv`, keyed by
 * `${date}:${canonicalHome}:${canonicalAway}` so it enriches Stage 2.1 NFL games
 * cleanly without duplicating or modifying any Stage 2.1 module.
 */
export function loadNflverseTotalsWeatherMap() {
  const csvPath = path.join(STAGE21_CACHE_DIR, 'nflverse_games.csv');
  const map = new Map();
  if (!fs.existsSync(csvPath)) return { map, totalRows: 0, domeImputed: 0 };

  const lines = fs
    .readFileSync(csvPath, 'utf8')
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0);
  const hdr = parseCsvLineSafe(lines[0]).map((h) => h.trim());
  const idx = Object.fromEntries(hdr.map((h, i) => [h, i]));

  let totalRows = 0;
  let domeImputed = 0;
  let defaultJuiceCount = 0;

  for (let i = 1; i < lines.length; i += 1) {
    const c = parseCsvLineSafe(lines[i]);
    const season = Number.parseInt(c[idx.season], 10);
    if (!Number.isFinite(season) || season < 2014) continue;
    const hs = Number.parseFloat(c[idx.home_score]);
    const as = Number.parseFloat(c[idx.away_score]);
    if (!Number.isFinite(hs) || !Number.isFinite(as)) continue;

    const date = (c[idx.gameday] || '').trim();
    const homeTeam = canonicalFranchise(c[idx.home_team]);
    const awayTeam = canonicalFranchise(c[idx.away_team]);
    const totalLine = Number.parseFloat(c[idx.total_line]);
    const spreadLine = Number.parseFloat(c[idx.spread_line]);
    const overOddsObj = nflAmericanTotalOddsToDecimal(c[idx.over_odds], -110);
    const underOddsObj = nflAmericanTotalOddsToDecimal(c[idx.under_odds], -110);
    const weather = normalizeNflWeather({
      roof: c[idx.roof],
      temp: c[idx.temp],
      wind: c[idx.wind],
    });
    if (weather.imputedDome) domeImputed += 1;
    if (overOddsObj.imputedDefault || underOddsObj.imputedDefault) {
      defaultJuiceCount += 1;
    }

    const vfTot = vigFreeTwoWayDecimalProbs(
      overOddsObj.decimal,
      underOddsObj.decimal,
    );

    totalRows += 1;
    map.set(`${date}:${homeTeam}:${awayTeam}`, {
      season,
      date,
      homeTeam,
      awayTeam,
      homeScore: hs,
      awayScore: as,
      actualTotal: hs + as,
      totalLine: Number.isFinite(totalLine) ? totalLine : null,
      spreadLine: Number.isFinite(spreadLine) ? spreadLine : null,
      overDecOdds: overOddsObj.decimal,
      underDecOdds: underOddsObj.decimal,
      pOverMkt: vfTot?.pHome ?? 0.5,
      pUnderMkt: vfTot?.pAway ?? 0.5,
      surface: String(c[idx.surface] || '')
        .trim()
        .toLowerCase(),
      homeRest: Number.parseInt(c[idx.home_rest], 10) || null,
      awayRest: Number.parseInt(c[idx.away_rest], 10) || null,
      venueResolved: resolveNflVenue(c[idx.stadium], {
        strict: false,
        roof: c[idx.roof],
      }),
      ...weather,
    });
  }

  return { map, totalRows, domeImputed, defaultJuiceCount };
}

/**
 * Load Euro-5 Soccer (`1819..2627`) Over/Under 2.5 Goals odds (Opening & Paired
 * Closing `P>2.5/P<2.5 -> PC>2.5/PC<2.5` with `Avg` / `B365` fallbacks, plus
 * `BbAv>2.5/BbAv<2.5` in `1819` for Discovery binary O/U only — strict
 * Non-Imputation Guard on paired Totals CLV!).
 */
export function loadSoccerTotalsMap() {
  const seasons = [
    '1819',
    '1920',
    '2021',
    '2122',
    '2223',
    '2324',
    '2425',
    '2526',
    '2627',
  ];
  const leagues = ['E0', 'SP1', 'I1', 'D1', 'F1'];
  const map = new Map();
  let binaryCount = 0;
  let pairedClvCount = 0;

  const parseDate = (raw) => {
    const s = String(raw || '').trim();
    const m4 = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
    if (m4) {
      return `${m4[3]}-${m4[2].padStart(2, '0')}-${m4[1].padStart(2, '0')}`;
    }
    const m2 = /^(\d{1,2})\/(\d{1,2})\/(\d{2})$/.exec(s);
    if (m2) {
      return `${2000 + Number.parseInt(m2[3], 10)}-${m2[2].padStart(2, '0')}-${m2[1].padStart(2, '0')}`;
    }
    return null;
  };

  for (const sCode of seasons) {
    for (const lg of leagues) {
      const p22 = path.join(STAGE22_CACHE_DIR, 'soccer', `${sCode}_${lg}.csv`);
      const p21 = path.join(STAGE21_CACHE_DIR, 'soccer', `${sCode}_${lg}.csv`);
      const filePath = fs.existsSync(p22)
        ? p22
        : fs.existsSync(p21)
          ? p21
          : null;
      if (!filePath) continue;

      const lines = fs
        .readFileSync(filePath, 'utf8')
        .replace(/^\uFEFF/, '')
        .split(/\r?\n/)
        .filter((l) => l.trim().length > 0);
      if (lines.length < 2) continue;

      const headers = parseCsvLineSafe(lines[0]).map((h) => h.trim());
      const colIdx = Object.fromEntries(headers.map((h, i) => [h, i]));
      const getStr = (cols, nm) => {
        const idx = colIdx[nm];
        return idx !== undefined && idx < cols.length
          ? (cols[idx] || '').trim()
          : '';
      };
      const getOdds = (cols, nm) => {
        const v = Number.parseFloat(getStr(cols, nm));
        return Number.isFinite(v) && v > 1.005 ? v : null;
      };
      const readPair = (cols, a, b) => {
        const oa = getOdds(cols, a);
        const ob = getOdds(cols, b);
        return oa && ob ? [oa, ob] : null;
      };

      for (let i = 1; i < lines.length; i += 1) {
        const cols = parseCsvLineSafe(lines[i]);
        const date = parseDate(getStr(cols, 'Date'));
        const homeTeam = getStr(cols, 'HomeTeam');
        const awayTeam = getStr(cols, 'AwayTeam');
        if (!date || !homeTeam || !awayTeam) continue;

        // Strict same-tier paired Opening vs Closing O/U 2.5 for Totals CLV (`1920..2627`)
        let openOu = null;
        let closeOu = null;
        let ouTier = null;
        const tiers = [
          ['PINNACLE', ['P>2.5', 'P<2.5'], ['PC>2.5', 'PC<2.5']],
          ['MARKET_AVG', ['Avg>2.5', 'Avg<2.5'], ['AvgC>2.5', 'AvgC<2.5']],
          ['BET365', ['B365>2.5', 'B365<2.5'], ['B365C>2.5', 'B365C<2.5']],
        ];
        for (const [tName, oCols, cCols] of tiers) {
          const o = readPair(cols, oCols[0], oCols[1]);
          const c = readPair(cols, cCols[0], cCols[1]);
          if (o && c) {
            openOu = o;
            closeOu = c;
            ouTier = tName;
            pairedClvCount += 1;
            break;
          }
        }

        // Binary O/U fallback (including `BbAv>2.5`/`BbAv<2.5` in 1819 Discovery only)
        const binOu =
          openOu ||
          closeOu ||
          readPair(cols, 'P>2.5', 'P<2.5') ||
          readPair(cols, 'Avg>2.5', 'Avg<2.5') ||
          readPair(cols, 'B365>2.5', 'B365<2.5') ||
          (sCode === '1819' ? readPair(cols, 'BbAv>2.5', 'BbAv<2.5') : null);
        if (!binOu) continue;
        binaryCount += 1;

        const vfBin = vigFreeTwoWayDecimalProbs(binOu[0], binOu[1]);
        const vfOpen = openOu
          ? vigFreeTwoWayDecimalProbs(openOu[0], openOu[1])
          : null;
        const vfClose = closeOu
          ? vigFreeTwoWayDecimalProbs(closeOu[0], closeOu[1])
          : null;

        map.set(`${date}:${lg}:${homeTeam}:${lg}:${awayTeam}`, {
          totalLineOpen: 2.5,
          totalLineClose: 2.5,
          overOpenOdds: openOu?.[0] ?? binOu[0],
          underOpenOdds: openOu?.[1] ?? binOu[1],
          overCloseOdds: closeOu?.[0] ?? null,
          underCloseOdds: closeOu?.[1] ?? null,
          pOverMkt: vfOpen?.pHome ?? vfBin?.pHome ?? 0.5,
          pUnderMkt: vfOpen?.pAway ?? vfBin?.pAway ?? 0.5,
          pOverClose: vfClose?.pHome ?? null,
          pUnderClose: vfClose?.pAway ?? null,
          hasPairedTotalsClv: Boolean(openOu && closeOu),
          ouTier,
        });
      }
    }
  }

  return { map, binaryCount, pairedClvCount };
}

/**
 * Load AusSportsBetting `afl.xlsx` or `nrl.xlsx` with COMPLETE Moneyline,
 * Handicap (`Home Line Open/Close` & `Home/Away Line Odds Open/Close`), and
 * Totals (`Total Score Open/Close` & `Total Score Over/Under Open/Close`) fields
 * enforcing Strict Non-Imputation on every pair!
 */
function parseAusXlsxDateSafe(raw) {
  if (raw === null || raw === undefined) return null;
  const serial = excelSerialToIsoDate(raw);
  if (serial) return serial;
  const s = String(raw).trim();
  if (!s) return null;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (iso) {
    return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  }
  const dmy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  const monMap = {
    jan: '01',
    feb: '02',
    mar: '03',
    apr: '04',
    may: '05',
    jun: '06',
    jul: '07',
    aug: '08',
    sep: '09',
    oct: '10',
    nov: '11',
    dec: '12',
  };
  const dMonY = /^(\d{1,2})[-\s]([A-Za-z]{3})[-\s](\d{2,4})$/.exec(s);
  if (dMonY && monMap[dMonY[2].toLowerCase()]) {
    const yr =
      dMonY[3].length === 2 ? `20${dMonY[3]}` : dMonY[3].padStart(4, '0');
    return `${yr}-${monMap[dMonY[2].toLowerCase()]}-${dMonY[1].padStart(2, '0')}`;
  }
  return null;
}

export function loadAusXlsxFullMarkets(league) {
  const rel = league === 'AFL' ? 'afl/afl.xlsx' : 'nrl/nrl.xlsx';
  const p22 = path.join(STAGE22_CACHE_DIR, rel);
  const p21 = path.join(STAGE21_CACHE_DIR, rel);
  const filePath = fs.existsSync(p22) ? p22 : fs.existsSync(p21) ? p21 : null;
  if (!filePath) return { league, games: [] };

  const wb = readXlsxFile(filePath);
  const findHeader = (sheetRows) => {
    for (let i = 0; i < Math.min(10, sheetRows.length); i += 1) {
      const m = {};
      for (const [k, cell] of Object.entries(sheetRows[i].cells)) {
        const lbl = String(cell?.value ?? '')
          .trim()
          .toLowerCase();
        if (lbl) m[lbl] = k;
      }
      if (m.date && m['home team'] && m['away team']) {
        return { headerRowNumber: sheetRows[i].rowNumber, col: m };
      }
    }
    return null;
  };

  let sheetName = wb.sheets.Data ? 'Data' : Object.keys(wb.sheets)[0];
  let rows = wb.sheets[sheetName] || [];
  let hdr = findHeader(rows);
  if (!hdr) {
    for (const candidate of wb.sheetNames || Object.keys(wb.sheets)) {
      const candRows = wb.sheets[candidate] || [];
      const found = findHeader(candRows);
      if (found) {
        sheetName = candidate;
        rows = candRows;
        hdr = found;
        break;
      }
    }
  }
  if (!hdr) return { league, games: [] };
  const { headerRowNumber, col } = hdr;

  const gv = (cells, name) => (col[name] ? cells[col[name]]?.value : undefined);
  const getOdds = (cells, name) => {
    const v = Number.parseFloat(gv(cells, name));
    return Number.isFinite(v) && v > 1.005 ? v : null;
  };
  const getLine = (cells, name) => {
    const raw = gv(cells, name);
    if (raw === null || raw === undefined || String(raw).trim() === '') {
      return null;
    }
    const v = Number.parseFloat(raw);
    return Number.isFinite(v) ? v : null;
  };

  const isOptus = (v) => /optus|perth stadium|burswood/i.test(String(v || ''));
  const isPost2000Afl = (v) =>
    /optus|perth stadium|burswood|marvel|docklands|etihad|metricon|carrara|heritage bank|people first/i.test(
      String(v || ''),
    );
  const isIndoorAfl = (v) => /marvel|docklands|etihad/i.test(String(v || ''));
  const isNrlMarshland = (v) =>
    /accor stadium|anz stadium|stadium australia|commbank stadium|bankwest stadium|parramatta stadium/i.test(
      String(v || ''),
    );

  const isValidTwoWayOverround = (vf) =>
    Boolean(vf && vf.overround >= 0.99 && vf.overround <= 1.25);
  const isPreMatchBalancedLinePrice = (o) =>
    Number.isFinite(o) && o >= 1.25 && o <= 4.5;

  let corruptedMlFiltered = 0;
  let corruptedHcapFiltered = 0;
  let corruptedTotFiltered = 0;

  const games = [];
  for (const row of rows) {
    if (row.rowNumber <= headerRowNumber) continue;
    const c = row.cells;
    const date = parseAusXlsxDateSafe(gv(c, 'date'));
    if (!date) continue;
    const year = Number.parseInt(date.slice(0, 4), 10);
    if (year < 2013) continue;

    const homeTeamRaw = String(gv(c, 'home team') || '').trim();
    const awayTeamRaw = String(gv(c, 'away team') || '').trim();
    const venueName = String(gv(c, 'venue') || '').trim();
    const hScore = Number.parseFloat(gv(c, 'home score'));
    const aScore = Number.parseFloat(gv(c, 'away score'));
    if (
      !homeTeamRaw ||
      !awayTeamRaw ||
      !Number.isFinite(hScore) ||
      !Number.isFinite(aScore)
    ) {
      continue;
    }

    // Strict Non-Imputation + Overround-Sanity Moneyline Open/Close
    const hOpen = getOdds(c, 'home odds open');
    const aOpen = getOdds(c, 'away odds open');
    const hClose = getOdds(c, 'home odds close');
    const aClose = getOdds(c, 'away odds close');
    const rawHasPairedMl = Boolean(hOpen && aOpen && hClose && aClose);
    const vfMlOpenRaw =
      hOpen && aOpen ? vigFreeTwoWayDecimalProbs(hOpen, aOpen) : null;
    const vfMlCloseRaw =
      hClose && aClose ? vigFreeTwoWayDecimalProbs(hClose, aClose) : null;
    const hasPairedMl = Boolean(
      rawHasPairedMl &&
      isValidTwoWayOverround(vfMlOpenRaw) &&
      isValidTwoWayOverround(vfMlCloseRaw),
    );
    if (rawHasPairedMl && !hasPairedMl) corruptedMlFiltered += 1;
    const vfMlOpen = hasPairedMl ? vfMlOpenRaw : null;
    const vfMlClose = isValidTwoWayOverround(vfMlCloseRaw)
      ? vfMlCloseRaw
      : null;

    // Strict Non-Imputation + Overround & Pre-Match Price Sanity Handicap Open/Close
    // AusSportsBetting convention: `Home Line Open` < 0 means Home favored
    const hLineOpen = getLine(c, 'home line open');
    const hLineClose = getLine(c, 'home line close');
    const hLineOddsOpen = getOdds(c, 'home line odds open');
    const hLineOddsClose = getOdds(c, 'home line odds close');
    const aLineOddsOpen = getOdds(c, 'away line odds open');
    const aLineOddsClose = getOdds(c, 'away line odds close');
    const rawHasPairedHandicap = Boolean(
      hLineOpen !== null &&
      hLineClose !== null &&
      hLineOddsOpen &&
      hLineOddsClose &&
      aLineOddsOpen &&
      aLineOddsClose,
    );
    const vfHcapOpenRaw =
      hLineOddsOpen && aLineOddsOpen
        ? vigFreeTwoWayDecimalProbs(hLineOddsOpen, aLineOddsOpen)
        : null;
    const vfHcapCloseRaw =
      hLineOddsClose && aLineOddsClose
        ? vigFreeTwoWayDecimalProbs(hLineOddsClose, aLineOddsClose)
        : null;
    const validHcapOpen = Boolean(
      isValidTwoWayOverround(vfHcapOpenRaw) &&
      isPreMatchBalancedLinePrice(hLineOddsOpen) &&
      isPreMatchBalancedLinePrice(aLineOddsOpen),
    );
    const validHcapClose = Boolean(
      isValidTwoWayOverround(vfHcapCloseRaw) &&
      isPreMatchBalancedLinePrice(hLineOddsClose) &&
      isPreMatchBalancedLinePrice(aLineOddsClose),
    );
    const hasPairedHandicap = Boolean(
      rawHasPairedHandicap && validHcapOpen && validHcapClose,
    );
    if (rawHasPairedHandicap && !hasPairedHandicap) corruptedHcapFiltered += 1;
    const vfHcapOpen = validHcapOpen ? vfHcapOpenRaw : null;

    // Strict Non-Imputation + Overround & Pre-Match Price Sanity Totals Open/Close
    const totLineOpen = getLine(c, 'total score open');
    const totLineClose = getLine(c, 'total score close');
    const totOverOpen = getOdds(c, 'total score over open');
    const totOverClose = getOdds(c, 'total score over close');
    const totUnderOpen = getOdds(c, 'total score under open');
    const totUnderClose = getOdds(c, 'total score under close');
    const rawHasPairedTotals = Boolean(
      totLineOpen !== null &&
      totLineClose !== null &&
      totOverOpen &&
      totOverClose &&
      totUnderOpen &&
      totUnderClose,
    );
    const vfTotOpenRaw =
      totOverOpen && totUnderOpen
        ? vigFreeTwoWayDecimalProbs(totOverOpen, totUnderOpen)
        : null;
    const vfTotCloseRaw =
      totOverClose && totUnderClose
        ? vigFreeTwoWayDecimalProbs(totOverClose, totUnderClose)
        : null;
    const validTotOpen = Boolean(
      isValidTwoWayOverround(vfTotOpenRaw) &&
      isPreMatchBalancedLinePrice(totOverOpen) &&
      isPreMatchBalancedLinePrice(totUnderOpen),
    );
    const validTotClose = Boolean(
      isValidTwoWayOverround(vfTotCloseRaw) &&
      isPreMatchBalancedLinePrice(totOverClose) &&
      isPreMatchBalancedLinePrice(totUnderClose),
    );
    const hasPairedTotals = Boolean(
      rawHasPairedTotals && validTotOpen && validTotClose,
    );
    if (rawHasPairedTotals && !hasPairedTotals) corruptedTotFiltered += 1;
    const vfTotOpen = validTotOpen ? vfTotOpenRaw : null;

    const localTime = excelFractionToHHmm(
      gv(c, 'kick-off (local)') ?? gv(c, 'kick off (local)'),
    );
    const localHour = Number.parseInt(localTime.slice(0, 2), 10);
    const dayNum = toUtcDayNumber(date);

    const optus = league === 'AFL' && isOptus(venueName);
    const lat = league === 'AFL' ? (optus ? -31.9511 : -37.82) : -33.8474;
    const lon = league === 'AFL' ? (optus ? 115.889 : 144.9834) : 151.0634;
    const tz =
      league === 'AFL'
        ? optus
          ? 'Australia/Perth'
          : 'Australia/Melbourne'
        : 'Australia/Sydney';

    games.push({
      gameIdx: games.length,
      league,
      season: year,
      date,
      dayNum,
      diurnalMinus15Day: fastDiurnalDayNumber({
        civilDate: date,
        localTime,
        lat,
        lon,
        timezone: tz,
        cutoffMode: DIURNAL_CUTOFF_MODES.MINUS_1_5H,
      }),
      diurnalTrueSunsetDay: fastDiurnalDayNumber({
        civilDate: date,
        localTime,
        lat,
        lon,
        timezone: tz,
        cutoffMode: DIURNAL_CUTOFF_MODES.TRUE_SUNSET,
      }),
      weekday: new Date(`${date}T12:00:00Z`).getUTCDay(),
      venueName,
      isOptusBurswood: optus,
      post2000: league === 'AFL' ? isPost2000Afl(venueName) : false,
      isIndoor: league === 'AFL' ? isIndoorAfl(venueName) : false,
      isPost1900Marshland:
        league === 'NRL' && isNrlMarshland(venueName) && localHour >= 19,
      homeTeam: league === 'AFL' ? `AFL:${homeTeamRaw}` : homeTeamRaw,
      awayTeam: league === 'AFL' ? `AFL:${awayTeamRaw}` : awayTeamRaw,
      homeScore: hScore,
      awayScore: aScore,
      actualTotal: hScore + aScore,
      isTie: hScore === aScore,
      homeWon: hScore > aScore,
      awayWon: aScore > hScore,
      // Moneyline
      hasPairedMl,
      mlOpenVec: hasPairedMl ? [hOpen, aOpen] : null,
      mlCloseVec: hasPairedMl ? [hClose, aClose] : null,
      pHomeOpen: vfMlOpen?.pHome ?? null,
      pAwayOpen: vfMlOpen?.pAway ?? null,
      pHomeClose: vfMlClose?.pHome ?? null,
      pAwayClose: vfMlClose?.pAway ?? null,
      // Handicap
      hasPairedHandicap,
      homeLineOpen: validHcapOpen ? hLineOpen : null,
      homeLineClose: hasPairedHandicap ? hLineClose : null,
      homeLineOddsOpen: validHcapOpen ? hLineOddsOpen : null,
      homeLineOddsClose: hasPairedHandicap ? hLineOddsClose : null,
      awayLineOddsOpen: validHcapOpen ? aLineOddsOpen : null,
      awayLineOddsClose: hasPairedHandicap ? aLineOddsClose : null,
      pHomeLineOpen: vfHcapOpen?.pHome ?? null,
      pAwayLineOpen: vfHcapOpen?.pAway ?? null,
      // Totals
      hasPairedTotals,
      totalLineOpen: validTotOpen ? totLineOpen : null,
      totalLineClose: hasPairedTotals ? totLineClose : null,
      totalOverOpen: validTotOpen ? totOverOpen : null,
      totalOverClose: hasPairedTotals ? totOverClose : null,
      totalUnderOpen: validTotOpen ? totUnderOpen : null,
      totalUnderClose: hasPairedTotals ? totUnderClose : null,
      pOverOpen: vfTotOpen?.pHome ?? null,
      pUnderOpen: vfTotOpen?.pAway ?? null,
    });
  }

  games.sort((a, b) => a.dayNum - b.dayNum || a.gameIdx - b.gameIdx);
  const lastDay = new Map();
  for (let i = 0; i < games.length; i += 1) {
    const g = games[i];
    g.gameIdx = i;
    const prevH = lastDay.get(g.homeTeam);
    const prevA = lastDay.get(g.awayTeam);
    g.homeRestDays = prevH !== undefined ? g.dayNum - prevH : 14;
    g.awayRestDays = prevA !== undefined ? g.dayNum - prevA : 14;
    lastDay.set(g.homeTeam, g.dayNum);
    lastDay.set(g.awayTeam, g.dayNum);
  }

  return {
    league,
    totalGames: games.length,
    pairedMlCount: games.filter((g) => g.hasPairedMl).length,
    pairedHandicapCount: games.filter((g) => g.hasPairedHandicap).length,
    pairedTotalsCount: games.filter((g) => g.hasPairedTotals).length,
    corruptedMlFiltered,
    corruptedHcapFiltered,
    corruptedTotFiltered,
    games,
  };
}

/* ============================================================================
 * 1. UNIFIED WEEKLY-SPORT WALK-FORWARD FEATURE EXTRACTORS (MLB EXCLUDED!)
 * ============================================================================ */

export function extractStage23WeeklySportsRows({
  nflCorpus = null,
  aflCorpus = null,
  soccerCorpus = null,
  nrlCorpus = null,
  vortexToleranceMode = VORTEX_TOLERANCE_MODES.V12_LEGACY_IEEE754,
}) {
  const nflMeta = nflCorpus
    ? loadNflverseTotalsWeatherMap()
    : { map: new Map(), totalRows: 0, domeImputed: 0, defaultJuiceCount: 0 };
  const soccerTotals = soccerCorpus
    ? loadSoccerTotalsMap()
    : { map: new Map(), binaryCount: 0, pairedClvCount: 0 };

  // --- 1. NFL (2015–2026) ---
  const nflRows = [];
  if (nflCorpus) {
    const wins = new Map();
    const losses = new Map();
    const elo = new RollingEloTracker({
      kFactor: 20,
      homeAdvantage: 48,
      seasonCarryover: 0.75,
      useMov: true,
    });
    const hawkes = new SportsDualHawkesTracker({
      marginScale: 7,
      highConcedeScale: 28,
      strainWeight: 0.35,
      shortRestThresholdDays: 6,
    });
    const pace = new SportsScoringPaceHawkesTracker({
      baselineTeamScore: 22.5,
      scoreScale: 10.0,
    });

    for (const g of nflCorpus.games) {
      elo.onSeasonChange(g.season);
      const targetDay = g.diurnalDays[DIURNAL_CUTOFF_MODES.MINUS_1_5H];
      const hW = getOrCreateArr(wins, g.homeTeam);
      const hL = getOrCreateArr(losses, g.homeTeam);
      const aW = getOrCreateArr(wins, g.awayTeam);
      const aL = getOrCreateArr(losses, g.awayTeam);

      const meta = nflMeta.map.get(`${g.date}:${g.homeTeam}:${g.awayTeam}`);
      const hRest = g.homeRestDays ?? meta?.homeRest ?? null;
      const aRest = g.awayRestDays ?? meta?.awayRest ?? null;

      const pEloHome = elo.predictHomeWinProb(g.homeTeam, g.awayTeam);
      const hk = hawkes.getMatchupFeatures(g.homeTeam, g.awayTeam, g.dayNum, {
        homeRestDays: hRest,
        awayRestDays: aRest,
        awayTzShiftHours: g.awayTzShiftHours,
      });
      const pc = pace.getMatchupPaceFeatures(g.homeTeam, g.awayTeam, g.dayNum);

      if (g.season >= 2015) {
        const te = computeUnifiedThreeEngine({
          homeWins: hW,
          homeLosses: hL,
          awayWins: aW,
          awayLosses: aL,
          targetDay,
          vortexToleranceMode,
        });
        const isIndoor = meta ? meta.isIndoor : Boolean(g.venue.indoor);
        const isHeritage = !g.venue.post2000;
        const isIndoorOrHeritage = isIndoor || isHeritage;
        const tripleDir = te.tripleAgree
          ? te.triplePick === 'HOME'
            ? 1
            : -1
          : 0;
        const alignedDir =
          te.alignedPick === 'HOME' ? 1 : te.alignedPick === 'AWAY' ? -1 : 0;

        nflRows.push({
          sport: 'NFL',
          gameIdx: g.gameIdx,
          season: g.season,
          date: g.date,
          dayNum: g.dayNum,
          isHoldout: g.season >= 2022,
          isRecent2526: g.season >= 2025,
          weekday: g.weekday,
          homeScore: g.homeScore,
          awayScore: g.awayScore,
          actualTotal: g.homeScore + g.awayScore,
          isTie: g.isTie,
          homeWon: g.homeWon,
          awayWon: g.awayWon,
          isDraw: false,
          isThreeWay: false,
          spread: meta?.spreadLine ?? g.spread,
          pHomeBase: g.pHome,
          pAwayBase: g.pAway,
          pDrawBase: 0,
          pEloHome,
          homeDecOdds: g.homeDecOdds,
          awayDecOdds: g.awayDecOdds,
          drawDecOdds: null,
          isIndoor,
          isHeritage,
          isIndoorOrHeritage,
          post2000: g.venue.post2000,
          circadian3TzTravel: Boolean(g.circadian3TzTravel),
          // Totals + weather
          totalLine: meta?.totalLine ?? null,
          overDecOdds: meta?.overDecOdds ?? null,
          underDecOdds: meta?.underDecOdds ?? null,
          pOverMkt: meta?.pOverMkt ?? 0.5,
          pUnderMkt: meta?.pUnderMkt ?? 0.5,
          temp: meta?.temp ?? (isIndoor ? 70 : null),
          wind: meta?.wind ?? (isIndoor ? 0 : null),
          isHighWind: Boolean(meta?.isHighWind),
          isFreezing: Boolean(meta?.isFreezing),
          isSevereSuppressor: Boolean(meta?.isSevereSuppressor),
          ...te,
          hawkes: hk,
          pace: pc,
          // Market-Offset Elastic-Net candidate features (Market logit is FIXED OFFSET, not in X!)
          enFeatures: [
            logit(pEloHome) - logit(g.pHome),
            te.coreNetDiff,
            te.echoNetDiff,
            te.confirmNetDiff,
            tripleDir,
            alignedDir,
            te.f8NetDiff,
            hk.deltaMomentum,
            hk.strainAdvantageHome,
            hk.netHawkesDiff,
            g.circadian3TzTravel ? 1 : 0,
            isIndoorOrHeritage ? 1 : 0,
          ],
          totalsFeatures: [
            te.totalOphisEnergy,
            te.gameSeerTotalActivity,
            te.isoLinearTotalActivity,
            pc.combinedScoringPace,
            pc.attackVsDefensePace,
            isIndoor ? 1 : 0,
            meta?.isHighWind ? 1 : 0,
            meta?.isFreezing ? 1 : 0,
            meta?.isSevereSuppressor ? 1 : 0,
          ],
        });
      }

      if (!g.isTie) {
        if (g.homeWon) {
          hW.push(targetDay);
          aL.push(targetDay);
        } else {
          aW.push(targetDay);
          hL.push(targetDay);
        }
      }
      elo.update(g.homeTeam, g.awayTeam, g.homeScore, g.awayScore);
      hawkes.recordMatch({
        homeTeam: g.homeTeam,
        awayTeam: g.awayTeam,
        dayNum: g.dayNum,
        homeScore: g.homeScore,
        awayScore: g.awayScore,
        homeRestDays: hRest,
        awayRestDays: aRest,
        awayTzShiftHours: g.awayTzShiftHours,
      });
      pace.recordMatch({
        homeTeam: g.homeTeam,
        awayTeam: g.awayTeam,
        dayNum: g.dayNum,
        homeScore: g.homeScore,
        awayScore: g.awayScore,
      });
    }
  }

  // --- 2. AFL + AFLW (2016–2026) ---
  let aflRows = [];
  if (aflCorpus) {
    const wins = new Map();
    const losses = new Map();
    const eloAfl = new RollingEloTracker({
      kFactor: 22,
      homeAdvantage: 36,
      seasonCarryover: 0.72,
      useMov: true,
    });
    const eloAflw = new RollingEloTracker({
      kFactor: 24,
      homeAdvantage: 28,
      seasonCarryover: 0.7,
      useMov: true,
    });
    const hawkes = new SportsDualHawkesTracker({
      marginScale: 24,
      highConcedeScale: 95,
      strainWeight: 0.4,
      shortRestThresholdDays: 6,
    });

    const rawRows = [];
    for (const g of aflCorpus.games) {
      const isAflw = g.competition === 'AFLW';
      const elo = isAflw ? eloAflw : eloAfl;
      elo.onSeasonChange(g.season);

      const targetDay = g.venue.isOptusBurswood
        ? g.diurnalTrueSunsetDay
        : g.diurnalMinus15Day;
      const hW = getOrCreateArr(wins, g.homeTeam);
      const hL = getOrCreateArr(losses, g.homeTeam);
      const aW = getOrCreateArr(wins, g.awayTeam);
      const aL = getOrCreateArr(losses, g.awayTeam);

      const pEloHome = elo.predictHomeWinProb(g.homeTeam, g.awayTeam);
      const travelTz = g.venue.isOptusBurswood ? 2.5 : 0;
      const hk = hawkes.getMatchupFeatures(g.homeTeam, g.awayTeam, g.dayNum, {
        awayTzShiftHours: travelTz,
      });

      if (g.season >= 2016) {
        const te = computeUnifiedThreeEngine({
          homeWins: hW,
          homeLosses: hL,
          awayWins: aW,
          awayLosses: aL,
          targetDay,
          vortexToleranceMode,
          netMultiplier: g.venue.post2000 ? 0.55 : 1.0,
        });
        const isIndoorOrHeritage = Boolean(g.venue.indoor || !g.venue.post2000);
        rawRows.push({
          sport: 'AFL_AFLW',
          competition: g.competition,
          gameIdx: g.gameIdx,
          season: g.season,
          date: g.date,
          dayNum: g.dayNum,
          isHoldout: g.season >= 2022,
          isRecent2526: g.season >= 2025,
          weekday: g.weekday,
          homeScore: g.homeScore,
          awayScore: g.awayScore,
          isTie: g.isTie,
          homeWon: g.homeWon,
          awayWon: g.awayWon,
          isDraw: false,
          isThreeWay: false,
          spread: 0,
          rawBaseProbHome: g.pHomeMarket ?? pEloHome,
          hasMarketProb: g.pHomeMarket !== null,
          pEloHome,
          isIndoorOrHeritage,
          post2000: g.venue.post2000,
          isOptusBurswood: g.venue.isOptusBurswood,
          ...te,
          hawkes: hk,
        });
      }

      if (!g.isTie) {
        if (g.homeWon) {
          hW.push(targetDay);
          aL.push(targetDay);
        } else {
          aW.push(targetDay);
          hL.push(targetDay);
        }
      }
      const cap = isAflw ? 25 : 35;
      const diff = g.homeScore - g.awayScore;
      elo.update(
        g.homeTeam,
        g.awayTeam,
        diff > 0 ? Math.min(diff, cap) : 0,
        diff < 0 ? Math.min(-diff, cap) : 0,
      );
      hawkes.recordMatch({
        homeTeam: g.homeTeam,
        awayTeam: g.awayTeam,
        dayNum: g.dayNum,
        homeScore: g.homeScore,
        awayScore: g.awayScore,
        awayTzShiftHours: travelTz,
      });
    }

    // Strict Discovery-only 1D Platt calibration for AFLW (zero Holdout leakage)
    const aflwDisc = rawRows.filter(
      (r) => !r.isHoldout && !r.isTie && r.competition === 'AFLW',
    );
    const aflwPlatt = fitPlattCalibrator(
      aflwDisc.map((r) => r.rawBaseProbHome),
      aflwDisc.map((r) => (r.homeWon ? 1 : 0)),
    );

    aflRows = rawRows.map((r) => {
      const pHomeBase =
        r.competition === 'AFLW'
          ? predictPlattProb(aflwPlatt, r.rawBaseProbHome)
          : r.rawBaseProbHome;
      const pAwayBase = 1 - pHomeBase;
      const vig = 1.05;
      const tripleDir = r.tripleAgree ? (r.triplePick === 'HOME' ? 1 : -1) : 0;
      const alignedDir =
        r.alignedPick === 'HOME' ? 1 : r.alignedPick === 'AWAY' ? -1 : 0;
      return {
        ...r,
        pHomeBase,
        pAwayBase,
        pDrawBase: 0,
        homeDecOdds: 1 / (pHomeBase * vig),
        awayDecOdds: 1 / (pAwayBase * vig),
        drawDecOdds: null,
        enFeatures: [
          logit(r.pEloHome) - logit(pHomeBase),
          r.coreNetDiff,
          r.echoNetDiff,
          r.confirmNetDiff,
          tripleDir,
          alignedDir,
          r.f8NetDiff,
          r.hawkes.deltaMomentum,
          r.hawkes.strainAdvantageHome,
          r.hawkes.netHawkesDiff,
          r.post2000 ? 1 : 0,
          r.isOptusBurswood ? 1 : 0,
        ],
      };
    });
  }

  // --- 3. EURO-5 SOCCER (2018–2026) ---
  const soccerRows = [];
  if (soccerCorpus) {
    const wins = new Map();
    const losses = new Map();
    const leagueDraws = new Map();
    const elo = new RollingEloTracker({
      kFactor: 18,
      homeAdvantage: 55,
      seasonCarryover: 0.78,
      useMov: true,
    });
    const hawkes = new SportsDualHawkesTracker({
      marginScale: 1.5,
      highConcedeScale: 3.0,
      strainWeight: 0.35,
      shortRestThresholdDays: 5,
    });
    const pace = new SportsScoringPaceHawkesTracker({
      baselineTeamScore: 1.35,
      scoreScale: 1.1,
    });

    for (const m of soccerCorpus.matches) {
      elo.onSeasonChange(m.season);
      const targetDay = m.diurnalMinus15Day;
      const hW = getOrCreateArr(wins, m.homeTeam);
      const hL = getOrCreateArr(losses, m.homeTeam);
      const aW = getOrCreateArr(wins, m.awayTeam);
      const aL = getOrCreateArr(losses, m.awayTeam);
      const drawsHist = getOrCreateArr(leagueDraws, m.league);

      const pEloHome = elo.predictHomeWinProb(m.homeTeam, m.awayTeam);
      const hk = hawkes.getMatchupFeatures(m.homeTeam, m.awayTeam, m.dayNum);
      const pc = pace.getMatchupPaceFeatures(m.homeTeam, m.awayTeam, m.dayNum);
      const totInfo = soccerTotals.map.get(
        `${m.date}:${m.homeTeam}:${m.awayTeam}`,
      );

      if (
        m.season >= 2019 ||
        (m.season === 2018 && hW.length + hL.length >= 6)
      ) {
        const te = computeUnifiedThreeEngine({
          homeWins: hW,
          homeLosses: hL,
          awayWins: aW,
          awayLosses: aL,
          targetDay,
          vortexToleranceMode,
        });
        const fourLeg = evaluateFourLegModel({
          targetDate: targetDay,
          homeWins: hW.slice(-60),
          homeLosses: hL.slice(-60),
          awayWins: aW.slice(-60),
          awayLosses: aL.slice(-60),
        });
        const thirdDraw = evaluateThirdObjectiveFile({
          targetDate: targetDay,
          leagueEventDates: drawsHist,
          windowSize: 12,
          profile: OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
          catalog: GS_CATALOG,
        });
        const tripleDir = te.tripleAgree
          ? te.triplePick === 'HOME'
            ? 1
            : -1
          : 0;
        const alignedDir =
          te.alignedPick === 'HOME' ? 1 : te.alignedPick === 'AWAY' ? -1 : 0;

        soccerRows.push({
          sport: 'SOCCER',
          league: m.league,
          gameIdx: m.gameIdx,
          season: m.season,
          date: m.date,
          dayNum: m.dayNum,
          isHoldout: m.season >= 2022,
          isRecent2526: m.season >= 2025,
          weekday: m.weekday,
          homeScore: m.homeScore,
          awayScore: m.awayScore,
          actualTotal: m.homeScore + m.awayScore,
          isTie: m.isDraw,
          homeWon: m.homeWon,
          awayWon: m.awayWon,
          isDraw: m.isDraw,
          yClass: m.homeWon ? 0 : m.isDraw ? 1 : 2,
          isThreeWay: true,
          spread: 0,
          pHomeBase: m.pHome,
          pDrawBase: m.pDraw,
          pAwayBase: m.pAway,
          pEloHome,
          homeDecOdds: m.homeDecOdds,
          drawDecOdds: m.drawDecOdds,
          awayDecOdds: m.awayDecOdds,
          openOddsVec: m.openOddsVec,
          closeOddsVec: m.closeOddsVec,
          pHomeOpen: m.pHomeOpen,
          pDrawOpen: m.pDrawOpen,
          pAwayOpen: m.pAwayOpen,
          hasPairedOpenClose: m.hasPairedOpenClose,
          // Totals O/U 2.5
          totals: totInfo || null,
          ...te,
          fourLegCombined: fourLeg.combined ?? 0,
          fourLegPick:
            fourLeg.side === 'HOME' || fourLeg.side === 'AWAY'
              ? fourLeg.side
              : 'DRAW',
          thirdDrawActive: thirdDraw.enginesTriggered >= 2,
          hawkes: hk,
          pace: pc,
          enFeatures: [
            logit(pEloHome) - logit(m.pHome),
            te.coreNetDiff,
            te.echoNetDiff,
            te.confirmNetDiff,
            tripleDir,
            alignedDir,
            te.f8NetDiff,
            fourLeg.combined ?? 0,
            thirdDraw.enginesTriggered >= 2 ? 1 : 0,
            hk.deltaMomentum,
            hk.strainAdvantageHome,
            hk.netHawkesDiff,
          ],
          totalsFeatures: [
            te.totalOphisEnergy,
            te.gameSeerTotalActivity,
            te.isoLinearTotalActivity,
            pc.combinedScoringPace,
            pc.attackVsDefensePace,
            Math.abs(logit(pEloHome)),
            thirdDraw.enginesTriggered >= 2 ? 1 : 0,
          ],
        });
      }

      if (m.homeWon) {
        hW.push(targetDay);
        aL.push(targetDay);
      } else if (m.awayWon) {
        aW.push(targetDay);
        hL.push(targetDay);
      } else {
        drawsHist.push(targetDay);
      }
      elo.update(m.homeTeam, m.awayTeam, m.homeScore, m.awayScore);
      hawkes.recordMatch({
        homeTeam: m.homeTeam,
        awayTeam: m.awayTeam,
        dayNum: m.dayNum,
        homeScore: m.homeScore,
        awayScore: m.awayScore,
      });
      pace.recordMatch({
        homeTeam: m.homeTeam,
        awayTeam: m.awayTeam,
        dayNum: m.dayNum,
        homeScore: m.homeScore,
        awayScore: m.awayScore,
      });
    }
  }

  // --- 4. NRL (2015–2026) ---
  const nrlRows = [];
  if (nrlCorpus) {
    const wins = new Map();
    const losses = new Map();
    const elo = new RollingEloTracker({
      kFactor: 20,
      homeAdvantage: 42,
      seasonCarryover: 0.72,
      useMov: true,
    });
    const hawkes = new SportsDualHawkesTracker({
      marginScale: 8,
      highConcedeScale: 26,
      strainWeight: 0.4,
      shortRestThresholdDays: 6,
    });

    for (const g of nrlCorpus.games) {
      elo.onSeasonChange(g.season);
      const targetDay = g.diurnalMinus15Day;
      const hW = getOrCreateArr(wins, g.homeTeam);
      const hL = getOrCreateArr(losses, g.homeTeam);
      const aW = getOrCreateArr(wins, g.awayTeam);
      const aL = getOrCreateArr(losses, g.awayTeam);

      const pEloHome = elo.predictHomeWinProb(g.homeTeam, g.awayTeam);
      const hk = hawkes.getMatchupFeatures(g.homeTeam, g.awayTeam, g.dayNum, {
        homeRestDays: g.homeRestDays,
        awayRestDays: g.awayRestDays,
      });

      if (g.season >= 2015) {
        const homeRestPen = g.homeRestDays < 6 ? -1.5 : 0;
        const awayRestPen = g.awayRestDays < 6 ? -1.5 : 0;
        const te = computeUnifiedThreeEngine({
          homeWins: hW,
          homeLosses: hL,
          awayWins: aW,
          awayLosses: aL,
          targetDay,
          vortexToleranceMode,
          homeBonus: homeRestPen,
          awayBonus: awayRestPen,
          netMultiplier: g.isPost1900Marshland ? 0.65 : 1.0,
        });
        const pHBase = g.pHomeClose ?? g.pHome ?? 0.5;
        const pABase = g.pAwayClose ?? g.pAway ?? 0.5;
        const tripleDir = te.tripleAgree
          ? te.triplePick === 'HOME'
            ? 1
            : -1
          : 0;
        const alignedDir =
          te.alignedPick === 'HOME' ? 1 : te.alignedPick === 'AWAY' ? -1 : 0;
        const shortRestDiff =
          (g.awayRestDays < 6 ? 1 : 0) - (g.homeRestDays < 6 ? 1 : 0);

        nrlRows.push({
          sport: 'NRL',
          gameIdx: g.gameIdx,
          season: g.season,
          date: g.date,
          dayNum: g.dayNum,
          isHoldout: g.season >= 2022,
          isRecent2526: g.season >= 2025,
          weekday: g.weekday,
          homeScore: g.homeScore,
          awayScore: g.awayScore,
          isTie: g.isTie,
          homeWon: g.homeWon,
          awayWon: g.awayWon,
          isDraw: false,
          isThreeWay: false,
          spread: g.spreadClose ?? g.spread ?? 0,
          pHomeBase: pHBase,
          pAwayBase: pABase,
          pDrawBase: 0,
          pEloHome,
          homeDecOdds: g.homeDecOdds,
          awayDecOdds: g.awayDecOdds,
          drawDecOdds: null,
          isPost1900Marshland: Boolean(g.isPost1900Marshland),
          homeRestDays: g.homeRestDays,
          awayRestDays: g.awayRestDays,
          ...te,
          hawkes: hk,
          enFeatures: [
            logit(pEloHome) - logit(pHBase),
            te.coreNetDiff,
            te.echoNetDiff,
            te.confirmNetDiff,
            tripleDir,
            alignedDir,
            te.f8NetDiff,
            hk.deltaMomentum,
            hk.strainAdvantageHome,
            hk.netHawkesDiff,
            shortRestDiff,
            g.isPost1900Marshland ? 1 : 0,
          ],
        });
      }

      if (!g.isTie) {
        if (g.homeWon) {
          hW.push(targetDay);
          aL.push(targetDay);
        } else {
          aW.push(targetDay);
          hL.push(targetDay);
        }
      }
      elo.update(g.homeTeam, g.awayTeam, g.homeScore, g.awayScore);
      hawkes.recordMatch({
        homeTeam: g.homeTeam,
        awayTeam: g.awayTeam,
        dayNum: g.dayNum,
        homeScore: g.homeScore,
        awayScore: g.awayScore,
        homeRestDays: g.homeRestDays,
        awayRestDays: g.awayRestDays,
      });
    }
  }

  return {
    nfl: nflRows,
    afl: aflRows,
    soccer: soccerRows,
    nrl: nrlRows,
    nflMetaDiagnostics: {
      totalRows: nflMeta.totalRows,
      domeImputed: nflMeta.domeImputed,
      defaultJuiceCount: nflMeta.defaultJuiceCount,
    },
    soccerTotalsDiagnostics: {
      binaryCount: soccerTotals.binaryCount,
      pairedClvCount: soccerTotals.pairedClvCount,
    },
  };
}

/* ============================================================================
 * GAP 1 — PER-SPORT STRATIFIED STAGE 2.1 CONSENSUS × STAGE 2.2 DUAL-HAWKES
 *         (NFL, AFL+AFLW, EURO-5, NRL — MLB PERMANENTLY LOCKED IN NECROPOLIS)
 * ============================================================================ */

function buildEligibleUniverse(rows, sportTag) {
  const out = [];
  for (const r of rows) {
    if (!r.isThreeWay && r.isTie) continue;
    const hStrat = `${sportTag}:${r.pHomeBase >= 0.53 ? 'FAV' : r.pHomeBase <= 0.47 ? 'DOG' : 'PK'}`;
    const aStrat = `${sportTag}:${r.pAwayBase >= 0.53 ? 'FAV' : r.pAwayBase <= 0.47 ? 'DOG' : 'PK'}`;
    out.push({
      gameIdx: r.gameIdx,
      weekday: r.weekday,
      stratum: hStrat,
      won: r.homeWon,
    });
    out.push({
      gameIdx: r.gameIdx,
      weekday: r.weekday,
      stratum: aStrat,
      won: r.awayWon,
    });
    if (r.isThreeWay) {
      out.push({
        gameIdx: r.gameIdx,
        weekday: r.weekday,
        stratum: `${sportTag}:DRAW`,
        won: r.isDraw,
      });
    }
  }
  return out;
}

function gradeSportsPickList({
  picks,
  eligibleUniverse,
  mcTrials = 1000,
  mcSeed = 23101,
  minEvKelly = 0.02,
}) {
  const active = picks.filter((p) => !p.push);
  const n = active.length;
  if (n < 5) {
    return {
      n,
      wins: 0,
      winPct: 0,
      expectedWins: 0,
      expectedWinPct: 0,
      edgePct: 0,
      exactVigFreeP: 1.0,
      mcMeanWins: 0,
      mcPValue: 1.0,
      atsTotal: 0,
      atsWinPct: 0,
      flatMlRoiPct: 0,
      kellyCount: 0,
      kellyRoiPct: 0,
      kellyEv0RoiPct: 0,
      brierSkillScore: 0,
    };
  }

  let wins = 0;
  let expectedWins = 0;
  const baseProbs = [];
  const calProbs = [];
  const outcomes = [];

  for (const p of active) {
    const y = p.won ? 1 : 0;
    wins += y;
    const bp = Math.max(0.01, Math.min(0.99, p.baselineProb ?? 0.5));
    const cp = Math.max(0.01, Math.min(0.99, p.calibratedProb ?? bp));
    expectedWins += bp;
    baseProbs.push(bp);
    calProbs.push(cp);
    outcomes.push(y);
  }

  const exactVigFreeP = exactPoissonBinomialUpperTailP(baseProbs, wins);
  const mc = runSameWeekdayMonteCarlo({
    activePicks: active,
    eligibleUniverse,
    trials: mcTrials,
    seed: mcSeed,
  });
  const port = computeKellyPortfolio(active, {
    kellyFraction: 0.25,
    maxUnits: 3.0,
    minEv: minEvKelly,
  });
  const portEv0 =
    port.kellyCount === 0
      ? computeKellyPortfolio(active, {
          kellyFraction: 0.25,
          maxUnits: 3.0,
          minEv: 0.0,
        })
      : port;
  const bss = computeBrierSkillScore(calProbs, baseProbs, outcomes);

  const winPct = (wins / n) * 100;
  const expectedWinPct = (expectedWins / n) * 100;
  return {
    n,
    wins,
    winPct: Math.round(winPct * 100) / 100,
    expectedWins: Math.round(expectedWins * 100) / 100,
    expectedWinPct: Math.round(expectedWinPct * 100) / 100,
    edgePct: Math.round((winPct - expectedWinPct) * 100) / 100,
    exactVigFreeP: Math.round(exactVigFreeP * 100000) / 100000,
    mcMeanWins: mc.mcMeanWins,
    mcPValue: mc.mcPValue,
    atsTotal: port.atsTotal,
    atsWinPct: port.atsWinPct,
    flatMlRoiPct: port.flatMlRoiPct,
    kellyCount: port.kellyCount,
    kellyRoiPct: port.kellyRoiPct,
    kellyEv0RoiPct: portEv0.kellyRoiPct,
    brierSkillScore: bss.brierSkillScore,
  };
}

function makePickRow(row, side, sportTag, calProbs3OrHome = null) {
  if (side !== 'HOME' && side !== 'AWAY' && side !== 'DRAW') return null;
  if (!row.isThreeWay && row.isTie) return null;

  const won =
    side === 'HOME' ? row.homeWon : side === 'AWAY' ? row.awayWon : row.isDraw;
  const baselineProb =
    side === 'HOME'
      ? row.pHomeBase
      : side === 'AWAY'
        ? row.pAwayBase
        : row.pDrawBase;

  let calibratedProb = baselineProb;
  if (Array.isArray(calProbs3OrHome)) {
    calibratedProb =
      side === 'HOME'
        ? calProbs3OrHome[0]
        : side === 'DRAW'
          ? calProbs3OrHome[1]
          : calProbs3OrHome[2];
  } else if (typeof calProbs3OrHome === 'number') {
    calibratedProb = side === 'HOME' ? calProbs3OrHome : 1 - calProbs3OrHome;
  }

  const decimalOdds =
    side === 'HOME'
      ? row.homeDecOdds
      : side === 'AWAY'
        ? row.awayDecOdds
        : row.drawDecOdds;

  const stratum =
    side === 'DRAW'
      ? `${sportTag}:DRAW`
      : `${sportTag}:${baselineProb >= 0.53 ? 'FAV' : baselineProb <= 0.47 ? 'DOG' : 'PK'}`;

  return {
    gameIdx: row.gameIdx,
    weekday: row.weekday,
    stratum,
    pickSide: side,
    won,
    push: false,
    baselineProb,
    calibratedProb,
    decimalOdds,
    atsOutcome:
      side === 'HOME' || side === 'AWAY'
        ? gradeAtsMargin(row.homeScore, row.awayScore, row.spread, side)
        : null,
  };
}

const hkAgree = (r, pick, minDiff = 0.0) => {
  if (pick === 'HOME' && r.hawkes.netHawkesDiff > minDiff) return 'HOME';
  if (pick === 'AWAY' && r.hawkes.netHawkesDiff < -minDiff) return 'AWAY';
  return null;
};

const hkStrainAgree = (r, pick, minAdv = 0.2) => {
  if (pick === 'HOME' && r.hawkes.strainAdvantageHome >= minAdv) return 'HOME';
  if (pick === 'AWAY' && r.hawkes.strainAdvantageHome <= -minAdv) return 'AWAY';
  return null;
};

/**
 * Gap 1: Per-Sport Stratified Cross-Stage 2.1 Consensus × Stage 2.2 Dual-Hawkes
 * across NFL, AFL+AFLW, Euro-5 Soccer, and NRL (MLB permanently excluded).
 * Freezes `m <= 4` protocols PER SPORT strictly on pre-2022 Discovery, then
 * evaluates ONCE on `2022–2026` Locked Holdout + `2025–2026` Recent Split.
 */
export function runGap1PerSportStratified(
  weeklySportsRows,
  { discoveryTrials = 1000, holdoutTrials = 5000, topM = 4 } = {},
) {
  const sportConfigs = [
    {
      sport: 'NFL',
      discoveryLabel: 'NFL 2015–2021',
      holdoutLabel: 'NFL 2022–2026',
      rows: weeklySportsRows.nfl,
      specs: [
        {
          id: 'G1_NFL_TRIPLE_HK',
          label: 'NFL: ★ TRIPLE_AGREE (Sun -1.5h) + Δλ_Hawkes',
          category: 'Consensus_Hawkes',
          pickFn: (r) => hkAgree(r, r.triplePick, 0.0),
        },
        {
          id: 'G1_NFL_ALIGNED_HK',
          label:
            'NFL: TRIPLE + CORE+CONFIRM (ECHO=Draw, Sun -1.5h) + Δλ_Hawkes',
          category: 'Consensus_Hawkes',
          pickFn: (r) => hkAgree(r, r.alignedPick, 0.0),
        },
        {
          id: 'G1_NFL_TRIPLE_F8_HK',
          label: 'NFL: ★ TRIPLE_AGREE + F8 Ghost Filter + Δλ_Hawkes',
          category: 'F8_Hawkes',
          pickFn: (r) => hkAgree(r, r.f8TriplePick, 0.0),
        },
        {
          id: 'G1_NFL_TRIPLE_HERITAGE_HK',
          label: 'NFL: ★ TRIPLE_AGREE + Indoor/Pre-2000 Heritage + Δλ_Hawkes',
          category: 'Heritage_Hawkes',
          pickFn: (r) =>
            r.isIndoorOrHeritage ? hkAgree(r, r.triplePick, 0.0) : null,
        },
        {
          id: 'G1_NFL_TRIPLE_DOGS_HK',
          label: 'NFL: ★ TRIPLE_AGREE Contrarian Underdogs + Δλ_Hawkes',
          category: 'Underdogs_Hawkes',
          pickFn: (r) => {
            const s = hkAgree(r, r.triplePick, -0.15);
            if (s === 'HOME' && r.pHomeBase < 0.48) return 'HOME';
            if (s === 'AWAY' && r.pAwayBase < 0.48) return 'AWAY';
            return null;
          },
        },
        {
          id: 'G1_NFL_ALIGNED_ELO_HK',
          label: 'NFL: TRIPLE/CORE+CONFIRM + Rolling Elo Edge + Δλ_Hawkes',
          category: 'Consensus_Elo_Hawkes',
          pickFn: (r) => {
            const s = hkAgree(r, r.alignedPick, 0.0);
            if (s === 'HOME' && r.pEloHome > r.pHomeBase + 0.01) return 'HOME';
            if (s === 'AWAY' && 1 - r.pEloHome > r.pAwayBase + 0.01) {
              return 'AWAY';
            }
            return null;
          },
        },
      ],
    },
    {
      sport: 'AFL_AFLW',
      discoveryLabel: 'AFL+AFLW 2016–2021',
      holdoutLabel: 'AFL+AFLW 2022–2026',
      rows: weeklySportsRows.afl,
      specs: [
        {
          id: 'G1_AFL_TRIPLE_R61A_HK',
          label: 'AFL/W: ★ TRIPLE_AGREE + Rule 61A/62 + Δλ_Hawkes',
          category: 'Consensus_Hawkes',
          pickFn: (r) => hkAgree(r, r.triplePick, 0.0),
        },
        {
          id: 'G1_AFL_ALIGNED_R61A_HK',
          label:
            'AFL/W: TRIPLE + CORE+CONFIRM (ECHO=Draw) + Rule 61A/62 + Δλ_Hawkes',
          category: 'Consensus_Hawkes',
          pickFn: (r) => hkAgree(r, r.alignedPick, 0.0),
        },
        {
          id: 'G1_AFL_TRIPLE_F8_R61A_HK',
          label:
            'AFL/W: TRIPLE/CORE+CONFIRM + F8 Ghost Filter + Rule 61A + Δλ_Hawkes',
          category: 'F8_Hawkes',
          pickFn: (r) => hkAgree(r, r.f8AlignedPick, 0.0),
        },
        {
          id: 'G1_AFL_HERITAGE_TRIPLE_HK',
          label: 'AFL/W: ★ TRIPLE_AGREE + Indoor/Pre-2000 Heritage + Δλ_Hawkes',
          category: 'Heritage_Hawkes',
          pickFn: (r) =>
            r.isIndoorOrHeritage ? hkAgree(r, r.triplePick, 0.0) : null,
        },
        {
          id: 'G1_AFL_STRAIN_ALIGNED',
          label:
            'AFL/W: TRIPLE/CORE+CONFIRM + Rule 61A + Squad-Strain Edge (>=0.20)',
          category: 'Strain_Hawkes',
          pickFn: (r) => hkStrainAgree(r, r.alignedPick, 0.2),
        },
        {
          id: 'G1_AFL_TRIPLE_DOGS_HK',
          label:
            'AFL/W: ★ TRIPLE_AGREE Contrarian Underdogs + Rule 61A/62 + Δλ_Hawkes',
          category: 'Underdogs_Hawkes',
          pickFn: (r) => {
            const s = hkAgree(r, r.triplePick, -0.2);
            if (s === 'HOME' && r.pHomeBase < 0.48) return 'HOME';
            if (s === 'AWAY' && r.pAwayBase < 0.48) return 'AWAY';
            return null;
          },
        },
      ],
    },
    {
      sport: 'EURO5',
      discoveryLabel: 'Euro-5 Soccer 2018–2021',
      holdoutLabel: 'Euro-5 Soccer 2022–2026',
      rows: weeklySportsRows.soccer,
      specs: [
        {
          id: 'G1_SOCCER_CORE_CONFIRM_ECHO_DRAW_HK',
          label: 'Euro-5: CORE+CONFIRM (ECHO=Draw) + Δλ_Hawkes',
          category: 'Consensus_Hawkes',
          pickFn: (r) =>
            r.coreConfirmEchoDraw ? hkAgree(r, r.corePick, 0.0) : null,
        },
        {
          id: 'G1_SOCCER_4LEG_HIGH_HK',
          label: 'Euro-5: 4-Leg High (|Combined|>2.5) + Δλ_Hawkes',
          category: 'FourLeg_Hawkes',
          pickFn: (r) =>
            Math.abs(r.fourLegCombined) > 2.5
              ? hkAgree(r, r.fourLegPick, 0.1)
              : null,
        },
        {
          id: 'G1_SOCCER_TRIPLE_F8_HK',
          label: 'Euro-5: TRIPLE/CORE+CONFIRM + F8 Ghost Filter + Δλ_Hawkes',
          category: 'F8_Hawkes',
          pickFn: (r) => hkAgree(r, r.f8AlignedPick, 0.15),
        },
        {
          id: 'G1_SOCCER_3RD_DRAW_LOW_HAWKES',
          label:
            'Euro-5: 3rd Draw File + Balanced Dual-Hawkes (|Δλ|<0.4) -> DRAW',
          category: 'Draw_Hawkes',
          pickFn: (r) =>
            r.thirdDrawActive && Math.abs(r.hawkes.netHawkesDiff) < 0.4
              ? 'DRAW'
              : null,
        },
        {
          id: 'G1_SOCCER_ALIGNED_ELO_HK',
          label: 'Euro-5: TRIPLE/CORE+CONFIRM + Elo Edge + Δλ_Hawkes',
          category: 'Consensus_Elo_Hawkes',
          pickFn: (r) => {
            const s = hkAgree(r, r.alignedPick, 0.15);
            if (s === 'HOME' && r.pEloHome > r.pHomeBase + 0.03) return 'HOME';
            if (s === 'AWAY' && 1 - r.pEloHome > r.pAwayBase + 0.03) {
              return 'AWAY';
            }
            return null;
          },
        },
      ],
    },
    {
      sport: 'NRL',
      discoveryLabel: 'NRL 2015–2021',
      holdoutLabel: 'NRL 2022–2026',
      rows: weeklySportsRows.nrl,
      specs: [
        {
          id: 'G1_NRL_ALIGNED_R58_HK',
          label: 'NRL: TRIPLE + CORE+CONFIRM (ECHO=Draw) + R58/61B + Δλ_Hawkes',
          category: 'Consensus_Hawkes',
          pickFn: (r) => hkAgree(r, r.alignedPick, 0.0),
        },
        {
          id: 'G1_NRL_TRIPLE_F8_R58_HK',
          label:
            'NRL: TRIPLE/CORE+CONFIRM + F8 Ghost Filter + R58/61B + Δλ_Hawkes',
          category: 'F8_Hawkes',
          pickFn: (r) => hkAgree(r, r.f8AlignedPick, 0.0),
        },
        {
          id: 'G1_NRL_STRAIN_SHORT_REST_ELO',
          label:
            'NRL: Hawkes Short-Rest (<6d) Strain (>=0.30) + Rolling Elo Edge',
          category: 'Strain_Elo_Hawkes',
          pickFn: (r) => {
            if (
              r.hawkes.strainAdvantageHome >= 0.3 &&
              r.pEloHome > r.pHomeBase + 0.01
            ) {
              return 'HOME';
            }
            if (
              r.hawkes.strainAdvantageHome <= -0.3 &&
              1 - r.pEloHome > r.pAwayBase + 0.01
            ) {
              return 'AWAY';
            }
            return null;
          },
        },
        {
          id: 'G1_NRL_CORE_STRAIN_R58',
          label: 'NRL: Core/Consensus + Hawkes Squad-Strain Advantage (>=0.25)',
          category: 'Strain_Hawkes',
          pickFn: (r) => hkStrainAgree(r, r.corePick, 0.25),
        },
        {
          id: 'G1_NRL_ALIGNED_ELO_HK',
          label: 'NRL: TRIPLE/CORE+CONFIRM + Rolling Elo Edge + Δλ_Hawkes',
          category: 'Consensus_Elo_Hawkes',
          pickFn: (r) => {
            const s = hkAgree(r, r.alignedPick, 0.0);
            if (s === 'HOME' && r.pEloHome > r.pHomeBase + 0.01) return 'HOME';
            if (s === 'AWAY' && 1 - r.pEloHome > r.pAwayBase + 0.01) {
              return 'AWAY';
            }
            return null;
          },
        },
      ],
    },
  ];

  const bySport = {};
  for (let sIdx = 0; sIdx < sportConfigs.length; sIdx += 1) {
    const cfg = sportConfigs[sIdx];
    const discRows = cfg.rows.filter((r) => !r.isHoldout);
    const holdRows = cfg.rows.filter((r) => r.isHoldout);
    const recentRows = cfg.rows.filter((r) => r.isRecent2526);

    const discUni = buildEligibleUniverse(discRows, cfg.sport);
    const holdUni = buildEligibleUniverse(holdRows, cfg.sport);
    const recentUni = buildEligibleUniverse(recentRows, cfg.sport);

    const evalSpec = (rows, uni, pickFn, trials, seed) => {
      const picks = [];
      for (const r of rows) {
        const side = pickFn(r);
        if (!side) continue;
        const pk = makePickRow(r, side, cfg.sport);
        if (pk) picks.push(pk);
      }
      return gradeSportsPickList({
        picks,
        eligibleUniverse: uni,
        mcTrials: trials,
        mcSeed: seed,
      });
    };

    const discCandidates = cfg.specs.map((sp, idx) => ({
      id: sp.id,
      label: sp.label,
      category: sp.category,
      sport: cfg.sport,
      discovery: evalSpec(
        discRows,
        discUni,
        sp.pickFn,
        discoveryTrials,
        23100 + sIdx * 100 + idx * 13,
      ),
    }));

    const discQs = benjaminiHochbergFDR(
      discCandidates.map((c) => c.discovery.exactVigFreeP),
    );
    discCandidates.forEach((c, i) => {
      c.discovery.fdrQ = discQs[i];
    });

    const ranked = [...discCandidates].sort((a, b) => {
      const aOk = a.discovery.n >= 20 && a.discovery.edgePct > 0 ? 1 : 0;
      const bOk = b.discovery.n >= 20 && b.discovery.edgePct > 0 ? 1 : 0;
      if (bOk !== aOk) return bOk - aOk;
      if (a.discovery.exactVigFreeP !== b.discovery.exactVigFreeP) {
        return a.discovery.exactVigFreeP - b.discovery.exactVigFreeP;
      }
      return b.discovery.edgePct - a.discovery.edgePct;
    });

    const specMap = new Map(cfg.specs.map((s) => [s.id, s]));
    const frozenM = Math.min(topM, ranked.length);
    const holdoutLeaderboard = ranked.slice(0, frozenM).map((item, idx) => {
      const sp = specMap.get(item.id);
      const holdout = evalSpec(
        holdRows,
        holdUni,
        sp.pickFn,
        holdoutTrials,
        23900 + sIdx * 100 + idx * 29,
      );
      const recent2526 = evalSpec(
        recentRows,
        recentUni,
        sp.pickFn,
        1500,
        23950 + sIdx * 100 + idx * 29,
      );
      let competitionSplit = null;
      if (cfg.sport === 'AFL_AFLW') {
        const aflOnlyRows = holdRows.filter((r) => r.competition === 'AFL');
        const aflwOnlyRows = holdRows.filter((r) => r.competition === 'AFLW');
        competitionSplit = {
          AFL: evalSpec(
            aflOnlyRows,
            buildEligibleUniverse(aflOnlyRows, cfg.sport),
            sp.pickFn,
            1000,
            23970 + idx * 17,
          ),
          AFLW: evalSpec(
            aflwOnlyRows,
            buildEligibleUniverse(aflwOnlyRows, cfg.sport),
            sp.pickFn,
            1000,
            23990 + idx * 17,
          ),
        };
      }
      return {
        rankFromDiscovery: idx + 1,
        id: item.id,
        label: item.label,
        category: item.category,
        sport: cfg.sport,
        discovery: item.discovery,
        holdout,
        recent2526,
        competitionSplit,
      };
    });

    const holdQs = benjaminiHochbergFDR(
      holdoutLeaderboard.map((h) => h.holdout.exactVigFreeP),
    );
    for (let i = 0; i < holdoutLeaderboard.length; i += 1) {
      const h = holdoutLeaderboard[i].holdout;
      h.fdrQ = holdQs[i];
      if (h.n >= 20 && h.edgePct > 0 && h.fdrQ < 0.05 && h.mcPValue < 0.05) {
        holdoutLeaderboard[i].verdict = 'VERIFIED_CORE';
      } else if (h.n >= 20 && h.edgePct > 0 && h.exactVigFreeP < 0.05) {
        holdoutLeaderboard[i].verdict = 'EXPERIMENTAL_OPT_IN';
      } else {
        holdoutLeaderboard[i].verdict = 'QUARANTINED_NOISE';
      }
    }

    bySport[cfg.sport] = {
      sport: cfg.sport,
      discoveryLabel: cfg.discoveryLabel,
      holdoutLabel: cfg.holdoutLabel,
      counts: {
        discovery: discRows.length,
        holdout: holdRows.length,
        recent2526: recentRows.length,
      },
      discoveryTotalArms: cfg.specs.length,
      preRegisteredM: frozenM,
      discoveryLeaderboard: ranked,
      holdoutLeaderboard,
    };
  }

  return {
    gapId: 'GAP_1_PER_SPORT_STRATIFIED_HAWKES',
    mlbStatus: 'PERMANENTLY_LOCKED_NECROPOLIS',
    bySport,
  };
}

/* ============================================================================
 * GAP 2 — SELECTIVE TRIPLE / CORE+CONFIRM × DUAL-HAWKES 4-WAY DIRECTIONAL
 *         LINE-ADJUSTED OPENING CLV (EURO-5, NRL, AFL)
 * ============================================================================ */

function extractAusBufferedRows(
  ausFullCorpus,
  { preOpenBufferDays = 18 } = {},
) {
  const isAfl = ausFullCorpus.league === 'AFL';
  const wins = new Map();
  const losses = new Map();
  const elo = new RollingEloTracker({
    kFactor: isAfl ? 22 : 20,
    homeAdvantage: isAfl ? 36 : 42,
    seasonCarryover: 0.72,
    useMov: true,
  });
  const hawkes = new SportsDualHawkesTracker({
    marginScale: isAfl ? 24 : 8,
    highConcedeScale: isAfl ? 95 : 26,
    strainWeight: 0.4,
    shortRestThresholdDays: 6,
  });
  const pace = new SportsScoringPaceHawkesTracker({
    baselineTeamScore: isAfl ? 82.0 : 20.5,
    scoreScale: isAfl ? 24.0 : 9.0,
  });

  // Strict 18-day pre-open causality queue (zero unplayed round leakage!)
  const queue = [];
  let qHead = 0;

  const flushUpTo = (cutoffDay) => {
    while (qHead < queue.length && queue[qHead].dayNum <= cutoffDay) {
      const m = queue[qHead];
      qHead += 1;
      elo.onSeasonChange(m.season);
      const tDay =
        isAfl && m.isOptusBurswood
          ? m.diurnalTrueSunsetDay
          : m.diurnalMinus15Day;
      if (!m.isTie) {
        if (m.homeWon) {
          getOrCreateArr(wins, m.homeTeam).push(tDay);
          getOrCreateArr(losses, m.awayTeam).push(tDay);
        } else {
          getOrCreateArr(wins, m.awayTeam).push(tDay);
          getOrCreateArr(losses, m.homeTeam).push(tDay);
        }
      }
      if (isAfl) {
        const diff = m.homeScore - m.awayScore;
        elo.update(
          m.homeTeam,
          m.awayTeam,
          diff > 0 ? Math.min(diff, 35) : 0,
          diff < 0 ? Math.min(-diff, 35) : 0,
        );
      } else {
        elo.update(m.homeTeam, m.awayTeam, m.homeScore, m.awayScore);
      }
      hawkes.recordMatch({
        homeTeam: m.homeTeam,
        awayTeam: m.awayTeam,
        dayNum: m.dayNum,
        homeScore: m.homeScore,
        awayScore: m.awayScore,
        homeRestDays: m.homeRestDays,
        awayRestDays: m.awayRestDays,
        awayTzShiftHours: isAfl && m.isOptusBurswood ? 2.5 : 0,
      });
      pace.recordMatch({
        homeTeam: m.homeTeam,
        awayTeam: m.awayTeam,
        dayNum: m.dayNum,
        homeScore: m.homeScore,
        awayScore: m.awayScore,
      });
    }
  };

  const minEvalSeason = isAfl ? 2016 : 2015;
  const rows = [];

  for (const g of ausFullCorpus.games) {
    flushUpTo(g.dayNum - preOpenBufferDays);
    elo.onSeasonChange(g.season);

    const targetDay =
      isAfl && g.isOptusBurswood ? g.diurnalTrueSunsetDay : g.diurnalMinus15Day;
    const hW = getOrCreateArr(wins, g.homeTeam);
    const hL = getOrCreateArr(losses, g.homeTeam);
    const aW = getOrCreateArr(wins, g.awayTeam);
    const aL = getOrCreateArr(losses, g.awayTeam);

    const pEloHome = elo.predictHomeWinProb(g.homeTeam, g.awayTeam);
    const hk = hawkes.getMatchupFeatures(g.homeTeam, g.awayTeam, g.dayNum, {
      homeRestDays: g.homeRestDays,
      awayRestDays: g.awayRestDays,
      awayTzShiftHours: isAfl && g.isOptusBurswood ? 2.5 : 0,
    });
    const pc = pace.getMatchupPaceFeatures(g.homeTeam, g.awayTeam, g.dayNum);

    if (g.season >= minEvalSeason) {
      const homeRestPen = !isAfl && g.homeRestDays < 6 ? -1.5 : 0;
      const awayRestPen = !isAfl && g.awayRestDays < 6 ? -1.5 : 0;
      const netMult = isAfl
        ? g.post2000
          ? 0.55
          : 1.0
        : g.isPost1900Marshland
          ? 0.65
          : 1.0;

      const te = computeUnifiedThreeEngine({
        homeWins: hW,
        homeLosses: hL,
        awayWins: aW,
        awayLosses: aL,
        targetDay,
        homeBonus: homeRestPen,
        awayBonus: awayRestPen,
        netMultiplier: netMult,
      });

      const tripleDir = te.tripleAgree
        ? te.triplePick === 'HOME'
          ? 1
          : -1
        : 0;
      const alignedDir =
        te.alignedPick === 'HOME' ? 1 : te.alignedPick === 'AWAY' ? -1 : 0;

      rows.push({
        league: ausFullCorpus.league,
        gameIdx: g.gameIdx,
        season: g.season,
        date: g.date,
        dayNum: g.dayNum,
        isHoldout: g.season >= 2022,
        isRecent2526: g.season >= 2025,
        weekday: g.weekday,
        homeScore: g.homeScore,
        awayScore: g.awayScore,
        actualTotal: g.actualTotal,
        isTie: g.isTie,
        homeWon: g.homeWon,
        awayWon: g.awayWon,
        isDraw: false,
        isThreeWay: false,
        isIndoor: g.isIndoor,
        post2000: g.post2000,
        isOptusBurswood: g.isOptusBurswood,
        isPost1900Marshland: g.isPost1900Marshland,
        homeRestDays: g.homeRestDays,
        awayRestDays: g.awayRestDays,
        // Moneyline Open/Close
        hasPairedMl: g.hasPairedMl,
        mlOpenVec: g.mlOpenVec,
        mlCloseVec: g.mlCloseVec,
        pHomeOpen: g.pHomeOpen,
        pAwayOpen: g.pAwayOpen,
        // Handicap Open/Close
        hasPairedHandicap: g.hasPairedHandicap,
        homeLineOpen: g.homeLineOpen,
        homeLineClose: g.homeLineClose,
        homeLineOddsOpen: g.homeLineOddsOpen,
        homeLineOddsClose: g.homeLineOddsClose,
        awayLineOddsOpen: g.awayLineOddsOpen,
        awayLineOddsClose: g.awayLineOddsClose,
        pHomeLineOpen: g.pHomeLineOpen,
        pAwayLineOpen: g.pAwayLineOpen,
        // Totals Open/Close
        hasPairedTotals: g.hasPairedTotals,
        totalLineOpen: g.totalLineOpen,
        totalLineClose: g.totalLineClose,
        totalOverOpen: g.totalOverOpen,
        totalOverClose: g.totalOverClose,
        totalUnderOpen: g.totalUnderOpen,
        totalUnderClose: g.totalUnderClose,
        pOverOpen: g.pOverOpen,
        pUnderOpen: g.pUnderOpen,
        pEloHome,
        ...te,
        hawkes: hk,
        pace: pc,
        openEnFeatures: [
          logit(pEloHome) - logit(g.pHomeOpen ?? 0.5),
          te.coreNetDiff,
          tripleDir,
          alignedDir,
          hk.deltaMomentum,
          hk.strainAdvantageHome,
          hk.netHawkesDiff,
          (g.awayRestDays < 6 ? 1 : 0) - (g.homeRestDays < 6 ? 1 : 0),
        ],
        totalsFeatures: [
          te.totalOphisEnergy,
          te.gameSeerTotalActivity,
          te.isoLinearTotalActivity,
          pc.combinedScoringPace,
          pc.attackVsDefensePace,
          g.isIndoor ? 1 : 0,
        ],
      });
    }

    queue.push(g);
  }

  return rows;
}

function computeStratumMlDrift(rows) {
  const sums = new Map();
  const counts = new Map();
  for (const r of rows) {
    if (!r.mlOpenVec || !r.mlCloseVec) continue;
    const sides = r.isThreeWay ? [0, 1, 2] : [0, 1];
    for (const sIdx of sides) {
      const clv = computeBetClv({
        openOddsVec: r.mlOpenVec,
        closeOddsVec: r.mlCloseVec,
        sideIndex: sIdx,
      });
      if (!clv) continue;
      const key =
        r.isThreeWay && sIdx === 1
          ? `${r.league}:ML:DRAW`
          : `${r.league}:ML:${clv.pVigFreeOpen >= 0.5 ? 'FAV' : 'DOG'}`;
      sums.set(key, (sums.get(key) || 0) + clv.clvProb);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }
  const out = new Map();
  for (const [k, s] of sums.entries())
    out.set(k, s / Math.max(1, counts.get(k)));
  return out;
}

function computeStratumHcapDrift(rows, sigmaMargin) {
  const sums = new Map();
  const counts = new Map();
  for (const r of rows) {
    if (!r.hasPairedHandicap) continue;
    for (const side of ['HOME', 'AWAY']) {
      const clv = computeLineAdjustedClv({
        marketType:
          side === 'HOME'
            ? LINE_CLV_MARKET_TYPES.HANDICAP_HOME
            : LINE_CLV_MARKET_TYPES.HANDICAP_AWAY,
        openOdds: side === 'HOME' ? r.homeLineOddsOpen : r.awayLineOddsOpen,
        openOppOdds: side === 'HOME' ? r.awayLineOddsOpen : r.homeLineOddsOpen,
        closeOdds: side === 'HOME' ? r.homeLineOddsClose : r.awayLineOddsClose,
        closeOppOdds:
          side === 'HOME' ? r.awayLineOddsClose : r.homeLineOddsClose,
        openLine: r.homeLineOpen,
        closeLine: r.homeLineClose,
        sigma: sigmaMargin,
      });
      if (!clv) continue;
      const isFav =
        (side === 'HOME' && r.homeLineOpen < 0) ||
        (side === 'AWAY' && r.homeLineOpen > 0);
      const key = `${r.league}:HCAP:${isFav ? 'FAV' : 'DOG'}`;
      sums.set(key, (sums.get(key) || 0) + clv.clvProb);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }
  const out = new Map();
  for (const [k, s] of sums.entries())
    out.set(k, s / Math.max(1, counts.get(k)));
  return out;
}

/**
 * Gap 2: Selective `TRIPLE / CORE+CONFIRM × Dual-Hawkes` + Opening Elastic-Net
 * `+EV > +2% / +3%` across BOTH Moneyline AND 4-Way Directional Line-Adjusted
 * Handicap (`Euro-5`, `NRL`, `AFL`), strictly reusing the `18d` pre-open buffer
 * on AusSportsBetting and Non-Imputation Guard.
 */
export function runGap2SelectiveDirectionalClv({
  soccerRows,
  aflBufferedRows,
  nrlBufferedRows,
  discoveryTrials = 1500,
  holdoutTrials = 5000,
  topM = 4,
}) {
  const euroRows = soccerRows
    .filter((r) => r.hasPairedOpenClose && r.season >= 2019)
    .map((r) => ({
      ...r,
      league: 'EURO5',
      hasPairedMl: true,
      mlOpenVec: r.openOddsVec,
      mlCloseVec: r.closeOddsVec,
      hasPairedHandicap: false,
      openEnFeatures: [
        logit(r.pEloHome) - logit(r.pHomeOpen),
        r.coreNetDiff,
        r.tripleAgree ? (r.triplePick === 'HOME' ? 1 : -1) : 0,
        r.alignedPick === 'HOME' ? 1 : r.alignedPick === 'AWAY' ? -1 : 0,
        r.fourLegCombined,
        r.thirdDrawActive ? 1 : 0,
        r.hawkes.deltaMomentum,
        r.hawkes.strainAdvantageHome,
        r.hawkes.netHawkesDiff,
      ],
    }));

  const datasets = {
    EURO5: {
      label: 'Euro-5 Soccer (1920..2627)',
      discLabel: 'Euro-5 2019–2021',
      holdLabel: 'Euro-5 2022–2026',
      rows: euroRows,
      isThreeWay: true,
      featureNames: [
        'eloMktGap',
        'coreNetDiff',
        'tripleDir',
        'alignedDir',
        'fourLeg',
        'thirdDraw',
        'deltaMom',
        'strainAdv',
        'netHawkes',
      ],
    },
    NRL: {
      label: 'NRL (nrl.xlsx, 18d pre-open buffer)',
      discLabel: 'NRL 2015–2021',
      holdLabel: 'NRL 2022–2026',
      rows: nrlBufferedRows.filter((r) => r.hasPairedMl || r.hasPairedHandicap),
      isThreeWay: false,
      featureNames: [
        'eloMktGap',
        'coreNetDiff',
        'tripleDir',
        'alignedDir',
        'deltaMom',
        'strainAdv',
        'netHawkes',
        'shortRestDiff',
      ],
    },
    AFL: {
      label: 'AFL (afl.xlsx, 18d pre-open buffer)',
      discLabel: 'AFL 2016–2021',
      holdLabel: 'AFL 2022–2023',
      rows: aflBufferedRows.filter((r) => r.hasPairedMl || r.hasPairedHandicap),
      isThreeWay: false,
      featureNames: [
        'eloMktGap',
        'coreNetDiff',
        'tripleDir',
        'alignedDir',
        'deltaMom',
        'strainAdv',
        'netHawkes',
        'shortRestDiff',
      ],
    },
  };

  const byLeague = {};
  const sigmaMargins = {};

  for (const [lg, cfg] of Object.entries(datasets)) {
    const disc = cfg.rows.filter((r) => !r.isHoldout);
    const hold = cfg.rows.filter((r) => r.isHoldout);
    const recent = cfg.rows.filter((r) => r.isRecent2526);

    // Fit σ_margin STRICTLY on pre-2022 Discovery handicap residuals (`(Home - Away) + H_open`)
    const discHcapResiduals = disc
      .filter((r) => r.hasPairedHandicap && Number.isFinite(r.homeLineOpen))
      .map((r) => r.homeScore - r.awayScore + r.homeLineOpen);
    const sigmaObj = estimateDiscoveryDispersion(
      discHcapResiduals,
      lg === 'AFL' ? 35.0 : 16.5,
    );
    sigmaMargins[lg] = sigmaObj;

    // Fit Opening-Market-Offset Elastic-Net STRICTLY on Discovery via 5-fold Purged CV
    const mlTrain = disc.filter(
      (r) =>
        r.hasPairedMl && r.pHomeOpen != null && (cfg.isThreeWay || !r.isTie),
    );
    const openCv = selectMarketOffsetElasticNetCV({
      mode: cfg.isThreeWay ? 'MULTICLASS' : 'BINARY',
      X: mlTrain.map((r) => r.openEnFeatures),
      y: cfg.isThreeWay
        ? mlTrain.map((r) => r.yClass)
        : mlTrain.map((r) => (r.homeWon ? 1 : 0)),
      pMkt: cfg.isThreeWay
        ? mlTrain.map((r) => [r.pHomeOpen, r.pDrawOpen, r.pAwayOpen])
        : mlTrain.map((r) => r.pHomeOpen),
      dayNums: mlTrain.map((r) => r.dayNum),
      featureNames: cfg.featureNames,
      embargoDays: 45,
      penalizeIntercept: true,
    });
    const openModel = openCv.diagnosticSparseModel;

    const discMlDrift = computeStratumMlDrift(disc);
    const holdMlDrift = computeStratumMlDrift(hold);
    const recentMlDrift = computeStratumMlDrift(recent);

    const discHcapDrift = computeStratumHcapDrift(disc, sigmaObj.sigma);
    const holdHcapDrift = computeStratumHcapDrift(hold, sigmaObj.sigma);
    const recentHcapDrift = computeStratumHcapDrift(recent, sigmaObj.sigma);

    const predOpen = (r) => {
      if (!r.hasPairedMl || r.pHomeOpen == null) return null;
      if (cfg.isThreeWay) {
        return predictMulticlassMarketOffsetProbs(openModel, r.openEnFeatures, [
          r.pHomeOpen,
          r.pDrawOpen,
          r.pAwayOpen,
        ]);
      }
      const pH = predictBinaryMarketOffsetProb(
        openModel,
        r.openEnFeatures,
        r.pHomeOpen,
      );
      return [pH, 0, 1 - pH];
    };

    const buildMlBet = (r, side, probs, driftMap) => {
      if (!r.hasPairedMl || !r.mlOpenVec || !r.mlCloseVec) return null;
      if (!r.isThreeWay && r.isTie) return null;
      const sideIndex = r.isThreeWay
        ? side === 'HOME'
          ? 0
          : side === 'DRAW'
            ? 1
            : 2
        : side === 'HOME'
          ? 0
          : 1;
      const clv = computeBetClv({
        openOddsVec: r.mlOpenVec,
        closeOddsVec: r.mlCloseVec,
        sideIndex,
      });
      if (!clv) return null;
      const won =
        side === 'HOME' ? r.homeWon : side === 'AWAY' ? r.awayWon : r.isDraw;
      const calProb = probs
        ? side === 'HOME'
          ? probs[0]
          : side === 'DRAW'
            ? probs[1]
            : probs[2]
        : clv.pVigFreeOpen;
      const stratum =
        r.isThreeWay && side === 'DRAW'
          ? `${lg}:ML:DRAW`
          : `${lg}:ML:${clv.pVigFreeOpen >= 0.5 ? 'FAV' : 'DOG'}`;
      return {
        won,
        push: false,
        calibratedProb: calProb,
        stratumBaselineClvProb: driftMap.get(stratum) ?? 0,
        ...clv,
      };
    };

    const buildHcapBet = (r, side, driftMap) => {
      if (!r.hasPairedHandicap || (side !== 'HOME' && side !== 'AWAY')) {
        return null;
      }
      const clv = computeLineAdjustedClv({
        marketType:
          side === 'HOME'
            ? LINE_CLV_MARKET_TYPES.HANDICAP_HOME
            : LINE_CLV_MARKET_TYPES.HANDICAP_AWAY,
        openOdds: side === 'HOME' ? r.homeLineOddsOpen : r.awayLineOddsOpen,
        openOppOdds: side === 'HOME' ? r.awayLineOddsOpen : r.homeLineOddsOpen,
        closeOdds: side === 'HOME' ? r.homeLineOddsClose : r.awayLineOddsClose,
        closeOppOdds:
          side === 'HOME' ? r.awayLineOddsClose : r.homeLineOddsClose,
        openLine: r.homeLineOpen,
        closeLine: r.homeLineClose,
        sigma: sigmaObj.sigma,
      });
      if (!clv) return null;
      const marginPlusLine = r.homeScore - r.awayScore + r.homeLineOpen;
      const push = marginPlusLine === 0;
      const won = side === 'HOME' ? marginPlusLine > 0 : marginPlusLine < 0;
      const isFav =
        (side === 'HOME' && r.homeLineOpen < 0) ||
        (side === 'AWAY' && r.homeLineOpen > 0);
      const stratum = `${lg}:HCAP:${isFav ? 'FAV' : 'DOG'}`;
      return {
        won,
        push,
        calibratedProb: Math.min(0.95, clv.pVigFreeOpen + 0.025),
        stratumBaselineClvProb: driftMap.get(stratum) ?? 0,
        ...clv,
      };
    };

    const evalSpec = (rows, mlDrift, hcapDrift, spec, trials, seed) => {
      const bets = [];
      for (const r of rows) {
        const probs = predOpen(r);
        const side = spec.pickFn(r, probs);
        if (!side) continue;
        const bet =
          spec.market === 'HANDICAP'
            ? buildHcapBet(r, side, hcapDrift)
            : buildMlBet(r, side, probs, mlDrift);
        if (bet) bets.push(bet);
      }
      return gradeClvProtocol(bets, { trials, seed });
    };

    // Pre-specified candidate arms per league (max 6 candidates -> freeze top m <= 4)
    const specs = [];
    if (lg === 'EURO5') {
      specs.push(
        {
          id: 'G2_EURO5_ML_CORE_CONFIRM_HK',
          label: 'Euro-5 ML Open->Close: CORE+CONFIRM (ECHO=Draw) + Δλ_Hawkes',
          category: 'Euro5_ML_CLV',
          market: 'ML',
          pickFn: (r) =>
            r.coreConfirmEchoDraw ? hkAgree(r, r.corePick, 0.0) : null,
        },
        {
          id: 'G2_EURO5_ML_ALIGNED_HK_EV2',
          label:
            'Euro-5 ML Open->Close: TRIPLE/CORE+CONFIRM + Δλ_Hawkes + +EV_open>2%',
          category: 'Euro5_ML_CLV',
          market: 'ML',
          pickFn: (r, probs) => {
            const s = hkAgree(r, r.alignedPick, 0.05);
            if (!s || !probs || !r.mlOpenVec) return null;
            const pSide = s === 'HOME' ? probs[0] : probs[2];
            const oSide = s === 'HOME' ? r.mlOpenVec[0] : r.mlOpenVec[2];
            return pSide * oSide - 1 > 0.02 ? s : null;
          },
        },
        {
          id: 'G2_EURO5_ML_4LEG_HK',
          label:
            'Euro-5 ML Open->Close: 4-Leg High (|Combined|>2.0) + Δλ_Hawkes',
          category: 'Euro5_ML_CLV',
          market: 'ML',
          pickFn: (r) =>
            Math.abs(r.fourLegCombined) > 2.0
              ? hkAgree(r, r.fourLegPick, 0.1)
              : null,
        },
        {
          id: 'G2_EURO5_ML_HAWKES_ELO_EV2',
          label:
            'Euro-5 ML Open->Close: Dual-Hawkes + Elo Opening Edge (+EV>2%)',
          category: 'Euro5_ML_CLV',
          market: 'ML',
          pickFn: (r) => {
            if (
              r.hawkes.netHawkesDiff > 0.2 &&
              r.pEloHome > r.pHomeOpen + 0.02
            ) {
              return 'HOME';
            }
            if (
              r.hawkes.netHawkesDiff < -0.2 &&
              1 - r.pEloHome > r.pAwayOpen + 0.02
            ) {
              return 'AWAY';
            }
            return null;
          },
        },
        {
          id: 'G2_EURO5_ML_EN_EV3',
          label: 'Euro-5 ML Open->Close: Opening Softmax Elastic-Net (+EV>3%)',
          category: 'Euro5_ML_CLV',
          market: 'ML',
          pickFn: (r, probs) => {
            if (!probs || !r.mlOpenVec) return null;
            const evs = [
              ['HOME', probs[0] * r.mlOpenVec[0] - 1],
              ['DRAW', probs[1] * r.mlOpenVec[1] - 1],
              ['AWAY', probs[2] * r.mlOpenVec[2] - 1],
            ].sort((a, b) => b[1] - a[1]);
            return evs[0][1] > 0.03 ? evs[0][0] : null;
          },
        },
      );
    } else {
      specs.push(
        {
          id: `G2_${lg}_ML_ALIGNED_HK`,
          label: `${lg} ML Open->Close: TRIPLE/CORE+CONFIRM + Δλ_Hawkes (18d buf)`,
          category: `${lg}_ML_CLV`,
          market: 'ML',
          pickFn: (r) => hkAgree(r, r.alignedPick, 0.0),
        },
        {
          id: `G2_${lg}_ML_STRAIN_ELO`,
          label: `${lg} ML Open->Close: Hawkes Short-Rest Strain + Elo Opening Edge`,
          category: `${lg}_ML_CLV`,
          market: 'ML',
          pickFn: (r) => {
            const minS = lg === 'NRL' ? 0.3 : 0.25;
            if (
              r.hawkes.strainAdvantageHome >= minS &&
              r.pEloHome > (r.pHomeOpen ?? 0.5) + 0.01
            ) {
              return 'HOME';
            }
            if (
              r.hawkes.strainAdvantageHome <= -minS &&
              1 - r.pEloHome > (r.pAwayOpen ?? 0.5) + 0.01
            ) {
              return 'AWAY';
            }
            return null;
          },
        },
        {
          id: `G2_${lg}_ML_EN_EV2`,
          label: `${lg} ML Open->Close: Opening Market-Offset Elastic-Net (+EV>2%)`,
          category: `${lg}_ML_CLV`,
          market: 'ML',
          pickFn: (r, probs) => {
            if (!probs || !r.mlOpenVec) return null;
            const evH = probs[0] * r.mlOpenVec[0] - 1;
            const evA = probs[2] * r.mlOpenVec[1] - 1;
            if (evH > 0.02 && evH >= evA) return 'HOME';
            if (evA > 0.02 && evA > evH) return 'AWAY';
            return null;
          },
        },
        {
          id: `G2_${lg}_HCAP_ALIGNED_HK`,
          label: `${lg} Handicap Open->Close (Line-Adj): TRIPLE/CORE+CONFIRM + Δλ_Hawkes`,
          category: `${lg}_Handicap_CLV`,
          market: 'HANDICAP',
          pickFn: (r) => hkAgree(r, r.alignedPick, 0.0),
        },
        {
          id: `G2_${lg}_HCAP_STRAIN_ELO`,
          label: `${lg} Handicap Open->Close (Line-Adj): Short-Rest Strain + Elo Edge`,
          category: `${lg}_Handicap_CLV`,
          market: 'HANDICAP',
          pickFn: (r) => {
            const minS = lg === 'NRL' ? 0.3 : 0.25;
            if (
              r.hawkes.strainAdvantageHome >= minS &&
              r.pEloHome > (r.pHomeOpen ?? 0.5) + 0.01
            ) {
              return 'HOME';
            }
            if (
              r.hawkes.strainAdvantageHome <= -minS &&
              1 - r.pEloHome > (r.pAwayOpen ?? 0.5) + 0.01
            ) {
              return 'AWAY';
            }
            return null;
          },
        },
        {
          id: `G2_${lg}_HCAP_TRIPLE_DOGS`,
          label: `${lg} Handicap Open->Close (Line-Adj): ★ TRIPLE_AGREE Underdogs`,
          category: `${lg}_Handicap_CLV`,
          market: 'HANDICAP',
          pickFn: (r) => {
            if (!r.tripleAgree || r.homeLineOpen === null) return null;
            if (r.triplePick === 'HOME' && r.homeLineOpen > 0) return 'HOME';
            if (r.triplePick === 'AWAY' && r.homeLineOpen < 0) return 'AWAY';
            return null;
          },
        },
      );
    }

    const discCandidates = specs.map((sp, idx) => ({
      id: sp.id,
      label: sp.label,
      category: sp.category,
      market: sp.market,
      discovery: evalSpec(
        disc,
        discMlDrift,
        discHcapDrift,
        sp,
        discoveryTrials,
        23200 + idx * 19,
      ),
    }));

    const discQs = benjaminiHochbergFDR(
      discCandidates.map((c) => c.discovery.primaryPValue),
    );
    discCandidates.forEach((c, i) => {
      c.discovery.fdrQ = discQs[i];
    });

    const ranked = [...discCandidates].sort((a, b) => {
      const aOk =
        a.discovery.n >= 20 && a.discovery.meanExcessClvProbPct > 0 ? 1 : 0;
      const bOk =
        b.discovery.n >= 20 && b.discovery.meanExcessClvProbPct > 0 ? 1 : 0;
      if (bOk !== aOk) return bOk - aOk;
      if (a.discovery.primaryPValue !== b.discovery.primaryPValue) {
        return a.discovery.primaryPValue - b.discovery.primaryPValue;
      }
      return (
        b.discovery.meanExcessClvProbPct - a.discovery.meanExcessClvProbPct
      );
    });

    const specMap = new Map(specs.map((s) => [s.id, s]));
    const frozenM = Math.min(topM, ranked.length);
    const holdoutLeaderboard = ranked.slice(0, frozenM).map((item, idx) => {
      const sp = specMap.get(item.id);
      const holdout = evalSpec(
        hold,
        holdMlDrift,
        holdHcapDrift,
        sp,
        holdoutTrials,
        23800 + idx * 37,
      );
      const recent2526 =
        recent.length >= 20
          ? evalSpec(
              recent,
              recentMlDrift,
              recentHcapDrift,
              sp,
              1500,
              23850 + idx * 37,
            )
          : null;
      return {
        rankFromDiscovery: idx + 1,
        id: item.id,
        label: item.label,
        category: item.category,
        market: item.market,
        discovery: item.discovery,
        holdout,
        recent2526,
      };
    });

    const holdQs = benjaminiHochbergFDR(
      holdoutLeaderboard.map((h) => h.holdout.primaryPValue),
    );
    for (let i = 0; i < holdoutLeaderboard.length; i += 1) {
      const h = holdoutLeaderboard[i].holdout;
      h.fdrQ = holdQs[i];
      const posLine = h.meanExcessClvProbPct > 0 && h.meanClvProbPct > 0;
      const beatsVigOrRoi = h.meanClvFairEvPct > 0 || h.flatOpenRoiPct > 0;
      if (
        h.n >= 20 &&
        posLine &&
        beatsVigOrRoi &&
        h.fdrQ < 0.05 &&
        h.wilcoxonExcessProbP < 0.05
      ) {
        holdoutLeaderboard[i].verdict = 'VERIFIED_CORE';
      } else if (h.n >= 20 && posLine && h.primaryPValue < 0.05) {
        holdoutLeaderboard[i].verdict = 'EXPERIMENTAL_OPT_IN';
      } else {
        holdoutLeaderboard[i].verdict = 'QUARANTINED_NOISE';
      }
    }

    byLeague[lg] = {
      league: lg,
      label: cfg.label,
      discoveryLabel: cfg.discLabel,
      holdoutLabel: cfg.holdLabel,
      counts: {
        discovery: disc.length,
        holdout: hold.length,
        recent2526: recent.length,
      },
      sigmaMarginDiscovery: sigmaObj,
      openElasticNetCv: {
        selectedAlpha: openCv.selectedAlpha,
        selectedLambda: openCv.selectedLambda,
        pureMarketWonCv: openCv.pureMarketWonCv,
        survivingWeights: openCv.model.survivingWeights,
      },
      discoveryTotalArms: specs.length,
      preRegisteredM: frozenM,
      discoveryLeaderboard: ranked,
      holdoutLeaderboard,
    };
  }

  return {
    gapId: 'GAP_2_SELECTIVE_DIRECTIONAL_CLV',
    sigmaMargins,
    byLeague,
  };
}

/* ============================================================================
 * GAP 3 — GAME TOTALS (OVER / UNDER) & LINE-ADJUSTED TOTALS CLV BENCH
 *         (2015–2026 ACROSS NFL, EURO-5, AFL, NRL)
 * ============================================================================ */

function computeStratumTotalsDrift(rows, sigmaTot) {
  const sums = new Map();
  const counts = new Map();
  for (const r of rows) {
    if (!r.hasPairedTotalsClv) continue;
    for (const side of ['OVER', 'UNDER']) {
      const clv = computeLineAdjustedClv({
        marketType:
          side === 'OVER'
            ? LINE_CLV_MARKET_TYPES.TOTAL_OVER
            : LINE_CLV_MARKET_TYPES.TOTAL_UNDER,
        openOdds: side === 'OVER' ? r.overOpenOdds : r.underOpenOdds,
        openOppOdds: side === 'OVER' ? r.underOpenOdds : r.overOpenOdds,
        closeOdds: side === 'OVER' ? r.overCloseOdds : r.underCloseOdds,
        closeOppOdds: side === 'OVER' ? r.underCloseOdds : r.overCloseOdds,
        openLine: r.totalLineOpen,
        closeLine: r.totalLineClose,
        sigma: sigmaTot,
      });
      if (!clv) continue;
      const key = `${r.sport}:TOT:${side}`;
      sums.set(key, (sums.get(key) || 0) + clv.clvProb);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }
  const out = new Map();
  for (const [k, s] of sums.entries())
    out.set(k, s / Math.max(1, counts.get(k)));
  return out;
}

/**
 * Gap 3: Game Totals (`OVER / UNDER`) & Line-Adjusted Totals `CLV` Bench
 * across `NFL`, `Euro-5 Soccer`, `AFL`, and `NRL` (`pre-2022` Discovery ->
 * Freeze `m <= 4` per sport -> `2022–2026` Holdout + `2025–2026` Recent Split).
 */
export function runGap3TotalsBench({
  nflRows,
  soccerRows,
  aflBufferedRows,
  nrlBufferedRows,
  discoveryTrials = 1500,
  holdoutTrials = 5000,
  topM = 4,
}) {
  // Normalize all 4 sports into a uniform Totals row structure
  const buildNflTotals = () =>
    nflRows
      .filter(
        (r) => Number.isFinite(r.totalLine) && r.overDecOdds && r.underDecOdds,
      )
      .map((r) => ({
        sport: 'NFL',
        season: r.season,
        dayNum: r.dayNum,
        isHoldout: r.isHoldout,
        isRecent2526: r.isRecent2526,
        actualTotal: r.actualTotal,
        totalLineOpen: r.totalLine,
        totalLineClose: null,
        overOpenOdds: r.overDecOdds,
        underOpenOdds: r.underDecOdds,
        overCloseOdds: null,
        underCloseOdds: null,
        pOverMkt: r.pOverMkt,
        pUnderMkt: r.pUnderMkt,
        hasPairedTotalsClv: false,
        isIndoor: r.isIndoor,
        isHighWind: r.isHighWind,
        isFreezing: r.isFreezing,
        isSevereSuppressor: r.isSevereSuppressor,
        totalOphisEnergy: r.totalOphisEnergy,
        gameSeerTotalActivity: r.gameSeerTotalActivity,
        isoLinearTotalActivity: r.isoLinearTotalActivity,
        combinedScoringPace: r.pace.combinedScoringPace,
        attackVsDefensePace: r.pace.attackVsDefensePace,
        features: r.totalsFeatures,
      }));

  const buildSoccerTotals = () =>
    soccerRows
      .filter((r) => r.totals && Number.isFinite(r.totals.totalLineOpen))
      .map((r) => ({
        sport: 'EURO5',
        season: r.season,
        dayNum: r.dayNum,
        isHoldout: r.isHoldout,
        isRecent2526: r.isRecent2526,
        actualTotal: r.actualTotal,
        totalLineOpen: r.totals.totalLineOpen,
        totalLineClose: r.totals.totalLineClose,
        overOpenOdds: r.totals.overOpenOdds,
        underOpenOdds: r.totals.underOpenOdds,
        overCloseOdds: r.totals.overCloseOdds,
        underCloseOdds: r.totals.underCloseOdds,
        pOverMkt: r.totals.pOverMkt,
        pUnderMkt: r.totals.pUnderMkt,
        hasPairedTotalsClv: Boolean(r.totals.hasPairedTotalsClv),
        isIndoor: false,
        isHighWind: false,
        isFreezing: false,
        isSevereSuppressor: false,
        totalOphisEnergy: r.totalOphisEnergy,
        gameSeerTotalActivity: r.gameSeerTotalActivity,
        isoLinearTotalActivity: r.isoLinearTotalActivity,
        combinedScoringPace: r.pace.combinedScoringPace,
        attackVsDefensePace: r.pace.attackVsDefensePace,
        features: r.totalsFeatures,
      }));

  const buildAusTotals = (rows, sport) =>
    rows
      .filter((r) => r.hasPairedTotals)
      .map((r) => ({
        sport,
        season: r.season,
        dayNum: r.dayNum,
        isHoldout: r.isHoldout,
        isRecent2526: r.isRecent2526,
        actualTotal: r.actualTotal,
        totalLineOpen: r.totalLineOpen,
        totalLineClose: r.totalLineClose,
        overOpenOdds: r.totalOverOpen,
        underOpenOdds: r.totalUnderOpen,
        overCloseOdds: r.totalOverClose,
        underCloseOdds: r.totalUnderClose,
        pOverMkt: r.pOverOpen,
        pUnderMkt: r.pUnderOpen,
        hasPairedTotalsClv: true,
        isIndoor: Boolean(r.isIndoor),
        isHighWind: false,
        isFreezing: false,
        isSevereSuppressor: false,
        totalOphisEnergy: r.totalOphisEnergy,
        gameSeerTotalActivity: r.gameSeerTotalActivity,
        isoLinearTotalActivity: r.isoLinearTotalActivity,
        combinedScoringPace: r.pace.combinedScoringPace,
        attackVsDefensePace: r.pace.attackVsDefensePace,
        features: r.totalsFeatures,
      }));

  const sportConfigs = [
    {
      sport: 'NFL',
      discLabel: 'NFL Totals 2015–2021',
      holdLabel: 'NFL Totals 2022–2026',
      rows: buildNflTotals(),
      fallbackSigma: 13.5,
      featureNames: [
        'ophisTotalEnergy',
        'gsTotalActivity',
        'isoTotalActivity',
        'combinedScoringPace',
        'attackVsDefPace',
        'isIndoorDome',
        'nflHighWind15',
        'nflFreezing35',
        'nflSevereWindCold',
      ],
    },
    {
      sport: 'EURO5',
      discLabel: 'Euro-5 O/U 2.5 (2018–2021)',
      holdLabel: 'Euro-5 O/U 2.5 (2022–2026)',
      rows: buildSoccerTotals(),
      fallbackSigma: 1.65,
      featureNames: [
        'ophisTotalEnergy',
        'gsTotalActivity',
        'isoTotalActivity',
        'combinedScoringPace',
        'attackVsDefPace',
        'absEloLogitGap',
        'thirdDrawActive',
      ],
    },
    {
      sport: 'AFL',
      discLabel: 'AFL Totals 2016–2021 (18d buf)',
      holdLabel: 'AFL Totals 2022–2023 (18d buf)',
      rows: buildAusTotals(aflBufferedRows, 'AFL'),
      fallbackSigma: 26.5,
      featureNames: [
        'ophisTotalEnergy',
        'gsTotalActivity',
        'isoTotalActivity',
        'combinedScoringPace',
        'attackVsDefPace',
        'isIndoorDome',
      ],
    },
    {
      sport: 'NRL',
      discLabel: 'NRL Totals 2015–2021 (18d buf)',
      holdLabel: 'NRL Totals 2022–2026 (18d buf)',
      rows: buildAusTotals(nrlBufferedRows, 'NRL'),
      fallbackSigma: 12.5,
      featureNames: [
        'ophisTotalEnergy',
        'gsTotalActivity',
        'isoTotalActivity',
        'combinedScoringPace',
        'attackVsDefPace',
        'isIndoorDome',
      ],
    },
  ];

  const bySport = {};
  const sigmaTotals = {};

  for (const cfg of sportConfigs) {
    const disc = cfg.rows.filter((r) => !r.isHoldout);
    const hold = cfg.rows.filter((r) => r.isHoldout);
    const recent = cfg.rows.filter((r) => r.isRecent2526);

    // Fit σ_tot STRICTLY on pre-2022 Discovery `(actualTotal - totalLineOpen)` residuals
    const discRes = disc.map((r) => r.actualTotal - r.totalLineOpen);
    const sigmaObj = estimateDiscoveryDispersion(discRes, cfg.fallbackSigma);
    sigmaTotals[cfg.sport] = sigmaObj;

    // Fit Discovery quantiles strictly on pre-2022 Discovery (zero lookahead!)
    const fPace = Float64Array.from(disc.map((r) => r.combinedScoringPace));
    const fEnergy = Float64Array.from(disc.map((r) => r.totalOphisEnergy));
    const paceQ70 = computeSliceQuantile(
      fPace,
      0,
      Math.max(0, fPace.length - 1),
      0.7,
    );
    const paceQ30 = computeSliceQuantile(
      fPace,
      0,
      Math.max(0, fPace.length - 1),
      0.3,
    );
    const energyQ65 = computeSliceQuantile(
      fEnergy,
      0,
      Math.max(0, fEnergy.length - 1),
      0.65,
    );

    // Train Market-Offset L1/L2 Elastic-Net Total Energy & Pace Predictor strictly in Discovery
    const trainRows = disc.filter((r) => r.actualTotal !== r.totalLineOpen);
    const totCv = selectMarketOffsetElasticNetCV({
      mode: 'BINARY',
      X: trainRows.map((r) => r.features),
      y: trainRows.map((r) => (r.actualTotal > r.totalLineOpen ? 1 : 0)),
      pMkt: trainRows.map((r) => r.pOverMkt),
      dayNums: trainRows.map((r) => r.dayNum),
      featureNames: cfg.featureNames,
      embargoDays: 45,
      penalizeIntercept: true,
    });
    const masterModel = totCv.model;
    const sparseModel = totCv.diagnosticSparseModel;

    const discDrift = computeStratumTotalsDrift(disc, sigmaObj.sigma);
    const holdDrift = computeStratumTotalsDrift(hold, sigmaObj.sigma);
    const recentDrift = computeStratumTotalsDrift(recent, sigmaObj.sigma);

    const evalTotSpec = (rows, driftMap, pickFn, trials, seed) => {
      const bets = [];
      for (const r of rows) {
        const pOverMaster = predictBinaryMarketOffsetProb(
          masterModel,
          r.features,
          r.pOverMkt,
        );
        const pOverSparse = predictBinaryMarketOffsetProb(
          sparseModel,
          r.features,
          r.pOverMkt,
        );
        const pick = pickFn(r, pOverMaster, pOverSparse);
        if (!pick) continue;
        const side = pick.side;
        const decOdds = side === 'OVER' ? r.overOpenOdds : r.underOpenOdds;
        const settled = settleTotalBet({
          actualTotal: r.actualTotal,
          totalLine: r.totalLineOpen,
          pickSide: side,
          decimalOdds: decOdds,
        });
        if (!settled) continue;

        let clv = null;
        if (r.hasPairedTotalsClv) {
          clv = computeLineAdjustedClv({
            marketType:
              side === 'OVER'
                ? LINE_CLV_MARKET_TYPES.TOTAL_OVER
                : LINE_CLV_MARKET_TYPES.TOTAL_UNDER,
            openOdds: side === 'OVER' ? r.overOpenOdds : r.underOpenOdds,
            openOppOdds: side === 'OVER' ? r.underOpenOdds : r.overOpenOdds,
            closeOdds: side === 'OVER' ? r.overCloseOdds : r.underCloseOdds,
            closeOppOdds: side === 'OVER' ? r.underCloseOdds : r.overCloseOdds,
            openLine: r.totalLineOpen,
            closeLine: r.totalLineClose,
            sigma: sigmaObj.sigma,
          });
        }

        bets.push({
          ...settled,
          baselineProb: side === 'OVER' ? r.pOverMkt : r.pUnderMkt,
          calibratedProb:
            pick.calProb ?? (side === 'OVER' ? pOverMaster : 1 - pOverMaster),
          clvProb: clv?.clvProb ?? null,
          clvFairEv: clv?.clvFairEv ?? null,
          beatCloseStrict: clv?.beatCloseStrict ?? false,
          moved: clv?.moved ?? false,
          stratumBaselineClvProb: driftMap.get(`${cfg.sport}:TOT:${side}`) ?? 0,
        });
      }
      return gradeTotalsProtocol(bets, { trials, seed });
    };

    const specs = [
      {
        id: `G3_${cfg.sport}_EN_TOTALS_EV15`,
        label: `${cfg.sport} Totals: Market-Offset Elastic-Net Energy+Pace (+EV > +1.5%)`,
        category: 'Totals_ElasticNet',
        pickFn: (r, _pM, pS) => {
          const evO = pS * r.overOpenOdds - 1;
          const evU = (1 - pS) * r.underOpenOdds - 1;
          if (evO > 0.015 && evO >= evU) return { side: 'OVER', calProb: pS };
          if (evU > 0.015 && evU > evO)
            return { side: 'UNDER', calProb: 1 - pS };
          return null;
        },
      },
      {
        id: `G3_${cfg.sport}_HIGH_PACE_ENERGY_OVER`,
        label: `${cfg.sport} Totals: High Hawkes Pace (>=q70) + High Ophis Energy (>=q65) -> OVER`,
        category: 'Totals_EnergyPace',
        pickFn: (r, _pM, pS) =>
          r.combinedScoringPace >= paceQ70 && r.totalOphisEnergy >= energyQ65
            ? { side: 'OVER', calProb: Math.max(pS, r.pOverMkt + 0.015) }
            : null,
      },
      {
        id: `G3_${cfg.sport}_LOW_PACE_UNDER`,
        label: `${cfg.sport} Totals: Low Hawkes Scoring Pace (<=q30) -> UNDER`,
        category: 'Totals_Pace',
        pickFn: (r, _pM, pS) =>
          r.combinedScoringPace <= paceQ30
            ? { side: 'UNDER', calProb: Math.max(1 - pS, r.pUnderMkt + 0.015) }
            : null,
      },
    ];

    if (cfg.sport === 'NFL') {
      specs.push(
        {
          id: 'G3_NFL_WEATHER_SUPPRESSOR_UNDER',
          label:
            'NFL Totals: Outdoor Severe Weather Suppressor (Wind>=15 mph or Temp<=35°F) -> UNDER',
          category: 'Totals_Weather',
          pickFn: (r, _pM, pS) =>
            !r.isIndoor && (r.isHighWind || r.isFreezing)
              ? {
                  side: 'UNDER',
                  calProb: Math.max(1 - pS, r.pUnderMkt + 0.025),
                }
              : null,
        },
        {
          id: 'G3_NFL_DOME_HIGH_PACE_OVER',
          label:
            'NFL Totals: Indoor Dome/Closed + High Hawkes Pace (>=q70) -> OVER',
          category: 'Totals_DomePace',
          pickFn: (r, _pM, pS) =>
            r.isIndoor && r.combinedScoringPace >= paceQ70
              ? { side: 'OVER', calProb: Math.max(pS, r.pOverMkt + 0.02) }
              : null,
        },
      );
    } else if (cfg.sport === 'AFL') {
      specs.push({
        id: 'G3_AFL_INDOOR_PACE_OVER',
        label: 'AFL Totals: Marvel Indoor Roof + Positive Scoring Pace -> OVER',
        category: 'Totals_DomePace',
        pickFn: (r, _pM, pS) =>
          r.isIndoor && r.combinedScoringPace > 0
            ? { side: 'OVER', calProb: Math.max(pS, r.pOverMkt + 0.02) }
            : null,
      });
    } else {
      specs.push({
        id: `G3_${cfg.sport}_HIGH_PACE_ONLY_OVER`,
        label: `${cfg.sport} Totals: High Hawkes Scoring Pace (>=q70) -> OVER`,
        category: 'Totals_Pace',
        pickFn: (r, _pM, pS) =>
          r.combinedScoringPace >= paceQ70
            ? { side: 'OVER', calProb: Math.max(pS, r.pOverMkt + 0.015) }
            : null,
      });
    }

    const discCandidates = specs.map((sp, idx) => ({
      id: sp.id,
      label: sp.label,
      category: sp.category,
      discovery: evalTotSpec(
        disc,
        discDrift,
        sp.pickFn,
        discoveryTrials,
        23300 + idx * 17,
      ),
    }));

    // Primary ranking metric: Totals CLV p-value if paired CLV exists, else binary Exact p
    const getPrimaryP = (m) =>
      m.clv && m.clv.nClv >= 20
        ? Math.min(m.exactVigFreeP, m.clv.primaryClvP)
        : m.exactVigFreeP;
    const isPos = (m) =>
      m.edgePct > 0 || (m.clv && m.clv.meanExcessClvProbPct > 0);

    const discQs = benjaminiHochbergFDR(
      discCandidates.map((c) => getPrimaryP(c.discovery)),
    );
    discCandidates.forEach((c, i) => {
      c.discovery.fdrQ = discQs[i];
    });

    const ranked = [...discCandidates].sort((a, b) => {
      const aOk = a.discovery.nDecided >= 20 && isPos(a.discovery) ? 1 : 0;
      const bOk = b.discovery.nDecided >= 20 && isPos(b.discovery) ? 1 : 0;
      if (bOk !== aOk) return bOk - aOk;
      return getPrimaryP(a.discovery) - getPrimaryP(b.discovery);
    });

    const specMap = new Map(specs.map((s) => [s.id, s]));
    const frozenM = Math.min(topM, ranked.length);
    const holdoutLeaderboard = ranked.slice(0, frozenM).map((item, idx) => {
      const sp = specMap.get(item.id);
      const holdout = evalTotSpec(
        hold,
        holdDrift,
        sp.pickFn,
        holdoutTrials,
        23700 + idx * 31,
      );
      const recent2526 =
        recent.length >= 20
          ? evalTotSpec(recent, recentDrift, sp.pickFn, 1500, 23750 + idx * 31)
          : null;
      return {
        rankFromDiscovery: idx + 1,
        id: item.id,
        label: item.label,
        category: item.category,
        discovery: item.discovery,
        holdout,
        recent2526,
      };
    });

    // Separate binary Exact-p FDR AND Totals-CLV FDR so neither hides the other!
    const binHoldQs = benjaminiHochbergFDR(
      holdoutLeaderboard.map((h) => h.holdout.exactVigFreeP),
    );
    const clvHoldQs = benjaminiHochbergFDR(
      holdoutLeaderboard.map((h) => h.holdout.clv?.primaryClvP ?? 1.0),
    );

    for (let i = 0; i < holdoutLeaderboard.length; i += 1) {
      const h = holdoutLeaderboard[i].holdout;
      h.binaryFdrQ = binHoldQs[i];
      h.clvFdrQ = clvHoldQs[i];
      h.fdrQ = Math.min(binHoldQs[i], clvHoldQs[i]);

      const binVerified =
        h.nDecided >= 20 && h.edgePct > 0 && h.binaryFdrQ < 0.05;
      const clvVerified =
        h.clv &&
        h.clv.nClv >= 20 &&
        h.clv.meanClvProbPct > 0 &&
        h.clv.meanExcessClvProbPct > 0 &&
        (h.clv.meanClvFairEvPct > 0 || h.flatRoiPct > 0) &&
        h.clvFdrQ < 0.05 &&
        h.clv.wilcoxonExcessP < 0.05;

      const binExp =
        h.nDecided >= 20 && h.edgePct > 0 && h.exactVigFreeP < 0.05;
      const clvExp =
        h.clv &&
        h.clv.nClv >= 20 &&
        h.clv.meanClvProbPct > 0 &&
        h.clv.meanExcessClvProbPct > 0 &&
        h.clv.primaryClvP < 0.05;

      if (binVerified || clvVerified) {
        holdoutLeaderboard[i].verdict = 'VERIFIED_CORE';
      } else if (binExp || clvExp) {
        holdoutLeaderboard[i].verdict = 'EXPERIMENTAL_OPT_IN';
      } else {
        holdoutLeaderboard[i].verdict = 'QUARANTINED_NOISE';
      }
    }

    bySport[cfg.sport] = {
      sport: cfg.sport,
      discoveryLabel: cfg.discLabel,
      holdoutLabel: cfg.holdLabel,
      counts: {
        discovery: disc.length,
        holdout: hold.length,
        recent2526: recent.length,
        holdoutPushesTotal: hold.filter(
          (r) => r.actualTotal === r.totalLineOpen,
        ).length,
      },
      sigmaTotDiscovery: sigmaObj,
      totalsElasticNetCv: {
        selectedAlpha: totCv.selectedAlpha,
        selectedLambda: totCv.selectedLambda,
        pureMarketWonCv: totCv.pureMarketWonCv,
        cvMarketLogLoss: totCv.cvMarketLogLoss,
        cvBestLogLoss: totCv.cvBestLogLoss,
        cvBestBss: totCv.cvBestBss,
        survivingWeights: masterModel.survivingWeights,
        diagnosticSparseWeights: sparseModel.survivingWeights,
      },
      discoveryTotalArms: specs.length,
      preRegisteredM: frozenM,
      discoveryLeaderboard: ranked,
      holdoutLeaderboard,
    };
  }

  return {
    gapId: 'GAP_3_GAME_TOTALS_AND_CLV',
    sigmaTotals,
    bySport,
  };
}

/* ============================================================================
 * GAP 4 — LOCAL-FAULT 500 KM SEISMIC SYNTHESIS, CSEP REFERENCE-INTENSITY
 *         MOLCHAN DIAGRAM & GFZ Kp >= 6.0 (NOAA G2+) UTILITY GIC BENCH
 * ============================================================================ */

export function runGap4SeismicMolchanAndG2({
  usgsM50Corpus,
  gfzCorpus,
  discoveryTrials = 1500,
  holdoutTrials = 5000,
  nullSamplesPerEpicenter = 36,
  topM = 4,
}) {
  const events = usgsM50Corpus.events;
  const grid = new SeismicSpatialGridIndex(events, { cellDeg: 5 });
  const m60Events = events.filter((e) => e.mag >= 6.0);
  const m65Events = events.filter((e) => e.mag >= 6.5);
  const m7Events = events.filter((e) => e.mag >= 7.0);
  const masks = buildLocalFaultResonanceMasks(2559, 1);

  // Memoize ±3.0d Eclipse/Syzygy tidal window
  const tidalCache = new Map();
  const isInTidal3d = (dayNum) => {
    if (tidalCache.has(dayNum)) return tidalCache.get(dayNum);
    const w = evaluateV12LunarAndEclipseWindow(
      dayNum * MILLIS_PER_DAY + 12 * 3600 * 1000,
      { lunarToleranceDays: 3.0, eclipseToleranceDays: 3.0 },
    );
    const flag = Boolean(w.inEclipseWindow || w.inSyzygyWindow);
    tidalCache.set(dayNum, flag);
    return flag;
  };

  const discM7 = m7Events.filter((e) => e.year >= 1973 && e.year <= 2004);
  const holdM7 = m7Events.filter((e) => e.year >= 2005);

  const isIndependentMainshock = (ev) => {
    for (let k = 0; k < m65Events.length; k += 1) {
      const prev = m65Events[k];
      if (prev.timeDays >= ev.timeDays) break;
      if (ev.timeDays - prev.timeDays > 60) continue;
      if (haversineDistanceKm(ev.lat, ev.lon, prev.lat, prev.lon) <= 500) {
        return false;
      }
    }
    return true;
  };
  const declustHoldM7 = holdM7.filter(isIndependentMainshock);

  const buildSlice = (sliceEvents, seed) => {
    const rng = createSeededRng(seed);
    const n = sliceEvents.length;
    const allTimes = sliceEvents.map((e) => e.timeDays);
    const obsRecords = [];
    const nullRecords = [];

    for (let i = 0; i < n; i += 1) {
      const ev = sliceEvents[i];
      const st = grid.queryCausalState({
        lat: ev.lat,
        lon: ev.lon,
        timeDays: ev.timeDays,
        radiusKm: 500,
        minEvents: 40,
      });
      if (!st.sufficient) continue;

      const lf = queryLocalFaultResonance({
        lat: ev.lat,
        lon: ev.lon,
        timeDays: ev.timeDays,
        priorM60Events: m60Events,
        radiusKm: 500,
        maxDays: 2559,
        masks,
      });
      const obs = {
        ...st,
        tidal3d: isInTidal3d(ev.dayNum),
        localFault: lf,
        dayNum: ev.dayNum,
        year: ev.year,
      };

      const nullRow = [];
      let attempts = 0;
      while (
        nullRow.length < nullSamplesPerEpicenter &&
        attempts < nullSamplesPerEpicenter * 4
      ) {
        attempts += 1;
        const j = Math.floor(rng() * n);
        const simTime = allTimes[j];
        if (Math.abs(simTime - ev.timeDays) < 1.0) continue;
        const nSt = grid.queryCausalState({
          lat: ev.lat,
          lon: ev.lon,
          timeDays: simTime,
          radiusKm: 500,
          minEvents: 40,
        });
        if (!nSt.sufficient) continue;
        const nLf = queryLocalFaultResonance({
          lat: ev.lat,
          lon: ev.lon,
          timeDays: simTime,
          priorM60Events: m60Events,
          radiusKm: 500,
          maxDays: 2559,
          masks,
        });
        nullRow.push({
          ...nSt,
          tidal3d: isInTidal3d(Math.floor(simTime)),
          localFault: nLf,
        });
      }

      if (nullRow.length >= 10) {
        obsRecords.push(obs);
        nullRecords.push(nullRow);
      }
    }
    return { obsRecords, nullRecords };
  };

  const discData = buildSlice(discM7, 23401);
  const holdData = buildSlice(holdM7, 23402);
  const declustHoldData = buildSlice(declustHoldM7, 23403);

  // Freeze ETAS thresholds strictly from Discovery space-time null distribution
  const discNullEtas = [];
  const discNullBurst = [];
  for (const row of discData.nullRecords) {
    for (const r of row) {
      discNullEtas.push(r.etasLog);
      discNullBurst.push(r.etasBurstRatio);
    }
  }
  const fEtas = Float64Array.from(discNullEtas);
  const fBurst = Float64Array.from(discNullBurst);
  const frozenThresholds = {
    etasQ65: computeSliceQuantile(fEtas, 0, fEtas.length - 1, 0.65),
    etasQ75: computeSliceQuantile(fEtas, 0, fEtas.length - 1, 0.75),
    burstQ65: computeSliceQuantile(fBurst, 0, fBurst.length - 1, 0.65),
    burstQ75: computeSliceQuantile(fBurst, 0, fBurst.length - 1, 0.75),
  };

  // --- PART 4A: LOCAL-FAULT 500 KM TEMPORAL RESONANCE × VERIFIED_CORE ---
  const evalSeisPred = (sliceData, pred, trials, seed) => {
    const n = sliceData.obsRecords.length;
    const obsFlags = new Uint8Array(n);
    const nullMatrix = new Array(n);
    for (let i = 0; i < n; i += 1) {
      obsFlags[i] = pred(sliceData.obsRecords[i]) ? 1 : 0;
      const nr = sliceData.nullRecords[i];
      const rf = new Uint8Array(nr.length);
      for (let k = 0; k < nr.length; k += 1) rf[k] = pred(nr[k]) ? 1 : 0;
      nullMatrix[i] = rf;
    }
    return evaluateSpaceTimePermutationNull({
      obsFlags,
      nullMatrix,
      trials,
      seed,
    });
  };

  /**
   * Conditional Marginal Sharpening Test: strictly within observations & matched
   * space-time nulls where `parentPred` ALREADY fires, test whether adding the
   * Local-Fault 500km `overlayPred` significantly enriches M>=7.0 ruptures
   * (eliminating piggyback false-positives from Stage 2.2 VERIFIED_CORE).
   */
  const evalSeisMarginal = (
    sliceData,
    parentPred,
    overlayPred,
    trials,
    seed,
  ) => {
    if (!parentPred) return null;
    const obsFlags = [];
    const nullMatrix = [];
    for (let i = 0; i < sliceData.obsRecords.length; i += 1) {
      const obs = sliceData.obsRecords[i];
      if (!parentPred(obs)) continue;
      const nr = sliceData.nullRecords[i];
      const condNull = [];
      for (let k = 0; k < nr.length; k += 1) {
        if (parentPred(nr[k])) condNull.push(overlayPred(nr[k]) ? 1 : 0);
      }
      if (condNull.length === 0) continue;
      obsFlags.push(overlayPred(obs) ? 1 : 0);
      nullMatrix.push(Uint8Array.from(condNull));
    }
    if (obsFlags.length === 0) {
      return {
        n: 0,
        observedHits: 0,
        observedRate: 0,
        nullMeanRate: 0,
        enrichmentRatio: 1,
        pValue: 1,
      };
    }
    return evaluateSpaceTimePermutationNull({
      obsFlags: Uint8Array.from(obsFlags),
      nullMatrix,
      trials,
      seed,
    });
  };

  const parentHighEtas = (r) => r.etasLog >= frozenThresholds.etasQ75;
  const parentBDropEtas = (r) =>
    r.isBValueDrop && r.etasLog >= frozenThresholds.etasQ65;
  const parentLaicCore = (r) =>
    r.isBValueDrop && r.etasLog >= frozenThresholds.etasQ65 && r.tidal3d;

  const localFaultSpecs = [
    {
      id: 'G4_LF_TIER7_ONLY',
      label: 'Local-Fault 500km Prior M>=6.0: Ophis Tier VII (8D/9D/10D, ±1d)',
      category: 'LocalFault_Only',
      parentPred: null,
      overlayPred: (r) => r.localFault.tier7Hit,
      pred: (r) => r.localFault.tier7Hit,
    },
    {
      id: 'G4_LF_HYDROGEN_ONLY',
      label:
        'Local-Fault 500km Prior M>=6.0: 105° Hydrogen (105k/106.53d, ±1d)',
      category: 'LocalFault_Only',
      parentPred: null,
      overlayPred: (r) => r.localFault.hydrogenHit,
      pred: (r) => r.localFault.hydrogenHit,
    },
    {
      id: 'G4_LF_DIURNAL46_ONLY',
      label: 'Local-Fault 500km Prior M>=6.0: 46 Diurnal Solar-Rotation (±1d)',
      category: 'LocalFault_Only',
      parentPred: null,
      overlayPred: (r) => r.localFault.diurnal46Hit,
      pred: (r) => r.localFault.diurnal46Hit,
    },
    {
      id: 'G4_LF_ETAS_PLUS_TIER7',
      label: 'Local-Fault Synthesis: High ETAS (>=q75) + Local 500km Tier VII',
      category: 'LocalFault_ETAS',
      parentPred: parentHighEtas,
      overlayPred: (r) => r.localFault.tier7Hit,
      pred: (r) => parentHighEtas(r) && r.localFault.tier7Hit,
    },
    {
      id: 'G4_LF_ETAS_PLUS_HYDROGEN',
      label:
        'Local-Fault Synthesis: High ETAS (>=q75) + Local 500km 105° Hydrogen',
      category: 'LocalFault_ETAS',
      parentPred: parentHighEtas,
      overlayPred: (r) => r.localFault.hydrogenHit,
      pred: (r) => parentHighEtas(r) && r.localFault.hydrogenHit,
    },
    {
      id: 'G4_LF_ETAS_PLUS_DIURNAL46',
      label:
        'Local-Fault Synthesis: High ETAS (>=q75) + Local 500km 46 Diurnal',
      category: 'LocalFault_ETAS',
      parentPred: parentHighEtas,
      overlayPred: (r) => r.localFault.diurnal46Hit,
      pred: (r) => parentHighEtas(r) && r.localFault.diurnal46Hit,
    },
    {
      id: 'G4_LF_BDROP_ETAS_PLUS_ANY_LF',
      label:
        'Local-Fault Synthesis: b-Drop + High ETAS (>=q65) + Local 500km (TierVII/105°/46D)',
      category: 'LocalFault_Core',
      parentPred: parentBDropEtas,
      overlayPred: (r) => r.localFault.anyResonance,
      pred: (r) => parentBDropEtas(r) && r.localFault.anyResonance,
    },
    {
      id: 'G4_LF_LAIC_CORE_PLUS_ANY_LF',
      label:
        'Local-Fault Synthesis: A-Seq LAIC Core (b-Drop+ETAS+Syzygy±3d) + Local 500km Resonance',
      category: 'LocalFault_LAIC',
      parentPred: parentLaicCore,
      overlayPred: (r) => r.localFault.anyResonance,
      pred: (r) => parentLaicCore(r) && r.localFault.anyResonance,
    },
  ];

  // Also compute pure VERIFIED_CORE baselines (without Local-Fault) for exact sharpening delta!
  const verifiedCoreBaseline = {
    highEtasFull: evalSeisPred(holdData, parentHighEtas, holdoutTrials, 23490),
    bDropEtasFull: evalSeisPred(
      holdData,
      parentBDropEtas,
      holdoutTrials,
      23491,
    ),
    laicCoreFull: evalSeisPred(holdData, parentLaicCore, holdoutTrials, 23492),
    bDropEtasDeclust: evalSeisPred(
      declustHoldData,
      parentBDropEtas,
      holdoutTrials,
      23493,
    ),
  };

  const lfDisc = localFaultSpecs.map((sp, idx) => {
    const discovery = evalSeisPred(
      discData,
      sp.pred,
      discoveryTrials,
      23410 + idx * 17,
    );
    const discoveryMarginal = evalSeisMarginal(
      discData,
      sp.parentPred,
      sp.overlayPred,
      discoveryTrials,
      23440 + idx * 17,
    );
    return {
      id: sp.id,
      label: sp.label,
      category: sp.category,
      isCoupled: Boolean(sp.parentPred),
      discovery,
      discoveryMarginal,
    };
  });
  const lfDiscQs = benjaminiHochbergFDR(
    lfDisc.map((c) =>
      c.isCoupled && c.discoveryMarginal
        ? c.discoveryMarginal.pValue
        : c.discovery.pValue,
    ),
  );
  lfDisc.forEach((c, i) => {
    c.discovery.fdrQ = lfDiscQs[i];
  });

  // Rank Discovery strictly by genuine Local-Fault incremental sharpening (never VERIFIED_CORE piggybacking!)
  const lfRanked = [...lfDisc].sort((a, b) => {
    const aLift =
      a.isCoupled && a.discoveryMarginal
        ? a.discoveryMarginal.enrichmentRatio
        : a.discovery.enrichmentRatio;
    const bLift =
      b.isCoupled && b.discoveryMarginal
        ? b.discoveryMarginal.enrichmentRatio
        : b.discovery.enrichmentRatio;
    const aP =
      a.isCoupled && a.discoveryMarginal
        ? a.discoveryMarginal.pValue
        : a.discovery.pValue;
    const bP =
      b.isCoupled && b.discoveryMarginal
        ? b.discoveryMarginal.pValue
        : b.discovery.pValue;
    const aOk = aLift > 1.0 ? 1 : 0;
    const bOk = bLift > 1.0 ? 1 : 0;
    if (bOk !== aOk) return bOk - aOk;
    if (aP !== bP) return aP - bP;
    return bLift - aLift;
  });

  const lfSpecMap = new Map(localFaultSpecs.map((s) => [s.id, s]));
  const lfFrozenM = Math.min(topM, lfRanked.length);
  const lfHoldout = lfRanked.slice(0, lfFrozenM).map((item, idx) => {
    const sp = lfSpecMap.get(item.id);
    const holdout = evalSeisPred(
      holdData,
      sp.pred,
      holdoutTrials,
      23460 + idx * 29,
    );
    const holdoutMarginal = evalSeisMarginal(
      holdData,
      sp.parentPred,
      sp.overlayPred,
      holdoutTrials,
      23470 + idx * 29,
    );
    const declusteredHoldout = evalSeisPred(
      declustHoldData,
      sp.pred,
      holdoutTrials,
      23480 + idx * 29,
    );
    return {
      rankFromDiscovery: idx + 1,
      id: item.id,
      label: item.label,
      category: item.category,
      isCoupled: Boolean(sp.parentPred),
      discovery: item.discovery,
      discoveryMarginal: item.discoveryMarginal,
      holdout,
      holdoutMarginal,
      declusteredHoldout,
    };
  });
  const lfHoldQs = benjaminiHochbergFDR(lfHoldout.map((h) => h.holdout.pValue));
  const lfMargQs = benjaminiHochbergFDR(
    lfHoldout.map((h) =>
      h.isCoupled && h.holdoutMarginal
        ? h.holdoutMarginal.pValue
        : h.holdout.pValue,
    ),
  );
  for (let i = 0; i < lfHoldout.length; i += 1) {
    const row = lfHoldout[i];
    const h = row.holdout;
    h.fdrQ = lfHoldQs[i];
    const effLift =
      row.isCoupled && row.holdoutMarginal
        ? row.holdoutMarginal.enrichmentRatio
        : h.enrichmentRatio;
    const effP =
      row.isCoupled && row.holdoutMarginal
        ? row.holdoutMarginal.pValue
        : h.pValue;
    const effQ = lfMargQs[i];
    if (row.holdoutMarginal) {
      row.holdoutMarginal.fdrQ = effQ;
    }
    row.effectiveMarginalLift = effLift;
    row.effectiveMarginalP = effP;
    row.effectiveMarginalFdrQ = effQ;

    // Coupled arms MUST sharpen their VERIFIED_CORE parent (effLift > 1.0 && effQ < 0.05) to promote!
    if (
      h.enrichmentRatio > 1.0 &&
      h.fdrQ < 0.05 &&
      effLift > 1.0 &&
      effQ < 0.05
    ) {
      row.verdict = 'VERIFIED_CORE';
    } else if (
      h.enrichmentRatio > 1.0 &&
      h.pValue < 0.05 &&
      effLift > 1.0 &&
      effP < 0.05
    ) {
      row.verdict = 'EXPERIMENTAL_OPT_IN';
    } else {
      row.verdict = 'QUARANTINED_NOISE';
    }
  }

  // --- PART 4B: ZECHAR & JORDAN (2008) CSEP REFERENCE-INTENSITY MOLCHAN DIAGRAM ---
  // Fit continuous composite hazard weights STRICTLY on Discovery (1973–2004) obs vs null!
  const meanOf = (arr) =>
    arr.reduce((a, b) => a + b, 0) / Math.max(1, arr.length);
  const stdOf = (arr, mu) =>
    Math.sqrt(
      arr.reduce((a, b) => a + (b - mu) * (b - mu), 0) /
        Math.max(1, arr.length),
    ) || 1.0;

  const discNullFlat = discData.nullRecords.flat();
  const etasMu = meanOf(discNullFlat.map((r) => r.etasLog));
  const etasSd = stdOf(
    discNullFlat.map((r) => r.etasLog),
    etasMu,
  );
  const burstMu = meanOf(
    discNullFlat.map((r) => Math.log1p(Math.max(0, r.etasBurstRatio))),
  );
  const burstSd = stdOf(
    discNullFlat.map((r) => Math.log1p(Math.max(0, r.etasBurstRatio))),
    burstMu,
  );

  // Frozen Discovery Composite Seismic Hazard Score (zero Holdout tuning!)
  const seismicHazardScore = (st) => {
    const zEtas = (st.etasLog - etasMu) / etasSd;
    const zBurst =
      (Math.log1p(Math.max(0, st.etasBurstRatio)) - burstMu) / burstSd;
    const bStress = st.isBValueDrop
      ? 1.2 + Math.min(2.0, Math.max(0, -(st.zB ?? 0) - 1.0) * 0.5)
      : Math.max(0, -(st.zB ?? 0)) * 0.35;
    const tidalBoost =
      st.tidal3d && st.isBValueDrop ? 0.5 : st.tidal3d ? 0.05 : 0;
    return 0.55 * zEtas + 0.3 * zBurst + 0.45 * bStress + tidalBoost;
  };

  const holdStartDay = toUtcDayNumber('2005-01-01');
  const holdEndDay = toUtcDayNumber('2026-12-15');
  const panel = buildActiveCellTimeMolchanPanel({
    events,
    grid,
    frozenThresholds,
    scoreFn: seismicHazardScore,
    holdStartDay,
    holdEndDay,
    stepDays: 5,
    cellDeg: 5,
    radiusKm: 500,
    minEvents: 40,
  });

  const buildTargetMolchanInput = (sliceObs) => {
    const n = sliceObs.length;
    const scores = new Float64Array(n);
    const watch = new Uint8Array(n);
    const warning = new Uint8Array(n);
    const critical = new Uint8Array(n);
    for (let i = 0; i < n; i += 1) {
      const r = sliceObs[i];
      scores[i] = seismicHazardScore(r);
      const isW =
        r.etasLog >= frozenThresholds.etasQ75 ||
        r.etasBurstRatio >= frozenThresholds.burstQ75;
      const isWarn = r.isBValueDrop && r.etasLog >= frozenThresholds.etasQ65;
      const isCrit = isWarn && r.tidal3d;
      watch[i] = isW ? 1 : 0;
      warning[i] = isWarn ? 1 : 0;
      critical[i] = isCrit ? 1 : 0;
    }
    return {
      targetScores: scores,
      targetTierFlags: {
        WATCH: watch,
        WARNING: warning,
        CRITICAL_LAIC: critical,
      },
    };
  };

  const molchanFull = computeCsepMolchanDiagram({
    backgroundScores: panel.backgroundScores,
    backgroundRiWeights: panel.backgroundRiWeights,
    backgroundActiveWeights: panel.backgroundActiveWeights,
    backgroundTierFlags: panel.backgroundTierFlags,
    ...buildTargetMolchanInput(holdData.obsRecords),
    numCurvePoints: 40,
  });

  const molchanDeclustered = computeCsepMolchanDiagram({
    backgroundScores: panel.backgroundScores,
    backgroundRiWeights: panel.backgroundRiWeights,
    backgroundActiveWeights: panel.backgroundActiveWeights,
    backgroundTierFlags: panel.backgroundTierFlags,
    ...buildTargetMolchanInput(declustHoldData.obsRecords),
    numCurvePoints: 40,
  });

  // --- PART 4C: GFZ Kp >= 6.0 (Ap >= 48, NOAA G2+ UTILITY GIC) SPACE-WEATHER CHECK ---
  const g2 = buildG2SpaceWeatherSeries(gfzCorpus.days, { minGapDays: 4 });
  // Standardize Discovery components strictly inside [discMinIdx..discMaxIdx] for composite stack
  const standardizeDisc = (arr) => {
    let s = 0;
    const len = g2.discMaxIdx - g2.discMinIdx + 1;
    for (let i = g2.discMinIdx; i <= g2.discMaxIdx; i += 1) s += arr[i];
    const mu = s / Math.max(1, len);
    let sq = 0;
    for (let i = g2.discMinIdx; i <= g2.discMaxIdx; i += 1) {
      const d = arr[i] - mu;
      sq += d * d;
    }
    const sd = Math.sqrt(sq / Math.max(1, len)) || 1.0;
    const out = new Float64Array(arr.length);
    for (let i = 0; i < arr.length; i += 1) out[i] = (arr[i] - mu) / sd;
    return out;
  };
  const zHk = standardizeDisc(g2.hawkesSeries);
  const zBart = standardizeDisc(g2.bartelsSeries);
  const zHyd = standardizeDisc(g2.hydrogenSeries);

  const stackHkBart = new Float64Array(g2.totalDays);
  const stackBartHyd = new Float64Array(g2.totalDays);
  const stackAll3 = new Float64Array(g2.totalDays);
  for (let i = 0; i < g2.totalDays; i += 1) {
    stackHkBart[i] = 0.45 * zHk[i] + 0.55 * zBart[i];
    stackBartHyd[i] = 0.65 * zBart[i] + 0.35 * zHyd[i];
    stackAll3[i] = 0.4 * zHk[i] + 0.45 * zBart[i] + 0.15 * zHyd[i];
  }

  const makeG2Arm = ({
    id,
    label,
    category,
    series,
    quantile = 0.8,
    extraMask = null,
  }) => {
    const thr = computeSliceQuantile(
      series,
      g2.discMinIdx,
      g2.discMaxIdx,
      quantile,
    );
    return {
      id,
      label,
      category,
      thresholdDiscovery: Math.round(thr * 10000) / 10000,
      run: (isHold, trials, seed) =>
        evaluateBartelsJitterNull({
          onsetIndices: isHold ? g2.holdOnsetIndices : g2.discOnsetIndices,
          series,
          sliceMinIdx: isHold ? g2.holdMinIdx : g2.discMinIdx,
          sliceMaxIdx: isHold ? g2.holdMaxIdx : g2.discMaxIdx,
          mode: 'THRESHOLD',
          threshold: thr,
          extraMask,
          jitterDays: 27,
          trials,
          seed,
        }),
    };
  };

  const g2Specs = [
    makeG2Arm({
      id: 'G4_G2_HAWKES_Q80',
      label:
        'GFZ G2+ (Kp>=6/Ap>=48): Storm Self-Exciting Hawkes (14d/60d, Top 20%)',
      category: 'G2_Hawkes',
      series: g2.hawkesSeries,
      quantile: 0.8,
    }),
    makeG2Arm({
      id: 'G4_G2_BARTELS_27D_Q80',
      label:
        'GFZ G2+ (Kp>=6/Ap>=48): 27.2753d Bartels Coronal-Hole Recurrence (Top 20%)',
      category: 'G2_Bartels27',
      series: g2.bartelsSeries,
      quantile: 0.8,
    }),
    makeG2Arm({
      id: 'G4_G2_HYDROGEN_105_Q70',
      label:
        'GFZ G2+ (Kp>=6/Ap>=48): 105° Hydrogen Spacing (105k/106.53d, Top 30%)',
      category: 'G2_Hydrogen105',
      series: g2.hydrogenSeries,
      quantile: 0.7,
      extraMask: g2.hydrogenHitMask,
    }),
    makeG2Arm({
      id: 'G4_G2_STACK_HAWKES_BARTELS',
      label:
        'GFZ G2+ (Kp>=6/Ap>=48): Stacked Storm Hawkes + 27.2753d Bartels (Top 20%)',
      category: 'G2_Stacked',
      series: stackHkBart,
      quantile: 0.8,
    }),
    makeG2Arm({
      id: 'G4_G2_STACK_BARTELS_HYDROGEN',
      label:
        'GFZ G2+ (Kp>=6/Ap>=48): Stacked 27.2753d Bartels + 105° Hydrogen (Top 20%)',
      category: 'G2_Stacked',
      series: stackBartHyd,
      quantile: 0.8,
    }),
    makeG2Arm({
      id: 'G4_G2_STACK_ALL3',
      label:
        'GFZ G2+ (Kp>=6/Ap>=48): Stacked Hawkes + 27.2753d Bartels + 105° Hydrogen (Top 20%)',
      category: 'G2_Stacked',
      series: stackAll3,
      quantile: 0.8,
    }),
  ];

  const g2Disc = g2Specs.map((sp, idx) => ({
    id: sp.id,
    label: sp.label,
    category: sp.category,
    thresholdDiscovery: sp.thresholdDiscovery,
    discovery: sp.run(false, discoveryTrials, 23510 + idx * 17),
  }));
  const g2DiscQs = benjaminiHochbergFDR(g2Disc.map((c) => c.discovery.pValue));
  g2Disc.forEach((c, i) => {
    c.discovery.fdrQ = g2DiscQs[i];
  });
  const g2Ranked = [...g2Disc].sort((a, b) => {
    const aOk = a.discovery.enrichmentRatio > 1.0 ? 1 : 0;
    const bOk = b.discovery.enrichmentRatio > 1.0 ? 1 : 0;
    if (bOk !== aOk) return bOk - aOk;
    if (a.discovery.pValue !== b.discovery.pValue) {
      return a.discovery.pValue - b.discovery.pValue;
    }
    return b.discovery.enrichmentRatio - a.discovery.enrichmentRatio;
  });

  const g2SpecMap = new Map(g2Specs.map((s) => [s.id, s]));
  const g2FrozenM = Math.min(topM, g2Ranked.length);
  const g2Holdout = g2Ranked.slice(0, g2FrozenM).map((item, idx) => ({
    rankFromDiscovery: idx + 1,
    id: item.id,
    label: item.label,
    category: item.category,
    thresholdDiscovery: item.thresholdDiscovery,
    discovery: item.discovery,
    holdout: g2SpecMap.get(item.id).run(true, holdoutTrials, 23560 + idx * 31),
  }));
  const g2HoldQs = benjaminiHochbergFDR(g2Holdout.map((h) => h.holdout.pValue));
  for (let i = 0; i < g2Holdout.length; i += 1) {
    const h = g2Holdout[i].holdout;
    h.fdrQ = g2HoldQs[i];
    if (h.enrichmentRatio > 1.0 && h.fdrQ < 0.05) {
      g2Holdout[i].verdict = 'VERIFIED_CORE';
    } else if (h.enrichmentRatio > 1.0 && h.pValue < 0.05) {
      g2Holdout[i].verdict = 'EXPERIMENTAL_OPT_IN';
    } else {
      g2Holdout[i].verdict = 'QUARANTINED_NOISE';
    }
  }

  return {
    gapId: 'GAP_4_SEISMIC_MOLCHAN_AND_G2',
    frozenThresholds: {
      etasQ65: Math.round(frozenThresholds.etasQ65 * 1000) / 1000,
      etasQ75: Math.round(frozenThresholds.etasQ75 * 1000) / 1000,
      burstQ65: Math.round(frozenThresholds.burstQ65 * 1000) / 1000,
      burstQ75: Math.round(frozenThresholds.burstQ75 * 1000) / 1000,
    },
    localFaultSynthesis: {
      discoveryN: discData.obsRecords.length,
      holdoutFullN: holdData.obsRecords.length,
      holdoutDeclusteredN: declustHoldData.obsRecords.length,
      verifiedCoreBaseline,
      discoveryTotalArms: localFaultSpecs.length,
      preRegisteredM: lfFrozenM,
      discoveryLeaderboard: lfRanked,
      holdoutLeaderboard: lfHoldout,
    },
    csepMolchan: {
      panelSummary: {
        totalEarthCells: panel.totalEarthCells,
        activeEligibleCells: panel.activeEligibleCells,
        aseismicCellsExcluded: panel.aseismicCellsExcluded,
        sampleTimeSlices: panel.sampleTimeSlices,
        stepDays: panel.stepDays,
        totalActiveCellDays: panel.totalActiveCellDays,
      },
      fullM7: molchanFull,
      declusteredM7: molchanDeclustered,
    },
    spaceWeatherG2: {
      discOnsets: g2.discOnsetIndices.length,
      holdOnsets: g2.holdOnsetIndices.length,
      discoveryTotalArms: g2Specs.length,
      preRegisteredM: g2FrozenM,
      discoveryLeaderboard: g2Ranked,
      holdoutLeaderboard: g2Holdout,
    },
  };
}

/* ============================================================================
 * GAP 5 — BINARY & 3-WAY SOFTMAX MARKET-OFFSET L1/L2 ELASTIC-NET MASTER
 *         SYNTHESIZER (`m = 1` FROZEN MASTER EQUATION PER WEEKLY SPORT)
 * ============================================================================ */

export function runGap5MarketOffsetElasticNet(
  weeklySportsRows,
  { holdoutTrials = 5000, embargoDays = 45 } = {},
) {
  const sportSpecs = [
    {
      sport: 'NFL',
      mode: 'BINARY',
      rows: weeklySportsRows.nfl,
      featureNames: [
        'eloMktLogitGap',
        'ophisCoreNet',
        'gameSeerEchoNet',
        'isoLinearConfirmNet',
        'tripleAgreeDir',
        'alignedDir',
        'f8MsrfNet',
        'hawkesDeltaMom',
        'hawkesStrainAdv',
        'hawkesNetDiff',
        'circadian3TzTravel',
        'indoorOrHeritage',
      ],
    },
    {
      sport: 'AFL_AFLW',
      mode: 'BINARY',
      rows: weeklySportsRows.afl,
      featureNames: [
        'eloMktLogitGap',
        'ophisCoreNet',
        'gameSeerEchoNet',
        'isoLinearConfirmNet',
        'tripleAgreeDir',
        'alignedDir',
        'f8MsrfNet',
        'hawkesDeltaMom',
        'hawkesStrainAdv',
        'hawkesNetDiff',
        'post2000Venue',
        'optusBurswood',
      ],
    },
    {
      sport: 'EURO5',
      mode: 'MULTICLASS',
      rows: weeklySportsRows.soccer,
      featureNames: [
        'eloMktLogitGap',
        'ophisCoreNet',
        'gameSeerEchoNet',
        'isoLinearConfirmNet',
        'tripleAgreeDir',
        'alignedDir',
        'f8MsrfNet',
        'fourLegCombined',
        'thirdDrawActive',
        'hawkesDeltaMom',
        'hawkesStrainAdv',
        'hawkesNetDiff',
      ],
    },
    {
      sport: 'NRL',
      mode: 'BINARY',
      rows: weeklySportsRows.nrl,
      featureNames: [
        'eloMktLogitGap',
        'ophisCoreNet',
        'gameSeerEchoNet',
        'isoLinearConfirmNet',
        'tripleAgreeDir',
        'alignedDir',
        'f8MsrfNet',
        'hawkesDeltaMom',
        'hawkesStrainAdv',
        'hawkesNetDiff',
        'shortRestDiff',
        'post1900Marshland',
      ],
    },
  ];

  const bySport = {};

  for (let sIdx = 0; sIdx < sportSpecs.length; sIdx += 1) {
    const cfg = sportSpecs[sIdx];
    const discAll = cfg.rows.filter((r) => !r.isHoldout);
    const holdAll = cfg.rows.filter((r) => r.isHoldout);
    const recentAll = cfg.rows.filter((r) => r.isRecent2526);

    const discTrain =
      cfg.mode === 'MULTICLASS' ? discAll : discAll.filter((r) => !r.isTie);

    // 5-Fold Purged Expanding-Window Walk-Forward CV strictly inside Phase 1 Discovery
    const cvRes = selectMarketOffsetElasticNetCV({
      mode: cfg.mode,
      X: discTrain.map((r) => r.enFeatures),
      y:
        cfg.mode === 'MULTICLASS'
          ? discTrain.map((r) => r.yClass)
          : discTrain.map((r) => (r.homeWon ? 1 : 0)),
      pMkt:
        cfg.mode === 'MULTICLASS'
          ? discTrain.map((r) => [r.pHomeBase, r.pDrawBase, r.pAwayBase])
          : discTrain.map((r) => r.pHomeBase),
      dayNums: discTrain.map((r) => r.dayNum),
      featureNames: cfg.featureNames,
      alphas: [0.5, 0.85, 1.0],
      numFolds: 5,
      embargoDays,
      penalizeIntercept: true,
    });

    const masterModel = cvRes.model;
    const sparseModel = cvRes.diagnosticSparseModel;

    const evaluateSlice = (rows, model, trials, seedBase) => {
      const evalRows =
        cfg.mode === 'MULTICLASS' ? rows : rows.filter((r) => !r.isTie);
      const uni = buildEligibleUniverse(evalRows, cfg.sport);

      const predAll = [];
      const mktAll = [];
      const yAll = [];

      const picksEv2 = [];
      const picksEv3 = [];

      for (const r of evalRows) {
        if (cfg.mode === 'MULTICLASS') {
          const mkt3 = [r.pHomeBase, r.pDrawBase, r.pAwayBase];
          const p3 = predictMulticlassMarketOffsetProbs(
            model,
            r.enFeatures,
            mkt3,
          );
          predAll.push(p3);
          mktAll.push(mkt3);
          yAll.push(r.yClass);

          const cands = [
            ['HOME', p3[0], r.homeDecOdds],
            ['DRAW', p3[1], r.drawDecOdds],
            ['AWAY', p3[2], r.awayDecOdds],
          ]
            .filter(([, , o]) => Number.isFinite(o) && o > 1.01)
            .map(([side, p, o]) => ({ side, p, ev: p * o - 1 }))
            .sort((a, b) => b.ev - a.ev);

          if (cands.length > 0) {
            if (cands[0].ev > 0.02) {
              const pk = makePickRow(r, cands[0].side, cfg.sport, p3);
              if (pk) picksEv2.push(pk);
            }
            if (cands[0].ev > 0.03) {
              const pk = makePickRow(r, cands[0].side, cfg.sport, p3);
              if (pk) picksEv3.push(pk);
            }
          }
        } else {
          const pH = predictBinaryMarketOffsetProb(
            model,
            r.enFeatures,
            r.pHomeBase,
          );
          predAll.push(pH);
          mktAll.push(r.pHomeBase);
          yAll.push(r.homeWon ? 1 : 0);

          const evH = r.homeDecOdds ? pH * r.homeDecOdds - 1 : -1;
          const evA = r.awayDecOdds ? (1 - pH) * r.awayDecOdds - 1 : -1;
          const bestSide = evH >= evA ? 'HOME' : 'AWAY';
          const bestEv = Math.max(evH, evA);
          if (bestEv > 0.02) {
            const pk = makePickRow(r, bestSide, cfg.sport, pH);
            if (pk) picksEv2.push(pk);
          }
          if (bestEv > 0.03) {
            const pk = makePickRow(r, bestSide, cfg.sport, pH);
            if (pk) picksEv3.push(pk);
          }
        }
      }

      let probMetrics;
      if (cfg.mode === 'MULTICLASS') {
        probMetrics = computeMulticlassBrierSkillScore(predAll, mktAll, yAll);
      } else {
        const bss = computeBrierSkillScore(predAll, mktAll, yAll);
        let llM = 0;
        let llB = 0;
        for (let i = 0; i < yAll.length; i += 1) {
          const pm = Math.max(1e-7, Math.min(1 - 1e-7, predAll[i]));
          const pb = Math.max(1e-7, Math.min(1 - 1e-7, mktAll[i]));
          llM -= yAll[i] * Math.log(pm) + (1 - yAll[i]) * Math.log(1 - pm);
          llB -= yAll[i] * Math.log(pb) + (1 - yAll[i]) * Math.log(1 - pb);
        }
        llM /= Math.max(1, yAll.length);
        llB /= Math.max(1, yAll.length);
        probMetrics = {
          n: yAll.length,
          brierModel: bss.brierModel,
          brierBaseline: bss.brierBaseline,
          brierSkillScore: bss.brierSkillScore,
          logLossModel: Math.round(llM * 100000) / 100000,
          logLossBaseline: Math.round(llB * 100000) / 100000,
          logLossSkill:
            llB > 1e-12 ? Math.round((1 - llM / llB) * 100000) / 100000 : 0,
        };
      }

      return {
        probMetrics,
        ev2Portfolio: gradeSportsPickList({
          picks: picksEv2,
          eligibleUniverse: uni,
          mcTrials: trials,
          mcSeed: seedBase,
          minEvKelly: 0.02,
        }),
        ev3Portfolio: gradeSportsPickList({
          picks: picksEv3,
          eligibleUniverse: uni,
          mcTrials: trials,
          mcSeed: seedBase + 13,
          minEvKelly: 0.03,
        }),
      };
    };

    const holdoutMaster = evaluateSlice(
      holdAll,
      masterModel,
      holdoutTrials,
      23600 + sIdx * 41,
    );
    const recentMaster = evaluateSlice(
      recentAll,
      masterModel,
      1500,
      23650 + sIdx * 41,
    );
    const holdoutSparseDiag =
      sparseModel !== masterModel
        ? evaluateSlice(holdAll, sparseModel, 1500, 23680 + sIdx * 41)
        : holdoutMaster;

    // Verdict for frozen m = 1 Master Model (single test per sport -> q === p!)
    const ev2 = holdoutMaster.ev2Portfolio;
    const bssHold = holdoutMaster.probMetrics.brierSkillScore;
    let verdict = 'QUARANTINED_NOISE';
    if (cvRes.pureMarketWonCv) {
      verdict = 'MARKET_PRIOR_DOMINANT';
    } else if (
      bssHold > 0 &&
      ev2.n >= 20 &&
      ev2.edgePct > 0 &&
      ev2.exactVigFreeP < 0.05 &&
      ev2.mcPValue < 0.05
    ) {
      verdict = 'VERIFIED_CORE';
    } else if (
      (bssHold > 0 && ev2.n >= 20 && ev2.edgePct > 0) ||
      (ev2.n >= 20 && ev2.edgePct > 0 && ev2.exactVigFreeP < 0.05)
    ) {
      verdict = 'EXPERIMENTAL_OPT_IN';
    }

    bySport[cfg.sport] = {
      sport: cfg.sport,
      mode: cfg.mode,
      preRegisteredM: 1,
      discoveryN: discTrain.length,
      holdoutN: holdoutMaster.probMetrics.n,
      recent2526N: recentMaster.probMetrics.n,
      cvSelection: {
        folds: cvRes.folds,
        embargoDays: cvRes.embargoDays,
        selectedAlpha: cvRes.selectedAlpha,
        selectedLambda: cvRes.selectedLambda,
        pureMarketWonCv: cvRes.pureMarketWonCv,
        cvMarketLogLoss: cvRes.cvMarketLogLoss,
        cvBestLogLoss: cvRes.cvBestLogLoss,
        cvBestBss: cvRes.cvBestBss,
      },
      frozenMasterModel: {
        intercept:
          cfg.mode === 'MULTICLASS'
            ? masterModel.intercepts
            : masterModel.intercept,
        nonZeroCount: masterModel.nonZeroCount,
        survivingWeights: masterModel.survivingWeights,
        zeroedFeatures: masterModel.zeroedFeatures,
      },
      diagnosticSparseModel: {
        alpha: sparseModel.alpha,
        lambda: sparseModel.lambda,
        nonZeroCount: sparseModel.nonZeroCount,
        survivingWeights: sparseModel.survivingWeights,
        zeroedFeatures: sparseModel.zeroedFeatures,
        holdoutProbMetrics: holdoutSparseDiag.probMetrics,
        holdoutEv2Portfolio: holdoutSparseDiag.ev2Portfolio,
      },
      holdout: holdoutMaster,
      recent2526: recentMaster,
      verdict,
    };
  }

  return {
    gapId: 'GAP_5_MARKET_OFFSET_ELASTIC_NET',
    bySport,
  };
}

export { extractAusBufferedRows };
