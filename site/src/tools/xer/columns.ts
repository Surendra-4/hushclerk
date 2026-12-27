/**
 * The columns of the activity table, in the order P6 lists them, and how wide each is. Kept free
 * of the DOM so that the widths can be tested.
 */
import type { GridColumnWidth } from '../../ui/grid-window';

export interface TableColumn {
  key: 'id' | 'name' | 'original' | 'remaining' | 'start' | 'finish' | 'float' | 'percent';
  /** The column's title, as P6 writes it. */
  header: string;
  /** In rem. */
  width: GridColumnWidth;
  align?: 'end';
}

/** How much further in each level of the WBS begins, in rem. */
const INDENT_STEP = 0.75;
/** Where the table's text begins, in rem: in line with the bar over the table. */
const EDGE = 1;
/** The arrow that opens a band stands this much further out, since its mark is narrower than its button. */
const ARROW_MARGIN = 0.125;
/** The arrow's button and the gap after it. */
const ARROW_WIDTH = 1.5;
/** About the width of one character of an Activity ID at the table's text size, in rem. */
const CHARACTER_WIDTH = 0.53;
const CELL_PADDING = 0.5;
/**
 * The width of a Start or Finish column, in rem. The longest date it can hold is an actual one in
 * May on a critical activity, "04-May-26 A" in bold. That takes 5.35rem, and a little more where the
 * browser fits letters to whole pixels and the page is zoomed out; the padding takes 1rem more.
 */
const DATE_WIDTH = 7;

/** Where the arrow that opens a band begins, in rem from the edge of its cell. */
export function arrowInset(level: number): number {
  return EDGE + level * INDENT_STEP - ARROW_MARGIN;
}

/**
 * Where the Activity ID of an activity begins, in rem from the edge of its cell: under the name
 * of the band it belongs to.
 */
export function idInset(level: number): number {
  return level < 1 ? EDGE : arrowInset(level - 1) + ARROW_WIDTH;
}

/**
 * The columns for a project. The first column is as wide as the deepest activity's indent and
 * the longest Activity ID need together, so that no ID is cut off however deep the WBS goes.
 *
 * @param depth the level of the project's deepest activity
 * @param longestId the number of characters in its longest Activity ID
 */
export function tableColumns(depth: number, longestId: number): TableColumn[] {
  const idRoom = Math.min(Math.max(longestId, 6), 28) * CHARACTER_WIDTH;
  // To the next quarter of a rem, so that the column does not change width for one character.
  const idWidth = Math.ceil((idInset(depth) + idRoom + CELL_PADDING) * 4) / 4;
  return [
    { key: 'id', header: 'Activity ID', width: idWidth },
    // Narrow enough at its least that a WBS of four levels still shows its dates beside the chart in the widest workspace.
    { key: 'name', header: 'Activity Name', width: { min: 8.5 } },
    { key: 'original', header: 'Original Duration', width: 4.25, align: 'end' },
    { key: 'remaining', header: 'Remaining Duration', width: 5, align: 'end' },
    { key: 'start', header: 'Start', width: DATE_WIDTH },
    { key: 'finish', header: 'Finish', width: DATE_WIDTH },
    { key: 'float', header: 'Total Float', width: 3.75, align: 'end' },
    { key: 'percent', header: '% Complete', width: 4.75, align: 'end' },
  ];
}

function leastWidth(column: TableColumn): number {
  return typeof column.width === 'number' ? column.width : column.width.min;
}

/**
 * Where the table's pane may end to begin with, as a number of columns: after the name, after the
 * durations, after the dates, or after the last column. It never ends between Start and Finish.
 */
const STOPS = [2, 4, 6, 8];
/** What the chart is left with at the least, in rem and as a share of the view. */
const LEAST_CHART = { rem: 17.5, share: 0.3 };

/**
 * How wide the table's pane starts out, in pixels: as many columns as leave the chart enough
 * room, ending at one of the stops. In a view too narrow even for the first two columns, each
 * pane gets half.
 */
export function startingTableWidth(columns: readonly TableColumn[], viewWidth: number, rem: number): number {
  const limit = viewWidth - Math.max(LEAST_CHART.rem * rem, LEAST_CHART.share * viewWidth);
  let fitting: number | undefined;
  for (const stop of STOPS) {
    const width = columns.slice(0, stop).reduce((sum, column) => sum + leastWidth(column) * rem, 0);
    if (width <= limit) fitting = width;
  }
  return fitting === undefined ? Math.round(viewWidth / 2) : Math.ceil(fitting);
}

/** The narrowest either pane may be dragged to, in pixels. */
export const NARROWEST_PANE = 96;

/**
 * Where a press on the divider takes it, for whoever cannot drag: to the next of three places that is further
 * out than where it stands, a narrow table, half and half or a wide table, and from the last back to the first.
 */
export function nextTableWidth(width: number, viewWidth: number, dividerWidth: number): number {
  const places = [0, Math.round((viewWidth - dividerWidth) / 2), viewWidth].map((place) =>
    clampTableWidth(place, viewWidth, dividerWidth),
  );
  return places.find((place) => place > width + 1) ?? places[0];
}

/** The width of the table's pane, kept within what the view allows. */
export function clampTableWidth(width: number, viewWidth: number, dividerWidth: number): number {
  const widest = Math.max(NARROWEST_PANE, viewWidth - dividerWidth - NARROWEST_PANE);
  return Math.min(Math.max(width, NARROWEST_PANE), widest);
}
