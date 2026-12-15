/**
 * Isolated O.L.I.V. Gemini HUD Scene Summary & Capabilities routes.
 *
 * Powers the live 5-word tactical HUD readout using `GEMINI_API_KEY` (including
 * 2026 `AQ.` Google Auth Keys via `x-goog-api-key` on
 * `generativelanguage.googleapis.com`) whenever `OPENAI_API_KEY` is absent,
 * while preserving graceful unconfigured fallback (HTTP 200
 * `OPENAI_NOT_CONFIGURED`) when neither key is set.
 */

import {
  HUD_SUMMARY_RESPONSE_FORMAT,
  hudSummaryInput,
  hudSummaryInstructions,
  keylessHudSummaryResponse,
} from '../../src/hudSummaryResponse.js';
import { readResponseJsonCapped } from '../providers/common/http.js';
import {
  clientKey,
  makeCostRateLimiter,
} from '../providers/common/rate-limit.js';
import { readRequestBody } from '../providers/common/request.js';
import { sameSiteGated } from '../providers/common/same-site.js';
import { GEMINI_DEFAULT_PER_MIN } from '../providers/gemini/chat.js';
import { normalizeGeminiModel } from '../providers/gemini/config.js';
import { parseHudSummaryReply } from '../providers/openai/hud-summary.js';
import {
  buildOlivCapabilities,
  sanitizeGeminiApiKey,
} from './runtimeKeyBridge.mjs';
import { evaluateRegime2GeophysicsSpace } from './ophis/situationMathRouter.mjs';
import { sanitizeEnvSecret } from './upstashCache.mjs';

const HUD_SUMMARY_TIMEOUT_MS = 10_000;
const HUD_SUMMARY_MAX_RESPONSE_BYTES = 256 * 1024;
export const GEMINI_HUD_FLASH_LITE_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_GEMINI_HUD_MODEL = GEMINI_HUD_FLASH_LITE_MODEL;

/**
 * Enforce that background 5-word HUD readouts strictly route to the Flash-Lite
 * Gemini tier (never inheriting heavy Pro/Flash chat models).
 */
export function resolveFlashLiteHudModel(rawModel) {
  const candidate = normalizeGeminiModel(rawModel);
  if (
    candidate &&
    /flash-lite/i.test(candidate) &&
    !/live|audio|tts/i.test(candidate)
  ) {
    return candidate;
  }
  return DEFAULT_GEMINI_HUD_MODEL;
}

function extractGeminiText(data) {
  const parts = data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  return parts
    .filter((part) => typeof part?.text === 'string' && !part.thought)
    .map((part) => part.text)
    .join(' ')
    .trim();
}

function sendJson(res, statusCode, payload) {
  if (res.destroyed || res.writableEnded) return;
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

async function buildChronosHudGroundingSnippet() {
  try {
    const radar = await evaluateRegime2GeophysicsSpace({
      fetchLive: false,
      topAlertLimit: 3,
    });
    const c = radar.seismic?.counts;
    const g2 = radar.spaceWeatherG2?.today;
    if (!c || !g2) return '';
    return `\n[CHRONOS_TELEMETRY] CSEP-532 CRIT=${c.CRITICAL_LAIC} WARN=${c.WARNING} WATCH=${c.WATCH}; G2_BARTELS=${g2.status}`;
  } catch {
    return '';
  }
}

/**
 * Create a Gemini-backed HUD scene summary handler with the exact same
 * request/response contract as upstream `/api/openai/hud-summary`.
 */
export function createGeminiHudSummaryHandler({
  env = () => process.env,
  fetchImpl = (...args) => globalThis.fetch(...args),
  resolveModel = () => resolveFlashLiteHudModel(env().GEMINI_HUD_SUMMARY_MODEL),
  resolveRateLimit = () => env().GEV_RATELIMIT_GEMINI_PER_MIN,
  timeoutMs = HUD_SUMMARY_TIMEOUT_MS,
} = {}) {
  let limiter;

  const handler = async (req, res) => {
    const currentEnv = env();
    const apiKey = sanitizeGeminiApiKey(currentEnv.GEMINI_API_KEY);
    const pathname = String(req.url || '/').split('?', 1)[0];

    if (req.method === 'GET' && pathname === '/status') {
      return sendJson(res, 200, {
        configured: Boolean(apiKey),
        ...(apiKey ? { provider: 'gemini' } : {}),
      });
    }

    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return sendJson(res, 405, { error: 'Method not allowed' });
    }

    if (!apiKey) {
      const keyless = keylessHudSummaryResponse('');
      return sendJson(res, keyless.statusCode, keyless.payload);
    }

    if (limiter === undefined) {
      limiter = makeCostRateLimiter(resolveRateLimit(), GEMINI_DEFAULT_PER_MIN);
    }
    if (limiter && !limiter(clientKey(req))) {
      res.setHeader('Retry-After', '60');
      return sendJson(res, 429, { error: 'Rate limit exceeded' });
    }

    const model = resolveFlashLiteHudModel(resolveModel());
    if (!model || /live|audio|tts/i.test(model)) {
      return sendJson(res, 503, {
        error: 'Gemini HUD summary model configuration is invalid',
      });
    }

    try {
      const body = await readRequestBody(req, 64 * 1024);
      const context = JSON.parse(body || '{}');
      const chronosSuffix = await buildChronosHudGroundingSnippet();
      const deadline = AbortSignal.timeout(timeoutMs);
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
      const response = await fetchImpl(endpoint, {
        method: 'POST',
        redirect: 'error',
        signal: deadline,
        headers: {
          'x-goog-api-key': apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: hudSummaryInstructions(context?.locale) }],
          },
          contents: [
            {
              role: 'user',
              parts: [{ text: `${hudSummaryInput(context)}${chronosSuffix}` }],
            },
          ],
          generationConfig: {
            responseModalities: ['TEXT'],
            responseMimeType: 'application/json',
            responseJsonSchema: HUD_SUMMARY_RESPONSE_FORMAT.schema,
            maxOutputTokens: 200,
            thinkingConfig: { thinkingLevel: 'LOW' },
          },
        }),
      });
      const data = await readResponseJsonCapped(
        response,
        HUD_SUMMARY_MAX_RESPONSE_BYTES,
        deadline,
      ).catch(() => ({}));
      const rawText = extractGeminiText(data);
      const { summary, feedState } = parseHudSummaryReply(
        rawText,
        context?.locale,
      );
      if (summary && summary.includes(apiKey)) {
        return sendJson(res, 502, {
          summary: null,
          feedState: null,
          error: 'Gemini HUD summary request failed',
        });
      }
      if (!response.ok) {
        console.warn(`[oliv-hud-summary] Gemini HTTP ${response.status}`);
      }
      return sendJson(
        res,
        response.ok && summary ? 200 : response.status || 502,
        {
          summary: summary || null,
          feedState,
          error: response.ok ? null : 'Gemini HUD summary request failed',
        },
      );
    } catch {
      console.warn('[oliv-hud-summary] Gemini HUD summary request failed');
      return sendJson(res, 502, {
        error: 'Gemini HUD summary request failed',
      });
    }
  };

  return sameSiteGated(handler);
}

/**
 * Intercept `/api/openai/hud-summary` ONLY when `OPENAI_API_KEY` is absent and
 * `GEMINI_API_KEY` is present so Gemini powers HUD summaries automatically
 * without breaking OpenAI or keyless deployments.
 */
export function createOpenAiHudSummaryFallbackMiddleware(options = {}) {
  const env = options.env || (() => process.env);
  const geminiHandler = createGeminiHudSummaryHandler(options);
  return (req, res, next) => {
    const currentEnv = env();
    const hasOpenAi = Boolean(sanitizeEnvSecret(currentEnv.OPENAI_API_KEY));
    const hasGemini = Boolean(sanitizeGeminiApiKey(currentEnv.GEMINI_API_KEY));
    if (!hasOpenAi && hasGemini) {
      return geminiHandler(req, res, next);
    }
    return next();
  };
}

/**
 * Non-sensitive O.L.I.V. capability probe (`/api/oliv/capabilities`).
 * Never exposes keys, suffixes, or secret material.
 */
export function createOlivCapabilitiesHandler({
  env = () => process.env,
} = {}) {
  const handler = (req, res) => {
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      return sendJson(res, 405, { error: 'Method not allowed' });
    }
    return sendJson(res, 200, buildOlivCapabilities(env()));
  };
  return sameSiteGated(handler);
}
