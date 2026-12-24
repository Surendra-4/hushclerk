import type { TableInfo } from '@odt/access';
import { describe, expect, it } from 'vitest';
import {
  downloadLabel,
  FREE_ROWS_PER_TABLE,
  limitedDownloadLabel,
  limitFacts,
  planExport,
  rowsWritten,
  tablesOverLimit,
  tablesToExport,
} from './export-plan';

const table = (name: string, rowCount: number): TableInfo => ({ name, rowCount, columns: [] });

const classes = table('Classes', 12);
const fees = table('Fees', 48_210);
const marks = table('Marks', 3_300);
const students = table('Students', 1_204);
const school = [classes, fees, marks, students];

const names = (tables: readonly TableInfo[]): string[] => tables.map(({ name }) => name);

describe('tablesToExport', () => {
  it('covers the table on screen, every table, or the ticked ones', () => {
    expect(names(tablesToExport(school, 'current', 'Marks', new Set()))).toEqual(['Marks']);
    expect(names(tablesToExport(school, 'all', 'Marks', new Set()))).toEqual(['Classes', 'Fees', 'Marks', 'Students']);
    expect(names(tablesToExport(school, 'chosen', 'Marks', new Set(['Students', 'Classes'])))).toEqual([
      'Classes',
      'Students',
    ]);
  });

  it('covers nothing when no table is on screen or none is ticked', () => {
    expect(tablesToExport(school, 'current', undefined, new Set())).toEqual([]);
    // What is on screen may be a linked table, which has no rows in this file to export.
    expect(tablesToExport(school, 'current', 'Remote orders', new Set())).toEqual([]);
    expect(tablesToExport(school, 'chosen', 'Marks', new Set())).toEqual([]);
  });
});

describe('the free limit', () => {
  it('is 1,000 rows of each table', () => {
    expect(FREE_ROWS_PER_TABLE).toBe(1000);
  });

  it('lets a table of exactly 1,000 rows through and stops one of 1,001', () => {
    expect(tablesOverLimit([table('Just fits', 1000)])).toEqual([]);
    expect(names(tablesOverLimit([table('One too many', 1001)]))).toEqual(['One too many']);
  });

  it('names the tables an export would cut short, largest first', () => {
    expect(names(tablesOverLimit(school))).toEqual(['Fees', 'Marks', 'Students']);
  });

  it('writes the first 1,000 rows of each table and every row of a shorter one', () => {
    const limited = planExport('school.accdb', school, 'xlsx', FREE_ROWS_PER_TABLE);
    const whole = planExport('school.accdb', school, 'xlsx');

    expect(limited.tableRows).toEqual([12, 1000, 1000, 1000]);
    expect(limited.rows).toBe(3012);
    expect(whole.tableRows).toEqual([12, 48_210, 3_300, 1_204]);
    expect(whole.rows).toBe(52_726);
  });

  it('passes the limit on to the worker only when there is one', () => {
    expect(planExport('school.accdb', [fees], 'csv', FREE_ROWS_PER_TABLE).request).toEqual({
      tables: ['Fees'],
      format: 'csv',
      rowLimit: 1000,
    });
    expect(planExport('school.accdb', [fees, classes], 'xlsx').request).toEqual({
      tables: ['Fees', 'Classes'],
      format: 'xlsx',
    });
  });

  it('says how large the tables over the limit are', () => {
    expect(limitFacts([fees])).toBe(
      'Fees has 48,210 rows. Without a licence an export stops at 1,000 rows per table.',
    );
    expect(limitFacts([fees, marks])).toBe(
      'Fees has 48,210 rows and Marks has 3,300. Without a licence an export stops at 1,000 rows per table.',
    );
    expect(limitFacts(tablesOverLimit(school))).toBe(
      'Fees has 48,210 rows, and 2 other tables have more than 1,000. Without a licence an export stops at 1,000 rows per table.',
    );
  });
});

describe('rowsWritten', () => {
  // The engine reports the table it has reached and the rows of that table written so far.
  const at = (tableIndex: number, rows: number) => ({ tableIndex, rows });

  it('adds the tables already written to the rows of the one under way', () => {
    const plan = planExport('school.accdb', school, 'csv');

    expect(rowsWritten(plan, at(0, 0))).toBe(0);
    expect(rowsWritten(plan, at(0, 12))).toBe(12);
    expect(rowsWritten(plan, at(1, 4000))).toBe(12 + 4000);
    expect(rowsWritten(plan, at(3, 1204))).toBe(plan.rows);
  });

  it('counts a table cut at the free limit as far as it is written', () => {
    const plan = planExport('school.accdb', school, 'csv', FREE_ROWS_PER_TABLE);

    expect(rowsWritten(plan, at(2, 500))).toBe(12 + 1000 + 500);
    expect(rowsWritten(plan, at(3, 1000))).toBe(plan.rows);
  });
});

describe('the name of a download', () => {
  it('is the table for one table and the database for several', () => {
    expect(planExport('records.mdb', [students], 'xlsx').fileName).toBe('Students.xlsx');
    expect(planExport('records.mdb', [students], 'csv').fileName).toBe('Students.csv');
    expect(planExport('records.mdb', school, 'xlsx').fileName).toBe('records.xlsx');
  });

  it('is a ZIP when several tables are exported as CSV', () => {
    expect(planExport('records.mdb', school, 'csv').fileName).toBe('records.zip');
  });

  it('says when the export was cut at the free limit', () => {
    expect(planExport('records.mdb', [fees], 'xlsx', 1000).fileName).toBe('Fees (first 1,000 rows).xlsx');
    expect(planExport('records.mdb', school, 'xlsx', 1000).fileName).toBe('records (first 1,000 rows per table).xlsx');
    expect(planExport('records.mdb', school, 'csv', 1000).fileName).toBe('records (first 1,000 rows per table).zip');
  });

  it('keeps a database name that has dots in it, and one that has no extension', () => {
    expect(planExport('school.2024.backup.accdb', school, 'xlsx').fileName).toBe('school.2024.backup.xlsx');
    expect(planExport('records', school, 'xlsx').fileName).toBe('records.xlsx');
  });

  it('replaces what a file name cannot hold in a table name', () => {
    expect(planExport('records.mdb', [table('Fees/Dues: 2024?', 2)], 'csv').fileName).toBe('Fees_Dues_ 2024_.csv');
    expect(planExport('records.mdb', [table('CON', 2)], 'xlsx').fileName).toBe('_CON.xlsx');
  });
});

describe('what the buttons say', () => {
  it('names the file for one table and counts the tables for several', () => {
    expect(downloadLabel(planExport('records.mdb', [students], 'xlsx'))).toBe('Download Students.xlsx');
    expect(downloadLabel(planExport('records.mdb', [students], 'csv'))).toBe('Download Students.csv');
    expect(downloadLabel(planExport('records.mdb', school, 'xlsx'))).toBe('Download 4 tables as Excel');
    expect(downloadLabel(planExport('records.mdb', school, 'csv'))).toBe('Download 4 tables as CSV');
  });

  it('says how many rows a download cut at the free limit holds', () => {
    expect(limitedDownloadLabel(1)).toBe('Download the first 1,000 rows');
    expect(limitedDownloadLabel(4)).toBe('Download the first 1,000 rows of each table');
  });
});
