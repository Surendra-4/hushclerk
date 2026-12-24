import { readFileSync } from 'node:fs';
import path from 'node:path';
import { drawObject, PDFDocument, PDFName, StandardFonts } from 'pdf-lib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { analysePayslips, buildPayslips, PayslipError } from '../src/index';
import type { BuildRequest, EmployeeList } from '../src/index';
import { FIXTURES, listOf, loadPayroll, pdfBlob, pdfOfPages } from './support';

const list = listOf([
  ['EMP001', 'Ramesh Kumar'],
  ['EMP002', 'Anil Sharma'],
]);
const fixture = (name: string): Blob => new Blob([readFileSync(path.join(FIXTURES, name))]);

async function twoSlips(): Promise<Blob> {
  return pdfOfPages([['ID: EMP001'], ['ID: EMP002']]);
}

function request(pdf: Blob, changes: Partial<BuildRequest> = {}): BuildRequest {
  return { pdf, list, assignment: [0, 1], fileName: '{name}_{period}.pdf', period: 'Nov2026', ...changes };
}

describe('files that cannot be used', () => {
  // pdf-lib tells the console about every object it cannot parse.
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const unusable: [string, string, () => Blob][] = [
    ['a file that is not a PDF', 'not-pdf', () => new Blob(['PK\u0003\u0004 this is a spreadsheet, not a PDF'])],
    ['an empty file', 'not-pdf', () => new Blob([])],
    ['a PDF header with nothing behind it', 'damaged', () => new Blob(['%PDF-1.7\n%âãÏÓ\n'])],
    ['a PDF cut off half way', 'damaged', () => fixture('plain.pdf').slice(0, 9000)],
    ['a PDF that needs a password to open', 'password-protected', () => fixture('locked-to-open.pdf')],
    ['a PDF that opens but is locked against changes', 'password-protected', () => fixture('locked-to-edit.pdf')],
  ];

  it.each(unusable)('analysing %s fails as %s', async (_what, code, file) => {
    const failure = await analysePayslips({ pdf: file(), list }).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(PayslipError);
    expect(failure).toMatchObject({ name: 'PayslipError', code });
  });

  it.each(unusable)('building from %s fails as %s', async (_what, code, file) => {
    const failure = await buildPayslips(request(file())).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(PayslipError);
    expect(failure).toMatchObject({ code });
  });

  it('reads past a broken object that no page uses, and refuses one that a page does use', async () => {
    const document = await PDFDocument.create();
    const font = await document.embedFont(StandardFonts.Helvetica);
    for (const id of ['EMP001', 'EMP002']) document.addPage().drawText(`ID: ${id}`, { x: 50, y: 700, size: 11, font });
    const sound = await document.save({ useObjectStreams: false });
    // Appended after the end of the file, where a reader that follows the cross-reference table
    // never looks and one that reads the file from top to bottom, as pdf-lib does, runs into it.
    const broken = (number: number): Blob =>
      new Blob([new Uint8Array(sound), `\n${number} 0 obj\n<< /Type /Font /BaseFont (never closed >>\nendobj\n`]);

    const spare = broken(999);
    await expect(analysePayslips({ pdf: spare, list })).resolves.toMatchObject({ problems: [] });
    await expect(buildPayslips(request(spare))).resolves.toMatchObject({ files: [{ employee: 0 }, { employee: 1 }] });

    const used = broken(font.ref.objectNumber);
    await expect(analysePayslips({ pdf: used, list })).rejects.toMatchObject({ name: 'PayslipError', code: 'damaged' });
    await expect(buildPayslips(request(used))).rejects.toMatchObject({ name: 'PayslipError', code: 'damaged' });
  });

  it('refuses a PDF in which a page’s resources lead to another page', async () => {
    const document = await PDFDocument.create();
    const font = await document.embedFont(StandardFonts.Helvetica);
    const [first, second] = [document.addPage(), document.addPage()];
    first.drawText('ID: EMP001', { x: 50, y: 700, size: 11, font });
    second.drawText('ID: EMP002', { x: 50, y: 700, size: 11, font });
    const stamp = document.context.stream('', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 1, 1], Sibling: second.ref });
    first.node.setXObject(PDFName.of('Stamp'), document.context.register(stamp));
    first.pushOperators(drawObject('Stamp'));
    const pdf = pdfBlob(await document.save());

    await expect(analysePayslips({ pdf, list })).rejects.toMatchObject({ name: 'PayslipError', code: 'unsupported' });
    await expect(buildPayslips(request(pdf))).rejects.toMatchObject({ name: 'PayslipError', code: 'unsupported' });
  });
});

describe('requests that cannot be carried out', () => {
  it.each<[string, EmployeeList]>([
    ['names no ID or name column', { headers: ['ID'], rows: [['EMP001']] }],
    ['gives a column that is not a number', { headers: ['ID'], rows: [['EMP001']], idColumn: Number.NaN }],
    ['gives a negative column', { headers: ['ID'], rows: [['EMP001']], nameColumn: -1 }],
  ])('rejects a list that %s', async (_what, broken) => {
    const pdf = await twoSlips();

    await expect(analysePayslips({ pdf, list: broken })).rejects.toMatchObject({ code: 'invalid-list' });
    await expect(buildPayslips(request(pdf, { list: broken }))).rejects.toMatchObject({ code: 'invalid-list' });
  });

  it.each([
    ['a field the list does not have', '{surname}_{period}.pdf'],
    ['a brace that never closes', '{name_{period.pdf'],
    ['an empty field', '{}_{period}.pdf'],
  ])('rejects a file name with %s', async (_what, fileName) => {
    await expect(buildPayslips(request(await twoSlips(), { fileName }))).rejects.toMatchObject({
      code: 'invalid-template',
    });
  });

  it('rejects a file name that would show the password', async () => {
    const { pdf, list: employees, passwordColumn, pages } = loadPayroll('plain');
    const build = (fileName: string, protect: boolean): Promise<unknown> =>
      buildPayslips({
        pdf,
        list: employees,
        assignment: pages,
        fileName,
        period: 'Nov2026',
        protection: protect ? { passwordColumn, encryption: 'aes-256' } : undefined,
      });

    await expect(build('{name}_{PAN}.pdf', true)).rejects.toMatchObject({ code: 'invalid-template' });
    await expect(build('{name}_{pan}.pdf', false)).resolves.toMatchObject({ missingPassword: [] });
  });

  it('rejects an assignment made for another PDF or another list', async () => {
    const pdf = await twoSlips();

    for (const assignment of [[0], [0, 1, 1], [0, 2], [0, -1], [0, 0.5]]) {
      await expect(buildPayslips(request(pdf, { assignment }))).rejects.toMatchObject({
        code: 'assignment-mismatch',
      });
    }
  });

  it('rejects a password column that is not a column', async () => {
    const protection = { passwordColumn: 1.5, encryption: 'aes-256' as const };

    await expect(buildPayslips(request(await twoSlips(), { protection }))).rejects.toMatchObject({
      code: 'invalid-list',
    });
  });
});
