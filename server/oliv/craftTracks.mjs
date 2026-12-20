/**
 * Stage 3.0.1 — On-Demand Full Takeoff Flight Trails & Full Departure Ship Wakes
 * (`server/oliv/craftTracks.mjs`).
 *
 * Exposes authenticated server endpoints under `/api/oliv/tracks/*`:
 *  - `GET /api/oliv/tracks/aircraft?icao24=<hex>`
 *  - `GET /api/oliv/tracks/vessel?mmsi=<mmsi>`
 *
 * Guardrails & Budgets:
 *  - Sits strictly behind `cloudAuthGate` + internal defense-in-depth
 *    `sameSiteGated` and `OLIV_CLOUD_AUTH_VERIFIED` 401 checks.
 *  - Strictly on-demand per selected/followed craft (never bulk-polls unselected craft).
 *  - Reuses upstream `getOpenSkyToken()` cached OAuth2 token helper.
 *  - Enforces `AbortSignal.timeout(4500)` on every upstream HTTP request.
 *  - Caps in-memory LRU/TTL track cache at `<= 256` entries AND `<= 12 MB` RAM
 *    with a `15-minute` (`900_000 ms`) TTL.
 */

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
import { ADSB_FI_BASE, ADSB_LOL_BASE } from './resilientProxies.mjs';
import { sanitizeEnvSecret } from './upstashCache.mjs';

export const TRACK_UPSTREAM_TIMEOUT_MS = 4_500;
export const TRACK_CACHE_MAX_ENTRIES = 256;
export const TRACK_CACHE_MAX_BYTES = 12 * 1024 * 1024;
export const TRACK_CACHE_TTL_MS = 15 * 60_000;
const MAX_UPSTREAM_TRACK_BYTES = 2 * 1024 * 1024;
const MAX_MERGED_POINTS = 1_024;
const OPENSKY_TRACKS_URL = 'https://opensky-network.org/api/tracks/all';
const TRACK_USER_AGENT =
  'OLIV-Omni/3.3 (+https://oliv-omni-950765575257.australia-southeast1.run.app)';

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
 * Normalize any single raw track point (OpenSky tuple, readsb/adsb trace tuple,
 * Open Waters sample, or client session point) into a canonical point object.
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
  let source = defaultSource;

  if (Array.isArray(raw)) {
    // OpenSky /tracks/all tuple: [time, lat, lon, baro_altitude, true_track, on_ground]
    // readsb trace tuple: [offsetSec, lat, lon, alt_baro_ft_or_ground, gs, track, ...]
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
          // readsb trace altitudes are in feet when > 0
          altMeters = altNum !== null ? Math.round(altNum * 0.3048) : null;
        }
        speed = finiteNum(raw[4]);
        heading = finiteNum(raw[5]);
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
    const rawAltM = finiteNum(
      props.altMeters ?? props.baro_altitude ?? props.geo_altitude ?? props.alt,
    );
    if (rawAltM !== null) {
      altMeters = rawAltM;
    } else {
      const altFt = finiteNum(props.alt_baro ?? props.alt_geom);
      if (altFt !== null) altMeters = Math.round(altFt * 0.3048);
    }
    heading = finiteNum(
      props.heading ??
        props.track ??
        props.cog ??
        props.course ??
        props.true_track,
    );
    speed = finiteNum(props.speed ?? props.gs ?? props.sog ?? props.velocity);
    onGround = Boolean(props.onGround ?? props.on_ground ?? false);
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
    source,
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
      // Keep whichever sample carries richer telemetry (altitude / heading)
      if (
        (prev.altMeters === undefined && pt.altMeters !== undefined) ||
        (prev.heading === undefined && pt.heading !== undefined)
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
 * `/api/flights`, `/api/military`, and `/api/vessels` polls (zero extra upstream calls).
 */
export function createRollingObservationBuffer({
  maxEntries = TRACK_CACHE_MAX_ENTRIES,
  maxPointsPerCraft = 160,
  ttlMs = TRACK_CACHE_TTL_MS,
  now = () => Date.now(),
} = {}) {
  const store = new Map();

  const pruneExpired = (nowMs) => {
    for (const [k, rec] of store.entries()) {
      if (nowMs - rec.updatedAt > ttlMs) {
        store.delete(k);
      }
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
        if (store.size >= maxEntries) {
          pruneExpired(nowMs);
        }
        if (store.size >= maxEntries) {
          const oldest = store.keys().next().value;
          if (oldest !== undefined) store.delete(oldest);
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
        if (rec.points.length > maxPointsPerCraft) {
          rec.points.splice(0, rec.points.length - maxPointsPerCraft);
        }
      }
      rec.updatedAt = nowMs;
      store.set(normKey, rec);
    },
    get(key) {
      const normKey = String(key || '')
        .trim()
        .toLowerCase();
      const rec = store.get(normKey);
      if (!rec) return [];
      if (now() - rec.updatedAt > ttlMs) {
        store.delete(normKey);
        return [];
      }
      return [...rec.points];
    },
    size() {
      return store.size;
    },
    clear() {
      store.clear();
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

function parseAdsbAircraftTrace(payload, sourceName) {
  const points = [];
  let callsign = '';
  const baseSec = toEpochSec(
    payload?.timestamp ?? payload?.now,
    Math.floor(Date.now() / 1000),
  );
  if (Array.isArray(payload?.trace)) {
    for (const row of payload.trace) {
      const pt = normalizeTrackPoint(row, sourceName, baseSec);
      if (pt) points.push(pt);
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
 * Create the authenticated `/api/oliv/tracks/*` middleware handling on-demand
 * aircraft takeoff trails (`/aircraft?icao24=...`) and vessel departure wakes
 * (`/vessel?mmsi=...`).
 */
const OPENSKY_OAUTH_TOKEN_URL =
  'https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token';

export function createCraftTracksMiddleware({
  env = () => process.env,
  fetchImpl = null,
  resolveOpenSkyToken = null,
  timeoutMs = TRACK_UPSTREAM_TIMEOUT_MS,
  now = () => Date.now(),
  maxEntries = TRACK_CACHE_MAX_ENTRIES,
  maxBytes = TRACK_CACHE_MAX_BYTES,
  ttlMs = TRACK_CACHE_TTL_MS,
  getFlightRollingTrack = null,
  getVesselRollingTrack = null,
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

  async function resolveActiveOpenSkyToken(currentEnv) {
    if (typeof resolveOpenSkyToken === 'function') {
      return resolveOpenSkyToken(currentEnv);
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
      const shared = await getOpenSkyToken();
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

    const signal = AbortSignal.timeout(timeoutMs);
    const res = await activeFetch(OPENSKY_OAUTH_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      signal,
      body: `grant_type=client_credentials&client_id=${encodeURIComponent(clientId)}&client_secret=${encodeURIComponent(clientSecret)}`,
    });
    if (!res.ok) {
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

  async function fetchAircraftHistory(icao24, currentEnv) {
    const tiersUsed = [];
    let callsign = '';
    const tier1Points = [];
    const tier2Points = [];

    // Tier 1: Authenticated OpenSky OAuth2 /api/tracks/all?icao24=<hex>&time=0
    const hasOpenSkyCreds = Boolean(
      sanitizeEnvSecret(currentEnv?.OPENSKY_CLIENT_ID) &&
      sanitizeEnvSecret(currentEnv?.OPENSKY_CLIENT_SECRET),
    );
    if (hasOpenSkyCreds || typeof resolveOpenSkyToken === 'function') {
      try {
        const token = await resolveActiveOpenSkyToken(currentEnv);
        if (token) {
          const signal = AbortSignal.timeout(timeoutMs);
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
            const raw = await readResponseJsonCapped(
              resp,
              MAX_UPSTREAM_TRACK_BYTES,
              signal,
            );
            if (raw?.callsign) callsign = String(raw.callsign).trim();
            if (Array.isArray(raw?.path)) {
              for (const row of raw.path) {
                const pt = normalizeTrackPoint(row, 'opensky');
                if (pt) tier1Points.push(pt);
              }
            }
            if (tier1Points.length > 0) {
              tiersUsed.push('opensky_oauth2_tracks');
            }
          } else {
            void resp.body?.cancel?.().catch?.(() => {});
          }
        }
      } catch {
        /* degrade smoothly to Tier 2 keyless fallback + rolling cache */
      }
    }

    // Tier 2: Keyless adsb.fi -> adsb.lol trace / state + bounded server rolling cache
    if (tier1Points.length < 2) {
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

    // Always fold in bounded rolling server cache points if available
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

    const merged = mergeChronologicalTrackPoints([tier1Points, tier2Points]);
    return {
      ok: true,
      kind: 'aircraft',
      icao24,
      callsign: callsign || null,
      tiersUsed,
      source: tiersUsed[0] || 'client_live_only',
      pointCount: merged.length,
      points: merged,
    };
  }

  async function fetchVesselHistory(mmsi, currentEnv) {
    const tiersUsed = [];
    let vesselName = '';
    let destination = '';
    const tier1Points = [];
    const tier2Points = [];

    // Tier 1: Open Waters REST vessel track history (authenticated with OPENWATERS_API_KEY when set)
    const apiKey = sanitizeEnvSecret(currentEnv?.OPENWATERS_API_KEY);
    const headers = {
      Accept: 'application/json',
      'User-Agent': OPENWATERS_USER_AGENT,
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    };
    const openWatersUrls = [
      `${OPENWATERS_VESSELS_URL}/${encodeURIComponent(mmsi)}/track`,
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
        if (!destination && parsed.destination)
          destination = parsed.destination;
        if (parsed.points.length > 0) {
          tier1Points.push(...parsed.points);
          tiersUsed.push(
            apiKey ? 'openwaters_rest_keyed' : 'openwaters_rest_keyless',
          );
          if (tier1Points.length >= 2) break;
        }
      } catch {
        /* degrade smoothly to bounded rolling AIS cache */
      }
    }

    // Tier 2: Bounded server rolling AIS cache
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

    const merged = mergeChronologicalTrackPoints([tier1Points, tier2Points]);
    return {
      ok: true,
      kind: 'vessel',
      mmsi,
      vesselName: vesselName || null,
      destination: destination || null,
      tiersUsed: [...new Set(tiersUsed)],
      source: tiersUsed[0] || 'client_live_only',
      pointCount: merged.length,
      points: merged,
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
      const cacheKey = `aircraft:${icao24}`;
      const hit = responseCache.get(cacheKey);
      if (hit) {
        return sendJson(res, 200, {
          ...hit,
          cacheStatus: 'HIT',
          cacheStats: responseCache.stats(),
        });
      }
      const result = await fetchAircraftHistory(icao24, currentEnv);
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
      const cacheKey = `vessel:${mmsi}`;
      const hit = responseCache.get(cacheKey);
      if (hit) {
        return sendJson(res, 200, {
          ...hit,
          cacheStatus: 'HIT',
          cacheStats: responseCache.stats(),
        });
      }
      const result = await fetchVesselHistory(mmsi, currentEnv);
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
      });
    }

    return next ? next() : sendJson(res, 404, { error: 'Not found' });
  });

  handler.getCacheStats = () => responseCache.stats();
  handler.clearCache = () => responseCache.clear();
  return handler;
}
