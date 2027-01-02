/**
 * Phase 3B.4.1 — Worldwide Same-Origin Real-Time Weather Client Controller
 * (`src/oliv/realtimeWeatherLayer.mjs`).
 *
 * Pure browser ES module (`0` Cesium imports, `0` Node builtins, `0` static
 * JSON imports, `0` browser `http://` URLs, `0` cross-origin tile loads,
 * `0` cold-boot fetches, `0` emojis):
 *  - `oliv-bom-rain-radar`:        Same-origin `/api/oliv/weather/tiles/global-radar/{z}/{x}/{y}`
 *                                  (RainViewer v2 verbatim hash path `color=2` + `nowCOAST` /
 *                                  IEM NEXRAD + `IMERG`) + `/api/oliv/weather/bom-radar/{siteId}.png`
 *                                  `512×512` single-site radial domes (`IDR00004` excluded).
 *  - `oliv-himawari-viirs-clouds`: Same-origin `/api/oliv/weather/tiles/global-ir/{z}/{x}/{y}`
 *                                  (360° NOAA `nowCOAST` + IEM + GIBS Himawari/GOES IR),
 *                                  `/api/oliv/weather/tiles/viirs-truecolor/{z}/{x}/{y}` (`VIIRS_NOAA21`
 *                                  `z <= 7` with GPU `colorToAlpha`), and
 *                                  `/api/oliv/weather/tiles/imerg-precip/{z}/{x}/{y}`.
 *  - `oliv-metar-aws-lightning`:   Worldwide antimeridian-safe `?bbox=` METARs (`inHg->hPa` &
 *                                  `VRB`-safe, dark-backed collision-culled badges) + worldwide
 *                                  `ISIGMET`/`AIRSIGMET` 3D hazard polygons.
 * All 3D dual-drapes (`scene.imageryLayers` + `Cesium3DTileset#imageryLayers`)
 * and badges route through `window.__olivRenderBridge`.
 */

export const WEATHER_LAYER_IDS = Object.freeze({
  RADAR: 'oliv-bom-rain-radar',
  CLOUDS: 'oliv-himawari-viirs-clouds',
  METAR: 'oliv-metar-aws-lightning',
});

export const WEATHER_SAME_ORIGIN_PREFIX = '/api/oliv/weather/';
export const RADAR_PIN_MAX_CAMERA_ALT_M = 350_000;
export const RADAR_PIN_DEDUPE_KM = 35;

function getBridge() {
  return window.__olivRenderBridge || null;
}

function toSameOriginWeatherUrl(rawUrl, fallbackPath) {
  const s = String(rawUrl || '').trim();
  if (s.startsWith(WEATHER_SAME_ORIGIN_PREFIX)) return s;
  return fallbackPath;
}

function approxKm(lat1, lon1, lat2, lon2) {
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * 111.132;
  const cosLat = Math.cos((lat1 + lat2) * 0.5 * toRad);
  const dLon = (lon2 - lon1) * 111.32 * cosLat;
  return Math.hypot(dLat, dLon);
}

/**
 * Deduplicate co-located BoM radar sites within `35 km` (e.g. `IDR643` 128 km
 * & `IDR642` 256 km at Adelaide Buckland Park) while preferring higher-zoom
 * 128 km domes.
 */
export function deduplicateRadarSites(
  domes = [],
  minDistKm = RADAR_PIN_DEDUPE_KM,
) {
  const out = [];
  const list = Array.isArray(domes) ? domes : [];
  for (let i = 0; i < list.length; i += 1) {
    const d = list[i];
    if (!d || !Number.isFinite(d.centerLat) || !Number.isFinite(d.centerLon)) {
      continue;
    }
    const tooClose = out.some(
      (prev) =>
        approxKm(prev.centerLat, prev.centerLon, d.centerLat, d.centerLon) <
        minDistKm,
    );
    if (!tooClose) out.push(d);
  }
  return out;
}

/**
 * Format compact macro and detailed local METAR strings (`VRB`-safe, never `NaN°`).
 */
export function formatMetarBadgeTexts(station = {}) {
  const icao = String(station.icaoId || station.id || 'WX').toUpperCase();
  const temp = Number.isFinite(Number(station.tempC))
    ? `${Math.round(Number(station.tempC))}°C`
    : null;
  const qnh = Number.isFinite(Number(station.qnhHpa))
    ? `${Math.round(Number(station.qnhHpa))} hPa`
    : null;
  const wind =
    station.windLabel ||
    (Number.isFinite(Number(station.wspdKt))
      ? station.isVariableWind ||
        String(station.wdirRaw).toUpperCase() === 'VRB'
        ? `VRB/${Math.round(Number(station.wspdKt))}kt`
        : Number.isFinite(Number(station.wdirDeg))
          ? `${String(Math.round(Number(station.wdirDeg))).padStart(3, '0')}/${Math.round(Number(station.wspdKt))}kt`
          : `${Math.round(Number(station.wspdKt))}kt`
      : null);

  const head = [icao, temp].filter(Boolean).join(' ');
  const macroLabel = [head, qnh].filter(Boolean).join(' · ');
  const localLabel = [head, wind, qnh].filter(Boolean).join(' · ');
  return {
    macroLabel: macroLabel || icao,
    localLabel: localLabel || macroLabel || icao,
  };
}

function deriveCameraBboxQuery() {
  const bridge = getBridge();
  const view = bridge?.isReady?.() ? bridge.getCameraView?.() : null;
  if (
    !view ||
    !Number.isFinite(view.lat) ||
    !Number.isFinite(view.lon) ||
    !Number.isFinite(view.height)
  ) {
    return '';
  }
  const h = Math.max(1_000, view.height);
  // Macro / orbital view -> request worldwide 100+ hub catalog
  if (h >= 2_600_000) {
    return '?zoom=3';
  }
  const halfLatDeg = Math.min(18, Math.max(1.8, (h / 111_000) * 1.15));
  const cosLat = Math.max(0.25, Math.cos((view.lat * Math.PI) / 180));
  const halfLonDeg = Math.min(24, halfLatDeg / cosLat);
  const minLat = Math.max(-85, view.lat - halfLatDeg);
  const maxLat = Math.min(85, view.lat + halfLatDeg);
  let minLon = view.lon - halfLonDeg;
  let maxLon = view.lon + halfLonDeg;
  if (minLon < -180) minLon += 360;
  if (maxLon > 180) maxLon -= 360;
  const approxZoom = Math.max(
    3,
    Math.min(14, Math.round(14 - Math.log2(Math.max(1, h / 12_000)))),
  );
  return `?bbox=${minLat.toFixed(2)},${minLon.toFixed(2)},${maxLat.toFixed(2)},${maxLon.toFixed(2)}&zoom=${approxZoom}`;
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
  let hazardsPayload = null;
  let pollTimer = null;
  let cameraMoveDebounceTimer = null;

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
      if (chips.has('viirs-pass')) {
        const viirsUrl = toSameOriginWeatherUrl(
          cloudsPayload.viirsTrueColor?.proxyUrlTemplate,
          '/api/oliv/weather/tiles/viirs-truecolor/{z}/{x}/{y}',
        );
        layers.push({
          id: 'oliv-wx-viirs-noaa21',
          kind: 'urlTemplate',
          url: viirsUrl,
          maximumLevel: Math.min(
            7,
            Number(cloudsPayload.viirsTrueColor?.maximumLevel) || 7,
          ),
          alpha: Number(cloudsPayload.viirsTrueColor?.alpha) || 0.58,
          colorToAlpha: true,
          colorToAlphaThreshold: 0.22,
        });
      }
      if (chips.has('himawari-ir')) {
        const irUrl = toSameOriginWeatherUrl(
          cloudsPayload.globalIr?.proxyUrlTemplate ||
            cloudsPayload.himawariIr?.proxyUrlTemplate,
          '/api/oliv/weather/tiles/global-ir/{z}/{x}/{y}',
        );
        layers.push({
          id: 'oliv-wx-global-ir',
          kind: 'urlTemplate',
          url: irUrl,
          maximumLevel: Math.min(
            6,
            Number(cloudsPayload.globalIr?.maximumLevel) || 6,
          ),
          alpha: Number(cloudsPayload.globalIr?.alpha) || 0.72,
          colorToAlpha: true,
          colorToAlphaThreshold: 0.22,
        });
      }
      if (chips.has('imerg-precip')) {
        const imergUrl = toSameOriginWeatherUrl(
          cloudsPayload.imergPrecip?.proxyUrlTemplate,
          '/api/oliv/weather/tiles/imerg-precip/{z}/{x}/{y}',
        );
        layers.push({
          id: 'oliv-wx-imerg-precip',
          kind: 'urlTemplate',
          url: imergUrl,
          maximumLevel: 6,
          alpha: 0.68,
          colorToAlpha: false,
        });
      }
    }

    if (active[WEATHER_LAYER_IDS.RADAR] && radarPayload) {
      const chips = activeChips[WEATHER_LAYER_IDS.RADAR];
      if (chips.has('global-z7')) {
        const radarTileUrl = toSameOriginWeatherUrl(
          radarPayload.rainViewer?.tileUrlTemplate,
          '/api/oliv/weather/tiles/global-radar/{z}/{x}/{y}',
        );
        layers.push({
          id: 'oliv-wx-global-radar',
          kind: 'urlTemplate',
          url: radarTileUrl,
          maximumLevel: Number(radarPayload.rainViewer?.proxyMaximumLevel) || 9,
          alpha: 0.68,
          colorToAlpha: false,
        });
      }
      const domes = Array.isArray(radarPayload.domes) ? radarPayload.domes : [];
      for (let i = 0; i < domes.length; i += 1) {
        const d = domes[i];
        if (!d?.id || !d.bounds) continue;
        const allow =
          (d.id === 'IDR643' && chips.has('buckland-128k')) ||
          (d.id === 'IDR642' && chips.has('adelaide-256k')) ||
          (d.id !== 'IDR643' && d.id !== 'IDR642' && chips.has('au-capitals'));
        if (!allow) continue;
        const frameUrl = toSameOriginWeatherUrl(
          d.frameUrl,
          `/api/oliv/weather/bom-radar/${encodeURIComponent(d.id)}.png`,
        );
        layers.push({
          id: `bom-${d.id}`,
          kind: 'singleTile',
          url: frameUrl,
          tileWidth: Number(d.tileWidth) || 512,
          tileHeight: Number(d.tileHeight) || 512,
          west: d.bounds.west,
          south: d.bounds.south,
          east: d.bounds.east,
          north: d.bounds.north,
          alpha: 0.74,
          colorToAlpha: false,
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
    if (!active[WEATHER_LAYER_IDS.METAR]) {
      bridge.clearWeatherMetarOverlay?.();
      return;
    }
    const chips = activeChips[WEATHER_LAYER_IDS.METAR];
    const showMetar = chips.has('airport-metar') || chips.has('qnh-pressure');
    const showHazards = chips.has('storm-lightning');
    const rawStations =
      showMetar && Array.isArray(metarPayload?.stations)
        ? metarPayload.stations
        : [];
    const rawHazards =
      showHazards && Array.isArray(hazardsPayload?.hazards)
        ? hazardsPayload.hazards
        : [];

    if (rawStations.length === 0 && rawHazards.length === 0) {
      bridge.clearWeatherMetarOverlay?.();
      return;
    }

    const stations = rawStations.map((s) => {
      const { macroLabel, localLabel } = formatMetarBadgeTexts(s);
      return {
        id: `metar-${s.icaoId}`,
        icaoId: s.icaoId,
        name: s.name || s.icaoId,
        fltCat: s.fltCat || 'VFR',
        lat: s.lat,
        lon: s.lon,
        altM: (s.elevM || 20) + 45,
        tempC: s.tempC,
        qnhHpa: s.qnhHpa,
        wdirDeg: s.wdirDeg,
        wdirRaw: s.wdirRaw,
        wspdKt: s.wspdKt,
        windLabel: s.windLabel,
        color:
          s.fltCat === 'LIFR' || s.fltCat === 'IFR'
            ? '#f43f5e'
            : s.fltCat === 'MVFR'
              ? '#f59e0b'
              : '#10b981',
        // Compact macro label (`YPAD 22°C · 1021 hPa`) + local label with wind below 350 km
        macroLabel,
        localLabel,
        label: macroLabel,
      };
    });

    bridge.syncWeatherMetarOverlay(stations, rawHazards);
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
            const deduped = deduplicateRadarSites(data.domes || []);
            updateMenuBadge(
              WEATHER_LAYER_IDS.RADAR,
              deduped.length || data.domes?.length || 9,
              // i18n-ignore: global & BoM radar provenance subtitle
              `Global Radar + BoM .T. · ${data.provenance || 'LIVE'}`,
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
              3,
              // i18n-ignore: 360 global cloud mosaic & NOAA-21 VIIRS subtitle
              `360° Global IR · VIIRS NOAA-21 ${data.completedUtcDate || ''}`,
            );
          })
          .catch(() => {}),
      );
    }
    if (active[WEATHER_LAYER_IDS.METAR]) {
      const q = deriveCameraBboxQuery();
      tasks.push(
        fetch(`/api/oliv/weather/metar${q}`, { credentials: 'same-origin' })
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (!data) return;
            metarPayload = data;
            const yped = data.stations?.find((s) => s.icaoId === 'YPED');
            const hazardCount = hazardsPayload?.count || 0;
            updateMenuBadge(
              WEATHER_LAYER_IDS.METAR,
              (data.stationCount || 0) + hazardCount,
              // i18n-ignore: global METAR & ISIGMET subtitle
              yped?.qnhHpa
                ? `Global METAR · YPED ${yped.qnhHpa} hPa · ${data.provenance || 'LIVE'}`
                : `Global METAR (${data.stationCount || 0}) · ${data.provenance || 'LIVE'}`,
            );
          })
          .catch(() => {}),
      );
      if (activeChips[WEATHER_LAYER_IDS.METAR].has('storm-lightning')) {
        tasks.push(
          fetch('/api/oliv/weather/hazards', { credentials: 'same-origin' })
            .then((r) => (r.ok ? r.json() : null))
            .then((data) => {
              if (!data) return;
              hazardsPayload = data;
            })
            .catch(() => {}),
        );
      }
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
      if (
        layerId === WEATHER_LAYER_IDS.METAR &&
        chipId === 'storm-lightning' &&
        enabled &&
        !hazardsPayload
      ) {
        void refreshActiveWeather();
      } else {
        syncImagery();
        syncMetarBadges();
      }
    }
  }

  const onVisibility = () => {
    syncPollingLoop();
  };
  document.addEventListener('visibilitychange', onVisibility);

  const onCameraMoveEnd = () => {
    if (!active[WEATHER_LAYER_IDS.METAR] || document.hidden) return;
    if (cameraMoveDebounceTimer !== null) {
      window.clearTimeout(cameraMoveDebounceTimer);
    }
    cameraMoveDebounceTimer = window.setTimeout(() => {
      cameraMoveDebounceTimer = null;
      if (active[WEATHER_LAYER_IDS.METAR] && !document.hidden) {
        void refreshActiveWeather();
      }
    }, 900);
  };
  window.addEventListener('oliv:camera-move-end', onCameraMoveEnd);

  const api = {
    WEATHER_LAYER_IDS,
    setLayerEnabled,
    setLayerActive: setLayerEnabled,
    setChipFilter,
    refreshActiveWeather,
    deduplicateRadarSites,
    formatMetarBadgeTexts,
    getState: () => ({
      active: { ...active },
      radarSite: radarPayload?.primarySite || null,
      cloudsDate: cloudsPayload?.completedUtcDate || null,
      metarCount: metarPayload?.stationCount || 0,
      hazardCount: hazardsPayload?.count || 0,
      sameOriginOnly: true,
    }),
    disconnect() {
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
      if (cameraMoveDebounceTimer !== null) {
        window.clearTimeout(cameraMoveDebounceTimer);
        cameraMoveDebounceTimer = null;
      }
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('oliv:camera-move-end', onCameraMoveEnd);
      getBridge()?.clearWeatherImageryOverlay?.();
      getBridge()?.clearWeatherMetarOverlay?.();
    },
  };

  window.olivRealtimeWeather = api;
  window.olivWeatherLayer = api;
  return api;
}
