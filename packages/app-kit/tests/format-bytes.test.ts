import { describe, expect, it } from 'vitest';
import { formatBytes } from '../src/index';

describe('formatBytes', () => {
  it.each([
    [0, '0 B'],
    [1, '1 B'],
    [1023, '1023 B'],
    [1024, '1 KB'],
    [1536, '1.5 KB'],
    [10 * 1024, '10 KB'],
    [102_349, '100 KB'],
    [1_048_570, '1 MB'],
    [13_212_058, '12.6 MB'],
    [340 * 1024 ** 2, '340 MB'],
    [1.5 * 1024 ** 3, '1.5 GB'],
    [5 * 1024 ** 4, '5 TB'],
    [3000 * 1024 ** 4, '3000 TB'],
  ])('writes %d bytes as "%s"', (bytes, text) => {
    expect(formatBytes(bytes)).toBe(text);
  });
});
