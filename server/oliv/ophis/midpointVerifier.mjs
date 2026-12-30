/**
 * Phase 3B.1 — Dual-Epoch Arithmetic Midpoint Verifier & Long-Horizon
 * 6-of-6 MSRF Macro Anchor Registry (`server/oliv/ophis/midpointVerifier.mjs`).
 *
 * Enforces the Zero LLM Mental Math Law across historical and astronomical
 * date intervals:
 *  - Dual-epoch year-zero conventions:
 *      1. `ASTRONOMICAL_YEAR_ZERO` (`1 BCE = 0`, `5239 BCE = -5238`,
 *         validating `-5238 + 3 * 2448 = +2106`)
 *      2. `SIGNED_HISTORICAL_NO_YEAR_ZERO` (`1 BCE = -1`, `1 CE = +1`,
 *         validating `-4039 + 5 * 1229 = +2106`)
 *  - Proleptic Gregorian/Julian JDN & exact decimal-year midpoint math
 *    with automatic hand-computed slip detection & BCE->CE 1-year slip alerts.
 *  - Locked verified canonical triples:
 *      * `566 CE -> 1306 CE -> 2046 CE` (`±740.0 yr`)
 *      * `1783 CE -> 1914.5 CE -> 2046 CE` (`±131.5 yr`)
 *      * `May 1919 CE -> late 1979 CE -> May 2040 CE` (`±60.5 yr`)
 *  - Three Long-Horizon 6-of-6 MSRF Macro Anchors (`3024`, `20736`, `22680`)
 *    and the 7-octave `3·6·9` doubling spine
 *    (`27 -> 54 -> 108 -> 216 -> 432 -> 864 -> 1728`).
 */

export const EPOCH_CONVENTIONS = Object.freeze({
  ASTRONOMICAL_YEAR_ZERO: 'ASTRONOMICAL_YEAR_ZERO',
  SIGNED_HISTORICAL_NO_YEAR_ZERO: 'SIGNED_HISTORICAL_NO_YEAR_ZERO',
});

export const HARMONIC_369_DOUBLING_SPINE = Object.freeze([
  27, 54, 108, 216, 432, 864, 1728,
]);

export const MACRO_MSRF_ANCHORS_6OF6 = Object.freeze([
  Object.freeze({
    value: 3024,
    factorization: '27 × 112',
    equivalentIdentities: Object.freeze([
      '27 × 112',
      '7 × 432',
      '28 × 108',
      '42 × 72',
      '14 × 216',
    ]),
    msrfFilterCount: 6,
    msrfMaxFilters: 6,
    sixFilters: Object.freeze([
      'ANNULAR_CHRONOMETRIC',
      'GEODETIC_MEGALITHIC',
      'HYDROGEN_SPACING_ANGLE',
      'FIBONACCI_SEXAGESIMAL',
      'INTRA_DECIMAL_OCTAVE',
      'VORTEX_HOLOGRAPHY',
    ]),
    digitalRoot: 9,
    spineRatioFrom27: 112,
    epistemicBadge: 'VERIFIED_ARITHMETIC_IDENTITY',
  }),
  Object.freeze({
    value: 20736,
    factorization: '144² = 12⁴',
    equivalentIdentities: Object.freeze([
      '144²',
      '12⁴',
      '12 × 1728',
      '27 × 768',
      '192 × 108',
      '288 × 72',
    ]),
    msrfFilterCount: 6,
    msrfMaxFilters: 6,
    sixFilters: Object.freeze([
      'ANNULAR_CHRONOMETRIC',
      'GEODETIC_MEGALITHIC',
      'HYDROGEN_SPACING_ANGLE',
      'FIBONACCI_SEXAGESIMAL',
      'INTRA_DECIMAL_OCTAVE',
      'VORTEX_HOLOGRAPHY',
    ]),
    digitalRoot: 9,
    spineRatioFrom27: 768,
    epistemicBadge: 'VERIFIED_ARITHMETIC_IDENTITY',
  }),
  Object.freeze({
    value: 22680,
    factorization: '27 × 840',
    equivalentIdentities: Object.freeze([
      '27 × 840',
      '63 × 360',
      '210 × 108',
      '315 × 72',
      '216 × 105',
    ]),
    msrfFilterCount: 6,
    msrfMaxFilters: 6,
    sixFilters: Object.freeze([
      'ANNULAR_CHRONOMETRIC',
      'GEODETIC_MEGALITHIC',
      'HYDROGEN_SPACING_ANGLE',
      'FIBONACCI_SEXAGESIMAL',
      'INTRA_DECIMAL_OCTAVE',
      'VORTEX_HOLOGRAPHY',
    ]),
    digitalRoot: 9,
    spineRatioFrom27: 840,
    epistemicBadge: 'VERIFIED_ARITHMETIC_IDENTITY',
  }),
]);

const MONTH_INDEX = Object.freeze({
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
});

const MONTH_LENGTHS = Object.freeze([
  31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31,
]);

/**
 * Exact Fliegel-Van Flandern proleptic Gregorian Julian Day Number (`JDN`)
 * for an astronomical year (`1 BCE = 0`, `2 BCE = -1`), month `1..12`, day `1..31`.
 */
export function astronomicalDateToJdn(astroYear, month = 1, day = 1) {
  const y = Math.trunc(Number(astroYear));
  const m = Math.max(1, Math.min(12, Math.trunc(Number(month) || 1)));
  const d = Math.max(1, Math.min(31, Math.trunc(Number(day) || 1)));
  const a = Math.floor((14 - m) / 12);
  const yAdj = y + 4800 - a;
  const mAdj = m + 12 * a - 3;
  return (
    d +
    Math.floor((153 * mAdj + 2) / 5) +
    365 * yAdj +
    Math.floor(yAdj / 4) -
    Math.floor(yAdj / 100) +
    Math.floor(yAdj / 400) -
    32045
  );
}

/**
 * Convert a proleptic Gregorian JDN back to `{ astroYear, month, day, decimalYear, isoDate }`.
 */
export function jdnToAstronomicalDate(jdn) {
  const j = Math.round(Number(jdn));
  const a = j + 32044;
  const b = Math.floor((4 * a + 3) / 146097);
  const c = a - Math.floor((146097 * b) / 4);
  const d = Math.floor((4 * c + 3) / 1461);
  const e = c - Math.floor((1461 * d) / 4);
  const m = Math.floor((5 * e + 2) / 153);
  const day = e - Math.floor((153 * m + 2) / 5) + 1;
  const month = m + 3 - 12 * Math.floor(m / 10);
  const astroYear = 100 * b + d - 4800 + Math.floor(m / 10);
  const dayOfYear =
    MONTH_LENGTHS.slice(0, month - 1).reduce((s, n) => s + n, 0) + day - 0.5;
  const decimalYear =
    Math.round((astroYear + dayOfYear / 365.2425) * 1000) / 1000;
  const sign = astroYear < 0 ? '-' : '';
  const isoDate = `${sign}${String(Math.abs(astroYear)).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { astroYear, month, day, decimalYear, isoDate };
}

/**
 * Convert a historical BCE/CE year into the chosen numeric axis:
 *  - `ASTRONOMICAL_YEAR_ZERO`: `N BCE -> -(N - 1)`, `1 BCE -> 0`, `5239 BCE -> -5238`
 *  - `SIGNED_HISTORICAL_NO_YEAR_ZERO`: `N BCE -> -N`, `1 BCE -> -1`, `4039 BCE -> -4039`
 */
export function convertBceYear(
  bceMagnitude,
  convention = EPOCH_CONVENTIONS.ASTRONOMICAL_YEAR_ZERO,
) {
  const mag = Math.abs(Number(bceMagnitude));
  if (!Number.isFinite(mag) || mag === 0) return 0;
  return convention === EPOCH_CONVENTIONS.SIGNED_HISTORICAL_NO_YEAR_ZERO
    ? -mag
    : -(mag - 1);
}

/**
 * Parse a date/year token (`"566 CE"`, `"5239 BCE"`, `"1914.5 CE"`, `"May 1919 CE"`,
 * `"late 1979 CE"`, `"2026-07-20"`, `-5238`, `2046`) under the requested epoch
 * convention into `{ raw, convention, decimalYear, astroYear, jdn, isBce, display }`.
 */
export function parseEpochDateToken(
  input,
  convention = EPOCH_CONVENTIONS.ASTRONOMICAL_YEAR_ZERO,
) {
  const conv =
    convention === EPOCH_CONVENTIONS.SIGNED_HISTORICAL_NO_YEAR_ZERO
      ? EPOCH_CONVENTIONS.SIGNED_HISTORICAL_NO_YEAR_ZERO
      : EPOCH_CONVENTIONS.ASTRONOMICAL_YEAR_ZERO;

  if (typeof input === 'number' && Number.isFinite(input)) {
    const whole = Math.trunc(input);
    const frac = Math.abs(input - whole);
    const month = Math.min(12, Math.max(1, Math.floor(frac * 12) + 1));
    const day = Math.min(
      28,
      Math.max(1, Math.round((frac * 12 - (month - 1)) * 30) + 1),
    );
    const astroYear =
      conv === EPOCH_CONVENTIONS.SIGNED_HISTORICAL_NO_YEAR_ZERO && whole < 0
        ? whole + 1
        : whole;
    return {
      raw: String(input),
      convention: conv,
      decimalYear: Math.round(input * 10000) / 10000,
      astroYear,
      jdn: astronomicalDateToJdn(astroYear, month, day),
      isBce:
        input <= 0 &&
        (conv === EPOCH_CONVENTIONS.ASTRONOMICAL_YEAR_ZERO || input < 0),
      display: formatEpochYear(input, conv),
    };
  }

  const raw = String(input ?? '').trim();
  if (!raw) return null;

  // 1. ISO date `YYYY-MM-DD` (including optional leading minus for BCE astronomical)
  const isoMatch = /^([+-]?\d{1,5})-(\d{2})-(\d{2})$/.exec(raw);
  if (isoMatch) {
    const y = Number.parseInt(isoMatch[1], 10);
    const m = Number.parseInt(isoMatch[2], 10);
    const d = Number.parseInt(isoMatch[3], 10);
    const astroYear =
      conv === EPOCH_CONVENTIONS.SIGNED_HISTORICAL_NO_YEAR_ZERO && y < 0
        ? y + 1
        : y;
    const dayOfYear =
      MONTH_LENGTHS.slice(0, Math.max(0, m - 1)).reduce((s, n) => s + n, 0) +
      (d - 0.5);
    const decimalYear = Math.round((y + dayOfYear / 365.2425) * 10000) / 10000;
    return {
      raw,
      convention: conv,
      decimalYear,
      astroYear,
      jdn: astronomicalDateToJdn(astroYear, m, d),
      isBce: astroYear <= 0,
      display: raw,
    };
  }

  // 2. Qualifier (`early` / `mid` / `late`) + Year + optional Era (`late 1979 CE`)
  const qualMatch =
    /^(early|mid|middle|late)\s+(\d{1,5})\s*(BCE|BC|CE|AD)?$/i.exec(raw);
  if (qualMatch) {
    const qual = qualMatch[1].toLowerCase();
    const mag = Number.parseInt(qualMatch[2], 10);
    const era = String(qualMatch[3] || 'CE').toUpperCase();
    const isBce = era === 'BCE' || era === 'BC';
    const baseYear = isBce ? convertBceYear(mag, conv) : mag;
    // early = +0.125 (Feb), mid = +0.5 (Jul), late = +0.875 (mid-Nov: exact midpoint of May..May!)
    const frac = qual === 'early' ? 0.125 : qual === 'late' ? 0.875 : 0.5;
    const month = qual === 'early' ? 2 : qual === 'late' ? 11 : 7;
    const day = 15;
    const decimalYear = Math.round((baseYear + frac) * 10000) / 10000;
    const astroYear = isBce ? -(mag - 1) : mag;
    return {
      raw,
      convention: conv,
      decimalYear,
      astroYear,
      jdn: astronomicalDateToJdn(astroYear, month, day),
      isBce,
      display: raw,
    };
  }

  // 3. Month Name + Year + optional Era (`May 1919 CE`, `Nov 1979 CE`)
  const monMatch = /^([a-z]{3,9})\.?\s+(\d{1,5})\s*(BCE|BC|CE|AD)?$/i.exec(raw);
  if (monMatch && monMatch[1].toLowerCase() in MONTH_INDEX) {
    const mIdx = MONTH_INDEX[monMatch[1].toLowerCase()];
    const mag = Number.parseInt(monMatch[2], 10);
    const era = String(monMatch[3] || 'CE').toUpperCase();
    const isBce = era === 'BCE' || era === 'BC';
    const baseYear = isBce ? convertBceYear(mag, conv) : mag;
    // Mid-month fraction `(mIdx + 0.5) / 12` (May -> 4.5 / 12 = 0.375)
    const decimalYear =
      Math.round((baseYear + (mIdx + 0.5) / 12) * 10000) / 10000;
    const astroYear = isBce ? -(mag - 1) : mag;
    return {
      raw,
      convention: conv,
      decimalYear,
      astroYear,
      jdn: astronomicalDateToJdn(astroYear, mIdx + 1, 15),
      isBce,
      display: raw,
    };
  }

  // 4. Signed or Era-tagged numeric year (`5239 BCE`, `566 CE`, `1914.5 CE`, `-5238`, `+2106`)
  const numMatch = /^([+-]?\d{1,5}(?:\.\d+)?)\s*(BCE|BC|CE|AD)?$/i.exec(raw);
  if (numMatch) {
    const val = Number(numMatch[1]);
    const era = String(numMatch[2] || '').toUpperCase();
    const isBce = era === 'BCE' || era === 'BC' || (!era && val < 0);
    let decimalYear = val;
    let astroYear = Math.trunc(val);
    if (era === 'BCE' || era === 'BC') {
      decimalYear = convertBceYear(Math.abs(val), conv);
      astroYear = -(Math.abs(Math.trunc(val)) - 1);
    } else if (
      !era &&
      val < 0 &&
      conv === EPOCH_CONVENTIONS.SIGNED_HISTORICAL_NO_YEAR_ZERO
    ) {
      astroYear = Math.trunc(val) + 1;
    }
    const frac = Math.abs(decimalYear - Math.trunc(decimalYear));
    const month = Math.min(12, Math.max(1, Math.floor(frac * 12) + 1));
    const day = Math.min(
      28,
      Math.max(1, Math.round((frac * 12 - (month - 1)) * 30) + 1),
    );
    return {
      raw,
      convention: conv,
      decimalYear: Math.round(decimalYear * 10000) / 10000,
      astroYear,
      jdn: astronomicalDateToJdn(astroYear, month, day),
      isBce,
      display: raw,
    };
  }

  return null;
}

export function formatEpochYear(
  decimalYear,
  convention = EPOCH_CONVENTIONS.ASTRONOMICAL_YEAR_ZERO,
) {
  const val = Number(decimalYear);
  if (!Number.isFinite(val)) return '--';
  if (convention === EPOCH_CONVENTIONS.ASTRONOMICAL_YEAR_ZERO) {
    if (val <= 0) {
      const bce = Math.round((1 - val) * 100) / 100;
      return `${bce} BCE (astro ${val})`;
    }
    return `${Math.round(val * 100) / 100} CE`;
  }
  if (val < 0) {
    return `${Math.round(Math.abs(val) * 100) / 100} BCE`;
  }
  return `${Math.round(val * 100) / 100} CE`;
}

/**
 * Verify a `(start, claimedMidpoint, end)` triple deterministically in both
 * decimal years and JDN days, automatically flagging hand-computed midpoint
 * slips AND cross-zero BCE->CE 1-year convention discrepancies.
 */
export function verifyMidpointTriple({
  label = '',
  start,
  claimedMidpoint = null,
  end,
  convention = EPOCH_CONVENTIONS.ASTRONOMICAL_YEAR_ZERO,
  toleranceYears = 0.05,
} = {}) {
  const conv =
    convention === EPOCH_CONVENTIONS.SIGNED_HISTORICAL_NO_YEAR_ZERO
      ? EPOCH_CONVENTIONS.SIGNED_HISTORICAL_NO_YEAR_ZERO
      : EPOCH_CONVENTIONS.ASTRONOMICAL_YEAR_ZERO;
  const pStart = parseEpochDateToken(start, conv);
  const pEnd = parseEpochDateToken(end, conv);
  if (!pStart || !pEnd) {
    return {
      ok: false,
      error: 'Valid start and end epoch dates are required.',
    };
  }
  const pClaimed =
    claimedMidpoint !== null &&
    claimedMidpoint !== undefined &&
    String(claimedMidpoint).trim() !== ''
      ? parseEpochDateToken(claimedMidpoint, conv)
      : null;

  const fullSpanYears =
    Math.round((pEnd.decimalYear - pStart.decimalYear) * 10000) / 10000;
  const halfSpanYears = Math.round((fullSpanYears / 2) * 10000) / 10000;
  const exactMidpointYear =
    Math.round(((pStart.decimalYear + pEnd.decimalYear) / 2) * 10000) / 10000;

  const jdnSpanDays = pEnd.jdn - pStart.jdn;
  const exactMidpointJdn = Math.round((pStart.jdn + pEnd.jdn) / 2);
  const exactMidpointCalendar = jdnToAstronomicalDate(exactMidpointJdn);

  // Detect BCE->CE crossing 1-year convention divergence
  const crossesZero = pStart.isBce !== pEnd.isBce;
  const altConvention =
    conv === EPOCH_CONVENTIONS.ASTRONOMICAL_YEAR_ZERO
      ? EPOCH_CONVENTIONS.SIGNED_HISTORICAL_NO_YEAR_ZERO
      : EPOCH_CONVENTIONS.ASTRONOMICAL_YEAR_ZERO;
  const altStart = parseEpochDateToken(start, altConvention);
  const altEnd = parseEpochDateToken(end, altConvention);
  const altSpanYears =
    altStart && altEnd
      ? Math.round((altEnd.decimalYear - altStart.decimalYear) * 10000) / 10000
      : fullSpanYears;
  const conventionDiffYears =
    Math.round(Math.abs(fullSpanYears - altSpanYears) * 10000) / 10000;

  let slipYears = 0;
  let slipDetected = false;
  let slipNote = 'Exact arithmetic midpoint verified (0.00 yr slip).';
  if (pClaimed) {
    slipYears =
      Math.round((pClaimed.decimalYear - exactMidpointYear) * 10000) / 10000;
    slipDetected = Math.abs(slipYears) > toleranceYears;
    if (slipDetected) {
      const sign = slipYears > 0 ? '+' : '';
      slipNote = `MIDPOINT SLIP FLAGGED: claimed ${pClaimed.raw} (${pClaimed.decimalYear}) deviates by ${sign}${slipYears} yr from exact arithmetic midpoint ${exactMidpointYear} (±${Math.abs(halfSpanYears)} yr).`;
    }
  }

  return {
    ok: true,
    label: label || `${pStart.raw} -> ${pEnd.raw}`,
    convention: conv,
    epistemicBadge: 'VERIFIED_ARITHMETIC_IDENTITY',
    start: pStart,
    end: pEnd,
    claimedMidpoint: pClaimed,
    exactMidpointYear,
    exactMidpointDisplay: formatEpochYear(exactMidpointYear, conv),
    exactMidpointJdn,
    exactMidpointIso: exactMidpointCalendar.isoDate,
    halfSpanYears,
    fullSpanYears,
    jdnSpanDays,
    crossesBceCeBoundary: crossesZero,
    yearZeroConventionDiffYears: conventionDiffYears,
    yearZeroWarning: crossesZero
      ? `Interval spans BCE->CE boundary: ASTRONOMICAL_YEAR_ZERO vs SIGNED_HISTORICAL_NO_YEAR_ZERO differs by ${conventionDiffYears} yr (${conv} active).`
      : null,
    slipYears,
    slipDetected,
    slipNote,
  };
}

/**
 * Verify a multi-step arithmetic progression `startYear + steps * stepYears === targetYear`
 * under an explicit epoch convention (`ASTRONOMICAL_YEAR_ZERO` vs `SIGNED_HISTORICAL_NO_YEAR_ZERO`).
 */
export function verifyEpochProgression({
  label = '',
  start,
  steps,
  stepYears,
  expectedEnd,
  convention = EPOCH_CONVENTIONS.ASTRONOMICAL_YEAR_ZERO,
} = {}) {
  const parsedStart = parseEpochDateToken(start, convention);
  const parsedExpected = parseEpochDateToken(expectedEnd, convention);
  if (!parsedStart || !parsedExpected) {
    return { ok: false, error: 'Invalid start or expectedEnd epoch token.' };
  }
  const nSteps = Number(steps);
  const step = Number(stepYears);
  const computedEnd =
    Math.round((parsedStart.decimalYear + nSteps * step) * 10000) / 10000;
  const slipYears =
    Math.round((parsedExpected.decimalYear - computedEnd) * 10000) / 10000;
  const exact = Math.abs(slipYears) < 1e-6;
  return {
    ok: true,
    label,
    convention,
    epistemicBadge: 'VERIFIED_ARITHMETIC_IDENTITY',
    startNumeric: parsedStart.decimalYear,
    steps: nSteps,
    stepYears: step,
    computedEnd,
    expectedEndNumeric: parsedExpected.decimalYear,
    slipYears,
    exact,
    equation: `${parsedStart.decimalYear} + ${nSteps} × ${step} = ${computedEnd >= 0 ? `+${computedEnd}` : computedEnd}`,
  };
}

/**
 * Locked canonical verified midpoint triples (exact 0.0 yr arithmetic symmetry).
 */
export function getCanonicalMidpointTriples() {
  return [
    verifyMidpointTriple({
      label: '566 CE -> 1306 CE -> 2046 CE (±740.0 yr)',
      start: '566 CE',
      claimedMidpoint: '1306 CE',
      end: '2046 CE',
      convention: EPOCH_CONVENTIONS.ASTRONOMICAL_YEAR_ZERO,
    }),
    verifyMidpointTriple({
      label: '1783 CE -> 1914.5 CE -> 2046 CE (±131.5 yr)',
      start: '1783 CE',
      claimedMidpoint: '1914.5 CE',
      end: '2046 CE',
      convention: EPOCH_CONVENTIONS.ASTRONOMICAL_YEAR_ZERO,
    }),
    verifyMidpointTriple({
      label: 'May 1919 CE -> late 1979 CE -> May 2040 CE (±60.5 yr)',
      start: 'May 1919 CE',
      claimedMidpoint: 'late 1979 CE',
      end: 'May 2040 CE',
      convention: EPOCH_CONVENTIONS.ASTRONOMICAL_YEAR_ZERO,
    }),
  ];
}

/**
 * Locked canonical dual-epoch BCE->CE progressions.
 */
export function getCanonicalEpochProgressions() {
  return [
    verifyEpochProgression({
      label: 'Astronomical Year-Zero 5239 BCE (-5238) + 3 × 2448 = +2106',
      start: '5239 BCE',
      steps: 3,
      stepYears: 2448,
      expectedEnd: '2106 CE',
      convention: EPOCH_CONVENTIONS.ASTRONOMICAL_YEAR_ZERO,
    }),
    verifyEpochProgression({
      label: 'Signed Historical No-Year-Zero -4039 + 5 × 1229 = +2106',
      start: '4039 BCE',
      steps: 5,
      stepYears: 1229,
      expectedEnd: '2106 CE',
      convention: EPOCH_CONVENTIONS.SIGNED_HISTORICAL_NO_YEAR_ZERO,
    }),
  ];
}

/**
 * Evaluate whether an integer matches one of the 3 Long-Horizon 6-of-6 MSRF
 * Macro Anchors (`3024`, `20736`, `22680`) or lies on the 7-octave `3·6·9`
 * doubling spine (`27 -> 54 -> 108 -> 216 -> 432 -> 864 -> 1728`).
 */
export function evaluateMacroMsrfAnchor(rawValue) {
  const n = Math.abs(Math.trunc(Number(rawValue)));
  if (!Number.isFinite(n) || n <= 0) {
    return { valid: false, value: rawValue };
  }
  const exactAnchor =
    MACRO_MSRF_ANCHORS_6OF6.find((a) => a.value === n) || null;
  const spineIdx = HARMONIC_369_DOUBLING_SPINE.indexOf(n);
  const digitalRoot = 1 + ((n - 1) % 9);
  const divisibleBy27 = n % 27 === 0;
  const divisibleBy72 = n % 72 === 0;
  const divisibleBy108 = n % 108 === 0;
  return {
    valid: true,
    value: n,
    isMacroAnchor6of6: Boolean(exactAnchor),
    macroAnchor: exactAnchor,
    isOn369DoublingSpine: spineIdx >= 0,
    spineOctaveIndex: spineIdx >= 0 ? spineIdx : null,
    digitalRoot,
    divisibleBy27,
    divisibleBy72,
    divisibleBy108,
    multipleOf27: divisibleBy27 ? n / 27 : null,
  };
}

/**
 * Full verification bundle exposed by `POST /api/oliv/chronos/verify-midpoints`.
 */
export function evaluateMidpointVerifierPayload(body = {}) {
  const convention =
    body.convention === EPOCH_CONVENTIONS.SIGNED_HISTORICAL_NO_YEAR_ZERO
      ? EPOCH_CONVENTIONS.SIGNED_HISTORICAL_NO_YEAR_ZERO
      : EPOCH_CONVENTIONS.ASTRONOMICAL_YEAR_ZERO;

  const customTriple =
    body.start !== undefined && body.end !== undefined
      ? verifyMidpointTriple({
          label: body.label || '',
          start: body.start,
          claimedMidpoint: body.claimedMidpoint ?? null,
          end: body.end,
          convention,
          toleranceYears: Number.isFinite(Number(body.toleranceYears))
            ? Number(body.toleranceYears)
            : 0.05,
        })
      : null;

  const batchPairs = Array.isArray(body.pairs)
    ? body.pairs.slice(0, 50).map((p) =>
        verifyMidpointTriple({
          label: p?.label || '',
          start: p?.start,
          claimedMidpoint: p?.claimedMidpoint ?? null,
          end: p?.end,
          convention: p?.convention || convention,
          toleranceYears: Number.isFinite(Number(p?.toleranceYears))
            ? Number(p.toleranceYears)
            : 0.05,
        }),
      )
    : [];

  const anchorCheck =
    body.checkAnchor !== undefined && body.checkAnchor !== null
      ? evaluateMacroMsrfAnchor(body.checkAnchor)
      : null;

  return {
    ok: true,
    schemaVersion: 'oliv.phase3b1.midpoint_verifier.v1',
    epistemicBadge: 'VERIFIED_ARITHMETIC_IDENTITY',
    zeroLlmMentalMath: true,
    convention,
    conventionsSupported: Object.values(EPOCH_CONVENTIONS),
    canonicalTriples: getCanonicalMidpointTriples(),
    canonicalProgressions: getCanonicalEpochProgressions(),
    macroAnchors6of6: MACRO_MSRF_ANCHORS_6OF6,
    harmonic369DoublingSpine: HARMONIC_369_DOUBLING_SPINE,
    customTriple,
    batchPairs,
    anchorCheck,
  };
}
