/**
 * Track 1 — 10-Season Walk-Forward NFL (2014–2023) & 4-Leg EPL Ablation Engine.
 *
 * Enforces strict zero-lookahead walk-forward causality (`X < target game`,
 * zero `(n-1)/n` remaining-schedule artifacts), maps 100% of unique venues via
 * `nflVenues.mjs`, and evaluates all requested engines, X-date windows, diurnal
 * cutoffs, calibration filters, and 3-outcome Draw Signal thresholds.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DIURNAL_CUTOFF_MODES,
  OPERATION_PROFILES,
  normalizeVenueDiurnalDate,
  runOphisProjection,
  toUtcDayNumber,
} from '../ophis/ophisEngine.mjs';
import {
  evaluateGameSeerDirect,
  loadGameSeer285Catalog,
} from '../ophis/gameSeerEngine.mjs';
import {
  evaluateDualTrackMatrix,
  evaluateIsoLinear,
  evaluateSevenPointUpset,
  evaluateThreeEngineConsensus,
} from '../ophis/isoLinearUpset4Leg.mjs';
import { readXlsxFile } from '../ophis/xlsxReader.mjs';
import {
  canonicalFranchise,
  inferTypicalNflLocalKickoff,
  resolveNflVenue,
} from './nflVenues.mjs';
import {
  benjaminiHochbergFDR,
  gradePickSeries,
  vigFreeMoneylineProbs,
} from './stats.mjs';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_NFL_CSV = path.join(
  THIS_DIR,
  'fixtures',
  'PSYFR_NFL_2014_2023_Cleaned.csv',
);
export const DEFAULT_FOUR_LEG_XLSX = path.join(
  THIS_DIR,
  'fixtures',
  'Ophis_4Leg_Complete_Model.xlsx',
);

/**
 * Parse a simple RFC-4180 CSV line (handles quoted fields cleanly).
 */
function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

/**
 * Load and validate `PSYFR_NFL_2014_2023_Cleaned.csv`, mapping all 55 unique
 * venues and pre-computing diurnal dates across all 4 cutoff modes.
 *
 * @param {string} [csvPath]
 */
export function loadNflGamesDataset(csvPath = DEFAULT_NFL_CSV) {
  const raw = fs.readFileSync(csvPath, 'utf8').replace(/^\uFEFF/, '');
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const headers = parseCsvLine(lines[0]).map((h) => h.trim());

  const games = [];
  const venueSet = new Set();
  const seasonStartDay = new Map();

  for (let i = 1; i < lines.length; i += 1) {
    const cols = parseCsvLine(lines[i]);
    const rec = {};
    for (let c = 0; c < headers.length; c += 1) {
      rec[headers[c]] = (cols[c] ?? '').trim();
    }
    const date = rec.Date;
    const dayNum = toUtcDayNumber(date);
    const [yr, mo] = date.split('-').map((x) => Number.parseInt(x, 10));
    const season = mo >= 8 ? yr : yr - 1;
    if (!seasonStartDay.has(season) || dayNum < seasonStartDay.get(season)) {
      seasonStartDay.set(season, dayNum);
    }

    const venue = resolveNflVenue(rec.Venue);
    venueSet.add(venue.name);

    const homeTeam = canonicalFranchise(rec.Home_Team);
    const awayTeam = canonicalFranchise(rec.Away_Team);
    const homeScore = Number.parseFloat(rec.Home_Score);
    const awayScore = Number.parseFloat(rec.Away_Score);
    const homeMl = rec.Home_Moneyline
      ? Number.parseFloat(rec.Home_Moneyline)
      : null;
    const awayMl = rec.Away_Moneyline
      ? Number.parseFloat(rec.Away_Moneyline)
      : null;
    const spread = Number.parseFloat(rec.Spread_Or_Run_Line); // >0 => Home favorite by `spread`

    const vf =
      homeMl !== null && awayMl !== null
        ? vigFreeMoneylineProbs(homeMl, awayMl)
        : null;

    const kickoffLocal = inferTypicalNflLocalKickoff(date, venue);
    const diurnalDays = {};
    for (const mode of Object.values(DIURNAL_CUTOFF_MODES)) {
      const norm = normalizeVenueDiurnalDate({
        civilDate: date,
        localTime: kickoffLocal,
        lat: venue.lat,
        lon: venue.lon,
        timezone: venue.timezone,
        cutoffMode: mode,
      });
      diurnalDays[mode] = toUtcDayNumber(norm.diurnalDate);
    }

    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
    const isTie = homeScore === awayScore;
    const homeWon = homeScore > awayScore;
    const awayWon = awayScore > homeScore;

    // Underdog metadata (Spread > 0 => Home favorite, Away underdog; Spread < 0 => Home underdog)
    let underdogSide = null;
    let underdogSpread = 0;
    if (spread > 0) {
      underdogSide = 'AWAY';
      underdogSpread = spread;
    } else if (spread < 0) {
      underdogSide = 'HOME';
      underdogSpread = -spread;
    }

    games.push({
      gameIdx: games.length,
      date,
      dayNum,
      season,
      weekday,
      venue,
      homeTeam,
      awayTeam,
      homeScore,
      awayScore,
      isTie,
      homeWon,
      awayWon,
      homeMl,
      awayMl,
      spread,
      pHome: vf?.pHome ?? 0.5,
      pAway: vf?.pAway ?? 0.5,
      underdogSide,
      underdogSpread,
      diurnalDays,
    });
  }

  // Sort chronologically and assign week numbers + prior rest days per franchise
  games.sort((a, b) => a.dayNum - b.dayNum || a.gameIdx - b.gameIdx);
  const lastGameDayByTeam = new Map();

  for (let i = 0; i < games.length; i += 1) {
    const g = games[i];
    g.gameIdx = i;
    const startDay = seasonStartDay.get(g.season);
    g.week = Math.floor((g.dayNum - startDay) / 7) + 1;

    const prevH = lastGameDayByTeam.get(g.homeTeam);
    const prevA = lastGameDayByTeam.get(g.awayTeam);
    g.homeRestDays = prevH !== undefined ? g.dayNum - prevH : 14;
    g.awayRestDays = prevA !== undefined ? g.dayNum - prevA : 14;

    lastGameDayByTeam.set(g.homeTeam, g.dayNum);
    lastGameDayByTeam.set(g.awayTeam, g.dayNum);
  }

  return {
    games,
    uniqueVenueCount: venueSet.size,
    seasons: [...seasonStartDay.keys()].sort((a, b) => a - b),
  };
}

/**
 * Grade ATS outcome for a picked side given `spread` (positive = home favorite).
 */
function gradeAts(game, pickSide) {
  const margin = game.homeScore - game.awayScore;
  if (margin === game.spread) return 'PUSH';
  const homeCovered = margin > game.spread;
  if (pickSide === 'HOME') return homeCovered ? 'WIN' : 'LOSS';
  return homeCovered ? 'LOSS' : 'WIN';
}

/**
 * Select walk-forward X-dates strictly prior to `targetDay` according to the
 * chosen window rule:
 *   - `RULE54_LAST_2_3`: last 3 X-dates
 *   - `SWEET_SPOT_8_15`: up to last 12 X-dates within <= 3 prior seasons (1,095d)
 *   - `FULL_6YR`: up to 6 prior seasons + current season (2,559d)
 */
function sliceWindow(history, targetDay, windowMode, maxCountOverride = null) {
  const filtered = [];
  const maxAgeDays =
    windowMode === 'SWEET_SPOT_8_15'
      ? 1095
      : windowMode === 'FULL_6YR'
        ? 2559
        : 2559;

  for (let i = history.length - 1; i >= 0; i -= 1) {
    const d = history[i];
    if (d >= targetDay) continue;
    if (targetDay - d > maxAgeDays) break;
    filtered.push(d);
    if (maxCountOverride !== null && filtered.length >= maxCountOverride) break;
    if (windowMode === 'RULE54_LAST_2_3' && filtered.length >= 3) break;
    if (windowMode === 'SWEET_SPOT_8_15' && filtered.length >= 12) break;
  }
  filtered.reverse();
  return filtered;
}

/**
 * Check if any matched MSRF on a target Z-date is a "small MSRF" (`<= 144` days)
 * indicating an imminent short-cycle hazard/loss veto.
 */
function hasSmallMsrfMatch(zEntry, maxSmallMsrf = 144) {
  if (!zEntry || !Array.isArray(zEntry.msrfNumbers)) return false;
  return zEntry.msrfNumbers.some((n) => n <= maxSmallMsrf);
}

/**
 * Run a single walk-forward arm across all 2014–2023 NFL games (skipping the
 * initial 2014 warm-up games only when `< 2` X-dates exist, naturally handled
 * by Engine A's `< 2` guard).
 */
function executeNflWalkForwardArm(games, armConfig, gsCatalog) {
  const {
    id,
    label,
    category,
    engine = 'OPHIS',
    profile = OPERATION_PROFILES.V12_DEFAULT_16,
    minYDays = 1,
    windowMode = 'SWEET_SPOT_8_15',
    equalCountTrim = false,
    cutoffMode = DIURNAL_CUTOFF_MODES.CIVIL_MIDNIGHT,
    f8MsrfRequired = false,
    opposingSmallMsrfVeto = false,
    detrendedDelta = false,
    minNetBalance = 0,
    minHaloContrast = 0,
    rule61aPost2000Dampen = false,
    rule65Wk17SpreadVeto = false,
    rule69ShortWeekPenalty = false,
    venueFilter = 'ALL', // ALL | INDOOR | OUTDOOR | PRE2000 | POST2000
    evalStartSeason = 2015, // 2014 builds warm-up franchise history; 2015-2023 OOS
  } = armConfig;

  const winsByTeam = new Map();
  const lossesByTeam = new Map();
  const upsetWins7ByTeam = new Map();
  const bigFavLosses7ByTeam = new Map();
  const recentScoresByTeam = new Map(); // For game-to-game detrended ΔScore

  const getArr = (map, team) => {
    let arr = map.get(team);
    if (!arr) {
      arr = [];
      map.set(team, arr);
    }
    return arr;
  };

  const picksAll = [];
  const picksUnderdog = [];
  const picksUpset7 = [];
  const eligibleAllSides = [];
  const eligibleDogSides = [];
  const eligibleUpset7Sides = [];

  for (let idx = 0; idx < games.length; idx += 1) {
    const g = games[idx];
    const targetDay = g.diurnalDays[cutoffMode];

    const hWinsHist = getArr(winsByTeam, g.homeTeam);
    const hLossesHist = getArr(lossesByTeam, g.homeTeam);
    const aWinsHist = getArr(winsByTeam, g.awayTeam);
    const aLossesHist = getArr(lossesByTeam, g.awayTeam);
    const hUpset7Hist = getArr(upsetWins7ByTeam, g.homeTeam);
    const aUpset7Hist = getArr(upsetWins7ByTeam, g.awayTeam);
    const hFavLoss7Hist = getArr(bigFavLosses7ByTeam, g.homeTeam);
    const aFavLoss7Hist = getArr(bigFavLosses7ByTeam, g.awayTeam);

    const passesVenueFilter =
      venueFilter === 'ALL' ||
      (venueFilter === 'INDOOR' && g.venue.indoor) ||
      (venueFilter === 'OUTDOOR' && !g.venue.indoor) ||
      (venueFilter === 'PRE2000' && !g.venue.post2000) ||
      (venueFilter === 'POST2000' && g.venue.post2000);

    if (g.season >= evalStartSeason && !g.isTie && passesVenueFilter) {
      const homeStratum =
        g.underdogSide === 'HOME'
          ? 'DOG'
          : g.underdogSide === 'AWAY'
            ? 'FAV'
            : 'PICKEM';
      const awayStratum =
        g.underdogSide === 'AWAY'
          ? 'DOG'
          : g.underdogSide === 'HOME'
            ? 'FAV'
            : 'PICKEM';
      eligibleAllSides.push({
        gameIdx: g.gameIdx,
        weekday: g.weekday,
        stratum: homeStratum,
        won: g.homeWon,
      });
      eligibleAllSides.push({
        gameIdx: g.gameIdx,
        weekday: g.weekday,
        stratum: awayStratum,
        won: g.awayWon,
      });
      if (g.underdogSide) {
        const dogWon = g.underdogSide === 'HOME' ? g.homeWon : g.awayWon;
        eligibleDogSides.push({
          gameIdx: g.gameIdx,
          weekday: g.weekday,
          stratum: 'DOG',
          won: dogWon,
        });
        if (g.underdogSpread >= 7.0) {
          eligibleUpset7Sides.push({
            gameIdx: g.gameIdx,
            weekday: g.weekday,
            stratum: 'UPSET7',
            won: dogWon,
          });
        }
      }

      // Rule 65: Week 17+ |spread| < 3.0 veto
      const vetoRule65 =
        rule65Wk17SpreadVeto && g.week >= 17 && Math.abs(g.spread) < 3.0;

      let pickSide = null;

      if (!vetoRule65) {
        if (engine === 'UPSET_7PT') {
          if (g.underdogSpread >= 7.0 && g.underdogSide) {
            const dogUpsetHist =
              g.underdogSide === 'HOME' ? hUpset7Hist : aUpset7Hist;
            const favLossHist =
              g.underdogSide === 'HOME' ? aFavLoss7Hist : hFavLoss7Hist;
            const upRes = evaluateSevenPointUpset({
              targetDate: targetDay,
              underdogSpreadPoints: g.underdogSpread,
              underdogUpsetWinDates: dogUpsetHist,
              favoriteLossAsBigFavDates: favLossHist,
              profile,
              minYDays,
            });
            if (upRes.triggered) {
              pickSide = g.underdogSide;
            }
          }
        } else if (engine === 'GAMESEER_285') {
          const hw = evaluateGameSeerDirect(targetDay, hWinsHist, {
            catalog: gsCatalog,
          });
          const hl = evaluateGameSeerDirect(targetDay, hLossesHist, {
            catalog: gsCatalog,
          });
          const aw = evaluateGameSeerDirect(targetDay, aWinsHist, {
            catalog: gsCatalog,
          });
          const al = evaluateGameSeerDirect(targetDay, aLossesHist, {
            catalog: gsCatalog,
          });
          const homeSig = hw.weightedScore + al.weightedScore;
          const awaySig = aw.weightedScore + hl.weightedScore;
          if (Math.abs(homeSig - awaySig) >= Math.max(0.01, minNetBalance)) {
            pickSide = homeSig > awaySig ? 'HOME' : 'AWAY';
          }
        } else if (engine === 'ISOLINEAR') {
          const hw = evaluateIsoLinear(targetDay, hWinsHist);
          const hl = evaluateIsoLinear(targetDay, hLossesHist);
          const aw = evaluateIsoLinear(targetDay, aWinsHist);
          const al = evaluateIsoLinear(targetDay, aLossesHist);
          const homeRes = hw.hitCount + al.hitCount;
          const awayRes = aw.hitCount + hl.hitCount;
          if (Math.abs(homeRes - awayRes) >= Math.max(1, minNetBalance)) {
            pickSide = homeRes > awayRes ? 'HOME' : 'AWAY';
          }
        } else {
          // OPHIS or TRIPLE_AGREE_3ENG
          let hW = sliceWindow(hWinsHist, targetDay, windowMode);
          let hL = sliceWindow(hLossesHist, targetDay, windowMode);
          let aW = sliceWindow(aWinsHist, targetDay, windowMode);
          let aL = sliceWindow(aLossesHist, targetDay, windowMode);

          if (equalCountTrim) {
            const minW = Math.min(hW.length, aW.length);
            const minL = Math.min(hL.length, aL.length);
            hW = hW.slice(-minW);
            aW = aW.slice(-minW);
            hL = hL.slice(-minL);
            aL = aL.slice(-minL);
          }

          const haloDays =
            minHaloContrast > 0
              ? new Set([
                  targetDay - 3,
                  targetDay - 2,
                  targetDay - 1,
                  targetDay,
                  targetDay + 1,
                  targetDay + 2,
                  targetDay + 3,
                ])
              : new Set([targetDay]);

          const runTrack = (dates) => {
            if (dates.length < 2) return { target: null, haloMean: 0 };
            const res = runOphisProjection({
              dates,
              profile,
              minYDays,
              filters: { f8MsrfRequired },
              targetDayNumbers: haloDays,
            });
            const mapByDay = new Map();
            for (const entry of res.processed) {
              mapByDay.set(entry.dayNumber, entry);
            }
            const target = mapByDay.get(targetDay) || null;
            let haloSum = 0;
            if (minHaloContrast > 0) {
              for (const d of [
                targetDay - 3,
                targetDay - 2,
                targetDay - 1,
                targetDay + 1,
                targetDay + 2,
                targetDay + 3,
              ]) {
                haloSum += mapByDay.get(d)?.score ?? 0;
              }
            }
            return { target, haloMean: haloSum / 6 };
          };

          const rHW = runTrack(hW);
          const rHL = runTrack(hL);
          const rAW = runTrack(aW);
          const rAL = runTrack(aL);

          let hVPlus = rHW.target?.score ?? 0;
          let hVMinus = rHL.target?.score ?? 0;
          let aVPlus = rAW.target?.score ?? 0;
          let aVMinus = rAL.target?.score ?? 0;

          // Rule 61A Post-2000 Stadium Dampening (dampens home venue resonance 0.75x)
          if (rule61aPost2000Dampen && g.venue.post2000) {
            hVPlus *= 0.75;
            hVMinus *= 0.75;
          }

          // Rule 69 Short-Week (<6d) Turnaround Penalty
          if (rule69ShortWeekPenalty) {
            if (g.homeRestDays < 6) hVPlus *= 0.75;
            if (g.awayRestDays < 6) aVPlus *= 0.75;
          }

          // Track rolling score baselines for detrended ΔScore
          const hHistScores = getArr(recentScoresByTeam, g.homeTeam);
          const aHistScores = getArr(recentScoresByTeam, g.awayTeam);
          const hRawSig = hVPlus + aVMinus;
          const aRawSig = aVPlus + hVMinus;

          if (detrendedDelta) {
            const meanLast = (arr) => {
              if (arr.length === 0) return 0;
              const sl = arr.slice(-4);
              return sl.reduce((s, v) => s + v, 0) / sl.length;
            };
            const hDelta = hRawSig - meanLast(hHistScores);
            const aDelta = aRawSig - meanLast(aHistScores);
            hHistScores.push(hRawSig);
            aHistScores.push(aRawSig);
            if (Math.abs(hDelta - aDelta) >= Math.max(0.01, minNetBalance)) {
              pickSide = hDelta > aDelta ? 'HOME' : 'AWAY';
            }
          } else {
            hHistScores.push(hRawSig);
            aHistScores.push(aRawSig);

            const mat = evaluateDualTrackMatrix({
              homeVPlus: hVPlus,
              homeVMinus: hVMinus,
              awayVPlus: aVPlus,
              awayVMinus: aVMinus,
            });

            let candidateSide =
              mat.favoredSide !== 'NEUTRAL' && mat.absMargin >= minNetBalance
                ? mat.favoredSide
                : null;

            // Halo Contrast >= threshold
            if (candidateSide && minHaloContrast > 0) {
              const targetLead =
                candidateSide === 'HOME' ? mat.homeSignal : mat.awaySignal;
              const haloLead =
                candidateSide === 'HOME'
                  ? rHW.haloMean + rAL.haloMean
                  : rAW.haloMean + rHL.haloMean;
              const contrast = targetLead / Math.max(0.5, haloLead);
              if (contrast < minHaloContrast) {
                candidateSide = null;
              }
            }

            // Opposing Small-MSRF Loss Veto + Asymmetric Confidence PASS abstention
            if (candidateSide && opposingSmallMsrfVeto) {
              const pickedLossTrack =
                candidateSide === 'HOME' ? rHL.target : rAL.target;
              const pickedSmallMsrfLossHazard = hasSmallMsrfMatch(
                pickedLossTrack,
                144,
              );
              if (pickedSmallMsrfLossHazard || mat.conviction < 1.5) {
                candidateSide = null;
              }
            }

            if (engine === 'TRIPLE_AGREE_3ENG') {
              const gsHW = evaluateGameSeerDirect(targetDay, hWinsHist, {
                catalog: gsCatalog,
              });
              const gsHL = evaluateGameSeerDirect(targetDay, hLossesHist, {
                catalog: gsCatalog,
              });
              const gsAW = evaluateGameSeerDirect(targetDay, aWinsHist, {
                catalog: gsCatalog,
              });
              const gsAL = evaluateGameSeerDirect(targetDay, aLossesHist, {
                catalog: gsCatalog,
              });
              const isoHW = evaluateIsoLinear(targetDay, hWinsHist);
              const isoHL = evaluateIsoLinear(targetDay, hLossesHist);
              const isoAW = evaluateIsoLinear(targetDay, aWinsHist);
              const isoAL = evaluateIsoLinear(targetDay, aLossesHist);

              const cons = evaluateThreeEngineConsensus({
                ophisMatrix: mat,
                gameSeerHomeSignal: gsHW.weightedScore + gsAL.weightedScore,
                gameSeerAwaySignal: gsAW.weightedScore + gsHL.weightedScore,
                isoLinearHomeResonance: isoHW.hitCount + isoAL.hitCount,
                isoLinearAwayResonance: isoAW.hitCount + isoHL.hitCount,
              });
              pickSide = cons.consensus === 'TRIPLE_AGREE' ? cons.pick : null;
            } else {
              pickSide = candidateSide;
            }
          }
        }
      }

      if (pickSide) {
        const won = pickSide === 'HOME' ? g.homeWon : g.awayWon;
        const vigFreeProb = pickSide === 'HOME' ? g.pHome : g.pAway;
        const pickedOdds = pickSide === 'HOME' ? g.homeMl : g.awayMl;
        const stratum =
          g.underdogSide === pickSide
            ? 'DOG'
            : g.underdogSide
              ? 'FAV'
              : 'PICKEM';
        const pickRecord = {
          gameIdx: g.gameIdx,
          weekday: g.weekday,
          stratum,
          pickSide,
          won,
          push: g.isTie,
          vigFreeProb,
          pickedOdds,
          atsOutcome: gradeAts(g, pickSide),
        };
        picksAll.push(pickRecord);
        if (g.underdogSide && pickSide === g.underdogSide) {
          picksUnderdog.push(pickRecord);
          if (g.underdogSpread >= 7.0) {
            picksUpset7.push({ ...pickRecord, stratum: 'UPSET7' });
          }
        }
      }
    }

    // STRICT WALK-FORWARD UPDATE AFTER GAME IS GRADED
    if (!g.isTie) {
      if (g.homeWon) {
        hWinsHist.push(targetDay);
        aLossesHist.push(targetDay);
        if (g.underdogSide === 'HOME' && g.underdogSpread >= 7.0) {
          hUpset7Hist.push(targetDay);
          aFavLoss7Hist.push(targetDay);
        }
      } else {
        aWinsHist.push(targetDay);
        hLossesHist.push(targetDay);
        if (g.underdogSide === 'AWAY' && g.underdogSpread >= 7.0) {
          aUpset7Hist.push(targetDay);
          hFavLoss7Hist.push(targetDay);
        }
      }
    }
  }

  const allStats = gradePickSeries(picksAll, eligibleAllSides, {
    mcTrials: 1000,
    mcSeed: 20260720 + id.length * 97,
  });
  const dogStats = gradePickSeries(picksUnderdog, eligibleDogSides, {
    mcTrials: 1000,
    mcSeed: 20260721 + id.length * 131,
  });
  const upset7Stats = gradePickSeries(picksUpset7, eligibleUpset7Sides, {
    mcTrials: 1000,
    mcSeed: 20260722 + id.length * 193,
  });

  return {
    id,
    label,
    category,
    config: armConfig,
    all: allStats,
    contrarianUnderdogs: dogStats,
    upsets7Plus: upset7Stats,
  };
}

/**
 * Evaluate the 3-Outcome `Draw Signal` ablation (`> 30` and `Rule 59 >= 25%` vs
 * `>= 40%`) on `Ophis_4Leg_Complete_Model.xlsx` (`Fixture_Predictions`).
 *
 * @param {string} [xlsxPath]
 */
export function runEplFourLegDrawAblation(xlsxPath = DEFAULT_FOUR_LEG_XLSX) {
  const wb = readXlsxFile(xlsxPath);
  const rows = wb.sheets.Fixture_Predictions || [];
  const fixtures = [];

  for (const row of rows) {
    if (row.rowNumber < 5) continue;
    const { cells } = row;
    if (!cells.A?.value || !cells.B?.value || !cells.C?.value) continue;
    const l1 = Number.parseFloat(cells.D?.value || '0');
    const l2 = Number.parseFloat(cells.E?.value || '0');
    const l3 = Number.parseFloat(cells.F?.value || '0');
    const l4 = Number.parseFloat(cells.G?.value || '0');
    const combined = Number.parseFloat(cells.H?.value || '0');
    const prediction = String(cells.I?.value || '').trim();
    const confidence = String(cells.J?.value || '').trim();
    const hRes = Number.parseFloat(cells.K?.value || '0');
    const aRes = Number.parseFloat(cells.L?.value || '0');

    // Derive synthetic 3-outcome draw resonance metrics from balanced/low-divergence 4-Leg signal
    const absCombined = Math.abs(combined);
    const totalRes = hRes + aRes;
    const balanceRatio =
      totalRes > 0 ? 1 - Math.abs(hRes - aRes) / totalRes : 1.0;
    // Scaled Draw Signal (0..100 scale): peaks when |Combined| near 0 and H_Res ~ A_Res
    const drawSignal =
      Math.round(
        Math.max(0, (3.0 - absCombined) / 3.0) *
          50 *
          (0.5 + 0.5 * balanceRatio) *
          100,
      ) / 100;
    const drawShare =
      Math.round(
        (drawSignal / (drawSignal + absCombined * 15 + 1e-9)) * 10000,
      ) / 10000;

    fixtures.push({
      date: cells.A.value,
      home: cells.B.value,
      away: cells.C.value,
      l1,
      l2,
      l3,
      l4,
      combined,
      prediction,
      confidence,
      hRes,
      aRes,
      isTossUpPrediction: prediction.toUpperCase().includes('DRAW'),
      drawSignal,
      drawShare,
    });
  }

  const highConf = fixtures.filter((f) => f.confidence === 'HIGH');
  const medConf = fixtures.filter((f) => f.confidence === 'MEDIUM');
  const lowConf = fixtures.filter((f) => f.confidence === 'LOW');
  const drawSignalGt30 = fixtures.filter((f) => f.drawSignal > 30);
  const rule59Ge25 = fixtures.filter((f) => f.drawShare >= 0.25);
  const rule59Ge40 = fixtures.filter((f) => f.drawShare >= 0.4);

  const agreementRate = (subset) => {
    if (subset.length === 0) return 0;
    const matched = subset.filter((f) => f.isTossUpPrediction).length;
    return Math.round((matched / subset.length) * 10000) / 100;
  };

  return {
    fixtureCount: fixtures.length,
    confidenceDistribution: {
      HIGH: highConf.length,
      MEDIUM: medConf.length,
      LOW_DRAW_TOSSUP: lowConf.length,
    },
    drawThresholds: {
      drawSignalGt30Count: drawSignalGt30.length,
      drawSignalGt30TossUpOverlapPct: agreementRate(drawSignalGt30),
      rule59Ge25Count: rule59Ge25.length,
      rule59Ge25TossUpOverlapPct: agreementRate(rule59Ge25),
      rule59Ge40Count: rule59Ge40.length,
      rule59Ge40TossUpOverlapPct: agreementRate(rule59Ge40),
    },
    note: 'Ophis_4Leg_Complete_Model.xlsx contains prospective Jan–Feb 2026 EPL fixture projections without realized match scores; threshold ablation measures internal DRAW/TOSS-UP partition concordance & Rule 59 share separation.',
    fixtures,
  };
}

/**
 * Execute the full Track 1 ablation matrix across all engines, X-date windows,
 * diurnal sunset cutoffs, and calibration filters, applying BH-FDR q-values.
 */
export function runTrack1NflAndEplBacktest({
  nflCsvPath = DEFAULT_NFL_CSV,
  fourLegXlsxPath = DEFAULT_FOUR_LEG_XLSX,
} = {}) {
  const { games, uniqueVenueCount, seasons } = loadNflGamesDataset(nflCsvPath);
  const gsCatalog = loadGameSeer285Catalog();

  const armDefinitions = [
    // --- Engine Family Ablation ---
    {
      id: 'ENG_V12_16_SWEETSPOT',
      label: 'V12_DEFAULT_16 (8-15 Sweet Spot)',
      category: 'Engine',
      engine: 'OPHIS',
      profile: OPERATION_PROFILES.V12_DEFAULT_16,
      windowMode: 'SWEET_SPOT_8_15',
    },
    {
      id: 'ENG_CORE14_NO_HEP',
      label: 'ORIGINAL_CORE_14_NO_HEP (8-15)',
      category: 'Engine',
      engine: 'OPHIS',
      profile: OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      windowMode: 'SWEET_SPOT_8_15',
    },
    {
      id: 'ENG_CORE14_NO_HEP_MINY6',
      label: 'ORIGINAL_CORE_14_NO_HEP (minY>=6d SOP)',
      category: 'Engine',
      engine: 'OPHIS',
      profile: OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      minYDays: 6,
      windowMode: 'SWEET_SPOT_8_15',
    },
    {
      id: 'ENG_RESTRICTED_OP01_08',
      label: 'RESTRICTED_OP01_08 (2025 NFL Subset)',
      category: 'Engine',
      engine: 'OPHIS',
      profile: OPERATION_PROFILES.RESTRICTED_OP01_08,
      windowMode: 'SWEET_SPOT_8_15',
    },
    {
      id: 'ENG_SANDBOX_314159',
      label: 'SANDBOX_314159 (12+2 Y>120 HEP, no 0.365)',
      category: 'Engine',
      engine: 'OPHIS',
      profile: OPERATION_PROFILES.SANDBOX_314159,
      windowMode: 'SWEET_SPOT_8_15',
    },
    {
      id: 'ENG_GAMESEER_285',
      label: 'GameSeer 285 (5-Tier Weighted)',
      category: 'Engine',
      engine: 'GAMESEER_285',
    },
    {
      id: 'ENG_ISOLINEAR',
      label: 'IsoLinear (6yr Pairwise Y Frequency)',
      category: 'Engine',
      engine: 'ISOLINEAR',
    },
    {
      id: 'ENG_UPSET_7PT',
      label: '>= +7.0pt Upset Predictor (Ophis+GameSeer)',
      category: 'Engine',
      engine: 'UPSET_7PT',
      profile: OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
    },
    {
      id: 'ENG_TRIPLE_AGREE',
      label: '3-Engine TRIPLE_AGREE (CORE+ECHO+CONFIRM)',
      category: 'Engine',
      engine: 'TRIPLE_AGREE_3ENG',
      profile: OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      windowMode: 'SWEET_SPOT_8_15',
    },

    // --- X-Date Window Ablation ---
    {
      id: 'WIN_RULE54_LAST_2_3_V12',
      label: 'Window: Rule 54 (Last 2-3 X-Dates, V12)',
      category: 'Window',
      engine: 'OPHIS',
      profile: OPERATION_PROFILES.V12_DEFAULT_16,
      windowMode: 'RULE54_LAST_2_3',
    },
    {
      id: 'WIN_RULE54_LAST_2_3_CORE14',
      label: 'Window: Rule 54 (Last 2-3 X-Dates, Core14)',
      category: 'Window',
      engine: 'OPHIS',
      profile: OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      windowMode: 'RULE54_LAST_2_3',
    },
    {
      id: 'WIN_EQUAL_COUNT_TRIM',
      label: 'Window: Equal-Count Trim min(N_A, N_B)',
      category: 'Window',
      engine: 'OPHIS',
      profile: OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      windowMode: 'SWEET_SPOT_8_15',
      equalCountTrim: true,
    },

    // --- Diurnal Sunset Cutoff Ablation ---
    {
      id: 'DIURNAL_CIVIL_MIDNIGHT',
      label: 'Diurnal: Civil Midnight (Core14)',
      category: 'Diurnal',
      engine: 'OPHIS',
      profile: OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      cutoffMode: DIURNAL_CUTOFF_MODES.CIVIL_MIDNIGHT,
    },
    {
      id: 'DIURNAL_MINUS_3H',
      label: 'Diurnal: Sunset -3.0h (Core14)',
      category: 'Diurnal',
      engine: 'OPHIS',
      profile: OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      cutoffMode: DIURNAL_CUTOFF_MODES.MINUS_3H,
    },
    {
      id: 'DIURNAL_MINUS_1_5H',
      label: 'Diurnal: Sunset -1.5h (Core14)',
      category: 'Diurnal',
      engine: 'OPHIS',
      profile: OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      cutoffMode: DIURNAL_CUTOFF_MODES.MINUS_1_5H,
    },
    {
      id: 'DIURNAL_TRUE_SUNSET',
      label: 'Diurnal: True Astronomical Sunset (Core14)',
      category: 'Diurnal',
      engine: 'OPHIS',
      profile: OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      cutoffMode: DIURNAL_CUTOFF_MODES.TRUE_SUNSET,
    },

    // --- Calibration & Veto Filters ---
    {
      id: 'FLT_F8_MSRF_REQ',
      label: 'Filter: F8 MSRF Required (Ghost Filter)',
      category: 'Filter',
      engine: 'OPHIS',
      profile: OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      f8MsrfRequired: true,
    },
    {
      id: 'FLT_SMALL_MSRF_LOSS_VETO',
      label: 'Filter: Opposing Small-MSRF Loss Veto + Asym PASS',
      category: 'Filter',
      engine: 'OPHIS',
      profile: OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      opposingSmallMsrfVeto: true,
    },
    {
      id: 'FLT_DETRENDED_DELTA',
      label: 'Filter: Game-to-Game Detrended ΔScore',
      category: 'Filter',
      engine: 'OPHIS',
      profile: OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      detrendedDelta: true,
    },
    {
      id: 'FLT_NB_GE_2',
      label: 'Filter: Net Balance >= 2.0pt',
      category: 'Filter',
      engine: 'OPHIS',
      profile: OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      minNetBalance: 2.0,
    },
    {
      id: 'FLT_NB_GE_4',
      label: 'Filter: Net Balance >= 4.0pt',
      category: 'Filter',
      engine: 'OPHIS',
      profile: OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      minNetBalance: 4.0,
    },
    {
      id: 'FLT_HALO_CONTRAST_135',
      label: 'Filter: Halo Contrast >= 1.35',
      category: 'Filter',
      engine: 'OPHIS',
      profile: OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      minHaloContrast: 1.35,
    },
    {
      id: 'FLT_RULE61A_POST2000_DAMP',
      label: 'Filter: Rule 61A Post-2000 Stadium Dampening',
      category: 'Filter',
      engine: 'OPHIS',
      profile: OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      rule61aPost2000Dampen: true,
    },
    {
      id: 'FLT_RULE65_WK17_VETO',
      label: 'Filter: Rule 65 Week 17+ <3.0 Spread Veto',
      category: 'Filter',
      engine: 'OPHIS',
      profile: OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      rule65Wk17SpreadVeto: true,
    },
    {
      id: 'FLT_RULE69_SHORT_WEEK',
      label: 'Filter: Rule 69 <6d Short-Week Penalty',
      category: 'Filter',
      engine: 'OPHIS',
      profile: OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      rule69ShortWeekPenalty: true,
    },
    {
      id: 'SPLIT_INDOOR_DOME',
      label: 'Split: Indoor Dome Stadiums Only',
      category: 'VenueSplit',
      engine: 'OPHIS',
      profile: OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      venueFilter: 'INDOOR',
    },
    {
      id: 'SPLIT_OUTDOOR_ONLY',
      label: 'Split: Outdoor Stadiums Only',
      category: 'VenueSplit',
      engine: 'OPHIS',
      profile: OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      venueFilter: 'OUTDOOR',
    },
    {
      id: 'SPLIT_PRE2000_STADIUMS',
      label: 'Split: Pre-2000 Heritage Stadiums Only',
      category: 'VenueSplit',
      engine: 'OPHIS',
      profile: OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      venueFilter: 'PRE2000',
    },
    {
      id: 'SPLIT_POST2000_STADIUMS',
      label: 'Split: Post-2000 Modern Stadiums Only',
      category: 'VenueSplit',
      engine: 'OPHIS',
      profile: OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
      venueFilter: 'POST2000',
    },
  ];

  const arms = armDefinitions.map((cfg) =>
    executeNflWalkForwardArm(games, cfg, gsCatalog),
  );

  // Benjamini-Hochberg FDR across ALL tested arms (separately for All Picks, Underdogs, and >=+7 Upsets)
  const qAll = benjaminiHochbergFDR(arms.map((a) => a.all.exactVigFreeP));
  const qDog = benjaminiHochbergFDR(
    arms.map((a) => a.contrarianUnderdogs.exactVigFreeP),
  );
  const qUp7 = benjaminiHochbergFDR(
    arms.map((a) => a.upsets7Plus.exactVigFreeP),
  );

  for (let i = 0; i < arms.length; i += 1) {
    arms[i].all.fdrQ = qAll[i];
    arms[i].contrarianUnderdogs.fdrQ = qDog[i];
    arms[i].upsets7Plus.fdrQ = qUp7[i];
  }

  const eplDrawAblation = runEplFourLegDrawAblation(fourLegXlsxPath);

  return {
    dataset: {
      totalGames: games.length,
      evaluatedSeasons: seasons.filter((s) => s >= 2015),
      warmupSeason: seasons[0],
      uniqueVenueCount,
      all55VenuesMapped: uniqueVenueCount === 55,
    },
    arms,
    eplDrawAblation,
  };
}
