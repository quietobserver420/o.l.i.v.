/**
 * Phase 3B.4.1-RC1 — Complete 84-Screenshot Forensic Polish & Worldwide Live
 * Weather Expansion Verification Suite
 * (`server/oliv/phase3b41Forensic84ScreenshotAndGlobalWeather.test.mjs`).
 *
 * Verifies all 4 Phase 3B.4.1 gate groups:
 *  1) Same-Origin Weather Tile Proxy (`nowCOAST` OGC GeoServer WMS `1.3.0`,
 *     verbatim hash-path RainViewer v2 color-2 `z<=7`, IEM NEXRAD/GOES, NASA
 *     GIBS `IMERG` & `VIIRS_NOAA21` with `0` retired `VIIRS_SNPP`, BoM `.loop.shtml`
 *     timestamped `.T.` `512x512` domes), Safe Independent-Provider Dual
 *     `Globe` + `Cesium3DTileset#imageryLayers` Drape with GPU `colorToAlpha`,
 *     Worldwide Antimeridian-Safe `bbox` METAR (`inHg -> hPa`, `VRB`, Open-Meteo
 *     `wind_speed_unit=kn` backfill), Global `ISIGMET` Polygons & Global `Omni-Probe`
 *  2) Intact Backend `/api/oliv/living-world/transit` + Frontend 3D Adelaide
 *     Metro Deduplication & ARTC Mainline Rail, Clutter-Free Highway/RF/METAR
 *     Labels, Strictly Isolated `Cell Towers` vs `Microwave Backhaul & SAGRN`
 *     Toggles (`7` P2P beams independent), AU BoM GIRO `cs <= 0 / null` Fix
 *     (`CB53N` over `GR13L`) & Full 3-Sublayer `Handset / SDR Link & Schumann ELF`
 *  3) Hormuz / UAE Mountain GNSS Circle-Spoofing & `>= 60 kt` / Heavy `> 32 kt`
 *     Quarantine into Anomaly Hunter Domain 3 (`AIS_GNSS_CIRCLE_SPOOF`),
 *     Continental Coastal AIS Auto-Snap + Silent `200 OK` Pan Fallback,
 *     `165 m` Deck-Trimmed Wakes, `> 55 kt`/Overland Wake Splits, Wide Offshore
 *     Holding-Turn Smoothing & 48-Pt `ArcType.NONE` Shortest-Arc WSPR Slerp
 *  4) Sticky UI Headers (`#oliv-crest-menu`, RF Monitor), Zero Tofu `▯` Glyphs
 *     (`108748`), Ghost-Free Field Manual (`108732`, `scrollTop === 0`, zero
 *     double bullets), `DATA LAYERS` Non-Wrapping Parentheticals + Preserved
 *     ASCII Titles + `"O.L.I.V. news"` + Synced `Active Only` Count, `485,368` B
 *     Sealed Seeds, Zero Stray Upstream Diffs, Production Cloud Run Route Parity
 *     & Headless Chrome `390x844` + `1440x900` E2E (`ciDistGuard`-wrapped).
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { rebrandText } from '../../src/oliv/boot.js';
import { OLIV_ICON_SVGS } from '../../src/oliv/domKit.mjs';
import { OLIV_DATA_LAYER_DEFINITIONS } from '../../src/oliv/layersMenuIntegration.mjs';
import { formatDeduplicatedTransitLabel } from '../../src/oliv/livingWorldLayer.mjs';
import {
  deduplicateRadarSites,
  formatMetarBadgeTexts,
  WEATHER_SAME_ORIGIN_PREFIX,
} from '../../src/oliv/realtimeWeatherLayer.mjs';
import {
  computeWsprSlerpArcCoords,
  DEFAULT_SCHUMANN_CHIMNEYS,
  formatRfTowerLabel,
} from '../../src/oliv/rfSpectrumLayer.mjs';
import {
  createAnomalyHunterScanner,
  detectAisSpoofing,
} from './anomalies/anomalyHunter.mjs';
import { shouldSkipMissingDistInCi } from './ciDistGuard.mjs';
import { createCloudRunServer } from './cloudrunServer.mjs';
import { createLivingWorldMiddleware } from './livingWorld/livingWorldRoutes.mjs';
import {
  buildMaritimeWakeSegments,
  MARITIME_TELEPORT_SPLIT_MAX_KT,
  smoothWaterSafeMaritimeSegment,
} from './maritimeFairways.mjs';
import { createOmniProbeMiddleware } from './omniProbeRoutes.mjs';
import {
  clearQuarantinedOverlandAisEvents,
  createOpenWatersVesselsMiddleware,
  evaluateAisKinematicSanity,
  getQuarantinedOverlandAisEvents,
  isDeepInlandGhostAis,
  normalizeOpenWatersFeature,
  normalizeOpenWatersPayload,
  resolveOpenWatersBboxes,
} from './openWatersAis.mjs';
import {
  createRfSpectrumMiddleware,
  parseKc2gGiroStations,
} from './rf/rfSpectrumStack.mjs';
import {
  BOM_RADIAL_RADARS,
  buildGibsCloudLayerConfigs,
  buildLibreWxrTileUrl,
  buildNowCoastWmsUrl,
  createRealtimeAuWeatherMiddleware,
  extractBomLoopTimestamps,
  normalizeMetarStationRows,
  normalizeWeatherHazards,
  NOWCOAST_RADAR_OWS_URL,
  NOWCOAST_SATELLITE_OWS_URL,
  parseAndSplitBbox,
  slippyTileToMercatorBbox,
  TRANSPARENT_1X1_PNG,
  TRANSPARENT_512X512_PNG,
} from './weather/realtimeAuWeather.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const SKIP_DIST_IN_CI = shouldSkipMissingDistInCi(DIST_DIR);

const EXPECTED_CORE_SEEDS = Object.freeze({
  'stage24_sealed_production_manifest.json': 47_943,
  'csep532_live_seed.json': 233_034,
  'sports_team_state_seed.json': 170_773,
  'csep532_infra_index.json': 33_618,
});

const ALLOWED_ROOT_SEAMS = new Set([
  '.github/workflows/ci.yml',
  '.github/workflows/upstream-sync.yml',
  'AGENTS.md',
  'Dockerfile.cloudrun',
  'build/allowedHosts.js',
  'scripts/pinokio-environment.mjs',
  'server/providers/gemini/request.js',
  'src/localRequestGate.mjs',
  'vite.config.js',
]);

function findChromeExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return null;
}

function invokeMiddleware(
  mw,
  { method = 'GET', url = '/', headers = {}, body = null } = {},
) {
  return new Promise((resolve, reject) => {
    const req = new EventEmitter();
    req.method = method;
    req.url = url;
    req.headers = { host: '127.0.0.1', ...headers };
    req.socket = { remoteAddress: '127.0.0.1' };
    req[Symbol.asyncIterator] = async function* () {
      if (body !== null) {
        yield Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'utf8');
      }
    };

    const resHeaders = {};
    const chunks = [];
    let statusCode = 200;
    const res = {
      writableEnded: false,
      setHeader(k, v) {
        resHeaders[String(k).toLowerCase()] = v;
      },
      getHeader(k) {
        return resHeaders[String(k).toLowerCase()];
      },
      writeHead(code, hdrs = {}) {
        statusCode = code;
        for (const [k, v] of Object.entries(hdrs)) {
          resHeaders[String(k).toLowerCase()] = v;
        }
      },
      write(chunk) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      },
      end(chunk) {
        if (chunk !== undefined) {
          chunks.push(
            Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)),
          );
        }
        res.writableEnded = true;
        const buf = Buffer.concat(chunks);
        resolve({
          statusCode,
          headers: resHeaders,
          body: buf,
          text: () => buf.toString('utf8'),
          json: () => JSON.parse(buf.toString('utf8')),
        });
      },
    };

    Promise.resolve(
      mw(req, res, () => {
        if (!res.writableEnded) {
          resolve({
            statusCode: 404,
            headers: resHeaders,
            body: Buffer.alloc(0),
            text: () => '',
            json: () => ({}),
          });
        }
      }),
    ).catch(reject);
  });
}

/* -------------------------------------------------------------------------- */
/*  Gate 1: Same-Origin Global Weather Proxy, Dual Drape, METAR/ISIGMET/Probe */
/* -------------------------------------------------------------------------- */
test('Phase 3B.4.1 Gate 1: Same-origin weather tile proxy (nowCOAST GeoServer WMS, verbatim RainViewer hash path, IMERG, VIIRS_NOAA21, BoM loop timestamps), dual 3D-Tiles drape, global antimeridian METAR (inHg->hPa, VRB, Open-Meteo kn), ISIGMET & global Omni-Probe', async () => {
  const prevStateless = process.env.OLIV_STATELESS_NO_CACHE;
  delete process.env.OLIV_STATELESS_NO_CACHE;
  try {
    // 1A. Zero retired nowCOAST ArcGIS / VIIRS_SNPP / RainViewer satellite.infrared references
    const wxServerSrc = readFileSync(
      path.join(REPO_ROOT, 'server/oliv/weather/realtimeAuWeather.mjs'),
      'utf8',
    );
    const wxClientSrc = readFileSync(
      path.join(REPO_ROOT, 'src/oliv/realtimeWeatherLayer.mjs'),
      'utf8',
    );
    const vitePluginSrc = readFileSync(
      path.join(REPO_ROOT, 'src/oliv/viteOlivPlugin.mjs'),
      'utf8',
    );
    assert.equal(wxServerSrc.includes('nowcoast.noaa.gov/arcgis'), false);
    assert.equal(wxServerSrc.includes('VIIRS_SNPP'), false);
    assert.equal(wxServerSrc.includes('rainviewer.com'), false);
    assert.equal(wxClientSrc.includes('reg.bom.gov.au'), false);
    assert.equal(wxClientSrc.includes('tilecache.rainviewer.com'), false);
    assert.equal(WEATHER_SAME_ORIGIN_PREFIX, '/api/oliv/weather/');

    // 1B. Slippy -> Web Mercator EPSG:3857 BBOX + nowCOAST OGC GeoServer WMS 1.3.0
    const bbox0 = slippyTileToMercatorBbox(0, 0, 0);
    assert.ok(Math.abs(bbox0.minX + 20037508.342789244) < 1e-3);
    assert.ok(Math.abs(bbox0.maxX - 20037508.342789244) < 1e-3);
    const wmsUrl = buildNowCoastWmsUrl(
      NOWCOAST_SATELLITE_OWS_URL,
      'global_longwave_imagery_mosaic',
      '',
      3,
      7,
      4,
    );
    assert.ok(
      wmsUrl.startsWith(
        'https://nowcoast.noaa.gov/geoserver/observations/satellite/ows?',
      ),
    );
    assert.ok(wmsUrl.includes('SERVICE=WMS'));
    assert.ok(wmsUrl.includes('VERSION=1.3.0'));
    assert.ok(wmsUrl.includes('CRS=EPSG%3A3857'));
    assert.ok(wmsUrl.includes('TRANSPARENT=true'));

    // Phase 3B.4.2: Watermark-free LibreWXR CC-BY-4.0 512px scheme 6 (z<=12)
    const lwUrl = buildLibreWxrTileUrl(
      'https://api.librewxr.net',
      '/v2/radar/abc123def456',
      5,
      28,
      19,
    );
    assert.equal(
      lwUrl,
      'https://api.librewxr.net/v2/radar/abc123def456/512/5/28/19/6/1_1.png',
    );
    assert.equal(lwUrl.includes('//v2/'), false);
    assert.equal(
      buildLibreWxrTileUrl(
        'https://api.librewxr.net',
        '/v2/radar/abc123def456',
        13,
        28,
        19,
      ),
      null,
      'LibreWXR radar must not serve z > 12',
    );

    // GIBS NOAA-21 VIIRS & IMERG configs
    const refNow = Date.UTC(2027, 0, 1, 14, 0, 0);
    const gibs = buildGibsCloudLayerConfigs(refNow);
    assert.equal(
      gibs.viirsTrueColor.id,
      'VIIRS_NOAA21_CorrectedReflectance_TrueColor',
    );
    assert.equal(gibs.viirsTrueColor.maximumLevel, 7);
    assert.equal(
      gibs.viirsTrueColor.proxyUrlTemplate,
      '/api/oliv/weather/tiles/viirs-truecolor/{z}/{x}/{y}',
    );
    assert.equal(gibs.imergPrecip.id, 'IMERG_Precipitation_Rate');
    assert.equal(gibs.imergPrecip.maximumLevel, 6);
    assert.equal(
      gibs.imergPrecip.proxyUrlTemplate,
      '/api/oliv/weather/tiles/imerg-precip/{z}/{x}/{y}',
    );
    assert.equal(
      gibs.globalIr.proxyUrlTemplate,
      '/api/oliv/weather/tiles/global-ir/{z}/{x}/{y}',
    );

    // BoM loop timestamp extraction + < 35 km radar site deduplication
    const bomStamps = extractBomLoopTimestamps(
      'theImageNames[0] = "/radar/IDR643.T.202701011350.png"; theImageNames[1] = "/radar/IDR643.T.202701011356.png";',
      'IDR643',
    );
    assert.deepEqual(bomStamps, ['202701011350', '202701011356']);
    assert.equal(bomStamps.at(-1), '202701011356');
    const deduped = deduplicateRadarSites(BOM_RADIAL_RADARS, 35);
    assert.equal(
      deduped.filter((d) => d.id === 'IDR643' || d.id === 'IDR642').length,
      1,
      'Co-located IDR643 & IDR642 (< 35 km apart) must deduplicate to 1 pin',
    );

    // 1C. End-to-end Same-Origin Weather Tile Proxy + BoM .png + Global METAR + ISIGMET
    const fetchedUrls = [];
    const fetchedHeaders = [];
    const wxMw = createRealtimeAuWeatherMiddleware({
      env: () => ({}),
      now: () => refNow,
      fetchImpl: async (url, init = {}) => {
        const href = String(url);
        fetchedUrls.push(href);
        fetchedHeaders.push({ url: href, headers: init?.headers || {} });

        if (href.startsWith(NOWCOAST_SATELLITE_OWS_URL)) {
          return new Response(TRANSPARENT_1X1_PNG, {
            status: 200,
            headers: { 'Content-Type': 'image/png' },
          });
        }
        if (href.startsWith(NOWCOAST_RADAR_OWS_URL)) {
          return new Response(TRANSPARENT_1X1_PNG, {
            status: 200,
            headers: { 'Content-Type': 'image/png' },
          });
        }
        if (href.includes('api.librewxr.net/v2/weather-maps.json')) {
          return Response.json({
            host: 'https://api.librewxr.net',
            radar: {
              past: [
                { time: 1798811100, path: '/v2/radar/oldhash' },
                { time: 1798811400, path: '/v2/radar/currenthash99' },
              ],
            },
          });
        }
        if (
          href ===
          'https://api.librewxr.net/v2/radar/currenthash99/512/5/28/19/6/1_1.png'
        ) {
          return new Response(TRANSPARENT_1X1_PNG, {
            status: 200,
            headers: { 'Content-Type': 'image/png' },
          });
        }
        if (
          href.includes(
            'VIIRS_NOAA21_CorrectedReflectance_TrueColor/default/2026-12-31/GoogleMapsCompatible_Level9/5/19/28.jpg',
          )
        ) {
          return new Response(Buffer.from([0xff, 0xd8, 0xff, 0xd9]), {
            status: 200,
            headers: { 'Content-Type': 'image/jpeg' },
          });
        }
        if (
          href.includes(
            'IMERG_Precipitation_Rate/default/default/GoogleMapsCompatible_Level6/4/9/14.png',
          )
        ) {
          return new Response(TRANSPARENT_1X1_PNG, {
            status: 200,
            headers: { 'Content-Type': 'image/png' },
          });
        }
        if (href.includes('reg.bom.gov.au/products/IDR643.loop.shtml')) {
          return new Response(
            'theImageNames[0] = "/radar/IDR643.T.202701011355.png";',
            { status: 200, headers: { 'Content-Type': 'text/html' } },
          );
        }
        if (
          href.includes('reg.bom.gov.au/radar/IDR643.T.202701011355.png')
        ) {
          return new Response(TRANSPARENT_512X512_PNG, {
            status: 200,
            headers: { 'Content-Type': 'image/png' },
          });
        }
        if (href.includes('aviationweather.gov/api/data/metar')) {
          return Response.json([
            {
              icaoId: 'KJFK',
              name: 'New York JFK',
              lat: 40.6413,
              lon: -73.7781,
              temp: 4,
              altim: 29.92, // US inHg -> must convert to 1013.2 hPa!
              wdir: 'VRB',
              wspd: 6,
            },
            {
              icaoId: 'YPAD',
              name: 'Adelaide Airport',
              lat: -34.945,
              lon: 138.5306,
              temp: 22,
              altim: 1021.1,
              wdir: 190,
              wspd: 11,
            },
            {
              icaoId: 'EGLL',
              name: 'London Heathrow',
              lat: 51.47,
              lon: -0.4543,
              temp: 9,
              altim: 1015.4,
              wdir: 250,
              wspd: 14,
            },
            {
              icaoId: 'RJTT',
              name: 'Tokyo Haneda',
              lat: 35.5494,
              lon: 139.7798,
              temp: 11,
              altim: 1019.0,
              wdir: 340,
              wspd: 9,
            },
          ]);
        }
        if (href.includes('api.open-meteo.com/v1/forecast')) {
          // Verify wind_speed_unit=kn is sent and handle single-object OR array response
          assert.ok(href.includes('wind_speed_unit=kn'));
          const lats = new URL(href).searchParams.get('latitude').split(',');
          if (lats.length === 1) {
            return Response.json({
              latitude: Number(lats[0]),
              longitude: Number(new URL(href).searchParams.get('longitude')),
              current: {
                temperature_2m: 14.2,
                pressure_msl: 1016.5,
                wind_speed_10m: 8.5,
                wind_direction_10m: 220,
                precipitation: 0.4,
                cloud_cover: 65,
                weather_code: 61,
              },
            });
          }
          return Response.json(
            lats.map((latStr) => ({
              latitude: Number(latStr),
              current: {
                temperature_2m: 21.4,
                pressure_msl: 1020.4,
                wind_speed_10m: 9.2,
                wind_direction_10m: 185,
                precipitation: 0,
                cloud_cover: 20,
                weather_code: 1,
              },
            })),
          );
        }
        if (href.includes('aviationweather.gov/api/data/isigmet')) {
          return Response.json([
            {
              icaoId: 'EGTT',
              hazard: 'TS',
              qualifier: 'EMBD',
              coords: [
                { lat: 51.0, lon: -1.2 },
                { lat: 52.0, lon: -1.2 },
                { lat: 52.0, lon: 0.5 },
                { lat: 51.0, lon: 0.5 },
              ],
            },
          ]);
        }
        if (href.includes('aviationweather.gov/api/data/airsigmet')) {
          return new Response(null, { status: 204 });
        }
        return new Response('', { status: 404 });
      },
    });

    // Global IR tile -> nowCOAST OGC GeoServer
    const irTile = await invokeMiddleware(wxMw, {
      url: '/tiles/global-ir/3/7/4',
    });
    assert.equal(irTile.statusCode, 200);
    assert.equal(irTile.headers['content-type'], 'image/png');
    assert.ok(
      fetchedUrls.some((u) => u.startsWith(NOWCOAST_SATELLITE_OWS_URL)),
      'global-ir must query NOAA nowCOAST OGC GeoServer satellite OWS',
    );

    // VIIRS NOAA-21 tile -> NASA GIBS {z}/{y}/{x} (y=19 BEFORE x=28!)
    const viirsTile = await invokeMiddleware(wxMw, {
      url: '/tiles/viirs-truecolor/5/28/19',
    });
    assert.equal(viirsTile.statusCode, 200);
    assert.ok(
      fetchedUrls.some((u) =>
        u.includes('VIIRS_NOAA21_CorrectedReflectance_TrueColor/default/2026-12-31/GoogleMapsCompatible_Level9/5/19/28.jpg'),
      ),
      'viirs-truecolor must translate {z}/{x}/{y} to GIBS {z}/{y}/{x} with NOAA-21',
    );

    // IMERG 30-min precip tile -> NASA GIBS {z}/{y}/{x} (y=9 BEFORE x=14!)
    const imergTile = await invokeMiddleware(wxMw, {
      url: '/tiles/imerg-precip/4/14/9',
    });
    assert.equal(imergTile.statusCode, 200);
    assert.ok(
      fetchedUrls.some((u) =>
        u.includes('IMERG_Precipitation_Rate/default/default/GoogleMapsCompatible_Level6/4/9/14.png'),
      ),
    );

    // Global Radar z=5 -> LibreWXR CC-BY-4.0 512px scheme=6 (0 RainViewer)
    const lwTile = await invokeMiddleware(wxMw, {
      url: '/tiles/global-radar/5/28/19',
    });
    assert.equal(lwTile.statusCode, 200);
    assert.ok(
      fetchedUrls.some(
        (u) =>
          u ===
          'https://api.librewxr.net/v2/radar/currenthash99/512/5/28/19/6/1_1.png',
      ),
      'global-radar must use LibreWXR verbatim frame.path + 512px scheme 6',
    );

    // Global Radar z=8 over US -> nowCOAST GeoServer weather_radar/ows
    const hiResRadarTile = await invokeMiddleware(wxMw, {
      url: '/tiles/global-radar/8/70/96',
    });
    assert.equal(hiResRadarTile.statusCode, 200);
    assert.ok(
      fetchedUrls.some((u) => u.startsWith(NOWCOAST_RADAR_OWS_URL)),
      'global-radar z=8..9 over North America must query NOAA nowCOAST weather_radar/ows',
    );

    // BoM single-site .png proxy via .loop.shtml timestamp + Referer header
    const bomImg = await invokeMiddleware(wxMw, {
      url: '/bom-radar/IDR643.png',
    });
    assert.equal(bomImg.statusCode, 200);
    assert.equal(bomImg.headers['content-type'], 'image/png');
    assert.equal(bomImg.headers['x-oliv-bom-timestamp'], '202701011355');
    const bomReq = fetchedHeaders.find((f) =>
      f.url.includes('reg.bom.gov.au/radar/IDR643.T.202701011355.png'),
    );
    assert.equal(bomReq?.headers?.Referer, 'https://reg.bom.gov.au/');

    // Missing upstream tile -> 200 OK valid transparent PNG fallback (never 404/500)
    const missBom = await invokeMiddleware(wxMw, {
      url: '/bom-radar/IDR023.png',
    });
    assert.equal(missBom.statusCode, 200);
    assert.equal(missBom.headers['content-type'], 'image/png');
    assert.equal(missBom.body.subarray(0, 4).toString('hex'), '89504e47');

    // /bom-radar metadata strictly points browser to same-origin /api/oliv/weather/...
    const bomMeta = await invokeMiddleware(wxMw, { url: '/bom-radar' });
    const bomJson = bomMeta.json();
    assert.ok(
      bomJson.domes.every((d) =>
        d.frameUrl.startsWith('/api/oliv/weather/bom-radar/'),
      ),
    );
    assert.equal(
      bomJson.rainViewer.tileUrlTemplate,
      '/api/oliv/weather/tiles/global-radar/{z}/{x}/{y}',
    );

    // 1D. Antimeridian bbox split, inHg -> hPa conversion, VRB wind & Open-Meteo backfill
    const splitBoxes = parseAndSplitBbox('-45,170,-10,-170');
    assert.equal(splitBoxes.boxes.length, 2);
    assert.deepEqual(splitBoxes.boxes[0], {
      minLat: -45,
      minLon: 170,
      maxLat: -10,
      maxLon: 180,
    });
    assert.deepEqual(splitBoxes.boxes[1], {
      minLat: -45,
      minLon: -180,
      maxLat: -10,
      maxLon: -170,
    });

    const normMetars = normalizeMetarStationRows([
      {
        icaoId: 'KJFK',
        lat: 40.6413,
        lon: -73.7781,
        temp: 4,
        altim: 29.92,
        wdir: 'VRB',
        wspd: 6,
      },
    ]);
    assert.equal(normMetars[0].qnhHpa, 1013.2);
    assert.equal(normMetars[0].wdirRaw, 'VRB');
    assert.equal(normMetars[0].windLabel, 'VRB/6kt');
    const badge = formatMetarBadgeTexts(normMetars[0]);
    assert.equal(badge.macroLabel, 'KJFK 4°C · 1013 hPa');
    assert.equal(badge.localLabel.includes('VRB/6kt'), true);
    assert.equal(badge.localLabel.includes('NaN'), false);

    const metarRes = await invokeMiddleware(wxMw, { url: '/metar' });
    const metarJson = metarRes.json();
    assert.equal(metarJson.provenance, 'LIVE_REMOTE_200');
    const jfk = metarJson.stations.find((s) => s.icaoId === 'KJFK');
    assert.equal(jfk?.qnhHpa, 1013.2);
    assert.equal(jfk?.wdirRaw, 'VRB');
    const yped = metarJson.stations.find((s) => s.icaoId === 'YPED');
    assert.ok(
      yped && Number.isFinite(yped.qnhHpa),
      'Quiet YPED airfield must be backfilled via Open-Meteo while preserving LIVE_REMOTE_200',
    );

    // Global ISIGMET / AIRSIGMET hazards (204-safe)
    const hazRes = await invokeMiddleware(wxMw, { url: '/hazards' });
    assert.equal(hazRes.statusCode, 200);
    const hazJson = hazRes.json();
    assert.equal(hazJson.hazards.length, 1);
    assert.equal(hazJson.hazards[0].hazard, 'TS');
    assert.equal(hazJson.hazards[0].ring.length, 4);
    assert.deepEqual(
      normalizeWeatherHazards([{ coords: [{ lat: 1, lon: 2 }] }]),
      [],
      'Polygons with < 3 points must be filtered out',
    );

    // 1E. Global Omni-Probe weather anywhere on Earth (London, Tokyo, New York)
    const probeMw = createOmniProbeMiddleware({
      env: () => ({}),
      fetchImpl: async (url) => {
        const href = String(url);
        if (href.includes('open-meteo.com/v1/elevation')) {
          return Response.json({ elevation: [24] });
        }
        if (href.includes('open-meteo.com/v1/forecast')) {
          return Response.json({
            current: {
              temperature_2m: 12.5,
              pressure_msl: 1014.8,
              wind_speed_10m: 11.3,
              wind_direction_10m: 245,
              precipitation: 0.2,
              cloud_cover: 72,
              weather_code: 3,
            },
          });
        }
        return new Response('', { status: 404 });
      },
      findNearestGlobalMetar: (lat, lon) =>
        wxMw.findNearestGlobalMetar(lat, lon),
      getNearbyWeatherHazards: (lat, lon) =>
        wxMw.getNearbyWeatherHazards(lat, lon),
    });

    for (const [city, lat, lon, expectedIcao] of [
      ['London', 51.5074, -0.1278, 'EGLL'],
      ['Tokyo', 35.6762, 139.6503, 'RJTT'],
      ['New York', 40.7128, -74.006, 'KJFK'],
    ]) {
      const pRes = await invokeMiddleware(probeMw, {
        url: `/?lat=${lat}&lon=${lon}`,
      });
      assert.equal(pRes.statusCode, 200, `${city} Omni-Probe must return 200`);
      const pJson = pRes.json();
      assert.ok(
        Number.isFinite(pJson.atmosphere?.qnhPressureHpa),
        `${city} Omni-Probe must return live QNH hPa`,
      );
      assert.ok(
        Number.isFinite(pJson.atmosphere?.temperatureC),
        `${city} Omni-Probe must return live temperatureC`,
      );
      assert.ok(
        Number.isFinite(pJson.atmosphere?.cloudCoverPct),
        `${city} Omni-Probe must return live cloudCoverPct`,
      );
      assert.equal(
        pJson.atmosphere?.metarStation?.icaoId,
        expectedIcao,
        `${city} Omni-Probe must attach nearest global METAR ${expectedIcao}`,
      );
      if (city === 'London') {
        assert.ok(
          pJson.atmosphere.hazards.length >= 1,
          'London Omni-Probe must surface nearby active ISIGMET hazard',
        );
      }
    }

    // 1F. Static & behavioral guard: Dual Globe + Cesium3DTileset independent-provider drape + Worker cloudAlphaShade + 350km radar hide + [22, vw-22] clamp
    assert.ok(vitePluginSrc.includes('createIndependentProvider'));
    assert.ok(vitePluginSrc.includes('tileWidth: Number(cfg.tileWidth) || 512'));
    assert.ok(
      vitePluginSrc.includes('tileHeight: Number(cfg.tileHeight) || 512'),
    );
    assert.ok(vitePluginSrc.includes('cloudAlphaShade'));
    assert.ok(vitePluginSrc.includes('primitiveAdded'));
    assert.ok(vitePluginSrc.includes('isDestroyed'));
    assert.ok(vitePluginSrc.includes('350_000'));
    assert.ok(vitePluginSrc.includes('declutterPhase3b4Labels'));
  } finally {
    if (prevStateless === undefined) delete process.env.OLIV_STATELESS_NO_CACHE;
    else process.env.OLIV_STATELESS_NO_CACHE = prevStateless;
  }
});

/* -------------------------------------------------------------------------- */
/*  Gate 2: Transit Dedup, Highway Cleanup, Isolated RF Toggles & AU GIRO Fix */
/* -------------------------------------------------------------------------- */
test('Phase 3B.4.1 Gate 2: Intact /transit API (single-token labels, ARTC mainline rail, titled highwayFlow), 3D metro dedup, strict Cell vs Microwave toggle isolation (7 P2P beams), AU GIRO cs<=0/null fix & 3-sublayer Handset/GIRO/Schumann', async () => {
  const prevStateless = process.env.OLIV_STATELESS_NO_CACHE;
  delete process.env.OLIV_STATELESS_NO_CACHE;
  try {
    // 2A. Backend /api/oliv/living-world/transit preserves vehicles, deduplicates 254 254 / GLNELG GLNELG, adds ARTC mainlineRail & titled highwayFlow
    assert.equal(
      formatDeduplicatedTransitLabel({ routeId: '254', label: '254' }),
      '254',
    );
    assert.equal(
      formatDeduplicatedTransitLabel({ routeId: 'GLNELG', label: 'GLNELG GLNELG' }),
      'GLNELG',
    );

    const lwMw = createLivingWorldMiddleware({
      env: () => ({}),
      fetchImpl: async (url) => {
        const href = String(url);
        if (href.includes('vehicle_positions/debug')) {
          return new Response(
            [
              'entity {',
              '  id: "veh-254"',
              '  vehicle {',
              '    trip { route_id: "254" }',
              '    vehicle { id: "B254" label: "254 254" }',
              '    position { latitude: -34.9285 longitude: 138.6007 speed: 12.0 }',
              '  }',
              '}',
              'entity {',
              '  id: "veh-glnelg"',
              '  vehicle {',
              '    trip { route_id: "GLNELG" }',
              '    vehicle { id: "T101" label: "GLNELG GLNELG" }',
              '    position { latitude: -34.95 longitude: 138.55 speed: 11.0 }',
              '  }',
              '}',
            ].join('\n'),
            { status: 200 },
          );
        }
        if (href.includes('ELEC_NEM_SUMMARY')) {
          return Response.json({
            ELEC_NEM_SUMMARY: [
              {
                REGIONID: 'SA1',
                TOTALDEMAND: 1412.5,
                PRICE: 78.4,
                NETINTERCHANGE: -120.2,
                SETTLEMENTDATE: '2027-01-01T14:00:00Z',
              },
            ],
          });
        }
        return new Response('', { status: 404 });
      },
    });

    const transitRes = await invokeMiddleware(lwMw, { url: '/transit' });
    assert.equal(transitRes.statusCode, 200);
    const transitJson = transitRes.json();
    assert.equal(transitJson.vehicles.length, 2);
    assert.equal(transitJson.vehicles[0].label, '254');
    assert.equal(transitJson.vehicles[1].label, 'GLNELG');
    assert.ok(
      Array.isArray(transitJson.mainlineRail?.consists) &&
        transitJson.mainlineRail.consists.length >= 3,
      'Backend /transit must serve ARTC standard-gauge mainlineRail consists',
    );
    assert.ok(
      Array.isArray(transitJson.highwayFlow) &&
        transitJson.highwayFlow.some((v) => v.title === 'A1 Port Wakefield Hwy'),
      'Backend /transit must serve human-titled highwayFlow entries',
    );

    const gridRes = await invokeMiddleware(lwMw, { url: '/grid-sa1' });
    assert.equal(gridRes.statusCode, 200);
    const gridJson = gridRes.json();
    assert.equal(gridJson.provenance, 'LIVE_REMOTE_200');
    assert.equal(gridJson.sa1.totalDemandMw, 1412.5);

    // Verify livingWorldLayer.mjs strips permanent kebab-case highway labels and delegates urban Adelaide Metro to stock 3D Transit/Rail
    const lwClientSrc = readFileSync(
      path.join(REPO_ROOT, 'src/oliv/livingWorldLayer.mjs'),
      'utf8',
    );
    assert.ok(lwClientSrc.includes('hasStock3dTransitAvailable'));
    assert.ok(lwClientSrc.includes('syncStockTransitAndRailLayers'));
    assert.equal(lwClientSrc.includes('a1-port-wakefield '), false);

    // 2B. AU BoM GIRO Fix (`cs <= 0 / null` Australian sounders outrank GR13L while cs=1..49 still rejected)
    const parsedGiro = parseKc2gGiroStations(
      [
        {
          station: {
            code: 'GR13L',
            name: 'Grahamstown',
            latitude: -33.3,
            longitude: 26.5,
          },
          fof2: 8.2,
          mufd: 24.5,
          cs: 85,
          time: '2027-01-01T13:55:00Z',
        },
        {
          station: {
            code: 'CB53N',
            name: 'Canberra',
            latitude: -35.32,
            longitude: 149.0,
          },
          fof2: 7.4,
          mufd: 23.1,
          cs: -1, // AU BoM ASWFC sounder reports cs: -1
          time: '2027-01-01T13:54:00Z',
        },
        {
          station: {
            code: 'LM42B',
            name: 'Learmonth',
            latitude: -21.8,
            longitude: 114.1,
          },
          fof2: 9.1,
          mufd: 27.2,
          cs: null,
          time: '2027-01-01T13:52:00Z',
        },
        {
          station: {
            code: 'BAD99',
            name: 'Low Confidence',
            latitude: -34.5,
            longitude: 138.5,
          },
          fof2: 6.0,
          mufd: 18.0,
          cs: 25, // Poor ARTIST confidence 1..49 MUST still be rejected
          time: '2027-01-01T13:55:00Z',
        },
      ],
      {
        observerLat: -34.4385,
        observerLon: 138.5117,
        nowMs: Date.UTC(2027, 0, 1, 14, 0, 0),
      },
    );
    assert.equal(
      parsedGiro.nearestStation?.code,
      'CB53N',
      'Australian BoM CB53N (cs=-1) must outrank South African GR13L',
    );
    assert.equal(
      parsedGiro.nearestStation?.displayLabel,
      'CB53N Canberra · foF2 7.4 MHz',
    );
    assert.equal(
      parsedGiro.stations.find((s) => s.code === 'BAD99')?.highConfidence,
      false,
      'Low ARTIST confidence cs=25 must remain flagged highConfidence=false while CB53N wins nearestStation',
    );
    assert.equal(
      parsedGiro.stations.some((s) => s.code === 'LM42B'),
      true,
      'Australian BoM LM42B (cs=null) must be accepted',
    );

    // 2C. Strictly isolated RF labels & Cell vs Microwave toggle logic
    assert.equal(
      formatRfTowerLabel({
        category: 'sagrn',
        carrier: 'SAGRN 400M',
        name: 'SAGRN 400MHz Mallala',
      }),
      'SAGRN 400 MHz · Mallala',
    );
    assert.equal(DEFAULT_SCHUMANN_CHIMNEYS.length, 4); // 3 tropical chimneys + Cumiana ELF

    // Verify RF backend returns full ACMA seed with 7 paired 6-23 GHz P2P links
    const rfMw = createRfSpectrumMiddleware({
      env: () => ({}),
      fetchImpl: async () => new Response('', { status: 404 }),
    });
    const txRes = await invokeMiddleware(rfMw, {
      url: '/transmitters?bbox=-36.5,136.5,-32.5,140.5',
    });
    assert.equal(txRes.statusCode, 200);
    const txJson = txRes.json();
    assert.equal(txJson.p2pMicrowaveLinks.length, 7);

    // Verify rfSpectrumLayer.mjs strictly isolates Cell vs Microwave and auto-hydrates Handset/GIRO/Schumann
    const rfClientSrc = readFileSync(
      path.join(REPO_ROOT, 'src/oliv/rfSpectrumLayer.mjs'),
      'utf8',
    );
    assert.ok(rfClientSrc.includes('siteById'));
    assert.ok(rfClientSrc.includes('siteByName'));
    assert.ok(rfClientSrc.includes('labelMaxCameraAltM: 18_000'));
    assert.ok(rfClientSrc.includes('labelMaxDistM: 35_000'));
    assert.ok(rfClientSrc.includes('schumannChimneys'));
    assert.ok(
      rfClientSrc.includes('simulateMallalaHandsetLock({ enableInfra: false })'),
    );
  } finally {
    if (prevStateless === undefined) delete process.env.OLIV_STATELESS_NO_CACHE;
    else process.env.OLIV_STATELESS_NO_CACHE = prevStateless;
  }
});

/* -------------------------------------------------------------------------- */
/*  Gate 3: Hormuz Spoof Quarantine, Coastal AIS Snap, Wakes & 48-Pt WSPR     */
/* -------------------------------------------------------------------------- */
test('Phase 3B.4.1 Gate 3: Hormuz mountain spoof & >=60kt / >32kt quarantine into Anomaly Hunter Domain 3, coastal continental AIS snap + 200 OK pan fallback, >55kt/overland wake split, offshore holding smoothing & 48-pt ArcType.NONE WSPR slerp', async () => {
  const prevStateless = process.env.OLIV_STATELESS_NO_CACHE;
  delete process.env.OLIV_STATELESS_NO_CACHE;
  clearQuarantinedOverlandAisEvents();
  try {
    // 3A. UAE / Strait of Hormuz mountain polygon quarantines overland spoofs while keeping Gulf/Hormuz/Fujairah anchorages open
    assert.equal(isDeepInlandGhostAis(25.3, 56.1), true); // Hajar Mountains spoof ring
    assert.equal(isDeepInlandGhostAis(26.4, 56.4), false); // Strait of Hormuz open water
    assert.equal(isDeepInlandGhostAis(25.15, 56.42), false); // Fujairah anchorage water
    assert.equal(isDeepInlandGhostAis(25.27, 55.28), false); // Dubai port water

    // Vessel-class kinematic sanity: tanker >32kt & non-SAR >=60kt flagged; SAR aircraft 111xxxxxx allowed
    const sadahEval = evaluateAisKinematicSanity({
      mmsi: '636018111',
      name: 'SADAH SILVER',
      type: '80',
      speed: 38.8,
    });
    assert.equal(sadahEval.spoofed, true);
    assert.equal(sadahEval.reason, 'AIS_GNSS_CIRCLE_SPOOF');

    const plutoRow = normalizeOpenWatersFeature({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [138.45, -34.85] },
      properties: {
        mmsi: '503888111',
        name: 'PLUTO',
        ship_type: 37,
        sog: 100.0,
      },
    });
    assert.equal(plutoRow.speed, null);
    assert.equal(plutoRow.sog, null);
    assert.equal(plutoRow.kinematic_spoof, true);
    assert.equal(plutoRow.spoof_reason, 'AIS_GNSS_CIRCLE_SPOOF');

    const sarRow = normalizeOpenWatersFeature({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [138.45, -34.85] },
      properties: {
        mmsi: '111503001',
        name: 'RESCUE 51',
        sog: 98.0,
      },
    });
    assert.equal(sarRow.speed, 98.0);
    assert.equal(sarRow.kinematic_spoof, undefined);

    // Payload normalization quarantines UAE mountain tanker AND logs coastal 100kt glitch to Domain 3
    const norm = normalizeOpenWatersPayload({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [56.1, 25.3] },
          properties: {
            mmsi: '636018111',
            name: 'SADAH SILVER',
            ship_type: 80,
            sog: 38.8,
          },
        },
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [56.42, 25.15] },
          properties: {
            mmsi: '470999111',
            name: 'PLUTO',
            ship_type: 37,
            sog: 100.0,
          },
        },
      ],
    });
    assert.equal(norm.quarantinedCount, 1);
    assert.equal(norm.kinematicSpoofCount, 1);
    assert.equal(
      norm.rows.some((r) => r.name === 'SADAH SILVER'),
      false,
      'Overland UAE mountain tanker must be excluded from /api/vessels',
    );
    const plutoInPayload = norm.rows.find((r) => r.name === 'PLUTO');
    assert.equal(plutoInPayload?.speed, null);

    const qEvents = getQuarantinedOverlandAisEvents();
    assert.ok(
      qEvents.some(
        (e) =>
          e.name === 'SADAH SILVER' &&
          e.tag === 'AIS_GNSS_CIRCLE_SPOOF' &&
          e.reason === 'AIS_GNSS_CIRCLE_SPOOF',
      ),
    );
    assert.ok(
      qEvents.some(
        (e) => e.name === 'PLUTO' && e.tag === 'AIS_GNSS_CIRCLE_SPOOF',
      ),
    );

    const scanner = createAnomalyHunterScanner({
      env: () => ({}),
      fetchImpl: async () =>
        new Response(JSON.stringify({}), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    });
    const scanRes = await scanner.scan({ forceRefresh: true });
    const feed09 = scanRes.feeds.find(
      (f) => f.id === 'feed_09_sar_rfi_gnss_jamming',
    );
    assert.ok(feed09.circleSpoofCount >= 2);
    assert.ok(
      feed09.aisSpoofAlerts.some(
        (a) =>
          a.name === 'SADAH SILVER' &&
          a.reasons.includes('AIS_GNSS_CIRCLE_SPOOF'),
      ),
    );
    const directSpoof = detectAisSpoofing([
      {
        mmsi: '636018111',
        name: 'SADAH SILVER',
        type: '80',
        lat: 25.3,
        lon: 56.1,
        speed: 38.8,
      },
    ]);
    assert.ok(directSpoof[0].reasons.includes('AIS_GNSS_CIRCLE_SPOOF'));

    // 3B. Wake splitting across overland UAE mountain jump and >55kt teleport + offshore holding smoothing
    assert.equal(MARITIME_TELEPORT_SPLIT_MAX_KT, 55);
    const desertJumpWake = buildMaritimeWakeSegments(
      [
        { t: 1000, lat: 25.3, lon: 55.1 }, // Persian Gulf water (~10 kt leg)
        { t: 1300, lat: 25.3, lon: 55.115 }, // Persian Gulf water
        { t: 1360, lat: 25.3, lon: 56.45 }, // Teleported across Hajar Mountains into Gulf of Oman (> 55 kt & crosses UAE mountains!)
        { t: 1660, lat: 25.29, lon: 56.462 }, // Gulf of Oman water (~10 kt leg)
      ],
      { isOverlandPoint: isDeepInlandGhostAis },
    );
    assert.ok(
      desertJumpWake.splitCount >= 1 &&
        (desertJumpWake.teleportSplitCount >= 1 ||
          desertJumpWake.overlandTeleportSplitCount >= 1),
      'Hormuz cross-mountain / >55kt teleport must split wake cleanly',
    );
    assert.equal(desertJumpWake.segments.length, 2);

    // Wide offshore holding turn (140 deg on >250m legs in open Southern Ocean like MARI JONE) receives Catmull-Rom smoothing
    const holdingSmooth = smoothWaterSafeMaritimeSegment([
      { t: 100, lat: -37.5, lon: 137.0 },
      { t: 200, lat: -37.52, lon: 137.0 },
      { t: 300, lat: -37.505, lon: 137.012 }, // ~140° wide open-water holding turn
      { t: 400, lat: -37.49, lon: 137.024 },
    ]);
    assert.ok(
      holdingSmooth.smoothedTurnCount >= 1,
      'Wide offshore holding turn (<= 155 deg) must be Catmull-Rom smoothed',
    );

    // Continental outback-to-coast AIS auto-snap & silent 200 OK pan fallback on AbortError
    const continentalSnap = resolveOpenWatersBboxes(
      new URLSearchParams('bbox=-45,112,-10,155'),
    );
    assert.equal(continentalSnap.coastalSnapped, true);
    assert.ok(continentalSnap.coastalCorridors.includes('sa_gulfs'));
    assert.ok(continentalSnap.coastalCorridors.includes('bass_strait'));
    assert.ok(continentalSnap.coastalCorridors.includes('sydney_brisbane'));

    const inlandCenterSnap = resolveOpenWatersBboxes(
      new URLSearchParams('lat=-25&lon=134&radius_km=800'),
    );
    assert.equal(inlandCenterSnap.coastalSnapped, true);

    const vesselsMw = createOpenWatersVesselsMiddleware({
      env: () => ({}),
      fetchImpl: async () => {
        const err = new Error('The operation was aborted');
        err.name = 'AbortError';
        throw err;
      },
    });
    vesselsMw.seedWarmStore([
      {
        mmsi: '503111001',
        name: 'PORT ADELAIDE BULKER',
        lat: -34.82,
        lon: 138.45,
        speed: 11.2,
        last_position_epoch: Math.floor(Date.now() / 1000) - 30,
      },
      {
        mmsi: '503111002',
        name: 'BASS STRAIT RO-RO',
        lat: -39.5,
        lon: 145.5,
        speed: 17.5,
        last_position_epoch: Math.floor(Date.now() / 1000) - 25,
      },
    ]);
    const panRes = await invokeMiddleware(vesselsMw, {
      url: '/api/vessels?bbox=-45,112,-10,155',
    });
    assert.equal(panRes.statusCode, 200);
    const panJson = panRes.json();
    assert.equal(
      panJson.rows.length,
      2,
      'Continental view over inland Australia must return coastal warm-store hulls with HTTP 200 even on upstream AbortError',
    );

    // 3C. 48-point 3D unit-vector shortest-arc WSPR slerp across Pacific (0 backwards Indian Ocean wrap belts!)
    const slerpPts = computeWsprSlerpArcCoords(
      -34.4385,
      138.5117, // VK5 Adelaide
      33.9425,
      -118.4081, // W6 Los Angeles
      48,
      280_000,
    );
    assert.equal(slerpPts.length, 49); // 0..48 inclusive
    const midPt = slerpPts[24];
    assert.ok(
      midPt.altM > 260_000 && midPt.altM <= 280_500,
      `WSPR F2 apex must reach ~280 km (got ${midPt.altM})`,
    );
    const wrappedBackwards = slerpPts.some(
      (pt) => pt.lon > 10 && pt.lon < 110,
    );
    assert.equal(
      wrappedBackwards,
      false,
      'AU -> US WSPR shortest-arc slerp must cross the Pacific (never backwards across Indian Ocean/Africa)',
    );

    const vitePluginSrc = readFileSync(
      path.join(REPO_ROOT, 'src/oliv/viteOlivPlugin.mjs'),
      'utf8',
    );
    assert.ok(vitePluginSrc.includes('ArcType.NONE'));
    assert.ok(vitePluginSrc.includes('85_000'));
    assert.ok(vitePluginSrc.includes('165')); // 165m drifting wake deck clearance
  } finally {
    clearQuarantinedOverlandAisEvents();
    if (prevStateless === undefined) delete process.env.OLIV_STATELESS_NO_CACHE;
    else process.env.OLIV_STATELESS_NO_CACHE = prevStateless;
  }
});

/* -------------------------------------------------------------------------- */
/*  Gate 4: Seeds, Isolation, Sticky UI, Zero Tofu & Headless Chrome E2E      */
/* -------------------------------------------------------------------------- */
test('Phase 3B.4.1 Gate 4A: 4 sealed core Chronos seeds untouched (485,368 B), zero stray upstream diffs outside 9 Root Seams, zero tofu/Material glyphs in src/oliv/, O.L.I.V. news rebrand & MASTER_PLAN_V3_4.md synced', () => {
  // 4A. Core Chronos seeds exact byte check
  let totalBytes = 0;
  for (const [file, expectedBytes] of Object.entries(EXPECTED_CORE_SEEDS)) {
    const p = path.join(REPO_ROOT, 'server/oliv/ophis/data', file);
    assert.equal(statSync(p).size, expectedBytes, `${file} byte size drift`);
    totalBytes += expectedBytes;
  }
  assert.equal(totalBytes, 485_368);

  // 4B. Zero stray tracked upstream edits vs bf12785e1 outside 9 audited Root Seams
  const diffOut = execFileSync(
    'git',
    ['diff', '--name-only', 'bf12785e1'],
    { cwd: REPO_ROOT, encoding: 'utf8' },
  ).trim();
  const stray = diffOut
    .split('\n')
    .filter(Boolean)
    .filter(
      (f) =>
        !f.startsWith('src/oliv/') &&
        !f.startsWith('server/oliv/') &&
        !f.startsWith('public/oliv/') &&
        !ALLOWED_ROOT_SEAMS.has(f),
    );
  assert.deepEqual(
    stray,
    [],
    `Stray edits outside O.L.I.V. namespaces & 9 Root Seams: ${stray.join(', ')}`,
  );

  // 4C. Zero material-symbols* classes or U+24D8 circled-i runtime strings in src/oliv/
  const walkOliv = (dir) => {
    const out = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walkOliv(full));
      else if (/\.(m?js)$/.test(entry.name) && !entry.name.endsWith('.test.mjs')) {
        out.push(full);
      }
    }
    return out;
  };
  for (const file of walkOliv(path.join(REPO_ROOT, 'src/oliv'))) {
    const src = readFileSync(file, 'utf8');
    assert.equal(
      src.includes('material-symbols'),
      false,
      `${file} must not reference material-symbols`,
    );
    assert.equal(
      /textContent\s*=\s*['"]ⓘ['"]/.test(src),
      false,
      `${file} must not assign raw circled-i tofu glyph`,
    );
  }
  assert.ok(OLIV_ICON_SVGS.info.startsWith('<svg '));

  // 4D. O.L.I.V. news rebrand & shortened AvioADSB subtitle + exact ASCII layer titles
  assert.equal(rebrandText('GEV news briefing'), 'O.L.I.V. news briefing');
  const airLayer = OLIV_DATA_LAYER_DEFINITIONS.find(
    (d) => d.id === 'oliv-regional-air-acars',
  );
  assert.equal(airLayer?.meta, 'Multi-Hub · Data: AvioADSB (CC BY-NC 4.0)');
  assert.equal(
    OLIV_DATA_LAYER_DEFINITIONS.find((d) => d.id === 'oliv-bom-rain-radar')
      ?.title,
    'BoM High-Zoom Rain Radar (5-6m)',
  );
  assert.equal(
    OLIV_DATA_LAYER_DEFINITIONS.find(
      (d) => d.id === 'oliv-palindromic-resonance',
    )?.title,
    '4D Palindromic Resonance (2E-T)',
  );

  // 4E. MASTER_PLAN_V3_4.md synced
  const planMd = readFileSync(
    path.join(REPO_ROOT, 'server/oliv/MASTER_PLAN_V3_4.md'),
    'utf8',
  );
  for (const token of [
    'cbffe038',
    'Phase 3B.4.1',
    '16-Dataset Global Knowledge Expansion',
    'Horological-Observatory UI',
  ]) {
    assert.ok(
      planMd.includes(token),
      `MASTER_PLAN_V3_4.md must contain "${token}"`,
    );
  }
});

test(
  'Phase 3B.4.1 Gate 4B: Production cloudrunServer.mjs route parity + Headless Chrome 390x844 & 1440x900 E2E (sticky crest/RF headers, zero tofu box, ghost-free Field Manual, nowrap parentheticals, synced Active Only, 0x0 closed boot, 0 cold-boot requests)',
  {
    skip: SKIP_DIST_IN_CI
      ? 'dist/ absent in lightweight CI job (built in build-and-test job)'
      : false,
    timeout: 120_000,
  },
  async (t) => {
    const accessKey = 'phase3b41-e2e-secret-key';
    const envObj = {
      ...process.env,
      NODE_ENV: 'production',
      OLIV_STATELESS_NO_CACHE: '1',
      OLIV_DISABLE_EXTERNAL_FEEDS: '1',
      OLIV_DISABLE_EXTERNAL_WEATHER: '1',
      K_SERVICE: 'oliv-omni-3b41',
      OLIV_ACCESS_KEY: accessKey,
      OLIV_CLOUDRUN_HOST: '127.0.0.1',
    };
    const stubFetch = async () =>
      new Response(JSON.stringify({ ok: true, results: [], features: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    const srv = await createCloudRunServer({
      distDir: DIST_DIR,
      env: () => envObj,
      includeProviders: true,
      fetchImpl: stubFetch,
    });
    const httpServer = srv.server || srv;
    await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    t.after(async () => {
      await srv.close?.().catch?.(() => {});
    });

    const addr = httpServer.address();
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const loginRes = await fetch(`${baseUrl}/oliv-auth`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Origin: baseUrl,
        Referer: `${baseUrl}/`,
      },
      body: `passcode=${encodeURIComponent(accessKey)}&next=/`,
      redirect: 'manual',
    });
    assert.equal(loginRes.status, 303);
    const cookiePair = (loginRes.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(cookiePair.startsWith('oliv_session='));

    const authHeaders = {
      Cookie: cookiePair,
      Origin: baseUrl,
      Referer: `${baseUrl}/`,
    };

    // Production Cloud Run route parity for all new Phase 3B.4.1 endpoints
    for (const pngRoute of [
      '/api/oliv/weather/tiles/global-ir/2/3/2',
      '/api/oliv/weather/tiles/viirs-truecolor/2/3/2',
      '/api/oliv/weather/tiles/imerg-precip/2/3/2',
      '/api/oliv/weather/tiles/global-radar/2/3/2',
      '/api/oliv/weather/bom-radar/IDR643.png',
    ]) {
      const r = await fetch(`${baseUrl}${pngRoute}`, { headers: authHeaders });
      assert.equal(r.status, 200, `${pngRoute} must return HTTP 200`);
      assert.equal(
        r.headers.get('content-type'),
        'image/png',
        `${pngRoute} must return image/png`,
      );
      const bytes = Buffer.from(await r.arrayBuffer());
      assert.equal(bytes.subarray(0, 4).toString('hex'), '89504e47');
    }

    for (const jsonRoute of [
      '/api/oliv/weather/hazards',
      '/api/oliv/weather/metar?bbox=-36,136,-33,140',
      '/api/oliv/living-world/transit',
      '/api/oliv/omni-probe?lat=51.5074&lon=-0.1278',
    ]) {
      const r = await fetch(`${baseUrl}${jsonRoute}`, { headers: authHeaders });
      assert.equal(r.status, 200, `${jsonRoute} must return HTTP 200`);
    }

    const chromePath = findChromeExecutable();
    assert.ok(chromePath, 'Headless Chrome executable must be available');
    const browser = await puppeteer.launch({
      executablePath: chromePath,
      headless: 'new',
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
      ],
    });
    t.after(() => browser.close().catch(() => {}));

    const pageErrors = [];
    const consoleErrors = [];

    const runViewportAudit = async (width, height) => {
      const page = await browser.newPage();
      await page.setViewport({
        width,
        height,
        deviceScaleFactor: 2,
        isMobile: width < 768,
        hasTouch: width < 768,
      });
      await page.setCookie({
        name: 'oliv_session',
        value: cookiePair.slice('oliv_session='.length),
        domain: '127.0.0.1',
        path: '/',
      });

      const coldBootCustomRequests = [];
      let trackingColdBoot = true;
      await page.setRequestInterception(true);
      page.on('request', (req) => {
        const u = req.url();
        if (
          trackingColdBoot &&
          /\/api\/oliv\/(living-world|rf|weather)\//.test(u)
        ) {
          coldBootCustomRequests.push(u);
        }
        if (u.startsWith(`${baseUrl}/api/satellites/classified`)) {
          req.respond({ status: 200, contentType: 'text/plain', body: '' });
        } else if (u.startsWith(`${baseUrl}/api/celestrak-satcat/`)) {
          req.respond({
            status: 200,
            contentType: 'text/plain',
            body: 'OBJECT_NAME,NORAD_CAT_ID\n',
          });
        } else if (u.startsWith(`${baseUrl}/api/celestrak/`)) {
          req.respond({
            status: 200,
            contentType: 'application/json',
            body: '[]',
          });
        } else if (
          u.startsWith(baseUrl) ||
          u.startsWith('data:') ||
          u.startsWith('blob:')
        ) {
          req.continue();
        } else {
          req.abort();
        }
      });
      page.on('pageerror', (err) => pageErrors.push(String(err)));
      page.on('console', (msg) => {
        if (msg.type() === 'error') {
          const txt = msg.text();
          if (
            !/ERR_FAILED|Failed to load resource|WebGL|cesium/i.test(txt)
          ) {
            consoleErrors.push(txt);
          }
        }
      });

      await page.goto(`${baseUrl}/`, {
        waitUntil: 'domcontentloaded',
        timeout: 30_000,
      });
      await page.waitForFunction(
        () =>
          Boolean(
            window.olivChronosStudio &&
              window.olivQuickGuide &&
              window.olivLayersMenu &&
              window.olivLivingWorld &&
              window.olivRfSpectrum &&
              window.olivRealtimeWeather,
          ),
        { timeout: 30_000 },
      );
      await new Promise((r) => setTimeout(r, 400));
      trackingColdBoot = false;

      const audit = await page.evaluate(async () => {
        // 1. 0x0 closed-boot DOM bounds + inline SVG attribution button (zero tofu)
        const closedIds = [
          'oliv-crest-menu',
          'oliv-quick-guide-modal',
          'oliv-rf-spectrum-drawer',
          'oliv-omni-probe-drawer',
        ];
        const closedBounds = {};
        for (const id of closedIds) {
          const el = document.getElementById(id);
          if (!el) closedBounds[id] = { w: 0, h: 0 };
          else {
            const r = el.getBoundingClientRect();
            closedBounds[id] = { w: Math.round(r.width), h: Math.round(r.height) };
          }
        }
        const attrBtn = document.getElementById('oliv-mobile-attribution-btn');
        const attrPresent = Boolean(attrBtn);
        const attrHasSvg = Boolean(attrBtn?.querySelector('svg'));
        const attrText = (attrBtn?.textContent || '').trim();

        // 2. Sticky #oliv-crest-menu header + compact close button
        document.getElementById('oliv-crest-menu-trigger')?.click();
        await new Promise((r) => setTimeout(r, 80));
        const crestMenu = document.getElementById('oliv-crest-menu');
        const crestKicker = crestMenu?.querySelector('.oliv-menu-kicker');
        const crestCloseBtn = document.getElementById('oliv-crest-menu-close');
        const crestKickerPos = crestKicker
          ? getComputedStyle(crestKicker).position
          : '';
        crestCloseBtn?.click();
        await new Promise((r) => setTimeout(r, 50));
        const crestClosedViaBtn = Boolean(crestMenu?.hidden);

        // 3. Sticky RF drawer header, single-line ? Guide, aligned MCC/MNC & attribution button hidden while RF open
        await window.olivRfSpectrum.openDrawer();
        await new Promise((r) => setTimeout(r, 120));
        const rfDrawer = document.getElementById('oliv-rf-spectrum-drawer');
        const rfHead = rfDrawer?.querySelector('.oliv-rf-head');
        const rfHeadPos = rfHead ? getComputedStyle(rfHead).position : '';
        const rfGuideBtn = document.getElementById('oliv-rf-guide-btn');
        const rfGuideWrap = rfGuideBtn
          ? getComputedStyle(rfGuideBtn).whiteSpace
          : '';
        const rfFormRow = rfDrawer?.querySelector('.oliv-rf-form-row');
        const rfFormAlign = rfFormRow
          ? getComputedStyle(rfFormRow).alignItems
          : '';
        const attrDisplayWhileRfOpen = attrBtn
          ? getComputedStyle(attrBtn).display
          : 'none';
        window.olivRfSpectrum.closeDrawer();

        // 4. Field Manual: blackbox hides empty demos container, scrollTop=0 on tab switch, listStyleType=none
        window.olivQuickGuide.open('overview');
        await new Promise((r) => setTimeout(r, 80));
        const qgModal = document.getElementById('oliv-quick-guide-modal');
        const qgPresets = document.getElementById('oliv-quick-guide-presets');
        const overviewDemoCount = qgPresets
          ? Array.from(qgPresets.querySelectorAll('.oliv-qg-preset-btn')).filter(
              (b) => !b.hidden && getComputedStyle(b).display !== 'none',
            ).length
          : 0;
        if (qgModal) qgModal.scrollTop = 260;
        document.getElementById('oliv-qg-tab-blackbox')?.click();
        await new Promise((r) => setTimeout(r, 60));
        const blackboxScrollTop = qgModal ? qgModal.scrollTop : -1;
        const blackboxPresetsDisplay = qgPresets
          ? getComputedStyle(qgPresets).display
          : 'none';
        const stepsListStyle = qgModal?.querySelector('.oliv-qg-steps')
          ? getComputedStyle(qgModal.querySelector('.oliv-qg-steps')).listStyleType
          : '';
        window.olivQuickGuide.close();

        // 5. DATA LAYERS: nowrap parentheticals with exact ASCII textContent, AvioADSB meta, synced Active Only
        const dataPanel = document.getElementById('data-panel');
        if (dataPanel) dataPanel.classList.remove('collapsed');
        document.body.setAttribute('data-mobile-sheet', 'layers');
        window.olivLayersMenu.ensureMounted({ force: true });
        await new Promise((r) => setTimeout(r, 120));

        const bomNameEl = document.querySelector(
          '[data-layer-id="oliv-bom-rain-radar"] .data-name',
        );
        const bomText = bomNameEl?.textContent || '';
        const bomNowrap = bomNameEl?.querySelector('.oliv-dl-nowrap');
        const bomNowrapStyle = bomNowrap
          ? getComputedStyle(bomNowrap).whiteSpace
          : '';

        const airMetaEl = document.querySelector(
          '[data-layer-id="oliv-regional-air-acars"] [data-oliv-role="meta"]',
        );
        const airMetaText = airMetaEl?.textContent || '';

        const activeChip = document.getElementById('oliv-active-only-chip');
        const activeTextBefore = (activeChip?.textContent || '').trim();
        window.olivLayersMenu.setLayerState('oliv-bom-rain-radar', {
          active: true,
        });
        await new Promise((r) => setTimeout(r, 60));
        const activeTextAfter = (activeChip?.textContent || '').trim();
        window.olivLayersMenu.setLayerState('oliv-bom-rain-radar', {
          active: false,
        });
        if (dataPanel) dataPanel.classList.add('collapsed');
        document.body.removeAttribute('data-mobile-sheet');

        return {
          closedBounds,
          attrPresent,
          attrHasSvg,
          attrText,
          crestKickerPos,
          crestClosedViaBtn,
          rfHeadPos,
          rfGuideWrap,
          rfFormAlign,
          attrDisplayWhileRfOpen,
          overviewDemoCount,
          blackboxScrollTop,
          blackboxPresetsDisplay,
          stepsListStyle,
          bomText,
          bomNowrapStyle,
          airMetaText,
          activeChipPresent: Boolean(activeChip),
          activeTextBefore,
          activeTextAfter,
        };
      });

      await page.close();
      return { audit, coldBootCustomRequests };
    };

    for (const [w, h] of [
      [390, 844],
      [1440, 900],
    ]) {
      const { audit, coldBootCustomRequests } = await runViewportAudit(w, h);
      assert.deepEqual(
        coldBootCustomRequests,
        [],
        `${w}x${h}: Zero cold-boot custom /api/oliv/* network requests`,
      );
      for (const [id, b] of Object.entries(audit.closedBounds)) {
        assert.equal(
          b.w === 0 && b.h === 0,
          true,
          `${w}x${h}: ${id} must boot 0x0`,
        );
      }
      if (w < 768) {
        assert.equal(
          audit.attrHasSvg,
          true,
          `${w}x${h}: mobile attribution button must use inline SVG`,
        );
      } else if (audit.attrPresent) {
        assert.equal(
          audit.attrHasSvg,
          true,
          `${w}x${h}: attribution button must use inline SVG when present`,
        );
      }
      assert.equal(
        audit.attrText,
        '',
        `${w}x${h}: zero raw circled-i tofu character`,
      );
      assert.equal(audit.crestKickerPos, 'sticky');
      assert.equal(audit.crestClosedViaBtn, true);
      assert.equal(audit.rfHeadPos, 'sticky');
      assert.equal(audit.rfGuideWrap, 'nowrap');
      assert.equal(audit.rfFormAlign, 'end');
      assert.equal(
        audit.attrDisplayWhileRfOpen,
        'none',
        `${w}x${h}: bottom-left attribution button must hide behind open RF drawer`,
      );
      assert.equal(audit.overviewDemoCount, 6);
      assert.equal(audit.blackboxScrollTop, 0);
      assert.equal(
        audit.blackboxPresetsDisplay,
        'none',
        `${w}x${h}: blackbox tab with 0 matching demos must hide demos box`,
      );
      assert.equal(audit.stepsListStyle, 'none');
      assert.equal(audit.bomText, 'BoM High-Zoom Rain Radar (5-6m)');
      assert.equal(audit.bomNowrapStyle, 'nowrap');
      assert.equal(
        audit.airMetaText,
        'Multi-Hub · Data: AvioADSB (CC BY-NC 4.0)',
      );
      if (w < 768 || audit.activeChipPresent) {
        assert.notEqual(
          audit.activeTextAfter,
          audit.activeTextBefore,
          `${w}x${h}: Active Only pill count must update when O.L.I.V. layer toggles ON`,
        );
      }
    }

    assert.deepEqual(pageErrors, [], `Page errors: ${pageErrors.join(' | ')}`);
    assert.deepEqual(
      consoleErrors,
      [],
      `Console errors: ${consoleErrors.join(' | ')}`,
    );
  },
);
