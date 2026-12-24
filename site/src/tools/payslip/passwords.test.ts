import type { EmployeeList } from '@odt/payslip/plan';
import { describe, expect, it } from 'vitest';
import { DATE_FORMS, firstDated, isDate, maskPassword, passwordOf, withPasswords } from './passwords';

describe('a date used as a password', () => {
  it('is written the way the visitor chose, whatever the sheet showed', () => {
    expect(DATE_FORMS.map((form) => passwordOf('1990-05-14', form))).toEqual([
      '14051990',
      '14-05-1990',
      '14/05/1990',
      '1990-05-14',
    ]);
  });

  it('loses the time of day a date cell may carry', () => {
    expect(passwordOf('1990-05-14 09:30:00', 'DDMMYYYY')).toBe('14051990');
  });

  it('is told from text that someone typed', () => {
    expect(['1990-05-14', ' 2001-12-31 ', '1990-05-14 09:30:00'].map(isDate)).toEqual([true, true, true]);
    expect(['14/05/1990', '14051990', 'DXHLX6186J', '1990-5-14', '', '1990-05-14x'].map(isDate)).toEqual(
      Array.from({ length: 6 }, () => false),
    );
  });
});

describe('a password that is not a date', () => {
  it('is used as it stands, without the spaces around it', () => {
    expect(passwordOf(' DXHLX6186J ', 'DDMMYYYY')).toBe('DXHLX6186J');
    expect(passwordOf('14/05/1990', 'DDMMYYYY')).toBe('14/05/1990');
    expect(passwordOf('', 'DDMMYYYY')).toBe('');
  });
});

describe('a password shown on screen', () => {
  it('keeps its length and its first two characters', () => {
    expect(maskPassword('DXHLX6186J')).toBe('DX••••••••');
    expect(maskPassword('14051990')).toBe('14••••••');
  });

  it('shows nothing of a short one', () => {
    expect(maskPassword('12345')).toBe('•••••');
    expect(maskPassword('')).toBe('');
  });

  it('counts characters, not code units', () => {
    expect(maskPassword('पासवर्ड😀12')).toBe('पा••••••••');
  });
});

describe('the list handed to the engine for locking', () => {
  const list: EmployeeList = {
    headers: ['ID', 'Name', 'Born'],
    rows: [['EMP001', 'Ramesh Kumar', '1990-05-14'], ['EMP002', 'Anil Sharma', 'anil@1990'], ['EMP003'], []],
    idColumn: 0,
    nameColumn: 1,
  };

  it('holds each date as its employee will type it, and leaves everything else alone', () => {
    const written = withPasswords(list, 2, 'DD/MM/YYYY');

    expect(written.rows).toEqual([['EMP001', 'Ramesh Kumar', '14/05/1990'], ['EMP002', 'Anil Sharma', 'anil@1990'], ['EMP003'], []]);
    expect(written).toMatchObject({ headers: list.headers, idColumn: 0, nameColumn: 1 });
    expect(list.rows[0][2]).toBe('1990-05-14');
  });

  it('names the first employee whose password is a date', () => {
    expect(firstDated(list, 2, [1, 0, 2])).toBe(0);
    expect(firstDated(list, 1, [0, 1, 2])).toBeUndefined();
  });
});
