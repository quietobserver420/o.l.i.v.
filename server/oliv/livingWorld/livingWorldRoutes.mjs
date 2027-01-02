/**
 * Phase 3B.4 — Living World Multi-Domain Density & Keyless AEMO `SA1` Grid Engine
 * (`server/oliv/livingWorld/livingWorldRoutes.mjs`).
 *
 * Mounted at `/api/oliv/living-world` inside `olivServerPlugin` (identical in
 * Vite dev & production `cloudrunServer.mjs`), behind `cloudAuthGate` +
 * defense-in-depth `sameSiteGated` and `OLIV_CLOUD_AUTH_VERIFIED`:
 *  - `GET /air`        — Staggered 6-hub Australian `250 nm` ADS-B ring store
 *                        (`90s` per-hub TTL, `>= 1,150 ms` spacing via
 *                        `adsb.fi/api/v3` -> `adsb.lol/v2/point`), ADS-B
 *                        `B1/B2/B4/B6` gliders/UAV + `2.5s` OGN enrichment, and
 *                        isolated `15m` (`900s`) `avioadsb.org/v1/acars` cache
 *                        with 2-char OOOI label decoding & CC BY-NC 4.0 credit.
 *  - `GET /transit-sa` — `15s`-cached Adelaide Metro GTFS-RT with zero-dependency
 *                        binary `gtfs-realtime.proto` decoder + official `/debug`
 *                        text-proto fallback + SA DIT diurnal AADT arterial flow.
 *  - `GET /grid-sa1`   — `5m`-cached keyless AEMO `ELEC_NEM_SUMMARY` (`SA1` +
 *                        `VIC1`) MW/price telemetry overlaid onto Torrens Island,
 *                        Hornsdale, Templers, Bungama & Summerfield substations.
 *  - `GET /corridors`  — AMSA Coastal Shipping Lanes & Airservices AU PRD volumes.
 *
 * Scale-to-Zero Hygiene:
 *  - ZERO unconditional `setInterval` timers; all upstream refreshes happen
 *    strictly on demand when a client requests a route.
 */

import { sameSiteGated } from '../../providers/common/same-site.js';
import { OLIV_PLANETARY_USER_AGENT } from '../adsbFeedShield.mjs';
import {
  OLIV_CLOUD_AUTH_VERIFIED,
  isAuthGateEnabled,
} from '../cloudAuthGate.mjs';
import { haversineKm } from '../h3PlanetaryGrid.mjs';
import { sanitizeEnvSecret } from '../upstashCache.mjs';

export const LIVING_WORLD_USER_AGENT = OLIV_PLANETARY_USER_AGENT;
export const AU_AIR_HUB_TTL_MS = 90_000;
export const AU_AIR_HUB_SPACING_MS = 1_150;
export const AVIOADSB_ACARS_TTL_MS = 900_000; // 15 minutes (<= 96 req/day)
export const AVIOADSB_ATTRIBUTION = 'Data: AvioADSB (CC BY-NC 4.0)';
export const ADELAIDE_GTFS_RT_URL =
  'https://gtfs.adelaidemetro.com.au/v1/realtime/vehicle_positions';
export const ADELAIDE_GTFS_RT_DEBUG_URL =
  'https://gtfs.adelaidemetro.com.au/v1/realtime/vehicle_positions/debug';
export const ADELAIDE_GTFS_TTL_MS = 15_000;
export const AEMO_NEM_SUMMARY_URL =
  'https://visualisations.aemo.com.au/aemo/apps/api/report/ELEC_NEM_SUMMARY';
export const AEMO_GRID_TTL_MS = 5 * 60_000;
export const OGN_TIMEOUT_MS = 2_500;

export const AU_MULTI_HUB_RING = Object.freeze([
  Object.freeze({
    id: 'adelaide_mallala',
    name: 'Adelaide / Mallala',
    lat: -34.62,
    lon: 138.55,
    distNm: 250,
  }),
  Object.freeze({
    id: 'melbourne',
    name: 'Melbourne',
    lat: -37.81,
    lon: 144.96,
    distNm: 250,
  }),
  Object.freeze({
    id: 'sydney',
    name: 'Sydney',
    lat: -33.87,
    lon: 151.21,
    distNm: 250,
  }),
  Object.freeze({
    id: 'brisbane',
    name: 'Brisbane',
    lat: -27.47,
    lon: 153.03,
    distNm: 250,
  }),
  Object.freeze({
    id: 'perth',
    name: 'Perth',
    lat: -31.95,
    lon: 115.86,
    distNm: 250,
  }),
  Object.freeze({
    id: 'darwin',
    name: 'Darwin',
    lat: -12.46,
    lon: 130.84,
    distNm: 250,
  }),
]);

export const ACARS_OOOI_LABELS = Object.freeze({
  QA: 'OUT Gate',
  QP: 'OUT Gate',
  QB: 'OFF Runway',
  QQ: 'OFF Runway',
  QF: 'OFF Runway',
  QC: 'ON Landing',
  QR: 'ON Landing',
  QD: 'IN Gate',
  QS: 'IN Gate',
  H1: 'FMS/Pos/Maint',
  Q0: 'Link Test',
  SA: 'Link Advisory',
  MA: 'MIAM Compressed',
});

export const SA1_SUBSTATIONS = Object.freeze([
  Object.freeze({
    id: 'sub-torrens-island',
    name: 'Torrens Island 275kV / BESS',
    lat: -34.8056,
    lon: 138.5238,
    voltageKv: 275,
    role: 'Thermal & 250MW BESS Hub',
    regionId: 'SA1',
  }),
  Object.freeze({
    id: 'sub-hornsdale',
    name: 'Hornsdale Power Reserve 275kV',
    lat: -33.0856,
    lon: 138.5403,
    voltageKv: 275,
    role: 'Wind & 150MW Grid-Forming BESS',
    regionId: 'SA1',
  }),
  Object.freeze({
    id: 'sub-templers',
    name: 'Templers West 132kV / BESS',
    lat: -34.4775,
    lon: 138.7165,
    voltageKv: 132,
    role: 'Mid-North 111MW/291MWh BESS',
    regionId: 'SA1',
  }),
  Object.freeze({
    id: 'sub-bungama',
    name: 'Bungama 275kV Interconnect',
    lat: -33.1755,
    lon: 138.0972,
    voltageKv: 275,
    role: 'Port Pirie / Eyre Peninsula Trunk',
    regionId: 'SA1',
  }),
  Object.freeze({
    id: 'sub-summerfield',
    name: 'Summerfield / Robertstown-Heywood',
    lat: -34.8295,
    lon: 139.2768,
    voltageKv: 275,
    role: 'SA1-VIC1 Heywood Interconnector',
    regionId: 'SA1',
  }),
]);

export const SA_ARTERIAL_CORRIDORS = Object.freeze([
  Object.freeze({
    id: 'a1-port-wakefield',
    name: 'A1 Port Wakefield Hwy (Mallala / Two Wells)',
    aadtPeak: 28_400,
    speedLimitKmh: 110,
    points: Object.freeze([
      [-34.845, 138.606],
      [-34.725, 138.562],
      [-34.594, 138.516],
      [-34.442, 138.442],
      [-34.185, 138.148],
    ]),
  }),
  Object.freeze({
    id: 'm2-northern-expy',
    name: 'M2 Northern Expressway (Gawler - Waterloo Cnr)',
    aadtPeak: 46_200,
    speedLimitKmh: 110,
    points: Object.freeze([
      [-34.742, 138.609],
      [-34.678, 138.662],
      [-34.614, 138.716],
      [-34.596, 138.751],
    ]),
  }),
  Object.freeze({
    id: 'a20-main-north',
    name: 'A20 Main North Rd (Gepps Cross - Gawler)',
    aadtPeak: 54_800,
    speedLimitKmh: 80,
    points: Object.freeze([
      [-34.842, 138.608],
      [-34.775, 138.645],
      [-34.716, 138.672],
      [-34.661, 138.704],
      [-34.599, 138.745],
    ]),
  }),
  Object.freeze({
    id: 'a20-sturt-hwy',
    name: 'A20 Sturt Hwy (Gawler - Barossa - Truro)',
    aadtPeak: 22_600,
    speedLimitKmh: 110,
    points: Object.freeze([
      [-34.595, 138.752],
      [-34.544, 138.868],
      [-34.478, 138.985],
      [-34.409, 139.124],
    ]),
  }),
  Object.freeze({
    id: 'm1-south-eastern-fwy',
    name: 'M1 South Eastern Fwy (Adelaide - Murray Bridge)',
    aadtPeak: 61_500,
    speedLimitKmh: 110,
    points: Object.freeze([
      [-34.956, 138.642],
      [-35.004, 138.724],
      [-35.064, 138.862],
      [-35.125, 139.274],
    ]),
  }),
]);

export const AMSA_SHIPPING_LANES = Object.freeze([
  Object.freeze({
    id: 'amsa-spencer-gulf',
    name: 'AMSA Spencer Gulf / Whyalla Iron Ore Lane',
    widthKm: 18,
    coords: Object.freeze([
      [-35.65, 136.45],
      [-34.85, 137.18],
      [-33.85, 137.56],
      [-33.05, 137.64],
    ]),
  }),
  Object.freeze({
    id: 'amsa-gulf-st-vincent',
    name: 'AMSA Gulf St Vincent / Port Adelaide Approach',
    widthKm: 16,
    coords: Object.freeze([
      [-35.82, 137.92],
      [-35.38, 138.12],
      [-34.82, 138.44],
      [-34.77, 138.48],
    ]),
  }),
  Object.freeze({
    id: 'amsa-bass-strait',
    name: 'AMSA Bass Strait TSS (East-West Trunk)',
    widthKm: 28,
    coords: Object.freeze([
      [-38.55, 141.45],
      [-39.15, 144.4],
      [-39.22, 146.9],
      [-38.05, 149.75],
    ]),
  }),
  Object.freeze({
    id: 'amsa-east-coast',
    name: 'AMSA Sydney - Brisbane Coastal Highway',
    widthKm: 24,
    coords: Object.freeze([
      [-33.84, 151.34],
      [-32.92, 151.92],
      [-30.35, 153.35],
      [-27.18, 153.38],
    ]),
  }),
]);

export const AU_PRD_AIRSPACE_VOLUMES = Object.freeze([
  Object.freeze({
    id: 'R212',
    name: 'R212 Woomera Prohibited Area (WPA)',
    kind: 'PROHIBITED_RESTRICTED',
    floorFt: 0,
    ceilingFt: 60_000,
    centerLat: -30.92,
    centerLon: 136.53,
    radiusKm: 145,
    status: 'ACTIVE_MONITORED',
  }),
  Object.freeze({
    id: 'R223',
    name: 'R223 RAAF Base Edinburgh Military TMA',
    kind: 'MILITARY_RESTRICTED',
    floorFt: 0,
    ceilingFt: 12_500,
    centerLat: -34.7025,
    centerLon: 138.6208,
    radiusKm: 22,
    status: 'ACTIVE_MONITORED',
  }),
  Object.freeze({
    id: 'R231',
    name: 'R231 Buckland Park Atmospheric & Proof Range',
    kind: 'RESTRICTED_RANGE',
    floorFt: 0,
    ceilingFt: 18_000,
    centerLat: -34.6169,
    centerLon: 138.4689,
    radiusKm: 16,
    status: 'ACTIVE_MONITORED',
  }),
  Object.freeze({
    id: 'R244',
    name: 'R244 Cultana Military Training Area',
    kind: 'MILITARY_RESTRICTED',
    floorFt: 0,
    ceilingFt: 25_000,
    centerLat: -32.89,
    centerLon: 137.59,
    radiusKm: 32,
    status: 'ACTIVE_MONITORED',
  }),
  Object.freeze({
    id: 'R405',
    name: 'R405 Sydney Harbour / Holsworthy Restricted',
    kind: 'RESTRICTED_METRO',
    floorFt: 0,
    ceilingFt: 4_500,
    centerLat: -33.856,
    centerLon: 151.215,
    radiusKm: 14,
    status: 'ACTIVE_MONITORED',
  }),
]);

const SA_SOARING_BASELINE = Object.freeze([
  Object.freeze({
    hex: '7c81a1',
    callsign: 'VH-GSA1',
    category: 'B1',
    kind: 'glider',
    lat: -34.599,
    lon: 138.719,
    altFt: 4_200,
    speedKt: 56,
    heading: 38,
    corridor: 'Gawler Soaring Club (YGWA)',
    provenance: 'REFERENCE_BASELINE',
  }),
  Object.freeze({
    hex: '7c81b4',
    callsign: 'VH-BAL2',
    category: 'B1',
    kind: 'glider',
    lat: -34.144,
    lon: 138.419,
    altFt: 5_100,
    speedKt: 62,
    heading: 15,
    corridor: 'Balaklava Gliding Club (YBLV)',
    provenance: 'REFERENCE_BASELINE',
  }),
  Object.freeze({
    hex: '7c81c7',
    callsign: 'VH-WKR3',
    category: 'B1',
    kind: 'glider',
    lat: -34.185,
    lon: 140.029,
    altFt: 6_800,
    speedKt: 68,
    heading: 285,
    corridor: 'Waikerie Riverland Soaring (YWKI)',
    provenance: 'REFERENCE_BASELINE',
  }),
  Object.freeze({
    hex: '7c81d9',
    callsign: 'VH-STF4',
    category: 'B4',
    kind: 'ultralight',
    lat: -34.397,
    lon: 139.276,
    altFt: 3_400,
    speedKt: 54,
    heading: 192,
    corridor: 'Stonefield Thermal Corridor',
    provenance: 'REFERENCE_BASELINE',
  }),
]);

const ADELAIDE_TRANSIT_BASELINE = Object.freeze([
  Object.freeze({
    id: 'AM-GAW-101',
    routeId: 'GAW',
    label: 'Gawler Line EMU 4012',
    mode: 'train',
    lat: -34.678,
    lon: 138.678,
    bearing: 18,
    speedKmh: 76,
    status: 'IN_TRANSIT_TO',
  }),
  Object.freeze({
    id: 'AM-OUT-204',
    routeId: 'OUTHA',
    label: 'Outer Harbor Railcar 3118',
    mode: 'train',
    lat: -34.844,
    lon: 138.504,
    bearing: 312,
    speedKmh: 58,
    status: 'IN_TRANSIT_TO',
  }),
  Object.freeze({
    id: 'AM-SEA-309',
    routeId: 'SEAFRD',
    label: 'Seaford Electric 4025',
    mode: 'train',
    lat: -35.025,
    lon: 138.532,
    bearing: 194,
    speedKmh: 84,
    status: 'IN_TRANSIT_TO',
  }),
  Object.freeze({
    id: 'AM-OBN-412',
    routeId: 'J1',
    label: 'O-Bahn Guided Bus 1422',
    mode: 'bus',
    lat: -34.872,
    lon: 138.668,
    bearing: 52,
    speedKmh: 88,
    status: 'IN_TRANSIT_TO',
  }),
  Object.freeze({
    id: 'AM-TRM-501',
    routeId: 'GLNELG',
    label: 'Glenelg Citadis Tram 108',
    mode: 'tram',
    lat: -34.959,
    lon: 138.559,
    bearing: 235,
    speedKmh: 42,
    status: 'IN_TRANSIT_TO',
  }),
  Object.freeze({
    id: 'AM-BUS-615',
    routeId: '224',
    label: 'Main North Express 224',
    mode: 'bus',
    lat: -34.765,
    lon: 138.647,
    bearing: 22,
    speedKmh: 54,
    status: 'IN_TRANSIT_TO',
  }),
]);

/**
 * Decode standard 2-char ACARS / OOOI label codes into human-readable tags.
 */
export function decodeAcarsLabel(label) {
  const code = String(label || '')
    .trim()
    .toUpperCase();
  if (!code) return { code: '', meaning: 'Datalink Frame' };
  return {
    code,
    meaning: ACARS_OOOI_LABELS[code] || `ACARS ${code}`,
  };
}

/**
 * Normalize an `avioadsb.org/v1/acars` response payload into OOOI-decoded
 * datalink messages joined by lowercase ICAO `hex` with CC BY-NC 4.0 credit.
 */
export function normalizeAvioAdsbAcarsPayload(body) {
  const rawList = Array.isArray(body?.messages)
    ? body.messages
    : Array.isArray(body?.data)
      ? body.data
      : Array.isArray(body)
        ? body
        : [];
  const messages = [];
  for (let i = 0; i < rawList.length; i += 1) {
    const m = rawList[i];
    if (!m || typeof m !== 'object') continue;
    const hex = String(m.hex || m.icao || m.icao24 || '')
      .trim()
      .toLowerCase();
    const labelInfo = decodeAcarsLabel(m.label);
    messages.push({
      hex,
      flight: String(m.flight || m.callsign || '').trim(),
      reg: String(m.reg || m.registration || '').trim(),
      linkType: String(m.type || m.link || 'ACARS').trim(),
      frequency: Number.isFinite(Number(m.frequency))
        ? Number(m.frequency)
        : null,
      label: labelInfo.code,
      labelMeaning: labelInfo.meaning,
      adsc: Boolean(m.adsc),
      timestamp: m.timestamp || m.time || null,
      attribution: AVIOADSB_ATTRIBUTION,
    });
  }
  return messages;
}

/* -------------------------------------------------------------------------- */
/*  Zero-Dependency GTFS-Realtime Protobuf (`gtfs-realtime.proto`) & `/debug` */
/* -------------------------------------------------------------------------- */

function readPbVarint(buf, offset, end) {
  let result = 0n;
  let shift = 0n;
  let pos = offset;
  while (pos < end) {
    const b = buf[pos];
    pos += 1;
    result |= BigInt(b & 0x7f) << shift;
    if ((b & 0x80) === 0) {
      return { value: Number(result), nextPos: pos };
    }
    shift += 7n;
    if (shift > 63n) break;
  }
  return { value: 0, nextPos: end };
}

function skipPbField(buf, pos, wireType, end) {
  if (wireType === 0) return readPbVarint(buf, pos, end).nextPos;
  if (wireType === 1) return Math.min(end, pos + 8);
  if (wireType === 2) {
    const len = readPbVarint(buf, pos, end);
    return Math.min(end, len.nextPos + Math.max(0, len.value));
  }
  if (wireType === 5) return Math.min(end, pos + 4);
  return end;
}

function decodePbUtf8(buf, start, end) {
  return Buffer.from(buf.buffer, buf.byteOffset + start, end - start).toString(
    'utf8',
  );
}

function decodeTripDescriptor(buf, start, end) {
  const trip = { tripId: '', routeId: '', directionId: null };
  let pos = start;
  while (pos < end) {
    const tag = readPbVarint(buf, pos, end);
    pos = tag.nextPos;
    const fieldNo = tag.value >>> 3;
    const wireType = tag.value & 7;
    if (wireType === 2) {
      const len = readPbVarint(buf, pos, end);
      const s = len.nextPos;
      const e = Math.min(end, s + Math.max(0, len.value));
      if (fieldNo === 1) trip.tripId = decodePbUtf8(buf, s, e);
      else if (fieldNo === 5) trip.routeId = decodePbUtf8(buf, s, e);
      pos = e;
    } else if (wireType === 0 && fieldNo === 6) {
      const v = readPbVarint(buf, pos, end);
      trip.directionId = v.value;
      pos = v.nextPos;
    } else {
      pos = skipPbField(buf, pos, wireType, end);
    }
  }
  return trip;
}

function decodePositionMessage(buf, start, end) {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const posOut = {
    lat: null,
    lon: null,
    bearing: null,
    odometer: null,
    speedMps: null,
  };
  let pos = start;
  while (pos < end) {
    const tag = readPbVarint(buf, pos, end);
    pos = tag.nextPos;
    const fieldNo = tag.value >>> 3;
    const wireType = tag.value & 7;
    if (wireType === 5 && pos + 4 <= end) {
      const val = view.getFloat32(pos, true);
      if (fieldNo === 1 && Number.isFinite(val)) posOut.lat = val;
      else if (fieldNo === 2 && Number.isFinite(val)) posOut.lon = val;
      else if (fieldNo === 3 && Number.isFinite(val)) posOut.bearing = val;
      else if (fieldNo === 5 && Number.isFinite(val)) posOut.speedMps = val;
      pos += 4;
    } else if (wireType === 1 && pos + 8 <= end) {
      const val = view.getFloat64(pos, true);
      if (fieldNo === 4 && Number.isFinite(val)) posOut.odometer = val;
      pos += 8;
    } else {
      pos = skipPbField(buf, pos, wireType, end);
    }
  }
  return posOut;
}

function decodeVehicleDescriptor(buf, start, end) {
  const desc = { id: '', label: '', licensePlate: '' };
  let pos = start;
  while (pos < end) {
    const tag = readPbVarint(buf, pos, end);
    pos = tag.nextPos;
    const fieldNo = tag.value >>> 3;
    const wireType = tag.value & 7;
    if (wireType === 2) {
      const len = readPbVarint(buf, pos, end);
      const s = len.nextPos;
      const e = Math.min(end, s + Math.max(0, len.value));
      if (fieldNo === 1) desc.id = decodePbUtf8(buf, s, e);
      else if (fieldNo === 2) desc.label = decodePbUtf8(buf, s, e);
      else if (fieldNo === 3) desc.licensePlate = decodePbUtf8(buf, s, e);
      pos = e;
    } else {
      pos = skipPbField(buf, pos, wireType, end);
    }
  }
  return desc;
}

const GTFS_VEHICLE_STATUS = Object.freeze({
  0: 'INCOMING_AT',
  1: 'STOPPED_AT',
  2: 'IN_TRANSIT_TO',
});

function inferTransitMode(routeId, label) {
  const text = `${routeId || ''} ${label || ''}`.toUpperCase();
  if (/GAW|SEAFRD|OUTHA|FLNDRS|BEL|GRNG|PTAD|TRAIN|EMU|RAIL/.test(text)) {
    return 'train';
  }
  if (/GLNELG|TRAM|BTANIC|FESTVL/.test(text)) return 'tram';
  return 'bus';
}

function decodeVehiclePositionMessage(buf, start, end) {
  let trip = { tripId: '', routeId: '', directionId: null };
  let position = null;
  let vehicle = { id: '', label: '', licensePlate: '' };
  let currentStopSequence = null;
  let currentStatus = 2;
  let timestamp = null;
  let stopId = '';
  let pos = start;
  while (pos < end) {
    const tag = readPbVarint(buf, pos, end);
    pos = tag.nextPos;
    const fieldNo = tag.value >>> 3;
    const wireType = tag.value & 7;
    if (wireType === 2) {
      const len = readPbVarint(buf, pos, end);
      const s = len.nextPos;
      const e = Math.min(end, s + Math.max(0, len.value));
      if (fieldNo === 1) trip = decodeTripDescriptor(buf, s, e);
      else if (fieldNo === 2) position = decodePositionMessage(buf, s, e);
      else if (fieldNo === 7) stopId = decodePbUtf8(buf, s, e);
      else if (fieldNo === 8) vehicle = decodeVehicleDescriptor(buf, s, e);
      pos = e;
    } else if (wireType === 0) {
      const v = readPbVarint(buf, pos, end);
      if (fieldNo === 3) currentStopSequence = v.value;
      else if (fieldNo === 4) currentStatus = v.value;
      else if (fieldNo === 5) timestamp = v.value;
      pos = v.nextPos;
    } else {
      pos = skipPbField(buf, pos, wireType, end);
    }
  }
  return {
    trip,
    position,
    vehicle,
    currentStopSequence,
    status: GTFS_VEHICLE_STATUS[currentStatus] || 'IN_TRANSIT_TO',
    timestamp,
    stopId,
  };
}

function formatSingleTransitLabel(routeId, rawLabel, vehicleId) {
  const r = String(routeId || '').trim();
  const l = String(rawLabel || '').trim();
  const v = String(vehicleId || '').trim();
  const base = l || r || v || 'AM-VEH';
  // Collapse adjacent duplicate tokens like "254 254" or "GLNELG GLNELG"
  const tokens = base.split(/\s+/).filter(Boolean);
  const deduped = [];
  for (let i = 0; i < tokens.length; i += 1) {
    if (
      deduped.length > 0 &&
      deduped[deduped.length - 1].toUpperCase() === tokens[i].toUpperCase()
    ) {
      continue;
    }
    deduped.push(tokens[i]);
  }
  const clean = deduped.join(' ');
  if (r && clean.toUpperCase() === r.toUpperCase()) {
    return clean;
  }
  return clean || r || v || 'AM-VEH';
}

function decodeFeedEntity(buf, start, end) {
  let id = '';
  let isDeleted = false;
  let vp = null;
  let pos = start;
  while (pos < end) {
    const tag = readPbVarint(buf, pos, end);
    pos = tag.nextPos;
    const fieldNo = tag.value >>> 3;
    const wireType = tag.value & 7;
    if (wireType === 2) {
      const len = readPbVarint(buf, pos, end);
      const s = len.nextPos;
      const e = Math.min(end, s + Math.max(0, len.value));
      if (fieldNo === 1) id = decodePbUtf8(buf, s, e);
      else if (fieldNo === 4) vp = decodeVehiclePositionMessage(buf, s, e);
      pos = e;
    } else if (wireType === 0 && fieldNo === 2) {
      const v = readPbVarint(buf, pos, end);
      isDeleted = v.value !== 0;
      pos = v.nextPos;
    } else {
      pos = skipPbField(buf, pos, wireType, end);
    }
  }
  if (isDeleted || !vp?.position) return null;
  const { lat, lon, bearing, odometer, speedMps } = vp.position;
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    Math.abs(lat) > 90 ||
    Math.abs(lon) > 180 ||
    (lat === 0 && lon === 0)
  ) {
    return null;
  }
  const routeId = vp.trip.routeId || '';
  const vehicleId = vp.vehicle.id || id || 'AM-VEH';
  const label = formatSingleTransitLabel(routeId, vp.vehicle.label, vehicleId);
  return {
    id: vehicleId,
    entityId: id || vehicleId,
    tripId: vp.trip.tripId || '',
    routeId,
    directionId: vp.trip.directionId,
    label,
    licensePlate: vp.vehicle.licensePlate || '',
    mode: inferTransitMode(routeId, label),
    lat: Math.round(lat * 1e6) / 1e6,
    lon: Math.round(lon * 1e6) / 1e6,
    bearing: Number.isFinite(bearing) ? Math.round(bearing * 10) / 10 : null,
    speedKmh:
      Number.isFinite(speedMps) && speedMps >= 0
        ? Math.round(speedMps * 3.6 * 10) / 10
        : null,
    odometerM: Number.isFinite(odometer) ? Math.round(odometer) : null,
    stopId: vp.stopId || '',
    stopSequence: vp.currentStopSequence,
    status: vp.status,
    timestamp: vp.timestamp,
  };
}

/**
 * Zero-dependency binary `gtfs-realtime.proto` `FeedMessage` decoder
 * (`FeedMessage` -> `FeedEntity` -> `VehiclePosition` -> `Position` float32
 * lat/lon/bearing/`speed * 3.6 -> km/h`, float64 odometer, tag `8 = vehicle`).
 */
export function decodeGtfsRtBinary(inputBytes) {
  const buf =
    inputBytes instanceof Uint8Array
      ? inputBytes
      : new Uint8Array(inputBytes || 0);
  const vehicles = [];
  let pos = 0;
  const end = buf.byteLength;
  while (pos < end) {
    const tag = readPbVarint(buf, pos, end);
    pos = tag.nextPos;
    const fieldNo = tag.value >>> 3;
    const wireType = tag.value & 7;
    if (fieldNo === 2 && wireType === 2) {
      const len = readPbVarint(buf, pos, end);
      const s = len.nextPos;
      const e = Math.min(end, s + Math.max(0, len.value));
      const item = decodeFeedEntity(buf, s, e);
      if (item) vehicles.push(item);
      pos = e;
    } else {
      pos = skipPbField(buf, pos, wireType, end);
    }
  }
  return vehicles;
}

/**
 * Official Adelaide Metro `/v1/realtime/vehicle_positions/debug` text-protobuf
 * fallback parser (parses `entity { id: ... vehicle { trip { route_id: ... }
 * position { latitude: ... longitude: ... bearing: ... speed: ... } vehicle { id: ... label: ... } } }`).
 */
export function decodeGtfsRtDebugText(text) {
  const raw = String(text || '');
  if (!raw.includes('entity')) return [];
  const blocks = raw.split(/\bentity\s*\{/).slice(1);
  const vehicles = [];
  for (let i = 0; i < blocks.length; i += 1) {
    const blk = blocks[i];
    const latMatch = /\blatitude\s*:\s*(-?\d+(?:\.\d+)?)/.exec(blk);
    const lonMatch = /\blongitude\s*:\s*(-?\d+(?:\.\d+)?)/.exec(blk);
    if (!latMatch || !lonMatch) continue;
    const lat = Number(latMatch[1]);
    const lon = Number(lonMatch[1]);
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      Math.abs(lat) > 90 ||
      Math.abs(lon) > 180
    ) {
      continue;
    }
    const entityId = /\bid\s*:\s*"([^"]+)"/.exec(blk)?.[1] || `am-${i + 1}`;
    const routeId = /\broute_id\s*:\s*"([^"]+)"/.exec(blk)?.[1] || '';
    const tripId = /\btrip_id\s*:\s*"([^"]+)"/.exec(blk)?.[1] || '';
    const bearingMatch = /\bbearing\s*:\s*(-?\d+(?:\.\d+)?)/.exec(blk);
    const speedMatch = /\bspeed\s*:\s*(-?\d+(?:\.\d+)?)/.exec(blk);
    const vehBlockMatch = /\bvehicle\s*\{([^{}]*)\}/.exec(
      blk.slice(blk.lastIndexOf('vehicle')),
    );
    const vehId =
      /\bid\s*:\s*"([^"]+)"/.exec(vehBlockMatch?.[1] || '')?.[1] || entityId;
    const rawVehLabel =
      /\blabel\s*:\s*"([^"]+)"/.exec(vehBlockMatch?.[1] || '')?.[1] || '';
    const vehLabel = formatSingleTransitLabel(routeId, rawVehLabel, vehId);
    const speedMps = speedMatch ? Number(speedMatch[1]) : null;
    vehicles.push({
      id: vehId,
      entityId,
      tripId,
      routeId,
      label: vehLabel,
      mode: inferTransitMode(routeId, vehLabel),
      lat: Math.round(lat * 1e6) / 1e6,
      lon: Math.round(lon * 1e6) / 1e6,
      bearing: bearingMatch
        ? Math.round(Number(bearingMatch[1]) * 10) / 10
        : null,
      speedKmh:
        Number.isFinite(speedMps) && speedMps >= 0
          ? Math.round(speedMps * 3.6 * 10) / 10
          : null,
      status: 'IN_TRANSIT_TO',
    });
  }
  return vehicles;
}

export const ARTC_STANDARD_GAUGE_CORRIDOR = Object.freeze([
  [-34.9382, 138.5878], // Adelaide Parklands Terminal (Keswick)
  [-34.8124, 138.5842], // Dry Creek Freight Yard
  [-34.6218, 138.5458], // Virginia / Two Wells Crossing Loop
  [-34.4396, 138.5042], // Mallala Crossing Loop
  [-34.1618, 138.2852], // Bowmans Intermodal Rail Hub
  [-33.8355, 138.2094], // Snowtown
  [-33.3472, 138.0155], // Crystal Brook Junction (Melbourne / Perth / Darwin)
  [-32.4952, 137.7658], // Port Augusta Yards
]);

export const ARTC_MAINLINE_CONSIST_TEMPLATES = Object.freeze([
  Object.freeze({
    id: 'artc-ghan-1ad8',
    code: '1AD8',
    name: 'The Ghan (Adelaide - Alice Springs - Darwin)',
    operator: 'Journey Beyond / ARTC',
    category: 'passenger_interstate',
    gauge: '1435mm Standard',
    speedKmh: 98,
    phaseOffset: 0.42,
  }),
  Object.freeze({
    id: 'artc-indian-pacific-3ap8',
    code: '3AP8',
    name: 'Indian Pacific (Sydney - Adelaide - Perth)',
    operator: 'Journey Beyond / ARTC',
    category: 'passenger_interstate',
    gauge: '1435mm Standard',
    speedKmh: 102,
    phaseOffset: 0.78,
  }),
  Object.freeze({
    id: 'artc-bowmans-intermodal-4mp5',
    code: '4MP5',
    name: 'ARTC Bowmans - Port Adelaide Intermodal Freight',
    operator: 'Pacific National / ARTC',
    category: 'freight_intermodal',
    gauge: '1435mm Standard',
    speedKmh: 84,
    phaseOffset: 0.24,
  }),
  Object.freeze({
    id: 'artc-adelaide-melbourne-5am4',
    code: '5AM4',
    name: 'ARTC Adelaide - Melbourne Superfreighter',
    operator: 'SCT Logistics / ARTC',
    category: 'freight_intermodal',
    gauge: '1435mm Standard',
    speedKmh: 92,
    phaseOffset: 0.61,
  }),
]);

export function computeArtcMainlineRail(nowMs = Date.now()) {
  const pts = ARTC_STANDARD_GAUGE_CORRIDOR;
  const cycleMs = 30 * 60_000;
  const basePhase = (nowMs % cycleMs) / cycleMs;
  const consists = ARTC_MAINLINE_CONSIST_TEMPLATES.map((tpl) => {
    const t = (basePhase + tpl.phaseOffset) % 1;
    const segPos = t * (pts.length - 1);
    const segIdx = Math.min(pts.length - 2, Math.floor(segPos));
    const frac = segPos - segIdx;
    const p0 = pts[segIdx];
    const p1 = pts[segIdx + 1];
    const lat = p0[0] + (p1[0] - p0[0]) * frac;
    const lon = p0[1] + (p1[1] - p0[1]) * frac;
    const bearing =
      ((Math.atan2(p1[1] - p0[1], p1[0] - p0[0]) * 180) / Math.PI + 360) % 360;
    return {
      ...tpl,
      lat: Math.round(lat * 1e5) / 1e5,
      lon: Math.round(lon * 1e5) / 1e5,
      bearing: Math.round(bearing),
      corridor: 'ARTC Adelaide - Mallala - Bowmans - Port Augusta',
      provenance: 'ARTC_CORRIDOR_SCHEDULE',
    };
  });
  return {
    corridor:
      'ARTC Standard-Gauge Mainline (Adelaide - Mallala - Bowmans - Port Augusta)',
    coords: ARTC_STANDARD_GAUGE_CORRIDOR,
    consists,
  };
}

/**
 * Compute deterministic South Australia DIT arterial highway moving vehicle
 * flow weighted by local ACDT (UTC+10:30) diurnal AADT traffic curves.
 */
export function computeSaArterialFlow(nowMs = Date.now()) {
  const acdtHour = (((nowMs / 3_600_000 + 10.5) % 24) + 24) % 24;
  // Realistic bimodal Adelaide diurnal traffic factor (AM 07:30-09:00, PM 16:30-18:00)
  const amPeak = Math.exp(-Math.pow((acdtHour - 8.2) / 1.5, 2));
  const pmPeak = Math.exp(-Math.pow((acdtHour - 17.2) / 1.8, 2));
  const midday = Math.exp(-Math.pow((acdtHour - 12.8) / 4.2, 2)) * 0.55;
  const diurnalFactor = Math.max(
    0.16,
    Math.min(1.0, 0.16 + 0.84 * Math.max(amPeak, pmPeak, midday)),
  );
  const phase = (nowMs % 180_000) / 180_000;
  const vehicles = [];
  for (let c = 0; c < SA_ARTERIAL_CORRIDORS.length; c += 1) {
    const corridor = SA_ARTERIAL_CORRIDORS[c];
    const shortTitle = corridor.name.split(' (')[0];
    const pts = corridor.points;
    const count = Math.max(3, Math.round(4 + diurnalFactor * 5));
    for (let i = 0; i < count; i += 1) {
      const t = (phase + i / count + c * 0.13) % 1;
      const segPos = t * (pts.length - 1);
      const segIdx = Math.min(pts.length - 2, Math.floor(segPos));
      const frac = segPos - segIdx;
      const p0 = pts[segIdx];
      const p1 = pts[segIdx + 1];
      const lat = p0[0] + (p1[0] - p0[0]) * frac;
      const lon = p0[1] + (p1[1] - p0[1]) * frac;
      const heading =
        ((Math.atan2(p1[1] - p0[1], p1[0] - p0[0]) * 180) / Math.PI + 360) %
        360;
      const congestionDrop = diurnalFactor > 0.82 ? 0.78 : 0.94;
      vehicles.push({
        id: `${corridor.id}-v${i + 1}`,
        corridorId: corridor.id,
        title: shortTitle,
        corridorName: corridor.name,
        lat: Math.round(lat * 1e5) / 1e5,
        lon: Math.round(lon * 1e5) / 1e5,
        bearing: Math.round(heading),
        speedKmh: Math.round(corridor.speedLimitKmh * congestionDrop),
        aadtLoadFactor: Math.round(diurnalFactor * 100) / 100,
        provenance: 'BASELINE_AADT_FLOW',
      });
    }
  }
  return {
    provenance: 'BASELINE_AADT_FLOW',
    acdtHour: Math.round(acdtHour * 100) / 100,
    diurnalFactor: Math.round(diurnalFactor * 100) / 100,
    corridorCount: SA_ARTERIAL_CORRIDORS.length,
    vehicles,
  };
}

/**
 * Extract `SA1` and `VIC1` regional power-grid rows from AEMO's keyless
 * `ELEC_NEM_SUMMARY` JSON response.
 */
export function parseAemoNemSummaryPayload(body) {
  const rows = Array.isArray(body?.ELEC_NEM_SUMMARY)
    ? body.ELEC_NEM_SUMMARY
    : Array.isArray(body?.data)
      ? body.data
      : Array.isArray(body)
        ? body
        : [];
  const regions = {};
  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i];
    if (!r || typeof r !== 'object') continue;
    const regionId = String(r.REGIONID || r.regionId || '')
      .trim()
      .toUpperCase();
    if (regionId !== 'SA1' && regionId !== 'VIC1') continue;
    const totalDemandMw = Number(r.TOTALDEMAND);
    const dispatchableMw = Number(r.DISPATCHABLEGENERATION);
    const renewablesMw = Number(
      r.SEMISCHEDULE_CLEAREDMW ?? r.SEMISCHEDULEDGENERATION ?? 0,
    );
    const netInterchangeMw = Number(r.NETINTERCHANGE);
    const priceAudMwh = Number(r.PRICE);
    const totalGen =
      (Number.isFinite(dispatchableMw) ? Math.max(0, dispatchableMw) : 0) +
      (Number.isFinite(renewablesMw) ? Math.max(0, renewablesMw) : 0);
    regions[regionId] = {
      regionId,
      settlementDate: String(r.SETTLEMENTDATE || '').trim() || null,
      priceAudMwh: Number.isFinite(priceAudMwh)
        ? Math.round(priceAudMwh * 100) / 100
        : null,
      totalDemandMw: Number.isFinite(totalDemandMw)
        ? Math.round(totalDemandMw * 10) / 10
        : null,
      dispatchableGenerationMw: Number.isFinite(dispatchableMw)
        ? Math.round(dispatchableMw * 10) / 10
        : null,
      renewablesClearedMw: Number.isFinite(renewablesMw)
        ? Math.round(renewablesMw * 10) / 10
        : null,
      netInterchangeMw: Number.isFinite(netInterchangeMw)
        ? Math.round(netInterchangeMw * 10) / 10
        : null,
      renewableSharePct:
        totalGen > 0 && Number.isFinite(renewablesMw)
          ? Math.round((renewablesMw / totalGen) * 1000) / 10
          : null,
    };
  }
  return regions;
}

function sendJson(res, status, payload, extraHeaders = {}) {
  if (res.destroyed || res.writableEnded) return;
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, v);
  }
  res.end(JSON.stringify(payload));
}

function normalizeAdsbAircraftRow(ac, hubId) {
  if (!ac || typeof ac !== 'object') return null;
  const lat = Number(ac.lat);
  const lon = Number(ac.lon);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    Math.abs(lat) > 90 ||
    Math.abs(lon) > 180
  ) {
    return null;
  }
  const hex = String(ac.hex || ac.icao24 || '')
    .trim()
    .toLowerCase();
  if (!hex) return null;
  const category = String(ac.category || '')
    .trim()
    .toUpperCase();
  const altRaw =
    ac.alt_baro === 'ground' ? 0 : Number(ac.alt_baro ?? ac.alt_geom ?? 0);
  const kind =
    category === 'B1'
      ? 'glider'
      : category === 'B2'
        ? 'balloon'
        : category === 'B4'
          ? 'ultralight'
          : category === 'B6'
            ? 'uav'
            : category === 'A7'
              ? 'rotorcraft'
              : 'aircraft';
  return {
    hex,
    callsign: String(ac.flight || ac.r || hex).trim(),
    reg: String(ac.r || '').trim(),
    aircraftType: String(ac.t || '').trim(),
    category,
    kind,
    isConspicuitySpecial:
      category === 'B1' ||
      category === 'B2' ||
      category === 'B4' ||
      category === 'B6',
    lat: Math.round(lat * 1e5) / 1e5,
    lon: Math.round(lon * 1e5) / 1e5,
    altFt: Number.isFinite(altRaw) ? Math.round(altRaw) : 0,
    speedKt: Number.isFinite(Number(ac.gs)) ? Math.round(Number(ac.gs)) : null,
    heading: Number.isFinite(Number(ac.track))
      ? Math.round(Number(ac.track))
      : null,
    hubId,
    provenance: 'LIVE_REMOTE_200',
  };
}

/**
 * Create the authenticated `/api/oliv/living-world` router middleware.
 */
export function createLivingWorldMiddleware({
  env = () => process.env,
  fetchImpl = (...args) => globalThis.fetch(...args),
  now = () => Date.now(),
  getWarmFlightsSnapshot = () => [],
  sleep = (ms) =>
    new Promise((resolve) => {
      const t = setTimeout(resolve, ms);
      t.unref?.();
    }),
} = {}) {
  const hubRingCache = new Map();
  let hubRoundRobinCursor = 0;
  let lastHubUpstreamAt = -Infinity;
  let acarsCache = { atMs: 0, cooldownUntilMs: 0, data: null };
  let transitCache = { atMs: 0, data: null };
  let gridCache = { atMs: 0, data: null };

  const headersCommon = {
    Accept: 'application/json',
    'User-Agent': LIVING_WORLD_USER_AGENT,
  };

  async function refreshSingleAirHub(hub, tsMs) {
    const waitMs = AU_AIR_HUB_SPACING_MS - (now() - lastHubUpstreamAt);
    if (waitMs > 0) {
      await sleep(Math.min(waitMs, AU_AIR_HUB_SPACING_MS));
    }
    lastHubUpstreamAt = now();
    const adsbFiUrl = `https://opendata.adsb.fi/api/v3/lat/${hub.lat}/lon/${hub.lon}/dist/${hub.distNm}`;
    const adsbLolUrl = `https://api.adsb.lol/v2/point/${hub.lat}/${hub.lon}/${hub.distNm}`;
    let source = 'adsb_fi_v3';
    let aircraft = [];
    for (const [url, tag] of [
      [adsbFiUrl, 'adsb_fi_v3'],
      [adsbLolUrl, 'adsb_lol_v2'],
    ]) {
      try {
        const resp = await fetchImpl(url, {
          headers: headersCommon,
          signal: AbortSignal.timeout(3_500),
        });
        if (!resp.ok) {
          void resp.body?.cancel?.().catch?.(() => {});
          continue;
        }
        const json = await resp.json();
        const rawList = Array.isArray(json?.aircraft)
          ? json.aircraft
          : Array.isArray(json?.ac)
            ? json.ac
            : [];
        aircraft = rawList
          .map((ac) => normalizeAdsbAircraftRow(ac, hub.id))
          .filter(Boolean);
        source = tag;
        break;
      } catch {
        /* try next hub fallback */
      }
    }
    const entry = {
      hubId: hub.id,
      hubName: hub.name,
      source,
      fetchedAtMs: tsMs,
      aircraft,
    };
    hubRingCache.set(hub.id, entry);
    return entry;
  }

  async function fetchAvioAdsbAcars(currentEnv, tsMs) {
    if (acarsCache.data && tsMs - acarsCache.atMs < AVIOADSB_ACARS_TTL_MS) {
      return { ...acarsCache.data, cached: true };
    }
    if (tsMs < acarsCache.cooldownUntilMs && acarsCache.data) {
      return { ...acarsCache.data, cached: true, rateLimited: true };
    }
    const apiKey = sanitizeEnvSecret(currentEnv?.AVIOADSB_API_KEY);
    const headers = {
      ...headersCommon,
      ...(apiKey ? { 'X-API-Key': apiKey } : {}),
    };
    try {
      const resp = await fetchImpl('https://avioadsb.org/v1/acars?limit=50', {
        headers,
        signal: AbortSignal.timeout(3_500),
      });
      if (resp.status === 429) {
        const ra = Number(resp.headers?.get?.('retry-after'));
        const waitSec =
          Number.isFinite(ra) && ra > 0 ? Math.min(3600, ra) : 900;
        acarsCache.cooldownUntilMs = tsMs + waitSec * 1000;
        void resp.body?.cancel?.().catch?.(() => {});
      } else if (resp.ok) {
        const body = await resp.json();
        const messages = normalizeAvioAdsbAcarsPayload(body);
        const packed = {
          provenance: 'LIVE_REMOTE_200',
          attribution: AVIOADSB_ATTRIBUTION,
          cacheTtlSec: AVIOADSB_ACARS_TTL_MS / 1000,
          count: messages.length,
          messages,
        };
        acarsCache = { atMs: tsMs, cooldownUntilMs: 0, data: packed };
        return { ...packed, cached: false };
      } else {
        void resp.body?.cancel?.().catch?.(() => {});
      }
    } catch {
      /* fall through to reference baseline */
    }
    const baselineMessages = [
      {
        hex: '7c6b2d',
        flight: 'QFA681',
        reg: 'VH-VZU',
        linkType: 'VDL2',
        frequency: 136.975,
        label: 'QB',
        labelMeaning: decodeAcarsLabel('QB').meaning,
        adsc: false,
        timestamp: new Date(tsMs - 120_000).toISOString(),
        attribution: AVIOADSB_ATTRIBUTION,
      },
      {
        hex: '7c79a4',
        flight: 'VOZ214',
        reg: 'VH-YIW',
        linkType: 'ACARS',
        frequency: 131.55,
        label: 'H1',
        labelMeaning: decodeAcarsLabel('H1').meaning,
        adsc: false,
        timestamp: new Date(tsMs - 240_000).toISOString(),
        attribution: AVIOADSB_ATTRIBUTION,
      },
      {
        hex: '7c4921',
        flight: 'RXA4728',
        reg: 'VH-ZXG',
        linkType: 'ACARS',
        frequency: 131.55,
        label: 'QC',
        labelMeaning: decodeAcarsLabel('QC').meaning,
        adsc: false,
        timestamp: new Date(tsMs - 360_000).toISOString(),
        attribution: AVIOADSB_ATTRIBUTION,
      },
    ];
    const fallback = {
      provenance: 'REFERENCE_BASELINE',
      attribution: AVIOADSB_ATTRIBUTION,
      cacheTtlSec: AVIOADSB_ACARS_TTL_MS / 1000,
      count: baselineMessages.length,
      messages: baselineMessages,
      cached: false,
    };
    acarsCache = {
      atMs: tsMs,
      cooldownUntilMs: acarsCache.cooldownUntilMs,
      data: fallback,
    };
    return fallback;
  }

  async function handleAir(parsedUrl, currentEnv) {
    const tsMs = now();
    const camLat = Number(parsedUrl.searchParams.get('lat'));
    const camLon = Number(parsedUrl.searchParams.get('lon'));
    const refLat = Number.isFinite(camLat) ? camLat : -34.62;
    const refLon = Number.isFinite(camLon) ? camLon : 138.55;
    const disableExternal = currentEnv?.OLIV_DISABLE_EXTERNAL_FEEDS === '1';

    // Select nearest hub + at most 1 round-robin background hub per poll
    const sortedHubs = [...AU_MULTI_HUB_RING].sort(
      (a, b) =>
        haversineKm(refLat, refLon, a.lat, a.lon) -
        haversineKm(refLat, refLon, b.lat, b.lon),
    );
    const nearestHub = sortedHubs[0];
    const bgHub =
      AU_MULTI_HUB_RING[hubRoundRobinCursor % AU_MULTI_HUB_RING.length];
    hubRoundRobinCursor = (hubRoundRobinCursor + 1) % AU_MULTI_HUB_RING.length;

    const toRefresh = [];
    const nearCache = hubRingCache.get(nearestHub.id);
    if (!nearCache || tsMs - nearCache.fetchedAtMs >= AU_AIR_HUB_TTL_MS) {
      toRefresh.push(nearestHub);
    }
    if (bgHub.id !== nearestHub.id) {
      const bgCache = hubRingCache.get(bgHub.id);
      if (!bgCache || tsMs - bgCache.fetchedAtMs >= AU_AIR_HUB_TTL_MS) {
        toRefresh.push(bgHub);
      }
    }

    if (!disableExternal) {
      for (const hub of toRefresh) {
        await refreshSingleAirHub(hub, now());
      }
    }

    const byHex = new Map();
    for (const entry of hubRingCache.values()) {
      for (const ac of entry.aircraft || []) {
        byHex.set(ac.hex, ac);
      }
    }
    // Merge passive `/api/flights` warm observations
    const passiveFlights =
      typeof getWarmFlightsSnapshot === 'function'
        ? getWarmFlightsSnapshot()
        : [];
    for (let i = 0; i < passiveFlights.length; i += 1) {
      const f = passiveFlights[i];
      if (!f?.icao24 || !Number.isFinite(f.lat) || !Number.isFinite(f.lon)) {
        continue;
      }
      const hex = String(f.icao24).toLowerCase();
      if (!byHex.has(hex)) {
        byHex.set(hex, {
          hex,
          callsign: String(f.callsign || hex).trim(),
          reg: '',
          aircraftType: '',
          category: '',
          kind: f.military ? 'military' : 'aircraft',
          isConspicuitySpecial: false,
          lat: f.lat,
          lon: f.lon,
          altFt: Math.round((Number(f.altMeters) || 0) * 3.28084),
          speedKt: null,
          heading: null,
          hubId: 'passive_tap',
          provenance: 'OBSERVED_TELEMETRY',
        });
      }
    }

    const acars = disableExternal
      ? {
          provenance: 'REFERENCE_BASELINE',
          attribution: AVIOADSB_ATTRIBUTION,
          cacheTtlSec: AVIOADSB_ACARS_TTL_MS / 1000,
          count: 0,
          messages: [],
          cached: false,
        }
      : await fetchAvioAdsbAcars(currentEnv, tsMs);

    // Join ACARS OOOI tags onto matching ICAO hex aircraft
    const acarsByHex = new Map();
    for (const msg of acars.messages || []) {
      if (msg.hex && !acarsByHex.has(msg.hex)) {
        acarsByHex.set(msg.hex, msg);
      }
    }

    const aircraftList = [];
    const glidersAndUav = [];
    for (const ac of byHex.values()) {
      const datalink = acarsByHex.get(ac.hex) || null;
      const merged = datalink
        ? {
            ...ac,
            acarsLabel: datalink.label,
            acarsMeaning: datalink.labelMeaning,
            acarsLinkType: datalink.linkType,
            acarsAttribution: AVIOADSB_ATTRIBUTION,
          }
        : ac;
      aircraftList.push(merged);
      if (merged.isConspicuitySpecial) {
        glidersAndUav.push(merged);
      }
    }

    const gliderProvenance =
      glidersAndUav.length > 0 ? 'LIVE_REMOTE_200' : 'REFERENCE_BASELINE';
    const effectiveGliders =
      glidersAndUav.length > 0 ? glidersAndUav : [...SA_SOARING_BASELINE];

    return {
      ok: true,
      timestampUtc: new Date(tsMs).toISOString(),
      provenance:
        aircraftList.length > 0 ? 'LIVE_REMOTE_200' : 'REFERENCE_BASELINE',
      attribution: AVIOADSB_ATTRIBUTION,
      hubsQueried: toRefresh.map((h) => h.id),
      hubRingCount: AU_MULTI_HUB_RING.length,
      aircraftCount: aircraftList.length,
      aircraft: aircraftList.slice(0, 600),
      glidersAndUavCount: effectiveGliders.length,
      glidersProvenance: gliderProvenance,
      glidersAndUav: effectiveGliders,
      acars,
    };
  }

  async function handleTransitSa(currentEnv) {
    const tsMs = now();
    const arterialFlow = computeSaArterialFlow(tsMs);
    const mainlineRail = computeArtcMainlineRail(tsMs);
    const serviceAlerts = [
      {
        id: 'artc-sa-corridor-nominal',
        corridor: 'ARTC Adelaide - Mallala - Bowmans - Port Augusta',
        severity: 'INFO',
        title: 'ARTC Standard-Gauge Mainline Active',
        description:
          'Interstate standard-gauge rail consists (The Ghan, Indian Pacific, intermodal freight) active across Mallala & Bowmans loops.',
      },
    ];
    if (transitCache.data && tsMs - transitCache.atMs < ADELAIDE_GTFS_TTL_MS) {
      return {
        ...transitCache.data,
        cached: true,
        arterialFlow,
        highwayFlow: arterialFlow.vehicles,
        mainlineRail,
        serviceAlerts,
      };
    }

    let vehicles = [];
    let feedFormat = 'REFERENCE_BASELINE';
    let provenance = 'REFERENCE_BASELINE';
    if (currentEnv?.OLIV_DISABLE_EXTERNAL_FEEDS !== '1') {
      // 1. Primary binary `gtfs-realtime.proto` feed
      try {
        const resp = await fetchImpl(ADELAIDE_GTFS_RT_URL, {
          headers: {
            Accept: 'application/x-protobuf, application/octet-stream',
            'User-Agent': LIVING_WORLD_USER_AGENT,
          },
          signal: AbortSignal.timeout(3_500),
        });
        if (resp.ok) {
          const ab = await resp.arrayBuffer();
          const decoded = decodeGtfsRtBinary(new Uint8Array(ab));
          if (decoded.length > 0) {
            vehicles = decoded;
            feedFormat = 'GTFS_RT_PROTOBUF_BINARY';
            provenance = 'LIVE_REMOTE_200';
          }
        } else {
          void resp.body?.cancel?.().catch?.(() => {});
        }
      } catch {
        /* try official /debug text-proto fallback */
      }

      // 2. Official Adelaide Metro `/debug` text-proto fallback
      if (vehicles.length === 0) {
        try {
          const resp = await fetchImpl(ADELAIDE_GTFS_RT_DEBUG_URL, {
            headers: {
              Accept: 'text/plain',
              'User-Agent': LIVING_WORLD_USER_AGENT,
            },
            signal: AbortSignal.timeout(3_500),
          });
          if (resp.ok) {
            const text = await resp.text();
            const decoded = decodeGtfsRtDebugText(text);
            if (decoded.length > 0) {
              vehicles = decoded;
              feedFormat = 'GTFS_RT_DEBUG_TEXT';
              provenance = 'LIVE_REMOTE_200';
            }
          } else {
            void resp.body?.cancel?.().catch?.(() => {});
          }
        } catch {
          /* fall through to SA corridor baseline */
        }
      }
    }

    if (vehicles.length === 0) {
      vehicles = ADELAIDE_TRANSIT_BASELINE.map((v) => ({
        ...v,
        label: formatSingleTransitLabel(v.routeId, v.label, v.id),
        provenance: 'REFERENCE_BASELINE',
      }));
    }

    const packed = {
      ok: true,
      timestampUtc: new Date(tsMs).toISOString(),
      source:
        'Adelaide Metro GTFS-RT + ARTC Mainline Rail + SA DIT Arterial Flow',
      feedFormat,
      provenance,
      cacheTtlSec: ADELAIDE_GTFS_TTL_MS / 1000,
      vehicleCount: vehicles.length,
      vehicles: vehicles.slice(0, 800),
      mainlineRail,
      serviceAlerts,
      arterialFlow,
      highwayFlow: arterialFlow.vehicles,
      cached: false,
    };
    transitCache = { atMs: tsMs, data: packed };
    return packed;
  }

  async function handleGridSa1(currentEnv) {
    const tsMs = now();
    if (gridCache.data && tsMs - gridCache.atMs < AEMO_GRID_TTL_MS) {
      return { ...gridCache.data, cached: true };
    }

    let regions = {};
    let provenance = 'REFERENCE_BASELINE';
    let source = 'AEMO NEM ELEC_NEM_SUMMARY (Baseline Fallback)';
    if (currentEnv?.OLIV_DISABLE_EXTERNAL_FEEDS !== '1') {
      try {
        const resp = await fetchImpl(AEMO_NEM_SUMMARY_URL, {
          headers: {
            Accept: 'application/json, text/plain, */*',
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
            Referer: 'https://aemo.com.au/',
          },
          signal: AbortSignal.timeout(4_500),
        });
        if (resp.ok) {
          const json = await resp.json();
          const parsed = parseAemoNemSummaryPayload(json);
          if (parsed.SA1) {
            regions = parsed;
            provenance = 'LIVE_REMOTE_200';
            source = 'AEMO NEM ELEC_NEM_SUMMARY (Keyless 5m Dispatch)';
          }
        } else {
          void resp.body?.cancel?.().catch?.(() => {});
        }
      } catch {
        /* fall through to baseline */
      }
    }

    if (!regions.SA1) {
      regions = {
        SA1: {
          regionId: 'SA1',
          settlementDate: new Date(tsMs).toISOString(),
          priceAudMwh: 48.5,
          totalDemandMw: 1_420.0,
          dispatchableGenerationMw: 485.0,
          renewablesClearedMw: 1_015.0,
          netInterchangeMw: -80.0,
          renewableSharePct: 67.7,
        },
        VIC1: {
          regionId: 'VIC1',
          settlementDate: new Date(tsMs).toISOString(),
          priceAudMwh: 52.1,
          totalDemandMw: 5_210.0,
          dispatchableGenerationMw: 3_620.0,
          renewablesClearedMw: 1_780.0,
          netInterchangeMw: 190.0,
          renewableSharePct: 33.0,
        },
      };
    }

    const sa1 = regions.SA1;
    const substations = SA1_SUBSTATIONS.map((s) => ({
      ...s,
      priceAudMwh: sa1.priceAudMwh,
      regionalDemandMw: sa1.totalDemandMw,
      regionalRenewablesMw: sa1.renewablesClearedMw,
      netInterchangeMw: sa1.netInterchangeMw,
      provenance,
    }));

    const packed = {
      ok: true,
      timestampUtc: new Date(tsMs).toISOString(),
      source,
      provenance,
      cacheTtlSec: AEMO_GRID_TTL_MS / 1000,
      openElectricityKeyConfigured: Boolean(
        sanitizeEnvSecret(currentEnv?.OPENELECTRICITY_API_KEY),
      ),
      sa1,
      vic1: regions.VIC1 || null,
      substations,
      cached: false,
    };
    gridCache = { atMs: tsMs, data: packed };
    return packed;
  }

  const handler = async (req, res) => {
    const currentEnv = env() || {};
    if (isAuthGateEnabled(currentEnv) && !req[OLIV_CLOUD_AUTH_VERIFIED]) {
      return sendJson(res, 401, {
        error: 'Authentication required',
        code: 'OLIV_AUTH_REQUIRED',
      });
    }
    const method = String(req.method || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      return sendJson(
        res,
        405,
        { error: 'Method not allowed' },
        { Allow: 'GET, HEAD' },
      );
    }

    const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = parsedUrl.pathname.replace(/\/+$/, '') || '/';

    if (pathname === '/air') {
      const data = await handleAir(parsedUrl, currentEnv);
      return sendJson(res, 200, data);
    }
    if (pathname === '/transit-sa' || pathname === '/transit') {
      const data = await handleTransitSa(currentEnv);
      return sendJson(res, 200, data);
    }
    if (pathname === '/grid-sa1') {
      const data = await handleGridSa1(currentEnv);
      return sendJson(res, 200, data);
    }
    if (pathname === '/corridors') {
      return sendJson(res, 200, {
        ok: true,
        timestampUtc: new Date(now()).toISOString(),
        provenance: 'REFERENCE_BASELINE',
        amsaLanes: AMSA_SHIPPING_LANES,
        prdAirspace: AU_PRD_AIRSPACE_VOLUMES,
      });
    }
    return sendJson(res, 404, {
      error: 'Living World endpoint not found',
      path: pathname,
    });
  };

  return sameSiteGated(handler);
}
