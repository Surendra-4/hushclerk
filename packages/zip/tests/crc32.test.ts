import { describe, expect, it } from 'vitest';
import { crc32 } from '../src/index';
import { noise, utf8 } from './support';

/** The textbook bit-at-a-time CRC-32, to check the table-driven one against. */
function bitwiseCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return ~crc >>> 0;
}

describe('crc32', () => {
  it('matches the published check values', () => {
    expect(crc32(utf8('123456789'))).toBe(0xcbf43926);
    expect(crc32(utf8('The quick brown fox jumps over the lazy dog'))).toBe(0x414fa339);
    expect(crc32(new Uint8Array(0))).toBe(0);
  });

  it('agrees with a bit-by-bit implementation at every length around the eight-byte step', () => {
    const bytes = noise(70, 42);
    for (let length = 0; length <= bytes.length; length++) {
      expect(crc32(bytes.subarray(0, length))).toBe(bitwiseCrc32(bytes.subarray(0, length)));
    }
  });

  it('continues from a seed, wherever the data is split', () => {
    const bytes = noise(1000, 7);
    const whole = crc32(bytes);
    for (const split of [0, 1, 7, 8, 9, 500, 999, 1000]) {
      expect(crc32(bytes.subarray(split), crc32(bytes.subarray(0, split)))).toBe(whole);
    }
  });

  it('reads a view at its own offset, not from the start of its buffer', () => {
    const bytes = noise(64, 3);
    expect(crc32(new Uint8Array(bytes.buffer, 13, 40))).toBe(bitwiseCrc32(bytes.slice(13, 53)));
  });
});
