/** Little-endian field access: ZIP stores every number least significant byte first. */

export function u16(bytes: Uint8Array, at: number): number {
  return bytes[at] | (bytes[at + 1] << 8);
}

export function u32(bytes: Uint8Array, at: number): number {
  return (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24)) >>> 0;
}

/** Exact up to 2^53, far beyond any real archive, so sizes and offsets stay plain numbers. */
export function u64(bytes: Uint8Array, at: number): number {
  return u32(bytes, at) + u32(bytes, at + 4) * 0x1_0000_0000;
}

export function put16(bytes: Uint8Array, at: number, value: number): void {
  bytes[at] = value;
  bytes[at + 1] = value >>> 8;
}

export function put32(bytes: Uint8Array, at: number, value: number): void {
  bytes[at] = value;
  bytes[at + 1] = value >>> 8;
  bytes[at + 2] = value >>> 16;
  bytes[at + 3] = value >>> 24;
}

export function put64(bytes: Uint8Array, at: number, value: number): void {
  put32(bytes, at, value % 0x1_0000_0000);
  put32(bytes, at + 4, Math.floor(value / 0x1_0000_0000));
}

function isUnshared(bytes: Uint8Array): bytes is Uint8Array<ArrayBuffer> {
  return bytes.buffer instanceof ArrayBuffer;
}

/** Bytes fit for a Blob part or a stream chunk, neither of which may be a view of shared memory: such a view is copied. */
export function unshared(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  return isUnshared(bytes) ? bytes : bytes.slice();
}

/** Length in bytes of data that is either a Blob or an array. */
export function sizeOf(data: Blob | Uint8Array): number {
  return data instanceof Blob ? data.size : data.length;
}

/** A run of a Blob's bytes held in memory: `bytes` begins at offset `start` of the Blob. */
export interface Stretch {
  readonly start: number;
  readonly bytes: Uint8Array<ArrayBuffer>;
}

/** Reads `length` bytes at `offset`. The result is shorter when the Blob ends first. */
export async function readBytes(source: Blob, offset: number, length: number): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await source.slice(offset, offset + length).arrayBuffer());
}
