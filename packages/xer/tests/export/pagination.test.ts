import { describe, expect, it } from 'vitest';
import { layoutPage } from '../../src/export/pdf/page-layout';
import { paginate } from '../../src/export/pdf/pagination';

const noHeadings = (): boolean => false;

describe('paginate', () => {
  it('fills the first page, which is shorter, and then the others', () => {
    expect(paginate(100, 41, 45, noHeadings)).toEqual([
      { from: 0, to: 41 },
      { from: 41, to: 86 },
      { from: 86, to: 100 },
    ]);
  });

  it('gives a report without rows one page', () => {
    expect(paginate(0, 41, 45, noHeadings)).toEqual([{ from: 0, to: 0 }]);
  });

  it('ends a page exactly full without adding an empty one', () => {
    expect(paginate(86, 41, 45, noHeadings)).toEqual([
      { from: 0, to: 41 },
      { from: 41, to: 86 },
    ]);
  });

  it('moves headings that would end a page to the next page', () => {
    const headings = new Set([39, 40, 84]);
    expect(paginate(100, 41, 45, (row) => headings.has(row))).toEqual([
      { from: 0, to: 39 },
      { from: 39, to: 84 },
      { from: 84, to: 100 },
    ]);
  });

  it('leaves a heading at the end of the last page where it is', () => {
    expect(paginate(41, 41, 45, (row) => row === 40)).toEqual([{ from: 0, to: 41 }]);
  });

  it('still fills a page that holds nothing but headings', () => {
    expect(paginate(7, 3, 3, () => true)).toEqual([
      { from: 0, to: 3 },
      { from: 3, to: 6 },
      { from: 6, to: 7 },
    ]);
  });

  it('pages a schedule of several thousand rows', () => {
    const pages = paginate(17_132, 41, 45, noHeadings);
    // 41 rows on the first page, then 17,091 at 45 a page.
    expect(pages).toHaveLength(1 + Math.ceil(17_091 / 45));
    expect(pages[pages.length - 1]).toEqual({ from: 17_096, to: 17_132 });
  });
});

describe('layoutPage', () => {
  it('fits 41 rows on the first A4 page and 45 on the others', () => {
    const layout = layoutPage('a4', 53);
    expect([layout.width, layout.height]).toEqual([841.89, 595.28]);
    expect([layout.firstPageRows, layout.otherPageRows]).toEqual([41, 45]);
  });

  it('fits 64 rows on the first A3 page and 67 on the others', () => {
    const layout = layoutPage('a3', 53);
    expect([layout.width, layout.height]).toEqual([1190.55, 841.89]);
    expect([layout.firstPageRows, layout.otherPageRows]).toEqual([64, 67]);
  });

  it('sets the columns side by side from the marker gutter to the chart, which fills the rest', () => {
    const layout = layoutPage('a4', 53);
    expect(layout.columns.map((column) => [column.key, column.left, column.width])).toEqual([
      ['id', 35, 53],
      ['name', 88, 155],
      ['originalDuration', 243, 28],
      ['remainingDuration', 271, 28],
      ['start', 299, 47],
      ['finish', 346, 47],
      ['totalFloat', 393, 28],
    ]);
    expect(layout.chartLeft).toBe(421);
    expect(layout.chartLeft + layout.chartWidth).toBeCloseTo(layout.right, 6);
  });

  it('makes the Activity ID column as wide as the IDs need, within limits', () => {
    const idWidth = (needed: number): number => layoutPage('a4', needed).columns[0].width;
    expect([idWidth(52.2), idWidth(10), idWidth(400)]).toEqual([53, 36, 110]);
  });
});
