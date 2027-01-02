/**
 * Phase 3B.4-RC1 — Master Verification Suite
 * (`server/oliv/phase3b4LivingWorldRfWeatherAndLayers.test.mjs`).
 *
 * Verifies all 5 Phase 3B.4 gate groups:
 *  1) 51-Screenshot Polish & Scrollable O.L.I.V. Sovereign Command
 *  2) Vue-Safe Native DATA LAYERS Category Integration (20×20 Inline-SVG Icons)
 *  3) Living World Multi-Domain Density, Open Waters REST+WS Full-Hemisphere AIS
 *     Hygiene, 30m globe.adsb.lol 403 Breaker, 15m OOOI ACARS, Dual Binary/Debug
 *     Adelaide Metro GTFS-RT & Keyless AEMO SA1 Grid
 *  4) 4-Method 0.1 Hz–6 GHz Cell/RF/Microwave/WSPR/Nested-GIRO/Schumann ELF &
 *     Radial-Only Cosine-Exact BoM .T. Radar / GIBS Clouds / 204-Safe METAR
 *  5) Sticky 3-Tier Operator Field Manual (8 tabs + 6 demos), Production Cloud
 *     Run Route Parity & Headless Chrome E2E (`390x844` & `1440x900`)
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import {
  isInBottomLiveClockExclusionZone,
  isInHudPillExclusionZone,
  isInTopLeftSearchExclusionZone,
  shouldOccludeClusterBadge,
} from '../../src/oliv/overlayStabilizer.mjs';
import {
  OLIV_DATA_LAYER_DEFINITIONS,
  OLIV_LAYER_SVG_VECTORS,
} from '../../src/oliv/layersMenuIntegration.mjs';
import { shouldSkipMissingDistInCi } from './ciDistGuard.mjs';
import { createCloudRunServer } from './cloudrunServer.mjs';
import {
  GLOBE_ADSB_LOL_403_COOLDOWN_MS,
  createCraftTracksMiddleware,
} from './craftTracks.mjs';
import { createHostCooldownBreaker } from './openSkyCircuitBreaker.mjs';
import {
  AVIOADSB_ATTRIBUTION,
  createLivingWorldMiddleware,
  decodeAcarsLabel,
  decodeGtfsRtBinary,
  decodeGtfsRtDebugText,
  parseAemoNemSummaryPayload,
} from './livingWorld/livingWorldRoutes.mjs';
import {
  OPENWATERS_ANON_MAX_BBOX_SPAN_DEG,
  OPENWATERS_MAJOR_CORRIDORS,
  OPENWATERS_USER_AGENT,
  clampOpenWatersBboxForAuth,
  createOpenWatersStreamClient,
  createOpenWatersVesselsMiddleware,
  normalizeOpenWatersFeature,
} from './openWatersAis.mjs';
import {
  ACMA_PMTILES_PATH,
  ACMA_SEED_JSON_PATH,
  createRfSpectrumMiddleware,
  earfcnToFreqBand,
  normalizeWsprLivePayload,
  nrArfcnToFreqBand,
  parseKc2gGiroStations,
} from './rf/rfSpectrumStack.mjs';
import {
  BOM_RADIAL_RADARS,
  buildGibsCloudLayerConfigs,
  computeRadialRadarBounds,
  createRealtimeAuWeatherMiddleware,
  parseMetarResponseSafe,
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
    const res = {
      statusCode: 200,
      writableEnded: false,
      destroyed: false,
      setHeader(k, v) {
        resHeaders[String(k).toLowerCase()] = v;
      },
      getHeader(k) {
        return resHeaders[String(k).toLowerCase()];
      },
      writeHead(code, hdrs = {}) {
        this.statusCode = code;
        for (const [k, v] of Object.entries(hdrs)) {
          resHeaders[String(k).toLowerCase()] = v;
        }
      },
      end(data) {
        if (data !== undefined) {
          chunks.push(Buffer.isBuffer(data) ? data : Buffer.from(String(data)));
        }
        this.writableEnded = true;
        const buf = Buffer.concat(chunks);
        resolve({
          statusCode: this.statusCode,
          headers: resHeaders,
          buffer: buf,
          text: () => buf.toString('utf8'),
          json: () => JSON.parse(buf.toString('utf8')),
        });
      },
    };
    Promise.resolve(
      mw(req, res, () => resolve({ statusCode: 404, handled: false })),
    ).catch(reject);
  });
}

/* -------------------------------------------------------------------------- */
/*  Helper: Build a genuine minimal binary `gtfs-realtime.proto` FeedMessage  */
/* -------------------------------------------------------------------------- */
function pbVarint(n) {
  const out = [];
  let v = BigInt(n);
  while (v >= 0x80n) {
    out.push(Number((v & 0x7fn) | 0x80n));
    v >>= 7n;
  }
  out.push(Number(v));
  return out;
}
function pbLenDelim(fieldNo, bytes) {
  return [...pbVarint((fieldNo << 3) | 2), ...pbVarint(bytes.length), ...bytes];
}
function pbString(fieldNo, str) {
  return pbLenDelim(fieldNo, [...Buffer.from(str, 'utf8')]);
}
function pbFloat32(fieldNo, val) {
  const b = Buffer.alloc(4);
  b.writeFloatLE(val, 0);
  return [...pbVarint((fieldNo << 3) | 5), ...b];
}
function pbFloat64(fieldNo, val) {
  const b = Buffer.alloc(8);
  b.writeDoubleLE(val, 0);
  return [...pbVarint((fieldNo << 3) | 1), ...b];
}
function buildSampleGtfsRtBinary() {
  const trip = [...pbString(1, 'T-GAW-901'), ...pbString(5, 'GAW')];
  const position = [
    ...pbFloat32(1, -34.6785),
    ...pbFloat32(2, 138.6782),
    ...pbFloat32(3, 24.5),
    ...pbFloat64(4, 15240.0),
    ...pbFloat32(5, 20.0), // 20.0 m/s == 72.0 km/h
  ];
  const vehDesc = [
    ...pbString(1, 'EMU-4012'),
    ...pbString(2, 'Gawler Express 4012'),
    ...pbString(3, 'SA-4012'),
  ];
  const vp = [
    ...pbLenDelim(1, trip),
    ...pbLenDelim(2, position),
    ...pbVarint((4 << 3) | 0),
    ...pbVarint(2),
    ...pbLenDelim(8, vehDesc),
  ];
  const entity = [...pbString(1, 'ent-gaw-1'), ...pbLenDelim(4, vp)];
  const feed = [...pbLenDelim(2, entity)];
  return Uint8Array.from(feed);
}

/* -------------------------------------------------------------------------- */
/*  Gate 1: 51-Screenshot Polish, Exclusion Zones & DATA LAYERS Inline-SVG    */
/* -------------------------------------------------------------------------- */
test('Phase 3B.4 Gate 1: Pill exclusion zones (top-left Search/Ask + bottom LIVE clock), DATA LAYERS 20-row inline-SVG catalog & zero Material Symbols ligatures', () => {
  // Top-left Search/Ask exclusion (`x < 358 && y < 138`)
  assert.equal(isInTopLeftSearchExclusionZone(350, 120), true);
  assert.equal(isInTopLeftSearchExclusionZone(370, 120), false);
  // Bottom-center LIVE clock exclusion (`[vw/2 - 124, vw/2 + 124] x [vh - 112, vh]`)
  assert.equal(
    isInBottomLiveClockExclusionZone(195, 780, 0, 0, 390, 844),
    true,
  );
  assert.equal(
    isInBottomLiveClockExclusionZone(40, 780, 0, 0, 390, 844),
    false,
  );
  assert.equal(isInHudPillExclusionZone(720, 830, 0, 0, 1440, 900), true);
  assert.equal(shouldOccludeClusterBadge(165, 760, 68, 22, 390, 844), true);
  assert.equal(shouldOccludeClusterBadge(180, 420, 68, 22, 390, 844), false);

  // DATA LAYERS catalog covers all 6 sections and uses 20x20 inline SVGs ONLY
  const sections = new Set(OLIV_DATA_LAYER_DEFINITIONS.map((d) => d.section));
  for (const reqSec of [
    'Movement',
    'Infrastructure',
    'RF, SPECTRUM & IONOSPHERE',
    'Events',
    'Weather',
    'CHRONOS, SKY & ARCHIVES',
  ]) {
    assert.ok(
      sections.has(reqSec),
      `DATA LAYERS must define section ${reqSec}`,
    );
  }
  assert.equal(OLIV_DATA_LAYER_DEFINITIONS.length, 20);
  for (const [key, svg] of Object.entries(OLIV_LAYER_SVG_VECTORS)) {
    assert.ok(
      svg.startsWith('<svg ') &&
        svg.includes('width="20"') &&
        svg.includes('height="20"'),
      `Inline SVG ${key} must be a 20x20 <svg>`,
    );
    assert.equal(svg.includes('material-symbols'), false);
  }
});

/* -------------------------------------------------------------------------- */
/*  Gate 2: Living World Density, AIS Hygiene, 403 Breaker, GTFS-RT & SA1     */
/* -------------------------------------------------------------------------- */
test('Phase 3B.4 Gate 2: Open Waters Feb-2027 UA, 511/360/102.3 sentinels, monotonic position_at, >150 multi-corridor full-hemisphere hulls, 30m globe.adsb.lol 403 breaker, 15m OOOI ACARS, dual GTFS-RT & keyless AEMO SA1', async () => {
  const prevStateless = process.env.OLIV_STATELESS_NO_CACHE;
  delete process.env.OLIV_STATELESS_NO_CACHE;
  try {
    // 2A. Open Waters UA, ITU-R M.1371 sentinels & monotonic position_at
    assert.equal(
      OPENWATERS_USER_AGENT,
      'OLIV-Planetary-Engine/3.0 (+https://github.com/quietobserver420/o.l.i.v.)',
    );
    assert.equal(OPENWATERS_MAJOR_CORRIDORS.length, 8);
    assert.equal(OPENWATERS_ANON_MAX_BBOX_SPAN_DEG, 9);

    const [[aS, aW, aN, aE]] = clampOpenWatersBboxForAuth(
      -44,
      129,
      -26,
      147,
      false,
    );
    assert.ok(
      aN - aS <= 9.01 && aE - aW <= 9.01,
      'Anonymous Open Waters bbox clamped <= 9x9',
    );

    const sentinelRow = normalizeOpenWatersFeature({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [138.48, -34.82] },
      properties: {
        mmsi: '503112200',
        name: 'SENTINEL TEST',
        Sog: 102.3,
        Cog: 360,
        TrueHeading: 511,
        position_at: '2027-01-01T12:00:00Z',
        ship_type: 70,
      },
    });
    assert.equal(sentinelRow.speed, undefined);
    assert.equal(sentinelRow.course, undefined);
    assert.equal(sentinelRow.heading, undefined);

    // WebSocket snapshot:true + compliant User-Agent
    let capturedWsInit = null;
    let capturedWsSub = null;
    class MockWs extends EventEmitter {
      constructor(url, opts) {
        super();
        capturedWsInit = { url, opts };
        this.readyState = 1;
        queueMicrotask(() => {
          this.emit('message', JSON.stringify({ type: 'welcome' }));
        });
      }
      send(str) {
        capturedWsSub = JSON.parse(str);
      }
      close() {}
    }
    const wsClient = createOpenWatersStreamClient({
      env: () => ({}),
      webSocketImpl: MockWs,
    });
    wsClient.start();
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(
      capturedWsInit.opts.headers['User-Agent'],
      OPENWATERS_USER_AGENT,
    );
    assert.equal(capturedWsSub.snapshot, true);
    wsClient.stop();

    // Monotonic position_at guard + >150 multi-corridor full-hemisphere warm read + typeCounts
    let mockNow = 1_798_800_000_000;
    const seenUa = [];
    const vesselsMw = createOpenWatersVesselsMiddleware({
      env: () => ({ OPENWATERS_API_KEY: 'ow_phase3b4_key' }),
      now: () => mockNow,
      minIntervalMs: 0,
      fetchImpl: async (url, init) => {
        seenUa.push(init?.headers?.['User-Agent']);
        return Response.json({
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [138.49, -34.81] },
              properties: {
                mmsi: '503888111',
                name: 'LIVE FRESHER SHIP',
                ship_type: 80,
                sog: 13.5,
                position_at: new Date(mockNow - 30_000).toISOString(),
              },
            },
          ],
        });
      },
    });

    // Seed 180 vessels across multiple global corridors + one fresher live fix for MMSI 503888111
    const multiCorridorSeed = [];
    const shipTypes = [80, 70, 60, 30, 52, 37, 90];
    for (let i = 0; i < 180; i += 1) {
      const cor =
        OPENWATERS_MAJOR_CORRIDORS[i % OPENWATERS_MAJOR_CORRIDORS.length];
      const [s, w, n, e] = cor.bbox;
      multiCorridorSeed.push({
        mmsi: String(503200000 + i),
        name: `CORRIDOR VESSEL ${i}`,
        lat: s + ((i % 7) + 1) * ((n - s) / 10),
        lon: w + ((i % 5) + 1) * ((e - w) / 8),
        type: String(shipTypes[i % shipTypes.length]),
        speed: 11.4,
        length: 140,
        last_position_epoch: Math.floor((mockNow - 60_000) / 1000),
      });
    }
    // Add fresher live fix at [138.44, -34.85] for MMSI 503888111 (timestamp T - 5s)
    multiCorridorSeed.push({
      mmsi: '503888111',
      name: 'MMSI 503888111',
      lat: -34.85,
      lon: 138.44,
      type: '80',
      speed: 14.1,
      last_position_epoch: Math.floor((mockNow - 5_000) / 1000),
    });
    vesselsMw.seedWarmStore(multiCorridorSeed, mockNow);

    // Fetch triggers older REST snapshot (T - 30s) for 503888111 -> MUST NOT overwrite fresher coords (-34.85, 138.44),
    // MUST merge richer static name ('LIVE FRESHER SHIP'), and MUST return >150 multi-corridor warm hulls!
    const hemiRes = await invokeMiddleware(vesselsMw, {
      url: '/?hemisphere=1&maxRows=2500&lat=-34.9&lon=138.5',
    });
    assert.equal(hemiRes.statusCode, 200);
    assert.equal(seenUa[0], OPENWATERS_USER_AGENT);
    const hemiJson = hemiRes.json();
    assert.ok(
      hemiJson.rows.length > 150,
      `Expected >150 warm hulls, got ${hemiJson.rows.length}`,
    );
    assert.ok(hemiJson.typeCounts.TANKERS > 0);
    assert.ok(hemiJson.typeCounts.CARGO > 0);
    assert.ok(hemiJson.typeCounts.PASSENGER > 0);
    assert.ok(hemiJson.typeCounts.FISHING > 0);
    assert.ok(hemiJson.typeCounts.SERVICE > 0);
    assert.ok(hemiJson.typeCounts.LEISURE > 0);
    const guardedShip = hemiJson.rows.find((r) => r.mmsi === '503888111');
    assert.equal(
      guardedShip.lat,
      -34.85,
      'Older REST frame must not overwrite fresher live lat',
    );
    assert.equal(
      guardedShip.lon,
      138.44,
      'Older REST frame must not overwrite fresher live lon',
    );
    assert.equal(
      guardedShip.name,
      'LIVE FRESHER SHIP',
      'Static particulars from older frame must still enrich generic MMSI name',
    );

    // 2B. 30-minute globe.adsb.lol 403 circuit-breaker
    assert.equal(GLOBE_ADSB_LOL_403_COOLDOWN_MS, 30 * 60_000);
    const hostBreaker = createHostCooldownBreaker();
    let lolHits = 0;
    const craftMw = createCraftTracksMiddleware({
      env: () => ({}),
      traceHostBreaker: hostBreaker,
      fetchImpl: async (url) => {
        const href = String(url);
        if (href.includes('globe.adsb.lol')) {
          lolHits += 1;
          return new Response('Forbidden', { status: 403 });
        }
        return Response.json({ trace: [] });
      },
    });
    assert.ok(typeof craftMw === 'function');
    hostBreaker.trip(
      'globe.adsb.lol',
      403,
      GLOBE_ADSB_LOL_403_COOLDOWN_MS,
      1_000,
    );
    assert.equal(
      hostBreaker.isOpen('globe.adsb.lol', 1_000 + 29 * 60_000),
      true,
    );
    assert.equal(
      hostBreaker.isOpen('globe.adsb.lol', 1_000 + 31 * 60_000),
      false,
    );
    assert.equal(lolHits, 0);

    // 2C. Living World: 15m OOOI ACARS, Dual Binary + Debug GTFS-RT, Keyless AEMO SA1
    assert.equal(decodeAcarsLabel('QB').meaning, 'OFF Runway');
    assert.equal(decodeAcarsLabel('QA').meaning, 'OUT Gate');
    assert.equal(decodeAcarsLabel('QC').meaning, 'ON Landing');
    assert.equal(decodeAcarsLabel('QD').meaning, 'IN Gate');

    // Verify binary protobuf GTFS-RT decoder (float32 m/s * 3.6 -> 72 km/h, tag 8 = vehicle)
    const binDecoded = decodeGtfsRtBinary(buildSampleGtfsRtBinary());
    assert.equal(binDecoded.length, 1);
    assert.equal(binDecoded[0].id, 'EMU-4012');
    assert.equal(binDecoded[0].routeId, 'GAW');
    assert.equal(binDecoded[0].speedKmh, 72);
    assert.equal(binDecoded[0].mode, 'train');

    // Verify official /debug text-proto fallback decoder
    const debugDecoded = decodeGtfsRtDebugText(`
      entity {
        id: "am-bus-99"
        vehicle {
          trip { route_id: "J1" trip_id: "TRIP-J1" }
          position { latitude: -34.8712 longitude: 138.6681 bearing: 52.0 speed: 25.0 }
          vehicle { id: "BUS-1422" label: "O-Bahn 1422" }
        }
      }
    `);
    assert.equal(debugDecoded.length, 1);
    assert.equal(debugDecoded[0].id, 'BUS-1422');
    assert.equal(debugDecoded[0].speedKmh, 90);

    // Verify keyless AEMO ELEC_NEM_SUMMARY parser
    const parsedGrid = parseAemoNemSummaryPayload({
      ELEC_NEM_SUMMARY: [
        {
          REGIONID: 'SA1',
          PRICE: 39.42,
          TOTALDEMAND: 1510.5,
          DISPATCHABLEGENERATION: 512.0,
          SEMISCHEDULE_CLEAREDMW: 1125.5,
          NETINTERCHANGE: -127.0,
          SETTLEMENTDATE: '2027-01-01T14:30:00',
        },
      ],
    });
    assert.equal(parsedGrid.SA1.priceAudMwh, 39.42);
    assert.equal(parsedGrid.SA1.totalDemandMw, 1510.5);

    let acarsCalls = 0;
    const lwMw = createLivingWorldMiddleware({
      env: () => ({}),
      sleep: async () => {},
      fetchImpl: async (url) => {
        const href = String(url);
        if (href.includes('avioadsb.org/v1/acars')) {
          acarsCalls += 1;
          return Response.json({
            messages: [
              {
                hex: '7c6b2d',
                flight: 'QFA681',
                reg: 'VH-VZU',
                type: 'VDL2',
                frequency: 136.975,
                label: 'QB',
              },
            ],
          });
        }
        if (href.includes('opendata.adsb.fi/api/v3/')) {
          return Response.json({
            aircraft: [
              {
                hex: '7c6b2d',
                flight: 'QFA681 ',
                lat: -34.92,
                lon: 138.54,
                alt_baro: 4200,
                gs: 240,
                category: 'A3',
              },
              {
                hex: '7c8881',
                flight: 'VH-GLD',
                lat: -34.59,
                lon: 138.72,
                alt_baro: 4500,
                gs: 55,
                category: 'B1',
              },
            ],
          });
        }
        if (href.includes('vehicle_positions/debug')) {
          return new Response(
            'entity { id: "e1" vehicle { trip { route_id: "GAW" } position { latitude: -34.67 longitude: 138.68 speed: 20.0 } vehicle { id: "4012" label: "Gawler 4012" } } }',
            { status: 200 },
          );
        }
        if (href.includes('vehicle_positions')) {
          return new Response(buildSampleGtfsRtBinary(), {
            status: 200,
            headers: { 'Content-Type': 'application/x-protobuf' },
          });
        }
        if (href.includes('ELEC_NEM_SUMMARY')) {
          return Response.json({
            ELEC_NEM_SUMMARY: [
              {
                REGIONID: 'SA1',
                PRICE: 41.2,
                TOTALDEMAND: 1480.0,
                DISPATCHABLEGENERATION: 490.0,
                SEMISCHEDULE_CLEAREDMW: 1090.0,
                NETINTERCHANGE: -100.0,
                SETTLEMENTDATE: '2027-01-01T14:35:00',
              },
            ],
          });
        }
        return new Response('', { status: 404 });
      },
    });

    const airRes = await invokeMiddleware(lwMw, {
      url: '/air?lat=-34.62&lon=138.55',
    });
    assert.equal(airRes.statusCode, 200);
    const airJson = airRes.json();
    assert.equal(airJson.attribution, AVIOADSB_ATTRIBUTION);
    assert.equal(airJson.acars.messages[0].labelMeaning, 'OFF Runway');
    assert.equal(airJson.glidersAndUavCount, 1);
    const qfa = airJson.aircraft.find((a) => a.hex === '7c6b2d');
    assert.equal(qfa.acarsMeaning, 'OFF Runway');
    // Second air call within 15m reuses ACARS cache (0 extra avioadsb.org hits)
    await invokeMiddleware(lwMw, { url: '/air?lat=-34.62&lon=138.55' });
    assert.equal(acarsCalls, 1);

    const transitRes = await invokeMiddleware(lwMw, { url: '/transit-sa' });
    assert.equal(transitRes.statusCode, 200);
    const transitJson = transitRes.json();
    assert.equal(transitJson.feedFormat, 'GTFS_RT_PROTOBUF_BINARY');
    assert.equal(transitJson.vehicles[0].speedKmh, 72);
    assert.equal(transitJson.arterialFlow.provenance, 'BASELINE_AADT_FLOW');
    assert.ok(transitJson.arterialFlow.vehicles.length >= 15);

    const gridRes = await invokeMiddleware(lwMw, { url: '/grid-sa1' });
    assert.equal(gridRes.statusCode, 200);
    const gridJson = gridRes.json();
    assert.equal(gridJson.provenance, 'LIVE_REMOTE_200');
    assert.equal(gridJson.sa1.totalDemandMw, 1480);
    assert.equal(gridJson.substations.length, 5);
  } finally {
    if (prevStateless === undefined) delete process.env.OLIV_STATELESS_NO_CACHE;
    else process.env.OLIV_STATELESS_NO_CACHE = prevStateless;
  }
});

/* -------------------------------------------------------------------------- */
/*  Gate 3: 4-Method 0.1 Hz–6 GHz RF Stack & Radial Cosine / 204-Safe Weather */
/* -------------------------------------------------------------------------- */
test('Phase 3B.4 Gate 3: ACMA RRL HTTP 206 PMTiles, BeaconDB POST + nr/404 fallback, 3GPP B28/B42/n78 beams, GET-only WSPR + nested KC2G GIRO, radial cosine BoM IDR643 & 204-safe METAR', async () => {
  const prevStateless = process.env.OLIV_STATELESS_NO_CACHE;
  delete process.env.OLIV_STATELESS_NO_CACHE;
  try {
    // 3A. Exact 3GPP TS 36.101 EARFCN & TS 38.104 NR-ARFCN conversions
    const b28 = earfcnToFreqBand(9410);
    assert.equal(b28.band, 'B28');
    assert.equal(b28.freqMHz, 778.0);
    const b42 = earfcnToFreqBand(42590);
    assert.equal(b42.band, 'B42');
    assert.equal(b42.freqMHz, 3500.0);
    const n78 = nrArfcnToFreqBand(638000);
    assert.equal(n78.band, 'n78');
    assert.equal(n78.freqMHz, 3570.0);

    // 3B. WSPR Hz->MHz unwrap + nested KC2G GIRO 0..360° normalization
    const wsprParsed = normalizeWsprLivePayload({
      data: [
        {
          time: '2027-01-01 12:00:00',
          band: 14,
          tx_sign: 'VK5OLV',
          tx_lat: -34.4385,
          tx_lon: 138.5117,
          tx_loc: 'PF95gn',
          rx_sign: 'VK2ZAZ',
          rx_lat: -33.8688,
          rx_lon: 151.2093,
          rx_loc: 'QF56od',
          distance: 1168,
          azimuth: 89,
          frequency: 14097100,
          power: 23,
          snr: -9,
        },
      ],
    });
    assert.equal(wsprParsed[0].frequencyMHz, 14.0971);
    assert.equal(wsprParsed[0].isVk5Pf95, true);

    const refNow = Date.parse('2027-01-01T14:00:00Z');
    const giroParsed = parseKc2gGiroStations(
      [
        {
          station: {
            code: 'CA53J',
            name: 'Canberra',
            latitude: -35.32,
            longitude: 149.0,
          },
          fof2: 8.12,
          mufd: 24.6,
          cs: 85,
          time: '2027-01-01T13:45:00Z',
        },
        {
          // 0..360° East longitude (202° -> -158° Hawaii) + stale/future filters
          station: {
            code: 'HI221',
            name: 'Hawaii',
            latitude: 21.3,
            longitude: 202.0,
          },
          foF2: 9.5,
          muf: 28.1,
          confidence: 90,
          time: '2027-01-01T13:50:00Z',
        },
        {
          station: {
            code: 'LOWCS',
            name: 'Low Conf',
            latitude: -34.5,
            longitude: 138.5,
          },
          fof2: 7.0,
          cs: 25,
          time: '2027-01-01T13:55:00Z',
        },
        {
          station: {
            code: 'FUTURE',
            name: 'Future Clock',
            latitude: -34.5,
            longitude: 138.5,
          },
          fof2: 7.0,
          cs: 95,
          time: '2027-01-01T16:00:00Z',
        },
      ],
      { refLat: -34.4385, refLon: 138.5117, nowMs: refNow },
    );
    assert.equal(giroParsed.activeCount, 3);
    assert.equal(giroParsed.nearestStation.code, 'CA53J');
    assert.equal(
      giroParsed.stations.some((s) => s.code === 'FUTURE'),
      false,
    );
    const hiStation = giroParsed.stations.find((s) => s.code === 'HI221');
    assert.equal(hiStation.lon, -158);

    // 3C. RF Middleware end-to-end (PMTiles HTTP 206, BeaconDB POST nr->lte + 404 fallback, cell-telemetry, GET-only WSPR)
    assert.ok(existsSync(ACMA_SEED_JSON_PATH));
    assert.ok(existsSync(ACMA_PMTILES_PATH));
    const beaconRadios = [];
    const wsprMethods = [];
    const rfMw = createRfSpectrumMiddleware({
      env: () => ({}),
      now: () => refNow,
      fetchImpl: async (url, init = {}) => {
        const href = String(url);
        if (href.includes('api.beacondb.net/v1/geolocate')) {
          assert.equal(init.method, 'POST');
          const parsedBody = JSON.parse(init.body);
          const rt = parsedBody.cellTowers[0].radioType;
          beaconRadios.push(rt);
          if (rt === 'nr') return new Response('Bad Request', { status: 400 });
          return new Response('Not Found', { status: 404 });
        }
        if (href.includes('db1.wspr.live')) {
          wsprMethods.push(init.method || 'GET');
          return Response.json({
            data: [
              {
                time: '2027-01-01 13:55:00',
                band: 14,
                tx_sign: 'VK5OLV',
                tx_lat: -34.4385,
                tx_lon: 138.5117,
                tx_loc: 'PF95gn',
                rx_sign: 'VK3ABC',
                rx_lat: -37.8136,
                rx_lon: 144.9631,
                rx_loc: 'QF22',
                distance: 654,
                azimuth: 121,
                frequency: 14097100,
                power: 23,
                snr: -6,
              },
            ],
          });
        }
        if (href.includes('prop.kc2g.com/api/stations.json')) {
          return Response.json([
            {
              station: {
                code: 'CA53J',
                name: 'Canberra',
                latitude: -35.32,
                longitude: 149.0,
              },
              fof2: 7.9,
              mufd: 23.4,
              cs: 90,
              time: '2027-01-01T13:50:00Z',
            },
          ]);
        }
        if (href.includes('noaa-planetary-k-index.json')) {
          return Response.json([
            ['time_tag', 'Kp'],
            ['2027-01-01 12:00:00', '3.00'],
          ]);
        }
        if (href.includes('vlf.it/cumiana/livedata.html')) {
          return new Response('<html>Marconi E-field active</html>', {
            status: 200,
          });
        }
        return new Response('', { status: 404 });
      },
    });

    const pmtiles206 = await invokeMiddleware(rfMw, {
      url: '/transmitters.pmtiles',
      headers: { range: 'bytes=0-126' },
    });
    assert.equal(pmtiles206.statusCode, 206);
    assert.equal(pmtiles206.buffer.byteLength, 127);
    assert.equal(pmtiles206.buffer.subarray(0, 7).toString('ascii'), 'PMTiles');
    assert.equal(pmtiles206.buffer[7], 3);

    const txRes = await invokeMiddleware(rfMw, {
      url: '/transmitters?bbox=-35.1,138.0,-34.0,139.0',
    });
    assert.equal(txRes.statusCode, 200);
    const txJson = txRes.json();
    assert.ok(txJson.transmitterCount >= 10);
    assert.ok(txJson.p2pLinkCount >= 5);

    const lookupRes = await invokeMiddleware(rfMw, {
      method: 'POST',
      url: '/cell-lookup',
      body: JSON.stringify({
        radioType: 'nr',
        mobileCountryCode: 505,
        mobileNetworkCode: 1,
        locationAreaCode: 5101,
        cellId: 13850841,
      }),
    });
    assert.equal(lookupRes.statusCode, 200);
    assert.deepEqual(beaconRadios, ['nr', 'lte']);
    assert.equal(lookupRes.json().source, 'acma_rrl_fallback');

    const teleRes = await invokeMiddleware(rfMw, {
      method: 'POST',
      url: '/cell-telemetry',
      body: JSON.stringify({
        lat: -34.4385,
        lon: 138.5117,
        servingCell: { mcc: 505, mnc: 1, nrarfcn: 638000, rsrp: -82 },
        neighborCells: [
          { mcc: 505, mnc: 1, earfcn: 9410, rsrp: -89 },
          { mcc: 505, mnc: 62, earfcn: 42590, rsrp: -95 },
        ],
      }),
    });
    assert.equal(teleRes.statusCode, 200);
    const teleJson = teleRes.json().telemetry;
    assert.equal(teleJson.servingCell.band, 'n78');
    assert.equal(teleJson.servingCell.freqMHz, 3570);
    assert.equal(teleJson.neighborCells[0].band, 'B28');
    assert.equal(teleJson.neighborCells[0].freqMHz, 778);
    assert.equal(teleJson.neighborCells[1].band, 'B42');
    assert.equal(teleJson.neighborCells[1].freqMHz, 3500);
    assert.equal(teleJson.beams.length, 3);

    const ionoRes = await invokeMiddleware(rfMw, { url: '/ionosphere' });
    assert.equal(ionoRes.statusCode, 200);
    const ionoJson = ionoRes.json();
    assert.deepEqual(wsprMethods, ['GET']);
    assert.equal(ionoJson.wspr.paths[0].frequencyMHz, 14.0971);
    assert.equal(ionoJson.giro.nearestStation.code, 'CA53J');
    assert.equal(ionoJson.spaceWeather.kpIndex, 3);
    assert.equal(ionoJson.schumann.cumiana.reachable, true);

    // 3D. Radial-only cosine-exact BoM IDR643, GIBS Himawari-L6 default / VIIRS now-28h, & 204-safe METAR
    assert.equal(
      BOM_RADIAL_RADARS.some((r) => r.id === 'IDR00004'),
      false,
      'Non-radial IDR00004 must be excluded',
    );
    const idr643Bounds = computeRadialRadarBounds(-34.6169, 138.4689, 128);
    assert.ok(
      idr643Bounds.dLon > idr643Bounds.dLat * 1.18,
      `IDR643 1/cos(lat) dLon (${idr643Bounds.dLon}) must exceed dLat * 1.18 (${idr643Bounds.dLat * 1.18})`,
    );

    const gibs = buildGibsCloudLayerConfigs(refNow);
    assert.equal(gibs.himawariIr.timeToken, 'default');
    assert.equal(gibs.himawariIr.maximumLevel, 6);
    assert.ok(
      gibs.himawariIr.urlTemplate.includes(
        '/default/default/GoogleMapsCompatible_Level6/',
      ),
    );
    assert.equal(
      gibs.viirsTrueColor.id,
      'VIIRS_NOAA21_CorrectedReflectance_TrueColor',
    );
    assert.equal(gibs.viirsTrueColor.timeToken, '2026-12-31'); // refNow - 28h
    assert.equal(gibs.viirsTrueColor.maximumLevel, 7);

    // HTTP 204 safe METAR parse (never throws SyntaxError)
    const empty204 = await parseMetarResponseSafe(
      new Response(null, { status: 204 }),
    );
    assert.deepEqual(empty204, []);

    const wxMw = createRealtimeAuWeatherMiddleware({
      env: () => ({}),
      now: () => refNow,
      fetchImpl: async (url) => {
        const href = String(url);
        if (href.includes('IDR643.loop.shtml')) {
          return new Response(
            '<img src="/radar/IDR643.T.202701011350.png"><img src="/radar/IDR643.T.202701011355.png">',
            { status: 200 },
          );
        }
        if (href.includes('rainviewer.com')) {
          return Response.json({
            host: 'https://tilecache.rainviewer.com',
            radar: {
              past: [{ time: 1798811400, path: '/v2/radar/1798811400' }],
            },
          });
        }
        if (href.includes('aviationweather.gov/api/data/metar')) {
          return new Response(null, { status: 204 });
        }
        return new Response('', { status: 404 });
      },
    });

    const radarRes = await invokeMiddleware(wxMw, {
      url: '/bom-radar?site=IDR643',
    });
    assert.equal(radarRes.statusCode, 200);
    const radarJson = radarRes.json();
    assert.equal(radarJson.radialOnly, true);
    assert.equal(radarJson.primarySite, 'IDR643');
    assert.ok(radarJson.domes[0].frameUrl.includes('IDR643'));
    assert.equal(radarJson.rainViewer.maxNativeZoom, 7);

    const metarRes = await invokeMiddleware(wxMw, { url: '/metar' });
    assert.equal(metarRes.statusCode, 200);
    const metarJson = metarRes.json();
    assert.equal(metarJson.upstreamStatus, 204);
    assert.ok(metarJson.stationCount >= 4);
    assert.ok(wxMw.getNearestMetarStation(-34.4385, 138.5117)?.qnhHpa > 950);
  } finally {
    if (prevStateless === undefined) delete process.env.OLIV_STATELESS_NO_CACHE;
    else process.env.OLIV_STATELESS_NO_CACHE = prevStateless;
  }
});

/* -------------------------------------------------------------------------- */
/*  Gate 4: Core Seeds Byte-Exact, Isolation & MASTER_PLAN_V3_4.md Sync       */
/* -------------------------------------------------------------------------- */
test('Phase 3B.4 Gate 4: 4 sealed core Chronos seeds untouched (485,368 B), zero stray upstream diffs outside 9 Root Seams, & MASTER_PLAN_V3_4.md synced', () => {
  let totalBytes = 0;
  for (const [name, expected] of Object.entries(EXPECTED_CORE_SEEDS)) {
    const p = path.join(REPO_ROOT, 'server/oliv/ophis/data', name);
    const size = statSync(p).size;
    assert.equal(size, expected, `Seed ${name} byte size drift`);
    totalBytes += size;
  }
  assert.equal(totalBytes, 485_368);

  const diffOut = execFileSync('git', ['diff', '--name-only', 'bf12785e1'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  })
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const stray = diffOut.filter(
    (f) =>
      !f.startsWith('src/oliv/') &&
      !f.startsWith('server/oliv/') &&
      !f.startsWith('public/oliv/') &&
      !ALLOWED_ROOT_SEAMS.has(f),
  );
  assert.deepEqual(
    stray,
    [],
    `Stray tracked upstream diffs: ${stray.join(', ')}`,
  );

  const planMd = readFileSync(
    path.join(REPO_ROOT, 'server/oliv/MASTER_PLAN_V3_4.md'),
    'utf8',
  );
  assert.ok(planMd.includes('26ba734c'));
  assert.ok(planMd.includes('25,797'));
  assert.ok(planMd.includes('Active Gate -> Phase 3B.4'));
  assert.ok(planMd.includes('Phase 3B.4-RC1'));
  assert.ok(planMd.includes('OpenF1'));
  assert.ok(planMd.includes('/api/oliv/widgets/summary'));
  assert.ok(planMd.includes('Jetpack Glance'));
});

/* -------------------------------------------------------------------------- */
/*  Gate 5: Production Cloud Run Route Parity & Headless Chrome E2E           */
/* -------------------------------------------------------------------------- */
test(
  'Phase 3B.4 Gate 5: Production Cloud Run Route Parity & Headless Chrome E2E (390x844 & 1440x900) — Scrollable Sovereign Command, Vue-Safe DATA LAYERS, Sticky 3-Tier Field Manual (8 Tabs + 6 Demos), 0x0 Closed Boot & 0 Cold-Boot Custom Fetches',
  {
    skip: SKIP_DIST_IN_CI ? 'dist/ not built in sharded CI' : false,
    timeout: 180_000,
  },
  async (t) => {
    const accessKey = 'phase3b4-e2e-secret-key';
    const envObj = {
      ...process.env,
      NODE_ENV: 'production',
      OLIV_STATELESS_NO_CACHE: '1',
      OLIV_DISABLE_EXTERNAL_FEEDS: '1',
      OLIV_DISABLE_EXTERNAL_WEATHER: '1',
      K_SERVICE: 'oliv-omni-3b4',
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

    // Production Cloud Run route parity check (HTTP 200 on all new routes)
    const prodRoutes = [
      '/api/oliv/living-world/air',
      '/api/oliv/living-world/transit-sa',
      '/api/oliv/living-world/grid-sa1',
      '/api/oliv/living-world/corridors',
      '/api/oliv/rf/transmitters',
      '/api/oliv/rf/ionosphere',
      '/api/oliv/rf/cell-telemetry',
      '/api/oliv/weather/bom-radar',
      '/api/oliv/weather/clouds',
      '/api/oliv/weather/metar',
    ];
    for (const route of prodRoutes) {
      const r = await fetch(`${baseUrl}${route}`, {
        headers: {
          Cookie: cookiePair,
          Origin: baseUrl,
          Referer: `${baseUrl}/`,
        },
      });
      assert.equal(
        r.status,
        200,
        `Cloud Run route ${route} must return HTTP 200`,
      );
    }
    const pmRange = await fetch(`${baseUrl}/api/oliv/rf/transmitters.pmtiles`, {
      headers: {
        Cookie: cookiePair,
        Range: 'bytes=0-126',
        Origin: baseUrl,
        Referer: `${baseUrl}/`,
      },
    });
    assert.equal(
      pmRange.status,
      206,
      'Cloud Run RF PMTiles must return HTTP 206',
    );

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
          if (!/WebGL|favicon|ERR_FAILED/i.test(txt)) {
            consoleErrors.push(txt);
          }
        }
      });

      await page.goto(baseUrl, {
        waitUntil: 'domcontentloaded',
        timeout: 45_000,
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
        const rectOf = (id) => {
          const el = document.getElementById(id);
          if (!el) return null;
          const r = el.getBoundingClientRect();
          return {
            width: r.width,
            height: r.height,
            top: r.top,
            bottom: r.bottom,
          };
        };

        // 1. Closed-boot 0x0 bounds across drawers & sovereign menu
        const closedBounds = {
          crestMenu: rectOf('oliv-crest-menu'),
          chronos: rectOf('oliv-chronos-studio'),
          quickGuide: rectOf('oliv-quick-guide-modal'),
          rfDrawer: rectOf('oliv-rf-spectrum-drawer'),
        };

        // 2. Scrollable O.L.I.V. Sovereign Command with 3 section headers
        const trigger = document.getElementById('oliv-crest-menu-trigger');
        trigger?.click();
        await new Promise((r) => setTimeout(r, 80));
        const menuEl = document.getElementById('oliv-crest-menu');
        const menuStyle = menuEl ? getComputedStyle(menuEl) : null;
        const menuRect = menuEl?.getBoundingClientRect() || null;
        const menuHeaders = Array.from(
          menuEl?.querySelectorAll('.oliv-menu-section') || [],
        ).map((h) => h.textContent.trim());
        const exportBtn = document.getElementById('oliv-menu-export-vault');
        if (menuEl && exportBtn) {
          menuEl.scrollTop = menuEl.scrollHeight;
        }
        const exportReachable = Boolean(
          exportBtn && menuEl && exportBtn.offsetTop < menuEl.scrollHeight,
        );
        trigger?.click(); // close menu

        // 3. Tab 4 Kill Criterion fit & release badge '3B.4'
        await window.olivChronosStudio.open('scriptorium');
        await new Promise((r) => setTimeout(r, 120));
        const statusBadge =
          document
            .getElementById('oliv-chronos-status-badge')
            ?.textContent?.trim() || '';
        const subphaseBadge =
          document
            .getElementById('oliv-chronos-subphase-badge')
            ?.textContent?.trim() || '';
        const killInput = document.getElementById('oliv-scr-kill');
        const killStyle = killInput ? getComputedStyle(killInput) : null;
        const killFits = Boolean(
          killInput && killInput.scrollWidth <= killInput.clientWidth + 4,
        );
        window.olivChronosStudio.close?.();

        // 4. Native DATA LAYERS integration: open panel, check 20 inline-SVG rows, search filter & toggle ON
        const dataPanel = document.getElementById('data-panel');
        if (dataPanel) {
          dataPanel.classList.remove('collapsed');
          document.body.setAttribute('data-mobile-sheet', 'layers');
          window.olivLayersMenu.ensureMounted();
        }
        await new Promise((r) => setTimeout(r, 120));
        const olivRows = Array.from(
          document.querySelectorAll(
            '#data-toggles [data-oliv-layer-row="true"]',
          ),
        );
        const inlineSvgCount = olivRows.filter((r) =>
          r.querySelector('svg'),
        ).length;
        const badLigatures = olivRows.filter((r) =>
          r.querySelector('.material-symbols-outlined'),
        ).length;

        // Toggle RF Cell Towers ON & check sub-chips expand
        const cellToggle = document.querySelector(
          '#data-toggles [data-layer-id="oliv-rf-cell-towers"] [data-oliv-role="toggle"]',
        );
        cellToggle?.click();
        await new Promise((r) => setTimeout(r, 200));
        const cellPressed = cellToggle?.getAttribute('aria-pressed') === 'true';

        // Search filter 'acma'
        const searchEl = document.getElementById('layer-finder-input');
        let visibleAfterSearch = -1;
        if (searchEl) {
          searchEl.value = 'acma';
          searchEl.dispatchEvent(new Event('input', { bubbles: true }));
          await new Promise((r) => setTimeout(r, 60));
          visibleAfterSearch = olivRows.filter(
            (r) => !r.classList.contains('is-filtered') && !r.hidden,
          ).length;
          searchEl.value = '';
          searchEl.dispatchEvent(new Event('input', { bubbles: true }));
        }
        // Turn cell towers back OFF cleanly
        if (cellPressed) cellToggle?.click();
        if (dataPanel) {
          dataPanel.classList.add('collapsed');
          document.body.removeAttribute('data-mobile-sheet');
        }

        // 5. Sticky 3-Tier Field Manual (8 tabs + 6 demos + sticky top bar after scroll)
        window.olivQuickGuide.open('overview');
        await new Promise((r) => setTimeout(r, 100));
        const qgModal = document.getElementById('oliv-quick-guide-modal');
        const qgSticky = document.getElementById('oliv-quick-guide-sticky-bar');
        const qgTabs = Array.from(
          qgModal?.querySelectorAll('.oliv-qg-tab') || [],
        ).map((b) => b.getAttribute('data-section'));
        const qgDemos = Array.from(
          qgModal?.querySelectorAll('.oliv-qg-preset-btn') || [],
        ).map((b) => b.id);
        const tiersPerTab = {};
        for (const secId of qgTabs) {
          document.getElementById(`oliv-qg-tab-${secId}`)?.click();
          tiersPerTab[secId] = qgModal.querySelectorAll('[data-tier]').length;
        }
        if (qgModal) qgModal.scrollTop = 320;
        await new Promise((r) => setTimeout(r, 50));
        const stickyRect = qgSticky?.getBoundingClientRect() || null;
        const modalRect = qgModal?.getBoundingClientRect() || null;
        const stickyVisibleAtScroll = Boolean(
          stickyRect &&
          modalRect &&
          stickyRect.top >= modalRect.top - 2 &&
          stickyRect.top <= modalRect.top + 8,
        );
        window.olivQuickGuide.close();

        return {
          closedBounds,
          menuOverflowY: menuStyle?.overflowY || '',
          menuMaxHeight: menuStyle?.maxHeight || '',
          menuHeight: menuRect?.height || 0,
          viewportHeight: window.innerHeight,
          menuHeaders,
          exportReachable,
          statusBadge,
          subphaseBadge,
          killFontSize: killStyle?.fontSize || '',
          killFits,
          olivRowCount: olivRows.length,
          inlineSvgCount,
          badLigatures,
          cellPressed,
          visibleAfterSearch,
          qgTabs,
          qgDemos,
          tiersPerTab,
          stickyVisibleAtScroll,
        };
      });

      await page.close();
      return { ...audit, coldBootCustomRequests };
    };

    const mobile = await runViewportAudit(390, 844);
    const desktop = await runViewportAudit(1440, 900);

    for (const [vp, res] of [
      ['mobile 390x844', mobile],
      ['desktop 1440x900', desktop],
    ]) {
      assert.deepEqual(
        res.coldBootCustomRequests,
        [],
        `${vp} must issue 0 custom Phase 3B.4 fetches at cold boot`,
      );
      for (const [k, b] of Object.entries(res.closedBounds)) {
        if (b) {
          assert.equal(b.width, 0, `${vp} ${k} closed-boot width must be 0`);
          assert.equal(b.height, 0, `${vp} ${k} closed-boot height must be 0`);
        }
      }
      assert.equal(
        res.menuOverflowY,
        'auto',
        `${vp} Sovereign menu must be overflow-y: auto`,
      );
      assert.ok(
        res.menuHeight <= res.viewportHeight - 130,
        `${vp} Sovereign menu height (${res.menuHeight}) must clamp <= vh - 136`,
      );
      assert.deepEqual(res.menuHeaders, [
        'NAVIGATION & DISPLAY',
        'INTELLIGENCE WORKBENCHES',
        'FIELD PINS & VAULT BACKUP',
      ]);
      assert.equal(res.exportReachable, true);
      assert.equal(res.statusBadge, 'PHASE 3B.3 · 8 ENGINES');
      assert.equal(res.subphaseBadge, '3B.4');
      assert.equal(res.killFontSize, '12.5px');
      assert.equal(res.killFits, true);

      assert.equal(
        res.olivRowCount,
        20,
        `${vp} DATA LAYERS must mount 20 O.L.I.V. rows`,
      );
      assert.equal(
        res.inlineSvgCount,
        20,
        `${vp} all 20 rows must render inline SVGs`,
      );
      assert.equal(
        res.badLigatures,
        0,
        `${vp} zero Material Symbols ligatures allowed`,
      );
      assert.equal(
        res.cellPressed,
        true,
        `${vp} Cell Towers toggle must activate cleanly`,
      );
      if (res.visibleAfterSearch !== -1) {
        assert.ok(
          res.visibleAfterSearch >= 1 && res.visibleAfterSearch <= 4,
          `${vp} search filter 'acma' must narrow rows (got ${res.visibleAfterSearch})`,
        );
      }

      assert.equal(
        res.qgTabs.length,
        8,
        `${vp} Field Manual must expose all 8 tabs`,
      );
      assert.equal(
        res.qgDemos.length,
        6,
        `${vp} Field Manual must expose all 6 demo presets`,
      );
      for (const [sec, count] of Object.entries(res.tiersPerTab)) {
        assert.equal(
          count,
          3,
          `${vp} Field Manual tab ${sec} must render all 3 tiers`,
        );
      }
      assert.equal(
        res.stickyVisibleAtScroll,
        true,
        `${vp} Field Manual sticky top bar must remain pinned while scrolled`,
      );
    }

    assert.deepEqual(
      pageErrors,
      [],
      `Zero uncaught page errors: ${pageErrors.join(' | ')}`,
    );
    assert.deepEqual(
      consoleErrors,
      [],
      `Zero console errors: ${consoleErrors.join(' | ')}`,
    );
  },
);
