import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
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

/**
 * Stands in for Lighthouse: it writes down what it was asked, and a report that meets every budget. run.ts
 * finds Lighthouse beside itself, so the script is run from a copy of ops/ that has this one there.
 */
const STAND_IN = `
import { appendFileSync, writeFileSync } from 'node:fs';
appendFileSync(process.env.ASKED, process.argv.slice(2).join('\\n') + '\\n');
const output = process.argv.find((word) => word.startsWith('--output-path=')).slice('--output-path='.length);
const scores = Object.fromEntries(['performance', 'accessibility', 'best-practices', 'seo'].map((name) => [name, { score: 1 }]));
const audits = { 'total-byte-weight': { numericValue: 1000 }, 'largest-contentful-paint': { numericValue: 100 } };
writeFileSync(output + '.report.json', JSON.stringify({ categories: scores, audits }));
`;

/** The flags for Chrome that one run of ops/lighthouse/run.ts passes to Lighthouse, for each page. */
function chromeFlags(extra: string | undefined): string[] {
  const folder = mkdtempSync(join(tmpdir(), 'lighthouse-'));
  try {
    const ops = fileURLToPath(new URL('..', import.meta.url));
    cpSync(join(ops, 'src'), join(folder, 'ops/src'), { recursive: true });
    mkdirSync(join(folder, 'ops/lighthouse/node_modules/lighthouse/cli'), { recursive: true });
    for (const file of ['run.ts', 'budgets.ts']) cpSync(join(ops, 'lighthouse', file), join(folder, 'ops/lighthouse', file));
    writeFileSync(join(folder, 'package.json'), '{ "type": "module" }');
    writeFileSync(join(folder, 'ops/lighthouse/node_modules/lighthouse/cli/index.js'), STAND_IN);
    const asked = join(folder, 'asked');
    // What GitHub sets is left out, so that a run of this test writes nothing on the page of a run of its own.
    const { LIGHTHOUSE_CHROME_FLAGS: _flags, GITHUB_ACTIONS: _actions, GITHUB_STEP_SUMMARY: _summary, ...env } = process.env;
    const { status, stderr } = spawnSync(process.execPath, [join(folder, 'ops/lighthouse/run.ts')], {
      encoding: 'utf8',
      env: { ...env, ASKED: asked, ...(extra === undefined ? {} : { LIGHTHOUSE_CHROME_FLAGS: extra }) },
    });
    expect(stderr, 'what the script complained of').toBe('');
    expect(status).toBe(0);
    return readFileSync(asked, 'utf8').split('\n').filter((word) => word.startsWith('--chrome-flags='));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

describe('the flags Chrome is started with', () => {
  it('are headless alone, unless more are named', () => {
    expect(chromeFlags(undefined)).toEqual(pages.map(() => '--chrome-flags=--headless=new'));
    expect(chromeFlags('')).toEqual(pages.map(() => '--chrome-flags=--headless=new'));
  });

  it('take those of LIGHTHOUSE_CHROME_FLAGS as well, as a server without a sandbox needs', () => {
    expect(chromeFlags('--no-sandbox')).toEqual(pages.map(() => '--chrome-flags=--headless=new --no-sandbox'));
    expect(chromeFlags('--no-sandbox --disable-gpu')).toEqual(pages.map(() => '--chrome-flags=--headless=new --no-sandbox --disable-gpu'));
  });
});
