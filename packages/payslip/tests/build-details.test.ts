import type { ProtectPdf } from '@odt/pdf-protect';
import { readSpreadsheet } from '@odt/sheets';
import { openZip } from '@odt/zip';
import { PDFDocument, PDFName, PDFString, StandardFonts } from 'pdf-lib';
import { describe, expect, it, vi } from 'vitest';
import { analysePayslips, buildPayslips } from '../src/index';
import { listOf, loadPayroll, pdfBlob } from './support';

/**
 * Stands in for @odt/pdf-protect: instead of encrypting, it writes down after the file which
 * password and cipher it was asked to use, so a test can read what each file was locked with.
 */
const standIn: ProtectPdf = async (pdf, { userPassword, encryption }) => {
  const note = new TextEncoder().encode(`\n%locked with ${userPassword} ${encryption}\n`);
  const locked = new Uint8Array(pdf.length + note.length);
  locked.set(pdf);
  locked.set(note, pdf.length);
  return locked;
};
// Only the lock itself is replaced; the rule for which passwords it accepts stays the real one.
vi.mock('@odt/pdf-protect', async (original) => ({
  ...(await original<typeof import('@odt/pdf-protect')>()),
  protectPdf: vi.fn((...args: Parameters<ProtectPdf>) => standIn(...args)),
}));

const lockNote = (bytes: Uint8Array): string | undefined =>
  /%locked with (.*)\n$/.exec(new TextDecoder('latin1').decode(bytes.subarray(-80)))?.[1];

describe('protecting each file with its employee’s password', () => {
  it('hands every payslip to the protector with that employee’s own password', async () => {
    const { pdf, list, passwordColumn, pages } = loadPayroll('two-page');

    const built = await buildPayslips({
      pdf,
      list,
      assignment: pages,
      fileName: '{id}.pdf',
      period: '',
      protection: { passwordColumn, encryption: 'aes-128' },
    });

    const archive = await openZip(built.zip);
    expect(built.files).toHaveLength(list.rows.length);
    for (const file of built.files) {
      expect(file.protected).toBe(true);
      expect(lockNote(await archive.read(file.fileName))).toBe(`${list.rows[file.employee][passwordColumn]} aes-128`);
    }
  });

  it('writes no file for an employee without a password, and says who', async () => {
    const { pdf, list, passwordColumn, pages } = loadPayroll('plain');
    list.rows[3][passwordColumn] = '';
    list.rows[7][passwordColumn] = '   ';
    list.rows[9] = ['EMP010'];

    const built = await buildPayslips({
      pdf,
      list,
      assignment: pages,
      fileName: '{id}.pdf',
      period: '',
      protection: { passwordColumn, encryption: 'aes-256' },
    });

    expect(built.missingPassword).toEqual([3, 7, 9]);
    expect(built.unusablePassword).toEqual([]);
    expect(built.files.map((file) => file.employee)).toEqual([0, 1, 2, 4, 5, 6, 8, 10, 11]);
    const archive = await openZip(built.zip);
    expect(archive.entries.map((entry) => entry.name)).toEqual([
      '_summary.xlsx',
      ...built.files.map((file) => file.fileName),
    ]);
    const [summary] = await readSpreadsheet(await archive.blob('_summary.xlsx'), '_summary.xlsx');
    expect(summary.rows[4]).toEqual([
      'Lakshmi Narayanan',
      'EMP004',
      '',
      '4',
      '',
      'Not written: the list has no password for this employee',
    ]);
    expect(summary.rows[1]).toEqual(['Ramesh Kumar', 'EMP001', 'EMP001.pdf', '1', 'Yes']);
  });

  it('writes no file for an employee whose password cannot be used, builds the rest, and says why', async () => {
    const { pdf, list, passwordColumn, pages } = loadPayroll('plain');
    list.rows[2][passwordColumn] = 'José1990';
    list.rows[5][passwordColumn] = '';
    list.rows[8][passwordColumn] = 'x'.repeat(128);
    const request = { pdf, list, assignment: pages, fileName: '{id}.pdf', period: '' };

    const built = await buildPayslips({ ...request, protection: { passwordColumn, encryption: 'aes-256' } });

    expect(built.unusablePassword).toEqual([2, 8]);
    expect(built.missingPassword).toEqual([5]);
    expect(built.files.map((file) => file.employee)).toEqual([0, 1, 3, 4, 6, 7, 9, 10, 11]);
    const archive = await openZip(built.zip);
    expect(archive.entries.map((entry) => entry.name)).toEqual([
      '_summary.xlsx',
      ...built.files.map((file) => file.fileName),
    ]);
    for (const file of built.files) {
      expect(lockNote(await archive.read(file.fileName))).toBe(`${list.rows[file.employee][passwordColumn]} aes-256`);
    }
    const [summary] = await readSpreadsheet(await archive.blob('_summary.xlsx'), '_summary.xlsx');
    expect([summary.rows[3], summary.rows[6], summary.rows[9]]).toEqual([
      [
        'Lakshmi',
        'EMP003',
        '',
        '3',
        '',
        'Not written: the password has characters other than unaccented letters, digits, punctuation and spaces, which PDF readers do not all read alike',
      ],
      ['Sunil Kumar', 'EMP006', '', '6', '', 'Not written: the list has no password for this employee'],
      [list.rows[8][1], 'EMP009', '', '9', '', 'Not written: the password is longer than 127 characters'],
    ]);
    expect(summary.rows.flat().join('\n')).not.toContain('José1990');

    // AES-128 reads only the first 32 characters of a password, so a long one is no obstacle there.
    const older = await buildPayslips({ ...request, protection: { passwordColumn, encryption: 'aes-128' } });
    expect(older.unusablePassword).toEqual([2]);
    expect(older.files).toHaveLength(10);
  });

  it('takes each password without the white space around its cell', async () => {
    const { pdf, list, passwordColumn, pages } = loadPayroll('plain');
    list.rows[0][passwordColumn] = '  ABCDE1234F \t';
    list.rows[1][passwordColumn] = '\u00a0two words\u00a0';

    const built = await buildPayslips({
      pdf,
      list,
      assignment: pages,
      fileName: '{id}.pdf',
      period: '',
      protection: { passwordColumn, encryption: 'aes-256' },
    });

    expect(built.unusablePassword).toEqual([]);
    const archive = await openZip(built.zip);
    expect(lockNote(await archive.read('EMP001.pdf'))).toBe('ABCDE1234F aes-256');
    expect(lockNote(await archive.read('EMP002.pdf'))).toBe('two words aes-256');
  });

  it('keeps every password out of the summary', async () => {
    const { pdf, list, passwordColumn, pages } = loadPayroll('plain');

    const built = await buildPayslips({
      pdf,
      list,
      assignment: pages,
      fileName: '{name}.pdf',
      period: '',
      protection: { passwordColumn, encryption: 'aes-256' },
    });

    const archive = await openZip(built.zip);
    const [summary] = await readSpreadsheet(await archive.blob('_summary.xlsx'), '_summary.xlsx');
    const cells = summary.rows.flat().join('\n');
    for (const row of list.rows) expect(cells).not.toContain(row[passwordColumn]);
    expect(summary.rows).toHaveLength(list.rows.length + 1);
  });
});

describe('leaving chosen payslips unlocked', () => {
  it('writes them without a password in the same ZIP, and still locks or leaves out everyone else', async () => {
    const { pdf, list, passwordColumn, pages } = loadPayroll('plain');
    list.rows[2][passwordColumn] = '';
    list.rows[5][passwordColumn] = 'Müller-1990';
    list.rows[7][passwordColumn] = '';
    list.rows[9][passwordColumn] = 'José';
    const progress: [number, number][] = [];

    const built = await buildPayslips(
      {
        pdf,
        list,
        assignment: pages,
        fileName: '{id}.pdf',
        period: '',
        // Two who cannot be locked, and one who could be.
        protection: { passwordColumn, encryption: 'aes-256', leaveUnlocked: [2, 5, 10] },
      },
      { onProgress: (done, total) => progress.push([done, total]) },
    );

    expect(built.files.map((file) => [file.employee, file.protected])).toEqual([
      [0, true],
      [1, true],
      [2, false],
      [3, true],
      [4, true],
      [5, false],
      [6, true],
      [8, true],
      [10, false],
      [11, true],
    ]);
    expect(built.missingPassword).toEqual([7]);
    expect(built.unusablePassword).toEqual([9]);
    expect(progress).toEqual(built.files.map((_, index) => [index + 1, 10]));

    const archive = await openZip(built.zip);
    expect(archive.entries.map((entry) => entry.name)).toEqual([
      '_summary.xlsx',
      ...built.files.map((file) => file.fileName),
    ]);
    for (const file of built.files) {
      const lockedWith = file.protected ? `${list.rows[file.employee][passwordColumn]} aes-256` : undefined;
      expect(lockNote(await archive.read(file.fileName))).toBe(lockedWith);
    }

    const [summary] = await readSpreadsheet(await archive.blob('_summary.xlsx'), '_summary.xlsx');
    const characters =
      'the password has characters other than unaccented letters, digits, punctuation and spaces, which PDF readers do not all read alike';
    expect([1, 3, 6, 8, 10, 11].map((row) => summary.rows[row].slice(1))).toEqual([
      ['EMP001', 'EMP001.pdf', '1', 'Yes'],
      ['EMP003', 'EMP003.pdf', '3', 'No', 'Not locked, as chosen: the list has no password for this employee'],
      ['EMP006', 'EMP006.pdf', '6', 'No', `Not locked, as chosen: ${characters}`],
      ['EMP008', '', '8', '', 'Not written: the list has no password for this employee'],
      ['EMP010', '', '10', '', `Not written: ${characters}`],
      ['EMP011', 'EMP011.pdf', '11', 'No', 'Not locked, as chosen'],
    ]);
    const cells = summary.rows.flat().join('\n');
    for (const password of ['Müller-1990', 'José', list.rows[10][passwordColumn]]) expect(cells).not.toContain(password);
  });

  it('has nothing to leave unlocked when no protection is asked for', async () => {
    const { pdf, list, pages } = loadPayroll('plain');

    const built = await buildPayslips({ pdf, list, assignment: pages, fileName: '{id}.pdf', period: '' });

    expect(built.files.every((file) => !file.protected)).toBe(true);
    const archive = await openZip(built.zip);
    const [summary] = await readSpreadsheet(await archive.blob('_summary.xlsx'), '_summary.xlsx');
    expect(summary.rows.slice(1).every((row) => row.length === 5 && row[4] === 'No')).toBe(true);
  });
});

describe('the summary sheet', () => {
  it('lists every employee with file, pages and protection, and notes who got nothing', async () => {
    const { pdf, list } = loadPayroll('problems');
    const analysis = await analysePayslips({ pdf, list });
    // What the visitor decides: page 5 goes with page 4, and both payslips of Anil Kumar are his.
    const decided = new Map([[4, 3], [5, 4], [15, 4]]);

    const built = await buildPayslips({
      pdf,
      list,
      assignment: analysis.pages.map((page, index) => decided.get(index) ?? page.employee),
      fileName: '{name}_{period}.pdf',
      period: 'Nov2026',
    });

    const archive = await openZip(built.zip);
    const [summary] = await readSpreadsheet(await archive.blob('_summary.xlsx'), '_summary.xlsx');
    expect(summary.name).toBe('Payslips');
    expect(summary.rows.slice(0, 6)).toEqual([
      ['Employee', 'ID', 'File', 'Pages', 'Protected', 'Note'],
      ['Ramesh Kumar', 'EMP001', 'Ramesh_Kumar_Nov2026.pdf', '2', 'No'],
      ['Ramesh Kumar Singh', 'EMP002', 'Ramesh_Kumar_Singh_Nov2026.pdf', '3', 'No'],
      ['Lakshmi', 'EMP003', '', '', '', 'No page was given to this employee'],
      ['Lakshmi Narayanan', 'EMP004', 'Lakshmi_Narayanan_Nov2026.pdf', '4–5', 'No'],
      ['Anil Kumar', 'EMP005', 'Anil_Kumar_Nov2026.pdf', '6, 16', 'No'],
    ]);
  });

  it('has only the columns the list has', async () => {
    const { pdf, list, pages } = loadPayroll('plain');

    const built = await buildPayslips({
      pdf,
      list: { headers: list.headers, rows: list.rows, idColumn: 0 },
      assignment: pages,
      fileName: '{id}',
      period: '',
    });

    const archive = await openZip(built.zip);
    const [summary] = await readSpreadsheet(await archive.blob('_summary.xlsx'), '_summary.xlsx');
    expect(summary.rows.slice(0, 2)).toEqual([
      ['ID', 'File', 'Pages', 'Protected', 'Note'],
      ['EMP001', 'EMP001.pdf', '1', 'No'],
    ]);
  });
});

describe('what a payslip file carries', () => {
  it('puts the pages a person moved to an employee into that employee’s file, in page order', async () => {
    const { pdf, list } = loadPayroll('plain');
    const assignment = [1, 0, null, 0, 1, ...Array.from({ length: 7 }, () => null)];

    const built = await buildPayslips({ pdf, list, assignment, fileName: '{id}', period: '' });

    expect(built.files).toEqual([
      { employee: 0, fileName: 'EMP001.pdf', pages: [1, 3], protected: false },
      { employee: 1, fileName: 'EMP002.pdf', pages: [0, 4], protected: false },
    ]);
    const archive = await openZip(built.zip);
    const second = await PDFDocument.load(await archive.read('EMP002.pdf'));
    expect(second.getPageCount()).toBe(2);
  });

  it('leaves links and comments behind and says so', async () => {
    const document = await PDFDocument.create();
    const font = await document.embedFont(StandardFonts.Helvetica);
    const page = document.addPage();
    page.drawText('ID: EMP001  www.example.com', { x: 50, y: 700, size: 11, font });
    const link = document.context.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: [110, 695, 220, 712],
      A: { Type: 'Action', S: 'URI', URI: PDFString.of('https://www.example.com/') },
    });
    page.node.set(PDFName.of('Annots'), document.context.obj([document.context.register(link)]));

    const built = await buildPayslips({
      pdf: pdfBlob(await document.save()),
      list: listOf([['EMP001', 'Ramesh Kumar']]),
      assignment: [0],
      fileName: '{id}',
      period: '',
    });

    expect(built.annotationsDropped).toBe(true);
    const archive = await openZip(built.zip);
    const output = await PDFDocument.load(await archive.read('EMP001.pdf'));
    expect(output.getPage(0).node.lookup(PDFName.of('Annots'))).toBeUndefined();
    expect(output.getPage(0).node.lookup(PDFName.of('Contents'))).toBeDefined();
  });
});
