/**
 * O.L.I.V. Phase 3B.1 — Node 24 6-Folder Google Drive Delta Ingest Watcher &
 * Strict Default-DENY Privacy Validator (`server/oliv/ingestWatcher.mjs`).
 *
 * Mirrors and validates the Colab Ultra Python pipeline
 * (`server/oliv/colab/oliv_drive_h3_ingest.py`) for all 6 personal Drive vaults:
 *   1. `archaix` / `archaix - academy`
 *   2. `Archaix Research Ingest`
 *   3. `Ophis`
 *   4. `PSYFR`
 *   5. `My predictions data`
 *   6. `Random Data` (strict default-DENY `.olivignore` subfolder allowlist)
 *
 * Guarantees:
 *   - Resumable incremental `SHA-256` + `modifiedTime` checkpoint diffing
 *     (`ingest_checkpoint.json`).
 *   - Graceful `0-byte` placeholder skip & logging (`SKIPPED_ZERO_BYTE`) with
 *     zero batch aborts.
 *   - Oversized `46-233 MB` PDF `20`-page chunking planner (`Docling + OCRmyPDF`).
 *   - Strict default-DENY `.olivignore` privacy enforcement on `Random Data`
 *     BEFORE reading any file bytes.
 *   - Canonical Equal-Area H3 Res-4 / Res-7 cell tagging (`h3PlanetaryGrid.mjs`)
 *     and dual-epoch arithmetic midpoint slip audits (`midpointVerifier.mjs`).
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { resolveH3Pair } from './h3PlanetaryGrid.mjs';
import { verifyMidpointTriple } from './ophis/midpointVerifier.mjs';

export const DRIVE_VAULT_SPECS = Object.freeze([
  Object.freeze({
    index: 1,
    id: 'archaix',
    names: Object.freeze(['archaix', 'archaix - academy']),
    privacyMode: 'ARCHIVE_INDEX',
    defaultEpistemic: 'COMPETING_HYPOTHESIS',
  }),
  Object.freeze({
    index: 2,
    id: 'archaix_research_ingest',
    names: Object.freeze(['Archaix Research Ingest']),
    privacyMode: 'ARCHIVE_INDEX',
    defaultEpistemic: 'COMPETING_HYPOTHESIS',
  }),
  Object.freeze({
    index: 3,
    id: 'ophis',
    names: Object.freeze(['Ophis']),
    privacyMode: 'ARCHIVE_INDEX',
    defaultEpistemic: 'VERIFIED_ARITHMETIC_IDENTITY',
  }),
  Object.freeze({
    index: 4,
    id: 'psyfr',
    names: Object.freeze(['PSYFR']),
    privacyMode: 'ARCHIVE_INDEX',
    defaultEpistemic: 'COMPETING_HYPOTHESIS',
  }),
  Object.freeze({
    index: 5,
    id: 'my_predictions_data',
    names: Object.freeze(['My predictions data']),
    privacyMode: 'ARCHIVE_INDEX',
    defaultEpistemic: 'VERIFIED_TELEMETRY',
  }),
  Object.freeze({
    index: 6,
    id: 'random_data',
    names: Object.freeze(['Random Data', 'Random Data 1', 'Random Data 2']),
    privacyMode: 'DEFAULT_DENY_ALLOWLIST',
    defaultEpistemic: 'VERIFIED_TELEMETRY',
  }),
]);

export const OVERSIZED_PDF_THRESHOLD_BYTES = 40 * 1024 * 1024;
export const PDF_CHUNK_PAGES = 20;

const RANDOM_DATA_ALLOWLIST = Object.freeze([
  /(^|\/)(sa[_ -]?goldfields?|goldfields?|geology|mineralogy|sarig|minerals?)(\/|$)/i,
  /(^|\/)(regional[_ -]?parks?|lake[_ -]?eyre|hydrology|watersheds?|catchments?|sa[_ -]?maps?)(\/|$)/i,
  /(^|\/)(permaculture|botanical|wild[_ -]?edibles?|foraging|orchards?|soil[_ -]?ecology)(\/|$)/i,
  /(^|\/)(diy|off[_ -]?grid|engineering|solar[_ -]?power|radio|rf[_ -]?notes|workshop|preparedness)(\/|$)/i,
]);

const RANDOM_DATA_HARD_DENY = Object.freeze([
  /(^|[/_ .-])(personal|private|family|kids?|medical|health|tax|ato|banking|bank[_ -]?(?:statement|account|details|cards?)|finance|invoices?|receipts?|passports?|ids?|licen[cs]es?|legal|contracts?|passwords?|secrets?|credentials?|admin|photos?[_ -]?family)([/_ .-]|$)/i,
  /\.(env|pem|key|p12|pfx|kdbx)$/i,
]);

/**
 * Evaluate strict DEFAULT-DENY `.olivignore` privacy policy for Vault 6
 * (`Random Data`). Hard-deny patterns always win even if nested inside an
 * allowlisted folder; any unlisted path is denied by default BEFORE reading.
 */
export function evaluateRandomDataPrivacyPolicy(relPath, olivignoreLines = []) {
  const cleanRel = String(relPath || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '');
  const normalized = `/${cleanRel}`;

  for (const rx of RANDOM_DATA_HARD_DENY) {
    if (rx.test(normalized)) {
      return {
        allowed: false,
        decision: 'DENIED_SENSITIVE_PATH',
        reason: `Hard-deny privacy rule matched (${rx.source})`,
        path: cleanRel,
      };
    }
  }

  for (const rawLine of Array.isArray(olivignoreLines) ? olivignoreLines : []) {
    const line = String(rawLine || '').trim();
    if (!line || line.startsWith('#') || line.startsWith('!')) continue;
    const token = line.replace(/^\/+|\/+$/g, '');
    if (!token) continue;
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`(^|/)${escaped}(/|$)`, 'i').test(normalized)) {
      return {
        allowed: false,
        decision: 'DENIED_OLIVIGNORE_RULE',
        reason: `Explicit .olivignore deny rule matched (${line})`,
        path: cleanRel,
      };
    }
  }

  for (const rx of RANDOM_DATA_ALLOWLIST) {
    if (rx.test(normalized)) {
      return {
        allowed: true,
        decision: 'ALLOWED_TECHNICAL_SUBFOLDER',
        reason: `Allowlisted technical/spatial subfolder matched (${rx.source})`,
        path: cleanRel,
      };
    }
  }

  return {
    allowed: false,
    decision: 'DENIED_DEFAULT_POLICY',
    reason:
      'Random Data enforces strict default-DENY outside allowlisted SA geology, Lake Eyre hydrology, permaculture, and off-grid engineering subfolders',
    path: cleanRel,
  };
}

/**
 * Compute bounded `20`-page PDF chunk ranges for oversized `46-233 MB` corpora.
 */
export function planPdfChunks(
  sizeBytes,
  { chunkPages = PDF_CHUNK_PAGES, estimatedPages = null } = {},
) {
  const bytes = Math.max(0, Number(sizeBytes) || 0);
  if (bytes < OVERSIZED_PDF_THRESHOLD_BYTES) {
    return {
      chunked: false,
      chunkPages,
      chunks: [],
    };
  }
  const totalPages =
    Number.isFinite(estimatedPages) && estimatedPages > 0
      ? Math.round(estimatedPages)
      : Math.max(
          chunkPages,
          Math.min(2000, Math.floor(bytes / (120 * 1024)) + 1),
        );
  const chunks = [];
  for (let start = 1; start <= totalPages; start += chunkPages) {
    const end = Math.min(totalPages, start + chunkPages - 1);
    chunks.push({ startPage: start, endPage: end, engine: 'docling+ocrmypdf' });
  }
  return {
    chunked: true,
    chunkPages,
    totalPages,
    chunks,
  };
}

function walkFilesRecursive(dirPath, baseDir = dirPath, acc = []) {
  if (!fs.existsSync(dirPath)) return acc;
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      walkFilesRecursive(full, baseDir, acc);
    } else if (entry.isFile()) {
      acc.push({
        fullPath: full,
        relPath: path.relative(baseDir, full).replace(/\\/g, '/'),
      });
    }
  }
  return acc;
}

function sha256BufferOrFile(fullPath) {
  const hash = createHash('sha256');
  const fd = fs.openSync(fullPath, 'r');
  try {
    const buf = Buffer.allocUnsafe(65536);
    let bytesRead = 0;
    while ((bytesRead = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(bytesRead === buf.length ? buf : buf.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

const TRIPLE_RX =
  /(-?\d{3,4}(?:\.\d+)?)\s*(?:->|→)\s*(-?\d{3,4}(?:\.\d+)?)\s*(?:->|→)\s*(-?\d{3,4}(?:\.\d+)?)/g;
const COORD_RX = /(-?\d{1,2}\.\d{3,6})\s*,\s*(-?\d{1,3}\.\d{3,6})/g;

/**
 * Run incremental delta ingest scan over a local mirror (or test fixture) of
 * the 6 Google Drive vaults, enforcing `SHA-256` + `modifiedTime` checkpoints,
 * graceful `0-byte` placeholder skipping, `20`-page large-PDF chunk planning,
 * strict default-DENY `.olivignore` privacy on `Random Data`, H3 tagging, and
 * dual-epoch midpoint slip auditing.
 */
export function scanDriveVaultDelta({
  driveRoot,
  checkpoint = null,
  writeCheckpointPath = null,
} = {}) {
  const prevCheckpoint =
    checkpoint && typeof checkpoint === 'object'
      ? {
          version: checkpoint.version || '3B.1',
          files: { ...(checkpoint.files || {}) },
          skippedZeroByte: [...(checkpoint.skippedZeroByte || [])],
          deniedPrivacy: [...(checkpoint.deniedPrivacy || [])],
        }
      : {
          version: '3B.1',
          files: {},
          skippedZeroByte: [],
          deniedPrivacy: [],
        };

  const stats = {
    scanned: 0,
    processed: 0,
    skippedUnchanged: 0,
    skippedZeroByte: 0,
    deniedPrivacy: 0,
    chunkedLargePdfs: 0,
    midpointSlipsFlagged: 0,
  };
  const processedFiles = [];
  const skippedZeroByte = [];
  const deniedPrivacy = [];
  const extractedNodes = [];
  const midpointAudits = [];

  for (const vault of DRIVE_VAULT_SPECS) {
    let vaultDir = null;
    for (const name of vault.names) {
      const candidate = path.join(String(driveRoot || ''), name);
      if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
        vaultDir = candidate;
        break;
      }
    }
    if (!vaultDir) continue;

    const ignorePath = path.join(vaultDir, '.olivignore');
    const olivignoreLines =
      vault.privacyMode === 'DEFAULT_DENY_ALLOWLIST' &&
      fs.existsSync(ignorePath)
        ? fs.readFileSync(ignorePath, 'utf8').split(/\r?\n/)
        : [];

    const files = walkFilesRecursive(vaultDir);
    for (const item of files) {
      if (path.basename(item.fullPath) === '.olivignore') continue;
      stats.scanned += 1;
      const vaultKey = `${vault.id}/${item.relPath}`;

      // 1. Strict DEFAULT-DENY privacy check BEFORE reading any file bytes
      if (vault.privacyMode === 'DEFAULT_DENY_ALLOWLIST') {
        const verdict = evaluateRandomDataPrivacyPolicy(
          item.relPath,
          olivignoreLines,
        );
        if (!verdict.allowed) {
          stats.deniedPrivacy += 1;
          deniedPrivacy.push({ vaultKey, ...verdict });
          prevCheckpoint.deniedPrivacy.push({ vaultKey, ...verdict });
          continue;
        }
      }

      // 2. Gracefully skip & log 0-byte placeholder files without aborting
      const st = fs.statSync(item.fullPath);
      const modifiedTime = Math.floor(st.mtimeMs / 1000);
      if (st.size === 0) {
        stats.skippedZeroByte += 1;
        const entry = {
          vaultKey,
          status: 'SKIPPED_ZERO_BYTE',
          modifiedTime,
        };
        skippedZeroByte.push(entry);
        prevCheckpoint.skippedZeroByte.push(entry);
        continue;
      }

      // 3. Incremental SHA-256 + modifiedTime delta check
      const prev = prevCheckpoint.files[vaultKey];
      if (
        prev &&
        prev.modifiedTime === modifiedTime &&
        prev.sizeBytes === st.size
      ) {
        stats.skippedUnchanged += 1;
        continue;
      }

      const sha256 = sha256BufferOrFile(item.fullPath);
      if (prev && prev.sha256 === sha256) {
        prev.modifiedTime = modifiedTime;
        stats.skippedUnchanged += 1;
        continue;
      }

      // 4. Oversized PDF 20-page chunk plan
      const ext = path.extname(item.fullPath).toLowerCase();
      const pdfPlan =
        ext === '.pdf'
          ? planPdfChunks(st.size)
          : { chunked: false, chunks: [] };
      if (pdfPlan.chunked) {
        stats.chunkedLargePdfs += 1;
      }

      // 5. Textual midpoint slip audit & H3 coordinate tagging
      if (['.txt', '.md', '.csv', '.json', '.html', '.oph'].includes(ext)) {
        const text = fs
          .readFileSync(item.fullPath, 'utf8')
          .slice(0, 512 * 1024);
        TRIPLE_RX.lastIndex = 0;
        let tm;
        while ((tm = TRIPLE_RX.exec(text)) !== null) {
          const audit = verifyMidpointTriple({
            start: Number(tm[1]),
            claimedMidpoint: Number(tm[2]),
            end: Number(tm[3]),
          });
          midpointAudits.push({ sourceFile: vaultKey, ...audit });
          if (audit.slipDetected) stats.midpointSlipsFlagged += 1;
        }
        COORD_RX.lastIndex = 0;
        let cm;
        let cIdx = 0;
        while ((cm = COORD_RX.exec(text)) !== null && cIdx < 16) {
          const lat = Number(cm[1]);
          const lon = Number(cm[2]);
          if (lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
            const h3 = resolveH3Pair(lat, lon);
            extractedNodes.push({
              id: `${vault.id}-${sha256.slice(0, 10)}-${cIdx}`,
              vaultId: vault.id,
              title: path.basename(item.fullPath, ext),
              lat,
              lon,
              h3Res4: h3.res4,
              h3Res7: h3.res7,
              epistemicBadge: vault.defaultEpistemic,
              sourceFile: vaultKey,
            });
            cIdx += 1;
          }
        }
      }

      const record = {
        vaultKey,
        sha256,
        modifiedTime,
        sizeBytes: st.size,
        chunkCount: pdfPlan.chunks.length,
      };
      prevCheckpoint.files[vaultKey] = record;
      processedFiles.push(record);
      stats.processed += 1;
    }
  }

  if (writeCheckpointPath) {
    fs.mkdirSync(path.dirname(writeCheckpointPath), { recursive: true });
    fs.writeFileSync(
      writeCheckpointPath,
      `${JSON.stringify(prevCheckpoint, null, 2)}\n`,
      'utf8',
    );
  }

  return {
    stats,
    processedFiles,
    skippedZeroByte,
    deniedPrivacy,
    extractedNodes,
    midpointAudits,
    checkpoint: prevCheckpoint,
  };
}
