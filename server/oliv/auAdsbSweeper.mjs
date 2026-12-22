/**
 * Stage 3.0.5 — Background Active Sweeper Permanently Disabled
 * (`server/oliv/auAdsbSweeper.mjs`).
 *
 * Replaced by zero-contention Passive Server Response Tap + Passive Client
 * Session Tap so `server/oliv/` runs ZERO unsolicited background polling
 * timers against `opendata.adsb.fi` or `api.adsb.lol`.
 */

import { readResponseJsonCapped } from '../providers/common/http.js';
import {
  ADSB_FI_V3_BASE,
  OLIV_PLANETARY_USER_AGENT,
} from './adsbFeedShield.mjs';
import { normalizeReadsbPointResponse } from './resilientProxies.mjs';

export const AU_SWEEPER_ENABLED_DEFAULT = false;
export const AU_SWEEPER_MAX_DIST_NM = 250;
export const AU_SWEEPER_INTERVAL_MS = 8_000;
export const AU_SWEEPER_IDLE_PAUSE_MS = 5 * 60_000; // 5 minutes
export const AU_SWEEPER_TIMEOUT_MS = 3_500;
export const AU_SWEEPER_ADSB_FI_V3_BASE = ADSB_FI_V3_BASE;
export const AU_SWEEPER_ADSB_FI_V2_BASE = ADSB_FI_V3_BASE;
export const AU_SWEEPER_ADSB_LOL_POINT_BASE = 'https://api.adsb.lol/v2/point';

export const AU_SWEEPER_HUBS = Object.freeze([
  Object.freeze({ code: 'ADL', name: 'Adelaide', lat: -34.95, lon: 138.53 }),
  Object.freeze({ code: 'MEL', name: 'Melbourne', lat: -37.67, lon: 144.84 }),
  Object.freeze({ code: 'SYD', name: 'Sydney', lat: -33.95, lon: 151.18 }),
  Object.freeze({ code: 'BNE', name: 'Brisbane', lat: -27.38, lon: 153.12 }),
  Object.freeze({ code: 'PER', name: 'Perth', lat: -31.94, lon: 115.97 }),
  Object.freeze({ code: 'DRW', name: 'Darwin', lat: -12.41, lon: 130.88 }),
]);

const SWEEPER_USER_AGENT = OLIV_PLANETARY_USER_AGENT;
const MAX_SWEEP_BYTES = 6 * 1024 * 1024;
const ADSB_FI_COOLDOWN_MS = 60_000;
const ADSB_LOL_COOLDOWN_MS = 15_000;

/**
 * Clamp requested sweep radius strictly to `[10, 250]` nautical miles.
 */
export function clampSweeperDistNm(rawDistNm = AU_SWEEPER_MAX_DIST_NM) {
  const n = Number(rawDistNm);
  if (!Number.isFinite(n) || n <= 0) return AU_SWEEPER_MAX_DIST_NM;
  return Math.max(10, Math.min(AU_SWEEPER_MAX_DIST_NM, Math.round(n)));
}

/**
 * Create the disabled-by-default Australian ADS-B sweeper shim.
 * Stage 3.0.5 disables all unsolicited background polling timers by default
 * (`enabled = false`); zero timers are scheduled on boot or activity.
 */
export function createAustraliaAdsbSweeper({
  trackRecorder = null,
  onStates = null,
  env = () => process.env,
  fetchImpl = (...args) => globalThis.fetch(...args),
  now = () => Date.now(),
  hubs = AU_SWEEPER_HUBS,
  distNm = AU_SWEEPER_MAX_DIST_NM,
  intervalMs = AU_SWEEPER_INTERVAL_MS,
  idlePauseMs = AU_SWEEPER_IDLE_PAUSE_MS,
  timeoutMs = AU_SWEEPER_TIMEOUT_MS,
  enabled = AU_SWEEPER_ENABLED_DEFAULT,
} = {}) {
  const effectiveDistNm = clampSweeperDistNm(distNm);
  const effectiveIntervalMs = Math.max(
    1_100,
    Number(intervalMs) || AU_SWEEPER_INTERVAL_MS,
  );
  const effectiveIdleMs = Math.max(
    1_000,
    Number(idlePauseMs) || AU_SWEEPER_IDLE_PAUSE_MS,
  );
  const hubList =
    Array.isArray(hubs) && hubs.length > 0 ? hubs : AU_SWEEPER_HUBS;

  let timer = null;
  let timerUnrefCalled = false;
  let active = false;
  let pausedByIdle = false;
  let inFlight = false;
  let lastActivityAt = -Infinity;
  let nextHubIndex = 0;
  let sweepsCompleted = 0;
  let aircraftRecorded = 0;
  let lastSweepAt = 0;
  let lastHub = null;
  let lastProvider = null;
  let adsbFiCooldownUntil = 0;
  let adsbLolCooldownUntil = 0;

  function isDisabledByEnv() {
    if (!enabled) return true;
    const currentEnv = env?.() || {};
    return currentEnv.OLIV_STATELESS_NO_CACHE === '1';
  }

  function stop({ idle = false } = {}) {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    active = false;
    if (idle) pausedByIdle = true;
  }

  function scheduleNextTick() {
    if (!active || timer !== null || isDisabledByEnv()) return;
    const handle = setTimeout(() => {
      timer = null;
      void tick();
    }, effectiveIntervalMs);
    if (typeof handle?.unref === 'function') {
      handle.unref();
      timerUnrefCalled = true;
    }
    timer = handle;
  }

  async function fetchHubStates(hub) {
    const nowMs = now();
    const candidates = [];
    if (nowMs >= adsbFiCooldownUntil) {
      candidates.push({
        provider: 'adsb_fi_v2',
        url: `${AU_SWEEPER_ADSB_FI_V2_BASE}/lat/${hub.lat}/lon/${hub.lon}/dist/${effectiveDistNm}`,
      });
    }
    if (nowMs >= adsbLolCooldownUntil) {
      candidates.push({
        provider: 'adsb_lol_v2',
        url: `${AU_SWEEPER_ADSB_LOL_POINT_BASE}/${hub.lat}/${hub.lon}/${effectiveDistNm}`,
      });
    }

    for (const cand of candidates) {
      try {
        const signal = AbortSignal.timeout(timeoutMs);
        const resp = await fetchImpl(cand.url, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'User-Agent': SWEEPER_USER_AGENT,
          },
          signal,
        });
        if (!resp.ok) {
          void resp.body?.cancel?.().catch?.(() => {});
          if (
            cand.provider === 'adsb_fi_v2' &&
            (resp.status === 429 || (resp.status >= 400 && resp.status < 500))
          ) {
            adsbFiCooldownUntil = now() + ADSB_FI_COOLDOWN_MS;
          } else if (cand.provider === 'adsb_lol_v2' && resp.status === 429) {
            adsbLolCooldownUntil = now() + ADSB_LOL_COOLDOWN_MS;
          }
          continue;
        }
        const raw = await readResponseJsonCapped(resp, MAX_SWEEP_BYTES, signal);
        const normalized = normalizeReadsbPointResponse(raw);
        if (Array.isArray(normalized?.states)) {
          return {
            provider: cand.provider,
            url: cand.url,
            states: normalized.states,
            time: normalized.time || Math.floor(now() / 1000),
          };
        }
      } catch {
        /* try secondary provider */
      }
    }
    return null;
  }

  /**
   * Poll exactly one hub in round-robin order (`dist <= 250 nm`) — disabled by
   * default in Stage 3.0.5 so zero unsolicited ADS-B sweeps occur.
   */
  async function sweepOnce() {
    if (isDisabledByEnv()) {
      return {
        ok: false,
        disabled: true,
        reason: 'stage305_passive_tap_replaced_active_sweeper',
        recorded: 0,
      };
    }
    if (inFlight) return { ok: false, skipped: 'in_flight' };
    const hub = hubList[nextHubIndex % hubList.length];
    nextHubIndex = (nextHubIndex + 1) % hubList.length;
    inFlight = true;
    try {
      const result = await fetchHubStates(hub);
      lastSweepAt = now();
      lastHub = hub.code;
      if (!result) {
        return {
          ok: false,
          hub: hub.code,
          distNm: effectiveDistNm,
          recorded: 0,
        };
      }
      sweepsCompleted += 1;
      lastProvider = result.provider;
      let recorded = 0;
      if (result.states.length > 0) {
        if (typeof trackRecorder?.recordFlightStates === 'function') {
          recorded = trackRecorder.recordFlightStates(
            result.states,
            lastSweepAt,
          );
          aircraftRecorded += recorded;
        }
        if (typeof onStates === 'function') {
          onStates(result.states, result.time, result.provider);
        }
      }
      return {
        ok: true,
        hub: hub.code,
        distNm: effectiveDistNm,
        provider: result.provider,
        url: result.url,
        stateCount: result.states.length,
        recorded,
      };
    } finally {
      inFlight = false;
    }
  }

  async function tick() {
    const nowMs = now();
    if (isDisabledByEnv() || nowMs - lastActivityAt > effectiveIdleMs) {
      stop({ idle: true });
      return {
        paused: true,
        disabled: isDisabledByEnv(),
        reason: isDisabledByEnv()
          ? 'stage305_passive_tap_replaced_active_sweeper'
          : 'idle_timeout',
      };
    }
    const outcome = await sweepOnce();
    if (active && now() - lastActivityAt <= effectiveIdleMs) {
      scheduleNextTick();
    } else if (active) {
      stop({ idle: true });
    }
    return outcome;
  }

  /**
   * Record live client activity. Strictly returns `false` with ZERO timers
   * created when disabled (Stage 3.0.5 default).
   */
  function touchActivity(atMs = now()) {
    lastActivityAt = atMs;
    if (isDisabledByEnv()) return false;
    pausedByIdle = false;
    if (!active) {
      active = true;
      scheduleNextTick();
    }
    return true;
  }

  function getStats(atMs = now()) {
    const idleElapsedMs = Number.isFinite(lastActivityAt)
      ? Math.max(0, atMs - lastActivityAt)
      : Infinity;
    return {
      active,
      disabled: isDisabledByEnv(),
      pausedByIdle,
      timerUnrefCalled,
      hubCount: hubList.length,
      hubs: hubList.map((h) => h.code),
      distNm: effectiveDistNm,
      maxDistNm: AU_SWEEPER_MAX_DIST_NM,
      intervalMs: effectiveIntervalMs,
      idlePauseMs: effectiveIdleMs,
      nextHubIndex,
      sweepsCompleted,
      aircraftRecorded,
      lastSweepAt,
      lastHub,
      lastProvider,
      idleElapsedMs: Number.isFinite(idleElapsedMs) ? idleElapsedMs : null,
    };
  }

  return {
    touchActivity,
    sweepOnce,
    tick,
    stop,
    getStats,
  };
}
