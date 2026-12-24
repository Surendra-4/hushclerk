import type { Bytes } from './crypto-helpers';

/**
 * Decodes every page after the first, in place, and reports the bytes done as it goes. Page 0 is
 * never encoded.
 */
export type PageDecoder = (bytes: Bytes, onProgress: (done: number) => void) => Promise<void>;

/** What makes one page's key differ from the next: the page number XORed into the file's encoding key. */
export function pageKey(encodingKey: Uint8Array, page: number): Bytes {
  const key = new Uint8Array(4);
  new DataView(key.buffer).setUint32(0, page, true);
  for (let at = 0; at < 4; at++) key[at] ^= encodingKey[at];
  return key;
}
