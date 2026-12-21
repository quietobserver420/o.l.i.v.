/**
 * Stage 3.0.2 — Multi-Source Full Takeoff Flight Trails, Departure-Airport
 * Origin Arcs, Anchored Vessel Jitter Suppression & Zero-Allocation Port-Berth
 * Label De-Cluttering (`src/oliv/craftTrails.mjs`).
 *
 * Strictly isolated pure browser ES module (zero Node builtins, zero server
 * imports, zero renderer-library namespace bindings — all rendering flows
 * through `window.__olivRenderBridge.setCraftBackfillTrail` using pre-allocated
 * buffers):
 *  - Listens to upstream selection events (`gev:awareness-subject-selected`,
 *    `gev:awareness-subject-cleared`, `gev:entity-selected`,
 *    `gev:entity-selection-cleared`).
 *  - Fetches `/api/oliv/tracks/aircraft?icao24=<hex>&callsign=&origin=&dest=`
 *    or `/api/oliv/tracks/vessel?mmsi=<mmsi>&speed=<kt>` strictly on demand.
 *  - Enforces honest `TAKEOFF` (`onGround || alt <= 1500 ft`) vs
 *    `TRACK START · FLxxx / xxxx ft` labeling and renders dashed geodesic
 *    departure-airport origin arcs (`<ORIGIN> DEP` -> `TRACK START`) whenever
 *    origin airport coordinates are known and the earliest radar fix is
 *    airborne `> 15 km` away.
 *  - Requests extended `72h–168h` Open Waters history for anchored vessels
 *    (`speed < 0.5 kt`), suppresses `< 80 m` anchor-swing jitter spikes, and
 *    renders a clean offset `ANCHORED` badge when filtered displacement is
 *    `< 300 m`.
 *  - Installs zero-allocation `window.__OLIV_DECLUTTER_VESSEL_LABELS__` to
 *    suppress overlapping stationary moored vessel nameplates in crowded ports
 *    while preserving moving and selected vessels.
 */

const CONTROLLER_SYMBOL = Symbol.for('oliv.craftTrails.v301');
const MAX_CLIENT_CRAFTS = 64;
const MAX_CLIENT_POINTS_PER_CRAFT = 120;
const MAX_MERGED_CLIENT_POINTS = 1024;
const FEET_PER_METER = 3.280839895;
const EARTH_RADIUS_M = 6_378_137.0;

export const TAKEOFF_GROUND_ALT_FEET = 1_500;
export const ORIGIN_ARC_MIN_DISTANCE_KM = 15;
export const ANCHOR_SPEED_THRESHOLD_KT = 0.5;
export const ANCHOR_JITTER_RADIUS_M = 80;
export const ANCHOR_MIN_DISPLACEMENT_M = 300;

// Reusable module-level numeric Set for zero-allocation per-frame vessel label declutter
const _occupiedVesselCells = new Set();

function finiteNum(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function haversineMeters(lat1, lon1, lat2, lon2) {
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const r1 = lat1 * toRad;
  const r2 = lat2 * toRad;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(r1) * Math.cos(r2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return (
    2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)))
  );
}

function normalizeClientPoint(pt, defaultSource = 'client_live') {
  if (!pt || typeof pt !== 'object') return null;
  const lat = finiteNum(pt.lat ?? pt.latitude);
  const lon = finiteNum(pt.lon ?? pt.lng ?? pt.longitude);
  if (
    lat === null ||
    lon === null ||
    Math.abs(lat) > 90 ||
    Math.abs(lon) > 180 ||
    (lat === 0 && lon === 0)
  ) {
    return null;
  }
  const rawT = finiteNum(pt.t ?? pt.time ?? pt.timestamp);
  const t =
    rawT !== null
      ? rawT > 10_000_000_000
        ? Math.floor(rawT / 1000)
        : Math.floor(rawT)
      : Math.floor(Date.now() / 1000);
  const altMeters = finiteNum(pt.altMeters ?? pt.alt ?? pt.altitude);
  const speed = finiteNum(pt.speed ?? pt.sog ?? pt.gs);
  const onGround = Boolean(pt.onGround ?? pt.on_ground ?? false);
  return {
    t,
    lat: Math.round(lat * 1e5) / 1e5,
    lon: Math.round(lon * 1e5) / 1e5,
    ...(altMeters !== null
      ? { altMeters: Math.max(0, Math.round(altMeters)) }
      : {}),
    ...(speed !== null ? { speed: Math.round(speed * 10) / 10 } : {}),
    ...(onGround ? { onGround: true } : {}),
    source: String(pt.source || defaultSource),
  };
}

/**
 * Parse route strings like `"MEL → ADL"`, `"MEL -> ADL"`, `"YMML - YPAD"`
 * into `{ origin, dest }`.
 */
export function parseRouteCodes(rawRoute) {
  if (!rawRoute || typeof rawRoute !== 'string') {
    return { origin: '', dest: '' };
  }
  const m = rawRoute
    .trim()
    .toUpperCase()
    .match(/\b([A-Z0-9]{3,4})\s*(?:→|->|—|–|-|TO)\s*([A-Z0-9]{3,4})\b/);
  if (!m) return { origin: '', dest: '' };
  return { origin: m[1], dest: m[2] };
}

/**
 * Honest `TAKEOFF` vs `TRACK START · FLxxx / xxxx ft` label classification and
 * departure-airport dashed geodesic origin arc builder.
 */
export function classifyAircraftOrigin(
  points = [],
  {
    callsign = '',
    originAirport = null,
    serverOriginStatus = null,
    arcColor = '#F59E0B',
  } = {},
) {
  const first = Array.isArray(points) && points.length > 0 ? points[0] : null;
  const cleanCall = String(callsign || '').trim();
  const prefix = cleanCall ? `${cleanCall} ` : '';
  if (!first) {
    return {
      startsOnGround: false,
      firstAltFeet: null,
      labelKind: 'TRACK_START',
      originLabel: `${prefix}TRACK START`,
      originArc: null,
    };
  }
  const firstAltFeet =
    first.altMeters !== undefined && first.altMeters !== null
      ? Math.round(first.altMeters * FEET_PER_METER)
      : null;
  const startsOnGround = Boolean(
    first.onGround === true ||
    (firstAltFeet !== null && firstAltFeet <= TAKEOFF_GROUND_ALT_FEET),
  );

  let originLabel = `${prefix}TAKEOFF`;
  if (!startsOnGround) {
    if (firstAltFeet !== null && firstAltFeet >= 10_000) {
      const fl = String(Math.round(firstAltFeet / 100)).padStart(3, '0');
      originLabel = `${prefix}TRACK START · FL${fl}`;
    } else if (firstAltFeet !== null && firstAltFeet > 0) {
      originLabel = `${prefix}TRACK START · ${firstAltFeet} ft`;
    } else {
      originLabel = `${prefix}TRACK START`;
    }
  }

  let originArc = null;
  if (!startsOnGround) {
    if (
      serverOriginStatus?.originArc &&
      Number.isFinite(serverOriginStatus.originArc.fromLat) &&
      Number.isFinite(serverOriginStatus.originArc.fromLon)
    ) {
      const sArc = serverOriginStatus.originArc;
      const distKm =
        haversineMeters(sArc.fromLat, sArc.fromLon, first.lat, first.lon) /
        1000;
      if (distKm > ORIGIN_ARC_MIN_DISTANCE_KM) {
        originArc = {
          fromCode: sArc.fromCode || '',
          fromName: sArc.fromName || '',
          fromLat: sArc.fromLat,
          fromLon: sArc.fromLon,
          toLat: first.lat,
          toLon: first.lon,
          toAltMeters: first.altMeters ?? 0,
          distanceKm: Math.round(distKm * 10) / 10,
          label: sArc.label || `${sArc.fromCode || 'ORIG'} DEP`, // i18n-ignore: aviation departure code
          color: arcColor,
        };
      }
    } else if (
      originAirport &&
      Number.isFinite(originAirport.lat) &&
      Number.isFinite(originAirport.lon)
    ) {
      const distKm =
        haversineMeters(
          originAirport.lat,
          originAirport.lon,
          first.lat,
          first.lon,
        ) / 1000;
      if (distKm > ORIGIN_ARC_MIN_DISTANCE_KM) {
        const depCode =
          originAirport.iata ||
          originAirport.icao ||
          originAirport.code ||
          'DEP';
        originArc = {
          fromCode: depCode,
          fromName: originAirport.name || depCode,
          fromLat: originAirport.lat,
          fromLon: originAirport.lon,
          toLat: first.lat,
          toLon: first.lon,
          toAltMeters: first.altMeters ?? 0,
          distanceKm: Math.round(distKm * 10) / 10,
          label: `${depCode} DEP`, // i18n-ignore: aviation departure code
          color: arcColor,
        };
      }
    }
  }

  return {
    startsOnGround,
    firstAltFeet,
    labelKind: startsOnGround ? 'TAKEOFF' : 'TRACK_START',
    originLabel,
    originArc,
  };
}

/**
 * Filter `< 80 m` stationary AIS anchor-swing jitter spikes on client-merged
 * vessel tracks and suppress wake spikes whenever total displacement is `< 300 m`.
 */
export function filterClientVesselAnchorJitter(
  points = [],
  speedKt = null,
  {
    jitterRadiusM = ANCHOR_JITTER_RADIUS_M,
    minDisplacementM = ANCHOR_MIN_DISPLACEMENT_M,
    anchorSpeedKt = ANCHOR_SPEED_THRESHOLD_KT,
  } = {},
) {
  const sorted = Array.isArray(points)
    ? [...points]
        .filter((p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon))
        .sort((a, b) => (a.t || 0) - (b.t || 0))
    : [];
  const latestSpeed =
    speedKt !== null && Number.isFinite(Number(speedKt))
      ? Number(speedKt)
      : sorted.length > 0 && Number.isFinite(sorted[sorted.length - 1].speed)
        ? sorted[sorted.length - 1].speed
        : null;
  const isAnchored = latestSpeed !== null && latestSpeed < anchorSpeedKt;
  if (sorted.length === 0) {
    return {
      points: [],
      isAnchored,
      totalDisplacementMeters: 0,
      suppressWakeSpike: isAnchored,
      statusBadge: isAnchored ? 'ANCHORED' : null,
    };
  }
  const filtered = [];
  for (let i = 0; i < sorted.length; i += 1) {
    const pt = sorted[i];
    if (filtered.length === 0) {
      filtered.push(pt);
      continue;
    }
    const prev = filtered[filtered.length - 1];
    const stepM = haversineMeters(prev.lat, prev.lon, pt.lat, pt.lon);
    const ptStationary =
      (pt.speed !== undefined &&
        pt.speed !== null &&
        pt.speed < anchorSpeedKt) ||
      (isAnchored && (pt.speed === undefined || pt.speed === null));
    if (ptStationary && stepM < jitterRadiusM) continue;
    filtered.push(pt);
  }
  const anchorRef = sorted[sorted.length - 1];
  let maxDispM = 0;
  for (let i = 0; i < filtered.length; i += 1) {
    const d = haversineMeters(
      filtered[i].lat,
      filtered[i].lon,
      anchorRef.lat,
      anchorRef.lon,
    );
    if (d > maxDispM) maxDispM = d;
  }
  const totalDisplacementMeters = Math.round(maxDispM);
  const suppressWakeSpike =
    isAnchored && totalDisplacementMeters < minDisplacementM;
  return {
    points: suppressWakeSpike ? [anchorRef] : filtered,
    isAnchored,
    totalDisplacementMeters,
    suppressWakeSpike,
    statusBadge: isAnchored ? 'ANCHORED' : null,
  };
}

/**
 * Zero-allocation in-place de-cluttering of overlapping stationary (`< 0.5 kt`)
 * port-berth vessel detection callouts (`P.T. KOTOR` harbor pile-ups).
 *
 * Always preserves:
 *  - The selected vessel (`obj.sourceId === selectedId`)
 *  - Every moving vessel (`speed >= 0.5 kt`)
 *  - Close dockside inspection (`cameraHeightM < 1_500 m`)
 *  - One representative stationary vessel per altitude-scaled harbor cell
 */
export function declutterStationaryVesselLabels(
  objects,
  selectedId = null,
  cameraHeightM = 20_000,
) {
  if (!Array.isArray(objects) || objects.length <= 1) return 0;
  const altM =
    typeof cameraHeightM === 'number' && Number.isFinite(cameraHeightM)
      ? cameraHeightM
      : 20_000;
  if (altM < 1_500) return 0;

  let cellDeg = 0.008;
  if (altM >= 350_000) cellDeg = 0.35;
  else if (altM >= 80_000) cellDeg = 0.12;
  else if (altM >= 15_000) cellDeg = 0.035;

  const invCell = 1 / cellDeg;
  let suppressed = 0;
  _occupiedVesselCells.clear();

  for (let i = 0; i < objects.length; i += 1) {
    const obj = objects[i];
    if (!obj || obj.skipLabel) continue;
    if (selectedId != null && obj.sourceId === selectedId) continue;
    const spd = obj._labelSpeed;
    // Always preserve moving vessels (`>= 0.5 kt`)
    if (
      typeof spd === 'number' &&
      Number.isFinite(spd) &&
      spd >= ANCHOR_SPEED_THRESHOLD_KT
    ) {
      continue;
    }
    const lat = obj.lat;
    const lon = obj.lon;
    if (typeof lat !== 'number' || typeof lon !== 'number') continue;
    const latBin = Math.floor((lat + 90) * invCell);
    const lonBin = Math.floor((lon + 180) * invCell);
    const cellKey = latBin * 1_048_576 + lonBin;
    if (_occupiedVesselCells.has(cellKey)) {
      obj.skipLabel = true;
      suppressed += 1;
    } else {
      _occupiedVesselCells.add(cellKey);
    }
  }
  _occupiedVesselCells.clear();
  return suppressed;
}

/**
 * Tier 3 chronological deduplicated merge combining server history points and
 * client live session points.
 */
export function mergeClientAndServerTrackPoints(
  serverPoints = [],
  clientPoints = [],
  maxPoints = MAX_MERGED_CLIENT_POINTS,
) {
  const combined = [];
  for (const raw of Array.isArray(serverPoints) ? serverPoints : []) {
    const pt = normalizeClientPoint(raw, 'server_history');
    if (pt) combined.push(pt);
  }
  for (const raw of Array.isArray(clientPoints) ? clientPoints : []) {
    const pt = normalizeClientPoint(raw, 'client_live');
    if (pt) combined.push(pt);
  }
  if (combined.length === 0) return [];
  combined.sort((a, b) => a.t - b.t);

  const deduped = [];
  for (const pt of combined) {
    const prev = deduped[deduped.length - 1];
    if (
      prev &&
      Math.abs(pt.t - prev.t) <= 2 &&
      Math.abs(pt.lat - prev.lat) < 0.00025 &&
      Math.abs(pt.lon - prev.lon) < 0.00025
    ) {
      if (
        (prev.altMeters === undefined && pt.altMeters !== undefined) ||
        (!prev.onGround && pt.onGround)
      ) {
        deduped[deduped.length - 1] = pt;
      }
      continue;
    }
    deduped.push(pt);
  }

  if (deduped.length <= maxPoints) return deduped;
  const thinned = [];
  const step = (deduped.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints; i += 1) {
    const idx = i === maxPoints - 1 ? deduped.length - 1 : Math.floor(i * step);
    thinned.push(deduped[idx]);
  }
  return thinned;
}

function extractIcao24(detail) {
  const raw = String(
    detail?.icao24 ?? detail?.properties?.icao24 ?? detail?.id ?? '',
  )
    .replace(/^flight[-_:]/i, '')
    .replace(/^mil[-_:]/i, '')
    .trim()
    .toLowerCase();
  return /^[0-9a-f]{4,8}$/.test(raw) ? raw : null;
}

function extractMmsi(detail) {
  const raw = String(
    detail?.mmsi ??
      detail?.properties?.mmsi ??
      detail?.properties?.vesselId ??
      detail?.id ??
      '',
  )
    .replace(/\D/g, '')
    .trim();
  return /^\d{5,10}$/.test(raw) ? raw : null;
}

function readFlightContextRoute(targetWindow, icao24) {
  try {
    const entities = targetWindow?.__gevContextStore?.entities;
    const entry =
      entities?.get?.(icao24) ||
      entities?.get?.(String(icao24 || '').toUpperCase()) ||
      null;
    const props = entry?.properties || {};
    const parsed = parseRouteCodes(props.route || '');
    return {
      callsign: String(props.callsign || entry?.title || '').trim(),
      origin: String(props.origin || parsed.origin || '').trim(),
      dest: String(props.destination || props.dest || parsed.dest || '').trim(),
    };
  } catch {
    return { callsign: '', origin: '', dest: '' };
  }
}

/**
 * Install the on-demand craft backfill trail listener and zero-allocation
 * port-berth vessel label declutter hook onto `targetWindow`.
 */
export function installCraftTrails(
  targetWindow = globalThis,
  { fetchImpl = null } = {},
) {
  if (!targetWindow) return null;
  if (targetWindow[CONTROLLER_SYMBOL]) return targetWindow[CONTROLLER_SYMBOL];

  const doFetch = (...args) => {
    const fn =
      fetchImpl || targetWindow.fetch?.bind(targetWindow) || globalThis.fetch;
    return fn(...args);
  };
  const getRenderBridge = () => targetWindow.__olivRenderBridge || null;

  // Expose zero-allocation stationary port-berth vessel label declutterer
  targetWindow.__OLIV_DECLUTTER_VESSEL_LABELS__ =
    declutterStationaryVesselLabels;
  if (globalThis !== targetWindow) {
    globalThis.__OLIV_DECLUTTER_VESSEL_LABELS__ =
      declutterStationaryVesselLabels;
  }

  const liveSessionPoints = new Map();
  const activeControllers = {
    aircraft: null,
    vessel: null,
  };
  let routeRecheckTimer = null;
  let activeAircraftId = null;
  const state = {
    aircraft: null,
    vessel: null,
    fetchCount: 0,
  };
  let disposed = false;

  const recordLivePoint = (kind, id, point) => {
    const key = `${kind}:${String(id || '').toLowerCase()}`;
    const norm = normalizeClientPoint(point, 'client_live');
    if (!key || !norm) return [];
    let list = liveSessionPoints.get(key);
    if (!list) {
      if (liveSessionPoints.size >= MAX_CLIENT_CRAFTS) {
        const oldestKey = liveSessionPoints.keys().next().value;
        if (oldestKey !== undefined) liveSessionPoints.delete(oldestKey);
      }
      list = [];
    } else {
      liveSessionPoints.delete(key);
    }
    const last = list[list.length - 1];
    if (
      !last ||
      Math.abs(norm.t - last.t) >= 2 ||
      Math.abs(norm.lat - last.lat) >= 0.0003 ||
      Math.abs(norm.lon - last.lon) >= 0.0003
    ) {
      list.push(norm);
      if (list.length > MAX_CLIENT_POINTS_PER_CRAFT) {
        list.splice(0, list.length - MAX_CLIENT_POINTS_PER_CRAFT);
      }
    }
    liveSessionPoints.set(key, list);
    return [...list];
  };

  const getLivePoints = (kind, id) => {
    const key = `${kind}:${String(id || '').toLowerCase()}`;
    const list = liveSessionPoints.get(key);
    return Array.isArray(list) ? [...list] : [];
  };

  const renderBackfill = ({
    kind,
    id,
    points,
    color,
    source,
    originLabel,
    originArc = null,
    originPixelOffset = null,
    anchoredOnly = false,
    statusBadge = '',
    anchorPosition = null,
    originStatus = null,
    lookbackHours = null,
  }) => {
    const bridge = getRenderBridge();
    const renderedCount =
      bridge?.setCraftBackfillTrail?.({
        kind,
        id,
        points,
        color,
        source,
        originLabel,
        originArc,
        originPixelOffset,
        anchoredOnly,
        statusBadge,
        anchorPosition,
      }) ?? 0;
    state[kind] = {
      kind,
      id,
      pointCount: points.length,
      renderedCount,
      source: source || 'unknown',
      originLabel: originLabel || '',
      hasOriginArc: Boolean(originArc),
      originArc: originArc ? { ...originArc } : null,
      originStatus: originStatus ? { ...originStatus } : null,
      anchoredOnly: Boolean(anchoredOnly),
      statusBadge: statusBadge || '',
      lookbackHours,
      updatedAt: Date.now(),
    };
    return state[kind];
  };

  const fetchAndRender = async ({
    kind,
    id,
    endpoint,
    color,
    callsign = '',
    vesselLabel = '',
    speedKt = null,
    livePoint = null,
    clientPoints = null,
  }) => {
    if (disposed || !id) return null;
    if (livePoint) recordLivePoint(kind, id, livePoint);
    if (Array.isArray(clientPoints)) {
      for (const cp of clientPoints) {
        recordLivePoint(kind, id, cp);
      }
    }
    try {
      activeControllers[kind]?.abort?.();
    } catch {
      /* ignore abort errors */
    }
    const ac =
      typeof AbortController === 'function' ? new AbortController() : null;
    activeControllers[kind] = ac;
    state.fetchCount += 1;

    let serverPoints = [];
    let source = 'client_live_only';
    let resolvedCallsign = String(callsign || '').trim();
    let resolvedVesselName = String(vesselLabel || '').trim();
    let serverOriginAirport = null;
    let serverOriginStatus = null;
    let serverAnchoredSuppressed = false;
    let serverLookbackHours = null;

    try {
      const resp = await doFetch(endpoint, {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
        ...(ac ? { signal: ac.signal } : {}),
      });
      if (resp && resp.ok) {
        const data = await resp.json().catch(() => null);
        if (data && Array.isArray(data.points)) {
          serverPoints = data.points;
          source = data.source || source;
          if (kind === 'aircraft') {
            if (data.callsign) resolvedCallsign = String(data.callsign).trim();
            if (data.originAirport) serverOriginAirport = data.originAirport;
            if (data.originStatus) serverOriginStatus = data.originStatus;
          } else if (kind === 'vessel') {
            if (data.vesselName) {
              resolvedVesselName = String(data.vesselName).trim();
            }
            if (data.anchoredSuppressed) serverAnchoredSuppressed = true;
            if (Number.isFinite(Number(data.lookbackHours))) {
              serverLookbackHours = Number(data.lookbackHours);
            }
          }
        }
      }
    } catch (err) {
      if (err?.name === 'AbortError') return null;
      /* fall back cleanly to client live points */
    } finally {
      if (activeControllers[kind] === ac) {
        activeControllers[kind] = null;
      }
    }

    if (disposed) return null;
    const merged = mergeClientAndServerTrackPoints(
      serverPoints,
      getLivePoints(kind, id),
    );

    if (kind === 'aircraft') {
      const originMeta = classifyAircraftOrigin(merged, {
        callsign: resolvedCallsign,
        originAirport: serverOriginAirport,
        serverOriginStatus,
        arcColor: '#F59E0B',
      });
      return renderBackfill({
        kind: 'aircraft',
        id,
        points: merged,
        color,
        source,
        originLabel: originMeta.originLabel,
        originArc: originMeta.originArc,
        originPixelOffset: { x: 22, y: -26 },
        originStatus: originMeta,
      });
    }

    // Vessel wake jitter filtering & anchored spike suppression
    const jitter = filterClientVesselAnchorJitter(merged, speedKt);
    const shouldSuppressSpike =
      jitter.suppressWakeSpike ||
      (serverAnchoredSuppressed &&
        jitter.totalDisplacementMeters < ANCHOR_MIN_DISPLACEMENT_M);
    if (shouldSuppressSpike) {
      const anchorPt =
        jitter.points[jitter.points.length - 1] ||
        livePoint ||
        merged[merged.length - 1] ||
        null;
      const badge = resolvedVesselName
        ? `${resolvedVesselName} · ANCHORED`
        : 'ANCHORED';
      return renderBackfill({
        kind: 'vessel',
        id,
        points: [],
        color,
        source,
        originLabel: badge,
        anchoredOnly: true,
        statusBadge: badge,
        anchorPosition: anchorPt,
        originPixelOffset: { x: 28, y: -26 },
        lookbackHours: serverLookbackHours,
      });
    }

    const depLabel = resolvedVesselName
      ? `${resolvedVesselName} DEP`
      : 'DEPARTURE';
    return renderBackfill({
      kind: 'vessel',
      id,
      points: jitter.points,
      color,
      source,
      originLabel: depLabel,
      originPixelOffset: { x: 22, y: -22 },
      statusBadge: jitter.statusBadge || '',
      lookbackHours: serverLookbackHours,
    });
  };

  const selectAircraft = (icao24, opts = {}) => {
    const clean = extractIcao24({ icao24 });
    if (!clean) return Promise.resolve(null);
    activeAircraftId = clean;
    const ctxMeta = readFlightContextRoute(targetWindow, clean);
    const parsedRoute = parseRouteCodes(opts.route || '');
    const callsign = String(
      opts.callsign || opts.label || ctxMeta.callsign || '',
    ).trim();
    const origin = String(
      opts.origin || parsedRoute.origin || ctxMeta.origin || '',
    )
      .trim()
      .toUpperCase();
    const dest = String(opts.dest || parsedRoute.dest || ctxMeta.dest || '')
      .trim()
      .toUpperCase();
    const params = new URLSearchParams({ icao24: clean });
    if (callsign) params.set('callsign', callsign);
    if (origin) params.set('origin', origin);
    if (dest) params.set('dest', dest);

    return fetchAndRender({
      kind: 'aircraft',
      id: clean,
      endpoint: `/api/oliv/tracks/aircraft?${params.toString()}`,
      color: opts.isMilitary ? '#F59E0B' : '#38BDF8',
      callsign,
      livePoint: opts.livePoint || null,
      clientPoints: opts.clientPoints || null,
    });
  };

  const selectVessel = (mmsi, opts = {}) => {
    const clean = extractMmsi({ mmsi });
    if (!clean) return Promise.resolve(null);
    const speedKt = finiteNum(opts.speedKt ?? opts.speed);
    const params = new URLSearchParams({ mmsi: clean });
    if (speedKt !== null) params.set('speed', String(speedKt));
    if (opts.hours && Number.isFinite(Number(opts.hours))) {
      params.set('hours', String(Math.round(Number(opts.hours))));
    } else if (speedKt !== null && speedKt < ANCHOR_SPEED_THRESHOLD_KT) {
      params.set('hours', '168');
    }
    return fetchAndRender({
      kind: 'vessel',
      id: clean,
      endpoint: `/api/oliv/tracks/vessel?${params.toString()}`,
      color: '#22D3EE',
      vesselLabel: opts.label || '',
      speedKt,
      livePoint: opts.livePoint || null,
      clientPoints: opts.clientPoints || null,
    });
  };

  const clear = (kind = null) => {
    const kinds = kind ? [kind] : ['aircraft', 'vessel'];
    for (const k of kinds) {
      if (k === 'aircraft') {
        activeAircraftId = null;
        if (routeRecheckTimer !== null) {
          clearTimeout(routeRecheckTimer);
          routeRecheckTimer = null;
        }
      }
      try {
        activeControllers[k]?.abort?.();
      } catch {
        /* ignore abort errors */
      }
      activeControllers[k] = null;
      state[k] = null;
      getRenderBridge()?.clearCraftBackfillTrail?.(k);
    }
  };

  const onAwarenessSelected = (ev) => {
    const detail = ev?.detail;
    if (!detail) return;
    const layerId = String(detail.layerId || '').toLowerCase();
    if (layerId !== 'flights' && layerId !== 'military') return;
    const icao24 = extractIcao24(detail);
    if (!icao24) return;
    const pos = detail.position || null;
    const parsedRoute = parseRouteCodes(
      detail.route || detail.properties?.route || '',
    );
    const initialOrigin =
      detail.origin || detail.properties?.origin || parsedRoute.origin || '';
    const initialDest =
      detail.dest ||
      detail.destination ||
      detail.properties?.dest ||
      detail.properties?.destination ||
      parsedRoute.dest ||
      '';
    const livePoint = pos
      ? {
          lat: pos.lat ?? pos.latitude,
          lon: pos.lon ?? pos.longitude,
          altMeters: pos.altMeters ?? pos.altitude ?? 0,
        }
      : null;

    if (routeRecheckTimer !== null) {
      clearTimeout(routeRecheckTimer);
      routeRecheckTimer = null;
    }

    queueMicrotask(() => {
      if (disposed) return;
      const ctx = readFlightContextRoute(targetWindow, icao24);
      const resolvedOrigin = initialOrigin || ctx.origin;
      const resolvedDest = initialDest || ctx.dest;
      void selectAircraft(icao24, {
        isMilitary: layerId === 'military',
        label: detail.label || ctx.callsign || '',
        origin: resolvedOrigin,
        dest: resolvedDest,
        livePoint,
      });
      // One lightweight re-check after async adsbdb route enrichment settles
      if (!resolvedOrigin) {
        const setT =
          typeof targetWindow.setTimeout === 'function'
            ? targetWindow.setTimeout.bind(targetWindow)
            : setTimeout;
        routeRecheckTimer = setT(() => {
          routeRecheckTimer = null;
          if (disposed || activeAircraftId !== icao24) return;
          const lateCtx = readFlightContextRoute(targetWindow, icao24);
          if (lateCtx.origin) {
            void selectAircraft(icao24, {
              isMilitary: layerId === 'military',
              label: detail.label || lateCtx.callsign || '',
              origin: lateCtx.origin,
              dest: lateCtx.dest,
              livePoint,
            });
          }
        }, 1600);
      }
    });
  };

  const onAwarenessCleared = (ev) => {
    const layerId = String(ev?.detail?.layerId || '').toLowerCase();
    if (!layerId || layerId === 'flights' || layerId === 'military') {
      clear('aircraft');
    }
  };

  const onEntitySelected = (ev) => {
    const detail = ev?.detail;
    if (!detail) return;
    const layerId = String(detail.layerId || '').toLowerCase();
    if (layerId === 'ais-live-vessels' || layerId === 'vessels') {
      const mmsi = extractMmsi(detail);
      if (!mmsi) return;
      const speedKt = finiteNum(
        detail.speedKt ??
          detail.properties?.speedKt ??
          detail.properties?.speed ??
          detail.properties?.sog,
      );
      void selectVessel(mmsi, {
        label: detail.name || detail.properties?.name || '',
        speedKt,
        livePoint:
          Number.isFinite(detail.latitude) && Number.isFinite(detail.longitude)
            ? {
                lat: detail.latitude,
                lon: detail.longitude,
                altMeters: 0,
                ...(speedKt !== null ? { speed: speedKt } : {}),
              }
            : null,
      });
    }
  };

  const onEntityCleared = (ev) => {
    const detail = ev?.detail || {};
    if (detail.reason === 'evicted') return;
    const layerId = String(detail.layerId || '').toLowerCase();
    if (!layerId || layerId === 'ais-live-vessels' || layerId === 'vessels') {
      clear('vessel');
    }
  };

  targetWindow.addEventListener?.(
    'gev:awareness-subject-selected',
    onAwarenessSelected,
  );
  targetWindow.addEventListener?.(
    'gev:awareness-subject-cleared',
    onAwarenessCleared,
  );
  targetWindow.addEventListener?.('gev:entity-selected', onEntitySelected);
  targetWindow.addEventListener?.(
    'gev:entity-selection-cleared',
    onEntityCleared,
  );

  const controller = {
    selectAircraft,
    selectVessel,
    recordLivePoint,
    declutterStationaryVesselLabels,
    clear,
    getState: () => ({
      aircraft: state.aircraft ? { ...state.aircraft } : null,
      vessel: state.vessel ? { ...state.vessel } : null,
      fetchCount: state.fetchCount,
    }),
    disconnect() {
      if (disposed) return;
      disposed = true;
      clear();
      targetWindow.removeEventListener?.(
        'gev:awareness-subject-selected',
        onAwarenessSelected,
      );
      targetWindow.removeEventListener?.(
        'gev:awareness-subject-cleared',
        onAwarenessCleared,
      );
      targetWindow.removeEventListener?.(
        'gev:entity-selected',
        onEntitySelected,
      );
      targetWindow.removeEventListener?.(
        'gev:entity-selection-cleared',
        onEntityCleared,
      );
      delete targetWindow[CONTROLLER_SYMBOL];
      if (targetWindow.olivCraftTrails === controller) {
        delete targetWindow.olivCraftTrails;
      }
    },
  };

  targetWindow[CONTROLLER_SYMBOL] = controller;
  targetWindow.olivCraftTrails = controller;
  return controller;
}
