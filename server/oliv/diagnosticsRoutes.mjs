/**
 * Stage 3.0.2 — Built-In WebAPK Provider & Live Feed Diagnostics Endpoint
 * (`server/oliv/diagnosticsRoutes.mjs`).
 *
 * Exposes authenticated server endpoint `/api/oliv/diagnostics/ping` (GET/POST):
 *  - Reports strictly boolean configuration status (`true` / `false`, NEVER
 *    secret values, prefixes, or hashes) across all 12 Cloud Run environment
 *    keys.
 *  - Probes live reachability, HTTP status, and round-trip latency (`ms`) for:
 *      1. `adsb.fi` tar1090 trace shards
 *      2. OpenSky OAuth2 token / OpenID endpoint
 *      3. Open Waters AIS REST API
 *      4. USGS / NOAA CSEP live delta feeds
 *      5. Upstash Redis REST `/ping`
 *
 * Strictly protected by `cloudAuthGate` + internal defense-in-depth
 * `sameSiteGated` and `OLIV_CLOUD_AUTH_VERIFIED` 401 checks.
 */

import { performance } from 'node:perf_hooks';
import { sameSiteGated } from '../providers/common/same-site.js';
import {
  ADSB_FI_V3_BASE,
  OLIV_PLANETARY_USER_AGENT,
} from './adsbFeedShield.mjs';
import {
  OLIV_CLOUD_AUTH_VERIFIED,
  isAuthGateEnabled,
} from './cloudAuthGate.mjs';
import {
  OPENSKY_OAUTH_TIMEOUT_MS,
  OPENSKY_TCP_CONNECT_TIMEOUT_MS,
  OPENSKY_TRACKS_URL,
  OPENSKY_TRACK_TIMEOUT_MS,
  TAR1090_CASCADE_HOSTS,
  buildFr24BoundsFeedUrl,
  createOpenSkyOAuthTokenManager,
  fastFailHttpsFetch,
} from './craftTracks.mjs';
import {
  OPENWATERS_USER_AGENT,
  OPENWATERS_VESSELS_URL,
} from './openWatersAis.mjs';
import { sanitizeEnvSecret } from './upstashCache.mjs';

export const DIAGNOSTIC_PING_TIMEOUT_MS = 3_500;
export const TRACE_RELAY_PROBE_TIMEOUT_MS = 4_500;
export const OPENSKY_OAUTH_PROBE_TIMEOUT_MS = OPENSKY_OAUTH_TIMEOUT_MS; // 10,000ms
export const OPENSKY_TRACKS_PROBE_TIMEOUT_MS = OPENSKY_TRACK_TIMEOUT_MS; // 8,000ms

export const CLOUDRUN_DIAGNOSTIC_KEYS = Object.freeze([
  'GEMINI_API_KEY',
  'OLIV_ACCESS_KEY',
  'CESIUM_ION_TOKEN',
  'OPENSKY_CLIENT_ID',
  'OPENSKY_CLIENT_SECRET',
  'OPENWATERS_API_KEY',
  'UPSTASH_REDIS_REST_URL',
  'UPSTASH_REDIS_REST_TOKEN',
  'FIRMS_MAP_KEY',
  'OPENAQ_API_KEY',
  'TOMTOM_API_KEY',
  'MAPILLARY_CLIENT_TOKEN',
]);

const DIAG_USER_AGENT = OLIV_PLANETARY_USER_AGENT;
const BROWSER_PROBE_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
export const ADSB_FI_LIVE_PROBE_URL = `${ADSB_FI_V3_BASE}/lat/-34.9300/lon/138.6000/dist/50`;
export const ADSB_LOL_ROUTESET_PROBE_URL = 'https://api.adsb.lol/v2/routeset';
export const ADSBDB_PROBE_URL = 'https://api.adsbdb.com/v0/callsign/QFA1';
export const GLOBE_ADSB_LOL_TRACE_PROBE_URL =
  'https://globe.adsb.lol/data/traces/00/000000.json';
export const OPENSKY_TRACKS_PROBE_URL = `${OPENSKY_TRACKS_URL}?icao24=000000&time=0`;
export const OPENWATERS_VALID_PROBE_URL = `${OPENWATERS_VESSELS_URL}?bbox=-36,137,-34,139&max_age_moving=30m`;
export const OPENWATERS_TRACK_PROBE_MMSI = '503123456';
export function buildOpenWatersTrackProbeUrl(nowMs = Date.now()) {
  const toIso = new Date(nowMs).toISOString();
  const fromIso = new Date(nowMs - 24 * 3_600_000).toISOString();
  return `${OPENWATERS_VESSELS_URL}/${OPENWATERS_TRACK_PROBE_MMSI}/track?from=${encodeURIComponent(fromIso)}&to=${encodeURIComponent(toIso)}`;
}
const TOMTOM_LEGACY_PROBE_TILE = '12/3626/2478';
const USGS_CSEP_PROBE_URL =
  'https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&limit=1';
const NOAA_SCALES_PROBE_URL =
  'https://services.swpc.noaa.gov/products/noaa-scales.json';

/**
 * Phase 3B.4.2 (5B) — Read-only Weather, RF & Regional Telemetry Probes
 * surfaced under `telemetryProbes` in `/api/oliv/diagnostics` & `/ping`.
 */
export const WEATHER_RF_REGIONAL_PROBE_SPECS = Object.freeze([
  Object.freeze({
    id: 'librewxr_global_radar',
    label: 'LibreWXR Global Radar/Nowcast',
    url: 'https://api.librewxr.net/v2/weather-maps.json',
    detailOk: 'LIBREWXR_CC_BY_4_OK',
  }),
  Object.freeze({
    id: 'bom_30_dome_doppler',
    label: 'BoM 30-Dome Radial Doppler',
    url: 'https://reg.bom.gov.au/products/IDR643.loop.shtml',
    detailOk: 'BOM_30_DOME_OK',
  }),
  Object.freeze({
    id: 'aviationweather_metar_isigmet',
    label: 'AviationWeather Global METAR/ISIGMET',
    url: 'https://aviationweather.gov/api/data/metar?ids=YPAD&format=json',
    detailOk: 'AWC_METAR_ISIGMET_OK',
  }),
  Object.freeze({
    id: 'kc2g_giro_global',
    label: 'KC2G GIRO (~60 Global / AU <4500km)',
    url: 'https://prop.kc2g.com/api/stations.json',
    detailOk: 'KC2G_GIRO_OK',
  }),
  Object.freeze({
    id: 'wspr_live_clickhouse',
    label: 'WSPR Live ClickHouse',
    url: 'https://db1.wspr.live/?query=SELECT%201%20FORMAT%20JSON',
    detailOk: 'WSPR_CLICKHOUSE_OK',
  }),
  Object.freeze({
    id: 'adelaide_metro_gtfs_rt',
    label: 'Adelaide Metro GTFS-RT',
    url: 'https://gtfs.adelaidemetro.com.au/v1/realtime/vehicle_positions',
    detailOk: 'ADELAIDE_METRO_GTFS_OK',
  }),
  Object.freeze({
    id: 'aemo_nem_sa1',
    label: 'AEMO NEM SA1',
    url: 'https://visualisations.aemo.com.au/aemo/apps/api/report/ELEC_NEM_SUMMARY',
    detailOk: 'AEMO_NEM_SA1_OK',
  }),
]);

/**
 * Honest HTTP status classification for live feed diagnostics:
 *  - Only HTTP `2xx` (`200..299`) is marked `reachable: true` / `badge: 'OK'`.
 *  - `403` is marked `reachable: false` / `badge: 'WAF_BLOCKED'`.
 *  - `429` is marked `reachable: false` / `badge: 'RATE_LIMITED'`.
 *  - Any other `>= 400` (`400`, `404`, `5xx`) is marked `reachable: false` /
 *    `badge: 'ERROR'` (NEVER green `OK · 403` or `OK · 400`).
 */
export function classifyDiagnosticHttpStatus(status) {
  const code = Number(status);
  if (Number.isFinite(code) && code >= 200 && code < 300) {
    return { reachable: true, badge: 'OK', severity: 'ok' };
  }
  if (code === 403) {
    return { reachable: false, badge: 'WAF_BLOCKED', severity: 'blocked' };
  }
  if (code === 429) {
    return { reachable: false, badge: 'RATE_LIMITED', severity: 'warn' };
  }
  if (Number.isFinite(code) && code >= 400) {
    return { reachable: false, badge: 'ERROR', severity: 'error' };
  }
  return { reachable: false, badge: 'ERROR', severity: 'error' };
}

/**
 * Inspect all 12 Cloud Run environment keys and return strictly boolean
 * presence flags (zero secret characters, lengths, or prefixes ever exposed).
 */
export function inspectCloudRunEnvKeys(currentEnv = process.env) {
  const e = currentEnv || {};
  return {
    GEMINI_API_KEY: Boolean(sanitizeEnvSecret(e.GEMINI_API_KEY)),
    OLIV_ACCESS_KEY: Boolean(sanitizeEnvSecret(e.OLIV_ACCESS_KEY)),
    CESIUM_ION_TOKEN: Boolean(
      sanitizeEnvSecret(e.CESIUM_ION_TOKEN || e.VITE_CESIUM_ION_TOKEN),
    ),
    OPENSKY_CLIENT_ID: Boolean(sanitizeEnvSecret(e.OPENSKY_CLIENT_ID)),
    OPENSKY_CLIENT_SECRET: Boolean(sanitizeEnvSecret(e.OPENSKY_CLIENT_SECRET)),
    OPENWATERS_API_KEY: Boolean(sanitizeEnvSecret(e.OPENWATERS_API_KEY)),
    UPSTASH_REDIS_REST_URL: Boolean(
      sanitizeEnvSecret(e.UPSTASH_REDIS_REST_URL),
    ),
    UPSTASH_REDIS_REST_TOKEN: Boolean(
      sanitizeEnvSecret(e.UPSTASH_REDIS_REST_TOKEN),
    ),
    FIRMS_MAP_KEY: Boolean(sanitizeEnvSecret(e.FIRMS_MAP_KEY)),
    OPENAQ_API_KEY: Boolean(sanitizeEnvSecret(e.OPENAQ_API_KEY)),
    TOMTOM_API_KEY: Boolean(sanitizeEnvSecret(e.TOMTOM_API_KEY)),
    MAPILLARY_CLIENT_TOKEN: Boolean(
      sanitizeEnvSecret(e.MAPILLARY_CLIENT_TOKEN),
    ),
  };
}

function sendJson(res, statusCode, payload) {
  if (res.destroyed || res.writableEnded) return;
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

function buildMilitaryShieldFeedRow(milHealth) {
  if (!milHealth || typeof milHealth !== 'object') {
    return {
      id: 'military_shield',
      label: 'Military Shield (/api/military)',
      reachable: true,
      status: 200,
      badge: 'READY',
      severity: 'ok',
      latencyMs: 0,
      activeProvider: null,
      detail: '2-PROVIDER_MESH_READY · adsb.fi / adsb.lol',
    };
  }
  const activeProvider =
    milHealth.activeProvider || milHealth.cacheSource || null;
  const reachable = !milHealth.lastError || Boolean(milHealth.cacheStaleUsable);
  const badge =
    milHealth.cacheFresh || milHealth.cacheWithinGrace
      ? 'OK'
      : milHealth.cacheStaleUsable
        ? 'STALE_CACHE'
        : milHealth.lastError
          ? 'DEGRADED'
          : 'READY';
  const severity =
    milHealth.lastError && !milHealth.cacheStaleUsable ? 'warn' : 'ok';
  const sourceLabel = activeProvider
    ? `active:${activeProvider}`
    : 'adsb.fi / adsb.lol';
  return {
    id: 'military_shield',
    label: 'Military Shield (/api/military)',
    reachable,
    status: 200,
    badge,
    severity,
    latencyMs: Number(milHealth.lastLatencyMs) || 0,
    activeProvider,
    detail: `${sourceLabel} · ${milHealth.aircraftCount || 0} ac · ${milHealth.freshHits || 0} hits · ${milHealth.coalescedHits || 0} coalesced`,
  };
}

function buildPassiveBreadcrumbTapRow(passiveTapStats, upstashConfigured) {
  const tap = passiveTapStats?.tap || {};
  const rec = passiveTapStats?.recorder || {};
  const aircraftTracks = Number(rec.aircraftCount) || 0;
  const vesselTracks = Number(rec.vesselCount) || 0;
  const tappedCount =
    Number(tap.tappedCount ?? tap.tappedFlightsResponses) || 0;
  const tappedFlightsResponses = Number(tap.tappedFlightsResponses) || 0;
  const tappedTotal = Number(tap.tappedContactsTotal) || 0;
  const warmVessels = Number(passiveTapStats?.vesselsWarmStore?.size) || 0;
  const storeTag = upstashConfigured ? 'Upstash 6h' : 'LRU 6h';
  return {
    id: 'passive_breadcrumb_tap',
    label: 'Passive Breadcrumb Tap + Upstash 6h Store',
    reachable: true,
    status: 200,
    badge:
      tappedCount > 0 || aircraftTracks + vesselTracks > 0 ? 'OK' : 'READY',
    severity: 'ok',
    latencyMs: 0,
    tappedCount,
    tappedFlightsResponses,
    aircraftTracks,
    vesselTracks,
    tappedContactsTotal: tappedTotal,
    warmVessels,
    detail: `${tappedCount} /api/flights tapped · ${tappedTotal} contacts · ${aircraftTracks} ac tracks · ${vesselTracks} vessel tracks · ${warmVessels} warm AIS · ${storeTag}`,
  };
}

async function timedProbe(id, label, fn) {
  const t0 = performance.now();
  try {
    const out = await fn();
    const latencyMs = Math.max(0, Math.round(performance.now() - t0));
    const status =
      out?.status !== null &&
      out?.status !== undefined &&
      Number.isFinite(Number(out.status))
        ? Number(out.status)
        : null;
    const allow404Reachable = Boolean(out?.allow404Reachable) && status === 404;
    // Defense-in-depth: never permit status >= 400 to report reachable: true or OK
    // unless a synthetic-key shard probe explicitly marks 404 as non-WAF host reachability.
    const classified = allow404Reachable
      ? { reachable: true, badge: 'OK', severity: 'ok' }
      : status !== null
        ? classifyDiagnosticHttpStatus(status)
        : {
            reachable: Boolean(out?.reachable),
            badge: out?.badge || (out?.reachable ? 'OK' : 'ERROR'),
            severity: out?.severity || (out?.reachable ? 'ok' : 'error'),
          };
    const reachable = allow404Reachable
      ? true
      : status !== null
        ? classified.reachable
        : Boolean(out?.reachable);
    const badge =
      out?.detail === 'MISSING_ENV'
        ? 'MISSING_ENV'
        : out?.badge === 'OPTIONAL_UNSET'
          ? 'OPTIONAL_UNSET'
          : allow404Reachable
            ? String(out?.badge || 'HOST_OK')
            : status !== null
              ? classified.badge
              : String(out?.badge || (reachable ? 'OK' : 'ERROR'));
    const severity =
      out?.detail === 'MISSING_ENV' || out?.badge === 'OPTIONAL_UNSET'
        ? 'missing'
        : status !== null
          ? classified.severity
          : String(out?.severity || (reachable ? 'ok' : 'error'));
    return {
      id,
      label,
      reachable,
      status,
      badge,
      severity,
      latencyMs,
      detail: String(out?.detail || (reachable ? 'OK' : badge)),
    };
  } catch (err) {
    const latencyMs = Math.max(0, Math.round(performance.now() - t0));
    const isTimeout =
      err?.name === 'TimeoutError' || err?.name === 'AbortError';
    return {
      id,
      label,
      reachable: false,
      status: null,
      badge: isTimeout ? 'TIMEOUT' : 'ERROR',
      severity: isTimeout ? 'warn' : 'error',
      latencyMs,
      detail: isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR',
    };
  }
}

/**
 * Run bounded live probes across all 7 operational feeds (including the
 * Stage 3.0.8 coalesced `/api/military` proxy shield) plus the dedicated
 * Flight Trace Relay section (Passive Breadcrumb Tap + Upstash 6h Store,
 * OpenSky OAuth2, `globe.adsb.lol` ODbL shards, and optional
 * `OLIV_EDGE_TRACE_RELAY_URL`):
 *  1. `opendata.adsb.fi/api/v3` serialized live ADS-B JSON API
 *  2. `/api/military` coalesced `adsb.fi` -> `adsb.lol` shield health
 *  3. Callsign route lookup (`vrs-standing-data` / `api.adsbdb.com` -> `api.adsb.lol/v2/routeset`)
 *  4. Valid Open Waters `/v1/vessels?bbox=...` REST API
 *  5. TomTom Live Traffic flow tile health (legacy -> Orbis fallback)
 *  6. USGS / NOAA CSEP live delta feeds
 *  7. Upstash Redis REST `/ping`
 *
 * Never logs or returns secret credentials, tokens, or private relay/Redis URLs.
 */
export async function runLiveFeedDiagnostics({
  currentEnv = process.env,
  fetchImpl = null,
  timeoutMs = DIAGNOSTIC_PING_TIMEOUT_MS,
  traceTimeoutMs = null,
  openSkyOAuthTimeoutMs = null,
  openSkyTracksTimeoutMs = null,
  allowNetwork = true,
  adsbFiSerializer = null,
  openSkyTokenManager = null,
  openSkyTracksBreaker = null,
  traceHostBreaker = null,
  getMilitaryShieldHealth = null,
  getGnssShieldHealth = null,
  getPassiveTapStats = null,
  getFlightWaterfallStatus = null,
} = {}) {
  const envKeys = inspectCloudRunEnvKeys(currentEnv);
  const edgeRelayUrl = sanitizeEnvSecret(currentEnv?.OLIV_EDGE_TRACE_RELAY_URL);
  const hasEdgeTraceRelay = Boolean(
    edgeRelayUrl && /^https?:\/\//i.test(edgeRelayUrl),
  );
  const optionalKeys = {
    OLIV_EDGE_TRACE_RELAY_URL: hasEdgeTraceRelay,
  };
  const militaryShield =
    typeof getMilitaryShieldHealth === 'function'
      ? getMilitaryShieldHealth()
      : null;
  const gnssShield =
    typeof getGnssShieldHealth === 'function' ? getGnssShieldHealth() : null;
  const passiveTapStats =
    typeof getPassiveTapStats === 'function' ? getPassiveTapStats() : null;
  const waterfallStatus =
    typeof getFlightWaterfallStatus === 'function'
      ? getFlightWaterfallStatus()
      : null;
  const upstashConfigured = Boolean(
    envKeys.UPSTASH_REDIS_REST_URL && envKeys.UPSTASH_REDIS_REST_TOKEN,
  );
  const militaryShieldFeedRow = buildMilitaryShieldFeedRow(militaryShield);
  const passiveTapFeedRow = buildPassiveBreadcrumbTapRow(
    passiveTapStats,
    upstashConfigured,
  );
  const hasCustomFetch = typeof fetchImpl === 'function';
  const activeFetch = hasCustomFetch
    ? fetchImpl
    : (...args) => globalThis.fetch(...args);

  if (!allowNetwork && !hasCustomFetch) {
    const hasOpenSkyCreds =
      envKeys.OPENSKY_CLIENT_ID && envKeys.OPENSKY_CLIENT_SECRET;
    const osFirewalled = Boolean(
      openSkyTracksBreaker?.getStatus?.()?.cloudIpFirewalled ||
      waterfallStatus?.openSkyFastFail?.cloudIpFirewalled,
    );
    return {
      ok: true,
      checkedAt: new Date().toISOString(),
      statelessMode: true,
      envKeys,
      optionalKeys,
      militaryShield,
      gnssShield,
      passiveTapStats,
      waterfallStatus,
      feeds: [
        {
          id: 'adsb_fi_live',
          label: 'adsb.fi Live API (v3)',
          reachable: false,
          status: null,
          badge: 'OFFLINE',
          severity: 'missing',
          latencyMs: 0,
          detail: 'STATELESS_OFFLINE_DRY_RUN',
        },
        militaryShieldFeedRow,
        {
          id: 'flight_routes_api',
          label: 'Flight Routes (adsbdb / adsb.lol)',
          reachable: false,
          status: null,
          badge: 'OFFLINE',
          severity: 'missing',
          latencyMs: 0,
          detail: 'STATELESS_OFFLINE_DRY_RUN',
        },
        {
          id: 'openwaters_ais',
          label: 'Open Waters AIS (/v1/)',
          reachable: false,
          status: null,
          badge: 'OFFLINE',
          severity: 'missing',
          latencyMs: 0,
          detail: 'STATELESS_OFFLINE_DRY_RUN',
        },
        {
          id: 'tomtom_traffic',
          label: 'TomTom Live Traffic',
          reachable: false,
          status: null,
          badge: envKeys.TOMTOM_API_KEY ? 'OFFLINE' : 'MISSING_ENV',
          severity: 'missing',
          latencyMs: 0,
          detail: envKeys.TOMTOM_API_KEY
            ? 'STATELESS_OFFLINE_DRY_RUN'
            : 'MISSING_ENV',
        },
        {
          id: 'usgs_noaa_csep',
          label: 'USGS / NOAA CSEP Delta',
          reachable: false,
          status: null,
          badge: 'OFFLINE',
          severity: 'missing',
          latencyMs: 0,
          detail: 'STATELESS_OFFLINE_DRY_RUN',
        },
        {
          id: 'upstash_redis',
          label: 'Upstash Redis',
          reachable: false,
          status: null,
          badge: upstashConfigured ? 'OFFLINE' : 'MISSING_ENV',
          severity: 'missing',
          latencyMs: 0,
          detail: upstashConfigured
            ? 'STATELESS_OFFLINE_DRY_RUN'
            : 'MISSING_ENV',
        },
      ],
      traceRelay: [
        passiveTapFeedRow,
        {
          id: 'openwaters_vessel_track',
          label: 'Open Waters 24h Vessel Track (/v1/vessels/{mmsi}/track)',
          reachable: false,
          status: null,
          badge: 'OFFLINE',
          severity: 'missing',
          latencyMs: 0,
          detail: 'STATELESS_OFFLINE_DRY_RUN',
        },
        {
          id: 'edge_trace_relay',
          label: 'Edge Trace Relay (OLIV_EDGE_TRACE_RELAY_URL)',
          reachable: false,
          status: null,
          badge: hasEdgeTraceRelay ? 'OFFLINE' : 'OPTIONAL_UNSET',
          severity: 'missing',
          latencyMs: 0,
          detail: hasEdgeTraceRelay
            ? 'STATELESS_OFFLINE_DRY_RUN'
            : 'OPTIONAL_NOT_CONFIGURED',
        },
        {
          id: 'tar1090_trace_cascade',
          label: 'tar1090 (adsb.fi/theairtraffic)',
          reachable: false,
          status: null,
          badge: 'OFFLINE',
          severity: 'missing',
          latencyMs: 0,
          detail: 'STATELESS_OFFLINE_DRY_RUN',
        },
        {
          id: 'fr24_clickhandler',
          label: 'FR24 clickhandler',
          reachable: false,
          status: null,
          badge: 'OFFLINE',
          severity: 'missing',
          latencyMs: 0,
          detail: 'STATELESS_OFFLINE_DRY_RUN',
        },
        {
          id: 'opensky_oauth2_tracks',
          label: 'OpenSky OAuth2 Tracks (/tracks/all)',
          reachable: false,
          status: null,
          badge: osFirewalled
            ? 'FIREWALLED'
            : hasOpenSkyCreds
              ? 'OFFLINE'
              : 'MISSING_ENV',
          severity: osFirewalled ? 'warn' : 'missing',
          latencyMs: 0,
          detail: osFirewalled
            ? 'CLOUD_IP_FIREWALLED · 1.8s fast-fail'
            : hasOpenSkyCreds
              ? 'STATELESS_OFFLINE_DRY_RUN · 1.8s fast-fail'
              : 'MISSING_ENV',
        },
        {
          id: 'globe_adsb_lol_traces',
          label: 'globe.adsb.lol ODbL Traces',
          reachable: false,
          status: null,
          badge: 'OFFLINE',
          severity: 'missing',
          latencyMs: 0,
          detail: 'STATELESS_OFFLINE_DRY_RUN',
        },
      ],
      telemetryProbes: WEATHER_RF_REGIONAL_PROBE_SPECS.map((spec) => ({
        id: spec.id,
        label: spec.label,
        reachable: false,
        status: null,
        badge: 'OFFLINE',
        severity: 'missing',
        latencyMs: 0,
        detail: 'STATELESS_OFFLINE_DRY_RUN',
      })),
    };
  }

  const probes = await Promise.all([
    // 1. opendata.adsb.fi/api/v3 live ADS-B JSON API (via global 1.1s serializer when present)
    timedProbe('adsb_fi_live', 'adsb.fi Live API (v3)', async () => {
      if (adsbFiSerializer && typeof adsbFiSerializer.fetchRaw === 'function') {
        const res = await adsbFiSerializer.fetchRaw(ADSB_FI_LIVE_PROBE_URL, {
          fetchOverride: activeFetch,
        });
        if (res.response) {
          void res.response.body?.cancel?.().catch?.(() => {});
        }
        if (res.coolingDown) {
          return {
            reachable: false,
            status: res.status || 429,
            badge: 'RATE_LIMITED',
            severity: 'warn',
            detail: 'SERIALIZER_COOLDOWN',
          };
        }
        const cls = classifyDiagnosticHttpStatus(res.status);
        return {
          reachable: cls.reachable,
          status: res.status,
          badge: cls.badge,
          severity: cls.severity,
          detail: cls.reachable
            ? 'ADSB_FI_V3_OK'
            : res.status === 403
              ? 'WAF_BLOCKED'
              : `HTTP_${res.status}`,
        };
      }
      const resp = await activeFetch(ADSB_FI_LIVE_PROBE_URL, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'User-Agent': DIAG_USER_AGENT,
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      void resp.body?.cancel?.().catch?.(() => {});
      const cls = classifyDiagnosticHttpStatus(resp.status);
      return {
        reachable: cls.reachable,
        status: resp.status,
        badge: cls.badge,
        severity: cls.severity,
        detail: cls.reachable
          ? 'ADSB_FI_V3_OK'
          : resp.status === 403
            ? 'WAF_BLOCKED'
            : `HTTP_${resp.status}`,
      };
    }),

    // 2. Coalesced /api/military proxy shield health (zero extra upstream calls)
    Promise.resolve(militaryShieldFeedRow),

    // 3. Callsign route lookup (`api.adsbdb.com` primary to conserve `adsb.lol` 500/day quota)
    timedProbe(
      'flight_routes_api',
      'Flight Routes (adsbdb / adsb.lol)',
      async () => {
        try {
          const primary = await activeFetch(ADSBDB_PROBE_URL, {
            method: 'GET',
            headers: {
              Accept: 'application/json',
              'User-Agent': DIAG_USER_AGENT,
            },
            signal: AbortSignal.timeout(timeoutMs),
          });
          void primary.body?.cancel?.().catch?.(() => {});
          if (primary.status >= 200 && primary.status < 300) {
            return {
              reachable: true,
              status: primary.status,
              badge: 'OK',
              severity: 'ok',
              detail: 'ADSBDB_OK',
            };
          }
          // Fall back to adsb.lol routeset only if adsbdb returns 4xx/5xx
          const fb = await activeFetch(ADSB_LOL_ROUTESET_PROBE_URL, {
            method: 'POST',
            headers: {
              Accept: 'application/json',
              'Content-Type': 'application/json',
              'User-Agent': DIAG_USER_AGENT,
            },
            body: JSON.stringify({
              planes: [{ callsign: 'QFA1', lat: -33.94, lng: 151.18 }],
            }),
            signal: AbortSignal.timeout(timeoutMs),
          });
          void fb.body?.cancel?.().catch?.(() => {});
          const cls = classifyDiagnosticHttpStatus(fb.status);
          return {
            reachable: cls.reachable,
            status: fb.status,
            badge: cls.badge,
            severity: cls.severity,
            detail: cls.reachable
              ? 'ROUTESET_OK'
              : fb.status === 403
                ? 'WAF_BLOCKED'
                : `HTTP_${fb.status}`,
          };
        } catch {
          const fb = await activeFetch(ADSB_LOL_ROUTESET_PROBE_URL, {
            method: 'POST',
            headers: {
              Accept: 'application/json',
              'Content-Type': 'application/json',
              'User-Agent': DIAG_USER_AGENT,
            },
            body: JSON.stringify({
              planes: [{ callsign: 'QFA1', lat: -33.94, lng: 151.18 }],
            }),
            signal: AbortSignal.timeout(timeoutMs),
          });
          void fb.body?.cancel?.().catch?.(() => {});
          const cls = classifyDiagnosticHttpStatus(fb.status);
          return {
            reachable: cls.reachable,
            status: fb.status,
            badge: cls.badge,
            severity: cls.severity,
            detail: cls.reachable ? 'ROUTESET_OK' : `HTTP_${fb.status}`,
          };
        }
      },
    ),

    // 4. Open Waters AIS /v1/ REST with valid clamped bbox
    timedProbe('openwaters_ais', 'Open Waters AIS (/v1/)', async () => {
      const apiKey = sanitizeEnvSecret(currentEnv?.OPENWATERS_API_KEY);
      const resp = await activeFetch(OPENWATERS_VALID_PROBE_URL, {
        method: 'GET',
        headers: {
          Accept: 'application/geo+json, application/json',
          'User-Agent': OPENWATERS_USER_AGENT,
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      void resp.body?.cancel?.().catch?.(() => {});
      const cls = classifyDiagnosticHttpStatus(resp.status);
      return {
        reachable: cls.reachable,
        status: resp.status,
        badge: cls.badge,
        severity: cls.severity,
        detail: cls.reachable
          ? apiKey
            ? 'KEYED_V1_OK'
            : 'KEYLESS_V1_OK'
          : resp.status === 403
            ? 'WAF_BLOCKED'
            : `HTTP_${resp.status}`,
      };
    }),

    // 5. TomTom Live Traffic Flow tile health (legacy -> Orbis fallback)
    timedProbe('tomtom_traffic', 'TomTom Live Traffic', async () => {
      const apiKey = sanitizeEnvSecret(currentEnv?.TOMTOM_API_KEY);
      if (!apiKey) {
        return {
          reachable: false,
          status: null,
          badge: 'MISSING_ENV',
          severity: 'missing',
          detail: 'MISSING_ENV',
        };
      }
      const legacyUrl = `https://api.tomtom.com/traffic/map/4/tile/flow/relative/${TOMTOM_LEGACY_PROBE_TILE}.pbf?key=${encodeURIComponent(apiKey)}`;
      const legacyResp = await activeFetch(legacyUrl, {
        method: 'GET',
        headers: { 'User-Agent': DIAG_USER_AGENT },
        signal: AbortSignal.timeout(timeoutMs),
      });
      void legacyResp.body?.cancel?.().catch?.(() => {});
      if (legacyResp.status >= 200 && legacyResp.status < 300) {
        return {
          reachable: true,
          status: legacyResp.status,
          badge: 'OK',
          severity: 'ok',
          detail: 'TOMTOM_LEGACY_FLOW_OK',
        };
      }
      if (legacyResp.status === 403) {
        const orbisUrl = `https://api.tomtom.com/maps/orbis/traffic/flow/vector/tile/${TOMTOM_LEGACY_PROBE_TILE}?apiVersion=2`;
        const orbisResp = await activeFetch(orbisUrl, {
          method: 'GET',
          headers: {
            'TomTom-Api-Key': apiKey,
            'User-Agent': DIAG_USER_AGENT,
          },
          signal: AbortSignal.timeout(timeoutMs),
        });
        void orbisResp.body?.cancel?.().catch?.(() => {});
        const cls = classifyDiagnosticHttpStatus(orbisResp.status);
        return {
          reachable: cls.reachable,
          status: orbisResp.status,
          badge: cls.badge,
          severity: cls.severity,
          detail: cls.reachable
            ? 'TOMTOM_ORBIS_FLOW_OK'
            : orbisResp.status === 403
              ? 'KEY_REJECTED_403'
              : `HTTP_${orbisResp.status}`,
        };
      }
      const cls = classifyDiagnosticHttpStatus(legacyResp.status);
      return {
        reachable: cls.reachable,
        status: legacyResp.status,
        badge: cls.badge,
        severity: cls.severity,
        detail: `HTTP_${legacyResp.status}`,
      };
    }),

    // 6. USGS / NOAA CSEP delta
    timedProbe('usgs_noaa_csep', 'USGS / NOAA CSEP Delta', async () => {
      const [usgsRes, noaaRes] = await Promise.allSettled([
        activeFetch(USGS_CSEP_PROBE_URL, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'User-Agent': DIAG_USER_AGENT,
          },
          signal: AbortSignal.timeout(timeoutMs),
        }),
        activeFetch(NOAA_SCALES_PROBE_URL, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'User-Agent': DIAG_USER_AGENT,
          },
          signal: AbortSignal.timeout(timeoutMs),
        }),
      ]);
      const usgsStatus =
        usgsRes.status === 'fulfilled' ? usgsRes.value.status : null;
      const noaaStatus =
        noaaRes.status === 'fulfilled' ? noaaRes.value.status : null;
      if (usgsRes.status === 'fulfilled') {
        void usgsRes.value.body?.cancel?.().catch?.(() => {});
      }
      if (noaaRes.status === 'fulfilled') {
        void noaaRes.value.body?.cancel?.().catch?.(() => {});
      }
      const usgsOk =
        usgsStatus !== null && usgsStatus >= 200 && usgsStatus < 300;
      const noaaOk =
        noaaStatus !== null && noaaStatus >= 200 && noaaStatus < 300;
      const anyOk = usgsOk || noaaOk;
      const repStatus = usgsOk
        ? usgsStatus
        : noaaOk
          ? noaaStatus
          : (usgsStatus ?? noaaStatus);
      const cls =
        repStatus !== null
          ? classifyDiagnosticHttpStatus(repStatus)
          : { reachable: false, badge: 'ERROR', severity: 'error' };
      return {
        reachable: anyOk,
        status: repStatus,
        badge: anyOk ? 'OK' : cls.badge,
        severity: anyOk ? 'ok' : cls.severity,
        detail: `USGS:${usgsStatus ?? 'ERR'} · NOAA:${noaaStatus ?? 'ERR'}`,
      };
    }),

    // 7. Upstash Redis REST
    timedProbe('upstash_redis', 'Upstash Redis', async () => {
      const rawUrl = sanitizeEnvSecret(currentEnv?.UPSTASH_REDIS_REST_URL);
      const token = sanitizeEnvSecret(currentEnv?.UPSTASH_REDIS_REST_TOKEN);
      if (!rawUrl || !token) {
        return {
          reachable: false,
          status: null,
          badge: 'MISSING_ENV',
          severity: 'missing',
          detail: 'MISSING_ENV',
        };
      }
      const baseUrl = rawUrl.replace(/\/+$/, '');
      const resp = await activeFetch(`${baseUrl}/ping`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      void resp.body?.cancel?.().catch?.(() => {});
      const cls = classifyDiagnosticHttpStatus(resp.status);
      return {
        reachable: cls.reachable,
        status: resp.status,
        badge: cls.badge,
        severity: cls.severity,
        detail: cls.reachable ? 'PONG' : `HTTP_${resp.status}`,
      };
    }),
  ]);

  const effectiveTraceTimeoutMs =
    traceTimeoutMs !== null && Number.isFinite(Number(traceTimeoutMs))
      ? Number(traceTimeoutMs)
      : timeoutMs < DIAGNOSTIC_PING_TIMEOUT_MS
        ? timeoutMs
        : TRACE_RELAY_PROBE_TIMEOUT_MS;
  const effectiveOpenSkyOAuthTimeoutMs =
    openSkyOAuthTimeoutMs !== null &&
    Number.isFinite(Number(openSkyOAuthTimeoutMs))
      ? Number(openSkyOAuthTimeoutMs)
      : timeoutMs < DIAGNOSTIC_PING_TIMEOUT_MS
        ? timeoutMs
        : OPENSKY_OAUTH_PROBE_TIMEOUT_MS;
  const effectiveOpenSkyTracksTimeoutMs =
    openSkyTracksTimeoutMs !== null &&
    Number.isFinite(Number(openSkyTracksTimeoutMs))
      ? Number(openSkyTracksTimeoutMs)
      : timeoutMs < DIAGNOSTIC_PING_TIMEOUT_MS
        ? timeoutMs
        : OPENSKY_TRACKS_PROBE_TIMEOUT_MS;
  const effectiveOpenSkyTokenManager =
    openSkyTokenManager && typeof openSkyTokenManager.getToken === 'function'
      ? openSkyTokenManager
      : createOpenSkyOAuthTokenManager({
          fetchImpl: hasCustomFetch ? activeFetch : null,
          timeoutMs: effectiveOpenSkyOAuthTimeoutMs,
          connectTimeoutMs: OPENSKY_TCP_CONNECT_TIMEOUT_MS,
        });

  const traceRelay = await Promise.all([
    timedProbe(
      'openwaters_vessel_track',
      'Open Waters 24h Vessel Track (/v1/vessels/{mmsi}/track)',
      async () => {
        const apiKey = sanitizeEnvSecret(currentEnv?.OPENWATERS_API_KEY);
        const trackProbeUrl = buildOpenWatersTrackProbeUrl();
        const resp = await activeFetch(trackProbeUrl, {
          method: 'GET',
          headers: {
            Accept: 'application/geo+json, application/json',
            'User-Agent': OPENWATERS_USER_AGENT,
            ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
          },
          signal: AbortSignal.timeout(timeoutMs),
        });
        void resp.body?.cancel?.().catch?.(() => {});
        if (resp.status === 404) {
          return {
            reachable: true,
            status: 404,
            allow404Reachable: true,
            badge: 'HOST_OK',
            severity: 'ok',
            detail: apiKey
              ? 'KEYED_TRACK_REACHABLE_404'
              : 'KEYLESS_TRACK_REACHABLE_404',
          };
        }
        const cls = classifyDiagnosticHttpStatus(resp.status);
        return {
          reachable: cls.reachable,
          status: resp.status,
          badge: cls.badge,
          severity: cls.severity,
          detail: cls.reachable
            ? apiKey
              ? 'KEYED_24H_TRACK_OK'
              : 'KEYLESS_24H_TRACK_OK'
            : resp.status === 429
              ? 'RATE_LIMITED'
              : resp.status === 403
                ? 'WAF_BLOCKED'
                : `HTTP_${resp.status}`,
        };
      },
    ),

    timedProbe(
      'edge_trace_relay',
      'Edge Trace Relay (OLIV_EDGE_TRACE_RELAY_URL)',
      async () => {
        if (!hasEdgeTraceRelay) {
          return {
            reachable: false,
            status: null,
            badge: 'OPTIONAL_UNSET',
            severity: 'missing',
            detail: 'OPTIONAL_NOT_CONFIGURED',
          };
        }
        const relayKey = sanitizeEnvSecret(
          currentEnv?.OLIV_EDGE_TRACE_RELAY_KEY,
        );
        const sep = edgeRelayUrl.includes('?') ? '&' : '?';
        const resp = await activeFetch(`${edgeRelayUrl}${sep}icao24=000000`, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'User-Agent': DIAG_USER_AGENT,
            ...(relayKey ? { 'X-Oliv-Relay-Key': relayKey } : {}),
          },
          signal: AbortSignal.timeout(effectiveTraceTimeoutMs),
        });
        void resp.body?.cancel?.().catch?.(() => {});
        if (resp.status === 404) {
          return {
            reachable: true,
            status: 404,
            allow404Reachable: true,
            badge: 'HOST_OK',
            severity: 'ok',
            detail: 'EDGE_RELAY_REACHABLE_404',
          };
        }
        const cls = classifyDiagnosticHttpStatus(resp.status);
        return {
          reachable: cls.reachable,
          status: resp.status,
          badge: cls.badge,
          severity: cls.severity,
          detail: cls.reachable
            ? 'EDGE_RELAY_OK'
            : resp.status === 403
              ? 'WAF_BLOCKED'
              : `HTTP_${resp.status}`,
        };
      },
    ),

    timedProbe(
      'tar1090_trace_cascade',
      'tar1090 (adsb.fi/theairtraffic)',
      async () => {
        const targets = TAR1090_CASCADE_HOSTS.slice(0, 2);
        const results = await Promise.all(
          targets.map(async (host) => {
            if (traceHostBreaker?.isOpen?.(host.hostKey)) {
              const st = traceHostBreaker.getStatus?.(host.hostKey);
              return {
                host: host.hostKey.replace(/^globe\./, ''),
                status: st?.statusCode || 403,
                reachable: false,
                label: `COOLDOWN_${st?.statusCode || 403}`,
              };
            }
            const probeUrl = `${host.origin}/data/traces/00/trace_full_000000.json`;
            try {
              const resp = await activeFetch(probeUrl, {
                method: 'GET',
                headers: {
                  Accept: 'application/json, */*; q=0.1',
                  'User-Agent': BROWSER_PROBE_UA,
                  Referer: `${host.origin}/`,
                },
                signal: AbortSignal.timeout(
                  Math.min(2_200, effectiveTraceTimeoutMs),
                ),
              });
              void resp.body?.cancel?.().catch?.(() => {});
              const okHost =
                (resp.status >= 200 && resp.status < 300) ||
                resp.status === 404;
              return {
                host: host.hostKey.replace(/^globe\./, ''),
                status: resp.status,
                reachable: okHost,
                label: String(resp.status),
              };
            } catch (err) {
              const isTo =
                err?.name === 'TimeoutError' || err?.name === 'AbortError';
              return {
                host: host.hostKey.replace(/^globe\./, ''),
                status: null,
                reachable: false,
                label: isTo ? 'TIMEOUT' : 'ERR',
              };
            }
          }),
        );
        const winner = results.find((r) => r.reachable);
        const detail = results.map((r) => `${r.host}:${r.label}`).join(' · ');
        if (winner) {
          return {
            reachable: true,
            status: winner.status,
            allow404Reachable: winner.status === 404,
            badge: winner.status === 404 ? 'HOST_OK' : 'OK',
            severity: 'ok',
            detail,
          };
        }
        const firstStatus =
          results.find((r) => r.status !== null)?.status ?? null;
        if (firstStatus === 403) {
          return {
            reachable: false,
            status: 403,
            badge: 'WAF_BLOCKED',
            severity: 'blocked',
            detail,
          };
        }
        if (results.every((r) => r.label === 'TIMEOUT')) {
          return {
            reachable: false,
            status: null,
            badge: 'TIMEOUT',
            severity: 'warn',
            detail,
          };
        }
        return {
          reachable: false,
          status: firstStatus,
          badge: firstStatus === 429 ? 'RATE_LIMITED' : 'ERROR',
          severity: firstStatus === 429 ? 'warn' : 'error',
          detail,
        };
      },
    ),

    timedProbe('fr24_clickhandler', 'FR24 clickhandler', async () => {
      if (traceHostBreaker?.isOpen?.('data-cloud.flightradar24.com')) {
        const st = traceHostBreaker.getStatus?.('data-cloud.flightradar24.com');
        return {
          reachable: false,
          status: st?.statusCode || 403,
          badge: st?.statusCode === 429 ? 'RATE_LIMITED' : 'WAF_BLOCKED',
          severity: st?.statusCode === 429 ? 'warn' : 'blocked',
          detail: `COOLDOWN_${st?.statusCode || 403}`,
        };
      }
      const feedUrl = buildFr24BoundsFeedUrl(-34.93, 138.6);
      const resp = await activeFetch(feedUrl, {
        method: 'GET',
        headers: {
          'User-Agent': BROWSER_PROBE_UA,
          Accept: 'application/json, text/javascript, */*; q=0.01',
          Origin: 'https://www.flightradar24.com',
          Referer: 'https://www.flightradar24.com/',
        },
        signal: AbortSignal.timeout(Math.min(2_200, effectiveTraceTimeoutMs)),
      });
      void resp.body?.cancel?.().catch?.(() => {});
      const cls = classifyDiagnosticHttpStatus(resp.status);
      return {
        reachable: cls.reachable,
        status: resp.status,
        badge: cls.badge,
        severity: cls.severity,
        detail: cls.reachable
          ? 'FR24_FEED_OK'
          : resp.status === 429
            ? 'RATE_LIMITED'
            : resp.status === 403
              ? 'WAF_BLOCKED'
              : `HTTP_${resp.status}`,
      };
    }),

    timedProbe(
      'opensky_oauth2_tracks',
      'OpenSky OAuth2 Tracks (/tracks/all)',
      async () => {
        if (openSkyTracksBreaker?.getStatus?.()?.cloudIpFirewalled) {
          return {
            reachable: false,
            status: null,
            badge: 'FIREWALLED',
            severity: 'warn',
            detail: 'CLOUD_IP_FIREWALLED · 1.8s fast-fail',
          };
        }
        if (!envKeys.OPENSKY_CLIENT_ID || !envKeys.OPENSKY_CLIENT_SECRET) {
          return {
            reachable: false,
            status: null,
            badge: 'MISSING_ENV',
            severity: 'missing',
            detail: 'MISSING_ENV',
          };
        }
        const tokenRes = await effectiveOpenSkyTokenManager.getToken(
          currentEnv,
          { timeoutOverrideMs: effectiveOpenSkyOAuthTimeoutMs },
        );
        if (!tokenRes?.token) {
          if (tokenRes?.connectTimedOut) {
            return {
              reachable: false,
              status: null,
              badge: 'FIREWALLED',
              severity: 'warn',
              detail: 'CLOUD_IP_FIREWALLED · 1.8s fast-fail',
            };
          }
          if (tokenRes?.timedOut) {
            return {
              reachable: false,
              status: null,
              badge: 'TIMEOUT',
              severity: 'warn',
              detail: 'OAUTH2_TOKEN_TIMEOUT · 1.8s fast-fail',
            };
          }
          const st = Number(tokenRes?.status) || 502;
          const cls = classifyDiagnosticHttpStatus(st);
          return {
            reachable: false,
            status: st,
            badge: cls.badge,
            severity: cls.severity,
            detail:
              st === 401 || st === 403
                ? 'OAUTH2_REJECTED'
                : `OAUTH2_HTTP_${st}`,
          };
        }
        let resp;
        try {
          if (hasCustomFetch) {
            resp = await activeFetch(OPENSKY_TRACKS_PROBE_URL, {
              method: 'GET',
              headers: {
                Accept: 'application/json',
                Authorization: `Bearer ${tokenRes.token}`,
                'User-Agent': DIAG_USER_AGENT,
              },
              signal: AbortSignal.timeout(effectiveOpenSkyTracksTimeoutMs),
            });
          } else {
            resp = await fastFailHttpsFetch(OPENSKY_TRACKS_PROBE_URL, {
              method: 'GET',
              headers: {
                Accept: 'application/json',
                Authorization: `Bearer ${tokenRes.token}`,
                'User-Agent': DIAG_USER_AGENT,
              },
              connectTimeoutMs: OPENSKY_TCP_CONNECT_TIMEOUT_MS,
              signal: AbortSignal.timeout(effectiveOpenSkyTracksTimeoutMs),
            });
          }
        } catch (err) {
          if (
            err?.connectTimedOut ||
            err?.code === 'OLIV_TCP_CONNECT_TIMEOUT'
          ) {
            return {
              reachable: false,
              status: null,
              badge: 'FIREWALLED',
              severity: 'warn',
              detail: 'CLOUD_IP_FIREWALLED · 1.8s fast-fail',
            };
          }
          throw err;
        }
        void resp.body?.cancel?.().catch?.(() => {});
        if (resp.status === 404) {
          return {
            reachable: true,
            status: 404,
            allow404Reachable: true,
            badge: 'HOST_OK',
            severity: 'ok',
            detail: 'OAUTH2_TRACKS_REACHABLE_404 · 1.8s fast-fail',
          };
        }
        if (resp.status === 401) {
          effectiveOpenSkyTokenManager.invalidate?.();
        }
        const cls = classifyDiagnosticHttpStatus(resp.status);
        return {
          reachable: cls.reachable,
          status: resp.status,
          badge: cls.badge,
          severity: cls.severity,
          detail: cls.reachable
            ? 'OAUTH2_TRACKS_OK · 1.8s fast-fail'
            : resp.status === 429
              ? 'RATE_LIMITED'
              : resp.status === 403
                ? 'WAF_BLOCKED'
                : `HTTP_${resp.status}`,
        };
      },
    ),

    timedProbe(
      'globe_adsb_lol_traces',
      'globe.adsb.lol ODbL Traces',
      async () => {
        const resp = await activeFetch(GLOBE_ADSB_LOL_TRACE_PROBE_URL, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'Accept-Encoding': 'gzip, br',
            'User-Agent': DIAG_USER_AGENT,
          },
          signal: AbortSignal.timeout(effectiveTraceTimeoutMs),
        });
        void resp.body?.cancel?.().catch?.(() => {});
        if (resp.status === 404) {
          return {
            reachable: true,
            status: 404,
            allow404Reachable: true,
            badge: 'HOST_OK',
            severity: 'ok',
            detail: 'ODBL_TRACE_HOST_REACHABLE_404',
          };
        }
        const cls = classifyDiagnosticHttpStatus(resp.status);
        return {
          reachable: cls.reachable,
          status: resp.status,
          badge: cls.badge,
          severity: cls.severity,
          detail: cls.reachable
            ? 'ODBL_TRACES_OK'
            : resp.status === 403
              ? 'WAF_BLOCKED'
              : `HTTP_${resp.status}`,
        };
      },
    ),
  ]);

  const telemetryProbes = await Promise.all(
    WEATHER_RF_REGIONAL_PROBE_SPECS.map((spec) =>
      timedProbe(spec.id, spec.label, async () => {
        const resp = await activeFetch(spec.url, {
          method: 'GET',
          headers: {
            Accept: 'application/json, text/html, */*',
            'User-Agent': DIAG_USER_AGENT,
          },
          signal: AbortSignal.timeout(Math.min(3_200, timeoutMs)),
        });
        void resp.body?.cancel?.().catch?.(() => {});
        const cls = classifyDiagnosticHttpStatus(resp.status);
        return {
          reachable: cls.reachable,
          status: resp.status,
          badge: cls.badge,
          severity: cls.severity,
          detail: cls.reachable
            ? spec.detailOk
            : resp.status === 429
              ? 'RATE_LIMITED'
              : resp.status === 403
                ? 'WAF_BLOCKED'
                : `HTTP_${resp.status}`,
        };
      }),
    ),
  );

  return {
    ok: true,
    checkedAt: new Date().toISOString(),
    statelessMode: false,
    envKeys,
    optionalKeys,
    militaryShield,
    gnssShield,
    passiveTapStats,
    waterfallStatus,
    feeds: probes,
    traceRelay: [passiveTapFeedRow, ...traceRelay],
    telemetryProbes,
  };
}

/**
 * Create the authenticated `/api/oliv/diagnostics/*` middleware.
 */
export function createDiagnosticsMiddleware({
  env = () => process.env,
  fetchImpl = null,
  timeoutMs = DIAGNOSTIC_PING_TIMEOUT_MS,
  traceTimeoutMs = null,
  openSkyOAuthTimeoutMs = null,
  openSkyTracksTimeoutMs = null,
  adsbFiSerializer = null,
  openSkyTokenManager = null,
  openSkyTracksBreaker = null,
  traceHostBreaker = null,
  getMilitaryShieldHealth = null,
  getGnssShieldHealth = null,
  getPassiveTapStats = null,
  getFlightWaterfallStatus = null,
} = {}) {
  return sameSiteGated(async (req, res, next) => {
    const currentEnv = env() || {};
    if (isAuthGateEnabled(currentEnv) && !req[OLIV_CLOUD_AUTH_VERIFIED]) {
      return sendJson(res, 401, {
        error: 'Authentication required',
        code: 'OLIV_AUTH_REQUIRED',
      });
    }

    const method = String(req.method || 'GET').toUpperCase();
    const parsedUrl = new URL(req.url || '/', 'http://localhost');
    const pathname = parsedUrl.pathname.replace(/\/+$/, '') || '/';

    if (pathname === '/ping' || pathname === '/') {
      if (method !== 'GET' && method !== 'POST') {
        res.setHeader('Allow', 'GET, POST');
        return sendJson(res, 405, { error: 'Method not allowed' });
      }
      const forceLive = parsedUrl.searchParams.get('live') === '1';
      const allowNetwork =
        forceLive || currentEnv.OLIV_STATELESS_NO_CACHE !== '1';
      const report = await runLiveFeedDiagnostics({
        currentEnv,
        fetchImpl,
        timeoutMs,
        traceTimeoutMs,
        openSkyOAuthTimeoutMs,
        openSkyTracksTimeoutMs,
        allowNetwork,
        adsbFiSerializer,
        openSkyTokenManager,
        openSkyTracksBreaker,
        traceHostBreaker,
        getMilitaryShieldHealth,
        getGnssShieldHealth,
        getPassiveTapStats,
        getFlightWaterfallStatus,
      });
      return sendJson(res, 200, report);
    }

    return next ? next() : sendJson(res, 404, { error: 'Not found' });
  });
}
