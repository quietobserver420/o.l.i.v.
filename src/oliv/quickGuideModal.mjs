/**
 * Phase 3B.4 — Sticky-Header 3-Tier Operator Field Manual & 6 Live 1-Tap Demos
 * (`src/oliv/quickGuideModal.mjs`).
 *
 * Pure browser ES module (`0x0` closed-boot DOM footprint, zero cold-boot network
 * traffic, zero Node/server/Cesium/JSON imports, zero emojis/pictographs,
 * integrated with `window.__olivCloseCompetingDrawers`).
 *
 * Pins a sticky top bar (`position: sticky; top: 0; z-index: 6; background: #0b1017;`)
 * holding the title, `Close` button, and all 8 section pills (`Overview`,
 * `Chronos Studio`, `4D Scrubber`, `Anomaly Hunter`, `4D Black-Box`,
 * `Ontology Graph`, `RF & Ionosphere`, `Layers & Weather`) so controls stay
 * reachable at any scroll depth on `390x844` and `1440x900`.
 */

import { createOlivNode } from './domKit.mjs';

const QUICK_GUIDE_SYMBOL = Symbol.for('oliv.quickGuideModalInstalled');
const STYLE_ID = 'oliv-quick-guide-style';
const MODAL_ID = 'oliv-quick-guide-modal';

const TIER_LABELS = Object.freeze({
  HOW: '1 · HOW IT WORKS (PLAIN-ENGLISH MECHANICS & EQUATIONS)',
  PLAYBOOK: '2 · STEP-BY-STEP OPERATOR PLAYBOOK (1 → 2 → 3 → 4)',
  SIGNAL: '3 · SIGNAL VS. NOISE INTERPRETATION KEY',
});

const GUIDE_STYLES = `
#oliv-quick-guide-modal[hidden] {
  display: none !important;
  width: 0 !important;
  height: 0 !important;
}
#oliv-quick-guide-modal {
  position: fixed;
  right: 14px;
  bottom: 20px;
  z-index: 1320;
  width: min(560px, calc(100vw - 24px));
  max-height: min(86vh, 760px);
  display: flex;
  flex-direction: column;
  gap: 0;
  padding: 0 13px 16px;
  border-radius: 14px;
  border: 1px solid rgba(212, 175, 55, 0.48);
  background: #0b1017;
  color: #e2e8f0;
  font: 500 11.5px/1.44 var(--font-mono, ui-monospace, monospace);
  box-shadow: 0 20px 52px rgba(0, 0, 0, 0.78);
  box-sizing: border-box;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
}
@media (max-width: 767.98px) {
  #oliv-quick-guide-modal {
    left: 10px;
    right: 10px;
    bottom: 60px;
    width: auto;
    max-height: calc(100dvh - 156px);
    overflow-y: auto;
    padding: 0 11px 18px;
    overscroll-behavior: contain;
  }
}
.oliv-qg-sticky-bar {
  position: sticky;
  top: 0;
  z-index: 6;
  background: #0b1017;
  padding: 12px 0 9px;
  margin-bottom: 10px;
  border-bottom: 1px solid rgba(212, 175, 55, 0.34);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.oliv-qg-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.oliv-qg-kicker {
  font-size: 9px;
  letter-spacing: 0.11em;
  color: #d4af37;
  text-transform: uppercase;
}
.oliv-qg-title {
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: #f8fafc;
}
.oliv-qg-btn {
  border-radius: 7px;
  border: 1px solid rgba(0, 229, 255, 0.36);
  background: rgba(12, 22, 38, 0.94);
  color: #e2e8f0;
  font: 700 10px/1.2 var(--font-mono, ui-monospace, monospace);
  padding: 6px 10px;
  cursor: pointer;
  flex: 0 0 auto;
}
.oliv-qg-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
.oliv-qg-tab {
  border-radius: 999px;
  border: 1px solid rgba(148, 163, 184, 0.32);
  background: rgba(15, 23, 42, 0.84);
  color: #cbd5e1;
  font: 700 9.5px/1.15 var(--font-mono, ui-monospace, monospace);
  padding: 5px 8.5px;
  cursor: pointer;
}
.oliv-qg-tab[aria-pressed='true'] {
  border-color: #00e5ff;
  background: rgba(0, 229, 255, 0.18);
  color: #f8fafc;
}
.oliv-qg-content {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.oliv-qg-presets[hidden] {
  display: none !important;
}
.oliv-qg-presets {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 9px 10px;
  border-radius: 10px;
  border: 1px solid rgba(0, 229, 255, 0.3);
  background: rgba(10, 18, 32, 0.9);
}
.oliv-qg-section-label {
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: #d4af37;
  text-transform: uppercase;
}
.oliv-qg-preset-btn {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  text-align: left;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid rgba(0, 229, 255, 0.32);
  background: linear-gradient(135deg, rgba(12, 24, 42, 0.94), rgba(0, 229, 255, 0.1));
  color: #f8fafc;
  font: 700 10.5px/1.28 var(--font-mono, ui-monospace, monospace);
  cursor: pointer;
  box-sizing: border-box;
}
.oliv-qg-preset-btn span:last-child {
  flex: none;
  color: #00e5ff;
  font-size: 9.5px;
}
.oliv-qg-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.oliv-qg-card {
  border-radius: 9px;
  border: 1px solid rgba(148, 163, 184, 0.22);
  background: rgba(15, 23, 42, 0.76);
  padding: 9px 10px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.oliv-qg-tier-tag {
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: #d4af37;
  text-transform: uppercase;
}
.oliv-qg-card h4 {
  margin: 0;
  font-size: 11px;
  font-weight: 700;
  color: #00e5ff;
  letter-spacing: 0.03em;
}
.oliv-qg-card p {
  margin: 0;
  font-size: 10.5px;
  color: #cbd5e1;
  overflow-wrap: anywhere;
}
.oliv-qg-steps {
  margin: 2px 0 0;
  padding-left: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 10.5px;
  color: #dbe6f2;
}
.oliv-qg-badge-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
  gap: 6px;
}
.oliv-qg-badge-row {
  border-radius: 7px;
  border: 1px solid rgba(148, 163, 184, 0.2);
  background: rgba(8, 12, 20, 0.78);
  padding: 6px 8px;
  font-size: 10px;
}
.oliv-qg-badge-row strong {
  display: block;
  color: #fde68a;
  font-size: 9.5px;
  margin-bottom: 2px;
}
`;

const GUIDE_SECTIONS = Object.freeze({
  overview: {
    id: 'overview',
    tabLabel: 'Overview',
    howTitle: 'What O.L.I.V. Does & Epistemic Architecture', // i18n-ignore: Field Manual section title
    howBody:
      'O.L.I.V. combines live 3D geospatial OSINT (flights, full-hemisphere AIS ships, Adelaide Metro GTFS-RT, AEMO SA1 power grid, 0.1 Hz-6 GHz RF/ionosphere, BoM radar, Himawari/VIIRS clouds, METAR) with deterministic chronological math, an 82-node (10-catalog) H3 historical archive streamed via HTTP 206 PMTiles v3, a 13-feed geophysical anomaly hunter, 4D black-box replay, and a 6-class Object Ontology graph. Zero LLMs perform mental math: every projection runs deterministically.',
    playbook: [
      '1. Start from the live 3D globe or open DATA LAYERS to toggle individual movement, RF, weather, and archive overlays (all custom layers boot OFF for zero cold-boot network traffic).',
      '2. Tap the O.L.I.V. crest menu (O.L.I.V. SOVEREIGN COMMAND) to jump to Mallala HQ / SA Regional / Australia Orbit or launch Chronos Studio, RF & Ionosphere Monitor, Anomaly Hunter, and Ontology Graph.',
      '3. Right-click or long-press any point on Earth to run the 5-layer Omni-Probe vertical column slice (elevation, H3 Res-4/7, CSEP-532 stress, 50 km contacts, nearest infra, live METAR QNH).',
      '4. Pre-register falsifiable forward hypotheses into the SHA-256 Scriptorium (Tab 4) and grade outcomes honestly via Ville Martingale M_t.',
    ],
    signalKey:
      'Provenance & Statistical Guardrails: LIVE_REMOTE_200 = live upstream telemetry; CACHED_TTL = bounded TTL cache hit; REFERENCE_BASELINE = offline deterministic fallback. Require p <= 0.05 and |Z| >= 2.0 before treating a coincidence as signal; Ville M_t >= 20.0 validates persistent predictive edge while M_t <= 0.05 triggers auto-quarantine. Overland S-AIS ghost packets (> 5.5 km inland outside navigable rivers/harbours) are automatically quarantined out of /api/vessels into Anomaly Hunter.',
    badges: [
      [
        'LIVE_REMOTE_200',
        'Fresh verified response received directly from the upstream telemetry endpoint.',
      ],
      [
        'CACHED_TTL',
        'Recent live observation served within its bounded TTL cache window.',
      ],
      [
        'REFERENCE_BASELINE',
        'Deterministic fallback baseline used when an upstream network endpoint is offline or rate-limited.',
      ],
      [
        'VERIFIED_TELEMETRY',
        'Direct measured geophysical, maritime, aviation, RF, or seismic sensor reading.',
      ],
      [
        'VERIFIED_ARITHMETIC_IDENTITY',
        "Exact closed-form mathematical computation (H3 cell index, J2000 GMST, palindromic mirror T'=2E-T).",
      ],
      [
        'EXPERIMENTAL_OPT_IN',
        'Forward hypothesis logged to the SHA-256 Scriptorium for statistical Ville M_t grading.',
      ],
    ],
  },
  chronos: {
    id: 'chronos',
    tabLabel: 'Chronos Studio',
    howTitle:
      'Ophis v12 Forward Engine, 8 Production Engines & SHA-256 Scriptorium', // i18n-ignore: Field Manual section title
    howBody:
      'Tab 1 executes exact Ophis v12 constants (OPH_PI=3.14, OPH_PHI=1.61803398875, OPH_CRV=5.08, OPH_HEP=7.01) across ISO Day mode or "1d = 1yr Historical Scale" with Formula Provenance on every Z-card and strictly canonical 63 Holoflective pairs (MSRF-631 reversals separated). Tab 2 runs 181-Club Sports (ENG_01..ENG_06) fixture calibration, venue solar alignment, and CLV tracking. Tab 3 runs Seismic & G2+ Radar + Hurst Weekly DCA (ENG_07..ENG_08) for CSEP-532 plate-boundary stress, Bartels 27d space weather, and bullion regimes. Tab 4 runs WebCrypto SHA-256 pre-registration with permanent post-resolution locking.',
    playbook: [
      '1. In Tab 1, enter 2-3 X-dates (never exceed 3 X-dates to prevent combinatorial saturation) or tap a preset like Phoenix 1764-1908 Year Scale.',
      '2. Inspect the Z-Horizon Filter (After Latest X default, Future Only >= current year, or All) and verify the Formula Provenance pair (X1 -> X2, Y) on each Z-card.',
      '3. Switch to Tab 2 (181-Club Sports) or Tab 3 (Seismic CSEP-532 + G2+ Bartels + Hurst DCA) to inspect live deterministic engine outputs.',
      '4. Lock falsifiable projections into Tab 4 Scriptorium with a kill criterion (e.g. Auto-quarantine if Ville M_t <= 0.05) and grade HIT/MISS/VOID after expiry.',
    ],
    signalKey:
      'Signal vs. Noise: Monte Carlo Null-Hypothesis Saturation Guard scores Signal / (Noise + 1). Treat raw date overlaps without permutation p <= 0.05 as noise. In Tab 4, Ville M_t >= 20.0 (equivalent to p <= 0.05 anytime-valid e-value) indicates sustained edge; M_t <= 0.05 flags null-hypothesis failure and auto-quarantines the rule.',
  },
  scrubber: {
    id: 'scrubber',
    tabLabel: '4D Scrubber',
    howTitle:
      "Palindromic Mirror Engine (T' = 2E - T) & 13-Baktun Piecewise Clock", // i18n-ignore: Field Manual section title
    howBody:
      "The 4D Simulacrum Scrubber evaluates closed-form palindromic reflections T' = 2E - T across active Epicenters E (e.g. 1971 CE or 1656.5 CE) against the 82-node (10-catalog) H3 historical archive, alongside the Piecewise 13-Baktun remaining-years clock anchored to Oct 2046 (365.25d solar year).",
    playbook: [
      '1. Open 4D Scrubber from O.L.I.V. SOVEREIGN COMMAND or DATA LAYERS -> CHRONOS, SKY & ARCHIVES.',
      '2. Select active epicenters (e.g. 1971 and 1656.5) and scrub forward year T using the slider or -1y / +1y fine-step buttons.',
      '3. Inspect matched historical archive rows in the mirror list (e.g. Mount Pelee 1902 CE mirroring 2040 across E=1971) and note [HOLO] interval tags.',
      '4. Tap any match row to fly the 3D globe directly to its H3 node or open its 6-class Object Ontology constellation.',
    ],
    signalKey:
      "Signal vs. Noise: Mirror identities T' = 2E - T carry VERIFIED_ARITHMETIC_IDENTITY provenance for the math itself, while any physical recurrence claim remains EXPERIMENTAL_OPT_IN until validated against null-hypothesis base rates (p <= 0.05) across independent epochs.",
  },
  anomaly: {
    id: 'anomaly',
    tabLabel: 'Anomaly Hunter',
    howTitle:
      '13-Feed H3 Spatial Convergence, Barometric Neutron Correction & Live GMST', // i18n-ignore: Field Manual section title
    howBody:
      'Polls 13 planetary, atmospheric, seismic, RF, AIS, and space-weather feeds across 4 domains (D1 Rad/Bolide, D2 Strain/LOD, D3 RF/AIS, D4 Lunar/Gas), scoring spatial H3 cell convergence against a Monte Carlo Poisson null model. Feed #3 applies NMDB barometric pressure correction (-0.70%/hPa); Feed #4 merges OpenAQ v3 + keyless Open-Meteo SO2/AOD; Feed #11 queries GA FDSN + USGS Australia + EarthScope IRIS in parallel. While open, live J2000 GMST and Dorado/Mensa azimuth/elevation recompute every 15s (zero background timers when closed).',
    playbook: [
      '1. Open Anomaly Hunter from O.L.I.V. SOVEREIGN COMMAND or DATA LAYERS -> EVENTS.',
      '2. Review live feed provenance pills (LIVE_REMOTE_200 vs REFERENCE_BASELINE) and any quarantined overland S-AIS ghost packets.',
      '3. Toggle Sidereal Sky Apex (GMST) to inspect live Dorado/Mensa coordinates and Giza-Nazca-Angkor great-circle alignment.',
      '4. Tap Lock 7d Window on any multi-domain H3 convergence cell to pre-register it into Tab 4 Scriptorium (+5 min to +7d window).',
    ],
    signalKey:
      'Signal vs. Noise: Single-domain spikes are routinely instrumental or meteorological noise (e.g. barometric neutron drift before -0.70%/hPa correction, or inland S-AIS transponder bit-flips). Require >= 2 independent physical domains converging in the same H3 Res-4 cell with Poisson p <= 0.05 and |Z| >= 2.0.',
  },
  blackbox: {
    id: 'blackbox',
    tabLabel: '4D Black-Box',
    howTitle:
      'Deterministic Multi-Physics Wavefront Propagation & Elevation Guard', // i18n-ignore: Field Manual section title
    howBody:
      'Freezes a T0 geographic anchor with live flights, AIS vessels, and seismic telemetry into a self-contained T-30m..T+60m 4D story packet (JSON + CZML) with radial seismic P-wave (6.0 km/s), S-wave (3.5 km/s), atmospheric infrasound (0.34 km/s), and shallow-water tsunami (0.20 km/s) wavefront rings plus exact WGS84 ECEF least-squares multi-camera 3D bearing triangulation.',
    playbook: [
      '1. Open 4D Black-Box from O.L.I.V. SOVEREIGN COMMAND or DATA LAYERS -> EVENTS.',
      '2. Confirm the anchor coordinates (lat/lon/elevation) and elapsed propagation time (seconds after T0).',
      '3. Optionally supply >= 2 camera azimuth/elevation bearing rays to triangulate an aerial plume, bolide, or UAP fix in WGS84 ECEF.',
      '4. Tap Freeze 4D Black-Box Story to capture an immutable draft tagged with OBSERVED_TELEMETRY, INTERPOLATED_GAP, ESTIMATED_RING, and ILLUSTRATIVE_RECREATION.',
    ],
    signalKey:
      'Signal vs. Noise: Origins above +5 m ASL (e.g. Mallala HQ at 43 m inland) automatically suppress the ocean tsunami ring and emit TSUNAMI_SHALLOW_WATER: N/A (Inland 43m). For multi-camera triangulation, RMS residual miss < 250 m with allRaysForward = true indicates a tight 3D fix; large residuals indicate parallax or clock skew.',
  },
  ontology: {
    id: 'ontology',
    tabLabel: 'Ontology Graph',
    howTitle:
      '6-Class Constellation Graphology Engine & 3D Globe Geodesic Arcs', // i18n-ignore: Field Manual section title
    howBody:
      'Synthesizes a 28-to-64-node multi-graph around any pinned location or camera center across 6 classes: H3_CELL, INFRASTRUCTURE_ASSET, HISTORICAL_CHRONICLE, CHRONOS_MIRROR_EPOCH, LIVE_SENSOR_ANOMALY, and hydrated client SCRIPTORIUM_FORECAST records. Weighted Dijkstra path tracing highlights the shortest multi-hop link chain between any two entities.',
    playbook: [
      '1. Open Object Ontology Graph from O.L.I.V. SOVEREIGN COMMAND or Demo 3.',
      '2. Drag to pan, scroll/pinch to zoom, and toggle class filter pills to isolate infrastructure, historical, anomaly, or forecast entities.',
      '3. Enable Trace Path and click two nodes to solve the weighted shortest path across domains.',
      '4. Toggle "3D Globe Link Arcs: ON" to project front-hemisphere WGS84 ray-checked elevated geodesic arcs onto the 3D globe.',
    ],
    signalKey:
      'Signal vs. Noise: Direct physical proximity edges (H3 cell <-> substation/cable/sensor) represent VERIFIED_TELEMETRY topology; cross-epoch CHRONOS_MIRROR_EPOCH edges remain explicitly tagged as arithmetic/experimental correlations so physical infrastructure risk is never conflated with cycle math.',
  },
  rf: {
    id: 'rf',
    tabLabel: 'RF & Ionosphere',
    howTitle:
      '4-Method 0.1 Hz-6 GHz Spectrum, 3GPP ARFCN & Ionospheric Skip Physics', // i18n-ignore: Field Manual section title
    howBody:
      'Integrates 4 complementary RF tiers: (1) ACMA RRL cellular towers (Telstra/Optus/TPG/NBN Co B42), 400 MHz SAGRN, broadcast/radar, and reconstructed 6-23 GHz paired P2P microwave beams served via HTTP 206 PMTiles v3; (2) Ichnaea POST BeaconDB geolocate with nr->lte retry and ACMA RRL fallback; (3) Exact 3GPP TS 36.101 EARFCN (B1/B3/B5/B7/B8/B26/B28/B38/B40/B42) & TS 38.104 NR-ARFCN (n1..n78) handset 3D RSRP beam projection; (4) GET-only WSPR Live ClickHouse 1.8-50 MHz skip beams, nested KC2G GIRO ionosonde foF2/MUF, NOAA SWPC Kp, and server-proxied Cumiana Marconi E-field Schumann ELF (7.83/14.3/20.8/27.3 Hz).',
    playbook: [
      '1. Toggle Cell Towers, Microwave Backhaul & SAGRN, HF Ionospheric Skip Beams, or Handset/Schumann ELF inside DATA LAYERS -> RF, SPECTRUM & IONOSPHERE.',
      '2. Open RF & Ionosphere Monitor from O.L.I.V. SOVEREIGN COMMAND to inspect GIRO foF2/MUF, NOAA Kp, Schumann F1-F4 modes, and WebUSB RTL-SDR band quick-tune presets.',
      '3. Tap "Simulate Mallala 5G/4G Handset Lock" (or POST Android TelephonyManager JSON to /api/oliv/rf/cell-telemetry) to project live 3D RSRP beams for n78 3570 MHz, B28 778 MHz, and NBN B42 3500 MHz.',
      '4. Use the BeaconDB Cell Lookup form (MCC/MNC/LAC/CID) to geolocate unknown cells with automatic ACMA RRL carrier/band fallback.',
    ],
    signalKey:
      'Signal vs. Noise: Separate genuine Earth-ionosphere Schumann cavity modes (F1 7.83 / F2 14.3 / F3 20.8 / F4 27.3 Hz, driven by UTC 3-chimney tropical lightning) from 50 Hz Australian AC mains & harmonics (50/100/150 Hz). On GIRO ionosondes, trust only confidence cs >= 50 and age <= 90m; on handset beams, RSRP >= -85 dBm is strong emerald lock while < -112 dBm is fringe.',
  },
  layers: {
    id: 'layers',
    tabLabel: 'Layers & Weather',
    howTitle:
      'Native DATA LAYERS, Worldwide Live Weather Drape, 3D Metro + ARTC Rail & AIS', // i18n-ignore: Field Manual section title
    howBody:
      'Mounts 20 native-styled O.L.I.V. rows (20x20 inline SVGs, expandable sub-filter chips, search & Active Only lockstep) across Movement, Infrastructure, RF/Spectrum/Ionosphere, Events, Weather, and Chronos/Sky/Archives. All worldwide weather & BoM radar imagery routes through same-origin /api/oliv/weather/* (NOAA nowCOAST OGC GeoServer WMS 1.3.0, RainViewer v2 hash-path color-2, NASA GIBS IMERG 30m & NOAA-21 VIIRS TrueColor, timestamp-resolved BoM .T. 512x512 domes, global bbox METARs with inHg->hPa & VRB wind, and global ISIGMET polygons) draped safely onto both the Globe and Cesium 3D Tilesets. Urban Adelaide Metro vehicles delegate cleanly to stock 3D Transit + Rail while adding ARTC standard-gauge mainline consists.',
    playbook: [
      '1. Open DATA LAYERS, type keywords (e.g. "acma", "radar", "imerg", "gtfs", "sa1") in the search box, or toggle Active Only to filter stock and O.L.I.V. rows together.',
      '2. Enable AU Live Transit & Arterial Flow to sync stock 3D Adelaide Metro Transit + Rail alongside ARTC mainline consists (The Ghan, Indian Pacific, interstate freight) and clean tap-only SA highway flow.',
      '3. Enable BoM High-Zoom Rain Radar (360° global RainViewer/nowCOAST/IMERG + BoM domes), Himawari-9 & VIIRS Satellite Clouds (360° IR + NOAA-21 VIIRS), and Live Surface METAR / AWS & Lightning (global METAR QNH + ISIGMET storm polygons).',
      '4. Click any enabled layer sub-chips (e.g. GLOBAL RADAR+IMERG, 360° GLOBAL IR, NOAA-21 VIIRS, STORM/LIGHTNING) to refine overlays anywhere on Earth.',
    ],
    signalKey:
      'Signal vs. Noise: Never apply radial rangeKm geometry to non-radial national composites (IDR00004 is explicitly excluded). NOAA-21 VIIRS uses now-28h completed UTC passes so daytime views avoid black un-orbited swaths. Worldwide METARs normalize US inHg altimeters into true hPa and backfill quiet airfields via Open-Meteo without dropping live NOAA provenance. Overland Hormuz/outback S-AIS mountain spoofs and >= 60 kt kinematic glitches are quarantined into Anomaly Hunter Domain 3.',
  },
});

const GUIDE_TAB_ORDER = Object.freeze([
  'overview',
  'chronos',
  'scrubber',
  'anomaly',
  'blackbox',
  'ontology',
  'rf',
  'layers',
]);

export function installQuickGuideModal(targetWindow = globalThis) {
  if (!targetWindow || !targetWindow.document) return null;
  if (targetWindow[QUICK_GUIDE_SYMBOL]) return targetWindow[QUICK_GUIDE_SYMBOL];

  const doc = targetWindow.document;
  let isOpen = false;
  let disposed = false;
  let activeSection = 'overview';
  let lastExecutedPreset = null;
  let refs = {};

  const ensureStyles = () => {
    if (!doc.head || doc.getElementById(STYLE_ID)) return;
    const style = doc.createElement('style');
    style.id = STYLE_ID;
    style.textContent = GUIDE_STYLES;
    doc.head.appendChild(style);
  };

  const flyToPoint = (lat, lon, heightM = 120_000) => {
    try {
      targetWindow.__olivRenderBridge?.flyTo?.(lat, lon, heightM);
    } catch {
      /* non-fatal */
    }
  };

  const runDemoPreset = async (presetId) => {
    const id = String(presetId || '');
    lastExecutedPreset = id;
    close();

    if (id === 'demo_1_phoenix_year_scale' || id === '1') {
      if (targetWindow.olivChronosStudio?.runTab1Preset) {
        await targetWindow.olivChronosStudio.runTab1Preset('phoenix_1833_1908');
      } else {
        await targetWindow.olivChronosStudio?.open?.('ophis');
      }
      return { ok: true, preset: 'demo_1_phoenix_year_scale' };
    }

    if (id === 'demo_2_scrubber_2040_pelee' || id === '2') {
      const scrubber = targetWindow.olivSimulacrumScrubber;
      if (scrubber) {
        await scrubber.open?.();
        scrubber.setEpicenters?.([1971, 1656.5]);
        scrubber.setForwardYear?.(2040);
      }
      return { ok: true, preset: 'demo_2_scrubber_2040_pelee' };
    }

    if (id === 'demo_3_mallala_ontology_arcs' || id === '3') {
      const onto = targetWindow.olivOntologyGraph;
      if (onto) {
        await onto.open?.({
          lat: -34.4385,
          lon: 138.5117,
          label: 'Mallala HQ (SA)', // i18n-ignore: O.L.I.V. Demo Preset 3 label
          targetYear: 2040,
          epicenter: 1971,
          enableGlobeArcs: true,
          forceRefresh: true,
        });
      }
      return { ok: true, preset: 'demo_3_mallala_ontology_arcs' };
    }

    if (id === 'demo_4_giza_sidereal_apex' || id === '4') {
      const hunter = targetWindow.olivAnomalyHunter;
      if (hunter) {
        await hunter.open?.();
        hunter.setSiderealSkyEnabled?.(true);
        await hunter.scan?.({ forceRefresh: false });
      }
      return { ok: true, preset: 'demo_4_giza_sidereal_apex' };
    }

    if (id === 'demo_5_mallala_rf_wspr' || id === '5') {
      flyToPoint(-34.4385, 138.5117, 75_000);
      const rf = targetWindow.olivRfSpectrum;
      if (rf) {
        await rf.openDrawer?.();
        await rf.simulateMallalaHandsetLock?.();
        await rf.setLayerEnabled?.('oliv-rf-wspr-skip', true);
      }
      return { ok: true, preset: 'demo_5_mallala_rf_wspr' };
    }

    if (id === 'demo_6_adelaide_transit_weather' || id === '6') {
      flyToPoint(-34.68, 138.55, 165_000);
      targetWindow.olivLivingWorld?.syncStockTransitAndRailLayers?.(true);
      await Promise.all([
        targetWindow.olivLivingWorld?.setLayerEnabled?.(
          'oliv-au-transit-flow',
          true,
        ),
        targetWindow.olivRealtimeWeather?.setLayerEnabled?.(
          'oliv-bom-rain-radar',
          true,
        ),
        targetWindow.olivRealtimeWeather?.setLayerEnabled?.(
          'oliv-himawari-viirs-clouds',
          true,
        ),
        targetWindow.olivRealtimeWeather?.setLayerEnabled?.(
          'oliv-metar-aws-lightning',
          true,
        ),
      ]);
      return { ok: true, preset: 'demo_6_adelaide_transit_weather' };
    }

    return { ok: false, preset: id };
  };

  const renderSection = () => {
    const body = refs.body;
    const tabsRow = refs.tabsRow;
    const presetsBox = refs.presetsBox;
    if (!body || !tabsRow) return;

    for (const btn of tabsRow.querySelectorAll('.oliv-qg-tab')) {
      btn.setAttribute(
        'aria-pressed',
        String(btn.getAttribute('data-section') === activeSection),
      );
    }

    // Phase 3B.4.1 (4): Show all 6 demos on Overview, tab-matched demos on
    // specific tabs, and hide .oliv-qg-presets completely (display:none)
    // whenever a tab renders 0 demo buttons (eliminates ghost border stub).
    if (presetsBox) {
      let visibleDemos = 0;
      for (const btn of presetsBox.querySelectorAll('.oliv-qg-preset-btn')) {
        const owner = btn.getAttribute('data-preset-section') || '';
        const showBtn = activeSection === 'overview' || owner === activeSection;
        btn.hidden = !showBtn;
        btn.style.display = showBtn ? '' : 'none';
        if (showBtn) visibleDemos += 1;
      }
      presetsBox.hidden = visibleDemos === 0;
      presetsBox.style.display = visibleDemos === 0 ? 'none' : '';
    }

    const sec = GUIDE_SECTIONS[activeSection] || GUIDE_SECTIONS.overview;
    body.textContent = '';

    // Tier 1: How It Works
    const howCard = doc.createElement('div');
    howCard.className = 'oliv-qg-card';
    howCard.setAttribute('data-tier', '1');
    const howTag = doc.createElement('div');
    howTag.className = 'oliv-qg-tier-tag';
    howTag.textContent = TIER_LABELS.HOW;
    const howTitle = doc.createElement('h4');
    howTitle.textContent = sec.howTitle;
    const howP = doc.createElement('p');
    howP.textContent = sec.howBody;
    howCard.append(howTag, howTitle, howP);
    body.appendChild(howCard);

    // Tier 2: Step-by-Step Operator Playbook
    const playCard = doc.createElement('div');
    playCard.className = 'oliv-qg-card';
    playCard.setAttribute('data-tier', '2');
    const playTag = doc.createElement('div');
    playTag.className = 'oliv-qg-tier-tag';
    playTag.textContent = TIER_LABELS.PLAYBOOK;
    const ul = doc.createElement('ul');
    ul.className = 'oliv-qg-steps';
    for (const stepText of sec.playbook || []) {
      const li = doc.createElement('li');
      li.textContent = stepText;
      ul.appendChild(li);
    }
    playCard.append(playTag, ul);
    body.appendChild(playCard);

    // Tier 3: Signal vs. Noise Interpretation Key
    const sigCard = doc.createElement('div');
    sigCard.className = 'oliv-qg-card';
    sigCard.setAttribute('data-tier', '3');
    const sigTag = doc.createElement('div');
    sigTag.className = 'oliv-qg-tier-tag';
    sigTag.textContent = TIER_LABELS.SIGNAL;
    const sigP = doc.createElement('p');
    sigP.textContent = sec.signalKey;
    sigCard.append(sigTag, sigP);
    body.appendChild(sigCard);

    if (Array.isArray(sec.badges) && sec.badges.length > 0) {
      const badgeCard = doc.createElement('div');
      badgeCard.className = 'oliv-qg-card';
      const h4 = doc.createElement('h4');
      // i18n-ignore: O.L.I.V. guide heading
      h4.textContent = 'Provenance & Epistemic Badges';
      const grid = doc.createElement('div');
      grid.className = 'oliv-qg-badge-grid';
      for (const [name, desc] of sec.badges) {
        const row = doc.createElement('div');
        row.className = 'oliv-qg-badge-row';
        const st = doc.createElement('strong');
        st.textContent = name;
        const txt = doc.createTextNode(desc);
        row.append(st, txt);
        grid.appendChild(row);
      }
      badgeCard.append(h4, grid);
      body.appendChild(badgeCard);
    }
  };

  const ensureModalDom = () => {
    ensureStyles();
    let root = doc.getElementById(MODAL_ID);
    if (root) return root;

    root = doc.createElement('section');
    root.id = MODAL_ID;
    root.setAttribute('role', 'dialog');
    root.setAttribute(
      'aria-label',
      // i18n-ignore: O.L.I.V. Quick Guide dialog
      'O.L.I.V. Operator Field Manual and Interactive Demo Presets',
    );
    root.hidden = true;

    const stickyBar = doc.createElement('div');
    stickyBar.id = 'oliv-quick-guide-sticky-bar';
    stickyBar.className = 'oliv-qg-sticky-bar';

    const head = doc.createElement('div');
    head.className = 'oliv-qg-head';
    const titleWrap = doc.createElement('div');
    const kicker = doc.createElement('div');
    kicker.className = 'oliv-qg-kicker';
    // i18n-ignore: O.L.I.V. Quick Guide kicker
    kicker.textContent = 'PHASE 3B.4.1 · 3-TIER OPERATOR FIELD MANUAL';
    const title = doc.createElement('div');
    title.className = 'oliv-qg-title';
    // i18n-ignore: O.L.I.V. Quick Guide title
    title.textContent = '? QUICK GUIDE & 6 LIVE DEMO PRESETS';
    titleWrap.append(kicker, title);

    const closeBtn = createOlivNode(doc, 'button', {
      id: 'oliv-quick-guide-close',
      type: 'button',
      className: 'oliv-qg-btn',
      textContent: 'Close', // i18n-ignore: O.L.I.V. close button
    });
    closeBtn.addEventListener('click', () => close());
    head.append(titleWrap, closeBtn);

    const tabsRow = doc.createElement('div');
    tabsRow.className = 'oliv-qg-tabs';
    for (const secId of GUIDE_TAB_ORDER) {
      const sec = GUIDE_SECTIONS[secId];
      const tab = createOlivNode(doc, 'button', {
        id: `oliv-qg-tab-${secId}`,
        type: 'button',
        className: 'oliv-qg-tab',
        textContent: sec.tabLabel, // i18n-ignore: O.L.I.V. manual section tab
      });
      tab.setAttribute('data-section', secId);
      tab.setAttribute('aria-pressed', String(secId === activeSection));
      tab.addEventListener('click', () => {
        activeSection = secId;
        renderSection();
        if (refs.root) refs.root.scrollTop = 0;
      });
      tabsRow.appendChild(tab);
    }

    stickyBar.append(head, tabsRow);

    const contentWrap = doc.createElement('div');
    contentWrap.className = 'oliv-qg-content';

    // 6 One-Tap Live Interactive Demo Presets
    const presetsBox = doc.createElement('div');
    presetsBox.id = 'oliv-quick-guide-presets';
    presetsBox.className = 'oliv-qg-presets';
    const presetsLbl = doc.createElement('div');
    presetsLbl.className = 'oliv-qg-section-label';
    // i18n-ignore: O.L.I.V. presets header
    presetsLbl.textContent = '6 ONE-TAP LIVE INTERACTIVE DEMO PRESETS';
    presetsBox.appendChild(presetsLbl);

    const presetDefs = [
      {
        btnId: 'oliv-demo-preset-1',
        presetId: 'demo_1_phoenix_year_scale',
        section: 'chronos',
        label: 'Run Demo 1: Phoenix 1764–1908 → 1971/1998/2040 Year Scale', // i18n-ignore: O.L.I.V. Demo Preset 1
        tag: 'TAB 1', // i18n-ignore: O.L.I.V. preset tag
      },
      {
        btnId: 'oliv-demo-preset-2',
        presetId: 'demo_2_scrubber_2040_pelee',
        section: 'scrubber',
        label: 'Run Demo 2: 4D Scrubber 2040 ↔ 1902 Pelée Mirror', // i18n-ignore: O.L.I.V. Demo Preset 2
        tag: '2E-T', // i18n-ignore: O.L.I.V. preset tag
      },
      {
        btnId: 'oliv-demo-preset-3',
        presetId: 'demo_3_mallala_ontology_arcs',
        section: 'ontology',
        label: 'Run Demo 3: Mallala HQ 6-Class Object Ontology & 3D Globe Arcs', // i18n-ignore: O.L.I.V. Demo Preset 3
        tag: 'LINK+3D', // i18n-ignore: O.L.I.V. preset tag
      },
      {
        btnId: 'oliv-demo-preset-4',
        presetId: 'demo_4_giza_sidereal_apex',
        section: 'anomaly',
        label:
          'Run Demo 4: Giza–Nazca–Angkor Great-Circle & Sidereal Apex Check', // i18n-ignore: O.L.I.V. Demo Preset 4
        tag: 'GMST', // i18n-ignore: O.L.I.V. preset tag
      },
      {
        btnId: 'oliv-demo-preset-5',
        presetId: 'demo_5_mallala_rf_wspr',
        section: 'rf',
        label:
          'Run Demo 5: Mallala Cell/Microwave RF & VK5 HF Ionospheric Skip', // i18n-ignore: O.L.I.V. Demo Preset 5
        tag: 'RF+HF', // i18n-ignore: O.L.I.V. preset tag
      },
      {
        btnId: 'oliv-demo-preset-6',
        presetId: 'demo_6_adelaide_transit_weather',
        section: 'layers',
        label:
          'Run Demo 6: 3D Adelaide Metro + ARTC Rail & Worldwide Live Weather Drape', // i18n-ignore: O.L.I.V. Demo Preset 6
        tag: 'LIVE+WX', // i18n-ignore: O.L.I.V. preset tag
      },
    ];

    for (const p of presetDefs) {
      const btn = createOlivNode(doc, 'button', {
        id: p.btnId,
        type: 'button',
        className: 'oliv-qg-preset-btn',
      });
      btn.setAttribute('data-preset-section', p.section);
      const left = doc.createElement('span');
      left.textContent = p.label;
      const right = doc.createElement('span');
      right.textContent = p.tag;
      btn.append(left, right);
      btn.addEventListener('click', () => {
        void runDemoPreset(p.presetId);
      });
      presetsBox.appendChild(btn);
    }

    const body = doc.createElement('div');
    body.className = 'oliv-qg-body';

    contentWrap.append(presetsBox, body);
    root.append(stickyBar, contentWrap);
    doc.body.appendChild(root);
    refs = { root, stickyBar, tabsRow, presetsBox, body };
    renderSection();
    return root;
  };

  const open = (section = 'overview') => {
    targetWindow.__olivCloseCompetingDrawers?.(MODAL_ID);
    const root = ensureModalDom();
    if (!root) return false;
    activeSection = GUIDE_SECTIONS[section] ? section : 'overview';
    isOpen = true;
    root.hidden = false;
    root.scrollTop = 0;
    renderSection();
    return true;
  };

  const close = () => {
    isOpen = false;
    const root = doc.getElementById(MODAL_ID);
    if (root) root.hidden = true;
  };

  const toggle = (section = 'overview') => (isOpen ? close() : open(section));

  const onKeyDown = (ev) => {
    if (isOpen && ev.key === 'Escape') close();
  };
  targetWindow.addEventListener?.('keydown', onKeyDown);

  const controller = {
    open,
    close,
    toggle,
    isOpen: () => isOpen,
    getActiveSection: () => activeSection,
    getSectionIds: () => [...GUIDE_TAB_ORDER],
    runDemoPreset,
    getLastExecutedPreset: () => lastExecutedPreset,
    disconnect() {
      if (disposed) return;
      disposed = true;
      close();
      targetWindow.removeEventListener?.('keydown', onKeyDown);
      doc.getElementById(MODAL_ID)?.remove?.();
      doc.getElementById(STYLE_ID)?.remove?.();
      delete targetWindow[QUICK_GUIDE_SYMBOL];
      if (targetWindow.olivQuickGuide === controller) {
        delete targetWindow.olivQuickGuide;
      }
    },
  };

  targetWindow[QUICK_GUIDE_SYMBOL] = controller;
  targetWindow.olivQuickGuide = controller;
  return controller;
}
