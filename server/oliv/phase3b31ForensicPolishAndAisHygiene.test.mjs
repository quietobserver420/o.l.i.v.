/**
 * Phase 3B.3.1-RC1 Forensic Maritime, Overland-AIS Quarantine, 3D Geodesic
 * Ontology Arc, Chronos 63-Pair Purity & Jan-2027 Rollover Verification Suite
 * (`server/oliv/phase3b31ForensicPolishAndAisHygiene.test.mjs`).
 *
 * Covers all 4 Phase 3B.3.1 Gate Groups:
 *  - Gate 1: Maritime Forward V-Ray Elimination (`RIO GRANDE` 104°), Damped
 *            `< 6 kt` Stern Turn Tangent (`ICS TENACIOUS` 114° @ 4.8 kt),
 *            Horizon-Clipped `depthTest.enabled === false` + Waterline-Anchored
 *            Wake Primitive Config, and `MEL<>GEX` -> `MEL ↔ GEX` /
 *            `MEL\uFFFDGEX` -> `MEL GEX` + `font-variant-ligatures: none`.
 *  - Gate 2: Harbour-Safe Overland S-AIS Ghost Quarantine (`MMSI 226155194`
 *            outback scrubland `-31.5, 137.2` quarantined out of `/api/vessels`
 *            into `Anomaly Hunter` `AIS_SPOOF_SUSPECTED` /
 *            `AIS_OVERLAND_CORRUPT_PACKET` while inner-harbour Swanson Dock,
 *            Port Adelaide, Geelong Corio Bay, Sydney, Brisbane, Suez & Panama
 *            pass un-quarantined), ITU-R M.585 Special MMSIs (`995036193`
 *            `INDIA` -> `AID TO NAV (ATON)` / `ATON BEACON` + `STATIONARY` +
 *            `0` wake, plus `00`/`98`/`970/972/974`/`111`), and Top-Left Search
 *            Exclusion Zone (`x < 350 && y < 138`).
 *  - Gate 3: 3D Geodesic Ontology Arc Scaling (`28 km` local < 1,000 m with
 *            surface-clamped endpoints `< 50 m` in `DISTRICT VIEW`, `13,313 km`
 *            Giza/Siberia cap `<= 280 km` + `0.9995` horizon-tangent split &
 *            far-side node dot hidden), 2D WebGL2 Constellation `>= 70%` span +
 *            `0` overlapping unselected label boxes, and bare 4-digit year
 *            deduplication (`(1901 Excavation)` never duplicates `(1901 CE)`).
 *  - Gate 4: Production Cloud Run + Headless Chrome (`390x844` & `1440x900`)
 *            Chronos 2-Row Mobile Header, Tab 1 Strict 63-Pair Canonical
 *            Holoflective Purity (`1997 CE` excludes `89/98` -> separated under
 *            `MSRF-631 Reversals`), `PHI2` Provenance (`1928.5 CE`), Coordinate
 *            Regex Dedup (`Probe -34.7018, 138.6297`), Dynamic `2027+` Rollover,
 *            Post-`aisstream` Healthy Diagnostics, 4D Scrubber Prefix Cleanup,
 *            `? Quick Guide` Factual Copy (`82-node`, Tab 2 Sports, Tab 3
 *            Seismic/Hurst), `0` console/page errors, `0x0` closed-boot bounds,
 *            `485,368` B untouched core seeds, and `0` stray upstream edits.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

import {
  filterOphisZHorizonHits,
  isOphisHitForwardTarget,
} from '../../src/oliv/chronosStudio.js';
import {
  buildDampedMaritimeSternWeld as buildClientSternWeld,
  computeVesselSternPoint as computeClientSternPoint,
  sanitizeClientVesselName,
  stripUnderwayForwardOfBowGhosts as stripClientForwardGhosts,
} from '../../src/oliv/craftTrails.mjs';
import {
  ONTOLOGY_CLASS_ORDER,
  OlivOntologyGraph,
} from '../../src/oliv/ontologyGraphEngine.mjs';
import {
  budgetDetectionCallouts,
  isInTopLeftSearchExclusionZone,
  resetOverlayStabilizerState,
} from '../../src/oliv/overlayStabilizer.mjs';
import { createAnomalyHunterScanner } from './anomalies/anomalyHunter.mjs';
import { shouldSkipMissingDistInCi } from './ciDistGuard.mjs';
import { createCloudRunServer } from './cloudrunServer.mjs';
import {
  VESSEL_STERN_TANGENT_MAX_RATIO,
  buildDampedMaritimeSternWeld as buildServerSternWeld,
  computeVesselSternPoint as computeServerSternPoint,
  stripUnderwayForwardOfBowGhosts as stripServerForwardGhosts,
} from './craftTracks.mjs';
import { buildObjectOntologySubgraph } from './ontology/objectOntologyGraph.mjs';
import {
  classifySpecialMmsi,
  clearQuarantinedOverlandAisEvents,
  getQuarantinedOverlandAisEvents,
  isDeepInlandGhostAis,
  normalizeOpenWatersFeature,
  normalizeOpenWatersPayload,
  sanitizeAisVesselName,
} from './openWatersAis.mjs';
import { evaluateOphisYearUnitMode } from './ophis/simulacrumMath.mjs';
import { buildCloudRunKeySetupStatus } from './runtimeKeyBridge.mjs';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, '../..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const SKIP_DIST_IN_CI = shouldSkipMissingDistInCi(DIST_DIR);

const AUDITED_ROOT_SEAMS = new Set([
  'AGENTS.md',
  'Dockerfile.cloudrun',
  '.github/workflows/upstream-sync.yml',
  '.github/workflows/ci.yml',
  'vite.config.js',
  'build/allowedHosts.js',
  'src/localRequestGate.mjs',
  'server/providers/gemini/request.js',
  'scripts/pinokio-environment.mjs',
]);

const CORE_CHRONOS_SEEDS = [
  { name: 'stage24_sealed_production_manifest.json', bytes: 47_943 },
  { name: 'csep532_live_seed.json', bytes: 233_034 },
  { name: 'sports_team_state_seed.json', bytes: 170_773 },
  { name: 'csep532_infra_index.json', bytes: 33_618 },
];

function isAllowedOlivRepoPath(relPath) {
  const norm = String(relPath || '').replace(/\\/g, '/');
  if (
    norm.startsWith('src/oliv/') ||
    norm.startsWith('server/oliv/') ||
    norm.startsWith('public/oliv/')
  ) {
    return true;
  }
  return AUDITED_ROOT_SEAMS.has(norm);
}

function findChromeExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    process.env.PUPPETEER_EXECUTABLE_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return null;
}

function alongHeadingMeters(refLat, refLon, ptLat, ptLon, headingDeg) {
  const hRad = (headingDeg * Math.PI) / 180;
  const cosLat = Math.max(0.05, Math.cos((refLat * Math.PI) / 180));
  const dNorthM = (ptLat - refLat) * 111_319.49;
  const dEastM = (ptLon - refLon) * 111_319.49 * cosLat;
  return dNorthM * Math.cos(hRad) + dEastM * Math.sin(hRad);
}

// ══════════════════════════════════════════════════════════════════════════════
// GATE 1: MARITIME FORWARD V-RAY ELIMINATION, WATER DEPTH, STERN WELD & LIGATURES
// ══════════════════════════════════════════════════════════════════════════════
test('Phase 3B.3.1 Gate 1: Forward V-Ray Elimination (RIO GRANDE 104°), Damped Turn Weld (ICS TENACIOUS 4.8 kt), Depth-Test-Free Waterline Primitive & MEL ↔ GEX Sanitizer', () => {
  // 1A. RIO GRANDE 104° exit-turn fixture with rogue forward-of-bow AIS fixes
  const rioCenter = { lat: -38.18, lon: 144.78, t: 1735689600, speed: 12.4 };
  const rioHeading = 104;
  const rioHullLengthM = 180;
  const rioStern = computeServerSternPoint(rioCenter, {
    headingDeg: rioHeading,
    hullLengthM: rioHullLengthM,
  });
  const rioSternClient = computeClientSternPoint(rioCenter, {
    headingDeg: rioHeading,
    hullLengthM: rioHullLengthM,
  });
  assert.ok(rioStern && rioSternClient);
  assert.ok(
    alongHeadingMeters(
      rioCenter.lat,
      rioCenter.lon,
      rioStern.lat,
      rioStern.lon,
      rioHeading,
    ) < -50,
    'Stern anchor must sit strictly aft of hull center along heading+180°',
  );
  // Missing heading MUST NOT fall back to 0° due-north
  const noHdgStern = computeServerSternPoint(rioCenter, {
    headingDeg: NaN,
    hullLengthM: rioHullLengthM,
  });
  assert.equal(noHdgStern.lat, rioCenter.lat);
  assert.equal(noHdgStern.lon, rioCenter.lon);

  const rioTrackWithForwardRay = [
    { lat: -38.165, lon: 144.72, t: 1735688400, speed: 11.8 },
    { lat: -38.172, lon: 144.748, t: 1735688800, speed: 12.1 },
    { lat: -38.178, lon: 144.772, t: 1735689200, speed: 12.3 },
    // Rogue forward-of-stern / forward-of-bow projection along 104°
    { lat: -38.1835, lon: 144.798, t: 1735689540, speed: 12.4 },
    { lat: -38.186, lon: 144.812, t: 1735689580, speed: 12.4 },
    rioCenter,
  ];
  const srvStripped = stripServerForwardGhosts(rioTrackWithForwardRay, {
    shipPoint: rioCenter,
    speedKt: 12.4,
    headingDeg: rioHeading,
    hullLengthM: rioHullLengthM,
  });
  const cliStripped = stripClientForwardGhosts(rioTrackWithForwardRay, {
    shipPoint: rioCenter,
    speedKt: 12.4,
    headingDeg: rioHeading,
    hullLengthM: rioHullLengthM,
  });
  assert.ok(srvStripped.strippedCount >= 2);
  assert.ok(cliStripped.strippedCount >= 2);
  for (const pt of [...srvStripped.points, ...cliStripped.points]) {
    const fwdM = alongHeadingMeters(
      rioStern.lat,
      rioStern.lon,
      pt.lat,
      pt.lon,
      rioHeading,
    );
    assert.ok(
      fwdM <= 12,
      `Solid-cyan wake vertex must NOT extend forward of stern (got +${fwdM.toFixed(1)} m)`,
    );
  }

  // 1B. ICS TENACIOUS slow 4.8 kt channel turn to 114° damped stern weld
  assert.ok(VESSEL_STERN_TANGENT_MAX_RATIO <= 0.28);
  const tenaciousTrack = [
    { lat: -38.01, lon: 144.86, t: 1735688000, speed: 5.1 },
    { lat: -38.018, lon: 144.865, t: 1735688600, speed: 4.9 },
    { lat: -38.021, lon: 144.872, t: 1735689200, speed: 4.8 },
  ];
  const srvWeld = buildServerSternWeld(tenaciousTrack, {
    headingDeg: 114,
    speedKt: 4.8,
    hullLengthM: 96,
  });
  const cliWeld = buildClientSternWeld(tenaciousTrack, {
    headingDeg: 114,
    speedKt: 4.8,
    hullLengthM: 96,
  });
  assert.ok(srvWeld.sternPoint && cliWeld.sternPoint);
  assert.ok(
    srvWeld.tangentRatioUsed <= 0.22 && cliWeld.tangentRatioUsed <= 0.22,
    `Slow 4.8 kt turn tangent ratio must be tightly damped <= 0.22 (got ${srvWeld.tangentRatioUsed})`,
  );
  assert.ok(
    srvWeld.tangentMeters <= srvWeld.lastSegmentMeters * 0.28 + 0.05 &&
      cliWeld.tangentMeters <= cliWeld.lastSegmentMeters * 0.28 + 0.05,
    'Stern weld tangent must remain <= 0.28 * lastSegmentMeters',
  );
  assert.ok(
    srvWeld.points.length > tenaciousTrack.length &&
      cliWeld.points.length > tenaciousTrack.length,
    'Damped stern weld should produce smooth spline points to stern',
  );
  // Ensure no northward fin spike (all weld points remain monotonically south of start)
  for (const pt of srvWeld.points) {
    assert.ok(
      pt.lat <= -38.0095,
      `Damped stern weld must not throw a northward fin spike (got lat=${pt.lat})`,
    );
  }

  // 1C. Verify top-down 3D-tile water occlusion primitive, horizon clipping & CSS ligature guard
  const pluginSrc = readFileSync(
    path.join(REPO_ROOT, 'src/oliv/viteOlivPlugin.mjs'),
    'utf8',
  );
  assert.ok(pluginSrc.includes('OLIV_VESSEL_WAKE_MIN_CLEARANCE_M = 3.5'));
  assert.ok(pluginSrc.includes('OLIV_VESSEL_WAKE_WATERLINE_OFFSET_M = 1.5'));
  assert.ok(pluginSrc.includes('olivRebuildVesselWakePrimitive'));
  assert.ok(pluginSrc.includes('depthTest: { enabled: false }'));
  assert.ok(pluginSrc.includes('depthMask: false'));
  assert.ok(pluginSrc.includes('0.9995'));
  assert.ok(pluginSrc.includes('OLIV_VESSEL_COG_LEADER_MAX_M = 1800'));
  assert.ok(
    pluginSrc.includes("if (k === 'vessel') return false;"),
    'applyKinematicsTip must not drag vessel wakes forward of rendered hull',
  );

  const bootSrc = readFileSync(
    path.join(REPO_ROOT, 'src/oliv/boot.js'),
    'utf8',
  );
  assert.ok(
    bootSrc.includes('font-variant-ligatures: none'),
    'boot.js must disable monospace font ligatures on vessel/flight cards',
  );

  // 1D. MEL<>GEX shuttle normalization & \uFFFD / control sanitization
  assert.equal(sanitizeAisVesselName('MEL<>GEX'), 'MEL ↔ GEX');
  assert.equal(sanitizeAisVesselName('MEL<->GEX'), 'MEL ↔ GEX');
  assert.equal(sanitizeAisVesselName('MEL<=>GEX'), 'MEL ↔ GEX');
  assert.equal(sanitizeAisVesselName('MEL\uFFFDGEX'), 'MEL GEX');
  assert.equal(sanitizeAisVesselName('SUSANI???0@@@'), 'SUSANI');
  assert.equal(sanitizeClientVesselName('MEL<>GEX'), 'MEL ↔ GEX');
  assert.equal(sanitizeClientVesselName('MEL\uFFFDGEX'), 'MEL GEX');
});

// ══════════════════════════════════════════════════════════════════════════════
// GATE 2: OVERLAND S-AIS GHOST QUARANTINE, ITU SPECIAL MMSIS & SEARCH ZONE
// ══════════════════════════════════════════════════════════════════════════════
test('Phase 3B.3.1 Gate 2: Overland S-AIS Ghost Quarantine (MMSI 226155194), Harbour Allowlist, ITU-R M.585 Special MMSIs (995036193 INDIA) & Top-Left Search Exclusion', async () => {
  clearQuarantinedOverlandAisEvents();

  // 2A. Deep-inland outback scrubland MMSI 226155194 (-31.5, 137.2, 10.1 kt) -> QUARANTINED
  assert.equal(isDeepInlandGhostAis(-31.5, 137.2), true);
  assert.equal(isDeepInlandGhostAis(-23.7, 133.9), true); // Alice Springs deep interior

  // Harbour-safe allowlist: real inner-harbour & canal ports MUST NEVER be quarantined
  const safeHarbours = [
    { name: 'Swanson Dock Yarra River', lat: -37.813, lon: 144.918 },
    { name: 'Port Adelaide Inner Harbor', lat: -34.844, lon: 138.504 },
    { name: 'Geelong Corio Bay', lat: -38.12, lon: 144.38 },
    { name: 'Sydney Harbour', lat: -33.86, lon: 151.21 },
    { name: 'Brisbane River', lat: -27.46, lon: 153.03 },
    { name: 'Suez Canal', lat: 30.585, lon: 32.35 },
    { name: 'Panama Canal', lat: 9.12, lon: -79.72 },
  ];
  for (const h of safeHarbours) {
    assert.equal(
      isDeepInlandGhostAis(h.lat, h.lon),
      false,
      `Harbour/canal ${h.name} (${h.lat}, ${h.lon}) must NOT be quarantined`,
    );
  }

  // Feed mixed payload through normalizeOpenWatersPayload
  const norm = normalizeOpenWatersPayload({
    features: [
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [137.2, -31.5] },
        properties: {
          mmsi: '226155194',
          name: 'OUTBACK GHOST',
          sog: 10.1,
          destination: 'MEL<>GEX',
        },
      },
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [144.918, -37.813] },
        properties: {
          mmsi: '503111222',
          name: 'SEAROAD MERSEY II',
          sog: 8.4,
          destination: 'MEL<>GEX',
        },
      },
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [138.504, -34.844] },
        properties: {
          mmsi: '995036193',
          name: 'INDIA',
          ship_type: 'OTHER',
        },
      },
    ],
  });
  assert.equal(norm.quarantinedCount, 1);
  assert.equal(
    norm.rows.some((r) => r.mmsi === '226155194'),
    false,
    'Quarantined outback ghost MMSI 226155194 must be excluded from /api/vessels',
  );
  const searoad = norm.rows.find((r) => r.mmsi === '503111222');
  assert.ok(searoad, 'Real inner-harbour vessel at Swanson Dock must pass');
  assert.equal(searoad.destination, 'MEL ↔ GEX');

  // Verify Anomaly Hunter consumes quarantined overland packet with H3 Res-4/Res-7
  const qEvents = getQuarantinedOverlandAisEvents();
  assert.equal(qEvents.length, 1);
  assert.equal(qEvents[0].mmsi, '226155194');
  assert.equal(qEvents[0].tag, 'AIS_SPOOF_SUSPECTED');
  assert.equal(qEvents[0].reason, 'AIS_OVERLAND_CORRUPT_PACKET');
  assert.ok(qEvents[0].h3Res4 && qEvents[0].h3Res7);

  const scanner = createAnomalyHunterScanner({
    fetchImpl: async () =>
      new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    env: () => ({}),
  });
  const scanRes = await scanner.scan({ forceRefresh: true });
  const ghostInHunter = scanRes.antiGhostHygiene.aisSpoofAlerts.find(
    (a) => a.mmsi === '226155194',
  );
  assert.ok(
    ghostInHunter,
    'Quarantined MMSI 226155194 must surface in Anomaly Hunter aisSpoofAlerts',
  );
  assert.equal(ghostInHunter.tag, 'AIS_SPOOF_SUSPECTED');
  assert.ok(ghostInHunter.reasons.includes('AIS_OVERLAND_CORRUPT_PACKET'));
  assert.ok(ghostInHunter.h3Res4 && ghostInHunter.h3Res7);

  // 2B. ITU-R M.585 Special MMSI classification
  const indiaRow = norm.rows.find((r) => r.mmsi === '995036193');
  assert.ok(indiaRow);
  assert.equal(indiaRow.type, 'AID TO NAV (ATON)');
  assert.equal(indiaRow.status_badge, 'ATON BEACON');
  assert.equal(indiaRow.stationary, true);
  assert.equal(indiaRow.suppress_wake, true);
  assert.equal(indiaRow.is_aton, true);

  assert.equal(classifySpecialMmsi('005030001')?.type, 'COAST STATION');
  assert.equal(classifySpecialMmsi('005030001')?.statusBadge, 'SHORE STATION');
  assert.equal(classifySpecialMmsi('005030001')?.suppressWake, true);
  assert.equal(classifySpecialMmsi('985030001')?.type, 'AUXILIARY CRAFT');
  assert.equal(
    classifySpecialMmsi('970123456')?.type,
    'AIS-SART / MOB / EPIRB',
  );
  assert.equal(
    classifySpecialMmsi('972123456')?.type,
    'AIS-SART / MOB / EPIRB',
  );
  assert.equal(
    classifySpecialMmsi('974123456')?.type,
    'AIS-SART / MOB / EPIRB',
  );
  assert.equal(classifySpecialMmsi('111503001')?.type, 'SAR AIRCRAFT');
  assert.equal(classifySpecialMmsi('503111222'), null);

  // Also test normalizeOpenWatersFeature directly for coast station
  const coastRow = normalizeOpenWatersFeature({
    mmsi: '005030001',
    name: 'ADELAIDE VTS',
    lat: -34.84,
    lon: 138.5,
  });
  assert.equal(coastRow.type, 'COAST STATION');
  assert.equal(coastRow.suppress_wake, true);

  // Top-left Search bar label-declutter exclusion zone (x < 350 && y < 138)
  resetOverlayStabilizerState();
  assert.equal(isInTopLeftSearchExclusionZone(120, 84, 110, 20), true);
  assert.equal(isInTopLeftSearchExclusionZone(420, 84, 110, 20), false);
  assert.equal(isInTopLeftSearchExclusionZone(120, 210, 110, 20), false);
  const pool = [
    {
      layerId: 'vessels',
      primary: 'MMSI 503132910',
      micro: '8 kt',
      x: 115,
      y: 92,
      w: 110,
      h: 22,
      anchorX: 170,
      anchorY: 103,
      emphasis: false,
    },
    {
      layerId: 'vessels',
      primary: 'SEAROAD MERSEY II',
      micro: '12 kt',
      x: 520,
      y: 340,
      w: 120,
      h: 22,
      anchorX: 580,
      anchorY: 351,
      emphasis: false,
    },
  ];
  const kept = budgetDetectionCallouts(pool, pool.length, 1440, 900, 12_000);
  assert.equal(kept, 1);
  assert.equal(pool[0].primary, 'SEAROAD MERSEY II');

  clearQuarantinedOverlandAisEvents();
});

// ══════════════════════════════════════════════════════════════════════════════
// GATE 3: 3D ONTOLOGY GEODESIC ARC SCALING, 2D CONSTELLATION & YEAR DEDUP
// ══════════════════════════════════════════════════════════════════════════════
test('Phase 3B.3.1 Gate 3: Low-Profile 3D Ontology Geodesic Arcs, Horizon Splitting, 2D Constellation Spread & Berezovka (1901 Excavation) Bare-Year Deduplication', () => {
  // 3A. Verify 3D ontology arc scaling & surface-anchored node formula in viteOlivPlugin.mjs
  const pluginSrc = readFileSync(
    path.join(REPO_ROOT, 'src/oliv/viteOlivPlugin.mjs'),
    'utf8',
  );
  assert.ok(pluginSrc.includes('olivComputeOntologyNodeOffsetM'));
  assert.ok(pluginSrc.includes('olivComputeOntologyArcPeakAltM'));
  assert.ok(pluginSrc.includes('Math.min(280_000, Math.max(45, d * 22))'));
  assert.ok(pluginSrc.includes('olivUpdateOntologyHorizonCulling'));
  assert.ok(pluginSrc.includes('olivFindHorizonBoundaryPoint'));

  // Mathematical verification of arc peak formula & DISTRICT VIEW surface offset
  const peakAltM = (distKm) => Math.min(280_000, Math.max(45, distKm * 22));
  const nodeOffsetM = (camHeightM) =>
    Math.max(12, Math.min(1200, camHeightM * 0.0012));
  assert.ok(
    peakAltM(28) > 500 && peakAltM(28) < 1000,
    '28 km local link ~616 m',
  );
  assert.ok(
    peakAltM(1029) > 20_000 && peakAltM(1029) < 25_000,
    '1,029 km Tasmania link ~22.6 km',
  );
  assert.equal(
    peakAltM(13_313),
    280_000,
    '13,313 km Giza/Siberia link capped <= 280 km',
  );
  assert.ok(
    nodeOffsetM(5000) < 50 && nodeOffsetM(5000) >= 12,
    'DISTRICT VIEW (5 km cam) node offset < 50 m',
  );

  // 3B. Verify 2D constellation layout spreads cleanly across >= 70% of normalized span
  const subgraph = buildObjectOntologySubgraph({
    lat: -34.4385,
    lon: 138.5117,
    label: 'Mallala HQ (SA)',
    targetYear: 2040,
    epicenter: 1971,
  });
  assert.equal(subgraph.ok, true);
  const g = OlivOntologyGraph.importGraphologyJson(subgraph.graphology);
  const layout = g.layoutConstellation({ anchorKey: subgraph.anchorKey });
  const spanX = layout.bounds.maxX - layout.bounds.minX;
  const spanY = layout.bounds.maxY - layout.bounds.minY;
  assert.ok(
    Math.max(spanX, spanY) >= 1.4,
    `Constellation normalized span must cover >= 70% (got spanX=${spanX}, spanY=${spanY})`,
  );

  // 3C. Bare 4-digit year deduplication on Berezovka Mammoth (1901 Excavation)
  const berezovkaSub = buildObjectOntologySubgraph({
    lat: 67.5,
    lon: 154.5,
    label: 'Siberia Probe',
    targetYear: 2041,
    epicenter: 1971,
  });
  const berezNode = berezovkaSub.graphology.nodes.find((n) =>
    String(n.attributes?.label || '').includes('Berezovka Mammoth'),
  );
  assert.ok(berezNode, 'Berezovka Mammoth archive node should be present');
  assert.ok(
    String(berezNode.attributes.label).includes('(1901 Excavation)'),
    `Expected original (1901 Excavation) title, got: ${berezNode.attributes.label}`,
  );
  assert.equal(
    /\(1901\s*CE\)/i.test(String(berezNode.attributes.label)),
    false,
    `Must NOT append duplicate (1901 CE) to ${berezNode.attributes.label}`,
  );
});

// ══════════════════════════════════════════════════════════════════════════════
// GATE 4: CHRONOS 63-PAIR PURITY, PHI2, 2027 ROLLOVER, DIAGNOSTICS & E2E CHROME
// ══════════════════════════════════════════════════════════════════════════════
test('Phase 3B.3.1 Gate 4A: 63-Pair Holoflective Purity, PHI2 Provenance, Jan-1-2027 Dynamic Rollover, Healthy Post-aisstream Diagnostics, Core Seeds & Root Seams', () => {
  // 4A-1: 1764..1908 Year-Unit evaluation -> 1997 CE 63-pair purity + 1928.5 CE PHI2
  const yrRes = evaluateOphisYearUnitMode({
    inputs: [1764, 1833, 1859, 1902, 1908],
    referenceNow: Date.UTC(2027, 0, 1, 0, 0, 0),
  });
  assert.equal(yrRes.ok, true);
  assert.equal(yrRes.referenceYear, 2027);

  const hit1997 = yrRes.topHits.find((h) => h.projectedYear === 1997);
  assert.ok(hit1997, '1997 CE hit must exist for 1764..1908 Phoenix series');
  assert.equal(
    hit1997.holoflectiveHits.some(
      (h) => h.value === 89 || h.classification === 'MSRF631_REVERSIBLE_PAIR',
    ),
    false,
    'Canonical holoflectiveHits on 1997 CE must EXCLUDE non-canonical 89↔98 MSRF631_REVERSIBLE_PAIR',
  );
  assert.equal(
    hit1997.msrf631Reversals.some(
      (h) => h.value === 89 && h.pair?.join('/') === '89/98',
    ),
    true,
    'Non-canonical 89↔98 must be isolated under msrf631Reversals',
  );

  const hit1928 = yrRes.topHits.find((h) => h.projectedYear === 1928.5);
  assert.ok(hit1928, '1928.5 CE hit must exist for 1764..1908 Phoenix series');
  assert.ok(
    hit1928.formulaProvenance.some((line) => line.includes('PHI2')),
    `1928.5 CE provenance must print PHI2 symbol (got: ${hit1928.formulaProvenance.join(' | ')})`,
  );

  // 4A-2: Dynamic Jan 1, 2027 Rollover (zero hardcoded 2026 cutoffs)
  const jan2027Ms = Date.UTC(2027, 0, 1, 0, 5, 0);
  const rolloverSynthetic = {
    unitScale: 'YEAR_UNIT',
    xLatestYear: 1908,
    topHits: [
      { projectedYear: 2026, date: '2026 CE' },
      { projectedYear: 2027, date: '2027 CE' },
      { projectedYear: 2040, date: '2040 CE' },
    ],
  };
  const future2027 = filterOphisZHorizonHits(rolloverSynthetic, 'FUTURE_ONLY', {
    referenceNow: jan2027Ms,
  });
  assert.deepEqual(
    future2027.map((h) => h.projectedYear),
    [2027, 2040],
    'Future Only in Jan 2027 must exclude 2026 and include >= 2027',
  );
  assert.equal(
    isOphisHitForwardTarget(
      { projectedYear: 2026, date: '2026 CE' },
      { isYearUnit: true, referenceNow: jan2027Ms },
    ),
    false,
  );
  assert.equal(
    isOphisHitForwardTarget(
      { projectedYear: 2027, date: '2027 CE' },
      { isYearUnit: true, referenceNow: jan2027Ms },
    ),
    true,
  );

  // 4A-3: Post-Dec-31-2026 Provider & Feed Diagnostics aisstream status
  const keyStatus = buildCloudRunKeySetupStatus({});
  const aisSlot = keyStatus.keys.find((k) => k.id === 'aisstream');
  assert.ok(aisSlot);
  assert.equal(aisSlot.set, true);
  assert.match(aisSlot.unlocks, /Superseded by Open Waters AIS/i);

  // 4A-4: Untouched 485,368 B core Chronos seeds
  let totalSeedBytes = 0;
  for (const seed of CORE_CHRONOS_SEEDS) {
    const sz = statSync(
      path.join(REPO_ROOT, 'server/oliv/ophis/data', seed.name),
    ).size;
    assert.equal(sz, seed.bytes, `Seed ${seed.name} byte count mismatch`);
    totalSeedBytes += sz;
  }
  assert.equal(totalSeedBytes, 485_368);

  // 4A-5: Zero stray tracked upstream edits vs bf12785e1 outside 9 Root Seams + O.L.I.V.
  const changed = execFileSync('git', ['diff', '--name-only', 'bf12785e1'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  })
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  const stray = changed.filter((rel) => !isAllowedOlivRepoPath(rel));
  assert.deepEqual(
    stray,
    [],
    `Found stray tracked upstream diffs outside O.L.I.V. + 9 Root Seams: ${stray.join(', ')}`,
  );

  // 4A-6: MASTER_PLAN_V3_4.md sync tokens
  const planMd = readFileSync(
    path.join(REPO_ROOT, 'server/oliv/MASTER_PLAN_V3_4.md'),
    'utf8',
  );
  assert.ok(planMd.includes('a62ffa52'));
  assert.ok(planMd.includes('25,792'));
  assert.ok(planMd.includes('Phase 3B.3.1-RC1'));
  assert.ok(planMd.includes('phase3b31ForensicPolishAndAisHygiene.test.mjs'));
});

test(
  'Phase 3B.3.1 Gate 4B: Production Cloud Run + Headless Chrome E2E (390x844 & 1440x900) — 2-Row Mobile Studio Header, 63-Pair Purity, PHI2, Coord Dedup, Scrubber Titles, Quick Guide Copy & 2D Constellation Declutter',
  {
    skip: SKIP_DIST_IN_CI ? 'dist/ not built in sharded CI' : false,
    timeout: 180_000,
  },
  async (t) => {
    const accessKey = 'phase3b31-e2e-secret-key';
    const envObj = {
      ...process.env,
      NODE_ENV: 'production',
      OLIV_STATELESS_NO_CACHE: '1',
      OLIV_DISABLE_EXTERNAL_WEATHER: '1',
      K_SERVICE: 'oliv-omni-3b31',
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
      await page.setRequestInterception(true);
      page.on('request', (req) => {
        const u = req.url();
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
            window.olivSimulacrumScrubber &&
            window.olivOntologyGraph &&
            window.olivQuickGuide,
          ),
        { timeout: 30_000 },
      );
      await new Promise((r) => setTimeout(r, 350));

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

        // 1. Closed-boot 0x0 bounds across all O.L.I.V. drawers
        const closedBounds = {
          chronos: rectOf('oliv-chronos-studio'),
          scrubber: rectOf('oliv-simulacrum-scrubber'),
          ontology: rectOf('oliv-ontology-drawer'),
          quickGuide: rectOf('oliv-quick-guide-modal'),
          story: rectOf('oliv-story-studio-drawer'),
        };

        // 2. Chronos Studio: 2-row mobile header, Tab 1 Phoenix 1764–1908 preset, 63-pair purity, PHI2, Coord Dedup
        await window.olivChronosStudio.open('ophis');
        await new Promise((r) => setTimeout(r, 140));
        const titleEl = document.querySelector(
          '#oliv-chronos-studio .ocs-title',
        );
        const actionsEl = document.querySelector(
          '#oliv-chronos-studio .ocs-header-actions',
        );
        const titleRect = titleEl?.getBoundingClientRect();
        const actionsRect = actionsEl?.getBoundingClientRect();
        const badgeText =
          document
            .getElementById('oliv-chronos-status-badge')
            ?.textContent?.trim() || '';
        const subphaseText =
          document
            .getElementById('oliv-chronos-subphase-badge')
            ?.textContent?.trim() || '';
        const presetLabel =
          document
            .getElementById('oliv-oph-preset-phoenix')
            ?.textContent?.trim() || '';

        // Probe coord dedup check
        await window.olivChronosStudio.openWithCoordinates({
          lat: -34.7018,
          lon: 138.6297,
          label: 'Probe -34.7018, 138.6297',
          h3Res4: '84be601ffffffff',
          h3Res7: '87be601a2ffffff',
        });
        await new Promise((r) => setTimeout(r, 100));
        const probeContainerName =
          document.getElementById('oliv-oph-name')?.value || '';

        // Run Phoenix 1764-1908 preset
        await window.olivChronosStudio.runTab1Preset('phoenix_1764_1908');
        await new Promise((r) => setTimeout(r, 180));
        const card1997 = document.querySelector(
          '#oliv-oph-output .ocs-item[data-oph-hit-date="1997 CE"]',
        );
        const card1997HoloText =
          card1997?.querySelector('.ocs-holoflective-line')?.textContent || '';
        const card1997MsrfRevText =
          card1997?.querySelector('.ocs-msrf-reversals')?.textContent || '';
        const allOutputText =
          document.getElementById('oliv-oph-output')?.textContent || '';
        // Switch to Future Only and check dynamic >= 2027 rollover
        document.getElementById('oliv-oph-zfilter-future')?.click?.();
        await new Promise((r) => setTimeout(r, 100));
        const futureCards = [
          ...document.querySelectorAll(
            '#oliv-oph-output .ocs-item[data-oph-hit-date]',
          ),
        ].map((el) => el.getAttribute('data-oph-hit-date'));
        window.olivChronosStudio.close();

        // 3. 4D Scrubber match prefix cleanup
        await window.olivSimulacrumScrubber.open();
        await window.olivSimulacrumScrubber.setEpicenters?.([1971]);
        await window.olivSimulacrumScrubber.setForwardYear?.(2040);
        await new Promise((r) => setTimeout(r, 200));
        const scrubberMatchTexts = [
          ...document.querySelectorAll(
            '#oliv-simulacrum-scrubber .oss-match-item',
          ),
        ].map((el) => el.textContent?.trim() || '');
        window.olivSimulacrumScrubber.close();

        // 4. ? Quick Guide factual copy
        window.olivQuickGuide.open('overview');
        await new Promise((r) => setTimeout(r, 100));
        const guideOverviewText =
          document.getElementById('oliv-quick-guide-modal')?.textContent || '';
        document.getElementById('oliv-qg-tab-chronos')?.click?.();
        await new Promise((r) => setTimeout(r, 80));
        const guideChronosText =
          document.getElementById('oliv-quick-guide-modal')?.textContent || '';
        window.olivQuickGuide.close();

        // 5. Object Ontology Graph 2D constellation span & 0 label overlaps
        await window.olivOntologyGraph.open({
          lat: -34.4385,
          lon: 138.5117,
          label: 'Mallala HQ (SA)',
          targetYear: 2040,
          epicenter: 1971,
          forceRefresh: true,
        });
        for (let i = 0; i < 30; i += 1) {
          await new Promise((r) => setTimeout(r, 80));
          const st = window.olivOntologyGraph.getState();
          if (
            !st.loading &&
            st.nodeCount > 0 &&
            st.renderer?.isAnimating === false
          ) {
            break;
          }
        }
        const ontoState = window.olivOntologyGraph.getState();
        window.olivOntologyGraph.close();

        return {
          closedBounds,
          titleRect: titleRect
            ? {
                width: titleRect.width,
                height: titleRect.height,
                bottom: titleRect.bottom,
              }
            : null,
          actionsRect: actionsRect
            ? { top: actionsRect.top, bottom: actionsRect.bottom }
            : null,
          badgeText,
          subphaseText,
          presetLabel,
          probeContainerName,
          card1997Present: Boolean(card1997),
          card1997HoloText,
          card1997MsrfRevText,
          allOutputText,
          futureCards,
          scrubberMatchTexts,
          guideOverviewText,
          guideChronosText,
          ontoRendererStats: ontoState?.renderer || null,
        };
      });

      await page.close();
      return audit;
    };

    const mobile = await runViewportAudit(390, 844);
    const desktop = await runViewportAudit(1440, 900);

    for (const [vp, res] of [
      ['mobile 390x844', mobile],
      ['desktop 1440x900', desktop],
    ]) {
      for (const [k, b] of Object.entries(res.closedBounds)) {
        if (b) {
          assert.equal(b.width, 0, `${vp} ${k} closed-boot width must be 0`);
          assert.equal(b.height, 0, `${vp} ${k} closed-boot height must be 0`);
        }
      }
      assert.equal(res.badgeText, 'PHASE 3B.3 · 8 ENGINES');
      assert.match(res.subphaseText, /^3B\.(?:3\.1|[4-9]\d*(?:\.\d+)?)$/);
      assert.equal(res.presetLabel, 'Preset: Phoenix Sky 1764–1908 (1d=1yr)');
      assert.equal(
        res.probeContainerName,
        'Probe -34.7018, 138.6297',
        `${vp} Container Name must not duplicate coordinates`,
      );
      if (res.card1997Present) {
        assert.equal(
          res.card1997HoloText.includes('89/98'),
          false,
          `${vp} 1997 CE canonical Holoflective line must exclude 89/98`,
        );
        assert.ok(
          res.card1997MsrfRevText.includes('89↔98'),
          `${vp} 1997 CE must separate 89↔98 onto MSRF-631 Reversals line`,
        );
      }
      assert.ok(
        res.futureCards.includes('2040 CE'),
        `${vp} Future Only must include 2040 CE`,
      );
      assert.equal(
        res.futureCards.some((d) => /^2026\b/.test(String(d))),
        false,
        `${vp} Future Only in 2027 must exclude 2026`,
      );

      // Scrubber match row prefix cleanup
      const peleeRow = res.scrubberMatchTexts.find((t) => t.includes('Pelée'));
      assert.ok(
        peleeRow,
        `${vp} Scrubber must display Mount Pelée mirror match`,
      );
      assert.equal(
        peleeRow.includes('evolv2k_sulfate'),
        false,
        `${vp} Scrubber row must strip raw snake_case evolv2k_sulfate prefix: ${peleeRow}`,
      );
      assert.ok(
        peleeRow.includes('eVolv2k · 1902 CE —'),
        `${vp} Scrubber row must format cleanly as eVolv2k · 1902 CE — ...: ${peleeRow}`,
      );

      // ? Quick Guide factual copy
      assert.ok(
        res.guideOverviewText.includes('82-node (10-catalog)'),
        `${vp} Quick Guide Overview must report 82-node (10-catalog)`,
      );
      assert.ok(
        res.guideOverviewText.includes('HTTP 206 PMTiles v3'),
        `${vp} Quick Guide Overview must cite HTTP 206 PMTiles v3`,
      );
      assert.equal(
        res.guideOverviewText.includes('206-node'),
        false,
        `${vp} Quick Guide Overview must not say 206-node`,
      );
      assert.ok(
        res.guideChronosText.includes(
          'Tab 2 runs 181-Club Sports (ENG_01..ENG_06)',
        ),
        `${vp} Quick Guide Chronos must document Tab 2 Sports`,
      );
      assert.ok(
        res.guideChronosText.includes(
          'Tab 3 runs Seismic & G2+ Radar + Hurst Weekly DCA (ENG_07..ENG_08)',
        ),
        `${vp} Quick Guide Chronos must document Tab 3 Seismic & Hurst`,
      );

      // 2D Constellation span >= 0.70 and 0 label overlaps
      assert.ok(
        res.ontoRendererStats &&
          res.ontoRendererStats.nodeScreenSpanRatio >= 0.7,
        `${vp} 2D constellation span must be >= 0.70 (got ${res.ontoRendererStats?.nodeScreenSpanRatio})`,
      );
      assert.equal(
        res.ontoRendererStats.labelOverlapCount,
        0,
        `${vp} 2D constellation must have 0 overlapping label boxes`,
      );
    }

    // Mobile 390x844 specific 2-row header verification (title spacious, actions wrapped on row 2)
    assert.ok(
      mobile.titleRect && mobile.titleRect.width >= 240,
      `Mobile Chronos Studio title width must be >= 240px (got ${mobile.titleRect?.width})`,
    );
    assert.ok(
      mobile.titleRect && mobile.titleRect.height <= 46,
      `Mobile Chronos Studio title must not crush vertically (got height=${mobile.titleRect?.height})`,
    );
    assert.ok(
      mobile.actionsRect &&
        mobile.titleRect &&
        mobile.actionsRect.top >= mobile.titleRect.bottom - 2,
      'Mobile Chronos Studio badges + ? Guide must wrap cleanly onto row 2 below title',
    );

    assert.deepEqual(
      pageErrors,
      [],
      `Unexpected page errors: ${pageErrors.join(' | ')}`,
    );
    assert.deepEqual(
      consoleErrors,
      [],
      `Unexpected console errors: ${consoleErrors.join(' | ')}`,
    );
  },
);
