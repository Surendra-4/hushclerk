import type { AccessCell, ColumnInfo, TableInfo } from '@odt/access';
import { describe, expect, it } from 'vitest';
import { gridColumns } from './grid-columns';

const students: TableInfo = {
  name: 'Students',
  rowCount: 1204,
  columns: [
    { name: 'Student ID', type: 'auto-number', typeLabel: 'AutoNumber' },
    { name: 'Full name', type: 'text', typeLabel: 'Short text', size: 60 },
    { name: 'Date of birth', type: 'date-time', typeLabel: 'Date/Time' },
    { name: 'Fees paid', type: 'currency', typeLabel: 'Currency' },
    { name: 'Boarder', type: 'yes-no', typeLabel: 'Yes/No' },
    { name: 'Remarks', type: 'long-text', typeLabel: 'Long text' },
  ],
};

const row: AccessCell[] = [7, 'Aarav Sharma', new Date(Date.UTC(2011, 3, 17)), 12500.5, true, null];

const tableOf = (...columns: ColumnInfo[]): TableInfo => ({ name: 'T', rowCount: 3, columns });

/** What a cell of the grid shows for `cells`, the row at `index`. */
const shown = (table: TableInfo, cells: AccessCell[], index: number): unknown[] =>
  gridColumns(table).map((column) => column.cell?.(cells, index));

describe('gridColumns', () => {
  it('starts with the number of the row, then has a column for each of the table’s', () => {
    expect(gridColumns(students).map((column) => column.header.split('\n')[0])).toEqual([
      'Row',
      'Student ID',
      'Full name',
      'Date of birth',
      'Fees paid',
      'Boarder',
      'Remarks',
    ]);
  });

  it('puts each column’s type in plain words on a second line of its header', () => {
    expect(gridColumns(students).map((column) => column.header)).toEqual([
      'Row',
      'Student ID\nAutoNumber',
      'Full name\nShort text',
      'Date of birth\nDate/Time',
      'Fees paid\nCurrency',
      'Boarder\nYes/No',
      'Remarks\nLong text',
    ]);
  });

  it('shows the row number counted from 1 and the cells as they read', () => {
    expect(shown(students, row, 0)).toEqual(['1', '7', 'Aarav Sharma', '17 Apr 2011', '12,500.50', 'Yes', '']);
    expect(shown(students, row, 1203)[0]).toBe('1,204');
  });

  it('sets numbers against the right edge and everything else against the left', () => {
    expect(gridColumns(students).map((column) => column.align)).toEqual([
      'end',
      'end',
      'start',
      'start',
      'end',
      'start',
      'start',
    ]);
  });

  it('sets dates in figures of one width, but not what is written with hyphens', () => {
    const dated = tableOf(
      { name: 'Name', type: 'text', typeLabel: 'Short text' },
      { name: 'Joined', type: 'date-time', typeLabel: 'Date/Time' },
      { name: 'Seen', type: 'date-time-extended', typeLabel: 'Date/Time extended' },
      { name: 'Key', type: 'guid', typeLabel: 'Replication ID' },
    );

    expect(gridColumns(dated).filter((column) => column.figures).map((column) => column.header.split('\n')[0])).toEqual(['Joined']);
  });

  it('shows a row that could not be read as blank cells beside its number', () => {
    expect(shown(students, [], 4)).toEqual(['5', '', '', '', '', '', '']);
  });

  it('lets text columns share the spare room and keeps the others at a fixed width', () => {
    const widths = gridColumns(students).map((column) => column.width);

    expect(widths.map((width) => typeof width === 'number')).toEqual([true, true, false, true, true, true, false]);
    // A long text gets twice the share of a short one.
    expect(widths[2]).toMatchObject({ grow: 1 });
    expect(widths[6]).toMatchObject({ grow: 2 });
  });

  it('draws a text column that holds few characters narrower than one that holds a name', () => {
    const minimum = (size: number): number => {
      const [, column] = gridColumns(tableOf({ name: 'Code', type: 'text', typeLabel: 'Short text', size }));
      return typeof column.width === 'number' ? column.width : column.width.min;
    };

    expect(minimum(50)).toBe(12);
    expect(minimum(255)).toBe(12);
    // Ten capitals and digits, as a registration number is, need less.
    expect(minimum(10)).toBeGreaterThan(7);
    expect(minimum(10)).toBeLessThan(8);
    expect(minimum(2)).toBeLessThan(minimum(10));
  });

  it('makes room for a header longer than the values under it, up to a point', () => {
    const [, flag, long] = gridColumns(
      tableOf(
        { name: 'Has paid the deposit', type: 'yes-no', typeLabel: 'Yes/No' },
        { name: 'A column name that goes on for far longer than any value in it', type: 'byte', typeLabel: 'Number (byte)' },
      ),
    );

    expect(flag.width).toBeGreaterThan(5);
    expect(long.width).toBe(16);
  });

  it('gives the row numbers of a long table the room their digits need', () => {
    const short = gridColumns({ ...students, rowCount: 9 })[0].width;
    const long = gridColumns({ ...students, rowCount: 1_048_576 })[0].width;

    expect(short).toBe(3.5);
    expect(long).toBeGreaterThan(6);
  });

  it('keeps a column name on one line of the header', () => {
    const [, column] = gridColumns(tableOf({ name: 'Two\r\nlines', type: 'text', typeLabel: 'Short text' }));

    expect(column.header).toBe('Two lines\nShort text');
  });
});
