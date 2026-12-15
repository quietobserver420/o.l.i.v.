/**
 * Stage 2.2 — Physics, Seismic ETAS/b(t) & Macro Regime/DCA Two-Phase Labs:
 *   - Track 1: Space Weather (8-Planet Nelson Aspects + Landscheidt SSB Torque/Jerk
 *              + Russell-McPherron Equinox Control + Stage 2.1 Hydrogen MSRF Stack)
 *              Discovery 1932–2004 -> Freeze Top m=5 -> Locked Holdout 2005–2026
 *              vs 5,000 Season- & Solar-Cycle-Preserving ±27d Bartels Reflected Jitter Nulls.
 *   - Track 2: Geophysical Crustal Stress (USGS M>=5.0 1973–2026 ~88k events ->
 *              R=500km Aki-Utsu b(t) Drop + Ogata ETAS + ±3.0d Eclipse/Syzygy + !Kp>=5 LAIC)
 *              Discovery 1973–2004 -> Freeze Top m=5 -> Locked Holdout 2005–2026
 *              vs 5,000 Epicenter-Stratified Space-Time Permutation Nulls.
 *   - Track 4: Macro Non-Stationary Regime Gating (Hurst H(t) 126d/252d with mandatory
 *              0.45<=H<=0.55 Random-Walk Veto, Lomb-Scargle, Discrete Hilbert φ(t),
 *              RQA DET, Gann Square-of-Nine, Benner/Dewey) + Budget-Neutral Weekly
 *              Bullion & Resource Tranche DCA Simulator (0.5x–2.0x)
 *              Discovery 1971–2019 -> Freeze Top m=5 -> Locked Holdout 2020–2026
 *              vs 5,000 Block-Bootstrap Nulls.
 *
 * Strictly isolated inside `server/oliv/backtest/`.
 */
import path from 'node:path';

import {
  MILLIS_PER_DAY,
  OPERATION_PROFILES,
  PROTOCOL_PRIME,
  SCORING_SYSTEMS,
  evaluateV12LunarAndEclipseWindow,
  runOphisProjection,
} from '../ophis/ophisEngine.mjs';
import {
  MSRF_SIX_FILTER_FAMILIES,
  loadMsrf631Hierarchy,
} from '../ophis/msrf631Hierarchy.mjs';
import { extractMacroZigZagPivots } from '../ophis/isometricChronosGrid.mjs';
import {
  buildDailyHeliocentricSeries,
  computeSliceQuantile,
  evaluateBartelsJitterNull,
  residualizeRussellMcPherron,
} from '../ophis/heliocentricTorqueEngine.mjs';
import {
  SeismicSpatialGridIndex,
  evaluateSpaceTimePermutationNull,
  haversineDistanceKm,
} from '../ophis/hawkesPointProcess.mjs';
import {
  HURST_REGIMES,
  computeBennerDeweyComposite,
  computeCombinedHurst,
  computeDiscreteHilbertPhase,
  computeGannSquareOfNine,
  computeLombScargle,
  computeRqaDeterminism,
  simulateWeeklyTrancheDca,
} from '../ophis/regimePhaseGating.mjs';
import {
  benjaminiHochbergFDR,
  createSeededRng,
  exactBinomialUpperTailP,
} from './stats.mjs';
import { STAGE22_CACHE_DIR } from './stage22Corpora.mjs';

const MSRF = loadMsrf631Hierarchy();

/**
 * Shared Two-Phase Discovery -> Freeze Top `m = 5` -> Locked Out-of-Sample Holdout
 * finalizer with exact BH-FDR (`m = 5`) and `VERIFIED_CORE` promotion criteria.
 */
export function finalizeStage22Track({
  trackId,
  domain,
  discoveryLabel,
  holdoutLabel,
  discoveryCandidates,
  runHoldoutForId,
  minN = 15,
  topM = 5,
  beatsNullFn = (m) => (m.enrichmentRatio ?? 1.0) > 1.0,
}) {
  const discQs = benjaminiHochbergFDR(
    discoveryCandidates.map((c) => c.discovery.pValue),
  );
  discoveryCandidates.forEach((c, i) => {
    c.discovery.fdrQ = discQs[i];
  });

  const ranked = [...discoveryCandidates].sort((a, b) => {
    const aOk =
      (a.discovery.n ?? 0) >= minN && beatsNullFn(a.discovery) ? 1 : 0;
    const bOk =
      (b.discovery.n ?? 0) >= minN && beatsNullFn(b.discovery) ? 1 : 0;
    if (bOk !== aOk) return bOk - aOk;
    if (a.discovery.pValue !== b.discovery.pValue) {
      return a.discovery.pValue - b.discovery.pValue;
    }
    return (
      (b.discovery.enrichmentRatio ?? 1) - (a.discovery.enrichmentRatio ?? 1)
    );
  });

  const frozenTop = ranked.slice(0, topM);
  const holdoutRows = frozenTop.map((item, idx) => ({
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
    const positive = beatsNullFn(h);
    if ((h.n ?? 0) >= minN && positive && h.fdrQ < 0.05) {
      holdoutRows[i].verdict = 'VERIFIED_CORE';
    } else if ((h.n ?? 0) >= minN && positive && h.pValue < 0.05) {
      holdoutRows[i].verdict = 'EXPERIMENTAL_OPT_IN';
    } else {
      holdoutRows[i].verdict = 'QUARANTINED_NOISE';
    }
  }

  return {
    trackId,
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
 * TRACK 1 — SPACE WEATHER: 8-PLANET NELSON + LANDSCHEIDT SSB TORQUE + RM + H2O
 * ============================================================================ */

function extractEventOnsets(dayNums, minGapDays = 4) {
  const out = [];
  let last = -Infinity;
  for (let i = 0; i < dayNums.length; i += 1) {
    const d = dayNums[i];
    if (d - last >= minGapDays) {
      out.push(d);
      last = d;
    }
  }
  return out;
}

function buildHydrogenMsrfIntervalMask(maxDays = 2559, tolDays = 1) {
  const mask = new Uint8Array(maxDays + 2);
  const nums = MSRF.entries
    .filter(
      (e) =>
        e.filterFamilies &&
        e.filterFamilies.includes(
          MSRF_SIX_FILTER_FAMILIES.HYDROGEN_SPACING_ANGLE,
        ) &&
        e.value <= maxDays,
    )
    .map((e) => Math.round(e.value));
  for (const c of nums) {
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

/**
 * Track 1: Space Weather (`1932–2004` Discovery -> Freeze Top `m = 5` ->
 * `2005–2026` Locked Holdout, `5,000` `±27d` Bartels Reflected Jitter Nulls).
 */
export function runTrack1SpaceWeather(
  gfzCorpus,
  { discoveryTrials = 1500, holdoutTrials = 5000 } = {},
) {
  const days = gfzCorpus.days;
  const startDayNum = days[0].dayNum;
  const endDayNum = days[days.length - 1].dayNum;
  const totalDays = endDayNum - startDayNum + 1;

  const cachePath = path.join(
    STAGE22_CACHE_DIR,
    `heliocentric_${startDayNum}_${endDayNum}.bin`,
  );
  const helio = buildDailyHeliocentricSeries(startDayNum, endDayNum, {
    cachePath,
  });
  const s = helio.series;

  // Locate Discovery (`year < 2005`) vs Locked Holdout (`year >= 2005`) bounds
  let holdStartIdx = totalDays;
  for (let i = 0; i < days.length; i += 1) {
    if (days[i].year >= 2005) {
      holdStartIdx = days[i].dayNum - startDayNum;
      break;
    }
  }
  const discMinIdx = 0;
  const discMaxIdx = Math.max(0, holdStartIdx - 1);
  const holdMinIdx = holdStartIdx;
  const holdMaxIdx = totalDays - 1;

  // Extract storm onsets (Kp >= 7.0 or Ap >= 80, minGap = 4d) strictly within each slice
  const allStormDays = extractEventOnsets(
    days.filter((d) => d.isStorm).map((d) => d.dayNum),
    4,
  );
  const discOnsetIndices = [];
  const holdOnsetIndices = [];
  for (const d of allStormDays) {
    const idx = d - startDayNum;
    if (idx < 0 || idx >= totalDays) continue;
    if (idx <= discMaxIdx) discOnsetIndices.push(idx);
    else holdOnsetIndices.push(idx);
  }

  // Build strictly causal Stage 2.1 `HYDROGEN_SPACING_ANGLE` prior-storm density series!
  // On day `idx`, computes fraction of prior storm onsets in `[4..2559]d` matching Hydrogen MSRF ±1d.
  const hydIntervalMask = buildHydrogenMsrfIntervalMask(2559, 1);
  const hydPriorDensity = new Float64Array(totalDays);
  const hydPriorHitMask = new Uint8Array(totalDays);
  let ptrEnd = 0;
  let ptrStart = 0;
  for (let idx = 0; idx < totalDays; idx += 1) {
    const curDay = startDayNum + idx;
    while (ptrEnd < allStormDays.length && allStormDays[ptrEnd] <= curDay - 4) {
      ptrEnd += 1;
    }
    while (ptrStart < ptrEnd && curDay - allStormDays[ptrStart] > 2559) {
      ptrStart += 1;
    }
    const priorCount = ptrEnd - ptrStart;
    if (priorCount > 0) {
      let hits = 0;
      for (let k = ptrStart; k < ptrEnd; k += 1) {
        const dt = curDay - allStormDays[k];
        if (hydIntervalMask[dt] === 1) hits += 1;
      }
      hydPriorDensity[idx] = hits / priorCount;
      if (hits > 0) hydPriorHitMask[idx] = 1;
    }
  }

  // Russell-McPherron equinox residualization fit STRICTLY on Discovery (1932–2004)
  const nelsonHardTidalRmResid = residualizeRussellMcPherron(
    s.nelsonHardTidal,
    s,
    discMinIdx,
    discMaxIdx,
  ).residuals;
  const nelsonTripleTidalRmResid = residualizeRussellMcPherron(
    s.nelsonTripleTidal,
    s,
    discMinIdx,
    discMaxIdx,
  ).residuals;
  const tauMag8RmResid = residualizeRussellMcPherron(
    s.tauMag8,
    s,
    discMinIdx,
    discMaxIdx,
  ).residuals;
  const jerkMag8RmResid = residualizeRussellMcPherron(
    s.jerkMag8,
    s,
    discMinIdx,
    discMaxIdx,
  ).residuals;

  // Helper: freeze binary threshold STRICTLY on Discovery quantile (zero Holdout lookahead!)
  const makeThresholdArm = ({
    id,
    label,
    category,
    series,
    quantile = 0.8,
    extraMask = null,
    invert = false,
  }) => {
    const workSeries = invert ? Float64Array.from(series, (v) => -v) : series;
    const thr = computeSliceQuantile(
      workSeries,
      discMinIdx,
      discMaxIdx,
      quantile,
    );
    return {
      id,
      label,
      category,
      run: (isHold, trials, seed) =>
        evaluateBartelsJitterNull({
          onsetIndices: isHold ? holdOnsetIndices : discOnsetIndices,
          series: workSeries,
          sliceMinIdx: isHold ? holdMinIdx : discMinIdx,
          sliceMaxIdx: isHold ? holdMaxIdx : discMaxIdx,
          mode: 'THRESHOLD',
          threshold: thr,
          extraMask,
          jitterDays: 27,
          trials,
          seed,
        }),
    };
  };

  // Precompute frozen Discovery top-30% Hydrogen prior-storm density mask for stacking
  const hydDensityThr70 = computeSliceQuantile(
    hydPriorDensity,
    discMinIdx,
    discMaxIdx,
    0.7,
  );
  const hydActiveMask70 = new Uint8Array(totalDays);
  for (let i = 0; i < totalDays; i += 1) {
    if (hydPriorDensity[i] >= hydDensityThr70 && hydPriorHitMask[i] === 1) {
      hydActiveMask70[i] = 1;
    }
  }

  const specs = [
    // Nelson 8-Planet Aspects
    makeThresholdArm({
      id: 'SW_NELSON_HARD_TIDAL_Q80',
      label:
        'Nelson 8-Planet Hard Aspects (0/90/180°, Tidal-Weighted, Top 20%)',
      category: 'Nelson_Aspects',
      series: s.nelsonHardTidal,
      quantile: 0.8,
    }),
    makeThresholdArm({
      id: 'SW_NELSON_NET_TIDAL_Q80',
      label: 'Nelson Net Disturbance (Hard - Soft, Tidal-Weighted, Top 20%)',
      category: 'Nelson_Aspects',
      series: s.nelsonNetTidal,
      quantile: 0.8,
    }),
    makeThresholdArm({
      id: 'SW_NELSON_TRIPLE_ALL_Q80',
      label: 'Nelson 3-Planet Simultaneous Multiple-Harmonic Trigger (Top 20%)',
      category: 'Nelson_3Planet',
      series: s.nelsonTripleTidal,
      quantile: 0.8,
    }),
    makeThresholdArm({
      id: 'SW_NELSON_TRIPLE_HARD_Q80',
      label:
        'Nelson 3-Planet Simultaneous Hard-Aspect Trigger (0/90/180°, Top 20%)',
      category: 'Nelson_3Planet',
      series: s.nelsonTripleHard,
      quantile: 0.8,
    }),
    makeThresholdArm({
      id: 'SW_HELIO_HYDROGEN_105_TIDAL_Q80',
      label:
        'Heliocentric 104.45°–105.0° Hydrogen Angle (Tidal-Weighted, Top 20%)',
      category: 'Helio_Harmonics',
      series: s.hydrogenAngleTidal,
      quantile: 0.8,
    }),
    makeThresholdArm({
      id: 'SW_HELIO_GOLDEN_1375_TIDAL_Q80',
      label: 'Heliocentric 137.50776° Golden Angle (Tidal-Weighted, Top 20%)',
      category: 'Helio_Harmonics',
      series: s.goldenAngleTidal,
      quantile: 0.8,
    }),

    // Theodor Landscheidt Solar System Barycenter (SSB) Torque & Jerk
    makeThresholdArm({
      id: 'SW_SSB_TORQUE_MAG8_Q80',
      label: 'Landscheidt SSB Torque Magnitude ||τ_sun|| (8-Planet, Top 20%)',
      category: 'Landscheidt_SSB',
      series: s.tauMag8,
      quantile: 0.8,
    }),
    makeThresholdArm({
      id: 'SW_SSB_TORQUE_OUTER4_Q80',
      label: 'Landscheidt SSB Torque Magnitude ||τ_sun|| (4-Giant, Top 20%)',
      category: 'Landscheidt_SSB',
      series: s.tauMagOuter4,
      quantile: 0.8,
    }),
    makeThresholdArm({
      id: 'SW_SSB_ABS_DLDT_Q80',
      label: 'Landscheidt Tangential Torque Impulse |d||L_sun||/dt| (Top 20%)',
      category: 'Landscheidt_SSB',
      series: s.absDLdt8,
      quantile: 0.8,
    }),
    makeThresholdArm({
      id: 'SW_SSB_RETROGRADE_DLDT_Q80',
      label:
        'Landscheidt Negative/Decelerating SSB Torque d||L_sun||/dt (Bottom 20%)',
      category: 'Landscheidt_SSB',
      series: s.dLdtSigned8,
      quantile: 0.8,
      invert: true,
    }),
    makeThresholdArm({
      id: 'SW_SSB_JERK_MAG8_Q80',
      label: 'Landscheidt SSB Barycentric Jerk ||dτ_sun/dt|| (Top 20%)',
      category: 'Landscheidt_SSB',
      series: s.jerkMag8,
      quantile: 0.8,
    }),
    makeThresholdArm({
      id: 'SW_SSB_RADIAL_EXCURSION_Q80',
      label: 'Landscheidt SSB Radial Excursion ||r_sun|| (Top 20%)',
      category: 'Landscheidt_SSB',
      series: s.rSunAU,
      quantile: 0.8,
    }),

    // Russell-McPherron Equinox-Residualized Controls
    makeThresholdArm({
      id: 'SW_RM_RESID_NELSON_HARD_Q80',
      label: 'RM-Equinox-Residualized Nelson Hard Tidal (Top 20%)',
      category: 'RM_Controlled',
      series: nelsonHardTidalRmResid,
      quantile: 0.8,
    }),
    makeThresholdArm({
      id: 'SW_RM_RESID_SSB_TORQUE_Q80',
      label: 'RM-Equinox-Residualized Landscheidt ||τ_sun|| (Top 20%)',
      category: 'RM_Controlled',
      series: tauMag8RmResid,
      quantile: 0.8,
    }),
    makeThresholdArm({
      id: 'SW_RM_RESID_SSB_JERK_Q80',
      label: 'RM-Equinox-Residualized Landscheidt SSB Jerk (Top 20%)',
      category: 'RM_Controlled',
      series: jerkMag8RmResid,
      quantile: 0.8,
    }),

    // Stacked with Stage 2.1 `1.508x` HYDROGEN_SPACING_ANGLE Causal Prior-Storm Survivor
    makeThresholdArm({
      id: 'SW_STAGE21_HYDROGEN_MSRF_ONLY',
      label:
        'Stage 2.1 Causal HYDROGEN_SPACING_ANGLE Prior-Storm Density (Top 30%)',
      category: 'Stage21_HydrogenStack',
      series: hydPriorDensity,
      quantile: 0.7,
      extraMask: hydPriorHitMask,
    }),
    makeThresholdArm({
      id: 'SW_STACK_HYD_MSRF_NELSON_HARD',
      label:
        'Stacked: Stage 2.1 Hydrogen MSRF + RM-Controlled Nelson Hard (Top 40%)',
      category: 'Stage21_HydrogenStack',
      series: nelsonHardTidalRmResid,
      quantile: 0.6,
      extraMask: hydActiveMask70,
    }),
    makeThresholdArm({
      id: 'SW_STACK_HYD_MSRF_NELSON_TRIPLE',
      label:
        'Stacked: Stage 2.1 Hydrogen MSRF + RM-Controlled Nelson 3-Planet (Top 40%)',
      category: 'Stage21_HydrogenStack',
      series: nelsonTripleTidalRmResid,
      quantile: 0.6,
      extraMask: hydActiveMask70,
    }),
    makeThresholdArm({
      id: 'SW_STACK_HYD_MSRF_SSB_TORQUE',
      label:
        'Stacked: Stage 2.1 Hydrogen MSRF + RM-Controlled SSB Torque ||τ|| (Top 40%)',
      category: 'Stage21_HydrogenStack',
      series: tauMag8RmResid,
      quantile: 0.6,
      extraMask: hydActiveMask70,
    }),
    makeThresholdArm({
      id: 'SW_STACK_HYD_MSRF_HELIO_105',
      label:
        'Stacked: Stage 2.1 Hydrogen MSRF + Heliocentric 104.45°–105° Angle (Top 40%)',
      category: 'Stage21_HydrogenStack',
      series: s.hydrogenAngleTidal,
      quantile: 0.6,
      extraMask: hydActiveMask70,
    }),
  ];

  // Diagnostic: check Russell-McPherron equinox baseline effect itself under ±27d jitter
  const rmControlDiag = evaluateBartelsJitterNull({
    onsetIndices: holdOnsetIndices,
    series: s.rmFactor,
    sliceMinIdx: holdMinIdx,
    sliceMaxIdx: holdMaxIdx,
    mode: 'THRESHOLD',
    threshold: 0.75,
    jitterDays: 27,
    trials: holdoutTrials,
    seed: 2299,
  });

  const byId = new Map(specs.map((sp) => [sp.id, sp]));
  const discoveryCandidates = specs.map((sp, idx) => ({
    id: sp.id,
    label: sp.label,
    category: sp.category,
    discovery: sp.run(false, discoveryTrials, 22100 + idx * 17),
  }));

  const out = finalizeStage22Track({
    trackId: 'TRACK_1_SPACE_WEATHER',
    domain: 'SPACE_WEATHER_HELIOCENTRIC_SSB',
    discoveryLabel: 'GFZ 1932–2004',
    holdoutLabel: 'GFZ 2005–2026',
    discoveryCandidates,
    runHoldoutForId: (id, idx) =>
      byId.get(id).run(true, holdoutTrials, 22900 + idx * 31),
    minN: 15,
    topM: 5,
  });

  out.diagnostics = {
    helioSource: helio.source,
    totalDays,
    discStormOnsets: discOnsetIndices.length,
    holdStormOnsets: holdOnsetIndices.length,
    rmEquinoxHoldoutDiagnostic: rmControlDiag,
  };
  return out;
}

/* ============================================================================
 * TRACK 2 — GEOPHYSICAL CRUSTAL STRESS: AKI-UTSU b(t) + OGATA ETAS + LAIC
 * ============================================================================ */

/**
 * Track 2: USGS `M >= 5.0` (`1973–2026`, `~88k` events) -> `M >= 7.0` Mainshocks:
 * Aki-Utsu `b(t)` Stress-Lock Drops (`R = 500 km`, `n >= 40` `< t`) +
 * Ogata Spatio-Temporal ETAS Intensity + `±3.0d` Eclipse/Syzygy Tidal Window +
 * optional `!Kp >= 5` Quiet-Magnetosphere Gate (`1973–2004` Discovery -> Freeze `m = 5`
 * -> `2005–2026` Locked Holdout, `5,000` Epicenter-Stratified Space-Time Permutations).
 */
export function runTrack2SeismicEtasLaic(
  usgsM50Corpus,
  gfzCorpus,
  {
    discoveryTrials = 1500,
    holdoutTrials = 5000,
    nullSamplesPerEpicenter = 36,
  } = {},
) {
  const events = usgsM50Corpus.events;
  const grid = new SeismicSpatialGridIndex(events, { cellDeg: 5 });

  // Build daily GFZ maxKp lookup (`dayNum -> maxKp`) for `!Kp>=5` quiet-magnetosphere gate
  const kpByDay = new Map();
  for (const d of gfzCorpus.days) {
    if (d.maxKp !== null) kpByDay.set(d.dayNum, d.maxKp);
  }
  const isQuietMag = (dayNum) => {
    const kp0 = kpByDay.get(dayNum);
    const kp1 = kpByDay.get(dayNum - 1);
    const maxRecent = Math.max(kp0 ?? 0, kp1 ?? 0);
    return maxRecent < 5.0;
  };

  // Memoize genuine v12 ±3.0d Eclipse/Syzygy Tidal Window by UTC dayNum
  const tidalCache = new Map();
  const isInTidalWindow3d = (dayNum) => {
    if (tidalCache.has(dayNum)) return tidalCache.get(dayNum);
    const utcMs = dayNum * MILLIS_PER_DAY + 12 * 3600 * 1000;
    const w = evaluateV12LunarAndEclipseWindow(utcMs, {
      lunarToleranceDays: 3.0,
      eclipseToleranceDays: 3.0,
    });
    const flag = Boolean(w.inEclipseWindow || w.inSyzygyWindow);
    tidalCache.set(dayNum, flag);
    return flag;
  };

  const m7Events = events.filter((e) => e.mag >= 7.0);
  // Warm-up: require at least 1975+ (2yr warm-up on M>=5.0 catalog so R=500km n>=40 is populated!)
  // Wait: include 1973–2004 in Discovery (events with n>=40 strictly < t naturally qualify as catalog builds)
  const discM7 = m7Events.filter((e) => e.year >= 1973 && e.year <= 2004);
  const holdM7 = m7Events.filter((e) => e.year >= 2005);

  const buildSliceStates = (sliceEvents, seed) => {
    const rng = createSeededRng(seed);
    const n = sliceEvents.length;
    const allTimes = sliceEvents.map((e) => e.timeDays);
    const obsRecords = [];
    const nullRecords = [];

    for (let i = 0; i < n; i += 1) {
      const ev = sliceEvents[i];
      const st = grid.queryCausalState({
        lat: ev.lat,
        lon: ev.lon,
        timeDays: ev.timeDays,
        radiusKm: 500,
        minEvents: 40,
      });
      if (!st.sufficient) continue;

      const obs = {
        ...st,
        tidal3d: isInTidalWindow3d(ev.dayNum),
        quietMag: isQuietMag(ev.dayNum),
      };

      // Generate `nullSamplesPerEpicenter` space-time permutation states at the EXACT same epicenter
      const nullRow = [];
      let attempts = 0;
      while (
        nullRow.length < nullSamplesPerEpicenter &&
        attempts < nullSamplesPerEpicenter * 4
      ) {
        attempts += 1;
        const j = Math.floor(rng() * n);
        const simTime = allTimes[j];
        if (Math.abs(simTime - ev.timeDays) < 1.0) continue;
        const nSt = grid.queryCausalState({
          lat: ev.lat,
          lon: ev.lon,
          timeDays: simTime,
          radiusKm: 500,
          minEvents: 40,
        });
        if (!nSt.sufficient) continue;
        const simDayNum = Math.floor(simTime);
        nullRow.push({
          ...nSt,
          tidal3d: isInTidalWindow3d(simDayNum),
          quietMag: isQuietMag(simDayNum),
        });
      }

      if (nullRow.length >= 10) {
        obsRecords.push(obs);
        nullRecords.push(nullRow);
      }
    }
    return { obsRecords, nullRecords };
  };

  const discData = buildSliceStates(discM7, 22201);
  const holdData = buildSliceStates(holdM7, 22202);

  // Freeze ETAS thresholds strictly from Discovery space-time null distribution (zero lookahead!)
  const discNullEtasLogs = [];
  const discNullBursts = [];
  for (const row of discData.nullRecords) {
    for (const r of row) {
      discNullEtasLogs.push(r.etasLog);
      discNullBursts.push(r.etasBurstRatio);
    }
  }
  const fEtasLogs = Float64Array.from(discNullEtasLogs);
  const fBursts = Float64Array.from(discNullBursts);
  const etasQ75 = computeSliceQuantile(
    fEtasLogs,
    0,
    fEtasLogs.length - 1,
    0.75,
  );
  const etasQ65 = computeSliceQuantile(
    fEtasLogs,
    0,
    fEtasLogs.length - 1,
    0.65,
  );
  const burstQ75 = computeSliceQuantile(fBursts, 0, fBursts.length - 1, 0.75);
  const burstQ65 = computeSliceQuantile(fBursts, 0, fBursts.length - 1, 0.65);

  const evalPredicate = (sliceData, pred, trials, seed) => {
    const n = sliceData.obsRecords.length;
    const obsFlags = new Uint8Array(n);
    const nullMatrix = new Array(n);
    for (let i = 0; i < n; i += 1) {
      obsFlags[i] = pred(sliceData.obsRecords[i]) ? 1 : 0;
      const nr = sliceData.nullRecords[i];
      const rowFlags = new Uint8Array(nr.length);
      for (let k = 0; k < nr.length; k += 1) {
        rowFlags[k] = pred(nr[k]) ? 1 : 0;
      }
      nullMatrix[i] = rowFlags;
    }
    return evaluateSpaceTimePermutationNull({
      obsFlags,
      nullMatrix,
      trials,
      seed,
    });
  };

  const specs = [
    {
      id: 'EQ_B_DROP_STD',
      label: 'Aki-Utsu Stress-Lock b-Value Drop (Δb <= -0.15 or z_b <= -1.5)',
      category: 'AkiUtsu_bValue',
      pred: (r) => r.isBValueDrop,
    },
    {
      id: 'EQ_B_DROP_DEEP',
      label: 'Deep Aki-Utsu Stress-Lock b-Value Drop (z_b <= -2.0)',
      category: 'AkiUtsu_bValue',
      pred: (r) => r.zB <= -2.0,
    },
    {
      id: 'EQ_ETAS_HIGH_Q75',
      label: 'Ogata Spatio-Temporal ETAS High Intensity (log(1+λ) >= q75_disc)',
      category: 'Ogata_ETAS',
      pred: (r) => r.etasLog >= etasQ75,
    },
    {
      id: 'EQ_ETAS_BURST_Q75',
      label:
        'Ogata ETAS Short/Long Foreshock Burst Ratio (λ_short/λ_long >= q75_disc)',
      category: 'Ogata_ETAS',
      pred: (r) => r.etasBurstRatio >= burstQ75,
    },
    {
      id: 'EQ_BDROP_PLUS_ETAS',
      label:
        'Coupled: Aki-Utsu b-Value Drop + High ETAS Intensity (>= q65_disc)',
      category: 'Coupled_bETAS',
      pred: (r) => r.isBValueDrop && r.etasLog >= etasQ65,
    },
    {
      id: 'EQ_BDROP_PLUS_BURST',
      label:
        'Coupled: Aki-Utsu b-Value Drop + ETAS Foreshock Burst (>= q65_disc)',
      category: 'Coupled_bETAS',
      pred: (r) => r.isBValueDrop && r.etasBurstRatio >= burstQ65,
    },
    {
      id: 'EQ_TIDAL_3D_ONLY',
      label: 'Control: Eclipse/Syzygy ±3.0d Tidal Window Alone',
      category: 'Tidal_Control',
      pred: (r) => r.tidal3d,
    },
    {
      id: 'EQ_BDROP_PLUS_TIDAL',
      label:
        'Coupled: Aki-Utsu b-Value Drop + Eclipse/Syzygy ±3.0d Tidal Window',
      category: 'LAIC_Coupled',
      pred: (r) => r.isBValueDrop && r.tidal3d,
    },
    {
      id: 'EQ_ETAS_PLUS_TIDAL',
      label: 'Coupled: High ETAS Intensity + Eclipse/Syzygy ±3.0d Tidal Window',
      category: 'LAIC_Coupled',
      pred: (r) => r.etasLog >= etasQ65 && r.tidal3d,
    },
    {
      id: 'EQ_ASEQ_LAIC_CORE',
      label: 'A-Seq LAIC Core: b-Value Drop + High ETAS + Eclipse/Syzygy ±3.0d',
      category: 'LAIC_ASeq',
      pred: (r) => r.isBValueDrop && r.etasLog >= etasQ65 && r.tidal3d,
    },
    {
      id: 'EQ_ASEQ_LAIC_QUIET_MAG',
      label: 'A-Seq LAIC Quiet-Mag: b-Drop + High ETAS + Tidal ±3.0d + !Kp>=5',
      category: 'LAIC_ASeq',
      pred: (r) =>
        r.isBValueDrop && r.etasLog >= etasQ65 && r.tidal3d && r.quietMag,
    },
    {
      id: 'EQ_ASEQ_LAIC_BURST_QUIET',
      label: 'A-Seq LAIC Burst: b-Drop + ETAS Burst + Tidal ±3.0d + !Kp>=5',
      category: 'LAIC_ASeq',
      pred: (r) =>
        r.isBValueDrop &&
        r.etasBurstRatio >= burstQ65 &&
        r.tidal3d &&
        r.quietMag,
    },
  ];

  const byId = new Map(specs.map((s) => [s.id, s]));
  const discoveryCandidates = specs.map((sp, idx) => ({
    id: sp.id,
    label: sp.label,
    category: sp.category,
    discovery: evalPredicate(
      discData,
      sp.pred,
      discoveryTrials,
      22300 + idx * 19,
    ),
  }));

  const out = finalizeStage22Track({
    trackId: 'TRACK_2_SEISMIC_ETAS_LAIC',
    domain: 'USGS_M50_BVALUE_ETAS_LAIC',
    discoveryLabel: 'USGS M5+ -> M7+ 1973–2004',
    holdoutLabel: 'USGS M5+ -> M7+ 2005–2026',
    discoveryCandidates,
    runHoldoutForId: (id, idx) =>
      evalPredicate(
        holdData,
        byId.get(id).pred,
        holdoutTrials,
        22800 + idx * 37,
      ),
    minN: 15,
    topM: 5,
  });

  // Epistemic Audit Control: Strictly Declustered Independent M>=7.0 Mainshocks
  // (excluding any M>=7.0 within 500km and 60d of a prior M>=6.5 earthquake)
  const m65Events = events.filter((e) => e.mag >= 6.5);
  const isIndependentMainshock = (ev) => {
    for (let k = 0; k < m65Events.length; k += 1) {
      const prev = m65Events[k];
      if (prev.timeDays >= ev.timeDays) break;
      if (ev.timeDays - prev.timeDays > 60) continue;
      if (haversineDistanceKm(ev.lat, ev.lon, prev.lat, prev.lon) <= 500) {
        return false;
      }
    }
    return true;
  };
  const declustHoldM7 = holdM7.filter(isIndependentMainshock);
  const declustHoldData = buildSliceStates(declustHoldM7, 22299);
  const declustControls = {
    qualifiedN: declustHoldData.obsRecords.length,
    etasHigh: evalPredicate(
      declustHoldData,
      byId.get('EQ_ETAS_HIGH_Q75').pred,
      holdoutTrials,
      22881,
    ),
    etasBurst: evalPredicate(
      declustHoldData,
      byId.get('EQ_ETAS_BURST_Q75').pred,
      holdoutTrials,
      22882,
    ),
    bDropPlusEtas: evalPredicate(
      declustHoldData,
      byId.get('EQ_BDROP_PLUS_ETAS').pred,
      holdoutTrials,
      22883,
    ),
    laicCore: evalPredicate(
      declustHoldData,
      byId.get('EQ_ASEQ_LAIC_CORE').pred,
      holdoutTrials,
      22884,
    ),
  };

  out.diagnostics = {
    catalogSource: usgsM50Corpus.source,
    totalM50Events: usgsM50Corpus.totalEvents,
    maxChunkRows: usgsM50Corpus.maxChunkRows ?? 0,
    totalM7Events: m7Events.length,
    discQualifiedM7: discData.obsRecords.length,
    holdQualifiedM7: holdData.obsRecords.length,
    frozenThresholds: {
      etasQ65: Math.round(etasQ65 * 1000) / 1000,
      etasQ75: Math.round(etasQ75 * 1000) / 1000,
      burstQ65: Math.round(burstQ65 * 1000) / 1000,
      burstQ75: Math.round(burstQ75 * 1000) / 1000,
    },
    declusteredHoldoutControls: declustControls,
  };
  return out;
}

/* ============================================================================
 * TRACK 4 — MACRO REGIME GATING (HURST/LOMB-SCARGLE/HILBERT/RQA/GANN/BENNER)
 *           + PRACTICAL WEEKLY BULLION & RESOURCE TRANCHE DCA SIMULATOR
 * ============================================================================ */

function getAssetGannScale(code) {
  // Copper ($2-$6) and Uranium ($10-$40) scaled cleanly so sqrt(P) spans meaningful Gann arcs
  if (code === 'COPPER') return 100;
  if (code === 'SILVER' || code === 'URANIUM') return 10;
  return 1;
}

/**
 * Extract strictly causal (`<= barIdx`) weekly features across all 8 macro assets
 * AND Ophis Core14 turn calls for Regime-Gated Turn Enrichment + Weekly Tranche DCA.
 */
function buildMacroAssetStage22Features(asset) {
  const bars = asset.bars;
  const n = bars.length;
  const pivots = extractMacroZigZagPivots(bars, {
    pctThreshold: asset.zigzagPct,
  });
  const priceScale = getAssetGannScale(asset.code);

  // Compute daily log-returns & log-prices
  const logPrices = new Float64Array(n);
  const logReturns = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    logPrices[i] = Math.log(bars[i].close);
    logReturns[i] = i > 0 ? logPrices[i] - logPrices[i - 1] : 0;
  }

  // Precompute causal Ophis OBJECTIVE Core14 daily turn calls (zero lookahead!)
  const ophisCalls = new Map(); // dayNum -> { dayNum, dir, score }
  const runOphisDir = (dirType) => {
    const dirPivots = pivots.filter((p) => p.type === dirType);
    for (let i = 7; i < dirPivots.length; i += 1) {
      const win = dirPivots.slice(Math.max(0, i - 11), i + 1);
      const confirmedDay = dirPivots[i].confirmedAtDay;
      const nextConfirmDay =
        i + 1 < dirPivots.length
          ? dirPivots[i + 1].confirmedAtDay
          : bars[n - 1].dayNum;
      const proj = runOphisProjection({
        dates: win.map((p) => p.date),
        profile: OPERATION_PROFILES.ORIGINAL_CORE_14_NO_HEP,
        scoringSystem: SCORING_SYSTEMS.GTE_V8,
        protocolPrime: PROTOCOL_PRIME.OBJECTIVE,
        filters: { f1BeforeLastX: true, f5MaxDays: 2559, f8MsrfRequired: true },
      });
      for (const z of proj.processed) {
        if (z.dayNumber <= confirmedDay || z.dayNumber > nextConfirmDay)
          continue;
        if (z.score < 3.0) continue;
        const key = `${z.dayNumber}:${dirType}`;
        if (!ophisCalls.has(key) || z.score > ophisCalls.get(key).score) {
          ophisCalls.set(key, {
            dayNum: z.dayNumber,
            dir: dirType,
            score: z.score,
          });
        }
      }
    }
  };
  runOphisDir('TOP');
  runOphisDir('BOTTOM');

  // Helper: latest confirmed pivot strictly BEFORE barIdx
  const latestConfirmedPivotBefore = (barIdx) => {
    const curDay = bars[barIdx].dayNum;
    let best = null;
    for (let p = 0; p < pivots.length; p += 1) {
      if (pivots[p].confirmedAtDay < curDay) best = pivots[p];
      else break;
    }
    return best;
  };

  // Compute causal regime/phase metrics at any bar index `idx` (strictly <= idx)
  const computeCausalAtIdx = (idx) => {
    if (idx < 130) return null;
    const ret126 = logReturns.subarray(idx - 125, idx + 1);
    const h126 = computeCombinedHurst(ret126);
    const h252 =
      idx >= 255
        ? computeCombinedHurst(logReturns.subarray(idx - 251, idx + 1))
        : h126;
    const hEff = 0.5 * (h126.h + h252.h);
    const regime =
      hEff < 0.45
        ? HURST_REGIMES.MEAN_REVERTING
        : hEff <= 0.55
          ? HURST_REGIMES.RANDOM_WALK_VETO
          : hEff > 0.58
            ? HURST_REGIMES.PERSISTENT_TREND
            : HURST_REGIMES.WEAK_PERSISTENT;

    // Causal Discrete Hilbert phase on trailing 64 trading days of log-price
    const hilbert = computeDiscreteHilbertPhase(
      logPrices.subarray(idx - 63, idx + 1),
    );
    // Causal RQA Determinism on trailing 60 trading days of log-price
    const rqa = computeRqaDeterminism(logPrices.subarray(idx - 59, idx + 1), {
      embedDim: 3,
      delay: 2,
      targetRR: 0.12,
    });
    // Causal Lomb-Scargle on trailing 126 bars (sampled every 2nd bar = 63 pts for fast O(1ms) eval)
    const lsTimes = new Float64Array(63);
    const lsVals = new Float64Array(63);
    for (let k = 0; k < 63; k += 1) {
      const bi = idx - 124 + k * 2;
      lsTimes[k] = bars[bi].dayNum;
      lsVals[k] = logPrices[bi];
    }
    const ls = computeLombScargle(
      lsTimes,
      lsVals,
      [21, 35, 50, 72, 90, 105, 126, 180, 252],
    );

    // Causal Gann Square-of-Nine against last confirmed macro ZigZag pivot
    const lastPivot = latestConfirmedPivotBefore(idx);
    const anchorPrice = lastPivot ? lastPivot.price : bars[idx - 126].close;
    const elapsedDays = lastPivot
      ? bars[idx].dayNum - lastPivot.dayNum
      : bars[idx].dayNum - bars[idx - 126].dayNum;
    const gann = computeGannSquareOfNine(bars[idx].close, anchorPrice, {
      priceScale,
      elapsedDays,
    });

    // Causal drawdown below trailing 252-day high (strictly <= idx) for dip/trough scaling
    let peak252 = bars[idx].close;
    const lbStart = Math.max(0, idx - 251);
    for (let k = lbStart; k <= idx; k += 1) {
      if (bars[k].close > peak252) peak252 = bars[k].close;
    }
    const drawdownFrac =
      peak252 > 0 ? (peak252 - bars[idx].close) / peak252 : 0;

    // Causal Benner + Dewey cycle composite
    const bd = computeBennerDeweyComposite(bars[idx].dayNum);

    // Check if an Ophis BOTTOM or TOP call sits within ±5 calendar days
    const curDay = bars[idx].dayNum;
    let ophisBottomHit = 0;
    let ophisTopHit = 0;
    for (let d = -5; d <= 5; d += 1) {
      if (ophisCalls.has(`${curDay + d}:BOTTOM`)) ophisBottomHit = 1;
      if (ophisCalls.has(`${curDay + d}:TOP`)) ophisTopHit = 1;
    }

    return {
      idx,
      date: bars[idx].date,
      dayNum: curDay,
      close: bars[idx].close,
      h126: h126.h,
      h252: h252.h,
      hEff,
      regime,
      vetoRandomWalk: regime === HURST_REGIMES.RANDOM_WALK_VETO,
      hilbertTrough: hilbert.troughScore,
      hilbertPhaseDeg: hilbert.phaseDeg,
      rqaDet: rqa.determinism,
      lsSnr: ls.snrRatio,
      lsTrough: ls.troughScore,
      gannCardinal: gann.cardinalScore,
      gannHarmonic: gann.harmonicMaxScore,
      gannPriceTime: gann.priceTimeSquareScore,
      bennerDeweyTrough: bd.combinedTroughScore,
      bennerDeweyTurn: bd.combinedTurnProximity,
      drawdownFrac,
      ophisBottomHit,
      ophisTopHit,
    };
  };

  // Sample weekly Friday/end-of-week bars (every 5 trading days) for Weekly Tranche DCA
  const weeklyRows = [];
  for (let i = 130; i < n; i += 5) {
    const feat = computeCausalAtIdx(i);
    if (feat) weeklyRows.push(feat);
  }

  return {
    asset,
    pivots,
    ophisCalls: [...ophisCalls.values()],
    weeklyRows,
    computeCausalAtIdx,
  };
}

/**
 * Evaluate Regime-Gated Macro Turn Enrichment against 5,000 Circular Block-Bootstrap
 * nulls (`blockLen = 20` trading days), preserving realized ZigZag pivot clustering!
 */
function evaluateMacroRegimeTurnArm({
  assetFeaturesList,
  sliceStartDate,
  sliceEndDate,
  gateFn,
  windowTradingDays = 3,
  trials = 5000,
  seed = 22401,
}) {
  const perAsset = [];
  let totalCalls = 0;
  let totalHits = 0;
  let totalVetoed = 0;
  let expectedHits = 0;

  for (const af of assetFeaturesList) {
    const bars = af.asset.bars;
    let startIdx = 0;
    while (startIdx < bars.length && bars[startIdx].date < sliceStartDate) {
      startIdx += 1;
    }
    let endIdx = bars.length - 1;
    while (endIdx > startIdx && bars[endIdx].date > sliceEndDate) {
      endIdx -= 1;
    }
    const sliceLen = endIdx - startIdx + 1;
    if (sliceLen < 60) continue;

    // Precompute binary hit mask for TOP & BOTTOM ZigZag pivots within [-1..+windowTradingDays]
    const pivotByIdx = new Map();
    for (const p of af.pivots) pivotByIdx.set(p.idx, p.type);
    const hitTop = new Uint8Array(sliceLen);
    const hitBot = new Uint8Array(sliceLen);
    let topWindowDays = 0;
    let botWindowDays = 0;
    for (let i = startIdx; i <= endIdx; i += 1) {
      let ht = 0;
      let hb = 0;
      for (let k = -1; k <= windowTradingDays; k += 1) {
        const d = pivotByIdx.get(i + k);
        if (d === 'TOP') ht = 1;
        if (d === 'BOTTOM') hb = 1;
      }
      hitTop[i - startIdx] = ht;
      hitBot[i - startIdx] = hb;
      topWindowDays += ht;
      botWindowDays += hb;
    }

    const sliceStartDay = bars[startIdx].dayNum;
    const sliceEndDay = bars[endIdx].dayNum;
    const findNearest = (targetDay) => {
      let lo = startIdx;
      let hi = endIdx;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (bars[mid].dayNum < targetDay) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    };

    const activeRelIndices = [];
    const activeDirs = [];
    let assetHits = 0;
    let assetVetoed = 0;

    for (const call of af.ophisCalls) {
      if (call.dayNum < sliceStartDay || call.dayNum > sliceEndDay) continue;
      const idx = findNearest(call.dayNum);
      if (idx < startIdx || idx > endIdx || idx < 130) continue;
      if (Math.abs(bars[idx].dayNum - call.dayNum) > 4) continue;

      const feat = af.computeCausalAtIdx(idx);
      if (!feat) continue;
      if (!gateFn(feat, call.dir)) {
        assetVetoed += 1;
        continue;
      }
      const rel = idx - startIdx;
      activeRelIndices.push(rel);
      activeDirs.push(call.dir === 'TOP' ? 1 : 0);
      const hit = call.dir === 'TOP' ? hitTop[rel] : hitBot[rel];
      assetHits += hit;
      expectedHits +=
        call.dir === 'TOP'
          ? topWindowDays / sliceLen
          : botWindowDays / sliceLen;
    }

    totalCalls += activeRelIndices.length;
    totalHits += assetHits;
    totalVetoed += assetVetoed;
    if (activeRelIndices.length > 0) {
      perAsset.push({
        sliceLen,
        hitTop,
        hitBot,
        activeRelIndices,
        activeDirs,
      });
    }
  }

  if (totalCalls < 5) {
    return {
      n: totalCalls,
      observedHits: totalHits,
      vetoedCalls: totalVetoed,
      observedRate: 0,
      nullMeanRate: 0,
      enrichmentRatio: 1.0,
      pValue: 1.0,
      trials,
      metricKind: 'TURN_ENRICHMENT',
    };
  }

  // 5,000-trial Circular Block-Shift Bootstrap Null (`blockLen = 20` trading days)
  // Shifting call indices preserves intra-month call clustering AND realized ZigZag pivot clustering!
  const rng = createSeededRng(seed);
  let exceedOrEqual = 0;
  let sumNullHits = 0;
  const blockLen = 20;

  for (let t = 0; t < trials; t += 1) {
    let simHits = 0;
    for (let a = 0; a < perAsset.length; a += 1) {
      const pa = perAsset[a];
      const L = pa.sliceLen;
      const shift = Math.floor(rng() * L);
      // Add block jitter per 20-day block to break fixed alignment while keeping local structure
      const blockShift = Math.floor(rng() * blockLen);
      const idxs = pa.activeRelIndices;
      const dirs = pa.activeDirs;
      for (let k = 0; k < idxs.length; k += 1) {
        const simPos = (idxs[k] + shift + blockShift) % L;
        simHits += dirs[k] === 1 ? pa.hitTop[simPos] : pa.hitBot[simPos];
      }
    }
    sumNullHits += simHits;
    if (simHits >= totalHits) exceedOrEqual += 1;
  }

  const obsRate = totalHits / totalCalls;
  const nullMeanRate = sumNullHits / (trials * totalCalls);
  const exactBinomP = exactBinomialUpperTailP(
    totalCalls,
    totalHits,
    expectedHits / totalCalls,
  );
  const mcP = (exceedOrEqual + 1) / (trials + 1);

  return {
    n: totalCalls,
    observedHits: totalHits,
    vetoedCalls: totalVetoed,
    observedRate: Math.round(obsRate * 100000) / 100000,
    nullMeanRate: Math.round(nullMeanRate * 100000) / 100000,
    enrichmentRatio:
      nullMeanRate > 0
        ? Math.round((obsRate / nullMeanRate) * 1000) / 1000
        : 1.0,
    pValue: Math.round(mcP * 100000) / 100000,
    exactBinomP: Math.round(exactBinomP * 100000) / 100000,
    trials,
    metricKind: 'TURN_ENRICHMENT',
  };
}

/**
 * Evaluate a pooled multi-asset Weekly Tranche DCA Strategy (`0.5x–2.0x`)
 * with Discovery-frozen signal standardization and 5,000-trial Block-Bootstrap Null.
 */
function evaluatePooledWeeklyDcaArm({
  assetFeaturesList,
  signalFn,
  isHoldout,
  discoveryMomentsByAsset,
  trials = 5000,
  seed = 22450,
}) {
  const perAssetResults = [];
  const sliceStart = isHoldout ? '2020-01-01' : '1971-01-01';
  const sliceEnd = isHoldout ? '2026-12-31' : '2019-12-31';

  let totalWeeks = 0;
  let weightedCbBps = 0;
  let weightedSortinoLift = 0;
  let weightedWealthLift = 0;

  // Store per-asset prices & causal raw multipliers for pooled block-bootstrap p-value
  const assetSimMeta = [];

  for (const af of assetFeaturesList) {
    const rows = af.weeklyRows.filter(
      (r) => r.date >= sliceStart && r.date <= sliceEnd,
    );
    if (rows.length < 30) continue;

    const prices = rows.map((r) => r.close);
    const signals = rows.map((r) => signalFn(r));

    const mom = discoveryMomentsByAsset.get(af.asset.code) || {
      mean: 0,
      std: 1,
    };

    const sim = simulateWeeklyTrancheDca({
      weeklyPrices: prices,
      weeklySignals: signals,
      signalMean: mom.mean,
      signalStd: mom.std,
      weeklyBudget: 100,
      gain: 0.45,
      minMult: 0.5,
      maxMult: 2.0,
      bootstrapTrials: Math.min(1000, trials),
      blockLen: 13,
      seed: seed + perAssetResults.length * 13,
    });

    perAssetResults.push({
      code: af.asset.code,
      name: af.asset.name,
      ...sim,
    });

    totalWeeks += sim.weeks;
    weightedCbBps += sim.costBasisReductionBps * sim.weeks;
    weightedSortinoLift += sim.sortinoLift * sim.weeks;
    weightedWealthLift += sim.wealthLiftPct * sim.weeks;

    // Precompute causal trailing-52-week normalized multipliers matching simulateWeeklyTrancheDca
    const safeStd = mom.std > 1e-8 ? mom.std : 1.0;
    const rawMults = new Float64Array(rows.length);
    const normMults = new Float64Array(rows.length);
    for (let i = 0; i < rows.length; i += 1) {
      const z = (signals[i] - mom.mean) / safeStd;
      const raw = Math.max(0.5, Math.min(2.0, 1.0 + 0.45 * z));
      rawMults[i] = raw;
      const lb = Math.max(0, i - 51);
      let trSum = 0;
      for (let k = lb; k <= i; k += 1) trSum += rawMults[k];
      const trMean = trSum / (i - lb + 1);
      const adj = i >= 12 && trMean > 0.25 ? raw / trMean : raw;
      normMults[i] = Math.max(0.5, Math.min(2.0, adj));
    }
    assetSimMeta.push({
      prices,
      normMults,
      blindAvgCost: sim.blindAvgCost,
      weeks: rows.length,
    });
  }

  if (totalWeeks < 30 || assetSimMeta.length === 0) {
    return {
      n: totalWeeks,
      observedHits: 0,
      observedRate: 0,
      nullMeanRate: 0,
      enrichmentRatio: 1.0,
      costBasisReductionBps: 0,
      costBasisReductionPct: 0,
      sortinoLift: 0,
      wealthLiftPct: 0,
      pValue: 1.0,
      trials,
      metricKind: 'WEEKLY_TRANCHE_DCA',
      perAssetResults,
    };
  }

  const pooledCbBps = weightedCbBps / totalWeeks;
  const pooledSortinoLift = weightedSortinoLift / totalWeeks;
  const pooledWealthLift = weightedWealthLift / totalWeeks;

  // Pooled 5,000-trial Circular Block-Bootstrap Null across all included assets simultaneously
  const rng = createSeededRng(seed);
  const blockLen = 13;
  let exceedOrEqual = 0;
  let sumNullCbBps = 0;

  const fastEvalCbBps = (prices, mults, blindAvgCost) => {
    const n = prices.length;
    let units = 0;
    let invested = 0;
    for (let i = 0; i < n; i += 1) {
      const spend = 100 * mults[i];
      units += spend / prices[i];
      invested += spend;
    }
    const avgCost = units > 0 ? invested / units : blindAvgCost;
    return blindAvgCost > 0
      ? ((blindAvgCost - avgCost) / blindAvgCost) * 10000
      : 0;
  };

  const scratchBuffers = assetSimMeta.map(
    (m) => new Float64Array(m.prices.length),
  );
  for (let t = 0; t < trials; t += 1) {
    let simWeightedCb = 0;
    for (let a = 0; a < assetSimMeta.length; a += 1) {
      const m = assetSimMeta[a];
      const n = m.prices.length;
      const buf = scratchBuffers[a];
      const effBlock = Math.max(4, Math.min(blockLen, Math.floor(n / 4)));
      let pos = 0;
      while (pos < n) {
        const start = Math.floor(rng() * n);
        const take = Math.min(effBlock, n - pos);
        for (let j = 0; j < take; j += 1) {
          buf[pos + j] = m.normMults[(start + j) % n];
        }
        pos += take;
      }
      simWeightedCb += fastEvalCbBps(m.prices, buf, m.blindAvgCost) * m.weeks;
    }
    const simPooledCb = simWeightedCb / totalWeeks;
    sumNullCbBps += simPooledCb;
    if (simPooledCb >= pooledCbBps - 1e-9) exceedOrEqual += 1;
  }

  const nullMeanCbBps = sumNullCbBps / trials;
  const pValue = (exceedOrEqual + 1) / (trials + 1);

  return {
    n: totalWeeks,
    observedHits: Math.round(pooledCbBps * 10) / 10,
    observedRate: Math.round((pooledCbBps / 10000) * 100000) / 100000,
    nullMeanRate: Math.round((nullMeanCbBps / 10000) * 100000) / 100000,
    enrichmentRatio: Math.round((1 + pooledCbBps / 10000) * 10000) / 10000,
    costBasisReductionBps: Math.round(pooledCbBps * 10) / 10,
    costBasisReductionPct: Math.round((pooledCbBps / 100) * 1000) / 1000,
    nullMeanCbBps: Math.round(nullMeanCbBps * 10) / 10,
    sortinoLift: Math.round(pooledSortinoLift * 1000) / 1000,
    wealthLiftPct: Math.round(pooledWealthLift * 1000) / 1000,
    pValue: Math.round(pValue * 100000) / 100000,
    trials,
    metricKind: 'WEEKLY_TRANCHE_DCA',
    perAssetResults,
  };
}

/**
 * Track 4: Macro Non-Stationary Regime Gating & Weekly Bullion/Resource Tranche DCA
 * (`1971–2019` Discovery -> Freeze Top `m = 5` -> `2020–2026` Locked Holdout, `5,000` Nulls).
 */
export function runTrack4MacroRegimeAndDca(
  marketsCorpus,
  { discoveryTrials = 1000, holdoutTrials = 5000 } = {},
) {
  const allAssetFeatures = marketsCorpus.assets.map((asset) =>
    buildMacroAssetStage22Features(asset),
  );
  const bullionFeatures = allAssetFeatures.filter(
    (af) => af.asset.code === 'GOLD' || af.asset.code === 'SILVER',
  );
  const resourceFeatures = allAssetFeatures.filter((af) =>
    ['GOLD', 'SILVER', 'COPPER', 'OIL', 'URANIUM'].includes(af.asset.code),
  );

  // Freeze Discovery RQA DET 60th-percentile threshold strictly on pre-2020 weekly rows
  const discDetValues = [];
  const discLsSnrValues = [];
  for (const af of allAssetFeatures) {
    for (const r of af.weeklyRows) {
      if (r.date <= '2019-12-31') {
        discDetValues.push(r.rqaDet);
        discLsSnrValues.push(r.lsSnr);
      }
    }
  }
  const detQ60 = computeSliceQuantile(
    Float64Array.from(discDetValues),
    0,
    discDetValues.length - 1,
    0.6,
  );
  const lsSnrQ60 = computeSliceQuantile(
    Float64Array.from(discLsSnrValues),
    0,
    discLsSnrValues.length - 1,
    0.6,
  );

  // Compute Discovery signal moments `(mean, std)` per asset for each DCA trough scorer (zero lookahead!)
  const fitDiscoveryMoments = (featuresList, signalFn) => {
    const map = new Map();
    for (const af of featuresList) {
      const vals = af.weeklyRows
        .filter((r) => r.date <= '2019-12-31')
        .map((r) => signalFn(r));
      if (vals.length < 10) {
        map.set(af.asset.code, { mean: 0, std: 1 });
        continue;
      }
      const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
      const v =
        vals.reduce((a, b) => a + (b - mean) * (b - mean), 0) / vals.length;
      map.set(af.asset.code, { mean, std: Math.sqrt(v) || 1 });
    }
    return map;
  };

  // Trough scoring functions (higher = better accumulation trough; strictly causal <= t)
  // Note: When `0.45 <= H <= 0.55` (RANDOM_WALK_VETO), Hurst-gated scorers output `0` (mandatory neutral 1.0x PASS)!
  const dcaScorerHurstGannOphisBenner = (r) => {
    if (r.vetoRandomWalk) return 0;
    const hurstBoost = r.regime === HURST_REGIMES.MEAN_REVERTING ? 1.25 : 0.85;
    const raw =
      0.3 * r.hilbertTrough +
      0.2 * r.lsTrough +
      0.2 * r.bennerDeweyTrough +
      0.15 * (r.gannHarmonic * (r.hilbertTrough >= 0 ? 1 : -0.5)) +
      0.15 * (r.ophisBottomHit - r.ophisTopHit);
    return raw * hurstBoost;
  };

  const dcaScorerDipPlusGannHilbert = (r) => {
    if (r.vetoRandomWalk) return 0;
    const ddTerm = Math.min(0.5, r.drawdownFrac) * 2.5;
    return (
      0.45 * ddTerm +
      0.25 * r.hilbertTrough +
      0.15 * r.gannCardinal +
      0.15 * r.bennerDeweyTrough
    );
  };

  const dcaScorerBennerDeweyOphisOnly = (r) =>
    0.7 * r.bennerDeweyTrough + 0.3 * (r.ophisBottomHit - r.ophisTopHit);

  const dcaScorerMeanRevertHilbertGann = (r) => {
    if (r.regime !== HURST_REGIMES.MEAN_REVERTING) return 0;
    return 0.5 * r.hilbertTrough + 0.3 * r.lsTrough + 0.2 * r.gannHarmonic;
  };

  const momAllHGO = fitDiscoveryMoments(
    allAssetFeatures,
    dcaScorerHurstGannOphisBenner,
  );
  const momAllDip = fitDiscoveryMoments(
    allAssetFeatures,
    dcaScorerDipPlusGannHilbert,
  );
  const momAllBD = fitDiscoveryMoments(
    allAssetFeatures,
    dcaScorerBennerDeweyOphisOnly,
  );
  const momAllMR = fitDiscoveryMoments(
    allAssetFeatures,
    dcaScorerMeanRevertHilbertGann,
  );

  const specs = [
    // Sub-Track 4A: Regime-Gated Macro Turn Enrichment (Vetoing Random Walk 0.45<=H<=0.55)
    {
      id: 'MAC_TURN_HURST_VETO_RW',
      label:
        'Turn Enrichment: Ophis Core14 + Hurst Non-Random-Walk Gate (Veto 0.45<=H<=0.55)',
      category: 'Regime_TurnGate',
      run: (isHold, trials, seed) =>
        evaluateMacroRegimeTurnArm({
          assetFeaturesList: allAssetFeatures,
          sliceStartDate: isHold ? '2020-01-01' : '1971-01-01',
          sliceEndDate: isHold ? '2026-12-31' : '2019-12-31',
          gateFn: (f) => !f.vetoRandomWalk,
          trials,
          seed,
        }),
    },
    {
      id: 'MAC_TURN_HURST_MEAN_REVERT',
      label:
        'Turn Enrichment: Ophis Core14 + Hurst MEAN_REVERTING Only (H < 0.45)',
      category: 'Regime_TurnGate',
      run: (isHold, trials, seed) =>
        evaluateMacroRegimeTurnArm({
          assetFeaturesList: allAssetFeatures,
          sliceStartDate: isHold ? '2020-01-01' : '1971-01-01',
          sliceEndDate: isHold ? '2026-12-31' : '2019-12-31',
          gateFn: (f) => f.regime === HURST_REGIMES.MEAN_REVERTING,
          trials,
          seed,
        }),
    },
    {
      id: 'MAC_TURN_RQA_DET_GATE',
      label:
        'Turn Enrichment: Ophis Core14 + RQA High Determinism (DET >= q60_disc)',
      category: 'Regime_TurnGate',
      run: (isHold, trials, seed) =>
        evaluateMacroRegimeTurnArm({
          assetFeaturesList: allAssetFeatures,
          sliceStartDate: isHold ? '2020-01-01' : '1971-01-01',
          sliceEndDate: isHold ? '2026-12-31' : '2019-12-31',
          gateFn: (f) => !f.vetoRandomWalk && f.rqaDet >= detQ60,
          trials,
          seed,
        }),
    },
    {
      id: 'MAC_TURN_GANN_SQ9_CONVERGE',
      label:
        'Turn Enrichment: Ophis + Gann Sq-of-9 (90/180/270/360/105/137.5°) + Hurst',
      category: 'Gann_TurnGate',
      run: (isHold, trials, seed) =>
        evaluateMacroRegimeTurnArm({
          assetFeaturesList: allAssetFeatures,
          sliceStartDate: isHold ? '2020-01-01' : '1971-01-01',
          sliceEndDate: isHold ? '2026-12-31' : '2019-12-31',
          gateFn: (f) => !f.vetoRandomWalk && f.gannHarmonic >= 0.45,
          trials,
          seed,
        }),
    },
    {
      id: 'MAC_TURN_HILBERT_LS_PHASE',
      label:
        'Turn Enrichment: Ophis + Hilbert Directional Phase + Lomb-Scargle SNR',
      category: 'Spectral_TurnGate',
      run: (isHold, trials, seed) =>
        evaluateMacroRegimeTurnArm({
          assetFeaturesList: allAssetFeatures,
          sliceStartDate: isHold ? '2020-01-01' : '1971-01-01',
          sliceEndDate: isHold ? '2026-12-31' : '2019-12-31',
          gateFn: (f, dir) =>
            !f.vetoRandomWalk &&
            f.lsSnr >= lsSnrQ60 &&
            (dir === 'BOTTOM' ? f.hilbertTrough > 0.2 : f.hilbertTrough < -0.2),
          trials,
          seed,
        }),
    },
    {
      id: 'MAC_TURN_BENNER_DEWEY_GANN',
      label:
        'Turn Enrichment: Ophis + Benner/Dewey Cycle Window + Gann Sq-of-9',
      category: 'BennerDewey_TurnGate',
      run: (isHold, trials, seed) =>
        evaluateMacroRegimeTurnArm({
          assetFeaturesList: allAssetFeatures,
          sliceStartDate: isHold ? '2020-01-01' : '1971-01-01',
          sliceEndDate: isHold ? '2026-12-31' : '2019-12-31',
          gateFn: (f) =>
            !f.vetoRandomWalk &&
            f.bennerDeweyTurn >= 0.45 &&
            f.gannHarmonic >= 0.35,
          trials,
          seed,
        }),
    },

    // Sub-Track 4B: Practical Weekly Bullion & Resource Tranche DCA (0.5x–2.0x Budget-Neutral)
    {
      id: 'DCA_BULLION_HURST_GANN_BENNER',
      label:
        'Weekly Bullion DCA (Gold+Silver): Hurst + Gann + Hilbert + Benner/Dewey',
      category: 'Weekly_DCA_Bullion',
      run: (isHold, trials, seed) =>
        evaluatePooledWeeklyDcaArm({
          assetFeaturesList: bullionFeatures,
          signalFn: dcaScorerHurstGannOphisBenner,
          isHoldout: isHold,
          discoveryMomentsByAsset: momAllHGO,
          trials,
          seed,
        }),
    },
    {
      id: 'DCA_BULLION_DIP_GANN_HILBERT',
      label:
        'Weekly Bullion DCA (Gold+Silver): Hurst-Gated Drawdown + Gann + Hilbert',
      category: 'Weekly_DCA_Bullion',
      run: (isHold, trials, seed) =>
        evaluatePooledWeeklyDcaArm({
          assetFeaturesList: bullionFeatures,
          signalFn: dcaScorerDipPlusGannHilbert,
          isHoldout: isHold,
          discoveryMomentsByAsset: momAllDip,
          trials,
          seed,
        }),
    },
    {
      id: 'DCA_RESOURCES5_HURST_GANN_BENNER',
      label:
        'Weekly Resources-5 DCA (Au/Ag/Cu/Oil/Ura): Hurst + Gann + Benner/Dewey',
      category: 'Weekly_DCA_Resources',
      run: (isHold, trials, seed) =>
        evaluatePooledWeeklyDcaArm({
          assetFeaturesList: resourceFeatures,
          signalFn: dcaScorerHurstGannOphisBenner,
          isHoldout: isHold,
          discoveryMomentsByAsset: momAllHGO,
          trials,
          seed,
        }),
    },
    {
      id: 'DCA_ALL8_HURST_GANN_BENNER',
      label:
        'Weekly All-8 Macro DCA: Hurst + Gann + Ophis + Benner/Dewey Composite',
      category: 'Weekly_DCA_All8',
      run: (isHold, trials, seed) =>
        evaluatePooledWeeklyDcaArm({
          assetFeaturesList: allAssetFeatures,
          signalFn: dcaScorerHurstGannOphisBenner,
          isHoldout: isHold,
          discoveryMomentsByAsset: momAllHGO,
          trials,
          seed,
        }),
    },
    {
      id: 'DCA_ALL8_DIP_GANN_HILBERT',
      label:
        'Weekly All-8 Macro DCA: Hurst-Gated Drawdown + Gann + Hilbert Trough',
      category: 'Weekly_DCA_All8',
      run: (isHold, trials, seed) =>
        evaluatePooledWeeklyDcaArm({
          assetFeaturesList: allAssetFeatures,
          signalFn: dcaScorerDipPlusGannHilbert,
          isHoldout: isHold,
          discoveryMomentsByAsset: momAllDip,
          trials,
          seed,
        }),
    },
    {
      id: 'DCA_ALL8_BENNER_DEWEY_OPHIS',
      label:
        'Weekly All-8 Macro DCA: Pure Benner/Dewey + Ophis Calendar Cycle Tranche',
      category: 'Weekly_DCA_Calendar',
      run: (isHold, trials, seed) =>
        evaluatePooledWeeklyDcaArm({
          assetFeaturesList: allAssetFeatures,
          signalFn: dcaScorerBennerDeweyOphisOnly,
          isHoldout: isHold,
          discoveryMomentsByAsset: momAllBD,
          trials,
          seed,
        }),
    },
    {
      id: 'DCA_ALL8_MEAN_REVERT_ONLY',
      label:
        'Weekly All-8 Macro DCA: Hurst MEAN_REVERTING (H<0.45) + Hilbert + Gann',
      category: 'Weekly_DCA_MeanRev',
      run: (isHold, trials, seed) =>
        evaluatePooledWeeklyDcaArm({
          assetFeaturesList: allAssetFeatures,
          signalFn: dcaScorerMeanRevertHilbertGann,
          isHoldout: isHold,
          discoveryMomentsByAsset: momAllMR,
          trials,
          seed,
        }),
    },
  ];

  const byId = new Map(specs.map((s) => [s.id, s]));
  const discoveryCandidates = specs.map((sp, idx) => ({
    id: sp.id,
    label: sp.label,
    category: sp.category,
    discovery: sp.run(false, discoveryTrials, 22410 + idx * 23),
  }));

  const out = finalizeStage22Track({
    trackId: 'TRACK_4_MACRO_REGIME_DCA',
    domain: 'MACRO_8ASSETS_REGIME_GATING_DCA',
    discoveryLabel: 'Macro Markets 1971–2019',
    holdoutLabel: 'Macro Markets 2020–2026',
    discoveryCandidates,
    runHoldoutForId: (id, idx) =>
      byId.get(id).run(true, holdoutTrials, 22950 + idx * 41),
    minN: 20,
    topM: 5,
    beatsNullFn: (m) =>
      m.metricKind === 'WEEKLY_TRANCHE_DCA'
        ? (m.costBasisReductionBps ?? 0) > 0
        : (m.enrichmentRatio ?? 1.0) > 1.0,
  });

  // Always compute a clean per-asset Holdout DCA reference breakdown for the Primary Composite
  const holdoutPerAssetDca = evaluatePooledWeeklyDcaArm({
    assetFeaturesList: allAssetFeatures,
    signalFn: dcaScorerHurstGannOphisBenner,
    isHoldout: true,
    discoveryMomentsByAsset: momAllHGO,
    trials: holdoutTrials,
    seed: 22999,
  }).perAssetResults;

  const holdoutPerAssetDipDca = evaluatePooledWeeklyDcaArm({
    assetFeaturesList: allAssetFeatures,
    signalFn: dcaScorerDipPlusGannHilbert,
    isHoldout: true,
    discoveryMomentsByAsset: momAllDip,
    trials: holdoutTrials,
    seed: 22998,
  }).perAssetResults;

  // Hurst regime occupancy summary across all 8 assets
  const regimeSummary = allAssetFeatures.map((af) => {
    const total = af.weeklyRows.length;
    let mr = 0;
    let rw = 0;
    let tr = 0;
    for (const r of af.weeklyRows) {
      if (r.regime === HURST_REGIMES.MEAN_REVERTING) mr += 1;
      else if (r.regime === HURST_REGIMES.RANDOM_WALK_VETO) rw += 1;
      else if (r.regime === HURST_REGIMES.PERSISTENT_TREND) tr += 1;
    }
    return {
      code: af.asset.code,
      weeks: total,
      meanRevertPct: total > 0 ? Math.round((mr / total) * 1000) / 10 : 0,
      randomWalkVetoPct: total > 0 ? Math.round((rw / total) * 1000) / 10 : 0,
      persistentTrendPct: total > 0 ? Math.round((tr / total) * 1000) / 10 : 0,
    };
  });

  out.diagnostics = {
    detQ60: Math.round(detQ60 * 10000) / 10000,
    lsSnrQ60: Math.round(lsSnrQ60 * 1000) / 1000,
    regimeSummary,
    holdoutPerAssetDcaComposite: holdoutPerAssetDca,
    holdoutPerAssetDcaDipGann: holdoutPerAssetDipDca,
  };
  return out;
}
