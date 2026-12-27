import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDoubtTest } from '../src/doubt';
import { analysePayslips } from '../src/index';
import type { EmployeeList, PayslipAnalysis, RunOptions } from '../src/index';
import { listOf } from './support';

/**
 * A letter, a notice or a payslip of another employer among the payslips. It may name somebody on the list, and
 * every count is taken over all the pages that match somebody. So such a job is read twice, with the matches of
 * those files and without, and a page of the others is given to an employee only where both readings give it.
 */
vi.mock('../src/doubt', async (importActual) => {
  const actual = await importActual<typeof import('../src/doubt')>();
  return { ...actual, createDoubtTest: vi.fn(actual.createDoubtTest) };
});
/** How many times the job was read: each reading weighs its doubts once. */
const readings = (): number => vi.mocked(createDoubtTest).mock.calls.length;
beforeEach(() => {
  vi.mocked(createDoubtTest).mockClear();
});

const PEOPLE = [
  'Ramesh Kumar', 'Priya Nair', 'Anil Sharma', 'Meera Das', 'Kavita Rao', 'Sunil Iyer', 'Zubin Mistry', 'Deepa Menon', 'Arun Joshi', 'Lakshmi Pillai', 'Imran Bose',
].map((name, index) => [`EMP${String(index + 1).padStart(3, '0')}`, name] as const);
const STAFF = listOf(PEOPLE);

type Texts = Readonly<Record<string, readonly string[]>>;
const analyse = (list: EmployeeList, files: Texts, options?: RunOptions): Promise<PayslipAnalysis> =>
  analysePayslips({ files: Object.entries(files).map(([name, texts]) => ({ name, reading: { digest: name, texts: [...texts], periods: [] } })), list }, options);
const owners = ({ pages }: PayslipAnalysis): (number | null)[] => pages.map(({ employee }) => employee);
const kinds = ({ problems }: PayslipAnalysis): string[] => problems.map(({ kind }) => kind);

const slip = (id: string, name: string, ...more: string[]): string =>
  [
    'Acme Mills Private Limited Payslip for October 2026',
    ...(id === '' ? [] : [`Employee number: ${id}`]),
    `Employee name: ${name}`,
    'Department: Weaving',
    'Present 24.0 days',
    'Basic House rent Conveyance Provident fund Professional tax Net pay',
    ...more,
  ].join('\n');
/** A payslip in the form of another employer. */
const wage = (id: string, name: string, ...more: string[]): string =>
  ['Northern Contractors Wage sheet October 2026', `Worker code: ${id}`, `Worker: ${name}`, 'Shifts worked 24', 'Piece rate earnings Tools deposit Mess charges Amount due', ...more].join('\n');
const notice = (to: string): string =>
  ['Acme Mills Private Limited', 'Notice', `Dear ${to},`, 'The office will remain closed on 26 January 2027.', 'Payroll department'].join('\n');
const circular = (number: number): string =>
  ['Acme Mills Private Limited', 'Circular 23', 'Attendance below 22 days in a month will be reviewed.', `Gate pass ${number} is withdrawn.`, 'Payroll department'].join('\n');
const appraisal = (to: string): string =>
  ['Acme Mills Private Limited', 'Appraisal', to, 'Your increment for the coming year has been approved by the management. Please collect the revised terms from the office.', 'Human resources'].join('\n');
/** A statement of leave, which has no words of a payslip and no ID. */
const leave = (casual: number, sick: number, ...more: string[]): string => ['Leave balance statement', `Casual ${casual}.5 Sick ${sick}.5`, ...more].join('\n');
const own = (count: number, from = 0): string[] => PEOPLE.slice(from, from + count).map(([id, name]) => slip(id, name));

/** Two print their names with initials. V. Das is not on the list, and his payslip names his manager, who is. */
const PAYROLL = [slip('EMP001', 'Ramesh Kumar'), slip('EMP002', 'P. Nair'), slip('EMP097', 'V. Das', 'Reporting to: Anil Sharma'), slip('EMP004', 'Meera Das')];

describe('payslips in a file each', () => {
  const ten = Object.fromEntries(own(10).map((text, index) => [`${PEOPLE[index][1]}.pdf`, [text]]));

  it('are read once where they are all of one form, and every one has its owner', async () => {
    const analysis = await analyse(STAFF, ten);

    expect(owners(analysis)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(kinds(analysis)).toEqual(['missing-employee']);
    expect(readings()).toBe(1);
  });

  it('keep their owners beside a letter, which is left out', async () => {
    const analysis = await analyse(STAFF, { ...ten, 'zz notice.pdf': [notice('Imran Bose')] });

    expect(owners(analysis)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, null]);
    expect(kinds(analysis)).not.toContain('other-kind-of-file');
    expect(readings()).toBe(2);
  });

  it('do not get a stranger’s among them by a letter, where that names somebody’s manager', async () => {
    const four = {
      'Ramesh Kumar.pdf': [PAYROLL[0]],
      'Priya Nair.pdf': [PAYROLL[1]],
      'Anil Sharma.pdf': [slip('EMP003', 'Anil Sharma')],
      'scan0005.pdf': [slip('EMP097', 'V. Bose', 'Reporting to: Kavita Rao')],
    };
    expect(owners(await analyse(STAFF, four))).toEqual([0, 1, 2, null]);

    const analysis = await analyse(STAFF, { ...four, 'zz notice.pdf': [notice('Sunil Iyer')] });
    expect(owners(analysis)).toEqual([0, 1, 2, null, null]);
    expect(analysis.problems.find(({ kind }) => kind === 'other-kind-of-file')).toMatchObject({ pages: [3], employees: [4] });
  });
});

describe('a payroll in one PDF', () => {
  it('leaves out beside a letter what it leaves out by itself, and the letter stays with whom it is to', async () => {
    expect(owners(await analyse(STAFF, { 'payroll.pdf': PAYROLL }))).toEqual([0, 1, null, 3]);

    const analysis = await analyse(STAFF, { 'payroll.pdf': PAYROLL, 'zz notice.pdf': [notice('Kavita Rao')] });
    expect(owners(analysis)).toEqual([0, 1, null, 3, 4]);
    const swayed = analysis.problems.filter(({ kind }) => kind === 'other-kind-of-file');
    expect(swayed).toMatchObject([{ pages: [2], employees: [2], otherFiles: [1] }]);
    expect(swayed[0].message).toBe(
      'Page 3 of payroll.pdf is for Anil Sharma (EMP003) only while zz notice.pdf is counted among the payslips, which it does not read like. It is left out until you choose.',
    );
    // He has a page that waits for a decision, and is not said to have none.
    expect(analysis.problems.find(({ kind }) => kind === 'missing-employee')?.employees).not.toContain(2);
  });

  it('does so beside two letters in a file each', async () => {
    const analysis = await analyse(STAFF, { 'payroll.pdf': PAYROLL, 'zz notice 1.pdf': [notice('Kavita Rao')], 'zz notice 2.pdf': [notice('Sunil Iyer')] });

    expect(owners(analysis)).toEqual([0, 1, null, 3, 4, 5]);
    expect(analysis.problems.find(({ kind }) => kind === 'other-kind-of-file')?.message).toContain('while zz notice 1.pdf and zz notice 2.pdf are counted');
    // Nor need they be of one wording.
    expect(owners(await analyse(STAFF, { 'payroll.pdf': PAYROLL, 'zz notice.pdf': [notice('Kavita Rao')], 'zz appraisal.pdf': [appraisal('Sunil Iyer')] }))).toEqual([0, 1, null, 3, 4, 5]);
  });

  it('does so beside a letter of two pages, the second with the letterhead only', async () => {
    const letter = [notice('Kavita Rao'), 'Acme Mills Private Limited\nPage 2\nThis notice is displayed at the gate.'];

    expect(owners(await analyse(STAFF, { 'payroll.pdf': PAYROLL, 'zz notice.pdf': letter }))).toEqual([0, 1, null, 3, 4, null]);
  });

  it('keeps its own beside a circular that prints a number, whosever it is', async () => {
    expect(owners(await analyse(STAFF, { 'payroll.pdf': PAYROLL, 'zz circular.pdf': [circular(1011)] }))).toEqual([0, 1, null, 3, null]);

    const list = listOf(PEOPLE.map(([, name], index) => [String(1001 + index), name] as const));
    const payroll = [slip('1001', 'Ramesh Kumar'), slip('1002', 'Priya Nair'), slip('1003', 'Anil Sharma'), slip('1004', 'Meera Das')];
    for (const number of [1005, 1002]) {
      expect(owners(await analyse(list, { 'payroll.pdf': payroll, 'zz circular.pdf': [circular(number)] }))).toEqual([0, 1, 2, 3, null]);
    }
  });

  it('has a payslip left to a person where somebody unlisted names its owner from another employer', async () => {
    const hers = wage('EMP005', 'Kavita Rao');
    // Somebody in the payroll names her ID: hers waits, and so does the page that names her.
    const named = await analyse(STAFF, { 'payroll.pdf': [...own(4), slip('EMP099', 'Z. Mistry', 'Reporting to: EMP005')], 'Kavita Rao.pdf': [hers] });
    expect(owners(named)).toEqual([0, 1, 2, 3, null, null]);
    // A contractor's sheet, not on the list, names a listed ID as the supervisor's: neither that nor the sheet is filed.
    const contractor = await analyse(STAFF, { 'payroll.pdf': own(4), 'contractor.pdf': [wage('EMP098', 'Y. Bose', 'Supervisor: EMP002')] });
    expect(owners(contractor)).toEqual([0, null, 2, 3, null]);
  });

  it('costs a choice where the payslips print initials and one in another form has the name alone', async () => {
    const analysis = await analyse(STAFF, { 'payroll.pdf': PAYROLL, 'Kavita Rao.pdf': [wage('X-17', 'Kavita Rao')] });

    expect(owners(analysis)).toEqual([0, 1, null, 3, 4]);
  });

  it('gets no page by a letter where only a leave statement is matched', async () => {
    const list: EmployeeList = { headers: ['ID', 'Name'], rows: PEOPLE.slice(0, 6).map(([, name]) => ['', name]), nameColumn: 1 };
    const payroll = [slip('', 'R. Kumar'), leave(3, 4, 'Ramesh Kumar'), slip('', 'P. Nair'), leave(5, 6), slip('', 'A. Sharma'), leave(1, 2)];
    const alone = owners(await analyse(list, { 'payroll.pdf': payroll }));
    // The second page is not his: that is a limit of one PDF, with or without a letter.
    expect(alone).toEqual([null, 0, 0, null, null, null]);

    expect(owners(await analyse(list, { 'payroll.pdf': payroll, 'a notice.pdf': [notice('Kavita Rao')] }))).toEqual([...alone, 4]);
  });

  it('goes with one person’s payslip in another form, and with a second payroll in it', async () => {
    const payroll = { 'payroll.pdf': own(4) };
    const hers = wage('EMP005', 'Kavita Rao');

    expect(owners(await analyse(STAFF, { ...payroll, 'Kavita Rao.pdf': [hers] }))).toEqual([0, 1, 2, 3, 4]);
    expect(owners(await analyse(STAFF, { ...payroll, 'second.pdf': [hers, wage('EMP006', 'Sunil Iyer')] }))).toEqual([0, 1, 2, 3, 4, 5]);
    expect(owners(await analyse(STAFF, { ...payroll, 'second.pdf': own(2, 4) }))).toEqual([0, 1, 2, 3, 4, 5]);
    // An unlisted man in the first names one of the two in the second.
    const first = { 'payroll.pdf': [...own(4), slip('EMP097', 'V. Das', 'Reporting to: Kavita Rao')] };
    expect(owners(await analyse(STAFF, { ...first, 'second.pdf': [hers, wage('EMP006', 'Sunil Iyer')] }))).toEqual([0, 1, 2, 3, null, 4, 5]);
  });

  it('is read once beside files of its kind: a payslip in its form, one behind a letter, and a second payroll in a form of its own', async () => {
    const payroll = { 'payroll.pdf': own(4) };
    for (const beside of [
      [slip('EMP005', 'Kavita Rao')],
      // The letter alone matches her. The payslip has her name with an initial.
      [notice('Kavita Rao'), slip('', 'K. Rao')],
      // What each of these has in common with the first payroll, the other has not.
      [wage('EMP005', 'Kavita Rao', 'Provident fund tax'), wage('EMP006', 'Sunil Iyer', 'House rent Conveyance')],
    ]) {
      vi.mocked(createDoubtTest).mockClear();
      await analyse(STAFF, { ...payroll, 'z.pdf': beside });
      expect(readings()).toBe(1);
    }
  });

  it('is of the same kind as that of another month: whoever is in both waits, as before', async () => {
    const analysis = await analyse(STAFF, { 'October.pdf': own(3), 'November.pdf': own(3) });

    expect(owners(analysis)).toEqual([null, null, null, null, null, null]);
    expect(new Set(kinds(analysis))).toEqual(new Set(['surplus-payslips', 'missing-employee']));
    expect(readings()).toBe(1);

    // And in two forms, each with somebody unlisted who names a listed ID.
    const months = await analyse(STAFF, {
      'October.pdf': [...own(3), slip('EMP099', 'Z. Mistry', 'Reporting to: EMP002')],
      'November.pdf': [...PEOPLE.slice(0, 3).map(([id, name]) => wage(id, name)), wage('EMP098', 'Y. Bose', 'Supervisor: EMP003')],
    });
    expect(owners(months)).toEqual(Array.from({ length: 8 }, () => null));
  });

  it('is read once where it is the only file, whatever is in it', async () => {
    await analyse(STAFF, { 'payroll.pdf': [...PAYROLL, notice('Kavita Rao'), wage('EMP006', 'Sunil Iyer')] });

    expect(readings()).toBe(1);
  });
});

describe('what makes a file one of another kind', () => {
  // By the numbers of the list alone, which the notes have and nothing else.
  const list = listOf(PEOPLE.map(([, name], index) => [String(1001 + index), name] as const));
  const notes = ['Note 1006', 'Note 1007', 'Note 1008'];

  it('is not that its pages are like each other in a word or two: that is no form', async () => {
    const payroll = [slip('1001', 'Ramesh Kumar'), slip('1002', 'P. Nair'), slip('1097', 'V. Das', 'Reporting to: Anil Sharma'), slip('1004', 'Meera Das')];
    const analysis = await analyse(list, { 'payroll.pdf': payroll, 'zz notes.pdf': notes });

    expect(owners(analysis)).toEqual([0, null, null, 3, null, null, null]);
    // The one has a number and no name, the other a name and no number.
    expect(analysis.problems.filter(({ kind }) => kind === 'other-kind-of-file')).toMatchObject([{ pages: [1], employees: [1] }, { pages: [2], employees: [2] }]);
  });

  it('is that it is like no other file, and not that its pages are like each other', async () => {
    const analysis = await analyse(list, {
      'Ramesh Kumar.pdf': [slip('1001', 'Ramesh Kumar')],
      'Priya Nair.pdf': [slip('1002', 'P. Nair')],
      'Anil Sharma.pdf': [slip('1003', 'Anil Sharma')],
      'scan0005.pdf': [slip('1097', 'V. Bose', 'Reporting to: Kavita Rao')],
      'zz notes.pdf': notes,
    });

    expect(owners(analysis)).toEqual([0, null, 2, null, null, null, null]);
    expect(analysis.problems.filter(({ kind }) => kind === 'other-kind-of-file')).toMatchObject([{ pages: [1], employees: [1] }, { pages: [3], employees: [4] }]);
  });

  it('is nothing that can be told where no file is like another', async () => {
    expect(owners(await analyse(STAFF, { 'a.pdf': [slip('EMP001', 'Ramesh Kumar')], 'b.pdf': [wage('EMP005', 'Kavita Rao')] }))).toEqual([0, 4]);
    expect(readings()).toBe(1);
  });
});

describe('the files that are said to be of another kind', () => {
  const said = async (files: Texts): Promise<number[]> => (await analyse(STAFF, files)).otherKindFiles;
  const each = Object.fromEntries(own(10).map((text, index) => [`${PEOPLE[index][1]}.pdf`, [text]]));

  it('are a letter among the payslips, whether or not it takes a page from anybody', async () => {
    expect(await said({ 'payroll.pdf': PAYROLL, 'zz notice.pdf': [notice('Kavita Rao')] })).toEqual([1]);
    expect(await said({ 'payroll.pdf': PAYROLL, 'zz notice 1.pdf': [notice('Kavita Rao')], 'zz notice 2.pdf': [notice('Sunil Iyer')] })).toEqual([1, 2]);
    // To one of the ten, and to somebody who has no payslip here: nobody else's page is touched.
    for (const to of ['Meera Das', 'Imran Bose']) expect(await said({ ...each, 'zz notice.pdf': [notice(to)] })).toEqual([10]);
  });

  it('are a payslip in the form of another employer, which stays with its owner', async () => {
    const analysis = await analyse(STAFF, { 'payroll.pdf': own(4), 'Kavita Rao.pdf': [wage('EMP005', 'Kavita Rao')] });

    expect(analysis.otherKindFiles).toEqual([1]);
    expect(owners(analysis)).toEqual([0, 1, 2, 3, 4]);
    expect(kinds(analysis)).toEqual(['missing-employee']);
  });

  it('are none among payslips of one form, in one PDF alone, and in the payrolls of two months', async () => {
    expect(await said(each)).toEqual([]);
    expect(await said({ 'payroll.pdf': [...PAYROLL, notice('Kavita Rao')] })).toEqual([]);
    expect(await said({ 'October.pdf': own(3), 'November.pdf': own(3) })).toEqual([]);
    expect(await said({ 'October.pdf': own(3), 'November.pdf': PEOPLE.slice(0, 3).map(([id, name]) => wage(id, name)) })).toEqual([]);
  });
});

/** What the rule does not see. Each files a page wrongly: if one of these fails, that is good news, and the page about the tool has to say so. */
describe('known limits', () => {
  it('two notices in a file each, among payslips in a file each, pass for a kind of their own', async () => {
    const analysis = await analyse(STAFF, {
      'Ramesh Kumar.pdf': [PAYROLL[0]],
      'Priya Nair.pdf': [PAYROLL[1]],
      'Anil Sharma.pdf': [slip('EMP003', 'Anil Sharma')],
      'scan0005.pdf': [slip('EMP097', 'V. Bose', 'Reporting to: Kavita Rao')],
      'zz notice 1.pdf': [notice('Sunil Iyer')],
      'zz notice 2.pdf': [notice('Zubin Mistry')],
    });

    expect(owners(analysis)[3]).toBe(4);
  });

  it('so do two notices in one PDF, beside a payroll in one', async () => {
    const analysis = await analyse(STAFF, { 'payroll.pdf': PAYROLL, 'zz notices.pdf': [notice('Kavita Rao'), notice('Sunil Iyer')] });

    expect(owners(analysis)[2]).toBe(2);
  });

  it('a circular that prints somebody’s number is theirs where nothing in the payroll matches', async () => {
    const list = listOf(Array.from({ length: 6 }, (_, index) => [String(1001 + index), ''] as const));
    const analysis = await analyse(list, { 'payroll.pdf': [slip('', 'R. Kumar'), slip('', 'P. Nair'), slip('', 'A. Sharma')], 'zz circular.pdf': [circular(1005)] });

    expect(owners(analysis)).toEqual([null, null, null, 4]);
  });
});

describe('the second reading', () => {
  const files = { 'payroll.pdf': PAYROLL, 'zz notice.pdf': [notice('Kavita Rao')] };

  it('counts its pages from the start again, once every page was counted', async () => {
    const seen: number[] = [];
    await analyse(STAFF, files, { onProgress: (done, total) => seen.push(done, total) });

    expect(seen).toEqual([1, 5, 2, 5, 3, 5, 4, 5, 5, 5, 1, 5, 2, 5, 3, 5, 4, 5, 5, 5]);
  });

  it('stops when it is told to', async () => {
    const controller = new AbortController();
    const onProgress = (done: number, total: number): void => {
      if (done === total) controller.abort();
    };

    await expect(analyse(STAFF, files, { signal: controller.signal, onProgress })).rejects.toMatchObject({ name: 'AbortError' });
    expect(readings()).toBe(2);
  });
});
