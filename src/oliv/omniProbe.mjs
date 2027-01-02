/**
 * Stage 3.1 Gate 2D — Boundary-Safe Universal Omni-Probe Client Drawer
 * (`src/oliv/omniProbe.mjs`).
 *
 * Strictly isolated pure browser ES module (`0x0` closed-boot DOM footprint,
 * zero `cesium` / `node:*` / `server/*` imports, zero emoji/pictographs,
 * zero bare `<select>` or inline `onclick=`).
 *
 * Triggerable from:
 *  - Any Field Pin (`Inspect Omni-Probe`)
 *  - 600 ms Long-Press floating pill (`Omni-Probe`)
 *  - `Tools -> Omni-Probe` (probes current camera center / selected pin)
 *  - `window.olivOmniProbe.inspect(lat, lon, { label, elevM })`
 */

import { createOlivNode } from './domKit.mjs';
import { resolveH3Pair } from './h3ClientGrid.mjs';

const OMNI_PROBE_SYMBOL = Symbol.for('oliv.omniProbe.v31');
const STYLE_ID = 'oliv-omni-probe-style';
const DRAWER_ID = 'oliv-omni-probe-drawer';

const OMNI_PROBE_CSS = `
#${DRAWER_ID}[hidden] {
  display: none !important;
  visibility: hidden !important;
  pointer-events: none !important;
}
#${DRAWER_ID} {
  position: fixed;
  right: 16px;
  bottom: max(18px, env(safe-area-inset-bottom, 0px) + 12px);
  z-index: 1360;
  width: min(390px, calc(100vw - 24px));
  max-height: min(76dvh, 620px);
  display: flex;
  flex-direction: column;
  border-radius: 14px;
  background: rgba(7, 12, 21, 0.96);
  border: 1px solid rgba(0, 229, 255, 0.42);
  box-shadow: 0 20px 54px rgba(0, 0, 0, 0.8), 0 0 0 1px rgba(212, 175, 55, 0.16) inset;
  color: #e2e8f0;
  font-family: var(--font-mono, ui-monospace, monospace);
  overflow: hidden;
  box-sizing: border-box;
}
#${DRAWER_ID} .oop-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 14px;
  background: #0b1017;
  border-bottom: 1px solid rgba(0, 229, 255, 0.24);
  flex: 0 0 auto;
}
#${DRAWER_ID} .oop-title-wrap {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
#${DRAWER_ID} .oop-kicker {
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.1em;
  color: #d4af37;
  text-transform: uppercase;
}
#${DRAWER_ID} .oop-title {
  margin: 0;
  font-size: 12px;
  font-weight: 700;
  color: #f8fafc;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
#${DRAWER_ID} .oop-close {
  appearance: none;
  border: 1px solid rgba(148, 163, 184, 0.34);
  background: rgba(15, 23, 42, 0.8);
  color: #cbd5e1;
  border-radius: 7px;
  padding: 4px 8px;
  font: 700 10px/1.2 var(--font-mono, ui-monospace, monospace);
  cursor: pointer;
}
#${DRAWER_ID} .oop-body {
  padding: 12px 14px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
#${DRAWER_ID} .oop-slice {
  padding: 8px 10px;
  border-radius: 9px;
  background: rgba(15, 23, 42, 0.78);
  border: 1px solid rgba(148, 163, 184, 0.18);
  display: flex;
  flex-direction: column;
  gap: 3px;
}
#${DRAWER_ID} .oop-slice-label {
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: #67e8f9;
  text-transform: uppercase;
}
#${DRAWER_ID} .oop-slice-val {
  font-size: 11px;
  color: #f8fafc;
  line-height: 1.35;
}
#${DRAWER_ID} .oop-slice-sub {
  font-size: 10px;
  color: #94a3b8;
  line-height: 1.3;
}
#${DRAWER_ID} .oop-foot {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  padding: 10px 14px;
  background: #0b1017;
  border-top: 1px solid rgba(148, 163, 184, 0.18);
  flex: 0 0 auto;
}
#${DRAWER_ID} .oop-btn {
  appearance: none;
  border: 1px solid rgba(0, 229, 255, 0.42);
  background: rgba(0, 229, 255, 0.14);
  color: #e0faff;
  border-radius: 8px;
  padding: 6px 10px;
  font: 700 10px/1.2 var(--font-mono, ui-monospace, monospace);
  letter-spacing: 0.05em;
  cursor: pointer;
}
#${DRAWER_ID} .oop-btn--gold {
  border-color: rgba(212, 175, 55, 0.5);
  background: rgba(212, 175, 55, 0.16);
  color: #fde68a;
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

function appendSliceCard(
  doc,
  container,
  label,
  primaryText,
  secondaryText = '',
) {
  const card = createOlivNode(doc, 'div', { className: 'oop-slice' });
  card.appendChild(
    createOlivNode(doc, 'span', {
      className: 'oop-slice-label',
      textContent: label,
    }),
  );
  card.appendChild(
    createOlivNode(doc, 'div', {
      className: 'oop-slice-val',
      textContent: primaryText,
    }),
  );
  if (secondaryText) {
    card.appendChild(
      createOlivNode(doc, 'div', {
        className: 'oop-slice-sub',
        textContent: secondaryText,
      }),
    );
  }
  container.appendChild(card);
}

/**
 * Install the Stage 3.1 Universal Omni-Probe Drawer.
 */
export function installOmniProbe(targetWindow = globalThis, options = {}) {
  if (!targetWindow) return null;
  if (targetWindow[OMNI_PROBE_SYMBOL] && !options.forceReinstall) {
    return targetWindow[OMNI_PROBE_SYMBOL];
  }

  const doc = targetWindow.document;
  if (!doc || !doc.body) return null;
  const fetchImpl =
    options.fetchImpl || ((...args) => targetWindow.fetch?.(...args));

  if (!doc.getElementById(STYLE_ID)) {
    const style = doc.createElement('style');
    style.id = STYLE_ID;
    style.textContent = OMNI_PROBE_CSS;
    doc.head?.appendChild(style);
  }

  let drawer = doc.getElementById(DRAWER_ID);
  if (!drawer) {
    drawer = createOlivNode(doc, 'aside', {
      id: DRAWER_ID,
      role: 'dialog',
      'aria-label': 'Universal Omni-Probe', // i18n-ignore: O.L.I.V. omni-probe
    });
    drawer.hidden = true;

    const head = createOlivNode(doc, 'div', { className: 'oop-head' });
    const titleWrap = createOlivNode(doc, 'div', {
      className: 'oop-title-wrap',
    });
    titleWrap.append(
      createOlivNode(doc, 'span', {
        className: 'oop-kicker',
        textContent: 'OMNI-PROBE · VERTICAL COLUMN SLICE', // i18n-ignore: O.L.I.V. omni-probe
      }),
      createOlivNode(doc, 'h4', {
        className: 'oop-title',
        'data-role': 'probe-title',
        textContent: 'IDLE', // i18n-ignore: O.L.I.V. omni-probe
      }),
    );
    const closeBtn = createOlivNode(doc, 'button', {
      type: 'button',
      className: 'oop-close',
      'data-action': 'close',
      'aria-label': 'Close Omni-Probe', // i18n-ignore: O.L.I.V. omni-probe
      textContent: 'CLOSE', // i18n-ignore: O.L.I.V. omni-probe
    });
    head.append(titleWrap, closeBtn);

    const body = createOlivNode(doc, 'div', {
      className: 'oop-body',
      'data-role': 'probe-body',
    });

    const foot = createOlivNode(doc, 'div', { className: 'oop-foot' });
    const pinBtn = createOlivNode(doc, 'button', {
      type: 'button',
      className: 'oop-btn',
      'data-action': 'drop-pin',
      textContent: 'Drop Field Pin', // i18n-ignore: O.L.I.V. omni-probe
    });
    const ontologyBtn = createOlivNode(doc, 'button', {
      id: 'oliv-omni-probe-open-ontology',
      type: 'button',
      className: 'oop-btn',
      'data-action': 'open-ontology',
      textContent: 'Open Ontology', // i18n-ignore: O.L.I.V. omni-probe ontology bridge
    });
    const chronosBtn = createOlivNode(doc, 'button', {
      type: 'button',
      className: 'oop-btn oop-btn--gold',
      'data-action': 'open-chronos',
      textContent: 'Send to Chronos Studio', // i18n-ignore: O.L.I.V. omni-probe
    });
    foot.append(pinBtn, ontologyBtn, chronosBtn);

    drawer.append(head, body, foot);
    doc.body.appendChild(drawer);
  }

  let currentProbe = null;
  let lastPayload = null;
  let activeReqSeq = 0;

  const close = () => {
    drawer.hidden = true;
  };

  const renderPayload = (payload, label) => {
    const titleEl = drawer.querySelector('[data-role="probe-title"]');
    const bodyEl = drawer.querySelector('[data-role="probe-body"]');
    if (!bodyEl) return;
    bodyEl.textContent = '';

    const lat = payload.coordinates?.lat;
    const lon = payload.coordinates?.lon;
    if (titleEl) {
      const coordFallback =
        Number.isFinite(lat) && Number.isFinite(lon)
          ? `${lat.toFixed(4)}, ${lon.toFixed(4)}`
          : 'Omni-Probe'; // i18n-ignore: O.L.I.V. Omni-Probe title fallback
      titleEl.textContent = label || coordFallback;
    }

    // 1. Elevation & Geodetic Anchor
    const elev = payload.elevation || {};
    appendSliceCard(
      doc,
      bodyEl,
      '1 · TERRAIN / SURFACE', // i18n-ignore: O.L.I.V. omni-probe
      `${Number.isFinite(elev.meters) ? `${elev.meters} m` : '--'} (${elev.surfaceKind || 'surface'})`,
      `Coords: ${Number.isFinite(lat) ? lat.toFixed(5) : '--'}, ${Number.isFinite(lon) ? lon.toFixed(5) : '--'} · Src: ${elev.source || 'estimate'}`,
    );

    // 2. H3 Equal-Area + ENG_07 CSEP-532 Crustal State
    const localH3 =
      Number.isFinite(lat) && Number.isFinite(lon)
        ? resolveH3Pair(lat, lon)
        : { res4: '--', res7: '--' };
    const h3 = payload.h3 || localH3;
    const csep = payload.tectonic?.nearestCell || null;
    appendSliceCard(
      doc,
      bodyEl,
      '2 · H3 HEX & ENG_07 CSEP-532', // i18n-ignore: O.L.I.V. omni-probe
      `H3 R4 ${h3.res4 || localH3.res4} · R7 ${h3.res7 || localH3.res7}`,
      csep
        ? `${csep.regionName} (#${csep.cellKey}, ${csep.tier}) · b(t)=${csep.bValue ?? '--'} · RI ${csep.riMultiplier}x · ${csep.distanceKm} km`
        : 'No active CSEP-532 cell in range', // i18n-ignore: O.L.I.V. omni-probe
    );

    // 3. Active 50 km Airspace & Maritime Contacts
    const tr = payload.trafficWithin50km || {};
    const nearestLine = [
      tr.nearestAircraft
        ? `Air: ${tr.nearestAircraft.label} (${tr.nearestAircraft.distanceKm} km)`
        : null,
      tr.nearestVessel
        ? `Sea: ${tr.nearestVessel.name} (${tr.nearestVessel.distanceKm} km)`
        : null,
    ]
      .filter(Boolean)
      .join(' · ');
    appendSliceCard(
      doc,
      bodyEl,
      '3 · 50 KM LIVE CONTACTS', // i18n-ignore: O.L.I.V. omni-probe
      `Air ${tr.aircraftCount ?? 0} · Mil ${tr.militaryCount ?? 0} · Sea ${tr.vesselCount ?? 0}`,
      nearestLine || 'No warm contacts within 50 km radius', // i18n-ignore: O.L.I.V. omni-probe
    );

    // 4. Nearest Critical Infrastructure / Subsea Cable Asset
    const infra = payload.infrastructure || {};
    const asset = infra.nearestAsset || null;
    appendSliceCard(
      doc,
      bodyEl,
      '4 · CRITICAL INFRASTRUCTURE', // i18n-ignore: O.L.I.V. omni-probe
      asset ? `${asset.name} (${asset.kind})` : 'No indexed asset in range', // i18n-ignore: O.L.I.V. omni-probe
      asset
        ? `${asset.distanceKm} km ${asset.cardinal} (${asset.bearingDeg}°) · ${infra.combinedIndexedNodes ?? infra.totalIndexedNodes ?? 42236} nodes`
        : `${infra.combinedIndexedNodes ?? infra.totalIndexedNodes ?? 42236} nodes indexed`,
    );

    // 5. Local Atmosphere (Global Open-Meteo / METAR / ISIGMET) & ENG_08 G2+ Bartels Space Weather
    const atm = payload.atmosphere || {};
    const sw = payload.spaceWeather || {};
    const windDirLabel =
      atm.windDirectionRaw === 'VRB'
        ? 'VRB'
        : Number.isFinite(atm.windDirectionDeg)
          ? `${atm.windDirectionDeg}°`
          : null;
    const windText = Number.isFinite(atm.windSpeedKt)
      ? `Wind ${atm.windSpeedKt} kt${windDirLabel ? ` @ ${windDirLabel}` : ''}`
      : Number.isFinite(atm.windSpeedKmh) &&
          Number.isFinite(atm.windDirectionDeg)
        ? `Wind ${atm.windSpeedKmh} km/h @ ${atm.windDirectionDeg}°`
        : 'Wind --';
    const tempPart = Number.isFinite(atm.temperatureC)
      ? `${atm.temperatureC}°C`
      : null;
    const cloudPart = Number.isFinite(atm.cloudCoverPct)
      ? `Cloud ${atm.cloudCoverPct}%`
      : null;
    const precipPart = Number.isFinite(atm.precipitationMm)
      ? `Precip ${atm.precipitationMm} mm`
      : null;
    const metarPart = atm.metarStation?.icaoId
      ? `METAR ${atm.metarStation.icaoId} (${atm.metarStation.distanceKm} km)`
      : null;
    const hazardPart =
      Array.isArray(atm.hazards) && atm.hazards.length > 0
        ? `ISIGMET: ${atm.hazards[0].label}`
        : null;
    const primaryAtm = [
      tempPart,
      windText,
      `QNH ${atm.qnhPressureHpa ?? 1013.25} hPa`,
    ]
      .filter(Boolean)
      .join(' · ');
    const subAtm = [
      cloudPart,
      precipPart,
      metarPart,
      hazardPart,
      `ENG_08 Bartels: ${sw.status || 'QUIET'} (${sw.bartelsScore ?? 0}/${sw.thresholdQ80 ?? 1.13})`,
    ]
      .filter(Boolean)
      .join(' · ');
    appendSliceCard(
      doc,
      bodyEl,
      '5 · ATMOSPHERE & ENG_08 BARTELS', // i18n-ignore: O.L.I.V. omni-probe
      primaryAtm,
      subAtm,
    );
  };

  const inspect = async (lat, lon, opts = {}) => {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    const reqSeq = ++activeReqSeq;
    const label = String(opts.label || '').trim();
    currentProbe = { lat, lon, label };
    const titleEl = drawer.querySelector('[data-role="probe-title"]');
    const bodyEl = drawer.querySelector('[data-role="probe-body"]');
    if (titleEl) {
      titleEl.textContent = label || `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
    }
    if (bodyEl) {
      bodyEl.textContent = '';
      appendSliceCard(
        doc,
        bodyEl,
        'SAMPLING COLUMN', // i18n-ignore: O.L.I.V. omni-probe
        'Querying H3, CSEP-532, 50km contacts, subsea infra & ENG_08...', // i18n-ignore: O.L.I.V. omni-probe
      );
    }
    drawer.hidden = false;

    const params = new URLSearchParams({
      lat: String(lat),
      lon: String(lon),
    });
    if (Number.isFinite(opts.elevM)) {
      params.set('elevM', String(opts.elevM));
    }
    try {
      const resp = await fetchImpl(
        `/api/oliv/omni-probe?${params.toString()}`,
        {
          headers: { Accept: 'application/json' },
          credentials: 'same-origin',
        },
      );
      if (reqSeq !== activeReqSeq) return null;
      if (!resp || !resp.ok) {
        throw new Error(`HTTP ${resp?.status || 'error'}`);
      }
      const data = await resp.json();
      if (reqSeq !== activeReqSeq) return null;
      lastPayload = data;
      renderPayload(data, label);
      return data;
    } catch (err) {
      if (reqSeq !== activeReqSeq) return null;
      if (bodyEl) {
        bodyEl.textContent = '';
        appendSliceCard(
          doc,
          bodyEl,
          'OMNI-PROBE UNAVAILABLE', // i18n-ignore: O.L.I.V. omni-probe
          String(err?.message || 'Unable to sample vertical column'),
        );
      }
      return null;
    }
  };

  const inspectCameraCenter = () => {
    const w = targetWindow.innerWidth || 1280;
    const h = targetWindow.innerHeight || 720;
    const picked = targetWindow.__olivRenderBridge?.pickScreenLatLon?.(
      w * 0.5,
      h * 0.5,
    ) ||
      targetWindow.__olivRenderBridge?.getCameraPosition?.() || {
        lat: -34.4331,
        lon: 138.5085,
        heightM: 0,
      };
    return inspect(picked.lat, picked.lon, {
      // i18n-ignore: O.L.I.V. Omni-Probe center label
      label: `Center ${picked.lat.toFixed(4)}, ${picked.lon.toFixed(4)}`,
      elevM: Number.isFinite(picked.heightM) ? picked.heightM : undefined,
    });
  };

  const onDrawerClick = (ev) => {
    const action = ev.target
      ?.closest?.('[data-action]')
      ?.getAttribute('data-action');
    if (!action) return;
    if (action === 'close') {
      close();
      return;
    }
    if (!currentProbe) return;
    if (action === 'drop-pin') {
      targetWindow.olivPlacePin?.openCoordModal?.({
        lat: currentProbe.lat,
        lon: currentProbe.lon,
        label: currentProbe.label,
      });
      return;
    }
    if (action === 'open-ontology') {
      const h3Pair = resolveH3Pair(currentProbe.lat, currentProbe.lon);
      // i18n-ignore: O.L.I.V. Omni-Probe fallback label
      const fallbackProbeName = `Probe ${currentProbe.lat.toFixed(4)}, ${currentProbe.lon.toFixed(4)}`;
      close();
      void targetWindow.olivOntologyGraph?.open?.({
        lat: currentProbe.lat,
        lon: currentProbe.lon,
        label: currentProbe.label || fallbackProbeName,
        h3Res4: lastPayload?.h3?.res4 || h3Pair.res4,
      });
      return;
    }
    if (action === 'open-chronos') {
      const h3Pair = resolveH3Pair(currentProbe.lat, currentProbe.lon);
      // i18n-ignore: O.L.I.V. Omni-Probe fallback label
      const fallbackProbeName = `Probe ${currentProbe.lat.toFixed(4)}, ${currentProbe.lon.toFixed(4)}`;
      const pinPayload = {
        lat: currentProbe.lat,
        lon: currentProbe.lon,
        label: currentProbe.label || fallbackProbeName,
        h3Res4: lastPayload?.h3?.res4 || h3Pair.res4,
        h3Res7: lastPayload?.h3?.res7 || h3Pair.res7,
        probePayload: lastPayload,
        source: 'omni_probe',
      };
      close();
      if (typeof targetWindow.__olivOpenChronosWithPin === 'function') {
        void targetWindow.__olivOpenChronosWithPin(pinPayload);
      } else if (typeof targetWindow.CustomEvent === 'function') {
        targetWindow.dispatchEvent?.(
          new targetWindow.CustomEvent('oliv:chronos-load-pin', {
            detail: pinPayload,
          }),
        );
      } else {
        void targetWindow.olivChronosStudio?.openWithCoordinates?.(pinPayload);
      }
    }
  };

  const onKeyDown = (ev) => {
    if (ev.key === 'Escape' && !drawer.hidden) close();
  };

  drawer.addEventListener('click', onDrawerClick);
  doc.addEventListener('keydown', onKeyDown);

  const api = {
    inspect,
    inspectCameraCenter,
    close,
    isOpen: () => !drawer.hidden,
    getLastPayload: () => lastPayload,
    disconnect() {
      close();
      drawer.removeEventListener('click', onDrawerClick);
      doc.removeEventListener('keydown', onKeyDown);
      drawer.remove();
      delete targetWindow[OMNI_PROBE_SYMBOL];
      if (targetWindow.olivOmniProbe === api) {
        delete targetWindow.olivOmniProbe;
      }
    },
  };

  targetWindow[OMNI_PROBE_SYMBOL] = api;
  targetWindow.olivOmniProbe = api;
  return api;
}
