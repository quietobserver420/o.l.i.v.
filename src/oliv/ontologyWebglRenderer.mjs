/**
 * Phase 3B.3 — Self-Hosted WebGL2 GLSL + HiDPI Canvas2D Constellation Renderer
 * (`src/oliv/ontologyWebglRenderer.mjs`).
 *
 * Pure browser ES module:
 *  - ZERO `node:*`, ZERO `server/*`, ZERO `cesium`, ZERO static `*.json` imports.
 *  - Renders ontology edges (`gl.LINES`) and radial anti-aliased SDF nodes/halos
 *    (`gl.POINTS`) via WebGL2 GLSL ES 3.00 shaders paired with a crisp HiDPI 2D
 *    overlay canvas for screen-space decluttered labels.
 *  - Automatically falls back to pure HiDPI Canvas2D rendering when WebGL2 is
 *    unavailable or under software rasterizers without losing any interaction.
 *  - Enforces strict `0` idle `requestAnimationFrame` loops: layout settle runs
 *    for at most `20` frames (`<= 360 ms`) and halts completely once settled,
 *    redrawing strictly on user pan/zoom/tap/filter/resize events.
 */

const VERT_EDGE_SRC = `#version 300 es
precision mediump float;
in vec2 a_pos;
in vec4 a_color;
uniform vec2 u_resolution;
uniform vec2 u_pan;
uniform float u_zoom;
out vec4 v_color;
void main() {
  vec2 center = u_resolution * 0.5 + u_pan;
  float scale = min(u_resolution.x, u_resolution.y) * 0.5 * u_zoom;
  vec2 px = center + a_pos * scale;
  vec2 clip = (px / u_resolution) * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  v_color = a_color;
}
`;

const FRAG_EDGE_SRC = `#version 300 es
precision mediump float;
in vec4 v_color;
out vec4 outColor;
void main() {
  outColor = v_color;
}
`;

const VERT_NODE_SRC = `#version 300 es
precision mediump float;
in vec2 a_pos;
in vec4 a_color;
in float a_size;
in float a_flags;
uniform vec2 u_resolution;
uniform vec2 u_pan;
uniform float u_zoom;
uniform float u_dpr;
out vec4 v_color;
out float v_flags;
void main() {
  vec2 center = u_resolution * 0.5 + u_pan;
  float scale = min(u_resolution.x, u_resolution.y) * 0.5 * u_zoom;
  vec2 px = center + a_pos * scale;
  vec2 clip = (px / u_resolution) * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  gl_PointSize = a_size * u_dpr;
  v_color = a_color;
  v_flags = a_flags;
}
`;

const FRAG_NODE_SRC = `#version 300 es
precision mediump float;
in vec4 v_color;
in float v_flags;
out vec4 outColor;
void main() {
  vec2 d = gl_PointCoord - vec2(0.5);
  float r = length(d);
  if (r > 0.5) discard;
  float isHighlighted = step(0.5, v_flags);
  float outerHalo = smoothstep(0.5, 0.24, r) * (0.28 + 0.32 * isHighlighted);
  float ring = smoothstep(0.32, 0.28, r) * (1.0 - smoothstep(0.24, 0.20, r));
  float core = smoothstep(0.22, 0.17, r);
  vec3 baseCol = v_color.rgb;
  vec3 coreCol = mix(baseCol, vec3(0.98, 0.99, 1.0), 0.35 + 0.35 * isHighlighted);
  vec3 col = baseCol * outerHalo + baseCol * ring * 0.95 + coreCol * core;
  float alpha = clamp(outerHalo + ring * 0.92 + core * 0.98, 0.0, 1.0) * v_color.a;
  outColor = vec4(col, alpha);
}
`;

function hexToRgbaArray(hex, alpha = 1.0) {
  const clean = String(hex || '#00E5FF').replace(/^#/, '');
  const full =
    clean.length === 3
      ? `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
      : clean.padEnd(6, '0').slice(0, 6);
  const num = Number.parseInt(full, 16);
  if (!Number.isFinite(num)) return [0, 0.9, 1, alpha];
  return [
    ((num >> 16) & 255) / 255,
    ((num >> 8) & 255) / 255,
    (num & 255) / 255,
    alpha,
  ];
}

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function linkProgram(gl, vertSrc, fragSrc) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }
  const prog = gl.createProgram();
  if (!prog) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

/**
 * Create a self-hosted WebGL2 + HiDPI Canvas2D Object Ontology Constellation
 * viewport bound to `containerEl`.
 */
export function createOntologyConstellationRenderer(
  containerEl,
  {
    targetWindow = globalThis,
    onSelectNode = null,
    onBackgroundClick = null,
  } = {},
) {
  const doc = containerEl?.ownerDocument || targetWindow?.document;
  if (!containerEl || !doc) {
    return {
      setGraphData() {},
      setVisibleClasses() {},
      setSelectedNode() {},
      setHighlightedPath() {},
      resetView() {},
      resize() {},
      renderOnce() {},
      hitTest() {
        return null;
      },
      getStats() {
        return { renderBackend: 'none', isAnimating: false };
      },
      dispose() {},
    };
  }

  containerEl.textContent = '';
  containerEl.style.position = 'relative';
  containerEl.style.overflow = 'hidden';
  containerEl.style.touchAction = 'none';
  containerEl.style.userSelect = 'none';

  const glCanvas = doc.createElement('canvas');
  glCanvas.className = 'oliv-onto-gl-canvas';
  glCanvas.style.cssText =
    'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;';
  const labelCanvas = doc.createElement('canvas');
  labelCanvas.className = 'oliv-onto-label-canvas';
  labelCanvas.style.cssText =
    'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;';
  containerEl.append(glCanvas, labelCanvas);

  let gl = null;
  let edgeProg = null;
  let nodeProg = null;
  let edgeBuf = null;
  let nodeBuf = null;
  let renderBackend = 'canvas2d';

  try {
    const candidate = glCanvas.getContext('webgl2', {
      alpha: true,
      antialias: true,
      depth: false,
      stencil: false,
      powerPreference: 'default',
      preserveDrawingBuffer: false,
    });
    if (candidate) {
      const ep = linkProgram(candidate, VERT_EDGE_SRC, FRAG_EDGE_SRC);
      const np = linkProgram(candidate, VERT_NODE_SRC, FRAG_NODE_SRC);
      if (ep && np) {
        gl = candidate;
        edgeProg = ep;
        nodeProg = np;
        edgeBuf = gl.createBuffer();
        nodeBuf = gl.createBuffer();
        renderBackend = 'webgl2';
      }
    }
  } catch {
    gl = null;
    renderBackend = 'canvas2d';
  }

  if (!gl) {
    glCanvas.style.display = 'none';
  }
  const ctx2d = labelCanvas.getContext('2d');

  let width = 320;
  let height = 240;
  let dpr = 1;
  let zoom = 1.0;
  let panX = 0;
  let panY = 0;

  let nodesList = [];
  let edgesList = [];
  let nodeByKey = new Map();
  let visibleClasses = null;
  let selectedKey = null;
  let highlightedNodeKeys = new Set();
  let highlightedEdgeKeys = new Set();

  // Bounded settle animation (<= 18 frames / <= 300 ms, ZERO idle rAF!)
  const MAX_SETTLE_FRAMES = 18;
  const MAX_SETTLE_MS = 300;
  let settleProgress = 1.0;
  let settleFrames = 0;
  let settleStartMs = 0;
  let rafId = null;
  let settleSafetyTimer = null;
  let isAnimating = false;
  let disposed = false;
  let lastDrawnLabelBoxes = [];
  let lastLabelOverlapCount = 0;
  let lastNodeSpanRatio = 0;

  const stopAnimation = () => {
    if (
      rafId !== null &&
      typeof targetWindow.cancelAnimationFrame === 'function'
    ) {
      targetWindow.cancelAnimationFrame(rafId);
    }
    if (settleSafetyTimer !== null) {
      clearTimeout(settleSafetyTimer);
      settleSafetyTimer = null;
    }
    rafId = null;
    isAnimating = false;
  };

  const syncCanvasDimensions = () => {
    const rect = containerEl.getBoundingClientRect?.() || {
      width: containerEl.clientWidth || 320,
      height: containerEl.clientHeight || 240,
    };
    const nextW = Math.max(180, Math.round(rect.width || 320));
    const nextH = Math.max(160, Math.round(rect.height || 240));
    const nextDpr = Math.min(
      2,
      Math.max(1, Number(targetWindow.devicePixelRatio) || 1),
    );
    if (
      nextW === width &&
      nextH === height &&
      nextDpr === dpr &&
      labelCanvas.width === Math.round(nextW * nextDpr)
    ) {
      return;
    }
    width = nextW;
    height = nextH;
    dpr = nextDpr;
    const pw = Math.round(width * dpr);
    const ph = Math.round(height * dpr);
    if (gl) {
      glCanvas.width = pw;
      glCanvas.height = ph;
      gl.viewport(0, 0, pw, ph);
    }
    labelCanvas.width = pw;
    labelCanvas.height = ph;
  };

  const nodeDisplayCoords = (node) => {
    const t = settleProgress;
    const ease = 1 - Math.pow(1 - t, 3);
    const factor = node.isAnchor ? 1.0 : 0.32 + 0.68 * ease;
    return {
      x: (Number(node.x) || 0) * factor,
      y: (Number(node.y) || 0) * factor,
    };
  };

  const worldToScreen = (wx, wy) => {
    const scale = Math.min(width, height) * 0.5 * zoom;
    return {
      x: width * 0.5 + panX + wx * scale,
      y: height * 0.5 + panY + wy * scale,
    };
  };

  const isNodeVisible = (node) => {
    if (!node) return false;
    if (!visibleClasses) return true;
    return visibleClasses.has(node.nodeClass);
  };

  const renderWebGlLayer = (visibleNodes, visibleNodeSet) => {
    if (!gl || !edgeProg || !nodeProg) return false;
    try {
      gl.viewport(0, 0, glCanvas.width, glCanvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

      // 1. Edges (pos.x, pos.y, r, g, b, a) = 6 floats per vertex
      const edgeVerts = [];
      for (let i = 0; i < edgesList.length; i += 1) {
        const e = edgesList[i];
        if (!visibleNodeSet.has(e.source) || !visibleNodeSet.has(e.target)) {
          continue;
        }
        const ns = nodeByKey.get(e.source);
        const nt = nodeByKey.get(e.target);
        if (!ns || !nt) continue;
        const ps = nodeDisplayCoords(ns);
        const pt = nodeDisplayCoords(nt);
        const isPath = highlightedEdgeKeys.has(e.key);
        const isSelIncident =
          selectedKey && (e.source === selectedKey || e.target === selectedKey);
        let rgba;
        if (isPath) {
          rgba = [0.98, 0.8, 0.08, 0.96];
        } else if (isSelIncident) {
          rgba = hexToRgbaArray(nt.color || '#00E5FF', 0.72);
        } else {
          rgba = [0.38, 0.56, 0.76, highlightedEdgeKeys.size > 0 ? 0.14 : 0.28];
        }
        edgeVerts.push(
          ps.x,
          ps.y,
          rgba[0],
          rgba[1],
          rgba[2],
          rgba[3],
          pt.x,
          pt.y,
          rgba[0],
          rgba[1],
          rgba[2],
          rgba[3],
        );
      }

      if (edgeVerts.length > 0) {
        const data = new Float32Array(edgeVerts);
        gl.useProgram(edgeProg);
        gl.bindBuffer(gl.ARRAY_BUFFER, edgeBuf);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
        const stride = 6 * 4;
        const locPos = gl.getAttribLocation(edgeProg, 'a_pos');
        const locCol = gl.getAttribLocation(edgeProg, 'a_color');
        gl.enableVertexAttribArray(locPos);
        gl.vertexAttribPointer(locPos, 2, gl.FLOAT, false, stride, 0);
        gl.enableVertexAttribArray(locCol);
        gl.vertexAttribPointer(locCol, 4, gl.FLOAT, false, stride, 2 * 4);
        gl.uniform2f(
          gl.getUniformLocation(edgeProg, 'u_resolution'),
          width,
          height,
        );
        gl.uniform2f(gl.getUniformLocation(edgeProg, 'u_pan'), panX, panY);
        gl.uniform1f(gl.getUniformLocation(edgeProg, 'u_zoom'), zoom);
        gl.drawArrays(gl.LINES, 0, edgeVerts.length / 6);
      }

      // 2. Nodes (pos.x, pos.y, r, g, b, a, size, flags) = 8 floats per vertex
      const nodeVerts = [];
      for (let i = 0; i < visibleNodes.length; i += 1) {
        const n = visibleNodes[i];
        const p = nodeDisplayCoords(n);
        const isSel = n.key === selectedKey;
        const isPath = highlightedNodeKeys.has(n.key);
        const baseAlpha =
          highlightedNodeKeys.size > 0 && !isPath && !isSel ? 0.42 : 0.96;
        const rgba = isPath
          ? [0.98, 0.8, 0.08, 0.98]
          : hexToRgbaArray(n.color || '#00E5FF', baseAlpha);
        const baseSize = n.isAnchor ? 30 : isSel ? 28 : isPath ? 24 : 18;
        const flags = isSel || isPath || n.isAnchor ? 1.0 : 0.0;
        nodeVerts.push(
          p.x,
          p.y,
          rgba[0],
          rgba[1],
          rgba[2],
          rgba[3],
          baseSize,
          flags,
        );
      }

      if (nodeVerts.length > 0) {
        const data = new Float32Array(nodeVerts);
        gl.useProgram(nodeProg);
        gl.bindBuffer(gl.ARRAY_BUFFER, nodeBuf);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
        const stride = 8 * 4;
        const locPos = gl.getAttribLocation(nodeProg, 'a_pos');
        const locCol = gl.getAttribLocation(nodeProg, 'a_color');
        const locSize = gl.getAttribLocation(nodeProg, 'a_size');
        const locFlags = gl.getAttribLocation(nodeProg, 'a_flags');
        gl.enableVertexAttribArray(locPos);
        gl.vertexAttribPointer(locPos, 2, gl.FLOAT, false, stride, 0);
        gl.enableVertexAttribArray(locCol);
        gl.vertexAttribPointer(locCol, 4, gl.FLOAT, false, stride, 2 * 4);
        gl.enableVertexAttribArray(locSize);
        gl.vertexAttribPointer(locSize, 1, gl.FLOAT, false, stride, 6 * 4);
        gl.enableVertexAttribArray(locFlags);
        gl.vertexAttribPointer(locFlags, 1, gl.FLOAT, false, stride, 7 * 4);
        gl.uniform2f(
          gl.getUniformLocation(nodeProg, 'u_resolution'),
          width,
          height,
        );
        gl.uniform2f(gl.getUniformLocation(nodeProg, 'u_pan'), panX, panY);
        gl.uniform1f(gl.getUniformLocation(nodeProg, 'u_zoom'), zoom);
        gl.uniform1f(gl.getUniformLocation(nodeProg, 'u_dpr'), dpr);
        gl.drawArrays(gl.POINTS, 0, visibleNodes.length);
      }
      return true;
    } catch {
      return false;
    }
  };

  const renderOnce = () => {
    if (disposed) return;
    syncCanvasDimensions();
    if (!ctx2d) return;

    const visibleNodes = [];
    const visibleNodeSet = new Set();
    for (let i = 0; i < nodesList.length; i += 1) {
      const n = nodesList[i];
      if (isNodeVisible(n)) {
        visibleNodes.push(n);
        visibleNodeSet.add(n.key);
      }
    }

    const webglOk =
      renderBackend === 'webgl2'
        ? renderWebGlLayer(visibleNodes, visibleNodeSet)
        : false;

    ctx2d.save();
    ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx2d.clearRect(0, 0, width, height);

    // Subtle concentric orbital guide rings matching 0.28 / 0.55 / 0.80 constellation tiers
    const cx = width * 0.5 + panX;
    const cy = height * 0.5 + panY;
    const scale = Math.min(width, height) * 0.46 * zoom;
    ctx2d.strokeStyle = 'rgba(0, 229, 255, 0.08)';
    ctx2d.lineWidth = 1;
    for (const rFrac of [0.28, 0.55, 0.8]) {
      ctx2d.beginPath();
      ctx2d.arc(cx, cy, rFrac * scale, 0, Math.PI * 2);
      ctx2d.stroke();
    }

    // Track projected constellation span across viewport min-dimension
    let minScrX = Infinity;
    let maxScrX = -Infinity;
    let minScrY = Infinity;
    let maxScrY = -Infinity;
    for (let i = 0; i < visibleNodes.length; i += 1) {
      const dc = nodeDisplayCoords(visibleNodes[i]);
      const sp = worldToScreen(dc.x, dc.y);
      if (sp.x < minScrX) minScrX = sp.x;
      if (sp.x > maxScrX) maxScrX = sp.x;
      if (sp.y < minScrY) minScrY = sp.y;
      if (sp.y > maxScrY) maxScrY = sp.y;
    }
    const minDim = Math.max(1, Math.min(width, height));
    lastNodeSpanRatio =
      visibleNodes.length >= 2 && Number.isFinite(minScrX)
        ? Math.round(
            (Math.max(maxScrX - minScrX, maxScrY - minScrY) / minDim) * 1000,
          ) / 1000
        : 0;

    // Canvas2D fallback draws crisp edges & glowing nodes when WebGL2 is inactive
    if (!webglOk) {
      for (let i = 0; i < edgesList.length; i += 1) {
        const e = edgesList[i];
        if (!visibleNodeSet.has(e.source) || !visibleNodeSet.has(e.target)) {
          continue;
        }
        const ns = nodeByKey.get(e.source);
        const nt = nodeByKey.get(e.target);
        if (!ns || !nt) continue;
        const ps = worldToScreen(
          nodeDisplayCoords(ns).x,
          nodeDisplayCoords(ns).y,
        );
        const pt = worldToScreen(
          nodeDisplayCoords(nt).x,
          nodeDisplayCoords(nt).y,
        );
        const isPath = highlightedEdgeKeys.has(e.key);
        const isSelIncident =
          selectedKey && (e.source === selectedKey || e.target === selectedKey);
        ctx2d.beginPath();
        ctx2d.moveTo(ps.x, ps.y);
        ctx2d.lineTo(pt.x, pt.y);
        ctx2d.strokeStyle = isPath
          ? 'rgba(250, 204, 21, 0.96)'
          : isSelIncident
            ? 'rgba(0, 229, 255, 0.68)'
            : highlightedEdgeKeys.size > 0
              ? 'rgba(148, 163, 184, 0.14)'
              : 'rgba(148, 163, 184, 0.28)';
        ctx2d.lineWidth = isPath ? 2.6 : isSelIncident ? 1.5 : 1.0;
        ctx2d.stroke();
      }

      for (let i = 0; i < visibleNodes.length; i += 1) {
        const n = visibleNodes[i];
        const dc = nodeDisplayCoords(n);
        const sp = worldToScreen(dc.x, dc.y);
        const isSel = n.key === selectedKey;
        const isPath = highlightedNodeKeys.has(n.key);
        const rad = n.isAnchor ? 8.5 : isSel ? 7.5 : isPath ? 6.5 : 4.8;
        const col = isPath ? '#FACC15' : n.color || '#00E5FF';

        // Halo
        ctx2d.beginPath();
        ctx2d.arc(sp.x, sp.y, rad * 1.85, 0, Math.PI * 2);
        ctx2d.fillStyle = isPath
          ? 'rgba(250, 204, 21, 0.25)'
          : 'rgba(0, 229, 255, 0.14)';
        ctx2d.fill();

        // Core
        ctx2d.beginPath();
        ctx2d.arc(sp.x, sp.y, rad, 0, Math.PI * 2);
        ctx2d.fillStyle = col;
        ctx2d.fill();
        ctx2d.lineWidth = isSel || n.isAnchor ? 2 : 1;
        ctx2d.strokeStyle = isSel ? '#FFFFFF' : '#080C14';
        ctx2d.stroke();
      }
    } else {
      // Crisp 2D selection + shortest-path ring accent over WebGL2 points
      for (let i = 0; i < visibleNodes.length; i += 1) {
        const n = visibleNodes[i];
        if (
          n.key !== selectedKey &&
          !highlightedNodeKeys.has(n.key) &&
          !n.isAnchor
        ) {
          continue;
        }
        const dc = nodeDisplayCoords(n);
        const sp = worldToScreen(dc.x, dc.y);
        ctx2d.beginPath();
        ctx2d.arc(
          sp.x,
          sp.y,
          n.key === selectedKey ? 11.5 : 9.5,
          0,
          Math.PI * 2,
        );
        ctx2d.strokeStyle =
          n.key === selectedKey
            ? '#FFFFFF'
            : highlightedNodeKeys.has(n.key)
              ? '#FACC15'
              : 'rgba(0, 229, 255, 0.72)';
        ctx2d.lineWidth = n.key === selectedKey ? 1.8 : 1.25;
        ctx2d.stroke();
      }
    }

    // Screen-space decluttered monospace labels:
    // Priority order: Selected Node -> Primary Anchor -> Shortest-Path endpoints -> Highest centrality.
    // Runs strict 2D bounding-box non-overlap pass (with multi-slot fallback for priority labels
    // and strict suppression for colliding unselected labels while keeping every node dot clickable).
    const prioritized = [...visibleNodes].sort((a, b) => {
      const score = (n) =>
        (n.key === selectedKey ? 1200 : 0) +
        (n.isAnchor ? 1000 : 0) +
        (highlightedNodeKeys.has(n.key) ? 800 : 0) +
        (Number(n.centrality) || 0) * 100 +
        (Number(n.degree) || 0);
      return score(b) - score(a);
    });

    const occupied = [];
    const collidesAny = (lx, ly, w, h, padX = 5, padY = 3) => {
      for (let b = 0; b < occupied.length; b += 1) {
        const r = occupied[b];
        if (
          lx < r.x2 + padX &&
          lx + w > r.x1 - padX &&
          ly < r.y2 + padY &&
          ly + h > r.y1 - padY
        ) {
          return true;
        }
      }
      return false;
    };

    ctx2d.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx2d.textBaseline = 'middle';
    const maxLabels = zoom >= 1.45 ? 24 : 16;
    let drawnLabels = 0;

    for (let i = 0; i < prioritized.length && drawnLabels < maxLabels; i += 1) {
      const n = prioritized[i];
      const dc = nodeDisplayCoords(n);
      const sp = worldToScreen(dc.x, dc.y);
      if (sp.x < 8 || sp.x > width - 8 || sp.y < 8 || sp.y > height - 8) {
        continue;
      }
      const rawText = String(n.shortLabel || n.label || n.key);
      const text = rawText.length > 22 ? `${rawText.slice(0, 21)}~` : rawText;
      const textW = Math.min(148, Math.ceil(ctx2d.measureText(text).width) + 8);
      const boxH = 14;
      const clampX = (x) => Math.max(4, Math.min(width - textW - 4, x));
      const clampY = (y) => Math.max(4, Math.min(height - boxH - 4, y));

      const isPriority =
        n.key === selectedKey || n.isAnchor || highlightedNodeKeys.has(n.key);

      // Try below, above, right, left candidate slots so center & priority labels never stack
      const candidates = [
        {
          x: clampX(sp.x - textW * 0.5),
          y: clampY(sp.y + (n.isAnchor ? 15 : 12)),
        },
        {
          x: clampX(sp.x - textW * 0.5),
          y: clampY(sp.y - boxH - (n.isAnchor ? 15 : 12)),
        },
        {
          x: clampX(sp.x + 13),
          y: clampY(sp.y - boxH * 0.5),
        },
        {
          x: clampX(sp.x - textW - 13),
          y: clampY(sp.y - boxH * 0.5),
        },
      ];

      let chosen = null;
      for (let c = 0; c < candidates.length; c += 1) {
        const cand = candidates[c];
        if (!collidesAny(cand.x, cand.y, textW, boxH)) {
          chosen = cand;
          break;
        }
      }
      if (!chosen) {
        if (!isPriority) continue;
        // Even for priority labels, only force draw anchor or explicitly selected node
        if (n.key !== selectedKey && !n.isAnchor) continue;
        chosen = candidates[0];
      }

      const lx = chosen.x;
      const ly = chosen.y;
      occupied.push({
        key: n.key,
        selected: n.key === selectedKey,
        isAnchor: Boolean(n.isAnchor),
        x1: lx,
        y1: ly,
        x2: lx + textW,
        y2: ly + boxH,
      });
      ctx2d.fillStyle =
        n.key === selectedKey
          ? 'rgba(8, 12, 20, 0.94)'
          : 'rgba(8, 12, 20, 0.78)';
      ctx2d.fillRect(lx, ly, textW, boxH);
      ctx2d.strokeStyle =
        n.key === selectedKey
          ? '#FFFFFF'
          : highlightedNodeKeys.has(n.key)
            ? '#FACC15'
            : 'rgba(0, 229, 255, 0.28)';
      ctx2d.lineWidth = 0.85;
      ctx2d.strokeRect(lx, ly, textW, boxH);
      ctx2d.fillStyle =
        n.key === selectedKey
          ? '#FFFFFF'
          : highlightedNodeKeys.has(n.key)
            ? '#FEF08A'
            : '#E2E8F0';
      ctx2d.fillText(text, lx + 4, ly + boxH * 0.5);
      drawnLabels += 1;
    }

    let overlapPairs = 0;
    for (let i = 0; i < occupied.length; i += 1) {
      for (let j = i + 1; j < occupied.length; j += 1) {
        const a = occupied[i];
        const b = occupied[j];
        if (a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1) {
          overlapPairs += 1;
        }
      }
    }
    lastDrawnLabelBoxes = occupied;
    lastLabelOverlapCount = overlapPairs;

    ctx2d.restore();
  };

  const startBoundedSettle = () => {
    stopAnimation();
    if (typeof targetWindow.requestAnimationFrame !== 'function') {
      settleProgress = 1.0;
      renderOnce();
      return;
    }
    settleProgress = 0.0;
    settleFrames = 0;
    settleStartMs = Date.now();
    isAnimating = true;

    const step = () => {
      if (disposed) {
        stopAnimation();
        return;
      }
      settleFrames += 1;
      const elapsed = Date.now() - settleStartMs;
      settleProgress = Math.min(
        1.0,
        Math.max(settleFrames / MAX_SETTLE_FRAMES, elapsed / MAX_SETTLE_MS),
      );
      renderOnce();
      if (
        settleProgress >= 1.0 ||
        settleFrames >= MAX_SETTLE_FRAMES ||
        elapsed >= MAX_SETTLE_MS
      ) {
        settleProgress = 1.0;
        renderOnce();
        stopAnimation();
        return;
      }
      rafId = targetWindow.requestAnimationFrame(step);
    };
    settleSafetyTimer = setTimeout(() => {
      settleSafetyTimer = null;
      if (disposed || !isAnimating) return;
      settleProgress = 1.0;
      renderOnce();
      stopAnimation();
    }, MAX_SETTLE_MS + 35);
    settleSafetyTimer?.unref?.();
    rafId = targetWindow.requestAnimationFrame(step);
  };

  const hitTest = (clientX, clientY) => {
    const rect = containerEl.getBoundingClientRect?.();
    if (!rect) return null;
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    let bestNode = null;
    let bestDist = Infinity;
    for (let i = 0; i < nodesList.length; i += 1) {
      const n = nodesList[i];
      if (!isNodeVisible(n)) continue;
      const dc = nodeDisplayCoords(n);
      const sp = worldToScreen(dc.x, dc.y);
      const d = Math.hypot(sp.x - x, sp.y - y);
      const hitRadius = n.isAnchor ? 22 : 19;
      if (d <= hitRadius && d < bestDist) {
        bestDist = d;
        bestNode = n;
      }
    }
    return bestNode;
  };

  // Pointer drag-pan + tap-select + 2-finger pinch zoom
  const activePointers = new Map();
  let dragPointerId = null;
  let pointerDownX = 0;
  let pointerDownY = 0;
  let lastDragX = 0;
  let lastDragY = 0;
  let movedBeyondTap = false;
  let pinchStartDist = 0;
  let pinchStartZoom = 1.0;

  const onPointerDown = (ev) => {
    if (disposed) return;
    activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    containerEl.setPointerCapture?.(ev.pointerId);
    if (activePointers.size === 1) {
      dragPointerId = ev.pointerId;
      pointerDownX = ev.clientX;
      pointerDownY = ev.clientY;
      lastDragX = ev.clientX;
      lastDragY = ev.clientY;
      movedBeyondTap = false;
    } else if (activePointers.size === 2) {
      const pts = [...activePointers.values()];
      pinchStartDist = Math.max(
        10,
        Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
      );
      pinchStartZoom = zoom;
      movedBeyondTap = true;
    }
  };

  const onPointerMove = (ev) => {
    if (disposed || !activePointers.has(ev.pointerId)) return;
    activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (activePointers.size === 2) {
      const pts = [...activePointers.values()];
      const dist = Math.max(
        10,
        Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
      );
      zoom = Math.max(
        0.45,
        Math.min(4.2, pinchStartZoom * (dist / pinchStartDist)),
      );
      renderOnce();
      return;
    }
    if (ev.pointerId !== dragPointerId) return;
    const dx = ev.clientX - lastDragX;
    const dy = ev.clientY - lastDragY;
    if (Math.hypot(ev.clientX - pointerDownX, ev.clientY - pointerDownY) > 6) {
      movedBeyondTap = true;
    }
    if (movedBeyondTap) {
      panX += dx;
      panY += dy;
      lastDragX = ev.clientX;
      lastDragY = ev.clientY;
      renderOnce();
    }
  };

  const onPointerUpOrCancel = (ev) => {
    if (disposed) return;
    const wasPrimary = ev.pointerId === dragPointerId;
    activePointers.delete(ev.pointerId);
    containerEl.releasePointerCapture?.(ev.pointerId);
    if (wasPrimary) {
      dragPointerId = null;
      if (!movedBeyondTap && ev.type === 'pointerup') {
        const hit = hitTest(ev.clientX, ev.clientY);
        if (hit) {
          onSelectNode?.(hit.key, hit);
        } else {
          onBackgroundClick?.();
        }
      }
    }
  };

  const onWheel = (ev) => {
    if (disposed) return;
    ev.preventDefault();
    const factor = ev.deltaY < 0 ? 1.12 : 0.89;
    zoom = Math.max(0.45, Math.min(4.2, zoom * factor));
    renderOnce();
  };

  containerEl.addEventListener('pointerdown', onPointerDown);
  containerEl.addEventListener('pointermove', onPointerMove);
  containerEl.addEventListener('pointerup', onPointerUpOrCancel);
  containerEl.addEventListener('pointercancel', onPointerUpOrCancel);
  containerEl.addEventListener('wheel', onWheel, { passive: false });

  let resizeObserver = null;
  if (typeof targetWindow.ResizeObserver === 'function') {
    resizeObserver = new targetWindow.ResizeObserver(() => {
      if (!disposed) renderOnce();
    });
    resizeObserver.observe(containerEl);
  }

  return {
    setGraphData(graphologyJson, { animate = true } = {}) {
      const rawNodes = Array.isArray(graphologyJson?.nodes)
        ? graphologyJson.nodes
        : [];
      const rawEdges = Array.isArray(graphologyJson?.edges)
        ? graphologyJson.edges
        : [];
      nodeByKey = new Map();
      nodesList = rawNodes.map((n) => {
        const flat = { key: String(n.key), ...(n.attributes || {}) };
        nodeByKey.set(flat.key, flat);
        return flat;
      });
      edgesList = rawEdges.map((e) => ({
        key: String(e.key),
        source: String(e.source),
        target: String(e.target),
        ...(e.attributes || {}),
      }));
      if (animate) {
        startBoundedSettle();
      } else {
        settleProgress = 1.0;
        renderOnce();
      }
    },
    setVisibleClasses(classSet) {
      visibleClasses = classSet instanceof Set ? new Set(classSet) : null;
      renderOnce();
    },
    setSelectedNode(nodeKey) {
      selectedKey = nodeKey ? String(nodeKey) : null;
      renderOnce();
    },
    setHighlightedPath(pathResult) {
      highlightedNodeKeys = new Set(
        Array.isArray(pathResult?.nodes) ? pathResult.nodes.map(String) : [],
      );
      highlightedEdgeKeys = new Set(
        Array.isArray(pathResult?.edges) ? pathResult.edges.map(String) : [],
      );
      renderOnce();
    },
    resetView() {
      zoom = 1.0;
      panX = 0;
      panY = 0;
      renderOnce();
    },
    resize() {
      syncCanvasDimensions();
      renderOnce();
    },
    renderOnce,
    hitTest,
    getStats() {
      return {
        renderBackend,
        isAnimating,
        settleFrames,
        settleProgress,
        nodeCount: nodesList.length,
        edgeCount: edgesList.length,
        drawnLabelCount: lastDrawnLabelBoxes.length,
        labelOverlapCount: lastLabelOverlapCount,
        nodeScreenSpanRatio: lastNodeSpanRatio,
        drawnLabelBoxes: lastDrawnLabelBoxes.map((b) => ({ ...b })),
        zoom: Math.round(zoom * 100) / 100,
        panX: Math.round(panX),
        panY: Math.round(panY),
        width,
        height,
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      stopAnimation();
      resizeObserver?.disconnect?.();
      resizeObserver = null;
      containerEl.removeEventListener('pointerdown', onPointerDown);
      containerEl.removeEventListener('pointermove', onPointerMove);
      containerEl.removeEventListener('pointerup', onPointerUpOrCancel);
      containerEl.removeEventListener('pointercancel', onPointerUpOrCancel);
      containerEl.removeEventListener('wheel', onWheel);
      if (gl) {
        try {
          if (edgeBuf) gl.deleteBuffer(edgeBuf);
          if (nodeBuf) gl.deleteBuffer(nodeBuf);
          if (edgeProg) gl.deleteProgram(edgeProg);
          if (nodeProg) gl.deleteProgram(nodeProg);
          gl.getExtension('WEBGL_lose_context')?.loseContext?.();
        } catch {
          /* non-fatal */
        }
        gl = null;
      }
      containerEl.textContent = '';
    },
  };
}
