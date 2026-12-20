/**
 * Stage 3.0.1 — On-Demand Full Takeoff Flight Trails & Full Departure Ship Wakes
 * (`src/oliv/craftTrails.mjs`).
 *
 * Strictly isolated pure browser ES module (zero Node builtins, zero server
 * imports, zero Cesium imports — all rendering flows through
 * `window.__olivRenderBridge.setCraftBackfillTrail` using pre-allocated buffers):
 *  - Listens to upstream selection events (`gev:awareness-subject-selected`,
 *    `gev:awareness-subject-cleared`, `gev:entity-selected`,
 *    `gev:entity-selection-cleared`).
 *  - Fetches `/api/oliv/tracks/aircraft?icao24=<hex>` or
 *    `/api/oliv/tracks/vessel?mmsi=<mmsi>` strictly on demand when a craft is
 *    selected or followed — NEVER bulk-polls unselected craft.
 *  - Performs Tier 3 chronological deduplicated merge with client live session
 *    points before passing the full origin-to-present polyline to the render
 *    bridge.
 */

const CONTROLLER_SYMBOL = Symbol.for('oliv.craftTrails.v301');
const MAX_CLIENT_CRAFTS = 64;
const MAX_CLIENT_POINTS_PER_CRAFT = 120;
const MAX_MERGED_CLIENT_POINTS = 1024;

function finiteNum(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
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
  return {
    t,
    lat: Math.round(lat * 1e5) / 1e5,
    lon: Math.round(lon * 1e5) / 1e5,
    ...(altMeters !== null
      ? { altMeters: Math.max(0, Math.round(altMeters)) }
      : {}),
    source: String(pt.source || defaultSource),
  };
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
      if (prev.altMeters === undefined && pt.altMeters !== undefined) {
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

/**
 * Install the on-demand craft backfill trail listener onto `targetWindow`.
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

  const liveSessionPoints = new Map();
  const activeControllers = {
    aircraft: null,
    vessel: null,
  };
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

  const renderBackfill = ({ kind, id, points, color, source, originLabel }) => {
    const bridge = getRenderBridge();
    const renderedCount =
      bridge?.setCraftBackfillTrail?.({
        kind,
        id,
        points,
        color,
        source,
        originLabel,
      }) ?? 0;
    state[kind] = {
      kind,
      id,
      pointCount: points.length,
      renderedCount,
      source: source || 'unknown',
      updatedAt: Date.now(),
    };
    return state[kind];
  };

  const fetchAndRender = async ({
    kind,
    id,
    endpoint,
    color,
    originLabel,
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
    let label = originLabel;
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
          if (kind === 'aircraft' && data.callsign) {
            label = `${data.callsign} TAKEOFF`;
          } else if (kind === 'vessel' && data.vesselName) {
            label = `${data.vesselName} DEP`;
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
    return renderBackfill({
      kind,
      id,
      points: merged,
      color,
      source,
      originLabel: label,
    });
  };

  const selectAircraft = (icao24, opts = {}) => {
    const clean = extractIcao24({ icao24 });
    if (!clean) return Promise.resolve(null);
    return fetchAndRender({
      kind: 'aircraft',
      id: clean,
      endpoint: `/api/oliv/tracks/aircraft?icao24=${encodeURIComponent(clean)}`,
      color: opts.isMilitary ? '#F59E0B' : '#38BDF8',
      originLabel: opts.label ? `${opts.label} TAKEOFF` : 'TAKEOFF',
      livePoint: opts.livePoint || null,
      clientPoints: opts.clientPoints || null,
    });
  };

  const selectVessel = (mmsi, opts = {}) => {
    const clean = extractMmsi({ mmsi });
    if (!clean) return Promise.resolve(null);
    return fetchAndRender({
      kind: 'vessel',
      id: clean,
      endpoint: `/api/oliv/tracks/vessel?mmsi=${encodeURIComponent(clean)}`,
      color: '#22D3EE',
      originLabel: opts.label ? `${opts.label} DEP` : 'DEPARTURE',
      livePoint: opts.livePoint || null,
      clientPoints: opts.clientPoints || null,
    });
  };

  const clear = (kind = null) => {
    const kinds = kind ? [kind] : ['aircraft', 'vessel'];
    for (const k of kinds) {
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
    void selectAircraft(icao24, {
      isMilitary: layerId === 'military',
      label: detail.label || '',
      livePoint: pos
        ? {
            lat: pos.lat ?? pos.latitude,
            lon: pos.lon ?? pos.longitude,
            altMeters: pos.altMeters ?? pos.altitude ?? 0,
          }
        : null,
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
      void selectVessel(mmsi, {
        label: detail.name || detail.properties?.name || '',
        livePoint:
          Number.isFinite(detail.latitude) && Number.isFinite(detail.longitude)
            ? { lat: detail.latitude, lon: detail.longitude, altMeters: 0 }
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
