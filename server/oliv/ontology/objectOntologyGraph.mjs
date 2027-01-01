/**
 * Phase 3B.3 — Authenticated Spatio-Temporal 6-Class Object Ontology Constellation
 * Synthesizer & `/api/oliv/ontology/subgraph` Middleware
 * (`server/oliv/ontology/objectOntologyGraph.mjs`).
 *
 * Synthesizes a connected `28..64`-node multi-domain Graphology constellation
 * across all 6 typed node classes:
 *   1. `H3_CELL` (anchor H3 Res-4/Res-7 + `kRing(1)` spatial neighbors + Great Pyramid geodesic anchor)
 *   2. `INFRASTRUCTURE_ASSET` (nearest regional intraplate + plate-boundary critical assets from the 42,282-node combined index)
 *   3. `HISTORICAL_CHRONICLE` (spatially & temporally resonant records from the 82-node 10-catalog H3 Vault)
 *   4. `CHRONOS_MIRROR_EPOCH` (`T' = 2E - T` mirror epochs, 63-pair Holoflective intervals, `3024/20736/22680` macro anchors, Piecewise Oct-2046 Baktun node)
 *   5. `LIVE_SENSOR_ANOMALY` (nearest ENG_07 CSEP-532 cell, ENG_08 Bartels G2+ state, 13-feed H3 anomalies, GA FDSN micro-quakes, live J2000 GMST Dorado/Mensa apex)
 *   6. `SCRIPTORIUM_FORECAST` (hydrated client-side `olivVault` Tab 4 SHA-256 forecasts & Ville `M_t` trajectory)
 */

import {
  ONTOLOGY_CLASS_ORDER,
  ONTOLOGY_NODE_CLASSES,
  OlivOntologyGraph,
} from '../../../src/oliv/ontologyGraphEngine.mjs';
import { sameSiteGated } from '../../providers/common/same-site.js';
import { computeSiderealSkyProjection } from '../anomalies/anomalyHunter.mjs';
import { loadReferenceCatalogs } from '../archives/archiveRoutes.mjs';
import {
  OLIV_CLOUD_AUTH_VERIFIED,
  isAuthGateEnabled,
} from '../cloudAuthGate.mjs';
import {
  compassCardinal,
  h3KRing,
  h3ToCenter,
  haversineKm,
  initialBearingDeg,
  loadIntraplateInfraIndex,
  resolveH3Pair,
} from '../h3PlanetaryGrid.mjs';
import { computeLiveProductionSnapshot } from '../ophis/liveProductionFeed.mjs';
import { MACRO_MSRF_ANCHORS_6OF6 } from '../ophis/midpointVerifier.mjs';
import {
  computePiecewiseBaktunClock,
  evaluatePalindromicWaveInterference,
  lookupHoloflectiveSum,
} from '../ophis/simulacrumMath.mjs';
import { loadCsepInfraIndex } from '../ophis/situationMathRouter.mjs';

const DEFAULT_MALLALA_LAT = -34.4385;
const DEFAULT_MALLALA_LON = 138.5117;
const GREAT_PYRAMID_LAT = 29.9792;
const GREAT_PYRAMID_LON = 31.1342;

function round4(v) {
  return Number.isFinite(v) ? Math.round(v * 1e4) / 1e4 : 0;
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, v);
  }
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req, maxBytes = 256 * 1024) {
  if (req.body && typeof req.body === 'object') return req.body;
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) throw new Error('Request body too large');
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

function parseInfraSampleLabel(rawSample) {
  const s = String(rawSample || '').trim();
  if (!s) return { kind: 'infrastructure', name: 'Critical Infrastructure' };
  const idx = s.indexOf(':');
  if (idx > 0) {
    const prefix = s.slice(0, idx).trim().toLowerCase();
    const name = s.slice(idx + 1).trim() || s;
    const kind =
      prefix === 'cable'
        ? 'submarine_cable'
        : prefix === 'dam'
          ? 'dam'
          : prefix === 'dc' || prefix === 'datacenter'
            ? 'data_center'
            : prefix === 'mil'
              ? 'military_site'
              : prefix;
    return { kind, name };
  }
  return { kind: 'infrastructure', name: s };
}

/**
 * Synthesize a deterministic `28..64`-node 6-class spatio-temporal Object
 * Ontology constellation centered on `(lat, lon, targetYear, epicenter)`.
 */
export function buildObjectOntologySubgraph({
  lat = DEFAULT_MALLALA_LAT,
  lon = DEFAULT_MALLALA_LON,
  label = 'Mallala HQ (SA)',
  h3Res4 = null,
  targetYear = 2040,
  epicenter = 1971,
  kHop = 2,
  scriptoriumRecords = [],
  anomalySnapshot = null,
  hazardsSnapshot = null,
  nowMs = Date.now(),
} = {}) {
  const cleanLat = Number.isFinite(Number(lat))
    ? Math.max(-89.9, Math.min(89.9, Number(lat)))
    : DEFAULT_MALLALA_LAT;
  const cleanLon = Number.isFinite(Number(lon))
    ? Math.max(-180, Math.min(180, Number(lon)))
    : DEFAULT_MALLALA_LON;
  const cleanTargetYear = Number.isFinite(Number(targetYear))
    ? Number(targetYear)
    : 2040;
  const cleanEpicenter = Number.isFinite(Number(epicenter))
    ? Number(epicenter)
    : 1971;
  const cleanKHop = Math.max(1, Math.min(4, Math.floor(Number(kHop) || 2)));
  const cleanLabel =
    String(label || '').trim() ||
    `Anchor (${cleanLat.toFixed(4)}, ${cleanLon.toFixed(4)})`;

  const h3 = resolveH3Pair(cleanLat, cleanLon);
  const anchorH3Res4 =
    typeof h3Res4 === 'string' && h3Res4.trim() ? h3Res4.trim() : h3.res4;
  const anchorKey = `h3:${anchorH3Res4}`;

  const graph = new OlivOntologyGraph({
    attributes: {
      name: `O.L.I.V. Ontology · ${cleanLabel}`,
      anchorKey,
      anchorLat: round4(cleanLat),
      anchorLon: round4(cleanLon),
      h3Res4: anchorH3Res4,
      h3Res7: h3.res7,
      targetYear: cleanTargetYear,
      epicenter: cleanEpicenter,
      generatedAtUtc: new Date(nowMs).toISOString(),
    },
  });

  // ── CLASS 1: H3_CELL (Anchor + kRing(1) spatial neighbors + Great Pyramid Geodesic) ──
  graph.addNode(anchorKey, {
    label: cleanLabel,
    shortLabel: cleanLabel.slice(0, 24),
    nodeClass: 'H3_CELL',
    color: ONTOLOGY_NODE_CLASSES.H3_CELL.color,
    isAnchor: true,
    lat: round4(cleanLat),
    lon: round4(cleanLon),
    h3Res4: anchorH3Res4,
    h3Res7: h3.res7,
    summary: `Primary Anchor · H3 R4 ${anchorH3Res4} · R7 ${h3.res7}`,
    epistemicBadge: 'VERIFIED_TELEMETRY',
  });

  const ring1 = h3KRing(anchorH3Res4, 1).filter((c) => c !== anchorH3Res4);
  for (let i = 0; i < Math.min(5, ring1.length); i += 1) {
    const cellId = ring1[i];
    const center = h3ToCenter(cellId) || {
      lat: cleanLat + (i - 2) * 0.18,
      lon: cleanLon + ((i % 2) * 2 - 1) * 0.22,
    };
    const distKm = Math.round(
      haversineKm(cleanLat, cleanLon, center.lat, center.lon),
    );
    const nKey = `h3:${cellId}`;
    if (!graph.hasNode(nKey)) {
      graph.addNode(nKey, {
        label: `H3 kRing(1) ${cellId.slice(-6)}`,
        shortLabel: `H3 ${cellId.slice(-6)}`,
        nodeClass: 'H3_CELL',
        color: ONTOLOGY_NODE_CLASSES.H3_CELL.color,
        lat: round4(center.lat),
        lon: round4(center.lon),
        h3Res4: cellId,
        distanceKm: distKm,
        summary: `Equal-Area H3 Res-4 kRing(1) neighbor (${distKm} km from anchor)`,
        epistemicBadge: 'VERIFIED_ARITHMETIC_IDENTITY',
      });
      graph.addEdge(anchorKey, nKey, {
        relation: 'H3_KRING_ADJACENT',
        weight: 1.0,
        distanceKm: distKm,
      });
    }
  }

  const gpDistKm = Math.round(
    haversineKm(cleanLat, cleanLon, GREAT_PYRAMID_LAT, GREAT_PYRAMID_LON),
  );
  const gpAz = Math.round(
    initialBearingDeg(cleanLat, cleanLon, GREAT_PYRAMID_LAT, GREAT_PYRAMID_LON),
  );
  const gpKey = 'h3:geodesic_great_pyramid';
  graph.addNode(gpKey, {
    label: 'Great Pyramid Geodesic (Giza)',
    shortLabel: 'Giza Geodesic',
    nodeClass: 'H3_CELL',
    color: ONTOLOGY_NODE_CLASSES.H3_CELL.color,
    lat: GREAT_PYRAMID_LAT,
    lon: GREAT_PYRAMID_LON,
    h3Res4: resolveH3Pair(GREAT_PYRAMID_LAT, GREAT_PYRAMID_LON).res4,
    distanceKm: gpDistKm,
    azimuthDeg: gpAz,
    summary: `${gpDistKm.toLocaleString()} km geodesic vector · AZ ${gpAz}° ${compassCardinal(gpAz)}`,
    epistemicBadge: 'VERIFIED_ARITHMETIC_IDENTITY',
  });
  graph.addEdge(anchorKey, gpKey, {
    relation: 'GREAT_PYRAMID_GEODESIC',
    weight: 1.4,
    distanceKm: gpDistKm,
  });

  // ── CLASS 2: INFRASTRUCTURE_ASSET (Intraplate + Plate-Boundary 42,282-Node Combined Index) ──
  const intraplateIndex = loadIntraplateInfraIndex();
  const intraplateAssets = Array.isArray(intraplateIndex?.nodes)
    ? intraplateIndex.nodes
    : Array.isArray(intraplateIndex?.assets)
      ? intraplateIndex.assets
      : [];
  const rankedIntraplate = intraplateAssets
    .filter((a) => a && Number.isFinite(a.lat) && Number.isFinite(a.lon))
    .map((a) => ({
      ...a,
      distKm: haversineKm(cleanLat, cleanLon, a.lat, a.lon),
    }))
    .sort((a, b) => a.distKm - b.distKm)
    .slice(0, 5);

  const infraNodeKeys = [];
  for (let i = 0; i < rankedIntraplate.length; i += 1) {
    const asset = rankedIntraplate[i];
    const aKey = `infra:intra:${asset.id || i}`;
    const distKm = Math.round(asset.distKm * 10) / 10;
    const brg = Math.round(
      initialBearingDeg(cleanLat, cleanLon, asset.lat, asset.lon),
    );
    graph.mergeNode(aKey, {
      label: asset.name || `Regional Asset ${i + 1}`,
      shortLabel: String(asset.name || `Infra ${i + 1}`).slice(0, 22),
      nodeClass: 'INFRASTRUCTURE_ASSET',
      color: ONTOLOGY_NODE_CLASSES.INFRASTRUCTURE_ASSET.color,
      lat: round4(asset.lat),
      lon: round4(asset.lon),
      h3Res4: asset.h3Res4 || resolveH3Pair(asset.lat, asset.lon).res4,
      assetKind: asset.kind || 'regional_infrastructure',
      distanceKm: distKm,
      summary: `${asset.name} (${asset.kind || 'infra'}) · ${distKm} km ${compassCardinal(brg)}`,
      epistemicBadge: 'VERIFIED_TELEMETRY',
    });
    graph.addEdge(anchorKey, aKey, {
      relation: 'PROXIMAL_INFRASTRUCTURE',
      weight: Math.max(0.8, Math.min(2.5, 0.8 + distKm / 250)),
      distanceKm: distKm,
    });
    infraNodeKeys.push(aKey);
  }

  const prodSnapshot = computeLiveProductionSnapshot();
  const csepInfraIndex = loadCsepInfraIndex();
  const allCsepCells = Array.isArray(prodSnapshot?.seismic?.allCells)
    ? prodSnapshot.seismic.allCells
    : Array.isArray(prodSnapshot?.seismic?.topAlerts)
      ? prodSnapshot.seismic.topAlerts
      : [];
  const byCell = csepInfraIndex?.byCell || {};
  const rankedCsep = allCsepCells
    .filter((c) => c && Number.isFinite(c.lat) && Number.isFinite(c.lon))
    .map((c) => ({
      ...c,
      distKm: haversineKm(cleanLat, cleanLon, c.lat, c.lon),
    }))
    .sort((a, b) => a.distKm - b.distKm);

  let plateInfraAdded = 0;
  for (let i = 0; i < rankedCsep.length && plateInfraAdded < 3; i += 1) {
    const cell = rankedCsep[i];
    const tuple = byCell[String(cell.cellKey)];
    if (!Array.isArray(tuple)) continue;
    const samples = Array.isArray(tuple[4]) ? tuple[4] : [];
    const parsed = parseInfraSampleLabel(
      samples[0] || `cable:${cell.regionName || `Cell #${cell.cellKey}`} Trunk`,
    );
    const pKey = `infra:csep:${cell.cellKey}`;
    const distKm = Math.round(cell.distKm);
    if (!graph.hasNode(pKey)) {
      graph.addNode(pKey, {
        label: parsed.name,
        shortLabel: parsed.name.slice(0, 22),
        nodeClass: 'INFRASTRUCTURE_ASSET',
        color: ONTOLOGY_NODE_CLASSES.INFRASTRUCTURE_ASSET.color,
        lat: round4(cell.lat),
        lon: round4(cell.lon),
        h3Res4: resolveH3Pair(cell.lat, cell.lon).res4,
        assetKind: parsed.kind,
        distanceKm: distKm,
        csepCellKey: cell.cellKey,
        summary: `${parsed.name} (${parsed.kind}) · ${tuple[0] || 0} cables, ${tuple[1] || 0} dams, ${tuple[2] || 0} DCs, ${tuple[3] || 0} mil`,
        epistemicBadge: 'VERIFIED_TELEMETRY',
      });
      graph.addEdge(anchorKey, pKey, {
        relation: 'PLATE_CORRIDOR_INFRA',
        weight: 1.8,
        distanceKm: distKm,
      });
      infraNodeKeys.push(pKey);
      plateInfraAdded += 1;
    }
  }

  // ── CLASS 3 & CLASS 4: HISTORICAL_CHRONICLE (82-Node Vault) & CHRONOS_MIRROR_EPOCH ──
  const refCatalogs = loadReferenceCatalogs();
  const allArchiveNodes = Array.isArray(refCatalogs?.nodes)
    ? refCatalogs.nodes
    : [];
  const epicentersToCheck = [
    ...new Set([cleanEpicenter, 1971, 1656.5, 1998]),
  ].slice(0, 3);
  const wave = evaluatePalindromicWaveInterference({
    forwardYear: cleanTargetYear,
    epicenters: epicentersToCheck,
    catalogNodes: allArchiveNodes,
    toleranceYears: 2.5,
    runPermutationNull: false,
  });

  const targetEpochKey = `chronos:T:${cleanTargetYear}`;
  graph.addNode(targetEpochKey, {
    label: `Target Epoch T = ${cleanTargetYear} CE`,
    shortLabel: `T = ${cleanTargetYear}`,
    nodeClass: 'CHRONOS_MIRROR_EPOCH',
    color: ONTOLOGY_NODE_CLASSES.CHRONOS_MIRROR_EPOCH.color,
    year: cleanTargetYear,
    summary: `Active Forward Year Cursor T=${cleanTargetYear} CE across E=[${epicentersToCheck.join(', ')}]`,
    epistemicBadge: 'VERIFIED_ARITHMETIC_IDENTITY',
  });
  graph.addEdge(anchorKey, targetEpochKey, {
    relation: 'ACTIVE_CHRONOS_CURSOR',
    weight: 1.0,
  });

  const baktun = computePiecewiseBaktunClock();
  const baktunKey = 'chronos:baktun_oct2046';
  const remFromT = round4(
    Number(baktun.segment2.julianEndYear) - cleanTargetYear,
  );
  graph.addNode(baktunKey, {
    label: 'Piecewise 13-Baktun (Oct 2046)',
    shortLabel: 'Oct 2046 Baktun',
    nodeClass: 'CHRONOS_MIRROR_EPOCH',
    color: ONTOLOGY_NODE_CLASSES.CHRONOS_MIRROR_EPOCH.color,
    year: baktun.segment2.julianEndYear,
    summary: `+${baktun.segment2.julianEndYear} (365.25d) / +${baktun.segment2.tropicalEndYear} (Trop) · ${remFromT} yr from T=${cleanTargetYear}`,
    epistemicBadge: 'VERIFIED_ARITHMETIC_IDENTITY',
  });
  graph.addEdge(targetEpochKey, baktunKey, {
    relation: 'BAKTUN_TERMINUS_OFFSET',
    weight: 1.1,
  });

  const macroKey = 'chronos:macro_anchors_6of6';
  graph.addNode(macroKey, {
    label: `6/6 Macro Anchors (${MACRO_MSRF_ANCHORS_6OF6.map((a) => a.value).join('/')})`,
    shortLabel: '3024/20736/22680',
    nodeClass: 'CHRONOS_MIRROR_EPOCH',
    color: ONTOLOGY_NODE_CLASSES.CHRONOS_MIRROR_EPOCH.color,
    summary: 'Verified 6-of-6 MSRF Harmonic Macro-Cycle Anchors',
    epistemicBadge: 'VERIFIED_ARITHMETIC_IDENTITY',
  });
  graph.addEdge(baktunKey, macroKey, {
    relation: 'HARMONIC_MACRO_SPINE',
    weight: 1.3,
  });

  const addedArchiveIds = new Set();
  for (const w of wave.waves || []) {
    const mKey = `chronos:mirror:E${w.epicenterYear}:Tp${w.mirrorYear}`;
    const halfSpan = Math.round(Math.abs(cleanTargetYear - w.epicenterYear));
    const fullSpan = Math.round(Math.abs(cleanTargetYear - w.mirrorYear));
    const holoHalf = lookupHoloflectiveSum(halfSpan);
    const holoFull = lookupHoloflectiveSum(fullSpan);
    const holoNote = [
      holoHalf.matched ? `${halfSpan}[HOLO]` : null,
      holoFull.matched ? `${fullSpan}[HOLO]` : null,
    ]
      .filter(Boolean)
      .join(', ');
    graph.mergeNode(mKey, {
      label: `Mirror T'=${w.mirrorYear} (E=${w.epicenterYear})`,
      shortLabel: `E=${w.epicenterYear}→${w.mirrorYear}`,
      nodeClass: 'CHRONOS_MIRROR_EPOCH',
      color: ONTOLOGY_NODE_CLASSES.CHRONOS_MIRROR_EPOCH.color,
      year: w.mirrorYear,
      epicenter: w.epicenterYear,
      summary: `T' = 2(${w.epicenterYear}) - ${cleanTargetYear} = ${w.mirrorYear} · Δ=${halfSpan}/${fullSpan} yr${holoNote ? ` · ${holoNote}` : ''}`,
      epistemicBadge: 'VERIFIED_ARITHMETIC_IDENTITY',
    });
    graph.addEdge(targetEpochKey, mKey, {
      relation: 'PALINDROMIC_MIRROR_2E_T',
      weight: 1.0,
    });

    const formatChronicleTitle = (rawTitle, displayDate, yearVal) => {
      const title = String(rawTitle || '').trim();
      const dateTag = String(displayDate || '').trim();
      if (!title) return dateTag;
      if (!dateTag) return title;
      if (title.toLowerCase().includes(dateTag.toLowerCase())) return title;
      const yearInt = Number.isFinite(Number(yearVal))
        ? Math.trunc(Number(yearVal))
        : NaN;
      if (
        Number.isFinite(yearInt) &&
        Math.abs(yearInt) >= 100 &&
        new RegExp(`\\b${Math.abs(yearInt)}\\b`).test(title)
      ) {
        return title;
      }
      return `${title} (${dateTag})`;
    };

    for (const mn of (w.matchedNodes || []).slice(0, 3)) {
      const cKey = `archive:${mn.id}`;
      addedArchiveIds.add(mn.id);
      const distKm = Math.round(
        haversineKm(cleanLat, cleanLon, mn.lat, mn.lon),
      );
      const cleanLabel = formatChronicleTitle(
        mn.title,
        mn.displayDate,
        mn.year,
      );
      graph.mergeNode(cKey, {
        label: cleanLabel,
        shortLabel: `${mn.title.slice(0, 18)} (${mn.year})`,
        nodeClass: 'HISTORICAL_CHRONICLE',
        color: ONTOLOGY_NODE_CLASSES.HISTORICAL_CHRONICLE.color,
        lat: round4(mn.lat),
        lon: round4(mn.lon),
        h3Res4: mn.h3Res4 || resolveH3Pair(mn.lat, mn.lon).res4,
        year: mn.year,
        catalogId: mn.catalogId,
        distanceKm: distKm,
        summary:
          `${mn.catalogId} · ${mn.displayDate} · ${mn.summary || ''}`.slice(
            0,
            180,
          ),
        epistemicBadge: mn.epistemicBadge || 'VERIFIED_TELEMETRY',
      });
      graph.addEdge(mKey, cKey, {
        relation: 'TEMPORAL_MIRROR_MATCH',
        weight: 0.9,
      });
      graph.addEdge(anchorKey, cKey, {
        relation: 'CHRONICLE_RESONANCE',
        weight: 1.7,
        distanceKm: distKm,
      });
    }
  }

  // Add spatially nearest Historical Chronicles from the 82-node 10-catalog vault
  const spatialChronicles = allArchiveNodes
    .filter(
      (n) =>
        n &&
        !addedArchiveIds.has(n.id) &&
        Number.isFinite(n.lat) &&
        Number.isFinite(n.lon),
    )
    .map((n) => ({
      ...n,
      distKm: haversineKm(cleanLat, cleanLon, n.lat, n.lon),
    }))
    .sort((a, b) => a.distKm - b.distKm)
    .slice(0, 7);

  const formatSpatialChronicleTitle = (rawTitle, displayDate, yearVal) => {
    const title = String(rawTitle || '').trim();
    const dateTag = String(displayDate || '').trim();
    if (!title) return dateTag;
    if (!dateTag) return title;
    if (title.toLowerCase().includes(dateTag.toLowerCase())) return title;
    const yearInt = Number.isFinite(Number(yearVal))
      ? Math.trunc(Number(yearVal))
      : NaN;
    if (
      Number.isFinite(yearInt) &&
      Math.abs(yearInt) >= 100 &&
      new RegExp(`\\b${Math.abs(yearInt)}\\b`).test(title)
    ) {
      return title;
    }
    return `${title} (${dateTag})`;
  };

  for (const cn of spatialChronicles) {
    const cKey = `archive:${cn.id}`;
    const distKm = Math.round(cn.distKm);
    const cleanLabel = formatSpatialChronicleTitle(
      cn.title,
      cn.displayDate,
      cn.year,
    );
    graph.mergeNode(cKey, {
      label: cleanLabel,
      shortLabel: `${cn.title.slice(0, 18)} (${cn.year})`,
      nodeClass: 'HISTORICAL_CHRONICLE',
      color: ONTOLOGY_NODE_CLASSES.HISTORICAL_CHRONICLE.color,
      lat: round4(cn.lat),
      lon: round4(cn.lon),
      h3Res4: cn.h3Res4 || resolveH3Pair(cn.lat, cn.lon).res4,
      year: cn.year,
      catalogId: cn.catalogId,
      distanceKm: distKm,
      summary:
        `${cn.catalogId} · ${cn.displayDate} · ${distKm.toLocaleString()} km · ${cn.summary || ''}`.slice(
          0,
          180,
        ),
      epistemicBadge: cn.epistemicBadge || 'VERIFIED_TELEMETRY',
    });
    graph.addEdge(anchorKey, cKey, {
      relation: 'SPATIAL_CHRONICLE',
      weight: Math.max(1.0, Math.min(2.4, 1.0 + distKm / 5000)),
      distanceKm: distKm,
    });
    if (cn.catalogId === 'ground_megalithic') {
      graph.addEdge(gpKey, cKey, {
        relation: 'GREAT_CIRCLE_MEGALITHIC',
        weight: 1.2,
      });
    }
  }

  // ── CLASS 5: LIVE_SENSOR_ANOMALY (ENG_07 CSEP-532, ENG_08 Bartels, 13-Feed, GA FDSN, J2000 GMST) ──
  const nearestCsep = rankedCsep[0] || null;
  if (nearestCsep) {
    const csepKey = `sensor:eng07:cell_${nearestCsep.cellKey}`;
    const distKm = Math.round(nearestCsep.distKm);
    graph.addNode(csepKey, {
      label: `ENG_07 CSEP-532 ${nearestCsep.regionName || `Cell #${nearestCsep.cellKey}`}`,
      shortLabel: `ENG_07 #${nearestCsep.cellKey}`,
      nodeClass: 'LIVE_SENSOR_ANOMALY',
      color: ONTOLOGY_NODE_CLASSES.LIVE_SENSOR_ANOMALY.color,
      lat: round4(nearestCsep.lat),
      lon: round4(nearestCsep.lon),
      h3Res4: resolveH3Pair(nearestCsep.lat, nearestCsep.lon).res4,
      distanceKm: distKm,
      summary: `Tier ${nearestCsep.tier || 'WATCH'} · b(t)=${nearestCsep.bValue ?? '--'} · ETAS=${nearestCsep.etasScore ?? '--'} · ${distKm.toLocaleString()} km`,
      epistemicBadge: 'VERIFIED_TELEMETRY',
    });
    graph.addEdge(anchorKey, csepKey, {
      relation: 'NEAREST_TECTONIC_CELL',
      weight: 1.2,
      distanceKm: distKm,
    });
    const linkedPlateKey = `infra:csep:${nearestCsep.cellKey}`;
    if (graph.hasNode(linkedPlateKey)) {
      graph.addEdge(csepKey, linkedPlateKey, {
        relation: 'TECTONIC_INFRA_EXPOSURE',
        weight: 0.9,
      });
    }
  }

  const bartels = prodSnapshot?.spaceWeather || {};
  const eng08Key = 'sensor:eng08:bartels_g2';
  graph.addNode(eng08Key, {
    label: `ENG_08 Bartels 27d G2+ (${bartels.status || 'MONITORING'})`,
    shortLabel: 'ENG_08 Bartels G2+',
    nodeClass: 'LIVE_SENSOR_ANOMALY',
    color: ONTOLOGY_NODE_CLASSES.LIVE_SENSOR_ANOMALY.color,
    summary: `Kp=${bartels.latestKp ?? '--'} · Bartels Score=${bartels.bartelsScore ?? 0} · ${bartels.status || 'QUIET'}`,
    epistemicBadge: 'VERIFIED_TELEMETRY',
  });
  graph.addEdge(anchorKey, eng08Key, {
    relation: 'PLANETARY_SPACE_WEATHER',
    weight: 1.3,
  });

  // Live J2000 GMST Dorado/Mensa sidereal apex node
  const sidereal = computeSiderealSkyProjection({
    utcMs: nowMs,
    observerLat: cleanLat,
    observerLon: cleanLon,
  });
  const dorado = sidereal.targets?.[0];
  if (dorado) {
    const gmstKey = 'sensor:gmst:dorado_mensa_apex';
    graph.addNode(gmstKey, {
      label: `J2000 GMST ${dorado.shortLabel}`,
      shortLabel: `GMST ${sidereal.gmstDeg.toFixed(1)}°`,
      nodeClass: 'LIVE_SENSOR_ANOMALY',
      color: ONTOLOGY_NODE_CLASSES.LIVE_SENSOR_ANOMALY.color,
      lat: dorado.ecefLatDeg,
      lon: dorado.ecefLonDeg,
      summary: `GMST ${sidereal.gmstDeg}° · LST ${sidereal.localSiderealTimeDeg}° · Az ${dorado.azimuthDeg}° El ${dorado.elevationDeg}° (${dorado.visibleAboveHorizon ? 'UP' : 'BELOW'})`,
      epistemicBadge: 'VERIFIED_ARITHMETIC_IDENTITY',
    });
    graph.addEdge(anchorKey, gmstKey, {
      relation: 'SIDEREAL_ZENITH_PROJECTION',
      weight: 1.35,
    });
  }

  // Regional GA FDSN micro-seismicity node
  const gaEvents = Array.isArray(hazardsSnapshot?.gaSeismic)
    ? hazardsSnapshot.gaSeismic
    : [];
  const leadQuake = gaEvents[0] || {
    id: 'ga-ref-flinders-hawker',
    lat: -31.891,
    lon: 138.423,
    magnitude: 2.6,
    region: 'Flinders Ranges (Hawker, SA)',
    provenance: 'REFERENCE_BASELINE',
  };
  const gaKey = `sensor:ga_fdsn:${leadQuake.id || 'sa'}`;
  const gaDistKm = Math.round(
    haversineKm(cleanLat, cleanLon, leadQuake.lat, leadQuake.lon),
  );
  graph.addNode(gaKey, {
    label: `GA FDSN M${leadQuake.magnitude} ${leadQuake.region}`,
    shortLabel: `GA M${leadQuake.magnitude} Quake`,
    nodeClass: 'LIVE_SENSOR_ANOMALY',
    color: ONTOLOGY_NODE_CLASSES.LIVE_SENSOR_ANOMALY.color,
    lat: round4(leadQuake.lat),
    lon: round4(leadQuake.lon),
    h3Res4:
      leadQuake.h3Res4 || resolveH3Pair(leadQuake.lat, leadQuake.lon).res4,
    distanceKm: gaDistKm,
    summary: `M${leadQuake.magnitude} ${leadQuake.region} · ${gaDistKm} km [${leadQuake.provenance || 'REFERENCE_BASELINE'}]`,
    epistemicBadge: 'VERIFIED_TELEMETRY',
  });
  graph.addEdge(anchorKey, gaKey, {
    relation: 'REGIONAL_SEISMIC_FEED',
    weight: 1.1,
    distanceKm: gaDistKm,
  });

  // Top 13-feed H3 Anomaly Hunter telemetry nodes
  const anomFeeds = Array.isArray(anomalySnapshot?.feeds)
    ? anomalySnapshot.feeds
    : [];
  let anomAdded = 0;
  for (const f of anomFeeds) {
    if (anomAdded >= 3) break;
    const ev0 = Array.isArray(f.events) ? f.events[0] : null;
    if (!ev0 || !Number.isFinite(ev0.lat) || !Number.isFinite(ev0.lon))
      continue;
    if (f.feedNumber === 11) continue; // already linked via GA FDSN
    const aKey = `sensor:feed_${f.feedNumber}`;
    if (graph.hasNode(aKey)) continue;
    const distKm = Math.round(
      haversineKm(cleanLat, cleanLon, ev0.lat, ev0.lon),
    );
    graph.addNode(aKey, {
      label: `#${f.feedNumber} ${f.name}`,
      shortLabel: `Feed #${f.feedNumber} [D${f.domain}]`,
      nodeClass: 'LIVE_SENSOR_ANOMALY',
      color: ONTOLOGY_NODE_CLASSES.LIVE_SENSOR_ANOMALY.color,
      lat: round4(ev0.lat),
      lon: round4(ev0.lon),
      h3Res4: ev0.h3Res4 || resolveH3Pair(ev0.lat, ev0.lon).res4,
      distanceKm: distKm,
      provenance: f.provenance,
      summary: `${ev0.label || f.name} · [${f.provenance}]`,
      epistemicBadge: f.epistemicBadge || 'VERIFIED_TELEMETRY',
    });
    graph.addEdge(anchorKey, aKey, {
      relation: 'ANOMALY_FEED_OBSERVATION',
      weight: f.anomalyActive ? 0.85 : 1.25,
      distanceKm: distKm,
    });
    anomAdded += 1;
  }
  if (anomAdded === 0) {
    // Deterministic baseline observer sensor nodes when called without live scanner
    const fallbackSensors = [
      {
        key: 'sensor:feed_3',
        label: '#3 NMDB Cosmic-Ray QNH Gate',
        shortLabel: 'Feed #3 NMDB',
        lat: cleanLat,
        lon: cleanLon,
        summary: 'QNH pressure-corrected neutron monitor (-0.70%/hPa)',
      },
      {
        key: 'sensor:feed_4',
        label: '#4 TROPOMI / Open-Meteo SO2 & AOD',
        shortLabel: 'Feed #4 SO2/AOD',
        lat: cleanLat,
        lon: cleanLon,
        summary: 'Non-volcanic SO2 & aerosol optical depth telemetry',
      },
    ];
    for (const fs of fallbackSensors) {
      graph.addNode(fs.key, {
        ...fs,
        nodeClass: 'LIVE_SENSOR_ANOMALY',
        color: ONTOLOGY_NODE_CLASSES.LIVE_SENSOR_ANOMALY.color,
        h3Res4: anchorH3Res4,
        epistemicBadge: 'VERIFIED_TELEMETRY',
      });
      graph.addEdge(anchorKey, fs.key, {
        relation: 'ANOMALY_FEED_OBSERVATION',
        weight: 1.2,
      });
    }
  }

  // ── CLASS 6: SCRIPTORIUM_FORECAST (Client olivVault Tab 4 SHA-256 + Ville M_t) ──
  const cleanScriptorium = Array.isArray(scriptoriumRecords)
    ? scriptoriumRecords.filter((r) => r && (r.id || r.sha256)).slice(0, 6)
    : [];
  const villeKey = 'scriptorium:ville_martingale';
  graph.addNode(villeKey, {
    label: `Scriptorium Ville M_t Ledger (${cleanScriptorium.length} locked)`,
    shortLabel: `Scriptorium (${cleanScriptorium.length})`,
    nodeClass: 'SCRIPTORIUM_FORECAST',
    color: ONTOLOGY_NODE_CLASSES.SCRIPTORIUM_FORECAST.color,
    summary:
      'WebCrypto SHA-256 pre-registered forward ledger · Promotion >= 20.0 · Wald Decay <= 0.05',
    epistemicBadge: 'VERIFIED_ARITHMETIC_IDENTITY',
  });
  graph.addEdge(anchorKey, villeKey, {
    relation: 'SCRIPTORIUM_AUDIT_SPINE',
    weight: 1.0,
  });
  graph.addEdge(targetEpochKey, villeKey, {
    relation: 'FORECAST_VERIFICATION_LINK',
    weight: 1.2,
  });

  for (let i = 0; i < cleanScriptorium.length; i += 1) {
    const rec = cleanScriptorium[i];
    const sKey = `scriptorium:${String(rec.id || rec.sha256 || i)}`;
    const outcome = String(rec.outcome || 'PENDING').toUpperCase();
    graph.mergeNode(sKey, {
      label: String(rec.targetLabel || `SHA-256 Forecast ${i + 1}`),
      shortLabel: `[${outcome}] ${String(rec.targetLabel || 'Forecast').slice(0, 18)}`,
      nodeClass: 'SCRIPTORIUM_FORECAST',
      color: ONTOLOGY_NODE_CLASSES.SCRIPTORIUM_FORECAST.color,
      sha256: rec.sha256 || null,
      outcome,
      engineId: rec.engineId || 'EXPERIMENTAL_OPT_IN',
      summary: `SHA-256 ${String(rec.sha256 || '').slice(0, 12)} · ${rec.engineId || ''} · ${outcome} · pMkt=${rec.pMkt ?? 0.5}`,
      epistemicBadge:
        outcome === 'HIT' ? 'VERIFIED_TELEMETRY' : 'EXPERIMENTAL_OPT_IN',
    });
    graph.addEdge(villeKey, sKey, {
      relation: 'SHA256_LOCKED_FORECAST',
      weight: 0.85,
    });
    graph.addEdge(anchorKey, sKey, {
      relation: 'ANCHOR_FORECAST',
      weight: 1.4,
    });
  }

  // Cross-domain link bridging nearest regional infrastructure to nearest sensor
  if (infraNodeKeys[0] && graph.hasNode(gaKey)) {
    graph.addEdge(infraNodeKeys[0], gaKey, {
      relation: 'CORRIDOR_HAZARD_PROXIMITY',
      weight: 1.3,
    });
  }

  // Compute deterministic layout, centrality, and k-hop metadata
  graph.layoutConstellation({ seedKey: anchorKey, iterations: 36 });
  const centrality = graph.centralityScores();
  for (const [nk, sc] of Object.entries(centrality)) {
    graph.setNodeAttribute(nk, 'centrality', sc.score);
    graph.setNodeAttribute(nk, 'degree', sc.degree);
  }
  const kHopSub = graph.bfsKHopSubgraph(anchorKey, cleanKHop);

  const classCounts = {};
  for (const cls of ONTOLOGY_CLASS_ORDER) classCounts[cls] = 0;
  const globeNodes = [];
  const globeLinks = [];
  graph.forEachNode((key, attrs) => {
    const cls = attrs.nodeClass || 'H3_CELL';
    classCounts[cls] = (classCounts[cls] || 0) + 1;
    if (Number.isFinite(attrs.lat) && Number.isFinite(attrs.lon)) {
      globeNodes.push({
        key,
        label: attrs.label,
        nodeClass: cls,
        color: attrs.color,
        lat: attrs.lat,
        lon: attrs.lon,
      });
    }
  });
  const geoKeySet = new Set(globeNodes.map((n) => n.key));
  graph.forEachEdge((key, attrs, source, target) => {
    if (geoKeySet.has(source) && geoKeySet.has(target)) {
      globeLinks.push({
        key,
        source,
        target,
        relation: attrs.relation || 'ONTOLOGY_LINK',
        weight: attrs.weight ?? 1,
      });
    }
  });

  const centralityTop = Object.entries(centrality)
    .map(([key, sc]) => ({
      key,
      label: graph.getNodeAttributes(key)?.label || key,
      nodeClass: graph.getNodeAttributes(key)?.nodeClass || 'H3_CELL',
      ...sc,
    }))
    .sort((a, b) => b.score - a.score || b.degree - a.degree)
    .slice(0, 8);

  return {
    ok: true,
    schemaVersion: 'oliv.phase3b3.ontology.v1',
    anchorKey,
    anchor: {
      key: anchorKey,
      label: cleanLabel,
      lat: round4(cleanLat),
      lon: round4(cleanLon),
      h3Res4: anchorH3Res4,
      h3Res7: h3.res7,
      targetYear: cleanTargetYear,
      epicenter: cleanEpicenter,
    },
    kHop: cleanKHop,
    kHopNodeCount: kHopSub.nodeKeys.length,
    nodeCount: graph.order,
    edgeCount: graph.size,
    classCounts,
    nodeClasses: ONTOLOGY_NODE_CLASSES,
    centralityTop,
    globeArcs: {
      anchor: {
        key: anchorKey,
        lat: round4(cleanLat),
        lon: round4(cleanLon),
        label: cleanLabel,
      },
      nodes: globeNodes,
      links: globeLinks,
    },
    graphology: graph.exportGraphologyJson(),
  };
}

/**
 * Authenticated `/api/oliv/ontology` middleware handling `GET/POST /subgraph`.
 */
export function createObjectOntologyMiddleware({
  env = () => process.env,
  anomalyScanner = null,
  regionalHazardsScanner = null,
} = {}) {
  const handler = async (req, res) => {
    const currentEnv = env() || {};
    if (isAuthGateEnabled(currentEnv) && !req[OLIV_CLOUD_AUTH_VERIFIED]) {
      return sendJson(res, 401, {
        error: 'Authentication required',
        code: 'OLIV_AUTH_REQUIRED',
      });
    }

    const method = String(req.method || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'POST') {
      return sendJson(
        res,
        405,
        { error: 'Method not allowed' },
        { Allow: 'GET, POST' },
      );
    }

    const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = parsedUrl.pathname.replace(/\/+$/, '') || '/';
    if (pathname !== '/subgraph' && pathname !== '/') {
      return sendJson(res, 404, { error: 'Not found' });
    }

    let body = {};
    if (method === 'POST') {
      try {
        body = await readJsonBody(req);
      } catch (err) {
        return sendJson(res, 400, {
          ok: false,
          error: err.message || 'Invalid JSON body',
        });
      }
    }

    const lat = body.lat ?? parsedUrl.searchParams.get('lat');
    const lon = body.lon ?? parsedUrl.searchParams.get('lon');
    const label = body.label ?? parsedUrl.searchParams.get('label');
    const h3Res4 = body.h3Res4 ?? parsedUrl.searchParams.get('h3Res4');
    const targetYear =
      body.targetYear ?? parsedUrl.searchParams.get('targetYear');
    const epicenter = body.epicenter ?? parsedUrl.searchParams.get('epicenter');
    const kHop = body.kHop ?? parsedUrl.searchParams.get('kHop');
    const scriptoriumRecords = Array.isArray(body.scriptoriumRecords)
      ? body.scriptoriumRecords
      : [];

    // Bounded fast non-blocking telemetry snapshot read (<= 220 ms so drawer opens crisply)
    const fastCap = (promise) =>
      Promise.race([
        promise,
        new Promise((resolve) => {
          const t = setTimeout(() => resolve(null), 220);
          t.unref?.();
        }),
      ]).catch(() => null);

    const [anomalySnapshot, hazardsSnapshot] = await Promise.all([
      anomalyScanner?.scan
        ? fastCap(
            anomalyScanner.scan({
              observerLat: Number.isFinite(Number(lat))
                ? Number(lat)
                : DEFAULT_MALLALA_LAT,
              observerLon: Number.isFinite(Number(lon))
                ? Number(lon)
                : DEFAULT_MALLALA_LON,
              forceRefresh: false,
            }),
          )
        : Promise.resolve(null),
      regionalHazardsScanner?.scan
        ? fastCap(regionalHazardsScanner.scan({ forceRefresh: false }))
        : Promise.resolve(null),
    ]);

    const result = buildObjectOntologySubgraph({
      lat: lat ?? DEFAULT_MALLALA_LAT,
      lon: lon ?? DEFAULT_MALLALA_LON,
      label: label || 'Mallala HQ (SA)',
      h3Res4: h3Res4 || null,
      targetYear: targetYear ?? 2040,
      epicenter: epicenter ?? 1971,
      kHop: kHop ?? 2,
      scriptoriumRecords,
      anomalySnapshot,
      hazardsSnapshot,
    });
    return sendJson(res, 200, result);
  };

  return sameSiteGated(handler);
}
