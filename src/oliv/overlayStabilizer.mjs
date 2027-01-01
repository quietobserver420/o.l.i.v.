/**
 * Isolated O.L.I.V. Zero-Allocation Selected Info-Card Hysteresis &
 * Screen-Space Background Pill Budget (`src/oliv/overlayStabilizer.mjs`).
 *
 * Strictly zero per-frame heap allocations (module-level pre-allocated scalar
 * state + typed-array scratch buffers) so `worldOverlayAllocation` and
 * `focusAllocations` remain 100% compliant.
 *
 * Guarantees:
 *  1. Selected aircraft/vessel floating info cards lock vertically to `below`
 *     by default and are completely exempt from per-frame collision flipping
 *     against unselected background pills.
 *  2. Vertical anchor flips `below -> above` ONLY when screen Y enters the
 *     bottom HUD safe zone (`y > viewportHeight - 185px`) and returns
 *     `above -> below` ONLY when `y < viewportHeight - 245px` (`>= 60px`
 *     hysteresis deadband + `>= 600ms` flip cooldown + integer `Math.round`
 *     pixel coordinates).
 *  3. Selected info cards carry top occlusion priority: any unselected
 *     background label pill overlapping the selected card rect (`+ 12px`
 *     margin) is suppressed cleanly rather than moving the selected card.
 *  4. Screen-space background pill budget caps unselected text pills at
 *     `<= 20` on mobile (`< 768px`) and `<= 40` on desktop, prioritizing
 *     nearest and moving contacts, while suppressing unnamed `MMSI <digits>`
 *     and stationary `ATON` beacon text pills at far slant distances (`> 90 km`)
 *     or high camera altitudes (`> 80 km`) while keeping icons tappable.
 */

const STABILIZER_SYMBOL = Symbol.for('oliv.overlayStabilizer.installed');

export const SELECTED_BOTTOM_TRIGGER_PX = 185;
export const SELECTED_BOTTOM_RELEASE_PX = 245;
export const SELECTED_HYSTERESIS_BAND_PX =
  SELECTED_BOTTOM_RELEASE_PX - SELECTED_BOTTOM_TRIGGER_PX; // 60px
export const SELECTED_FLIP_COOLDOWN_MS = 600;
export const SELECTED_OCCLUSION_MARGIN_PX = 12;
export const ORIGIN_PILL_OCCLUSION_MARGIN_PX = 14;
export const SELECTED_RETICLE_MIN_CLEARANCE_PX = 28;

export const MOBILE_VIEWPORT_BREAKPOINT_PX = 768;
export const MOBILE_UNSELECTED_PILL_BUDGET = 20;
export const DESKTOP_UNSELECTED_PILL_BUDGET = 40;

export const FAR_SLANT_SUPPRESS_METERS = 90_000;
export const ATON_SLANT_SUPPRESS_METERS = 25_000;
export const HIGH_ALTITUDE_SUPPRESS_METERS = 80_000;
const AMSA_ATON_NAME_RE =
  /\b(BEACON|BUOY|ATON|SG\d+|LIGHTHOUSE|CHANNEL\s*MARKER|PILE)\b/i;

const MAX_CALLOUT_SCRATCH = 512;

// Pre-allocated scalar hysteresis state (zero per-frame heap allocations).
const _cardState = {
  key: '',
  side: 'below',
  lastFlipMs: -1_000_000,
  flipCount: 0,
};

// Pre-allocated selected card occlusion rect (`+ 12px` margin baked in).
const _selectedRect = {
  active: false,
  key: '',
  left: 0,
  top: 0,
  right: 0,
  bottom: 0,
  frameStamp: -1,
};

// Pre-allocated `<ORIGIN> DEP` pill occlusion rect (`+ 10px` margin baked in).
const _originPillRect = {
  active: false,
  label: '',
  left: 0,
  top: 0,
  right: 0,
  bottom: 0,
  frameStamp: -1,
};

// Pre-allocated extra custom trail pill occlusion slots (slot 1 = `<CALLSIGN> TAKEOFF`
// / `<SHIP> DEP`, slots 2..3 = auxiliary custom trail pills). Zero per-frame allocs.
export const MAX_CUSTOM_TRAIL_PILL_RECTS = 4;
const _customTrailPillRects = [
  _originPillRect,
  {
    active: false,
    label: '',
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
    frameStamp: -1,
  },
  {
    active: false,
    label: '',
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
    frameStamp: -1,
  },
  {
    active: false,
    label: '',
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
    frameStamp: -1,
  },
];

// Pre-allocated scratch buffers for zero-allocation callout pill budgeting.
const _scratchIndices = new Int32Array(MAX_CALLOUT_SCRATCH);
const _scratchScores = new Float64Array(MAX_CALLOUT_SCRATCH);
const _scratchKeepFlags = new Uint8Array(MAX_CALLOUT_SCRATCH);

/**
 * Reset hysteresis, selected card rect & all custom trail/origin pill rect state
 * (used on selection clear or tests).
 */
export function resetOverlayStabilizerState() {
  _cardState.key = '';
  _cardState.side = 'below';
  _cardState.lastFlipMs = -1_000_000;
  _cardState.flipCount = 0;
  _selectedRect.active = false;
  _selectedRect.key = '';
  _selectedRect.left = 0;
  _selectedRect.top = 0;
  _selectedRect.right = 0;
  _selectedRect.bottom = 0;
  _selectedRect.frameStamp = -1;
  for (let i = 0; i < MAX_CUSTOM_TRAIL_PILL_RECTS; i += 1) {
    const slot = _customTrailPillRects[i];
    slot.active = false;
    slot.label = '';
    slot.left = 0;
    slot.top = 0;
    slot.right = 0;
    slot.bottom = 0;
    slot.frameStamp = -1;
  }
}

/**
 * Compute stabilized vertical placement (`'below'` or `'above'`) for a
 * selected/tracked entity info card with a `60px` bottom-HUD hysteresis band
 * (`viewportHeight - 245px` .. `viewportHeight - 185px`) and a `600ms` flip
 * cooldown. Performs ZERO heap allocations.
 *
 * @param {string} key Stable entity/card key.
 * @param {number} anchorY Entity screen Y coordinate in CSS pixels.
 * @param {number} viewportHeight Viewport height in CSS pixels.
 * @param {number} [nowMs] Monotonic timestamp in milliseconds.
 * @returns {'below'|'above'}
 */
export function stabilizeSelectedPlacement(
  key,
  anchorY,
  viewportHeight,
  nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now(),
) {
  const vh =
    Number.isFinite(viewportHeight) && viewportHeight > 0
      ? viewportHeight
      : 844;
  const ay = Number.isFinite(anchorY) ? anchorY : vh * 0.5;
  const ts = Number.isFinite(nowMs) ? nowMs : 0;
  const triggerY = vh - SELECTED_BOTTOM_TRIGGER_PX;
  const releaseY = vh - SELECTED_BOTTOM_RELEASE_PX;

  if (_cardState.key !== key) {
    _cardState.key = key || '';
    _cardState.side = ay > triggerY ? 'above' : 'below';
    _cardState.lastFlipMs = ts;
    _cardState.flipCount = 0;
    return _cardState.side;
  }

  if (ts - _cardState.lastFlipMs < SELECTED_FLIP_COOLDOWN_MS) {
    return _cardState.side;
  }

  if (_cardState.side === 'below' && ay > triggerY) {
    _cardState.side = 'above';
    _cardState.lastFlipMs = ts;
    _cardState.flipCount += 1;
  } else if (_cardState.side === 'above' && ay < releaseY) {
    _cardState.side = 'below';
    _cardState.lastFlipMs = ts;
    _cardState.flipCount += 1;
  }
  return _cardState.side;
}

/**
 * Snap a mutable `worldOverlay` placement geometry to integer CSS pixel
 * coordinates in place to eliminate sub-pixel shimmering on moving cards.
 * Performs ZERO heap allocations.
 */
export function snapPlacementToIntegerPixels(placement) {
  if (!placement) return placement;
  if (placement.rect) {
    placement.rect.x = Math.round(placement.rect.x);
    placement.rect.y = Math.round(placement.rect.y);
    placement.rect.w = Math.round(placement.rect.w);
    placement.rect.h = Math.round(placement.rect.h);
  }
  if (Number.isFinite(placement.centerX)) {
    placement.centerX = Math.round(placement.centerX);
  }
  if (Number.isFinite(placement.centerY)) {
    placement.centerY = Math.round(placement.centerY);
  }
  if (Number.isFinite(placement.cardX)) {
    placement.cardX = Math.round(placement.cardX);
  }
  if (Number.isFinite(placement.cardY)) {
    placement.cardY = Math.round(placement.cardY);
  }
  if (Number.isFinite(placement.leadFromX)) {
    placement.leadFromX = Math.round(placement.leadFromX);
  }
  if (Number.isFinite(placement.leadFromY)) {
    placement.leadFromY = Math.round(placement.leadFromY);
  }
  if (Number.isFinite(placement.leadToX)) {
    placement.leadToX = Math.round(placement.leadToX);
  }
  if (Number.isFinite(placement.leadToY)) {
    placement.leadToY = Math.round(placement.leadToY);
  }
  return placement;
}

/**
 * Stage 3.0.7 — Zero-allocation Selected Reticle Clearance (`VOZ9393` fix):
 * Enforces `>= 28 px` screen gap between the selected contact's `[ ]` reticle
 * center and its telemetry info card before `placementVariants` computes
 * candidate rects. Performs ZERO heap allocations.
 */
export function applySelectedReticleGap(
  input,
  minClearancePx = SELECTED_RETICLE_MIN_CLEARANCE_PX,
) {
  if (!input) return input;
  const minGap =
    Number.isFinite(minClearancePx) && minClearancePx > 0
      ? minClearancePx
      : SELECTED_RETICLE_MIN_CLEARANCE_PX;
  if (!Number.isFinite(input.gap) || input.gap < minGap) {
    input.gap = minGap;
  }
  if (!Number.isFinite(input.gapX) || input.gapX < minGap) {
    input.gapX = minGap;
  }
  if (!Number.isFinite(input.gapY) || input.gapY < minGap) {
    input.gapY = minGap;
  }
  return input;
}

/**
 * Stage 3.0.7 — Zero-allocation post-variant vertical reticle clearance clamp:
 * Guarantees `>= 28 px` vertical clearance between the selected reticle center
 * `(anchorX, anchorY)` and the nearest horizontal edge of the locked info card.
 */
export function enforceSelectedReticleClearance(
  placement,
  anchorX = NaN,
  anchorY = NaN,
  minClearancePx = SELECTED_RETICLE_MIN_CLEARANCE_PX,
) {
  if (!placement || !placement.rect || !Number.isFinite(anchorY)) {
    return placement;
  }
  const minGap =
    Number.isFinite(minClearancePx) && minClearancePx > 0
      ? minClearancePx
      : SELECTED_RETICLE_MIN_CLEARANCE_PX;
  const r = placement.rect;
  let dy = 0;
  if (placement.corner === 'above') {
    const maxBottom = Math.round(anchorY - minGap);
    const curBottom = r.y + r.h;
    if (curBottom > maxBottom) {
      dy = maxBottom - curBottom;
    }
  } else {
    const minTop = Math.round(anchorY + minGap);
    if (r.y < minTop) {
      dy = minTop - r.y;
    }
  }
  if (dy !== 0) {
    r.y += dy;
    if (Number.isFinite(placement.cardY)) placement.cardY += dy;
    if (Number.isFinite(placement.centerY)) placement.centerY += dy;
    if (Number.isFinite(placement.leadToY)) placement.leadToY += dy;
  }
  return placement;
}

/**
 * Lock a protected entry's `placements` array to ONLY the stabilized vertical
 * anchor side (`'below'` or `'above'`), enforcing `>= 28 px` reticle clearance
 * and snapping to integer CSS pixels, so unselected background labels can never
 * force per-frame corner swaps. Performs ZERO heap allocations.
 */
export function lockSelectedPlacementsInPlace(
  placements,
  lockedSide,
  anchorX = NaN,
  anchorY = NaN,
) {
  if (!Array.isArray(placements) || placements.length === 0) return null;
  let chosen = placements[0];
  for (let i = 0; i < placements.length; i += 1) {
    const p = placements[i];
    if (p && p.corner === lockedSide) {
      chosen = p;
      break;
    }
  }
  if (Number.isFinite(anchorY)) {
    enforceSelectedReticleClearance(chosen, anchorX, anchorY);
  }
  snapPlacementToIntegerPixels(chosen);
  placements[0] = chosen;
  placements.length = 1;
  return chosen;
}

/**
 * Record the currently active selected/tracked card's screen-space bounding
 * box (`+ 12px` occlusion margin) so background labels yield to it cleanly.
 */
export function setSelectedCardRect(
  x,
  y,
  w,
  h,
  key = '',
  margin = SELECTED_OCCLUSION_MARGIN_PX,
  frameStamp = 0,
) {
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(w) ||
    !Number.isFinite(h) ||
    w <= 0 ||
    h <= 0
  ) {
    return;
  }
  const rx = Math.round(x);
  const ry = Math.round(y);
  const rw = Math.round(w);
  const rh = Math.round(h);
  _selectedRect.active = true;
  _selectedRect.key = key || '';
  _selectedRect.left = rx - margin;
  _selectedRect.top = ry - margin;
  _selectedRect.right = rx + rw + margin;
  _selectedRect.bottom = ry + rh + margin;
  _selectedRect.frameStamp = frameStamp;
}

export function clearSelectedCardRect() {
  _selectedRect.active = false;
  _selectedRect.key = '';
}

export function getSelectedCardRectSnapshot() {
  return {
    active: _selectedRect.active,
    key: _selectedRect.key,
    left: _selectedRect.left,
    top: _selectedRect.top,
    right: _selectedRect.right,
    bottom: _selectedRect.bottom,
    lockedSide: _cardState.side,
    flipCount: _cardState.flipCount,
  };
}

/**
 * Zero-allocation AABB overlap test against the active selected card rect
 * (which already includes the `+ 12px` occlusion margin).
 */
export function overlapsSelectedCardRect(x, y, w, h, rect = _selectedRect) {
  if (!rect || !rect.active) return false;
  if (w <= 0 || h <= 0) return false;
  return (
    x < rect.right && x + w > rect.left && y < rect.bottom && y + h > rect.top
  );
}

/**
 * Record any custom trail pill's screen bounding box (`+ 10px` margin) into a
 * pre-allocated slot (`0` = `<ORIGIN> DEP`, `1` = `<CALLSIGN> TAKEOFF` /
 * `<SHIP> DEP`, `2..3` = auxiliary trail pills) so unselected background pills
 * (`WHB FL004`, `FD522`) never overlap custom trail badges. Zero per-frame allocs.
 */
export function setCustomTrailPillRect(
  slotIdx,
  x,
  y,
  w,
  h,
  label = '',
  margin = ORIGIN_PILL_OCCLUSION_MARGIN_PX,
  frameStamp = 0,
) {
  const idx =
    Number.isInteger(slotIdx) &&
    slotIdx >= 0 &&
    slotIdx < MAX_CUSTOM_TRAIL_PILL_RECTS
      ? slotIdx
      : 0;
  const slot = _customTrailPillRects[idx];
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(w) ||
    !Number.isFinite(h) ||
    w <= 0 ||
    h <= 0
  ) {
    slot.active = false;
    slot.label = '';
    return;
  }
  const rx = Math.round(x);
  const ry = Math.round(y);
  const rw = Math.round(w);
  const rh = Math.round(h);
  const pad = Number.isFinite(margin)
    ? margin
    : ORIGIN_PILL_OCCLUSION_MARGIN_PX;
  slot.active = true;
  slot.label = label || '';
  slot.left = rx - pad;
  slot.top = ry - pad;
  slot.right = rx + rw + pad;
  slot.bottom = ry + rh + pad;
  slot.frameStamp = frameStamp;
}

export function clearCustomTrailPillRect(slotIdx = -1) {
  if (
    Number.isInteger(slotIdx) &&
    slotIdx >= 0 &&
    slotIdx < MAX_CUSTOM_TRAIL_PILL_RECTS
  ) {
    _customTrailPillRects[slotIdx].active = false;
    _customTrailPillRects[slotIdx].label = '';
    return;
  }
  for (let i = 0; i < MAX_CUSTOM_TRAIL_PILL_RECTS; i += 1) {
    _customTrailPillRects[i].active = false;
    _customTrailPillRects[i].label = '';
  }
}

export function getCustomTrailPillRectsSnapshot() {
  const out = [];
  for (let i = 0; i < MAX_CUSTOM_TRAIL_PILL_RECTS; i += 1) {
    const s = _customTrailPillRects[i];
    if (s.active) {
      out.push({
        slot: i,
        active: true,
        label: s.label,
        left: s.left,
        top: s.top,
        right: s.right,
        bottom: s.bottom,
      });
    }
  }
  return out;
}

/**
 * Record the currently active `<ORIGIN> DEP` label pill's screen bounding box
 * (`+ 10px` margin) so unselected background pills (`FD522`) hide cleanly
 * rather than overlapping `ADL DEP` or `MEL DEP`. Zero per-frame allocations.
 */
export function setOriginPillRect(
  x,
  y,
  w,
  h,
  label = '',
  margin = ORIGIN_PILL_OCCLUSION_MARGIN_PX,
  frameStamp = 0,
) {
  setCustomTrailPillRect(0, x, y, w, h, label, margin, frameStamp);
}

export function clearOriginPillRect() {
  clearCustomTrailPillRect(0);
}

export function getOriginPillRectSnapshot() {
  return {
    active: _originPillRect.active,
    label: _originPillRect.label,
    left: _originPillRect.left,
    top: _originPillRect.top,
    right: _originPillRect.right,
    bottom: _originPillRect.bottom,
  };
}

/**
 * Zero-allocation AABB overlap test against ALL active custom trail pill
 * bounding boxes (`<ORIGIN> DEP`, `<CALLSIGN> TAKEOFF`, `<SHIP> DEP`, etc.,
 * each with `+ 10px` occlusion margin baked in).
 */
export function overlapsCustomTrailPillRect(x, y, w, h) {
  if (w <= 0 || h <= 0) return false;
  for (let i = 0; i < MAX_CUSTOM_TRAIL_PILL_RECTS; i += 1) {
    const rect = _customTrailPillRects[i];
    if (!rect.active) continue;
    if (
      x < rect.right &&
      x + w > rect.left &&
      y < rect.bottom &&
      y + h > rect.top
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Zero-allocation AABB overlap test against the active `<ORIGIN> DEP` and
 * `<CALLSIGN> TAKEOFF` custom trail label screen bounding boxes (which already
 * include the `+ 10px` occlusion margin).
 */
export function overlapsOriginPillRect(x, y, w, h, rect = null) {
  if (w <= 0 || h <= 0) return false;
  if (rect) {
    if (!rect.active) return false;
    return (
      x < rect.right && x + w > rect.left && y < rect.bottom && y + h > rect.top
    );
  }
  return overlapsCustomTrailPillRect(x, y, w, h);
}

/**
 * Stage 3.0.7 / Phase 3B.4 (1B) — Top-Layer `TAKEOFF`/`DEP` Priority & Cluster
 * Occlusion (`UJI`, `JTE802` & `BKK 14` fix): Zero-allocation screen-space
 * occlusion predicate for airport / transit cluster number badges (`6`, `4`,
 * `2`, `BKK 14` in `detection.js` Pass 1) around active `<CALLSIGN> TAKEOFF`,
 * `<ORIGIN> DEP`, selected contact info cards, top-left Search/Ask bar
 * (`x < 358 && y < 138`), and bottom-center `LIVE` clock pill
 * (`[vw/2 - 124, vw/2 + 124] × [vh - 112, vh]`).
 */
export function shouldOccludeClusterBadge(
  x,
  y,
  w,
  h,
  viewportWidth = NaN,
  viewportHeight = NaN,
) {
  if (w <= 0 || h <= 0) return false;
  return (
    overlapsCustomTrailPillRect(x, y, w, h) ||
    overlapsSelectedCardRect(x, y, w, h) ||
    isInHudPillExclusionZone(x, y, w, h, viewportWidth, viewportHeight)
  );
}

/**
 * Fast allocation-free check for whether a string is a raw 5–10 digit MMSI
 * or `MMSI <digits>` label without a real vessel name.
 */
export function isRawUnnamedMmsiText(raw) {
  if (typeof raw !== 'string') return false;
  const len = raw.length;
  if (len === 0) return false;
  let start = 0;
  let end = len;
  while (start < end && raw.charCodeAt(start) <= 32) start += 1;
  while (end > start && raw.charCodeAt(end - 1) <= 32) end -= 1;
  const trimmedLen = end - start;
  if (trimmedLen === 0) return false;

  // Check optional `MMSI ` or `MMSI:` prefix (case-insensitive, zero alloc)
  if (trimmedLen >= 5) {
    const c0 = raw.charCodeAt(start) | 32;
    const c1 = raw.charCodeAt(start + 1) | 32;
    const c2 = raw.charCodeAt(start + 2) | 32;
    const c3 = raw.charCodeAt(start + 3) | 32;
    const c4 = raw.charCodeAt(start + 4);
    if (
      c0 === 109 && // m
      c1 === 109 && // m
      c2 === 115 && // s
      c3 === 105 && // i
      (c4 === 32 || c4 === 58 || c4 === 45 || c4 === 46)
    ) {
      start += 5;
      while (
        start < end &&
        (raw.charCodeAt(start) <= 32 || raw.charCodeAt(start) === 58)
      ) {
        start += 1;
      }
      if (end - start < 5) return false;
    }
  }

  const digitLen = end - start;
  if (digitLen < 5 || digitLen > 10) return false;
  for (let i = start; i < end; i += 1) {
    const ch = raw.charCodeAt(i);
    if (ch < 48 || ch > 57) return false;
  }
  return true;
}

/**
 * Fast allocation-free check for ITU-R M.585 ATON MMSI prefix (`99...`).
 */
function hasAtonMmsiPrefix(mmsi) {
  if (typeof mmsi === 'number') {
    return mmsi >= 990_000_000 && mmsi <= 999_999_999;
  }
  if (typeof mmsi !== 'string') return false;
  let i = 0;
  const len = mmsi.length;
  while (i < len && mmsi.charCodeAt(i) <= 32) i += 1;
  return (
    len - i >= 9 &&
    mmsi.charCodeAt(i) === 57 && // '9'
    mmsi.charCodeAt(i + 1) === 57 // '9'
  );
}

/**
 * Fast allocation-free check for AMSA-style Aid to Navigation (`ATON`),
 * virtual beacon, buoy, lighthouse, or channel marker (`SG3`, `SG4`,
 * `TOZ BEACON T1`, MMSI `99...`, AIS msg-21 ATON).
 */
export function isAmsaAtonContact(
  text,
  shipType = '',
  isVirtual = false,
  mmsi = '',
  speedKt = NaN,
  aisMsgType = 0,
) {
  if (text && typeof text === 'object') {
    const o = text;
    text = o.name ?? o.text ?? '';
    shipType = o.shipType ?? o.type ?? '';
    isVirtual = o.isVirtual === true || o.virtual === true;
    mmsi = o.mmsi ?? '';
    speedKt =
      o.speedKt !== undefined && o.speedKt !== null ? Number(o.speedKt) : NaN;
    aisMsgType = o.aisMsgType ?? o.msgType ?? 0;
  }
  if (isVirtual === true) return true;
  if (aisMsgType === 21 || aisMsgType === '21') return true;
  if (hasAtonMmsiPrefix(mmsi)) return true;
  if (typeof shipType === 'string' && shipType.length > 0) {
    if (
      shipType === '21' ||
      shipType.indexOf('ATON') !== -1 ||
      shipType.indexOf('AtoN') !== -1 ||
      shipType.indexOf('aton') !== -1 ||
      shipType.indexOf('AID') !== -1 ||
      shipType.indexOf('Aid') !== -1 ||
      shipType.indexOf('BEACON') !== -1 ||
      shipType.indexOf('Beacon') !== -1 ||
      shipType.indexOf('BUOY') !== -1 ||
      shipType.indexOf('Buoy') !== -1 ||
      shipType.indexOf('VIRTUAL') !== -1 ||
      shipType.indexOf('Virtual') !== -1 ||
      shipType.indexOf('LIGHTHOUSE') !== -1 ||
      shipType.indexOf('MARK') !== -1
    ) {
      return true;
    }
  }
  const stationaryOrUnknown =
    speedKt === null ||
    speedKt === undefined ||
    !Number.isFinite(speedKt) ||
    speedKt <= 0.5;
  if (typeof text === 'string' && text.length > 0) {
    if (
      text.indexOf('ATON') !== -1 ||
      text.indexOf('AtoN') !== -1 ||
      text.indexOf('VIRTUAL') !== -1 ||
      text.indexOf('RACON') !== -1 ||
      text.indexOf('CARDINAL') !== -1 ||
      text.indexOf('SAFE WATER') !== -1
    ) {
      return true;
    }
    if (stationaryOrUnknown && AMSA_ATON_NAME_RE.test(text)) {
      return true;
    }
  }
  return false;
}

/**
 * Fast allocation-free check for stationary marine Aid to Navigation (`ATON`),
 * virtual beacon, buoy, or lighthouse labels.
 */
export function isStationaryBeaconText(
  text,
  shipType = '',
  isVirtual = false,
  mmsi = '',
  speedKt = NaN,
) {
  return isAmsaAtonContact(text, shipType, isVirtual, mmsi, speedKt, 0);
}

/**
 * Determine if an unselected vessel/beacon text pill should be suppressed:
 *  - Fixed `ATON` beacons (`99...` MMSI, AIS msg-21, `SG3`/`SG4`/`BEACON`/etc.)
 *    are suppressed above `25 km` slant range or `> 80 km` camera altitude.
 *  - Raw unnamed `MMSI <digits>` pills are suppressed above `90 km` slant range
 *    or `> 80 km` camera altitude.
 * Icons remain interactive on tap. Zero heap allocations.
 */
export function shouldSuppressFarUnnamedOrBeaconPill(
  text,
  shipType,
  isVirtual,
  slantRangeM,
  cameraAltitudeM,
  mmsi = '',
  speedKt = NaN,
) {
  const isHighAlt =
    Number.isFinite(cameraAltitudeM) &&
    cameraAltitudeM > HIGH_ALTITUDE_SUPPRESS_METERS;
  if (isAmsaAtonContact(text, shipType, isVirtual, mmsi, speedKt, 0)) {
    return (
      isHighAlt ||
      (Number.isFinite(slantRangeM) && slantRangeM > ATON_SLANT_SUPPRESS_METERS)
    );
  }
  const isFarSlant =
    Number.isFinite(slantRangeM) && slantRangeM > FAR_SLANT_SUPPRESS_METERS;
  if (!isFarSlant && !isHighAlt) return false;
  return isRawUnnamedMmsiText(text);
}

/**
 * Resolve screen-space unselected background pill budget:
 *  - Mobile (`< 768px`): `<= 20`
 *  - Desktop (`>= 768px`): `<= 40`
 */
export function backgroundPillBudgetForWidth(viewportWidth) {
  const vw =
    Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1024;
  return vw < MOBILE_VIEWPORT_BREAKPOINT_PX
    ? MOBILE_UNSELECTED_PILL_BUDGET
    : DESKTOP_UNSELECTED_PILL_BUDGET;
}

/**
 * Zero-allocation screen-space background pill budget & selected-card
 * occlusion pass operating directly on `detection.js`'s `_calloutPool`
 * in place.
 *
 * Rules applied per frame (zero heap allocations):
 *  - Protected/emphasized callouts (`row.emphasis === true`) always survive.
 *  - Any unselected pill overlapping the active selected info card (`+ 12px`
 *    margin) is dropped cleanly.
 *  - Unnamed `MMSI <digits>` and `ATON` / beacon text pills are dropped at
 *    far slant distances (`> 90 km`) or high camera altitudes (`> 80 km`).
 *  - Remaining unselected pills are capped at `<= 20` (mobile `< 768px`) or
 *    `<= 40` (desktop), prioritizing nearest and moving contacts.
 *
 * @param {Array<object>} calloutPool Mutable pool array.
 * @param {number} count Active row count in `calloutPool`.
 * @param {number} viewportWidth Viewport width in CSS pixels.
 * @param {number} viewportHeight Viewport height in CSS pixels.
 * @param {number} [cameraAltitudeM] Camera altitude above ellipsoid in meters.
 * @returns {number} New compacted active row count.
 */
export const TOP_LEFT_SEARCH_EXCLUSION_MAX_X = 358;
export const TOP_LEFT_SEARCH_EXCLUSION_MAX_Y = 138;
export const BOTTOM_LIVE_CLOCK_HALF_WIDTH_PX = 124;
export const BOTTOM_LIVE_CLOCK_HEIGHT_PX = 112;

/**
 * Phase 3B.3.1 (2B) / Phase 3B.4 (1B) — Zero-allocation top-left Search/Ask bar
 * exclusion zone check (`x < 358 && y < 138`) so unselected shoreline vessel,
 * flight, satellite, and airport ground cluster pills never collide with the
 * top Search/Ask capsule.
 */
export function isInTopLeftSearchExclusionZone(x, y, w = 0, h = 0) {
  const rx = Number(x);
  const ry = Number(y);
  if (!Number.isFinite(rx) || !Number.isFinite(ry)) return false;
  const rw = Number.isFinite(Number(w)) && Number(w) > 0 ? Number(w) : 0;
  const rh = Number.isFinite(Number(h)) && Number(h) > 0 ? Number(h) : 0;
  return (
    rx < TOP_LEFT_SEARCH_EXCLUSION_MAX_X &&
    rx + rw >= 0 &&
    ry < TOP_LEFT_SEARCH_EXCLUSION_MAX_Y &&
    ry + rh >= 0
  );
}

/**
 * Phase 3B.4 (1B) — Zero-allocation bottom-center `LIVE` clock pill exclusion
 * zone (`[vw/2 - 124, vw/2 + 124] × [vh - 112, vh]`).
 */
export function isInBottomLiveClockExclusionZone(
  x,
  y,
  w = 0,
  h = 0,
  viewportWidth = 1024,
  viewportHeight = 768,
) {
  const rx = Number(x);
  const ry = Number(y);
  const vw = Number(viewportWidth);
  const vh = Number(viewportHeight);
  if (
    !Number.isFinite(rx) ||
    !Number.isFinite(ry) ||
    !Number.isFinite(vw) ||
    !Number.isFinite(vh) ||
    vw <= 0 ||
    vh <= 0
  ) {
    return false;
  }
  const rw = Number.isFinite(Number(w)) && Number(w) > 0 ? Number(w) : 0;
  const rh = Number.isFinite(Number(h)) && Number(h) > 0 ? Number(h) : 0;
  const left = vw * 0.5 - BOTTOM_LIVE_CLOCK_HALF_WIDTH_PX;
  const right = vw * 0.5 + BOTTOM_LIVE_CLOCK_HALF_WIDTH_PX;
  const top = vh - BOTTOM_LIVE_CLOCK_HEIGHT_PX;
  return rx < right && rx + rw > left && ry < vh && ry + rh > top;
}

/**
 * Phase 3B.4 (1B) — Combined zero-allocation HUD exclusion check covering BOTH
 * the top-left Search/Ask bar (`x < 358 && y < 138`) AND the bottom-center
 * `LIVE` clock pill (`[vw/2 - 124, vw/2 + 124] × [vh - 112, vh]`).
 */
export function isInHudPillExclusionZone(
  x,
  y,
  w = 0,
  h = 0,
  viewportWidth = NaN,
  viewportHeight = NaN,
) {
  if (isInTopLeftSearchExclusionZone(x, y, w, h)) return true;
  if (
    Number.isFinite(viewportWidth) &&
    Number.isFinite(viewportHeight) &&
    isInBottomLiveClockExclusionZone(x, y, w, h, viewportWidth, viewportHeight)
  ) {
    return true;
  }
  return false;
}

export function budgetDetectionCallouts(
  calloutPool,
  count,
  viewportWidth,
  viewportHeight,
  cameraAltitudeM = NaN,
  options = null,
) {
  if (!Array.isArray(calloutPool) || count <= 0) return 0;
  const n = count > MAX_CALLOUT_SCRATCH ? MAX_CALLOUT_SCRATCH : count;
  const budget = backgroundPillBudgetForWidth(viewportWidth);
  const vw =
    Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1024;
  const vh =
    Number.isFinite(viewportHeight) && viewportHeight > 0
      ? viewportHeight
      : 768;
  const cx = vw * 0.5;
  const cy = vh * 0.5;
  const browserActive = typeof globalThis.document === 'object';
  const forceHudZones = Boolean(
    options?.excludeTopLeftSearchZone || options?.excludeHudZones,
  );

  let unselectedCount = 0;

  for (let i = 0; i < n; i += 1) {
    const row = calloutPool[i];
    if (!row) {
      _scratchKeepFlags[i] = 0;
      continue;
    }
    // Protected / hero / emphasized callouts always survive and bypass budget.
    if (row.emphasis === true || row.selected === true) {
      _scratchKeepFlags[i] = 1;
      continue;
    }
    // Top occlusion priority for the active selected info card (`+ 12px` margin)
    // and the active `<ORIGIN> DEP` label pill (`+ 10px` margin).
    if (
      overlapsSelectedCardRect(row.x, row.y, row.w, row.h) ||
      overlapsOriginPillRect(row.x, row.y, row.w, row.h)
    ) {
      _scratchKeepFlags[i] = 0;
      continue;
    }
    // Phase 3B.3.1 (2B) / Phase 3B.4 (1B): Keep ALL unselected native pills
    // (vessels, flights, military, satellites, airport ground clusters) clear
    // of the top-left Search/Ask bar (`x < 358 && y < 138`) AND the bottom-center
    // `LIVE` clock pill (`[vw/2 - 124, vw/2 + 124] × [vh - 112, vh]`).
    if (
      (browserActive ||
        forceHudZones ||
        row.layerId === 'vessels' ||
        row.layerId === 'ais-live-vessels' ||
        row.layerId === 'satellites' ||
        row.layerId === 'airports') &&
      isInHudPillExclusionZone(row.x, row.y, row.w, row.h, vw, vh)
    ) {
      _scratchKeepFlags[i] = 0;
      continue;
    }
    // Suppress raw unnamed MMSI & stationary ATON text pills at >90 km slant or >80 km alt.
    const rowRangeM =
      typeof row.rangeM === 'number'
        ? row.rangeM
        : typeof row._olivRangeM === 'number'
          ? row._olivRangeM
          : NaN;
    if (
      shouldSuppressFarUnnamedOrBeaconPill(
        row.primary,
        row.micro,
        row.virtual === true,
        rowRangeM,
        cameraAltitudeM,
        row.mmsi || row.sourceId || '',
        typeof row.speedKt === 'number' ? row.speedKt : NaN,
      )
    ) {
      _scratchKeepFlags[i] = 0;
      continue;
    }

    // Score unselected candidate (lower score = higher priority).
    // Moving contacts (aircraft / moving ships with speed >= 0.5 kt) receive a
    // strong priority bonus over stationary surface contacts, ordered by nearest
    // slant distance or screen-center proximity.
    const isAirOrMoving =
      row.layerId === 'flights' ||
      row.layerId === 'military' ||
      row.layerId === 'local-adsb' ||
      row.moving === true ||
      (typeof row.speedKt === 'number' && row.speedKt >= 0.5) ||
      (typeof row.micro === 'string' &&
        (row.micro.indexOf('FL') !== -1 ||
          row.micro.indexOf('kt') !== -1 ||
          row.micro.indexOf('KT') !== -1));
    const dx = (Number.isFinite(row.anchorX) ? row.anchorX : row.x) - cx;
    const dy = (Number.isFinite(row.anchorY) ? row.anchorY : row.y) - cy;
    const screenDist = Math.sqrt(dx * dx + dy * dy);
    const rangeTerm = Number.isFinite(rowRangeM)
      ? rowRangeM * 0.001
      : screenDist;
    const score =
      (isAirOrMoving ? 0 : 1_000_000) + rangeTerm + screenDist * 0.1;

    _scratchKeepFlags[i] = 1;
    _scratchIndices[unselectedCount] = i;
    _scratchScores[unselectedCount] = score;
    unselectedCount += 1;
  }

  // Enforce background pill budget via in-place insertion sort on scratch indices.
  if (unselectedCount > budget) {
    for (let i = 1; i < unselectedCount; i += 1) {
      const idx = _scratchIndices[i];
      const sc = _scratchScores[i];
      let j = i - 1;
      while (j >= 0 && _scratchScores[j] > sc) {
        _scratchIndices[j + 1] = _scratchIndices[j];
        _scratchScores[j + 1] = _scratchScores[j];
        j -= 1;
      }
      _scratchIndices[j + 1] = idx;
      _scratchScores[j + 1] = sc;
    }
    for (let k = budget; k < unselectedCount; k += 1) {
      _scratchKeepFlags[_scratchIndices[k]] = 0;
    }
  }

  // Compact `calloutPool` in place preserving back-to-front stratum order.
  let writeIdx = 0;
  for (let i = 0; i < n; i += 1) {
    if (_scratchKeepFlags[i] === 1) {
      calloutPool[writeIdx] = calloutPool[i];
      writeIdx += 1;
    }
  }
  return writeIdx;
}

/**
 * Install global zero-allocation overlay stabilizer hooks consumed by
 * `viteOlivPlugin.mjs` transforms in `worldOverlay.js`, `detection.js`,
 * and `vessels/queries.js`.
 */
export function installOverlayStabilizer(targetWindow = globalThis) {
  if (!targetWindow) return { disconnect() {} };
  if (targetWindow[STABILIZER_SYMBOL]) {
    return targetWindow[STABILIZER_SYMBOL];
  }

  targetWindow.__OLIV_OVERLAY_STABILIZER_ACTIVE__ = true;
  targetWindow.__OLIV_STABILIZE_SELECTED_PLACEMENT__ =
    stabilizeSelectedPlacement;
  targetWindow.__OLIV_APPLY_SELECTED_RETICLE_GAP__ = applySelectedReticleGap;
  targetWindow.__OLIV_LOCK_SELECTED_PLACEMENTS__ =
    lockSelectedPlacementsInPlace;
  targetWindow.__OLIV_SNAP_PLACEMENT_PIXELS__ = snapPlacementToIntegerPixels;
  targetWindow.__OLIV_SET_SELECTED_CARD_RECT__ = setSelectedCardRect;
  targetWindow.__OLIV_CLEAR_SELECTED_CARD_RECT__ = clearSelectedCardRect;
  targetWindow.__OLIV_OVERLAPS_SELECTED_CARD__ = overlapsSelectedCardRect;
  targetWindow.__OLIV_SET_ORIGIN_PILL_RECT__ = setOriginPillRect;
  targetWindow.__OLIV_CLEAR_ORIGIN_PILL_RECT__ = clearOriginPillRect;
  targetWindow.__OLIV_OVERLAPS_ORIGIN_PILL__ = overlapsOriginPillRect;
  targetWindow.__OLIV_SET_CUSTOM_TRAIL_PILL_RECT__ = setCustomTrailPillRect;
  targetWindow.__OLIV_CLEAR_CUSTOM_TRAIL_PILL_RECT__ = clearCustomTrailPillRect;
  targetWindow.__OLIV_OVERLAPS_CUSTOM_TRAIL_PILL__ =
    overlapsCustomTrailPillRect;
  targetWindow.__OLIV_SHOULD_OCCLUDE_CLUSTER_BADGE__ =
    shouldOccludeClusterBadge;
  targetWindow.__OLIV_IS_IN_HUD_EXCLUSION_ZONE__ = isInHudPillExclusionZone;
  targetWindow.__OLIV_BUDGET_DETECTION_CALLOUTS__ = budgetDetectionCallouts;
  targetWindow.__OLIV_PILL_BUDGET_FOR_WIDTH__ = backgroundPillBudgetForWidth;
  targetWindow.__OLIV_SHOULD_SUPPRESS_FAR_PILL__ =
    shouldSuppressFarUnnamedOrBeaconPill;
  targetWindow.__OLIV_IS_AMSA_ATON__ = isAmsaAtonContact;

  const controller = {
    stabilizeSelectedPlacement,
    applySelectedReticleGap,
    enforceSelectedReticleClearance,
    lockSelectedPlacementsInPlace,
    snapPlacementToIntegerPixels,
    setSelectedCardRect,
    clearSelectedCardRect,
    overlapsSelectedCardRect,
    setOriginPillRect,
    clearOriginPillRect,
    overlapsOriginPillRect,
    setCustomTrailPillRect,
    clearCustomTrailPillRect,
    overlapsCustomTrailPillRect,
    shouldOccludeClusterBadge,
    isInTopLeftSearchExclusionZone,
    isInBottomLiveClockExclusionZone,
    isInHudPillExclusionZone,
    getCustomTrailPillRectsSnapshot,
    budgetDetectionCallouts,
    backgroundPillBudgetForWidth,
    shouldSuppressFarUnnamedOrBeaconPill,
    isAmsaAtonContact,
    isRawUnnamedMmsiText,
    isStationaryBeaconText,
    getSnapshot: getSelectedCardRectSnapshot,
    getOriginPillSnapshot: getOriginPillRectSnapshot,
    reset: resetOverlayStabilizerState,
    disconnect() {
      resetOverlayStabilizerState();
      delete targetWindow.__OLIV_OVERLAY_STABILIZER_ACTIVE__;
      delete targetWindow.__OLIV_STABILIZE_SELECTED_PLACEMENT__;
      delete targetWindow.__OLIV_APPLY_SELECTED_RETICLE_GAP__;
      delete targetWindow.__OLIV_LOCK_SELECTED_PLACEMENTS__;
      delete targetWindow.__OLIV_SNAP_PLACEMENT_PIXELS__;
      delete targetWindow.__OLIV_SET_SELECTED_CARD_RECT__;
      delete targetWindow.__OLIV_CLEAR_SELECTED_CARD_RECT__;
      delete targetWindow.__OLIV_OVERLAPS_SELECTED_CARD__;
      delete targetWindow.__OLIV_SET_ORIGIN_PILL_RECT__;
      delete targetWindow.__OLIV_CLEAR_ORIGIN_PILL_RECT__;
      delete targetWindow.__OLIV_OVERLAPS_ORIGIN_PILL__;
      delete targetWindow.__OLIV_SET_CUSTOM_TRAIL_PILL_RECT__;
      delete targetWindow.__OLIV_CLEAR_CUSTOM_TRAIL_PILL_RECT__;
      delete targetWindow.__OLIV_OVERLAPS_CUSTOM_TRAIL_PILL__;
      delete targetWindow.__OLIV_SHOULD_OCCLUDE_CLUSTER_BADGE__;
      delete targetWindow.__OLIV_IS_IN_HUD_EXCLUSION_ZONE__;
      delete targetWindow.__OLIV_BUDGET_DETECTION_CALLOUTS__;
      delete targetWindow.__OLIV_PILL_BUDGET_FOR_WIDTH__;
      delete targetWindow.__OLIV_SHOULD_SUPPRESS_FAR_PILL__;
      delete targetWindow.__OLIV_IS_AMSA_ATON__;
      delete targetWindow[STABILIZER_SYMBOL];
      if (targetWindow.olivOverlayStabilizer === controller) {
        delete targetWindow.olivOverlayStabilizer;
      }
    },
  };

  targetWindow[STABILIZER_SYMBOL] = controller;
  targetWindow.olivOverlayStabilizer = controller;
  return controller;
}
