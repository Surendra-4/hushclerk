import { sizeOf, u16, u32 } from './bytes';
import { crc32 } from './crc32';
import { deflate } from './deflate';
import type { Directory, Member } from './directory';
import { SMALL_ENTRY, type EntryReader } from './extract';
import {
  CENTRAL_SIZE,
  FLAG_DATA_DESCRIPTOR,
  FLAG_UTF8,
  METHOD_DEFLATED,
  METHOD_STORED,
} from './format';
import { locateData } from './local-header';
import { ArchiveBuilder, newHeader, type EntryHeader } from './writer';
import { ZipError } from './zip-error';

const NO_DATA = new Uint8Array(0);

/** An entry's header as the central directory has it, ready to be written again. */
function storedHeader(directory: Uint8Array, { entry, record }: Member): EntryHeader {
  const nameStart = record + CENTRAL_SIZE;
  const nameEnd = nameStart + u16(directory, record + 28);
  const commentStart = nameEnd + u16(directory, record + 30);
  return {
    name: directory.subarray(nameStart, nameEnd),
    flags: u16(directory, record + 8),
    method: entry.method,
    dosTime: u16(directory, record + 12),
    dosDate: u16(directory, record + 14),
    crc32: entry.crc32,
    compressedSize: entry.compressedSize,
    size: entry.size,
    versionMadeBy: u16(directory, record + 4),
    versionNeeded: u16(directory, record + 6),
    internalAttributes: u16(directory, record + 36),
    externalAttributes: u32(directory, record + 38),
    comment: directory.subarray(commentStart, commentStart + u16(directory, record + 32)),
  };
}

/**
 * Builds a new archive from `source` with entries replaced (bytes), removed (null) or added (names
 * the archive does not have). The result has the same `type` as the source Blob.
 *
 * An untouched entry is carried over as stored, never inflated or recompressed, behind a fresh
 * local header. The fresh header carries the sizes and CRC from the central directory, has no
 * data-descriptor flag and no extra field beyond ZIP64: that is the plain form Office expects of
 * a package, whatever tool wrote the source.
 *
 * How the stored bytes get there depends on their size. A slice of the source is a Blob of its
 * own, which costs a browser a round trip to make and one more part to walk whenever the result
 * is read, so an archive of hundreds of small entries carried as slices is slow to build and
 * slower to read back. Entries of at most SMALL_ENTRY bytes are therefore copied, through the
 * reader's windows, into the few shared buffers of the result. Larger ones are slices.
 *
 * A replaced entry keeps its place in the archive, along with its name bytes, timestamp, comment
 * and attributes. It is deflated when the original was deflated and stored when the original was
 * stored. Added entries follow all the others, in the order `changes` lists them, dated now and
 * deflated unless empty. Arrays in `changes` must not be modified until the returned promise settles.
 */
export async function rewrite(
  source: Blob,
  directory: Directory,
  reader: EntryReader,
  changes: ReadonlyMap<string, Uint8Array | null>,
): Promise<Blob> {
  const kept = directory.members.filter(({ entry }) => !changes.has(entry.name));
  // An encrypted entry depends on its original flags and extra fields (the password check byte, the
  // AES parameters), which a fresh header does not keep.
  const locked = kept.find(({ entry }) => entry.encrypted);
  if (locked !== undefined) {
    throw new ZipError('encrypted', `${locked.entry.name} is encrypted and cannot be carried into a new archive`);
  }
  const sliced = kept.filter(({ entry }) => entry.compressedSize > SMALL_ENTRY);
  const starts = await locateData(source, sliced);
  const dataStart = new Map(sliced.map((member, index) => [member, starts[index]]));

  const builder = new ArchiveBuilder();
  const present = new Set<string>();
  for (const member of directory.members) {
    const { entry } = member;
    const header = storedHeader(directory.bytes, member);
    if (!changes.has(entry.name)) {
      const carried = { ...header, flags: header.flags & ~FLAG_DATA_DESCRIPTOR };
      const start = dataStart.get(member);
      if (start !== undefined) {
        const end = start + entry.compressedSize;
        if (end > source.size) throw new ZipError('truncated', `The archive ends inside ${entry.name}`);
        builder.add(carried, source.slice(start, end));
      } else {
        builder.add(carried, entry.compressedSize > 0 ? await reader.stored(member) : NO_DATA);
      }
      continue;
    }
    present.add(entry.name);
    const bytes = changes.get(entry.name);
    if (!bytes) continue;
    const deflated = entry.method !== METHOD_STORED;
    const data = deflated ? await deflate(bytes) : bytes;
    builder.add(
      {
        ...header,
        flags: header.flags & FLAG_UTF8,
        method: deflated ? METHOD_DEFLATED : METHOD_STORED,
        versionNeeded: 20,
        crc32: crc32(bytes),
        compressedSize: sizeOf(data),
        size: bytes.length,
      },
      data,
    );
  }

  const now = new Date();
  for (const [name, bytes] of changes) {
    if (!bytes || present.has(name)) continue;
    // Deflating nothing only adds bytes, and a directory entry must be empty.
    const deflated = bytes.length > 0;
    const data = deflated ? await deflate(bytes) : bytes;
    builder.add(
      newHeader({
        name,
        modified: now,
        method: deflated ? METHOD_DEFLATED : METHOD_STORED,
        crc32: crc32(bytes),
        compressedSize: sizeOf(data),
        size: bytes.length,
      }),
      data,
    );
  }
  return builder.finish(directory.comment, source.type);
}
