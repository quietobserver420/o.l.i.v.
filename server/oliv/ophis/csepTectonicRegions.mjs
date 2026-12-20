/**
 * Deterministic Tectonic Region Mapper for all 532 Active CSEP `5° × 5°` Cells
 * (`server/oliv/ophis/csepTectonicRegions.mjs`).
 *
 * Maps every active tectonic `(lat, lon)` cell center deterministically to a
 * human-readable geophysical/tectonic region name (e.g., `Kamchatka Trench`,
 * `Kuril Trench`, `Aleutian Arc`, `Offshore Tohoku / Sendai`, `Kermadec Trench`,
 * `Tonga Trench`, `Banda Sea`, `Molucca Sea`, `New Guinea Arc`,
 * `Vanuatu / New Hebrides`, etc.) with zero network calls and zero `Unknown`
 * fallbacks.
 */

const TECTONIC_RULES = Object.freeze([
  // ── Northwest Pacific: Kamchatka, Kuril, Japan, Izu-Bonin, Ryukyu, Mariana ──
  {
    name: 'Kamchatka Trench',
    test: (lat, lon) => lat >= 50 && lat <= 60 && lon >= 155 && lon <= 170,
  },
  {
    name: 'Kuril Trench',
    test: (lat, lon) =>
      (lat >= 40 && lat < 50 && lon >= 145 && lon <= 165) ||
      (lat >= 45 && lat < 50 && lon >= 135 && lon < 145),
  },
  {
    name: 'Offshore Tohoku / Sendai',
    test: (lat, lon) => lat >= 35 && lat <= 45 && lon >= 140 && lon <= 145,
  },
  {
    name: 'Hokkaido / Sea of Japan',
    test: (lat, lon) => lat >= 40 && lat <= 45 && lon >= 130 && lon < 140,
  },
  {
    name: 'Japan Trench / Honshu',
    test: (lat, lon) => lat >= 30 && lat < 40 && lon >= 130 && lon <= 140,
  },
  {
    name: 'Izu-Bonin Arc',
    test: (lat, lon) => lat >= 25 && lat < 35 && lon > 140 && lon <= 150,
  },
  {
    name: 'Mariana Trench',
    test: (lat, lon) => lat >= 10 && lat < 25 && lon >= 140 && lon <= 150,
  },
  {
    name: 'Ryukyu Trench / Okinawa',
    test: (lat, lon) => lat >= 25 && lat < 35 && lon >= 125 && lon < 130,
  },
  {
    name: 'Taiwan / Luzon Arc',
    test: (lat, lon) => lat >= 15 && lat < 25 && lon >= 115 && lon <= 125,
  },
  {
    name: 'Philippine Trench / Mindanao',
    test: (lat, lon) => lat >= 5 && lat < 15 && lon >= 120 && lon <= 135,
  },

  // ── North Pacific & Alaska: Aleutians, Yakutat, Cascadia, San Andreas ──
  {
    name: 'Aleutian Arc',
    test: (lat, lon) =>
      (lat >= 45 && lat <= 60 && lon > 170 && lon <= 180) ||
      (lat >= 45 && lat <= 60 && lon >= -180 && lon <= -155),
  },
  {
    name: 'Alaska / Yakutat Margin',
    test: (lat, lon) =>
      (lat >= 55 && lat <= 70 && lon > -160 && lon <= -135) ||
      (lat >= 50 && lat < 55 && lon > -155 && lon <= -135),
  },
  {
    name: 'Queen Charlotte / Haida Gwaii',
    test: (lat, lon) => lat >= 50 && lat <= 55 && lon > -135 && lon <= -125,
  },
  {
    name: 'Cascadia / Juan de Fuca',
    test: (lat, lon) => lat >= 40 && lat < 50 && lon >= -135 && lon <= -120,
  },
  {
    name: 'San Andreas / California Margin',
    test: (lat, lon) => lat >= 30 && lat < 40 && lon >= -130 && lon <= -110,
  },

  // ── Southwest Pacific: Banda, Molucca, New Guinea, Solomons, Vanuatu, Tonga, Kermadec, NZ ──
  {
    name: 'Molucca Sea',
    test: (lat, lon) => lat >= 0 && lat < 5 && lon >= 120 && lon <= 135,
  },
  {
    name: 'Banda Sea',
    test: (lat, lon) => lat >= -10 && lat < 0 && lon >= 120 && lon <= 135,
  },
  {
    name: 'Timor / Lesser Sunda Arc',
    test: (lat, lon) => lat >= -15 && lat < -10 && lon >= 115 && lon <= 135,
  },
  {
    name: 'New Guinea Arc',
    test: (lat, lon) => lat >= -10 && lat <= 0 && lon > 135 && lon <= 155,
  },
  {
    name: 'Solomon Islands Arc',
    test: (lat, lon) =>
      (lat >= -15 && lat < -5 && lon > 155 && lon <= 165) ||
      (lat >= -15 && lat < -10 && lon >= 145 && lon <= 155),
  },
  {
    name: 'Vanuatu / New Hebrides',
    test: (lat, lon) => lat >= -25 && lat < -10 && lon > 165 && lon <= 175,
  },
  {
    name: 'Fiji / Lau Basin',
    test: (lat, lon) =>
      (lat >= -25 && lat < -15 && lon > 175 && lon <= 180) ||
      (lat >= -25 && lat < -15 && lon >= -180 && lon < -175),
  },
  {
    name: 'Samoa / Northern Tonga',
    test: (lat, lon) => lat >= -15 && lat < -10 && lon >= -180 && lon <= -170,
  },
  {
    name: 'Tonga Trench',
    test: (lat, lon) => lat >= -25 && lat < -15 && lon >= -175 && lon <= -165,
  },
  {
    name: 'Kermadec Trench',
    test: (lat, lon) =>
      (lat >= -40 && lat < -25 && lon >= -180 && lon <= -170) ||
      (lat >= -30 && lat < -25 && lon > 175 && lon <= 180),
  },
  {
    name: 'Hikurangi / New Zealand',
    test: (lat, lon) => lat >= -45 && lat < -30 && lon >= 165 && lon <= 180,
  },
  {
    name: 'Macquarie Ridge / Fiordland',
    test: (lat, lon) => lat >= -65 && lat < -45 && lon >= 145 && lon <= 180,
  },

  // ── Sunda Arc / Indonesia / Andaman / Indian Ocean Ridges ──
  {
    name: 'Java Trench / Sunda Arc',
    test: (lat, lon) => lat >= -15 && lat < -5 && lon >= 100 && lon < 120,
  },
  {
    name: 'Sumatra / Mentawai Trench',
    test: (lat, lon) => lat >= -5 && lat < 5 && lon >= 90 && lon < 105,
  },
  {
    name: 'Andaman / Nicobar Arc',
    test: (lat, lon) => lat >= 5 && lat < 20 && lon >= 90 && lon < 100,
  },
  {
    name: 'Sulawesi / Flores Sea',
    test: (lat, lon) => lat >= -5 && lat < 5 && lon >= 105 && lon < 120,
  },
  {
    name: 'Southeast Indian Ridge',
    test: (lat, lon) => lat >= -60 && lat < -35 && lon >= 75 && lon < 145,
  },
  {
    name: 'Central Indian Ridge',
    test: (lat, lon) => lat >= -35 && lat < 0 && lon >= 60 && lon < 85,
  },
  {
    name: 'Carlsberg / Owen Fracture Zone',
    test: (lat, lon) => lat >= 0 && lat < 25 && lon >= 50 && lon < 75,
  },
  {
    name: 'Southwest Indian Ridge',
    test: (lat, lon) => lat >= -55 && lat < -25 && lon >= 0 && lon < 60,
  },

  // ── Americas: Mexico, Central America, Caribbean, Andes, Chile, Scotia ──
  {
    name: 'Gulf of California / Rivera',
    test: (lat, lon) => lat >= 20 && lat < 30 && lon >= -115 && lon <= -100,
  },
  {
    name: 'Mexican Subduction Zone',
    test: (lat, lon) => lat >= 15 && lat < 20 && lon >= -115 && lon <= -90,
  },
  {
    name: 'Central America / Cocos Trench',
    test: (lat, lon) => lat >= 5 && lat < 15 && lon >= -105 && lon <= -80,
  },
  {
    name: 'Caribbean / Puerto Rico Trench',
    test: (lat, lon) => lat >= 10 && lat < 25 && lon > -80 && lon <= -55,
  },
  {
    name: 'Ecuador / Colombia Trench',
    test: (lat, lon) => lat >= -5 && lat < 10 && lon >= -90 && lon <= -70,
  },
  {
    name: 'Peru-Chile Trench',
    test: (lat, lon) => lat >= -20 && lat < -5 && lon >= -85 && lon <= -65,
  },
  {
    name: 'Central Chile / Andean Trench',
    test: (lat, lon) => lat >= -35 && lat < -20 && lon >= -80 && lon <= -60,
  },
  {
    name: 'Southern Chile / Nazca-Antarctic',
    test: (lat, lon) => lat >= -55 && lat < -35 && lon >= -115 && lon <= -65,
  },
  {
    name: 'Scotia Arc / South Sandwich',
    test: (lat, lon) => lat >= -65 && lat < -50 && lon > -65 && lon <= -15,
  },
  {
    name: 'East Pacific Rise',
    test: (lat, lon) => lat >= -35 && lat < 15 && lon >= -125 && lon < -90,
  },
  {
    name: 'Pacific-Antarctic Ridge',
    test: (lat, lon) => lat >= -65 && lat < -45 && lon >= -165 && lon < -105,
  },

  // ── Alpine-Himalayan Belt: Mediterranean, Iran, Hindu Kush, Tibet, China ──
  {
    name: 'Azores-Gibraltar Fracture Zone',
    test: (lat, lon) => lat >= 30 && lat < 45 && lon >= -30 && lon < 0,
  },
  {
    name: 'Alpine / Adriatic Belt',
    test: (lat, lon) => lat >= 40 && lat < 55 && lon >= 0 && lon < 25,
  },
  {
    name: 'Hellenic Arc / Aegean Sea',
    test: (lat, lon) => lat >= 30 && lat < 45 && lon >= 0 && lon < 30,
  },
  {
    name: 'Anatolian / Eastern Mediterranean',
    test: (lat, lon) => lat >= 30 && lat < 45 && lon >= 30 && lon < 45,
  },
  {
    name: 'Caucasus / Caspian Belt',
    test: (lat, lon) => lat >= 40 && lat < 45 && lon >= 45 && lon < 55,
  },
  {
    name: 'Zagros / Iranian Plateau',
    test: (lat, lon) => lat >= 25 && lat < 40 && lon >= 45 && lon < 60,
  },
  {
    name: 'Makran / Balochistan Arc',
    test: (lat, lon) => lat >= 25 && lat < 35 && lon >= 60 && lon < 75,
  },
  {
    name: 'Hindu Kush / Pamir',
    test: (lat, lon) => lat >= 35 && lat < 45 && lon >= 60 && lon < 75,
  },
  {
    name: 'Tien Shan / Altai Belt',
    test: (lat, lon) => lat >= 40 && lat < 55 && lon >= 75 && lon < 95,
  },
  {
    name: 'Himalayan Front / Tibet',
    test: (lat, lon) => lat >= 25 && lat < 40 && lon >= 75 && lon < 95,
  },
  {
    name: 'Sichuan / Yunnan Fault Zone',
    test: (lat, lon) => lat >= 20 && lat < 40 && lon >= 95 && lon < 110,
  },
  {
    name: 'North China / Bohai Fault',
    test: (lat, lon) => lat >= 35 && lat < 45 && lon >= 110 && lon < 125,
  },
  {
    name: 'Baikal / Mongolian Rift',
    test: (lat, lon) => lat >= 45 && lat < 60 && lon >= 90 && lon < 120,
  },

  // ── Africa, Red Sea & Atlantic / Arctic Ridges ──
  {
    name: 'Red Sea / Gulf of Aden',
    test: (lat, lon) => lat >= 5 && lat < 25 && lon >= 35 && lon < 50,
  },
  {
    name: 'East African Rift',
    test: (lat, lon) => lat >= -15 && lat < 10 && lon >= 25 && lon < 45,
  },
  {
    name: 'Iceland / Reykjanes Ridge',
    test: (lat, lon) => lat >= 55 && lat < 70 && lon >= -35 && lon < -10,
  },
  {
    name: 'Arctic / Jan Mayen-Svalbard',
    test: (lat, lon) => lat >= 70 && lat <= 90 && lon >= -25 && lon <= 125,
  },
  {
    name: 'North Mid-Atlantic Ridge',
    test: (lat, lon) => lat >= 10 && lat < 55 && lon >= -55 && lon < -20,
  },
  {
    name: 'Equatorial Mid-Atlantic Ridge',
    test: (lat, lon) => lat >= -10 && lat < 10 && lon >= -50 && lon < -10,
  },
  {
    name: 'South Mid-Atlantic Ridge',
    test: (lat, lon) => lat >= -50 && lat < -10 && lon >= -30 && lon < 5,
  },
]);

/**
 * Deterministically resolve a human-readable tectonic region name for any
 * active `5° × 5°` CSEP-532 cell `(lat, lon)`.
 *
 * @param {number} lat
 * @param {number} lon
 * @returns {string}
 */
export function resolveCsepTectonicRegion(lat, lon) {
  const nLat = Number(lat);
  const nLon = Number(lon);
  if (!Number.isFinite(nLat) || !Number.isFinite(nLon)) {
    return 'Global Tectonic Belt';
  }
  for (let i = 0; i < TECTONIC_RULES.length; i += 1) {
    if (TECTONIC_RULES[i].test(nLat, nLon)) {
      return TECTONIC_RULES[i].name;
    }
  }
  // Deterministic oceanic/continental fallback by tectonic basin (never "Unknown")
  if (nLat >= 65) return 'Arctic / Gakkel Ridge';
  if (nLat <= -50) return 'Southern Ocean Ridge';
  if (nLon >= 100 || nLon <= -100) {
    return nLat >= 0 ? 'North Pacific Rim' : 'South Pacific Rim';
  }
  if (nLon >= -65 && nLon < 0) {
    return nLat >= 0 ? 'North Atlantic Basin' : 'South Atlantic Basin';
  }
  if (nLon >= 25 && nLon < 100 && nLat < 25) {
    return 'Indian Ocean Tectonic Belt';
  }
  return 'Eurasian Tectonic Belt';
}
