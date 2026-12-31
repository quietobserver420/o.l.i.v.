/**
 * Phase 3B.2 — Boot-Hidden (`0x0`) 4D Black-Box Reconstruction Stories,
 * Radial Wavefront Scrubber, 3D Multi-Camera Bearing Triangulation &
 * Governor-Safe `60fps` WebGL Video Export Drawer (`src/oliv/storyStudio.mjs`).
 *
 * Strictly isolated pure browser ES module:
 *  - ZERO `node:*`, ZERO `server/*`, ZERO `cesium` imports, ZERO static JSON
 *    imports, ZERO `fetch()` at module-import or cold-boot time.
 *  - ZERO idle `renderGovernor` holds: acquires
 *    `holdContinuousRender('oliv-story-export', { updateFps: 60 })` strictly
 *    during active `canvas.captureStream(60)` `MediaRecorder` export and
 *    ALWAYS releases via `releaseContinuousRender('oliv-story-export')` in
 *    `finally`/`onstop`.
 *  - Routes all 3D wavefront rings & camera bearing rays strictly through
 *    `window.__olivRenderBridge`.
 */

import {
  holdContinuousRender,
  releaseContinuousRender,
} from '../renderGovernor.js';
import { createOlivNode } from './domKit.mjs';
import { showOlivHudToast } from './hibernateGuard.mjs';

const STORY_STUDIO_SYMBOL = Symbol.for('oliv.storyStudio.v3b2');
const STYLE_ID = 'oliv-story-studio-style';
const DRAWER_ID = 'oliv-story-studio-drawer';
const EXPORT_HOLD_OWNER = 'oliv-story-export';

const DEFAULT_MALLALA_LAT = -34.4385;
const DEFAULT_MALLALA_LON = 138.5117;

const SAMPLE_SA_CAMERA_RAYS = Object.freeze([
  Object.freeze({
    id: 'cam-mallala',
    label: 'Mallala HQ Rooftop', // i18n-ignore: O.L.I.V. sample SA camera label
    lat: -34.4385,
    lon: 138.5117,
    altM: 42,
    azimuthDeg: 180.0,
    elevationDeg: 35.0,
  }),
  Object.freeze({
    id: 'cam-adelaide',
    label: 'Adelaide Plains South', // i18n-ignore: O.L.I.V. sample SA camera label
    lat: -34.9285,
    lon: 138.6007,
    altM: 50,
    azimuthDeg: 351.2,
    elevationDeg: 35.0,
  }),
]);

const STORY_CSS = `
#${DRAWER_ID}[hidden] {
  display: none !important;
  visibility: hidden !important;
  pointer-events: none !important;
}
#${DRAWER_ID} {
  position: fixed;
  right: 12px;
  bottom: max(14px, env(safe-area-inset-bottom, 0px) + 10px);
  z-index: 1392;
  width: min(460px, calc(100vw - 20px));
  max-height: min(76dvh, 660px);
  display: flex;
  flex-direction: column;
  border-radius: 14px;
  background: rgba(7, 12, 21, 0.96);
  border: 1px solid rgba(212, 175, 55, 0.52);
  box-shadow: 0 18px 50px rgba(0, 0, 0, 0.86), 0 0 0 1px rgba(0, 229, 255, 0.16) inset;
  color: #e2e8f0;
  font-family: var(--font-mono, ui-monospace, monospace);
  overflow: hidden;
  box-sizing: border-box;
}
#${DRAWER_ID} .oss4-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 12px;
  background: #0b1017;
  border-bottom: 1px solid rgba(212, 175, 55, 0.28);
  flex: 0 0 auto;
}
#${DRAWER_ID} .oss4-kicker {
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.1em;
  color: #d4af37;
  text-transform: uppercase;
}
#${DRAWER_ID} .oss4-title {
  margin: 2px 0 0;
  font-size: 12px;
  font-weight: 700;
  color: #f8fafc;
}
#${DRAWER_ID} .oss4-body {
  padding: 10px 12px 12px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 9px;
  min-height: 0;
}
#${DRAWER_ID} .oss4-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}
#${DRAWER_ID} .oss4-btn {
  border-radius: 7px;
  border: 1px solid rgba(148, 163, 184, 0.34);
  background: rgba(15, 23, 42, 0.92);
  color: #e2e8f0;
  font: inherit;
  font-size: 10px;
  font-weight: 700;
  padding: 5px 8px;
  cursor: pointer;
  letter-spacing: 0.04em;
}
#${DRAWER_ID} .oss4-btn[aria-pressed="true"] {
  border-color: rgba(0, 229, 255, 0.78);
  background: rgba(0, 229, 255, 0.18);
  color: #ecfeff;
}
#${DRAWER_ID} .oss4-btn-gold {
  border-color: rgba(212, 175, 55, 0.72);
  background: rgba(212, 175, 55, 0.18);
  color: #fef3c7;
}
#${DRAWER_ID} .oss4-card {
  border-radius: 9px;
  border: 1px solid rgba(148, 163, 184, 0.24);
  background: rgba(12, 19, 34, 0.9);
  padding: 8px 10px;
  font-size: 10.5px;
  line-height: 1.42;
}
#${DRAWER_ID} .oss4-label {
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: #94a3b8;
  text-transform: uppercase;
  margin-bottom: 4px;
}
#${DRAWER_ID} .oss4-input {
  width: 100%;
  box-sizing: border-box;
  border-radius: 6px;
  border: 1px solid rgba(148, 163, 184, 0.32);
  background: rgba(6, 10, 18, 0.95);
  color: #f8fafc;
  font: inherit;
  font-size: 13px;
  padding: 6px 8px;
}
#${DRAWER_ID} .oss4-slider {
  width: 100%;
  accent-color: #00e5ff;
  touch-action: none;
}
#${DRAWER_ID} .oss4-badge {
  display: inline-block;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 8.5px;
  font-weight: 700;
  border: 1px solid rgba(0, 229, 255, 0.45);
  color: #a5f3fc;
  background: rgba(8, 51, 68, 0.52);
}
@media (max-width: 767px) {
  #${DRAWER_ID} {
    left: 8px;
    right: 8px;
    width: auto;
    bottom: 60px;
    max-height: calc(100dvh - 168px);
    overflow-y: auto;
    padding-bottom: 16px;
    overscroll-behavior: contain;
  }
}
`;

function triggerBlobDownload(doc, targetWindow, filename, content, mimeType) {
  try {
    const blob = new Blob([content], { type: mimeType });
    const url = targetWindow.URL?.createObjectURL?.(blob);
    if (!url) return false;
    const a = createOlivNode(doc, 'a', { href: url, download: filename });
    a.style.display = 'none';
    doc.body?.appendChild?.(a);
    a.click?.();
    a.remove?.();
    const timer = setTimeout(() => {
      targetWindow.URL?.revokeObjectURL?.(url);
    }, 1000);
    timer?.unref?.();
    return true;
  } catch {
    return false;
  }
}

/**
 * Install the boot-hidden 4D Black-Box Stories, 3D Multi-Camera Bearing
 * Triangulation & Governor-Safe `60fps` Video Export drawer.
 */
export function installStoryStudio(targetWindow = globalThis) {
  const doc = targetWindow?.document;
  if (!targetWindow || !doc) return null;
  if (targetWindow[STORY_STUDIO_SYMBOL])
    return targetWindow[STORY_STUDIO_SYMBOL];

  let disposed = false;
  let isOpen = false;
  let activeStory = null;
  let drafts = [];
  let lastTriangulation = null;
  let scrubOffsetMin = 3; // T+3 min wavefront scrub
  let aspectRatio = '16:9';
  let exporting = false;
  let lastExportStatus = '';
  let captionDraftText = '';

  const ensureStyles = () => {
    if (!doc.head || doc.getElementById(STYLE_ID)) return;
    doc.head.appendChild(
      createOlivNode(doc, 'style', { id: STYLE_ID, textContent: STORY_CSS }),
    );
  };

  const getAnchorCoords = () => {
    const pinned = targetWindow.olivChronosStudio?.getLastPinnedCoordinates?.();
    if (pinned && Number.isFinite(pinned.lat) && Number.isFinite(pinned.lon)) {
      return {
        lat: Number(pinned.lat),
        lon: Number(pinned.lon),
        title: String(pinned.label || '').trim(),
      };
    }
    const cam = targetWindow.__olivRenderBridge?.getCameraCoordinates?.();
    if (cam && Number.isFinite(cam.lat) && Number.isFinite(cam.lon)) {
      return { lat: Number(cam.lat), lon: Number(cam.lon), title: '' };
    }
    return {
      lat: DEFAULT_MALLALA_LAT,
      lon: DEFAULT_MALLALA_LON,
      title: 'Mallala HQ (SA)', // i18n-ignore: O.L.I.V. default story anchor
    };
  };

  const sync3DStoryOverlays = () => {
    const bridge = targetWindow.__olivRenderBridge;
    if (!bridge?.isReady?.()) return;
    if (!activeStory && !lastTriangulation?.ok) {
      bridge.clearStoryBlackBoxOverlays?.();
      return;
    }
    bridge.syncStoryBlackBoxOverlays?.({
      anchor: activeStory?.anchor || null,
      wavefrontRings: activeStory?.wavefrontRings || [],
      triangulation: activeStory?.triangulation || lastTriangulation || null,
      scrubOffsetMin,
    });
  };

  const loadDrafts = async () => {
    if (typeof targetWindow.fetch !== 'function') return [];
    try {
      const resp = await targetWindow.fetch('/api/oliv/stories/drafts', {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
      if (resp.ok) {
        const json = await resp.json();
        drafts = Array.isArray(json?.drafts) ? json.drafts : [];
      }
    } catch {
      /* keep existing drafts */
    }
    renderDrawer();
    return drafts;
  };

  const freezeHere = async (overrides = {}) => {
    if (typeof targetWindow.fetch !== 'function') return null;
    const anchor = getAnchorCoords();
    const payload = {
      lat: Number.isFinite(Number(overrides.lat))
        ? Number(overrides.lat)
        : anchor.lat,
      lon: Number.isFinite(Number(overrides.lon))
        ? Number(overrides.lon)
        : anchor.lon,
      title: overrides.title || anchor.title || undefined,
      elapsedWaveSec: Math.max(
        10,
        Math.round(Math.max(1, scrubOffsetMin) * 60),
      ),
      cameraRays: Array.isArray(overrides.cameraRays)
        ? overrides.cameraRays
        : SAMPLE_SA_CAMERA_RAYS,
    };
    try {
      const resp = await targetWindow.fetch('/api/oliv/stories/freeze', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
      });
      if (resp.ok) {
        const json = await resp.json();
        if (json?.ok && json.story) {
          activeStory = json.story;
          lastTriangulation = json.story.triangulation || lastTriangulation;
          captionDraftText = json.story.captions?.[1]?.text || '';
          await loadDrafts();
          sync3DStoryOverlays();
          // i18n-ignore: O.L.I.V. 4D Black-Box story frozen toast
          showOlivHudToast(doc, '4D BLACK-BOX PACKET FROZEN (T-30M..T+60M)', {
            durationMs: 2800,
            tone: 'gold',
          });
        }
      }
    } catch {
      /* non-fatal */
    }
    renderDrawer();
    return activeStory;
  };

  const runTriangulation = async (rays = SAMPLE_SA_CAMERA_RAYS) => {
    if (typeof targetWindow.fetch !== 'function') return null;
    try {
      const resp = await targetWindow.fetch('/api/oliv/stories/triangulate', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ rays }),
      });
      if (resp.ok) {
        lastTriangulation = await resp.json();
        sync3DStoryOverlays();
      }
    } catch {
      /* non-fatal */
    }
    renderDrawer();
    return lastTriangulation;
  };

  const approveActiveDraft = async () => {
    if (!activeStory?.id || typeof targetWindow.fetch !== 'function')
      return null;
    const updatedCaptions = Array.isArray(activeStory.captions)
      ? activeStory.captions.map((c, idx) =>
          idx === 1 && captionDraftText.trim()
            ? { ...c, text: captionDraftText.trim() }
            : c,
        )
      : [];
    try {
      const resp = await targetWindow.fetch(
        `/api/oliv/stories/drafts/${encodeURIComponent(activeStory.id)}/approve`,
        {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            title: activeStory.title,
            captions: updatedCaptions,
          }),
        },
      );
      if (resp.ok) {
        const json = await resp.json();
        if (json?.ok && json.story) {
          activeStory = json.story;
          await loadDrafts();
          // i18n-ignore: O.L.I.V. story draft approved toast
          showOlivHudToast(doc, '4D STORY DRAFT APPROVED', {
            durationMs: 2400,
            tone: 'cyan',
          });
        }
      }
    } catch {
      /* non-fatal */
    }
    renderDrawer();
    return activeStory;
  };

  const downloadPacketFallback = () => {
    if (!activeStory) return false;
    const baseName = activeStory.id.replace(/[^a-zA-Z0-9_-]/g, '_');
    const jsonOk = triggerBlobDownload(
      doc,
      targetWindow,
      `${baseName}.oliv-story.json`,
      JSON.stringify(activeStory, null, 2),
      'application/json',
    );
    const czmlOk = triggerBlobDownload(
      doc,
      targetWindow,
      `${baseName}.czml`,
      JSON.stringify(activeStory.czml || [], null, 2),
      'application/json',
    );
    lastExportStatus =
      jsonOk || czmlOk
        ? `Exported ${baseName}.oliv-story.json + .czml packet`
        : 'Packet ready (download skipped in headless environment)';
    renderDrawer();
    return jsonOk || czmlOk;
  };

  /**
   * Governor-safe `60fps` WebGL `canvas.captureStream(60)` `MediaRecorder`
   * export (`16:9` or `9:16`), acquiring `holdContinuousRender` ONLY during
   * active recording and ALWAYS releasing in `finally`/`onstop`.
   */
  const exportVideo60Fps = async ({ durationMs = 2000 } = {}) => {
    if (exporting) return { ok: false, mode: 'BUSY' };
    exporting = true;
    lastExportStatus = `Preparing ${aspectRatio} 60fps capture...`;
    renderDrawer();

    const canvas =
      doc.querySelector?.('#cesium-container canvas') ||
      doc.querySelector?.('canvas');
    const hasCapture =
      canvas &&
      typeof canvas.captureStream === 'function' &&
      typeof targetWindow.MediaRecorder === 'function';

    if (!hasCapture) {
      exporting = false;
      downloadPacketFallback();
      return {
        ok: true,
        mode: 'PACKET_FALLBACK',
        aspectRatio,
        holdReleased: true,
      };
    }

    let released = false;
    const safeRelease = () => {
      if (released) return;
      released = true;
      releaseContinuousRender(EXPORT_HOLD_OWNER);
    };

    try {
      // Acquire 60fps continuous render hold strictly during active recording
      holdContinuousRender(EXPORT_HOLD_OWNER, { updateFps: 60 });

      let stream = null;
      try {
        stream = canvas.captureStream(60);
      } catch {
        safeRelease();
        exporting = false;
        downloadPacketFallback();
        return {
          ok: true,
          mode: 'CORS_PACKET_FALLBACK',
          aspectRatio,
          holdReleased: true,
        };
      }
      const mimeCandidates = [
        'video/webm;codecs=vp9',
        'video/webm;codecs=vp8',
        'video/webm',
        'video/mp4',
      ];
      const mimeType =
        mimeCandidates.find((m) =>
          targetWindow.MediaRecorder.isTypeSupported?.(m),
        ) || '';

      const chunks = [];
      const recorder = mimeType
        ? new targetWindow.MediaRecorder(stream, { mimeType })
        : new targetWindow.MediaRecorder(stream);

      const recordedBlob = await new Promise((resolve, reject) => {
        recorder.ondataavailable = (ev) => {
          if (ev?.data && ev.data.size > 0) chunks.push(ev.data);
        };
        recorder.onerror = (err) => {
          safeRelease();
          reject(err);
        };
        recorder.onstop = () => {
          safeRelease();
          for (const track of stream.getTracks?.() || []) {
            track.stop?.();
          }
          resolve(
            new Blob(chunks, {
              type: mimeType || 'video/webm',
            }),
          );
        };
        recorder.start();
        const stopTimer = setTimeout(
          () => {
            if (recorder.state !== 'inactive') {
              recorder.stop();
            }
          },
          Math.max(250, Math.min(15_000, Number(durationMs) || 2000)),
        );
        stopTimer?.unref?.();
      });

      const ext = (mimeType || '').includes('mp4') ? 'mp4' : 'webm';
      const filename = `oliv-4d-story-${aspectRatio.replace(':', 'x')}-60fps.${ext}`;
      triggerBlobDownload(
        doc,
        targetWindow,
        filename,
        recordedBlob,
        mimeType || 'video/webm',
      );
      lastExportStatus = `Exported ${aspectRatio} 60fps (${recordedBlob.size} B) · governor released`;
      return {
        ok: true,
        mode: 'MEDIA_RECORDER_60FPS',
        aspectRatio,
        mimeType: mimeType || 'video/webm',
        bytes: recordedBlob.size,
        holdReleased: released,
      };
    } catch {
      downloadPacketFallback();
      return {
        ok: true,
        mode: 'PACKET_FALLBACK_ON_ERROR',
        aspectRatio,
        holdReleased: true,
      };
    } finally {
      safeRelease();
      exporting = false;
      renderDrawer();
    }
  };

  const ensureDrawerDom = () => {
    if (!doc.body) return null;
    ensureStyles();
    let root = doc.getElementById(DRAWER_ID);
    if (root) return root;
    root = createOlivNode(doc, 'section', {
      id: DRAWER_ID,
      hidden: true,
    });
    root.setAttribute('role', 'dialog');
    root.setAttribute(
      'aria-label',
      '4D Black-Box Story Freeze and Video Export', // i18n-ignore: O.L.I.V. 4D Black-Box Stories drawer aria-label
    );
    doc.body.appendChild(root);
    return root;
  };

  const renderDrawer = () => {
    const root = doc.getElementById(DRAWER_ID);
    if (!root || root.hidden) return;
    root.replaceChildren();

    const head = createOlivNode(doc, 'div', { className: 'oss4-head' });
    const titleWrap = createOlivNode(doc, 'div');
    titleWrap.appendChild(
      createOlivNode(doc, 'div', {
        className: 'oss4-kicker',
        // i18n-ignore: O.L.I.V. 4D Stories kicker
        textContent:
          'PHASE 3B.3 · T-30M..T+60M BLACK-BOX · 60FPS GOVERNOR-SAFE',
      }),
    );
    titleWrap.appendChild(
      createOlivNode(doc, 'h3', {
        className: 'oss4-title',
        // i18n-ignore: O.L.I.V. 4D Stories title
        textContent: '4D Black-Box Stories & 3D Triangulation',
      }),
    );
    const headActions = createOlivNode(doc, 'div', { className: 'oss4-row' });
    const guideBtn = createOlivNode(doc, 'button', {
      id: 'oliv-story-guide-btn',
      type: 'button',
      className: 'oss4-btn',
      // i18n-ignore: O.L.I.V. quick guide button
      textContent: '? Guide',
    });
    guideBtn.addEventListener('click', () => {
      void targetWindow.olivQuickGuide?.open?.('blackbox');
    });
    const closeBtn = createOlivNode(doc, 'button', {
      id: 'oliv-story-close',
      type: 'button',
      className: 'oss4-btn',
      // i18n-ignore: O.L.I.V. close button
      textContent: 'Close',
    });
    closeBtn.addEventListener('click', () => close());
    headActions.append(guideBtn, closeBtn);
    head.append(titleWrap, headActions);
    root.appendChild(head);

    const body = createOlivNode(doc, 'div', { className: 'oss4-body' });

    // Primary Actions Row
    const actionRow = createOlivNode(doc, 'div', { className: 'oss4-row' });
    const freezeBtn = createOlivNode(doc, 'button', {
      id: 'oliv-story-freeze-btn',
      type: 'button',
      className: 'oss4-btn oss4-btn-gold',
      // i18n-ignore: O.L.I.V. freeze 4D black-box story button
      textContent: 'Freeze 4D Black-Box Story Here',
    });
    freezeBtn.addEventListener('click', () => {
      void freezeHere();
    });

    const triBtn = createOlivNode(doc, 'button', {
      id: 'oliv-story-triangulate-btn',
      type: 'button',
      className: 'oss4-btn',
      // i18n-ignore: O.L.I.V. 3D camera ray triangulation button
      textContent: '3D Multi-Camera Triangulate',
    });
    triBtn.addEventListener('click', () => {
      void runTriangulation();
    });

    const clear3dBtn = createOlivNode(doc, 'button', {
      id: 'oliv-story-clear-3d',
      type: 'button',
      className: 'oss4-btn',
      // i18n-ignore: O.L.I.V. clear 3D wavefront overlays button
      textContent: 'Clear 3D Rings',
    });
    clear3dBtn.addEventListener('click', () => {
      targetWindow.__olivRenderBridge?.clearStoryBlackBoxOverlays?.();
    });

    actionRow.append(freezeBtn, triBtn, clear3dBtn);
    body.appendChild(actionRow);

    // Master-Clock Wavefront Scrubber Card
    const scrubCard = createOlivNode(doc, 'div', { className: 'oss4-card' });
    scrubCard.appendChild(
      createOlivNode(doc, 'div', {
        className: 'oss4-label',
        // i18n-ignore: O.L.I.V. master clock scrub readout
        textContent: `MASTER CLOCK SCRUB: T${scrubOffsetMin >= 0 ? '+' : ''}${scrubOffsetMin} MIN (WINDOW T-30M .. T+60M)`,
      }),
    );
    const slider = createOlivNode(doc, 'input', {
      id: 'oliv-story-clock-slider',
      type: 'range',
      className: 'oss4-slider',
      min: '-30',
      max: '60',
      step: '1',
      value: String(scrubOffsetMin),
    });
    slider.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    slider.addEventListener('input', () => {
      scrubOffsetMin = Number(slider.value) || 0;
      sync3DStoryOverlays();
      const lbl = scrubCard.querySelector('.oss4-label');
      if (lbl) {
        // i18n-ignore: O.L.I.V. master clock scrub live label
        lbl.textContent = `MASTER CLOCK SCRUB: T${scrubOffsetMin >= 0 ? '+' : ''}${scrubOffsetMin} MIN (WINDOW T-30M .. T+60M)`;
      }
    });
    scrubCard.appendChild(slider);
    body.appendChild(scrubCard);

    // Active Black-Box Story Packet & Caption Approval Card
    if (activeStory) {
      const storyCard = createOlivNode(doc, 'div', {
        id: 'oliv-story-active-card',
        className: 'oss4-card',
      });
      storyCard.appendChild(
        createOlivNode(doc, 'div', {
          className: 'oss4-label',
          // i18n-ignore: O.L.I.V. active story status header
          textContent: `ACTIVE PACKET [${activeStory.status}] · ${activeStory.title}`,
        }),
      );
      const badgeRow = createOlivNode(doc, 'div', { className: 'oss4-row' });
      for (const b of activeStory.provenanceBadges || []) {
        badgeRow.appendChild(
          createOlivNode(doc, 'span', {
            className: 'oss4-badge',
            textContent: b,
          }),
        );
      }
      storyCard.appendChild(badgeRow);
      storyCard.appendChild(
        createOlivNode(doc, 'div', {
          // i18n-ignore: O.L.I.V. wavefront ring summary
          textContent: `Rings: ${(activeStory.wavefrontRings || []).map((r) => `${r.kind} (${r.radiusKm} km)`).join(' · ')}`,
        }),
      );
      if (activeStory.tsunamiStatus?.displayText) {
        storyCard.appendChild(
          createOlivNode(doc, 'div', {
            id: 'oliv-story-tsunami-status',
            style: 'color:#94a3b8;font-size:10px;margin-top:2px;',
            // i18n-ignore: O.L.I.V. inland tsunami applicability status
            textContent: activeStory.tsunamiStatus.displayText,
          }),
        );
      }

      const capInput = createOlivNode(doc, 'input', {
        id: 'oliv-story-caption-input',
        type: 'text',
        className: 'oss4-input',
        value: captionDraftText,
      });
      capInput.style.marginTop = '6px';
      capInput.addEventListener('input', () => {
        captionDraftText = capInput.value;
      });
      storyCard.appendChild(capInput);

      const approveRow = createOlivNode(doc, 'div', { className: 'oss4-row' });
      approveRow.style.marginTop = '6px';
      const approveBtn = createOlivNode(doc, 'button', {
        id: 'oliv-story-approve-btn',
        type: 'button',
        className: 'oss4-btn oss4-btn-gold',
        // i18n-ignore: O.L.I.V. approve draft button
        textContent:
          activeStory.status === 'APPROVED' ? 'Approved' : 'Approve Draft',
      });
      approveBtn.addEventListener('click', () => {
        void approveActiveDraft();
      });
      const dlPacketBtn = createOlivNode(doc, 'button', {
        id: 'oliv-story-download-packet',
        type: 'button',
        className: 'oss4-btn',
        // i18n-ignore: O.L.I.V. download story packet button
        textContent: 'Download .oliv-story.json + .czml',
      });
      dlPacketBtn.addEventListener('click', () => downloadPacketFallback());
      approveRow.append(approveBtn, dlPacketBtn);
      storyCard.appendChild(approveRow);
      body.appendChild(storyCard);
    }

    // 3D Multi-Camera Triangulation Readout
    if (lastTriangulation?.ok) {
      const triCard = createOlivNode(doc, 'div', {
        id: 'oliv-story-triangulation-card',
        className: 'oss4-card',
      });
      triCard.appendChild(
        createOlivNode(doc, 'div', {
          className: 'oss4-label',
          // i18n-ignore: O.L.I.V. 3D bearing triangulation header
          textContent: `3D MULTI-CAMERA BEARING TRIANGULATION (${lastTriangulation.rayCount} RAYS)`,
        }),
      );
      triCard.appendChild(
        createOlivNode(doc, 'div', {
          // i18n-ignore: O.L.I.V. 3D bearing triangulation coordinates
          textContent: `Fix: (${lastTriangulation.target.lat}, ${lastTriangulation.target.lon}) · Alt ${Math.round(lastTriangulation.target.altM)} m · RMS Miss ${lastTriangulation.residualMissMeters} m`,
        }),
      );
      body.appendChild(triCard);
    }

    // Governor-Safe 60fps Video Export Card
    const expCard = createOlivNode(doc, 'div', { className: 'oss4-card' });
    expCard.appendChild(
      createOlivNode(doc, 'div', {
        className: 'oss4-label',
        // i18n-ignore: O.L.I.V. 60fps export header
        textContent: 'GOVERNOR-SAFE 60FPS WEBGL VIDEO EXPORT (CAPTURE STREAM)',
      }),
    );
    const ratioRow = createOlivNode(doc, 'div', { className: 'oss4-row' });
    for (const ratio of ['16:9', '9:16']) {
      const btn = createOlivNode(doc, 'button', {
        type: 'button',
        className: 'oss4-btn',
        textContent: ratio,
      });
      btn.setAttribute('aria-pressed', String(aspectRatio === ratio));
      btn.addEventListener('click', () => {
        aspectRatio = ratio;
        renderDrawer();
      });
      ratioRow.appendChild(btn);
    }
    const expBtn = createOlivNode(doc, 'button', {
      id: 'oliv-story-export-video-btn',
      type: 'button',
      className: 'oss4-btn oss4-btn-gold',
      // i18n-ignore: O.L.I.V. export 60fps video button
      textContent: exporting
        ? 'Recording 60fps...'
        : `Export ${aspectRatio} 60fps Video`,
    });
    expBtn.addEventListener('click', () => {
      void exportVideo60Fps();
    });
    ratioRow.appendChild(expBtn);
    expCard.appendChild(ratioRow);
    if (lastExportStatus) {
      expCard.appendChild(
        createOlivNode(doc, 'div', {
          id: 'oliv-story-export-status',
          textContent: lastExportStatus,
        }),
      );
    }
    body.appendChild(expCard);

    // Pending Drafts Queue
    const queueCard = createOlivNode(doc, 'div', { className: 'oss4-card' });
    queueCard.appendChild(
      createOlivNode(doc, 'div', {
        className: 'oss4-label',
        // i18n-ignore: O.L.I.V. pending drafts header
        textContent: `STORY DRAFTS QUEUE (${drafts.length})`,
      }),
    );
    if (drafts.length === 0) {
      queueCard.appendChild(
        createOlivNode(doc, 'div', {
          // i18n-ignore: O.L.I.V. empty drafts notice
          textContent:
            'No frozen 4D packets yet. Tap Freeze 4D Black-Box Story Here.',
        }),
      );
    } else {
      for (const d of drafts.slice(0, 5)) {
        queueCard.appendChild(
          createOlivNode(doc, 'div', {
            // i18n-ignore: O.L.I.V. draft list row
            textContent: `[${d.status}] ${d.title} (${d.wavefrontCount} rings)`,
          }),
        );
      }
    }
    body.appendChild(queueCard);

    root.appendChild(body);
  };

  const open = async () => {
    targetWindow.__olivCloseCompetingDrawers?.(DRAWER_ID);
    const root = ensureDrawerDom();
    if (!root) return;
    isOpen = true;
    root.hidden = false;
    renderDrawer();
    await loadDrafts();
  };

  const close = () => {
    isOpen = false;
    const root = doc.getElementById(DRAWER_ID);
    if (root) root.hidden = true;
  };

  const toggle = async () => {
    if (isOpen) close();
    else await open();
  };

  const onKeyDown = (ev) => {
    if (isOpen && ev.key === 'Escape') close();
  };
  targetWindow.addEventListener?.('keydown', onKeyDown);

  const controller = {
    open,
    close,
    toggle,
    isOpen: () => isOpen,
    freezeHere,
    runTriangulation,
    approveActiveDraft,
    loadDrafts,
    exportVideo60Fps,
    downloadPacketFallback,
    getState() {
      return {
        isOpen,
        aspectRatio,
        scrubOffsetMin,
        exporting,
        activeStory,
        draftsCount: drafts.length,
        lastTriangulation,
        lastExportStatus,
      };
    },
    disconnect() {
      if (disposed) return;
      disposed = true;
      releaseContinuousRender(EXPORT_HOLD_OWNER);
      close();
      targetWindow.__olivRenderBridge?.clearStoryBlackBoxOverlays?.();
      targetWindow.removeEventListener?.('keydown', onKeyDown);
      doc.getElementById(DRAWER_ID)?.remove?.();
      doc.getElementById(STYLE_ID)?.remove?.();
      delete targetWindow[STORY_STUDIO_SYMBOL];
      if (targetWindow.olivStoryStudio === controller) {
        delete targetWindow.olivStoryStudio;
      }
    },
  };

  targetWindow[STORY_STUDIO_SYMBOL] = controller;
  targetWindow.olivStoryStudio = controller;
  return controller;
}
