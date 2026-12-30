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
