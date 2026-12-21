/**
 * 3-Minute Background Auto-Hibernate Billing Guard for O.L.I.V. OMNI.
 *
 * Google Cloud Run bills continuous CPU/RAM whenever a WebSocket or periodic
 * polling loop stays active. After `180000ms` (3 minutes) of the document being
 * hidden (`visibilitychange` / `pagehide`), this guard enters hibernate mode:
 *  - Sets `data-oliv-hibernated="true"` on `document.documentElement` & `body`.
 *  - Closes tracked background WebSockets (e.g. Open Waters AIS streams and
 *    reconnect loops) & EventSources, and notifies `/api/vessels/hibernate`.
 *  - Pauses registered periodic live-feed polling timers & active GPS watches.
 *
 * Strict Bypass Conditions (NEVER hibernates):
 *  - Gemini Live Voice is active (`data-oliv-hud-state="voice"` or active voice session).
 *  - Unattended / 4K TV Command Mode is enabled (`window.olivKeepAwake === true`,
 *    URL query `?tv=1`, or persisted vault preference `keep_awake`).
 *
 * Immediately resumes on `'visible'` / `'focus'` / `'pageshow'`, reconnecting
 * paused hooks and displaying a non-blocking `RESUMING LIVE TELEMETRY` HUD toast.
 *
 * Pure browser ESM with zero Node builtins or `server/` imports.
 */

export const HIBERNATE_DELAY_MS = 180_000; // 3 minutes
const HIBERNATE_SYMBOL = Symbol.for('oliv.hibernateGuardInstalled');
const KEEP_AWAKE_PREF_ID = 'keep_awake';
const KEEP_AWAKE_STORAGE_KEY = 'oliv.keepAwake';
const POLL_INTERVAL_MIN_MS = 2000;

function readQueryKeepAwake(targetWindow) {
  try {
    const search = String(targetWindow?.location?.search || '');
    if (!search) return false;
    const params = new URLSearchParams(search);
    const tv = String(params.get('tv') || '')
      .trim()
      .toLowerCase();
    return tv === '1' || tv === 'true' || tv === 'yes';
  } catch {
    return false;
  }
}

function readStoredKeepAwake(targetWindow) {
  try {
    return (
      targetWindow?.localStorage?.getItem?.(KEEP_AWAKE_STORAGE_KEY) === '1'
    );
  } catch {
    return false;
  }
}

function writeStoredKeepAwake(targetWindow, enabled) {
  try {
    if (enabled) {
      targetWindow?.localStorage?.setItem?.(KEEP_AWAKE_STORAGE_KEY, '1');
    } else {
      targetWindow?.localStorage?.removeItem?.(KEEP_AWAKE_STORAGE_KEY);
    }
  } catch {
    /* localStorage optional */
  }
}

/**
 * Determine whether Gemini Live Voice is currently active on the HUD.
 */
export function isVoiceHibernateBypassActive(doc) {
  if (!doc) return false;
  if (doc.documentElement?.getAttribute?.('data-oliv-hud-state') === 'voice') {
    return true;
  }
  const hudLogo = doc.querySelector?.('#title-bar .title-logo');
  if (hudLogo?.getAttribute?.('data-oliv-hud-state') === 'voice') {
    return true;
  }
  const voiceCtrl = doc.getElementById?.('gev-voice-control');
  if (voiceCtrl?.getAttribute?.('data-assistant-mode') === 'voice') {
    const status = String(voiceCtrl.getAttribute('data-status') || '')
      .trim()
      .toLowerCase();
    if (
      status &&
      status !== 'idle' &&
      status !== 'disconnected' &&
      status !== 'closed' &&
      status !== 'stopped' &&
      status !== 'error'
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Show a brief, non-blocking O.L.I.V. HUD status toast (shared across Step 1E
 * modules for hibernate resume, GPS coarse fixes, and local vault pins).
 */
export function showOlivHudToast(
  doc,
  message,
  { durationMs = 3200, tone = 'cyan' } = {},
) {
  if (!doc?.body || !message) return null;
  let toast = doc.getElementById?.('oliv-hud-toast');
  if (!toast) {
    toast = doc.createElement('div');
    toast.id = 'oliv-hud-toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    toast.setAttribute('aria-atomic', 'true');
    Object.assign(toast.style, {
      position: 'fixed',
      left: '50%',
      top: 'max(66px, calc(env(safe-area-inset-top, 0px) + 60px))',
      transform: 'translateX(-50%)',
      zIndex: '1400',
      maxWidth: 'min(92vw, 440px)',
      padding: '8px 14px',
      borderRadius: '999px',
      background: 'rgba(8, 12, 20, 0.94)',
      border: '1px solid rgba(0, 229, 255, 0.48)',
      boxShadow: '0 10px 28px rgba(0, 0, 0, 0.55)',
      color: '#e8f4fa',
      fontFamily: "ui-monospace, 'JetBrains Mono', monospace",
      fontSize: '11px',
      fontWeight: '600',
      letterSpacing: '0.09em',
      textAlign: 'center',
      pointerEvents: 'none',
      backdropFilter: 'blur(12px)',
      transition: 'opacity 220ms ease',
      opacity: '0',
    });
    doc.body.appendChild(toast);
  }
  toast.style.borderColor =
    tone === 'gold' ? 'rgba(212, 175, 55, 0.72)' : 'rgba(0, 229, 255, 0.48)';
  toast.replaceChildren?.();
  toast.textContent = String(message);
  toast.setAttribute('data-tone', tone);
  toast.hidden = false;
  toast.style.opacity = '1';
  doc.body.setAttribute?.('data-oliv-toast-active', 'true');

  const win = doc.defaultView || globalThis;
  const clearT =
    typeof win.clearTimeout === 'function'
      ? win.clearTimeout.bind(win)
      : clearTimeout;
  const setT =
    typeof win.setTimeout === 'function'
      ? win.setTimeout.bind(win)
      : setTimeout;

  if (toast._olivHideTimer) {
    clearT(toast._olivHideTimer);
  }
  toast._olivHideTimer = setT(() => {
    toast.style.opacity = '0';
    toast.hidden = true;
    doc.body?.removeAttribute?.('data-oliv-toast-active');
    toast._olivHideTimer = null;
  }, durationMs);
  return toast;
}

/**
 * Install the 3-minute background auto-hibernate controller on `targetWindow`.
 */
export function installHibernateGuard(
  targetWindow = globalThis,
  {
    delayMs = HIBERNATE_DELAY_MS,
    vault = null,
    toastDurationMs = 3200,
    wrapTimers = true,
    wrapSockets = true,
  } = {},
) {
  const doc = targetWindow?.document;
  if (!targetWindow || !doc) {
    return {
      isHibernated: () => false,
      isKeepAwake: () => false,
      setKeepAwake: async () => false,
      registerHook: () => () => {},
      enterHibernate: () => false,
      exitHibernate: () => false,
      disconnect: () => {},
    };
  }
  if (targetWindow[HIBERNATE_SYMBOL]) {
    return targetWindow[HIBERNATE_SYMBOL];
  }

  let disposed = false;
  let hibernated = false;
  let countdownTimer = null;
  let keepAwake = Boolean(
    targetWindow.olivKeepAwake === true ||
    readQueryKeepAwake(targetWindow) ||
    readStoredKeepAwake(targetWindow),
  );
  const hooks = new Set();
  const trackedSockets = new Set();
  const trackedEventSources = new Set();
  const deferredIntervals = new Set();

  const scheduleTimer =
    typeof targetWindow.setTimeout === 'function'
      ? targetWindow.setTimeout.bind(targetWindow)
      : setTimeout;
  const cancelTimer =
    typeof targetWindow.clearTimeout === 'function'
      ? targetWindow.clearTimeout.bind(targetWindow)
      : clearTimeout;

  const syncKeepAwakeDom = () => {
    targetWindow.olivKeepAwake = keepAwake;
    if (globalThis !== targetWindow) {
      globalThis.olivKeepAwake = keepAwake;
    }
    if (keepAwake) {
      doc.documentElement?.setAttribute?.('data-oliv-keep-awake', 'true');
    } else {
      doc.documentElement?.removeAttribute?.('data-oliv-keep-awake');
    }
  };
  syncKeepAwakeDom();

  const shouldBypassHibernate = () => {
    if (targetWindow.olivKeepAwake === true || keepAwake) return true;
    if (readQueryKeepAwake(targetWindow)) return true;
    if (isVoiceHibernateBypassActive(doc)) return true;
    return false;
  };

  // Hydrate persisted keep-awake preference asynchronously from olivVault.
  const activeVault = vault || targetWindow.olivVault || null;
  if (activeVault?.getPreference) {
    void activeVault
      .getPreference(KEEP_AWAKE_PREF_ID, null)
      .then((stored) => {
        if (disposed || stored === null || stored === undefined) return;
        if (stored === true || readQueryKeepAwake(targetWindow)) {
          keepAwake = true;
          syncKeepAwakeDom();
          clearCountdown();
          if (hibernated) exitHibernate({ silent: true });
        }
      })
      .catch(() => {
        /* vault hydration optional */
      });
  }

  // Non-invasive WebSocket tracker so background streams (Open Waters AIS, etc.)
  // close cleanly when hibernating and do not reconnect while hidden.
  const NativeWebSocket = wrapSockets ? targetWindow.WebSocket : null;
  if (typeof NativeWebSocket === 'function') {
    const TrackedWebSocket = function OlIvTrackedWebSocket(url, protocols) {
      if (hibernated && !shouldBypassHibernate()) {
        // Defer/short-circuit background reconnect loops during hibernate
        const stub = {
          url: String(url || ''),
          readyState: 3,
          CONNECTING: 0,
          OPEN: 1,
          CLOSING: 2,
          CLOSED: 3,
          close() {},
          send() {},
          addEventListener() {},
          removeEventListener() {},
        };
        queueMicrotask(() => {
          try {
            stub.onclose?.({ code: 4001, reason: 'oliv-hibernated' });
          } catch {
            /* noop */
          }
        });
        return stub;
      }
      const ws =
        protocols !== undefined
          ? new NativeWebSocket(url, protocols)
          : new NativeWebSocket(url);
      trackedSockets.add(ws);
      ws.addEventListener?.(
        'close',
        () => {
          trackedSockets.delete(ws);
        },
        { once: true },
      );
      return ws;
    };
    TrackedWebSocket.prototype = NativeWebSocket.prototype;
    TrackedWebSocket.CONNECTING = NativeWebSocket.CONNECTING ?? 0;
    TrackedWebSocket.OPEN = NativeWebSocket.OPEN ?? 1;
    TrackedWebSocket.CLOSING = NativeWebSocket.CLOSING ?? 2;
    TrackedWebSocket.CLOSED = NativeWebSocket.CLOSED ?? 3;
    try {
      targetWindow.WebSocket = TrackedWebSocket;
    } catch {
      /* read-only in some environments */
    }
  }

  const NativeEventSource = wrapSockets ? targetWindow.EventSource : null;
  if (typeof NativeEventSource === 'function') {
    const TrackedEventSource = function OlIvTrackedEventSource(url, init) {
      const es = new NativeEventSource(url, init);
      trackedEventSources.add(es);
      return es;
    };
    TrackedEventSource.prototype = NativeEventSource.prototype;
    try {
      targetWindow.EventSource = TrackedEventSource;
    } catch {
      /* read-only in some environments */
    }
  }

  // Non-invasive periodic polling pause: intervals >= 2000ms skip ticks while
  // hibernated and immediately run once on visible resume.
  const nativeSetInterval =
    wrapTimers && typeof targetWindow.setInterval === 'function'
      ? targetWindow.setInterval.bind(targetWindow)
      : null;
  const nativeClearInterval =
    wrapTimers && typeof targetWindow.clearInterval === 'function'
      ? targetWindow.clearInterval.bind(targetWindow)
      : null;
  const intervalCallbacks = new Map();

  if (nativeSetInterval && nativeClearInterval) {
    try {
      targetWindow.setInterval = (fn, ms, ...args) => {
        const numericMs = Number(ms) || 0;
        if (typeof fn !== 'function' || numericMs < POLL_INTERVAL_MIN_MS) {
          return nativeSetInterval(fn, ms, ...args);
        }
        const wrapped = () => {
          if (hibernated && !shouldBypassHibernate()) {
            deferredIntervals.add(fn);
            return;
          }
          fn(...args);
        };
        const id = nativeSetInterval(wrapped, ms);
        intervalCallbacks.set(id, { fn, args });
        return id;
      };
      targetWindow.clearInterval = (id) => {
        const entry = intervalCallbacks.get(id);
        if (entry) {
          deferredIntervals.delete(entry.fn);
          intervalCallbacks.delete(id);
        }
        return nativeClearInterval(id);
      };
    } catch {
      /* read-only timers */
    }
  }

  const clearCountdown = () => {
    if (countdownTimer !== null) {
      cancelTimer(countdownTimer);
      countdownTimer = null;
    }
  };

  const enterHibernate = () => {
    if (disposed || hibernated || shouldBypassHibernate()) return false;
    hibernated = true;
    clearCountdown();
    doc.documentElement?.setAttribute?.('data-oliv-hibernated', 'true');
    doc.body?.setAttribute?.('data-oliv-hibernated', 'true');

    // Close open background WebSockets & EventSources
    for (const ws of [...trackedSockets]) {
      try {
        ws.close?.(1000, 'oliv-hibernate');
      } catch {
        /* ignore close errors */
      }
      trackedSockets.delete(ws);
    }
    for (const es of [...trackedEventSources]) {
      try {
        es.close?.();
      } catch {
        /* ignore close errors */
      }
      trackedEventSources.delete(es);
    }

    // Hint Cloud Run Open Waters AIS relay to close upstream WS immediately
    try {
      if (
        typeof targetWindow.navigator?.sendBeacon === 'function' &&
        /^https?:$/i.test(String(targetWindow.location?.protocol || ''))
      ) {
        targetWindow.navigator.sendBeacon('/api/vessels/hibernate');
      }
    } catch {
      /* beacon optional */
    }

    for (const hook of hooks) {
      try {
        hook.onHibernate?.();
      } catch {
        /* isolate hook failures */
      }
    }

    try {
      const EvCtor = targetWindow.CustomEvent || globalThis.CustomEvent;
      if (typeof EvCtor === 'function') {
        targetWindow.dispatchEvent?.(
          new EvCtor('oliv:hibernate', { detail: { hibernated: true } }),
        );
      }
    } catch {
      /* custom event optional */
    }
    return true;
  };

  const exitHibernate = ({ silent = false } = {}) => {
    clearCountdown();
    if (!hibernated) return false;
    hibernated = false;
    doc.documentElement?.removeAttribute?.('data-oliv-hibernated');
    doc.body?.removeAttribute?.('data-oliv-hibernated');

    for (const hook of hooks) {
      try {
        hook.onResume?.();
      } catch {
        /* isolate hook failures */
      }
    }

    // Re-trigger any polling loops that skipped ticks while hibernated
    const pending = [...deferredIntervals];
    deferredIntervals.clear();
    for (const cb of pending) {
      try {
        cb();
      } catch {
        /* isolate callback errors */
      }
    }

    try {
      const EvCtor = targetWindow.CustomEvent || globalThis.CustomEvent;
      if (typeof EvCtor === 'function') {
        targetWindow.dispatchEvent?.(
          new EvCtor('oliv:resume', { detail: { hibernated: false } }),
        );
      }
    } catch {
      /* custom event optional */
    }

    if (!silent) {
      // i18n-ignore: O.L.I.V. hibernate resume status toast
      showOlivHudToast(doc, 'RESUMING LIVE TELEMETRY', {
        durationMs: toastDurationMs,
        tone: 'cyan',
      });
    }
    return true;
  };

  const startCountdown = () => {
    if (disposed || hibernated) {
      clearCountdown();
      return;
    }
    if (countdownTimer !== null) return;
    countdownTimer = scheduleTimer(() => {
      countdownTimer = null;
      if (disposed) return;
      if (doc.visibilityState === 'visible') return;
      if (shouldBypassHibernate()) {
        // Re-check periodically in case Voice ends while still hidden
        startCountdown();
        return;
      }
      enterHibernate();
    }, delayMs);
  };

  const onVisibilityChange = () => {
    if (disposed) return;
    if (doc.visibilityState === 'hidden') {
      startCountdown();
    } else if (doc.visibilityState === 'visible') {
      exitHibernate();
    }
  };

  const onPageHide = () => {
    if (disposed) return;
    startCountdown();
  };

  const onFocusOrShow = () => {
    if (disposed) return;
    if (doc.visibilityState !== 'hidden') {
      exitHibernate();
    }
  };

  doc.addEventListener?.('visibilitychange', onVisibilityChange);
  targetWindow.addEventListener?.('pagehide', onPageHide);
  targetWindow.addEventListener?.('pageshow', onFocusOrShow);
  targetWindow.addEventListener?.('focus', onFocusOrShow);

  // If already hidden at install time, start countdown immediately
  if (doc.visibilityState === 'hidden') {
    startCountdown();
  }

  const controller = {
    delayMs,
    isHibernated: () => hibernated,
    isKeepAwake: () =>
      Boolean(targetWindow.olivKeepAwake === true || keepAwake),
    shouldBypassHibernate,
    async setKeepAwake(enabled) {
      keepAwake = Boolean(enabled);
      syncKeepAwakeDom();
      writeStoredKeepAwake(targetWindow, keepAwake);
      if (keepAwake) {
        clearCountdown();
        if (hibernated) exitHibernate({ silent: true });
      } else if (doc.visibilityState === 'hidden') {
        startCountdown();
      }
      const v = vault || targetWindow.olivVault;
      if (v?.setPreference) {
        await v.setPreference(KEEP_AWAKE_PREF_ID, keepAwake).catch(() => null);
      }
      return keepAwake;
    },
    registerHook(hook) {
      if (!hook || typeof hook !== 'object') return () => {};
      hooks.add(hook);
      return () => hooks.delete(hook);
    },
    enterHibernate,
    exitHibernate,
    disconnect() {
      if (disposed) return;
      disposed = true;
      clearCountdown();
      doc.removeEventListener?.('visibilitychange', onVisibilityChange);
      targetWindow.removeEventListener?.('pagehide', onPageHide);
      targetWindow.removeEventListener?.('pageshow', onFocusOrShow);
      targetWindow.removeEventListener?.('focus', onFocusOrShow);
      if (NativeWebSocket) {
        try {
          targetWindow.WebSocket = NativeWebSocket;
        } catch {
          /* ignore */
        }
      }
      if (NativeEventSource) {
        try {
          targetWindow.EventSource = NativeEventSource;
        } catch {
          /* ignore */
        }
      }
      if (nativeSetInterval) {
        try {
          targetWindow.setInterval = nativeSetInterval;
        } catch {
          /* ignore */
        }
      }
      if (nativeClearInterval) {
        try {
          targetWindow.clearInterval = nativeClearInterval;
        } catch {
          /* ignore */
        }
      }
      hooks.clear();
      trackedSockets.clear();
      trackedEventSources.clear();
      deferredIntervals.clear();
      intervalCallbacks.clear();
      doc.documentElement?.removeAttribute?.('data-oliv-hibernated');
      doc.body?.removeAttribute?.('data-oliv-hibernated');
      delete targetWindow[HIBERNATE_SYMBOL];
      if (targetWindow.olivHibernate === controller) {
        delete targetWindow.olivHibernate;
      }
    },
  };

  targetWindow[HIBERNATE_SYMBOL] = controller;
  targetWindow.olivHibernate = controller;
  return controller;
}
