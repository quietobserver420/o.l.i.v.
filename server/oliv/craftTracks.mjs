/**
 * Stage 3.0.2 — Multi-Source Full Takeoff Flight Trails, Departure-Airport
 * Origin Arcs & Extended Anchored Ship Wake Recovery (`server/oliv/craftTracks.mjs`).
 *
 * Exposes authenticated server endpoints under `/api/oliv/tracks/*`:
 *  - `GET /api/oliv/tracks/aircraft?icao24=<hex>[&callsign=&origin=&dest=]`
 *  - `GET /api/oliv/tracks/vessel?mmsi=<mmsi>[&speed=<kt>&hours=<h>&extended=1]`
 *  - `GET /api/oliv/tracks/stats`
 *
 * Multi-Source Aircraft Recovery Tiers:
 *  - Tier 1A: Keyless `adsb.fi` / `adsb.lol` tar1090 historical trace shards
 *    (`trace_recent_<hex>.json` + `trace_full_<hex>.json`) sliced strictly to
 *    the current flight leg (splitting on `alt === "ground"` turnaround or
 *    `> 25 min` telemetry gap).
 *  - Tier 1B: OpenSky OAuth2 `/api/tracks/all?icao24=<hex>&time=0` when
 *    `OPENSKY_CLIENT_ID` & `OPENSKY_CLIENT_SECRET` are configured, merged
 *    chronologically and preferring the denser current-leg trace.
 *  - Tier 2: Keyless `opendata.adsb.fi` / `api.adsb.lol` state fallback +
 *    expanded server-side rolling ADS-B ring buffer (strictly within the
 *    `<= 12 MB` LRU RAM budget).
 *
 * Guardrails & Budgets:
 *  - Sits strictly behind `cloudAuthGate` + internal defense-in-depth
 *    `sameSiteGated` and `OLIV_CLOUD_AUTH_VERIFIED` 401 checks.
 *  - Strictly on-demand per selected/followed craft (never bulk-polls unselected craft).
 *  - Enforces `AbortSignal.timeout(4500)` on every upstream HTTP request.
 *  - Caps in-memory LRU/TTL track cache at `<= 256` entries AND `<= 12 MB` RAM
 *    with a `15-minute` (`900_000 ms`) TTL.
 */

import { existsSync, readFileSync } from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliDecompressSync, gunzipSync, inflateSync } from 'node:zlib';
import { readResponseJsonCapped } from '../providers/common/http.js';
import { sameSiteGated } from '../providers/common/same-site.js';
import {
  OLIV_PLANETARY_USER_AGENT,
  OPENWATERS_TRACK_CACHE_TTL_MS,
  createOpenWatersTrackGuard,
} from './adsbFeedShield.mjs';
import {
  OLIV_CLOUD_AUTH_VERIFIED,
  isAuthGateEnabled,
  isCloudRunEnvironment,
} from './cloudAuthGate.mjs';
import {
  OCEANIA_BOUNDS,
  expandCallsignRouteAliases as expandFlightRouteAliases,
  expandFr24CallsignCandidates,
  isWithinOceaniaBounds,
} from './flightRoutes.mjs';
import {
  buildMaritimeWakeSegments,
  distanceToCoastOrPortMeters,
  evaluateVesselDepBanner,
} from './maritimeFairways.mjs';
import {
  OPENWATERS_TRACK_TIMEOUT_MS,
  OPENWATERS_USER_AGENT,
  OPENWATERS_VESSELS_URL,
  classifySpecialMmsi,
  fetchOpenWatersVesselTrack24h,
  isDeepInlandGhostAis,
  normalizeOpenWatersTrackPayload,
  recordQuarantinedOverlandAisEvent,
  sanitizeAisVesselName,
} from './openWatersAis.mjs';
import {
  OPENSKY_SHARED_COOLDOWN_MS,
  TRACE_HOST_403_COOLDOWN_MS,
  createHostCooldownBreaker,
} from './openSkyCircuitBreaker.mjs';
import { ADSB_FI_BASE, ADSB_LOL_BASE } from './resilientProxies.mjs';
import {
  OLIV_OPENSKY_OAUTH_TOKEN_KEY,
  sanitizeEnvSecret,
} from './upstashCache.mjs';

export { OCEANIA_BOUNDS, expandFr24CallsignCandidates, isWithinOceaniaBounds };

export const TRACK_UPSTREAM_TIMEOUT_MS = 4_500;
export const TRACE_SHARD_TIMEOUT_MS = 4_500;
export const FLIGHT_WATERFALL_INTERACTIVE_CAP_MS = 2_600;
export const FLIGHT_WATERFALL_BACKGROUND_CAP_MS = 6_000;
export const EDGE_RELAY_TIMEOUT_MS = 2_400;
export const TAR1090_CASCADE_TIMEOUT_MS = 2_200;
export const FR24_TIMEOUT_MS = 2_200;
export const FR24_SOFT_429_COOLDOWN_MS = 45_000;
export const FR24_HARD_403_COOLDOWN_MS = 6 * 3_600_000;
export const FR24_MIN_SPACING_MS = 800;
export const ORIGIN_STITCH_MAX_GAP_KM = 35;
export const ORIGIN_STITCH_MIN_SPAN_SEC = 25 * 60;
export const ORIGIN_STITCH_CRUISE_ALT_FT = 18_000;
export const OPENSKY_TCP_CONNECT_TIMEOUT_MS = 1_800;
export const CLOUD_IP_FIREWALLED_COOLDOWN_MS = 6 * 3_600_000;
export const WATERFALL_HOST_COOLDOWN_MS = 6 * 3_600_000;
export const GLOBE_ADSB_LOL_403_COOLDOWN_MS = 30 * 60_000;
export const PASSIVE_SUFFICIENT_SPAN_SEC = 25 * 60;
export const PASSIVE_ORIGIN_LOW_ALT_FT = 3_500;
export const OPENSKY_OAUTH_TIMEOUT_MS = 10_000;
export const OPENSKY_OAUTH_RETRY_DELAY_MS = 900;
export const OPENSKY_UNAUTH_TIMEOUT_MS = 3_500;
export const OPENSKY_UNAUTH_LOCKOUT_MS = 6 * 3_600_000;
export const OPENSKY_TRACK_TIMEOUT_MS = 8_000;
export const OPENSKY_INTERACTIVE_TAP_BUDGET_MS = 2_200;
export const OPENSKY_COLD_FAST_WAIT_MS = 350;
export const OPENSKY_OAUTH_UPSTASH_KEY = OLIV_OPENSKY_OAUTH_TOKEN_KEY;
export const OPENSKY_TRACK_CACHE_TTL_MS = 120_000; // 120s per-aircraft OpenSky tracks cache
export const OPENSKY_TRACKS_BREAKER_COOLDOWN_MS = 10 * 60_000; // 10m independent tracks breaker
export const OPENSKY_TRACKS_CONSECUTIVE_TIMEOUT_LIMIT = 2;
export const ROUTE_PRIMARY_TIMEOUT_MS = 1_500;
export const ROUTE_ROUTESET_TIMEOUT_MS = 2_500;
export const ROUTE_LOOKUP_TIMEOUT_MS = 2_500;
export const ROUTE_TURNAROUND_SHIFT_DEG = 90;
export const CALLSIGN_ROUTE_CACHE_TTL_MS = 6 * 3_600_000; // 6h
export const TMA_SID_EXEMPT_RADIUS_KM = 65;
export const TMA_SID_EXEMPT_MAX_ALT_FT = 22_000;
export const TMA_SID_MIN_ROUTE_DIST_KM = 80;
export const TRACK_CACHE_MAX_ENTRIES = 256;
export const TRACK_CACHE_MAX_BYTES = 12 * 1024 * 1024;
export const TRACK_CACHE_TTL_MS = 15 * 60_000;
export const VESSEL_TRACK_CACHE_TTL_MS = OPENWATERS_TRACK_CACHE_TTL_MS; // 120s
export const CURRENT_LEG_MAX_GAP_SEC = 25 * 60; // 25 minutes
export const TAKEOFF_GROUND_ALT_FEET = 2_500;
export const TAKEOFF_MAX_FIRST_ALT_FEET = 400;
export const TAKEOFF_AIRFIELD_RADIUS_KM = 8;
export const TAKEOFF_MIN_AIRBORNE_ALT_FT = 100;
export const ORIGIN_ARC_MIN_DISTANCE_KM = 15;
export const ROTORCRAFT_LOW_SPEED_KT = 25;
export const ROTORCRAFT_HOVER_DEDUPE_M = 45;
export const ANCHOR_SPEED_THRESHOLD_KT = 0.5;
export const ANCHOR_SWELL_SPEED_KT = 1.8;
export const ANCHOR_ORDER_SPEED_KT = 2.2;
export const ANCHOR_HARD_SPEED_GUARD_KT = 2.2;
export const ANCHOR_LOW_SPEED_KT = 2.5;
export const ANCHOR_JITTER_RADIUS_M = 80;
export const ANCHOR_SWING_RADIUS_M = 2_000;
export const ANCHOR_BOUNDING_RADIUS_M = 1_800;
export const ANCHOR_MIN_SPAN_SEC = 600;
export const ANCHOR_MIN_DISPLACEMENT_M = 5_000;
export const ANCHOR_TRANSIT_MIN_FIXES = 4;
export const ANCHOR_TRANSIT_MIN_SPEED_KT = 4.0;
export const ANCHOR_TRANSIT_MIN_DISPLACEMENT_M = 5_000;
export const ANCHOR_APPROACH_DROP_SPEED_KT = 3.0;
export const ANCHOR_APPROACH_ZONE_RADIUS_M = 2_000;
export const ANCHOR_VHOOK_MAX_ANGLE_DEG = 40;
export const ANCHOR_MIN_DWELL_SEC = 30 * 60; // 30 minutes
export const ANCHOR_PRE_HISTORY_MAX_SEC = 6 * 3_600; // 6 hours
export const STALE_POS_THRESHOLD_SEC = 30 * 60; // 30 minutes
export const VESSEL_ANCHORED_LOOKBACK_HOURS = 168; // 7 days (72h-168h window)
export const ADSB_FI_TRACES_BASE = 'https://globe.adsb.fi/data/traces';
export const THEAIRTRAFFIC_TRACES_BASE =
  'https://globe.theairtraffic.com/data/traces';
export const AIRPLANES_LIVE_TRACES_BASE =
  'https://globe.airplanes.live/data/traces';
export const GLOBE_ADSB_LOL_TRACES_BASE = 'https://globe.adsb.lol/data/traces';
export const ADSB_LOL_TRACES_BASE = GLOBE_ADSB_LOL_TRACES_BASE;
export const TAR1090_CASCADE_HOSTS = Object.freeze([
  Object.freeze({
    origin: 'https://globe.adsb.fi',
    hostKey: 'globe.adsb.fi',
    base: ADSB_FI_TRACES_BASE,
    sourceTag: 'adsb_fi_trace',
  }),
  Object.freeze({
    origin: 'https://globe.theairtraffic.com',
    hostKey: 'globe.theairtraffic.com',
    base: THEAIRTRAFFIC_TRACES_BASE,
    sourceTag: 'theairtraffic_trace',
  }),
  Object.freeze({
    origin: 'https://globe.airplanes.live',
    hostKey: 'globe.airplanes.live',
    base: AIRPLANES_LIVE_TRACES_BASE,
    sourceTag: 'airplanes_live_trace',
  }),
]);
export const FR24_FEED_URL =
  'https://data-cloud.flightradar24.com/zones/fcgi/feed.js';
export const FR24_CLICKHANDLER_URL =
  'https://data-live.flightradar24.com/clickhandler/';
export const FR24_HOST_KEY = 'flightradar24.com';
export const BROWSER_CHROME_USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
export const PLACEHOLDER_CALLSIGN_RE =
  /^(?:[0@\s_\u0000-]+|N\/?A|NONE|NULL|\?+)$/i;
export const VRS_STANDING_DATA_ROUTES_BASE =
  'https://vrs-standing-data.adsb.lol/routes';
export const HEXDB_ROUTE_URL = 'https://hexdb.io/api/v1/route/icao';
export const ADSB_LOL_ROUTESET_V2_URL = 'https://api.adsb.lol/v2/routeset';
export const ADSB_LOL_ROUTESET_V0_URL = 'https://api.adsb.lol/api/0/routeset';
export const ADSBDB_CALLSIGN_URL = 'https://api.adsbdb.com/v0/callsign';

const MAX_UPSTREAM_TRACK_BYTES = 2 * 1024 * 1024;
const MAX_MERGED_POINTS = 1_024;
export const OPENSKY_TRACKS_URL = 'https://opensky-network.org/api/tracks/all';
export const OPENSKY_OAUTH_TOKEN_URL =
  'https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token';
const TRACK_USER_AGENT = OLIV_PLANETARY_USER_AGENT;
const EARTH_RADIUS_M = 6_378_137.0;
const EARTH_RADIUS_KM = 6_371.0088;
const FEET_PER_METER = 3.280839895;
const AMSA_ATON_NAME_RE =
  /\b(BEACON|BUOY|ATON|SG\d+|LIGHTHOUSE|CHANNEL\s*MARKER|PILE)\b/i;
const ANCHOR_DEST_RE = /FOR\s*ORDER|ORDERS|ANCHOR/i;

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
export const COMPACT_AIRPORTS_PATH = path.join(
  THIS_DIR,
  'tracks',
  'airports_compact.json',
);
const OURAIRPORTS_PATH = path.join(
  THIS_DIR,
  '..',
  '..',
  'src',
  'data',
  'local_data',
  'ourairports',
  'airports.json',
);

const BUILTIN_FALLBACK_AIRPORTS = Object.freeze([
  ['YPAD', 'ADL', 'Adelaide', -34.945, 138.5306],
  ['YMML', 'MEL', 'Melbourne Tullamarine', -37.6733, 144.8433],
  ['YSSY', 'SYD', 'Sydney Kingsford Smith', -33.9461, 151.1772],
  ['YBBN', 'BNE', 'Brisbane', -27.3842, 153.1175],
  ['YPPH', 'PER', 'Perth', -31.9403, 115.9669],
  ['YSCB', 'CBR', 'Canberra', -35.3069, 149.195],
  ['YMHB', 'HBA', 'Hobart', -42.8361, 147.5103],
  ['YPDN', 'DRW', 'Darwin', -12.4147, 130.8767],
  ['YBCG', 'OOL', 'Gold Coast', -28.1644, 153.5047],
  ['YBCS', 'CNS', 'Cairns', -16.8858, 145.7553],
  ['YBTL', 'TSV', 'Townsville', -19.2525, 146.7653],
  ['YMAV', 'AVV', 'Avalon', -38.0394, 144.4694],
  ['YPLC', 'PLO', 'Port Lincoln', -34.6053, 135.8803],
  ['YPIR', 'PPI', 'Port Pirie', -33.2389, 137.995],
  ['YWHA', 'WYA', 'Whyalla', -33.0589, 137.5144],
  ['YKSC', 'KGC', 'Kingscote', -35.7139, 137.5214],
  ['YMTG', 'MGB', 'Mount Gambier', -37.7456, 140.7853],
  ['YPPF', '', 'Parafield', -34.7933, 138.6331],
  ['YPED', '', 'RAAF Base Edinburgh', -34.7025, 138.6208],
  ['NZAA', 'AKL', 'Auckland', -37.0082, 174.785],
  ['NZCH', 'CHC', 'Christchurch', -43.4894, 172.5322],
  ['WSSS', 'SIN', 'Singapore Changi', 1.3502, 103.9944],
  ['VTBS', 'BKK', 'Bangkok Suvarnabhumi', 13.6811, 100.7475],
  ['EFHK', 'HEL', 'Helsinki Vantaa', 60.3172, 24.9633],
  ['OMDB', 'DXB', 'Dubai', 25.2528, 55.3644],
  ['KLAX', 'LAX', 'Los Angeles', 33.9425, -118.4081],
  ['EGLL', 'LHR', 'London Heathrow', 51.4706, -0.4619],
]);

let cachedAirportIndex = null;

function buildAirportIndex() {
  if (cachedAirportIndex) return cachedAirportIndex;
  const idx = new Map();
  const register = (ident, iata, name, lat, lon, icao = '') => {
    const latNum = Number(lat);
    const lonNum = Number(lon);
    if (!Number.isFinite(latNum) || !Number.isFinite(lonNum)) return;
    const cleanIdent = String(ident || '')
      .trim()
      .toUpperCase();
    const cleanIata = String(iata || '')
      .trim()
      .toUpperCase();
    const cleanIcao = String(icao || cleanIdent || '')
      .trim()
      .toUpperCase();
    const rec = {
      code: cleanIata || cleanIcao || cleanIdent,
      iata: cleanIata || null,
      icao: cleanIcao || null,
      ident: cleanIdent || null,
      name: String(name || cleanIata || cleanIcao).trim(),
      lat: Math.round(latNum * 1e5) / 1e5,
      lon: Math.round(lonNum * 1e5) / 1e5,
    };
    if (cleanIata && /^[A-Z0-9]{3}$/.test(cleanIata)) idx.set(cleanIata, rec);
    if (cleanIcao && /^[A-Z0-9]{4}$/.test(cleanIcao)) idx.set(cleanIcao, rec);
    if (cleanIdent && !idx.has(cleanIdent)) idx.set(cleanIdent, rec);
  };

  for (const row of BUILTIN_FALLBACK_AIRPORTS) {
    register(row[0], row[1], row[2], row[3], row[4], row[0]);
  }

  // Tier C canonical bundled compact airport catalog (<= 35 KB, always present in Cloud Run)
  try {
    if (existsSync(COMPACT_AIRPORTS_PATH)) {
      const parsed = JSON.parse(readFileSync(COMPACT_AIRPORTS_PATH, 'utf8'));
      const rows = Array.isArray(parsed?.rows) ? parsed.rows : [];
      for (const row of rows) {
        if (!Array.isArray(row) || row.length < 4) continue;
        // columns: ["icao", "iata", "lat", "lon", "name"]
        register(row[0], row[1], row[4] || row[0], row[2], row[3], row[0]);
      }
    }
  } catch {
    /* fallback table already seeded */
  }

  // Optional full OurAirports catalog overlay when present in workspace
  try {
    if (existsSync(OURAIRPORTS_PATH)) {
      const parsed = JSON.parse(readFileSync(OURAIRPORTS_PATH, 'utf8'));
      const rows = Array.isArray(parsed?.rows) ? parsed.rows : [];
      for (const row of rows) {
        if (!Array.isArray(row) || row.length < 5) continue;
        // columns: ["ident","iata","name","lat","lon","size","city","country","elevationFt","runways","icao"]
        register(row[0], row[1], row[2], row[3], row[4], row[10] || row[0]);
      }
    }
  } catch {
    /* compact catalog already seeded */
  }

  cachedAirportIndex = idx;
  return idx;
}

/**
 * Resolve an IATA (3-letter) or ICAO (4-letter) airport code to its coordinates.
 */
export function resolveAirportByCode(rawCode) {
  const code = String(rawCode || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (!code || code.length < 3 || code.length > 4) return null;
  const idx = buildAirportIndex();
  const hit = idx.get(code);
  return hit ? { ...hit } : null;
}

/**
 * Find the nearest known airport/helipad within `maxRadiusKm` (`8 km` default)
 * for airborne-only `TAKEOFF` origin validation.
 */
export function findNearestAirport(
  lat,
  lon,
  maxRadiusKm = TAKEOFF_AIRFIELD_RADIUS_KM,
) {
  const latNum = finiteNum(lat);
  const lonNum = finiteNum(lon);
  if (latNum === null || lonNum === null) return null;
  const radiusKm = Math.max(
    0.5,
    Number(maxRadiusKm) || TAKEOFF_AIRFIELD_RADIUS_KM,
  );
  const latPadDeg = radiusKm / 110 + 0.05;
  const lonPadDeg =
    radiusKm / Math.max(15, 111 * Math.cos((latNum * Math.PI) / 180)) + 0.05;
  const idx = buildAirportIndex();
  const seen = new Set();
  let best = null;
  let bestDistKm = Infinity;
  for (const rec of idx.values()) {
    if (!rec || seen.has(rec)) continue;
    seen.add(rec);
    if (
      Math.abs(rec.lat - latNum) > latPadDeg ||
      Math.abs(rec.lon - lonNum) > lonPadDeg
    ) {
      continue;
    }
    const dKm = haversineMeters(latNum, lonNum, rec.lat, rec.lon) / 1000;
    if (dKm <= radiusKm && dKm < bestDistKm) {
      bestDistKm = dKm;
      best = rec;
    }
  }
  return best
    ? { ...best, distanceKm: Math.round(bestDistKm * 100) / 100 }
    : null;
}

function normalizeRouteAirportObject(raw, fallbackCode = '') {
  if (raw && typeof raw === 'object') {
    const iata = String(raw.iata || raw.iata_code || raw.iataCode || '')
      .trim()
      .toUpperCase();
    const icao = String(raw.icao || raw.icao_code || raw.icaoCode || '')
      .trim()
      .toUpperCase();
    const code =
      iata ||
      icao ||
      String(raw.code || fallbackCode || '')
        .trim()
        .toUpperCase();
    const lat = Number(raw.lat ?? raw.latitude);
    const lon = Number(raw.lon ?? raw.lng ?? raw.longitude);
    if (code && Number.isFinite(lat) && Number.isFinite(lon)) {
      return {
        code,
        iata: iata || null,
        icao: icao || null,
        ident: icao || iata || code,
        name: String(raw.name || code).trim(),
        lat: Math.round(lat * 1e5) / 1e5,
        lon: Math.round(lon * 1e5) / 1e5,
      };
    }
    const looked = resolveAirportByCode(iata || icao || code);
    if (looked) return looked;
  }
  return resolveAirportByCode(fallbackCode);
}

/**
 * Parse `api.adsb.lol/v2/routeset` (or `/api/0/routeset`) response row into
 * `{ originAirport, destinationAirport, originCode, destCode }`.
 */
export function parseAdsbLolRoutesetResponse(payload, expectedCallsign = '') {
  const list = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.routes)
      ? payload.routes
      : payload && typeof payload === 'object'
        ? [payload]
        : [];
  const want = String(expectedCallsign || '')
    .trim()
    .toUpperCase();
  const entry =
    list.find(
      (r) =>
        r &&
        (!want ||
          String(r.callsign || '')
            .trim()
            .toUpperCase() === want),
    ) || list[0];
  if (!entry || typeof entry !== 'object') return null;
  if (entry.plausible === 0 || entry.plausible === false) return null;

  const airportsArr = Array.isArray(entry._airports)
    ? entry._airports
    : Array.isArray(entry.airports)
      ? entry.airports
      : [];
  const rawCodes = String(
    entry._airport_codes_iata || entry.airport_codes || entry.route || '',
  )
    .trim()
    .toUpperCase();
  const codeParts = rawCodes
    ? rawCodes
        .split(/[-→>/\s]+/)
        .map((c) => c.replace(/[^A-Z0-9]/g, ''))
        .filter((c) => c.length >= 3 && c.length <= 4)
    : [];

  const originCode = codeParts[0] || '';
  const destCode = codeParts[codeParts.length - 1] || '';
  const originAirport = normalizeRouteAirportObject(
    airportsArr[0] || entry.origin,
    originCode,
  );
  const destinationAirport =
    airportsArr.length >= 2 || codeParts.length >= 2 || entry.destination
      ? normalizeRouteAirportObject(
          airportsArr[airportsArr.length - 1] || entry.destination,
          destCode !== originCode ? destCode : '',
        )
      : null;

  if (!originAirport && !destinationAirport) return null;
  const multiLegs = [];
  const chainLen = Math.max(airportsArr.length, codeParts.length);
  if (chainLen >= 3) {
    const chain = [];
    for (let i = 0; i < chainLen; i += 1) {
      const ap = normalizeRouteAirportObject(
        airportsArr[i],
        codeParts[i] || '',
      );
      if (ap) chain.push(ap);
    }
    for (let i = 0; i < chain.length - 1; i += 1) {
      const oAp = chain[i];
      const dAp = chain[i + 1];
      if (oAp && dAp && oAp.code !== dAp.code) {
        multiLegs.push({
          originCode: oAp.code,
          destCode: dAp.code,
          originAirport: oAp,
          destinationAirport: dAp,
          source: 'adsb_lol_routeset',
        });
      }
    }
  }
  return {
    originCode: originAirport?.code || originCode || null,
    destCode: destinationAirport?.code || destCode || null,
    originAirport,
    destinationAirport,
    ...(multiLegs.length > 0 ? { multiLegs } : {}),
    source: 'adsb_lol_routeset',
  };
}

/**
 * Parse `api.adsbdb.com/v0/callsign/<CALLSIGN>` JSON response into
 * `{ originAirport, destinationAirport, originCode, destCode }`.
 */
export function parseAdsbdbCallsignResponse(payload) {
  const route =
    payload?.response?.flightroute ||
    payload?.flightroute ||
    payload?.route ||
    null;
  if (!route || typeof route !== 'object') return null;
  const originAirport = normalizeRouteAirportObject(route.origin);
  const midpointAirport = normalizeRouteAirportObject(route.midpoint);
  const destinationAirport = normalizeRouteAirportObject(route.destination);
  if (!originAirport && !destinationAirport) return null;
  const multiLegs = [];
  if (originAirport && midpointAirport && destinationAirport) {
    if (originAirport.code !== midpointAirport.code) {
      multiLegs.push({
        originCode: originAirport.code,
        destCode: midpointAirport.code,
        originAirport,
        destinationAirport: midpointAirport,
        source: 'adsbdb',
      });
    }
    if (midpointAirport.code !== destinationAirport.code) {
      multiLegs.push({
        originCode: midpointAirport.code,
        destCode: destinationAirport.code,
        originAirport: midpointAirport,
        destinationAirport: destinationAirport,
        source: 'adsbdb',
      });
    }
  }
  return {
    originCode: originAirport?.code || null,
    destCode: destinationAirport?.code || null,
    originAirport,
    destinationAirport,
    ...(multiLegs.length > 0 ? { multiLegs } : {}),
    source: 'adsbdb',
  };
}

/**
 * Parse `https://hexdb.io/api/v1/route/icao/<CALLSIGN>` JSON response
 * (`{ flight, route: "YPPH-YMML" }` or multi-leg `"YPPH-YPAD-YSSY"`) using
 * `airports_compact.json` hydration.
 */
export function parseHexdbRouteResponse(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const rawRoute = String(payload.route || '')
    .trim()
    .toUpperCase();
  if (!rawRoute) return null;
  const parts = rawRoute
    .split(/[-→>/\s]+/)
    .map((c) => c.replace(/[^A-Z0-9]/g, ''))
    .filter((c) => c.length >= 3 && c.length <= 4);
  if (parts.length < 2) return null;
  const resolved = parts.map((c) => resolveAirportByCode(c));
  const originAirport = resolved[0] || null;
  const destinationAirport = resolved[resolved.length - 1] || null;
  if (!originAirport && !destinationAirport) return null;
  const multiLegs = [];
  if (parts.length >= 3) {
    for (let i = 0; i < parts.length - 1; i += 1) {
      if (
        resolved[i] &&
        resolved[i + 1] &&
        resolved[i].code !== resolved[i + 1].code
      ) {
        multiLegs.push({
          originCode: resolved[i].code,
          destCode: resolved[i + 1].code,
          originAirport: resolved[i],
          destinationAirport: resolved[i + 1],
          source: 'hexdb',
        });
      }
    }
  }
  return {
    originCode: originAirport?.code || parts[0] || null,
    destCode: destinationAirport?.code || parts[parts.length - 1] || null,
    originAirport,
    destinationAirport,
    ...(multiLegs.length > 0 ? { multiLegs } : {}),
    source: 'hexdb',
  };
}

/**
 * Stage 3.0.8 — Parse static CC0 `https://vrs-standing-data.adsb.lol/routes/<XX>/<CALLSIGN>.json`
 * (hourly GitHub Pages CDN, 0 `api.adsb.lol` quota cost, supporting single-leg
 * and multi-stop airport arrays + airport code strings).
 */
export function parseVrsStandingDataRouteResponse(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const entry = Array.isArray(payload) ? { airports: payload } : payload;
  if (entry.plausible === 0 || entry.plausible === false) return null;

  const airportsArr = Array.isArray(entry._airports)
    ? entry._airports
    : Array.isArray(entry.airports)
      ? entry.airports
      : Array.isArray(entry.route_airports)
        ? entry.route_airports
        : Array.isArray(entry.stops)
          ? entry.stops
          : [];
  const rawCodes = String(
    entry._airport_codes_iata ||
      entry.airport_codes ||
      entry.route ||
      entry.codes ||
      '',
  )
    .trim()
    .toUpperCase();
  const codeParts = rawCodes
    ? rawCodes
        .split(/[-→>/,\s]+/)
        .map((c) => c.replace(/[^A-Z0-9]/g, ''))
        .filter((c) => c.length >= 3 && c.length <= 4)
    : [];

  const chainLen = Math.max(airportsArr.length, codeParts.length);
  const chain = [];
  for (let i = 0; i < chainLen; i += 1) {
    const rawItem = airportsArr[i];
    const ap =
      typeof rawItem === 'string'
        ? resolveAirportByCode(rawItem)
        : normalizeRouteAirportObject(rawItem, codeParts[i] || '');
    if (ap) chain.push(ap);
  }
  if (chain.length === 0) {
    const o = normalizeRouteAirportObject(entry.origin, codeParts[0] || '');
    const d = normalizeRouteAirportObject(
      entry.destination,
      codeParts[codeParts.length - 1] || '',
    );
    if (o) chain.push(o);
    if (d && (!o || d.code !== o.code)) chain.push(d);
  }
  if (chain.length < 2) return null;

  const originAirport = chain[0];
  const destinationAirport = chain[chain.length - 1];
  const multiLegs = [];
  if (chain.length >= 3) {
    for (let i = 0; i < chain.length - 1; i += 1) {
      if (chain[i].code !== chain[i + 1].code) {
        multiLegs.push({
          originCode: chain[i].code,
          destCode: chain[i + 1].code,
          originAirport: chain[i],
          destinationAirport: chain[i + 1],
          source: 'vrs_standing_data',
        });
      }
    }
  }
  return {
    originCode: originAirport.code,
    destCode: destinationAirport.code,
    originAirport,
    destinationAirport,
    ...(multiLegs.length > 0 ? { multiLegs } : {}),
    source: 'vrs_standing_data',
  };
}

/**
 * Great-circle Haversine distance in meters between two WGS84 points.
 */
export function haversineMeters(lat1, lon1, lat2, lon2) {
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const r1 = lat1 * toRad;
  const r2 = lat2 * toRad;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(r1) * Math.cos(r2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return (
    2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)))
  );
}

export function haversineKm(a, b) {
  if (
    !a ||
    !b ||
    !Number.isFinite(a.lat) ||
    !Number.isFinite(a.lon) ||
    !Number.isFinite(b.lat) ||
    !Number.isFinite(b.lon)
  ) {
    return NaN;
  }
  return haversineMeters(a.lat, a.lon, b.lat, b.lon) / 1000;
}

/**
 * Initial great-circle bearing in degrees `[0, 360)` from point `a` to `b`.
 */
export function initialBearingDeg(a, b) {
  if (
    !a ||
    !b ||
    !Number.isFinite(a.lat) ||
    !Number.isFinite(a.lon) ||
    !Number.isFinite(b.lat) ||
    !Number.isFinite(b.lon)
  ) {
    return NaN;
  }
  const toRad = Math.PI / 180;
  const lat1 = a.lat * toRad;
  const lat2 = b.lat * toRad;
  const dLon = (b.lon - a.lon) * toRad;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/**
 * Smallest unsigned angular separation in degrees `[0, 180]`.
 */
export function angleDiffDeg(aDeg, bDeg) {
  if (!Number.isFinite(aDeg) || !Number.isFinite(bDeg)) return NaN;
  const diff = Math.abs(((((aDeg - bDeg) % 360) + 540) % 360) - 180);
  return diff;
}

/**
 * Unsigned spherical cross-track distance in km of `point` from great circle
 * `origin -> dest`.
 */
export function crossTrackDistanceKm(point, origin, dest) {
  const d13 = haversineKm(origin, point) / EARTH_RADIUS_KM;
  const b13 = (initialBearingDeg(origin, point) * Math.PI) / 180;
  const b12 = (initialBearingDeg(origin, dest) * Math.PI) / 180;
  if (!Number.isFinite(d13) || !Number.isFinite(b13) || !Number.isFinite(b12)) {
    return NaN;
  }
  const s = Math.max(-1, Math.min(1, Math.sin(d13) * Math.sin(b13 - b12)));
  return Math.abs(Math.asin(s) * EARTH_RADIUS_KM);
}

/**
 * Strict 3-Invariant Kinematic Corridor & Continuation-Angle Gate plus
 * Stage 3.0.8 `65 km` TMA SID Exemption (`TGW59` `MEL -> SIN` fix) &
 * Inbound Multi-Leg Recovery.
 */
export function validateCandidateRouteKinematics(
  candidate,
  { p0 = null, pNow = null, liveTrackDeg = null, points = [] } = {},
) {
  if (
    !candidate ||
    (!candidate.originAirport && !candidate.destinationAirport)
  ) {
    return {
      valid: false,
      reason: 'missing_airports',
      inboundOnly: false,
      inboundAirport: null,
    };
  }
  const validPoints = Array.isArray(points)
    ? points.filter(
        (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon),
      )
    : [];
  const effPNow =
    pNow && Number.isFinite(pNow.lat) && Number.isFinite(pNow.lon)
      ? pNow
      : validPoints.length > 0
        ? validPoints[validPoints.length - 1]
        : p0 && Number.isFinite(p0.lat) && Number.isFinite(p0.lon)
          ? p0
          : null;
  if (!effPNow) {
    return {
      valid: true,
      reason: 'no_position_context',
      inboundOnly: false,
      inboundAirport: null,
    };
  }
  const effP0 =
    p0 && Number.isFinite(p0.lat) && Number.isFinite(p0.lon)
      ? p0
      : validPoints.length > 0
        ? validPoints[0]
        : effPNow;

  const p0ToNowKm = haversineKm(effP0, effPNow);
  const parsedLiveTrack = finiteNum(liveTrackDeg);
  let effLiveTrack =
    parsedLiveTrack !== null
      ? ((parsedLiveTrack % 360) + 360) % 360
      : finiteNum(effPNow.heading) !== null
        ? ((finiteNum(effPNow.heading) % 360) + 360) % 360
        : null;
  if (effLiveTrack === null && validPoints.length >= 2) {
    const prev = validPoints[validPoints.length - 2];
    if (haversineKm(prev, effPNow) >= 1) {
      effLiveTrack = initialBearingDeg(prev, effPNow);
    }
  }
  if (effLiveTrack === null && p0ToNowKm >= 1) {
    effLiveTrack = initialBearingDeg(effP0, effPNow);
  }
  const trackDeg =
    p0ToNowKm >= 15 ? initialBearingDeg(effP0, effPNow) : effLiveTrack;

  const origin = candidate.originAirport || null;
  const dest = candidate.destinationAirport || null;

  const checkInboundRecovery = (rejectReason) => {
    if (!Number.isFinite(effLiveTrack)) {
      return {
        valid: false,
        reason: rejectReason,
        inboundOnly: false,
        inboundAirport: null,
        routeLabel: null,
      };
    }
    if (origin) {
      const dToOrigin = haversineKm(effPNow, origin);
      const bToOrigin = initialBearingDeg(effPNow, origin);
      if (
        dToOrigin < 15_000 &&
        dToOrigin > 5 &&
        angleDiffDeg(effLiveTrack, bToOrigin) <= 25
      ) {
        return {
          valid: false,
          reason: rejectReason,
          inboundOnly: true,
          inboundAirport: origin,
          routeLabel: `→ ${origin.code}`,
        };
      }
    }
    if (dest) {
      const dToDest = haversineKm(effPNow, dest);
      const bToDest = initialBearingDeg(effPNow, dest);
      if (
        dToDest < 15_000 &&
        dToDest > 5 &&
        angleDiffDeg(effLiveTrack, bToDest) <= 25
      ) {
        return {
          valid: false,
          reason: rejectReason,
          inboundOnly: true,
          inboundAirport: dest,
          routeLabel: `→ ${dest.code}`,
        };
      }
    }
    return {
      valid: false,
      reason: rejectReason,
      inboundOnly: false,
      inboundAirport: null,
      routeLabel: null,
    };
  };

  if (origin) {
    const dOP0 = haversineKm(origin, effP0);
    const dON = haversineKm(origin, effPNow);

    // Invariant C: Climb-Gradient Overflight Physics Gate (reject only
    // impossible > 1,000 ft/km climb gradients `> 31,000 ft` within `< 32 km`).
    const rawP0AltFt = finiteNum(effP0.baroAltFt ?? effP0.altFt);
    const rawP0AltM = finiteNum(effP0.baroAltM ?? effP0.altMeters);
    const p0AltFt =
      rawP0AltFt !== null
        ? rawP0AltFt
        : rawP0AltM !== null
          ? rawP0AltM * FEET_PER_METER
          : null;
    const rawNowAltFt = finiteNum(effPNow.baroAltFt ?? effPNow.altFt);
    const rawNowAltM = finiteNum(effPNow.baroAltM ?? effPNow.altMeters);
    const nowAltFt =
      rawNowAltFt !== null
        ? rawNowAltFt
        : rawNowAltM !== null
          ? rawNowAltM * FEET_PER_METER
          : null;
    if (
      (p0AltFt !== null && p0AltFt > 31_000 && dOP0 < 32) ||
      (nowAltFt !== null && nowAltFt > 31_000 && dON < 32)
    ) {
      return checkInboundRecovery('invariant_c_high_cruise_overflight');
    }

    // Stage 3.0.8: `65 km` TMA SID Exemption (`TGW59` Runway-16-to-NW SID turn fix):
    // Within `65 km` of candidate `ORIGIN` at `baroAltFt <= 22,000 ft` (requiring
    // non-overflight `baroAltFt <= 31,000 || dO0 >= 32` and `dOD > 80 km`), exempt
    // `ORIGIN` from Invariants A & B angular corridor rejections.
    const dOD = dest ? haversineKm(origin, dest) : null;
    const inTmaSidZone =
      dON <= TMA_SID_EXEMPT_RADIUS_KM &&
      (nowAltFt === null || nowAltFt <= TMA_SID_EXEMPT_MAX_ALT_FT) &&
      (p0AltFt === null || p0AltFt <= TMA_SID_EXEMPT_MAX_ALT_FT) &&
      (dOD === null || dOD > TMA_SID_MIN_ROUTE_DIST_KM);

    if (!inTmaSidZone) {
      // Invariant A: Origin-to-Pickup Continuation Kink Gate
      if (dOP0 > 45) {
        if (dOP0 > dON + 25) {
          return checkInboundRecovery('invariant_a_origin_distance_regression');
        }
        if (Number.isFinite(trackDeg)) {
          const bOP0 = initialBearingDeg(origin, effP0);
          const kinkDeg = angleDiffDeg(bOP0, trackDeg);
          if (kinkDeg > 55) {
            return checkInboundRecovery(
              `invariant_a_kink_${Math.round(kinkDeg)}deg`,
            );
          }
        }
        if (Number.isFinite(effLiveTrack)) {
          const bON = initialBearingDeg(origin, effPNow);
          const liveDiff = angleDiffDeg(bON, effLiveTrack);
          if (liveDiff > 60) {
            return checkInboundRecovery(
              `invariant_a_live_heading_${Math.round(liveDiff)}deg`,
            );
          }
        }
      }

      // Invariant B: Corridor Bearing & Cross-Track Gate when DEST exists
      if (dest) {
        const dND = haversineKm(effPNow, dest);
        if (dON > 60 && dOD > 1) {
          const bON = initialBearingDeg(origin, effPNow);
          const bOD = initialBearingDeg(origin, dest);
          const corridorDiff = angleDiffDeg(bON, bOD);
          if (corridorDiff > 40) {
            return checkInboundRecovery(
              `invariant_b_corridor_bearing_${Math.round(corridorDiff)}deg`,
            );
          }
          const xTrackKm = crossTrackDistanceKm(effPNow, origin, dest);
          const maxXTrackKm = Math.max(140, 0.18 * dOD);
          if (Number.isFinite(xTrackKm) && xTrackKm > maxXTrackKm) {
            return checkInboundRecovery(
              `invariant_b_cross_track_${Math.round(xTrackKm)}km`,
            );
          }
          const maxSumKm = Math.max(dOD * 1.3, dOD + 160);
          if (dON + dND > maxSumKm) {
            return checkInboundRecovery('invariant_b_detour_sum');
          }
        }
        if (dND > 50 && Number.isFinite(effLiveTrack)) {
          const bND = initialBearingDeg(effPNow, dest);
          const destDiff = angleDiffDeg(effLiveTrack, bND);
          if (destDiff > 55) {
            return checkInboundRecovery(
              `invariant_b_dest_heading_${Math.round(destDiff)}deg`,
            );
          }
        }
      }
    }

    return {
      valid: true,
      reason: inTmaSidZone ? 'tma_sid_departure_ok' : 'kinematic_corridor_ok',
      tmaSidExempt: inTmaSidZone,
      inboundOnly: false,
      inboundAirport: null,
      routeLabel:
        origin?.code && dest?.code
          ? `${origin.code} → ${dest.code}`
          : origin?.code
            ? `${origin.code} DEP`
            : dest?.code
              ? `→ ${dest.code}`
              : null,
    };
  } else if (dest) {
    // Destination-only candidate: allow only if inbound
    const dND = haversineKm(effPNow, dest);
    if (Number.isFinite(effLiveTrack) && dND > 50) {
      const bND = initialBearingDeg(effPNow, dest);
      if (angleDiffDeg(effLiveTrack, bND) > 55) {
        return {
          valid: false,
          reason: 'dest_only_heading_mismatch',
          inboundOnly: false,
          inboundAirport: null,
          routeLabel: null,
        };
      }
    }
  }

  return {
    valid: true,
    reason: 'kinematic_corridor_ok',
    tmaSidExempt: false,
    inboundOnly: false,
    inboundAirport: null,
    routeLabel:
      origin?.code && dest?.code
        ? `${origin.code} → ${dest.code}`
        : origin?.code
          ? `${origin.code} DEP`
          : dest?.code
            ? `→ ${dest.code}`
            : null,
  };
}

function expandRouteCandidateLegs(parsed) {
  if (!parsed) return [];
  const out = [];
  if (Array.isArray(parsed.multiLegs) && parsed.multiLegs.length > 0) {
    for (const leg of parsed.multiLegs) out.push(leg);
  }
  out.push(parsed);
  return out;
}

/**
 * Evaluate a set of route candidates against the 3-Invariant Kinematic Gate,
 * returning the best valid corridor match or Inbound Multi-Leg Recovery.
 */
export function selectBestKinematicRoute(candidates = [], kinematicCtx = null) {
  const list = [];
  for (const cand of Array.isArray(candidates) ? candidates : []) {
    for (const leg of expandRouteCandidateLegs(cand)) {
      if (leg?.originAirport || leg?.destinationAirport) list.push(leg);
    }
  }
  if (list.length === 0) return null;

  let bestInbound = null;
  const rejectedReasons = [];

  for (const cand of list) {
    const verdict = kinematicCtx
      ? validateCandidateRouteKinematics(cand, kinematicCtx)
      : {
          valid: true,
          reason: 'unchecked',
          inboundOnly: false,
          inboundAirport: null,
        };
    if (verdict.valid) {
      return {
        ...cand,
        kinematicVerdict: verdict,
      };
    }
    rejectedReasons.push({
      origin: cand.originCode || cand.originAirport?.code || null,
      dest: cand.destCode || cand.destinationAirport?.code || null,
      source: cand.source || 'unknown',
      reason: verdict.reason,
    });
    if (verdict.inboundOnly && verdict.inboundAirport && !bestInbound) {
      bestInbound = {
        originCode: null,
        destCode: verdict.inboundAirport.code,
        originAirport: null,
        destinationAirport: verdict.inboundAirport,
        inboundOnly: true,
        inboundAirport: verdict.inboundAirport,
        routeLabel: verdict.routeLabel || `→ ${verdict.inboundAirport.code}`,
        source: `${cand.source || 'route'}_inbound_recovery`,
        kinematicVerdict: verdict,
        rejectedReasons,
      };
    }
  }

  if (bestInbound) return bestInbound;
  return {
    originCode: null,
    destCode: null,
    originAirport: null,
    destinationAirport: null,
    rejectedAll: true,
    rejectedReasons,
    source: null,
  };
}

const DEFAULT_ROUTE_HOST_BREAKER = createHostCooldownBreaker({
  cooldownMs: TRACE_HOST_403_COOLDOWN_MS, // 15m
});

/**
 * Stage 3.0.8 Quota-Conserving 2-Stage Callsign Route Race:
 *  - Stage 1: Races hourly CC0 `https://vrs-standing-data.adsb.lol/routes/<XX>/<CALLSIGN>.json`
 *    (0 `api.adsb.lol` quota cost, multi-stop arrays!) concurrently with
 *    `GET https://hexdb.io/api/v1/route/icao/<CALLSIGN>` and
 *    `GET https://api.adsbdb.com/v0/callsign/<CALLSIGN>` (`1,500 ms` timeout).
 *  - Stage 2: Queries `POST https://api.adsb.lol/v2/routeset` ONLY on misses or
 *    multi-leg kinematic mismatches (conserving `api.adsb.lol`'s `500 req/day` quota).
 */
export async function resolveCallsignRoute(
  rawCallsign,
  {
    lat = 0,
    lon = 0,
    p0 = null,
    pNow = null,
    liveTrackDeg = null,
    points = null,
    fetchImpl = (...args) => globalThis.fetch(...args),
    timeoutMs = ROUTE_PRIMARY_TIMEOUT_MS,
    routeHostBreaker = DEFAULT_ROUTE_HOST_BREAKER,
    now = () => Date.now(),
    collectAllCandidates = false,
    _isAliasPass = false,
  } = {},
) {
  const callsign = String(rawCallsign || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (!callsign || callsign.length < 3 || callsign.length > 10) return null;

  const primaryTimeoutMs = Math.max(
    100,
    Math.min(
      ROUTE_PRIMARY_TIMEOUT_MS,
      Number(timeoutMs) || ROUTE_PRIMARY_TIMEOUT_MS,
    ),
  );
  const routesetTimeoutMs = Math.max(
    100,
    Math.min(
      ROUTE_ROUTESET_TIMEOUT_MS,
      Number(timeoutMs) || ROUTE_ROUTESET_TIMEOUT_MS,
    ),
  );
  const effLat =
    Number.isFinite(Number(pNow?.lat)) &&
    (Number(pNow.lat) !== 0 || Number(pNow.lon) !== 0)
      ? Number(pNow.lat)
      : Number.isFinite(Number(lat))
        ? Number(lat)
        : 0;
  const effLon =
    Number.isFinite(Number(pNow?.lon)) &&
    (Number(pNow.lat) !== 0 || Number(pNow.lon) !== 0)
      ? Number(pNow.lon)
      : Number.isFinite(Number(lon))
        ? Number(lon)
        : 0;
  const hasKinematicContext = Boolean(
    (p0 && Number.isFinite(p0.lat) && Number.isFinite(p0.lon)) ||
    (pNow && Number.isFinite(pNow.lat) && Number.isFinite(pNow.lon)) ||
    (Array.isArray(points) && points.length > 0) ||
    (Number.isFinite(effLat) &&
      Number.isFinite(effLon) &&
      (effLat !== 0 || effLon !== 0)),
  );
  const kinematicCtx = hasKinematicContext
    ? {
        p0,
        pNow:
          pNow ||
          (Number.isFinite(effLat) &&
          Number.isFinite(effLon) &&
          (effLat !== 0 || effLon !== 0)
            ? { lat: effLat, lon: effLon }
            : null),
        liveTrackDeg,
        points: Array.isArray(points) ? points : [],
      }
    : null;

  const queryVrsStandingData = async () => {
    const host = 'vrs-standing-data.adsb.lol';
    if (routeHostBreaker?.isOpen?.(host, now())) return null;
    try {
      const prefix2 = callsign.slice(0, 2);
      const signal = AbortSignal.timeout(primaryTimeoutMs);
      const resp = await fetchImpl(
        `${VRS_STANDING_DATA_ROUTES_BASE}/${encodeURIComponent(prefix2)}/${encodeURIComponent(callsign)}.json`,
        {
          headers: {
            Accept: 'application/json',
            'User-Agent': TRACK_USER_AGENT,
          },
          signal,
        },
      );
      if (!resp.ok) {
        if (resp.status === 403 || resp.status === 429 || resp.status >= 500) {
          routeHostBreaker?.trip?.(
            host,
            resp.status,
            TRACE_HOST_403_COOLDOWN_MS,
            now(),
          );
        }
        void resp.body?.cancel?.().catch?.(() => {});
        return null;
      }
      const raw = await readResponseJsonCapped(resp, 64 * 1024, signal);
      return parseVrsStandingDataRouteResponse(raw);
    } catch (err) {
      if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
        routeHostBreaker?.trip?.(host, 504, TRACE_HOST_403_COOLDOWN_MS, now());
      }
      return null;
    }
  };

  const queryHexdb = async () => {
    const host = 'hexdb.io';
    if (routeHostBreaker?.isOpen?.(host, now())) return null;
    try {
      const signal = AbortSignal.timeout(primaryTimeoutMs);
      const resp = await fetchImpl(
        `${HEXDB_ROUTE_URL}/${encodeURIComponent(callsign)}`,
        {
          headers: {
            Accept: 'application/json',
            'User-Agent': TRACK_USER_AGENT,
          },
          signal,
        },
      );
      if (!resp.ok) {
        if (resp.status === 403 || resp.status === 429 || resp.status >= 500) {
          routeHostBreaker?.trip?.(
            host,
            resp.status,
            TRACE_HOST_403_COOLDOWN_MS,
            now(),
          );
        }
        void resp.body?.cancel?.().catch?.(() => {});
        return null;
      }
      const raw = await readResponseJsonCapped(resp, 64 * 1024, signal);
      return parseHexdbRouteResponse(raw);
    } catch (err) {
      if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
        routeHostBreaker?.trip?.(host, 504, TRACE_HOST_403_COOLDOWN_MS, now());
      }
      return null;
    }
  };

  const queryAdsbdb = async () => {
    const host = 'api.adsbdb.com';
    if (routeHostBreaker?.isOpen?.(host, now())) return null;
    try {
      const signal = AbortSignal.timeout(primaryTimeoutMs);
      const resp = await fetchImpl(
        `${ADSBDB_CALLSIGN_URL}/${encodeURIComponent(callsign)}`,
        {
          headers: {
            Accept: 'application/json',
            'User-Agent': TRACK_USER_AGENT,
          },
          signal,
        },
      );
      if (!resp.ok) {
        if (resp.status === 403 || resp.status === 429 || resp.status >= 500) {
          routeHostBreaker?.trip?.(
            host,
            resp.status,
            TRACE_HOST_403_COOLDOWN_MS,
            now(),
          );
        }
        void resp.body?.cancel?.().catch?.(() => {});
        return null;
      }
      const raw = await readResponseJsonCapped(resp, 128 * 1024, signal);
      return parseAdsbdbCallsignResponse(raw);
    } catch (err) {
      if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
        routeHostBreaker?.trip?.(host, 504, TRACE_HOST_403_COOLDOWN_MS, now());
      }
      return null;
    }
  };

  const queryRouteset = async () => {
    const host = 'api.adsb.lol';
    if (routeHostBreaker?.isOpen?.(host, now())) return null;
    const routesetUrls = [ADSB_LOL_ROUTESET_V2_URL, ADSB_LOL_ROUTESET_V0_URL];
    for (const url of routesetUrls) {
      try {
        const signal = AbortSignal.timeout(routesetTimeoutMs);
        const resp = await fetchImpl(url, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'User-Agent': TRACK_USER_AGENT,
          },
          body: JSON.stringify({
            planes: [
              {
                callsign,
                lat: effLat,
                lng: effLon,
              },
            ],
          }),
          signal,
        });
        if (!resp.ok) {
          void resp.body?.cancel?.().catch?.(() => {});
          if (resp.status === 404 || resp.status === 405) continue;
          if (
            resp.status === 403 ||
            resp.status === 429 ||
            resp.status >= 500
          ) {
            routeHostBreaker?.trip?.(
              host,
              resp.status,
              TRACE_HOST_403_COOLDOWN_MS,
              now(),
            );
          }
          break;
        }
        const raw = await readResponseJsonCapped(resp, 128 * 1024, signal);
        const parsed = parseAdsbLolRoutesetResponse(raw, callsign);
        if (parsed?.originAirport || parsed?.destinationAirport) {
          return parsed;
        }
        break;
      } catch (err) {
        if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
          routeHostBreaker?.trip?.(
            host,
            504,
            TRACE_HOST_403_COOLDOWN_MS,
            now(),
          );
        }
        break;
      }
    }
    return null;
  };

  // Stage 1: Race vrs-standing-data.adsb.lol (static CC0 CDN, 0 quota), hexdb.io,
  // and adsbdb.com concurrently first (1,500ms timeout). Early-resolve immediately
  // on the first valid full corridor match so api.adsb.lol/v2/routeset is NEVER
  // touched when any Stage 1 source hits!
  const racePrimary = () =>
    new Promise((resolve) => {
      const primaryTasks = [
        queryVrsStandingData(),
        queryHexdb(),
        queryAdsbdb(),
      ];
      const collected = [];
      let remaining = primaryTasks.length;
      let settled = false;

      const finish = (value) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };

      for (const task of primaryTasks) {
        Promise.resolve(task)
          .then((cand) => {
            if (cand && (cand.originAirport || cand.destinationAirport)) {
              collected.push(cand);
              if (!settled && !collectAllCandidates) {
                const immediate = selectBestKinematicRoute(
                  [cand],
                  kinematicCtx,
                );
                if (
                  immediate &&
                  !immediate.rejectedAll &&
                  !immediate.inboundOnly &&
                  immediate.originAirport
                ) {
                  finish({ earlyWinner: immediate, candidates: collected });
                }
              }
            }
          })
          .catch(() => {})
          .finally(() => {
            remaining -= 1;
            if (remaining === 0 && !settled) {
              finish({ earlyWinner: null, candidates: collected });
            }
          });
      }
    });

  const primaryOutcome = await racePrimary();
  if (primaryOutcome.earlyWinner) {
    return primaryOutcome.earlyWinner;
  }

  const allCandidates = [...primaryOutcome.candidates];
  const primarySelected = selectBestKinematicRoute(allCandidates, kinematicCtx);
  const primaryValid =
    primarySelected &&
    !primarySelected.rejectedAll &&
    !primarySelected.inboundOnly;

  // Stage 2: Query POST api.adsb.lol/v2/routeset ({ callsign, lat, lng }, 2,500ms)
  // ONLY when Stage 1 sources miss OR fail Kinematic Validation Invariants A–C.
  let queriedRouteset = false;
  if (!primaryValid && !routeHostBreaker?.isOpen?.('api.adsb.lol', now())) {
    queriedRouteset = true;
    const routesetCand = await queryRouteset();
    if (
      routesetCand &&
      (routesetCand.originAirport || routesetCand.destinationAirport)
    ) {
      allCandidates.push(routesetCand);
    }
  }

  let finalSelected = selectBestKinematicRoute(allCandidates, kinematicCtx);
  const needsAliasFallback =
    !_isAliasPass &&
    (!finalSelected ||
      finalSelected.rejectedAll ||
      (!finalSelected.originAirport && !finalSelected.destinationAirport));
  if (needsAliasFallback) {
    const aliases = expandCallsignRouteAliases(callsign, {
      lat: effLat,
      lon: effLon,
    });
    for (const aliasCallsign of aliases) {
      const aliasRes = await resolveCallsignRoute(aliasCallsign, {
        lat,
        lon,
        p0,
        pNow,
        liveTrackDeg,
        points,
        fetchImpl,
        timeoutMs,
        routeHostBreaker,
        now,
        collectAllCandidates,
        _isAliasPass: true,
      });
      if (collectAllCandidates && aliasRes?.candidates?.length) {
        for (const c of aliasRes.candidates) {
          allCandidates.push({ ...c, resolvedAlias: aliasCallsign });
        }
        queriedRouteset = queriedRouteset || Boolean(aliasRes.queriedRouteset);
        finalSelected = selectBestKinematicRoute(allCandidates, kinematicCtx);
        if (finalSelected && !finalSelected.rejectedAll) {
          finalSelected = { ...finalSelected, resolvedAlias: aliasCallsign };
          break;
        }
      } else if (aliasRes && !aliasRes.rejectedAll) {
        finalSelected = {
          ...aliasRes,
          resolvedAlias: aliasCallsign,
        };
        queriedRouteset = queriedRouteset || Boolean(aliasRes.queriedRouteset);
        break;
      }
    }
  }
  if (collectAllCandidates) {
    return {
      candidates: allCandidates,
      selected: finalSelected,
      queriedRouteset,
    };
  }
  return finalSelected ? { ...finalSelected, queriedRouteset } : null;
}

/**
 * Stage 3.0.9 — Strip placeholder transponder callsigns (`00000`, `N/A`,
 * `NONE`, `NULL`, `???`) so registration/serial or uppercase ICAO24 takes over.
 */
export function sanitizeAircraftCallsign(rawCallsign) {
  const clean = String(rawCallsign || '')
    .trim()
    .toUpperCase();
  if (!clean || PLACEHOLDER_CALLSIGN_RE.test(clean)) return '';
  return clean;
}

/**
 * Stage 3.0.7 / 3.0.9 / 3.1 Gate 1A — Expand bidirectional airline subsidiary,
 * leading-zero, and Oceania `VH-` GA registration aliases (`server/oliv/flightRoutes.mjs`):
 *  - `QLK#### <-> QFA####`, `VOZ <-> VARA`, `JTE`, `NWK`, `RXA <-> ZL`
 *  - Leading-zero flight number stripping: `VOZ092 -> VOZ92`
 *  - 3-letter AU `VH-` suffixes within Oceania (`lon 105..180, lat -50..-8`, e.g. `UZY -> VH-UZY`)
 * All aliases remain validated strictly through the 3-invariant kinematic corridor gate.
 */
export function expandCallsignRouteAliases(rawCallsign, options = {}) {
  return expandFlightRouteAliases(rawCallsign, options);
}

function finiteNum(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function toEpochSec(val, fallbackSec = null) {
  const n = finiteNum(val);
  if (n !== null) {
    if (n > 10_000_000_000) return Math.floor(n / 1000);
    if (n > 1_000_000_000) return Math.floor(n);
    if (n >= 0 && fallbackSec !== null && n < 86_400 * 30) {
      return Math.floor(fallbackSec + n);
    }
  }
  if (typeof val === 'string' && val.trim()) {
    const parsed = Date.parse(val.trim());
    if (!Number.isNaN(parsed)) return Math.floor(parsed / 1000);
  }
  return fallbackSec;
}

function estimateBytes(value) {
  try {
    return Buffer.byteLength(JSON.stringify(value), 'utf8') * 2;
  } catch {
    return 1024;
  }
}

/**
 * Normalize any single raw track point (OpenSky tuple, tar1090/readsb trace
 * tuple `[dt, lat, lon, alt_baro, gs, track, flags, ...]`, Open Waters sample,
 * or client session point) into a canonical point object.
 */
export function normalizeTrackPoint(
  raw,
  defaultSource = 'unknown',
  baseSec = null,
) {
  if (!raw) return null;
  let t = null;
  let lat = null;
  let lon = null;
  let altMeters = null;
  let baroAltM = null;
  let baroAltFt = null;
  let heading = null;
  let speed = null;
  let onGround = false;
  let legBreak = false;
  let source = defaultSource;

  if (Array.isArray(raw)) {
    // OpenSky /tracks/all tuple: [time, lat, lon, baro_altitude, true_track, on_ground]
    // tar1090/readsb trace tuple: [dt, lat, lon, alt_baro_ft_or_ground, gs, track, flags, ...]
    if (raw.length >= 3) {
      t = toEpochSec(raw[0], baseSec);
      lat = finiteNum(raw[1]);
      lon = finiteNum(raw[2]);
      if (defaultSource === 'opensky') {
        const osAlt = finiteNum(raw[3]);
        onGround = Boolean(raw[5]);
        if (onGround || (osAlt !== null && osAlt <= 0)) {
          altMeters = 0;
          baroAltM = 0;
          baroAltFt = 0;
        } else if (osAlt !== null) {
          altMeters = Math.max(0, Math.round(osAlt));
          baroAltM = Math.max(0, Math.round(osAlt * 10) / 10);
          baroAltFt = Math.round(osAlt * FEET_PER_METER);
        }
        heading = finiteNum(raw[4]);
      } else {
        const rawAlt = raw[3];
        if (
          rawAlt === 'ground' ||
          (typeof rawAlt === 'string' &&
            rawAlt.trim().toLowerCase() === 'ground')
        ) {
          altMeters = 0;
          baroAltM = 0;
          baroAltFt = 0;
          onGround = true;
        } else {
          const altNum = finiteNum(rawAlt);
          // readsb/tar1090 trace altitudes are barometric feet
          if (altNum !== null) {
            if (altNum <= 0) {
              altMeters = 0;
              baroAltM = 0;
              baroAltFt = 0;
              onGround = true;
            } else {
              baroAltFt = Math.round(altNum);
              baroAltM = Math.round(altNum * 0.3048 * 10) / 10;
              altMeters = Math.round(altNum * 0.3048);
            }
          }
        }
        speed = finiteNum(raw[4]);
        heading = finiteNum(raw[5]);
        const flags = finiteNum(raw[6]);
        if (flags !== null) {
          // tar1090 flags bit 2 (value 2) marks a new flight leg start
          if ((flags & 2) !== 0) legBreak = true;
        }
      }
    }
  } else if (typeof raw === 'object') {
    const coords = raw.geometry?.coordinates;
    const props =
      raw.properties && typeof raw.properties === 'object'
        ? raw.properties
        : raw;
    lat =
      finiteNum(props.lat ?? props.latitude ?? raw.lat ?? raw.latitude) ??
      (Array.isArray(coords) ? finiteNum(coords[1]) : null);
    lon =
      finiteNum(
        props.lon ?? props.lng ?? props.longitude ?? raw.lon ?? raw.longitude,
      ) ?? (Array.isArray(coords) ? finiteNum(coords[0]) : null);
    t = toEpochSec(
      props.t ??
        props.time ??
        props.timestamp ??
        props.seen ??
        raw.t ??
        raw.time ??
        raw.timestamp,
      baseSec,
    );
    const rawBaro = props.alt_baro ?? props.alt_geom;
    const rawBaroStr =
      typeof rawBaro === 'string' ? rawBaro.trim().toLowerCase() : '';
    const rawAltStr =
      typeof props.alt === 'string' ? props.alt.trim().toLowerCase() : '';
    if (
      rawBaroStr === 'ground' ||
      rawAltStr === 'ground' ||
      props.onGround === true ||
      props.on_ground === true
    ) {
      altMeters = 0;
      baroAltM = 0;
      baroAltFt = 0;
      onGround = true;
    } else {
      const explicitBaroM = finiteNum(props.baroAltM ?? props.baro_altitude);
      const explicitBaroFt = finiteNum(
        props.baroAltFt ?? props.altFt ?? rawBaro,
      );
      const rawAltM = finiteNum(
        props.altMeters ??
          props.baro_altitude ??
          props.geo_altitude ??
          props.alt,
      );
      if (explicitBaroM !== null) {
        baroAltM = explicitBaroM <= 0 ? 0 : Math.round(explicitBaroM * 10) / 10;
        baroAltFt = Math.round(baroAltM * FEET_PER_METER);
      } else if (explicitBaroFt !== null) {
        if (explicitBaroFt <= 0) {
          baroAltM = 0;
          baroAltFt = 0;
          onGround = true;
        } else {
          baroAltFt = Math.round(explicitBaroFt);
          baroAltM = Math.round(explicitBaroFt * 0.3048 * 10) / 10;
        }
      }
      if (rawAltM !== null) {
        altMeters = rawAltM <= 0 ? 0 : Math.round(rawAltM);
        if (baroAltM === null) {
          baroAltM = rawAltM <= 0 ? 0 : Math.round(rawAltM * 10) / 10;
          baroAltFt = Math.round(baroAltM * FEET_PER_METER);
        }
      } else if (baroAltM !== null) {
        altMeters = Math.round(baroAltM);
      }
    }
    heading = finiteNum(
      props.heading ??
        props.track ??
        props.cog ??
        props.course ??
        props.true_track,
    );
    speed = finiteNum(props.speed ?? props.gs ?? props.sog ?? props.velocity);
    onGround = Boolean(
      onGround || (props.onGround ?? props.on_ground ?? false),
    );
    if (onGround) {
      altMeters = 0;
      baroAltM = 0;
      baroAltFt = 0;
    }
    legBreak = Boolean(props.legBreak);
    if (props.source) source = String(props.source);
  }

  if (
    lat === null ||
    lon === null ||
    Math.abs(lat) > 90 ||
    Math.abs(lon) > 180 ||
    (lat === 0 && lon === 0)
  ) {
    return null;
  }
  const safeAltM =
    altMeters !== null ? Math.max(0, Math.round(altMeters)) : null;
  const safeBaroM =
    baroAltM !== null
      ? Math.max(0, Math.round(baroAltM * 10) / 10)
      : safeAltM !== null
        ? safeAltM
        : null;
  return {
    t: t ?? Math.floor(Date.now() / 1000),
    lat: Math.round(lat * 1e5) / 1e5,
    lon: Math.round(lon * 1e5) / 1e5,
    ...(safeAltM !== null ? { altMeters: safeAltM } : {}),
    ...(safeBaroM !== null ? { baroAltM: safeBaroM } : {}),
    ...(baroAltFt !== null ? { baroAltFt: Math.max(0, baroAltFt) } : {}),
    ...(heading !== null ? { heading: Math.round(heading * 10) / 10 } : {}),
    ...(speed !== null ? { speed: Math.round(speed * 10) / 10 } : {}),
    ...(onGround ? { onGround: true } : {}),
    ...(legBreak ? { legBreak: true } : {}),
    source,
  };
}

/**
 * Stage 3.1 Gate 1A — Historical Per-Point `baroAltM` Normalizer (`QFA7398`, `JST577`):
 * Normalizes every `tar1090` / FR24 / passive waypoint altitude (`"ground"` /
 * `<= 0` -> `0`, feet -> meters `baroAltM`) and interpolates isolated interior
 * missing barometric fixes strictly from adjacent historical neighbors so
 * early climb segments NEVER default to current cruise `FL370`.
 */
export function normalizeHistoricalBaroAltitudes(points = []) {
  if (!Array.isArray(points) || points.length === 0) return [];
  const out = points.map((pt) => {
    if (!pt || typeof pt !== 'object') return pt;
    const rawStr = String(pt.alt_baro ?? pt.alt ?? '')
      .trim()
      .toLowerCase();
    const isGnd = pt.onGround === true || rawStr === 'ground';
    let baroM = null;
    if (isGnd) {
      baroM = 0;
    } else if (finiteNum(pt.baroAltM) !== null) {
      baroM = Math.max(0, Math.round(finiteNum(pt.baroAltM) * 10) / 10);
    } else if (finiteNum(pt.baroAltFt ?? pt.altFt ?? pt.alt_baro) !== null) {
      const ft = finiteNum(pt.baroAltFt ?? pt.altFt ?? pt.alt_baro);
      baroM = ft <= 0 ? 0 : Math.round(ft * 0.3048 * 10) / 10;
    } else if (finiteNum(pt.altMeters) !== null) {
      const am = finiteNum(pt.altMeters);
      baroM = am <= 0 ? 0 : Math.round(am * 10) / 10;
    }
    if (baroM === null) {
      return { ...pt };
    }
    const baroFt = Math.round(baroM * FEET_PER_METER);
    return {
      ...pt,
      altMeters: Math.max(0, Math.round(baroM)),
      baroAltM: baroM,
      baroAltFt: baroFt,
      ...(isGnd || baroM === 0
        ? { onGround: pt.onGround === true || rawStr === 'ground' }
        : {}),
    };
  });

  // Fill isolated missing interior historical points by linear interpolation
  // between nearest preceding and following known historical points (never
  // pulling cruise FL370 backward over unmeasured initial takeoff fixes).
  for (let i = 0; i < out.length; i += 1) {
    const cur = out[i];
    if (!cur || finiteNum(cur.baroAltM) !== null) continue;
    let prevIdx = -1;
    for (let p = i - 1; p >= 0; p -= 1) {
      if (out[p] && finiteNum(out[p].baroAltM) !== null) {
        prevIdx = p;
        break;
      }
    }
    let nextIdx = -1;
    for (let q = i + 1; q < out.length; q += 1) {
      if (out[q] && finiteNum(out[q].baroAltM) !== null) {
        nextIdx = q;
        break;
      }
    }
    if (prevIdx >= 0 && nextIdx >= 0) {
      const a = out[prevIdx];
      const b = out[nextIdx];
      const spanT = (b.t || nextIdx) - (a.t || prevIdx);
      const frac =
        spanT > 0
          ? Math.max(0, Math.min(1, ((cur.t || i) - (a.t || prevIdx)) / spanT))
          : (i - prevIdx) / (nextIdx - prevIdx);
      const interpM =
        Math.round((a.baroAltM + (b.baroAltM - a.baroAltM) * frac) * 10) / 10;
      cur.baroAltM = Math.max(0, interpM);
      cur.altMeters = Math.max(0, Math.round(interpM));
      cur.baroAltFt = Math.round(cur.baroAltM * FEET_PER_METER);
    } else if (prevIdx >= 0) {
      cur.baroAltM = out[prevIdx].baroAltM;
      cur.altMeters = Math.round(out[prevIdx].baroAltM);
      cur.baroAltFt = Math.round(cur.baroAltM * FEET_PER_METER);
    }
  }
  return out;
}

/**
 * Stage 3.1 Gate 1A — Determine whether a partial `tar1090` / warm-passive
 * track requires falling through to FR24 `clickhandler` to stitch missing
 * departure climb history (`QFA884` `PER->ADL`, `RXA4487` `CPD->ADL`):
 *  - Returns `true` if `< 2` points, OR earliest fix is still `> 35 km` from
 *    the resolved origin airport, OR track spans `< 25 min` on a mid-cruise
 *    flight above `FL180` (`>= 18,000 ft`).
 */
export function needsOriginHistoryStitch(
  points = [],
  { originAirport = null, liveAltFt = null } = {},
) {
  if (!Array.isArray(points) || points.length < 2) return true;
  const first = points[0];
  const last = points[points.length - 1];
  const spanSec = Math.max(0, (last?.t || 0) - (first?.t || 0));
  const firstAltFt =
    first?.onGround === true
      ? 0
      : finiteNum(first?.baroAltFt) !== null
        ? finiteNum(first.baroAltFt)
        : finiteNum(first?.baroAltM ?? first?.altMeters) !== null
          ? finiteNum(first.baroAltM ?? first.altMeters) * FEET_PER_METER
          : null;
  const currentAltFt =
    finiteNum(liveAltFt) ??
    finiteNum(last?.baroAltFt) ??
    (finiteNum(last?.baroAltM ?? last?.altMeters) !== null
      ? finiteNum(last.baroAltM ?? last.altMeters) * FEET_PER_METER
      : null);

  if (
    originAirport &&
    Number.isFinite(originAirport.lat) &&
    Number.isFinite(originAirport.lon) &&
    Number.isFinite(first?.lat) &&
    Number.isFinite(first?.lon)
  ) {
    const gapKm = haversineKm(originAirport, first);
    if (Number.isFinite(gapKm) && gapKm > ORIGIN_STITCH_MAX_GAP_KM) {
      return true;
    }
  }

  if (
    spanSec < ORIGIN_STITCH_MIN_SPAN_SEC &&
    currentAltFt !== null &&
    currentAltFt >= ORIGIN_STITCH_CRUISE_ALT_FT &&
    (firstAltFt === null || firstAltFt > TAKEOFF_MAX_FIRST_ALT_FEET)
  ) {
    return true;
  }

  return false;
}

/**
 * Stage 3.1 Gate 1A — Stitch earlier FR24 departure climb history cleanly ahead
 * of recent `tar1090`/live fixes, deduplicating timestamp overlaps (`<= 2s`,
 * preferring recent high-rate ADS-B fixes) and enforcing strict monotonic order.
 */
export function stitchDepartureHistoryPoints(
  earlierPoints = [],
  recentPoints = [],
) {
  const normEarlier = normalizeHistoricalBaroAltitudes(
    Array.isArray(earlierPoints) ? earlierPoints : [],
  );
  const normRecent = normalizeHistoricalBaroAltitudes(
    Array.isArray(recentPoints) ? recentPoints : [],
  );
  if (normRecent.length === 0) return sliceCurrentFlightLeg(normEarlier);
  if (normEarlier.length === 0) return sliceCurrentFlightLeg(normRecent);

  const sortedRecent = [...normRecent].sort((a, b) => (a.t || 0) - (b.t || 0));
  const recentStartT = sortedRecent[0].t || 0;
  const stitched = [];
  for (const pt of normEarlier) {
    if (!pt || !Number.isFinite(pt.lat) || !Number.isFinite(pt.lon)) continue;
    if ((pt.t || 0) < recentStartT - 2) {
      stitched.push(pt);
    }
  }
  for (const pt of sortedRecent) {
    if (!pt || !Number.isFinite(pt.lat) || !Number.isFinite(pt.lon)) continue;
    stitched.push(pt);
  }
  stitched.sort((a, b) => (a.t || 0) - (b.t || 0));

  const deduped = [];
  for (const pt of stitched) {
    const prev = deduped[deduped.length - 1];
    if (prev && Math.abs((pt.t || 0) - (prev.t || 0)) <= 2) {
      // Keep higher-rate recent ADS-B point over earlier FR24 point on boundary overlap
      if (
        prev.source === 'fr24_clickhandler' &&
        pt.source !== 'fr24_clickhandler'
      ) {
        deduped[deduped.length - 1] = pt;
      }
      continue;
    }
    deduped.push(pt);
  }
  // Single-flight FR24 + tar1090 stitches may span sparse Nullarbor/oceanic
  // reception dead zones (> 25 min) while still splitting on any ground
  // turnaround or explicit `legBreak`.
  return sliceCurrentFlightLeg(normalizeHistoricalBaroAltitudes(deduped), {
    maxGapSec: 4 * 3600,
  });
}

/**
 * Slice a chronological aircraft trace strictly to the **current flight leg**,
 * splitting at:
 *  - Any telemetry gap `> 25 minutes` (`1500s`)
 *  - Any explicit tar1090 `legBreak` marker (`flags & 2`)
 *  - The most recent on-ground turnaround (`onGround === true`) preceding
 *    earlier airborne samples so prior flights on the same airframe never tangle.
 */
export function sliceCurrentFlightLeg(
  points = [],
  { maxGapSec = CURRENT_LEG_MAX_GAP_SEC, maxTakeoffGroundSec = 12 * 60 } = {},
) {
  if (!Array.isArray(points) || points.length <= 1) {
    return Array.isArray(points) ? [...points] : [];
  }
  const sorted = [...points].sort((a, b) => (a.t || 0) - (b.t || 0));
  const isGround = (pt) => Boolean(pt?.onGround);
  const isClearlyAirborne = (pt) =>
    !isGround(pt) &&
    (pt?.altMeters === undefined ||
      pt.altMeters === null ||
      pt.altMeters > 120);

  let startIdx = 0;
  let seenAirborne = false;
  let seenTakeoffGround = false;
  let takeoffGroundEndT = null;

  for (let i = sorted.length - 1; i >= 0; i -= 1) {
    const cur = sorted[i];
    if (i < sorted.length - 1) {
      const next = sorted[i + 1];
      if ((next.t || 0) - (cur.t || 0) > maxGapSec) {
        startIdx = i + 1;
        break;
      }
      if (next.legBreak) {
        startIdx = i + 1;
        break;
      }
    }

    if (isClearlyAirborne(cur)) {
      if (seenTakeoffGround) {
        // Reached an earlier flight's airborne descent/cruise before current takeoff ground roll
        startIdx = i + 1;
        break;
      }
      seenAirborne = true;
    } else if (isGround(cur)) {
      if (seenAirborne) {
        if (!seenTakeoffGround) {
          seenTakeoffGround = true;
          takeoffGroundEndT = cur.t || 0;
        } else if (takeoffGroundEndT - (cur.t || 0) > maxTakeoffGroundSec) {
          // Long parked turnaround before taxi/takeoff — keep only the active takeoff roll
          startIdx = i + 1;
          break;
        }
      }
    }
  }

  return sorted.slice(startIdx).map((pt) => {
    if (!pt.legBreak) return pt;
    const copy = { ...pt };
    delete copy.legBreak;
    return copy;
  });
}

/**
 * Low-speed rotorcraft / coastal helicopter orbit smoother (`groundSpeed < 25 kts`,
 * e.g., `LIFE30`):
 *  - Enforces strict monotonic position timestamp ordering across merged
 *    server + client breadcrumbs.
 *  - Deduplicates `< 45 m` hover jitter spikes while preserving the final
 *    authoritative fix so the trail connects cleanly to the 3D mesh.
 *  - Eliminates isolated vertical sawtooth spikes (`> 90 m` single-sample
 *    altitude excursions within `< 30 s`) via neighbor linear interpolation.
 */
export function smoothLowSpeedAircraftTrack(
  points = [],
  {
    speedKt = null,
    lowSpeedKt = ROTORCRAFT_LOW_SPEED_KT,
    hoverDedupeM = ROTORCRAFT_HOVER_DEDUPE_M,
  } = {},
) {
  const valid = Array.isArray(points)
    ? points
        .filter((p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon))
        .sort((a, b) => (a.t || 0) - (b.t || 0))
    : [];
  if (valid.length <= 1) {
    return {
      points: valid,
      isLowSpeed:
        speedKt !== null &&
        Number.isFinite(Number(speedKt)) &&
        Number(speedKt) < lowSpeedKt,
      removedHoverCount: 0,
      smoothedVerticalSpikes: 0,
    };
  }

  // Enforce strict monotonic timestamps (keeping latest richer point on ties)
  const monotonic = [];
  for (const pt of valid) {
    const prev = monotonic[monotonic.length - 1];
    if (prev && (pt.t || 0) <= (prev.t || 0)) {
      if (
        (prev.altMeters === undefined && pt.altMeters !== undefined) ||
        (prev.speed === undefined && pt.speed !== undefined)
      ) {
        monotonic[monotonic.length - 1] = { ...prev, ...pt, t: prev.t };
      }
      continue;
    }
    monotonic.push(pt);
  }

  // Determine whether this craft is operating in low-speed rotorcraft / hover regime
  const knownSpeeds = monotonic
    .map((p) => Number(p.speed))
    .filter((v) => Number.isFinite(v) && v >= 0);
  if (speedKt !== null && Number.isFinite(Number(speedKt))) {
    knownSpeeds.push(Number(speedKt));
  }
  let isLowSpeed = false;
  if (
    speedKt !== null &&
    Number.isFinite(Number(speedKt)) &&
    Number(speedKt) < lowSpeedKt
  ) {
    isLowSpeed = true;
  } else if (knownSpeeds.length > 0) {
    const sortedSpd = [...knownSpeeds].sort((a, b) => a - b);
    const medianSpd = sortedSpd[Math.floor(sortedSpd.length / 2)];
    if (medianSpd < lowSpeedKt) isLowSpeed = true;
  } else {
    // Infer implied speed across segments if explicit ground speed absent
    let lowCount = 0;
    let totalCount = 0;
    for (let i = 1; i < monotonic.length; i += 1) {
      const dt = (monotonic[i].t || 0) - (monotonic[i - 1].t || 0);
      if (dt <= 0) continue;
      const distM = haversineMeters(
        monotonic[i - 1].lat,
        monotonic[i - 1].lon,
        monotonic[i].lat,
        monotonic[i].lon,
      );
      const impliedKt = (distM / dt) * 1.943844;
      totalCount += 1;
      if (impliedKt < lowSpeedKt) lowCount += 1;
    }
    if (totalCount > 0 && lowCount / totalCount >= 0.6) {
      isLowSpeed = true;
    }
  }

  if (!isLowSpeed) {
    return {
      points: monotonic,
      isLowSpeed: false,
      removedHoverCount: 0,
      smoothedVerticalSpikes: 0,
    };
  }

  // Deduplicate < 45 m hover jitter spikes while always retaining first & last points
  const deduped = [monotonic[0]];
  let removedHoverCount = 0;
  for (let i = 1; i < monotonic.length; i += 1) {
    const pt = monotonic[i];
    const isLast = i === monotonic.length - 1;
    const prev = deduped[deduped.length - 1];
    const stepM = haversineMeters(prev.lat, prev.lon, pt.lat, pt.lon);
    if (!isLast && stepM < hoverDedupeM) {
      removedHoverCount += 1;
      continue;
    }
    deduped.push(pt);
  }

  // Smooth isolated single-sample vertical sawtooth spikes (> 90 m within < 30 s)
  const smoothed = deduped.map((pt) => ({ ...pt }));
  let smoothedVerticalSpikes = 0;
  for (let i = 1; i < smoothed.length - 1; i += 1) {
    const prev = smoothed[i - 1];
    const cur = smoothed[i];
    const next = smoothed[i + 1];
    if (
      !Number.isFinite(prev.altMeters) ||
      !Number.isFinite(cur.altMeters) ||
      !Number.isFinite(next.altMeters)
    ) {
      continue;
    }
    const dtSpan = (next.t || 0) - (prev.t || 0);
    if (dtSpan <= 0 || dtSpan > 60) continue;
    const frac = Math.max(
      0,
      Math.min(1, ((cur.t || 0) - (prev.t || 0)) / dtSpan),
    );
    const interpAlt = prev.altMeters + (next.altMeters - prev.altMeters) * frac;
    const neighborDiff = Math.abs(next.altMeters - prev.altMeters);
    const spikeDelta = Math.abs(cur.altMeters - interpAlt);
    if (spikeDelta > 90 && spikeDelta > neighborDiff * 1.8) {
      cur.altMeters = Math.max(0, Math.round(interpAlt));
      smoothedVerticalSpikes += 1;
    }
  }

  return {
    points: smoothed,
    isLowSpeed: true,
    removedHoverCount,
    smoothedVerticalSpikes,
  };
}

/**
 * Stage 3.0.8 Deterministic AMSA-style Aids to Navigation (`ATON`) classifier
 * with unconditional hard `2.2 kt` physical speed guard:
 *  - If `!Number.isFinite(speedKt) || speedKt > 2.2`, NEVER classify as ATON!
 *  - `MMSI` prefix `99...` (ITU-R M.585 Aids to Navigation)
 *  - AIS Message 21 (`aisMsgType === 21`)
 *  - Explicit `ATON` ship-type label
 *  - Stationary (`<= 0.5 kt`) contact whose name matches channel marker /
 *    beacon / buoy / SG# / lighthouse / pile patterns (`SG3`, `SG4`, `TOZ BEACON T1`)
 */
export function classifyVesselAton({
  mmsi = '',
  name = '',
  shipType = null,
  aisMsgType = null,
  speedKt = null,
} = {}) {
  const spd = finiteNum(speedKt);
  if (spd === null || spd > ANCHOR_HARD_SPEED_GUARD_KT) {
    return {
      isAton: false,
      reason: null,
      cardStatusBadge: null,
    };
  }
  const mmsiStr = String(mmsi || '').replace(/\D/g, '');
  if (mmsiStr.startsWith('99') && mmsiStr.length >= 7) {
    return {
      isAton: true,
      reason: 'mmsi_99_aton',
      cardStatusBadge: 'NAVIGATION AID (ATON)',
    };
  }
  const msgNum = finiteNum(aisMsgType);
  if (msgNum === 21) {
    return {
      isAton: true,
      reason: 'ais_msg_21_aton',
      cardStatusBadge: 'NAVIGATION AID (ATON)',
    };
  }
  const typeStr = String(shipType || '').trim();
  if (typeStr && /\bATON\b|AID\s*TO\s*NAV/i.test(typeStr)) {
    return {
      isAton: true,
      reason: 'ship_type_aton',
      cardStatusBadge: 'NAVIGATION AID (ATON)',
    };
  }
  const cleanName = sanitizeAisVesselName(name);
  const stationary = spd <= ANCHOR_SPEED_THRESHOLD_KT;
  if (cleanName && stationary && AMSA_ATON_NAME_RE.test(cleanName)) {
    return {
      isAton: true,
      reason: 'stationary_name_aton',
      cardStatusBadge: 'NAVIGATION AID (ATON)',
    };
  }
  return {
    isAton: false,
    reason: null,
    cardStatusBadge: null,
  };
}

/**
 * Format an in-card staleness pill (`STALE · Xh` or `STALE · Xm`) whenever a
 * vessel's latest AIS position timestamp is older than `30 minutes`.
 */
export function formatStalePositionPill(
  posEpochSec,
  nowSec = Math.floor(Date.now() / 1000),
) {
  const pos = toEpochSec(posEpochSec, null);
  const nowS = toEpochSec(nowSec, Math.floor(Date.now() / 1000));
  if (!Number.isFinite(pos) || !Number.isFinite(nowS)) return null;
  const ageSec = nowS - pos;
  if (ageSec <= STALE_POS_THRESHOLD_SEC) return null;
  if (ageSec >= 3_600) {
    return `STALE · ${Math.floor(ageSec / 3_600)}h`;
  }
  return `STALE · ${Math.max(30, Math.floor(ageSec / 60))}m`;
}

/**
 * Stage 3.0.8 Unclipped Top-Right Vessel Card Header Freshness Pill:
 *  - Underway (`> 2.2 kt` or non-anchored) & `POS > 30m`: `STALE · 11h` / `STALE · Xm`.
 *  - Anchored & `POS <= 30m`: `ANCHORED` (or `STATIONARY`).
 *  - Anchored & `POS > 30m`: `ANCHORED · Xh` (or `ANCHORED · Xm`).
 *  - ATON (`<= 2.2 kt`): `NAVIGATION AID (ATON)`.
 */
export function formatVesselHeaderStatus({
  isAton = false,
  isAnchored = false,
  isStationaryBeacon = false,
  speedKt = null,
  posEpochSec = null,
  nowSec = Math.floor(Date.now() / 1000),
  stalePill = null,
} = {}) {
  const spd = finiteNum(speedKt);
  const physicallyUnderway = spd === null || spd > ANCHOR_HARD_SPEED_GUARD_KT;
  if (!physicallyUnderway && isAton) return 'NAVIGATION AID (ATON)';

  let ageTag = '';
  const pos = toEpochSec(posEpochSec, null);
  const nowS = toEpochSec(nowSec, Math.floor(Date.now() / 1000));
  if (Number.isFinite(pos) && Number.isFinite(nowS)) {
    const ageSec = nowS - pos;
    if (ageSec > STALE_POS_THRESHOLD_SEC) {
      ageTag =
        ageSec >= 3_600
          ? `${Math.floor(ageSec / 3_600)}h`
          : `${Math.max(30, Math.floor(ageSec / 60))}m`;
    }
  } else if (typeof stalePill === 'string' && stalePill.trim()) {
    const m = stalePill.trim().match(/^STALE\s*·\s*(.+)$/i);
    if (m) ageTag = m[1].trim();
  }

  if (!physicallyUnderway && isAnchored) {
    const base = isStationaryBeacon ? 'STATIONARY' : 'ANCHORED';
    return ageTag ? `${base} · ${ageTag}` : base;
  }
  if (ageTag) return `STALE · ${ageTag}`;
  return null;
}

/**
 * Stage 3.0.5 / 3.0.8 — Unconditional Hard `2.2 kt` Physical Guard + Strict
 * `>= 5.0 km / >= 4.0 kt` Transit Gate for `ANCHORED` Vessels & `ATON`:
 *  - UNCONDITIONAL HARD PHYSICAL SPEED GUARD: If `!Number.isFinite(speedKt) || speedKt > 2.2`,
 *    NEVER classify as `ANCHORED` or `ATON` regardless of `navStatus`, `destination`,
 *    or point spread (`MSC KATYA R.` `16.7 kt` & `V GAS OHIO` `15.3 kt` fix).
 *  - Below `<= 2.2 kt` (non-ATON), classifies `ANCHORED` ONLY when:
 *    `(speedKt <= 1.8 || ((navStatus in [1, 5] || FOR_ORDER/ANCHOR dest) && speedKt <= 2.2))`
 *    AND `(speedKt <= 0.5 || navStatus in [1, 5] || (distinctFixes >= 2 && spanSec >= 600 && boundingRadiusM <= 1800))`.
 */
export function filterVesselAnchorJitter(
  points = [],
  speedKt = null,
  {
    jitterRadiusM = ANCHOR_JITTER_RADIUS_M,
    swingRadiusM = ANCHOR_APPROACH_ZONE_RADIUS_M,
    minDisplacementM = ANCHOR_TRANSIT_MIN_DISPLACEMENT_M,
    anchorSpeedKt = ANCHOR_SPEED_THRESHOLD_KT,
    swellSpeedKt = ANCHOR_SWELL_SPEED_KT,
    orderSpeedKt = ANCHOR_ORDER_SPEED_KT,
    transitMinFixes = ANCHOR_TRANSIT_MIN_FIXES,
    transitMinSpeedKt = ANCHOR_TRANSIT_MIN_SPEED_KT,
    approachDropSpeedKt = ANCHOR_APPROACH_DROP_SPEED_KT,
    preHistoryMaxSec = ANCHOR_PRE_HISTORY_MAX_SEC,
    isStationaryBeacon = false,
    mmsi = '',
    name = '',
    destination = '',
    navStatus = null,
    shipType = null,
    aisMsgType = null,
    nowSec = null,
  } = {},
) {
  const sorted = Array.isArray(points)
    ? [...points]
        .filter((p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon))
        .sort((a, b) => (a.t || 0) - (b.t || 0))
    : [];
  const latestSpeed =
    speedKt !== null &&
    speedKt !== undefined &&
    Number.isFinite(Number(speedKt))
      ? Number(speedKt)
      : sorted.length > 0 && Number.isFinite(sorted[sorted.length - 1].speed)
        ? sorted[sorted.length - 1].speed
        : null;
  const anchorRef = sorted.length > 0 ? sorted[sorted.length - 1] : null;

  // Stage 3.0.8 UNCONDITIONAL PHYSICAL SPEED GUARD:
  // If `!Number.isFinite(speedKt) || speedKt > 2.2`, NEVER classify as ANCHORED or ATON!
  const physicallyBlockedFromAnchor =
    latestSpeed === null ||
    !Number.isFinite(latestSpeed) ||
    latestSpeed > ANCHOR_HARD_SPEED_GUARD_KT;

  if (!physicallyBlockedFromAnchor) {
    const aton = classifyVesselAton({
      mmsi,
      name,
      shipType,
      aisMsgType,
      speedKt: latestSpeed,
    });
    if (aton.isAton) {
      return {
        points: [],
        rawCount: sorted.length,
        filteredCount: 0,
        isAton: true,
        atonReason: aton.reason,
        isAnchored: true,
        totalDisplacementMeters: 0,
        suppressWakeSpike: true,
        hasExternalApproach: false,
        hasVerifiedRecentTransit: false,
        hideStartDot: true,
        anchorPosition: anchorRef,
        trimmedPreAnchorCount: sorted.length,
        statusBadge: 'NAVIGATION AID (ATON)',
        cardStatusBadge: 'NAVIGATION AID (ATON)',
        suppressAnchoredBillboard: true,
      };
    }
  }

  const navStatusNum = finiteNum(navStatus);
  const isNavAnchored = navStatusNum === 1 || navStatusNum === 5;
  const isOrderDest = ANCHOR_DEST_RE.test(String(destination || ''));

  let distinctFixes = 0;
  let rawMaxDispM = 0;
  for (let i = 0; i < sorted.length; i += 1) {
    const pt = sorted[i];
    if (
      i === 0 ||
      Math.abs((pt.t || 0) - (sorted[i - 1].t || 0)) >= 1 ||
      pt.lat !== sorted[i - 1].lat ||
      pt.lon !== sorted[i - 1].lon
    ) {
      distinctFixes += 1;
    }
    if (anchorRef) {
      const d = haversineMeters(pt.lat, pt.lon, anchorRef.lat, anchorRef.lon);
      if (d > rawMaxDispM) rawMaxDispM = d;
    }
  }
  const spanSec =
    sorted.length >= 2
      ? Math.max(0, (sorted[sorted.length - 1].t || 0) - (sorted[0].t || 0))
      : 0;

  const isAnchored =
    !physicallyBlockedFromAnchor &&
    (Boolean(isStationaryBeacon) ||
      ((latestSpeed <= swellSpeedKt ||
        ((isNavAnchored || isOrderDest) && latestSpeed <= orderSpeedKt)) &&
        (latestSpeed <= anchorSpeedKt ||
          isNavAnchored ||
          (distinctFixes >= 2 &&
            spanSec >= ANCHOR_MIN_SPAN_SEC &&
            rawMaxDispM <= ANCHOR_BOUNDING_RADIUS_M))));

  const badgeLabel = isAnchored
    ? isStationaryBeacon
      ? 'STATIONARY'
      : 'ANCHORED'
    : null;

  if (sorted.length === 0) {
    return {
      points: [],
      rawCount: 0,
      filteredCount: 0,
      isAton: false,
      atonReason: null,
      isAnchored,
      totalDisplacementMeters: 0,
      suppressWakeSpike: isAnchored,
      hasExternalApproach: false,
      hasVerifiedRecentTransit: false,
      hideStartDot: isAnchored,
      anchorPosition: null,
      trimmedPreAnchorCount: 0,
      statusBadge: badgeLabel,
      cardStatusBadge: badgeLabel,
      suppressAnchoredBillboard: isAnchored,
    };
  }

  // Non-anchored underway vessel: only apply < 80 m stationary micro-jitter cleanup
  if (!isAnchored) {
    const microFiltered = [];
    for (let i = 0; i < sorted.length; i += 1) {
      const pt = sorted[i];
      if (microFiltered.length === 0) {
        microFiltered.push(pt);
        continue;
      }
      const prev = microFiltered[microFiltered.length - 1];
      const stepM = haversineMeters(prev.lat, prev.lon, pt.lat, pt.lon);
      const ptStationary =
        pt.speed !== undefined &&
        pt.speed !== null &&
        Number(pt.speed) < anchorSpeedKt;
      if (ptStationary && stepM < jitterRadiusM) continue;
      microFiltered.push(pt);
    }
    return {
      points: microFiltered,
      rawCount: sorted.length,
      filteredCount: microFiltered.length,
      isAton: false,
      atonReason: null,
      isAnchored: false,
      totalDisplacementMeters: Math.round(rawMaxDispM),
      suppressWakeSpike: false,
      hasExternalApproach: microFiltered.length >= 2,
      hasVerifiedRecentTransit: false,
      hideStartDot: false,
      anchorPosition: anchorRef,
      trimmedPreAnchorCount: 0,
      statusBadge: null,
      cardStatusBadge: null,
      suppressAnchoredBillboard: false,
    };
  }

  // Anchored vessel: strict >= 4 consecutive fixes at >= 4.0 kt covering >= 5.0 km
  // net displacement away from current hull within the past 6 hours.
  const effNowSec = finiteNum(nowSec);
  const latestFixSec = finiteNum(anchorRef.t);
  const refTimeSec = effNowSec !== null ? effNowSec : latestFixSec;
  const fixStaleBeyondWindow =
    effNowSec !== null &&
    latestFixSec !== null &&
    effNowSec - latestFixSec > preHistoryMaxSec;

  const recentFixes = [];
  if (!fixStaleBeyondWindow) {
    for (let i = 0; i < sorted.length; i += 1) {
      const pt = sorted[i];
      const ptSec = finiteNum(pt.t);
      if (refTimeSec !== null && ptSec !== null) {
        if (refTimeSec - ptSec > preHistoryMaxSec) continue;
      }
      if (latestFixSec !== null && ptSec !== null) {
        if (latestFixSec - ptSec > preHistoryMaxSec) continue;
      }
      recentFixes.push(pt);
    }
  }

  // Evaluate effective speed per recent fix (never fabricate >= 4.0 kt when speed unknown)
  const fixSpeeds = new Array(recentFixes.length);
  for (let i = 0; i < recentFixes.length; i += 1) {
    const pt = recentFixes[i];
    const explicit = finiteNum(pt.speed);
    if (explicit !== null && explicit >= 0) {
      fixSpeeds[i] = explicit;
      continue;
    }
    if (i > 0) {
      const prev = recentFixes[i - 1];
      const dt = (pt.t || 0) - (prev.t || 0);
      if (dt > 0 && dt <= 3_600) {
        const distM = haversineMeters(prev.lat, prev.lon, pt.lat, pt.lon);
        fixSpeeds[i] = (distM / dt) * 1.943844;
        continue;
      }
    }
    fixSpeeds[i] = 0;
  }

  // Locate the most recent qualifying contiguous run: >= 4 consecutive fixes
  // with speed >= 4.0 kt reaching >= 5.0 km away from current hull position.
  let bestRunStart = -1;
  let bestRunEnd = -1;
  let runStart = -1;
  let runMaxHullDist = 0;

  const flushRun = (startIdx, endIdx, maxHullDist) => {
    const len = endIdx - startIdx + 1;
    if (len >= transitMinFixes && maxHullDist >= minDisplacementM) {
      bestRunStart = startIdx;
      bestRunEnd = endIdx;
    }
  };

  for (let i = 0; i < recentFixes.length; i += 1) {
    const isTransitFix = fixSpeeds[i] >= transitMinSpeedKt;
    if (isTransitFix) {
      if (runStart === -1) {
        runStart = i;
        runMaxHullDist = 0;
      }
      const dHull = haversineMeters(
        recentFixes[i].lat,
        recentFixes[i].lon,
        anchorRef.lat,
        anchorRef.lon,
      );
      if (dHull > runMaxHullDist) runMaxHullDist = dHull;
    } else if (runStart !== -1) {
      flushRun(runStart, i - 1, runMaxHullDist);
      runStart = -1;
      runMaxHullDist = 0;
    }
  }
  if (runStart !== -1) {
    flushRun(runStart, recentFixes.length - 1, runMaxHullDist);
  }

  if (bestRunStart === -1) {
    // No verified >= 5.0 km at >= 4.0 kt recent sea transit -> clear wake to [] & hide start dot
    return {
      points: [],
      rawCount: sorted.length,
      filteredCount: 0,
      isAton: false,
      atonReason: null,
      isAnchored: true,
      totalDisplacementMeters: Math.round(rawMaxDispM),
      suppressWakeSpike: true,
      hasExternalApproach: false,
      hasVerifiedRecentTransit: false,
      hideStartDot: true,
      anchorPosition: anchorRef,
      trimmedPreAnchorCount: sorted.length,
      statusBadge: badgeLabel,
      cardStatusBadge: badgeLabel,
      suppressAnchoredBillboard: true,
    };
  }

  // Genuine recent transit exists: keep approach fixes from transit start up to
  // where vessel speed dropped < 3.0 kt entering the 2,000 m anchorage zone,
  // then connect ONE straight segment directly to the hull (zero chain squiggles).
  let approachEndIdx = bestRunEnd;
  for (let i = bestRunEnd + 1; i < recentFixes.length - 1; i += 1) {
    const pt = recentFixes[i];
    const distToHullM = haversineMeters(
      pt.lat,
      pt.lon,
      anchorRef.lat,
      anchorRef.lon,
    );
    if (distToHullM <= swingRadiusM && fixSpeeds[i] < approachDropSpeedKt) {
      break;
    }
    if (fixSpeeds[i] < approachDropSpeedKt) {
      break;
    }
    approachEndIdx = i;
  }

  const approach = recentFixes.slice(bestRunStart, approachEndIdx + 1);
  // Strip any trailing < 3.0 kt fixes inside the 2,000 m anchorage radius
  while (approach.length > 1) {
    const lastIdx = bestRunStart + approach.length - 1;
    const lastPt = approach[approach.length - 1];
    const distToHullM = haversineMeters(
      lastPt.lat,
      lastPt.lon,
      anchorRef.lat,
      anchorRef.lon,
    );
    if (
      distToHullM <= swingRadiusM &&
      (fixSpeeds[lastIdx] < approachDropSpeedKt || distToHullM < 25)
    ) {
      approach.pop();
    } else {
      break;
    }
  }

  // Stage 3.0.7 — Anchor-Set Hull V-Hook Trim (`CSK VALIANT` fix):
  // Drop any final pre-hull vertex inside the anchorage zone that creates a
  // `> 40°` course-reversal V-hook against the swung hull icon.
  let trimmedAnchorVHookCount = 0;
  while (approach.length >= 2) {
    const preHull = approach[approach.length - 1];
    const prevPre = approach[approach.length - 2];
    const distToHullM = haversineMeters(
      preHull.lat,
      preHull.lon,
      anchorRef.lat,
      anchorRef.lon,
    );
    if (distToHullM < 15) {
      approach.pop();
      continue;
    }
    if (distToHullM > 3_500) break;
    const segDistM = haversineMeters(
      prevPre.lat,
      prevPre.lon,
      preHull.lat,
      preHull.lon,
    );
    if (segDistM < 10) {
      approach.pop();
      continue;
    }
    const approachBrg = initialBearingDeg(prevPre, preHull);
    const finalLegBrg = initialBearingDeg(preHull, anchorRef);
    const hookAngleDeg = angleDiffDeg(approachBrg, finalLegBrg);
    if (hookAngleDeg > ANCHOR_VHOOK_MAX_ANGLE_DEG) {
      approach.pop();
      trimmedAnchorVHookCount += 1;
    } else {
      break;
    }
  }

  const tail = approach[approach.length - 1];
  if (
    !tail ||
    tail.lat !== anchorRef.lat ||
    tail.lon !== anchorRef.lon ||
    tail.t !== anchorRef.t
  ) {
    approach.push(anchorRef);
  }

  let maxApproachDispM = 0;
  for (const pt of approach) {
    const d = haversineMeters(pt.lat, pt.lon, anchorRef.lat, anchorRef.lon);
    if (d > maxApproachDispM) maxApproachDispM = d;
  }

  return {
    points: approach,
    rawCount: sorted.length,
    filteredCount: approach.length,
    isAton: false,
    atonReason: null,
    isAnchored: true,
    totalDisplacementMeters: Math.round(maxApproachDispM),
    suppressWakeSpike: false,
    hasExternalApproach: true,
    hasVerifiedRecentTransit: true,
    hideStartDot: false,
    anchorPosition: anchorRef,
    trimmedPreAnchorCount: Math.max(0, sorted.length - approach.length),
    trimmedAnchorVHookCount,
    statusBadge: badgeLabel,
    cardStatusBadge: badgeLabel,
    suppressAnchoredBillboard: true,
  };
}

/**
 * Chronologically merge and deduplicate track points across multiple tiers
 * (Tier 1 authoritative history -> Tier 2 fallback/rolling -> Tier 3 client live).
 */
export function mergeChronologicalTrackPoints(
  tiers = [],
  maxPoints = MAX_MERGED_POINTS,
) {
  const flat = [];
  for (const list of Array.isArray(tiers) ? tiers : []) {
    if (!Array.isArray(list)) continue;
    for (const pt of list) {
      if (pt && Number.isFinite(pt.lat) && Number.isFinite(pt.lon)) {
        flat.push(pt);
      }
    }
  }
  if (flat.length === 0) return [];
  flat.sort((a, b) => (a.t || 0) - (b.t || 0));

  const deduped = [];
  for (const pt of flat) {
    const prev = deduped[deduped.length - 1];
    if (
      prev &&
      Math.abs((pt.t || 0) - (prev.t || 0)) <= 2 &&
      Math.abs(pt.lat - prev.lat) < 0.00025 &&
      Math.abs(pt.lon - prev.lon) < 0.00025
    ) {
      // Keep whichever sample carries richer telemetry (altitude / heading / onGround)
      if (
        (prev.altMeters === undefined && pt.altMeters !== undefined) ||
        (prev.heading === undefined && pt.heading !== undefined) ||
        (!prev.onGround && pt.onGround)
      ) {
        deduped[deduped.length - 1] = pt;
      }
      continue;
    }
    deduped.push(pt);
  }

  if (deduped.length <= maxPoints) return deduped;
  const thinned = [];
  const step = (deduped.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints; i += 1) {
    const idx = i === maxPoints - 1 ? deduped.length - 1 : Math.floor(i * step);
    thinned.push(deduped[idx]);
  }
  return thinned;
}

function vesselLegBearingDeg(a, b) {
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function vesselBearingTurnDeg(b1, b2) {
  const diff = Math.abs(((b2 - b1 + 540) % 360) - 180);
  return diff;
}

export const VESSEL_STERN_WELD_LOOKBACK_FIXES = 3;
export const VESSEL_STERN_WELD_REVERSAL_DEG = 130;
export const VESSEL_STERN_WELD_MAX_JUMP_KT = 45;
export const VESSEL_FUTURE_SKEW_MS = 60_000;
const KNOTS_TO_MPS = 0.514444;

/**
 * Phase 3B.2 (1A) — Normalize any AIS fix timestamp to epoch milliseconds
 * (`t > 0 && t < 1e11 ? Math.round(t * 1000) : Math.round(t)`), returning
 * `null` for un-timestamped or future-skewed (`> nowMs + 60_000`) fixes.
 */
export function normalizeVesselEpochMs(rawT, { nowMs = Date.now() } = {}) {
  let num = null;
  if (typeof rawT === 'number' && Number.isFinite(rawT)) {
    num = rawT;
  } else if (typeof rawT === 'string' && rawT.trim()) {
    const asNum = Number(rawT.trim());
    if (Number.isFinite(asNum)) {
      num = asNum;
    } else {
      const parsed = Date.parse(rawT.trim());
      if (Number.isFinite(parsed)) num = parsed;
    }
  }
  if (num === null || !(num > 0)) return null;
  const tMs = num < 1e11 ? Math.round(num * 1000) : Math.round(num);
  if (!(tMs > 0)) return null;
  if (Number.isFinite(nowMs) && tMs > nowMs + VESSEL_FUTURE_SKEW_MS) {
    return null;
  }
  return tMs;
}

/**
 * Phase 3B.2 (1A) — Drop trailing outlier fixes within the last `maxLookback`
 * (3) points before appending the live stern-weld hull vertex whenever a point
 * forms a sharp `> 130°` out-and-back V-reversal spike (`SEVEN SEAS EXPLORER`,
 * `MAERSK INVERNESS`, `CANVASBACK`) or implies `> 45 kt` jump velocity.
 */
export function trimTrailingVesselSternWeldSpikes(
  points = [],
  hullPoint = null,
  {
    maxLookback = VESSEL_STERN_WELD_LOOKBACK_FIXES,
    maxReversalDeg = VESSEL_STERN_WELD_REVERSAL_DEG,
    maxJumpKt = VESSEL_STERN_WELD_MAX_JUMP_KT,
    nowMs = Date.now(),
  } = {},
) {
  const out = Array.isArray(points) ? points.filter(Boolean).slice() : [];
  if (out.length < 2) return out;
  const maxSpeedMps = maxJumpKt * KNOTS_TO_MPS;

  const anchor =
    hullPoint &&
    Number.isFinite(hullPoint.lat) &&
    Number.isFinite(hullPoint.lon)
      ? hullPoint
      : out[out.length - 1];
  const anchorIsExternal = anchor !== out[out.length - 1];
  const anchorTMs = normalizeVesselEpochMs(anchor.tMs ?? anchor.t, { nowMs });

  let trimmed = 0;
  while (trimmed < maxLookback && out.length >= (anchorIsExternal ? 2 : 3)) {
    const tailIdx = anchorIsExternal ? out.length - 1 : out.length - 2;
    const prevIdx = tailIdx - 1;
    if (prevIdx < 0) break;
    const prev = out[prevIdx];
    const cur = out[tailIdx];
    const next = anchorIsExternal ? anchor : out[out.length - 1];

    const dAB = haversineMeters(prev.lat, prev.lon, cur.lat, cur.lon);
    const dBC = haversineMeters(cur.lat, cur.lon, next.lat, next.lon);
    const dAC = haversineMeters(prev.lat, prev.lon, next.lat, next.lon);
    const tPrevMs = normalizeVesselEpochMs(prev.tMs ?? prev.t, { nowMs });
    const tCurMs = normalizeVesselEpochMs(cur.tMs ?? cur.t, { nowMs });
    const tNextMs = anchorIsExternal
      ? anchorTMs
      : normalizeVesselEpochMs(next.tMs ?? next.t, { nowMs });

    const dtABMs =
      tPrevMs !== null && tCurMs !== null ? Math.abs(tCurMs - tPrevMs) : null;
    const dtBCMs =
      tCurMs !== null && tNextMs !== null ? Math.abs(tNextMs - tCurMs) : null;
    const dtABSec = dtABMs !== null && dtABMs >= 2000 ? dtABMs / 1000 : null;
    const dtBCSec = dtBCMs !== null && dtBCMs >= 2000 ? dtBCMs / 1000 : null;

    let turnDeg = 0;
    let isSharpVSpike = false;
    if (dAB >= 20 && dBC >= 20) {
      turnDeg = vesselBearingTurnDeg(
        vesselLegBearingDeg(prev, cur),
        vesselLegBearingDeg(cur, next),
      );
      if (turnDeg > maxReversalDeg && dAC < Math.max(dAB, dBC) * 1.35) {
        isSharpVSpike = true;
      }
    }

    const deviatesFromChord = turnDeg > 25 || dAB + dBC > dAC * 1.12;
    const isJumpOutlier =
      deviatesFromChord &&
      ((dAB >= 40 && dtABSec !== null && dAB / dtABSec > maxSpeedMps) ||
        (dBC >= 40 && dtBCSec !== null && dBC / dtBCSec > maxSpeedMps));

    if (isJumpOutlier || isSharpVSpike) {
      out.splice(tailIdx, 1);
      trimmed += 1;
      continue;
    }
    break;
  }

  return out;
}

/**
 * Phase 3B.1 / 3B.2 (1A) — Strictly monotonic vessel track splice (`24h /track`
 * history + live rolling-store AIS points):
 *  1) Normalizes every fix timestamp to epoch milliseconds
 *     (`t > 0 && t < 1e11 ? Math.round(t * 1000) : Math.round(t)`), discarding
 *     un-timestamped or future-skewed (`> now + 60_000`) fixes.
 *  2) Sorts strictly by ascending `tMs` (preferring live rolling fixes over
 *     stale history fixes within `overlapSec`) so `p[i].t > p[i - 1].t`.
 *  3) Strips splice-zone V-reversal spikes (`>= 125 deg`) AND trailing last-3
 *     stern-weld outliers (`> 130 deg` V-spike or `> 45 kt` jump velocity).
 */
export function mergeMonotonicVesselTrackPoints(
  historyPoints = [],
  rollingPoints = [],
  {
    maxPoints = MAX_MERGED_POINTS,
    overlapSec = 5,
    nowMs = Date.now(),
    liveHullPoint = null,
  } = {},
) {
  const tagged = [];
  const pushNorm = (rawList, tier) => {
    for (const pt of Array.isArray(rawList) ? rawList : []) {
      if (!pt || !Number.isFinite(pt.lat) || !Number.isFinite(pt.lon)) continue;
      const tMs = normalizeVesselEpochMs(
        pt.tMs ?? pt.t ?? pt.time ?? pt.timestamp,
        { nowMs },
      );
      if (tMs === null) continue;
      const tSec = Math.round(tMs / 100) / 10;
      tagged.push({
        pt: { ...pt, t: tSec, tMs },
        tier,
        tMs,
      });
    }
  };
  pushNorm(historyPoints, 1);
  pushNorm(rollingPoints, 2);
  if (tagged.length === 0) return [];

  tagged.sort((a, b) => a.tMs - b.tMs || a.tier - b.tier);

  const monotonic = [];
  const winMs = Math.max(0, Number(overlapSec) || 0) * 1000;
  for (const entry of tagged) {
    const prev = monotonic[monotonic.length - 1];
    if (prev && entry.tMs - prev.tMs <= winMs) {
      // Overlapping or duplicate timestamp: prefer live rolling fix (tier 2)
      // or richer telemetry while preserving strictly monotonic timestamps.
      if (
        entry.tier > prev.tier ||
        (entry.tier === prev.tier &&
          prev.pt.heading === undefined &&
          entry.pt.heading !== undefined)
      ) {
        monotonic[monotonic.length - 1] = entry;
      }
      continue;
    }
    monotonic.push(entry);
  }

  // Strip single-point history-to-live splice backtracking V-spikes
  const cleaned = [];
  for (let i = 0; i < monotonic.length; i += 1) {
    const cur = monotonic[i];
    if (i > 0 && i < monotonic.length - 1) {
      const prev = cleaned[cleaned.length - 1];
      const next = monotonic[i + 1];
      const spansSplice = prev.tier !== cur.tier || cur.tier !== next.tier;
      const dtSpanSec = (next.tMs - prev.tMs) / 1000;
      if (spansSplice || dtSpanSec <= 240) {
        const dAB = haversineMeters(
          prev.pt.lat,
          prev.pt.lon,
          cur.pt.lat,
          cur.pt.lon,
        );
        const dBC = haversineMeters(
          cur.pt.lat,
          cur.pt.lon,
          next.pt.lat,
          next.pt.lon,
        );
        const dAC = haversineMeters(
          prev.pt.lat,
          prev.pt.lon,
          next.pt.lat,
          next.pt.lon,
        );
        if (dAB >= 25 && dBC >= 25) {
          const turnDeg = vesselBearingTurnDeg(
            vesselLegBearingDeg(prev.pt, cur.pt),
            vesselLegBearingDeg(cur.pt, next.pt),
          );
          if (turnDeg >= 125 && dAC < Math.min(dAB, dBC) * 1.25) {
            continue;
          }
        }
      }
    }
    cleaned.push(cur);
  }

  const rawCleaned = cleaned.map((e) => e.pt);
  const pts =
    liveHullPoint || rawCleaned.length >= 4
      ? trimTrailingVesselSternWeldSpikes(rawCleaned, liveHullPoint, { nowMs })
      : rawCleaned;
  if (pts.length <= maxPoints) return pts;
  const thinned = [];
  const step = (pts.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints; i += 1) {
    const idx = i === maxPoints - 1 ? pts.length - 1 : Math.floor(i * step);
    thinned.push(pts[idx]);
  }
  return thinned;
}

export const VESSEL_BERTH_DWELL_MAX_SPEED_KT = 0.7;
export const VESSEL_BERTH_DWELL_CLUSTER_M = 220;
export const VESSEL_BERTH_DWELL_MIN_MS = 15 * 60_000;
export const VESSEL_COASTAL_GAP_MIN_MS = 75 * 60_000;
export const VESSEL_COASTAL_GAP_MAX_LAND_M = 4_000;
export const VESSEL_COASTAL_GAP_OPPOSITE_DEG = 110;
export const VESSEL_SLOW_REVERSAL_DEG = 130;
export const VESSEL_SLOW_REVERSAL_MAX_SPEED_KT = 1.8;
export const VESSEL_BOW_GHOST_MIN_SPEED_KT = 2.0;
export const VESSEL_BOW_GHOST_MAX_ANGLE_DEG = 70;
export const VESSEL_BOW_GHOST_MIN_DIST_M = 120;

function resolveServerVesselTimeMs(pt, fallbackIdx = 0) {
  const tMs = normalizeVesselEpochMs(pt?.tMs ?? pt?.t, { nowMs: Number.NaN });
  return tMs !== null ? tMs : fallbackIdx * 60_000;
}

function resolveServerVesselSpeedKt(pts, idx) {
  const pt = pts[idx];
  const explicit = finiteNum(pt?.speed ?? pt?.sog ?? pt?.speedKt);
  if (explicit !== null && explicit >= 0) return explicit;
  if (idx > 0) {
    const prev = pts[idx - 1];
    const dtSec =
      (resolveServerVesselTimeMs(pt, idx) -
        resolveServerVesselTimeMs(prev, idx - 1)) /
      1000;
    if (dtSec >= 2 && dtSec <= 7_200) {
      return (
        (haversineMeters(prev.lat, prev.lon, pt.lat, pt.lon) / dtSec) * 1.943844
      );
    }
  }
  return null;
}

function resolveServerSustainedBearing(pts, idx, direction, minDistM = 150) {
  const anchor = pts[idx];
  if (!anchor) return NaN;
  const maxStep = 6;
  if (direction < 0) {
    for (let k = idx - 1; k >= Math.max(0, idx - maxStep); k -= 1) {
      const p = pts[k];
      if (!p) continue;
      if (haversineMeters(p.lat, p.lon, anchor.lat, anchor.lon) >= minDistM) {
        return vesselLegBearingDeg(p, anchor);
      }
    }
    return finiteNum(anchor.heading ?? anchor.cog) ?? NaN;
  }
  for (let k = idx + 1; k <= Math.min(pts.length - 1, idx + maxStep); k += 1) {
    const p = pts[k];
    if (!p) continue;
    if (haversineMeters(anchor.lat, anchor.lon, p.lat, p.lon) >= minDistM) {
      return vesselLegBearingDeg(anchor, p);
    }
  }
  return finiteNum(anchor.heading ?? anchor.cog) ?? NaN;
}

/**
 * Phase 3B.3 (1A) — Active-Voyage Berth/Turnaround Splitter (`YAMPU` Outer
 * Harbor <-> `AU_KLP` Klein Point shuttle, `PM EMPRESS`): walks backward from
 * the vessel's latest live fix and cuts at the start of the current active
 * voyage leg whenever:
 *  (a) a port/anchorage dwell keeps speed <= 0.7 kt OR consecutive fixes remain
 *      clustered within <= 220 m across >= 15 minutes,
 *  (b) a > 75 minute coastal gap (<= 4 km from land/port) precedes an
 *      opposite-heading (> 110°) departure, OR
 *  (c) a sustained > 130° course reversal occurs where speed dropped < 1.8 kt.
 * Preserves continuous inbound wakes up to anchorage entry on newly anchored ships.
 */
export function splitActiveMaritimeVoyageLeg(
  points = [],
  {
    currentSpeedKt = null,
    isAnchored = false,
    dwellSpeedKt = VESSEL_BERTH_DWELL_MAX_SPEED_KT,
    dwellRadiusM = VESSEL_BERTH_DWELL_CLUSTER_M,
    dwellMinMs = VESSEL_BERTH_DWELL_MIN_MS,
    coastalGapMinMs = VESSEL_COASTAL_GAP_MIN_MS,
    coastalMaxLandM = VESSEL_COASTAL_GAP_MAX_LAND_M,
    coastalOppositeDeg = VESSEL_COASTAL_GAP_OPPOSITE_DEG,
    reversalDeg = VESSEL_SLOW_REVERSAL_DEG,
    reversalSpeedKt = VESSEL_SLOW_REVERSAL_MAX_SPEED_KT,
    isNearCoast = null,
  } = {},
) {
  const pts = Array.isArray(points)
    ? points.filter(
        (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon),
      )
    : [];
  const n = pts.length;
  if (n < 3) {
    return {
      points: pts,
      splitApplied: false,
      splitIndex: 0,
      reason: null,
      droppedCount: 0,
    };
  }

  const times = new Array(n);
  const speeds = new Array(n);
  for (let i = 0; i < n; i += 1) {
    times[i] = resolveServerVesselTimeMs(pts[i], i);
    speeds[i] = resolveServerVesselSpeedKt(pts, i);
  }

  const checkNearCoast =
    typeof isNearCoast === 'function'
      ? isNearCoast
      : (pt) => {
          if (pt?.isCoastal === true || pt?.nearPort === true) return true;
          if (pt?.isCoastal === false) return false;
          const dist = distanceToCoastOrPortMeters(pt.lat, pt.lon);
          return Number.isFinite(dist) && dist <= coastalMaxLandM;
        };

  const latestSpd = finiteNum(currentSpeedKt) ?? speeds[n - 1];
  const terminalAnchored =
    Boolean(isAnchored) || (latestSpd !== null && latestSpd <= dwellSpeedKt);
  let activeEnd = n - 1;
  if (terminalAnchored) {
    const tailRef = pts[n - 1];
    while (activeEnd > 1) {
      const spd = speeds[activeEnd];
      const d = haversineMeters(
        pts[activeEnd].lat,
        pts[activeEnd].lon,
        tailRef.lat,
        tailRef.lon,
      );
      if ((spd !== null && spd <= reversalSpeedKt) || d <= dwellRadiusM) {
        activeEnd -= 1;
      } else {
        break;
      }
    }
  }

  let splitIndex = 0;
  let splitReason = null;

  for (let j = activeEnd - 1; j >= 1; j -= 1) {
    // Condition (b): > 75 min coastal gap (<= 4 km from land/port) + opposite-heading (> 110°) departure
    const dtNextMs = times[j + 1] - times[j];
    if (dtNextMs > coastalGapMinMs) {
      if (checkNearCoast(pts[j]) || checkNearCoast(pts[j + 1])) {
        const bIn = resolveServerSustainedBearing(pts, j, -1, 120);
        const bOut = resolveServerSustainedBearing(pts, j + 1, 1, 120);
        if (
          Number.isFinite(bIn) &&
          Number.isFinite(bOut) &&
          vesselBearingTurnDeg(bIn, bOut) > coastalOppositeDeg
        ) {
          splitIndex = j + 1;
          splitReason = 'coastal_gap_opposite_departure';
          break;
        }
      }
    }

    // Condition (a): Port/anchorage dwell (speed <= 0.7 kt OR clustered <= 220 m across >= 15 min)
    const spdJ = speeds[j];
    if (spdJ !== null && spdJ <= dwellSpeedKt) {
      let k = j;
      while (k > 0) {
        const spPrev = speeds[k - 1];
        if (spPrev !== null && spPrev <= dwellSpeedKt) {
          k -= 1;
        } else {
          break;
        }
      }
      if (times[j] - times[k] >= dwellMinMs) {
        splitIndex = j;
        splitReason = 'port_berth_speed_dwell';
        break;
      }
    }
    {
      let k = j;
      while (k > 0) {
        const dCluster = haversineMeters(
          pts[k - 1].lat,
          pts[k - 1].lon,
          pts[j].lat,
          pts[j].lon,
        );
        if (dCluster <= dwellRadiusM) {
          k -= 1;
        } else {
          break;
        }
      }
      if (k < j && times[j] - times[k] >= dwellMinMs) {
        splitIndex = j;
        splitReason = 'port_berth_cluster_dwell';
        break;
      }
    }

    // Condition (c): Sustained > 130° course reversal where speed dropped < 1.8 kt
    const minLocalSpeed = Math.min(
      speeds[j] ?? Infinity,
      speeds[j - 1] ?? Infinity,
      speeds[Math.min(n - 1, j + 1)] ?? Infinity,
    );
    if (minLocalSpeed < reversalSpeedKt) {
      const bIn = resolveServerSustainedBearing(pts, j, -1, 200);
      const bOut = resolveServerSustainedBearing(pts, j, 1, 200);
      if (
        Number.isFinite(bIn) &&
        Number.isFinite(bOut) &&
        vesselBearingTurnDeg(bIn, bOut) > reversalDeg
      ) {
        splitIndex = j;
        splitReason = 'slow_course_reversal';
        break;
      }
    }
  }

  if (!splitReason || splitIndex <= 0 || n - splitIndex < 2) {
    return {
      points: pts,
      splitApplied: false,
      splitIndex: 0,
      reason: null,
      droppedCount: 0,
    };
  }
  return {
    points: pts.slice(splitIndex),
    splitApplied: true,
    splitIndex,
    reason: splitReason,
    droppedCount: splitIndex,
  };
}

export const VESSEL_STERN_TANGENT_MAX_RATIO = 0.28;
export const VESSEL_COG_LEADER_MAX_M = 1_800;
export const VESSEL_COG_LEADER_MIN_SPEED_KT = 2.0;

/**
 * Phase 3B.3.1 (1A) — Exact vessel stern-offset anchor (`hullCenter - halfHullLengthM * unitHeadingVec`).
 * NEVER falls back to due-north (`0°`) when heading is missing during turns:
 * falls back to last observed track bearing when `prevPoint` is >= 15 m away,
 * else returns `hullPoint` with 0 m offset.
 */
export function computeVesselSternPoint(
  hullPoint,
  { headingDeg = null, hullLengthM = null, prevPoint = null } = {},
) {
  if (
    !hullPoint ||
    !Number.isFinite(hullPoint.lat) ||
    !Number.isFinite(hullPoint.lon)
  ) {
    return hullPoint || null;
  }
  const rawLen = finiteNum(
    hullLengthM ?? hullPoint.length ?? hullPoint.hullLengthM,
  );
  const halfHullLengthM =
    rawLen !== null && rawLen > 0 ? Math.min(200, rawLen * 0.5) : 0;
  let effHeading = finiteNum(
    headingDeg ??
      hullPoint.headingDeg ??
      hullPoint.heading ??
      hullPoint.cog ??
      hullPoint.course,
  );
  if (
    effHeading !== null &&
    (effHeading < 0 || effHeading >= 360.5 || effHeading === 511)
  ) {
    effHeading = null;
  }
  if (
    effHeading === null &&
    prevPoint &&
    Number.isFinite(prevPoint.lat) &&
    Number.isFinite(prevPoint.lon) &&
    haversineMeters(
      prevPoint.lat,
      prevPoint.lon,
      hullPoint.lat,
      hullPoint.lon,
    ) >= 15
  ) {
    const derived = vesselLegBearingDeg(prevPoint, hullPoint);
    if (Number.isFinite(derived)) effHeading = derived;
  }
  if (effHeading === null || halfHullLengthM <= 0) {
    return {
      ...hullPoint,
      sternOffsetM: 0,
      usedHeadingDeg: effHeading,
    };
  }
  const hdgNorm = ((effHeading % 360) + 360) % 360;
  const hdgRad = (hdgNorm * Math.PI) / 180;
  // Stern is opposite the bow heading vector: -halfHullLengthM * unitHeadingVec
  const dNorthM = -halfHullLengthM * Math.cos(hdgRad);
  const dEastM = -halfHullLengthM * Math.sin(hdgRad);
  const cosLat = Math.max(0.05, Math.cos((hullPoint.lat * Math.PI) / 180));
  const sternLat = hullPoint.lat + dNorthM / 111_320;
  const sternLon =
    ((((hullPoint.lon + dEastM / (111_320 * cosLat) + 180) % 360) + 360) %
      360) -
    180;
  return {
    ...hullPoint,
    lat: Math.round(sternLat * 1e6) / 1e6,
    lon: Math.round(sternLon * 1e6) / 1e6,
    sternOffsetM: Math.round(halfHullLengthM * 10) / 10,
    usedHeadingDeg: Math.round(hdgNorm * 10) / 10,
  };
}

/**
 * Phase 3B.3.1 (1A) — Damped Stern-Weld Spline Builder (`ICS TENACIOUS` 4.8 kt
 * 114° channel turn fix): joins the final approach vertex smoothly into the
 * vessel's stern anchor with tangent magnitude strictly clamped to
 * `<= 0.28 * lastSegmentMeters` (and `<= 0.22` for `< 6 kt` turns), guaranteeing
 * zero forward-of-stern overshoot and zero due-north `0°` fin artifacts.
 */
export function buildDampedMaritimeSternWeld(
  points = [],
  {
    shipPoint = null,
    headingDeg = null,
    speedKt = null,
    hullLengthM = null,
    maxTangentRatio = VESSEL_STERN_TANGENT_MAX_RATIO,
    steps = 4,
  } = {},
) {
  const pts = Array.isArray(points)
    ? points.filter(
        (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon),
      )
    : [];
  if (pts.length < 2) {
    return {
      points: pts,
      tangentRatioUsed: 0,
      tangentMeters: 0,
      lastSegmentMeters: 0,
      sternPoint: pts[pts.length - 1] || null,
    };
  }
  const baseHull =
    shipPoint &&
    Number.isFinite(shipPoint.lat) &&
    Number.isFinite(shipPoint.lon)
      ? shipPoint
      : pts[pts.length - 1];
  const prevRef = pts[pts.length - 2];
  const stern = computeVesselSternPoint(baseHull, {
    headingDeg,
    hullLengthM,
    prevPoint: prevRef,
  });
  const lastSegM = haversineMeters(
    prevRef.lat,
    prevRef.lon,
    stern.lat,
    stern.lon,
  );
  const ratioCap = Math.min(
    VESSEL_STERN_TANGENT_MAX_RATIO,
    Number.isFinite(Number(maxTangentRatio)) && Number(maxTangentRatio) > 0
      ? Number(maxTangentRatio)
      : VESSEL_STERN_TANGENT_MAX_RATIO,
  );
  const effSpd = finiteNum(speedKt ?? baseHull.speed ?? baseHull.speedKt);
  const appliedRatio =
    effSpd !== null && effSpd < 6.0 ? Math.min(ratioCap, 0.22) : ratioCap;
  const tangentM = lastSegM * appliedRatio;
  if (lastSegM < 25 || steps < 2) {
    return {
      points: [...pts.slice(0, -1), stern],
      tangentRatioUsed: appliedRatio,
      tangentMeters: Math.round(tangentM * 100) / 100,
      lastSegmentMeters: Math.round(lastSegM * 100) / 100,
      sternPoint: stern,
    };
  }
  const lat0 = (prevRef.lat + stern.lat) * 0.5;
  const lon0 = (prevRef.lon + stern.lon) * 0.5;
  const cosLat = Math.max(0.05, Math.cos((lat0 * Math.PI) / 180));
  const mPerDegLon = 111_320 * cosLat;
  const toXY = (p) => ({
    x: (p.lon - lon0) * mPerDegLon,
    y: (p.lat - lat0) * 111_320,
  });
  const p1 = toXY(prevRef);
  const p2 = toXY(stern);
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const chord = Math.max(1e-6, Math.hypot(dx, dy));
  const uxC = dx / chord;
  const uyC = dy / chord;

  // Entry tangent blends prior leg direction without ever exceeding tangentM
  let m0x = uxC * tangentM;
  let m0y = uyC * tangentM;
  if (pts.length >= 3) {
    const p0 = toXY(pts[pts.length - 3]);
    const tx = p2.x - p0.x;
    const ty = p2.y - p0.y;
    const tLen = Math.hypot(tx, ty);
    if (tLen > 1e-6) {
      const u0x = tx / tLen;
      const u0y = ty / tLen;
      if (u0x * uxC + u0y * uyC > 0.15) {
        m0x = u0x * tangentM;
        m0y = u0y * tangentM;
      }
    }
  }

  // Exit tangent aligns with valid heading ONLY if heading is consistent with arrival;
  // otherwise uses chord direction (never due-north 0° fallback!)
  let m1x = uxC * tangentM;
  let m1y = uyC * tangentM;
  const usedHdg = stern.usedHeadingDeg;
  if (usedHdg !== null && Number.isFinite(usedHdg)) {
    const rad = (usedHdg * Math.PI) / 180;
    const hx = Math.sin(rad);
    const hy = Math.cos(rad);
    if (hx * uxC + hy * uyC > 0.1) {
      m1x = hx * tangentM;
      m1y = hy * tangentM;
    }
  }

  const welded = pts.slice(0, -1);
  const t1 = Number.isFinite(prevRef.t) ? prevRef.t : 0;
  const t2 = Number.isFinite(stern.t) ? stern.t : t1;
  const uEastH =
    usedHdg !== null && Number.isFinite(usedHdg)
      ? Math.sin((usedHdg * Math.PI) / 180)
      : uxC;
  const uNorthH =
    usedHdg !== null && Number.isFinite(usedHdg)
      ? Math.cos((usedHdg * Math.PI) / 180)
      : uyC;

  for (let k = 1; k < steps; k += 1) {
    const u = k / steps;
    const u2 = u * u;
    const u3 = u2 * u;
    const h00 = 2 * u3 - 3 * u2 + 1;
    const h10 = u3 - 2 * u2 + u;
    const h01 = -2 * u3 + 3 * u2;
    const h11 = u3 - u2;
    let hx = h00 * p1.x + h10 * m0x + h01 * p2.x + h11 * m1x;
    let hy = h00 * p1.y + h10 * m0y + h01 * p2.y + h11 * m1y;
    // Clamp strictly aft of the stern half-plane so spline never bulges forward of stern
    const aheadM = (hx - p2.x) * uEastH + (hy - p2.y) * uNorthH;
    if (aheadM > 0) {
      hx -= aheadM * uEastH;
      hy -= aheadM * uNorthH;
    }
    welded.push({
      t: Math.round((t1 + (t2 - t1) * u) * 10) / 10,
      lat: Math.round((lat0 + hy / 111_320) * 1e6) / 1e6,
      lon: Math.round((lon0 + hx / mPerDegLon) * 1e6) / 1e6,
      altMeters: 0,
      source: 'damped_stern_weld',
    });
  }
  welded.push(stern);
  return {
    points: welded,
    tangentRatioUsed: appliedRatio,
    tangentMeters: Math.round(tangentM * 100) / 100,
    lastSegmentMeters: Math.round(lastSegM * 100) / 100,
    sternPoint: stern,
  };
}

/**
 * Phase 3B.3 / 3B.3.1 (1A) — Underway Forward-of-Stern Ghost Filter (`PM EMPRESS`,
 * `RIO GRANDE`, `SEVEN SEAS EXPLORER`, `CANVASBACK`):
 * For underway ships (`speed >= 2.0 kt` with valid `cog`/`heading`), strips
 * ANY historical/cached vertex lying forward of the vessel's stern plane
 * (`alongHeadingM > sternToleranceM` or `angleDiff < 70°` & `dist > 120 m`) so
 * O.L.I.V.'s solid cyan wake + slate under-wake contain ZERO points forward
 * of the vessel's stern.
 */
export function stripUnderwayForwardOfBowGhosts(
  points = [],
  {
    shipPoint = null,
    speedKt = null,
    headingDeg = null,
    hullLengthM = null,
    minSpeedKt = VESSEL_BOW_GHOST_MIN_SPEED_KT,
    maxForwardAngleDeg = VESSEL_BOW_GHOST_MAX_ANGLE_DEG,
    minDistanceM = VESSEL_BOW_GHOST_MIN_DIST_M,
    sternToleranceM = 5,
  } = {},
) {
  const pts = Array.isArray(points)
    ? points.filter(
        (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon),
      )
    : [];
  if (pts.length < 2) {
    return { points: pts, strippedCount: 0 };
  }
  const ref =
    shipPoint &&
    Number.isFinite(shipPoint.lat) &&
    Number.isFinite(shipPoint.lon)
      ? shipPoint
      : pts[pts.length - 1];
  const refIsLast = ref === pts[pts.length - 1];
  const effSpeed =
    finiteNum(speedKt) ??
    finiteNum(ref.speed ?? ref.sog ?? ref.speedKt) ??
    resolveServerVesselSpeedKt(pts, pts.length - 1);
  const effHeading =
    finiteNum(headingDeg) ??
    finiteNum(ref.headingDeg ?? ref.heading ?? ref.cog ?? ref.course);

  if (
    effSpeed === null ||
    effSpeed < minSpeedKt ||
    effHeading === null ||
    effHeading < 0 ||
    effHeading >= 360.5 ||
    effHeading === 511
  ) {
    return { points: pts, strippedCount: 0 };
  }

  const sternRef = computeVesselSternPoint(ref, {
    headingDeg: effHeading,
    hullLengthM,
    prevPoint: pts.length >= 2 ? pts[pts.length - 2] : null,
  });
  const hdgRad = ((((effHeading % 360) + 360) % 360) * Math.PI) / 180;
  const uEast = Math.sin(hdgRad);
  const uNorth = Math.cos(hdgRad);
  const cosLat = Math.max(0.05, Math.cos((sternRef.lat * Math.PI) / 180));
  const degToRad = Math.PI / 180;

  const kept = [];
  let strippedCount = 0;
  const lastIdx = pts.length - 1;
  for (let i = 0; i < pts.length; i += 1) {
    const pt = pts[i];
    if (refIsLast && i === lastIdx) {
      if (sternRef && sternRef.sternOffsetM > 0) {
        kept.push({
          ...pt,
          lat: sternRef.lat,
          lon: sternRef.lon,
          sternOffsetM: sternRef.sternOffsetM,
          usedHeadingDeg: sternRef.usedHeadingDeg,
        });
      } else {
        kept.push(pt);
      }
      continue;
    }
    const distM = haversineMeters(sternRef.lat, sternRef.lon, pt.lat, pt.lon);
    const eastM = (pt.lon - sternRef.lon) * degToRad * 6_371_008.8 * cosLat;
    const northM = (pt.lat - sternRef.lat) * degToRad * 6_371_008.8;
    const alongHeadingM = eastM * uEast + northM * uNorth;
    if (alongHeadingM > sternToleranceM) {
      strippedCount += 1;
      continue;
    }
    if (distM > minDistanceM) {
      const brg = vesselLegBearingDeg(sternRef, pt);
      if (
        Number.isFinite(brg) &&
        vesselBearingTurnDeg(brg, effHeading) < maxForwardAngleDeg
      ) {
        strippedCount += 1;
        continue;
      }
    }
    kept.push(pt);
  }
  return {
    points: kept.length >= 1 ? kept : pts.slice(-1),
    strippedCount,
    sternPoint: sternRef,
  };
}

/**
 * Bounded LRU + TTL cache enforcing strict entry count (`<= 256`) and RAM
 * budget (`<= 12 MB`) caps.
 */
export function createBoundedTrackCache({
  maxEntries = TRACK_CACHE_MAX_ENTRIES,
  maxBytes = TRACK_CACHE_MAX_BYTES,
  ttlMs = TRACK_CACHE_TTL_MS,
  now = () => Date.now(),
} = {}) {
  const store = new Map();
  let totalBytes = 0;

  const evictExpired = (nowMs) => {
    for (const [key, entry] of store.entries()) {
      if (entry.expiresAt <= nowMs) {
        totalBytes = Math.max(0, totalBytes - entry.bytes);
        store.delete(key);
      }
    }
  };

  const enforceBounds = () => {
    while (store.size > maxEntries || totalBytes > maxBytes) {
      const oldestKey = store.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = store.get(oldestKey);
      totalBytes = Math.max(0, totalBytes - (oldest?.bytes || 0));
      store.delete(oldestKey);
    }
  };

  return {
    get(key) {
      const nowMs = now();
      const entry = store.get(key);
      if (!entry) return null;
      if (entry.expiresAt <= nowMs) {
        totalBytes = Math.max(0, totalBytes - entry.bytes);
        store.delete(key);
        return null;
      }
      // Refresh LRU position
      store.delete(key);
      store.set(key, entry);
      return entry.value;
    },
    set(key, value, customTtlMs = ttlMs) {
      const nowMs = now();
      evictExpired(nowMs);
      const prev = store.get(key);
      if (prev) {
        totalBytes = Math.max(0, totalBytes - prev.bytes);
        store.delete(key);
      }
      const bytes = estimateBytes(value);
      if (bytes > maxBytes) return false;
      const effectiveTtl =
        Number.isFinite(customTtlMs) && customTtlMs > 0 ? customTtlMs : ttlMs;
      store.set(key, {
        value,
        bytes,
        cachedAt: nowMs,
        expiresAt: nowMs + effectiveTtl,
      });
      totalBytes += bytes;
      enforceBounds();
      return true;
    },
    delete(key) {
      const prev = store.get(key);
      if (!prev) return false;
      totalBytes = Math.max(0, totalBytes - prev.bytes);
      store.delete(key);
      return true;
    },
    deletePrefix(prefix) {
      let removed = 0;
      for (const [k, prev] of store.entries()) {
        if (k.startsWith(prefix)) {
          totalBytes = Math.max(0, totalBytes - prev.bytes);
          store.delete(k);
          removed += 1;
        }
      }
      return removed;
    },
    stats() {
      evictExpired(now());
      return {
        entries: store.size,
        bytes: totalBytes,
        maxEntries,
        maxBytes,
        ttlMs,
      };
    },
    clear() {
      store.clear();
      totalBytes = 0;
    },
  };
}

/**
 * Bounded rolling server observation buffer populated passively from live
 * `/api/flights`, `/api/military`, and `/api/vessels` polls (zero extra
 * upstream calls), strictly capped inside the overall `<= 12 MB` LRU budget.
 */
export function createRollingObservationBuffer({
  maxEntries = 512,
  maxPointsPerCraft = 360,
  maxBytes = 4 * 1024 * 1024,
  ttlMs = 90 * 60_000,
  now = () => Date.now(),
} = {}) {
  const store = new Map();
  let approxBytes = 0;
  const BYTES_PER_POINT = 128;

  const pruneExpired = (nowMs) => {
    for (const [k, rec] of store.entries()) {
      if (nowMs - rec.updatedAt > ttlMs) {
        approxBytes = Math.max(
          0,
          approxBytes - rec.points.length * BYTES_PER_POINT,
        );
        store.delete(k);
      }
    }
  };

  const enforceBudget = () => {
    while (store.size > maxEntries || approxBytes > maxBytes) {
      const oldestKey = store.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = store.get(oldestKey);
      approxBytes = Math.max(
        0,
        approxBytes - (oldest?.points?.length || 0) * BYTES_PER_POINT,
      );
      store.delete(oldestKey);
    }
  };

  return {
    record(key, point) {
      const normKey = String(key || '')
        .trim()
        .toLowerCase();
      if (!normKey || !point) return;
      const normalized = normalizeTrackPoint(
        point,
        point.source || 'rolling_cache',
      );
      if (!normalized) return;
      const nowMs = now();
      let rec = store.get(normKey);
      if (!rec) {
        if (store.size >= maxEntries || approxBytes >= maxBytes) {
          pruneExpired(nowMs);
        }
        rec = { points: [], updatedAt: nowMs };
      } else {
        store.delete(normKey);
      }
      const last = rec.points[rec.points.length - 1];
      if (
        !last ||
        Math.abs(normalized.t - last.t) >= 5 ||
        Math.abs(normalized.lat - last.lat) >= 0.0005 ||
        Math.abs(normalized.lon - last.lon) >= 0.0005
      ) {
        rec.points.push(normalized);
        approxBytes += BYTES_PER_POINT;
        if (rec.points.length > maxPointsPerCraft) {
          const drop = rec.points.length - maxPointsPerCraft;
          rec.points.splice(0, drop);
          approxBytes = Math.max(0, approxBytes - drop * BYTES_PER_POINT);
        }
      }
      rec.updatedAt = nowMs;
      store.set(normKey, rec);
      enforceBudget();
    },
    get(key) {
      const normKey = String(key || '')
        .trim()
        .toLowerCase();
      const rec = store.get(normKey);
      if (!rec) return [];
      if (now() - rec.updatedAt > ttlMs) {
        approxBytes = Math.max(
          0,
          approxBytes - rec.points.length * BYTES_PER_POINT,
        );
        store.delete(normKey);
        return [];
      }
      return [...rec.points];
    },
    size() {
      return store.size;
    },
    stats() {
      return {
        entries: store.size,
        approxBytes,
        maxEntries,
        maxPointsPerCraft,
        maxBytes,
        ttlMs,
      };
    },
    clear() {
      store.clear();
      approxBytes = 0;
    },
  };
}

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

/**
 * Parse tar1090 `trace_recent_<hex>.json` / `trace_full_<hex>.json` or
 * `opendata.adsb.fi` / `api.adsb.lol` `/icao/<hex>` JSON payloads.
 */
export function parseAdsbAircraftTrace(payload, sourceName) {
  const points = [];
  let callsign = '';
  const baseSec = toEpochSec(
    payload?.timestamp ?? payload?.now,
    Math.floor(Date.now() / 1000),
  );
  if (payload?.flight || payload?.r) {
    callsign = String(payload.flight || payload.r).trim();
  }
  if (Array.isArray(payload?.trace)) {
    for (const row of payload.trace) {
      const pt = normalizeTrackPoint(row, sourceName, baseSec);
      if (pt) points.push(pt);
      // tar1090 embeds aircraft metadata at row[8] on state updates
      if (Array.isArray(row) && row[8] && typeof row[8] === 'object') {
        const metaFlight = String(row[8].flight || '').trim();
        if (metaFlight) callsign = metaFlight;
      }
    }
  }
  const acList = Array.isArray(payload?.ac)
    ? payload.ac
    : Array.isArray(payload?.aircraft)
      ? payload.aircraft
      : [];
  for (const ac of acList) {
    if (!callsign && (ac.flight || ac.r)) {
      callsign = String(ac.flight || ac.r).trim();
    }
    const pt = normalizeTrackPoint(
      {
        lat: ac.lat,
        lon: ac.lon,
        alt_baro: ac.alt_baro,
        alt_geom: ac.alt_geom,
        track: ac.track,
        gs: ac.gs,
        time: baseSec,
        source: sourceName,
      },
      sourceName,
      baseSec,
    );
    if (pt) points.push(pt);
  }
  return { callsign, points };
}

function parseOpenWatersVesselDetail(
  payload,
  fallbackSource = 'openwaters_rest',
) {
  const points = [];
  let vesselName = '';
  let destination = '';
  const rawSamples = normalizeOpenWatersTrackPayload(payload);
  for (const s of rawSamples) {
    const pt = normalizeTrackPoint(s, fallbackSource);
    if (pt) points.push(pt);
  }
  const single =
    payload?.vessel && typeof payload.vessel === 'object'
      ? payload.vessel
      : payload?.properties && typeof payload.properties === 'object'
        ? payload.properties
        : payload;
  if (single && typeof single === 'object') {
    vesselName = sanitizeAisVesselName(
      single.name || single.ship_name || single.vessel_name || '',
    );
    destination = sanitizeAisVesselName(
      single.destination || single.dest || '',
    );
    const pt = normalizeTrackPoint(payload, fallbackSource);
    if (pt) points.push(pt);
  }
  return { vesselName, destination, points };
}

/**
 * Compute honest Stage 3.1 Gate 1C `TAKEOFF` vs `<ORIGIN> DEP` vs `TRACK START`
 * classification and optional departure-airport geodesic origin arc metadata:
 *  - Render `<CALLSIGN> TAKEOFF` ONLY when currently airborne (`!onGround && altFt > 100`,
 *    blocking parked/landed airframes like `MMF19`) AND earliest observed fix
 *    began `<= 400 ft` within `8 km` of an airport/helipad.
 *  - Prefer `<ORIGIN> DEP` whenever an origin airport is resolved (`JST577`).
 */
export function buildAircraftOriginMetadata(
  points = [],
  {
    originAirport = null,
    callsign = '',
    liveOnGround = null,
    liveAltFt = null,
  } = {},
) {
  const list = Array.isArray(points) ? points : [];
  const first = list.length > 0 ? list[0] : null;
  const last = list.length > 0 ? list[list.length - 1] : null;
  if (!first) {
    return {
      startsOnGround: false,
      isCurrentlyAirborne: false,
      nearAirfield: false,
      firstAltFeet: null,
      labelKind: 'TRACK_START',
      originLabel: callsign ? `${callsign} TRACK START` : 'TRACK START',
      originArc: null,
    };
  }
  const firstBaroM = finiteNum(first.baroAltM) ?? finiteNum(first.altMeters);
  const firstAltFeet =
    first.onGround === true
      ? 0
      : finiteNum(first.baroAltFt) !== null
        ? Math.round(finiteNum(first.baroAltFt))
        : firstBaroM !== null
          ? Math.round(firstBaroM * FEET_PER_METER)
          : null;

  const lastBaroM = last
    ? (finiteNum(last.baroAltM) ?? finiteNum(last.altMeters))
    : null;
  const effCurrentAltFt =
    finiteNum(liveAltFt) ??
    (last?.onGround === true
      ? 0
      : finiteNum(last?.baroAltFt) !== null
        ? Math.round(finiteNum(last.baroAltFt))
        : lastBaroM !== null
          ? Math.round(lastBaroM * FEET_PER_METER)
          : null);
  const effCurrentOnGround =
    liveOnGround === true ||
    (liveOnGround !== false &&
      (last?.onGround === true ||
        (effCurrentAltFt !== null &&
          effCurrentAltFt <= TAKEOFF_MIN_AIRBORNE_ALT_FT)));
  const isCurrentlyAirborne = Boolean(
    !effCurrentOnGround &&
    (effCurrentAltFt === null || effCurrentAltFt > TAKEOFF_MIN_AIRBORNE_ALT_FT),
  );

  const originDistKm =
    originAirport &&
    Number.isFinite(originAirport.lat) &&
    Number.isFinite(originAirport.lon)
      ? haversineMeters(
          originAirport.lat,
          originAirport.lon,
          first.lat,
          first.lon,
        ) / 1000
      : null;
  const nearestAirfield =
    originDistKm !== null && originDistKm <= TAKEOFF_AIRFIELD_RADIUS_KM
      ? { ...originAirport, distanceKm: Math.round(originDistKm * 100) / 100 }
      : findNearestAirport(first.lat, first.lon, TAKEOFF_AIRFIELD_RADIUS_KM);
  const nearAirfield = Boolean(nearestAirfield);

  const firstLowTakeoff = Boolean(
    first.onGround === true ||
    (firstAltFeet !== null && firstAltFeet <= TAKEOFF_MAX_FIRST_ALT_FEET),
  );
  const startsOnGround = Boolean(
    isCurrentlyAirborne && firstLowTakeoff && nearAirfield,
  );
  const prefix = callsign ? `${callsign} ` : '';
  const depCode = originAirport
    ? originAirport.iata || originAirport.icao || originAirport.code || ''
    : '';

  let labelKind = 'TRACK_START';
  let originLabel = '';
  let suppressTakeoffPill = false;

  if (!isCurrentlyAirborne) {
    labelKind = 'GROUNDED';
    originLabel = '';
    suppressTakeoffPill = true;
  } else if (startsOnGround) {
    if (depCode) {
      labelKind = 'ORIGIN_DEP';
      originLabel = `${depCode} DEP`;
    } else {
      labelKind = 'TAKEOFF';
      originLabel = `${prefix}TAKEOFF`;
    }
  } else {
    labelKind = 'TRACK_START';
    if (firstAltFeet !== null && firstAltFeet >= 10_000) {
      const fl = String(Math.round(firstAltFeet / 100)).padStart(3, '0');
      originLabel = `${prefix}TRACK START · FL${fl}`;
    } else if (firstAltFeet !== null && firstAltFeet > 0) {
      originLabel = `${prefix}TRACK START · ${firstAltFeet} ft`;
    } else {
      originLabel = `${prefix}TRACK START`;
    }
  }

  let originArc = null;
  if (originAirport && isCurrentlyAirborne && !startsOnGround) {
    const distKm =
      originDistKm !== null
        ? originDistKm
        : haversineMeters(
            originAirport.lat,
            originAirport.lon,
            first.lat,
            first.lon,
          ) / 1000;
    if (distKm > ORIGIN_ARC_MIN_DISTANCE_KM) {
      originArc = {
        fromCode: depCode,
        fromName: originAirport.name,
        fromLat: originAirport.lat,
        fromLon: originAirport.lon,
        toLat: first.lat,
        toLon: first.lon,
        toAltMeters: first.altMeters ?? 0,
        distanceKm: Math.round(distKm * 10) / 10,
        label: `${depCode} DEP`,
      };
    }
  }

  return {
    startsOnGround,
    isCurrentlyAirborne,
    nearAirfield,
    nearestAirfieldCode: nearestAirfield?.code || null,
    suppressTakeoffPill,
    preferOriginDep: Boolean(startsOnGround && depCode),
    firstAltFeet,
    labelKind,
    originLabel,
    originArc,
  };
}

/**
/**
 * Stage 3.0.9 — Magic-Byte-Safe Compressed/Plain JSON Buffer Decoder:
 * Inspects raw `Buffer` bytes BEFORE attempting decompression so endpoints
 * that send false `Content-Encoding: gzip` headers on plain UTF-8 JSON
 * (notably Flightradar24 `feed.js` & `clickhandler`) never throw `Z_DATA_ERROR`.
 */
export function decodeMagicByteJsonBuffer(rawBuf, contentEncoding = '') {
  if (!rawBuf || rawBuf.length === 0) return null;
  const buf = Buffer.isBuffer(rawBuf)
    ? rawBuf
    : ArrayBuffer.isView(rawBuf)
      ? Buffer.from(rawBuf.buffer, rawBuf.byteOffset, rawBuf.byteLength)
      : Buffer.from(rawBuf);
  if (buf.length === 0) return null;
  const enc = String(contentEncoding || '').toLowerCase();
  let decoded = buf;
  if (buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b) {
    decoded = gunzipSync(buf);
  } else if (buf[0] === 0x7b || buf[0] === 0x5b) {
    // Plain UTF-8 JSON object/array (`{` or `[`) — ignore false Content-Encoding
    decoded = buf;
  } else if (enc.includes('br')) {
    decoded = brotliDecompressSync(buf);
  } else if (enc.includes('deflate')) {
    decoded = inflateSync(buf);
  }
  return JSON.parse(decoded.toString('utf8'));
}

/**
 * Read a Web `Response` into a capped `Buffer` and parse via
 * `decodeMagicByteJsonBuffer` (respecting `maxBytes` and `AbortSignal`).
 */
export async function readResponseJsonMagicSafe(
  resp,
  maxBytes = MAX_UPSTREAM_TRACK_BYTES,
  signal = null,
) {
  if (!resp) return null;
  const contentEncoding =
    typeof resp.headers?.get === 'function'
      ? resp.headers.get('content-encoding') || ''
      : resp.headers?.['content-encoding'] || '';
  if (typeof resp.arrayBuffer === 'function') {
    const ab = await resp.arrayBuffer();
    if (signal?.aborted) {
      const err = new Error('Aborted');
      err.name = 'AbortError';
      throw err;
    }
    const buf = Buffer.from(ab);
    if (buf.length > maxBytes) {
      throw new Error(`Response exceeded ${maxBytes} bytes`);
    }
    return decodeMagicByteJsonBuffer(buf, contentEncoding);
  }
  return readResponseJsonCapped(resp, maxBytes, signal);
}

/**
 * Stage 3.0.9 — Fast-Fail `1,800 ms` TCP Connect Timeout HTTPS Fetch:
 * Defeats GCP/AWS TCP SYN blackholes against OpenSky (`10006 ms` `undici` stall)
 * by destroying the socket in `connectTimeoutMs` (`1,800 ms`) whenever the TCP
 * handshake does not complete, flagging `err.code = 'OLIV_TCP_CONNECT_TIMEOUT'`.
 */
export function fastFailHttpsFetch(
  url,
  {
    method = 'GET',
    headers = {},
    body = null,
    signal = null,
    connectTimeoutMs = OPENSKY_TCP_CONNECT_TIMEOUT_MS,
    httpsModule = https,
  } = {},
) {
  return new Promise((resolve, reject) => {
    const target = new URL(String(url));
    if (signal?.aborted) {
      const err = new Error('Request aborted');
      err.name = 'AbortError';
      reject(err);
      return;
    }
    let settled = false;
    let connectTimer = null;
    const clearTimers = () => {
      if (connectTimer !== null) {
        clearTimeout(connectTimer);
        connectTimer = null;
      }
      if (totalTimer !== null) {
        clearTimeout(totalTimer);
        totalTimer = null;
      }
    };
    let totalTimer = null;
    const fail = (err) => {
      if (settled) return;
      settled = true;
      clearTimers();
      signal?.removeEventListener?.('abort', onAbort);
      reject(err);
    };
    const onAbort = () => {
      const err =
        signal?.reason instanceof Error
          ? signal.reason
          : Object.assign(new Error('Request timeout'), {
              name: 'TimeoutError',
            });
      req.destroy(err);
      fail(err);
    };
    const req = httpsModule.request(
      target,
      {
        method,
        headers,
      },
      (res) => {
        if (connectTimer !== null) {
          clearTimeout(connectTimer);
          connectTimer = null;
        }
        const chunks = [];
        let bytes = 0;
        res.on('data', (chunk) => {
          bytes += chunk.length;
          if (bytes <= MAX_UPSTREAM_TRACK_BYTES * 2) {
            chunks.push(chunk);
          }
        });
        res.on('error', fail);
        res.on('end', () => {
          if (settled) return;
          settled = true;
          clearTimers();
          signal?.removeEventListener?.('abort', onAbort);
          const rawBuf = Buffer.concat(chunks);
          const hdrMap = new Map();
          for (const [k, v] of Object.entries(res.headers || {})) {
            hdrMap.set(
              k.toLowerCase(),
              Array.isArray(v) ? v.join(', ') : String(v ?? ''),
            );
          }
          const status = Number(res.statusCode) || 502;
          resolve({
            ok: status >= 200 && status < 300,
            status,
            headers: {
              get(name) {
                return hdrMap.get(String(name || '').toLowerCase()) ?? null;
              },
            },
            async arrayBuffer() {
              return rawBuf.buffer.slice(
                rawBuf.byteOffset,
                rawBuf.byteOffset + rawBuf.byteLength,
              );
            },
            async text() {
              const enc = hdrMap.get('content-encoding') || '';
              if (
                rawBuf.length >= 2 &&
                rawBuf[0] === 0x1f &&
                rawBuf[1] === 0x8b
              ) {
                return gunzipSync(rawBuf).toString('utf8');
              }
              if (
                rawBuf.length > 0 &&
                rawBuf[0] !== 0x7b &&
                rawBuf[0] !== 0x5b &&
                enc.includes('br')
              ) {
                return brotliDecompressSync(rawBuf).toString('utf8');
              }
              return rawBuf.toString('utf8');
            },
            async json() {
              return decodeMagicByteJsonBuffer(
                rawBuf,
                hdrMap.get('content-encoding') || '',
              );
            },
            body: { cancel: async () => {} },
          });
        });
      },
    );

    const isHttps = target.protocol === 'https:';
    req.on('socket', (sock) => {
      if (!sock) return;
      const pendingHandshake = isHttps
        ? sock.connecting || !sock.authorized
        : sock.connecting;
      if (!pendingHandshake) return;
      connectTimer = setTimeout(() => {
        const err = new Error(
          `TCP/TLS connect timeout after ${connectTimeoutMs}ms`,
        );
        err.name = 'TimeoutError';
        err.code = 'OLIV_TCP_CONNECT_TIMEOUT';
        err.connectTimedOut = true;
        sock.destroy(err);
        req.destroy(err);
        fail(err);
      }, connectTimeoutMs);
      connectTimer.unref?.();
      const onConnected = () => {
        if (connectTimer !== null) {
          clearTimeout(connectTimer);
          connectTimer = null;
        }
      };
      if (isHttps) {
        sock.once('secureConnect', onConnected);
      } else {
        sock.once('connect', onConnected);
      }
    });
    req.on('error', fail);
    signal?.addEventListener?.('abort', onAbort, { once: true });
    if (body !== null && body !== undefined) {
      req.write(body);
    }
    req.end();
  });
}

function isTcpConnectTimeoutError(err) {
  if (!err) return false;
  if (err.connectTimedOut === true) return true;
  const code = String(err.code || err.cause?.code || '').toUpperCase();
  return (
    code === 'OLIV_TCP_CONNECT_TIMEOUT' ||
    code === 'UND_ERR_CONNECT_TIMEOUT' ||
    code === 'ETIMEDOUT' ||
    code === 'EHOSTUNREACH' ||
    code === 'ENETUNREACH'
  );
}

/**
 * Build exact zero-whitespace Flightradar24 `feed.js` bounds query URL
 * (`bounds=north,south,west,east`, +/- 1.2 deg box around `(lat, lon)`).
 */
export function buildFr24BoundsFeedUrl(lat, lon) {
  const latNum = finiteNum(lat);
  const lonNum = finiteNum(lon);
  if (
    latNum === null ||
    lonNum === null ||
    Math.abs(latNum) > 90 ||
    Math.abs(lonNum) > 180
  ) {
    return null;
  }
  const north = Math.min(90, latNum + 1.2).toFixed(3);
  const south = Math.max(-90, latNum - 1.2).toFixed(3);
  const west = Math.max(-180, lonNum - 1.2).toFixed(3);
  const east = Math.min(180, lonNum + 1.2).toFixed(3);
  return `${FR24_FEED_URL}?bounds=${north},${south},${west},${east}&faa=1&satellite=1&mlat=1&flarm=1&adsb=1&gnd=1&air=1&vehicles=0&estimated=1&maxage=14400&gliders=1&stats=0`;
}

/**
 * Parse Flightradar24 `clickhandler/?version=1.5&flight=<id>` response into
 * chronological normalized points plus optional origin/destination codes.
 */
export function parseFr24ClickhandlerResponse(payload) {
  if (!payload || typeof payload !== 'object') {
    return { callsign: '', originCode: '', destCode: '', points: [] };
  }
  // Gracefully ignore `{ s: "..." }` challenge tokens
  if (
    typeof payload.s === 'string' &&
    !Array.isArray(payload.trail) &&
    !payload.identification
  ) {
    return {
      callsign: '',
      originCode: '',
      destCode: '',
      points: [],
      challengeToken: true,
    };
  }
  const callsign = sanitizeAircraftCallsign(
    payload.identification?.callsign ||
      payload.identification?.number?.default ||
      '',
  );
  const originCode = String(
    payload.airport?.origin?.code?.iata ||
      payload.airport?.origin?.code?.icao ||
      '',
  )
    .trim()
    .toUpperCase();
  const destCode = String(
    payload.airport?.destination?.code?.iata ||
      payload.airport?.destination?.code?.icao ||
      '',
  )
    .trim()
    .toUpperCase();
  const rawTrail = Array.isArray(payload.trail) ? payload.trail : [];
  const points = [];
  for (let i = 0; i < rawTrail.length; i += 1) {
    const row = rawTrail[i];
    if (!row || typeof row !== 'object') continue;
    const lat = finiteNum(row.lat);
    const lon = finiteNum(row.lng ?? row.lon);
    const ts = toEpochSec(row.ts ?? row.t);
    if (
      lat === null ||
      lon === null ||
      ts === null ||
      Math.abs(lat) > 90 ||
      Math.abs(lon) > 180 ||
      (lat === 0 && lon === 0)
    ) {
      continue;
    }
    const rawAltStr =
      typeof row.alt === 'string' ? row.alt.trim().toLowerCase() : '';
    const isGroundStr = rawAltStr === 'ground';
    const altFt = isGroundStr ? 0 : finiteNum(row.alt);
    const clampedAltFt = altFt !== null ? Math.max(0, Math.round(altFt)) : null;
    const baroAltM =
      clampedAltFt !== null
        ? Math.round(clampedAltFt * 0.3048 * 10) / 10
        : null;
    const altMeters = baroAltM !== null ? Math.round(baroAltM) : null;
    const speed = finiteNum(row.spd ?? row.speed);
    const heading = finiteNum(row.hd ?? row.heading ?? row.track);
    const isOnGround = Boolean(isGroundStr || (altFt !== null && altFt <= 50));
    points.push({
      t: ts,
      lat: Math.round(lat * 1e5) / 1e5,
      lon: Math.round(lon * 1e5) / 1e5,
      ...(altMeters !== null ? { altMeters } : {}),
      ...(baroAltM !== null ? { baroAltM } : {}),
      ...(clampedAltFt !== null ? { baroAltFt: clampedAltFt } : {}),
      ...(speed !== null ? { speed: Math.round(speed * 10) / 10 } : {}),
      ...(heading !== null ? { heading: Math.round(heading * 10) / 10 } : {}),
      ...(isOnGround ? { onGround: true } : {}),
      source: 'fr24_clickhandler',
    });
  }
  points.sort((a, b) => a.t - b.t);
  return {
    callsign,
    originCode,
    destCode,
    points: normalizeHistoricalBaroAltitudes(
      sliceCurrentFlightLeg(points, { maxGapSec: 4 * 3600 }),
    ),
  };
}

const defaultFr24PacerState = { lastRequestAtMs: 0 };

/**
 * Reset the shared FR24 `800 ms` request pacer state (primarily for tests).
 */
export function resetFr24PacerState() {
  defaultFr24PacerState.lastRequestAtMs = 0;
}

function defaultSleep(ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });
}

async function paceFr24Request({ pacerState, minSpacingMs, now, sleepImpl }) {
  const spacing = Math.max(0, Number(minSpacingMs) || 0);
  if (!pacerState || spacing <= 0) return 0;
  const tNow = now();
  const prev = Number(pacerState.lastRequestAtMs) || 0;
  let waitedMs = 0;
  if (prev > 0) {
    const elapsed = tNow - prev;
    if (elapsed >= 0 && elapsed < spacing) {
      waitedMs = spacing - elapsed;
      await sleepImpl(waitedMs);
    }
  }
  pacerState.lastRequestAtMs = now();
  return waitedMs;
}

/**
 * Stage 3.0.9 / 3.1 Gate 1A — Magic-byte-safe Flightradar24 `feed.js` ->
 * `clickhandler` flight history fetcher with:
 *  - `800 ms` minimum request spacing gate (`FR24_MIN_SPACING_MS`)
 *  - `45 s` soft backoff (`FR24_SOFT_429_COOLDOWN_MS`) on HTTP `429` or
 *    transient timeout, reserving `6 h` (`FR24_HARD_403_COOLDOWN_MS`) strictly
 *    for hard HTTP `403` WAF blocks
 *  - Bidirectional subsidiary (`QLK <-> QFA`, `VOZ <-> VARA`, `JTE`, `NWK`,
 *    `RXA <-> ZL`) and Oceania `VH-` GA (`UZY -> VH-UZY`) alias matching.
 */
export async function fetchFr24FlightTrack({
  icao24,
  callsign = '',
  registration = '',
  lat,
  lon,
  fetchImpl = (...args) => globalThis.fetch(...args),
  timeoutMs = FR24_TIMEOUT_MS,
  traceHostBreaker = null,
  now = () => Date.now(),
  minSpacingMs = FR24_MIN_SPACING_MS,
  pacerState = defaultFr24PacerState,
  sleepImpl = defaultSleep,
} = {}) {
  const upperHex = String(icao24 || '')
    .trim()
    .toUpperCase();
  const callsignCandidates = new Set(
    expandFr24CallsignCandidates(callsign, { lat, lon, registration }),
  );
  if (!upperHex || traceHostBreaker?.isOpen?.(FR24_HOST_KEY, now())) {
    return {
      callsign: '',
      originCode: '',
      destCode: '',
      points: [],
      circuitBroken: Boolean(traceHostBreaker?.isOpen?.(FR24_HOST_KEY, now())),
    };
  }
  const feedUrl = buildFr24BoundsFeedUrl(lat, lon);
  if (!feedUrl) {
    return { callsign: '', originCode: '', destCode: '', points: [] };
  }
  const headers = {
    'User-Agent': BROWSER_CHROME_USER_AGENT,
    Accept: 'application/json, text/javascript, */*; q=0.01',
    Origin: 'https://www.flightradar24.com',
    Referer: 'https://www.flightradar24.com/',
  };
  let totalWaitedMs = 0;
  try {
    totalWaitedMs += await paceFr24Request({
      pacerState,
      minSpacingMs,
      now,
      sleepImpl,
    });
    const feedSignal = AbortSignal.timeout(timeoutMs);
    const feedResp = await fetchImpl(feedUrl, {
      method: 'GET',
      headers,
      signal: feedSignal,
    });
    if (feedResp.status === 403 || feedResp.status === 429) {
      const isHard403 = feedResp.status === 403;
      const backoffMs = isHard403
        ? FR24_HARD_403_COOLDOWN_MS
        : FR24_SOFT_429_COOLDOWN_MS;
      traceHostBreaker?.trip?.(
        FR24_HOST_KEY,
        feedResp.status,
        backoffMs,
        now(),
      );
      void feedResp.body?.cancel?.().catch?.(() => {});
      return {
        callsign: '',
        originCode: '',
        destCode: '',
        points: [],
        circuitBroken: true,
        hardBlocked: isHard403,
        softBackoff: !isHard403,
        backoffMs,
        waitedMs: totalWaitedMs,
      };
    }
    if (!feedResp.ok) {
      void feedResp.body?.cancel?.().catch?.(() => {});
      return {
        callsign: '',
        originCode: '',
        destCode: '',
        points: [],
        waitedMs: totalWaitedMs,
      };
    }
    const feedJson = await readResponseJsonMagicSafe(
      feedResp,
      MAX_UPSTREAM_TRACK_BYTES,
      feedSignal,
    );
    if (
      !feedJson ||
      typeof feedJson !== 'object' ||
      (typeof feedJson.s === 'string' && Object.keys(feedJson).length <= 2)
    ) {
      return {
        callsign: '',
        originCode: '',
        destCode: '',
        points: [],
        waitedMs: totalWaitedMs,
      };
    }

    let fr24Id = '';
    const matchToken = (rawVal) => {
      if (callsignCandidates.size === 0) return false;
      const rawUpper = sanitizeAircraftCallsign(rawVal);
      if (!rawUpper) return false;
      if (callsignCandidates.has(rawUpper)) return true;
      const compact = rawUpper.replace(/[^A-Z0-9]/g, '');
      return Boolean(compact && callsignCandidates.has(compact));
    };
    for (const [k, v] of Object.entries(feedJson)) {
      if (!Array.isArray(v) || v.length < 4) continue;
      const rowHex = String(v[0] || '')
        .trim()
        .toUpperCase();
      if (
        (rowHex && rowHex === upperHex) ||
        matchToken(v[16]) ||
        matchToken(v[13]) ||
        matchToken(v[9])
      ) {
        fr24Id = String(k).trim();
        break;
      }
    }
    if (!fr24Id) {
      return {
        callsign: '',
        originCode: '',
        destCode: '',
        points: [],
        waitedMs: totalWaitedMs,
      };
    }

    totalWaitedMs += await paceFr24Request({
      pacerState,
      minSpacingMs,
      now,
      sleepImpl,
    });
    const clickUrl = `${FR24_CLICKHANDLER_URL}?version=1.5&flight=${encodeURIComponent(fr24Id)}`;
    const clickSignal = AbortSignal.timeout(timeoutMs);
    const clickResp = await fetchImpl(clickUrl, {
      method: 'GET',
      headers,
      signal: clickSignal,
    });
    if (clickResp.status === 403 || clickResp.status === 429) {
      const isHard403 = clickResp.status === 403;
      const backoffMs = isHard403
        ? FR24_HARD_403_COOLDOWN_MS
        : FR24_SOFT_429_COOLDOWN_MS;
      traceHostBreaker?.trip?.(
        FR24_HOST_KEY,
        clickResp.status,
        backoffMs,
        now(),
      );
      void clickResp.body?.cancel?.().catch?.(() => {});
      return {
        callsign: '',
        originCode: '',
        destCode: '',
        points: [],
        circuitBroken: true,
        hardBlocked: isHard403,
        softBackoff: !isHard403,
        backoffMs,
        waitedMs: totalWaitedMs,
      };
    }
    if (!clickResp.ok) {
      void clickResp.body?.cancel?.().catch?.(() => {});
      return {
        callsign: '',
        originCode: '',
        destCode: '',
        points: [],
        waitedMs: totalWaitedMs,
      };
    }
    const clickJson = await readResponseJsonMagicSafe(
      clickResp,
      MAX_UPSTREAM_TRACK_BYTES,
      clickSignal,
    );
    return {
      ...parseFr24ClickhandlerResponse(clickJson),
      fr24Id,
      waitedMs: totalWaitedMs,
    };
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      traceHostBreaker?.trip?.(
        FR24_HOST_KEY,
        504,
        FR24_SOFT_429_COOLDOWN_MS,
        now(),
      );
      return {
        callsign: '',
        originCode: '',
        destCode: '',
        points: [],
        circuitBroken: true,
        hardBlocked: false,
        softBackoff: true,
        timedOut: true,
        backoffMs: FR24_SOFT_429_COOLDOWN_MS,
        waitedMs: totalWaitedMs,
      };
    }
    return {
      callsign: '',
      originCode: '',
      destCode: '',
      points: [],
      waitedMs: totalWaitedMs,
    };
  }
}

/**
 * Stage 3.0.7 / 3.0.8 / 3.0.9 — Unified OpenSky OAuth2 Client-Credentials TokenManager:
 *  - `.trim()`s `OPENSKY_CLIENT_ID` & `OPENSKY_CLIENT_SECRET` and sends strict
 *    `application/x-www-form-urlencoded` `URLSearchParams` to
 *    `auth.opensky-network.org/.../openid-connect/token` (`10,000 ms` total timeout,
 *    `1,800 ms` TCP connect fast-fail via `fastFailHttpsFetch`, 1 automatic retry
 *    after `900 ms` on `500/502/503/504`).
 *  - Caches minted Bearer tokens (`28m` / `expires_in - 120s`) in BOTH memory
 *    AND Upstash Redis (`oliv:opensky:oauth_token`), shared across
 *    `/api/oliv/tracks/aircraft`, `/api/flights/track`, and `/api/opensky-track`.
 */
export function createOpenSkyOAuthTokenManager({
  fetchImpl = null,
  timeoutMs = OPENSKY_OAUTH_TIMEOUT_MS,
  connectTimeoutMs = OPENSKY_TCP_CONNECT_TIMEOUT_MS,
  retryDelayMs = OPENSKY_OAUTH_RETRY_DELAY_MS,
  upstashTrackStore = null,
  now = () => Date.now(),
  sleep = (ms) =>
    new Promise((resolve) => {
      const t = setTimeout(resolve, ms);
      t.unref?.();
    }),
} = {}) {
  const activeFetch =
    typeof fetchImpl === 'function'
      ? fetchImpl
      : (url, init = {}) =>
          fastFailHttpsFetch(url, { ...init, connectTimeoutMs });
  let cached = null; // { clientId, token, expiresAt }
  let inFlight = null;

  function invalidate() {
    cached = null;
  }

  function hasWarmToken(currentEnv = process.env, nowMs = now()) {
    const clientId = sanitizeEnvSecret(currentEnv?.OPENSKY_CLIENT_ID).trim();
    if (!clientId || !cached) return false;
    return cached.clientId === clientId && cached.expiresAt > nowMs;
  }

  function getCachedStatus(nowMs = now()) {
    if (!cached || cached.expiresAt <= nowMs) {
      return { hasValidToken: false, remainingSec: 0 };
    }
    return {
      hasValidToken: true,
      remainingSec: Math.max(0, Math.round((cached.expiresAt - nowMs) / 1000)),
    };
  }

  async function getToken(
    currentEnv = process.env,
    { forceRefresh = false, timeoutOverrideMs = null } = {},
  ) {
    const clientId = sanitizeEnvSecret(currentEnv?.OPENSKY_CLIENT_ID).trim();
    const clientSecret = sanitizeEnvSecret(
      currentEnv?.OPENSKY_CLIENT_SECRET,
    ).trim();
    if (!clientId || !clientSecret) {
      return { token: null, status: null, timedOut: false, configured: false };
    }
    const nowMs = now();
    if (
      !forceRefresh &&
      cached &&
      cached.clientId === clientId &&
      cached.expiresAt > nowMs
    ) {
      return {
        token: cached.token,
        status: 200,
        timedOut: false,
        configured: true,
        cached: true,
        fromUpstash: false,
      };
    }
    if (inFlight && inFlight.clientId === clientId) {
      return inFlight.promise;
    }
    const effectiveTimeoutMs =
      Number.isFinite(timeoutOverrideMs) && timeoutOverrideMs > 0
        ? timeoutOverrideMs
        : timeoutMs;
    const run = (async () => {
      try {
        // Hydrate from Upstash Redis (`oliv:opensky:oauth_token`) before minting
        if (
          !forceRefresh &&
          upstashTrackStore?.isEnabled?.() &&
          typeof upstashTrackStore.getOAuthToken === 'function'
        ) {
          try {
            const remote = await upstashTrackStore.getOAuthToken(
              OPENSKY_OAUTH_UPSTASH_KEY,
            );
            if (
              remote &&
              remote.clientId === clientId &&
              typeof remote.token === 'string' &&
              remote.token.trim() &&
              Number.isFinite(Number(remote.expiresAt)) &&
              Number(remote.expiresAt) > now()
            ) {
              cached = {
                clientId,
                token: remote.token.trim(),
                expiresAt: Number(remote.expiresAt),
              };
              return {
                token: cached.token,
                status: 200,
                timedOut: false,
                configured: true,
                cached: true,
                fromUpstash: true,
              };
            }
          } catch {
            /* fail-open to live OAuth2 mint */
          }
        }

        const formBody = new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: clientId,
          client_secret: clientSecret,
        }).toString();

        const isRetryable5xx = (code) =>
          code === 500 || code === 502 || code === 503 || code === 504;

        let res = null;
        let lastStatus = 502;
        let retried = false;
        for (let attempt = 0; attempt < 2; attempt += 1) {
          const signal = AbortSignal.timeout(effectiveTimeoutMs);
          res = await activeFetch(OPENSKY_OAUTH_TOKEN_URL, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded',
              Accept: 'application/json',
              'User-Agent': TRACK_USER_AGENT,
            },
            signal,
            body: formBody,
          });
          if (res && res.ok) {
            const data = await readResponseJsonCapped(res, 64 * 1024, signal);
            const token =
              typeof data?.access_token === 'string' && data.access_token.trim()
                ? data.access_token.trim()
                : null;
            if (!token) {
              return {
                token: null,
                status: 502,
                timedOut: false,
                configured: true,
                cached: false,
                retried,
              };
            }
            const expiresIn = Number(data?.expires_in);
            const rawSec =
              Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 1800;
            const effectiveTtlSec = Math.max(30, rawSec - 120);
            const expiresAt = now() + effectiveTtlSec * 1000;
            cached = {
              clientId,
              token,
              expiresAt,
            };
            if (
              upstashTrackStore?.isEnabled?.() &&
              typeof upstashTrackStore.setOAuthToken === 'function'
            ) {
              void Promise.resolve(
                upstashTrackStore.setOAuthToken(
                  { clientId, token, expiresAt },
                  effectiveTtlSec,
                  OPENSKY_OAUTH_UPSTASH_KEY,
                ),
              ).catch(() => {});
            }
            return {
              token,
              status: 200,
              timedOut: false,
              configured: true,
              cached: false,
              fromUpstash: false,
              retried,
              ttlSeconds: effectiveTtlSec,
            };
          }
          lastStatus = Number(res?.status) || 502;
          void res?.body?.cancel?.().catch?.(() => {});
          if (attempt === 0 && isRetryable5xx(lastStatus)) {
            retried = true;
            if (retryDelayMs > 0) await sleep(retryDelayMs);
            continue;
          }
          break;
        }
        return {
          token: null,
          status: lastStatus,
          timedOut: false,
          configured: true,
          cached: false,
          retried,
        };
      } catch (err) {
        const connectTimedOut = isTcpConnectTimeoutError(err);
        const timedOut =
          connectTimedOut ||
          err?.name === 'TimeoutError' ||
          err?.name === 'AbortError';
        return {
          token: null,
          status: timedOut ? 504 : 502,
          timedOut,
          connectTimedOut,
          configured: true,
          cached: false,
        };
      } finally {
        if (inFlight && inFlight.clientId === clientId) {
          inFlight = null;
        }
      }
    })();
    inFlight = { clientId, promise: run };
    return run;
  }

  function warmUp(currentEnv = process.env) {
    const clientId = sanitizeEnvSecret(currentEnv?.OPENSKY_CLIENT_ID);
    const clientSecret = sanitizeEnvSecret(currentEnv?.OPENSKY_CLIENT_SECRET);
    if (!clientId || !clientSecret) return Promise.resolve(null);
    if (hasWarmToken(currentEnv)) return Promise.resolve(cached.token);
    return getToken(currentEnv).catch(() => null);
  }

  return {
    getToken,
    hasWarmToken,
    warmUp,
    invalidate,
    getCachedStatus,
  };
}

/**
 * Stage 3.0.6 / 3.0.9 — Independent OpenSky `/api/tracks/all` Circuit Breaker:
 * Completely decoupled from `/api/flights` (`/states/*`) because OpenSky bills
 * `/tracks/*` from an independent credit bucket. Trips for `10 minutes` on HTTP
 * `401`/`403`/`429` or `2` consecutive timeouts, and immediately trips for `6h`
 * (`CLOUD_IP_FIREWALLED`) on a `1,800 ms` TCP SYN blackhole connect timeout.
 */
export function createOpenSkyTracksBreaker({
  cooldownMs = OPENSKY_TRACKS_BREAKER_COOLDOWN_MS,
  consecutiveTimeoutLimit = OPENSKY_TRACKS_CONSECUTIVE_TIMEOUT_LIMIT,
  cloudFirewalledCooldownMs = CLOUD_IP_FIREWALLED_COOLDOWN_MS,
  now = () => Date.now(),
} = {}) {
  let openUntilMs = 0;
  let lastReason = null;
  let lastStatus = null;
  let consecutiveTimeouts = 0;
  let tripCount = 0;
  let cloudIpFirewalled = false;

  function isOpen(nowMs = now()) {
    return openUntilMs > nowMs;
  }

  function trip(
    reason = 'opensky_tracks_error',
    status = 504,
    customCooldownMs = cooldownMs,
    nowMs = now(),
  ) {
    const dur =
      Number.isFinite(customCooldownMs) && customCooldownMs > 0
        ? customCooldownMs
        : cooldownMs;
    openUntilMs = Math.max(openUntilMs, nowMs + dur);
    lastReason = String(reason || 'opensky_tracks_error');
    lastStatus = Number.isFinite(Number(status)) ? Number(status) : null;
    if (lastReason === 'CLOUD_IP_FIREWALLED') {
      cloudIpFirewalled = true;
    }
    tripCount += 1;
    return openUntilMs;
  }

  function recordCloudIpFirewalled(
    reason = 'CLOUD_IP_FIREWALLED',
    nowMs = now(),
  ) {
    cloudIpFirewalled = true;
    consecutiveTimeouts += 1;
    return trip(reason, 504, cloudFirewalledCooldownMs, nowMs);
  }

  function recordSuccess() {
    consecutiveTimeouts = 0;
    cloudIpFirewalled = false;
  }

  function recordHttpStatus(status, reason = '', nowMs = now()) {
    consecutiveTimeouts = 0;
    const code = Number(status);
    if (code === 401 || code === 403 || code === 429) {
      trip(reason || `opensky_tracks_http_${code}`, code, cooldownMs, nowMs);
      return true;
    }
    return false;
  }

  function recordTimeout(reason = 'opensky_tracks_timeout', nowMs = now()) {
    consecutiveTimeouts += 1;
    if (consecutiveTimeouts >= consecutiveTimeoutLimit) {
      trip(reason, 504, cooldownMs, nowMs);
      return true;
    }
    return false;
  }

  function getStatus(nowMs = now()) {
    const remainingMs = Math.max(0, openUntilMs - nowMs);
    return {
      open: remainingMs > 0,
      remainingMs,
      cooldownMs,
      cloudIpFirewalled: cloudIpFirewalled && remainingMs > 0,
      consecutiveTimeouts,
      consecutiveTimeoutLimit,
      reason: lastReason,
      lastReason,
      lastStatus,
      tripCount,
    };
  }

  function reset() {
    openUntilMs = 0;
    lastReason = null;
    lastStatus = null;
    consecutiveTimeouts = 0;
    tripCount = 0;
    cloudIpFirewalled = false;
  }

  return {
    isOpen,
    trip,
    recordCloudIpFirewalled,
    recordSuccess,
    recordHttpStatus,
    recordTimeout,
    getStatus,
    reset,
  };
}

/**
 * Parse OpenSky `/api/tracks/all` payload (`{ icao24, callsign, path: [[time, lat, lon, baro_altitude, true_track, on_ground], ...] }`)
 * into normalized current-leg breadcrumbs.
 */
export function parseOpenSkyTrackResponse(payload) {
  if (!payload || typeof payload !== 'object') {
    return { callsign: '', points: [] };
  }
  const callsign = sanitizeAircraftCallsign(payload.callsign);
  const rawOpenSky = [];
  if (Array.isArray(payload.path)) {
    for (let i = 0; i < payload.path.length; i += 1) {
      const pt = normalizeTrackPoint(payload.path[i], 'opensky');
      if (pt) rawOpenSky.push(pt);
    }
  }
  return {
    callsign,
    points: sliceCurrentFlightLeg(rawOpenSky),
  };
}

/**
 * Create the authenticated `/api/oliv/tracks/*` middleware handling on-demand
 * aircraft takeoff trails (`/aircraft?icao24=...`) and vessel departure wakes
 * (`/vessel?mmsi=...`).
 */
export function createCraftTracksMiddleware({
  env = () => process.env,
  fetchImpl = null,
  resolveOpenSkyToken = null,
  timeoutMs = TRACK_UPSTREAM_TIMEOUT_MS,
  traceTimeoutMs = TRACE_SHARD_TIMEOUT_MS,
  waterfallInteractiveCapMs = FLIGHT_WATERFALL_INTERACTIVE_CAP_MS,
  waterfallBackgroundCapMs = FLIGHT_WATERFALL_BACKGROUND_CAP_MS,
  edgeRelayTimeoutMs = EDGE_RELAY_TIMEOUT_MS,
  tar1090TimeoutMs = TAR1090_CASCADE_TIMEOUT_MS,
  fr24TimeoutMs = FR24_TIMEOUT_MS,
  openSkyConnectTimeoutMs = OPENSKY_TCP_CONNECT_TIMEOUT_MS,
  openSkyOAuthTimeoutMs = OPENSKY_OAUTH_TIMEOUT_MS,
  openSkyTimeoutMs = OPENSKY_TRACK_TIMEOUT_MS,
  openSkyInteractiveBudgetMs = OPENSKY_INTERACTIVE_TAP_BUDGET_MS,
  openSkyColdWaitMs = OPENSKY_COLD_FAST_WAIT_MS,
  openSkyColdFastWaitMs = null,
  enableFr24 = null,
  routeTimeoutMs = ROUTE_LOOKUP_TIMEOUT_MS,
  now = () => Date.now(),
  maxEntries = TRACK_CACHE_MAX_ENTRIES,
  maxBytes = TRACK_CACHE_MAX_BYTES,
  ttlMs = TRACK_CACHE_TTL_MS,
  vesselTtlMs = VESSEL_TRACK_CACHE_TTL_MS,
  getFlightRollingTrack = null,
  getVesselRollingTrack = null,
  getVesselRollingMeta = null,
  openSkyBreaker = null,
  openSkyTracksBreaker = null,
  openSkyTokenManager = null,
  upstashTrackStore = null,
  traceHostBreaker = null,
  routeHostBreaker = null,
  adsbFiSerializer = null,
  openWatersTrackGuard = null,
  trackRecorder = null,
  auSweeper = null,
} = {}) {
  const hasCustomFetch = typeof fetchImpl === 'function';
  const activeFetch = hasCustomFetch
    ? fetchImpl
    : (...args) => globalThis.fetch(...args);

  // Stage 3.0.9 Fast-Fail OpenSky Fetch: enforces a strict 1,800 ms TCP connect
  // timeout (node:https socket connect timer in production; connect race on
  // injected test mocks) so GCP/AWS SYN blackholes fail in < 2.2s instead of 10s.
  const openSkyFetch = async (url, init = {}) => {
    const effConnectMs = Math.max(
      150,
      Math.min(
        Number(openSkyConnectTimeoutMs) || OPENSKY_TCP_CONNECT_TIMEOUT_MS,
        Number(openSkyTimeoutMs) || OPENSKY_TRACK_TIMEOUT_MS,
      ),
    );
    if (!hasCustomFetch) {
      return fastFailHttpsFetch(url, {
        ...init,
        connectTimeoutMs: effConnectMs,
      });
    }
    let connectTimer = null;
    const connectRace = new Promise((_, reject) => {
      connectTimer = setTimeout(() => {
        const err = new Error(
          `OpenSky TCP connect timeout (${effConnectMs}ms)`,
        );
        err.name = 'TimeoutError';
        err.code = 'OLIV_TCP_CONNECT_TIMEOUT';
        err.connectTimedOut = true;
        reject(err);
      }, effConnectMs);
      connectTimer.unref?.();
    });
    try {
      return await Promise.race([activeFetch(url, init), connectRace]);
    } finally {
      if (connectTimer !== null) clearTimeout(connectTimer);
    }
  };

  // Stage 3.0.6 / 3.0.7 / 3.0.9: Independent OpenSky `/tracks/*` circuit breaker
  const effectiveOpenSkyBreaker =
    openSkyTracksBreaker ||
    openSkyBreaker ||
    createOpenSkyTracksBreaker({
      cooldownMs: OPENSKY_TRACKS_BREAKER_COOLDOWN_MS,
      consecutiveTimeoutLimit: OPENSKY_TRACKS_CONSECUTIVE_TIMEOUT_LIMIT,
      now,
    });

  const effectiveTokenManager =
    openSkyTokenManager ||
    createOpenSkyOAuthTokenManager({
      fetchImpl: hasCustomFetch ? openSkyFetch : null,
      timeoutMs: openSkyOAuthTimeoutMs,
      connectTimeoutMs: openSkyConnectTimeoutMs,
      upstashTrackStore,
      now,
    });

  const openSkyInFlight = new Map();
  const waterfallInFlight = new Map();
  let unauthParkedUntilMs = 0;

  const effectiveTraceBreaker =
    traceHostBreaker ||
    createHostCooldownBreaker({ cooldownMs: WATERFALL_HOST_COOLDOWN_MS, now });

  const effectiveRouteBreaker =
    routeHostBreaker ||
    createHostCooldownBreaker({ cooldownMs: TRACE_HOST_403_COOLDOWN_MS, now });

  const effectiveOpenWatersTrackGuard =
    openWatersTrackGuard ||
    createOpenWatersTrackGuard({
      cacheTtlMs: vesselTtlMs,
      now,
    });

  const responseCache = createBoundedTrackCache({
    maxEntries,
    maxBytes,
    ttlMs,
    now,
  });

  const openSkyTrackCache = createBoundedTrackCache({
    maxEntries: 256,
    maxBytes: 4 * 1024 * 1024,
    ttlMs: OPENSKY_TRACK_CACHE_TTL_MS,
    now,
  });

  const routeCache = createBoundedTrackCache({
    maxEntries: 512,
    maxBytes: 2 * 1024 * 1024,
    ttlMs: CALLSIGN_ROUTE_CACHE_TTL_MS,
    now,
  });

  function recordOpenSkyCloudFirewalled(reason = 'CLOUD_IP_FIREWALLED') {
    if (
      typeof effectiveOpenSkyBreaker?.recordCloudIpFirewalled === 'function'
    ) {
      effectiveOpenSkyBreaker.recordCloudIpFirewalled(reason, now());
    } else {
      effectiveOpenSkyBreaker?.trip?.(
        reason,
        504,
        CLOUD_IP_FIREWALLED_COOLDOWN_MS,
        now(),
      );
    }
  }

  function recordOpenSkyTimeout(reason, connectTimedOut = false) {
    if (connectTimedOut) {
      recordOpenSkyCloudFirewalled('CLOUD_IP_FIREWALLED');
      return;
    }
    if (typeof effectiveOpenSkyBreaker?.recordTimeout === 'function') {
      effectiveOpenSkyBreaker.recordTimeout(reason, now());
    } else {
      effectiveOpenSkyBreaker?.trip?.(
        reason,
        504,
        OPENSKY_SHARED_COOLDOWN_MS,
        now(),
      );
    }
  }

  function recordOpenSkyHttpError(status, reason) {
    if (typeof effectiveOpenSkyBreaker?.recordHttpStatus === 'function') {
      effectiveOpenSkyBreaker.recordHttpStatus(status, reason, now());
    } else if (status === 401 || status === 403 || status === 429) {
      effectiveOpenSkyBreaker?.trip?.(
        reason,
        status,
        OPENSKY_SHARED_COOLDOWN_MS,
        now(),
      );
    }
  }

  function isFr24Allowed(currentEnv) {
    if (enableFr24 === true) return true;
    if (enableFr24 === false) return false;
    if (currentEnv?.OLIV_ENABLE_FR24 === '1') return true;
    if (currentEnv?.OLIV_ENABLE_FR24 === '0') return false;
    if (hasCustomFetch) return true;
    if (currentEnv?.OLIV_STATELESS_NO_CACHE === '1') return false;
    if (process.env.NODE_ENV === 'test' || process.env.NODE_TEST_CONTEXT) {
      return false;
    }
    return true;
  }

  async function resolveActiveOpenSkyToken(currentEnv) {
    if (effectiveOpenSkyBreaker?.isOpen?.(now())) {
      return {
        token: null,
        status: null,
        timedOut: false,
        connectTimedOut: false,
        configured: true,
        breakerOpen: true,
      };
    }
    if (typeof resolveOpenSkyToken === 'function') {
      const TIMED_OUT = Symbol('opensky_token_timeout');
      const token = await Promise.race([
        resolveOpenSkyToken(currentEnv),
        new Promise((resolve) =>
          setTimeout(() => resolve(TIMED_OUT), openSkyTimeoutMs).unref?.(),
        ),
      ]);
      if (token === TIMED_OUT) {
        recordOpenSkyTimeout('opensky_oauth_timeout');
        return {
          token: null,
          status: 504,
          timedOut: true,
          connectTimedOut: false,
          configured: true,
          breakerOpen: false,
        };
      }
      return {
        token: token || null,
        status: token ? 200 : null,
        timedOut: false,
        connectTimedOut: false,
        configured: true,
        breakerOpen: false,
      };
    }
    const tokenRes = await effectiveTokenManager.getToken(currentEnv);
    if (!tokenRes.configured) {
      return {
        token: null,
        status: null,
        timedOut: false,
        connectTimedOut: false,
        configured: false,
        breakerOpen: false,
      };
    }
    if (tokenRes.token) {
      return {
        token: tokenRes.token,
        status: 200,
        timedOut: false,
        connectTimedOut: false,
        configured: true,
        breakerOpen: false,
      };
    }
    if (tokenRes.connectTimedOut) {
      recordOpenSkyCloudFirewalled('CLOUD_IP_FIREWALLED');
    } else if (tokenRes.timedOut) {
      recordOpenSkyTimeout(
        'opensky_oauth_timeout',
        isCloudRunEnvironment(currentEnv),
      );
    } else if (tokenRes.status) {
      recordOpenSkyHttpError(
        tokenRes.status,
        `opensky_oauth_http_${tokenRes.status}`,
      );
    }
    return {
      token: null,
      status: tokenRes.status ?? null,
      timedOut: Boolean(tokenRes.timedOut),
      connectTimedOut: Boolean(tokenRes.connectTimedOut),
      configured: true,
      breakerOpen: Boolean(effectiveOpenSkyBreaker?.isOpen?.(now())),
    };
  }

  async function fetchTar1090TraceShards(
    icao24,
    baseUrl,
    sourceTag,
    currentEnv = null,
    { originOverride = '', hostTimeoutMs = null } = {},
  ) {
    let hostKey = sourceTag;
    let origin = originOverride;
    try {
      const parsed = new URL(baseUrl);
      hostKey = parsed.hostname.toLowerCase();
      if (!origin) origin = parsed.origin;
    } catch {
      /* fallback host key */
    }
    if (effectiveTraceBreaker?.isOpen?.(hostKey, now())) {
      return { callsign: '', points: [], circuitBroken: true };
    }

    const shardTimeout = Math.min(
      timeoutMs,
      Number.isFinite(hostTimeoutMs) && hostTimeoutMs > 0
        ? hostTimeoutMs
        : Math.min(traceTimeoutMs, tar1090TimeoutMs),
    );
    const lowerHex = String(icao24 || '')
      .trim()
      .toLowerCase();
    const last2 = lowerHex.slice(-2);
    const activeEnv = currentEnv || env() || {};
    const hasEdgeRelay = Boolean(
      sanitizeEnvSecret(activeEnv?.OLIV_EDGE_TRACE_RELAY_URL),
    );
    const isAdsbLolLegacy = baseUrl === GLOBE_ADSB_LOL_TRACES_BASE;
    // Stage 3.0.9: On active tar1090 cascade hosts (`globe.adsb.fi`,
    // `globe.theairtraffic.com`, `globe.airplanes.live`), ALWAYS fetch BOTH
    // `trace_full_<hex>.json` AND `trace_recent_<hex>.json` concurrently so the
    // most recent 30–60 minutes are never missing. On retired `globe.adsb.lol`,
    // keep skipping `trace_full` when `OLIV_EDGE_TRACE_RELAY_URL` is unset.
    const urls = isAdsbLolLegacy
      ? hasEdgeRelay
        ? [
            `${baseUrl}/${encodeURIComponent(last2)}/${encodeURIComponent(lowerHex)}.json`,
            `${baseUrl}/${encodeURIComponent(last2)}/trace_recent_${encodeURIComponent(lowerHex)}.json`,
            `${baseUrl}/${encodeURIComponent(last2)}/trace_full_${encodeURIComponent(lowerHex)}.json`,
          ]
        : [
            `${baseUrl}/${encodeURIComponent(last2)}/${encodeURIComponent(lowerHex)}.json`,
            `${baseUrl}/${encodeURIComponent(last2)}/trace_recent_${encodeURIComponent(lowerHex)}.json`,
          ]
      : [
          `${baseUrl}/${encodeURIComponent(last2)}/trace_full_${encodeURIComponent(lowerHex)}.json`,
          `${baseUrl}/${encodeURIComponent(last2)}/trace_recent_${encodeURIComponent(lowerHex)}.json`,
        ];

    const cooldownDur = isAdsbLolLegacy
      ? Math.max(TRACE_HOST_403_COOLDOWN_MS, GLOBE_ADSB_LOL_403_COOLDOWN_MS)
      : WATERFALL_HOST_COOLDOWN_MS;
    const headers = isAdsbLolLegacy
      ? {
          Accept: 'application/json',
          'Accept-Encoding': 'gzip, br',
          'User-Agent': TRACK_USER_AGENT,
        }
      : {
          Accept: 'application/json, */*; q=0.1',
          'Accept-Encoding': 'gzip, br',
          'User-Agent': BROWSER_CHROME_USER_AGENT,
          ...(origin ? { Referer: `${origin}/` } : {}),
        };

    let callsign = '';
    const collected = [];
    const results = await Promise.allSettled(
      urls.map(async (url) => {
        try {
          const signal = AbortSignal.timeout(shardTimeout);
          const resp = await activeFetch(url, {
            headers,
            signal,
          });
          if (!resp.ok) {
            if (resp.status === 403 || resp.status === 429) {
              effectiveTraceBreaker?.trip?.(
                hostKey,
                resp.status,
                cooldownDur,
                now(),
              );
            }
            void resp.body?.cancel?.().catch?.(() => {});
            return null;
          }
          const raw = await readResponseJsonMagicSafe(
            resp,
            MAX_UPSTREAM_TRACK_BYTES,
            signal,
          );
          return parseAdsbAircraftTrace(raw, sourceTag);
        } catch (err) {
          if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
            effectiveTraceBreaker?.trip?.(hostKey, 504, cooldownDur, now());
          }
          return null;
        }
      }),
    );
    for (const outcome of results) {
      if (outcome.status !== 'fulfilled' || !outcome.value) continue;
      const cleanCs = sanitizeAircraftCallsign(outcome.value.callsign);
      if (!callsign && cleanCs) {
        callsign = cleanCs;
      }
      if (outcome.value.points.length > 0) {
        collected.push(outcome.value.points);
      }
    }
    const merged = mergeChronologicalTrackPoints(collected);
    const currentLeg = sliceCurrentFlightLeg(merged);
    return { callsign, points: currentLeg, circuitBroken: false };
  }

  async function fetchOpenSkyFullTrack(icao24, currentEnv) {
    const cleanHex = String(icao24 || '')
      .trim()
      .toLowerCase();
    const hasOpenSkyCreds = Boolean(
      sanitizeEnvSecret(currentEnv?.OPENSKY_CLIENT_ID) &&
      sanitizeEnvSecret(currentEnv?.OPENSKY_CLIENT_SECRET),
    );
    if (!hasOpenSkyCreds && typeof resolveOpenSkyToken !== 'function') {
      return {
        callsign: '',
        points: [],
        skippedByBreaker: false,
        cloudIpFirewalled: Boolean(
          effectiveOpenSkyBreaker?.getStatus?.(now())?.cloudIpFirewalled,
        ),
        fromCache: false,
      };
    }
    const cached = openSkyTrackCache.get(cleanHex);
    if (cached) {
      return {
        callsign: cached.callsign || '',
        points: Array.isArray(cached.points) ? cached.points : [],
        skippedByBreaker: false,
        cloudIpFirewalled: false,
        fromCache: true,
      };
    }
    if (effectiveOpenSkyBreaker?.isOpen?.(now())) {
      return {
        callsign: '',
        points: [],
        skippedByBreaker: true,
        cloudIpFirewalled: Boolean(
          effectiveOpenSkyBreaker?.getStatus?.(now())?.cloudIpFirewalled,
        ),
        fromCache: false,
      };
    }
    const existingFlight = openSkyInFlight.get(cleanHex);
    if (existingFlight) return existingFlight;

    const run = (async () => {
      try {
        const tokenInfo = await resolveActiveOpenSkyToken(currentEnv);
        const url = `${OPENSKY_TRACKS_URL}?icao24=${encodeURIComponent(cleanHex)}&time=0`;
        if (!tokenInfo?.token) {
          // Stage 3.0.8: If OAuth token minting fails with 5xx (and NOT TCP firewalled),
          // try unauthenticated `/api/tracks/all` ONCE (`3,500 ms` total / `1,800 ms`
          // TCP connect timeout), parking unauthenticated fallback for `6h` on 401/403.
          const isOauth5xx =
            !tokenInfo?.connectTimedOut &&
            Number.isFinite(Number(tokenInfo?.status)) &&
            Number(tokenInfo.status) >= 500 &&
            Number(tokenInfo.status) < 600;
          if (
            isOauth5xx &&
            !tokenInfo.breakerOpen &&
            !effectiveOpenSkyBreaker?.isOpen?.(now()) &&
            now() >= unauthParkedUntilMs
          ) {
            try {
              const unauthSignal = AbortSignal.timeout(
                Math.min(openSkyTimeoutMs, OPENSKY_UNAUTH_TIMEOUT_MS),
              );
              const unauthResp = await openSkyFetch(url, {
                headers: {
                  Accept: 'application/json',
                  'Accept-Encoding': 'gzip, br',
                  'User-Agent': TRACK_USER_AGENT,
                },
                signal: unauthSignal,
              });
              if (unauthResp.ok) {
                effectiveOpenSkyBreaker?.recordSuccess?.();
                const raw = await readResponseJsonMagicSafe(
                  unauthResp,
                  MAX_UPSTREAM_TRACK_BYTES,
                  unauthSignal,
                );
                const parsed = parseOpenSkyTrackResponse(raw);
                openSkyTrackCache.set(
                  cleanHex,
                  parsed,
                  OPENSKY_TRACK_CACHE_TTL_MS,
                );
                if (parsed.points.length > 0) {
                  trackRecorder?.recordFlightTrackPoints?.(
                    cleanHex,
                    parsed.callsign,
                    parsed.points,
                    now(),
                  );
                  responseCache.deletePrefix(`aircraft:${cleanHex}:`);
                }
                return {
                  callsign: parsed.callsign,
                  points: parsed.points,
                  skippedByBreaker: false,
                  cloudIpFirewalled: false,
                  fromCache: false,
                  unauthenticatedFallback: true,
                };
              }
              if (unauthResp.status === 404) {
                effectiveOpenSkyBreaker?.recordSuccess?.();
                openSkyTrackCache.set(
                  cleanHex,
                  { callsign: '', points: [] },
                  OPENSKY_TRACK_CACHE_TTL_MS,
                );
              } else if (
                unauthResp.status === 401 ||
                unauthResp.status === 403
              ) {
                unauthParkedUntilMs = now() + OPENSKY_UNAUTH_LOCKOUT_MS;
              }
              void unauthResp.body?.cancel?.().catch?.(() => {});
            } catch (err) {
              if (isTcpConnectTimeoutError(err)) {
                recordOpenSkyCloudFirewalled('CLOUD_IP_FIREWALLED');
              }
            }
          }
          return {
            callsign: '',
            points: [],
            skippedByBreaker: Boolean(effectiveOpenSkyBreaker?.isOpen?.(now())),
            cloudIpFirewalled: Boolean(
              effectiveOpenSkyBreaker?.getStatus?.(now())?.cloudIpFirewalled,
            ),
            fromCache: false,
          };
        }

        const signal = AbortSignal.timeout(openSkyTimeoutMs);
        const resp = await openSkyFetch(url, {
          headers: {
            Accept: 'application/json',
            'Accept-Encoding': 'gzip, br',
            Authorization: `Bearer ${tokenInfo.token}`,
            'User-Agent': TRACK_USER_AGENT,
          },
          signal,
        });
        if (resp.ok) {
          effectiveOpenSkyBreaker?.recordSuccess?.();
          const raw = await readResponseJsonMagicSafe(
            resp,
            MAX_UPSTREAM_TRACK_BYTES,
            signal,
          );
          const parsed = parseOpenSkyTrackResponse(raw);
          openSkyTrackCache.set(cleanHex, parsed, OPENSKY_TRACK_CACHE_TTL_MS);
          if (parsed.points.length > 0) {
            trackRecorder?.recordFlightTrackPoints?.(
              cleanHex,
              parsed.callsign,
              parsed.points,
              now(),
            );
            responseCache.deletePrefix(`aircraft:${cleanHex}:`);
          }
          return {
            callsign: parsed.callsign,
            points: parsed.points,
            skippedByBreaker: false,
            cloudIpFirewalled: false,
            fromCache: false,
          };
        }
        if (resp.status === 404) {
          // 404 is OpenSky's documented response when no track is archived for this hex:
          // treat as clean empty (`HTTP 200`, `[]`, NOT a circuit-breaker failure!).
          effectiveOpenSkyBreaker?.recordSuccess?.();
          openSkyTrackCache.set(
            cleanHex,
            { callsign: '', points: [] },
            OPENSKY_TRACK_CACHE_TTL_MS,
          );
        } else {
          if (resp.status === 401) {
            effectiveTokenManager.invalidate();
          }
          recordOpenSkyHttpError(
            resp.status,
            `opensky_tracks_http_${resp.status}`,
          );
        }
        void resp.body?.cancel?.().catch?.(() => {});
      } catch (err) {
        if (isTcpConnectTimeoutError(err)) {
          recordOpenSkyCloudFirewalled('CLOUD_IP_FIREWALLED');
        } else if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
          recordOpenSkyTimeout(
            'opensky_tracks_timeout',
            isCloudRunEnvironment(currentEnv),
          );
        } else {
          recordOpenSkyTimeout('opensky_tracks_network_error');
        }
      } finally {
        if (openSkyInFlight.get(cleanHex) === run) {
          openSkyInFlight.delete(cleanHex);
        }
      }
      return {
        callsign: '',
        points: [],
        skippedByBreaker: Boolean(effectiveOpenSkyBreaker?.isOpen?.(now())),
        cloudIpFirewalled: Boolean(
          effectiveOpenSkyBreaker?.getStatus?.(now())?.cloudIpFirewalled,
        ),
        fromCache: false,
      };
    })();
    openSkyInFlight.set(cleanHex, run);
    return run;
  }

  async function fetchEdgeTraceRelay(
    icao24,
    currentEnv,
    { callsign = '', lat = null, lon = null } = {},
  ) {
    const relayBase = sanitizeEnvSecret(currentEnv?.OLIV_EDGE_TRACE_RELAY_URL);
    if (!relayBase || !/^https?:\/\//i.test(relayBase)) {
      return {
        callsign: '',
        originCode: '',
        destCode: '',
        points: [],
        configured: false,
      };
    }
    let hostKey = 'edge_trace_relay';
    try {
      hostKey = new URL(relayBase).hostname.toLowerCase();
    } catch {
      return {
        callsign: '',
        originCode: '',
        destCode: '',
        points: [],
        configured: false,
      };
    }
    if (effectiveTraceBreaker?.isOpen?.(hostKey, now())) {
      return {
        callsign: '',
        originCode: '',
        destCode: '',
        points: [],
        configured: true,
        circuitBroken: true,
      };
    }
    const lowerHex = String(icao24 || '')
      .trim()
      .toLowerCase();
    const cleanCs = sanitizeAircraftCallsign(callsign);
    const latStr = Number.isFinite(lat) ? String(lat) : '';
    const lonStr = Number.isFinite(lon) ? String(lon) : '';
    const sep = relayBase.includes('?') ? '&' : '?';
    const url = `${relayBase}${sep}icao24=${encodeURIComponent(lowerHex)}&callsign=${encodeURIComponent(cleanCs)}&lat=${encodeURIComponent(latStr)}&lon=${encodeURIComponent(lonStr)}`;
    const relayKey = sanitizeEnvSecret(currentEnv?.OLIV_EDGE_TRACE_RELAY_KEY);
    try {
      const shardTimeout = Math.min(timeoutMs, edgeRelayTimeoutMs);
      const signal = AbortSignal.timeout(shardTimeout);
      const resp = await activeFetch(url, {
        headers: {
          Accept: 'application/json',
          'Accept-Encoding': 'gzip, br',
          'User-Agent': TRACK_USER_AGENT,
          ...(relayKey ? { 'X-Oliv-Relay-Key': relayKey } : {}),
        },
        signal,
      });
      if (!resp.ok) {
        if (resp.status === 403 || resp.status === 429) {
          effectiveTraceBreaker?.trip?.(
            hostKey,
            resp.status,
            WATERFALL_HOST_COOLDOWN_MS,
            now(),
          );
        }
        void resp.body?.cancel?.().catch?.(() => {});
        return {
          callsign: '',
          originCode: '',
          destCode: '',
          points: [],
          configured: true,
        };
      }
      const raw = await readResponseJsonMagicSafe(
        resp,
        MAX_UPSTREAM_TRACK_BYTES,
        signal,
      );
      if (raw && Array.isArray(raw.points)) {
        const pts = raw.points
          .map((pt) => normalizeTrackPoint(pt, 'edge_trace_relay'))
          .filter(Boolean);
        return {
          callsign: sanitizeAircraftCallsign(raw.callsign || ''),
          originCode: String(raw.origin || raw.originCode || '')
            .trim()
            .toUpperCase(),
          destCode: String(raw.destination || raw.destCode || '')
            .trim()
            .toUpperCase(),
          points: sliceCurrentFlightLeg(pts),
          relaySource: String(raw.source || 'edge_trace_relay'),
          configured: true,
        };
      }
      const parsed = parseAdsbAircraftTrace(raw, 'edge_trace_relay');
      return {
        callsign: sanitizeAircraftCallsign(parsed.callsign),
        originCode: '',
        destCode: '',
        points: sliceCurrentFlightLeg(parsed.points),
        relaySource: 'edge_trace_relay',
        configured: true,
      };
    } catch (err) {
      if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
        effectiveTraceBreaker?.trip?.(
          hostKey,
          504,
          WATERFALL_HOST_COOLDOWN_MS,
          now(),
        );
      }
      return {
        callsign: '',
        originCode: '',
        destCode: '',
        points: [],
        configured: true,
      };
    }
  }

  function isHistorySufficient(points) {
    if (!Array.isArray(points) || points.length < 2) return false;
    const first = points[0];
    const last = points[points.length - 1];
    const spanSec = Math.max(0, (last?.t || 0) - (first?.t || 0));
    const firstAltFt =
      first?.onGround === true
        ? 0
        : Number.isFinite(first?.altMeters)
          ? first.altMeters * FEET_PER_METER
          : Number.isFinite(first?.baroAltFt)
            ? first.baroAltFt
            : Infinity;
    return (
      spanSec >= PASSIVE_SUFFICIENT_SPAN_SEC &&
      firstAltFt < PASSIVE_ORIGIN_LOW_ALT_FT
    );
  }

  /**
   * Stage 3.0.9 Ordered Multi-Source Flight History Waterfall:
   *  1. Non-GCP Edge Relay (`OLIV_EDGE_TRACE_RELAY_URL`)
   *  2. `tar1090` Dual-File (`trace_full` + `trace_recent`) cascade across
   *     `globe.adsb.fi` -> `globe.theairtraffic.com` -> `globe.airplanes.live`
   *     (with legacy `globe.adsb.lol` compatibility fallback)
   *  3. Magic-byte-safe Flightradar24 `feed.js` + `clickhandler`
   *  4. Fast-fail OpenSky (`1,800 ms` TCP connect timeout -> `6h` `CLOUD_IP_FIREWALLED`)
   *
   * Any stage completing within `waterfallBackgroundCapMs` (`6,000 ms`) persists
   * its recovered track into server LRU + Upstash `6h` cache (`oliv:ftrack:<icao24>`).
   */
  const fr24PacerState = { lastRequestAtMs: 0 };

  function runFlightHistoryWaterfallCoalesced(
    icao24,
    currentEnv,
    {
      callsign = '',
      registration = '',
      liveLat = null,
      liveLon = null,
      liveAltFt = null,
      originAirport = null,
      passivePoints = [],
    } = {},
  ) {
    const cleanHex = String(icao24 || '')
      .trim()
      .toLowerCase();
    const existing = waterfallInFlight.get(cleanHex);
    if (existing) return existing;

    const persistRecovered = (pts, cs) => {
      if (!Array.isArray(pts) || pts.length === 0) return;
      trackRecorder?.recordFlightTrackPoints?.(cleanHex, cs, pts, now());
      responseCache.deletePrefix(`aircraft:${cleanHex}:`);
    };

    const run = (async () => {
      const startedMs = now();
      const budgetLeft = () =>
        Math.max(0, waterfallBackgroundCapMs - Math.max(0, now() - startedMs));

      let bestPoints = [];
      let bestSource = '';
      let foundCallsign = sanitizeAircraftCallsign(callsign);
      let foundOriginCode = '';
      let foundDestCode = '';
      let originStitchedFromFr24 = false;
      const waterfallStages = [];
      let openSkySkippedByBreaker = false;
      let openSkyCloudIpFirewalled = Boolean(
        effectiveOpenSkyBreaker?.getStatus?.(now())?.cloudIpFirewalled,
      );

      const adopt = (pts, src, cs = '', oCode = '', dCode = '') => {
        if (!foundCallsign && cs) foundCallsign = sanitizeAircraftCallsign(cs);
        if (!foundOriginCode && oCode) foundOriginCode = oCode;
        if (!foundDestCode && dCode) foundDestCode = dCode;
        if (Array.isArray(pts) && pts.length > 0) {
          const normPts = normalizeHistoricalBaroAltitudes(pts);
          waterfallStages.push(src);
          if (bestPoints.length === 0) {
            bestPoints = normPts;
            bestSource = src;
          } else if (src === 'fr24_clickhandler') {
            bestPoints = stitchDepartureHistoryPoints(normPts, bestPoints);
            originStitchedFromFr24 = true;
            if (!bestSource) bestSource = src;
          } else if (normPts.length > bestPoints.length) {
            bestPoints = stitchDepartureHistoryPoints(bestPoints, normPts);
            bestSource = src;
          } else {
            bestPoints = sliceCurrentFlightLeg(
              normalizeHistoricalBaroAltitudes(
                mergeChronologicalTrackPoints([bestPoints, normPts]),
              ),
            );
          }
          persistRecovered(bestPoints, foundCallsign);
        }
      };

      // Stage 1: Non-GCP Edge Relay (`OLIV_EDGE_TRACE_RELAY_URL`)
      if (
        sanitizeEnvSecret(currentEnv?.OLIV_EDGE_TRACE_RELAY_URL) &&
        budgetLeft() >= 250
      ) {
        try {
          const edgeRes = await fetchEdgeTraceRelay(cleanHex, currentEnv, {
            callsign: foundCallsign,
            lat: liveLat,
            lon: liveLon,
          });
          adopt(
            edgeRes.points,
            'edge_trace_relay',
            edgeRes.callsign,
            edgeRes.originCode,
            edgeRes.destCode,
          );
          if (
            bestPoints.length >= 2 &&
            !needsOriginHistoryStitch(bestPoints, {
              originAirport:
                originAirport ||
                (foundOriginCode
                  ? resolveAirportByCode(foundOriginCode)
                  : null),
              liveAltFt,
            })
          ) {
            return {
              points: bestPoints,
              source: bestSource,
              callsign: foundCallsign,
              originCode: foundOriginCode,
              destCode: foundDestCode,
              originStitchedFromFr24,
              stages: waterfallStages,
              openSkySkippedByBreaker,
              openSkyCloudIpFirewalled,
            };
          }
        } catch {
          /* continue waterfall */
        }
      }

      // Stage 2: tar1090 Dual-File (`trace_full` + `trace_recent`) cascade
      // (`globe.adsb.fi` -> `globe.theairtraffic.com` -> `globe.airplanes.live`),
      // with guarded legacy `globe.adsb.lol` fallback.
      for (const host of TAR1090_CASCADE_HOSTS) {
        if (budgetLeft() < 250) break;
        if (effectiveTraceBreaker?.isOpen?.(host.hostKey, now())) continue;
        try {
          const res = await fetchTar1090TraceShards(
            cleanHex,
            host.base,
            host.sourceTag,
            currentEnv,
            {
              originOverride: host.origin,
              hostTimeoutMs: Math.min(tar1090TimeoutMs, budgetLeft()),
            },
          );
          if (res.points.length >= 2) {
            adopt(res.points, host.sourceTag, res.callsign);
            break;
          }
        } catch {
          /* continue to next tar1090 host */
        }
      }
      if (
        bestPoints.length < 2 &&
        budgetLeft() >= 250 &&
        !effectiveTraceBreaker?.isOpen?.('globe.adsb.lol', now())
      ) {
        try {
          const lolRes = await fetchTar1090TraceShards(
            cleanHex,
            GLOBE_ADSB_LOL_TRACES_BASE,
            'adsb_lol_trace',
            currentEnv,
            {
              hostTimeoutMs: Math.min(tar1090TimeoutMs, budgetLeft()),
            },
          );
          if (lolRes.points.length >= 2) {
            adopt(lolRes.points, 'adsb_lol_trace', lolRes.callsign);
          }
        } catch {
          /* continue to FR24 / OpenSky */
        }
      }

      // Stage 3: Stage 3.1 Gate 1A Non-Terminal Partial tar1090/Passive -> FR24 Origin Stitch
      // Do NOT short-circuit when tar1090/passive returns a partial mid-cruise track
      // (> 35 km from origin airport OR < 25 min above FL180); fall through to FR24
      // clickhandler within budget and stitch earlier departure climb history ahead.
      const combinedBeforeFr24 =
        bestPoints.length > 0 && passivePoints.length > 0
          ? sliceCurrentFlightLeg(
              mergeChronologicalTrackPoints([passivePoints, bestPoints]),
            )
          : bestPoints.length > 0
            ? bestPoints
            : passivePoints;
      const stitchOriginAirport =
        originAirport ||
        (foundOriginCode ? resolveAirportByCode(foundOriginCode) : null);
      const wantsFr24OriginStitch =
        bestPoints.length < 2 ||
        needsOriginHistoryStitch(combinedBeforeFr24, {
          originAirport: stitchOriginAirport,
          liveAltFt,
        });
      if (
        wantsFr24OriginStitch &&
        liveLat !== null &&
        liveLon !== null &&
        budgetLeft() >= 250 &&
        isFr24Allowed(currentEnv)
      ) {
        try {
          const fr24Res = await fetchFr24FlightTrack({
            icao24: cleanHex,
            callsign: foundCallsign,
            registration,
            lat: liveLat,
            lon: liveLon,
            fetchImpl: activeFetch,
            timeoutMs: Math.min(fr24TimeoutMs, budgetLeft()),
            traceHostBreaker: effectiveTraceBreaker,
            pacerState: fr24PacerState,
            now,
          });
          if (Array.isArray(fr24Res.points) && fr24Res.points.length > 0) {
            if (bestPoints.length === 0 && passivePoints.length > 0) {
              bestPoints = normalizeHistoricalBaroAltitudes(passivePoints);
            }
            adopt(
              fr24Res.points,
              'fr24_clickhandler',
              fr24Res.callsign,
              fr24Res.originCode,
              fr24Res.destCode,
            );
          } else {
            if (!foundCallsign && fr24Res.callsign) {
              foundCallsign = sanitizeAircraftCallsign(fr24Res.callsign);
            }
            if (!foundOriginCode && fr24Res.originCode) {
              foundOriginCode = fr24Res.originCode;
            }
            if (!foundDestCode && fr24Res.destCode) {
              foundDestCode = fr24Res.destCode;
            }
          }
        } catch {
          /* continue to fast-fail OpenSky */
        }
      }

      // Stage 4: Fast-Fail OpenSky (`1,800 ms` TCP connect timeout -> 6h CLOUD_IP_FIREWALLED)
      if (!isHistorySufficient(bestPoints) && budgetLeft() >= 150) {
        try {
          const osRes = await fetchOpenSkyFullTrack(cleanHex, currentEnv);
          openSkySkippedByBreaker = Boolean(osRes?.skippedByBreaker);
          openSkyCloudIpFirewalled = Boolean(
            osRes?.cloudIpFirewalled ||
            effectiveOpenSkyBreaker?.getStatus?.(now())?.cloudIpFirewalled,
          );
          if (Array.isArray(osRes?.points) && osRes.points.length > 0) {
            adopt(osRes.points, 'opensky_oauth2_tracks', osRes.callsign);
          }
        } catch {
          /* breaker already recorded */
        }
      }

      return {
        points: bestPoints,
        source: bestSource,
        callsign: foundCallsign,
        originCode: foundOriginCode,
        destCode: foundDestCode,
        originStitchedFromFr24,
        stages: waterfallStages,
        openSkySkippedByBreaker,
        openSkyCloudIpFirewalled,
      };
    })().finally(() => {
      if (waterfallInFlight.get(cleanHex) === run) {
        waterfallInFlight.delete(cleanHex);
      }
    });

    waterfallInFlight.set(cleanHex, run);
    return run;
  }

  async function resolveRouteWithCache(callsign, kinematicCtx) {
    const clean = sanitizeAircraftCallsign(callsign).replace(/[^A-Z0-9]/g, '');
    if (!clean || clean.length < 3) return null;

    let cached = routeCache.get(clean);
    let turnaroundInvalidated = false;
    const liveTrackDeg = finiteNum(kinematicCtx?.liveTrackDeg);
    if (
      cached &&
      Number.isFinite(cached.cachedTrackDeg) &&
      liveTrackDeg !== null &&
      angleDiffDeg(cached.cachedTrackDeg, liveTrackDeg) >
        ROUTE_TURNAROUND_SHIFT_DEG
    ) {
      // Stage 3.0.5: Aircraft shifted > 90 deg onto a turnaround leg — invalidate cached callsign route
      routeCache.delete(clean);
      cached = null;
      turnaroundInvalidated = true;
    }

    if (
      cached &&
      Array.isArray(cached.candidates) &&
      cached.candidates.length > 0
    ) {
      const evaluated = selectBestKinematicRoute(
        cached.candidates,
        kinematicCtx,
      );
      if (evaluated && !evaluated.rejectedAll && !evaluated.inboundOnly) {
        return { ...evaluated, routeTurnaroundInvalidated: false };
      }
      if (cached.complete && cached.hadRouteset) {
        return { ...evaluated, routeTurnaroundInvalidated: false };
      }
    }
    const refPoint = kinematicCtx?.pNow || kinematicCtx?.p0 || null;
    const resolved = await resolveCallsignRoute(clean, {
      lat: refPoint?.lat ?? 0,
      lon: refPoint?.lon ?? 0,
      p0: kinematicCtx?.p0 || null,
      pNow: kinematicCtx?.pNow || null,
      liveTrackDeg: kinematicCtx?.liveTrackDeg ?? null,
      points: kinematicCtx?.points || [],
      fetchImpl: activeFetch,
      timeoutMs: routeTimeoutMs,
      routeHostBreaker: effectiveRouteBreaker,
      now,
    });
    if (resolved && !resolved.rejectedAll && !resolved.inboundOnly) {
      const existing = cached?.candidates || [];
      routeCache.set(clean, {
        candidates: [resolved, ...existing],
        complete: false,
        hadRouteset: Boolean(resolved.queriedRouteset || cached?.hadRouteset),
        cachedTrackDeg: liveTrackDeg,
      });
    } else if (resolved) {
      routeCache.set(clean, {
        candidates:
          resolved.originAirport || resolved.destinationAirport
            ? [resolved]
            : cached?.candidates || [],
        complete: true,
        hadRouteset: Boolean(resolved.queriedRouteset),
        cachedTrackDeg: liveTrackDeg,
      });
    }
    return resolved
      ? { ...resolved, routeTurnaroundInvalidated: turnaroundInvalidated }
      : null;
  }

  async function fetchAircraftHistory(
    icao24,
    currentEnv,
    {
      callsignHint = '',
      originCode = '',
      destCode = '',
      liveLat = null,
      liveLon = null,
      liveTrackDeg = null,
      liveAltFt = null,
      liveSpeedKt = null,
    } = {},
  ) {
    const tiersUsed = [];
    let callsign = sanitizeAircraftCallsign(callsignHint);
    let waterfallPoints = [];
    const passivePoints = [];
    let waterfallOriginCode = '';
    let waterfallDestCode = '';
    let openSkySkippedByBreaker = false;
    let openSkyCloudIpFirewalled = Boolean(
      effectiveOpenSkyBreaker?.getStatus?.(now())?.cloudIpFirewalled,
    );
    let openSkyDeferred = false;
    let waterfallDeferred = false;
    let routeTurnaroundInvalidated = false;

    // Step 1: Hydrate passive server LRU + Upstash `6h` store (`oliv:ftrack:<icao24>`)
    // and bounded rolling server buffer FIRST.
    if (trackRecorder?.getFlightTrack) {
      try {
        const recorded = await trackRecorder.getFlightTrack(icao24);
        const recCs = sanitizeAircraftCallsign(recorded?.callsign);
        if (!callsign && recCs) callsign = recCs;
        if (Array.isArray(recorded?.points) && recorded.points.length > 0) {
          passivePoints.push(
            ...recorded.points
              .map((pt) =>
                normalizeTrackPoint(
                  pt,
                  recorded.source || 'upstash_track_ring',
                ),
              )
              .filter(Boolean),
          );
          tiersUsed.push(recorded.source || 'upstash_track_ring');
        }
      } catch {
        /* non-fatal ring read */
      }
    }

    const rollingPoints =
      typeof getFlightRollingTrack === 'function'
        ? getFlightRollingTrack(icao24) || []
        : [];
    if (rollingPoints.length > 0) {
      passivePoints.push(
        ...rollingPoints
          .map((pt) => normalizeTrackPoint(pt, 'rolling_flight_cache'))
          .filter(Boolean),
      );
      tiersUsed.push('server_rolling_cache');
    }

    const passiveMerged = normalizeHistoricalBaroAltitudes(
      sliceCurrentFlightLeg(mergeChronologicalTrackPoints([passivePoints])),
    );
    let originStitchedFromFr24 = false;
    const earlyOriginAirport =
      resolveAirportByCode(originCode) ||
      (callsign
        ? routeCache.get(callsign)?.candidates?.[0]?.originAirport || null
        : null);

    // Step 2: Whenever passive history spans `< 25 min`, does not reach `< 3,500 ft`
    // near origin, or needs origin stitch (`> 35 km` from origin or `< 25 min` above FL180),
    // execute Stage 3.1 Multi-Source Flight History Waterfall under a strict
    // `<= 2,600 ms` interactive cap.
    if (
      !isHistorySufficient(passiveMerged) ||
      needsOriginHistoryStitch(passiveMerged, {
        originAirport: earlyOriginAirport,
        liveAltFt,
      })
    ) {
      const hasOpenSkyCreds = Boolean(
        sanitizeEnvSecret(currentEnv?.OPENSKY_CLIENT_ID) &&
        sanitizeEnvSecret(currentEnv?.OPENSKY_CLIENT_SECRET),
      );
      const hasWarmToken =
        typeof resolveOpenSkyToken === 'function' ||
        Boolean(effectiveTokenManager?.hasWarmToken?.(currentEnv, now())) ||
        Boolean(openSkyTrackCache.get(icao24));
      const effectiveOpenSkyColdWaitMs =
        openSkyColdFastWaitMs !== null &&
        Number.isFinite(Number(openSkyColdFastWaitMs))
          ? Number(openSkyColdFastWaitMs)
          : openSkyColdWaitMs;
      const explicitColdCap =
        openSkyColdFastWaitMs !== null ||
        openSkyColdWaitMs !== OPENSKY_COLD_FAST_WAIT_MS;
      const onlyColdOpenSkyPending =
        hasOpenSkyCreds &&
        !hasWarmToken &&
        !sanitizeEnvSecret(currentEnv?.OLIV_EDGE_TRACE_RELAY_URL) &&
        (explicitColdCap || !isFr24Allowed(currentEnv));
      const interactiveCap = onlyColdOpenSkyPending
        ? Math.max(
            50,
            Math.min(effectiveOpenSkyColdWaitMs, waterfallInteractiveCapMs),
          )
        : Math.max(250, waterfallInteractiveCapMs);

      const wfPromise = runFlightHistoryWaterfallCoalesced(icao24, currentEnv, {
        callsign,
        liveLat,
        liveLon,
        liveAltFt,
        originAirport: earlyOriginAirport,
        passivePoints: passiveMerged,
      }).catch(() => ({
        points: [],
        source: '',
        callsign: '',
        originCode: '',
        destCode: '',
        originStitchedFromFr24: false,
        stages: [],
        openSkySkippedByBreaker: Boolean(
          effectiveOpenSkyBreaker?.isOpen?.(now()),
        ),
        openSkyCloudIpFirewalled: Boolean(
          effectiveOpenSkyBreaker?.getStatus?.(now())?.cloudIpFirewalled,
        ),
      }));

      const WATERFALL_DEFERRED = Symbol('waterfall_deferred');
      let capTimer = null;
      const wfRace = await Promise.race([
        wfPromise,
        new Promise((resolve) => {
          capTimer = setTimeout(
            () => resolve(WATERFALL_DEFERRED),
            interactiveCap,
          );
          capTimer.unref?.();
        }),
      ]).finally(() => {
        if (capTimer !== null) clearTimeout(capTimer);
      });

      if (wfRace === WATERFALL_DEFERRED) {
        waterfallDeferred = true;
        if (hasOpenSkyCreds && !hasWarmToken) {
          openSkyDeferred = true;
        }
      } else if (wfRace) {
        if (!callsign && wfRace.callsign) {
          callsign = sanitizeAircraftCallsign(wfRace.callsign);
        }
        waterfallOriginCode = wfRace.originCode || '';
        waterfallDestCode = wfRace.destCode || '';
        originStitchedFromFr24 = Boolean(wfRace.originStitchedFromFr24);
        openSkySkippedByBreaker = Boolean(wfRace.openSkySkippedByBreaker);
        openSkyCloudIpFirewalled = Boolean(
          wfRace.openSkyCloudIpFirewalled ||
          effectiveOpenSkyBreaker?.getStatus?.(now())?.cloudIpFirewalled,
        );
        if (Array.isArray(wfRace.points) && wfRace.points.length > 0) {
          waterfallPoints = wfRace.points;
          if (wfRace.source) tiersUsed.unshift(wfRace.source);
          for (const stg of wfRace.stages || []) {
            if (stg && !tiersUsed.includes(stg)) tiersUsed.push(stg);
          }
        }
      }
    }

    // Step 3: Serialized `opendata.adsb.fi` -> guarded `api.adsb.lol` live state fallback
    if (waterfallPoints.length + passiveMerged.length < 2) {
      const adsbFiUrl = `${ADSB_FI_BASE}/icao/${encodeURIComponent(icao24)}`;
      let gotAdsbState = false;
      try {
        let raw = null;
        if (
          adsbFiSerializer &&
          typeof adsbFiSerializer.fetchJson === 'function'
        ) {
          const fiRes = await adsbFiSerializer.fetchJson(adsbFiUrl, {
            fetchOverride: activeFetch,
            maxBytes: MAX_UPSTREAM_TRACK_BYTES,
          });
          if (fiRes.ok && fiRes.data) raw = fiRes.data;
        } else {
          const signal = AbortSignal.timeout(timeoutMs);
          const resp = await activeFetch(adsbFiUrl, {
            headers: {
              Accept: 'application/json',
              'User-Agent': TRACK_USER_AGENT,
            },
            signal,
          });
          if (resp.ok) {
            raw = await readResponseJsonMagicSafe(
              resp,
              MAX_UPSTREAM_TRACK_BYTES,
              signal,
            );
          } else {
            void resp.body?.cancel?.().catch?.(() => {});
          }
        }
        if (raw) {
          const parsed = parseAdsbAircraftTrace(raw, 'adsb_fi');
          const cleanCs = sanitizeAircraftCallsign(parsed.callsign);
          if (!callsign && cleanCs) callsign = cleanCs;
          if (parsed.points.length > 0) {
            passivePoints.push(...parsed.points);
            tiersUsed.push('adsb_fi');
            gotAdsbState = true;
          }
        }
      } catch {
        /* continue to adsb.lol fallback if permitted */
      }

      if (
        !gotAdsbState &&
        !effectiveRouteBreaker?.isOpen?.('api.adsb.lol', now())
      ) {
        try {
          const signal = AbortSignal.timeout(timeoutMs);
          const resp = await activeFetch(
            `${ADSB_LOL_BASE}/icao/${encodeURIComponent(icao24)}`,
            {
              headers: {
                Accept: 'application/json',
                'User-Agent': TRACK_USER_AGENT,
              },
              signal,
            },
          );
          if (resp.ok) {
            const raw = await readResponseJsonMagicSafe(
              resp,
              MAX_UPSTREAM_TRACK_BYTES,
              signal,
            );
            const parsed = parseAdsbAircraftTrace(raw, 'adsb_lol');
            const cleanCs = sanitizeAircraftCallsign(parsed.callsign);
            if (!callsign && cleanCs) callsign = cleanCs;
            if (parsed.points.length > 0) {
              passivePoints.push(...parsed.points);
              tiersUsed.push('adsb_lol');
            }
          } else {
            if (resp.status === 429 || resp.status === 403) {
              effectiveRouteBreaker?.trip?.(
                'api.adsb.lol',
                resp.status,
                60_000,
                now(),
              );
            }
            void resp.body?.cancel?.().catch?.(() => {});
          }
        } catch {
          effectiveRouteBreaker?.trip?.('api.adsb.lol', 504, 60_000, now());
        }
      }
    }

    const mergedRaw = mergeChronologicalTrackPoints([
      waterfallPoints,
      passivePoints,
    ]);
    const slicedLeg = sliceCurrentFlightLeg(
      mergedRaw,
      originStitchedFromFr24 ? { maxGapSec: 4 * 3600 } : undefined,
    );
    const smoothed = smoothLowSpeedAircraftTrack(slicedLeg, {
      speedKt: liveSpeedKt,
    });
    const merged = normalizeHistoricalBaroAltitudes(smoothed.points);

    // Build authoritative kinematic context (P_0, P_now, liveTrackDeg)
    const queryPos =
      liveLat !== null &&
      liveLon !== null &&
      Math.abs(liveLat) <= 90 &&
      Math.abs(liveLon) <= 180 &&
      (liveLat !== 0 || liveLon !== 0)
        ? {
            lat: liveLat,
            lon: liveLon,
            ...(liveAltFt !== null
              ? {
                  altFt: liveAltFt,
                  altMeters: Math.max(0, Math.round(liveAltFt * 0.3048)),
                }
              : {}),
            ...(liveTrackDeg !== null ? { heading: liveTrackDeg } : {}),
          }
        : null;

    const effP0 = merged.length > 0 ? merged[0] : queryPos;
    let effPNow = merged.length > 0 ? merged[merged.length - 1] : queryPos;
    if (queryPos && merged.length > 0) {
      const distP0Query = haversineKm(merged[0], queryPos);
      const distP0Tail = haversineKm(merged[0], merged[merged.length - 1]);
      if (merged.length === 1 && distP0Query > 0.5) {
        effPNow = queryPos;
      } else if (distP0Query > distP0Tail + 0.5) {
        effPNow = queryPos;
      }
    }
    const effLiveTrack =
      liveTrackDeg !== null
        ? liveTrackDeg
        : Number.isFinite(effPNow?.heading)
          ? effPNow.heading
          : null;
    const kinematicCtx = effPNow
      ? {
          p0: effP0,
          pNow: effPNow,
          liveTrackDeg: effLiveTrack,
          points: merged,
        }
      : null;

    let originAirport = resolveAirportByCode(originCode || waterfallOriginCode);
    let destinationAirport = resolveAirportByCode(
      destCode || waterfallDestCode,
    );
    let routeSource = originCode
      ? 'query_param'
      : waterfallOriginCode
        ? 'waterfall_airport_meta'
        : null;
    let inboundOnly = false;
    let routeRejected = false;
    let kinematicVerdict = null;

    // Validate explicit query-param / waterfall origin/dest against 3-Invariant Kinematic Gate
    if ((originAirport || destinationAirport) && kinematicCtx) {
      const qVerdict = validateCandidateRouteKinematics(
        { originAirport, destinationAirport },
        kinematicCtx,
      );
      kinematicVerdict = qVerdict;
      if (!qVerdict.valid) {
        if (qVerdict.inboundOnly && qVerdict.inboundAirport) {
          originAirport = null;
          destinationAirport = qVerdict.inboundAirport;
          inboundOnly = true;
          routeSource = 'query_inbound_recovery';
        } else {
          originAirport = null;
          destinationAirport = null;
          routeSource = null;
          routeRejected = true;
        }
      }
    }

    // Callsign Route Race (`vrs-standing-data` + `hexdb` + `adsbdb` -> `adsb.lol/v2/routeset`
    // with leading-zero, bidirectional subsidiary, and Oceania `VH-` GA aliases under kinematic gate)
    if ((!originAirport || !destinationAirport || inboundOnly) && callsign) {
      const lookedRoute = await resolveRouteWithCache(callsign, kinematicCtx);
      if (lookedRoute) {
        if (lookedRoute.routeTurnaroundInvalidated) {
          routeTurnaroundInvalidated = true;
        }
        if (lookedRoute.kinematicVerdict) {
          kinematicVerdict = lookedRoute.kinematicVerdict;
        }
        if (lookedRoute.rejectedAll) {
          if (!inboundOnly) routeRejected = true;
        } else if (lookedRoute.inboundOnly && lookedRoute.inboundAirport) {
          if (!originAirport) {
            destinationAirport = lookedRoute.inboundAirport;
            inboundOnly = true;
            routeRejected = false;
            routeSource = lookedRoute.source || 'inbound_recovery';
          }
        } else {
          // Full valid corridor match (e.g., MEL -> BKK from multi-leg routeset) upgrades inbound-only!
          inboundOnly = false;
          routeRejected = false;
          if (lookedRoute.originAirport) {
            originAirport = lookedRoute.originAirport;
            routeSource = lookedRoute.source || 'callsign_route';
          }
          if (lookedRoute.destinationAirport) {
            destinationAirport = lookedRoute.destinationAirport;
            if (!routeSource) {
              routeSource = lookedRoute.source || 'callsign_route';
            }
          }
        }
      }
    }

    const originStatus = buildAircraftOriginMetadata(merged, {
      originAirport: inboundOnly ? null : originAirport,
      callsign,
      liveAltFt,
    });
    const routeLabel = inboundOnly
      ? destinationAirport?.code
        ? `→ ${destinationAirport.code}`
        : null
      : originAirport?.code && destinationAirport?.code
        ? `${originAirport.code} → ${destinationAirport.code}`
        : originAirport?.code
          ? `${originAirport.code} DEP`
          : destinationAirport?.code
            ? `→ ${destinationAirport.code}`
            : null;

    return {
      ok: true,
      kind: 'aircraft',
      icao24,
      callsign: callsign || null,
      originAirport: inboundOnly ? null : originAirport,
      destinationAirport,
      inboundOnly,
      routeRejected,
      routeTurnaroundInvalidated,
      originStitchedFromFr24,
      kinematicVerdict,
      route: routeLabel
        ? {
            origin: inboundOnly ? null : originAirport?.code || null,
            dest: destinationAirport?.code || null,
            label: routeLabel,
            inboundOnly,
            source: routeSource,
          }
        : null,
      originStatus,
      hoverSmoothing: {
        isLowSpeed: smoothed.isLowSpeed,
        removedHoverCount: smoothed.removedHoverCount,
        smoothedVerticalSpikes: smoothed.smoothedVerticalSpikes,
      },
      openSkyCircuitBroken:
        openSkySkippedByBreaker ||
        Boolean(effectiveOpenSkyBreaker?.isOpen?.(now())),
      openSkyCloudIpFirewalled,
      openSkyDeferred,
      waterfallDeferred,
      tiersUsed: [...new Set(tiersUsed)],
      source: tiersUsed[0] || 'client_live_only',
      pointCount: merged.length,
      points: merged,
    };
  }

  async function fetchVesselHistory(
    mmsi,
    currentEnv,
    {
      speedKt = null,
      requestedHours = null,
      extended = false,
      isStationaryBeacon = false,
      vesselNameHint = '',
      shipTypeHint = '',
      destinationHint = '',
      navStatusHint = null,
      aisMsgTypeHint = null,
      posEpochHint = null,
      headingHint = null,
    } = {},
  ) {
    const tiersUsed = [];
    const rollingMeta =
      typeof getVesselRollingMeta === 'function'
        ? getVesselRollingMeta(mmsi) || null
        : null;
    const resolvedHeadingDeg =
      finiteNum(headingHint) ??
      finiteNum(
        rollingMeta?.headingDeg ??
          rollingMeta?.heading ??
          rollingMeta?.cog ??
          rollingMeta?.course,
      );
    let vesselName = sanitizeAisVesselName(
      vesselNameHint || rollingMeta?.name || '',
    );
    let destination = sanitizeAisVesselName(
      destinationHint || rollingMeta?.destination || '',
    );
    const shipType = String(shipTypeHint || rollingMeta?.shipType || '').trim();
    const navStatus =
      navStatusHint !== null && navStatusHint !== undefined
        ? navStatusHint
        : (rollingMeta?.navStatus ?? null);
    const aisMsgType =
      aisMsgTypeHint !== null && aisMsgTypeHint !== undefined
        ? aisMsgTypeHint
        : (rollingMeta?.aisMsgType ?? null);
    const tier1Points = [];
    const tier2Points = [];
    let openWatersRateCapped = false;

    const navStatusNum = finiteNum(navStatus);
    // Stage 3.0.8 Hard `2.2 kt` Physical Guard: an underway ship (`speedKt > 2.2 kt`)
    // must NEVER be forced into anchored lookback mode by stale crew `navStatus = 1/5`.
    const physicalUnderway =
      speedKt !== null && speedKt > ANCHOR_HARD_SPEED_GUARD_KT;
    const isAnchoredRequest =
      !physicalUnderway &&
      Boolean(
        extended ||
        isStationaryBeacon ||
        navStatusNum === 1 ||
        navStatusNum === 5 ||
        (speedKt !== null && speedKt <= ANCHOR_SWELL_SPEED_KT) ||
        (ANCHOR_DEST_RE.test(destination) &&
          speedKt !== null &&
          speedKt <= ANCHOR_ORDER_SPEED_KT) ||
        (requestedHours !== null && requestedHours >= 72),
      );
    const lookbackHours = isAnchoredRequest
      ? Math.max(
          72,
          Math.min(
            168,
            Math.round(requestedHours || VESSEL_ANCHORED_LOOKBACK_HOURS),
          ),
        )
      : Math.max(6, Math.min(72, Math.round(requestedHours || 24)));

    // Tier 1: Shared Guarded Open Waters `/v1/vessels/{mmsi}/track?from=...&to=...`
    // (`<= 8 req/min` token bucket, `120s` per-MMSI unified cache shared with
    // `/api/vessels/track`, `3,500 ms` timeout, bare `/track` fallback, same-MMSI
    // coalescing, `Authorization: Bearer`). When rate-capped, returns passive
    // breadcrumbs (`HTTP 200`) immediately.
    const nowMs = now();
    const nowSec = Math.floor(nowMs / 1000);
    const apiKey = sanitizeEnvSecret(currentEnv?.OPENWATERS_API_KEY);
    const owResult = await fetchOpenWatersVesselTrack24h(mmsi, {
      currentEnv,
      fetchImpl: activeFetch,
      trackGuard: effectiveOpenWatersTrackGuard,
      timeoutMs: Math.min(timeoutMs, OPENWATERS_TRACK_TIMEOUT_MS),
      lookbackHours,
      now,
    });
    if (owResult?.rateCapped) {
      openWatersRateCapped = true;
    }
    if (!vesselName && owResult?.vesselName) {
      vesselName = sanitizeAisVesselName(owResult.vesselName);
    }
    if (!destination && owResult?.destination) {
      destination = sanitizeAisVesselName(owResult.destination);
    }
    if (Array.isArray(owResult?.points) && owResult.points.length > 0) {
      const normalizedOw = owResult.points
        .map((pt) =>
          normalizeTrackPoint(
            pt,
            owResult.source ||
              (apiKey ? 'openwaters_rest_keyed' : 'openwaters_rest_keyless'),
          ),
        )
        .filter(Boolean);
      tier1Points.push(...normalizedOw);
      tiersUsed.push(
        owResult.cached
          ? owResult.source || 'openwaters_rest_cached'
          : owResult.source ||
              (apiKey ? 'openwaters_rest_keyed' : 'openwaters_rest_keyless'),
      );
    }

    // Tier 2A: Upstash Redis + Server 12h AIS Ring-Buffer (`oliv:vtrack:<mmsi>`)
    if (trackRecorder?.getVesselTrack) {
      try {
        const recorded = await trackRecorder.getVesselTrack(mmsi);
        if (!vesselName && recorded?.name) {
          vesselName = sanitizeAisVesselName(recorded.name);
        }
        if (Array.isArray(recorded?.points) && recorded.points.length > 0) {
          tier2Points.push(
            ...recorded.points
              .map((pt) =>
                normalizeTrackPoint(
                  pt,
                  recorded.source || 'upstash_vessel_ring',
                ),
              )
              .filter(Boolean),
          );
          tiersUsed.push(recorded.source || 'upstash_vessel_ring');
        }
      } catch {
        /* non-fatal ring read */
      }
    }

    // Tier 2B: Bounded server rolling AIS cache from openWatersAis middleware
    const rollingPoints =
      typeof getVesselRollingTrack === 'function'
        ? getVesselRollingTrack(mmsi) || []
        : [];
    if (rollingPoints.length > 0) {
      tier2Points.push(
        ...rollingPoints
          .map((pt) => normalizeTrackPoint(pt, 'rolling_ais_cache'))
          .filter(Boolean),
      );
      tiersUsed.push('server_rolling_ais_cache');
    }

    const rawMerged = mergeMonotonicVesselTrackPoints(tier1Points, tier2Points);
    const specMmsi = classifySpecialMmsi(mmsi);
    let overlandQuarantinedCount = 0;
    const mergedRaw = [];
    for (let i = 0; i < rawMerged.length; i += 1) {
      const pt = rawMerged[i];
      if (isDeepInlandGhostAis(pt.lat, pt.lon)) {
        recordQuarantinedOverlandAisEvent(
          {
            mmsi,
            name: vesselName,
            lat: pt.lat,
            lon: pt.lon,
            speed: pt.speed ?? speedKt,
          },
          nowMs,
        );
        overlandQuarantinedCount += 1;
        continue;
      }
      mergedRaw.push(pt);
    }
    const latestPosEpochSec = toEpochSec(
      posEpochHint,
      mergedRaw.length > 0
        ? mergedRaw[mergedRaw.length - 1].t
        : (rollingMeta?.posEpochSec ?? null),
    );
    const stalePill = formatStalePositionPill(latestPosEpochSec, nowSec);

    const jitter = filterVesselAnchorJitter(mergedRaw, speedKt, {
      isStationaryBeacon: isStationaryBeacon || Boolean(specMmsi?.stationary),
      mmsi,
      name: vesselName,
      destination,
      navStatus,
      shipType: shipType || specMmsi?.type || '',
      aisMsgType,
      nowSec,
    });
    const effectiveSuppressWake =
      Boolean(specMmsi?.suppressWake) || Boolean(jitter.suppressWakeSpike);
    const effectiveIsAton = Boolean(jitter.isAton || specMmsi?.isAton);

    const voyageSplit =
      !effectiveSuppressWake && jitter.points.length >= 3
        ? splitActiveMaritimeVoyageLeg(jitter.points, {
            currentSpeedKt: speedKt,
            isAnchored: jitter.isAnchored,
          })
        : {
            points: jitter.points,
            splitApplied: false,
            splitIndex: 0,
            reason: null,
            droppedCount: 0,
          };
    const bowFiltered =
      !effectiveSuppressWake &&
      !jitter.isAnchored &&
      voyageSplit.points.length >= 2
        ? stripUnderwayForwardOfBowGhosts(voyageSplit.points, {
            speedKt,
            headingDeg: resolvedHeadingDeg,
          })
        : { points: voyageSplit.points, strippedCount: 0 };
    const sternWelded =
      !effectiveSuppressWake &&
      !jitter.isAnchored &&
      bowFiltered.points.length >= 2 &&
      resolvedHeadingDeg !== null
        ? buildDampedMaritimeSternWeld(bowFiltered.points, {
            headingDeg: resolvedHeadingDeg,
            speedKt,
          })
        : { points: bowFiltered.points, welded: false };
    const activeVesselPoints = effectiveSuppressWake ? [] : sternWelded.points;

    const headerStatusBadge =
      specMmsi?.statusBadge ||
      formatVesselHeaderStatus({
        isAton: effectiveIsAton,
        isAnchored: jitter.isAnchored,
        isStationaryBeacon: isStationaryBeacon || Boolean(specMmsi?.stationary),
        speedKt,
        posEpochSec: latestPosEpochSec,
        nowSec,
        stalePill,
      });

    const fairway =
      !effectiveSuppressWake && activeVesselPoints.length >= 2
        ? buildMaritimeWakeSegments(activeVesselPoints, {
            isOverlandPoint: isDeepInlandGhostAis,
          })
        : {
            segments: [],
            landCrossingsSuppressed: 0,
            estimatedChannelCount: 0,
            denoisedJitterCount: 0,
            splitCount: 0,
            teleportSplitCount: 0,
            overlandTeleportSplitCount: 0,
            crossedPolygons: [],
          };

    const depEval =
      !effectiveSuppressWake && activeVesselPoints.length >= 2
        ? evaluateVesselDepBanner(activeVesselPoints, {
            currentSpeedKt: speedKt,
            isAnchored: jitter.isAnchored,
            isAton: effectiveIsAton,
            nowSec,
          })
        : {
            showDepBanner: false,
            omitDepBanner: true,
            reason: effectiveIsAton ? 'aton' : 'anchored_or_suppressed',
          };

    return {
      ok: true,
      kind: 'vessel',
      mmsi,
      vesselName: vesselName || null,
      destination: destination || null,
      mmsiClass: specMmsi?.code || null,
      overlandQuarantinedCount,
      lookbackHours,
      isAton: effectiveIsAton,
      atonReason:
        jitter.atonReason || (specMmsi?.isAton ? 'mmsi_99_aton' : null),
      isAnchored: jitter.isAnchored,
      totalDisplacementMeters: jitter.totalDisplacementMeters,
      anchoredSuppressed: effectiveSuppressWake,
      hasExternalApproach: jitter.hasExternalApproach,
      hasVerifiedRecentTransit: Boolean(jitter.hasVerifiedRecentTransit),
      hideStartDot: Boolean(jitter.hideStartDot || effectiveSuppressWake),
      anchorPosition: jitter.anchorPosition || null,
      openWatersRateCapped,
      trimmedPreAnchorCount: jitter.trimmedPreAnchorCount || 0,
      voyageLegSplitApplied: Boolean(voyageSplit.splitApplied),
      voyageLegSplitReason: voyageSplit.reason || null,
      voyageLegDroppedCount: voyageSplit.droppedCount || 0,
      forwardBowGhostStrippedCount: bowFiltered.strippedCount || 0,
      statusBadge: specMmsi?.statusBadge || jitter.statusBadge,
      cardStatusBadge:
        headerStatusBadge || jitter.cardStatusBadge || jitter.statusBadge,
      headerStatusBadge,
      suppressAnchoredBillboard: Boolean(jitter.suppressAnchoredBillboard),
      stalePill,
      posEpochSec: latestPosEpochSec,
      showDepBanner: depEval.showDepBanner,
      omitDepBanner: depEval.omitDepBanner,
      depBannerReason: depEval.reason,
      segments: fairway.segments,
      landCrossingsSuppressed: fairway.landCrossingsSuppressed,
      estimatedChannelCount: fairway.estimatedChannelCount,
      denoisedJitterCount: fairway.denoisedJitterCount || 0,
      splitCount: fairway.splitCount,
      crossedPolygons: fairway.crossedPolygons,
      tiersUsed: [...new Set(tiersUsed)],
      source:
        tiersUsed[0] ||
        (openWatersRateCapped
          ? 'passive_rate_capped_fallback'
          : 'client_live_only'),
      pointCount: activeVesselPoints.length,
      points: activeVesselPoints,
    };
  }

  const handler = sameSiteGated(async (req, res, next) => {
    const currentEnv = env() || {};
    if (isAuthGateEnabled(currentEnv) && !req[OLIV_CLOUD_AUTH_VERIFIED]) {
      return sendJson(res, 401, {
        error: 'Authentication required',
        code: 'oliv_auth_required',
      });
    }

    const method = String(req.method || 'GET').toUpperCase();
    if (method !== 'GET') {
      res.setHeader('Allow', 'GET');
      return sendJson(res, 405, { error: 'Method not allowed' });
    }

    const parsedUrl = new URL(req.url || '/', 'http://localhost');
    const pathname = parsedUrl.pathname.replace(/\/+$/, '') || '/';

    if (pathname === '/aircraft') {
      const icao24 = String(parsedUrl.searchParams.get('icao24') || '')
        .trim()
        .toLowerCase();
      if (!/^[0-9a-f]{4,8}$/.test(icao24)) {
        return sendJson(res, 400, {
          ok: false,
          error: 'Valid hexadecimal icao24 query parameter is required.',
        });
      }
      const callsignHint = String(parsedUrl.searchParams.get('callsign') || '')
        .trim()
        .slice(0, 16);
      const originCode = String(parsedUrl.searchParams.get('origin') || '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 4);
      const destCode = String(parsedUrl.searchParams.get('dest') || '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 4);
      const liveLat = finiteNum(parsedUrl.searchParams.get('lat'));
      const liveLon = finiteNum(parsedUrl.searchParams.get('lon'));
      const liveTrackDeg = finiteNum(parsedUrl.searchParams.get('track'));
      const liveAltFt = finiteNum(parsedUrl.searchParams.get('altFt'));
      const liveSpeedKt = finiteNum(parsedUrl.searchParams.get('speedKt'));
      const kinBucket =
        liveLat !== null && liveLon !== null
          ? `${Math.round(liveLat * 5)}:${Math.round(liveLon * 5)}:${liveTrackDeg !== null ? Math.round(liveTrackDeg / 15) : 'x'}`
          : '';
      const cacheKey = `aircraft:${icao24}:${originCode}:${destCode}:${kinBucket}`;
      const hit = responseCache.get(cacheKey);
      if (hit) {
        return sendJson(res, 200, {
          ...hit,
          cacheStatus: 'HIT',
          cacheStats: responseCache.stats(),
        });
      }
      const result = await fetchAircraftHistory(icao24, currentEnv, {
        callsignHint,
        originCode,
        destCode,
        liveLat,
        liveLon,
        liveTrackDeg,
        liveAltFt,
        liveSpeedKt,
      });
      if (!result?.openSkyDeferred && !result?.waterfallDeferred) {
        responseCache.set(cacheKey, result, ttlMs);
      }
      return sendJson(res, 200, {
        ...result,
        cacheStatus: 'MISS',
        cacheStats: responseCache.stats(),
      });
    }

    if (pathname === '/vessel') {
      const mmsi = String(parsedUrl.searchParams.get('mmsi') || '')
        .replace(/\D/g, '')
        .trim();
      if (!/^\d{5,10}$/.test(mmsi)) {
        return sendJson(res, 400, {
          ok: false,
          error: 'Valid numeric mmsi query parameter is required.',
        });
      }
      const speedKt = finiteNum(parsedUrl.searchParams.get('speed'));
      const requestedHours = finiteNum(parsedUrl.searchParams.get('hours'));
      const extended =
        parsedUrl.searchParams.get('extended') === '1' ||
        parsedUrl.searchParams.get('extended') === 'true';
      const isStationaryBeacon =
        parsedUrl.searchParams.get('beacon') === '1' ||
        parsedUrl.searchParams.get('beacon') === 'true';
      const vesselNameHint = sanitizeAisVesselName(
        parsedUrl.searchParams.get('name') || '',
      ).slice(0, 64);
      const shipTypeHint = String(parsedUrl.searchParams.get('type') || '')
        .trim()
        .slice(0, 32);
      const destinationHint = sanitizeAisVesselName(
        parsedUrl.searchParams.get('dest') || '',
      ).slice(0, 64);
      const navStatusHint = finiteNum(parsedUrl.searchParams.get('navStatus'));
      const aisMsgTypeHint = finiteNum(parsedUrl.searchParams.get('msgType'));
      const posEpochHint = finiteNum(parsedUrl.searchParams.get('posEpoch'));
      const headingHint = finiteNum(
        parsedUrl.searchParams.get('heading') ??
          parsedUrl.searchParams.get('cog'),
      );

      const canBeAnchored =
        speedKt === null || speedKt <= ANCHOR_HARD_SPEED_GUARD_KT;
      const anchBucket =
        canBeAnchored &&
        (extended ||
          isStationaryBeacon ||
          navStatusHint === 1 ||
          navStatusHint === 5 ||
          (speedKt !== null && speedKt <= ANCHOR_SWELL_SPEED_KT) ||
          (requestedHours !== null && requestedHours >= 72))
          ? `anch:${isStationaryBeacon ? 'b:' : ''}${requestedHours || VESSEL_ANCHORED_LOOKBACK_HOURS}`
          : 'std';
      const headingBucket =
        headingHint !== null ? Math.round(headingHint / 15) : '';
      const metaKey = `${vesselNameHint.slice(0, 16)}:${navStatusHint ?? ''}:${aisMsgTypeHint ?? ''}:${headingBucket}`;
      const cacheKey = `vessel:${mmsi}:${anchBucket}:${metaKey}`;
      const hit = responseCache.get(cacheKey);
      if (hit) {
        return sendJson(res, 200, {
          ...hit,
          cacheStatus: 'HIT',
          cacheStats: responseCache.stats(),
        });
      }
      const result = await fetchVesselHistory(mmsi, currentEnv, {
        speedKt,
        requestedHours,
        extended,
        isStationaryBeacon,
        vesselNameHint,
        shipTypeHint,
        destinationHint,
        navStatusHint,
        aisMsgTypeHint,
        posEpochHint,
        headingHint,
      });
      responseCache.set(cacheKey, result, vesselTtlMs);
      return sendJson(res, 200, {
        ...result,
        cacheStatus: 'MISS',
        cacheStats: responseCache.stats(),
      });
    }

    if (pathname === '/stats') {
      const atMs = now();
      return sendJson(res, 200, {
        ok: true,
        cacheStats: responseCache.stats(),
        openSkyTrackCacheStats: openSkyTrackCache.stats(),
        routeCacheStats: routeCache.stats(),
        openSkyBreaker: effectiveOpenSkyBreaker?.getStatus?.(atMs) || null,
        openSkyToken: effectiveTokenManager?.getCachedStatus?.(atMs) || null,
        openSkyUnauthFallback: {
          parked: atMs < unauthParkedUntilMs,
          parkedUntilMs: unauthParkedUntilMs,
          remainingMs: Math.max(0, unauthParkedUntilMs - atMs),
        },
        waterfallStatus: getWaterfallStatus(atMs),
        adsbFiSerializer: adsbFiSerializer?.getStats?.(atMs) || null,
        openWatersTrackGuard: effectiveOpenWatersTrackGuard.getStats(atMs),
        trackRecorder: trackRecorder?.getStats?.() || null,
        auSweeper: auSweeper?.getStats?.() || null,
      });
    }

    return next ? next() : sendJson(res, 404, { error: 'Not found' });
  });

  function getWaterfallStatus(atMs = now()) {
    const currentEnv = env() || {};
    const relayUrl = sanitizeEnvSecret(currentEnv?.OLIV_EDGE_TRACE_RELAY_URL);
    let relayHost = null;
    if (relayUrl) {
      try {
        relayHost = new URL(relayUrl).hostname.toLowerCase();
      } catch {
        relayHost = null;
      }
    }
    const hostStatus = (hostKey) =>
      effectiveTraceBreaker?.getStatus?.(hostKey, atMs) || {
        open: false,
        statusCode: 0,
        remainingMs: 0,
      };
    return {
      edgeRelay: {
        configured: Boolean(relayHost),
        host: relayHost,
        breaker: relayHost ? hostStatus(relayHost) : null,
      },
      tar1090: TAR1090_CASCADE_HOSTS.map((h) => ({
        host: h.hostKey,
        origin: h.origin,
        sourceTag: h.sourceTag,
        breaker: hostStatus(h.hostKey),
      })),
      fr24: {
        host: FR24_HOST_KEY,
        enabled: isFr24Allowed(currentEnv),
        breaker: hostStatus(FR24_HOST_KEY),
      },
      openSkyFastFail: effectiveOpenSkyBreaker?.getStatus?.(atMs) || null,
    };
  }

  handler.getCacheStats = () => responseCache.stats();
  handler.getOpenWatersGuardStats = () =>
    effectiveOpenWatersTrackGuard.getStats(now());
  handler.getOpenSkyTracksBreakerStatus = () =>
    effectiveOpenSkyBreaker?.getStatus?.(now()) || null;
  handler.getOpenSkyUnauthStatus = (atMs = now()) => ({
    parked: atMs < unauthParkedUntilMs,
    parkedUntilMs: unauthParkedUntilMs,
    remainingMs: Math.max(0, unauthParkedUntilMs - atMs),
  });
  handler.getWaterfallStatus = getWaterfallStatus;
  handler.openSkyTokenManager = effectiveTokenManager;
  handler.fetchOpenSkyTrackCoalesced = (icao24, overrideEnv = null) =>
    fetchOpenSkyFullTrack(icao24, overrideEnv || env() || {});
  handler.fetchFlightWaterfallCoalesced = (
    icao24,
    overrideEnv = null,
    opts = {},
  ) =>
    runFlightHistoryWaterfallCoalesced(
      icao24,
      overrideEnv || env() || {},
      opts,
    );
  handler.fetchTar1090TraceCoalesced = (
    icao24,
    baseUrl = GLOBE_ADSB_LOL_TRACES_BASE,
    sourceTag = 'adsb_lol_trace',
    overrideEnv = null,
  ) =>
    fetchTar1090TraceShards(
      icao24,
      baseUrl,
      sourceTag,
      overrideEnv || env() || {},
    );
  handler.warmUpOpenSky = (overrideEnv = null) =>
    effectiveTokenManager.warmUp(overrideEnv || env() || {});
  handler.clearCache = () => {
    responseCache.clear();
    openSkyTrackCache.clear();
    routeCache.clear();
    unauthParkedUntilMs = 0;
    effectiveOpenWatersTrackGuard.reset();
    effectiveTokenManager.invalidate();
  };
  return handler;
}

/**
 * Stage 3.0.7 / 3.0.9 — Coalesced Stock Track Backfill Shield Middleware:
 * Mounts ahead of upstream `trackBackfillProxies()` on:
 *  - `/api/opensky-track` & `/api/flights/track` (`?icao24=<hex>`)
 *  - `/api/adsblol/trace` & `/api/military/track` (`?hex=<hex>` or `?icao24=<hex>`)
 *
 * Reuses O.L.I.V.'s unified Stage 3.0.9 multi-source flight history waterfall
 * (`Edge Relay` -> `tar1090 full+recent` -> `FR24` -> `1.8s fast-fail OpenSky`),
 * shared `OpenSkyOAuthTokenManager`, bounded LRU + Upstash `6h` track cache,
 * and passive `trackRecorder`, always returning schema-valid `HTTP 200`.
 */
export function createStockTrackBackfillShieldMiddleware({
  craftTracksHandler = null,
  trackRecorder = null,
  env = () => process.env,
  interactiveBudgetMs = FLIGHT_WATERFALL_INTERACTIVE_CAP_MS,
  coldWaitMs = OPENSKY_COLD_FAST_WAIT_MS,
  now = () => Date.now(),
} = {}) {
  return async function stockTrackBackfillShield(req, res, next) {
    const method = String(req.method || 'GET').toUpperCase();
    if (method !== 'GET') return next ? next() : undefined;
    const rawUrl = String(req.originalUrl || req.url || '');
    const parsedUrl = new URL(rawUrl, 'http://localhost');
    const pathname = parsedUrl.pathname.replace(/\/+$/, '');

    const isOpenSkyRoute =
      pathname === '/api/opensky-track' || pathname === '/api/flights/track';
    const isAdsbLolTraceRoute =
      pathname === '/api/adsblol/trace' || pathname === '/api/military/track';
    if (!isOpenSkyRoute && !isAdsbLolTraceRoute) {
      return next ? next() : undefined;
    }

    const currentEnv = env() || {};
    if (isAuthGateEnabled(currentEnv) && !req[OLIV_CLOUD_AUTH_VERIFIED]) {
      return sendJson(res, 401, {
        error: 'Authentication required',
        code: 'oliv_auth_required',
      });
    }

    const callsignHint = sanitizeAircraftCallsign(
      parsedUrl.searchParams.get('callsign') || '',
    );
    const liveLat = finiteNum(parsedUrl.searchParams.get('lat'));
    const liveLon = finiteNum(parsedUrl.searchParams.get('lon'));

    if (isOpenSkyRoute) {
      const icao24 = String(
        parsedUrl.searchParams.get('icao24') ||
          parsedUrl.searchParams.get('hex') ||
          '',
      )
        .trim()
        .toLowerCase();
      if (!/^[0-9a-f]{4,8}$/.test(icao24)) {
        return sendJson(res, 400, {
          error: 'icao24 must be a hexadecimal string',
        });
      }

      let points = [];
      let callsign = callsignHint;
      let shieldMode = 'fallback-empty';
      try {
        // 1. Reuse passive LRU/Upstash track if already populated
        let passivePoints = [];
        if (trackRecorder?.getFlightTrack) {
          const recorded = await trackRecorder
            .getFlightTrack(icao24)
            .catch(() => null);
          if (
            recorded &&
            Array.isArray(recorded.points) &&
            recorded.points.length > 0
          ) {
            passivePoints = recorded.points;
            callsign = callsign || sanitizeAircraftCallsign(recorded.callsign);
          }
        }

        // 2. Query unified Stage 3.0.9 flight history waterfall (or legacy
        //    coalesced OpenSky fallback if mounted with a minimal mock handler)
        const hasWaterfall =
          typeof craftTracksHandler?.fetchFlightWaterfallCoalesced ===
          'function';
        const hasOpenSky =
          typeof craftTracksHandler?.fetchOpenSkyTrackCoalesced === 'function';
        if (hasWaterfall || hasOpenSky) {
          const isWarm = Boolean(
            craftTracksHandler.openSkyTokenManager?.hasWarmToken?.(
              currentEnv,
              now(),
            ),
          );
          const budgetMs = hasWaterfall
            ? Math.min(interactiveBudgetMs, FLIGHT_WATERFALL_INTERACTIVE_CAP_MS)
            : isWarm
              ? interactiveBudgetMs
              : coldWaitMs;
          const DEFERRED = Symbol('stock_waterfall_deferred');
          let timer = null;
          const wfTask = hasWaterfall
            ? craftTracksHandler
                .fetchFlightWaterfallCoalesced(icao24, currentEnv, {
                  callsign,
                  liveLat,
                  liveLon,
                })
                .catch(() => null)
            : craftTracksHandler
                .fetchOpenSkyTrackCoalesced(icao24, currentEnv)
                .catch(() => null);
          const outcome = await Promise.race([
            wfTask,
            new Promise((resolve) => {
              timer = setTimeout(() => resolve(DEFERRED), budgetMs);
              timer.unref?.();
            }),
          ]).finally(() => {
            if (timer) clearTimeout(timer);
          });
          if (
            outcome &&
            outcome !== DEFERRED &&
            Array.isArray(outcome.points) &&
            outcome.points.length > 0
          ) {
            points = sliceCurrentFlightLeg(
              mergeChronologicalTrackPoints([outcome.points, passivePoints]),
            );
            callsign =
              callsign || sanitizeAircraftCallsign(outcome.callsign || '');
            shieldMode = outcome.fromCache
              ? 'coalesced-cache'
              : outcome.source
                ? `waterfall-${outcome.source}`
                : 'coalesced-opensky';
          }
        }
        if (points.length === 0 && passivePoints.length > 0) {
          points = passivePoints;
          shieldMode = 'passive-ring';
        }
      } catch {
        /* always degrade cleanly to schema-valid HTTP 200 */
      }

      const pathRows = points.map((pt) => [
        Math.floor(Number(pt.t) || Math.floor(now() / 1000)),
        Number(pt.lat),
        Number(pt.lon),
        Number.isFinite(Number(pt.altMeters)) ? Number(pt.altMeters) : 0,
        Number.isFinite(Number(pt.heading)) ? Number(pt.heading) : null,
        Boolean(pt.onGround),
      ]);
      const startTime = pathRows.length > 0 ? pathRows[0][0] : 0;
      const endTime =
        pathRows.length > 0 ? pathRows[pathRows.length - 1][0] : 0;
      return sendJson(
        res,
        200,
        {
          icao24,
          callsign: callsign || '',
          startTime,
          endTime,
          path: pathRows,
        },
        { 'X-OLIV-Track-Shield': shieldMode },
      );
    }

    // /api/adsblol/trace & /api/military/track
    const hex = String(
      parsedUrl.searchParams.get('hex') ||
        parsedUrl.searchParams.get('icao24') ||
        parsedUrl.searchParams.get('icao') ||
        '',
    )
      .replace(/^~/, '')
      .trim()
      .toLowerCase();
    if (!/^[0-9a-f]{4,8}$/.test(hex)) {
      return sendJson(res, 400, {
        error: 'hex must be a hexadecimal string',
      });
    }

    let points = [];
    let callsign = callsignHint;
    let shieldMode = 'fallback-empty';
    try {
      if (
        typeof craftTracksHandler?.fetchFlightWaterfallCoalesced === 'function'
      ) {
        const DEFERRED = Symbol('mil_waterfall_deferred');
        let timer = null;
        const outcome = await Promise.race([
          craftTracksHandler
            .fetchFlightWaterfallCoalesced(hex, currentEnv, {
              callsign,
              liveLat,
              liveLon,
            })
            .catch(() => null),
          new Promise((resolve) => {
            timer = setTimeout(
              () => resolve(DEFERRED),
              Math.min(
                interactiveBudgetMs,
                FLIGHT_WATERFALL_INTERACTIVE_CAP_MS,
              ),
            );
            timer.unref?.();
          }),
        ]).finally(() => {
          if (timer) clearTimeout(timer);
        });
        if (
          outcome &&
          outcome !== DEFERRED &&
          Array.isArray(outcome.points) &&
          outcome.points.length > 0
        ) {
          points = outcome.points;
          callsign =
            callsign || sanitizeAircraftCallsign(outcome.callsign || '');
          shieldMode = outcome.source
            ? `waterfall-${outcome.source}`
            : 'coalesced-waterfall';
        }
      } else if (
        typeof craftTracksHandler?.fetchTar1090TraceCoalesced === 'function'
      ) {
        const resTrace = await craftTracksHandler
          .fetchTar1090TraceCoalesced(
            hex,
            GLOBE_ADSB_LOL_TRACES_BASE,
            'adsb_lol_trace',
          )
          .catch(() => null);
        if (
          resTrace &&
          Array.isArray(resTrace.points) &&
          resTrace.points.length > 0
        ) {
          points = resTrace.points;
          callsign = callsign || sanitizeAircraftCallsign(resTrace.callsign);
          shieldMode = 'coalesced-adsblol';
        }
      }
      if (points.length === 0 && trackRecorder?.getFlightTrack) {
        const recorded = await trackRecorder
          .getFlightTrack(hex)
          .catch(() => null);
        if (
          recorded &&
          Array.isArray(recorded.points) &&
          recorded.points.length > 0
        ) {
          points = recorded.points;
          callsign = callsign || sanitizeAircraftCallsign(recorded.callsign);
          shieldMode = 'passive-ring';
        }
      }
    } catch {
      /* always degrade cleanly to schema-valid HTTP 200 */
    }

    const baseSec =
      points.length > 0
        ? Math.floor(Number(points[0].t) || Math.floor(now() / 1000))
        : Math.floor(now() / 1000);
    const traceRows = points.map((pt) => {
      const tSec = Math.floor(Number(pt.t) || baseSec);
      const altVal = pt.onGround
        ? 'ground'
        : Number.isFinite(Number(pt.altMeters))
          ? Math.round(Number(pt.altMeters) * FEET_PER_METER)
          : 0;
      return [
        Math.max(0, tSec - baseSec),
        Number(pt.lat),
        Number(pt.lon),
        altVal,
        Number.isFinite(Number(pt.speed)) ? Number(pt.speed) : null,
        Number.isFinite(Number(pt.heading)) ? Number(pt.heading) : null,
      ];
    });
    return sendJson(
      res,
      200,
      {
        icao: hex,
        ...(callsign ? { flight: callsign } : {}),
        timestamp: baseSec,
        trace: traceRows,
      },
      { 'X-OLIV-Track-Shield': shieldMode },
    );
  };
}
