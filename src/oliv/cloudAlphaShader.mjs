/**
 * Phase 3B.4.2 (1B) — Zero-Main-Thread-Alloc `OffscreenCanvas` Web Worker
 * Chroma/Thermal Cloud Alpha Shader, Polar Geostationary Cosine Feathering &
 * Street-Level Altitude Descent Fade (`src/oliv/cloudAlphaShader.mjs`).
 *
 * Pure browser ES module (`0` Cesium imports, `0` Node builtins, `0` cold-boot
 * Worker allocation — the inline Blob Worker spins up lazily only when the user
 * toggles satellite clouds ON).
 *
 * Replaces binary `ImageryLayer.colorToAlpha` / `colorToAlphaThreshold`
 * stenciling with desert-safe chroma/thermal cloud extraction:
 *  - Grayscale thermal / night IR (`chroma <= 7`):
 *      warm ocean/land `L <= 76 -> alpha = 0`;
 *      wispy cirrus `76..148 -> smoothstep(76, 148, L) * 130` ice-white `(234, 242, 255)`;
 *      sculpted cold tops `148..255 -> 130 + smoothstep(148, 250, L) * 108` with
 *      volumetric shaded RGB (`212..255`).
 *  - Daytime visible / TrueColor (`chroma > 7`):
 *      rejects warm arid deserts/soil (`(R - B) > 16 || sat > 0.17`), green
 *      vegetation (`(G - B) > 13`), and ocean (`(B - R) > 14 && minC < 155`)
 *      cleanly to `alpha = 0`; extracts neutral white/silver clouds via
 *      `whiteness = smoothstep(108, 232, minC) * (1 - smoothstep(0.07, 0.18, sat))`.
 *  - Polar cosine feather (`|pixelLat| 64°..72.4°`) on geostationary `global-ir`
 *    eliminates hard Arctic circular cutoff caps.
 *  - Street-level altitude-AGL descent fade smoothly drives cloud alpha to `0.0`
 *    below `10 km` AGL so suburbs, paddocks, and 3D street traffic remain sharp.
 */

export const CLOUD_FADE_MIN_AGL_M = 10_000;
export const CLOUD_FADE_MAX_AGL_M = 65_000;
export const RADAR_FADE_MIN_AGL_M = 500;
export const RADAR_FADE_MAX_AGL_M = 8_000;
export const POLAR_FEATHER_START_DEG = 64.0;
export const POLAR_FEATHER_END_DEG = 72.4;

export function smoothstep(edge0, edge1, x) {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Smooth cosine polar limb feather (`64°..72.4°`) for geostationary IR imagery.
 */
export function computePolarFeatherWeight(pixelLatDeg, isGeostationary = true) {
  if (!isGeostationary) return 1;
  const absLat = Math.abs(Number(pixelLatDeg) || 0);
  if (absLat <= POLAR_FEATHER_START_DEG) return 1;
  if (absLat >= POLAR_FEATHER_END_DEG) return 0;
  const u =
    (absLat - POLAR_FEATHER_START_DEG) /
    (POLAR_FEATHER_END_DEG - POLAR_FEATHER_START_DEG);
  return 0.5 * (1 + Math.cos(Math.PI * u));
}

/**
 * Shade a single RGB pixel into desert-safe volumetric cloud RGBA.
 *
 * @returns {[number, number, number, number]}
 */
export function shadeCloudPixelRgba(
  r,
  g,
  b,
  pixelLatDeg = 0,
  isGeostationary = false,
) {
  const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;
  const minC = r < g ? (r < b ? r : b) : g < b ? g : b;
  const chroma = maxC - minC;
  const sat = maxC > 0 ? chroma / maxC : 0;
  const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;

  let outR = r;
  let outG = g;
  let outB = b;
  let alpha = 0;

  if (chroma <= 7) {
    // Thermal / night-side grayscale pixels
    if (L <= 76) {
      alpha = 0;
    } else if (L <= 148) {
      const t = smoothstep(76, 148, L);
      alpha = Math.round(t * 130);
      outR = 234;
      outG = 242;
      outB = 255;
    } else {
      const t = smoothstep(148, 250, L);
      alpha = Math.round(130 + t * 108);
      const shade = 212 + t * 43;
      outR = Math.min(255, Math.round(shade * 0.96));
      outG = Math.min(255, Math.round(shade * 0.985));
      outB = Math.min(255, Math.round(shade * 1.02));
    }
  } else {
    // Daytime visible / TrueColor pixels: reject warm deserts, vegetation, ocean
    if (r - b > 16 || sat > 0.17 || g - b > 13 || (b - r > 14 && minC < 155)) {
      alpha = 0;
    } else {
      const whiteness =
        smoothstep(108, 232, minC) * (1 - smoothstep(0.07, 0.18, sat));
      alpha = Math.round(whiteness * 232);
      if (alpha > 0) {
        const boost = 0.94 + 0.06 * whiteness;
        outR = Math.min(255, Math.round(r * boost));
        outG = Math.min(255, Math.round(g * boost));
        outB = Math.min(255, Math.round(Math.min(255, b * boost + 4)));
      }
    }
  }

  if (alpha > 0 && isGeostationary) {
    const pw = computePolarFeatherWeight(pixelLatDeg, true);
    alpha = Math.round(alpha * pw);
  }

  return [outR, outG, outB, alpha];
}

/**
 * Shade an in-place RGBA pixel buffer (`Uint8ClampedArray` or `Uint8Array`) for
 * a Web Mercator tile `(z, y)` with optional geostationary polar feathering.
 */
export function shadeCloudImageData(
  rgba,
  width,
  height,
  { z = 0, y = 0, isGeostationary = false } = {},
) {
  const n = 2 ** Math.max(0, Math.min(20, Math.floor(Number(z) || 0)));
  const ty = Math.floor(Number(y) || 0);
  const radToDeg = 180 / Math.PI;
  for (let py = 0; py < height; py += 1) {
    let pixelLatDeg = 0;
    if (isGeostationary) {
      const mercY = Math.PI * (1 - (2 * (ty + (py + 0.5) / height)) / n);
      pixelLatDeg = Math.atan(Math.sinh(mercY)) * radToDeg;
    }
    const rowOff = py * width * 4;
    for (let px = 0; px < width; px += 1) {
      const idx = rowOff + px * 4;
      const srcA = rgba[idx + 3];
      if (srcA === 0) continue;
      const [nr, ng, nb, na] = shadeCloudPixelRgba(
        rgba[idx],
        rgba[idx + 1],
        rgba[idx + 2],
        pixelLatDeg,
        isGeostationary,
      );
      rgba[idx] = nr;
      rgba[idx + 1] = ng;
      rgba[idx + 2] = nb;
      rgba[idx + 3] = srcA < 255 ? Math.round((na * srcA) / 255) : na;
    }
  }
  return rgba;
}

/**
 * Compute altitude-AGL faded opacities for satellite clouds and rain radar.
 *  - Clouds drop smoothly to `0.0` below `10 km` AGL (halved when stock
 *    `Satellite clouds` is also `ON`).
 *  - Radar stays vivid from orbit/region and gently translucent (`0.28x`) at
 *    street level.
 */
export function computeWeatherAltitudeAlphas({
  camAltAGL = 500_000,
  baseCloudAlpha = 0.78,
  baseRadarAlpha = 0.7,
  stockSatelliteOn = false,
} = {}) {
  const alt = Math.max(
    0,
    Number.isFinite(Number(camAltAGL)) ? Number(camAltAGL) : 500_000,
  );
  const effectiveCloudBase =
    (Number.isFinite(Number(baseCloudAlpha)) ? Number(baseCloudAlpha) : 0.78) *
    (stockSatelliteOn ? 0.5 : 1.0);
  const effectiveRadarBase = Number.isFinite(Number(baseRadarAlpha))
    ? Number(baseRadarAlpha)
    : 0.7;

  const cloudFade = smoothstep(CLOUD_FADE_MIN_AGL_M, CLOUD_FADE_MAX_AGL_M, alt);
  const radarFade =
    0.28 + 0.72 * smoothstep(RADAR_FADE_MIN_AGL_M, RADAR_FADE_MAX_AGL_M, alt);

  return {
    cloudAlpha: Math.round(effectiveCloudBase * cloudFade * 1000) / 1000,
    radarAlpha: Math.round(effectiveRadarBase * radarFade * 1000) / 1000,
  };
}

/**
 * Inline Blob Worker source executing 100% of tile fetching, decoding,
 * chroma/thermal cloud alpha shading, and `ImageBitmap` creation off the main
 * browser thread (`0` bytes allocated on main thread).
 */
const CLOUD_ALPHA_WORKER_SOURCE = `
const smoothstep = (e0, e1, x) => {
  if (e1 <= e0) return x >= e1 ? 1 : 0;
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
const polarWeight = (latDeg) => {
  const a = Math.abs(latDeg);
  if (a <= 64.0) return 1;
  if (a >= 72.4) return 0;
  const u = (a - 64.0) / 8.4;
  return 0.5 * (1 + Math.cos(Math.PI * u));
};
let cachedCanvas = null;
let cachedCtx = null;
function getCtx(w, h) {
  if (!cachedCanvas || cachedCanvas.width !== w || cachedCanvas.height !== h) {
    cachedCanvas = new OffscreenCanvas(w, h);
    cachedCtx = cachedCanvas.getContext('2d', { willReadFrequently: true });
  }
  return cachedCtx;
}
self.onmessage = async (ev) => {
  const { id, url, z, y, isGeostationary } = ev.data || {};
  try {
    const resp = await fetch(url, { credentials: 'same-origin' });
    if (!resp.ok) {
      self.postMessage({ id, ok: false });
      return;
    }
    const blob = await resp.blob();
    const rawBmp = await createImageBitmap(blob);
    const w = rawBmp.width || 256;
    const h = rawBmp.height || 256;
    if (w <= 2 && h <= 2) {
      self.postMessage({ id, ok: true, bitmap: rawBmp }, [rawBmp]);
      return;
    }
    const ctx = getCtx(w, h);
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(rawBmp, 0, 0, w, h);
    rawBmp.close();
    const imgData = ctx.getImageData(0, 0, w, h);
    const d = imgData.data;
    const n = Math.pow(2, Math.max(0, Math.min(20, z | 0)));
    const radToDeg = 180 / Math.PI;
    for (let py = 0; py < h; py += 1) {
      let pw = 1;
      if (isGeostationary) {
        const mercY = Math.PI * (1 - (2 * (y + (py + 0.5) / h)) / n);
        pw = polarWeight(Math.atan(Math.sinh(mercY)) * radToDeg);
      }
      const rowOff = py * w * 4;
      for (let px = 0; px < w; px += 1) {
        const i = rowOff + px * 4;
        const srcA = d[i + 3];
        if (srcA === 0) continue;
        const r = d[i];
        const g = d[i + 1];
        const b = d[i + 2];
        const maxC = r > g ? (r > b ? r : b) : (g > b ? g : b);
        const minC = r < g ? (r < b ? r : b) : (g < b ? g : b);
        const chroma = maxC - minC;
        const sat = maxC > 0 ? chroma / maxC : 0;
        const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        let outR = r;
        let outG = g;
        let outB = b;
        let a = 0;
        if (chroma <= 7) {
          if (L <= 76) {
            a = 0;
          } else if (L <= 148) {
            a = Math.round(smoothstep(76, 148, L) * 130);
            outR = 234;
            outG = 242;
            outB = 255;
          } else {
            const t = smoothstep(148, 250, L);
            a = Math.round(130 + t * 108);
            const shade = 212 + t * 43;
            outR = Math.min(255, Math.round(shade * 0.96));
            outG = Math.min(255, Math.round(shade * 0.985));
            outB = Math.min(255, Math.round(shade * 1.02));
          }
        } else if (
          r - b > 16 ||
          sat > 0.17 ||
          g - b > 13 ||
          (b - r > 14 && minC < 155)
        ) {
          a = 0;
        } else {
          const wh = smoothstep(108, 232, minC) * (1 - smoothstep(0.07, 0.18, sat));
          a = Math.round(wh * 232);
          if (a > 0) {
            const boost = 0.94 + 0.06 * wh;
            outR = Math.min(255, Math.round(r * boost));
            outG = Math.min(255, Math.round(g * boost));
            outB = Math.min(255, Math.round(Math.min(255, b * boost + 4)));
          }
        }
        if (a > 0 && isGeostationary) a = Math.round(a * pw);
        d[i] = outR;
        d[i + 1] = outG;
        d[i + 2] = outB;
        d[i + 3] = srcA < 255 ? Math.round((a * srcA) / 255) : a;
      }
    }
    ctx.putImageData(imgData, 0, 0);
    const outBmp = cachedCanvas.transferToImageBitmap
      ? cachedCanvas.transferToImageBitmap()
      : await createImageBitmap(cachedCanvas);
    self.postMessage({ id, ok: true, bitmap: outBmp }, [outBmp]);
  } catch {
    self.postMessage({ id, ok: false });
  }
};
`;

/**
 * Create a lazy `OffscreenCanvas` Web Worker pool for zero-main-thread-alloc
 * cloud tile shading. Spawns the Blob Worker only on first `shadeTileUrl(...)`
 * call (zero cold-boot overhead).
 */
export function createCloudAlphaWorkerPool() {
  let worker = null;
  let workerUrl = null;
  let workerFailed = false;
  let nextReqId = 1;
  const pending = new Map();
  let fallbackCanvas = null;

  function ensureWorker() {
    if (worker || workerFailed) return worker;
    if (
      typeof Worker !== 'function' ||
      typeof OffscreenCanvas !== 'function' ||
      typeof Blob !== 'function' ||
      typeof URL?.createObjectURL !== 'function'
    ) {
      workerFailed = true;
      return null;
    }
    try {
      const blob = new Blob([CLOUD_ALPHA_WORKER_SOURCE], {
        type: 'application/javascript',
      });
      workerUrl = URL.createObjectURL(blob);
      worker = new Worker(workerUrl);
      worker.onmessage = (ev) => {
        const { id, ok, bitmap } = ev.data || {};
        const entry = pending.get(id);
        if (!entry) {
          bitmap?.close?.();
          return;
        }
        pending.delete(id);
        if (ok && bitmap) entry.resolve(bitmap);
        else entry.resolve(null);
      };
      worker.onerror = () => {
        workerFailed = true;
        for (const entry of pending.values()) entry.resolve(null);
        pending.clear();
        try {
          worker?.terminate?.();
        } catch {
          /* ignore */
        }
        worker = null;
      };
    } catch {
      workerFailed = true;
      worker = null;
    }
    return worker;
  }

  async function shadeFallbackOnCanvas(url, { z, y, isGeostationary }) {
    if (typeof document === 'undefined' || typeof fetch !== 'function') {
      return null;
    }
    try {
      const resp = await fetch(url, { credentials: 'same-origin' });
      if (!resp.ok) return null;
      const blob = await resp.blob();
      if (typeof createImageBitmap !== 'function') return null;
      const bmp = await createImageBitmap(blob);
      const w = bmp.width || 256;
      const h = bmp.height || 256;
      if (w <= 2 && h <= 2) return bmp;
      if (!fallbackCanvas) fallbackCanvas = document.createElement('canvas');
      fallbackCanvas.width = w;
      fallbackCanvas.height = h;
      const ctx = fallbackCanvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        bmp.close?.();
        return null;
      }
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(bmp, 0, 0, w, h);
      bmp.close?.();
      const imgData = ctx.getImageData(0, 0, w, h);
      shadeCloudImageData(imgData.data, w, h, { z, y, isGeostationary });
      ctx.putImageData(imgData, 0, 0);
      return await createImageBitmap(fallbackCanvas);
    } catch {
      return null;
    }
  }

  function shadeTileUrl(url, { z = 0, y = 0, isGeostationary = false } = {}) {
    const absUrl =
      typeof window !== 'undefined' &&
      typeof url === 'string' &&
      url.startsWith('/')
        ? `${window.location.origin}${url}`
        : String(url || '');
    const w = ensureWorker();
    if (!w) {
      return shadeFallbackOnCanvas(absUrl, { z, y, isGeostationary });
    }
    return new Promise((resolve) => {
      const id = nextReqId;
      nextReqId += 1;
      pending.set(id, { resolve });
      try {
        w.postMessage({
          id,
          url: absUrl,
          z: Number(z) || 0,
          y: Number(y) || 0,
          isGeostationary: Boolean(isGeostationary),
        });
      } catch {
        pending.delete(id);
        resolve(null);
      }
    });
  }

  function dispose() {
    for (const entry of pending.values()) entry.resolve(null);
    pending.clear();
    try {
      worker?.terminate?.();
    } catch {
      /* ignore */
    }
    worker = null;
    if (workerUrl) {
      try {
        URL.revokeObjectURL(workerUrl);
      } catch {
        /* ignore */
      }
      workerUrl = null;
    }
  }

  return {
    shadeTileUrl,
    computeWeatherAltitudeAlphas,
    shadeCloudPixelRgba,
    shadeCloudImageData,
    dispose,
    isWorkerAvailable: () => !workerFailed,
  };
}

export function installCloudAlphaShaderPool() {
  if (typeof window === 'undefined') return null;
  if (!window.__OLIV_CLOUD_ALPHA_POOL__) {
    window.__OLIV_CLOUD_ALPHA_POOL__ = createCloudAlphaWorkerPool();
  }
  return window.__OLIV_CLOUD_ALPHA_POOL__;
}
