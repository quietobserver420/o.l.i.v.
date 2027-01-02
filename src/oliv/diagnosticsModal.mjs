/**
 * Stage 3.0.2 — Built-In WebAPK Provider & Feed Diagnostics Modal
 * (`src/oliv/diagnosticsModal.mjs`).
 *
 * Strictly isolated pure browser ES module:
 *  - Boots strictly `closed` (`hidden`, zero closed-boot HUD footprint).
 *  - Launched from `O.L.I.V. Sovereign Command` (`Provider & Feed Diagnostics`)
 *    AND the compact `Diagnostics` button in `Chronos & Ophis Studio` Tab 4.
 *  - Queries `/api/oliv/chronos/health` + `/api/oliv/diagnostics/ping`.
 *  - Renders strictly boolean `CONFIGURED` vs `MISSING_ENV` pills across all
 *    12 Cloud Run environment keys (zero secret values or prefixes ever shown)
 *    plus 1-tap `Run Live Feed Check` reporting reachability, HTTP status, and
 *    latency (`ms`).
 */

const DIAG_SYMBOL = Symbol.for('oliv.diagnosticsModal.v302');
const STYLE_ID = 'oliv-diagnostics-style';
const MODAL_ID = 'oliv-diagnostics-modal';

export const DIAGNOSTIC_ENV_KEYS = Object.freeze([
  'GEMINI_API_KEY',
  'OLIV_ACCESS_KEY',
  'CESIUM_ION_TOKEN',
  'OPENSKY_CLIENT_ID',
  'OPENSKY_CLIENT_SECRET',
  'OPENWATERS_API_KEY',
  'UPSTASH_REDIS_REST_URL',
  'UPSTASH_REDIS_REST_TOKEN',
  'FIRMS_MAP_KEY',
  'OPENAQ_API_KEY',
  'TOMTOM_API_KEY',
  'MAPILLARY_CLIENT_TOKEN',
]);

const DIAG_CSS = `
#${MODAL_ID}[hidden] {
  display: none !important;
  visibility: hidden !important;
  pointer-events: none !important;
}
#${MODAL_ID} {
  position: fixed;
  inset: 0;
  z-index: 1460;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: max(12px, env(safe-area-inset-top, 0px)) 12px max(12px, env(safe-area-inset-bottom, 0px));
  background: rgba(3, 7, 14, 0.84);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  box-sizing: border-box;
  font-family: var(--font-sans, system-ui, -apple-system, sans-serif);
  color: #e2e8f0;
}
#${MODAL_ID} *,
#${MODAL_ID} *::before,
#${MODAL_ID} *::after {
  box-sizing: border-box;
}
#${MODAL_ID} .odm-panel {
  width: min(600px, 100%);
  max-width: 100%;
  max-height: min(88dvh, 720px);
  display: flex;
  flex-direction: column;
  border-radius: 14px;
  border: 1px solid rgba(0, 229, 255, 0.4);
  background: #060b14;
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.82), 0 0 0 1px rgba(212, 175, 55, 0.14) inset;
  overflow: hidden;
}
#${MODAL_ID} .odm-header {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 15px;
  border-bottom: 1px solid rgba(0, 229, 255, 0.22);
  background: #060b14;
}
#${MODAL_ID} .odm-kicker {
  font: 700 9.5px/1.2 var(--font-mono, ui-monospace, monospace);
  letter-spacing: 0.1em;
  color: #d4af37;
  text-transform: uppercase;
}
#${MODAL_ID} .odm-title {
  margin: 2px 0 0;
  font: 700 14.5px/1.25 var(--font-sans, system-ui, sans-serif);
  color: #f8fafc;
}
#${MODAL_ID} .odm-close {
  width: 32px;
  height: 32px;
  flex: 0 0 32px;
  border-radius: 8px;
  border: 1px solid rgba(148, 163, 184, 0.36);
  background: #0f172a;
  color: #e2e8f0;
  font: 700 16px/1 var(--font-mono, ui-monospace, monospace);
  cursor: pointer;
}
#${MODAL_ID} .odm-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 12px 15px 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  -webkit-overflow-scrolling: touch;
}
#${MODAL_ID} .odm-section-title {
  margin: 0;
  font: 700 11px/1.25 var(--font-mono, ui-monospace, monospace);
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #d4af37;
}
#${MODAL_ID} .odm-helper {
  margin: 0;
  font: 400 11.5px/1.4 var(--font-sans, system-ui, sans-serif);
  color: #94a3b8;
}
#${MODAL_ID} .odm-keys-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
  gap: 6px;
}
@media (max-width: 540px) {
  #${MODAL_ID} .odm-keys-grid {
    grid-template-columns: 1fr;
  }
}
#${MODAL_ID} .odm-key-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 9px;
  border-radius: 8px;
  border: 1px solid rgba(148, 163, 184, 0.18);
  background: #0b1220;
  min-width: 0;
}
#${MODAL_ID} .odm-key-name {
  font: 600 10.5px/1.25 var(--font-mono, ui-monospace, monospace);
  color: #e2e8f0;
  overflow-wrap: anywhere;
  word-break: normal;
}
#${MODAL_ID} .odm-pill {
  flex: 0 0 auto;
  padding: 2px 7px;
  border-radius: 999px;
  font: 700 9.5px/1.3 var(--font-mono, ui-monospace, monospace);
  letter-spacing: 0.04em;
  border: 1px solid rgba(148, 163, 184, 0.35);
  background: rgba(30, 41, 59, 0.85);
  color: #cbd5e1;
}
#${MODAL_ID} .odm-pill-ok {
  border-color: rgba(16, 185, 129, 0.6);
  background: rgba(16, 185, 129, 0.16);
  color: #6ee7b7;
}
#${MODAL_ID} .odm-pill-missing,
#${MODAL_ID} .odm-pill-warn {
  border-color: rgba(245, 158, 11, 0.55);
  background: rgba(245, 158, 11, 0.14);
  color: #fcd34d;
}
#${MODAL_ID} .odm-pill-err {
  border-color: rgba(239, 68, 68, 0.58);
  background: rgba(239, 68, 68, 0.16);
  color: #fca5a5;
}
#${MODAL_ID} .odm-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
#${MODAL_ID} .odm-btn {
  appearance: none;
  border-radius: 8px;
  border: 1px solid rgba(0, 229, 255, 0.5);
  background: rgba(0, 229, 255, 0.16);
  color: #e0faff;
  padding: 8px 12px;
  font: 700 11.5px/1.2 var(--font-mono, ui-monospace, monospace);
  letter-spacing: 0.04em;
  cursor: pointer;
}
#${MODAL_ID} .odm-btn:disabled {
  opacity: 0.55;
  cursor: wait;
}
#${MODAL_ID} .odm-feed-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
#${MODAL_ID} .odm-feed-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid rgba(148, 163, 184, 0.18);
  background: #0b1220;
}
#${MODAL_ID} .odm-feed-meta {
  font: 500 10.5px/1.35 var(--font-mono, ui-monospace, monospace);
  color: #94a3b8;
}
`;

function el(doc, tag, props = {}, children = []) {
  const node = doc.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null) continue;
    if (k === 'className') node.className = v;
    else if (k === 'textContent') node.textContent = String(v);
    else if (k === 'dataset' && typeof v === 'object') {
      for (const [dk, dv] of Object.entries(v)) {
        node.dataset[dk] = String(dv);
      }
    } else if (k in node && k !== 'type') {
      node[k] = v;
    } else {
      node.setAttribute(k, String(v));
    }
  }
  for (const child of children) {
    if (child == null) continue;
    node.appendChild(
      typeof child === 'string' ? doc.createTextNode(child) : child,
    );
  }
  return node;
}

/**
 * Honest feed probe badge classifier:
 *  - Only HTTP `2xx` (`reachable === true` and `!(status >= 400)`) renders green `OK`.
 *  - `403` renders red `WAF_BLOCKED`; `429` renders amber `RATE_LIMITED`;
 *    `timeout` renders amber `TIMEOUT`; any other `>= 400` or unreachable
 *    response renders red `ERROR` (never green `OK · 403` or `OK · 400`).
 */
export function classifyFeedRowBadge(feed = {}) {
  const detail = String(feed?.detail || '')
    .trim()
    .toUpperCase();
  const rawBadge = String(feed?.badge || '')
    .trim()
    .toUpperCase();
  const statusNum =
    feed?.status === null || feed?.status === undefined || feed?.status === ''
      ? NaN
      : Number(feed.status);
  const latencyMs = Number.isFinite(Number(feed?.latencyMs))
    ? Math.max(0, Math.round(Number(feed.latencyMs)))
    : 0;

  if (
    detail === 'MISSING_ENV' ||
    rawBadge === 'MISSING_ENV' ||
    rawBadge === 'OPTIONAL_UNSET' ||
    detail === 'OPTIONAL_NOT_CONFIGURED'
  ) {
    const isOpt =
      rawBadge === 'OPTIONAL_UNSET' || detail === 'OPTIONAL_NOT_CONFIGURED';
    return {
      ok: false,
      badge: isOpt ? 'OPTIONAL_UNSET' : 'MISSING_ENV',
      pillClass: 'odm-pill odm-pill-missing',
      text: isOpt ? 'OPTIONAL · UNSET' : `MISSING_ENV · ${latencyMs}ms`,
    };
  }

  if (
    (rawBadge === 'HOST_OK' ||
      rawBadge === 'READY' ||
      rawBadge === 'STALE_CACHE') &&
    Boolean(feed?.reachable)
  ) {
    return {
      ok: true,
      badge: rawBadge,
      pillClass:
        rawBadge === 'STALE_CACHE'
          ? 'odm-pill odm-pill-warn'
          : 'odm-pill odm-pill-ok',
      text: `${rawBadge}${Number.isFinite(statusNum) ? ` · ${statusNum}` : ''} · ${latencyMs}ms`,
    };
  }

  const isHttpError = Number.isFinite(statusNum) && statusNum >= 400;
  const isOk =
    Boolean(feed?.reachable) &&
    !isHttpError &&
    rawBadge !== 'ERROR' &&
    rawBadge !== 'WAF_BLOCKED' &&
    rawBadge !== 'FIREWALLED' &&
    rawBadge !== 'TIMEOUT' &&
    rawBadge !== 'RATE_LIMITED' &&
    rawBadge !== 'DEGRADED';

  if (isOk) {
    const code = Number.isFinite(statusNum) ? statusNum : 200;
    return {
      ok: true,
      badge: 'OK',
      pillClass: 'odm-pill odm-pill-ok',
      text: `OK · ${code} · ${latencyMs}ms`,
    };
  }

  if (
    rawBadge === 'FIREWALLED' ||
    detail.includes('CLOUD_IP_FIREWALLED') ||
    detail.includes('FIREWALLED')
  ) {
    return {
      ok: false,
      badge: 'FIREWALLED',
      pillClass: 'odm-pill odm-pill-warn',
      text: `FIREWALLED · ${latencyMs}ms`,
    };
  }

  if (
    statusNum === 403 ||
    rawBadge === 'WAF_BLOCKED' ||
    detail === 'WAF_BLOCKED'
  ) {
    return {
      ok: false,
      badge: 'WAF_BLOCKED',
      pillClass: 'odm-pill odm-pill-err',
      text: `WAF_BLOCKED${Number.isFinite(statusNum) ? ` (${statusNum})` : ' (403)'} · ${latencyMs}ms`,
    };
  }

  if (
    statusNum === 429 ||
    rawBadge === 'RATE_LIMITED' ||
    detail === 'RATE_LIMITED'
  ) {
    return {
      ok: false,
      badge: 'RATE_LIMITED',
      pillClass: 'odm-pill odm-pill-warn',
      text: `RATE_LIMITED (429) · ${latencyMs}ms`,
    };
  }

  if (
    rawBadge === 'TIMEOUT' ||
    detail === 'TIMEOUT' ||
    detail.includes('TIMEOUT')
  ) {
    return {
      ok: false,
      badge: 'TIMEOUT',
      pillClass: 'odm-pill odm-pill-warn',
      text: `TIMEOUT · ${latencyMs}ms`,
    };
  }

  const codeSuffix = Number.isFinite(statusNum) ? ` (${statusNum})` : '';
  return {
    ok: false,
    badge: rawBadge === 'DEGRADED' ? 'DEGRADED' : 'ERROR',
    pillClass:
      rawBadge === 'DEGRADED'
        ? 'odm-pill odm-pill-warn'
        : 'odm-pill odm-pill-err',
    text: `${rawBadge === 'DEGRADED' ? 'DEGRADED' : 'ERROR'}${codeSuffix} · ${latencyMs}ms`,
  };
}

/**
 * Install the built-in WebAPK `Provider & Feed Diagnostics` modal on `targetWindow`.
 * Boots strictly closed/hidden (`zero` closed-boot DOM footprint).
 */
export function installDiagnosticsModal(
  targetWindow = globalThis,
  { fetchImpl = null } = {},
) {
  if (!targetWindow?.document) return null;
  if (targetWindow[DIAG_SYMBOL]) return targetWindow[DIAG_SYMBOL];

  const doc = targetWindow.document;
  const doFetch = (...args) => {
    const fn =
      fetchImpl || targetWindow.fetch?.bind(targetWindow) || globalThis.fetch;
    return fn(...args);
  };

  let isOpen = false;
  let disposed = false;
  let lastHealth = null;
  let lastPing = null;
  const refs = {};

  const ensureStyle = () => {
    if (doc.getElementById(STYLE_ID)) return;
    const style = doc.createElement('style');
    style.id = STYLE_ID;
    style.textContent = DIAG_CSS;
    (doc.head || doc.documentElement).appendChild(style);
  };

  const renderEnvKeys = (envKeys = {}) => {
    if (!refs.keysGrid) return;
    refs.keysGrid.replaceChildren();
    let configuredCount = 0;
    for (const keyName of DIAGNOSTIC_ENV_KEYS) {
      const configured = envKeys[keyName] === true;
      if (configured) configuredCount += 1;
      refs.keysGrid.appendChild(
        el(
          doc,
          'div',
          {
            className: 'odm-key-row',
            dataset: { envKey: keyName, configured: String(configured) },
          },
          [
            el(doc, 'span', {
              className: 'odm-key-name',
              textContent: keyName,
            }),
            el(doc, 'span', {
              className: configured
                ? 'odm-pill odm-pill-ok'
                : 'odm-pill odm-pill-missing',
              textContent: configured ? 'CONFIGURED' : 'MISSING_ENV',
            }),
          ],
        ),
      );
    }
    if (refs.summaryNote) {
      // i18n-ignore: O.L.I.V. diagnostics key count summary
      refs.summaryNote.textContent = `${configuredCount}/${DIAGNOSTIC_ENV_KEYS.length} Cloud Run keys configured (boolean flags only · zero secrets exposed)`;
    }
  };

  const renderFeedRowsInto = (
    container,
    rows = [],
    checkedAt = null,
    emptyMsg = '',
  ) => {
    if (!container) return;
    container.replaceChildren();
    if (!Array.isArray(rows) || rows.length === 0) {
      if (emptyMsg) {
        container.appendChild(
          el(doc, 'div', {
            className: 'odm-feed-meta',
            textContent: emptyMsg,
          }),
        );
      }
      return;
    }
    for (const feed of rows) {
      const classified = classifyFeedRowBadge(feed);
      container.appendChild(
        el(
          doc,
          'div',
          {
            className: 'odm-feed-row',
            dataset: {
              feedId: feed.id,
              reachable: String(classified.ok),
              badge: classified.badge,
              status: feed.status ?? '',
            },
          },
          [
            el(doc, 'div', {}, [
              el(doc, 'div', {
                className: 'odm-key-name',
                textContent: feed.label || feed.id,
              }),
              el(doc, 'div', {
                className: 'odm-feed-meta',
                textContent: `${feed.detail || classified.badge}${checkedAt ? ` · ${checkedAt.slice(11, 19)}Z` : ''}`,
              }),
            ]),
            el(doc, 'span', {
              className: classified.pillClass,
              textContent: classified.text,
            }),
          ],
        ),
      );
    }
  };

  const renderFeeds = (
    feeds = [],
    checkedAt = null,
    traceRelay = [],
    telemetryProbes = [],
  ) => {
    renderFeedRowsInto(
      refs.feedList,
      feeds,
      checkedAt,
      'Tap "Run Live Feed Check" to probe opendata.adsb.fi/api/v3, /api/military coalesced shield, adsbdb/adsb.lol routes, Open Waters /v1/ AIS, TomTom live flow, USGS/NOAA CSEP, and Upstash Redis.',
    );
    renderFeedRowsInto(
      refs.traceRelayList,
      traceRelay,
      checkedAt,
      'Tap "Run Live Feed Check" to inspect Passive Breadcrumb Tap + Upstash 6h Store counts, OpenSky OAuth2 Tracks (/tracks/all), globe.adsb.lol ODbL traces, and optional OLIV_EDGE_TRACE_RELAY_URL.',
    );
    renderFeedRowsInto(
      refs.telemetryProbesList,
      telemetryProbes,
      checkedAt,
      'Tap "Run Live Feed Check" to probe LibreWXR Global Radar/Nowcast, BoM 30-Dome Radial Doppler, AviationWeather Global METAR/ISIGMET, KC2G GIRO (~60 Global / AU <4500km), WSPR Live ClickHouse, Adelaide Metro GTFS-RT, and AEMO NEM SA1.',
    );
  };

  const fetchHealth = async () => {
    try {
      const resp = await doFetch('/api/oliv/chronos/health', {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
      if (resp && resp.ok) {
        const data = await resp.json().catch(() => null);
        if (data?.ok) {
          lastHealth = data;
          renderEnvKeys(data.envKeys || {});
          return data;
        }
      }
    } catch {
      /* retain empty state */
    }
    renderEnvKeys({});
    return null;
  };

  const runLiveFeedCheck = async () => {
    if (refs.pingBtn) {
      refs.pingBtn.disabled = true;
      // i18n-ignore: O.L.I.V. diagnostics live probe label
      refs.pingBtn.textContent = 'Probing Live Feeds…';
    }
    try {
      const resp = await doFetch('/api/oliv/diagnostics/ping', {
        method: 'GET',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
      if (resp && resp.ok) {
        const data = await resp.json().catch(() => null);
        if (data?.ok) {
          lastPing = data;
          if (data.envKeys) renderEnvKeys(data.envKeys);
          renderFeeds(
            data.feeds || [],
            data.checkedAt || null,
            data.traceRelay || [],
            data.telemetryProbes || [],
          );
          return data;
        }
      }
      renderFeeds(
        [
          {
            id: 'diagnostics_error',
            label: 'Diagnostics Endpoint', // i18n-ignore: O.L.I.V. diagnostics endpoint label
            reachable: false,
            status: resp?.status ?? null,
            latencyMs: 0,
            detail: `HTTP_${resp?.status ?? 'ERR'}`,
          },
        ],
        null,
        [],
        [],
      );
    } catch {
      renderFeeds(
        [
          {
            id: 'diagnostics_error',
            label: 'Diagnostics Endpoint', // i18n-ignore: O.L.I.V. diagnostics endpoint label
            reachable: false,
            status: null,
            latencyMs: 0,
            detail: 'NETWORK_ERROR',
          },
        ],
        null,
        [],
        [],
      );
    } finally {
      if (refs.pingBtn) {
        refs.pingBtn.disabled = false;
        // i18n-ignore: O.L.I.V. diagnostics live probe label
        refs.pingBtn.textContent = 'Run Live Feed Check';
      }
    }
    return lastPing;
  };

  const ensureDom = () => {
    ensureStyle();
    let modal = doc.getElementById(MODAL_ID);
    if (modal) return modal;

    modal = el(doc, 'div', {
      id: MODAL_ID,
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': 'Provider & Feed Diagnostics',
      hidden: true,
    });
    modal.addEventListener('click', (ev) => {
      if (ev.target === modal) close();
    });

    const closeBtn = el(doc, 'button', {
      id: 'oliv-diag-close',
      type: 'button',
      className: 'odm-close',
      'aria-label': 'Close Provider & Feed Diagnostics',
      textContent: '×',
    });
    closeBtn.addEventListener('click', () => close());

    const summaryNote = el(doc, 'p', {
      id: 'oliv-diag-summary',
      className: 'odm-helper',
      textContent: 'Loading Cloud Run provider configuration…',
    });
    const keysGrid = el(doc, 'div', {
      id: 'oliv-diag-keys-grid',
      className: 'odm-keys-grid',
    });
    const pingBtn = el(doc, 'button', {
      id: 'oliv-diag-run-ping',
      type: 'button',
      className: 'odm-btn',
      textContent: 'Run Live Feed Check',
    });
    pingBtn.addEventListener('click', () => void runLiveFeedCheck());

    const feedList = el(doc, 'div', {
      id: 'oliv-diag-feed-list',
      className: 'odm-feed-list',
    });
    const traceRelayList = el(doc, 'div', {
      id: 'oliv-diag-trace-relay-list',
      className: 'odm-feed-list',
    });
    const telemetryProbesList = el(doc, 'div', {
      id: 'oliv-diag-telemetry-probes-list',
      className: 'odm-feed-list',
    });

    const panel = el(doc, 'div', { className: 'odm-panel' }, [
      el(doc, 'div', { className: 'odm-header' }, [
        el(doc, 'div', {}, [
          el(doc, 'div', {
            className: 'odm-kicker',
            textContent:
              'O.L.I.V. CLOUD RUN TELEMETRY · READ-ONLY BOOLEAN AUDIT',
          }),
          el(doc, 'h2', {
            className: 'odm-title',
            textContent: 'Provider & Feed Diagnostics',
          }),
        ]),
        closeBtn,
      ]),
      el(doc, 'div', { className: 'odm-body' }, [
        el(doc, 'h3', {
          className: 'odm-section-title',
          textContent: 'Cloud Run Environment Keys (12)',
        }),
        summaryNote,
        keysGrid,
        el(doc, 'h3', {
          className: 'odm-section-title',
          textContent: 'Live Upstream Feed Probes (7)',
        }),
        el(doc, 'div', { className: 'odm-actions' }, [pingBtn]),
        feedList,
        el(doc, 'h3', {
          className: 'odm-section-title',
          textContent:
            'Flight Trace Relay (Passive 6h Store / OpenSky OAuth2 / globe.adsb.lol / Edge)',
        }),
        traceRelayList,
        el(doc, 'h3', {
          className: 'odm-section-title',
          // i18n-ignore: O.L.I.V. Weather, RF & Regional telemetry diagnostics heading
          textContent: 'WEATHER, RF & REGIONAL TELEMETRY PROBES (7)',
        }),
        telemetryProbesList,
      ]),
    ]);

    modal.appendChild(panel);
    doc.body.appendChild(modal);

    refs.modal = modal;
    refs.summaryNote = summaryNote;
    refs.keysGrid = keysGrid;
    refs.pingBtn = pingBtn;
    refs.feedList = feedList;
    refs.traceRelayList = traceRelayList;
    refs.telemetryProbesList = telemetryProbesList;
    renderFeeds([], null, [], []);
    return modal;
  };

  const open = async () => {
    if (disposed || !doc.body) return null;
    const modal = ensureDom();
    isOpen = true;
    modal.hidden = false;
    return fetchHealth();
  };

  const close = () => {
    isOpen = false;
    const modal = doc.getElementById(MODAL_ID);
    if (modal) modal.hidden = true;
  };

  const toggle = () => {
    if (isOpen) close();
    else void open();
  };

  const onKeyDown = (ev) => {
    if (isOpen && ev.key === 'Escape') {
      ev.preventDefault();
      close();
    }
  };
  targetWindow.addEventListener?.('keydown', onKeyDown);

  const controller = {
    open,
    close,
    toggle,
    isOpen: () => isOpen,
    fetchHealth,
    runLiveFeedCheck,
    getLastSnapshot: () => ({ health: lastHealth, ping: lastPing }),
    disconnect() {
      if (disposed) return;
      disposed = true;
      close();
      targetWindow.removeEventListener?.('keydown', onKeyDown);
      doc.getElementById(MODAL_ID)?.remove?.();
      doc.getElementById(STYLE_ID)?.remove?.();
      delete targetWindow[DIAG_SYMBOL];
      if (targetWindow.olivDiagnostics === controller) {
        delete targetWindow.olivDiagnostics;
      }
    },
  };

  targetWindow[DIAG_SYMBOL] = controller;
  targetWindow.olivDiagnostics = controller;
  return controller;
}
