import { protectPdf } from '@odt/pdf-protect';
import type { PdfEncryption } from '@odt/pdf-protect';
import { describe, expect, it } from 'vitest';
import { checkPasswords } from '../src/index';
import type { EmployeeList } from '../src/index';
import { pdfOfPages } from './support';

const withPasswords = (passwords: (string | undefined)[]): EmployeeList => ({
  headers: ['ID', 'Password'],
  rows: passwords.map((password, row) => (password === undefined ? [`EMP${row}`] : [`EMP${row}`, password])),
  idColumn: 0,
});

describe('checking the passwords of a list before building', () => {
  it('tells the employees without a password from those whose password cannot be used, and says why', () => {
    const list = withPasswords([
      'ABCDE1234F',
      '',
      'José1990',
      '17/05/1990',
      undefined,
      'x'.repeat(128),
      'two words',
      '   ',
      'पासवर्ड'.repeat(40),
    ]);

    expect(checkPasswords(list, { passwordColumn: 1, encryption: 'aes-256' })).toEqual({
      missing: [1, 4, 7],
      unusable: [2, 5, 8],
      reasons: { 1: 'missing', 2: 'characters', 4: 'missing', 5: 'too-long', 7: 'missing', 8: 'characters' },
    });
  });

  it('refuses what readers do not all read alike: other scripts, accents, and white space other than a space', () => {
    const refused = ['Zoë', 'naïve', 'ｆｕｌｌwidth', 'tab\there', 'no\u00a0break', 'two\nlines', 'smart’quote', '🙂', 'del\u007f'];
    const accepted = ['ABCPK1234F', '17051990', '17-May-1990', 'a b c', '~!@#$%^&*()_+-={}[]|\\:";\'<>?,./`'];

    const check = checkPasswords(withPasswords([...refused, ...accepted]), { passwordColumn: 1, encryption: 'aes-128' });

    expect(check.missing).toEqual([]);
    expect(check.unusable).toEqual(refused.map((_, employee) => employee));
    expect(Object.values(check.reasons)).toEqual(refused.map(() => 'characters'));
  });

  it('allows 127 characters under AES-256, and any length under AES-128', () => {
    const list = withPasswords(['x'.repeat(127), 'x'.repeat(128), 'x'.repeat(500)]);

    expect(checkPasswords(list, { passwordColumn: 1, encryption: 'aes-256' })).toEqual({
      missing: [],
      unusable: [1, 2],
      reasons: { 1: 'too-long', 2: 'too-long' },
    });
    expect(checkPasswords(list, { passwordColumn: 1, encryption: 'aes-128' })).toEqual({
      missing: [],
      unusable: [],
      reasons: {},
    });
  });

  it('takes a cell without the white space around it, and keeps the spaces inside', () => {
    const list = withPasswords(['  ABCDE1234F ', 'ABCDE1234F\t', '\u00a0ABCDE1234F\u00a0', 'AB CD', 'AB\u00a0CD', ' \t ']);

    expect(checkPasswords(list, { passwordColumn: 1, encryption: 'aes-256' })).toEqual({
      missing: [5],
      unusable: [4],
      reasons: { 4: 'characters', 5: 'missing' },
    });
  });

  it('says the same of an employee whether or not their payslip is to be left unlocked', () => {
    const list = withPasswords(['', 'José1990', 'fine']);

    expect(checkPasswords(list, { passwordColumn: 1, encryption: 'aes-256', leaveUnlocked: [0, 1, 2] })).toEqual({
      missing: [0],
      unusable: [1],
      reasons: { 0: 'missing', 1: 'characters' },
    });
  });

  it('passes over rows that are not employees', () => {
    const list: EmployeeList = {
      headers: ['ID', 'Name', 'Password'],
      rows: [['EMP1', 'Ramesh Kumar', 'secret'], ['', '', ''], [], ['', 'Anil Sharma', ''], ['', '', 'orphan’s']],
      idColumn: 0,
      nameColumn: 1,
    };

    expect(checkPasswords(list, { passwordColumn: 2, encryption: 'aes-256' })).toEqual({
      missing: [3],
      unusable: [],
      reasons: { 3: 'missing' },
    });
  });

  it('rejects a password column that is not a column, and a list that names no employees', () => {
    const list = withPasswords(['secret']);

    expect(() => checkPasswords(list, { passwordColumn: -1, encryption: 'aes-256' })).toThrow(
      expect.objectContaining({ name: 'PayslipError', code: 'invalid-list' }),
    );
    expect(() =>
      checkPasswords({ headers: ['Password'], rows: [['secret']] }, { passwordColumn: 0, encryption: 'aes-256' }),
    ).toThrow(expect.objectContaining({ code: 'invalid-list' }));
  });

  it('agrees with the lock itself about every password', async () => {
    const pdf = new Uint8Array(await (await pdfOfPages([['Payslip']])).arrayBuffer());
    const passwords = [
      'ABCPK1234F',
      '17/05/1990',
      'with space',
      '~`!@#$%^&*()-_=+[]{}|\\;:\'",.<>/?',
      'José1990',
      'Zoë',
      'पासवर्ड',
      'tab\there',
      'no\u00a0break',
      'two\nlines',
      'smart’quote',
      '🙂',
      'del\u007f',
      'x'.repeat(32),
      'x'.repeat(33),
      'x'.repeat(127),
      'x'.repeat(128),
    ];

    for (const encryption of ['aes-256', 'aes-128'] satisfies PdfEncryption[]) {
      const refusedByLock: number[] = [];
      for (const [row, userPassword] of passwords.entries()) {
        const failure: unknown = await protectPdf(pdf.slice(), { userPassword, encryption }).then(
          () => undefined,
          (error: unknown) => error,
        );
        if (failure !== undefined) {
          expect(failure).toMatchObject({ code: 'unsupported-password' });
          refusedByLock.push(row);
        }
      }

      const check = checkPasswords(withPasswords(passwords), { passwordColumn: 1, encryption });
      expect(check.missing).toEqual([]);
      expect(check.unusable).toEqual(refusedByLock);
    }
  }, 120_000);
});
