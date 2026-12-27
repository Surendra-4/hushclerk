import type { PayslipFile } from '@odt/payslip';
import { describe, expect, it } from 'vitest';
import {
  copiesProblem,
  faultyPdfs,
  leftOutSentence,
  listFailure,
  listFailureFirst,
  listKept,
  listNotRead,
  listSentence,
  notSplit,
  otherPeriodsGone,
  pagesByFile,
  pdfFault,
  pdfProblem,
  periodsProblem,
  progressCount,
  readSentence,
  scannedPages,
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
  it('say what was read, for who does not see it', () => {
    expect(readSentence('payroll.pdf', 1, 1)).toBe('payroll.pdf was read: 1 page.');
    expect(readSentence('4 PDFs', 4, 1207)).toBe('4 PDFs were read: 1,207 pages.');
  });

  it('say who was read from the list, and which rows are nobody', () => {
    expect(listSentence(1, 0, 6)).toBe('1 employee read from this list.');
    expect(listSentence(5, 1, 6)).toBe('5 employees read from this list. 1 row has neither a name nor an ID and is left out.');
    expect(listSentence(50, 0, 6)).toBe('50 employees read from this list. The first 6 are shown.');
    // Among the rows shown may be one that is no employee.
    expect(listSentence(50, 2, 6)).toBe(
      '50 employees read from this list. 2 rows have neither a name nor an ID and are left out. The first 6 rows are shown.',
    );
    expect(listSentence(0, 9, 6)).toBe('No employee was read: the chosen columns are empty in every row.');
  });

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
    const said = (error: Error, name: string): string => pdfProblem(pdfFault(error), [name]).message;

    expect(said(failure('password-protected'), 'pay.pdf')).toBe('pay.pdf is protected with a password.');
    expect(said(failure('damaged'), 'pay.pdf')).toBe('pay.pdf is damaged and cannot be read.');
    expect(said(failure('unsupported'), 'pay.pdf')).toBe('pay.pdf cannot be split safely.');
    expect(said(failure('not-pdf'), 'letter.pdf')).toBe('letter.pdf is not a PDF.');
    expect(said(new Error('gone'), 'pay.pdf')).toBe('pay.pdf could not be read from your computer.');
    expect(said(failure('worker-crashed'), 'pay.pdf')).toBe('The tool could not start.');
    expect(pdfProblem('scan', ['scan.pdf']).message).toBe('scan.pdf is a scan.');
    expect(pdfProblem('no-pages', ['none.pdf']).message).toBe('none.pdf has no pages.');
    expect(pdfProblem('empty', ['none.pdf']).message).toBe('none.pdf is empty.');
    expect(pdfProblem('empty', ['a.pdf', 'b.pdf'])).toEqual({
      message: 'a.pdf and b.pdf are empty.',
      advice: 'There is nothing in them to read. If they were downloaded or copied, check that the copies finished.',
    });
  });

  it('says which PDF stopped a split', () => {
    expect(pdfProblem(pdfFault('changed-file'), ['Anil.pdf'])).toEqual({
      message: 'Anil.pdf was changed, moved or deleted after it was added.',
      advice: 'Add it again, then find the payslips again.',
    });
    expect(pdfProblem('changed-file', ['Anil.pdf', 'Bina.pdf'])).toEqual({
      message: 'Anil.pdf and Bina.pdf were changed, moved or deleted after they were added.',
      advice: 'Add them again, then find the payslips again.',
    });
    expect(notSplit('Anil.pdf').message).toBe('Anil.pdf could not be split.');
  });

  it('says beside a PDF that cannot be used that the job goes on, where it does', () => {
    const advice = (used: number): string => faultyPdfs('damaged', ['a.pdf'], used).advice;

    expect(advice(0)).toBe('Export it from your payroll software again and add the new file.');
    expect(advice(1)).toMatch(/ The job goes on with the one PDF that can be used\.$/);
    expect(advice(12)).toMatch(/ The job goes on with the 12 PDFs that can be used\.$/);
  });

  it('does not take every other file for a payslip, where the job goes on without it', () => {
    const advice = (names: string[], used: number): string => faultyPdfs('not-pdf', names, used).advice;

    expect(advice(['a.txt'], 0)).toBe('Add the PDF that holds the payslips.');
    expect(advice(['a.txt'], 1)).toBe('If it should hold payslips, export it again as a PDF and add that. The job goes on with the one PDF that can be used.');
    expect(advice(['a.txt', 'b.txt'], 2)).toBe(
      'If they should hold payslips, export them again as PDFs and add those. The job goes on with the 2 PDFs that can be used.',
    );
  });

  it('says it once of PDFs that have the same fault', () => {
    const names = ['a.pdf', 'b.pdf', 'c.pdf', 'd.pdf', 'e.pdf'];

    expect(pdfProblem('password-protected', names)).toEqual({
      message: 'a.pdf, b.pdf, c.pdf and 2 more are protected with a password.',
      advice: 'They cannot be read like that. Open each one, save a copy without the password and add that copy.',
    });
    expect(pdfProblem('damaged', names.slice(0, 2))).toEqual({
      message: 'a.pdf and b.pdf are damaged and cannot be read.',
      advice: 'Export them from your payroll software again and add the new files.',
    });
    expect(pdfProblem('scan', names.slice(0, 2)).message).toBe('a.pdf and b.pdf are scans.');
    expect(pdfProblem('not-pdf', names.slice(0, 2)).message).toBe('a.pdf and b.pdf are not PDFs.');
    expect(pdfProblem('unreadable', names.slice(0, 2)).message).toBe('a.pdf and 1 more could not be read from your computer.');
  });

  it('names the PDFs that are there twice', () => {
    expect(copiesProblem([{ name: 'a (1).pdf', of: 'a.pdf' }])).toEqual({
      message: 'a (1).pdf is a copy of a.pdf.',
      advice: 'It holds the same payslips as a.pdf, so they are used once.',
    });
    const again = (...names: string[]): string => copiesProblem(names.map((name) => ({ name, of: name }))).message;
    expect(again('a.pdf', 'a.pdf')).toBe('a.pdf was added more than once.');
    expect(again('a.pdf', 'b.pdf')).toBe('2 PDFs were added more than once: a.pdf and b.pdf.');
    expect(copiesProblem(['a', 'b', 'c', 'd', 'e'].map((name) => ({ name, of: 'x' }))).message).toBe(
      '5 PDFs are copies of others here: a, b, c and 2 more.',
    );
  });

  it('says how many files went with the pay periods that were not kept', () => {
    expect(otherPeriodsGone(1)).toBe(
      '1 file for another pay period was taken out of this job. Add it again when you split that period.',
    );
    expect(otherPeriodsGone(5)).toBe(
      '5 files for other pay periods were taken out of this job. Add them again when you split those periods.',
    );
  });

  it('says which list was not used beside payslips, and offers it where there is one', () => {
    expect(listKept(['export log.txt'], 'employees.csv', true)).toEqual({
      message: 'export log.txt was not used: employees.csv is still the employee list.',
      action: 'Use export log.txt instead',
      reading: 'Reading export log.txt',
    });
    // Of several, the visitor opens the one that is wanted: nothing says which that is.
    expect(listKept(['totals.csv', 'export log.txt'], 'employees.csv', true)).toEqual({
      message: 'totals.csv and export log.txt were not used: employees.csv is still the employee list.',
      advice: 'To use one of them, open it with “Open another list”.',
    });
    // Where no button opens a list, the advice is what can be done there.
    expect(listKept(['totals.csv', 'export log.txt'], 'employees.csv', false).advice).toBe('To use one of them, add it by itself.');
    // A folder that holds the list itself, as it may be anew: a name said twice would tell nothing.
    expect(listKept(['employees.csv'], 'employees.csv', false)).toEqual({
      message: 'The new employees.csv was not used: the one added before is still the employee list.',
      action: 'Use the new employees.csv',
      reading: 'Reading the new employees.csv',
    });
  });

  it('says that the offered list could not be read, why, and which list is still used', () => {
    const failure = listFailure(new Error('gone'), 'two.csv');
    expect(listNotRead('two.csv', 'employees.csv', failure)).toEqual({
      message: 'two.csv could not be read: employees.csv is still the employee list.',
      advice: 'Check that it has finished downloading or copying and has not been moved, then choose it again.',
    });
    expect(listNotRead('employees.csv', 'employees.csv', failure).message).toBe(
      'The new employees.csv could not be read: the one added before is still the employee list.',
    );
  });

  it('counts the PDFs of each pay period, and names them where they are few', () => {
    const group = (month: number, label: string, count: number) => ({
      period: { year: 2026, month, label },
      files: Array.from({ length: count }, (_, id) => ({ id, name: `${label}-${id + 1}.pdf` })),
    });

    expect(periodsProblem([group(10, 'Oct2026', 10), group(11, 'Nov2026', 1)]).message).toBe(
      'These PDFs are for 2 pay periods: October 2026 (10 files) and November 2026 (1 file: Nov2026-1.pdf).',
    );
    expect(periodsProblem([group(10, 'Oct2026', 4), group(8, 'Aug2026', 3)]).message).toBe(
      'These PDFs are for 2 pay periods: October 2026 (4 files) and August 2026 (3 files: Aug2026-1.pdf, Aug2026-2.pdf and Aug2026-3.pdf).',
    );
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

  it('asks for the payslips before a new list, where there are none yet', () => {
    const damaged = listFailure(failure('corrupt'), 'staff.xlsx');
    expect(damaged.advice).toBe('Save it again from Excel and add the new file.');
    expect(listFailureFirst(damaged)).toEqual({
      message: 'staff.xlsx is damaged and cannot be read.',
      advice: 'Save it again from Excel. Add the payslips first, then the new list in step 2.',
    });
    const locked = listFailure(failure('encrypted'), 'staff.xlsx');
    expect(listFailureFirst(locked)).toEqual(locked);
  });

  it('names the pages that cannot be read, and the files they are in where there are several', () => {
    const payroll = [{ name: 'payroll.pdf', pageCount: 16 }];
    expect(scannedPages([1], payroll)).toEqual({
      message: 'Page 2 cannot be read.',
      advice: 'It is blank or a picture of text, as a scanned page is. In step 3 you choose who it belongs to, or leave it out.',
    });
    expect(scannedPages([1, 2, 7], payroll)).toEqual({
      message: 'Pages 2–3 and 8 cannot be read.',
      advice: 'They are blank or pictures of text, as scanned pages are. In step 3 you choose who each belongs to, or leave it out.',
    });

    expect(scannedPages([1, 3], payroll).message).toBe('Pages 2 and 4 cannot be read.');
    expect(scannedPages([1, 3, 5, 6], payroll).message).toBe('Pages 2, 4 and 6–7 cannot be read.');

    const files = ['Anil.pdf', 'Bina.pdf', 'Chitra.pdf', 'Dev.pdf'].map((name) => ({ name, pageCount: 3 }));
    expect(scannedPages([1], files).message).toBe('Page 2 of Anil.pdf cannot be read.');
    // A file's name may hold commas of its own: only the page numbers are joined.
    expect(scannedPages([0, 2], [{ name: 'Rao, V, 1, 2.pdf', pageCount: 3 }, files[0]]).message).toBe('Pages 1 and 3 of Rao, V, 1, 2.pdf cannot be read.');
    const pages = [1, 4, 5, 8, 9];
    expect(scannedPages(pages, files).message).toBe('Page 2 of Anil.pdf, pages 2–3 of Bina.pdf, page 3 of Chitra.pdf and 1 more cannot be read.');
    expect(pagesByFile(pages, files)).toEqual(['Page 2 of Anil.pdf', 'pages 2–3 of Bina.pdf', 'page 3 of Chitra.pdf', 'page 1 of Dev.pdf']);
  });

  it('says why a password cannot be used without saying the password', () => {
    expect(unusablePasswordSentence('Ramesh Kumar', 'characters')).toBe(
      'The password for Ramesh Kumar has characters that some PDF readers cannot read. Use letters, digits and common symbols only.',
    );
    expect(unusablePasswordSentence('Ramesh Kumar', 'too-long')).toMatch(/is longer than 127 characters/);
  });
});
