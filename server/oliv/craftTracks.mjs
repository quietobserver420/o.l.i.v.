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
  OLIV_CLOUD_AUTH_VERIFIED,
  isAuthGateEnabled,
} from './cloudAuthGate.mjs';
import {
  OPENWATERS_USER_AGENT,
  OPENWATERS_VESSELS_URL,
  normalizeOpenWatersTrackPayload,
} from './openWatersAis.mjs';
import {
  OPENSKY_FAST_TIMEOUT_MS,
  OPENSKY_SHARED_COOLDOWN_MS,
  TRACE_HOST_403_COOLDOWN_MS,
} from './openSkyCircuitBreaker.mjs';
import { ADSB_FI_BASE, ADSB_LOL_BASE } from './resilientProxies.mjs';
import { sanitizeEnvSecret } from './upstashCache.mjs';

export const TRACK_UPSTREAM_TIMEOUT_MS = 4_500;
export const OPENSKY_TRACK_TIMEOUT_MS = OPENSKY_FAST_TIMEOUT_MS; // 1800ms
export const ROUTE_LOOKUP_TIMEOUT_MS = 2_500;
export const CALLSIGN_ROUTE_CACHE_TTL_MS = 6 * 3_600_000; // 6h
export const TRACK_CACHE_MAX_ENTRIES = 256;
export const TRACK_CACHE_MAX_BYTES = 12 * 1024 * 1024;
export const TRACK_CACHE_TTL_MS = 15 * 60_000;
export const CURRENT_LEG_MAX_GAP_SEC = 25 * 60; // 25 minutes
export const TAKEOFF_GROUND_ALT_FEET = 1_500;
export const ORIGIN_ARC_MIN_DISTANCE_KM = 15;
export const ANCHOR_SPEED_THRESHOLD_KT = 0.5;
export const ANCHOR_LOW_SPEED_KT = 2.0;
export const ANCHOR_JITTER_RADIUS_M = 80;
export const ANCHOR_SWING_RADIUS_M = 1_200;
export const ANCHOR_MIN_DISPLACEMENT_M = 1_200;
export const VESSEL_ANCHORED_LOOKBACK_HOURS = 168; // 7 days (72h-168h window)
export const ADSB_FI_TRACES_BASE = 'https://globe.adsb.fi/data/traces';
export const ADSB_LOL_TRACES_BASE = 'https://adsb.lol/data/traces';
export const ADSB_LOL_ROUTESET_V2_URL = 'https://api.adsb.lol/v2/routeset';
export const ADSB_LOL_ROUTESET_V0_URL = 'https://api.adsb.lol/api/0/routeset';
export const ADSBDB_CALLSIGN_URL = 'https://api.adsbdb.com/v0/callsign';

const MAX_UPSTREAM_TRACK_BYTES = 2 * 1024 * 1024;
const MAX_MERGED_POINTS = 1_024;
const OPENSKY_TRACKS_URL = 'https://opensky-network.org/api/tracks/all';
const OPENSKY_OAUTH_TOKEN_URL =
  'https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token';
const TRACK_USER_AGENT =
  'OLIV-Omni/3.3 (+https://oliv-omni-950765575257.australia-southeast1.run.app)';
const EARTH_RADIUS_M = 6_378_137.0;
const FEET_PER_METER = 3.280839895;

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
export const COMPACT_AIRPORTS_PATH = path.resolve(
  THIS_DIR,
  'tracks/airports_compact.json',
);
const OURAIRPORTS_PATH = path.resolve(
  THIS_DIR,
  '../../src/data/local_data/ourairports/airports.json',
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
  return {
    originCode: originAirport?.code || originCode || null,
    destCode: destinationAirport?.code || destCode || null,
    originAirport,
    destinationAirport,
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
 * 3-Tier Callsign Route & Departure-Airport Resolver:
 *  - Tier A: `POST https://api.adsb.lol/v2/routeset` (fallback `/api/0/routeset`)
 *  - Tier B: `GET https://api.adsbdb.com/v0/callsign/<CALLSIGN>`
 *  - Tier C: `server/oliv/tracks/airports_compact.json` coordinate hydration
 */
export async function resolveCallsignRoute(
  rawCallsign,
  {
    lat = 0,
    lon = 0,
    fetchImpl = (...args) => globalThis.fetch(...args),
    timeoutMs = ROUTE_LOOKUP_TIMEOUT_MS,
  } = {},
) {
  const callsign = String(rawCallsign || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (!callsign || callsign.length < 3 || callsign.length > 10) return null;

  // Tier A: POST api.adsb.lol/v2/routeset (with /api/0/routeset fallback on 404)
  const routesetUrls = [ADSB_LOL_ROUTESET_V2_URL, ADSB_LOL_ROUTESET_V0_URL];
  for (const url of routesetUrls) {
    try {
      const signal = AbortSignal.timeout(timeoutMs);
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
        break;
      }
      const raw = await readResponseJsonCapped(resp, 128 * 1024, signal);
      const parsed = parseAdsbLolRoutesetResponse(raw, callsign);
      if (parsed?.originAirport || parsed?.destinationAirport) {
        return parsed;
      }
      break;
    } catch {
      break;
    }
  }

  // Tier B: GET api.adsbdb.com/v0/callsign/<CALLSIGN>
  try {
    const signal = AbortSignal.timeout(timeoutMs);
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
    if (resp.ok) {
      const raw = await readResponseJsonCapped(resp, 128 * 1024, signal);
      const parsed = parseAdsbdbCallsignResponse(raw);
      if (parsed?.originAirport || parsed?.destinationAirport) {
        return parsed;
      }
    } else {
      void resp.body?.cancel?.().catch?.(() => {});
    }
  } catch {
    /* non-fatal fallback */
  }

  return null;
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
 * Upgrade stationary anchorage & buoy filtering (`currentSpeed < 0.5 kt`):
 *  - Strips trailing low-speed (`< 2.0 kt`) points clustered within a `1,200 m`
 *    anchorage swing radius of the vessel's current position so anchored
 *    vessels swinging on long chains and stationary channel beacons draw zero
 *    circular loops around their hulls.
 *  - Preserves genuine inbound harbor-to-anchorage approach wakes originating
 *    outside `1,200 m` (connecting cleanly to the vessel's current anchor fix).
 */
export function filterVesselAnchorJitter(
  points = [],
  speedKt = null,
  {
    jitterRadiusM = ANCHOR_JITTER_RADIUS_M,
    swingRadiusM = ANCHOR_SWING_RADIUS_M,
    lowSpeedKt = ANCHOR_LOW_SPEED_KT,
    minDisplacementM = ANCHOR_MIN_DISPLACEMENT_M,
    anchorSpeedKt = ANCHOR_SPEED_THRESHOLD_KT,
    isStationaryBeacon = false,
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
  const isAnchored =
    Boolean(isStationaryBeacon) ||
    (latestSpeed !== null && latestSpeed < anchorSpeedKt);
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
      isAnchored,
      totalDisplacementMeters: 0,
      suppressWakeSpike: isAnchored,
      hasExternalApproach: false,
      statusBadge: badgeLabel,
    };
  }

  const anchorRef = sorted[sorted.length - 1];

  // Pass 1: remove micro-jitter steps (< 80 m) on stationary segments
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
      (pt.speed !== undefined &&
        pt.speed !== null &&
        pt.speed < anchorSpeedKt) ||
      (isAnchored && (pt.speed === undefined || pt.speed === null));
    if (ptStationary && stepM < jitterRadiusM) {
      continue;
    }
    microFiltered.push(pt);
  }

  // Pass 2: for stationary/anchored contacts (`< 0.5 kt`), strip trailing
  // low-speed (`< 2.0 kt`) swing points clustered within `1,200 m` of current position.
  let filtered = microFiltered;
  if (isAnchored && microFiltered.length > 1) {
    let lastApproachIdx = microFiltered.length - 1;
    for (let i = microFiltered.length - 1; i >= 0; i -= 1) {
      const pt = microFiltered[i];
      const distToAnchorM = haversineMeters(
        pt.lat,
        pt.lon,
        anchorRef.lat,
        anchorRef.lon,
      );
      const ptLowSpeed =
        pt.speed === undefined ||
        pt.speed === null ||
        Number(pt.speed) < lowSpeedKt;
      if (distToAnchorM <= swingRadiusM && ptLowSpeed) {
        lastApproachIdx = i - 1;
      } else {
        break;
      }
    }
    if (lastApproachIdx < 0) {
      filtered = [anchorRef];
    } else {
      const approach = microFiltered.slice(0, lastApproachIdx + 1);
      const tail = approach[approach.length - 1];
      if (
        !tail ||
        tail.lat !== anchorRef.lat ||
        tail.lon !== anchorRef.lon ||
        tail.t !== anchorRef.t
      ) {
        approach.push(anchorRef);
      }
      filtered = approach;
    }
  }

  // Measure net max displacement across surviving points relative to current vessel fix
  let maxDispM = 0;
  for (const pt of filtered) {
    const d = haversineMeters(pt.lat, pt.lon, anchorRef.lat, anchorRef.lon);
    if (d > maxDispM) maxDispM = d;
  }
  const totalDisplacementMeters = Math.round(maxDispM);
  const hasExternalApproach =
    filtered.length >= 2 && totalDisplacementMeters >= minDisplacementM;
  const suppressWakeSpike = isAnchored && !hasExternalApproach;

  return {
    points: suppressWakeSpike ? [anchorRef] : filtered,
    rawCount: sorted.length,
    filteredCount: suppressWakeSpike ? 1 : filtered.length,
    isAnchored,
    totalDisplacementMeters,
    suppressWakeSpike,
    hasExternalApproach,
    statusBadge: badgeLabel,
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
    set(key, value) {
      const nowMs = now();
      evictExpired(nowMs);
      const prev = store.get(key);
      if (prev) {
        totalBytes = Math.max(0, totalBytes - prev.bytes);
        store.delete(key);
      }
      const bytes = estimateBytes(value);
      if (bytes > maxBytes) return false;
      store.set(key, {
        value,
        bytes,
        cachedAt: nowMs,
        expiresAt: nowMs + ttlMs,
      });
      totalBytes += bytes;
      enforceBounds();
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
  openSkyTimeoutMs = OPENSKY_TRACK_TIMEOUT_MS,
  routeTimeoutMs = ROUTE_LOOKUP_TIMEOUT_MS,
  now = () => Date.now(),
  maxEntries = TRACK_CACHE_MAX_ENTRIES,
  maxBytes = TRACK_CACHE_MAX_BYTES,
  ttlMs = TRACK_CACHE_TTL_MS,
  getFlightRollingTrack = null,
  getVesselRollingTrack = null,
  openSkyBreaker = null,
  traceHostBreaker = null,
  trackRecorder = null,
} = {}) {
  const activeFetch =
    typeof fetchImpl === 'function'
      ? fetchImpl
      : (...args) => globalThis.fetch(...args);
  const usingCustomFetch = typeof fetchImpl === 'function';
  let localTokenCache = null;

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
    if (traceHostBreaker?.isOpen?.(hostKey, now())) {
      return { callsign: '', points: [], circuitBroken: true };
    }

    const last2 = icao24.slice(-2);
    const urls = [
      `${baseUrl}/${encodeURIComponent(last2)}/trace_recent_${encodeURIComponent(icao24)}.json`,
      `${baseUrl}/${encodeURIComponent(last2)}/trace_full_${encodeURIComponent(icao24)}.json`,
    ];
    let callsign = '';
    const collected = [];
    const results = await Promise.allSettled(
      urls.map(async (url) => {
        const signal = AbortSignal.timeout(timeoutMs);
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
          return null;
        }
        const raw = await readResponseJsonCapped(
          resp,
          MAX_UPSTREAM_TRACK_BYTES,
          signal,
        );
        return parseAdsbAircraftTrace(raw, sourceTag);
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

  async function resolveRouteWithCache(callsign, refPoint) {
    const clean = String(callsign || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    if (!clean || clean.length < 3) return null;
    const cached = routeCache.get(clean);
    if (cached) return cached;
    const resolved = await resolveCallsignRoute(clean, {
      lat: refPoint?.lat ?? 0,
      lon: refPoint?.lon ?? 0,
      fetchImpl: activeFetch,
      timeoutMs: routeTimeoutMs,
    });
    if (resolved) {
      routeCache.set(clean, resolved);
    }
    return resolved;
  }

  async function fetchAircraftHistory(
    icao24,
    currentEnv,
    { callsignHint = '', originCode = '', destCode = '' } = {},
  ) {
    const tiersUsed = [];
    let callsign = String(callsignHint || '').trim();
    let tier1APoints = [];
    let tier1ASource = '';
    let tier1BPoints = [];
    const tier2Points = [];
    let openSkySkippedByBreaker = false;

    // Tier 1A: Keyless adsb.fi -> adsb.lol tar1090 historical trace shards (fast-skip on 403 WAF breaker)
    try {
      const fiTrace = await fetchTar1090TraceShards(
        icao24,
        ADSB_FI_TRACES_BASE,
        'adsb_fi_trace',
      );
      if (!callsign && fiTrace.callsign) callsign = fiTrace.callsign;
      if (fiTrace.points.length > 0) {
        tier1APoints = fiTrace.points;
        tier1ASource = 'adsb_fi_trace';
      }
    } catch {
      /* continue to adsb.lol tar1090 trace shards */
    }

    if (tier1APoints.length < 2) {
      try {
        const lolTrace = await fetchTar1090TraceShards(
          icao24,
          ADSB_LOL_TRACES_BASE,
          'adsb_lol_trace',
        );
        if (!callsign && lolTrace.callsign) callsign = lolTrace.callsign;
        if (lolTrace.points.length > tier1APoints.length) {
          tier1APoints = lolTrace.points;
          tier1ASource = 'adsb_lol_trace';
        }
      } catch {
        /* continue to Tier 1B OpenSky OAuth2 / Tier 2 */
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

    // Tier 2B: Keyless adsb.fi -> adsb.lol live state fallback when Tier 1A+1B < 2 points
    if (tier1APoints.length + tier1BPoints.length < 2) {
      const adsbCandidates = [
        {
          name: 'adsb_fi',
          url: `${ADSB_FI_BASE}/icao/${encodeURIComponent(icao24)}`,
        },
        {
          name: 'adsb_lol',
          url: `${ADSB_LOL_BASE}/icao/${encodeURIComponent(icao24)}`,
        },
      ];
      for (const cand of adsbCandidates) {
        try {
          const signal = AbortSignal.timeout(timeoutMs);
          const resp = await activeFetch(cand.url, {
            headers: {
              Accept: 'application/json',
              'User-Agent': TRACK_USER_AGENT,
            },
            signal,
          });
          if (!resp.ok) {
            void resp.body?.cancel?.().catch?.(() => {});
            continue;
          }
          const raw = await readResponseJsonCapped(
            resp,
            MAX_UPSTREAM_TRACK_BYTES,
            signal,
          );
          const parsed = parseAdsbAircraftTrace(raw, cand.name);
          if (!callsign && parsed.callsign) callsign = parsed.callsign;
          if (parsed.points.length > 0) {
            tier2Points.push(...parsed.points);
            tiersUsed.push(cand.name);
            break;
          }
        } catch {
          /* continue to next Tier 2 source */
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
    const merged = sliceCurrentFlightLeg(mergedRaw);

    let originAirport = resolveAirportByCode(originCode);
    let destinationAirport = resolveAirportByCode(destCode);
    let routeSource = originAirport ? 'query_param' : null;

    // 3-Tier Callsign Route Lookup when origin or dest missing & callsign known
    if ((!originAirport || !destinationAirport) && callsign) {
      const refPt = merged[merged.length - 1] || merged[0] || null;
      const lookedRoute = await resolveRouteWithCache(callsign, refPt);
      if (lookedRoute) {
        if (!originAirport && lookedRoute.originAirport) {
          originAirport = lookedRoute.originAirport;
          routeSource = lookedRoute.source || 'callsign_route';
        }
        if (!destinationAirport && lookedRoute.destinationAirport) {
          destinationAirport = lookedRoute.destinationAirport;
          if (!routeSource)
            routeSource = lookedRoute.source || 'callsign_route';
        }
      }
    }

    const originStatus = buildAircraftOriginMetadata(merged, {
      originAirport,
      callsign,
    });
    const routeLabel =
      originAirport?.code && destinationAirport?.code
        ? `${originAirport.code} → ${destinationAirport.code}`
        : originAirport?.code
          ? `${originAirport.code} DEP`
          : null;

    return {
      ok: true,
      kind: 'aircraft',
      icao24,
      callsign: callsign || null,
      originAirport,
      destinationAirport,
      route: routeLabel
        ? {
            origin: originAirport?.code || null,
            dest: destinationAirport?.code || null,
            label: routeLabel,
            source: routeSource,
          }
        : null,
      originStatus,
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
    } = {},
  ) {
    const tiersUsed = [];
    let vesselName = '';
    let destination = '';
    const tier1Points = [];
    const tier2Points = [];

    const isAnchoredRequest = Boolean(
      extended ||
      isStationaryBeacon ||
      (speedKt !== null && speedKt < ANCHOR_SPEED_THRESHOLD_KT) ||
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

    // Tier 1: Open Waters `/v1/` REST vessel track history using valid `from` / `to` ISO-8601 bounds
    const apiKey = sanitizeEnvSecret(currentEnv?.OPENWATERS_API_KEY);
    const headers = {
      Accept: 'application/json',
      'User-Agent': OPENWATERS_USER_AGENT,
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    };
    const nowMs = now();
    const fromIso = new Date(nowMs - lookbackHours * 3_600_000).toISOString();
    const toIso = new Date(nowMs).toISOString();
    const trackBase = `${OPENWATERS_VESSELS_URL}/${encodeURIComponent(mmsi)}/track`;
    const openWatersUrls = [
      `${trackBase}?from=${encodeURIComponent(fromIso)}&to=${encodeURIComponent(toIso)}`,
      trackBase,
      `${OPENWATERS_VESSELS_URL}/${encodeURIComponent(mmsi)}`,
    ];

    for (const url of openWatersUrls) {
      try {
        const signal = AbortSignal.timeout(timeoutMs);
        const resp = await activeFetch(url, { headers, signal });
        if (!resp.ok) {
          void resp.body?.cancel?.().catch?.(() => {});
          continue;
        }
        const raw = await readResponseJsonCapped(
          resp,
          MAX_UPSTREAM_TRACK_BYTES,
          signal,
        );
        const parsed = parseOpenWatersVesselDetail(
          raw,
          apiKey ? 'openwaters_rest_keyed' : 'openwaters_rest_keyless',
        );
        if (!vesselName && parsed.vesselName) vesselName = parsed.vesselName;
        if (!destination && parsed.destination) {
          destination = parsed.destination;
        }
        if (parsed.points.length > 0) {
          tier1Points.push(...parsed.points);
          tiersUsed.push(
            apiKey ? 'openwaters_rest_keyed' : 'openwaters_rest_keyless',
          );
          if (tier1Points.length >= 2) break;
        }
      } catch {
        /* degrade smoothly to bounded server + Upstash rolling AIS cache */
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
    const jitter = filterVesselAnchorJitter(mergedRaw, speedKt, {
      isStationaryBeacon,
    });

    return {
      ok: true,
      kind: 'vessel',
      mmsi,
      vesselName: vesselName || null,
      destination: destination || null,
      lookbackHours,
      isAnchored: jitter.isAnchored,
      totalDisplacementMeters: jitter.totalDisplacementMeters,
      anchoredSuppressed: jitter.suppressWakeSpike,
      hasExternalApproach: jitter.hasExternalApproach,
      statusBadge: jitter.statusBadge,
      tiersUsed: [...new Set(tiersUsed)],
      source: tiersUsed[0] || 'client_live_only',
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
      const cacheKey = `aircraft:${icao24}:${originCode}:${destCode}`;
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
      const anchBucket =
        extended ||
        isStationaryBeacon ||
        (speedKt !== null && speedKt < ANCHOR_SPEED_THRESHOLD_KT) ||
        (requestedHours !== null && requestedHours >= 72)
          ? `anch:${isStationaryBeacon ? 'b:' : ''}${requestedHours || VESSEL_ANCHORED_LOOKBACK_HOURS}`
          : 'std';
      const cacheKey = `vessel:${mmsi}:${anchBucket}`;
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
      });
      responseCache.set(cacheKey, result);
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
        trackRecorder: trackRecorder?.getStats?.() || null,
      });
    }

    return next ? next() : sendJson(res, 404, { error: 'Not found' });
  });

  handler.getCacheStats = () => responseCache.stats();
  handler.clearCache = () => {
    responseCache.clear();
    routeCache.clear();
  };
  return handler;
}
