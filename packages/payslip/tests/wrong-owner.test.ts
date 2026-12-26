import { describe, expect, it } from 'vitest';
import { analysePayslips } from '../src/index';
import type { EmployeeList, PayslipAnalysis, ProblemKind } from '../src/index';
import { listOf, pdfOfPages } from './support';

/**
 * Payrolls in which a page points at an employee it does not belong to. A page in the wrong file
 * shows somebody's pay to a colleague, so each of them is left for a person to decide. Beside each
 * stands a payroll that looks alike and must be filed without a question.
 */
type Person = readonly [id: string, name: string];

interface Slip {
  days?: number;
  extra?: string[];
}

const slip = ([id, name]: Person, { days = 25, extra = [] }: Slip = {}): string[] => [
  'Acme Mills Private Limited',
  'Payslip for the month of November 2026',
  ...(id === '' ? [] : [`Employee number: ${id}`]),
  ...(name === '' ? [] : [`Employee name: ${name}`]),
  `Attendance present: ${days} days`,
  'Basic salary 30,000.00 House rent allowance 12,000.00 Conveyance 1,600.00',
  'Provident fund 3,600.00 Professional tax 200.00 Net pay 38,400.00',
  ...extra,
];
const slips = (people: readonly Person[]): string[][] => people.map((person) => slip(person));
const leave = (...lines: string[]): string[] => ['Acme Mills Private Limited', 'Leave balance statement', ...lines];

async function analyse(list: EmployeeList, pages: readonly string[][]): Promise<PayslipAnalysis> {
  return analysePayslips({ pdf: await pdfOfPages(pages), list });
}

const owners = ({ pages }: PayslipAnalysis): (number | null)[] => pages.map(({ employee }) => employee);
/** The problems of a kind by their pages, and none of any other kind that is about pages. */
const only = ({ problems }: PayslipAnalysis, kind: ProblemKind): number[][] => {
  const aboutPages = problems.filter((problem) => problem.kind !== 'missing-employee');
  expect(aboutPages.map((problem) => problem.kind)).toEqual(aboutPages.map(() => kind));
  return aboutPages.map(({ pages }) => pages);
};
const namesOnly = (names: readonly string[]): EmployeeList => ({ headers: ['Name'], rows: names.map((name) => [name]), nameColumn: 0 });
const idsOnly = (ids: readonly string[]): EmployeeList => ({ headers: ['ID'], rows: ids.map((id) => [id]), idColumn: 0 });

const RAMESH = ['EMP001', 'Ramesh Kumar'] as const;
const ANIL = ['EMP002', 'Anil Sharma'] as const;
const PRIYA = ['EMP003', 'Priya Nair'] as const;
const LETTERED = listOf([RAMESH, ANIL, PRIYA]);
const NUMBERED = [['1023', 'Ramesh Kumar'], ['1024', 'Anil Sharma'], ['1025', 'Kavita Fernandes'], ['26', 'Priya Nair']] as const;

describe('one payslip each', () => {
  const manager = { extra: ['Reporting to: Priya Nair (EMP003)'] };

  it('leaves out both payslips of someone who would get two where others get one, and says so', async () => {
    const analysis = await analyse(LETTERED, [slip(RAMESH), slip(PRIYA), slip(ANIL), slip(['EMP077', 'Zubin Mistry'], manager)]);

    expect(owners(analysis)).toEqual([0, null, 1, null]);
    expect(analysis.problems).toEqual([
      {
        kind: 'surplus-payslips',
        message: 'Priya Nair (EMP003) would get 2 payslips here, pages 2 and 4, where others get 1. They are left out until you choose.',
        pages: [1, 3],
        payslips: [1, 3],
        employees: [2],
      },
    ]);
  });

  it.each<[string, EmployeeList, string[][], (number | null)[]]>([
    [
      'a slip that names the manager with the ID, of someone listed without one',
      listOf([RAMESH, ANIL, PRIYA, ['', 'Kavita Fernandes']]),
      [...slips([RAMESH, ANIL, PRIYA]), slip(['EMP004', 'Kavita Fernandes'], manager)],
      [0, 1, null, null],
    ],
    [
      'the same, of someone whose ID is mistyped on the list',
      listOf([RAMESH, ANIL, PRIYA, ['EMP04', 'Kavita Fernandes']]),
      [...slips([RAMESH, ANIL, PRIYA]), slip(['EMP004', 'Kavita Fernandes'], manager)],
      [0, 1, null, null],
    ],
    [
      'a slip with the ID of the manager alone',
      LETTERED,
      [...slips([RAMESH, ANIL, PRIYA]), slip(['EMP077', 'Zubin Mistry'], { extra: ['Reporting to: EMP003'] })],
      [0, 1, null, null],
    ],
    [
      'an approver on the slip of someone whose name is written differently, in a list of names',
      namesOnly(['Ramesh Kumar', 'Anil Sharma', 'Mohd Imran Khan', 'Priya Nair']),
      [slip(['', 'Ramesh Kumar']), slip(['', 'Anil Sharma']), slip(['', 'Mohammed Imran Khan'], { extra: ['Advance approved by: Anil Sharma'] }), slip(['', 'Priya Nair'])],
      [0, null, null, 3],
    ],
    [
      'a longer name that holds a listed one, in a list of names',
      namesOnly(['Ramesh Kumar', 'Ramesh K. Singh', 'Priya Nair']),
      [slip(['', 'Ramesh Kumar']), slip(['', 'Ramesh Kumar Singh']), slip(['', 'Priya Nair'])],
      [null, null, 2],
    ],
    [
      '26 days worked where most names are written differently',
      listOf(NUMBERED),
      [slip(['1023', 'R. Kumar']), slip(['1024', 'A. Sharma']), slip(['1025', 'K. Fernandes']), slip(['26', 'Priya Nair']), slip(['1077', 'Zubin Mistry'], { days: 26 })],
      [0, 1, 2, null, null],
    ],
    [
      '26 days worked in a list of numbers',
      idsOnly(['1023', '1024', '1025', '26']),
      [...slips(NUMBERED), slip(['1077', 'Zubin Mistry'], { days: 26 })],
      [0, 1, 2, null, null],
    ],
  ])('catches %s', async (_what, list, pages, expected) => {
    const analysis = await analyse(list, pages);

    expect(owners(analysis)).toEqual(expected);
    expect(only(analysis, 'surplus-payslips')).toHaveLength(1);
  });

  it('takes the later pages of those payslips along', async () => {
    const analysis = await analyse(LETTERED, [slip(PRIYA), leave('Casual 4'), slip(RAMESH), slip(['EMP077', 'Zubin Mistry'], manager), leave('Casual 7'), slip(ANIL)]);

    expect(owners(analysis)).toEqual([null, null, 0, null, null, 1]);
    expect(analysis.problems[0].message).toBe(
      'Priya Nair (EMP003) would get 2 payslips here, pages 1 and 4, where others get 1. They are left out, with the pages that go with them, until you choose.',
    );
    expect(analysis.problems[0]).toMatchObject({ pages: [0, 1, 3, 4], payslips: [0, 3] });
  });

  it('is one for each month where the PDF holds several', async () => {
    const months = [...slips([RAMESH, RAMESH, ANIL, ANIL, PRIYA])];
    expect(owners(await analyse(LETTERED, months))).toEqual([0, 0, 1, 1, 2]);

    const analysis = await analyse(LETTERED, [...months, slip(PRIYA), slip(PRIYA)]);
    expect(owners(analysis)).toEqual([0, 0, 1, 1, null, null, null]);
    expect(analysis.problems[0].message).toContain('would get 3 payslips here, pages 5, 6 and 7, where others get 2.');
  });

  it('holds between two employees, whichever comes first, and says nothing of one alone', async () => {
    expect(owners(await analyse(LETTERED, slips([RAMESH, PRIYA, PRIYA])))).toEqual([0, null, null]);
    expect(owners(await analyse(LETTERED, slips([PRIYA, PRIYA, RAMESH])))).toEqual([null, null, 0]);
    expect(owners(await analyse(LETTERED, slips([PRIYA, PRIYA])))).toEqual([2, 2]);
  });

  it('does not count the second pages of some, whatever stands on them', async () => {
    const analysis = await analyse(LETTERED, [
      slip(RAMESH),
      leave('Employee number: EMP001', 'Ramesh Kumar', 'Casual 4'),
      slip(ANIL),
      slip(PRIYA),
      leave('Employee number: EMP003', 'Priya Nair', 'Casual 7'),
    ]);

    expect(owners(analysis)).toEqual([0, 0, 1, 2, 2]);
    expect(analysis.problems).toEqual([]);
  });

  it('does not take a page for a payslip because it is like itself', async () => {
    const analysis = await analyse(LETTERED, [...slips([RAMESH, ANIL, PRIYA]), leave('Employee number: EMP001', 'Ramesh Kumar', 'Casual 4')]);

    expect(owners(analysis)).toEqual([0, 1, 2, 0]);
    expect(only(analysis, 'split-employee')).toEqual([[0, 3]]);
  });

  it('nor for wording that it shares with one other page only', async () => {
    const settlement = ['Full and final settlement', 'Gratuity Leave encashment Notice period recovery', 'Bonus Arrears Total amount payable Date relieving'];
    const analysis = await analyse(listOf([RAMESH, ANIL, PRIYA, ['EMP004', 'Kavita Fernandes']]), [
      ...slips([RAMESH, PRIYA, ['EMP004', 'Kavita Fernandes']]),
      ['Acme Mills Private Limited', 'Employee number: EMP002', 'Employee name: Anil Sharma', ...settlement],
      ['EMP001 Ramesh Kumar', ...settlement],
    ]);

    expect(owners(analysis)).toEqual([0, 2, 3, 1, 0]);
    expect(only(analysis, 'split-employee')).toEqual([[0, 4]]);
  });
});

describe('an ID beside the name of someone else', () => {
  it('does not decide, though the ID has letters in it', async () => {
    const analysis = await analyse(listOf([RAMESH, ['', 'Anil Sharma'], PRIYA]), [
      slip(RAMESH),
      slip(ANIL, { extra: ['Reporting to: EMP003'] }),
      slip(PRIYA),
    ]);

    expect(owners(analysis)).toEqual([0, null, 2]);
    expect(only(analysis, 'id-name-conflict')).toEqual([[1]]);
  });

  it('is no matter on a page that has its own ID and name', async () => {
    const analysis = await analyse(LETTERED, [slip(RAMESH, { extra: ['Reporting to: Priya Nair'] }), slip(ANIL), slip(PRIYA)]);

    expect(owners(analysis)).toEqual([0, 1, 2]);
    expect(analysis.problems).toEqual([]);
  });
});

describe('a page without text', () => {
  it('is not added to the employee before it, and neither is what follows it', async () => {
    const analysis = await analyse(LETTERED, [slip(RAMESH), [], leave('Casual 4'), slip(PRIYA)]);

    expect(owners(analysis)).toEqual([0, null, null, 2]);
    expect(analysis.problems.find(({ kind }) => kind === 'no-text')).toMatchObject({
      message: 'Page 2 contains no text, as a scanned page does, and cannot be read here. It is left out until you choose.',
      pages: [1],
    });
  });
});

describe('a number alone on a page that is no payslip', () => {
  const second = leave('Page 2 of 2');

  it('is nobody’s ID in a list of numbers', async () => {
    const analysis = await analyse(idsOnly(['1', '2', '3', '4']), ['1', '2', '3', '4'].flatMap((id) => [slip([id, '']), second]));

    // The second page that does follow a payslip of employee 2 stays with it.
    expect(owners(analysis)).toEqual([0, null, 1, 1, 2, null, 3, null]);
    expect(only(analysis, 'stray-number')).toEqual([[1], [5], [7]]);
    expect(analysis.problems[0].message).toBe(
      'Page 2 matches 2 by a number alone, and does not read like the payslips here. It is left out until you choose.',
    );
  });

  it('is nobody’s ID where most names are written differently, nor for someone the list has no name for', async () => {
    const differently = [['1023', 'R. Kumar'], ['1024', 'A. Sharma'], ['1025', 'K. Fernandes'], ['26', 'P. Nair']] as const;
    const [first, ...others] = slips(differently);
    expect(owners(await analyse(listOf(NUMBERED), [first, leave('Casual 26'), ...others]))).toEqual([0, null, 1, 2, 3]);

    const nameless = listOf([['1023', 'Ramesh Kumar'], ['1024', 'Anil Sharma'], ['26', '']]);
    const analysis = await analyse(nameless, [slip(['1023', 'Ramesh Kumar']), leave('Casual 26'), slip(['1024', 'Anil Sharma']), slip(['26', 'Priya Nair'])]);
    expect(analysis.pages[3]).toEqual({ employee: 2, reason: 'id' });
    expect(owners(analysis)).toEqual([0, null, 1, 2]);
    expect(only(analysis, 'stray-number')).toEqual([[1]]);
  });

  it('is nobody’s ID either where there is one other payslip to compare with', async () => {
    const analysis = await analyse(idsOnly(['1', '2']), ['1', '2'].flatMap((id) => [slip([id, '']), second]));

    expect(owners(analysis)).toEqual([0, null, 1, 1]);
    expect(only(analysis, 'stray-number')).toEqual([[1]]);
  });

  it('may be the ID of a very short payslip, which a person then has to say', async () => {
    const terse = (id: string, name: string, department: string, pay: string): string[] => [`Emp No: ${id}`, `Name: ${name}`, `Dept: ${department}`, `Net pay: ${pay}`];
    const two = [terse('41', 'Ramesh Kumar', 'Weaving Shed', '18,400.00'), terse('42', 'Kavita Fernandes', 'Accounts Office', '22,150.00')];

    // Of two, every word that one has passes for the form's, the name too. A third shows what the form is.
    expect(owners(await analyse(idsOnly(['41', '42']), two))).toEqual([null, null]);
    const three = [...two, terse('43', 'Anil Sharma', 'Stores', '19,900.00')];
    expect(owners(await analyse(idsOnly(['41', '42', '43']), three))).toEqual([0, 1, 2]);
    // With the name beside the number there is nothing to doubt.
    expect(owners(await analyse(listOf([['41', 'Ramesh Kumar'], ['42', 'Kavita Fernandes']]), two))).toEqual([0, 1]);
  });

  it('is an ID on a payslip like the others, and where the pages have no form to go by', async () => {
    expect(owners(await analyse(idsOnly(['1', '2', '3']), [slip(['1', '']), slip(['2', '']), slip(['3', ''])]))).toEqual([0, 1, 2]);
    expect(owners(await analyse(idsOnly(['41', '42', '43']), [['No. 41'], ['Code 42'], ['Badge 43']]))).toEqual([0, 1, 2]);
  });
});

describe('a page that names three or more people', () => {
  const list = listOf([['24', 'Ramesh Kumar'], ['25', 'Anil Sharma'], ['26', 'Priya Nair']]);
  const staff = slips([['24', 'Ramesh Kumar'], ['25', 'Anil Sharma'], ['26', 'Priya Nair']]);
  const summary = ['Acme Mills Private Limited', 'Salary summary November 2026', 'Ramesh Kumar 38,400.00', 'Anil Sharma 41,250.00', 'Priya Nair 52,000.00', 'Total employees: 26'];

  it('is a summary, though one of their IDs stands on it', async () => {
    const first = await analyse(list, [summary, ...staff]);
    expect(owners(first)).toEqual([null, 0, 1, 2]);
    expect(only(first, 'ambiguous-page')).toEqual([[0]]);
    expect(first.problems[0].employees).toEqual([0, 1, 2]);

    expect(owners(await analyse(list, [...staff, summary]))).toEqual([0, 1, 2, null]);
  });

  it('is a payslip where everybody’s names as many: who they report to, and who approved it', async () => {
    const people = [RAMESH, ANIL, PRIYA, ['EMP004', 'Sunil Das'], ['EMP005', 'Meera Pillai'], ['EMP006', 'Kiran Joshi']] as const;
    const managers = ['Anil Sharma', 'Priya Nair', 'Sunil Das', 'Kiran Joshi', 'Anil Sharma', 'Sunil Das'];
    const signed = people.map((person, index) => slip(person, { extra: [`Reporting to: ${managers[index]}`, 'Approved by: Meera Pillai'] }));
    const summary = ['Salary summary', ...people.map(([, name]) => `${name} 38,400.00`), 'Contact: EMP003'];
    const analysis = await analyse(listOf(people), [...signed, summary]);

    expect(owners(analysis)).toEqual([0, 1, 2, 3, 4, 5, null]);
    expect(only(analysis, 'ambiguous-page')).toEqual([[6]]);
  });

  it.each([
    ['two of three', 2, 1],
    ['three of six', 3, 3],
  ])('is not a payslip like the others when only some name as many: %s', async (_what, signed, unsigned) => {
    const names = ['Ramesh Kumar', 'Anil Sharma', 'Priya Nair', 'Sunil Das', 'Kiran Joshi', 'Arun Bose'];
    const people = names.slice(0, signed + unsigned).map((name, index) => [`EMP00${index + 1}`, name] as const);
    const managers = [['EMP101', 'Meera Pillai'], ['EMP102', 'Deepa Iyer']] as const;
    const extra = ['Reporting to: Meera Pillai', 'Approved by: Deepa Iyer'];
    const analysis = await analyse(listOf([...people, ...managers]), people.map((person, index) => slip(person, { extra: index < signed ? extra : [] })));

    expect(owners(analysis)).toEqual(people.map((_, index) => (index < signed ? null : index)));
    expect(only(analysis, 'ambiguous-page')).toHaveLength(signed);
  });
});

describe('how much of a payroll must have ID and name together', () => {
  const four = [['1023', 'Ramesh Kumar'], ['1024', 'Anil Sharma'], ['1025', 'Priya Nair'], ['1026', 'Kavita Fernandes']] as const;
  const both = slips(four);

  it('is half, for a page with the number alone', async () => {
    const differently = slips([['1023', 'R. Kumar'], ['1024', 'A. Sharma'], ['1025', 'P. Nair'], ['1026', 'K. Fernandes']]);
    expect(owners(await analyse(listOf(four), [both[0], both[1], differently[2], differently[3]]))).toEqual([0, 1, null, null]);
    expect(owners(await analyse(listOf(four), [both[0], ...differently.slice(1)]))).toEqual([0, 1, 2, 3]);
  });

  it('is half, for a page with the name alone', async () => {
    const unnumbered = slips(four.map(([, name]) => ['', name] as const));
    expect(owners(await analyse(listOf(four), [both[0], both[1], unnumbered[2], unnumbered[3]]))).toEqual([0, 1, null, null]);
    expect(owners(await analyse(listOf(four), [both[0], ...unnumbered.slice(1)]))).toEqual([0, 1, 2, 3]);
  });
});

describe('a listed number that the form prints for everyone', () => {
  const approved = { extra: ['Advance approved by: Anil Sharma'] };

  it('does not make way for a stray name: the employee whose number it is may be the one it belongs to', async () => {
    const people = [['1021', 'Ramesh Kumar'], ['1022', 'Anil Sharma'], ['1023', 'Kavita Fernandes'], ['1024', 'Sunil Das'], ['1025', 'Meera Pillai'], ['1027', 'Kiran Joshi'], ['1028', 'Arun Bose'], ['1029', 'Deepa Iyer'], ['26', 'Priya Nair']] as const;
    const analysis = await analyse(listOf(people), [
      slip(['1021', 'Ramesh Kumar'], { days: 26 }),
      slip(['1022', 'A. Sharma'], { days: 26 }),
      slip(['1023', 'Kavita Fernandes'], { days: 26 }),
      slip(['1024', 'Sunil Das'], { days: 26 }),
      slip(['1025', 'M. Pillai'], { days: 25 }),
      slip(['1027', 'K. Joshi'], { days: 24 }),
      slip(['1028', 'A. Bose'], { days: 25 }),
      slip(['1029', 'D. Iyer'], { days: 23 }),
      slip(['26', 'P. Nair'], { days: 26, ...approved }),
    ]);

    expect(owners(analysis)).toEqual([0, null, 2, 3, 4, 5, 6, 7, null]);
    expect(analysis.problems.find(({ pages }) => pages.includes(8))).toMatchObject({ kind: 'id-name-conflict', employees: [8, 1] });
  });

  it.each<[string, readonly Person[], string[][]]>([
    [
      'one number, and an approver without a payslip here',
      [['1', 'Anil Sharma'], ['2', 'Ravi Menon'], ['3', 'Sunil Das'], ['4', 'Kiran Joshi'], ['26', 'Priya Nair']],
      [slip(['', 'Ravi Menon'], { days: 26 }), slip(['', 'Sunil Das'], { days: 26 }), slip(['', 'Kiran Joshi'], { days: 26 }), slip(['', 'P. Nair'], { days: 26, ...approved })],
    ],
    [
      'two numbers, and an approver without a payslip here',
      [['1', 'Anil Sharma'], ['2', 'Ravi Menon'], ['7', 'Mohd Imran Khan'], ['26', 'Priya Nair'], ['30', 'Sunil Das'], ['31', 'Kiran Joshi']],
      [
        slip(['', 'Ravi Menon'], { days: 26, extra: ['Days in month: 30'] }),
        slip(['', 'Mohammed Imran Khan'], { days: 26, extra: ['Days in month: 30', ...approved.extra] }),
        slip(['', 'Kiran Joshi'], { days: 26, extra: ['Days in month: 30'] }),
      ],
    ],
  ])('leaves every page to a person where the payslips print no ID: %s', async (_what, people, pages) => {
    expect(owners(await analyse(listOf(people), pages))).toEqual(pages.map(() => null));
  });
});

describe('the numbers in a date', () => {
  const idsIn = async (ids: readonly string[], line: string): Promise<string[]> => {
    const { pages, problems } = await analyse(idsOnly(ids), [[line]]);
    const found = pages[0].employee === null ? (problems.find(({ kind }) => kind === 'ambiguous-page')?.employees ?? []) : [pages[0].employee];
    return found.map((employee) => ids[employee]);
  };

  it.each([
    '1-Feb-21', '21/Feb/2026', '21.Feb.2026', '21-Feb 2026', 'Nov-26', 'November-2026', "Nov'26", 'Nov’26', 'Nov. 26', 'Feb 21, 2026',
  ])('are nobody’s ID: %s', async (date) => {
    expect(await idsIn(['1', '21', '26', '2026'], `Dated ${date}`)).toEqual([]);
  });

  it.each([
    ['12-May Lee', '12'],
    ['12-Mayur Shah', '12'],
    ['Dept 12-MAR', '12'],
    ['Slip OCT/1023', '1023'],
    ['101-May-26', '101'],
    ['1023-Nov-26', '1023'],
    ['12 May 2025', '12'],
  ])('are not taken for one where the ID stands beside a month: %s', async (line, id) => {
    expect(await idsIn(['12', '101', '1023'], line)).toEqual([id]);
  });

  it('are held against another number that no name confirms, and not against one that a name does', async () => {
    const joined = (id: string, name: string, days: number, date: string): string[] => slip([id, name], { days, extra: [`Date of joining: ${date}`] });
    const pages = [joined('1023', 'Ramesh Kumar', 22, '15-Jun-18'), joined('1024', 'Anil Sharma', 23, '19-Jun-17'), joined('1025', 'Kavita Fernandes', 24, '1-Feb-19')];
    // Kavita Fernandes is 1032 on the list, by mistake. Neither 1 nor 24 has a payslip here.
    const people = [['1', 'Asha Rao'], ['24', 'Sunil Das'], ['1023', 'Ramesh Kumar'], ['1024', 'Anil Sharma'], ['1032', 'Kavita Fernandes']] as const;

    const numbers = await analyse(idsOnly(people.map(([id]) => id)), pages);
    expect(owners(numbers)).toEqual([2, 3, null]);
    expect(numbers.problems[0]).toEqual({
      kind: 'ambiguous-page',
      message: 'Page 3 matches both 1 and 24. It is left out until you choose.',
      pages: [2],
      employees: [0, 1],
    });

    const named = await analyse(listOf([['1', 'Asha Rao'], ['24', 'Kavita Fernandes'], ['1023', 'Ramesh Kumar'], ['1024', 'Anil Sharma']]), pages);
    expect(named.pages[2]).toEqual({ employee: 1, reason: 'id-and-name' });
    // Somebody else's name is what speaks against the number, and what the person is told.
    const other = await analyse(listOf([['1', 'Asha Rao'], ['24', 'Sunil Das'], ['1025', 'Kavita Fernandes']]), [joined('77', 'Kavita Fernandes', 24, '1-Feb-19')]);
    expect(other.problems[0]).toMatchObject({ kind: 'id-name-conflict', employees: [1, 2] });
  });

  it('are all named when there are several', async () => {
    const { problems } = await analyse(idsOnly(['1', '21', '24']), [['Employee number 24', 'Date of joining 1-Feb-21']]);

    expect(problems[0].message).toBe('Page 1 matches 1, 21 and 24. It is left out until you choose.');
  });

  it('do not hide the ID of someone called May', async () => {
    const list = listOf([['12', 'May Lee'], ['13', 'Asha Rao'], ['14', 'Ravi Menon']]);
    const joined = (person: string): string[] => ['Acme Mills Private Limited', 'Payslip November 2026', `Employee: ${person}`, 'Basic salary Net pay'];
    const analysis = await analyse(list, [joined('12-May Lee'), joined('13-Asha Rao'), joined('14-Ravi Menon')]);

    expect(analysis.pages).toEqual([0, 1, 2].map((employee) => ({ employee, reason: 'id-and-name' })));
  });
});
