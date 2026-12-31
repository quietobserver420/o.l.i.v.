/**
 * Phase 3B.2 — Boot-Hidden (`0x0`) 4-Domain 13-Feed Provenance-Tagged H3
 * Anomaly Hunter, True J2000 `GMST` Sidereal Sky Overlay & Multi-Domain H3
 * Convergence -> WebCrypto SHA-256 `olivVault` Scriptorium Bridge
 * (`src/oliv/anomalyLayer.mjs`).
 *
 * Strictly isolated pure browser ES module:
 *  - ZERO `node:*`, ZERO `server/*`, ZERO `cesium` imports, ZERO static JSON
 *    imports, ZERO `fetch()` at module-import or cold-boot time (fetches
 *    lazily ONLY when the user opens the drawer or toggles an overlay ON).
 *  - ZERO bare `<select>`, `type="checkbox"`, `type="search"`, emoji/pictographs,
 *    or inline `onclick=`.
 *  - Routes all 3D H3 anomaly pins, J2000 `GMST` Dorado/Mensa & Red Variable
 *    sky markers, and procedural emergency rotorcraft/UAV/rail markers strictly
 *    through `window.__olivRenderBridge`.
 */

import { createOlivNode } from './domKit.mjs';
import { showOlivHudToast } from './hibernateGuard.mjs';

const ANOMALY_SYMBOL = Symbol.for('oliv.anomalyHunterLayer.v3b2');
const STYLE_ID = 'oliv-anomaly-hunter-style';
const DRAWER_ID = 'oliv-anomaly-hunter-drawer';

const DEFAULT_MALLALA_LAT = -34.4385;
const DEFAULT_MALLALA_LON = 138.5117;

const DOMAIN_FILTERS = Object.freeze([
  Object.freeze({ id: 'ALL', label: 'All 4 Domains (13)' }), // i18n-ignore: O.L.I.V. domain filter
  Object.freeze({ id: '1', label: 'D1: Rad/Bolide/Atm' }), // i18n-ignore: O.L.I.V. domain filter
  Object.freeze({ id: '2', label: 'D2: Ground/LOD' }), // i18n-ignore: O.L.I.V. domain filter
  Object.freeze({ id: '3', label: 'D3: RF/AIS/Seismic' }), // i18n-ignore: O.L.I.V. domain filter
  Object.freeze({ id: '4', label: 'D4: Lunar/Degassing' }), // i18n-ignore: O.L.I.V. domain filter
]);

const ANOMALY_CSS = `
#${DRAWER_ID}[hidden] {
  display: none !important;
  visibility: hidden !important;
  pointer-events: none !important;
}
#${DRAWER_ID} {
  position: fixed;
  right: 12px;
  bottom: max(14px, env(safe-area-inset-bottom, 0px) + 10px);
  z-index: 1390;
  width: min(460px, calc(100vw - 20px));
  max-height: min(76dvh, 660px);
  display: flex;
  flex-direction: column;
  border-radius: 14px;
  background: rgba(7, 12, 21, 0.96);
  border: 1px solid rgba(0, 229, 255, 0.45);
  box-shadow: 0 18px 50px rgba(0, 0, 0, 0.86), 0 0 0 1px rgba(212, 175, 55, 0.16) inset;
  color: #e2e8f0;
  font-family: var(--font-mono, ui-monospace, monospace);
  overflow: hidden;
  box-sizing: border-box;
}
#${DRAWER_ID} .oah-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 12px;
  background: #0b1017;
  border-bottom: 1px solid rgba(0, 229, 255, 0.25);
  flex: 0 0 auto;
}
#${DRAWER_ID} .oah-kicker {
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.1em;
  color: #00e5ff;
  text-transform: uppercase;
}
#${DRAWER_ID} .oah-title {
  margin: 2px 0 0;
  font-size: 12px;
  font-weight: 700;
  color: #f8fafc;
}
#${DRAWER_ID} .oah-body {
  padding: 10px 12px 12px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 9px;
  min-height: 0;
}
#${DRAWER_ID} .oah-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}
#${DRAWER_ID} .oah-btn {
  border-radius: 7px;
  border: 1px solid rgba(148, 163, 184, 0.34);
  background: rgba(15, 23, 42, 0.92);
  color: #e2e8f0;
  font: inherit;
  font-size: 10px;
  font-weight: 700;
  padding: 5px 8px;
  cursor: pointer;
  letter-spacing: 0.04em;
}
#${DRAWER_ID} .oah-btn[aria-pressed="true"],
#${DRAWER_ID} .oah-btn.oah-btn-active {
  border-color: rgba(0, 229, 255, 0.78);
  background: rgba(0, 229, 255, 0.18);
  color: #ecfeff;
}
#${DRAWER_ID} .oah-btn-gold {
  border-color: rgba(212, 175, 55, 0.72);
  background: rgba(212, 175, 55, 0.18);
  color: #fef3c7;
}
#${DRAWER_ID} .oah-card {
  border-radius: 9px;
  border: 1px solid rgba(148, 163, 184, 0.24);
  background: rgba(12, 19, 34, 0.9);
  padding: 8px 10px;
  font-size: 10.5px;
  line-height: 1.42;
}
#${DRAWER_ID} .oah-card-gold {
  border-color: rgba(212, 175, 55, 0.42);
  background: rgba(24, 20, 11, 0.85);
}
#${DRAWER_ID} .oah-card-cyan {
  border-color: rgba(0, 229, 255, 0.38);
  background: rgba(8, 22, 34, 0.88);
}
#${DRAWER_ID} .oah-label {
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: #94a3b8;
  text-transform: uppercase;
  margin-bottom: 4px;
}
#${DRAWER_ID} .oah-feed-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
#${DRAWER_ID} .oah-feed-item {
  border-radius: 8px;
  border: 1px solid rgba(148, 163, 184, 0.2);
  background: rgba(15, 23, 42, 0.82);
  padding: 7px 9px;
  font-size: 10px;
}
#${DRAWER_ID} .oah-feed-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 6px;
  font-weight: 700;
  color: #f8fafc;
}
#${DRAWER_ID} .oah-badge {
  display: inline-block;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 8.5px;
  font-weight: 700;
  letter-spacing: 0.05em;
  border: 1px solid rgba(148, 163, 184, 0.35);
  color: #cbd5e1;
  background: rgba(30, 41, 59, 0.85);
}
#${DRAWER_ID} .oah-badge-live {
  border-color: rgba(16, 185, 129, 0.72);
  color: #6ee7b7;
  background: rgba(6, 78, 59, 0.55);
}
#${DRAWER_ID} .oah-badge-warm {
  border-color: rgba(0, 229, 255, 0.72);
  color: #67e8f9;
  background: rgba(8, 51, 68, 0.55);
}
#${DRAWER_ID} .oah-badge-ref {
  border-color: rgba(212, 175, 55, 0.52);
  color: #fde68a;
  background: rgba(69, 26, 3, 0.45);
}
@media (max-width: 767px) {
  #${DRAWER_ID} {
    left: 8px;
    right: 8px;
    width: auto;
    bottom: 60px;
    max-height: calc(100dvh - 168px);
    overflow-y: auto;
    padding-bottom: 16px;
    overscroll-behavior: contain;
  }
}
`;

function provenanceBadgeClass(prov) {
  if (prov === 'LIVE_REMOTE_200') return 'oah-badge oah-badge-live';
  if (prov === 'LIVE_WARM_STORE' || prov === 'CACHED_TTL') {
    return 'oah-badge oah-badge-warm';
  }
  return 'oah-badge oah-badge-ref';
}

const DEFAULT_SIDEREAL_TARGETS = Object.freeze([
  Object.freeze({
    id: 'dorado_mensa_apex',
    shortLabel: 'Dorado/Mensa Apex',
    raDeg: 75.0,
    decDeg: -72.0,
  }),
  Object.freeze({
    id: 'r_doradus_red_var',
    shortLabel: 'R Doradus (Red Var)',
    raDeg: 69.1899,
    decDeg: -62.0772,
  }),
  Object.freeze({
    id: 'betelgeuse_alpha_ori',
    shortLabel: 'Betelgeuse (Alpha Ori)',
    raDeg: 88.7929,
    decDeg: 7.4071,
  }),
]);

/**
 * Pure J2000 Greenwich Mean Sidereal Time (degrees) matching server math for
 * live client-side sidereal rotation updates.
 */
export function computeClientJ2000GmstDeg(utcMs = Date.now()) {
  const jd = utcMs / 86_400_000 + 2_440_587.5;
  const d = jd - 2_451_545.0;
  const raw = 280.46061837 + 360.98564736629 * d;
  return ((raw % 360) + 360) % 360;
}

/**
 * Dynamic client-side J2000 GMST -> LST -> ECEF lon -> observer Az/El solver
 * so GMST advances continuously with Earth's sidereal rotation instead of
 * freezing inside the 10-minute server cache.
 */
export function computeClientSiderealSkyProjection({
  utcMs = Date.now(),
  observerLat = DEFAULT_MALLALA_LAT,
  observerLon = DEFAULT_MALLALA_LON,
  targets = null,
} = {}) {
  const wrap360 = (deg) => ((deg % 360) + 360) % 360;
  const wrap180 = (deg) => {
    const w = wrap360(deg);
    return w > 180 ? w - 360 : w;
  };
  const toRad = Math.PI / 180;
  const toDeg = 180 / Math.PI;
  const gmstRaw = computeClientJ2000GmstDeg(utcMs);
  const gmstDeg = Math.round(gmstRaw * 1e4) / 1e4;
  const lstRaw = wrap360(gmstRaw + Number(observerLon || 0));
  const localSiderealTimeDeg = Math.round(lstRaw * 1e4) / 1e4;
  const latRad = Number(observerLat || 0) * toRad;
  const list =
    Array.isArray(targets) && targets.length > 0
      ? targets
      : DEFAULT_SIDEREAL_TARGETS;
  const projected = list.map((t) => {
    const raDeg = Number(t.raDeg ?? 0);
    const decDeg = Number(t.decDeg ?? 0);
    const ecefLonDeg = Math.round(wrap180(raDeg - gmstRaw) * 1e4) / 1e4;
    const ecefLatDeg = Math.round(decDeg * 1e4) / 1e4;
    const haRad = wrap180(lstRaw - raDeg) * toRad;
    const decRad = decDeg * toRad;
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
    return {
      ...t,
      raDeg,
      decDeg,
      ecefLat: ecefLatDeg,
      ecefLon: ecefLonDeg,
      ecefLatDeg,
      ecefLonDeg,
      azimuthDeg,
      elevationDeg,
      visibleAboveHorizon: elevationDeg > 0,
    };
  });
  return {
    utcIso: new Date(utcMs).toISOString(),
    gmstDeg,
    localSiderealTimeDeg,
    observer: { lat: Number(observerLat), lon: Number(observerLon) },
    targets: projected,
  };
}

/**
 * Install the boot-hidden 13-Feed 4-Domain H3 Anomaly Hunter, GMST Sidereal
 * Sky Overlay, Regional Hazards & H3 Convergence -> Scriptorium bridge.
 */
export function installAnomalyLayer(targetWindow = globalThis) {
  const doc = targetWindow?.document;
  if (!targetWindow || !doc) return null;
  if (targetWindow[ANOMALY_SYMBOL]) return targetWindow[ANOMALY_SYMBOL];

  let disposed = false;
  let isOpen = false;
  let activeDomain = 'ALL';
  let globeOverlayEnabled = false;
  let siderealSkyEnabled = false;
  let emergencyMarkersEnabled = false;
  let lastScan = null;
  let lastHazards = null;
  let lastConvergence = null;
  let lastLockedRecord = null;
  let loading = false;
  let liveSiderealSky = null;
  let gmstRefreshTimer = null;

  const ensureStyles = () => {
    if (!doc.head || doc.getElementById(STYLE_ID)) return;
    const style = createOlivNode(doc, 'style', {
      id: STYLE_ID,
      textContent: ANOMALY_CSS,
    });
    doc.head.appendChild(style);
  };

  const getObserverCoords = () => {
    const pinned = targetWindow.olivChronosStudio?.getLastPinnedCoordinates?.();
    if (pinned && Number.isFinite(pinned.lat) && Number.isFinite(pinned.lon)) {
      return {
        lat: Number(pinned.lat),
        lon: Number(pinned.lon),
        label: String(pinned.label || '').trim(),
      };
    }
    const cam = targetWindow.__olivRenderBridge?.getCameraCoordinates?.();
    if (cam && Number.isFinite(cam.lat) && Number.isFinite(cam.lon)) {
      return { lat: Number(cam.lat), lon: Number(cam.lon), label: '' };
    }
    return {
      lat: DEFAULT_MALLALA_LAT,
      lon: DEFAULT_MALLALA_LON,
      label: 'Mallala HQ (SA)', // i18n-ignore: O.L.I.V. default observer anchor
    };
  };

  const recomputeLiveSiderealSky = (utcMs = Date.now()) => {
    const obs = getObserverCoords();
    liveSiderealSky = computeClientSiderealSkyProjection({
      utcMs,
      observerLat: obs.lat,
      observerLon: obs.lon,
      targets: lastScan?.siderealSky?.targets || null,
    });
    return liveSiderealSky;
  };

  const stopGmstClock = () => {
    if (gmstRefreshTimer !== null) {
      clearInterval(gmstRefreshTimer);
      gmstRefreshTimer = null;
    }
  };

  const startGmstClock = () => {
    stopGmstClock();
    recomputeLiveSiderealSky(Date.now());
    gmstRefreshTimer = setInterval(() => {
      if (!isOpen || disposed) {
        stopGmstClock();
        return;
      }
      recomputeLiveSiderealSky(Date.now());
      if (siderealSkyEnabled) sync3DOverlays();
      renderDrawer();
    }, 15_000);
    gmstRefreshTimer?.unref?.();
  };

  const sync3DOverlays = () => {
    const bridge = targetWindow.__olivRenderBridge;
    if (!bridge?.isReady?.()) return;

    if (globeOverlayEnabled && lastScan?.feeds) {
      const markers = [];
      for (const feed of lastScan.feeds) {
        if (activeDomain !== 'ALL' && String(feed.domain) !== activeDomain) {
          continue;
        }
        const events = Array.isArray(feed.events) ? feed.events : [];
        for (const ev of events.slice(0, 6)) {
          if (!Number.isFinite(ev?.lat) || !Number.isFinite(ev?.lon)) continue;
          markers.push({
            id: `${feed.id}-${ev.id || markers.length}`,
            feedId: feed.id,
            domain: feed.domain,
            lat: ev.lat,
            lon: ev.lon,
            label: ev.label || feed.name,
            provenance: feed.provenance,
            masked: Boolean(ev.masked),
            anomalyActive: Boolean(feed.anomalyActive),
            color: ev.masked
              ? '#64748B'
              : feed.domain === 1
                ? '#F97316'
                : feed.domain === 2
                  ? '#D4AF37'
                  : feed.domain === 3
                    ? '#00E5FF'
                    : '#EC4899',
          });
        }
      }
      bridge.syncAnomalyOverlays?.({ markers });
    } else {
      bridge.clearAnomalyOverlays?.();
    }

    const activeSky = liveSiderealSky || lastScan?.siderealSky || null;
    if (siderealSkyEnabled && activeSky?.targets) {
      bridge.syncSiderealSkyMarkers?.({
        targets: activeSky.targets,
        gmstDeg: activeSky.gmstDeg,
      });
    } else {
      bridge.syncSiderealSkyMarkers?.({ targets: [] });
    }

    if (emergencyMarkersEnabled && lastHazards?.proceduralMarkers) {
      bridge.syncEmergencyProceduralMarkers?.({
        markers: lastHazards.proceduralMarkers,
      });
    } else {
      bridge.syncEmergencyProceduralMarkers?.({ markers: [] });
    }
  };

  const scan = async ({ forceRefresh = false } = {}) => {
    if (typeof targetWindow.fetch !== 'function') return null;
    loading = true;
    recomputeLiveSiderealSky(Date.now());
    renderDrawer();
    const obs = getObserverCoords();
    try {
      const scanUrl = `/api/oliv/anomalies/scan?lat=${encodeURIComponent(obs.lat.toFixed(4))}&lon=${encodeURIComponent(obs.lon.toFixed(4))}${forceRefresh ? '&refresh=1' : ''}`;
      const [scanRes, hazRes] = await Promise.allSettled([
        targetWindow.fetch(scanUrl, {
          credentials: 'same-origin',
          headers: { Accept: 'application/json' },
        }),
        targetWindow.fetch(
          `/api/oliv/osint/regional-hazards${forceRefresh ? '?refresh=1' : ''}`,
          {
            credentials: 'same-origin',
            headers: { Accept: 'application/json' },
          },
        ),
      ]);
      if (scanRes.status === 'fulfilled' && scanRes.value?.ok) {
        lastScan = await scanRes.value.json();
      }
      if (hazRes.status === 'fulfilled' && hazRes.value?.ok) {
        lastHazards = await hazRes.value.json();
      }
    } catch {
      /* retain previous snapshot on network fault */
    } finally {
      loading = false;
    }
    recomputeLiveSiderealSky(Date.now());
    sync3DOverlays();
    renderDrawer();
    return lastScan;
  };

  const evaluateConvergence = async (overrides = {}) => {
    if (typeof targetWindow.fetch !== 'function') return null;
    const obs = getObserverCoords();
    const payload = {
      lat: Number.isFinite(Number(overrides.lat))
        ? Number(overrides.lat)
        : obs.lat,
      lon: Number.isFinite(Number(overrides.lon))
        ? Number(overrides.lon)
        : obs.lon,
      label: overrides.label || obs.label || 'Mallala HQ (SA)', // i18n-ignore: O.L.I.V. default convergence anchor
      windowDays: Number(overrides.windowDays) || 7,
      lambda0PerDay: Number(overrides.lambda0PerDay) || 0.025,
      qnhDeltaHpa: Number(overrides.qnhDeltaHpa) || 0,
      forwardYear: Number(overrides.forwardYear) || 2040,
    };
    try {
      const resp = await targetWindow.fetch(
        '/api/oliv/chronos/h3-convergence',
        {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify(payload),
        },
      );
      if (resp.ok) {
        lastConvergence = await resp.json();
      }
    } catch {
      /* retain previous convergence */
    }
    renderDrawer();
    return lastConvergence;
  };

  const lockConvergenceToScriptorium = async ({ openTab4 = true } = {}) => {
    if (!lastConvergence?.ok) {
      await evaluateConvergence();
    }
    const proposal = lastConvergence?.scriptoriumProposal;
    const studio = targetWindow.olivChronosStudio;
    if (!proposal || typeof studio?.registerForecast !== 'function') {
      // i18n-ignore: O.L.I.V. Scriptorium bridge warning toast
      showOlivHudToast(doc, 'CONVERGENCE OR STUDIO UNAVAILABLE', {
        durationMs: 2600,
        tone: 'gold',
      });
      return null;
    }
    const windowDays =
      Number(proposal.windowDays ?? lastConvergence?.poissonNull?.windowDays) ||
      7;
    const record = await studio.registerForecast({
      engineId: proposal.engineId || 'EXPERIMENTAL_OPT_IN',
      domainKind: proposal.domainKind || 'H3_CONVERGENCE',
      windowDays,
      targetLabel: proposal.targetLabel,
      targetWindowStart: proposal.targetWindowStart,
      targetWindowEnd: proposal.targetWindowEnd,
      pMkt: proposal.pMkt,
      deltaEta: proposal.deltaEta,
      killCriterion: proposal.killCriterion,
      telemetrySnapshot: {
        schemaVersion: lastConvergence.schemaVersion,
        domainKind: 'H3_CONVERGENCE',
        windowDays,
        targetWindowEnd: proposal.targetWindowEnd,
        h3Res4: lastConvergence.target?.h3Res4,
        h3Res7: lastConvergence.target?.h3Res7,
        poissonP0: lastConvergence.poissonNull?.p0,
        pModel: lastConvergence.poissonNull?.pModel,
        expectedLrUnderH0: lastConvergence.poissonNull?.expectedLrUnderH0,
        activeDomains: lastConvergence.components?.activeDomains || [],
      },
    });
    lastLockedRecord = record;
    renderDrawer();
    // i18n-ignore: O.L.I.V. Scriptorium SHA-256 lock confirmation
    showOlivHudToast(
      doc,
      `LOCKED TO SCRIPTORIUM SHA-256: ${String(record.sha256 || '').slice(0, 12)}`,
      { durationMs: 3200, tone: 'gold' },
    );
    if (openTab4) {
      close();
      await studio.open?.('scriptorium');
    }
    return record;
  };

  const ensureDrawerDom = () => {
    if (!doc.body) return null;
    ensureStyles();
    let root = doc.getElementById(DRAWER_ID);
    if (root) return root;

    root = createOlivNode(doc, 'section', {
      id: DRAWER_ID,
      hidden: true,
    });
    root.setAttribute('role', 'dialog');
    // i18n-ignore: O.L.I.V. Anomaly Hunter drawer aria-label
    root.setAttribute('aria-label', '13-Feed Multi-Domain H3 Anomaly Hunter');
    doc.body.appendChild(root);
    return root;
  };

  const renderDrawer = () => {
    const root = doc.getElementById(DRAWER_ID);
    if (!root || root.hidden) return;
    root.replaceChildren();

    // Header
    const head = createOlivNode(doc, 'div', { className: 'oah-head' });
    const titleWrap = createOlivNode(doc, 'div');
    titleWrap.appendChild(
      createOlivNode(doc, 'div', {
        className: 'oah-kicker',
        // i18n-ignore: O.L.I.V. Anomaly Hunter kicker
        textContent: 'PHASE 3B.3 · 4 DOMAINS · 13 PROVENANCE-TAGGED FEEDS',
      }),
    );
    titleWrap.appendChild(
      createOlivNode(doc, 'h3', {
        className: 'oah-title',
        // i18n-ignore: O.L.I.V. Anomaly Hunter heading
        textContent: 'H3 Anomaly Hunter & GMST Sidereal Sky',
      }),
    );
    const headActions = createOlivNode(doc, 'div', { className: 'oah-row' });
    const guideBtn = createOlivNode(doc, 'button', {
      id: 'oliv-anomaly-guide-btn',
      type: 'button',
      className: 'oah-btn',
      // i18n-ignore: O.L.I.V. quick guide button
      textContent: '? Guide',
    });
    guideBtn.addEventListener('click', () => {
      void targetWindow.olivQuickGuide?.open?.('anomaly');
    });
    const closeBtn = createOlivNode(doc, 'button', {
      id: 'oliv-anomaly-close',
      type: 'button',
      className: 'oah-btn',
      // i18n-ignore: O.L.I.V. close button
      textContent: 'Close',
    });
    closeBtn.addEventListener('click', () => close());
    headActions.append(guideBtn, closeBtn);
    head.appendChild(titleWrap);
    head.appendChild(headActions);
    root.appendChild(head);

    const body = createOlivNode(doc, 'div', { className: 'oah-body' });

    // Action toggles row
    const ctrlRow = createOlivNode(doc, 'div', { className: 'oah-row' });
    const refreshBtn = createOlivNode(doc, 'button', {
      id: 'oliv-anomaly-refresh',
      type: 'button',
      className: 'oah-btn',
      // i18n-ignore: O.L.I.V. scan refresh button
      textContent: loading ? 'Scanning 13 Feeds...' : 'Rescan 13 Feeds',
    });
    refreshBtn.addEventListener('click', () => {
      void scan({ forceRefresh: true });
    });

    const overlayBtn = createOlivNode(doc, 'button', {
      id: 'oliv-anomaly-toggle-3d',
      type: 'button',
      className: 'oah-btn',
      // i18n-ignore: O.L.I.V. 3D anomaly overlay toggle
      textContent: globeOverlayEnabled ? '3D Pins: ON' : '3D Pins: OFF',
    });
    overlayBtn.setAttribute('aria-pressed', String(globeOverlayEnabled));
    overlayBtn.addEventListener('click', () => {
      globeOverlayEnabled = !globeOverlayEnabled;
      sync3DOverlays();
      renderDrawer();
    });

    const skyBtn = createOlivNode(doc, 'button', {
      id: 'oliv-anomaly-toggle-sidereal',
      type: 'button',
      className: 'oah-btn',
      // i18n-ignore: O.L.I.V. GMST Sidereal sky toggle
      textContent: siderealSkyEnabled ? 'GMST Sky: ON' : 'GMST Sky: OFF',
    });
    skyBtn.setAttribute('aria-pressed', String(siderealSkyEnabled));
    skyBtn.addEventListener('click', () => {
      siderealSkyEnabled = !siderealSkyEnabled;
      recomputeLiveSiderealSky(Date.now());
      sync3DOverlays();
      renderDrawer();
    });

    const emgBtn = createOlivNode(doc, 'button', {
      id: 'oliv-anomaly-toggle-emergency',
      type: 'button',
      className: 'oah-btn',
      // i18n-ignore: O.L.I.V. Emergency rotorcraft/rail 3D markers toggle
      textContent: emergencyMarkersEnabled
        ? 'SA Air/Rail: ON'
        : 'SA Air/Rail: OFF',
    });
    emgBtn.setAttribute('aria-pressed', String(emergencyMarkersEnabled));
    emgBtn.addEventListener('click', () => {
      emergencyMarkersEnabled = !emergencyMarkersEnabled;
      sync3DOverlays();
      renderDrawer();
    });

    const ontoBtn = createOlivNode(doc, 'button', {
      id: 'oliv-anomaly-open-ontology',
      type: 'button',
      className: 'oah-btn oah-btn-gold',
      // i18n-ignore: O.L.I.V. open ontology bridge button
      textContent: 'Open Ontology',
    });
    ontoBtn.addEventListener('click', () => {
      const obs = getObserverCoords();
      close();
      void targetWindow.olivOntologyGraph?.open?.({
        lat: obs.lat,
        lon: obs.lon,
        // i18n-ignore: O.L.I.V. default anchor label
        label: obs.label || 'Mallala HQ (SA)',
      });
    });

    ctrlRow.append(refreshBtn, overlayBtn, skyBtn, emgBtn, ontoBtn);
    body.appendChild(ctrlRow);

    // Domain Filter Chips
    const domainRow = createOlivNode(doc, 'div', { className: 'oah-row' });
    for (const dom of DOMAIN_FILTERS) {
      const chip = createOlivNode(doc, 'button', {
        type: 'button',
        className: 'oah-btn',
        textContent: dom.label,
      });
      chip.setAttribute('data-domain', dom.id);
      chip.setAttribute('aria-pressed', String(activeDomain === dom.id));
      chip.addEventListener('click', () => {
        activeDomain = dom.id;
        sync3DOverlays();
        renderDrawer();
      });
      domainRow.appendChild(chip);
    }
    body.appendChild(domainRow);

    // Live Client J2000 GMST Card
    const sky = liveSiderealSky || recomputeLiveSiderealSky(Date.now());
    const skyCard = createOlivNode(doc, 'div', {
      id: 'oliv-anomaly-gmst-card',
      className: 'oah-card oah-card-gold',
    });
    skyCard.appendChild(
      createOlivNode(doc, 'div', {
        id: 'oliv-anomaly-gmst-readout',
        className: 'oah-label',
        // i18n-ignore: O.L.I.V. J2000 GMST sidereal sky header
        textContent: `J2000 GMST SIDEREAL-TO-ECEF SKY (GMST ${sky.gmstDeg}° · LST ${sky.localSiderealTimeDeg}° · LIVE 15s)`,
      }),
    );
    if (Array.isArray(sky?.targets) && sky.targets.length > 0) {
      for (const tgt of sky.targets) {
        skyCard.appendChild(
          createOlivNode(doc, 'div', {
            // i18n-ignore: O.L.I.V. sidereal target telemetry row
            textContent: `${tgt.shortLabel}: RA ${tgt.raDeg}° Dec ${tgt.decDeg}° -> ECEF lon ${tgt.ecefLonDeg}° · Az ${tgt.azimuthDeg}° El ${tgt.elevationDeg}° (${tgt.visibleAboveHorizon ? 'UP' : 'BELOW'})`,
          }),
        );
      }
    }
    body.appendChild(skyCard);

    // Anti-Ghost & Great-Circle Hygiene Card
    if (lastScan) {
      const hygiene = lastScan.antiGhostHygiene || {};
      const gc = lastScan.greatCircleAlignment || {};
      const aix = lastScan.aixDeconstruction || {};
      const hygCard = createOlivNode(doc, 'div', { className: 'oah-card' });
      hygCard.appendChild(
        createOlivNode(doc, 'div', {
          className: 'oah-label',
          // i18n-ignore: O.L.I.V. anti-ghost hygiene header
          textContent:
            'ANTI-GHOST HYGIENE · GREAT-CIRCLE NULL · AIX DECONSTRUCTOR',
        }),
      );
      hygCard.appendChild(
        createOlivNode(doc, 'div', {
          // i18n-ignore: O.L.I.V. anti-ghost summary telemetry
          textContent: `AIS_SPOOF_SUSPECTED: ${hygiene.aisSpoofSuspectedCount ?? 0} · FIRMS Smelters Masked: ${hygiene.industrialSmelterMaskedCount ?? 0} · NMDB QNH: ${hygiene.nmdbBarometricGate?.qnhHpa ?? 1013.25} hPa`,
        }),
      );
      hygCard.appendChild(
        createOlivNode(doc, 'div', {
          // i18n-ignore: O.L.I.V. great-circle and AIX summary telemetry
          textContent: `Great-Circle RMS: ${gc.rmsAngularDeviationDeg ?? '--'}° (N=${gc.monteCarloTrials ?? 500}, p=${gc.empiricalPValue ?? '--'}) · AIX: ${aix.classification || 'PHYSICAL_CORROBORATED_EVENT'} [${aix.epistemicBadge || 'VERIFIED_TELEMETRY'}]`,
        }),
      );
      body.appendChild(hygCard);
    }

    // Multi-Domain H3 Convergence -> WebCrypto SHA-256 Scriptorium Card
    const convCard = createOlivNode(doc, 'div', {
      id: 'oliv-anomaly-convergence-card',
      className: 'oah-card oah-card-cyan',
    });
    convCard.appendChild(
      createOlivNode(doc, 'div', {
        className: 'oah-label',
        // i18n-ignore: O.L.I.V. H3 convergence card header
        textContent:
          'H3 MULTI-DOMAIN CONVERGENCE -> SCRIPTORIUM (POISSON-NULL VILLE M_t)',
      }),
    );
    if (lastConvergence?.ok) {
      const pn = lastConvergence.poissonNull || {};
      convCard.appendChild(
        createOlivNode(doc, 'div', {
          // i18n-ignore: O.L.I.V. convergence probabilities
          textContent: `Target: ${lastConvergence.target?.label} · p0=${pn.p0} -> p_model=${pn.pModel} (dEta=${pn.deltaEtaConv}, E_H0[LR]=${pn.expectedLrUnderH0})`,
        }),
      );
      convCard.appendChild(
        createOlivNode(doc, 'div', {
          // i18n-ignore: O.L.I.V. convergence Baktun and co-factors
          textContent: `Sealed ENG_01..08 Untouched · Baktun End: ${lastConvergence.simulacrumContext?.baktunOct2046Julian} (365.25d) / ${lastConvergence.simulacrumContext?.baktunOct2046Tropical} (Trop)`,
        }),
      );
    } else {
      convCard.appendChild(
        createOlivNode(doc, 'div', {
          // i18n-ignore: O.L.I.V. convergence prompt
          textContent:
            'Run H3 Convergence to fuse kRing(1..2) co-factors + Ophis v12 + Baktun phase with E_H0[LR] = 1.0 calibration.',
        }),
      );
    }
    if (lastLockedRecord?.sha256) {
      convCard.appendChild(
        createOlivNode(doc, 'div', {
          id: 'oliv-anomaly-locked-sha',
          // i18n-ignore: O.L.I.V. locked SHA-256 readout
          textContent: `Locked SHA-256: ${lastLockedRecord.sha256}`,
        }),
      );
    }
    const convBtnRow = createOlivNode(doc, 'div', { className: 'oah-row' });
    convBtnRow.style.marginTop = '6px';
    const evalConvBtn = createOlivNode(doc, 'button', {
      id: 'oliv-anomaly-eval-convergence',
      type: 'button',
      className: 'oah-btn',
      // i18n-ignore: O.L.I.V. evaluate convergence button
      textContent: 'Evaluate H3 Convergence',
    });
    evalConvBtn.addEventListener('click', () => {
      void evaluateConvergence();
    });
    const lockBtn = createOlivNode(doc, 'button', {
      id: 'oliv-anomaly-lock-convergence',
      type: 'button',
      className: 'oah-btn oah-btn-gold',
      // i18n-ignore: O.L.I.V. lock forecast to Scriptorium button
      textContent: 'Lock Convergence Forecast to Scriptorium (SHA-256)',
    });
    lockBtn.addEventListener('click', () => {
      void lockConvergenceToScriptorium({ openTab4: true });
    });
    convBtnRow.append(evalConvBtn, lockBtn);
    convCard.appendChild(convBtnRow);
    body.appendChild(convCard);

    // 13 Feeds List
    const feedList = createOlivNode(doc, 'div', {
      id: 'oliv-anomaly-feed-list',
      className: 'oah-feed-list',
    });
    const feeds = Array.isArray(lastScan?.feeds) ? lastScan.feeds : [];
    const filtered =
      activeDomain === 'ALL'
        ? feeds
        : feeds.filter((f) => String(f.domain) === activeDomain);
    if (filtered.length === 0) {
      feedList.appendChild(
        createOlivNode(doc, 'div', {
          className: 'oah-card',
          // i18n-ignore: O.L.I.V. empty feed list placeholder
          textContent: loading
            ? 'Loading 13 multi-domain feeds...'
            : 'No feed data loaded yet. Tap Rescan 13 Feeds.',
        }),
      );
    } else {
      for (const feed of filtered) {
        const item = createOlivNode(doc, 'div', { className: 'oah-feed-item' });
        item.setAttribute('data-feed-id', feed.id);
        item.setAttribute('data-provenance', feed.provenance);
        const top = createOlivNode(doc, 'div', { className: 'oah-feed-top' });
        top.appendChild(
          createOlivNode(doc, 'span', {
            // i18n-ignore: O.L.I.V. anomaly feed title
            textContent: `#${feed.feedNumber} [D${feed.domain}] ${feed.name}`,
          }),
        );
        top.appendChild(
          createOlivNode(doc, 'span', {
            className: provenanceBadgeClass(feed.provenance),
            textContent: feed.provenance,
          }),
        );
        item.appendChild(top);
        item.appendChild(
          createOlivNode(doc, 'div', {
            // i18n-ignore: O.L.I.V. anomaly feed filter detail
            textContent: `Gate: ${feed.filterGate || 'Active'} · Events: ${Array.isArray(feed.events) ? feed.events.length : 0} · ${feed.epistemicBadge || 'VERIFIED_TELEMETRY'}`,
          }),
        );
        feedList.appendChild(item);
      }
    }
    body.appendChild(feedList);
    root.appendChild(body);
  };

  const open = async () => {
    targetWindow.__olivCloseCompetingDrawers?.(DRAWER_ID);
    const root = ensureDrawerDom();
    if (!root) return;
    isOpen = true;
    root.hidden = false;
    startGmstClock();
    renderDrawer();
    if (!lastScan) {
      await scan();
    }
    if (!lastConvergence) {
      await evaluateConvergence();
    }
  };

  const close = () => {
    isOpen = false;
    stopGmstClock();
    const root = doc.getElementById(DRAWER_ID);
    if (root) root.hidden = true;
  };

  const toggle = async () => {
    if (isOpen) close();
    else await open();
  };

  const onKeyDown = (ev) => {
    if (isOpen && ev.key === 'Escape') close();
  };
  targetWindow.addEventListener?.('keydown', onKeyDown);

  const controller = {
    open,
    close,
    toggle,
    isOpen: () => isOpen,
    scan,
    evaluateConvergence,
    lockConvergenceToScriptorium,
    recomputeLiveSiderealSky,
    setGlobeOverlayEnabled(next) {
      globeOverlayEnabled = Boolean(next);
      sync3DOverlays();
      renderDrawer();
      return globeOverlayEnabled;
    },
    setSiderealSkyEnabled(next) {
      siderealSkyEnabled = Boolean(next);
      recomputeLiveSiderealSky(Date.now());
      sync3DOverlays();
      renderDrawer();
      return siderealSkyEnabled;
    },
    setEmergencyMarkersEnabled(next) {
      emergencyMarkersEnabled = Boolean(next);
      sync3DOverlays();
      renderDrawer();
      return emergencyMarkersEnabled;
    },
    getState() {
      return {
        isOpen,
        activeDomain,
        globeOverlayEnabled,
        siderealSkyEnabled,
        emergencyMarkersEnabled,
        gmstClockActive: gmstRefreshTimer !== null,
        liveSiderealSky,
        feedCount: lastScan?.feedCount ?? 0,
        lastScan,
        lastHazards,
        lastConvergence,
        lastLockedRecord,
      };
    },
    disconnect() {
      if (disposed) return;
      disposed = true;
      close();
      globeOverlayEnabled = false;
      siderealSkyEnabled = false;
      emergencyMarkersEnabled = false;
      sync3DOverlays();
      targetWindow.removeEventListener?.('keydown', onKeyDown);
      doc.getElementById(DRAWER_ID)?.remove?.();
      doc.getElementById(STYLE_ID)?.remove?.();
      delete targetWindow[ANOMALY_SYMBOL];
      if (targetWindow.olivAnomalyHunter === controller) {
        delete targetWindow.olivAnomalyHunter;
      }
    },
  };

  targetWindow[ANOMALY_SYMBOL] = controller;
  targetWindow.olivAnomalyHunter = controller;
  return controller;
}
