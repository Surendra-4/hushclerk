import { readFileSync } from 'node:fs';
import path from 'node:path';
import { openZip } from '@odt/zip';
import { describe, expect, it } from 'vitest';
import { analysePayslips, buildPayslips } from '../src/index';
import type { EmployeeList } from '../src/index';
import { FIXTURES, listOf, loadPayroll } from './support';

/**
 * The same five payslips as other programs write them:
 * - from-libreoffice.pdf: an HTML page converted by LibreOffice 24.2 (soffice --convert-to pdf),
 *   with embedded font subsets and a link on every page;
 * - from-chrome.pdf: the same page printed to PDF by Chromium 161;
 * - embedded-font.pdf: reportlab with an embedded TrueType font, names in capitals.
 * linearized.pdf is fixtures/plain.pdf rewritten by qpdf 11 with object streams and
 * linearization (qpdf --object-streams=generate --linearize).
 *
 * The payslips of from-tally*.pdf were entered in TallyPrime 7.2.1 and exported by it, for an
 * invented company:
 * - from-tally.pdf: one employee's file exactly as Tally wrote it, with a /Length on its embedded
 *   font that does not fit the font;
 * - from-tally-joined.pdf: four such files made one by qpdf (qpdf --empty --pages), since Tally
 *   exports a file per employee and gives one file for everybody only by way of a PDF printer.
 */
const FIVE = listOf([
  ['EMP001', 'Ramesh Kumar'],
  ['EMP002', 'José García'],
  ['EMP003', 'Zoë Müller-Schmidt'],
  ['EMP004', 'S. K. Sharma'],
  ['EMP005', 'Priya Nair'],
]);

const TALLY = listOf([
  ['EMP001', 'Ramesh Kumar'],
  ['EMP002', 'Ramesh Kumar Singh'],
  ['EMP008', "Maria D'Souza"],
  ['EMP009', 'Venkata Satyanarayana Subrahmanyam Chandrasekhara Rao'],
]);

describe('payrolls written by other programs', () => {
  it.each<[string, EmployeeList, boolean]>([
    ['from-libreoffice', FIVE, true],
    ['from-chrome', FIVE, true],
    ['embedded-font', FIVE, false],
    ['linearized', loadPayroll('plain').list, false],
  ])('%s: is read, split and comes out page for page', async (name, list, hasLinks) => {
    const pdf = new Blob([readFileSync(path.join(FIXTURES, `${name}.pdf`))]);

    const analysis = await analysePayslips({ pdf, list });

    expect(analysis.pages).toEqual(list.rows.map((_, employee) => ({ employee, reason: 'id-and-name' })));
    expect(analysis.problems).toEqual([]);
    expect(analysis.period?.label).toBe('Nov2026');

    const built = await buildPayslips({
      pdf,
      list,
      assignment: analysis.pages.map((page) => page.employee),
      fileName: '{id}.pdf',
      period: '',
    });

    expect(built.annotationsDropped).toBe(hasLinks);
    const archive = await openZip(built.zip);
    for (const file of built.files) {
      const again = await analysePayslips({ pdf: await archive.blob(file.fileName, 'application/pdf'), list });
      expect(again.pages).toEqual([{ employee: file.employee, reason: 'id-and-name' }]);
    }
  });

  it('from-tally-joined: finds everyone, names the files and locks each one', async () => {
    const pdf = new Blob([readFileSync(path.join(FIXTURES, 'from-tally-joined.pdf'))]);
    const list = { ...TALLY, headers: [...TALLY.headers, 'PAN'], rows: TALLY.rows.map((row) => [...row, `${row[0]}-pan`]) };

    const analysis = await analysePayslips({ pdf, list });

    expect(analysis.pages.map((page) => page.employee)).toEqual([2, 0, 1, 3]);
    expect(analysis.pages.every((page) => page.reason === 'id-and-name')).toBe(true);
    expect(analysis.problems).toEqual([]);
    expect(analysis.period?.label).toBe('Oct2026');

    const built = await buildPayslips({
      pdf,
      list,
      assignment: analysis.pages.map((page) => page.employee),
      fileName: '{name}_{period}.pdf',
      period: analysis.period?.label ?? '',
      protection: { passwordColumn: 2, encryption: 'aes-256' },
    });

    expect(built.files).toEqual([
      { employee: 0, fileName: 'Ramesh_Kumar_Oct2026.pdf', pages: [1], protected: true },
      { employee: 1, fileName: 'Ramesh_Kumar_Singh_Oct2026.pdf', pages: [2], protected: true },
      { employee: 2, fileName: "Maria_D'Souza_Oct2026.pdf", pages: [0], protected: true },
      {
        employee: 3,
        fileName: 'Venkata_Satyanarayana_Subrahmanyam_Chandrasekhara_Rao_Oct2026.pdf',
        pages: [3],
        protected: true,
      },
    ]);
  });

  it('from-tally-joined: tells people apart by name when the list has no numbers', async () => {
    const pdf = new Blob([readFileSync(path.join(FIXTURES, 'from-tally-joined.pdf'))]);
    const list = { headers: ['Name'], rows: TALLY.rows.map(([, name]) => [name]), nameColumn: 0 };

    const analysis = await analysePayslips({ pdf, list });

    expect(analysis.pages).toEqual([2, 0, 1, 3].map((employee) => ({ employee, reason: 'name' })));
    expect(analysis.problems).toEqual([]);
  });

  // Tally prints "Present 26 Days" on every one of these payslips.
  it.each<[string, EmployeeList, (number | null)[], number]>([
    [
      'someone who has no payslip',
      listOf([['EMP001', 'Ramesh Kumar'], ['EMP002', 'Ramesh Kumar Singh'], ['EMP009', TALLY.rows[3][1]], ['26', 'Nobody Paid']]),
      [null, 0, 1, 2],
      3,
    ],
    [
      'the employee on the page before',
      listOf([['EMP008', "Maria D'Souza"], ['EMP001', 'Ramesh Kumar'], ['26', 'Ramesh Kumar Singh']]),
      [0, 1, 2, null],
      2,
    ],
  ])('from-tally-joined: 26 days worked do not give a stranger’s payslip to %s', async (_who, list, owners, numbered) => {
    const pdf = new Blob([readFileSync(path.join(FIXTURES, 'from-tally-joined.pdf'))]);

    const analysis = await analysePayslips({ pdf, list });

    expect(analysis.pages.map((page) => page.employee)).toEqual(owners);
    expect(analysis.problems.filter(({ kind }) => kind !== 'missing-employee')).toMatchObject([
      { kind: 'unconfirmed-number', pages: [owners.indexOf(null)], employees: [numbered] },
    ]);
  });

  it('from-tally-joined: does not take Ramesh Kumar Singh, who is not on the list, for Ramesh Kumar', async () => {
    const pdf = new Blob([readFileSync(path.join(FIXTURES, 'from-tally-joined.pdf'))]);
    const list = { ...TALLY, rows: TALLY.rows.filter(([id]) => id !== 'EMP002') };

    const analysis = await analysePayslips({ pdf, list });

    expect(analysis.pages.map((page) => page.employee)).toEqual([1, 0, null, 2]);
    expect(analysis.problems).toMatchObject([{ kind: 'unconfirmed-name', pages: [2], employees: [0] }]);
  });

  it('from-tally: 26 days worked do not give the only payslip of a file to employee 26', async () => {
    const pdf = new Blob([readFileSync(path.join(FIXTURES, 'from-tally.pdf'))]);

    const analysis = await analysePayslips({ pdf, list: listOf([['EMP002', 'Ramesh Kumar Singh'], ['26', 'Nobody Paid']]) });

    expect(analysis.pages).toEqual([{ employee: null, reason: null }]);
    expect(analysis.problems[0]).toMatchObject({ kind: 'unconfirmed-number', pages: [0], employees: [1] });
  });

  it('from-tally: a file as Tally wrote it is read and comes out whole', async () => {
    const pdf = new Blob([readFileSync(path.join(FIXTURES, 'from-tally.pdf'))]);
    const list = { ...TALLY, rows: TALLY.rows.slice(0, 1) };

    const analysis = await analysePayslips({ pdf, list });

    expect(analysis).toEqual({
      pages: [{ employee: 0, reason: 'id-and-name' }],
      problems: [],
      period: { year: 2026, month: 10, label: 'Oct2026' },
    });

    const built = await buildPayslips({ pdf, list, assignment: [0], fileName: '{id}.pdf', period: '' });
    const archive = await openZip(built.zip);
    const again = await analysePayslips({ pdf: await archive.blob('EMP001.pdf', 'application/pdf'), list });
    expect(again).toEqual(analysis);
  });
});
