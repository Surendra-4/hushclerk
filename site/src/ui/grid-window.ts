/**
 * The arithmetic behind DataGrid, kept free of the DOM: which rows to draw for a scroll position,
 * where to scroll to show a row, and which row a navigation key selects.
 *
 * A table of a million rows is taller than a browser will lay out (Firefox stops near 17.8 million
 * pixels, Chrome and Safari near 33.5 million). So the element that is scrolled, the canvas, is
 * capped, and a table taller than the cap is scrolled in proportion: the scrollbar's travel is
 * mapped onto the whole table. Below the cap one pixel of scrolling is one pixel of table.
 */

/** What the windowing needs to know about a grid. Lengths are CSS pixels and may be fractional. */
export interface GridMetrics {
  rowCount: number;
  rowHeight: number;
  /** Height of the area the rows show through: the scroll box less its header. */
  viewportHeight: number;
}

/** The rows to draw, and where the first of them goes. */
export interface GridWindow {
  first: number;
  /** One past the last row to draw. */
  end: number;
  /** Distance from the top of the canvas to the top of row `first`. */
  offset: number;
}

/** A column's width in rem: fixed, or a minimum for a column that also shares the spare room. */
export type GridColumnWidth = number | { min: number; grow?: number };

export const MAX_CANVAS_HEIGHT = 15_000_000;

const clamp = (value: number, low: number, high: number): number => Math.min(Math.max(value, low), high);

/** Height of the element the scrollbar measures. */
export function canvasHeight({ rowCount, rowHeight }: GridMetrics): number {
  return Math.min(rowCount * rowHeight, MAX_CANVAS_HEIGHT);
}

/** How far the canvas scrolls. */
function canvasRange(metrics: GridMetrics): number {
  return Math.max(0, canvasHeight(metrics) - metrics.viewportHeight);
}

/** How far the table would scroll if it were laid out at its full height. */
function tableRange({ rowCount, rowHeight, viewportHeight }: GridMetrics): number {
  return Math.max(0, rowCount * rowHeight - viewportHeight);
}

/** Distance from the top of the table to the top of the viewport, at a scroll position of the canvas. */
function tableTop(metrics: GridMetrics, scrollTop: number): number {
  const range = canvasRange(metrics);
  if (range === 0) return 0;
  const scrolled = clamp(scrollTop, 0, range);
  const full = tableRange(metrics);
  return full === range ? scrolled : (scrolled / range) * full;
}

/** The scroll position of the canvas that puts `top`, a distance down the table, at the top of the viewport. */
function canvasTop(metrics: GridMetrics, top: number): number {
  const range = canvasRange(metrics);
  const full = tableRange(metrics);
  return full === range ? top : (top / full) * range;
}

/** The rows in view at `scrollTop`, with `overscan` more on each side. */
export function gridWindow(metrics: GridMetrics, scrollTop: number, overscan: number): GridWindow {
  const { rowCount, rowHeight, viewportHeight } = metrics;
  if (rowCount === 0 || rowHeight <= 0) return { first: 0, end: 0, offset: 0 };
  const scrolled = clamp(scrollTop, 0, canvasRange(metrics));
  const top = tableTop(metrics, scrolled);
  const first = Math.max(0, Math.floor(top / rowHeight) - overscan);
  const end = Math.min(rowCount, Math.ceil((top + viewportHeight) / rowHeight) + overscan);
  // Rows keep their distance from the viewport's top edge, which on a capped canvas is not their
  // distance from the canvas's top.
  return { first, end, offset: first * rowHeight - (top - scrolled) };
}

/**
 * The scroll position that brings the whole of row `index` into view with the least movement:
 * `scrollTop` itself when the row is already in view.
 */
export function scrollTopToShow(metrics: GridMetrics, scrollTop: number, index: number): number {
  const { rowHeight, viewportHeight } = metrics;
  const top = tableTop(metrics, scrollTop);
  const rowTop = index * rowHeight;
  // A row taller than the viewport is shown from its top.
  const rowAtBottom = Math.min(rowTop, rowTop + rowHeight - viewportHeight);
  // Browsers scroll by whole pixels, so round towards the side that keeps the row whole.
  if (top > rowTop) return Math.floor(canvasTop(metrics, rowTop));
  if (top < rowAtBottom) return Math.min(canvasRange(metrics), Math.ceil(canvasTop(metrics, rowAtBottom)));
  return scrollTop;
}

/**
 * The row a navigation key selects, or undefined for any other key and for a table without rows.
 * With nothing selected, the arrow and page keys select the first row that is wholly in view.
 */
export function rowAfterKey(
  key: string,
  selected: number | null,
  metrics: GridMetrics,
  scrollTop: number,
): number | undefined {
  const last = metrics.rowCount - 1;
  if (last < 0) return undefined;
  switch (key) {
    case 'Home':
      return 0;
    case 'End':
      return last;
    case 'ArrowUp':
    case 'ArrowDown':
    case 'PageUp':
    case 'PageDown':
      break;
    default:
      return undefined;
  }
  if (selected === null) return Math.min(last, Math.ceil(tableTop(metrics, scrollTop) / metrics.rowHeight));
  const stride = key.startsWith('Page') ? Math.max(1, Math.floor(metrics.viewportHeight / metrics.rowHeight)) : 1;
  return clamp(key.endsWith('Up') ? selected - stride : selected + stride, 0, last);
}

/**
 * The columns as CSS grid tracks, and the narrowest the table gets before it scrolls sideways, in
 * rem. Every row uses the same tracks, which is what keeps the cells in line.
 */
export function columnTracks(widths: readonly GridColumnWidth[]): { template: string; minWidth: number } {
  const tracks = widths.map((width) =>
    typeof width === 'number' ? `${width}rem` : `minmax(${width.min}rem, ${width.grow ?? 1}fr)`,
  );
  const minWidth = widths.reduce<number>((sum, width) => sum + (typeof width === 'number' ? width : width.min), 0);
  return { template: tracks.join(' '), minWidth };
}
