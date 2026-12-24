import { describe, expect, it } from 'vitest';
import { columnLetter, employeeLabel, employeeRows, guessColumns, listTable, looksLikeHeader } from './columns';

describe('guessing the columns from the headings', () => {
  it.each([
    [['Name', 'ID', 'Password'], { name: 0, id: 1, password: 2 }],
    [['Employee ID', 'Name', 'PAN', 'Department'], { name: 1, id: 0, password: 2 }],
    [['Sr No', 'Emp Code', 'Employee Name', 'Father Name', 'DOB', 'Email ID'], { name: 2, id: 1, password: 4 }],
    [['EMP. ID', 'NAME OF EMPLOYEE', 'D.O.B.'], { name: 1, id: 0, password: 2 }],
    [['EmpID', 'Emp_Name', 'PAN No.'], { name: 1, id: 0, password: 2 }],
    [['Employee No.', 'Employee’s Name', 'Date of Birth'], { name: 1, id: 0, password: 2 }],
    [['Staff Number', 'Full Name', 'PDF Password'], { name: 1, id: 0, password: 2 }],
    [['Employee', 'Code', 'Pwd'], { name: 0, id: 1, password: 2 }],
  ])('%j', (headers, expected) => {
    expect(guessColumns(headers)).toEqual(expected);
  });

  it('takes the surer heading where two columns could be the same thing', () => {
    expect(guessColumns(['DOB', 'PAN', 'Password']).password).toBe(2);
    expect(guessColumns(['DOB', 'PAN']).password).toBe(1);
    expect(guessColumns(['Name', 'Employee Name']).name).toBe(1);
    expect(guessColumns(['Code', 'Employee Code']).id).toBe(1);
  });

  it('takes the first of two columns with equally sure headings', () => {
    expect(guessColumns(['Emp ID', 'Staff ID']).id).toBe(0);
  });

  it('leaves alone columns that only share a word with what it looks for', () => {
    const others = ['Sr No', 'Email ID', 'Bank Name', 'Father’s Name', 'PF No.', 'Account No', 'UAN', 'First Name', 'Panel'];
    expect(guessColumns(others)).toEqual({ name: undefined, id: undefined, password: undefined });
  });
});

describe('telling a header row from an employee', () => {
  it('knows a row of headings it recognises, digits or not', () => {
    expect(looksLikeHeader(['Emp Code', 'Bonus 2026'])).toBe(true);
  });

  it('takes a first row with a digit in it for an employee', () => {
    expect(looksLikeHeader(['EMP001', 'Ramesh Kumar', 'DXHLX6186J'])).toBe(false);
    expect(looksLikeHeader(['Ramesh Kumar', '1990-05-14'])).toBe(false);
  });

  it('takes a first row of unfamiliar words for headings', () => {
    expect(looksLikeHeader(['Mitarbeiter', 'Kennwort'])).toBe(true);
    expect(looksLikeHeader([])).toBe(true);
  });
});

describe('cutting a sheet into headings and rows', () => {
  const sheet = [['Emp Code', '', 'PAN'], ['EMP001', 'Ramesh Kumar', 'DXHLX6186J', 'Stores'], [], ['EMP002']];

  it('takes the headings from the first row and names a column without one by its letter', () => {
    expect(listTable(sheet, true)).toEqual({
      headers: ['Emp Code', 'Column B', 'PAN', 'Column D'],
      rows: sheet.slice(1),
    });
  });

  it('names every column by its letter when the sheet has no header row', () => {
    expect(listTable(sheet, false)).toEqual({ headers: ['Column A', 'Column B', 'Column C', 'Column D'], rows: sheet });
  });

  it('letters columns as a spreadsheet does', () => {
    expect([0, 25, 26, 27, 701, 702].map(columnLetter)).toEqual(['A', 'Z', 'AA', 'AB', 'ZZ', 'AAA']);
  });
});

describe('the employees of a list', () => {
  const table = listTable(
    [['ID', 'Name'], ['EMP001', 'Ramesh Kumar'], [], ['', '  '], ['EMP004'], ['', 'Lakshmi'], ['  EMP006 ', ' Anil Kumar ']],
    true,
  );
  const both = { id: 0, name: 1 };

  it('are the rows with a name or an ID, however short the row', () => {
    expect(employeeRows(table, both)).toEqual([0, 3, 4, 5]);
    expect(employeeRows(table, { id: 0, name: undefined })).toEqual([0, 3, 5]);
    expect(employeeRows(table, { id: undefined, name: 1 })).toEqual([0, 4, 5]);
  });

  it('are called by name and ID, or by whichever the list has', () => {
    expect(employeeLabel(table, both, 5)).toBe('Anil Kumar (EMP006)');
    expect(employeeLabel(table, both, 3)).toBe('EMP004');
    expect(employeeLabel(table, both, 4)).toBe('Lakshmi');
    expect(employeeLabel(table, { id: undefined, name: 1 }, 0)).toBe('Ramesh Kumar');
    expect(employeeLabel(table, both, 1)).toBe('row 2');
  });
});
