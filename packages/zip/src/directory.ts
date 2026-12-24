import type { ZipEntry } from './api';
import { readBytes, u16, u32, u64, type Stretch } from './bytes';
import { fromDos } from './dos-time';
import {
  CENTRAL_SIGNATURE,
  CENTRAL_SIZE,
  END64_SIGNATURE,
  END64_SIZE,
  END_SIGNATURE,
  END_SIZE,
  FLAG_ENCRYPTED,
  FLAG_UTF8,
  LOCAL_SIGNATURE,
  LOCATOR64_SIGNATURE,
  LOCATOR64_SIZE,
  MAX32,
  ZIP64_EXTRA,
} from './format';
import { decodeName } from './names';
import { ZipError } from './zip-error';

/** An entry, with where the archive keeps the rest of what it says about it. */
export interface Member {
  readonly entry: ZipEntry;
  /** Position of the entry's record within the central directory bytes. */
  readonly record: number;
  /** Position of the entry's local header within the archive. */
  readonly offset: number;
}

export interface Directory {
  /** The central directory exactly as stored. Names, flags and attributes are read from it on demand. */
  readonly bytes: Uint8Array;
  readonly members: readonly Member[];
  /** The archive comment. */
  readonly comment: Uint8Array;
  /** Where the central directory begins. The entries lie before it. */
  readonly offset: number;
  /** The end of the archive, which finding the directory had to read. A small archive lies in it whole. */
  readonly tail: Stretch;
}

const MAX_COMMENT = 0xffff;

/**
 * Finds and parses the central directory, reading only the tail of the archive and, where the
 * tail does not already hold it, the directory itself.
 */
export async function readDirectory(source: Blob): Promise<Directory> {
  const tailStart = Math.max(0, source.size - (LOCATOR64_SIZE + END_SIZE + MAX_COMMENT));
  const tail = await readBytes(source, tailStart, source.size - tailStart);
  const read = async (offset: number, length: number): Promise<Uint8Array> =>
    offset >= tailStart
      ? tail.subarray(offset - tailStart, offset - tailStart + length)
      : readBytes(source, offset, length);
  const end = findEnd(tail);
  if (end < 0) {
    // A file that begins like an archive but has no end record was cut short, usually by an interrupted download.
    const head = await readBytes(source, 0, 4);
    throw head.length === 4 && u32(head, 0) === LOCAL_SIGNATURE
      ? new ZipError('truncated', 'The archive is incomplete: its end is missing')
      : new ZipError('not-zip', 'Not a ZIP archive');
  }

  let count = u16(tail, end + 10);
  let size = u32(tail, end + 12);
  let offset = u32(tail, end + 16);
  let limit = tailStart + end;
  const locator = end - LOCATOR64_SIZE;
  const zip64 = locator >= 0 && u32(tail, locator) === LOCATOR64_SIGNATURE;
  if (zip64) {
    limit = u64(tail, locator + 8);
    const end64 = await read(limit, END64_SIZE);
    if (end64.length < END64_SIZE || u32(end64, 0) !== END64_SIGNATURE) {
      throw new ZipError('truncated', 'The archive is incomplete: its ZIP64 end record is missing');
    }
    count = u64(end64, 32);
    size = u64(end64, 40);
    offset = u64(end64, 48);
  }
  if (offset + size > limit) {
    throw new ZipError('truncated', 'The archive is incomplete: its directory lies past the end');
  }
  if (!zip64 && offset + size < limit) {
    // Bytes that are not the archive's own lie ahead of it or inside it: a second archive joined
    // on, a self-extractor. Some readers then take the offsets as written and others shift them,
    // and the two can find different files in the same archive, so it is not read at all. With
    // ZIP64 the comparison would show nothing: every position comes from records that are off by
    // the same amount.
    throw new ZipError('bad-crc', 'The archive is damaged: its directory does not end where its end record begins');
  }

  const bytes = await read(offset, size);
  const members = parseRecords(bytes);
  // More records than promised is accepted: writers without ZIP64 let the 16-bit count wrap.
  if (members.length < count) {
    throw new ZipError('truncated', `The archive directory lists ${count} entries but holds ${members.length}`);
  }
  const comment = tail.subarray(end + END_SIZE, end + END_SIZE + u16(tail, end + 20));
  return { bytes, members, comment, offset, tail: { start: tailStart, bytes: tail } };
}

/** Position of the end-of-central-directory record, or -1. The last candidate whose comment fits wins. */
function findEnd(tail: Uint8Array): number {
  for (let at = tail.length - END_SIZE; at >= 0; at--) {
    if (u32(tail, at) === END_SIGNATURE && at + END_SIZE + u16(tail, at + 20) <= tail.length) return at;
  }
  return -1;
}

function parseRecords(bytes: Uint8Array): Member[] {
  const members: Member[] = [];
  let at = 0;
  while (at + CENTRAL_SIZE <= bytes.length && u32(bytes, at) === CENTRAL_SIGNATURE) {
    const nameStart = at + CENTRAL_SIZE;
    const nameEnd = nameStart + u16(bytes, at + 28);
    const extraEnd = nameEnd + u16(bytes, at + 30);
    const next = extraEnd + u16(bytes, at + 32);
    if (next > bytes.length) break;

    const flags = u16(bytes, at + 8);
    let compressedSize = u32(bytes, at + 20);
    let size = u32(bytes, at + 24);
    let offset = u32(bytes, at + 42);
    if (size === MAX32 || compressedSize === MAX32 || offset === MAX32) {
      for (let field = nameEnd; field + 4 <= extraEnd; field += 4 + u16(bytes, field + 2)) {
        if (u16(bytes, field) !== ZIP64_EXTRA) continue;
        // The 64-bit values appear only for the fields saturated above, always in this order (APPNOTE 4.5.3).
        let value = field + 4;
        const fieldEnd = Math.min(extraEnd, value + u16(bytes, field + 2));
        if (size === MAX32 && value + 8 <= fieldEnd) {
          size = u64(bytes, value);
          value += 8;
        }
        if (compressedSize === MAX32 && value + 8 <= fieldEnd) {
          compressedSize = u64(bytes, value);
          value += 8;
        }
        if (offset === MAX32 && value + 8 <= fieldEnd) offset = u64(bytes, value);
        break;
      }
    }

    const name = decodeName(bytes.subarray(nameStart, nameEnd), (flags & FLAG_UTF8) !== 0);
    members.push({
      entry: {
        name,
        isDirectory: name.endsWith('/'),
        size,
        compressedSize,
        crc32: u32(bytes, at + 16),
        method: u16(bytes, at + 10),
        modified: fromDos(u16(bytes, at + 14), u16(bytes, at + 12)),
        encrypted: (flags & FLAG_ENCRYPTED) !== 0,
      },
      record: at,
      offset,
    });
    at = next;
  }
  return members;
}
