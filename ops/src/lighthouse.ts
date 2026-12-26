import type { Category } from '../lighthouse/budgets.ts';

/** The parts of a Lighthouse report that are used here, named as Lighthouse names them. */
export interface LighthouseReport {
  categories: Record<Category, { score: number | null }>;
  audits: Record<string, { numericValue?: number }>;
}

export interface Measured {
  /** Out of 100. */
  scores: Record<Category, number>;
  /** Bytes that came over the network. */
  bytes: number;
  /** Milliseconds until the largest thing on the screen was there. */
  largestPaint: number;
}

const categories: readonly Category[] = ['performance', 'accessibility', 'best-practices', 'seo'];

export function measured({ categories: found, audits }: LighthouseReport): Measured {
  return {
    scores: Object.fromEntries(categories.map((name) => [name, Math.round((found[name].score ?? 0) * 100)])) as Measured['scores'],
    bytes: Math.round(audits['total-byte-weight']?.numericValue ?? Number.NaN),
    largestPaint: Math.round(audits['largest-contentful-paint']?.numericValue ?? Number.NaN),
  };
}

const middle = (values: readonly number[]): number => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];

/** The middle value of each figure over several runs of one page, so that one slow run decides nothing. */
export function median(runs: readonly Measured[]): Measured {
  return {
    scores: Object.fromEntries(categories.map((name) => [name, middle(runs.map(({ scores }) => scores[name]))])) as Measured['scores'],
    bytes: middle(runs.map(({ bytes }) => bytes)),
    largestPaint: middle(runs.map(({ largestPaint }) => largestPaint)),
  };
}

/** Where a page falls short of its budget. */
export function shortfalls(
  page: { path: string; bytes: number },
  { scores, bytes }: Measured,
  lowest: Readonly<Record<Category, number>>,
): string[] {
  const low = categories.filter((name) => !(scores[name] >= lowest[name]))
    .map((name) => `${page.path} scores ${scores[name]} for ${name}, and ${lowest[name]} is the least it should`);
  const heavy = bytes <= page.bytes ? [] : [`${page.path} weighs ${bytes} bytes, and ${page.bytes} is the most it should`];
  return [...low, ...heavy];
}

/** The figures as a table in Markdown. */
export function table(rows: readonly { path: string; bytes: number; found: Measured }[]): string {
  return [
    `| Page | ${categories.join(' | ')} | Bytes (most) | Largest paint |`,
    `|---|${'---|'.repeat(categories.length + 2)}`,
    ...rows.map(
      ({ path, bytes, found }) =>
        `| ${path} | ${categories.map((name) => found.scores[name]).join(' | ')} | ${found.bytes} (${bytes}) | ${found.largestPaint} ms |`,
    ),
  ].join('\n');
}
