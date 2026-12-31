/**
 * Phase 3B.2 — Multi-Domain H3 Convergence Predictor & Poisson-Null Ville M_t
 * Scriptorium Bridge (`server/oliv/anomalies/convergencePredictor.mjs`).
 *
 * Strictly isolated from sealed production engines `ENG_01..ENG_08` (keeping
 * `stage24_sealed_production_manifest.json` untouched!). Fuses:
 *  - Provenance-weighted `kRing(1..2)` multi-domain physical / biological /
 *    ground / atmospheric / space co-factors,
 *  - Live/seed `ENG_07` (CSEP-532) & `ENG_08` (Bartels 27.2753d) state + local
 *    QNH barometric delta,
 *  - Ophis v12 (`1-day` & `1-year` fractal scale), 63-pair Holoflective hits,
 *    `T' = 2E - T` Multi-Epicenter resonance (`N = 1,000` permutation p-value),
 *    and Exact Piecewise Oct-2046 Baktun phase.
 *
 * Exact Poisson-Null Martingale Calibration:
 *   `p_{0,i} = clamp(1 - exp(-lambda_{0,H3} * dtDays), 0.005, 0.995)`
 *   `p_{model,i} = sigmoid(logit(p_{0,i}) + deltaEta_conv)`
 * Guaranteed via `computeLogitOffsetLikelihoodStep` to satisfy
 * `E_{H0}[LR_i] === 1.000000` identically.
 */

import { loadReferenceCatalogs } from '../archives/archiveRoutes.mjs';
import {
  h3KRing,
  resolveH3Pair,
  spatialJoinByH3,
} from '../h3PlanetaryGrid.mjs';
import {
  clampProb,
  computeLogitOffsetLikelihoodStep,
} from '../ophis/onlineRiskLaws.mjs';
import {
  computePiecewiseBaktunClock,
  evaluateOphisYearUnitMode,
  evaluatePalindromicWaveInterference,
  lookupHoloflectiveSum,
} from '../ophis/simulacrumMath.mjs';
import {
  EPISTEMIC_BADGES,
  evaluateRegime2GeophysicsSpace,
} from '../ophis/situationMathRouter.mjs';
import { PROVENANCE } from './emergencyAndGaOsint.mjs';

const PROVENANCE_WEIGHTS = Object.freeze({
  [PROVENANCE.LIVE_REMOTE_200]: 1.0,
  [PROVENANCE.LIVE_WARM_STORE]: 0.9,
  [PROVENANCE.CACHED_TTL]: 0.75,
  [PROVENANCE.REFERENCE_BASELINE]: 0.25,
});

function round6(v) {
  return Number.isFinite(v) ? Math.round(v * 1e6) / 1e6 : 0;
}

/**
 * Evaluate multi-domain H3 convergence at `(lat, lon)` over horizon `windowDays`
 * and calibrate exact Poisson-Null + Ville Martingale logit-offset step.
 */
export async function evaluateH3MultiDomainConvergence({
  lat = -34.4385,
  lon = 138.5117,
  label = '',
  windowDays = 7,
  lambda0PerDay = 0.025,
  qnhDeltaHpa = 0,
  forwardYear = 2040,
  ophisYears = [522, 1561, 1752, 1902, 1971],
  anomalyScan = null,
  nowUtcMs = Date.now(),
} = {}) {
  const cleanLat = Number(lat);
  const cleanLon = Number(lon);
  if (
    !Number.isFinite(cleanLat) ||
    !Number.isFinite(cleanLon) ||
    Math.abs(cleanLat) > 90 ||
    Math.abs(cleanLon) > 180
  ) {
    return {
      ok: false,
      error: 'Valid lat (-90..90) and lon (-180..180) required',
    };
  }

  const dtDays = Math.max(0.25, Math.min(365, Number(windowDays) || 7));
  const lambda0 = Math.max(
    0.0005,
    Math.min(0.5, Number(lambda0PerDay) || 0.025),
  );
  const h3 = resolveH3Pair(cleanLat, cleanLon);
  const ring2Set = new Set(h3KRing(h3.res4, 2));

  // 1. Multi-Domain H3 Archive Catalog spatial join (kRing 1..2)
  const catalogs = loadReferenceCatalogs();
  const archiveJoin = spatialJoinByH3(
    cleanLat,
    cleanLon,
    catalogs.nodes || [],
    {
      res: 4,
      kRing: 2,
      limit: 12,
    },
  );

  // 2. Sealed ENG_07 (CSEP-532) & ENG_08 (Bartels 27.2753d) telemetry snapshot (read-only)
  const geoSpace = await evaluateRegime2GeophysicsSpace({
    nowUtcMs,
    fetchLive: false,
    topAlertLimit: 15,
  });
  const topCells = Array.isArray(geoSpace?.seismic?.topAlerts)
    ? geoSpace.seismic.topAlerts
    : [];
  const nearCsepCell = topCells.find(
    (c) =>
      Number.isFinite(c?.lat) &&
      Number.isFinite(c?.lon) &&
      ring2Set.has(resolveH3Pair(c.lat, c.lon).res4),
  );
  const eng08Status = geoSpace?.spaceWeatherG2?.today?.status || 'QUIET';
  const eng08Active = eng08Status !== 'QUIET';

  // 3. Provenance-weighted live/cached 13-feed co-factors inside kRing(1..2)
  const feeds = Array.isArray(anomalyScan?.feeds) ? anomalyScan.feeds : [];
  let provenanceWeightedPhysical = 0;
  const activeDomainSet = new Set();
  const matchedCofactors = [];

  for (const feed of feeds) {
    const provWeight = PROVENANCE_WEIGHTS[feed.provenance] ?? 0.2;
    const events = Array.isArray(feed.events) ? feed.events : [];
    const localHits = events.filter((ev) => {
      if (ev?.masked === true || ev?.tag === 'AIS_SPOOF_SUSPECTED')
        return false;
      const cell =
        ev?.h3Res4 ||
        (Number.isFinite(ev?.lat) && Number.isFinite(ev?.lon)
          ? resolveH3Pair(ev.lat, ev.lon).res4
          : null);
      return cell && ring2Set.has(cell);
    });
    if (
      localHits.length > 0 &&
      (feed.anomalyActive || feed.provenance === PROVENANCE.LIVE_REMOTE_200)
    ) {
      activeDomainSet.add(feed.domain);
      const contrib = provWeight * (feed.anomalyActive ? 0.22 : 0.08);
      provenanceWeightedPhysical += contrib;
      matchedCofactors.push({
        feedId: feed.id,
        domain: feed.domain,
        provenance: feed.provenance,
        weight: provWeight,
        localHitCount: localHits.length,
        contributionEta: round6(contrib),
      });
    }
  }

  // Local QNH rapid barometric plunge co-factor (<= -8 hPa / 24h)
  const qnhVal = Number(qnhDeltaHpa) || 0;
  const qnhEta =
    qnhVal <= -8 ? Math.min(0.18, Math.abs(qnhVal + 6) * 0.015) : 0;
  const eng07Eta = nearCsepCell ? 0.2 : 0;
  const eng08Eta = eng08Active ? 0.12 : 0;

  // 4. Simulacrum Math: Ophis Year-Unit, 63-Pair Holoflective, T'=2E-T & Piecewise Baktun
  const wave = evaluatePalindromicWaveInterference({
    forwardYear: Number(forwardYear) || 2040,
    catalogNodes: catalogs.nodes || [],
    toleranceYears: 2.5,
    runPermutationNull: true,
    permutations: 1000,
    seed: 2046,
  });
  const ophisYearEval = evaluateOphisYearUnitMode({
    inputs:
      Array.isArray(ophisYears) && ophisYears.length >= 2
        ? ophisYears
        : [522, 1561, 1752, 1902, 1971],
    name: label || `H3 Convergence ${h3.res4}`,
  });
  const baktun = computePiecewiseBaktunClock();
  const holoflectiveDeltaHit = lookupHoloflectiveSum(
    Math.round(Math.abs((Number(forwardYear) || 2040) - 1902)),
  );

  // Experimental temporal harmonic offset strictly bounded <= 0.18 so physical telemetry dominates
  const temporalEta =
    (wave.permutationNull?.significantAt005 ? 0.12 : 0.04) +
    (holoflectiveDeltaHit.matched ? 0.05 : 0);

  const deltaEtaConv = round6(
    Math.max(
      -0.8,
      Math.min(
        1.25,
        provenanceWeightedPhysical + qnhEta + eng07Eta + eng08Eta + temporalEta,
      ),
    ),
  );

  // 5. Exact Poisson-Null & Ville Logit-Offset Martingale calibration
  const rawP0 = 1 - Math.exp(-lambda0 * dtDays);
  const p0 = clampProb(rawP0, 0.005, 0.995);
  const villeStep = computeLogitOffsetLikelihoodStep({
    pMkt: p0,
    deltaEta: deltaEtaConv,
    outcome: 'PENDING',
  });

  const nowIso = new Date(nowUtcMs).toISOString();
  const targetWindowStart = new Date(nowUtcMs + 5 * 60_000).toISOString();
  const targetWindowEnd = new Date(
    nowUtcMs + dtDays * 86_400_000,
  ).toISOString();

  return {
    ok: true,
    schemaVersion: 'oliv.phase3b2.h3_convergence.v1',
    engineId: 'EXPERIMENTAL_H3_CONVERGENCE',
    epistemicBadge: EPISTEMIC_BADGES.EXPERIMENTAL_OPT_IN,
    sealedEnginesUntouched: true,
    target: {
      label:
        label ||
        `H3 Cell ${h3.res4} (${cleanLat.toFixed(4)}, ${cleanLon.toFixed(4)})`,
      lat: Math.round(cleanLat * 1e5) / 1e5,
      lon: Math.round(cleanLon * 1e5) / 1e5,
      h3Res4: h3.res4,
      h3Res7: h3.res7,
      kRing2CellCount: ring2Set.size,
    },
    poissonNull: {
      lambda0PerDay: round6(lambda0),
      windowDays: dtDays,
      formula: 'p_0 = clamp(1 - exp(-lambda_0 * dt), 0.005, 0.995)',
      p0: villeStep.pMkt,
      deltaEtaConv: villeStep.deltaEta,
      pModel: villeStep.pModel,
      lrWin: villeStep.lrWin,
      lrLoss: villeStep.lrLoss,
      expectedLrUnderH0: villeStep.expectedLrUnderH0,
    },
    components: {
      provenanceWeightedPhysicalEta: round6(provenanceWeightedPhysical),
      qnhDeltaHpa: qnhVal,
      qnhEta: round6(qnhEta),
      eng07CsepNearCell: nearCsepCell
        ? {
            cellKey: nearCsepCell.cellKey,
            regionName: nearCsepCell.regionName,
            tier: nearCsepCell.tier,
            eta: eng07Eta,
          }
        : null,
      eng08BartelsStatus: eng08Status,
      eng08Eta,
      temporalEta: round6(temporalEta),
      activeDomains: [...activeDomainSet].sort(),
      matchedCofactors,
      nearbyArchiveCount: archiveJoin.matches.length,
    },
    simulacrumContext: {
      forwardYear: Number(forwardYear) || 2040,
      baktunOct2046Julian: baktun.segment2.julianEndYear,
      baktunOct2046Tropical: baktun.segment2.tropicalEndYear,
      holoflectiveDeltaHit,
      wavePermutationNull: wave.permutationNull,
      ophisYearTopHit: ophisYearEval.topHits?.[0] || null,
    },
    scriptoriumProposal: {
      engineId: 'EXPERIMENTAL_OPT_IN',
      domainKind: 'H3_CONVERGENCE',
      windowDays: dtDays,
      targetLabel: `H3 Convergence ${label || h3.res4} (${dtDays}d, p0=${villeStep.pMkt} -> p=${villeStep.pModel})`,
      createdAt: nowIso,
      targetWindowStart,
      targetWindowEnd,
      pMkt: villeStep.pMkt,
      deltaEta: villeStep.deltaEta,
      killCriterion: `Poisson-Null E_H0[LR]=1.0 · lambda0=${lambda0}/d · Ville M_t <= 0.05 quarantine`,
    },
  };
}
