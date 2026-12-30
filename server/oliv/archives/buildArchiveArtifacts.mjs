/**
 * Phase 3B.1 — Deterministic Generator for Primary Antiquarian & 6
 * Multi-Millennial H3 Reference Catalogs (`h3_reference_catalogs.json`),
 * `public/oliv/historical_nodes.czml`, and spec-compliant `127-byte`-header
 * `public/oliv/historical_nodes.pmtiles`.
 */

import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { H3_ENGINE_ID, latLonToH3 } from '../h3PlanetaryGrid.mjs';
import {
  encodePmtilesV3,
  latLonToTileXY,
  PMTILES_TILE_TYPE,
} from './pmtilesV3Codec.mjs';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, '..', '..', '..');
export const REFERENCE_CATALOGS_PATH = path.join(
  THIS_DIR,
  'h3_reference_catalogs.json',
);
export const HISTORICAL_CZML_PATH = path.join(
  REPO_ROOT,
  'public',
  'oliv',
  'historical_nodes.czml',
);
export const HISTORICAL_PMTILES_PATH = path.join(
  REPO_ROOT,
  'public',
  'oliv',
  'historical_nodes.pmtiles',
);

export const CATALOG_DEFINITIONS = Object.freeze([
  {
    id: 'antiquarian_sidereal',
    title: 'Primary Antiquarian & Sidereal Potential Catalog',
    shortLabel: 'Antiquarian / Sidereal',
    color: '#D4AF37',
    description:
      'Primary-source chronological & physical archives: Whiston (1696), Newton (1728), Jackson (1752), Greswell (1852), Proctor, Dayton C. Miller (1925/1933) sidereal apex, and Aharonov-Bohm (1959).',
  },
  {
    id: 'evolv2k_sulfate',
    title: 'eVolv2k Bipolar Ice-Core Volcanic Sulfate & Dust-Veil Spikes',
    shortLabel: 'eVolv2k Sulfate',
    color: '#F97316',
    description:
      'Bipolar Greenland/Antarctic ice-core volcanic sulfate and dust-veil spikes including 536–540 CE, 1257 Samalas, 1815 Tambora, 1883 Krakatoa, 1902 Pelée/Santa María, and Holocene benchmarks.',
  },
  {
    id: 'miyake_cosmogenic',
    title: 'Cosmogenic Tree-Ring 14C / 10Be Miyake Radiation Spikes',
    shortLabel: 'Miyake 14C/10Be',
    color: '#A855F7',
    description:
      'Verified extreme solar-proton / cosmogenic radiocarbon & beryllium-10 spikes (5259 BCE, 663 BCE, 774 CE, 993 CE, 1054 CE).',
  },
  {
    id: 'gvp_holocene',
    title: 'Smithsonian GVP Holocene VEI >= 4 Benchmark Eruptions',
    shortLabel: 'GVP Holocene',
    color: '#EF4444',
    description:
      'Smithsonian Global Volcanism Program Holocene caldera-forming & VEI >= 4 benchmark eruptions.',
  },
  {
    id: 'noaa_megathrust',
    title: 'NOAA NCEI Historical Megathrust Earthquakes & Tsunamis',
    shortLabel: 'NOAA Megathrust',
    color: '#06B6D4',
    description:
      'NOAA NCEI Global Significant Earthquake & Tsunami catalog (2150 BCE – Present) for multi-century seismic recurrence & CSEP-532 cross-checks.',
  },
  {
    id: 'nasa_eclipse_darkenings',
    title: 'NASA Five Millennium Eclipse Canon vs Non-Lunar Solar Darkenings',
    shortLabel: 'NASA Eclipses',
    color: '#FACC15',
    description:
      'NASA JPL Five Millennium Solar/Lunar Eclipse ephemeris anchors contrasted against chronicled non-lunar solar darkenings (1135 BCE, 721 BCE, 583 BCE, 540 CE, 1314 CE, 1764 CE).',
  },
  {
    id: 'fortean_antiquarian',
    title: 'Fortean / Primary Antiquarian (1561–1920) Celestial & Fallout Logs',
    shortLabel: 'Fortean 1561–1920',
    color: '#38BDF8',
    description:
      'Primary 1561–1920 celestial, geomagnetic, and atmospheric fallout logs (1561 Nuremberg, 1665 Stralsund, 1752, 1808, 1859 Carrington, 1890, 1908 Tunguska, 1913 Great Meteor Procession).',
  },
  {
    id: 'biological_biosphere',
    title: 'Biological & High-Pressure Biosphere Anomalies',
    shortLabel: 'Biological / Biosphere',
    color: '#22C55E',
    description:
      'Berezovka & Lyakhovsky flash-frozen mammoths, Commentry hyperbaric Meganeura paleobiology, 19th-century ossiferous fissure caverns, and geomagnetic/VIIRS pelagic mass-stranding & milky-sea H3 benchmarks.',
  },
  {
    id: 'ground_anti_uniformitarian',
    title: 'Ground, Megalithic & Anti-Uniformitarian Earth',
    shortLabel: 'Ground / Megalithic',
    color: '#EAB308',
    description:
      'Scottish >1,050C plasma-vitrified forts (Craig Phadrig, Tap o Noth), Joggins & Yellowstone polystrate rapid-burial sites, LIDAR megalithic complexes, and Great-Circle monumental alignments.',
  },
  {
    id: 'phoenix_1009_1870',
    title:
      'In-Between Phoenix Aerial, Darkness & Cataclysmic Series (1009–1870)',
    shortLabel: 'Phoenix 1009–1870',
    color: '#F43F5E',
    description:
      'Chronicled 1009–1870 solar darkenings, sky orbs/rods, sulfur rain, air-hissing quakes, 1551->1755 Lisbon 204yr / 2,448mo pair, 1561->1752 191yr (1656.5 midpoint), 1833 Leonids, 1847->2040 193yr, and 1870 luminous anomalies.',
  },
]);

const RAW_ARCHIVE_NODES = [
  // ── 0. Primary Antiquarian & Sidereal Potential Catalog ──
  {
    id: 'ant-whiston-1696',
    catalogId: 'antiquarian_sidereal',
    title: 'William Whiston (1696) — A New Theory of the Earth',
    year: 1696,
    displayDate: '1696 CE',
    eventDateIso: '1696-06-01',
    lat: 51.5074,
    lon: -0.1278,
    epistemicBadge: 'COMPETING_HYPOTHESIS',
    primarySource:
      'Whiston, W. (1696), London — Cometary Flood & 360-Day Orbital Shift Hypothesis',
    summary:
      'Early Royal Society mathematical treatise linking ancient 360-day calendar records to close cometary orbital perturbations.',
    tags: ['whiston', '1696', '360-day', 'antiquarian'],
  },
  {
    id: 'ant-newton-1728',
    catalogId: 'antiquarian_sidereal',
    title: 'Isaac Newton (1728) — Chronology of Ancient Kingdoms Amended',
    year: 1728,
    displayDate: '1728 CE',
    eventDateIso: '1728-01-01',
    lat: 52.2053,
    lon: 0.1218,
    epistemicBadge: 'VERIFIED_ARITHMETIC_IDENTITY',
    primarySource:
      'Newton, I. (1728), London — Precessional Equinoctial Colure Chronology',
    summary:
      'Posthumous astronomical chronology anchoring ancient Mediterranean dynasties via Hipparchus and Eudoxus equinoctial precession.',
    tags: ['newton', '1728', 'precession', 'chronology'],
  },
  {
    id: 'ant-jackson-1752',
    catalogId: 'antiquarian_sidereal',
    title: 'John Jackson (1752) — Chronological Antiquities',
    year: 1752,
    displayDate: '1752 CE',
    eventDateIso: '1752-09-14',
    lat: 52.6369,
    lon: -1.1398,
    epistemicBadge: 'COMPETING_HYPOTHESIS',
    primarySource:
      'Jackson, J. (1752), London — Synchronized Chaldean, Egyptian & Phoenician Annals',
    summary:
      'Three-volume antiquarian collation comparing Egyptian Sothic, Chaldean, and Septuagint historical epoch lengths.',
    tags: ['jackson', '1752', 'antiquarian', 'annals'],
  },
  {
    id: 'ant-greswell-1852',
    catalogId: 'antiquarian_sidereal',
    title: 'Edward Greswell (1852) — Fasti Temporis Catholici',
    year: 1852,
    displayDate: '1852 CE',
    eventDateIso: '1852-03-21',
    lat: 51.752,
    lon: -1.2577,
    epistemicBadge: 'VERIFIED_ARITHMETIC_IDENTITY',
    primarySource:
      'Greswell, E. (1852), Oxford University Press — Origines Kalendariae',
    summary:
      'Exhaustive Oxford calendrical tables tracing primitive 360-day and 365-day luni-solar intercalation cycles across antiquity.',
    tags: ['greswell', '1852', 'oxford', 'kalendariae'],
  },
  {
    id: 'ant-proctor-1883',
    catalogId: 'antiquarian_sidereal',
    title: 'Richard A. Proctor — 360-Day Year & Catastrophic Geology Archives',
    year: 1883,
    displayDate: '1870–1888 CE',
    eventDateIso: '1883-01-01',
    lat: 51.5155,
    lon: -0.1419,
    epistemicBadge: 'COMPETING_HYPOTHESIS',
    primarySource:
      'Proctor, R. A. (1870–1888), London — The Great Pyramid & Ancient Calendars',
    summary:
      'Victorian astronomical and geodetic archive examining 360-day civil year traditions, Great Pyramid meridian alignment, and catastrophic geology.',
    tags: ['proctor', '360-day', 'geodesy', 'catastrophism'],
  },
  {
    id: 'ant-miller-1933',
    catalogId: 'antiquarian_sidereal',
    title:
      'Dayton C. Miller (1925/1933) — Mount Wilson Sidereal Apex (~208 km/s)',
    year: 1933,
    displayDate: '1925 / 1933 CE',
    eventDateIso: '1933-07-01',
    lat: 34.2258,
    lon: -118.0572,
    epistemicBadge: 'COMPETING_HYPOTHESIS',
    primarySource:
      'Miller, D. C. (1933), Rev. Mod. Phys. 5(3), 203–242 — Mount Wilson Interferometer',
    summary:
      '200,000+ interferometer readings at Mount Wilson reporting ~208 km/s cosmic drift toward Dorado/Mensa apex RA 4h 54m, Dec -70° 33′ (thermally debated vs modern CMB dipole).',
    tags: ['miller', '1925', '1933', 'dorado', 'mensa', 'sidereal-apex'],
  },
  {
    id: 'ant-aharonov-bohm-1959',
    catalogId: 'antiquarian_sidereal',
    title: 'Aharonov–Bohm (1959) — Electromagnetic Potential Phase Action',
    year: 1959,
    displayDate: '1959 CE',
    eventDateIso: '1959-08-01',
    lat: 51.4545,
    lon: -2.5879,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource:
      'Aharonov, Y. & Bohm, D. (1959), Phys. Rev. 115, 485 — University of Bristol',
    summary:
      'Experimentally verified quantum phase shift produced by electromagnetic vector/scalar potentials A and phi in regions of zero E and B field.',
    tags: [
      'aharonov-bohm',
      '1959',
      'electromagnetic-potential',
      'quantum-phase',
    ],
  },

  // ── (i) eVolv2k Bipolar Greenland/Antarctic Ice-Core Volcanic Sulfate Spikes ──
  {
    id: 'evolv-1628bce-thera',
    catalogId: 'evolv2k_sulfate',
    title:
      'eVolv2k Holocene Spike — Late Bronze Age Bipolar Sulfate (~1628 BCE)',
    year: -1627,
    displayDate: '1628 BCE',
    eventDateIso: '-1627-06-15',
    lat: 36.404,
    lon: 25.396,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource:
      'Toohey & Sigl (2017), eVolv2k v3 / GISP2 & EDC Bipolar Ice Cores',
    summary:
      'Major second-millennium BCE bipolar stratospheric sulfur loading correlated with Aniakchak II / Thera tephra debates.',
    tags: ['evolv2k', 'sulfate', 'holocene', '1628bce'],
  },
  {
    id: 'evolv-43bce-okmok',
    catalogId: 'evolv2k_sulfate',
    title: 'eVolv2k 43 BCE — Okmok II Caldera Bipolar Dust Veil',
    year: -42,
    displayDate: '43 BCE',
    eventDateIso: '-0042-02-01',
    lat: 53.43,
    lon: -168.13,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource:
      'McConnell et al. (2020), PNAS / eVolv2k Bipolar Sulfate Record',
    summary:
      'Massive Aleutian caldera eruption causing multi-year Mediterranean cooling and Roman Republic crop failures.',
    tags: ['evolv2k', 'okmok', '43bce', 'sulfate'],
  },
  {
    id: 'evolv-536-540ce',
    catalogId: 'evolv2k_sulfate',
    title: 'eVolv2k 536–540 CE — Late Antique Little Ice Age Double Dust Veil',
    year: 536,
    displayDate: '536–540 CE',
    eventDateIso: '0536-03-24',
    lat: 64.06,
    lon: -18.23,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource:
      'Sigl et al. (2015), Nature 523 / eVolv2k Bipolar Ice-Core Composite',
    summary:
      'Twin stratospheric volcanic sulfate injections (536 CE NH + 540 CE tropical bipolar) triggering 18 months of dimmed sunlight across Eurasia.',
    tags: ['evolv2k', '536', '540', 'dust-veil', 'lalia'],
  },
  {
    id: 'evolv-1257-samalas',
    catalogId: 'evolv2k_sulfate',
    title: 'eVolv2k 1257 CE — Mount Samalas (Rinjani) VEI 7 Bipolar Peak',
    year: 1257,
    displayDate: '1257 CE',
    eventDateIso: '1257-09-01',
    lat: -8.41,
    lon: 116.46,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource:
      'Lavigne et al. (2013), PNAS / eVolv2k v3 (#1 Common Era Sulfate Spike)',
    summary:
      'Largest volcanic stratospheric sulfur injection of the Common Era (~59 Tg S), marking onset of Little Ice Age cooling.',
    tags: ['evolv2k', '1257', 'samalas', 'vei7'],
  },
  {
    id: 'evolv-1458-kuwae',
    catalogId: 'evolv2k_sulfate',
    title: 'eVolv2k 1453/1458 CE — Bipolar Tropical Sulfate Spike (Kuwae Era)',
    year: 1458,
    displayDate: '1458 CE',
    eventDateIso: '1458-01-01',
    lat: -16.83,
    lon: 168.54,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource:
      'Toohey & Sigl (2017), eVolv2k v3 — Second Largest Common Era Bipolar Spike',
    summary:
      'Major mid-15th century tropical bipolar sulfate anomaly preserved in both Greenland NEEM and Antarctic WAIS Divide cores.',
    tags: ['evolv2k', '1458', 'kuwae', 'sulfate'],
  },
  {
    id: 'evolv-1783-laki',
    catalogId: 'evolv2k_sulfate',
    title: 'eVolv2k 1783 CE — Laki / Grímsvötn Fissure Dry Fog',
    year: 1783,
    displayDate: '1783 CE',
    eventDateIso: '1783-06-08',
    lat: 64.065,
    lon: -18.226,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource: 'eVolv2k v3 / Thordarson & Self (2003), JGR',
    summary:
      'Eight-month Icelandic flood basalt eruption releasing ~122 Mt SO2 across Europe and anchoring the 1783 -> 1914.5 -> 2046 CE midpoint triple.',
    tags: ['evolv2k', '1783', 'laki', 'midpoint-anchor'],
  },
  {
    id: 'evolv-1815-tambora',
    catalogId: 'evolv2k_sulfate',
    title: 'eVolv2k 1815 CE — Mount Tambora VEI 7 (Year Without a Summer)',
    year: 1815,
    displayDate: '1815 CE',
    eventDateIso: '1815-04-10',
    lat: -8.25,
    lon: 118.0,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource: 'Toohey & Sigl (2017), eVolv2k v3 / Smithsonian GVP',
    summary:
      'Cataclysmic Sumbawa caldera collapse injecting ~28 Tg S into the stratosphere and depressing 1816 Northern Hemisphere summer temperatures.',
    tags: ['evolv2k', '1815', 'tambora', 'vei7'],
  },
  {
    id: 'evolv-1883-krakatoa',
    catalogId: 'evolv2k_sulfate',
    title:
      'eVolv2k 1883 CE — Krakatoa Paroxysmal Eruption & Global Barometric Wave',
    year: 1883,
    displayDate: '1883 CE',
    eventDateIso: '1883-08-27',
    lat: -6.102,
    lon: 105.423,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource: 'Royal Society Krakatoa Committee (1888) / eVolv2k v3',
    summary:
      'VEI 6 Sunda Strait caldera eruption generating global Lamb acoustic waves recorded 7 times around Earth and multi-year twilight dust veils.',
    tags: ['evolv2k', '1883', 'krakatoa', 'vei6'],
  },
  {
    id: 'evolv-1902-pelee-santamaria',
    catalogId: 'evolv2k_sulfate',
    title: 'eVolv2k 1902 CE — Mount Pelée & Santa María Twin Sulfate Pulse',
    year: 1902,
    displayDate: '1902 CE',
    eventDateIso: '1902-05-08',
    lat: 14.81,
    lon: -61.17,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource:
      'eVolv2k v3 / Smithsonian GVP (Pelée May 1902 & Santa María Oct 1902 VEI 6)',
    summary:
      'Caribbean and Central American 1902 volcanic cluster (Pelée, La Soufrière, Santa María VEI 6) producing sharp bipolar ice-core sulfate markers.',
    tags: ['evolv2k', '1902', 'pelee', 'santa-maria'],
  },

  // ── (ii) Cosmogenic Tree-Ring 14C / 10Be Miyake Radiation Spikes ──
  {
    id: 'miyake-5259bce',
    catalogId: 'miyake_cosmogenic',
    title: 'Miyake Event 5259 BCE — Global Tree-Ring 14C Excursion',
    year: -5258,
    displayDate: '5259 BCE',
    eventDateIso: '-5258-06-01',
    lat: 46.55,
    lon: 7.98,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource:
      'Brehm et al. (2022), Nature Geoscience — Alpine Larch & Bristlecone 14C',
    summary:
      'Rapid ~15–20 per-mil annual atmospheric radiocarbon surge recorded synchronously in European and North American Holocene dendrochronologies.',
    tags: ['miyake', '5259bce', '14c', 'cosmogenic'],
  },
  {
    id: 'miyake-663bce',
    catalogId: 'miyake_cosmogenic',
    title: 'Miyake Event 663 BCE — Bipolar 10Be / 36Cl / 14C Super-SEP',
    year: -662,
    displayDate: '663 BCE',
    eventDateIso: '-0662-06-01',
    lat: 72.58,
    lon: -38.48,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource:
      'O’Hare et al. (2019), PNAS — Greenland GRIP/NGRIP 10Be & 36Cl',
    summary:
      'Extreme solar energetic particle (SEP) bombardment roughly 10x larger than the 1956 GLE, preserved simultaneously in polar ice and global tree rings.',
    tags: ['miyake', '663bce', '10be', '14c'],
  },
  {
    id: 'miyake-774ce',
    catalogId: 'miyake_cosmogenic',
    title: 'Miyake Event 774 CE — Archetypal Global 14C / 10Be Spike',
    year: 774,
    displayDate: '774 CE',
    eventDateIso: '0774-06-01',
    lat: 30.34,
    lon: 130.52,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource:
      'Miyake et al. (2012), Nature 486 — Yakushima Cedar & Global Tree Rings',
    summary:
      'Sharp +12 per-mil single-year 14C jump corroborated worldwide and in Antarctic/Greenland 10Be ice layers.',
    tags: ['miyake', '774ce', '14c', '10be'],
  },
  {
    id: 'miyake-993ce',
    catalogId: 'miyake_cosmogenic',
    title: 'Miyake Event 993 CE — Bipolar Cosmogenic Radiation Spike',
    year: 993,
    displayDate: '993 CE',
    eventDateIso: '0993-06-01',
    lat: -75.1,
    lon: 123.35,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource: 'Miyake et al. (2013), Nature Communications / Dome C 10Be',
    summary:
      'Confirmed global annual 14C & 10Be spike providing an exact single-year radiocarbon tie-point for Viking-era chronology.',
    tags: ['miyake', '993ce', '14c', '10be'],
  },
  {
    id: 'miyake-1054ce',
    catalogId: 'miyake_cosmogenic',
    title: '1054 CE — SN 1054 Crab Supernova & Cosmogenic Benchmark',
    year: 1054,
    displayDate: '1054 CE',
    eventDateIso: '1054-07-04',
    lat: 34.797,
    lon: 114.307,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource:
      'Song Dynasty Astronomical Records (Kaifeng) & IntCal20 14C Benchmark',
    summary:
      'Historical naked-eye galactic supernova benchmark used to calibrate 11th-century annual tree-ring 14C sensitivity against solar proton spikes.',
    tags: ['miyake', '1054ce', 'sn1054', '14c'],
  },

  // ── (iii) Smithsonian GVP Holocene VEI >= 4 Benchmark Eruptions ──
  {
    id: 'gvp-mazama-5677bce',
    catalogId: 'gvp_holocene',
    title: 'Smithsonian GVP — Mount Mazama / Crater Lake (VEI 7, ~5677 BCE)',
    year: -5676,
    displayDate: '5677 BCE',
    eventDateIso: '-5676-06-01',
    lat: 42.944,
    lon: -122.109,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource: 'Smithsonian Global Volcanism Program (GVP #322160)',
    summary:
      'Cataclysmic Cascade Arc caldera collapse ejecting ~150 km3 of tephra across western North America.',
    tags: ['gvp', 'mazama', 'vei7', 'holocene'],
  },
  {
    id: 'gvp-kikai-5300bce',
    catalogId: 'gvp_holocene',
    title:
      'Smithsonian GVP — Kikai Caldera Akahoya Eruption (VEI 7, ~5300 BCE)',
    year: -5299,
    displayDate: '5300 BCE',
    eventDateIso: '-5299-06-01',
    lat: 30.793,
    lon: 130.305,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource: 'Smithsonian Global Volcanism Program (GVP #282060)',
    summary:
      'Submarine Ryukyu Arc super-eruption (~170 km3 DRE) blanketing southern Japan in Akahoya ash.',
    tags: ['gvp', 'kikai', 'vei7', 'holocene'],
  },
  {
    id: 'gvp-vesuvius-79ce',
    catalogId: 'gvp_holocene',
    title: 'Smithsonian GVP — Mount Vesuvius Plinian Eruption (VEI 5, 79 CE)',
    year: 79,
    displayDate: '79 CE',
    eventDateIso: '0079-08-24',
    lat: 40.821,
    lon: 14.426,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource:
      'Smithsonian GVP (#211020) & Pliny the Younger Epistulae VI.16',
    summary:
      'Archetypal Plinian column and pyroclastic density currents burying Pompeii and Herculaneum.',
    tags: ['gvp', 'vesuvius', 'vei5', '79ce'],
  },
  {
    id: 'gvp-taupo-232ce',
    catalogId: 'gvp_holocene',
    title: 'Smithsonian GVP — Taupo Hatepe Caldera Eruption (VEI 7, 232 CE)',
    year: 232,
    displayDate: '232 CE',
    eventDateIso: '0232-04-01',
    lat: -38.82,
    lon: 175.98,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource:
      'Smithsonian GVP (#241070) — Hogg et al. Tree-Ring Radiocarbon Date',
    summary:
      'Most violent eruption globally of the last 5,000 years (~120 km3 tephra) across New Zealand’s North Island.',
    tags: ['gvp', 'taupo', 'vei7', '232ce'],
  },
  {
    id: 'gvp-paektu-946ce',
    catalogId: 'gvp_holocene',
    title: 'Smithsonian GVP — Mount Paektu Millennium Eruption (VEI 7, 946 CE)',
    year: 946,
    displayDate: '946 CE',
    eventDateIso: '0946-11-01',
    lat: 42.006,
    lon: 128.055,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource:
      'Smithsonian GVP (#305060) / Oppenheimer et al. (2017) 774-CE Tree-Ring Lock',
    summary:
      'Late-autumn 946 CE caldera eruption anchored to exact calendar year via the 774 CE Miyake 14C tree-ring marker.',
    tags: ['gvp', 'paektu', 'vei7', '946ce'],
  },
  {
    id: 'gvp-pinatubo-1991ce',
    catalogId: 'gvp_holocene',
    title:
      'Smithsonian GVP — Mount Pinatubo Climactic Eruption (VEI 6, 1991 CE)',
    year: 1991,
    displayDate: '1991 CE',
    eventDateIso: '1991-06-15',
    lat: 15.13,
    lon: 120.35,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource: 'Smithsonian GVP (#273083) / USGS Instrumental Benchmark',
    summary:
      'Best-instrumented VEI 6 stratospheric sulfur injection (~17 Mt SO2), cooling global troposphere by ~0.5°C in 1992–1993.',
    tags: ['gvp', 'pinatubo', 'vei6', '1991'],
  },
  {
    id: 'gvp-hunga-2022ce',
    catalogId: 'gvp_holocene',
    title: 'Smithsonian GVP — Hunga Tonga–Hunga Haʻapai (VEI 5–6, 2022 CE)',
    year: 2022,
    displayDate: '2022 CE',
    eventDateIso: '2022-01-15',
    lat: -20.536,
    lon: -175.382,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource:
      'Smithsonian GVP (#243040) / Himawari-8 & Ionospheric TEC Telemetry',
    summary:
      'Submarine caldera explosion reaching 57 km mesospheric altitude, injecting ~146 Tg H2O vapor and global ionospheric Lamb waves.',
    tags: ['gvp', 'hunga-tonga', 'vei6', '2022'],
  },

  // ── (iv) NOAA NCEI Historical Megathrust Earthquakes & Tsunamis (2150 BCE – Present) ──
  {
    id: 'noaa-2150bce-jordan',
    catalogId: 'noaa_megathrust',
    title:
      'NOAA NCEI — 2150 BCE Jordan Valley Early Historical Earthquake Anchor',
    year: -2149,
    displayDate: '2150 BCE',
    eventDateIso: '-2149-01-01',
    lat: 31.8,
    lon: 35.5,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource:
      'NOAA NCEI Significant Earthquake Database (Earliest Catalog Entry, 2150 BCE)',
    summary:
      'Opening chronological anchor of the NOAA NCEI global significant earthquake catalog along the Dead Sea Transform fault.',
    tags: ['noaa', '2150bce', 'dead-sea-transform'],
  },
  {
    id: 'noaa-365ce-crete',
    catalogId: 'noaa_megathrust',
    title:
      'NOAA NCEI — 365 CE Crete Hellenic Arc Megathrust & Alexandria Tsunami',
    year: 365,
    displayDate: '365 CE',
    eventDateIso: '0365-07-21',
    lat: 35.2,
    lon: 23.6,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource:
      'NOAA NCEI Tsunami & Earthquake Catalog / Ammianus Marcellinus',
    summary:
      'M8.5+ Hellenic subduction rupture lifting western Crete up to 9 m and devastating Alexandria across the Eastern Mediterranean.',
    tags: ['noaa', '365ce', 'crete', 'tsunami'],
  },
  {
    id: 'noaa-1700ce-cascadia',
    catalogId: 'noaa_megathrust',
    title: 'NOAA NCEI — 1700 CE Cascadia Megathrust & Japanese Orphan Tsunami',
    year: 1700,
    displayDate: '1700 CE',
    eventDateIso: '1700-01-26',
    lat: 45.0,
    lon: -125.0,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource:
      'NOAA NCEI / Satake et al. (1996), Nature — 26 Jan 1700 21:00 PST Lock',
    summary:
      'Full-margin M9.0 Cascadia subduction zone rupture timed to the hour by Japanese coastal tsunami records.',
    tags: ['noaa', '1700', 'cascadia', 'm9'],
  },
  {
    id: 'noaa-1755ce-lisbon',
    catalogId: 'noaa_megathrust',
    title: 'NOAA NCEI — 1755 CE Great Lisbon Earthquake & Atlantic Tsunami',
    year: 1755,
    displayDate: '1755 CE',
    eventDateIso: '1755-11-01',
    lat: 36.0,
    lon: -11.0,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource: 'NOAA NCEI Significant Earthquake & Tsunami Database',
    summary:
      'M8.5–9.0 Azores–Gibraltar transform rupture generating trans-Atlantic tsunami waves reaching Brazil and the Caribbean.',
    tags: ['noaa', '1755', 'lisbon', 'tsunami'],
  },
  {
    id: 'noaa-1811-newmadrid',
    catalogId: 'noaa_megathrust',
    title: 'NOAA NCEI — 1811–1812 CE New Madrid Intraplate Sequence',
    year: 1811,
    displayDate: '1811–1812 CE',
    eventDateIso: '1811-12-16',
    lat: 36.59,
    lon: -89.53,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource: 'NOAA NCEI / USGS Intraplate Seismic Sequence Benchmark',
    summary:
      'Series of M7.5–8.1 continental intraplate ruptures along the Reelfoot Rift felt over 2.5 million km2.',
    tags: ['noaa', '1811', 'new-madrid', 'intraplate'],
  },
  {
    id: 'noaa-1960-valdivia',
    catalogId: 'noaa_megathrust',
    title: 'NOAA NCEI — 1960 CE Valdivia Chile Megathrust (Mw 9.5)',
    year: 1960,
    displayDate: '1960 CE',
    eventDateIso: '1960-05-22',
    lat: -38.143,
    lon: -73.407,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource:
      'NOAA NCEI / USGS Instrumental Record (Largest Recorded Mw 9.5)',
    summary:
      'Largest instrumentally recorded earthquake (Mw 9.5), triggering a Pacific-wide tsunami hitting Hawaii, Japan, and Australia.',
    tags: ['noaa', '1960', 'valdivia', 'mw9.5'],
  },
  {
    id: 'noaa-2004-sumatra',
    catalogId: 'noaa_megathrust',
    title: 'NOAA NCEI — 2004 CE Sumatra–Andaman Megathrust (Mw 9.1–9.3)',
    year: 2004,
    displayDate: '2004 CE',
    eventDateIso: '2004-12-26',
    lat: 3.295,
    lon: 95.982,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource: 'NOAA NCEI / USGS / Global CMT',
    summary:
      '1,300 km Indian Ocean subduction rupture generating trans-oceanic tsunami and measurable Earth length-of-day shift.',
    tags: ['noaa', '2004', 'sumatra', 'mw9.1'],
  },
  {
    id: 'noaa-2011-tohoku',
    catalogId: 'noaa_megathrust',
    title: 'NOAA NCEI — 2011 CE Tōhoku Japan Megathrust (Mw 9.1)',
    year: 2011,
    displayDate: '2011 CE',
    eventDateIso: '2011-03-11',
    lat: 38.297,
    lon: 142.373,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource: 'NOAA NCEI / USGS / JMA',
    summary:
      'Japan Trench Mw 9.1 megathrust with pre-rupture b-value drop telemetry benchmarked in CSEP-532 ENG_07.',
    tags: ['noaa', '2011', 'tohoku', 'mw9.1'],
  },

  // ── (v) NASA Five Millennium Eclipse Canon vs Recorded Non-Lunar Solar Darkenings ──
  {
    id: 'eclipse-1135bce-darkening',
    catalogId: 'nasa_eclipse_darkenings',
    title: '1135 BCE — Chronicled Non-Lunar Solar Darkening vs NASA Canon',
    year: -1134,
    displayDate: '1135 BCE',
    eventDateIso: '-1134-06-01',
    lat: 37.9838,
    lon: 23.7275,
    epistemicBadge: 'COMPETING_HYPOTHESIS',
    primarySource:
      'NASA Five Millennium Canon (Espenak & Meeus) vs Antiquarian Darkening Logs',
    summary:
      'Chronicled Mediterranean horizon dimming outside local lunar-shadow totality tracks, flagged for atmospheric aerosol vs occultation review.',
    tags: ['nasa-eclipse', '1135bce', 'non-lunar-darkening'],
  },
  {
    id: 'eclipse-721bce-babylon',
    catalogId: 'nasa_eclipse_darkenings',
    title:
      '721 BCE — Babylonian Lunar Eclipse Canon Anchor (March 19, 721 BCE)',
    year: -720,
    displayDate: '721 BCE',
    eventDateIso: '-0720-03-19',
    lat: 32.5364,
    lon: 44.4208,
    epistemicBadge: 'VERIFIED_ARITHMETIC_IDENTITY',
    primarySource:
      'NASA JPL Five Millennium Lunar Eclipse Canon / Ptolemy Almagest IV.6',
    summary:
      'Earliest precisely timed total lunar eclipse recorded at Babylon (Marduk-apla-iddina II Year 1), fixing ancient Delta-T ephemerides.',
    tags: ['nasa-eclipse', '721bce', 'babylon', 'almagest'],
  },
  {
    id: 'eclipse-583bce-darkening',
    catalogId: 'nasa_eclipse_darkenings',
    title: '583 BCE — Non-Lunar Darkening Contrast vs 585 BCE Thales Eclipse',
    year: -582,
    displayDate: '583 BCE',
    eventDateIso: '-0582-05-28',
    lat: 40.1,
    lon: 34.8,
    epistemicBadge: 'COMPETING_HYPOTHESIS',
    primarySource:
      'NASA Five Millennium Solar Eclipse Canon vs Archaix / Antiquarian Chronology',
    summary:
      'Compares the NASA May 28, 585 BCE Anatolian totality corridor with 583 BCE non-lunar darkening citations.',
    tags: ['nasa-eclipse', '583bce', 'thales', 'non-lunar-darkening'],
  },
  {
    id: 'eclipse-540ce-procopius',
    catalogId: 'nasa_eclipse_darkenings',
    title: '540 CE — Procopius Prolonged Solar Dimming (Non-Lunar Dust Veil)',
    year: 540,
    displayDate: '540 CE',
    eventDateIso: '0540-06-20',
    lat: 41.0082,
    lon: 28.9784,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource:
      'Procopius (Wars IV.14) / NASA Eclipse Canon (Jun 20 540 CE + Aerosol Dimming)',
    summary:
      'Constantinople multi-month solar dimming explicitly distinguished from brief lunar-shadow eclipses and corroborated by eVolv2k 536–540 CE sulfate.',
    tags: ['nasa-eclipse', '540ce', 'procopius', 'dust-veil'],
  },
  {
    id: 'eclipse-1314ce-darkening',
    catalogId: 'nasa_eclipse_darkenings',
    title: '1314 CE — Medieval Solar Darkening Outside Totality Corridor',
    year: 1314,
    displayDate: '1314 CE',
    eventDateIso: '1314-04-15',
    lat: 48.8566,
    lon: 2.3522,
    epistemicBadge: 'COMPETING_HYPOTHESIS',
    primarySource:
      'NASA Five Millennium Canon vs 14th-Century European Annalistic Darkenings',
    summary:
      'Chronicled European solar obscuration preceding the 1315–1317 Great Famine contrasted against NASA Saros shadow geometry.',
    tags: ['nasa-eclipse', '1314ce', 'non-lunar-darkening'],
  },
  {
    id: 'eclipse-1764ce-annular',
    catalogId: 'nasa_eclipse_darkenings',
    title: '1764 CE — Annular Solar Eclipse of April 1, 1764 (Western Europe)',
    year: 1764,
    displayDate: '1764 CE',
    eventDateIso: '1764-04-01',
    lat: 48.8566,
    lon: 2.3522,
    epistemicBadge: 'VERIFIED_ARITHMETIC_IDENTITY',
    primarySource:
      'NASA JPL Five Millennium Solar Eclipse Canon (Saros 128, 1764-04-01)',
    summary:
      'High-precision instrumental European eclipse crossing Lisbon, Paris, and London; serves as a benchmark against 18th-century anomalous sky logs.',
    tags: ['nasa-eclipse', '1764ce', 'saros-128'],
  },

  // ── (vi) Fortean / Primary Antiquarian (1561–1920) Celestial & Atmospheric Fallout Logs ──
  {
    id: 'fortean-1561-nuremberg',
    catalogId: 'fortean_antiquarian',
    title: '1561 CE — Nuremberg Celestial Phenomenon (Hans Glaser Broadsheet)',
    year: 1561,
    displayDate: 'April 14, 1561 CE',
    eventDateIso: '1561-04-14',
    lat: 49.4521,
    lon: 11.0767,
    epistemicBadge: 'COMPETING_HYPOTHESIS',
    primarySource:
      'Glaser, H. (1561), Nuremberg Woodcut Broadsheet (Zentralbibliothek Zürich)',
    summary:
      'Dawn sky phenomenon over Nuremberg describing cylindrical, spherical, and cross-shaped luminous forms (parhelia vs anomalous aerial event).',
    tags: ['fortean', '1561', 'nuremberg', 'broadsheet'],
  },
  {
    id: 'fortean-1665-stralsund',
    catalogId: 'fortean_antiquarian',
    title: '1665 CE — Stralsund Baltic Aerial Phenomenon',
    year: 1665,
    displayDate: 'April 8, 1665 CE',
    eventDateIso: '1665-04-08',
    lat: 54.3091,
    lon: 13.0818,
    epistemicBadge: 'COMPETING_HYPOTHESIS',
    primarySource:
      'Erasmus Francisci (1689) / 1665 Pomeranian Broadsheet Archives',
    summary:
      'Fishermen off Stralsund reported dark disc-like sky forms hovering over St. Nicholas Church followed by physiological malaise.',
    tags: ['fortean', '1665', 'stralsund', 'antiquarian'],
  },
  {
    id: 'fortean-1752-reform-logs',
    catalogId: 'fortean_antiquarian',
    title:
      '1752 CE — British Calendar Reform & Antiquarian Atmospheric Fallout Logs',
    year: 1752,
    displayDate: '1752 CE',
    eventDateIso: '1752-09-14',
    lat: 51.5074,
    lon: -0.1278,
    epistemicBadge: 'COMPETING_HYPOTHESIS',
    primarySource:
      'Philosophical Transactions of the Royal Society (1752) / Gentleman’s Magazine',
    summary:
      '11-day Julian-to-Gregorian calendar step accompanied by recorded anomalous bolide, electrical storm, and dry-fog observations.',
    tags: ['fortean', '1752', 'royal-society', 'calendar-reform'],
  },
  {
    id: 'fortean-1808-skanninge',
    catalogId: 'fortean_antiquarian',
    title: '1808 CE — Skänninge Sweden Aerial Phenomenon (K. G. Wettermark)',
    year: 1808,
    displayDate: 'May 16, 1808 CE',
    eventDateIso: '1808-05-16',
    lat: 58.3951,
    lon: 15.0856,
    epistemicBadge: 'COMPETING_HYPOTHESIS',
    primarySource:
      'Transactions of the Royal Swedish Academy of Sciences (1808)',
    summary:
      'Documented afternoon solar dimming and dark globular objects descending and dissolving over Östergötland leaving soapy residue.',
    tags: ['fortean', '1808', 'skanninge', 'fallout'],
  },
  {
    id: 'fortean-1859-carrington',
    catalogId: 'fortean_antiquarian',
    title: '1859 CE — Carrington Geomagnetic Superstorm (Sept 1–2, 1859)',
    year: 1859,
    displayDate: 'Sept 1–2, 1859 CE',
    eventDateIso: '1859-09-01',
    lat: 51.239,
    lon: -0.205,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource:
      'Carrington, R. C. (1859), MNRAS 20 / Kew & Colaba Magnetograms',
    summary:
      'White-light solar flare and extreme CME (Dst ~ -1760 nT) igniting telegraph offices and producing equatorial aurorae.',
    tags: ['fortean', '1859', 'carrington', 'geomagnetic'],
  },
  {
    id: 'fortean-1890-fallout',
    catalogId: 'fortean_antiquarian',
    title: '1890 CE — Late-19th-Century Fortean Fallout & Bolide Cluster',
    year: 1890,
    displayDate: '1890 CE',
    eventDateIso: '1890-05-02',
    lat: 40.7128,
    lon: -74.006,
    epistemicBadge: 'COMPETING_HYPOTHESIS',
    primarySource:
      'Fort, C. (1919), The Book of the Damned / Monthly Weather Review (1890)',
    summary:
      'Documented 1890 anomalous precipitation, metallic/organic atmospheric fallout, and bright daylight fireball cluster across North America and Europe.',
    tags: ['fortean', '1890', 'fallout', 'bolide'],
  },
  {
    id: 'fortean-1908-tunguska',
    catalogId: 'fortean_antiquarian',
    title: '1908 CE — Tunguska Atmospheric Airburst (June 30, 1908)',
    year: 1908,
    displayDate: 'June 30, 1908 CE',
    eventDateIso: '1908-06-30',
    lat: 60.886,
    lon: 101.894,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource:
      'Kulik Expeditions / Irkutsk Seismogram & UK Microbarograph Networks (1908)',
    summary:
      '~10–15 Mt atmospheric airburst over Podkamennaya Tunguska flattening ~2,150 km2 of Siberian taiga and triggering Eurasian bright nights.',
    tags: ['fortean', '1908', 'tunguska', 'airburst'],
  },
  {
    id: 'fortean-1913-meteor-procession',
    catalogId: 'fortean_antiquarian',
    title: '1913 CE — Great Meteor Procession of February 9, 1913',
    year: 1913,
    displayDate: 'Feb 9, 1913 CE',
    eventDateIso: '1913-02-09',
    lat: 43.6532,
    lon: -79.3832,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource:
      'Chant, C. A. (1913), JRASC 7 — Saskatchewan to Bermuda Grazing Bolide Train',
    summary:
      'Slow-moving horizontal earth-grazing procession of dozens of luminous fireballs tracked across ~11,000 km from Canada past Bermuda to the South Atlantic.',
    tags: ['fortean', '1913', 'meteor-procession', 'bolide'],
  },

  // ── (vii) Biological & High-Pressure Biosphere (`biological_biosphere`) ──
  {
    id: 'bio-berezovka-1901',
    catalogId: 'biological_biosphere',
    title: 'Berezovka Mammoth Flash-Freeze Site (1901 Excavation)',
    year: 1901,
    displayDate: '1901 CE',
    eventDateIso: '1901-09-01',
    lat: 67.15,
    lon: 154.0,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource:
      'Herz, O. F. (1904), Imperial Academy of Sciences St. Petersburg — Berezovka River',
    summary:
      'Permafrost mammoth carcass preserved upright with unchewed temperate buttercups (Ranunculus) and sedges in its mouth/stomach, indicating rapid asphyxiation & burial.',
    tags: ['biological', 'berezovka', 'mammoth', 'cryo-flora', '1901'],
  },
  {
    id: 'bio-lyakhovsky-mammoth',
    catalogId: 'biological_biosphere',
    title: 'Lyakhovsky Islands Permafrost Mammoth & Cryo-Flora Deposit',
    year: 1770,
    displayDate: '1770 CE',
    eventDateIso: '1770-06-01',
    lat: 73.33,
    lon: 141.9,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource:
      'New Siberian Islands Paleontological Surveys / Grigoriev et al. (2013)',
    summary:
      'High-Arctic bonebed and permafrost carcasses preserving soft tissue, liquid-like blood residue, and subtropical-temperate pollen strata inside Arctic ice wedges.',
    tags: ['biological', 'lyakhovsky', 'mammoth', 'permafrost'],
  },
  {
    id: 'bio-commentry-meganeura',
    catalogId: 'biological_biosphere',
    title: 'Commentry Basin — Giant Meganeura Hyperbaric Paleobiology',
    year: 1885,
    displayDate: '1885 CE',
    eventDateIso: '1885-05-01',
    lat: 46.29,
    lon: 2.74,
    epistemicBadge: 'COMPETING_HYPOTHESIS',
    primarySource:
      'Brongniart, C. (1885), Bull. Soc. Amis Sci. Nat. Rouen — Commentry Coal Measures',
    summary:
      'Type locality of ~70 cm wingspan Meganeura monyi griffenflies; tracheal diffusion limits and aerodynamic lift require elevated O2 and/or higher atmospheric density.',
    tags: ['biological', 'commentry', 'meganeura', 'hyperbaric'],
  },
  {
    id: 'bio-ossiferous-fissure-kirkdale',
    catalogId: 'biological_biosphere',
    title: 'Kirkdale & European Catastrophic Ossiferous Fissure Caverns',
    year: 1821,
    displayDate: '1821 CE',
    eventDateIso: '1821-07-01',
    lat: 54.261,
    lon: -0.96,
    epistemicBadge: 'COMPETING_HYPOTHESIS',
    primarySource:
      'Buckland, W. (1823), Reliquiae Diluvianae; Prestwich (1895) Ossiferous Breccias',
    summary:
      '19th-century documentation of limestone fissures packed with disarticulated temperate & tropical megafauna (hippo, hyena, rhino, mammoth) sealed under rapid silt.',
    tags: ['biological', 'ossiferous', 'fissure', 'caverns', '1821'],
  },
  {
    id: 'bio-tasmania-cetacean-stranding',
    catalogId: 'biological_biosphere',
    title: 'Macquarie Harbour Tasmania — Geomagnetic Pelagic Mass-Stranding H3',
    year: 2020,
    displayDate: 'Sept 2020 CE',
    eventDateIso: '2020-09-21',
    lat: -42.33,
    lon: 145.35,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource:
      'Tasmanian DPIPWE (2020) / Vanselow et al. Geomagnetic Solar-Storm Cetacean Studies',
    summary:
      '470+ pilot whales stranded on Macquarie Harbour sandbars; benchmark H3 cell for testing geomagnetic Kp/Bz perturbations and acoustic disorientation co-factors.',
    tags: ['biological', 'stranding', 'cetacean', 'geomagnetic'],
  },
  {
    id: 'bio-somali-milky-sea-viirs',
    catalogId: 'biological_biosphere',
    title:
      'Somali Basin / Indian Ocean — VIIRS DNB Milky Sea Bioluminescence H3',
    year: 2019,
    displayDate: 'Aug 2019 CE',
    eventDateIso: '2019-08-02',
    lat: 7.5,
    lon: 55.0,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource:
      'Miller, S. D. et al. (2021), Sci. Rep. — NOAA VIIRS Day/Night Band Milky Sea Benchmark',
    summary:
      '~100,000 km2 continuous nocturnal oceanic bioluminescence verified via NOAA VIIRS DNB satellite radiance and shipboard logs; reference benchmark for Domain 3.',
    tags: ['biological', 'viirs', 'milky-sea', 'bioluminescence'],
  },

  // ── (viii) Ground, Megalithic & Anti-Uniformitarian Earth (`ground_anti_uniformitarian`) ──
  {
    id: 'gnd-craig-phadrig-vitrified',
    catalogId: 'ground_anti_uniformitarian',
    title: 'Craig Phadrig — Scottish Vitrified Fort (>1,050 C Fused Ramparts)',
    year: -350,
    displayDate: '4th c. BCE',
    eventDateIso: '-0350-01-01',
    lat: 57.482,
    lon: -4.273,
    epistemicBadge: 'COMPETING_HYPOTHESIS',
    primarySource:
      'MacKie, E. (1976); Youngblood et al. (1978), J. Archaeol. Sci. — Vitrified Hillforts',
    summary:
      'Rampart masonry fused into glassy vesicular clinker requiring sustained >1,050-1,200 C thermal flux; contrasted between siege-pyre and plasma/flux-tube hypotheses.',
    tags: ['ground', 'vitrified', 'craig-phadrig', 'scotland', 'plasma'],
  },
  {
    id: 'gnd-tap-o-noth-vitrified',
    catalogId: 'ground_anti_uniformitarian',
    title: "Tap o' Noth — Aberdeenshire High-Temp Vitrified Summit Fort",
    year: -300,
    displayDate: '3rd c. BCE',
    eventDateIso: '-0300-01-01',
    lat: 57.352,
    lon: -2.86,
    epistemicBadge: 'COMPETING_HYPOTHESIS',
    primarySource:
      'Aberdeen University Northern Picts Project / Vitrified Fort Thermal Surveys',
    summary:
      'High-elevation Scottish vitrified hillfort at 563 m displaying melted gneiss/schist wall blocks fused above 1,050 C across an exposed ridge perimeter.',
    tags: ['ground', 'vitrified', 'tap-o-noth', 'scotland'],
  },
  {
    id: 'gnd-joggins-polystrate',
    catalogId: 'ground_anti_uniformitarian',
    title:
      'Joggins Fossil Cliffs — Polystrate Upright Trunk Rapid-Burial Strata',
    year: 1852,
    displayDate: '1852 CE',
    eventDateIso: '1852-08-01',
    lat: 45.692,
    lon: -64.451,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource:
      'Dawson, J. W. & Lyell, C. (1853), Q. J. Geol. Soc. — Nova Scotia Coal Measures',
    summary:
      'Multi-meter upright lycopsid trunks traversing successive sandstone/shale beds, documenting rapid episodic flood sedimentation and liquefaction burial.',
    tags: ['ground', 'joggins', 'polystrate', 'rapid-burial'],
  },
  {
    id: 'gnd-yellowstone-specimen-ridge',
    catalogId: 'ground_anti_uniformitarian',
    title:
      'Yellowstone Specimen Ridge — Polystrate Petrified Volcanic Lahar Strata',
    year: 1878,
    displayDate: '1878 CE',
    eventDateIso: '1878-07-01',
    lat: 44.892,
    lon: -110.221,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource:
      'Holmes, W. H. (1879) / Fritz (1980), Geology — Amethyst Mountain Volcaniclastic Transport',
    summary:
      'Stacked volcanic breccia horizons holding upright rootless silicified trees emplaced by high-energy volcanic lahars and liquefaction pulses.',
    tags: ['ground', 'yellowstone', 'polystrate', 'liquefaction'],
  },
  {
    id: 'gnd-gobekli-tepe-lidar',
    catalogId: 'ground_anti_uniformitarian',
    title: 'Gobekli Tepe & Upper Mesopotamia — Buried Megalithic Enclosure',
    year: -9600,
    displayDate: '9600 BCE',
    eventDateIso: '-9600-01-01',
    lat: 37.2232,
    lon: 38.9224,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource:
      'Schmidt, K. (2006), DAI — Younger Dryas Terminus Limestone T-Pillar Complex',
    summary:
      'Intentionally backfilled 10–20 ton carved limestone T-pillar megaliths positioned at the Younger Dryas boundary (~9600 BCE) mapped via GPR and LIDAR.',
    tags: ['ground', 'megalithic', 'lidar', 'gobekli-tepe'],
  },
  {
    id: 'gnd-amazon-casarabe-lidar',
    catalogId: 'ground_anti_uniformitarian',
    title: 'Llanos de Mojos Casarabe — Amazonian LIDAR Urban Earthwork Complex',
    year: 2022,
    displayDate: '2022 LIDAR',
    eventDateIso: '2022-05-25',
    lat: -14.95,
    lon: -64.85,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource:
      'Prumers, H. et al. (2022), Nature 606 — Airborne LIDAR Monumental Causeways',
    summary:
      'Airborne LIDAR revealing geometric causeways, 22 m terraced pyramids, and radial water reservoirs hidden beneath Amazonian canopy.',
    tags: ['ground', 'lidar', 'megalithic', 'amazon'],
  },
  {
    id: 'gnd-great-circle-giza',
    catalogId: 'ground_anti_uniformitarian',
    title: 'Great Pyramid of Giza — Primary Great-Circle Geodetic Anchor',
    year: -2814,
    displayDate: '2815 BCE (1080 AM)',
    eventDateIso: '-2814-03-21',
    lat: 29.9792,
    lon: 31.1342,
    epistemicBadge: 'VERIFIED_ARITHMETIC_IDENTITY',
    primarySource:
      'Petrie, W. M. F. (1883), The Pyramids and Temples of Gizeh — Exact Cardinal Alignment',
    summary:
      'Primary reference monument aligned within 3 arcminutes of true north; sits on the Giza-Nazca-Ollantaytambo-Easter Island-Angkor-Mohenjo-Daro great circle.',
    tags: ['ground', 'great-circle', 'giza', 'megalithic'],
  },
  {
    id: 'gnd-great-circle-nazca',
    catalogId: 'ground_anti_uniformitarian',
    title: 'Nazca Geoglyphs — Great-Circle Alignment Node',
    year: -200,
    displayDate: '200 BCE',
    eventDateIso: '-0200-01-01',
    lat: -14.739,
    lon: -75.13,
    epistemicBadge: 'VERIFIED_ARITHMETIC_IDENTITY',
    primarySource:
      'Reiche, M. / UNESCO Geodetic Survey — Nazca Pampa Desert Lines',
    summary:
      'High-precision kilometer-scale desert vectors lying along the 30-deg inclined monumental great circle shared with Giza, Ollantaytambo, and Easter Island.',
    tags: ['ground', 'great-circle', 'nazca', 'megalithic'],
  },
  {
    id: 'gnd-great-circle-ollantaytambo',
    catalogId: 'ground_anti_uniformitarian',
    title: 'Ollantaytambo — Andean Cyclopean Granite Terrace Node',
    year: -500,
    displayDate: 'Pre-Inca',
    eventDateIso: '-0500-01-01',
    lat: -13.2584,
    lon: -72.2633,
    epistemicBadge: 'VERIFIED_ARITHMETIC_IDENTITY',
    primarySource:
      'Protzen, J.-P. (1993) — Wall of Six Monoliths Red Porphyry Masonry',
    summary:
      '50+ ton interlocking pink granite monoliths quarried across the Urubamba River; aligns within <0.2 deg of the Giza-Easter Island-Angkor great circle.',
    tags: ['ground', 'great-circle', 'ollantaytambo', 'megalithic'],
  },
  {
    id: 'gnd-great-circle-easter-island',
    catalogId: 'ground_anti_uniformitarian',
    title: 'Rapa Nui (Easter Island) — Pacific Megalithic Great-Circle Node',
    year: 1200,
    displayDate: '1200 CE',
    eventDateIso: '1200-01-01',
    lat: -27.1127,
    lon: -109.3497,
    epistemicBadge: 'VERIFIED_ARITHMETIC_IDENTITY',
    primarySource:
      'Heyerdahl / UNESCO Rapa Nui Survey — Ahu Tongariki & Rano Raraku',
    summary:
      'Remote volcanic Pacific node with fitted basalt masonry at Ahu Vinapu lying cleanly on the Giza-Nazca-Angkor-Mohenjo-Daro great circle.',
    tags: ['ground', 'great-circle', 'easter-island', 'megalithic'],
  },
  {
    id: 'gnd-great-circle-angkor',
    catalogId: 'ground_anti_uniformitarian',
    title: 'Angkor Wat — Hydraulic Temple Complex Great-Circle Node',
    year: 1150,
    displayDate: '1150 CE',
    eventDateIso: '1150-01-01',
    lat: 13.4125,
    lon: 103.867,
    epistemicBadge: 'VERIFIED_ARITHMETIC_IDENTITY',
    primarySource:
      'Evans, D. et al. (2013), PNAS — Airborne LIDAR Greater Angkor Hydraulic Grid',
    summary:
      'Equinox-oriented Cambodian megalithic & LIDAR-mapped hydraulic complex positioned 72 deg of longitude east of Giza on the primary monumental great circle.',
    tags: ['ground', 'great-circle', 'angkor', 'lidar', 'megalithic'],
  },
  {
    id: 'gnd-great-circle-mohenjo-daro',
    catalogId: 'ground_anti_uniformitarian',
    title: 'Mohenjo-Daro — Indus Valley Urban Grid & Great-Circle Node',
    year: -2500,
    displayDate: '2500 BCE',
    eventDateIso: '-2500-01-01',
    lat: 27.3292,
    lon: 68.1389,
    epistemicBadge: 'VERIFIED_ARITHMETIC_IDENTITY',
    primarySource:
      'Marshall, J. (1931) / Wheeler, M. — Indus Civilization Archaeological Survey',
    summary:
      'Planned fired-brick Bronze Age metropolis in Sindh aligned along the Giza-Angkor-Nazca-Easter Island monumental great circle.',
    tags: ['ground', 'great-circle', 'mohenjo-daro', 'megalithic'],
  },

  // ── (ix) In-Between Phoenix Aerial, Darkness & Cataclysmic Series (1009–1870) ──
  {
    id: 'phx-1009-sun-darkening',
    catalogId: 'phoenix_1009_1870',
    title: '1009 CE — Two-Day Non-Lunar Solar Darkening & Sky Portents',
    year: 1009,
    displayDate: '1009 CE',
    eventDateIso: '1009-05-01',
    lat: 48.1351,
    lon: 11.582,
    epistemicBadge: 'COMPETING_HYPOTHESIS',
    primarySource:
      'Annales Quedlinburgenses & Medieval European/Levant Chronicles (1009 CE)',
    summary:
      'Chronicled 2-day anomalous darkening of the sun accompanied by atmospheric dust veils and seismic tremors across Central Europe and the Eastern Mediterranean.',
    tags: ['phoenix', '1009', 'darkening', 'aerial'],
  },
  {
    id: 'phx-1147-sky-flames',
    catalogId: 'phoenix_1009_1870',
    title: '1147 CE — Chronicled Sky Flames & Red Atmospheric Beams',
    year: 1147,
    displayDate: '1147 CE',
    eventDateIso: '1147-10-26',
    lat: 49.4521,
    lon: 11.0767,
    epistemicBadge: 'COMPETING_HYPOTHESIS',
    primarySource: 'European Monastic Annals & Byzantine Chroniclers (1147 CE)',
    summary:
      'Widespread reports of crimson sky flames, luminous aerial pillars, and prolonged twilight glow across Europe and Anatolia.',
    tags: ['phoenix', '1147', 'sky-flames', 'aerial'],
  },
  {
    id: 'phx-1456-naples-orbs',
    catalogId: 'phoenix_1009_1870',
    title: '1456 CE — Naples/Sannio Megathrust Quake & Chronicled Sky Orbs',
    year: 1456,
    displayDate: 'Dec 5, 1456 CE',
    eventDateIso: '1456-12-05',
    lat: 41.29,
    lon: 14.7,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource:
      'Manetti, G. (1457), De Terraemotu / INGV CPTI15 Mw 7.2 Apennine Rupture',
    summary:
      'Catastrophic Mw ~7.2 Southern Italy earthquake (~30,000+ fatalities) accompanied by contemporary chronicles of fiery aerial orbs and luminous beams.',
    tags: ['phoenix', '1456', 'naples', 'quake', 'orbs'],
  },
  {
    id: 'phx-1533-cotopaxi-munster',
    catalogId: 'phoenix_1009_1870',
    title:
      '1533 CE — Cotopaxi Ejected Boulders & Munster Three-Sun Sky Apparitions',
    year: 1533,
    displayDate: '1533 CE',
    eventDateIso: '1533-11-15',
    lat: -0.6838,
    lon: -78.4372,
    epistemicBadge: 'COMPETING_HYPOTHESIS',
    primarySource:
      'Cieza de Leon (1553) Andean Chronicle & Munster 1533 Broadsheet Annals',
    summary:
      'Massive Cotopaxi eruptive boulder shower during the Andean campaign paired with 1533 German chronicles of triple-sun parhelia and fiery sky bands.',
    tags: ['phoenix', '1533', 'cotopaxi', 'munster'],
  },
  {
    id: 'phx-1551-lisbon-red-rods',
    catalogId: 'phoenix_1009_1870',
    title:
      '1551 CE — Lisbon Red Sky Rods (204 yr / 2,448 mo -> 1755 Lisbon Quake)',
    year: 1551,
    displayDate: 'Jan 28, 1551 CE',
    eventDateIso: '1551-01-28',
    lat: 38.7223,
    lon: -9.1393,
    epistemicBadge: 'COMPETING_HYPOTHESIS',
    primarySource:
      'Lycosthenes (1557), Prodigiorum ac Ostentorum Chronicon — 1551 Lisbon Seismic & Aerial Log',
    summary:
      'Luminous red rods and aerial phenomena over Lisbon preceding the 1551 Tagus shock, spaced exactly 204 yrs (2,448 months) ahead of the Nov 1, 1755 Great Lisbon Quake.',
    tags: ['phoenix', '1551', 'lisbon', '204yr', '2448mo'],
  },
  {
    id: 'phx-1561-nuremberg-bridge',
    catalogId: 'phoenix_1009_1870',
    title:
      '1561 CE — Apr 14 Nuremberg Celestial Display (191 yr / 1656.5 Midpoint -> 1752)',
    year: 1561,
    displayDate: 'Apr 14, 1561 CE',
    eventDateIso: '1561-04-14',
    lat: 49.4521,
    lon: 11.0767,
    epistemicBadge: 'COMPETING_HYPOTHESIS',
    primarySource:
      'Glaser, H. (1561), Nuremberg Broadsheet — Exact 191 yr Pair with Apr 15, 1752 Stavanger',
    summary:
      'Dawn array of spheres, cylinders, and black spear-like object over Nuremberg; spans exactly 191 yrs (midpoint 1656.5 CE) to the Apr 15, 1752 Stavanger octagonal star.',
    tags: ['phoenix', '1561', 'nuremberg', '1656.5', '191yr'],
  },
  {
    id: 'phx-1646-sulfur-rain',
    catalogId: 'phoenix_1009_1870',
    title: '1646 CE — Copenhagen & Central Europe Sulfur Rain Fallout',
    year: 1646,
    displayDate: 'May 16, 1646 CE',
    eventDateIso: '1646-05-16',
    lat: 55.6761,
    lon: 12.5683,
    epistemicBadge: 'COMPETING_HYPOTHESIS',
    primarySource:
      'Worm, O. (1655), Museum Wormianum — 1646 Copenhagen Yellow Sulfurous Fallout',
    summary:
      'Documented yellow sulfurous atmospheric precipitation coating streets and roofs in Copenhagen during a heavy spring storm.',
    tags: ['phoenix', '1646', 'sulfur-rain', 'fallout'],
  },
  {
    id: 'phx-1665-stralsund-series',
    catalogId: 'phoenix_1009_1870',
    title: '1665 CE — Apr 8 Stralsund Baltic Aerial Battle & Black Sky Disc',
    year: 1665,
    displayDate: 'Apr 8, 1665 CE',
    eventDateIso: '1665-04-08',
    lat: 54.3091,
    lon: 13.0818,
    epistemicBadge: 'COMPETING_HYPOTHESIS',
    primarySource:
      'Erasmus Francisci (1689) / 1665 Stralsund Pamphlet — Baltic Sea Aerial Apparition',
    summary:
      'Fishermen near Stralsund reported aerial vessel silhouettes followed by a hovering dark plate/disc over St. Nicholas Church and subsequent physical illness.',
    tags: ['phoenix', '1665', 'stralsund', 'aerial'],
  },
  {
    id: 'phx-1752-stavanger-star',
    catalogId: 'phoenix_1009_1870',
    title:
      '1752 CE — Apr 15 Stavanger Octagonal Star (191 yr Pair from 1561 Nuremberg)',
    year: 1752,
    displayDate: 'Apr 15, 1752 CE',
    eventDateIso: '1752-04-15',
    lat: 58.97,
    lon: 5.7331,
    epistemicBadge: 'COMPETING_HYPOTHESIS',
    primarySource:
      'Pontoppidan / Norwegian Chronicles (1752) — Stavanger Geometric Octagonal Star',
    summary:
      'Luminous octagonal star-like geometric apparition observed over Stavanger, Norway exactly 191 yrs (+1 day) after 1561 Nuremberg around the 1656.5 CE midpoint.',
    tags: ['phoenix', '1752', 'stavanger', '1656.5', '191yr'],
  },
  {
    id: 'phx-1755-lisbon-megathrust',
    catalogId: 'phoenix_1009_1870',
    title: '1755 CE — Nov 1 Great Lisbon Earthquake & Tsunami (1551 + 204 yr)',
    year: 1755,
    displayDate: 'Nov 1, 1755 CE',
    eventDateIso: '1755-11-01',
    lat: 36.0,
    lon: -11.0,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource:
      'NOAA NCEI / Royal Society Philosophical Transactions (1756) — Mw 8.5-9.0 Atlantic Rupture',
    summary:
      'All Saints Day Atlantic megathrust rupture & trans-oceanic tsunami; stands 204 yrs (2,448 months) after the Jan 1551 Lisbon red rods and shock.',
    tags: ['phoenix', '1755', 'lisbon', '204yr', 'megathrust'],
  },
  {
    id: 'phx-1763-komarom-hissing-quakes',
    catalogId: 'phoenix_1009_1870',
    title: '1763 CE — Komarom Air-Hissing Quakes & Luminous Globes',
    year: 1763,
    displayDate: 'Jun 28, 1763 CE',
    eventDateIso: '1763-06-28',
    lat: 47.743,
    lon: 18.126,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource:
      'Varga et al. (2001) / 1763 Hungarian Royal Chronicle — M6.3 Komarom Earthquake',
    summary:
      'Strong Pannonian Basin earthquake preceded by roaring/air-hissing atmospheric acoustic discharges and chronicled luminous sky globes.',
    tags: ['phoenix', '1763', 'air-hissing', 'globes', 'quake'],
  },
  {
    id: 'phx-1833-great-leonid-storm',
    catalogId: 'phoenix_1009_1870',
    title:
      '1833 CE — Nov 12-13 Great Leonid Meteor Storm ("Stars Fell Like Snow")',
    year: 1833,
    displayDate: 'Nov 12-13, 1833 CE',
    eventDateIso: '1833-11-13',
    lat: 39.8283,
    lon: -98.5795,
    epistemicBadge: 'VERIFIED_TELEMETRY',
    primarySource:
      'Olmsted, D. (1834), Am. J. Sci. 25 — Great Leonid Storm (>100,000 meteors/hr)',
    summary:
      'Historic 55P/Tempel-Tuttle meteor storm across North America with zenith rates exceeding 100,000-240,000 meteors per hour and sustained luminous trains.',
    tags: ['phoenix', '1833', 'leonid', 'meteor-storm'],
  },
  {
    id: 'phx-1847-193yr-anchor',
    catalogId: 'phoenix_1009_1870',
    title:
      '1847 CE — Geomagnetic & Aerial Transition Anchor (1847 + 193 yr -> 2040)',
    year: 1847,
    displayDate: 'Oct 24, 1847 CE',
    eventDateIso: '1847-10-24',
    lat: 51.4769,
    lon: -0.0005,
    epistemicBadge: 'VERIFIED_ARITHMETIC_IDENTITY',
    primarySource:
      'Greenwich Magnetic Observatory (1847) — Major Solar Cycle 9 Aurora & Telegraph Surge',
    summary:
      'Intense Oct 1847 low-latitude crimson aurora and early telegraph-line ground currents; arithmetic anchor 193 yrs ahead of May 2040 Phoenix window.',
    tags: ['phoenix', '1847', '193yr', '2040', 'aurora'],
  },
  {
    id: 'phx-1870-italy-atlantic-cloud',
    catalogId: 'phoenix_1009_1870',
    title:
      '1870 CE — Italy Glowing Object & Anti-Wind Atlantic Cloud (SS Lady of the Lake)',
    year: 1870,
    displayDate: 'Mar 22, 1870 CE',
    eventDateIso: '1870-03-22',
    lat: 41.9028,
    lon: 12.4964,
    epistemicBadge: 'COMPETING_HYPOTHESIS',
    primarySource:
      'Quarterly Journal of the Royal Meteorological Society (1873) / Italian Bolide Annals (1870)',
    summary:
      '1870 series pairing glowing structured objects over Italy with Capt. Banner log of a circular luminous cloud-like disc moving directly against the Atlantic trade wind.',
    tags: ['phoenix', '1870', 'italy', 'atlantic', 'anti-wind'],
  },
];

export function buildReferenceCatalogDataset() {
  const nodes = RAW_ARCHIVE_NODES.map((n) => ({
    ...n,
    h3Res4: latLonToH3(n.lat, n.lon, 4),
    h3Res7: latLonToH3(n.lat, n.lon, 7),
  }));
  const countsByCatalog = {};
  for (const def of CATALOG_DEFINITIONS) {
    countsByCatalog[def.id] = 0;
  }
  for (const n of nodes) {
    countsByCatalog[n.catalogId] = (countsByCatalog[n.catalogId] || 0) + 1;
  }
  return {
    schemaVersion: 'oliv.phase3b1.h3_reference_catalogs.v1',
    updatedAt: '2026-12-30T00:00:00Z',
    h3Engine: H3_ENGINE_ID,
    catalogCount: CATALOG_DEFINITIONS.length,
    nodeCount: nodes.length,
    catalogs: CATALOG_DEFINITIONS.map((c) => ({
      ...c,
      nodeCount: countsByCatalog[c.id] || 0,
    })),
    nodes,
  };
}

export function buildHistoricalNodesCzml(dataset) {
  const colorMap = Object.fromEntries(
    CATALOG_DEFINITIONS.map((c) => [c.id, c.color]),
  );
  const hexToRgba = (hex) => {
    const clean = String(hex || '#00E5FF').replace('#', '');
    const r = Number.parseInt(clean.slice(0, 2), 16) || 0;
    const g = Number.parseInt(clean.slice(2, 4), 16) || 229;
    const b = Number.parseInt(clean.slice(4, 6), 16) || 255;
    return [r, g, b, 235];
  };
  const packets = [
    {
      id: 'document',
      name: 'O.L.I.V. Phase 3B.1 H3 Historical & Geophysical Reference Vault',
      version: '1.0',
      description:
        'Primary Antiquarian & 6 Multi-Millennial H3-Indexed Reference Catalogs with strict epistemic tagging.',
    },
  ];
  for (const node of dataset.nodes) {
    packets.push({
      id: node.id,
      name: node.title,
      description: `[${node.epistemicBadge}] ${node.displayDate} · H3 R4 ${node.h3Res4} · ${node.summary} (${node.primarySource})`,
      position: {
        cartographicDegrees: [node.lon, node.lat, 0],
      },
      point: {
        pixelSize: 9,
        color: { rgba: hexToRgba(colorMap[node.catalogId]) },
        outlineColor: { rgba: [8, 12, 20, 255] },
        outlineWidth: 2,
      },
      properties: {
        catalogId: node.catalogId,
        year: node.year,
        displayDate: node.displayDate,
        eventDateIso: node.eventDateIso,
        h3Res4: node.h3Res4,
        h3Res7: node.h3Res7,
        epistemicBadge: node.epistemicBadge,
        primarySource: node.primarySource,
      },
    });
  }
  return packets;
}

export function buildHistoricalNodesPmtiles(dataset) {
  const tileBuckets = new Map();
  const zooms = [0, 1, 2, 3];
  for (const z of zooms) {
    for (const node of dataset.nodes) {
      const { x, y } = latLonToTileXY(node.lat, node.lon, z);
      const key = `${z}/${x}/${y}`;
      if (!tileBuckets.has(key)) {
        tileBuckets.set(key, { z, x, y, features: [] });
      }
      tileBuckets.get(key).features.push({
        type: 'Feature',
        id: node.id,
        geometry: {
          type: 'Point',
          coordinates: [node.lon, node.lat],
        },
        properties: {
          id: node.id,
          catalogId: node.catalogId,
          title: node.title,
          year: node.year,
          displayDate: node.displayDate,
          eventDateIso: node.eventDateIso,
          h3Res4: node.h3Res4,
          h3Res7: node.h3Res7,
          epistemicBadge: node.epistemicBadge,
          primarySource: node.primarySource,
        },
      });
    }
  }

  const tiles = [...tileBuckets.values()].map((b) => ({
    z: b.z,
    x: b.x,
    y: b.y,
    data: {
      type: 'FeatureCollection',
      tile: `${b.z}/${b.x}/${b.y}`,
      features: b.features,
    },
  }));

  return encodePmtilesV3({
    tiles,
    tileType: PMTILES_TILE_TYPE.UNKNOWN,
    metadata: {
      name: 'O.L.I.V. Phase 3B.1 H3 Reference Archive Vault',
      format: 'application/geo+json',
      h3Engine: H3_ENGINE_ID,
      catalogCount: dataset.catalogCount,
      nodeCount: dataset.nodeCount,
      catalogs: dataset.catalogs.map((c) => c.id),
      generatedAt: dataset.updatedAt,
    },
    bounds: { minLon: -180, minLat: -85, maxLon: 180, maxLat: 85 },
    center: { zoom: 2, lon: 138.5117, lat: -34.4385 },
  });
}

export function writeAllArchiveArtifacts() {
  mkdirSync(THIS_DIR, { recursive: true });
  mkdirSync(path.dirname(HISTORICAL_CZML_PATH), { recursive: true });

  const dataset = buildReferenceCatalogDataset();
  writeFileSync(
    REFERENCE_CATALOGS_PATH,
    `${JSON.stringify(dataset, null, 2)}\n`,
    'utf8',
  );

  const czml = buildHistoricalNodesCzml(dataset);
  writeFileSync(
    HISTORICAL_CZML_PATH,
    `${JSON.stringify(czml, null, 2)}\n`,
    'utf8',
  );

  const pmtilesBytes = buildHistoricalNodesPmtiles(dataset);
  writeFileSync(HISTORICAL_PMTILES_PATH, pmtilesBytes);

  return {
    nodeCount: dataset.nodeCount,
    catalogCount: dataset.catalogCount,
    catalogJsonBytes: statSync(REFERENCE_CATALOGS_PATH).size,
    czmlBytes: statSync(HISTORICAL_CZML_PATH).size,
    pmtilesBytes: statSync(HISTORICAL_PMTILES_PATH).size,
  };
}

const invoked = process.argv[1]
  ? pathToFileURL(path.resolve(process.argv[1])).href
  : '';
if (import.meta.url === invoked) {
  const stats = writeAllArchiveArtifacts();
  console.log('[O.L.I.V. Phase 3B.1] Built archive artifacts:', stats);
}
