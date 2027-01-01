/**
 * Phase 3B.4 — Real-Time AU Weather Client Layer Controller
 * (`src/oliv/realtimeWeatherLayer.mjs`).
 *
 * Pure browser ES module (`0` Cesium imports, `0` Node builtins, `0` static
 * JSON imports, `0` browser `http://` URLs, `0` cold-boot fetches, `0` emojis):
 *  - `oliv-bom-rain-radar`:        Radial-only cosine-exact BoM `.T.` domes + RainViewer `z <= 7`.
 *  - `oliv-himawari-viirs-clouds`: NASA GIBS `Time = "default"` Himawari-9 IR (`Level6`) &
 *                                  completed-pass (`now - 28h`) VIIRS True-Color (`Level9`).
 *  - `oliv-metar-aws-lightning`:   `204`-safe live airport METAR / QNH badges (`YPED`/`YPAD`/`YPPF`/`YPWR`).
 * All 3D drapes and badges route through `window.__olivRenderBridge`.
 */

export const WEATHER_LAYER_IDS = Object.freeze({
  RADAR: 'oliv-bom-rain-radar',
  CLOUDS: 'oliv-himawari-viirs-clouds',
  METAR: 'oliv-metar-aws-lightning',
});

function getBridge() {
  return window.__olivRenderBridge || null;
}

export function installRealtimeWeatherLayer() {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return null;
  }
  if (window.olivRealtimeWeather) return window.olivRealtimeWeather;

  const active = {
    [WEATHER_LAYER_IDS.RADAR]: false,
    [WEATHER_LAYER_IDS.CLOUDS]: false,
    [WEATHER_LAYER_IDS.METAR]: false,
  };
  const activeChips = {
    [WEATHER_LAYER_IDS.RADAR]: new Set(['buckland-128k', 'global-z7']),
    [WEATHER_LAYER_IDS.CLOUDS]: new Set(['himawari-ir']),
    [WEATHER_LAYER_IDS.METAR]: new Set([
      'airport-metar',
      'qnh-pressure',
      'storm-lightning',
    ]),
  };

  let radarPayload = null;
  let cloudsPayload = null;
  let metarPayload = null;
  let pollTimer = null;

  function anyActive() {
    return Object.values(active).some(Boolean);
  }

  function updateMenuBadge(id, count, meta) {
    window.olivLayersMenu?.setLayerState?.(id, {
      active: Boolean(active[id]),
      count,
      meta,
    });
  }

  function syncImagery() {
    const bridge = getBridge();
    if (!bridge?.syncWeatherImageryOverlay) return;
    const layers = [];

    if (active[WEATHER_LAYER_IDS.CLOUDS] && cloudsPayload) {
      const chips = activeChips[WEATHER_LAYER_IDS.CLOUDS];
      if (
        chips.has('viirs-pass') &&
        cloudsPayload.viirsTrueColor?.urlTemplate
      ) {
        layers.push({
          id: 'gibs-viirs-l9',
          kind: 'urlTemplate',
          url: cloudsPayload.viirsTrueColor.urlTemplate,
          maximumLevel: cloudsPayload.viirsTrueColor.maximumLevel || 9,
          alpha: cloudsPayload.viirsTrueColor.alpha || 0.58,
        });
      }
      if (chips.has('himawari-ir') && cloudsPayload.himawariIr?.urlTemplate) {
        layers.push({
          id: 'gibs-himawari-l6',
          kind: 'urlTemplate',
          url: cloudsPayload.himawariIr.urlTemplate,
          maximumLevel: cloudsPayload.himawariIr.maximumLevel || 6,
          alpha: cloudsPayload.himawariIr.alpha || 0.62,
        });
      }
    }

    if (active[WEATHER_LAYER_IDS.RADAR] && radarPayload) {
      const chips = activeChips[WEATHER_LAYER_IDS.RADAR];
      if (
        chips.has('global-z7') &&
        radarPayload.rainViewer?.available &&
        radarPayload.rainViewer?.tileUrlTemplate
      ) {
        layers.push({
          id: 'rainviewer-z7',
          kind: 'urlTemplate',
          url: radarPayload.rainViewer.tileUrlTemplate,
          maximumLevel: radarPayload.rainViewer.maxNativeZoom || 7,
          alpha: 0.65,
        });
      }
      const domes = Array.isArray(radarPayload.domes) ? radarPayload.domes : [];
      for (let i = 0; i < domes.length; i += 1) {
        const d = domes[i];
        if (!d.frameUrl || !d.bounds) continue;
        const allow =
          (d.id === 'IDR643' && chips.has('buckland-128k')) ||
          (d.id === 'IDR642' && chips.has('adelaide-256k')) ||
          (d.id !== 'IDR643' && d.id !== 'IDR642' && chips.has('au-capitals'));
        if (!allow) continue;
        layers.push({
          id: `bom-${d.id}`,
          kind: 'singleTile',
          url: d.frameUrl,
          west: d.bounds.west,
          south: d.bounds.south,
          east: d.bounds.east,
          north: d.bounds.north,
          alpha: 0.72,
        });
      }
    }

    if (layers.length === 0) {
      bridge.clearWeatherImageryOverlay?.();
    } else {
      bridge.syncWeatherImageryOverlay(layers);
    }
  }

  function syncMetarBadges() {
    const bridge = getBridge();
    if (!bridge?.syncWeatherMetarOverlay) return;
    if (!active[WEATHER_LAYER_IDS.METAR] || !metarPayload?.stations?.length) {
      bridge.clearWeatherMetarOverlay?.();
      return;
    }
    const stations = metarPayload.stations.map((s) => ({
      id: `metar-${s.icaoId}`,
      lat: s.lat,
      lon: s.lon,
      altM: (s.elevM || 20) + 45,
      color:
        s.fltCat === 'LIFR' || s.fltCat === 'IFR'
          ? '#f43f5e'
          : s.fltCat === 'MVFR'
            ? '#f59e0b'
            : '#38bdf8',
      // i18n-ignore: aviation METAR station telemetry label
      label: `${s.icaoId} ${s.tempC ?? '--'}C · ${s.wdirDeg ?? '--'}/${s.wspdKt ?? '--'}kt · QNH ${s.qnhHpa ?? '--'}`,
    }));
    bridge.syncWeatherMetarOverlay(stations);
  }

  async function refreshActiveWeather() {
    if (document.hidden || !anyActive()) return;
    const tasks = [];
    if (active[WEATHER_LAYER_IDS.RADAR]) {
      tasks.push(
        fetch('/api/oliv/weather/bom-radar?site=IDR643', {
          credentials: 'same-origin',
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (!data) return;
            radarPayload = data;
            updateMenuBadge(
              WEATHER_LAYER_IDS.RADAR,
              data.domes?.length || 9,
              // i18n-ignore: BoM radar provenance subtitle
              `BoM Radial .T. · ${data.provenance || 'LIVE'}`,
            );
          })
          .catch(() => {}),
      );
    }
    if (active[WEATHER_LAYER_IDS.CLOUDS]) {
      tasks.push(
        fetch('/api/oliv/weather/clouds', { credentials: 'same-origin' })
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (!data) return;
            cloudsPayload = data;
            updateMenuBadge(
              WEATHER_LAYER_IDS.CLOUDS,
              2,
              // i18n-ignore: GIBS satellite cloud date subtitle
              `Himawari-L6 default · VIIRS-L9 ${data.completedUtcDate || ''}`,
            );
          })
          .catch(() => {}),
      );
    }
    if (active[WEATHER_LAYER_IDS.METAR]) {
      tasks.push(
        fetch('/api/oliv/weather/metar', { credentials: 'same-origin' })
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (!data) return;
            metarPayload = data;
            const yped = data.stations?.find((s) => s.icaoId === 'YPED');
            updateMenuBadge(
              WEATHER_LAYER_IDS.METAR,
              data.stationCount || 0,
              // i18n-ignore: live METAR QNH subtitle
              yped?.qnhHpa
                ? `YPED QNH ${yped.qnhHpa} hPa · ${data.provenance || 'LIVE'}`
                : `AviationWeather JSON · ${data.provenance || 'LIVE'}`,
            );
          })
          .catch(() => {}),
      );
    }
    await Promise.all(tasks);
    syncImagery();
    syncMetarBadges();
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
          void refreshActiveWeather();
        }
      }, 180_000);
    }
  }

  async function setLayerEnabled(layerId, enabled, { chips } = {}) {
    if (!(layerId in active)) return false;
    active[layerId] = Boolean(enabled);
    if (Array.isArray(chips)) {
      activeChips[layerId] = new Set(chips);
    }
    if (active[layerId]) {
      await refreshActiveWeather();
    } else {
      syncImagery();
      syncMetarBadges();
    }
    syncPollingLoop();
    return active[layerId];
  }

  function setChipFilter(layerId, chipId, enabled) {
    const set = activeChips[layerId];
    if (!set) return;
    if (enabled) set.add(chipId);
    else set.delete(chipId);
    if (active[layerId]) {
      syncImagery();
      syncMetarBadges();
    }
  }

  const onVisibility = () => {
    syncPollingLoop();
  };
  document.addEventListener('visibilitychange', onVisibility);

  const api = {
    WEATHER_LAYER_IDS,
    setLayerEnabled,
    setLayerActive: setLayerEnabled,
    setChipFilter,
    refreshActiveWeather,
    getState: () => ({
      active: { ...active },
      radarSite: radarPayload?.primarySite || null,
      cloudsDate: cloudsPayload?.completedUtcDate || null,
      metarCount: metarPayload?.stationCount || 0,
    }),
    disconnect() {
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
      document.removeEventListener('visibilitychange', onVisibility);
      getBridge()?.clearWeatherImageryOverlay?.();
      getBridge()?.clearWeatherMetarOverlay?.();
    },
  };

  window.olivRealtimeWeather = api;
  window.olivWeatherLayer = api;
  return api;
}
