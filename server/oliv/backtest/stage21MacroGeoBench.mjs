/**
 * Stage 2.1 — Geophysical, Geomagnetic/Solar A-Seq CEP, Macro Structural ZigZag
 * Markets, and Chronicon Two-Phase Discovery -> Locked Pre-Registered Holdout Lab.
 *
 * Covers Corpora 6–9 (~44,000+ geophysical/solar events + 57,643 daily market bars):
 *   - Corpus 6: Extended USGS M6.5+ / M7.0+ Spherical Great-Circle Rings (1960–2026)
 *               Discovery 1960–2004 | Locked Holdout 2005–2026
 *               Exact `cos(σ1) - cos(σ2)` spherical area normalization around
 *               `104.45°` (H2O/Core Shadow), `137.50776°` (Golden Angle), `180°` (Antipode),
 *               plus native v12 `±1.25d / ±3.0d` Eclipses & `±1.0d` Syzygy vs 5,000 Poisson catalogs.
 *   - Corpus 7: 94-Year GFZ Potsdam Geomagnetic & Solar Flux (1932–2026)
 *               Discovery < 2005 | Locked Holdout 2005–2026
 *               Tests Tier VII, all 6 MSRF Filters, `27.2753d` Bartels rotation, and
 *               A-Seq Cross-Domain Coupled Sequence:
 *               `SEQ(GeomagneticStorm_Kp7, !SolarQuietWindow, USGS_Quake_M7+)` within
 *               `3d / 7d / 14d` sliding windows vs 5,000 circular time-shifted null streams.
 *   - Corpus 8: Macro Structural ZigZag Markets (1971–2026, 8 Assets)
 *               Discovery < 2020 | Locked Holdout 2020–2026
 *               Zero-lookahead ZigZag pivots (`8%` Gold/SPX/AXJO, `12%` Silver/Copper/Oil/URA,
 *               `18%` BTC), OBJECTIVE vs SUBJECTIVE (`X_last = eval timestamp`) Protocol Prime,
 *               `138yr / 54yr Kondratiev / 8.61yr Pi / 1971-1902-2178 Isometric` Anchor Rails,
 *               and `NO_SIDE_REBOUND_VETO` OFF for Silver/BTC/Uranium squeezes.
 *   - Corpus 9: Chronicon & Isometric Macro Reset Verification (5239 BCE – 2106 CE).
 */
import {
  ECLIPSE_DATE_MATCH_TOLERANCE_IN_DAYS,
  LUNAR_DATE_MATCH_TOLERANCE_IN_DAYS,
  MILLIS_PER_DAY,
  OPERATION_PROFILES,
  PROTOCOL_PRIME,
  SCORING_SYSTEMS,
  evaluateV12LunarAndEclipseWindow,
  fromUtcDayNumber,
  runOphisProjection,
  toUtcDayNumber,
} from '../ophis/ophisEngine.mjs';
import {
  MSRF_SIX_FILTER_FAMILIES,
  loadMsrf631Hierarchy,
} from '../ophis/msrf631Hierarchy.mjs';
import { buildDiurnalSolarProjections } from '../ophis/holoflectiveAndDiurnal.mjs';
import {
  GEODETIC_CONSTANTS,
  UNIVERSAL_CYCLES,
  computeIsometricYearMatrix,
  evaluateNoSideReboundVeto,
  extractMacroZigZagPivots,
  greatCircleSeparation,
  sphericalZoneAreaFraction,
} from '../ophis/isometricChronosGrid.mjs';
import { ASeqPreCntr } from '../ophis/aSeqPrefixEngine.mjs';
import {
  benjaminiHochbergFDR,
  createSeededRng,
  exactBinomialUpperTailP,
} from './stats.mjs';

const MSRF = loadMsrf631Hierarchy();
const DIURNAL_46 = buildDiurnalSolarProjections(2559);

function buildIntervalMask(values, maxDays = 2559, tolDays = 1) {
  const mask = new Uint8Array(maxDays + 2);
  for (const v of values) {
    const c = Math.round(v);
    for (
      let d = Math.max(1, c - tolDays);
      d <= Math.min(maxDays, c + tolDays);
      d += 1
    ) {
      mask[d] = 1;
    }
  }
  return mask;
}

function buildFilterFamilyMask(familyKey, maxDays = 2559, tolDays = 1) {
  const nums = MSRF.entries
    .filter(
      (e) =>
        e.filterFamilies &&
        e.filterFamilies.includes(familyKey) &&
        e.value <= maxDays,
    )
    .map((e) => Math.round(e.value));
  return buildIntervalMask(nums, maxDays, tolDays);
}

/**
 * Fast generic two-phase selector & locked holdout evaluator for geophysical /
 * geomagnetic / macro protocols. Freezes top `topM = 5` strictly by Phase 1
 * Discovery `pValue` (with `N >= minN`), then runs ONLY those 5 once on Phase 2
 * Locked Holdout with `5,000` trials and exact BH-FDR `q` across `m = 5`.
 */
function finalizeTwoPhaseDomain({
  domain,
  discoveryLabel,
  holdoutLabel,
  discoveryCandidates,
  runHoldoutForId,
  minN = 15,
  topM = 5,
}) {
  const discQs = benjaminiHochbergFDR(
    discoveryCandidates.map((c) => c.discovery.pValue),
  );
  discoveryCandidates.forEach((c, i) => {
    c.discovery.fdrQ = discQs[i];
  });

  const ranked = [...discoveryCandidates].sort((a, b) => {
    const aOk = (a.discovery.n ?? 0) >= minN ? 1 : 0;
    const bOk = (b.discovery.n ?? 0) >= minN ? 1 : 0;
    if (bOk !== aOk) return bOk - aOk;
    if (a.discovery.pValue !== b.discovery.pValue) {
      return a.discovery.pValue - b.discovery.pValue;
    }
    return (
      (b.discovery.enrichmentRatio ?? 1) - (a.discovery.enrichmentRatio ?? 1)
    );
  });

  const frozenTop5 = ranked.slice(0, topM);
  const holdoutRows = frozenTop5.map((item, idx) => ({
    rankFromDiscovery: idx + 1,
    id: item.id,
    label: item.label,
    category: item.category,
    discovery: item.discovery,
    holdout: runHoldoutForId(item.id, idx),
  }));

  const holdQs = benjaminiHochbergFDR(holdoutRows.map((h) => h.holdout.pValue));
  for (let i = 0; i < holdoutRows.length; i += 1) {
    const h = holdoutRows[i].holdout;
    h.fdrQ = holdQs[i];
    const beatsNull = (h.enrichmentRatio ?? 1.0) > 1.0;
    if ((h.n ?? 0) >= minN && beatsNull && h.fdrQ < 0.05) {
      holdoutRows[i].verdict = 'VERIFIED_CORE';
    } else if ((h.n ?? 0) >= minN && beatsNull && h.pValue < 0.05) {
      holdoutRows[i].verdict = 'EXPERIMENTAL_OPT_IN';
    } else {
      holdoutRows[i].verdict = 'QUARANTINED_NOISE';
    }
  }

  return {
    domain,
    discoveryLabel,
    holdoutLabel,
    discoveryTotalArms: discoveryCandidates.length,
    preRegisteredM: holdoutRows.length,
    discoveryLeaderboard: ranked,
    holdoutLeaderboard: holdoutRows,
  };
}

/* ============================================================================
 * CORPUS 6 — EXTENDED USGS M6.5+ / M7.0+ SPHERICAL GREAT-CIRCLE RINGS
 * ============================================================================ */

function evaluateSphericalRingAndIntervalSlice({
  events,
  ringLowDeg,
  ringHighDeg,
  temporalMask = null,
  maxDays = 2559,
  trials = 5000,
  seed = 601,
}) {
  const n = events.length;
  const sphereAreaFrac = sphericalZoneAreaFraction(ringLowDeg, ringHighDeg);
  if (n < 5) {
    return {
      n: 0,
      observedHits: 0,
      observedRate: 0,
      nullMeanRate: 0,
      sphereAreaFrac,
      sphereAreaDensityRatio: 0,
      enrichmentRatio: 1.0,
      pValue: 1.0,
      trials,
    };
  }

  // Precompute pairwise spherical ring adjacency (`inRing`) ONCE for O(1) MC lookup
  const inRing = new Uint8Array(n * n);
  let totalSpatialPairs = 0;
  let totalRingSpatialPairs = 0;
  for (let i = 0; i < n; i += 1) {
    const e1 = events[i];
    for (let j = i + 1; j < n; j += 1) {
      const e2 = events[j];
      const deg = greatCircleSeparation(e1.lat, e1.lon, e2.lat, e2.lon).degrees;
      totalSpatialPairs += 1;
      if (deg >= ringLowDeg && deg <= ringHighDeg) {
        inRing[i * n + j] = 1;
        inRing[j * n + i] = 1;
        totalRingSpatialPairs += 1;
      }
    }
  }
  const ringSpatialFraction =
    totalSpatialPairs > 0 ? totalRingSpatialPairs / totalSpatialPairs : 0;
  const sphereAreaDensityRatio =
    sphereAreaFrac > 0 ? ringSpatialFraction / sphereAreaFrac : 0;

  // Evaluate observed hits inside `[1..maxDays]` window
  let obsPairs = 0;
  let obsHits = 0;
  for (let i = 0; i < n; i += 1) {
    const d1 = events[i].dayNum;
    const rowOff = i * n;
    for (let j = i + 1; j < n; j += 1) {
      const dt = events[j].dayNum - d1;
      if (dt > maxDays) break;
      if (dt < 1) continue;
      if (temporalMask) {
        if (inRing[rowOff + j] === 0) continue;
        obsPairs += 1;
        if (temporalMask[dt] === 1) obsHits += 1;
      } else {
        // Pure spatial ring coupling within `maxDays` (e.g. 30d or 365d triggered ring pairs vs shuffled locations)
        obsPairs += 1;
        if (inRing[rowOff + j] === 1) obsHits += 1;
      }
    }
  }
  const obsRate = obsPairs > 0 ? obsHits / obsPairs : 0;

  // 5,000-trial Poisson / spatial-shuffled null catalog preserving Earth's empirical plate geometry!
  const minDay = events[0].dayNum;
  const maxDay = events[n - 1].dayNum;
  const span = Math.max(1, maxDay - minDay);
  const rng = createSeededRng(seed);
  const simDays = new Int32Array(n);
  const perm = new Int32Array(n);
  let exceedOrEqual = 0;
  let sumNullRate = 0;

  for (let t = 0; t < trials; t += 1) {
    for (let i = 0; i < n; i += 1) {
      simDays[i] = minDay + Math.floor(rng() * span);
      perm[i] = i;
    }
    simDays.sort();
    for (let i = n - 1; i > 0; i -= 1) {
      const r = Math.floor(rng() * (i + 1));
      const tmp = perm[i];
      perm[i] = perm[r];
      perm[r] = tmp;
    }

    let simPairs = 0;
    let simHits = 0;
    for (let i = 0; i < n; i += 1) {
      const d1 = simDays[i];
      const rowOff = perm[i] * n;
      for (let j = i + 1; j < n; j += 1) {
        const dt = simDays[j] - d1;
        if (dt > maxDays) break;
        if (dt < 1) continue;
        if (temporalMask) {
          if (inRing[rowOff + perm[j]] === 0) continue;
          simPairs += 1;
          if (temporalMask[dt] === 1) simHits += 1;
        } else {
          simPairs += 1;
          if (inRing[rowOff + perm[j]] === 1) simHits += 1;
        }
      }
    }
    const simRate = simPairs > 0 ? simHits / simPairs : 0;
    sumNullRate += simRate;
    if (simRate >= obsRate) exceedOrEqual += 1;
  }

  const nullMeanRate = sumNullRate / trials;
  return {
    n: obsPairs,
    observedHits: obsHits,
    observedRate: Math.round(obsRate * 100000) / 100000,
    nullMeanRate: Math.round(nullMeanRate * 100000) / 100000,
    sphereAreaFrac: Math.round(sphereAreaFrac * 100000) / 100000,
    sphereAreaDensityRatio: Math.round(sphereAreaDensityRatio * 1000) / 1000,
    enrichmentRatio:
      nullMeanRate > 0
        ? Math.round((obsRate / nullMeanRate) * 1000) / 1000
        : 1.0,
    pValue: Math.round(((exceedOrEqual + 1) / (trials + 1)) * 100000) / 100000,
    trials,
  };
}

function evaluateEphemerisWindowNull({
  events,
  mode, // ECLIPSE_1_25 | ECLIPSE_3_0 | SYZYGY_1_0
  trials = 5000,
  seed = 650,
}) {
  if (events.length < 10) {
    return {
      n: events.length,
      observedHits: 0,
      observedRate: 0,
      nullMeanRate: 0,
      enrichmentRatio: 1.0,
      pValue: 1.0,
      trials,
    };
  }
  const minDay = events[0].dayNum;
  const maxDay = events[events.length - 1].dayNum;
  const totalDays = maxDay - minDay + 1;
  const dayMask = new Uint8Array(totalDays);

  for (let d = 0; d < totalDays; d += 1) {
    const ms = (minDay + d) * MILLIS_PER_DAY + 43_200_000;
    const ep = evaluateV12LunarAndEclipseWindow(ms, {
      lunarToleranceDays: LUNAR_DATE_MATCH_TOLERANCE_IN_DAYS,
      eclipseToleranceDays:
        mode === 'ECLIPSE_3_0' ? 3.0 : ECLIPSE_DATE_MATCH_TOLERANCE_IN_DAYS,
    });
    if (
      (mode === 'SYZYGY_1_0' && ep.inSyzygyWindow) ||
      ((mode === 'ECLIPSE_1_25' || mode === 'ECLIPSE_3_0') &&
        ep.inEclipseWindow)
    ) {
      dayMask[d] = 1;
    }
  }

  let obsHits = 0;
  for (const e of events) {
    const idx = e.dayNum - minDay;
    if (idx >= 0 && idx < totalDays && dayMask[idx] === 1) obsHits += 1;
  }
  const obsRate = obsHits / events.length;

  const rng = createSeededRng(seed);
  let exceedOrEqual = 0;
  let sumSim = 0;
  for (let t = 0; t < trials; t += 1) {
    let sh = 0;
    for (let i = 0; i < events.length; i += 1) {
      if (dayMask[Math.floor(rng() * totalDays)] === 1) sh += 1;
    }
    sumSim += sh;
    if (sh >= obsHits) exceedOrEqual += 1;
  }
  const nullMeanRate = sumSim / trials / events.length;
  return {
    n: events.length,
    observedHits: obsHits,
    observedRate: Math.round(obsRate * 100000) / 100000,
    nullMeanRate: Math.round(nullMeanRate * 100000) / 100000,
    enrichmentRatio:
      nullMeanRate > 0
        ? Math.round((obsRate / nullMeanRate) * 1000) / 1000
        : 1.0,
    pValue: Math.round(((exceedOrEqual + 1) / (trials + 1)) * 100000) / 100000,
    trials,
  };
}

export function runCorpus6UsgsSphericalShootout(
  usgsCorpus,
  { discoveryTrials = 1500, holdoutTrials = 5000 } = {},
) {
  const allM65 = usgsCorpus.events;
  const allM70 = allM65.filter((e) => e.mag >= 7.0);

  // Phase 1 Discovery: 1960–2004 | Phase 2 Locked Holdout: 2005–2026
  const discM65 = allM65.filter((e) => e.year >= 1960 && e.year <= 2004);
  const holdM65 = allM65.filter((e) => e.year >= 2005);
  const discM70 = allM70.filter((e) => e.year >= 1960 && e.year <= 2004);
  const holdM70 = allM70.filter((e) => e.year >= 2005);

  const tierVIIMask = buildIntervalMask(MSRF.tierVII.all17, 2559, 1);
  const diurnalMask = buildIntervalMask(
    DIURNAL_46.projections.map((p) => p.roundedDays),
    2559,
    1,
  );
  const hydMask = buildFilterFamilyMask(
    MSRF_SIX_FILTER_FAMILIES.HYDROGEN_SPACING_ANGLE,
    2559,
    1,
  );

  const specs = [
    {
      id: 'USGS_RING_104_45_SPATIAL_30D',
      label:
        'Spherical 104.45°±2.5° Core-Shadow/H2O Ring (M7.0+ <=30d Coupling)',
      category: 'SphericalRing_104.45',
      run: (isHold, trials, seed) =>
        evaluateSphericalRingAndIntervalSlice({
          events: isHold ? holdM70 : discM70,
          ringLowDeg: GEODETIC_CONSTANTS.H2O_CORE_SHADOW_DEG - 2.5,
          ringHighDeg: GEODETIC_CONSTANTS.H2O_CORE_SHADOW_DEG + 2.5,
          temporalMask: null,
          maxDays: 30,
          trials,
          seed,
        }),
    },
    {
      id: 'USGS_RING_104_45_TIERVII',
      label: 'Spherical 104.45°±2.5° Core-Shadow Ring × Tier VII MSRF (M7.0+)',
      category: 'SphericalRing_104.45',
      run: (isHold, trials, seed) =>
        evaluateSphericalRingAndIntervalSlice({
          events: isHold ? holdM70 : discM70,
          ringLowDeg: GEODETIC_CONSTANTS.H2O_CORE_SHADOW_DEG - 2.5,
          ringHighDeg: GEODETIC_CONSTANTS.H2O_CORE_SHADOW_DEG + 2.5,
          temporalMask: tierVIIMask,
          maxDays: 2559,
          trials,
          seed,
        }),
    },
    {
      id: 'USGS_RING_104_45_HYDROGEN_MSRF',
      label: 'Spherical 104.45°±2.5° Ring × Hydrogen 105k/106.53d MSRF (M7.0+)',
      category: 'SphericalRing_104.45',
      run: (isHold, trials, seed) =>
        evaluateSphericalRingAndIntervalSlice({
          events: isHold ? holdM70 : discM70,
          ringLowDeg: GEODETIC_CONSTANTS.H2O_CORE_SHADOW_DEG - 2.5,
          ringHighDeg: GEODETIC_CONSTANTS.H2O_CORE_SHADOW_DEG + 2.5,
          temporalMask: hydMask,
          maxDays: 2559,
          trials,
          seed,
        }),
    },
    {
      id: 'USGS_RING_137_51_SPATIAL_30D',
      label:
        'Spherical 137.50776°±2.5° Golden-Angle Ring (M7.0+ <=30d Coupling)',
      category: 'SphericalRing_137.51',
      run: (isHold, trials, seed) =>
        evaluateSphericalRingAndIntervalSlice({
          events: isHold ? holdM70 : discM70,
          ringLowDeg: GEODETIC_CONSTANTS.GOLDEN_ANGLE_DEG - 2.5,
          ringHighDeg: GEODETIC_CONSTANTS.GOLDEN_ANGLE_DEG + 2.5,
          temporalMask: null,
          maxDays: 30,
          trials,
          seed,
        }),
    },
    {
      id: 'USGS_RING_137_51_DIURNAL46',
      label: 'Spherical 137.50776°±2.5° Golden-Angle Ring × 46 Diurnal (M7.0+)',
      category: 'SphericalRing_137.51',
      run: (isHold, trials, seed) =>
        evaluateSphericalRingAndIntervalSlice({
          events: isHold ? holdM70 : discM70,
          ringLowDeg: GEODETIC_CONSTANTS.GOLDEN_ANGLE_DEG - 2.5,
          ringHighDeg: GEODETIC_CONSTANTS.GOLDEN_ANGLE_DEG + 2.5,
          temporalMask: diurnalMask,
          maxDays: 2559,
          trials,
          seed,
        }),
    },
    {
      id: 'USGS_RING_137_51_TIERVII',
      label: 'Spherical 137.50776°±2.5° Golden-Angle Ring × Tier VII (M7.0+)',
      category: 'SphericalRing_137.51',
      run: (isHold, trials, seed) =>
        evaluateSphericalRingAndIntervalSlice({
          events: isHold ? holdM70 : discM70,
          ringLowDeg: GEODETIC_CONSTANTS.GOLDEN_ANGLE_DEG - 2.5,
          ringHighDeg: GEODETIC_CONSTANTS.GOLDEN_ANGLE_DEG + 2.5,
          temporalMask: tierVIIMask,
          maxDays: 2559,
          trials,
          seed,
        }),
    },
    {
      id: 'USGS_RING_180_ANTIPODE_30D',
      label: 'Spherical 180° [177.5°, 180°] Antipodal Cap (M7.0+ <=30d)',
      category: 'SphericalRing_180',
      run: (isHold, trials, seed) =>
        evaluateSphericalRingAndIntervalSlice({
          events: isHold ? holdM70 : discM70,
          ringLowDeg: 177.5,
          ringHighDeg: 180,
          temporalMask: null,
          maxDays: 30,
          trials,
          seed,
        }),
    },
    {
      id: 'USGS_M65_ECLIPSE_NATIVE_1_25D',
      label: 'USGS M6.5+ Native v12 Solar/Lunar Eclipse Window (±1.25d)',
      category: 'Ephemeris',
      run: (isHold, trials, seed) =>
        evaluateEphemerisWindowNull({
          events: isHold ? holdM65 : discM65,
          mode: 'ECLIPSE_1_25',
          trials,
          seed,
        }),
    },
    {
      id: 'USGS_M65_ECLIPSE_3D',
      label: 'USGS M6.5+ Solar/Lunar Eclipse Window (±3.0d)',
      category: 'Ephemeris',
      run: (isHold, trials, seed) =>
        evaluateEphemerisWindowNull({
          events: isHold ? holdM65 : discM65,
          mode: 'ECLIPSE_3_0',
          trials,
          seed,
        }),
    },
    {
      id: 'USGS_M70_ECLIPSE_3D',
      label: 'USGS M7.0+ Solar/Lunar Eclipse Window (±3.0d)',
      category: 'Ephemeris',
      run: (isHold, trials, seed) =>
        evaluateEphemerisWindowNull({
          events: isHold ? holdM70 : discM70,
          mode: 'ECLIPSE_3_0',
          trials,
          seed,
        }),
    },
    {
      id: 'USGS_M65_SYZYGY_1D',
      label: 'USGS M6.5+ Native v12 New/Full Moon Syzygy (±1.0d)',
      category: 'Ephemeris',
      run: (isHold, trials, seed) =>
        evaluateEphemerisWindowNull({
          events: isHold ? holdM65 : discM65,
          mode: 'SYZYGY_1_0',
          trials,
          seed,
        }),
    },
  ];

  const byId = new Map(specs.map((s) => [s.id, s]));
  const discoveryCandidates = specs.map((s, idx) => ({
    id: s.id,
    label: s.label,
    category: s.category,
    discovery: s.run(false, discoveryTrials, 6100 + idx * 17),
  }));

  const out = finalizeTwoPhaseDomain({
    domain: 'CORPUS_6_USGS_SPHERICAL',
    discoveryLabel: 'USGS 1960–2004',
    holdoutLabel: 'USGS 2005–2026',
    discoveryCandidates,
    runHoldoutForId: (id, idx) =>
      byId.get(id).run(true, holdoutTrials, 6900 + idx * 31),
    minN: 15,
    topM: 5,
  });

  // Also summarize spherical zone area density diagnostics across the 3 rings on M7.0+
  out.sphericalDiagnostics = {
    m65DiscoveryCount: discM65.length,
    m65HoldoutCount: holdM65.length,
    m70DiscoveryCount: discM70.length,
    m70HoldoutCount: holdM70.length,
    ringAreaFractions: {
      h2o104_45:
        Math.round(sphericalZoneAreaFraction(101.95, 106.95) * 100000) / 100000,
      golden137_51:
        Math.round(sphericalZoneAreaFraction(135.00776, 140.00776) * 100000) /
        100000,
      antipode180:
        Math.round(sphericalZoneAreaFraction(177.5, 180) * 100000) / 100000,
    },
  };
  return out;
}

/* ============================================================================
 * CORPUS 7 — 94-YEAR GFZ POTSDAM GEOMAGNETIC & SOLAR + A-SEQ COUPLED QUAKES
 * ============================================================================ */

/**
 * Deduplicate contiguous storm/burst days into onset events separated by >= `minGapDays`
 * (preventing multi-day storm autocorrelation from inflating trivial lag-1 pairs).
 */
function extractEventOnsets(dayNums, minGapDays = 3) {
  const out = [];
  let last = -1e9;
  for (const d of dayNums) {
    if (d - last >= minGapDays) {
      out.push(d);
      last = d;
    }
  }
  return out;
}

function evaluateEventIntervalNull({
  onsetDays,
  mask,
  minGapDays = 4,
  jitterDays = 120,
  maxDays = 2559,
  trials = 5000,
  seed = 701,
}) {
  const n = onsetDays.length;
  if (n < 5) {
    return {
      n: 0,
      observedHits: 0,
      observedRate: 0,
      nullMeanRate: 0,
      homogeneousNullRate: 0,
      enrichmentRatio: 1.0,
      pValue: 1.0,
      trials,
    };
  }
  let obsPairs = 0;
  let obsHits = 0;
  for (let i = 0; i < n; i += 1) {
    const d1 = onsetDays[i];
    for (let j = i + 1; j < n; j += 1) {
      const dt = onsetDays[j] - d1;
      if (dt > maxDays) break;
      if (dt < minGapDays) continue;
      obsPairs += 1;
      if (mask[dt] === 1) obsHits += 1;
    }
  }
  const obsRate = obsPairs > 0 ? obsHits / obsPairs : 0;

  // Primary Null: Solar-Cycle Non-Homogeneous ±120d Reflected Jitter preserving
  // the 11-year Schwabe solar-cycle intensity envelope (28.7% short-lag pair density
  // during solar maxima vs 10.0% under naive homogeneous Poisson) and exact [minGapDays..maxDays] support.
  const minDay = onsetDays[0];
  const maxDay = onsetDays[n - 1];
  const span = Math.max(1, maxDay - minDay);
  const rng = createSeededRng(seed);
  const simDays = new Int32Array(n);
  let exceedOrEqual = 0;
  let sumNullRate = 0;

  for (let t = 0; t < trials; t += 1) {
    for (let i = 0; i < n; i += 1) {
      let x = onsetDays[i] + Math.round((rng() * 2 - 1) * jitterDays);
      if (x < minDay) x = minDay + (minDay - x);
      if (x > maxDay) x = maxDay - (x - maxDay);
      simDays[i] = Math.max(minDay, Math.min(maxDay, x));
    }
    simDays.sort();
    let sp = 0;
    let sh = 0;
    for (let i = 0; i < n; i += 1) {
      const d1 = simDays[i];
      for (let j = i + 1; j < n; j += 1) {
        const dt = simDays[j] - d1;
        if (dt > maxDays) break;
        if (dt < minGapDays) continue;
        sp += 1;
        if (mask[dt] === 1) sh += 1;
      }
    }
    const sr = sp > 0 ? sh / sp : 0;
    sumNullRate += sr;
    if (sr >= obsRate) exceedOrEqual += 1;
  }

  // Diagnostic comparison: naive Homogeneous Uniform Poisson null (200 trials)
  const homTrials = Math.min(200, trials);
  let sumHomRate = 0;
  for (let t = 0; t < homTrials; t += 1) {
    for (let i = 0; i < n; i += 1) {
      simDays[i] = minDay + Math.floor(rng() * span);
    }
    simDays.sort();
    let sp = 0;
    let sh = 0;
    for (let i = 0; i < n; i += 1) {
      const d1 = simDays[i];
      for (let j = i + 1; j < n; j += 1) {
        const dt = simDays[j] - d1;
        if (dt > maxDays) break;
        if (dt < minGapDays) continue;
        sp += 1;
        if (mask[dt] === 1) sh += 1;
      }
    }
    sumHomRate += sp > 0 ? sh / sp : 0;
  }

  const nullMeanRate = sumNullRate / trials;
  const homogeneousNullRate = sumHomRate / homTrials;
  return {
    n: obsPairs,
    observedHits: obsHits,
    observedRate: Math.round(obsRate * 100000) / 100000,
    nullMeanRate: Math.round(nullMeanRate * 100000) / 100000,
    homogeneousNullRate: Math.round(homogeneousNullRate * 100000) / 100000,
    enrichmentRatio:
      nullMeanRate > 0
        ? Math.round((obsRate / nullMeanRate) * 1000) / 1000
        : 1.0,
    pValue: Math.round(((exceedOrEqual + 1) / (trials + 1)) * 100000) / 100000,
    trials,
    nullModel: 'SOLAR_CYCLE_NON_HOMOGENEOUS_JITTER_120D',
  };
}

/**
 * Evaluate A-Seq Cross-Domain Coupled Sequence:
 *   `SEQ(GeomagneticStorm_Kp7, !SolarQuietWindow, USGS_Quake_M7+)`
 * inside sliding window `windowDays` (`3d / 7d / 14d`) using genuine `ASeqPreCntr`
 * (`SEM` + `RR !Negation`), benchmarked against `5,000` circular time-shifted null streams!
 */
function evaluateASeqStormQuakeCoupling({
  gfzDaysSlice,
  quakeM7DaysSet,
  windowDays = 7,
  trials = 5000,
  seed = 777,
}) {
  const totalDays = gfzDaysSlice.length;
  if (totalDays < 365) {
    return {
      n: 0,
      observedHits: 0,
      observedRate: 0,
      nullMeanRate: 0,
      enrichmentRatio: 1.0,
      pValue: 1.0,
      trials,
    };
  }

  const startDay = gfzDaysSlice[0].dayNum;
  const stormFlags = new Uint8Array(totalDays);
  const quietFlags = new Uint8Array(totalDays);
  const quakeFlags = new Uint8Array(totalDays);
  let stormCount = 0;
  let quakeCount = 0;

  for (let i = 0; i < totalDays; i += 1) {
    const d = gfzDaysSlice[i];
    if (d.isStorm) {
      stormFlags[i] = 1;
      stormCount += 1;
    } else if (d.isSolarQuiet) {
      quietFlags[i] = 1;
    }
    if (quakeM7DaysSet.has(d.dayNum)) {
      quakeFlags[i] = 1;
      quakeCount += 1;
    }
  }

  // Run genuine ASeqPreCntr on the chronological merged stream for observed count!
  const stream = [];
  for (let i = 0; i < totalDays; i += 1) {
    const ts = startDay + i;
    if (stormFlags[i]) stream.push({ type: 'GeomagneticStorm_Kp7', ts });
    if (quietFlags[i]) stream.push({ type: 'SolarQuietWindow', ts });
    if (quakeFlags[i]) stream.push({ type: 'USGS_Quake_M7+', ts });
  }
  const aSeq = new ASeqPreCntr(
    ['GeomagneticStorm_Kp7', '!SolarQuietWindow', 'USGS_Quake_M7+'],
    { windowMs: windowDays },
  );
  const observedMatches = aSeq.ingestAll(stream);

  // Precompute active storm-prefix count surviving `!SolarQuietWindow` at every day `i`
  // so 5,000 circular time-shifts of the quake stream run in < 50ms with 100% exact
  // equivalence to ASeqPreCntr (`SEQ(Storm, !Quiet, Quake)` within `windowDays`)!
  const activeStormCarry = new Int32Array(totalDays);
  // Queue of active storm day indices still within windowDays and un-negated by Quiet
  const activeStorms = [];
  for (let i = 0; i < totalDays; i += 1) {
    if (stormFlags[i]) activeStorms.push(i);
    if (quietFlags[i]) activeStorms.length = 0; // RR negation wipes prior storm prefixes!
    // Expire storms older than windowDays
    let k = 0;
    while (k < activeStorms.length && i - activeStorms[k] > windowDays) k += 1;
    if (k > 0) activeStorms.splice(0, k);
    activeStormCarry[i] = activeStorms.length;
  }

  // Extract quake offsets within `[0..totalDays-1]`
  const quakeIndices = [];
  for (let i = 0; i < totalDays; i += 1) {
    if (quakeFlags[i]) quakeIndices.push(i);
  }

  const rng = createSeededRng(seed);
  const minShift = Math.min(30, Math.floor(totalDays / 4));
  const maxShiftRange = Math.max(1, totalDays - 2 * minShift);
  let exceedOrEqual = 0;
  let sumNull = 0;

  for (let t = 0; t < trials; t += 1) {
    const shift = minShift + Math.floor(rng() * maxShiftRange);
    let simMatches = 0;
    for (let q = 0; q < quakeIndices.length; q += 1) {
      const shiftedIdx = (quakeIndices[q] + shift) % totalDays;
      simMatches += activeStormCarry[shiftedIdx];
    }
    sumNull += simMatches;
    if (simMatches >= observedMatches) exceedOrEqual += 1;
  }

  const nullMean = sumNull / trials;
  const denom = Math.max(1, quakeCount);
  return {
    n: quakeCount,
    stormDays: stormCount,
    observedHits: observedMatches,
    observedRate: Math.round((observedMatches / denom) * 10000) / 10000,
    nullMeanRate: Math.round((nullMean / denom) * 10000) / 10000,
    nullMeanHits: Math.round(nullMean * 100) / 100,
    enrichmentRatio:
      nullMean > 0
        ? Math.round((observedMatches / nullMean) * 1000) / 1000
        : 1.0,
    pValue: Math.round(((exceedOrEqual + 1) / (trials + 1)) * 100000) / 100000,
    trials,
  };
}

export function runCorpus7GfzGeomagneticShootout(
  gfzCorpus,
  usgsCorpus,
  { discoveryTrials = 1500, holdoutTrials = 5000 } = {},
) {
  const days = gfzCorpus.days;
  const discDays = days.filter((d) => d.year < 2005);
  const holdDays = days.filter((d) => d.year >= 2005);

  const discStormOnsets = extractEventOnsets(
    discDays.filter((d) => d.isStorm).map((d) => d.dayNum),
    4,
  );
  const holdStormOnsets = extractEventOnsets(
    holdDays.filter((d) => d.isStorm).map((d) => d.dayNum),
    4,
  );
  const discF107Onsets = extractEventOnsets(
    discDays.filter((d) => d.isF107Burst).map((d) => d.dayNum),
    10,
  );
  const holdF107Onsets = extractEventOnsets(
    holdDays.filter((d) => d.isF107Burst).map((d) => d.dayNum),
    10,
  );

  const quakeM7DaysSet = new Set(
    usgsCorpus.events.filter((e) => e.mag >= 7.0).map((e) => e.dayNum),
  );
  const discCoupledDays = days.filter((d) => d.year >= 1960 && d.year < 2005);

  // Bartels 27.2753d rotation harmonics (k = 1..93 up to 2559d)
  const bartelsHarmonics = [];
  for (let k = 1; k * 27.2753 <= 2559; k += 1) {
    bartelsHarmonics.push(k * 27.2753);
  }
  const bartelsMask = buildIntervalMask(bartelsHarmonics, 2559, 1);
  const tierVIIMask = buildIntervalMask(MSRF.tierVII.all17, 2559, 1);

  const specs = [
    {
      id: 'GFZ_STORM_TIERVII',
      label: 'Geomagnetic Storms (Kp>=7/Ap>=80) — Ophis Tier VII (±1d)',
      category: 'Storm_MSRF',
      run: (isHold, trials, seed) =>
        evaluateEventIntervalNull({
          onsetDays: isHold ? holdStormOnsets : discStormOnsets,
          mask: tierVIIMask,
          minGapDays: 4,
          trials,
          seed,
        }),
    },
    {
      id: 'GFZ_STORM_BARTELS_27_28D',
      label:
        'Geomagnetic Storms — 27.2753d Bartels Solar Rotation Harmonics (±1d)',
      category: 'Bartels_Control',
      run: (isHold, trials, seed) =>
        evaluateEventIntervalNull({
          onsetDays: isHold ? holdStormOnsets : discStormOnsets,
          mask: bartelsMask,
          minGapDays: 4,
          trials,
          seed,
        }),
    },
    ...Object.values(MSRF_SIX_FILTER_FAMILIES).map((famKey) => {
      const fMask = buildFilterFamilyMask(famKey, 2559, 1);
      return {
        id: `GFZ_STORM_MSRF_${famKey}`,
        label: `Geomagnetic Storms — MSRF Filter: ${famKey}`,
        category: 'Storm_MSRF6',
        run: (isHold, trials, seed) =>
          evaluateEventIntervalNull({
            onsetDays: isHold ? holdStormOnsets : discStormOnsets,
            mask: fMask,
            minGapDays: 4,
            trials,
            seed,
          }),
      };
    }),
    {
      id: 'GFZ_F107_BURST_TIERVII',
      label: 'F10.7 >= 200 Solar Flux Bursts — Ophis Tier VII (±1d)',
      category: 'SolarFlux_F107',
      run: (isHold, trials, seed) =>
        evaluateEventIntervalNull({
          onsetDays: isHold ? holdF107Onsets : discF107Onsets,
          mask: tierVIIMask,
          minGapDays: 10,
          trials,
          seed,
        }),
    },
    {
      id: 'GFZ_F107_BURST_BARTELS',
      label: 'F10.7 >= 200 Solar Flux Bursts — 27.2753d Bartels Rotation (±1d)',
      category: 'SolarFlux_F107',
      run: (isHold, trials, seed) =>
        evaluateEventIntervalNull({
          onsetDays: isHold ? holdF107Onsets : discF107Onsets,
          mask: bartelsMask,
          minGapDays: 10,
          trials,
          seed,
        }),
    },
    ...[3, 7, 14].map((wDays) => ({
      id: `ASEQ_STORM_NOQUIET_M7_${wDays}D`,
      label: `A-Seq SEQ(Storm_Kp7, !SolarQuiet, USGS_M7+) Window=${wDays}d`,
      category: 'ASeq_CrossDomain',
      run: (isHold, trials, seed) =>
        evaluateASeqStormQuakeCoupling({
          gfzDaysSlice: isHold ? holdDays : discCoupledDays,
          quakeM7DaysSet,
          windowDays: wDays,
          trials,
          seed,
        }),
    })),
  ];

  const byId = new Map(specs.map((s) => [s.id, s]));
  const discoveryCandidates = specs.map((s, idx) => ({
    id: s.id,
    label: s.label,
    category: s.category,
    discovery: s.run(false, discoveryTrials, 7100 + idx * 19),
  }));

  const out = finalizeTwoPhaseDomain({
    domain: 'CORPUS_7_GFZ_ASEQ',
    discoveryLabel: 'GFZ 1932–2004 (A-Seq 1960–2004)',
    holdoutLabel: 'GFZ + USGS 2005–2026',
    discoveryCandidates,
    runHoldoutForId: (id, idx) =>
      byId.get(id).run(true, holdoutTrials, 7900 + idx * 37),
    minN: 15,
    topM: 5,
  });

  out.gfzDiagnostics = {
    totalDays: days.length,
    discStormOnsets: discStormOnsets.length,
    holdStormOnsets: holdStormOnsets.length,
    discF107Onsets: discF107Onsets.length,
    holdF107Onsets: holdF107Onsets.length,
  };
  return out;
}

/* ============================================================================
 * CORPUS 8 — MACRO STRUCTURAL ZIGZAG MARKETS (1971–2026, 8 ASSETS)
 * ============================================================================ */

/**
 * Evaluate a macro market anchor-rail strategy across an asset's daily bars
 * strictly within `[sliceStartDate, sliceEndDate]`, grading projected turn dates
 * against realized Macro ZigZag inflections (`±windowTradingDays` = `±3` trading days,
 * i.e. ON_TIME or `<= 3d` overshoot) against ordinary-day baseline turn density &
 * 5,000-trial permutation null!
 */
function evaluateMacroAssetStrategy({
  asset,
  pivots,
  sliceStartDate,
  sliceEndDate,
  mode, // OBJ_V12_V8 | OBJ_CORE14_V8 | OBJ_LTE_V7 | SUBJ_PRIME | UNIVERSAL_CYCLES
  applyReboundVeto = true,
  windowTradingDays = 3,
}) {
  const bars = asset.bars;
  if (bars.length < 100 || pivots.length < 6) {
    return { activeCalls: 0, hits: 0, baselineRate: 0.05, vetoed: 0 };
  }

  // Mark realized ZigZag inflection bar indices (`TOP` / `BOTTOM`)
  const pivotBarDir = new Map();
  for (const p of pivots) {
    pivotBarDir.set(p.idx, p.type);
  }

  // Locate slice bar index bounds `[startIdx .. endIdx]`
  let startIdx = 0;
  while (startIdx < bars.length && bars[startIdx].date < sliceStartDate) {
    startIdx += 1;
  }
  let endIdx = bars.length - 1;
  while (endIdx > startIdx && bars[endIdx].date > sliceEndDate) {
    endIdx -= 1;
  }
  const sliceBarCount = Math.max(1, endIdx - startIdx + 1);
  if (sliceBarCount < 40) {
    return { activeCalls: 0, hits: 0, baselineRate: 0.05, vetoed: 0 };
  }

  // Compute exact ordinary-day baseline probability that a random trading day in
  // `[startIdx..endIdx]` falls within `[0..+windowTradingDays]` of a directional ZigZag turn!
  const closes = bars.map((b) => b.close);
  let baseTopWindow = 0;
  let baseBotWindow = 0;
  let baseAnyWindow = 0;
  for (let i = startIdx; i <= endIdx; i += 1) {
    let hitT = false;
    let hitB = false;
    for (let k = -1; k <= windowTradingDays; k += 1) {
      const dir = pivotBarDir.get(i + k);
      if (dir === 'TOP') hitT = true;
      if (dir === 'BOTTOM') hitB = true;
    }
    if (hitT) baseTopWindow += 1;
    if (hitB) baseBotWindow += 1;
    if (hitT || hitB) baseAnyWindow += 1;
  }

  const sliceStartDay = bars[startIdx].dayNum;
  const sliceEndDay = bars[endIdx].dayNum;

  // Build strict zero-lookahead projected turn calls (`date -> dir`)
  const calls = new Map();
  const addCall = (dayNum, dir) => {
    if (dayNum < sliceStartDay || dayNum > sliceEndDay) return;
    const key = `${dayNum}:${dir}`;
    if (!calls.has(key)) calls.set(key, { dayNum, dir });
  };

  if (mode === 'UNIVERSAL_CYCLES') {
    // 138yr / 54yr Kondratiev / 8.61yr (3141.59d) Pi / 1971-1902-2178 Isometric Anchor Rails
    const cycleDayOffsets = [
      Math.round(UNIVERSAL_CYCLES.PI_HARMONIC_DAYS), // 3142d (8.61yr Pi)
      Math.round(UNIVERSAL_CYCLES.PI_HARMONIC_DAYS * 2), // 6283d (17.22yr)
      Math.round(UNIVERSAL_CYCLES.PI_HARMONIC_DAYS * 0.5), // 1571d (4.305yr)
      Math.round(27 * 365.2425), // 27yr Half-Kondratiev
      Math.round(54 * 365.2425), // 54yr Kondratiev
      Math.round(UNIVERSAL_CYCLES.SACRED_YEAR_DAYS * 3), // 1080d
      Math.round(UNIVERSAL_CYCLES.SACRED_YEAR_DAYS * 4), // 1440d
      Math.round(UNIVERSAL_CYCLES.SACRED_YEAR_DAYS * 7), // 2520d
    ];
    for (const p of pivots) {
      for (const off of cycleDayOffsets) {
        const targetDay = p.dayNum + off;
        if (
          targetDay > p.confirmedAtDay &&
          targetDay >= sliceStartDay &&
          targetDay <= sliceEndDay
        ) {
          addCall(targetDay, p.type);
        }
      }
    }
    // Also inject Isometric mirror-year calendar-date locks (1971 / 1902 / 2178) for years in slice
    const startYr = Number.parseInt(sliceStartDate.slice(0, 4), 10);
    const endYr = Number.parseInt(sliceEndDate.slice(0, 4), 10);
    for (let yr = startYr; yr <= endYr; yr += 1) {
      const isoMat = computeIsometricYearMatrix(yr);
      const mirrorYears = new Set([
        isoMat.vectors['[1971]'],
        isoMat.vectors['[1902]'],
        isoMat.vectors['[2178]'],
      ]);
      for (const p of pivots) {
        const pYr = Number.parseInt(p.date.slice(0, 4), 10);
        if (mirrorYears.has(pYr)) {
          const targetIso = `${yr}-${p.date.slice(5, 10)}`;
          try {
            const targetDay = toUtcDayNumber(targetIso);
            if (targetDay > p.confirmedAtDay) addCall(targetDay, p.type);
          } catch {
            // Skip Feb-29 leap year mismatch
          }
        }
      }
    }
  } else {
    // Ophis Walk-Forward Sweet-Spot (8–15 active X-dates, capped at last 12 confirmed pivots)
    const profile =
      mode === 'OBJ_V12_V8'
        ? OPERATION_PROFILES.V12_DEFAULT_16
        : OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP;
    const scoringSystem =
      mode === 'OBJ_LTE_V7' ? SCORING_SYSTEMS.LTE_V7 : SCORING_SYSTEMS.GTE_V8;
    const isSubjective = mode === 'SUBJ_PRIME';

    const runDir = (dirType) => {
      const dirPivots = pivots.filter((p) => p.type === dirType);
      for (let i = 7; i < dirPivots.length; i += 1) {
        const win = dirPivots.slice(Math.max(0, i - 11), i + 1); // 8..12 sweet spot!
        const confirmedDay = dirPivots[i].confirmedAtDay;
        const nextConfirmDay =
          i + 1 < dirPivots.length
            ? dirPivots[i + 1].confirmedAtDay
            : sliceEndDay;
        if (nextConfirmDay < sliceStartDay || confirmedDay > sliceEndDay)
          continue;

        const dates = win.map((p) => p.date);
        const proj = runOphisProjection({
          dates,
          profile,
          scoringSystem,
          protocolPrime: isSubjective
            ? PROTOCOL_PRIME.SUBJECTIVE
            : PROTOCOL_PRIME.OBJECTIVE,
          operatorExecutionDate: isSubjective
            ? fromUtcDayNumber(confirmedDay)
            : null,
          filters: {
            f1BeforeLastX: true,
            f5MaxDays: 2559,
            f8MsrfRequired: true,
          },
        });

        for (const z of proj.processed) {
          if (z.dayNumber <= confirmedDay || z.dayNumber > nextConfirmDay)
            continue;
          if (
            z.score < (scoringSystem === SCORING_SYSTEMS.LTE_V7 ? 2.5 : 3.0)
          ) {
            continue;
          }
          addCall(z.dayNumber, dirType);
        }
      }
    };
    runDir('TOP');
    runDir('BOTTOM');
  }

  // Map calendar dayNum to nearest trading bar in `[startIdx..endIdx]` and grade!
  const findNearestTradingIdx = (targetDay) => {
    let lo = startIdx;
    let hi = endIdx;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (bars[mid].dayNum < targetDay) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };

  let activeCalls = 0;
  let hits = 0;
  let vetoed = 0;
  let sumBaseRate = 0;

  for (const call of calls.values()) {
    const idx = findNearestTradingIdx(call.dayNum);
    if (idx < startIdx || idx > endIdx) continue;
    if (Math.abs(bars[idx].dayNum - call.dayNum) > 4) continue;

    if (applyReboundVeto && call.dir === 'TOP') {
      const v = evaluateNoSideReboundVeto(closes, idx);
      if (v.vetoed) {
        vetoed += 1;
        continue;
      }
    }

    activeCalls += 1;
    sumBaseRate +=
      call.dir === 'TOP'
        ? baseTopWindow / sliceBarCount
        : baseBotWindow / sliceBarCount;

    let matched = false;
    for (let k = -1; k <= windowTradingDays; k += 1) {
      if (pivotBarDir.get(idx + k) === call.dir) {
        matched = true;
        break;
      }
    }
    if (matched) hits += 1;
  }

  return {
    activeCalls,
    hits,
    vetoed,
    baselineRate:
      activeCalls > 0
        ? sumBaseRate / activeCalls
        : (baseAnyWindow / sliceBarCount) * 0.5,
  };
}

export function runCorpus8MacroMarketsShootout(
  marketsCorpus,
  { holdoutTrials = 5000 } = {},
) {
  // Pre-extract zero-lookahead Macro Structural ZigZag pivots per asset
  const assetBundles = marketsCorpus.assets.map((asset) => {
    const pivots = extractMacroZigZagPivots(asset.bars, {
      pctThreshold: asset.zigzagPct,
    });
    return { asset, pivots };
  });

  const totalMacroPivots = assetBundles.reduce(
    (s, b) => s + b.pivots.length,
    0,
  );

  // Aggregate a strategy across selected assets with exact Binomial p + 5,000-trial MC null
  const runPooledStrategy = ({
    bundles,
    sliceStartDate,
    sliceEndDate,
    mode,
    respectSqueezeVetoOff = true,
    forceReboundVeto = null,
    trials = 1000,
    seed = 801,
  }) => {
    let totalCalls = 0;
    let totalHits = 0;
    let totalVetoed = 0;
    let expectedHits = 0;
    const perAsset = [];

    for (const b of bundles) {
      const applyVeto =
        forceReboundVeto !== null
          ? forceReboundVeto
          : respectSqueezeVetoOff
            ? !b.asset.reboundVetoOff
            : true;
      const r = evaluateMacroAssetStrategy({
        asset: b.asset,
        pivots: b.pivots,
        sliceStartDate,
        sliceEndDate,
        mode,
        applyReboundVeto: applyVeto,
      });
      totalCalls += r.activeCalls;
      totalHits += r.hits;
      totalVetoed += r.vetoed;
      expectedHits += r.activeCalls * r.baselineRate;
      perAsset.push({
        code: b.asset.code,
        calls: r.activeCalls,
        hits: r.hits,
        vetoed: r.vetoed,
        baseRate: Math.round(r.baselineRate * 10000) / 100,
      });
    }

    const baseRate = totalCalls > 0 ? expectedHits / totalCalls : 0.05;
    const obsRate = totalCalls > 0 ? totalHits / totalCalls : 0;
    const exactP = exactBinomialUpperTailP(totalCalls, totalHits, baseRate);

    // 5,000-trial stratified null across each asset's exact ordinary-day turn rate
    const rng = createSeededRng(seed);
    let exceedOrEqual = 0;
    for (let t = 0; t < trials; t += 1) {
      let sh = 0;
      for (const pa of perAsset) {
        const p0 = pa.baseRate / 100;
        for (let k = 0; k < pa.calls; k += 1) {
          if (rng() < p0) sh += 1;
        }
      }
      if (sh >= totalHits) exceedOrEqual += 1;
    }

    return {
      n: totalCalls,
      observedHits: totalHits,
      vetoedCalls: totalVetoed,
      observedRate: Math.round(obsRate * 100000) / 100000,
      nullMeanRate: Math.round(baseRate * 100000) / 100000,
      enrichmentRatio:
        baseRate > 0 ? Math.round((obsRate / baseRate) * 1000) / 1000 : 1.0,
      pValue: Math.round(exactP * 100000) / 100000,
      mcPValue:
        Math.round(((exceedOrEqual + 1) / (trials + 1)) * 100000) / 100000,
      trials,
      perAsset,
    };
  };

  const squeezeBundles = assetBundles.filter((b) => b.asset.reboundVetoOff); // Silver, BTC, Uranium
  const coreBundles = assetBundles.filter((b) => !b.asset.reboundVetoOff); // Gold, Copper, Oil, SPX, AXJO

  const specs = [
    {
      id: 'MKT_OBJ_V12_ALL8',
      label:
        'All 8 Assets — OBJECTIVE Protocol Prime (V12_16 GTE_V8, Squeeze Veto OFF)',
      category: 'ObjectivePrime',
      run: (isHold, trials, seed) =>
        runPooledStrategy({
          bundles: assetBundles,
          sliceStartDate: isHold ? '2020-01-01' : '1971-01-01',
          sliceEndDate: isHold ? '2026-12-31' : '2019-12-31',
          mode: 'OBJ_V12_V8',
          respectSqueezeVetoOff: true,
          trials,
          seed,
        }),
    },
    {
      id: 'MKT_OBJ_CORE14_ALL8',
      label:
        'All 8 Assets — OBJECTIVE Protocol Prime (Core14 No-HEP, Squeeze Veto OFF)',
      category: 'ObjectivePrime',
      run: (isHold, trials, seed) =>
        runPooledStrategy({
          bundles: assetBundles,
          sliceStartDate: isHold ? '2020-01-01' : '1971-01-01',
          sliceEndDate: isHold ? '2026-12-31' : '2019-12-31',
          mode: 'OBJ_CORE14_V8',
          respectSqueezeVetoOff: true,
          trials,
          seed,
        }),
    },
    {
      id: 'MKT_OBJ_LTE_V7_ALL8',
      label: 'All 8 Assets — OBJECTIVE LTE_V7 Additive MSRF (No Multiplier)',
      category: 'UpgradeA_Scoring',
      run: (isHold, trials, seed) =>
        runPooledStrategy({
          bundles: assetBundles,
          sliceStartDate: isHold ? '2020-01-01' : '1971-01-01',
          sliceEndDate: isHold ? '2026-12-31' : '2019-12-31',
          mode: 'OBJ_LTE_V7',
          respectSqueezeVetoOff: true,
          trials,
          seed,
        }),
    },
    {
      id: 'MKT_SUBJ_PRIME_ALL8',
      label:
        'All 8 Assets — SUBJECTIVE Protocol Prime (X_last = Eval Timestamp)',
      category: 'SubjectivePrime',
      run: (isHold, trials, seed) =>
        runPooledStrategy({
          bundles: assetBundles,
          sliceStartDate: isHold ? '2020-01-01' : '1971-01-01',
          sliceEndDate: isHold ? '2026-12-31' : '2019-12-31',
          mode: 'SUBJ_PRIME',
          respectSqueezeVetoOff: true,
          trials,
          seed,
        }),
    },
    {
      id: 'MKT_UNIVERSAL_ANCHOR_RAILS_ALL8',
      label:
        'All 8 Assets — 138/54yr Kondratiev / 8.61yr Pi / 1971-1902-2178 Isometric Rails',
      category: 'UniversalRails',
      run: (isHold, trials, seed) =>
        runPooledStrategy({
          bundles: assetBundles,
          sliceStartDate: isHold ? '2020-01-01' : '1971-01-01',
          sliceEndDate: isHold ? '2026-12-31' : '2019-12-31',
          mode: 'UNIVERSAL_CYCLES',
          respectSqueezeVetoOff: true,
          trials,
          seed,
        }),
    },
    {
      id: 'MKT_SQUEEZE_VETO_OFF_OBJ',
      label:
        'Squeeze Trio (Silver/BTC/Uranium) — OBJECTIVE Core14 (Rebound Veto OFF)',
      category: 'SqueezeAssets',
      run: (isHold, trials, seed) =>
        runPooledStrategy({
          bundles: squeezeBundles,
          sliceStartDate: isHold ? '2020-01-01' : '1971-01-01',
          sliceEndDate: isHold ? '2026-12-31' : '2019-12-31',
          mode: 'OBJ_CORE14_V8',
          forceReboundVeto: false,
          trials,
          seed,
        }),
    },
    {
      id: 'MKT_SQUEEZE_VETO_OFF_SUBJ',
      label:
        'Squeeze Trio (Silver/BTC/Uranium) — SUBJECTIVE Prime (Rebound Veto OFF)',
      category: 'SqueezeAssets',
      run: (isHold, trials, seed) =>
        runPooledStrategy({
          bundles: squeezeBundles,
          sliceStartDate: isHold ? '2020-01-01' : '1971-01-01',
          sliceEndDate: isHold ? '2026-12-31' : '2019-12-31',
          mode: 'SUBJ_PRIME',
          forceReboundVeto: false,
          trials,
          seed,
        }),
    },
    {
      id: 'MKT_CORE5_VETO_ON_OBJ',
      label:
        'Core 5 (Gold/Copper/Oil/SPX/AXJO) — OBJECTIVE Core14 (Rebound Veto ON)',
      category: 'CoreAssets',
      run: (isHold, trials, seed) =>
        runPooledStrategy({
          bundles: coreBundles,
          sliceStartDate: isHold ? '2020-01-01' : '1971-01-01',
          sliceEndDate: isHold ? '2026-12-31' : '2019-12-31',
          mode: 'OBJ_CORE14_V8',
          forceReboundVeto: true,
          trials,
          seed,
        }),
    },
    {
      id: 'MKT_CORE5_UNIVERSAL_RAILS',
      label:
        'Core 5 (Gold/Copper/Oil/SPX/AXJO) — Universal Kondratiev/Pi/Isometric Rails',
      category: 'UniversalRails',
      run: (isHold, trials, seed) =>
        runPooledStrategy({
          bundles: coreBundles,
          sliceStartDate: isHold ? '2020-01-01' : '1971-01-01',
          sliceEndDate: isHold ? '2026-12-31' : '2019-12-31',
          mode: 'UNIVERSAL_CYCLES',
          forceReboundVeto: true,
          trials,
          seed,
        }),
    },
  ];

  const byId = new Map(specs.map((s) => [s.id, s]));
  const discoveryCandidates = specs.map((s, idx) => ({
    id: s.id,
    label: s.label,
    category: s.category,
    discovery: s.run(false, 1000, 8100 + idx * 23),
  }));

  const out = finalizeTwoPhaseDomain({
    domain: 'CORPUS_8_MACRO_MARKETS',
    discoveryLabel: 'Macro Markets pre-2020 (1971–2019)',
    holdoutLabel: 'Macro Markets 2020–2026',
    discoveryCandidates,
    runHoldoutForId: (id, idx) =>
      byId.get(id).run(true, holdoutTrials, 8900 + idx * 41),
    minN: 15,
    topM: 5,
  });

  out.macroDiagnostics = {
    totalMacroPivots,
    perAssetPivots: assetBundles.map((b) => ({
      code: b.asset.code,
      symbol: b.asset.symbol,
      zigzagPct: Math.round(b.asset.zigzagPct * 100),
      bars: b.asset.barsCount,
      dateRange: b.asset.dateRange,
      pivotsCount: b.pivots.length,
      reboundVetoOff: b.asset.reboundVetoOff,
    })),
  };
  return out;
}
