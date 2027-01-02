/**
 * Phase 3B.4.1 — 4-Method `0.1 Hz–6 GHz` RF, Cell Tower, P2P Microwave, HF Skip &
 * Ionosphere Client Layer + Sticky Monitor Drawer (`src/oliv/rfSpectrumLayer.mjs`).
 *
 * Pure browser ES module (`0` Cesium imports, `0` Node builtins, `0` static
 * JSON imports, `0` browser `http://` URLs, `0` cold-boot fetches, `0` emojis,
 * `0` Material Symbols custom ligatures, `0x0` closed-boot DOM bounds):
 *  - Manages the 4 strictly isolated `RF, SPECTRUM & IONOSPHERE` DATA LAYERS rows:
 *      1. `oliv-rf-cell-towers`      (ONLY mobile/fixed-wireless carrier towers: Telstra/Optus/TPG/NBN FW)
 *      2. `oliv-rf-microwave-sagrn`  (ALL 7 paired 6–23 GHz P2P links + 400 MHz SAGRN + Broadcast/Radar)
 *      3. `oliv-rf-wspr-skip`        (48-pt 3D unit-vector shortest-arc WSPR slerp splines, ArcType.NONE, top-40 SNR cap)
 *      4. `oliv-rf-handset-schumann` (Full 3-sublayer render: 3D RSRP beams + live AU GIRO stations + 3 Schumann chimneys & Cumiana)
 *  - Sticky drawer header, single-line `? Guide`, aligned `MCC`/`MNC` form inputs,
 *    deduplicated `SAGRN 400 MHz · <Site>` labels, and `<= 18 km` / `<= 35 km` slant-range label culling.
 */

const RF_STYLE_ID = 'oliv-rf-spectrum-style';
const RF_DRAWER_ID = 'oliv-rf-spectrum-drawer';

export const RF_LAYER_IDS = Object.freeze({
  CELL: 'oliv-rf-cell-towers',
  MICROWAVE: 'oliv-rf-microwave-sagrn',
  WSPR: 'oliv-rf-wspr-skip',
  HANDSET_ELF: 'oliv-rf-handset-schumann',
});

const RF_LAYER_ALIASES = Object.freeze({
  'oliv-rf-hf-wspr-skip': RF_LAYER_IDS.WSPR,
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

export const DEFAULT_SCHUMANN_CHIMNEYS = Object.freeze([
  Object.freeze({
    id: 'schumann-maritime-continent',
    name: 'Maritime Continent Chimney (08Z)',
    // i18n-ignore: Schumann ELF tropical lightning chimney label
    label: 'Maritime Continent 08Z · 7.83 Hz',
    lat: -2.0,
    lon: 115.0,
    radiusM: 680_000,
    color: '#22d3ee',
  }),
  Object.freeze({
    id: 'schumann-congo-basin',
    name: 'Congo Basin Chimney (14Z)',
    // i18n-ignore: Schumann ELF tropical lightning chimney label
    label: 'Congo Basin 14Z · 7.83 Hz',
    lat: -1.0,
    lon: 22.0,
    radiusM: 680_000,
    color: '#a78bfa',
  }),
  Object.freeze({
    id: 'schumann-amazon-basin',
    name: 'Amazon Basin Chimney (20Z)',
    // i18n-ignore: Schumann ELF tropical lightning chimney label
    label: 'Amazon Basin 20Z · 7.83 Hz',
    lat: -4.0,
    lon: -62.0,
    radiusM: 680_000,
    color: '#f59e0b',
  }),
  Object.freeze({
    id: 'schumann-cumiana-elf',
    name: 'Cumiana ELF Station (Italy)',
    // i18n-ignore: Schumann ELF observatory label
    label: 'Cumiana ELF · 7.83 Hz',
    lat: 44.97,
    lon: 7.38,
    radiusM: 280_000,
    color: '#34d399',
  }),
]);

function normalizeRfLayerId(layerId) {
  return RF_LAYER_ALIASES[layerId] || layerId;
}

/**
 * Pure 48-step 3D unit-vector shortest-arc great-circle `slerp` for WSPR HF
 * ionospheric skip arcs (eliminating backwards 258° antimeridian wraps!) with
 * smooth `hmF2 = peakAltM * sin(pi * t)^1.15` F2-layer apex lift.
 */
export function computeWsprSlerpArcCoords(
  txLat,
  txLon,
  rxLat,
  rxLon,
  { steps = 48, peakAltM = 280_000, baseAltM = 30 } = {},
) {
  const toRad = Math.PI / 180;
  const toDeg = 180 / Math.PI;
  const la1 = Number(txLat) * toRad;
  const lo1 = Number(txLon) * toRad;
  const la2 = Number(rxLat) * toRad;
  const lo2 = Number(rxLon) * toRad;
  const x1 = Math.cos(la1) * Math.cos(lo1);
  const y1 = Math.cos(la1) * Math.sin(lo1);
  const z1 = Math.sin(la1);
  const x2 = Math.cos(la2) * Math.cos(lo2);
  const y2 = Math.cos(la2) * Math.sin(lo2);
  const z2 = Math.sin(la2);
  const dot = Math.max(-1, Math.min(1, x1 * x2 + y1 * y2 + z1 * z2));
  const omega = Math.acos(dot);
  const sinOmega = Math.sin(omega);
  const n = Math.max(4, Math.floor(Number(steps) || 48));
  const out = [];
  for (let s = 0; s <= n; s += 1) {
    const t = s / n;
    let lat;
    let lon;
    if (sinOmega < 1e-6) {
      lat = Number(txLat) + (Number(rxLat) - Number(txLat)) * t;
      let dLon = Number(rxLon) - Number(txLon);
      if (dLon > 180) dLon -= 360;
      if (dLon < -180) dLon += 360;
      lon = Number(txLon) + dLon * t;
    } else {
      const w1 = Math.sin((1 - t) * omega) / sinOmega;
      const w2 = Math.sin(t * omega) / sinOmega;
      const ux = w1 * x1 + w2 * x2;
      const uy = w1 * y1 + w2 * y2;
      const uz = w1 * z1 + w2 * z2;
      lat = Math.atan2(uz, Math.hypot(ux, uy)) * toDeg;
      lon = Math.atan2(uy, ux) * toDeg;
    }
    if (lon > 180) lon -= 360;
    if (lon < -180) lon += 360;
    const altM =
      baseAltM + Math.pow(Math.sin(Math.PI * t), 1.15) * Number(peakAltM);
    out.push({
      lat: Math.round(lat * 1e5) / 1e5,
      lon: Math.round(lon * 1e5) / 1e5,
      altM: Math.round(altM),
    });
  }
  return out;
}

/**
 * Format clean deduplicated RF tower labels (eliminating repeated prefixes like
 * `SAGRN 400M · SAGRN 400MHz Mallala` -> `SAGRN 400 MHz · Mallala`).
 */
export function formatRfTowerLabel(tx = {}) {
  const site = String(tx.siteName || tx.name || tx.id || '').trim();
  const carrier = String(tx.carrier || '').trim();
  if (tx.category === 'sagrn') {
    const stripped = site
      .replace(/^SAGRN\s*/i, '')
      .replace(/^400\s*M(?:Hz)?\s*/i, '')
      .replace(/^[·\-:\s]+/, '')
      .trim();
    return `SAGRN 400 MHz · ${stripped || site || 'Trunk'}`;
  }
  if (tx.category === 'broadcast') {
    const stripped = carrier
      ? site
          .replace(
            new RegExp(
              `^${carrier.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[·\\-:]?\\s*`,
              'i',
            ),
            '',
          )
          .trim()
      : site;
    return carrier ? `${carrier} · ${stripped || site}` : site;
  }
  const bandsStr =
    Array.isArray(tx.bands) && tx.bands.length > 0
      ? ` (${tx.bands.slice(0, 3).join('/')})`
      : '';
  return `${carrier} ${site}${bandsStr}`.trim();
}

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
      position: sticky;
      top: 0;
      z-index: 5;
      flex: 0 0 auto;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 11px 14px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.12);
      background: #0f1722;
    }
    .oliv-rf-title {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #38bdf8;
      min-width: 0;
    }
    .oliv-rf-head-actions {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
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
      white-space: nowrap;
      flex-shrink: 0;
    }
    #oliv-rf-guide-btn {
      white-space: nowrap;
      flex-shrink: 0;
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
      align-items: end;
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
    #oliv-rf-lookup-result:empty {
      display: none !important;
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

  /**
   * Build the exact strictly isolated overlay payload sent to
   * `window.__olivRenderBridge.syncRfSpectrumOverlay(...)`.
   */
  function buildRfOverlayPayload() {
    const towers = [];
    const beams = [];
    const skipArcs = [];
    const handsetBeams = [];
    const ionosondes = [];
    const schumannChimneys = [];

    const makeTxInspect = (tx, categoryLabel, accentColor) => {
      const groundM = Number(tx.groundElevM) || 0;
      const mastM = Number(tx.mastHeightM ?? tx.heightM) || 36;
      const totalAslM = groundM + mastM;
      return {
        layerId:
          tx.category === 'cell' ? RF_LAYER_IDS.CELL : RF_LAYER_IDS.MICROWAVE,
        category: categoryLabel,
        provenance: 'ACMA_RRL',
        title: formatRfTowerLabel(tx),
        lat: tx.lat,
        lon: tx.lon,
        altM: totalAslM,
        color: accentColor,
        metrics: [
          { k: 'Carrier / Licensee', v: tx.carrier || 'ACMA Site' },
          { k: 'RFNSA Site ID', v: tx.rfnsaId || tx.id || '--' },
          { k: 'Ground Elev', v: `${groundM} m ASL` },
          {
            k: 'Mast Height',
            v: `${mastM} m AGL (${totalAslM} m ASL)`,
          },
          {
            k: 'RAT / Bands',
            v:
              Array.isArray(tx.bands) && tx.bands.length > 0
                ? tx.bands.join(', ')
                : Array.isArray(tx.rat)
                  ? tx.rat.join(', ')
                  : '--',
          },
          {
            k: 'Frequencies',
            v:
              Array.isArray(tx.frequenciesMHz) && tx.frequenciesMHz.length > 0
                ? `${tx.frequenciesMHz.slice(0, 4).join('/')} MHz`
                : '--',
          },
          {
            k: 'EIRP Power',
            v: Number.isFinite(Number(tx.eirpW)) ? `${tx.eirpW} W` : '--',
          },
          { k: 'Locality', v: tx.locality || 'South Australia' },
        ],
        rawText: `ACMA RRL ${tx.id} (RFNSA ${tx.rfnsaId || '--'}) · ${tx.siteName} · Ground ${groundM}m + Mast ${mastM}m = ${totalAslM}m ASL · ${tx.rfnsaUrl || ''}`,
      };
    };

    // 1. Cell Towers & Mobile Spectrum ONLY — ZERO P2P beams, ZERO SAGRN/Broadcast/Radar
    if (active[RF_LAYER_IDS.CELL] && transmittersData) {
      const list = Array.isArray(transmittersData.transmitters)
        ? transmittersData.transmitters
        : [];
      for (let i = 0; i < list.length; i += 1) {
        const tx = list[i];
        if (tx.category !== 'cell' || !matchesCellChips(tx)) continue;
        const groundElevM = Number(tx.groundElevM) || 0;
        const mastHeightM = Number(tx.mastHeightM ?? tx.heightM) || 36;
        const color = CARRIER_COLORS[tx.carrier] || '#38bdf8';
        towers.push({
          id: `rf-cell-${tx.id}`,
          category: 'cell',
          lat: tx.lat,
          lon: tx.lon,
          groundElevM,
          mastHeightM,
          altM: groundElevM + mastHeightM,
          drawMastStem: true,
          useCanvasPill: true,
          entityMaxCameraAltM: 650_000,
          color,
          size: 8,
          name: formatRfTowerLabel(tx),
          label: formatRfTowerLabel(tx),
          labelMaxCameraAltM: 18_000,
          labelMaxDistM: 35_000,
          inspect: makeTxInspect(tx, 'ACMA CELL TOWER', color),
        });
      }
    }

    // 2. Microwave Backhaul & SAGRN — independent of Cell Towers toggle; resolves all
    //    7 paired 6–23 GHz P2P links at true 3D ground+mast elevation (Mt Lofty 822m!)
    //    and draws compact relay junction pips at all P2P endpoints even when Cell Towers is OFF.
    if (active[RF_LAYER_IDS.MICROWAVE] && transmittersData) {
      const chips = activeChips[RF_LAYER_IDS.MICROWAVE];
      const allSites = Array.isArray(transmittersData.transmitters)
        ? transmittersData.transmitters
        : [];
      const siteById = new Map();
      const siteByName = new Map();
      const siteByCoord = new Map();
      for (let i = 0; i < allSites.length; i += 1) {
        const s = allSites[i];
        if (s?.id) siteById.set(s.id, s);
        if (s?.siteName) siteByName.set(String(s.siteName).toLowerCase(), s);
        if (Number.isFinite(s?.lat) && Number.isFinite(s?.lon)) {
          siteByCoord.set(`${s.lat.toFixed(3)},${s.lon.toFixed(3)}`, s);
        }
      }

      if (chips.has('p2p-beams')) {
        const links = Array.isArray(transmittersData.p2pMicrowaveLinks)
          ? transmittersData.p2pMicrowaveLinks
          : [];
        const relayPipCoords = new Set();
        const addRelayPip = (
          siteLabel,
          lat,
          lon,
          groundElevM,
          mastHeightM,
          linkRef,
        ) => {
          const coordKey = `${lat.toFixed(3)},${lon.toFixed(3)}`;
          if (relayPipCoords.has(coordKey)) return;
          relayPipCoords.add(coordKey);
          const totalAslM = groundElevM + mastHeightM;
          towers.push({
            id: `rf-relay-${coordKey.replace(/[^0-9a-z-]/gi, '_')}`,
            category: 'p2p_relay',
            isRelayPip: true,
            lat,
            lon,
            groundElevM,
            mastHeightM,
            altM: totalAslM,
            drawMastStem: true,
            entityMaxCameraAltM: 650_000,
            color: '#c084fc',
            size: 6,
            name: `${siteLabel} · P2P Relay (${totalAslM} m ASL)`,
            label: '',
            inspect: {
              layerId: RF_LAYER_IDS.MICROWAVE,
              category: 'P2P MICROWAVE RELAY',
              provenance: 'ACMA_RRL',
              // i18n-ignore: O.L.I.V. telemetry dossier title
              title: `${siteLabel} · Microwave Relay Mast`,
              lat,
              lon,
              altM: totalAslM,
              color: '#c084fc',
              metrics: [
                { k: 'Ground Elev', v: `${groundElevM} m ASL` },
                { k: 'Mast Height', v: `${mastHeightM} m AGL` },
                { k: 'Masthead ASL', v: `${totalAslM} m ASL` },
                {
                  k: 'Sample Link',
                  v: `${linkRef.frequencyMHz ? `${(linkRef.frequencyMHz / 1000).toFixed(2)} GHz` : 'P2P'}`,
                },
                { k: 'Licence No', v: linkRef.licenceNo || '--' },
                { k: 'Licensee', v: linkRef.licensee || 'ACMA RRL' },
              ],
              rawText: `ACMA P2P Relay Endpoint ${siteLabel} (${groundElevM}m ground + ${mastHeightM}m mast = ${totalAslM}m ASL) · Licence ${linkRef.licenceNo || '--'}`,
            },
          });
        };

        for (let i = 0; i < links.length; i += 1) {
          const l = links[i];
          const fromSite =
            (l.fromSiteId && siteById.get(l.fromSiteId)) ||
            (l.fromSite && siteByName.get(String(l.fromSite).toLowerCase())) ||
            (Number.isFinite(l.fromLat) && Number.isFinite(l.fromLon)
              ? siteByCoord.get(
                  `${l.fromLat.toFixed(3)},${l.fromLon.toFixed(3)}`,
                )
              : null) ||
            null;
          const toSite =
            (l.toSiteId && siteById.get(l.toSiteId)) ||
            (l.toSite && siteByName.get(String(l.toSite).toLowerCase())) ||
            (Number.isFinite(l.toLat) && Number.isFinite(l.toLon)
              ? siteByCoord.get(`${l.toLat.toFixed(3)},${l.toLon.toFixed(3)}`)
              : null) ||
            null;
          const fromLat = Number(l.fromLat ?? fromSite?.lat);
          const fromLon = Number(l.fromLon ?? fromSite?.lon);
          const toLat = Number(l.toLat ?? toSite?.lat);
          const toLon = Number(l.toLon ?? toSite?.lon);
          if (
            !Number.isFinite(fromLat) ||
            !Number.isFinite(fromLon) ||
            !Number.isFinite(toLat) ||
            !Number.isFinite(toLon)
          ) {
            continue;
          }
          const fromGroundM = Number(
            l.fromGroundElevM ?? fromSite?.groundElevM ?? 20,
          );
          const fromMastM = Number(
            l.fromMastHeightM ??
              fromSite?.mastHeightM ??
              fromSite?.heightM ??
              36,
          );
          const toGroundM = Number(
            l.toGroundElevM ?? toSite?.groundElevM ?? 20,
          );
          const toMastM = Number(
            l.toMastHeightM ?? toSite?.mastHeightM ?? toSite?.heightM ?? 36,
          );
          const fromAltM = fromGroundM + fromMastM;
          const toAltM = toGroundM + toMastM;
          const freqGhz = l.frequencyMHz
            ? `${(l.frequencyMHz / 1000).toFixed(2)} GHz`
            : 'P2P';
          addRelayPip(
            l.fromSite || 'Relay A',
            fromLat,
            fromLon,
            fromGroundM,
            fromMastM,
            l,
          );
          addRelayPip(
            l.toSite || 'Relay B',
            toLat,
            toLon,
            toGroundM,
            toMastM,
            l,
          );
          beams.push({
            id: `rf-p2p-${l.id}`,
            label: `${l.fromSite || 'A'} -> ${l.toSite || 'B'} (${freqGhz})`,
            fromLat,
            fromLon,
            fromGroundElevM: fromGroundM,
            fromMastHeightM: fromMastM,
            fromAltM,
            toLat,
            toLon,
            toGroundElevM: toGroundM,
            toMastHeightM: toMastM,
            toAltM,
            peakAltM: 22,
            color: '#c084fc',
            width: 2.3,
            inspect: {
              layerId: RF_LAYER_IDS.MICROWAVE,
              category: 'ACMA P2P MICROWAVE LINK',
              provenance: 'ACMA_RRL',
              title: `${l.fromSite || 'A'} -> ${l.toSite || 'B'}`,
              lat: (fromLat + toLat) * 0.5,
              lon: (fromLon + toLon) * 0.5,
              altM: Math.round((fromAltM + toAltM) * 0.5),
              color: '#c084fc',
              metrics: [
                { k: 'Frequency', v: freqGhz },
                { k: 'Bandwidth', v: `${l.bandwidthMHz || '--'} MHz` },
                { k: 'Path Distance', v: `${l.linkDistKm || '--'} km` },
                { k: 'Azimuth', v: `${l.azimuthDeg ?? '--'}°` },
                {
                  k: 'Endpoint Elev',
                  v: `${fromAltM} m -> ${toAltM} m ASL`,
                },
                { k: 'Licence No', v: l.licenceNo || '--' },
                { k: 'Licensee', v: l.licensee || 'ACMA RRL' },
              ],
              rawText: `ACMA P2P ${l.licenceNo || l.id} (${l.licensee || '--'}) · ${l.fromSite} (${fromAltM}m ASL) -> ${l.toSite} (${toAltM}m ASL) · ${l.frequencyMHz} MHz / ${l.bandwidthMHz} MHz BW`,
            },
          });
        }
      }
      for (let i = 0; i < allSites.length; i += 1) {
        const tx = allSites[i];
        const groundElevM = Number(tx.groundElevM) || 0;
        const mastHeightM = Number(tx.mastHeightM ?? tx.heightM) || 46;
        const totalAslM = groundElevM + mastHeightM;
        if (tx.category === 'sagrn' && chips.has('sagrn-400m')) {
          const lbl = formatRfTowerLabel(tx);
          towers.push({
            id: `rf-sagrn-${tx.id}`,
            category: 'sagrn',
            lat: tx.lat,
            lon: tx.lon,
            groundElevM,
            mastHeightM,
            altM: totalAslM,
            drawMastStem: true,
            useCanvasPill: true,
            entityMaxCameraAltM: 650_000,
            color: '#34d399',
            size: 8,
            name: lbl,
            label: lbl,
            labelMaxCameraAltM: 22_000,
            labelMaxDistM: 42_000,
            inspect: makeTxInspect(tx, 'SAGRN 400 MHZ TRUNK', '#34d399'),
          });
        } else if (
          tx.category === 'broadcast' &&
          chips.has('broadcast-radar')
        ) {
          const lbl = formatRfTowerLabel(tx);
          const isRadarPin =
            tx.carrier === 'BoM Radar' ||
            /radar/i.test(String(tx.siteName || ''));
          towers.push({
            id: `rf-bcast-${tx.id}`,
            category: 'broadcast',
            lat: tx.lat,
            lon: tx.lon,
            groundElevM,
            mastHeightM,
            altM: totalAslM,
            drawMastStem: true,
            useCanvasPill: true,
            entityMaxCameraAltM: 650_000,
            color: '#f97316',
            size: 9,
            name: lbl,
            label: lbl,
            isRadarPin,
            labelMaxCameraAltM: 24_000,
            labelMaxDistM: 48_000,
            inspect: makeTxInspect(
              tx,
              isRadarPin ? 'BOM S-BAND RADAR' : 'BROADCAST / SAGRN MAST',
              '#f97316',
            ),
          });
        }
      }
    }

    // 3. WSPR HF Ionospheric Skip Beams -> dedicated 48-pt shortest-arc slerp `skipArcs`
    //    (ArcType.NONE, top-40 SNR cap, 0.36 alpha, smooth fade below 85 km)
    if (active[RF_LAYER_IDS.WSPR] && ionosphereData?.wspr?.paths) {
      const chips = activeChips[RF_LAYER_IDS.WSPR];
      const filtered = [];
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
        filtered.push(p);
      }
      filtered.sort(
        (a, b) =>
          (Number.isFinite(Number(b.snrDb)) ? Number(b.snrDb) : -99) -
          (Number.isFinite(Number(a.snrDb)) ? Number(a.snrDb) : -99),
      );
      const top40 = filtered.slice(0, 40);
      for (let i = 0; i < top40.length; i += 1) {
        const p = top40[i];
        const bandMHz = Number(p.bandMHz) || 14;
        const col =
          bandMHz >= 21 ? '#fbbf24' : bandMHz >= 14 ? '#00e5ff' : '#34d399';
        skipArcs.push({
          id: `rf-wspr-${p.id}`,
          // i18n-ignore: WSPR HF telemetry callsign/SNR label
          label: `${p.txSign || 'TX'} -> ${p.rxSign || 'RX'} (${p.band || 'HF'}, ${p.snrDb ?? '--'} dB)`,
          txLat: p.txLat,
          txLon: p.txLon,
          rxLat: p.rxLat,
          rxLon: p.rxLon,
          peakAltM: 280_000,
          alpha: 0.36,
          color: col,
          width: 1.7,
          inspect: {
            layerId: RF_LAYER_IDS.WSPR,
            category: 'WSPR HF SKIP ARC',
            provenance: ionosphereData.wspr?.provenance || 'LIVE_REMOTE_200',
            title: `${p.txSign || 'TX'} -> ${p.rxSign || 'RX'} (${p.band || 'HF'})`,
            lat: (p.txLat + p.rxLat) * 0.5,
            lon: (p.txLon + p.rxLon) * 0.5,
            altM: 280_000,
            color: col,
            metrics: [
              {
                k: 'Frequency',
                v: `${p.frequencyMHz ?? '--'} MHz (${p.band || 'HF'})`,
              },
              { k: 'SNR', v: `${p.snrDb ?? '--'} dB` },
              { k: 'TX Power', v: `${p.powerDbm ?? '--'} dBm` },
              { k: 'Path Distance', v: `${p.distanceKm ?? '--'} km` },
              { k: 'Azimuth', v: `${p.azimuthDeg ?? '--'}°` },
              {
                k: 'Grids',
                v: `${p.txLoc || '--'} -> ${p.rxLoc || '--'}`,
              },
            ],
            rawText: `WSPR ${p.time || 'Live'} · TX ${p.txSign} (${p.txLoc}) -> RX ${p.rxSign} (${p.rxLoc}) · ${p.frequencyMHz} MHz · ${p.powerDbm} dBm · SNR ${p.snrDb} dB · ${p.distanceKm} km`,
          },
        });
      }
    }

    // 4. Handset / SDR Link & Schumann ELF -> Full 3-Sublayer Render:
    //    (a) 3D Fresnel LOS RSRP Beams + Full Untruncated Mallala Handset Lock Pill,
    //    (b) All ~60 Global Tappable GIRO Ionosonde Stations worldwide (<4500km AU ref),
    //    (c) 3 Global Tropical Schumann ELF Lightning Chimneys at 65 km D-region height + Cumiana
    if (active[RF_LAYER_IDS.HANDSET_ELF]) {
      const chips = activeChips[RF_LAYER_IDS.HANDSET_ELF];
      if (chips.has('handset-beam') && handsetTelemetry?.beams?.length) {
        const sc = handsetTelemetry.servingCell;
        const handsetGroundM = Number(handsetTelemetry.groundElevM) || 42;
        const handsetPillText = sc
          ? `Mallala 5G/4G Lock · ${sc.carrier || 'Telstra'} ${sc.band || 'n78'} ${sc.rsrpDbm ?? -82} dBm`
          : `${handsetTelemetry.deviceLabel || 'Mallala 5G/4G Lock'}`;
        towers.push({
          id: 'rf-handset-origin',
          category: 'handset',
          lat: handsetTelemetry.lat,
          lon: handsetTelemetry.lon,
          groundElevM: handsetGroundM,
          mastHeightM: 1.8,
          altM: handsetGroundM + 1.8,
          drawMastStem: false,
          useCanvasPill: true,
          pillForeground: true,
          color: '#10b981',
          size: 9,
          name: handsetPillText,
          label: handsetPillText,
          labelMaxCameraAltM: 120_000,
          labelMaxDistM: 160_000,
          priority: 14,
          inspect: {
            layerId: RF_LAYER_IDS.HANDSET_ELF,
            category: '3GPP HANDSET RF LOCK',
            provenance: 'LIVE_HANDSET_3GPP',
            title: handsetPillText,
            lat: handsetTelemetry.lat,
            lon: handsetTelemetry.lon,
            altM: Math.round(handsetGroundM + 1.8),
            color: '#10b981',
            metrics: [
              {
                k: 'Device',
                v: handsetTelemetry.deviceLabel || 'S26 Ultra',
              },
              {
                k: 'Serving Cell',
                v: sc ? `${sc.carrier} ${sc.rat} ${sc.band}` : '--',
              },
              {
                k: 'Frequency',
                v: sc?.freqMHz ? `${sc.freqMHz} MHz` : '--',
              },
              {
                k: 'RSRP / SINR',
                v: sc ? `${sc.rsrpDbm} dBm / ${sc.sinrDb ?? '--'} dB` : '--',
              },
              {
                k: 'Serving Site',
                v: sc?.matchedTower?.siteName || 'ACMA RRL Match',
              },
              {
                k: 'Active Beams',
                v: String(handsetTelemetry.beams.length),
              },
            ],
            rawText: `3GPP Handset Lock at ${handsetTelemetry.lat}, ${handsetTelemetry.lon} · ${handsetPillText} · Serving ${sc?.matchedTower?.siteName || '--'} (${sc?.matchedTower?.distanceKm ?? '--'} km)`,
          },
        });
        for (let i = 0; i < handsetTelemetry.beams.length; i += 1) {
          const b = handsetTelemetry.beams[i];
          const fromGroundM = Number(b.fromGroundElevM) || handsetGroundM;
          const toGroundM = Number(b.toGroundElevM) || 42;
          const toMastM = Number(b.toMastHeightM) || 36;
          const beamLabel =
            // i18n-ignore: 3GPP handset carrier/band/RSRP telemetry label
            `${b.carrier || ''} ${b.band || ''} (${b.freqMHz ?? '--'} MHz, ${b.rsrpDbm ?? '--'} dBm)`.trim();
          handsetBeams.push({
            id: `rf-handset-${b.id}`,
            label: beamLabel,
            fromLat: b.fromLat,
            fromLon: b.fromLon,
            fromGroundElevM: fromGroundM,
            fromAltM: fromGroundM + 1.8,
            toLat: b.toLat,
            toLon: b.toLon,
            toGroundElevM: toGroundM,
            toMastHeightM: toMastM,
            towerAltM: toGroundM + toMastM,
            serving: b.role === 'SERVING',
            // Subtle realistic 3D Fresnel clearance (+8..18m), zero sky-high mortar arcs
            peakAltM: b.role === 'SERVING' ? 14 : 10,
            color: b.color || '#10b981',
            width: b.role === 'SERVING' ? 3.0 : 1.8,
            inspect: {
              layerId: RF_LAYER_IDS.HANDSET_ELF,
              category:
                b.role === 'SERVING'
                  ? '3GPP SERVING FRESNEL BEAM'
                  : '3GPP NEIGHBOR FRESNEL BEAM',
              provenance: 'LIVE_HANDSET_3GPP',
              title: `${beamLabel} -> ${b.siteName || 'ACMA Tower'}`,
              lat: (b.fromLat + b.toLat) * 0.5,
              lon: (b.fromLon + b.toLon) * 0.5,
              altM: Math.round((fromGroundM + 1.8 + toGroundM + toMastM) * 0.5),
              color: b.color || '#10b981',
              metrics: [
                { k: 'Role', v: b.role || 'SERVING' },
                {
                  k: 'Carrier / Band',
                  v: `${b.carrier || '--'} ${b.band || '--'}`,
                },
                { k: 'Frequency', v: `${b.freqMHz ?? '--'} MHz` },
                { k: 'RSRP', v: `${b.rsrpDbm ?? '--'} dBm` },
                { k: 'Target Mast', v: b.siteName || 'ACMA Site' },
                {
                  k: 'Masthead Elev',
                  v: `${toGroundM + toMastM} m ASL`,
                },
              ],
              rawText: `3GPP Fresnel LOS Beam (${b.role}) · ${beamLabel} -> ${b.siteName || '--'}`,
            },
          });
        }
      }
      if (chips.has('giro-ionosphere') && ionosphereData?.giro) {
        const rawStations =
          Array.isArray(ionosphereData.giro.stations) &&
          ionosphereData.giro.stations.length > 0
            ? ionosphereData.giro.stations
            : ionosphereData.giro.nearestStation
              ? [ionosphereData.giro.nearestStation]
              : [];
        const refCode = ionosphereData.giro.nearestStation?.code || null;
        for (let i = 0; i < rawStations.length && i < 96; i += 1) {
          const g = rawStations[i];
          if (
            !Number.isFinite(Number(g?.lat)) ||
            !Number.isFinite(Number(g?.lon))
          ) {
            continue;
          }
          const shortName =
            g.shortName ||
            String(g.name || '')
              .split(/[,/]/)[0]
              .trim();
          const fof2Str = Number.isFinite(Number(g.fof2MHz))
            ? Number(g.fof2MHz).toFixed(1)
            : '--';
          const lbl =
            g.displayLabel ||
            `${g.code} ${shortName} · foF2 ${fof2Str} MHz`.trim();
          const isRef = Boolean(refCode && g.code === refCode);
          ionosondes.push({
            id: `rf-giro-${g.code}`,
            code: g.code,
            lat: g.lat,
            lon: g.lon,
            isReference: isRef,
            useCanvasPill: true,
            priority: isRef ? 15 : 8,
            // i18n-ignore: GIRO ionosonde foF2 telemetry label
            label: lbl,
            inspect: {
              layerId: RF_LAYER_IDS.HANDSET_ELF,
              category: 'GIRO IONOSONDE',
              provenance: ionosphereData.giro?.provenance || 'LIVE_REMOTE_200',
              title: `${g.code} ${g.name || shortName}`,
              lat: g.lat,
              lon: g.lon,
              altM: (Number(g.hmf2Km) || 295) * 1000,
              color: isRef ? '#00E5FF' : '#38BDF8',
              metrics: [
                { k: 'URSI Code', v: g.code },
                { k: 'foF2 Critical', v: `${fof2Str} MHz` },
                { k: 'MUF(3000)F2', v: `${g.mufdMHz ?? '--'} MHz` },
                {
                  k: 'hmF2 Peak Height',
                  v: g.hmf2Km ? `${g.hmf2Km} km` : '~295 km',
                },
                {
                  k: 'Confidence (CS)',
                  v:
                    g.confidence !== null && g.confidence !== undefined
                      ? String(g.confidence)
                      : 'ASWFC',
                },
                {
                  k: 'Distance',
                  v: Number.isFinite(Number(g.distanceKm))
                    ? `${g.distanceKm} km`
                    : '--',
                },
                {
                  k: 'Observed UTC',
                  v: g.time ? String(g.time).slice(0, 19) : 'Live',
                },
              ],
              rawText: `KC2G GIRO ${g.code} (${g.name || shortName}) · foF2 ${fof2Str} MHz · MUF(3000) ${g.mufdMHz ?? '--'} MHz · CS ${g.confidence ?? 'null'} · ${g.time || ''}`,
            },
          });
        }
      }
      if (chips.has('schumann-elf')) {
        const chList =
          Array.isArray(ionosphereData?.schumann?.chimneys) &&
          ionosphereData.schumann.chimneys.length > 0
            ? ionosphereData.schumann.chimneys
            : DEFAULT_SCHUMANN_CHIMNEYS;
        const modes = ionosphereData?.schumann?.modesHz || {
          f1: 7.83,
          f2: 14.3,
          f3: 20.8,
          f4: 27.3,
        };
        for (let i = 0; i < chList.length; i += 1) {
          const ch = chList[i];
          const isObservatory = ch.kind === 'observatory';
          schumannChimneys.push({
            id: ch.id || `elf-${i}`,
            name: ch.name,
            label: ch.label || ch.name,
            lat: ch.lat,
            lon: ch.lon,
            // Render Schumann wave rings at 65 km D-region lower-ionosphere cavity height
            altitudeM: 65_000,
            radiusM: ch.radiusM || 680_000,
            ringCount: isObservatory ? 2 : 3,
            color: ch.color || '#a78bfa',
            useCanvasPill: true,
            inspect: {
              layerId: RF_LAYER_IDS.HANDSET_ELF,
              category: isObservatory
                ? 'SCHUMANN ELF OBSERVATORY'
                : 'SCHUMANN 7.83 HZ CHIMNEY',
              provenance:
                ionosphereData?.schumann?.cumiana?.provenance ||
                'REFERENCE_BASELINE',
              // i18n-ignore: O.L.I.V. telemetry dossier title
              title: ch.name || 'Schumann ELF Cavity',
              lat: ch.lat,
              lon: ch.lon,
              altM: 65_000,
              color: ch.color || '#a78bfa',
              metrics: [
                { k: 'Cavity Layer', v: '65 km D-Region Ionosphere' },
                { k: 'F1 Fundamental', v: `${modes.f1} Hz` },
                {
                  k: 'F2 / F3 / F4',
                  v: `${modes.f2} / ${modes.f3} / ${modes.f4} Hz`,
                },
                {
                  k: 'Activity Index',
                  v: ch.activityIndex != null ? String(ch.activityIndex) : '--',
                },
                {
                  k: 'Peak UTC',
                  v:
                    ch.peakUtcHour != null
                      ? `${ch.peakUtcHour}:00 UTC`
                      : 'Continuous',
                },
                { k: 'AC Mains Guard', v: '50 Hz AU Notch Active' },
              ],
              rawText: `${ch.name} · Earth-Ionosphere waveguide (65 km D-region) · F1 ${modes.f1} Hz · Dominant: ${ionosphereData?.schumann?.dominantChimney || 'Tropical Chimneys'}`,
            },
          });
        }
      }
    }

    return {
      towers,
      beams,
      skipArcs,
      handsetBeams,
      ionosondes,
      schumannChimneys,
    };
  }

  function renderRfOverlay() {
    const bridge = getBridge();
    if (!bridge?.syncRfSpectrumOverlay) return;
    if (!anyActive()) {
      bridge.clearRfSpectrumOverlay?.();
      return;
    }
    bridge.syncRfSpectrumOverlay(buildRfOverlayPayload());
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
      const giroLabel = giro
        ? giro.displayLabel ||
          `${giro.code} ${giro.shortName || giro.name || ''} · foF2 ${giro.fof2MHz} MHz`
        : 'Pending';
      // i18n-ignore: O.L.I.V. RF ionosphere and Schumann ELF status readout
      statusBox.innerHTML = `
        <div class="oliv-rf-grid">
          <div class="oliv-rf-kv">
            <span class="oliv-rf-k">GIRO Ionosonde</span>
            <span class="oliv-rf-v">${escapeHtml(giroLabel)}</span>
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

  let lastIonosphereQuery = { lat: -34.437, lon: 138.513 };

  async function refreshIonosphere({ lat, lon } = {}) {
    try {
      const cam = getBridge()?.getCameraView?.();
      const qLat = Number.isFinite(Number(lat))
        ? Number(lat)
        : Number.isFinite(Number(cam?.lat))
          ? Number(cam.lat)
          : -34.437;
      const qLon = Number.isFinite(Number(lon))
        ? Number(lon)
        : Number.isFinite(Number(cam?.lon))
          ? Number(cam.lon)
          : 138.513;
      lastIonosphereQuery = { lat: qLat, lon: qLon };
      const resp = await fetch(
        `/api/oliv/rf/ionosphere?lat=${qLat.toFixed(3)}&lon=${qLon.toFixed(3)}`,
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
        const nearest = ionosphereData.giro?.nearestStation;
        updateMenuBadge(
          RF_LAYER_IDS.HANDSET_ELF,
          (handsetTelemetry?.beams?.length || 0) +
            (ionosphereData.giro?.activeCount || 0) +
            (ionosphereData.schumann?.chimneys?.length || 4),
          // i18n-ignore: GIRO & Schumann readout subtitle
          `${nearest?.code || 'GIRO'} foF2 ${nearest?.fof2MHz ?? '--'}MHz · ELF ${ionosphereData.schumann?.modesHz?.f1 ?? 7.83}Hz`,
        );
      }
    } catch {
      /* non-fatal */
    }
    renderDrawerContent();
    return ionosphereData;
  }

  async function fetchStoredHandsetTelemetry() {
    try {
      const resp = await fetch('/api/oliv/rf/cell-telemetry', {
        credentials: 'same-origin',
      });
      if (resp.ok) {
        const json = await resp.json();
        if (json?.hasTelemetry && json?.telemetry) {
          handsetTelemetry = json.telemetry;
        }
      }
    } catch {
      /* non-fatal */
    }
    return handsetTelemetry;
  }

  async function hydrateMallalaHandsetTelemetry() {
    try {
      const resp = await fetch('/api/oliv/rf/cell-telemetry', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lat: -34.4385,
          lon: 138.5117,
          groundElevM: 42,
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
      }
    } catch {
      /* non-fatal */
    }
    return handsetTelemetry;
  }

  async function simulateMallalaHandsetLock({ enableInfra = false } = {}) {
    await hydrateMallalaHandsetTelemetry();
    active[RF_LAYER_IDS.HANDSET_ELF] = true;
    if (enableInfra) {
      active[RF_LAYER_IDS.CELL] = true;
      active[RF_LAYER_IDS.MICROWAVE] = true;
      await ensureTransmitters();
    }
    await refreshIonosphere();
    updateMenuBadge(
      RF_LAYER_IDS.HANDSET_ELF,
      (handsetTelemetry?.beams?.length || 0) +
        (ionosphereData?.giro?.activeCount || 0) +
        (ionosphereData?.schumann?.chimneys?.length || 4),
    );
    renderRfOverlay();
    renderDrawerContent();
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
        void simulateMallalaHandsetLock({ enableInfra: false });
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
    await Promise.all([
      ensureTransmitters(),
      refreshIonosphere(),
      handsetTelemetry
        ? Promise.resolve(handsetTelemetry)
        : fetchStoredHandsetTelemetry(),
    ]);
    if (!handsetTelemetry) {
      await hydrateMallalaHandsetTelemetry();
    }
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

  async function setLayerEnabled(rawLayerId, enabled, { chips } = {}) {
    const layerId = normalizeRfLayerId(rawLayerId);
    if (!(layerId in active)) return false;
    active[layerId] = Boolean(enabled);
    if (Array.isArray(chips)) {
      activeChips[layerId] = new Set(chips);
    }
    if (active[layerId]) {
      if (layerId === RF_LAYER_IDS.CELL || layerId === RF_LAYER_IDS.MICROWAVE) {
        await ensureTransmitters();
      } else if (layerId === RF_LAYER_IDS.HANDSET_ELF) {
        // Auto-hydrate all 3 sublayers (Mallala 3GPP RSRP beams + live AU GIRO + 3 Schumann chimneys)
        await Promise.all([
          handsetTelemetry
            ? Promise.resolve(handsetTelemetry)
            : fetchStoredHandsetTelemetry().then(
                (t) => t || hydrateMallalaHandsetTelemetry(),
              ),
          refreshIonosphere(),
        ]);
      } else {
        await refreshIonosphere();
      }
    }
    renderRfOverlay();
    renderDrawerContent();
    syncPollingLoop();
    return active[layerId];
  }

  function setChipFilter(rawLayerId, chipId, enabled) {
    const layerId = normalizeRfLayerId(rawLayerId);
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

  const onCameraMoveEnd = (ev) => {
    if (!active[RF_LAYER_IDS.HANDSET_ELF] || document.hidden) return;
    const lat = Number(ev?.detail?.lat);
    const lon = Number(ev?.detail?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    if (
      Math.abs(lat - lastIonosphereQuery.lat) >= 6 ||
      Math.abs(lon - lastIonosphereQuery.lon) >= 6
    ) {
      void refreshIonosphere({ lat, lon }).then(() => renderRfOverlay());
    }
  };
  window.addEventListener('oliv:camera-move-end', onCameraMoveEnd);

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
    buildRfOverlayPayload,
    computeWsprSlerpArcCoords,
    formatRfTowerLabel,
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
      window.removeEventListener('oliv:camera-move-end', onCameraMoveEnd);
      closeDrawer();
      getBridge()?.clearRfSpectrumOverlay?.();
    },
  };

  window.olivRfSpectrum = api;
  window.olivRfSpectrumLayer = api;
  return api;
}
