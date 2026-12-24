import { createHash } from 'node:crypto';
import { openAsBlob, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

/** The mail package's folder. */
export const packageRoot = join(here, '..', '..', '..');

/** A fixture as a file-backed Blob, like a File in a browser: nothing is in memory until it is read. */
export function fixture(path: string): Promise<Blob> {
  return openAsBlob(join(packageRoot, 'tests', 'fixtures', path));
}

export function fixtureBytes(path: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(readFileSync(join(packageRoot, 'tests', 'fixtures', path)));
}

export function fixtureJson<T>(path: string): T {
  return JSON.parse(readFileSync(join(packageRoot, 'tests', 'fixtures', path), 'utf8')) as T;
}

export async function bytesOf(blob: Blob): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await blob.arrayBuffer());
}

export function sha256(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

/** Bytes of text that is written here with LF and travels with CRLF, as mail does. */
export function wire(text: string): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(text.replace(/\r?\n/g, '\r\n'));
}

/**
 * Makes `blob`, and every slice cut from it, add the size of each read to `reads`. Cutting a slice
 * reads nothing, so handing one on unread records nothing.
 */
export function tracked(blob: Blob, reads: number[]): Blob {
  const { slice, arrayBuffer } = Blob.prototype;
  return Object.assign(blob, {
    slice: (...range: Parameters<Blob['slice']>) => tracked(slice.apply(blob, range), reads),
    arrayBuffer: () => {
      reads.push(blob.size);
      return arrayBuffer.call(blob);
    },
  });
}

/** Position of `needle` in `haystack`, or -1. */
export function indexOfBytes(haystack: Uint8Array, needle: Uint8Array): number {
  outer: for (let at = haystack.indexOf(needle[0]); at >= 0; at = haystack.indexOf(needle[0], at + 1)) {
    for (let index = 1; index < needle.length; index++) {
      if (haystack[at + index] !== needle[index]) continue outer;
    }
    return at;
  }
  return -1;
}
