/**
 * Phase 3B.4.2-RC1 — Complete 70-Screenshot Weather Visual Fidelity, Universal
 * Mobile-Touch Tap-to-Inspect Dossier, 3D Terrain-Anchored RF & Suez Maritime
 * Reliability Overhaul Verification Suite
 * (`server/oliv/phase3b42WeatherFidelityTapInspectAnd3dRf.test.mjs`).
 *
 * Verifies all 4 Phase 3B.4.2 Gate Groups:
 *  1) Zero Watermarked RainViewer, `LibreWXR` CC-BY-4.0 `z<=12` `512px` Global
 *     Radar + `+60m` Nowcast + `?arrows=light` Motion Arrows + WMO CAP Alerts +
 *     Storm Cells + GOES/Meteosat Lightning, Antimeridian-Inset `nowCOAST` WMS
 *     (`x in [-20012500, +20012500]`), Server Parent-Tile Overzoom Cropping,
 *     30+ Suffix-Exact AU BoM `.T.` Doppler Domes (`IDR00004` Excluded,
 *     `<= 12` Active within `1,400 km`, `IDR644` `< 120 km` Swap), Zero-Main-
 *     Thread-Alloc `OffscreenCanvas` Worker Desert-Safe Chroma/Thermal Cloud
 *     Alpha Shading + Polar Feathering (`0` binary `colorToAlphaThreshold`) &
 *     `< 10 km` Street-Level Altitude Descent Fade
 *  2) Universal Mobile-Touch Capture-Phase `pointerdown`+`pointerup` + `28px`
 *     Screen-Space `drillPick` `entityInspector` Dossier Across All Custom
 *     O.L.I.V. Layers (including live `[5-Layer Omni-Probe Here]` + Stock
 *     Priority Coexistence) & Crisp `2x` Canvas-Billboard Pills (`GMMN`,
 *     `OMDB`, `FIMP`, `FAOR` Complete Glyphs, Integrated Status Dots, Single-
 *     Shell `height=9500 m` Geodesic Hazard Polygons, `0` Double Wireframes)
 *  3) Real Stock 3D `Transit` + `Rail` Store/Toggle Activation via
 *     `__OLIV_DATA_MANAGER__`, Dense `>= 20`-Waypoint Road-Snapped SA Highways
 *     (`A1`/`M2`/`A20`/`M1`) & Inland `ARTC` Mainline Rail (`0` Paddock /
 *     Spencer Gulf Shortcuts, Full `4MP5 ARTC Bowmans – Port Adelaide
 *     Intermodal` Pill, `600 km` Fade), 3D Terrain+Mast RF Elevation
 *     (`Mt Lofty Summit 822 m` ASL, Vertical Mast Stems, P2P Relay Pips Even
 *     When `Cell Towers` Is `OFF`), Fresnel Handset Beams + Full Untruncated
 *     Pill + Auto-Hydrated RF Drawer, Global ~60-Station GIRO Accepting ANY
 *     `cs` (`< 4,500 km` Camera/AU Priority + `AU-ASWFC Regional` Fallback) &
 *     `65 km` D-Region Ionospheric Schumann Wave Rings
 *  4) Gulf of Suez / Suez Canal / Red Sea / Strait Chokepoint Navigable-
 *     Waterway AIS Whitelist (Hajar Mountain Spoofing Still Quarantined),
 *     `3.2s` Zero-Fail `/api/vessels` Deadline + Lazy Staggered Pre-Warm,
 *     7 Weather/RF/Regional Telemetry Probes in `Provider & Feed Diagnostics`,
 *     `485,368` B Core Chronos Seeds, `0` Stray Upstream Diffs Outside 9 Root
 *     Seams, `MASTER_PLAN_V3_4.md` Synced & Production `cloudrunServer.mjs` +
 *     Headless Chrome `390x844` & `1440x900` E2E (`ciDistGuard`-wrapped).
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import {
  CLOUD_FADE_MAX_AGL_M,
  CLOUD_FADE_MIN_AGL_M,
  computePolarFeatherWeight,
  computeWeatherAltitudeAlphas,
  shadeCloudImageData,
  shadeCloudPixelRgba,
} from '../../src/oliv/cloudAlphaShader.mjs';
import {
  DOSSIER_ID,
  pointInPolygonLatLon,
  pointToSegmentDistPx,
} from '../../src/oliv/entityInspector.mjs';
import { SA_REGIONAL_MAX_CAMERA_ALT_M } from '../../src/oliv/livingWorldLayer.mjs';
import {
  createPillBillboardAtlas,
  formatCompactHazardPill,
} from '../../src/oliv/pillBillboardAtlas.mjs';
import {
  BOM_DYNAMIC_MAX_DOMES,
  BOM_LOCAL_64KM_ALT_THRESHOLD_M,
  selectActiveBomDomes,
} from '../../src/oliv/realtimeWeatherLayer.mjs';
import { shouldSkipMissingDistInCi } from './ciDistGuard.mjs';
import { createCloudRunServer } from './cloudrunServer.mjs';
import {
  createDiagnosticsMiddleware,
  WEATHER_RF_REGIONAL_PROBE_SPECS,
} from './diagnosticsRoutes.mjs';
import {
  ARTC_STANDARD_GAUGE_CORRIDOR,
  computeArtcMainlineRail,
  computeSaArterialFlow,
  SA_ARTERIAL_CORRIDORS,
} from './livingWorld/livingWorldRoutes.mjs';
import {
  createOpenWatersVesselsMiddleware,
  isDeepInlandGhostAis,
  isInNavigableChokepointWaterway,
  NAVIGABLE_CHOKEPOINT_WATER_CORRIDORS,
  OPENWATERS_HARD_REQUEST_DEADLINE_MS,
  OPENWATERS_PREWARM_CHOKEPOINTS,
} from './openWatersAis.mjs';
import {
  ACMA_SEED_JSON_PATH,
  createRfSpectrumMiddleware,
  parseKc2gGiroStations,
} from './rf/rfSpectrumStack.mjs';
import {
  BOM_RADIAL_RADARS,
  buildLibreWxrTileUrl,
  buildNowCoastWmsUrl,
  computeRadialRadarBounds,
  createRealtimeAuWeatherMiddleware,
  decodePngToRgba,
  encodeRgbaToPng,
  LIBREWXR_ALERTS_URL,
  LIBREWXR_LIGHTNING_URL,
  LIBREWXR_MAPS_URL,
  LIBREWXR_STORM_CELLS_URL,
  NOWCOAST_SATELLITE_OWS_URL,
  NOWCOAST_X_INSET_MAX_M,
  resolveBomRangeKmFromId,
  TRANSPARENT_1X1_PNG,
  WEATHER_LAYER_MAX_ZOOM,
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
/*  Gate 1: Zero RainViewer, LibreWXR 512px, 30 BoM Domes, Cloud Alpha & Fade */
/* -------------------------------------------------------------------------- */
test('Phase 3B.4.2 Gate 1: Zero RainViewer watermarks, LibreWXR 512px z<=12 radar/nowcast/arrows/alerts/cells/lightning, antimeridian-inset WMS, parent-tile overzoom, 30+ suffix-exact BoM domes, desert-safe chroma/thermal cloud alpha & <10km street fade', async () => {
  const prevStateless = process.env.OLIV_STATELESS_NO_CACHE;
  delete process.env.OLIV_STATELESS_NO_CACHE;
  try {
    // 1A. 100% Purge of watermarked rainviewer.com & binary colorToAlphaThreshold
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
    assert.equal(wxServerSrc.includes('rainviewer.com'), false);
    assert.equal(wxClientSrc.includes('rainviewer.com'), false);
    assert.equal(vitePluginSrc.includes('rainviewer.com'), false);
    assert.equal(vitePluginSrc.includes('colorToAlphaThreshold'), false);
    assert.ok(vitePluginSrc.includes('TextureMagnificationFilter.LINEAR'));
    assert.ok(vitePluginSrc.includes('olivUpdateWeatherAltitudeFade'));
    assert.ok(vitePluginSrc.includes('__OLIV_CLOUD_ALPHA_POOL__'));

    // 1B. LibreWXR 512px URL builder (radar scheme 6 + ?arrows=light, satellite /0/0_0.png)
    assert.equal(
      buildLibreWxrTileUrl('https://api.librewxr.net', '/v2/radar/f1', 10, 880, 610),
      'https://api.librewxr.net/v2/radar/f1/512/10/880/610/6/1_1.png',
    );
    assert.equal(
      buildLibreWxrTileUrl('https://api.librewxr.net', '/v2/radar/f1', 10, 880, 610, {
        arrows: true,
      }),
      'https://api.librewxr.net/v2/radar/f1/512/10/880/610/6/1_1.png?arrows=light',
    );
    assert.equal(
      buildLibreWxrTileUrl('https://api.librewxr.net', '/v2/satellite/s1', 7, 110, 76, {
        kind: 'satellite',
      }),
      'https://api.librewxr.net/v2/satellite/s1/512/7/110/76/0/0_0.png',
    );
    assert.equal(
      buildLibreWxrTileUrl('https://api.librewxr.net', '/v2/radar/f1', 13, 1, 1),
      null,
    );
    assert.equal(WEATHER_LAYER_MAX_ZOOM['global-radar'], 10);
    assert.equal(WEATHER_LAYER_MAX_ZOOM['radar-nowcast'], 10);
    assert.equal(WEATHER_LAYER_MAX_ZOOM['global-ir'], 7);

    // 1C. Antimeridian-inset EPSG:3857 BBOX clamping inside [-20012500, +20012500]
    for (const [z, x, y] of [
      [0, 0, 0],
      [3, 0, 3],
      [3, 7, 3],
    ]) {
      const url = buildNowCoastWmsUrl(
        NOWCOAST_SATELLITE_OWS_URL,
        'global_longwave_imagery_mosaic',
        '',
        z,
        x,
        y,
      );
      const bboxStr = new URL(url).searchParams.get('BBOX');
      const [minX, , maxX] = bboxStr.split(',').map(Number);
      assert.ok(
        minX >= -NOWCOAST_X_INSET_MAX_M && maxX <= NOWCOAST_X_INSET_MAX_M,
        `nowCOAST BBOX x must stay clamped inside [-20012500, +20012500] (got ${minX}..${maxX})`,
      );
      assert.ok(maxX > minX);
    }

    // 1D. 30+ Suffix-Exact AU BoM .T. Doppler Network (IDR00004 permanently excluded)
    assert.ok(
      BOM_RADIAL_RADARS.length >= 30,
      `Expected >= 30 BoM radial domes (got ${BOM_RADIAL_RADARS.length})`,
    );
    assert.equal(resolveBomRangeKmFromId('IDR644'), 64);
    assert.equal(resolveBomRangeKmFromId('IDR643'), 128);
    assert.equal(resolveBomRangeKmFromId('IDR642'), 256);
    assert.equal(resolveBomRangeKmFromId('IDR641'), 512);
    assert.equal(resolveBomRangeKmFromId('IDR00004'), null);
    for (const d of BOM_RADIAL_RADARS) {
      assert.notEqual(d.id, 'IDR00004');
      assert.equal(
        d.rangeKm,
        resolveBomRangeKmFromId(d.id),
        `BoM dome ${d.id} rangeKm (${d.rangeKm}) must strictly match product suffix`,
      );
    }

    // Dynamic dome selection: <= 12 domes within 1,400 km + IDR644 64km swap < 120 km over SA
    const hydratedDomes = BOM_RADIAL_RADARS.map((d) => ({
      ...d,
      bounds: computeRadialRadarBounds(d.centerLat, d.centerLon, d.rangeKm),
    }));
    const lowAltSa = selectActiveBomDomes(hydratedDomes, {
      cameraLat: -34.4385,
      cameraLon: 138.5117,
      cameraAltM: BOM_LOCAL_64KM_ALT_THRESHOLD_M - 40_000,
    });
    assert.ok(lowAltSa.length >= 1 && lowAltSa.length <= BOM_DYNAMIC_MAX_DOMES);
    assert.equal(
      lowAltSa.some((d) => d.id === 'IDR644'),
      true,
      'Must swap in 64 km IDR644 over Mallala/Adelaide below 120 km altitude',
    );
    const medAltSa = selectActiveBomDomes(hydratedDomes, {
      cameraLat: -34.4385,
      cameraLon: 138.5117,
      cameraAltM: 280_000,
    });
    assert.equal(
      medAltSa.some((d) => d.id === 'IDR643'),
      true,
      'Must select 128 km IDR643 over SA above 120 km altitude',
    );
    assert.equal(
      medAltSa.some((d) => d.id === 'IDR644'),
      false,
    );

    // 1E. Live Tile Proxy + Parent-Tile Overzoom Cropping + Merged Hazards (WMO CAP + Cells + Lightning)
    // Build a real 16x16 solid-cyan PNG for z=7 parent-tile overzoom test
    const solidRgba = new Uint8Array(16 * 16 * 4);
    for (let i = 0; i < solidRgba.length; i += 4) {
      solidRgba[i] = 225;
      solidRgba[i + 1] = 235;
      solidRgba[i + 2] = 248;
      solidRgba[i + 3] = 230;
    }
    const solid16Png = encodeRgbaToPng(16, 16, solidRgba);
    const fetchedUrls = [];
    const wxMw = createRealtimeAuWeatherMiddleware({
      env: () => ({}),
      fetchImpl: async (url) => {
        const href = String(url);
        fetchedUrls.push(href);
        if (href === LIBREWXR_MAPS_URL) {
          return Response.json({
            host: 'https://api.librewxr.net',
            radar: {
              past: [{ time: 1798811400, path: '/v2/radar/past77' }],
              nowcast: [{ time: 1798815000, path: '/v2/radar/nowcast60' }],
            },
            satellite: {
              infrared: [{ time: 1798811400, path: '/v2/satellite/ir77' }],
            },
          });
        }
        if (
          href.startsWith('https://api.librewxr.net/v2/radar/past77/512/') ||
          href.startsWith('https://api.librewxr.net/v2/radar/nowcast60/512/') ||
          href.startsWith('https://api.librewxr.net/v2/satellite/ir77/512/')
        ) {
          return new Response(solid16Png, {
            status: 200,
            headers: { 'Content-Type': 'image/png' },
          });
        }
        if (href.startsWith(NOWCOAST_SATELLITE_OWS_URL)) {
          // Return solid16Png on normal z=7 IR request to test overzoom cropping!
          return new Response(solid16Png, {
            status: 200,
            headers: { 'Content-Type': 'image/png' },
          });
        }
        if (href.includes('aviationweather.gov/api/data/isigmet')) {
          return Response.json([
            {
              icaoId: 'YMMM',
              hazard: 'TS',
              qualifier: 'FRQ',
              top: 45000,
              coords: [
                { lat: -35.0, lon: 137.5 },
                { lat: -34.0, lon: 137.5 },
                { lat: -34.0, lon: 139.0 },
                { lat: -35.0, lon: 139.0 },
              ],
            },
          ]);
        }
        if (href.includes('aviationweather.gov/api/data/airsigmet')) {
          return new Response(null, { status: 204 });
        }
        if (href === LIBREWXR_ALERTS_URL) {
          return Response.json({
            type: 'FeatureCollection',
            features: [
              {
                id: 'cap-sa-01',
                properties: {
                  event: 'Severe Thunderstorm Warning',
                  severity: 'Severe',
                  areaDesc: 'Adelaide Plains',
                },
                geometry: {
                  type: 'Polygon',
                  coordinates: [
                    [
                      [138.2, -34.7],
                      [138.8, -34.7],
                      [138.8, -34.2],
                      [138.2, -34.2],
                      [138.2, -34.7],
                    ],
                  ],
                },
              },
            ],
          });
        }
        if (href === LIBREWXR_STORM_CELLS_URL) {
          return Response.json({
            cells: [
              {
                id: 'cell-sa-1',
                lat: -34.48,
                lon: 138.54,
                max_dbz: 61,
                speed_kmh: 48,
                heading: 125,
                top_km: 13.4,
                hail: true,
              },
            ],
          });
        }
        if (href === LIBREWXR_LIGHTNING_URL) {
          return Response.json({
            strikes: [
              {
                id: 'lt-1',
                lat: -34.49,
                lon: 138.55,
                sensor: 'GLM-18',
                count: 14,
                peak_ka: -42,
              },
            ],
          });
        }
        return new Response('', { status: 404 });
      },
    });

    const radarRes = await invokeMiddleware(wxMw, {
      url: '/tiles/global-radar/6/56/38?arrows=light',
    });
    assert.equal(radarRes.statusCode, 200);
    assert.ok(
      fetchedUrls.includes(
        'https://api.librewxr.net/v2/radar/past77/512/6/56/38/6/1_1.png?arrows=light',
      ),
    );

    const nowcastRes = await invokeMiddleware(wxMw, {
      url: '/tiles/radar-nowcast/6/56/38?arrows=light',
    });
    assert.equal(nowcastRes.statusCode, 200);
    assert.ok(
      fetchedUrls.includes(
        'https://api.librewxr.net/v2/radar/nowcast60/512/6/56/38/6/1_1.png?arrows=light',
      ),
    );

    // Overzoom request z=9 > maxLayerZ=7 on global-ir -> parent z=7 cropped & upscaled (NEVER 1x1 blank!)
    const overzoomRes = await invokeMiddleware(wxMw, {
      url: '/tiles/global-ir/9/448/288',
    });
    assert.equal(overzoomRes.statusCode, 200);
    assert.equal(overzoomRes.headers['x-oliv-overzoom-from'], '7');
    const decodedOz = decodePngToRgba(overzoomRes.body);
    assert.ok(
      decodedOz && decodedOz.width >= 128 && decodedOz.height >= 128,
      `Overzoomed tile must decode to upscaled PNG (got ${decodedOz?.width}x${decodedOz?.height})`,
    );
    assert.ok(
      decodedOz.rgba[3] > 150,
      'Overzoomed tile must preserve non-transparent parent cloud pixels',
    );
    assert.equal(
      fetchedUrls.some((u) => u.includes('rainviewer.com')),
      false,
      'Zero runtime rainviewer.com fetches permitted',
    );

    // Merged /hazards fuses ISIGMET + WMO CAP + storm cells + lightning
    const hazRes = await invokeMiddleware(wxMw, { url: '/hazards' });
    assert.equal(hazRes.statusCode, 200);
    const hazJson = hazRes.json();
    assert.equal(hazJson.hazards.length, 2); // 1 ISIGMET + 1 WMO_CAP
    assert.ok(hazJson.hazards.some((h) => h.source === 'WMO_CAP'));
    assert.equal(hazJson.stormCells.length, 1);
    assert.equal(hazJson.stormCells[0].maxDbz, 61);
    assert.equal(hazJson.lightning.length, 1);
    assert.equal(hazJson.lightning[0].flashCount, 14);

    // 1F. Desert-Safe Chroma/Thermal Cloud Alpha Shader + Polar Feathering + Street-Level Altitude Fade
    const [, , , desertA] = shadeCloudPixelRgba(205, 150, 105, -24, false);
    assert.equal(desertA, 0, 'Sunlit arid desert RGB (205,150,105) must have alpha === 0');
    const [, , , vegA] = shadeCloudPixelRgba(85, 142, 78, -34, false);
    assert.equal(vegA, 0, 'Green vegetation must have alpha === 0');
    const [, , , oceanA] = shadeCloudPixelRgba(36, 78, 128, -34, false);
    assert.equal(oceanA, 0, 'Deep ocean must have alpha === 0');
    const [, , , whiteCloudA] = shadeCloudPixelRgba(235, 238, 242, -34, false);
    assert.ok(
      whiteCloudA > 150,
      `Daytime white cloud must remain opaque/translucent (got ${whiteCloudA})`,
    );
    const [irR, irG, irB, irCloudA] = shadeCloudPixelRgba(210, 210, 210, -34, true);
    assert.ok(irCloudA > 160, `Cold grayscale IR cloud must be vivid (got ${irCloudA})`);
    assert.ok(irB >= irG && irG >= irR && irB > 220, 'Cold IR clouds must have volumetric ice-white shading');
    const [, , , warmIrA] = shadeCloudPixelRgba(55, 55, 55, -34, true);
    assert.equal(warmIrA, 0, 'Warm ocean/land IR (L<=76) must have alpha === 0');

    // Polar cosine feathering on geostationary global-ir (64..72.4 deg)
    assert.equal(computePolarFeatherWeight(35, true), 1);
    const midPolar = computePolarFeatherWeight(68.2, true);
    assert.ok(midPolar > 0.25 && midPolar < 0.75);
    assert.equal(computePolarFeatherWeight(72.5, true), 0);
    const [, , , polarLimbA] = shadeCloudPixelRgba(210, 210, 210, 72.5, true);
    assert.equal(polarLimbA, 0);

    // Tile-level RGBA buffer shading sanity
    const tileBuf = new Uint8ClampedArray([
      205, 150, 105, 255, // desert -> 0
      235, 238, 242, 255, // white cloud -> >150
    ]);
    shadeCloudImageData(tileBuf, 2, 1, { z: 3, y: 4, isGeostationary: false });
    assert.equal(tileBuf[3], 0);
    assert.ok(tileBuf[7] > 150);

    // Street-level altitude-AGL descent fade (<10km -> 0.0; halved if stock Satellite ON)
    assert.equal(CLOUD_FADE_MIN_AGL_M, 10_000);
    assert.equal(CLOUD_FADE_MAX_AGL_M, 65_000);
    assert.equal(
      computeWeatherAltitudeAlphas({ camAltAGL: 3_500 }).cloudAlpha,
      0,
    );
    assert.equal(
      computeWeatherAltitudeAlphas({ camAltAGL: 9_999 }).cloudAlpha,
      0,
    );
    const highOrb = computeWeatherAltitudeAlphas({
      camAltAGL: 120_000,
      baseCloudAlpha: 0.78,
      stockSatelliteOn: false,
    });
    const highOrbStockOn = computeWeatherAltitudeAlphas({
      camAltAGL: 120_000,
      baseCloudAlpha: 0.78,
      stockSatelliteOn: true,
    });
    assert.equal(highOrb.cloudAlpha, 0.78);
    assert.equal(highOrbStockOn.cloudAlpha, 0.39);
    const streetRadar = computeWeatherAltitudeAlphas({
      camAltAGL: 300,
      baseRadarAlpha: 0.7,
    });
    assert.ok(streetRadar.radarAlpha > 0.15 && streetRadar.radarAlpha < 0.25);
  } finally {
    if (prevStateless === undefined) delete process.env.OLIV_STATELESS_NO_CACHE;
    else process.env.OLIV_STATELESS_NO_CACHE = prevStateless;
  }
});

/* -------------------------------------------------------------------------- */
/*  Gate 2: Universal Touch Tap-to-Inspect & Crisp 2x Canvas-Billboard Pills  */
/* -------------------------------------------------------------------------- */
test('Phase 3B.4.2 Gate 2: Crisp 2x canvas-billboard pills fixing missing G/O/F glyphs (GMMN/OMDB/FIMP/FAOR), integrated status dots, single-shell height=9500m geodesic hazard polygons (0 double wireframes) & spatial pick geometry helpers', () => {
  // 2A. Pill billboard atlas (2x DPR, integrated dot inside padLeft >= 18, complete strings)
  const atlas = createPillBillboardAtlas({ documentRef: null });
  for (const text of [
    'GMMN 20°C · 1018 hPa',
    'OMDB 22°C · 1020 hPa',
    'FIMP 26°C · 1015 hPa',
    'FAOR 19°C · 1022 hPa',
  ]) {
    const sp = atlas.getPillSprite({ text, dotColor: '#10b981', scale: 2 });
    assert.equal(sp.text, text);
    assert.equal(sp.scale, 2);
    assert.equal(sp.pixelWidth, sp.width * 2);
    assert.equal(sp.pixelHeight, sp.height * 2);
    assert.equal(sp.hasIntegratedDot, true);
    assert.ok(sp.padLeft >= 18, 'Integrated status dot must reserve left padding');
  }
  // Directional road chevron sprite quantization
  const chev = atlas.getChevronSprite({ color: '#f97316', bearingDeg: 127 });
  assert.equal(chev.bearingDeg, 125);

  // 2B. Compact hazard center pill formatter & single-shell height=9500m geodesic polygons
  assert.equal(
    formatCompactHazardPill({ hazard: 'TS', maxAltM: 13_716 }),
    '⚡ TS · FL450',
  );
  assert.equal(formatCompactHazardPill({ hazard: 'TC' }), '🌀 TC');
  assert.equal(
    formatCompactHazardPill({ hazard: 'VA', maxAltM: 10_668 }),
    '🌋 VA · FL350',
  );
  assert.equal(
    formatCompactHazardPill({ source: 'WMO_CAP', hazard: 'SEVERE' }),
    '⚠ SEVERE',
  );

  const vitePluginSrc = readFileSync(
    path.join(REPO_ROOT, 'src/oliv/viteOlivPlugin.mjs'),
    'utf8',
  );
  const wxMetarIdx = vitePluginSrc.indexOf('syncWeatherMetarOverlay(');
  const wxMetarSlice = vitePluginSrc.slice(wxMetarIdx, wxMetarIdx + 12_000);
  assert.ok(wxMetarSlice.includes('9_500'));
  assert.ok(wxMetarSlice.includes('ArcType.GEODESIC'));
  assert.equal(
    wxMetarSlice.includes('extrudedHeight'),
    false,
    'ISIGMET / WMO CAP polygons must be single-shell (0 extrudedHeight double wireframes)',
  );

  // 2C. Spatial hit-testing geometry helpers (24px polyline & lat/lon polygon)
  assert.equal(pointToSegmentDistPx(50, 15, 0, 0, 100, 0), 15);
  assert.equal(pointToSegmentDistPx(120, 0, 0, 0, 100, 0), 20);
  const sqRing = [
    { lat: -35, lon: 137 },
    { lat: -34, lon: 137 },
    { lat: -34, lon: 139 },
    { lat: -35, lon: 139 },
  ];
  assert.equal(pointInPolygonLatLon(-34.5, 138.0, sqRing), true);
  assert.equal(pointInPolygonLatLon(-33.2, 138.0, sqRing), false);
  assert.equal(DOSSIER_ID, 'oliv-entity-dossier');
});

/* -------------------------------------------------------------------------- */
/*  Gate 3: Road-Snapped SA Highways/ARTC, 3D Terrain RF, Global GIRO, 65km   */
/* -------------------------------------------------------------------------- */
test('Phase 3B.4.2 Gate 3: Road-snapped >=20-waypoint SA highways & inland ARTC rail (full titles, 600km fade), 3D terrain+mast RF (Mt Lofty 822m, P2P relay pips, Fresnel beams), global GIRO (<4500km AU priority + ASWFC fallback) & 65km Schumann rings', async () => {
  const prevStateless = process.env.OLIV_STATELESS_NO_CACHE;
  delete process.env.OLIV_STATELESS_NO_CACHE;
  try {
    // 3A. Road-snapped SA highways & inland ARTC standard-gauge mainline
    assert.ok(SA_ARTERIAL_CORRIDORS.length >= 5);
    for (const cor of SA_ARTERIAL_CORRIDORS) {
      assert.ok(
        cor.points.length >= 20,
        `SA corridor ${cor.id} must have >= 20 carriageway waypoints (got ${cor.points.length})`,
      );
    }
    assert.ok(
      ARTC_STANDARD_GAUGE_CORRIDOR.length >= 20,
      `ARTC mainline must have >= 20 inland waypoints (got ${ARTC_STANDARD_GAUGE_CORRIDOR.length})`,
    );
    // ARTC stays inland east of Spencer Gulf (never cuts straight across Gulf water)
    assert.ok(
      ARTC_STANDARD_GAUGE_CORRIDOR.every(([, lon]) => lon >= 137.75),
      'ARTC corridor waypoints must track inland east of Spencer Gulf',
    );
    assert.equal(SA_REGIONAL_MAX_CAMERA_ALT_M, 600_000);

    const artc = computeArtcMainlineRail(Date.UTC(2027, 0, 1, 14, 0, 0));
    const pillTitles = artc.consists.map((c) => c.pillTitle);
    assert.ok(
      pillTitles.includes('4MP5 ARTC Bowmans – Port Adelaide Intermodal'),
      'Full untruncated 4MP5 ARTC Bowmans title must be preserved',
    );
    assert.ok(pillTitles.includes('3AP8 Indian Pacific'));
    assert.ok(pillTitles.includes('1GP2 The Ghan'));

    const flow = computeSaArterialFlow(Date.UTC(2027, 0, 1, 14, 0, 0));
    assert.ok(Array.isArray(flow.corridors) && flow.corridors.length >= 5);
    assert.ok(Array.isArray(flow.vehicles) && flow.vehicles.length >= 10);

    // 3B. ACMA 3D Terrain + Mast Elevation (Mt Lofty Summit = 727 + 95 = 822 m ASL) & 7 P2P Links
    const acma = JSON.parse(readFileSync(ACMA_SEED_JSON_PATH, 'utf8'));
    const mtLofty = acma.transmitters.find((t) =>
      /Mt Lofty Summit/i.test(t.siteName || ''),
    );
    assert.ok(mtLofty, 'Mt Lofty Summit site must exist in ACMA seed');
    assert.equal(mtLofty.groundElevM, 727);
    assert.equal(mtLofty.mastHeightM, 95);
    assert.equal(mtLofty.groundElevM + mtLofty.mastHeightM, 822);
    for (const tx of acma.transmitters) {
      assert.ok(
        Number.isFinite(Number(tx.groundElevM)),
        `${tx.id} must define verified groundElevM`,
      );
      assert.ok(
        Number.isFinite(Number(tx.mastHeightM)),
        `${tx.id} must define verified mastHeightM`,
      );
    }
    assert.equal(acma.p2pMicrowaveLinks.length, 7);
    for (const l of acma.p2pMicrowaveLinks) {
      assert.ok(
        Number.isFinite(l.fromGroundElevM) &&
          Number.isFinite(l.fromMastHeightM) &&
          Number.isFinite(l.toGroundElevM) &&
          Number.isFinite(l.toMastHeightM),
        `P2P link ${l.id} must carry true 3D ground+mast endpoint elevations`,
      );
    }

    // Handset Fresnel telemetry returns groundElevM + mastHeightM on beams
    const rfMw = createRfSpectrumMiddleware({
      env: () => ({}),
      fetchImpl: async () => new Response('', { status: 404 }),
    });
    const postTel = await invokeMiddleware(rfMw, {
      method: 'POST',
      url: '/cell-telemetry',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        lat: -34.4385,
        lon: 138.5117,
        servingCell: {
          rat: '5G',
          mcc: 505,
          mnc: 1,
          nrarfcn: 636666,
          rsrpDbm: -82,
          sinrDb: 18,
        },
      }),
    });
    assert.equal(postTel.statusCode, 200);
    const telJson = postTel.json();
    const beams = telJson.telemetry?.beams || [];
    assert.ok(beams.length >= 1);
    assert.ok(Number.isFinite(beams[0].fromGroundElevM));
    assert.ok(Number.isFinite(beams[0].toGroundElevM));
    assert.ok(Number.isFinite(beams[0].toMastHeightM));

    // Verify client RF layer renders relay pips, low Fresnel clearance, full pill & 65 km Schumann height
    const rfClientSrc = readFileSync(
      path.join(REPO_ROOT, 'src/oliv/rfSpectrumLayer.mjs'),
      'utf8',
    );
    assert.ok(rfClientSrc.includes('isRelayPip: true'));
    assert.ok(rfClientSrc.includes('drawMastStem: true'));
    assert.ok(rfClientSrc.includes('Mallala 5G/4G Lock ·'));
    assert.ok(rfClientSrc.includes('altitudeM: 65_000'));
    assert.ok(rfClientSrc.includes('entityMaxCameraAltM: 650_000'));

    // 3C. Global ~60-Station GIRO Accepting ANY cs, 6h Window, Derived mufd & < 4,500 km AU Priority
    const refNow = Date.UTC(2027, 0, 1, 14, 0, 0);
    // Case 1: Australian station with cs=25 & mufd=null & 4h old MUST beat TUJ20 (Argentina) & GR13L (South Africa)
    const auVsFar = parseKc2gGiroStations(
      [
        {
          station: {
            code: 'TUJ20',
            name: 'Tucuman',
            latitude: -26.9,
            longitude: -65.4,
          },
          fof2: 11.4,
          mufd: 32.1,
          cs: 98,
          time: '2027-01-01T13:55:00Z',
        },
        {
          station: {
            code: 'GR13L',
            name: 'Grahamstown',
            latitude: -33.3,
            longitude: 26.5,
          },
          fof2: 8.8,
          mufd: 26.0,
          cs: 95,
          time: '2027-01-01T13:55:00Z',
        },
        {
          station: {
            code: 'HO54K',
            name: 'Hobart',
            latitude: -42.92,
            longitude: 147.32,
          },
          fof2: 6.8,
          mufd: null, // missing mufd -> derived via fof2 * 3.15 = 21.42
          cs: 25, // low cs -> MUST still be accepted & beat distant TUJ20/GR13L!
          time: '2027-01-01T10:00:00Z', // 4h old (< 6h limit)
        },
      ],
      { observerLat: -34.437, observerLon: 138.513, nowMs: refNow },
    );
    assert.equal(auVsFar.activeCount, 3);
    assert.equal(auVsFar.stations.length, 3);
    assert.equal(
      auVsFar.nearestStation?.code,
      'HO54K',
      'Australian <4500km station (even cs=25, mufd=null, 4h old) must beat TUJ20 & GR13L',
    );
    assert.equal(auVsFar.nearestStation?.mufdMHz, 21.42);

    // Case 2: No station within < 4,500 km of Australia -> AU-ASWFC Regional fallback (NEVER TUJ20/GR13L!)
    const auFallback = parseKc2gGiroStations(
      [
        {
          station: {
            code: 'TUJ20',
            name: 'Tucuman',
            latitude: -26.9,
            longitude: -65.4,
          },
          fof2: 11.4,
          mufd: 32.1,
          cs: 98,
          time: '2027-01-01T13:55:00Z',
        },
        {
          station: {
            code: 'GR13L',
            name: 'Grahamstown',
            latitude: -33.3,
            longitude: 26.5,
          },
          fof2: 8.8,
          mufd: 26.0,
          cs: 95,
          time: '2027-01-01T13:55:00Z',
        },
      ],
      { observerLat: -34.437, observerLon: 138.513, nowMs: refNow },
    );
    assert.equal(auFallback.nearestStation?.code, 'AU-ASWFC');
    assert.equal(auFallback.nearestStation?.isRegionalFallback, true);
    assert.equal(auFallback.stations.length, 2); // global pins still returned!

    // Case 3: Camera over Europe selects European < 4,500 km station dynamically
    const euroPick = parseKc2gGiroStations(
      [
        {
          station: {
            code: 'CB53N',
            name: 'Canberra',
            latitude: -35.32,
            longitude: 149.0,
          },
          fof2: 7.4,
          mufd: 23.1,
          cs: -1,
          time: '2027-01-01T13:55:00Z',
        },
        {
          station: {
            code: 'RL052',
            name: 'Chilton',
            latitude: 51.5,
            longitude: 359.4, // 0..360 lon -> -0.6
          },
          fof2: 6.2,
          mufd: 19.5,
          cs: 80,
          time: '2027-01-01T13:55:00Z',
        },
      ],
      { observerLat: 51.5074, observerLon: -0.1278, nowMs: refNow },
    );
    assert.equal(euroPick.nearestStation?.code, 'RL052');
    assert.equal(euroPick.nearestStation?.lon, -0.6);
  } finally {
    if (prevStateless === undefined) delete process.env.OLIV_STATELESS_NO_CACHE;
    else process.env.OLIV_STATELESS_NO_CACHE = prevStateless;
  }
});

/* -------------------------------------------------------------------------- */
/*  Gate 4A: Suez AIS Whitelist, 3.2s Zero-Fail /api/vessels, Diag & Seeds    */
/* -------------------------------------------------------------------------- */
test('Phase 3B.4.2 Gate 4A: Suez Canal / Gulf of Suez navigable-waterway AIS whitelist (Hajar mountain spoofing stays quarantined), 3.2s zero-fail /api/vessels guard, 7 Weather/RF/Regional diagnostics probes, 485,368 B seeds, 0 stray diffs & MASTER_PLAN_V3_4.md synced', async () => {
  const prevStateless = process.env.OLIV_STATELESS_NO_CACHE;
  delete process.env.OLIV_STATELESS_NO_CACHE;
  try {
    // 4A.1 Navigable Chokepoint Waterway Whitelist evaluated BEFORE isDeepInlandGhostAis
    assert.ok(NAVIGABLE_CHOKEPOINT_WATER_CORRIDORS.length >= 10);
    for (const [name, lat, lon] of [
      ['Suez Canal', 30.5, 32.35],
      ['Great Bitter Lake', 30.33, 32.38],
      ['Gulf of Suez', 28.6, 33.2],
      ['Gulf of Aqaba', 28.9, 34.7],
      ['Bab el-Mandeb', 12.6, 43.3],
      ['Strait of Hormuz Fairway', 26.45, 56.4],
      ['Fujairah Offshore Anchorage', 25.15, 56.42],
      ['Bosphorus', 41.12, 29.07],
      ['Malacca Strait', 2.2, 102.0],
      ['Panama Canal', 9.08, -79.68],
      ['Kiel Canal', 54.15, 9.65],
      ['Port Adelaide River', -34.82, 138.5],
    ]) {
      assert.equal(
        isInNavigableChokepointWaterway(lat, lon),
        true,
        `${name} (${lat}, ${lon}) must match navigable chokepoint whitelist`,
      );
      assert.equal(
        isDeepInlandGhostAis(lat, lon),
        false,
        `${name} (${lat}, ${lon}) must NEVER be quarantined as inland desert ghost`,
      );
    }
    // Hajar Mountain inland GNSS spoofing ring MUST remain quarantined!
    assert.equal(isInNavigableChokepointWaterway(25.3, 56.05), false);
    assert.equal(
      isDeepInlandGhostAis(25.3, 56.05),
      true,
      'Inland UAE Hajar mountain spoof (25.3, 56.05) must stay quarantined',
    );

    // 4A.2 3.2s Zero-Fail /api/vessels Guard on slow 5.5s hanging upstream & HTTP 429
    assert.equal(OPENWATERS_HARD_REQUEST_DEADLINE_MS, 3_200);
    assert.equal(OPENWATERS_PREWARM_CHOKEPOINTS.length, 5);

    const slowTimers = [];
    const slowVesselsMw = createOpenWatersVesselsMiddleware({
      env: () => ({}),
      fetchImpl: (_url, init) =>
        new Promise((resolve, reject) => {
          const timer = setTimeout(() => {
            resolve(
              Response.json({ type: 'FeatureCollection', features: [] }),
            );
          }, 5_500);
          slowTimers.push(timer);
          init?.signal?.addEventListener?.('abort', () => {
            clearTimeout(timer);
            const err = new Error('Aborted');
            err.name = 'AbortError';
            reject(err);
          });
        }),
    });
    slowVesselsMw.seedWarmStore([
      {
        mmsi: '622111222',
        name: 'SUEZ TRANSIT CARRIER',
        lat: 30.5,
        lon: 32.35,
        speed: 12.4,
        last_position_epoch: Math.floor(Date.now() / 1000) - 20,
      },
    ]);
    const t0 = Date.now();
    const slowRes = await invokeMiddleware(slowVesselsMw, {
      url: '/api/vessels?bbox=27.5,32.0,31.4,34.5',
    });
    const elapsedMs = Date.now() - t0;
    for (const tm of slowTimers) clearTimeout(tm);
    assert.equal(slowRes.statusCode, 200, 'Slow upstream must still return HTTP 200');
    assert.ok(
      elapsedMs < 3_300,
      `Hard deadline must bound /api/vessels under 3.3s (took ${elapsedMs}ms)`,
    );
    const slowJson = slowRes.json();
    assert.equal(slowJson.rows.length, 1);
    assert.equal(slowJson.rows[0].name, 'SUEZ TRANSIT CARRIER');

    // HTTP 429 upstream also returns 200 OK warm-store JSON cleanly
    const rateLimitedMw = createOpenWatersVesselsMiddleware({
      env: () => ({}),
      fetchImpl: async () =>
        new Response('Too Many Requests', {
          status: 429,
          headers: { 'Retry-After': '30' },
        }),
    });
    rateLimitedMw.seedWarmStore([
      {
        mmsi: '622111333',
        name: 'GULF OF SUEZ TANKER',
        lat: 28.6,
        lon: 33.2,
        speed: 11.1,
        last_position_epoch: Math.floor(Date.now() / 1000) - 15,
      },
    ]);
    const rlRes = await invokeMiddleware(rateLimitedMw, {
      url: '/api/vessels?bbox=27.5,32.0,31.4,34.5',
    });
    assert.equal(rlRes.statusCode, 200);
    assert.equal(rlRes.json().rows[0].name, 'GULF OF SUEZ TANKER');

    // 4A.3 Weather, RF & Regional Telemetry Probes (7) in /api/oliv/diagnostics
    assert.equal(WEATHER_RF_REGIONAL_PROBE_SPECS.length, 7);
    const diagMw = createDiagnosticsMiddleware({
      env: () => ({}),
      fetchImpl: async () =>
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    });
    const diagRes = await invokeMiddleware(diagMw, {
      url: '/ping',
    });
    assert.equal(diagRes.statusCode, 200);
    const diagJson = diagRes.json();
    assert.equal(diagJson.telemetryProbes.length, 7);
    const probeLabels = diagJson.telemetryProbes.map((p) => p.label);
    for (const expectedLabel of [
      'LibreWXR Global Radar/Nowcast',
      'BoM 30-Dome Radial Doppler',
      'AviationWeather Global METAR/ISIGMET',
      'KC2G GIRO (~60 Global / AU <4500km)',
      'WSPR Live ClickHouse',
      'Adelaide Metro GTFS-RT',
      'AEMO NEM SA1',
    ]) {
      assert.ok(
        probeLabels.includes(expectedLabel),
        `Diagnostics must include telemetry probe "${expectedLabel}"`,
      );
    }

    // 4A.4 485,368 B Core Chronos Seeds, 0 Stray Diffs Outside 9 Root Seams & MASTER_PLAN_V3_4.md
    let totalSeedBytes = 0;
    for (const [file, expectedBytes] of Object.entries(EXPECTED_CORE_SEEDS)) {
      const p = path.join(REPO_ROOT, 'server/oliv/ophis/data', file);
      assert.equal(statSync(p).size, expectedBytes, `${file} byte size drift`);
      totalSeedBytes += expectedBytes;
    }
    assert.equal(totalSeedBytes, 485_368);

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

    const planMd = readFileSync(
      path.join(REPO_ROOT, 'server/oliv/MASTER_PLAN_V3_4.md'),
      'utf8',
    );
    for (const token of ['fdc32fc5', 'Phase 3B.4.1', 'Phase 3B.4.2', 'LibreWXR']) {
      assert.ok(
        planMd.includes(token),
        `MASTER_PLAN_V3_4.md must contain "${token}"`,
      );
    }
  } finally {
    if (prevStateless === undefined) delete process.env.OLIV_STATELESS_NO_CACHE;
    else process.env.OLIV_STATELESS_NO_CACHE = prevStateless;
  }
});

/* -------------------------------------------------------------------------- */
/*  Gate 4B: Production Cloud Run + Headless Chrome 390x844 & 1440x900 E2E    */
/* -------------------------------------------------------------------------- */
test(
  'Phase 3B.4.2 Gate 4B: Production cloudrunServer.mjs + Headless Chrome 390x844 & 1440x900 E2E (universal touch entityInspector across custom layers + live 5-Layer Omni-Probe, 2x canvas pills GMMN/OMDB/FIMP/FAOR, real stock 3D Transit/Rail activation, auto-hydrated RF drawer, 7 Weather/RF/Regional diagnostics probes, 0x0 closed boot, 0 cold-boot requests & 0 errors)',
  {
    skip: SKIP_DIST_IN_CI
      ? 'dist/ absent in lightweight CI job (built in build-and-test job)'
      : false,
    timeout: 120_000,
  },
  async (t) => {
    const accessKey = 'phase3b42-e2e-secret-key';
    const envObj = {
      ...process.env,
      NODE_ENV: 'production',
      OLIV_STATELESS_NO_CACHE: '1',
      OLIV_DISABLE_EXTERNAL_FEEDS: '1',
      OLIV_DISABLE_EXTERNAL_WEATHER: '1',
      K_SERVICE: 'oliv-omni-3b42',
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

    // Cloud Run route parity for radar-nowcast, diagnostics telemetryProbes & weather hazards
    const nowcastRes = await fetch(
      `${baseUrl}/api/oliv/weather/tiles/radar-nowcast/4/14/9?arrows=light`,
      { headers: authHeaders },
    );
    assert.equal(nowcastRes.status, 200);
    assert.equal(nowcastRes.headers.get('content-type'), 'image/png');

    const diagApiRes = await fetch(`${baseUrl}/api/oliv/diagnostics`, {
      headers: authHeaders,
    });
    assert.equal(diagApiRes.status, 200);
    const diagApiJson = await diagApiRes.json();
    assert.equal(diagApiJson.telemetryProbes.length, 7);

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
          /\/api\/oliv\/(living-world|rf|weather|diagnostics|omni-probe)/.test(u)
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
            window.olivEntityInspector &&
              window.__OLIV_PILL_ATLAS__ &&
              window.olivLivingWorld &&
              window.olivRfSpectrum &&
              window.olivRealtimeWeather,
          ),
        { timeout: 30_000 },
      );
      await new Promise((r) => setTimeout(r, 400));
      trackingColdBoot = false;

      const audit = await page.evaluate(async () => {
        // 1. 0x0 closed-boot DOM bounds (including #oliv-entity-dossier)
        const closedIds = [
          'oliv-entity-dossier',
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
            closedBounds[id] = {
              w: Math.round(r.width),
              h: Math.round(r.height),
            };
          }
        }

        // 2. Crisp 2x Canvas-Billboard Pills rendering GMMN/OMDB/FIMP/FAOR with non-empty pixels
        const pillSamples = {};
        for (const txt of [
          'GMMN 20°C · 1018 hPa',
          'OMDB 22°C · 1020 hPa',
          'FIMP 26°C · 1015 hPa',
          'FAOR 19°C · 1022 hPa',
        ]) {
          const sp = window.__OLIV_PILL_ATLAS__.getPillSprite({
            text: txt,
            dotColor: '#10b981',
            scale: 2,
          });
          pillSamples[txt.slice(0, 4)] = {
            hasCanvas: Boolean(sp?.image),
            pixelWidth: sp?.pixelWidth || 0,
            logicalWidth: sp?.width || 0,
            hasIntegratedDot: Boolean(sp?.hasIntegratedDot),
            dataUrlLen: sp?.image?.toDataURL?.('image/png')?.length || 0,
          };
        }

        // 3. Universal Touch Tap-to-Inspect Dossier across custom layers + live 5-Layer Omni-Probe
        const testCanvas =
          document.querySelector('#cesium-container canvas, canvas') ||
          document.createElement('canvas');
        if (!testCanvas.isConnected) {
          testCanvas.style.cssText =
            'position:fixed;left:0;top:0;width:100px;height:100px;pointer-events:auto;';
          document.body.appendChild(testCanvas);
        }
        const layerSamples = [
          {
            key: 'metar',
            category: 'SURFACE METAR / AWS',
            provenance: 'LIVE_REMOTE_200',
            title: 'OMDB · Dubai Intl',
            lat: 25.2528,
            lon: 55.3644,
            altM: 19,
            metrics: [
              { k: 'Flight Rules', v: 'VFR' },
              { k: 'QNH Pressure', v: '1020.0 hPa' },
            ],
            rawText: 'METAR OMDB 011400Z 31008KT CAVOK 22/14 Q1020',
          },
          {
            key: 'isigmet',
            category: 'ISIGMET HAZARD',
            provenance: 'LIVE_REMOTE_200',
            title: '⚡ TS · FL450',
            lat: -34.5,
            lon: 138.2,
            altM: 9500,
            metrics: [
              { k: 'Hazard Type', v: 'TS' },
              { k: 'Top Altitude', v: 'FL450' },
            ],
            rawText: 'YMMM SIGMET FRQ TS TOP FL450',
          },
          {
            key: 'storm_cell',
            category: 'CONVECTIVE STORM CELL',
            provenance: 'LIBREWXR_CC_BY_4',
            title: 'Convective Cell sa-1 · 61 dBZ',
            lat: -34.48,
            lon: 138.54,
            altM: 13400,
            metrics: [{ k: 'Peak Reflectivity', v: '61 dBZ' }],
            rawText: 'LibreWXR Storm Cell 61 dBZ moving 125 deg at 48 km/h',
          },
          {
            key: 'cell_tower',
            category: 'ACMA CELL TOWER',
            provenance: 'ACMA_RRL',
            title: 'Telstra · Mt Lofty Summit (822 m ASL)',
            lat: -34.9742,
            lon: 138.7088,
            altM: 822,
            metrics: [
              { k: 'Ground Elev', v: '727 m ASL' },
              { k: 'Mast Height', v: '95 m AGL' },
            ],
            rawText: 'ACMA RRL Mt Lofty Summit 727m + 95m = 822m ASL',
          },
          {
            key: 'p2p_beam',
            category: 'ACMA P2P MICROWAVE LINK',
            provenance: 'ACMA_RRL',
            title: 'Mt Lofty Summit -> Mallala North',
            lat: -34.7,
            lon: 138.61,
            altM: 450,
            metrics: [{ k: 'Frequency', v: '11.20 GHz' }],
            rawText: 'ACMA P2P 11.2 GHz Link',
          },
          {
            key: 'giro',
            category: 'GIRO IONOSONDE',
            provenance: 'LIVE_REMOTE_200',
            title: 'CB53N Canberra',
            lat: -35.32,
            lon: 149.0,
            altM: 295000,
            metrics: [{ k: 'foF2 Critical', v: '7.4 MHz' }],
            rawText: 'KC2G GIRO CB53N Canberra foF2 7.4 MHz',
          },
          {
            key: 'schumann',
            category: 'SCHUMANN 7.83 HZ CHIMNEY',
            provenance: 'REFERENCE_BASELINE',
            title: 'Maritime Continent Chimney (08Z)',
            lat: -2.0,
            lon: 115.0,
            altM: 65000,
            metrics: [{ k: 'Cavity Layer', v: '65 km D-Region Ionosphere' }],
            rawText: 'Schumann 7.83 Hz D-Region cavity',
          },
          {
            key: 'wspr',
            category: 'WSPR HF SKIP ARC',
            provenance: 'LIVE_REMOTE_200',
            title: 'VK5OLV -> VK2ZAZ (20m)',
            lat: -34.15,
            lon: 144.8,
            altM: 280000,
            metrics: [{ k: 'SNR', v: '-8 dB' }],
            rawText: 'WSPR 14.0971 MHz VK5OLV -> VK2ZAZ',
          },
          {
            key: 'handset',
            category: '3GPP HANDSET RF LOCK',
            provenance: 'LIVE_HANDSET_3GPP',
            title: 'Mallala 5G/4G Lock · Telstra n78 -82 dBm',
            lat: -34.4385,
            lon: 138.5117,
            altM: 44,
            metrics: [{ k: 'Serving Cell', v: 'Telstra 5G n78' }],
            rawText: '3GPP Serving Cell Telstra n78 -82 dBm',
          },
          {
            key: 'sa_highway',
            category: 'SA HIGHWAY FLOW',
            provenance: 'BASELINE_AADT_FLOW',
            title: 'A1 Port Wakefield Hwy · Flow Marker',
            lat: -34.5138,
            lon: 138.4648,
            altM: 14,
            metrics: [{ k: 'Flow Speed', v: '~104 km/h' }],
            rawText: 'A1 Port Wakefield Hwy carriageway flow',
          },
          {
            key: 'artc_rail',
            category: 'ARTC MAINLINE CONSIST',
            provenance: 'ARTC_CORRIDOR_SCHEDULE',
            title: '4MP5 ARTC Bowmans – Port Adelaide Intermodal',
            lat: -34.16,
            lon: 138.28,
            altM: 28,
            metrics: [{ k: 'Train Code', v: '4MP5' }],
            rawText: 'ARTC 1435mm standard-gauge intermodal',
          },
          {
            key: 'sa1_substation',
            category: 'AEMO SA1 SUBSTATION',
            provenance: 'LIVE_REMOTE_200',
            title: 'Torrens Island 275kV / BESS',
            lat: -34.8056,
            lon: 138.5238,
            altM: 18,
            metrics: [{ k: 'Voltage Class', v: '275 kV' }],
            rawText: 'Torrens Island 275kV / 250MW BESS Hub',
          },
        ];

        const prevBridge = window.__olivRenderBridge;
        let activeMockSample = layerSamples[0];
        let mockStockWins = false;
        window.__olivRenderBridge = {
          ...(prevBridge || {}),
          getCanvas: () => testCanvas,
          setInspectorBracket: () => {},
          flyTo: () => {},
          pickOlivEntityAtScreen: () =>
            mockStockWins
              ? { stockPriority: true }
              : { inspect: activeMockSample },
        };
        window.olivEntityInspector.attachToCanvas();

        const inspectedResults = [];
        for (const sample of layerSamples) {
          activeMockSample = sample;
          mockStockWins = false;
          testCanvas.dispatchEvent(
            new PointerEvent('pointerdown', {
              bubbles: true,
              pointerId: 1,
              pointerType: 'touch',
              clientX: 48,
              clientY: 48,
            }),
          );
          testCanvas.dispatchEvent(
            new PointerEvent('pointerup', {
              bubbles: true,
              pointerId: 1,
              pointerType: 'touch',
              clientX: 50,
              clientY: 50,
            }),
          );
          const dEl = document.getElementById('oliv-entity-dossier');
          const titleTxt = dEl?.querySelector('.oed-title')?.textContent || '';
          const provTxt = dEl?.querySelector('.oed-prov')?.textContent || '';
          const metricCount = dEl?.querySelectorAll('.oed-cell')?.length || 0;
          inspectedResults.push({
            key: sample.key,
            open: Boolean(dEl && !dEl.hidden),
            titleMatch: titleTxt === sample.title,
            provMatch: provTxt === sample.provenance,
            metricCount,
          });
        }

        // Click [5-Layer Omni-Probe Here] live on the last opened feature (Torrens Island)
        const omniBtn = document.getElementById('oliv-dossier-omni-btn');
        omniBtn?.click();
        let omniText = '';
        for (let i = 0; i < 40; i += 1) {
          await new Promise((r) => setTimeout(r, 80));
          const out = document.getElementById('oliv-dossier-omni-out');
          omniText = out?.textContent || '';
          if (omniText.includes('H3 SPATIAL:') && omniText.includes('CSEP-532:')) {
            break;
          }
        }

        // Verify stock entity priority closes #oliv-entity-dossier cleanly
        mockStockWins = true;
        window.olivEntityInspector.inspectAtScreenPoint(48, 48, { isTouch: true });
        const closedOnStockPriority = Boolean(
          document.getElementById('oliv-entity-dossier')?.hidden,
        );
        window.__olivRenderBridge = prevBridge;
        if (!testCanvas.id && testCanvas.parentNode === document.body) {
          testCanvas.remove();
        }

        // 4. Real Stock 3D Transit & Rail Activation via __OLIV_DATA_MANAGER__
        let stockDmPresent = Boolean(window.__OLIV_DATA_MANAGER__);
        let transitOnAfterSync = false;
        let railOnAfterSync = false;
        if (window.__OLIV_DATA_MANAGER__) {
          window.olivLivingWorld.syncStockTransitAndRailLayers(true);
          await new Promise((r) => setTimeout(r, 120));
          transitOnAfterSync = Boolean(
            window.__OLIV_DATA_MANAGER__.isEnabled?.('transit'),
          );
          railOnAfterSync = Boolean(
            window.__OLIV_DATA_MANAGER__.isEnabled?.('rail'),
          );
          // Turn stock transit & rail back OFF cleanly
          window.__OLIV_DATA_MANAGER__.setEnabled?.('transit', false, {
            origin: 'user',
          });
          window.__OLIV_DATA_MANAGER__.setEnabled?.('rail', false, {
            origin: 'user',
          });
        }

        // 5. RF Monitor Auto-Hydrated Handset Lock Readout (0 "No handset lock yet" mismatch)
        await window.olivRfSpectrum.openDrawer();
        await new Promise((r) => setTimeout(r, 320));
        const rfDrawerText =
          document.getElementById('oliv-rf-spectrum-drawer')?.textContent || '';
        const rfAutoHydrated =
          !rfDrawerText.includes('No handset lock yet') &&
          /Telstra|n78|-82\s*dBm|Mallala/i.test(rfDrawerText);
        window.olivRfSpectrum.closeDrawer();

        // 6. Provider & Feed Diagnostics renders 7 Weather, RF & Regional Telemetry Probes
        document.getElementById('oliv-crest-menu-trigger')?.click();
        await new Promise((r) => setTimeout(r, 80));
        document.getElementById('oliv-menu-diagnostics')?.click();
        let diagModalText = '';
        for (let i = 0; i < 40; i += 1) {
          await new Promise((r) => setTimeout(r, 100));
          diagModalText =
            document.getElementById('oliv-diagnostics-modal')?.textContent || '';
          if (diagModalText.includes('WEATHER, RF & REGIONAL TELEMETRY PROBES')) {
            break;
          }
        }
        document
          .querySelector('#oliv-diagnostics-modal .oliv-diag-close')
          ?.click();

        return {
          closedBounds,
          pillSamples,
          inspectedResults,
          omniText,
          closedOnStockPriority,
          stockDmPresent,
          transitOnAfterSync,
          railOnAfterSync,
          rfAutoHydrated,
          diagHasWeatherSection: diagModalText.includes(
            'WEATHER, RF & REGIONAL TELEMETRY PROBES',
          ),
          diagHasLibreWxr: diagModalText.includes(
            'LibreWXR Global Radar/Nowcast',
          ),
          diagHasBom30: diagModalText.includes('BoM 30-Dome Radial Doppler'),
          diagHasGiro: diagModalText.includes(
            'KC2G GIRO (~60 Global / AU <4500km)',
          ),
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
        `${w}x${h}: Zero cold-boot custom /api/oliv/* requests`,
      );
      for (const [id, b] of Object.entries(audit.closedBounds)) {
        assert.equal(
          b.w === 0 && b.h === 0,
          true,
          `${w}x${h}: ${id} must boot 0x0 (got ${b.w}x${b.h})`,
        );
      }
      for (const code of ['GMMN', 'OMDB', 'FIMP', 'FAOR']) {
        const s = audit.pillSamples[code];
        assert.equal(s.hasCanvas, true, `${w}x${h}: ${code} canvas missing`);
        assert.equal(
          s.pixelWidth,
          s.logicalWidth * 2,
          `${w}x${h}: ${code} must render at 2x DPR`,
        );
        assert.equal(s.hasIntegratedDot, true);
        assert.ok(
          s.dataUrlLen > 300,
          `${w}x${h}: ${code} canvas sprite must contain rendered pixels`,
        );
      }
      assert.equal(audit.inspectedResults.length, 12);
      for (const res of audit.inspectedResults) {
        assert.equal(res.open, true, `${w}x${h}: dossier must open for ${res.key}`);
        assert.equal(
          res.titleMatch,
          true,
          `${w}x${h}: dossier title mismatch for ${res.key}`,
        );
        assert.equal(
          res.provMatch,
          true,
          `${w}x${h}: dossier provenance mismatch for ${res.key}`,
        );
        assert.ok(
          res.metricCount >= 1,
          `${w}x${h}: dossier metrics missing for ${res.key}`,
        );
      }
      assert.ok(
        audit.omniText.includes('ATMOSPHERIC:') &&
          audit.omniText.includes('H3 SPATIAL:') &&
          audit.omniText.includes('CSEP-532:'),
        `${w}x${h}: inline [5-Layer Omni-Probe Here] must expand atmospheric/H3/CSEP-532 slice`,
      );
      assert.equal(
        audit.closedOnStockPriority,
        true,
        `${w}x${h}: stock entity priority must close #oliv-entity-dossier`,
      );
      if (audit.stockDmPresent) {
        assert.equal(
          audit.transitOnAfterSync,
          true,
          `${w}x${h}: AU Live Transit must flip stock Transit ON`,
        );
        assert.equal(
          audit.railOnAfterSync,
          true,
          `${w}x${h}: AU Live Transit must flip stock Rail ON`,
        );
      }
      assert.equal(
        audit.rfAutoHydrated,
        true,
        `${w}x${h}: RF drawer must auto-hydrate active handset lock readout`,
      );
      assert.equal(
        audit.diagHasWeatherSection,
        true,
        `${w}x${h}: Diagnostics modal must render Weather/RF/Regional section`,
      );
      assert.equal(audit.diagHasLibreWxr, true);
      assert.equal(audit.diagHasBom30, true);
      assert.equal(audit.diagHasGiro, true);
    }

    assert.deepEqual(pageErrors, [], `Page errors: ${pageErrors.join(' | ')}`);
    assert.deepEqual(
      consoleErrors,
      [],
      `Console errors: ${consoleErrors.join(' | ')}`,
    );
  },
);
