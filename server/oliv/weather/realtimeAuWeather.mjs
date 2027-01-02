/**
 * Phase 3B.4.2 — Same-Origin Worldwide Live Weather Tile Proxy, 30-Dome
 * Suffix-Exact Regional & Capital AU BoM `.T.` Doppler Network, `LibreWXR`
 * (`api.librewxr.net`, CC-BY-4.0, `z<=12` `512px`, `0` Watermarked RainViewer),
 * NOAA `nowCOAST` OGC GeoServer WMS `1.3.0` (`±20,012.5 km` Antimeridian Inset),
 * NASA GIBS `VIIRS_NOAA21` & `IMERG`, Pure-Node Parent-Tile Overzoom Cropping,
 * Antimeridian-Safe Global `bbox` METARs (`inHg->hPa` & `VRB`-safe) &
 * Worldwide `ISIGMET` + WMO CAP Alerts + Storm Cells + GOES/Meteosat Lightning
 * (`server/oliv/weather/realtimeAuWeather.mjs`).
 *
 * Mounted identically at `/api/oliv/weather` in BOTH Vite dev/preview
 * (`server/oliv/viteConfig.mjs`) AND production `server/oliv/cloudrunServer.mjs`
 * behind `cloudAuthGate` + defense-in-depth `sameSiteGated` and
 * `OLIV_CLOUD_AUTH_VERIFIED`:
 *  - `GET /tiles/:layer/:z/:x/:y` — Same-origin `600`-entry `5m` LRU proxy with
 *    parent-tile overzoom cropping (never blank `1×1` PNG on `z > maxLayerZ`) for:
 *      * `global-radar`    (`LibreWXR` `512px` NEXRAD scheme `6` `1_1.png`
 *                           `z = 1..10`, optional `?arrows=light`, watermark-free
 *                           fallbacks: NOAA `nowCOAST`, IEM NEXRAD, GIBS `IMERG`)
 *      * `radar-nowcast`   (`LibreWXR` `+60m` radar+NWP forecast `z = 1..10`
 *                           with `?arrows=light`)
 *      * `global-ir`       (NOAA `nowCOAST` `global_longwave_imagery_mosaic`
 *                           antimeridian-inset `[-20012500, +20012500]` +
 *                           `LibreWXR` satellite `/512/{z}/{x}/{y}/0/0_0.png` +
 *                           IEM GOES IR + NASA GIBS IR + `VIIRS_NOAA21`, `z = 1..7`)
 *      * `viirs-truecolor` (NASA GIBS `VIIRS_NOAA21_CorrectedReflectance_TrueColor`
 *                           completed pass `now - 28h`, fallback `VIIRS_NOAA20`,
 *                           `z <= 7`, zero retired Suomi-NPP refs)
 *      * `imerg-precip`    (NASA GIBS `IMERG_Precipitation_Rate` `60°N–60°S`, `z <= 6`)
 *  - `GET /bom-radar/:siteId.png` — Same-origin `512×512` BoM `.T.` radial frame
 *                                   resolving latest `.T.\d{12}\.png` from
 *                                   `reg.bom.gov.au/products/{siteId}.loop.shtml`
 *  - `GET /bom-radar`             — 30-dome suffix-exact radial dome metadata
 *                                   (`IDR00004` permanently excluded) + `LibreWXR`
 *  - `GET /clouds`                — Worldwide satellite cloud layer catalog
 *  - `GET /metar`                 — Antimeridian-safe `?bbox=` & 100+ worldwide
 *                                   hub METARs (`inHg->hPa`, `VRB`-safe,
 *                                   `HTTP 204`-safe, batched Open-Meteo backfill)
 *  - `GET /hazards`               — Worldwide `ISIGMET` + `AIRSIGMET` + `LibreWXR`
 *                                   WMO CAP alerts + storm cells + lightning
 */

import { deflateSync, inflateSync } from 'node:zlib';
import { sameSiteGated } from '../../providers/common/same-site.js';
import { OLIV_PLANETARY_USER_AGENT } from '../adsbFeedShield.mjs';
import {
  OLIV_CLOUD_AUTH_VERIFIED,
  isAuthGateEnabled,
} from '../cloudAuthGate.mjs';
import { haversineKm } from '../h3PlanetaryGrid.mjs';

export const WEATHER_USER_AGENT = OLIV_PLANETARY_USER_AGENT;
export const WEATHER_ATTRIBUTION =
  'Data: LibreWXR (CC BY 4.0) / BoM / NOAA / NASA GIBS';
export const BOM_BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';
export const WEATHER_CACHE_TTL_MS = 3 * 60_000;
export const WEATHER_METAR_TTL_MS = 5 * 60_000;
export const WEATHER_HAZARDS_TTL_MS = 5 * 60_000;
export const LIBREWXR_MAPS_TTL_MS = 2 * 60_000;
export const TILE_LRU_MAX_ENTRIES = 600;
export const TILE_LRU_TTL_MS = 5 * 60_000;
export const WEB_MERCATOR_HALF_WORLD_M = 20037508.342789244;
export const NOWCOAST_X_INSET_MAX_M = 20_012_500;

export const LIBREWXR_HOST = 'https://api.librewxr.net';
export const LIBREWXR_MAPS_URL =
  'https://api.librewxr.net/v2/weather-maps.json';
export const LIBREWXR_MAPS_FALLBACK_URL =
  'https://api.librewxr.net/public/weather-maps.json';
export const LIBREWXR_ALERTS_URL = 'https://api.librewxr.net/v2/alerts';
export const LIBREWXR_STORM_CELLS_URL =
  'https://api.librewxr.net/v2/storm-cells?format=json';
export const LIBREWXR_LIGHTNING_URL = 'https://api.librewxr.net/v2/lightning';

export const WEATHER_LAYER_MAX_ZOOM = Object.freeze({
  'global-radar': 10,
  'radar-nowcast': 10,
  'global-ir': 7,
  'viirs-truecolor': 7,
  'imerg-precip': 6,
});

export const NOWCOAST_SATELLITE_OWS_URL =
  'https://nowcoast.noaa.gov/geoserver/observations/satellite/ows';
export const NOWCOAST_RADAR_OWS_URL =
  'https://nowcoast.noaa.gov/geoserver/observations/weather_radar/ows';
export const NOWCOAST_LIGHTNING_OWS_URL =
  'https://nowcoast.noaa.gov/geoserver/observations/lightning_detection/ows';
export const IEM_GOES_IR_TEMPLATE =
  'https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/goes-ir-4km-900913/{z}/{x}/{y}.png';
export const IEM_NEXRAD_TEMPLATE =
  'https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q-900913/{z}/{x}/{y}.png';
export const AVIATION_WEATHER_ISIGMET_URL =
  'https://aviationweather.gov/api/data/isigmet?format=json';
export const AVIATION_WEATHER_AIRSIGMET_URL =
  'https://aviationweather.gov/api/data/airsigmet?format=json';

export const AVIATION_WEATHER_METAR_IDS = Object.freeze([
  'YPED',
  'YPAD',
  'YPPF',
  'YPWR',
  'YMML',
  'YSSY',
  'YBBN',
  'YPPH',
  'YPDN',
  'YSCB',
  'YMHB',
]);
export const AVIATION_WEATHER_METAR_URL = `https://aviationweather.gov/api/data/metar?ids=${AVIATION_WEATHER_METAR_IDS.join(',')}&hours=3&format=json`;

/**
 * Enforce BoM's exact product-ID suffix-to-range rule:
 *   `'4' -> 64 km`, `'3' -> 128 km`, `'2' -> 256 km`, `'1' -> 512 km`.
 */
export function resolveBomRangeKmFromId(siteId) {
  const id = String(siteId || '')
    .trim()
    .toUpperCase();
  if (!/^IDR\d{3}$/.test(id) || id === 'IDR00004') return null;
  const suffix = id.slice(-1);
  if (suffix === '4') return 64;
  if (suffix === '3') return 128;
  if (suffix === '2') return 256;
  if (suffix === '1') return 512;
  return null;
}

function makeBomRadialDome(id, siteName, region, centerLat, centerLon) {
  const rangeKm = resolveBomRangeKmFromId(id);
  if (!rangeKm) {
    throw new Error(`Invalid BoM radial radar product ID: ${id}`);
  }
  const minZoom = rangeKm <= 64 ? 9 : rangeKm <= 128 ? 7 : 6;
  const maxZoom = rangeKm <= 64 ? 15 : rangeKm <= 128 ? 14 : 12;
  return Object.freeze({
    id,
    name: `${siteName} (${rangeKm} km)`,
    siteName,
    region,
    centerLat,
    centerLon,
    rangeKm,
    minZoom,
    maxZoom,
  });
}

/**
 * Suffix-exact 30-site (35 product domes) Regional & Capital Australian BoM `.T.`
 * single-site `512×512` radial Doppler radar network (`IDR00004` permanently
 * excluded; every `rangeKm` strictly matches its product suffix digit:
 * `4 -> 64 km`, `3 -> 128 km`, `2 -> 256 km`, `1 -> 512 km`).
 * `IDR643` remains at index `0` as the primary Adelaide Buckland Park dome.
 */
export const BOM_RADIAL_RADARS = Object.freeze([
  // SA (5 sites, 7 domes including 64 km Mallala/Adelaide high-zoom IDR644)
  makeBomRadialDome('IDR643', 'Adelaide Buckland Park', 'SA', -34.617, 138.469),
  makeBomRadialDome('IDR644', 'Adelaide Buckland Park', 'SA', -34.617, 138.469),
  makeBomRadialDome('IDR642', 'Adelaide Buckland Park', 'SA', -34.617, 138.469),
  makeBomRadialDome('IDR463', 'Adelaide Sellicks Hill', 'SA', -35.33, 138.503),
  makeBomRadialDome('IDR332', 'Ceduna', 'SA', -32.13, 133.696),
  makeBomRadialDome('IDR272', 'Woomera', 'SA', -31.156, 136.804),
  makeBomRadialDome('IDR142', 'Mt Gambier', 'SA', -37.748, 140.774),
  // VIC / TAS (6 sites, 7 domes)
  makeBomRadialDome('IDR023', 'Melbourne Laverton', 'VIC', -37.855, 144.756),
  makeBomRadialDome('IDR022', 'Melbourne Laverton', 'VIC', -37.855, 144.756),
  makeBomRadialDome('IDR302', 'Mildura', 'VIC', -34.236, 142.086),
  makeBomRadialDome('IDR492', 'Yarrawonga', 'VIC', -36.03, 146.023),
  makeBomRadialDome('IDR682', 'Bairnsdale', 'VIC', -37.888, 147.576),
  makeBomRadialDome('IDR763', 'Hobart Mt Koonya', 'TAS', -43.113, 147.806),
  makeBomRadialDome('IDR522', 'West Takone', 'TAS', -41.181, 145.579),
  // NSW / ACT (6 sites, 6 domes)
  makeBomRadialDome('IDR713', 'Sydney Terrey Hills', 'NSW', -33.701, 151.21),
  makeBomRadialDome(
    'IDR403',
    'Canberra Captains Flat',
    'ACT',
    -35.661,
    149.512,
  ),
  makeBomRadialDome('IDR042', 'Newcastle', 'NSW', -32.73, 152.025),
  makeBomRadialDome('IDR282', 'Grafton', 'NSW', -29.622, 152.951),
  makeBomRadialDome('IDR552', 'Wagga Wagga', 'NSW', -35.158, 147.456),
  makeBomRadialDome('IDR692', 'Namoi', 'NSW', -31.024, 150.191),
  // QLD (7 sites, 7 domes)
  makeBomRadialDome('IDR663', 'Brisbane Mt Stapylton', 'QLD', -27.718, 153.24),
  makeBomRadialDome('IDR192', 'Cairns', 'QLD', -16.818, 145.683),
  makeBomRadialDome('IDR732', 'Townsville', 'QLD', -19.42, 146.551),
  makeBomRadialDome('IDR222', 'Mackay', 'QLD', -21.117, 149.217),
  makeBomRadialDome('IDR232', 'Gladstone', 'QLD', -23.855, 151.263),
  makeBomRadialDome('IDR782', 'Weipa', 'QLD', -12.666, 141.925),
  makeBomRadialDome('IDR722', 'Emerald', 'QLD', -23.549, 148.239),
  // WA / NT (8 sites, 8 domes)
  makeBomRadialDome('IDR703', 'Perth Serpentine', 'WA', -32.392, 115.867),
  makeBomRadialDome('IDR172', 'Broome', 'WA', -17.948, 122.235),
  makeBomRadialDome('IDR162', 'Port Hedland', 'WA', -20.372, 118.632),
  makeBomRadialDome('IDR152', 'Dampier', 'WA', -20.654, 116.683),
  makeBomRadialDome('IDR482', 'Kalgoorlie', 'WA', -30.784, 121.455),
  makeBomRadialDome('IDR312', 'Albany', 'WA', -34.942, 117.816),
  makeBomRadialDome('IDR632', 'Darwin Berrimah', 'NT', -12.457, 130.925),
  makeBomRadialDome('IDR252', 'Alice Springs', 'NT', -23.795, 133.889),
]);

export const AU_METAR_STATION_CATALOG = Object.freeze({
  YPED: {
    name: 'RAAF Base Edinburgh',
    lat: -34.7025,
    lon: 138.6208,
    elevM: 20,
  },
  YPAD: { name: 'Adelaide Airport', lat: -34.945, lon: 138.5306, elevM: 6 },
  YPPF: { name: 'Parafield Airport', lat: -34.7933, lon: 138.6331, elevM: 17 },
  YPWR: { name: 'Woomera Airfield', lat: -31.1442, lon: 136.8169, elevM: 167 },
  YMML: {
    name: 'Melbourne Tullamarine',
    lat: -37.6733,
    lon: 144.8433,
    elevM: 132,
  },
  YSSY: {
    name: 'Sydney Kingsford Smith',
    lat: -33.9461,
    lon: 151.1772,
    elevM: 6,
  },
  YBBN: { name: 'Brisbane Airport', lat: -27.3842, lon: 153.1175, elevM: 4 },
  YPPH: { name: 'Perth Airport', lat: -31.9403, lon: 115.9669, elevM: 20 },
  YPDN: {
    name: 'Darwin International',
    lat: -12.4147,
    lon: 130.8767,
    elevM: 31,
  },
  YSCB: { name: 'Canberra Airport', lat: -35.3069, lon: 149.195, elevM: 575 },
  YMHB: { name: 'Hobart Airport', lat: -42.8361, lon: 147.5103, elevM: 4 },
});

/**
 * Curated 100-Station Worldwide Major Aviation Hub + 11 AU Airfield catalog
 * spanning all 6 inhabited continents for global/macro METAR rendering.
 */
export const WORLDWIDE_METAR_CATALOG = Object.freeze({
  ...AU_METAR_STATION_CATALOG,
  // Oceania & Pacific
  YBAS: { name: 'Alice Springs', lat: -23.8067, lon: 133.9022, elevM: 545 },
  YBCS: { name: 'Cairns', lat: -16.8858, lon: 145.7553, elevM: 3 },
  YBTL: { name: 'Townsville', lat: -19.2525, lon: 146.7653, elevM: 5 },
  YBRM: { name: 'Broome', lat: -17.9447, lon: 122.2317, elevM: 17 },
  NZAA: { name: 'Auckland', lat: -37.0082, lon: 174.785, elevM: 7 },
  NZWN: { name: 'Wellington', lat: -41.3272, lon: 174.8053, elevM: 12 },
  NZCH: { name: 'Christchurch', lat: -43.4894, lon: 172.5322, elevM: 37 },
  NFFN: { name: 'Nadi Fiji', lat: -17.7554, lon: 177.4434, elevM: 18 },
  AYPY: { name: 'Port Moresby', lat: -9.4434, lon: 147.22, elevM: 45 },
  PHNL: { name: 'Honolulu', lat: 21.3245, lon: -157.9251, elevM: 4 },
  PGUM: { name: 'Guam', lat: 13.4834, lon: 144.796, elevM: 91 },
  NTAA: { name: 'Tahiti Faaa', lat: -17.5537, lon: -149.6069, elevM: 2 },
  // East & Southeast Asia
  RJTT: { name: 'Tokyo Haneda', lat: 35.5533, lon: 139.7811, elevM: 6 },
  RJAA: { name: 'Tokyo Narita', lat: 35.7647, lon: 140.3864, elevM: 43 },
  RJBB: { name: 'Osaka Kansai', lat: 34.4273, lon: 135.2441, elevM: 8 },
  RJCC: { name: 'Sapporo Chitose', lat: 42.7752, lon: 141.6923, elevM: 25 },
  RKSI: { name: 'Seoul Incheon', lat: 37.4691, lon: 126.4505, elevM: 7 },
  RCTP: { name: 'Taipei Taoyuan', lat: 25.0777, lon: 121.2328, elevM: 32 },
  VHHH: { name: 'Hong Kong', lat: 22.3089, lon: 113.9146, elevM: 9 },
  ZSPD: { name: 'Shanghai Pudong', lat: 31.1434, lon: 121.8052, elevM: 4 },
  ZBAA: { name: 'Beijing Capital', lat: 40.0801, lon: 116.5846, elevM: 35 },
  ZGGG: { name: 'Guangzhou Baiyun', lat: 23.3924, lon: 113.2988, elevM: 15 },
  WSSS: { name: 'Singapore Changi', lat: 1.3502, lon: 103.9944, elevM: 7 },
  WMKK: { name: 'Kuala Lumpur', lat: 2.7456, lon: 101.7099, elevM: 21 },
  VTBS: { name: 'Bangkok Suvarnabhumi', lat: 13.6811, lon: 100.7473, elevM: 2 },
  VVTS: { name: 'Ho Chi Minh City', lat: 10.8188, lon: 106.6519, elevM: 10 },
  RPLL: { name: 'Manila Ninoy Aquino', lat: 14.5086, lon: 121.0196, elevM: 23 },
  WIII: {
    name: 'Jakarta Soekarno-Hatta',
    lat: -6.1256,
    lon: 106.6559,
    elevM: 10,
  },
  WADD: { name: 'Bali Denpasar', lat: -8.7482, lon: 115.1672, elevM: 4 },
  // South & Central Asia
  VIDP: { name: 'Delhi Indira Gandhi', lat: 28.5665, lon: 77.1031, elevM: 237 },
  VABB: { name: 'Mumbai Chhatrapati', lat: 19.0887, lon: 72.8679, elevM: 11 },
  VOBL: { name: 'Bengaluru', lat: 13.1979, lon: 77.7063, elevM: 915 },
  VCBI: { name: 'Colombo', lat: 7.1808, lon: 79.8841, elevM: 9 },
  OPKC: { name: 'Karachi', lat: 24.9065, lon: 67.1608, elevM: 30 },
  UAAA: { name: 'Almaty', lat: 43.3521, lon: 77.0405, elevM: 681 },
  // Middle East & Africa
  OMDB: { name: 'Dubai Intl', lat: 25.2528, lon: 55.3644, elevM: 19 },
  OTHH: { name: 'Doha Hamad', lat: 25.2731, lon: 51.6081, elevM: 4 },
  OERK: { name: 'Riyadh', lat: 24.9576, lon: 46.6988, elevM: 625 },
  OEJN: { name: 'Jeddah', lat: 21.6796, lon: 39.1565, elevM: 15 },
  OOMS: { name: 'Muscat', lat: 23.5933, lon: 58.2844, elevM: 15 },
  LLBG: { name: 'Tel Aviv Ben Gurion', lat: 32.0114, lon: 34.8867, elevM: 41 },
  HECA: { name: 'Cairo', lat: 30.1219, lon: 31.4056, elevM: 116 },
  GMMN: { name: 'Casablanca', lat: 33.3675, lon: -7.5899, elevM: 200 },
  DNMM: { name: 'Lagos', lat: 6.5774, lon: 3.3212, elevM: 41 },
  HAAB: { name: 'Addis Ababa', lat: 8.9779, lon: 38.7993, elevM: 2334 },
  HKJK: {
    name: 'Nairobi Jomo Kenyatta',
    lat: -1.3192,
    lon: 36.9278,
    elevM: 1624,
  },
  FAOR: {
    name: 'Johannesburg OR Tambo',
    lat: -26.1392,
    lon: 28.246,
    elevM: 1694,
  },
  FACT: { name: 'Cape Town', lat: -33.9648, lon: 18.6017, elevM: 46 },
  FIMP: { name: 'Mauritius', lat: -20.4302, lon: 57.6836, elevM: 57 },
  // Europe
  EGLL: { name: 'London Heathrow', lat: 51.4775, lon: -0.4614, elevM: 25 },
  EIDW: { name: 'Dublin', lat: 53.4213, lon: -6.2701, elevM: 74 },
  LFPG: { name: 'Paris CDG', lat: 49.0097, lon: 2.5479, elevM: 119 },
  EHAM: { name: 'Amsterdam Schiphol', lat: 52.3086, lon: 4.7639, elevM: -3 },
  EDDF: { name: 'Frankfurt', lat: 50.0333, lon: 8.5706, elevM: 111 },
  EDDM: { name: 'Munich', lat: 48.3538, lon: 11.7861, elevM: 453 },
  LSZH: { name: 'Zurich', lat: 47.4647, lon: 8.5492, elevM: 432 },
  LEMD: { name: 'Madrid Barajas', lat: 40.4719, lon: -3.5626, elevM: 610 },
  LPPT: { name: 'Lisbon', lat: 38.7813, lon: -9.1359, elevM: 114 },
  LIRF: { name: 'Rome Fiumicino', lat: 41.8003, lon: 12.2389, elevM: 4 },
  LGAV: { name: 'Athens', lat: 37.9364, lon: 23.9445, elevM: 94 },
  LTFM: { name: 'Istanbul', lat: 41.2753, lon: 28.7519, elevM: 99 },
  LOWW: { name: 'Vienna', lat: 48.1103, lon: 16.5697, elevM: 183 },
  EPWA: { name: 'Warsaw', lat: 52.1657, lon: 20.9671, elevM: 110 },
  EKCH: { name: 'Copenhagen', lat: 55.6179, lon: 12.656, elevM: 5 },
  ESSA: { name: 'Stockholm Arlanda', lat: 59.6519, lon: 17.9186, elevM: 42 },
  ENGM: { name: 'Oslo Gardermoen', lat: 60.1939, lon: 11.1004, elevM: 208 },
  EFHK: { name: 'Helsinki', lat: 60.3172, lon: 24.9633, elevM: 55 },
  BIKF: { name: 'Reykjavik Keflavik', lat: 63.985, lon: -22.6056, elevM: 52 },
  UUEE: { name: 'Moscow Sheremetyevo', lat: 55.9726, lon: 37.4146, elevM: 192 },
  // North America
  KJFK: { name: 'New York JFK', lat: 40.6398, lon: -73.7789, elevM: 4 },
  KBOS: { name: 'Boston Logan', lat: 42.3643, lon: -71.0052, elevM: 6 },
  KIAD: { name: 'Washington Dulles', lat: 38.9445, lon: -77.4558, elevM: 95 },
  KATL: { name: 'Atlanta', lat: 33.6367, lon: -84.4281, elevM: 313 },
  KMIA: { name: 'Miami', lat: 25.7932, lon: -80.2906, elevM: 3 },
  KORD: { name: 'Chicago OHare', lat: 41.9786, lon: -87.9048, elevM: 204 },
  KDFW: { name: 'Dallas Fort Worth', lat: 32.8968, lon: -97.038, elevM: 185 },
  KIAH: {
    name: 'Houston Intercontinental',
    lat: 29.9844,
    lon: -95.3414,
    elevM: 30,
  },
  KDEN: { name: 'Denver', lat: 39.8617, lon: -104.6732, elevM: 1655 },
  KPHX: {
    name: 'Phoenix Sky Harbor',
    lat: 33.4343,
    lon: -112.0116,
    elevM: 346,
  },
  KLAX: { name: 'Los Angeles', lat: 33.9425, lon: -118.4081, elevM: 38 },
  KSFO: { name: 'San Francisco', lat: 37.619, lon: -122.3748, elevM: 4 },
  KSEA: { name: 'Seattle Tacoma', lat: 47.449, lon: -122.3093, elevM: 132 },
  PANC: { name: 'Anchorage', lat: 61.1744, lon: -149.9964, elevM: 46 },
  CYYZ: { name: 'Toronto Pearson', lat: 43.6772, lon: -79.6306, elevM: 173 },
  CYVR: { name: 'Vancouver', lat: 49.1939, lon: -123.1844, elevM: 4 },
  CYUL: { name: 'Montreal Trudeau', lat: 45.4706, lon: -73.7408, elevM: 36 },
  CYYC: { name: 'Calgary', lat: 51.1139, lon: -114.0203, elevM: 1084 },
  MMMX: { name: 'Mexico City', lat: 19.4363, lon: -99.0721, elevM: 2230 },
  MMUN: { name: 'Cancun', lat: 21.0365, lon: -86.8771, elevM: 6 },
  MPTO: { name: 'Panama Tocumen', lat: 9.0714, lon: -79.3835, elevM: 41 },
  TJSJ: { name: 'San Juan', lat: 18.4394, lon: -66.0018, elevM: 3 },
  // South America
  SBGR: {
    name: 'Sao Paulo Guarulhos',
    lat: -23.4356,
    lon: -46.4731,
    elevM: 750,
  },
  SBGL: {
    name: 'Rio de Janeiro Galeao',
    lat: -22.8099,
    lon: -43.2506,
    elevM: 9,
  },
  SAEZ: {
    name: 'Buenos Aires Ezeiza',
    lat: -34.8222,
    lon: -58.5358,
    elevM: 20,
  },
  SCEL: {
    name: 'Santiago Arturo Merino',
    lat: -33.393,
    lon: -70.7858,
    elevM: 474,
  },
  SPJC: { name: 'Lima Jorge Chavez', lat: -12.0219, lon: -77.1143, elevM: 34 },
  SKBO: { name: 'Bogota El Dorado', lat: 4.7016, lon: -74.1469, elevM: 2548 },
  SEQM: {
    name: 'Quito Mariscal Sucre',
    lat: -0.1292,
    lon: -78.3575,
    elevM: 2400,
  },
  SABE: {
    name: 'Buenos Aires Aeroparque',
    lat: -34.5592,
    lon: -58.4156,
    elevM: 6,
  },
  SAWH: { name: 'Ushuaia', lat: -54.8433, lon: -68.2958, elevM: 31 },
  SCCI: { name: 'Punta Arenas', lat: -53.0026, lon: -70.8546, elevM: 42 },
  SUMU: { name: 'Montevideo', lat: -34.8384, lon: -56.0308, elevM: 32 },
  SBRF: { name: 'Recife', lat: -8.1268, lon: -34.923, elevM: 10 },
});

export const WORLDWIDE_METAR_IDS = Object.freeze(
  Object.keys(WORLDWIDE_METAR_CATALOG),
);

/* -------------------------------------------------------------------------- */
/*  Spec-Valid Pure-Node Transparent PNG Generator (1x1 & 512x512)            */
/* -------------------------------------------------------------------------- */

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32Bytes(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(typeStr, dataBuf) {
  const typeBuf = Buffer.from(typeStr, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(dataBuf.length, 0);
  const crcInput = Buffer.concat([typeBuf, dataBuf]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32Bytes(crcInput), 0);
  return Buffer.concat([lenBuf, crcInput, crcBuf]);
}

export function buildTransparentPng(width, height) {
  const w = Math.max(1, Math.min(2048, Math.floor(Number(width) || 1)));
  const h = Math.max(1, Math.min(2048, Math.floor(Number(height) || 1)));
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace
  const rawScanlines = Buffer.alloc(h * (1 + w * 4));
  const compressed = deflateSync(rawScanlines, { level: 9 });
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

export const TRANSPARENT_1X1_PNG = buildTransparentPng(1, 1);
export const TRANSPARENT_512X512_PNG = buildTransparentPng(512, 512);

/* -------------------------------------------------------------------------- */
/*  Pure-Node PNG Overzoom Decoder / Cropper / Encoder (Zero Native Deps)     */
/* -------------------------------------------------------------------------- */

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/**
 * Decode an 8-bit non-interlaced PNG buffer (color types 0, 2, 3, 4, 6) into
 * raw RGBA pixels `{ width, height, rgba }`, or `null` if unsupported.
 */
export function decodePngToRgba(pngBuf) {
  if (!Buffer.isBuffer(pngBuf) || pngBuf.byteLength < 33) return null;
  if (
    pngBuf[0] !== 0x89 ||
    pngBuf[1] !== 0x50 ||
    pngBuf[2] !== 0x4e ||
    pngBuf[3] !== 0x47
  ) {
    return null;
  }
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  let plte = null;
  let trns = null;
  const idatParts = [];
  let offset = 8;
  while (offset + 12 <= pngBuf.byteLength) {
    const len = pngBuf.readUInt32BE(offset);
    const type = pngBuf.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + len;
    if (dataEnd + 4 > pngBuf.byteLength) break;
    if (type === 'IHDR' && len >= 13) {
      width = pngBuf.readUInt32BE(dataStart);
      height = pngBuf.readUInt32BE(dataStart + 4);
      bitDepth = pngBuf[dataStart + 8];
      colorType = pngBuf[dataStart + 9];
      interlace = pngBuf[dataStart + 12];
    } else if (type === 'PLTE') {
      plte = pngBuf.subarray(dataStart, dataEnd);
    } else if (type === 'tRNS') {
      trns = pngBuf.subarray(dataStart, dataEnd);
    } else if (type === 'IDAT') {
      idatParts.push(pngBuf.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      break;
    }
    offset = dataEnd + 4;
  }
  if (
    width < 1 ||
    height < 1 ||
    width > 2048 ||
    height > 2048 ||
    bitDepth !== 8 ||
    interlace !== 0 ||
    idatParts.length === 0
  ) {
    return null;
  }
  const bppByType = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
  const bpp = bppByType[colorType];
  if (!bpp) return null;

  let inflated;
  try {
    inflated = inflateSync(Buffer.concat(idatParts));
  } catch {
    return null;
  }
  const stride = width * bpp;
  if (inflated.byteLength < height * (1 + stride)) return null;

  const recon = new Uint8Array(height * stride);
  for (let y = 0; y < height; y += 1) {
    const srcRow = y * (1 + stride);
    const dstRow = y * stride;
    const filter = inflated[srcRow];
    for (let x = 0; x < stride; x += 1) {
      const raw = inflated[srcRow + 1 + x];
      const a = x >= bpp ? recon[dstRow + x - bpp] : 0;
      const b = y > 0 ? recon[dstRow - stride + x] : 0;
      const c = x >= bpp && y > 0 ? recon[dstRow - stride + x - bpp] : 0;
      let val = raw;
      if (filter === 1) val = (raw + a) & 255;
      else if (filter === 2) val = (raw + b) & 255;
      else if (filter === 3) val = (raw + ((a + b) >> 1)) & 255;
      else if (filter === 4) val = (raw + paethPredictor(a, b, c)) & 255;
      recon[dstRow + x] = val;
    }
  }

  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const srcRow = y * stride;
    const dstRow = y * width * 4;
    for (let x = 0; x < width; x += 1) {
      const di = dstRow + x * 4;
      const si = srcRow + x * bpp;
      if (colorType === 6) {
        rgba[di] = recon[si];
        rgba[di + 1] = recon[si + 1];
        rgba[di + 2] = recon[si + 2];
        rgba[di + 3] = recon[si + 3];
      } else if (colorType === 2) {
        rgba[di] = recon[si];
        rgba[di + 1] = recon[si + 1];
        rgba[di + 2] = recon[si + 2];
        rgba[di + 3] = 255;
      } else if (colorType === 4) {
        const g = recon[si];
        rgba[di] = g;
        rgba[di + 1] = g;
        rgba[di + 2] = g;
        rgba[di + 3] = recon[si + 1];
      } else if (colorType === 0) {
        const g = recon[si];
        rgba[di] = g;
        rgba[di + 1] = g;
        rgba[di + 2] = g;
        rgba[di + 3] = 255;
      } else if (colorType === 3 && plte) {
        const idx = recon[si];
        const pi = idx * 3;
        rgba[di] = pi + 2 < plte.byteLength ? plte[pi] : 0;
        rgba[di + 1] = pi + 2 < plte.byteLength ? plte[pi + 1] : 0;
        rgba[di + 2] = pi + 2 < plte.byteLength ? plte[pi + 2] : 0;
        rgba[di + 3] = trns && idx < trns.byteLength ? trns[idx] : 255;
      }
    }
  }
  return { width, height, rgba };
}

/**
 * Encode raw RGBA pixel buffer into a valid 8-bit RGBA PNG `Buffer`.
 */
export function encodeRgbaToPng(width, height, rgba) {
  const w = Math.max(1, Math.min(2048, Math.floor(width)));
  const h = Math.max(1, Math.min(2048, Math.floor(height)));
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const rowBytes = w * 4;
  const raw = Buffer.alloc(h * (1 + rowBytes));
  for (let y = 0; y < h; y += 1) {
    const dst = y * (1 + rowBytes);
    raw[dst] = 0;
    const src = y * rowBytes;
    raw.set(rgba.subarray(src, src + rowBytes), dst + 1);
  }
  const compressed = deflateSync(raw, { level: 4 });
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Crop & bilinearly upscale a sub-quadrant `(subX, subY)` of a parent PNG tile
 * (`shift = z - parentZ >= 1`) so overzoom tile requests never return blank `1×1`.
 */
export function cropAndUpscalePngTile(
  parentPng,
  shift,
  subX,
  subY,
  outSize = 256,
) {
  const decoded = decodePngToRgba(parentPng);
  if (!decoded || decoded.width <= 1 || decoded.height <= 1) return null;
  const div = 1 << Math.max(1, Math.min(6, Math.floor(shift)));
  const sx = Math.max(0, Math.min(div - 1, Math.floor(subX)));
  const sy = Math.max(0, Math.min(div - 1, Math.floor(subY)));
  const { width: pw, height: ph, rgba: src } = decoded;
  const cropX0 = (sx * pw) / div;
  const cropY0 = (sy * ph) / div;
  const cropW = pw / div;
  const cropH = ph / div;
  const size = Math.max(16, Math.min(512, Math.floor(outSize) || 256));
  const out = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y += 1) {
    const fy = cropY0 + ((y + 0.5) / size) * cropH - 0.5;
    const y0 = Math.max(0, Math.min(ph - 1, Math.floor(fy)));
    const y1 = Math.max(0, Math.min(ph - 1, y0 + 1));
    const wy = Math.max(0, Math.min(1, fy - y0));
    const row0 = y0 * pw * 4;
    const row1 = y1 * pw * 4;
    const outRow = y * size * 4;
    for (let x = 0; x < size; x += 1) {
      const fx = cropX0 + ((x + 0.5) / size) * cropW - 0.5;
      const x0 = Math.max(0, Math.min(pw - 1, Math.floor(fx)));
      const x1 = Math.max(0, Math.min(pw - 1, x0 + 1));
      const wx = Math.max(0, Math.min(1, fx - x0));
      const i00 = row0 + x0 * 4;
      const i10 = row0 + x1 * 4;
      const i01 = row1 + x0 * 4;
      const i11 = row1 + x1 * 4;
      const w00 = (1 - wx) * (1 - wy);
      const w10 = wx * (1 - wy);
      const w01 = (1 - wx) * wy;
      const w11 = wx * wy;
      const oi = outRow + x * 4;
      out[oi] = Math.round(
        src[i00] * w00 + src[i10] * w10 + src[i01] * w01 + src[i11] * w11,
      );
      out[oi + 1] = Math.round(
        src[i00 + 1] * w00 +
          src[i10 + 1] * w10 +
          src[i01 + 1] * w01 +
          src[i11 + 1] * w11,
      );
      out[oi + 2] = Math.round(
        src[i00 + 2] * w00 +
          src[i10 + 2] * w10 +
          src[i01 + 2] * w01 +
          src[i11 + 2] * w11,
      );
      out[oi + 3] = Math.round(
        src[i00 + 3] * w00 +
          src[i10 + 3] * w10 +
          src[i01 + 3] * w01 +
          src[i11 + 3] * w11,
      );
    }
  }
  return encodeRgbaToPng(size, size, out);
}

/* -------------------------------------------------------------------------- */
/*  Coordinate & Slippy Tile Math Helpers                                     */
/* -------------------------------------------------------------------------- */

/**
 * Convert slippy `(z, x, y)` tile coordinates into Web Mercator `EPSG:3857`
 * meter bounding box `minX,minY,maxX,maxY`.
 */
export function slippyTileToMercatorBbox(z, x, y) {
  const zoom = Math.max(0, Math.min(20, Math.floor(Number(z) || 0)));
  const tx = Math.floor(Number(x) || 0);
  const ty = Math.floor(Number(y) || 0);
  const span = (2 * WEB_MERCATOR_HALF_WORLD_M) / 2 ** zoom;
  const minX = -WEB_MERCATOR_HALF_WORLD_M + tx * span;
  const maxX = minX + span;
  const maxY = WEB_MERCATOR_HALF_WORLD_M - ty * span;
  const minY = maxY - span;
  return {
    minX,
    minY,
    maxX,
    maxY,
    bboxParam: `${minX.toFixed(3)},${minY.toFixed(3)},${maxX.toFixed(3)},${maxY.toFixed(3)}`,
  };
}

export function slippyTileCenterLonLat(z, x, y) {
  const n = 2 ** Math.max(0, Math.min(20, Math.floor(Number(z) || 0)));
  const lon = ((x + 0.5) / n) * 360 - 180;
  const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / n)));
  const lat = (latRad * 180) / Math.PI;
  return { lon, lat };
}

/**
 * Build OGC WMS `1.3.0` `EPSG:3857` GetMap URL for NOAA `nowCOAST` GeoServer
 * (OGC WMS endpoint only; never legacy ArcGIS REST), clamping `EPSG:3857` `x`
 * strictly inside `[-20012500, +20012500]` so GeoServer never wraps across `±180°`.
 */
export function buildNowCoastWmsUrl(baseOwsUrl, layers, styles, z, x, y) {
  const raw = slippyTileToMercatorBbox(z, x, y);
  let minX = Math.max(
    -NOWCOAST_X_INSET_MAX_M,
    Math.min(NOWCOAST_X_INSET_MAX_M, raw.minX),
  );
  let maxX = Math.max(
    -NOWCOAST_X_INSET_MAX_M,
    Math.min(NOWCOAST_X_INSET_MAX_M, raw.maxX),
  );
  if (maxX <= minX) {
    if (minX >= NOWCOAST_X_INSET_MAX_M) {
      minX = NOWCOAST_X_INSET_MAX_M - 1000;
      maxX = NOWCOAST_X_INSET_MAX_M;
    } else {
      minX = -NOWCOAST_X_INSET_MAX_M;
      maxX = -NOWCOAST_X_INSET_MAX_M + 1000;
    }
  }
  const bboxParam = `${minX.toFixed(3)},${raw.minY.toFixed(3)},${maxX.toFixed(3)},${raw.maxY.toFixed(3)}`;
  const params = new URLSearchParams({
    SERVICE: 'WMS',
    VERSION: '1.3.0',
    REQUEST: 'GetMap',
    LAYERS: layers,
    STYLES: styles || '',
    CRS: 'EPSG:3857',
    BBOX: bboxParam,
    WIDTH: '256',
    HEIGHT: '256',
    FORMAT: 'image/png',
    TRANSPARENT: 'true',
  });
  return `${baseOwsUrl}?${params.toString()}`;
}

/**
 * Compute exact WGS84 bounding rectangle for a centered single-site radial
 * radar dome using latitude cosine scaling:
 *   `dLat = rangeKm / 111.132`
 *   `dLon = rangeKm / (111.320 * Math.cos(centerLat * Math.PI / 180))`
 */
export function computeRadialRadarBounds(centerLat, centerLon, rangeKm) {
  const lat = Number(centerLat);
  const lon = Number(centerLon);
  const rKm = Math.max(10, Number(rangeKm) || 128);
  const dLat = rKm / 111.132;
  const cosLat = Math.max(0.15, Math.cos((lat * Math.PI) / 180));
  const dLon = rKm / (111.32 * cosLat);
  return {
    dLat: Math.round(dLat * 1e6) / 1e6,
    dLon: Math.round(dLon * 1e6) / 1e6,
    south: Math.round((lat - dLat) * 1e6) / 1e6,
    north: Math.round((lat + dLat) * 1e6) / 1e6,
    west: Math.round((lon - dLon) * 1e6) / 1e6,
    east: Math.round((lon + dLon) * 1e6) / 1e6,
  };
}

/**
 * Extract pure `.T.<YYYYMMDDHHMM>.png` radial frame timestamps from a BoM
 * `IDRxxx.loop.shtml` page HTML string (matches `theImageNames[...]` & `<img>`).
 */
export function extractBomLoopTimestamps(html, radarId) {
  const id = String(radarId || '').toUpperCase();
  if (!/^IDR\d{3}$/.test(id)) return [];
  const re = new RegExp(`${id}\\.T\\.(\\d{12})\\.png`, 'g');
  const seen = new Set();
  const list = [];
  let match;
  while ((match = re.exec(String(html || ''))) !== null) {
    const ts = match[1];
    if (!seen.has(ts)) {
      seen.add(ts);
      list.push(ts);
    }
  }
  return list.sort();
}

/**
 * Generate candidate rounded 5-minute and 6-minute UTC timestamps over the past
 * 18 minutes (newest first) for BoM `.T.<YYYYMMDDHHMM>.png` fallback probing.
 */
export function buildRecentBomUtcTimestamps(nowMs = Date.now()) {
  const seen = new Set();
  const out = [];
  const fmt = (ms) => {
    const d = new Date(ms);
    const yyyy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const mi = String(d.getUTCMinutes()).padStart(2, '0');
    return `${yyyy}${mm}${dd}${hh}${mi}`;
  };
  for (let deltaMin = 0; deltaMin <= 18; deltaMin += 1) {
    const candidateMs = nowMs - deltaMin * 60_000;
    const min = new Date(candidateMs).getUTCMinutes();
    if (min % 5 === 0 || min % 6 === 0) {
      const ts = fmt(candidateMs);
      if (!seen.has(ts)) {
        seen.add(ts);
        out.push(ts);
      }
    }
  }
  return out;
}

/**
 * Construct watermark-free `LibreWXR` (CC-BY-4.0) `512px` tile URL:
 *  - Radar / Nowcast (`kind = 'radar'`):
 *      `${host}${framePath}/512/${z}/${x}/${y}/6/1_1.png${arrows ? '?arrows=light' : ''}` (`z <= 12`)
 *  - Satellite IR (`kind = 'satellite'`):
 *      `${host}${framePath}/512/${z}/${x}/${y}/0/0_0.png` (`z <= 7`)
 */
export function buildLibreWxrTileUrl(
  host,
  framePath,
  z,
  x,
  y,
  { kind = 'radar', arrows = false, size = 512 } = {},
) {
  if (
    !framePath ||
    typeof framePath !== 'string' ||
    !framePath.startsWith('/')
  ) {
    return null;
  }
  const isSat = kind === 'satellite';
  const zoom = Math.floor(Number(z));
  const maxZ = isSat ? 7 : 12;
  if (!Number.isFinite(zoom) || zoom < 0 || zoom > maxZ) return null;
  const cleanHost = String(host || LIBREWXR_HOST).replace(/\/+$/, '');
  const tileSize = size === 256 ? 256 : 512;
  if (isSat) {
    return `${cleanHost}${framePath}/${tileSize}/${zoom}/${x}/${y}/0/0_0.png`;
  }
  return `${cleanHost}${framePath}/${tileSize}/${zoom}/${x}/${y}/6/1_1.png${arrows ? '?arrows=light' : ''}`;
}

/**
 * Build worldwide satellite cloud & precipitation layer configs with same-origin
 * `/api/oliv/weather/tiles/...` proxy templates and `VIIRS_NOAA21` (zero retired
 * Suomi-NPP references; uses `OffscreenCanvas` Worker chroma/thermal cloud alpha
 * shading instead of binary `colorToAlphaThreshold`).
 */
export function buildGibsCloudLayerConfigs(nowMs = Date.now()) {
  const completedUtcDate = new Date(nowMs - 28 * 3_600_000)
    .toISOString()
    .slice(0, 10);
  return {
    generatedAtUtc: new Date(nowMs).toISOString(),
    completedUtcDate,
    attribution: WEATHER_ATTRIBUTION,
    globalIr: {
      id: 'global_longwave_imagery_mosaic',
      label:
        'Worldwide 360° IR Cloud Mosaic (NOAA nowCOAST + LibreWXR + GIBS Himawari/GOES)',
      timeToken: 'default',
      maximumLevel: WEATHER_LAYER_MAX_ZOOM['global-ir'],
      alpha: 0.78,
      cloudAlphaShade: true,
      isGeostationary: true,
      colorToAlpha: false,
      proxyUrlTemplate: '/api/oliv/weather/tiles/global-ir/{z}/{x}/{y}',
      urlTemplate: '/api/oliv/weather/tiles/global-ir/{z}/{x}/{y}',
    },
    himawariIr: {
      id: 'Himawari_AHI_Band13_Clean_Infrared',
      label:
        'Worldwide IR Cloud Mosaic (NOAA nowCOAST + LibreWXR + Himawari-9 / GOES Band 13)',
      timeToken: 'default',
      tileMatrixSet: 'GoogleMapsCompatible_Level6',
      maximumLevel: 6,
      alpha: 0.78,
      cloudAlphaShade: true,
      isGeostationary: true,
      colorToAlpha: false,
      proxyUrlTemplate: '/api/oliv/weather/tiles/global-ir/{z}/{x}/{y}',
      urlTemplate:
        'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/Himawari_AHI_Band13_Clean_Infrared/default/default/GoogleMapsCompatible_Level6/{z}/{y}/{x}.png',
    },
    viirsTrueColor: {
      id: 'VIIRS_NOAA21_CorrectedReflectance_TrueColor',
      label: `VIIRS NOAA-21 TrueColor Completed Pass (${completedUtcDate})`,
      timeToken: completedUtcDate,
      tileMatrixSet: 'GoogleMapsCompatible_Level9',
      maximumLevel: WEATHER_LAYER_MAX_ZOOM['viirs-truecolor'],
      upstreamMaximumLevel: 9,
      alpha: 0.72,
      cloudAlphaShade: true,
      isGeostationary: false,
      colorToAlpha: false,
      proxyUrlTemplate: '/api/oliv/weather/tiles/viirs-truecolor/{z}/{x}/{y}',
      urlTemplate: `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_NOAA21_CorrectedReflectance_TrueColor/default/${completedUtcDate}/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg`,
      fallbackLayerId: 'VIIRS_NOAA20_CorrectedReflectance_TrueColor',
    },
    imergPrecip: {
      id: 'IMERG_Precipitation_Rate',
      label: 'NASA GIBS IMERG Global 30-Min Rain/Snow Rate (60°N–60°S)',
      timeToken: 'default',
      tileMatrixSet: 'GoogleMapsCompatible_Level6',
      maximumLevel: WEATHER_LAYER_MAX_ZOOM['imerg-precip'],
      alpha: 0.68,
      cloudAlphaShade: false,
      colorToAlpha: false,
      proxyUrlTemplate: '/api/oliv/weather/tiles/imerg-precip/{z}/{x}/{y}',
      urlTemplate:
        'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/IMERG_Precipitation_Rate/default/default/GoogleMapsCompatible_Level6/{z}/{y}/{x}.png',
    },
  };
}

/**
 * Safely parse an `aviationweather.gov` JSON HTTP response, explicitly guarding
 * `HTTP 204 No Content` and empty bodies as `[]` BEFORE `JSON.parse`.
 */
export async function parseMetarResponseSafe(resp) {
  if (!resp || resp.status === 204) return [];
  if (!resp.ok) {
    void resp.body?.cancel?.().catch?.(() => {});
    return [];
  }
  const text = (await resp.text()).trim();
  if (!text) return [];
  try {
    const parsed = JSON.parse(text);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/**
 * Split a geographic bounding box across the antimeridian (`minLon > maxLon`)
 * into one or two standard `[minLat, minLon, maxLat, maxLon]` boxes.
 */
export function parseAndSplitBbox(bboxParam) {
  if (!bboxParam) return null;
  const parts = String(bboxParam)
    .split(',')
    .map((v) => Number(v.trim()));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
    return null;
  }
  let [minLat, minLon, maxLat, maxLon] = parts;
  minLat = Math.max(-85, Math.min(85, minLat));
  maxLat = Math.max(-85, Math.min(85, maxLat));
  if (minLat > maxLat) {
    [minLat, maxLat] = [maxLat, minLat];
  }
  minLon = Math.max(-180, Math.min(180, minLon));
  maxLon = Math.max(-180, Math.min(180, maxLon));

  const crossesAntimeridian = minLon > maxLon;
  const latSpan = Math.abs(maxLat - minLat);
  const lonSpan = crossesAntimeridian
    ? 180 - minLon + (maxLon + 180)
    : Math.abs(maxLon - minLon);
  const boxes = crossesAntimeridian
    ? [
        { minLat, minLon, maxLat, maxLon: 180 },
        { minLat, minLon: -180, maxLat, maxLon },
      ]
    : [{ minLat, minLon, maxLat, maxLon }];
  const centerLat = (minLat + maxLat) / 2;
  const centerLon = crossesAntimeridian
    ? ((((minLon + lonSpan / 2 + 180) % 360) + 360) % 360) - 180
    : (minLon + maxLon) / 2;

  return {
    minLat,
    minLon,
    maxLat,
    maxLon,
    latSpan,
    lonSpan,
    centerLat,
    centerLon,
    crossesAntimeridian,
    boxes,
  };
}

/**
 * Normalize raw NOAA AviationWeather METAR / Open-Meteo rows:
 *  - Converts US inches-of-mercury altimeter (`0 < altim < 80`) via
 *    `Number((altim * 33.86389).toFixed(1))` so US hubs report true `hPa`
 *    (`~1013.2 hPa`, never `29.9 hPa`), falling back to `slp`.
 *  - Preserves `wdir === "VRB"` or `wdir == null` cleanly (`VRB/6kt`, never `NaN°`).
 */
export function normalizeMetarStationRows(
  rawRows = [],
  provenance = 'LIVE_REMOTE_200',
) {
  const out = [];
  const seen = new Set();
  for (let i = 0; i < rawRows.length; i += 1) {
    const r = rawRows[i];
    if (!r || typeof r !== 'object') continue;
    const icaoId = String(r.icaoId || r.station_id || r.id || '')
      .trim()
      .toUpperCase();
    const meta = WORLDWIDE_METAR_CATALOG[icaoId];
    const lat = Number(r.lat ?? meta?.lat);
    const lon = Number(r.lon ?? meta?.lon);
    if (
      !icaoId ||
      seen.has(icaoId) ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lon)
    ) {
      continue;
    }
    seen.add(icaoId);

    const rawAltim =
      r.altim !== null && r.altim !== undefined && r.altim !== ''
        ? Number(r.altim)
        : r.qnhHpa !== null && r.qnhHpa !== undefined && r.qnhHpa !== ''
          ? Number(r.qnhHpa)
          : r.pressureHpa !== null &&
              r.pressureHpa !== undefined &&
              r.pressureHpa !== ''
            ? Number(r.pressureHpa)
            : NaN;
    const rawSlp =
      r.slp !== null && r.slp !== undefined && r.slp !== ''
        ? Number(r.slp)
        : NaN;

    let qnhHpa = null;
    if (Number.isFinite(rawAltim) && rawAltim > 0 && rawAltim < 80) {
      qnhHpa = Number((rawAltim * 33.86389).toFixed(1));
    } else if (
      Number.isFinite(rawAltim) &&
      rawAltim >= 800 &&
      rawAltim <= 1100
    ) {
      qnhHpa = Number(rawAltim.toFixed(1));
    } else if (Number.isFinite(rawSlp) && rawSlp >= 800 && rawSlp <= 1100) {
      qnhHpa = Number(rawSlp.toFixed(1));
    }

    const tempC =
      r.temp !== null && r.temp !== undefined && r.temp !== ''
        ? Number.isFinite(Number(r.temp))
          ? Number(r.temp)
          : null
        : Number.isFinite(Number(r.tempC))
          ? Number(r.tempC)
          : null;
    const dewpC =
      r.dewp !== null && r.dewp !== undefined && r.dewp !== ''
        ? Number.isFinite(Number(r.dewp))
          ? Number(r.dewp)
          : null
        : Number.isFinite(Number(r.dewpC))
          ? Number(r.dewpC)
          : null;

    const wdirRawStr =
      r.wdir === null || r.wdir === undefined
        ? ''
        : String(r.wdir).trim().toUpperCase();
    const isVariableWind = wdirRawStr === 'VRB';
    const wdirNum =
      !isVariableWind && wdirRawStr !== '' ? Number(wdirRawStr) : NaN;
    const wdirDeg = Number.isFinite(wdirNum) ? Math.round(wdirNum) : null;
    const wdirRaw = isVariableWind ? 'VRB' : wdirDeg;

    const wspdKt =
      r.wspd !== null && r.wspd !== undefined && r.wspd !== ''
        ? Number.isFinite(Number(r.wspd))
          ? Number(r.wspd)
          : null
        : Number.isFinite(Number(r.wspdKt))
          ? Number(r.wspdKt)
          : null;
    const wgstKt =
      r.wgst !== null && r.wgst !== undefined && r.wgst !== ''
        ? Number.isFinite(Number(r.wgst))
          ? Number(r.wgst)
          : null
        : Number.isFinite(Number(r.wgstKt))
          ? Number(r.wgstKt)
          : null;

    const windLabel =
      wspdKt === null
        ? null
        : isVariableWind
          ? `VRB/${Math.round(wspdKt)}kt`
          : wdirDeg !== null
            ? `${String(wdirDeg).padStart(3, '0')}/${Math.round(wspdKt)}kt`
            : `${Math.round(wspdKt)}kt`;

    out.push({
      icaoId,
      name: meta?.name || String(r.name || icaoId),
      lat: Math.round(lat * 1e4) / 1e4,
      lon: Math.round(lon * 1e4) / 1e4,
      elevM: Number.isFinite(Number(r.elev))
        ? Number(r.elev)
        : (meta?.elevM ?? 0),
      tempC,
      dewpC,
      wdirDeg,
      wdirRaw,
      isVariableWind,
      wspdKt,
      wgstKt,
      windLabel,
      qnhHpa,
      fltCat: String(r.fltCat || r.fltcat || 'VFR').toUpperCase(),
      rawOb: String(r.rawOb || '').trim(),
      reportTime: r.reportTime || r.obsTime || null,
      provenance: r.provenance || provenance,
    });
  }
  return out;
}

/**
 * Normalize worldwide `ISIGMET` and `AIRSIGMET` polygons, validating `>= 3`
 * finite `{ lat, lon }` ring vertices.
 */
export function normalizeWeatherHazards(rawList = [], sourceKind = 'ISIGMET') {
  const out = [];
  const seen = new Set();
  for (let i = 0; i < rawList.length; i += 1) {
    const item = rawList[i];
    if (!item || typeof item !== 'object') continue;
    const coordsRaw = Array.isArray(item.coords) ? item.coords : [];
    const ring = [];
    for (let j = 0; j < coordsRaw.length; j += 1) {
      const pt = coordsRaw[j];
      const lat = Number(pt?.lat ?? pt?.[1]);
      const lon = Number(pt?.lon ?? pt?.[0]);
      if (
        Number.isFinite(lat) &&
        Number.isFinite(lon) &&
        lat >= -90 &&
        lat <= 90 &&
        lon >= -180 &&
        lon <= 180
      ) {
        ring.push({
          lat: Math.round(lat * 1e4) / 1e4,
          lon: Math.round(lon * 1e4) / 1e4,
        });
      }
    }
    if (ring.length < 3) continue;

    const rawHazard = String(
      item.hazard || item.phenomenon || item.airSigmetType || 'CONVECTIVE',
    )
      .trim()
      .toUpperCase();
    const hazardType =
      rawHazard.includes('TC') || rawHazard.includes('CYCLONE')
        ? 'TC'
        : rawHazard.includes('VA') || rawHazard.includes('ASH')
          ? 'VA'
          : rawHazard.includes('TS') || rawHazard.includes('CONV')
            ? 'TS'
            : rawHazard.includes('TURB')
              ? 'TURB'
              : rawHazard.includes('ICE') || rawHazard.includes('ICG')
                ? 'ICE'
                : rawHazard || 'CONVECTIVE';

    const colorMap = {
      TS: '#f59e0b',
      TC: '#ef4444',
      VA: '#a855f7',
      TURB: '#fb923c',
      ICE: '#38bdf8',
    };
    const id = String(
      item.isigmetId ||
        item.airSigmetId ||
        `${sourceKind}-${item.icaoId || item.firId || 'GLB'}-${item.seriesId || i}`,
    );
    if (seen.has(id)) continue;
    seen.add(id);

    let sumLat = 0;
    let sumLon = 0;
    for (let j = 0; j < ring.length; j += 1) {
      sumLat += ring[j].lat;
      sumLon += ring[j].lon;
    }
    const centerLat = Math.round((sumLat / ring.length) * 1e4) / 1e4;
    const centerLon = Math.round((sumLon / ring.length) * 1e4) / 1e4;
    let maxRadiusKm = 60;
    for (let j = 0; j < ring.length; j += 1) {
      const d = haversineKm(centerLat, centerLon, ring[j].lat, ring[j].lon);
      if (d > maxRadiusKm) maxRadiusKm = d;
    }

    const firLabel = String(
      item.firName || item.firId || item.icaoId || '',
    ).trim();
    const label = firLabel
      ? `${hazardType} · ${firLabel}`
      : `${hazardType} ${sourceKind}`;
    const baseFt = Number(item.base ?? item.altitudeLow1 ?? 0);
    const topFt = Number(item.top ?? item.altitudeHi1 ?? 35_000);

    out.push({
      id,
      source: sourceKind,
      hazard: hazardType,
      qualifier: String(item.qualifier || '').trim() || null,
      firId: String(item.firId || item.icaoId || '').trim() || null,
      firName: firLabel || null,
      label,
      color: colorMap[hazardType] || '#f59e0b',
      minAltM:
        Number.isFinite(baseFt) && baseFt > 0 ? Math.round(baseFt * 0.3048) : 0,
      maxAltM:
        Number.isFinite(topFt) && topFt > 0
          ? Math.max(2500, Math.round(topFt * 0.3048))
          : 10_000,
      validFrom: item.validTimeFrom || null,
      validTo: item.validTimeTo || null,
      centerLat,
      centerLon,
      radiusKm: Math.round(maxRadiusKm * 10) / 10,
      ring,
      rawText: String(item.rawSigmet || item.rawAirSigmet || '').slice(0, 280),
    });
  }
  return out;
}

/**
 * Safely parse any JSON response (`204`/`503`/empty-body safe -> `null`).
 */
async function parseJsonResponseSafe(resp) {
  if (!resp || resp.status === 204 || !resp.ok) {
    void resp?.body?.cancel?.().catch?.(() => {});
    return null;
  }
  try {
    const text = (await resp.text()).trim();
    if (!text) return null;
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function extractGeoJsonOuterRing(geom) {
  if (!geom || typeof geom !== 'object') return [];
  let rawRing = null;
  if (geom.type === 'Polygon' && Array.isArray(geom.coordinates?.[0])) {
    rawRing = geom.coordinates[0];
  } else if (
    geom.type === 'MultiPolygon' &&
    Array.isArray(geom.coordinates?.[0]?.[0])
  ) {
    rawRing = geom.coordinates[0][0];
  }
  if (!Array.isArray(rawRing)) return [];
  const ring = [];
  for (let i = 0; i < rawRing.length; i += 1) {
    const pt = rawRing[i];
    const lon = Number(pt?.[0]);
    const lat = Number(pt?.[1]);
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lon) &&
      lat >= -90 &&
      lat <= 90 &&
      lon >= -180 &&
      lon <= 180
    ) {
      ring.push({
        lat: Math.round(lat * 1e4) / 1e4,
        lon: Math.round(lon * 1e4) / 1e4,
      });
    }
  }
  return ring;
}

/**
 * Normalize `LibreWXR` `/v2/alerts` WMO CAP severe weather alert polygons
 * (supports GeoJSON FeatureCollection, `{ alerts: [...] }`, or plain arrays).
 */
export function normalizeWmoCapAlerts(rawPayload) {
  const features = Array.isArray(rawPayload?.features)
    ? rawPayload.features
    : Array.isArray(rawPayload?.alerts)
      ? rawPayload.alerts
      : Array.isArray(rawPayload)
        ? rawPayload
        : [];
  const out = [];
  const seen = new Set();
  for (let i = 0; i < features.length && out.length < 80; i += 1) {
    const item = features[i];
    if (!item || typeof item !== 'object') continue;
    const props = item.properties || item;
    let ring = extractGeoJsonOuterRing(item.geometry || props.geometry);
    if (ring.length < 3 && Array.isArray(props.coords)) {
      ring = props.coords
        .map((pt) => ({
          lat: Number(pt?.lat ?? pt?.[1]),
          lon: Number(pt?.lon ?? pt?.[0]),
        }))
        .filter(
          (p) =>
            Number.isFinite(p.lat) &&
            Number.isFinite(p.lon) &&
            p.lat >= -90 &&
            p.lat <= 90 &&
            p.lon >= -180 &&
            p.lon <= 180,
        );
    }
    if (ring.length < 3) continue;

    const id = String(
      item.id || props.id || props.identifier || `WMO-CAP-${i}`,
    );
    if (seen.has(id)) continue;
    seen.add(id);

    const severity = String(props.severity || 'Moderate').trim();
    const eventName = String(
      props.event || props.headline || props.category || 'Severe Weather Alert',
    ).trim();
    const sevUp = severity.toUpperCase();
    const color =
      sevUp === 'EXTREME'
        ? '#ef4444'
        : sevUp === 'SEVERE'
          ? '#f97316'
          : '#f59e0b';

    let sumLat = 0;
    let sumLon = 0;
    for (let j = 0; j < ring.length; j += 1) {
      sumLat += ring[j].lat;
      sumLon += ring[j].lon;
    }
    const centerLat = Math.round((sumLat / ring.length) * 1e4) / 1e4;
    const centerLon = Math.round((sumLon / ring.length) * 1e4) / 1e4;
    let maxRadiusKm = 40;
    for (let j = 0; j < ring.length; j += 1) {
      const d = haversineKm(centerLat, centerLon, ring[j].lat, ring[j].lon);
      if (d > maxRadiusKm) maxRadiusKm = d;
    }

    out.push({
      id,
      source: 'WMO_CAP',
      hazard: sevUp === 'EXTREME' || sevUp === 'SEVERE' ? 'SEVERE' : 'ALERT',
      severity,
      event: eventName,
      qualifier: String(props.urgency || '').trim() || null,
      firId:
        String(props.senderName || props.areaDesc || '').slice(0, 48) || null,
      firName:
        String(props.areaDesc || props.senderName || '').slice(0, 64) || null,
      label: `${eventName}`.slice(0, 64),
      color,
      minAltM: 0,
      maxAltM: 9_500,
      validFrom: props.onset || props.effective || null,
      validTo: props.expires || null,
      centerLat,
      centerLon,
      radiusKm: Math.round(maxRadiusKm * 10) / 10,
      ring,
      rawText: String(
        props.headline || props.description || eventName || '',
      ).slice(0, 320),
    });
  }
  return out;
}

/**
 * Normalize `LibreWXR` `/v2/storm-cells?format=json` convective storm cell
 * centroids, reflectivity (dBZ), and storm motion vectors.
 */
export function normalizeLibreWxrStormCells(rawPayload) {
  const rows = Array.isArray(rawPayload?.cells)
    ? rawPayload.cells
    : Array.isArray(rawPayload?.features)
      ? rawPayload.features
      : Array.isArray(rawPayload?.stormCells)
        ? rawPayload.stormCells
        : Array.isArray(rawPayload)
          ? rawPayload
          : [];
  const out = [];
  const seen = new Set();
  for (let i = 0; i < rows.length && out.length < 120; i += 1) {
    const r = rows[i];
    if (!r || typeof r !== 'object') continue;
    const props = r.properties || r;
    const coords =
      r.geometry?.type === 'Point' && Array.isArray(r.geometry.coordinates)
        ? r.geometry.coordinates
        : null;
    const lat = Number(
      props.lat ?? props.latitude ?? props.centroid?.lat ?? coords?.[1],
    );
    const lon = Number(
      props.lon ??
        props.lng ??
        props.longitude ??
        props.centroid?.lon ??
        coords?.[0],
    );
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      lat < -90 ||
      lat > 90 ||
      lon < -180 ||
      lon > 180
    ) {
      continue;
    }
    const id = String(r.id || props.id || props.cellId || `CELL-${i}`);
    if (seen.has(id)) continue;
    seen.add(id);

    const dbz = Number(
      props.maxDbz ??
        props.max_dbz ??
        props.dbz ??
        props.reflectivity ??
        props.intensity ??
        45,
    );
    const speedKmh = Number(
      props.speedKmh ??
        props.speed_kmh ??
        (Number.isFinite(Number(props.speedKt))
          ? Number(props.speedKt) * 1.852
          : (props.speed ?? 0)),
    );
    const headingDeg = Number(
      props.headingDeg ??
        props.heading_deg ??
        props.heading ??
        props.direction ??
        props.azimuth ??
        0,
    );
    const topKm = Number(
      props.echoTopKm ?? props.echo_top_km ?? props.topKm ?? props.top_km ?? 11,
    );
    const severe =
      (Number.isFinite(dbz) && dbz >= 55) ||
      Boolean(props.hail || props.mesocyclone || props.severe);
    out.push({
      id,
      source: 'LIBREWXR_STORM_CELL',
      lat: Math.round(lat * 1e4) / 1e4,
      lon: Math.round(lon * 1e4) / 1e4,
      maxDbz: Number.isFinite(dbz) ? Math.round(dbz * 10) / 10 : 45,
      speedKmh: Number.isFinite(speedKmh) ? Math.round(speedKmh * 10) / 10 : 0,
      headingDeg: Number.isFinite(headingDeg)
        ? Math.round(((headingDeg % 360) + 360) % 360)
        : 0,
      topKm: Number.isFinite(topKm) ? Math.round(topKm * 10) / 10 : 11,
      hail: Boolean(props.hail),
      severe,
      color: severe ? '#ef4444' : '#f59e0b',
      label: `CELL ${Number.isFinite(dbz) ? Math.round(dbz) : 45} dBZ`,
      observedAt: props.time || props.timestamp || null,
    });
  }
  return out;
}

/**
 * Normalize `LibreWXR` `/v2/lightning` GOES-18/19 GLM & Meteosat-12 lightning
 * strike clusters (bounded <= 120 clusters, `204`/`503`-safe).
 */
export function normalizeLibreWxrLightning(rawPayload) {
  const rows = Array.isArray(rawPayload?.strikes)
    ? rawPayload.strikes
    : Array.isArray(rawPayload?.clusters)
      ? rawPayload.clusters
      : Array.isArray(rawPayload?.features)
        ? rawPayload.features
        : Array.isArray(rawPayload)
          ? rawPayload
          : [];
  const out = [];
  for (let i = 0; i < rows.length && out.length < 120; i += 1) {
    const r = rows[i];
    if (!r || typeof r !== 'object') continue;
    const props = r.properties || r;
    const coords =
      r.geometry?.type === 'Point' && Array.isArray(r.geometry.coordinates)
        ? r.geometry.coordinates
        : null;
    const lat = Number(props.lat ?? props.latitude ?? coords?.[1]);
    const lon = Number(
      props.lon ?? props.lng ?? props.longitude ?? coords?.[0],
    );
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      lat < -90 ||
      lat > 90 ||
      lon < -180 ||
      lon > 180
    ) {
      continue;
    }
    const count = Math.max(
      1,
      Math.round(Number(props.count ?? props.flashes ?? 1)),
    );
    const sensor = String(
      props.sensor || props.satellite || props.source || 'GLM / MTG-LI',
    ).trim();
    out.push({
      id: String(r.id || props.id || `LTG-${i}`),
      source: 'LIBREWXR_LIGHTNING',
      sensor,
      lat: Math.round(lat * 1e4) / 1e4,
      lon: Math.round(lon * 1e4) / 1e4,
      flashCount: count,
      peakCurrentKa: Number.isFinite(
        Number(props.peakCurrentKa ?? props.amplitude),
      )
        ? Number(props.peakCurrentKa ?? props.amplitude)
        : null,
      observedAt: props.time || props.timestamp || null,
      color: '#facc15',
      label: `LTG ${count}x · ${sensor}`.slice(0, 32),
    });
  }
  return out;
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

function sendImage(res, method, bytes, contentType, extraHeaders = {}) {
  if (res.destroyed || res.writableEnded) return;
  res.statusCode = 200;
  res.setHeader('Content-Type', contentType || 'image/png');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader(
    'Cache-Control',
    extraHeaders['Cache-Control'] || 'public, max-age=180',
  );
  for (const [k, v] of Object.entries(extraHeaders)) {
    if (k !== 'Cache-Control') res.setHeader(k, v);
  }
  res.setHeader('Content-Length', String(bytes.byteLength));
  res.end(method === 'HEAD' ? undefined : bytes);
}

/**
 * Create the authenticated `/api/oliv/weather` router middleware.
 */
export function createRealtimeAuWeatherMiddleware({
  env = () => process.env,
  fetchImpl = (...args) => globalThis.fetch(...args),
  now = () => Date.now(),
} = {}) {
  let radarCache = { atMs: 0, data: null };
  let libreWxrMetaCache = { atMs: 0, data: null };
  const bomSiteLoopCache = new Map();
  const metarQueryCache = new Map();
  let lastGlobalMetarStations = [];
  let hazardsCache = { atMs: 0, data: null };
  const tileLru = new Map();
  const radarById = new Map(BOM_RADIAL_RADARS.map((r) => [r.id, r]));

  function lruGet(key) {
    const entry = tileLru.get(key);
    if (!entry) return null;
    if (now() - entry.atMs >= TILE_LRU_TTL_MS) {
      tileLru.delete(key);
      return null;
    }
    tileLru.delete(key);
    tileLru.set(key, entry);
    return entry;
  }

  function lruSet(key, entry) {
    if (tileLru.has(key)) {
      tileLru.delete(key);
    } else if (tileLru.size >= TILE_LRU_MAX_ENTRIES) {
      const oldestKey = tileLru.keys().next().value;
      if (oldestKey !== undefined) tileLru.delete(oldestKey);
    }
    tileLru.set(key, { ...entry, atMs: now() });
  }

  async function fetchImageBuffer(
    url,
    { timeoutMs = 2_500, headers = {} } = {},
  ) {
    try {
      const resp = await fetchImpl(url, {
        headers: {
          Accept: 'image/png,image/jpeg,image/*;q=0.8',
          'User-Agent': WEATHER_USER_AGENT,
          ...headers,
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!resp || !resp.ok) {
        void resp?.body?.cancel?.().catch?.(() => {});
        return null;
      }
      const ct = String(
        resp.headers?.get?.('content-type') || '',
      ).toLowerCase();
      if (
        ct &&
        !ct.includes('image/') &&
        !ct.includes('application/octet-stream')
      ) {
        void resp.body?.cancel?.().catch?.(() => {});
        return null;
      }
      const bytes = Buffer.from(await resp.arrayBuffer());
      if (bytes.byteLength < 32) return null;
      const detectedType =
        ct.includes('jpeg') || ct.includes('jpg')
          ? 'image/jpeg'
          : ct.includes('webp')
            ? 'image/webp'
            : 'image/png';
      return { bytes, contentType: detectedType };
    } catch {
      return null;
    }
  }

  async function getLibreWxrMeta(currentEnv) {
    const tsMs = now();
    if (
      libreWxrMetaCache.data &&
      tsMs - libreWxrMetaCache.atMs < LIBREWXR_MAPS_TTL_MS
    ) {
      return libreWxrMetaCache.data;
    }
    const empty = {
      available: false,
      provider: 'LibreWXR',
      license: 'CC-BY-4.0',
      attribution: WEATHER_ATTRIBUTION,
      maxNativeZoom: 12,
      proxyMaximumLevel: WEATHER_LAYER_MAX_ZOOM['global-radar'],
      tileWidth: 512,
      tileHeight: 512,
      host: LIBREWXR_HOST,
      framePath: null,
      nowcastFramePath: null,
      satelliteFramePath: null,
      tileUrlTemplate: '/api/oliv/weather/tiles/global-radar/{z}/{x}/{y}',
      nowcastTileUrlTemplate:
        '/api/oliv/weather/tiles/radar-nowcast/{z}/{x}/{y}?arrows=light',
      upstreamTileUrlTemplate: null,
      frameTimeUtc: null,
      nowcastTimeUtc: null,
      provenance: 'REFERENCE_BASELINE',
    };
    if (currentEnv?.OLIV_DISABLE_EXTERNAL_FEEDS === '1') {
      return empty;
    }
    const urls = [LIBREWXR_MAPS_URL, LIBREWXR_MAPS_FALLBACK_URL];
    for (let uIdx = 0; uIdx < urls.length; uIdx += 1) {
      try {
        const resp = await fetchImpl(urls[uIdx], {
          headers: {
            Accept: 'application/json',
            'User-Agent': WEATHER_USER_AGENT,
          },
          signal: AbortSignal.timeout(3_200),
        });
        if (!resp || !resp.ok) {
          void resp?.body?.cancel?.().catch?.(() => {});
          continue;
        }
        const lw = await resp.json();
        const host = String(lw?.host || LIBREWXR_HOST).replace(/\/+$/, '');
        const past = Array.isArray(lw?.radar?.past) ? lw.radar.past : [];
        const nowcast = Array.isArray(lw?.radar?.nowcast)
          ? lw.radar.nowcast
          : [];
        const satIrKey = 'infrared';
        const satList = Array.isArray(lw?.satellite?.[satIrKey])
          ? lw.satellite[satIrKey]
          : [];
        const latestPast = past.at(-1);
        const latestNowcast = nowcast.at(-1);
        const latestSat = satList.at(-1);
        if (
          latestPast &&
          typeof latestPast.path === 'string' &&
          latestPast.path.startsWith('/')
        ) {
          const nowcastPath =
            latestNowcast &&
            typeof latestNowcast.path === 'string' &&
            latestNowcast.path.startsWith('/')
              ? latestNowcast.path
              : null;
          const satPath =
            latestSat &&
            typeof latestSat.path === 'string' &&
            latestSat.path.startsWith('/')
              ? latestSat.path
              : null;
          const meta = {
            available: true,
            provider: 'LibreWXR',
            license: 'CC-BY-4.0',
            attribution: WEATHER_ATTRIBUTION,
            maxNativeZoom: 12,
            proxyMaximumLevel: WEATHER_LAYER_MAX_ZOOM['global-radar'],
            tileWidth: 512,
            tileHeight: 512,
            host,
            framePath: latestPast.path,
            nowcastFramePath: nowcastPath,
            satelliteFramePath: satPath,
            tileUrlTemplate: '/api/oliv/weather/tiles/global-radar/{z}/{x}/{y}',
            nowcastTileUrlTemplate:
              '/api/oliv/weather/tiles/radar-nowcast/{z}/{x}/{y}?arrows=light',
            upstreamTileUrlTemplate: `${host}${latestPast.path}/512/{z}/{x}/{y}/6/1_1.png`,
            frameTimeUtc: Number.isFinite(Number(latestPast.time))
              ? new Date(Number(latestPast.time) * 1000).toISOString()
              : null,
            nowcastTimeUtc: Number.isFinite(Number(latestNowcast?.time))
              ? new Date(Number(latestNowcast.time) * 1000).toISOString()
              : null,
            provenance: 'LIBREWXR_CC_BY_4',
          };
          libreWxrMetaCache = { atMs: tsMs, data: meta };
          return meta;
        }
      } catch {
        /* try fallback URL */
      }
    }
    return empty;
  }

  async function resolveBomSiteTimestamps(siteId, currentEnv) {
    const tsMs = now();
    const cached = bomSiteLoopCache.get(siteId);
    if (cached && tsMs - cached.atMs < WEATHER_CACHE_TTL_MS) {
      return cached;
    }
    let timestamps = [];
    if (currentEnv?.OLIV_DISABLE_EXTERNAL_FEEDS !== '1') {
      try {
        const loopUrl = `https://reg.bom.gov.au/products/${siteId}.loop.shtml`;
        const resp = await fetchImpl(loopUrl, {
          headers: {
            Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
            'User-Agent': BOM_BROWSER_USER_AGENT,
            Referer: 'https://reg.bom.gov.au/',
          },
          signal: AbortSignal.timeout(3_000),
        });
        if (resp?.ok) {
          const html = await resp.text();
          timestamps = extractBomLoopTimestamps(html, siteId);
        } else {
          void resp?.body?.cancel?.().catch?.(() => {});
        }
      } catch {
        /* datacenter WAF or offline */
      }
    }
    const entry = { atMs: tsMs, timestamps };
    bomSiteLoopCache.set(siteId, entry);
    return entry;
  }

  async function handleTileProxy(
    layerRaw,
    zStr,
    xStr,
    yStr,
    currentEnv,
    { arrows = false } = {},
  ) {
    const layer = String(layerRaw || '')
      .trim()
      .toLowerCase();
    const z = Number.parseInt(zStr, 10);
    const x = Number.parseInt(xStr, 10);
    const y = Number.parseInt(
      String(yStr || '').replace(/\.(png|jpg|jpeg)$/i, ''),
      10,
    );
    const maxCoord = z >= 0 && z <= 14 ? 2 ** z : 0;
    if (
      !Number.isInteger(z) ||
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      z < 0 ||
      z > 14 ||
      x < 0 ||
      x >= maxCoord ||
      y < 0 ||
      y >= maxCoord
    ) {
      return {
        bytes: TRANSPARENT_1X1_PNG,
        contentType: 'image/png',
        fallback: true,
        source: 'invalid-coords',
      };
    }

    const normLayer =
      layer === 'himawari-ir'
        ? 'global-ir'
        : layer === 'librewxr-radar'
          ? 'global-radar'
          : layer;
    const arrowsFlag = Boolean(arrows);
    const cacheKey = `${normLayer}:${z}:${x}:${y}:${arrowsFlag ? 'a1' : 'a0'}`;
    const hit = lruGet(cacheKey);
    if (hit) {
      return { ...hit, cached: true };
    }

    const fallbackTransparent = (source = 'fallback-transparent') => ({
      bytes: TRANSPARENT_1X1_PNG,
      contentType: 'image/png',
      fallback: true,
      source,
    });

    if (currentEnv?.OLIV_DISABLE_EXTERNAL_FEEDS === '1') {
      return fallbackTransparent('external-disabled');
    }

    // Overzoom guard: if z exceeds the layer's true max rendered zoom, crop &
    // upscale the parent (maxLayerZ, x >> shift, y >> shift) tile instead of
    // returning a blank 1x1 transparent PNG.
    const maxLayerZ = WEATHER_LAYER_MAX_ZOOM[normLayer];
    if (Number.isInteger(maxLayerZ) && z > maxLayerZ) {
      // VIIRS NOAA-21 natively serves up to Level9 on NASA GIBS before cropping
      if (normLayer === 'viirs-truecolor' && z <= 9) {
        const completedPassDate = new Date(now() - 28 * 3_600_000)
          .toISOString()
          .slice(0, 10);
        const directUrl = `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_NOAA21_CorrectedReflectance_TrueColor/default/${completedPassDate}/GoogleMapsCompatible_Level9/${z}/${y}/${x}.jpg`;
        const directImg = await fetchImageBuffer(directUrl, {
          timeoutMs: 2_500,
        });
        if (directImg) {
          const directRes = {
            ...directImg,
            fallback: false,
            source: 'gibs-viirs-noaa21-l9',
          };
          lruSet(cacheKey, directRes);
          return directRes;
        }
      }
      const shift = z - maxLayerZ;
      const parentX = x >> shift;
      const parentY = y >> shift;
      const subX = x - (parentX << shift);
      const subY = y - (parentY << shift);
      const parent = await handleTileProxy(
        normLayer,
        String(maxLayerZ),
        String(parentX),
        String(parentY),
        currentEnv,
        { arrows: arrowsFlag },
      );
      if (!parent || parent.fallback) {
        return parent || fallbackTransparent('overzoom-parent-miss');
      }
      if (parent.contentType === 'image/png') {
        const cropped = cropAndUpscalePngTile(
          parent.bytes,
          shift,
          subX,
          subY,
          256,
        );
        if (cropped) {
          const ozRes = {
            bytes: cropped,
            contentType: 'image/png',
            fallback: false,
            source: `${parent.source}-overzoom-z${maxLayerZ}`,
            overzoomFromZ: maxLayerZ,
          };
          lruSet(cacheKey, ozRes);
          return ozRes;
        }
      }
      const passthroughRes = {
        bytes: parent.bytes,
        contentType: parent.contentType,
        fallback: false,
        source: `${parent.source}-parent-z${maxLayerZ}`,
        overzoomFromZ: maxLayerZ,
      };
      lruSet(cacheKey, passthroughRes);
      return passthroughRes;
    }

    const completedPassDate = new Date(now() - 28 * 3_600_000)
      .toISOString()
      .slice(0, 10);
    const { lon, lat } = slippyTileCenterLonLat(z, x, y);
    const inAmericas = lon >= -170 && lon <= -30;
    const inNorthAmerica = lon >= -170 && lon <= -50 && lat >= 10 && lat <= 72;

    if (normLayer === 'viirs-truecolor') {
      const noaa21Url = `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_NOAA21_CorrectedReflectance_TrueColor/default/${completedPassDate}/GoogleMapsCompatible_Level9/${z}/${y}/${x}.jpg`;
      let img = await fetchImageBuffer(noaa21Url, { timeoutMs: 2_500 });
      let source = 'gibs-viirs-noaa21';
      if (!img) {
        const noaa20Url = `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_NOAA20_CorrectedReflectance_TrueColor/default/${completedPassDate}/GoogleMapsCompatible_Level9/${z}/${y}/${x}.jpg`;
        img = await fetchImageBuffer(noaa20Url, { timeoutMs: 2_000 });
        source = 'gibs-viirs-noaa20';
      }
      if (!img) return fallbackTransparent('viirs-miss');
      const res = { ...img, fallback: false, source };
      lruSet(cacheKey, res);
      return res;
    }

    if (normLayer === 'imerg-precip') {
      const imergUrl = `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/IMERG_Precipitation_Rate/default/default/GoogleMapsCompatible_Level6/${z}/${y}/${x}.png`;
      const img = await fetchImageBuffer(imergUrl, { timeoutMs: 3_500 });
      if (!img) return fallbackTransparent('imerg-miss');
      const res = { ...img, fallback: false, source: 'gibs-imerg' };
      lruSet(cacheKey, res);
      return res;
    }

    if (normLayer === 'global-ir') {
      // 1. Primary: NOAA nowCOAST OGC GeoServer WMS 1.3.0 pure longwave IR cloud mosaic
      //    (EPSG:3857 x clamped inside [-20012500, +20012500] so GeoServer never wraps ±180°)
      const nowCoastUrl = buildNowCoastWmsUrl(
        NOWCOAST_SATELLITE_OWS_URL,
        'global_longwave_imagery_mosaic',
        'reflectance',
        z,
        x,
        y,
      );
      let img = await fetchImageBuffer(nowCoastUrl, { timeoutMs: 2_500 });
      let source = 'nowcoast-global-ir';

      // 2. LibreWXR 512px global satellite composite (/0/0_0.png)
      if (!img) {
        const lwMeta = await getLibreWxrMeta(currentEnv);
        if (lwMeta.available && lwMeta.satelliteFramePath) {
          const lwSatUrl = buildLibreWxrTileUrl(
            lwMeta.host,
            lwMeta.satelliteFramePath,
            z,
            x,
            y,
            { kind: 'satellite', size: 512 },
          );
          if (lwSatUrl) {
            img = await fetchImageBuffer(lwSatUrl, { timeoutMs: 2_500 });
            if (img) source = 'librewxr-satellite-ir';
          }
        }
      }

      // 3. Supplement over Americas via Iowa State IEM GOES IR (z <= 6)
      if (!img && inAmericas && z <= 6) {
        const iemUrl = IEM_GOES_IR_TEMPLATE.replace('{z}', String(z))
          .replace('{x}', String(x))
          .replace('{y}', String(y));
        img = await fetchImageBuffer(iemUrl, { timeoutMs: 2_200 });
        if (img) source = 'iem-goes-ir';
      }

      // 4. Fast 2.5s-bounded NASA GIBS geostationary IR (z <= 6, TileRow = y BEFORE TileCol = x)
      if (!img && z <= 6) {
        const gibsLayer =
          lon >= 80 || lon <= -140
            ? 'Himawari_AHI_Band13_Clean_Infrared'
            : lon > -170 && lon < -100
              ? 'GOES-West_ABI_Band13_Clean_Infrared'
              : 'GOES-East_ABI_Band13_Clean_Infrared';
        const gibsUrl = `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${gibsLayer}/default/default/GoogleMapsCompatible_Level6/${z}/${y}/${x}.png`;
        img = await fetchImageBuffer(gibsUrl, { timeoutMs: 2_500 });
        if (img) source = `gibs-${gibsLayer}`;
      }

      // 5. Per-tile fallback to pre-rendered VIIRS_NOAA21 (z <= 7)
      if (!img) {
        const noaa21Url = `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_NOAA21_CorrectedReflectance_TrueColor/default/${completedPassDate}/GoogleMapsCompatible_Level9/${z}/${y}/${x}.jpg`;
        img = await fetchImageBuffer(noaa21Url, { timeoutMs: 2_000 });
        if (img) source = 'gibs-viirs-noaa21-fallback';
      }

      if (!img) return fallbackTransparent('global-ir-miss');
      const res = { ...img, fallback: false, source };
      lruSet(cacheKey, res);
      return res;
    }

    if (normLayer === 'radar-nowcast') {
      const lwMeta = await getLibreWxrMeta(currentEnv);
      const framePath = lwMeta.nowcastFramePath || lwMeta.framePath;
      if (lwMeta.available && framePath) {
        const ncUrl = buildLibreWxrTileUrl(lwMeta.host, framePath, z, x, y, {
          kind: 'radar',
          arrows: true,
          size: 512,
        });
        if (ncUrl) {
          const img = await fetchImageBuffer(ncUrl, { timeoutMs: 2_800 });
          if (img) {
            const res = {
              ...img,
              fallback: false,
              source: lwMeta.nowcastFramePath
                ? 'librewxr-nowcast-60m'
                : 'librewxr-radar-fallback',
            };
            lruSet(cacheKey, res);
            return res;
          }
        }
      }
      return fallbackTransparent('radar-nowcast-miss');
    }

    if (normLayer === 'global-radar') {
      let img = null;
      let source = 'librewxr-v2';

      // 1. Primary: Watermark-free LibreWXR CC-BY-4.0 512px NEXRAD scheme 6 (z = 1..10)
      const lwMeta = await getLibreWxrMeta(currentEnv);
      if (lwMeta.available && lwMeta.framePath) {
        const lwUrl = buildLibreWxrTileUrl(
          lwMeta.host,
          lwMeta.framePath,
          z,
          x,
          y,
          { kind: 'radar', arrows: arrowsFlag, size: 512 },
        );
        if (lwUrl) {
          img = await fetchImageBuffer(lwUrl, { timeoutMs: 2_800 });
        }
      }

      // 2. Clean watermark-free fallback ONLY on non-200/timeout: NOAA nowCOAST GeoServer (x clamped)
      if (!img) {
        const wmsUrl = buildNowCoastWmsUrl(
          NOWCOAST_RADAR_OWS_URL,
          'conus_base_reflectivity_mosaic',
          'weather_radar_base_reflectivity',
          z,
          x,
          y,
        );
        img = await fetchImageBuffer(wmsUrl, { timeoutMs: 2_500 });
        if (img) source = 'nowcoast-weather-radar';
      }

      // 3. Clean North America fallback: IEM NEXRAD
      if (!img && inNorthAmerica) {
        const iemUrl = IEM_NEXRAD_TEMPLATE.replace('{z}', String(z))
          .replace('{x}', String(x))
          .replace('{y}', String(y));
        img = await fetchImageBuffer(iemUrl, { timeoutMs: 2_200 });
        if (img) source = 'iem-nexrad';
      }

      // 4. Offshore / global fallback at z <= 6 -> NASA GIBS IMERG Precipitation Rate
      if (!img && z <= 6) {
        const imergUrl = `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/IMERG_Precipitation_Rate/default/default/GoogleMapsCompatible_Level6/${z}/${y}/${x}.png`;
        img = await fetchImageBuffer(imergUrl, { timeoutMs: 2_500 });
        if (img) source = 'gibs-imerg-radar-fallback';
      }

      if (!img) return fallbackTransparent('global-radar-miss');
      const res = { ...img, fallback: false, source };
      lruSet(cacheKey, res);
      return res;
    }

    return fallbackTransparent('unknown-layer');
  }

  async function handleBomRadarImage(siteIdRaw, currentEnv, explicitTs = null) {
    const siteId = String(siteIdRaw || '')
      .trim()
      .toUpperCase();
    if (!radarById.has(siteId)) {
      return null;
    }
    const cacheKey = explicitTs
      ? `bom:${siteId}:${explicitTs}`
      : `bom:${siteId}:latest`;
    const hit = lruGet(cacheKey);
    if (hit) {
      return { ...hit, cached: true };
    }
    if (currentEnv?.OLIV_DISABLE_EXTERNAL_FEEDS === '1') {
      return {
        bytes: TRANSPARENT_512X512_PNG,
        contentType: 'image/png',
        fallback: true,
        source: 'external-disabled',
      };
    }

    const bomHeaders = {
      Accept: 'image/png,image/*;q=0.8',
      'User-Agent': BOM_BROWSER_USER_AGENT,
      Referer: 'https://reg.bom.gov.au/',
    };

    const candidates = [];
    if (explicitTs && /^\d{12}$/.test(explicitTs)) {
      candidates.push(explicitTs);
    } else {
      const loopInfo = await resolveBomSiteTimestamps(siteId, currentEnv);
      if (loopInfo.timestamps.length > 0) {
        // Try newest 2 timestamps from loop.shtml first
        const newest = loopInfo.timestamps.slice(-2).reverse();
        candidates.push(...newest);
      }
      // Fallback: rounded 5/6-minute UTC timestamps over past 18 minutes
      for (const ts of buildRecentBomUtcTimestamps(now())) {
        if (!candidates.includes(ts)) candidates.push(ts);
      }
    }

    const deadlineMs = Date.now() + 3_900;
    for (let i = 0; i < candidates.length && i < 6; i += 1) {
      const remaining = deadlineMs - Date.now();
      if (remaining < 350) break;
      const ts = candidates[i];
      const frameUrl = `https://reg.bom.gov.au/radar/${siteId}.T.${ts}.png`;
      const img = await fetchImageBuffer(frameUrl, {
        timeoutMs: Math.min(2_200, remaining),
        headers: bomHeaders,
      });
      if (img) {
        const res = {
          ...img,
          fallback: false,
          timestamp: ts,
          source: 'bom-radar-live',
        };
        lruSet(cacheKey, res);
        return res;
      }
    }

    return {
      bytes: TRANSPARENT_512X512_PNG,
      contentType: 'image/png',
      fallback: true,
      source: 'bom-transparent-512',
    };
  }

  async function handleBomRadar(parsedUrl, currentEnv) {
    const tsMs = now();
    const reqSite = String(parsedUrl.searchParams.get('site') || 'IDR643')
      .trim()
      .toUpperCase();
    const disableExternal = currentEnv?.OLIV_DISABLE_EXTERNAL_FEEDS === '1';

    if (
      radarCache.data &&
      tsMs - radarCache.atMs < WEATHER_CACHE_TTL_MS &&
      radarCache.data.primarySite === reqSite
    ) {
      return { ...radarCache.data, cached: true };
    }

    const activeRadar = radarById.get(reqSite) || BOM_RADIAL_RADARS[0];
    let bomTimestamps = [];
    let bomProvenance = 'CLEAR_SKY_0_ECHO';
    if (!disableExternal) {
      const loopInfo = await resolveBomSiteTimestamps(
        activeRadar.id,
        currentEnv,
      );
      bomTimestamps = loopInfo.timestamps;
      if (bomTimestamps.length > 0) {
        bomProvenance = 'LIVE_REMOTE_200';
      }
    }

    const libreWxr = await getLibreWxrMeta(currentEnv);

    let precipFallback = null;
    if (!disableExternal && bomTimestamps.length === 0) {
      try {
        const omUrl =
          `https://api.open-meteo.com/v1/forecast?latitude=${activeRadar.centerLat}&longitude=${activeRadar.centerLon}` +
          '&current=precipitation,rain,cloud_cover,surface_pressure';
        const resp = await fetchImpl(omUrl, {
          headers: {
            Accept: 'application/json',
            'User-Agent': WEATHER_USER_AGENT,
          },
          signal: AbortSignal.timeout(2_500),
        });
        if (resp?.ok) {
          const om = await resp.json();
          const precipMm = Number(om?.current?.precipitation ?? 0);
          precipFallback = {
            provenance:
              precipMm > 0 ? 'LIVE_PRECIP_GRID_FALLBACK' : 'CLEAR_SKY_0_ECHO',
            precipitationMm: precipMm,
            rainMm: Number(om?.current?.rain ?? 0),
            cloudCoverPct: Number(om?.current?.cloud_cover ?? 0),
          };
          bomProvenance = precipFallback.provenance;
        } else {
          void resp?.body?.cancel?.().catch?.(() => {});
        }
      } catch {
        /* retain CLEAR_SKY_0_ECHO */
      }
    }

    const latestTs = bomTimestamps[bomTimestamps.length - 1] || null;
    const domes = BOM_RADIAL_RADARS.map((r) => {
      const bounds = computeRadialRadarBounds(
        r.centerLat,
        r.centerLon,
        r.rangeKm,
      );
      const isPrimary = r.id === activeRadar.id;
      return {
        ...r,
        bounds,
        latestTimestamp: isPrimary ? latestTs : null,
        // Always same-origin CORS-safe 512x512 proxy path
        frameUrl: `/api/oliv/weather/bom-radar/${encodeURIComponent(r.id)}.png`,
        tileWidth: 512,
        tileHeight: 512,
        framesCount: isPrimary ? bomTimestamps.length : 0,
      };
    });

    const packed = {
      ok: true,
      timestampUtc: new Date(tsMs).toISOString(),
      cacheTtlSec: WEATHER_CACHE_TTL_MS / 1000,
      attribution: WEATHER_ATTRIBUTION,
      primarySite: activeRadar.id,
      radialOnly: true,
      excludedNonRadial: ['IDR00004'],
      provenance: bomProvenance,
      domeCount: domes.length,
      domes,
      libreWxr,
      // Legacy metadata alias pointing to LibreWXR (zero watermarked RainViewer runtime calls)
      rainViewer: {
        ...libreWxr,
        maxNativeZoom: 7,
        replacedBy: 'libreWxr',
      },
      precipFallback,
      cached: false,
    };
    radarCache = { atMs: tsMs, data: packed };
    return packed;
  }

  async function backfillStationsViaOpenMeteo(targets, tsMs) {
    if (!Array.isArray(targets) || targets.length === 0) return [];
    const lats = targets.map((t) => Number(t.lat).toFixed(4)).join(',');
    const lons = targets.map((t) => Number(t.lon).toFixed(4)).join(',');
    const omUrl =
      `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}` +
      '&current=temperature_2m,pressure_msl,wind_speed_10m,wind_direction_10m,precipitation,cloud_cover,weather_code&wind_speed_unit=kn';
    try {
      const resp = await fetchImpl(omUrl, {
        headers: {
          Accept: 'application/json',
          'User-Agent': WEATHER_USER_AGENT,
        },
        signal: AbortSignal.timeout(2_800),
      });
      if (!resp || !resp.ok) {
        void resp?.body?.cancel?.().catch?.(() => {});
        return [];
      }
      const rawJson = await resp.json();
      const rows = Array.isArray(rawJson) ? rawJson : [rawJson];
      const synthetic = [];
      for (let i = 0; i < targets.length && i < rows.length; i += 1) {
        const t = targets[i];
        const cur = rows[i]?.current;
        if (!cur) continue;
        synthetic.push({
          icaoId: t.icaoId,
          name: t.name,
          lat: t.lat,
          lon: t.lon,
          elev: t.elevM ?? rows[i]?.elevation ?? 0,
          temp: cur.temperature_2m,
          altim: cur.pressure_msl,
          wdir: cur.wind_direction_10m,
          wspd: cur.wind_speed_10m,
          fltCat: 'VFR',
          reportTime: cur.time || new Date(tsMs).toISOString(),
          rawOb: `OPEN-METEO ${t.icaoId} QNH ${Math.round(Number(cur.pressure_msl) || 1013)} hPa`,
          provenance: 'OPEN_METEO_FALLBACK',
        });
      }
      return normalizeMetarStationRows(synthetic, 'OPEN_METEO_FALLBACK');
    } catch {
      return [];
    }
  }

  async function handleMetar(parsedUrl, currentEnv) {
    const tsMs = now();
    const bboxParam = parsedUrl?.searchParams?.get('bbox') || '';
    const zoomParam = Number(parsedUrl?.searchParams?.get('zoom') || 0);
    const parsedBbox = parseAndSplitBbox(bboxParam);
    const isMacroOrGlobal =
      !parsedBbox || parsedBbox.latSpan > 30 || parsedBbox.lonSpan > 45;
    const cacheKey = isMacroOrGlobal
      ? 'global-macro'
      : `bbox:${parsedBbox.minLat.toFixed(1)},${parsedBbox.minLon.toFixed(1)},${parsedBbox.maxLat.toFixed(1)},${parsedBbox.maxLon.toFixed(1)}`;

    const cached = metarQueryCache.get(cacheKey);
    if (cached && tsMs - cached.atMs < WEATHER_METAR_TTL_MS) {
      return { ...cached.data, cached: true };
    }

    let stations = [];
    let liveNoaaCount = 0;
    let provenance = 'REFERENCE_BASELINE';
    let upstreamStatus = null;

    if (currentEnv?.OLIV_DISABLE_EXTERNAL_FEEDS !== '1') {
      const rawFetched = [];
      if (isMacroOrGlobal) {
        // Batch <= 60 ICAOs per aviationweather.gov request across all 6 continents
        const chunks = [];
        for (let i = 0; i < WORLDWIDE_METAR_IDS.length; i += 60) {
          chunks.push(WORLDWIDE_METAR_IDS.slice(i, i + 60));
        }
        const results = await Promise.all(
          chunks.map(async (ids) => {
            try {
              const url = `https://aviationweather.gov/api/data/metar?ids=${ids.join(',')}&hours=3&format=json`;
              const resp = await fetchImpl(url, {
                headers: {
                  Accept: 'application/json',
                  'User-Agent': WEATHER_USER_AGENT,
                },
                signal: AbortSignal.timeout(3_500),
              });
              if (upstreamStatus === null || resp.status === 200) {
                upstreamStatus = resp.status;
              }
              return await parseMetarResponseSafe(resp);
            } catch {
              return [];
            }
          }),
        );
        for (const list of results) rawFetched.push(...list);
      } else {
        // Regional / local antimeridian-safe bbox query capped to 140 stations
        const results = await Promise.all(
          parsedBbox.boxes.map(async (box) => {
            try {
              const bboxStr = `${box.minLat.toFixed(3)},${box.minLon.toFixed(3)},${box.maxLat.toFixed(3)},${box.maxLon.toFixed(3)}`;
              const url = `https://aviationweather.gov/api/data/metar?bbox=${bboxStr}&hours=3&format=json`;
              const resp = await fetchImpl(url, {
                headers: {
                  Accept: 'application/json',
                  'User-Agent': WEATHER_USER_AGENT,
                },
                signal: AbortSignal.timeout(3_500),
              });
              if (upstreamStatus === null || resp.status === 200) {
                upstreamStatus = resp.status;
              }
              return await parseMetarResponseSafe(resp);
            } catch {
              return [];
            }
          }),
        );
        for (const list of results) rawFetched.push(...list);
      }

      if (rawFetched.length > 0) {
        stations = normalizeMetarStationRows(
          rawFetched.slice(0, 140),
          'LIVE_REMOTE_200',
        );
        liveNoaaCount = stations.length;
        provenance = 'LIVE_REMOTE_200';
      }

      // Backfill quiet weekend airfields (YPED, YPPF) when in global/AU view,
      // OR empty remote/oceanic viewports via batched Open-Meteo while preserving
      // `LIVE_REMOTE_200` whenever live NOAA stations returned.
      const presentIds = new Set(stations.map((s) => s.icaoId));
      const backfillTargets = [];
      const coversSa =
        isMacroOrGlobal ||
        (parsedBbox &&
          parsedBbox.minLat <= -34.5 &&
          parsedBbox.maxLat >= -35.2 &&
          parsedBbox.boxes.some((b) => b.minLon <= 139.0 && b.maxLon >= 138.0));
      if (coversSa) {
        for (const quietIcao of ['YPED', 'YPPF']) {
          if (!presentIds.has(quietIcao)) {
            const meta = AU_METAR_STATION_CATALOG[quietIcao];
            if (meta) backfillTargets.push({ icaoId: quietIcao, ...meta });
          }
        }
      }
      if (stations.length === 0 && parsedBbox && backfillTargets.length === 0) {
        backfillTargets.push({
          icaoId: 'WXPT',
          name: `Local Atmospheric Probe (${parsedBbox.centerLat.toFixed(1)}, ${parsedBbox.centerLon.toFixed(1)})`,
          lat: parsedBbox.centerLat,
          lon: parsedBbox.centerLon,
          elevM: 0,
        });
      }
      if (backfillTargets.length > 0) {
        const backfilled = await backfillStationsViaOpenMeteo(
          backfillTargets,
          tsMs,
        );
        if (backfilled.length > 0) {
          stations = [...stations, ...backfilled].slice(0, 140);
          if (liveNoaaCount === 0) {
            provenance = 'OPEN_METEO_FALLBACK';
          }
        }
      }
    }

    if (stations.length === 0) {
      stations = normalizeMetarStationRows(
        [
          {
            icaoId: 'YPED',
            temp: 22.4,
            dewp: 11.2,
            wdir: 210,
            wspd: 11,
            altim: 1015.4,
            fltCat: 'VFR',
            reportTime: new Date(tsMs).toISOString(),
            rawOb: 'METAR YPED AUTO 21011KT CAVOK 22/11 Q1015',
          },
          {
            icaoId: 'YPAD',
            temp: 21.8,
            dewp: 12.0,
            wdir: 205,
            wspd: 13,
            altim: 1015.6,
            fltCat: 'VFR',
            reportTime: new Date(tsMs).toISOString(),
            rawOb: 'METAR YPAD AUTO 20513KT CAVOK 22/12 Q1016',
          },
          {
            icaoId: 'YPPF',
            temp: 22.1,
            dewp: 11.5,
            wdir: 215,
            wspd: 10,
            altim: 1015.5,
            fltCat: 'VFR',
            reportTime: new Date(tsMs).toISOString(),
            rawOb: 'METAR YPPF AUTO 21510KT CAVOK 22/12 Q1016',
          },
          {
            icaoId: 'YPWR',
            temp: 26.8,
            dewp: 5.4,
            wdir: 190,
            wspd: 9,
            altim: 1014.2,
            fltCat: 'VFR',
            reportTime: new Date(tsMs).toISOString(),
            rawOb: 'METAR YPWR AUTO 19009KT CAVOK 27/05 Q1014',
          },
        ],
        'REFERENCE_BASELINE',
      );
    }

    if (isMacroOrGlobal) {
      lastGlobalMetarStations = stations;
    } else if (lastGlobalMetarStations.length === 0) {
      lastGlobalMetarStations = stations;
    }

    const packed = {
      ok: true,
      timestampUtc: new Date(tsMs).toISOString(),
      cacheTtlSec: WEATHER_METAR_TTL_MS / 1000,
      upstreamStatus,
      provenance,
      mode: isMacroOrGlobal ? 'global_macro' : 'regional_bbox',
      crossesAntimeridian: Boolean(parsedBbox?.crossesAntimeridian),
      zoom: Number.isFinite(zoomParam) ? zoomParam : null,
      liveNoaaCount,
      stationCount: stations.length,
      stations,
      cached: false,
    };
    if (metarQueryCache.size >= 48) {
      const oldest = metarQueryCache.keys().next().value;
      if (oldest !== undefined) metarQueryCache.delete(oldest);
    }
    metarQueryCache.set(cacheKey, { atMs: tsMs, data: packed });
    return packed;
  }

  async function handleHazards(currentEnv) {
    const tsMs = now();
    if (
      hazardsCache.data &&
      tsMs - hazardsCache.atMs < WEATHER_HAZARDS_TTL_MS
    ) {
      return { ...hazardsCache.data, cached: true };
    }
    let hazards = [];
    let stormCells = [];
    let lightning = [];
    let alertCount = 0;
    let provenance = 'CLEAR_SKY_0_HAZARDS';
    if (currentEnv?.OLIV_DISABLE_EXTERNAL_FEEDS !== '1') {
      const jsonHeaders = {
        Accept: 'application/json',
        'User-Agent': WEATHER_USER_AGENT,
      };
      const [isigmetRows, airsigmetRows, alertsRaw, cellsRaw, lightningRaw] =
        await Promise.all([
          fetchImpl(AVIATION_WEATHER_ISIGMET_URL, {
            headers: jsonHeaders,
            signal: AbortSignal.timeout(3_500),
          })
            .then((r) => parseMetarResponseSafe(r))
            .catch(() => []),
          fetchImpl(AVIATION_WEATHER_AIRSIGMET_URL, {
            headers: jsonHeaders,
            signal: AbortSignal.timeout(3_500),
          })
            .then((r) => parseMetarResponseSafe(r))
            .catch(() => []),
          fetchImpl(LIBREWXR_ALERTS_URL, {
            headers: jsonHeaders,
            signal: AbortSignal.timeout(3_200),
          })
            .then((r) => parseJsonResponseSafe(r))
            .catch(() => null),
          fetchImpl(LIBREWXR_STORM_CELLS_URL, {
            headers: jsonHeaders,
            signal: AbortSignal.timeout(3_200),
          })
            .then((r) => parseJsonResponseSafe(r))
            .catch(() => null),
          fetchImpl(LIBREWXR_LIGHTNING_URL, {
            headers: jsonHeaders,
            signal: AbortSignal.timeout(3_200),
          })
            .then((r) => parseJsonResponseSafe(r))
            .catch(() => null),
        ]);
      const wmoAlerts = normalizeWmoCapAlerts(alertsRaw);
      alertCount = wmoAlerts.length;
      hazards = [
        ...normalizeWeatherHazards(isigmetRows, 'ISIGMET'),
        ...normalizeWeatherHazards(airsigmetRows, 'AIRSIGMET'),
        ...wmoAlerts,
      ].slice(0, 140);
      stormCells = normalizeLibreWxrStormCells(cellsRaw);
      lightning = normalizeLibreWxrLightning(lightningRaw);
      if (hazards.length > 0 || stormCells.length > 0 || lightning.length > 0) {
        provenance = 'LIVE_REMOTE_200';
      }
    }
    const packed = {
      ok: true,
      timestampUtc: new Date(tsMs).toISOString(),
      cacheTtlSec: WEATHER_HAZARDS_TTL_MS / 1000,
      attribution: WEATHER_ATTRIBUTION,
      provenance,
      count: hazards.length,
      alertCount,
      hazards,
      stormCellCount: stormCells.length,
      stormCells,
      lightningCount: lightning.length,
      lightning,
      cached: false,
    };
    hazardsCache = { atMs: tsMs, data: packed };
    return packed;
  }

  /**
   * Return the closest cached METAR station within `maxDistKm` across all
   * cached global & regional METAR pools for `Omni-Probe` hydration.
   */
  function getNearestMetarStation(lat, lon, maxDistKm = 240) {
    const pools = [lastGlobalMetarStations];
    for (const entry of metarQueryCache.values()) {
      if (Array.isArray(entry?.data?.stations)) {
        pools.push(entry.data.stations);
      }
    }
    let best = null;
    let bestDist = Infinity;
    for (let p = 0; p < pools.length; p += 1) {
      const stations = pools[p];
      if (!Array.isArray(stations)) continue;
      for (let i = 0; i < stations.length; i += 1) {
        const s = stations[i];
        if (!s || !Number.isFinite(s.qnhHpa)) continue;
        const d = haversineKm(lat, lon, s.lat, s.lon);
        if (d <= maxDistKm && d < bestDist) {
          bestDist = d;
          best = { ...s, distanceKm: Math.round(d * 10) / 10 };
        }
      }
    }
    return best;
  }

  /**
   * Async worldwide nearest-METAR lookup for `Omni-Probe` at any coordinate on
   * Earth (checks warm caches first, then queries a small `±2.5°` bbox live).
   */
  async function findNearestGlobalMetar(lat, lon, maxDistKm = 280) {
    const cachedHit = getNearestMetarStation(lat, lon, maxDistKm);
    if (cachedHit) return cachedHit;
    const currentEnv = env() || {};
    if (currentEnv?.OLIV_DISABLE_EXTERNAL_FEEDS === '1') return null;
    const dLat = 2.5;
    const dLon = Math.min(
      8,
      2.5 / Math.max(0.25, Math.cos((lat * Math.PI) / 180)),
    );
    const minLat = Math.max(-85, lat - dLat);
    const maxLat = Math.min(85, lat + dLat);
    let minLon = lon - dLon;
    let maxLon = lon + dLon;
    if (minLon < -180) minLon += 360;
    if (maxLon > 180) maxLon -= 360;
    const fakeUrl = new URL(
      `http://127.0.0.1/metar?bbox=${minLat.toFixed(2)},${minLon.toFixed(2)},${maxLat.toFixed(2)},${maxLon.toFixed(2)}`,
    );
    await handleMetar(fakeUrl, currentEnv).catch(() => null);
    return getNearestMetarStation(lat, lon, maxDistKm);
  }

  /**
   * Return active `ISIGMET` / `AIRSIGMET` weather hazards near `(lat, lon)` for
   * global `Omni-Probe` atmospheric readouts.
   */
  async function getNearbyWeatherHazards(lat, lon, maxDistKm = 350) {
    const currentEnv = env() || {};
    const pack =
      hazardsCache.data && now() - hazardsCache.atMs < WEATHER_HAZARDS_TTL_MS
        ? hazardsCache.data
        : await handleHazards(currentEnv);
    const list = Array.isArray(pack?.hazards) ? pack.hazards : [];
    const hits = [];
    for (let i = 0; i < list.length; i += 1) {
      const h = list[i];
      const d = haversineKm(lat, lon, h.centerLat, h.centerLon);
      if (d <= Math.max(maxDistKm, (h.radiusKm || 0) + 100)) {
        hits.push({
          id: h.id,
          source: h.source,
          hazard: h.hazard,
          label: h.label,
          firId: h.firId,
          distanceKm: Math.round(d * 10) / 10,
          validTo: h.validTo,
        });
      }
    }
    hits.sort((a, b) => a.distanceKm - b.distanceKm);
    return hits.slice(0, 6);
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

    // Same-origin worldwide tile proxy: /tiles/:layer/:z/:x/:y[.png|.jpg][?arrows=light]
    const tileMatch =
      /^\/tiles\/([a-z0-9_-]+)\/(\d+)\/(\d+)\/(\d+)(?:\.(?:png|jpe?g))?$/i.exec(
        pathname,
      );
    if (tileMatch) {
      const arrowsParam = String(
        parsedUrl.searchParams.get('arrows') || '',
      ).toLowerCase();
      const arrows =
        arrowsParam === 'light' ||
        arrowsParam === 'dark' ||
        arrowsParam === '1' ||
        arrowsParam === 'true';
      const result = await handleTileProxy(
        tileMatch[1],
        tileMatch[2],
        tileMatch[3],
        tileMatch[4],
        currentEnv,
        { arrows },
      );
      return sendImage(res, method, result.bytes, result.contentType, {
        'Cache-Control': result.fallback
          ? 'public, max-age=45'
          : 'public, max-age=300',
        'X-Oliv-Tile-Source': String(result.source || 'proxy'),
        ...(Number.isInteger(result.overzoomFromZ)
          ? { 'X-Oliv-Overzoom-From': String(result.overzoomFromZ) }
          : {}),
      });
    }

    // Same-origin BoM radial dome image proxy: /bom-radar/:siteId.png
    const bomPngMatch = /^\/bom-radar\/([A-Za-z0-9]+)\.png$/i.exec(pathname);
    if (bomPngMatch) {
      const siteId = bomPngMatch[1].toUpperCase();
      if (!radarById.has(siteId)) {
        return sendJson(res, 400, {
          ok: false,
          error: 'Valid single-site radial BoM radar siteId required',
        });
      }
      const img = await handleBomRadarImage(siteId, currentEnv);
      return sendImage(res, method, img.bytes, img.contentType, {
        'Cache-Control': img.fallback
          ? 'public, max-age=45'
          : 'public, max-age=180',
        'X-Oliv-Tile-Source': String(img.source || 'bom-radar'),
        ...(img.timestamp ? { 'X-Oliv-Bom-Timestamp': img.timestamp } : {}),
      });
    }

    if (pathname === '/bom-radar') {
      const data = await handleBomRadar(parsedUrl, currentEnv);
      return sendJson(res, 200, data);
    }

    if (pathname === '/bom-radar/frame') {
      const id = String(parsedUrl.searchParams.get('id') || '')
        .trim()
        .toUpperCase();
      const ts = String(parsedUrl.searchParams.get('ts') || '').trim();
      if (!radarById.has(id) || !/^\d{12}$/.test(ts)) {
        return sendJson(res, 400, {
          ok: false,
          error:
            'Valid single-site radial radar id and 12-digit timestamp required',
        });
      }
      const img = await handleBomRadarImage(id, currentEnv, ts);
      return sendImage(res, method, img.bytes, img.contentType, {
        'Cache-Control': img.fallback
          ? 'public, max-age=45'
          : 'public, max-age=180',
        'X-Oliv-Tile-Source': String(img.source || 'bom-radar'),
        ...(img.timestamp ? { 'X-Oliv-Bom-Timestamp': img.timestamp } : {}),
      });
    }

    if (pathname === '/clouds') {
      const clouds = buildGibsCloudLayerConfigs(now());
      return sendJson(res, 200, {
        ok: true,
        provenance: 'LIVE_REMOTE_200',
        ...clouds,
      });
    }

    if (pathname === '/metar') {
      const data = await handleMetar(parsedUrl, currentEnv);
      return sendJson(res, 200, data);
    }

    if (pathname === '/hazards') {
      const data = await handleHazards(currentEnv);
      return sendJson(res, 200, data);
    }

    return sendJson(res, 404, {
      error: 'Weather endpoint not found',
      path: pathname,
    });
  };

  const gated = sameSiteGated(handler);
  gated.getNearestMetarStation = getNearestMetarStation;
  gated.findNearestGlobalMetar = findNearestGlobalMetar;
  gated.getNearbyWeatherHazards = getNearbyWeatherHazards;
  gated.refreshMetar = () =>
    handleMetar(new URL('http://127.0.0.1/metar'), env() || {});
  gated.getTileCacheSize = () => tileLru.size;
  return gated;
}
