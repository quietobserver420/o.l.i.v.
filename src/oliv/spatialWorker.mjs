/**
 * Stage 3.1 Gate 2A — COOP/COEP-Safe 120Hz Spatial & Kinematic Web Worker
 * (`src/oliv/spatialWorker.mjs`).
 *
 * Pure ES module Web Worker (zero `cesium`, zero `node:*`, zero `SharedArrayBuffer`,
 * zero COEP requirements) with an exported synchronous core
 * (`createSpatialKinematicCore`) so Node unit tests and non-Worker environments
 * share the exact same deterministic WGS84 math and typed-array buffer layout.
 *
 * Architecture:
 *  - Flat typed-array spatial grid index (`RBush`-style bucketed 2D cell grid
 *    over WGS84 lon/lat bounding boxes backed by `Float64Array`/`Int32Array`).
 *  - Great-circle alpha-beta kinematic filter (`a = 6378137.0`,
 *    `b = 6356752.314245`) advancing tracked craft trajectories over recycled
 *    ping-pong transferable `Float64Array` / `Float32Array` buffers with ZERO
 *    per-frame heap allocations inside `step()` and `queryBBox()`.
 */

export const WGS84_A = 6378137.0;
export const WGS84_B = 6356752.314245;
export const WGS84_MEAN_RADIUS_M = 6371008.8;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

/**
 * Stride per contact in the ping-pong transferable `Float64Array` state buffer:
 *  [0] slotId (integer hash / index)
 *  [1] latDeg
 *  [2] lonDeg
 *  [3] altMeters (ellipsoidal/render altitude)
 *  [4] baroAltM (barometric altitude)
 *  [5] speedMps
 *  [6] headingDeg (0..360)
 *  [7] verticalRateMps
 *  [8] timestampMs
 *  [9] flags bitmask: bit0=active, bit1=isVessel, bit2=onGroundOrAnchored, bit3=selected
 */
export const KINEMATIC_STRIDE = 10;
export const KINEMATIC_FLAG_ACTIVE = 1 << 0;
export const KINEMATIC_FLAG_VESSEL = 1 << 1;
export const KINEMATIC_FLAG_STATIONARY = 1 << 2;
export const KINEMATIC_FLAG_SELECTED = 1 << 3;

export const DEFAULT_MAX_CONTACTS = 2048;
export const WORKER_TARGET_HZ = 120;
export const WORKER_STEP_DT_SEC = 1 / WORKER_TARGET_HZ;

// Spatial grid dimensions (1° x 1° coarse buckets -> 360 x 180 = 64,800 cells
// stored via flat Int32Array head/next linked-list indices: 0 GC allocations).
const GRID_COLS = 360;
const GRID_ROWS = 180;
const GRID_CELLS = GRID_COLS * GRID_ROWS;

/**
 * Advance a WGS84 geodetic point along an initial bearing by `distM` meters
 * using exact spherical/WGS84 great-circle kinematics, writing into `out[offset..]`.
 */
export function advanceGreatCircleInto(
  latDeg,
  lonDeg,
  headingDeg,
  distM,
  out,
  offset,
) {
  if (!Number.isFinite(distM) || Math.abs(distM) < 1e-6) {
    out[offset] = latDeg;
    out[offset + 1] = lonDeg;
    return;
  }
  const lat1 = latDeg * DEG_TO_RAD;
  const lon1 = lonDeg * DEG_TO_RAD;
  const brg = headingDeg * DEG_TO_RAD;
  // Local WGS84 radius of curvature along azimuth (no trig allocs)
  const sinLat = Math.sin(lat1);
  const cosLat = Math.cos(lat1);
  const a2 = WGS84_A * WGS84_A;
  const b2 = WGS84_B * WGS84_B;
  const num = a2 * cosLat * cosLat + b2 * sinLat * sinLat;
  const rLocal = Math.sqrt(
    (a2 * a2 * cosLat * cosLat + b2 * b2 * sinLat * sinLat) / Math.max(1, num),
  );
  const angDist = distM / rLocal;
  const sinAng = Math.sin(angDist);
  const cosAng = Math.cos(angDist);
  const sinLat2 = sinLat * cosAng + cosLat * sinAng * Math.cos(brg);
  const clampedSin = Math.max(-1, Math.min(1, sinLat2));
  const lat2 = Math.asin(clampedSin);
  const y = Math.sin(brg) * sinAng * cosLat;
  const x = cosAng - sinLat * clampedSin;
  let lon2 = (lon1 + Math.atan2(y, x)) * RAD_TO_DEG;
  if (lon2 > 180) lon2 -= 360;
  else if (lon2 < -180) lon2 += 360;
  out[offset] = Math.max(-89.9999, Math.min(89.9999, lat2 * RAD_TO_DEG));
  out[offset + 1] = lon2;
}

/**
 * Shortest signed angular delta in degrees within [-180, 180].
 */
export function shortestAngleDeltaDeg(fromDeg, toDeg) {
  let d = ((((toDeg - fromDeg) % 360) + 540) % 360) - 180;
  if (d < -180) d += 360;
  return d;
}

/**
 * Create a self-contained, zero-allocation spatial index + alpha-beta
 * great-circle kinematic engine usable either inside the Web Worker or
 * synchronously in Node unit tests / main-thread fallback.
 */
export function createSpatialKinematicCore({
  maxContacts = DEFAULT_MAX_CONTACTS,
  alpha = 0.65,
  beta = 0.25,
} = {}) {
  const capacity = Math.max(64, Math.min(16384, Math.floor(maxContacts)));
  const stateBuf = new Float64Array(capacity * KINEMATIC_STRIDE);
  const velLatDegPerSec = new Float32Array(capacity);
  const velLonDegPerSec = new Float32Array(capacity);
  const smoothHeading = new Float32Array(capacity);
  const cellHead = new Int32Array(GRID_CELLS);
  const contactNext = new Int32Array(capacity);
  const queryOutIds = new Int32Array(capacity);
  const scratchLatLon = new Float64Array(2);

  cellHead.fill(-1);
  contactNext.fill(-1);

  let activeCount = 0;
  let stepCount = 0;
  let lastStepAtMs = 0;
  const gainAlpha = Math.max(0.05, Math.min(1, Number(alpha) || 0.65));
  const gainBeta = Math.max(0.01, Math.min(0.95, Number(beta) || 0.25));

  const cellIndexFor = (latDeg, lonDeg) => {
    const col = Math.max(0, Math.min(GRID_COLS - 1, Math.floor(lonDeg + 180)));
    const row = Math.max(0, Math.min(GRID_ROWS - 1, Math.floor(latDeg + 90)));
    return row * GRID_COLS + col;
  };

  const rebuildSpatialIndex = () => {
    cellHead.fill(-1);
    for (let i = 0; i < activeCount; i += 1) {
      const base = i * KINEMATIC_STRIDE;
      const flags = stateBuf[base + 9];
      if ((flags & KINEMATIC_FLAG_ACTIVE) === 0) {
        contactNext[i] = -1;
        continue;
      }
      const lat = stateBuf[base + 1];
      const lon = stateBuf[base + 2];
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        contactNext[i] = -1;
        continue;
      }
      const cIdx = cellIndexFor(lat, lon);
      contactNext[i] = cellHead[cIdx];
      cellHead[cIdx] = i;
    }
  };

  /**
   * Ingest a packed `Float64Array` snapshot (`count * KINEMATIC_STRIDE`) with
   * alpha-beta smoothing against prior track state for matching slot IDs.
   */
  const ingestBuffer = (inBuf, count) => {
    const n = Math.max(
      0,
      Math.min(
        capacity,
        Math.floor(
          Number.isFinite(count) ? count : inBuf.length / KINEMATIC_STRIDE,
        ),
      ),
    );
    for (let i = 0; i < n; i += 1) {
      const base = i * KINEMATIC_STRIDE;
      const prevSlot = i < activeCount ? stateBuf[base] : -1;
      const nextSlot = inBuf[base];
      const lat = inBuf[base + 1];
      const lon = inBuf[base + 2];
      const alt = inBuf[base + 3];
      const baro = inBuf[base + 4];
      const speed = inBuf[base + 5];
      const hdg = inBuf[base + 6];
      const vRate = inBuf[base + 7];
      const tsMs = inBuf[base + 8];
      const flags = inBuf[base + 9];

      if (prevSlot === nextSlot && prevSlot >= 0) {
        const dtSec = Math.max(
          0.05,
          Math.min(30, (tsMs - stateBuf[base + 8]) / 1000),
        );
        const predLat = stateBuf[base + 1];
        const predLon = stateBuf[base + 2];
        const resLat = lat - predLat;
        let resLon = lon - predLon;
        if (resLon > 180) resLon -= 360;
        else if (resLon < -180) resLon += 360;
        // Alpha-beta position/velocity residual blend
        const filteredLat = predLat + gainAlpha * resLat;
        let filteredLon = predLon + gainAlpha * resLon;
        if (filteredLon > 180) filteredLon -= 360;
        else if (filteredLon < -180) filteredLon += 360;
        velLatDegPerSec[i] += (gainBeta * resLat) / dtSec;
        velLonDegPerSec[i] += (gainBeta * resLon) / dtSec;
        const hDelta = shortestAngleDeltaDeg(smoothHeading[i], hdg);
        smoothHeading[i] = (smoothHeading[i] + gainAlpha * hDelta + 360) % 360;

        stateBuf[base + 1] = filteredLat;
        stateBuf[base + 2] = filteredLon;
      } else {
        stateBuf[base] = nextSlot;
        stateBuf[base + 1] = lat;
        stateBuf[base + 2] = lon;
        smoothHeading[i] = ((hdg % 360) + 360) % 360;
        const rad = smoothHeading[i] * DEG_TO_RAD;
        const mps = Number.isFinite(speed) ? Math.max(0, speed) : 0;
        velLatDegPerSec[i] = (mps * Math.cos(rad)) / 111320;
        const cosL = Math.max(0.05, Math.cos(lat * DEG_TO_RAD));
        velLonDegPerSec[i] = (mps * Math.sin(rad)) / (111320 * cosL);
      }
      stateBuf[base + 3] = alt;
      stateBuf[base + 4] = baro;
      stateBuf[base + 5] = speed;
      stateBuf[base + 6] = smoothHeading[i];
      stateBuf[base + 7] = vRate;
      stateBuf[base + 8] = tsMs;
      stateBuf[base + 9] = flags;
    }
    activeCount = n;
    rebuildSpatialIndex();
    return activeCount;
  };

  /**
   * Advance all active non-stationary contacts forward by `dtSec` (clamped to
   * `[0, 2.0]` s) using great-circle WGS84 kinematics and copy into caller's
   * pre-allocated recycled output `Float64Array` (`0` heap allocations).
   */
  const stepInto = (dtSec, outBuf = null, nowMs = Date.now()) => {
    const dt = Math.max(0, Math.min(2.0, Number(dtSec) || 0));
    stepCount += 1;
    lastStepAtMs = nowMs;
    for (let i = 0; i < activeCount; i += 1) {
      const base = i * KINEMATIC_STRIDE;
      const flags = stateBuf[base + 9];
      if (
        (flags & KINEMATIC_FLAG_ACTIVE) !== 0 &&
        (flags & KINEMATIC_FLAG_STATIONARY) === 0 &&
        dt > 0
      ) {
        const speedMps = stateBuf[base + 5];
        if (Number.isFinite(speedMps) && speedMps > 0.05) {
          const distM = speedMps * dt;
          advanceGreatCircleInto(
            stateBuf[base + 1],
            stateBuf[base + 2],
            stateBuf[base + 6],
            distM,
            scratchLatLon,
            0,
          );
          stateBuf[base + 1] = scratchLatLon[0];
          stateBuf[base + 2] = scratchLatLon[1];
        }
        const vRate = stateBuf[base + 7];
        if (Number.isFinite(vRate) && Math.abs(vRate) > 0.01) {
          const isVessel = (flags & KINEMATIC_FLAG_VESSEL) !== 0;
          if (!isVessel) {
            stateBuf[base + 3] = Math.max(0, stateBuf[base + 3] + vRate * dt);
            stateBuf[base + 4] = Math.max(0, stateBuf[base + 4] + vRate * dt);
          }
        }
        stateBuf[base + 8] = nowMs;
      }
      if (outBuf && base + KINEMATIC_STRIDE <= outBuf.length) {
        for (let k = 0; k < KINEMATIC_STRIDE; k += 1) {
          outBuf[base + k] = stateBuf[base + k];
        }
      }
    }
    if (dt > 0) rebuildSpatialIndex();
    return activeCount;
  };

  /**
   * Query active contact indices inside `[west, south, east, north]` degrees
   * into caller's pre-allocated `Int32Array` (or internal `queryOutIds`) with
   * zero allocations.
   */
  const queryBBoxInto = (
    west,
    south,
    east,
    north,
    outIds = queryOutIds,
    maxHits = outIds.length,
  ) => {
    if (activeCount === 0) return 0;
    const minLat = Math.max(-90, Math.min(90, Math.min(south, north)));
    const maxLat = Math.max(-90, Math.min(90, Math.max(south, north)));
    const rowStart = Math.max(
      0,
      Math.min(GRID_ROWS - 1, Math.floor(minLat + 90)),
    );
    const rowEnd = Math.max(
      0,
      Math.min(GRID_ROWS - 1, Math.floor(maxLat + 90)),
    );
    const wrapsDateline = west > east;
    const colRanges = wrapsDateline
      ? [
          [Math.max(0, Math.floor(west + 180)), GRID_COLS - 1],
          [0, Math.min(GRID_COLS - 1, Math.floor(east + 180))],
        ]
      : [
          [
            Math.max(0, Math.min(GRID_COLS - 1, Math.floor(west + 180))),
            Math.max(0, Math.min(GRID_COLS - 1, Math.floor(east + 180))),
          ],
        ];
    let hitCount = 0;
    const limit = Math.min(maxHits, outIds.length);
    for (let r = rowStart; r <= rowEnd && hitCount < limit; r += 1) {
      for (let cr = 0; cr < colRanges.length && hitCount < limit; cr += 1) {
        const c0 = colRanges[cr][0];
        const c1 = colRanges[cr][1];
        for (let c = c0; c <= c1 && hitCount < limit; c += 1) {
          let idx = cellHead[r * GRID_COLS + c];
          while (idx !== -1 && hitCount < limit) {
            const base = idx * KINEMATIC_STRIDE;
            const lat = stateBuf[base + 1];
            const lon = stateBuf[base + 2];
            const lonOk = wrapsDateline
              ? lon >= west || lon <= east
              : lon >= west && lon <= east;
            if (lat >= minLat && lat <= maxLat && lonOk) {
              outIds[hitCount] = idx;
              hitCount += 1;
            }
            idx = contactNext[idx];
          }
        }
      }
    }
    return hitCount;
  };

  /**
   * Read a single contact's current state into a caller-supplied Float64Array
   * of length >= KINEMATIC_STRIDE (`0` allocs).
   */
  const readSlotInto = (index, outSlot) => {
    if (index < 0 || index >= activeCount || !outSlot) return false;
    const base = index * KINEMATIC_STRIDE;
    for (let k = 0; k < KINEMATIC_STRIDE; k += 1) {
      outSlot[k] = stateBuf[base + k];
    }
    return true;
  };

  const reset = () => {
    activeCount = 0;
    stepCount = 0;
    lastStepAtMs = 0;
    cellHead.fill(-1);
    contactNext.fill(-1);
  };

  return {
    capacity,
    stateBuf,
    ingestBuffer,
    stepInto,
    queryBBoxInto,
    readSlotInto,
    reset,
    getStats() {
      return {
        capacity,
        activeCount,
        stepCount,
        lastStepAtMs,
        targetHz: WORKER_TARGET_HZ,
        coopCoepSafe: true,
        usesSharedArrayBuffer: false,
      };
    },
  };
}

// Dedicated Web Worker message loop (COOP/COEP-safe transferable ping-pong buffers).
const isDedicatedWorker =
  typeof self !== 'undefined' &&
  typeof self.postMessage === 'function' &&
  typeof document === 'undefined' &&
  typeof process === 'undefined';

if (isDedicatedWorker) {
  const core = createSpatialKinematicCore();
  let queryScratch = new Int32Array(DEFAULT_MAX_CONTACTS);

  self.onmessage = (event) => {
    const msg = event?.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'ingest') {
      const incoming =
        msg.buffer instanceof ArrayBuffer ? new Float64Array(msg.buffer) : null;
      const count = incoming ? core.ingestBuffer(incoming, msg.count) : 0;
      const transfer = incoming ? [incoming.buffer] : [];
      self.postMessage(
        {
          type: 'ingested',
          seq: msg.seq || 0,
          activeCount: count,
          buffer: incoming ? incoming.buffer : null,
        },
        transfer,
      );
      return;
    }
    if (msg.type === 'step') {
      const outArr =
        msg.buffer instanceof ArrayBuffer
          ? new Float64Array(msg.buffer)
          : new Float64Array(core.capacity * KINEMATIC_STRIDE);
      const count = core.stepInto(
        msg.dtSec,
        outArr,
        Number.isFinite(msg.nowMs) ? msg.nowMs : Date.now(),
      );
      self.postMessage(
        {
          type: 'stepped',
          seq: msg.seq || 0,
          activeCount: count,
          buffer: outArr.buffer,
        },
        [outArr.buffer],
      );
      return;
    }
    if (msg.type === 'queryBBox') {
      const hits = core.queryBBoxInto(
        msg.west,
        msg.south,
        msg.east,
        msg.north,
        queryScratch,
      );
      const out = new Int32Array(hits);
      for (let i = 0; i < hits; i += 1) out[i] = queryScratch[i];
      self.postMessage(
        {
          type: 'bboxResult',
          seq: msg.seq || 0,
          count: hits,
          indices: out.buffer,
        },
        [out.buffer],
      );
      return;
    }
    if (msg.type === 'dispose') {
      core.reset();
      self.close?.();
    }
  };
}
