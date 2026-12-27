import { readFileSync } from 'node:fs';
import path from 'node:path';
import { readSpreadsheet } from '@odt/sheets';
import { openZip } from '@odt/zip';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { analysePayslips, arrangeFiles, buildPayslips, payPeriods, readPayrollPdf } from '../src/index';
import type { BuildRequest, EmployeeList, PayslipAnalysis, PdfReading } from '../src/index';
import { analyseJob, analysePdf, buildFromPdf, FIXTURES, listOf } from './support';
import type { NamedPdf } from './support';

/**
 * What an office on TallyPrime has: the files its Export wrote, one for each employee and named after
 * the employee. Five of the eight are here as Tally 7.2.1 wrote them (from-tally.pdf is Ramesh Kumar's).
 * The other three are cut out of from-tally-joined.pdf, whose pages are Tally's as well.
 */
const PEOPLE = listOf([
  ['EMP001', 'Ramesh Kumar'],
  ['EMP002', 'Ramesh Kumar Singh'],
  ['EMP003', 'Lakshmi'],
  ['EMP004', 'Lakshmi Narayanan'],
  ['EMP006', 'Priya Nair-Menon'],
  ['EMP007', 'S. K. Iyer'],
  ['EMP008', "Maria D'Souza"],
  ['EMP009', 'Venkata Satyanarayana Subrahmanyam Chandrasekhara Rao'],
]);
const NAMES = PEOPLE.rows.map(([, name]) => name);
const fixture = (name: string): Blob => new Blob([readFileSync(path.join(FIXTURES, name))], { type: 'application/pdf' });
const joined = fixture('from-tally-joined.pdf');
const JOINED = ["Maria D'Souza", 'Ramesh Kumar', 'Ramesh Kumar Singh', NAMES[7]];

const byNameOnly = ({ rows }: EmployeeList): EmployeeList => ({ headers: ['Name'], rows: rows.map(([, name]) => [name]), nameColumn: 0 });
const without = (name: string): EmployeeList => ({ ...PEOPLE, rows: PEOPLE.rows.filter(([, other]) => other !== name) });
/** The name of the employee each file went to, or null. */
const found = ({ files, pages }: PayslipAnalysis, list: EmployeeList): Record<string, string | null> =>
  Object.fromEntries(files.map(({ name }, page) => {
    const { employee } = pages[page];
    return [name, employee === null ? null : (list.rows[employee].at(-1) ?? null)];
  }));

let files: NamedPdf[];
beforeAll(async () => {
  const cut = await buildFromPdf({ pdf: joined, list: PEOPLE, assignment: [6, 0, 1, 7], fileName: '{id}', period: '' });
  const archive = await openZip(cut.zip);
  files = [
    ['Ramesh Kumar.pdf', fixture('from-tally.pdf')],
    ['Ramesh Kumar Singh.pdf', await archive.blob('EMP002.pdf', 'application/pdf')],
    ...['Lakshmi', 'Lakshmi Narayanan', 'Priya Nair-Menon', 'S. K. Iyer'].map((name) => [`${name}.pdf`, fixture(`tally/${name}.pdf`)] as const),
    ["Maria D'Souza.pdf", await archive.blob('EMP008.pdf', 'application/pdf')],
    [`${NAMES[7]}.pdf`, await archive.blob('EMP009.pdf', 'application/pdf')],
  ];
});

const everyone = (): Record<string, string | null> => Object.fromEntries(NAMES.map((name) => [`${name}.pdf`, name]));

describe('the files Tally exports, as one job', () => {
  it('go each to its owner, by ID and name', async () => {
    const analysis = await analyseJob(files, PEOPLE);

    expect(found(analysis, PEOPLE)).toEqual(everyone());
    expect(analysis.pages.every(({ reason }) => reason === 'id-and-name')).toBe(true);
    expect(analysis.problems).toEqual([]);
  });

  it('go each to its owner by the name alone', async () => {
    const list = byNameOnly(PEOPLE);
    const analysis = await analyseJob(files, list);

    expect(found(analysis, list)).toEqual(everyone());
    expect(analysis.problems).toEqual([]);
  });

  it.each(NAMES)('leave the payslip of %s out when that is missing from the list, and nobody else’s', async (name) => {
    const list = without(name);
    const analysis = await analyseJob(files, list);

    expect(found(analysis, list)).toEqual({ ...everyone(), [`${name}.pdf`]: null });
  });

  it.each(NAMES)('leave it out as well where the list has names alone, with that of somebody whose name is in it: %s', async (name) => {
    const list = byNameOnly(without(name));
    const analysis = await analyseJob(files, list);

    // Without IDs either file may be Ramesh Kumar's, whom a list may write shorter than his payslip does.
    const shorter = NAMES.filter((other) => name.startsWith(`${other} `)).map((other) => [`${other}.pdf`, null]);
    expect(shorter).toHaveLength(['Ramesh Kumar Singh', 'Lakshmi Narayanan'].includes(name) ? 1 : 0);
    expect(found(analysis, list)).toEqual({ ...everyone(), [`${name}.pdf`]: null, ...Object.fromEntries(shorter) });
  });

  it('do not pass off Ramesh Kumar Singh as Ramesh Kumar, whatever the list has to go by, and be it the only file', async () => {
    const list = without('Ramesh Kumar Singh');
    const singh = files.filter(([name]) => name === 'Ramesh Kumar Singh.pdf');

    expect((await analyseJob(files, list)).problems).toMatchObject([{ kind: 'unconfirmed-name', employees: [0] }]);
    for (const [job, by] of [[files, byNameOnly(list)], [singh, byNameOnly(list)], [singh, list]] as const) {
      const { problems } = await analyseJob(job, by);
      expect(problems[0]).toMatchObject({ kind: 'other-file-name', employees: [0] });
    }
  });

  it('are taken once when one was exported a second time', async () => {
    // A later export differs in the time that Tally writes into the file.
    const bytes = readFileSync(path.join(FIXTURES, 'from-tally.pdf'), 'latin1');
    const later = bytes.replace(/(CreationDate \(D:\d{10})\d{4}/, '$15959');
    expect(later).not.toBe(bytes);
    const added = [];
    for (const [name, pdf] of [...files, ['Ramesh Kumar (1).pdf', new Blob([Buffer.from(later, 'latin1')])] as const]) {
      added.push({ path: name, size: pdf.size, reading: await readPayrollPdf(pdf) });
    }

    const { files: taken, copies } = arrangeFiles(added);

    expect(copies.map(({ file, of }) => [file.path, of.path])).toEqual([['Ramesh Kumar (1).pdf', 'Ramesh Kumar.pdf']]);
    const analysis = await analysePayslips({ files: taken.map(({ name, file }) => ({ name, reading: file.reading })), list: PEOPLE });
    expect(found(analysis, PEOPLE)).toEqual(everyone());
    expect(payPeriods(taken.map(({ file }) => file.reading)).map(({ period, files: own }) => [period.label, own.length])).toEqual([['Oct2026', 8]]);
  });

  it('go on without a damaged file and a locked one, each of which says what is wrong with it', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const all: NamedPdf[] = [...files, ['Damaged.pdf', files[0][1].slice(0, 9000)], ['Locked.pdf', fixture('locked-to-open.pdf')], ['Letter.pdf', new Blob(['Dear Sir'])]];
    const read = await Promise.allSettled(all.map(([, pdf]) => readPayrollPdf(pdf)));
    vi.restoreAllMocks();

    const faults = read.flatMap((result, file) => (result.status === 'rejected' ? [[all[file][0], result.reason.code]] : []));
    expect(faults).toEqual([['Damaged.pdf', 'damaged'], ['Locked.pdf', 'password-protected'], ['Letter.pdf', 'not-pdf']]);
    const used = read.flatMap((result, file) => (result.status === 'fulfilled' ? [{ name: all[file][0], reading: result.value }] : []));
    expect(found(await analysePayslips({ files: used, list: PEOPLE }), PEOPLE)).toEqual(everyone());
  });

  it('mix with one PDF that holds the payslips of several', async () => {
    const mixed: NamedPdf[] = [...files.filter(([name]) => !JOINED.includes(name.slice(0, -4))), ['payroll.pdf', joined]];
    const analysis = await analyseJob(mixed, PEOPLE);

    expect(analysis.pages.map(({ employee }) => employee)).toEqual([2, 3, 4, 5, 6, 0, 1, 7]);
    expect(analysis.problems).toEqual([]);
  });

  it('wait for a person where a payslip is in a file of its own and in the PDF of several', async () => {
    const analysis = await analyseJob([files[2], files[0], ['payroll.pdf', joined]], PEOPLE);

    expect(analysis.pages.map(({ employee }) => employee)).toEqual([2, null, 6, null, 1, 7]);
    expect(analysis.problems[0].message).toBe(
      'Ramesh Kumar (EMP001) would get pages from 2 files here, Ramesh Kumar.pdf and page 2 of payroll.pdf. They are left out until you choose.',
    );
  });
});

describe('building from several files', () => {
  const list: EmployeeList = { ...PEOPLE, headers: [...PEOPLE.headers, 'PAN'], rows: PEOPLE.rows.map((row) => [...row, `${row[0]}-pan`]) };

  it('names and locks a payslip for each, and says in the summary which file it was taken from', async () => {
    const { files: sources, pages } = await analyseJob(files, PEOPLE);
    const read = files.map(([, pdf]) => vi.spyOn(pdf, 'arrayBuffer'));
    const progress: number[] = [];

    const built = await buildPayslips(
      {
        files: sources.map((file, index) => ({ ...file, pdf: files[index][1] })),
        list,
        assignment: pages.map(({ employee }, page) => (page === 2 ? null : employee)),
        fileName: '{name}_{period}.pdf',
        period: 'Oct2026',
        protection: { passwordColumn: 2, encryption: 'aes-256' },
      },
      { onProgress: (done) => progress.push(done) },
    );

    expect(built.files.map(({ fileName }) => fileName)).toEqual(
      NAMES.filter((_, index) => index !== 2).map((name) => `${name.replaceAll(' ', '_')}_Oct2026.pdf`),
    );
    expect(built.files.every((file) => file.protected)).toBe(true);
    expect(progress).toEqual([1, 2, 3, 4, 5, 6, 7]);
    // The file nobody gets a page of is left alone. Every other is looked at first, and then opened once.
    expect(read.map((spy) => spy.mock.calls.length)).toEqual([2, 2, 0, 2, 2, 2, 2, 2]);
    const archive = await openZip(built.zip);
    const [summary] = await readSpreadsheet(await archive.blob('_summary.xlsx'), '_summary.xlsx');
    expect(summary.rows.slice(0, 4)).toEqual([
      ['Employee', 'ID', 'File', 'Taken from', 'Protected', 'Note'],
      ['Ramesh Kumar', 'EMP001', 'Ramesh_Kumar_Oct2026.pdf', 'Ramesh Kumar.pdf', 'Yes'],
      ['Ramesh Kumar Singh', 'EMP002', 'Ramesh_Kumar_Singh_Oct2026.pdf', 'Ramesh Kumar Singh.pdf', 'Yes'],
      ['Lakshmi', 'EMP003', '', '', '', 'No page was given to this employee'],
    ]);
  });

  it('puts pages from two files into one payslip, in the order of the job', async () => {
    const { files: sources } = await analyseJob([files[2], ['payroll.pdf', joined], files[5]], PEOPLE);
    const pdfs = [files[2][1], joined, files[5][1]];
    const opened = vi.spyOn(joined, 'arrayBuffer');
    const built = await buildPayslips({
      files: sources.map((file, index) => ({ ...file, pdf: pdfs[index] })),
      list: PEOPLE,
      assignment: [1, null, 0, 1, null, 1],
      fileName: '{id}',
      period: '',
    });

    expect(built.files.map(({ employee, pages }) => [employee, pages])).toEqual([[0, [2]], [1, [0, 3, 5]]]);
    // Two payslips take a page out of it, for which it is opened once, after it was looked at.
    expect(opened).toHaveBeenCalledTimes(2);
    const archive = await openZip(built.zip);
    const again = await analysePdf({ pdf: await archive.blob('EMP002.pdf', 'application/pdf'), list: PEOPLE });
    expect(again.pages.map(({ employee }) => employee)).toEqual([2, 1, 5]);
    const [summary] = await readSpreadsheet(await archive.blob('_summary.xlsx'), '_summary.xlsx');
    expect(summary.rows[2][3]).toBe('Lakshmi.pdf; payroll.pdf, page 3; S. K. Iyer.pdf');
  });

  describe('from the files that were analysed', () => {
    /** An order for the files as they were analysed, for `change` to give other files to. */
    const order = async (
      change: (sources: BuildRequest['files']) => BuildRequest['files'],
    ): Promise<ReturnType<typeof buildPayslips>> => {
      const { files: analysed, pages } = await analyseJob(files, PEOPLE);
      return buildPayslips({
        files: change(analysed.map((file, index) => ({ ...file, pdf: files[index][1] }))),
        list: PEOPLE,
        assignment: pages.map(({ employee }) => employee),
        fileName: '{id}',
        period: '',
      });
    };
    const withPdf = (sources: BuildRequest['files'], at: number, pdf: Blob): BuildRequest['files'] =>
      sources.map((file, index) => (index === at ? { ...file, pdf } : file));

    it('takes them as they were', async () => {
      expect((await order((sources) => sources)).files).toHaveLength(files.length);
    });

    it.each<[string, (sources: BuildRequest['files']) => BuildRequest['files'], string]>([
      ['in another order', (sources) => [...sources].reverse(), 'assignment-mismatch'],
      ['with two of them swapped', ([first, second, ...rest]) => [second, first, ...rest], 'assignment-mismatch'],
      // Each has one page, so nothing but what is in them tells them apart.
      ['with two under each other’s names', (sources) => withPdf(withPdf(sources, 0, files[1][1]), 1, files[0][1]), 'changed-file'],
      ['with the last one missing', (sources) => sources.slice(0, -1), 'assignment-mismatch'],
      ['with the first one missing', (sources) => sources.slice(1), 'assignment-mismatch'],
    ])('refuses them %s', async (_what, change, code) => {
      await expect(order(change)).rejects.toMatchObject({ name: 'PayslipError', code });
    });

    it('refuses one with a byte changed since', async () => {
      const bytes = new Uint8Array(await files[3][1].arrayBuffer());
      bytes[bytes.length - 1] ^= 1;

      await expect(order((sources) => withPdf(sources, 3, new Blob([bytes])))).rejects.toMatchObject({
        code: 'changed-file',
        files: [3],
        message: `${files[3][0]} is not the file it was when read.`,
      });
    });

    it('names all that have changed at once, and none that nobody gets a page of', async () => {
      const other = new Blob(['%PDF-1.7 something else']);
      const gone = new Blob([]);
      vi.spyOn(gone, 'arrayBuffer').mockRejectedValue(new DOMException('gone', 'NotReadableError'));

      await expect(order((sources) => withPdf(withPdf(withPdf(sources, 1, other), 4, gone), 6, other))).rejects.toMatchObject({
        code: 'changed-file',
        files: [1, 4, 6],
        message: `${files[1][0]}, ${files[4][0]} and ${files[6][0]} are not the files they were when read.`,
      });
      const { files: analysed, pages } = await analyseJob(files, PEOPLE);
      const built = await buildPayslips({
        files: withPdf(analysed.map((file, index) => ({ ...file, pdf: files[index][1] })), 1, other),
        list: PEOPLE,
        assignment: pages.map(({ employee }, page) => (page === 1 ? null : employee)),
        fileName: '{id}',
        period: '',
      });
      expect(built.files).toHaveLength(files.length - 1);
    });

    it('says which one is no longer there', async () => {
      const gone = new Blob([await files[3][1].arrayBuffer()]);
      vi.spyOn(gone, 'arrayBuffer').mockRejectedValue(new DOMException('gone', 'NotReadableError'));

      await expect(order((sources) => withPdf(sources, 3, gone))).rejects.toMatchObject({
        code: 'changed-file',
        files: [3],
      });
    });
  });
});

describe('what is read in a PDF', () => {
  it('is plain data: the text of every page and the periods it names', async () => {
    const reading: PdfReading = await readPayrollPdf(files[2][1]);

    expect(reading.texts).toHaveLength(1);
    expect(reading.texts[0]).toContain('Lakshmi');
    expect(reading.periods[0]).toEqual({ year: 2026, month: 10, label: 'Oct2026' });
    expect(structuredClone(reading)).toEqual(reading);
  });
});
