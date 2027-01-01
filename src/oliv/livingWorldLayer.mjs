/**
 * Phase 3B.4 — Living World Client Layer Controller (`src/oliv/livingWorldLayer.mjs`).
 *
 * Pure browser ES module (`0` Cesium imports, `0` Node builtins, `0` static
 * JSON imports, `0` cold-boot network calls):
 *  - All Phase 3B.4 layers boot `OFF` (`0` fetches until user toggles `ON`).
 *  - Pauses polling automatically whenever every layer is `OFF` or
 *    `document.hidden === true`.
 *  - Renders moving Adelaide Metro GTFS-RT + SA DIT arterial road flow,
 *    multi-hub AU ADS-B / gliders / ACARS, AMSA shipping corridors,
 *    AEMO `SA1` substations, and Airservices AU PRD volumes strictly via
 *    `window.__olivRenderBridge.syncLivingWorldOverlay(...)`.
 */

const LAYER_IDS = Object.freeze({
  TRANSIT: 'oliv-au-transit-flow',
  AIR: 'oliv-regional-air-acars',
  MARITIME: 'oliv-maritime-corridors',
  GRID: 'oliv-crit-infra-sa1',
  PRD: 'oliv-au-prd-airspace',
});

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

  function renderAllActive() {
    const bridge = getBridge();
    if (!bridge?.syncLivingWorldOverlay) return;
    if (!anyActive()) {
      bridge.clearLivingWorldOverlay?.();
      return;
    }

    const points = [];
    const lines = [];

    if (active[LAYER_IDS.TRANSIT] && transitPayload) {
      const chips = activeChips[LAYER_IDS.TRANSIT];
      if (chips.has('adelaide-metro')) {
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
          points.push({
            id: `lw-am-${v.id}`,
            lat: v.lat,
            lon: v.lon,
            altM: 12,
            color,
            size: v.mode === 'train' ? 8 : 6,
            label:
              `${v.routeId || v.mode.toUpperCase()} ${v.label || ''}`.trim(),
          });
        }
      }
      if (chips.has('sa-highway-flow')) {
        const road = Array.isArray(transitPayload.arterialFlow?.vehicles)
          ? transitPayload.arterialFlow.vehicles
          : [];
        for (let i = 0; i < road.length; i += 1) {
          const v = road[i];
          points.push({
            id: `lw-hw-${v.id}`,
            lat: v.lat,
            lon: v.lon,
            altM: 8,
            color: '#f59e0b',
            size: 5,
            label: `${v.corridorId} ${v.speedKmh}km/h`,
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
          points.push({
            id: `lw-air-${a.hex}`,
            lat: a.lat,
            lon: a.lon,
            altM: Math.max(120, Math.round((a.altFt || 0) * 0.3048)),
            color: a.acarsLabel ? '#f59e0b' : '#38bdf8',
            size: a.acarsLabel ? 7 : 5,
            label: a.acarsLabel
              ? `${a.callsign || a.hex} [${a.acarsLabel} ${a.acarsMeaning || ''}]`
              : a.callsign || a.hex,
          });
        }
      }
      if (chips.has('gliders-uav')) {
        const gList = Array.isArray(airPayload.glidersAndUav)
          ? airPayload.glidersAndUav
          : [];
        for (let i = 0; i < gList.length; i += 1) {
          const g = gList[i];
          points.push({
            id: `lw-gld-${g.hex}`,
            lat: g.lat,
            lon: g.lon,
            altM: Math.max(250, Math.round((g.altFt || 3000) * 0.3048)),
            color: '#34d399',
            size: 7,
            label: `${g.callsign || g.hex} (${g.kind || 'glider'})`,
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
          // i18n-ignore: live AEMO SA1 substation telemetry label
          label: `${s.name} · SA1 ${s.regionalDemandMw ?? '--'} MW · $${s.priceAudMwh ?? '--'}/MWh`,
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
          lines.push({
            id: `lw-amsa-${lanes[i].id}`,
            coords: lanes[i].coords,
            altM: 45,
            color: '#22d3ee',
            width: 2.2,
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
        lines.push({
          id: `lw-prd-${v.id}`,
          coords: ring,
          altM: 900,
          color: '#f43f5e',
          width: 2.0,
        });
        points.push({
          id: `lw-prd-pt-${v.id}`,
          lat: v.centerLat,
          lon: v.centerLon,
          altM: 950,
          color: '#f43f5e',
          size: 7,
          label: `${v.id} ${v.name}`,
        });
      }
    }

    bridge.syncLivingWorldOverlay({ points, lines });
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
              (data.arterialFlow?.vehicles?.length || 0);
            updateLayersMenuBadge(
              LAYER_IDS.TRANSIT,
              total,
              // i18n-ignore: live provider status subtitle
              `Adelaide Metro GTFS-RT · ${data.provenance || 'LIVE'}`,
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
              // i18n-ignore: required CC BY-NC 4.0 attribution subtitle
              `Multi-Hub ADS-B · ${data.attribution || 'Data: AvioADSB (CC BY-NC 4.0)'}`,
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
            updateLayersMenuBadge(
              LAYER_IDS.GRID,
              data.substations?.length || 5,
              // i18n-ignore: live AEMO SA1 grid telemetry subtitle
              `AEMO SA1 ${demand} MW · $${price}/MWh`,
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
    setLayerEnabled,
    setLayerActive: setLayerEnabled,
    setChipFilter,
    refreshActiveFeeds,
    getState: () => ({
      active: { ...active },
      transitCount: transitPayload?.vehicleCount || 0,
      airCount: airPayload?.aircraftCount || 0,
      sa1DemandMw: gridPayload?.sa1?.totalDemandMw ?? null,
      sa1PriceAudMwh: gridPayload?.sa1?.priceAudMwh ?? null,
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
