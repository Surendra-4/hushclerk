import { BlobAssembler } from './blob-parts';
import { put16, put32, put64 } from './bytes';
import { toDos } from './dos-time';
import {
  CENTRAL_SIGNATURE,
  CENTRAL_SIZE,
  END64_SIGNATURE,
  END64_SIZE,
  END_SIGNATURE,
  END_SIZE,
  FLAG_UTF8,
  LOCAL_SIGNATURE,
  LOCAL_SIZE,
  LOCATOR64_SIGNATURE,
  LOCATOR64_SIZE,
  MAX16,
  MAX32,
  ZIP64_EXTRA,
} from './format';
import { encodeName } from './names';

/** Everything an entry's local header and central directory record are written from. */
export interface EntryHeader {
  /** The name as it goes into the archive, already encoded. */
  readonly name: Uint8Array;
  readonly flags: number;
  readonly method: number;
  readonly dosTime: number;
  readonly dosDate: number;
  readonly crc32: number;
  readonly compressedSize: number;
  readonly size: number;
  /** High byte: the system whose conventions `externalAttributes` follows. Low byte: specification version. */
  readonly versionMadeBy: number;
  /** Raised to 4.5 by the builder when the entry needs ZIP64 fields. */
  readonly versionNeeded: number;
  readonly internalAttributes: number;
  readonly externalAttributes: number;
  readonly comment: Uint8Array;
}

/** Specification version 4.5, the first with ZIP64. */
const ZIP64_VERSION = 45;

/** MS-DOS directory attribute, which extractors honour alongside the trailing slash. */
const DOS_DIRECTORY = 0x10;

const NO_COMMENT = new Uint8Array(0);

/**
 * Header of an entry written from scratch. The name is UTF-8 with flag bit 11 set. The host system
 * is MS-DOS with no attributes, as in files Office writes, so extractors apply their own default
 * permissions.
 */
export function newHeader(fields: {
  name: string;
  modified: Date;
  method: number;
  crc32: number;
  compressedSize: number;
  size: number;
}): EntryHeader {
  const { date, time } = toDos(fields.modified);
  return {
    name: encodeName(fields.name),
    flags: FLAG_UTF8,
    method: fields.method,
    dosTime: time,
    dosDate: date,
    crc32: fields.crc32,
    compressedSize: fields.compressedSize,
    size: fields.size,
    versionMadeBy: ZIP64_VERSION,
    versionNeeded: 20,
    internalAttributes: 0,
    externalAttributes: fields.name.endsWith('/') ? DOS_DIRECTORY : 0,
    comment: NO_COMMENT,
  };
}

function localHeader(header: EntryHeader, version: number, large: boolean): Uint8Array {
  const nameEnd = LOCAL_SIZE + header.name.length;
  const bytes = new Uint8Array(nameEnd + (large ? 20 : 0));
  put32(bytes, 0, LOCAL_SIGNATURE);
  put16(bytes, 4, version);
  put16(bytes, 6, header.flags);
  put16(bytes, 8, header.method);
  put16(bytes, 10, header.dosTime);
  put16(bytes, 12, header.dosDate);
  put32(bytes, 14, header.crc32);
  put32(bytes, 18, large ? MAX32 : header.compressedSize);
  put32(bytes, 22, large ? MAX32 : header.size);
  put16(bytes, 26, header.name.length);
  put16(bytes, 28, bytes.length - nameEnd);
  bytes.set(header.name, LOCAL_SIZE);
  if (large) {
    // In a local header the ZIP64 field must carry both sizes, even when only one overflows (APPNOTE 4.5.3).
    put16(bytes, nameEnd, ZIP64_EXTRA);
    put16(bytes, nameEnd + 2, 16);
    put64(bytes, nameEnd + 4, header.size);
    put64(bytes, nameEnd + 12, header.compressedSize);
  }
  return bytes;
}

function centralRecord(header: EntryHeader, version: number, large: boolean, offset: number): Uint8Array {
  const far = offset >= MAX32;
  const nameEnd = CENTRAL_SIZE + header.name.length;
  const extraLength = large || far ? 4 + (large ? 16 : 0) + (far ? 8 : 0) : 0;
  const bytes = new Uint8Array(nameEnd + extraLength + header.comment.length);
  put32(bytes, 0, CENTRAL_SIGNATURE);
  put16(bytes, 4, header.versionMadeBy);
  put16(bytes, 6, version);
  put16(bytes, 8, header.flags);
  put16(bytes, 10, header.method);
  put16(bytes, 12, header.dosTime);
  put16(bytes, 14, header.dosDate);
  put32(bytes, 16, header.crc32);
  put32(bytes, 20, large ? MAX32 : header.compressedSize);
  put32(bytes, 24, large ? MAX32 : header.size);
  put16(bytes, 28, header.name.length);
  put16(bytes, 30, extraLength);
  put16(bytes, 32, header.comment.length);
  put16(bytes, 36, header.internalAttributes);
  put32(bytes, 38, header.externalAttributes);
  put32(bytes, 42, far ? MAX32 : offset);
  bytes.set(header.name, CENTRAL_SIZE);
  if (extraLength > 0) {
    put16(bytes, nameEnd, ZIP64_EXTRA);
    put16(bytes, nameEnd + 2, extraLength - 4);
    let at = nameEnd + 4;
    if (large) {
      put64(bytes, at, header.size);
      put64(bytes, at + 8, header.compressedSize);
      at += 16;
    }
    if (far) put64(bytes, at, offset);
  }
  bytes.set(header.comment, nameEnd + extraLength);
  return bytes;
}

/**
 * Writes an archive: for each entry a local header and its data, then the central directory.
 * Data given as a Blob is referenced, never read.
 */
export class ArchiveBuilder {
  private readonly output = new BlobAssembler();
  private readonly records: Uint8Array[] = [];
  private offset = 0;

  /**
   * Appends an entry. `data` must be exactly `header.compressedSize` bytes, and bytes must stay
   * unchanged until `finish`.
   */
  add(header: EntryHeader, data: Blob | Uint8Array): void {
    if (header.name.length > MAX16) throw new RangeError('A ZIP entry name cannot be longer than 65535 bytes');
    const large = header.size >= MAX32 || header.compressedSize >= MAX32;
    const zip64 = large || this.offset >= MAX32;
    const version = zip64 ? Math.max(ZIP64_VERSION, header.versionNeeded) : header.versionNeeded;
    const local = localHeader(header, version, large);
    this.records.push(centralRecord(header, version, large, this.offset));
    this.output.addBytes(local);
    if (data instanceof Blob) {
      if (data.size > 0) this.output.addBlob(data);
    } else {
      this.output.addBytes(data);
    }
    this.offset += local.length + header.compressedSize;
  }

  /** Appends the central directory and end records, and returns the finished archive. */
  finish(comment: Uint8Array, type: string): Blob {
    const count = this.records.length;
    const directoryOffset = this.offset;
    const directorySize = this.records.reduce((sum, record) => sum + record.length, 0);
    const zip64 = count >= MAX16 || directorySize >= MAX32 || directoryOffset >= MAX32;
    const tail = new Uint8Array(
      directorySize + (zip64 ? END64_SIZE + LOCATOR64_SIZE : 0) + END_SIZE + comment.length,
    );
    let at = 0;
    for (const record of this.records) {
      tail.set(record, at);
      at += record.length;
    }
    if (zip64) {
      put32(tail, at, END64_SIGNATURE);
      // The size field counts the record without its first twelve bytes (APPNOTE 4.3.14.1).
      put64(tail, at + 4, END64_SIZE - 12);
      put16(tail, at + 12, ZIP64_VERSION);
      put16(tail, at + 14, ZIP64_VERSION);
      put64(tail, at + 24, count);
      put64(tail, at + 32, count);
      put64(tail, at + 40, directorySize);
      put64(tail, at + 48, directoryOffset);
      at += END64_SIZE;
      put32(tail, at, LOCATOR64_SIGNATURE);
      put64(tail, at + 8, directoryOffset + directorySize);
      put32(tail, at + 16, 1);
      at += LOCATOR64_SIZE;
    }
    put32(tail, at, END_SIGNATURE);
    put16(tail, at + 8, Math.min(count, MAX16));
    put16(tail, at + 10, Math.min(count, MAX16));
    put32(tail, at + 12, Math.min(directorySize, MAX32));
    put32(tail, at + 16, Math.min(directoryOffset, MAX32));
    put16(tail, at + 20, comment.length);
    tail.set(comment, at + END_SIZE);
    this.output.addBytes(tail);
    return this.output.toBlob(type);
  }
}
