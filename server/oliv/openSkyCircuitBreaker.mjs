/**
 * Shared O.L.I.V. OpenSky 15-Minute Circuit-Breaker, Static Trace Host 403
 * Circuit-Breaker, and Bounded Server + Upstash Flight/Vessel Track Recorder.
 *
 * Unifies failover timing across BOTH live ADS-B polling (`/api/flights` in
 * `resilientProxies.mjs`) AND aircraft track backfill (`/api/oliv/tracks/aircraft`
 * in `craftTracks.mjs`):
 *  - OpenSky HTTP timeout capped at `1,800ms`.
 *  - Any OpenSky timeout or `403`/`429` trips the shared `15-minute` cooldown
 *    so subsequent flight polls and track queries fail over in `0ms` directly
 *    to `opendata.adsb.fi` and `api.adsb.lol`.
 *  - Static tar1090 trace hosts (`globe.adsb.fi`, `adsb.lol`) returning
 *    Cloudflare WAF `HTTP 403` trip a fast per-host `15-minute` cooldown so
 *    requests skip WAF-blocked trace shards immediately.
 *  - Bounded LRU flight (`<= 12 MB`, 3h TTL) and vessel (`12h` TTL) breadcrumb
 *    recorders capture quantized `[tsSec, lat, lon, altFt]` / `[tsSec, lat, lon, speedKt]`
 *    positions from working live ADS-B and Open Waters AIS polls and
 *    asynchronously batch-sync regional tracks to Upstash Redis via `/pipeline`.
 */

export const OPENSKY_FAST_TIMEOUT_MS = 1_800;
export const OPENSKY_SHARED_COOLDOWN_MS = 15 * 60_000;
export const TRACE_HOST_403_COOLDOWN_MS = 15 * 60_000;

export const FLIGHT_TRACK_TTL_SEC = 6 * 3600; // 6h
export const VESSEL_TRACK_TTL_SEC = 12 * 3600; // 12h
export const FLIGHT_RECORDER_MAX_BYTES = 12 * 1024 * 1024; // <= 12 MB
export const FLIGHT_RECORDER_MAX_AIRCRAFT = 6_000;
export const FLIGHT_RECORDER_MAX_POINTS = 180;
export const VESSEL_RECORDER_MAX_VESSELS = 6_000;
export const VESSEL_RECORDER_MAX_POINTS = 180;

// Quantization / deduplication intervals so free-tier Upstash writes stay bounded.
const FLIGHT_MIN_STEP_SEC = 12;
const VESSEL_MIN_STEP_SEC = 45;
const UPSTASH_FLUSH_MIN_INTERVAL_MS = 15_000;
const UPSTASH_MAX_BATCH_KEYS = 40;

/**
 * Create a shared circuit-breaker for OpenSky OAuth2 / REST calls.
 */
export function createSharedOpenSkyBreaker({
  cooldownMs = OPENSKY_SHARED_COOLDOWN_MS,
  now = () => Date.now(),
} = {}) {
  let cooldownUntil = 0;
  let lastReason = null;
  let lastStatus = 0;
  let tripCount = 0;

  return {
    isOpen(atMs = now()) {
      return atMs < cooldownUntil;
    },
    remainingMs(atMs = now()) {
      return Math.max(0, cooldownUntil - atMs);
    },
    trip(
      reason = 'timeout',
      statusCode = 504,
      overrideCooldownMs = null,
      atMs = now(),
    ) {
      const waitMs =
        Number.isFinite(overrideCooldownMs) && overrideCooldownMs > 0
          ? overrideCooldownMs
          : cooldownMs;
      cooldownUntil = Math.max(cooldownUntil, atMs + waitMs);
      lastReason = String(reason || 'timeout');
      lastStatus = Number(statusCode) || 504;
      tripCount += 1;
      return cooldownUntil;
    },
    recordSuccess() {
      cooldownUntil = 0;
      lastReason = null;
      lastStatus = 200;
    },
    reset() {
      cooldownUntil = 0;
      lastReason = null;
      lastStatus = 0;
      tripCount = 0;
    },
    getStatus(atMs = now()) {
      return {
        open: atMs < cooldownUntil,
        reason: lastReason,
        statusCode: lastStatus,
        remainingMs: Math.max(0, cooldownUntil - atMs),
        cooldownUntil,
        tripCount,
      };
    },
  };
}

/**
 * Create a fast per-host circuit-breaker (e.g., for Cloudflare WAF HTTP 403
 * on `globe.adsb.fi/data/traces/` or `adsb.lol/data/traces/`).
 */
export function createHostCooldownBreaker({
  cooldownMs = TRACE_HOST_403_COOLDOWN_MS,
  now = () => Date.now(),
} = {}) {
  const hosts = new Map();

  return {
    isOpen(hostKey, atMs = now()) {
      const entry = hosts.get(String(hostKey || '').toLowerCase());
      if (!entry) return false;
      if (atMs >= entry.until) {
        hosts.delete(String(hostKey || '').toLowerCase());
        return false;
      }
      return true;
    },
    trip(hostKey, statusCode = 403, overrideCooldownMs = null, atMs = now()) {
      const key = String(hostKey || '').toLowerCase();
      if (!key) return 0;
      const waitMs =
        Number.isFinite(overrideCooldownMs) && overrideCooldownMs > 0
          ? overrideCooldownMs
          : cooldownMs;
      const until = atMs + waitMs;
      hosts.set(key, { until, statusCode: Number(statusCode) || 403 });
      return until;
    },
    reset(hostKey = null) {
      if (hostKey) hosts.delete(String(hostKey).toLowerCase());
      else hosts.clear();
    },
    getStatus(hostKey, atMs = now()) {
      const key = String(hostKey || '').toLowerCase();
      const entry = hosts.get(key);
      if (!entry || atMs >= entry.until) {
        return { open: false, statusCode: 0, remainingMs: 0 };
      }
      return {
        open: true,
        statusCode: entry.statusCode,
        remainingMs: Math.max(0, entry.until - atMs),
      };
    },
  };
}

export const SHARED_OPENSKY_BREAKER = createSharedOpenSkyBreaker();
export const SHARED_TRACE_HOST_BREAKER = createHostCooldownBreaker();

function roundCoord(v) {
  return Math.round(Number(v) * 10_000) / 10_000;
}

function quantizeAltFt(altMetersOrFt, isFeet = false) {
  const n = Number(altMetersOrFt);
  if (!Number.isFinite(n)) return 0;
  const ft = isFeet ? n : n * 3.28084;
  return Math.max(-1000, Math.min(120_000, Math.round(ft / 25) * 25));
}

export const FLIGHT_STAGNANT_MIN_MOVE_M = 45;
const EARTH_RADIUS_M = 6_378_137.0;

function haversineMeters(lat1, lon1, lat2, lon2) {
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const r1 = lat1 * toRad;
  const r2 = lat2 * toRad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(r1) * Math.cos(r2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

function quantizeSpeedKt(speedKt) {
  const n = Number(speedKt);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(Math.min(100, n) * 10) / 10;
}

function quantizeFlightGsKt(gsKt) {
  const n = Number(gsKt);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(Math.min(1_200, n) * 10) / 10;
}

function quantizeTrackDeg(trackDeg) {
  const n = Number(trackDeg);
  if (!Number.isFinite(n)) return null;
  return Math.round((((n % 360) + 360) % 360) * 10) / 10;
}

/**
 * Compact quantized breadcrumb tuple codec:
 *  - Flight tuple: `[tsSec, lat, lon, baroAltFt, trackDeg, gsKt]`
 *    (backward-compatible with legacy 4-element `[tsSec, lat, lon, altFt]`)
 *  - Vessel tuple: `[tsSec, lat, lon, speedKt]`
 */
export function decodeFlightTuples(tuples) {
  if (!Array.isArray(tuples)) return [];
  const out = [];
  for (const row of tuples) {
    if (!Array.isArray(row) || row.length < 3) continue;
    const t = Number(row[0]);
    const lat = Number(row[1]);
    const lon = Number(row[2]);
    const altFt = Number(row[3] ?? 0);
    const trackDeg =
      row.length >= 5 && row[4] !== null && row[4] !== undefined
        ? Number(row[4])
        : NaN;
    const gsKt =
      row.length >= 6 && row[5] !== null && row[5] !== undefined
        ? Number(row[5])
        : NaN;
    if (!Number.isFinite(t) || !Number.isFinite(lat) || !Number.isFinite(lon)) {
      continue;
    }
    const altMeters = Number.isFinite(altFt) ? Math.round(altFt * 0.3048) : 0;
    out.push({
      t: Math.floor(t),
      lat,
      lon,
      altMeters,
      ...(Number.isFinite(altFt) ? { baroAltFt: Math.round(altFt) } : {}),
      ...(Number.isFinite(trackDeg) ? { heading: trackDeg } : {}),
      ...(Number.isFinite(gsKt) ? { speed: gsKt } : {}),
      onGround: Number.isFinite(altFt) && altFt <= 50,
    });
  }
  return out;
}

export function decodeVesselTuples(tuples) {
  if (!Array.isArray(tuples)) return [];
  const out = [];
  for (const row of tuples) {
    if (!Array.isArray(row) || row.length < 3) continue;
    const t = Number(row[0]);
    const lat = Number(row[1]);
    const lon = Number(row[2]);
    const speed = Number(row[3]);
    if (!Number.isFinite(t) || !Number.isFinite(lat) || !Number.isFinite(lon)) {
      continue;
    }
    out.push({
      t: Math.floor(t),
      lat,
      lon,
      altMeters: 0,
      ...(Number.isFinite(speed) ? { speed } : {}),
    });
  }
  return out;
}

/**
 * Create a bounded server LRU + optional Upstash Redis ring-buffer track
 * recorder for both live aircraft ADS-B polls (`oliv:ftrack:<icao24>`, 6h TTL)
 * and live vessel AIS polls/streams (`oliv:vtrack:<mmsi>`, 12h TTL).
 */
export function createServerTrackRecorder({
  upstashTrackStore = null,
  maxBytes = FLIGHT_RECORDER_MAX_BYTES,
  maxAircraft = FLIGHT_RECORDER_MAX_AIRCRAFT,
  maxVessels = VESSEL_RECORDER_MAX_VESSELS,
  maxPoints = FLIGHT_RECORDER_MAX_POINTS,
  flushIntervalMs = UPSTASH_FLUSH_MIN_INTERVAL_MS,
  now = () => Date.now(),
} = {}) {
  const flightRing = new Map(); // icao24 -> { callsign, tuples: [[tsSec, lat, lon, baroAltFt, trackDeg, gsKt]], bytes, updatedAt }
  const vesselRing = new Map(); // mmsi -> { name, tuples: [[tsSec, lat, lon, speedKt]], bytes, updatedAt }
  const dirtyFlights = new Set();
  const dirtyVessels = new Set();
  let totalFlightBytes = 0;
  let totalVesselBytes = 0;
  let lastFlushAt = 0;
  let flushPending = false;

  const estimateTupleBytes = (tuples) => tuples.length * 48 + 64;

  function evictFlightsIfNeeded() {
    while (flightRing.size > maxAircraft || totalFlightBytes > maxBytes) {
      const oldestKey = flightRing.keys().next().value;
      if (!oldestKey) break;
      const old = flightRing.get(oldestKey);
      totalFlightBytes = Math.max(0, totalFlightBytes - (old?.bytes || 0));
      flightRing.delete(oldestKey);
      dirtyFlights.delete(oldestKey);
    }
  }

  function evictVesselsIfNeeded() {
    const vesselBudgetBytes = Math.max(
      2 * 1024 * 1024,
      Math.floor(maxBytes / 2),
    );
    while (
      vesselRing.size > maxVessels ||
      totalVesselBytes > vesselBudgetBytes
    ) {
      const oldestKey = vesselRing.keys().next().value;
      if (!oldestKey) break;
      const old = vesselRing.get(oldestKey);
      totalVesselBytes = Math.max(0, totalVesselBytes - (old?.bytes || 0));
      vesselRing.delete(oldestKey);
      dirtyVessels.delete(oldestKey);
    }
  }

  function scheduleUpstashFlush(force = false) {
    if (!upstashTrackStore?.isEnabled?.()) return;
    if (dirtyFlights.size === 0 && dirtyVessels.size === 0) return;
    const elapsed = now() - lastFlushAt;
    if (!force && (flushPending || elapsed < flushIntervalMs)) return;

    const batch = [];
    for (const icao of dirtyFlights) {
      if (batch.length >= UPSTASH_MAX_BATCH_KEYS) break;
      const rec = flightRing.get(icao);
      dirtyFlights.delete(icao);
      if (!rec || rec.tuples.length === 0) continue;
      batch.push({
        kind: 'flight',
        id: icao,
        value: { c: rec.callsign || '', p: rec.tuples },
        ttlSeconds: FLIGHT_TRACK_TTL_SEC,
      });
    }
    for (const mmsi of dirtyVessels) {
      if (batch.length >= UPSTASH_MAX_BATCH_KEYS) break;
      const rec = vesselRing.get(mmsi);
      dirtyVessels.delete(mmsi);
      if (!rec || rec.tuples.length === 0) continue;
      batch.push({
        kind: 'vessel',
        id: mmsi,
        value: { n: rec.name || '', p: rec.tuples },
        ttlSeconds: VESSEL_TRACK_TTL_SEC,
      });
    }
    if (batch.length === 0) return;

    lastFlushAt = now();
    flushPending = true;
    return Promise.resolve(upstashTrackStore.batchSetTracks(batch))
      .catch(() => {})
      .finally(() => {
        flushPending = false;
      });
  }

  /**
   * Ingest normalized OpenSky-shaped `states` rows from live `/api/flights`
   * responses (e.g., `opendata.adsb.fi` or `api.adsb.lol`).
   * OpenSky state vector: `[icao24, callsign, originCountry, timePos, lastContact, lon, lat, baroAltM, onGround, velMps, track, ...]`
   */
  function recordFlightStates(states, tsMs = now()) {
    if (!Array.isArray(states) || states.length === 0) return 0;
    const nowSec = Math.floor(tsMs / 1000);
    const cutoffSec = nowSec - FLIGHT_TRACK_TTL_SEC;
    let recorded = 0;

    for (const s of states) {
      if (!Array.isArray(s) || s.length < 7) continue;
      const icao = String(s[0] || '')
        .trim()
        .toLowerCase();
      if (!/^[0-9a-f]{6}$/.test(icao)) continue;
      const lon = Number(s[5]);
      const lat = Number(s[6]);
      if (
        !Number.isFinite(lat) ||
        !Number.isFinite(lon) ||
        Math.abs(lat) > 90 ||
        Math.abs(lon) > 180 ||
        (lat === 0 && lon === 0)
      ) {
        continue;
      }
      const callsign = String(s[1] || '')
        .trim()
        .toUpperCase()
        .slice(0, 12);
      const tPos = Number(s[3] || s[4] || nowSec);
      const tsSec =
        Number.isFinite(tPos) && tPos > 1_000_000_000
          ? Math.floor(tPos)
          : nowSec;
      const onGround = Boolean(s[8]);
      const altMeters = Number.isFinite(Number(s[7]))
        ? Number(s[7])
        : Number.isFinite(Number(s[13]))
          ? Number(s[13])
          : 0;
      const altFt = onGround ? 0 : quantizeAltFt(altMeters, false);
      const velMps =
        s[9] !== null && s[9] !== undefined && Number.isFinite(Number(s[9]))
          ? Number(s[9])
          : NaN;
      const gsKt = Number.isFinite(velMps)
        ? quantizeFlightGsKt(velMps * 1.943844)
        : null;
      const trackDeg =
        s[10] !== null && s[10] !== undefined && Number.isFinite(Number(s[10]))
          ? quantizeTrackDeg(Number(s[10]))
          : null;
      const qLat = roundCoord(lat);
      const qLon = roundCoord(lon);

      let rec = flightRing.get(icao);
      if (rec) {
        flightRing.delete(icao); // refresh LRU position
        totalFlightBytes = Math.max(0, totalFlightBytes - rec.bytes);
      } else {
        rec = { callsign, tuples: [], bytes: 0, updatedAt: tsMs };
      }
      if (callsign) rec.callsign = callsign;

      const tuples = rec.tuples;
      while (tuples.length > 0 && tuples[0][0] < cutoffSec) {
        tuples.shift();
      }
      const last = tuples[tuples.length - 1];
      // Stage 3.0.9 Ocean Crab-Kink Fix: skip stagnant transponder fixes when
      // `(lat, lon)` moves `< 45 m` OR `time_position` / `seen_pos` has not advanced.
      const movedEnough =
        !last ||
        haversineMeters(last[1], last[2], qLat, qLon) >=
          FLIGHT_STAGNANT_MIN_MOVE_M;
      const timeAdvanced =
        !last || (tsSec > last[0] && tsSec - last[0] >= FLIGHT_MIN_STEP_SEC);
      if (!last || (timeAdvanced && movedEnough)) {
        if (last && tsSec <= last[0]) {
          // Out-of-order or stagnant frame; keep ring strictly monotonic
        } else {
          tuples.push([tsSec, qLat, qLon, altFt, trackDeg, gsKt]);
          while (tuples.length > maxPoints) tuples.shift();
          recorded += 1;
          dirtyFlights.add(icao);
        }
      }

      rec.updatedAt = tsMs;
      rec.bytes = estimateTupleBytes(tuples);
      totalFlightBytes += rec.bytes;
      flightRing.set(icao, rec);
    }

    evictFlightsIfNeeded();
    if (recorded > 0) scheduleUpstashFlush(false);
    return recorded;
  }

  /**
   * Ingest normalized vessel rows from live Open Waters AIS snapshot polls
   * or WebSocket stream updates.
   */
  function recordVesselRows(rows, tsMs = now()) {
    if (!Array.isArray(rows) || rows.length === 0) return 0;
    const nowSec = Math.floor(tsMs / 1000);
    const cutoffSec = nowSec - VESSEL_TRACK_TTL_SEC;
    let recorded = 0;

    for (const row of rows) {
      const mmsi = String(row?.mmsi || '')
        .replace(/\D/g, '')
        .trim();
      if (!/^\d{5,10}$/.test(mmsi)) continue;
      const lat = Number(row.lat);
      const lon = Number(row.lon);
      if (
        !Number.isFinite(lat) ||
        !Number.isFinite(lon) ||
        Math.abs(lat) > 90 ||
        Math.abs(lon) > 180 ||
        (lat === 0 && lon === 0)
      ) {
        continue;
      }
      const tsSec =
        Number.isFinite(Number(row.last_position_epoch)) &&
        Number(row.last_position_epoch) > 1_000_000_000
          ? Math.floor(Number(row.last_position_epoch))
          : nowSec;
      const qLat = roundCoord(lat);
      const qLon = roundCoord(lon);
      const speedKt = quantizeSpeedKt(row.speed ?? row.sog ?? 0);
      const name = String(row.name || '')
        .trim()
        .slice(0, 64);

      let rec = vesselRing.get(mmsi);
      if (rec) {
        vesselRing.delete(mmsi);
        totalVesselBytes = Math.max(0, totalVesselBytes - rec.bytes);
      } else {
        rec = { name, tuples: [], bytes: 0, updatedAt: tsMs };
      }
      if (name) rec.name = name;

      const tuples = rec.tuples;
      while (tuples.length > 0 && tuples[0][0] < cutoffSec) {
        tuples.shift();
      }
      const last = tuples[tuples.length - 1];
      const moved =
        !last ||
        Math.abs(last[1] - qLat) >= 0.0002 ||
        Math.abs(last[2] - qLon) >= 0.0002 ||
        Math.abs(last[3] - speedKt) >= 0.5;
      if (!last || (tsSec - last[0] >= VESSEL_MIN_STEP_SEC && moved)) {
        if (!last || tsSec >= last[0]) {
          tuples.push([tsSec, qLat, qLon, speedKt]);
          while (tuples.length > VESSEL_RECORDER_MAX_POINTS) tuples.shift();
          recorded += 1;
          dirtyVessels.add(mmsi);
        }
      }

      rec.updatedAt = tsMs;
      rec.bytes = estimateTupleBytes(tuples);
      totalVesselBytes += rec.bytes;
      vesselRing.set(mmsi, rec);
    }

    evictVesselsIfNeeded();
    if (recorded > 0) scheduleUpstashFlush(false);
    return recorded;
  }

  async function getFlightTrack(icao24) {
    const key = String(icao24 || '')
      .trim()
      .toLowerCase();
    if (!key) return { callsign: '', points: [], source: null };
    const localRec = flightRing.get(key);
    let callsign = localRec?.callsign || '';
    let localPts = localRec ? decodeFlightTuples(localRec.tuples) : [];
    let remotePts = [];
    if (upstashTrackStore?.isEnabled?.()) {
      try {
        const remote = await upstashTrackStore.getTrack('flight', key);
        if (remote && Array.isArray(remote.p)) {
          remotePts = decodeFlightTuples(remote.p);
          if (!callsign && typeof remote.c === 'string') callsign = remote.c;
        }
      } catch {
        /* best effort Upstash hydration */
      }
    }
    const merged = mergeTimePoints(remotePts, localPts);
    const source =
      remotePts.length > 0 && localPts.length > 0
        ? 'upstash_and_server_ring'
        : remotePts.length > 0
          ? 'upstash_track_ring'
          : localPts.length > 0
            ? 'server_track_ring'
            : null;
    return { callsign, points: merged, source };
  }

  async function getVesselTrack(mmsi) {
    const key = String(mmsi || '')
      .replace(/\D/g, '')
      .trim();
    if (!key) return { name: '', points: [], source: null };
    const localRec = vesselRing.get(key);
    let name = localRec?.name || '';
    let localPts = localRec ? decodeVesselTuples(localRec.tuples) : [];
    let remotePts = [];
    if (upstashTrackStore?.isEnabled?.()) {
      try {
        const remote = await upstashTrackStore.getTrack('vessel', key);
        if (remote && Array.isArray(remote.p)) {
          remotePts = decodeVesselTuples(remote.p);
          if (!name && typeof remote.n === 'string') name = remote.n;
        }
      } catch {
        /* best effort Upstash hydration */
      }
    }
    const merged = mergeTimePoints(remotePts, localPts);
    const source =
      remotePts.length > 0 && localPts.length > 0
        ? 'upstash_and_server_vessel_ring'
        : remotePts.length > 0
          ? 'upstash_vessel_ring'
          : localPts.length > 0
            ? 'server_vessel_ring'
            : null;
    return { name, points: merged, source };
  }

  /**
   * Persist a full multi-point track (e.g., from background OpenSky `/api/tracks/all`)
   * into the bounded server LRU and Upstash `6h` track store (`oliv:ftrack:<icao24>`).
   */
  function recordFlightTrackPoints(
    icao24,
    callsign = '',
    points = [],
    tsMs = now(),
  ) {
    const icao = String(icao24 || '')
      .trim()
      .toLowerCase();
    if (
      !/^[0-9a-f]{4,8}$/.test(icao) ||
      !Array.isArray(points) ||
      points.length === 0
    ) {
      return 0;
    }
    const nowSec = Math.floor(tsMs / 1000);
    const cutoffSec = nowSec - FLIGHT_TRACK_TTL_SEC;
    const cleanCallsign = String(callsign || '')
      .trim()
      .toUpperCase()
      .slice(0, 12);
    let rec = flightRing.get(icao);
    if (rec) {
      flightRing.delete(icao);
      totalFlightBytes = Math.max(0, totalFlightBytes - rec.bytes);
    } else {
      rec = { callsign: cleanCallsign, tuples: [], bytes: 0, updatedAt: tsMs };
    }
    if (cleanCallsign) rec.callsign = cleanCallsign;

    const mergedRaw = [];
    for (const row of rec.tuples) {
      if (Array.isArray(row) && row.length >= 3 && row[0] >= cutoffSec) {
        mergedRaw.push(row);
      }
    }
    let added = 0;
    for (const pt of points) {
      if (!pt || !Number.isFinite(pt.lat) || !Number.isFinite(pt.lon)) continue;
      const t = Number.isFinite(Number(pt.t))
        ? Math.floor(Number(pt.t))
        : nowSec;
      if (t < cutoffSec) continue;
      const altM = Number.isFinite(Number(pt.altMeters))
        ? Number(pt.altMeters)
        : 0;
      const altFt = pt.onGround ? 0 : quantizeAltFt(altM, false);
      const trackDeg = quantizeTrackDeg(pt.heading ?? pt.track ?? NaN);
      const gsKt = quantizeFlightGsKt(pt.speed ?? pt.gs ?? NaN);
      mergedRaw.push([
        t,
        roundCoord(pt.lat),
        roundCoord(pt.lon),
        altFt,
        trackDeg,
        gsKt,
      ]);
      added += 1;
    }
    mergedRaw.sort((a, b) => a[0] - b[0]);
    const deduped = [];
    for (const row of mergedRaw) {
      const prev = deduped[deduped.length - 1];
      if (
        prev &&
        Math.abs(row[0] - prev[0]) <= 2 &&
        Math.abs(row[1] - prev[1]) < 0.0002 &&
        Math.abs(row[2] - prev[2]) < 0.0002
      ) {
        continue;
      }
      deduped.push(row);
    }
    const finalTuples =
      deduped.length > maxPoints
        ? deduped.slice(deduped.length - maxPoints)
        : deduped;
    rec.tuples = finalTuples;
    rec.updatedAt = tsMs;
    rec.bytes = estimateTupleBytes(finalTuples);
    totalFlightBytes += rec.bytes;
    flightRing.set(icao, rec);
    if (added > 0) {
      dirtyFlights.add(icao);
      evictFlightsIfNeeded();
      scheduleUpstashFlush(true);
    }
    return added;
  }

  function flushNow() {
    return scheduleUpstashFlush(true) || Promise.resolve();
  }

  function getRawFlightTuples(icao24) {
    const key = String(icao24 || '')
      .trim()
      .toLowerCase();
    const rec = key ? flightRing.get(key) : null;
    return rec && Array.isArray(rec.tuples)
      ? rec.tuples.map((row) => [...row])
      : [];
  }

  function getStats() {
    return {
      aircraftCount: flightRing.size,
      vesselCount: vesselRing.size,
      flightBytes: totalFlightBytes,
      vesselBytes: totalVesselBytes,
      maxBytes,
      dirtyFlights: dirtyFlights.size,
      dirtyVessels: dirtyVessels.size,
    };
  }

  return {
    recordFlightStates,
    recordFlightTrackPoints,
    recordVesselRows,
    getFlightTrack,
    getVesselTrack,
    getRawFlightTuples,
    flushNow,
    getStats,
  };
}

function mergeTimePoints(a = [], b = []) {
  const combined = [...a, ...b].filter(
    (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon),
  );
  if (combined.length <= 1) return combined;
  combined.sort((x, y) => (x.t || 0) - (y.t || 0));
  const out = [];
  for (const pt of combined) {
    const prev = out[out.length - 1];
    if (
      prev &&
      Math.abs((pt.t || 0) - (prev.t || 0)) <= 2 &&
      Math.abs(pt.lat - prev.lat) < 0.0002 &&
      Math.abs(pt.lon - prev.lon) < 0.0002
    ) {
      continue;
    }
    out.push(pt);
  }
  return out;
}
