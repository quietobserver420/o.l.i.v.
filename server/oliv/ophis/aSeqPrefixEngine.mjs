/**
 * Engine F — A-Seq Complex Event Processing (CEP) Online Sequence Aggregator.
 *
 * Implements the linear-time $O(1)$ per-event (unbounded) / $O(k)$ memory
 * A-Seq online sequence aggregation primitives:
 *   - `PreCntr` (Dynamic Prefix Counting)
 *   - `SEM`     (Start Event Marking) for sliding time-window `W` expiration
 *   - `RR`      (Immediate Recounting Rule) for `!Negation` operator reset
 *   - `HPC`     (Hashed Prefix Counter) for `GROUP BY` partitioned aggregation
 *   - `PreTree` (Prefix-Tree) for multi-query shared prefix evaluation
 *
 * Also exports `bruteForceCountSequence()` for exact DFS equivalence proofs
 * in unit tests.
 */

/**
 * Parse a sequence pattern definition into normalized stages with optional
 * `!Negation` predicates between consecutive positive event types.
 *
 * Example pattern inputs:
 *   - `['A', 'B', 'C']`
 *   - `['A', '!N', 'B', 'C']` -> stages `['A', 'B', 'C']`, `negBefore[1] = Set(['N'])`
 *   - `['A', '!N1', '!N2', 'B', '!M', 'C']`
 *
 * @param {string[]} rawTokens
 * @returns {{ stages: string[], negBefore: Array<Set<string>> }}
 */
export function parseASeqPattern(rawTokens) {
  if (!Array.isArray(rawTokens) || rawTokens.length === 0) {
    throw new Error('A-Seq pattern must contain at least one positive event');
  }
  const stages = [];
  const negBefore = [];
  let pendingNegs = new Set();

  for (const raw of rawTokens) {
    const token = String(raw || '').trim();
    if (!token) continue;
    if (token.startsWith('!')) {
      if (stages.length === 0) {
        throw new Error(
          `Leading negation token '${token}' is not allowed before the first positive stage`,
        );
      }
      pendingNegs.add(token.slice(1));
    } else {
      stages.push(token);
      negBefore.push(pendingNegs);
      pendingNegs = new Set();
    }
  }

  if (pendingNegs.size > 0) {
    throw new Error(
      'Trailing negation token without a following positive event stage is not allowed',
    );
  }
  if (stages.length === 0) {
    throw new Error('A-Seq pattern must contain at least one positive stage');
  }

  return { stages, negBefore };
}

/**
 * Core A-Seq Dynamic Prefix Counter (`PreCntr`) supporting:
 *   - Unbounded $O(1)$ per-event / $O(k)$ memory mode (`windowMs === null`)
 *   - Sliding-window `SEM` (Start Event Marking) expiration (`windowMs >= 0`)
 *   - Immediate Recounting Rule (`RR`) for arbitrary `!Negation` tokens
 */
export class ASeqPreCntr {
  /**
   * @param {string[]} patternTokens e.g. `['A', '!N', 'B', 'C']`
   * @param {{ windowMs?: number | null }} [options]
   */
  constructor(patternTokens, { windowMs = null } = {}) {
    const { stages, negBefore } = parseASeqPattern(patternTokens);
    this.patternTokens = [...patternTokens];
    this.stages = stages;
    this.negBefore = negBefore;
    this.k = stages.length;
    this.windowMs =
      typeof windowMs === 'number' && Number.isFinite(windowMs)
        ? windowMs
        : null;

    // O(k) aggregate prefix counters for unbounded mode
    this.counts = new Float64Array(Math.max(1, this.k - 1));
    this.totalMatches = 0;

    // SEM (Start Event Marking) FIFO queue of live start buckets for windowed mode.
    // Each bucket holds `{ startTs, prefixCounts: Float64Array(k - 1) }`.
    this.semQueue = [];
    this.semHead = 0;
  }

  /**
   * Expire start-event marks whose start timestamp falls strictly outside
   * `[ts - windowMs, ts]`.
   *
   * @param {number} ts
   */
  expireBefore(ts) {
    if (this.windowMs === null) return;
    const cutoff = ts - this.windowMs;
    while (
      this.semHead < this.semQueue.length &&
      this.semQueue[this.semHead].startTs < cutoff
    ) {
      this.semQueue[this.semHead] = null;
      this.semHead += 1;
    }
    if (this.semHead > 256 && this.semHead * 2 > this.semQueue.length) {
      this.semQueue = this.semQueue.slice(this.semHead);
      this.semHead = 0;
    }
  }

  /**
   * Process a single stream event `{ type, ts }` in chronological order.
   *
   * @param {{ type: string, ts?: number }} event
   * @returns {number} New sequence matches completed by this event
   */
  ingest(event) {
    const type = event.type;
    const ts = event.ts ?? 0;

    if (this.k === 1) {
      if (type === this.stages[0]) {
        this.totalMatches += 1;
        return 1;
      }
      return 0;
    }

    if (this.windowMs === null) {
      return this._ingestUnbounded(type);
    }
    return this._ingestWindowedSEM(type, ts);
  }

  _ingestUnbounded(type) {
    const k = this.k;
    const stages = this.stages;
    const negBefore = this.negBefore;
    const counts = this.counts;

    // 1. Snapshot increments before RR resets so self-negations (e.g. A, !A, B or A, !B, B) stay exact
    let deltaMatches = 0;
    const pendingIncrements = [];
    for (let j = k - 1; j >= 0; j -= 1) {
      if (stages[j] === type) {
        const inc = j === 0 ? 1 : counts[j - 1];
        if (j === k - 1) {
          deltaMatches += inc;
        } else {
          pendingIncrements.push([j, inc]);
        }
      }
    }

    // 2. Immediate Recounting Rule (RR): reset prefix j-1 whenever `type` negates stage j
    for (let j = 1; j < k; j += 1) {
      if (negBefore[j].has(type)) {
        counts[j - 1] = 0;
      }
    }

    // 3. Apply stage increments
    for (let i = 0; i < pendingIncrements.length; i += 1) {
      const [j, inc] = pendingIncrements[i];
      counts[j] += inc;
    }

    this.totalMatches += deltaMatches;
    return deltaMatches;
  }

  _ingestWindowedSEM(type, ts) {
    this.expireBefore(ts);

    const k = this.k;
    const stages = this.stages;
    const negBefore = this.negBefore;
    let deltaMatches = 0;

    // Update every live SEM start mark within [ts - windowMs, ts]
    for (let q = this.semHead; q < this.semQueue.length; q += 1) {
      const mark = this.semQueue[q];
      const c = mark.prefixCounts;

      let markDelta = 0;
      const incs = [];
      for (let j = k - 1; j >= 1; j -= 1) {
        if (stages[j] === type) {
          const inc = c[j - 1];
          if (inc > 0) {
            if (j === k - 1) markDelta += inc;
            else incs.push([j, inc]);
          }
        }
      }

      // Apply RR negation resets to this start mark
      for (let j = 1; j < k; j += 1) {
        if (negBefore[j].has(type)) {
          c[j - 1] = 0;
        }
      }

      for (let i = 0; i < incs.length; i += 1) {
        const [j, inc] = incs[i];
        c[j] += inc;
      }
      deltaMatches += markDelta;
    }

    // If this event starts a new prefix (`stages[0]`), push/merge a SEM start mark at `ts`
    if (type === stages[0]) {
      const lastIdx = this.semQueue.length - 1;
      if (lastIdx >= this.semHead && this.semQueue[lastIdx].startTs === ts) {
        this.semQueue[lastIdx].prefixCounts[0] += 1;
      } else {
        const prefixCounts = new Float64Array(k - 1);
        prefixCounts[0] = 1;
        this.semQueue.push({ startTs: ts, prefixCounts });
      }
    }

    this.totalMatches += deltaMatches;
    return deltaMatches;
  }

  /**
   * Convenience batch stream ingestion.
   *
   * @param {Array<{ type: string, ts?: number }>} events
   * @returns {number} Total completed sequence matches
   */
  ingestAll(events) {
    for (let i = 0; i < events.length; i += 1) {
      this.ingest(events[i]);
    }
    return this.totalMatches;
  }

  getCount() {
    return this.totalMatches;
  }
}

/**
 * Hashed Prefix Counter (`HPC`) — `GROUP BY` partitioned A-Seq aggregator.
 * Routes each incoming event to its partition key's independent `ASeqPreCntr`
 * in $O(1)$ map lookup.
 */
export class ASeqHPC {
  /**
   * @param {string[]} patternTokens
   * @param {{ keyFn?: (event: any) => string, windowMs?: number | null }} [options]
   */
  constructor(
    patternTokens,
    { keyFn = (e) => String(e.key ?? 'default'), windowMs = null } = {},
  ) {
    this.patternTokens = [...patternTokens];
    this.keyFn = keyFn;
    this.windowMs = windowMs;
    this.partitions = new Map();
  }

  ingest(event) {
    const key = this.keyFn(event);
    let counter = this.partitions.get(key);
    if (!counter) {
      counter = new ASeqPreCntr(this.patternTokens, {
        windowMs: this.windowMs,
      });
      this.partitions.set(key, counter);
    }
    return counter.ingest(event);
  }

  ingestAll(events) {
    for (let i = 0; i < events.length; i += 1) {
      this.ingest(events[i]);
    }
    return this.getCountsByKey();
  }

  getCount(key) {
    return this.partitions.get(key)?.getCount() ?? 0;
  }

  getCountsByKey() {
    const out = {};
    for (const [k, counter] of this.partitions.entries()) {
      out[k] = counter.getCount();
    }
    return out;
  }
}

/**
 * Prefix-Tree (`PreTree`) — Multi-Query Shared-Prefix A-Seq Aggregator.
 * Compiles multiple overlapping sequence queries (e.g. `SEQ(A, B, C)`,
 * `SEQ(A, B, D)`, `SEQ(A, !N, B, E)`) into a shared prefix tree so shared
 * prefixes are counted once per event rather than redundantly per query!
 */
export class ASeqPreTree {
  /**
   * @param {Array<{ id: string, pattern: string[] }>} queries
   */
  constructor(queries = []) {
    this.root = {
      id: 'ROOT',
      stageToken: null,
      negBefore: new Set(),
      depth: 0,
      count: 0,
      children: new Map(),
      terminalQueryIds: [],
    };
    this.nodes = [];
    this.queryResults = new Map();
    this.maxDepth = 0;

    for (const q of queries) {
      this.addQuery(q.id, q.pattern);
    }
  }

  addQuery(queryId, patternTokens) {
    const { stages, negBefore } = parseASeqPattern(patternTokens);
    let cur = this.root;

    for (let i = 0; i < stages.length; i += 1) {
      const negSorted = [...negBefore[i]].sort().join(',');
      const edgeKey = `${stages[i]}|!${negSorted}`;
      let next = cur.children.get(edgeKey);
      if (!next) {
        next = {
          id: `${cur.id}->${edgeKey}`,
          stageToken: stages[i],
          negBefore: new Set(negBefore[i]),
          depth: i + 1,
          parent: cur,
          count: 0,
          children: new Map(),
          terminalQueryIds: [],
        };
        cur.children.set(edgeKey, next);
        this.nodes.push(next);
        if (next.depth > this.maxDepth) this.maxDepth = next.depth;
      }
      cur = next;
    }

    cur.terminalQueryIds.push(queryId);
    this.queryResults.set(queryId, 0);
  }

  /**
   * Ingest one event across all shared prefix nodes bottom-up by depth.
   * Note: When a parent node feeds children with different `!Negation` sets,
   * we track per-edge active parent snapshots (`incomingActive`) so an `RR`
   * reset on one child branch NEVER corrupts a sibling branch without that negation!
   *
   * @param {{ type: string, ts?: number }} event
   */
  ingest(event) {
    const type = event.type;
    // Lazy-init per-node `edgeCount` (valid parent count surviving this node's own negBefore)
    for (let i = 0; i < this.nodes.length; i += 1) {
      const node = this.nodes[i];
      if (node.incomingCount === undefined) {
        node.incomingCount = 0;
      }
    }

    // Collect increments bottom-up (deepest nodes first)
    const pendingNodeIncs = new Map();
    const byDepthDesc = [...this.nodes].sort((a, b) => b.depth - a.depth);

    for (let i = 0; i < byDepthDesc.length; i += 1) {
      const node = byDepthDesc[i];
      if (node.stageToken === type) {
        const inc = node.depth === 1 ? 1 : node.incomingCount;
        if (inc > 0) {
          pendingNodeIncs.set(node, inc);
        }
      }
    }

    // Apply RR negation resets to any node whose negBefore contains `type`
    for (let i = 0; i < this.nodes.length; i += 1) {
      const node = this.nodes[i];
      if (node.negBefore.has(type)) {
        node.incomingCount = 0;
      }
    }

    // Apply matched increments to terminal queries and propagate to children's incomingCount
    for (const [node, inc] of pendingNodeIncs.entries()) {
      node.count += inc;
      for (const qid of node.terminalQueryIds) {
        this.queryResults.set(qid, (this.queryResults.get(qid) || 0) + inc);
      }
      for (const child of node.children.values()) {
        if (child.incomingCount === undefined) child.incomingCount = 0;
        child.incomingCount += inc;
      }
    }
  }

  ingestAll(events) {
    for (let i = 0; i < events.length; i += 1) {
      this.ingest(events[i]);
    }
    return this.getResults();
  }

  getResults() {
    return Object.fromEntries(this.queryResults.entries());
  }

  getSharedNodeCount() {
    return this.nodes.length;
  }
}

/**
 * Reference brute-force DFS sequence + `!Negation` + sliding-window enumerator.
 * Used in unit tests to prove 100% exact equivalence of `ASeqPreCntr`, `ASeqHPC`,
 * and `ASeqPreTree`.
 *
 * @param {Array<{ type: string, ts?: number }>} events
 * @param {string[]} patternTokens
 * @param {{ windowMs?: number | null }} [options]
 * @returns {number}
 */
export function bruteForceCountSequence(
  events,
  patternTokens,
  { windowMs = null } = {},
) {
  const { stages, negBefore } = parseASeqPattern(patternTokens);
  const k = stages.length;
  let total = 0;

  function dfs(stageIdx, prevEventIdx, startTs) {
    if (stageIdx === k) {
      total += 1;
      return;
    }
    const targetType = stages[stageIdx];
    const forbidden = negBefore[stageIdx];

    for (let i = prevEventIdx + 1; i < events.length; i += 1) {
      const ev = events[i];
      const ts = ev.ts ?? 0;

      if (stageIdx > 0 && windowMs !== null && ts - startTs > windowMs) {
        break;
      }

      if (ev.type === targetType) {
        const nextStart = stageIdx === 0 ? ts : startTs;
        dfs(stageIdx + 1, i, nextStart);
      }

      // Any forbidden event at position i invalidates ALL strictly later positions > i for this stage
      if (stageIdx > 0 && forbidden.has(ev.type)) {
        break;
      }
    }
  }

  dfs(0, -1, 0);
  return total;
}
