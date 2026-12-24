import { describe, expect, it } from 'vitest';
import { safeFileName, withoutExtension } from './file-names';

describe('safeFileName', () => {
  it('leaves an ordinary name alone, in any script', () => {
    expect(safeFileName('Students')).toBe('Students');
    expect(safeFileName('Fees & Dues 2024-25')).toBe('Fees & Dues 2024-25');
    expect(safeFileName('学生姓名')).toBe('学生姓名');
  });

  it('replaces the characters Windows refuses in a file name', () => {
    expect(safeFileName('a<b>c:d"e/f\\g|h?i*j')).toBe('a_b_c_d_e_f_g_h_i_j');
    expect(safeFileName('tab\there')).toBe('tab_here');
  });

  it('drops the dots and spaces Windows would drop from the end', () => {
    expect(safeFileName('Totals. . ')).toBe('Totals');
  });

  it('never gives an empty name or the name of a Windows device', () => {
    expect(safeFileName('')).toBe('_');
    expect(safeFileName('...')).toBe('_');
    expect(safeFileName('nul')).toBe('_nul');
    expect(safeFileName('COM1')).toBe('_COM1');
    expect(safeFileName('Contacts')).toBe('Contacts');
  });

  it('cuts a name too long for a file system', () => {
    expect(safeFileName('x'.repeat(300))).toHaveLength(120);
  });
});

describe('withoutExtension', () => {
  it('takes off the last extension only', () => {
    expect(withoutExtension('records.mdb')).toBe('records');
    expect(withoutExtension('school.2024.accdb')).toBe('school.2024');
  });

  it('leaves a name without one, and a name that is nothing else, as it is', () => {
    expect(withoutExtension('records')).toBe('records');
    expect(withoutExtension('.accdb')).toBe('.accdb');
  });
});
