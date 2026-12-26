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

  it('does not take a day or a year for an ID when the date names its month: "1-Feb-21", "Oct-26"', async () => {
    const analysis = await analyse(idsOnly(['1', '21', '26', '2026', '12']), [
      ['Pay Slip', 'for October-2026', 'Employee Number : 7', 'Date of joining : 1-Feb-21', 'Earnings Oct-26 YTD'],
      ['Pay Slip', 'Employee Number : 1', 'Date of joining : 15-May-2025'],
      // Not a date: the ID ends its line and the next one starts with the month.
      ['Pay Slip', 'Employee Number : 12', 'May 2025', 'Date of joining : 2-Jun-2020'],
    ]);

    expect(owners(analysis)).toEqual([null, 0, 4]);
  });

  it('leaves out the payslip of someone not on the list whose joining date holds a listed number', async () => {
    const slip = (id: string, name: string, joined: string): string[] => [
      `Pay Slip for October-2026 ${name}`,
      `Employee Number : ${id}`,
      `Date of joining : ${joined}`,
      'Basic Pay Provident Fund Net Amount',
    ];
    const analysis = await analyse(listOf([['1', 'Ramesh Kumar'], ['2', 'Kavita Fernandes']]), [
      slip('1', 'Ramesh Kumar', '15-Jun-19'),
      slip('3', 'Lakshmi', '1-Feb-21'),
      slip('2', 'Kavita Fernandes', '19-Jun-23'),
    ]);

    expect(owners(analysis)).toEqual([0, null, 1]);
    expect(flagged(analysis)).toEqual([{ kind: 'unlisted-payslip', pages: [1], employees: [] }]);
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

  it('leaves out a page that has the ID of one employee and the name of another', async () => {
    const analysis = await analyse(list, [
      ['ID: EMP001', 'Name: Anil Sharma'],
      ['ID: EMP002', 'Name: Anil Sharma'],
      ['ID: EMP003', 'Name: Priya Nair'],
    ]);

    expect(owners(analysis)).toEqual([null, 1, 2]);
    expect(reasons(analysis)).toEqual([null, 'id-and-name', 'id-and-name']);
    expect(flagged(analysis)).toEqual([
      { kind: 'id-name-conflict', pages: [0], employees: [0, 1] },
      { kind: 'missing-employee', pages: [], employees: [0] },
    ]);
    expect(analysis.problems[0].message).toBe(
      'Page 1 has the ID of Ramesh Kumar (EMP001) but the name of Anil Sharma (EMP002). It is left out until you choose.',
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

describe('a number that is somebody’s ID, on a page without that person’s name', () => {
  // Every slip says how many days were worked, and 26 is a number of days and the ID of Priya Nair.
  const list = listOf([
    ['1023', 'Ramesh Kumar'],
    ['1024', 'Anil Sharma'],
    ['26', 'Priya Nair'],
  ]);
  const slip = (id: string, name: string, days = 25): string[] => [
    'Acme Mills Private Limited',
    'Payslip for the month of November 2026',
    `Employee number: ${id}`,
    `Employee name: ${name}`,
    `Attendance present: ${days} days`,
    'Basic salary House rent allowance Conveyance',
    'Provident fund Professional tax Net pay',
  ];
  const stranger = slip('1077', 'Zubin Mistry', 26);

  it('leaves the page out where the other payslips have number and name together', async () => {
    const analysis = await analyse(list, [slip('1023', 'Ramesh Kumar'), stranger, slip('1024', 'Anil Sharma')]);

    expect(owners(analysis)).toEqual([0, null, 1]);
    expect(flagged(analysis)).toEqual([
      { kind: 'missing-employee', pages: [], employees: [2] },
      { kind: 'unconfirmed-number', pages: [1], employees: [2] },
    ]);
    expect(analysis.problems[0].message).toBe(
      'Page 2 has the number of Priya Nair (26) but not the name, unlike other payslips here. It is left out until you choose.',
    );
  });

  it('leaves it out beside the payslip of the person whose number it is, too', async () => {
    const own = slip('26', 'Priya Nair');
    for (const [pages, expected] of [
      [[slip('1023', 'Ramesh Kumar'), own, stranger], [0, 2, null]],
      [[slip('1023', 'Ramesh Kumar'), stranger, own], [0, null, 2]],
      [[own, stranger], [2, null]],
    ] as const) {
      expect(owners(await analyse(list, pages))).toEqual(expected);
    }
  });

  it('names both people where the page has the name of someone else', async () => {
    const analysis = await analyse(list, [
      slip('1023', 'Ramesh Kumar'),
      ['Payslip for the month of November 2026', 'Employee name: Anil Sharma', 'Attendance present: 26 days'],
    ]);

    expect(owners(analysis)).toEqual([0, null]);
    expect(analysis.problems[0]).toEqual({
      kind: 'id-name-conflict',
      message: 'Page 2 has the ID of Priya Nair (26) but the name of Anil Sharma (1024). It is left out until you choose.',
      pages: [1],
      employees: [2, 1],
    });
  });

  it('does not hand what follows it to the employee before it', async () => {
    const analysis = await analyse(list, [
      slip('1023', 'Ramesh Kumar'),
      stranger,
      ['Leave balance', 'Casual 4', 'Sick 6'],
      slip('1024', 'Anil Sharma'),
    ]);

    expect(owners(analysis)).toEqual([0, null, null, 1]);
  });

  it.each([
    ['without a number on it', [], 'continuation'],
    ['with the number on it', ['Employee number: 1023'], 'id'],
  ])('keeps the second page of a payslip, %s', async (_what, numbered, reason) => {
    const second = [...numbered, 'Acme Mills Private Limited', 'Leave balance', 'Casual 4', 'Sick 6'];
    const analysis = await analyse(list, [
      slip('1024', 'Anil Sharma'),
      slip('1023', 'Ramesh Kumar'),
      second,
      slip('26', 'Priya Nair'),
    ]);

    expect(owners(analysis)).toEqual([1, 0, 0, 2]);
    expect(reasons(analysis)).toEqual(['id-and-name', 'id-and-name', reason, 'id-and-name']);
    expect(analysis.problems).toEqual([]);
  });

  it('goes by the number alone where the payslips write most names in another way than the list', async () => {
    const analysis = await analyse(list, [
      slip('1023', 'R. Kumar'),
      slip('1024', 'A. Sharma'),
      slip('26', 'Priya Nair'),
    ]);

    expect(owners(analysis)).toEqual([0, 1, 2]);
    expect(reasons(analysis)).toEqual(['id', 'id', 'id-and-name']);
    expect(analysis.problems).toEqual([]);
  });

  it('goes by the number alone where the list has no names', async () => {
    const numbers: EmployeeList = { headers: ['ID'], rows: [['1023'], ['1024'], ['26']], idColumn: 0 };
    const analysis = await analyse(numbers, [slip('1023', 'Ramesh Kumar'), slip('1024', 'Anil Sharma'), slip('26', 'Priya Nair')]);

    expect(owners(analysis)).toEqual([0, 1, 2]);
    expect(analysis.problems).toEqual([]);
  });

  it('takes an ID with letters in it without the name, as before: nothing else on a page looks like one', async () => {
    const lettered = listOf([['EMP001', 'Ramesh Kumar'], ['EMP002', 'Anil Sharma'], ['EMP003', 'Priya Nair']]);
    const analysis = await analyse(lettered, [
      slip('EMP001', 'Ramesh Kumar'),
      slip('EMP002', 'Anil Sharma'),
      slip('EMP003', 'P. Nair'),
    ]);

    expect(owners(analysis)).toEqual([0, 1, 2]);
    expect(reasons(analysis)).toEqual(['id-and-name', 'id-and-name', 'id']);
    expect(analysis.problems).toEqual([]);
  });
});

describe('a page with an employee’s name, on a slip without that employee’s number', () => {
  const list = listOf([
    ['EMP001', 'Ramesh Kumar'],
    ['EMP002', 'Anil Sharma'],
    ['EMP003', 'Priya Nair'],
  ]);
  const slip = (name: string, id = ''): string[] => [
    'Acme Mills Private Limited',
    'Payslip for the month of November 2026',
    ...(id === '' ? [] : [`Employee number: ${id}`]),
    `Employee name: ${name}`,
    'Basic salary House rent allowance Conveyance',
    'Provident fund Professional tax Net pay',
  ];
  const stranger = slip('Ramesh Kumar Singh', 'EMP077');

  it.each([
    ['next to the payslip of the person whose name it holds', [slip('Ramesh Kumar', 'EMP001'), stranger, slip('Anil Sharma', 'EMP002')], [0, null, 1]],
    ['where that person has no payslip', [slip('Anil Sharma', 'EMP002'), stranger, slip('Priya Nair', 'EMP003')], [1, null, 2]],
    ['as one of two pages', [slip('Ramesh Kumar', 'EMP001'), stranger], [0, null]],
  ])('is left out where the other payslips have both: %s', async (_where, pages, expected) => {
    const analysis = await analyse(list, pages);

    expect(owners(analysis)).toEqual(expected);
    expect(analysis.problems.find(({ kind }) => kind === 'unconfirmed-name')).toEqual({
      kind: 'unconfirmed-name',
      message:
        'Page 2 has the name of Ramesh Kumar (EMP001) but not the ID, unlike other payslips here. It is left out until you choose.',
      pages: [1],
      employees: [0],
    });
  });

  it('keeps a second page that has the name alone', async () => {
    const analysis = await analyse(list, [
      slip('Ramesh Kumar', 'EMP001'),
      ['Ramesh Kumar', 'Leave balance', 'Casual 4', 'Sick 6'],
      slip('Anil Sharma', 'EMP002'),
      ['Anil Sharma', 'Leave balance', 'Casual 4', 'Sick 6'],
      slip('Priya Nair', 'EMP003'),
    ]);

    expect(owners(analysis)).toEqual([0, 0, 1, 1, 2]);
    expect(reasons(analysis)).toEqual(['id-and-name', 'name', 'id-and-name', 'name', 'id-and-name']);
    expect(analysis.problems).toEqual([]);
  });

  it('goes by the name where the payslips print no numbers, or most of them do not', async () => {
    for (const first of [slip('Ramesh Kumar'), slip('Ramesh Kumar', 'EMP001')]) {
      const analysis = await analyse(list, [first, slip('Anil Sharma'), slip('Priya Nair')]);

      expect(owners(analysis)).toEqual([0, 1, 2]);
      expect(analysis.problems).toEqual([]);
    }
  });

  it('goes by the name of an employee who has no number on the list', async () => {
    const analysis = await analyse(listOf([['EMP001', 'Ramesh Kumar'], ['EMP002', 'Anil Sharma'], ['', 'Priya Nair']]), [
      slip('Ramesh Kumar', 'EMP001'),
      slip('Anil Sharma', 'EMP002'),
      slip('Priya Nair'),
    ]);

    expect(owners(analysis)).toEqual([0, 1, 2]);
    expect(analysis.problems).toEqual([]);
  });

  it('goes by the name in a PDF of one payslip, which has no other to compare with', async () => {
    const analysis = await analyse(listOf([['EMP001', 'Ramesh Kumar']]), [slip('Ramesh Kumar')]);

    expect(analysis.pages).toEqual([{ employee: 0, reason: 'name' }]);
    expect(analysis.problems).toEqual([]);
  });
});

describe('a number of one employee beside the name of another', () => {
  const list = listOf([
    ['1023', 'Ramesh Kumar'],
    ['1024', 'Anil Sharma'],
    ['26', 'Priya Nair'],
    ['1026', 'Kavita Fernandes'],
  ]);
  const slip = (name: string, days: number, id = ''): string[] => [
    'Payslip for the month of November 2026',
    ...(id === '' ? [] : [`Employee number: ${id}`]),
    `Employee name: ${name}`,
    `Attendance present: ${days} days`,
    'Basic salary Provident fund Net pay',
  ];

  it('is a choice between the two, also where the names confirm no number anywhere', async () => {
    const analysis = await analyse(list, [
      slip('R. Kumar', 25, '1023'),
      slip('K. Fernandes', 25, '1026'),
      slip('Anil Sharma', 26),
    ]);

    expect(owners(analysis)).toEqual([0, 3, null]);
    expect(analysis.problems[0]).toEqual({
      kind: 'id-name-conflict',
      message: 'Page 3 has the ID of Priya Nair (26) but the name of Anil Sharma (1024). It is left out until you choose.',
      pages: [2],
      employees: [2, 1],
    });
  });

  it('does not give the page to the employee before it either', async () => {
    const analysis = await analyse(list, [
      slip('Priya Nair', 25, '26'),
      ['Leave record 26', 'Approved by Anil Sharma'],
    ]);

    expect(owners(analysis)).toEqual([2, null]);
  });

  it('is a choice on every page, too, where the form prints a listed number and no ID', async () => {
    const analysis = await analyse(list, [slip('Ramesh Kumar', 26), slip('Anil Sharma', 26), slip('Priya Nair', 26), slip('Kavita Fernandes', 26)]);

    expect(owners(analysis)).toEqual([null, null, 2, null]);
    expect(flagged(analysis).filter(({ kind }) => kind === 'id-name-conflict')).toEqual([
      { kind: 'id-name-conflict', pages: [0], employees: [2, 0] },
      { kind: 'id-name-conflict', pages: [1], employees: [2, 1] },
      { kind: 'id-name-conflict', pages: [3], employees: [2, 3] },
    ]);
  });

  it('is no question where the payslips print the ID as well', async () => {
    const analysis = await analyse(list, [slip('Ramesh Kumar', 26, '1023'), slip('Anil Sharma', 26, '1024'), slip('Priya Nair', 26, '26'), slip('Kavita Fernandes', 26, '1026')]);

    expect(owners(analysis)).toEqual([0, 1, 2, 3]);
    expect(analysis.problems).toEqual([]);
  });

  it('is not filed under its owner where a payslip has the name of no one', async () => {
    const analysis = await analyse(list, [
      slip('Ramesh Kumar', 26),
      slip('Anil Sharma', 26),
      slip('Zubin Mistry', 26),
      slip('Kavita Fernandes', 26),
    ]);

    expect(owners(analysis)).toEqual([null, null, null, null]);
    expect(flagged(analysis)).toContainEqual({ kind: 'unconfirmed-number', pages: [2], employees: [2] });
  });
});

describe('a PDF with one payslip in it', () => {
  const slip = (id: string, name: string): string[] => [
    'Payslip for the month of November 2026',
    `Employee number: ${id}`,
    `Employee name: ${name}`,
    'Attendance present: 26 days',
  ];

  it('is left out when it has a number of digits only and not the name that goes with it', async () => {
    const list = listOf([['1023', 'Ramesh Kumar'], ['26', 'Priya Nair']]);
    const analysis = await analyse(list, [slip('1077', 'Zubin Mistry'), ['Leave balance', 'Casual 4']]);

    expect(owners(analysis)).toEqual([null, null]);
    expect(analysis.problems.find(({ kind }) => kind === 'unconfirmed-number')).toEqual({
      kind: 'unconfirmed-number',
      message: 'Page 1 has the number of Priya Nair (26) but not the name. It is left out until you choose.',
      pages: [0],
      employees: [1],
    });
  });

  it('is matched as before by number and name, by an ID with letters in it, and by a number the list has no name for', async () => {
    const both = listOf([['1023', 'Ramesh Kumar'], ['26', 'Priya Nair']]);
    expect((await analyse(both, [slip('1023', 'Ramesh Kumar')])).pages).toEqual([{ employee: 0, reason: 'id-and-name' }]);
    expect((await analyse(listOf([['EMP001', 'Ramesh Kumar']]), [slip('EMP001', 'R. Kumar')])).pages).toEqual([
      { employee: 0, reason: 'id' },
    ]);
    expect((await analyse(listOf([['1023', '']]), [slip('1023', 'Ramesh Kumar')])).pages).toEqual([
      { employee: 0, reason: 'id' },
    ]);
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
