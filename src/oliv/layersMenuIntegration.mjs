/**
 * Phase 3B.4 — Vue-Safe Native `DATA LAYERS` Category Integration With
 * Inline-SVG Icons (`src/oliv/layersMenuIntegration.mjs`).
 *
 * Pure browser ES module (`0x0` closed-boot footprint, zero cold-boot network
 * calls, zero Node/server/Cesium/JSON imports, zero Material Symbols ligatures,
 * zero Unicode pictographs/emojis).
 *
 * Mounts lazily ONLY while `#data-panel` is open in the DOM, guards its scoped
 * `MutationObserver` against self-mutations (`isPatching = true`) with
 * `requestAnimationFrame` debounced re-anchoring, and stays in lockstep with
 * Vue 3's `#layer-finder-input` search box, `.layer-finder__chip` status
 * filters, and mobile `#oliv-active-only-chip`.
 */

import { createOlivNode } from './domKit.mjs';

const LAYERS_MENU_SYMBOL = Symbol.for('oliv.layersMenuIntegration.v34');
const STYLE_ID = 'oliv-data-layers-style';

/** Self-contained 20x20 inline SVG vectors (zero Material Symbols ligatures). */
export const OLIV_LAYER_SVG_VECTORS = Object.freeze({
  transit:
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="3" width="16" height="14" rx="2.5"></rect><path d="M4 11h16"></path><path d="M8 17l-2 4"></path><path d="M16 17l2 4"></path><circle cx="8.5" cy="14" r="1" fill="currentColor" stroke="none"></circle><circle cx="15.5" cy="14" r="1" fill="currentColor" stroke="none"></circle></svg>',
  air: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2v19"></path><path d="M5 10l7-3 7 3"></path><path d="M8 19l4-2 4 2"></path></svg>',
  maritime:
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 15l9-5 9 5-2 4H5l-2-4z"></path><path d="M12 10V4h4"></path><path d="M2 21c2 0 3-1 5-1s3 1 5 1 3-1 5-1 3 1 5 1"></path></svg>',
  grid: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"></path></svg>',
  airspace:
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 21 7 21 17 12 22 3 17 3 7"></polygon><path d="M12 8v5"></path><circle cx="12" cy="16" r="1" fill="currentColor" stroke="none"></circle></svg>',
  cellTower:
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 11v10"></path><path d="M9 21h6"></path><circle cx="12" cy="9" r="1.5" fill="currentColor" stroke="none"></circle><path d="M8.5 6.5a5 5 0 0 0 0 5"></path><path d="M15.5 6.5a5 5 0 0 1 0 5"></path><path d="M5.5 4a9 9 0 0 0 0 10"></path><path d="M18.5 4a9 9 0 0 1 0 10"></path></svg>',
  microwave:
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="5" cy="17" r="2"></circle><circle cx="19" cy="7" r="2"></circle><path d="M7 15.5L17 8.5"></path><path d="M10 9.5a5 5 0 0 1 4 4"></path><path d="M12.5 5.5a8 8 0 0 1 6 6"></path></svg>',
  hfSkip:
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 18Q12 2 21 18"></path><path d="M6 18Q12 8 18 18"></path><line x1="2" y1="20" x2="22" y2="20"></line></svg>',
  elfWave:
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12h3l2-6 3 12 3-9 2 5 2-2h5"></path></svg>',
  quake:
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 13h4l2-8 3 14 3-10 2 4h6"></path></svg>',
  anomaly:
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><circle cx="12" cy="12" r="4"></circle><path d="M12 3v3M12 18v3M3 12h3M18 12h3"></path></svg>',
  wavefront:
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none"></circle><circle cx="12" cy="12" r="6"></circle><circle cx="12" cy="12" r="10" stroke-dasharray="3 2"></circle></svg>',
  radar:
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><circle cx="12" cy="12" r="4.5"></circle><path d="M12 12l6.5-6.5"></path></svg>',
  satelliteCloud:
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 19h11a4 4 0 0 0 .8-7.9A5.5 5.5 0 0 0 7.6 9.2 3.8 3.8 0 0 0 6.5 19z"></path></svg>',
  metar:
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8h11a2.5 2.5 0 1 0-2.5-2.5"></path><path d="M3 13h15a2.5 2.5 0 1 1-2.5 2.5"></path><path d="M3 18h8"></path></svg>',
  archive:
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 20 6.5 20 17.5 12 22 4 17.5 4 6.5"></polygon><path d="M12 12l8-5.5"></path><path d="M12 12L4 6.5"></path><path d="M12 12v10"></path></svg>',
  mirror:
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v18"></path><path d="M4 8l5 4-5 4"></path><path d="M20 8l-5 4 5 4"></path></svg>',
  ontology:
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="6" r="2.5"></circle><circle cx="18" cy="6" r="2.5"></circle><circle cx="12" cy="18" r="2.5"></circle><path d="M8.2 7.2l2.8 8.5M15.8 7.2L13 15.7M8.5 6h7"></path></svg>',
  skyApex:
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l2.2 6.2L21 12l-6.8 2.8L12 21l-2.2-6.2L3 12l6.8-2.8z"></path></svg>',
  pin: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-6-5.6-6-11a6 6 0 1 1 12 0c0 5.4-6 11-6 11z"></path><circle cx="12" cy="10" r="2"></circle></svg>',
});

/** Canonical O.L.I.V. native DATA LAYERS row catalog across 6 sections. */
export const OLIV_DATA_LAYER_DEFINITIONS = Object.freeze([
  // ── 1. Under MOVEMENT ──
  {
    id: 'oliv-au-transit-flow',
    section: 'Movement',
    title: 'AU Live Transit & Arterial Flow', // i18n-ignore: O.L.I.V. layer title
    meta: 'Adelaide Metro GTFS-RT · SA DIT Flow', // i18n-ignore: O.L.I.V. layer meta
    svgKey: 'transit',
    accent: '#00E5FF',
    keywords:
      'adelaide metro gtfs transit bus tram train arterial highway dit emergency',
    chips: [
      {
        id: 'adelaide-metro',
        text: 'ADELAIDE METRO',
        color: '#00E5FF',
        defaultOn: true,
      },
      {
        id: 'sa-highway-flow',
        text: 'SA HIGHWAY FLOW',
        color: '#F59E0B',
        defaultOn: true,
      },
      {
        id: 'emergency-air',
        text: 'EMERGENCY AIR',
        color: '#EF4444',
        defaultOn: true,
      },
    ],
  },
  {
    id: 'oliv-regional-air-acars',
    section: 'Movement',
    title: 'Regional Low-Alt Air, OGN & ACARS', // i18n-ignore: O.L.I.V. layer title
    meta: 'Multi-Hub · Data: AvioADSB (CC BY-NC 4.0)', // i18n-ignore: O.L.I.V. layer meta
    svgKey: 'air',
    accent: '#38BDF8',
    keywords:
      'adsb multi-hub 250nm glider ogn uav acars vdl2 satcom avioadsb oooi flight',
    chips: [
      {
        id: 'multihub-250nm',
        text: 'MULTI-HUB 250NM',
        color: '#38BDF8',
        defaultOn: true,
      },
      {
        id: 'gliders-uav',
        text: 'GLIDERS & UAV',
        color: '#A855F7',
        defaultOn: true,
      },
      {
        id: 'acars-vdl2',
        text: 'ACARS/VDL2/SATCOM',
        color: '#10B981',
        defaultOn: true,
      },
    ],
  },
  {
    id: 'oliv-maritime-corridors',
    section: 'Movement',
    title: 'Global Maritime Corridors & Class-B', // i18n-ignore: O.L.I.V. layer title
    meta: 'Open Waters AIS REST+WS · 8 Chokepoints', // i18n-ignore: O.L.I.V. layer meta
    svgKey: 'maritime',
    accent: '#00E5FF',
    keywords:
      'vessels ships ais openwaters maritime corridors class-b amsa lanes chokepoints',
    chips: [
      {
        id: 'full-hemisphere',
        text: 'FULL HEMISPHERE',
        color: '#00E5FF',
        defaultOn: true,
      },
      {
        id: 'class-b-35m',
        text: '35M CLASS-B',
        color: '#38BDF8',
        defaultOn: true,
      },
      {
        id: 'amsa-lanes',
        text: 'AMSA LANES',
        color: '#D4AF37',
        defaultOn: true,
      },
    ],
  },
  // ── 2. Under INFRASTRUCTURE ──
  {
    id: 'oliv-crit-infra-sa1',
    section: 'Infrastructure',
    title: 'Critical Infrastructure & SA1 Grid', // i18n-ignore: O.L.I.V. layer title
    meta: '42.3K H3 Assets · AEMO NEM SA1', // i18n-ignore: O.L.I.V. layer meta
    svgKey: 'grid',
    accent: '#FACC15',
    keywords:
      'aemo nem sa1 power grid mw optical trunks substations subsea defence h3',
    chips: [
      {
        id: 'sa1-power',
        text: 'SA1 POWER MW',
        color: '#FACC15',
        defaultOn: true,
      },
      {
        id: 'optical-trunks',
        text: 'OPTICAL TRUNKS',
        color: '#00E5FF',
        defaultOn: true,
      },
      {
        id: 'substations',
        text: 'SUBSTATIONS',
        color: '#F97316',
        defaultOn: true,
      },
      { id: 'subsea', text: 'SUBSEA', color: '#38BDF8', defaultOn: true },
      { id: 'defence', text: 'DEFENCE', color: '#EF4444', defaultOn: true },
    ],
  },
  {
    id: 'oliv-au-prd-airspace',
    section: 'Infrastructure',
    title: 'AU Restricted Airspace (PRD)', // i18n-ignore: O.L.I.V. layer title
    meta: 'Airservices AU PRD / Restricted Volumes', // i18n-ignore: O.L.I.V. layer meta
    svgKey: 'airspace',
    accent: '#F97316',
    keywords:
      'airservices au prd prohibited restricted danger airspace woomera edinburgh',
    chips: [],
  },
  // ── 3. New Section: RF, SPECTRUM & IONOSPHERE (after Infrastructure) ──
  {
    id: 'oliv-rf-cell-towers',
    section: 'RF, SPECTRUM & IONOSPHERE',
    customSection: true,
    insertAfterSection: 'Infrastructure',
    title: 'Cell Towers & Mobile Spectrum', // i18n-ignore: O.L.I.V. layer title
    meta: 'ACMA RRL · BeaconDB · NBN B42', // i18n-ignore: O.L.I.V. layer meta
    svgKey: 'cellTower',
    accent: '#00E5FF',
    keywords:
      'cell towers acma rrl beacondb telstra optus tpg nbn fw 5g nr 4g lte b28 b42 n78 spectrum',
    chips: [
      { id: 'telstra', text: 'TELSTRA', color: '#38BDF8', defaultOn: true },
      { id: 'optus', text: 'OPTUS', color: '#FACC15', defaultOn: true },
      { id: 'tpg', text: 'TPG', color: '#EF4444', defaultOn: true },
      { id: 'nbn-fw', text: 'NBN FW', color: '#10B981', defaultOn: true },
      { id: '5g-nr', text: '5G NR', color: '#00E5FF', defaultOn: true },
      { id: '4g-lte', text: '4G LTE', color: '#A855F7', defaultOn: true },
      { id: 'band-low', text: '700-900M', color: '#F97316', defaultOn: true },
      { id: 'band-mid', text: '1800-3600M', color: '#EC4899', defaultOn: true },
    ],
  },
  {
    id: 'oliv-rf-microwave-sagrn',
    section: 'RF, SPECTRUM & IONOSPHERE',
    customSection: true,
    insertAfterSection: 'Infrastructure',
    title: 'Microwave Backhaul & SAGRN', // i18n-ignore: O.L.I.V. layer title
    meta: 'ACMA Paired P2P · 400 MHz Gov', // i18n-ignore: O.L.I.V. layer meta
    svgKey: 'microwave',
    accent: '#F59E0B',
    keywords: 'microwave backhaul p2p beams sagrn 400m broadcast radar acma',
    chips: [
      {
        id: 'p2p-beams',
        text: 'P2P BEAMS (6-23G)',
        color: '#F59E0B',
        defaultOn: true,
      },
      {
        id: 'sagrn-400m',
        text: 'SAGRN 400M',
        color: '#EF4444',
        defaultOn: true,
      },
      {
        id: 'broadcast-radar',
        text: 'BROADCAST/RADAR',
        color: '#38BDF8',
        defaultOn: true,
      },
    ],
  },
  {
    id: 'oliv-rf-wspr-skip',
    section: 'RF, SPECTRUM & IONOSPHERE',
    customSection: true,
    insertAfterSection: 'Infrastructure',
    title: 'HF Ionospheric Skip Beams', // i18n-ignore: O.L.I.V. layer title
    meta: 'WSPR Live ClickHouse · 1.8-50 MHz', // i18n-ignore: O.L.I.V. layer meta
    svgKey: 'hfSkip',
    accent: '#A855F7',
    keywords:
      'wspr hf ionospheric skip propagation vk5 pf95 40m 20m 15m 10m 6m',
    chips: [
      {
        id: 'vk5-skip',
        text: 'VK5/PF95 SKIP',
        color: '#A855F7',
        defaultOn: true,
      },
      { id: 'hf-40-20', text: '40M/20M', color: '#00E5FF', defaultOn: true },
      { id: 'hf-15-6', text: '15M/10M/6M', color: '#10B981', defaultOn: true },
    ],
  },
  {
    id: 'oliv-rf-handset-schumann',
    section: 'RF, SPECTRUM & IONOSPHERE',
    customSection: true,
    insertAfterSection: 'Infrastructure',
    title: 'Handset / SDR Link & Schumann ELF', // i18n-ignore: O.L.I.V. layer title
    meta: 'Android Relay · KC2G GIRO · ELF', // i18n-ignore: O.L.I.V. layer meta
    svgKey: 'elfWave',
    accent: '#10B981',
    keywords:
      'handset sdr android relay kc2g giro ionosonde fof2 muf schumann 7.83hz elf',
    chips: [
      {
        id: 'handset-beam',
        text: 'SERVING/NEIGHBOR BEAM',
        color: '#10B981',
        defaultOn: true,
      },
      {
        id: 'giro-ionosphere',
        text: 'GIRO IONOSPHERE',
        color: '#38BDF8',
        defaultOn: true,
      },
      {
        id: 'schumann-elf',
        text: 'SCHUMANN 7.83HZ',
        color: '#D4AF37',
        defaultOn: true,
      },
    ],
  },
  // ── 4. Under EVENTS ──
  {
    id: 'oliv-au-quakes-alerts',
    section: 'Events',
    title: 'AU Intraplate Quakes & SA Alerts', // i18n-ignore: O.L.I.V. layer title
    meta: 'GA FDSN M1.5+ · AlertSA / Pagers', // i18n-ignore: O.L.I.V. layer meta
    svgKey: 'quake',
    accent: '#F97316',
    keywords:
      'earthquakes ga fdsn intraplate alertsa cfs mfs ses pagers emergency',
    chips: [
      {
        id: 'ga-microquakes',
        text: 'GA MICRO-QUAKES',
        color: '#F97316',
        defaultOn: true,
      },
      {
        id: 'cfs-mfs-ses',
        text: 'CFS/MFS/SES',
        color: '#EF4444',
        defaultOn: true,
      },
    ],
  },
  {
    id: 'oliv-anomaly-hunter-13',
    section: 'Events',
    title: '13-Feed Geophysical Anomalies', // i18n-ignore: O.L.I.V. layer title
    meta: '4 Domains · H3 Convergence & GMST', // i18n-ignore: O.L.I.V. layer meta
    svgKey: 'anomaly',
    accent: '#A855F7',
    keywords:
      'anomaly hunter 13 feeds rad bolide strain lod rf ais lunar gas h3',
    chips: [
      {
        id: 'd1-rad',
        text: 'D1 RAD/BOLIDE',
        color: '#00E5FF',
        defaultOn: true,
      },
      {
        id: 'd2-strain',
        text: 'D2 STRAIN/LOD',
        color: '#F59E0B',
        defaultOn: true,
      },
      { id: 'd3-rf-ais', text: 'D3 RF/AIS', color: '#A855F7', defaultOn: true },
      {
        id: 'd4-lunar',
        text: 'D4 LUNAR/GAS',
        color: '#10B981',
        defaultOn: true,
      },
    ],
  },
  {
    id: 'oliv-blackbox-wavefronts',
    section: 'Events',
    title: '4D Black-Box Wavefronts', // i18n-ignore: O.L.I.V. layer title
    meta: 'P/S/Infrasound/Tsunami Replay', // i18n-ignore: O.L.I.V. layer meta
    svgKey: 'wavefront',
    accent: '#38BDF8',
    keywords:
      '4d black-box wavefronts p-wave s-wave infrasound tsunami story replay',
    chips: [],
  },
  // ── 5. Under WEATHER ──
  {
    id: 'oliv-bom-rain-radar',
    section: 'Weather',
    title: 'BoM High-Zoom Rain Radar (5-6m)', // i18n-ignore: O.L.I.V. layer title
    meta: 'LibreWXR 512px Global Radar/+60m · 30-Dome BoM', // i18n-ignore: O.L.I.V. layer meta
    svgKey: 'radar',
    accent: '#00E5FF',
    keywords:
      'bom rain radar buckland park idr644 idr643 idr642 adelaide capitals regional librewxr nowcast arrows nowcoast imerg global doppler',
    chips: [
      {
        id: 'buckland-128k',
        text: 'SA 64/128K',
        color: '#00E5FF',
        defaultOn: true,
      },
      {
        id: 'adelaide-256k',
        text: 'ADELAIDE 256K',
        color: '#38BDF8',
        defaultOn: false,
      },
      {
        id: 'au-capitals',
        text: 'AU 30-DOME',
        color: '#10B981',
        defaultOn: true,
      },
      {
        id: 'global-z7',
        text: 'LIBREWXR GLOBAL',
        color: '#94A3B8',
        defaultOn: true,
      },
      {
        id: 'radar-nowcast',
        text: '+60M NOWCAST',
        color: '#A855F7',
        defaultOn: false,
      },
      {
        id: 'motion-arrows',
        text: 'MOTION ARROWS',
        color: '#FACC15',
        defaultOn: false,
      },
    ],
  },
  {
    id: 'oliv-himawari-viirs-clouds',
    section: 'Weather',
    title: 'Himawari-9 & VIIRS Satellite Clouds', // i18n-ignore: O.L.I.V. layer title
    meta: '360° Thermal/Chroma Clouds · NOAA-21 VIIRS · IMERG', // i18n-ignore: O.L.I.V. layer meta
    svgKey: 'satelliteCloud',
    accent: '#38BDF8',
    keywords:
      'himawari viirs noaa21 nowcoast librewxr nasa gibs imerg global satellite clouds infrared truecolor weather',
    chips: [
      {
        id: 'himawari-ir',
        text: '360° GLOBAL IR',
        color: '#38BDF8',
        defaultOn: true,
      },
      {
        id: 'viirs-pass',
        text: 'NOAA-21 VIIRS',
        color: '#D4AF37',
        defaultOn: false,
      },
      {
        id: 'imerg-precip',
        text: 'IMERG 30M RAIN',
        color: '#10B981',
        defaultOn: false,
      },
    ],
  },
  {
    id: 'oliv-metar-aws-lightning',
    section: 'Weather',
    title: 'Live Surface METAR / AWS & Lightning', // i18n-ignore: O.L.I.V. layer title
    meta: 'Global METAR · ISIGMET · WMO CAP · Storm Cells', // i18n-ignore: O.L.I.V. layer meta
    svgKey: 'metar',
    accent: '#10B981',
    keywords:
      'metar speci aws global isigmet wmo cap alerts storm cells qnh hpa yped ypad yppf ypwr wind weather lightning storms',
    chips: [
      {
        id: 'airport-metar',
        text: 'GLOBAL METAR',
        color: '#10B981',
        defaultOn: true,
      },
      {
        id: 'qnh-pressure',
        text: 'QNH PRESSURE',
        color: '#00E5FF',
        defaultOn: true,
      },
      {
        id: 'storm-lightning',
        text: 'STORM/LIGHTNING',
        color: '#FACC15',
        defaultOn: true,
      },
    ],
  },
  // ── 6. New Section: CHRONOS, SKY & ARCHIVES (inserted above Audio) ──
  {
    id: 'oliv-h3-historical-vault',
    section: 'CHRONOS, SKY & ARCHIVES',
    customSection: true,
    insertBeforeSection: 'Audio',
    title: 'H3 Historical & Reset Vault', // i18n-ignore: O.L.I.V. layer title
    meta: '82-Node 10-Catalog HTTP 206 PMTiles', // i18n-ignore: O.L.I.V. layer meta
    svgKey: 'archive',
    accent: '#D4AF37',
    keywords:
      'h3 historical reset vault pmtiles antiquarian evolv2k miyake megalithic biosphere phoenix fortean',
    chips: [
      {
        id: 'antiquarian',
        text: 'ANTIQUARIAN',
        color: '#D4AF37',
        defaultOn: true,
      },
      {
        id: 'evolv2k',
        text: 'EVOLV2K/MIYAKE',
        color: '#F97316',
        defaultOn: true,
      },
      {
        id: 'megalithic',
        text: 'MEGALITHIC',
        color: '#A855F7',
        defaultOn: true,
      },
      { id: 'biosphere', text: 'BIOSPHERE', color: '#10B981', defaultOn: true },
      { id: 'phoenix', text: 'PHOENIX', color: '#00E5FF', defaultOn: true },
      { id: 'fortean', text: 'FORTEAN', color: '#EC4899', defaultOn: true },
    ],
  },
  {
    id: 'oliv-palindromic-resonance',
    section: 'CHRONOS, SKY & ARCHIVES',
    customSection: true,
    insertBeforeSection: 'Audio',
    title: '4D Palindromic Resonance (2E-T)', // i18n-ignore: O.L.I.V. layer title
    meta: 'Simulacrum Mirror Scrubber', // i18n-ignore: O.L.I.V. layer meta
    svgKey: 'mirror',
    accent: '#D4AF37',
    keywords:
      '4d palindromic resonance 2e-t simulacrum mirror scrubber chronos',
    chips: [],
  },
  {
    id: 'oliv-ontology-3d-arcs',
    section: 'CHRONOS, SKY & ARCHIVES',
    customSection: true,
    insertBeforeSection: 'Audio',
    title: '3D Object Ontology Arcs', // i18n-ignore: O.L.I.V. layer title
    meta: '6-Class Constellation & Link Graph', // i18n-ignore: O.L.I.V. layer meta
    svgKey: 'ontology',
    accent: '#00E5FF',
    keywords: '3d object ontology arcs constellation graphology links',
    chips: [],
  },
  {
    id: 'oliv-sidereal-sky-apex',
    section: 'CHRONOS, SKY & ARCHIVES',
    customSection: true,
    insertBeforeSection: 'Audio',
    title: 'Sidereal Sky Apex (GMST)', // i18n-ignore: O.L.I.V. layer title
    meta: 'J2000 Dorado / Mensa Vector', // i18n-ignore: O.L.I.V. layer meta
    svgKey: 'skyApex',
    accent: '#38BDF8',
    keywords: 'sidereal sky apex gmst j2000 dorado mensa miller ether',
    chips: [],
  },
  {
    id: 'oliv-field-pins-layer',
    section: 'CHRONOS, SKY & ARCHIVES',
    customSection: true,
    insertBeforeSection: 'Audio',
    title: 'Field Pins', // i18n-ignore: O.L.I.V. layer title
    meta: 'Sovereign IndexedDB Local Waypoints', // i18n-ignore: O.L.I.V. layer meta
    svgKey: 'pin',
    accent: '#D4AF37',
    keywords: 'field pins waypoints markers sovereign vault',
    chips: [],
  },
]);

const MENU_STYLES = `
.oliv-dl-row[hidden],
.oliv-dl-heading[hidden],
.oliv-dl-row.is-filtered,
.oliv-dl-heading.is-filtered {
  display: none !important;
}
.oliv-dl-row .oliv-dl-svg-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  flex: 0 0 20px;
  color: var(--oliv-dl-accent, #00E5FF);
}
.oliv-dl-row .oliv-dl-meta-line {
  font: 500 10px/1.3 var(--font-mono, ui-monospace, monospace);
  color: rgba(148, 163, 184, 0.9);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.oliv-dl-row .oliv-dl-toggle {
  appearance: none;
  min-width: 40px;
  height: 22px;
  padding: 0 8px;
  border-radius: 999px;
  border: 1px solid rgba(148, 163, 184, 0.34);
  background: rgba(15, 23, 42, 0.78);
  color: #94a3b8;
  font: 700 10px/1 var(--font-mono, ui-monospace, monospace);
  letter-spacing: 0.06em;
  cursor: pointer;
  flex: 0 0 auto;
}
.oliv-dl-row .oliv-dl-toggle[aria-pressed='true'] {
  border-color: rgba(0, 229, 255, 0.65);
  background: rgba(0, 229, 255, 0.18);
  color: #00e5ff;
}
.oliv-dl-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 6px 0 2px 28px;
}
.oliv-dl-chips[hidden] {
  display: none !important;
}
.oliv-dl-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 7px;
  border-radius: 999px;
  border: 1px solid rgba(148, 163, 184, 0.28);
  background: rgba(10, 17, 30, 0.78);
  color: #94a3b8;
  font: 700 9px/1.1 var(--font-mono, ui-monospace, monospace);
  letter-spacing: 0.04em;
  cursor: pointer;
}
.oliv-dl-chip[aria-pressed='true'] {
  border-color: rgba(0, 229, 255, 0.45);
  background: rgba(15, 28, 48, 0.92);
  color: #e2e8f0;
}
.oliv-dl-chip-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  flex: 0 0 6px;
  display: inline-block;
}
.oliv-dl-heading {
  color: #d4af37 !important;
}
`;

function normalizeSectionKey(text) {
  return String(text || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function findHeadingByName(container, sectionName) {
  const target = normalizeSectionKey(sectionName);
  const headings = container.querySelectorAll('h3.data-layer-group-heading');
  for (const h of headings) {
    if (normalizeSectionKey(h.textContent) === target) return h;
  }
  return null;
}

function findLastRowBeforeNextHeading(headingEl) {
  let cursor = headingEl;
  let next = headingEl?.nextElementSibling;
  while (next && !next.matches('h3.data-layer-group-heading')) {
    cursor = next;
    next = next.nextElementSibling;
  }
  return cursor;
}

/**
 * Install Vue-safe native `DATA LAYERS` integration (`0x0` closed-boot footprint,
 * zero cold-boot network traffic, zero Material Symbols font ligatures).
 */
export function installLayersMenuIntegration(targetWindow = globalThis) {
  if (!targetWindow || !targetWindow.document) return null;
  if (targetWindow[LAYERS_MENU_SYMBOL]) return targetWindow[LAYERS_MENU_SYMBOL];

  const doc = targetWindow.document;
  let disposed = false;
  let isPatching = false;
  let rafId = null;
  let panelObserver = null;
  let bodyObserver = null;
  let boundSearchInput = null;
  let boundActiveOnlyChip = null;

  // Per-row reactive state — ALL custom layers boot OFF (`active: false`).
  const rowStates = new Map();
  for (const def of OLIV_DATA_LAYER_DEFINITIONS) {
    const activeChips = new Set();
    for (const c of def.chips || []) {
      if (c.defaultOn) activeChips.add(c.id);
    }
    rowStates.set(def.id, {
      active: false,
      count: '--',
      meta: def.meta,
      activeChips,
    });
  }

  const ensureStyles = () => {
    if (!doc.head || doc.getElementById(STYLE_ID)) return;
    const style = doc.createElement('style');
    style.id = STYLE_ID;
    style.textContent = MENU_STYLES;
    doc.head.appendChild(style);
  };

  const isDataLayersPanelOpen = () => {
    const dataPanel = doc.getElementById('data-panel');
    if (!dataPanel) return false;
    if (!dataPanel.classList.contains('collapsed')) return true;
    if (doc.body?.getAttribute('data-mobile-sheet') === 'layers') return true;
    return false;
  };

  const readFilterState = () => {
    const searchEl = doc.getElementById('layer-finder-input');
    const query = String(searchEl?.value || '')
      .trim()
      .toLowerCase();

    let activeOnly = false;
    const mobileChip = doc.getElementById('oliv-active-only-chip');
    if (mobileChip?.getAttribute('aria-pressed') === 'true') {
      activeOnly = true;
    }
    // Stock Vue LayerFinder status chip ("On")
    const finderChips = doc.querySelectorAll('#data-panel .layer-finder__chip');
    for (const chip of finderChips) {
      const txt = String(chip.textContent || '')
        .replace(/close/gi, '')
        .trim()
        .toLowerCase();
      if (txt === 'on' || txt === 'active only') {
        activeOnly = true;
      }
    }
    return { query, activeOnly };
  };

  const dispatchLayerAction = async (def, nextActive, chipsArray) => {
    const id = def.id;
    try {
      if (typeof targetWindow.CustomEvent === 'function') {
        targetWindow.dispatchEvent?.(
          new targetWindow.CustomEvent('oliv:layer-toggle', {
            detail: { id, active: nextActive, chips: chipsArray },
          }),
        );
      }
    } catch {
      /* ignore headless CustomEvent issues */
    }

    // Route directly to mounted O.L.I.V. controllers (zero cold-boot calls; runs ONLY on user toggle)
    if (
      id === 'oliv-au-transit-flow' ||
      id === 'oliv-regional-air-acars' ||
      id === 'oliv-maritime-corridors' ||
      id === 'oliv-crit-infra-sa1' ||
      id === 'oliv-au-prd-airspace'
    ) {
      await targetWindow.olivLivingWorld?.setLayerEnabled?.(id, nextActive, {
        chips: chipsArray,
      });
      if (id === 'oliv-maritime-corridors') {
        targetWindow.__OLIV_KEEP_VESSELS_ACTIVE__ = Boolean(nextActive);
      }
      return;
    }

    if (
      id === 'oliv-rf-cell-towers' ||
      id === 'oliv-rf-microwave-sagrn' ||
      id === 'oliv-rf-wspr-skip' ||
      id === 'oliv-rf-handset-schumann'
    ) {
      await targetWindow.olivRfSpectrum?.setLayerEnabled?.(id, nextActive, {
        chips: chipsArray,
      });
      return;
    }

    if (
      id === 'oliv-bom-rain-radar' ||
      id === 'oliv-himawari-viirs-clouds' ||
      id === 'oliv-metar-aws-lightning'
    ) {
      await targetWindow.olivRealtimeWeather?.setLayerEnabled?.(
        id,
        nextActive,
        { chips: chipsArray },
      );
      return;
    }

    if (id === 'oliv-h3-historical-vault') {
      if (nextActive) await targetWindow.olivH3Vault?.openDrawer?.();
      else targetWindow.olivH3Vault?.closeDrawer?.();
      return;
    }
    if (id === 'oliv-palindromic-resonance') {
      if (nextActive) await targetWindow.olivSimulacrumScrubber?.open?.();
      else targetWindow.olivSimulacrumScrubber?.close?.();
      return;
    }
    if (id === 'oliv-au-quakes-alerts' || id === 'oliv-anomaly-hunter-13') {
      if (nextActive) await targetWindow.olivAnomalyHunter?.open?.();
      else targetWindow.olivAnomalyHunter?.close?.();
      return;
    }
    if (id === 'oliv-blackbox-wavefronts') {
      if (nextActive) await targetWindow.olivStoryStudio?.open?.();
      else targetWindow.olivStoryStudio?.close?.();
      return;
    }
    if (id === 'oliv-ontology-3d-arcs') {
      if (nextActive) {
        await targetWindow.olivOntologyGraph?.open?.({
          enableGlobeArcs: true,
        });
      } else {
        targetWindow.olivOntologyGraph?.close?.();
      }
      return;
    }
    if (id === 'oliv-sidereal-sky-apex') {
      targetWindow.olivAnomalyHunter?.setSiderealSkyEnabled?.(nextActive);
      return;
    }
    if (id === 'oliv-field-pins-layer') {
      if (
        typeof targetWindow.olivPinsManager?.setAllPinsVisible === 'function'
      ) {
        await targetWindow.olivPinsManager.setAllPinsVisible(nextActive);
      } else if (nextActive) {
        await targetWindow.olivPinsManager?.open?.();
      }
    }
  };

  const buildRowElement = (def) => {
    const state = rowStates.get(def.id);
    const row = doc.createElement('div');
    row.className = 'data-toggle-row oliv-dl-row';
    row.setAttribute('data-oliv-layer-row', 'true');
    row.setAttribute('data-layer-id', def.id);
    row.setAttribute('data-layer-name', def.title);
    row.setAttribute('data-oliv-section', def.section);
    row.style.setProperty('--oliv-dl-accent', def.accent || '#00E5FF');

    const head = doc.createElement('div');
    head.className = 'data-toggle-head';

    const iconWrap = doc.createElement('span');
    iconWrap.className = 'data-icon oliv-dl-svg-icon';
    iconWrap.setAttribute('aria-hidden', 'true');
    iconWrap.innerHTML =
      OLIV_LAYER_SVG_VECTORS[def.svgKey] || OLIV_LAYER_SVG_VECTORS.archive;

    const top = doc.createElement('div');
    top.className = 'data-toggle-top';

    const left = doc.createElement('div');
    left.className = 'data-toggle-left';
    const nameEl = doc.createElement('span');
    nameEl.className = 'data-name';
    // Phase 3B.4.1 (4): Wrap trailing parentheticals (`(5-6m)`, `(2E-T)`,
    // `(PRD)`, `(GMST)`) in `white-space: nowrap` spans while preserving exact
    // character-for-character ASCII `nameEl.textContent`.
    const parenIdx = def.title.lastIndexOf('(');
    if (parenIdx > 0 && def.title.endsWith(')')) {
      nameEl.appendChild(doc.createTextNode(def.title.slice(0, parenIdx)));
      const nowrapSpan = doc.createElement('span');
      nowrapSpan.className = 'oliv-dl-nowrap';
      nowrapSpan.style.whiteSpace = 'nowrap';
      nowrapSpan.textContent = def.title.slice(parenIdx);
      nameEl.appendChild(nowrapSpan);
    } else {
      nameEl.textContent = def.title;
    }
    left.appendChild(nameEl);

    const right = doc.createElement('div');
    right.className = 'data-toggle-right';

    const countEl = doc.createElement('span');
    countEl.className = 'data-count';
    countEl.setAttribute('data-oliv-role', 'count');
    countEl.textContent = String(state?.count ?? '--');

    const toggleBtn = createOlivNode(doc, 'button', {
      type: 'button',
      className: 'data-toggle-btn oliv-dl-toggle',
      'data-oliv-role': 'toggle',
      'aria-pressed': String(Boolean(state?.active)),
      'aria-label': `${def.title}: ${state?.active ? 'ON' : 'OFF'}`, // i18n-ignore: O.L.I.V. layer toggle aria
      textContent: state?.active ? 'ON' : 'OFF', // i18n-ignore: O.L.I.V. layer toggle state
    });
    if (state?.active) toggleBtn.classList.add('active');

    toggleBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const st = rowStates.get(def.id);
      if (!st) return;
      st.active = !st.active;
      syncRowDom(row, def, st);
      applyFilterPass();
      targetWindow.__OLIV_SYNC_ACTIVE_ONLY__?.();
      void dispatchLayerAction(def, st.active, [...st.activeChips]);
    });

    right.append(countEl, toggleBtn);
    top.append(left, right);

    const metaEl = doc.createElement('div');
    metaEl.className = 'data-toggle-meta oliv-dl-meta-line';
    metaEl.setAttribute('data-oliv-role', 'meta');
    metaEl.textContent = state?.meta || def.meta;

    head.append(iconWrap, top, metaEl);
    row.appendChild(head);

    if (Array.isArray(def.chips) && def.chips.length > 0) {
      const chipsWrap = doc.createElement('div');
      chipsWrap.className = 'data-toggle-controls oliv-dl-chips';
      chipsWrap.setAttribute('data-oliv-role', 'chips');
      chipsWrap.hidden = !state?.active;

      for (const chipDef of def.chips) {
        const isOn = Boolean(state?.activeChips?.has(chipDef.id));
        const chipBtn = createOlivNode(doc, 'button', {
          type: 'button',
          className: 'oliv-dl-chip',
          'data-chip-id': chipDef.id,
          'aria-pressed': String(isOn),
          'aria-label': `${def.title} ${chipDef.text}`, // i18n-ignore: O.L.I.V. sub-filter chip
        });
        const dot = doc.createElement('span');
        dot.className = 'oliv-dl-chip-dot';
        dot.style.background = chipDef.color || '#00E5FF';
        dot.setAttribute('aria-hidden', 'true');
        const txt = doc.createElement('span');
        txt.textContent = chipDef.text;
        chipBtn.append(dot, txt);
        chipBtn.addEventListener('click', (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          const st = rowStates.get(def.id);
          if (!st) return;
          if (st.activeChips.has(chipDef.id)) st.activeChips.delete(chipDef.id);
          else st.activeChips.add(chipDef.id);
          chipBtn.setAttribute(
            'aria-pressed',
            String(st.activeChips.has(chipDef.id)),
          );
          if (st.active) {
            void dispatchLayerAction(def, true, [...st.activeChips]);
          }
        });
        chipsWrap.appendChild(chipBtn);
      }
      row.appendChild(chipsWrap);
    }

    return row;
  };

  const syncRowDom = (row, def, st) => {
    if (!row || !st) return;
    const toggleBtn = row.querySelector('[data-oliv-role="toggle"]');
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-pressed', String(Boolean(st.active)));
      toggleBtn.classList.toggle('active', Boolean(st.active));
      // i18n-ignore: O.L.I.V. layer toggle state
      toggleBtn.textContent = st.active ? 'ON' : 'OFF';
      toggleBtn.setAttribute(
        'aria-label',
        // i18n-ignore: O.L.I.V. layer toggle aria
        `${def.title}: ${st.active ? 'ON' : 'OFF'}`,
      );
    }
    const countEl = row.querySelector('[data-oliv-role="count"]');
    if (countEl) {
      countEl.textContent = String(st.count ?? '--');
    }
    const metaEl = row.querySelector('[data-oliv-role="meta"]');
    if (metaEl && st.meta) {
      metaEl.textContent = String(st.meta);
    }
    const chipsWrap = row.querySelector('[data-oliv-role="chips"]');
    if (chipsWrap) {
      chipsWrap.hidden = !st.active;
      for (const btn of chipsWrap.querySelectorAll('[data-chip-id]')) {
        const cid = btn.getAttribute('data-chip-id');
        btn.setAttribute('aria-pressed', String(st.activeChips.has(cid)));
      }
    }
  };

  const applyFilterPass = () => {
    const container = doc.getElementById('data-toggles');
    if (!container) return;
    const { query, activeOnly } = readFilterState();
    const visibleByCustomSection = new Map();

    for (const def of OLIV_DATA_LAYER_DEFINITIONS) {
      const row = container.querySelector(
        `[data-oliv-layer-row="true"][data-layer-id="${def.id}"]`,
      );
      if (!row) continue;
      const st = rowStates.get(def.id);
      const haystack =
        `${def.title} ${def.meta} ${def.section} ${def.keywords || ''}`.toLowerCase();
      const matchesQuery = !query || haystack.includes(query);
      const matchesActive = !activeOnly || Boolean(st?.active);
      const show = matchesQuery && matchesActive;
      row.classList.toggle('is-filtered', !show);
      row.hidden = !show;
      if (def.customSection) {
        const prev = visibleByCustomSection.get(def.section) || 0;
        visibleByCustomSection.set(def.section, prev + (show ? 1 : 0));
      }
    }

    for (const heading of container.querySelectorAll(
      'h3.oliv-dl-heading[data-oliv-section]',
    )) {
      const secName = heading.getAttribute('data-oliv-section');
      const count = visibleByCustomSection.get(secName) || 0;
      const show = count > 0;
      heading.classList.toggle('is-filtered', !show);
      heading.hidden = !show;
    }
  };

  const bindFilterListeners = () => {
    const searchEl = doc.getElementById('layer-finder-input');
    if (searchEl && searchEl !== boundSearchInput) {
      boundSearchInput?.removeEventListener?.('input', applyFilterPass);
      boundSearchInput = searchEl;
      searchEl.addEventListener('input', applyFilterPass);
    }
    const activeChip = doc.getElementById('oliv-active-only-chip');
    if (activeChip && activeChip !== boundActiveOnlyChip) {
      boundActiveOnlyChip?.removeEventListener?.('click', onActiveChipClick);
      boundActiveOnlyChip = activeChip;
      activeChip.addEventListener('click', onActiveChipClick);
    }
  };

  const onActiveChipClick = () => {
    queueMicrotask(applyFilterPass);
  };

  const ensureMounted = ({ force = false } = {}) => {
    if (disposed) return false;
    if (!force && !isDataLayersPanelOpen()) return false;
    const container = doc.getElementById('data-toggles');
    if (!container) return false;

    ensureStyles();
    isPatching = true;
    try {
      const ensureCustomHeading = (
        sectionName,
        { afterSection, beforeSection },
      ) => {
        let heading = container.querySelector(
          `h3.oliv-dl-heading[data-oliv-section="${sectionName}"]`,
        );
        if (!heading) {
          heading = doc.createElement('h3');
          heading.className = 'data-layer-group-heading oliv-dl-heading';
          heading.setAttribute('data-oliv-section', sectionName);
          heading.setAttribute('data-group', normalizeSectionKey(sectionName));
          heading.textContent = sectionName;
          if (beforeSection) {
            const targetBefore = findHeadingByName(container, beforeSection);
            if (targetBefore) {
              container.insertBefore(heading, targetBefore);
            } else {
              container.appendChild(heading);
            }
          } else if (afterSection) {
            const targetAfter = findHeadingByName(container, afterSection);
            if (targetAfter) {
              const tail = findLastRowBeforeNextHeading(targetAfter);
              tail.insertAdjacentElement('afterend', heading);
            } else {
              container.appendChild(heading);
            }
          } else {
            container.appendChild(heading);
          }
        }
        return heading;
      };

      // Insert custom section headings cleanly first
      ensureCustomHeading('RF, SPECTRUM & IONOSPHERE', {
        afterSection: 'Infrastructure',
      });
      ensureCustomHeading('CHRONOS, SKY & ARCHIVES', {
        beforeSection: 'Audio',
      });

      // Anchor each O.L.I.V. row into its designated section
      for (const def of OLIV_DATA_LAYER_DEFINITIONS) {
        let row = container.querySelector(
          `[data-oliv-layer-row="true"][data-layer-id="${def.id}"]`,
        );
        if (!row) {
          row = buildRowElement(def);
          const heading = findHeadingByName(container, def.section);
          if (heading) {
            const tail = findLastRowBeforeNextHeading(heading);
            tail.insertAdjacentElement('afterend', row);
          } else {
            container.appendChild(row);
          }
        } else {
          syncRowDom(row, def, rowStates.get(def.id));
        }
      }

      bindFilterListeners();
      applyFilterPass();
    } finally {
      isPatching = false;
    }
    targetWindow.__OLIV_SYNC_ACTIVE_ONLY__?.();
    return true;
  };

  const scheduleReanchor = () => {
    if (disposed || isPatching || rafId !== null) return;
    if (!isDataLayersPanelOpen()) return;
    const sched =
      typeof targetWindow.requestAnimationFrame === 'function'
        ? targetWindow.requestAnimationFrame.bind(targetWindow)
        : (fn) => setTimeout(fn, 16);
    rafId = sched(() => {
      rafId = null;
      if (!disposed && !isPatching) {
        ensureMounted();
      }
    });
  };

  const attachObservers = () => {
    const ObserverCtor = targetWindow.MutationObserver;
    if (typeof ObserverCtor !== 'function') return;

    const dataPanel = doc.getElementById('data-panel');
    if (dataPanel && !panelObserver) {
      panelObserver = new ObserverCtor((mutations) => {
        if (isPatching) return;
        for (const m of mutations) {
          if (m.type === 'attributes' || m.type === 'childList') {
            scheduleReanchor();
            return;
          }
        }
      });
      panelObserver.observe(dataPanel, {
        attributes: true,
        attributeFilter: ['class'],
        childList: true,
        subtree: true,
      });
    }

    if (doc.body && !bodyObserver) {
      bodyObserver = new ObserverCtor(() => {
        if (isPatching) return;
        if (!panelObserver && doc.getElementById('data-panel')) {
          attachObservers();
        }
        if (isDataLayersPanelOpen()) {
          scheduleReanchor();
        }
      });
      bodyObserver.observe(doc.body, {
        attributes: true,
        attributeFilter: ['data-mobile-sheet'],
        childList: true,
      });
    }
  };

  if (doc.readyState === 'loading') {
    doc.addEventListener('DOMContentLoaded', attachObservers, { once: true });
  } else {
    attachObservers();
  }

  const controller = {
    definitions: OLIV_DATA_LAYER_DEFINITIONS,
    svgVectors: OLIV_LAYER_SVG_VECTORS,
    ensureMounted,
    applyFilterPass,
    isMounted: () =>
      Boolean(doc.querySelector('#data-toggles [data-oliv-layer-row="true"]')),
    setLayerState(id, patch = {}) {
      const def = OLIV_DATA_LAYER_DEFINITIONS.find((d) => d.id === id);
      const st = rowStates.get(id);
      if (!def || !st) return false;
      if (typeof patch.active === 'boolean') st.active = patch.active;
      if (patch.count !== undefined && patch.count !== null) {
        st.count = String(patch.count);
      }
      if (typeof patch.meta === 'string' && patch.meta.trim()) {
        st.meta = patch.meta.trim();
      }
      if (Array.isArray(patch.activeChips)) {
        st.activeChips = new Set(patch.activeChips);
      }
      const row = doc.querySelector(
        `#data-toggles [data-oliv-layer-row="true"][data-layer-id="${id}"]`,
      );
      if (row) {
        isPatching = true;
        try {
          syncRowDom(row, def, st);
          applyFilterPass();
        } finally {
          isPatching = false;
        }
      }
      targetWindow.__OLIV_SYNC_ACTIVE_ONLY__?.();
      try {
        if (typeof targetWindow.CustomEvent === 'function') {
          targetWindow.dispatchEvent?.(
            new targetWindow.CustomEvent('oliv:layers-state-sync', {
              detail: { id, active: st.active },
            }),
          );
        }
      } catch {
        /* ignore headless CustomEvent issues */
      }
      return true;
    },
    getLayerState(id) {
      const st = rowStates.get(id);
      if (!st) return null;
      return {
        active: Boolean(st.active),
        count: st.count,
        meta: st.meta,
        activeChips: [...st.activeChips],
      };
    },
    getAllStates() {
      const out = {};
      for (const [id, st] of rowStates.entries()) {
        out[id] = {
          active: Boolean(st.active),
          count: st.count,
          meta: st.meta,
          activeChips: [...st.activeChips],
        };
      }
      return out;
    },
    disconnect() {
      if (disposed) return;
      disposed = true;
      if (
        rafId !== null &&
        typeof targetWindow.cancelAnimationFrame === 'function'
      ) {
        targetWindow.cancelAnimationFrame(rafId);
      }
      rafId = null;
      panelObserver?.disconnect?.();
      bodyObserver?.disconnect?.();
      boundSearchInput?.removeEventListener?.('input', applyFilterPass);
      boundActiveOnlyChip?.removeEventListener?.('click', onActiveChipClick);
      doc
        .querySelectorAll(
          '#data-toggles [data-oliv-layer-row="true"], #data-toggles h3.oliv-dl-heading',
        )
        .forEach((el) => el.remove());
      doc.getElementById(STYLE_ID)?.remove?.();
      delete targetWindow[LAYERS_MENU_SYMBOL];
      if (targetWindow.olivLayersMenu === controller) {
        delete targetWindow.olivLayersMenu;
      }
    },
  };

  targetWindow[LAYERS_MENU_SYMBOL] = controller;
  targetWindow.olivLayersMenu = controller;
  return controller;
}
