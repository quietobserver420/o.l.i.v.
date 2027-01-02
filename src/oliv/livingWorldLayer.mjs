/**
 * Phase 3B.4.2 — Living World Client Layer Controller (`src/oliv/livingWorldLayer.mjs`).
 *
 * Pure browser ES module (`0` Cesium imports, `0` Node builtins, `0` static
 * JSON imports, `0` cold-boot network calls):
 *  - All Phase 3B.4 layers boot `OFF` (`0` fetches until user toggles `ON`).
 *  - Pauses polling automatically whenever every layer is `OFF` or
 *    `document.hidden === true`.
 *  - Directly flips stock `v0.4.0` 3D `Transit` + `Rail` layers `ON` via
 *    `window.__OLIV_DATA_MANAGER__.setEnabled(id, true, { origin: 'user' })`
 *    (plus DOM toggle button click fallback) whenever `AU Live Transit & Arterial
 *    Flow` (`● ADELAIDE METRO`) or **Demo 6** activates!
 *  - Renders road-snapped `20–35`-waypoint SA highway corridor polylines +
 *    tappable directional chevron billboards (`A1`, `M2`, `A20`, `M1`) and smooth
 *    29-waypoint `ARTC` Standard-Gauge Mainline Rail spline + full untruncated
 *    canvas-billboard pills (`4MP5 ARTC Bowmans – Port Adelaide Intermodal`,
 *    `3AP8 Indian Pacific`, `1GP2 The Ghan`) with foreground `eyeOffset` and
 *    clean orbital fade above `600 km` camera altitude.
 *  - Registers rich `__olivInspect` telemetry payloads across every Living World
 *    entity (highways, chevrons, ARTC rail/consists, Adelaide Metro, air/ACARS,
 *    SA1 substations, AMSA lanes, Airservices PRD volumes).
 */

const LAYER_IDS = Object.freeze({
  TRANSIT: 'oliv-au-transit-flow',
  AIR: 'oliv-regional-air-acars',
  MARITIME: 'oliv-maritime-corridors',
  GRID: 'oliv-crit-infra-sa1',
  PRD: 'oliv-au-prd-airspace',
});

export const SA_REGIONAL_MAX_CAMERA_ALT_M = 600_000;

function getBridge() {
  return window.__olivRenderBridge || null;
}

function getCameraCenter() {
  const env = getBridge()?.getViewportEnvelope?.();
  if (env && Number.isFinite(env.centerLat) && Number.isFinite(env.centerLon)) {
    return { lat: env.centerLat, lon: env.centerLon };
  }
  return { lat: -34.62, lon: 138.55 };
}

/**
 * Format a clean single-token transit label without repeating `routeId`
 * (never emits `254 254` or `GLNELG GLNELG`).
 */
export function formatDeduplicatedTransitLabel(v = {}) {
  const collapse = (s) =>
    String(s || '')
      .trim()
      .replace(/\s+/g, ' ')
      .replace(/\b([A-Za-z0-9_-]+)(?:\s+\1)+\b/gi, '$1');
  const route = collapse(v.routeId);
  const label = collapse(v.label);
  if (!route) return label || String(v.mode || 'TRANSIT').toUpperCase();
  if (!label) return route;
  if (
    label.toUpperCase() === route.toUpperCase() ||
    label.toUpperCase().startsWith(`${route.toUpperCase()} `)
  ) {
    return label;
  }
  return collapse(`${route} ${label}`);
}

function findStockLayerToggleButton(layerId) {
  if (typeof document === 'undefined') return null;
  const row = document.querySelector(
    `.data-toggle-row[data-layer-id="${layerId}"]:not([data-oliv-layer-row="true"])`,
  );
  return row?.querySelector?.('.data-toggle-btn') || null;
}

function isStockLayerToggleOn(btn) {
  if (!btn) return false;
  return (
    btn.classList?.contains('active') ||
    btn.getAttribute?.('aria-pressed') === 'true'
  );
}

/**
 * Detect whether stock `v0.4.0` 3D `Transit` / `Rail` layers are available in
 * the active runtime so urban Adelaide Metro vehicles delegate to 3D models.
 */
export function hasStock3dTransitAvailable() {
  if (
    typeof window !== 'undefined' &&
    window.__OLIV_FORCE_2D_METRO__ === true
  ) {
    return false;
  }
  if (
    typeof window !== 'undefined' &&
    (window.__OLIV_STOCK_TRANSIT_AVAILABLE__ === true ||
      typeof window.__OLIV_DATA_MANAGER__?.setEnabled === 'function')
  ) {
    return true;
  }
  return Boolean(
    findStockLayerToggleButton('transit') || findStockLayerToggleButton('rail'),
  );
}

/**
 * Directly activate stock `v0.4.0` 3D `transit` and `rail` layers via the app's
 * internal `dataManager` controller (plus DOM toggle button click fallback if
 * still `OFF`) so 3D trams, buses, and metro trains turn `ON` immediately.
 */
export function syncStockTransitAndRailLayers(enable = true) {
  if (!enable) return false;
  let toggled = false;
  const dm =
    typeof window !== 'undefined' ? window.__OLIV_DATA_MANAGER__ : null;
  for (const stockId of ['transit', 'rail']) {
    let alreadyOn = false;
    if (dm && typeof dm.isEnabled === 'function') {
      try {
        alreadyOn = Boolean(dm.isEnabled(stockId));
      } catch {
        alreadyOn = false;
      }
    }
    let activatedViaDm = false;
    if (!alreadyOn && dm && typeof dm.setEnabled === 'function') {
      try {
        dm.setEnabled(stockId, true, { origin: 'user' });
        toggled = true;
        activatedViaDm = true;
      } catch {
        /* fall through to DOM click fallback */
      }
    }
    if (!alreadyOn && !activatedViaDm) {
      const btn = findStockLayerToggleButton(stockId);
      if (btn && !isStockLayerToggleOn(btn)) {
        try {
          btn.click?.();
          toggled = true;
        } catch {
          /* non-fatal */
        }
      }
    }
  }
  return toggled;
}

function isStockStreetTrafficActive() {
  const dm =
    typeof window !== 'undefined' ? window.__OLIV_DATA_MANAGER__ : null;
  if (dm && typeof dm.isEnabled === 'function') {
    try {
      if (dm.isEnabled('traffic')) return true;
    } catch {
      /* fallback to DOM */
    }
  }
  const btn = findStockLayerToggleButton('traffic');
  return isStockLayerToggleOn(btn);
}

function isInsideUrbanAdelaideCbd(lat, lon) {
  return lat <= -34.83 && lat >= -35.02 && lon >= 138.51 && lon <= 138.71;
}

export function installLivingWorldLayer() {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return null;
  }
  if (window.olivLivingWorldLayer) return window.olivLivingWorldLayer;

  const active = {
    [LAYER_IDS.TRANSIT]: false,
    [LAYER_IDS.AIR]: false,
    [LAYER_IDS.MARITIME]: false,
    [LAYER_IDS.GRID]: false,
    [LAYER_IDS.PRD]: false,
  };
  const activeChips = {
    [LAYER_IDS.TRANSIT]: new Set([
      'adelaide-metro',
      'sa-highway-flow',
      'emergency-air',
    ]),
    [LAYER_IDS.AIR]: new Set(['multihub-250nm', 'gliders-uav', 'acars-vdl2']),
    [LAYER_IDS.MARITIME]: new Set([
      'full-hemisphere',
      'class-b-35m',
      'amsa-lanes',
    ]),
    [LAYER_IDS.GRID]: new Set([
      'sa1-power',
      'optical-trunks',
      'substations',
      'subsea',
      'defence',
    ]),
    [LAYER_IDS.PRD]: new Set(),
  };

  let transitPayload = null;
  let airPayload = null;
  let gridPayload = null;
  let corridorsPayload = null;
  let pollTimer = null;

  function anyActive() {
    return Object.values(active).some(Boolean);
  }

  function updateLayersMenuBadge(id, count, meta) {
    window.olivLayersMenu?.setLayerState?.(id, {
      active: Boolean(active[id]),
      count,
      meta,
    });
  }

  function buildActiveOverlayPayload() {
    const points = [];
    const lines = [];
    const stock3dTransit = hasStock3dTransitAvailable();
    const stockTrafficOn = isStockStreetTrafficActive();

    if (active[LAYER_IDS.TRANSIT] && transitPayload) {
      const chips = activeChips[LAYER_IDS.TRANSIT];
      if (chips.has('adelaide-metro')) {
        if (!stock3dTransit) {
          const list = Array.isArray(transitPayload.vehicles)
            ? transitPayload.vehicles
            : [];
          for (let i = 0; i < list.length; i += 1) {
            const v = list[i];
            const color =
              v.mode === 'train'
                ? '#00e5ff'
                : v.mode === 'tram'
                  ? '#c084fc'
                  : '#38bdf8';
            const cleanLbl = formatDeduplicatedTransitLabel(v);
            points.push({
              id: `lw-am-${v.id}`,
              lat: v.lat,
              lon: v.lon,
              altM: 12,
              color,
              size: v.mode === 'train' ? 8 : 6,
              name: cleanLbl,
              label: cleanLbl,
              entityMaxCameraAltM: SA_REGIONAL_MAX_CAMERA_ALT_M,
              labelMaxCameraAltM: 18_000,
              labelMaxDistM: 35_000,
              inspect: {
                layerId: LAYER_IDS.TRANSIT,
                category: 'ADELAIDE METRO GTFS-RT',
                provenance: transitPayload.provenance || 'LIVE_REMOTE_200',
                title: `${cleanLbl} (${String(v.mode || 'bus').toUpperCase()})`,
                lat: v.lat,
                lon: v.lon,
                altM: 12,
                color,
                metrics: [
                  { k: 'Route', v: v.routeId || cleanLbl },
                  {
                    k: 'Mode',
                    v: String(v.mode || 'bus').toUpperCase(),
                  },
                  {
                    k: 'Speed',
                    v: Number.isFinite(Number(v.speedKmh))
                      ? `${v.speedKmh} km/h`
                      : 'Stopped',
                  },
                  {
                    k: 'Bearing',
                    v: Number.isFinite(Number(v.bearing))
                      ? `${v.bearing}°`
                      : '--',
                  },
                  { k: 'Status', v: v.status || 'IN_TRANSIT_TO' },
                  { k: 'Vehicle ID', v: String(v.id || '--') },
                ],
                rawText: `Adelaide Metro GTFS-RT Vehicle ${v.id} · Route ${v.routeId || '--'} · Trip ${v.tripId || '--'}`,
              },
            });
          }
        }
        // ARTC Standard-Gauge Mainline Rail spline (29 real inland waypoints, zero Spencer Gulf cuts)
        const mainline = transitPayload.mainlineRail;
        if (Array.isArray(mainline?.coords) && mainline.coords.length >= 2) {
          lines.push({
            id: 'lw-artc-mainline-corridor',
            // i18n-ignore: ARTC standard-gauge mainline corridor label
            label: mainline.corridor || 'ARTC Standard-Gauge Mainline',
            coords: mainline.coords,
            altM: 22,
            color: '#fbbf24',
            alpha: 0.78,
            width: 2.6,
            dashed: false,
            entityMaxCameraAltM: SA_REGIONAL_MAX_CAMERA_ALT_M,
            inspect: {
              layerId: LAYER_IDS.TRANSIT,
              category: 'ARTC MAINLINE RAIL',
              provenance: 'ARTC_CORRIDOR_SCHEDULE',
              title:
                // i18n-ignore: O.L.I.V. telemetry dossier title
                mainline.corridor ||
                'ARTC Standard-Gauge Mainline (Adelaide - Port Augusta)',
              lat: mainline.coords[Math.floor(mainline.coords.length / 2)][0],
              lon: mainline.coords[Math.floor(mainline.coords.length / 2)][1],
              altM: 22,
              color: '#fbbf24',
              metrics: [
                { k: 'Track Gauge', v: '1435 mm Standard' },
                { k: 'Operator', v: 'ARTC / Pacific National / JB' },
                { k: 'Waypoints', v: String(mainline.coords.length) },
                {
                  k: 'Active Consists',
                  v: String(mainline.consists?.length || 0),
                },
                {
                  k: 'Corridor',
                  v: 'Adelaide -> Mallala -> Bowmans -> Pt Augusta',
                },
                { k: 'Max Speed', v: '115 km/h' },
              ],
              rawText:
                'ARTC Trans-Australian / Central Australian 1435mm Standard-Gauge Mainline Corridor through Dry Creek, Virginia, Two Wells, Mallala, Long Plains, Bowmans Intermodal, Snowtown, Crystal Brook, Port Pirie & Port Augusta.',
            },
          });
        }
        const consists = Array.isArray(mainline?.consists)
          ? mainline.consists
          : [];
        for (let i = 0; i < consists.length; i += 1) {
          const c = consists[i];
          const fullPill = c.pillTitle || `${c.code} ${c.name.split(' (')[0]}`;
          const cColor =
            c.category === 'passenger_interstate' ? '#f59e0b' : '#38bdf8';
          points.push({
            id: `lw-artc-${c.id}`,
            lat: c.lat,
            lon: c.lon,
            altM: 28,
            color: cColor,
            size: 9,
            name: `${fullPill} (${c.speedKmh} km/h)`,
            label: fullPill,
            useCanvasPill: true,
            pillForeground: true,
            entityMaxCameraAltM: SA_REGIONAL_MAX_CAMERA_ALT_M,
            labelMaxCameraAltM: 320_000,
            labelMaxDistM: 420_000,
            priority: 12,
            inspect: {
              layerId: LAYER_IDS.TRANSIT,
              category: 'ARTC MAINLINE CONSIST',
              provenance: c.provenance || 'ARTC_CORRIDOR_SCHEDULE',
              title: fullPill,
              lat: c.lat,
              lon: c.lon,
              altM: 28,
              color: cColor,
              metrics: [
                { k: 'Train Code', v: c.code },
                { k: 'Operator', v: c.operator || 'ARTC' },
                { k: 'Category', v: c.category || 'mainline_rail' },
                { k: 'Gauge', v: c.gauge || '1435mm Standard' },
                { k: 'Speed', v: `${c.speedKmh} km/h` },
                { k: 'Heading', v: `${c.bearing ?? 0}°` },
                {
                  k: 'Corridor',
                  v: c.corridor || 'Adelaide - Pt Augusta',
                },
              ],
              rawText: `${c.code} · ${c.name} · ${c.operator || 'ARTC'} · ${c.speedKmh} km/h heading ${c.bearing ?? 0}° on 1435mm Standard-Gauge Mainline.`,
            },
          });
        }
      }
      if (chips.has('sa-highway-flow')) {
        // Road-snapped 20–35 waypoint highway corridor polylines (faded above 600 km)
        const corridors = Array.isArray(transitPayload.arterialFlow?.corridors)
          ? transitPayload.arterialFlow.corridors
          : [];
        const diurnal = transitPayload.arterialFlow?.diurnalFactor ?? 0.6;
        for (let i = 0; i < corridors.length; i += 1) {
          const cor = corridors[i];
          if (!Array.isArray(cor?.points) || cor.points.length < 2) continue;
          const shortTitle = cor.name.split(' (')[0];
          const midPt = cor.points[Math.floor(cor.points.length / 2)];
          const flowSpeed = Math.round(
            (cor.speedLimitKmh || 100) * (diurnal > 0.82 ? 0.78 : 0.94),
          );
          const flowState =
            diurnal > 0.82
              ? 'PEAK CONGESTION'
              : diurnal > 0.45
                ? 'MODERATE FLOW'
                : 'FREE FLOW';
          lines.push({
            id: `lw-hw-corridor-${cor.id}`,
            label: shortTitle,
            coords: cor.points,
            altM: 12,
            color: diurnal > 0.82 ? '#f97316' : '#f59e0b',
            alpha: 0.72,
            width: 2.8,
            entityMaxCameraAltM: SA_REGIONAL_MAX_CAMERA_ALT_M,
            inspect: {
              layerId: LAYER_IDS.TRANSIT,
              category: 'SA HIGHWAY CORRIDOR',
              provenance: 'BASELINE_AADT_FLOW',
              title: cor.name,
              lat: midPt[0],
              lon: midPt[1],
              altM: 12,
              color: '#f59e0b',
              metrics: [
                { k: 'Corridor', v: shortTitle },
                { k: 'Flow State', v: flowState },
                { k: 'Est. Speed', v: `~${flowSpeed} km/h` },
                {
                  k: 'Posted Limit',
                  v: `${cor.speedLimitKmh || 100} km/h`,
                },
                {
                  k: 'Peak AADT',
                  v: `${(cor.aadtPeak || 0).toLocaleString()} veh/d`,
                },
                { k: 'Road Waypoints', v: String(cor.points.length) },
              ],
              rawText: `${cor.name} · Diurnal load factor ${Math.round(diurnal * 100)}% · Estimated speed ${flowSpeed} km/h across ${cor.points.length} carriageway waypoints.`,
            },
          });
        }
        // Road-snapped directional chevron markers along SA highways (faded above 600 km)
        const road = Array.isArray(transitPayload.highwayFlow)
          ? transitPayload.highwayFlow
          : Array.isArray(transitPayload.arterialFlow?.vehicles)
            ? transitPayload.arterialFlow.vehicles
            : [];
        for (let i = 0; i < road.length; i += 1) {
          const v = road[i];
          if (stockTrafficOn && isInsideUrbanAdelaideCbd(v.lat, v.lon)) {
            continue;
          }
          const humanTitle =
            v.title ||
            String(v.corridorName || v.corridorId || 'SA Highway').split(
              ' (',
            )[0];
          const loadPct = Math.round((Number(v.aadtLoadFactor) || 0.5) * 100);
          const flowState =
            loadPct >= 82
              ? 'PEAK FLOW'
              : loadPct >= 45
                ? 'MODERATE'
                : 'FREE FLOW';
          // ZERO permanent on-map text labels (`label` intentionally omitted!);
          // renders as a road-aligned directional chevron billboard, tappable for dossier.
          points.push({
            id: `lw-hw-${v.id}`,
            lat: v.lat,
            lon: v.lon,
            altM: 14,
            color: '#f97316',
            size: 16,
            isChevron: true,
            bearingDeg: Number(v.bearing) || 0,
            entityMaxCameraAltM: SA_REGIONAL_MAX_CAMERA_ALT_M,
            name: `${humanTitle} · ~${v.speedKmh} km/h`,
            inspect: {
              layerId: LAYER_IDS.TRANSIT,
              category: 'SA HIGHWAY FLOW',
              provenance: v.provenance || 'BASELINE_AADT_FLOW',
              // i18n-ignore: O.L.I.V. telemetry dossier title
              title: `${humanTitle} · Flow Marker`,
              lat: v.lat,
              lon: v.lon,
              altM: 14,
              color: '#f97316',
              metrics: [
                { k: 'Corridor', v: humanTitle },
                { k: 'Flow Speed', v: `~${v.speedKmh} km/h` },
                { k: 'Traffic State', v: flowState },
                { k: 'Diurnal Load', v: `${loadPct}%` },
                { k: 'Bearing', v: `${v.bearing ?? 0}°` },
                { k: 'Source', v: 'SA DIT Diurnal AADT' },
              ],
              rawText: `${v.corridorName || humanTitle} · Marker ${v.id} moving ${v.bearing ?? 0}° at ~${v.speedKmh} km/h (${flowState}).`,
            },
          });
        }
      }
    }

    if (active[LAYER_IDS.AIR] && airPayload) {
      const chips = activeChips[LAYER_IDS.AIR];
      if (chips.has('multihub-250nm') || chips.has('acars-vdl2')) {
        const acList = Array.isArray(airPayload.aircraft)
          ? airPayload.aircraft
          : [];
        for (let i = 0; i < acList.length; i += 1) {
          const a = acList[i];
          if (!chips.has('multihub-250nm') && !a.acarsLabel) continue;
          const acColor = a.acarsLabel ? '#f59e0b' : '#38bdf8';
          const altM = Math.max(120, Math.round((a.altFt || 0) * 0.3048));
          points.push({
            id: `lw-air-${a.hex}`,
            lat: a.lat,
            lon: a.lon,
            altM,
            color: acColor,
            size: a.acarsLabel ? 7 : 5,
            label: a.acarsLabel
              ? `${a.callsign || a.hex} [${a.acarsLabel} ${a.acarsMeaning || ''}]`
              : a.callsign || a.hex,
            inspect: {
              layerId: LAYER_IDS.AIR,
              category: a.acarsLabel
                ? 'ACARS / VDL2 AIRCRAFT'
                : 'MULTI-HUB ADS-B',
              provenance: a.provenance || 'LIVE_REMOTE_200',
              title: `${a.callsign || a.hex}${a.reg ? ` (${a.reg})` : ''}`,
              lat: a.lat,
              lon: a.lon,
              altM,
              color: acColor,
              metrics: [
                {
                  k: 'ICAO24 Hex',
                  v: String(a.hex || '').toUpperCase(),
                },
                {
                  k: 'Type',
                  v: a.aircraftType || a.kind || 'Aircraft',
                },
                { k: 'Altitude', v: `${a.altFt || 0} ft` },
                {
                  k: 'Ground Speed',
                  v: a.speedKt !== null ? `${a.speedKt} kt` : '--',
                },
                { k: 'Hub Sector', v: a.hubId || 'AU' },
                {
                  k: 'ACARS OOOI',
                  v: a.acarsLabel
                    ? `${a.acarsLabel} · ${a.acarsMeaning || ''}`
                    : 'None',
                },
              ],
              rawText:
                a.acarsText ||
                `ADS-B ${a.callsign || a.hex} at ${a.altFt || 0} ft (${a.hubId || 'AU'}).`,
            },
          });
        }
      }
      if (chips.has('gliders-uav')) {
        const gList = Array.isArray(airPayload.glidersAndUav)
          ? airPayload.glidersAndUav
          : [];
        for (let i = 0; i < gList.length; i += 1) {
          const g = gList[i];
          const altM = Math.max(250, Math.round((g.altFt || 3000) * 0.3048));
          points.push({
            id: `lw-gld-${g.hex}`,
            lat: g.lat,
            lon: g.lon,
            altM,
            color: '#34d399',
            size: 7,
            label: `${g.callsign || g.hex} (${g.kind || 'glider'})`,
            inspect: {
              layerId: LAYER_IDS.AIR,
              category: 'GLIDER / UAV CONSPICUITY',
              provenance: g.provenance || 'REFERENCE_BASELINE',
              title: `${g.callsign || g.hex} (${g.kind || 'glider'})`,
              lat: g.lat,
              lon: g.lon,
              altM,
              color: '#34d399',
              metrics: [
                { k: 'Category', v: g.category || 'B1' },
                { k: 'Altitude', v: `${g.altFt || 3000} ft` },
                { k: 'Speed', v: `${g.speedKt || '--'} kt` },
                { k: 'Heading', v: `${g.heading ?? '--'}°` },
                { k: 'Corridor', v: g.corridor || 'SA Soaring' },
              ],
              rawText: `${g.callsign || g.hex} · ${g.corridor || 'Soaring/UAV sector'}`,
            },
          });
        }
      }
    }

    if (active[LAYER_IDS.GRID] && gridPayload) {
      const subs = Array.isArray(gridPayload.substations)
        ? gridPayload.substations
        : [];
      for (let i = 0; i < subs.length; i += 1) {
        const s = subs[i];
        points.push({
          id: `lw-grid-${s.id}`,
          lat: s.lat,
          lon: s.lon,
          altM: 28,
          color: '#fbbf24',
          size: 9,
          name: `${s.name} · SA1 ${s.regionalDemandMw ?? '--'} MW · $${s.priceAudMwh ?? '--'}/MWh (${gridPayload.provenance || 'REFERENCE_BASELINE'})`,
          // i18n-ignore: live AEMO SA1 substation telemetry label
          label: `${s.name} · ${s.regionalDemandMw ?? '--'} MW`,
          useCanvasPill: true,
          labelMaxCameraAltM: 18_000,
          labelMaxDistM: 35_000,
          inspect: {
            layerId: LAYER_IDS.GRID,
            category: 'AEMO NEM SA1 GRID',
            provenance: gridPayload.provenance || 'REFERENCE_BASELINE',
            title: s.name,
            lat: s.lat,
            lon: s.lon,
            altM: 28,
            color: '#fbbf24',
            metrics: [
              { k: 'Voltage Class', v: `${s.voltageKv || 275} kV` },
              { k: 'Asset Role', v: s.role || 'Transmission Hub' },
              {
                k: 'SA1 Demand',
                v: `${s.regionalDemandMw ?? gridPayload.sa1?.totalDemandMw ?? '--'} MW`,
              },
              {
                k: 'SA1 Spot Price',
                v: `$${s.priceAudMwh ?? gridPayload.sa1?.priceAudMwh ?? '--'}/MWh`,
              },
              {
                k: 'Renewables Share',
                v:
                  gridPayload.sa1?.renewableSharePct != null
                    ? `${gridPayload.sa1.renewableSharePct}%`
                    : '--',
              },
              {
                k: 'Net Interchange',
                v:
                  gridPayload.sa1?.netInterchangeMw != null
                    ? `${gridPayload.sa1.netInterchangeMw} MW`
                    : '--',
              },
            ],
            rawText: `${s.name} (${s.voltageKv}kV) · ${s.role} · Settlement ${gridPayload.sa1?.settlementDate || gridPayload.timestampUtc || 'Live'}`,
          },
        });
      }
    }

    if (active[LAYER_IDS.MARITIME] && corridorsPayload) {
      const chips = activeChips[LAYER_IDS.MARITIME];
      if (chips.has('amsa-lanes')) {
        const lanes = Array.isArray(corridorsPayload.amsaLanes)
          ? corridorsPayload.amsaLanes
          : [];
        for (let i = 0; i < lanes.length; i += 1) {
          const lane = lanes[i];
          const mid = lane.coords?.[
            Math.floor((lane.coords?.length || 1) / 2)
          ] || [-35, 137];
          lines.push({
            id: `lw-amsa-${lane.id}`,
            label: lane.name,
            coords: lane.coords,
            altM: 45,
            color: '#22d3ee',
            width: 2.2,
            inspect: {
              layerId: LAYER_IDS.MARITIME,
              category: 'AMSA SHIPPING LANE',
              provenance: 'AMSA_CORRIDOR',
              title: lane.name,
              lat: mid[0],
              lon: mid[1],
              altM: 45,
              color: '#22d3ee',
              metrics: [
                { k: 'Corridor ID', v: lane.id },
                { k: 'Fairway Width', v: `${lane.widthKm || 18} km` },
                { k: 'Authority', v: 'AMSA Coastal TSS' },
                { k: 'Waypoints', v: String(lane.coords?.length || 0) },
              ],
              rawText: `${lane.name} (${lane.widthKm || 18} km corridor width)`,
            },
          });
        }
      }
    }

    if (active[LAYER_IDS.PRD] && corridorsPayload) {
      const vols = Array.isArray(corridorsPayload.prdAirspace)
        ? corridorsPayload.prdAirspace
        : [];
      for (let i = 0; i < vols.length; i += 1) {
        const v = vols[i];
        const ring = [];
        const dLat = (v.radiusKm || 20) / 111.132;
        const dLon =
          (v.radiusKm || 20) /
          (111.32 * Math.max(0.2, Math.cos((v.centerLat * Math.PI) / 180)));
        for (let k = 0; k <= 24; k += 1) {
          const theta = (Math.PI * 2 * k) / 24;
          ring.push([
            v.centerLat + dLat * Math.sin(theta),
            v.centerLon + dLon * Math.cos(theta),
          ]);
        }
        const prdInspect = {
          layerId: LAYER_IDS.PRD,
          category: 'AIRSERVICES AU PRD AIRSPACE',
          provenance: 'AIRSERVICES_AU',
          title: `${v.id} · ${v.name}`,
          lat: v.centerLat,
          lon: v.centerLon,
          altM: 950,
          color: '#f43f5e',
          metrics: [
            { k: 'Designator', v: v.id },
            { k: 'Classification', v: v.kind || 'RESTRICTED' },
            { k: 'Floor', v: `${v.floorFt ?? 0} ft` },
            { k: 'Ceiling', v: `${v.ceilingFt ?? 18000} ft` },
            { k: 'Radius', v: `${v.radiusKm || 20} km` },
            { k: 'Status', v: v.status || 'ACTIVE_MONITORED' },
          ],
          rawText: `Airservices Australia ${v.id} ${v.name} · SFC-${v.ceilingFt ?? 18000}ft (${v.status || 'ACTIVE'})`,
        };
        lines.push({
          id: `lw-prd-${v.id}`,
          label: `${v.id} ${v.name}`,
          coords: ring,
          altM: 900,
          color: '#f43f5e',
          width: 2.0,
          polygonRing: ring.map(([lt, ln]) => ({ lat: lt, lon: ln })),
          inspect: prdInspect,
        });
        points.push({
          id: `lw-prd-pt-${v.id}`,
          lat: v.centerLat,
          lon: v.centerLon,
          altM: 950,
          color: '#f43f5e',
          size: 7,
          label: `${v.id} ${v.name}`,
          useCanvasPill: true,
          labelMaxCameraAltM: 450_000,
          labelMaxDistM: 550_000,
          inspect: prdInspect,
        });
      }
    }

    return { points, lines };
  }

  function renderAllActive() {
    const bridge = getBridge();
    if (!bridge?.syncLivingWorldOverlay) return;
    if (!anyActive()) {
      bridge.clearLivingWorldOverlay?.();
      return;
    }
    bridge.syncLivingWorldOverlay(buildActiveOverlayPayload());
  }

  async function refreshActiveFeeds() {
    if (document.hidden || !anyActive()) return;
    const tasks = [];
    if (active[LAYER_IDS.TRANSIT]) {
      tasks.push(
        fetch('/api/oliv/living-world/transit-sa', {
          credentials: 'same-origin',
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (!data) return;
            transitPayload = data;
            const total =
              (data.vehicleCount || 0) +
              (data.mainlineRail?.consists?.length || 0) +
              (data.arterialFlow?.vehicles?.length || 0);
            updateLayersMenuBadge(
              LAYER_IDS.TRANSIT,
              total,
              // i18n-ignore: live transit and ARTC mainline subtitle
              `3D Metro + ARTC Mainline · ${data.provenance || 'LIVE'}`,
            );
          })
          .catch(() => {}),
      );
    }
    if (active[LAYER_IDS.AIR]) {
      const center = getCameraCenter();
      tasks.push(
        fetch(
          `/api/oliv/living-world/air?lat=${center.lat.toFixed(2)}&lon=${center.lon.toFixed(2)}`,
          { credentials: 'same-origin' },
        )
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (!data) return;
            airPayload = data;
            const total =
              (data.aircraftCount || 0) + (data.glidersAndUavCount || 0);
            updateLayersMenuBadge(
              LAYER_IDS.AIR,
              total,
              // i18n-ignore: compact CC BY-NC 4.0 attribution subtitle for 390px
              `Multi-Hub · ${data.attribution || 'Data: AvioADSB (CC BY-NC 4.0)'}`,
            );
          })
          .catch(() => {}),
      );
    }
    if (active[LAYER_IDS.GRID]) {
      tasks.push(
        fetch('/api/oliv/living-world/grid-sa1', { credentials: 'same-origin' })
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (!data) return;
            gridPayload = data;
            const demand = data.sa1?.totalDemandMw ?? '--';
            const price = data.sa1?.priceAudMwh ?? '--';
            const prov = data.provenance || 'REFERENCE_BASELINE';
            updateLayersMenuBadge(
              LAYER_IDS.GRID,
              data.substations?.length || 5,
              // i18n-ignore: live AEMO SA1 grid telemetry subtitle with explicit provenance
              `AEMO SA1 ${demand} MW · $${price}/MWh · ${prov}`,
            );
          })
          .catch(() => {}),
      );
    }
    if (
      (active[LAYER_IDS.MARITIME] || active[LAYER_IDS.PRD]) &&
      !corridorsPayload
    ) {
      tasks.push(
        fetch('/api/oliv/living-world/corridors', {
          credentials: 'same-origin',
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (!data) return;
            corridorsPayload = data;
            if (active[LAYER_IDS.MARITIME]) {
              updateLayersMenuBadge(
                LAYER_IDS.MARITIME,
                data.amsaLanes?.length || 4,
              );
            }
            if (active[LAYER_IDS.PRD]) {
              updateLayersMenuBadge(
                LAYER_IDS.PRD,
                data.prdAirspace?.length || 5,
              );
            }
          })
          .catch(() => {}),
      );
    }
    if (active[LAYER_IDS.MARITIME]) {
      tasks.push(
        fetch('/api/vessels?hemisphere=1&maxRows=2500', {
          credentials: 'same-origin',
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (!data) return;
            updateLayersMenuBadge(
              LAYER_IDS.MARITIME,
              Array.isArray(data.rows) ? data.rows.length : 0,
            );
          })
          .catch(() => {}),
      );
    }
    await Promise.all(tasks);
    renderAllActive();
  }

  function syncPollingLoop() {
    if (!anyActive() || document.hidden) {
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
      return;
    }
    if (pollTimer === null) {
      pollTimer = window.setInterval(() => {
        if (!document.hidden && anyActive()) {
          void refreshActiveFeeds();
        }
      }, 20_000);
    }
  }

  async function setLayerEnabled(layerId, enabled, { chips } = {}) {
    if (!(layerId in active)) return false;
    active[layerId] = Boolean(enabled);
    if (Array.isArray(chips)) {
      activeChips[layerId] = new Set(chips);
    }
    if (
      layerId === LAYER_IDS.TRANSIT &&
      active[layerId] &&
      activeChips[LAYER_IDS.TRANSIT].has('adelaide-metro')
    ) {
      syncStockTransitAndRailLayers(true);
    }
    if (active[layerId]) {
      await refreshActiveFeeds();
    } else {
      renderAllActive();
    }
    syncPollingLoop();
    return active[layerId];
  }

  function setChipFilter(layerId, chipId, enabled) {
    const set = activeChips[layerId];
    if (!set) return;
    if (enabled) set.add(chipId);
    else set.delete(chipId);
    if (
      layerId === LAYER_IDS.TRANSIT &&
      chipId === 'adelaide-metro' &&
      enabled &&
      active[layerId]
    ) {
      syncStockTransitAndRailLayers(true);
    }
    if (active[layerId]) renderAllActive();
  }

  const onVisibility = () => {
    syncPollingLoop();
    if (!document.hidden && anyActive()) {
      void refreshActiveFeeds();
    }
  };
  document.addEventListener('visibilitychange', onVisibility);

  const api = {
    LAYER_IDS,
    SA_REGIONAL_MAX_CAMERA_ALT_M,
    setLayerEnabled,
    setLayerActive: setLayerEnabled,
    setChipFilter,
    refreshActiveFeeds,
    syncStockTransitAndRailLayers,
    buildActiveOverlayPayload,
    getState: () => ({
      active: { ...active },
      transitCount: transitPayload?.vehicleCount || 0,
      mainlineRailCount: transitPayload?.mainlineRail?.consists?.length || 0,
      airCount: airPayload?.aircraftCount || 0,
      sa1DemandMw: gridPayload?.sa1?.totalDemandMw ?? null,
      sa1PriceAudMwh: gridPayload?.sa1?.priceAudMwh ?? null,
      sa1Provenance: gridPayload?.provenance || null,
    }),
    disconnect() {
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
      document.removeEventListener('visibilitychange', onVisibility);
      getBridge()?.clearLivingWorldOverlay?.();
    },
  };

  window.olivLivingWorld = api;
  window.olivLivingWorldLayer = api;
  return api;
}
