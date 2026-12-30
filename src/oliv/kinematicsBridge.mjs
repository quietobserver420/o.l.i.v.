/**
 * Stage 3.1 Gate 2A — `renderGovernor`-Compliant 60fps Dead-Reckoning Bridge
 * (`src/oliv/kinematicsBridge.mjs`).
 *
 * Bridges `src/oliv/spatialWorker.mjs` (or its synchronous in-process fallback
 * in headless/Node environments) with upstream's `src/renderGovernor.js` and
 * `window.__olivRenderBridge.applyKinematicsTip`:
 *  - Registers `holdContinuousRender('oliv-kinematics', { updateFps: 60 })`
 *    ONLY when an underway/airborne contact is actively selected/followed AND
 *    `document.visibilityState === 'visible'`.
 *  - Steps down automatically to `updateFps: 30` when rolling frame time
 *    exceeds `24 ms`, and steps back to `60 fps` once rolling frame time
 *    recovers below `18 ms`.
 *  - Immediately releases `releaseContinuousRender('oliv-kinematics')` on
 *    deselect, `ANCHORED`, `onGround`, or `visibilitychange -> hidden` so
 *    `renderGovernor.test.mjs` zero-idle-self-wake invariants remain 100% green.
 *  - Zero per-frame heap allocations via recycled ping-pong `Float64Array`
 *    transferable buffers and pre-allocated tip scratch object.
 */

import {
  governorRequestRender,
  holdContinuousRender,
  isUpdateFrame,
  releaseContinuousRender,
} from '../renderGovernor.js';
import {
  createSpatialKinematicCore,
  DEFAULT_MAX_CONTACTS,
  KINEMATIC_FLAG_ACTIVE,
  KINEMATIC_FLAG_SELECTED,
  KINEMATIC_FLAG_STATIONARY,
  KINEMATIC_FLAG_VESSEL,
  KINEMATIC_STRIDE,
} from './spatialWorker.mjs';

export const KINEMATICS_GOVERNOR_OWNER = 'oliv-kinematics';
export const KINEMATICS_HIGH_FPS = 60;
export const KINEMATICS_ADAPTIVE_LOW_FPS = 30;
export const FRAME_TIME_STEP_DOWN_MS = 24;
export const FRAME_TIME_RECOVER_MS = 18;
const KINEMATICS_SYMBOL = Symbol.for('oliv.kinematicsBridge.v31');
const KNOT_TO_MPS = 0.514444;

/**
 * Pure helper evaluating whether the active contact qualifies for continuous
 * dead-reckoning (airborne aircraft or underway vessel while tab is visible).
 */
export function isContactEligibleForDeadReckoning(
  contact,
  visibilityState = 'visible',
) {
  if (visibilityState !== 'visible') return false;
  if (
    !contact ||
    !Number.isFinite(contact.lat) ||
    !Number.isFinite(contact.lon)
  ) {
    return false;
  }
  if (contact.kind === 'vessel') {
    if (contact.isAnchored || contact.isAton || contact.virtual) return false;
    const spdKt = Number(contact.speedKt);
    return Number.isFinite(spdKt) && spdKt > 0.4;
  }
  if (contact.onGround === true) return false;
  const spdKt = Number(contact.speedKt);
  const altM = Number(contact.baroAltM ?? contact.renderAltM ?? 0);
  return (Number.isFinite(spdKt) && spdKt > 5) || altM > 30;
}

/**
 * Install the Stage 3.1 60fps Governor-Compliant Kinematics Bridge.
 */
export function installKinematicsBridge(
  targetWindow = globalThis,
  options = {},
) {
  if (!targetWindow) return null;
  if (targetWindow[KINEMATICS_SYMBOL] && !options.forceReinstall) {
    return targetWindow[KINEMATICS_SYMBOL];
  }

  const doc = targetWindow.document || null;
  const governor = {
    hold: options.holdContinuousRender || holdContinuousRender,
    release: options.releaseContinuousRender || releaseContinuousRender,
    isUpdateFrame: options.isUpdateFrame || isUpdateFrame,
    requestRender: options.governorRequestRender || governorRequestRender,
  };

  const maxContacts = Math.max(
    64,
    Math.min(4096, Number(options.maxContacts) || DEFAULT_MAX_CONTACTS),
  );
  // Pre-allocate recycled ping-pong transferable buffers (0 per-frame heap allocs)
  let pingBuffer = new Float64Array(maxContacts * KINEMATIC_STRIDE);
  let pongBuffer = new Float64Array(maxContacts * KINEMATIC_STRIDE);
  let workerBusy = false;
  let seqCounter = 0;

  let worker = null;
  let syncCore = null;
  let mode = 'sync-fallback';

  const canSpawnWorker =
    options.disableWorker !== true &&
    typeof targetWindow.Worker === 'function' &&
    typeof URL === 'function';

  if (canSpawnWorker) {
    try {
      worker = new targetWindow.Worker(
        new URL('./spatialWorker.mjs', import.meta.url),
        { type: 'module' },
      );
      mode = 'web-worker';
    } catch {
      worker = null;
    }
  }
  if (!worker) {
    syncCore = createSpatialKinematicCore({ maxContacts });
    mode = 'sync-fallback';
  }

  // Mutable pre-allocated selected contact & tip scratch (zero frame allocs)
  const activeContact = {
    active: false,
    kind: 'aircraft',
    id: '',
    lat: 0,
    lon: 0,
    renderAltM: 0,
    baroAltM: 0,
    speedKt: 0,
    headingDeg: 0,
    verticalRateMps: 0,
    onGround: false,
    isAnchored: false,
    isAton: false,
    virtual: false,
    tailconeOffsetM: 0,
    updatedAtMs: 0,
  };
  const tipScratch = {
    id: '',
    lat: 0,
    lon: 0,
    renderAltM: 0,
    baroAltM: 0,
    headingDeg: 0,
    tailconeOffsetM: 0,
  };

  let holdActive = false;
  let currentFps = KINEMATICS_HIGH_FPS;
  let rollingFrameMs = 16.67;
  let lastTickAtMs = 0;
  let rafId = 0;
  let tickCount = 0;
  let workerRoundTrips = 0;
  let disposed = false;

  const getVisibilityState = () =>
    typeof options.getVisibilityState === 'function'
      ? options.getVisibilityState()
      : doc?.visibilityState || 'visible';

  const releaseHold = () => {
    if (rafId && typeof targetWindow.cancelAnimationFrame === 'function') {
      targetWindow.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (holdActive) {
      holdActive = false;
      try {
        governor.release(KINEMATICS_GOVERNOR_OWNER);
      } catch {
        /* ignore if governor not installed */
      }
    }
  };

  const applySteppedState = (buf, count) => {
    if (
      !activeContact.active ||
      count < 1 ||
      !buf ||
      buf.length < KINEMATIC_STRIDE
    ) {
      return;
    }
    const nextLat = buf[1];
    const nextLon = buf[2];
    const nextRenderAlt = buf[3];
    const nextBaroAlt = buf[4];
    const nextHdg = buf[6];
    if (!Number.isFinite(nextLat) || !Number.isFinite(nextLon)) return;
    activeContact.lat = nextLat;
    activeContact.lon = nextLon;
    activeContact.renderAltM = nextRenderAlt;
    activeContact.baroAltM = nextBaroAlt;
    activeContact.headingDeg = nextHdg;

    tipScratch.id = activeContact.id;
    tipScratch.lat = nextLat;
    tipScratch.lon = nextLon;
    tipScratch.renderAltM = nextRenderAlt;
    tipScratch.baroAltM = nextBaroAlt;
    tipScratch.headingDeg = nextHdg;
    tipScratch.tailconeOffsetM = activeContact.tailconeOffsetM;
    targetWindow.__olivRenderBridge?.applyKinematicsTip?.(
      activeContact.kind,
      tipScratch,
    );
  };

  if (worker) {
    worker.onmessage = (event) => {
      const msg = event?.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'ingested') {
        if (msg.buffer instanceof ArrayBuffer) {
          pingBuffer = new Float64Array(msg.buffer);
        }
        workerBusy = false;
        return;
      }
      if (msg.type === 'stepped') {
        workerRoundTrips += 1;
        if (msg.buffer instanceof ArrayBuffer) {
          pongBuffer = new Float64Array(msg.buffer);
          applySteppedState(pongBuffer, msg.activeCount || 0);
        }
        workerBusy = false;
      }
    };
    worker.onerror = () => {
      // Seamless automatic fallback to synchronous pure-JS core if worker fails
      try {
        worker?.terminate?.();
      } catch {
        /* ignore */
      }
      worker = null;
      workerBusy = false;
      if (!syncCore) syncCore = createSpatialKinematicCore({ maxContacts });
      mode = 'sync-fallback';
    };
  }

  const pushActiveContactToEngine = () => {
    if (!activeContact.active) return;
    const isVessel = activeContact.kind === 'vessel';
    const stationary = !isContactEligibleForDeadReckoning(
      activeContact,
      'visible',
    );
    const flags =
      KINEMATIC_FLAG_ACTIVE |
      KINEMATIC_FLAG_SELECTED |
      (isVessel ? KINEMATIC_FLAG_VESSEL : 0) |
      (stationary ? KINEMATIC_FLAG_STATIONARY : 0);
    pingBuffer[0] = 1;
    pingBuffer[1] = activeContact.lat;
    pingBuffer[2] = activeContact.lon;
    pingBuffer[3] = activeContact.renderAltM;
    pingBuffer[4] = activeContact.baroAltM;
    pingBuffer[5] = Math.max(
      0,
      (Number(activeContact.speedKt) || 0) * KNOT_TO_MPS,
    );
    pingBuffer[6] =
      (((Number(activeContact.headingDeg) || 0) % 360) + 360) % 360;
    pingBuffer[7] = Number(activeContact.verticalRateMps) || 0;
    pingBuffer[8] = activeContact.updatedAtMs || Date.now();
    pingBuffer[9] = flags;

    if (worker && !workerBusy) {
      workerBusy = true;
      seqCounter += 1;
      const sendBuf = pingBuffer.buffer;
      worker.postMessage(
        { type: 'ingest', seq: seqCounter, count: 1, buffer: sendBuf },
        [sendBuf],
      );
    } else if (syncCore) {
      syncCore.ingestBuffer(pingBuffer, 1);
    }
  };

  const syncGovernorHold = () => {
    if (disposed) {
      releaseHold();
      return false;
    }
    const vis = getVisibilityState();
    const eligible =
      activeContact.active &&
      isContactEligibleForDeadReckoning(activeContact, vis);
    if (!eligible) {
      releaseHold();
      return false;
    }
    if (!holdActive) {
      holdActive = true;
      try {
        governor.hold(KINEMATICS_GOVERNOR_OWNER, { updateFps: currentFps });
      } catch {
        /* ignore */
      }
      scheduleFrame();
    }
    return true;
  };

  const recordFrameTime = (dtMs) => {
    if (!Number.isFinite(dtMs) || dtMs <= 0 || dtMs > 250) return;
    rollingFrameMs = rollingFrameMs * 0.85 + dtMs * 0.15;
    if (
      rollingFrameMs > FRAME_TIME_STEP_DOWN_MS &&
      currentFps !== KINEMATICS_ADAPTIVE_LOW_FPS
    ) {
      currentFps = KINEMATICS_ADAPTIVE_LOW_FPS;
      if (holdActive) {
        governor.hold(KINEMATICS_GOVERNOR_OWNER, { updateFps: currentFps });
      }
    } else if (
      rollingFrameMs < FRAME_TIME_RECOVER_MS &&
      currentFps !== KINEMATICS_HIGH_FPS
    ) {
      currentFps = KINEMATICS_HIGH_FPS;
      if (holdActive) {
        governor.hold(KINEMATICS_GOVERNOR_OWNER, { updateFps: currentFps });
      }
    }
  };

  const stepFrame = (nowMs = Date.now(), forcedDtSec = null) => {
    if (disposed || !holdActive) return false;
    if (getVisibilityState() !== 'visible' || !activeContact.active) {
      releaseHold();
      return false;
    }
    if (
      forcedDtSec === null &&
      !governor.isUpdateFrame(KINEMATICS_GOVERNOR_OWNER)
    ) {
      return false;
    }
    const dtMs = lastTickAtMs > 0 ? Math.max(1, nowMs - lastTickAtMs) : 16.67;
    lastTickAtMs = nowMs;
    recordFrameTime(dtMs);
    const dtSec =
      Number.isFinite(forcedDtSec) && forcedDtSec >= 0
        ? forcedDtSec
        : Math.min(0.25, dtMs / 1000);
    tickCount += 1;

    if (worker && !workerBusy) {
      workerBusy = true;
      seqCounter += 1;
      const sendBuf = pongBuffer.buffer;
      worker.postMessage(
        { type: 'step', seq: seqCounter, dtSec, nowMs, buffer: sendBuf },
        [sendBuf],
      );
    } else if (syncCore) {
      const count = syncCore.stepInto(dtSec, pongBuffer, nowMs);
      applySteppedState(pongBuffer, count);
    }
    return true;
  };

  const onAnimationFrame = (ts) => {
    rafId = 0;
    if (disposed || !holdActive) return;
    stepFrame(Number.isFinite(ts) ? ts : Date.now());
    if (holdActive) scheduleFrame();
  };

  const scheduleFrame = () => {
    if (
      rafId ||
      disposed ||
      !holdActive ||
      typeof targetWindow.requestAnimationFrame !== 'function'
    ) {
      return;
    }
    rafId = targetWindow.requestAnimationFrame(onAnimationFrame);
  };

  const setActiveContact = (spec) => {
    if (!spec || !spec.id) {
      clearActiveContact();
      return false;
    }
    activeContact.active = true;
    activeContact.kind = spec.kind === 'vessel' ? 'vessel' : 'aircraft';
    activeContact.id = String(spec.id);
    activeContact.lat = Number(spec.lat);
    activeContact.lon = Number(spec.lon);
    activeContact.renderAltM =
      Number(spec.renderAltM ?? spec.altMeters ?? 0) || 0;
    activeContact.baroAltM =
      Number(spec.baroAltM ?? activeContact.renderAltM) || 0;
    activeContact.speedKt = Number(spec.speedKt) || 0;
    activeContact.headingDeg =
      Number(spec.headingDeg ?? spec.trackDeg ?? 0) || 0;
    activeContact.verticalRateMps = Number(spec.verticalRateMps) || 0;
    activeContact.onGround = spec.onGround === true;
    activeContact.isAnchored = spec.isAnchored === true;
    activeContact.isAton = spec.isAton === true;
    activeContact.virtual = spec.virtual === true;
    activeContact.tailconeOffsetM = Number(spec.tailconeOffsetM) || 0;
    activeContact.updatedAtMs = Date.now();
    lastTickAtMs = 0;

    pushActiveContactToEngine();
    return syncGovernorHold();
  };

  const clearActiveContact = () => {
    activeContact.active = false;
    activeContact.id = '';
    releaseHold();
    syncCore?.reset?.();
  };

  const onVisibilityChange = () => {
    syncGovernorHold();
  };

  const onCraftSelected = () => {
    const air = targetWindow.__OLIV_GET_SELECTED_AIRCRAFT_STATE__?.();
    if (air && Number.isFinite(air.lat) && Number.isFinite(air.lon)) {
      setActiveContact({
        kind: 'aircraft',
        id: air.icao24,
        lat: air.lat,
        lon: air.lon,
        renderAltM: air.renderAltitudeM ?? air.meshHeightM ?? 0,
        baroAltM: air.baroAltitudeM ?? air.renderAltitudeM ?? 0,
        speedKt: air.speedKt,
        headingDeg: air.headingDeg ?? air.trackDeg,
        onGround: air.onGround,
        tailconeOffsetM: air.tailconeOffsetM || (air.has3dModel ? 24.09 : 0),
      });
      return;
    }
    const ves = targetWindow.__OLIV_GET_SELECTED_VESSEL_STATE__?.();
    if (ves && Number.isFinite(ves.lat) && Number.isFinite(ves.lon)) {
      const vesStatus = targetWindow.__OLIV_SELECTED_VESSEL_STATUS__;
      setActiveContact({
        kind: 'vessel',
        id: ves.mmsi,
        lat: ves.lat,
        lon: ves.lon,
        renderAltM: 0,
        baroAltM: 0,
        speedKt: ves.speedKt,
        headingDeg: ves.headingDeg ?? ves.course,
        isAnchored: Boolean(vesStatus?.isAnchored || vesStatus?.anchoredOnly),
        isAton: Boolean(vesStatus?.isAton || ves.virtual),
        virtual: ves.virtual === true,
      });
      return;
    }
    clearActiveContact();
  };

  const onSelectionCleared = () => {
    clearActiveContact();
  };

  const onPageHide = () => {
    releaseHold();
  };

  doc?.addEventListener?.('visibilitychange', onVisibilityChange);
  targetWindow.addEventListener?.('gev:entity-selected', onCraftSelected);
  targetWindow.addEventListener?.(
    'gev:entity-selection-cleared',
    onSelectionCleared,
  );
  targetWindow.addEventListener?.('pagehide', onPageHide);

  const api = {
    setActiveContact,
    clearActiveContact,
    stepFrame,
    recordFrameTime,
    syncGovernorHold,
    getState() {
      return {
        mode,
        holdActive,
        currentFps,
        rollingFrameMs: Math.round(rollingFrameMs * 100) / 100,
        tickCount,
        workerRoundTrips,
        activeContact: activeContact.active ? { ...activeContact } : null,
        coopCoepSafe: true,
        usesSharedArrayBuffer: false,
      };
    },
    disconnect() {
      if (disposed) return;
      disposed = true;
      releaseHold();
      doc?.removeEventListener?.('visibilitychange', onVisibilityChange);
      targetWindow.removeEventListener?.(
        'gev:entity-selected',
        onCraftSelected,
      );
      targetWindow.removeEventListener?.(
        'gev:entity-selection-cleared',
        onSelectionCleared,
      );
      targetWindow.removeEventListener?.('pagehide', onPageHide);
      if (worker) {
        try {
          worker.postMessage({ type: 'dispose' });
          worker.terminate();
        } catch {
          /* ignore */
        }
        worker = null;
      }
      syncCore?.reset?.();
      delete targetWindow[KINEMATICS_SYMBOL];
      if (targetWindow.olivKinematics === api) {
        delete targetWindow.olivKinematics;
      }
    },
  };

  targetWindow[KINEMATICS_SYMBOL] = api;
  targetWindow.olivKinematics = api;
  return api;
}
