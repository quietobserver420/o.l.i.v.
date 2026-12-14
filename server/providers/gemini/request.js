import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';
import { readRequestBody } from '../common/request.js';
import { sameSiteGateInput } from '../common/same-site.js';
import {
  admitSameSiteRequest,
  CLOUD_RUN_AUTH_SYMBOL,
  isCloudRunHost,
  isCloudRunProxyEnabled,
} from '../../../src/localRequestGate.mjs';
import {
  codespacesOptionsFromEnv,
  isAllowedHost,
  resolveAllowedHosts,
} from '../../../build/allowedHosts.js';

const OLIV_SESSION_COOKIE = 'oliv_session';
const OLIV_SESSION_PATTERN =
  /^v1\.(\d{10,13})\.([a-f0-9]{16,64})\.([a-f0-9]{64})$/;

function hasValidOlivSessionCookie(cookieHeader, accessKey) {
  const key = String(accessKey || '').trim();
  if (!key || typeof cookieHeader !== 'string' || !cookieHeader) return false;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() !== OLIV_SESSION_COOKIE) continue;
    const value = part.slice(idx + 1).trim();
    const match = OLIV_SESSION_PATTERN.exec(value);
    if (!match) return false;
    const expiresAtSec = Number(match[1]);
    if (
      !Number.isFinite(expiresAtSec) ||
      expiresAtSec <= Math.floor(Date.now() / 1000)
    ) {
      return false;
    }
    const hmacKey = Buffer.from(
      hkdfSync('sha256', key, 'oliv-omni-v33-salt', 'oliv-session-hmac', 32),
    );
    const payload = `v1.${match[1]}.${match[2]}`;
    const expected = createHmac('sha256', hmacKey)
      .update(`oliv-session:${payload}`)
      .digest();
    const provided = Buffer.from(match[3], 'hex');
    if (provided.length !== expected.length) return false;
    return timingSafeEqual(provided, expected);
  }
  return false;
}

/** Use the app's Host and request policies, with a required browser Origin. */
export function isGeminiRequestOriginAllowed(
  req,
  configuredHost = '',
  configuredAllowedHosts,
  env = process.env,
) {
  const host = req.headers?.host;
  const origin = req.headers?.origin;
  if (
    typeof host !== 'string' ||
    typeof origin !== 'string' ||
    !host ||
    !origin ||
    /[\s/?#@\\]/.test(host)
  )
    return false;
  const effectiveEnv =
    configuredAllowedHosts !== undefined
      ? { ...env, GEV_ALLOWED_HOSTS: configuredAllowedHosts }
      : env;
  const cloudRunSessionVerified =
    isCloudRunHost(host) &&
    isCloudRunProxyEnabled(effectiveEnv) &&
    (Boolean(
      req[CLOUD_RUN_AUTH_SYMBOL] || req.headers?.[CLOUD_RUN_AUTH_SYMBOL],
    ) ||
      hasValidOlivSessionCookie(
        req.headers?.cookie,
        effectiveEnv.OLIV_ACCESS_KEY,
      ));
  if (
    !admitSameSiteRequest({
      ...sameSiteGateInput(req),
      cloudRunSessionVerified,
      env: effectiveEnv,
    }).ok
  )
    return false;
  // The shared gate checks a present Origin; this route also requires Origin
  // and an allowed Host.
  const boundHost = String(configuredHost || '')
    .trim()
    .toLowerCase();
  return isAllowedHost(
    host,
    resolveAllowedHosts(configuredAllowedHosts, {
      ...codespacesOptionsFromEnv(effectiveEnv),
      cloudRun: cloudRunSessionVerified,
    }),
    [boundHost],
  );
}

/** Admit only the existing input gesture; callers cannot supply model/setup. */
export async function readGeminiTokenRequest(req, signal, maxBytes = 1024) {
  const declared = Number(req.headers?.['content-length']);
  const fail = (code) =>
    Object.assign(new Error('Invalid token request'), { code });
  const body = await readRequestBody(
    req,
    maxBytes,
    Number.isFinite(declared) && declared > maxBytes
      ? AbortSignal.abort(fail('BODY_TOO_LARGE'))
      : signal,
  );
  if (!body.trim()) return 'open-mic';
  if (
    !/^application\/json(?:\s*;|$)/i.test(req.headers?.['content-type'] || '')
  )
    throw fail('BAD_CONTENT_TYPE');
  let parsed;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw fail('BAD_BODY');
  }
  if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object')
    throw fail('BAD_BODY');
  const keys = Object.keys(parsed);
  if (!keys.length) return 'open-mic';
  if (
    keys.length === 1 &&
    keys[0] === 'inputMode' &&
    parsed.inputMode === 'push-to-talk'
  )
    return 'push-to-talk';
  throw fail('BAD_BODY');
}
