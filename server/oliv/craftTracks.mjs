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
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getOpenSkyToken } from '../providers/aircraft/opensky.js';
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
} from './cloudAuthGate.mjs';
import {
  buildMaritimeWakeSegments,
  evaluateVesselDepBanner,
} from './maritimeFairways.mjs';
import {
  OPENWATERS_USER_AGENT,
  OPENWATERS_VESSELS_URL,
  normalizeOpenWatersTrackPayload,
} from './openWatersAis.mjs';
import {
  OPENSKY_FAST_TIMEOUT_MS,
  OPENSKY_SHARED_COOLDOWN_MS,
  TRACE_HOST_403_COOLDOWN_MS,
  createHostCooldownBreaker,
} from './openSkyCircuitBreaker.mjs';
import { ADSB_FI_BASE, ADSB_LOL_BASE } from './resilientProxies.mjs';
import { sanitizeEnvSecret } from './upstashCache.mjs';

export const TRACK_UPSTREAM_TIMEOUT_MS = 4_500;
export const TRACE_SHARD_TIMEOUT_MS = 1_500;
export const OPENSKY_TRACK_TIMEOUT_MS = OPENSKY_FAST_TIMEOUT_MS; // 1800ms
export const ROUTE_PRIMARY_TIMEOUT_MS = 1_500;
export const ROUTE_LOOKUP_TIMEOUT_MS = 1_500;
export const ROUTE_TURNAROUND_SHIFT_DEG = 90;
export const CALLSIGN_ROUTE_CACHE_TTL_MS = 6 * 3_600_000; // 6h
export const TRACK_CACHE_MAX_ENTRIES = 256;
export const TRACK_CACHE_MAX_BYTES = 12 * 1024 * 1024;
export const TRACK_CACHE_TTL_MS = 15 * 60_000;
export const VESSEL_TRACK_CACHE_TTL_MS = OPENWATERS_TRACK_CACHE_TTL_MS; // 120s
export const CURRENT_LEG_MAX_GAP_SEC = 25 * 60; // 25 minutes
export const TAKEOFF_GROUND_ALT_FEET = 1_500;
export const ORIGIN_ARC_MIN_DISTANCE_KM = 15;
export const ROTORCRAFT_LOW_SPEED_KT = 25;
export const ROTORCRAFT_HOVER_DEDUPE_M = 45;
export const ANCHOR_SPEED_THRESHOLD_KT = 0.5;
export const ANCHOR_SWELL_SPEED_KT = 1.8;
export const ANCHOR_ORDER_SPEED_KT = 2.2;
export const ANCHOR_LOW_SPEED_KT = 2.5;
export const ANCHOR_JITTER_RADIUS_M = 80;
export const ANCHOR_SWING_RADIUS_M = 2_000;
export const ANCHOR_MIN_DISPLACEMENT_M = 5_000;
export const ANCHOR_TRANSIT_MIN_FIXES = 4;
export const ANCHOR_TRANSIT_MIN_SPEED_KT = 4.0;
export const ANCHOR_TRANSIT_MIN_DISPLACEMENT_M = 5_000;
export const ANCHOR_APPROACH_DROP_SPEED_KT = 3.0;
export const ANCHOR_APPROACH_ZONE_RADIUS_M = 2_000;
export const ANCHOR_MIN_DWELL_SEC = 30 * 60; // 30 minutes
export const ANCHOR_PRE_HISTORY_MAX_SEC = 6 * 3_600; // 6 hours
export const STALE_POS_THRESHOLD_SEC = 30 * 60; // 30 minutes
export const VESSEL_ANCHORED_LOOKBACK_HOURS = 168; // 7 days (72h-168h window)
export const ADSB_FI_TRACES_BASE = 'https://globe.adsb.fi/data/traces';
export const GLOBE_ADSB_LOL_TRACES_BASE = 'https://globe.adsb.lol/data/traces';
export const ADSB_LOL_TRACES_BASE = GLOBE_ADSB_LOL_TRACES_BASE;
export const HEXDB_ROUTE_URL = 'https://hexdb.io/api/v1/route/icao';
export const ADSB_LOL_ROUTESET_V2_URL = 'https://api.adsb.lol/v2/routeset';
export const ADSB_LOL_ROUTESET_V0_URL = 'https://api.adsb.lol/api/0/routeset';
export const ADSBDB_CALLSIGN_URL = 'https://api.adsbdb.com/v0/callsign';

const MAX_UPSTREAM_TRACK_BYTES = 2 * 1024 * 1024;
const MAX_MERGED_POINTS = 1_024;
const OPENSKY_TRACKS_URL = 'https://opensky-network.org/api/tracks/all';
const OPENSKY_OAUTH_TOKEN_URL =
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
  ['WSSS', 'SIN', 'Singapore Changi', 1.3502, 103.9944],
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
      String(fallbackCode || '')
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
  if (codeParts.length >= 3) {
    for (let i = 0; i < codeParts.length - 1; i += 1) {
      const oAp = normalizeRouteAirportObject(airportsArr[i], codeParts[i]);
      const dAp = normalizeRouteAirportObject(
        airportsArr[i + 1],
        codeParts[i + 1],
      );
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
  const destinationAirport = normalizeRouteAirportObject(route.destination);
  if (!originAirport && !destinationAirport) return null;
  return {
    originCode: originAirport?.code || null,
    destCode: destinationAirport?.code || null,
    originAirport,
    destinationAirport,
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
 * Inbound Multi-Leg Recovery:
 *  - Invariant A (Origin-to-Pickup Continuation Kink Gate):
 *      When `haversineKm(ORIGIN, P_0) > 45`, requires:
 *        * `angleDiffDeg(initialBearingDeg(ORIGIN, P_0), trackDeg) <= 55`
 *        * `angleDiffDeg(initialBearingDeg(ORIGIN, P_now), liveTrackDeg) <= 60`
 *        * `haversineKm(ORIGIN, P_0) <= haversineKm(ORIGIN, P_now) + 25`
 *  - Invariant B (Corridor Bearing & Cross-Track Gate when DEST exists):
 *      When `dON > 60`:
 *        * `angleDiffDeg(initialBearingDeg(ORIGIN, P_now), initialBearingDeg(ORIGIN, DEST)) <= 40`
 *        * `crossTrackKm <= Math.max(140, 0.18 * dOD)`
 *        * `dON + dND <= Math.max(dOD * 1.30, dOD + 160)`
 *      When `dND > 50`:
 *        * `angleDiffDeg(liveTrackDeg, initialBearingDeg(P_now, DEST)) <= 55`
 *  - Invariant C (Climb-Gradient Overflight Physics Gate):
 *      Rejects `ORIGIN` when `P_0.altFt > 28000` and `haversineKm(ORIGIN, P_0) < 75`.
 *  - Inbound Multi-Leg Recovery:
 *      When rejected on `ORIGIN`, detects inbound flight (`<= 28°`) toward
 *      `ORIGIN` (`< 2200 km`) or `DEST` and surfaces `→ <INBOUND_AIRPORT>` with
 *      zero false departure arc.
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
        dToOrigin < 2_200 &&
        dToOrigin > 5 &&
        angleDiffDeg(effLiveTrack, bToOrigin) <= 28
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
        dToDest < 2_200 &&
        dToDest > 5 &&
        angleDiffDeg(effLiveTrack, bToDest) <= 28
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

    // Invariant C: Climb-Gradient Overflight Physics Gate
    const rawP0AltFt = finiteNum(effP0.altFt);
    const rawP0AltM = finiteNum(effP0.altMeters);
    const p0AltFt =
      rawP0AltFt !== null
        ? rawP0AltFt
        : rawP0AltM !== null
          ? rawP0AltM * FEET_PER_METER
          : null;
    if (p0AltFt !== null && p0AltFt > 28_000 && dOP0 < 75) {
      return checkInboundRecovery('invariant_c_high_cruise_overflight');
    }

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
      const dOD = haversineKm(origin, dest);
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
 * Quota-Conserving 2-Stage Callsign Route Race:
 *  - Stage 1: Races `GET https://hexdb.io/api/v1/route/icao/<CALLSIGN>` and
 *    `GET https://api.adsbdb.com/v0/callsign/<CALLSIGN>` concurrently first
 *    (`1,500 ms` timeout + `15m` per-host breaker).
 *  - Stage 2: Queries `POST https://api.adsb.lol/v2/routeset` ONLY when BOTH
 *    `hexdb.io` and `adsbdb.com` miss (no valid corridor match) AND
 *    `api.adsb.lol` is not in `429`/timeout cooldown (conserving `adsb.lol`'s
 *    `500 req/day` keyless quota).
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
  const hasKinematicContext = Boolean(
    (p0 && Number.isFinite(p0.lat) && Number.isFinite(p0.lon)) ||
    (pNow && Number.isFinite(pNow.lat) && Number.isFinite(pNow.lon)) ||
    (Array.isArray(points) && points.length > 0) ||
    (Number.isFinite(Number(lat)) &&
      Number.isFinite(Number(lon)) &&
      (Number(lat) !== 0 || Number(lon) !== 0)),
  );
  const kinematicCtx = hasKinematicContext
    ? {
        p0,
        pNow:
          pNow ||
          (Number.isFinite(Number(lat)) &&
          Number.isFinite(Number(lon)) &&
          (Number(lat) !== 0 || Number(lon) !== 0)
            ? { lat: Number(lat), lon: Number(lon) }
            : null),
        liveTrackDeg,
        points: Array.isArray(points) ? points : [],
      }
    : null;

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
        const signal = AbortSignal.timeout(primaryTimeoutMs);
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
                lat: Number.isFinite(Number(lat)) ? Number(lat) : 0,
                lng: Number.isFinite(Number(lon)) ? Number(lon) : 0,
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

  // Stage 1: Race hexdb.io and adsbdb.com concurrently first (1,500ms timeout).
  // Early-resolve immediately on the first valid full corridor match so
  // api.adsb.lol/v2/routeset is NEVER touched when either primary provider hits!
  const racePrimary = () =>
    new Promise((resolve) => {
      const primaryTasks = [queryHexdb(), queryAdsbdb()];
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

  // Stage 2: Query api.adsb.lol/v2/routeset ONLY when both hexdb & adsbdb missed
  // (no valid corridor match) and api.adsb.lol is not in cooldown.
  if (!primaryValid && !routeHostBreaker?.isOpen?.('api.adsb.lol', now())) {
    const routesetCand = await queryRouteset();
    if (
      routesetCand &&
      (routesetCand.originAirport || routesetCand.destinationAirport)
    ) {
      allCandidates.push(routesetCand);
    }
  }

  const finalSelected = selectBestKinematicRoute(allCandidates, kinematicCtx);
  if (collectAllCandidates) {
    return { candidates: allCandidates, selected: finalSelected };
  }
  return finalSelected;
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
        altMeters = finiteNum(raw[3]);
        heading = finiteNum(raw[4]);
        onGround = Boolean(raw[5]);
      } else {
        const rawAlt = raw[3];
        if (rawAlt === 'ground') {
          altMeters = 0;
          onGround = true;
        } else {
          const altNum = finiteNum(rawAlt);
          // readsb/tar1090 trace altitudes are barometric feet
          altMeters = altNum !== null ? Math.round(altNum * 0.3048) : null;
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
    if (rawBaro === 'ground') {
      altMeters = 0;
      onGround = true;
    } else {
      const rawAltM = finiteNum(
        props.altMeters ??
          props.baro_altitude ??
          props.geo_altitude ??
          props.alt,
      );
      if (rawAltM !== null) {
        altMeters = rawAltM;
      } else {
        const altFt = finiteNum(rawBaro);
        if (altFt !== null) altMeters = Math.round(altFt * 0.3048);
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
  return {
    t: t ?? Math.floor(Date.now() / 1000),
    lat: Math.round(lat * 1e5) / 1e5,
    lon: Math.round(lon * 1e5) / 1e5,
    ...(altMeters !== null
      ? { altMeters: Math.max(0, Math.round(altMeters)) }
      : {}),
    ...(heading !== null ? { heading: Math.round(heading * 10) / 10 } : {}),
    ...(speed !== null ? { speed: Math.round(speed * 10) / 10 } : {}),
    ...(onGround ? { onGround: true } : {}),
    ...(legBreak ? { legBreak: true } : {}),
    source,
  };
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
 * Deterministic AMSA-style Aids to Navigation (`ATON`) classifier:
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
  const cleanName = String(name || '').trim();
  const spd = finiteNum(speedKt);
  const stationary = spd === null || spd <= ANCHOR_SPEED_THRESHOLD_KT;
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
 * Stage 3.0.5 — Strict `>= 5.0 km / >= 4.0 kt` Transit Gate for `ANCHORED`
 * Vessels & `NAVIGATION AID (ATON)`:
 *  - Classifies `ATON` contacts (`MMSI 99...`, AIS msg-21, or stationary beacon
 *    name) -> `NAVIGATION AID (ATON)` badge, empty wake `[]`, zero start dot.
 *  - Classifies `ANCHORED` whenever:
 *      * `speed <= 1.8 kt`, OR
 *      * `navStatus` in `[1, 5]`, OR
 *      * `FOR ORDER` / `ORDERS` / `ANCHOR` destination with `speed <= 2.2 kt`, OR
 *      * explicit `isStationaryBeacon`.
 *  - Requires a verified recent sea transit — at least `4` consecutive fixes
 *    with `speed >= 4.0 kt` covering `>= 5.0 km` net displacement away from
 *    the current hull position within the past `6 hours` — before rendering
 *    any wake.
 *  - If no such transit exists (`CLEAROCEAN MARAUDER` 0.9 kt, `NIKOLAOS A`,
 *    `YANGZE 51`, `WINTER COVE` 11h stale), clears wake to `[]` and hides the
 *    start dot completely (`hideStartDot: true`).
 *  - If a genuine recent transit exists, truncates cleanly where vessel speed
 *    dropped `< 3.0 kt` entering the `2,000 m` anchorage zone and connects ONE
 *    straight segment directly to the hull (zero post-arrival chain squiggles).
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
    speedKt !== null && Number.isFinite(Number(speedKt))
      ? Number(speedKt)
      : sorted.length > 0 && Number.isFinite(sorted[sorted.length - 1].speed)
        ? sorted[sorted.length - 1].speed
        : null;
  const anchorRef = sorted.length > 0 ? sorted[sorted.length - 1] : null;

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

  const navStatusNum = finiteNum(navStatus);
  const isNavAnchored = navStatusNum === 1 || navStatusNum === 5;
  const isOrderDest = ANCHOR_DEST_RE.test(String(destination || ''));

  const isAnchored =
    Boolean(isStationaryBeacon) ||
    (latestSpeed !== null && latestSpeed <= swellSpeedKt) ||
    isNavAnchored ||
    (isOrderDest && (latestSpeed === null || latestSpeed <= orderSpeedKt));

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

  // Compute net max displacement across raw fixes for telemetry reporting
  let rawMaxDispM = 0;
  for (const pt of sorted) {
    const d = haversineMeters(pt.lat, pt.lon, anchorRef.lat, anchorRef.lon);
    if (d > rawMaxDispM) rawMaxDispM = d;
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
    vesselName = String(
      single.name || single.ship_name || single.vessel_name || '',
    ).trim();
    destination = String(single.destination || single.dest || '').trim();
    const pt = normalizeTrackPoint(payload, fallbackSource);
    if (pt) points.push(pt);
  }
  return { vesselName, destination, points };
}

/**
 * Compute honest `TAKEOFF` vs `TRACK START` classification and optional
 * departure-airport geodesic origin arc metadata.
 */
export function buildAircraftOriginMetadata(
  points = [],
  { originAirport = null, callsign = '' } = {},
) {
  const first = Array.isArray(points) && points.length > 0 ? points[0] : null;
  if (!first) {
    return {
      startsOnGround: false,
      firstAltFeet: null,
      labelKind: 'TRACK_START',
      originLabel: callsign ? `${callsign} TRACK START` : 'TRACK START',
      originArc: null,
    };
  }
  const firstAltFeet =
    first.altMeters !== undefined && first.altMeters !== null
      ? Math.round(first.altMeters * FEET_PER_METER)
      : null;
  const startsOnGround = Boolean(
    first.onGround === true ||
    (firstAltFeet !== null && firstAltFeet <= TAKEOFF_GROUND_ALT_FEET),
  );
  const prefix = callsign ? `${callsign} ` : '';
  let originLabel = `${prefix}TAKEOFF`;
  if (!startsOnGround) {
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
  if (originAirport && !startsOnGround) {
    const distKm =
      haversineMeters(
        originAirport.lat,
        originAirport.lon,
        first.lat,
        first.lon,
      ) / 1000;
    if (distKm > ORIGIN_ARC_MIN_DISTANCE_KM) {
      const depCode =
        originAirport.iata || originAirport.icao || originAirport.code;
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
    firstAltFeet,
    labelKind: startsOnGround ? 'TAKEOFF' : 'TRACK_START',
    originLabel,
    originArc,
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
  openSkyTimeoutMs = OPENSKY_TRACK_TIMEOUT_MS,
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
  traceHostBreaker = null,
  routeHostBreaker = null,
  adsbFiSerializer = null,
  openWatersTrackGuard = null,
  trackRecorder = null,
  auSweeper = null,
} = {}) {
  const activeFetch =
    typeof fetchImpl === 'function'
      ? fetchImpl
      : (...args) => globalThis.fetch(...args);
  const usingCustomFetch = typeof fetchImpl === 'function';
  let localTokenCache = null;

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

  const routeCache = createBoundedTrackCache({
    maxEntries: 512,
    maxBytes: 2 * 1024 * 1024,
    ttlMs: CALLSIGN_ROUTE_CACHE_TTL_MS,
    now,
  });

  async function resolveActiveOpenSkyToken(currentEnv) {
    if (openSkyBreaker?.isOpen?.(now())) return null;
    if (typeof resolveOpenSkyToken === 'function') {
      const TIMED_OUT = Symbol('opensky_token_timeout');
      const token = await Promise.race([
        resolveOpenSkyToken(currentEnv),
        new Promise((resolve) =>
          setTimeout(() => resolve(TIMED_OUT), openSkyTimeoutMs).unref?.(),
        ),
      ]);
      if (token === TIMED_OUT) {
        openSkyBreaker?.trip?.(
          'opensky_oauth_timeout',
          504,
          OPENSKY_SHARED_COOLDOWN_MS,
          now(),
        );
        return null;
      }
      return token;
    }
    const clientId = sanitizeEnvSecret(currentEnv?.OPENSKY_CLIENT_ID);
    const clientSecret = sanitizeEnvSecret(currentEnv?.OPENSKY_CLIENT_SECRET);
    if (!clientId || !clientSecret) return null;

    // Reuse upstream cached OAuth2 helper whenever running against process.env + default fetch
    if (
      !usingCustomFetch &&
      sanitizeEnvSecret(process.env.OPENSKY_CLIENT_ID) === clientId &&
      sanitizeEnvSecret(process.env.OPENSKY_CLIENT_SECRET) === clientSecret
    ) {
      const TIMED_OUT = Symbol('opensky_shared_token_timeout');
      const shared = await Promise.race([
        getOpenSkyToken(),
        new Promise((resolve) =>
          setTimeout(() => resolve(TIMED_OUT), openSkyTimeoutMs).unref?.(),
        ),
      ]);
      if (shared === TIMED_OUT) {
        openSkyBreaker?.trip?.(
          'opensky_oauth_timeout',
          504,
          OPENSKY_SHARED_COOLDOWN_MS,
          now(),
        );
        return null;
      }
      if (shared) return shared;
    }

    const nowMs = now();
    if (
      localTokenCache &&
      localTokenCache.clientId === clientId &&
      localTokenCache.expiresAt > nowMs + 60_000
    ) {
      return localTokenCache.token;
    }

    const signal = AbortSignal.timeout(openSkyTimeoutMs);
    const res = await activeFetch(OPENSKY_OAUTH_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      signal,
      body: `grant_type=client_credentials&client_id=${encodeURIComponent(clientId)}&client_secret=${encodeURIComponent(clientSecret)}`,
    });
    if (!res.ok) {
      if (res.status === 403 || res.status === 429) {
        openSkyBreaker?.trip?.(
          `opensky_oauth_http_${res.status}`,
          res.status,
          OPENSKY_SHARED_COOLDOWN_MS,
          now(),
        );
      }
      void res.body?.cancel?.().catch?.(() => {});
      return null;
    }
    const data = await readResponseJsonCapped(res, 64 * 1024, signal);
    const token =
      typeof data?.access_token === 'string' ? data.access_token : null;
    if (!token) return null;
    const expiresIn = Number(data?.expires_in);
    localTokenCache = {
      clientId,
      token,
      expiresAt: nowMs + (Number.isFinite(expiresIn) ? expiresIn : 1800) * 1000,
    };
    return token;
  }

  async function fetchTar1090TraceShards(icao24, baseUrl, sourceTag) {
    let hostKey = sourceTag;
    try {
      hostKey = new URL(baseUrl).hostname.toLowerCase();
    } catch {
      /* fallback host key */
    }
    // Stage 3.0.5: Permanently disable all server requests to `globe.adsb.fi`
    // to prevent Cloudflare 403 ban-counter penalties on opendata.adsb.fi.
    if (
      hostKey === 'globe.adsb.fi' ||
      /(?:^|\/\/)globe\.adsb\.fi(?:\/|$)/i.test(String(baseUrl || ''))
    ) {
      return { callsign: '', points: [], circuitBroken: false, disabled: true };
    }
    if (traceHostBreaker?.isOpen?.(hostKey, now())) {
      return { callsign: '', points: [], circuitBroken: true };
    }

    const shardTimeout = Math.min(timeoutMs, traceTimeoutMs);
    const last2 = icao24.slice(-2);
    const urls =
      baseUrl === GLOBE_ADSB_LOL_TRACES_BASE
        ? [
            `${baseUrl}/${encodeURIComponent(last2)}/${encodeURIComponent(icao24)}.json`,
            `${baseUrl}/${encodeURIComponent(last2)}/trace_recent_${encodeURIComponent(icao24)}.json`,
            `${baseUrl}/${encodeURIComponent(last2)}/trace_full_${encodeURIComponent(icao24)}.json`,
          ]
        : [
            `${baseUrl}/${encodeURIComponent(last2)}/trace_recent_${encodeURIComponent(icao24)}.json`,
            `${baseUrl}/${encodeURIComponent(last2)}/trace_full_${encodeURIComponent(icao24)}.json`,
          ];
    let callsign = '';
    const collected = [];
    const results = await Promise.allSettled(
      urls.map(async (url) => {
        try {
          const signal = AbortSignal.timeout(shardTimeout);
          const resp = await activeFetch(url, {
            headers: {
              Accept: 'application/json',
              'User-Agent': TRACK_USER_AGENT,
            },
            signal,
          });
          if (!resp.ok) {
            if (resp.status === 403 || resp.status === 429) {
              traceHostBreaker?.trip?.(
                hostKey,
                resp.status,
                TRACE_HOST_403_COOLDOWN_MS,
                now(),
              );
            }
            void resp.body?.cancel?.().catch?.(() => {});
            return null;
          }
          const raw = await readResponseJsonCapped(
            resp,
            MAX_UPSTREAM_TRACK_BYTES,
            signal,
          );
          return parseAdsbAircraftTrace(raw, sourceTag);
        } catch (err) {
          if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
            traceHostBreaker?.trip?.(
              hostKey,
              504,
              TRACE_HOST_403_COOLDOWN_MS,
              now(),
            );
          }
          return null;
        }
      }),
    );
    for (const outcome of results) {
      if (outcome.status !== 'fulfilled' || !outcome.value) continue;
      if (!callsign && outcome.value.callsign) {
        callsign = outcome.value.callsign;
      }
      if (outcome.value.points.length > 0) {
        collected.push(outcome.value.points);
      }
    }
    const merged = mergeChronologicalTrackPoints(collected);
    const currentLeg = sliceCurrentFlightLeg(merged);
    return { callsign, points: currentLeg, circuitBroken: false };
  }

  async function fetchEdgeTraceRelay(icao24, currentEnv) {
    const relayBase = sanitizeEnvSecret(currentEnv?.OLIV_EDGE_TRACE_RELAY_URL);
    if (!relayBase || !/^https?:\/\//i.test(relayBase)) {
      return { callsign: '', points: [], configured: false };
    }
    let hostKey = 'edge_trace_relay';
    try {
      hostKey = new URL(relayBase).hostname.toLowerCase();
    } catch {
      return { callsign: '', points: [], configured: false };
    }
    if (traceHostBreaker?.isOpen?.(hostKey, now())) {
      return {
        callsign: '',
        points: [],
        configured: true,
        circuitBroken: true,
      };
    }
    const sep = relayBase.includes('?') ? '&' : '?';
    const url = `${relayBase}${sep}icao=${encodeURIComponent(icao24)}`;
    try {
      const shardTimeout = Math.min(timeoutMs, traceTimeoutMs);
      const signal = AbortSignal.timeout(shardTimeout);
      const resp = await activeFetch(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': TRACK_USER_AGENT,
        },
        signal,
      });
      if (!resp.ok) {
        if (resp.status === 403) {
          traceHostBreaker?.trip?.(
            hostKey,
            403,
            TRACE_HOST_403_COOLDOWN_MS,
            now(),
          );
        }
        void resp.body?.cancel?.().catch?.(() => {});
        return { callsign: '', points: [], configured: true };
      }
      const raw = await readResponseJsonCapped(
        resp,
        MAX_UPSTREAM_TRACK_BYTES,
        signal,
      );
      const parsed = parseAdsbAircraftTrace(raw, 'edge_trace_relay');
      return {
        callsign: parsed.callsign,
        points: sliceCurrentFlightLeg(parsed.points),
        configured: true,
      };
    } catch (err) {
      if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
        traceHostBreaker?.trip?.(
          hostKey,
          504,
          TRACE_HOST_403_COOLDOWN_MS,
          now(),
        );
      }
      return { callsign: '', points: [], configured: true };
    }
  }

  async function resolveRouteWithCache(callsign, kinematicCtx) {
    const clean = String(callsign || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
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
      if (evaluated && !evaluated.rejectedAll) {
        return { ...evaluated, routeTurnaroundInvalidated: false };
      }
      if (cached.complete) {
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
        cachedTrackDeg: liveTrackDeg,
      });
    } else if (resolved) {
      routeCache.set(clean, {
        candidates:
          resolved.originAirport || resolved.destinationAirport
            ? [resolved]
            : cached?.candidates || [],
        complete: true,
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
    let callsign = String(callsignHint || '').trim();
    let tier1APoints = [];
    let tier1ASource = '';
    let tier1BPoints = [];
    const tier2Points = [];
    let openSkySkippedByBreaker = false;
    let routeTurnaroundInvalidated = false;

    // Tier 1A: Keyless globe.adsb.lol (ODbL) -> optional OLIV_EDGE_TRACE_RELAY_URL
    // (`globe.adsb.fi` is permanently disabled to avoid Cloudflare 403 ban penalties)
    try {
      const lolTrace = await fetchTar1090TraceShards(
        icao24,
        GLOBE_ADSB_LOL_TRACES_BASE,
        'adsb_lol_trace',
      );
      if (!callsign && lolTrace.callsign) callsign = lolTrace.callsign;
      if (lolTrace.points.length > tier1APoints.length) {
        tier1APoints = lolTrace.points;
        tier1ASource = 'adsb_lol_trace';
      }
    } catch {
      /* continue to optional edge relay / OpenSky OAuth2 / Tier 2 */
    }

    if (tier1APoints.length < 2) {
      try {
        const edgeTrace = await fetchEdgeTraceRelay(icao24, currentEnv);
        if (!callsign && edgeTrace.callsign) callsign = edgeTrace.callsign;
        if (edgeTrace.points.length > tier1APoints.length) {
          tier1APoints = edgeTrace.points;
          tier1ASource = 'edge_trace_relay';
        }
      } catch {
        /* non-fatal edge relay error */
      }
    }

    // Tier 1B: Authenticated OpenSky OAuth2 /api/tracks/all (1800ms cap + shared 15m breaker)
    const hasOpenSkyCreds = Boolean(
      sanitizeEnvSecret(currentEnv?.OPENSKY_CLIENT_ID) &&
      sanitizeEnvSecret(currentEnv?.OPENSKY_CLIENT_SECRET),
    );
    if (hasOpenSkyCreds || typeof resolveOpenSkyToken === 'function') {
      if (openSkyBreaker?.isOpen?.(now())) {
        openSkySkippedByBreaker = true;
      } else {
        try {
          const token = await resolveActiveOpenSkyToken(currentEnv);
          if (token) {
            const signal = AbortSignal.timeout(openSkyTimeoutMs);
            const url = `${OPENSKY_TRACKS_URL}?icao24=${encodeURIComponent(icao24)}&time=0`;
            const resp = await activeFetch(url, {
              headers: {
                Accept: 'application/json',
                Authorization: `Bearer ${token}`,
                'User-Agent': TRACK_USER_AGENT,
              },
              signal,
            });
            if (resp.ok) {
              openSkyBreaker?.recordSuccess?.();
              const raw = await readResponseJsonCapped(
                resp,
                MAX_UPSTREAM_TRACK_BYTES,
                signal,
              );
              if (raw?.callsign) callsign = String(raw.callsign).trim();
              const rawOpenSky = [];
              if (Array.isArray(raw?.path)) {
                for (const row of raw.path) {
                  const pt = normalizeTrackPoint(row, 'opensky');
                  if (pt) rawOpenSky.push(pt);
                }
              }
              tier1BPoints = sliceCurrentFlightLeg(rawOpenSky);
            } else {
              if (resp.status === 403 || resp.status === 429) {
                openSkyBreaker?.trip?.(
                  `opensky_tracks_http_${resp.status}`,
                  resp.status,
                  OPENSKY_SHARED_COOLDOWN_MS,
                  now(),
                );
              }
              void resp.body?.cancel?.().catch?.(() => {});
            }
          }
        } catch {
          openSkyBreaker?.trip?.(
            'opensky_tracks_timeout',
            504,
            OPENSKY_SHARED_COOLDOWN_MS,
            now(),
          );
        }
      }
    }

    // Prefer the denser current-leg trace as primary source while merging both chronologically
    if (tier1APoints.length > 0 && tier1BPoints.length > 0) {
      if (tier1APoints.length >= tier1BPoints.length) {
        tiersUsed.push(tier1ASource, 'opensky_oauth2_tracks');
      } else {
        tiersUsed.push('opensky_oauth2_tracks', tier1ASource);
      }
    } else if (tier1APoints.length > 0) {
      tiersUsed.push(tier1ASource);
    } else if (tier1BPoints.length > 0) {
      tiersUsed.push('opensky_oauth2_tracks');
    }

    // Tier 2A: Upstash Redis + Server Ring-Buffer Flight Recorder breadcrumbs (3h TTL)
    if (trackRecorder?.getFlightTrack) {
      try {
        const recorded = await trackRecorder.getFlightTrack(icao24);
        if (!callsign && recorded?.callsign) callsign = recorded.callsign;
        if (Array.isArray(recorded?.points) && recorded.points.length > 0) {
          tier2Points.push(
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

    // Tier 2B: Serialized `opendata.adsb.fi` -> guarded `api.adsb.lol` live state fallback
    if (tier1APoints.length + tier1BPoints.length < 2) {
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
            raw = await readResponseJsonCapped(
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
          if (!callsign && parsed.callsign) callsign = parsed.callsign;
          if (parsed.points.length > 0) {
            tier2Points.push(...parsed.points);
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
            const raw = await readResponseJsonCapped(
              resp,
              MAX_UPSTREAM_TRACK_BYTES,
              signal,
            );
            const parsed = parseAdsbAircraftTrace(raw, 'adsb_lol');
            if (!callsign && parsed.callsign) callsign = parsed.callsign;
            if (parsed.points.length > 0) {
              tier2Points.push(...parsed.points);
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

    // Always fold in bounded rolling server ring-buffer points if available
    const rollingPoints =
      typeof getFlightRollingTrack === 'function'
        ? getFlightRollingTrack(icao24) || []
        : [];
    if (rollingPoints.length > 0) {
      tier2Points.push(
        ...rollingPoints
          .map((pt) => normalizeTrackPoint(pt, 'rolling_flight_cache'))
          .filter(Boolean),
      );
      tiersUsed.push('server_rolling_cache');
    }

    const mergedRaw = mergeChronologicalTrackPoints([
      tier1APoints,
      tier1BPoints,
      tier2Points,
    ]);
    const slicedLeg = sliceCurrentFlightLeg(mergedRaw);
    const smoothed = smoothLowSpeedAircraftTrack(slicedLeg, {
      speedKt: liveSpeedKt,
    });
    const merged = smoothed.points;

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

    let originAirport = resolveAirportByCode(originCode);
    let destinationAirport = resolveAirportByCode(destCode);
    let routeSource = originAirport ? 'query_param' : null;
    let inboundOnly = false;
    let routeRejected = false;
    let kinematicVerdict = null;

    // Validate explicit query-param origin/dest against 3-Invariant Kinematic Gate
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

    // Quota-conserving Callsign Route Race (`hexdb` + `adsbdb` first -> `adsb.lol` fallback only on miss)
    if ((!originAirport || !destinationAirport) && !inboundOnly && callsign) {
      const lookedRoute = await resolveRouteWithCache(callsign, kinematicCtx);
      if (lookedRoute) {
        if (lookedRoute.routeTurnaroundInvalidated) {
          routeTurnaroundInvalidated = true;
        }
        if (lookedRoute.kinematicVerdict) {
          kinematicVerdict = lookedRoute.kinematicVerdict;
        }
        if (lookedRoute.rejectedAll) {
          routeRejected = true;
        } else if (lookedRoute.inboundOnly && lookedRoute.inboundAirport) {
          originAirport = null;
          destinationAirport = lookedRoute.inboundAirport;
          inboundOnly = true;
          routeRejected = false;
          routeSource = lookedRoute.source || 'inbound_recovery';
        } else {
          routeRejected = false;
          if (!originAirport && lookedRoute.originAirport) {
            originAirport = lookedRoute.originAirport;
            routeSource = lookedRoute.source || 'callsign_route';
          }
          if (!destinationAirport && lookedRoute.destinationAirport) {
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
        openSkySkippedByBreaker || Boolean(openSkyBreaker?.isOpen?.(now())),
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
    } = {},
  ) {
    const tiersUsed = [];
    const rollingMeta =
      typeof getVesselRollingMeta === 'function'
        ? getVesselRollingMeta(mmsi) || null
        : null;
    let vesselName = String(vesselNameHint || rollingMeta?.name || '').trim();
    let destination = String(
      destinationHint || rollingMeta?.destination || '',
    ).trim();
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
    const isAnchoredRequest = Boolean(
      extended ||
      isStationaryBeacon ||
      navStatusNum === 1 ||
      navStatusNum === 5 ||
      (speedKt !== null && speedKt <= ANCHOR_SWELL_SPEED_KT) ||
      (ANCHOR_DEST_RE.test(destination) &&
        (speedKt === null || speedKt <= ANCHOR_ORDER_SPEED_KT)) ||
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

    // Tier 1: Guarded Open Waters `/v1/` REST track query (`<= 8 req/min` token bucket,
    // `120s` per-MMSI cache, same-MMSI coalescing, `Retry-After` breaker, single request).
    // When rate-capped, skip upstream immediately and return passive breadcrumbs (`HTTP 200`).
    const apiKey = sanitizeEnvSecret(currentEnv?.OPENWATERS_API_KEY);
    const headers = {
      Accept: 'application/json',
      'User-Agent': OPENWATERS_USER_AGENT,
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    };
    const nowMs = now();
    const nowSec = Math.floor(nowMs / 1000);
    const fromIso = new Date(nowMs - lookbackHours * 3_600_000).toISOString();
    const toIso = new Date(nowMs).toISOString();
    const trackUrl = `${OPENWATERS_VESSELS_URL}/${encodeURIComponent(mmsi)}/track?from=${encodeURIComponent(fromIso)}&to=${encodeURIComponent(toIso)}`;

    const cachedOw = effectiveOpenWatersTrackGuard.getCached(mmsi, nowMs);
    if (cachedOw) {
      if (!vesselName && cachedOw.vesselName) vesselName = cachedOw.vesselName;
      if (!destination && cachedOw.destination) {
        destination = cachedOw.destination;
      }
      if (Array.isArray(cachedOw.points) && cachedOw.points.length > 0) {
        tier1Points.push(...cachedOw.points);
        tiersUsed.push(cachedOw.source || 'openwaters_rest_cached');
      }
    } else {
      const coalesced = effectiveOpenWatersTrackGuard.coalesce(
        mmsi,
        async () => {
          const checkNow = now();
          const recheck = effectiveOpenWatersTrackGuard.getCached(
            mmsi,
            checkNow,
          );
          if (recheck) return recheck;
          if (!effectiveOpenWatersTrackGuard.tryConsume(checkNow)) {
            return {
              vesselName: '',
              destination: '',
              points: [],
              source: null,
              rateCapped: true,
            };
          }
          try {
            const signal = AbortSignal.timeout(timeoutMs);
            const resp = await activeFetch(trackUrl, { headers, signal });
            if (resp.status === 429 || resp.status === 503) {
              effectiveOpenWatersTrackGuard.tripCooldown(resp, now());
              void resp.body?.cancel?.().catch?.(() => {});
              return {
                vesselName: '',
                destination: '',
                points: [],
                source: null,
                rateCapped: true,
              };
            }
            if (!resp.ok) {
              void resp.body?.cancel?.().catch?.(() => {});
              return {
                vesselName: '',
                destination: '',
                points: [],
                source: null,
                rateCapped: false,
              };
            }
            const raw = await readResponseJsonCapped(
              resp,
              MAX_UPSTREAM_TRACK_BYTES,
              signal,
            );
            const sourceTag = apiKey
              ? 'openwaters_rest_keyed'
              : 'openwaters_rest_keyless';
            const parsed = parseOpenWatersVesselDetail(raw, sourceTag);
            const packed = {
              vesselName: parsed.vesselName,
              destination: parsed.destination,
              points: parsed.points,
              source: sourceTag,
              rateCapped: false,
            };
            effectiveOpenWatersTrackGuard.setCached(mmsi, packed, now());
            return packed;
          } catch {
            return {
              vesselName: '',
              destination: '',
              points: [],
              source: null,
              rateCapped: false,
            };
          }
        },
      );
      const owResult = await coalesced.promise;
      if (owResult?.rateCapped) {
        openWatersRateCapped = true;
      }
      if (!vesselName && owResult?.vesselName) vesselName = owResult.vesselName;
      if (!destination && owResult?.destination) {
        destination = owResult.destination;
      }
      if (Array.isArray(owResult?.points) && owResult.points.length > 0) {
        tier1Points.push(...owResult.points);
        tiersUsed.push(
          owResult.source ||
            (apiKey ? 'openwaters_rest_keyed' : 'openwaters_rest_keyless'),
        );
      }
    }

    // Tier 2A: Upstash Redis + Server 12h AIS Ring-Buffer (`oliv:vtrack:<mmsi>`)
    if (trackRecorder?.getVesselTrack) {
      try {
        const recorded = await trackRecorder.getVesselTrack(mmsi);
        if (!vesselName && recorded?.name) vesselName = recorded.name;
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

    const mergedRaw = mergeChronologicalTrackPoints([tier1Points, tier2Points]);
    const latestPosEpochSec = toEpochSec(
      posEpochHint,
      mergedRaw.length > 0
        ? mergedRaw[mergedRaw.length - 1].t
        : (rollingMeta?.posEpochSec ?? null),
    );
    const stalePill = formatStalePositionPill(latestPosEpochSec, nowSec);

    const jitter = filterVesselAnchorJitter(mergedRaw, speedKt, {
      isStationaryBeacon,
      mmsi,
      name: vesselName,
      destination,
      navStatus,
      shipType,
      aisMsgType,
      nowSec,
    });

    const fairway =
      !jitter.suppressWakeSpike && jitter.points.length >= 2
        ? buildMaritimeWakeSegments(jitter.points)
        : {
            segments: [],
            landCrossingsSuppressed: 0,
            estimatedChannelCount: 0,
            splitCount: 0,
            crossedPolygons: [],
          };

    const depEval =
      !jitter.suppressWakeSpike && jitter.points.length >= 2
        ? evaluateVesselDepBanner(jitter.points, {
            currentSpeedKt: speedKt,
            isAnchored: jitter.isAnchored,
            isAton: jitter.isAton,
            nowSec,
          })
        : {
            showDepBanner: false,
            omitDepBanner: true,
            reason: jitter.isAton ? 'aton' : 'anchored_or_suppressed',
          };

    return {
      ok: true,
      kind: 'vessel',
      mmsi,
      vesselName: vesselName || null,
      destination: destination || null,
      lookbackHours,
      isAton: Boolean(jitter.isAton),
      atonReason: jitter.atonReason || null,
      isAnchored: jitter.isAnchored,
      totalDisplacementMeters: jitter.totalDisplacementMeters,
      anchoredSuppressed: jitter.suppressWakeSpike,
      hasExternalApproach: jitter.hasExternalApproach,
      hasVerifiedRecentTransit: Boolean(jitter.hasVerifiedRecentTransit),
      hideStartDot: Boolean(jitter.hideStartDot),
      anchorPosition: jitter.anchorPosition || null,
      openWatersRateCapped,
      trimmedPreAnchorCount: jitter.trimmedPreAnchorCount || 0,
      statusBadge: jitter.statusBadge,
      cardStatusBadge: jitter.cardStatusBadge || jitter.statusBadge,
      suppressAnchoredBillboard: Boolean(jitter.suppressAnchoredBillboard),
      stalePill,
      posEpochSec: latestPosEpochSec,
      showDepBanner: depEval.showDepBanner,
      omitDepBanner: depEval.omitDepBanner,
      depBannerReason: depEval.reason,
      segments: fairway.segments,
      landCrossingsSuppressed: fairway.landCrossingsSuppressed,
      estimatedChannelCount: fairway.estimatedChannelCount,
      splitCount: fairway.splitCount,
      crossedPolygons: fairway.crossedPolygons,
      tiersUsed: [...new Set(tiersUsed)],
      source:
        tiersUsed[0] ||
        (openWatersRateCapped
          ? 'passive_rate_capped_fallback'
          : 'client_live_only'),
      pointCount: jitter.points.length,
      points: jitter.points,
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
      responseCache.set(cacheKey, result);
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
      const vesselNameHint = String(parsedUrl.searchParams.get('name') || '')
        .trim()
        .slice(0, 64);
      const shipTypeHint = String(parsedUrl.searchParams.get('type') || '')
        .trim()
        .slice(0, 32);
      const destinationHint = String(parsedUrl.searchParams.get('dest') || '')
        .trim()
        .slice(0, 64);
      const navStatusHint = finiteNum(parsedUrl.searchParams.get('navStatus'));
      const aisMsgTypeHint = finiteNum(parsedUrl.searchParams.get('msgType'));
      const posEpochHint = finiteNum(parsedUrl.searchParams.get('posEpoch'));

      const anchBucket =
        extended ||
        isStationaryBeacon ||
        navStatusHint === 1 ||
        navStatusHint === 5 ||
        (speedKt !== null && speedKt <= ANCHOR_SWELL_SPEED_KT) ||
        (requestedHours !== null && requestedHours >= 72)
          ? `anch:${isStationaryBeacon ? 'b:' : ''}${requestedHours || VESSEL_ANCHORED_LOOKBACK_HOURS}`
          : 'std';
      const metaKey = `${vesselNameHint.slice(0, 16)}:${navStatusHint ?? ''}:${aisMsgTypeHint ?? ''}`;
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
      });
      responseCache.set(cacheKey, result, vesselTtlMs);
      return sendJson(res, 200, {
        ...result,
        cacheStatus: 'MISS',
        cacheStats: responseCache.stats(),
      });
    }

    if (pathname === '/stats') {
      return sendJson(res, 200, {
        ok: true,
        cacheStats: responseCache.stats(),
        routeCacheStats: routeCache.stats(),
        openSkyBreaker: openSkyBreaker?.getStatus?.(now()) || null,
        adsbFiSerializer: adsbFiSerializer?.getStats?.(now()) || null,
        openWatersTrackGuard: effectiveOpenWatersTrackGuard.getStats(now()),
        trackRecorder: trackRecorder?.getStats?.() || null,
        auSweeper: auSweeper?.getStats?.() || null,
      });
    }

    return next ? next() : sendJson(res, 404, { error: 'Not found' });
  });

  handler.getCacheStats = () => responseCache.stats();
  handler.getOpenWatersGuardStats = () =>
    effectiveOpenWatersTrackGuard.getStats(now());
  handler.clearCache = () => {
    responseCache.clear();
    routeCache.clear();
    effectiveOpenWatersTrackGuard.reset();
  };
  return handler;
}
