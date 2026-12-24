import { describe, expect, it } from 'vitest';
import { analysePayslips } from '../src/index';
import type { EmployeeList, PayslipAnalysis } from '../src/index';
import type { Line } from './support';
import { flagged, listOf, pdfOfPages } from './support';

async function analyse(list: EmployeeList, pages: readonly (readonly Line[])[]): Promise<PayslipAnalysis> {
  return analysePayslips({ pdf: await pdfOfPages(pages), list });
}

const owners = (analysis: PayslipAnalysis): (number | null)[] => analysis.pages.map((page) => page.employee);
const reasons = (analysis: PayslipAnalysis): (string | null)[] => analysis.pages.map((page) => page.reason);

describe('matching an ID', () => {
  const idsOnly = (ids: string[]): EmployeeList => ({ headers: ['ID'], rows: ids.map((id) => [id]), idColumn: 0 });

  it('takes an ID as a whole token, not as the start or the inside of a longer one', async () => {
    const analysis = await analyse(idsOnly(['1023', '10234', 'EMP001']), [
      ['Account 501010230077', 'Net pay 1,023.00', 'Gross 1023.50', 'PF no MH/0012/1023', 'Code TEMP0012 XEMP001 EMP0011'],
      ['Emp No: 10234'],
      ['Emp No: 1023'],
      ['Employee ID: EMP001'],
    ]);

    expect(owners(analysis)).toEqual([null, 1, 0, 2]);
    expect(flagged(analysis)).toEqual([{ kind: 'unmatched-page', pages: [0], employees: [] }]);
  });

  it('ignores case, spacing and the kind of dash', async () => {
    const analysis = await analyse(idsOnly(['EMP 001', 'emp002', 'Tcs/1044', '77 12', 'HR-0042']), [
      ['Code: emp001'],
      ['Code: EMP 002'],
      ['Code: TCS / 1044'],
      ['Code: tcs/1044'],
      ['Code: 7712'],
      ['Code: 77 12'],
      ['Code: HR\u20130042'],
    ]);

    expect(owners(analysis)).toEqual([0, 1, 2, 2, 3, 3, 4]);
    expect(analysis.pages.every((page) => page.reason === 'id')).toBe(true);
  });

  it('reads an ID of digits as a number, whichever side prints zeros in front of it', async () => {
    const analysis = await analyse(idsOnly(['42', '0057', '00 91']), [
      ['Emp No: 0042'],
      ['Emp No: 000042'],
      ['Emp No: 42'],
      ['Emp No: 57'],
      ['Emp No: 000057'],
      ['Emp No: 0057'],
      ['Emp No: 91'],
      ['Emp No: 0091'],
    ]);

    expect(owners(analysis)).toEqual([0, 0, 0, 1, 1, 1, 2, 2]);
    expect(analysis.problems).toEqual([]);
  });

  it('still takes a padded number only as a whole token: not a longer number, an amount or a date', async () => {
    const analysis = await analyse(idsOnly(['42', '0057']), [
      [
        'Ref 00420',
        'Ref 10042',
        'Pay 0042.50',
        'Pay 1,0042',
        'On 0042/11/2026',
        'Code A0042',
        'Net 57.00',
        'Qty 5 7',
        'A/c 501000570077',
      ],
      ['Emp No: 0042'],
    ]);

    expect(owners(analysis)).toEqual([null, 0]);
  });

  it('matches exactly as written when the list has one number padded in two ways', async () => {
    const analysis = await analyse(idsOnly(['42', '0042', '57']), [
      ['Emp No: 0042'],
      ['Emp No: 42'],
      ['Emp No: 042'],
      ['Emp No: 00057'],
    ]);

    expect(owners(analysis)).toEqual([1, 0, null, 2]);
    expect(flagged(analysis)).toEqual([{ kind: 'unlisted-payslip', pages: [2], employees: [] }]);
  });

  it('keeps that to IDs made of digits only', async () => {
    const analysis = await analyse(idsOnly(['EMP42', 'A-7']), [['Code EMP0042', 'Code A-07', 'Code EMP 042']]);

    expect(owners(analysis)).toEqual([null]);
  });

  it('does not join two numbers that a space separates', async () => {
    const analysis = await analyse(idsOnly(['10234', '264']), [['Days 1023 4', 'Present 26 4 0']]);

    expect(owners(analysis)).toEqual([null]);
  });

  it('finds an ID that touches punctuation', async () => {
    const analysis = await analyse(idsOnly(['EMP001', 'EMP002', '1023']), [
      ['(EMP001)'],
      ['ID:EMP002, Grade B'],
      ['Emp No. 1023.'],
    ]);

    expect(owners(analysis)).toEqual([0, 1, 2]);
  });

  it('finds an ID drawn to the left of what was drawn before it on the same line', async () => {
    const analysis = await analyse(idsOnly(['EMP001']), [
      [
        { text: '45,000.00', x: 300, y: 700 },
        { text: 'EMP001', x: 50, y: 700 },
      ],
    ]);

    expect(owners(analysis)).toEqual([0]);
  });
});

describe('matching a name', () => {
  const namesOnly = (names: string[]): EmployeeList => ({
    headers: ['Name'],
    rows: names.map((name) => [name]),
    nameColumn: 0,
  });

  it('ignores case, spacing, punctuation, accents and word order', async () => {
    const analysis = await analyse(namesOnly(['Ramesh Kumar', "Joseph D'Souza", 'José García', 'S. K. Sharma']), [
      ['Name: KUMAR, RAMESH'],
      ['Name: joseph   d souza'],
      ['Name: GARCIA JOSE'],
      ['Name: Sharma S.K.'],
    ]);

    expect(owners(analysis)).toEqual([0, 1, 2, 3]);
    expect(reasons(analysis)).toEqual(['name', 'name', 'name', 'name']);
    expect(analysis.problems).toEqual([]);
  });

  it('gives a page to the longer of two names when one is part of the other', async () => {
    const analysis = await analyse(namesOnly(['Ramesh Kumar', 'Ramesh Kumar Singh', 'Lakshmi', 'Lakshmi Narayanan']), [
      ['Name: SINGH, RAMESH KUMAR'],
      ['Name: Ramesh Kumar', 'Designation: Fitter'],
      ['Name: Narayanan Lakshmi'],
      ['Name: Lakshmi'],
    ]);

    expect(owners(analysis)).toEqual([1, 0, 3, 2]);
    expect(analysis.problems).toEqual([]);
  });

  it('wants the words of a name next to each other', async () => {
    const analysis = await analyse(namesOnly(['Ramesh Kumar']), [['Name: Ramesh Sharma', 'Reporting to: Anil Kumar']]);

    expect(owners(analysis)).toEqual([null]);
  });

  it('leaves a page that names two employees to the person checking', async () => {
    const analysis = await analyse(namesOnly(['Ramesh Kumar', 'Anil Sharma']), [
      ['Name: Ramesh Kumar', 'Reporting to: Anil Sharma'],
      ['Name: Anil Sharma'],
    ]);

    expect(owners(analysis)).toEqual([null, 1]);
    expect(flagged(analysis)).toEqual([
      { kind: 'ambiguous-page', pages: [0], employees: [0, 1] },
      { kind: 'missing-employee', pages: [], employees: [0] },
    ]);
  });
});

describe('with both an ID and a name on the list', () => {
  const list = listOf([
    ['EMP001', 'Ramesh Kumar'],
    ['EMP002', 'Anil Sharma'],
    ['EMP003', 'Priya Nair'],
  ]);

  it('lets the ID decide and the name confirm', async () => {
    const analysis = await analyse(list, [
      ['ID: EMP001', 'Name: Ramesh Kumar'],
      ['ID: EMP002', 'Name: A. Sharma'],
      ['Name: Priya Nair'],
    ]);

    expect(owners(analysis)).toEqual([0, 1, 2]);
    expect(reasons(analysis)).toEqual(['id-and-name', 'id', 'name']);
    expect(analysis.problems).toEqual([]);
  });

  it('assigns by ID and says so when the name on the page is somebody else’s', async () => {
    const analysis = await analyse(list, [
      ['ID: EMP001', 'Name: Anil Sharma'],
      ['ID: EMP002', 'Name: Anil Sharma'],
      ['ID: EMP003', 'Name: Priya Nair'],
    ]);

    expect(owners(analysis)).toEqual([0, 1, 2]);
    expect(reasons(analysis)).toEqual(['id', 'id-and-name', 'id-and-name']);
    expect(flagged(analysis)).toEqual([{ kind: 'id-name-conflict', pages: [0], employees: [0, 1] }]);
    expect(analysis.problems[0].message).toBe(
      'Page 1 has the ID of Ramesh Kumar (EMP001) but the name of Anil Sharma (EMP002). It is assigned by the ID.',
    );
  });

  it('uses the name to choose between two IDs on one page', async () => {
    const analysis = await analyse(list, [
      ['ID: EMP001', 'Name: Ramesh Kumar', 'Loan guarantor: EMP002'],
      ['ID: EMP002', 'Name: Anil Sharma'],
      ['ID: EMP003', 'Name: Priya Nair'],
    ]);

    expect(owners(analysis)).toEqual([0, 1, 2]);
    expect(reasons(analysis)).toEqual(['id-and-name', 'id-and-name', 'id-and-name']);
    expect(analysis.problems).toEqual([]);
  });

  it('leaves a page with two IDs and no deciding name unassigned', async () => {
    const analysis = await analyse(list, [
      ['ID: EMP001', 'Transferred from EMP002'],
      ['Leave balance: 4 days'],
      ['ID: EMP002', 'Name: Anil Sharma'],
      ['ID: EMP003', 'Name: Priya Nair'],
    ]);

    expect(owners(analysis)).toEqual([null, null, 1, 2]);
    expect(flagged(analysis)).toEqual([
      { kind: 'ambiguous-page', pages: [0], employees: [0, 1] },
      { kind: 'missing-employee', pages: [], employees: [0] },
      { kind: 'unmatched-page', pages: [1], employees: [] },
    ]);
  });

  it('skips rows of the list that have neither an ID nor a name', async () => {
    const withGaps = listOf([['EMP001', 'Ramesh Kumar'], ['', ''], ['  ', ' '], ['EMP002', 'Anil Sharma']]);
    const analysis = await analyse(withGaps, [['ID: EMP001'], ['ID: EMP002']]);

    expect(owners(analysis)).toEqual([0, 3]);
    expect(analysis.problems).toEqual([]);
  });
});

describe('pages that identify no one', () => {
  const list = listOf([
    ['EMP001', 'Ramesh Kumar'],
    ['EMP002', 'Anil Sharma'],
  ]);
  const slip = (id: string, name: string): string[] => [
    'Acme Mills Private Limited',
    'Payslip for the month of November 2026',
    `Employee ID: ${id}`,
    `Employee name: ${name}`,
    'Basic salary 30,000.00',
    'House rent allowance 12,000.00',
    'Provident fund 3,600.00',
    'Net pay 38,400.00',
  ];
  const secondPage = ['Acme Mills Private Limited', 'Leave balance', 'Casual 4', 'Sick 6'];

  it('belong to the employee before them, and to nobody ahead of the first match', async () => {
    const analysis = await analyse(list, [
      ['Acme Mills Private Limited', 'Payroll register', 'November 2026'],
      slip('EMP001', 'Ramesh Kumar'),
      secondPage,
      slip('EMP002', 'Anil Sharma'),
      secondPage,
    ]);

    expect(owners(analysis)).toEqual([null, 0, 0, 1, 1]);
    expect(reasons(analysis)).toEqual([null, 'id-and-name', 'continuation', 'id-and-name', 'continuation']);
    expect(flagged(analysis)).toEqual([{ kind: 'unmatched-page', pages: [0], employees: [] }]);
  });

  it('are kept apart when they are the payslip of someone missing from the list', async () => {
    const analysis = await analyse(list, [
      slip('EMP001', 'Ramesh Kumar'),
      secondPage,
      slip('EMP009', 'Zubin Mistry'),
      secondPage,
      slip('EMP002', 'Anil Sharma'),
      secondPage,
    ]);

    expect(owners(analysis)).toEqual([0, 0, null, null, 1, 1]);
    expect(flagged(analysis)).toEqual([{ kind: 'unlisted-payslip', pages: [2, 3], employees: [] }]);
    expect(analysis.problems[0].message).toBe(
      'Pages 3–4 look like payslips of people who are not on the list. They are left out, not added to the employee before them.',
    );
  });
});
