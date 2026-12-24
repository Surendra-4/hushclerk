import type { PayslipFile } from '@odt/payslip';
import { describe, expect, it } from 'vitest';
import {
  listed,
  listFailure,
  pdfFailure,
  progressCount,
  scannedSentence,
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

describe('counts and lists in sentences', () => {
  it('say how far a count has got', () => {
    expect(progressCount(120, 300, 'payslip')).toBe('120 of 300 payslips');
  });

  it('name up to three people and count the rest', () => {
    expect(listed([])).toBe('');
    expect(listed(['A'])).toBe('A');
    expect(listed(['A', 'B'])).toBe('A and B');
    expect(listed(['A', 'B', 'C'])).toBe('A, B and C');
    expect(listed(['A', 'B', 'C', 'D', 'E'])).toBe('A, B, C and 2 more');
  });
});

describe('what a finished split wrote', () => {
  it('says how many payslips there are and how many of them are locked', () => {
    expect(writtenSentence(files(298, 2), true)).toBe('300 payslips, 298 locked');
    expect(writtenSentence(files(300, 0), true)).toBe('300 payslips, all locked');
    expect(writtenSentence(files(0, 1), false)).toBe('1 payslip');
  });

  it('says so when locked files were asked for and none is', () => {
    expect(writtenSentence(files(0, 12), true)).toBe('12 payslips, not locked');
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

  it('says why a PDF cannot be used and what to do', () => {
    expect(pdfFailure(failure('password-protected'))).toMatch(/^This PDF is protected with a password/);
    expect(pdfFailure(failure('damaged'))).toMatch(/^This PDF is damaged/);
    expect(pdfFailure(failure('not-pdf'))).toMatch(/^This file is not a PDF/);
    expect(pdfFailure(new Error('gone'))).toMatch(/^This file could not be read/);
    expect(pdfFailure(failure('worker-crashed'))).toMatch(/^The tool could not start/);
  });

  it('says why a list cannot be used and what to do', () => {
    expect(listFailure(failure('encrypted'))).toMatch(/^This workbook is protected with a password/);
    expect(listFailure(failure('unsupported-format'))).toMatch(/Save the list as an Excel workbook/);
    expect(listFailure(failure('corrupt'))).toMatch(/^This workbook is damaged/);
    expect(listFailure('no error at all')).toMatch(/^This file could not be read/);
  });

  it('tells a scan from a PDF with a few scanned pages', () => {
    expect(scannedSentence(12, 12)).toMatch(/^This PDF is a scan: its pages are pictures of text/);
    expect(scannedSentence(1, 16)).toBe(
      '1 page of 16 is a picture of text, as a scanned page is, and cannot be read. You place such a page yourself when you check the split.',
    );
    expect(scannedSentence(3, 1200)).toMatch(/^3 pages of 1,200 are pictures of text/);
  });

  it('says why a password cannot be used without saying the password', () => {
    expect(unusablePasswordSentence('Ramesh Kumar', 'characters')).toBe(
      'The password for Ramesh Kumar has characters that some PDF readers cannot read. Use letters, digits and common symbols only.',
    );
    expect(unusablePasswordSentence('Ramesh Kumar', 'too-long')).toMatch(/is longer than 127 characters/);
  });
});
