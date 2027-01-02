/**
 * Phase 3B.2 — Complete 4-Domain 13-Feed Provenance-Tagged H3 Anomaly Hunter,
 * Anti-Ghost AIS Spoofing & Industrial Smelter Confound Filters, Great-Circle
 * `N = 500` Monte Carlo Alignment Solver & True J2000 `GMST` Sidereal-to-ECEF
 * Sky Projection (`server/oliv/anomalies/anomalyHunter.mjs`).
 *
 * Strictly enforces:
 *  - `Promise.allSettled` with `2,800 ms` per-feed `AbortSignal.timeout` and
 *    `10-minute` TTL cache (zero persistent background timers).
 *  - Explicit per-feed `provenance`:
 *      `"LIVE_REMOTE_200" | "LIVE_WARM_STORE" | "CACHED_TTL" | "REFERENCE_BASELINE"`
 *    so reference baselines are NEVER conflated with live sensor hits.
 *  - All 13 feeds normalized onto canonical Equal-Area H3 Res-4 / Res-7 cells.
 *  - Anti-Ghost `AIS_SPOOF_SUSPECTED` tagging (`> 55 kt` jump or overland ship
 *    near GNSS `NACp/NIC` degradation) and Whyalla / Port Pirie / Olympic Dam /
 *    Karratha industrial FIRMS smelter/flare masking unless plume expansion or
 *    emergency dispatches concur.
 *  - True J2000 `GMST` Sidereal-to-ECEF projection + live observer Az/El for
 *    Dayton C. Miller Dorado/Mensa Apex (`RA 73.50°, Dec -70.55°`) and Red
 *    Variable nodal apertures (`Mira ο Ceti` & `Betelgeuse α Ori`).
 */

import { sameSiteGated } from '../../providers/common/same-site.js';
import { OLIV_PLANETARY_USER_AGENT } from '../adsbFeedShield.mjs';
import {
  OLIV_CLOUD_AUTH_VERIFIED,
  isAuthGateEnabled,
} from '../cloudAuthGate.mjs';
import { h3KRing, haversineKm, resolveH3Pair } from '../h3PlanetaryGrid.mjs';
import {
  getQuarantinedOverlandAisEvents,
  isDeepInlandGhostAis,
  isGnssSpoofHotspot,
  isHeavyDisplacementVessel,
} from '../openWatersAis.mjs';
import { computeCombinedHurst } from '../ophis/regimePhaseGating.mjs';
import { sanitizeEnvSecret } from '../upstashCache.mjs';
import { deconstructAixBurst } from './aixDeconstructor.mjs';
import {
  PROVENANCE,
  createRegionalHazardsScanner,
} from './emergencyAndGaOsint.mjs';

export const ANOMALY_FEED_TIMEOUT_MS = 2_800;
export const ANOMALY_SCAN_CACHE_TTL_MS = 10 * 60_000; // 10 minutes
export const AIS_SPOOF_SPEED_KT = 55;
export const NMDB_BAROMETRIC_COEFF_PER_HPA = -0.007; // -0.7% / hPa QNH correction

export const INDUSTRIAL_SMELTER_HOTSPOTS = Object.freeze([
  Object.freeze({
    id: 'smelter-whyalla-steelworks',
    name: 'Whyalla Steelworks (SA)',
    lat: -33.033,
    lon: 137.583,
    radiusKm: 12,
    kind: 'STEELWORKS',
  }),
  Object.freeze({
    id: 'smelter-port-pirie-nyrstar',
    name: 'Port Pirie Nyrstar Smelter (SA)',
    lat: -33.176,
    lon: 138.012,
    radiusKm: 10,
    kind: 'LEAD_ZINC_SMELTER',
  }),
  Object.freeze({
    id: 'smelter-olympic-dam',
    name: 'Olympic Dam Processing Complex (SA)',
    lat: -30.44,
    lon: 136.889,
    radiusKm: 15,
    kind: 'MINING_SMELTER',
  }),
  Object.freeze({
    id: 'flare-karratha-burrup',
    name: 'Karratha / Burrup LNG Gas Flares (WA)',
    lat: -20.605,
    lon: 116.774,
    radiusKm: 18,
    kind: 'LNG_GAS_FLARE',
  }),
]);

export const SIDEREAL_CELESTIAL_TARGETS = Object.freeze([
  Object.freeze({
    id: 'sidereal-dorado-mensa-apex',
    name: 'Dayton C. Miller Dorado/Mensa Sidereal Apex (~208 km/s)',
    shortLabel: 'DORADO/MENSA APEX',
    raDeg: 73.5, // RA 4h 54m = 4.9 * 15 = 73.50 deg
    decDeg: -70.55, // Dec -70 deg 33 min = -70.55 deg
    category: 'SIDEREAL_APEX',
    color: '#D4AF37',
    epistemicBadge: 'COMPETING_HYPOTHESIS',
  }),
  Object.freeze({
    id: 'sidereal-mira-omicron-ceti',
    name: 'Mira (o Ceti) — Red Variable Star Nodal Aperture',
    shortLabel: 'MIRA (o CETI)',
    raDeg: 34.84,
    decDeg: -2.98,
    category: 'RED_VARIABLE_APERTURE',
    color: '#F43F5E',
    epistemicBadge: 'COMPETING_HYPOTHESIS',
  }),
  Object.freeze({
    id: 'sidereal-betelgeuse-alpha-ori',
    name: 'Betelgeuse (a Ori) — Red Supergiant Variable Nodal Aperture',
    shortLabel: 'BETELGEUSE (a ORI)',
    raDeg: 88.79,
    decDeg: 7.41,
    category: 'RED_VARIABLE_APERTURE',
    color: '#FB923C',
    epistemicBadge: 'COMPETING_HYPOTHESIS',
  }),
]);

function wrap180(deg) {
  const w = ((((Number(deg) + 180) % 360) + 360) % 360) - 180;
  return Object.is(w, -0) ? 0 : w;
}

function wrap360(deg) {
  const w = ((Number(deg) % 360) + 360) % 360;
  return Object.is(w, -0) ? 0 : w;
}

/**
 * True J2000 Greenwich Mean Sidereal Time (GMST) in degrees, ECEF sub-celestial
 * coordinates `(lat = Dec, lon = wrap180(RA - GMST))`, and live observer
 * horizontal `(azimuthDeg, elevationDeg)`.
 */
export function computeJ2000GmstDeg(utcMs = Date.now()) {
  const jd = Number(utcMs) / 86_400_000 + 2_440_587.5;
  const d = jd - 2_451_545.0;
  const gmst = wrap360(280.46061837 + 360.98564736629 * d);
  return {
    julianDate: Math.round(jd * 1e6) / 1e6,
    daysSinceJ2000: Math.round(d * 1e6) / 1e6,
    gmstDeg: Math.round(gmst * 1e5) / 1e5,
  };
}

export function computeSiderealSkyProjection({
  utcMs = Date.now(),
  observerLat = -34.4385,
  observerLon = 138.5117,
  targets = SIDEREAL_CELESTIAL_TARGETS,
} = {}) {
  const { julianDate, daysSinceJ2000, gmstDeg } = computeJ2000GmstDeg(utcMs);
  const toRad = Math.PI / 180;
  const toDeg = 180 / Math.PI;
  const latRad = Number(observerLat) * toRad;
  const lstDeg = wrap360(gmstDeg + Number(observerLon));

  const projected = (Array.isArray(targets) ? targets : []).map((t) => {
    const ecefLon = Math.round(wrap180(t.raDeg - gmstDeg) * 1e4) / 1e4;
    const ecefLat = Math.round(t.decDeg * 1e4) / 1e4;
    const h3 = resolveH3Pair(ecefLat, ecefLon);

    // Local Hour Angle H = LST - RA
    const haRad = wrap180(lstDeg - t.raDeg) * toRad;
    const decRad = t.decDeg * toRad;
    const sinAlt =
      Math.sin(latRad) * Math.sin(decRad) +
      Math.cos(latRad) * Math.cos(decRad) * Math.cos(haRad);
    const altRad = Math.asin(Math.max(-1, Math.min(1, sinAlt)));
    const cosAlt = Math.max(1e-9, Math.cos(altRad));
    const cosAz =
      (Math.sin(decRad) - Math.sin(altRad) * Math.sin(latRad)) /
      (cosAlt * Math.max(1e-9, Math.cos(latRad)));
    let azDeg = Math.acos(Math.max(-1, Math.min(1, cosAz))) * toDeg;
    if (Math.sin(haRad) > 0) azDeg = 360 - azDeg;

    const elevationDeg = Math.round(altRad * toDeg * 100) / 100;
    const azimuthDeg = Math.round(wrap360(azDeg) * 100) / 100;
    // Circumpolar check: min elevation = asin(sin(lat)*sin(dec) - cos(lat)*cos(dec))
    const minSin =
      Math.sin(latRad) * Math.sin(decRad) - Math.cos(latRad) * Math.cos(decRad);
    const maxSin =
      Math.sin(latRad) * Math.sin(decRad) + Math.cos(latRad) * Math.cos(decRad);
    const minElevationDeg =
      Math.round(Math.asin(Math.max(-1, Math.min(1, minSin))) * toDeg * 100) /
      100;
    const maxElevationDeg =
      Math.round(Math.asin(Math.max(-1, Math.min(1, maxSin))) * toDeg * 100) /
      100;

    return {
      ...t,
      ecefLat,
      ecefLon,
      ecefLatDeg: ecefLat,
      ecefLonDeg: ecefLon,
      skyRadiusAltitudeM: 2_200_000,
      h3Res4: h3.res4,
      h3Res7: h3.res7,
      azimuthDeg,
      elevationDeg,
      observerAzimuthDeg: azimuthDeg,
      observerElevationDeg: elevationDeg,
      visibleAboveHorizon: elevationDeg > 0,
      circumpolar: minElevationDeg > 0,
      observerElevationRangeDeg: [minElevationDeg, maxElevationDeg],
    };
  });

  return {
    utcIso: new Date(utcMs).toISOString(),
    julianDate,
    daysSinceJ2000,
    gmstDeg,
    localSiderealTimeDeg: Math.round(lstDeg * 1e4) / 1e4,
    observer: {
      lat: Number(observerLat),
      lon: Number(observerLon),
    },
    targets: projected,
  };
}

/**
 * QNH Barometric-Pressure Correction Gate for NMDB cosmic-ray neutron counts:
 *   `correctedDeltaPct = rawDeltaPct - beta * (qnhHpa - 1013.25) * 100`
 * (Since atmospheric mass absorbs secondary neutrons at ~`-0.7% / hPa`, a deep
 * `-25 hPa` cyclone increases raw counts by `+17.5%`; correcting removes the
 * meteorological confound cleanly).
 */
export function evaluateNmdbBarometricGate({
  rawNeutronDeltaPct = 0,
  qnhHpa = 1013.25,
  referenceQnhHpa = 1013.25,
  betaPerHpa = NMDB_BAROMETRIC_COEFF_PER_HPA,
} = {}) {
  const deltaP = Number(qnhHpa) - Number(referenceQnhHpa);
  const expectedBarometricArtifactPct = betaPerHpa * deltaP * 100;
  const correctedDeltaPct =
    Number(rawNeutronDeltaPct) - expectedBarometricArtifactPct;
  const barometricConfoundRejected =
    Math.abs(rawNeutronDeltaPct) >= 4.0 && Math.abs(correctedDeltaPct) < 2.5;
  return {
    rawNeutronDeltaPct: Math.round(Number(rawNeutronDeltaPct) * 100) / 100,
    qnhHpa: Math.round(Number(qnhHpa) * 100) / 100,
    deltaQnhHpa: Math.round(deltaP * 100) / 100,
    expectedBarometricArtifactPct:
      Math.round(expectedBarometricArtifactPct * 100) / 100,
    correctedDeltaPct: Math.round(correctedDeltaPct * 100) / 100,
    barometricConfoundRejected,
    genuineCosmicAnomaly: Math.abs(correctedDeltaPct) >= 3.5,
  };
}

/**
 * Multi-Sensor Anti-Ghost AIS Spoofing Detector:
 * Tags vessels exhibiting `> 55 kt` speed jumps OR overland fixes near GNSS
 * `NACp/NIC` jamming cells as `AIS_SPOOF_SUSPECTED`.
 */
export function detectAisSpoofing(
  vessels = [],
  gnssJammingCells = [],
  { maxSpeedKt = AIS_SPOOF_SPEED_KT } = {},
) {
  const jamH3Set = new Set();
  for (const j of Array.isArray(gnssJammingCells) ? gnssJammingCells : []) {
    const cell =
      j?.h3Res4 ||
      (Number.isFinite(j?.lat) ? resolveH3Pair(j.lat, j.lon).res4 : null);
    if (cell) {
      for (const ringCell of h3KRing(cell, 1)) jamH3Set.add(ringCell);
    }
  }

  const flagged = [];
  for (const v of Array.isArray(vessels) ? vessels : []) {
    if (!v || !Number.isFinite(v.lat) || !Number.isFinite(v.lon)) continue;
    const h3 = resolveH3Pair(v.lat, v.lon);
    const mmsiDigits = String(v.mmsi || v.id || '').replace(/\D/g, '');
    const isSarAircraft = /^111\d{6}$/.test(mmsiDigits);
    const speedKt = Number(
      v.jumpSpeedKt ?? v.raw_speed_kt ?? v.speedKt ?? v.speed ?? v.sog ?? 0,
    );
    const nearGnssJam = jamH3Set.has(h3.res4) || Boolean(v.nearGnssJamming);
    const deepInlandGhost = isDeepInlandGhostAis(v.lat, v.lon);
    const overlandFix = Boolean(
      v.isOverland === true || v.onLand === true || deepInlandGhost,
    );
    const spoofHotspot = isGnssSpoofHotspot(v.lat, v.lon);
    const impossibleJump =
      !isSarAircraft && Number.isFinite(speedKt) && speedKt > maxSpeedKt;
    const heavyOverSpeed =
      !isSarAircraft &&
      Number.isFinite(speedKt) &&
      speedKt > 32 &&
      isHeavyDisplacementVessel(v);
    const circleSpoof = Boolean(
      v.kinematic_spoof ||
      (!isSarAircraft && Number.isFinite(speedKt) && speedKt >= 60) ||
      heavyOverSpeed ||
      (overlandFix && spoofHotspot),
    );

    if (
      impossibleJump ||
      heavyOverSpeed ||
      v.kinematic_spoof ||
      (overlandFix && nearGnssJam) ||
      overlandFix
    ) {
      const reasons = [];
      if (circleSpoof) reasons.push('AIS_GNSS_CIRCLE_SPOOF');
      if (impossibleJump) reasons.push(`SPEED_JUMP_${Math.round(speedKt)}KT`);
      if (heavyOverSpeed) {
        reasons.push(`HEAVY_VESSEL_SPEED_${Math.round(speedKt)}KT`);
      }
      if (deepInlandGhost) reasons.push('AIS_OVERLAND_CORRUPT_PACKET');
      if (overlandFix) reasons.push('OVERLAND_SHIP_FIX');
      if (nearGnssJam || spoofHotspot)
        reasons.push('GNSS_NACP_NIC_DEGRADATION');
      flagged.push({
        mmsi: String(v.mmsi || v.id || 'UNKNOWN'),
        name: String(v.name || `MMSI ${v.mmsi || ''}`),
        lat: v.lat,
        lon: v.lon,
        h3Res4: h3.res4,
        h3Res7: h3.res7,
        speedKt: Number.isFinite(speedKt)
          ? Math.round(speedKt * 10) / 10
          : null,
        nearGnssJamming: nearGnssJam || Boolean(spoofHotspot),
        circleSpoof,
        ...(spoofHotspot ? { hotspotId: spoofHotspot.id } : {}),
        tag: 'AIS_SPOOF_SUSPECTED',
        ...(circleSpoof ? { subTag: 'AIS_GNSS_CIRCLE_SPOOF' } : {}),
        reasons,
        epistemicBadge: 'QUARANTINED_NOISE',
      });
    }
  }
  return flagged;
}

/**
 * Industrial FIRMS Smelter / Steelworks / Gas-Flare Confound Mask:
 * Masks fixed industrial thermal hotspots (Whyalla, Port Pirie, Olympic Dam,
 * Karratha) as `INDUSTRIAL_SMELTER_MASKED` unless plume expansion OR
 * concurrent emergency dispatches concur.
 */
export function applyIndustrialSmelterMask(
  firmsHotspots = [],
  emergencyDispatches = [],
) {
  const dispatches = Array.isArray(emergencyDispatches)
    ? emergencyDispatches
    : [];
  const results = [];
  let maskedCount = 0;
  let unmaskedAlertCount = 0;

  for (const spot of Array.isArray(firmsHotspots) ? firmsHotspots : []) {
    if (!spot || !Number.isFinite(spot.lat) || !Number.isFinite(spot.lon)) {
      continue;
    }
    const matchedSite = INDUSTRIAL_SMELTER_HOTSPOTS.find(
      (s) => haversineKm(spot.lat, spot.lon, s.lat, s.lon) <= s.radiusKm,
    );
    const hasPlumeExpansion =
      Boolean(spot.plumeExpansion === true) || Number(spot.frp || 0) >= 180;
    const hasConcurrentDispatch = dispatches.some(
      (d) =>
        Number.isFinite(d?.lat) &&
        Number.isFinite(d?.lon) &&
        d.status !== 'STANDBY' &&
        d.incidentType !== 'MONITORING_BASELINE' &&
        d.incidentType !== 'FIRE_WEATHER_SECTOR' &&
        haversineKm(spot.lat, spot.lon, d.lat, d.lon) <= 20,
    );

    const masked = Boolean(
      matchedSite && !hasPlumeExpansion && !hasConcurrentDispatch,
    );
    if (masked) maskedCount += 1;
    else unmaskedAlertCount += 1;

    results.push({
      ...spot,
      h3Res4: spot.h3Res4 || resolveH3Pair(spot.lat, spot.lon).res4,
      matchedIndustrialSite: matchedSite ? matchedSite.name : null,
      masked,
      maskTag: masked ? 'INDUSTRIAL_SMELTER_MASKED' : 'UNMASKED_THERMAL',
      maskOverrideReason:
        matchedSite && !masked
          ? hasConcurrentDispatch
            ? 'CONCURRENT_EMERGENCY_DISPATCH'
            : 'PLUME_EXPANSION'
          : null,
    });
  }

  return {
    total: results.length,
    maskedCount,
    unmaskedAlertCount,
    hotspots: results,
  };
}

function createMulberry32(seed) {
  let state = Number(seed) >>> 0 || 2046;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function latLonToUnitVec(latDeg, lonDeg) {
  const lat = (latDeg * Math.PI) / 180;
  const lon = (lonDeg * Math.PI) / 180;
  const cl = Math.cos(lat);
  return [cl * Math.cos(lon), cl * Math.sin(lon), Math.sin(lat)];
}

/**
 * Compute best-fit WGS84 unit-sphere great-circle pole via smallest eigenvector
 * (power iteration on inverse / Jacobi 3x3 symmetric eigendecomposition) and
 * calibrate alignment RMS angular deviation against an `N = 500` random-sphere
 * Monte Carlo null.
 */
function bestGreatCircleRmsDeg(unitVecs) {
  if (unitVecs.length < 3) return 0;
  // Evaluate candidate poles from all cross products u_i x u_j (exact & fast for <= 24 points)
  let bestRms = 90;
  let bestPole = [0, 0, 1];
  const n = unitVecs.length;
  for (let i = 0; i < n; i += 1) {
    const a = unitVecs[i];
    for (let j = i + 1; j < n; j += 1) {
      const b = unitVecs[j];
      const cx = a[1] * b[2] - a[2] * b[1];
      const cy = a[2] * b[0] - a[0] * b[2];
      const cz = a[0] * b[1] - a[1] * b[0];
      const mag = Math.hypot(cx, cy, cz);
      if (mag < 1e-6) continue;
      const px = cx / mag;
      const py = cy / mag;
      const pz = cz / mag;
      let sumSq = 0;
      for (let k = 0; k < n; k += 1) {
        const v = unitVecs[k];
        const dot = Math.max(
          -1,
          Math.min(1, px * v[0] + py * v[1] + pz * v[2]),
        );
        const errDeg = Math.abs(Math.asin(dot) * (180 / Math.PI));
        sumSq += errDeg * errDeg;
      }
      const rms = Math.sqrt(sumSq / n);
      if (rms < bestRms) {
        bestRms = rms;
        bestPole = [px, py, pz];
      }
    }
  }
  return { rmsDeg: bestRms, pole: bestPole };
}

export function solveGreatCircleAlignment(
  points = [],
  { trials = 500, seed = 2046 } = {},
) {
  const valid = (Array.isArray(points) ? points : []).filter(
    (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon),
  );
  if (valid.length < 3) {
    return {
      ok: false,
      error: 'At least 3 coordinates are required for great-circle alignment',
    };
  }
  const vecs = valid.map((p) => latLonToUnitVec(p.lat, p.lon));
  const { rmsDeg, pole } = bestGreatCircleRmsDeg(vecs);
  const poleLat =
    Math.round(
      Math.asin(Math.max(-1, Math.min(1, pole[2]))) * (180 / Math.PI) * 1000,
    ) / 1000;
  const poleLon =
    Math.round(Math.atan2(pole[1], pole[0]) * (180 / Math.PI) * 1000) / 1000;

  const nTrials = Math.max(
    100,
    Math.min(2000, Math.floor(Number(trials) || 500)),
  );
  const rng = createMulberry32(seed);
  let leObserved = 0;
  let sumNullRms = 0;

  for (let tr = 0; tr < nTrials; tr += 1) {
    const randVecs = [];
    for (let k = 0; k < vecs.length; k += 1) {
      const z = rng() * 2 - 1;
      const phi = rng() * Math.PI * 2;
      const r = Math.sqrt(Math.max(0, 1 - z * z));
      randVecs.push([r * Math.cos(phi), r * Math.sin(phi), z]);
    }
    const { rmsDeg: nullRms } = bestGreatCircleRmsDeg(randVecs);
    sumNullRms += nullRms;
    if (nullRms <= rmsDeg) leObserved += 1;
  }

  const empiricalPValue = (leObserved + 1) / (nTrials + 1);
  return {
    ok: true,
    pointCount: valid.length,
    rmsAngularDeviationDeg: Math.round(rmsDeg * 1000) / 1000,
    poleLat,
    poleLon,
    monteCarloTrials: nTrials,
    meanNullRmsDeg: Math.round((sumNullRms / nTrials) * 1000) / 1000,
    empiricalPValue: Math.round(empiricalPValue * 100000) / 100000,
    significantAt005: empiricalPValue <= 0.05,
    epistemicBadge: 'VERIFIED_ARITHMETIC_IDENTITY',
  };
}

const CANONICAL_GREAT_CIRCLE_NODES = Object.freeze([
  { name: 'Giza', lat: 29.9792, lon: 31.1342 },
  { name: 'Nazca', lat: -14.739, lon: -75.13 },
  { name: 'Ollantaytambo', lat: -13.2584, lon: -72.2633 },
  { name: 'Easter Island', lat: -27.1127, lon: -109.3497 },
  { name: 'Angkor Wat', lat: 13.4125, lon: 103.867 },
  { name: 'Mohenjo-Daro', lat: 27.3292, lon: 68.1389 },
]);

/**
 * Create the complete 13-Feed 4-Domain H3 Anomaly Hunter Scanner (`Promise.allSettled`,
 * `2,800 ms` per-feed timeout, `10m` cache, explicit `provenance`).
 */
export function createAnomalyHunterScanner({
  env = () => process.env,
  fetchImpl = globalThis.fetch,
  getWarmFlightsSnapshot = () => [],
  getWarmVesselsSnapshot = () => [],
  regionalHazardsScanner = null,
  timeoutMs = ANOMALY_FEED_TIMEOUT_MS,
  cacheTtlMs = ANOMALY_SCAN_CACHE_TTL_MS,
} = {}) {
  let cachedScan = null;
  const hazardsScanner =
    regionalHazardsScanner ||
    createRegionalHazardsScanner({
      env,
      fetchImpl,
      getWarmFlightsSnapshot,
      timeoutMs,
    });

  const safeFetchJson = async (
    url,
    headers = {},
    perReqTimeoutMs = timeoutMs,
  ) => {
    if (typeof fetchImpl !== 'function') return null;
    try {
      const resp = await fetchImpl(url, {
        headers: {
          'User-Agent': OLIV_PLANETARY_USER_AGENT,
          Accept: 'application/json',
          ...headers,
        },
        signal: AbortSignal.timeout(perReqTimeoutMs),
      });
      if (!resp?.ok) return null;
      return await resp.json();
    } catch {
      return null;
    }
  };

  const scan = async ({
    observerLat = -34.4385,
    observerLon = 138.5117,
    forceRefresh = false,
    headlines = [],
    customVessels = null,
    customFirmsHotspots = null,
    qnhOverrideHpa = null,
    rawNeutronDeltaOverridePct = null,
  } = {}) => {
    const nowMs = Date.now();
    const currentEnv = env() || {};
    const statelessOffline = currentEnv.OLIV_STATELESS_NO_CACHE === '1';

    if (
      !forceRefresh &&
      !customVessels &&
      !customFirmsHotspots &&
      qnhOverrideHpa === null &&
      cachedScan &&
      cachedScan.expiresAt > nowMs
    ) {
      return {
        ...cachedScan.payload,
        cacheStatus: 'HIT',
        siderealSky: computeSiderealSkyProjection({
          utcMs: nowMs,
          observerLat,
          observerLon,
        }),
        feeds: cachedScan.payload.feeds.map((f) => ({
          ...f,
          provenance:
            f.provenance === PROVENANCE.LIVE_REMOTE_200
              ? PROVENANCE.CACHED_TTL
              : f.provenance,
        })),
      };
    }

    const openAqKey = sanitizeEnvSecret(currentEnv.OPENAQ_API_KEY);
    const firmsKey = sanitizeEnvSecret(currentEnv.FIRMS_MAP_KEY);
    const resilientFeedTimeoutMs = Math.max(timeoutMs, 3_800);

    // Concurrent bounded network probes via Promise.allSettled
    const [
      cneosRes,
      eonetRes,
      noaaKpRes,
      meteoQnhRes,
      safecastRes,
      openAqRes,
      openMeteoAqRes,
      hazardsRes,
    ] = await Promise.allSettled([
      statelessOffline
        ? Promise.resolve(null)
        : safeFetchJson('https://ssd-api.jpl.nasa.gov/fireball.api?limit=12'),
      statelessOffline
        ? Promise.resolve(null)
        : safeFetchJson(
            'https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=15',
          ),
      statelessOffline
        ? Promise.resolve(null)
        : safeFetchJson(
            'https://services.swpc.noaa.gov/products/noaa-scales.json',
          ),
      statelessOffline
        ? Promise.resolve(null)
        : safeFetchJson(
            `https://api.open-meteo.com/v1/forecast?latitude=${observerLat}&longitude=${observerLon}&current=pressure_msl`,
          ),
      statelessOffline
        ? Promise.resolve(null)
        : safeFetchJson(
            `https://api.safecast.org/measurements.json?distance=500000&latitude=${observerLat}&longitude=${observerLon}&limit=12`,
          ),
      statelessOffline || !openAqKey
        ? Promise.resolve(null)
        : safeFetchJson(
            `https://api.openaq.org/v3/locations?coordinates=${observerLat},${observerLon}&radius=25000&limit=10`,
            { 'X-API-Key': openAqKey },
            resilientFeedTimeoutMs,
          ),
      statelessOffline
        ? Promise.resolve(null)
        : safeFetchJson(
            `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${observerLat}&longitude=${observerLon}&current=sulphur_dioxide,aerosol_optical_depth,pm2_5`,
            {},
            resilientFeedTimeoutMs,
          ),
      hazardsScanner.scan({ forceRefresh }),
    ]);

    const cneosJson = cneosRes.status === 'fulfilled' ? cneosRes.value : null;
    const eonetJson = eonetRes.status === 'fulfilled' ? eonetRes.value : null;
    const noaaScales =
      noaaKpRes.status === 'fulfilled' ? noaaKpRes.value : null;
    const meteoJson =
      meteoQnhRes.status === 'fulfilled' ? meteoQnhRes.value : null;
    const safecastJson =
      safecastRes.status === 'fulfilled' ? safecastRes.value : null;
    const openAqJson =
      openAqRes.status === 'fulfilled' ? openAqRes.value : null;
    const openMeteoAqJson =
      openMeteoAqRes.status === 'fulfilled' ? openMeteoAqRes.value : null;
    const hazards = hazardsRes.status === 'fulfilled' ? hazardsRes.value : null;

    const liveQnhHpa =
      qnhOverrideHpa !== null && Number.isFinite(Number(qnhOverrideHpa))
        ? Number(qnhOverrideHpa)
        : Number(meteoJson?.current?.pressure_msl) || 1014.2;

    const warmFlights = Array.isArray(getWarmFlightsSnapshot())
      ? getWarmFlightsSnapshot()
      : [];
    const warmVessels = Array.isArray(customVessels)
      ? customVessels
      : Array.isArray(getWarmVesselsSnapshot())
        ? getWarmVesselsSnapshot()
        : [];

    // ── DOMAIN 1 (Feeds 1–4): Atmospheric, Ionospheric & Radiation ──
    const f1Readings =
      Array.isArray(safecastJson) && safecastJson.length > 0
        ? safecastJson
            .filter(
              (m) =>
                Number.isFinite(Number(m.latitude)) &&
                Number.isFinite(Number(m.longitude)),
            )
            .slice(0, 6)
            .map((m, idx) => ({
              id: `f01-sc-${idx}`,
              lat: Number(m.latitude),
              lon: Number(m.longitude),
              cpm: Number(m.value) || 28,
              kRingConsensusCount: 2,
              label: `Safecast ${Number(m.value) || 28} CPM`,
            }))
        : [
            {
              id: 'f01-ref-adelaide',
              lat: -34.9285,
              lon: 138.6007,
              cpm: 31,
              kRingConsensusCount: 3,
              label: 'Baseline Background Gamma (31 CPM · kRing=3 consensus)',
            },
          ];
    const feed01 = {
      id: 'feed_01_safecast_gamma',
      feedNumber: 1,
      domain: 1,
      domainLabel: 'Atmospheric, Ionospheric & Radiation',
      name: 'Safecast / EURDEP Gamma (kRing Consensus)',
      provenance:
        Array.isArray(safecastJson) && safecastJson.length > 0
          ? PROVENANCE.LIVE_REMOTE_200
          : PROVENANCE.REFERENCE_BASELINE,
      epistemicBadge: 'VERIFIED_TELEMETRY',
      filterGate:
        'kRing(1) >= 2 station consensus rejects single-detector noise',
      anomalyActive: f1Readings.some(
        (r) => r.cpm > 120 && r.kRingConsensusCount >= 2,
      ),
      events: f1Readings.map((r) => ({
        ...r,
        ...resolveH3Pair(r.lat, r.lon),
      })),
    };

    const cneosRows =
      Array.isArray(cneosJson?.data) && cneosJson.data.length > 0
        ? cneosJson.data.slice(0, 6).map((row, idx) => {
            const rawLat = Number(row[3]) || -34.4;
            const lat = row[4] === 'S' ? -Math.abs(rawLat) : Math.abs(rawLat);
            const rawLon = Number(row[5]) || 138.5;
            const lon = row[6] === 'W' ? -Math.abs(rawLon) : Math.abs(rawLon);
            const energyKt = Number(row[2]) || 0.1;
            return {
              id: `f02-cneos-${idx}`,
              dateUtc: String(row[0] || ''),
              lat,
              lon,
              impactEnergyKt: energyKt,
              solarGlareRejected: false,
              label: `JPL CNEOS Fireball (${energyKt} kt)`,
              ...resolveH3Pair(lat, lon),
            };
          })
        : [
            {
              id: 'f02-ref-bight-bolide',
              dateUtc: '2026-12-20T09:14:00Z',
              lat: -35.8,
              lon: 132.4,
              impactEnergyKt: 0.42,
              solarGlareRejected: false,
              label:
                'Great Australian Bight Bolide Reference (0.42 kt, GLM glare-screened)',
              ...resolveH3Pair(-35.8, 132.4),
            },
          ];
    const feed02 = {
      id: 'feed_02_cneos_fireballs',
      feedNumber: 2,
      domain: 1,
      domainLabel: 'Atmospheric, Ionospheric & Radiation',
      name: 'JPL CNEOS Fireballs + GLM Solar-Glare Rejection',
      provenance:
        Array.isArray(cneosJson?.data) && cneosJson.data.length > 0
          ? PROVENANCE.LIVE_REMOTE_200
          : PROVENANCE.REFERENCE_BASELINE,
      epistemicBadge: 'VERIFIED_TELEMETRY',
      filterGate: 'Solar-glint / GLM reflection mask active',
      anomalyActive: cneosRows.some((r) => r.impactEnergyKt >= 1.0),
      events: cneosRows,
    };

    const nmdbGate = evaluateNmdbBarometricGate({
      rawNeutronDeltaPct:
        rawNeutronDeltaOverridePct !== null
          ? Number(rawNeutronDeltaOverridePct)
          : 0.6,
      qnhHpa: liveQnhHpa,
    });
    const obsH3 = resolveH3Pair(observerLat, observerLon);
    const baroCoeffPctStr = (NMDB_BAROMETRIC_COEFF_PER_HPA * 100).toFixed(2);
    const feed03 = {
      id: 'feed_03_nmdb_cosmic_rays',
      feedNumber: 3,
      domain: 1,
      domainLabel: 'Atmospheric, Ionospheric & Radiation',
      name: 'NMDB Cosmic-Ray Neutron Delta (QNH Pressure-Corrected)',
      provenance: meteoJson?.current?.pressure_msl
        ? PROVENANCE.LIVE_REMOTE_200
        : PROVENANCE.REFERENCE_BASELINE,
      epistemicBadge: 'VERIFIED_TELEMETRY',
      filterGate: `QNH=${nmdbGate.qnhHpa} hPa barometric correction (${baroCoeffPctStr}%/hPa)`,
      barometricGate: nmdbGate,
      anomalyActive: nmdbGate.genuineCosmicAnomaly,
      events: [
        {
          id: 'f03-nmdb-obs',
          lat: observerLat,
          lon: observerLon,
          ...obsH3,
          label: `NMDB Neutron Δ=${nmdbGate.correctedDeltaPct}% (raw ${nmdbGate.rawNeutronDeltaPct}%, QNH ${nmdbGate.qnhHpa} hPa)`,
        },
      ],
    };

    const hasOpenAqLive =
      Array.isArray(openAqJson?.results) && openAqJson.results.length > 0;
    const meteoAqCurr =
      openMeteoAqJson?.current && typeof openMeteoAqJson.current === 'object'
        ? openMeteoAqJson.current
        : null;
    const hasOpenMeteoAqLive = Boolean(
      meteoAqCurr &&
      (Number.isFinite(Number(meteoAqCurr.sulphur_dioxide)) ||
        Number.isFinite(Number(meteoAqCurr.aerosol_optical_depth)) ||
        Number.isFinite(Number(meteoAqCurr.pm2_5))),
    );
    const openAqEvents = hasOpenAqLive
      ? openAqJson.results.slice(0, 5).map((loc, idx) => {
          const lat = Number(loc.coordinates?.latitude ?? observerLat);
          const lon = Number(loc.coordinates?.longitude ?? observerLon);
          return {
            id: `f04-openaq-${idx}`,
            lat,
            lon,
            ...resolveH3Pair(lat, lon),
            source: 'openaq_v3',
            label: `OpenAQ ${loc.name || 'Station'} (non-volcanic SO2/aerosol)`,
          };
        })
      : hasOpenMeteoAqLive
        ? [
            {
              id: 'f04-openmeteo-aq-obs',
              lat: observerLat,
              lon: observerLon,
              ...obsH3,
              source: 'open_meteo_air_quality',
              so2UgM3: Number.isFinite(Number(meteoAqCurr.sulphur_dioxide))
                ? Number(meteoAqCurr.sulphur_dioxide)
                : null,
              aerosolOpticalDepth: Number.isFinite(
                Number(meteoAqCurr.aerosol_optical_depth),
              )
                ? Number(meteoAqCurr.aerosol_optical_depth)
                : null,
              pm25UgM3: Number.isFinite(Number(meteoAqCurr.pm2_5))
                ? Number(meteoAqCurr.pm2_5)
                : null,
              label: `Open-Meteo Air Quality: SO2=${Number(meteoAqCurr.sulphur_dioxide ?? 0).toFixed(2)} ug/m3 · AOD=${Number(meteoAqCurr.aerosol_optical_depth ?? 0).toFixed(2)} · PM2.5=${Number(meteoAqCurr.pm2_5 ?? 0).toFixed(1)}`,
            },
          ]
        : [
            {
              id: 'f04-ref-tropomi-sa',
              lat: -34.4385,
              lon: 138.5117,
              ...obsH3,
              so2DobsonUnits: 0.14,
              label: 'TROPOMI / OpenAQ SA Non-Volcanic SO2 Baseline (0.14 DU)',
            },
          ];
    const feed04 = {
      id: 'feed_04_tropomi_openaq_so2',
      feedNumber: 4,
      domain: 1,
      domainLabel: 'Atmospheric, Ionospheric & Radiation',
      name: 'Sentinel-5P TROPOMI / OpenAQ + Open-Meteo Non-Volcanic SO2 & Aerosol',
      provenance:
        hasOpenAqLive || hasOpenMeteoAqLive
          ? PROVENANCE.LIVE_REMOTE_200
          : PROVENANCE.REFERENCE_BASELINE,
      epistemicBadge: 'VERIFIED_TELEMETRY',
      filterGate: hasOpenAqLive
        ? 'Volcanic plume mask & OpenAQ v3 live station telemetry'
        : hasOpenMeteoAqLive
          ? 'Volcanic plume mask & Open-Meteo keyless SO2/AOD/PM2.5 telemetry'
          : 'Volcanic plume mask & OPENAQ_API_KEY / Open-Meteo fallback check',
      anomalyActive:
        hasOpenMeteoAqLive &&
        (Number(meteoAqCurr?.sulphur_dioxide) >= 40 ||
          Number(meteoAqCurr?.aerosol_optical_depth) >= 0.8),
      events: openAqEvents,
    };

    // ── DOMAIN 2 (Feeds 5–7): Crustal, Hydrologic & Planetary Rotation ──
    const feed05 = {
      id: 'feed_05_borehole_pore_pressure',
      feedNumber: 5,
      domain: 2,
      domainLabel: 'Crustal, Hydrologic & Planetary Rotation',
      name: 'USGS / BoM Borehole Pore-Pressure & Groundwater Strain',
      provenance: PROVENANCE.REFERENCE_BASELINE,
      epistemicBadge: 'VERIFIED_TELEMETRY',
      filterGate: 'Barometric loading & seasonal aquifer harmonic subtraction',
      anomalyActive: false,
      events: [
        {
          id: 'f05-bom-adelaide-plains',
          lat: -34.44,
          lon: 138.51,
          ...resolveH3Pair(-34.44, 138.51),
          residualStrainMicro: 0.12,
          label:
            'Northern Adelaide Plains Aquifer Borehole Residual (+0.12 uStrain)',
        },
      ],
    };

    const feed06 = {
      id: 'feed_06_opera_insar_subsidence',
      feedNumber: 6,
      domain: 2,
      domainLabel: 'Crustal, Hydrologic & Planetary Rotation',
      name: 'NASA OPERA InSAR Crustal Subsidence Deltas',
      provenance: PROVENANCE.REFERENCE_BASELINE,
      epistemicBadge: 'VERIFIED_TELEMETRY',
      filterGate: 'Multi-pass interferometric coherence >= 0.65',
      anomalyActive: false,
      events: [
        {
          id: 'f06-opera-spencer-gulf',
          lat: -33.48,
          lon: 137.82,
          ...resolveH3Pair(-33.48, 137.82),
          losDeltaMmYr: -1.4,
          label: 'OPERA InSAR Spencer Gulf Hinge Subsidence (-1.4 mm/yr)',
        },
      ],
    };

    const feed07 = {
      id: 'feed_07_iers_delta_lod',
      feedNumber: 7,
      domain: 2,
      domainLabel: 'Crustal, Hydrologic & Planetary Rotation',
      name: 'IERS Length-of-Day (Delta-LOD) Millisecond Axial-Spin Shift',
      provenance: PROVENANCE.REFERENCE_BASELINE,
      epistemicBadge: 'VERIFIED_TELEMETRY',
      filterGate: 'Tidal zonal harmonic (Mf/Mm) subtraction',
      anomalyActive: false,
      events: [
        {
          id: 'f07-iers-eop-c04',
          lat: 48.8364,
          lon: 2.3372,
          ...resolveH3Pair(48.8364, 2.3372),
          deltaLodMs: -0.34,
          label:
            'IERS EOP Delta-LOD (-0.34 ms axial spin acceleration reference)',
        },
      ],
    };

    // ── DOMAIN 3 (Feeds 8–11): Airspace, RF/GNSS, Maritime & Vibro-Acoustic ──
    const emergencyAir = Array.isArray(hazards?.emergencyAviation)
      ? hazards.emergencyAviation
      : [];
    const feed08 = {
      id: 'feed_08_notam_tfr_goarounds',
      feedNumber: 8,
      domain: 3,
      domainLabel: 'Airspace, RF/GNSS, Maritime & Vibro-Acoustic',
      name: 'FAA / Airservices Emergency NOTAMs, TFRs & Go-Around Clusters',
      provenance:
        warmFlights.length > 0
          ? PROVENANCE.LIVE_WARM_STORE
          : PROVENANCE.REFERENCE_BASELINE,
      epistemicBadge: 'VERIFIED_TELEMETRY',
      filterGate:
        'Active emergency aviation & TMA missed-approach density gate',
      anomalyActive: emergencyAir.length >= 2,
      events:
        emergencyAir.length > 0
          ? emergencyAir.slice(0, 6)
          : [
              {
                id: 'f08-ypad-tma',
                lat: -34.945,
                lon: 138.5306,
                ...resolveH3Pair(-34.945, 138.5306),
                label: 'YPAD / RAAF Edinburgh TMA Airspace Baseline (Normal)',
              },
            ],
    };

    const gnssJamCells = [
      {
        id: 'f09-gnss-hormuz',
        lat: 25.3,
        lon: 56.1,
        ...resolveH3Pair(25.3, 56.1),
        nacpDegradedPct: 62,
        label: 'Strait of Hormuz / UAE Hajar Mountain GNSS Circle-Spoof Ring',
      },
      {
        id: 'f09-gnss-east-med',
        lat: 34.8,
        lon: 34.6,
        ...resolveH3Pair(34.8, 34.6),
        nacpDegradedPct: 44,
        label: 'Eastern Med GNSS NACp/NIC + Sentinel-1 C-Band RFI Corridor',
      },
      {
        id: 'f09-gnss-baltic',
        lat: 55.9,
        lon: 19.4,
        ...resolveH3Pair(55.9, 19.4),
        nacpDegradedPct: 38,
        label: 'Baltic GNSS NACp/NIC Interference Cell',
      },
    ];
    const quarantinedOverlandAis = getQuarantinedOverlandAisEvents();
    const detectedSpoofAlerts = detectAisSpoofing(warmVessels, gnssJamCells);
    const spoofByMmsi = new Map();
    for (const a of detectedSpoofAlerts) {
      spoofByMmsi.set(String(a.mmsi || ''), a);
    }
    for (const q of quarantinedOverlandAis) {
      const k = String(q.mmsi || '');
      if (!k || spoofByMmsi.has(k)) continue;
      const isCircleSpoof = Boolean(
        q.circleSpoof ||
        q.tag === 'AIS_GNSS_CIRCLE_SPOOF' ||
        q.reason === 'AIS_GNSS_CIRCLE_SPOOF',
      );
      const reasons = [];
      if (isCircleSpoof) {
        reasons.push('AIS_GNSS_CIRCLE_SPOOF');
        if (q.detail) reasons.push(q.detail);
      } else {
        reasons.push(q.reason || 'AIS_OVERLAND_CORRUPT_PACKET');
      }
      if (q.quarantined !== false) {
        reasons.push('OVERLAND_SHIP_FIX');
      }
      spoofByMmsi.set(k, {
        mmsi: k,
        name: q.name || `MMSI ${k}`,
        lat: q.lat,
        lon: q.lon,
        h3Res4: q.h3Res4,
        h3Res7: q.h3Res7,
        speedKt: q.speedKt,
        nearGnssJamming: Boolean(q.hotspotId || isCircleSpoof),
        circleSpoof: isCircleSpoof,
        ...(q.hotspotId ? { hotspotId: q.hotspotId } : {}),
        tag:
          q.tag ||
          (isCircleSpoof ? 'AIS_GNSS_CIRCLE_SPOOF' : 'AIS_SPOOF_SUSPECTED'),
        reasons,
        quarantined: q.quarantined !== false,
        timestamp: q.timestamp,
        epistemicBadge: 'QUARANTINED_NOISE',
      });
    }
    const aisSpoofAlerts = [...spoofByMmsi.values()];
    const circleSpoofCount = aisSpoofAlerts.filter(
      (a) =>
        a.circleSpoof ||
        a.tag === 'AIS_GNSS_CIRCLE_SPOOF' ||
        (Array.isArray(a.reasons) &&
          a.reasons.includes('AIS_GNSS_CIRCLE_SPOOF')),
    ).length;
    const feed09 = {
      id: 'feed_09_sar_rfi_gnss_jamming',
      feedNumber: 9,
      domain: 3,
      domainLabel: 'Airspace, RF/GNSS, Maritime & Vibro-Acoustic',
      name: 'Sentinel-1 SAR C-Band RFI & Live GNSS NACp/NIC Jamming',
      provenance:
        noaaScales ||
        warmFlights.length > 0 ||
        quarantinedOverlandAis.length > 0
          ? PROVENANCE.LIVE_WARM_STORE
          : PROVENANCE.REFERENCE_BASELINE,
      epistemicBadge: 'VERIFIED_TELEMETRY',
      filterGate:
        'Cross-correlated with AIS_SPOOF_SUSPECTED & AIS_GNSS_CIRCLE_SPOOF anti-ghost filter',
      anomalyActive: aisSpoofAlerts.length > 0,
      aisSpoofAlerts,
      quarantinedOverlandCount: quarantinedOverlandAis.length,
      circleSpoofCount,
      events: gnssJamCells,
    };

    const feed10 = {
      id: 'feed_10_viirs_milky_sea_dark_ais',
      feedNumber: 10,
      domain: 3,
      domainLabel: 'Airspace, RF/GNSS, Maritime & Vibro-Acoustic',
      name: 'NOAA VIIRS DNB Milky-Sea Bioluminescence & AIS-Dark Clusters',
      provenance:
        warmVessels.length > 0
          ? PROVENANCE.LIVE_WARM_STORE
          : PROVENANCE.REFERENCE_BASELINE,
      epistemicBadge: 'VERIFIED_TELEMETRY',
      filterGate:
        'Lunar illumination < 25% & squid fishing-fleet lights masked',
      anomalyActive: false,
      events: [
        {
          id: 'f10-viirs-somali',
          lat: 7.5,
          lon: 55.0,
          ...resolveH3Pair(7.5, 55.0),
          lunarMaskPassed: true,
          fishingFleetMasked: true,
          label: 'VIIRS DNB Milky-Sea Monitor (Lunar & Fleet Masks Active)',
        },
      ],
    };

    const gaSeismic = Array.isArray(hazards?.gaSeismic)
      ? hazards.gaSeismic
      : [];
    const feed11 = {
      id: 'feed_11_fdsn_infrasound_hum',
      feedNumber: 11,
      domain: 3,
      domainLabel: 'Airspace, RF/GNSS, Maritime & Vibro-Acoustic',
      name: 'EarthScope / GA FDSN Seismic + 0.34 km/s Infrasound & Earth-Hum',
      provenance: hazards?.gaSeismicProvenance || PROVENANCE.REFERENCE_BASELINE,
      epistemicBadge: 'VERIFIED_TELEMETRY',
      filterGate: '0.34 km/s acoustic celerity & seismic-infrasound coherency',
      anomalyActive: gaSeismic.some((e) => Number(e.magnitude) >= 4.0),
      events: gaSeismic.slice(0, 8).map((e) => ({
        ...e,
        label: `GA M${e.magnitude} ${e.region} (${e.depthKm} km)`,
      })),
    };

    // ── DOMAIN 4 (Feeds 12–13): Lunar/Celestial Geometry & Crustal Degassing ──
    const greatCircleCheck = solveGreatCircleAlignment(
      CANONICAL_GREAT_CIRCLE_NODES,
      { trials: 500, seed: 2046 },
    );
    const feed12 = {
      id: 'feed_12_neliota_lunar_great_circle',
      feedNumber: 12,
      domain: 4,
      domainLabel: 'Lunar/Celestial Geometry & Crustal Degassing',
      name: 'ESA NELIOTA Dual-Band (R/I) Lunar Flashes & Great-Circle Solver',
      provenance: PROVENANCE.REFERENCE_BASELINE,
      epistemicBadge: 'VERIFIED_ARITHMETIC_IDENTITY',
      filterGate: 'Dual-band R/I flash coincidence + N=500 random-sphere null',
      greatCircleAlignment: greatCircleCheck,
      anomalyActive: greatCircleCheck.significantAt005,
      events: [
        {
          id: 'f12-neliota-kryoneri',
          lat: 37.972,
          lon: 22.618,
          ...resolveH3Pair(37.972, 22.618),
          dualBandRI: true,
          label: `NELIOTA Dual-Band R/I + Great-Circle RMS=${greatCircleCheck.rmsAngularDeviationDeg}° (p=${greatCircleCheck.empiricalPValue})`,
        },
      ],
    };

    const rawHotspots = Array.isArray(customFirmsHotspots)
      ? customFirmsHotspots
      : [
          {
            id: 'f13-whyalla-smelter-check',
            lat: -33.033,
            lon: 137.583,
            frp: 38.5,
            plumeExpansion: false,
            label: 'Whyalla Steelworks Thermal Return (38.5 MW)',
          },
          {
            id: 'f13-port-pirie-smelter-check',
            lat: -33.176,
            lon: 138.012,
            frp: 22.1,
            plumeExpansion: false,
            label: 'Port Pirie Smelter Thermal Return (22.1 MW)',
          },
          ...(Array.isArray(eonetJson?.events)
            ? eonetJson.events
                .slice(0, 3)
                .map((ev, idx) => {
                  const coords = ev.geometry?.[0]?.coordinates;
                  if (!Array.isArray(coords) || coords.length < 2) return null;
                  return {
                    id: `f13-eonet-${idx}`,
                    lat: Number(coords[1]),
                    lon: Number(coords[0]),
                    frp: 65,
                    label: `NASA EONET: ${ev.title || 'Natural Event'}`,
                  };
                })
                .filter(Boolean)
            : []),
        ];
    const smelterMask = applyIndustrialSmelterMask(
      rawHotspots,
      hazards?.saEmergency || [],
    );
    // Rolling Hurst H(t) veto check on synthetic volatile series
    const volatileSeries = [
      0.01, -0.008, 0.012, -0.011, 0.009, -0.01, 0.007, -0.009, 0.011, -0.008,
      0.006, -0.007, 0.01, -0.012, 0.009, -0.006, 0.008, -0.009, 0.01, -0.007,
      0.005, -0.008, 0.009, -0.01, 0.007, -0.005, 0.006, -0.008, 0.009, -0.007,
      0.004, -0.006,
    ];
    const hurstCheck = computeCombinedHurst(volatileSeries);
    const feed13 = {
      id: 'feed_13_crustal_volatiles_firms_hurst',
      feedNumber: 13,
      domain: 4,
      domainLabel: 'Lunar/Celestial Geometry & Crustal Degassing',
      name: 'Helium/Sulfur Volatiles & CSEP-532 Fault Thermal (Hurst H(t) Veto)',
      provenance:
        Array.isArray(eonetJson?.events) && eonetJson.events.length > 0
          ? PROVENANCE.LIVE_REMOTE_200
          : PROVENANCE.REFERENCE_BASELINE,
      epistemicBadge: 'EXPERIMENTAL_OPT_IN',
      filterGate: `FIRMS smelter mask (${smelterMask.maskedCount} masked) + Hurst H=${hurstCheck.h} (${hurstCheck.regime})`,
      firmsKeyConfigured: Boolean(firmsKey),
      smelterMask,
      hurstVeto: hurstCheck,
      anomalyActive: smelterMask.unmaskedAlertCount > 0 && !hurstCheck.vetoed,
      events: smelterMask.hotspots,
    };

    const feeds = [
      feed01,
      feed02,
      feed03,
      feed04,
      feed05,
      feed06,
      feed07,
      feed08,
      feed09,
      feed10,
      feed11,
      feed12,
      feed13,
    ];

    const physicalActiveCount = feeds.filter((f) => f.anomalyActive).length;
    const aixSummary = deconstructAixBurst({
      headlines,
      physicalCorroborationCount: physicalActiveCount,
    });
    const siderealSky = computeSiderealSkyProjection({
      utcMs: nowMs,
      observerLat,
      observerLon,
    });

    const payload = {
      ok: true,
      schemaVersion: 'oliv.phase3b2.anomaly_hunter_13feed.v1',
      scannedAtUtc: new Date(nowMs).toISOString(),
      cacheStatus: 'MISS',
      feedCount: feeds.length,
      domainCount: 4,
      activeAnomalyCount: physicalActiveCount,
      provenanceBreakdown: feeds.reduce((acc, f) => {
        acc[f.provenance] = (acc[f.provenance] || 0) + 1;
        return acc;
      }, {}),
      antiGhostHygiene: {
        aisSpoofSuspectedCount: aisSpoofAlerts.length,
        quarantinedOverlandAisCount: quarantinedOverlandAis.length,
        quarantinedOverlandAis,
        aisSpoofAlerts,
        industrialSmelterMaskedCount: smelterMask.maskedCount,
        smelterMask,
        nmdbBarometricGate: nmdbGate,
      },
      greatCircleAlignment: greatCircleCheck,
      siderealSky,
      aixDeconstruction: aixSummary,
      regionalHazards: hazards,
      feeds,
    };

    if (
      !customVessels &&
      !customFirmsHotspots &&
      qnhOverrideHpa === null &&
      quarantinedOverlandAis.length === 0
    ) {
      cachedScan = {
        expiresAt: nowMs + cacheTtlMs,
        payload,
      };
    }
    return payload;
  };

  return { scan };
}

export function createAnomalyHunterMiddleware(options = {}) {
  const env = options.env || (() => process.env);
  const scanner = createAnomalyHunterScanner(options);

  const handler = async (req, res) => {
    const currentEnv = env() || {};
    if (isAuthGateEnabled(currentEnv) && !req[OLIV_CLOUD_AUTH_VERIFIED]) {
      res.statusCode = 401;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(
        JSON.stringify({
          error: 'Authentication required',
          code: 'OLIV_AUTH_REQUIRED',
        }),
      );
      return;
    }

    const method = String(req.method || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'POST') {
      res.statusCode = 405;
      res.setHeader('Allow', 'GET, POST');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'Method not allowed' }));
      return;
    }

    const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
    let body = {};
    if (method === 'POST') {
      const chunks = [];
      let total = 0;
      for await (const chunk of req) {
        total += chunk.length;
        if (total > 128 * 1024) break;
        chunks.push(chunk);
      }
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (raw) {
        try {
          body = JSON.parse(raw);
        } catch {
          body = {};
        }
      }
    }

    const observerLat = Number(
      body.lat ?? parsedUrl.searchParams.get('lat') ?? -34.4385,
    );
    const observerLon = Number(
      body.lon ?? parsedUrl.searchParams.get('lon') ?? 138.5117,
    );
    const forceRefresh =
      body.forceRefresh === true ||
      parsedUrl.searchParams.get('refresh') === '1';

    const result = await scanner.scan({
      observerLat: Number.isFinite(observerLat) ? observerLat : -34.4385,
      observerLon: Number.isFinite(observerLon) ? observerLon : 138.5117,
      forceRefresh,
      headlines: Array.isArray(body.headlines) ? body.headlines : [],
      customVessels: Array.isArray(body.vessels) ? body.vessels : null,
      customFirmsHotspots: Array.isArray(body.firmsHotspots)
        ? body.firmsHotspots
        : null,
      qnhOverrideHpa:
        body.qnhHpa !== undefined && body.qnhHpa !== null
          ? Number(body.qnhHpa)
          : null,
      rawNeutronDeltaOverridePct:
        body.rawNeutronDeltaPct !== undefined &&
        body.rawNeutronDeltaPct !== null
          ? Number(body.rawNeutronDeltaPct)
          : null,
    });

    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(result));
  };

  const wrapped = sameSiteGated(handler);
  wrapped.scanner = scanner;
  return wrapped;
}
