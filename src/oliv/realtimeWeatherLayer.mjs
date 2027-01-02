/**
 * Phase 3B.4.2 — Worldwide Same-Origin Real-Time Weather Client Controller
 * (`src/oliv/realtimeWeatherLayer.mjs`).
 *
 * Pure browser ES module (`0` Cesium imports, `0` Node builtins, `0` static
 * JSON imports, `0` browser `http://` URLs, `0` cross-origin tile loads,
 * `0` watermarked RainViewer calls, `0` cold-boot fetches):
 *  - `oliv-bom-rain-radar`:        Same-origin `/api/oliv/weather/tiles/global-radar/{z}/{x}/{y}`
 *                                  (`LibreWXR` CC-BY-4.0 `512px` NEXRAD scheme `6` `z<=10`,
 *                                  optional `?arrows=light`, `+60m` `radar-nowcast`, clean
 *                                  `nowCOAST`/IEM/`IMERG` fallbacks) + dynamically mounted
 *                                  nearest `<= 12` BoM `.T.` suffix-exact `64/128/256 km`
 *                                  domes within `1,400 km` (swapping `IDR644` `64 km` over
 *                                  Mallala/Adelaide below `120 km` camera altitude).
 *  - `oliv-himawari-viirs-clouds`: Same-origin `/api/oliv/weather/tiles/global-ir/{z}/{x}/{y}`
 *                                  (`z<=7`) & `/api/oliv/weather/tiles/viirs-truecolor/{z}/{x}/{y}`
 *                                  (`z<=7`) shaded in a zero-main-thread-alloc `OffscreenCanvas`
 *                                  Web Worker with desert-safe chroma/thermal cloud physics,
 *                                  geostationary polar feathering, and `<10 km` AGL street-level
 *                                  descent fade (`0` binary `colorToAlphaThreshold`).
 *  - `oliv-metar-aws-lightning`:   Worldwide antimeridian-safe `?bbox=` METARs rendered via
 *                                  `2x` canvas-billboard pills (`0` missing `G`/`O`/`F` glyphs),
 *                                  single-shell `height=9500 m` geodesic `ISIGMET` + WMO CAP
 *                                  alert polygons, convective storm cells, and GOES/Meteosat
 *                                  lightning strike clusters — all tappable via `entityInspector`.
 */

import { installCloudAlphaShaderPool } from './cloudAlphaShader.mjs';

export const WEATHER_LAYER_IDS = Object.freeze({
  RADAR: 'oliv-bom-rain-radar',
  CLOUDS: 'oliv-himawari-viirs-clouds',
  METAR: 'oliv-metar-aws-lightning',
});

export const WEATHER_SAME_ORIGIN_PREFIX = '/api/oliv/weather/';
export const WEATHER_ATTRIBUTION =
  'Data: LibreWXR (CC BY 4.0) / BoM / NOAA / NASA GIBS';
export const RADAR_PIN_MAX_CAMERA_ALT_M = 350_000;
export const RADAR_PIN_DEDUPE_KM = 35;
export const BOM_DYNAMIC_MAX_DOMES = 12;
export const BOM_DYNAMIC_MAX_DIST_KM = 1_400;
export const BOM_LOCAL_64KM_ALT_THRESHOLD_M = 120_000;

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
 * Deduplicate co-located BoM radar sites within `35 km` (e.g. `IDR644`/`IDR643`/
 * `IDR642` at Adelaide Buckland Park) while preferring higher-resolution domes.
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
 * Dynamically select up to `12` nearest active Australian BoM `.T.` Doppler
 * domes intersecting or within `1,400 km` of the current camera position,
 * swapping in `IDR644` (`64 km` high-zoom) over Mallala/Adelaide whenever
 * camera altitude drops below `120 km`.
 */
export function selectActiveBomDomes(
  domes = [],
  {
    cameraLat = -34.4385,
    cameraLon = 138.5117,
    cameraAltM = 250_000,
    chips = new Set(['buckland-128k', 'au-capitals', 'global-z7']),
    maxDomes = BOM_DYNAMIC_MAX_DOMES,
    maxDistKm = BOM_DYNAMIC_MAX_DIST_KM,
  } = {},
) {
  const list = Array.isArray(domes) ? domes : [];
  const chipSet = chips instanceof Set ? chips : new Set(chips || []);
  const wantSaLocal = chipSet.has('buckland-128k');
  const wantAdl256 = chipSet.has('adelaide-256k');
  const wantRegional = chipSet.has('au-capitals');
  const lowAlt =
    Number.isFinite(Number(cameraAltM)) &&
    Number(cameraAltM) < BOM_LOCAL_64KM_ALT_THRESHOLD_M;

  const candidates = [];
  for (let i = 0; i < list.length; i += 1) {
    const d = list[i];
    if (!d?.id || !d.bounds) continue;
    const distKm = approxKm(cameraLat, cameraLon, d.centerLat, d.centerLon);
    const inRange = distKm <= maxDistKm + (Number(d.rangeKm) || 128);
    if (!inRange) continue;

    if (d.id === 'IDR644') {
      if (!wantSaLocal || !lowAlt || distKm > 180) continue;
    } else if (d.id === 'IDR643') {
      if (!wantSaLocal) continue;
      // Swap out 128 km Buckland Park when 64 km IDR644 takes over below 120 km right over SA
      if (lowAlt && distKm <= 120 && list.some((x) => x.id === 'IDR644')) {
        continue;
      }
    } else if (d.id === 'IDR642') {
      if (!wantAdl256) continue;
    } else if (d.id === 'IDR022') {
      // Prefer 128 km IDR023 at close range, 256 km IDR022 at wider view
      if (!wantRegional || lowAlt) continue;
    } else {
      if (!wantRegional) continue;
    }

    candidates.push({ dome: d, distKm });
  }

  candidates.sort(
    (a, b) => a.distKm - b.distKm || a.dome.rangeKm - b.dome.rangeKm,
  );

  // Avoid double-stacking same-site domes unless user explicitly turned ADELAIDE 256K ON
  const selected = [];
  const chosenSites = new Set();
  for (let i = 0; i < candidates.length && selected.length < maxDomes; i += 1) {
    const { dome } = candidates[i];
    const siteKey = `${dome.centerLat.toFixed(2)},${dome.centerLon.toFixed(2)}`;
    if (chosenSites.has(siteKey) && dome.id !== 'IDR642') continue;
    chosenSites.add(siteKey);
    selected.push(dome);
  }
  return selected;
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
    [WEATHER_LAYER_IDS.RADAR]: new Set([
      'buckland-128k',
      'au-capitals',
      'global-z7',
    ]),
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
  let lastMountedDomeIdsKey = '';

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
    const view = bridge?.isReady?.() ? bridge.getCameraView?.() : null;
    const camLat = Number.isFinite(view?.lat) ? view.lat : -34.4385;
    const camLon = Number.isFinite(view?.lon) ? view.lon : 138.5117;
    const camAltM = Number.isFinite(view?.height) ? view.height : 250_000;

    if (active[WEATHER_LAYER_IDS.CLOUDS] && cloudsPayload) {
      installCloudAlphaShaderPool();
      const chips = activeChips[WEATHER_LAYER_IDS.CLOUDS];
      if (chips.has('viirs-pass')) {
        const viirsUrl = toSameOriginWeatherUrl(
          cloudsPayload.viirsTrueColor?.proxyUrlTemplate,
          '/api/oliv/weather/tiles/viirs-truecolor/{z}/{x}/{y}',
        );
        layers.push({
          id: 'oliv-wx-viirs-noaa21',
          kind: 'urlTemplate',
          weatherRole: 'cloud',
          url: viirsUrl,
          maximumLevel: 7,
          tileWidth: 256,
          tileHeight: 256,
          alpha: Number(cloudsPayload.viirsTrueColor?.alpha) || 0.72,
          cloudAlphaShade: true,
          isGeostationary: false,
          credit: WEATHER_ATTRIBUTION,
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
          weatherRole: 'cloud',
          url: irUrl,
          maximumLevel: 7,
          tileWidth: 512,
          tileHeight: 512,
          alpha: Number(cloudsPayload.globalIr?.alpha) || 0.78,
          cloudAlphaShade: true,
          isGeostationary: true,
          credit: WEATHER_ATTRIBUTION,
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
          weatherRole: 'radar',
          url: imergUrl,
          maximumLevel: 6,
          tileWidth: 256,
          tileHeight: 256,
          alpha: 0.68,
          cloudAlphaShade: false,
          credit: WEATHER_ATTRIBUTION,
        });
      }
    }

    let mountedDomes = [];
    if (active[WEATHER_LAYER_IDS.RADAR] && radarPayload) {
      const chips = activeChips[WEATHER_LAYER_IDS.RADAR];
      const arrows = chips.has('motion-arrows');
      if (chips.has('global-z7')) {
        const baseRadarUrl = toSameOriginWeatherUrl(
          radarPayload.libreWxr?.tileUrlTemplate,
          '/api/oliv/weather/tiles/global-radar/{z}/{x}/{y}',
        );
        const radarTileUrl = arrows
          ? `${baseRadarUrl}${baseRadarUrl.includes('?') ? '&' : '?'}arrows=light`
          : baseRadarUrl;
        layers.push({
          id: 'oliv-wx-global-radar',
          kind: 'urlTemplate',
          weatherRole: 'radar',
          url: radarTileUrl,
          maximumLevel: 10,
          tileWidth: 512,
          tileHeight: 512,
          alpha: 0.72,
          cloudAlphaShade: false,
          credit: WEATHER_ATTRIBUTION,
        });
      }
      if (chips.has('radar-nowcast')) {
        const nowcastUrl = toSameOriginWeatherUrl(
          radarPayload.libreWxr?.nowcastTileUrlTemplate,
          '/api/oliv/weather/tiles/radar-nowcast/{z}/{x}/{y}?arrows=light',
        );
        layers.push({
          id: 'oliv-wx-radar-nowcast',
          kind: 'urlTemplate',
          weatherRole: 'radar',
          url: nowcastUrl,
          maximumLevel: 10,
          tileWidth: 512,
          tileHeight: 512,
          alpha: 0.64,
          cloudAlphaShade: false,
          credit: WEATHER_ATTRIBUTION,
        });
      }
      mountedDomes = selectActiveBomDomes(radarPayload.domes || [], {
        cameraLat: camLat,
        cameraLon: camLon,
        cameraAltM: camAltM,
        chips,
      });
      lastMountedDomeIdsKey = mountedDomes.map((d) => d.id).join(',');
      for (let i = 0; i < mountedDomes.length; i += 1) {
        const d = mountedDomes[i];
        const frameUrl = toSameOriginWeatherUrl(
          d.frameUrl,
          `/api/oliv/weather/bom-radar/${encodeURIComponent(d.id)}.png`,
        );
        layers.push({
          id: `bom-${d.id}`,
          kind: 'singleTile',
          weatherRole: 'radar',
          url: frameUrl,
          tileWidth: Number(d.tileWidth) || 512,
          tileHeight: Number(d.tileHeight) || 512,
          west: d.bounds.west,
          south: d.bounds.south,
          east: d.bounds.east,
          north: d.bounds.north,
          alpha: 0.76,
          cloudAlphaShade: false,
          credit: WEATHER_ATTRIBUTION,
        });
      }
    } else {
      lastMountedDomeIdsKey = '';
    }

    if (layers.length === 0) {
      bridge.clearWeatherImageryOverlay?.();
    } else {
      bridge.syncWeatherImageryOverlay(layers);
    }

    // Register tappable BoM Doppler radar station pins below 350 km when radar is ON
    if (active[WEATHER_LAYER_IDS.RADAR] && mountedDomes.length > 0) {
      const deduped = deduplicateRadarSites(mountedDomes);
      bridge.syncLivingWorldOverlay?.('wx-bom-radars', {
        points: deduped.map((d) => ({
          id: `bom-pin-${d.id}`,
          lat: d.centerLat,
          lon: d.centerLon,
          altM: 120,
          size: 7,
          color: '#00E5FF',
          // i18n-ignore: BoM Doppler product pin label
          label: `BoM ${d.id} · ${d.rangeKm} km`,
          isRadarPin: true,
          labelMaxCameraAltM: RADAR_PIN_MAX_CAMERA_ALT_M,
          labelMaxDistM: 450_000,
          priority: 4,
          inspect: {
            layerId: WEATHER_LAYER_IDS.RADAR,
            category: 'BOM DOPPLER RADAR',
            provenance: 'BOM_DOPPLER',
            title: `${d.name || d.id} (${d.id})`,
            lat: d.centerLat,
            lon: d.centerLon,
            altM: 120,
            color: '#00E5FF',
            metrics: [
              { k: 'Product ID', v: d.id },
              { k: 'Region', v: d.region || 'AU' },
              { k: 'Range Radius', v: `${d.rangeKm} km` },
              { k: 'Tile Format', v: '512x512 .T. Radial PNG' },
              { k: 'Cadence', v: '5-6 min UTC' },
              {
                k: 'Latest Frame',
                v: d.latestTimestamp || 'Live Proxy',
              },
            ],
            rawText: `BoM single-site radial Doppler ${d.id} (${d.siteName || d.name}) · Bounds [${d.bounds.south.toFixed(2)}, ${d.bounds.west.toFixed(2)}] to [${d.bounds.north.toFixed(2)}, ${d.bounds.east.toFixed(2)}]`,
          },
        })),
      });
    } else {
      bridge.clearLivingWorldOverlay?.('wx-bom-radars');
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
    const rawStormCells =
      showHazards && Array.isArray(hazardsPayload?.stormCells)
        ? hazardsPayload.stormCells
        : [];
    const rawLightning =
      showHazards && Array.isArray(hazardsPayload?.lightning)
        ? hazardsPayload.lightning
        : [];

    if (
      rawStations.length === 0 &&
      rawHazards.length === 0 &&
      rawStormCells.length === 0 &&
      rawLightning.length === 0
    ) {
      bridge.clearWeatherMetarOverlay?.();
      return;
    }

    const stations = rawStations.map((s) => {
      const { macroLabel, localLabel } = formatMetarBadgeTexts(s);
      const col =
        s.fltCat === 'LIFR' || s.fltCat === 'IFR'
          ? '#f43f5e'
          : s.fltCat === 'MVFR'
            ? '#f59e0b'
            : '#10b981';
      return {
        id: `metar-${s.icaoId}`,
        icaoId: s.icaoId,
        name: s.name || s.icaoId,
        fltCat: s.fltCat || 'VFR',
        lat: s.lat,
        lon: s.lon,
        altM: (s.elevM || 20) + 45,
        tempC: s.tempC,
        dewpC: s.dewpC,
        qnhHpa: s.qnhHpa,
        wdirDeg: s.wdirDeg,
        wdirRaw: s.wdirRaw,
        wspdKt: s.wspdKt,
        wgstKt: s.wgstKt,
        windLabel: s.windLabel,
        rawOb: s.rawOb || '',
        reportTime: s.reportTime || null,
        provenance:
          s.provenance || metarPayload?.provenance || 'LIVE_REMOTE_200',
        color: col,
        macroLabel,
        localLabel,
        label: macroLabel,
        inspect: {
          layerId: WEATHER_LAYER_IDS.METAR,
          category: 'SURFACE METAR / AWS',
          provenance:
            s.provenance || metarPayload?.provenance || 'LIVE_REMOTE_200',
          title: `${s.icaoId} · ${s.name || s.icaoId}`,
          lat: s.lat,
          lon: s.lon,
          altM: s.elevM || 0,
          color: col,
          metrics: [
            { k: 'Flight Rules', v: s.fltCat || 'VFR' },
            {
              k: 'Temperature',
              v: Number.isFinite(Number(s.tempC))
                ? `${Number(s.tempC).toFixed(1)} °C`
                : 'N/A',
            },
            {
              k: 'Dew Point',
              v: Number.isFinite(Number(s.dewpC))
                ? `${Number(s.dewpC).toFixed(1)} °C`
                : 'N/A',
            },
            {
              k: 'QNH Pressure',
              v: Number.isFinite(Number(s.qnhHpa))
                ? `${Number(s.qnhHpa).toFixed(1)} hPa`
                : 'N/A',
            },
            { k: 'Surface Wind', v: s.windLabel || 'Calm' },
            {
              k: 'Elevation',
              v: `${Math.round(Number(s.elevM) || 0)} m`,
            },
            {
              k: 'Observed UTC',
              v: s.reportTime ? String(s.reportTime).slice(0, 19) : 'Live',
            },
          ],
          rawText: s.rawOb || `${s.icaoId} ${localLabel}`,
        },
      };
    });

    const enrichedHazards = rawHazards.map((hz) => ({
      ...hz,
      inspect: {
        layerId: WEATHER_LAYER_IDS.METAR,
        category:
          hz.source === 'WMO_CAP'
            ? 'WMO CAP WEATHER ALERT'
            : `${hz.source || 'ISIGMET'} HAZARD`,
        provenance:
          hz.source === 'WMO_CAP' ? 'LIBREWXR_CC_BY_4' : 'LIVE_REMOTE_200',
        // i18n-ignore: O.L.I.V. telemetry dossier title
        title: hz.label || hz.hazard || 'Severe Weather Advisory',
        lat: hz.centerLat,
        lon: hz.centerLon,
        altM: 9_500,
        color: hz.color || '#f59e0b',
        metrics: [
          { k: 'Hazard Type', v: hz.hazard || 'CONVECTIVE' },
          { k: 'Source', v: hz.source || 'ISIGMET' },
          { k: 'FIR / Area', v: hz.firName || hz.firId || 'Global' },
          {
            k: 'Top Altitude',
            v: `FL${Math.round((Number(hz.maxAltM) || 9500) / 30.48)}`,
          },
          { k: 'Span Radius', v: `${hz.radiusKm || 60} km` },
          {
            k: 'Valid Until',
            v: hz.validTo ? String(hz.validTo).slice(0, 19) : 'Active',
          },
        ],
        rawText: hz.rawText || hz.label || '',
      },
    }));

    const enrichedCells = rawStormCells.map((c) => ({
      ...c,
      inspect: {
        layerId: WEATHER_LAYER_IDS.METAR,
        category: 'CONVECTIVE STORM CELL',
        provenance: 'LIBREWXR_CC_BY_4',
        // i18n-ignore: O.L.I.V. telemetry dossier title
        title: `Convective Cell ${c.id} · ${c.maxDbz} dBZ`,
        lat: c.lat,
        lon: c.lon,
        altM: Math.round((c.topKm || 11) * 1000),
        color: c.color || '#ef4444',
        metrics: [
          { k: 'Peak Reflectivity', v: `${c.maxDbz} dBZ` },
          { k: 'Motion Speed', v: `${c.speedKmh} km/h` },
          { k: 'Motion Heading', v: `${c.headingDeg}°` },
          { k: 'Echo Top', v: `${c.topKm} km` },
          { k: 'Hail Signature', v: c.hail ? 'DETECTED' : 'None' },
          { k: 'Severity', v: c.severe ? 'SEVERE' : 'Active' },
        ],
        rawText: `LibreWXR Storm Cell ${c.id}: ${c.maxDbz} dBZ moving ${c.headingDeg}° at ${c.speedKmh} km/h (top ${c.topKm} km).`,
      },
    }));

    const enrichedLightning = rawLightning.map((lt) => ({
      ...lt,
      inspect: {
        layerId: WEATHER_LAYER_IDS.METAR,
        category: 'SATELLITE LIGHTNING CLUSTER',
        provenance: 'LIBREWXR_CC_BY_4',
        // i18n-ignore: O.L.I.V. telemetry dossier title
        title: `Lightning Cluster · ${lt.flashCount} Flashes`,
        lat: lt.lat,
        lon: lt.lon,
        altM: 12_000,
        color: '#facc15',
        metrics: [
          { k: 'Sensor', v: lt.sensor || 'GLM / MTG-LI' },
          { k: 'Flash Count', v: String(lt.flashCount || 1) },
          {
            k: 'Peak Current',
            v: Number.isFinite(lt.peakCurrentKa)
              ? `${lt.peakCurrentKa} kA`
              : 'Optical GLM',
          },
          {
            k: 'Observed UTC',
            v: lt.observedAt ? String(lt.observedAt).slice(0, 19) : 'Live',
          },
        ],
        rawText: `LibreWXR ${lt.sensor} optical lightning cluster (${lt.flashCount} flashes) at ${lt.lat.toFixed(3)}, ${lt.lon.toFixed(3)}.`,
      },
    }));

    bridge.syncWeatherMetarOverlay(stations, enrichedHazards, {
      stormCells: enrichedCells,
      lightning: enrichedLightning,
    });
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
              deduped.length || data.domes?.length || 30,
              // i18n-ignore: LibreWXR & 30-dome BoM radar provenance subtitle
              `LibreWXR 512px + ${deduped.length || 30}-Dome BoM · ${data.provenance || 'LIVE'}`,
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
              `360° Worker Clouds · VIIRS NOAA-21 ${data.completedUtcDate || ''}`,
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
            const hazardCount =
              (hazardsPayload?.count || 0) +
              (hazardsPayload?.stormCellCount || 0) +
              (hazardsPayload?.lightningCount || 0);
            updateMenuBadge(
              WEATHER_LAYER_IDS.METAR,
              (data.stationCount || 0) + hazardCount,
              // i18n-ignore: global METAR & ISIGMET/WMO CAP subtitle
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
    if (document.hidden) return;
    const needMetar = active[WEATHER_LAYER_IDS.METAR];
    const needRadarDomes = active[WEATHER_LAYER_IDS.RADAR] && radarPayload;
    if (!needMetar && !needRadarDomes) return;
    if (cameraMoveDebounceTimer !== null) {
      window.clearTimeout(cameraMoveDebounceTimer);
    }
    cameraMoveDebounceTimer = window.setTimeout(() => {
      cameraMoveDebounceTimer = null;
      if (document.hidden) return;
      if (active[WEATHER_LAYER_IDS.RADAR] && radarPayload) {
        const view = getBridge()?.isReady?.()
          ? getBridge().getCameraView?.()
          : null;
        const nextDomes = selectActiveBomDomes(radarPayload.domes || [], {
          cameraLat: Number.isFinite(view?.lat) ? view.lat : -34.4385,
          cameraLon: Number.isFinite(view?.lon) ? view.lon : 138.5117,
          cameraAltM: Number.isFinite(view?.height) ? view.height : 250_000,
          chips: activeChips[WEATHER_LAYER_IDS.RADAR],
        });
        const nextKey = nextDomes.map((d) => d.id).join(',');
        if (nextKey !== lastMountedDomeIdsKey) {
          syncImagery();
        }
      }
      if (active[WEATHER_LAYER_IDS.METAR]) {
        void refreshActiveWeather();
      }
    }, 650);
  };
  window.addEventListener('oliv:camera-move-end', onCameraMoveEnd);

  const api = {
    WEATHER_LAYER_IDS,
    WEATHER_ATTRIBUTION,
    setLayerEnabled,
    setLayerActive: setLayerEnabled,
    setChipFilter,
    refreshActiveWeather,
    deduplicateRadarSites,
    selectActiveBomDomes,
    formatMetarBadgeTexts,
    getState: () => ({
      active: { ...active },
      radarSite: radarPayload?.primarySite || null,
      radarDomeCount: radarPayload?.domes?.length || 0,
      cloudsDate: cloudsPayload?.completedUtcDate || null,
      metarCount: metarPayload?.stationCount || 0,
      hazardCount: hazardsPayload?.count || 0,
      stormCellCount: hazardsPayload?.stormCellCount || 0,
      lightningCount: hazardsPayload?.lightningCount || 0,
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
      getBridge()?.clearLivingWorldOverlay?.('wx-bom-radars');
    },
  };

  window.olivRealtimeWeather = api;
  window.olivWeatherLayer = api;
  return api;
}
