/**
 * Phase 3B.4.2 (2B) — Crisp `2x`-DPR Canvas-Billboard Pill & Directional
 * Chevron Atlas (`src/oliv/pillBillboardAtlas.mjs`).
 *
 * Pure browser ES module (`0` Cesium imports, `0` Node builtins, `0` cold-boot
 * allocations). Replaces WebGL `LabelCollection` SDF text on METAR, RF, Rail,
 * and Hazard pills with LRU-cached `2x`-DPR `<canvas>` sprites rendered using
 * the native browser 2D monospace font engine so `G`/`O`/`F` glyphs in
 * `"GMMN"`, `"OMDB"`, `"FIMP"`, `"FAOR"` render sharply with an integrated
 * left-padded status dot that NEVER punches over label digits.
 */

export const PILL_ATLAS_MAX_ENTRIES = 480;
export const PILL_FONT_STACK =
  '700 11px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace';
export const PILL_DEFAULT_BG = 'rgba(6, 10, 18, 0.92)';
export const PILL_DEFAULT_BORDER = 'rgba(0, 229, 255, 0.44)';
export const PILL_DEFAULT_TEXT = '#F8FAFC';

function roundRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

/**
 * Format compact, high-contrast center pill text for single-shell `height=9500m`
 * `ISIGMET` / `AIRSIGMET` / `WMO_CAP` weather hazard polygons.
 */
const HAZARD_ICON_TS = String.fromCodePoint(0x26a1);
const HAZARD_ICON_TC = String.fromCodePoint(0x1f300);
const HAZARD_ICON_VA = String.fromCodePoint(0x1f30b);
const HAZARD_ICON_WARN = String.fromCodePoint(0x26a0);

export function formatCompactHazardPill(hz = {}) {
  const kind = String(hz.hazard || hz.source || 'ALERT').toUpperCase();
  const topFl =
    Number.isFinite(Number(hz.maxAltM)) && Number(hz.maxAltM) > 1_000
      ? `FL${Math.round(Number(hz.maxAltM) / 30.48)}`
      : null;
  if (kind === 'TS') {
    return topFl ? `${HAZARD_ICON_TS} TS · ${topFl}` : `${HAZARD_ICON_TS} TS`;
  }
  if (kind === 'TC') {
    return `${HAZARD_ICON_TC} TC`;
  }
  if (kind === 'VA') {
    return topFl ? `${HAZARD_ICON_VA} VA · ${topFl}` : `${HAZARD_ICON_VA} VA`;
  }
  if (kind === 'SEVERE' || hz.source === 'WMO_CAP') {
    return `${HAZARD_ICON_WARN} SEVERE`;
  }
  if (kind === 'TURB') {
    return topFl
      ? `${HAZARD_ICON_WARN} TURB · ${topFl}`
      : `${HAZARD_ICON_WARN} TURB`;
  }
  if (kind === 'ICE') {
    return topFl
      ? `${HAZARD_ICON_WARN} ICE · ${topFl}`
      : `${HAZARD_ICON_WARN} ICE`;
  }
  return `${HAZARD_ICON_WARN} ${kind.slice(0, 12)}`;
}

/**
 * Create an LRU-cached `2x`-DPR `<canvas>` billboard sprite generator for
 * O.L.I.V. map pills and road-aligned directional chevrons.
 */
export function createPillBillboardAtlas({
  maxEntries = PILL_ATLAS_MAX_ENTRIES,
  documentRef = typeof document !== 'undefined' ? document : null,
} = {}) {
  const cache = new Map();
  let measureCtx = null;

  function lruGet(key) {
    const hit = cache.get(key);
    if (!hit) return null;
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }

  function lruSet(key, val) {
    if (cache.has(key)) {
      cache.delete(key);
    } else if (cache.size >= maxEntries) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(key, val);
  }

  function getMeasureCtx() {
    if (measureCtx) return measureCtx;
    if (!documentRef || typeof documentRef.createElement !== 'function') {
      return null;
    }
    try {
      const c = documentRef.createElement('canvas');
      c.width = 4;
      c.height = 4;
      measureCtx = c.getContext?.('2d') || null;
    } catch {
      measureCtx = null;
    }
    return measureCtx;
  }

  /**
   * Render (or return cached) `2x`-DPR canvas pill billboard with integrated
   * left-padded status dot so circles never overlap characters.
   */
  function getPillSprite({
    text = '',
    dotColor = null,
    borderColor = PILL_DEFAULT_BORDER,
    textColor = PILL_DEFAULT_TEXT,
    bgColor = PILL_DEFAULT_BG,
    fontSize = 11,
    scale = 2,
  } = {}) {
    const cleanText = String(text || '').trim();
    if (!cleanText) return null;
    const dpr = Math.max(1, Math.min(3, Number(scale) || 2));
    const fs = Math.max(9, Math.min(14, Number(fontSize) || 11));
    const dot = dotColor ? String(dotColor) : '';
    const key = `pill|${cleanText}|${dot}|${borderColor}|${textColor}|${bgColor}|${fs}|${dpr}`;
    const cached = lruGet(key);
    if (cached) return cached;

    const font = `700 ${fs}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace`;
    const mCtx = getMeasureCtx();
    let textW = Math.ceil(cleanText.length * (fs * 0.62));
    if (mCtx) {
      mCtx.font = font;
      const measured = mCtx.measureText(cleanText).width;
      if (Number.isFinite(measured) && measured > 0) {
        textW = Math.ceil(measured);
      }
    }

    const padLeft = dot ? 18 : 8;
    const padRight = 8;
    const logicalWidth = Math.max(36, Math.ceil(padLeft + textW + padRight));
    const logicalHeight = Math.max(20, Math.ceil(fs + 9));
    const pixelWidth = Math.round(logicalWidth * dpr);
    const pixelHeight = Math.round(logicalHeight * dpr);

    let canvas = null;
    if (documentRef && typeof documentRef.createElement === 'function') {
      try {
        canvas = documentRef.createElement('canvas');
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
        const ctx = canvas.getContext?.('2d');
        if (ctx) {
          ctx.scale(dpr, dpr);
          ctx.clearRect(0, 0, logicalWidth, logicalHeight);
          // Rounded dark-obsidian backplate + crisp 1px border
          roundRectPath(ctx, 0.5, 0.5, logicalWidth - 1, logicalHeight - 1, 5);
          ctx.fillStyle = bgColor;
          ctx.fill();
          ctx.lineWidth = 1;
          ctx.strokeStyle = borderColor;
          ctx.stroke();

          // Integrated status dot inside left padding (never overlaps text)
          if (dot) {
            ctx.beginPath();
            ctx.arc(9.5, logicalHeight * 0.5, 3.4, 0, Math.PI * 2);
            ctx.fillStyle = dot;
            ctx.fill();
            ctx.lineWidth = 1;
            ctx.strokeStyle = 'rgba(6, 10, 18, 0.9)';
            ctx.stroke();
          }

          // Crisp system-monospace text (complete glyph coverage: G, O, F, °, ·)
          ctx.font = font;
          ctx.fillStyle = textColor;
          ctx.textBaseline = 'middle';
          ctx.textAlign = 'left';
          ctx.fillText(cleanText, padLeft, logicalHeight * 0.5 + 0.5);
        }
      } catch {
        canvas = null;
      }
    }

    const entry = {
      image: canvas,
      width: logicalWidth,
      height: logicalHeight,
      pixelWidth,
      pixelHeight,
      scale: dpr,
      text: cleanText,
      dotColor: dot || null,
      hasIntegratedDot: Boolean(dot),
      padLeft,
    };
    lruSet(key, entry);
    return entry;
  }

  /**
   * Render (or return cached) `2x`-DPR directional highway chevron sprite rotated
   * to `bearingDeg` (`0° = North`, `90° = East`, quantized to `5°` steps).
   */
  function getChevronSprite({
    color = '#F97316',
    bearingDeg = 0,
    size = 18,
    scale = 2,
  } = {}) {
    const quantizedDeg =
      Math.round(((((Number(bearingDeg) || 0) % 360) + 360) % 360) / 5) * 5;
    const sz = Math.max(12, Math.min(28, Number(size) || 18));
    const dpr = Math.max(1, Math.min(3, Number(scale) || 2));
    const key = `chev|${color}|${quantizedDeg}|${sz}|${dpr}`;
    const cached = lruGet(key);
    if (cached) return cached;

    let canvas = null;
    if (documentRef && typeof documentRef.createElement === 'function') {
      try {
        canvas = documentRef.createElement('canvas');
        canvas.width = Math.round(sz * dpr);
        canvas.height = Math.round(sz * dpr);
        const ctx = canvas.getContext?.('2d');
        if (ctx) {
          ctx.scale(dpr, dpr);
          ctx.translate(sz * 0.5, sz * 0.5);
          ctx.rotate((quantizedDeg * Math.PI) / 180);
          ctx.beginPath();
          ctx.moveTo(0, -sz * 0.36);
          ctx.lineTo(sz * 0.3, sz * 0.26);
          ctx.lineTo(0, sz * 0.08);
          ctx.lineTo(-sz * 0.3, sz * 0.26);
          ctx.closePath();
          ctx.fillStyle = color;
          ctx.fill();
          ctx.lineWidth = 1.4;
          ctx.strokeStyle = 'rgba(6, 10, 18, 0.94)';
          ctx.stroke();
        }
      } catch {
        canvas = null;
      }
    }

    const entry = {
      image: canvas,
      width: sz,
      height: sz,
      bearingDeg: quantizedDeg,
      color,
    };
    lruSet(key, entry);
    return entry;
  }

  return {
    getPillSprite,
    getChevronSprite,
    formatCompactHazardPill,
    getCacheSize: () => cache.size,
    clear: () => cache.clear(),
  };
}

export function installPillBillboardAtlas() {
  if (typeof window === 'undefined') return null;
  if (!window.__OLIV_PILL_ATLAS__) {
    window.__OLIV_PILL_ATLAS__ = createPillBillboardAtlas();
  }
  return window.__OLIV_PILL_ATLAS__;
}
