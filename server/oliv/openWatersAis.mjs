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
import { createUpstashCache, sanitizeEnvSecret } from './upstashCache.mjs';

export const OPENWATERS_API_BASE = 'https://ais.openwaters.io';
export const OPENWATERS_VESSELS_URL = `${OPENWATERS_API_BASE}/v1/vessels`;
export const OPENWATERS_WS_KEYLESS_URL = 'wss://ais.openwaters.io/v1/stream';
export const OPENWATERS_WS_TOKEN_URL = 'wss://ais.openwaters.io/v0/stream';
export const OPENWATERS_SOURCE_LABEL = 'Open Waters AIS';
export const OPENWATERS_ATTRIBUTION =
  'AIS vessel data by Open Waters (openwaters.io)';
export const OPENWATERS_USER_AGENT =
  'OLIV/3.2 (https://github.com/quietobserver420/o.l.i.v.)';

const DEFAULT_CACHE_MS = 20_000;
const DEFAULT_MIN_INTERVAL_MS = 1_000;
const DEFAULT_TIMEOUT_MS = 5_000;
const DEFAULT_COOLDOWN_MS = 30_000;
const MAX_RESPONSE_BYTES = 10 * 1024 * 1024;
const MAX_CACHE_ENTRIES = 64;
const MAX_TRACK_VESSELS = 12_000;
const MAX_TRACK_SAMPLES = 60;
const TRACK_RETENTION_SEC = 1_800;
const DEFAULT_MAX_ROWS = 12_000;
const MAX_BBOX_SPAN_DEG = 45;
const MIN_BBOX_SPAN_DEG = 1.5;

// Default multi-corridor regional bboxes when a client requests `/api/vessels`
// without viewport coordinates (starts with Australia / Oceania + major sea lanes).
export const OPENWATERS_DEFAULT_BBOXES = Object.freeze([
  [-42, 112, -10, 158], // Australia / South Australia / Tasman
  [-8, 96, 36, 142], // Malacca / Singapore / East Asia
  [30, -12, 62, 36], // Europe / Mediterranean / North Sea
  [18, -128, 52, -55], // North America Atlantic & Pacific
]);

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

function parseEpochSeconds(value, fallbackMs = null) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (value > 10_000_000_000) return Math.floor(value / 1000);
    if (value > 1_000_000_000) return Math.floor(value);
  }
  if (typeof value === 'string' && value.trim()) {
    const numeric = Number(value.trim());
    if (Number.isFinite(numeric) && numeric > 1_000_000_000) {
      return numeric > 10_000_000_000
        ? Math.floor(numeric / 1000)
        : Math.floor(numeric);
    }
    const parsed = Date.parse(value.trim());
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

  const rawName = cleanText(
    props.name ??
      props.ship_name ??
      props.vessel_name ??
      props.ShipName ??
      props.callsign ??
      '',
    64,
  );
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

  const destination = cleanText(
    props.destination ?? props.Destination ?? '',
    64,
  );

  const rawSpeed =
    finiteNum(props.sog) ??
    finiteNum(props.speed) ??
    finiteNum(props.speed_over_ground) ??
    finiteNum(props.Sog);
  const speed =
    rawSpeed !== null && rawSpeed >= 0 && rawSpeed < 102.2 ? rawSpeed : null;

  const rawCourse =
    finiteNum(props.cog) ??
    finiteNum(props.course) ??
    finiteNum(props.course_over_ground) ??
    finiteNum(props.Cog);
  const course =
    rawCourse !== null && rawCourse >= 0 && rawCourse < 360 ? rawCourse : null;

  const rawHeading =
    finiteNum(props.heading) ??
    finiteNum(props.true_heading) ??
    finiteNum(props.hdg) ??
    finiteNum(props.TrueHeading);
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
    props.time ??
      props.seen ??
      props.timestamp ??
      props.last_seen ??
      props.updated_at ??
      props.last_position_epoch ??
      props.last_position_UTC ??
      props.time_utc,
    nowMs,
  );

  const row = {
    lat,
    lon,
    mmsi: mmsiText || idKey,
    name: rawName || (mmsiText ? `MMSI ${mmsiText}` : idKey),
    imo,
    type,
    ...(typeSpecific && typeSpecific !== type
      ? { type_specific: typeSpecific }
      : {}),
    destination,
    ...(length !== null ? { length } : {}),
    ...(beam !== null ? { beam } : {}),
    ...(speed !== null ? { speed } : {}),
    ...(course !== null ? { course } : {}),
    ...(heading !== null ? { heading } : {}),
    ...(epochSec !== null
      ? {
          last_position_epoch: epochSec,
          last_position_UTC: new Date(epochSec * 1000).toISOString(),
        }
      : {}),
    ...(props.virtual === true || props.virtual_aid === true
      ? { virtual: true }
      : {}),
  };

  return row;
}

/**
 * Normalize an Open Waters `/v1/vessels` GeoJSON FeatureCollection (or array
 * payload) into deduplicated rows ordered by most recent observation.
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
  for (const item of list) {
    const row = normalizeOpenWatersFeature(item, nowMs);
    if (!row) continue;
    const key = row.mmsi;
    const prev = byKey.get(key);
    if (
      !prev ||
      (row.last_position_epoch || 0) >= (prev.last_position_epoch || 0)
    ) {
      byKey.set(key, row);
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

  return { rows, newestPositionAt };
}

/**
 * Normalize a single Open Waters `/v1/stream` JSON event frame (or `/v0/stream`
 * AISStream-compatible envelope) into a vessel row.
 */
export function normalizeOpenWatersStreamEvent(frame, nowMs = Date.now()) {
  if (!frame || typeof frame !== 'object') return null;

  // Keyless `/v1/stream` event envelope:
  // { type: "event", msg_type: 1, mmsi, lat, lon, time, message: { ... } }
  if (frame.type === 'event' || frame.type === 'vessel') {
    const merged = {
      ...(frame.message && typeof frame.message === 'object'
        ? frame.message
        : {}),
      ...(frame.properties && typeof frame.properties === 'object'
        ? frame.properties
        : {}),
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
 * Normalize an Open Waters `/v1/vessels/{mmsi}/track` response into the
 * `{ lat, lon, t }` sample list expected by `normalizeVesselTrack`.
 */
export function normalizeOpenWatersTrackPayload(payload) {
  const samples = [];
  const pushPoint = (lat, lon, rawTime) => {
    const nLat = finiteNum(lat);
    const nLon = finiteNum(lon);
    if (
      nLat === null ||
      nLon === null ||
      Math.abs(nLat) > 90 ||
      Math.abs(nLon) > 180
    ) {
      return;
    }
    const t = parseEpochSeconds(rawTime);
    samples.push({ lat: nLat, lon: nLon, ...(t !== null ? { t } : {}) });
  };

  if (Array.isArray(payload?.samples)) {
    for (const s of payload.samples) {
      pushPoint(s?.lat ?? s?.latitude, s?.lon ?? s?.longitude, s?.t ?? s?.time);
    }
  } else if (Array.isArray(payload?.features)) {
    for (const f of payload.features) {
      if (f?.geometry?.type === 'Point') {
        const [lon, lat] = f.geometry.coordinates || [];
        pushPoint(
          lat,
          lon,
          f.properties?.time ?? f.properties?.timestamp ?? f.properties?.t,
        );
      } else if (f?.geometry?.type === 'LineString') {
        const times = Array.isArray(f.properties?.times)
          ? f.properties.times
          : [];
        const coords = f.geometry.coordinates || [];
        for (let i = 0; i < coords.length; i++) {
          const [lon, lat] = coords[i] || [];
          pushPoint(lat, lon, times[i]);
        }
      }
    }
  } else if (
    payload?.geometry?.type === 'LineString' &&
    Array.isArray(payload.geometry.coordinates)
  ) {
    const times = Array.isArray(payload.properties?.times)
      ? payload.properties.times
      : [];
    for (let i = 0; i < payload.geometry.coordinates.length; i++) {
      const [lon, lat] = payload.geometry.coordinates[i] || [];
      pushPoint(lat, lon, times[i]);
    }
  } else if (Array.isArray(payload?.points || payload?.track)) {
    for (const p of payload.points || payload.track) {
      pushPoint(
        p?.lat ?? p?.latitude,
        p?.lon ?? p?.longitude,
        p?.t ?? p?.time ?? p?.timestamp,
      );
    }
  }

  return samples.slice(-MAX_TRACK_SAMPLES);
}

/**
 * Compute one or two rounded Open Waters `[minLat, minLon, maxLat, maxLon]`
 * bounding boxes from viewport query params (`lat`, `lon`, `radius_km`).
 */
export function resolveOpenWatersBboxes(searchParams) {
  const lat = finiteNum(searchParams?.get?.('lat'));
  const lon = finiteNum(searchParams?.get?.('lon'));
  if (
    lat === null ||
    lon === null ||
    Math.abs(lat) > 90 ||
    Math.abs(lon) > 180
  ) {
    return {
      bboxes: OPENWATERS_DEFAULT_BBOXES,
      cacheKey: 'global-corridors',
      scope: 'configured-region',
    };
  }

  const radiusKm = Math.max(
    50,
    Math.min(3_500, finiteNum(searchParams?.get?.('radius_km')) ?? 600),
  );
  const latHalf = Math.max(
    MIN_BBOX_SPAN_DEG / 2,
    Math.min(MAX_BBOX_SPAN_DEG / 2, radiusKm / 111.32),
  );
  const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const lonHalf = Math.max(
    MIN_BBOX_SPAN_DEG / 2,
    Math.min(MAX_BBOX_SPAN_DEG / 2, radiusKm / (111.32 * cosLat)),
  );

  // Quantize to 0.5° grid so small pans hit the 20s server cache.
  const qLat = Math.round(lat * 2) / 2;
  const qLon = Math.round(lon * 2) / 2;
  const qLatHalf = Math.max(0.5, Math.round(latHalf * 2) / 2);
  const qLonHalf = Math.max(0.5, Math.round(lonHalf * 2) / 2);

  const minLat = Math.max(-85, Number((qLat - qLatHalf).toFixed(2)));
  const maxLat = Math.min(85, Number((qLat + qLatHalf).toFixed(2)));
  const rawMinLon = qLon - qLonHalf;
  const rawMaxLon = qLon + qLonHalf;

  let bboxes;
  if (rawMinLon < -180) {
    bboxes = [
      [minLat, Number((rawMinLon + 360).toFixed(2)), maxLat, 180],
      [minLat, -180, maxLat, Number(Math.min(180, rawMaxLon).toFixed(2))],
    ];
  } else if (rawMaxLon > 180) {
    bboxes = [
      [minLat, Number(Math.max(-180, rawMinLon).toFixed(2)), maxLat, 180],
      [minLat, -180, maxLat, Number((rawMaxLon - 360).toFixed(2))],
    ];
  } else {
    bboxes = [
      [
        minLat,
        Number(rawMinLon.toFixed(2)),
        maxLat,
        Number(rawMaxLon.toFixed(2)),
      ],
    ];
  }

  const cacheKey = bboxes.map((b) => b.join(',')).join('|');
  return { bboxes, cacheKey, scope: 'configured-region' };
}

/**
 * Build the Open Waters `/v1/vessels` URL with repeatable `bbox` params.
 */
export function buildOpenWatersVesselsUrl(
  bboxes,
  { baseUrl = OPENWATERS_VESSELS_URL, maxAgeMoving = '30m' } = {},
) {
  const url = new URL(baseUrl);
  for (const box of bboxes) {
    url.searchParams.append('bbox', box.join(','));
  }
  if (maxAgeMoving) {
    url.searchParams.set('max_age_moving', maxAgeMoving);
  }
  return url.toString();
}

/**
 * Optional WebSocket stream client for Open Waters AIS (`wss://ais.openwaters.io/v1/stream`
 * keyless or `wss://ais.openwaters.io/v0/stream` when `OPENWATERS_API_KEY` is set).
 */
export function createOpenWatersStreamClient({
  env = () => process.env,
  webSocketImpl = globalThis.WebSocket,
  bboxes = OPENWATERS_DEFAULT_BBOXES,
  onVessel = () => {},
  now = () => Date.now(),
} = {}) {
  let socket = null;
  let closed = false;

  const start = () => {
    if (closed || socket || typeof webSocketImpl !== 'function') return null;
    const token = sanitizeEnvSecret(env()?.OPENWATERS_API_KEY);
    const useV0 = Boolean(
      token &&
      String(env()?.OLIV_OPENWATERS_WS_MODE || '')
        .trim()
        .toLowerCase() === 'v0',
    );
    const wsUrl = useV0 ? OPENWATERS_WS_TOKEN_URL : OPENWATERS_WS_KEYLESS_URL;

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

    const sendSubscribe = () => {
      if (!socket || socket.readyState !== 1) return;
      const payload = useV0
        ? {
            APIKey: token,
            BoundingBoxes: bboxes.map(([minLat, minLon, maxLat, maxLon]) => [
              [minLat, minLon],
              [maxLat, maxLon],
            ]),
          }
        : {
            type: 'subscribe',
            bbox: bboxes,
            snapshot: true,
          };
      try {
        socket.send(JSON.stringify(payload));
      } catch {
        /* ignore send errors on closing sockets */
      }
    };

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
        if (parsed?.type === 'welcome' && !useV0) {
          sendSubscribe();
          return;
        }
        const row = normalizeOpenWatersStreamEvent(parsed, now());
        if (row) onVessel(row);
      } catch {
        /* ignore malformed stream frames */
      }
    };

    const handleClose = () => {
      socket = null;
    };

    if (typeof socket.addEventListener === 'function') {
      socket.addEventListener('open', () => {
        if (useV0) sendSubscribe();
      });
      socket.addEventListener('message', handleMessage);
      socket.addEventListener('close', handleClose);
      socket.addEventListener('error', handleClose);
    } else if (typeof socket.on === 'function') {
      socket.on('open', () => {
        if (useV0) sendSubscribe();
      });
      socket.on('message', (data) => handleMessage({ data }));
      socket.on('close', handleClose);
      socket.on('error', handleClose);
    }

    return socket;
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

  return { start, stop };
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
 * middleware. Keyless by default; upgrades seamlessly with `OPENWATERS_API_KEY`.
 */
export function createOpenWatersVesselsMiddleware({
  env = () => process.env,
  fetchImpl = (...args) => globalThis.fetch(...args),
  now = () => Date.now(),
  cacheMs = DEFAULT_CACHE_MS,
  minIntervalMs = DEFAULT_MIN_INTERVAL_MS,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  cooldownMs = DEFAULT_COOLDOWN_MS,
  upstashCache = null,
  sleep = (ms) =>
    new Promise((resolve) => {
      const t = setTimeout(resolve, ms);
      t.unref?.();
    }),
} = {}) {
  const snapshotCache = new Map();
  const inFlight = new Map();
  const trackStore = new Map();
  const trackFetchCache = new Map();
  const redis = upstashCache || createUpstashCache({ env, fetchImpl });

  let lastUpstreamAt = -Infinity;
  let paceChain = Promise.resolve();
  let cooldownUntil = 0;

  function recordTrackSamples(rows) {
    const cutoffSec = Math.floor(now() / 1000) - TRACK_RETENTION_SEC;
    for (const row of rows) {
      if (!row?.mmsi || !Number.isFinite(row.lat) || !Number.isFinite(row.lon))
        continue;
      const t = row.last_position_epoch || Math.floor(now() / 1000);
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
        list.push({ lat: row.lat, lon: row.lon, t });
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

  function buildPayload(rows, newestPositionAt, { refreshing = false } = {}) {
    const ts = now();
    return {
      rows,
      source: OPENWATERS_SOURCE_LABEL,
      attribution: OPENWATERS_ATTRIBUTION,
      countScope: 'configured-region',
      status: 'live',
      error: null,
      refreshing,
      newestPositionAt: newestPositionAt ?? (rows.length > 0 ? ts : null),
      lastMessageAt: ts,
    };
  }

  async function fetchSnapshotForArea(bboxes, cacheKey, maxRows, currentEnv) {
    const mem = snapshotCache.get(cacheKey);
    if (mem && now() - mem.cachedAt < cacheMs) {
      return { ...mem, cacheStatus: 'HIT' };
    }

    // Check optional Upstash Redis cold-start cache before hitting upstream.
    if (!mem && redis.isEnabled()) {
      const remote = await redis.getJson(`vessels:${cacheKey}`);
      if (remote && Array.isArray(remote.rows)) {
        const body = JSON.stringify(
          buildPayload(
            remote.rows.slice(0, maxRows),
            remote.newestPositionAt ?? null,
          ),
        );
        const entry = {
          rows: remote.rows,
          newestPositionAt: remote.newestPositionAt ?? null,
          body,
          gzip: await gzipBody(body),
          cachedAt: now(),
          authMode: buildAuthHeaders(currentEnv).authMode,
        };
        snapshotCache.set(cacheKey, entry);
        return { ...entry, cacheStatus: 'UPSTASH-HIT' };
      }
    }

    if (now() < cooldownUntil) {
      if (mem) {
        return { ...mem, cacheStatus: 'STALE' };
      }
      const emptyBody = JSON.stringify(
        buildPayload([], null, { refreshing: true }),
      );
      return {
        rows: [],
        newestPositionAt: null,
        body: emptyBody,
        gzip: await gzipBody(emptyBody),
        cachedAt: now(),
        authMode: buildAuthHeaders(currentEnv).authMode,
        cacheStatus: 'COOLDOWN',
      };
    }

    const request = coalesceProxyRequest(inFlight, cacheKey, async () => {
      await paceUpstream();
      const { headers, authMode } = buildAuthHeaders(currentEnv);
      const url = buildOpenWatersVesselsUrl(bboxes);
      const signal = AbortSignal.timeout(timeoutMs);
      const upstream = await fetchImpl(url, { headers, signal });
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
      const normalized = normalizeOpenWatersPayload(raw, {
        maxRows,
        nowMs: now(),
      });
      recordTrackSamples(normalized.rows);

      const payload = buildPayload(
        normalized.rows,
        normalized.newestPositionAt,
      );
      const body = JSON.stringify(payload);
      const entry = {
        rows: normalized.rows,
        newestPositionAt: normalized.newestPositionAt,
        body,
        gzip: await gzipBody(body),
        cachedAt: now(),
        authMode,
      };
      snapshotCache.delete(cacheKey);
      snapshotCache.set(cacheKey, entry);
      while (snapshotCache.size > MAX_CACHE_ENTRIES) {
        snapshotCache.delete(snapshotCache.keys().next().value);
      }
      if (redis.isEnabled()) {
        void redis.setJson(
          `vessels:${cacheKey}`,
          {
            rows: normalized.rows,
            newestPositionAt: normalized.newestPositionAt,
          },
          Math.max(15, Math.round(cacheMs / 1000)),
        );
      }
      return entry;
    });

    try {
      const fresh = await request.promise;
      return { ...fresh, cacheStatus: request.shared ? 'INFLIGHT' : 'MISS' };
    } catch {
      if (mem) {
        return { ...mem, cacheStatus: 'STALE' };
      }
      const fallbackBody = JSON.stringify(
        buildPayload([], null, { refreshing: true }),
      );
      return {
        rows: [],
        newestPositionAt: null,
        body: fallbackBody,
        gzip: await gzipBody(fallbackBody),
        cachedAt: now(),
        authMode: buildAuthHeaders(currentEnv).authMode,
        cacheStatus: 'DEGRADED',
      };
    }
  }

  async function handleTrackRequest(req, res, incoming, currentEnv) {
    const mmsi = String(incoming.searchParams.get('mmsi') || '').trim();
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
          source: OPENWATERS_SOURCE_LABEL,
        }),
      );
      return;
    }

    const cachedTrack = trackFetchCache.get(mmsi);
    let samples = trackStore.get(mmsi) ? [...trackStore.get(mmsi)] : [];

    if (cachedTrack && now() - cachedTrack.cachedAt < cacheMs) {
      samples = cachedTrack.samples;
    } else if (now() >= cooldownUntil) {
      try {
        await paceUpstream();
        const { headers } = buildAuthHeaders(currentEnv);
        const signal = AbortSignal.timeout(timeoutMs);
        const upstream = await fetchImpl(
          `${OPENWATERS_VESSELS_URL}/${encodeURIComponent(mmsi)}/track`,
          { headers, signal },
        );
        if (upstream.ok) {
          const raw = await readResponseJsonCapped(
            upstream,
            1024 * 1024,
            signal,
          );
          const remoteSamples = normalizeOpenWatersTrackPayload(raw);
          if (remoteSamples.length > 0) {
            samples = remoteSamples;
          }
          trackFetchCache.set(mmsi, { samples, cachedAt: now() });
        } else {
          if (upstream.status === 429) {
            cooldownUntil = now() + parseRetryAfterMs(upstream, cooldownMs);
          }
          void upstream.body?.cancel?.().catch?.(() => {});
        }
      } catch {
        /* keep local accumulated track samples */
      }
    }

    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Feed-Source': OPENWATERS_SOURCE_LABEL,
    });
    res.end(
      JSON.stringify({
        mmsi,
        samples,
        source: OPENWATERS_SOURCE_LABEL,
        attribution: OPENWATERS_ATTRIBUTION,
        retainedSec: TRACK_RETENTION_SEC,
      }),
    );
  }

  return async (req, res, next) => {
    const currentEnv = env() || {};
    // Allow explicit opt-in back to legacy AISStream only when requested + keyed.
    if (
      String(currentEnv.OLIV_VESSELS_PROVIDER || '')
        .trim()
        .toLowerCase() === 'aisstream' &&
      sanitizeEnvSecret(currentEnv.AISSTREAM_API_KEY)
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

    const incoming = new URL(req.url || '/', 'http://localhost');
    if (
      incoming.pathname === '/track' ||
      incoming.pathname.startsWith('/track/')
    ) {
      await handleTrackRequest(req, res, incoming, currentEnv);
      return undefined;
    }

    if (incoming.pathname !== '/' && incoming.pathname !== '') {
      return next();
    }

    const rawMax = Number(incoming.searchParams.get('maxRows'));
    const maxRows =
      Number.isFinite(rawMax) && rawMax > 0
        ? Math.min(25_000, Math.floor(rawMax))
        : DEFAULT_MAX_ROWS;
    const { bboxes, cacheKey } = resolveOpenWatersBboxes(incoming.searchParams);
    const result = await fetchSnapshotForArea(
      bboxes,
      cacheKey,
      maxRows,
      currentEnv,
    );
    const encoded = encodedBody(req, result.body, result.gzip);
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Feed-Source': OPENWATERS_SOURCE_LABEL,
      'X-Feed-Attribution': OPENWATERS_ATTRIBUTION,
      'X-Feed-Cache': result.cacheStatus,
      'X-Oliv-Vessel-Auth-Mode': result.authMode,
      ...encoded.headers,
    });
    res.end(req.method === 'HEAD' ? undefined : encoded.body);
    return undefined;
  };
}
