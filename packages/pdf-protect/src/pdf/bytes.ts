const HEX_DIGITS = new TextEncoder().encode('0123456789abcdef');

/** One character per byte, so that any byte sequence survives a round trip through a string. */
export function latin1(bytes: Uint8Array, start = 0, end = bytes.length): string {
  let text = '';
  for (let from = start; from < end; from += 8192) {
    text += String.fromCharCode(...bytes.subarray(from, Math.min(from + 8192, end)));
  }
  return text;
}

export function latin1Bytes(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes;
}

export function concat(...parts: Uint8Array[]): Uint8Array {
  const joined = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    joined.set(part, offset);
    offset += part.length;
  }
  return joined;
}

/** Index of the first occurrence of `pattern` in `bytes[from, to)`, or -1. */
export function indexOf(bytes: Uint8Array, pattern: Uint8Array, from: number, to = bytes.length): number {
  const first = pattern[0];
  const last = to - pattern.length;
  for (let i = bytes.indexOf(first, from); i !== -1 && i <= last; i = bytes.indexOf(first, i + 1)) {
    let matched = 1;
    while (matched < pattern.length && bytes[i + matched] === pattern[matched]) matched++;
    if (matched === pattern.length) return i;
  }
  return -1;
}

export function lastIndexOf(bytes: Uint8Array, pattern: Uint8Array): number {
  const first = pattern[0];
  for (let i = bytes.lastIndexOf(first); i !== -1; i = i === 0 ? -1 : bytes.lastIndexOf(first, i - 1)) {
    let matched = 1;
    while (matched < pattern.length && bytes[i + matched] === pattern[matched]) matched++;
    if (matched === pattern.length) return i;
  }
  return -1;
}

/** Accumulates output whose final size is not known in advance. */
export class ByteBuffer {
  private bytes = new Uint8Array(4096);
  length = 0;

  /** Makes room for `count` more bytes and returns the offset at which they start. */
  private grow(count: number): number {
    const start = this.length;
    if (start + count > this.bytes.length) {
      const larger = new Uint8Array(Math.max(this.bytes.length * 2, start + count));
      larger.set(this.bytes.subarray(0, start));
      this.bytes = larger;
    }
    this.length = start + count;
    return start;
  }

  /** Appends text whose characters are all below U+0100. */
  text(text: string): void {
    const start = this.grow(text.length);
    for (let i = 0; i < text.length; i++) this.bytes[start + i] = text.charCodeAt(i);
  }

  append(data: Uint8Array): void {
    // Not `this.bytes.set(data, this.grow(…))`: that would pick the array before growing replaces it.
    const start = this.grow(data.length);
    this.bytes.set(data, start);
  }

  hex(data: Uint8Array): void {
    let at = this.grow(data.length * 2);
    for (const byte of data) {
      this.bytes[at++] = HEX_DIGITS[byte >> 4];
      this.bytes[at++] = HEX_DIGITS[byte & 15];
    }
  }

  /** The bytes written so far, as a view that the next write may invalidate. */
  view(from = 0, to = this.length): Uint8Array {
    return this.bytes.subarray(from, to);
  }
}
