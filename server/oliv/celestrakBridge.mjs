/**
 * Cloud Run Ephemeral-Cache Hardened CelesTrak GP + SATCAT Bridge for O.L.I.V.
 *
 * Root cause mitigated:
 *   Cloud Run discards local `.gev-cache/` on every deploy and scale-to-zero
 *   cold start. Re-polling `celestrak.org` inside its 2-hour window from shared
 *   Cloud Run Sydney NAT IPs triggers CelesTrak's automated 2-hour HTTP 403
 *   block (`Satellites` -> `CelesTrak unreachable` / `SATCAT unavailable`).
 *
 * Architecture:
 *  1. Upstash Redis persistence (`oliv:cache:celestrak:*`):
 *     - Primary key: `10800s` (3-hour TTL, strictly > CelesTrak's 2-hour window)
 *     - Stale-on-error backup key: `259200s` (72-hour TTL)
 *     - Distributed cooldown key: `oliv:cache:celestrak:cooldown` (2-hour TTL
 *       on 403/429 so no cold-started instance re-polls during cooldown)
 *     - Single-flight lock: in-process coalescing + Upstash `SET NX EX 45`
 *       lock (`oliv:cache:celestrak:lock:*`) across concurrent Cloud Run pods.
 *  2. Multi-tier automatic failover when `celestrak.org` returns 403/429/timeout:
 *     (a) Serve Upstash 72-hour stale backup immediately if present.
 *     (b) Fall back server-side to public CelesTrak OMM JSON / TLE mirrors
 *         (`satvisor-data` JSON & TLE converted cleanly to OMM JSON schema;
 *          SATCAT mirror CSV or deterministic SATCAT CSV synthesized from the
 *          group's OMM records).
 *     (c) Signal authenticated browser clients (`X-OLIV-Celestrak-Needs-Warm: 1`
 *         or client direct CORS failover) to warm the session & Redis via
 *         `POST /api/oliv/celestrak-warm`.
 */

import { promises as fsp } from 'node:fs';
import path from 'node:path';
import {
  celestrakOmmUrl,
  celestrakSatcatUrl,
} from '../../src/data/spaceProviderRequests.js';
import {
  parseOrbitalElements,
  satrecFromElements,
} from '../../src/sources/orbitalElements.js';
import { parseTleText, tleCatalogNumber } from '../../src/sources/tle.js';
import { encodedBody, gzipBody } from '../providers/common/compress.js';
import {
  coalesceProxyRequest,
  readResponseTextCapped,
  writeJsonAtomic,
} from '../providers/common/http.js';
import {
  admitSameSiteKeyless,
  sameSiteGated,
} from '../providers/common/same-site.js';
import { providerCooldownMs } from '../providers/space/cooldown.js';
import { createUpstashCache } from './upstashCache.mjs';

export const CELESTRAK_PRIMARY_TTL_SEC = 10_800; // 3 hours
export const CELESTRAK_STALE_TTL_SEC = 259_200; // 72 hours
export const CELESTRAK_COOLDOWN_SEC = 7_200; // 2 hours
export const CELESTRAK_LOCK_TTL_SEC = 45;
const CELESTRAK_MAX_RESPONSE_BYTES = 16 * 1024 * 1024;
const CELESTRAK_UPSTREAM_TIMEOUT_MS = 12_000;
const CELESTRAK_MIRROR_TIMEOUT_MS = 10_000;
const CELESTRAK_USER_AGENT =
  'OLIV-Omni-CelesTrak-Bridge/3.3 (+https://github.com/quietobserver420/o.l.i.v.)';

export const CELESTRAK_CORE_GROUPS = Object.freeze([
  'stations',
  'visual',
  'gps-ops',
  'glo-ops',
  'galileo',
  'geo',
  'resource',
  'weather',
  'planet',
  'sar',
  'science',
]);

export const SATVISOR_MIRROR_BASE =
  'https://raw.githubusercontent.com/satvisorcom/satvisor-data/master/celestrak';

export function satvisorJsonMirrorUrl(group) {
  return `${SATVISOR_MIRROR_BASE}/json/${encodeURIComponent(group)}.json`;
}

export function satvisorTleMirrorUrls(group) {
  const encoded = encodeURIComponent(group);
  return [
    `${SATVISOR_MIRROR_BASE}/${encoded}.tle`,
    `${SATVISOR_MIRROR_BASE}/tle/${encoded}.tle`,
  ];
}

export function satvisorSatcatMirrorUrl(group) {
  return `${SATVISOR_MIRROR_BASE}/satcat/${encodeURIComponent(group)}.csv`;
}

function parseTleImpliedFloat(raw) {
  const str = String(raw || '').trim();
  if (!str) return 0;
  const match = /^([+-]?)(\d+)([+-]\d)$/.exec(str);
  if (!match) {
    const n = Number(str);
    return Number.isFinite(n) ? n : 0;
  }
  const sign = match[1] === '-' ? -1 : 1;
  const mantissa = Number(`0.${match[2]}`);
  const exp = Number(match[3]);
  const val = sign * mantissa * 10 ** exp;
  return Number.isFinite(val) ? val : 0;
}

function tleEpochToIso(line1) {
  const yrStr = String(line1 || '')
    .slice(18, 20)
    .trim();
  const dayStr = String(line1 || '')
    .slice(20, 32)
    .trim();
  const yr2 = Number(yrStr);
  const dayOfYear = Number(dayStr);
  if (!Number.isInteger(yr2) || !Number.isFinite(dayOfYear) || dayOfYear < 1) {
    return null;
  }
  const fullYear = yr2 >= 57 ? 1900 + yr2 : 2000 + yr2;
  const startOfYearMs = Date.UTC(fullYear, 0, 1, 0, 0, 0, 0);
  const epochMs = startOfYearMs + (dayOfYear - 1) * 86_400_000;
  if (!Number.isFinite(epochMs)) return null;
  return new Date(epochMs).toISOString().replace(/Z$/, '');
}

function tleCosparId(line1) {
  const raw = String(line1 || '')
    .slice(9, 17)
    .trim();
  const match = /^(\d{2})(\d{3})([A-Z]{1,3})$/.exec(raw);
  if (!match) return '';
  const yr2 = Number(match[1]);
  const fullYear = yr2 >= 57 ? 1900 + yr2 : 2000 + yr2;
  return `${fullYear}-${match[2]}${match[3]}`;
}

/**
 * Convert standard 3-line TLE text into CelesTrak OMM JSON array schema
 * compatible with `parseOrbitalElements()` and `satellite.js` `json2satrec()`.
 */
export function tleTextToOmmRecords(tleText) {
  const parsed = parseTleText(tleText);
  const records = [];
  for (const { name, line1, line2 } of parsed) {
    const noradId = tleCatalogNumber(line1);
    const epoch = tleEpochToIso(line1);
    if (!Number.isSafeInteger(noradId) || !epoch) continue;

    const inclination = Number(line2.slice(8, 16).trim());
    const raan = Number(line2.slice(17, 25).trim());
    const eccRaw = line2.slice(26, 33).trim();
    const eccentricity = Number(`0.${eccRaw}`);
    const argPericenter = Number(line2.slice(34, 42).trim());
    const meanAnomaly = Number(line2.slice(43, 51).trim());
    const meanMotion = Number(line2.slice(52, 63).trim());
    if (
      !Number.isFinite(inclination) ||
      !Number.isFinite(raan) ||
      !Number.isFinite(eccentricity) ||
      !Number.isFinite(argPericenter) ||
      !Number.isFinite(meanAnomaly) ||
      !Number.isFinite(meanMotion) ||
      meanMotion <= 0
    ) {
      continue;
    }

    const meanMotionDot = Number(line1.slice(33, 43).trim()) || 0;
    const meanMotionDdot = parseTleImpliedFloat(line1.slice(44, 52));
    const bstar = parseTleImpliedFloat(line1.slice(53, 61));
    const ephemType = Number(line1.slice(62, 63).trim()) || 0;
    const elementSetNo = Number(line1.slice(64, 68).trim()) || 999;
    const revAtEpoch = Number(line2.slice(63, 68).trim()) || 0;
    const classification = (line1.slice(7, 8).trim() || 'U').toUpperCase();

    const omm = {
      OBJECT_NAME: String(name || `SAT-${noradId}`).trim(),
      OBJECT_ID: tleCosparId(line1),
      EPOCH: epoch,
      MEAN_MOTION: meanMotion,
      ECCENTRICITY: eccentricity,
      INCLINATION: inclination,
      RA_OF_ASC_NODE: raan,
      ARG_OF_PERICENTER: argPericenter,
      MEAN_ANOMALY: meanAnomaly,
      EPHEMERIS_TYPE: ephemType,
      CLASSIFICATION_TYPE: classification,
      NORAD_CAT_ID: noradId,
      ELEMENT_SET_NO: elementSetNo,
      REV_AT_EPOCH: revAtEpoch,
      BSTAR: bstar,
      MEAN_MOTION_DOT: meanMotionDot,
      MEAN_MOTION_DDOT: meanMotionDdot,
    };

    try {
      const satrec = satrecFromElements({ name: omm.OBJECT_NAME, omm });
      if (satrec && satrec.error === 0) {
        records.push(omm);
      }
    } catch {
      /* skip malformed orbital set */
    }
  }
  return records;
}

/**
 * Convert 3-line TLE text into serialized CelesTrak OMM JSON array string, or
 * `null` when zero valid records can be constructed.
 */
export function tleTextToOmmJson(tleText) {
  const records = tleTextToOmmRecords(tleText);
  return records.length > 0 ? JSON.stringify(records) : null;
}

function escapeCsvCell(value) {
  const text = String(value ?? '');
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/**
 * Deterministically synthesize a valid CelesTrak SATCAT CSV document from an
 * OMM JSON body when `celestrak.org/satcat/records.php` is unreachable and no
 * cached/mirror SATCAT CSV exists. Keeps upstream `parseSatcatCsv()` happy so
 * satellite classification never degrades to `SATCAT unavailable`.
 */
export function synthesizeSatcatCsvFromOmm(ommBody) {
  const entries = parseOrbitalElements(ommBody);
  if (entries.length === 0) return null;
  const header =
    'OBJECT_NAME,OBJECT_ID,NORAD_CAT_ID,OBJECT_TYPE,OPS_STATUS_CODE,OWNER,LAUNCH_DATE,LAUNCH_SITE,DECAY_DATE,PERIOD,INCLINATION,APOGEE,PERIGEE,RCS,DATA_STATUS_CODE,ORBIT_CENTER,ORBIT_TYPE';
  const rows = [header];
  const seen = new Set();
  for (const entry of entries) {
    const omm = entry.omm;
    const norad = omm?.NORAD_CAT_ID;
    if (!Number.isSafeInteger(norad) || norad <= 0 || seen.has(norad)) continue;
    seen.add(norad);
    const name = String(omm.OBJECT_NAME || entry.name || `SAT-${norad}`).trim();
    const objectId = String(omm.OBJECT_ID || '').trim();
    let objectType = 'PAY';
    let opsStatus = '+';
    if (/\bR\/B\b|ROCKET\s+BODY|CENTAUR|FREGAT|BREEZE/i.test(name)) {
      objectType = 'R/B';
      opsStatus = '';
    } else if (/\bDEB\b|DEBRIS|\bFRAG\b/i.test(name)) {
      objectType = 'DEB';
      opsStatus = '';
    }
    const yearMatch = /^(\d{4})-/.exec(objectId);
    const launchDate = yearMatch ? `${yearMatch[1]}-01-01` : '';
    const meanMotion = Number(omm.MEAN_MOTION);
    const period =
      Number.isFinite(meanMotion) && meanMotion > 0
        ? (1440 / meanMotion).toFixed(2)
        : '';
    const incl = Number.isFinite(Number(omm.INCLINATION))
      ? Number(omm.INCLINATION).toFixed(2)
      : '';
    rows.push(
      [
        escapeCsvCell(name),
        escapeCsvCell(objectId),
        String(norad),
        objectType,
        opsStatus,
        '',
        launchDate,
        '',
        '',
        period,
        incl,
        '',
        '',
        '',
        '',
        'EA',
        'ORB',
      ].join(','),
    );
  }
  return rows.length > 1 ? `${rows.join('\n')}\n` : null;
}

function isValidOmmJson(body) {
  return (
    typeof body === 'string' &&
    /^\s*\[/.test(body) &&
    parseOrbitalElements(body).length > 0
  );
}

function isValidSatcatCsv(body) {
  return typeof body === 'string' && /^OBJECT_NAME,/.test(body);
}

function normalizeBodyForKind(kind, rawBody) {
  if (typeof rawBody !== 'string') return null;
  const trimmed = rawBody.trim();
  if (!trimmed) return null;
  if (kind === 'gp') {
    if (isValidOmmJson(trimmed)) return trimmed;
    const converted = tleTextToOmmJson(trimmed);
    return converted && isValidOmmJson(converted) ? converted : null;
  }
  if (kind === 'satcat') {
    return isValidSatcatCsv(trimmed) ? trimmed : null;
  }
  return null;
}

function readJsonRequestBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(Object.assign(new Error('Payload too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('Invalid JSON'), { status: 400 }));
      }
    });
    req.on('error', (err) => reject(err));
  });
}

/**
 * Create the hardened CelesTrak GP + SATCAT middleware suite:
 *  - `gpHandler`: mounted at `/api/celestrak`
 *  - `satcatHandler`: mounted at `/api/celestrak-satcat`
 *  - `warmHandler`: mounted at `/api/oliv/celestrak-warm`
 */
export function createCelestrakBridgeMiddleware({
  env = () => process.env,
  fetchImpl = (...args) => globalThis.fetch(...args),
  now = () => Date.now(),
  upstashCache = null,
  cacheDir = path.join(process.cwd(), '.gev-cache'),
  extraGroups = [],
  primaryTtlSec = CELESTRAK_PRIMARY_TTL_SEC,
  staleTtlSec = CELESTRAK_STALE_TTL_SEC,
  cooldownSec = CELESTRAK_COOLDOWN_SEC,
  upstreamTimeoutMs = CELESTRAK_UPSTREAM_TIMEOUT_MS,
  mirrorTimeoutMs = CELESTRAK_MIRROR_TIMEOUT_MS,
  sleep = (ms) =>
    new Promise((resolve) => {
      const t = setTimeout(resolve, ms);
      t.unref?.();
    }),
} = {}) {
  const redis =
    upstashCache || createUpstashCache({ env, fetchImpl, timeoutMs: 3500 });
  const validatedExtras = Array.isArray(extraGroups)
    ? extraGroups.filter(
        (group) => typeof group === 'string' && /^[A-Za-z0-9-]+$/.test(group),
      )
    : [];

  const gpGroups = new Set([
    ...CELESTRAK_CORE_GROUPS,
    ...validatedExtras,
    'starlink',
    'active',
  ]);
  const satcatGroups = new Set([...CELESTRAK_CORE_GROUPS, ...validatedExtras]);

  const primaryTtlMs = Math.max(60, primaryTtlSec) * 1000;
  const cooldownKey = 'celestrak:cooldown';
  let localHostCooldownUntil = 0;

  const mem = {
    gp: new Map(), // group -> { at, body, source, synthesized? }
    satcat: new Map(),
  };
  const inFlight = new Map();
  const gzipCache = new WeakMap();

  const gzipEntry = (entry) => {
    if (!gzipCache.has(entry)) {
      gzipCache.set(
        entry,
        gzipBody(entry.body).catch(() => null),
      );
    }
    return gzipCache.get(entry);
  };

  const primaryKey = (kind, group) => `celestrak:${kind}:${group}`;
  const staleKey = (kind, group) => `celestrak:${kind}:${group}:stale`;
  const lockKey = (kind, group) => `celestrak:lock:${kind}:${group}`;
  const diskPath = (kind, group) =>
    path.join(
      cacheDir,
      kind === 'gp'
        ? `celestrak-${group}.json`
        : `celestrak-satcat-${group}.json`,
    );

  async function readDisk(kind, group) {
    try {
      const parsed = JSON.parse(
        await fsp.readFile(diskPath(kind, group), 'utf8'),
      );
      const normalized = normalizeBodyForKind(kind, parsed?.body);
      if (normalized && Number.isFinite(parsed?.at)) {
        return {
          at: parsed.at,
          body: normalized,
          source: parsed.source || 'disk',
        };
      }
    } catch {
      /* disk cache optional on ephemeral Cloud Run */
    }
    return null;
  }

  async function writeDiskBestEffort(kind, group, entry) {
    try {
      await fsp.mkdir(cacheDir, { recursive: true });
      await writeJsonAtomic(diskPath(kind, group), {
        at: entry.at,
        body: entry.body,
        source: entry.source,
      });
    } catch {
      /* non-fatal on read-only or ephemeral Cloud Run disks */
    }
  }

  async function persistEntry(
    kind,
    group,
    entry,
    { writePrimary = true } = {},
  ) {
    mem[kind].set(group, entry);
    void writeDiskBestEffort(kind, group, entry);
    if (redis.isEnabled()) {
      const payload = {
        at: entry.at,
        body: entry.body,
        source: entry.source || 'celestrak',
        ...(entry.synthesized ? { synthesized: true } : {}),
      };
      const writes = [
        redis.setBlobJson(staleKey(kind, group), payload, staleTtlSec),
      ];
      if (writePrimary) {
        writes.push(
          redis.setBlobJson(primaryKey(kind, group), payload, primaryTtlSec),
        );
      }
      await Promise.allSettled(writes);
    }
  }

  async function readUpstashEntry(key, kind) {
    if (!redis.isEnabled()) return null;
    const saved = await redis.getBlobJson(key);
    if (!saved || typeof saved.body !== 'string') return null;
    const normalized = normalizeBodyForKind(kind, saved.body);
    if (!normalized) return null;
    return {
      at: Number.isFinite(saved.at) ? saved.at : now(),
      body: normalized,
      source: String(saved.source || 'upstash'),
      ...(saved.synthesized ? { synthesized: true } : {}),
    };
  }

  async function getActiveCooldownUntil() {
    const currentNow = now();
    if (currentNow < localHostCooldownUntil) return localHostCooldownUntil;
    if (redis.isEnabled()) {
      const remote = await redis.getJson(cooldownKey);
      const remoteUntil = Number(remote?.until || 0);
      if (Number.isFinite(remoteUntil) && remoteUntil > currentNow) {
        localHostCooldownUntil = Math.max(localHostCooldownUntil, remoteUntil);
        return localHostCooldownUntil;
      }
    }
    return 0;
  }

  async function recordHostCooldown(durationMs, status, reason) {
    const currentNow = now();
    const minCooldownMs = Math.max(durationMs || 0, cooldownSec * 1000);
    const until = currentNow + minCooldownMs;
    localHostCooldownUntil = Math.max(localHostCooldownUntil, until);
    if (redis.isEnabled()) {
      const ttl = Math.max(
        60,
        Math.ceil((localHostCooldownUntil - currentNow) / 1000),
      );
      await redis.setJson(
        cooldownKey,
        { until: localHostCooldownUntil, status, reason },
        ttl,
      );
    }
  }

  async function fetchCelesTrakPrimary(kind, group) {
    const url =
      kind === 'gp' ? celestrakOmmUrl(group) : celestrakSatcatUrl(group);
    const signal = AbortSignal.timeout(upstreamTimeoutMs);
    const response = await fetchImpl(url.toString(), {
      signal,
      headers: {
        Accept: kind === 'gp' ? 'application/json' : 'text/csv,text/plain',
        'User-Agent': CELESTRAK_USER_AGENT,
      },
    });
    if (!response.ok) {
      const status = response.status;
      void response.body?.cancel?.().catch?.(() => {});
      if (status === 403 || status === 429) {
        await recordHostCooldown(
          providerCooldownMs(response),
          status,
          `celestrak_http_${status}`,
        );
      }
      throw Object.assign(new Error(`CelesTrak HTTP ${status}`), { status });
    }
    const raw = await readResponseTextCapped(
      response,
      CELESTRAK_MAX_RESPONSE_BYTES,
      signal,
    );
    const normalized = normalizeBodyForKind(kind, raw);
    if (!normalized) {
      throw new Error(`Invalid CelesTrak ${kind} body`);
    }
    return {
      at: now(),
      body: normalized,
      source: 'celestrak.org',
    };
  }

  async function fetchMirrorGp(group) {
    const candidates = [
      { url: satvisorJsonMirrorUrl(group), source: 'mirror:satvisor-json' },
      ...satvisorTleMirrorUrls(group).map((url) => ({
        url,
        source: 'mirror:satvisor-tle',
      })),
    ];
    for (const candidate of candidates) {
      try {
        const signal = AbortSignal.timeout(mirrorTimeoutMs);
        const response = await fetchImpl(candidate.url, {
          signal,
          headers: {
            Accept: 'application/json,text/plain',
            'User-Agent': CELESTRAK_USER_AGENT,
          },
        });
        if (!response.ok) {
          void response.body?.cancel?.().catch?.(() => {});
          continue;
        }
        const raw = await readResponseTextCapped(
          response,
          CELESTRAK_MAX_RESPONSE_BYTES,
          signal,
        );
        const normalized = normalizeBodyForKind('gp', raw);
        if (normalized) {
          return {
            at: now(),
            body: normalized,
            source: candidate.source,
          };
        }
      } catch {
        /* try next mirror candidate */
      }
    }
    return null;
  }

  async function fetchMirrorOrSynthesizedSatcat(group) {
    // 1. Try public SATCAT mirror CSV if hosted.
    try {
      const signal = AbortSignal.timeout(mirrorTimeoutMs);
      const response = await fetchImpl(satvisorSatcatMirrorUrl(group), {
        signal,
        headers: {
          Accept: 'text/csv,text/plain',
          'User-Agent': CELESTRAK_USER_AGENT,
        },
      });
      if (response.ok) {
        const raw = await readResponseTextCapped(
          response,
          CELESTRAK_MAX_RESPONSE_BYTES,
          signal,
        );
        const normalized = normalizeBodyForKind('satcat', raw);
        if (normalized) {
          return {
            at: now(),
            body: normalized,
            source: 'mirror:satvisor-satcat',
          };
        }
      } else {
        void response.body?.cancel?.().catch?.(() => {});
      }
    } catch {
      /* continue to deterministic OMM synthesis */
    }

    // 2. Synthesize valid SATCAT CSV from the group's cached/mirrored GP OMM JSON.
    let gpEntry =
      mem.gp.get(group) ||
      (await readUpstashEntry(primaryKey('gp', group), 'gp')) ||
      (await readUpstashEntry(staleKey('gp', group), 'gp')) ||
      (await readDisk('gp', group));
    if (!gpEntry) {
      gpEntry = await fetchMirrorGp(group);
      if (gpEntry) {
        await persistEntry('gp', group, gpEntry, { writePrimary: true });
      }
    }
    if (!gpEntry) return null;
    const csv = synthesizeSatcatCsvFromOmm(gpEntry.body);
    if (!csv) return null;
    return {
      at: gpEntry.at || now(),
      body: csv,
      source: 'synthesized:omm',
      synthesized: true,
    };
  }

  async function resolveGroup(kind, group) {
    const currentNow = now();
    const localMem = mem[kind].get(group);
    if (localMem && currentNow - localMem.at < primaryTtlMs) {
      const cooling = currentNow < (await getActiveCooldownUntil());
      return {
        entry: localMem,
        cacheStatus: 'HIT',
        needsWarm: Boolean(cooling && localMem.synthesized),
      };
    }

    // Check Upstash primary cache (survives Cloud Run deploys & scale-to-zero).
    const redisPrimary = await readUpstashEntry(primaryKey(kind, group), kind);
    if (redisPrimary) {
      mem[kind].set(group, redisPrimary);
      void writeDiskBestEffort(kind, group, redisPrimary);
      return {
        entry: redisPrimary,
        cacheStatus: 'UPSTASH-HIT',
        needsWarm: Boolean(redisPrimary.synthesized),
      };
    }

    // Check local disk cache if fresh.
    const diskEntry = await readDisk(kind, group);
    if (diskEntry && currentNow - diskEntry.at < primaryTtlMs) {
      mem[kind].set(group, diskEntry);
      return { entry: diskEntry, cacheStatus: 'HIT', needsWarm: false };
    }

    // Single-flight across concurrent requests in this pod + distributed lock across pods.
    const inflightKey = `${kind}:${group}`;
    return coalesceProxyRequest(inFlight, inflightKey, async () => {
      let acquiredDistributedLock = false;
      if (redis.isEnabled()) {
        acquiredDistributedLock = await redis.setNx(
          lockKey(kind, group),
          String(now()),
          CELESTRAK_LOCK_TTL_SEC,
        );
        if (!acquiredDistributedLock) {
          // Another Cloud Run instance is refreshing this group; wait briefly and re-read Redis.
          await sleep(350);
          const waited = await readUpstashEntry(primaryKey(kind, group), kind);
          if (waited) {
            mem[kind].set(group, waited);
            return {
              entry: waited,
              cacheStatus: 'UPSTASH-HIT',
              needsWarm: false,
            };
          }
        }
      }

      try {
        const cooldownUntil = await getActiveCooldownUntil();
        const isCoolingDown = now() < cooldownUntil;

        // Try direct CelesTrak ONLY when not in 2-hour cooldown.
        if (!isCoolingDown) {
          try {
            const fresh = await fetchCelesTrakPrimary(kind, group);
            await persistEntry(kind, group, fresh, { writePrimary: true });
            return { entry: fresh, cacheStatus: 'MISS', needsWarm: false };
          } catch {
            /* Fall through to 3-tier failover below */
          }
        }

        // Tier (a): Upstash 72-hour stale-on-error backup (or stale memory/disk).
        const staleBackup =
          (await readUpstashEntry(staleKey(kind, group), kind)) ||
          localMem ||
          diskEntry;
        if (staleBackup) {
          mem[kind].set(group, staleBackup);
          return {
            entry: staleBackup,
            cacheStatus: 'STALE-ERROR',
            needsWarm: true,
          };
        }

        // Tier (b): Server-side public OMM JSON / TLE mirror (or synthesized SATCAT CSV).
        const mirrored =
          kind === 'gp'
            ? await fetchMirrorGp(group)
            : await fetchMirrorOrSynthesizedSatcat(group);
        if (mirrored) {
          await persistEntry(kind, group, mirrored, { writePrimary: true });
          return {
            entry: mirrored,
            cacheStatus: 'MIRROR-FALLBACK',
            needsWarm: true,
          };
        }

        return { entry: null, cacheStatus: 'NONE', needsWarm: true };
      } finally {
        if (acquiredDistributedLock && redis.isEnabled()) {
          void redis.del(lockKey(kind, group));
        }
      }
    }).promise;
  }

  function createFeedHandler(kind) {
    const groups = kind === 'gp' ? gpGroups : satcatGroups;
    const cacheHeader = kind === 'gp' ? 'X-TLE-Cache' : 'X-SATCAT-Cache';
    const cachedAtHeader =
      kind === 'gp' ? 'X-TLE-Cached-At' : 'X-SATCAT-Cached-At';

    return async (req, res) => {
      const group = String(req.url || '')
        .replace(/^\//, '')
        .split('?')[0];
      if (admitSameSiteKeyless(req, res)) return;
      if (req.method !== 'GET') {
        res.writeHead(405, { Allow: 'GET' });
        res.end();
        return;
      }
      if (!groups.has(group)) {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('invalid group');
        return;
      }

      try {
        const result = await resolveGroup(kind, group);
        const cooldownUntil = await getActiveCooldownUntil();
        const retryAfterHeader =
          cooldownUntil > now()
            ? {
                'Retry-After': String(
                  Math.max(1, Math.ceil((cooldownUntil - now()) / 1000)),
                ),
              }
            : {};

        if (!result.entry) {
          res.writeHead(502, {
            'Content-Type': 'text/plain; charset=utf-8',
            'Cache-Control': 'no-store',
            [cacheHeader]: 'NONE',
            'X-OLIV-Celestrak-Needs-Warm': '1',
            ...retryAfterHeader,
          });
          res.end('celestrak fetch failed and no cache/mirror available');
          return;
        }

        const encoded = encodedBody(
          req,
          result.entry.body,
          await gzipEntry(result.entry),
        );
        if (res.headersSent) return;
        res.writeHead(200, {
          'Content-Type':
            kind === 'gp'
              ? 'application/json; charset=utf-8'
              : 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store',
          ...encoded.headers,
          [cacheHeader]: result.cacheStatus,
          [cachedAtHeader]: new Date(result.entry.at).toISOString(),
          'X-OLIV-Celestrak-Source': result.entry.source || 'celestrak.org',
          ...(result.needsWarm ? { 'X-OLIV-Celestrak-Needs-Warm': '1' } : {}),
          ...retryAfterHeader,
        });
        res.end(encoded.body);
      } catch {
        if (res.headersSent) return;
        res.writeHead(500, {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store',
          [cacheHeader]: 'ERROR',
        });
        res.end('celestrak bridge error');
      }
    };
  }

  // Tier (c): Authenticated client browser-direct CORS warm endpoint.
  const warmHandler = sameSiteGated(async (req, res) => {
    const method = String(req.method || 'POST').toUpperCase();
    if (method !== 'POST') {
      res.writeHead(405, {
        Allow: 'POST',
        'Content-Type': 'application/json; charset=utf-8',
      });
      res.end(JSON.stringify({ error: 'Method Not Allowed' }));
      return;
    }

    let payload;
    try {
      payload = await readJsonRequestBody(
        req,
        CELESTRAK_MAX_RESPONSE_BYTES + 4096,
      );
    } catch (err) {
      res.writeHead(err?.status || 400, {
        'Content-Type': 'application/json; charset=utf-8',
      });
      res.end(
        JSON.stringify({ error: err?.message || 'Invalid warm payload' }),
      );
      return;
    }

    const kind = payload?.kind === 'satcat' ? 'satcat' : 'gp';
    const group = String(payload?.group || '').trim();
    const groups = kind === 'gp' ? gpGroups : satcatGroups;
    if (!groups.has(group)) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Invalid CelesTrak group' }));
      return;
    }

    const normalized = normalizeBodyForKind(kind, payload?.body);
    if (!normalized) {
      res.writeHead(422, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({ error: 'Invalid orbital element or SATCAT body' }),
      );
      return;
    }

    const entry = {
      at: now(),
      body: normalized,
      source: 'client-cors-warm',
    };
    await persistEntry(kind, group, entry, { writePrimary: true });

    const count =
      kind === 'gp'
        ? parseOrbitalElements(normalized).length
        : Math.max(0, normalized.split(/\r?\n/).filter(Boolean).length - 1);

    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify({ ok: true, kind, group, records: count }));
  });

  return {
    gpHandler: createFeedHandler('gp'),
    satcatHandler: createFeedHandler('satcat'),
    warmHandler,
    getState: () => ({
      localHostCooldownUntil,
      gpCachedGroups: [...mem.gp.keys()],
      satcatCachedGroups: [...mem.satcat.keys()],
    }),
  };
}
