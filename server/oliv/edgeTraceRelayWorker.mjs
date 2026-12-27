/**
 * O.L.I.V. Stage 3.0.9 — Dual Cloudflare Worker + Standalone Node 24 Edge Trace Relay
 *
 * Executes the non-GCP historical flight track waterfall from a clean egress IP:
 *   1. `tar1090` Dual-File (`trace_full` + `trace_recent` concurrently) cascade:
 *      `https://globe.adsb.fi` -> `https://globe.theairtraffic.com` -> `https://globe.airplanes.live`
 *   2. Magic-byte-safe Flightradar24 `feed.js` (`bounds=N,S,W,E`) + `clickhandler`
 *   3. OpenSky `/api/tracks/all` (OAuth2 client credentials if configured, else unauthenticated)
 *
 * Zero npm dependencies; uses Web-standard `fetch`, `Request`, `Response`, and
 * `DecompressionStream('gzip')` so the exact same file runs natively as:
 *   - Cloudflare Worker: `export default { async fetch(request, env) { ... } }`
 *   - Standalone Node 24 HTTP server (e.g. Hetzner VPS):
 *       `PORT=8787 OLIV_EDGE_TRACE_RELAY_KEY=<secret> node server/oliv/edgeTraceRelayWorker.mjs`
 */

const FEET_TO_METERS = 0.3048;
const MAX_PAYLOAD_BYTES = 1_500_000;
const TAR1090_TIMEOUT_MS = 2_400;
const FR24_TIMEOUT_MS = 2_400;
const OPENSKY_TIMEOUT_MS = 2_400;

const BROWSER_USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export const EDGE_TAR1090_HOSTS = Object.freeze([
  Object.freeze({
    origin: 'https://globe.adsb.fi',
    source: 'tar1090_adsb_fi',
  }),
  Object.freeze({
    origin: 'https://globe.theairtraffic.com',
    source: 'tar1090_theairtraffic',
  }),
  Object.freeze({
    origin: 'https://globe.airplanes.live',
    source: 'tar1090_airplanes_live',
  }),
]);

const FR24_FEED_URL = 'https://data-cloud.flightradar24.com/zones/fcgi/feed.js';
const FR24_CLICKHANDLER_URL =
  'https://data-live.flightradar24.com/clickhandler/';
const OPENSKY_AUTH_URL =
  'https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token';
const OPENSKY_TRACKS_URL = 'https://opensky-network.org/api/tracks/all';

const PLACEHOLDER_CALLSIGN_RE = /^(0+|N\/?A|NONE|NULL|\?+)$/i;

let cachedOpenSkyToken = '';
let cachedOpenSkyTokenExpiresAt = 0;

function sanitizeCallsign(raw) {
  const clean = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '');
  if (!clean || PLACEHOLDER_CALLSIGN_RE.test(clean)) return '';
  return clean.slice(0, 16);
}

function finiteNum(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function constantTimeEqual(a, b) {
  const s1 = String(a || '');
  const s2 = String(b || '');
  const len = Math.max(s1.length, s2.length);
  let diff = s1.length ^ s2.length;
  for (let i = 0; i < len; i += 1) {
    diff |= (s1.charCodeAt(i) || 0) ^ (s2.charCodeAt(i) || 0);
  }
  return diff === 0;
}

function jsonResponse(payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, X-Oliv-Relay-Key',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      ...extraHeaders,
    },
  });
}

async function gunzipUint8Array(bytes) {
  if (typeof DecompressionStream === 'function') {
    const stream = new Blob([bytes])
      .stream()
      .pipeThrough(new DecompressionStream('gzip'));
    const ab = await new Response(stream).arrayBuffer();
    return new Uint8Array(ab);
  }
  if (typeof process !== 'undefined' && process.versions?.node) {
    const zlib = await import('node:zlib');
    return new Uint8Array(zlib.gunzipSync(bytes));
  }
  throw new Error('gzip_decompression_unavailable');
}

/**
 * Magic-byte-safe JSON decoder: inspects raw payload bytes BEFORE decompressing
 * (`0x1f 0x8b` -> gzip gunzip; `0x7b` `{` or `0x5b` `[` -> plain UTF-8 JSON even
 * when an upstream wrongly sets `Content-Encoding: gzip` on plain JSON).
 */
export async function decodeMagicByteJson(rawBytes) {
  if (!rawBytes || rawBytes.byteLength === 0) return null;
  const bytes =
    rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes);
  let idx = 0;
  while (
    idx < bytes.length &&
    (bytes[idx] === 0x20 ||
      bytes[idx] === 0x09 ||
      bytes[idx] === 0x0a ||
      bytes[idx] === 0x0d)
  ) {
    idx += 1;
  }
  if (idx >= bytes.length) return null;

  let textBytes = bytes;
  if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
    textBytes = await gunzipUint8Array(bytes);
  } else if (bytes[idx] === 0x7b || bytes[idx] === 0x5b) {
    textBytes = bytes;
  }
  const text = new TextDecoder('utf-8').decode(textBytes).trim();
  if (!text || (text[0] !== '{' && text[0] !== '[')) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function readResponseMagicJson(resp, maxBytes = MAX_PAYLOAD_BYTES) {
  const ab = await resp.arrayBuffer();
  if (ab.byteLength === 0 || ab.byteLength > maxBytes) return null;
  return decodeMagicByteJson(new Uint8Array(ab));
}

export function parseTar1090TracePayload(payload, sourceTag = 'tar1090') {
  if (
    !payload ||
    typeof payload !== 'object' ||
    !Array.isArray(payload.trace)
  ) {
    return { callsign: '', points: [] };
  }
  const baseTs = finiteNum(payload.timestamp) || 0;
  let callsign = sanitizeCallsign(
    payload.flight || payload.r || payload.desc || '',
  );
  const points = [];
  for (const row of payload.trace) {
    if (!Array.isArray(row) || row.length < 3) continue;
    const dt = finiteNum(row[0]);
    const lat = finiteNum(row[1]);
    const lon = finiteNum(row[2]);
    if (
      dt === null ||
      lat === null ||
      lon === null ||
      Math.abs(lat) > 90 ||
      Math.abs(lon) > 180
    ) {
      continue;
    }
    const rawAlt = row[3];
    const onGround =
      rawAlt === 'ground' ||
      String(rawAlt || '').toLowerCase() === 'ground' ||
      rawAlt === 0;
    const altFt = onGround ? 0 : finiteNum(rawAlt);
    const speedKt = finiteNum(row[4]);
    const heading = finiteNum(row[5]);
    const meta = row[8] && typeof row[8] === 'object' ? row[8] : null;
    if (!callsign && meta?.flight) {
      callsign = sanitizeCallsign(meta.flight);
    }
    points.push({
      t: Math.floor(baseTs + dt),
      lat,
      lon,
      altMeters:
        altFt !== null ? Math.max(0, Math.round(altFt * FEET_TO_METERS)) : 0,
      ...(speedKt !== null ? { speed: speedKt } : {}),
      ...(heading !== null ? { heading } : {}),
      onGround,
      source: sourceTag,
    });
  }
  return { callsign, points };
}

export function mergeChronologicalPoints(pointLists = []) {
  const all = [];
  for (const list of pointLists) {
    if (!Array.isArray(list)) continue;
    for (const pt of list) {
      if (
        pt &&
        Number.isFinite(pt.t) &&
        Number.isFinite(pt.lat) &&
        Number.isFinite(pt.lon)
      ) {
        all.push(pt);
      }
    }
  }
  all.sort((a, b) => a.t - b.t);
  const deduped = [];
  for (const pt of all) {
    const prev = deduped[deduped.length - 1];
    if (
      prev &&
      Math.abs(pt.t - prev.t) <= 2 &&
      Math.abs(pt.lat - prev.lat) < 0.0002 &&
      Math.abs(pt.lon - prev.lon) < 0.0002
    ) {
      continue;
    }
    deduped.push(pt);
  }
  return deduped;
}

async function fetchTar1090HostDual(
  icao24,
  host,
  { fetchImpl, timeoutMs = TAR1090_TIMEOUT_MS },
) {
  const suffix = icao24.slice(-2);
  const fullUrl = `${host.origin}/data/traces/${suffix}/trace_full_${icao24}.json`;
  const recentUrl = `${host.origin}/data/traces/${suffix}/trace_recent_${icao24}.json`;
  const headers = {
    Accept: 'application/json, */*; q=0.1',
    'User-Agent': BROWSER_USER_AGENT,
    Referer: `${host.origin}/`,
  };
  const fetchOne = async (url) => {
    try {
      const resp = await fetchImpl(url, {
        headers,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!resp.ok) {
        void resp.body?.cancel?.().catch?.(() => {});
        return null;
      }
      const json = await readResponseMagicJson(resp);
      return parseTar1090TracePayload(json, host.source);
    } catch {
      return null;
    }
  };
  const [fullRes, recentRes] = await Promise.all([
    fetchOne(fullUrl),
    fetchOne(recentUrl),
  ]);
  const merged = mergeChronologicalPoints([
    fullRes?.points || [],
    recentRes?.points || [],
  ]);
  const callsign = recentRes?.callsign || fullRes?.callsign || '';
  return { points: merged, callsign, source: host.source };
}

async function fetchFr24Fallback(
  { icao24, callsign, lat, lon },
  { fetchImpl, timeoutMs = FR24_TIMEOUT_MS },
) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return { points: [], origin: null, destination: null, callsign: '' };
  }
  const north = Math.min(90, lat + 1.2).toFixed(3);
  const south = Math.max(-90, lat - 1.2).toFixed(3);
  const west = Math.max(-180, lon - 1.2).toFixed(3);
  const east = Math.min(180, lon + 1.2).toFixed(3);
  const feedUrl = `${FR24_FEED_URL}?bounds=${north},${south},${west},${east}&faa=1&satellite=1&mlat=1&flarm=1&adsb=1&gnd=1&air=1&vehicles=0&estimated=1&maxage=14400&gliders=1&stats=0`;
  const headers = {
    'User-Agent': BROWSER_USER_AGENT,
    Accept: 'application/json, text/javascript, */*; q=0.01',
    Origin: 'https://www.flightradar24.com',
    Referer: 'https://www.flightradar24.com/',
  };

  let feedData = null;
  try {
    const resp = await fetchImpl(feedUrl, {
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!resp.ok) {
      void resp.body?.cancel?.().catch?.(() => {});
      return { points: [], origin: null, destination: null, callsign: '' };
    }
    feedData = await readResponseMagicJson(resp);
  } catch {
    return { points: [], origin: null, destination: null, callsign: '' };
  }
  if (
    !feedData ||
    typeof feedData !== 'object' ||
    (typeof feedData.s === 'string' && Object.keys(feedData).length <= 2)
  ) {
    return { points: [], origin: null, destination: null, callsign: '' };
  }

  const upperHex = icao24.toUpperCase();
  const cleanCs = sanitizeCallsign(callsign);
  let matchedId = '';
  for (const [key, val] of Object.entries(feedData)) {
    if (!Array.isArray(val) || val.length < 4) continue;
    const rowHex = String(val[0] || '')
      .trim()
      .toUpperCase();
    const rowCs16 = sanitizeCallsign(val[16] || '');
    const rowCs13 = sanitizeCallsign(val[13] || '');
    if (
      (upperHex && rowHex === upperHex) ||
      (cleanCs && (rowCs16 === cleanCs || rowCs13 === cleanCs))
    ) {
      matchedId = key;
      break;
    }
  }
  if (!matchedId) {
    return { points: [], origin: null, destination: null, callsign: '' };
  }

  try {
    const chUrl = `${FR24_CLICKHANDLER_URL}?version=1.5&flight=${encodeURIComponent(matchedId)}`;
    const chResp = await fetchImpl(chUrl, {
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!chResp.ok) {
      void chResp.body?.cancel?.().catch?.(() => {});
      return { points: [], origin: null, destination: null, callsign: '' };
    }
    const chJson = await readResponseMagicJson(chResp);
    if (!chJson || typeof chJson !== 'object' || !Array.isArray(chJson.trail)) {
      return { points: [], origin: null, destination: null, callsign: '' };
    }
    const rawPoints = [];
    for (const row of chJson.trail) {
      if (!row || typeof row !== 'object') continue;
      const rLat = finiteNum(row.lat);
      const rLon = finiteNum(row.lng ?? row.lon);
      const rTs = finiteNum(row.ts ?? row.t);
      if (
        rLat === null ||
        rLon === null ||
        rTs === null ||
        Math.abs(rLat) > 90 ||
        Math.abs(rLon) > 180
      ) {
        continue;
      }
      const altFt = finiteNum(row.alt);
      const spdKt = finiteNum(row.spd);
      const hd = finiteNum(row.hd);
      rawPoints.push({
        t: Math.floor(rTs),
        lat: rLat,
        lon: rLon,
        altMeters:
          altFt !== null ? Math.max(0, Math.round(altFt * FEET_TO_METERS)) : 0,
        ...(spdKt !== null ? { speed: spdKt } : {}),
        ...(hd !== null ? { heading: hd } : {}),
        onGround: altFt !== null && altFt <= 50,
        source: 'fr24_clickhandler',
      });
    }
    const origin =
      String(
        chJson.airport?.origin?.code?.iata ||
          chJson.airport?.origin?.code?.icao ||
          '',
      )
        .trim()
        .toUpperCase() || null;
    const destination =
      String(
        chJson.airport?.destination?.code?.iata ||
          chJson.airport?.destination?.code?.icao ||
          '',
      )
        .trim()
        .toUpperCase() || null;
    const foundCs = sanitizeCallsign(
      chJson.identification?.callsign ||
        chJson.identification?.number?.default ||
        '',
    );
    return {
      points: mergeChronologicalPoints([rawPoints]),
      origin,
      destination,
      callsign: foundCs,
    };
  } catch {
    return { points: [], origin: null, destination: null, callsign: '' };
  }
}

async function fetchOpenSkyFallback(
  icao24,
  env,
  { fetchImpl, timeoutMs = OPENSKY_TIMEOUT_MS, now = () => Date.now() },
) {
  let token = '';
  const clientId = String(env?.OPENSKY_CLIENT_ID || '').trim();
  const clientSecret = String(env?.OPENSKY_CLIENT_SECRET || '').trim();
  if (clientId && clientSecret) {
    if (cachedOpenSkyToken && now() < cachedOpenSkyTokenExpiresAt) {
      token = cachedOpenSkyToken;
    } else {
      try {
        const form = new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: clientId,
          client_secret: clientSecret,
        });
        const tokResp = await fetchImpl(OPENSKY_AUTH_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Accept: 'application/json',
          },
          body: form.toString(),
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (tokResp.ok) {
          const tokJson = await readResponseMagicJson(tokResp);
          if (tokJson?.access_token) {
            token = String(tokJson.access_token).trim();
            const ttlSec = Math.max(
              60,
              Math.min(1_800, Number(tokJson.expires_in) || 1_800),
            );
            cachedOpenSkyToken = token;
            cachedOpenSkyTokenExpiresAt = now() + (ttlSec - 30) * 1_000;
          }
        } else {
          void tokResp.body?.cancel?.().catch?.(() => {});
        }
      } catch {
        /* continue unauthenticated if token fetch failed */
      }
    }
  }

  try {
    const url = `${OPENSKY_TRACKS_URL}?icao24=${encodeURIComponent(icao24)}&time=0`;
    const resp = await fetchImpl(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'OLIV-Edge-Trace-Relay/3.0.9',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!resp.ok) {
      void resp.body?.cancel?.().catch?.(() => {});
      return { points: [], callsign: '' };
    }
    const json = await readResponseMagicJson(resp);
    if (!json || !Array.isArray(json.path)) {
      return { points: [], callsign: '' };
    }
    const pts = [];
    for (const row of json.path) {
      if (!Array.isArray(row) || row.length < 3) continue;
      const t = finiteNum(row[0]);
      const lat = finiteNum(row[1]);
      const lon = finiteNum(row[2]);
      if (
        t === null ||
        lat === null ||
        lon === null ||
        Math.abs(lat) > 90 ||
        Math.abs(lon) > 180
      ) {
        continue;
      }
      const altMeters = finiteNum(row[3]);
      const heading = finiteNum(row[4]);
      const onGround = Boolean(row[5]);
      pts.push({
        t: Math.floor(t),
        lat,
        lon,
        altMeters: onGround
          ? 0
          : altMeters !== null
            ? Math.max(0, Math.round(altMeters))
            : 0,
        ...(heading !== null ? { heading } : {}),
        onGround,
        source: 'opensky_tracks',
      });
    }
    return {
      points: mergeChronologicalPoints([pts]),
      callsign: sanitizeCallsign(json.callsign || ''),
    };
  } catch {
    return { points: [], callsign: '' };
  }
}

/**
 * Core Worker + Node request handler.
 */
export async function handleEdgeTraceRequest(
  request,
  env = {},
  { fetchImpl = globalThis.fetch, now = () => Date.now() } = {},
) {
  const method = String(request?.method || 'GET').toUpperCase();
  if (method === 'OPTIONS') {
    return jsonResponse({ ok: true }, 204);
  }
  if (method !== 'GET') {
    return jsonResponse({ ok: false, error: 'Method not allowed' }, 405);
  }

  const parsedUrl = new URL(request.url, 'http://localhost');
  const pathname = parsedUrl.pathname.replace(/\/+$/, '') || '/';
  if (pathname === '/health') {
    return jsonResponse({
      ok: true,
      service: 'oliv-edge-trace-relay',
      stage: '3.0.9',
    });
  }

  const expectedKey = String(env?.OLIV_EDGE_TRACE_RELAY_KEY || '').trim();
  if (expectedKey) {
    const providedKey = String(
      request.headers?.get?.('x-oliv-relay-key') ||
        request.headers?.['x-oliv-relay-key'] ||
        '',
    ).trim();
    if (!providedKey || !constantTimeEqual(providedKey, expectedKey)) {
      return jsonResponse({ ok: false, error: 'Unauthorized relay key' }, 401);
    }
  }

  const icao24 = String(
    parsedUrl.searchParams.get('icao24') ||
      parsedUrl.searchParams.get('icao') ||
      parsedUrl.searchParams.get('hex') ||
      '',
  )
    .trim()
    .toLowerCase();
  if (!/^[0-9a-f]{4,8}$/.test(icao24)) {
    return jsonResponse(
      { ok: false, error: 'Valid hexadecimal icao24 query param is required' },
      400,
    );
  }

  let callsign = sanitizeCallsign(parsedUrl.searchParams.get('callsign') || '');
  const lat = finiteNum(parsedUrl.searchParams.get('lat'));
  const lon = finiteNum(parsedUrl.searchParams.get('lon'));

  let points = [];
  let origin = null;
  let destination = null;
  let source = 'none';

  // Stage 1: tar1090 dual-file (`trace_full` + `trace_recent`) cascade
  for (const host of EDGE_TAR1090_HOSTS) {
    const res = await fetchTar1090HostDual(icao24, host, { fetchImpl });
    if (res.points.length >= 2) {
      points = res.points;
      if (!callsign && res.callsign) callsign = res.callsign;
      source = host.source;
      break;
    }
  }

  // Stage 2: Magic-byte-safe FR24 `feed.js` + `clickhandler`
  if (points.length < 2 && lat !== null && lon !== null) {
    const fr24Res = await fetchFr24Fallback(
      { icao24, callsign, lat, lon },
      { fetchImpl },
    );
    if (fr24Res.origin) origin = fr24Res.origin;
    if (fr24Res.destination) destination = fr24Res.destination;
    if (!callsign && fr24Res.callsign) callsign = fr24Res.callsign;
    if (fr24Res.points.length >= 2) {
      points = fr24Res.points;
      source = 'fr24_clickhandler';
    }
  }

  // Stage 3: OpenSky `/api/tracks/all`
  if (points.length < 2) {
    const osRes = await fetchOpenSkyFallback(icao24, env, { fetchImpl, now });
    if (!callsign && osRes.callsign) callsign = osRes.callsign;
    if (osRes.points.length > points.length) {
      points = osRes.points;
      source = 'opensky_tracks';
    }
  }

  return jsonResponse({
    ok: true,
    icao24,
    callsign: callsign || null,
    points,
    origin,
    destination,
    source,
  });
}

/**
 * Node 24 HTTP adapter so `server/oliv/edgeTraceRelayWorker.mjs` runs both as a
 * Cloudflare Worker AND as a 1-command standalone VPS server (`PORT || 8787`).
 */
export function createNodeRelayRequestListener({
  env = process?.env || {},
  fetchImpl = globalThis.fetch,
  now = () => Date.now(),
} = {}) {
  return async function nodeRelayListener(req, res) {
    try {
      const hostHeader = req.headers?.host || '127.0.0.1';
      const url = `http://${hostHeader}${req.url || '/'}`;
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers || {})) {
        if (Array.isArray(v)) headers.set(k, v.join(', '));
        else if (v !== undefined) headers.set(k, String(v));
      }
      const webReq = new Request(url, {
        method: req.method || 'GET',
        headers,
      });
      const webRes = await handleEdgeTraceRequest(webReq, env, {
        fetchImpl,
        now,
      });
      const outHeaders = {};
      webRes.headers.forEach((val, key) => {
        outHeaders[key] = val;
      });
      res.writeHead(webRes.status, outHeaders);
      const body = await webRes.text();
      res.end(body);
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          ok: false,
          error: err?.message || 'Relay internal error',
        }),
      );
    }
  };
}

export async function startNodeEdgeRelayServer({
  port = Number(process?.env?.PORT) || 8787,
  host = process?.env?.HOST || '0.0.0.0',
  env = process?.env || {},
  fetchImpl = globalThis.fetch,
} = {}) {
  const http = await import('node:http');
  const server = http.createServer(
    createNodeRelayRequestListener({ env, fetchImpl }),
  );
  await new Promise((resolve) => server.listen(port, host, resolve));
  return server;
}

// Cloudflare Workers default export
export default {
  async fetch(request, env) {
    return handleEdgeTraceRequest(request, env);
  },
};

// Standalone Node 24 CLI entrypoint (`node server/oliv/edgeTraceRelayWorker.mjs`)
if (
  typeof process !== 'undefined' &&
  Boolean(process.versions?.node) &&
  typeof process.argv?.[1] === 'string' &&
  typeof import.meta?.url === 'string'
) {
  import('node:url')
    .then(({ pathToFileURL }) => {
      if (import.meta.url === pathToFileURL(process.argv[1]).href) {
        const port = Number(process.env.PORT) || 8787;
        const host = process.env.HOST || '0.0.0.0';
        startNodeEdgeRelayServer({ port, host }).then(() => {
          console.log(
            `[OLIV Edge Trace Relay] listening on http://${host}:${port}`,
          );
        });
      }
    })
    .catch(() => {});
}
