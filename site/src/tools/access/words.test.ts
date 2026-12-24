import type { DatabaseInfo, ExportProgress, TableInfo } from '@odt/access';
import { describe, expect, it } from 'vitest';
import { planExport } from './export-plan';
import {
  exportCount,
  exportSize,
  exportStep,
  exportSummary,
  exportTarget,
  formatHint,
  linkedTableText,
  tableSize,
  tableTally,
} from './words';

const table = (name: string, rowCount: number, columnCount = 3): TableInfo => ({
  name,
  rowCount,
  columns: Array.from({ length: columnCount }, (_, at) => ({ name: `Column ${at + 1}`, type: 'text', typeLabel: 'Short text' })),
});

const database = (tables: number, linked = 0, unreadable = 0): DatabaseInfo => ({
  id: 1,
  format: 'Access 2000–2003 (.mdb)',
  tables: Array.from({ length: tables }, (_, at) => table(`Table ${at + 1}`, 1)),
  linkedTables: Array.from({ length: linked }, (_, at) => ({ name: `Linked ${at + 1}`, source: 'C:\\data.mdb' })),
  unreadableTables: Array.from({ length: unreadable }, (_, at) => `Broken ${at + 1}`),
  incompleteTables: [],
});

const fees = table('Fees', 48_210);
const classes = table('Classes', 12);

describe('tableTally', () => {
  it('counts the tables, and tells linked and damaged ones apart when there are any', () => {
    expect(tableTally(database(12))).toBe('12 tables');
    expect(tableTally(database(1))).toBe('1 table');
    expect(tableTally(database(5, 1))).toBe('5 tables and 1 linked table');
    expect(tableTally(database(5, 2, 1))).toBe('5 tables, 2 linked tables and 1 damaged table');
    expect(tableTally(database(0, 2))).toBe('0 tables and 2 linked tables');
  });
});

describe('tableSize', () => {
  it('gives rows and columns', () => {
    expect(tableSize(table('Students', 1204, 9))).toBe('1,204 rows in 9 columns');
    expect(tableSize(table('Lookup', 1, 1))).toBe('1 row in 1 column');
  });
});

describe('linkedTableText', () => {
  it('says which file holds the rows', () => {
    expect(linkedTableText('C:\\Data\\backend.accdb')).toBe(
      'Its rows are kept in another file, C:\\Data\\backend.accdb, so this file has none to show. If you have that file, open it here.',
    );
  });

  it('says that the rows are on a server when the source is a connection', () => {
    expect(linkedTableText('ODBC;DRIVER=SQL Server;SERVER=db1;DATABASE=school')).toBe(
      'Its rows are kept on a server (ODBC;DRIVER=SQL Server;SERVER=db1;DATABASE=school), so this file has none to show.',
    );
  });

  it('says so when the database does not tell where they are', () => {
    expect(linkedTableText('')).toBe('Its rows are kept in another file or on a server, so this file has none to show.');
  });
});

describe('formatHint', () => {
  it('says what each format comes out as for one table and for several', () => {
    expect(formatHint('xlsx', 1)).toBe('One workbook with the table on a sheet.');
    expect(formatHint('xlsx', 4)).toBe('One workbook with a sheet for each table.');
    expect(formatHint('csv', 1)).toBe('One CSV file.');
    expect(formatHint('csv', 4)).toBe('A ZIP file with a CSV file for each table.');
  });
});

describe('exportSize', () => {
  it('counts the rows of one table, and the tables and rows of several', () => {
    expect(exportSize(planExport('school.accdb', [fees], 'xlsx'))).toBe('48,210 rows');
    expect(exportSize(planExport('school.accdb', [fees, classes], 'xlsx'))).toBe('2 tables, 48,222 rows in all');
    expect(exportSize(planExport('school.accdb', [fees, classes], 'xlsx', 1000))).toBe('2 tables, 1,012 rows in all');
  });
});

describe('the words of a running export', () => {
  const one = planExport('school.accdb', [fees], 'xlsx');
  const two = planExport('school.accdb', [classes, fees], 'xlsx');
  /** What the engine reports: the table it has reached, and the rows of that table written so far. */
  const reached = (name: string, tableIndex: number, tableCount: number, rows: number, totalRows: number): ExportProgress => ({
    table: name,
    tableIndex,
    tableCount,
    rows,
    totalRows,
  });

  it('names the table being written', () => {
    expect(exportStep(one, undefined)).toBe('Starting');
    expect(exportStep(one, reached('Fees', 0, 1, 4000, 48_210))).toBe('Writing Fees');
    expect(exportStep(two, reached('Classes', 0, 2, 12, 12))).toBe('Writing Classes');
  });

  it('says that the file is being finished once the last row of the last table is written', () => {
    expect(exportStep(one, reached('Fees', 0, 1, 48_210, 48_210))).toBe('Finishing the file');
    expect(exportStep(two, reached('Fees', 1, 2, 48_210, 48_210))).toBe('Finishing the file');
  });

  it('names the file, and the place of the table among several', () => {
    expect(exportTarget(one, reached('Fees', 0, 1, 4000, 48_210))).toBe('Fees.xlsx');
    expect(exportTarget(two, undefined)).toBe('school.xlsx');
    expect(exportTarget(two, reached('Fees', 1, 2, 0, 48_210))).toBe('Table 2 of 2, for school.xlsx');
  });

  it('counts the rows written out of all the rows of the export, not of the table under way', () => {
    expect(exportCount(one, reached('Fees', 0, 1, 4000, 48_210))).toBe('4,000 of 48,210 rows');
    expect(exportCount(two, reached('Fees', 1, 2, 4000, 48_210))).toBe('4,012 of 48,222 rows');
  });
});

describe('exportSummary', () => {
  const marks = table('Marks', 3300);
  const school = { tables: [fees, classes, marks], incompleteTables: [] as string[] };
  const whole = { truncatedCells: 0, unreadableCells: 0 };

  it('says how many rows a whole export holds', () => {
    expect(exportSummary(planExport('school.accdb', [fees], 'xlsx'), whole, school)).toEqual({
      whole: true,
      sentences: ['It holds 48,210 rows.'],
    });
    expect(exportSummary(planExport('school.accdb', [fees, classes], 'csv'), whole, school).sentences).toEqual([
      'It holds 48,222 rows from 2 tables.',
    ]);
  });

  it('says where an export of one table was cut at the free limit', () => {
    expect(exportSummary(planExport('school.accdb', [fees], 'xlsx', 1000), whole, school)).toEqual({
      whole: false,
      sentences: ['It holds 1,000 rows.', 'That is the first 1,000 of the 48,210 rows in Fees.'],
    });
  });

  it('says how many tables an export of several cut short', () => {
    const three = planExport('school.accdb', [fees, classes, marks], 'xlsx', 1000);
    const two = planExport('school.accdb', [fees, classes], 'xlsx', 1000);

    expect(exportSummary(three, whole, school).sentences).toEqual([
      'It holds 2,012 rows from 3 tables.',
      'Each table stops at its first 1,000 rows, and 2 tables have more than that.',
    ]);
    expect(exportSummary(two, whole, school).sentences[1]).toBe(
      'Each table stops at its first 1,000 rows, and 1 table has more than that.',
    );
  });

  it('calls an export under the free limit whole, even when it was asked for with the limit', () => {
    const plan = planExport('school.accdb', [classes], 'xlsx', 1000);

    expect(exportSummary(plan, whole, school)).toEqual({ whole: true, sentences: ['It holds 12 rows.'] });
  });

  it('says how many cells Excel cut, and how to keep them whole', () => {
    const plan = planExport('school.accdb', [classes], 'xlsx');

    expect(exportSummary(plan, { truncatedCells: 1, unreadableCells: 0 }, school)).toEqual({
      whole: false,
      sentences: [
        'It holds 12 rows.',
        '1 cell held more text than an Excel cell takes, which is 32,767 characters, and was cut there. Export as CSV to keep the text whole.',
      ],
    });
    const [, several] = exportSummary(plan, { truncatedCells: 3, unreadableCells: 0 }, school).sentences;
    expect(several).toContain('3 cells held more text');
    expect(several).toContain('and were cut there');
  });

  it('says what a damaged file no longer had to give', () => {
    const damaged = { tables: [fees, classes, marks], incompleteTables: ['Fees', 'Marks'] };
    const one = planExport('school.accdb', [fees], 'csv');
    const all = planExport('school.accdb', [fees, classes, marks], 'csv');

    expect(exportSummary(one, { truncatedCells: 0, unreadableCells: 2 }, damaged)).toEqual({
      whole: false,
      sentences: [
        'It holds 48,210 rows.',
        '2 cells say "[cannot be read]", because the file is damaged where the value was.',
        'Fees has lost rows that the damaged file no longer holds, and they are not in the export.',
      ],
    });
    expect(exportSummary(all, { truncatedCells: 0, unreadableCells: 1 }, damaged).sentences.slice(1)).toEqual([
      '1 cell says "[cannot be read]", because the file is damaged where the value was.',
      '2 tables have lost rows that the damaged file no longer holds, and they are not in the export.',
    ]);
    // A table that lost rows is no concern of an export it is not part of.
    expect(exportSummary(planExport('school.accdb', [classes], 'csv'), whole, damaged).whole).toBe(true);
  });
});
