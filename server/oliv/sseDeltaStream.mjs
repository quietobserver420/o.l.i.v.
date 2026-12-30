/**
 * Stage 3.1 Gate 2E — Scale-to-Zero Multiplexed HTTP/2 SSE Delta Pipe
 * (`server/oliv/sseDeltaStream.mjs`).
 *
 * Mounted at `GET /api/oliv/stream/deltas` strictly behind `cloudAuthGate.mjs`
 * (plus defense-in-depth `OLIV_CLOUD_AUTH_VERIFIED` and `sameSiteGated` checks):
 *  - Emits `Content-Type: text/event-stream; charset=utf-8`,
 *    `Cache-Control: no-cache, no-transform`, and `X-Accel-Buffering: no`.
 *  - Streams coalesced flight, military, vessel, and CSEP-532 delta summaries
 *    (`event: delta`, `id: <seq>`, `data: {...}`).
 *  - Bounded `<= 16` concurrent clients (`MAX_SSE_CLIENTS = 16`), `.unref()`
 *    heartbeat timer (`25s`), and `240s` max lease (`MAX_SSE_LEASE_MS`) with
 *    `Last-Event-ID` ring-buffer resume so Cloud Run (`Min instances = 0`)
 *    never holds zombie connections across idle clients or revision rollouts.
 *  - Exports `closeAllSseStreams()` wired into `server.close` for instant
 *    `0 ms` teardown with zero open sockets or ref'd timers.
 */

import { sameSiteGated } from '../providers/common/same-site.js';
import {
  isAuthGateEnabled,
  OLIV_CLOUD_AUTH_VERIFIED,
} from './cloudAuthGate.mjs';

export const MAX_SSE_CLIENTS = 16;
export const MAX_SSE_LEASE_MS = 240_000;
export const SSE_HEARTBEAT_MS = 25_000;
export const SSE_COALESCE_WINDOW_MS = 250;
export const SSE_RING_MAX_EVENTS = 64;

const activeRegistries = new Set();

/**
 * Global teardown hook: immediately closes every open SSE delta stream across
 * all mounted server instances and stops all timers (`0 ms` server.close).
 */
export function closeAllSseStreams() {
  let closed = 0;
  for (const reg of [...activeRegistries]) {
    closed += reg.closeAll();
  }
  return closed;
}

function writeSseFrame(
  res,
  { id = null, event = null, retry = null, data = null, comment = null },
) {
  if (!res || res.destroyed || res.writableEnded) return false;
  try {
    let chunk = '';
    if (comment) {
      chunk += `: ${String(comment)}\n`;
    } else {
      if (retry !== null && Number.isFinite(retry)) {
        chunk += `retry: ${Math.max(500, Math.floor(retry))}\n`;
      }
      if (id !== null && id !== undefined) {
        chunk += `id: ${String(id)}\n`;
      }
      if (event) {
        chunk += `event: ${String(event)}\n`;
      }
      if (data !== null && data !== undefined) {
        const serialized =
          typeof data === 'string' ? data : JSON.stringify(data);
        chunk += `data: ${serialized}\n`;
      }
    }
    chunk += '\n';
    res.write(chunk);
    return true;
  } catch {
    return false;
  }
}

function sendJsonError(res, statusCode, payload, extraHeaders = {}) {
  if (res.destroyed || res.writableEnded) return;
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, v);
  }
  res.end(JSON.stringify(payload));
}

/**
 * Create the authenticated `GET /api/oliv/stream/deltas` SSE middleware.
 */
export function createSseDeltaStreamMiddleware({
  env = () => process.env,
  maxClients = MAX_SSE_CLIENTS,
  maxLeaseMs = MAX_SSE_LEASE_MS,
  heartbeatMs = SSE_HEARTBEAT_MS,
  coalesceMs = SSE_COALESCE_WINDOW_MS,
  getSummarySnapshot = null,
} = {}) {
  const clients = new Set();
  const deltaRing = [];
  let nextSeq = 1;
  let heartbeatTimer = null;
  let coalesceTimer = null;
  let pendingBatch = null;
  let totalPublished = 0;

  const stopTimersIfIdle = () => {
    if (clients.size === 0 && heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  };

  const removeClient = (client) => {
    if (!clients.has(client)) return;
    clients.delete(client);
    if (client.leaseTimer) {
      clearTimeout(client.leaseTimer);
      client.leaseTimer = null;
    }
    stopTimersIfIdle();
  };

  const ensureHeartbeat = () => {
    if (heartbeatTimer || clients.size === 0) return;
    heartbeatTimer = setInterval(
      () => {
        for (const client of [...clients]) {
          const ok = writeSseFrame(client.res, {
            comment: `heartbeat ${Date.now()}`,
          });
          if (!ok) {
            removeClient(client);
          }
        }
        stopTimersIfIdle();
      },
      Math.max(500, heartbeatMs),
    );
    heartbeatTimer.unref?.();
  };

  const broadcastEvent = (record) => {
    deltaRing.push(record);
    if (deltaRing.length > SSE_RING_MAX_EVENTS) {
      deltaRing.splice(0, deltaRing.length - SSE_RING_MAX_EVENTS);
    }
    for (const client of [...clients]) {
      const ok = writeSseFrame(client.res, {
        id: record.seq,
        event: 'delta',
        data: record.payload,
      });
      if (!ok) removeClient(client);
    }
  };

  const flushPendingBatch = () => {
    coalesceTimer = null;
    if (!pendingBatch) return;
    const batch = pendingBatch;
    pendingBatch = null;
    const seq = nextSeq++;
    totalPublished += 1;
    broadcastEvent({
      seq,
      atMs: Date.now(),
      payload: {
        seq,
        atIso: new Date().toISOString(),
        ...batch,
      },
    });
  };

  /**
   * Coalesce and publish a delta summary (`flights`, `military`, `vessels`, `csep`).
   * Pass `{ immediate: true }` to emit synchronously (useful for tests/alerts).
   */
  const publishDelta = (delta = {}, { immediate = false } = {}) => {
    if (!delta || typeof delta !== 'object') return 0;
    const kind = String(delta.kind || 'summary');
    if (!pendingBatch) {
      pendingBatch = {
        kinds: [],
        counts: {},
        updates: {},
      };
    }
    if (!pendingBatch.kinds.includes(kind)) {
      pendingBatch.kinds.push(kind);
    }
    if (Number.isFinite(Number(delta.count))) {
      pendingBatch.counts[kind] = Number(delta.count);
    }
    pendingBatch.updates[kind] = {
      ...delta,
      updatedAtMs: Date.now(),
    };
    if (immediate || coalesceMs <= 0) {
      if (coalesceTimer) {
        clearTimeout(coalesceTimer);
        coalesceTimer = null;
      }
      flushPendingBatch();
      return nextSeq - 1;
    }
    if (!coalesceTimer) {
      coalesceTimer = setTimeout(flushPendingBatch, coalesceMs);
      coalesceTimer.unref?.();
    }
    return nextSeq;
  };

  const closeAll = () => {
    if (coalesceTimer) {
      clearTimeout(coalesceTimer);
      coalesceTimer = null;
    }
    pendingBatch = null;
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    let count = 0;
    for (const client of [...clients]) {
      count += 1;
      if (client.leaseTimer) {
        clearTimeout(client.leaseTimer);
        client.leaseTimer = null;
      }
      clients.delete(client);
      try {
        if (!client.res.destroyed && !client.res.writableEnded) {
          client.res.end();
        }
      } catch {
        /* ignore close errors */
      }
    }
    return count;
  };

  const registryEntry = { closeAll };
  activeRegistries.add(registryEntry);

  const middleware = sameSiteGated((req, res, next) => {
    const activeEnv = env() || {};
    if (isAuthGateEnabled(activeEnv) && !req[OLIV_CLOUD_AUTH_VERIFIED]) {
      sendJsonError(res, 401, {
        error: 'Authentication required for SSE delta stream',
      });
      return;
    }
    const method = String(req.method || 'GET').toUpperCase();
    if (method !== 'GET') {
      sendJsonError(res, 405, { error: 'Method not allowed' });
      return;
    }
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (url.pathname !== '/' && url.pathname !== '') {
      next?.();
      return;
    }
    if (clients.size >= maxClients) {
      sendJsonError(
        res,
        503,
        { error: 'SSE stream client capacity reached', maxClients },
        { 'Retry-After': '5' },
      );
      return;
    }

    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const client = {
      res,
      connectedAtMs: Date.now(),
      leaseTimer: null,
    };
    clients.add(client);
    ensureHeartbeat();

    const onDisconnect = () => {
      removeClient(client);
    };
    req.on('close', onDisconnect);
    res.on('close', onDisconnect);
    res.on('error', onDisconnect);

    // Enforce bounded lease duration for Cloud Run scale-to-zero hygiene
    client.leaseTimer = setTimeout(
      () => {
        writeSseFrame(res, {
          event: 'lease-expired',
          retry: 1500,
          data: { reason: 'max_lease_reached', maxLeaseMs },
        });
        removeClient(client);
        try {
          if (!res.destroyed && !res.writableEnded) res.end();
        } catch {
          /* ignore */
        }
      },
      Math.max(100, maxLeaseMs),
    );
    client.leaseTimer.unref?.();

    // Send initial connected frame + optional Last-Event-ID replay
    const summary =
      typeof getSummarySnapshot === 'function' ? getSummarySnapshot() : null;
    writeSseFrame(res, {
      id: nextSeq - 1,
      event: 'connected',
      retry: 3000,
      data: {
        schemaVersion: 'oliv.stage31.sse_deltas.v1',
        maxLeaseMs,
        maxClients,
        activeClients: clients.size,
        summary,
      },
    });

    const rawLastId =
      req.headers?.['last-event-id'] ?? url.searchParams.get('lastEventId');
    const lastId = Number(rawLastId);
    if (Number.isInteger(lastId) && lastId > 0) {
      for (let i = 0; i < deltaRing.length; i += 1) {
        const ev = deltaRing[i];
        if (ev.seq > lastId) {
          writeSseFrame(res, {
            id: ev.seq,
            event: 'delta',
            data: ev.payload,
          });
        }
      }
    }
  });

  middleware.publishDelta = publishDelta;
  middleware.closeAll = closeAll;
  middleware.dispose = () => {
    closeAll();
    activeRegistries.delete(registryEntry);
  };
  middleware.getStats = () => ({
    activeClients: clients.size,
    maxClients,
    maxLeaseMs,
    ringSize: deltaRing.length,
    nextSeq,
    totalPublished,
    heartbeatActive: Boolean(heartbeatTimer),
  });

  return middleware;
}
