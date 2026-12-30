/**
 * Shared CI shard & Root Seam guard helpers for O.L.I.V. server E2E suites.
 *
 * Upstream `.github/workflows/ci.yml` executes 4 `unit-tests` shards without
 * pre-building `dist/index.html`. `shouldSkipMissingDistInCi` skips compiled
 * `dist/index.html` E2E blocks ONLY when running inside GitHub Actions
 * (`process.env.GITHUB_ACTIONS === 'true'`) AND `dist/index.html` is absent —
 * never skipping locally or whenever `dist/index.html` exists.
 */

import { existsSync } from 'node:fs';
import path from 'node:path';

/**
 * Exact audited Root Seam files permitted outside `src/oliv/`, `server/oliv/`,
 * and `public/oliv/`.
 */
export const AUDITED_ROOT_SEAM_FILES = Object.freeze([
  '.github/workflows/ci.yml',
  '.github/workflows/upstream-sync.yml',
  'AGENTS.md',
  'Dockerfile.cloudrun',
  'build/allowedHosts.js',
  'scripts/pinokio-environment.mjs',
  'server/providers/gemini/request.js',
  'src/localRequestGate.mjs',
  'vite.config.js',
]);

const AUDITED_ROOT_SEAM_SET = new Set(AUDITED_ROOT_SEAM_FILES);

/**
 * Whether a repo-relative path belongs to O.L.I.V.'s isolated namespaces or
 * the audited Root Seam Manifest.
 */
export function isAllowedOlivRepoPath(relPath) {
  const normalized = String(relPath || '').replace(/\\/g, '/');
  return (
    normalized.startsWith('src/oliv/') ||
    normalized.startsWith('server/oliv/') ||
    normalized.startsWith('public/oliv/') ||
    AUDITED_ROOT_SEAM_SET.has(normalized)
  );
}

/**
 * Return true ONLY inside GitHub Actions unit-only shards where compiled
 * `dist/index.html` does not exist on disk.
 *
 * @param {string} distDir
 * @param {Record<string, string | undefined>} [env]
 * @returns {boolean}
 */
export function shouldSkipMissingDistInCi(distDir, env = process.env) {
  const distIndexHtml = path.join(distDir, 'index.html');
  return env?.GITHUB_ACTIONS === 'true' && !existsSync(distIndexHtml);
}
