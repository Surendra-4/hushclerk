/** A landscape page. */
export type PageSize = 'a4' | 'a3';

export type ColumnKey = 'id' | 'name' | 'originalDuration' | 'remainingDuration' | 'start' | 'finish' | 'totalFloat';

export interface TableColumn {
  key: ColumnKey;
  /** The column title, on one line or two. */
  title: string[];
  left: number;
  width: number;
  align: 'left' | 'right';
}

/**
 * Where everything sits on a page, in points, with the origin at the bottom left as in PDF.
 * The title block is on the first page only; the column titles and the time scale head every page.
 */
export interface PageLayout {
  width: number;
  height: number;
  /** The edges of the printed area. */
  left: number;
  right: number;
  top: number;
  bottom: number;
  titleHeight: number;
  headerHeight: number;
  rowHeight: number;
  footerHeight: number;
  /** Width of the gutter before the first column, where critical activities are marked. */
  markerWidth: number;
  columns: TableColumn[];
  chartLeft: number;
  chartWidth: number;
  /** How many rows fit under the header of the first page, and of every other page. */
  firstPageRows: number;
  otherPageRows: number;
}

/** ISO 216 sheets on their side, in points. */
const SHEETS: Record<PageSize, { width: number; height: number }> = {
  a4: { width: 841.89, height: 595.28 },
  a3: { width: 1190.55, height: 841.89 },
};

/** The share of the printed width that the table takes; the chart has the rest. */
const TABLE_SHARE: Record<PageSize, number> = { a4: 0.5, a3: 0.42 };

const MARGIN = 28;
const TITLE_HEIGHT = 40;
const HEADER_HEIGHT = 22;
const ROW_HEIGHT = 11;
const FOOTER_HEIGHT = 16;
const MARKER_WIDTH = 7;
const NUMBER_WIDTH = 28;
const DATE_WIDTH = 47;
/** The title of the first column, which the column is never narrower than. */
export const ID_TITLE = 'Activity ID';
/** Activity IDs are shown whole when they fit in this range; a longer one is cut short. */
const NARROWEST_ID = 36;
const WIDEST_ID = 110;

/**
 * Lays out a page. `idWidth` is the width the longest Activity ID needs with its padding, so
 * that the column is as wide as the IDs of this schedule and the name gets the rest. Durations
 * and float are in days, which the foot of every page says, as the columns are too narrow to.
 */
export function layoutPage(size: PageSize, idWidth: number): PageLayout {
  const { width, height } = SHEETS[size];
  const left = MARGIN;
  const right = width - MARGIN;
  const top = height - MARGIN;
  const bottom = MARGIN;
  const tableWidth = Math.round((right - left) * TABLE_SHARE[size]);
  const chartLeft = left + tableWidth;

  const id = Math.min(Math.max(Math.ceil(idWidth), NARROWEST_ID), WIDEST_ID);
  const name = tableWidth - MARKER_WIDTH - id - 3 * NUMBER_WIDTH - 2 * DATE_WIDTH;
  const columns: TableColumn[] = [];
  let x = left + MARKER_WIDTH;
  const add = (key: ColumnKey, title: string[], columnWidth: number, align: 'left' | 'right'): void => {
    columns.push({ key, title, left: x, width: columnWidth, align });
    x += columnWidth;
  };
  add('id', [ID_TITLE], id, 'left');
  add('name', ['Activity Name'], name, 'left');
  add('originalDuration', ['Orig', 'Dur'], NUMBER_WIDTH, 'right');
  add('remainingDuration', ['Rem', 'Dur'], NUMBER_WIDTH, 'right');
  add('start', ['Start'], DATE_WIDTH, 'left');
  add('finish', ['Finish'], DATE_WIDTH, 'left');
  add('totalFloat', ['Total', 'Float'], NUMBER_WIDTH, 'right');

  const rowsUnder = (headerTop: number): number =>
    Math.floor((headerTop - HEADER_HEIGHT - bottom - FOOTER_HEIGHT) / ROW_HEIGHT);
  return {
    width,
    height,
    left,
    right,
    top,
    bottom,
    titleHeight: TITLE_HEIGHT,
    headerHeight: HEADER_HEIGHT,
    rowHeight: ROW_HEIGHT,
    footerHeight: FOOTER_HEIGHT,
    markerWidth: MARKER_WIDTH,
    columns,
    chartLeft,
    chartWidth: right - chartLeft,
    firstPageRows: rowsUnder(top - TITLE_HEIGHT),
    otherPageRows: rowsUnder(top),
  };
}
