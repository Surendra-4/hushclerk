import { describe, expect, it } from 'vitest';
import { previewFileNames } from '../src/index';
import type { EmployeeList } from '../src/index';
import { analysePdf, buildFromPdf, loadPayroll, pdfOfPages } from './support';
import type { PdfOrder } from './support';

const HEADERS = ['Emp Code', 'Employee Name', 'Department'];

const listOf = (rows: string[][], headers = HEADERS): EmployeeList => ({ headers, rows, idColumn: 0, nameColumn: 1 });

/** The names a preview gives, as the build reports its files. */
function previewed(request: Omit<PdfOrder, 'pdf'>): { employee: number; fileName: string }[] {
  const { fault, names } = previewFileNames(request);
  expect(fault).toBeNull();
  return names;
}

/**
 * The file names a build gives the rows of a list, one page each. The preview is asked the same
 * and must have said the same of every file.
 */
async function fileNames(rows: string[][], fileName = '{name}_{period}.pdf', period = 'Nov2026'): Promise<string[]> {
  const request = { list: listOf(rows), assignment: rows.map((_, row) => row), fileName, period };
  const built = await buildFromPdf({ pdf: await pdfOfPages(rows.map(() => ['Payslip'])), ...request });
  expect(previewed(request)).toEqual(built.files.map((file) => ({ employee: file.employee, fileName: file.fileName })));
  return built.files.map((file) => file.fileName);
}

describe('naming the files', () => {
  it('fills in the name and the period, each as one word', async () => {
    expect(await fileNames([['EMP001', 'Ramesh Kumar']])).toEqual(['Ramesh_Kumar_Nov2026.pdf']);
    expect(await fileNames([['EMP001', ' Ramesh   Kumar ']], '{name} - {period}.pdf', 'November 2026')).toEqual([
      'Ramesh_Kumar - November_2026.pdf',
    ]);
  });

  it('takes any column by its heading, whatever the case, and adds .pdf', async () => {
    const rows = [['EMP001', 'Ramesh Kumar', 'Weaving']];

    expect(await fileNames(rows, '{department}_{ID}_{employee  NAME}')).toEqual(['Weaving_EMP001_Ramesh_Kumar.pdf']);
    expect(await fileNames(rows, '{Emp Code}.PDF')).toEqual(['EMP001.pdf']);
    expect(await fileNames(rows, '{name}}_{period}')).toEqual(['Ramesh_Kumar}_Nov2026.pdf']);
  });

  it('replaces what Windows and macOS do not allow in a name', async () => {
    const [name] = await fileNames([['EMP001', 'Rao/Reddy: "Sr" <a|b>?*\\\u0007']], '{name}_{period}', '11/2026');

    expect(name).toBe('Rao-Reddy-_-Sr-_-a-b-----_11-2026.pdf');
  });

  it('keeps clear of device names, hidden files and trailing dots', async () => {
    const names = await fileNames(
      [
        ['1', 'CON'],
        ['2', 'nul'],
        ['3', 'Com1'],
        ['4', 'Conrad'],
        ['5', '..profile..'],
        ['6', 'LPT1.backup'],
      ],
      '{name}',
    );

    expect(names).toEqual(['_CON.pdf', '_nul.pdf', '_Com1.pdf', 'Conrad.pdf', 'profile.pdf', '_LPT1.backup.pdf']);
  });

  it('numbers files that would otherwise share a name, also when only the case differs', async () => {
    const names = await fileNames([
      ['1', 'Ramesh Kumar'],
      ['2', 'RAMESH KUMAR'],
      ['3', 'Ramesh Kumar'],
      ['4', ''],
      ['5', ''],
    ]);

    expect(names).toEqual([
      'Ramesh_Kumar_Nov2026.pdf',
      'RAMESH_KUMAR_Nov2026_2.pdf',
      'Ramesh_Kumar_Nov2026_3.pdf',
      '_Nov2026.pdf',
      '_Nov2026_2.pdf',
    ]);
    expect(await fileNames([['1', ''], ['2', '']], '{name}')).toEqual(['payslip.pdf', 'payslip_2.pdf']);
    expect(await fileNames([['1', 'A'], ['2', 'B']], 'payslip')).toEqual(['payslip.pdf', 'payslip_2.pdf']);
  });

  it('keeps names in other scripts, composed, and within what a file system takes', async () => {
    const decomposed = 'Jose\u0301 Garci\u0301a';
    const long = 'Venkata Subramanian '.repeat(20);
    const names = await fileNames([
      ['1', 'रमेश कुमार'],
      ['2', decomposed],
      ['3', long],
      ['4', 'राजेश्वरी '.repeat(30)],
    ]);

    expect(names[0]).toBe('रमेश_कुमार_Nov2026.pdf');
    expect(names[1]).toBe('José_García_Nov2026.pdf');
    for (const name of names) {
      expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(255);
      expect(name.endsWith('.pdf')).toBe(true);
      expect(name).toBe(name.normalize('NFC'));
    }
    expect(names[2].startsWith('Venkata_Subramanian_Venkata')).toBe(true);
  });
});

describe('a field that is empty in every file', () => {
  const anil = [['EMP001', 'Anil Kumar', '']];

  it('goes with the separator beside it, as {period} does where there is none', async () => {
    expect(await fileNames(anil, '{name}_{period}.pdf', '')).toEqual(['Anil_Kumar.pdf']);
    expect(await fileNames(anil, '{name}_{period}.pdf', '   ')).toEqual(['Anil_Kumar.pdf']);
  });

  it.each([
    ['{period}_{name}', 'Anil_Kumar.pdf'],
    ['{name} - {period}.pdf', 'Anil_Kumar.pdf'],
    ['{name}.{period}.pdf', 'Anil_Kumar.pdf'],
    ['{period}. {name}', 'Anil_Kumar.pdf'],
    ['{name}_{department}', 'Anil_Kumar.pdf'],
    // Between two others one separator stays: the one that stood before what follows.
    ['{name}_{period}_{id}', 'Anil_Kumar_EMP001.pdf'],
    ['{name} - {period} - {id}', 'Anil_Kumar - EMP001.pdf'],
    ['{name}_{period}-{id}', 'Anil_Kumar-EMP001.pdf'],
    ['{name}_{period}{id}', 'Anil_Kumar_EMP001.pdf'],
    ['{name}{period}_{id}', 'Anil_Kumar_EMP001.pdf'],
    ['{name}_{period}_{department}_{id}', 'Anil_Kumar_EMP001.pdf'],
    ['{name}_{period}_payslip', 'Anil_Kumar_payslip.pdf'],
    ['{name}_payslip_{period}', 'Anil_Kumar_payslip.pdf'],
    ['_{period}_{name}_{period}_', 'Anil_Kumar.pdf'],
    // What a file system refuses is written as a hyphen, which is a separator like another.
    ['{name}/{period}', 'Anil_Kumar.pdf'],
    ['{period}: {name}', 'Anil_Kumar.pdf'],
    ['{period}', 'payslip.pdf'],
  ])('%s is named %s', async (pattern, expected) => {
    expect(await fileNames(anil, pattern, '')).toEqual([expected]);
  });

  it.each([
    ['{name} ({period}).pdf', 'Anil_Kumar.pdf'],
    ['{name} [{period}]', 'Anil_Kumar.pdf'],
    ['{name}({period})', 'Anil_Kumar.pdf'],
    ['({period}) {name}', 'Anil_Kumar.pdf'],
    // The brackets go with a separator beside them, as the field alone would.
    ['{name} ({period}) {id}', 'Anil_Kumar EMP001.pdf'],
    ['{name}_({period})_{id}', 'Anil_Kumar_EMP001.pdf'],
    ['{name} - ({department}) - {id}', 'Anil_Kumar - EMP001.pdf'],
    // Several empty fields and the separators between them, and a pair inside a pair.
    ['{name} ({period} - {department})', 'Anil_Kumar.pdf'],
    ['{name} ({period}/{department})', 'Anil_Kumar.pdf'],
    ['{name} [({period})]', 'Anil_Kumar.pdf'],
    ['{name} ({period}) ({id})', 'Anil_Kumar (EMP001).pdf'],
    ['({period})', 'payslip.pdf'],
    // En and em dashes part words as a hyphen does.
    ['{name} – {period}.pdf', 'Anil_Kumar.pdf'],
    ['{name} — {period}', 'Anil_Kumar.pdf'],
    ['{period}–{name}', 'Anil_Kumar.pdf'],
    ['{name} – {period} – {id}', 'Anil_Kumar – EMP001.pdf'],
  ])('%s is named %s, and keeps no mark of the empty field', async (pattern, expected) => {
    expect(await fileNames(anil, pattern, '')).toEqual([expected]);
  });

  it.each([
    // A field with something to say, no field at all, or other words: the pair stays.
    ['{name} ({id})', 'Anil_Kumar (EMP001).pdf'],
    ['{name} ()', 'Anil_Kumar ().pdf'],
    ['{name} () {period}', 'Anil_Kumar ().pdf'],
    ['{name} (-) {id}', 'Anil_Kumar (-) EMP001.pdf'],
    // Brackets that do not make a pair, and marks that are not one of the two.
    ['{name} ({period}]', 'Anil_Kumar (].pdf'],
    ['{name} – {id}', 'Anil_Kumar – EMP001.pdf'],
  ])('%s is named %s', async (pattern, expected) => {
    expect(await fileNames(anil, pattern, '')).toEqual([expected]);
  });

  it('keeps a pair of brackets where only one file of several has nothing in it, and tells namesakes apart', async () => {
    const rows = [
      ['EMP001', 'Anil Kumar', 'Weaving'],
      ['EMP002', 'Ravi', ''],
    ];
    expect(await fileNames(rows, '{name} ({department})', '')).toEqual(['Anil_Kumar (Weaving).pdf', 'Ravi ().pdf']);

    const namesakes = [
      ['EMP001', 'Anil Kumar'],
      ['EMP002', 'Anil Kumar'],
    ];
    expect(await fileNames(namesakes, '{name} ({period})', '')).toEqual(['Anil_Kumar.pdf', 'Anil_Kumar_2.pdf']);
  });

  it('leaves every other separator of the pattern as it was typed', async () => {
    expect(await fileNames(anil, '_{name}__{id}-', '')).toEqual(['_Anil_Kumar__EMP001-.pdf']);
    expect(await fileNames(anil, '_{name}__{period}__{id}', '')).toEqual(['_Anil_Kumar__EMP001.pdf']);
  });

  it('is told from a blank cell: where one file of several has nothing, its separators stay', async () => {
    const rows = [
      ['EMP001', 'Anil Kumar', 'Weaving'],
      ['EMP002', 'Ravi', ''],
    ];

    expect(await fileNames(rows, '{name}_{department}', '')).toEqual(['Anil_Kumar_Weaving.pdf', 'Ravi_.pdf']);
    expect(await fileNames(rows, '{name}_{department}_{period}', 'Nov2026')).toEqual([
      'Anil_Kumar_Weaving_Nov2026.pdf',
      'Ravi__Nov2026.pdf',
    ]);
    expect(await fileNames(rows, '{name}_{department}_{period}', '')).toEqual(['Anil_Kumar_Weaving.pdf', 'Ravi_.pdf']);
  });

  it('is judged by the employees who get a file, not by the whole list', async () => {
    const list = listOf([
      ['EMP001', 'Anil Kumar', ''],
      ['EMP002', 'Ravi', 'Weaving'],
    ]);
    const request = { list, fileName: '{name}_{department}', period: '' };
    const named = (assignment?: number[]): string[] =>
      previewFileNames({ ...request, assignment }).names.map(({ fileName }) => fileName);

    // While no page is assigned every employee is named, and one of them has a department.
    expect(named()).toEqual(['Anil_Kumar_.pdf', 'Ravi_Weaving.pdf']);
    expect(named([0])).toEqual(['Anil_Kumar.pdf']);
    const built = await buildFromPdf({ pdf: await pdfOfPages([['Payslip']]), ...request, assignment: [0] });
    expect(built.files.map(({ fileName }) => fileName)).toEqual(['Anil_Kumar.pdf']);
  });

  it('numbers namesakes by the names as they are written', async () => {
    const rows = [
      ['EMP001', 'Anil Kumar'],
      ['EMP002', 'Anil Kumar'],
    ];

    expect(await fileNames(rows, '{name}_{period}', '')).toEqual(['Anil_Kumar.pdf', 'Anil_Kumar_2.pdf']);
  });
});

describe('the names a preview gives before anything is built', () => {
  it('are those of every employee of the list while no page is assigned', () => {
    const list = listOf([['EMP001', 'Ramesh Kumar'], ['', ''], ['EMP003', ''], [], ['', 'Ramesh Kumar']]);

    expect(previewFileNames({ list, fileName: '{name}_{period}', period: 'Nov2026' })).toMatchObject({
      fault: null,
      names: [
        { employee: 0, fileName: 'Ramesh_Kumar_Nov2026.pdf' },
        { employee: 2, fileName: '_Nov2026.pdf' },
        { employee: 4, fileName: 'Ramesh_Kumar_Nov2026_2.pdf' },
      ],
    });
  });

  it('are those of the employees who have pages, in list order, once pages are assigned', async () => {
    const rows = [
      ['EMP001', 'Ramesh Kumar'],
      ['EMP002', 'Anil Sharma'],
      ['EMP003', 'Ramesh Kumar'],
      ['EMP004', 'Ramesh Kumar'],
    ];
    const request = { list: listOf(rows), assignment: [3, null, 0, 3, null], fileName: '{name}', period: '' };

    const built = await buildFromPdf({ pdf: await pdfOfPages(request.assignment.map(() => ['Payslip'])), ...request });

    expect(previewed(request)).toEqual([
      { employee: 0, fileName: 'Ramesh_Kumar.pdf' },
      { employee: 3, fileName: 'Ramesh_Kumar_2.pdf' },
    ]);
    expect(built.files.map(({ employee, fileName, pages }) => ({ employee, fileName, pages }))).toEqual([
      { employee: 0, fileName: 'Ramesh_Kumar.pdf', pages: [2] },
      { employee: 3, fileName: 'Ramesh_Kumar_2.pdf', pages: [0, 3] },
    ]);
  });

  it.each(['plain', 'two-page', 'cover', 'problems', 'same-number-twice', 'initials'])(
    'are the names the build writes for the %s payroll',
    async (name) => {
      const { pdf, list } = loadPayroll(name);
      const analysis = await analysePdf({ pdf, list });
      const request = {
        list,
        assignment: analysis.pages.map((page) => page.employee),
        fileName: '{name}_{Department}_{period}.pdf',
        period: analysis.period?.label ?? '',
      };

      const built = await buildFromPdf({ pdf, ...request });

      expect(built.files.length).toBeGreaterThanOrEqual(9);
      expect(previewed(request)).toEqual(built.files.map(({ employee, fileName }) => ({ employee, fileName })));
    },
  );

  it('do not change with the passwords: a namesake keeps their number when the first one gets no file', async () => {
    const { pdf, list, passwordColumn, pages } = loadPayroll('plain');
    for (const row of [4, 5, 6]) list.rows[row][1] = 'Asha Rao';
    list.rows[4][passwordColumn] = '';
    list.rows[5][passwordColumn] = 'Müller';
    const request = {
      list,
      assignment: pages,
      fileName: '{name}',
      period: '',
      protection: { passwordColumn, encryption: 'aes-256' as const, leaveUnlocked: [5] },
    };

    const built = await buildFromPdf({ pdf, ...request });
    const names = previewed(request);

    expect(built.missingPassword).toEqual([4]);
    expect(names.slice(4, 7)).toEqual([
      { employee: 4, fileName: 'Asha_Rao.pdf' },
      { employee: 5, fileName: 'Asha_Rao_2.pdf' },
      { employee: 6, fileName: 'Asha_Rao_3.pdf' },
    ]);
    // Everyone who has pages is named; the build writes all of them but the one left out.
    expect(names.filter(({ employee }) => employee !== 4)).toEqual(
      built.files.map(({ employee, fileName }) => ({ employee, fileName })),
    );
    expect(previewed({ ...request, protection: undefined })).toEqual(names);
  });

  it('rejects what the build rejects in a list or an assignment', () => {
    const list = listOf([['EMP001', 'Ramesh Kumar']]);
    const preview = (request: Parameters<typeof previewFileNames>[0]) => () => previewFileNames(request);

    expect(preview({ list: { headers: HEADERS, rows: list.rows }, fileName: '{name}', period: '' })).toThrow(
      expect.objectContaining({ name: 'PayslipError', code: 'invalid-list' }),
    );
    expect(preview({ list, fileName: '{name}', period: '', assignment: [0, 1] })).toThrow(
      expect.objectContaining({ code: 'assignment-mismatch' }),
    );
    expect(
      preview({ list, fileName: '{name}', period: '', protection: { passwordColumn: -1, encryption: 'aes-256' } }),
    ).toThrow(expect.objectContaining({ code: 'invalid-list' }));
  });
});

describe('a pattern the build would reject', () => {
  const list = listOf([['EMP001', 'Ramesh Kumar', 'Weaving', 'DXHLX6186J']], [...HEADERS, 'PAN']);
  const locked = { passwordColumn: 3, encryption: 'aes-256' as const };

  it.each([
    ['{surname}_{period}.pdf', undefined, { kind: 'unknown-field', field: 'surname' }],
    ['{name_{period.pdf', undefined, { kind: 'unclosed' }],
    ['{name}_{ period', undefined, { kind: 'unclosed' }],
    ['{}_{period}.pdf', undefined, { kind: 'unknown-field', field: '' }],
    ['{  }.pdf', undefined, { kind: 'unknown-field', field: '  ' }],
    ['{name}_{pan}.pdf', locked, { kind: 'password-field', field: 'pan' }],
  ])('%s: the preview says what is wrong, in the words the build rejects it with', async (fileName, protection, fault) => {
    const request = { list, assignment: [0], fileName, period: 'Nov2026', protection };

    const preview = previewFileNames(request);
    const failure = await buildFromPdf({ pdf: await pdfOfPages([['Payslip']]), ...request }).catch(
      (error: unknown) => error,
    );

    expect(preview).toMatchObject({ fault, names: [] });
    expect(preview.fault?.message).toMatch(/^The file name .+\.$/);
    expect(failure).toMatchObject({ name: 'PayslipError', code: 'invalid-template', message: preview.fault?.message });
  });

  it('is fine once the files are not locked with that column', () => {
    const request = { list, fileName: '{name}_{pan}.pdf', period: '' };

    expect(previewFileNames(request)).toMatchObject({
      fault: null,
      names: [{ employee: 0, fileName: 'Ramesh_Kumar_DXHLX6186J.pdf' }],
    });
    expect(previewFileNames({ ...request, protection: locked }).fault?.message).toBe(
      'The file name uses {pan}, which is the password column: every file would carry its own password in its name.',
    );
  });
});

describe('the fields a pattern can use', () => {
  const fields = (list: EmployeeList, passwordColumn?: number): string[] =>
    previewFileNames({
      list,
      fileName: '',
      period: '',
      protection: passwordColumn === undefined ? undefined : { passwordColumn, encryption: 'aes-256' },
    }).fields;

  it('are name, id and period, then the other columns by their headings', () => {
    expect(fields(listOf([], [...HEADERS, 'PAN']))).toEqual(['name', 'id', 'period', 'Department', 'PAN']);
  });

  it('leave out the password column, and name or id when the list has no such column', () => {
    expect(fields(listOf([], [...HEADERS, 'PAN']), 3)).toEqual(['name', 'id', 'period', 'Department']);
    expect(fields({ headers: ['Emp Code', 'Site'], rows: [], idColumn: 0 })).toEqual(['id', 'period', 'Site']);
  });

  it('leave out a heading that no field can reach', () => {
    const list = listOf([], ['Code', 'Name', 'Period', ' Site ', 'SITE', '', 'Grade {A}', 'name']);

    expect(fields(list)).toEqual(['name', 'id', 'period', 'Site']);
  });

  it('are offered even while the pattern is at fault, and are all fields a build takes', async () => {
    const list = listOf([['EMP001', 'Ramesh Kumar', 'Weaving', 'DXHLX6186J']], [...HEADERS, 'PAN']);
    const offered = previewFileNames({ list, fileName: '{nonsense', period: '' }).fields;
    const fileName = offered.map((field) => `{${field}}`).join('_');

    const built = await buildFromPdf({
      pdf: await pdfOfPages([['Payslip']]),
      list,
      assignment: [0],
      fileName,
      period: 'Nov2026',
    });

    expect(offered).toEqual(['name', 'id', 'period', 'Department', 'PAN']);
    expect(built.files[0].fileName).toBe('Ramesh_Kumar_EMP001_Nov2026_Weaving_DXHLX6186J.pdf');
  });
});
