import type { AccessCell, AccessColumnType, ColumnInfo, TableInfo } from '@odt/access';
import type { GridColumn, GridColumnWidth } from '../../ui';
import { formatCount } from '../../ui/format-count';
import { cellText, isNumberColumn } from './cell-text';

/**
 * How wide each kind of column is drawn, in rem: enough for what the type usually holds. Text
 * columns also share whatever room the others leave.
 */
const WIDTHS: Readonly<Record<AccessColumnType, number>> = {
  'yes-no': 5,
  byte: 5,
  integer: 6,
  'long-integer': 7,
  'auto-number': 7,
  single: 8,
  double: 9,
  decimal: 9,
  currency: 9,
  'big-integer': 10,
  'date-time': 11.5,
  'date-time-extended': 15,
  guid: 21,
  text: 12,
  'long-text': 18,
  hyperlink: 14,
  attachment: 14,
  'multi-value': 12,
  'ole-object': 11,
  binary: 11,
};

const GROWS: ReadonlySet<AccessColumnType> = new Set<AccessColumnType>([
  'text',
  'long-text',
  'hyperlink',
  'attachment',
  'multi-value',
]);

/**
 * A short text column that holds few characters is drawn no wider than they need: a code, a
 * grade, a postcode. This is the width of one of them in rem, taking capitals and digits, which
 * is what such columns hold, and the least such a column gets.
 */
const TEXT_CHARACTER = 0.6;
const MIN_TEXT_WIDTH = 5;
/**
 * The width in rem, near enough, of a character of a column's name, which the header sets in
 * semibold, of a character of its type on the line below, and of the padding around both.
 */
const NAME_CHARACTER = 0.5;
const TYPE_CHARACTER = 0.45;
const CELL_PADDING = 1.6;
/** A header longer than this is cut off: one long name must not push the others out of view. */
const MAX_HEADER_WIDTH = 16;
/** The width of a digit of a row number in rem, near enough. */
const DIGIT = 0.55;

/** The width of what a column holds: by its type, or for a short text by how many characters it takes. */
function valueWidth(column: ColumnInfo): number {
  const usual = WIDTHS[column.type];
  if (column.type !== 'text' || column.size === undefined) return usual;
  return Math.min(usual, Math.max(MIN_TEXT_WIDTH, column.size * TEXT_CHARACTER + CELL_PADDING));
}

function columnWidth(column: ColumnInfo): GridColumnWidth {
  const longest = Math.max(column.name.length * NAME_CHARACTER, column.typeLabel.length * TYPE_CHARACTER);
  const header = Math.min(MAX_HEADER_WIDTH, longest + CELL_PADDING);
  const width = Math.max(valueWidth(column), header);
  if (!GROWS.has(column.type)) return width;
  return { min: width, grow: column.type === 'long-text' ? 2 : 1 };
}

/**
 * The columns of the grid that shows `table`: the number of each row, then every column under its
 * name, with its type in plain words on a second line of the header. Numbers stand against the
 * right edge. A row with fewer cells than columns, as one that could not be read has, is blank.
 */
export function gridColumns(table: TableInfo): GridColumn<AccessCell[]>[] {
  return [
    {
      key: 'row',
      header: 'Row',
      width: Math.max(3.5, formatCount(table.rowCount).length * DIGIT + CELL_PADDING),
      align: 'end',
      cell: (_row, index) => formatCount(index + 1),
    },
    ...table.columns.map(
      (column, at): GridColumn<AccessCell[]> => ({
        // By position, which is also how a row holds its cells.
        key: String(at),
        // The break is what the screen's stylesheet turns into the second, quieter line.
        header: `${column.name.replace(/\s+/g, ' ')}\n${column.typeLabel}`,
        width: columnWidth(column),
        align: isNumberColumn(column.type) ? 'end' : 'start',
        // The long form of a date is written with hyphens, which figures of one width would set wide.
        figures: column.type === 'date-time',
        cell: (row) => cellText(row[at] ?? null, column.type),
      }),
    ),
  ];
}
