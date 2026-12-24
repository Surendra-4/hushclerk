import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PdfProtectError, protectPdf } from '../src/index';

const FIXTURES = join(import.meta.dirname, 'fixtures');
const KEYWORDS = ['endobj', 'stream', 'endstream', '<<', '>>', '(', '<', ' R ', '/Length', '/Type /XRef', 'trailer', 'startxref', '%'];

/** A seeded generator (mulberry32) of integers below `limit`, so that a failure can be repeated. */
function seededRandom(seed: number): (limit: number) => number {
  let state = seed;
  return (limit) => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return Math.floor((((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296) * limit);
  };
}

function damage(input: Uint8Array, below: (limit: number) => number): Uint8Array {
  const damaged = input.slice();
  switch (below(4)) {
    case 0:
      for (let count = below(8) + 1; count > 0; count--) damaged[below(damaged.length)] = below(256);
      return damaged;
    case 1:
      return damaged.subarray(0, below(damaged.length));
    case 2:
      return damaged.fill(below(256), below(damaged.length), below(damaged.length));
    default: {
      const keyword = Buffer.from(KEYWORDS[below(KEYWORDS.length)], 'latin1');
      damaged.set(keyword, below(damaged.length - keyword.length));
      return damaged;
    }
  }
}

describe('damaged files', () => {
  const names = readdirSync(FIXTURES).filter((name) => name.endsWith('.pdf'));

  it.each(names)('%s, damaged at random, is protected or refused, and never fails any other way', async (name) => {
    const input = new Uint8Array(readFileSync(join(FIXTURES, name)));
    const below = seededRandom(name.length * 7919 + input.length);
    for (let round = 0; round < 40; round++) {
      const outcome: unknown = await protectPdf(damage(input, below), { userPassword: 'ABCDE1234F', encryption: 'aes-128' }).then(
        () => 'protected',
        (error: unknown) => error,
      );
      if (outcome !== 'protected') expect(outcome).toBeInstanceOf(PdfProtectError);
    }
  });
});
