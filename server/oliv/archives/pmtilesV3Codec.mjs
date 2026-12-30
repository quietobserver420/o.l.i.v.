/**
 * Phase 3B.1 — Spec-Compliant PMTiles v3 Binary Encoder & Decoder
 * (`server/oliv/archives/pmtilesV3Codec.mjs`).
 *
 * Encodes genuine `127-byte` `"PMTiles\x03"` headers + unsigned LEB128 varint
 * Hilbert-curve directories + tile payloads (zero npm dependencies), sharing
 * exact header/directory/Hilbert decoding with `src/oliv/pmtilesRangeReader.mjs`.
 */

import {
  decodePmtilesHeader,
  deserializePmtilesDirectory,
  findPmtilesEntry,
  latLonToTileXY,
  PMTILES_COMPRESSION,
  PMTILES_TILE_TYPE,
  PMTILES_V3_HEADER_BYTES,
  PMTILES_V3_MAGIC,
  PMTILES_V3_SPEC_VERSION,
  readVarint,
  tileIdToZxy,
  zxyToTileId,
} from '../../../src/oliv/pmtilesRangeReader.mjs';

export {
  decodePmtilesHeader,
  deserializePmtilesDirectory,
  findPmtilesEntry,
  latLonToTileXY,
  PMTILES_COMPRESSION,
  PMTILES_TILE_TYPE,
  PMTILES_V3_HEADER_BYTES,
  PMTILES_V3_MAGIC,
  PMTILES_V3_SPEC_VERSION,
  readVarint,
  tileIdToZxy,
  zxyToTileId,
};

/**
 * Encode a non-negative integer as unsigned LEB128 varint bytes.
 */
export function writeVarint(value, out) {
  let v = BigInt(Math.max(0, Math.trunc(Number(value) || 0)));
  while (v >= 0x80n) {
    out.push(Number((v & 0x7fn) | 0x80n));
    v >>= 7n;
  }
  out.push(Number(v));
}

/**
 * Serialize sorted PMTiles v3 directory entries into compact LEB128 bytes.
 */
export function serializePmtilesDirectory(entries = []) {
  const out = [];
  writeVarint(entries.length, out);
  let lastId = 0;
  for (let i = 0; i < entries.length; i += 1) {
    const delta = entries[i].tileId - lastId;
    writeVarint(delta, out);
    lastId = entries[i].tileId;
  }
  for (let i = 0; i < entries.length; i += 1) {
    writeVarint(entries[i].runLength, out);
  }
  for (let i = 0; i < entries.length; i += 1) {
    writeVarint(entries[i].length, out);
  }
  for (let i = 0; i < entries.length; i += 1) {
    if (
      i > 0 &&
      entries[i].offset === entries[i - 1].offset + entries[i - 1].length
    ) {
      writeVarint(0, out);
    } else {
      writeVarint(entries[i].offset + 1, out);
    }
  }
  return Uint8Array.from(out);
}

/**
 * Encode a complete spec-compliant PMTiles v3 binary archive (`Uint8Array`)
 * with an exact `127-byte` `"PMTiles\x03"` header, Hilbert-sorted directory,
 * JSON metadata block, and concatenated tile data payload.
 *
 * @param {object} params
 * @param {Array<{ z: number, x: number, y: number, data: Uint8Array | Buffer | string | object }>} params.tiles
 * @param {object} [params.metadata]
 * @param {number} [params.tileType]
 * @param {{ minLon: number, minLat: number, maxLon: number, maxLat: number }} [params.bounds]
 * @param {{ zoom: number, lon: number, lat: number }} [params.center]
 * @returns {Uint8Array}
 */
export function encodePmtilesV3({
  tiles = [],
  metadata = {},
  tileType = PMTILES_TILE_TYPE.UNKNOWN,
  bounds = { minLon: -180, minLat: -85, maxLon: 180, maxLat: 85 },
  center = { zoom: 2, lon: 138.5117, lat: -34.4385 },
} = {}) {
  const textEncoder = new TextEncoder();
  const normalized = tiles
    .map((t) => {
      const tileId = zxyToTileId(t.z, t.x, t.y);
      let bytes;
      if (t.data instanceof Uint8Array) {
        bytes = t.data;
      } else if (typeof t.data === 'string') {
        bytes = textEncoder.encode(t.data);
      } else {
        bytes = textEncoder.encode(JSON.stringify(t.data ?? {}));
      }
      return { z: t.z, x: t.x, y: t.y, tileId, bytes };
    })
    .sort((a, b) => a.tileId - b.tileId);

  // Deduplicate identical TileIDs (keep last)
  const uniqueTiles = [];
  for (let i = 0; i < normalized.length; i += 1) {
    if (
      uniqueTiles.length > 0 &&
      uniqueTiles[uniqueTiles.length - 1].tileId === normalized[i].tileId
    ) {
      uniqueTiles[uniqueTiles.length - 1] = normalized[i];
    } else {
      uniqueTiles.push(normalized[i]);
    }
  }

  let minZoom = 25;
  let maxZoom = 0;
  let tileDataTotal = 0;
  const dirEntries = [];
  for (let i = 0; i < uniqueTiles.length; i += 1) {
    const t = uniqueTiles[i];
    if (t.z < minZoom) minZoom = t.z;
    if (t.z > maxZoom) maxZoom = t.z;
    dirEntries.push({
      tileId: t.tileId,
      offset: tileDataTotal,
      length: t.bytes.byteLength,
      runLength: 1,
    });
    tileDataTotal += t.bytes.byteLength;
  }
  if (uniqueTiles.length === 0) {
    minZoom = 0;
    maxZoom = 0;
  }

  const rootDirBytes = serializePmtilesDirectory(dirEntries);
  const metadataBytes = textEncoder.encode(JSON.stringify(metadata || {}));

  const rootDirOffset = PMTILES_V3_HEADER_BYTES;
  const jsonMetadataOffset = rootDirOffset + rootDirBytes.byteLength;
  const leafDirsOffset = jsonMetadataOffset + metadataBytes.byteLength;
  const leafDirsLength = 0;
  const tileDataOffset = leafDirsOffset + leafDirsLength;
  const totalBytes = tileDataOffset + tileDataTotal;

  const out = new Uint8Array(totalBytes);
  const dv = new DataView(out.buffer);

  // Exact 127-byte PMTiles v3 header
  for (let i = 0; i < PMTILES_V3_MAGIC.length; i += 1) {
    out[i] = PMTILES_V3_MAGIC.charCodeAt(i);
  }
  out[7] = PMTILES_V3_SPEC_VERSION;
  dv.setBigUint64(8, BigInt(rootDirOffset), true);
  dv.setBigUint64(16, BigInt(rootDirBytes.byteLength), true);
  dv.setBigUint64(24, BigInt(jsonMetadataOffset), true);
  dv.setBigUint64(32, BigInt(metadataBytes.byteLength), true);
  dv.setBigUint64(40, BigInt(leafDirsOffset), true);
  dv.setBigUint64(48, BigInt(leafDirsLength), true);
  dv.setBigUint64(56, BigInt(tileDataOffset), true);
  dv.setBigUint64(64, BigInt(tileDataTotal), true);
  dv.setBigUint64(72, BigInt(uniqueTiles.length), true);
  dv.setBigUint64(80, BigInt(dirEntries.length), true);
  dv.setBigUint64(88, BigInt(uniqueTiles.length), true);
  out[96] = 1; // clustered = true
  out[97] = PMTILES_COMPRESSION.NONE;
  out[98] = PMTILES_COMPRESSION.NONE;
  out[99] = tileType & 0xff;
  out[100] = minZoom & 0xff;
  out[101] = maxZoom & 0xff;
  dv.setInt32(102, Math.round((bounds.minLon ?? -180) * 1e7), true);
  dv.setInt32(106, Math.round((bounds.minLat ?? -85) * 1e7), true);
  dv.setInt32(110, Math.round((bounds.maxLon ?? 180) * 1e7), true);
  dv.setInt32(114, Math.round((bounds.maxLat ?? 85) * 1e7), true);
  out[118] = Math.max(0, Math.min(25, Math.trunc(center.zoom ?? minZoom)));
  dv.setInt32(119, Math.round((center.lon ?? 0) * 1e7), true);
  dv.setInt32(123, Math.round((center.lat ?? 0) * 1e7), true);

  out.set(rootDirBytes, rootDirOffset);
  out.set(metadataBytes, jsonMetadataOffset);
  let cursor = tileDataOffset;
  for (let i = 0; i < uniqueTiles.length; i += 1) {
    out.set(uniqueTiles[i].bytes, cursor);
    cursor += uniqueTiles[i].bytes.byteLength;
  }

  return out;
}

/**
 * Parse a single RFC 9110 `Range: bytes=start-end` header against `totalSize`.
 * Returns `{ ok: true, start, end }` or `{ ok: false, invalid: true }`.
 */
export function parseHttpByteRange(rangeHeader, totalSize) {
  const raw = String(rangeHeader || '').trim();
  if (!raw) return { ok: false, invalid: false };
  const m = /^bytes=(\d*)-(\d*)$/i.exec(raw);
  if (!m) return { ok: false, invalid: true };
  const startStr = m[1];
  const endStr = m[2];
  if (!startStr && !endStr) return { ok: false, invalid: true };

  let start;
  let end;
  if (!startStr) {
    const suffixLen = Number.parseInt(endStr, 10);
    if (!Number.isFinite(suffixLen) || suffixLen <= 0) {
      return { ok: false, invalid: true };
    }
    start = Math.max(0, totalSize - suffixLen);
    end = totalSize - 1;
  } else {
    start = Number.parseInt(startStr, 10);
    end = endStr ? Number.parseInt(endStr, 10) : totalSize - 1;
  }
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    start >= totalSize ||
    end < start
  ) {
    return { ok: false, invalid: true };
  }
  return {
    ok: true,
    start,
    end: Math.min(end, totalSize - 1),
  };
}
