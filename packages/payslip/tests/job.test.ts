import { describe, expect, it } from 'vitest';
import { arrangeFiles, listPages, namePages, payPeriods, placeOf, uniqueNames } from '../src/index';
import type { AddedFile, PayPeriod, PdfReading } from '../src/index';

const reading = (texts: string[], ...periods: PayPeriod[]): PdfReading => ({ digest: '', texts, periods });
const added = (path: string, texts = [path], size = 1000): AddedFile => ({ path, size, reading: reading(texts) });
const namesOf = (files: readonly AddedFile[]): string[] => arrangeFiles(files).files.map(({ name }) => name);

describe('the files of a job', () => {
  it('are taken by name, as a file manager lists them', () => {
    const paths = ['Payslip 10.pdf', 'payslip 2.pdf', 'Anil Kumar.pdf', 'Payslip 1.pdf', 'Ágnes.pdf', 'b/Bina.pdf'];

    expect(namesOf(paths.map((path) => added(path)))).toEqual([
      'Ágnes.pdf', 'Anil Kumar.pdf', 'Bina.pdf', 'Payslip 1.pdf', 'payslip 2.pdf', 'Payslip 10.pdf',
    ]);
  });

  const paid = (name: string): string => `Payslip of ${name} Basic 30,000.00 HRA 12,000.00 PF 3,600.00 Tax 200.00 Net 38,200.00`;

  it('are each there once: a copy is left out, and said to be one', () => {
    // Exported twice, a payslip is not the same to the byte.
    const files = [added('Ramesh Kumar (1).pdf', [paid('Ramesh')]), added('Ramesh Kumar.pdf', [paid('Ramesh')], 1003), added('Anil.pdf', [paid('Anil')])];
    const { files: taken, copies } = arrangeFiles(files);

    expect(taken.map(({ file }) => file)).toEqual([files[2], files[1]]);
    expect(copies).toEqual([{ file: files[0], of: files[1] }]);
  });

  it.each([
    ['that has none on a page', [paid('Ramesh'), '  ']],
    ['that is the stamp of a scanner’s program', ['Scanned with CamScanner']],
  ])('are not copies for having the same text where it is a text %s: their sizes have to agree too', (_what, texts) => {
    const scans = [added('a.pdf', texts, 1000), added('b.pdf', texts, 2000), added('c.pdf', texts, 2000)];

    expect(namesOf(scans)).toEqual(['a.pdf', 'b.pdf']);
  });

  it('get names that tell them apart where two are called the same', () => {
    const files = [
      added('October/Ramesh Kumar.pdf', ['1']),
      added('November/Ramesh Kumar.pdf', ['2']),
      added('Anil.pdf', ['3']),
      added('Anil.pdf', ['4']),
      added('Anil (2).pdf', ['5']),
    ];

    expect(namesOf(files)).toEqual(['Anil.pdf', 'Anil (3).pdf', 'Anil (2).pdf', 'November/Ramesh Kumar.pdf', 'October/Ramesh Kumar.pdf']);
  });

  it('leave those names to them, for files that stand beside the job', () => {
    expect(uniqueNames(['October/Ramesh Kumar.pdf', 'Anil.pdf', 'Oct/Bina.pdf'], ['Ramesh Kumar.pdf', 'Anil.pdf'])).toEqual([
      'October/Ramesh Kumar.pdf', 'Anil (2).pdf', 'Bina.pdf',
    ]);
  });
});

describe('the pay periods of a job', () => {
  const month = (label: string): PayPeriod => {
    const at = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].indexOf(label.slice(0, 3));
    return { year: Number(label.slice(3)), month: at + 1, label };
  };
  /** The groups of files whose first pages name these periods, the likeliest of each file first. */
  const groups = (...files: string[][]): [string, number[]][] =>
    payPeriods(files.map((labels) => reading([''], ...labels.map(month)))).map(({ period, files: own }) => [period.label, own]);

  it('are one for each month, the one with most files first', () => {
    expect(groups(['Oct2026'], ['Nov2026'], ['Nov2026'])).toEqual([['Nov2026', [1, 2]], ['Oct2026', [0]]]);
    expect(groups(['Oct2026'], ['Nov2026'])).toEqual([['Oct2026', [0]], ['Nov2026', [1]]]);
    expect(groups(['Nov2026'])).toEqual([['Nov2026', [0]]]);
  });

  it('leave out a file that names none', () => {
    expect(groups(['Oct2026'], [], ['Oct2026'])).toEqual([['Oct2026', [0, 2]]]);
    expect(groups([], [])).toEqual([]);
    expect(payPeriods([])).toEqual([]);
  });

  it('are not the months people joined in, which stand before the period on some payslips', () => {
    expect(groups(['Mar2019', 'Oct2026'], ['Jun2020', 'Oct2026'], ['Oct2026'])).toEqual([['Oct2026', [0, 1, 2]]]);
    expect(groups(['Mar2019', 'Oct2026'], ['Jun2020', 'Oct2026'])).toEqual([['Oct2026', [0, 1]]]);
  });

  it('are told apart, though a payslip names the month before as well', () => {
    expect(groups(['Oct2026'], ['Oct2026'], ['Oct2026'], ['Nov2026', 'Oct2026'])).toEqual([['Oct2026', [0, 1, 2]], ['Nov2026', [3]]]);
  });
});

describe('where a page is', () => {
  const one = [{ name: 'payroll.pdf', pageCount: 12 }];
  const several = [
    { name: 'Anil.pdf', pageCount: 1 },
    { name: 'pages.pdf', pageCount: 5 },
    { name: 'Zoya.pdf', pageCount: 1 },
  ];

  it('is a file, and a page in it', () => {
    expect([0, 1, 5, 6].map((page) => placeOf(page, several))).toEqual([
      { file: 0, page: 0 },
      { file: 1, page: 0 },
      { file: 1, page: 4 },
      { file: 2, page: 0 },
    ]);
    expect(() => placeOf(7, several)).toThrow(RangeError);
  });

  it('is listed by numbers in a job of one file, and by file in a job of several, with no run across two', () => {
    expect(listPages([2, 3, 4, 8], one)).toBe('3–5, 9');
    expect(listPages([0, 1, 2, 4, 6], several)).toBe('Anil.pdf; pages.pdf, pages 1–2, 4; Zoya.pdf');
    expect(listPages([5], several)).toBe('pages.pdf, page 5');
  });

  it('is named in a sentence, whose first letter is never that of a file changed', () => {
    expect(namePages([2], one)).toBe('page 3');
    expect(namePages([2, 3], one, true)).toBe('Pages 3–4');
    expect(namePages([0], several, true)).toBe('Anil.pdf');
    expect(namePages([1, 2, 6], several, true)).toBe('Pages 1–2 of pages.pdf and Zoya.pdf');
    expect(namePages([0, 3], several, true)).toBe('Anil.pdf and page 3 of pages.pdf');
  });

  it('is cut short for a long list of files', () => {
    const many = Array.from({ length: 40 }, (_, index) => ({ name: `${index + 1}.pdf`, pageCount: 1 }));
    expect(namePages(many.map((_, page) => page), many)).toBe('1.pdf, 2.pdf, 3.pdf, 4.pdf, 5.pdf and 35 more');
  });
});
