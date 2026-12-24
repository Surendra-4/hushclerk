import { describe, expect, it } from 'vitest';
import { sha1, sha256, sha384, sha512 } from '../src/sha';

/**
 * These hashes only run when an encrypted database is opened, and no committed fixture is
 * encrypted, so they are checked here against the platform's own.
 */
describe('the synchronous SHA functions', () => {
  const lengths = [0, 1, 55, 56, 63, 64, 65, 111, 112, 119, 120, 127, 128, 129, 1000, 70_000];

  it.each([
    ['SHA-1', sha1],
    ['SHA-256', sha256],
    ['SHA-384', sha384],
    ['SHA-512', sha512],
  ])('%s agrees with Web Crypto around every block boundary', async (name, hash) => {
    for (const length of lengths) {
      const data = Uint8Array.from({ length }, (_, index) => (index * 131 + length) & 0xff);
      const expected = new Uint8Array(await crypto.subtle.digest(name, data));
      expect(hash(data), `${length} bytes`).toEqual(expected);
    }
  });
});
