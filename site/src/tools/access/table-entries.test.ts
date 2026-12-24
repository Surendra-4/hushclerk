import type { DatabaseInfo, TableInfo } from '@odt/access';
import { describe, expect, it } from 'vitest';
import { entryAfterKey, filterEntries, tableEntries } from './table-entries';
import type { TableEntry } from './table-entries';

const table = (name: string): TableInfo => ({ name, rowCount: 3, columns: [] });

const school: DatabaseInfo = {
  id: 1,
  format: 'Access 2007 or later (.accdb)',
  tables: [table('Attendance'), table('Fees 2'), table('Fees 10'), table('students')],
  linkedTables: [{ name: 'Remote orders', source: 'C:\\Data\\backend.accdb' }],
  unreadableTables: ['Old marks'],
  incompleteTables: ['Fees 10'],
};

const names = (entries: readonly TableEntry[]): string[] => entries.map((entry) => entry.name);

describe('tableEntries', () => {
  it('lists local, linked and damaged tables together by name', () => {
    const entries = tableEntries(school);

    expect(names(entries)).toEqual(['Attendance', 'Fees 2', 'Fees 10', 'Old marks', 'Remote orders', 'students']);
    expect(entries.map((entry) => entry.kind)).toEqual(['table', 'table', 'table', 'unreadable', 'linked', 'table']);
  });

  it('marks the tables that have lost rows', () => {
    const incomplete = tableEntries(school).flatMap((entry) => (entry.kind === 'table' && entry.incomplete ? [entry.name] : []));

    expect(incomplete).toEqual(['Fees 10']);
  });

  it('keeps what a linked table says about where its rows are', () => {
    expect(tableEntries(school).find((entry) => entry.kind === 'linked')).toEqual({
      kind: 'linked',
      name: 'Remote orders',
      source: 'C:\\Data\\backend.accdb',
    });
  });
});

describe('filterEntries', () => {
  const entries = tableEntries(school);

  it('keeps the tables whose name holds what was typed, whatever its capitals', () => {
    expect(names(filterEntries(entries, 'fee'))).toEqual(['Fees 2', 'Fees 10']);
    expect(names(filterEntries(entries, 'STUD'))).toEqual(['students']);
    expect(names(filterEntries(entries, ' orders '))).toEqual(['Remote orders']);
  });

  it('keeps every table while nothing is typed, and none when nothing matches', () => {
    expect(filterEntries(entries, '')).toEqual(entries);
    expect(filterEntries(entries, '   ')).toEqual(entries);
    expect(filterEntries(entries, 'payroll')).toEqual([]);
  });
});

describe('entryAfterKey', () => {
  const entries = tableEntries(school);

  it('moves one table down or up, and stops at the ends', () => {
    expect(entryAfterKey(entries, 'Fees 2', 'ArrowDown')).toBe('Fees 10');
    expect(entryAfterKey(entries, 'Fees 2', 'ArrowUp')).toBe('Attendance');
    expect(entryAfterKey(entries, 'Attendance', 'ArrowUp')).toBe('Attendance');
    expect(entryAfterKey(entries, 'students', 'ArrowDown')).toBe('students');
  });

  it('goes to the first and the last table with Home and End', () => {
    expect(entryAfterKey(entries, 'Fees 10', 'Home')).toBe('Attendance');
    expect(entryAfterKey(entries, 'Fees 10', 'End')).toBe('students');
  });

  it('starts at the first table shown when the current one is hidden by the filter', () => {
    const shown = filterEntries(entries, 'fee');

    expect(entryAfterKey(shown, 'Attendance', 'ArrowDown')).toBe('Fees 2');
    expect(entryAfterKey(shown, 'Attendance', 'ArrowUp')).toBe('Fees 2');
    expect(entryAfterKey(shown, undefined, 'ArrowDown')).toBe('Fees 2');
  });

  it('leaves other keys alone, and has nowhere to go in an empty list', () => {
    expect(entryAfterKey(entries, 'Fees 2', 'Enter')).toBeUndefined();
    expect(entryAfterKey(entries, 'Fees 2', 'a')).toBeUndefined();
    expect(entryAfterKey([], undefined, 'ArrowDown')).toBeUndefined();
    expect(entryAfterKey([], undefined, 'End')).toBeUndefined();
  });
});
