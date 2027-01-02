/**
 * Isolated O.L.I.V. Open Waters AIS (`openwaters.io`) maritime vessel relay.
 *
 * Replaces `aisstream.io` (shutting down permanently on 2026-12-31 with closed
 * API key registrations) so `Live Vessels` (`/api/vessels` and
 * `/api/vessels/track`) works immediately on Google Cloud Run with ZERO API
 * key required, while optionally authenticating with `OPENWATERS_API_KEY`
 * (`Authorization: Bearer <token>` on `/v1/` or `wss://ais.openwaters.io/v0/stream`).
 *
 * Compliance & Pacing:
 *  - Always identifies with a descriptive `User-Agent` per Open Waters policy.
 *  - Paced well within Open Waters' 120 req/min limit (default 1 req/s max +
 *    20s server-side cache coalesced per viewport bbox, backed optionally by
 *    Upstash Redis for Cloud Run cold starts).
 *  - Honors `Retry-After` / 30s backoff on HTTP 429 and serves stale cache when
 *    upstream is cooling down, never returning a false `503 missing-key`.
 */

import { encodedBody, gzipBody } from '../providers/common/compress.js';
import {
  coalesceProxyRequest,
  readResponseJsonCapped,
} from '../providers/common/http.js';
import {
  OLIV_PLANETARY_USER_AGENT,
  createOpenWatersTrackGuard,
} from './adsbFeedShield.mjs';
import {
  createUpstashCache,
  createUpstashTrackStore,
  OLIV_VESSELS_WARM_SNAPSHOT_KEY,
  sanitizeEnvSecret,
} from './upstashCache.mjs';
import { resolveH3Pair } from './h3PlanetaryGrid.mjs';

export const OPENWATERS_API_BASE = 'https://ais.openwaters.io';
export const OPENWATERS_VESSELS_URL = `${OPENWATERS_API_BASE}/v1/vessels`;
export const OPENWATERS_WS_KEYLESS_URL = 'wss://ais.openwaters.io/v1/stream';
export const OPENWATERS_WS_TOKEN_URL = 'wss://ais.openwaters.io/v0/stream';
export const OPENWATERS_SOURCE_LABEL = 'Open Waters AIS · 18° regional window';
export const OPENWATERS_ATTRIBUTION =
  'AIS vessel data by Open Waters (openwaters.io)';
export const OPENWATERS_USER_AGENT = OLIV_PLANETARY_USER_AGENT;

export const OPENWATERS_RESPONSE_DEADLINE_MS = 1_200;
export const OPENWATERS_HARD_REQUEST_DEADLINE_MS = 3_200;
export const OPENWATERS_SYNC_FETCH_TIMEOUT_MS = 2_700;
export const OPENWATERS_UPSTREAM_TIMEOUT_MS = 6_000;
export const OPENWATERS_TRACK_TIMEOUT_MS = 3_500;
export const OPENWATERS_MAX_REQ_PER_MIN = 50;
export const OPENWATERS_WARM_STORE_MAX = 20_000;
export const OPENWATERS_STATIONARY_TTL_MS = 2 * 3_600_000;
export const OPENWATERS_MOVING_TTL_MS = 30 * 60_000;
export const OPENWATERS_CLASS_A_TTL_MS = 20 * 60_000;
export const OPENWATERS_CLASS_B_TTL_MS = 35 * 60_000;
export const OPENWATERS_CORRIDOR_COOLDOWN_MS = 45_000;
export const OPENWATERS_FULL_HEMISPHERE_MAX_ROWS = 2_500;
export const OPENWATERS_WARM_SNAPSHOT_TTL_SEC = 1_800;
export const OPENWATERS_WARM_SNAPSHOT_THROTTLE_MS = 60_000;
export const OPENWATERS_STALE_HEADER_AGE_MS = 180_000;
export const OPENWATERS_MOVING_SPEED_GUARD_KT = 2.2;
export const AISSTREAM_SHUTDOWN_UTC_MS = Date.UTC(2026, 11, 31, 0, 0, 0);

/**
 * Phase 3B.4.2 (5A) — Staggered (`>= 1,600 ms`) background choke-point pre-warm
 * sectors triggered lazily ONLY on the first `/api/vessels` request (`0` cold-boot
 * traffic while Live Vessels is `OFF`).
 */
export const OPENWATERS_PREWARM_CHOKEPOINTS = Object.freeze([
  Object.freeze({
    id: 'sa_sydney',
    name: 'SA Gulfs & Sydney Approaches',
    bbox: Object.freeze([-37.5, 134.5, -32.0, 140.5]),
  }),
  Object.freeze({
    id: 'suez_red_sea',
    name: 'Suez Canal & Gulf of Suez',
    bbox: Object.freeze([26.8, 32.0, 31.5, 35.4]),
  }),
  Object.freeze({
    id: 'hormuz',
    name: 'Strait of Hormuz & Fujairah',
    bbox: Object.freeze([24.0, 54.0, 27.5, 58.0]),
  }),
  Object.freeze({
    id: 'malacca',
    name: 'Malacca & Singapore Strait',
    bbox: Object.freeze([0.8, 100.0, 4.5, 105.0]),
  }),
  Object.freeze({
    id: 'english_channel',
    name: 'English Channel',
    bbox: Object.freeze([49.0, -3.5, 51.8, 2.5]),
  }),
]);

/**
 * Dec 31, 2026 permanent `aisstream.io` shutdown guard: returns true from
 * 2026-12-31T00:00:00Z onward so O.L.I.V. never falls through to dead
 * `aisstream.io` WebSocket/HTTP retry loops.
 */
export function isAisStreamShutdown(nowMs = Date.now()) {
  const ts = Number(nowMs);
  return !Number.isFinite(ts) || ts >= AISSTREAM_SHUTDOWN_UTC_MS;
}

const DEFAULT_CACHE_MS = 20_000;
const DEFAULT_MIN_INTERVAL_MS = 1_000;
const DEFAULT_TIMEOUT_MS = OPENWATERS_UPSTREAM_TIMEOUT_MS;
const DEFAULT_COOLDOWN_MS = 30_000;
const MAX_RESPONSE_BYTES = 10 * 1024 * 1024;
const MAX_TRACK_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_CACHE_ENTRIES = 64;
const MAX_TRACK_VESSELS = 12_000;
const MAX_TRACK_SAMPLES = 1_024;
const TRACK_RETENTION_SEC = 86_400;
const STREAM_VESSEL_TTL_MS = 20 * 60_000;
const STREAM_IDLE_CLOSE_MS = 5 * 60_000;
const MAX_STREAM_VESSELS = 8_000;
const DEFAULT_MAX_ROWS = 12_000;
export const MAX_BBOX_SPAN_DEG = 18;
export const OPENWATERS_ANON_MAX_BBOX_SPAN_DEG = 9;
const MIN_BBOX_SPAN_DEG = 1.5;

// Default 18°x18° South Australian / southern Australian coastal shipping lanes
// bbox (Great Australian Bight, Spencer Gulf, Port Adelaide, Kangaroo Island,
// Portland, Bass Strait) used when viewing full Oceania from orbit or when no
// viewport coordinates are supplied.
export const OPENWATERS_SA_DEFAULT_BBOX = Object.freeze([-44, 129, -26, 147]);
export const OPENWATERS_DEFAULT_BBOXES = Object.freeze([
  OPENWATERS_SA_DEFAULT_BBOX,
]);

/**
 * Phase 3B.4 — 8 Major Global & Australian Shipping Corridors rotated lazily
 * on `/api/oliv/cron/heartbeat` and wide-hemisphere polls (`45s` per-sector
 * cooldown, strictly clamped to `<= 18°×18°` tokened / `<= 9°×9°` anonymous).
 */
export const OPENWATERS_MAJOR_CORRIDORS = Object.freeze([
  Object.freeze({
    id: 'sa_gulfs',
    name: 'SA Gulfs',
    bbox: Object.freeze([-38.5, 133.5, -31.5, 141.5]),
  }),
  Object.freeze({
    id: 'bass_strait',
    name: 'Bass Strait & Port Phillip',
    bbox: Object.freeze([-42.0, 141.5, -37.0, 150.0]),
  }),
  Object.freeze({
    id: 'sydney_brisbane',
    name: 'Sydney-Brisbane',
    bbox: Object.freeze([-35.0, 149.5, -26.5, 155.5]),
  }),
  Object.freeze({
    id: 'fremantle_pilbara',
    name: 'Fremantle-Pilbara',
    bbox: Object.freeze([-33.5, 112.5, -19.5, 120.5]),
  }),
  Object.freeze({
    id: 'singapore_malacca',
    name: 'Singapore-Malacca',
    bbox: Object.freeze([-1.5, 99.5, 6.5, 106.5]),
  }),
  Object.freeze({
    id: 'strait_of_hormuz',
    name: 'Strait of Hormuz',
    bbox: Object.freeze([22.5, 52.0, 29.5, 60.0]),
  }),
  Object.freeze({
    id: 'red_sea_suez',
    name: 'Red Sea-Suez',
    bbox: Object.freeze([12.5, 32.0, 31.5, 44.5]),
  }),
  Object.freeze({
    id: 'english_channel',
    name: 'English Channel',
    bbox: Object.freeze([48.0, -5.5, 52.5, 3.0]),
  }),
]);

/**
 * Classify a normalized vessel row into stock `v0.4.0` vessel chip buckets:
 * `TANKERS`, `CARGO`, `PASSENGER`, `FISHING`, `SERVICE`, `LEISURE`, `OTHER`.
 */
export function classifyVesselTypeBucket(row) {
  const rawType = String(row?.type || '').trim();
  const rawSpec = String(row?.type_specific || '').trim();
  const numeric = /^\d{1,3}$/.test(rawType) ? Number(rawType) : NaN;
  if (Number.isFinite(numeric)) {
    if (numeric >= 80 && numeric <= 89) return 'TANKERS';
    if (numeric >= 70 && numeric <= 79) return 'CARGO';
    if (numeric >= 60 && numeric <= 69) return 'PASSENGER';
    if (numeric === 30) return 'FISHING';
    if (numeric === 36 || numeric === 37) return 'LEISURE';
    if ((numeric >= 31 && numeric <= 35) || (numeric >= 50 && numeric <= 59)) {
      return 'SERVICE';
    }
  }
  const combined = `${rawType} ${rawSpec}`.toLowerCase();
  if (/tanker|lng|lpg|chemical|oil|crude/.test(combined)) return 'TANKERS';
  if (/cargo|container|bulk|carrier|ro-ro|roro|reefer|freight/.test(combined)) {
    return 'CARGO';
  }
  if (/passenger|ferry|cruise|hsc|high speed/.test(combined)) {
    return 'PASSENGER';
  }
  if (/fish|trawl|seiner/.test(combined)) return 'FISHING';
  if (/sail|pleasure|yacht|leisure|recreat/.test(combined)) return 'LEISURE';
  if (
    /tug|pilot|sar|patrol|dredg|military|law|service|port|supply|offshore|aton|aid to nav|coast station|auxiliary|tender|rescue/.test(
      combined,
    )
  ) {
    return 'SERVICE';
  }
  return 'OTHER';
}

export function countVesselTypeBuckets(rows = []) {
  const counts = {
    TANKERS: 0,
    CARGO: 0,
    PASSENGER: 0,
    FISHING: 0,
    SERVICE: 0,
    LEISURE: 0,
    OTHER: 0,
  };
  if (!Array.isArray(rows)) return counts;
  for (let i = 0; i < rows.length; i += 1) {
    const bucket = classifyVesselTypeBucket(rows[i]);
    counts[bucket] = (counts[bucket] || 0) + 1;
  }
  return counts;
}

function finiteNum(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function cleanText(value, maxLen = 96) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * Stage 3.0.8 / 3.1 / Phase 3B.3.1 — AIS 6-Bit Vessel Name & Destination Sanitizer
 * (`SUSANI???0` -> `SUSANI`, `MEL\uFFFDGEX` -> `MEL GEX`, `MEL<>GEX` -> `MEL ↔ GEX`):
 * Normalizes bidirectional shuttle tokens (`<>`, `<->`, `<=>`) to ` ↔ `,
 * strips/replaces `\uFFFD` replacement diamonds, C0/C1 control artifacts,
 * trailing `@` padding, and corrupt `???` transponder decode tails.
 */
export function sanitizeAisVesselName(rawName) {
  if (rawName === null || rawName === undefined) return '';
  return String(rawName)
    .replace(/[\uFFFD\x00-\x1F\x7F-\x9F]+/g, ' ')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s*<(?:=|-)?\s*>\s*/g, ' ↔ ')
    .replace(/@+$/g, '')
    .replace(/\s*\?{2,}[0-9@?]*$/g, '')
    .replace(/\?{2,}/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export const sanitizeAisText = sanitizeAisVesselName;

/**
 * Phase 3B.3.1 (2B) — Deterministic ITU-R M.585 Special MMSI Classification:
 *  - `99xxxxxxx`: `AID TO NAV (ATON)` (`ATON BEACON`, stationary, wake suppressed)
 *  - `00xxxxxxx`: `COAST STATION` (`SHORE STATION`, stationary, wake suppressed)
 *  - `98xxxxxxx`: `AUXILIARY CRAFT`
 *  - `970/972/974xxxxxx`: `AIS-SART / MOB / EPIRB` (wake suppressed)
 *  - `111xxxxxx`: `SAR AIRCRAFT`
 */
export function classifySpecialMmsi(mmsi) {
  const d = String(mmsi ?? '').replace(/\D/g, '');
  if (/^99\d{7}$/.test(d)) {
    return Object.freeze({
      code: 'ATON',
      type: 'AID TO NAV (ATON)',
      statusBadge: 'ATON BEACON',
      stationary: true,
      suppressWake: true,
      isAton: true,
    });
  }
  if (/^00\d{7}$/.test(d)) {
    return Object.freeze({
      code: 'COAST_STATION',
      type: 'COAST STATION',
      statusBadge: 'SHORE STATION',
      stationary: true,
      suppressWake: true,
      isAton: false,
    });
  }
  if (/^98\d{7}$/.test(d)) {
    return Object.freeze({
      code: 'AUXILIARY_CRAFT',
      type: 'AUXILIARY CRAFT',
      statusBadge: 'AUXILIARY CRAFT',
      stationary: false,
      suppressWake: false,
      isAton: false,
    });
  }
  if (/^(970|972|974)\d{6}$/.test(d)) {
    return Object.freeze({
      code: 'DISTRESS_BEACON',
      type: 'AIS-SART / MOB / EPIRB',
      statusBadge: 'AIS-SART / MOB / EPIRB',
      stationary: false,
      suppressWake: true,
      isAton: false,
    });
  }
  if (/^111\d{6}$/.test(d)) {
    return Object.freeze({
      code: 'SAR_AIRCRAFT',
      type: 'SAR AIRCRAFT',
      statusBadge: 'SAR AIRCRAFT',
      stationary: false,
      suppressWake: false,
      isAton: false,
    });
  }
  return null;
}

/**
 * Phase 3B.4.2 (5A) — High-Priority Navigable Chokepoint Waterway Whitelist
 * evaluated BEFORE `isDeepInlandGhostAis` so vessels transiting narrow global
 * straits, canals, and gulfs (Suez Canal & Great Bitter Lake, Gulf of Suez,
 * Gulf of Aqaba, Red Sea & Bab el-Mandeb, Strait of Hormuz fairway & Fujairah
 * offshore `lon >= 56.33°E`, Bosphorus/Marmara/Dardanelles, Malacca/Singapore,
 * Panama Canal, Kiel Canal, SA Spencer Gulf / Gulf St Vincent / Port Adelaide)
 * are NEVER falsely quarantined as inland desert ghosts, while keeping the
 * inland UAE/Musandam Hajar mountain spoofing ring (`lat 24.4..25.9,
 * lon 55.65..56.26`) strictly quarantined.
 */
export const NAVIGABLE_CHOKEPOINT_WATER_CORRIDORS = Object.freeze([
  Object.freeze({
    id: 'suez_canal_bitter_lake',
    name: 'Suez Canal & Great Bitter Lake',
    bounds: Object.freeze([29.85, 32.22, 31.35, 32.62]),
  }),
  Object.freeze({
    id: 'gulf_of_suez',
    name: 'Gulf of Suez',
    bounds: Object.freeze([27.5, 32.42, 29.95, 34.08]),
  }),
  Object.freeze({
    id: 'gulf_of_aqaba',
    name: 'Gulf of Aqaba',
    bounds: Object.freeze([27.9, 34.4, 29.6, 35.08]),
  }),
  Object.freeze({
    id: 'red_sea_bab_el_mandeb',
    name: 'Red Sea & Bab el-Mandeb',
    bounds: Object.freeze([12.2, 33.7, 27.9, 43.9]),
  }),
  Object.freeze({
    id: 'hormuz_navigable_fairway',
    name: 'Strait of Hormuz Navigable Fairway',
    bounds: Object.freeze([26.1, 54.0, 27.3, 57.6]),
  }),
  Object.freeze({
    id: 'uae_persian_gulf_coast',
    name: 'UAE Persian Gulf Coastal Anchorages',
    bounds: Object.freeze([24.0, 51.5, 26.08, 55.54]),
  }),
  Object.freeze({
    id: 'fujairah_khor_fakkan_offshore',
    name: 'Fujairah / Khor Fakkan Offshore Anchorage',
    bounds: Object.freeze([24.0, 56.33, 26.25, 58.6]),
  }),
  Object.freeze({
    id: 'bosphorus_marmara_dardanelles',
    name: 'Bosphorus / Sea of Marmara / Dardanelles',
    bounds: Object.freeze([40.0, 26.05, 41.35, 29.35]),
  }),
  Object.freeze({
    id: 'malacca_singapore_strait',
    name: 'Malacca & Singapore Strait',
    bounds: Object.freeze([0.8, 98.5, 6.5, 105.0]),
  }),
  Object.freeze({
    id: 'panama_canal',
    name: 'Panama Canal',
    bounds: Object.freeze([8.84, -80.06, 9.46, -79.44]),
  }),
  Object.freeze({
    id: 'kiel_canal',
    name: 'Kiel Canal',
    bounds: Object.freeze([53.8, 9.05, 54.44, 10.25]),
  }),
  Object.freeze({
    id: 'sa_gulfs_port_adelaide',
    name: 'SA Spencer Gulf / Gulf St Vincent / Port Adelaide River',
    bounds: Object.freeze([-35.65, 136.75, -32.45, 138.65]),
  }),
]);

export function isInNavigableChokepointWaterway(lat, lon) {
  const nLat = finiteNum(lat);
  const nLon = finiteNum(lon);
  if (nLat === null || nLon === null) return false;
  for (let i = 0; i < NAVIGABLE_CHOKEPOINT_WATER_CORRIDORS.length; i += 1) {
    const b = NAVIGABLE_CHOKEPOINT_WATER_CORRIDORS[i].bounds;
    if (nLat >= b[0] && nLat <= b[2] && nLon >= b[1] && nLon <= b[3]) {
      return true;
    }
  }
  return false;
}

// Phase 3B.3.1 (2A): Harbour, estuary, river & canal allowlist envelopes so
// navigable inland ports and canals are NEVER falsely quarantined.
const NAVIGABLE_WATERWAY_ALLOWLIST = Object.freeze([
  // Port Phillip Bay, Hobsons Bay, Yarra River (Swanson/Webb Dock), Corio Bay Geelong
  [-38.42, 144.3, -37.76, 145.14],
  // Port Adelaide River / Inner & Outer Harbor / Gulf St Vincent / Spencer Gulf
  [-35.65, 136.75, -32.45, 138.65],
  // Murray Mouth / Lower Lakes / Goolwa
  [-35.7, 138.7, -35.18, 139.65],
  // Sydney Harbour / Port Jackson / Parramatta River / Botany Bay
  [-34.08, 150.94, -33.76, 151.36],
  // Newcastle / Hunter River
  [-32.98, 151.66, -32.82, 151.86],
  // Brisbane River / Moreton Bay
  [-27.58, 152.94, -27.0, 153.52],
  // Gladstone / Port Curtis
  [-24.02, 151.14, -23.7, 151.46],
  // Townsville / Ross River
  [-19.35, 146.74, -19.1, 147.02],
  // Darwin Harbour
  [-12.62, 130.72, -12.28, 131.0],
  // Swan River / Fremantle
  [-32.14, 115.68, -31.88, 115.96],
  // Derwent River / Hobart
  [-43.16, 147.22, -42.76, 147.56],
  // Tamar River / Launceston
  [-41.5, 146.74, -41.0, 147.2],
  // Suez Canal
  [29.85, 32.2, 31.36, 32.64],
  // Panama Canal
  [8.84, -80.06, 9.46, -79.44],
  // Rhine / Maas / Rotterdam-Europort corridor
  [47.5, 3.85, 52.12, 8.65],
  // Danube navigable corridor
  [44.45, 16.0, 48.55, 29.85],
  // Elbe / Hamburg & Kiel Canal
  [53.45, 8.55, 54.44, 10.25],
  // Thames / London
  [51.4, -0.18, 51.62, 0.98],
  // Great Lakes & St. Lawrence Seaway
  [41.2, -92.6, 49.05, -69.9],
  // Mississippi / Lower Ohio / Houston Ship Channel
  [28.8, -95.6, 39.0, -88.4],
  // Yangtze & Pearl River Delta
  [21.75, 112.4, 32.35, 122.25],
  // Amazon River corridor
  [-4.6, -70.1, 1.6, -48.4],
  // Rio de la Plata / Parana
  [-35.6, -61.6, -31.4, -56.4],
  // Bosporus / Dardanelles / Sea of Marmara
  [40.0, 26.05, 41.35, 29.35],
]);

// Deep-inland continental interior polygons inset >= 8–25 km from coastlines
// so coastal shipping, bays, spits, and islands never trigger false positives.
const DEEP_INLAND_CONTINENTAL_POLYGONS = Object.freeze([
  // Australian Mainland Deep Interior (inset >= 10 km from coast; carves out
  // Spencer Gulf, Gulf St Vincent, Port Phillip, Moreton Bay, Shark Bay, Gulf of Carpentaria)
  Object.freeze({
    id: 'au_mainland_deep_interior',
    minLat: -37.85,
    maxLat: -12.95,
    minLon: 114.55,
    maxLon: 152.75,
    ring: Object.freeze([
      [-16.2, 124.2],
      [-15.2, 127.8],
      [-13.0, 131.5],
      [-13.0, 135.8],
      [-15.5, 135.5],
      [-16.9, 137.8],
      [-17.9, 140.8],
      [-13.2, 142.4],
      [-15.5, 144.8],
      [-19.6, 146.5],
      [-21.4, 148.8],
      [-24.2, 151.0],
      [-27.5, 152.6],
      [-30.2, 152.7],
      [-33.6, 150.7],
      [-35.4, 149.8],
      [-37.3, 149.2],
      [-37.6, 146.0],
      [-37.4, 144.3],
      [-37.8, 142.5],
      [-37.0, 140.2],
      [-35.2, 139.6],
      [-34.6, 138.8],
      [-33.6, 138.3],
      [-32.5, 138.0],
      [-32.4, 137.5],
      [-33.0, 136.5],
      [-32.2, 133.9],
      [-31.4, 131.2],
      [-31.9, 127.5],
      [-33.3, 123.5],
      [-34.3, 118.2],
      [-34.0, 115.5],
      [-31.7, 116.1],
      [-28.6, 115.0],
      [-25.5, 114.6],
      [-22.2, 114.6],
      [-21.1, 117.5],
      [-19.8, 120.8],
      [-17.5, 122.7],
    ]),
  }),
  // Sahara / North-Central Africa Deep Interior
  Object.freeze({
    id: 'africa_sahara_deep_interior',
    minLat: 11.5,
    maxLat: 30.2,
    minLon: -8.5,
    maxLon: 30.5,
    ring: Object.freeze([
      [11.5, -8.5],
      [11.5, 30.5],
      [29.5, 30.5],
      [30.2, 10.0],
      [28.0, -7.5],
    ]),
  }),
  // Southern Africa Deep Interior (Kalahari / Botswana / Karoo)
  Object.freeze({
    id: 'africa_southern_deep_interior',
    minLat: -29.0,
    maxLat: -14.0,
    minLon: 16.5,
    maxLon: 28.5,
    ring: Object.freeze([
      [-29.0, 17.0],
      [-29.0, 27.5],
      [-14.0, 28.5],
      [-14.0, 16.5],
    ]),
  }),
  // Central Asia / Gobi / Siberian Deep Interior
  Object.freeze({
    id: 'eurasia_central_deep_interior',
    minLat: 35.5,
    maxLat: 63.0,
    minLon: 56.0,
    maxLon: 118.0,
    ring: Object.freeze([
      [35.5, 62.0],
      [35.5, 108.0],
      [44.0, 118.0],
      [63.0, 118.0],
      [63.0, 56.0],
      [46.0, 56.0],
    ]),
  }),
  // North American Rocky / Great Plains Deep Interior
  Object.freeze({
    id: 'namerica_plains_deep_interior',
    minLat: 33.5,
    maxLat: 56.0,
    minLon: -118.0,
    maxLon: -98.5,
    ring: Object.freeze([
      [33.5, -114.0],
      [33.5, -98.5],
      [56.0, -98.5],
      [56.0, -118.0],
      [42.0, -118.0],
    ]),
  }),
  // South America Interior Altiplano / Gran Chaco / Cerrado
  Object.freeze({
    id: 'samerica_deep_interior',
    minLat: -25.0,
    maxLat: -10.5,
    minLon: -67.5,
    maxLon: -46.0,
    ring: Object.freeze([
      [-25.0, -66.0],
      [-25.0, -52.0],
      [-15.0, -46.0],
      [-10.5, -48.0],
      [-10.5, -67.5],
    ]),
  }),
  // Phase 3B.4.1 (3A) — UAE / Musandam / Hajar Mountains inland of Persian Gulf
  // (Dubai/Sharjah/RAK) & Gulf of Oman (Fujairah/Khor Fakkan) coastlines:
  // quarantines Strait of Hormuz mountain GNSS circle-spoofing rings (`25.3°N, 56.1°E`,
  // SADAH SILVER, ALFAISALIAH, TIAN SHAN, PHENOM 20, ALMAJD I, KPS ORKA SULTAN, MACKEREL ANN)
  // while leaving Persian Gulf, Strait of Hormuz, and Fujairah anchorages open.
  Object.freeze({
    id: 'uae_musandam_hajar_mountains',
    minLat: 24.0,
    maxLat: 26.05,
    minLon: 55.55,
    maxLon: 56.28,
    ring: Object.freeze([
      [24.0, 55.55],
      [24.0, 56.22],
      [24.85, 56.26],
      [25.55, 56.28],
      [26.05, 56.25],
      [26.05, 56.06],
      [25.68, 55.92],
      [25.38, 55.66],
      [24.85, 55.55],
    ]),
  }),
  // Red Sea / Sinai Peninsula interior (inset from Gulf of Suez, Gulf of Aqaba, and Suez Canal)
  Object.freeze({
    id: 'red_sea_sinai_interior',
    minLat: 28.15,
    maxLat: 30.65,
    minLon: 33.15,
    maxLon: 34.45,
    ring: Object.freeze([
      [28.15, 33.75],
      [28.6, 34.3],
      [29.6, 34.45],
      [30.65, 34.25],
      [30.65, 33.15],
      [29.4, 33.25],
      [28.6, 33.45],
    ]),
  }),
  // Eastern Mediterranean — Cyprus Troodos mountain interior
  Object.freeze({
    id: 'eastern_med_cyprus_interior',
    minLat: 34.9,
    maxLat: 35.22,
    minLon: 32.72,
    maxLon: 33.48,
    ring: Object.freeze([
      [34.9, 32.75],
      [34.92, 33.45],
      [35.2, 33.48],
      [35.22, 32.72],
    ]),
  }),
  // Eastern Mediterranean — Levant inland desert/plateau
  Object.freeze({
    id: 'eastern_med_levant_interior',
    minLat: 31.5,
    maxLat: 36.2,
    minLon: 36.2,
    maxLon: 40.5,
    ring: Object.freeze([
      [31.5, 36.2],
      [31.5, 40.5],
      [36.2, 40.5],
      [36.2, 36.4],
      [34.2, 36.2],
    ]),
  }),
  // Black Sea / Crimea Peninsula inland interior
  Object.freeze({
    id: 'black_sea_crimea_interior',
    minLat: 45.0,
    maxLat: 45.75,
    minLon: 33.75,
    maxLon: 35.25,
    ring: Object.freeze([
      [45.0, 33.8],
      [45.05, 35.15],
      [45.6, 35.25],
      [45.75, 33.9],
      [45.4, 33.75],
    ]),
  }),
  // Baltic / Kaliningrad & Lithuania inland interior
  Object.freeze({
    id: 'baltic_kaliningrad_interior',
    minLat: 54.2,
    maxLat: 56.2,
    minLon: 21.4,
    maxLon: 25.5,
    ring: Object.freeze([
      [54.2, 21.4],
      [54.2, 25.5],
      [56.2, 25.5],
      [56.2, 21.8],
      [55.2, 21.4],
    ]),
  }),
]);

export const AIS_HEAVY_SHIP_MAX_SPEED_KT = 32;
export const AIS_SURFACE_HARD_MAX_SPEED_KT = 60;

const GNSS_SPOOF_HOTSPOTS = Object.freeze([
  Object.freeze({
    id: 'strait_of_hormuz_uae',
    label: 'UAE / Strait of Hormuz GNSS Circle-Spoof Zone',
    minLat: 22.5,
    maxLat: 27.2,
    minLon: 52.0,
    maxLon: 59.0,
  }),
  Object.freeze({
    id: 'red_sea_sinai',
    label: 'Red Sea / Sinai GNSS Spoofing Corridor',
    minLat: 12.5,
    maxLat: 31.5,
    minLon: 32.0,
    maxLon: 44.5,
  }),
  Object.freeze({
    id: 'eastern_med_levant',
    label: 'Eastern Mediterranean GNSS Spoofing Zone',
    minLat: 31.0,
    maxLat: 36.8,
    minLon: 32.0,
    maxLon: 40.8,
  }),
  Object.freeze({
    id: 'black_sea_crimea',
    label: 'Black Sea / Crimea GNSS Spoofing Zone',
    minLat: 43.5,
    maxLat: 46.5,
    minLon: 31.5,
    maxLon: 38.0,
  }),
  Object.freeze({
    id: 'baltic_kaliningrad',
    label: 'Baltic / Kaliningrad GNSS Interference Zone',
    minLat: 53.5,
    maxLat: 57.5,
    minLon: 18.0,
    maxLon: 26.0,
  }),
]);

export function isGnssSpoofHotspot(lat, lon) {
  const nLat = finiteNum(lat);
  const nLon = finiteNum(lon);
  if (nLat === null || nLon === null) return null;
  for (let i = 0; i < GNSS_SPOOF_HOTSPOTS.length; i += 1) {
    const z = GNSS_SPOOF_HOTSPOTS[i];
    if (
      nLat >= z.minLat &&
      nLat <= z.maxLat &&
      nLon >= z.minLon &&
      nLon <= z.maxLon
    ) {
      return z;
    }
  }
  return null;
}

export function isHeavyDisplacementVessel(row = {}) {
  const rawType = String(row?.type ?? row?.ship_type ?? '').trim();
  const numeric = /^\d{1,3}$/.test(rawType) ? Number(rawType) : NaN;
  if (Number.isFinite(numeric) && numeric >= 70 && numeric <= 89) return true;
  const combined =
    `${rawType} ${row?.type_specific ?? ''} ${row?.name ?? ''}`.toLowerCase();
  return /tanker|cargo|bulk|carrier|container|lng|lpg|oil|crude|powership|\bkps\b/.test(
    combined,
  );
}

/**
 * Phase 3B.4.1 (3A) — Vessel-class surface kinematic sanity gate:
 *  - Any non-SAR-aircraft MMSI (`!/^111\d{6}$/`) reporting `SOG >= 60 kt`
 *    (`PLUTO 100 kt`, `DTA 12 100 kt`) -> sanitize speed to `null` & flag spoof.
 *  - Tankers, cargo vessels, bulkers, and powerships reporting `SOG > 32 kt`
 *    (`SADAH SILVER 38.8 kt`, `KPS ORKA SULTAN`) -> sanitize speed & flag spoof.
 */
export function evaluateAisKinematicSanity(row = {}) {
  const mmsiDigits = String(row?.mmsi ?? '').replace(/\D/g, '');
  const isSarAircraft = /^111\d{6}$/.test(mmsiDigits);
  const speed = finiteNum(row?.speed ?? row?.sog ?? row?.speedKt);
  if (isSarAircraft || speed === null || speed < 0) {
    return {
      spoofed: false,
      sanitizeSpeed: false,
      reason: null,
      detail: null,
      rawSpeedKt: speed,
    };
  }
  if (speed >= AIS_SURFACE_HARD_MAX_SPEED_KT) {
    return {
      spoofed: true,
      sanitizeSpeed: true,
      reason: 'AIS_GNSS_CIRCLE_SPOOF',
      detail: 'IMPOSSIBLE_SURFACE_SPEED_GE_60KT',
      rawSpeedKt: speed,
    };
  }
  if (isHeavyDisplacementVessel(row) && speed > AIS_HEAVY_SHIP_MAX_SPEED_KT) {
    return {
      spoofed: true,
      sanitizeSpeed: true,
      reason: 'AIS_GNSS_CIRCLE_SPOOF',
      detail: 'HEAVY_VESSEL_SPEED_GT_32KT',
      rawSpeedKt: speed,
    };
  }
  return {
    spoofed: false,
    sanitizeSpeed: false,
    reason: null,
    detail: null,
    rawSpeedKt: speed,
  };
}

function pointInRing(lat, lon, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const yi = ring[i][0];
    const xi = ring[i][1];
    const yj = ring[j][0];
    const xj = ring[j][1];
    const intersects =
      yi > lat !== yj > lat &&
      lon < ((xj - xi) * (lat - yi)) / (yj - yi || 1e-15) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

/**
 * Phase 3B.3.1 (2A) / Phase 3B.4.1 (3A) — Fast, Deterministic, Harbour-Safe
 * Overland S-AIS Ghost & Hormuz/Med/Crimea/Baltic Mountain Spoof Detector.
 * Returns `true` ONLY when `(lat, lon)` lies inside a deep continental interior
 * or high-res spoof-corridor mountain landmass AND outside every navigable
 * harbour, estuary, river, and canal corridor.
 */
export function isDeepInlandGhostAis(lat, lon) {
  const nLat = finiteNum(lat);
  const nLon = finiteNum(lon);
  if (nLat === null || nLon === null) return false;
  if (Math.abs(nLat) > 90 || Math.abs(nLon) > 180) return false;
  // Phase 3B.4.2 (5A): High-priority navigable chokepoint waterway whitelist
  // (Suez Canal, Gulf of Suez, Gulf of Aqaba, Red Sea, Hormuz/Fujairah offshore,
  // Bosphorus, Malacca, Panama, Kiel, SA Gulfs) ALWAYS clears before inland masks.
  if (isInNavigableChokepointWaterway(nLat, nLon)) return false;
  // Navigable harbours, estuaries, rivers & canals always pass immediately
  for (let i = 0; i < NAVIGABLE_WATERWAY_ALLOWLIST.length; i += 1) {
    const b = NAVIGABLE_WATERWAY_ALLOWLIST[i];
    if (nLat >= b[0] && nLat <= b[2] && nLon >= b[1] && nLon <= b[3]) {
      return false;
    }
  }
  if (nLat < -79.5) return true;
  for (let i = 0; i < DEEP_INLAND_CONTINENTAL_POLYGONS.length; i += 1) {
    const poly = DEEP_INLAND_CONTINENTAL_POLYGONS[i];
    if (
      nLat < poly.minLat ||
      nLat > poly.maxLat ||
      nLon < poly.minLon ||
      nLon > poly.maxLon
    ) {
      continue;
    }
    if (pointInRing(nLat, nLon, poly.ring)) {
      return true;
    }
  }
  return false;
}

const QUARANTINED_OVERLAND_AIS_MAX = 128;
const quarantinedOverlandAisRing = new Map();

/**
 * Record a quarantined deep-inland S-AIS ghost packet or GNSS circle-spoof /
 * impossible-kinematics event in the bounded ring buffer consumed by
 * `anomalyHunter.mjs` Domain 3 (`AIS_SPOOF_SUSPECTED` / `AIS_GNSS_CIRCLE_SPOOF`).
 */
export function recordQuarantinedOverlandAisEvent(
  row,
  nowMs = Date.now(),
  options = {},
) {
  if (!row || !Number.isFinite(row.lat) || !Number.isFinite(row.lon)) {
    return null;
  }
  const mmsi = String(row.mmsi || row.id || 'UNKNOWN');
  const h3 = resolveH3Pair(row.lat, row.lon);
  const tsMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  const speedKt = finiteNum(
    row.raw_speed_kt ?? row.speed ?? row.speedKt ?? row.sog,
  );
  const hotspot = isGnssSpoofHotspot(row.lat, row.lon);
  const isCircleSpoof = Boolean(
    options.circleSpoof ||
    hotspot ||
    row.kinematic_spoof ||
    options.reason === 'AIS_GNSS_CIRCLE_SPOOF' ||
    options.tag === 'AIS_GNSS_CIRCLE_SPOOF',
  );
  const defaultTag = isCircleSpoof
    ? 'AIS_GNSS_CIRCLE_SPOOF'
    : 'AIS_SPOOF_SUSPECTED';
  const defaultReason = isCircleSpoof
    ? 'AIS_GNSS_CIRCLE_SPOOF'
    : 'AIS_OVERLAND_CORRUPT_PACKET';
  const entry = {
    id: `ais-overland-ghost-${mmsi}`,
    mmsi,
    name: sanitizeAisVesselName(row.name || `MMSI ${mmsi}`),
    lat: Math.round(row.lat * 1e5) / 1e5,
    lon: Math.round(row.lon * 1e5) / 1e5,
    speedKt: speedKt !== null ? Math.round(speedKt * 10) / 10 : null,
    h3Res4: h3.res4,
    h3Res7: h3.res7,
    tag: options.tag || defaultTag,
    reason: options.reason || defaultReason,
    ...(options.detail ? { detail: options.detail } : {}),
    ...(hotspot ? { hotspotId: hotspot.id, hotspotLabel: hotspot.label } : {}),
    circleSpoof: isCircleSpoof,
    quarantined: options.quarantined !== false,
    timestamp: new Date(tsMs).toISOString(),
    timestampMs: tsMs,
  };
  quarantinedOverlandAisRing.delete(mmsi);
  quarantinedOverlandAisRing.set(mmsi, entry);
  while (quarantinedOverlandAisRing.size > QUARANTINED_OVERLAND_AIS_MAX) {
    quarantinedOverlandAisRing.delete(
      quarantinedOverlandAisRing.keys().next().value,
    );
  }
  return entry;
}

export function getQuarantinedOverlandAisEvents() {
  return [...quarantinedOverlandAisRing.values()].map((e) => ({ ...e }));
}

export function clearQuarantinedOverlandAisEvents() {
  quarantinedOverlandAisRing.clear();
}

function parseEpochSeconds(value, fallbackMs = null) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (value > 10_000_000_000) return Math.floor(value / 1000);
    if (value > 1_000_000_000) return Math.floor(value);
    if (value >= 0 && value < 31_536_000 && Number.isFinite(fallbackMs)) {
      // Relative age in seconds (e.g. Open Waters `seen: 120` = 2 min ago)
      return Math.floor(fallbackMs / 1000 - value);
    }
  }
  if (typeof value === 'string' && value.trim()) {
    const trimmed = value.trim();
    const numeric = Number(trimmed);
    if (Number.isFinite(numeric)) {
      if (numeric > 10_000_000_000) return Math.floor(numeric / 1000);
      if (numeric > 1_000_000_000) return Math.floor(numeric);
      if (numeric >= 0 && numeric < 31_536_000 && Number.isFinite(fallbackMs)) {
        return Math.floor(fallbackMs / 1000 - numeric);
      }
    }
    const parsed = Date.parse(trimmed);
    if (!Number.isNaN(parsed)) return Math.floor(parsed / 1000);
  }
  return Number.isFinite(fallbackMs) ? Math.floor(fallbackMs / 1000) : null;
}

function extractCoordinates(featureOrRow) {
  const geomCoords = featureOrRow?.geometry?.coordinates;
  if (Array.isArray(geomCoords) && geomCoords.length >= 2) {
    const lon = finiteNum(geomCoords[0]);
    const lat = finiteNum(geomCoords[1]);
    if (lat !== null && lon !== null) return { lat, lon };
  }
  const props =
    featureOrRow?.properties && typeof featureOrRow.properties === 'object'
      ? featureOrRow.properties
      : featureOrRow;
  const lat =
    finiteNum(props?.lat) ??
    finiteNum(props?.latitude) ??
    finiteNum(props?.Latitude) ??
    finiteNum(featureOrRow?.lat) ??
    finiteNum(featureOrRow?.latitude);
  const lon =
    finiteNum(props?.lon) ??
    finiteNum(props?.lng) ??
    finiteNum(props?.longitude) ??
    finiteNum(props?.Longitude) ??
    finiteNum(featureOrRow?.lon) ??
    finiteNum(featureOrRow?.longitude);
  if (lat === null || lon === null) return null;
  return { lat, lon };
}

function positiveDim(value) {
  const n = finiteNum(value);
  return n !== null && n > 0 && n < 2000 ? n : null;
}

function computeHullDimension(direct, a, b) {
  const exact = positiveDim(direct);
  if (exact !== null) return exact;
  const partA = finiteNum(a);
  const partB = finiteNum(b);
  if (partA !== null && partB !== null && partA >= 0 && partB >= 0) {
    const total = partA + partB;
    return total > 0 && total < 2000 ? total : null;
  }
  return null;
}

/**
 * Map a single Open Waters GeoJSON Feature or JSON vessel record into the exact
 * row schema expected by `src/sources/live/vessels.js` (`vesselSnapshot`).
 */
export function normalizeOpenWatersFeature(featureOrRow, nowMs = Date.now()) {
  if (!featureOrRow || typeof featureOrRow !== 'object') return null;
  const coords = extractCoordinates(featureOrRow);
  if (!coords) return null;
  const { lat, lon } = coords;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  // Filter standard AIS invalid 91°/181° sentinels and null-island noise.
  if (lat === 0 && lon === 0) return null;

  const props =
    featureOrRow.properties && typeof featureOrRow.properties === 'object'
      ? featureOrRow.properties
      : featureOrRow;

  const rawMmsi =
    props.mmsi ??
    props.MMSI ??
    props.user_id ??
    props.UserID ??
    featureOrRow.id ??
    '';
  const mmsiText = String(rawMmsi).replace(/\D/g, '').slice(0, 10);
  const fallbackId = cleanText(props.id ?? featureOrRow.id ?? '', 48);
  const idKey = mmsiText || fallbackId;
  if (!idKey) return null;

  const rawName = sanitizeAisVesselName(
    props.name ??
      props.ship_name ??
      props.vessel_name ??
      props.ShipName ??
      props.callsign ??
      '',
  ).slice(0, 64);
  const rawImo = String(props.imo ?? props.ImoNumber ?? '')
    .replace(/\D/g, '')
    .slice(0, 10);
  const imo = rawImo && rawImo !== '0' ? rawImo : '';

  const rawType =
    props.ship_type ??
    props.shipType ??
    props.vessel_type ??
    props.type ??
    props.Type ??
    '';
  const type =
    rawType !== null && rawType !== undefined && String(rawType).trim() !== ''
      ? String(rawType).trim()
      : '';
  const typeSpecific = cleanText(
    props.type_specific ?? props.type_name ?? props.ship_type_name ?? '',
    48,
  );

  const destination = sanitizeAisVesselName(
    props.destination ?? props.Destination ?? '',
  ).slice(0, 64);

  const rawSpeed =
    finiteNum(props.sog) ??
    finiteNum(props.speed) ??
    finiteNum(props.speed_over_ground) ??
    finiteNum(props.Sog);
  // ITU-R M.1371 sentinel filter: SOG >= 102.2 kt (102.3 = unavailable) -> null
  const validSentinelSpeed =
    rawSpeed !== null && rawSpeed >= 0 && rawSpeed < 102.2 ? rawSpeed : null;

  const rawCourse =
    finiteNum(props.cog) ??
    finiteNum(props.course) ??
    finiteNum(props.course_over_ground) ??
    finiteNum(props.Cog);
  // ITU-R M.1371 sentinel filter: COG >= 360° (360.0 = unavailable) -> null
  const course =
    rawCourse !== null && rawCourse >= 0 && rawCourse < 360 ? rawCourse : null;

  const rawHeading =
    finiteNum(props.heading) ??
    finiteNum(props.true_heading) ??
    finiteNum(props.hdg) ??
    finiteNum(props.TrueHeading);
  // ITU-R M.1371 sentinel filter: TrueHeading === 511 or >= 360° -> null
  const heading =
    rawHeading !== null &&
    rawHeading >= 0 &&
    rawHeading < 360 &&
    rawHeading !== 511
      ? rawHeading
      : null;

  const length = computeHullDimension(
    props.length ?? props.Length,
    props.dim_a ?? props.to_bow ?? props.Dimension?.A,
    props.dim_b ?? props.to_stern ?? props.Dimension?.B,
  );
  const beam = computeHullDimension(
    props.beam ?? props.width ?? props.Beam,
    props.dim_c ?? props.to_port ?? props.Dimension?.C,
    props.dim_d ?? props.to_starboard ?? props.Dimension?.D,
  );

  const epochSec = parseEpochSeconds(
    props.position_at ??
      props.positionAt ??
      props.PositionAt ??
      props.time ??
      props.timestamp ??
      props.last_position_epoch ??
      props.last_position_UTC ??
      props.time_utc ??
      props.seen ??
      props.last_seen ??
      props.updated_at,
    nowMs,
  );
  const seenAgeSec =
    epochSec !== null ? Math.max(0, Math.floor(nowMs / 1000) - epochSec) : null;

  const rawNavStatus = finiteNum(
    props.nav_status ??
      props.navStatus ??
      props.navigational_status ??
      props.NavigationalStatus,
  );
  const navStatus =
    rawNavStatus !== null && rawNavStatus >= 0 && rawNavStatus <= 15
      ? Math.round(rawNavStatus)
      : null;
  const rawMsgType = finiteNum(
    props.msg_type ?? props.msgType ?? props.message_type ?? props.ais_msg_type,
  );
  const msgType =
    rawMsgType !== null && rawMsgType >= 1 && rawMsgType <= 27
      ? Math.round(rawMsgType)
      : null;

  const mmsiKey = mmsiText || idKey;
  const specMmsi = classifySpecialMmsi(mmsiKey);
  const resolvedType =
    specMmsi &&
    (!type ||
      type === '0' ||
      type === '90' ||
      type.toUpperCase() === 'OTHER' ||
      specMmsi.code === 'ATON' ||
      specMmsi.code === 'COAST_STATION')
      ? specMmsi.type
      : type;

  const rawClass = String(props.ais_class ?? props.class ?? '')
    .trim()
    .toUpperCase();
  const isClassB =
    rawClass === 'B' ||
    msgType === 18 ||
    msgType === 19 ||
    msgType === 24 ||
    /^(36|37)$/.test(resolvedType) ||
    /sailing|pleasure|leisure|yacht/i.test(`${resolvedType} ${typeSpecific}`);

  const kinematic = evaluateAisKinematicSanity({
    mmsi: mmsiKey,
    type: resolvedType,
    type_specific: typeSpecific,
    name: rawName,
    speed: validSentinelSpeed,
    lat,
    lon,
  });
  const speed = kinematic.sanitizeSpeed ? null : validSentinelSpeed;

  const row = {
    lat,
    lon,
    mmsi: mmsiKey,
    name: rawName || (mmsiText ? `MMSI ${mmsiText}` : idKey),
    imo,
    type: resolvedType,
    ...(typeSpecific && typeSpecific !== resolvedType
      ? { type_specific: typeSpecific }
      : {}),
    destination,
    ais_class: isClassB ? 'B' : 'A',
    ...(length !== null ? { length } : {}),
    ...(beam !== null ? { beam } : {}),
    ...(kinematic.sanitizeSpeed
      ? {
          speed: null,
          sog: null,
          kinematic_spoof: true,
          spoof_reason: kinematic.reason,
          spoof_detail: kinematic.detail,
          raw_speed_kt: Math.round(kinematic.rawSpeedKt * 10) / 10,
        }
      : speed !== null
        ? { speed }
        : {}),
    ...(course !== null ? { course } : {}),
    ...(heading !== null ? { heading } : {}),
    ...(navStatus !== null ? { nav_status: navStatus } : {}),
    ...(msgType !== null ? { msg_type: msgType } : {}),
    ...(epochSec !== null
      ? {
          last_position_epoch: epochSec,
          last_position_UTC: new Date(epochSec * 1000).toISOString(),
          position_at: new Date(epochSec * 1000).toISOString(),
        }
      : {}),
    ...(seenAgeSec !== null ? { seen: seenAgeSec } : {}),
    ...(props.virtual === true || props.virtual_aid === true
      ? { virtual: true }
      : {}),
    ...(specMmsi
      ? {
          mmsi_class: specMmsi.code,
          status_badge: specMmsi.statusBadge,
          stationary: specMmsi.stationary,
          suppress_wake: specMmsi.suppressWake,
          ...(specMmsi.isAton ? { is_aton: true } : {}),
        }
      : {}),
  };

  return row;
}

/**
 * Normalize an Open Waters `/v1/vessels` GeoJSON FeatureCollection (or array
 * payload) into deduplicated rows ordered by most recent observation.
 * Quarantines deep-inland ghost S-AIS packets out of `/api/vessels` into the
 * bounded overland anomaly ring buffer and routes impossible kinematic speeds
 * (`>= 60 kt` non-SAR / `> 32 kt` tanker/cargo/bulker/powership) into Domain 3.
 */
export function normalizeOpenWatersPayload(
  payload,
  { maxRows = DEFAULT_MAX_ROWS, nowMs = Date.now() } = {},
) {
  const list = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.features)
      ? payload.features
      : Array.isArray(payload?.vessels)
        ? payload.vessels
        : Array.isArray(payload?.rows)
          ? payload.rows
          : Array.isArray(payload?.data)
            ? payload.data
            : [];

  const byKey = new Map();
  let newestPositionAt = null;
  let quarantinedCount = 0;
  let kinematicSpoofCount = 0;
  for (const item of list) {
    const row = normalizeOpenWatersFeature(item, nowMs);
    if (!row) continue;
    if (isDeepInlandGhostAis(row.lat, row.lon)) {
      recordQuarantinedOverlandAisEvent(row, nowMs, {
        detail: row.spoof_detail || undefined,
      });
      quarantinedCount += 1;
      continue;
    }
    if (row.kinematic_spoof) {
      recordQuarantinedOverlandAisEvent(row, nowMs, {
        circleSpoof: true,
        tag: 'AIS_GNSS_CIRCLE_SPOOF',
        reason: 'AIS_GNSS_CIRCLE_SPOOF',
        detail: row.spoof_detail || 'IMPOSSIBLE_SURFACE_KINEMATICS',
        quarantined: false,
      });
      kinematicSpoofCount += 1;
    }
    const key = row.mmsi;
    const prev = byKey.get(key);
    if (
      !prev ||
      (row.last_position_epoch || 0) >= (prev.last_position_epoch || 0)
    ) {
      byKey.set(key, prev ? mergeVesselParticulars(row, prev) : row);
    } else {
      byKey.set(key, mergeVesselParticulars(prev, row));
    }
    if (row.last_position_epoch) {
      const ms = row.last_position_epoch * 1000;
      if (newestPositionAt === null || ms > newestPositionAt) {
        newestPositionAt = ms;
      }
    }
  }

  const rows = [...byKey.values()]
    .sort((a, b) => (b.last_position_epoch || 0) - (a.last_position_epoch || 0))
    .slice(0, Math.max(1, Math.min(maxRows, 25_000)));

  return { rows, newestPositionAt, quarantinedCount, kinematicSpoofCount };
}

function isGenericMmsiName(name, mmsi) {
  const clean = String(name || '').trim();
  return !clean || clean === `MMSI ${mmsi}` || clean === String(mmsi);
}

/**
 * Merge static AIS particulars (`name`, `destination`, `imo`, `type`, `length`,
 * `beam`, `ais_class`) from `olderOrStatic` into `newerPosition` WITHOUT ever
 * overwriting newer dynamic coordinates, speed, course, heading, or `position_at`.
 */
export function mergeVesselParticulars(newerPosition, olderOrStatic) {
  if (!olderOrStatic || typeof olderOrStatic !== 'object') return newerPosition;
  if (!newerPosition || typeof newerPosition !== 'object') return olderOrStatic;
  const mmsi = newerPosition.mmsi || olderOrStatic.mmsi || '';
  const merged = { ...newerPosition };
  if (
    isGenericMmsiName(merged.name, mmsi) &&
    !isGenericMmsiName(olderOrStatic.name, mmsi)
  ) {
    merged.name = olderOrStatic.name;
  }
  if (!merged.destination && olderOrStatic.destination) {
    merged.destination = olderOrStatic.destination;
  }
  if (!merged.imo && olderOrStatic.imo) {
    merged.imo = olderOrStatic.imo;
  }
  if (!merged.type && olderOrStatic.type) {
    merged.type = olderOrStatic.type;
  }
  if (!merged.type_specific && olderOrStatic.type_specific) {
    merged.type_specific = olderOrStatic.type_specific;
  }
  if (merged.length === undefined && olderOrStatic.length !== undefined) {
    merged.length = olderOrStatic.length;
  }
  if (merged.beam === undefined && olderOrStatic.beam !== undefined) {
    merged.beam = olderOrStatic.beam;
  }
  if (olderOrStatic.ais_class === 'B' && merged.ais_class !== 'B') {
    merged.ais_class = 'B';
  }
  return merged;
}

/**
 * Extract static-only AIS particulars (Message 5/24 / `ShipStaticData`) that
 * lack coordinates so they enrich an existing warm vessel entry without
 * replacing fresher position fixes.
 */
export function extractStaticVesselPatch(frame) {
  if (!frame || typeof frame !== 'object') return null;
  const src =
    frame.Message?.ShipStaticData || frame.message || frame.properties || frame;
  const meta = frame.MetaData || {};
  const rawMmsi =
    meta.MMSI ?? frame.mmsi ?? src.mmsi ?? src.UserID ?? src.user_id ?? '';
  const mmsi = String(rawMmsi).replace(/\D/g, '').slice(0, 10);
  if (!mmsi) return null;
  const name = sanitizeAisVesselName(
    meta.ShipName ?? src.name ?? src.Name ?? src.ship_name ?? '',
  ).slice(0, 64);
  const destination = sanitizeAisVesselName(
    src.destination ?? src.Destination ?? '',
  ).slice(0, 64);
  const rawImo = String(src.imo ?? src.ImoNumber ?? '')
    .replace(/\D/g, '')
    .slice(0, 10);
  const imo = rawImo && rawImo !== '0' ? rawImo : '';
  const rawType = src.ship_type ?? src.shipType ?? src.Type ?? src.type ?? '';
  const type =
    rawType !== null && rawType !== undefined && String(rawType).trim() !== ''
      ? String(rawType).trim()
      : '';
  const length = computeHullDimension(
    src.length ?? src.Length,
    src.dim_a ?? src.Dimension?.A,
    src.dim_b ?? src.Dimension?.B,
  );
  const beam = computeHullDimension(
    src.beam ?? src.Beam,
    src.dim_c ?? src.Dimension?.C,
    src.dim_d ?? src.Dimension?.D,
  );
  if (
    !name &&
    !destination &&
    !imo &&
    !type &&
    length === null &&
    beam === null
  ) {
    return null;
  }
  return {
    mmsi,
    ...(name ? { name } : {}),
    ...(destination ? { destination } : {}),
    ...(imo ? { imo } : {}),
    ...(type ? { type } : {}),
    ...(length !== null ? { length } : {}),
    ...(beam !== null ? { beam } : {}),
  };
}

/**
 * Normalize a single Open Waters `/v1/stream` JSON event frame (or `/v0/stream`
 * AISStream-compatible envelope) into a vessel row.
 */
export function normalizeOpenWatersStreamEvent(frame, nowMs = Date.now()) {
  if (!frame || typeof frame !== 'object') return null;

  // Keyless `/v1/stream` event envelope:
  // { type: "event", msg_type: 1, mmsi, lat, lon, time, position_at, message: { ... } }
  if (
    frame.type === 'event' ||
    frame.type === 'vessel' ||
    frame.type === 'snapshot'
  ) {
    const merged = {
      ...(frame.message && typeof frame.message === 'object'
        ? frame.message
        : {}),
      ...(frame.properties && typeof frame.properties === 'object'
        ? frame.properties
        : {}),
      msg_type:
        frame.msg_type ?? frame.message?.msg_type ?? frame.properties?.msg_type,
      mmsi:
        frame.mmsi ??
        frame.message?.mmsi ??
        frame.message?.UserID ??
        frame.properties?.mmsi,
      lat:
        frame.lat ??
        frame.latitude ??
        frame.message?.lat ??
        frame.message?.Latitude,
      lon:
        frame.lon ??
        frame.longitude ??
        frame.message?.lon ??
        frame.message?.Longitude,
      position_at:
        frame.position_at ??
        frame.message?.position_at ??
        frame.properties?.position_at,
      time: frame.time ?? frame.timestamp ?? frame.message?.time,
    };
    return normalizeOpenWatersFeature(merged, nowMs);
  }

  // Optional `/v0/stream` AISStream-compatible envelope:
  // { MessageType, MetaData: { MMSI, ShipName, latitude, longitude, time_utc }, Message: { PositionReport: ... } }
  if (frame.MetaData && typeof frame.MetaData === 'object') {
    const meta = frame.MetaData;
    const msgType = frame.MessageType;
    const body =
      (msgType && frame.Message?.[msgType]) ||
      frame.Message?.PositionReport ||
      frame.Message?.StandardClassBPositionReport ||
      frame.Message?.ExtendedClassBPositionReport ||
      frame.Message?.ShipStaticData ||
      {};
    const isClassBMsg =
      msgType === 'StandardClassBPositionReport' ||
      msgType === 'ExtendedClassBPositionReport';
    return normalizeOpenWatersFeature(
      {
        mmsi: meta.MMSI ?? body.UserID,
        name: meta.ShipName ?? body.Name,
        lat: meta.latitude ?? body.Latitude,
        lon: meta.longitude ?? body.Longitude,
        sog: body.Sog,
        cog: body.Cog,
        heading: body.TrueHeading,
        imo: body.ImoNumber,
        ship_type: body.Type,
        destination: body.Destination,
        Dimension: body.Dimension,
        ais_class: isClassBMsg ? 'B' : 'A',
        position_at: meta.position_at ?? meta.time_utc,
        time: meta.time_utc,
      },
      nowMs,
    );
  }

  if (frame.type === 'Feature') {
    return normalizeOpenWatersFeature(frame, nowMs);
  }
  return null;
}

/**
 * Normalize an Open Waters `/v1/vessels/{mmsi}/track` or stock `/api/vessels/track`
 * response into chronological `{ lat, lon, t, speed?, heading? }` samples.
 *
 * Supports:
 *  - GeoJSON `Feature` (`LineString` or `MultiLineString` with `properties.times` /
 *    `timestamps` / `time` / `t` arrays or 3rd/4th coordinate timestamps)
 *  - GeoJSON `FeatureCollection` (`Point`, `LineString`, `MultiLineString`)
 *  - `{ samples | points | positions | track | data }` arrays or top-level arrays
 */
export function normalizeOpenWatersTrackPayload(payload) {
  const samples = [];
  const pushPoint = (
    lat,
    lon,
    rawTime,
    { speed = null, heading = null } = {},
  ) => {
    const nLat = finiteNum(lat);
    const nLon = finiteNum(lon);
    if (
      nLat === null ||
      nLon === null ||
      Math.abs(nLat) > 90 ||
      Math.abs(nLon) > 180 ||
      (nLat === 0 && nLon === 0)
    ) {
      return;
    }
    const t = parseEpochSeconds(rawTime);
    const nSpd = finiteNum(speed);
    const nHdg = finiteNum(heading);
    samples.push({
      lat: nLat,
      lon: nLon,
      ...(t !== null ? { t } : {}),
      ...(nSpd !== null && nSpd >= 0 && nSpd <= 80 ? { speed: nSpd } : {}),
      ...(nHdg !== null && nHdg >= 0 && nHdg <= 360 ? { heading: nHdg } : {}),
    });
  };

  const readCoordTime = (coord, propTimes, idx) => {
    if (Array.isArray(propTimes) && propTimes[idx] !== undefined) {
      return propTimes[idx];
    }
    if (Array.isArray(coord)) {
      if (coord.length >= 4 && finiteNum(coord[3]) !== null) return coord[3];
      if (coord.length >= 3) {
        const c2 = finiteNum(coord[2]);
        if (c2 !== null && c2 > 1_000_000_000) return c2;
      }
    }
    return undefined;
  };

  const extractTimesArray = (props) => {
    if (!props || typeof props !== 'object') return [];
    if (Array.isArray(props.times)) return props.times;
    if (Array.isArray(props.timestamps)) return props.timestamps;
    if (Array.isArray(props.time)) return props.time;
    if (Array.isArray(props.t)) return props.t;
    return [];
  };

  const extractSpeedsArray = (props) => {
    if (!props || typeof props !== 'object') return [];
    if (Array.isArray(props.speeds)) return props.speeds;
    if (Array.isArray(props.sogs)) return props.sogs;
    if (Array.isArray(props.sog)) return props.sog;
    return [];
  };

  const extractHeadingsArray = (props) => {
    if (!props || typeof props !== 'object') return [];
    if (Array.isArray(props.headings)) return props.headings;
    if (Array.isArray(props.cogs)) return props.cogs;
    if (Array.isArray(props.cog)) return props.cog;
    return [];
  };

  const ingestGeometry = (geom, props = {}) => {
    if (!geom || typeof geom !== 'object') return;
    const type = geom.type;
    const coords = geom.coordinates;
    if (!Array.isArray(coords)) return;

    if (type === 'Point') {
      const [lon, lat] = coords;
      pushPoint(
        lat,
        lon,
        props?.time ??
          props?.timestamp ??
          props?.ts ??
          props?.t ??
          readCoordTime(coords, null, 0),
        {
          speed: props?.sog ?? props?.speed,
          heading: props?.cog ?? props?.heading ?? props?.course,
        },
      );
      return;
    }

    if (type === 'LineString') {
      const times = extractTimesArray(props);
      const speeds = extractSpeedsArray(props);
      const headings = extractHeadingsArray(props);
      for (let i = 0; i < coords.length; i += 1) {
        const c = coords[i];
        if (!Array.isArray(c) || c.length < 2) continue;
        pushPoint(c[1], c[0], readCoordTime(c, times, i), {
          speed: speeds[i],
          heading: headings[i],
        });
      }
      return;
    }

    if (type === 'MultiLineString') {
      const times = extractTimesArray(props);
      const speeds = extractSpeedsArray(props);
      const headings = extractHeadingsArray(props);
      const nestedTimes = Array.isArray(times[0]);
      let flatIdx = 0;
      for (let s = 0; s < coords.length; s += 1) {
        const line = coords[s];
        if (!Array.isArray(line)) continue;
        const segTimes =
          nestedTimes && Array.isArray(times[s]) ? times[s] : null;
        for (let i = 0; i < line.length; i += 1) {
          const c = line[i];
          if (!Array.isArray(c) || c.length < 2) {
            flatIdx += 1;
            continue;
          }
          const rawT = segTimes
            ? readCoordTime(c, segTimes, i)
            : readCoordTime(c, times, flatIdx);
          pushPoint(c[1], c[0], rawT, {
            speed: speeds[flatIdx],
            heading: headings[flatIdx],
          });
          flatIdx += 1;
        }
      }
    }
  };

  const ingestList = (list) => {
    for (const item of list) {
      if (!item) continue;
      if (Array.isArray(item) && item.length >= 2) {
        // Coordinate tuple: [lon, lat, ts?]
        pushPoint(item[1], item[0], item[2]);
      } else if (typeof item === 'object') {
        if (item.geometry) {
          ingestGeometry(item.geometry, item.properties || item);
          continue;
        }
        const props =
          item.properties && typeof item.properties === 'object'
            ? item.properties
            : item;
        pushPoint(
          props.lat ?? props.latitude ?? item.lat ?? item.latitude,
          props.lon ??
            props.lng ??
            props.longitude ??
            item.lon ??
            item.lng ??
            item.longitude,
          props.t ??
            props.time ??
            props.timestamp ??
            props.ts ??
            props.last_position_epoch ??
            item.t ??
            item.time ??
            item.timestamp,
          {
            speed: props.sog ?? props.speed ?? item.sog ?? item.speed,
            heading:
              props.cog ??
              props.heading ??
              props.course ??
              item.cog ??
              item.heading,
          },
        );
      }
    }
  };

  if (Array.isArray(payload)) {
    ingestList(payload);
  } else if (Array.isArray(payload?.features)) {
    for (const f of payload.features) {
      if (f?.geometry) ingestGeometry(f.geometry, f.properties || f);
    }
  } else if (payload?.geometry) {
    ingestGeometry(payload.geometry, payload.properties || payload);
  } else if (Array.isArray(payload?.samples)) {
    ingestList(payload.samples);
  } else if (Array.isArray(payload?.points)) {
    ingestList(payload.points);
  } else if (Array.isArray(payload?.positions)) {
    ingestList(payload.positions);
  } else if (Array.isArray(payload?.track)) {
    ingestList(payload.track);
  } else if (Array.isArray(payload?.data)) {
    ingestList(payload.data);
  }

  return mergeVesselTrackSamples(samples);
}

/**
 * Extract vessel name and destination metadata from any Open Waters track
 * payload (`Feature`, `FeatureCollection`, `{ vessel }`, or top-level object).
 */
export function extractOpenWatersTrackMetadata(payload) {
  let vesselName = '';
  let destination = '';
  const inspectObj = (obj) => {
    if (!obj || typeof obj !== 'object') return;
    if (!vesselName) {
      vesselName = sanitizeAisVesselName(
        obj.name || obj.ship_name || obj.vessel_name || '',
      );
    }
    if (!destination) {
      destination = sanitizeAisVesselName(obj.destination || obj.dest || '');
    }
  };
  inspectObj(payload?.vessel);
  inspectObj(payload?.properties);
  inspectObj(payload);
  if (Array.isArray(payload?.features)) {
    for (const f of payload.features) {
      inspectObj(f?.properties);
      if (vesselName && destination) break;
    }
  }
  return { vesselName, destination };
}

/**
 * Chronologically merge and deduplicate multiple vessel track sample arrays
 * while preserving the most recent `MAX_TRACK_SAMPLES` (`1,024`) fixes.
 */
export function mergeVesselTrackSamples(...lists) {
  const combined = [];
  let seq = 0;
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const raw of list) {
      if (!raw || typeof raw !== 'object') continue;
      const lat = finiteNum(raw.lat ?? raw.latitude);
      const lon = finiteNum(raw.lon ?? raw.lng ?? raw.longitude);
      if (
        lat === null ||
        lon === null ||
        Math.abs(lat) > 90 ||
        Math.abs(lon) > 180 ||
        (lat === 0 && lon === 0)
      ) {
        continue;
      }
      const t = parseEpochSeconds(raw.t ?? raw.time ?? raw.timestamp);
      const speed = finiteNum(raw.speed ?? raw.sog);
      const heading = finiteNum(raw.heading ?? raw.cog ?? raw.course);
      combined.push({
        lat,
        lon,
        ...(t !== null ? { t } : {}),
        ...(speed !== null && speed >= 0 && speed <= 80 ? { speed } : {}),
        ...(heading !== null && heading >= 0 && heading <= 360
          ? { heading }
          : {}),
        _seq: seq++,
      });
    }
  }

  const hasAnyTime = combined.some((p) => Number.isFinite(p.t));
  if (hasAnyTime) {
    combined.sort((a, b) => {
      const ta = Number.isFinite(a.t) ? a.t : Infinity;
      const tb = Number.isFinite(b.t) ? b.t : Infinity;
      if (ta !== tb) return ta - tb;
      return a._seq - b._seq;
    });
  }

  const deduped = [];
  for (const pt of combined) {
    const { _seq, ...clean } = pt;
    const prev = deduped[deduped.length - 1];
    if (
      prev &&
      prev.t === clean.t &&
      Math.abs(prev.lat - clean.lat) < 1e-6 &&
      Math.abs(prev.lon - clean.lon) < 1e-6
    ) {
      // Preserve speed/heading metadata if the newer duplicate carries it
      if (clean.speed !== undefined && prev.speed === undefined) {
        prev.speed = clean.speed;
      }
      if (clean.heading !== undefined && prev.heading === undefined) {
        prev.heading = clean.heading;
      }
      continue;
    }
    deduped.push(clean);
  }
  return deduped.slice(-MAX_TRACK_SAMPLES);
}

/**
 * Shared Stage 3.0.9 Open Waters `GET /v1/vessels/{mmsi}/track?from=...&to=...`
 * 24h track hydration helper used by BOTH `/api/vessels/track` AND
 * `/api/oliv/tracks/vessel` via the single shared `openWatersTrackGuard` cache.
 *
 *  - Primary request uses official Open Waters `from` & `to` ISO timestamps
 *    (default 24h window, `3,500 ms` timeout, `Authorization: Bearer` when keyed,
 *    compliant `User-Agent: OLIV-Planetary-Engine/3.0`).
 *  - Falls back cleanly ONCE to bare `/v1/vessels/{mmsi}/track` if the
 *    timestamped query returns `400`, `422`, or `404`.
 *  - Caches unified `{ samples, points, vesselName, destination, source }`
 *    for `120s` per MMSI while strictly respecting Open Waters' track rate cap.
 */
export async function fetchOpenWatersVesselTrack24h(
  rawMmsi,
  {
    currentEnv = {},
    fetchImpl = (...args) => globalThis.fetch(...args),
    trackGuard = null,
    paceUpstream = null,
    timeoutMs = OPENWATERS_TRACK_TIMEOUT_MS,
    lookbackHours = 24,
    now = () => Date.now(),
    onRateLimited = null,
  } = {},
) {
  const mmsi = String(rawMmsi || '')
    .replace(/\D/g, '')
    .trim();
  if (!/^\d{5,10}$/.test(mmsi)) {
    return {
      samples: [],
      points: [],
      vesselName: '',
      destination: '',
      source: null,
      rateCapped: false,
      cached: false,
      status: 400,
    };
  }

  const nowMs = now();
  const cached = trackGuard?.getCached?.(mmsi, nowMs);
  if (cached) {
    const cachedSamples = Array.isArray(cached.samples)
      ? cached.samples
      : Array.isArray(cached.points)
        ? cached.points
        : [];
    const cachedPoints = Array.isArray(cached.points)
      ? cached.points
      : cachedSamples;
    return {
      samples: cachedSamples,
      points: cachedPoints,
      vesselName: cached.vesselName || '',
      destination: cached.destination || '',
      source: cached.source || 'openwaters_rest_cached',
      rateCapped: false,
      cached: true,
      status: 200,
    };
  }

  const runFetch = async () => {
    const checkNow = now();
    const recheck = trackGuard?.getCached?.(mmsi, checkNow);
    if (recheck) {
      const s = Array.isArray(recheck.samples)
        ? recheck.samples
        : Array.isArray(recheck.points)
          ? recheck.points
          : [];
      const p = Array.isArray(recheck.points) ? recheck.points : s;
      return {
        samples: s,
        points: p,
        vesselName: recheck.vesselName || '',
        destination: recheck.destination || '',
        source: recheck.source || 'openwaters_rest_cached',
        rateCapped: false,
        cached: true,
        status: 200,
      };
    }
    if (
      trackGuard &&
      typeof trackGuard.tryConsume === 'function' &&
      !trackGuard.tryConsume(checkNow)
    ) {
      return {
        samples: [],
        points: [],
        vesselName: '',
        destination: '',
        source: null,
        rateCapped: true,
        cached: false,
        status: 429,
      };
    }

    const apiKey = sanitizeEnvSecret(currentEnv?.OPENWATERS_API_KEY);
    const headers = {
      Accept: 'application/geo+json, application/json',
      'User-Agent': OPENWATERS_USER_AGENT,
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    };
    const hours = Math.max(1, Math.min(168, Number(lookbackHours) || 24));
    const fromIso = new Date(checkNow - hours * 3_600_000).toISOString();
    const toIso = new Date(checkNow).toISOString();
    const baseTrackUrl = `${OPENWATERS_VESSELS_URL}/${encodeURIComponent(mmsi)}/track`;
    const primaryUrl = `${baseTrackUrl}?from=${encodeURIComponent(fromIso)}&to=${encodeURIComponent(toIso)}`;

    const attempt = async (targetUrl, msBudget) => {
      if (typeof paceUpstream === 'function') {
        await paceUpstream();
      }
      const signal = AbortSignal.timeout(Math.max(250, msBudget));
      const resp = await fetchImpl(targetUrl, { headers, signal });
      return { resp, signal };
    };

    try {
      const effectiveBudget = Math.max(
        300,
        Math.min(10_000, Number(timeoutMs) || OPENWATERS_TRACK_TIMEOUT_MS),
      );
      const startedAt = now();
      let { resp, signal } = await attempt(primaryUrl, effectiveBudget);
      let queryMode = 'from_to';

      // Clean fallback to bare `/v1/vessels/{mmsi}/track` if `?from=&to=` gets 400/422/404
      if (
        !resp.ok &&
        (resp.status === 400 || resp.status === 422 || resp.status === 404)
      ) {
        void resp.body?.cancel?.().catch?.(() => {});
        const elapsed = Math.max(0, now() - startedAt);
        const remaining = effectiveBudget - elapsed;
        if (remaining >= 250) {
          ({ resp, signal } = await attempt(baseTrackUrl, remaining));
          queryMode = 'bare_fallback';
        }
      }

      if (resp.status === 429 || resp.status === 503) {
        trackGuard?.tripCooldown?.(resp, now());
        onRateLimited?.(resp);
        void resp.body?.cancel?.().catch?.(() => {});
        return {
          samples: [],
          points: [],
          vesselName: '',
          destination: '',
          source: null,
          rateCapped: true,
          cached: false,
          status: resp.status,
        };
      }
      if (!resp.ok) {
        void resp.body?.cancel?.().catch?.(() => {});
        return {
          samples: [],
          points: [],
          vesselName: '',
          destination: '',
          source: null,
          rateCapped: false,
          cached: false,
          status: resp.status,
        };
      }

      const raw = await readResponseJsonCapped(
        resp,
        MAX_TRACK_RESPONSE_BYTES,
        signal,
      );
      const samples = normalizeOpenWatersTrackPayload(raw);
      const meta = extractOpenWatersTrackMetadata(raw);
      const sourceTag = apiKey
        ? 'openwaters_rest_keyed'
        : 'openwaters_rest_keyless';
      const points = samples.map((s) => ({
        t: Number.isFinite(s.t) ? s.t : Math.floor(now() / 1000),
        lat: Math.round(s.lat * 1e5) / 1e5,
        lon: Math.round(s.lon * 1e5) / 1e5,
        altMeters: 0,
        ...(s.speed !== undefined ? { speed: s.speed } : {}),
        ...(s.heading !== undefined ? { heading: s.heading } : {}),
        source: sourceTag,
      }));
      const packed = {
        samples,
        points,
        vesselName: meta.vesselName,
        destination: meta.destination,
        source: sourceTag,
        queryMode,
        rateCapped: false,
        cached: false,
        status: 200,
      };
      trackGuard?.setCached?.(mmsi, packed, now());
      return packed;
    } catch {
      return {
        samples: [],
        points: [],
        vesselName: '',
        destination: '',
        source: null,
        rateCapped: false,
        cached: false,
        status: 504,
      };
    }
  };

  if (typeof trackGuard?.coalesce === 'function') {
    const coalesced = trackGuard.coalesce(mmsi, runFetch);
    return coalesced.promise;
  }
  return runFetch();
}

/**
 * Clamp any `[minLat, minLon, maxLat, maxLon]` bounding box strictly to
 * `<= maxSpanDeg × maxSpanDeg` (default `<= 18° × 18°` tokened, `<= 9° × 9°`
 * anonymous) centered on the box's midpoint, clamping latitudes to `[-85, 85]`
 * and splitting cleanly across the antimeridian (`±180°`) when needed.
 */
export function clampOpenWatersBbox(
  minLat,
  minLon,
  maxLat,
  maxLon,
  maxSpanDeg = MAX_BBOX_SPAN_DEG,
) {
  const effectiveMaxSpan = Math.max(
    MIN_BBOX_SPAN_DEG,
    Math.min(MAX_BBOX_SPAN_DEG, Number(maxSpanDeg) || MAX_BBOX_SPAN_DEG),
  );
  const halfMax = effectiveMaxSpan / 2;
  const halfMin = MIN_BBOX_SPAN_DEG / 2;
  const sLat = Math.max(-85, Math.min(85, Math.min(minLat, maxLat)));
  const nLat = Math.max(-85, Math.min(85, Math.max(minLat, maxLat)));
  const centerLat = Math.max(-85, Math.min(85, (sLat + nLat) / 2));
  const latHalf = Math.max(
    halfMin,
    Math.min(halfMax, Math.abs(nLat - sLat) / 2),
  );
  const clampedMinLat = Number(Math.max(-85, centerLat - latHalf).toFixed(2));
  const clampedMaxLat = Number(
    Math.min(
      85,
      Math.min(centerLat + latHalf, clampedMinLat + effectiveMaxSpan),
    ).toFixed(2),
  );

  // Explicit antimeridian crossing (`minLon > maxLon`, e.g., Fiji/NZ 174..-176)
  if (minLon > maxLon && minLon <= 180 && maxLon >= -180) {
    const eastSpan = Math.max(0, 180 - minLon);
    const westSpan = Math.max(0, maxLon - -180);
    const totalSpan = eastSpan + westSpan;
    const lonHalf = Math.max(halfMin, Math.min(halfMax, totalSpan / 2));
    const centerUnwrapped = minLon + totalSpan / 2;
    const rawMinLon = centerUnwrapped - lonHalf;
    const rawMaxLon = Math.min(
      centerUnwrapped + lonHalf,
      rawMinLon + effectiveMaxSpan,
    );
    if (rawMaxLon > 180) {
      return [
        [
          clampedMinLat,
          Number(Math.max(-180, Math.min(180, rawMinLon)).toFixed(2)),
          clampedMaxLat,
          180,
        ],
        [
          clampedMinLat,
          -180,
          clampedMaxLat,
          Number(Math.max(-180, Math.min(180, rawMaxLon - 360)).toFixed(2)),
        ],
      ];
    }
    return [
      [
        clampedMinLat,
        Number(Math.max(-180, Math.min(180, rawMinLon)).toFixed(2)),
        clampedMaxLat,
        Number(Math.max(-180, Math.min(180, rawMaxLon)).toFixed(2)),
      ],
    ];
  }

  const centerLon = Math.max(-180, Math.min(180, (minLon + maxLon) / 2));
  const lonHalf = Math.max(
    halfMin,
    Math.min(halfMax, Math.abs(maxLon - minLon) / 2),
  );
  const rawMinLon = centerLon - lonHalf;
  const rawMaxLon = Math.min(centerLon + lonHalf, rawMinLon + effectiveMaxSpan);

  if (rawMinLon < -180) {
    return [
      [clampedMinLat, Number((rawMinLon + 360).toFixed(2)), clampedMaxLat, 180],
      [
        clampedMinLat,
        -180,
        clampedMaxLat,
        Number(Math.min(180, rawMaxLon).toFixed(2)),
      ],
    ];
  }
  if (rawMaxLon > 180) {
    return [
      [
        clampedMinLat,
        Number(Math.max(-180, rawMinLon).toFixed(2)),
        clampedMaxLat,
        180,
      ],
      [
        clampedMinLat,
        -180,
        clampedMaxLat,
        Number((rawMaxLon - 360).toFixed(2)),
      ],
    ];
  }
  return [
    [
      clampedMinLat,
      Number(rawMinLon.toFixed(2)),
      clampedMaxLat,
      Number(rawMaxLon.toFixed(2)),
    ],
  ];
}

/**
 * Auth-aware Open Waters upstream bounding-box clamp:
 *  - Tokened (`OPENWATERS_API_KEY`): `<= 18° × 18°` (`<= 400 sq deg`)
 *  - Anonymous (keyless): `<= 9° × 9°` (`<= 100 sq deg`)
 */
export function clampOpenWatersBboxForAuth(
  minLat,
  minLon,
  maxLat,
  maxLon,
  hasToken = false,
) {
  return clampOpenWatersBbox(
    minLat,
    minLon,
    maxLat,
    maxLon,
    hasToken ? MAX_BBOX_SPAN_DEG : OPENWATERS_ANON_MAX_BBOX_SPAN_DEG,
  );
}

function isPointInBboxes(lat, lon, bboxes) {
  for (const [minLat, minLon, maxLat, maxLon] of bboxes) {
    if (minLon <= maxLon) {
      if (lat >= minLat && lat <= maxLat && lon >= minLon && lon <= maxLon) {
        return true;
      }
    } else if (
      lat >= minLat &&
      lat <= maxLat &&
      (lon >= minLon || lon <= maxLon)
    ) {
      return true;
    }
  }
  return false;
}

const FULL_GLOBE_BBOXES = Object.freeze([[-85, -180, 85, 180]]);

const AUSTRALIA_COASTAL_CORRIDOR_IDS = Object.freeze([
  'sa_gulfs',
  'bass_strait',
  'sydney_brisbane',
  'fremantle_pilbara',
  'singapore_malacca',
]);

/**
 * Phase 3B.4.1 (3B) — Rank and select surrounding coastal shipping corridors
 * when `/api/vessels` is queried at wide continental zoom (`span > 16°`) or
 * centered over deep inland desert (e.g. `-25°, 134°` Central Australia).
 */
export function selectCoastalSnapCorridors(
  centerLat,
  centerLon,
  { limit = 3 } = {},
) {
  const lat = finiteNum(centerLat) ?? -34.9;
  const lon = finiteNum(centerLon) ?? 138.5;
  const isOceania = lat >= -46 && lat <= -6 && lon >= 106 && lon <= 162;
  const pool = isOceania
    ? OPENWATERS_MAJOR_CORRIDORS.filter((c) =>
        AUSTRALIA_COASTAL_CORRIDOR_IDS.includes(c.id),
      )
    : OPENWATERS_MAJOR_CORRIDORS;
  const ranked = [...pool].sort((a, b) => {
    const aLat = (a.bbox[0] + a.bbox[2]) * 0.5;
    const aLon = (a.bbox[1] + a.bbox[3]) * 0.5;
    const bLat = (b.bbox[0] + b.bbox[2]) * 0.5;
    const bLon = (b.bbox[1] + b.bbox[3]) * 0.5;
    const da = Math.hypot(aLat - lat, aLon - lon);
    const db = Math.hypot(bLat - lat, bLon - lon);
    return da - db;
  });
  return ranked.slice(0, Math.max(1, Math.min(5, limit)));
}

/**
 * Compute one or two rounded Open Waters `[minLat, minLon, maxLat, maxLon]`
 * (`south,west,north,east`) bounding boxes strictly clamped to `<= 18° × 18°`
 * from viewport query params (`bbox`, `lat`, `lon`, `radius_km`), PLUS the
 * uncapped `outgoingBboxes` & `isWideHemisphere` metadata used to decouple
 * full-hemisphere warm-store reads from the upstream query clamp.
 * Automatically snaps wide (`span > 16°`) or deep-inland continental centers
 * onto surrounding coastal shipping corridors (`SA Gulfs`, `Bass Strait`,
 * `Sydney–Brisbane`, `Fremantle`, `Singapore/Malacca`).
 */
export function resolveOpenWatersBboxes(searchParams) {
  const hemisphereFlag =
    searchParams?.get?.('hemisphere') === '1' ||
    searchParams?.get?.('global') === '1';
  const rawLat = finiteNum(searchParams?.get?.('lat'));
  const rawLon = finiteNum(searchParams?.get?.('lon'));
  const hasExplicitCenter =
    rawLat !== null &&
    rawLon !== null &&
    Math.abs(rawLat) <= 90 &&
    Math.abs(rawLon) <= 180;
  const rawBbox = searchParams?.get?.('bbox');
  if (typeof rawBbox === 'string' && rawBbox.trim()) {
    const parts = rawBbox.split(',').map((v) => finiteNum(v));
    if (parts.length === 4 && parts.every((v) => v !== null)) {
      let [a, b, c, d] = parts;
      // Auto-repair swapped `minLon,minLat,maxLon,maxLat` bbox order when |lat| > 90
      if (
        (Math.abs(a) > 90 || Math.abs(c) > 90) &&
        Math.abs(b) <= 90 &&
        Math.abs(d) <= 90
      ) {
        [a, b, c, d] = [b, a, d, c];
      }
      const minLat = Math.max(-85, Math.min(85, Math.min(a, c)));
      const maxLat = Math.max(-85, Math.min(85, Math.max(a, c)));
      // Preserve intentional antimeridian crossing (`b > 0 && d < 0`)
      const isAntimeridian = b > 0 && d < 0 && b <= 180 && d >= -180;
      const minLon = isAntimeridian
        ? b
        : Math.max(-180, Math.min(180, Math.min(b, d)));
      const maxLon = isAntimeridian
        ? d
        : Math.max(-180, Math.min(180, Math.max(b, d)));
      const latSpan = Math.abs(maxLat - minLat);
      const lonSpan = isAntimeridian
        ? 180 - minLon + (maxLon + 180)
        : Math.abs(maxLon - minLon);
      const cameraCenter = hasExplicitCenter
        ? { lat: rawLat, lon: rawLon }
        : {
            lat: (minLat + maxLat) / 2,
            lon: isAntimeridian ? minLon : (minLon + maxLon) / 2,
          };
      const isWideContinental =
        !isAntimeridian && (latSpan > 16 || lonSpan > 16);
      const inlandContinentalCenter =
        !isAntimeridian &&
        (latSpan > 10 || lonSpan > 10) &&
        isDeepInlandGhostAis(cameraCenter.lat, cameraCenter.lon);
      const coastalSnapped = inlandContinentalCenter || isWideContinental;
      const isWideHemisphere =
        hemisphereFlag || latSpan > 25 || lonSpan > 25 || coastalSnapped;
      const snappedCorridors = coastalSnapped
        ? selectCoastalSnapCorridors(cameraCenter.lat, cameraCenter.lon, {
            limit: 5,
          })
        : [];
      const bboxes = inlandContinentalCenter
        ? snappedCorridors.slice(0, 3).map((c) => [...c.bbox])
        : clampOpenWatersBbox(minLat, minLon, maxLat, maxLon);
      const outgoingBboxes =
        hemisphereFlag ||
        inlandContinentalCenter ||
        latSpan > 25 ||
        lonSpan > 25
          ? FULL_GLOBE_BBOXES
          : isAntimeridian
            ? [
                [minLat, minLon, maxLat, 180],
                [minLat, -180, maxLat, maxLon],
              ]
            : coastalSnapped
              ? [
                  [minLat, minLon, maxLat, maxLon],
                  ...snappedCorridors.map((c) => [...c.bbox]),
                ]
              : [[minLat, minLon, maxLat, maxLon]];
      return {
        bboxes,
        outgoingBboxes,
        isWideHemisphere,
        coastalSnapped,
        coastalCorridors: snappedCorridors.map((c) => c.id),
        cameraCenter,
        cacheKey: bboxes.map((box) => box.join(',')).join('|'),
        scope: isWideHemisphere ? 'full-hemisphere' : 'configured-region',
        clamped: true,
      };
    }
  }

  const lat = rawLat;
  const lon = rawLon;
  if (!hasExplicitCenter) {
    return {
      bboxes: OPENWATERS_DEFAULT_BBOXES,
      outgoingBboxes: FULL_GLOBE_BBOXES,
      isWideHemisphere: true,
      coastalSnapped: true,
      coastalCorridors: [...AUSTRALIA_COASTAL_CORRIDOR_IDS],
      cameraCenter: { lat: -34.9, lon: 138.5 },
      cacheKey: 'sa-coastal-18deg',
      scope: 'configured-region',
      clamped: true,
    };
  }

  const rawRadiusKm = finiteNum(searchParams?.get?.('radius_km'));
  // Viewing full continental Australia / Oceania from orbital altitude: anchor
  // the 18°×18° regional window over South Australian / southern Australian
  // coastal shipping lanes instead of inland desert.
  if (
    rawRadiusKm !== null &&
    rawRadiusKm >= 2_200 &&
    lat >= -33 &&
    lat <= -12 &&
    lon >= 118 &&
    lon <= 148
  ) {
    return {
      bboxes: OPENWATERS_DEFAULT_BBOXES,
      outgoingBboxes: FULL_GLOBE_BBOXES,
      isWideHemisphere: true,
      coastalSnapped: true,
      coastalCorridors: [...AUSTRALIA_COASTAL_CORRIDOR_IDS],
      cameraCenter: { lat, lon },
      cacheKey: 'sa-coastal-18deg',
      scope: 'configured-region',
      clamped: true,
    };
  }

  // Inland continental center at regional/medium zoom (`-25°, 134°` Central
  // Australia): automatically snap subscription coverage onto surrounding
  // coastal shipping corridors instead of empty inland desert.
  if (isDeepInlandGhostAis(lat, lon)) {
    const snappedCorridors = selectCoastalSnapCorridors(lat, lon, { limit: 5 });
    const snappedBboxes = snappedCorridors.slice(0, 3).map((c) => [...c.bbox]);
    return {
      bboxes: snappedBboxes,
      outgoingBboxes: FULL_GLOBE_BBOXES,
      isWideHemisphere: true,
      coastalSnapped: true,
      coastalCorridors: snappedCorridors.map((c) => c.id),
      cameraCenter: { lat, lon },
      cacheKey: `coastal-snap:${snappedCorridors
        .slice(0, 3)
        .map((c) => c.id)
        .join('+')}`,
      scope: 'full-hemisphere',
      clamped: true,
    };
  }

  const radiusKm = Math.max(50, Math.min(3_500, rawRadiusKm ?? 600));
  const halfMax = MAX_BBOX_SPAN_DEG / 2;
  const latHalf = Math.max(
    MIN_BBOX_SPAN_DEG / 2,
    Math.min(halfMax, radiusKm / 111.32),
  );
  const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const lonHalf = Math.max(
    MIN_BBOX_SPAN_DEG / 2,
    Math.min(halfMax, radiusKm / (111.32 * cosLat)),
  );

  // Quantize to 0.5° grid for high 20s cache reuse while strictly capping
  // half-spans at 9° so final width/height NEVER exceeds 18° × 18°.
  const qLat = Math.round(lat * 2) / 2;
  const qLon = Math.round(lon * 2) / 2;
  const qLatHalf = Math.min(
    halfMax,
    Math.max(0.5, Math.round(latHalf * 2) / 2),
  );
  const qLonHalf = Math.min(
    halfMax,
    Math.max(0.5, Math.round(lonHalf * 2) / 2),
  );

  const bboxes = clampOpenWatersBbox(
    qLat - qLatHalf,
    qLon - qLonHalf,
    qLat + qLatHalf,
    qLon + qLonHalf,
  );
  const isWideHemisphere =
    hemisphereFlag || (rawRadiusKm !== null && rawRadiusKm >= 2_000);
  const cacheKey = bboxes.map((b) => b.join(',')).join('|');
  return {
    bboxes,
    outgoingBboxes: isWideHemisphere ? FULL_GLOBE_BBOXES : bboxes,
    isWideHemisphere,
    coastalSnapped: false,
    coastalCorridors: [],
    cameraCenter: { lat, lon },
    cacheKey,
    scope: isWideHemisphere ? 'full-hemisphere' : 'configured-region',
    clamped:
      radiusKm / 111.32 > halfMax || radiusKm / (111.32 * cosLat) > halfMax,
  };
}

/**
 * Build the exact Open Waters `/v1/vessels` URL with repeatable clamped
 * `bbox=minLat,minLon,maxLat,maxLon` (`south,west,north,east`) params plus
 * `max_age=2h&max_age_moving=30m`.
 */
export function buildOpenWatersVesselsUrl(
  bboxes,
  {
    baseUrl = OPENWATERS_VESSELS_URL,
    maxAge = '2h',
    maxAgeMoving = '30m',
  } = {},
) {
  const url = new URL(baseUrl);
  for (const box of bboxes) {
    url.searchParams.append('bbox', box.join(','));
  }
  if (maxAge) {
    url.searchParams.set('max_age', maxAge);
  }
  if (maxAgeMoving) {
    url.searchParams.set('max_age_moving', maxAgeMoving);
  }
  return url.toString();
}

/**
 * Live WebSocket stream client for Open Waters AIS:
 *  - When `OPENWATERS_API_KEY` is configured: connects to
 *    `wss://ais.openwaters.io/v0/stream` (sending `{ APIKey, BoundingBoxes }`
 *    with strictly clamped `<= 18° × 18°` bounds + compliant `User-Agent`).
 *  - When keyless (no `OPENWATERS_API_KEY`): connects to
 *    `wss://ais.openwaters.io/v1/stream` (`snapshot: true`, `<= 9° × 9°` clamp)
 *    with mandatory Feb-2027 compliant `User-Agent`.
 */
export function createOpenWatersStreamClient({
  env = () => process.env,
  webSocketImpl = globalThis.WebSocket,
  bboxes = OPENWATERS_DEFAULT_BBOXES,
  onVessel = () => {},
  onStaticPatch = () => {},
  now = () => Date.now(),
} = {}) {
  let socket = null;
  let closed = false;
  let activeUseV0 = false;
  let activeToken = '';
  const initialHasToken = Boolean(sanitizeEnvSecret(env()?.OPENWATERS_API_KEY));
  let currentBboxes = bboxes.flatMap(([s, w, n, e]) =>
    clampOpenWatersBboxForAuth(s, w, n, e, initialHasToken),
  );

  const sendSubscribe = () => {
    if (!socket || socket.readyState !== 1) return;
    const payload = activeUseV0
      ? {
          APIKey: activeToken,
          BoundingBoxes: currentBboxes.map(
            ([minLat, minLon, maxLat, maxLon]) => [
              [minLat, minLon],
              [maxLat, maxLon],
            ],
          ),
        }
      : {
          type: 'subscribe',
          bbox: currentBboxes,
          snapshot: true,
        };
    try {
      socket.send(JSON.stringify(payload));
    } catch {
      /* ignore send errors on closing sockets */
    }
  };

  const start = () => {
    if (closed || socket || typeof webSocketImpl !== 'function') return socket;
    const currentEnv = env() || {};
    const token = sanitizeEnvSecret(currentEnv.OPENWATERS_API_KEY);
    const modeOverride = String(currentEnv.OLIV_OPENWATERS_WS_MODE || '')
      .trim()
      .toLowerCase();
    activeToken = token;
    activeUseV0 = Boolean(token) && modeOverride !== 'v1';
    currentBboxes = currentBboxes.flatMap(([s, w, n, e]) =>
      clampOpenWatersBboxForAuth(s, w, n, e, Boolean(token)),
    );
    const wsUrl = activeUseV0
      ? OPENWATERS_WS_TOKEN_URL
      : OPENWATERS_WS_KEYLESS_URL;

    try {
      const wsOptions = token
        ? {
            headers: {
              Authorization: `Bearer ${token}`,
              'User-Agent': OPENWATERS_USER_AGENT,
            },
          }
        : { headers: { 'User-Agent': OPENWATERS_USER_AGENT } };
      socket = new webSocketImpl(wsUrl, wsOptions);
    } catch {
      try {
        socket = new webSocketImpl(wsUrl);
      } catch {
        socket = null;
        return null;
      }
    }

    const handleMessage = (event) => {
      try {
        const raw =
          typeof event?.data === 'string'
            ? event.data
            : Buffer.isBuffer(event?.data)
              ? event.data.toString('utf8')
              : String(event?.data ?? '');
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (parsed?.type === 'welcome' && !activeUseV0) {
          sendSubscribe();
          return;
        }
        const row = normalizeOpenWatersStreamEvent(parsed, now());
        if (row) {
          onVessel(row);
          return;
        }
        const patch = extractStaticVesselPatch(parsed);
        if (patch) onStaticPatch(patch);
      } catch {
        /* ignore malformed stream frames */
      }
    };

    const handleClose = () => {
      socket = null;
    };

    if (typeof socket.addEventListener === 'function') {
      socket.addEventListener('open', () => {
        if (activeUseV0) sendSubscribe();
      });
      socket.addEventListener('message', handleMessage);
      socket.addEventListener('close', handleClose);
      socket.addEventListener('error', handleClose);
    } else if (typeof socket.on === 'function') {
      socket.on('open', () => {
        if (activeUseV0) sendSubscribe();
      });
      socket.on('message', (data) => handleMessage({ data }));
      socket.on('close', handleClose);
      socket.on('error', handleClose);
    }

    return socket;
  };

  const updateBboxes = (nextBboxes) => {
    if (!Array.isArray(nextBboxes) || nextBboxes.length === 0) return;
    const clamped = nextBboxes.flatMap(([s, w, n, e]) =>
      clampOpenWatersBbox(s, w, n, e),
    );
    const prevKey = currentBboxes.map((b) => b.join(',')).join('|');
    const nextKey = clamped.map((b) => b.join(',')).join('|');
    if (prevKey === nextKey && socket) return;
    currentBboxes = clamped;
    if (socket && socket.readyState === 1) {
      sendSubscribe();
    } else if (!closed && !socket) {
      start();
    }
  };

  const stop = () => {
    closed = true;
    try {
      socket?.close?.();
    } catch {
      /* ignore close errors */
    }
    socket = null;
  };

  return { start, stop, updateBboxes };
}

function parseRetryAfterMs(response, fallbackMs) {
  const header = response?.headers?.get?.('retry-after');
  if (!header) return fallbackMs;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(300_000, Math.ceil(seconds * 1000));
  }
  const dateMs = Date.parse(header);
  if (!Number.isNaN(dateMs)) {
    return Math.max(1000, Math.min(300_000, dateMs - Date.now()));
  }
  return fallbackMs;
}

/**
 * Create the `/api/vessels` (and `/api/vessels/track`) Open Waters AIS
 * middleware:
 *  - Seeds immediately in `< 1s` on toggle/pan via `GET /v1/vessels` with
 *    strictly clamped `<= 18° × 18°` bounds, compliant `User-Agent`, optional
 *    `Authorization: Bearer ${OPENWATERS_API_KEY}`, and 20s Upstash + memory cache.
 *  - Streams live updates from `wss://ais.openwaters.io/v0/stream` (when keyed)
 *    or `/v1/stream` (when keyless) and merges live vessels into snapshot replies.
 */
export function createOpenWatersVesselsMiddleware({
  env = () => process.env,
  fetchImpl = null,
  webSocketImpl = null,
  enableStream = false,
  now = () => Date.now(),
  cacheMs = DEFAULT_CACHE_MS,
  minIntervalMs = DEFAULT_MIN_INTERVAL_MS,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  syncFetchTimeoutMs = OPENWATERS_SYNC_FETCH_TIMEOUT_MS,
  trackTimeoutMs = OPENWATERS_TRACK_TIMEOUT_MS,
  responseDeadlineMs = OPENWATERS_RESPONSE_DEADLINE_MS,
  hardRequestDeadlineMs = OPENWATERS_HARD_REQUEST_DEADLINE_MS,
  enableChokepointPrewarm = null,
  prewarmSpacingMs = 1_650,
  cooldownMs = DEFAULT_COOLDOWN_MS,
  maxReqPerMin = OPENWATERS_MAX_REQ_PER_MIN,
  warmStoreMax = OPENWATERS_WARM_STORE_MAX,
  upstashCache = null,
  upstashTrackStore = null,
  onVesselRows = null,
  openWatersTrackGuard = null,
  trackGuard = null,
  trackRecorder = null,
  sleep = (ms) =>
    new Promise((resolve) => {
      const t = setTimeout(resolve, ms);
      t.unref?.();
    }),
} = {}) {
  const hasCustomFetch = typeof fetchImpl === 'function';
  const activeFetchImpl = hasCustomFetch
    ? fetchImpl
    : (...args) => globalThis.fetch(...args);
  const effectiveSyncFetchTimeoutMs = Math.max(
    250,
    Math.min(
      Number(timeoutMs) || DEFAULT_TIMEOUT_MS,
      Number(syncFetchTimeoutMs) || OPENWATERS_SYNC_FETCH_TIMEOUT_MS,
    ),
  );
  const shouldPrewarmChokepoints =
    enableChokepointPrewarm !== null
      ? Boolean(enableChokepointPrewarm)
      : !hasCustomFetch;
  const snapshotCache = new Map();
  const inFlight = new Map();
  const trackStore = new Map();
  const vesselMetaStore = new Map();
  const streamVessels = new Map();
  // Stage 3.0.8 Always-Warm Rolling Vessel Store (`<= 20,000` vessels):
  // stationary/anchored up to `2h`, moving (`> 2.2 kt`) active for `30m`
  // with `seen` age tagging on every returned row.
  const warmVesselStore = new Map();
  const sectorLastFetchedAt = new Map();
  const requestTimestamps = [];
  const redis =
    upstashCache || createUpstashCache({ env, fetchImpl: activeFetchImpl });
  const trackRedis =
    upstashTrackStore ||
    createUpstashTrackStore({ env, fetchImpl: activeFetchImpl });
  const effectiveTrackGuard =
    openWatersTrackGuard || trackGuard || createOpenWatersTrackGuard({ now });

  let lastUpstreamAt = -Infinity;
  let paceChain = Promise.resolve();
  let cooldownUntil = 0;
  let streamClient = null;
  let streamIdleTimer = null;
  let lastWarmHydratedAt = 0;
  let lastWarmSnapshotWriteAt = -Infinity;
  let warmSnapshotLoadedFromRedis = false;
  let corridorCursor = 0;
  let chokepointPrewarmStarted = false;
  const chokepointPrewarmTimers = [];

  function tryConsumeRateToken(tsMs = now()) {
    const windowCutoff = tsMs - 60_000;
    while (
      requestTimestamps.length > 0 &&
      requestTimestamps[0] <= windowCutoff
    ) {
      requestTimestamps.shift();
    }
    if (requestTimestamps.length >= maxReqPerMin) {
      return false;
    }
    requestTimestamps.push(tsMs);
    return true;
  }

  function applyStaticVesselPatch(patch) {
    if (!patch?.mmsi) return false;
    const key = String(patch.mmsi);
    const existing = warmVesselStore.get(key);
    if (!existing?.row) return false;
    const merged = mergeVesselParticulars(existing.row, patch);
    warmVesselStore.set(key, {
      ...existing,
      row: merged,
    });
    const streamEntry = streamVessels.get(key);
    if (streamEntry?.row) {
      streamVessels.set(key, {
        ...streamEntry,
        row: mergeVesselParticulars(streamEntry.row, patch),
      });
    }
    return true;
  }

  function hydrateWarmStore(
    rows,
    ingestedAtMs = now(),
    { persist = true } = {},
  ) {
    if (!Array.isArray(rows) || rows.length === 0) return 0;
    let updated = 0;
    for (let i = 0; i < rows.length; i += 1) {
      const raw = rows[i];
      if (
        !raw ||
        !raw.mmsi ||
        !Number.isFinite(raw.lat) ||
        !Number.isFinite(raw.lon)
      ) {
        continue;
      }
      if (isDeepInlandGhostAis(raw.lat, raw.lon)) {
        recordQuarantinedOverlandAisEvent(raw, ingestedAtMs);
        warmVesselStore.delete(String(raw.mmsi));
        continue;
      }
      const cleanName = sanitizeAisVesselName(raw.name || '');
      const cleanDest = sanitizeAisVesselName(raw.destination || '');
      const specMmsi = classifySpecialMmsi(raw.mmsi);
      const kinematic = evaluateAisKinematicSanity(raw);
      if (kinematic.sanitizeSpeed) {
        recordQuarantinedOverlandAisEvent(
          { ...raw, raw_speed_kt: kinematic.rawSpeedKt },
          ingestedAtMs,
          {
            circleSpoof: true,
            tag: 'AIS_GNSS_CIRCLE_SPOOF',
            reason: 'AIS_GNSS_CIRCLE_SPOOF',
            detail: kinematic.detail,
            quarantined: false,
          },
        );
      }
      const needsPatch =
        kinematic.sanitizeSpeed ||
        (cleanName && cleanName !== raw.name) ||
        cleanDest !== (raw.destination || '') ||
        (specMmsi && raw.mmsi_class !== specMmsi.code);
      let cleanRow = needsPatch
        ? {
            ...raw,
            ...(cleanName ? { name: cleanName } : {}),
            destination: cleanDest,
            ...(kinematic.sanitizeSpeed
              ? {
                  speed: null,
                  sog: null,
                  kinematic_spoof: true,
                  spoof_reason: kinematic.reason,
                  spoof_detail: kinematic.detail,
                  raw_speed_kt: Math.round(kinematic.rawSpeedKt * 10) / 10,
                }
              : {}),
            ...(specMmsi
              ? {
                  type:
                    !raw.type ||
                    String(raw.type).toUpperCase() === 'OTHER' ||
                    specMmsi.code === 'ATON' ||
                    specMmsi.code === 'COAST_STATION'
                      ? specMmsi.type
                      : raw.type,
                  mmsi_class: specMmsi.code,
                  status_badge: specMmsi.statusBadge,
                  stationary: specMmsi.stationary,
                  suppress_wake: specMmsi.suppressWake,
                  ...(specMmsi.isAton ? { is_aton: true } : {}),
                }
              : {}),
          }
        : raw;
      const key = String(cleanRow.mmsi);
      const existing = warmVesselStore.get(key);
      if (existing?.row) {
        const incomingEpoch = finiteNum(cleanRow.last_position_epoch) ?? 0;
        const existingEpoch = finiteNum(existing.row.last_position_epoch) ?? 0;
        // Monotonic `position_at` guard: NEVER let an older REST/snapshot frame
        // overwrite fresher live WebSocket coordinates — merge static fields only.
        if (
          existingEpoch > 0 &&
          incomingEpoch > 0 &&
          incomingEpoch < existingEpoch
        ) {
          const patched = mergeVesselParticulars(existing.row, cleanRow);
          warmVesselStore.set(key, {
            row: patched,
            ingestedAtMs: existing.ingestedAtMs,
          });
          updated += 1;
          continue;
        }
        cleanRow = mergeVesselParticulars(cleanRow, existing.row);
      }
      warmVesselStore.delete(key);
      warmVesselStore.set(key, {
        row: cleanRow,
        ingestedAtMs,
      });
      updated += 1;
    }
    while (warmVesselStore.size > warmStoreMax) {
      warmVesselStore.delete(warmVesselStore.keys().next().value);
    }
    if (updated > 0) {
      lastWarmHydratedAt = Math.max(lastWarmHydratedAt, ingestedAtMs);
      if (
        persist &&
        trackRedis.isEnabled() &&
        ingestedAtMs - lastWarmSnapshotWriteAt >=
          OPENWATERS_WARM_SNAPSHOT_THROTTLE_MS
      ) {
        lastWarmSnapshotWriteAt = ingestedAtMs;
        const compactRows = [];
        for (const entry of warmVesselStore.values()) {
          if (compactRows.length >= OPENWATERS_FULL_HEMISPHERE_MAX_ROWS) break;
          compactRows.push(entry.row);
        }
        void trackRedis
          .setWarmVesselSnapshot(
            {
              savedAtMs: ingestedAtMs,
              rows: compactRows,
            },
            OPENWATERS_WARM_SNAPSHOT_TTL_SEC,
            OLIV_VESSELS_WARM_SNAPSHOT_KEY,
          )
          .catch(() => {});
      }
    }
    return updated;
  }

  function scoreVesselPriority(row, cameraCenter) {
    const movingScore =
      Number.isFinite(row.speed) && row.speed > OPENWATERS_MOVING_SPEED_GUARD_KT
        ? 40 + Math.min(30, row.speed * 1.2)
        : 0;
    const tonnageScore =
      Number.isFinite(row.length) && row.length > 0
        ? Math.min(30, row.length / 10)
        : 0;
    let proximityScore = 0;
    if (
      cameraCenter &&
      Number.isFinite(cameraCenter.lat) &&
      Number.isFinite(cameraCenter.lon)
    ) {
      const dDeg = Math.hypot(
        row.lat - cameraCenter.lat,
        row.lon - cameraCenter.lon,
      );
      proximityScore = Math.max(0, 35 - dDeg * 0.4);
    }
    return movingScore + tonnageScore + proximityScore;
  }

  function queryWarmStore(
    bboxes,
    maxRows,
    tsMs = now(),
    { cameraCenter = null, prioritize = false } = {},
  ) {
    const out = [];
    const nowSec = Math.floor(tsMs / 1000);
    let newestPositionAt = null;
    for (const [mmsi, entry] of warmVesselStore.entries()) {
      const storeAgeMs = Math.max(0, tsMs - entry.ingestedAtMs);
      if (storeAgeMs > OPENWATERS_STATIONARY_TTL_MS) {
        warmVesselStore.delete(mmsi);
        continue;
      }
      const { row } = entry;
      if (isDeepInlandGhostAis(row.lat, row.lon)) {
        recordQuarantinedOverlandAisEvent(row, tsMs);
        warmVesselStore.delete(mmsi);
        continue;
      }
      const isMoving =
        Number.isFinite(row.speed) &&
        row.speed > OPENWATERS_MOVING_SPEED_GUARD_KT;
      const isClassB = row.ais_class === 'B';
      // Moving Class-B hulls live 35m; moving Class-A hulls live 20m (up to 30m default);
      // stationary/anchored hulls stay cached up to 2h.
      const movingTtlMs = isClassB
        ? OPENWATERS_CLASS_B_TTL_MS
        : Math.max(OPENWATERS_CLASS_A_TTL_MS, OPENWATERS_MOVING_TTL_MS);
      if (isMoving && storeAgeMs > movingTtlMs) {
        continue;
      }
      if (!isPointInBboxes(row.lat, row.lon, bboxes)) continue;
      const obsEpoch =
        row.last_position_epoch || Math.floor(entry.ingestedAtMs / 1000);
      const seenSec = Math.max(0, nowSec - obsEpoch);
      const taggedRow = row.seen === seenSec ? row : { ...row, seen: seenSec };
      out.push(taggedRow);
      const obsMs = obsEpoch * 1000;
      if (newestPositionAt === null || obsMs > newestPositionAt) {
        newestPositionAt = obsMs;
      }
    }
    if (prioritize && out.length > maxRows) {
      out.sort((a, b) => {
        const diff =
          scoreVesselPriority(b, cameraCenter) -
          scoreVesselPriority(a, cameraCenter);
        if (Math.abs(diff) > 0.5) return diff;
        return (b.last_position_epoch || 0) - (a.last_position_epoch || 0);
      });
    } else {
      out.sort(
        (a, b) => (b.last_position_epoch || 0) - (a.last_position_epoch || 0),
      );
    }
    return {
      rows: out.slice(0, Math.max(1, Math.min(maxRows, 25_000))),
      newestPositionAt,
    };
  }

  function recordTrackSamples(rows) {
    if (
      typeof onVesselRows === 'function' &&
      Array.isArray(rows) &&
      rows.length > 0
    ) {
      try {
        onVesselRows(rows);
      } catch {
        /* non-fatal vessel ring recorder hook */
      }
    }
    const cutoffSec = Math.floor(now() / 1000) - TRACK_RETENTION_SEC;
    for (const row of rows) {
      if (!row?.mmsi || !Number.isFinite(row.lat) || !Number.isFinite(row.lon))
        continue;
      if (isDeepInlandGhostAis(row.lat, row.lon)) {
        recordQuarantinedOverlandAisEvent(row, now());
        continue;
      }
      const t = row.last_position_epoch || Math.floor(now() / 1000);
      vesselMetaStore.delete(row.mmsi);
      vesselMetaStore.set(row.mmsi, {
        mmsi: row.mmsi,
        name: sanitizeAisVesselName(row.name || ''),
        type: row.type || '',
        destination: sanitizeAisVesselName(row.destination || ''),
        navStatus: row.nav_status ?? null,
        msgType: row.msg_type ?? null,
        virtual: row.virtual === true,
        speed: Number.isFinite(row.speed) ? row.speed : null,
        lastPositionEpoch: t,
      });
      let list = trackStore.get(row.mmsi);
      if (!list) {
        list = [];
        trackStore.set(row.mmsi, list);
      }
      const last = list[list.length - 1];
      if (
        !last ||
        last.t !== t ||
        last.lat !== row.lat ||
        last.lon !== row.lon
      ) {
        list.push({
          lat: row.lat,
          lon: row.lon,
          t,
          ...(Number.isFinite(row.speed) ? { speed: row.speed } : {}),
        });
      }
      while (
        list.length > MAX_TRACK_SAMPLES ||
        (list[0] && list[0].t < cutoffSec)
      ) {
        list.shift();
      }
    }
    while (trackStore.size > MAX_TRACK_VESSELS) {
      trackStore.delete(trackStore.keys().next().value);
    }
    while (vesselMetaStore.size > MAX_TRACK_VESSELS) {
      vesselMetaStore.delete(vesselMetaStore.keys().next().value);
    }
  }

  function recordStreamVessel(row) {
    if (!row?.mmsi) return;
    const tsMs = now();
    if (isDeepInlandGhostAis(row.lat, row.lon)) {
      recordQuarantinedOverlandAisEvent(row, tsMs);
      streamVessels.delete(row.mmsi);
      warmVesselStore.delete(String(row.mmsi));
      return;
    }
    const existingStream = streamVessels.get(row.mmsi);
    let storedRow = row;
    if (existingStream?.row) {
      const incomingEpoch = finiteNum(row.last_position_epoch) ?? 0;
      const existingEpoch =
        finiteNum(existingStream.row.last_position_epoch) ?? 0;
      if (
        existingEpoch > 0 &&
        incomingEpoch > 0 &&
        incomingEpoch < existingEpoch
      ) {
        storedRow = mergeVesselParticulars(existingStream.row, row);
      } else {
        storedRow = mergeVesselParticulars(row, existingStream.row);
      }
    }
    streamVessels.delete(row.mmsi);
    streamVessels.set(row.mmsi, { row: storedRow, receivedAt: tsMs });
    while (streamVessels.size > MAX_STREAM_VESSELS) {
      streamVessels.delete(streamVessels.keys().next().value);
    }
    hydrateWarmStore([storedRow], tsMs);
    recordTrackSamples([storedRow]);
  }

  function shouldRunLiveStream() {
    // Stage 3.0.5 zero-contention guard: NEVER open unsolicited competing
    // WebSocket connections to `wss://ais.openwaters.io` in Cloud Run or dev.
    // Only allow when an isolated unit test explicitly injects a mock socket
    // alongside `enableStream: true`.
    return enableStream === true && typeof webSocketImpl === 'function';
  }

  function ensureStreamForBboxes(bboxes) {
    if (!shouldRunLiveStream()) return;
    const ctor = webSocketImpl;
    if (typeof ctor !== 'function') return;

    if (!streamClient) {
      streamClient = createOpenWatersStreamClient({
        env,
        webSocketImpl: ctor,
        bboxes,
        onVessel: recordStreamVessel,
        onStaticPatch: applyStaticVesselPatch,
        now,
      });
      streamClient.start();
    } else {
      streamClient.updateBboxes(bboxes);
    }

    if (streamIdleTimer) clearTimeout(streamIdleTimer);
    streamIdleTimer = setTimeout(() => {
      streamClient?.stop?.();
      streamClient = null;
      streamIdleTimer = null;
    }, STREAM_IDLE_CLOSE_MS);
    streamIdleTimer.unref?.();
  }

  function mergeWithStreamVessels(baseRows, bboxes, maxRows) {
    if (streamVessels.size === 0) {
      return { rows: baseRows.slice(0, maxRows), mergedStreamCount: 0 };
    }
    const cutoffMs = now() - STREAM_VESSEL_TTL_MS;
    const byKey = new Map();
    for (const row of baseRows) {
      if (row?.mmsi) byKey.set(row.mmsi, row);
    }
    let mergedStreamCount = 0;
    for (const [mmsi, entry] of streamVessels.entries()) {
      if (entry.receivedAt < cutoffMs) {
        streamVessels.delete(mmsi);
        continue;
      }
      const { row } = entry;
      if (!isPointInBboxes(row.lat, row.lon, bboxes)) continue;
      const prev = byKey.get(mmsi);
      if (
        !prev ||
        (row.last_position_epoch || 0) >= (prev.last_position_epoch || 0)
      ) {
        byKey.set(mmsi, prev ? mergeVesselParticulars(row, prev) : row);
        mergedStreamCount += 1;
      } else {
        byKey.set(mmsi, mergeVesselParticulars(prev, row));
      }
    }
    if (mergedStreamCount === 0) {
      return { rows: baseRows.slice(0, maxRows), mergedStreamCount: 0 };
    }
    const mergedRows = [...byKey.values()]
      .sort(
        (a, b) => (b.last_position_epoch || 0) - (a.last_position_epoch || 0),
      )
      .slice(0, Math.max(1, Math.min(maxRows, 25_000)));
    return { rows: mergedRows, mergedStreamCount };
  }

  function buildAuthHeaders(currentEnv) {
    const token = sanitizeEnvSecret(currentEnv?.OPENWATERS_API_KEY);
    return {
      headers: {
        Accept: 'application/geo+json, application/json',
        'User-Agent': OPENWATERS_USER_AGENT,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      authMode: token ? 'token' : 'keyless',
    };
  }

  async function paceUpstream() {
    let release;
    const prev = paceChain;
    paceChain = new Promise((resolve) => {
      release = resolve;
    });
    await prev;
    try {
      const elapsed = now() - lastUpstreamAt;
      if (elapsed < minIntervalMs) {
        await sleep(minIntervalMs - elapsed);
      }
      lastUpstreamAt = now();
    } finally {
      release();
    }
  }

  function buildPayload(
    rows,
    newestPositionAt,
    { scope = 'configured-region' } = {},
  ) {
    const ts = now();
    // Stage 3.0.8 / Phase 3B.2 / Phase 3B.4: Exact stock vesselSnapshot envelope
    // with `rawRowCount`, `complete: true`, `freshness: 'current'`,
    // `emptyViewportAuthoritative`, and `typeCounts` bucket parity.
    const cleanRows = Array.isArray(rows)
      ? rows.map((r) =>
          r && typeof r === 'object'
            ? {
                ...r,
                ...(r.name
                  ? { name: sanitizeAisVesselName(r.name) || r.name }
                  : {}),
                ...(r.destination
                  ? { destination: sanitizeAisVesselName(r.destination) }
                  : {}),
              }
            : r,
        )
      : [];
    return {
      rows: cleanRows,
      rawRowCount: cleanRows.length,
      typeCounts: countVesselTypeBuckets(cleanRows),
      complete: true,
      freshness: 'current',
      emptyViewportAuthoritative: cleanRows.length === 0,
      aisstreamShutdownGuard: isAisStreamShutdown(ts),
      source: OPENWATERS_SOURCE_LABEL,
      attribution: OPENWATERS_ATTRIBUTION,
      countScope: scope,
      windowDeg: MAX_BBOX_SPAN_DEG,
      status: 'live',
      error: null,
      partial: false,
      degraded: false,
      refreshing: false,
      newestPositionAt: newestPositionAt ?? ts,
      lastMessageAt: ts,
    };
  }

  async function buildWarmFallbackEntry(
    outgoingBboxes,
    maxRows,
    currentEnv,
    mem,
    cacheStatus,
    { isWideHemisphere = false, cameraCenter = null } = {},
  ) {
    const ts = now();
    const effectiveLimit = isWideHemisphere
      ? Math.min(maxRows, OPENWATERS_FULL_HEMISPHERE_MAX_ROWS)
      : maxRows;
    const warm = queryWarmStore(outgoingBboxes, effectiveLimit, ts, {
      cameraCenter,
      prioritize: isWideHemisphere,
    });
    const rows =
      warm.rows.length > 0
        ? warm.rows
        : Array.isArray(mem?.rows)
          ? mem.rows
              .filter((r) => isPointInBboxes(r.lat, r.lon, outgoingBboxes))
              .slice(0, effectiveLimit)
          : [];
    const newestPositionAt =
      warm.newestPositionAt ?? mem?.newestPositionAt ?? ts;
    const payload = buildPayload(rows, newestPositionAt, {
      scope: isWideHemisphere ? 'full-hemisphere' : 'configured-region',
    });
    const body = JSON.stringify(payload);
    const storeAgeMs =
      lastWarmHydratedAt > 0
        ? Math.max(0, ts - lastWarmHydratedAt)
        : mem?.cachedAt
          ? Math.max(0, ts - mem.cachedAt)
          : 0;
    const entry = {
      rows,
      newestPositionAt,
      body,
      gzip: await gzipBody(body),
      cachedAt: mem?.cachedAt || ts,
      authMode: buildAuthHeaders(currentEnv).authMode,
      cacheStatus,
      staleAgeMs: storeAgeMs,
    };
    return finalizeWithStream(entry, outgoingBboxes, effectiveLimit, {
      isWideHemisphere,
      cameraCenter,
    });
  }

  async function finalizeWithStream(
    entry,
    outgoingBboxes,
    maxRows,
    { isWideHemisphere = false, cameraCenter = null } = {},
  ) {
    const effectiveLimit = isWideHemisphere
      ? Math.min(maxRows, OPENWATERS_FULL_HEMISPHERE_MAX_ROWS)
      : maxRows;
    let baseRows = Array.isArray(entry.rows) ? entry.rows : [];
    let expandedWithWarm = false;
    if (isWideHemisphere && warmVesselStore.size > baseRows.length) {
      const warm = queryWarmStore(outgoingBboxes, effectiveLimit, now(), {
        cameraCenter,
        prioritize: true,
      });
      if (warm.rows.length > baseRows.length) {
        const byMmsi = new Map();
        for (const r of warm.rows) {
          if (r?.mmsi) byMmsi.set(r.mmsi, r);
        }
        for (const r of baseRows) {
          if (!r?.mmsi) continue;
          const prev = byMmsi.get(r.mmsi);
          if (
            !prev ||
            (r.last_position_epoch || 0) >= (prev.last_position_epoch || 0)
          ) {
            byMmsi.set(r.mmsi, prev ? mergeVesselParticulars(r, prev) : r);
          } else {
            byMmsi.set(r.mmsi, mergeVesselParticulars(prev, r));
          }
        }
        baseRows = [...byMmsi.values()]
          .sort((a, b) => {
            const diff =
              scoreVesselPriority(b, cameraCenter) -
              scoreVesselPriority(a, cameraCenter);
            if (Math.abs(diff) > 0.5) return diff;
            return (b.last_position_epoch || 0) - (a.last_position_epoch || 0);
          })
          .slice(0, effectiveLimit);
        expandedWithWarm = true;
      }
    }
    const { rows, mergedStreamCount } = mergeWithStreamVessels(
      baseRows,
      outgoingBboxes,
      effectiveLimit,
    );
    if (mergedStreamCount === 0 && !expandedWithWarm) return entry;
    let newest = entry.newestPositionAt ?? null;
    for (const r of rows) {
      if (r.last_position_epoch) {
        const ms = r.last_position_epoch * 1000;
        if (newest === null || ms > newest) newest = ms;
      }
    }
    const body = JSON.stringify(
      buildPayload(rows, newest, {
        scope: isWideHemisphere ? 'full-hemisphere' : 'configured-region',
      }),
    );
    return {
      ...entry,
      rows,
      newestPositionAt: newest,
      body,
      gzip: await gzipBody(body),
    };
  }

  /**
   * Rotate 1–2 of the 8 major shipping corridors (`45s` per-sector cooldown,
   * auth-aware `<= 18°` / `<= 9°` clamp) into `warmVesselStore` without
   * opening background timers. Called lazily on `/api/oliv/cron/heartbeat` or
   * wide hemisphere sweeps.
   */
  async function rotateCorridors({
    count = 2,
    currentEnv = env() || {},
    nowMs = now(),
  } = {}) {
    const hydrated = [];
    const safeCount = Math.max(1, Math.min(3, Math.floor(Number(count) || 1)));
    if (nowMs < cooldownUntil) {
      return { ok: true, skipped: 'cooldown', hydrated };
    }
    const { headers, authMode } = buildAuthHeaders(currentEnv);
    const hasToken = authMode === 'token';
    for (
      let i = 0;
      i < OPENWATERS_MAJOR_CORRIDORS.length && hydrated.length < safeCount;
      i += 1
    ) {
      const corridor =
        OPENWATERS_MAJOR_CORRIDORS[
          corridorCursor % OPENWATERS_MAJOR_CORRIDORS.length
        ];
      corridorCursor = (corridorCursor + 1) % OPENWATERS_MAJOR_CORRIDORS.length;
      const lastFetched = sectorLastFetchedAt.get(corridor.id) || 0;
      if (nowMs - lastFetched < OPENWATERS_CORRIDOR_COOLDOWN_MS) {
        continue;
      }
      if (!tryConsumeRateToken(now())) break;
      sectorLastFetchedAt.set(corridor.id, now());
      const [s, w, n, e] = corridor.bbox;
      const clampedBoxes = clampOpenWatersBboxForAuth(s, w, n, e, hasToken);
      const url = buildOpenWatersVesselsUrl(clampedBoxes);
      try {
        await paceUpstream();
        const signal = AbortSignal.timeout(Math.min(timeoutMs, 3_500));
        const upstream = await activeFetchImpl(url, { headers, signal });
        if (!upstream.ok) {
          if (upstream.status === 429 || upstream.status >= 500) {
            cooldownUntil = now() + parseRetryAfterMs(upstream, cooldownMs);
            void upstream.body?.cancel?.().catch?.(() => {});
            break;
          }
          void upstream.body?.cancel?.().catch?.(() => {});
          continue;
        }
        const raw = await readResponseJsonCapped(
          upstream,
          MAX_RESPONSE_BYTES,
          signal,
        );
        const tsMs = now();
        const normalized = normalizeOpenWatersPayload(raw, {
          maxRows: 1_500,
          nowMs: tsMs,
        });
        const added = hydrateWarmStore(normalized.rows, tsMs);
        recordTrackSamples(normalized.rows);
        hydrated.push({
          corridorId: corridor.id,
          name: corridor.name,
          rows: added,
        });
      } catch {
        /* non-fatal corridor rotation failure */
      }
    }
    return {
      ok: true,
      warmStoreSize: warmVesselStore.size,
      hydrated,
    };
  }

  async function fetchSnapshotForArea(
    bboxes,
    cacheKey,
    maxRows,
    currentEnv,
    {
      outgoingBboxes = bboxes,
      isWideHemisphere = false,
      cameraCenter = null,
    } = {},
  ) {
    ensureStreamForBboxes(bboxes, currentEnv);

    // 1. Immediate RAM hit (< 30 ms) when viewport was refreshed within 20s
    const mem = snapshotCache.get(cacheKey);
    if (mem && now() - mem.cachedAt < cacheMs) {
      return finalizeWithStream(
        { ...mem, cacheStatus: 'HIT', staleAgeMs: 0 },
        outgoingBboxes,
        maxRows,
        { isWideHemisphere, cameraCenter },
      );
    }

    // 2. Cold-start Upstash check (per-bbox `vessels:${cacheKey}` + global `oliv:vessels:warm_snapshot`)
    if (!mem && redis.isEnabled()) {
      const remote = await redis.getJson(`vessels:${cacheKey}`);
      if (remote && Array.isArray(remote.rows)) {
        const cleanRows = remote.rows
          .map((r) =>
            r && typeof r === 'object'
              ? {
                  ...r,
                  ...(r.name
                    ? { name: sanitizeAisVesselName(r.name) || r.name }
                    : {}),
                  ...(r.destination
                    ? { destination: sanitizeAisVesselName(r.destination) }
                    : {}),
                }
              : r,
          )
          .filter(Boolean);
        hydrateWarmStore(cleanRows, now(), { persist: false });
        const body = JSON.stringify(
          buildPayload(
            cleanRows.slice(0, maxRows),
            remote.newestPositionAt ?? null,
          ),
        );
        const entry = {
          rows: cleanRows,
          newestPositionAt: remote.newestPositionAt ?? now(),
          body,
          gzip: await gzipBody(body),
          cachedAt: now(),
          authMode: buildAuthHeaders(currentEnv).authMode,
          staleAgeMs: 0,
        };
        snapshotCache.set(cacheKey, entry);
        return finalizeWithStream(
          { ...entry, cacheStatus: 'UPSTASH-HIT' },
          outgoingBboxes,
          maxRows,
          { isWideHemisphere, cameraCenter },
        );
      }
    }

    if (
      !warmSnapshotLoadedFromRedis &&
      warmVesselStore.size === 0 &&
      trackRedis.isEnabled()
    ) {
      warmSnapshotLoadedFromRedis = true;
      const snap = await trackRedis
        .getWarmVesselSnapshot(OLIV_VESSELS_WARM_SNAPSHOT_KEY)
        .catch(() => null);
      if (snap && Array.isArray(snap.rows) && snap.rows.length > 0) {
        hydrateWarmStore(snap.rows, finiteNum(snap.savedAtMs) ?? now(), {
          persist: false,
        });
      }
    }

    // 3. Cooldown or <= 50 req/min token-bucket guard: serve immediately from warm store
    if (now() < cooldownUntil) {
      return buildWarmFallbackEntry(
        outgoingBboxes,
        maxRows,
        currentEnv,
        mem,
        mem || warmVesselStore.size > 0 ? 'WARM-COOLDOWN' : 'COOLDOWN',
        { isWideHemisphere, cameraCenter },
      );
    }

    if (!inFlight.has(cacheKey) && !tryConsumeRateToken(now())) {
      return buildWarmFallbackEntry(
        outgoingBboxes,
        maxRows,
        currentEnv,
        mem,
        'WARM-RATECAP',
        { isWideHemisphere, cameraCenter },
      );
    }

    // 4. Coalesced background upstream fetch (6,000 ms socket timeout) raced
    // against a hard 1,200 ms server response deadline (`0` "signal timed out").
    const request = coalesceProxyRequest(inFlight, cacheKey, async () => {
      await paceUpstream();
      const { headers, authMode } = buildAuthHeaders(currentEnv);
      const upstreamBboxes =
        authMode === 'token'
          ? bboxes
          : bboxes.flatMap(([s, w, n, e]) =>
              clampOpenWatersBboxForAuth(s, w, n, e, false),
            );
      const url = buildOpenWatersVesselsUrl(upstreamBboxes);
      const signal = AbortSignal.timeout(effectiveSyncFetchTimeoutMs);
      const upstream = await activeFetchImpl(url, { headers, signal });
      if (!upstream.ok) {
        if (upstream.status === 429 || upstream.status >= 500) {
          cooldownUntil = now() + parseRetryAfterMs(upstream, cooldownMs);
        }
        void upstream.body?.cancel?.().catch?.(() => {});
        throw new Error(`Open Waters AIS HTTP ${upstream.status}`);
      }
      const raw = await readResponseJsonCapped(
        upstream,
        MAX_RESPONSE_BYTES,
        signal,
      );
      const tsMs = now();
      const normalized = normalizeOpenWatersPayload(raw, {
        maxRows,
        nowMs: tsMs,
      });
      hydrateWarmStore(normalized.rows, tsMs);
      recordTrackSamples(normalized.rows);

      const payload = buildPayload(
        normalized.rows,
        normalized.newestPositionAt,
      );
      const body = JSON.stringify(payload);
      const entry = {
        rows: normalized.rows,
        newestPositionAt: normalized.newestPositionAt ?? tsMs,
        body,
        gzip: await gzipBody(body),
        cachedAt: tsMs,
        authMode,
        staleAgeMs: 0,
      };
      snapshotCache.delete(cacheKey);
      snapshotCache.set(cacheKey, entry);
      while (snapshotCache.size > MAX_CACHE_ENTRIES) {
        snapshotCache.delete(snapshotCache.keys().next().value);
      }
      if (redis.isEnabled()) {
        void redis
          .setJson(
            `vessels:${cacheKey}`,
            {
              rows: normalized.rows,
              newestPositionAt: normalized.newestPositionAt ?? tsMs,
            },
            Math.max(15, Math.round(cacheMs / 1000)),
          )
          .catch(() => {});
      }
      return entry;
    });

    // Ensure background fetch never triggers an unhandled rejection if deadline wins
    request.promise.catch(() => {});

    const DEADLINE_SENTINEL = Symbol('openwaters-response-deadline');
    let deadlineTimer = null;
    const deadlinePromise = new Promise((resolve) => {
      deadlineTimer = setTimeout(
        () => resolve(DEADLINE_SENTINEL),
        Math.max(50, responseDeadlineMs),
      );
      deadlineTimer.unref?.();
    });

    try {
      const winner = await Promise.race([request.promise, deadlinePromise]);
      if (winner === DEADLINE_SENTINEL) {
        return buildWarmFallbackEntry(
          outgoingBboxes,
          maxRows,
          currentEnv,
          mem,
          'WARM-DEADLINE',
          { isWideHemisphere, cameraCenter },
        );
      }
      return finalizeWithStream(
        { ...winner, cacheStatus: request.shared ? 'INFLIGHT' : 'MISS' },
        outgoingBboxes,
        maxRows,
        { isWideHemisphere, cameraCenter },
      );
    } catch {
      return buildWarmFallbackEntry(
        outgoingBboxes,
        maxRows,
        currentEnv,
        mem,
        warmVesselStore.size > 0 || mem ? 'WARM-FALLBACK' : 'WARM-EMPTY',
        { isWideHemisphere, cameraCenter },
      );
    } finally {
      if (deadlineTimer !== null) clearTimeout(deadlineTimer);
    }
  }

  async function handleTrackRequest(req, res, incoming, currentEnv) {
    const mmsi = String(incoming.searchParams.get('mmsi') || '')
      .replace(/\D/g, '')
      .trim();
    if (!/^\d{5,10}$/.test(mmsi)) {
      res.writeHead(400, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Feed-Source': OPENWATERS_SOURCE_LABEL,
      });
      res.end(
        JSON.stringify({
          error: 'mmsi query param required',
          samples: [],
          points: [],
          source: OPENWATERS_SOURCE_LABEL,
        }),
      );
      return;
    }

    const reqHours = finiteNum(incoming.searchParams.get('hours'));
    const lookbackHours =
      reqHours !== null && reqHours > 0
        ? Math.max(1, Math.min(168, Math.round(reqHours)))
        : 24;

    const rollingSamples = trackStore.get(mmsi)
      ? [...trackStore.get(mmsi)]
      : [];
    let passiveRecorderSamples = [];
    let passiveName = '';
    if (trackRecorder?.getVesselTrack) {
      try {
        const rec = await trackRecorder.getVesselTrack(mmsi);
        if (rec?.name) passiveName = sanitizeAisVesselName(rec.name);
        if (Array.isArray(rec?.points) && rec.points.length > 0) {
          passiveRecorderSamples = rec.points;
        }
      } catch {
        /* non-fatal passive recorder read */
      }
    }

    let remoteSamples = [];
    let vesselName = passiveName || vesselMetaStore.get(mmsi)?.name || '';
    let destination = vesselMetaStore.get(mmsi)?.destination || '';
    let rateCapped = false;
    let cacheStatus = 'MISS';
    let queryMode = null;

    if (now() < cooldownUntil || effectiveTrackGuard?.isCoolingDown?.(now())) {
      const cached = effectiveTrackGuard?.getCached?.(mmsi, now());
      if (cached) {
        remoteSamples = Array.isArray(cached.samples)
          ? cached.samples
          : Array.isArray(cached.points)
            ? cached.points
            : [];
        if (!vesselName && cached.vesselName) vesselName = cached.vesselName;
        if (!destination && cached.destination)
          destination = cached.destination;
        cacheStatus = 'HIT';
      } else {
        rateCapped = true;
      }
    } else {
      const outcome = await fetchOpenWatersVesselTrack24h(mmsi, {
        currentEnv,
        fetchImpl: activeFetchImpl,
        trackGuard: effectiveTrackGuard,
        paceUpstream,
        timeoutMs: trackTimeoutMs,
        lookbackHours,
        now,
        onRateLimited(resp) {
          const retryMs = parseRetryAfterMs(resp, cooldownMs);
          cooldownUntil = Math.max(cooldownUntil, now() + retryMs);
        },
      });
      if (outcome.cached) cacheStatus = 'HIT';
      if (outcome.rateCapped) rateCapped = true;
      if (outcome.queryMode) queryMode = outcome.queryMode;
      if (!vesselName && outcome.vesselName) vesselName = outcome.vesselName;
      if (!destination && outcome.destination)
        destination = outcome.destination;
      if (Array.isArray(outcome.samples) && outcome.samples.length > 0) {
        remoteSamples = outcome.samples;
      }
    }

    const samples = mergeVesselTrackSamples(
      remoteSamples,
      passiveRecorderSamples,
      rollingSamples,
    );
    const points = samples.map((s) => ({
      t: Number.isFinite(s.t) ? s.t : Math.floor(now() / 1000),
      lat: Math.round(s.lat * 1e5) / 1e5,
      lon: Math.round(s.lon * 1e5) / 1e5,
      altMeters: 0,
      ...(s.speed !== undefined ? { speed: s.speed } : {}),
      ...(s.heading !== undefined ? { heading: s.heading } : {}),
      source: OPENWATERS_SOURCE_LABEL,
    }));

    const cleanVesselName = sanitizeAisVesselName(vesselName);
    const cleanDestination = sanitizeAisVesselName(destination);

    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Feed-Source': OPENWATERS_SOURCE_LABEL,
      'X-Feed-Cache': cacheStatus,
      ...(queryMode ? { 'X-OpenWaters-Track-Query': queryMode } : {}),
      ...(rateCapped ? { 'X-OpenWaters-Track-Guard': 'passive-fallback' } : {}),
    });
    res.end(
      JSON.stringify({
        mmsi,
        ...(cleanVesselName ? { vesselName: cleanVesselName } : {}),
        ...(cleanDestination ? { destination: cleanDestination } : {}),
        samples,
        points,
        rateCapped,
        source: OPENWATERS_SOURCE_LABEL,
        attribution: OPENWATERS_ATTRIBUTION,
        retainedSec: TRACK_RETENTION_SEC,
      }),
    );
  }

  /**
   * Dedicated `/api/vessels/track` middleware sharing `openWatersTrackGuard`
   * and passive vessel breadcrumbs with `/api/oliv/tracks/vessel`.
   */
  const trackHandler = async (req, res, next) => {
    const currentEnv = env() || {};
    if (
      !isAisStreamShutdown(now()) &&
      String(currentEnv.OLIV_VESSELS_PROVIDER || '')
        .trim()
        .toLowerCase() === 'aisstream' &&
      sanitizeEnvSecret(currentEnv.AISSTREAM_API_KEY)
    ) {
      return next();
    }
    const incoming = new URL(req.url || '/', 'http://localhost');
    const cleanPath = incoming.pathname.replace(/\/+$/, '') || '/';
    if (
      cleanPath !== '/' &&
      cleanPath !== '/track' &&
      cleanPath !== '/api/vessels/track'
    ) {
      return next();
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, {
        'Content-Type': 'application/json; charset=utf-8',
        Allow: 'GET, HEAD',
      });
      res.end(JSON.stringify({ error: 'Method Not Allowed' }));
      return undefined;
    }
    await handleTrackRequest(req, res, incoming, currentEnv);
    return undefined;
  };

  function stopChokepointPrewarm() {
    while (chokepointPrewarmTimers.length > 0) {
      const t = chokepointPrewarmTimers.pop();
      clearTimeout(t);
    }
  }

  function scheduleChokepointPrewarm(currentEnv) {
    if (chokepointPrewarmStarted || !shouldPrewarmChokepoints) return false;
    if (
      currentEnv?.OLIV_DISABLE_EXTERNAL_FEEDS === '1' ||
      currentEnv?.OLIV_STATELESS_NO_CACHE === '1'
    ) {
      return false;
    }
    chokepointPrewarmStarted = true;
    const spacing = Math.max(1_600, Number(prewarmSpacingMs) || 1_650);
    for (let idx = 0; idx < OPENWATERS_PREWARM_CHOKEPOINTS.length; idx += 1) {
      const cp = OPENWATERS_PREWARM_CHOKEPOINTS[idx];
      const delayMs = spacing * (idx + 1);
      const timer = setTimeout(async () => {
        try {
          if (now() < cooldownUntil) return;
          if (!tryConsumeRateToken(now())) return;
          const liveEnv = env() || currentEnv || {};
          if (
            liveEnv?.OLIV_DISABLE_EXTERNAL_FEEDS === '1' ||
            liveEnv?.OLIV_STATELESS_NO_CACHE === '1'
          ) {
            return;
          }
          const { headers, authMode } = buildAuthHeaders(liveEnv);
          const hasToken = authMode === 'token';
          const [s, w, n, e] = cp.bbox;
          const clamped = clampOpenWatersBboxForAuth(s, w, n, e, hasToken);
          const url = buildOpenWatersVesselsUrl(clamped);
          await paceUpstream();
          const signal = AbortSignal.timeout(effectiveSyncFetchTimeoutMs);
          const resp = await activeFetchImpl(url, { headers, signal });
          if (!resp.ok) {
            if (resp.status === 429 || resp.status >= 500) {
              cooldownUntil = now() + parseRetryAfterMs(resp, cooldownMs);
            }
            void resp.body?.cancel?.().catch?.(() => {});
            return;
          }
          const raw = await readResponseJsonCapped(
            resp,
            MAX_RESPONSE_BYTES,
            signal,
          );
          const tsMs = now();
          const normalized = normalizeOpenWatersPayload(raw, {
            maxRows: 1_500,
            nowMs: tsMs,
          });
          hydrateWarmStore(normalized.rows, tsMs);
          recordTrackSamples(normalized.rows);
        } catch {
          /* non-fatal background choke-point pre-warm */
        }
      }, delayMs);
      timer.unref?.();
      chokepointPrewarmTimers.push(timer);
    }
    return true;
  }

  /**
   * Stage 3.0.9 / Phase 3B.2 / Phase 3B.4.2 Exact-Path `/api/vessels` BBox
   * Snapshot Shield:
   * Handles ONLY exact `/api/vessels` (`/` when prefix-mounted) and
   * `POST /hibernate`, immediately calling `next()` for `/api/vessels/track`
   * or ANY `/api/vessels/*` subpath (`0` prefix hijacks). Enforces a hard
   * `3,200 ms` `Promise.race` outer deadline + top-level `try/catch` so
   * `/api/vessels` ALWAYS responds `200 OK` JSON (never `LOAD FAILED`).
   */
  const middleware = async (req, res, next) => {
    const currentEnv = env() || {};
    // Allow explicit opt-in back to legacy AISStream ONLY before Dec 31, 2026 shutdown.
    if (
      !isAisStreamShutdown(now()) &&
      String(currentEnv.OLIV_VESSELS_PROVIDER || '')
        .trim()
        .toLowerCase() === 'aisstream' &&
      sanitizeEnvSecret(currentEnv.AISSTREAM_API_KEY)
    ) {
      return next();
    }

    const incoming = new URL(req.url || '/', 'http://localhost');
    const rawPath = incoming.pathname;
    const cleanPath = rawPath.replace(/\/+$/, '') || '/';

    if (
      (cleanPath === '/hibernate' || cleanPath === '/api/vessels/hibernate') &&
      req.method === 'POST'
    ) {
      stopChokepointPrewarm();
      if (streamIdleTimer) {
        clearTimeout(streamIdleTimer);
        streamIdleTimer = null;
      }
      streamClient?.stop?.();
      streamClient = null;
      res.writeHead(204, { 'Cache-Control': 'no-store' });
      res.end();
      return undefined;
    }

    // Strict exact-pathname guard: NEVER swallow `/api/vessels/track` or any
    // `/api/vessels/*` subpath!
    if (cleanPath !== '/' && cleanPath !== '/api/vessels') {
      return next();
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, {
        'Content-Type': 'application/json; charset=utf-8',
        Allow: 'GET, HEAD',
      });
      res.end(JSON.stringify({ error: 'Method Not Allowed' }));
      return undefined;
    }

    const rawMax = Number(incoming.searchParams.get('maxRows'));
    const maxRows =
      Number.isFinite(rawMax) && rawMax > 0
        ? Math.min(25_000, Math.floor(rawMax))
        : DEFAULT_MAX_ROWS;
    const {
      bboxes,
      outgoingBboxes,
      isWideHemisphere,
      coastalSnapped,
      coastalCorridors,
      cameraCenter,
      cacheKey,
    } = resolveOpenWatersBboxes(incoming.searchParams);

    // Trigger staggered background choke-point pre-warm lazily on the FIRST
    // `/api/vessels` call (zero cold-boot traffic while Live Vessels is OFF).
    scheduleChokepointPrewarm(currentEnv);

    let result = null;
    const HARD_DEADLINE_SENTINEL = Symbol('openwaters-hard-deadline');
    const effectiveHardDeadlineMs = Math.max(
      100,
      Number(hardRequestDeadlineMs) || OPENWATERS_HARD_REQUEST_DEADLINE_MS,
    );
    let hardTimer = null;
    try {
      const fetchPromise = fetchSnapshotForArea(
        bboxes,
        cacheKey,
        maxRows,
        currentEnv,
        { outgoingBboxes, isWideHemisphere, cameraCenter },
      );
      fetchPromise.catch(() => {});
      const hardDeadlinePromise = new Promise((resolve) => {
        hardTimer = setTimeout(
          () => resolve(HARD_DEADLINE_SENTINEL),
          effectiveHardDeadlineMs,
        );
        hardTimer.unref?.();
      });
      const winner = await Promise.race([fetchPromise, hardDeadlinePromise]);
      if (winner === HARD_DEADLINE_SENTINEL) {
        result = await buildWarmFallbackEntry(
          outgoingBboxes,
          maxRows,
          currentEnv,
          snapshotCache.get(cacheKey),
          warmVesselStore.size > 0 ? 'WARM-HARD-DEADLINE' : 'WARM-EMPTY',
          { isWideHemisphere, cameraCenter },
        );
      } else {
        result = winner;
      }
    } catch {
      try {
        result = await buildWarmFallbackEntry(
          outgoingBboxes,
          maxRows,
          currentEnv,
          snapshotCache.get(cacheKey),
          warmVesselStore.size > 0 ? 'WARM-ABORT-FALLBACK' : 'WARM-EMPTY',
          { isWideHemisphere, cameraCenter },
        );
      } catch {
        const emptyBody = JSON.stringify(buildPayload([], null));
        result = {
          rows: [],
          newestPositionAt: null,
          body: emptyBody,
          gzip: null,
          cacheStatus: 'WARM-EMPTY',
          authMode: buildAuthHeaders(currentEnv).authMode,
          staleAgeMs: 0,
        };
      }
    } finally {
      if (hardTimer !== null) clearTimeout(hardTimer);
    }

    const encoded = encodedBody(req, result.body, result.gzip);
    const staleAgeMs = Number(result.staleAgeMs) || 0;
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Feed-Source': OPENWATERS_SOURCE_LABEL,
      'X-Feed-Attribution': OPENWATERS_ATTRIBUTION,
      'X-Feed-Cache': result.cacheStatus,
      'X-Oliv-Vessel-Auth-Mode': result.authMode,
      'X-Oliv-Vessel-Bbox': bboxes.map((b) => b.join(',')).join('|'),
      'X-Oliv-Warm-Vessels': String(warmVesselStore.size),
      ...(coastalSnapped
        ? {
            'X-Oliv-Coastal-Snapped':
              Array.isArray(coastalCorridors) && coastalCorridors.length > 0
                ? coastalCorridors.join(',')
                : 'true',
          }
        : {}),
      ...(staleAgeMs > OPENWATERS_STALE_HEADER_AGE_MS
        ? { 'X-Data-Stale': 'true' }
        : {}),
      ...encoded.headers,
    });
    res.end(req.method === 'HEAD' ? undefined : encoded.body);
    return undefined;
  };

  middleware.trackHandler = trackHandler;
  middleware.rotateCorridors = rotateCorridors;
  middleware.stopPrewarm = stopChokepointPrewarm;
  middleware.applyStaticVesselPatch = applyStaticVesselPatch;
  middleware.getRollingTrack = (mmsi) => {
    const key = String(mmsi || '')
      .replace(/\D/g, '')
      .trim();
    const list = key ? trackStore.get(key) : null;
    return Array.isArray(list) ? [...list] : [];
  };
  middleware.getRollingMeta = (mmsi) => {
    const key = String(mmsi || '')
      .replace(/\D/g, '')
      .trim();
    const meta = key ? vesselMetaStore.get(key) : null;
    return meta ? { ...meta } : null;
  };
  middleware.seedWarmStore = (rows, tsMs = now()) =>
    hydrateWarmStore(rows, tsMs, { persist: false });
  middleware.getWarmVesselsSnapshot = () => {
    const out = [];
    for (const entry of warmVesselStore.values()) {
      if (entry?.row) out.push(entry.row);
    }
    return out;
  };
  middleware.getWarmStoreStats = () => ({
    size: warmVesselStore.size,
    maxSize: warmStoreMax,
    lastWarmHydratedAt,
    recentReqCount: requestTimestamps.length,
    maxReqPerMin,
    corridorsCount: OPENWATERS_MAJOR_CORRIDORS.length,
    prewarmStarted: chokepointPrewarmStarted,
  });
  return middleware;
}

/**
 * Create a standalone `/api/vessels/track` middleware wired to Open Waters
 * `GET /v1/vessels/{mmsi}/track?from=...&to=...` and shared passive caches.
 */
export function createOpenWatersVesselTrackMiddleware(options = {}) {
  const vessels = createOpenWatersVesselsMiddleware(options);
  return vessels.trackHandler;
}
