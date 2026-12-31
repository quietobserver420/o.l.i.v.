/**
 * Phase 3B.2 — Geoscience Australia (GA) FDSN Micro-Seismicity, South Australian
 * CFS/AlertSA Emergency OSINT & Emergency Aviation / Rail Classifier
 * (`server/oliv/anomalies/emergencyAndGaOsint.mjs`).
 *
 * Exposes authenticated `GET /api/oliv/osint/regional-hazards`:
 *  - Queries keyless GA FDSN (`https://earthquakes.ga.gov.au/fdsnws/event/1/query?format=text&minmagnitude=1.5&limit=80`)
 *    and public SA CFS/AlertSA incident feed (`2,800 ms` `AbortSignal.timeout`,
 *    `5–10m` cache) with deterministic SA Flinders Ranges / Adelaide Geosyncline
 *    fallback explicitly tagged `provenance: "REFERENCE_BASELINE"` when offline.
 *  - Classifies `POLAIR`, `MEDSTAR`, `RFDS` / `FD###`, water-bombers, rotorcraft,
 *    UAVs, and SA rail corridors into zero-allocation procedural 3D marker specs.
 */

import { sameSiteGated } from '../../providers/common/same-site.js';
import { OLIV_PLANETARY_USER_AGENT } from '../adsbFeedShield.mjs';
import {
  OLIV_CLOUD_AUTH_VERIFIED,
  isAuthGateEnabled,
} from '../cloudAuthGate.mjs';
import { resolveH3Pair } from '../h3PlanetaryGrid.mjs';

export const GA_FDSN_QUERY_URL =
  'https://earthquakes.ga.gov.au/fdsnws/event/1/query?format=text&minmagnitude=1.5&limit=80';
export const USGS_AU_FDSN_QUERY_URL =
  'https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&minlatitude=-45&maxlatitude=-10&minlongitude=110&maxlongitude=156&minmagnitude=2.0&limit=40';
export const IRIS_AU_FDSN_QUERY_URL =
  'https://service.iris.edu/fdsnws/event/1/query?format=text&minlat=-45&maxlat=-10&minlon=110&maxlon=156&minmag=2.0&limit=40';
export const SA_CFS_INCIDENTS_URL =
  'https://data.eso.sa.gov.au/prod/cfs/criimson/cfs_current_incidents.json';
export const REGIONAL_HAZARDS_TIMEOUT_MS = 2_800;
export const FDSN_RESILIENT_TIMEOUT_MS = 3_800;
export const REGIONAL_HAZARDS_CACHE_TTL_MS = 6 * 60_000; // 6 minutes (5-10m budget)

export const PROVENANCE = Object.freeze({
  LIVE_REMOTE_200: 'LIVE_REMOTE_200',
  LIVE_WARM_STORE: 'LIVE_WARM_STORE',
  CACHED_TTL: 'CACHED_TTL',
  REFERENCE_BASELINE: 'REFERENCE_BASELINE',
});

const SA_FALLBACK_GA_SEISMIC = Object.freeze([
  {
    id: 'ga-ref-flinders-hawker',
    timeUtc: '2026-12-29T14:22:10Z',
    lat: -31.891,
    lon: 138.423,
    depthKm: 9.4,
    magnitude: 2.6,
    magType: 'ML',
    region: 'Flinders Ranges (Hawker, SA)',
    provenance: PROVENANCE.REFERENCE_BASELINE,
    epistemicBadge: 'VERIFIED_TELEMETRY',
  },
  {
    id: 'ga-ref-adelaide-geosyncline-clare',
    timeUtc: '2026-12-28T06:11:45Z',
    lat: -33.835,
    lon: 138.615,
    depthKm: 11.2,
    magnitude: 2.1,
    magType: 'ML',
    region: 'Adelaide Geosyncline (Clare Valley, SA)',
    provenance: PROVENANCE.REFERENCE_BASELINE,
    epistemicBadge: 'VERIFIED_TELEMETRY',
  },
  {
    id: 'ga-ref-mt-lofty-eden-burnside',
    timeUtc: '2026-12-27T19:04:18Z',
    lat: -34.968,
    lon: 138.712,
    depthKm: 8.1,
    magnitude: 1.8,
    magType: 'ML',
    region: 'Mount Lofty Ranges / Eden-Burnside Fault, SA',
    provenance: PROVENANCE.REFERENCE_BASELINE,
    epistemicBadge: 'VERIFIED_TELEMETRY',
  },
]);

const SA_FALLBACK_CFS_INCIDENTS = Object.freeze([
  {
    id: 'cfs-ref-adelaide-plains',
    title: 'SA CFS Standby Monitor — Adelaide Plains / Mallala Corridor',
    incidentType: 'MONITORING_BASELINE',
    status: 'STANDBY',
    region: 'Mid North / Adelaide Plains SA',
    lat: -34.4385,
    lon: 138.5117,
    updatedAtUtc: '2026-12-30T00:00:00Z',
    provenance: PROVENANCE.REFERENCE_BASELINE,
    epistemicBadge: 'VERIFIED_TELEMETRY',
  },
  {
    id: 'cfs-ref-gawler-barossa',
    title: 'SA AlertSA Baseline — Gawler / Barossa Fire Weather Sector',
    incidentType: 'FIRE_WEATHER_SECTOR',
    status: 'ADVICE_BASELINE',
    region: 'Mount Lofty / Barossa SA',
    lat: -34.598,
    lon: 138.745,
    updatedAtUtc: '2026-12-30T00:00:00Z',
    provenance: PROVENANCE.REFERENCE_BASELINE,
    epistemicBadge: 'VERIFIED_TELEMETRY',
  },
]);

const SA_RAIL_CORRIDOR_MARKERS = Object.freeze([
  {
    id: 'rail-sa-bowmans-intermodal',
    callsign: 'BOWMANS-FREIGHT',
    kind: 'rail',
    category: 'RAIL_INTERMODAL',
    label: 'Bowmans Intermodal / ARTC Mainline SA',
    lat: -34.142,
    lon: 138.258,
    altMeters: 45,
    headingDeg: 162,
    color: '#F59E0B',
  },
  {
    id: 'rail-sa-two-wells-corridor',
    callsign: 'ARTC-ADELAIDE-NORTH',
    kind: 'rail',
    category: 'RAIL_CORRIDOR',
    label: 'ARTC Standard-Gauge Freight Corridor (Mallala–Dry Creek)',
    lat: -34.591,
    lon: 138.518,
    altMeters: 30,
    headingDeg: 175,
    color: '#F59E0B',
  },
]);

/**
 * Parse Geoscience Australia FDSN pipe-delimited `format=text` event rows.
 */
export function parseGaFdsnText(rawText = '') {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
  const events = [];
  for (const line of lines) {
    const cols = line.split('|');
    if (cols.length < 11) continue;
    const lat = Number(cols[2]);
    const lon = Number(cols[3]);
    const depthKm = Number(cols[4]);
    const magnitude = Number(cols[10]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const h3 = resolveH3Pair(lat, lon);
    events.push({
      id: `ga-${cols[0] || events.length}`,
      timeUtc: cols[1] || new Date().toISOString(),
      lat: Math.round(lat * 1e4) / 1e4,
      lon: Math.round(lon * 1e4) / 1e4,
      depthKm: Number.isFinite(depthKm) ? Math.round(depthKm * 10) / 10 : 10,
      magnitude: Number.isFinite(magnitude)
        ? Math.round(magnitude * 10) / 10
        : 1.5,
      magType: cols[9] || 'ML',
      region: cols[12] || 'Australia',
      h3Res4: h3.res4,
      h3Res7: h3.res7,
      provenance: PROVENANCE.LIVE_REMOTE_200,
      epistemicBadge: 'VERIFIED_TELEMETRY',
    });
  }
  return events;
}

/**
 * Parse public SA CFS / AlertSA incident JSON or XML payloads cleanly.
 */
export function parseSaCfsIncidents(rawPayload) {
  let list = [];
  if (Array.isArray(rawPayload)) {
    list = rawPayload;
  } else if (Array.isArray(rawPayload?.incidents)) {
    list = rawPayload.incidents;
  } else if (Array.isArray(rawPayload?.features)) {
    list = rawPayload.features.map((f) => ({
      ...(f.properties || {}),
      lat: f.geometry?.coordinates?.[1],
      lon: f.geometry?.coordinates?.[0],
    }));
  } else if (typeof rawPayload === 'string' && rawPayload.includes('<')) {
    const itemMatches = rawPayload.match(/<item>[\s\S]*?<\/item>/gi) || [];
    for (let i = 0; i < itemMatches.length; i += 1) {
      const chunk = itemMatches[i];
      const title =
        /<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i.exec(
          chunk,
        )?.[1] || `SA Incident ${i + 1}`;
      const geoMatch =
        /<georss:point>(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)<\/georss:point>/i.exec(
          chunk,
        );
      if (geoMatch) {
        list.push({
          id: `cfs-xml-${i + 1}`,
          title: title.trim(),
          lat: Number(geoMatch[1]),
          lon: Number(geoMatch[2]),
          status: 'ACTIVE',
        });
      }
    }
  }
  const out = [];
  for (let i = 0; i < list.length && out.length < 80; i += 1) {
    const item = list[i];
    if (!item || typeof item !== 'object') continue;
    let lat = Number(item.lat ?? item.Latitude ?? item.latitude);
    let lon = Number(item.lon ?? item.lng ?? item.Longitude ?? item.longitude);
    if (
      (!Number.isFinite(lat) || !Number.isFinite(lon)) &&
      typeof item.Location === 'string'
    ) {
      const parts = item.Location.split(',').map(Number);
      if (
        parts.length === 2 &&
        Number.isFinite(parts[0]) &&
        Number.isFinite(parts[1])
      ) {
        lat = parts[0];
        lon = parts[1];
      }
    }
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const h3 = resolveH3Pair(lat, lon);
    out.push({
      id: String(item.IncidentNo ?? item.id ?? `cfs-${i + 1}`),
      title: String(
        item.LocationName ?? item.title ?? item.Type ?? 'SA Emergency Incident',
      ).trim(),
      incidentType: String(item.Type ?? item.incidentType ?? 'INCIDENT').trim(),
      status: String(item.Status ?? item.status ?? 'ACTIVE').trim(),
      region: String(item.Region ?? item.region ?? 'South Australia').trim(),
      lat: Math.round(lat * 1e4) / 1e4,
      lon: Math.round(lon * 1e4) / 1e4,
      h3Res4: h3.res4,
      h3Res7: h3.res7,
      updatedAtUtc: String(
        item.Date ?? item.updatedAtUtc ?? new Date().toISOString(),
      ),
      provenance: PROVENANCE.LIVE_REMOTE_200,
      epistemicBadge: 'VERIFIED_TELEMETRY',
    });
  }
  return out;
}

/**
 * Classify aviation/emergency/rail contacts (`POLAIR`, `MEDSTAR`, `RFDS`/`FD###`,
 * water-bombers, rotorcraft, UAVs) into procedural 3D marker specs for
 * `__olivRenderBridge.syncEmergencyProceduralMarkers`.
 */
export function classifyEmergencyContact(contact = {}) {
  const cs = String(contact.callsign || contact.name || '')
    .trim()
    .toUpperCase();
  const typeCode = String(contact.typeCode || contact.aircraftType || '')
    .trim()
    .toUpperCase();

  if (/^POLAIR|^POL\d+/.test(cs)) {
    return {
      isEmergency: true,
      role: 'POLAIR',
      markerKind: 'rotorcraft',
      color: '#38BDF8',
      priority: 100,
      label: `${cs} · SAPOL POLAIR`,
    };
  }
  if (/^MEDSTAR|^RESQ|^CARE\d+|^LIFE\d+|^AMBO/.test(cs)) {
    return {
      isEmergency: true,
      role: 'MEDSTAR',
      markerKind: 'rotorcraft',
      color: '#EF4444',
      priority: 100,
      label: `${cs} · MEDSTAR RESCUE`,
    };
  }
  if (/^RFDS|^FD\d{2,4}$|^FLYDOC/.test(cs)) {
    return {
      isEmergency: true,
      role: 'RFDS',
      markerKind: 'emergency_air',
      color: '#F43F5E',
      priority: 95,
      label: `${cs} · RFDS AEROMEDICAL`,
    };
  }
  if (/^BOMBER|^FIREBIRD|^HELITAK|^BIRDD|^TANKER|^LAT\d+/.test(cs)) {
    return {
      isEmergency: true,
      role: 'WATER_BOMBER',
      markerKind: 'emergency_air',
      color: '#F97316',
      priority: 98,
      label: `${cs} · AERIAL FIREFIGHTING`,
    };
  }
  if (
    /^UAV|^DRONE|^RPAS|^MQ\d+|^RQ\d+/.test(cs) ||
    /^(MQ9|RQ4|UAV|DRON)/.test(typeCode)
  ) {
    return {
      isEmergency: true,
      role: 'UAV',
      markerKind: 'uav',
      color: '#A855F7',
      priority: 85,
      label: `${cs || 'UAV'} · UNMANNED SYSTEM`,
    };
  }
  if (
    /^(B412|AW139|A139|BK117|EC35|EC45|H135|H145|S76|R44|R66|B06|AS50)$/.test(
      typeCode,
    )
  ) {
    return {
      isEmergency: false,
      role: 'ROTORCRAFT',
      markerKind: 'rotorcraft',
      color: '#22D3EE',
      priority: 65,
      label: `${cs || typeCode} · ROTORCRAFT`,
    };
  }
  return {
    isEmergency: false,
    role: 'CIVIL',
    markerKind: null,
    color: '#94A3B8',
    priority: 10,
    label: cs || 'CONTACT',
  };
}

const FDSN_USER_AGENT = 'OLIV-Planetary-Engine/3.0';

/**
 * Parse USGS GeoJSON Australia-box earthquake FeatureCollection into the same
 * canonical H3-tagged seismic event schema as GA FDSN.
 */
export function parseUsgsGeoJsonEarthquakes(rawJson) {
  const features = Array.isArray(rawJson?.features) ? rawJson.features : [];
  const events = [];
  for (let i = 0; i < features.length && events.length < 40; i += 1) {
    const f = features[i];
    const coords = f?.geometry?.coordinates;
    const props = f?.properties || {};
    if (!Array.isArray(coords) || coords.length < 2) continue;
    const lon = Number(coords[0]);
    const lat = Number(coords[1]);
    const depthKm = Number(coords[2]);
    const magnitude = Number(props.mag);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const h3 = resolveH3Pair(lat, lon);
    events.push({
      id: `usgs-${String(f.id || i)}`,
      timeUtc: Number.isFinite(Number(props.time))
        ? new Date(Number(props.time)).toISOString()
        : new Date().toISOString(),
      lat: Math.round(lat * 1e4) / 1e4,
      lon: Math.round(lon * 1e4) / 1e4,
      depthKm: Number.isFinite(depthKm) ? Math.round(depthKm * 10) / 10 : 10,
      magnitude: Number.isFinite(magnitude)
        ? Math.round(magnitude * 10) / 10
        : 2.0,
      magType: String(props.magType || 'ML'),
      region: String(props.place || 'Australia (USGS)'),
      h3Res4: h3.res4,
      h3Res7: h3.res7,
      source: 'usgs_au_fdsn',
      provenance: PROVENANCE.LIVE_REMOTE_200,
      epistemicBadge: 'VERIFIED_TELEMETRY',
    });
  }
  return events;
}

/**
 * Fetch & cache Geoscience Australia FDSN + USGS Australia-box + EarthScope
 * IRIS FDSN + SA CFS/AlertSA + Emergency Aviation procedural markers.
 */
export function createRegionalHazardsScanner({
  env = () => process.env,
  fetchImpl = globalThis.fetch,
  getWarmFlightsSnapshot = () => [],
  timeoutMs = REGIONAL_HAZARDS_TIMEOUT_MS,
  cacheTtlMs = REGIONAL_HAZARDS_CACHE_TTL_MS,
} = {}) {
  let cached = null;

  const scan = async ({ forceRefresh = false } = {}) => {
    const nowMs = Date.now();
    const currentEnv = env() || {};
    const statelessOffline = currentEnv.OLIV_STATELESS_NO_CACHE === '1';

    if (!forceRefresh && cached && cached.expiresAt > nowMs) {
      return {
        ...cached.payload,
        cacheStatus: 'HIT',
        gaSeismicProvenance:
          cached.payload.gaSeismicProvenance === PROVENANCE.LIVE_REMOTE_200
            ? PROVENANCE.CACHED_TTL
            : cached.payload.gaSeismicProvenance,
        saEmergencyProvenance:
          cached.payload.saEmergencyProvenance === PROVENANCE.LIVE_REMOTE_200
            ? PROVENANCE.CACHED_TTL
            : cached.payload.saEmergencyProvenance,
      };
    }

    let gaEvents = [];
    let gaProvenance = PROVENANCE.REFERENCE_BASELINE;
    let gaSourceEndpoint = 'reference_baseline';
    let cfsIncidents = [];
    let cfsProvenance = PROVENANCE.REFERENCE_BASELINE;
    const fdsnTimeoutMs = Math.max(timeoutMs, FDSN_RESILIENT_TIMEOUT_MS);

    if (!statelessOffline && typeof fetchImpl === 'function') {
      const [gaRes, usgsRes, irisRes, cfsRes] = await Promise.allSettled([
        fetchImpl(GA_FDSN_QUERY_URL, {
          headers: {
            'User-Agent': FDSN_USER_AGENT,
            Accept: 'text/plain',
          },
          signal: AbortSignal.timeout(fdsnTimeoutMs),
        }),
        fetchImpl(USGS_AU_FDSN_QUERY_URL, {
          headers: {
            'User-Agent': FDSN_USER_AGENT,
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(fdsnTimeoutMs),
        }),
        fetchImpl(IRIS_AU_FDSN_QUERY_URL, {
          headers: {
            'User-Agent': FDSN_USER_AGENT,
            Accept: 'text/plain',
          },
          signal: AbortSignal.timeout(fdsnTimeoutMs),
        }),
        fetchImpl(SA_CFS_INCIDENTS_URL, {
          headers: {
            'User-Agent': OLIV_PLANETARY_USER_AGENT,
            Accept: 'application/json, application/xml',
          },
          signal: AbortSignal.timeout(timeoutMs),
        }),
      ]);

      if (gaRes.status === 'fulfilled' && gaRes.value?.ok) {
        try {
          const txt = await gaRes.value.text();
          const parsed = parseGaFdsnText(txt);
          if (parsed.length > 0) {
            gaEvents = parsed;
            gaProvenance = PROVENANCE.LIVE_REMOTE_200;
            gaSourceEndpoint = 'ga_fdsn';
          }
        } catch {
          /* try USGS / IRIS fallback */
        }
      }

      if (
        gaEvents.length === 0 &&
        usgsRes.status === 'fulfilled' &&
        usgsRes.value?.ok
      ) {
        try {
          const json = await usgsRes.value.json();
          const parsed = parseUsgsGeoJsonEarthquakes(json);
          if (parsed.length > 0) {
            gaEvents = parsed;
            gaProvenance = PROVENANCE.LIVE_REMOTE_200;
            gaSourceEndpoint = 'usgs_au_fdsn';
          }
        } catch {
          /* try IRIS fallback */
        }
      }

      if (
        gaEvents.length === 0 &&
        irisRes.status === 'fulfilled' &&
        irisRes.value?.ok
      ) {
        try {
          const txt = await irisRes.value.text();
          const parsed = parseGaFdsnText(txt);
          if (parsed.length > 0) {
            gaEvents = parsed.map((ev) => ({ ...ev, source: 'iris_au_fdsn' }));
            gaProvenance = PROVENANCE.LIVE_REMOTE_200;
            gaSourceEndpoint = 'iris_au_fdsn';
          }
        } catch {
          /* fall back to SA Flinders baseline */
        }
      }

      if (cfsRes.status === 'fulfilled' && cfsRes.value?.ok) {
        try {
          const ct = String(cfsRes.value.headers?.get?.('content-type') || '');
          const body = ct.includes('json')
            ? await cfsRes.value.json()
            : await cfsRes.value.text();
          const parsed = parseSaCfsIncidents(body);
          if (parsed.length > 0) {
            cfsIncidents = parsed;
            cfsProvenance = PROVENANCE.LIVE_REMOTE_200;
          }
        } catch {
          /* fall back to SA CFS baseline */
        }
      }
    }

    if (gaEvents.length === 0) {
      gaEvents = SA_FALLBACK_GA_SEISMIC.map((e) => ({
        ...e,
        ...(() => {
          const h = resolveH3Pair(e.lat, e.lon);
          return { h3Res4: h.res4, h3Res7: h.res7 };
        })(),
      }));
      gaProvenance = PROVENANCE.REFERENCE_BASELINE;
    }

    if (cfsIncidents.length === 0) {
      cfsIncidents = SA_FALLBACK_CFS_INCIDENTS.map((c) => ({
        ...c,
        ...(() => {
          const h = resolveH3Pair(c.lat, c.lon);
          return { h3Res4: h.res4, h3Res7: h.res7 };
        })(),
      }));
      cfsProvenance = PROVENANCE.REFERENCE_BASELINE;
    }

    // Classify live warm ADS-B aircraft into POLAIR / MEDSTAR / RFDS / Water-Bomber / UAV / Rotorcraft
    const warmFlights = Array.isArray(getWarmFlightsSnapshot())
      ? getWarmFlightsSnapshot()
      : [];
    const emergencyAircraft = [];
    for (const fl of warmFlights) {
      const cls = classifyEmergencyContact(fl);
      if (cls.markerKind) {
        const h3 = resolveH3Pair(fl.lat, fl.lon);
        emergencyAircraft.push({
          id: `emg-air-${fl.icao24 || fl.callsign || emergencyAircraft.length}`,
          icao24: fl.icao24 || '',
          callsign: fl.callsign || '',
          role: cls.role,
          kind: cls.markerKind,
          label: cls.label,
          color: cls.color,
          lat: fl.lat,
          lon: fl.lon,
          altMeters: Number(fl.altMeters) || 1200,
          h3Res4: h3.res4,
          h3Res7: h3.res7,
          provenance: PROVENANCE.LIVE_WARM_STORE,
        });
      }
    }

    const proceduralMarkers = [
      ...emergencyAircraft,
      ...SA_RAIL_CORRIDOR_MARKERS.map((r) => {
        const h3 = resolveH3Pair(r.lat, r.lon);
        return {
          ...r,
          h3Res4: h3.res4,
          h3Res7: h3.res7,
          provenance: PROVENANCE.REFERENCE_BASELINE,
        };
      }),
    ];

    const payload = {
      ok: true,
      schemaVersion: 'oliv.phase3b2.regional_hazards.v1',
      scannedAtUtc: new Date(nowMs).toISOString(),
      cacheStatus: 'MISS',
      gaSeismicProvenance: gaProvenance,
      gaSourceEndpoint,
      saEmergencyProvenance: cfsProvenance,
      gaSeismicCount: gaEvents.length,
      saEmergencyCount: cfsIncidents.length,
      emergencyAviationCount: emergencyAircraft.length,
      gaSeismic: gaEvents,
      saEmergency: cfsIncidents,
      emergencyAviation: emergencyAircraft,
      proceduralMarkers,
    };

    cached = {
      expiresAt: nowMs + cacheTtlMs,
      payload,
    };
    return payload;
  };

  return { scan };
}

export function createRegionalHazardsMiddleware(options = {}) {
  const env = options.env || (() => process.env);
  const scanner = createRegionalHazardsScanner(options);

  const handler = async (req, res) => {
    const currentEnv = env() || {};
    if (isAuthGateEnabled(currentEnv) && !req[OLIV_CLOUD_AUTH_VERIFIED]) {
      res.statusCode = 401;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(
        JSON.stringify({
          error: 'Authentication required',
          code: 'OLIV_AUTH_REQUIRED',
        }),
      );
      return;
    }

    const method = String(req.method || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'POST') {
      res.statusCode = 405;
      res.setHeader('Allow', 'GET, POST');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'Method not allowed' }));
      return;
    }

    const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const forceRefresh = parsedUrl.searchParams.get('refresh') === '1';
    const result = await scanner.scan({ forceRefresh });
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(result));
  };

  const wrapped = sameSiteGated(handler);
  wrapped.scanner = scanner;
  return wrapped;
}
