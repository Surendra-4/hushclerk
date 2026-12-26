import { describe, expect, it } from 'vitest';
import { lowest, pages } from '../lighthouse/budgets.ts';
import { measured, median, shortfalls, table } from '../src/lighthouse.ts';
import type { Measured } from '../src/lighthouse.ts';

const run = (performance: number, bytes = 100_000): Measured => ({
  scores: { performance, accessibility: 100, 'best-practices': 100, seo: 100 },
  bytes,
  largestPaint: 900,
});
const [home] = pages;

describe('the budgets of the live site', () => {
  it('are held against the scores, the weight and the largest paint of a report', () => {
    const report = {
      categories: { performance: { score: 0.88 }, accessibility: { score: 1 }, 'best-practices': { score: 1 }, seo: { score: null } },
      audits: { 'total-byte-weight': { numericValue: 116_022 }, 'largest-contentful-paint': { numericValue: 904.35 } },
    };
    expect(measured(report)).toEqual({
      scores: { performance: 88, accessibility: 100, 'best-practices': 100, seo: 0 },
      bytes: 116_022,
      largestPaint: 904,
    });
  });

  it('pass a page that meets them and name each one that it does not', () => {
    expect(shortfalls(home, run(lowest.performance, home.bytes), lowest)).toEqual([]);
    expect(shortfalls(home, run(lowest.performance - 1, home.bytes + 1), lowest)).toEqual([
      `/ scores ${lowest.performance - 1} for performance, and ${lowest.performance} is the least it should`,
      `/ weighs ${home.bytes + 1} bytes, and ${home.bytes} is the most it should`,
    ]);
  });

  it('fail a page whose weight is not known', () => {
    expect(shortfalls(home, run(100, Number.NaN), lowest)).toHaveLength(1);
  });

  it('go by the middle run of three, so that one slow run does not fail a page', () => {
    expect(median([run(60), run(99), run(98)])).toEqual(run(98));
  });

  it('are shown in a table with a line for each page', () => {
    expect(table([{ ...home, found: run(98) }]).split('\n').at(-1)).toBe('| / | 98 | 100 | 100 | 100 | 100000 (135000) | 900 ms |');
  });
});
