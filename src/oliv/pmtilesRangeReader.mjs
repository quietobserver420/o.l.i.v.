/**
 * Phase 3B.1 — Spec-Compliant PMTiles v3 Client Byte-Range Reader & Codec
 * (`src/oliv/pmtilesRangeReader.mjs`).
 *
 * Pure browser/Node ES module (ZERO `node:*`, ZERO `server/*`, ZERO `cesium`):
 *  - Parses exact `127-byte` `"PMTiles\x03"` headers (`bytes 0..126`),
 *  - Implements PMTiles v3 Hilbert-curve `zxyToTileId` / `tileIdToZxy`,
 *  - Decodes unsigned LEB128 varint run-length directories,
 *  - Streams remote `.pmtiles` archives over HTTP `206 Partial Content`
 *    `Range: bytes=start-end` requests with zero full-file downloads.
 */

export const PMTILES_V3_HEADER_BYTES = 127;
export const PMTILES_V3_MAGIC = 'PMTiles';
export const PMTILES_V3_SPEC_VERSION = 3;

export const PMTILES_COMPRESSION = Object.freeze({
  UNKNOWN: 0,
  NONE: 1,
  GZIP: 2,
  BROTLI: 3,
  ZSTD: 4,
});

export const PMTILES_TILE_TYPE = Object.freeze({
  UNKNOWN: 0,
  MVT: 1,
  PNG: 2,
  JPEG: 3,
  WEBP: 4,
  AVIF: 5,
});

const TZ_VALUES = (() => {
  const arr = [0n];
  let acc = 0n;
  for (let z = 0; z < 26; z += 1) {
    acc += 1n << BigInt(2 * z);
    arr.push(acc);
  }
  return arr;
})();

function rotateHilbert(n, xy, rx, ry) {
  if (ry === 0n) {
    if (rx === 1n) {
      xy[0] = n - 1n - xy[0];
      xy[1] = n - 1n - xy[1];
    }
    const tmp = xy[0];
    xy[0] = xy[1];
    xy[1] = tmp;
  }
}

/**
 * Convert Web Mercator `(z, x, y)` to a PMTiles v3 Hilbert Curve TileID (`number`).
 */
export function zxyToTileId(z, x, y) {
  const zoom = Math.max(0, Math.min(25, Math.trunc(Number(z) || 0)));
  if (zoom === 0) return 0;
  const n = 1n << BigInt(zoom);
  const xy = [
    BigInt(Math.max(0, Math.trunc(Number(x) || 0))) % n,
    BigInt(Math.max(0, Math.trunc(Number(y) || 0))) % n,
  ];
  let d = 0n;
  for (let s = n >> 1n; s > 0n; s >>= 1n) {
    const rx = (xy[0] & s) > 0n ? 1n : 0n;
    const ry = (xy[1] & s) > 0n ? 1n : 0n;
    d += s * s * ((3n * rx) ^ ry);
    rotateHilbert(s, xy, rx, ry);
  }
  return Number(TZ_VALUES[zoom] + d);
}

/**
 * Convert a PMTiles v3 Hilbert Curve TileID back to `[z, x, y]`.
 */
export function tileIdToZxy(tileId) {
  const id = BigInt(Math.max(0, Math.trunc(Number(tileId) || 0)));
  if (id === 0n) return [0, 0, 0];
  let zoom = 0;
  for (let z = 0; z < TZ_VALUES.length - 1; z += 1) {
    if (id < TZ_VALUES[z + 1]) {
      zoom = z;
      break;
    }
  }
  const n = 1n << BigInt(zoom);
  let t = id - TZ_VALUES[zoom];
  const xy = [0n, 0n];
  for (let s = 1n; s < n; s <<= 1n) {
    const rx = 1n & (t >> 1n);
    const ry = 1n & (t ^ rx);
    rotateHilbert(s, xy, rx, ry);
    xy[0] += s * rx;
    xy[1] += s * ry;
    t >>= 2n;
  }
  return [zoom, Number(xy[0]), Number(xy[1])];
}

/**
 * Decode an unsigned LEB128 varint from `bytes` starting at `state.pos`.
 */
export function readVarint(bytes, state) {
  let result = 0n;
  let shift = 0n;
  while (state.pos < bytes.length) {
    const b = BigInt(bytes[state.pos++]);
    result |= (b & 0x7fn) << shift;
    if ((b & 0x80n) === 0n) return Number(result);
    shift += 7n;
    if (shift > 63n) {
      throw new Error('Invalid PMTiles v3 varint overflow');
    }
  }
  throw new Error('Unexpected EOF while reading PMTiles v3 varint');
}

/**
 * Decode a spec-compliant `127-byte` `"PMTiles\x03"` header into structured fields.
 */
export function decodePmtilesHeader(inputBytes) {
  const bytes =
    inputBytes instanceof Uint8Array
      ? inputBytes
      : new Uint8Array(inputBytes || 0);
  if (bytes.byteLength < PMTILES_V3_HEADER_BYTES) {
    throw new Error(
      `PMTiles v3 header requires at least ${PMTILES_V3_HEADER_BYTES} bytes (got ${bytes.byteLength})`,
    );
  }
  const magic = String.fromCharCode(
    bytes[0],
    bytes[1],
    bytes[2],
    bytes[3],
    bytes[4],
    bytes[5],
    bytes[6],
  );
  const specVersion = bytes[7];
  if (magic !== PMTILES_V3_MAGIC || specVersion !== PMTILES_V3_SPEC_VERSION) {
    throw new Error(
      `Invalid PMTiles v3 magic/version: ${JSON.stringify(magic)} v${specVersion}`,
    );
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u64 = (off) => Number(dv.getBigUint64(off, true));
  const i32 = (off) => dv.getInt32(off, true);
  return {
    magic,
    specVersion,
    headerBytes: PMTILES_V3_HEADER_BYTES,
    rootDirOffset: u64(8),
    rootDirLength: u64(16),
    jsonMetadataOffset: u64(24),
    jsonMetadataLength: u64(32),
    leafDirsOffset: u64(40),
    leafDirsLength: u64(48),
    tileDataOffset: u64(56),
    tileDataLength: u64(64),
    numAddressedTiles: u64(72),
    numTileEntries: u64(80),
    numTileContents: u64(88),
    clustered: bytes[96] === 1,
    internalCompression: bytes[97],
    tileCompression: bytes[98],
    tileType: bytes[99],
    minZoom: bytes[100],
    maxZoom: bytes[101],
    minLon: i32(102) / 1e7,
    minLat: i32(106) / 1e7,
    maxLon: i32(110) / 1e7,
    maxLat: i32(114) / 1e7,
    centerZoom: bytes[118],
    centerLon: i32(119) / 1e7,
    centerLat: i32(123) / 1e7,
  };
}

/**
 * Deserialize a PMTiles v3 varint-encoded directory buffer into entry objects
 * `{ tileId, offset, length, runLength }`.
 */
export function deserializePmtilesDirectory(inputBytes) {
  const bytes =
    inputBytes instanceof Uint8Array
      ? inputBytes
      : new Uint8Array(inputBytes || 0);
  if (bytes.byteLength === 0) return [];
  const state = { pos: 0 };
  const numEntries = readVarint(bytes, state);
  const entries = new Array(numEntries);

  let lastId = 0;
  for (let i = 0; i < numEntries; i += 1) {
    lastId += readVarint(bytes, state);
    entries[i] = { tileId: lastId, offset: 0, length: 0, runLength: 1 };
  }
  for (let i = 0; i < numEntries; i += 1) {
    entries[i].runLength = readVarint(bytes, state);
  }
  for (let i = 0; i < numEntries; i += 1) {
    entries[i].length = readVarint(bytes, state);
  }
  for (let i = 0; i < numEntries; i += 1) {
    const tmp = readVarint(bytes, state);
    if (i > 0 && tmp === 0) {
      entries[i].offset = entries[i - 1].offset + entries[i - 1].length;
    } else {
      entries[i].offset = tmp - 1;
    }
  }
  return entries;
}

/**
 * Binary-search a sorted PMTiles v3 directory for `tileId`.
 */
export function findPmtilesEntry(entries, tileId) {
  let m = 0;
  let n = entries.length - 1;
  while (m <= n) {
    const k = (n + m) >> 1;
    const cmp = tileId - entries[k].tileId;
    if (cmp > 0) m = k + 1;
    else if (cmp < 0) n = k - 1;
    else return entries[k];
  }
  if (n >= 0) {
    const candidate = entries[n];
    if (
      candidate.runLength === 0 ||
      tileId - candidate.tileId < candidate.runLength
    ) {
      return candidate;
    }
  }
  return null;
}

/**
 * Convert WGS84 `(lat, lon)` to Web Mercator slippy tile `(x, y)` at zoom `z`.
 */
export function latLonToTileXY(lat, lon, z) {
  const zoom = Math.max(0, Math.min(20, Math.trunc(Number(z) || 0)));
  const n = 2 ** zoom;
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, Number(lat)));
  const latRad = (clampedLat * Math.PI) / 180;
  const x = Math.max(0, Math.min(n - 1, Math.floor(((lon + 180) / 360) * n)));
  const y = Math.max(
    0,
    Math.min(
      n - 1,
      Math.floor(
        ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) /
          2) *
          n,
      ),
    ),
  );
  return { z: zoom, x, y };
}

/**
 * Create a browser/Node HTTP `206 Partial Content` Byte-Range reader for a
 * PMTiles v3 archive URL (e.g. `/api/oliv/archives/pmtiles/historical_nodes.pmtiles`).
 */
export function createPmtilesRangeReader(
  url,
  {
    fetchImpl = (...args) => globalThis.fetch(...args),
    headers: baseHeaders = {},
  } = {},
) {
  let cachedHeader = null;
  let cachedRootDir = null;
  let cachedMetadata = null;
  const rangeRequests = [];

  const fetchRange = async (start, length) => {
    const end = start + Math.max(1, length) - 1;
    const rangeHeader = `bytes=${start}-${end}`;
    const resp = await fetchImpl(url, {
      method: 'GET',
      credentials: 'same-origin',
      headers: {
        ...baseHeaders,
        Range: rangeHeader,
      },
    });
    if (!resp || (resp.status !== 206 && resp.status !== 200)) {
      throw new Error(
        `PMTiles Range ${rangeHeader} failed with HTTP ${resp?.status || 'ERR'}`,
      );
    }
    const buf = new Uint8Array(await resp.arrayBuffer());
    const slice =
      resp.status === 200 && buf.byteLength > length
        ? buf.subarray(start, start + length)
        : buf;
    rangeRequests.push({
      range: rangeHeader,
      status: resp.status,
      contentRange: resp.headers?.get?.('content-range') || null,
      bytesReceived: slice.byteLength,
    });
    return {
      status: resp.status,
      contentRange: resp.headers?.get?.('content-range') || null,
      acceptRanges: resp.headers?.get?.('accept-ranges') || null,
      bytes: slice,
    };
  };

  const getHeader = async () => {
    if (cachedHeader) return cachedHeader;
    const res = await fetchRange(0, PMTILES_V3_HEADER_BYTES);
    cachedHeader = {
      ...decodePmtilesHeader(res.bytes),
      httpStatus: res.status,
      contentRange: res.contentRange,
      acceptRanges: res.acceptRanges,
    };
    return cachedHeader;
  };

  const getRootDirectory = async () => {
    if (cachedRootDir) return cachedRootDir;
    const hdr = await getHeader();
    if (!hdr.rootDirLength) {
      cachedRootDir = [];
      return cachedRootDir;
    }
    const res = await fetchRange(hdr.rootDirOffset, hdr.rootDirLength);
    cachedRootDir = deserializePmtilesDirectory(res.bytes);
    return cachedRootDir;
  };

  const getMetadata = async () => {
    if (cachedMetadata) return cachedMetadata;
    const hdr = await getHeader();
    if (!hdr.jsonMetadataLength) {
      cachedMetadata = {};
      return cachedMetadata;
    }
    const res = await fetchRange(
      hdr.jsonMetadataOffset,
      hdr.jsonMetadataLength,
    );
    cachedMetadata = JSON.parse(new TextDecoder().decode(res.bytes));
    return cachedMetadata;
  };

  const getTile = async (z, x, y) => {
    const tileId = zxyToTileId(z, x, y);
    const hdr = await getHeader();
    let entries = await getRootDirectory();
    let depth = 0;
    while (depth < 4) {
      const entry = findPmtilesEntry(entries, tileId);
      if (!entry) return null;
      if (entry.runLength > 0) {
        const res = await fetchRange(
          hdr.tileDataOffset + entry.offset,
          entry.length,
        );
        let json = null;
        try {
          json = JSON.parse(new TextDecoder().decode(res.bytes));
        } catch {
          json = null;
        }
        return {
          z,
          x,
          y,
          tileId,
          httpStatus: res.status,
          contentRange: res.contentRange,
          bytes: res.bytes,
          json,
        };
      }
      // Follow leaf directory pointer (`runLength === 0`)
      const leafRes = await fetchRange(
        hdr.leafDirsOffset + entry.offset,
        entry.length,
      );
      entries = deserializePmtilesDirectory(leafRes.bytes);
      depth += 1;
    }
    return null;
  };

  return {
    url,
    getHeader,
    getRootDirectory,
    getMetadata,
    getTile,
    getRangeRequestLog: () => rangeRequests.slice(),
  };
}
