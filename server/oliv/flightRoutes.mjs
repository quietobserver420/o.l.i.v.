/**
 * Stage 3.1 Gate 1A — Bidirectional Airline Subsidiary & Oceania GA Registration
 * Callsign Alias Expander (`server/oliv/flightRoutes.mjs`).
 *
 * Supplies deterministic bidirectional aliases for both route-lookup waterfalls
 * (`vrs-standing-data`, `hexdb`, `adsbdb`, `adsb.lol/v2/routeset`) and
 * Flightradar24 `feed.js` matching:
 *  - QantasLink / Network Aviation / Jetstar regional subsidiaries:
 *    `QLK#### <-> QFA####`, `NWK#### <-> QFA####`, `JTE#### <-> QFA####`
 *  - Virgin Australia Regional Airlines: `VOZ#### <-> VARA####`
 *  - Regional Express (Rex): `RXA#### <-> ZL####`
 *  - Leading-zero flight numbers: `VOZ092 -> VOZ92`, `QLK0154 -> QFA154`
 *  - 3-letter Australian `VH-` GA suffixes inside Oceania (`lon 105..180`,
 *    `lat -50..-8`), e.g. `UZY -> VH-UZY` / `VHUZY` (and vice versa).
 *
 * Every expanded route candidate remains strictly gated by the 3-Invariant
 * Kinematic Corridor Validator in `server/oliv/craftTracks.mjs`.
 */

export const OCEANIA_BOUNDS = Object.freeze({
  minLon: 105,
  maxLon: 180,
  minLat: -50,
  maxLat: -8,
});

export const PLACEHOLDER_CALLSIGN_PATTERN = /^(?:0+|N\/?A|NONE|NULL|\?+)$/i;

export const CARRIER_SUBSIDIARY_ALIAS_MAP = Object.freeze({
  QLK: Object.freeze(['QFA', 'NWK']),
  QFA: Object.freeze(['QLK', 'NWK', 'JTE']),
  NWK: Object.freeze(['QFA', 'QLK']),
  JTE: Object.freeze(['QFA', 'QLK']),
  VOZ: Object.freeze(['VARA']),
  VARA: Object.freeze(['VOZ']),
  RXA: Object.freeze(['ZL']),
  ZL: Object.freeze(['RXA']),
});

const CARRIER_FLIGHT_RE = /^(QLK|QFA|NWK|JTE|VOZ|VARA|RXA|ZL)(\d{1,4}[A-Z]?)$/;
const LEADING_ZERO_FLIGHT_RE = /^([A-Z]{2,4})0+(\d+[A-Z]?)$/;
const AU_GA_SUFFIX_RE = /^[A-Z]{3}$/;
const AU_VH_REG_RE = /^VH-?([A-Z]{3})$/;

function finiteCoord(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * Return true when `(lat, lon)` lies inside the Oceania bounding box
 * (`lon 105..180`, `lat -50..-8`) where 3-letter callsigns represent Australian
 * `VH-XXX` GA registrations (e.g. `UZY -> VH-UZY`).
 */
export function isWithinOceaniaBounds(lat, lon) {
  const latNum = finiteCoord(lat);
  const lonNum = finiteCoord(lon);
  if (latNum === null || lonNum === null) return false;
  return (
    lonNum >= OCEANIA_BOUNDS.minLon &&
    lonNum <= OCEANIA_BOUNDS.maxLon &&
    latNum >= OCEANIA_BOUNDS.minLat &&
    latNum <= OCEANIA_BOUNDS.maxLat
  );
}

function cleanCallsignToken(raw) {
  const trimmed = String(raw || '')
    .trim()
    .toUpperCase();
  if (!trimmed || PLACEHOLDER_CALLSIGN_PATTERN.test(trimmed)) return '';
  return trimmed;
}

/**
 * Expand bidirectional regional subsidiary, leading-zero, and Oceania `VH-` GA
 * registration aliases for a callsign. Returned array excludes the exact input
 * token (normalized without hyphens) so callers iterate strictly over fallback
 * aliases.
 */
export function expandCallsignRouteAliases(
  rawCallsign,
  { lat = null, lon = null, registration = '' } = {},
) {
  const rawUpper = cleanCallsignToken(rawCallsign);
  const clean = rawUpper.replace(/[^A-Z0-9]/g, '');
  if (!clean) return [];

  const aliases = [];
  const pushAlias = (candidate) => {
    const token = String(candidate || '')
      .trim()
      .toUpperCase();
    if (!token) return;
    if (token === clean || token === rawUpper) return;
    if (!aliases.includes(token)) aliases.push(token);
  };

  // 1. Leading-zero stripping (`VOZ092 -> VOZ92`, `QLK0154 -> QLK154`)
  const leadingZeroMatch = clean.match(LEADING_ZERO_FLIGHT_RE);
  if (leadingZeroMatch) {
    pushAlias(`${leadingZeroMatch[1]}${leadingZeroMatch[2]}`);
  }

  // 2. Bidirectional regional carrier / subsidiary aliases
  const carrierMatch = clean.match(CARRIER_FLIGHT_RE);
  if (carrierMatch) {
    const prefix = carrierMatch[1];
    const flightNum = carrierMatch[2];
    const strippedNum = flightNum.replace(/^0+(?=\d)/, '');
    const mappedPrefixes = CARRIER_SUBSIDIARY_ALIAS_MAP[prefix] || [];
    for (const targetPrefix of mappedPrefixes) {
      pushAlias(`${targetPrefix}${flightNum}`);
      if (strippedNum && strippedNum !== flightNum) {
        pushAlias(`${targetPrefix}${strippedNum}`);
      }
    }
  }

  // 3. Australian 3-letter GA suffix <-> `VH-XXX` within Oceania bbox
  const inOceania = isWithinOceaniaBounds(lat, lon);
  const vhMatch = rawUpper.match(AU_VH_REG_RE) || clean.match(AU_VH_REG_RE);
  if (vhMatch) {
    const suffix = vhMatch[1];
    pushAlias(`VH-${suffix}`);
    pushAlias(`VH${suffix}`);
    pushAlias(suffix);
  } else if (inOceania && AU_GA_SUFFIX_RE.test(clean)) {
    pushAlias(`VH-${clean}`);
    pushAlias(`VH${clean}`);
  }

  // 4. Optional transponder registration hint (e.g. `VH-UZY` when callsign is `UZY`)
  const cleanReg = cleanCallsignToken(registration);
  if (cleanReg) {
    const regNoHyphen = cleanReg.replace(/[^A-Z0-9]/g, '');
    pushAlias(cleanReg);
    pushAlias(regNoHyphen);
    const regVh = cleanReg.match(AU_VH_REG_RE);
    if (regVh) {
      pushAlias(`VH-${regVh[1]}`);
      pushAlias(regVh[1]);
    }
  }

  return aliases;
}

/**
 * Return the complete normalized candidate set (primary + all bidirectional
 * subsidiary and Oceania GA registration aliases, both hyphenated and compact)
 * for matching Flightradar24 `feed.js` rows (`v[16]`, `v[13]`, `v[9]`).
 */
export function expandFr24CallsignCandidates(
  rawCallsign,
  { lat = null, lon = null, registration = '' } = {},
) {
  const out = new Set();
  const addBoth = (token) => {
    const upper = cleanCallsignToken(token);
    if (!upper) return;
    out.add(upper);
    const compact = upper.replace(/[^A-Z0-9]/g, '');
    if (compact) out.add(compact);
  };
  addBoth(rawCallsign);
  addBoth(registration);
  const aliases = expandCallsignRouteAliases(rawCallsign, {
    lat,
    lon,
    registration,
  });
  for (const alias of aliases) {
    addBoth(alias);
  }
  return [...out];
}
