/**
 * Zero-dependency pure-Node ESM `.xlsx` workbook parser.
 *
 * Uses `node:zlib` to read OpenXML ZIP entries directly and extracts:
 *   - workbook sheets + target paths
 *   - sharedStrings
 *   - cell fill styles (`patternType`, `fgColor`, `bgColor`)
 *   - cell values (`v`), formulas (`f`), style indices (`s`), and fill metadata
 *
 * Strictly confined to `server/oliv/ophis/` for Zero-Touch Upstream Isolation.
 */
import fs from 'node:fs';
import zlib from 'node:zlib';

const ZIP_EOCD_SIG = 0x06054b50;
const ZIP_CDH_SIG = 0x02014b50;
const ZIP_LFH_SIG = 0x04034b50;

/**
 * Extract all entries from a ZIP buffer into a Map<entryName, Buffer>.
 *
 * @param {Buffer} buffer
 * @returns {Map<string, Buffer>}
 */
export function unzipBuffer(buffer) {
  let eocdOffset = -1;
  const minOffset = Math.max(0, buffer.length - 65557);
  for (let i = buffer.length - 22; i >= minOffset; i -= 1) {
    if (buffer.readUInt32LE(i) === ZIP_EOCD_SIG) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error(
      'Invalid ZIP/XLSX file: End of Central Directory not found',
    );
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);
  const entries = new Map();

  let cursor = cdOffset;
  for (let idx = 0; idx < totalEntries; idx += 1) {
    if (buffer.readUInt32LE(cursor) !== ZIP_CDH_SIG) {
      throw new Error(`Invalid ZIP central directory header at index ${idx}`);
    }
    const compressionMethod = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const nameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);
    const name = buffer.toString('utf8', cursor + 46, cursor + 46 + nameLen);
    cursor += 46 + nameLen + extraLen + commentLen;

    if (buffer.readUInt32LE(localHeaderOffset) !== ZIP_LFH_SIG) {
      throw new Error(`Invalid ZIP local header for entry ${name}`);
    }
    const lfhNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
    const lfhExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;
    const rawSlice = buffer.subarray(dataStart, dataStart + compressedSize);

    let data;
    if (compressionMethod === 0) {
      data = Buffer.from(rawSlice);
    } else if (compressionMethod === 8) {
      data = zlib.inflateRawSync(rawSlice);
    } else {
      throw new Error(
        `Unsupported ZIP compression method ${compressionMethod} for ${name}`,
      );
    }
    entries.set(name, data);
  }
  return entries;
}

function decodeXmlEntities(text) {
  return String(text || '')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#([0-9]+);/g, (_, dec) =>
      String.fromCodePoint(Number.parseInt(dec, 10)),
    )
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}

function parseAttributes(attrText) {
  const attrs = {};
  const regex = /([a-zA-Z0-9_:-]+)="([^"]*)"/g;
  let match;
  while ((match = regex.exec(attrText)) !== null) {
    attrs[match[1]] = decodeXmlEntities(match[2]);
  }
  return attrs;
}

function extractSharedStrings(xmlText) {
  const strings = [];
  if (!xmlText) return strings;
  const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let siMatch;
  while ((siMatch = siRegex.exec(xmlText)) !== null) {
    const body = siMatch[1];
    let combined = '';
    const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
    let tMatch;
    while ((tMatch = tRegex.exec(body)) !== null) {
      combined += decodeXmlEntities(tMatch[1]);
    }
    strings.push(combined);
  }
  return strings;
}

function extractStyles(xmlText) {
  if (!xmlText) return { fills: [], xfs: [] };
  const fills = [];
  const fillsBlock = /<fills\b[^>]*>([\s\S]*?)<\/fills>/.exec(xmlText);
  if (fillsBlock) {
    const fillRegex = /<fill\b[^>]*>([\s\S]*?)<\/fill>/g;
    let fMatch;
    while ((fMatch = fillRegex.exec(fillsBlock[1])) !== null) {
      const pfMatch =
        /<patternFill\b([^>]*?)(?:\/>|>([\s\S]*?)<\/patternFill>)/.exec(
          fMatch[1],
        );
      if (!pfMatch) {
        fills.push(null);
        continue;
      }
      const pfAttrs = parseAttributes(pfMatch[1]);
      const pfBody = pfMatch[2] || '';
      const fgMatch = /<fgColor\b([^>]*?)\/?>/.exec(pfBody);
      const bgMatch = /<bgColor\b([^>]*?)\/?>/.exec(pfBody);
      fills.push({
        patternType: pfAttrs.patternType || 'none',
        fgColor: fgMatch ? parseAttributes(fgMatch[1]) : {},
        bgColor: bgMatch ? parseAttributes(bgMatch[1]) : {},
      });
    }
  }

  const xfs = [];
  const cellXfsBlock = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(xmlText);
  if (cellXfsBlock) {
    const xfRegex = /<xf\b([^>]*?)(?:\/>|>[\s\S]*?<\/xf>)/g;
    let xfMatch;
    while ((xfMatch = xfRegex.exec(cellXfsBlock[1])) !== null) {
      const attrs = parseAttributes(xfMatch[1]);
      const fillId = Number.parseInt(attrs.fillId || '0', 10);
      const fontId = Number.parseInt(attrs.fontId || '0', 10);
      xfs.push({
        fillId,
        fontId,
        fill: fillId >= 0 && fillId < fills.length ? fills[fillId] : null,
      });
    }
  }

  return { fills, xfs };
}

function parseWorksheetRows(xmlText, sharedStrings, xfs) {
  const rows = [];
  const rowRegex = /<row\b([^>]*)>([\s\S]*?)<\/row>/g;
  let rMatch;
  while ((rMatch = rowRegex.exec(xmlText)) !== null) {
    const rowAttrs = parseAttributes(rMatch[1]);
    const rowNumber = Number.parseInt(rowAttrs.r || '0', 10);
    const cells = {};
    const cellRegex = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cMatch;
    while ((cMatch = cellRegex.exec(rMatch[2])) !== null) {
      const cAttrs = parseAttributes(cMatch[1]);
      const ref = cAttrs.r || '';
      const colMatch = /^[A-Z]+/.exec(ref);
      if (!colMatch) continue;
      const col = colMatch[0];
      const type = cAttrs.t || null;
      const styleIdx =
        cAttrs.s !== undefined ? Number.parseInt(cAttrs.s, 10) : -1;
      const body = cMatch[2] || '';
      const fMatch = /<f\b[^>]*>([\s\S]*?)<\/f>/.exec(body);
      const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body);
      let value = null;
      if (type === 's' && vMatch) {
        const idx = Number.parseInt(vMatch[1], 10);
        value = sharedStrings[idx] ?? null;
      } else if (type === 'inlineStr') {
        let inlineText = '';
        const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
        let tMatch;
        while ((tMatch = tRegex.exec(body)) !== null) {
          inlineText += decodeXmlEntities(tMatch[1]);
        }
        value = inlineText;
      } else if (vMatch) {
        value = decodeXmlEntities(vMatch[1]);
      }
      cells[col] = {
        ref,
        col,
        type,
        value,
        formula: fMatch ? decodeXmlEntities(fMatch[1]) : null,
        styleIndex: styleIdx,
        fill:
          styleIdx >= 0 && styleIdx < xfs.length ? xfs[styleIdx].fill : null,
      };
    }
    rows.push({ rowNumber, cells });
  }
  return rows;
}

/**
 * Parse an `.xlsx` workbook from disk into structured sheets with values,
 * formulas, and style fill metadata.
 *
 * @param {string} filePath
 * @returns {{ sheetNames: string[], sheets: Record<string, Array<{ rowNumber: number, cells: Record<string, object> }>> }}
 */
export function readXlsxFile(filePath) {
  const buf = fs.readFileSync(filePath);
  const entries = unzipBuffer(buf);

  const sharedStringsXml = entries
    .get('xl/sharedStrings.xml')
    ?.toString('utf8');
  const stylesXml = entries.get('xl/styles.xml')?.toString('utf8');
  const relsXml = entries.get('xl/_rels/workbook.xml.rels')?.toString('utf8');
  const wbXml = entries.get('xl/workbook.xml')?.toString('utf8');

  if (!wbXml || !relsXml) {
    throw new Error(`Invalid XLSX workbook structure in ${filePath}`);
  }

  const sharedStrings = extractSharedStrings(sharedStringsXml);
  const { xfs } = extractStyles(stylesXml);

  const rels = new Map();
  const relRegex = /<Relationship\b([^>]*?)\/?>/g;
  let relMatch;
  while ((relMatch = relRegex.exec(relsXml)) !== null) {
    const attrs = parseAttributes(relMatch[1]);
    if (attrs.Id && attrs.Target) {
      rels.set(attrs.Id, attrs.Target);
    }
  }

  const sheetNames = [];
  const sheets = {};
  const sheetRegex = /<sheet\b([^>]*?)\/?>/g;
  let shMatch;
  while ((shMatch = sheetRegex.exec(wbXml)) !== null) {
    const attrs = parseAttributes(shMatch[1]);
    const name = attrs.name;
    const rid = attrs['r:id'];
    if (!name || !rid || !rels.has(rid)) continue;
    let target = rels.get(rid).replace(/^\/+/, '');
    if (!target.startsWith('xl/')) {
      target = `xl/${target}`;
    }
    const sheetBuf = entries.get(target);
    if (!sheetBuf) continue;
    sheetNames.push(name);
    sheets[name] = parseWorksheetRows(
      sheetBuf.toString('utf8'),
      sharedStrings,
      xfs,
    );
  }

  return { sheetNames, sheets };
}
