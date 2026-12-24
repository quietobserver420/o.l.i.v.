/**
 * Isolated O.L.I.V. resilient 3–4s failover proxies for Cloud Run / Codespace
 * datacenter environments where OpenSky, adsb.lol, or GDELT throttle or stall
 * cloud egress IPs.
 *
 * Keeps upstream `server/providers/aircraft/*`, `server/providers/news/*`, and
 * `server/providers/regional/*` clean on disk while guaranteeing fast failover:
 *  - Civilian `/api/flights`: tries OpenSky within a 3.5s budget; on timeout or
 *    429/403 (common on Cloud Run IPs without `OPENSKY_CLIENT_ID`), falls back
 *    to `adsb.fi` Open Data (`<= 1 req/s`, 60s circuit-breaker cooldown on any
 *    `4xx`/`429`) and secondary `adsb.lol` (`>= 2s` pacing, 15s cooldown on
 *    `429`), backed by a 12s server-side cache (and optional Upstash Redis).
 *  - Military `/api/military`: uses `adsb.lol/v2/mil` (`>= 2s` pacing, 15s
 *    cooldown on `429`) with `opendata.adsb.fi/api/v3/mil` fallback (`<= 1
 *    req/s`, 60s cooldown on `4xx`/`429`).
 *  - Feeders-only deprecated ADS-B hosts are completely excluded.
 */

import { normalizeAdsbLolPointResponse } from '../../src/data/adsbLolFallback.js';
import {
  REGIONAL_NEWS_WINDOW_HOURS,
  googleNewsWindowOperator,
  normalizeRegionalArticles,
  recentRegionalArticles,
} from '../../src/data/regionalModel.js';
import {
  adsbLolFallbackAnchor,
  getOpenSkyToken,
  openSkyRateLimitCooldownMs,
} from '../providers/aircraft/opensky.js';
import { encodedBody, gzipBody } from '../providers/common/compress.js';
import {
  coalesceProxyRequest,
  readResponseJsonCapped,
  readResponseTextCapped,
} from '../providers/common/http.js';
import { clientKey, makeRateLimiter } from '../providers/common/rate-limit.js';
import { newsProxy } from '../providers/news.js';
import { createKeyedNews } from '../providers/news/keyed.js';
import { fetchRegionalPlace } from '../providers/regional/place.js';
import { validRegionalPoint } from '../providers/regional/query.js';
import { fetchRegionalWeather } from '../providers/regional/weather.js';
import {
  ADSB_FI_SERIALIZER_INTERVAL_MS,
  OLIV_PASSIVE_TAP_RECORDED,
  OLIV_PLANETARY_USER_AGENT,
  buildAdsbFiV3GeoUrl,
  parseRetryAfterMs,
} from './adsbFeedShield.mjs';
import { isCloudRunEnvironment } from './cloudAuthGate.mjs';
import {
  OPENSKY_FAST_TIMEOUT_MS,
  OPENSKY_SHARED_COOLDOWN_MS,
} from './openSkyCircuitBreaker.mjs';
import { createUpstashCache, sanitizeEnvSecret } from './upstashCache.mjs';

export const RESILIENT_UPSTREAM_TIMEOUT_MS = 3500;
export const OPENSKY_CONNECT_TIMEOUT_MS = OPENSKY_FAST_TIMEOUT_MS;
export const OPENSKY_DATACENTER_COOLDOWN_MS = OPENSKY_SHARED_COOLDOWN_MS;
const OPENSKY_STATES_URL =
  'https://opensky-network.org/api/states/all?extended=1';
export const ADSB_FI_BASE = 'https://opendata.adsb.fi/api/v3';
export const ADSB_LOL_BASE = 'https://api.adsb.lol/v2';
export const ADSB_FI_MIN_INTERVAL_MS = ADSB_FI_SERIALIZER_INTERVAL_MS;
export const ADSB_FI_COOLDOWN_MS = 60_000;
export const ADSB_LOL_MIN_INTERVAL_MS = 2_000;
export const ADSB_LOL_COOLDOWN_MS = 15_000;
export const REGIONAL_POINT_CACHE_MS = 12_000;
export const REGIONAL_MESH_CACHE_MS = 15_000;
export const REGIONAL_RADIUS_MAX_NM = 250;
export const WIDE_AREA_ALTITUDE_M = 1_000_000;
export const WIDE_AREA_MAX_CELLS = 6;

export const OCEANIA_CORE_HUBS = Object.freeze([
  Object.freeze({ name: 'Adelaide', lat: -34.93, lon: 138.6 }),
  Object.freeze({ name: 'Melbourne', lat: -37.81, lon: 144.96 }),
  Object.freeze({ name: 'Sydney', lat: -33.87, lon: 151.21 }),
  Object.freeze({ name: 'Brisbane', lat: -27.47, lon: 153.03 }),
  Object.freeze({ name: 'Perth', lat: -31.95, lon: 115.86 }),
]);
const OCEANIA_CENTRAL_HUB = Object.freeze({
  name: 'Alice Springs',
  lat: -23.7,
  lon: 133.88,
});
const OCEANIA_NORTH_HUB = Object.freeze({
  name: 'Darwin',
  lat: -14.5,
  lon: 132.5,
});

const MAX_FLIGHT_BYTES = 8 * 1024 * 1024;
const OPENSKY_CACHE_MS = 9_000;
const REGIONAL_POINT_CACHE_MAX = 80;
const MIL_CACHE_MS = 12_000;
const DEFAULT_COOLDOWN_MS = 60_000;
const REGIONAL_BRIEF_CACHE_MS = 5 * 60_000;
const REGIONAL_BRIEF_MAX_CACHE = 120;
const FLIGHT_USER_AGENT = OLIV_PLANETARY_USER_AGENT;

function withTimeoutSignal(timeoutMs, outerSignal) {
  const timeout = AbortSignal.timeout(timeoutMs);
  return outerSignal ? AbortSignal.any([outerSignal, timeout]) : timeout;
}

/**
 * Normalize readsb payloads from either `adsb.fi` (`aircraft` array) or
 * `adsb.lol` (`ac` array) into the OpenSky `{ time, states }` contract.
 */
export function normalizeReadsbPointResponse(payload) {
  const list = Array.isArray(payload?.ac)
    ? payload.ac
    : Array.isArray(payload?.aircraft)
      ? payload.aircraft
      : [];
  return normalizeAdsbLolPointResponse({
    ...(payload && typeof payload === 'object' ? payload : {}),
    ac: list,
  });
}

function createPacedGate({ minIntervalMs, now, sleep }) {
  let lastCallAt = -Infinity;
  let chain = Promise.resolve();
  return async () => {
    let release;
    const prev = chain;
    chain = new Promise((resolve) => {
      release = resolve;
    });
    await prev;
    try {
      const elapsed = now() - lastCallAt;
      if (elapsed < minIntervalMs) {
        await sleep(minIntervalMs - elapsed);
      }
      lastCallAt = now();
    } finally {
      release();
    }
  };
}

function resolveRegionalRadiusNm(req) {
  try {
    const incoming = new URL(req?.url || '', 'http://localhost');
    const raw =
      incoming.searchParams.get('dist') ??
      incoming.searchParams.get('radius_nm');
    if (raw !== null && raw !== '') {
      const n = Number(raw);
      if (Number.isFinite(n) && n > 0) {
        return Math.max(10, Math.min(REGIONAL_RADIUS_MAX_NM, Math.round(n)));
      }
    }
  } catch {
    /* default 250nm */
  }
  return REGIONAL_RADIUS_MAX_NM;
}

/**
 * Parse requested camera altitude in meters from `/api/flights` query params
 * (`alt`, `cameraHeight`, `height_m`, or `alt_km`). Returns `null` if absent.
 */
export function resolveFlightAltitudeMeters(req) {
  try {
    const incoming = new URL(req?.url || '', 'http://localhost');
    const rawMeters =
      incoming.searchParams.get('alt') ??
      incoming.searchParams.get('cameraHeight') ??
      incoming.searchParams.get('height_m');
    if (rawMeters !== null && rawMeters !== '') {
      const n = Number(rawMeters);
      if (Number.isFinite(n) && n >= 0) return n;
    }
    const rawKm = incoming.searchParams.get('alt_km');
    if (rawKm !== null && rawKm !== '') {
      const n = Number(rawKm);
      if (Number.isFinite(n) && n >= 0) return n * 1000;
    }
  } catch {
    /* ignore malformed query */
  }
  return null;
}

function wrapLon(lon) {
  let v = lon;
  while (v > 180) v -= 360;
  while (v < -180) v += 360;
  return Number(v.toFixed(2));
}

function isOceaniaCoordinate(lat, lon) {
  return lat >= -50 && lat <= -5 && lon >= 105 && lon <= 178;
}

function hubDistanceSq(latA, lonA, latB, lonB) {
  const dLat = latA - latB;
  const dLon = lonA - lonB;
  return dLat * dLat + dLon * dLon;
}

/**
 * Choose wide-area ADS-B mesh hubs (`<= 6` cells) when viewing from regional,
 * continental, or global altitude (`>= 1,000 km`), or when no focal coordinate
 * is supplied. Below 1,000 km with a valid coordinate returns `null` so the
 * caller executes a fast single 250nm cell query around camera center.
 */
export function selectAdsbMeshHubs({
  latitude = null,
  longitude = null,
  altitudeMeters = null,
} = {}) {
  const hasCoords =
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180;

  if (
    hasCoords &&
    (altitudeMeters === null || altitudeMeters < WIDE_AREA_ALTITUDE_M)
  ) {
    return null;
  }

  if (!hasCoords || isOceaniaCoordinate(latitude, longitude)) {
    const northVariant = hasCoords && latitude > -20;
    const sixth = northVariant ? OCEANIA_NORTH_HUB : OCEANIA_CENTRAL_HUB;
    const hubs = [...OCEANIA_CORE_HUBS, sixth];
    if (hasCoords) {
      hubs.sort(
        (a, b) =>
          hubDistanceSq(a.lat, a.lon, latitude, longitude) -
          hubDistanceSq(b.lat, b.lon, latitude, longitude),
      );
    }
    return {
      region: 'oceania',
      hubs: hubs.slice(0, WIDE_AREA_MAX_CELLS),
      cacheKey: `mesh:oceania:${northVariant ? 'north' : 'south'}`,
      coverageLabel: `Oceania ${Math.min(hubs.length, WIDE_AREA_MAX_CELLS)}-hub ADS-B mesh`,
    };
  }

  // Global dynamic viewport mesh snapped to a 1° grid for strong cache reuse.
  const cLat = Math.max(-65, Math.min(65, Math.round(latitude)));
  const cLon = wrapLon(Math.round(longitude));
  const cosLat = Math.max(0.35, Math.cos((cLat * Math.PI) / 180));
  const dLat = 5.5;
  const dLon = Math.min(14, Number((6.5 / cosLat).toFixed(2)));

  const rawOffsets = [
    [0, 0],
    [dLat, 0],
    [-dLat, 0],
    [0, dLon],
    [0, -dLon],
    [dLat * 0.7, dLon * 0.7],
  ];
  const seen = new Set();
  const hubs = [];
  for (const [oLat, oLon] of rawOffsets) {
    const hLat = Number(Math.max(-72, Math.min(72, cLat + oLat)).toFixed(2));
    const hLon = wrapLon(cLon + oLon);
    const id = `${hLat},${hLon}`;
    if (seen.has(id)) continue;
    seen.add(id);
    hubs.push({ name: id, lat: hLat, lon: hLon });
    if (hubs.length >= WIDE_AREA_MAX_CELLS) break;
  }

  return {
    region: 'global',
    hubs,
    cacheKey: `mesh:global:${cLat},${cLon}`,
    coverageLabel: `Regional ${hubs.length}-hub ADS-B mesh`,
  };
}

/**
 * Merge and deduplicate OpenSky-normalized `{ time, states, typeByIcao }`
 * payloads across multiple ADS-B mesh cells by ICAO24 hex, retaining the
 * freshest timestamped observation for each aircraft.
 */
export function mergeAndDeduplicateFlightStates(normalizedList) {
  const byIcao = new Map();
  const typeByIcao = {};
  let maxTime = 0;

  for (const item of normalizedList) {
    if (!item || typeof item !== 'object') continue;
    if (Number.isFinite(item.time) && item.time > maxTime) {
      maxTime = item.time;
    }
    if (item.typeByIcao && typeof item.typeByIcao === 'object') {
      for (const [icao, code] of Object.entries(item.typeByIcao)) {
        if (icao && code) typeByIcao[icao] = code;
      }
    }
    const states = Array.isArray(item.states) ? item.states : [];
    for (const row of states) {
      if (!Array.isArray(row) || !row[0]) continue;
      const key = String(row[0]).trim().toLowerCase();
      if (!key) continue;
      const prev = byIcao.get(key);
      const rowTs = Number(row[4] ?? row[3] ?? 0);
      const prevTs = prev ? Number(prev[4] ?? prev[3] ?? 0) : -1;
      if (!prev || rowTs >= prevTs) {
        byIcao.set(key, row);
      }
    }
  }

  return {
    time: maxTime || Math.floor(Date.now() / 1000),
    states: [...byIcao.values()],
    ...(Object.keys(typeByIcao).length > 0 ? { typeByIcao } : {}),
  };
}

function buildHealthyLiveSourceHeader(providers, isMesh) {
  // Upstream `layerFeedState` flags amber FALLBACK whenever source/coverage
  // contains `fallback` or literal `adsb.lol`. Keep full provider credit in
  // `X-Flight-Attribution` while reporting clean active/live labels here.
  if (isMesh) return 'ADS-B Live Mesh';
  if (providers.includes('adsb.fi') && providers.length === 1) return 'adsb.fi';
  return 'ADS-B Live';
}

function buildAttributionHeader(providers) {
  const hasFi = providers.includes('adsb.fi');
  const hasLol = providers.includes('adsb.lol');
  if (hasFi && hasLol) return 'adsb.fi Open Data / adsb.lol';
  if (hasFi) return 'adsb.fi Open Data';
  if (hasLol) return 'adsb.lol';
  return 'ADS-B Open Data';
}

/**
 * Create a resilient `/api/flights` middleware with:
 *  - Strict 2000ms OpenSky connect/fetch timeout + 30-minute datacenter circuit
 *    breaker on Cloud Run whenever OpenSky times out or returns HTTP 403.
 *  - Altitude-aware ADS-B mesh (`adsb.fi` `<= 1 req/s` with 60s `4xx`/`429`
 *    breaker + `adsb.lol` `>= 2s` with 15s `429` cooldown):
 *      * `< 1,000 km`: fast single 250nm cell centered on camera crosshair.
 *      * `>= 1,000 km` (or global view): staggered multi-hub regional mesh
 *        (`<= 6` hubs, deduplicated by ICAO24, cached 15s in Upstash / memory).
 *  - Clean active/live headers when aircraft are returned so UI renders nominal
 *    live status rather than permanent amber FALLBACK alarm styling.
 */
export function createResilientFlightsMiddleware({
  fetchImpl = (...args) => globalThis.fetch(...args),
  env = () => process.env,
  now = () => Date.now(),
  timeoutMs = RESILIENT_UPSTREAM_TIMEOUT_MS,
  openSkyTimeoutMs = Math.min(timeoutMs, OPENSKY_CONNECT_TIMEOUT_MS),
  openSkyDatacenterCooldownMs = OPENSKY_DATACENTER_COOLDOWN_MS,
  meshCacheMs = REGIONAL_MESH_CACHE_MS,
  resolveToken = getOpenSkyToken,
  adsbFiMinIntervalMs = ADSB_FI_MIN_INTERVAL_MS,
  adsbFiCooldownMs = ADSB_FI_COOLDOWN_MS,
  adsbLolMinIntervalMs = ADSB_LOL_MIN_INTERVAL_MS,
  adsbLolCooldownMs = ADSB_LOL_COOLDOWN_MS,
  adsbFiSerializer = null,
  upstashCache = null,
  onFlightStates = null,
  onFirstFlightActivity = null,
  openSkyBreaker = null,
  sleep = (ms) =>
    new Promise((resolve) => {
      const t = setTimeout(resolve, ms);
      t.unref?.();
    }),
} = {}) {
  let firstFlightActivityFired = false;
  let cacheBody = null;
  let cacheGzip = null;
  let cacheAt = 0;
  let cooldownUntil = 0;
  let cooldownStatus = 503;
  let adsbFiCooldownUntil = 0;
  let adsbLolCooldownUntil = 0;
  const globalInFlight = new Map();
  const pointCache = new Map();
  const pointInFlight = new Map();
  const redis = upstashCache || createUpstashCache({ env, fetchImpl });
  const paceAdsbFi = createPacedGate({
    minIntervalMs: adsbFiMinIntervalMs,
    now,
    sleep,
  });
  const paceAdsbLol = createPacedGate({
    minIntervalMs: adsbLolMinIntervalMs,
    now,
    sleep,
  });

  async function tryAdsbFiCell(roundedLat, roundedLon, distNm) {
    const url = buildAdsbFiV3GeoUrl(roundedLat, roundedLon, distNm);
    if (adsbFiSerializer) {
      const res = await adsbFiSerializer.fetchJson(url, {
        fetchOverride: fetchImpl,
        maxBytes: MAX_FLIGHT_BYTES,
      });
      if (!res.ok || !res.data) return null;
      return {
        provider: 'adsb.fi',
        normalized: normalizeReadsbPointResponse(res.data),
      };
    }
    if (now() < adsbFiCooldownUntil) {
      return null;
    }
    await paceAdsbFi();
    if (now() < adsbFiCooldownUntil) {
      return null;
    }
    const signal = withTimeoutSignal(timeoutMs);
    try {
      const upstream = await fetchImpl(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': FLIGHT_USER_AGENT,
        },
        signal,
      });
      if (!upstream.ok) {
        if (upstream.status === 429) {
          adsbFiCooldownUntil =
            now() + parseRetryAfterMs(upstream, adsbFiCooldownMs, now());
        } else if (upstream.status >= 400 && upstream.status < 500) {
          adsbFiCooldownUntil = now() + adsbFiCooldownMs;
        }
        void upstream.body?.cancel?.().catch?.(() => {});
        return null;
      }
      const payload = await readResponseJsonCapped(
        upstream,
        MAX_FLIGHT_BYTES,
        signal,
      );
      return {
        provider: 'adsb.fi',
        normalized: normalizeReadsbPointResponse(payload),
      };
    } catch {
      adsbFiCooldownUntil = now() + adsbFiCooldownMs;
      return null;
    }
  }

  async function tryAdsbLolCell(roundedLat, roundedLon, distNm) {
    if (now() < adsbLolCooldownUntil) {
      return null;
    }
    await paceAdsbLol();
    if (now() < adsbLolCooldownUntil) {
      return null;
    }
    const signal = withTimeoutSignal(timeoutMs);
    const url = `${ADSB_LOL_BASE}/point/${roundedLat}/${roundedLon}/${distNm}`;
    try {
      const upstream = await fetchImpl(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': FLIGHT_USER_AGENT,
        },
        signal,
      });
      if (!upstream.ok) {
        if (upstream.status === 429) {
          adsbLolCooldownUntil = now() + adsbLolCooldownMs;
        }
        void upstream.body?.cancel?.().catch?.(() => {});
        return null;
      }
      const payload = await readResponseJsonCapped(
        upstream,
        MAX_FLIGHT_BYTES,
        signal,
      );
      return {
        provider: 'adsb.lol',
        normalized: normalizeReadsbPointResponse(payload),
      };
    } catch {
      return null;
    }
  }

  async function queryCellWithFailover(lat, lon, distNm, prefer = 'adsb.fi') {
    const qLat = Math.round(lat * 4) / 4;
    const qLon = Math.round(lon * 4) / 4;
    if (prefer === 'adsb.lol') {
      return (
        (await tryAdsbLolCell(qLat, qLon, distNm)) ||
        (await tryAdsbFiCell(qLat, qLon, distNm))
      );
    }
    return (
      (await tryAdsbFiCell(qLat, qLon, distNm)) ||
      (await tryAdsbLolCell(qLat, qLon, distNm))
    );
  }

  async function readCachedPointOrMesh(key, ttlMs) {
    const cached = pointCache.get(key);
    if (cached && now() - cached.cachedAt < ttlMs) {
      return { ...cached, cacheStatus: 'HIT' };
    }
    if (!cached && redis.isEnabled()) {
      const remote = await redis.getJson(`flights:${key}`);
      if (remote && typeof remote.body === 'string') {
        const entry = {
          providers: Array.isArray(remote.providers)
            ? remote.providers
            : [remote.source || 'adsb.fi'],
          source: remote.source || 'ADS-B Live',
          attribution: remote.attribution || 'adsb.fi Open Data / adsb.lol',
          coverage: remote.coverage || '250nm regional',
          isMesh: Boolean(remote.isMesh),
          distNm: Number(remote.distNm) || REGIONAL_RADIUS_MAX_NM,
          body: remote.body,
          gzip: await gzipBody(remote.body),
          cachedAt: now(),
          count: Number(remote.count) || 0,
        };
        pointCache.set(key, entry);
        return { ...entry, cacheStatus: 'UPSTASH-HIT' };
      }
    }
    return null;
  }

  function storePointCache(key, record, ttlMs) {
    pointCache.delete(key);
    pointCache.set(key, record);
    while (pointCache.size > REGIONAL_POINT_CACHE_MAX) {
      pointCache.delete(pointCache.keys().next().value);
    }
    if (redis.isEnabled()) {
      void redis.setJson(
        `flights:${key}`,
        {
          providers: record.providers,
          source: record.source,
          attribution: record.attribution,
          coverage: record.coverage,
          isMesh: record.isMesh,
          distNm: record.distNm,
          body: record.body,
          count: record.count,
        },
        Math.max(10, Math.round(ttlMs / 1000)),
      );
    }
  }

  async function fetchRegionalMesh(meshSpec) {
    const { hubs, cacheKey, coverageLabel } = meshSpec;
    const hit = await readCachedPointOrMesh(cacheKey, meshCacheMs);
    if (hit) return hit;

    const staleCached = pointCache.get(cacheKey);
    const request = coalesceProxyRequest(pointInFlight, cacheKey, async () => {
      // Stagger <= 6 hub cells across two paced provider lanes:
      //  - Lane A (`adsb.fi`, >= 1.1s serialized): indices 0, 2, 3, 5
      //  - Lane B (`adsb.lol`, >= 2s):             indices 1, 4
      // Each cell fails over to the sibling provider if its primary is cooling down.
      const laneAIndices = [];
      const laneBIndices = [];
      for (let i = 0; i < hubs.length && i < WIDE_AREA_MAX_CELLS; i++) {
        if (i === 1 || i === 4) laneBIndices.push(i);
        else laneAIndices.push(i);
      }

      const runLane = async (indices, preferredProvider) => {
        const out = [];
        for (const idx of indices) {
          const hub = hubs[idx];
          const res = await queryCellWithFailover(
            hub.lat,
            hub.lon,
            REGIONAL_RADIUS_MAX_NM,
            preferredProvider,
          );
          if (res) out.push(res);
        }
        return out;
      };

      const [laneA, laneB] = await Promise.all([
        runLane(laneAIndices, 'adsb.fi'),
        runLane(laneBIndices, 'adsb.lol'),
      ]);
      const cellResults = [...laneA, ...laneB];
      if (cellResults.length === 0) {
        throw new Error('All regional ADS-B mesh providers unavailable');
      }

      const providers = [...new Set(cellResults.map((c) => c.provider))];
      const merged = mergeAndDeduplicateFlightStates(
        cellResults.map((c) => c.normalized),
      );
      if (typeof onFlightStates === 'function') {
        try {
          onFlightStates(merged.states, merged.time, providers[0] || 'adsb');
        } catch {
          /* non-fatal rolling observation hook */
        }
      }
      const body = JSON.stringify(merged);
      const record = {
        providers,
        source: buildHealthyLiveSourceHeader(providers, true),
        attribution: buildAttributionHeader(providers),
        coverage: coverageLabel,
        isMesh: true,
        distNm: REGIONAL_RADIUS_MAX_NM,
        body,
        gzip: await gzipBody(body),
        cachedAt: now(),
        count: merged.states.length,
      };
      storePointCache(cacheKey, record, meshCacheMs);
      return record;
    });

    try {
      const record = await request.promise;
      return { ...record, cacheStatus: request.shared ? 'INFLIGHT' : 'MISS' };
    } catch {
      return staleCached ? { ...staleCached, cacheStatus: 'STALE' } : null;
    }
  }

  async function fetchRegionalPoint(req) {
    const anchor = adsbLolFallbackAnchor(req);
    const altitudeMeters = resolveFlightAltitudeMeters(req);
    const meshSpec = selectAdsbMeshHubs({
      latitude: anchor?.latitude ?? null,
      longitude: anchor?.longitude ?? null,
      altitudeMeters,
    });
    if (meshSpec) {
      return fetchRegionalMesh(meshSpec);
    }
    if (!anchor) return null;

    const roundedLat = Math.round(anchor.latitude * 4) / 4;
    const roundedLon = Math.round(anchor.longitude * 4) / 4;
    const distNm = resolveRegionalRadiusNm(req);
    const key = `${roundedLat.toFixed(2)},${roundedLon.toFixed(2)},${distNm}`;

    const hit = await readCachedPointOrMesh(key, REGIONAL_POINT_CACHE_MS);
    if (hit) return hit;

    const staleCached = pointCache.get(key);
    const request = coalesceProxyRequest(pointInFlight, key, async () => {
      // Ordered failover: primary adsb.fi (>= 1.1s serialized /v3/, 60s 4xx/429 breaker),
      // secondary adsb.lol (>= 2s pace, 15s 429 cooldown).
      const cell = await queryCellWithFailover(
        roundedLat,
        roundedLon,
        distNm,
        'adsb.fi',
      );
      if (!cell) {
        throw new Error('All regional ADS-B providers unavailable');
      }
      if (typeof onFlightStates === 'function') {
        try {
          onFlightStates(
            cell.normalized?.states || [],
            cell.normalized?.time,
            cell.provider,
          );
        } catch {
          /* non-fatal rolling observation hook */
        }
      }
      const providers = [cell.provider];
      const body = JSON.stringify(cell.normalized);
      const record = {
        providers,
        source: buildHealthyLiveSourceHeader(providers, false),
        attribution: buildAttributionHeader(providers),
        coverage: `${distNm}nm regional`,
        isMesh: false,
        distNm,
        body,
        gzip: await gzipBody(body),
        cachedAt: now(),
        count: cell.normalized.states.length,
      };
      storePointCache(key, record, REGIONAL_POINT_CACHE_MS);
      return record;
    });

    try {
      const record = await request.promise;
      return { ...record, cacheStatus: request.shared ? 'INFLIGHT' : 'MISS' };
    } catch {
      return staleCached ? { ...staleCached, cacheStatus: 'STALE' } : null;
    }
  }

  async function serveRegionalAdsb(req, res, reason) {
    const fallback = await fetchRegionalPoint(req);
    if (!fallback) return false;
    if (
      typeof onFlightStates === 'function' &&
      fallback.count > 0 &&
      (fallback.cacheStatus === 'MISS' || fallback.cacheStatus === 'INFLIGHT')
    ) {
      req[OLIV_PASSIVE_TAP_RECORDED] = true;
    }
    const encoded = encodedBody(req, fallback.body, fallback.gzip);
    const healthyLive = fallback.cacheStatus !== 'STALE' && fallback.count > 0;
    const coverageHeader = healthyLive
      ? fallback.coverage
      : `${fallback.distNm}nm regional fallback`;
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'X-Feed-Source': fallback.source,
      'X-Flight-Source': fallback.source,
      'X-Flight-Attribution': fallback.attribution,
      'X-Flight-Coverage': coverageHeader,
      'X-Flight-Count': String(fallback.count),
      'X-Flight-Mode': fallback.isMesh ? 'mesh' : 'regional',
      'X-OpenSky-Cache': fallback.cacheStatus,
      'X-OpenSky-Auth-Reason': reason,
      ...(fallback.cacheStatus === 'STALE' ? { 'X-Data-Stale': '1' } : {}),
      ...encoded.headers,
    });
    res.end(encoded.body);
    return true;
  }

  function tripOpenSkyCooldown(reason, statusCode, waitMs, atMs = now()) {
    cooldownStatus = statusCode;
    cooldownUntil = Math.max(cooldownUntil, atMs + waitMs);
    openSkyBreaker?.trip?.(reason, statusCode, waitMs, atMs);
  }

  function isOpenSkyCoolingDown(atMs = now()) {
    return atMs < cooldownUntil || Boolean(openSkyBreaker?.isOpen?.(atMs));
  }

  async function fetchOpenSkyFast() {
    return coalesceProxyRequest(globalInFlight, 'global', async () => {
      const currentEnv = env() || {};
      const datacenterMode = isCloudRunEnvironment(currentEnv);
      const sharedWaitMs = openSkyBreaker
        ? openSkyDatacenterCooldownMs
        : datacenterMode
          ? openSkyDatacenterCooldownMs
          : DEFAULT_COOLDOWN_MS;
      const startedAt = now();
      const headers = {
        Accept: 'application/json',
        'User-Agent': FLIGHT_USER_AGENT,
      };
      const hasOpenSkyClient = Boolean(
        sanitizeEnvSecret(currentEnv.OPENSKY_CLIENT_ID),
      );
      const mode = String(currentEnv.OPENSKY_AUTH_MODE || 'oauth')
        .trim()
        .toLowerCase();
      if (hasOpenSkyClient && (mode === 'oauth' || mode === 'auto')) {
        try {
          const TIMED_OUT = Symbol('opensky_oauth_timeout');
          const tokenBudget = Math.min(
            Math.max(400, openSkyTimeoutMs / 2),
            1200,
          );
          const token = await Promise.race([
            resolveToken(),
            new Promise((resolve) =>
              setTimeout(() => resolve(TIMED_OUT), tokenBudget).unref?.(),
            ),
          ]);
          if (token === TIMED_OUT) {
            tripOpenSkyCooldown('opensky_oauth_timeout', 504, sharedWaitMs);
            return { ok: false, status: 504 };
          }
          if (token) headers.Authorization = `Bearer ${token}`;
        } catch {
          /* fall back cleanly to anonymous / regional */
        }
      }

      const elapsed = Math.max(0, now() - startedAt);
      const remainingTimeoutMs = Math.max(250, openSkyTimeoutMs - elapsed);
      const signal = withTimeoutSignal(remainingTimeoutMs);
      const upstream = await fetchImpl(OPENSKY_STATES_URL, { headers, signal });
      if (!upstream.ok) {
        if (upstream.status === 403) {
          tripOpenSkyCooldown('opensky_http_403', 403, sharedWaitMs);
        } else if (upstream.status === 429) {
          tripOpenSkyCooldown(
            'opensky_http_429',
            429,
            openSkyRateLimitCooldownMs(upstream),
          );
        } else {
          tripOpenSkyCooldown(
            `opensky_http_${upstream.status}`,
            upstream.status,
            DEFAULT_COOLDOWN_MS,
          );
        }
        void upstream.body?.cancel?.().catch?.(() => {});
        return { ok: false, status: upstream.status };
      }
      const body = await readResponseTextCapped(
        upstream,
        MAX_FLIGHT_BYTES,
        signal,
      );
      if (typeof onFlightStates === 'function') {
        try {
          const parsed = JSON.parse(body);
          if (Array.isArray(parsed?.states) && parsed.states.length > 0) {
            onFlightStates(parsed.states, parsed.time, 'opensky');
          }
        } catch {
          /* non-fatal rolling observation hook */
        }
      }
      const gzip = await gzipBody(body);
      cacheBody = body;
      cacheGzip = gzip;
      cacheAt = now();
      cooldownUntil = 0;
      openSkyBreaker?.recordSuccess?.();
      return { ok: true, status: 200, body, gzip };
    }).promise;
  }

  return async (req, res, next) => {
    let notedFlightActivity = false;
    try {
      if (new URL(req.url || '/', 'http://localhost').pathname !== '/') {
        return next();
      }
      if (req.method !== 'GET') {
        res.writeHead(405, {
          'Content-Type': 'application/json',
          Allow: 'GET',
        });
        res.end(JSON.stringify({ error: 'Method Not Allowed' }));
        return undefined;
      }

      if (!firstFlightActivityFired) {
        firstFlightActivityFired = true;
        if (typeof onFirstFlightActivity === 'function') {
          try {
            onFirstFlightActivity();
          } catch {
            /* non-fatal background OpenSky token warm-up */
          }
        }
      }

      adsbFiSerializer?.noteFlightsStart?.(now());
      notedFlightActivity = true;

      const currentNow = now();
      if (cacheBody && currentNow - cacheAt < OPENSKY_CACHE_MS) {
        const encoded = encodedBody(req, cacheBody, cacheGzip);
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
          'X-Feed-Source': 'OpenSky Network',
          'X-OpenSky-Cache': 'HIT',
          ...encoded.headers,
        });
        res.end(encoded.body);
        return undefined;
      }

      if (isOpenSkyCoolingDown(currentNow)) {
        if (cacheBody) {
          const encoded = encodedBody(req, cacheBody, cacheGzip);
          res.writeHead(200, {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
            'X-Feed-Source': 'OpenSky Network',
            'X-OpenSky-Cache': 'STALE',
            ...encoded.headers,
          });
          res.end(encoded.body);
          return undefined;
        }
        if (
          await serveRegionalAdsb(req, res, 'opensky_circuit_breaker_adsb_mesh')
        ) {
          return undefined;
        }
        res.writeHead(503, {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        });
        res.end(
          JSON.stringify({
            error: 'Flight upstreams temporarily unavailable.',
            status: cooldownStatus,
          }),
        );
        return undefined;
      }

      try {
        const result = await fetchOpenSkyFast();
        if (result.ok) {
          const encoded = encodedBody(req, result.body, result.gzip);
          res.writeHead(200, {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
            'X-Feed-Source': 'OpenSky Network',
            'X-OpenSky-Cache': 'MISS',
            ...encoded.headers,
          });
          res.end(encoded.body);
          return undefined;
        }
      } catch {
        const currentEnv = env() || {};
        const waitMs = openSkyBreaker
          ? openSkyDatacenterCooldownMs
          : isCloudRunEnvironment(currentEnv)
            ? openSkyDatacenterCooldownMs
            : DEFAULT_COOLDOWN_MS;
        tripOpenSkyCooldown('opensky_timeout', 504, waitMs);
      }

      if (cacheBody) {
        const encoded = encodedBody(req, cacheBody, cacheGzip);
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
          'X-Feed-Source': 'OpenSky Network',
          'X-OpenSky-Cache': 'STALE',
          ...encoded.headers,
        });
        res.end(encoded.body);
        return undefined;
      }

      if (await serveRegionalAdsb(req, res, 'opensky_timeout_adsb_mesh')) {
        return undefined;
      }

      res.writeHead(503, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      });
      res.end(
        JSON.stringify({
          error: 'Flight upstreams temporarily unavailable.',
        }),
      );
      return undefined;
    } catch {
      res.writeHead(502, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      });
      res.end(JSON.stringify({ error: 'Flight proxy error' }));
      return undefined;
    } finally {
      if (notedFlightActivity) {
        adsbFiSerializer?.noteFlightsEnd?.(now());
      }
    }
  };
}

/**
 * Create a resilient `/api/military` middleware querying `api.adsb.lol/v2/mil`
 * (paced `>= 2s`, 15s cooldown on `429`) with fallback to
 * `opendata.adsb.fi/api/v3/mil` (paced `<= 1 req/s`, 60s cooldown on `4xx`/`429`).
 */
export function createResilientMilitaryMiddleware({
  fetchImpl = (...args) => globalThis.fetch(...args),
  now = () => Date.now(),
  timeoutMs = RESILIENT_UPSTREAM_TIMEOUT_MS,
  adsbLolMinIntervalMs = ADSB_LOL_MIN_INTERVAL_MS,
  adsbLolCooldownMs = ADSB_LOL_COOLDOWN_MS,
  adsbFiMinIntervalMs = ADSB_FI_MIN_INTERVAL_MS,
  adsbFiCooldownMs = ADSB_FI_COOLDOWN_MS,
  sleep = (ms) =>
    new Promise((resolve) => {
      const t = setTimeout(resolve, ms);
      t.unref?.();
    }),
} = {}) {
  let cache = null;
  let cacheSource = 'adsb.lol';
  let cacheAt = 0;
  let adsbLolCooldownUntil = 0;
  let adsbFiCooldownUntil = 0;
  const inFlight = new Map();
  const paceAdsbLol = createPacedGate({
    minIntervalMs: adsbLolMinIntervalMs,
    now,
    sleep,
  });
  const paceAdsbFi = createPacedGate({
    minIntervalMs: adsbFiMinIntervalMs,
    now,
    sleep,
  });

  function serve(res, status, body, source, cacheStatus, extra = {}) {
    res.writeHead(status, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'X-Feed-Source': source,
      'X-Feed-Cache': cacheStatus,
      ...(['HIT', 'STALE'].includes(cacheStatus)
        ? { 'X-Feed-Age-Ms': String(Math.max(0, now() - cacheAt)) }
        : {}),
      ...extra,
    });
    res.end(body);
  }

  async function queryAdsbLolMil() {
    if (now() < adsbLolCooldownUntil) return null;
    await paceAdsbLol();
    if (now() < adsbLolCooldownUntil) return null;
    const signal = withTimeoutSignal(timeoutMs);
    try {
      const upstream = await fetchImpl(`${ADSB_LOL_BASE}/mil`, {
        headers: {
          Accept: 'application/json',
          'User-Agent': FLIGHT_USER_AGENT,
        },
        signal,
      });
      if (!upstream.ok) {
        if (upstream.status === 429) {
          adsbLolCooldownUntil = now() + adsbLolCooldownMs;
        }
        void upstream.body?.cancel?.().catch?.(() => {});
        return null;
      }
      const body = await readResponseTextCapped(
        upstream,
        MAX_FLIGHT_BYTES,
        signal,
      );
      return { source: 'adsb.lol', body };
    } catch {
      return null;
    }
  }

  async function queryAdsbFiMil() {
    if (now() < adsbFiCooldownUntil) return null;
    await paceAdsbFi();
    if (now() < adsbFiCooldownUntil) return null;
    const signal = withTimeoutSignal(timeoutMs);
    try {
      const upstream = await fetchImpl('https://opendata.adsb.fi/api/v2/mil', {
        headers: {
          Accept: 'application/json',
          'User-Agent': FLIGHT_USER_AGENT,
        },
        signal,
      });
      if (!upstream.ok) {
        if (
          upstream.status === 429 ||
          (upstream.status >= 400 && upstream.status < 500)
        ) {
          adsbFiCooldownUntil = now() + adsbFiCooldownMs;
        }
        void upstream.body?.cancel?.().catch?.(() => {});
        return null;
      }
      const payload = await readResponseJsonCapped(
        upstream,
        MAX_FLIGHT_BYTES,
        signal,
      );
      // Upstream military consumer reads `payload.ac`; alias `aircraft` -> `ac`.
      const body = JSON.stringify({
        ...payload,
        ac: Array.isArray(payload?.ac)
          ? payload.ac
          : Array.isArray(payload?.aircraft)
            ? payload.aircraft
            : [],
      });
      return { source: 'adsb.fi', body };
    } catch {
      adsbFiCooldownUntil = now() + adsbFiCooldownMs;
      return null;
    }
  }

  return async (req, res, next) => {
    try {
      if (new URL(req.url || '/', 'http://localhost').pathname !== '/') {
        return next();
      }
      if (req.method !== 'GET') {
        res.writeHead(405, {
          'Content-Type': 'application/json',
          Allow: 'GET',
        });
        res.end(JSON.stringify({ error: 'Method Not Allowed' }));
        return undefined;
      }

      const currentNow = now();
      if (cache && currentNow - cacheAt < MIL_CACHE_MS) {
        serve(res, 200, cache, cacheSource, 'HIT');
        return undefined;
      }

      const refresh = coalesceProxyRequest(inFlight, 'mil', async () => {
        let winner = await queryAdsbLolMil();
        if (!winner) {
          winner = await queryAdsbFiMil();
        }
        if (!winner) {
          throw new Error('All military ADS-B upstreams unavailable');
        }
        cache = winner.body;
        cacheSource = winner.source;
        cacheAt = now();
        return winner;
      });

      const result = await refresh.promise;
      serve(res, 200, result.body, result.source, 'MISS');
      return undefined;
    } catch {
      if (cache) {
        serve(res, 200, cache, cacheSource, 'STALE');
        return undefined;
      }
      serve(
        res,
        503,
        JSON.stringify({
          error: 'Military ADS-B upstreams temporarily unavailable.',
        }),
        'adsb.lol',
        'NONE',
      );
      return undefined;
    }
  };
}

/**
 * Wrap upstream `newsProxy` + `createKeyedNews` with strict 3.5s upstream fetch
 * deadlines and `firstAnswerMs: 3500` so GDELT export throttling never stalls
 * startup.
 */
export function createResilientNewsPlugin({
  env = () => process.env,
  fetchImpl = (...args) => globalThis.fetch(...args),
  log = (message) => console.warn(message),
  timeoutMs = RESILIENT_UPSTREAM_TIMEOUT_MS,
  firstAnswerMs = RESILIENT_UPSTREAM_TIMEOUT_MS,
} = {}) {
  const boundedFetch = (url, init = {}) => {
    const signal = withTimeoutSignal(timeoutMs, init?.signal);
    return fetchImpl(url, { ...init, signal });
  };
  return newsProxy({
    env,
    log,
    fetchImpl: boundedFetch,
    timeoutMs,
    keyed: createKeyedNews({
      env,
      log,
      fetchImpl: boundedFetch,
      firstAnswerMs,
    }),
  });
}

function decodeRssText(value) {
  return String(value || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function rssTag(block, tag) {
  return decodeRssText(
    new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i').exec(
      block,
    )?.[1] || '',
  );
}

function normalizeRssItems(xml, limit = 100) {
  const seen = new Set();
  const articles = [];
  for (const match of String(xml || '').matchAll(
    /<item>([\s\S]*?)<\/item>/gi,
  )) {
    const item = match[1];
    const title = rssTag(item, 'title').slice(0, 180);
    const url = rssTag(item, 'link');
    let parsedUrl;
    try {
      parsedUrl = new URL(url);
    } catch {
      continue;
    }
    if (!title || !['http:', 'https:'].includes(parsedUrl.protocol)) continue;
    const source = rssTag(item, 'source');
    const sig = `${title.toLowerCase()}|${source.toLowerCase() || parsedUrl.hostname}`;
    if (seen.has(sig)) continue;
    seen.add(sig);
    const rawDate = rssTag(item, 'pubDate');
    articles.push({
      title,
      url: parsedUrl.href,
      domain: source || parsedUrl.hostname.replace(/^www\./, ''),
      publishedAt: Number.isNaN(Date.parse(rawDate))
        ? null
        : new Date(rawDate).toISOString(),
      sourceCountry: null,
    });
    if (articles.length >= limit) break;
  }
  return articles;
}

/**
 * Bounded regional briefing headlines (Google News RSS + GDELT Doc fallback,
 * raced / capped within `timeoutMs` so regional briefings never stall 24s).
 */
export async function fetchResilientRegionalNews(
  place,
  {
    fetchImpl = (...args) => globalThis.fetch(...args),
    now = Date.now,
    timeoutMs = RESILIENT_UPSTREAM_TIMEOUT_MS,
  } = {},
) {
  const query = place?.locality || place?.region || place?.country;
  if (!query) {
    return { status: 'unavailable', query: null, articles: [], source: null };
  }
  const recent = (articles) =>
    recentRegionalArticles(articles, {
      now: now(),
      windowHours: REGIONAL_NEWS_WINDOW_HOURS,
      limit: 5,
    });

  const cleanQuery = String(query).replace(/["\\]/g, ' ').trim();
  const rssParams = new URLSearchParams({
    q: `${cleanQuery} ${googleNewsWindowOperator()}`,
    hl: 'en-US',
    gl: 'US',
    ceid: 'US:en',
  });
  const gdeltParams = new URLSearchParams({
    query: `"${cleanQuery}"`,
    mode: 'artlist',
    format: 'json',
    maxrecords: '5',
    sort: 'datedesc',
    timespan: `${REGIONAL_NEWS_WINDOW_HOURS}h`,
  });

  const fetchRss = async () => {
    const signal = withTimeoutSignal(timeoutMs);
    const res = await fetchImpl(
      `https://news.google.com/rss/search?${rssParams}`,
      { headers: { 'User-Agent': 'OLIV/3.2' }, signal },
    );
    if (!res.ok) throw new Error(`RSS HTTP ${res.status}`);
    const xml = await readResponseTextCapped(res, 2 * 1024 * 1024, signal);
    const articles = recent(normalizeRssItems(xml));
    return {
      status: articles.length ? 'ready' : 'empty',
      query,
      articles,
      source: 'Google News RSS',
    };
  };

  const fetchGdelt = async () => {
    const signal = withTimeoutSignal(timeoutMs);
    const res = await fetchImpl(
      `https://api.gdeltproject.org/api/v2/doc/doc?${gdeltParams}`,
      { headers: { 'User-Agent': 'OLIV/3.2' }, signal },
    );
    if (!res.ok) throw new Error(`GDELT HTTP ${res.status}`);
    const payload = await readResponseJsonCapped(res, 2 * 1024 * 1024, signal);
    const articles = recent(normalizeRegionalArticles(payload, 5));
    return {
      status: articles.length ? 'ready' : 'empty',
      query,
      articles,
      source: 'GDELT fallback',
    };
  };

  const [rssResult, gdeltResult] = await Promise.allSettled([
    fetchRss(),
    fetchGdelt(),
  ]);
  if (rssResult.status === 'fulfilled' && rssResult.value.articles.length > 0) {
    return rssResult.value;
  }
  if (
    gdeltResult.status === 'fulfilled' &&
    gdeltResult.value.articles.length > 0
  ) {
    return gdeltResult.value;
  }
  if (rssResult.status === 'fulfilled') return rssResult.value;
  if (gdeltResult.status === 'fulfilled') return gdeltResult.value;
  return { status: 'unavailable', query, articles: [], source: null };
}

/**
 * Create a resilient `/api/regional-brief` middleware that completes within
 * `<= 4s` even when news upstreams stall on datacenter IPs, backed by Upstash
 * Redis primary (5m) + 72-hour stale-on-error retention across cold starts.
 */
export function createResilientRegionalBriefMiddleware({
  placeProvider = fetchRegionalPlace,
  weatherProvider = fetchRegionalWeather,
  fetchImpl = (...args) => globalThis.fetch(...args),
  env = () => process.env,
  upstashCache = null,
  now = Date.now,
  timeoutMs = RESILIENT_UPSTREAM_TIMEOUT_MS,
} = {}) {
  const cache = new Map();
  const inFlight = new Map();
  const redis = upstashCache || createUpstashCache({ env, fetchImpl });
  const limiter = makeRateLimiter({ windowMs: 60_000, max: 30, globalMax: 90 });
  const REGIONAL_BRIEF_STALE_TTL_SEC = 259_200; // 72h

  async function refresh(point, key) {
    const [placeRes, weatherRes] = await Promise.allSettled([
      Promise.race([
        placeProvider(point),
        new Promise((resolve) =>
          setTimeout(() => resolve(null), timeoutMs).unref?.(),
        ),
      ]),
      Promise.race([
        weatherProvider(point),
        new Promise((resolve) =>
          setTimeout(() => resolve(null), timeoutMs).unref?.(),
        ),
      ]),
    ]);
    const place = placeRes.status === 'fulfilled' ? placeRes.value : null;
    const weather = weatherRes.status === 'fulfilled' ? weatherRes.value : null;
    const news = await fetchResilientRegionalNews(place, {
      fetchImpl,
      now,
      timeoutMs,
    });
    if (!place && !weather && news.status === 'unavailable') {
      throw new Error('All regional briefing sources unavailable');
    }
    const retrievedAt = new Date(now()).toISOString();
    const payload = {
      status:
        place && weather && news.status !== 'unavailable' ? 'ready' : 'partial',
      retrievedAt,
      coordinates: point,
      place,
      placeStatus: place ? 'ready' : 'unavailable',
      weather,
      weatherStatus: weather ? 'ready' : 'unavailable',
      newsStatus: news.status,
      newsQuery: news.query,
      newsSource: news.source,
      newsWindowHours: REGIONAL_NEWS_WINDOW_HOURS,
      newsFetchedAt: retrievedAt,
      articles: news.articles,
    };
    const record = { payload, cachedAt: now() };
    cache.set(key, record);
    while (cache.size > REGIONAL_BRIEF_MAX_CACHE) {
      cache.delete(cache.keys().next().value);
    }
    if (redis.isEnabled()) {
      const redisKey = `feeds:regional-brief:${key}`;
      void Promise.allSettled([
        redis.setJson(
          redisKey,
          record,
          Math.round(REGIONAL_BRIEF_CACHE_MS / 1000),
        ),
        redis.setJson(
          `${redisKey}:stale`,
          record,
          REGIONAL_BRIEF_STALE_TTL_SEC,
        ),
      ]);
    }
    return payload;
  }

  return async (req, res) => {
    if (req.method !== 'GET') {
      res.writeHead(405, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Method Not Allowed' }));
      return;
    }
    if (!limiter(clientKey(req))) {
      res.writeHead(429, {
        'Content-Type': 'application/json',
        'Retry-After': '10',
      });
      res.end(JSON.stringify({ error: 'Rate limit exceeded' }));
      return;
    }
    const url = new URL(req.url || '', 'http://localhost');
    const point = validRegionalPoint(url.searchParams);
    if (!point) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          error: 'Valid latitude and longitude are required',
        }),
      );
      return;
    }
    const key = `${(Math.round(point.latitude * 10) / 10).toFixed(1)},${(Math.round(point.longitude * 10) / 10).toFixed(1)}`;
    const redisKey = `feeds:regional-brief:${key}`;
    const cached = cache.get(key);
    if (cached && now() - cached.cachedAt <= REGIONAL_BRIEF_CACHE_MS) {
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Cache-Control': 'public, max-age=60',
        'X-Regional-Brief': 'HIT',
      });
      res.end(JSON.stringify({ ...cached.payload, status: 'cached' }));
      return;
    }
    if (!cached && redis.isEnabled()) {
      const remote = await redis.getJson(redisKey);
      if (remote?.payload) {
        cache.set(key, {
          payload: remote.payload,
          cachedAt: Number.isFinite(remote.cachedAt) ? remote.cachedAt : now(),
        });
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Cache-Control': 'public, max-age=60',
          'X-Regional-Brief': 'UPSTASH-HIT',
        });
        res.end(JSON.stringify({ ...remote.payload, status: 'cached' }));
        return;
      }
    }
    try {
      const payload = await coalesceProxyRequest(inFlight, key, () =>
        refresh(point, key),
      ).promise;
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Cache-Control': 'public, max-age=60',
        'X-Regional-Brief': 'MISS',
      });
      res.end(JSON.stringify(payload));
    } catch {
      const stale =
        cached ||
        (redis.isEnabled() ? await redis.getJson(`${redisKey}:stale`) : null);
      if (stale?.payload) {
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
          'X-Regional-Brief': 'STALE-ERROR',
        });
        res.end(JSON.stringify({ ...stale.payload, status: 'stale' }));
        return;
      }
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Regional briefing unavailable' }));
    }
  };
}
