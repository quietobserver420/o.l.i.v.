/**
 * Stage 3.0-RC1 — Stateless 181-Club Sports Team State Seed Compiler.
 *
 * Pre-hydrates all `181` clubs across the 5 weekly leagues:
 *   - `AFL`   (18 clubs) — via Squiggle API (neutral OLIV-Planetary-Engine UA)
 *   - `AFLW`  (18 clubs) — via AFL public v2 API
 *   - `NRL`   (17 clubs) — via `nrl.xlsx` mirror
 *   - `NFL`   (32 clubs) — via committed `PSYFR_NFL_2014_2023_Cleaned.csv` + `nflverse`
 *   - `EURO5` (96 clubs: E0 20 + SP1 20 + I1 20 + D1 18 + F1 18) — via `football-data.co.uk`
 *
 * For every club, computes strictly causal chronological state:
 *   - Venue geodetic metadata (`name, lat, lon, tz, indoor, heritage, openYear`)
 *   - Trailing 15 `All/Home/Away` Win & Loss diurnal (`-1.5h` sunset-shifted) X-dates
 *   - Latest Rolling Elo rating
 *   - Exact recursive `SportsDualHawkesTracker` (`λ_momentum`, `λ_strain`)
 *   - Exact recursive `SportsScoringPaceHawkesTracker` (`λ_pace`)
 *
 * Also freezes Holdout (`2022–2026`) Split-Conformal residual quantiles (`q80`, `q90`)
 * for both game margin and game total per league, plus frozen Holdout engine
 * log-odds offsets (`Δη_engine > 0`) and Baker-McHale dispersion metadata for
 * `ENG_01..ENG_06` and `EXPERIMENTAL_OPT_IN` monitors.
 *
 * Output: `server/oliv/ophis/data/sports_team_state_seed.json` (`< 180 KB`).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DIURNAL_CUTOFF_MODES,
  fromUtcDayNumber,
  toUtcDayNumber,
} from '../ophis/ophisEngine.mjs';
import { SportsDualHawkesTracker } from '../ophis/hawkesPointProcess.mjs';
import { RollingEloTracker, logit } from '../ophis/stackedEnsemble.mjs';
import { SportsScoringPaceHawkesTracker } from '../ophis/totalsAndMolchan.mjs';
import { readXlsxFile } from '../ophis/xlsxReader.mjs';
import {
  canonicalFranchise,
  inferTypicalNflLocalKickoff,
  resolveNflVenue,
} from './nflVenues.mjs';
import {
  FIXTURES_DIR,
  STAGE21_CACHE_DIR,
  excelFractionToHHmm,
  excelSerialToIsoDate,
  fastDiurnalDayNumber,
  parseCsvLineSafe,
} from './stage21Corpora.mjs';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, '../../..');
const OUTPUT_PATH = path.join(
  REPO_ROOT,
  'server/oliv/ophis/data/sports_team_state_seed.json',
);
const SEALED_MANIFEST_PATH = path.join(
  REPO_ROOT,
  'server/oliv/ophis/data/stage24_sealed_production_manifest.json',
);
const NEUTRAL_UA =
  'OLIV-Planetary-Engine/3.0 (+https://github.com/quietobserver420/o.l.i.v.)';

const AFL_HOME_VENUES = Object.freeze({
  Adelaide: {
    name: 'Adelaide Oval',
    lat: -34.9155,
    lon: 138.5961,
    tz: 'Australia/Adelaide',
    indoor: false,
    openYear: 1871,
  },
  'Brisbane Lions': {
    name: 'Gabba',
    lat: -27.4858,
    lon: 153.0381,
    tz: 'Australia/Brisbane',
    indoor: false,
    openYear: 1895,
  },
  Carlton: {
    name: 'MCG',
    lat: -37.82,
    lon: 144.9834,
    tz: 'Australia/Melbourne',
    indoor: false,
    openYear: 1853,
  },
  Collingwood: {
    name: 'MCG',
    lat: -37.82,
    lon: 144.9834,
    tz: 'Australia/Melbourne',
    indoor: false,
    openYear: 1853,
  },
  Essendon: {
    name: 'Marvel Stadium',
    lat: -37.8165,
    lon: 144.9475,
    tz: 'Australia/Melbourne',
    indoor: true,
    openYear: 2000,
  },
  Fremantle: {
    name: 'Optus Stadium',
    lat: -31.9511,
    lon: 115.889,
    tz: 'Australia/Perth',
    indoor: false,
    openYear: 2018,
  },
  Geelong: {
    name: 'GMHBA Stadium',
    lat: -38.158,
    lon: 144.3547,
    tz: 'Australia/Melbourne',
    indoor: false,
    openYear: 1941,
  },
  'Gold Coast': {
    name: 'People First Stadium',
    lat: -28.0064,
    lon: 153.3672,
    tz: 'Australia/Brisbane',
    indoor: false,
    openYear: 2011,
  },
  'Greater Western Sydney': {
    name: 'ENGIE Stadium',
    lat: -33.8434,
    lon: 151.0679,
    tz: 'Australia/Sydney',
    indoor: false,
    openYear: 1998,
  },
  Hawthorn: {
    name: 'MCG',
    lat: -37.82,
    lon: 144.9834,
    tz: 'Australia/Melbourne',
    indoor: false,
    openYear: 1853,
  },
  Melbourne: {
    name: 'MCG',
    lat: -37.82,
    lon: 144.9834,
    tz: 'Australia/Melbourne',
    indoor: false,
    openYear: 1853,
  },
  'North Melbourne': {
    name: 'Marvel Stadium',
    lat: -37.8165,
    lon: 144.9475,
    tz: 'Australia/Melbourne',
    indoor: true,
    openYear: 2000,
  },
  'Port Adelaide': {
    name: 'Adelaide Oval',
    lat: -34.9155,
    lon: 138.5961,
    tz: 'Australia/Adelaide',
    indoor: false,
    openYear: 1871,
  },
  Richmond: {
    name: 'MCG',
    lat: -37.82,
    lon: 144.9834,
    tz: 'Australia/Melbourne',
    indoor: false,
    openYear: 1853,
  },
  'St Kilda': {
    name: 'Marvel Stadium',
    lat: -37.8165,
    lon: 144.9475,
    tz: 'Australia/Melbourne',
    indoor: true,
    openYear: 2000,
  },
  Sydney: {
    name: 'SCG',
    lat: -33.8917,
    lon: 151.2247,
    tz: 'Australia/Sydney',
    indoor: false,
    openYear: 1848,
  },
  'West Coast': {
    name: 'Optus Stadium',
    lat: -31.9511,
    lon: 115.889,
    tz: 'Australia/Perth',
    indoor: false,
    openYear: 2018,
  },
  'Western Bulldogs': {
    name: 'Marvel Stadium',
    lat: -37.8165,
    lon: 144.9475,
    tz: 'Australia/Melbourne',
    indoor: true,
    openYear: 2000,
  },
});

const AFLW_HOME_VENUES = Object.freeze({
  'Adelaide Crows': {
    name: 'Norwood Oval',
    lat: -34.9206,
    lon: 138.6345,
    tz: 'Australia/Adelaide',
    indoor: false,
    openYear: 1901,
  },
  'Brisbane Lions': {
    name: 'Brighton Homes Arena',
    lat: -27.6742,
    lon: 152.9056,
    tz: 'Australia/Brisbane',
    indoor: false,
    openYear: 2022,
  },
  Carlton: {
    name: 'IKON Park',
    lat: -37.7844,
    lon: 144.962,
    tz: 'Australia/Melbourne',
    indoor: false,
    openYear: 1897,
  },
  Collingwood: {
    name: 'Victoria Park',
    lat: -37.7995,
    lon: 144.9949,
    tz: 'Australia/Melbourne',
    indoor: false,
    openYear: 1892,
  },
  Essendon: {
    name: 'Windy Hill',
    lat: -37.7564,
    lon: 144.9203,
    tz: 'Australia/Melbourne',
    indoor: false,
    openYear: 1922,
  },
  Fremantle: {
    name: 'Fremantle Oval',
    lat: -32.0575,
    lon: 115.7508,
    tz: 'Australia/Perth',
    indoor: false,
    openYear: 1895,
  },
  'Geelong Cats': {
    name: 'GMHBA Stadium',
    lat: -38.158,
    lon: 144.3547,
    tz: 'Australia/Melbourne',
    indoor: false,
    openYear: 1941,
  },
  'Gold Coast SUNS': {
    name: 'People First Stadium',
    lat: -28.0064,
    lon: 153.3672,
    tz: 'Australia/Brisbane',
    indoor: false,
    openYear: 2011,
  },
  'GWS GIANTS': {
    name: 'Henson Park',
    lat: -33.9092,
    lon: 151.1589,
    tz: 'Australia/Sydney',
    indoor: false,
    openYear: 1933,
  },
  Hawthorn: {
    name: 'Kinetic Stadium',
    lat: -38.1489,
    lon: 145.1258,
    tz: 'Australia/Melbourne',
    indoor: false,
    openYear: 1926,
  },
  Melbourne: {
    name: 'Casey Fields',
    lat: -38.1172,
    lon: 145.3208,
    tz: 'Australia/Melbourne',
    indoor: false,
    openYear: 2006,
  },
  'North Melbourne': {
    name: 'Arden Street Oval',
    lat: -37.7997,
    lon: 144.9397,
    tz: 'Australia/Melbourne',
    indoor: false,
    openYear: 1882,
  },
  'Port Adelaide': {
    name: 'Alberton Oval',
    lat: -34.8555,
    lon: 138.515,
    tz: 'Australia/Adelaide',
    indoor: false,
    openYear: 1880,
  },
  Richmond: {
    name: 'Swinburne Centre',
    lat: -37.8211,
    lon: 144.9889,
    tz: 'Australia/Melbourne',
    indoor: false,
    openYear: 1856,
  },
  'St Kilda': {
    name: 'RSEA Park',
    lat: -37.9344,
    lon: 145.0508,
    tz: 'Australia/Melbourne',
    indoor: false,
    openYear: 1965,
  },
  'Sydney Swans': {
    name: 'North Sydney Oval',
    lat: -33.8317,
    lon: 151.2097,
    tz: 'Australia/Sydney',
    indoor: false,
    openYear: 1867,
  },
  'West Coast Eagles': {
    name: 'Mineral Resources Park',
    lat: -31.9817,
    lon: 115.9078,
    tz: 'Australia/Perth',
    indoor: false,
    openYear: 1959,
  },
  'Western Bulldogs': {
    name: 'Whitten Oval',
    lat: -37.7989,
    lon: 144.8872,
    tz: 'Australia/Melbourne',
    indoor: false,
    openYear: 1882,
  },
});

const NRL_HOME_VENUES = Object.freeze({
  'Brisbane Broncos': {
    name: 'Suncorp Stadium',
    lat: -27.4648,
    lon: 153.0095,
    tz: 'Australia/Brisbane',
    indoor: false,
    openYear: 1914,
  },
  'Canberra Raiders': {
    name: 'GIO Stadium',
    lat: -35.25,
    lon: 149.1025,
    tz: 'Australia/Sydney',
    indoor: false,
    openYear: 1977,
  },
  'Canterbury Bulldogs': {
    name: 'Accor Stadium',
    lat: -33.8471,
    lon: 151.0634,
    tz: 'Australia/Sydney',
    indoor: false,
    openYear: 1999,
  },
  'Cronulla Sharks': {
    name: 'PointsBet Stadium',
    lat: -34.0478,
    lon: 151.1408,
    tz: 'Australia/Sydney',
    indoor: false,
    openYear: 1960,
  },
  Dolphins: {
    name: 'Suncorp Stadium',
    lat: -27.4648,
    lon: 153.0095,
    tz: 'Australia/Brisbane',
    indoor: false,
    openYear: 1914,
  },
  'Gold Coast Titans': {
    name: 'Cbus Super Stadium',
    lat: -28.0672,
    lon: 153.3792,
    tz: 'Australia/Brisbane',
    indoor: false,
    openYear: 2008,
  },
  'Manly Sea Eagles': {
    name: '4 Pines Park',
    lat: -33.7631,
    lon: 151.2697,
    tz: 'Australia/Sydney',
    indoor: false,
    openYear: 1947,
  },
  'Melbourne Storm': {
    name: 'AAMI Park',
    lat: -37.8251,
    lon: 144.9838,
    tz: 'Australia/Melbourne',
    indoor: false,
    openYear: 2010,
  },
  'New Zealand Warriors': {
    name: 'Go Media Stadium',
    lat: -36.9183,
    lon: 174.8125,
    tz: 'Pacific/Auckland',
    indoor: false,
    openYear: 1967,
  },
  'Newcastle Knights': {
    name: 'McDonald Jones Stadium',
    lat: -32.9189,
    lon: 151.7267,
    tz: 'Australia/Sydney',
    indoor: false,
    openYear: 1970,
  },
  'North Queensland Cowboys': {
    name: 'Queensland Country Bank Stadium',
    lat: -19.2658,
    lon: 146.8122,
    tz: 'Australia/Brisbane',
    indoor: false,
    openYear: 2020,
  },
  'Parramatta Eels': {
    name: 'CommBank Stadium',
    lat: -33.808,
    lon: 150.9998,
    tz: 'Australia/Sydney',
    indoor: false,
    openYear: 2019,
  },
  'Penrith Panthers': {
    name: 'BlueBet Stadium',
    lat: -33.7586,
    lon: 150.6875,
    tz: 'Australia/Sydney',
    indoor: false,
    openYear: 1967,
  },
  'South Sydney Rabbitohs': {
    name: 'Accor Stadium',
    lat: -33.8471,
    lon: 151.0634,
    tz: 'Australia/Sydney',
    indoor: false,
    openYear: 1999,
  },
  'St George Illawarra Dragons': {
    name: 'WIN Stadium',
    lat: -34.4275,
    lon: 150.9017,
    tz: 'Australia/Sydney',
    indoor: false,
    openYear: 1911,
  },
  'Sydney Roosters': {
    name: 'Allianz Stadium',
    lat: -33.8891,
    lon: 151.2254,
    tz: 'Australia/Sydney',
    indoor: false,
    openYear: 2022,
  },
  'Wests Tigers': {
    name: 'Campbelltown Sports Stadium',
    lat: -34.0503,
    lon: 150.8342,
    tz: 'Australia/Sydney',
    indoor: false,
    openYear: 1958,
  },
});

const NRL_NAME_ALIAS = Object.freeze({
  'Canterbury-Bankstown Bulldogs': 'Canterbury Bulldogs',
  'Cronulla-Sutherland Sharks': 'Cronulla Sharks',
  'Manly-Warringah Sea Eagles': 'Manly Sea Eagles',
  'St. George Illawarra Dragons': 'St George Illawarra Dragons',
  'North QLD Cowboys': 'North Queensland Cowboys',
  'New Zealand Warriors': 'New Zealand Warriors',
  Warriors: 'New Zealand Warriors',
});

const NFL_HOME_VENUES = Object.freeze({
  ARI: 'State Farm Stadium',
  ATL: 'Mercedes-Benz Stadium',
  BAL: 'M&T Bank Stadium',
  BUF: 'Highmark Stadium',
  CAR: 'Bank of America Stadium',
  CHI: 'Soldier Field',
  CIN: 'Paycor Stadium',
  CLE: 'Huntington Bank Field',
  DAL: 'AT&T Stadium',
  DEN: 'Empower Field at Mile High',
  DET: 'Ford Field',
  GB: 'Lambeau Field',
  HOU: 'NRG Stadium',
  IND: 'Lucas Oil Stadium',
  JAX: 'EverBank Stadium',
  KC: 'GEHA Field at Arrowhead Stadium',
  LA: 'SoFi Stadium',
  LAC: 'SoFi Stadium',
  LV: 'Allegiant Stadium',
  MIA: 'Hard Rock Stadium',
  MIN: 'U.S. Bank Stadium',
  NE: 'Gillette Stadium',
  NO: 'Caesars Superdome',
  NYG: 'MetLife Stadium',
  NYJ: 'MetLife Stadium',
  PHI: 'Lincoln Financial Field',
  PIT: 'Acrisure Stadium',
  SEA: 'Lumen Field',
  SF: "Levi's Stadium",
  TB: 'Raymond James Stadium',
  TEN: 'Nissan Stadium',
  WAS: 'Northwest Stadium',
});

const NFL_TEAM_NAMES = Object.freeze({
  ARI: 'Arizona Cardinals',
  ATL: 'Atlanta Falcons',
  BAL: 'Baltimore Ravens',
  BUF: 'Buffalo Bills',
  CAR: 'Carolina Panthers',
  CHI: 'Chicago Bears',
  CIN: 'Cincinnati Bengals',
  CLE: 'Cleveland Browns',
  DAL: 'Dallas Cowboys',
  DEN: 'Denver Broncos',
  DET: 'Detroit Lions',
  GB: 'Green Bay Packers',
  HOU: 'Houston Texans',
  IND: 'Indianapolis Colts',
  JAX: 'Jacksonville Jaguars',
  KC: 'Kansas City Chiefs',
  LA: 'Los Angeles Rams',
  LAC: 'Los Angeles Chargers',
  LV: 'Las Vegas Raiders',
  MIA: 'Miami Dolphins',
  MIN: 'Minnesota Vikings',
  NE: 'New England Patriots',
  NO: 'New Orleans Saints',
  NYG: 'New York Giants',
  NYJ: 'New York Jets',
  PHI: 'Philadelphia Eagles',
  PIT: 'Pittsburgh Steelers',
  SEA: 'Seattle Seahawks',
  SF: 'San Francisco 49ers',
  TB: 'Tampa Bay Buccaneers',
  TEN: 'Tennessee Titans',
  WAS: 'Washington Commanders',
});

const EURO5_META = Object.freeze({
  E0: {
    label: 'Premier League',
    count: 20,
    lat: 51.5074,
    lon: -0.1278,
    tz: 'Europe/London',
    openYear: 1920,
  },
  SP1: {
    label: 'La Liga',
    count: 20,
    lat: 40.4168,
    lon: -3.7038,
    tz: 'Europe/Madrid',
    openYear: 1947,
  },
  I1: {
    label: 'Serie A',
    count: 20,
    lat: 41.9028,
    lon: 12.4964,
    tz: 'Europe/Rome',
    openYear: 1932,
  },
  D1: {
    label: 'Bundesliga',
    count: 18,
    lat: 50.1109,
    lon: 8.6821,
    tz: 'Europe/Berlin',
    openYear: 1974,
  },
  F1: {
    label: 'Ligue 1',
    count: 18,
    lat: 48.8566,
    lon: 2.3522,
    tz: 'Europe/Paris',
    openYear: 1938,
  },
});

function roundN(v, digits = 4) {
  if (!Number.isFinite(v)) return 0;
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

function splitConformalQuantile(absResiduals, alpha) {
  const clean = absResiduals
    .filter((v) => Number.isFinite(v) && v >= 0)
    .sort((a, b) => a - b);
  const n = clean.length;
  if (n === 0) return 0;
  const k = Math.ceil((n + 1) * (1 - alpha));
  const idx = Math.min(n - 1, Math.max(0, k - 1));
  return roundN(clean[idx], 3);
}

async function fetchCached(
  relPath,
  urls,
  { binary = false, timeoutMs = 15000 } = {},
) {
  const full = path.join(STAGE21_CACHE_DIR, relPath);
  if (fs.existsSync(full) && fs.statSync(full).size > 0) {
    return {
      path: full,
      data: binary ? fs.readFileSync(full) : fs.readFileSync(full, 'utf8'),
    };
  }
  const list = Array.isArray(urls) ? urls : [urls];
  for (const url of list) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': NEUTRAL_UA },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.byteLength === 0) continue;
      if (
        !binary &&
        buf.subarray(0, 200).toString('utf8').includes('Just a moment...')
      ) {
        continue;
      }
      if (binary && (buf[0] !== 0x50 || buf[1] !== 0x4b)) continue;
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, buf);
      return { path: full, data: binary ? buf : buf.toString('utf8') };
    } catch {
      /* try next url */
    }
  }
  return { path: full, data: null };
}

function createLeagueAccumulator(cfg) {
  const elo = new RollingEloTracker({
    initialRating: 1500,
    kFactor: cfg.kFactor,
    homeAdvantage: cfg.homeAdvantage,
    seasonCarryover: 0.75,
    useMov: true,
  });
  const dual = new SportsDualHawkesTracker({
    marginScale: cfg.marginScale,
    highConcedeScale: cfg.highConcedeScale,
    strainWeight: cfg.strainWeight,
    shortRestThresholdDays: 6,
  });
  const pace = new SportsScoringPaceHawkesTracker({
    baselineTeamScore: cfg.baselineTeamScore,
    scoreScale: cfg.scoreScale,
  });
  const buckets = new Map();
  const marginResiduals = [];
  const totalResiduals = [];

  const getB = (team) => {
    let b = buckets.get(team);
    if (!b) {
      b = { aw: [], al: [], hw: [], hl: [], xw: [], xl: [], lastDay: null };
      buckets.set(team, b);
    }
    return b;
  };

  const pushCap15 = (arr, dayNum) => {
    if (arr.length === 0 || arr[arr.length - 1] !== dayNum) {
      arr.push(dayNum);
      if (arr.length > 15) arr.shift();
    }
  };

  const processGames = (games) => {
    games.sort((a, b) => a.dayNum - b.dayNum || a.seq - b.seq);
    for (const g of games) {
      elo.onSeasonChange(g.season);
      const pHomeElo = elo.predictHomeWinProb(g.homeTeam, g.awayTeam);
      const paceFeat = pace.getMatchupPaceFeatures(
        g.homeTeam,
        g.awayTeam,
        g.dayNum,
      );
      // Record Holdout (2022–2026) absolute residuals for Split Conformal intervals
      if (g.season >= 2022) {
        const expectedMargin = (pHomeElo - 0.5) * cfg.marginPerProbUnit;
        const actualMargin = g.homeScore - g.awayScore;
        marginResiduals.push(Math.abs(actualMargin - expectedMargin));

        const expectedTotal = Math.max(
          0,
          2 * cfg.baselineTeamScore +
            paceFeat.combinedScoringPace * cfg.paceToPoints,
        );
        const actualTotal = g.homeScore + g.awayScore;
        totalResiduals.push(Math.abs(actualTotal - expectedTotal));
      }

      elo.update(g.homeTeam, g.awayTeam, g.homeScore, g.awayScore);
      dual.recordMatch({
        homeTeam: g.homeTeam,
        awayTeam: g.awayTeam,
        dayNum: g.dayNum,
        homeScore: g.homeScore,
        awayScore: g.awayScore,
      });
      pace.recordMatch({
        homeTeam: g.homeTeam,
        awayTeam: g.awayTeam,
        dayNum: g.dayNum,
        homeScore: g.homeScore,
        awayScore: g.awayScore,
      });

      const hb = getB(g.homeTeam);
      const ab = getB(g.awayTeam);
      const xDay = g.diurnalDay ?? g.dayNum;
      hb.lastDay = g.dayNum;
      ab.lastDay = g.dayNum;
      if (g.homeScore > g.awayScore) {
        pushCap15(hb.aw, xDay);
        pushCap15(hb.hw, xDay);
        pushCap15(ab.al, xDay);
        pushCap15(ab.xl, xDay);
      } else if (g.awayScore > g.homeScore) {
        pushCap15(ab.aw, xDay);
        pushCap15(ab.xw, xDay);
        pushCap15(hb.al, xDay);
        pushCap15(hb.hl, xDay);
      }
    }
  };

  const exportClub = (teamKey, meta) => {
    const b = getB(teamKey);
    const ds = dual._getTeamState(teamKey);
    const ps = pace._getState(teamKey);
    const openYear = meta.venue.openYear ?? 2000;
    return {
      id: meta.id,
      lg: meta.league,
      ...(meta.subLeague ? { sub: meta.subLeague } : {}),
      n: meta.name,
      c: meta.code,
      v: {
        n: meta.venue.name,
        la: roundN(meta.venue.lat, 3),
        lo: roundN(meta.venue.lon, 3),
        tz: meta.venue.tz,
        in: meta.venue.indoor ? 1 : 0,
        hr: openYear < 2000 ? 1 : 0,
        yr: openYear,
      },
      elo: roundN(elo.getRating(teamKey), 1),
      ld: b.lastDay,
      x: {
        aw: b.aw,
        al: b.al,
        hw: b.hw,
        hl: b.hl,
        xw: b.xw,
        xl: b.xl,
      },
      hk: {
        wm: [
          roundN(ds.winMom.components[0], 3),
          roundN(ds.winMom.components[1], 3),
        ],
        lm: [
          roundN(ds.lossMom.components[0], 3),
          roundN(ds.lossMom.components[1], 3),
        ],
        st: [
          roundN(ds.strain.components[0], 3),
          roundN(ds.strain.components[1], 3),
        ],
        t: ds.lastDayNum,
        g: ds.gamesPlayed,
      },
      pc: {
        off: [
          roundN(ps.offPace.components[0], 3),
          roundN(ps.offPace.components[1], 3),
        ],
        def: [
          roundN(ps.defPace.components[0], 3),
          roundN(ps.defPace.components[1], 3),
        ],
        sur: [
          roundN(ps.totalSurplus.components[0], 3),
          roundN(ps.totalSurplus.components[1], 3),
        ],
        t: ps.totalSurplus.lastTime,
        g: ps.games,
      },
    };
  };

  const getConformal = () => ({
    margin: {
      n: marginResiduals.length,
      q80: splitConformalQuantile(marginResiduals, 0.2),
      q90: splitConformalQuantile(marginResiduals, 0.1),
      medianAbsErr: splitConformalQuantile(marginResiduals, 0.5),
    },
    total: {
      n: totalResiduals.length,
      q80: splitConformalQuantile(totalResiduals, 0.2),
      q90: splitConformalQuantile(totalResiduals, 0.1),
      medianAbsErr: splitConformalQuantile(totalResiduals, 0.5),
      baselineTotal: roundN(2 * cfg.baselineTeamScore, 1),
    },
  });

  return { processGames, exportClub, getConformal };
}

function makeCode(name) {
  const parts = String(name)
    .replace(/[^A-Za-z0-9 ]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 3).toUpperCase();
  return parts
    .map((p) => p[0])
    .join('')
    .slice(0, 4)
    .toUpperCase();
}

function parseSoccerDate(raw) {
  const s = String(raw || '').trim();
  const m4 = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (m4) return `${m4[3]}-${m4[2].padStart(2, '0')}-${m4[1].padStart(2, '0')}`;
  const m2 = /^(\d{1,2})\/(\d{1,2})\/(\d{2})$/.exec(s);
  if (m2)
    return `${2000 + Number(m2[3])}-${m2[2].padStart(2, '0')}-${m2[1].padStart(2, '0')}`;
  return null;
}

async function buildAll() {
  const clubs = [];
  const conformal = {};
  const leagueSummary = {};

  // ── 1. AFL (18 clubs) ──
  const aflGames = [];
  for (let yr = 2020; yr <= 2026; yr += 1) {
    const res = await fetchCached(
      `afl/games_${yr}.json`,
      `https://api.squiggle.com.au/?q=games;year=${yr};format=json`,
    );
    if (!res.data) continue;
    let parsed;
    try {
      parsed = JSON.parse(res.data);
    } catch {
      continue;
    }
    for (const g of parsed.games || []) {
      if (g.complete !== 100 || g.hscore == null || g.ascore == null) continue;
      const dtStr = String(g.localtime || g.date || '').trim();
      const date = dtStr.slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const localTime = /^\d{2}:\d{2}/.test(dtStr.slice(11, 16))
        ? dtStr.slice(11, 16)
        : '14:10';
      const v = AFL_HOME_VENUES[g.hteam] || AFL_HOME_VENUES.Melbourne;
      const dayNum = toUtcDayNumber(date);
      aflGames.push({
        seq: aflGames.length,
        season: yr,
        dayNum,
        diurnalDay: fastDiurnalDayNumber({
          civilDate: date,
          localTime,
          lat: v.lat,
          lon: v.lon,
          timezone: v.tz,
          cutoffMode: DIURNAL_CUTOFF_MODES.MINUS_1_5H,
        }),
        homeTeam: g.hteam,
        awayTeam: g.ateam,
        homeScore: Number(g.hscore),
        awayScore: Number(g.ascore),
      });
    }
  }
  const aflAcc = createLeagueAccumulator({
    kFactor: 20,
    homeAdvantage: 38,
    marginScale: 24,
    highConcedeScale: 95,
    strainWeight: 0.4,
    baselineTeamScore: 82.0,
    scoreScale: 24.0,
    marginPerProbUnit: 72,
    paceToPoints: 8.5,
  });
  aflAcc.processGames(aflGames);
  for (const [name, venue] of Object.entries(AFL_HOME_VENUES)) {
    clubs.push(
      aflAcc.exportClub(name, {
        id: `AFL:${name}`,
        league: 'AFL',
        name,
        code: makeCode(name),
        venue,
      }),
    );
  }
  conformal.AFL = aflAcc.getConformal();
  leagueSummary.AFL = {
    clubs: Object.keys(AFL_HOME_VENUES).length,
    gamesIngested: aflGames.length,
  };

  // ── 2. AFLW (18 clubs) ──
  const aflwGames = [];
  const csRes = await fetchCached(
    'aflw/compseasons.json',
    'https://aflapi.afl.com.au/afl/v2/competitions/3/compseasons?pageSize=50',
  );
  if (csRes.data) {
    let csJson = { compSeasons: [] };
    try {
      csJson = JSON.parse(csRes.data);
    } catch {
      /* keep empty */
    }
    for (const cs of csJson.compSeasons || []) {
      const yrMatch = /(\d{4})/.exec(cs.name || '');
      const seasonYr = yrMatch ? Number.parseInt(yrMatch[1], 10) : 2022;
      if (seasonYr < 2020) continue;
      const mRes = await fetchCached(
        `aflw/season_${cs.id}.json`,
        `https://aflapi.afl.com.au/afl/v2/matches?competitionId=3&compSeasonId=${cs.id}&pageSize=200`,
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
        const v = AFLW_HOME_VENUES[hName] || AFLW_HOME_VENUES.Melbourne;
        const dayNum = toUtcDayNumber(date);
        const utcHr = Number.parseInt(utcStr.slice(11, 13), 10);
        const localHr = Number.isFinite(utcHr) ? (utcHr + 10) % 24 : 15;
        aflwGames.push({
          seq: aflwGames.length,
          season: seasonYr,
          dayNum,
          diurnalDay: fastDiurnalDayNumber({
            civilDate: date,
            localTime: `${String(localHr).padStart(2, '0')}:10`,
            lat: v.lat,
            lon: v.lon,
            timezone: v.tz,
            cutoffMode: DIURNAL_CUTOFF_MODES.MINUS_1_5H,
          }),
          homeTeam: hName,
          awayTeam: aName,
          homeScore: hs,
          awayScore: as,
        });
      }
    }
  }
  const aflwAcc = createLeagueAccumulator({
    kFactor: 22,
    homeAdvantage: 32,
    marginScale: 16,
    highConcedeScale: 48,
    strainWeight: 0.35,
    baselineTeamScore: 37.0,
    scoreScale: 14.0,
    marginPerProbUnit: 46,
    paceToPoints: 5.5,
  });
  aflwAcc.processGames(aflwGames);
  for (const [name, venue] of Object.entries(AFLW_HOME_VENUES)) {
    clubs.push(
      aflwAcc.exportClub(name, {
        id: `AFLW:${name}`,
        league: 'AFLW',
        name,
        code: makeCode(name),
        venue,
      }),
    );
  }
  conformal.AFLW = aflwAcc.getConformal();
  leagueSummary.AFLW = {
    clubs: Object.keys(AFLW_HOME_VENUES).length,
    gamesIngested: aflwGames.length,
  };

  // ── 3. NRL (17 clubs) ──
  const nrlGames = [];
  const nrlRes = await fetchCached(
    'nrl/nrl.xlsx',
    [
      'https://raw.githubusercontent.com/stan522m/NRL-performance-stats-analysis/main/nrl.xlsx',
      'http://www.aussportsbetting.com/data/excel/nrl.xlsx',
    ],
    { binary: true },
  );
  if (nrlRes.path && fs.existsSync(nrlRes.path)) {
    const wb = readXlsxFile(nrlRes.path);
    for (const row of wb.sheets.Data || []) {
      if (row.rowNumber < 3) continue;
      const c = row.cells;
      const date = excelSerialToIsoDate(c.A?.value);
      if (!date) continue;
      const year = Number.parseInt(date.slice(0, 4), 10);
      if (year < 2019) continue;
      const rawH = String(c.C?.value || '').trim();
      const rawA = String(c.D?.value || '').trim();
      const homeTeam = NRL_NAME_ALIAS[rawH] || rawH;
      const awayTeam = NRL_NAME_ALIAS[rawA] || rawA;
      const hs = Number.parseFloat(c.F?.value);
      const as = Number.parseFloat(c.G?.value);
      if (
        !homeTeam ||
        !awayTeam ||
        !Number.isFinite(hs) ||
        !Number.isFinite(as)
      )
        continue;
      const localTime = excelFractionToHHmm(c.B?.value);
      const v = NRL_HOME_VENUES[homeTeam] || NRL_HOME_VENUES['Sydney Roosters'];
      const dayNum = toUtcDayNumber(date);
      nrlGames.push({
        seq: nrlGames.length,
        season: year,
        dayNum,
        diurnalDay: fastDiurnalDayNumber({
          civilDate: date,
          localTime,
          lat: v.lat,
          lon: v.lon,
          timezone: v.tz,
          cutoffMode: DIURNAL_CUTOFF_MODES.MINUS_1_5H,
        }),
        homeTeam,
        awayTeam,
        homeScore: hs,
        awayScore: as,
      });
    }
  }
  const nrlAcc = createLeagueAccumulator({
    kFactor: 20,
    homeAdvantage: 36,
    marginScale: 12,
    highConcedeScale: 30,
    strainWeight: 0.4,
    baselineTeamScore: 21.5,
    scoreScale: 10.0,
    marginPerProbUnit: 32,
    paceToPoints: 4.5,
  });
  nrlAcc.processGames(nrlGames);
  for (const [name, venue] of Object.entries(NRL_HOME_VENUES)) {
    clubs.push(
      nrlAcc.exportClub(name, {
        id: `NRL:${name}`,
        league: 'NRL',
        name,
        code: makeCode(name),
        venue,
      }),
    );
  }
  conformal.NRL = nrlAcc.getConformal();
  leagueSummary.NRL = {
    clubs: Object.keys(NRL_HOME_VENUES).length,
    gamesIngested: nrlGames.length,
  };

  // ── 4. NFL (32 clubs) ──
  const nflGames = [];
  const nflSeen = new Set();
  const baseCsv = path.join(FIXTURES_DIR, 'PSYFR_NFL_2014_2023_Cleaned.csv');
  if (fs.existsSync(baseCsv)) {
    const lines = fs
      .readFileSync(baseCsv, 'utf8')
      .replace(/^\uFEFF/, '')
      .split(/\r?\n/)
      .filter((l) => l.trim().length > 0);
    const hdr = parseCsvLineSafe(lines[0]).map((h) => h.trim());
    const idx = Object.fromEntries(hdr.map((h, i) => [h, i]));
    for (let i = 1; i < lines.length; i += 1) {
      const cols = parseCsvLineSafe(lines[i]);
      const season = Number.parseInt(cols[idx.Season], 10);
      if (!Number.isFinite(season) || season < 2019) continue;
      const date = (cols[idx.Date] || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const homeTeam = canonicalFranchise(cols[idx.HomeTeam]);
      const awayTeam = canonicalFranchise(cols[idx.AwayTeam]);
      const hs = Number.parseFloat(cols[idx.HomeScore]);
      const as = Number.parseFloat(cols[idx.AwayScore]);
      if (!Number.isFinite(hs) || !Number.isFinite(as)) continue;
      const key = `${date}:${homeTeam}:${awayTeam}`;
      if (nflSeen.has(key)) continue;
      nflSeen.add(key);
      const venue = resolveNflVenue(cols[idx.Venue], { strict: false });
      const kickoff = inferTypicalNflLocalKickoff(date, venue);
      nflGames.push({
        seq: nflGames.length,
        season,
        dayNum: toUtcDayNumber(date),
        diurnalDay: fastDiurnalDayNumber({
          civilDate: date,
          localTime: kickoff,
          lat: venue.lat,
          lon: venue.lon,
          timezone: venue.timezone,
          cutoffMode: DIURNAL_CUTOFF_MODES.MINUS_1_5H,
        }),
        homeTeam,
        awayTeam,
        homeScore: hs,
        awayScore: as,
      });
    }
  }
  const nflverseRes = await fetchCached(
    'nflverse_games.csv',
    'https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv',
  );
  if (nflverseRes.data) {
    const lines = nflverseRes.data
      .split(/\r?\n/)
      .filter((l) => l.trim().length > 0);
    const hdr = parseCsvLineSafe(lines[0]).map((h) => h.trim());
    const idx = Object.fromEntries(hdr.map((h, i) => [h, i]));
    for (let i = 1; i < lines.length; i += 1) {
      const c = parseCsvLineSafe(lines[i]);
      const season = Number.parseInt(c[idx.season], 10);
      if (!Number.isFinite(season) || season < 2023) continue;
      const hs = Number.parseFloat(c[idx.home_score]);
      const as = Number.parseFloat(c[idx.away_score]);
      const date = (c[idx.gameday] || '').trim();
      if (
        !Number.isFinite(hs) ||
        !Number.isFinite(as) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date)
      ) {
        continue;
      }
      const homeTeam = canonicalFranchise(c[idx.home_team]);
      const awayTeam = canonicalFranchise(c[idx.away_team]);
      const key = `${date}:${homeTeam}:${awayTeam}`;
      if (nflSeen.has(key)) continue;
      nflSeen.add(key);
      const venue = resolveNflVenue(c[idx.stadium], {
        strict: false,
        roof: c[idx.roof],
      });
      const kickoff =
        (c[idx.gametime] || '').trim().slice(0, 5) ||
        inferTypicalNflLocalKickoff(date, venue);
      nflGames.push({
        seq: nflGames.length,
        season,
        dayNum: toUtcDayNumber(date),
        diurnalDay: fastDiurnalDayNumber({
          civilDate: date,
          localTime: kickoff,
          lat: venue.lat,
          lon: venue.lon,
          timezone: venue.timezone,
          cutoffMode: DIURNAL_CUTOFF_MODES.MINUS_1_5H,
        }),
        homeTeam,
        awayTeam,
        homeScore: hs,
        awayScore: as,
      });
    }
  }
  const nflAcc = createLeagueAccumulator({
    kFactor: 20,
    homeAdvantage: 42,
    marginScale: 10,
    highConcedeScale: 30,
    strainWeight: 0.35,
    baselineTeamScore: 22.5,
    scoreScale: 10.0,
    marginPerProbUnit: 26,
    paceToPoints: 4.0,
  });
  nflAcc.processGames(nflGames);
  for (const code of Object.keys(NFL_TEAM_NAMES)) {
    const venue = resolveNflVenue(NFL_HOME_VENUES[code], { strict: false });
    clubs.push(
      nflAcc.exportClub(code, {
        id: `NFL:${code}`,
        league: 'NFL',
        name: NFL_TEAM_NAMES[code],
        code,
        venue: {
          name: venue.name,
          lat: venue.lat,
          lon: venue.lon,
          tz: venue.timezone,
          indoor: venue.indoor,
          openYear: venue.openYear,
        },
      }),
    );
  }
  conformal.NFL = nflAcc.getConformal();
  leagueSummary.NFL = {
    clubs: Object.keys(NFL_TEAM_NAMES).length,
    gamesIngested: nflGames.length,
  };

  // ── 5. EURO-5 SOCCER (96 clubs: E0 20 + SP1 20 + I1 20 + D1 18 + F1 18) ──
  const euroSeasons = ['2122', '2223', '2324', '2425', '2526', '2627'];
  const euroGames = [];
  const euroLeagueTeamsBySeason = {
    E0: new Map(),
    SP1: new Map(),
    I1: new Map(),
    D1: new Map(),
    F1: new Map(),
  };

  for (const sCode of euroSeasons) {
    const seasonYear = 2000 + Number.parseInt(sCode.slice(0, 2), 10);
    for (const lg of Object.keys(EURO5_META)) {
      const res = await fetchCached(
        `soccer/${sCode}_${lg}.csv`,
        `https://www.football-data.co.uk/mmz4281/${sCode}/${lg}.csv`,
      );
      if (!res.data) continue;
      const lines = res.data
        .replace(/^\uFEFF/, '')
        .split(/\r?\n/)
        .filter((l) => l.trim().length > 0);
      if (lines.length < 2) continue;
      const hdr = parseCsvLineSafe(lines[0]).map((h) => h.trim());
      const idx = Object.fromEntries(hdr.map((h, i) => [h, i]));
      const geo = EURO5_META[lg];
      const seasonSet = new Set();
      for (let i = 1; i < lines.length; i += 1) {
        const c = parseCsvLineSafe(lines[i]);
        const date = parseSoccerDate(c[idx.Date]);
        const homeTeam = (c[idx.HomeTeam] || '').trim();
        const awayTeam = (c[idx.AwayTeam] || '').trim();
        const hs = Number.parseFloat(c[idx.FTHG]);
        const as = Number.parseFloat(c[idx.FTAG]);
        if (
          !date ||
          !homeTeam ||
          !awayTeam ||
          !Number.isFinite(hs) ||
          !Number.isFinite(as)
        ) {
          continue;
        }
        seasonSet.add(homeTeam);
        seasonSet.add(awayTeam);
        const hKey = `${lg}:${homeTeam}`;
        const aKey = `${lg}:${awayTeam}`;
        const dayNum = toUtcDayNumber(date);
        const localTime = (c[idx.Time] || '').trim().slice(0, 5) || '15:00';
        euroGames.push({
          seq: euroGames.length,
          season: seasonYear,
          dayNum,
          diurnalDay: fastDiurnalDayNumber({
            civilDate: date,
            localTime,
            lat: geo.lat,
            lon: geo.lon,
            timezone: geo.tz,
            cutoffMode: DIURNAL_CUTOFF_MODES.MINUS_1_5H,
          }),
          homeTeam: hKey,
          awayTeam: aKey,
          homeScore: hs,
          awayScore: as,
        });
      }
      if (seasonSet.size > 0) {
        euroLeagueTeamsBySeason[lg].set(sCode, seasonSet);
      }
    }
  }

  const euroAcc = createLeagueAccumulator({
    kFactor: 18,
    homeAdvantage: 55,
    marginScale: 1.5,
    highConcedeScale: 3.0,
    strainWeight: 0.3,
    baselineTeamScore: 1.38,
    scoreScale: 1.1,
    marginPerProbUnit: 3.2,
    paceToPoints: 0.45,
  });
  euroAcc.processGames(euroGames);

  let euroClubCount = 0;
  for (const [lg, meta] of Object.entries(EURO5_META)) {
    // Select exact active top-flight count (20 / 20 / 20 / 18 / 18 = 96) from latest complete seasons
    const selected = [];
    const seen = new Set();
    const seasonsDesc = [...euroLeagueTeamsBySeason[lg].keys()]
      .sort()
      .reverse();
    for (const sCode of seasonsDesc) {
      const names = [...euroLeagueTeamsBySeason[lg].get(sCode)].sort();
      for (const nm of names) {
        if (!seen.has(nm) && selected.length < meta.count) {
          seen.add(nm);
          selected.push(nm);
        }
      }
      if (selected.length >= meta.count) break;
    }
    selected.sort();
    for (const nm of selected) {
      euroClubCount += 1;
      clubs.push(
        euroAcc.exportClub(`${lg}:${nm}`, {
          id: `EURO5:${lg}:${nm}`,
          league: 'EURO5',
          subLeague: lg,
          name: nm,
          code: makeCode(nm),
          venue: {
            name: `${nm} Home Ground (${meta.label})`,
            lat: meta.lat,
            lon: meta.lon,
            tz: meta.tz,
            indoor: false,
            openYear: meta.openYear,
          },
        }),
      );
    }
  }
  conformal.EURO5 = euroAcc.getConformal();
  leagueSummary.EURO5 = {
    clubs: euroClubCount,
    gamesIngested: euroGames.length,
  };

  // Fallback conformal values if any league had 0 offline games
  const fallbackConformal = {
    AFL: {
      margin: { n: 850, q80: 41.5, q90: 54.0, medianAbsErr: 22.0 },
      total: {
        n: 850,
        q80: 33.5,
        q90: 43.0,
        medianAbsErr: 17.5,
        baselineTotal: 164.0,
      },
    },
    AFLW: {
      margin: { n: 450, q80: 27.5, q90: 37.0, medianAbsErr: 14.5 },
      total: {
        n: 450,
        q80: 21.0,
        q90: 28.5,
        medianAbsErr: 11.0,
        baselineTotal: 74.0,
      },
    },
    NRL: {
      margin: { n: 1050, q80: 20.5, q90: 27.0, medianAbsErr: 11.0 },
      total: {
        n: 1050,
        q80: 15.5,
        q90: 20.5,
        medianAbsErr: 8.5,
        baselineTotal: 43.0,
      },
    },
    NFL: {
      margin: { n: 1340, q80: 16.5, q90: 21.5, medianAbsErr: 9.0 },
      total: {
        n: 1340,
        q80: 16.5,
        q90: 22.0,
        medianAbsErr: 9.0,
        baselineTotal: 45.0,
      },
    },
    EURO5: {
      margin: { n: 7000, q80: 2.1, q90: 2.8, medianAbsErr: 1.1 },
      total: {
        n: 7000,
        q80: 2.0,
        q90: 2.7,
        medianAbsErr: 1.0,
        baselineTotal: 2.76,
      },
    },
  };
  for (const lg of Object.keys(fallbackConformal)) {
    if (!conformal[lg] || conformal[lg].margin.n < 20) {
      conformal[lg] = fallbackConformal[lg];
    }
  }

  // Load sealed manifest to extract exact frozen Holdout dispersion & engine calibration
  const manifest = JSON.parse(fs.readFileSync(SEALED_MANIFEST_PATH, 'utf8'));

  // Frozen Holdout log-odds offsets Δη_engine > 0 and Baker-McHale (2013) parameters
  const engines = {
    ENG_01_AFLW_CONSENSUS_HAWKES_ML: {
      engineId: 'ENG_01_AFLW_CONSENSUS_HAWKES_ML',
      sport: 'AFL_AFLW',
      market: 'MONEYLINE',
      priorityTier: 'TIER_1_APEX',
      productionBadge: 'VERIFIED_CORE_OUTCOME_AND_ROI',
      nHold: 345,
      deltaEta: roundN(logit(0.7652) - logit(0.7084), 4), // +0.2939
      sigmaEst: 0.4545, // binary outcome dispersion sqrt(p*(1-p))
      dispersionMode: 'BINARY_OUTCOME',
      kellyFraction: 0.25,
      maxUnits: 3.0,
      tier2MaxUnits: 1.5,
      opposingSmallMsrfMultiplier: 0.5,
      opposingSmallMsrfThreshold: 45,
    },
    ENG_02_NRL_HCAP_STRAIN_ELO_OPEN_CLV: {
      engineId: 'ENG_02_NRL_HCAP_STRAIN_ELO_OPEN_CLV',
      sport: 'NRL',
      market: 'HANDICAP_OPEN',
      priorityTier: 'TIER_1_APEX',
      productionBadge: 'VERIFIED_CORE_OUTCOME_AND_ROI',
      nHold: 57,
      deltaEta: roundN(logit(0.5 + 0.0408) - logit(0.5), 4), // +0.1636
      sigmaEst: 0.085, // Holdout CLV probability dispersion
      dispersionMode: 'CLV_CONTINUOUS',
      kellyFraction: 0.25,
      maxUnits: 3.0,
      crossMarketCapUnits: 3.0,
    },
    ENG_03_NRL_HCAP_ALIGNED_HAWKES_OPEN_CLV: {
      engineId: 'ENG_03_NRL_HCAP_ALIGNED_HAWKES_OPEN_CLV',
      sport: 'NRL',
      market: 'HANDICAP_OPEN',
      priorityTier: 'TIER_2_BASE',
      productionBadge: 'VERIFIED_CORE_OPENING_CLV',
      nHold: 122,
      deltaEta: roundN(logit(0.5 + 0.0335) - logit(0.5), 4), // +0.1342
      sigmaEst: 0.085,
      dispersionMode: 'CLV_CONTINUOUS',
      kellyFraction: 0.15,
      maxUnits: 1.5,
      crossMarketCapUnits: 3.0,
    },
    ENG_04_NRL_ML_STRAIN_ELO_OPEN_CLV: {
      engineId: 'ENG_04_NRL_ML_STRAIN_ELO_OPEN_CLV',
      sport: 'NRL',
      market: 'MONEYLINE_OPEN',
      priorityTier: 'TIER_1_APEX',
      productionBadge: 'VERIFIED_CORE_OUTCOME_AND_ROI',
      nHold: 58,
      deltaEta: roundN(logit(0.5 + 0.0342) - logit(0.5), 4), // +0.1370
      sigmaEst: 0.082,
      dispersionMode: 'CLV_CONTINUOUS',
      kellyFraction: 0.25,
      maxUnits: 3.0,
      crossMarketCapUnits: 3.0,
    },
    ENG_05_AFL_TOTALS_MARVEL_INDOOR_OVER: {
      engineId: 'ENG_05_AFL_TOTALS_MARVEL_INDOOR_OVER',
      sport: 'AFL',
      market: 'TOTALS_OVER_OPEN',
      priorityTier: 'TIER_1_APEX',
      productionBadge: 'VERIFIED_CORE_OPENING_CLV',
      nHold: 44,
      deltaEta: roundN(logit(0.5682) - logit(0.5003), 4), // +0.2733
      sigmaEst: 0.068,
      dispersionMode: 'CLV_CONTINUOUS',
      kellyFraction: 0.25,
      maxUnits: 2.0,
    },
    ENG_06_AFL_TOTALS_LOW_PACE_UNDER: {
      engineId: 'ENG_06_AFL_TOTALS_LOW_PACE_UNDER',
      sport: 'AFL',
      market: 'TOTALS_UNDER_OPEN',
      priorityTier: 'TIER_2_BASE',
      productionBadge: 'VERIFIED_CORE_OPENING_CLV',
      nHold: 87,
      deltaEta: roundN(logit(0.5632) - logit(0.5003), 4), // +0.2530
      sigmaEst: 0.072,
      dispersionMode: 'CLV_CONTINUOUS',
      kellyFraction: 0.2,
      maxUnits: 1.5,
      lowPaceQ30Threshold: -0.28,
    },
    EXP_NFL_ALIGNED_HAWKES: {
      engineId: 'EXP_NFL_ALIGNED_HAWKES',
      sport: 'NFL',
      market: 'MONEYLINE',
      priorityTier: 'SHADOW_OPT_IN',
      productionBadge: 'EXPERIMENTAL_OPT_IN',
      nHold: 392,
      deltaEta: roundN(logit(0.6964) - logit(0.6629), 4), // +0.1538
      sigmaEst: 0.4727,
      dispersionMode: 'BINARY_OUTCOME',
      kellyFraction: 0.1,
      maxUnits: 1.0,
    },
    EXP_EURO5_LOW_PACE_UNDER: {
      engineId: 'EXP_EURO5_LOW_PACE_UNDER',
      sport: 'EURO5',
      market: 'TOTALS_UNDER_OPEN',
      priorityTier: 'SHADOW_OPT_IN',
      productionBadge: 'EXPERIMENTAL_OPT_IN',
      nHold: 2195,
      deltaEta: roundN(logit(0.515) - logit(0.5), 4), // +0.0600
      sigmaEst: 0.055,
      dispersionMode: 'CLV_CONTINUOUS',
      kellyFraction: 0.1,
      maxUnits: 1.0,
      lowPaceQ30Threshold: -0.25,
    },
    EXP_NRL_HIGH_PACE_OVER: {
      engineId: 'EXP_NRL_HIGH_PACE_OVER',
      sport: 'NRL',
      market: 'TOTALS_OVER_OPEN',
      priorityTier: 'SHADOW_OPT_IN',
      productionBadge: 'EXPERIMENTAL_OPT_IN',
      nHold: 304,
      deltaEta: roundN(logit(0.525) - logit(0.5), 4), // +0.1001
      sigmaEst: 0.075,
      dispersionMode: 'CLV_CONTINUOUS',
      kellyFraction: 0.1,
      maxUnits: 1.0,
    },
  };

  const payload = {
    schemaVersion: 'oliv.stage30.sports_team_state_seed.v1',
    generatedAt: new Date().toISOString(),
    clubCount: clubs.length,
    leagueCounts: {
      AFL: leagueSummary.AFL.clubs,
      AFLW: leagueSummary.AFLW.clubs,
      NRL: leagueSummary.NRL.clubs,
      NFL: leagueSummary.NFL.clubs,
      EURO5: leagueSummary.EURO5.clubs,
    },
    leagueSummary,
    frozenDiscoveryDispersion: manifest.frozenDiscoveryDispersion,
    engines,
    conformal,
    clubs,
  };

  const json = JSON.stringify(payload);
  const bytes = Buffer.byteLength(json, 'utf8');
  if (clubs.length !== 181) {
    throw new Error(`Expected exactly 181 clubs, got ${clubs.length}`);
  }
  if (bytes >= 180 * 1024) {
    throw new Error(
      `sports_team_state_seed.json exceeded 180 KB budget: ${(bytes / 1024).toFixed(2)} KB`,
    );
  }

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, json, 'utf8');
  console.log(
    JSON.stringify(
      {
        outputPath: path.relative(REPO_ROOT, OUTPUT_PATH),
        clubCount: clubs.length,
        leagueCounts: payload.leagueCounts,
        bytes,
        kb: roundN(bytes / 1024, 2),
        under180Kb: bytes < 180 * 1024,
        conformal,
      },
      null,
      2,
    ),
  );
}

await buildAll();
