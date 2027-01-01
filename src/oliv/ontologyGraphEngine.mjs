/**
 * Phase 3B.3 — Zero-Dependency Graphology-Compatible Multi-Graph Core
 * (`src/oliv/ontologyGraphEngine.mjs`).
 *
 * Pure ES module shared seamlessly between browser UI and Node 24 server:
 *  - ZERO `node:*`, ZERO `server/*`, ZERO `cesium`, ZERO static `*.json` imports.
 *  - Implements Graphology JSON import/export (`exportGraphologyJson()` /
 *    `importGraphologyJson()`), multi-graph node/edge CRUD, `neighbors`,
 *    `degree`, `bfsKHopSubgraph(seedKey, k)`, weighted `shortestOntologyPath`,
 *    `centralityScores` (normalized degree + Brandes betweenness), and
 *    deterministic radial + damped Fruchterman-Reingold `layoutConstellation`.
 */

export const ONTOLOGY_NODE_CLASSES = Object.freeze({
  H3_CELL: Object.freeze({
    id: 'H3_CELL',
    label: 'H3 Cell & Geodesy', // i18n-ignore: O.L.I.V. ontology class label
    shortLabel: 'H3 Cell',
    color: '#00E5FF',
    ringRadius: 0.28,
    sectorIndex: 0,
  }),
  INFRASTRUCTURE_ASSET: Object.freeze({
    id: 'INFRASTRUCTURE_ASSET',
    label: 'Critical Infrastructure', // i18n-ignore: O.L.I.V. ontology class label
    shortLabel: 'Infra',
    color: '#38BDF8',
    ringRadius: 0.55,
    sectorIndex: 1,
  }),
  HISTORICAL_CHRONICLE: Object.freeze({
    id: 'HISTORICAL_CHRONICLE',
    label: 'Historical Chronicle', // i18n-ignore: O.L.I.V. ontology class label
    shortLabel: 'Archive',
    color: '#D4AF37',
    ringRadius: 0.8,
    sectorIndex: 2,
  }),
  CHRONOS_MIRROR_EPOCH: Object.freeze({
    id: 'CHRONOS_MIRROR_EPOCH',
    label: 'Chronos Mirror Epoch', // i18n-ignore: O.L.I.V. ontology class label
    shortLabel: 'Mirror',
    color: '#A855F7',
    ringRadius: 0.8,
    sectorIndex: 5,
  }),
  LIVE_SENSOR_ANOMALY: Object.freeze({
    id: 'LIVE_SENSOR_ANOMALY',
    label: 'Live Sensor & Anomaly', // i18n-ignore: O.L.I.V. ontology class label
    shortLabel: 'Sensor',
    color: '#F97316',
    ringRadius: 0.55,
    sectorIndex: 4,
  }),
  SCRIPTORIUM_FORECAST: Object.freeze({
    id: 'SCRIPTORIUM_FORECAST',
    label: 'Scriptorium Forecast', // i18n-ignore: O.L.I.V. ontology class label
    shortLabel: 'Scriptorium',
    color: '#10B981',
    ringRadius: 0.55,
    sectorIndex: 3,
  }),
});

export const ONTOLOGY_CLASS_ORDER = Object.freeze([
  'H3_CELL',
  'INFRASTRUCTURE_ASSET',
  'HISTORICAL_CHRONICLE',
  'CHRONOS_MIRROR_EPOCH',
  'LIVE_SENSOR_ANOMALY',
  'SCRIPTORIUM_FORECAST',
]);

function round4(v) {
  return Number.isFinite(v) ? Math.round(v * 1e4) / 1e4 : 0;
}

/**
 * Pure-ES Graphology-compatible typed multi-graph engine.
 */
export class OlivOntologyGraph {
  constructor({ attributes = {}, options = {} } = {}) {
    this._attributes = {
      name: 'O.L.I.V. Object Ontology Constellation',
      schema: 'oliv.ontology.graphology.v1',
      ...attributes,
    };
    this._options = {
      type: options.type || 'undirected',
      multi: options.multi !== false,
      allowSelfLoops: Boolean(options.allowSelfLoops),
    };
    this._nodes = new Map();
    this._edges = new Map();
    this._adj = new Map();
    this._edgeSeq = 0;
  }

  get order() {
    return this._nodes.size;
  }

  get size() {
    return this._edges.size;
  }

  getAttributes() {
    return { ...this._attributes };
  }

  setAttribute(name, value) {
    this._attributes[String(name)] = value;
    return this;
  }

  hasNode(key) {
    return this._nodes.has(String(key));
  }

  addNode(key, attributes = {}) {
    const k = String(key);
    if (!k) throw new Error('Node key must be a non-empty string');
    if (this._nodes.has(k)) {
      throw new Error(`Node "${k}" already exists in OlivOntologyGraph`);
    }
    const cls = ONTOLOGY_NODE_CLASSES[attributes?.nodeClass] || null;
    const nodeAttrs = {
      label: k,
      nodeClass: cls ? cls.id : 'H3_CELL',
      color: cls ? cls.color : '#00E5FF',
      ...attributes,
    };
    this._nodes.set(k, nodeAttrs);
    this._adj.set(k, new Set());
    return k;
  }

  mergeNode(key, attributes = {}) {
    const k = String(key);
    if (!k) throw new Error('Node key must be a non-empty string');
    if (!this._nodes.has(k)) {
      return this.addNode(k, attributes);
    }
    const existing = this._nodes.get(k);
    const merged = { ...existing, ...attributes };
    this._nodes.set(k, merged);
    return k;
  }

  getNodeAttributes(key) {
    const k = String(key);
    const attrs = this._nodes.get(k);
    return attrs ? { ...attrs } : null;
  }

  setNodeAttribute(key, name, value) {
    const k = String(key);
    const attrs = this._nodes.get(k);
    if (!attrs) return this;
    attrs[String(name)] = value;
    return this;
  }

  hasEdge(edgeKey) {
    return this._edges.has(String(edgeKey));
  }

  addEdge(source, target, attributes = {}, explicitKey = null) {
    const s = String(source);
    const t = String(target);
    if (!this._nodes.has(s) || !this._nodes.has(t)) {
      throw new Error(
        `Cannot add edge between missing nodes "${s}" and "${t}"`,
      );
    }
    if (!this._options.allowSelfLoops && s === t) {
      return null;
    }
    const key = explicitKey
      ? String(explicitKey)
      : `e-${++this._edgeSeq}-${s}->${t}`;
    if (this._edges.has(key)) {
      const prev = this._edges.get(key);
      prev.attributes = { ...prev.attributes, ...attributes };
      return key;
    }
    const rawWeight = Number(attributes?.weight);
    const weight =
      Number.isFinite(rawWeight) && rawWeight > 0 ? rawWeight : 1.0;
    const edgeRec = {
      key,
      source: s,
      target: t,
      attributes: {
        relation: 'LINKED_TO',
        weight,
        ...attributes,
      },
    };
    this._edges.set(key, edgeRec);
    this._adj.get(s).add(key);
    if (t !== s) {
      this._adj.get(t).add(key);
    }
    return key;
  }

  mergeEdge(source, target, attributes = {}, explicitKey = null) {
    const s = String(source);
    const t = String(target);
    if (!this._nodes.has(s)) this.addNode(s);
    if (!this._nodes.has(t)) this.addNode(t);
    return this.addEdge(s, t, attributes, explicitKey);
  }

  getEdgeAttributes(edgeKey) {
    const e = this._edges.get(String(edgeKey));
    return e ? { ...e.attributes } : null;
  }

  nodes() {
    return [...this._nodes.keys()];
  }

  edges() {
    return [...this._edges.keys()];
  }

  forEachNode(callback) {
    for (const [key, attrs] of this._nodes.entries()) {
      callback(key, attrs);
    }
  }

  forEachEdge(callback) {
    for (const edge of this._edges.values()) {
      callback(edge.key, edge.attributes, edge.source, edge.target);
    }
  }

  neighbors(key) {
    const k = String(key);
    const edgeSet = this._adj.get(k);
    if (!edgeSet) return [];
    const seen = new Set();
    for (const ek of edgeSet) {
      const edge = this._edges.get(ek);
      if (!edge) continue;
      const other = edge.source === k ? edge.target : edge.source;
      if (other !== k) seen.add(other);
    }
    return [...seen];
  }

  degree(key) {
    const edgeSet = this._adj.get(String(key));
    return edgeSet ? edgeSet.size : 0;
  }

  /**
   * Extract an induced k-hop BFS neighborhood subgraph around `seedKey`.
   */
  bfsKHopSubgraph(seedKey, k = 2) {
    const seed = String(seedKey);
    const maxDepth = Math.max(0, Math.min(8, Math.floor(Number(k) || 0)));
    if (!this._nodes.has(seed)) {
      return {
        seedKey: seed,
        k: maxDepth,
        nodeKeys: [],
        edgeKeys: [],
        distances: {},
        graph: new OlivOntologyGraph({
          attributes: this._attributes,
          options: this._options,
        }),
      };
    }

    const distances = { [seed]: 0 };
    const queue = [seed];
    let head = 0;

    while (head < queue.length) {
      const curr = queue[head++];
      const d = distances[curr];
      if (d >= maxDepth) continue;
      for (const nxt of this.neighbors(curr)) {
        if (distances[nxt] === undefined) {
          distances[nxt] = d + 1;
          queue.push(nxt);
        }
      }
    }

    const nodeSet = new Set(queue);
    const sub = new OlivOntologyGraph({
      attributes: {
        ...this._attributes,
        seedKey: seed,
        kHop: maxDepth,
      },
      options: this._options,
    });
    for (const nk of queue) {
      sub.addNode(nk, {
        ...this._nodes.get(nk),
        hopDistance: distances[nk],
      });
    }
    const edgeKeys = [];
    for (const edge of this._edges.values()) {
      if (nodeSet.has(edge.source) && nodeSet.has(edge.target)) {
        sub.addEdge(edge.source, edge.target, { ...edge.attributes }, edge.key);
        edgeKeys.push(edge.key);
      }
    }
    return {
      seedKey: seed,
      k: maxDepth,
      nodeKeys: queue,
      edgeKeys,
      distances,
      graph: sub,
    };
  }

  /**
   * Weighted Dijkstra / BFS shortest path across the ontology multi-graph.
   */
  shortestOntologyPath(sourceKey, targetKey) {
    const src = String(sourceKey);
    const dst = String(targetKey);
    if (!this._nodes.has(src) || !this._nodes.has(dst)) {
      return {
        found: false,
        sourceKey: src,
        targetKey: dst,
        nodes: [],
        edges: [],
        hopCount: 0,
        totalWeight: Infinity,
      };
    }
    if (src === dst) {
      return {
        found: true,
        sourceKey: src,
        targetKey: dst,
        nodes: [src],
        edges: [],
        hopCount: 0,
        totalWeight: 0,
      };
    }

    const dist = new Map();
    const prevNode = new Map();
    const prevEdge = new Map();
    const visited = new Set();
    for (const k of this._nodes.keys()) dist.set(k, Infinity);
    dist.set(src, 0);

    while (visited.size < this._nodes.size) {
      let u = null;
      let best = Infinity;
      for (const [k, d] of dist.entries()) {
        if (!visited.has(k) && d < best) {
          best = d;
          u = k;
        }
      }
      if (u === null || best === Infinity) break;
      visited.add(u);
      if (u === dst) break;

      const incident = this._adj.get(u);
      if (!incident) continue;
      for (const ek of incident) {
        const edge = this._edges.get(ek);
        if (!edge) continue;
        const v = edge.source === u ? edge.target : edge.source;
        if (visited.has(v)) continue;
        const w =
          Number.isFinite(Number(edge.attributes?.weight)) &&
          Number(edge.attributes.weight) > 0
            ? Number(edge.attributes.weight)
            : 1.0;
        const alt = best + w;
        if (alt < dist.get(v)) {
          dist.set(v, alt);
          prevNode.set(v, u);
          prevEdge.set(v, ek);
        }
      }
    }

    if (!prevNode.has(dst)) {
      return {
        found: false,
        sourceKey: src,
        targetKey: dst,
        nodes: [],
        edges: [],
        hopCount: 0,
        totalWeight: Infinity,
      };
    }

    const nodes = [];
    const edges = [];
    let curr = dst;
    while (curr !== undefined) {
      nodes.push(curr);
      const ek = prevEdge.get(curr);
      if (ek) edges.push(ek);
      curr = prevNode.get(curr);
    }
    nodes.reverse();
    edges.reverse();
    return {
      found: true,
      sourceKey: src,
      targetKey: dst,
      nodes,
      edges,
      hopCount: edges.length,
      totalWeight: round4(dist.get(dst)),
    };
  }

  /**
   * Normalized degree centrality + exact unweighted Brandes betweenness centrality.
   */
  centralityScores() {
    const keys = this.nodes();
    const n = keys.length;
    const betweenness = new Map();
    for (const k of keys) betweenness.set(k, 0);

    for (const s of keys) {
      const stack = [];
      const pred = new Map();
      const sigma = new Map();
      const dist = new Map();
      for (const w of keys) {
        pred.set(w, []);
        sigma.set(w, 0);
        dist.set(w, -1);
      }
      sigma.set(s, 1);
      dist.set(s, 0);
      const queue = [s];
      let head = 0;

      while (head < queue.length) {
        const v = queue[head++];
        stack.push(v);
        const dv = dist.get(v);
        for (const w of this.neighbors(v)) {
          if (dist.get(w) < 0) {
            queue.push(w);
            dist.set(w, dv + 1);
          }
          if (dist.get(w) === dv + 1) {
            sigma.set(w, sigma.get(w) + sigma.get(v));
            pred.get(w).push(v);
          }
        }
      }

      const delta = new Map();
      for (const w of keys) delta.set(w, 0);
      while (stack.length > 0) {
        const w = stack.pop();
        const sw = sigma.get(w) || 1;
        for (const v of pred.get(w)) {
          delta.set(v, delta.get(v) + (sigma.get(v) / sw) * (1 + delta.get(w)));
        }
        if (w !== s) {
          betweenness.set(w, betweenness.get(w) + delta.get(w));
        }
      }
    }

    const normB = n > 2 ? (n - 1) * (n - 2) : 1;
    const normD = Math.max(1, n - 1);
    const scores = {};
    for (const k of keys) {
      const deg = this.degree(k);
      const normDeg = deg / normD;
      const normBet = betweenness.get(k) / normB;
      scores[k] = {
        degree: deg,
        normalizedDegree: round4(normDeg),
        betweenness: round4(normBet),
        score: round4(0.55 * normDeg + 0.45 * normBet),
      };
    }
    return scores;
  }

  /**
   * Deterministic class-sector radial placement + damped Fruchterman-Reingold
   * force layout in normalized `[-1, 1]` space (zero randomness, stable across
   * runs).
   */
  layoutConstellation({ seedKey = null, iterations = 36 } = {}) {
    const keys = this.nodes();
    const n = keys.length;
    if (n === 0)
      return { positions: {}, bounds: { minX: 0, maxX: 0, minY: 0, maxY: 0 } };

    const anchorKey =
      seedKey && this._nodes.has(String(seedKey))
        ? String(seedKey)
        : keys.find((k) => this._nodes.get(k)?.isAnchor) || keys[0];

    // Group non-anchor nodes by class into balanced 60-degree radial sectors
    const byClass = new Map();
    for (const clsId of ONTOLOGY_CLASS_ORDER) byClass.set(clsId, []);
    for (const k of keys) {
      if (k === anchorKey) continue;
      const clsId = this._nodes.get(k)?.nodeClass || 'H3_CELL';
      if (!byClass.has(clsId)) byClass.set(clsId, []);
      byClass.get(clsId).push(k);
    }

    const pos = new Map();
    const homeRadiusByKey = new Map();
    pos.set(anchorKey, { x: 0, y: 0 });
    homeRadiusByKey.set(anchorKey, 0);
    for (const [clsId, list] of byClass.entries()) {
      const meta =
        ONTOLOGY_NODE_CLASSES[clsId] || ONTOLOGY_NODE_CLASSES.H3_CELL;
      const sectorCenter = (meta.sectorIndex * Math.PI) / 3 - Math.PI / 2;
      const sectorSpan = (Math.PI / 3) * 0.88;
      const count = list.length;
      for (let i = 0; i < count; i += 1) {
        const t = count === 1 ? 0.5 : i / (count - 1);
        const angle = sectorCenter - sectorSpan * 0.5 + sectorSpan * t;
        const ringJitter =
          (i % 2 === 0 ? -0.045 : 0.055) * (count > 3 ? 1 : 0.35);
        const r = Math.max(0.24, Math.min(0.88, meta.ringRadius + ringJitter));
        homeRadiusByKey.set(list[i], r);
        pos.set(list[i], {
          x: Math.cos(angle) * r,
          y: Math.sin(angle) * r,
        });
      }
    }

    // Damped Fruchterman-Reingold relaxation with radial home-ring restoring
    // force so constellation rings stay spread across ~82% of the viewport
    // (`0.28`, `0.55`, `0.80`) instead of bunching at the center anchor.
    const area = 4.0;
    const kIdeal = Math.sqrt(area / Math.max(4, n)) * 0.64;
    const disp = new Map();
    const edgeList = [...this._edges.values()];
    const maxIters = Math.max(0, Math.min(80, Math.floor(iterations)));

    for (let iter = 0; iter < maxIters; iter += 1) {
      const temp = 0.075 * (1 - iter / Math.max(1, maxIters));
      for (const k of keys) disp.set(k, { x: 0, y: 0 });

      // Repulsive forces
      for (let i = 0; i < n; i += 1) {
        const u = keys[i];
        const pu = pos.get(u);
        for (let j = i + 1; j < n; j += 1) {
          const v = keys[j];
          const pv = pos.get(v);
          let dx = pu.x - pv.x;
          let dy = pu.y - pv.y;
          let d = Math.hypot(dx, dy);
          if (d < 0.005) {
            dx = 0.005 * ((i % 2 === 0 ? 1 : -1) || 1);
            dy = 0.005 * ((j % 2 === 0 ? 1 : -1) || 1);
            d = Math.hypot(dx, dy);
          }
          const force = (kIdeal * kIdeal) / d;
          const fx = (dx / d) * force * 0.28;
          const fy = (dy / d) * force * 0.28;
          disp.get(u).x += fx;
          disp.get(u).y += fy;
          disp.get(v).x -= fx;
          disp.get(v).y -= fy;
        }
      }

      // Gentle attractive forces along edges (reduced pull to prevent center collapse)
      for (let i = 0; i < edgeList.length; i += 1) {
        const e = edgeList[i];
        const pu = pos.get(e.source);
        const pv = pos.get(e.target);
        if (!pu || !pv) continue;
        const dx = pu.x - pv.x;
        const dy = pu.y - pv.y;
        const d = Math.max(0.01, Math.hypot(dx, dy));
        const isAnchorEdge = e.source === anchorKey || e.target === anchorKey;
        const pullScale = isAnchorEdge ? 0.08 : 0.14;
        const force = (d * d) / kIdeal;
        const fx = (dx / d) * force * pullScale;
        const fy = (dy / d) * force * pullScale;
        disp.get(e.source).x -= fx;
        disp.get(e.source).y -= fy;
        disp.get(e.target).x += fx;
        disp.get(e.target).y += fy;
      }

      // Radial home-ring restoring force so rings stay clearly separated
      for (const k of keys) {
        if (k === anchorKey) {
          pos.set(k, { x: 0, y: 0 });
          continue;
        }
        const p = pos.get(k);
        const dVec = disp.get(k);
        const dLen = Math.hypot(dVec.x, dVec.y);
        if (dLen > 0) {
          const step = Math.min(dLen, temp);
          p.x += (dVec.x / dLen) * step;
          p.y += (dVec.y / dLen) * step;
        }
        const rad = Math.hypot(p.x, p.y);
        const homeR = homeRadiusByKey.get(k) ?? 0.55;
        if (rad > 1e-4) {
          const restoredR = rad + (homeR - rad) * 0.42;
          const clampedR = Math.max(0.22, Math.min(0.9, restoredR));
          p.x = (p.x / rad) * clampedR;
          p.y = (p.y / rad) * clampedR;
        }
      }
    }

    // Normalize non-anchor constellation span if max radius shrank below 0.80
    let maxNonAnchorR = 0;
    for (const k of keys) {
      if (k === anchorKey) continue;
      const p = pos.get(k);
      if (!p) continue;
      const r = Math.hypot(p.x, p.y);
      if (r > maxNonAnchorR) maxNonAnchorR = r;
    }
    if (maxNonAnchorR > 0.05 && maxNonAnchorR < 0.8) {
      const boost = Math.min(1.8, 0.84 / maxNonAnchorR);
      for (const k of keys) {
        if (k === anchorKey) continue;
        const p = pos.get(k);
        if (!p) continue;
        p.x = Math.max(-0.92, Math.min(0.92, p.x * boost));
        p.y = Math.max(-0.92, Math.min(0.92, p.y * boost));
      }
    }

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    const positions = {};
    for (const k of keys) {
      const p = pos.get(k) || { x: 0, y: 0 };
      const x = round4(p.x);
      const y = round4(p.y);
      positions[k] = { x, y };
      const attrs = this._nodes.get(k);
      if (attrs) {
        attrs.x = x;
        attrs.y = y;
      }
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }

    return {
      positions,
      bounds: { minX, maxX, minY, maxY },
    };
  }

  /**
   * Standard Graphology JSON export format.
   */
  exportGraphologyJson() {
    const nodes = [];
    for (const [key, attributes] of this._nodes.entries()) {
      nodes.push({
        key,
        attributes: { ...attributes },
      });
    }
    const edges = [];
    for (const edge of this._edges.values()) {
      edges.push({
        key: edge.key,
        source: edge.source,
        target: edge.target,
        attributes: { ...edge.attributes },
      });
    }
    return {
      attributes: { ...this._attributes },
      options: { ...this._options },
      nodes,
      edges,
    };
  }

  static importGraphologyJson(json) {
    const g = new OlivOntologyGraph({
      attributes: json?.attributes || {},
      options: json?.options || {},
    });
    for (const n of Array.isArray(json?.nodes) ? json.nodes : []) {
      if (!n || !n.key) continue;
      g.mergeNode(n.key, n.attributes || {});
    }
    for (const e of Array.isArray(json?.edges) ? json.edges : []) {
      if (!e || !e.source || !e.target) continue;
      if (g.hasNode(e.source) && g.hasNode(e.target)) {
        g.addEdge(e.source, e.target, e.attributes || {}, e.key || null);
      }
    }
    return g;
  }
}
