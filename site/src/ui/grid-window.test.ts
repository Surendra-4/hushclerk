import { describe, expect, it } from 'vitest';
import {
  canvasHeight,
  columnTracks,
  gridWindow,
  MAX_CANVAS_HEIGHT,
  rowAfterKey,
  scrollTopToShow,
} from './grid-window';
import type { GridMetrics } from './grid-window';

const table = (rowCount: number, rowHeight = 36, viewportHeight = 360): GridMetrics => ({
  rowCount,
  rowHeight,
  viewportHeight,
});

/** Where row `index` sits below the top edge of the viewport once the canvas is at `scrollTop`. */
function topInViewport(metrics: GridMetrics, scrollTop: number, index: number): number {
  const { first, end, offset } = gridWindow(metrics, scrollTop, 0);
  expect(index).toBeGreaterThanOrEqual(first);
  expect(index).toBeLessThan(end);
  return offset + (index - first) * metrics.rowHeight - scrollTop;
}

describe('gridWindow', () => {
  it('draws nothing for a table without rows', () => {
    expect(gridWindow(table(0), 0, 10)).toEqual({ first: 0, end: 0, offset: 0 });
  });

  it('draws every row of a table that fits in view', () => {
    expect(gridWindow(table(5), 0, 10)).toEqual({ first: 0, end: 5, offset: 0 });
  });

  it('draws the rows in view and the overscan on both sides', () => {
    expect(gridWindow(table(1000), 3600, 5)).toEqual({ first: 95, end: 115, offset: 95 * 36 });
  });

  it('includes a row that is only partly in view', () => {
    expect(gridWindow(table(1000), 3610, 0)).toEqual({ first: 100, end: 111, offset: 3600 });
  });

  it('stops at the first and the last row', () => {
    expect(gridWindow(table(1000), 0, 5)).toEqual({ first: 0, end: 15, offset: 0 });
    expect(gridWindow(table(1000), 1000 * 36 - 360, 5)).toEqual({ first: 985, end: 1000, offset: 985 * 36 });
  });

  it('treats a scroll position beyond the end as the end', () => {
    expect(gridWindow(table(1000), 1e9, 0)).toEqual(gridWindow(table(1000), 1000 * 36 - 360, 0));
  });

  it('keeps fractional row heights exact', () => {
    expect(gridWindow(table(1000, 41.5, 415), 4150, 0)).toEqual({ first: 100, end: 110, offset: 4150 });
  });
});

describe('a table taller than the canvas can be', () => {
  const million = table(1_000_000, 37, 600);

  it('caps the canvas', () => {
    expect(canvasHeight(table(1000))).toBe(36_000);
    expect(canvasHeight(million)).toBe(MAX_CANVAS_HEIGHT);
  });

  it('starts at the first row', () => {
    expect(gridWindow(million, 0, 0)).toMatchObject({ first: 0, offset: 0 });
  });

  it('ends with the last row against the bottom of the canvas', () => {
    const { first, end, offset } = gridWindow(million, MAX_CANVAS_HEIGHT - 600, 0);
    expect(end).toBe(1_000_000);
    expect(offset + (end - first) * 37).toBeCloseTo(MAX_CANVAS_HEIGHT, 6);
  });

  it('shows the middle of the table at the middle of the scrollbar', () => {
    const { first } = gridWindow(million, (MAX_CANVAS_HEIGHT - 600) / 2, 0);
    expect(first).toBeGreaterThan(499_900);
    expect(first).toBeLessThan(500_000);
  });

  // Positions on a capped canvas are products of fractions: allow them a millionth of a pixel.
  const SLACK = 1e-6;

  it('keeps the drawn rows in view while it scrolls', () => {
    for (const scrollTop of [1, 999, 7_654_321, MAX_CANVAS_HEIGHT - 601]) {
      const { first, end, offset } = gridWindow(million, scrollTop, 0);
      expect(offset).toBeLessThanOrEqual(scrollTop + SLACK);
      expect(offset + 37).toBeGreaterThan(scrollTop - SLACK);
      expect(offset + (end - first) * 37).toBeGreaterThanOrEqual(scrollTop + 600 - SLACK);
    }
  });

  it('can bring any row wholly into view', () => {
    for (const index of [0, 1, 17, 123_456, 500_000, 999_998, 999_999]) {
      for (const from of [0, MAX_CANVAS_HEIGHT - 600]) {
        const top = topInViewport(million, scrollTopToShow(million, from, index), index);
        expect(top).toBeGreaterThanOrEqual(-SLACK);
        expect(top + 37).toBeLessThanOrEqual(600 + SLACK);
      }
    }
  });
});

describe('scrollTopToShow', () => {
  it('leaves the scroll position alone when the row is in view', () => {
    expect(scrollTopToShow(table(1000), 3600, 100)).toBe(3600);
    expect(scrollTopToShow(table(1000), 3600, 109)).toBe(3600);
  });

  it('puts a row above the view at the top', () => {
    expect(scrollTopToShow(table(1000), 3600, 99)).toBe(99 * 36);
    expect(scrollTopToShow(table(1000), 3610, 100)).toBe(3600);
  });

  it('puts a row below the view at the bottom', () => {
    expect(scrollTopToShow(table(1000), 3600, 110)).toBe(111 * 36 - 360);
    expect(scrollTopToShow(table(1000), 0, 999)).toBe(1000 * 36 - 360);
  });

  it('shows a row taller than the view from its top', () => {
    expect(scrollTopToShow(table(100, 36, 20), 0, 5)).toBe(5 * 36);
  });

  it('has nowhere to scroll in a table that fits in view', () => {
    expect(scrollTopToShow(table(5), 0, 4)).toBe(0);
  });
});

describe('rowAfterKey', () => {
  const metrics = table(1000);

  it('moves one row with the arrow keys', () => {
    expect(rowAfterKey('ArrowDown', 7, metrics, 0)).toBe(8);
    expect(rowAfterKey('ArrowUp', 7, metrics, 0)).toBe(6);
  });

  it('moves one screen of rows with the page keys', () => {
    expect(rowAfterKey('PageDown', 7, metrics, 0)).toBe(17);
    expect(rowAfterKey('PageUp', 17, metrics, 0)).toBe(7);
  });

  it('moves at least one row when the view is shorter than a row', () => {
    expect(rowAfterKey('PageDown', 7, table(1000, 36, 20), 0)).toBe(8);
  });

  it('goes to the ends with Home and End', () => {
    expect(rowAfterKey('Home', 500, metrics, 0)).toBe(0);
    expect(rowAfterKey('End', 500, metrics, 0)).toBe(999);
  });

  it('stops at the first and the last row', () => {
    expect(rowAfterKey('ArrowUp', 0, metrics, 0)).toBe(0);
    expect(rowAfterKey('PageUp', 3, metrics, 0)).toBe(0);
    expect(rowAfterKey('ArrowDown', 999, metrics, 0)).toBe(999);
    expect(rowAfterKey('PageDown', 995, metrics, 0)).toBe(999);
  });

  it('starts from the first row wholly in view when nothing is selected', () => {
    expect(rowAfterKey('ArrowDown', null, metrics, 0)).toBe(0);
    expect(rowAfterKey('ArrowUp', null, metrics, 3600)).toBe(100);
    expect(rowAfterKey('PageDown', null, metrics, 3610)).toBe(101);
  });

  it('leaves other keys alone', () => {
    expect(rowAfterKey('Enter', 3, metrics, 0)).toBeUndefined();
    expect(rowAfterKey('ArrowLeft', 3, metrics, 0)).toBeUndefined();
    expect(rowAfterKey('a', 3, metrics, 0)).toBeUndefined();
  });

  it('selects nothing in a table without rows', () => {
    expect(rowAfterKey('ArrowDown', null, table(0), 0)).toBeUndefined();
    expect(rowAfterKey('End', null, table(0), 0)).toBeUndefined();
  });
});

describe('columnTracks', () => {
  it('writes fixed and flexible columns as grid tracks', () => {
    expect(columnTracks([6, { min: 12 }, { min: 16, grow: 2 }, 7.5])).toEqual({
      template: '6rem minmax(12rem, 1fr) minmax(16rem, 2fr) 7.5rem',
      minWidth: 41.5,
    });
  });
});
