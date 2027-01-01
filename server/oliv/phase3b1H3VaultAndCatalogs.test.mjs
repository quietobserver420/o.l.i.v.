/**
 * O.L.I.V. Phase 3B.1-RC1 — Planetary Equal-Area H3 Spatial Grid, 4-Entrypoint
 * `Send to Chronos Studio` Geodetic Pin Resonance Bridge, Dual-Epoch Arithmetic
 * Midpoint & `3024/20736/22680` Macro Anchor Verifier, Primary Antiquarian + 6
 * Multi-Millennial H3 Catalogs, Spec-Compliant `127-Byte` PMTiles v3 HTTP `206`
 * Streamer, Colab Ultra 6-Folder Drive Ingest & Long-Press Viewport Bounds E2E.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  classifyAircraftOrigin,
  mergeMonotonicVesselClientPoints,
} from '../../src/oliv/craftTrails.mjs';
import {
  h3KRing,
  h3ToBoundary,
  h3ToCenter,
  isCanonicalH3Index,
  latLonToH3,
  resolveH3Pair,
  spatialJoinByH3,
} from '../../src/oliv/h3ClientGrid.mjs';
import {
  createPmtilesRangeReader,
  decodePmtilesHeader,
  PMTILES_V3_HEADER_BYTES,
} from '../../src/oliv/pmtilesRangeReader.mjs';
import {
  ARCHIVE_CATALOGS_PATH,
  loadReferenceCatalogs,
} from './archives/archiveRoutes.mjs';
import {
  encodePmtilesV3,
  parseHttpByteRange,
} from './archives/pmtilesV3Codec.mjs';
import { shouldSkipMissingDistInCi } from './ciDistGuard.mjs';
import { createCloudRunServer } from './cloudrunServer.mjs';
import { mergeMonotonicVesselTrackPoints } from './craftTracks.mjs';
import {
  findNearestIntraplateInfra,
  INTRAPLATE_INFRA_PATH,
  loadIntraplateInfraIndex,
} from './h3PlanetaryGrid.mjs';
import {
  DRIVE_VAULT_SPECS,
  evaluateRandomDataPrivacyPolicy,
  planPdfChunks,
  scanDriveVaultDelta,
} from './ingestWatcher.mjs';
import {
  buildMaritimeWakeSegments,
  findMidpointLandCrossing,
} from './maritimeFairways.mjs';
import {
  EPOCH_CONVENTIONS,
  getCanonicalEpochProgressions,
  getCanonicalMidpointTriples,
  HARMONIC_369_DOUBLING_SPINE,
  MACRO_MSRF_ANCHORS_6OF6,
  verifyMidpointTriple,
} from './ophis/midpointVerifier.mjs';
import { closeAllSseStreams } from './sseDeltaStream.mjs';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, '..', '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const OPHIS_DATA_DIR = path.join(THIS_DIR, 'ophis', 'data');

const EXPECTED_SEED_SIZES = Object.freeze({
  'stage24_sealed_production_manifest.json': 47_943,
  'csep532_live_seed.json': 233_034,
  'sports_team_state_seed.json': 170_773,
  'csep532_infra_index.json': 33_618,
});

const AUDITED_ROOT_SEAM_FILES = Object.freeze([
  'AGENTS.md',
  'Dockerfile.cloudrun',
  '.github/workflows/upstream-sync.yml',
  '.github/workflows/ci.yml',
  'build/allowedHosts.js',
  'scripts/pinokio-environment.mjs',
  'server/providers/gemini/request.js',
  'src/localRequestGate.mjs',
  'vite.config.js',
]);

function isAllowedOlivRepoPath(relPath) {
  return (
    relPath.startsWith('src/oliv/') ||
    relPath.startsWith('server/oliv/') ||
    relPath.startsWith('public/oliv/') ||
    AUDITED_ROOT_SEAM_FILES.includes(relPath)
  );
}

function findChromeExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    process.env.PUPPETEER_EXECUTABLE_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/chromium-browser',
    '/usr/bin/chromium',
  ].filter(Boolean);
  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  return null;
}

const CHROME_EXECUTABLE_PATH = findChromeExecutable();

/* ============================================================================
 * 1. UNIFIED EQUAL-AREA H3 PLANETARY GRID & INTRAPLATE INFRASTRUCTURE INDEX
 * ============================================================================ */

test('Phase 3B.1 Gate 1: Unified Equal-Area H3 Planetary Grid (Res 1..9) & Mallala < 150 km Regional Intraplate Infrastructure', () => {
  const testLocations = [
    { name: 'Mallala SA', lat: -34.4385, lon: 138.5117 },
    { name: 'Great Pyramid', lat: 29.9792, lon: 31.1342 },
    { name: 'North Pole', lat: 89.95, lon: 12.5 },
    { name: 'South Pole', lat: -89.95, lon: -75.0 },
    { name: 'Antimeridian East', lat: -18.1416, lon: 179.95 },
    { name: 'Antimeridian West', lat: -18.1416, lon: -179.95 },
  ];

  for (const loc of testLocations) {
    for (const res of [1, 4, 7, 9]) {
      const h3Id = latLonToH3(loc.lat, loc.lon, res);
      assert.equal(
        isCanonicalH3Index(h3Id),
        true,
        `${loc.name} Res-${res} H3 cell must match canonical 64-bit mode-1 hex format: ${h3Id}`,
      );
      const center = h3ToCenter(h3Id);
      assert.ok(center && Number.isFinite(center.lat) && Number.isFinite(center.lon));
      const boundary = h3ToBoundary(h3Id);
      assert.equal(boundary.length, 6, `${loc.name} Res-${res} must return 6-vertex hex`);
      const ring = h3KRing(h3Id, 1);
      assert.ok(ring.length >= 6 && ring.includes(h3Id));
    }
  }

  // Intraplate Australian & global infrastructure index
  const infraIndex = loadIntraplateInfraIndex();
  assert.ok(infraIndex.nodes.length >= 35, 'Intraplate index must contain AU + global nodes');
  const nearestMallala = findNearestIntraplateInfra(-34.4385, 138.5117, {
    maxDistanceKm: 150,
  });
  assert.ok(nearestMallala && Array.isArray(nearestMallala.nearbyNodes));
  assert.ok(
    nearestMallala.nearbyNodes.length >= 4,
    'Mallala must match >= 4 SA infrastructure nodes < 150 km',
  );
  assert.ok(
    nearestMallala.distanceKm < 60,
    `Nearest SA infra to Mallala must be < 60 km (got ${nearestMallala.distanceKm} km)`,
  );
  assert.ok(
    nearestMallala.nearbyNodes.some((n) =>
      /RAAF Base Edinburgh|Torrens Island|Para|Outer Harbor|YourDC/i.test(n.name),
    ),
    'SA regional infrastructure must include Adelaide/Edinburgh/Torrens/Para assets',
  );

  // Great-circle H3 spatial join
  const joined = spatialJoinByH3(-34.4385, 138.5117, infraIndex.nodes, {
    res: 4,
    maxDistanceKm: 150,
  });
  assert.ok(Array.isArray(joined.matches) && joined.matches.length >= 4);
  assert.equal(joined.matches[0].record.id, nearestMallala.id);
});

/* ============================================================================
 * 2. DUAL-EPOCH ARITHMETIC MIDPOINT VERIFIER & 3024/20736/22680 MACRO ANCHORS
 * ============================================================================ */

test('Phase 3B.1 Gate 2: Dual-Epoch Arithmetic Midpoint Verifier, Canonical Triples & 3024/20736/22680 MSRF Macro Anchors', () => {
  const progs = getCanonicalEpochProgressions();
  assert.equal(progs.length, 2);
  const astroProg = progs.find(
    (p) => p.convention === EPOCH_CONVENTIONS.ASTRONOMICAL_YEAR_ZERO,
  );
  const histProg = progs.find(
    (p) => p.convention === EPOCH_CONVENTIONS.SIGNED_HISTORICAL_NO_YEAR_ZERO,
  );
  assert.equal(astroProg.exact, true);
  assert.equal(astroProg.computedEnd, 2106);
  assert.equal(astroProg.startNumeric, -5238);
  assert.equal(histProg.exact, true);
  assert.equal(histProg.computedEnd, 2106);
  assert.equal(histProg.startNumeric, -4039);

  // Canonical locked triples
  const triples = getCanonicalMidpointTriples();
  assert.equal(triples.length, 3);
  for (const ct of triples) {
    assert.equal(ct.ok, true);
    assert.equal(ct.slipDetected, false, `Canonical triple ${ct.label} must have 0 slip`);
  }

  const t1 = verifyMidpointTriple({ start: '566 CE', claimedMidpoint: '1306 CE', end: '2046 CE' });
  assert.equal(t1.exactMidpointYear, 1306);
  assert.equal(t1.halfSpanYears, 740);
  assert.equal(t1.slipDetected, false);

  const t2 = verifyMidpointTriple({ start: '1783 CE', claimedMidpoint: '1914.5 CE', end: '2046 CE' });
  assert.equal(t2.exactMidpointYear, 1914.5);
  assert.equal(t2.halfSpanYears, 131.5);
  assert.equal(t2.slipDetected, false);

  // Flag hand-computed midpoint slip (`1783 -> 1915 -> 2046` slips +0.5 yr)
  const slipCheck = verifyMidpointTriple({ start: '1783 CE', claimedMidpoint: '1915 CE', end: '2046 CE' });
  assert.equal(slipCheck.slipDetected, true);
  assert.equal(slipCheck.slipYears, 0.5);

  // May 1919 -> late 1979 -> May 2040 (±60.5 yr)
  const t3 = verifyMidpointTriple({
    start: 'May 1919 CE',
    claimedMidpoint: 'late 1979 CE',
    end: 'May 2040 CE',
  });
  assert.ok(Math.abs(t3.halfSpanYears - 60.5) < 0.1);
  assert.equal(t3.slipDetected, false);

  // BCE -> CE boundary check in both conventions
  const bceAstro = verifyMidpointTriple({
    start: '5239 BCE',
    end: '2106 CE',
    convention: EPOCH_CONVENTIONS.ASTRONOMICAL_YEAR_ZERO,
  });
  assert.equal(bceAstro.crossesBceCeBoundary, true);
  assert.equal(bceAstro.exactMidpointYear, -1566);

  const bceHist = verifyMidpointTriple({
    start: '5239 BCE',
    end: '2106 CE',
    convention: EPOCH_CONVENTIONS.SIGNED_HISTORICAL_NO_YEAR_ZERO,
  });
  assert.equal(bceHist.crossesBceCeBoundary, true);
  assert.notEqual(bceHist.exactMidpointYear, bceAstro.exactMidpointYear);

  // 3 Long-Horizon 6-of-6 MSRF Macro Anchors & 7-octave 3·6·9 doubling spine
  assert.deepEqual(
    MACRO_MSRF_ANCHORS_6OF6.map((a) => a.value),
    [3024, 20736, 22680],
  );
  assert.deepEqual([...HARMONIC_369_DOUBLING_SPINE], [27, 54, 108, 216, 432, 864, 1728]);
});

/* ============================================================================
 * 3. PRIMARY ANTIQUARIAN + 6 MULTI-MILLENNIAL H3 CATALOGS, PMTILES v3 & COLAB INGEST
 * ============================================================================ */

test('Phase 3B.1 Gate 3: Primary Antiquarian + 6 Multi-Millennial Catalogs, 127-Byte PMTiles v3 Codec & Colab 6-Vault Delta Ingest Privacy', async () => {
  // 3A. Reference catalogs + compact JSON seed budget (< 250 KB combined)
  const combinedJsonBytes =
    statSync(ARCHIVE_CATALOGS_PATH).size + statSync(INTRAPLATE_INFRA_PATH).size;
  assert.ok(
    combinedJsonBytes < 250 * 1024,
    `Combined archive JSON seeds must be < 250 KB (got ${combinedJsonBytes} B)`,
  );

  const data = loadReferenceCatalogs();
  assert.ok(
    data.catalogs.length >= 7,
    'Must include Primary Antiquarian + all 6 Multi-Millennial catalogs',
  );
  const catIds = new Set(data.catalogs.map((c) => c.id));
  for (const required of [
    'antiquarian_sidereal',
    'evolv2k_sulfate',
    'miyake_cosmogenic',
    'gvp_holocene',
    'noaa_megathrust',
    'nasa_eclipse_darkenings',
    'fortean_antiquarian',
  ]) {
    assert.ok(catIds.has(required), `Missing required catalog ${required}`);
  }
  const allTitlesAndSummaries = data.nodes
    .map((n) => `${n.title} ${n.summary} ${n.primarySource || ''}`)
    .join(' ');
  for (const token of [
    'Whiston',
    'Newton',
    'Jackson',
    'Greswell',
    'Proctor',
    'Dayton',
    '208',
    'Aharonov–Bohm',
    '536',
    'Samalas',
    'Tambora',
    'Krakatoa',
    '5259 BCE',
    '774 CE',
    '993 CE',
    'Nuremberg',
    'Stralsund',
    'Carrington',
    'Tunguska',
    'Great Meteor Procession',
  ]) {
    assert.ok(allTitlesAndSummaries.includes(token), `Catalog corpus must cover ${token}`);
  }
  for (const node of data.nodes) {
    assert.equal(isCanonicalH3Index(node.h3Res4), true);
    assert.equal(isCanonicalH3Index(node.h3Res7), true);
    assert.ok(
      ['VERIFIED_TELEMETRY', 'VERIFIED_ARITHMETIC_IDENTITY', 'COMPETING_HYPOTHESIS'].includes(
        node.epistemicBadge,
      ),
    );
  }

  // Verify public/oliv/historical_nodes.czml & 127-byte PMTiles v3 binary artifact
  const czml = JSON.parse(
    readFileSync(path.join(REPO_ROOT, 'public/oliv/historical_nodes.czml'), 'utf8'),
  );
  assert.ok(Array.isArray(czml) && czml[0]?.id === 'document' && czml.length === data.nodes.length + 1);

  const pmBuf = readFileSync(path.join(REPO_ROOT, 'public/oliv/historical_nodes.pmtiles'));
  const hdr = decodePmtilesHeader(pmBuf.subarray(0, PMTILES_V3_HEADER_BYTES));
  assert.equal(hdr.magic, 'PMTiles');
  assert.equal(hdr.specVersion, 3);
  assert.equal(hdr.headerBytes, 127);
  assert.ok(hdr.numTileEntries >= 10);
  const parsedRange = parseHttpByteRange('bytes=0-126', pmBuf.length);
  assert.equal(parsedRange.ok, true);
  assert.equal(parsedRange.start, 0);
  assert.equal(parsedRange.end, 126);

  // Round-trip PMTiles v3 encoder sanity check
  const miniArchive = encodePmtilesV3({
    tiles: [{ z: 0, x: 0, y: 0, data: { type: 'FeatureCollection', features: [] } }],
    metadata: { name: 'test' },
  });
  assert.equal(decodePmtilesHeader(miniArchive.subarray(0, 127)).specVersion, 3);

  // 3C. Colab Ultra 6-folder Python runner compiles cleanly
  execFileSync('python3', ['-m', 'py_compile', 'server/oliv/colab/oliv_drive_h3_ingest.py'], {
    cwd: REPO_ROOT,
  });

  // 3D. Node 24 ingestWatcher.mjs: 6 vaults, SHA-256 checkpoint resume, 0-byte skip, 20-page PDF chunking, default-DENY Random Data privacy
  assert.equal(DRIVE_VAULT_SPECS.length, 6);
  const chunkPlan = planPdfChunks(233 * 1024 * 1024);
  assert.equal(chunkPlan.chunked, true);
  assert.equal(chunkPlan.chunkPages, 20);
  assert.ok(chunkPlan.chunks.length >= 10);

  assert.equal(
    evaluateRandomDataPrivacyPolicy('SA_Goldfields/barossa_reefs.geojson').allowed,
    true,
  );
  assert.equal(
    evaluateRandomDataPrivacyPolicy('Lake_Eyre/hydrology_2026.csv').allowed,
    true,
  );
  assert.equal(
    evaluateRandomDataPrivacyPolicy('Permaculture/mallala_orchard.md').allowed,
    true,
  );
  assert.equal(
    evaluateRandomDataPrivacyPolicy('Off_Grid/solar_bank.md').allowed,
    true,
  );
  assert.equal(
    evaluateRandomDataPrivacyPolicy('Personal/tax_return_2026.pdf').allowed,
    false,
  );
  assert.equal(
    evaluateRandomDataPrivacyPolicy('SA_Goldfields/family_passwords.txt').allowed,
    false,
  );
  assert.equal(
    evaluateRandomDataPrivacyPolicy('Random_Misc/unlisted_file.txt').allowed,
    false,
  );

  const tmpRoot = mkdtempSync(path.join(os.tmpdir(), 'oliv-ingest-test-'));
  try {
    mkdirSync(path.join(tmpRoot, 'archaix'), { recursive: true });
    mkdirSync(path.join(tmpRoot, 'Random Data', 'SA_Goldfields'), { recursive: true });
    mkdirSync(path.join(tmpRoot, 'Random Data', 'Personal'), { recursive: true });
    writeFileSync(
      path.join(tmpRoot, 'archaix', 'chronicon_excerpt.md'),
      'Verified triple 566 -> 1306 -> 2046 and slip 1783 -> 1915 -> 2046 at -34.4385, 138.5117\n',
    );
    writeFileSync(path.join(tmpRoot, 'archaix', 'zero_byte_placeholder.pdf'), '');
    writeFileSync(
      path.join(tmpRoot, 'Random Data', 'SA_Goldfields', 'adelaide_hills.md'),
      'Gold reef -34.9285, 138.6007\n',
    );
    writeFileSync(
      path.join(tmpRoot, 'Random Data', 'Personal', 'bank_statement.txt'),
      'PRIVATE DATA NEVER INDEX\n',
    );

    const run1 = scanDriveVaultDelta({ driveRoot: tmpRoot });
    assert.equal(run1.stats.processed, 2);
    assert.equal(run1.stats.skippedZeroByte, 1);
    assert.equal(run1.stats.deniedPrivacy, 1);
    assert.equal(run1.stats.midpointSlipsFlagged, 1);
    assert.equal(run1.extractedNodes.length, 2);

    // Second run with checkpoint skips unchanged files (delta = 0)
    const run2 = scanDriveVaultDelta({
      driveRoot: tmpRoot,
      checkpoint: run1.checkpoint,
    });
    assert.equal(run2.stats.processed, 0);
    assert.equal(run2.stats.skippedUnchanged, 2);
  } finally {
    rmSync(tmpRoot, { recursive: true, force: true });
  }
});

/* ============================================================================
 * 4. MARITIME MONOTONIC SPLICE, SORRENTO MIDPOINT CHECK, OUTBACK ARC & SEEDS GUARD
 * ============================================================================ */

test('Phase 3B.1 Gate 4: Monotonic AIS Splice, Sorrento 1.5..6 km Midpoint Land Check, Slate Under-Wake, Outback Join Altitude, Untouched 485,368 B Seeds & Root Seam Guard', () => {
  // 4A. Monotonic server + client AIS splice prevents V-spikes
  const historyPts = [
    { t: 1000, lat: -35.0, lon: 138.0 },
    { t: 1120, lat: -35.005, lon: 138.005 },
    { t: 1200, lat: -35.001, lon: 138.001 }, // stale splice backtrack
  ];
  const rollingPts = [
    { t: 1202, lat: -35.01, lon: 138.01, source: 'live' },
    { t: 1260, lat: -35.015, lon: 138.015, source: 'live' },
  ];
  const srvSpliced = mergeMonotonicVesselTrackPoints(historyPts, rollingPts);
  const cliSpliced = mergeMonotonicVesselClientPoints(historyPts, rollingPts);
  assert.equal(srvSpliced.length, 4);
  assert.equal(cliSpliced.length, 4);
  for (let i = 1; i < srvSpliced.length; i += 1) {
    assert.ok(srvSpliced[i].t > srvSpliced[i - 1].t, 'Server vessel splice must be strictly monotonic');
    assert.ok(cliSpliced[i].t > cliSpliced[i - 1].t, 'Client vessel splice must be strictly monotonic');
  }

  // 4B. Midpoint land-mask check across 1.5..6 km Sorrento thin spit
  const sorrentoA = { t: 1000, lat: -38.312, lon: 144.715, speed: 10 };
  const sorrentoB = { t: 1360, lat: -38.345, lon: 144.69, speed: 10 };
  assert.equal(findMidpointLandCrossing(sorrentoA, sorrentoB)?.id, 'mornington_peninsula');
  const sorrentoWake = buildMaritimeWakeSegments([sorrentoA, sorrentoB]);
  assert.equal(sorrentoWake.midpointLandChecksTriggered, 1);
  assert.equal(sorrentoWake.landCrossingsSuppressed, 1);
  assert.equal(sorrentoWake.fairwayGuidedCount, 1);
  assert.equal(sorrentoWake.segments.length, 1);
  assert.equal(sorrentoWake.segments[0].kind, 'OBSERVED');
  assert.ok(
    sorrentoWake.segments[0].points.some(
      (p) => Math.abs(p.lat - -38.298) < 0.015 && Math.abs(p.lon - 144.632) < 0.015,
    ),
    'Sorrento 4.2 km spit chord must route cleanly around Point Nepean through The Rip',
  );

  // 4C. Slate concentric under-wake in viteOlivPlugin.mjs
  const pluginSrc = readFileSync(path.join(REPO_ROOT, 'src/oliv/viteOlivPlugin.mjs'), 'utf8');
  assert.ok(pluginSrc.includes("segId + '-underwake'"));
  assert.ok(pluginSrc.includes("olivCssColor('#334155', 0.42)"));

  // 4D. Outback partial flight trace origin-arc with matched join altitude
  const outbackMeta = classifyAircraftOrigin(
    [
      { t: 1000, lat: -29.0135, lon: 134.7544, altMeters: 0, baroAltM: 0 }, // Coober Pedy pickup missing initial alt
      { t: 1300, lat: -30.1, lon: 135.5, altMeters: 10_668, baroAltM: 10_668 },
    ],
    {
      callsign: 'QFA735',
      originAirport: { code: 'ASP', iata: 'ASP', name: 'Alice Springs', lat: -23.8067, lon: 133.9022 },
      altitudeScale: 1.0,
      altitudeOffsetM: 120,
      currentAltFt: 35_000,
    },
  );
  assert.ok(outbackMeta.originArc, 'Partial outback trace must retain origin-to-first-fix dashed arc');
  assert.equal(outbackMeta.originArc.joinAltitudeMatched, true);
  assert.equal(outbackMeta.originArc.toAltMeters, 10_788);

  // 4E. Untouched 485,368 B core Chronos production seeds
  let totalBytes = 0;
  for (const [name, expected] of Object.entries(EXPECTED_SEED_SIZES)) {
    const size = statSync(path.join(OPHIS_DATA_DIR, name)).size;
    assert.equal(size, expected, `Core Chronos seed ${name} must remain untouched at ${expected} B`);
    totalBytes += size;
  }
  assert.equal(totalBytes, 485_368);

  // 4F. Studio badge & MASTER_PLAN_V3_4.md sync
  const studioSrc = readFileSync(path.join(REPO_ROOT, 'src/oliv/chronosStudio.js'), 'utf8');
  assert.match(studioSrc, /textContent:\s*'PHASE 3B\.[1-9]\d*(?:\.\d+)? · 8 ENGINES'/);
  const planMd = readFileSync(path.join(THIS_DIR, 'MASTER_PLAN_V3_4.md'), 'utf8');
  assert.ok(planMd.includes('626a29fa') && planMd.includes('90f1a4b2') && planMd.includes('25,820'));
  assert.ok(planMd.includes('Phase 3B.1-RC1 VERIFIED') && planMd.includes('phase3b1H3VaultAndCatalogs.test.mjs'));

  // 4G. Zero stray tracked upstream edits outside the 9 audited Root Seam files
  let hasUpstreamRef = false;
  try {
    execFileSync('git', ['rev-parse', '--verify', 'bf12785e1'], {
      cwd: REPO_ROOT,
      stdio: 'ignore',
    });
    hasUpstreamRef = true;
  } catch {
    hasUpstreamRef = false;
  }
  if (hasUpstreamRef) {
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
      `Zero stray upstream edits allowed outside 9 Root Seam files; found: ${stray.join(', ')}`,
    );
  }
});

/* ============================================================================
 * 5. PRODUCTION CLOUD RUN + HEADLESS CHROME 390x844 & 1440x900 E2E VERIFICATION
 * ============================================================================ */

test(
  'Phase 3B.1 Gate 5: Production Cloud Run APIs (Omni-Probe H3/SA Infra, Midpoint Verifier, PMTiles HTTP 206) & Headless Chrome E2E (All 4 Send-to-Chronos Buttons + 3-Zone 390x844 Long-Press Clamp + H3 Vault)',
  { timeout: 180_000 },
  async (t) => {
    if (shouldSkipMissingDistInCi(DIST_DIR)) {
      t.skip('Skipping compiled dist/index.html Chrome E2E in GitHub Actions unit-only shard');
      return;
    }
    assert.ok(existsSync(path.join(DIST_DIR, 'index.html')), 'dist/index.html must exist');

    const accessKey = 'phase3b1-chrome-e2e-key';
    const prodEnv = {
      NODE_ENV: 'production',
      OLIV_STATELESS_NO_CACHE: '1',
      OLIV_DISABLE_EXTERNAL_WEATHER: '1',
      K_SERVICE: 'oliv-omni-3b1',
      OLIV_ACCESS_KEY: accessKey,
    };

    const server = createCloudRunServer({
      distDir: DIST_DIR,
      env: () => prodEnv,
      includeProviders: true,
      fetchImpl: async () =>
        new Response(JSON.stringify({ type: 'FeatureCollection', features: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(async () => {
      closeAllSseStreams();
      await new Promise((r) => server.close(() => r()));
    });

    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    // Authenticate session cookie
    const loginRes = await fetch(`${baseUrl}/oliv-auth`, {
      method: 'POST',
      headers: {
        Origin: baseUrl,
        Referer: `${baseUrl}/`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: `passcode=${encodeURIComponent(accessKey)}&next=/`,
      redirect: 'manual',
    });
    assert.equal(loginRes.status, 303);
    const cookiePair = loginRes.headers.get('set-cookie').split(';')[0];
    const authHeaders = {
      Cookie: cookiePair,
      Origin: baseUrl,
      Referer: `${baseUrl}/`,
    };

    // 5A. Verify Omni-Probe H3 parity + Mallala < 150 km SA regional infrastructure
    const probeRes = await fetch(
      `${baseUrl}/api/oliv/omni-probe?lat=-34.4385&lon=138.5117`,
      { headers: authHeaders },
    );
    assert.equal(probeRes.status, 200);
    const probe = await probeRes.json();
    const expectedH3 = resolveH3Pair(-34.4385, 138.5117);
    assert.equal(probe.h3.res4, expectedH3.res4, 'Omni-Probe Res-4 must match h3PlanetaryGrid');
    assert.equal(probe.h3.res7, expectedH3.res7, 'Omni-Probe Res-7 must match h3PlanetaryGrid');
    assert.equal(probe.infrastructure.totalIndexedNodes, 42_236);
    assert.ok(probe.infrastructure.intraplateNodesIndexed >= 35);
    assert.ok(
      probe.infrastructure.nearestAsset &&
        probe.infrastructure.nearestAsset.distanceKm < 150,
      `Mallala Omni-Probe must resolve regional SA infra < 150 km (got ${probe.infrastructure.nearestAsset?.distanceKm} km)`,
    );

    // 5B. Verify authenticated POST /api/oliv/chronos/verify-midpoints
    const midRes = await fetch(`${baseUrl}/api/oliv/chronos/verify-midpoints`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pairs: [
          { start: '566 CE', end: '2046 CE', claimedMidpoint: '1306 CE' },
          { start: '1783 CE', end: '2046 CE', claimedMidpoint: '1914.5 CE' },
          { start: '1783 CE', end: '2046 CE', claimedMidpoint: '1915 CE' },
        ],
      }),
    });
    assert.equal(midRes.status, 200);
    const midJson = await midRes.json();
    assert.equal(midJson.batchPairs.length, 3);
    assert.equal(midJson.batchPairs[0].slipDetected, false);
    assert.equal(midJson.batchPairs[1].slipDetected, false);
    assert.equal(midJson.batchPairs[2].slipDetected, true);
    assert.equal(midJson.canonicalProgressions.length, 2);
    assert.equal(midJson.canonicalProgressions[0].exact, true);
    assert.equal(midJson.canonicalProgressions[1].exact, true);
    assert.deepEqual(
      midJson.macroAnchors6of6.map((a) => a.value),
      [3024, 20736, 22680],
    );

    // 5C. Verify GET /api/oliv/archives/catalogs & HTTP 206 byte-range PMTiles v3 slicing via pmtilesRangeReader
    const catRes = await fetch(`${baseUrl}/api/oliv/archives/catalogs`, {
      headers: authHeaders,
    });
    assert.equal(catRes.status, 200);
    const catJson = await catRes.json();
    assert.ok(catJson.catalogCount >= 7);
    assert.ok(catJson.totalNodeCount >= 40);

    const rangeRes = await fetch(
      `${baseUrl}/api/oliv/archives/pmtiles/historical_nodes.pmtiles`,
      {
        headers: { ...authHeaders, Range: 'bytes=0-126' },
      },
    );
    assert.equal(rangeRes.status, 206, 'PMTiles endpoint must return HTTP 206 Partial Content');
    assert.equal(rangeRes.headers.get('accept-ranges'), 'bytes');
    assert.match(rangeRes.headers.get('content-range') || '', /^bytes 0-126\/\d+$/);
    const rangeBytes = new Uint8Array(await rangeRes.arrayBuffer());
    assert.equal(rangeBytes.byteLength, 127);
    assert.equal(decodePmtilesHeader(rangeBytes).specVersion, 3);

    const reader = createPmtilesRangeReader(
      `${baseUrl}/api/oliv/archives/pmtiles/historical_nodes.pmtiles`,
      {
        fetchImpl: (url, init) =>
          fetch(url, {
            ...init,
            headers: { ...(init?.headers || {}), ...authHeaders },
          }),
      },
    );
    const readerHdr = await reader.getHeader();
    assert.equal(readerHdr.httpStatus, 206);
    assert.equal(readerHdr.headerBytes, 127);
    const tile0 = await reader.getTile(0, 0, 0);
    assert.equal(tile0.httpStatus, 206);
    assert.equal(tile0.json.type, 'FeatureCollection');
    assert.equal(tile0.json.features.length, catJson.totalNodeCount);

    if (!CHROME_EXECUTABLE_PATH) {
      return;
    }

    // 5D. Headless Chrome E2E across 390x844 (mobile) & 1440x900 (desktop)
    const { default: puppeteer } = await import('puppeteer-core');
    const browser = await puppeteer.launch({
      executablePath: CHROME_EXECUTABLE_PATH,
      headless: 'new',
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
      ],
    });
    t.after(() => browser.close().catch(() => {}));

    const page = await browser.newPage();
    t.after(() => page.close().catch(() => {}));

    const pageErrors = [];
    const consoleErrors = [];
    page.on('pageerror', (err) => pageErrors.push(String(err?.message || err)));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const txt = msg.text();
        if (!/WebGL|favicon|ERR_FAILED/i.test(txt)) {
          consoleErrors.push(txt);
        }
      }
    });

    await page.setCookie({
      name: cookiePair.split('=')[0],
      value: cookiePair.split('=').slice(1).join('='),
      domain: '127.0.0.1',
      path: '/',
    });
    await page.setRequestInterception(true);
    page.on('request', (req) => {
      const u = req.url();
      if (u.startsWith(`${baseUrl}/api/satellites/classified`)) {
        req.respond({ status: 200, contentType: 'text/plain', body: '' });
      } else if (u.startsWith(baseUrl) || u.startsWith('data:') || u.startsWith('blob:')) {
        req.continue();
      } else {
        req.abort();
      }
    });

    // --- MOBILE 390x844 E2E ---
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await page.waitForFunction(
      () =>
        Boolean(
          window.olivChronosStudio &&
            window.olivPlacePin &&
            window.olivOmniProbe &&
            window.olivPinsManager &&
            window.olivH3Vault &&
            typeof window.__olivOpenChronosWithPin === 'function',
        ),
      { timeout: 20_000 },
    );

    const mobileBoot = await page.evaluate(() => {
      const boxZero = (id) => {
        const el = document.getElementById(id);
        if (!el) return true;
        const r = el.getBoundingClientRect();
        return r.width === 0 && r.height === 0;
      };
      return {
        closedBootZero: {
          studio: boxZero('oliv-chronos-studio'),
          h3Drawer: boxZero('oliv-h3-vault-drawer'),
          h3Dossier: boxZero('oliv-h3-dossier-card'),
          longpressPill: boxZero('oliv-pin-longpress-pill'),
          longpressTarget: boxZero('oliv-pin-longpress-target'),
          omniProbe: boxZero('oliv-omni-probe-drawer'),
        },
        h3LayerOffOnBoot: window.olivH3Vault.isLayerEnabled() === false,
        closedOverflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
      };
    });
    assert.deepEqual(mobileBoot.closedBootZero, {
      studio: true,
      h3Drawer: true,
      h3Dossier: true,
      longpressPill: true,
      longpressTarget: true,
      omniProbe: true,
    });
    assert.equal(mobileBoot.h3LayerOffOnBoot, true);
    assert.equal(mobileBoot.closedOverflowX, false);

    // 5E. 3-Zone (Left x=40, Middle x=195, Right x=365) 390x844 Long-Press Viewport Bounds E2E
    const longPressZones = await page.evaluate(() => {
      const results = [];
      for (const z of [
        { zone: 'left', x: 40, y: 380 },
        { zone: 'middle', x: 195, y: 380 },
        { zone: 'right', x: 365, y: 380 },
      ]) {
        window.olivPlacePin.triggerLongPressAt(z.x, z.y, {
          lat: -34.4385,
          lon: 138.5117,
        });
        const pill = document.getElementById('oliv-pin-longpress-pill');
        const closeBtn = pill.querySelector('[data-action="pill-close"]');
        const dot = document.getElementById('oliv-pin-longpress-target');
        const pr = pill.getBoundingClientRect();
        const cr = closeBtn.getBoundingClientRect();
        const dr = dot.getBoundingClientRect();
        results.push({
          zone: z.zone,
          pill: {
            left: Math.round(pr.left),
            right: Math.round(pr.right),
            top: Math.round(pr.top),
            bottom: Math.round(pr.bottom),
            width: Math.round(pr.width),
          },
          closeBtn: {
            left: Math.round(cr.left),
            right: Math.round(cr.right),
            top: Math.round(cr.top),
            bottom: Math.round(cr.bottom),
          },
          targetDot: {
            hidden: dot.hidden,
            centerX: Math.round(dr.left + dr.width / 2),
            centerY: Math.round(dr.top + dr.height / 2),
            expectedX: z.x,
            expectedY: z.y,
          },
        });
      }
      window.olivPlacePin.hideLongPressPill();
      const dotAfterClose = document.getElementById('oliv-pin-longpress-target');
      const dotAfterRect = dotAfterClose.getBoundingClientRect();
      return {
        results,
        dotHiddenAfterClose:
          dotAfterClose.hidden && dotAfterRect.width === 0 && dotAfterRect.height === 0,
      };
    });

    for (const r of longPressZones.results) {
      assert.ok(
        r.pill.left >= 8 && r.pill.right <= 382 && r.pill.top >= 96 && r.pill.bottom <= 756,
        `Long-press pill (${r.zone}) out of 390x844 safe bounds: ${JSON.stringify(r.pill)}`,
      );
      assert.ok(
        r.closeBtn.left >= 8 && r.closeBtn.right <= 382 && r.closeBtn.top >= 96 && r.closeBtn.bottom <= 756,
        `Long-press X button (${r.zone}) out of 390x844 safe bounds: ${JSON.stringify(r.closeBtn)}`,
      );
      assert.equal(r.targetDot.hidden, false);
      assert.ok(Math.abs(r.targetDot.centerX - r.targetDot.expectedX) <= 2);
      assert.ok(Math.abs(r.targetDot.centerY - r.targetDot.expectedY) <= 2);
    }
    assert.equal(longPressZones.dotHiddenAfterClose, true);

    // 5F. Real Chrome E2E clicks on ALL 4 "Send to Chronos Studio" Entrypoints
    const entryResults = await page.evaluate(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const readStudioState = () => {
        const studio = document.getElementById('oliv-chronos-studio');
        const activeTab =
          studio?.querySelector('.ocs-tab[aria-selected="true"]')?.getAttribute('data-tab') || '';
        const pinCard = document.getElementById('oliv-chronos-geodetic-pin-card');
        const pinText = pinCard?.textContent || '';
        const containerName = document.getElementById('oliv-oph-name')?.value || '';
        const badgeText =
          document.getElementById('oliv-chronos-status-badge')?.textContent?.trim() || '';
        return {
          studioVisible: Boolean(studio && !studio.hidden && studio.getBoundingClientRect().height > 100),
          activeTab,
          pinCardVisible: Boolean(pinCard && !pinCard.hidden),
          pinText,
          containerName,
          badgeText,
        };
      };

      // Save a Field Pin in Mallala first
      const savedPin = await window.olivPlacePin.persistPin({
        lat: -34.4385,
        lon: 138.5117,
        label: 'Mallala HQ',
        category: 'sa_regional',
      });

      // (1) FIELD PINS modal -> Chronos button
      await window.olivPinsManager.open();
      await wait(150);
      const pinsChronosBtn = document.querySelector(
        '#oliv-pins-manager-drawer [data-action="chronos"]',
      );
      pinsChronosBtn.click();
      await wait(300);
      const r1 = {
        ...readStudioState(),
        pinsModalClosed: document.getElementById('oliv-pins-manager-drawer')?.hidden === true,
      };
      await window.olivChronosStudio.close();

      // (2) On-map Pin popup card -> Chronos Studio button
      window.dispatchEvent(
        new CustomEvent('oliv:waypoint-picked', {
          detail: {
            waypoint: savedPin,
            screenPosition: { x: 195, y: 400 },
          },
        }),
      );
      await wait(150);
      const popChronosBtn = document.getElementById('oliv-wp-pop-chronos');
      popChronosBtn.click();
      await wait(300);
      const r2 = {
        ...readStudioState(),
        popoverClosed: document.getElementById('oliv-waypoint-popover')?.hidden === true,
      };
      await window.olivChronosStudio.close();

      // (3) OMNI-PROBE drawer -> Send to Chronos Studio button
      await window.olivOmniProbe.inspect(-34.4385, 138.5117, {
        label: 'Mallala Probe',
      });
      await wait(250);
      const probeChronosBtn = document.querySelector(
        '#oliv-omni-probe-drawer [data-action="open-chronos"]',
      );
      probeChronosBtn.click();
      await wait(300);
      const r3 = {
        ...readStudioState(),
        probeClosed: document.getElementById('oliv-omni-probe-drawer')?.hidden === true,
      };
      await window.olivChronosStudio.close();

      // (4) H3 Historical Archive Vault -> Dossier Card -> Send to Chronos Studio button + PMTiles 206 probe + 3D toggle
      await window.olivH3Vault.openDrawer();
      await wait(250);
      const pmStatus = await window.olivH3Vault.probePmtiles();
      await window.olivH3Vault.setLayerEnabled(true);
      const firstItem = document.querySelector('#oliv-h3-vault-drawer [data-node-id]');
      firstItem.click();
      await wait(150);
      const dossierBtn = document.getElementById('oliv-h3-dossier-send-chronos');
      dossierBtn.click();
      await wait(300);
      const r4 = {
        ...readStudioState(),
        dossierClosed: document.getElementById('oliv-h3-dossier-card')?.hidden === true,
        drawerClosed: document.getElementById('oliv-h3-vault-drawer')?.hidden === true,
        pmStatus,
      };
      await window.olivH3Vault.setLayerEnabled(false);

      // Verify Tab 1 Midpoint & Macro-Anchor Verifier card + Verify button
      const verifyBtn = document.getElementById('oliv-mp-verify-btn');
      verifyBtn.click();
      let midOutText = '';
      for (let i = 0; i < 20; i += 1) {
        await wait(100);
        midOutText = document.getElementById('oliv-mp-output')?.textContent || '';
        if (midOutText.trim().length > 0) break;
      }
      const midCardText =
        document.getElementById('oliv-midpoint-verifier-card')?.textContent || '';

      return { r1, r2, r3, r4, midCardText, midOutText };
    });

    assert.equal(entryResults.r1.pinsModalClosed, true);
    assert.equal(entryResults.r2.popoverClosed, true);
    assert.equal(entryResults.r3.probeClosed, true);
    assert.equal(entryResults.r4.dossierClosed, true);
    assert.equal(entryResults.r4.drawerClosed, true);
    assert.equal(entryResults.r4.pmStatus.httpStatus, 206);
    assert.equal(entryResults.r4.pmStatus.headerBytes, 127);

    for (const [name, res] of [
      ['FIELD PINS row Chronos', entryResults.r1],
      ['On-map Pin popup Chronos Studio', entryResults.r2],
      ['Omni-Probe Send to Chronos Studio', entryResults.r3],
      ['H3 Archive Dossier Send to Chronos Studio', entryResults.r4],
    ]) {
      assert.equal(res.studioVisible, true, `${name} must open Studio visibly`);
      assert.equal(res.activeTab, 'ophis', `${name} must switch Studio to Tab 1 (ophis)`);
      assert.equal(res.pinCardVisible, true, `${name} must show ACTIVE GEODETIC PIN TARGET card`);
      assert.match(res.badgeText, /^PHASE 3B\.[1-9]\d*(?:\.\d+)? · 8 ENGINES$/);
      assert.ok(
        res.pinText.includes('H3 R4') && /GREAT PYRAMID/i.test(res.pinText),
        `${name} target card must display H3 & Great Pyramid metrics`,
      );
      assert.ok(
        res.containerName.includes('(') && res.containerName.includes(')'),
        `${name} must populate .oph Container Name with label & coords`,
      );
    }
    assert.ok(
      entryResults.midCardText.includes('3024') &&
        entryResults.midCardText.includes('20736') &&
        entryResults.midCardText.includes('22680') &&
        entryResults.midOutText.includes('EXACT MIDPOINT VERIFIED'),
      `Tab 1 Midpoint & Macro-Anchor Verifier must verify midpoints and display 3024 / 20736 / 22680 anchors (got midOutText=${JSON.stringify(entryResults.midOutText)})`,
    );

    // --- DESKTOP 1440x900 CLOSED-BOOT & STUDIO CHECK ---
    await page.setViewport({ width: 1440, height: 900, isMobile: false, hasTouch: false });
    await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await page.waitForFunction(
      () => Boolean(window.olivChronosStudio && window.olivH3Vault),
      { timeout: 40_000 },
    );
    const desktopAudit = await page.evaluate(async () => {
      const boxZero = (id) => {
        const el = document.getElementById(id);
        if (!el) return true;
        const r = el.getBoundingClientRect();
        return r.width === 0 && r.height === 0;
      };
      const closedBoot = {
        studio: boxZero('oliv-chronos-studio'),
        h3Drawer: boxZero('oliv-h3-vault-drawer'),
        h3Dossier: boxZero('oliv-h3-dossier-card'),
      };
      const closedOverflowX =
        document.documentElement.scrollWidth > window.innerWidth + 1;
      await window.olivChronosStudio.open();
      const badge =
        document.getElementById('oliv-chronos-status-badge')?.textContent?.trim() || '';
      return { closedBoot, closedOverflowX, badge };
    });
    assert.deepEqual(desktopAudit.closedBoot, {
      studio: true,
      h3Drawer: true,
      h3Dossier: true,
    });
    assert.equal(desktopAudit.closedOverflowX, false);
    assert.match(desktopAudit.badge, /^PHASE 3B\.[1-9]\d*(?:\.\d+)? · 8 ENGINES$/);

    assert.deepEqual(pageErrors, [], `Expected 0 pageerror exceptions; got: ${pageErrors.join(' | ')}`);
    assert.deepEqual(consoleErrors, [], `Expected 0 console errors; got: ${consoleErrors.join(' | ')}`);
  },
);
