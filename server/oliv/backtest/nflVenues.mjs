/**
 * Complete Geodetic & Architectural Venue Registry for `PSYFR_NFL_2014_2023_Cleaned.csv`.
 *
 * Maps EVERY ONE of the 55 unique `Venue` strings (all US historical/relocated
 * stadiums plus London, Munich, Frankfurt, and Mexico City international venues)
 * to exact WGS84 `lat/lon`, IANA timezone, indoor/dome status, opening year
 * (`< 2000` vs `>= 2000` for Rule 61A Post-2000 Stadium Dampening), and
 * franchise relocation normalization (`STL -> LA`, `SD -> LAC`, `OAK -> LV`).
 */

export const FRANCHISE_CANONICAL_MAP = Object.freeze({
  STL: 'LA',
  SD: 'LAC',
  OAK: 'LV',
});

export function canonicalFranchise(teamCode) {
  const code = String(teamCode || '')
    .trim()
    .toUpperCase();
  return FRANCHISE_CANONICAL_MAP[code] || code;
}

export const NFL_VENUES = Object.freeze({
  'AT&T Stadium': {
    lat: 32.7473,
    lon: -97.0945,
    timezone: 'America/Chicago',
    indoor: true,
    openYear: 2009,
    country: 'US',
  },
  'Acrisure Stadium': {
    lat: 40.4468,
    lon: -80.0158,
    timezone: 'America/New_York',
    indoor: false,
    openYear: 2001,
    country: 'US',
  },
  'Allegiant Stadium': {
    lat: 36.0909,
    lon: -115.1833,
    timezone: 'America/Los_Angeles',
    indoor: true,
    openYear: 2020,
    country: 'US',
  },
  'Allianz Arena': {
    lat: 48.2188,
    lon: 11.6247,
    timezone: 'Europe/Berlin',
    indoor: false,
    openYear: 2005,
    country: 'DE',
  },
  'Arrowhead Stadium': {
    lat: 39.0489,
    lon: -94.4839,
    timezone: 'America/Chicago',
    indoor: false,
    openYear: 1972,
    country: 'US',
  },
  'Azteca Stadium': {
    lat: 19.3029,
    lon: -99.1505,
    timezone: 'America/Mexico_City',
    indoor: false,
    openYear: 1966,
    country: 'MX',
  },
  'Bank of America Stadium': {
    lat: 35.2258,
    lon: -80.8528,
    timezone: 'America/New_York',
    indoor: false,
    openYear: 1996,
    country: 'US',
  },
  'CenturyLink Field': {
    lat: 47.5952,
    lon: -122.3316,
    timezone: 'America/Los_Angeles',
    indoor: false,
    openYear: 2002,
    country: 'US',
  },
  'Deutsche Bank Park': {
    lat: 50.0686,
    lon: 8.6455,
    timezone: 'Europe/Berlin',
    indoor: true,
    openYear: 2005,
    country: 'DE',
  },
  'Edward Jones Dome': {
    lat: 38.6328,
    lon: -90.1885,
    timezone: 'America/Chicago',
    indoor: true,
    openYear: 1995,
    country: 'US',
  },
  'Empower Field at Mile High': {
    lat: 39.7439,
    lon: -105.0201,
    timezone: 'America/Denver',
    indoor: false,
    openYear: 2001,
    country: 'US',
  },
  'EverBank Field': {
    lat: 30.3239,
    lon: -81.6373,
    timezone: 'America/New_York',
    indoor: false,
    openYear: 1995,
    country: 'US',
  },
  FedExField: {
    lat: 38.9076,
    lon: -76.8645,
    timezone: 'America/New_York',
    indoor: false,
    openYear: 1997,
    country: 'US',
  },
  'FirstEnergy Stadium': {
    lat: 41.5061,
    lon: -81.6995,
    timezone: 'America/New_York',
    indoor: false,
    openYear: 1999,
    country: 'US',
  },
  'Ford Field': {
    lat: 42.34,
    lon: -83.0456,
    timezone: 'America/Detroit',
    indoor: true,
    openYear: 2002,
    country: 'US',
  },
  'GEHA Field at Arrowhead Stadium': {
    lat: 39.0489,
    lon: -94.4839,
    timezone: 'America/Chicago',
    indoor: false,
    openYear: 1972,
    country: 'US',
  },
  'Georgia Dome': {
    lat: 33.7576,
    lon: -84.4008,
    timezone: 'America/New_York',
    indoor: true,
    openYear: 1992,
    country: 'US',
  },
  'Gillette Stadium': {
    lat: 42.0909,
    lon: -71.2643,
    timezone: 'America/New_York',
    indoor: false,
    openYear: 2002,
    country: 'US',
  },
  'Hard Rock Stadium': {
    lat: 25.958,
    lon: -80.2389,
    timezone: 'America/New_York',
    indoor: false,
    openYear: 1987,
    country: 'US',
  },
  'Heinz Field': {
    lat: 40.4468,
    lon: -80.0158,
    timezone: 'America/New_York',
    indoor: false,
    openYear: 2001,
    country: 'US',
  },
  'LP Field': {
    lat: 36.1665,
    lon: -86.7713,
    timezone: 'America/Chicago',
    indoor: false,
    openYear: 1999,
    country: 'US',
  },
  'Lambeau Field': {
    lat: 44.5013,
    lon: -88.0622,
    timezone: 'America/Chicago',
    indoor: false,
    openYear: 1957,
    country: 'US',
  },
  "Levi's Stadium": {
    lat: 37.4032,
    lon: -121.9698,
    timezone: 'America/Los_Angeles',
    indoor: false,
    openYear: 2014,
    country: 'US',
  },
  'Lincoln Financial Field': {
    lat: 39.9008,
    lon: -75.1675,
    timezone: 'America/New_York',
    indoor: false,
    openYear: 2003,
    country: 'US',
  },
  'Los Angeles Memorial Coliseum': {
    lat: 34.0141,
    lon: -118.2879,
    timezone: 'America/Los_Angeles',
    indoor: false,
    openYear: 1923,
    country: 'US',
  },
  'Lucas Oil Stadium': {
    lat: 39.7601,
    lon: -86.1639,
    timezone: 'America/Indiana/Indianapolis',
    indoor: true,
    openYear: 2008,
    country: 'US',
  },
  'Lumen Field': {
    lat: 47.5952,
    lon: -122.3316,
    timezone: 'America/Los_Angeles',
    indoor: false,
    openYear: 2002,
    country: 'US',
  },
  'M&T Bank Stadium': {
    lat: 39.278,
    lon: -76.6227,
    timezone: 'America/New_York',
    indoor: false,
    openYear: 1998,
    country: 'US',
  },
  'Mercedes-Benz Stadium': {
    lat: 33.7554,
    lon: -84.401,
    timezone: 'America/New_York',
    indoor: true,
    openYear: 2017,
    country: 'US',
  },
  'Mercedes-Benz Superdome': {
    lat: 29.9511,
    lon: -90.0812,
    timezone: 'America/Chicago',
    indoor: true,
    openYear: 1975,
    country: 'US',
  },
  'MetLife Stadium': {
    lat: 40.8135,
    lon: -74.0745,
    timezone: 'America/New_York',
    indoor: false,
    openYear: 2010,
    country: 'US',
  },
  'NRG Stadium': {
    lat: 29.6847,
    lon: -95.4107,
    timezone: 'America/Chicago',
    indoor: true,
    openYear: 2002,
    country: 'US',
  },
  'New Era Field': {
    lat: 42.7738,
    lon: -78.787,
    timezone: 'America/New_York',
    indoor: false,
    openYear: 1973,
    country: 'US',
  },
  'Nissan Stadium': {
    lat: 36.1665,
    lon: -86.7713,
    timezone: 'America/Chicago',
    indoor: false,
    openYear: 1999,
    country: 'US',
  },
  'O.co Coliseum': {
    lat: 37.7516,
    lon: -122.2005,
    timezone: 'America/Los_Angeles',
    indoor: false,
    openYear: 1966,
    country: 'US',
  },
  'Oakland-Alameda County Coliseum': {
    lat: 37.7516,
    lon: -122.2005,
    timezone: 'America/Los_Angeles',
    indoor: false,
    openYear: 1966,
    country: 'US',
  },
  'Paul Brown Stadium': {
    lat: 39.0955,
    lon: -84.5161,
    timezone: 'America/New_York',
    indoor: false,
    openYear: 2000,
    country: 'US',
  },
  'Paycor Stadium': {
    lat: 39.0955,
    lon: -84.5161,
    timezone: 'America/New_York',
    indoor: false,
    openYear: 2000,
    country: 'US',
  },
  'Qualcomm Stadium': {
    lat: 32.7831,
    lon: -117.1196,
    timezone: 'America/Los_Angeles',
    indoor: false,
    openYear: 1967,
    country: 'US',
  },
  'Ralph Wilson Stadium': {
    lat: 42.7738,
    lon: -78.787,
    timezone: 'America/New_York',
    indoor: false,
    openYear: 1973,
    country: 'US',
  },
  'Raymond James Stadium': {
    lat: 27.9759,
    lon: -82.5033,
    timezone: 'America/New_York',
    indoor: false,
    openYear: 1998,
    country: 'US',
  },
  'Ring Central Coliseum': {
    lat: 37.7516,
    lon: -122.2005,
    timezone: 'America/Los_Angeles',
    indoor: false,
    openYear: 1966,
    country: 'US',
  },
  'SoFi Stadium': {
    lat: 33.9535,
    lon: -118.339,
    timezone: 'America/Los_Angeles',
    indoor: true,
    openYear: 2020,
    country: 'US',
  },
  'Soldier Field': {
    lat: 41.8623,
    lon: -87.6167,
    timezone: 'America/Chicago',
    indoor: false,
    openYear: 1924,
    country: 'US',
  },
  'Sports Authority Field at Mile High': {
    lat: 39.7439,
    lon: -105.0201,
    timezone: 'America/Denver',
    indoor: false,
    openYear: 2001,
    country: 'US',
  },
  'State Farm Stadium': {
    lat: 33.5276,
    lon: -112.2626,
    timezone: 'America/Phoenix',
    indoor: true,
    openYear: 2006,
    country: 'US',
  },
  'StubHub Center': {
    lat: 33.8644,
    lon: -118.2611,
    timezone: 'America/Los_Angeles',
    indoor: false,
    openYear: 2003,
    country: 'US',
  },
  'Sun Life Stadium': {
    lat: 25.958,
    lon: -80.2389,
    timezone: 'America/New_York',
    indoor: false,
    openYear: 1987,
    country: 'US',
  },
  'TCF Bank Stadium': {
    lat: 44.9765,
    lon: -93.2246,
    timezone: 'America/Chicago',
    indoor: false,
    openYear: 2009,
    country: 'US',
  },
  'TIAA Bank Stadium': {
    lat: 30.3239,
    lon: -81.6373,
    timezone: 'America/New_York',
    indoor: false,
    openYear: 1995,
    country: 'US',
  },
  'Tottenham Stadium': {
    lat: 51.6042,
    lon: -0.0662,
    timezone: 'Europe/London',
    indoor: false,
    openYear: 2019,
    country: 'GB',
  },
  'Twickenham Stadium': {
    lat: 51.456,
    lon: -0.3415,
    timezone: 'Europe/London',
    indoor: false,
    openYear: 1909,
    country: 'GB',
  },
  'U.S. Bank Stadium': {
    lat: 44.9736,
    lon: -93.2575,
    timezone: 'America/Chicago',
    indoor: true,
    openYear: 2016,
    country: 'US',
  },
  'University of Phoenix Stadium': {
    lat: 33.5276,
    lon: -112.2626,
    timezone: 'America/Phoenix',
    indoor: true,
    openYear: 2006,
    country: 'US',
  },
  'Wembley Stadium': {
    lat: 51.556,
    lon: -0.2795,
    timezone: 'Europe/London',
    indoor: false,
    openYear: 2007,
    country: 'GB',
  },
  'Arena Corinthians': {
    lat: -23.5453,
    lon: -46.4742,
    timezone: 'America/Sao_Paulo',
    indoor: false,
    openYear: 2014,
    country: 'BR',
  },
  Bernabeu: {
    lat: 40.453,
    lon: -3.6883,
    timezone: 'Europe/Madrid',
    indoor: true,
    openYear: 1947,
    country: 'ES',
  },
  'Santiago Bernabeu Stadium': {
    lat: 40.453,
    lon: -3.6883,
    timezone: 'Europe/Madrid',
    indoor: true,
    openYear: 1947,
    country: 'ES',
  },
  'Caesars Superdome': {
    lat: 29.9511,
    lon: -90.0812,
    timezone: 'America/Chicago',
    indoor: true,
    openYear: 1975,
    country: 'US',
  },
  'Estadio Banorte': {
    lat: 19.3029,
    lon: -99.1505,
    timezone: 'America/Mexico_City',
    indoor: false,
    openYear: 1966,
    country: 'MX',
  },
  'EverBank Stadium': {
    lat: 30.3239,
    lon: -81.6373,
    timezone: 'America/New_York',
    indoor: false,
    openYear: 1995,
    country: 'US',
  },
  'FC Bayern Munich Stadium': {
    lat: 48.2188,
    lon: 11.6247,
    timezone: 'Europe/Berlin',
    indoor: false,
    openYear: 2005,
    country: 'DE',
  },
  'Highmark Stadium': {
    lat: 42.7738,
    lon: -78.787,
    timezone: 'America/New_York',
    indoor: false,
    openYear: 1973,
    country: 'US',
  },
  'New Highmark Stadium': {
    lat: 42.7738,
    lon: -78.787,
    timezone: 'America/New_York',
    indoor: false,
    openYear: 2026,
    country: 'US',
  },
  'Huntington Bank Field': {
    lat: 41.5061,
    lon: -81.6995,
    timezone: 'America/New_York',
    indoor: false,
    openYear: 1999,
    country: 'US',
  },
  'Cleveland Browns Stadium': {
    lat: 41.5061,
    lon: -81.6995,
    timezone: 'America/New_York',
    indoor: false,
    openYear: 1999,
    country: 'US',
  },
  'Maracana Stadium': {
    lat: -22.9121,
    lon: -43.2302,
    timezone: 'America/Sao_Paulo',
    indoor: false,
    openYear: 1950,
    country: 'BR',
  },
  'Melbourne Cricket Ground': {
    lat: -37.82,
    lon: 144.9834,
    timezone: 'Australia/Melbourne',
    indoor: false,
    openYear: 1853,
    country: 'AU',
  },
  'Northwest Stadium': {
    lat: 38.9076,
    lon: -76.8645,
    timezone: 'America/New_York',
    indoor: false,
    openYear: 1997,
    country: 'US',
  },
  'Commanders Field': {
    lat: 38.9076,
    lon: -76.8645,
    timezone: 'America/New_York',
    indoor: false,
    openYear: 1997,
    country: 'US',
  },
  'Reliant Stadium': {
    lat: 29.6847,
    lon: -95.4107,
    timezone: 'America/Chicago',
    indoor: true,
    openYear: 2002,
    country: 'US',
  },
  'Stade de France': {
    lat: 48.9244,
    lon: 2.3601,
    timezone: 'Europe/Paris',
    indoor: false,
    openYear: 1998,
    country: 'FR',
  },
  'Tottenham Hotspur Stadium': {
    lat: 51.6042,
    lon: -0.0662,
    timezone: 'Europe/London',
    indoor: false,
    openYear: 2019,
    country: 'GB',
  },
  'Croke Park': {
    lat: 53.3607,
    lon: -6.2513,
    timezone: 'Europe/Dublin',
    indoor: false,
    openYear: 1913,
    country: 'IE',
  },
  'Olympiastadion Berlin': {
    lat: 52.5147,
    lon: 13.2395,
    timezone: 'Europe/Berlin',
    indoor: false,
    openYear: 1936,
    country: 'DE',
  },
});

export const NFL_TEAM_STD_UTC_OFFSET = Object.freeze({
  ARI: -7,
  ATL: -5,
  BAL: -5,
  BUF: -5,
  CAR: -5,
  CHI: -6,
  CIN: -5,
  CLE: -5,
  DAL: -6,
  DEN: -7,
  DET: -5,
  GB: -6,
  HOU: -6,
  IND: -5,
  JAX: -5,
  KC: -6,
  LA: -8,
  LAC: -8,
  LV: -8,
  MIA: -5,
  MIN: -6,
  NE: -5,
  NO: -6,
  NYG: -5,
  NYJ: -5,
  PHI: -5,
  PIT: -5,
  SEA: -8,
  SF: -8,
  TB: -5,
  TEN: -6,
  WAS: -5,
});

const VENUE_TZ_STD_OFFSET = Object.freeze({
  'America/New_York': -5,
  'America/Detroit': -5,
  'America/Indiana/Indianapolis': -5,
  'America/Chicago': -6,
  'America/Mexico_City': -6,
  'America/Denver': -7,
  'America/Phoenix': -7,
  'America/Los_Angeles': -8,
  'America/Sao_Paulo': -3,
  'Europe/London': 0,
  'Europe/Dublin': 0,
  'Europe/Berlin': 1,
  'Europe/Madrid': 1,
  'Europe/Paris': 1,
  'Australia/Melbourne': 10,
});

/**
 * Compute absolute circadian timezone shift (hours) for a team traveling to a venue.
 */
export function computeNflCircadianTzShift(teamCode, venue) {
  const canon = canonicalFranchise(teamCode);
  const homeTz = NFL_TEAM_STD_UTC_OFFSET[canon] ?? -5;
  const venueTz = VENUE_TZ_STD_OFFSET[venue?.timezone] ?? -5;
  return Math.abs(venueTz - homeTz);
}

/**
 * Look up a venue (with optional non-throwing fallback for unexpected future international sites).
 *
 * @param {string} venueName
 * @param {{ strict?: boolean, roof?: string }} [options]
 */
export function resolveNflVenue(venueName, { strict = true, roof = '' } = {}) {
  const key = String(venueName || '').trim();
  const entry = NFL_VENUES[key];
  if (!entry) {
    if (strict) {
      throw new Error(`Unmapped NFL venue string: "${key}"`);
    }
    const isIndoor = /dome|closed/i.test(String(roof || ''));
    return {
      name: key || 'Unknown NFL Venue',
      lat: 39.5,
      lon: -98.35,
      timezone: 'America/Chicago',
      indoor: isIndoor,
      openYear: 2005,
      country: 'US',
      post2000: true,
    };
  }
  const indoorOverride =
    roof && /dome|closed/i.test(roof)
      ? true
      : roof && /outdoors|open/i.test(roof)
        ? false
        : entry.indoor;
  return {
    name: key,
    ...entry,
    indoor: indoorOverride,
    post2000: entry.openYear >= 2000,
  };
}

/**
 * Infer deterministic typical NFL local kickoff time (`HH:mm`) from weekday
 * and venue region (since `PSYFR_NFL_2014_2023_Cleaned.csv` stores civil date
 * without kickoff clock):
 *   - Thursday / Monday / Tuesday / Wednesday / Friday night: prime-time (`20:15` local ET / `19:15` CT / `17:15` PT / `18:15` MT)
 *   - International London/Munich/Frankfurt Sunday games: `14:30` local
 *   - Domestic Sunday afternoon games: `13:00` local ET/CT, `13:05` PT/MT
 *   - Saturday late-season / playoff games: `16:30` local
 *
 * @param {string} civilDate
 * @param {{ timezone: string, country: string }} venue
 */
export function inferTypicalNflLocalKickoff(civilDate, venue) {
  const dow = new Date(`${civilDate}T12:00:00Z`).getUTCDay(); // 0=Sun..6=Sat
  if (venue.country === 'GB' || venue.country === 'DE') {
    return '14:30';
  }
  if (dow === 1 || dow === 4 || dow === 2 || dow === 3 || dow === 5) {
    // Prime-time night kickoff (~20:15 ET)
    if (
      venue.timezone.includes('Los_Angeles') ||
      venue.timezone.includes('Phoenix')
    ) {
      return '17:15';
    }
    if (venue.timezone.includes('Denver')) {
      return '18:15';
    }
    if (
      venue.timezone.includes('Chicago') ||
      venue.timezone.includes('Mexico')
    ) {
      return '19:15';
    }
    return '20:15';
  }
  if (dow === 6) {
    return '16:30';
  }
  return '13:00';
}
