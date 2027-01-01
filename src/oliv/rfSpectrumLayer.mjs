/**
 * Phase 3B.4 — 4-Method `0.1 Hz–6 GHz` RF, Cell Tower, P2P Microwave, HF Skip &
 * Ionosphere Client Layer + Boot-Hidden Monitor Drawer (`src/oliv/rfSpectrumLayer.mjs`).
 *
 * Pure browser ES module (`0` Cesium imports, `0` Node builtins, `0` static
 * JSON imports, `0` browser `http://` URLs, `0` cold-boot fetches, `0` emojis,
 * `0` Material Symbols custom ligatures, `0x0` closed-boot DOM bounds):
 *  - Manages the 4 `RF, SPECTRUM & IONOSPHERE` DATA LAYERS rows:
 *      1. `oliv-rf-cell-towers`      (ACMA RRL + BeaconDB + NBN B42)
 *      2. `oliv-rf-microwave-sagrn`  (ACMA Paired P2P 6–23 GHz + SAGRN 400M + Broadcast/Radar)
 *      3. `oliv-rf-hf-wspr-skip`     (WSPR Live ClickHouse 1.8–50 MHz 3D skip beams)
 *      4. `oliv-rf-handset-schumann` (3GPP Handset 3D RSRP beams + KC2G GIRO + Schumann ELF)
 *  - Provides boot-hidden `#oliv-rf-spectrum-drawer` (`RF, Spectrum & Ionosphere Monitor`)
 *    with 1-tap `Simulate Mallala 5G/4G Handset Lock`, BeaconDB cell lookup,
 *    Schumann `7.83 Hz` vs `50 Hz` mains card, GIRO `foF2`/`MUF` + NOAA `Kp`,
 *    WSPR HF skip readout, WebUSB RTL-SDR quick-tune presets, and `? Guide` header button.
 */

const RF_STYLE_ID = 'oliv-rf-spectrum-style';
const RF_DRAWER_ID = 'oliv-rf-spectrum-drawer';

export const RF_LAYER_IDS = Object.freeze({
  CELL: 'oliv-rf-cell-towers',
  MICROWAVE: 'oliv-rf-microwave-sagrn',
  WSPR: 'oliv-rf-wspr-skip',
  HANDSET_ELF: 'oliv-rf-handset-schumann',
});

const CARRIER_COLORS = Object.freeze({
  Telstra: '#38bdf8',
  Optus: '#fbbf24',
  TPG: '#f43f5e',
  'NBN Co': '#a78bfa',
  SAGRN: '#34d399',
  'Broadcast/SAGRN': '#f97316',
  'BoM Radar': '#22d3ee',
});

function getBridge() {
  return window.__olivRenderBridge || null;
}

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function createOlivNode(doc, tag, props = null, children = null) {
  const el = doc.createElement(tag);
  if (props) {
    for (const [key, val] of Object.entries(props)) {
      if (val === undefined || val === null) continue;
      if (key === 'textContent' || key === 'className' || key === 'id') {
        el[key] = val;
      } else if (key === 'type' || key === 'value' || key === 'htmlFor') {
        el[key] = val;
      } else {
        el.setAttribute(key, String(val));
      }
    }
  }
  if (Array.isArray(children)) {
    for (const child of children) {
      if (child) el.appendChild(child);
    }
  }
  return el;
}

function injectRfDrawerStyles() {
  if (document.getElementById(RF_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = RF_STYLE_ID;
  style.textContent = `
    #${RF_DRAWER_ID}[hidden] {
      display: none !important;
      width: 0 !important;
      height: 0 !important;
      overflow: hidden !important;
    }
    #${RF_DRAWER_ID} {
      position: fixed;
      top: 64px;
      right: 14px;
      width: min(440px, calc(100vw - 24px));
      max-height: calc(100dvh - 108px);
      z-index: 1245;
      background: rgba(11, 16, 23, 0.96);
      border: 1px solid rgba(56, 189, 248, 0.34);
      border-radius: 12px;
      box-shadow: 0 22px 54px rgba(0, 0, 0, 0.65);
      color: #e6f0f8;
      font-family: ui-sans-serif, system-ui, -apple-system, sans-serif;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      backdrop-filter: blur(12px);
    }
    .oliv-rf-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 11px 14px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.1);
      background: rgba(15, 23, 34, 0.96);
    }
    .oliv-rf-title {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #38bdf8;
    }
    .oliv-rf-head-actions {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .oliv-rf-btn {
      appearance: none;
      border: 1px solid rgba(56, 189, 248, 0.35);
      background: rgba(14, 29, 44, 0.9);
      color: #e2f2ff;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      padding: 5px 9px;
      border-radius: 6px;
      cursor: pointer;
    }
    .oliv-rf-btn:hover {
      background: rgba(56, 189, 248, 0.22);
    }
    .oliv-rf-btn--primary {
      background: rgba(16, 185, 129, 0.18);
      border-color: rgba(16, 185, 129, 0.52);
      color: #a7f3d0;
    }
    .oliv-rf-body {
      padding: 12px 14px 16px;
      overflow-y: auto;
      overscroll-behavior: contain;
      display: flex;
      flex-direction: column;
      gap: 11px;
    }
    .oliv-rf-card {
      background: rgba(17, 25, 37, 0.88);
      border: 1px solid rgba(255, 255, 255, 0.09);
      border-radius: 8px;
      padding: 10px 11px;
    }
    .oliv-rf-card-h {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.09em;
      text-transform: uppercase;
      color: #7dd3fc;
      margin-bottom: 6px;
    }
    .oliv-rf-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 7px;
      font-size: 12px;
    }
    .oliv-rf-kv {
      background: rgba(8, 13, 21, 0.72);
      border: 1px solid rgba(255, 255, 255, 0.06);
      border-radius: 6px;
      padding: 6px 8px;
    }
    .oliv-rf-k {
      display: block;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 9.5px;
      color: #8ba3b8;
      text-transform: uppercase;
    }
    .oliv-rf-v {
      display: block;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12px;
      font-weight: 600;
      color: #f1f7fc;
      margin-top: 2px;
    }
    .oliv-rf-form-row {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 6px;
      margin-bottom: 6px;
    }
    .oliv-rf-field label {
      display: block;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 10px;
      color: #93acc2;
      margin-bottom: 2px;
    }
    .oliv-rf-field input {
      width: 100%;
      box-sizing: border-box;
      background: rgba(6, 11, 18, 0.9);
      border: 1px solid rgba(255, 255, 255, 0.16);
      border-radius: 5px;
      color: #eff6fc;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11.5px;
      padding: 5px 7px;
    }
    .oliv-rf-presets {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
    }
    .oliv-rf-note {
      font-size: 11px;
      line-height: 1.45;
      color: #a9bed1;
    }
    @media (max-width: 767px) {
      #${RF_DRAWER_ID} {
        left: 8px;
        right: 8px;
        width: auto;
        top: 58px;
        max-height: calc(100dvh - 102px);
      }
    }
  `;
  document.head.appendChild(style);
}

export function installRfSpectrumLayer() {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return null;
  }
  if (window.olivRfSpectrum) return window.olivRfSpectrum;

  const active = {
    [RF_LAYER_IDS.CELL]: false,
    [RF_LAYER_IDS.MICROWAVE]: false,
    [RF_LAYER_IDS.WSPR]: false,
    [RF_LAYER_IDS.HANDSET_ELF]: false,
  };

  const activeChips = {
    [RF_LAYER_IDS.CELL]: new Set([
      'telstra',
      'optus',
      'tpg',
      'nbn-fw',
      '5g-nr',
      '4g-lte',
      'band-low',
      'band-mid',
    ]),
    [RF_LAYER_IDS.MICROWAVE]: new Set([
      'p2p-beams',
      'sagrn-400m',
      'broadcast-radar',
    ]),
    [RF_LAYER_IDS.WSPR]: new Set(['vk5-skip', 'hf-40-20', 'hf-15-6']),
    [RF_LAYER_IDS.HANDSET_ELF]: new Set([
      'handset-beam',
      'giro-ionosphere',
      'schumann-elf',
    ]),
  };

  let transmittersData = null;
  let ionosphereData = null;
  let handsetTelemetry = null;
  let lastCellLookup = null;
  let selectedSdrPreset = null;
  let drawerEl = null;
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

  function matchesCellChips(tx) {
    const chips = activeChips[RF_LAYER_IDS.CELL];
    const c = String(tx.carrier || '').toLowerCase();
    const carrierOk =
      (c.includes('telstra') && chips.has('telstra')) ||
      (c.includes('optus') && chips.has('optus')) ||
      (c.includes('tpg') && chips.has('tpg')) ||
      (c.includes('nbn') && chips.has('nbn-fw'));
    if (!carrierOk) return false;
    const rats = Array.isArray(tx.rat) ? tx.rat.join(' ').toLowerCase() : '';
    const ratOk =
      (rats.includes('5g') && chips.has('5g-nr')) ||
      (rats.includes('4g') && chips.has('4g-lte')) ||
      (!rats.includes('5g') && !rats.includes('4g'));
    if (!ratOk) return false;
    const freqs = Array.isArray(tx.frequenciesMHz) ? tx.frequenciesMHz : [];
    if (freqs.length === 0) return true;
    const hasLow = freqs.some((f) => f <= 1000);
    const hasMid = freqs.some((f) => f > 1000);
    return (
      (hasLow && chips.has('band-low')) || (hasMid && chips.has('band-mid'))
    );
  }

  function renderRfOverlay() {
    const bridge = getBridge();
    if (!bridge?.syncRfSpectrumOverlay) return;
    if (!anyActive()) {
      bridge.clearRfSpectrumOverlay?.();
      return;
    }

    const towers = [];
    const beams = [];

    if (active[RF_LAYER_IDS.CELL] && transmittersData) {
      const list = Array.isArray(transmittersData.transmitters)
        ? transmittersData.transmitters
        : [];
      for (let i = 0; i < list.length; i += 1) {
        const tx = list[i];
        if (tx.category !== 'cell' || !matchesCellChips(tx)) continue;
        towers.push({
          id: `rf-cell-${tx.id}`,
          lat: tx.lat,
          lon: tx.lon,
          altM: (tx.heightM || 35) + 12,
          color: CARRIER_COLORS[tx.carrier] || '#38bdf8',
          size: 8,
          label: `${tx.carrier} ${tx.siteName} (${(tx.bands || []).join('/')})`,
        });
      }
    }

    if (active[RF_LAYER_IDS.MICROWAVE] && transmittersData) {
      const chips = activeChips[RF_LAYER_IDS.MICROWAVE];
      if (chips.has('p2p-beams')) {
        const links = Array.isArray(transmittersData.p2pMicrowaveLinks)
          ? transmittersData.p2pMicrowaveLinks
          : [];
        for (let i = 0; i < links.length; i += 1) {
          const l = links[i];
          beams.push({
            id: `rf-p2p-${l.id}`,
            fromLat: l.fromLat,
            fromLon: l.fromLon,
            toLat: l.toLat,
            toLon: l.toLon,
            peakAltM: 280,
            color: '#c084fc',
            width: 2.2,
          });
        }
      }
      const list = Array.isArray(transmittersData.transmitters)
        ? transmittersData.transmitters
        : [];
      for (let i = 0; i < list.length; i += 1) {
        const tx = list[i];
        if (tx.category === 'sagrn' && chips.has('sagrn-400m')) {
          towers.push({
            id: `rf-sagrn-${tx.id}`,
            lat: tx.lat,
            lon: tx.lon,
            altM: 60,
            color: '#34d399',
            size: 8,
            // i18n-ignore: ACMA SAGRN 400 MHz radio site label
            label: `SAGRN 400M · ${tx.siteName}`,
          });
        } else if (
          tx.category === 'broadcast' &&
          chips.has('broadcast-radar')
        ) {
          towers.push({
            id: `rf-bcast-${tx.id}`,
            lat: tx.lat,
            lon: tx.lon,
            altM: 90,
            color: '#f97316',
            size: 9,
            label: `${tx.carrier} · ${tx.siteName}`,
          });
        }
      }
    }

    if (active[RF_LAYER_IDS.WSPR] && ionosphereData?.wspr?.paths) {
      const chips = activeChips[RF_LAYER_IDS.WSPR];
      const paths = ionosphereData.wspr.paths;
      for (let i = 0; i < paths.length; i += 1) {
        const p = paths[i];
        const bandMHz = Number(p.bandMHz) || 14;
        const is4020 = bandMHz <= 14;
        const isHigh = bandMHz > 14;
        if (
          !chips.has('vk5-skip') &&
          p.isVk5Pf95 &&
          !chips.has('hf-40-20') &&
          !chips.has('hf-15-6')
        ) {
          continue;
        }
        if (
          (is4020 && !chips.has('hf-40-20')) ||
          (isHigh && !chips.has('hf-15-6'))
        ) {
          continue;
        }
        beams.push({
          id: `rf-wspr-${p.id}`,
          fromLat: p.txLat,
          fromLon: p.txLon,
          toLat: p.rxLat,
          toLon: p.rxLon,
          peakAltM: Math.min(
            320_000,
            Math.max(95_000, (p.distanceKm || 1200) * 95),
          ),
          color:
            bandMHz >= 21 ? '#fbbf24' : bandMHz >= 14 ? '#00e5ff' : '#34d399',
          width: 2.0,
        });
      }
    }

    if (active[RF_LAYER_IDS.HANDSET_ELF]) {
      const chips = activeChips[RF_LAYER_IDS.HANDSET_ELF];
      if (chips.has('handset-beam') && handsetTelemetry?.beams?.length) {
        towers.push({
          id: 'rf-handset-origin',
          lat: handsetTelemetry.lat,
          lon: handsetTelemetry.lon,
          altM: 18,
          color: '#10b981',
          size: 9,
          label: `${handsetTelemetry.deviceLabel || 'Handset'} (${handsetTelemetry.servingCell?.band || ''})`,
        });
        for (let i = 0; i < handsetTelemetry.beams.length; i += 1) {
          const b = handsetTelemetry.beams[i];
          beams.push({
            id: `rf-handset-${b.id}`,
            fromLat: b.fromLat,
            fromLon: b.fromLon,
            toLat: b.toLat,
            toLon: b.toLon,
            peakAltM: b.role === 'SERVING' ? 220 : 140,
            color: b.color || '#10b981',
            width: b.role === 'SERVING' ? 3.2 : 1.8,
          });
        }
      }
      if (
        chips.has('giro-ionosphere') &&
        ionosphereData?.giro?.nearestStation
      ) {
        const g = ionosphereData.giro.nearestStation;
        towers.push({
          id: `rf-giro-${g.code}`,
          lat: g.lat,
          lon: g.lon,
          altM: 120,
          color: '#a78bfa',
          size: 9,
          // i18n-ignore: GIRO ionosonde foF2/MUF telemetry label
          label: `GIRO ${g.code} foF2 ${g.fof2MHz} MHz / MUF ${g.mufdMHz ?? '--'} MHz`,
        });
      }
    }

    bridge.syncRfSpectrumOverlay({ towers, beams });
  }

  function renderDrawerContent() {
    if (!drawerEl || drawerEl.hidden) return;
    const statusBox = drawerEl.querySelector('#oliv-rf-ionosphere-box');
    const handsetBox = drawerEl.querySelector('#oliv-rf-handset-box');
    const lookupBox = drawerEl.querySelector('#oliv-rf-lookup-result');
    const presetsBox = drawerEl.querySelector('#oliv-rf-sdr-presets');

    if (statusBox) {
      const giro = ionosphereData?.giro?.nearestStation;
      const sw = ionosphereData?.spaceWeather;
      const sch = ionosphereData?.schumann;
      const wsprCount = ionosphereData?.wspr?.count ?? 0;
      // i18n-ignore: O.L.I.V. RF ionosphere and Schumann ELF status readout
      statusBox.innerHTML = `
        <div class="oliv-rf-grid">
          <div class="oliv-rf-kv">
            <span class="oliv-rf-k">GIRO Ionosonde</span>
            <span class="oliv-rf-v">${escapeHtml(giro ? `${giro.code} foF2 ${giro.fof2MHz} MHz` : 'Pending')}</span>
          </div>
          <div class="oliv-rf-kv">
            <span class="oliv-rf-k">MUF(3000) / Kp</span>
            <span class="oliv-rf-v">${escapeHtml(giro ? `${giro.mufdMHz ?? '--'} MHz` : '--')} · Kp ${escapeHtml(sw?.kpIndex ?? '--')}</span>
          </div>
          <div class="oliv-rf-kv">
            <span class="oliv-rf-k">Schumann F1-F4</span>
            <span class="oliv-rf-v">${escapeHtml(sch ? `${sch.modesHz.f1} / ${sch.modesHz.f2} / ${sch.modesHz.f3} / ${sch.modesHz.f4} Hz` : '7.83 / 14.3 / 20.8 / 27.3 Hz')}</span>
          </div>
          <div class="oliv-rf-kv">
            <span class="oliv-rf-k">Mains Guard / WSPR</span>
            <span class="oliv-rf-v">50 Hz Guard · ${escapeHtml(String(wsprCount))} HF Skips</span>
          </div>
        </div>
        <div class="oliv-rf-note" style="margin-top:6px;">
          ${escapeHtml(sch ? `Dominant lightning chimney: ${sch.dominantChimney}. Cumiana Marconi E-field check: ${sch.cumiana?.provenance || 'REFERENCE_BASELINE'} (server-proxied).` : 'Open monitor to hydrate live GIRO, WSPR, NOAA SWPC & Cumiana ELF.')}
        </div>
      `;
    }

    if (handsetBox) {
      if (!handsetTelemetry) {
        // i18n-ignore: O.L.I.V. handset telemetry empty-state prompt
        handsetBox.innerHTML = `
          <div class="oliv-rf-note">
            No handset lock yet. Tap Simulate Mallala 5G/4G Handset Lock or POST Android TelephonyManager JSON to /api/oliv/rf/cell-telemetry.
          </div>
        `;
      } else {
        const sc = handsetTelemetry.servingCell;
        // i18n-ignore: O.L.I.V. 3GPP serving-cell telemetry readout
        handsetBox.innerHTML = `
          <div class="oliv-rf-grid">
            <div class="oliv-rf-kv">
              <span class="oliv-rf-k">Serving Cell</span>
              <span class="oliv-rf-v">${escapeHtml(sc ? `${sc.carrier} ${sc.rat} ${sc.band} (${sc.freqMHz ?? '--'} MHz)` : '--')}</span>
            </div>
            <div class="oliv-rf-kv">
              <span class="oliv-rf-k">RSRP / Site</span>
              <span class="oliv-rf-v">${escapeHtml(sc ? `${sc.rsrpDbm} dBm · ${sc.matchedTower?.distanceKm ?? '--'} km` : '--')}</span>
            </div>
          </div>
          <div class="oliv-rf-note" style="margin-top:6px;">
            Active 3D beams: ${escapeHtml(String(handsetTelemetry.beams?.length || 0))} · Site: ${escapeHtml(sc?.matchedTower?.siteName || 'ACMA RRL Match')}
          </div>
        `;
      }
    }

    if (lookupBox && lastCellLookup) {
      lookupBox.textContent =
        // i18n-ignore: technical cell geolocate diagnostic output
        `${lastCellLookup.carrier} (${lastCellLookup.source}/${lastCellLookup.provenance}) -> ${Number(lastCellLookup.lat).toFixed(4)}, ${Number(lastCellLookup.lon).toFixed(4)} ±${lastCellLookup.accuracyM}m`;
    }

    if (presetsBox && ionosphereData?.rtlSdrPresets) {
      presetsBox.innerHTML = '';
      for (const preset of ionosphereData.rtlSdrPresets) {
        const btn = createOlivNode(document, 'button', {
          type: 'button',
          className: 'oliv-rf-btn',
        });
        btn.textContent =
          // i18n-ignore: RF frequency preset label
          `${preset.freqMHz} MHz (${preset.mode})`;
        btn.title = // i18n-ignore: RF frequency preset tooltip
          preset.label;
        if (selectedSdrPreset?.id === preset.id) {
          btn.classList.add('oliv-rf-btn--primary');
        }
        btn.addEventListener('click', () => {
          selectedSdrPreset = preset;
          const noteEl = drawerEl.querySelector('#oliv-rf-sdr-status');
          if (noteEl) {
            noteEl.textContent =
              // i18n-ignore: RTL-SDR WebUSB tune readout
              `Quick-Tune armed: ${preset.label} · ${preset.freqMHz} MHz · ${preset.mode} (${preset.bandwidthKhz} kHz BW). Connect WebUSB RTL-SDR on desktop/Android Chrome.`;
          }
          renderDrawerContent();
        });
        presetsBox.appendChild(btn);
      }
    }
  }

  async function ensureTransmitters() {
    if (transmittersData) return transmittersData;
    try {
      const resp = await fetch('/api/oliv/rf/transmitters', {
        credentials: 'same-origin',
      });
      if (resp.ok) {
        transmittersData = await resp.json();
        updateMenuBadge(
          RF_LAYER_IDS.CELL,
          transmittersData.transmitters?.filter((t) => t.category === 'cell')
            .length || 0,
        );
        updateMenuBadge(
          RF_LAYER_IDS.MICROWAVE,
          transmittersData.p2pLinkCount || 0,
        );
      }
    } catch {
      /* non-fatal */
    }
    return transmittersData;
  }

  async function refreshIonosphere() {
    try {
      const resp = await fetch(
        '/api/oliv/rf/ionosphere?lat=-34.4385&lon=138.5117',
        {
          credentials: 'same-origin',
        },
      );
      if (resp.ok) {
        ionosphereData = await resp.json();
        updateMenuBadge(
          RF_LAYER_IDS.WSPR,
          ionosphereData.wspr?.count || 0,
          // i18n-ignore: WSPR HF skip provider subtitle
          `WSPR Live ClickHouse · ${ionosphereData.wspr?.provenance || 'LIVE'}`,
        );
        updateMenuBadge(
          RF_LAYER_IDS.HANDSET_ELF,
          (handsetTelemetry?.beams?.length || 0) +
            (ionosphereData.giro?.activeCount || 0),
          // i18n-ignore: GIRO & Schumann readout subtitle
          `GIRO foF2 ${ionosphereData.giro?.nearestStation?.fof2MHz ?? '--'}MHz · ELF ${ionosphereData.schumann?.modesHz?.f1 ?? 7.83}Hz`,
        );
      }
    } catch {
      /* non-fatal */
    }
    renderDrawerContent();
    return ionosphereData;
  }

  async function simulateMallalaHandsetLock() {
    try {
      const resp = await fetch('/api/oliv/rf/cell-telemetry', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lat: -34.4385,
          lon: 138.5117,
          deviceLabel: 'Mallala HQ S26 Ultra 5G/4G Lock',
          servingCell: {
            mcc: 505,
            mnc: 1,
            tac: 5101,
            cid: 13850841,
            rat: 'NR',
            nrarfcn: 638000,
            pci: 214,
            rsrp: -82,
            sinr: 18,
          },
          neighborCells: [
            {
              mcc: 505,
              mnc: 1,
              tac: 5101,
              cid: 13850842,
              rat: 'LTE',
              earfcn: 9410,
              pci: 108,
              rsrp: -89,
              sinr: 14,
            },
            {
              mcc: 505,
              mnc: 62,
              tac: 5620,
              cid: 5502003,
              rat: 'LTE',
              earfcn: 42590,
              pci: 312,
              rsrp: -96,
              sinr: 11,
            },
          ],
        }),
      });
      if (resp.ok) {
        const json = await resp.json();
        handsetTelemetry = json.telemetry || null;
        active[RF_LAYER_IDS.CELL] = true;
        active[RF_LAYER_IDS.MICROWAVE] = true;
        active[RF_LAYER_IDS.HANDSET_ELF] = true;
        await Promise.all([ensureTransmitters(), refreshIonosphere()]);
        renderRfOverlay();
        renderDrawerContent();
      }
    } catch {
      /* non-fatal */
    }
    return handsetTelemetry;
  }

  function ensureDrawer() {
    if (drawerEl) return drawerEl;
    injectRfDrawerStyles();
    drawerEl = document.createElement('section');
    drawerEl.id = RF_DRAWER_ID;
    drawerEl.hidden = true;
    drawerEl.setAttribute(
      'aria-label',
      // i18n-ignore: RF spectrum monitor drawer landmark
      'RF, Spectrum and Ionosphere Monitor',
    );
    const buildField = (id, labelText, defaultValue, ariaLabel) =>
      createOlivNode(document, 'div', { className: 'oliv-rf-field' }, [
        createOlivNode(document, 'label', {
          htmlFor: id,
          textContent: labelText,
        }),
        createOlivNode(document, 'input', {
          id,
          type: 'number',
          value: defaultValue,
          'aria-label': ariaLabel,
        }),
      ]);

    const head = createOlivNode(
      document,
      'div',
      { className: 'oliv-rf-head' },
      [
        createOlivNode(document, 'span', {
          className: 'oliv-rf-title',
          // i18n-ignore: O.L.I.V. RF Monitor header title
          textContent: 'RF, SPECTRUM & IONOSPHERE MONITOR',
        }),
        createOlivNode(document, 'div', { className: 'oliv-rf-head-actions' }, [
          createOlivNode(document, 'button', {
            type: 'button',
            id: 'oliv-rf-guide-btn',
            className: 'oliv-rf-btn',
            // i18n-ignore: O.L.I.V. inline guide button
            textContent: '? Guide',
          }),
          createOlivNode(document, 'button', {
            type: 'button',
            id: 'oliv-rf-close-btn',
            className: 'oliv-rf-btn',
            // i18n-ignore: O.L.I.V. close RF monitor label
            'aria-label': 'Close RF Monitor',
            // i18n-ignore: O.L.I.V. close button
            textContent: 'Close',
          }),
        ]),
      ],
    );

    const handsetActions = createOlivNode(
      document,
      'div',
      { style: 'display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;' },
      [
        createOlivNode(document, 'button', {
          type: 'button',
          id: 'oliv-rf-sim-mallala-btn',
          className: 'oliv-rf-btn oliv-rf-btn--primary',
          // i18n-ignore: O.L.I.V. Mallala 5G/4G handset simulator trigger
          textContent: 'Simulate Mallala 5G/4G Handset Lock',
        }),
        createOlivNode(document, 'button', {
          type: 'button',
          id: 'oliv-rf-refresh-iono-btn',
          className: 'oliv-rf-btn',
          // i18n-ignore: O.L.I.V. ionosphere refresh trigger
          textContent: 'Refresh HF / GIRO / ELF',
        }),
      ],
    );

    const handsetCard = createOlivNode(
      document,
      'div',
      { className: 'oliv-rf-card' },
      [
        createOlivNode(document, 'div', {
          className: 'oliv-rf-card-h',
          // i18n-ignore: O.L.I.V. 3GPP relay card heading
          textContent: '3GPP Handset 3D RF Beam Relay (B28 / B42 / n78)',
        }),
        handsetActions,
        createOlivNode(document, 'div', { id: 'oliv-rf-handset-box' }),
      ],
    );

    const ionoCard = createOlivNode(
      document,
      'div',
      { className: 'oliv-rf-card' },
      [
        createOlivNode(document, 'div', {
          className: 'oliv-rf-card-h',
          // i18n-ignore: O.L.I.V. ionosphere card heading
          textContent: 'Ionosphere, WSPR HF Skip & Schumann 7.83 Hz ELF',
        }),
        createOlivNode(document, 'div', { id: 'oliv-rf-ionosphere-box' }),
      ],
    );

    const lookupForm = createOlivNode(
      document,
      'form',
      { id: 'oliv-rf-cell-lookup-form' },
      [
        createOlivNode(document, 'div', { className: 'oliv-rf-form-row' }, [
          buildField(
            'oliv-rf-mcc-input',
            // i18n-ignore: 3GPP MCC label
            'MCC',
            '505',
            // i18n-ignore: 3GPP MCC aria label
            'Mobile Country Code MCC',
          ),
          buildField(
            'oliv-rf-mnc-input',
            // i18n-ignore: 3GPP MNC label
            'MNC (1=Telstra, 2=Optus, 3=TPG)',
            '1',
            // i18n-ignore: 3GPP MNC aria label
            'Mobile Network Code MNC',
          ),
        ]),
        createOlivNode(document, 'div', { className: 'oliv-rf-form-row' }, [
          buildField(
            'oliv-rf-tac-input',
            // i18n-ignore: 3GPP LAC/TAC label
            'LAC / TAC',
            '5101',
            // i18n-ignore: 3GPP LAC/TAC aria label
            'Location or Tracking Area Code',
          ),
          buildField(
            'oliv-rf-cid-input',
            // i18n-ignore: 3GPP Cell ID label
            'Cell ID',
            '13850841',
            // i18n-ignore: 3GPP Cell ID aria label
            'Cellular Tower Cell ID',
          ),
        ]),
        createOlivNode(document, 'button', {
          type: 'submit',
          className: 'oliv-rf-btn',
          // i18n-ignore: BeaconDB cell lookup submit label
          textContent: 'Lookup Cell (BeaconDB)',
        }),
      ],
    );

    const lookupCard = createOlivNode(
      document,
      'div',
      { className: 'oliv-rf-card' },
      [
        createOlivNode(document, 'div', {
          className: 'oliv-rf-card-h',
          // i18n-ignore: BeaconDB lookup card heading
          textContent: 'BeaconDB Cell Tower Lookup (POST Ichnaea + ACMA RRL)',
        }),
        lookupForm,
        createOlivNode(document, 'div', {
          id: 'oliv-rf-lookup-result',
          className: 'oliv-rf-note',
          style: 'margin-top:6px;',
        }),
      ],
    );

    const sdrCard = createOlivNode(
      document,
      'div',
      { className: 'oliv-rf-card' },
      [
        createOlivNode(document, 'div', {
          className: 'oliv-rf-card-h',
          // i18n-ignore: RTL-SDR presets card heading
          textContent: 'WebUSB RTL-SDR Band Quick-Tune Presets',
        }),
        createOlivNode(document, 'div', {
          id: 'oliv-rf-sdr-presets',
          className: 'oliv-rf-presets',
        }),
        createOlivNode(document, 'div', {
          id: 'oliv-rf-sdr-status',
          className: 'oliv-rf-note',
          style: 'margin-top:6px;',
          // i18n-ignore: RTL-SDR status prompt
          textContent:
            'Select a band preset to arm frequency & modulation parameters.',
        }),
      ],
    );

    const bodyWrap = createOlivNode(
      document,
      'div',
      { className: 'oliv-rf-body' },
      [handsetCard, ionoCard, lookupCard, sdrCard],
    );
    drawerEl.append(head, bodyWrap);
    document.body.appendChild(drawerEl);

    drawerEl
      .querySelector('#oliv-rf-close-btn')
      ?.addEventListener('click', () => {
        closeDrawer();
      });
    drawerEl
      .querySelector('#oliv-rf-guide-btn')
      ?.addEventListener('click', () => {
        window.olivQuickGuide?.open?.('rf');
      });
    drawerEl
      .querySelector('#oliv-rf-sim-mallala-btn')
      ?.addEventListener('click', () => {
        void simulateMallalaHandsetLock();
      });
    drawerEl
      .querySelector('#oliv-rf-refresh-iono-btn')
      ?.addEventListener('click', () => {
        void refreshIonosphere().then(() => renderRfOverlay());
      });
    drawerEl
      .querySelector('#oliv-rf-cell-lookup-form')
      ?.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const mcc =
          Number(drawerEl.querySelector('#oliv-rf-mcc-input')?.value) || 505;
        const mnc =
          Number(drawerEl.querySelector('#oliv-rf-mnc-input')?.value) || 1;
        const lac =
          Number(drawerEl.querySelector('#oliv-rf-tac-input')?.value) || 5101;
        const cellId =
          Number(drawerEl.querySelector('#oliv-rf-cid-input')?.value) || 0;
        try {
          const resp = await fetch('/api/oliv/rf/cell-lookup', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              radioType: 'lte',
              mobileCountryCode: mcc,
              mobileNetworkCode: mnc,
              locationAreaCode: lac,
              cellId,
            }),
          });
          if (resp.ok) {
            lastCellLookup = await resp.json();
            renderDrawerContent();
          }
        } catch {
          /* non-fatal */
        }
      });

    return drawerEl;
  }

  function closeDrawer() {
    if (drawerEl) drawerEl.hidden = true;
  }

  async function openDrawer() {
    try {
      window.__olivCloseCompetingDrawers?.(RF_DRAWER_ID);
    } catch {
      /* non-fatal */
    }
    const el = ensureDrawer();
    el.hidden = false;
    renderDrawerContent();
    await Promise.all([ensureTransmitters(), refreshIonosphere()]);
    renderDrawerContent();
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
        if (
          !document.hidden &&
          (active[RF_LAYER_IDS.WSPR] || active[RF_LAYER_IDS.HANDSET_ELF])
        ) {
          void refreshIonosphere().then(() => renderRfOverlay());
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
      if (layerId === RF_LAYER_IDS.CELL || layerId === RF_LAYER_IDS.MICROWAVE) {
        await ensureTransmitters();
      } else {
        await refreshIonosphere();
      }
    }
    renderRfOverlay();
    syncPollingLoop();
    return active[layerId];
  }

  function setChipFilter(layerId, chipId, enabled) {
    const set = activeChips[layerId];
    if (!set) return;
    if (enabled) set.add(chipId);
    else set.delete(chipId);
    if (active[layerId]) renderRfOverlay();
  }

  const onVisibility = () => {
    syncPollingLoop();
  };
  document.addEventListener('visibilitychange', onVisibility);

  const api = {
    RF_LAYER_IDS,
    openDrawer,
    closeDrawer,
    isDrawerOpen: () => Boolean(drawerEl && !drawerEl.hidden),
    setLayerEnabled,
    setLayerActive: setLayerEnabled,
    setChipFilter,
    simulateMallalaHandsetLock,
    refreshIonosphere,
    getState: () => ({
      active: { ...active },
      transmitterCount: transmittersData?.transmitterCount || 0,
      p2pLinkCount: transmittersData?.p2pLinkCount || 0,
      wsprCount: ionosphereData?.wspr?.count || 0,
      hasHandsetLock: Boolean(handsetTelemetry),
    }),
    disconnect() {
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
      document.removeEventListener('visibilitychange', onVisibility);
      closeDrawer();
      getBridge()?.clearRfSpectrumOverlay?.();
    },
  };

  window.olivRfSpectrum = api;
  window.olivRfSpectrumLayer = api;
  return api;
}
