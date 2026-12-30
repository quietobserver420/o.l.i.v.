/**
 * Stage 3.1 Gate 2E — Scale-to-Zero Visibility-Gated SSE Delta Client
 * (`src/oliv/sseDeltaClient.mjs`).
 *
 * Strictly isolated pure browser ES module (`0` DOM footprint, `0` Node/Cesium
 * imports, `0` COEP requirements):
 *  - Connects `EventSource('/api/oliv/stream/deltas')` ONLY when
 *    `document.visibilityState === 'visible'` AND user interaction occurred
 *    within `10 min` (`SSE_IDLE_DISCONNECT_MS = 600_000`).
 *  - Immediately closes `EventSource` on `visibilitychange -> hidden`,
 *    `pagehide`, `beforeunload`, or idle timeout so Sydney Cloud Run
 *    (`Min instances = 0`) scales cleanly to `$0` when backgrounded.
 *  - Falls back cleanly to standard polling whenever `EventSource` is
 *    unavailable or encounters repeated transport errors.
 */

export const SSE_DELTA_ENDPOINT = '/api/oliv/stream/deltas';
export const SSE_IDLE_DISCONNECT_MS = 10 * 60_000; // 10 minutes
export const SSE_RECONNECT_BACKOFF_MS = 4000;
export const SSE_MAX_CONSECUTIVE_ERRORS = 3;

const SSE_CLIENT_SYMBOL = Symbol.for('oliv.sseDeltaClient.v31');

/**
 * Install the visibility- and interaction-gated SSE delta client.
 */
export function installSseDeltaClient(targetWindow = globalThis, options = {}) {
  if (!targetWindow) return null;
  if (targetWindow[SSE_CLIENT_SYMBOL] && !options.forceReinstall) {
    return targetWindow[SSE_CLIENT_SYMBOL];
  }

  const doc = targetWindow.document || null;
  const endpoint = String(options.endpoint || SSE_DELTA_ENDPOINT);
  const idleDisconnectMs = Math.max(
    1000,
    Number(options.idleDisconnectMs) || SSE_IDLE_DISCONNECT_MS,
  );
  const EventSourceCtor =
    options.EventSource ||
    (typeof targetWindow.EventSource === 'function'
      ? targetWindow.EventSource
      : null);

  let es = null;
  let idleTimer = null;
  let reconnectTimer = null;
  let lastInteractionAtMs = Date.now();
  let lastEventId = 0;
  let consecutiveErrors = 0;
  let fallbackPollingMode = !EventSourceCtor;
  let receivedCount = 0;
  let lastDelta = null;
  let disposed = false;

  const getVisibilityState = () =>
    typeof options.getVisibilityState === 'function'
      ? options.getVisibilityState()
      : doc?.visibilityState || 'visible';

  const clearTimers = () => {
    if (idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  };

  const closeConnection = (reason = 'closed') => {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (es) {
      try {
        es.close();
      } catch {
        /* ignore */
      }
      es = null;
    }
    if (typeof options.onStateChange === 'function') {
      options.onStateChange({ connected: false, reason, fallbackPollingMode });
    }
  };

  const scheduleIdleCheck = () => {
    if (idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
    if (disposed || !es) return;
    const elapsed = Date.now() - lastInteractionAtMs;
    const remaining = Math.max(50, idleDisconnectMs - elapsed);
    idleTimer = setTimeout(() => {
      idleTimer = null;
      if (Date.now() - lastInteractionAtMs >= idleDisconnectMs) {
        closeConnection('idle_timeout');
      } else {
        scheduleIdleCheck();
      }
    }, remaining);
    idleTimer?.unref?.();
  };

  const canConnectNow = () => {
    if (disposed || !EventSourceCtor) return false;
    if (getVisibilityState() !== 'visible') return false;
    if (Date.now() - lastInteractionAtMs >= idleDisconnectMs) return false;
    return true;
  };

  const connect = () => {
    if (!canConnectNow()) {
      closeConnection('gated_inactive');
      return false;
    }
    if (es) return true;
    fallbackPollingMode = false;
    const url =
      lastEventId > 0
        ? `${endpoint}${endpoint.includes('?') ? '&' : '?'}lastEventId=${lastEventId}`
        : endpoint;
    try {
      es = new EventSourceCtor(url, { withCredentials: true });
    } catch {
      es = null;
      fallbackPollingMode = true;
      return false;
    }

    const handleDelta = (ev) => {
      consecutiveErrors = 0;
      receivedCount += 1;
      const evId = Number(ev?.lastEventId);
      if (Number.isInteger(evId) && evId > lastEventId) {
        lastEventId = evId;
      }
      let parsed = null;
      try {
        parsed = ev?.data ? JSON.parse(ev.data) : null;
      } catch {
        parsed = null;
      }
      if (parsed && Number.isInteger(parsed.seq) && parsed.seq > lastEventId) {
        lastEventId = parsed.seq;
      }
      lastDelta = parsed;
      if (typeof options.onDelta === 'function' && parsed) {
        options.onDelta(parsed);
      }
      if (parsed && typeof targetWindow.CustomEvent === 'function') {
        targetWindow.dispatchEvent?.(
          new targetWindow.CustomEvent('oliv:sse-delta', { detail: parsed }),
        );
      }
    };

    const handleLeaseExpired = () => {
      closeConnection('lease_expired');
      if (canConnectNow()) {
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          connect();
        }, 1200);
        reconnectTimer?.unref?.();
      }
    };

    const handleOpen = () => {
      consecutiveErrors = 0;
      fallbackPollingMode = false;
      scheduleIdleCheck();
      if (typeof options.onStateChange === 'function') {
        options.onStateChange({
          connected: true,
          reason: 'open',
          fallbackPollingMode: false,
        });
      }
    };

    const handleError = () => {
      consecutiveErrors += 1;
      if (consecutiveErrors >= SSE_MAX_CONSECUTIVE_ERRORS) {
        fallbackPollingMode = true;
        closeConnection('fallback_polling');
        return;
      }
      if (!canConnectNow()) {
        closeConnection('hidden_or_idle');
      }
    };

    es.addEventListener?.('open', handleOpen);
    es.addEventListener?.('delta', handleDelta);
    es.addEventListener?.('lease-expired', handleLeaseExpired);
    es.addEventListener?.('error', handleError);
    if (typeof es.addEventListener !== 'function') {
      es.onopen = handleOpen;
      es.onmessage = handleDelta;
      es.onerror = handleError;
    }
    scheduleIdleCheck();
    return true;
  };

  const noteUserInteraction = () => {
    lastInteractionAtMs = Date.now();
    if (disposed) return;
    if (!es && getVisibilityState() === 'visible' && !fallbackPollingMode) {
      connect();
    } else if (es) {
      scheduleIdleCheck();
    }
  };

  const onVisibilityChange = () => {
    if (getVisibilityState() !== 'visible') {
      closeConnection('visibility_hidden');
    } else if (canConnectNow() && !fallbackPollingMode) {
      connect();
    }
  };

  const onPageHide = () => {
    closeConnection('pagehide');
  };

  doc?.addEventListener?.('visibilitychange', onVisibilityChange);
  targetWindow.addEventListener?.('pagehide', onPageHide);
  targetWindow.addEventListener?.('beforeunload', onPageHide);
  targetWindow.addEventListener?.('pointerdown', noteUserInteraction, {
    passive: true,
  });
  targetWindow.addEventListener?.('keydown', noteUserInteraction, {
    passive: true,
  });
  targetWindow.addEventListener?.('wheel', noteUserInteraction, {
    passive: true,
  });

  if (options.autoConnect !== false && canConnectNow()) {
    connect();
  }

  const api = {
    connect,
    disconnect: () => {
      if (disposed) return;
      disposed = true;
      clearTimers();
      closeConnection('disposed');
      doc?.removeEventListener?.('visibilitychange', onVisibilityChange);
      targetWindow.removeEventListener?.('pagehide', onPageHide);
      targetWindow.removeEventListener?.('beforeunload', onPageHide);
      targetWindow.removeEventListener?.('pointerdown', noteUserInteraction);
      targetWindow.removeEventListener?.('keydown', noteUserInteraction);
      targetWindow.removeEventListener?.('wheel', noteUserInteraction);
      delete targetWindow[SSE_CLIENT_SYMBOL];
      if (targetWindow.olivSseDelta === api) {
        delete targetWindow.olivSseDelta;
      }
    },
    close: closeConnection,
    noteUserInteraction,
    syncVisibility: onVisibilityChange,
    getState() {
      return {
        connected: Boolean(es),
        fallbackPollingMode,
        lastEventId,
        receivedCount,
        lastInteractionAtMs,
        lastDelta,
        visibilityState: getVisibilityState(),
      };
    },
  };

  targetWindow[SSE_CLIENT_SYMBOL] = api;
  targetWindow.olivSseDelta = api;
  return api;
}
