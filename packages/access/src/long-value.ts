import { damaged } from './access-error';
import type { DatabaseFile } from './database-file';

/**
 * A memo or OLE field is a 12-byte descriptor: a length whose top two bits say where the bytes
 * are (after the descriptor, in one row of another page, or chained through rows of several
 * pages), then the pointer to that row.
 */
const DESCRIPTOR_SIZE = 12;
const LENGTH_MASK = 0x3fff_ffff;
const STORED_INLINE = 0x80;
const STORED_IN_ONE_ROW = 0x40;
const LOCATION_BITS = STORED_INLINE | STORED_IN_ONE_ROW;
/** Each row of a chain starts with the pointer to the next one. */
const CHAIN_POINTER_SIZE = 4;

/** Bytes `bytes[start, end)`: a stretch of the file, or a copy when the value was stored in pieces. */
export interface ByteSpan {
  bytes: Uint8Array;
  start: number;
  end: number;
}

/** Length in bytes that a long value's descriptor declares, without reading the value. */
export function longValueLength(file: DatabaseFile, at: number, fieldLength: number): number {
  return fieldLength < DESCRIPTOR_SIZE ? 0 : file.view.getUint32(at, true) & LENGTH_MASK;
}

/**
 * Finds the bytes of the long value whose descriptor is the field at `at`, and sets `span` to
 * them, or to their first `limit` bytes. A value shorter than declared, as a file cut short
 * leaves it, comes back as it is.
 */
export function readLongValue(file: DatabaseFile, at: number, fieldLength: number, span: ByteSpan, limit = Infinity): void {
  const length = Math.min(longValueLength(file, at, fieldLength), limit);
  span.bytes = file.bytes;
  if (fieldLength < DESCRIPTOR_SIZE) {
    span.start = span.end = at;
    return;
  }
  const location = file.bytes[at + 3] & LOCATION_BITS;
  if (location === STORED_INLINE) {
    span.start = at + DESCRIPTOR_SIZE;
    span.end = Math.min(span.start + length, at + fieldLength);
    return;
  }
  let pointer = file.view.getUint32(at + 4, true);
  if (location === STORED_IN_ONE_ROW) {
    const row = file.pointedRow(pointer);
    span.start = row.start;
    span.end = Math.min(row.start + length, row.end);
    return;
  }
  if (location !== 0) throw damaged('a long text or object field is stored in an unknown way');
  if (length > file.bytes.length) throw damaged('a long text or object field claims to be larger than the file');

  // The pieces are gathered before any copy is made, so a damaged length cannot ask for memory the value does not fill.
  const pieces: Uint8Array[] = [];
  let gathered = 0;
  const visited = new Set<number>();
  while (gathered < length && pointer !== 0) {
    if (visited.has(pointer)) throw damaged('a long text or object field loops back on itself');
    visited.add(pointer);
    const row = file.pointedRow(pointer);
    if (row.end - row.start < CHAIN_POINTER_SIZE) throw damaged('a long text or object field has an empty piece');
    pointer = file.view.getUint32(row.start, true);
    const size = Math.min(row.end - row.start - CHAIN_POINTER_SIZE, length - gathered);
    pieces.push(file.bytes.subarray(row.start + CHAIN_POINTER_SIZE, row.start + CHAIN_POINTER_SIZE + size));
    gathered += size;
  }
  const whole = new Uint8Array(gathered);
  let filled = 0;
  for (const piece of pieces) {
    whole.set(piece, filled);
    filled += piece.length;
  }
  span.bytes = whole;
  span.start = 0;
  span.end = gathered;
}
