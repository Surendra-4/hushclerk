import type { PayslipFile } from '@odt/payslip';
import { describe, expect, it } from 'vitest';
import {
  leftOutSentence,
  listFailure,
  pdfFailure,
  progressCount,
  scanProblem,
  unusablePasswordSentence,
  writtenSentence,
  zipName,
} from './words';

const files = (locked: number, open: number): PayslipFile[] =>
  Array.from({ length: locked + open }, (_, employee) => ({
    employee,
    fileName: `${employee}.pdf`,
    pages: [employee],
    protected: employee < locked,
  }));

describe('counts in sentences', () => {
  it('say how far a count has got', () => {
    expect(progressCount(120, 300, 'payslip')).toBe('120 of 300 payslips');
  });
});

describe('what a finished split wrote', () => {
  it('says how many payslips there are and how many of them are locked', () => {
    expect(writtenSentence(files(298, 2), true)).toBe(
      'It holds 300 payslips, 298 of them locked, and a summary sheet that lists them.',
    );
    expect(writtenSentence(files(300, 0), true)).toBe('It holds 300 payslips, all locked, and a summary sheet that lists them.');
    expect(writtenSentence(files(1, 0), true)).toBe('It holds 1 payslip, locked, and a summary sheet that lists it.');
    expect(writtenSentence(files(0, 1), false)).toBe('It holds 1 payslip and a summary sheet that lists it.');
  });

  it('says so when locked files were asked for and none is', () => {
    expect(writtenSentence(files(0, 12), true)).toBe('It holds 12 payslips, not locked, and a summary sheet that lists them.');
  });

  it('names whose payslips were left out', () => {
    expect(leftOutSentence(['Lakshmi (EMP003)'])).toBe(
      '1 payslip was left out: the list has no password that can be used for Lakshmi (EMP003), so no file was written for this employee.',
    );
    expect(leftOutSentence(['A', 'B', 'C', 'D', 'E'])).toMatch(/^5 payslips were left out: .* for A, B, C and 2 more, /);
  });
});

describe('the name of the download', () => {
  it('carries the pay period, made safe for a file name', () => {
    expect(zipName('Nov2026')).toBe('payslips_Nov2026.zip');
    expect(zipName(' November 2026 ')).toBe('payslips_November_2026.zip');
    expect(zipName('11/2026')).toBe('payslips_11_2026.zip');
    expect(zipName('नवंबर 2026')).toBe('payslips_नवंबर_2026.zip');
  });

  it('does without a period that is empty', () => {
    expect(zipName('')).toBe('payslips.zip');
    expect(zipName(' / ')).toBe('payslips.zip');
  });
});

describe('what went wrong, in words', () => {
  const failure = (code: string): Error => Object.assign(new Error('from the worker'), { code });

  it('names the PDF that cannot be used and says what to do', () => {
    expect(pdfFailure(failure('password-protected'), 'pay.pdf').message).toBe('pay.pdf is protected with a password.');
    expect(pdfFailure(failure('damaged'), 'pay.pdf').message).toBe('pay.pdf is damaged and cannot be read.');
    expect(pdfFailure(failure('not-pdf'), 'letter.pdf').message).toBe('letter.pdf is not a PDF.');
    expect(pdfFailure(new Error('gone'), 'pay.pdf').message).toBe('pay.pdf could not be read from your computer.');
    expect(pdfFailure(failure('worker-crashed'), 'pay.pdf').message).toBe('The tool could not start.');
  });

  it('names the list that cannot be used and says what to do', () => {
    expect(listFailure(failure('encrypted'), 'staff.xlsx').message).toBe('staff.xlsx is protected with a password.');
    expect(listFailure(failure('unsupported-format'), 'staff.xls')).toEqual({
      message: 'staff.xls cannot be read as a list.',
      advice: 'Save the list as an Excel workbook (.xlsx) or a CSV file and add that.',
    });
    expect(listFailure(failure('corrupt'), 'staff.xlsx').message).toBe('staff.xlsx is damaged and cannot be read.');
    expect(listFailure('no error at all', 'staff.csv').message).toBe('staff.csv could not be read from your computer.');
  });

  it('tells a scan from a PDF with a few scanned pages', () => {
    expect(scanProblem('scan.pdf', 12, 12).message).toBe('scan.pdf is a scan.');
    expect(scanProblem('pay.pdf', 1, 16)).toEqual({
      message: '1 page of 16 cannot be read.',
      advice: 'It is a picture of text, as a scanned page is. You place it yourself when you check the split.',
    });
    expect(scanProblem('pay.pdf', 3, 1200).message).toBe('3 pages of 1,200 cannot be read.');
  });

  it('says why a password cannot be used without saying the password', () => {
    expect(unusablePasswordSentence('Ramesh Kumar', 'characters')).toBe(
      'The password for Ramesh Kumar has characters that some PDF readers cannot read. Use letters, digits and common symbols only.',
    );
    expect(unusablePasswordSentence('Ramesh Kumar', 'too-long')).toMatch(/is longer than 127 characters/);
  });
});
