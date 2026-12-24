/** The grid of a sheet: columns A to XFD, rows 1 to 1048576. */
export const COLUMN_LIMIT = 16384;
export const ROW_LIMIT = 1048576;

/** Rows and columns of a block of cells, counted from 1 and inclusive. */
export interface CellRange {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

/**
 * A cell's place in its sheet as one number, so that a sheet of a million cells is walked without
 * allocating an object for each. Rows and columns count from 1.
 */
export function cellAt(row: number, column: number): number {
  return (row - 1) * COLUMN_LIMIT + column - 1;
}

export function rowOf(cell: number): number {
  return Math.floor(cell / COLUMN_LIMIT) + 1;
}

export function columnOf(cell: number): number {
  return (cell % COLUMN_LIMIT) + 1;
}

/** The cell an A1-style reference such as "B7" names; -1 when it is not one, or lies outside the grid. */
export function parseCell(ref: string): number {
  let at = 0;
  let column = 0;
  for (; at < ref.length; at++) {
    const letter = ref.charCodeAt(at) - 64;
    if (letter < 1 || letter > 26) break;
    column = column * 26 + letter;
    if (column > COLUMN_LIMIT) return -1;
  }
  if (column === 0 || at === ref.length) return -1;
  let row = 0;
  for (; at < ref.length; at++) {
    const digit = ref.charCodeAt(at) - 48;
    if (digit < 0 || digit > 9) return -1;
    row = row * 10 + digit;
    if (row > ROW_LIMIT) return -1;
  }
  return row === 0 ? -1 : cellAt(row, column);
}

/** The A1-style name of a cell: "B7". */
export function cellName(cell: number): string {
  let column = columnOf(cell);
  let letters = '';
  while (column > 0) {
    const letter = (column - 1) % 26;
    letters = String.fromCharCode(65 + letter) + letters;
    column = (column - 1 - letter) / 26;
  }
  return `${letters}${rowOf(cell)}`;
}

/** The block a reference such as "A1:C4" or "A1" names; undefined when it is not one. */
export function parseRange(ref: string): CellRange | undefined {
  const colon = ref.indexOf(':');
  const first = parseCell(colon < 0 ? ref : ref.slice(0, colon));
  const last = colon < 0 ? first : parseCell(ref.slice(colon + 1));
  if (first < 0 || last < 0) return undefined;
  return {
    top: Math.min(rowOf(first), rowOf(last)),
    left: Math.min(columnOf(first), columnOf(last)),
    bottom: Math.max(rowOf(first), rowOf(last)),
    right: Math.max(columnOf(first), columnOf(last)),
  };
}
