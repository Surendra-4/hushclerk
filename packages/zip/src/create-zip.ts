import type { CreateZip, ZipInput } from './api';
import { readBytes, sizeOf, unshared } from './bytes';
import { crc32 } from './crc32';
import { deflate, deflateBlob } from './deflate';
import { METHOD_DEFLATED, METHOD_STORED } from './format';
import { ArchiveBuilder, newHeader } from './writer';

/** A large Blob is checksummed in slices of this size, so its CRC costs this much memory however large it is. */
const CRC_CHUNK = 4 * 1024 * 1024;

/**
 * Inputs below this size are taken into memory, to be gathered into a few shared Blobs: a Blob
 * for each small entry would cost a browser far more than copying it. Above it, copying costs
 * more than a Blob does.
 */
const IN_MEMORY_BELOW = 1024 * 1024;

const NO_COMMENT = new Uint8Array(0);

interface Packed {
  /** What goes into the archive after the local header. */
  readonly data: Blob | Uint8Array;
  readonly method: number;
  /** CRC of the uncompressed data. */
  readonly crc32: number;
}

/** A large Blob is never held in memory: it is read once, in pieces, for its CRC or through the compressor. */
async function packLargeBlob(blob: Blob, compress: boolean): Promise<Packed> {
  let crc = 0;
  if (!compress) {
    for (let at = 0; at < blob.size; at += CRC_CHUNK) crc = crc32(await readBytes(blob, at, CRC_CHUNK), crc);
    return { data: blob, method: METHOD_STORED, crc32: crc };
  }
  const compressed = await deflateBlob(blob, (piece) => {
    crc = crc32(piece, crc);
  });
  return { data: compressed, method: METHOD_DEFLATED, crc32: crc };
}

/**
 * Takes the caller's bytes out of the caller's hands. The archive is assembled only at the end,
 * and by then a producer may have reused its buffer for a later entry.
 */
function snapshot(bytes: Uint8Array): Blob | Uint8Array {
  return bytes.length < IN_MEMORY_BELOW ? bytes.slice() : new Blob([unshared(bytes)]);
}

async function pack({ data, compress = false }: ZipInput): Promise<Packed> {
  if (data instanceof Blob && data.size >= IN_MEMORY_BELOW) return packLargeBlob(data, compress);
  const bytes = data instanceof Blob ? await readBytes(data, 0, data.size) : data;
  // Deflating nothing only adds bytes, and a directory entry must be empty.
  if (compress && bytes.length > 0) {
    return { data: await deflate(bytes), method: METHOD_DEFLATED, crc32: crc32(bytes) };
  }
  // Bytes just read from a Blob are nobody else's, so they need no copy.
  return { data: data instanceof Blob ? bytes : snapshot(bytes), method: METHOD_STORED, crc32: crc32(bytes) };
}

/**
 * Builds an archive from `inputs`, taken one at a time so a generator can produce them lazily.
 * Entries are stored unless `compress` is set. Large Blob inputs are checksummed in bounded memory
 * and become part of the result by reference. ZIP64 structures are written when sizes, offsets or
 * the entry count need them.
 */
export const createZip: CreateZip = async (inputs, options) => {
  const builder = new ArchiveBuilder();
  const started = new Date();
  let count = 0;
  for await (const input of inputs) {
    const packed = await pack(input);
    builder.add(
      newHeader({
        name: input.name,
        modified: input.modified ?? started,
        method: packed.method,
        crc32: packed.crc32,
        compressedSize: sizeOf(packed.data),
        size: sizeOf(input.data),
      }),
      packed.data,
    );
    count += 1;
    options?.onEntry?.(count);
  }
  return builder.finish(NO_COMMENT, 'application/zip');
};
