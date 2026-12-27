import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analysePayslips, readPayrollPdf } from '../src/index';
import type { EmployeeList, PayslipAnalysis } from '../src/index';
import { FIXTURES, leave, listOf, loadPayroll, pdfOfPages, slips } from './support';

/**
 * Jobs of several files in which pages were left out for a doubt, and what they still say of the others; and
 * files that hold nothing, which do not make a job of several out of one payroll.
 */
type Texts = Readonly<Record<string, readonly string[]>>;

const analyse = (list: EmployeeList, files: Texts): Promise<PayslipAnalysis> =>
  analysePayslips({ files: Object.entries(files).map(([name, texts]) => ({ name, reading: { digest: name, texts: [...texts], periods: [] } })), list });

/** The employees of the pages by file, as the list names them. Null for a page that was left out. */
function namesByFile(list: EmployeeList, { files, pages }: PayslipAnalysis): Record<string, (string | null)[]> {
  const nameOf = (employee: number | null): string | null => (employee === null ? null : list.rows[employee][1]);
  return Object.fromEntries(
    files.map(({ name, firstPage, pageCount }) => [
      name,
      pages.slice(firstPage, firstPage + pageCount).map(({ employee }) => nameOf(employee)),
    ]),
  );
}

/** A payslip in the form of one of two programs, as text. */
const page = (form: 'acme' | 'beta', id: string, name: string, days: number, ...more: string[]): string =>
  [
    form === 'acme' ? 'Acme Mills Private Limited Payslip for October 2026' : 'Beta Textiles Wage slip October 2026',
    `Employee number: ${id}`,
    `Employee name: ${name}`,
    `Present ${days} days`,
    form === 'acme'
      ? 'Basic House rent Conveyance Provident fund Professional tax Net pay'
      : 'Gross earnings Deductions Advance recovered Balance payable Signature Overtime Canteen',
    ...more,
  ].join('\n');
const balance = (...more: string[]): string => ['Leave balance statement', 'Casual 5.5 Sick 27.5', ...more].join('\n');

describe('a page that was left out for a doubt', () => {
  it('counts in how many payslips others get, or those with two would be the usual', async () => {
    const list = listOf([['1001', 'Sunil Das'], ['1002', 'Maria Das Mistry'], ['1003', 'Venkata Iyer'], ['1004', 'Meera Iyer'], ['', 'Arun Bose'], ['1006', 'Sunil Joshi'], ['1007', 'Ramesh Nair']]);
    const analysis = await analyse(list, {
      'October A.pdf': [
        page('acme', '1002', 'M. Das Mistry', 23),
        balance('Page 2 of 2'),
        // Sunil Joshi's, with the ID and the name of his manager.
        page('acme', '1006', 'S. Joshi', 26, 'Reporting to: Maria Das Mistry (1002)'),
        balance('Sunil Joshi'),
        page('acme', '1004', 'M. Iyer', 24),
        balance(),
      ],
      'October B.pdf': [
        page('acme', '1003', 'V. Iyer', 26),
        balance(),
        page('acme', '1005', 'A. Bose', 23),
        balance('Arun Bose'),
        page('acme', '1007', 'R. Nair', 25),
        balance('Ramesh Nair'),
      ],
    });

    const [first, , third] = namesByFile(list, analysis)['October A.pdf'];
    expect([first, third]).toEqual([null, null]);
    expect(analysis.problems.find(({ employees }) => employees[0] === 1)).toMatchObject({ kind: 'surplus-payslips', payslips: [0, 2] });
  });

  it('does not make two the usual where it is a second page, as at the start of a part of a payroll cut in three', async () => {
    const list = listOf([['EMP001', 'Ramesh Kumar'], ['EMP002', 'Priya Nair'], ['EMP003', 'Anil Sharma'], ['EMP004', 'Meera Das'], ['EMP005', 'Kavita Rao'], ['EMP006', 'Sunil Iyer']]);
    const own = (id: number, name: string): string => page('acme', `EMP00${id}`, name, 24);
    // Zubin Mistry is not on the list. His payslip has the ID of his manager, or the ID and the name.
    for (const manager of ['EMP001', 'Ramesh Kumar (EMP001)']) {
      const pages = [own(1, 'Ramesh Kumar'), page('acme', 'EMP099', 'Zubin Mistry', 24, `Reporting to: ${manager}`)];
      for (const [index, [, name]] of list.rows.entries()) if (index > 0) pages.push(own(index + 1, name), balance(name));
      for (const cuts of [[3, 7], [5, 9]]) {
        const [first, second] = cuts;
        const files = { 'part 1.pdf': pages.slice(0, first), 'part 2.pdf': pages.slice(first, second), 'part 3.pdf': pages.slice(second) };
        const analysis = await analyse(list, files);

        expect(namesByFile(list, analysis)['part 1.pdf'].slice(0, 3)).toEqual([null, null, 'Priya Nair']);
        expect(analysis.problems.find(({ kind }) => kind === 'surplus-payslips')).toMatchObject({ pages: [0, 1], employees: [0] });
      }
    }
  });

  it('nor a cover letter before every payslip, by which everybody would get two', async () => {
    const list = listOf([['1001', 'Arun Menon'], ['1002', 'Maria Kumar'], ['1003', 'Maria Rao'], ['1004', 'Ramesh Das Singh']]);
    const letter = (name: string): string => `Acme Mills Private Limited\nDear ${name},\nyour payslip for October 2026 is attached. Keep it for your records.\nPayroll department`;
    const analysis = await analyse(list, {
      'October A.pdf': [
        ...[letter('Arun Menon'), page('acme', '1001', 'Arun Menon', 26), balance()],
        ...[letter('Maria Kumar'), page('acme', '1002', 'M. Kumar', 24), balance()],
        ...[letter('Maria Rao'), page('acme', '1003', 'Maria Rao', 23), balance('Carried forward 1007')],
      ],
      'October B.pdf': [
        ...[letter('Ramesh Das Singh'), page('acme', '1004', 'Ramesh Das Singh', 26), balance('Ramesh Das Singh', 'Page 2 of 2')],
        // Lakshmi Pillai is not on the list.
        ...[letter('Lakshmi Pillai'), page('acme', '1005', 'Lakshmi Pillai', 26, 'Reporting to: Ramesh Das Singh (1004)'), balance('Lakshmi Pillai')],
      ],
    });

    expect(namesByFile(list, analysis)['October B.pdf'].slice(4)).toEqual([null, null]);
  });

  it('counts though the page and its file have a longer name: the list may only write it shorter', async () => {
    const list: EmployeeList = { headers: ['Name'], rows: [['Anil Sharma'], ['Meera Das'], ['Priya Nair'], ['Ramesh Kumar']], nameColumn: 0 };
    const own = (name: string, ...more: string[]): string[] => [page('acme', '', name, 24, ...more).replace('Employee number: \n', '')];
    const others = { 'Anil Sharma.pdf': own('Anil Sharma'), 'Meera Das.pdf': own('Meera Das'), 'Priya Nair.pdf': own('Priya Nair') };
    // Ramesh Kumar's own payslip has his full name. The scan is of somebody who is not on the list and reports to him.
    const analysis = await analyse(list, {
      ...others,
      'Ramesh Kumar Singh.pdf': own('Ramesh Kumar Singh'),
      'scan0005.pdf': own('Zubin Mistry', 'Reporting to: Ramesh Kumar'),
    });

    expect(analysis.pages.map(({ employee }) => employee)).toEqual([0, 1, 2, null, null]);
    expect(analysis.problems.map(({ kind, employees }) => [kind, employees])).toEqual([['other-file-name', [3]], ['surplus-payslips', [3]]]);
  });

  it('counts beside the only page that somebody has, whatever that page reads like', async () => {
    const list = listOf([['EMP001', 'Ramesh Kumar'], ['EMP002', 'Anil Sharma'], ['EMP003', 'Meera Das'], ['EMP004', 'Kavita Rao'], ['26', 'Priya Nair']]);
    const byName = (name: string): string => page('acme', '', name, 24).replace('Employee number: \n', '');
    const analysis = await analyse(list, {
      'a.pdf': [page('acme', 'EMP001', 'Ramesh Kumar', 24), page('acme', 'EMP002', 'Anil Sharma', 24)],
      'b.pdf': [byName('Meera Das'), byName('Kavita Rao')],
      'c.pdf': [balance('Priya Nair')],
      // Zubin Mistry is not on the list, and worked as many days as Priya Nair has for a number.
      'd.pdf': [page('acme', 'EMP099', 'Zubin Mistry', 26)],
    });

    expect(namesByFile(list, analysis)).toEqual({ 'a.pdf': ['Ramesh Kumar', 'Anil Sharma'], 'b.pdf': ['Meera Das', 'Kavita Rao'], 'c.pdf': [null], 'd.pdf': [null] });
    expect(analysis.problems.filter(({ kind }) => kind === 'surplus-payslips')).toMatchObject([{ payslips: [4, 5], employees: [4] }]);
  });

  it('tells what payslips read like, where the others of its form were left out too', async () => {
    const list = listOf([['20', 'Kavita Rao'], ['21', 'Sunil Singh'], ['22', 'Arun Menon'], ['23', 'Kiran Nair Pillai'], ['24', 'Maria Joshi Pillai']]);
    const analysis = await analyse(list, {
      'Kavita Rao.pdf': [page('beta', '20', 'K. Rao', 25)],
      'payroll.pdf': [
        page('beta', '24', 'M. Joshi Pillai', 24),
        balance(),
        page('acme', '21', 'S. Singh', 26),
        page('acme', '23', 'Kiran Nair Pillai', 25),
        // Asha Pillai is not on the list, and worked 23 days.
        page('beta', '27', 'Asha Pillai', 23),
        page('acme', '22', 'A. Menon', 20),
        page('acme', '25', 'Anil Pillai', 27),
      ],
    });

    expect(namesByFile(list, analysis)['payroll.pdf'][4]).toBeNull();
    expect(analysis.problems.filter(({ kind }) => kind === 'surplus-payslips')).toMatchObject([{ payslips: [4, 5], employees: [3] }]);
  });

  it('tells nothing where it stands behind a page that is filed, as a second page does', async () => {
    // The leave statements have a number that is somebody's, and that of the third its owner's. 3 and 4 have to wait: two pages have their number.
    const list: EmployeeList = { headers: ['ID'], rows: [['1'], ['2'], ['3'], ['4'], ['5'], ['6'], ['7']], idColumn: 0 };
    const analysis = await analyse(list, {
      'a.pdf': [page('acme', '1', 'Somebody', 40), balance('Page 3')],
      'b.pdf': [page('acme', '2', 'Somebody', 40), balance('Page 4')],
      'c.pdf': [page('acme', '5', 'Somebody', 40), balance('Page 5')],
      'd.pdf': [page('acme', '3', 'Somebody', 40)],
      'e.pdf': [page('acme', '4', 'Somebody', 40)],
      // Most have one payslip, or two would be the usual.
      'f.pdf': [page('acme', '6', 'Somebody', 40)],
      'g.pdf': [page('acme', '7', 'Somebody', 40)],
    });

    expect(analysis.pages.map(({ employee }) => employee)).toEqual([0, null, 1, null, 4, 4, null, null, 5, 6]);
  });
});

describe('a page before somebody’s payslip', () => {
  const list = listOf([['EMP101', 'Kiran Pillai'], ['EMP103', 'Kiran Singh'], ['EMP104', 'Anil Sharma'], ['EMP105', 'Ravi Pillai'], ['EMP106', 'Kavita Joshi']]);
  const files = (before: string): Texts => ({
    'payroll.pdf': [page('acme', 'EMP101', 'K. Pillai', 21), page('acme', 'EMP103', 'K. Singh', 26), before, page('acme', 'EMP104', 'Anil Sharma', 26), page('acme', 'EMP105', 'Ravi Pillai', 23)],
    'Kavita Joshi.pdf': [page('acme', 'EMP106', 'Kavita Joshi', 23)],
  });

  it('may be the last of the payslip before it, though it has their ID', async () => {
    const analysis = await analyse(list, files(balance('Carried forward EMP104')));

    expect(namesByFile(list, analysis)['payroll.pdf']).toEqual(['Kiran Pillai', 'Kiran Singh', null, null, 'Ravi Pillai']);
    expect(analysis.problems[0]).toMatchObject({ kind: 'surplus-payslips', pages: [2, 3], payslips: [2, 3], employees: [2] });
  });

  it('is theirs where it has both, and nobody’s where it has nothing', async () => {
    const theirs = await analyse(list, files(balance('EMP104 Anil Sharma')));
    expect(namesByFile(list, theirs)['payroll.pdf'].slice(1, 4)).toEqual(['Kiran Singh', 'Anil Sharma', 'Anil Sharma']);
    const plain = await analyse(list, files(balance()));
    expect(namesByFile(list, plain)['payroll.pdf'].slice(1, 4)).toEqual(['Kiran Singh', 'Kiran Singh', 'Anil Sharma']);
  });
});

describe('a file in which nothing matches anybody', () => {
  const nothing: [string, string[]][] = [
    ['a blank page', ['  ']],
    ['no page', []],
    ['a letter', ['To whom it may concern\nThe office is closed on Friday']],
  ];

  it.each(nothing)('leaves one payroll what it is without it: %s', async (_what, texts) => {
    const payrolls = readdirSync(FIXTURES).filter((name) => name.endsWith('.json')).map((name) => loadPayroll(name.slice(0, -5)));
    expect(payrolls.length).toBeGreaterThan(2);
    for (const { pdf, list: full } of payrolls) {
      const reading = await readPayrollPdf(pdf);
      for (const list of [full, { ...full, nameColumn: undefined }]) {
        const alone = await analysePayslips({ files: [{ name: 'payroll.pdf', reading }], list });
        for (const name of ['a.pdf', 'z.pdf']) {
          const beside = { name, reading: { digest: name, texts, periods: [] } };
          const files = [beside, { name: 'payroll.pdf', reading }].sort((a, b) => (a.name < b.name ? -1 : 1));
          const both = await analysePayslips({ files, list });
          const { firstPage, pageCount } = both.files.find((file) => file.name === 'payroll.pdf') ?? { firstPage: 0, pageCount: 0 };

          expect(both.pages.slice(firstPage, firstPage + pageCount)).toEqual(alone.pages);
        }
      }
    }
  });

  it('keeps the rules that one PDF has always had, by which a number alone decides on a short payslip', async () => {
    const terse = (id: string, name: string, department: string): string => `Emp No: ${id}\nName: ${name}\nDept: ${department}\nNet pay: 18,400.00`;
    const list: EmployeeList = { headers: ['ID'], rows: [['41'], ['42']], idColumn: 0 };
    const [one, other] = [terse('41', 'Ramesh Kumar', 'Weaving Shed'), terse('42', 'Kavita Fernandes', 'Accounts Office')];

    expect((await analyse(list, { 'payroll.pdf': [one, other], 'z.pdf': [''] })).pages.map(({ employee }) => employee)).toEqual([0, 1, null]);
    expect((await analyse(list, { 'a.pdf': [one], 'b.pdf': [other], 'z.pdf': [''] })).pages.map(({ employee }) => employee)).toEqual([null, null, null]);
  });

  it('does not have the names of the files say whose a page is, as two files with payslips do', async () => {
    const list = listOf([['EMP001', 'Ramesh Kumar'], ['EMP002', 'Anil Sharma'], ['EMP003', 'Priya Nair']]);
    const misnamed = { 'Priya Nair.pdf': [page('acme', 'EMP001', 'Ramesh Kumar', 24)] };
    const besideLetter = await analyse(list, { ...misnamed, 'letter.pdf': ['To whom it may concern\nThe office is closed on Friday'] });
    const besidePayslip = await analyse(list, { ...misnamed, 'Anil Sharma.pdf': [page('acme', 'EMP002', 'Anil Sharma', 24)] });

    expect(namesByFile(list, besideLetter)['Priya Nair.pdf']).toEqual(['Ramesh Kumar']);
    expect(namesByFile(list, besidePayslip)['Priya Nair.pdf']).toEqual([null]);
  });

  it('is still a file of its own: what is in it continues nobody’s payslip', async () => {
    const reading = await readPayrollPdf(await pdfOfPages([...slips([['EMP001', 'Ramesh Kumar'], ['EMP002', 'Anil Sharma']])]));
    const letter = await readPayrollPdf(await pdfOfPages([leave('Casual 4')]));
    const list = listOf([['EMP001', 'Ramesh Kumar'], ['EMP002', 'Anil Sharma']]);
    const { pages, problems } = await analysePayslips({ files: [{ name: 'payroll.pdf', reading }, { name: 'z.pdf', reading: letter }], list });

    expect(pages.map(({ employee }) => employee)).toEqual([0, 1, null]);
    expect(problems[0].message).toBe('z.pdf matches no one on the list and will be left out.');
  });
});
