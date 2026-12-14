/**
 * Sovereign O.L.I.V. Timezone & Astronomical Chronology Utilities.
 *
 * Implements:
 *  1. Exact IANA `Australia/Adelaide` fractional-offset resolution via
 *     `Intl.DateTimeFormat` (`UTC+09:30` ACST / `UTC+10:30` ACDT) without
 *     integer-hour truncation or UTC-midnight drift.
 *  2. Exact proleptic Gregorian and historical Julian Day Number (`JDN`)
 *     conversions (Meeus astronomical formulation, JDN integer at 12:00 UTC)
 *     ready for Stage 2 Ophis v12 chronology.
 *  3. Dual-clock HUD formatting helpers (`UTC` <-> `UTC · ACDT/ACST`).
 *
 * Pure ES Module with zero Node builtins or `server/` imports so both browser
 * and Node server code share one canonical, drift-free implementation.
 */

export const SA_TIMEZONE = 'Australia/Adelaide';
export const ACST_OFFSET_MINUTES = 570; // UTC+09:30
export const ACDT_OFFSET_MINUTES = 630; // UTC+10:30
export const GREGORIAN_REFORM_JDN = 2299161; // 1582-10-15 12:00 UTC

const ADELAIDE_PARTS_FORMATTER = new Intl.DateTimeFormat('en-AU', {
  timeZone: SA_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function toValidDate(input = new Date()) {
  if (input instanceof Date) {
    if (!Number.isFinite(input.getTime())) {
      throw new RangeError('Invalid Date instance');
    }
    return input;
  }
  const d = new Date(input);
  if (!Number.isFinite(d.getTime())) {
    throw new RangeError(`Invalid date value: ${String(input)}`);
  }
  return d;
}

function pad2(n) {
  return String(Math.trunc(Math.abs(n))).padStart(2, '0');
}

function pad4(n) {
  const sign = n < 0 ? '-' : '';
  return `${sign}${String(Math.trunc(Math.abs(n))).padStart(4, '0')}`;
}

/**
 * Extract exact local wall-clock parts for `Australia/Adelaide` using
 * `Intl.DateTimeFormat.prototype.formatToParts`.
 */
export function getAdelaideWallClockParts(input = new Date()) {
  const date = toValidDate(input);
  const parts = ADELAIDE_PARTS_FORMATTER.formatToParts(date);
  const map = Object.create(null);
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = Number(part.value);
    }
  }
  // Guard engines that emit hour "24" at midnight
  const hour = map.hour === 24 ? 0 : map.hour;
  return {
    year: map.year,
    month: map.month,
    day: map.day,
    hour,
    minute: map.minute,
    second: map.second,
    millisecond: date.getUTCMilliseconds(),
  };
}

/**
 * Compute exact signed UTC offset in minutes for `Australia/Adelaide` at the
 * given instant (`+570` for ACST `UTC+09:30`, `+630` for ACDT `UTC+10:30`).
 * Never truncates fractional 30-minute offsets to integer hours.
 */
export function getAdelaideOffsetMinutes(input = new Date()) {
  const date = toValidDate(input);
  const local = getAdelaideWallClockParts(date);
  const localAsUtcMs = Date.UTC(
    local.year,
    local.month - 1,
    local.day,
    local.hour,
    local.minute,
    local.second,
    0,
  );
  const utcWholeSecondMs = Math.floor(date.getTime() / 1000) * 1000;
  return Math.round((localAsUtcMs - utcWholeSecondMs) / 60_000);
}

/**
 * Format signed offset minutes (e.g. `570` -> `"+09:30"`, `630` -> `"+10:30"`).
 */
export function formatUtcOffset(offsetMinutes) {
  const total = Math.round(Number(offsetMinutes) || 0);
  const sign = total >= 0 ? '+' : '-';
  const abs = Math.abs(total);
  const hours = Math.floor(abs / 60);
  const minutes = abs % 60;
  return `${sign}${pad2(hours)}:${pad2(minutes)}`;
}

/**
 * Resolve complete South Australia (`Australia/Adelaide`) timezone telemetry
 * for an instant: exact fractional offset minutes, ISO offset (`+09:30` /
 * `+10:30`), abbreviation (`ACST` / `ACDT`), DST flag, wall-clock parts, and
 * ISO-8601 local timestamp.
 */
export function resolveAdelaideTime(input = new Date()) {
  const date = toValidDate(input);
  const local = getAdelaideWallClockParts(date);
  const offsetMinutes = getAdelaideOffsetMinutes(date);
  const offsetString = formatUtcOffset(offsetMinutes);
  const isDst = offsetMinutes === ACDT_OFFSET_MINUTES;
  const abbreviation = isDst
    ? 'ACDT'
    : offsetMinutes === ACST_OFFSET_MINUTES
      ? 'ACST'
      : `UTC${offsetString}`;
  const isoLocal = `${pad4(local.year)}-${pad2(local.month)}-${pad2(local.day)}T${pad2(local.hour)}:${pad2(local.minute)}:${pad2(local.second)}${offsetString}`;
  return {
    timeZone: SA_TIMEZONE,
    offsetMinutes,
    offsetHours: offsetMinutes / 60,
    offsetString,
    utcOffsetLabel: `UTC${offsetString}`,
    abbreviation,
    isDst,
    parts: local,
    hhmm: `${pad2(local.hour)}:${pad2(local.minute)}`,
    hhmmss: `${pad2(local.hour)}:${pad2(local.minute)}:${pad2(local.second)}`,
    isoLocal,
    isoUtc: date.toISOString(),
  };
}

/**
 * Format dual-mode HUD clock text for the bottom `LIVE` pill:
 *  - `mode === 'utc'`      -> `HH:MM UTC`
 *  - `mode === 'adelaide'` -> `HH:MM UTC · HH:MM ACDT` (or `ACST`)
 */
export function formatDualClockLabel(
  input = new Date(),
  mode = 'utc',
  { includeSeconds = false } = {},
) {
  const date = toValidDate(input);
  const utcH = pad2(date.getUTCHours());
  const utcM = pad2(date.getUTCMinutes());
  const utcS = pad2(date.getUTCSeconds());
  const utcPart = includeSeconds
    ? `${utcH}:${utcM}:${utcS} UTC`
    : `${utcH}:${utcM} UTC`;
  if (mode !== 'adelaide') {
    return utcPart;
  }
  const sa = resolveAdelaideTime(date);
  const saTime = includeSeconds ? sa.hhmmss : sa.hhmm;
  return `${utcPart} · ${saTime} ${sa.abbreviation}`;
}

/**
 * Format a single-timezone HUD clock reading + badge for the collapsed mobile
 * `LIVE` pill so tapping the badge switches cleanly between:
 *  - `mode === 'utc'`      -> `{ time: '07:57', badge: 'UTC', mode: 'utc' }`
 *  - `mode === 'adelaide'` -> `{ time: '18:27', badge: 'ACDT' | 'ACST', mode: 'adelaide' }`
 * without cramming both timestamps side-by-side or truncating on narrow screens.
 */
export function formatSingleClockTime(
  input = new Date(),
  mode = 'utc',
  { includeSeconds = false } = {},
) {
  const date = toValidDate(input);
  if (mode === 'adelaide') {
    const sa = resolveAdelaideTime(date);
    return {
      time: includeSeconds ? sa.hhmmss : sa.hhmm,
      badge: sa.abbreviation,
      utcOffsetLabel: sa.utcOffsetLabel,
      mode: 'adelaide',
    };
  }
  const utcH = pad2(date.getUTCHours());
  const utcM = pad2(date.getUTCMinutes());
  const utcS = pad2(date.getUTCSeconds());
  return {
    time: includeSeconds ? `${utcH}:${utcM}:${utcS}` : `${utcH}:${utcM}`,
    badge: 'UTC',
    utcOffsetLabel: 'UTC+00:00',
    mode: 'utc',
  };
}

/**
 * Format the South Australia suffix appended inside the expanded timeline
 * header `<time class="world-timeline-time">` pill (e.g. ` · 18:27 ACDT`).
 */
export function formatExpandedSaSuffix(
  input = new Date(),
  { includeSeconds = false } = {},
) {
  const sa = resolveAdelaideTime(input);
  const saTime = includeSeconds ? sa.hhmmss : sa.hhmm;
  return ` · ${saTime} ${sa.abbreviation}`;
}

/**
 * Determine whether a calendar Y-M-D falls in the historical Gregorian calendar
 * (on or after 1582-10-15) vs Julian calendar (on or before 1582-10-04).
 */
export function isHistoricalGregorianDate(year, month, day) {
  if (year > 1582) return true;
  if (year < 1582) return false;
  if (month > 10) return true;
  if (month < 10) return false;
  return day >= 15;
}

/**
 * Convert a calendar date/time (UTC) into exact Julian Day Number (`JDN`).
 *
 * Uses Meeus's astronomical algorithm where integer JDN falls at 12:00:00 UTC
 * (e.g. 2000-01-01 12:00:00 UTC === 2451545.0, J2000.0; 1970-01-01 00:00:00 UTC
 * === 2440587.5) with zero UTC-midnight truncation or local timezone drift.
 *
 * @param {number} year   Astronomical year (1 BCE = 0, 2 BCE = -1)
 * @param {number} month  1..12
 * @param {number} day    1..31 (may include fractional day if hour/min/sec omitted)
 * @param {object} [opts]
 * @param {number} [opts.hour=12]
 * @param {number} [opts.minute=0]
 * @param {number} [opts.second=0]
 * @param {number} [opts.millisecond=0]
 * @param {'gregorian'|'julian'|'historical'} [opts.calendar='gregorian']
 */
export function calendarToJdn(
  year,
  month,
  day,
  {
    hour = 12,
    minute = 0,
    second = 0,
    millisecond = 0,
    calendar = 'gregorian',
  } = {},
) {
  let y = Math.trunc(Number(year));
  let m = Math.trunc(Number(month));
  const dWhole = Math.trunc(Number(day));
  const dayFracFromDay = Number(day) - dWhole;
  if (m <= 2) {
    y -= 1;
    m += 12;
  }

  const useGregorian =
    calendar === 'gregorian'
      ? true
      : calendar === 'julian'
        ? false
        : isHistoricalGregorianDate(
            Math.trunc(Number(year)),
            Math.trunc(Number(month)),
            dWhole,
          );

  let b = 0;
  if (useGregorian) {
    const a = Math.floor(y / 100);
    b = 2 - a + Math.floor(a / 4);
  }

  const jdnNoon =
    Math.floor(365.25 * (y + 4716)) +
    Math.floor(30.6001 * (m + 1)) +
    dWhole +
    b -
    1524.5;

  const timeFraction =
    dayFracFromDay +
    (Number(hour) || 0) / 24 +
    (Number(minute) || 0) / 1440 +
    (Number(second) || 0) / 86_400 +
    (Number(millisecond) || 0) / 86_400_000;

  return jdnNoon + timeFraction;
}

/** Proleptic Gregorian Y-M-D + UTC time -> exact JDN. */
export function gregorianToJdn(year, month, day, opts = {}) {
  return calendarToJdn(year, month, day, { ...opts, calendar: 'gregorian' });
}

/** Proleptic / historical Julian Y-M-D + UTC time -> exact JDN. */
export function julianToJdn(year, month, day, opts = {}) {
  return calendarToJdn(year, month, day, { ...opts, calendar: 'julian' });
}

/**
 * Convert a JS `Date` / Unix timestamp (ms) / ISO string directly into exact
 * astronomical Julian Day Number (`JDN`) without local timezone contamination.
 */
export function dateToJdn(input = new Date()) {
  const date = toValidDate(input);
  return calendarToJdn(
    date.getUTCFullYear(),
    date.getUTCMonth() + 1,
    date.getUTCDate(),
    {
      hour: date.getUTCHours(),
      minute: date.getUTCMinutes(),
      second: date.getUTCSeconds(),
      millisecond: date.getUTCMilliseconds(),
      calendar: 'gregorian',
    },
  );
}

/**
 * Convert an exact Julian Day Number (`JDN`) back into calendar Y-M-D + UTC
 * H:M:S components (proleptic Gregorian, Julian, or historical cutover).
 */
export function jdnToCalendarDate(jdn, { calendar = 'gregorian' } = {}) {
  const jd = Number(jdn);
  if (!Number.isFinite(jd)) {
    throw new RangeError(`Invalid JDN: ${String(jdn)}`);
  }
  const shifted = jd + 0.5;
  const z = Math.floor(shifted);
  const f = shifted - z;

  const useGregorian =
    calendar === 'gregorian'
      ? true
      : calendar === 'julian'
        ? false
        : z >= GREGORIAN_REFORM_JDN;

  let a = z;
  if (useGregorian) {
    const alpha = Math.floor((z - 1867216.25) / 36524.25);
    a = z + 1 + alpha - Math.floor(alpha / 4);
  }

  const b = a + 1524;
  const c = Math.floor((b - 122.1) / 365.25);
  const d = Math.floor(365.25 * c);
  const e = Math.floor((b - d) / 30.6001);

  const day = b - d - Math.floor(30.6001 * e);
  const month = e < 14 ? e - 1 : e - 13;
  const year = month > 2 ? c - 4716 : c - 4715;

  const totalMs = Math.round(f * 86_400_000);
  const clampedMs = Math.min(86_399_999, Math.max(0, totalMs));
  const hour = Math.floor(clampedMs / 3_600_000);
  const remAfterHour = clampedMs - hour * 3_600_000;
  const minute = Math.floor(remAfterHour / 60_000);
  const remAfterMinute = remAfterHour - minute * 60_000;
  const second = Math.floor(remAfterMinute / 1000);
  const millisecond = remAfterMinute - second * 1000;

  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    millisecond,
    calendar: useGregorian ? 'gregorian' : 'julian',
  };
}

/**
 * Convert an exact JDN directly to a JS `Date` (UTC instant).
 */
export function jdnToDate(jdn) {
  const jd = Number(jdn);
  if (!Number.isFinite(jd)) {
    throw new RangeError(`Invalid JDN: ${String(jdn)}`);
  }
  return new Date(Math.round((jd - 2440587.5) * 86_400_000));
}
