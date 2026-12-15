/**
 * Stage 2.2 — Extended Corpus Loaders & Raw Data Cache (`.gev-cache/stage22/`).
 *
 * Extends Stage 2.1 (`stage21Corpora.mjs`) with:
 *   1. USGS ComCat `M >= 5.0` Catalog (`1973–2026`, `~88,000` events) fetched
 *      strictly in **4-year HTTP windows** (`1973..1976`, ..., `2025..2026`)
 *      so every query stays well below USGS FDSN's `20,000`-row HTTP 400 cap.
 *   2. Euro-5 Soccer (`E0, SP1, I1, D1, F1`, `2018–2026`) with paired same-tier
 *      **Opening vs Closing Odds** (`PSH/D/A` vs `PSCH/D/A`, fallback `Avg` / `B365`).
 *   3. AFL (`afl.xlsx`, AusSportsBetting) paired **Opening vs Closing Odds & Lines**
 *      (`Home Odds Open/Close`, `Away Odds Open/Close`, `Home Line Open/Close`).
 *   4. NRL (`nrl.xlsx`, AusSportsBetting) paired **Opening vs Closing Odds & Lines**.
 *   5. MLB (`2018–2026`) via `statsapi.mlb.com` with `hydrate=probablePitcher`
 *      extracting exact starting pitcher IDs (`probablePitcher.id`) for causal
 *      pitcher-rest / appearance Hawkes workload modeling.
 *
 * All raw downloaded caches stay strictly inside gitignored `.gev-cache/stage22/`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DIURNAL_CUTOFF_MODES,
  MILLIS_PER_DAY,
  toUtcDayNumber,
} from '../ophis/ophisEngine.mjs';
import {
  americanOddsFromDecimal,
  vigFreeThreeWayDecimalProbs,
  vigFreeTwoWayDecimalProbs,
} from '../ophis/stackedEnsemble.mjs';
import { readXlsxFile } from '../ophis/xlsxReader.mjs';
import {
  FIXTURES_DIR,
  MLB_TEAM_META,
  RESEARCH_USER_AGENT,
  STAGE21_CACHE_DIR,
  excelFractionToHHmm,
  excelSerialToIsoDate,
  fastDiurnalDayNumber,
  parseCsvLineSafe,
} from './stage21Corpora.mjs';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, '../../..');
export const STAGE22_CACHE_DIR = path.join(REPO_ROOT, '.gev-cache', 'stage22');

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
  return dirPath;
}

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchStage22Cached(
  cacheRelPath,
  urls,
  {
    timeoutMs = 15000,
    headers = {},
    allowLiveFetch = true,
    binary = false,
    alsoCheckStage21RelPath = null,
  } = {},
) {
  const cachePath = path.join(STAGE22_CACHE_DIR, cacheRelPath);
  if (fs.existsSync(cachePath) && fs.statSync(cachePath).size > 0) {
    return {
      source: 'CACHE_S22',
      path: cachePath,
      data: binary
        ? fs.readFileSync(cachePath)
        : fs.readFileSync(cachePath, 'utf8'),
    };
  }
  if (alsoCheckStage21RelPath) {
    const s21Path = path.join(STAGE21_CACHE_DIR, alsoCheckStage21RelPath);
    if (fs.existsSync(s21Path) && fs.statSync(s21Path).size > 0) {
      return {
        source: 'CACHE_S21',
        path: s21Path,
        data: binary
          ? fs.readFileSync(s21Path)
          : fs.readFileSync(s21Path, 'utf8'),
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
      if (
        !binary &&
        buf.subarray(0, 220).toString('utf8').includes('Just a moment...')
      ) {
        continue;
      }
      if (binary && (buf[0] !== 0x50 || buf[1] !== 0x4b)) {
        continue;
      }

      ensureDir(path.dirname(cachePath));
      fs.writeFileSync(cachePath, buf);
      return {
        source: `LIVE:${url}`,
        path: cachePath,
        data: binary ? buf : buf.toString('utf8'),
      };
    } catch {
      // Try next mirror URL
    }
  }
  return { source: 'FAILED', path: cachePath, data: null };
}

/* ============================================================================
 * 1. USGS COMCAT M >= 5.0 (1973–2026) — STRICT 4-YEAR HTTP CHUNKS (< 20k CAP)
 * ============================================================================ */

function parseUsgsM50Csv(csvText) {
  const lines = csvText.split(/\r?\n/);
  const events = [];
  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line || line.length < 20) continue;
    const p = line.split(',');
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
      !Number.isFinite(mag) ||
      mag < 5.0
    ) {
      continue;
    }
    const year = Number.parseInt(timeIso.slice(0, 4), 10);
    events.push({
      id: p[11] || `${timeIso}:${lat.toFixed(2)}:${lon.toFixed(2)}`,
      timeIso,
      date: timeIso.slice(0, 10),
      year,
      ms,
      timeDays: ms / MILLIS_PER_DAY,
      dayNum: Math.floor(ms / MILLIS_PER_DAY),
      lat,
      lon,
      depth: Number.isFinite(depth) ? depth : 0,
      mag,
    });
  }
  return events;
}

/**
 * Fetch USGS ComCat `minmagnitude=5.0&eventtype=earthquake` (`1973–2026`) in
 * strict 4-year HTTP windows (`1973-01-01..1976-12-31`, ..., `2025-01-01..2026-12-15`)
 * cached under `.gev-cache/stage22/usgs_m50/`.
 */
export async function loadUsgsM50Catalog({ allowLiveFetch = true } = {}) {
  const windows = [];
  for (let y = 1973; y <= 2025; y += 4) {
    const endY = Math.min(2026, y + 3);
    const startDate = `${y}-01-01`;
    const endDate = endY === 2026 ? '2026-12-15' : `${endY}-12-31`;
    windows.push({
      label: `${y}_${endY}`,
      startDate,
      endDate,
      cacheKey: `usgs_m50/m50_${y}_${endY}.csv`,
      url: `https://earthquake.usgs.gov/fdsnws/event/1/query?format=csv&starttime=${startDate}&endtime=${endDate}&minmagnitude=5.0&eventtype=earthquake&limit=20000`,
    });
  }

  const all = [];
  const seen = new Set();
  const windowStats = [];
  let chunksLoaded = 0;

  for (const w of windows) {
    const cachePath = path.join(STAGE22_CACHE_DIR, w.cacheKey);
    const hadCache = fs.existsSync(cachePath);
    const res = await fetchStage22Cached(w.cacheKey, w.url, {
      allowLiveFetch,
      timeoutMs: 25000,
    });
    if (!hadCache && allowLiveFetch) await sleep(150);

    if (res.data) {
      chunksLoaded += 1;
      const parsed = parseUsgsM50Csv(res.data);
      let added = 0;
      for (let i = 0; i < parsed.length; i += 1) {
        const ev = parsed[i];
        const key = `${ev.timeIso}|${ev.lat.toFixed(3)}|${ev.lon.toFixed(3)}|${ev.mag.toFixed(2)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        all.push(ev);
        added += 1;
      }
      windowStats.push({
        window: w.label,
        rows: added,
        cappedAt20k: parsed.length >= 19950,
      });
    } else {
      windowStats.push({ window: w.label, rows: 0, failed: true });
    }
  }

  if (all.length < 1000) {
    // Offline fallback to fixture M7 catalog
    const fallbackCsv = fs.readFileSync(
      path.join(FIXTURES_DIR, 'usgs_m7_1900_2026.csv'),
      'utf8',
    );
    const fb = parseUsgsM50Csv(fallbackCsv).filter((e) => e.year >= 1973);
    fb.sort((a, b) => a.ms - b.ms);
    return {
      corpus: 'USGS_M50_1973_2026',
      source: 'FIXTURE_FALLBACK_M7',
      windowsCount: windows.length,
      chunksLoaded,
      totalEvents: fb.length,
      m7Count: fb.filter((e) => e.mag >= 7.0).length,
      windowStats,
      events: fb,
    };
  }

  all.sort((a, b) => a.ms - b.ms);
  return {
    corpus: 'USGS_M50_1973_2026',
    source: 'USGS_COMCAT_FDSN_M50_4YR_CHUNKS',
    windowsCount: windows.length,
    chunksLoaded,
    totalEvents: all.length,
    m7Count: all.filter((e) => e.mag >= 7.0).length,
    maxChunkRows: Math.max(...windowStats.map((w) => w.rows)),
    windowStats,
    events: all,
  };
}

/* ============================================================================
 * 2. EURO-5 SOCCER PAIRED OPENING vs CLOSING ODDS (2018–2026)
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

/**
 * Load Euro-5 Soccer (`2018–2026`, warm-up `1819` + paired Open/Close `1920..2627`)
 * preserving EXACT same-bookmaker-tier Opening vs Closing odds pairs:
 *   1. Pinnacle (`PSH/PSD/PSA` vs `PSCH/PSCD/PSCA`)
 *   2. Market Avg (`AvgH/AvgD/AvgA` vs `AvgCH/AvgCD/AvgCA`)
 *   3. Bet365 (`B365H/B365D/B365A` vs `B365CH/B365CD/B365CA`)
 */
export async function loadSoccerOpenCloseCorpus({
  allowLiveFetch = true,
} = {}) {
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
  let pairedOpenCloseCount = 0;
  const tierCounts = { PINNACLE: 0, MARKET_AVG: 0, BET365: 0 };

  for (const sCode of seasons) {
    const seasonYear = 2000 + Number.parseInt(sCode.slice(0, 2), 10);
    for (const lg of leagues) {
      const rel = `soccer/${sCode}_${lg}.csv`;
      const url = `https://www.football-data.co.uk/mmz4281/${sCode}/${lg}.csv`;
      const res = await fetchStage22Cached(rel, url, {
        allowLiveFetch,
        timeoutMs: 10000,
        alsoCheckStage21RelPath: rel,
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
      const getStr = (cols, nm) => {
        const idx = colIdx[nm];
        return idx !== undefined && idx < cols.length
          ? (cols[idx] || '').trim()
          : '';
      };
      const getValidOdds = (cols, nm) => {
        const v = Number.parseFloat(getStr(cols, nm));
        return Number.isFinite(v) && v > 1.005 ? v : null;
      };
      const readTriple = (cols, [hCol, dCol, aCol]) => {
        const h = getValidOdds(cols, hCol);
        const d = getValidOdds(cols, dCol);
        const a = getValidOdds(cols, aCol);
        return h && d && a ? [h, d, a] : null;
      };

      const geo = SOCCER_LEAGUE_GEO[lg];
      for (let i = 1; i < lines.length; i += 1) {
        const cols = parseCsvLineSafe(lines[i]);
        const date = parseSoccerDate(getStr(cols, 'Date'));
        if (!date) continue;
        const homeTeam = getStr(cols, 'HomeTeam');
        const awayTeam = getStr(cols, 'AwayTeam');
        const fthg = Number.parseInt(getStr(cols, 'FTHG'), 10);
        const ftag = Number.parseInt(getStr(cols, 'FTAG'), 10);
        if (
          !homeTeam ||
          !awayTeam ||
          !Number.isFinite(fthg) ||
          !Number.isFinite(ftag)
        ) {
          continue;
        }

        // Strict same-tier paired Opening vs Closing odds selection
        let openOdds = null;
        let closeOdds = null;
        let clvBookTier = null;
        const tiers = [
          ['PINNACLE', ['PSH', 'PSD', 'PSA'], ['PSCH', 'PSCD', 'PSCA']],
          ['MARKET_AVG', ['AvgH', 'AvgD', 'AvgA'], ['AvgCH', 'AvgCD', 'AvgCA']],
          [
            'BET365',
            ['B365H', 'B365D', 'B365A'],
            ['B365CH', 'B365CD', 'B365CA'],
          ],
        ];
        for (const [tierName, oCols, cCols] of tiers) {
          const o = readTriple(cols, oCols);
          const c = readTriple(cols, cCols);
          if (o && c) {
            openOdds = o;
            closeOdds = c;
            clvBookTier = tierName;
            tierCounts[tierName] += 1;
            pairedOpenCloseCount += 1;
            break;
          }
        }

        // Fallback closing odds for non-CLV 2018-19 warm-up rows
        const closeFallback =
          closeOdds ||
          readTriple(cols, ['PSCH', 'PSCD', 'PSCA']) ||
          readTriple(cols, ['PSH', 'PSD', 'PSA']) ||
          readTriple(cols, ['BbAvH', 'BbAvD', 'BbAvA']) ||
          readTriple(cols, ['B365H', 'B365D', 'B365A']);

        const vfClose = closeFallback
          ? vigFreeThreeWayDecimalProbs(
              closeFallback[0],
              closeFallback[1],
              closeFallback[2],
            )
          : null;
        const vfOpen = openOdds
          ? vigFreeThreeWayDecimalProbs(openOdds[0], openOdds[1], openOdds[2])
          : null;

        const timeRaw = getStr(cols, 'Time');
        const localTime = /^\d{1,2}:\d{2}$/.test(timeRaw) ? timeRaw : '15:00';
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
          homeDecOdds: closeFallback?.[0] ?? null,
          drawDecOdds: closeFallback?.[1] ?? null,
          awayDecOdds: closeFallback?.[2] ?? null,
          pHome: vfClose?.pHome ?? 0.44,
          pDraw: vfClose?.pDraw ?? 0.26,
          pAway: vfClose?.pAway ?? 0.3,
          openOddsVec: openOdds,
          closeOddsVec: closeOdds,
          pHomeOpen: vfOpen?.pHome ?? null,
          pDrawOpen: vfOpen?.pDraw ?? null,
          pAwayOpen: vfOpen?.pAway ?? null,
          hasPairedOpenClose: Boolean(openOdds && closeOdds),
          clvBookTier,
        });
      }
    }
  }

  matches.sort((a, b) => a.dayNum - b.dayNum || a.gameIdx - b.gameIdx);
  matches.forEach((m, i) => {
    m.gameIdx = i;
  });

  return {
    corpus: 'SOCCER_EURO5_OPEN_CLOSE_2018_2026',
    filesLoaded,
    totalMatches: matches.length,
    pairedOpenCloseCount,
    tierCounts,
    matches,
  };
}

/* ============================================================================
 * 3. AFL & NRL PAIRED OPENING vs CLOSING ODDS (`afl.xlsx` & `nrl.xlsx`)
 * ============================================================================ */

function parseAusXlsxDate(raw) {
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

function findHeaderRowAndCols(rows) {
  for (let i = 0; i < Math.min(10, rows.length); i += 1) {
    const entries = Object.entries(rows[i].cells);
    const colByHeader = {};
    for (const [col, cell] of entries) {
      const label = String(cell?.value ?? '')
        .trim()
        .toLowerCase();
      if (label) colByHeader[label] = col;
    }
    if (
      colByHeader.date &&
      colByHeader['home team'] &&
      colByHeader['away team']
    ) {
      return { headerRowNumber: rows[i].rowNumber, colByHeader };
    }
  }
  return null;
}

function selectAusDataSheet(wb) {
  if (wb.sheets.Data) return 'Data';
  for (const name of wb.sheetNames || Object.keys(wb.sheets)) {
    const rows = wb.sheets[name] || [];
    if (findHeaderRowAndCols(rows)) return name;
  }
  return Object.keys(wb.sheets)[0];
}

function isOptusBurswoodVenue(venue) {
  return /optus|perth stadium|burswood/i.test(String(venue || ''));
}

function isPost2000AflVenue(venue) {
  return /optus|perth stadium|burswood|marvel|docklands|etihad|metricon|carrara|heritage bank|people first/i.test(
    String(venue || ''),
  );
}

function isNrlMarshlandBasinVenue(venueName) {
  return /accor stadium|anz stadium|stadium australia|commbank stadium|bankwest stadium|parramatta stadium/i.test(
    String(venueName || ''),
  );
}

/**
 * Load AFL paired Opening vs Closing Odds from AusSportsBetting `afl.xlsx`
 * (trying official URL first, cleanly falling back to public GitHub mirror
 * `akareen/AFL-Data-Analysis` when Cloudflare blocks automated fetches).
 */
export async function loadAflOpenCloseCorpus({ allowLiveFetch = true } = {}) {
  const res = await fetchStage22Cached(
    'afl/afl.xlsx',
    [
      'https://www.aussportsbetting.com/historical_data/afl.xlsx',
      'http://www.aussportsbetting.com/data/excel/afl.xlsx',
      'https://raw.githubusercontent.com/akareen/AFL-Data-Analysis/main/odds_data/odds_data_2009_to_present.xlsx',
    ],
    { allowLiveFetch, timeoutMs: 15000, binary: true },
  );

  const games = [];
  if (res.path && fs.existsSync(res.path)) {
    const wb = readXlsxFile(res.path);
    const sheetName = selectAusDataSheet(wb);
    const rows = wb.sheets[sheetName] || [];
    const hdr = findHeaderRowAndCols(rows);
    if (hdr) {
      const { headerRowNumber, colByHeader: col } = hdr;
      const getVal = (cells, name) => {
        const c = col[name];
        return c ? cells[c]?.value : undefined;
      };
      const getPosOdds = (cells, name) => {
        const v = Number.parseFloat(getVal(cells, name));
        return Number.isFinite(v) && v > 1.005 ? v : null;
      };

      for (const row of rows) {
        if (row.rowNumber <= headerRowNumber) continue;
        const c = row.cells;
        const date = parseAusXlsxDate(getVal(c, 'date'));
        if (!date) continue;
        const year = Number.parseInt(date.slice(0, 4), 10);
        if (year < 2013) continue;

        const homeTeam = String(getVal(c, 'home team') || '').trim();
        const awayTeam = String(getVal(c, 'away team') || '').trim();
        const venueName = String(getVal(c, 'venue') || '').trim();
        const hScore = Number.parseFloat(getVal(c, 'home score'));
        const aScore = Number.parseFloat(getVal(c, 'away score'));
        if (
          !homeTeam ||
          !awayTeam ||
          !Number.isFinite(hScore) ||
          !Number.isFinite(aScore)
        ) {
          continue;
        }

        const hOpen = getPosOdds(c, 'home odds open');
        const aOpen = getPosOdds(c, 'away odds open');
        const hClose =
          getPosOdds(c, 'home odds close') ?? getPosOdds(c, 'home odds');
        const aClose =
          getPosOdds(c, 'away odds close') ?? getPosOdds(c, 'away odds');

        const hLineOpen = Number.parseFloat(getVal(c, 'home line open'));
        const hLineClose = Number.parseFloat(getVal(c, 'home line close'));
        const spreadOpen = Number.isFinite(hLineOpen) ? -hLineOpen : 0;
        const spreadClose = Number.isFinite(hLineClose) ? -hLineClose : 0;

        const hasPairedOpenClose = Boolean(hOpen && aOpen && hClose && aClose);
        const vfOpen = hasPairedOpenClose
          ? vigFreeTwoWayDecimalProbs(hOpen, aOpen)
          : null;
        const vfClose =
          hClose && aClose ? vigFreeTwoWayDecimalProbs(hClose, aClose) : null;

        const localTime = excelFractionToHHmm(
          getVal(c, 'kick off (local)') ?? getVal(c, 'kick-off (local)'),
        );
        const isOptus = isOptusBurswoodVenue(venueName);
        const lat = isOptus ? -31.9511 : -37.82;
        const lon = isOptus ? 115.889 : 144.9834;
        const tz = isOptus ? 'Australia/Perth' : 'Australia/Melbourne';
        const dayNum = toUtcDayNumber(date);

        games.push({
          gameIdx: games.length,
          competition: 'AFL',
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
          isOptusBurswood: isOptus,
          post2000: isPost2000AflVenue(venueName),
          homeTeam: `AFL:${homeTeam}`,
          awayTeam: `AFL:${awayTeam}`,
          homeScore: hScore,
          awayScore: aScore,
          isTie: hScore === aScore,
          homeWon: hScore > aScore,
          awayWon: aScore > hScore,
          openOddsVec: hasPairedOpenClose ? [hOpen, aOpen] : null,
          closeOddsVec: hClose && aClose ? [hClose, aClose] : null,
          pHomeOpen: vfOpen?.pHome ?? null,
          pAwayOpen: vfOpen?.pAway ?? null,
          pHomeClose: vfClose?.pHome ?? 0.5,
          pAwayClose: vfClose?.pAway ?? 0.5,
          spreadOpen,
          spreadClose,
          hasPairedOpenClose,
        });
      }
    }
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

  const pairedCount = games.filter((g) => g.hasPairedOpenClose).length;
  return {
    corpus: 'AFL_OPEN_CLOSE_XLSX',
    source: res.source,
    totalGames: games.length,
    pairedOpenCloseCount: pairedCount,
    dateRange:
      games.length > 0
        ? `${games[0].date}..${games[games.length - 1].date}`
        : 'NONE',
    games,
  };
}

/**
 * Load NRL paired Opening vs Closing Odds from AusSportsBetting `nrl.xlsx`
 * (`2013–2026`, `~2,800` games with exact `Home/Away Odds Open` & `Close`).
 */
export async function loadNrlOpenCloseCorpus({ allowLiveFetch = true } = {}) {
  const res = await fetchStage22Cached(
    'nrl/nrl.xlsx',
    [
      'https://www.aussportsbetting.com/historical_data/nrl.xlsx',
      'http://www.aussportsbetting.com/data/excel/nrl.xlsx',
      'https://raw.githubusercontent.com/stan522m/NRL-performance-stats-analysis/main/nrl.xlsx',
    ],
    {
      allowLiveFetch,
      timeoutMs: 15000,
      binary: true,
      alsoCheckStage21RelPath: 'nrl/nrl.xlsx',
    },
  );

  const games = [];
  if (res.path && fs.existsSync(res.path)) {
    const wb = readXlsxFile(res.path);
    const sheetName = wb.sheets.Data ? 'Data' : Object.keys(wb.sheets)[0];
    const rows = wb.sheets[sheetName] || [];
    const hdr = findHeaderRowAndCols(rows);
    if (hdr) {
      const { headerRowNumber, colByHeader: col } = hdr;
      const getVal = (cells, name) => {
        const c = col[name];
        return c ? cells[c]?.value : undefined;
      };
      const getPosOdds = (cells, name) => {
        const v = Number.parseFloat(getVal(cells, name));
        return Number.isFinite(v) && v > 1.005 ? v : null;
      };

      for (const row of rows) {
        if (row.rowNumber <= headerRowNumber) continue;
        const c = row.cells;
        const date = excelSerialToIsoDate(getVal(c, 'date'));
        if (!date) continue;
        const year = Number.parseInt(date.slice(0, 4), 10);
        if (year < 2013) continue;

        const homeTeam = String(getVal(c, 'home team') || '').trim();
        const awayTeam = String(getVal(c, 'away team') || '').trim();
        const venueName = String(getVal(c, 'venue') || '').trim();
        const hScore = Number.parseFloat(getVal(c, 'home score'));
        const aScore = Number.parseFloat(getVal(c, 'away score'));
        if (
          !homeTeam ||
          !awayTeam ||
          !Number.isFinite(hScore) ||
          !Number.isFinite(aScore)
        ) {
          continue;
        }

        const hOpen = getPosOdds(c, 'home odds open');
        const aOpen = getPosOdds(c, 'away odds open');
        const hClose =
          getPosOdds(c, 'home odds close') ?? getPosOdds(c, 'home odds');
        const aClose =
          getPosOdds(c, 'away odds close') ?? getPosOdds(c, 'away odds');

        const hLineOpen = Number.parseFloat(getVal(c, 'home line open'));
        const hLineClose = Number.parseFloat(getVal(c, 'home line close'));
        const spreadOpen = Number.isFinite(hLineOpen) ? -hLineOpen : 0;
        const spreadClose = Number.isFinite(hLineClose) ? -hLineClose : 0;

        const hasPairedOpenClose = Boolean(hOpen && aOpen && hClose && aClose);
        const vfOpen = hasPairedOpenClose
          ? vigFreeTwoWayDecimalProbs(hOpen, aOpen)
          : null;
        const vfClose =
          hClose && aClose ? vigFreeTwoWayDecimalProbs(hClose, aClose) : null;

        const localTime = excelFractionToHHmm(
          getVal(c, 'kick-off (local)') ?? getVal(c, 'kick off (local)'),
        );
        const localHour = Number.parseInt(localTime.slice(0, 2), 10);
        const dayNum = toUtcDayNumber(date);
        const isMarshlandBasin = isNrlMarshlandBasinVenue(venueName);

        games.push({
          gameIdx: games.length,
          season: year,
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
          weekday: new Date(`${date}T12:00:00Z`).getUTCDay(),
          localTime,
          localHour,
          venueName,
          isMarshlandBasin,
          isPost1900Marshland: isMarshlandBasin && localHour >= 19,
          homeTeam,
          awayTeam,
          homeScore: hScore,
          awayScore: aScore,
          isTie: hScore === aScore,
          homeWon: hScore > aScore,
          awayWon: aScore > hScore,
          homeDecOdds: hClose,
          awayDecOdds: aClose,
          homeMl: americanOddsFromDecimal(hClose),
          awayMl: americanOddsFromDecimal(aClose),
          pHome: vfClose?.pHome ?? 0.5,
          pAway: vfClose?.pAway ?? 0.5,
          spread: spreadClose,
          openOddsVec: hasPairedOpenClose ? [hOpen, aOpen] : null,
          closeOddsVec: hClose && aClose ? [hClose, aClose] : null,
          pHomeOpen: vfOpen?.pHome ?? null,
          pAwayOpen: vfOpen?.pAway ?? null,
          pHomeClose: vfClose?.pHome ?? 0.5,
          pAwayClose: vfClose?.pAway ?? 0.5,
          spreadOpen,
          spreadClose,
          hasPairedOpenClose,
        });
      }
    }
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

  const pairedCount = games.filter((g) => g.hasPairedOpenClose).length;
  return {
    corpus: 'NRL_OPEN_CLOSE_XLSX',
    source: res.source,
    totalGames: games.length,
    pairedOpenCloseCount: pairedCount,
    dateRange:
      games.length > 0
        ? `${games[0].date}..${games[games.length - 1].date}`
        : 'NONE',
    games,
  };
}

/* ============================================================================
 * 4. MLB 2018–2026 WITH `hydrate=probablePitcher` STARTING PITCHER IDs
 * ============================================================================ */

export async function loadMlbPitcherCorpus({ allowLiveFetch = true } = {}) {
  const games = [];
  let seasonsLoaded = 0;
  let gamesWithBothPitchers = 0;

  for (let yr = 2018; yr <= 2026; yr += 1) {
    const url = `https://statsapi.mlb.com/api/v1/schedule?sportId=1&season=${yr}&gameType=R&hydrate=probablePitcher`;
    const res = await fetchStage22Cached(
      `mlb_pitchers/schedule_${yr}.json`,
      url,
      { allowLiveFetch, timeoutMs: 20000 },
    );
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

        const homePitcherId = g.teams?.home?.probablePitcher?.id ?? null;
        const awayPitcherId = g.teams?.away?.probablePitcher?.id ?? null;
        if (homePitcherId != null && awayPitcherId != null) {
          gamesWithBothPitchers += 1;
        }

        const venueName = g.venue?.name || hMeta.park;
        const isCoors = /Coors Field/i.test(venueName) || hMeta.elevM >= 1500;
        const dayNum = toUtcDayNumber(civilDate);
        const month = Number.parseInt(civilDate.slice(5, 7), 10);
        const weekday = new Date(`${civilDate}T12:00:00Z`).getUTCDay();
        const utcIso = g.gameDate || `${civilDate}T23:00:00Z`;
        const utcHour = new Date(utcIso).getUTCHours();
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
          homePitcherId,
          awayPitcherId,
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
    corpus: 'MLB_PITCHER_HAWKES_2018_2026',
    seasonsLoaded,
    totalGames: games.length,
    gamesWithBothPitchers,
    games,
  };
}
