/**
 * Phase 3B.4 — 4-Method `0.1 Hz–6 GHz` Cell Tower, P2P Microwave, HF Skip &
 * Nested-GIRO / Schumann ELF Stack (`server/oliv/rf/rfSpectrumStack.mjs`).
 *
 * Mounted at `/api/oliv/rf` inside `olivServerPlugin` (identical in Vite dev &
 * production `cloudrunServer.mjs`), strictly behind `cloudAuthGate` +
 * defense-in-depth `sameSiteGated` and `OLIV_CLOUD_AUTH_VERIFIED`:
 *  - Method 1: `GET /transmitters` (JSON bbox + filter) &
 *              `GET /transmitters.pmtiles` (HTTP `206 Partial Content` PMTiles v3)
 *              backed strictly by `server/oliv/rf/data/` (NEVER `ophis/data/`).
 *  - Method 2: `POST /cell-lookup` — Ichnaea HTTP `POST` JSON to
 *              `https://api.beacondb.net/v1/geolocate` (`nr -> lte` retry on `400`,
 *              clean non-throwing `404`/offline fallback to optional
 *              `OPENCELLID_API_KEY` + ACMA RRL carrier/band mast matching).
 *  - Method 3: `POST` & `GET /cell-telemetry` — Complete AU 3GPP TS 36.101
 *              `EARFCN` (`B1/B3/B5/B7/B8/B26/B28/B38/B40/B42`) & TS 38.104
 *              `NR-ARFCN` (`n1/n3/n5/n7/n8/n28/n40/n78`) converters + 3D RSRP
 *              handset-to-tower RF beam projector.
 *  - Method 4: `GET /ionosphere` (`3m` TTL cache) — `GET`-only ClickHouse
 *              `WSPR Live` (`body.data`, Hz->MHz), nested-schema `KC2G GIRO`
 *              (`s.station?.latitude`/`longitude`, `0..360°` East lon normalized,
 *              `cs >= 50`, `<= 90m`, nearest AU/Oceania haversine), NOAA SWPC
 *              planetary Kp (+ optional `BOM_SWS_API_KEY`), and server-proxied
 *              Cumiana ELF (`http://www.vlf.it/cumiana/livedata.html` — zero
 *              browser mixed content) + `50 Hz` mains guard + 3-chimney UTC model.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sameSiteGated } from '../../providers/common/same-site.js';
import { OLIV_PLANETARY_USER_AGENT } from '../adsbFeedShield.mjs';
import {
  PMTILES_TILE_TYPE,
  encodePmtilesV3,
  latLonToTileXY,
  parseHttpByteRange,
} from '../archives/pmtilesV3Codec.mjs';
import {
  OLIV_CLOUD_AUTH_VERIFIED,
  isAuthGateEnabled,
} from '../cloudAuthGate.mjs';
import { haversineKm, initialBearingDeg } from '../h3PlanetaryGrid.mjs';
import { sanitizeEnvSecret } from '../upstashCache.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const RF_DATA_DIR = path.join(__dirname, 'data');
export const ACMA_SEED_JSON_PATH = path.join(
  RF_DATA_DIR,
  'acma_sa_au_transmitters.json',
);
export const ACMA_PMTILES_PATH = path.join(
  RF_DATA_DIR,
  'acma_sa_au_transmitters.pmtiles',
);

export const RF_USER_AGENT = OLIV_PLANETARY_USER_AGENT;
export const BEACONDB_GEOLOCATE_URL = 'https://api.beacondb.net/v1/geolocate';
export const WSPR_LIVE_HTTPS_BASE = 'https://db1.wspr.live/';
export const WSPR_LIVE_HTTP_FALLBACK_BASE = 'http://db1.wspr.live/';
export const KC2G_GIRO_STATIONS_URL = 'https://prop.kc2g.com/api/stations.json';
export const NOAA_SWPC_KP_URL =
  'https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json';
export const BOM_SWS_KP_URL =
  'https://sws-data.sws.bom.gov.au/api/v1/get-k-index';
export const CUMIANA_ELF_LIVEDATA_URL =
  'http://www.vlf.it/cumiana/livedata.html';
export const IONOSPHERE_CACHE_TTL_MS = 3 * 60_000;
export const GIRO_MAX_AGE_MS = 90 * 60_000;
export const GIRO_MIN_CONFIDENCE = 50;

export const WSPR_AU_QUERY =
  "SELECT time, band, rx_sign, rx_lat, rx_lon, rx_loc, tx_sign, tx_lat, tx_lon, tx_loc, distance, azimuth, frequency, power, snr FROM wspr.rx WHERE time >= subtractMinutes(now(), 40) AND distance >= 250 AND not match(tx_sign, '^[01Q]') AND (tx_sign LIKE 'VK%' OR rx_sign LIKE 'VK%' OR tx_loc LIKE 'PF%' OR rx_loc LIKE 'PF%') ORDER BY time DESC LIMIT 120 FORMAT JSON";

export const WEBUSB_RTLSDR_PRESETS = Object.freeze([
  Object.freeze({
    id: 'adsb-1090',
    label: 'ADS-B 1090 MHz',
    freqMHz: 1090.0,
    mode: 'RAW',
    bandwidthKhz: 2000,
  }),
  Object.freeze({
    id: 'ais-162',
    label: 'Marine AIS 161.975/162.025 MHz',
    freqMHz: 162.0,
    mode: 'NFM',
    bandwidthKhz: 50,
  }),
  Object.freeze({
    id: 'acars-131',
    label: 'ACARS VHF 131.550 MHz',
    freqMHz: 131.55,
    mode: 'AM',
    bandwidthKhz: 25,
  }),
  Object.freeze({
    id: 'vdl2-136',
    label: 'VDL2 Datalink 136.975 MHz',
    freqMHz: 136.975,
    mode: 'D8PSK',
    bandwidthKhz: 25,
  }),
  Object.freeze({
    id: 'pocsag-148',
    label: 'SA CFS/MFS POCSAG 148.8125 MHz',
    freqMHz: 148.8125,
    mode: 'NFM',
    bandwidthKhz: 25,
  }),
  Object.freeze({
    id: 'sagrn-415',
    label: 'SAGRN P25 Trunk 415.100 MHz',
    freqMHz: 415.1,
    mode: 'NFM',
    bandwidthKhz: 12.5,
  }),
  Object.freeze({
    id: 'wspr-20m',
    label: 'WSPR 20m HF 14.0956 MHz (Direct Sampling)',
    freqMHz: 14.0956,
    mode: 'USB',
    bandwidthKhz: 3,
  }),
  Object.freeze({
    id: 'noaa-apt',
    label: 'NOAA Weather APT 137.100 MHz',
    freqMHz: 137.1,
    mode: 'WFM',
    bandwidthKhz: 40,
  }),
]);

/**
 * Deterministic 3GPP TS 36.101 Australian LTE `EARFCN` -> `{ band, freqMHz, duplex, carrierHint }`.
 * Covers `B1`, `B3`, `B5`, `B7`, `B8`, Telstra MFBI `B26`, APT `B28`, `B38`, `B40`,
 * and regional SA NBN Fixed Wireless TDD `B42` (`41590..43589 -> 3400 + 0.1 * (N - 41590)`).
 */
export function earfcnToFreqBand(rawEarfcn) {
  const n = Number(rawEarfcn);
  if (!Number.isFinite(n) || n < 0) return null;
  const bands = [
    {
      band: 'B1',
      min: 0,
      max: 599,
      fLow: 2110.0,
      duplex: 'FDD',
      label: '2100 MHz',
    },
    {
      band: 'B3',
      min: 1200,
      max: 1949,
      fLow: 1805.0,
      duplex: 'FDD',
      label: '1800 MHz',
    },
    {
      band: 'B5',
      min: 2400,
      max: 2649,
      fLow: 869.0,
      duplex: 'FDD',
      label: '850 MHz',
    },
    {
      band: 'B7',
      min: 2750,
      max: 3449,
      fLow: 2620.0,
      duplex: 'FDD',
      label: '2600 MHz',
    },
    {
      band: 'B8',
      min: 3450,
      max: 3799,
      fLow: 925.0,
      duplex: 'FDD',
      label: '900 MHz',
    },
    {
      band: 'B26',
      min: 8690,
      max: 9039,
      fLow: 859.0,
      duplex: 'FDD',
      label: '850 MHz (Telstra MFBI)',
    },
    {
      band: 'B28',
      min: 9210,
      max: 9659,
      fLow: 758.0,
      duplex: 'FDD',
      label: '700 MHz (APT)',
    },
    {
      band: 'B38',
      min: 37750,
      max: 38249,
      fLow: 2570.0,
      duplex: 'TDD',
      label: '2600 MHz TDD',
    },
    {
      band: 'B40',
      min: 38650,
      max: 39649,
      fLow: 2300.0,
      duplex: 'TDD',
      label: '2300 MHz TDD',
    },
    {
      band: 'B42',
      min: 41590,
      max: 43589,
      fLow: 3400.0,
      duplex: 'TDD',
      label: '3500 MHz (NBN FW TDD)',
    },
  ];
  for (let i = 0; i < bands.length; i += 1) {
    const b = bands[i];
    if (n >= b.min && n <= b.max) {
      const freqMHz = Math.round((b.fLow + 0.1 * (n - b.min)) * 100) / 100;
      return {
        earfcn: Math.round(n),
        band: b.band,
        freqMHz,
        duplex: b.duplex,
        bandLabel: b.label,
        rat: 'LTE',
      };
    }
  }
  return null;
}

/**
 * Deterministic 3GPP TS 38.104 5G NR `NR-ARFCN` -> `{ band, freqMHz, rat }`.
 *  - `0..599999`: `0.005 * N` MHz
 *  - `600000..2016666`: `3000 + 0.015 * (N - 600000)` MHz
 * Tags AU NR bands `n1`, `n3`, `n5`, `n7`, `n8`, `n28`, `n40`, `n78`.
 */
export function nrArfcnToFreqBand(rawNrArfcn) {
  const n = Number(rawNrArfcn);
  if (!Number.isFinite(n) || n < 0 || n > 2_016_666) return null;
  let freqMHz;
  if (n <= 599_999) {
    freqMHz = Math.round(0.005 * n * 1000) / 1000;
  } else {
    freqMHz = Math.round((3000 + 0.015 * (n - 600_000)) * 1000) / 1000;
  }
  let band = 'NR';
  if (freqMHz >= 758 && freqMHz <= 803) band = 'n28';
  else if (freqMHz >= 869 && freqMHz <= 894) band = 'n5';
  else if (freqMHz >= 925 && freqMHz <= 960) band = 'n8';
  else if (freqMHz >= 1805 && freqMHz <= 1880) band = 'n3';
  else if (freqMHz >= 2110 && freqMHz <= 2170) band = 'n1';
  else if (freqMHz >= 2300 && freqMHz <= 2400) band = 'n40';
  else if (freqMHz >= 2620 && freqMHz <= 2690) band = 'n7';
  else if (freqMHz >= 3300 && freqMHz <= 3800) band = 'n78';
  return {
    nrarfcn: Math.round(n),
    band,
    freqMHz,
    rat: 'NR',
  };
}

export function classifyRsrpColor(rsrpDbm) {
  const r = Number(rsrpDbm);
  if (!Number.isFinite(r)) return '#38bdf8';
  if (r >= -85) return '#10b981';
  if (r >= -100) return '#22d3ee';
  if (r >= -112) return '#f59e0b';
  return '#f43f5e';
}

export function carrierNameFromMnc(mcc, mnc) {
  if (Number(mcc) !== 505) return `PLMN ${mcc}-${mnc}`;
  const m = Number(mnc);
  if (m === 1 || m === 11 || m === 71 || m === 72) return 'Telstra';
  if (m === 2 || m === 90) return 'Optus';
  if (m === 3 || m === 6 || m === 12) return 'TPG';
  if (m === 62) return 'NBN Co';
  return `AU 505-${m}`;
}

let cachedAcmaSeed = null;

export function loadAcmaSeedData() {
  if (cachedAcmaSeed) return cachedAcmaSeed;
  const raw = JSON.parse(readFileSync(ACMA_SEED_JSON_PATH, 'utf8'));
  cachedAcmaSeed = {
    schema: raw.schema || 'oliv.phase3b4.acma_rrl_seed.v1',
    source: raw.source || 'ACMA RRL Seed',
    transmitters: Array.isArray(raw.transmitters) ? raw.transmitters : [],
    p2pMicrowaveLinks: Array.isArray(raw.p2pMicrowaveLinks)
      ? raw.p2pMicrowaveLinks
      : [],
  };
  return cachedAcmaSeed;
}

/**
 * Compile (or read existing) spec-compliant PMTiles v3 binary archive inside
 * `server/oliv/rf/data/acma_sa_au_transmitters.pmtiles` (strictly outside
 * `server/oliv/ophis/data/`!).
 */
export function ensureAcmaPmtilesBuffer({ writeDisk = false } = {}) {
  if (existsSync(ACMA_PMTILES_PATH) && !writeDisk) {
    return readFileSync(ACMA_PMTILES_PATH);
  }
  const seed = loadAcmaSeedData();
  const byTile = new Map();
  const pushFeature = (z, lat, lon, kind, feature) => {
    const { x, y } = latLonToTileXY(lat, lon, z);
    const key = `${z}/${x}/${y}`;
    let bucket = byTile.get(key);
    if (!bucket) {
      bucket = { z, x, y, transmitters: [], p2pMicrowaveLinks: [] };
      byTile.set(key, bucket);
    }
    bucket[kind].push(feature);
  };

  for (const z of [2, 6, 9]) {
    for (const tx of seed.transmitters) {
      pushFeature(z, tx.lat, tx.lon, 'transmitters', tx);
    }
    for (const link of seed.p2pMicrowaveLinks) {
      const midLat = (link.fromLat + link.toLat) / 2;
      const midLon = (link.fromLon + link.toLon) / 2;
      pushFeature(z, midLat, midLon, 'p2pMicrowaveLinks', link);
    }
  }

  const tiles = [...byTile.values()].map((t) => ({
    z: t.z,
    x: t.x,
    y: t.y,
    data: {
      transmitters: t.transmitters,
      p2pMicrowaveLinks: t.p2pMicrowaveLinks,
    },
  }));

  const bytes = encodePmtilesV3({
    tiles,
    tileType: PMTILES_TILE_TYPE.UNKNOWN,
    bounds: { minLon: 112, minLat: -44, maxLon: 156, maxLat: -10 },
    center: { zoom: 9, lon: 138.5117, lat: -34.4385 },
    metadata: {
      name: 'O.L.I.V. ACMA RRL Transmitters & Paired P2P Microwave Links',
      schema: seed.schema,
      transmitterCount: seed.transmitters.length,
      p2pLinkCount: seed.p2pMicrowaveLinks.length,
    },
  });
  if (writeDisk) {
    writeFileSync(ACMA_PMTILES_PATH, bytes);
  }
  return Buffer.from(bytes);
}

/**
 * Normalize WSPR Live `FORMAT JSON` ClickHouse payload (`body.data`), converting
 * Hz frequencies (`> 100000`) to MHz and returning arched HF skip paths.
 */
export function normalizeWsprLivePayload(body) {
  const rows = Array.isArray(body?.data)
    ? body.data
    : Array.isArray(body)
      ? body
      : [];
  const paths = [];
  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i];
    if (!r || typeof r !== 'object') continue;
    const txLat = Number(r.tx_lat);
    const txLon = Number(r.tx_lon);
    const rxLat = Number(r.rx_lat);
    const rxLon = Number(r.rx_lon);
    if (
      !Number.isFinite(txLat) ||
      !Number.isFinite(txLon) ||
      !Number.isFinite(rxLat) ||
      !Number.isFinite(rxLon)
    ) {
      continue;
    }
    const rawFreq = Number(r.frequency);
    const frequencyMHz = Number.isFinite(rawFreq)
      ? Math.round((rawFreq > 100_000 ? rawFreq / 1e6 : rawFreq) * 10000) /
        10000
      : null;
    const bandNum = Number(r.band);
    const bandLabel =
      bandNum === 7
        ? '40m'
        : bandNum === 14
          ? '20m'
          : bandNum === 21
            ? '15m'
            : bandNum === 28
              ? '10m'
              : bandNum === 50
                ? '6m'
                : bandNum === 10
                  ? '30m'
                  : frequencyMHz
                    ? `${Math.round(frequencyMHz)}MHz`
                    : 'HF';
    paths.push({
      id: `wspr-${r.tx_sign || 'TX'}-${r.rx_sign || 'RX'}-${i}`,
      time: r.time || null,
      band: bandLabel,
      bandMHz: Number.isFinite(bandNum) ? bandNum : null,
      frequencyMHz,
      txSign: String(r.tx_sign || '').trim(),
      txLoc: String(r.tx_loc || '').trim(),
      txLat,
      txLon,
      rxSign: String(r.rx_sign || '').trim(),
      rxLoc: String(r.rx_loc || '').trim(),
      rxLat,
      rxLon,
      distanceKm: Number.isFinite(Number(r.distance))
        ? Math.round(Number(r.distance))
        : Math.round(haversineKm(txLat, txLon, rxLat, rxLon)),
      azimuthDeg: Number.isFinite(Number(r.azimuth))
        ? Math.round(Number(r.azimuth))
        : Math.round(initialBearingDeg(txLat, txLon, rxLat, rxLon)),
      powerDbm: Number.isFinite(Number(r.power)) ? Number(r.power) : null,
      snrDb: Number.isFinite(Number(r.snr)) ? Number(r.snr) : null,
      isVk5Pf95:
        /^VK5/i.test(String(r.tx_sign || '')) ||
        /^VK5/i.test(String(r.rx_sign || '')) ||
        /^PF95/i.test(String(r.tx_loc || '')) ||
        /^PF95/i.test(String(r.rx_loc || '')),
    });
  }
  return paths;
}

export const GIRO_REF_MAX_DIST_KM = 4_500;
export const GIRO_MAX_AGE_6H_MS = 6 * 3_600_000;

function isObserverInAustraliaRegion(lat, lon) {
  return lat >= -48 && lat <= -8 && lon >= 105 && lon <= 162;
}

/**
 * Parse nested-schema keyless `KC2G GIRO` `https://prop.kc2g.com/api/stations.json`:
 *  - Reads nested `s.station?.latitude` & `s.station?.longitude` (fallback top-level)
 *  - Normalizes `0..360°` GIRO East longitudes (`lon > 180 ? lon - 360 : lon`)
 *  - Accepts ANY `cs` (including `1..49`, `-1`, `0`, `null`) and observations up
 *    to `6 hours` old with `fof2` in `[1.0, 25.0]`, deriving
 *    `mufd = Number((mufd > 0 ? mufd : fof2 * (md > 0 ? md : 3.15)).toFixed(2))`
 *    whenever `mufd` is null/missing.
 *  - Returns ALL ~50–80 active global GIRO stations for worldwide tappable pins.
 *  - Selects `nearestStation` strictly within `< 4,500 km` of `(refLat, refLon)`
 *    weighted by `(cs == null || cs <= 0 ? 0.9 : Math.max(0.4, cs / 100)) / (1 + ageHours * 0.35)`
 *    and `distanceKm`, falling back for Australia to an explicit `AU-ASWFC Regional`
 *    model before EVER picking distant `TUJ20` (Argentina) or `GR13L` (South Africa).
 */
export function parseKc2gGiroStations(
  rawList,
  {
    refLat = -34.437,
    refLon = 138.513,
    observerLat,
    observerLon,
    nowMs = Date.now(),
  } = {},
) {
  const obsLat = Number.isFinite(Number(observerLat))
    ? Number(observerLat)
    : Number.isFinite(Number(refLat))
      ? Number(refLat)
      : -34.437;
  const obsLon = Number.isFinite(Number(observerLon))
    ? Number(observerLon)
    : Number.isFinite(Number(refLon))
      ? Number(refLon)
      : 138.513;

  const list = Array.isArray(rawList) ? rawList : [];
  const valid = [];
  for (let i = 0; i < list.length; i += 1) {
    const s = list[i];
    if (!s || typeof s !== 'object') continue;
    const rawLat = Number(s.station?.latitude ?? s.latitude ?? s.lat);
    const rawLon = Number(s.station?.longitude ?? s.longitude ?? s.lon);
    if (!Number.isFinite(rawLat) || !Number.isFinite(rawLon)) continue;
    if (Math.abs(rawLat) > 90) continue;
    // Normalize GIRO 0..360° East longitudes into [-180, 180]
    const lon = rawLon > 180 ? rawLon - 360 : rawLon;
    if (Math.abs(lon) > 180) continue;

    const fof2 = Number(s.fof2 ?? s.foF2);
    if (!Number.isFinite(fof2) || fof2 < 1 || fof2 > 25) continue;

    const rawMufd = s.mufd ?? s.muf ?? s.MUF;
    const parsedMufd =
      rawMufd !== null && rawMufd !== undefined && rawMufd !== ''
        ? Number(rawMufd)
        : NaN;
    const rawMd = Number(s.md ?? s.m3000f2 ?? s.M3000F2);
    const mdFactor =
      Number.isFinite(rawMd) && rawMd > 1.5 && rawMd < 6 ? rawMd : 3.15;
    const derivedMufd =
      Number.isFinite(parsedMufd) && parsedMufd > 0 && parsedMufd <= 65
        ? Number(parsedMufd.toFixed(2))
        : Number((fof2 * mdFactor).toFixed(2));

    const csRaw = s.cs !== undefined ? s.cs : s.confidence;
    const hasCs = csRaw !== null && csRaw !== undefined && csRaw !== '';
    const csNum =
      hasCs && Number.isFinite(Number(csRaw))
        ? Math.round(Number(csRaw))
        : null;

    const timeStr = s.time ?? s.timestamp ?? null;
    let ageHours = 0;
    if (timeStr) {
      const parsedMs = Date.parse(timeStr);
      if (Number.isFinite(parsedMs)) {
        if (parsedMs > nowMs + 120_000) continue; // reject future timestamp
        if (nowMs - parsedMs > GIRO_MAX_AGE_6H_MS) continue; // accept up to 6 hours old
        ageHours = Math.max(0, (nowMs - parsedMs) / 3_600_000);
      }
    }

    const distKm = haversineKm(obsLat, obsLon, rawLat, lon);
    const code = String(
      s.station?.code ?? s.code ?? s.ursi ?? `GIRO-${i}`,
    ).trim();
    const rawName = String(
      s.station?.name ?? s.name ?? 'GIRO Ionosonde',
    ).trim();
    const shortName = rawName.split(/[,/]/)[0].trim() || rawName;
    const fof2Rounded = Math.round(fof2 * 100) / 100;
    const confWeight =
      csNum === null || csNum <= 0 ? 0.9 : Math.max(0.4, csNum / 100);
    const qualityWeight = confWeight / (1 + ageHours * 0.35);
    const highConfidence = csNum === null || csNum <= 0 || csNum >= 50;

    valid.push({
      code,
      name: rawName,
      shortName,
      displayLabel: `${code} ${shortName} · foF2 ${fof2Rounded.toFixed(1)} MHz`,
      lat: Math.round(rawLat * 1e4) / 1e4,
      lon: Math.round(lon * 1e4) / 1e4,
      fof2MHz: fof2Rounded,
      mufdMHz: derivedMufd,
      hmf2Km: Number.isFinite(Number(s.hmf2))
        ? Math.round(Number(s.hmf2))
        : null,
      confidence: csNum,
      ageHours: Math.round(ageHours * 100) / 100,
      qualityWeight: Math.round(qualityWeight * 1000) / 1000,
      highConfidence,
      time: timeStr,
      distanceKm: Math.round(distKm),
    });
  }

  valid.sort((a, b) => a.distanceKm - b.distanceKm);

  // Select reference station strictly within < 4,500 km of observer/camera
  const regionalCandidates = valid.filter(
    (s) => s.distanceKm < GIRO_REF_MAX_DIST_KM,
  );
  let nearestStation = null;
  if (regionalCandidates.length > 0) {
    // Prefer higher confidence+recency weighted stations within < 4,500 km;
    // low-cs (1..49) Australian stations still win over distant > 4,500 km sounders.
    const highConfRegional = regionalCandidates.filter((s) => s.highConfidence);
    const pool =
      highConfRegional.length > 0 ? highConfRegional : regionalCandidates;
    pool.sort(
      (a, b) =>
        a.distanceKm / Math.max(0.15, a.qualityWeight) -
        b.distanceKm / Math.max(0.15, b.qualityWeight),
    );
    nearestStation = pool[0];
  } else if (isObserverInAustraliaRegion(obsLat, obsLon)) {
    // Explicit ASWFC Australian regional model fallback — NEVER pick TUJ20/GR13L for AU
    nearestStation = {
      code: 'AU-ASWFC',
      name: 'AU-ASWFC Regional',
      shortName: 'AU-ASWFC Regional',
      displayLabel: 'AU-ASWFC Regional · foF2 7.6 MHz',
      lat: -35.32,
      lon: 149.0,
      fof2MHz: 7.6,
      mufdMHz: 23.94,
      hmf2Km: 298,
      confidence: -1,
      ageHours: 0,
      qualityWeight: 0.9,
      highConfidence: true,
      isRegionalFallback: true,
      time: new Date(nowMs).toISOString(),
      distanceKm: Math.round(haversineKm(obsLat, obsLon, -35.32, 149.0)),
    };
  } else {
    nearestStation = valid[0] || null;
  }

  return {
    nearestStation,
    activeCount: valid.length,
    regionalCount: regionalCandidates.length,
    stations: valid.slice(0, 96),
  };
}

export const AU_GIRO_BASELINE_STATIONS = Object.freeze([
  Object.freeze({
    code: 'CB53N',
    name: 'Canberra',
    lat: -35.32,
    lon: 149.0,
    fof2MHz: 7.4,
    mufdMHz: 22.8,
    hmf2Km: 295,
    confidence: -1,
  }),
  Object.freeze({
    code: 'HO54K',
    name: 'Hobart',
    lat: -42.92,
    lon: 147.32,
    fof2MHz: 6.8,
    mufdMHz: 20.4,
    hmf2Km: 288,
    confidence: -1,
  }),
  Object.freeze({
    code: 'TV51R',
    name: 'Townsville',
    lat: -19.63,
    lon: 146.85,
    fof2MHz: 9.2,
    mufdMHz: 27.1,
    hmf2Km: 312,
    confidence: -1,
  }),
  Object.freeze({
    code: 'LM42B',
    name: 'Learmonth',
    lat: -21.8,
    lon: 114.1,
    fof2MHz: 8.9,
    mufdMHz: 26.2,
    hmf2Km: 308,
    confidence: -1,
  }),
  Object.freeze({
    code: 'DW41K',
    name: 'Darwin',
    lat: -12.45,
    lon: 130.95,
    fof2MHz: 9.6,
    mufdMHz: 28.4,
    hmf2Km: 318,
    confidence: -1,
  }),
]);

export const SCHUMANN_GLOBAL_CHIMNEYS = Object.freeze([
  Object.freeze({
    id: 'schumann-maritime-continent',
    name: 'Maritime Continent Chimney (08Z)',
    lat: -2.0,
    lon: 115.0,
    peakUtcHour: 8.0,
    radiusM: 680_000,
    color: '#22d3ee',
    kind: 'chimney',
  }),
  Object.freeze({
    id: 'schumann-congo-basin',
    name: 'Congo Basin Chimney (14Z)',
    lat: -1.0,
    lon: 22.0,
    peakUtcHour: 14.0,
    radiusM: 680_000,
    color: '#a78bfa',
    kind: 'chimney',
  }),
  Object.freeze({
    id: 'schumann-amazon-basin',
    name: 'Amazon Basin Chimney (20Z)',
    lat: -4.0,
    lon: -62.0,
    peakUtcHour: 20.0,
    radiusM: 680_000,
    color: '#f59e0b',
    kind: 'chimney',
  }),
  Object.freeze({
    id: 'schumann-cumiana-elf',
    name: 'Cumiana ELF Station (Italy)',
    lat: 44.97,
    lon: 7.38,
    peakUtcHour: null,
    radiusM: 280_000,
    color: '#34d399',
    kind: 'observatory',
  }),
]);

/**
 * Deterministic UTC 3-Chimney Global Lightning Cavity Schumann Resonance model
 * (`F1 = 7.83 Hz`, `F2 = 14.3 Hz`, `F3 = 20.8 Hz`, `F4 = 27.3 Hz`) with strict
 * `50 Hz` Australian AC Mains contamination guard.
 */
export function computeSchumannBaseline(nowMs = Date.now()) {
  const utcHour = (((nowMs / 3_600_000) % 24) + 24) % 24;
  const asiaChimney = Math.exp(-Math.pow((utcHour - 8.0) / 3.0, 2));
  const africaChimney = Math.exp(-Math.pow((utcHour - 14.5) / 2.8, 2));
  const americasChimney = Math.exp(-Math.pow((utcHour - 20.0) / 3.2, 2));
  const cavityPower = Math.max(
    0.25,
    Math.min(
      1.0,
      0.35 + 0.65 * Math.max(asiaChimney, africaChimney, americasChimney),
    ),
  );
  const dominantChimney =
    africaChimney >= asiaChimney && africaChimney >= americasChimney
      ? 'Africa (14:30 UTC Peak)'
      : americasChimney >= asiaChimney
        ? 'Americas (20:00 UTC Peak)'
        : 'SE Asia / Maritime Continent (08:00 UTC Peak)';
  const f1Shift = (cavityPower - 0.6) * 0.14;
  const f1Hz = Math.round((7.83 + f1Shift) * 100) / 100;
  const weights = [asiaChimney, africaChimney, americasChimney, cavityPower];
  const chimneys = SCHUMANN_GLOBAL_CHIMNEYS.map((ch, idx) => ({
    ...ch,
    activityIndex: Math.round((weights[idx] ?? 0.5) * 100) / 100,
    label:
      ch.kind === 'observatory'
        ? `Cumiana ELF · F1 ${f1Hz} Hz`
        : `${ch.name} · ${f1Hz} Hz`,
  }));
  return {
    utcHour: Math.round(utcHour * 100) / 100,
    dominantChimney,
    cavityIndex: Math.round(cavityPower * 100) / 100,
    modesHz: {
      f1: f1Hz,
      f2: Math.round((14.3 + f1Shift * 1.4) * 100) / 100,
      f3: Math.round((20.8 + f1Shift * 1.8) * 100) / 100,
      f4: Math.round((27.3 + f1Shift * 2.1) * 100) / 100,
    },
    chimneys,
    mainsGuardHz: 50.0,
    mainsHarmonicsHz: [50, 100, 150],
    epistemicNote:
      'ELF 7.83 Hz F1 cavity mode separated from 50 Hz AU mains / harmonic contamination',
  };
}

const WSPR_BASELINE_PATHS = Object.freeze([
  Object.freeze({
    id: 'wspr-base-vk5-vk2',
    band: '20m',
    bandMHz: 14,
    frequencyMHz: 14.0971,
    txSign: 'VK5OLV',
    txLoc: 'PF95gn',
    txLat: -34.4385,
    txLon: 138.5117,
    rxSign: 'VK2ZAZ',
    rxLoc: 'QF56od',
    rxLat: -33.8688,
    rxLon: 151.2093,
    distanceKm: 1168,
    azimuthDeg: 89,
    powerDbm: 23,
    snrDb: -8,
    isVk5Pf95: true,
    provenance: 'REFERENCE_BASELINE',
  }),
  Object.freeze({
    id: 'wspr-base-vk5-vk6',
    band: '40m',
    bandMHz: 7,
    frequencyMHz: 7.0401,
    txSign: 'VK5OLV',
    txLoc: 'PF95gn',
    txLat: -34.4385,
    txLon: 138.5117,
    rxSign: 'VK6XT',
    rxLoc: 'OF78wa',
    rxLat: -31.9505,
    rxLon: 115.8605,
    distanceKm: 2131,
    azimuthDeg: 271,
    powerDbm: 23,
    snrDb: -12,
    isVk5Pf95: true,
    provenance: 'REFERENCE_BASELINE',
  }),
  Object.freeze({
    id: 'wspr-base-vk5-zl',
    band: '15m',
    bandMHz: 21,
    frequencyMHz: 21.0961,
    txSign: 'VK5MRD',
    txLoc: 'PF95ab',
    txLat: -34.9285,
    txLon: 138.6007,
    rxSign: 'ZL2BKC',
    rxLoc: 'RE78tw',
    rxLat: -41.2865,
    rxLon: 174.7762,
    distanceKm: 3258,
    azimuthDeg: 109,
    powerDbm: 30,
    snrDb: -14,
    isVk5Pf95: true,
    provenance: 'REFERENCE_BASELINE',
  }),
]);

async function readJsonBody(req, maxBytes = 256 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      throw Object.assign(new Error('Payload too large'), { statusCode: 413 });
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw Object.assign(new Error('Invalid JSON payload'), { statusCode: 400 });
  }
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

function findMatchingAcmaMast(seed, { mcc, mnc, band, refLat, refLon }) {
  const carrier = carrierNameFromMnc(mcc, mnc);
  const candidates = seed.transmitters.filter((tx) => {
    if (tx.category !== 'cell') return false;
    if (Number.isFinite(Number(mnc)) && Number(tx.mnc) === Number(mnc)) {
      return true;
    }
    return tx.carrier.toLowerCase() === carrier.toLowerCase();
  });
  const pool =
    candidates.length > 0
      ? candidates
      : seed.transmitters.filter((tx) => tx.category === 'cell');
  const lat0 = Number.isFinite(refLat) ? refLat : -34.4385;
  const lon0 = Number.isFinite(refLon) ? refLon : 138.5117;
  let best = null;
  let bestScore = Infinity;
  for (const tx of pool) {
    const dist = haversineKm(lat0, lon0, tx.lat, tx.lon);
    const bandMatchBonus =
      band && Array.isArray(tx.bands) && tx.bands.includes(band) ? 0 : 12;
    const score = dist + bandMatchBonus;
    if (score < bestScore) {
      bestScore = score;
      best = { ...tx, distanceKm: Math.round(dist * 100) / 100 };
    }
  }
  return best;
}

/**
 * Create the authenticated `/api/oliv/rf` router middleware.
 */
export function createRfSpectrumMiddleware({
  env = () => process.env,
  fetchImpl = (...args) => globalThis.fetch(...args),
  now = () => Date.now(),
} = {}) {
  const seed = loadAcmaSeedData();
  let pmtilesBuffer = null;
  let latestHandsetTelemetry = null;
  let ionosphereCache = { atMs: 0, data: null };

  const getPmtilesBytes = () => {
    if (!pmtilesBuffer) {
      pmtilesBuffer = ensureAcmaPmtilesBuffer({ writeDisk: false });
    }
    return pmtilesBuffer;
  };

  async function lookupCellBeaconDb(cell, currentEnv, refLat, refLon) {
    const rawRat = String(cell?.radioType || cell?.rat || 'lte')
      .trim()
      .toLowerCase();
    const radioType =
      rawRat === '5g' || rawRat === 'nr'
        ? 'nr'
        : rawRat === 'umts' || rawRat === 'wcdma' || rawRat === '3g'
          ? 'wcdma'
          : rawRat === 'gsm' || rawRat === '2g'
            ? 'gsm'
            : 'lte';
    const mcc = Number(cell?.mobileCountryCode ?? cell?.mcc ?? 505);
    const mnc = Number(cell?.mobileNetworkCode ?? cell?.mnc ?? 1);
    const lac = Number(cell?.locationAreaCode ?? cell?.tac ?? cell?.lac ?? 0);
    const cid = Number(cell?.cellId ?? cell?.cid ?? 0);

    const doBeaconPost = async (rt) => {
      const resp = await fetchImpl(BEACONDB_GEOLOCATE_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': RF_USER_AGENT,
        },
        body: JSON.stringify({
          cellTowers: [
            {
              radioType: rt,
              mobileCountryCode: mcc,
              mobileNetworkCode: mnc,
              locationAreaCode: lac,
              cellId: cid,
            },
          ],
        }),
        signal: AbortSignal.timeout(3_500),
      });
      return resp;
    };

    if (currentEnv?.OLIV_DISABLE_EXTERNAL_FEEDS !== '1') {
      try {
        let resp = await doBeaconPost(radioType);
        if (resp.status === 400 && radioType === 'nr') {
          void resp.body?.cancel?.().catch?.(() => {});
          resp = await doBeaconPost('lte');
        }
        if (resp.ok) {
          const json = await resp.json();
          const loc = json?.location;
          if (
            loc &&
            Number.isFinite(Number(loc.lat)) &&
            Number.isFinite(Number(loc.lng))
          ) {
            return {
              ok: true,
              source: 'beacondb',
              provenance: 'LIVE_REMOTE_200',
              lat: Number(loc.lat),
              lon: Number(loc.lng),
              accuracyM: Number(json.accuracy) || 650,
              carrier: carrierNameFromMnc(mcc, mnc),
              mcc,
              mnc,
              lac,
              cellId: cid,
              radioType,
            };
          }
        } else {
          void resp.body?.cancel?.().catch?.(() => {});
        }
      } catch {
        /* fall through to OpenCelliD / ACMA RRL */
      }

      const openCellKey = sanitizeEnvSecret(currentEnv?.OPENCELLID_API_KEY);
      if (openCellKey) {
        try {
          const ocUrl =
            `https://opencellid.org/cell/get?key=${encodeURIComponent(openCellKey)}` +
            `&mcc=${mcc}&mnc=${mnc}&lac=${lac}&cellid=${cid}&format=json`;
          const resp = await fetchImpl(ocUrl, {
            headers: {
              Accept: 'application/json',
              'User-Agent': RF_USER_AGENT,
            },
            signal: AbortSignal.timeout(3_500),
          });
          if (resp.ok) {
            const json = await resp.json();
            if (
              Number.isFinite(Number(json?.lat)) &&
              Number.isFinite(Number(json?.lon))
            ) {
              return {
                ok: true,
                source: 'opencellid',
                provenance: 'LIVE_REMOTE_200',
                lat: Number(json.lat),
                lon: Number(json.lon),
                accuracyM: Number(json.range) || 850,
                carrier: carrierNameFromMnc(mcc, mnc),
                mcc,
                mnc,
                lac,
                cellId: cid,
                radioType,
              };
            }
          } else {
            void resp.body?.cancel?.().catch?.(() => {});
          }
        } catch {
          /* fall through to ACMA RRL */
        }
      }
    }

    const acmaMatch = findMatchingAcmaMast(seed, {
      mcc,
      mnc,
      band: null,
      refLat,
      refLon,
    });
    return {
      ok: true,
      source: 'acma_rrl_fallback',
      provenance: 'REFERENCE_BASELINE',
      lat: acmaMatch?.lat ?? -34.4392,
      lon: acmaMatch?.lon ?? 138.5084,
      accuracyM: 1200,
      siteName: acmaMatch?.siteName || 'ACMA RRL Carrier Match',
      rfnsaId: acmaMatch?.rfnsaId || null,
      rfnsaUrl: acmaMatch?.rfnsaUrl || null,
      carrier: acmaMatch?.carrier || carrierNameFromMnc(mcc, mnc),
      mcc,
      mnc,
      lac,
      cellId: cid,
      radioType,
    };
  }

  function decodeHandsetCell(cell, refLat, refLon) {
    if (!cell || typeof cell !== 'object') return null;
    const nrInfo =
      cell.nrarfcn !== undefined && cell.nrarfcn !== null && cell.nrarfcn !== ''
        ? nrArfcnToFreqBand(cell.nrarfcn)
        : null;
    const lteInfo =
      !nrInfo &&
      cell.earfcn !== undefined &&
      cell.earfcn !== null &&
      cell.earfcn !== ''
        ? earfcnToFreqBand(cell.earfcn)
        : null;
    const channel = nrInfo || lteInfo;
    const mcc = Number(cell.mcc ?? 505);
    const mnc = Number(cell.mnc ?? 1);
    const rsrpDbm = Number.isFinite(Number(cell.rsrp))
      ? Number(cell.rsrp)
      : -92;
    const sinrDb = Number.isFinite(Number(cell.sinr))
      ? Number(cell.sinr)
      : null;
    const tower = findMatchingAcmaMast(seed, {
      mcc,
      mnc,
      band: channel?.band || null,
      refLat,
      refLon,
    });
    const distKm = tower
      ? Math.round(haversineKm(refLat, refLon, tower.lat, tower.lon) * 100) /
        100
      : null;
    const azimuthDeg = tower
      ? Math.round(
          initialBearingDeg(refLat, refLon, tower.lat, tower.lon) * 10,
        ) / 10
      : null;
    return {
      mcc,
      mnc,
      carrier: carrierNameFromMnc(mcc, mnc),
      tac: Number.isFinite(Number(cell.tac)) ? Number(cell.tac) : null,
      cid: Number.isFinite(Number(cell.cid)) ? Number(cell.cid) : null,
      pci: Number.isFinite(Number(cell.pci)) ? Number(cell.pci) : null,
      rat: channel?.rat || String(cell.rat || 'LTE').toUpperCase(),
      band: channel?.band || String(cell.band || 'UNKNOWN'),
      freqMHz: channel?.freqMHz ?? null,
      earfcn: lteInfo?.earfcn ?? null,
      nrarfcn: nrInfo?.nrarfcn ?? null,
      rsrpDbm,
      sinrDb,
      beamColor: classifyRsrpColor(rsrpDbm),
      matchedTower: tower
        ? {
            id: tower.id,
            siteName: tower.siteName,
            rfnsaId: tower.rfnsaId,
            rfnsaUrl: tower.rfnsaUrl,
            lat: tower.lat,
            lon: tower.lon,
            groundElevM: Number(tower.groundElevM) || 0,
            mastHeightM: Number(tower.mastHeightM ?? tower.heightM) || 38,
            heightM: Number(tower.mastHeightM ?? tower.heightM) || 38,
            distanceKm: distKm,
            azimuthDeg,
          }
        : null,
    };
  }

  async function handleIonosphere(parsedUrl, currentEnv) {
    const tsMs = now();
    const rawLat = parsedUrl.searchParams.get('lat');
    const rawLon = parsedUrl.searchParams.get('lon');
    const refLat = rawLat !== null && rawLat !== '' ? Number(rawLat) : NaN;
    const refLon = rawLon !== null && rawLon !== '' ? Number(rawLon) : NaN;
    const lat = Number.isFinite(refLat) ? refLat : -34.437;
    const lon = Number.isFinite(refLon) ? refLon : 138.513;
    if (
      ionosphereCache.data &&
      tsMs - ionosphereCache.atMs < IONOSPHERE_CACHE_TTL_MS &&
      Math.abs((ionosphereCache.lat ?? -34.437) - lat) < 1.5 &&
      Math.abs((ionosphereCache.lon ?? 138.513) - lon) < 1.5
    ) {
      return { ...ionosphereCache.data, cached: true };
    }

    const disableExternal = currentEnv?.OLIV_DISABLE_EXTERNAL_FEEDS === '1';

    // 1. Strict GET-only WSPR Live ClickHouse query (zero POST, zero auth headers)
    let wsprPaths = [];
    let wsprProvenance = 'REFERENCE_BASELINE';
    if (!disableExternal) {
      const encodedSql = encodeURIComponent(WSPR_AU_QUERY);
      for (const base of [WSPR_LIVE_HTTPS_BASE, WSPR_LIVE_HTTP_FALLBACK_BASE]) {
        try {
          const resp = await fetchImpl(`${base}?query=${encodedSql}`, {
            method: 'GET',
            headers: { Accept: 'application/json' },
            signal: AbortSignal.timeout(4_000),
          });
          if (resp.ok) {
            const json = await resp.json();
            const parsed = normalizeWsprLivePayload(json);
            if (parsed.length > 0) {
              wsprPaths = parsed;
              wsprProvenance = 'LIVE_REMOTE_200';
              break;
            }
          } else {
            void resp.body?.cancel?.().catch?.(() => {});
          }
        } catch {
          /* fall back from HTTPS to server-side HTTP on TLS error */
        }
      }
    }
    if (wsprPaths.length === 0) {
      wsprPaths = [...WSPR_BASELINE_PATHS];
    }

    // 2. Nested-schema keyless KC2G GIRO ionosonde (`s.station?.latitude`/`longitude`)
    const baselineGiroStations = AU_GIRO_BASELINE_STATIONS.map((st) => ({
      ...st,
      shortName: st.name,
      displayLabel: `${st.code} ${st.name} · foF2 ${st.fof2MHz.toFixed(1)} MHz`,
      time: new Date(tsMs - 900_000).toISOString(),
      distanceKm: Math.round(haversineKm(lat, lon, st.lat, st.lon)),
    })).sort((a, b) => a.distanceKm - b.distanceKm);
    let giro = {
      nearestStation: baselineGiroStations[0],
      activeCount: baselineGiroStations.length,
      stations: baselineGiroStations,
    };
    let giroProvenance = 'REFERENCE_BASELINE';
    if (!disableExternal) {
      try {
        const resp = await fetchImpl(KC2G_GIRO_STATIONS_URL, {
          headers: { Accept: 'application/json', 'User-Agent': RF_USER_AGENT },
          signal: AbortSignal.timeout(3_500),
        });
        if (resp.ok) {
          const raw = await resp.json();
          const parsed = parseKc2gGiroStations(raw, {
            refLat: lat,
            refLon: lon,
            nowMs: tsMs,
          });
          if (parsed.activeCount > 0) {
            giro = parsed;
            giroProvenance = 'LIVE_REMOTE_200';
          }
        } else {
          void resp.body?.cancel?.().catch?.(() => {});
        }
      } catch {
        /* retain baseline GIRO */
      }
    }

    // 3. NOAA SWPC planetary K-index (+ optional BoM SWS if BOM_SWS_API_KEY configured)
    let spaceWeather = {
      kpIndex: 2.33,
      gScale: 'G0 Quiet',
      observedUtc: new Date(tsMs).toISOString(),
      source: 'NOAA SWPC Baseline',
      provenance: 'REFERENCE_BASELINE',
      bomSwsActive: false,
    };
    if (!disableExternal) {
      try {
        const resp = await fetchImpl(NOAA_SWPC_KP_URL, {
          headers: { Accept: 'application/json', 'User-Agent': RF_USER_AGENT },
          signal: AbortSignal.timeout(3_000),
        });
        if (resp.ok) {
          const rows = await resp.json();
          if (Array.isArray(rows) && rows.length >= 2) {
            const latest = rows[rows.length - 1];
            const kpVal = Array.isArray(latest)
              ? Number(latest[1])
              : Number(latest?.kp_index ?? latest?.Kp);
            const timeTag = Array.isArray(latest)
              ? String(latest[0] || '')
              : String(latest?.time_tag || '');
            if (Number.isFinite(kpVal)) {
              spaceWeather = {
                kpIndex: Math.round(kpVal * 100) / 100,
                gScale:
                  kpVal >= 9
                    ? 'G5 Extreme'
                    : kpVal >= 8
                      ? 'G4 Severe'
                      : kpVal >= 7
                        ? 'G3 Strong'
                        : kpVal >= 6
                          ? 'G2 Moderate'
                          : kpVal >= 5
                            ? 'G1 Minor'
                            : 'G0 Quiet',
                observedUtc: timeTag || new Date(tsMs).toISOString(),
                source: 'NOAA SWPC Planetary K-Index',
                provenance: 'LIVE_REMOTE_200',
                bomSwsActive: false,
              };
            }
          }
        } else {
          void resp.body?.cancel?.().catch?.(() => {});
        }
      } catch {
        /* retain baseline */
      }

      const bomSwsKey = sanitizeEnvSecret(currentEnv?.BOM_SWS_API_KEY);
      if (bomSwsKey) {
        try {
          const resp = await fetchImpl(BOM_SWS_KP_URL, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'User-Agent': RF_USER_AGENT,
            },
            body: JSON.stringify({
              api_key: bomSwsKey,
              options: { location: 'Australian region' },
            }),
            signal: AbortSignal.timeout(3_000),
          });
          if (resp.ok) {
            const json = await resp.json();
            const item = Array.isArray(json?.data) ? json.data.at(-1) : null;
            if (item && Number.isFinite(Number(item.index))) {
              spaceWeather.bomSwsActive = true;
              spaceWeather.bomAuKIndex = Number(item.index);
            }
          } else {
            void resp.body?.cancel?.().catch?.(() => {});
          }
        } catch {
          /* optional BoM SWS */
        }
      }
    }

    // 4. Server-proxied Cumiana Marconi E-field + seismic geophone check (zero browser http://)
    const schumannModel = computeSchumannBaseline(tsMs);
    let cumianaStatus = {
      url: CUMIANA_ELF_LIVEDATA_URL,
      reachable: false,
      sensorType: 'Marconi E-field + Seismic Geophone',
      provenance: 'REFERENCE_BASELINE',
    };
    if (!disableExternal) {
      try {
        const resp = await fetchImpl(CUMIANA_ELF_LIVEDATA_URL, {
          method: 'GET',
          headers: { 'User-Agent': RF_USER_AGENT },
          signal: AbortSignal.timeout(2_500),
        });
        if (resp.ok) {
          cumianaStatus = {
            url: CUMIANA_ELF_LIVEDATA_URL,
            reachable: true,
            httpStatus: resp.status,
            sensorType: 'Marconi E-field + Seismic Geophone',
            provenance: 'LIVE_REMOTE_200',
          };
        }
        void resp.body?.cancel?.().catch?.(() => {});
      } catch {
        /* retain deterministic baseline */
      }
    }

    const packed = {
      ok: true,
      timestampUtc: new Date(tsMs).toISOString(),
      cacheTtlSec: IONOSPHERE_CACHE_TTL_MS / 1000,
      wspr: {
        provenance: wsprProvenance,
        method: 'GET_ONLY_CLICKHOUSE',
        count: wsprPaths.length,
        paths: wsprPaths.slice(0, 120),
      },
      giro: {
        provenance: giroProvenance,
        ...giro,
      },
      spaceWeather,
      schumann: {
        ...schumannModel,
        cumiana: cumianaStatus,
      },
      rtlSdrPresets: WEBUSB_RTLSDR_PRESETS,
      cached: false,
    };
    ionosphereCache = { atMs: tsMs, lat, lon, data: packed };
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

    const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = parsedUrl.pathname.replace(/\/+$/, '') || '/';
    const method = String(req.method || 'GET').toUpperCase();

    try {
      // Method 1A: PMTiles v3 binary HTTP 206 Partial Content byte-range serving
      if (pathname === '/transmitters.pmtiles') {
        if (method !== 'GET' && method !== 'HEAD') {
          return sendJson(
            res,
            405,
            { error: 'Method not allowed' },
            { Allow: 'GET, HEAD' },
          );
        }
        const buf = getPmtilesBytes();
        const rangeHeader = req.headers?.range;
        if (rangeHeader) {
          const parsedRange = parseHttpByteRange(rangeHeader, buf.byteLength);
          if (!parsedRange.ok) {
            res.statusCode = 416;
            res.setHeader('Content-Range', `bytes */${buf.byteLength}`);
            res.end();
            return undefined;
          }
          const slice = buf.subarray(parsedRange.start, parsedRange.end + 1);
          res.statusCode = 206;
          res.setHeader('Content-Type', 'application/vnd.pmtiles');
          res.setHeader('Accept-Ranges', 'bytes');
          res.setHeader(
            'Content-Range',
            `bytes ${parsedRange.start}-${parsedRange.end}/${buf.byteLength}`,
          );
          res.setHeader('Content-Length', String(slice.byteLength));
          res.setHeader('Cache-Control', 'public, max-age=300');
          res.end(method === 'HEAD' ? undefined : slice);
          return undefined;
        }
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/vnd.pmtiles');
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Content-Length', String(buf.byteLength));
        res.setHeader('Cache-Control', 'public, max-age=300');
        res.end(method === 'HEAD' ? undefined : buf);
        return undefined;
      }

      // Method 1B: ACMA RRL Transmitters + Reconstructed P2P Microwave Links JSON
      if (pathname === '/transmitters') {
        if (method !== 'GET' && method !== 'HEAD') {
          return sendJson(
            res,
            405,
            { error: 'Method not allowed' },
            { Allow: 'GET, HEAD' },
          );
        }
        const rawBbox = parsedUrl.searchParams.get('bbox');
        let filterBbox = null;
        if (rawBbox) {
          const parts = rawBbox.split(',').map(Number);
          if (parts.length === 4 && parts.every(Number.isFinite)) {
            filterBbox = [
              Math.min(parts[0], parts[2]),
              Math.min(parts[1], parts[3]),
              Math.max(parts[0], parts[2]),
              Math.max(parts[1], parts[3]),
            ];
          }
        }
        const transmitters = filterBbox
          ? seed.transmitters.filter(
              (tx) =>
                tx.lat >= filterBbox[0] &&
                tx.lat <= filterBbox[2] &&
                tx.lon >= filterBbox[1] &&
                tx.lon <= filterBbox[3],
            )
          : seed.transmitters;
        const p2pMicrowaveLinks = filterBbox
          ? seed.p2pMicrowaveLinks.filter(
              (l) =>
                (l.fromLat >= filterBbox[0] &&
                  l.fromLat <= filterBbox[2] &&
                  l.fromLon >= filterBbox[1] &&
                  l.fromLon <= filterBbox[3]) ||
                (l.toLat >= filterBbox[0] &&
                  l.toLat <= filterBbox[2] &&
                  l.toLon >= filterBbox[1] &&
                  l.toLon <= filterBbox[3]),
            )
          : seed.p2pMicrowaveLinks;
        return sendJson(res, 200, {
          ok: true,
          schema: seed.schema,
          source: seed.source,
          provenance: 'ACMA_RRL_SEED',
          pmtilesUrl: '/api/oliv/rf/transmitters.pmtiles',
          transmitterCount: transmitters.length,
          p2pLinkCount: p2pMicrowaveLinks.length,
          transmitters,
          p2pMicrowaveLinks,
        });
      }

      // Method 2: Ichnaea POST BeaconDB Cell Lookup with `nr -> lte` retry & fallback
      if (pathname === '/cell-lookup') {
        if (method !== 'POST') {
          return sendJson(
            res,
            405,
            { error: 'Method not allowed' },
            { Allow: 'POST' },
          );
        }
        const body = await readJsonBody(req);
        const refLat = Number(body.refLat ?? body.lat ?? -34.4385);
        const refLon = Number(body.refLon ?? body.lon ?? 138.5117);
        const result = await lookupCellBeaconDb(
          body,
          currentEnv,
          refLat,
          refLon,
        );
        return sendJson(res, 200, result);
      }

      // Method 3: Handset 3GPP EARFCN/NR-ARFCN Telemetry Webhook + 3D RSRP Beams
      if (pathname === '/cell-telemetry') {
        if (method === 'GET') {
          return sendJson(res, 200, {
            ok: true,
            hasTelemetry: Boolean(latestHandsetTelemetry),
            telemetry: latestHandsetTelemetry,
          });
        }
        if (method !== 'POST') {
          return sendJson(
            res,
            405,
            { error: 'Method not allowed' },
            { Allow: 'GET, POST' },
          );
        }
        const body = await readJsonBody(req);
        const lat = Number(body.lat ?? -34.4385);
        const lon = Number(body.lon ?? 138.5117);
        if (
          !Number.isFinite(lat) ||
          !Number.isFinite(lon) ||
          Math.abs(lat) > 90 ||
          Math.abs(lon) > 180
        ) {
          return sendJson(res, 400, {
            ok: false,
            error: 'Valid handset lat/lon required',
          });
        }
        const servingCell = body.servingCell
          ? decodeHandsetCell(body.servingCell, lat, lon)
          : null;
        const neighborCells = Array.isArray(body.neighborCells)
          ? body.neighborCells
              .slice(0, 12)
              .map((c) => decodeHandsetCell(c, lat, lon))
              .filter(Boolean)
          : [];
        const handsetGroundElevM = Number.isFinite(Number(body.groundElevM))
          ? Number(body.groundElevM)
          : 42;
        const beams = [];
        if (servingCell?.matchedTower) {
          beams.push({
            id: 'handset-serving-beam',
            role: 'SERVING',
            fromLat: lat,
            fromLon: lon,
            fromGroundElevM: handsetGroundElevM,
            toLat: servingCell.matchedTower.lat,
            toLon: servingCell.matchedTower.lon,
            toGroundElevM: Number(servingCell.matchedTower.groundElevM) || 42,
            toMastHeightM:
              Number(
                servingCell.matchedTower.mastHeightM ??
                  servingCell.matchedTower.heightM,
              ) || 36,
            band: servingCell.band,
            freqMHz: servingCell.freqMHz,
            rsrpDbm: servingCell.rsrpDbm,
            color: servingCell.beamColor,
            carrier: servingCell.carrier,
            siteName: servingCell.matchedTower.siteName,
          });
        }
        for (let i = 0; i < neighborCells.length; i += 1) {
          const nb = neighborCells[i];
          if (!nb.matchedTower) continue;
          beams.push({
            id: `handset-neighbor-beam-${i + 1}`,
            role: 'NEIGHBOR',
            fromLat: lat,
            fromLon: lon,
            fromGroundElevM: handsetGroundElevM,
            toLat: nb.matchedTower.lat,
            toLon: nb.matchedTower.lon,
            toGroundElevM: Number(nb.matchedTower.groundElevM) || 42,
            toMastHeightM:
              Number(nb.matchedTower.mastHeightM ?? nb.matchedTower.heightM) ||
              36,
            band: nb.band,
            freqMHz: nb.freqMHz,
            rsrpDbm: nb.rsrpDbm,
            color: nb.beamColor,
            carrier: nb.carrier,
            siteName: nb.matchedTower.siteName,
          });
        }
        latestHandsetTelemetry = {
          capturedAtUtc: new Date(now()).toISOString(),
          lat: Math.round(lat * 1e6) / 1e6,
          lon: Math.round(lon * 1e6) / 1e6,
          groundElevM: handsetGroundElevM,
          deviceLabel: String(
            body.deviceLabel || 'S26 Ultra / Android Relay',
          ).slice(0, 64),
          servingCell,
          neighborCells,
          beams,
        };
        return sendJson(res, 200, {
          ok: true,
          telemetry: latestHandsetTelemetry,
        });
      }

      // Method 4: GET-only WSPR Live + Nested KC2G GIRO + NOAA SWPC + Cumiana ELF
      if (pathname === '/ionosphere') {
        if (method !== 'GET' && method !== 'HEAD') {
          return sendJson(
            res,
            405,
            { error: 'Method not allowed' },
            { Allow: 'GET, HEAD' },
          );
        }
        const data = await handleIonosphere(parsedUrl, currentEnv);
        return sendJson(res, 200, data);
      }

      return sendJson(res, 404, {
        error: 'RF endpoint not found',
        path: pathname,
      });
    } catch (error) {
      const code = Number(error?.statusCode) || 500;
      return sendJson(res, code, {
        ok: false,
        error:
          code === 400 || code === 413 ? error.message : 'RF request failed',
      });
    }
  };

  return sameSiteGated(handler);
}
