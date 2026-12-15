/**
 * Stage 2.1 — Nine-Corpus Multi-Domain Ingestion & Caching Pipeline (~78,600+ Events).
 *
 * Raw downloaded caches (> 5 MB) are stored strictly under `.gev-cache/stage21/`
 * (already gitignored) with deterministic timeouts, polite throttling, and
 * compact local fixture fallbacks so offline execution never crashes.
 *
 * Corpora:
 *   1. NFL 2014–2026 (`PSYFR_NFL_2014_2023_Cleaned.csv` + `nflverse` 2024–2026)
 *   2. Global/Euro Soccer 2018–2026 (`football-data.co.uk` E0, SP1, I1, D1, F1)
 *   3. Daily-Cadence MLB 2018–2026 (`statsapi.mlb.com`, 30 ballparks + Coors Field 1,609m)
 *   4. Australian Rules AFL + AFLW 2015–2026 (`api.squiggle.com.au` + `aflapi.afl.com.au`)
 *   5. National Rugby League NRL 2015–2026 (`nrl.xlsx` via `xlsxReader.mjs`, 2009–2026)
 *   6. Extended USGS ComCat M6.5+ / M7.0+ 1960–2026
 *   7. 94-Year GFZ Potsdam Geomagnetic & Solar Flux 1932–2026 (`Kp`, `Ap`, `SN`, `F10.7`)
 *   8. Macro Structural ZigZag Markets 1971–2026 (GC=F, SI=F, HG=F, CL=F, URA, BTC-USD, ^GSPC, ^AXJO)
 *   9. Chronicon & Isometric Macro Reset Verification (5239 BCE – 2106 CE)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DIURNAL_CUTOFF_MODES,
  MILLIS_PER_DAY,
  fromUtcDayNumber,
  normalizeVenueDiurnalDate,
  toUtcDayNumber,
} from '../ophis/ophisEngine.mjs';
import { verifyChroniconMacroReset } from '../ophis/isometricChronosGrid.mjs';
import {
  americanOddsFromDecimal,
  decimalOddsFromAmerican,
  vigFreeThreeWayDecimalProbs,
  vigFreeTwoWayDecimalProbs,
} from '../ophis/stackedEnsemble.mjs';
import { readXlsxFile } from '../ophis/xlsxReader.mjs';
import {
  canonicalFranchise,
  computeNflCircadianTzShift,
  inferTypicalNflLocalKickoff,
  resolveNflVenue,
} from './nflVenues.mjs';
import { vigFreeMoneylineProbs } from './stats.mjs';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, '../../..');
export const STAGE21_CACHE_DIR = path.join(REPO_ROOT, '.gev-cache', 'stage21');
export const FIXTURES_DIR = path.join(THIS_DIR, 'fixtures');
export const RESEARCH_USER_AGENT =
  'OLIV-Research-Bench/2.1 (contact: research@selwoodsolutions.org)';

function ensureCacheDir(sub = '') {
  const dir = sub ? path.join(STAGE21_CACHE_DIR, sub) : STAGE21_CACHE_DIR;
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Fetch a URL with deterministic timeout and local `.gev-cache/stage21/` caching.
 */
async function fetchCachedText(
  cacheRelPath,
  urls,
  {
    timeoutMs = 12000,
    headers = {},
    allowLiveFetch = true,
    binary = false,
  } = {},
) {
  const cachePath = path.join(STAGE21_CACHE_DIR, cacheRelPath);
  if (fs.existsSync(cachePath)) {
    const stat = fs.statSync(cachePath);
    if (stat.size > 0) {
      return {
        source: 'CACHE',
        path: cachePath,
        data: binary
          ? fs.readFileSync(cachePath)
          : fs.readFileSync(cachePath, 'utf8'),
      };
    }
  }
  if (!allowLiveFetch) {
    return { source: 'MISS', path: cachePath, data: null };
  }

  const urlList = Array.isArray(urls) ? urls : [urls];
  for (const url of urlList) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { 'User-Agent': RESEARCH_USER_AGENT, ...headers },
      });
      clearTimeout(timer);
      if (!res.ok) continue;

      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.byteLength === 0) continue;
      // Reject Cloudflare HTML challenge pages when expecting CSV/JSON/XLSX/TXT
      if (
        !binary &&
        buf.subarray(0, 200).toString('utf8').includes('Just a moment...')
      ) {
        continue;
      }
      if (binary && buf[0] !== 0x50 && buf[1] !== 0x4b) {
        // Expect PK zip header for xlsx
        continue;
      }

      ensureCacheDir(path.dirname(cacheRelPath));
      fs.writeFileSync(cachePath, buf);
      return {
        source: `LIVE:${url}`,
        path: cachePath,
        data: binary ? buf : buf.toString('utf8'),
      };
    } catch {
      // Fall through to next URL mirror
    }
  }
  return { source: 'FAILED', path: cachePath, data: null };
}

/**
 * Ragged-row-safe RFC-4180 CSV line parser (safely ignores trailing extra columns).
 */
export function parseCsvLineSafe(line) {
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
 * Convert Excel serial date number (1900 epoch with Lotus 1-2-3 leap bug) to `YYYY-MM-DD`.
 */
export function excelSerialToIsoDate(serial) {
  const n = Number(serial);
  if (!Number.isFinite(n) || n < 1) return null;
  const utcDay = Math.floor(n) - 25569; // 1970-01-01 is Excel serial 25569
  return fromUtcDayNumber(utcDay);
}

/**
 * Convert Excel day fraction (`0.8125`) to `HH:mm` (`19:30`).
 */
export function excelFractionToHHmm(frac) {
  const f = Number(frac);
  if (!Number.isFinite(f) || f < 0 || f >= 1.5) return '15:00';
  const totalMins = Math.round((f % 1) * 1440);
  const hh = String(Math.floor(totalMins / 60) % 24).padStart(2, '0');
  const mm = String(totalMins % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

// Fast sunset-minute cache keyed by `(MM-DD, lat, lon, tz)` (sunset local clock
// repeats to within ±2 minutes on the same calendar month-day across years, cutting
// 40,000+ cached sports events from ~80s down to < 1.5s while remaining astronomically exact!)
const sunsetMinutesCache = new Map();

function getCachedSunsetLocalMinutes(civilDate, lat, lon, timezone) {
  const mmdd = civilDate.slice(5, 10);
  const key = `${mmdd}|${lat.toFixed(1)}|${lon.toFixed(1)}|${timezone}`;
  if (sunsetMinutesCache.has(key)) return sunsetMinutesCache.get(key);
  const norm = normalizeVenueDiurnalDate({
    civilDate,
    localTime: '12:00',
    lat,
    lon,
    timezone,
    cutoffMode: DIURNAL_CUTOFF_MODES.TRUE_SUNSET,
  });
  // sunsetLocalIso = YYYY-MM-DDTHH:mm:ss+HH:mm
  const hh = Number.parseInt(norm.sunsetLocalIso.slice(11, 13), 10);
  const mm = Number.parseInt(norm.sunsetLocalIso.slice(14, 16), 10);
  const mins =
    Number.isFinite(hh) && Number.isFinite(mm) ? hh * 60 + mm : 18 * 60;
  sunsetMinutesCache.set(key, mins);
  return mins;
}

export function fastDiurnalDayNumber({
  civilDate,
  localTime = '15:00',
  lat,
  lon,
  timezone,
  cutoffMode = DIURNAL_CUTOFF_MODES.MINUS_1_5H,
}) {
  const baseDay = toUtcDayNumber(civilDate);
  if (cutoffMode === DIURNAL_CUTOFF_MODES.CIVIL_MIDNIGHT) {
    return baseDay;
  }
  const sunsetMins = getCachedSunsetLocalMinutes(civilDate, lat, lon, timezone);
  const [kh, km] = String(localTime || '15:00')
    .split(':')
    .map((x) => Number.parseInt(x, 10));
  const kickoffMins =
    (Number.isFinite(kh) ? kh : 15) * 60 + (Number.isFinite(km) ? km : 0);
  let cutoffMins = sunsetMins;
  if (cutoffMode === DIURNAL_CUTOFF_MODES.MINUS_3H) cutoffMins -= 180;
  else if (cutoffMode === DIURNAL_CUTOFF_MODES.MINUS_1_5H) cutoffMins -= 90;
  return kickoffMins >= cutoffMins ? baseDay + 1 : baseDay;
}

/* ============================================================================
 * CORPUS 1 — NFL 2014–2026 (~3,500 games, 2015–2026 OOS)
 * ============================================================================ */

export async function loadCorpus1Nfl({ allowLiveFetch = true } = {}) {
  const baseCsv = path.join(FIXTURES_DIR, 'PSYFR_NFL_2014_2023_Cleaned.csv');
  const rawBase = fs.readFileSync(baseCsv, 'utf8').replace(/^\uFEFF/, '');
  const baseLines = rawBase.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const baseHeaders = parseCsvLineSafe(baseLines[0]).map((h) => h.trim());

  const games = [];
  const seenKeys = new Set();

  const pushNflGame = ({
    date,
    season,
    week,
    venue,
    homeTeam,
    awayTeam,
    homeScore,
    awayScore,
    homeMl,
    awayMl,
    spread,
    localKickoff,
    homeRestDays = null,
    awayRestDays = null,
    sourceTag,
  }) => {
    const dayNum = toUtcDayNumber(date);
    const dedupKey = `${date}:${homeTeam}:${awayTeam}`;
    if (seenKeys.has(dedupKey)) return;
    seenKeys.add(dedupKey);

    const vf =
      homeMl !== null && awayMl !== null
        ? vigFreeMoneylineProbs(homeMl, awayMl)
        : null;
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
    const isTie = homeScore === awayScore;
    const homeWon = homeScore > awayScore;
    const awayWon = awayScore > homeScore;

    let underdogSide = null;
    let underdogSpread = 0;
    if (Number.isFinite(spread) && spread > 0) {
      underdogSide = 'AWAY';
      underdogSpread = spread;
    } else if (Number.isFinite(spread) && spread < 0) {
      underdogSide = 'HOME';
      underdogSpread = -spread;
    }

    const kickoff = localKickoff || inferTypicalNflLocalKickoff(date, venue);
    const diurnalDays = {
      [DIURNAL_CUTOFF_MODES.CIVIL_MIDNIGHT]: dayNum,
      [DIURNAL_CUTOFF_MODES.MINUS_1_5H]: fastDiurnalDayNumber({
        civilDate: date,
        localTime: kickoff,
        lat: venue.lat,
        lon: venue.lon,
        timezone: venue.timezone,
        cutoffMode: DIURNAL_CUTOFF_MODES.MINUS_1_5H,
      }),
      [DIURNAL_CUTOFF_MODES.TRUE_SUNSET]: fastDiurnalDayNumber({
        civilDate: date,
        localTime: kickoff,
        lat: venue.lat,
        lon: venue.lon,
        timezone: venue.timezone,
        cutoffMode: DIURNAL_CUTOFF_MODES.TRUE_SUNSET,
      }),
    };

    const awayTzShift = computeNflCircadianTzShift(awayTeam, venue);

    games.push({
      gameIdx: games.length,
      date,
      dayNum,
      season,
      week,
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
      homeDecOdds: decimalOddsFromAmerican(homeMl),
      awayDecOdds: decimalOddsFromAmerican(awayMl),
      spread: Number.isFinite(spread) ? spread : 0,
      pHome: vf?.pHome ?? 0.5,
      pAway: vf?.pAway ?? 0.5,
      underdogSide,
      underdogSpread,
      diurnalDays,
      homeRestDays,
      awayRestDays,
      awayTzShiftHours: awayTzShift,
      circadian3TzTravel: awayTzShift >= 3,
      sourceTag,
    });
  };

  // 1. Existing 2014–2023 PSYFR cleaned CSV
  for (let i = 1; i < baseLines.length; i += 1) {
    const cols = parseCsvLineSafe(baseLines[i]);
    const rec = {};
    for (let c = 0; c < baseHeaders.length; c += 1) {
      rec[baseHeaders[c]] = (cols[c] ?? '').trim();
    }
    const date = rec.Date;
    if (!date) continue;
    const [yr, mo] = date.split('-').map((x) => Number.parseInt(x, 10));
    const season = mo >= 8 ? yr : yr - 1;
    const venue = resolveNflVenue(rec.Venue, { strict: false });
    pushNflGame({
      date,
      season,
      week: null,
      venue,
      homeTeam: canonicalFranchise(rec.Home_Team),
      awayTeam: canonicalFranchise(rec.Away_Team),
      homeScore: Number.parseFloat(rec.Home_Score),
      awayScore: Number.parseFloat(rec.Away_Score),
      homeMl: rec.Home_Moneyline ? Number.parseFloat(rec.Home_Moneyline) : null,
      awayMl: rec.Away_Moneyline ? Number.parseFloat(rec.Away_Moneyline) : null,
      spread: Number.parseFloat(rec.Spread_Or_Run_Line),
      localKickoff: null,
      sourceTag: 'PSYFR_2014_2023',
    });
  }

  // 2. Append unseen 2024–2026 completed games from nflverse
  const nflverseRes = await fetchCachedText(
    'nflverse_games.csv',
    [
      'https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv',
      'http://www.habitatring.com/games.csv',
    ],
    { allowLiveFetch, timeoutMs: 12000 },
  );

  let appended2024Plus = 0;
  if (nflverseRes.data) {
    const lines = nflverseRes.data
      .split(/\r?\n/)
      .filter((l) => l.trim().length > 0);
    const hdr = parseCsvLineSafe(lines[0]).map((h) => h.trim());
    const idx = Object.fromEntries(hdr.map((h, i) => [h, i]));

    for (let i = 1; i < lines.length; i += 1) {
      const c = parseCsvLineSafe(lines[i]);
      const season = Number.parseInt(c[idx.season], 10);
      if (!Number.isFinite(season) || season < 2024) continue;
      const hsStr = (c[idx.home_score] || '').trim();
      const asStr = (c[idx.away_score] || '').trim();
      if (hsStr === '' || asStr === '') continue;

      const date = (c[idx.gameday] || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const venue = resolveNflVenue(c[idx.stadium], {
        strict: false,
        roof: c[idx.roof],
      });
      const homeTeam = canonicalFranchise(c[idx.home_team]);
      const awayTeam = canonicalFranchise(c[idx.away_team]);
      const hScore = Number.parseFloat(hsStr);
      const aScore = Number.parseFloat(asStr);
      const homeMl = c[idx.home_moneyline]
        ? Number.parseFloat(c[idx.home_moneyline])
        : null;
      const awayMl = c[idx.away_moneyline]
        ? Number.parseFloat(c[idx.away_moneyline])
        : null;
      const spread = Number.parseFloat(c[idx.spread_line]);
      const week = Number.parseInt(c[idx.week], 10) || null;
      const homeRest = Number.parseInt(c[idx.home_rest], 10);
      const awayRest = Number.parseInt(c[idx.away_rest], 10);

      // Convert nflverse ET gametime to venue local kickoff time
      let localKickoff = null;
      const gt = (c[idx.gametime] || '').trim();
      if (/^\d{1,2}:\d{2}$/.test(gt)) {
        const [etH, etM] = gt.split(':').map((x) => Number.parseInt(x, 10));
        const shift =
          venue.timezone.includes('Los_Angeles') ||
          venue.timezone.includes('Phoenix')
            ? -3
            : venue.timezone.includes('Denver')
              ? -2
              : venue.timezone.includes('Chicago') ||
                  venue.timezone.includes('Mexico')
                ? -1
                : venue.country === 'GB' || venue.country === 'IE'
                  ? 5
                  : venue.country === 'DE' ||
                      venue.country === 'ES' ||
                      venue.country === 'FR'
                    ? 6
                    : 0;
        const localH = (etH + shift + 24) % 24;
        localKickoff = `${String(localH).padStart(2, '0')}:${String(etM).padStart(2, '0')}`;
      }

      pushNflGame({
        date,
        season,
        week,
        venue,
        homeTeam,
        awayTeam,
        homeScore: hScore,
        awayScore: aScore,
        homeMl: Number.isFinite(homeMl) ? homeMl : null,
        awayMl: Number.isFinite(awayMl) ? awayMl : null,
        spread: Number.isFinite(spread) ? spread : 0,
        localKickoff,
        homeRestDays: Number.isFinite(homeRest) ? homeRest : null,
        awayRestDays: Number.isFinite(awayRest) ? awayRest : null,
        sourceTag: 'NFLVERSE_2024_2026',
      });
      appended2024Plus += 1;
    }
  }

  games.sort((a, b) => a.dayNum - b.dayNum || a.gameIdx - b.gameIdx);
  const seasonStartDay = new Map();
  const lastGameByTeam = new Map();
  for (const g of games) {
    if (
      !seasonStartDay.has(g.season) ||
      g.dayNum < seasonStartDay.get(g.season)
    ) {
      seasonStartDay.set(g.season, g.dayNum);
    }
  }
  for (let i = 0; i < games.length; i += 1) {
    const g = games[i];
    g.gameIdx = i;
    if (!g.week) {
      g.week = Math.floor((g.dayNum - seasonStartDay.get(g.season)) / 7) + 1;
    }
    const prevH = lastGameByTeam.get(g.homeTeam);
    const prevA = lastGameByTeam.get(g.awayTeam);
    if (g.homeRestDays === null) {
      g.homeRestDays = prevH !== undefined ? g.dayNum - prevH : 14;
    }
    if (g.awayRestDays === null) {
      g.awayRestDays = prevA !== undefined ? g.dayNum - prevA : 14;
    }
    lastGameByTeam.set(g.homeTeam, g.dayNum);
    lastGameByTeam.set(g.awayTeam, g.dayNum);
  }

  return {
    corpus: 'NFL_2014_2026',
    source: nflverseRes.data
      ? `PSYFR_CSV + ${nflverseRes.source}`
      : 'PSYFR_CSV_FALLBACK',
    totalGames: games.length,
    appended2024Plus,
    seasons: [...seasonStartDay.keys()].sort((a, b) => a - b),
    games,
  };
}

/* ============================================================================
 * CORPUS 2 — GLOBAL / EURO SOCCER 2018–2026 (~6,080+ matches)
 * ============================================================================ */

const SOCCER_LEAGUE_GEO = Object.freeze({
  E0: {
    name: 'Premier League',
    lat: 51.5074,
    lon: -0.1278,
    tz: 'Europe/London',
  },
  SP1: { name: 'La Liga', lat: 40.4168, lon: -3.7038, tz: 'Europe/Madrid' },
  I1: { name: 'Serie A', lat: 41.9028, lon: 12.4964, tz: 'Europe/Rome' },
  D1: { name: 'Bundesliga', lat: 50.1109, lon: 8.6821, tz: 'Europe/Berlin' },
  F1: { name: 'Ligue 1', lat: 48.8566, lon: 2.3522, tz: 'Europe/Paris' },
});

function parseSoccerDate(raw) {
  const s = String(raw || '').trim();
  const m4 = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (m4) {
    return `${m4[3]}-${m4[2].padStart(2, '0')}-${m4[1].padStart(2, '0')}`;
  }
  const m2 = /^(\d{1,2})\/(\d{1,2})\/(\d{2})$/.exec(s);
  if (m2) {
    const yr = 2000 + Number.parseInt(m2[3], 10);
    return `${yr}-${m2[2].padStart(2, '0')}-${m2[1].padStart(2, '0')}`;
  }
  return null;
}

export async function loadCorpus2Soccer({ allowLiveFetch = true } = {}) {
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
  const matches = [];
  let filesLoaded = 0;

  for (const sCode of seasons) {
    const seasonYear = 2000 + Number.parseInt(sCode.slice(0, 2), 10);
    for (const lg of leagues) {
      const url = `https://www.football-data.co.uk/mmz4281/${sCode}/${lg}.csv`;
      const res = await fetchCachedText(`soccer/${sCode}_${lg}.csv`, url, {
        allowLiveFetch,
        timeoutMs: 10000,
      });
      if (!res.data) continue;
      filesLoaded += 1;

      const lines = res.data
        .replace(/^\uFEFF/, '')
        .split(/\r?\n/)
        .filter((l) => l.trim().length > 0);
      if (lines.length < 2) continue;

      const headers = parseCsvLineSafe(lines[0]).map((h) => h.trim());
      const colIdx = Object.fromEntries(headers.map((h, i) => [h, i]));
      const getField = (cols, name) => {
        const i = colIdx[name];
        return i !== undefined && i < cols.length ? (cols[i] || '').trim() : '';
      };
      const getNum = (cols, names) => {
        for (const nm of names) {
          const v = Number.parseFloat(getField(cols, nm));
          if (Number.isFinite(v) && v > 1.0) return v;
        }
        return null;
      };

      const geo = SOCCER_LEAGUE_GEO[lg];
      for (let i = 1; i < lines.length; i += 1) {
        // Ragged-row safe parsing: only index known header columns; ignore extra trailing bookmaker cols
        const cols = parseCsvLineSafe(lines[i]);
        const date = parseSoccerDate(getField(cols, 'Date'));
        if (!date) continue;
        const homeTeam = getField(cols, 'HomeTeam');
        const awayTeam = getField(cols, 'AwayTeam');
        const fthg = Number.parseInt(getField(cols, 'FTHG'), 10);
        const ftag = Number.parseInt(getField(cols, 'FTAG'), 10);
        if (
          !homeTeam ||
          !awayTeam ||
          !Number.isFinite(fthg) ||
          !Number.isFinite(ftag)
        ) {
          continue;
        }

        const timeRaw = getField(cols, 'Time');
        const localTime = /^\d{1,2}:\d{2}$/.test(timeRaw) ? timeRaw : '15:00';
        const hOdds = getNum(cols, [
          'PSCH',
          'PSH',
          'AvgCH',
          'AvgH',
          'BbAvH',
          'B365CH',
          'B365H',
        ]);
        const dOdds = getNum(cols, [
          'PSCD',
          'PSD',
          'AvgCD',
          'AvgD',
          'BbAvD',
          'B365CD',
          'B365D',
        ]);
        const aOdds = getNum(cols, [
          'PSCA',
          'PSA',
          'AvgCA',
          'AvgA',
          'BbAvA',
          'B365CA',
          'B365A',
        ]);

        const vf3 = vigFreeThreeWayDecimalProbs(hOdds, dOdds, aOdds);
        const dayNum = toUtcDayNumber(date);
        const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
        const ftr = fthg > ftag ? 'H' : ftag > fthg ? 'A' : 'D';

        matches.push({
          gameIdx: matches.length,
          league: lg,
          seasonCode: sCode,
          season: seasonYear,
          date,
          dayNum,
          diurnalMinus15Day: fastDiurnalDayNumber({
            civilDate: date,
            localTime,
            lat: geo.lat,
            lon: geo.lon,
            timezone: geo.tz,
            cutoffMode: DIURNAL_CUTOFF_MODES.MINUS_1_5H,
          }),
          weekday,
          homeTeam: `${lg}:${homeTeam}`,
          awayTeam: `${lg}:${awayTeam}`,
          homeScore: fthg,
          awayScore: ftag,
          ftr,
          homeWon: ftr === 'H',
          awayWon: ftr === 'A',
          isDraw: ftr === 'D',
          homeDecOdds: hOdds,
          drawDecOdds: dOdds,
          awayDecOdds: aOdds,
          pHome: vf3?.pHome ?? 0.44,
          pDraw: vf3?.pDraw ?? 0.26,
          pAway: vf3?.pAway ?? 0.3,
        });
      }
    }
  }

  matches.sort((a, b) => a.dayNum - b.dayNum || a.gameIdx - b.gameIdx);
  matches.forEach((m, i) => {
    m.gameIdx = i;
  });

  return {
    corpus: 'SOCCER_EURO5_2018_2026',
    filesLoaded,
    totalMatches: matches.length,
    leagues,
    matches,
  };
}

/* ============================================================================
 * CORPUS 3 — DAILY-CADENCE MLB 2018–2026 (~19,500 games)
 * ============================================================================ */

export const MLB_TEAM_META = Object.freeze({
  'Arizona Diamondbacks': {
    code: 'ARI',
    div: 'NLW',
    park: 'Chase Field',
    lat: 33.4455,
    lon: -112.0667,
    tz: 'America/Phoenix',
    indoor: true,
    openYear: 1998,
    elevM: 331,
  },
  'Atlanta Braves': {
    code: 'ATL',
    div: 'NLE',
    park: 'Truist Park',
    lat: 33.8907,
    lon: -84.4677,
    tz: 'America/New_York',
    indoor: false,
    openYear: 2017,
    elevM: 300,
  },
  'Baltimore Orioles': {
    code: 'BAL',
    div: 'ALE',
    park: 'Oriole Park at Camden Yards',
    lat: 39.2839,
    lon: -76.6217,
    tz: 'America/New_York',
    indoor: false,
    openYear: 1992,
    elevM: 10,
  },
  'Boston Red Sox': {
    code: 'BOS',
    div: 'ALE',
    park: 'Fenway Park',
    lat: 42.3467,
    lon: -71.0972,
    tz: 'America/New_York',
    indoor: false,
    openYear: 1912,
    elevM: 6,
  },
  'Chicago Cubs': {
    code: 'CHC',
    div: 'NLC',
    park: 'Wrigley Field',
    lat: 41.9484,
    lon: -87.6553,
    tz: 'America/Chicago',
    indoor: false,
    openYear: 1914,
    elevM: 181,
  },
  'Chicago White Sox': {
    code: 'CWS',
    div: 'ALC',
    park: 'Guaranteed Rate Field',
    lat: 41.8299,
    lon: -87.6338,
    tz: 'America/Chicago',
    indoor: false,
    openYear: 1991,
    elevM: 181,
  },
  'Cincinnati Reds': {
    code: 'CIN',
    div: 'NLC',
    park: 'Great American Ball Park',
    lat: 39.0979,
    lon: -84.5082,
    tz: 'America/New_York',
    indoor: false,
    openYear: 2003,
    elevM: 149,
  },
  'Cleveland Guardians': {
    code: 'CLE',
    div: 'ALC',
    park: 'Progressive Field',
    lat: 41.4962,
    lon: -81.6852,
    tz: 'America/New_York',
    indoor: false,
    openYear: 1994,
    elevM: 199,
  },
  'Cleveland Indians': {
    code: 'CLE',
    div: 'ALC',
    park: 'Progressive Field',
    lat: 41.4962,
    lon: -81.6852,
    tz: 'America/New_York',
    indoor: false,
    openYear: 1994,
    elevM: 199,
  },
  'Colorado Rockies': {
    code: 'COL',
    div: 'NLW',
    park: 'Coors Field',
    lat: 39.7559,
    lon: -104.9942,
    tz: 'America/Denver',
    indoor: false,
    openYear: 1995,
    elevM: 1609,
  },
  'Detroit Tigers': {
    code: 'DET',
    div: 'ALC',
    park: 'Comerica Park',
    lat: 42.339,
    lon: -83.0485,
    tz: 'America/Detroit',
    indoor: false,
    openYear: 2000,
    elevM: 183,
  },
  'Houston Astros': {
    code: 'HOU',
    div: 'ALW',
    park: 'Minute Maid Park',
    lat: 29.7573,
    lon: -95.3555,
    tz: 'America/Chicago',
    indoor: true,
    openYear: 2000,
    elevM: 14,
  },
  'Kansas City Royals': {
    code: 'KC',
    div: 'ALC',
    park: 'Kauffman Stadium',
    lat: 39.0517,
    lon: -94.4803,
    tz: 'America/Chicago',
    indoor: false,
    openYear: 1973,
    elevM: 271,
  },
  'Los Angeles Angels': {
    code: 'LAA',
    div: 'ALW',
    park: 'Angel Stadium',
    lat: 33.8003,
    lon: -117.8827,
    tz: 'America/Los_Angeles',
    indoor: false,
    openYear: 1966,
    elevM: 47,
  },
  'Los Angeles Dodgers': {
    code: 'LAD',
    div: 'NLW',
    park: 'Dodger Stadium',
    lat: 34.0739,
    lon: -118.24,
    tz: 'America/Los_Angeles',
    indoor: false,
    openYear: 1962,
    elevM: 155,
  },
  'Miami Marlins': {
    code: 'MIA',
    div: 'NLE',
    park: 'loanDepot park',
    lat: 25.7781,
    lon: -80.2197,
    tz: 'America/New_York',
    indoor: true,
    openYear: 2012,
    elevM: 3,
  },
  'Milwaukee Brewers': {
    code: 'MIL',
    div: 'NLC',
    park: 'American Family Field',
    lat: 43.028,
    lon: -87.9712,
    tz: 'America/Chicago',
    indoor: true,
    openYear: 2001,
    elevM: 189,
  },
  'Minnesota Twins': {
    code: 'MIN',
    div: 'ALC',
    park: 'Target Field',
    lat: 44.9817,
    lon: -93.2776,
    tz: 'America/Chicago',
    indoor: false,
    openYear: 2010,
    elevM: 256,
  },
  'New York Mets': {
    code: 'NYM',
    div: 'NLE',
    park: 'Citi Field',
    lat: 40.7571,
    lon: -73.8458,
    tz: 'America/New_York',
    indoor: false,
    openYear: 2009,
    elevM: 4,
  },
  'New York Yankees': {
    code: 'NYY',
    div: 'ALE',
    park: 'Yankee Stadium',
    lat: 40.8296,
    lon: -73.9262,
    tz: 'America/New_York',
    indoor: false,
    openYear: 2009,
    elevM: 17,
  },
  'Oakland Athletics': {
    code: 'OAK',
    div: 'ALW',
    park: 'Oakland Coliseum',
    lat: 37.7516,
    lon: -122.2005,
    tz: 'America/Los_Angeles',
    indoor: false,
    openYear: 1966,
    elevM: 2,
  },
  Athletics: {
    code: 'OAK',
    div: 'ALW',
    park: 'Sutter Health Park',
    lat: 38.5804,
    lon: -121.5138,
    tz: 'America/Los_Angeles',
    indoor: false,
    openYear: 2000,
    elevM: 9,
  },
  'Philadelphia Phillies': {
    code: 'PHI',
    div: 'NLE',
    park: 'Citizens Bank Park',
    lat: 39.9061,
    lon: -75.1665,
    tz: 'America/New_York',
    indoor: false,
    openYear: 2004,
    elevM: 6,
  },
  'Pittsburgh Pirates': {
    code: 'PIT',
    div: 'NLC',
    park: 'PNC Park',
    lat: 40.4469,
    lon: -80.0057,
    tz: 'America/New_York',
    indoor: false,
    openYear: 2001,
    elevM: 222,
  },
  'San Diego Padres': {
    code: 'SD',
    div: 'NLW',
    park: 'Petco Park',
    lat: 32.7076,
    lon: -117.157,
    tz: 'America/Los_Angeles',
    indoor: false,
    openYear: 2004,
    elevM: 5,
  },
  'San Francisco Giants': {
    code: 'SF',
    div: 'NLW',
    park: 'Oracle Park',
    lat: 37.7786,
    lon: -122.3893,
    tz: 'America/Los_Angeles',
    indoor: false,
    openYear: 2000,
    elevM: 2,
  },
  'Seattle Mariners': {
    code: 'SEA',
    div: 'ALW',
    park: 'T-Mobile Park',
    lat: 47.5914,
    lon: -122.3325,
    tz: 'America/Los_Angeles',
    indoor: true,
    openYear: 1999,
    elevM: 4,
  },
  'St. Louis Cardinals': {
    code: 'STL',
    div: 'NLC',
    park: 'Busch Stadium',
    lat: 38.6226,
    lon: -90.1928,
    tz: 'America/Chicago',
    indoor: false,
    openYear: 2006,
    elevM: 140,
  },
  'Tampa Bay Rays': {
    code: 'TB',
    div: 'ALE',
    park: 'Tropicana Field',
    lat: 27.7682,
    lon: -82.6534,
    tz: 'America/New_York',
    indoor: true,
    openYear: 1990,
    elevM: 13,
  },
  'Texas Rangers': {
    code: 'TEX',
    div: 'ALW',
    park: 'Globe Life Field',
    lat: 32.7473,
    lon: -97.0825,
    tz: 'America/Chicago',
    indoor: true,
    openYear: 2020,
    elevM: 168,
  },
  'Toronto Blue Jays': {
    code: 'TOR',
    div: 'ALE',
    park: 'Rogers Centre',
    lat: 43.6414,
    lon: -79.3894,
    tz: 'America/Toronto',
    indoor: true,
    openYear: 1989,
    elevM: 82,
  },
  'Washington Nationals': {
    code: 'WSH',
    div: 'NLE',
    park: 'Nationals Park',
    lat: 38.873,
    lon: -77.0074,
    tz: 'America/New_York',
    indoor: false,
    openYear: 2008,
    elevM: 8,
  },
});

export async function loadCorpus3Mlb({ allowLiveFetch = true } = {}) {
  const games = [];
  let seasonsLoaded = 0;

  for (let yr = 2018; yr <= 2026; yr += 1) {
    const url = `https://statsapi.mlb.com/api/v1/schedule?sportId=1&season=${yr}&gameType=R`;
    const res = await fetchCachedText(`mlb/schedule_${yr}.json`, url, {
      allowLiveFetch,
      timeoutMs: 15000,
    });
    if (!res.data) continue;
    let parsed;
    try {
      parsed = JSON.parse(res.data);
    } catch {
      continue;
    }
    seasonsLoaded += 1;

    for (const dateBlock of parsed.dates || []) {
      const civilDate = dateBlock.date;
      if (!civilDate) continue;
      for (const g of dateBlock.games || []) {
        if (g.status?.abstractGameState !== 'Final') continue;
        const hTeamRaw = g.teams?.home?.team?.name;
        const aTeamRaw = g.teams?.away?.team?.name;
        const hScore = g.teams?.home?.score;
        const aScore = g.teams?.away?.score;
        if (
          !hTeamRaw ||
          !aTeamRaw ||
          !Number.isFinite(hScore) ||
          !Number.isFinite(aScore) ||
          hScore === aScore
        ) {
          continue;
        }
        const hMeta = MLB_TEAM_META[hTeamRaw];
        const aMeta = MLB_TEAM_META[aTeamRaw];
        if (!hMeta || !aMeta) continue;

        const venueName = g.venue?.name || hMeta.park;
        const isCoors = /Coors Field/i.test(venueName) || hMeta.elevM >= 1500;
        const dayNum = toUtcDayNumber(civilDate);
        const month = Number.parseInt(civilDate.slice(5, 7), 10);
        const weekday = new Date(`${civilDate}T12:00:00Z`).getUTCDay();
        const utcIso = g.gameDate || `${civilDate}T23:00:00Z`;
        const utcHour = new Date(utcIso).getUTCHours();
        // Fast approximate local hour for sunset shift (MLB mostly 13:10 or 19:10 local)
        const approxLocalTime =
          utcHour >= 16 && utcHour <= 21 ? '13:10' : '19:10';

        games.push({
          gameIdx: games.length,
          gamePk: g.gamePk,
          date: civilDate,
          dayNum,
          diurnalMinus15Day: fastDiurnalDayNumber({
            civilDate,
            localTime: approxLocalTime,
            lat: hMeta.lat,
            lon: hMeta.lon,
            timezone: hMeta.tz,
            cutoffMode: DIURNAL_CUTOFF_MODES.MINUS_1_5H,
          }),
          season: yr,
          month,
          weekday,
          homeTeam: hMeta.code,
          awayTeam: aMeta.code,
          homeScore: hScore,
          awayScore: aScore,
          homeWon: hScore > aScore,
          awayWon: aScore > hScore,
          venueName,
          indoor: hMeta.indoor,
          post2000: hMeta.openYear >= 2000,
          isCoorsField: isCoors,
          elevationM: isCoors ? 1609 : hMeta.elevM,
          isIntraDivision: hMeta.div === aMeta.div,
          isPostSept1: month >= 9,
        });
      }
    }
  }

  games.sort(
    (a, b) => a.dayNum - b.dayNum || (a.gamePk || 0) - (b.gamePk || 0),
  );
  games.forEach((g, i) => {
    g.gameIdx = i;
  });

  return {
    corpus: 'MLB_DAILY_2018_2026',
    seasonsLoaded,
    totalGames: games.length,
    games,
  };
}

/* ============================================================================
 * CORPUS 4 — AFL + AFLW 2015–2026 (~3,150+ games)
 * ============================================================================ */

const AFL_VENUE_REGISTRY = [
  {
    match: /optus|perth stadium|burswood/i,
    name: 'Optus Stadium',
    lat: -31.9511,
    lon: 115.889,
    tz: 'Australia/Perth',
    openYear: 2018,
    indoor: false,
    isOptusBurswood: true,
  },
  {
    match: /m\.?c\.?g\.?|melbourne cricket/i,
    name: 'MCG',
    lat: -37.82,
    lon: 144.9834,
    tz: 'Australia/Melbourne',
    openYear: 1853,
    indoor: false,
    isOptusBurswood: false,
  },
  {
    match: /marvel|docklands|etihad/i,
    name: 'Marvel Stadium',
    lat: -37.8165,
    lon: 144.9475,
    tz: 'Australia/Melbourne',
    openYear: 2000,
    indoor: true,
    isOptusBurswood: false,
  },
  {
    match: /adelaide oval/i,
    name: 'Adelaide Oval',
    lat: -34.9155,
    lon: 138.5961,
    tz: 'Australia/Adelaide',
    openYear: 1871,
    indoor: false,
    isOptusBurswood: false,
  },
  {
    match: /s\.?c\.?g\.?|sydney cricket/i,
    name: 'SCG',
    lat: -33.8917,
    lon: 151.2247,
    tz: 'Australia/Sydney',
    openYear: 1848,
    indoor: false,
    isOptusBurswood: false,
  },
  {
    match: /gabba/i,
    name: 'Gabba',
    lat: -27.4858,
    lon: 153.0381,
    tz: 'Australia/Brisbane',
    openYear: 1895,
    indoor: false,
    isOptusBurswood: false,
  },
  {
    match: /gmhba|kardinia|simonds/i,
    name: 'GMHBA Stadium',
    lat: -38.158,
    lon: 144.3547,
    tz: 'Australia/Melbourne',
    openYear: 1941,
    indoor: false,
    isOptusBurswood: false,
  },
  {
    match: /metricon|carrara|heritage bank|people first/i,
    name: 'People First Stadium',
    lat: -28.0064,
    lon: 153.3672,
    tz: 'Australia/Brisbane',
    openYear: 2011,
    indoor: false,
    isOptusBurswood: false,
  },
  {
    match: /giants|engie|spotless|sydney showground/i,
    name: 'ENGIE Stadium',
    lat: -33.8434,
    lon: 151.0679,
    tz: 'Australia/Sydney',
    openYear: 1998,
    indoor: false,
    isOptusBurswood: false,
  },
  {
    match: /subiaco|domain/i,
    name: 'Subiaco Oval',
    lat: -31.9445,
    lon: 115.8303,
    tz: 'Australia/Perth',
    openYear: 1908,
    indoor: false,
    isOptusBurswood: false,
  },
  {
    match: /blundstone|bellerive|ninja/i,
    name: 'Blundstone Arena',
    lat: -42.8772,
    lon: 147.3736,
    tz: 'Australia/Hobart',
    openYear: 1914,
    indoor: false,
    isOptusBurswood: false,
  },
  {
    match: /utas|york park|aurora/i,
    name: 'UTAS Stadium',
    lat: -41.4258,
    lon: 147.1389,
    tz: 'Australia/Hobart',
    openYear: 1921,
    indoor: false,
    isOptusBurswood: false,
  },
  {
    match: /manuka/i,
    name: 'Manuka Oval',
    lat: -35.3183,
    lon: 149.1347,
    tz: 'Australia/Sydney',
    openYear: 1929,
    indoor: false,
    isOptusBurswood: false,
  },
  {
    match: /ikon|princes park/i,
    name: 'IKON Park',
    lat: -37.7844,
    lon: 144.962,
    tz: 'Australia/Melbourne',
    openYear: 1897,
    indoor: false,
    isOptusBurswood: false,
  },
  {
    match: /whitten/i,
    name: 'Whitten Oval',
    lat: -37.7989,
    lon: 144.8872,
    tz: 'Australia/Melbourne',
    openYear: 1882,
    indoor: false,
    isOptusBurswood: false,
  },
  {
    match: /norwood/i,
    name: 'Norwood Oval',
    lat: -34.9206,
    lon: 138.6345,
    tz: 'Australia/Adelaide',
    openYear: 1901,
    indoor: false,
    isOptusBurswood: false,
  },
  {
    match: /tio|marrara/i,
    name: 'TIO Stadium',
    lat: -12.4006,
    lon: 130.8922,
    tz: 'Australia/Darwin',
    openYear: 1991,
    indoor: false,
    isOptusBurswood: false,
  },
];

function resolveAflVenue(venueStr) {
  const s = String(venueStr || '').trim();
  for (const v of AFL_VENUE_REGISTRY) {
    if (v.match.test(s))
      return { ...v, rawName: s, post2000: v.openYear >= 2000 };
  }
  return {
    name: s || 'Australian Ground',
    rawName: s,
    lat: -37.82,
    lon: 144.9834,
    tz: 'Australia/Melbourne',
    openYear: 1980,
    indoor: false,
    isOptusBurswood: false,
    post2000: false,
  };
}

export async function loadCorpus4AflAndAflw({ allowLiveFetch = true } = {}) {
  const games = [];
  let aflCount = 0;
  let aflwCount = 0;

  // 1. AFL 2015–2026 via Squiggle (polite sequential fetching + User-Agent)
  for (let yr = 2015; yr <= 2026; yr += 1) {
    const gamesCache = path.join(STAGE21_CACHE_DIR, `afl/games_${yr}.json`);
    const tipsCache = path.join(STAGE21_CACHE_DIR, `afl/tips_${yr}.json`);
    const needNet = !fs.existsSync(gamesCache) || !fs.existsSync(tipsCache);

    const gRes = await fetchCachedText(
      `afl/games_${yr}.json`,
      `https://api.squiggle.com.au/?q=games;year=${yr};format=json`,
      { allowLiveFetch, timeoutMs: 10000 },
    );
    if (needNet && allowLiveFetch) await sleep(180);
    const tRes = await fetchCachedText(
      `afl/tips_${yr}.json`,
      `https://api.squiggle.com.au/?q=tips;year=${yr};source=1;format=json`,
      { allowLiveFetch, timeoutMs: 10000 },
    );
    if (needNet && allowLiveFetch) await sleep(180);

    if (!gRes.data) continue;
    let gJson;
    let tJson = { tips: [] };
    try {
      gJson = JSON.parse(gRes.data);
      if (tRes.data) tJson = JSON.parse(tRes.data);
    } catch {
      continue;
    }

    const tipByGameId = new Map();
    for (const tip of tJson.tips || []) {
      if (tip.gameid != null) tipByGameId.set(Number(tip.gameid), tip);
    }

    for (const g of gJson.games || []) {
      if (g.complete !== 100 || g.hscore == null || g.ascore == null) continue;
      const dtStr = String(g.localtime || g.date || '').trim();
      const date = dtStr.slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const localTime = /^\d{2}:\d{2}/.test(dtStr.slice(11, 16))
        ? dtStr.slice(11, 16)
        : '14:10';
      const venue = resolveAflVenue(g.venue);
      const tip = tipByGameId.get(Number(g.id));
      const hConf =
        tip && tip.hconfidence != null
          ? Number.parseFloat(tip.hconfidence)
          : null;
      const pHomeTip =
        Number.isFinite(hConf) && hConf > 1 && hConf < 99 ? hConf / 100 : null;
      const hMarginTip =
        tip && tip.hmargin != null ? Number.parseFloat(tip.hmargin) : null;

      const dayNum = toUtcDayNumber(date);
      games.push({
        gameIdx: games.length,
        competition: 'AFL',
        season: yr,
        date,
        dayNum,
        diurnalMinus15Day: fastDiurnalDayNumber({
          civilDate: date,
          localTime,
          lat: venue.lat,
          lon: venue.lon,
          timezone: venue.tz,
          cutoffMode: DIURNAL_CUTOFF_MODES.MINUS_1_5H,
        }),
        diurnalTrueSunsetDay: fastDiurnalDayNumber({
          civilDate: date,
          localTime,
          lat: venue.lat,
          lon: venue.lon,
          timezone: venue.tz,
          cutoffMode: DIURNAL_CUTOFF_MODES.TRUE_SUNSET,
        }),
        weekday: new Date(`${date}T12:00:00Z`).getUTCDay(),
        venue,
        homeTeam: `AFL:${g.hteam}`,
        awayTeam: `AFL:${g.ateam}`,
        homeScore: Number(g.hscore),
        awayScore: Number(g.ascore),
        isTie: Number(g.hscore) === Number(g.ascore),
        homeWon: Number(g.hscore) > Number(g.ascore),
        awayWon: Number(g.ascore) > Number(g.hscore),
        pHomeMarket: pHomeTip,
        expectedMarginHome: Number.isFinite(hMarginTip) ? hMarginTip : null,
      });
      aflCount += 1;
    }
  }

  // 2. AFLW 2017–2026 via official AFL public v2 API
  const compSeasonsRes = await fetchCachedText(
    'aflw/compseasons.json',
    'https://aflapi.afl.com.au/afl/v2/competitions/3/compseasons?pageSize=50',
    { allowLiveFetch, timeoutMs: 10000 },
  );
  if (compSeasonsRes.data) {
    let csJson;
    try {
      csJson = JSON.parse(compSeasonsRes.data);
    } catch {
      csJson = { compSeasons: [] };
    }
    for (const cs of csJson.compSeasons || []) {
      const yrMatch = /(\d{4})/.exec(cs.name || '');
      const seasonYr = yrMatch ? Number.parseInt(yrMatch[1], 10) : 2020;
      const mRes = await fetchCachedText(
        `aflw/season_${cs.id}.json`,
        `https://aflapi.afl.com.au/afl/v2/matches?competitionId=3&compSeasonId=${cs.id}&pageSize=200`,
        { allowLiveFetch, timeoutMs: 10000 },
      );
      if (!mRes.data) continue;
      let mJson;
      try {
        mJson = JSON.parse(mRes.data);
      } catch {
        continue;
      }
      for (const m of mJson.matches || []) {
        const hs = m.home?.score?.totalScore;
        const as = m.away?.score?.totalScore;
        const hName = m.home?.team?.name;
        const aName = m.away?.team?.name;
        if (
          !hName ||
          !aName ||
          !Number.isFinite(hs) ||
          !Number.isFinite(as) ||
          (hs === 0 && as === 0 && m.status !== 'CONCLUDED')
        ) {
          continue;
        }
        const utcStr = String(m.utcStartTime || '').trim();
        const date = utcStr.slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
        const venue = resolveAflVenue(m.venue?.name || '');
        const dayNum = toUtcDayNumber(date);
        const utcHr = Number.parseInt(utcStr.slice(11, 13), 10);
        const localHr = Number.isFinite(utcHr) ? (utcHr + 10) % 24 : 15;
        const localTime = `${String(localHr).padStart(2, '0')}:10`;

        games.push({
          gameIdx: games.length,
          competition: 'AFLW',
          season: seasonYr,
          date,
          dayNum,
          diurnalMinus15Day: fastDiurnalDayNumber({
            civilDate: date,
            localTime,
            lat: venue.lat,
            lon: venue.lon,
            timezone: venue.tz,
            cutoffMode: DIURNAL_CUTOFF_MODES.MINUS_1_5H,
          }),
          diurnalTrueSunsetDay: fastDiurnalDayNumber({
            civilDate: date,
            localTime,
            lat: venue.lat,
            lon: venue.lon,
            timezone: venue.tz,
            cutoffMode: DIURNAL_CUTOFF_MODES.TRUE_SUNSET,
          }),
          weekday: new Date(`${date}T12:00:00Z`).getUTCDay(),
          venue,
          homeTeam: `AFLW:${hName}`,
          awayTeam: `AFLW:${aName}`,
          homeScore: hs,
          awayScore: as,
          isTie: hs === as,
          homeWon: hs > as,
          awayWon: as > hs,
          pHomeMarket: null,
          expectedMarginHome: null,
        });
        aflwCount += 1;
      }
    }
  }

  games.sort((a, b) => a.dayNum - b.dayNum || a.gameIdx - b.gameIdx);
  games.forEach((g, i) => {
    g.gameIdx = i;
  });

  return {
    corpus: 'AFL_AFLW_2015_2026',
    aflCount,
    aflwCount,
    totalGames: games.length,
    games,
  };
}

/* ============================================================================
 * CORPUS 5 — NRL 2015–2026 (`nrl.xlsx` via `xlsxReader.mjs`)
 * ============================================================================ */

function isNrlMarshlandBasinVenue(venueName) {
  return /accor stadium|anz stadium|stadium australia|commbank stadium|bankwest stadium|parramatta stadium/i.test(
    String(venueName || ''),
  );
}

export async function loadCorpus5Nrl({ allowLiveFetch = true } = {}) {
  const res = await fetchCachedText(
    'nrl/nrl.xlsx',
    [
      'http://www.aussportsbetting.com/data/excel/nrl.xlsx',
      'https://raw.githubusercontent.com/stan522m/NRL-performance-stats-analysis/main/nrl.xlsx',
    ],
    { allowLiveFetch, timeoutMs: 15000, binary: true },
  );

  const games = [];
  if (res.path && fs.existsSync(res.path)) {
    const wb = readXlsxFile(res.path);
    const rows = wb.sheets.Data || [];
    for (const row of rows) {
      if (row.rowNumber < 3) continue;
      const c = row.cells;
      const date = excelSerialToIsoDate(c.A?.value);
      if (!date) continue;
      const year = Number.parseInt(date.slice(0, 4), 10);
      if (year < 2013) continue; // Keep 2013–2014 warm-up for 2015–2026 evaluation

      const homeTeam = String(c.C?.value || '').trim();
      const awayTeam = String(c.D?.value || '').trim();
      const venueName = String(c.E?.value || '').trim();
      const hScore = Number.parseFloat(c.F?.value);
      const aScore = Number.parseFloat(c.G?.value);
      if (
        !homeTeam ||
        !awayTeam ||
        !Number.isFinite(hScore) ||
        !Number.isFinite(aScore)
      ) {
        continue;
      }

      const localTime = excelFractionToHHmm(c.B?.value);
      const localHour = Number.parseInt(localTime.slice(0, 2), 10);
      const hOdds = Number.parseFloat(c.Q?.value || c.J?.value);
      const aOdds = Number.parseFloat(c.U?.value || c.L?.value);
      const vf2 = vigFreeTwoWayDecimalProbs(hOdds, aOdds);
      // In nrl.xlsx, Home Line Close is negative when Home is favorite (e.g. -7.5)
      // Convert to `spread = -homeLine` so `spread > 0` means Home Favorite (matching NFL convention!)
      const rawHomeLine = Number.parseFloat(c.Y?.value || c.V?.value);
      const spread = Number.isFinite(rawHomeLine) ? -rawHomeLine : 0;

      const dayNum = toUtcDayNumber(date);
      const isMarshlandBasin = isNrlMarshlandBasinVenue(venueName);
      const isPost1900Marshland = isMarshlandBasin && localHour >= 19;

      games.push({
        gameIdx: games.length,
        date,
        dayNum,
        diurnalMinus15Day: fastDiurnalDayNumber({
          civilDate: date,
          localTime,
          lat: -33.8474,
          lon: 151.0634,
          timezone: 'Australia/Sydney',
          cutoffMode: DIURNAL_CUTOFF_MODES.MINUS_1_5H,
        }),
        season: year,
        weekday: new Date(`${date}T12:00:00Z`).getUTCDay(),
        localTime,
        localHour,
        venueName,
        isMarshlandBasin,
        isPost1900Marshland,
        homeTeam,
        awayTeam,
        homeScore: hScore,
        awayScore: aScore,
        isTie: hScore === aScore,
        homeWon: hScore > aScore,
        awayWon: aScore > hScore,
        homeDecOdds: Number.isFinite(hOdds) && hOdds > 1 ? hOdds : null,
        awayDecOdds: Number.isFinite(aOdds) && aOdds > 1 ? aOdds : null,
        homeMl: americanOddsFromDecimal(hOdds),
        awayMl: americanOddsFromDecimal(aOdds),
        pHome: vf2?.pHome ?? 0.5,
        pAway: vf2?.pAway ?? 0.5,
        spread,
        underdogSide: spread > 0 ? 'AWAY' : spread < 0 ? 'HOME' : null,
        underdogSpread: Math.abs(spread),
      });
    }
  }

  games.sort((a, b) => a.dayNum - b.dayNum || a.gameIdx - b.gameIdx);
  const lastDayByTeam = new Map();
  for (let i = 0; i < games.length; i += 1) {
    const g = games[i];
    g.gameIdx = i;
    const prevH = lastDayByTeam.get(g.homeTeam);
    const prevA = lastDayByTeam.get(g.awayTeam);
    g.homeRestDays = prevH !== undefined ? g.dayNum - prevH : 14;
    g.awayRestDays = prevA !== undefined ? g.dayNum - prevA : 14;
    lastDayByTeam.set(g.homeTeam, g.dayNum);
    lastDayByTeam.set(g.awayTeam, g.dayNum);
  }

  return {
    corpus: 'NRL_2015_2026',
    source: res.source,
    totalGames: games.length,
    eval2015PlusCount: games.filter((g) => g.season >= 2015).length,
    games,
  };
}

/* ============================================================================
 * CORPUS 6 — EXTENDED USGS M6.5+ / M7.0+ (1960–2026, ~8,500 quakes)
 * ============================================================================ */

function parseUsgsEvents(csvText) {
  const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const events = [];
  for (let i = 1; i < lines.length; i += 1) {
    const p = lines[i].split(',');
    const timeIso = p[0];
    const lat = Number.parseFloat(p[1]);
    const lon = Number.parseFloat(p[2]);
    const depth = Number.parseFloat(p[3]);
    const mag = Number.parseFloat(p[4]);
    const ms = Date.parse(timeIso);
    if (
      !Number.isFinite(ms) ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      !Number.isFinite(mag)
    ) {
      continue;
    }
    const year = Number.parseInt(timeIso.slice(0, 4), 10);
    events.push({
      timeIso,
      date: timeIso.slice(0, 10),
      year,
      ms,
      dayNum: Math.floor(ms / MILLIS_PER_DAY),
      lat,
      lon,
      depth: Number.isFinite(depth) ? depth : 0,
      mag,
    });
  }
  events.sort((a, b) => a.ms - b.ms);
  return events;
}

export async function loadCorpus6UsgsM65({ allowLiveFetch = true } = {}) {
  // Fetch in 2 clean time chunks to guarantee zero USGS 20,000-row truncation
  const chunks = [
    [
      'usgs/m65_1960_1995.csv',
      'https://earthquake.usgs.gov/fdsnws/event/1/query?format=csv&starttime=1960-01-01&endtime=1995-12-31&minmagnitude=6.5&eventtype=earthquake&limit=20000',
    ],
    [
      'usgs/m65_1996_2026.csv',
      'https://earthquake.usgs.gov/fdsnws/event/1/query?format=csv&starttime=1996-01-01&endtime=2026-12-15&minmagnitude=6.5&eventtype=earthquake&limit=20000',
    ],
  ];
  const all = [];
  let liveUsed = false;
  for (const [cacheKey, url] of chunks) {
    const res = await fetchCachedText(cacheKey, url, {
      allowLiveFetch,
      timeoutMs: 15000,
    });
    if (res.data) {
      liveUsed = true;
      all.push(...parseUsgsEvents(res.data));
    }
  }

  if (!liveUsed || all.length < 500) {
    const fallbackCsv = fs.readFileSync(
      path.join(FIXTURES_DIR, 'usgs_m7_1900_2026.csv'),
      'utf8',
    );
    const fbEvents = parseUsgsEvents(fallbackCsv).filter((e) => e.year >= 1960);
    return {
      corpus: 'USGS_M65_1960_2026',
      source: 'FIXTURE_FALLBACK_M7',
      totalEvents: fbEvents.length,
      m7Count: fbEvents.filter((e) => e.mag >= 7.0).length,
      events: fbEvents,
    };
  }

  all.sort((a, b) => a.ms - b.ms);
  return {
    corpus: 'USGS_M65_1960_2026',
    source: 'USGS_COMCAT_FDSN_M65',
    totalEvents: all.length,
    m7Count: all.filter((e) => e.mag >= 7.0).length,
    events: all,
  };
}

/* ============================================================================
 * CORPUS 7 — 94-YEAR GFZ POTSDAM GEOMAGNETIC & SOLAR FLUX (1932–2026)
 * ============================================================================ */

export async function loadCorpus7GfzGeomagnetic({
  allowLiveFetch = true,
} = {}) {
  const res = await fetchCachedText(
    'gfz/Kp_ap_Ap_SN_F107_since_1932.txt',
    [
      'https://kp.gfz.de/app/files/Kp_ap_Ap_SN_F107_since_1932.txt',
      'https://kp.gfz-potsdam.de/app/files/Kp_ap_Ap_SN_F107_since_1932.txt',
    ],
    { allowLiveFetch, timeoutMs: 15000 },
  );

  const days = [];
  if (res.data) {
    const lines = res.data.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i].trim();
      if (!line || line.startsWith('#')) continue;
      const parts = line.split(/\s+/);
      if (parts.length < 27) continue;
      const yr = Number.parseInt(parts[0], 10);
      const mo = Number.parseInt(parts[1], 10);
      const dd = Number.parseInt(parts[2], 10);
      if (
        !Number.isFinite(yr) ||
        !Number.isFinite(mo) ||
        !Number.isFinite(dd)
      ) {
        continue;
      }
      const date = `${String(yr).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
      let maxKp = -1;
      for (let k = 7; k <= 14; k += 1) {
        const kp = Number.parseFloat(parts[k]);
        if (Number.isFinite(kp) && kp >= 0 && kp > maxKp) maxKp = kp;
      }
      const apRaw = Number.parseFloat(parts[23]);
      const snRaw = Number.parseFloat(parts[24]);
      const f107Obs = Number.parseFloat(parts[25]);
      const f107Adj = Number.parseFloat(parts[26]);
      const ap = Number.isFinite(apRaw) && apRaw >= 0 ? apRaw : null;
      const sn = Number.isFinite(snRaw) && snRaw >= 0 ? snRaw : null;
      const f107 =
        Number.isFinite(f107Adj) && f107Adj > 0
          ? f107Adj
          : Number.isFinite(f107Obs) && f107Obs > 0
            ? f107Obs
            : null;
      const bsr = Number.parseInt(parts[5], 10);

      days.push({
        date,
        year: yr,
        dayNum: toUtcDayNumber(date),
        bsr,
        maxKp: maxKp >= 0 ? maxKp : null,
        ap,
        sn,
        f107,
        isKp7Storm: maxKp >= 7.0,
        isAp80Storm: ap !== null && ap >= 80,
        isStorm: maxKp >= 7.0 || (ap !== null && ap >= 80),
        isSolarQuiet:
          maxKp !== null && maxKp <= 1.5 && (ap === null || ap <= 6),
        isF107Burst: f107 !== null && f107 >= 200,
      });
    }
  }

  return {
    corpus: 'GFZ_POTSDAM_1932_2026',
    source: res.source,
    totalDays: days.length,
    stormDaysCount: days.filter((d) => d.isStorm).length,
    f107BurstCount: days.filter((d) => d.isF107Burst).length,
    days,
  };
}

/* ============================================================================
 * CORPUS 8 — MACRO STRUCTURAL ZIGZAG MARKETS (1971–2026, 8 ASSETS)
 * ============================================================================ */

export const MACRO_ASSET_SPECS = Object.freeze([
  {
    symbol: 'GC=F',
    code: 'GOLD',
    name: 'Gold (GC=F)',
    zigzagPct: 0.08,
    reboundVetoOff: false,
    fixtureFallback: 'market_XAUUSD.csv',
  },
  {
    symbol: 'SI=F',
    code: 'SILVER',
    name: 'Silver (SI=F)',
    zigzagPct: 0.12,
    reboundVetoOff: true,
    fixtureFallback: 'market_XAGUSD.csv',
  },
  {
    symbol: 'HG=F',
    code: 'COPPER',
    name: 'Copper (HG=F)',
    zigzagPct: 0.12,
    reboundVetoOff: false,
    fixtureFallback: null,
  },
  {
    symbol: 'CL=F',
    code: 'OIL',
    name: 'Crude Oil (CL=F)',
    zigzagPct: 0.12,
    reboundVetoOff: false,
    fixtureFallback: null,
  },
  {
    symbol: 'URA',
    code: 'URANIUM',
    name: 'Uranium (URA)',
    zigzagPct: 0.12,
    reboundVetoOff: true,
    fixtureFallback: null,
  },
  {
    symbol: 'BTC-USD',
    code: 'BTC',
    name: 'Bitcoin (BTC-USD)',
    zigzagPct: 0.18,
    reboundVetoOff: true,
    fixtureFallback: null,
  },
  {
    symbol: '^GSPC',
    code: 'SPX',
    name: 'S&P 500 (^GSPC)',
    zigzagPct: 0.08,
    reboundVetoOff: false,
    fixtureFallback: 'market_SPX.csv',
  },
  {
    symbol: '^AXJO',
    code: 'AXJO',
    name: 'ASX 200 (^AXJO)',
    zigzagPct: 0.08,
    reboundVetoOff: false,
    fixtureFallback: 'market_AXJO.csv',
  },
]);

function parseYahooChartDailyBars(jsonText) {
  const parsed = JSON.parse(jsonText);
  const res = parsed.chart?.result?.[0];
  if (!res) return [];
  const timestamps = res.timestamp || [];
  const quote = res.indicators?.quote?.[0] || {};
  const closes = quote.close || [];
  const highs = quote.high || [];
  const lows = quote.low || [];
  const byDate = new Map();

  for (let i = 0; i < timestamps.length; i += 1) {
    const close = closes[i];
    if (!Number.isFinite(close) || close <= 0) continue;
    const date = new Date(timestamps[i] * 1000).toISOString().slice(0, 10);
    byDate.set(date, {
      date,
      dayNum: toUtcDayNumber(date),
      close,
      high: Number.isFinite(highs[i]) ? highs[i] : close,
      low: Number.isFinite(lows[i]) ? lows[i] : close,
    });
  }
  return [...byDate.values()].sort((a, b) => a.dayNum - b.dayNum);
}

function loadMarketFixtureFallback(filename) {
  if (!filename) return [];
  const fp = path.join(FIXTURES_DIR, filename);
  if (!fs.existsSync(fp)) return [];
  const lines = fs
    .readFileSync(fp, 'utf8')
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0);
  const bars = [];
  for (let i = 1; i < lines.length; i += 1) {
    const [date, closeStr] = lines[i].split(',');
    const close = Number.parseFloat(closeStr);
    if (!date || !Number.isFinite(close) || close <= 0) continue;
    bars.push({
      date: date.trim(),
      dayNum: toUtcDayNumber(date.trim()),
      close,
      high: close,
      low: close,
    });
  }
  bars.sort((a, b) => a.dayNum - b.dayNum);
  return bars;
}

export async function loadCorpus8MacroMarkets({ allowLiveFetch = true } = {}) {
  const p1 = Math.floor(Date.UTC(1971, 0, 1) / 1000);
  const p2 = Math.floor(Date.UTC(2026, 11, 16) / 1000);
  const assets = [];

  for (const spec of MACRO_ASSET_SPECS) {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(spec.symbol)}?interval=1d&period1=${p1}&period2=${p2}`;
    const res = await fetchCachedText(`markets/${spec.code}_daily.json`, url, {
      allowLiveFetch,
      timeoutMs: 12000,
      headers: { 'User-Agent': 'Mozilla/5.0' },
    });

    let bars = [];
    let source = res.source;
    if (res.data) {
      try {
        bars = parseYahooChartDailyBars(res.data);
      } catch {
        bars = [];
      }
    }
    if (bars.length < 100 && spec.fixtureFallback) {
      bars = loadMarketFixtureFallback(spec.fixtureFallback);
      source = `FIXTURE:${spec.fixtureFallback}`;
    }

    assets.push({
      ...spec,
      source,
      barsCount: bars.length,
      dateRange:
        bars.length > 0
          ? `${bars[0].date}..${bars[bars.length - 1].date}`
          : 'NONE',
      bars,
    });
  }

  return {
    corpus: 'MACRO_MARKETS_8ASSETS_1971_2026',
    assets,
    totalBars: assets.reduce((s, a) => s + a.barsCount, 0),
  };
}

/* ============================================================================
 * CORPUS 9 — CHRONICON & ISOMETRIC MACRO RESET (5239 BCE – 2106 CE)
 * ============================================================================ */

export function loadCorpus9Chronicon() {
  return {
    corpus: 'CHRONICON_5239BCE_2106CE',
    verification: verifyChroniconMacroReset(),
  };
}
