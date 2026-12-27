import { describe, expect, it } from 'vitest';
import type { EmployeeList, PayslipAnalysis } from '../src/index';
import { analyseJob, leave, listOf, pdfOfPages, slip } from './support';
import type { NamedPdf, Person } from './support';

/**
 * What a file is called can take a page away from the employee it matches, and never gives a page to
 * anyone. TallyPrime names every file exactly after the employee.
 */
const RAMESH = ['EMP001', 'Ramesh Kumar'] as const;
const ANIL = ['EMP002', 'Anil Sharma'] as const;
const PRIYA = ['EMP003', 'Priya Nair'] as const;
const IYER = ['EMP004', 'S. K. Iyer'] as const;
const STAFF = listOf([RAMESH, ANIL, PRIYA, IYER]);
const NAMES: EmployeeList = { headers: ['Name'], rows: STAFF.rows.map(([, name]) => [name]), nameColumn: 0 };

async function job(list: EmployeeList, files: Readonly<Record<string, readonly string[][]>>): Promise<PayslipAnalysis> {
  const pdfs: NamedPdf[] = [];
  for (const [name, pages] of Object.entries(files)) pdfs.push([name, await pdfOfPages(pages)]);
  return analyseJob(pdfs, list);
}

const ownersByFile = ({ files, pages }: PayslipAnalysis): Record<string, (number | null)[]> => {
  let first = 0;
  return Object.fromEntries(
    files.map(({ name, pageCount }) => [name, pages.slice(first, (first += pageCount)).map(({ employee }) => employee)]),
  );
};
/** The names of the files that hold a page doubted for its file's name. */
const doubted = ({ files, problems }: PayslipAnalysis): string[] => {
  const fileOf = files.flatMap(({ name, pageCount }) => Array.from({ length: pageCount }, () => name));
  return problems.filter(({ kind }) => kind === 'other-file-name').flatMap(({ pages }) => pages.map((page) => fileOf[page]));
};

describe('a longer name than the employee’s', () => {
  const singh = slip(['', 'Ramesh Kumar Singh']);

  it.each([
    'Ramesh Kumar Singh.pdf',
    'October/Ramesh Kumar Singh.pdf',
    'Payslip_Ramesh Kumar Singh_Oct2026.pdf',
    'SINGH, RAMESH KUMAR.PDF',
    'RameshKumarSingh.pdf',
    'Ramesh Kumar Singh (1).pdf',
  ])('takes the page out, also where it is the only one: %s', async (name) => {
    for (const list of [NAMES, STAFF]) {
      const analysis = await job(list, { [name]: [singh] });

      expect(analysis.pages).toEqual([{ employee: null, reason: null }]);
      expect(analysis.problems[0]).toMatchObject({ kind: 'other-file-name', pages: [0], employees: [0] });
    }
  });

  it('says so in a sentence', async () => {
    const one = await job(NAMES, { 'Ramesh Kumar Singh.pdf': [singh] });
    expect(one.problems[0].message).toBe(
      'Page 1 matches Ramesh Kumar, but the file is named after somebody who is not on the list. It is left out until you choose.',
    );
    const several = await job(NAMES, { 'Ramesh Kumar Singh.pdf': [singh], 'Anil Sharma.pdf': [slip(['', 'Anil Sharma'])] });
    expect(several.problems[0].message).toBe(
      'Ramesh Kumar Singh.pdf matches Ramesh Kumar, but the file is named after somebody who is not on the list. It is left out until you choose.',
    );
  });

  it('takes it out where the page cuts the name short, if the word is part of a listed name', async () => {
    const short = slip(['', 'Ramesh Kumar']);

    expect(doubted(await job(NAMES, { 'Ramesh Kumar Nair.pdf': [short] }))).toEqual(['Ramesh Kumar Nair.pdf']);
    expect(doubted(await job(NAMES, { 'Ramesh Kumar final.pdf': [short] }))).toEqual([]);
  });

  it('gives way to the ID: the list may write the name shorter than the payslip', async () => {
    const analysis = await job(STAFF, { 'Ramesh Kumar Singh.pdf': [slip(['EMP001', 'Ramesh Kumar Singh'])] });

    expect(analysis.pages).toEqual([{ employee: 0, reason: 'id-and-name' }]);
  });

  it('does not keep a page from the employee whose name it is', async () => {
    const both: EmployeeList = { ...NAMES, rows: [...NAMES.rows, ['Ramesh Kumar Singh']] };
    const analysis = await job(both, { 'Ramesh Kumar Singh.pdf': [singh], 'Ramesh Kumar.pdf': [slip(['', 'Ramesh Kumar'])] });

    expect(ownersByFile(analysis)).toEqual({ 'Ramesh Kumar Singh.pdf': [4], 'Ramesh Kumar.pdf': [0] });
    expect(analysis.problems.filter(({ kind }) => kind !== 'missing-employee')).toEqual([]);
  });

  it.each([
    'payslips-oct.pdf',
    'scan0001.pdf',
    '1.pdf',
    'Ramesh Kumar.pdf',
    'RAMESH_KUMAR.pdf',
    'Kumar, Ramesh.pdf',
    'RameshKumar2026.pdf',
    'Ramesh Kumar (1).pdf',
    'Copy of Ramesh Kumar.pdf',
    'Mr Ramesh Kumar.pdf',
    'Payslip Ramesh Kumar November 2026.pdf',
    'Ramesh Kumar Weaving Shed.pdf',
    'Ramesh.pdf',
    'Acme Mills Private Limited.pdf',
    'Employee name Ramesh Kumar.pdf',
  ])('is not seen in %s', async (name) => {
    expect((await job(NAMES, { [name]: [slip(['', 'Ramesh Kumar'])] })).pages).toEqual([{ employee: 0, reason: 'name' }]);
  });
});

describe('a month in a file name', () => {
  it('is no part of a name, though the page prints it beside one', async () => {
    const page = ['Acme Mills Private Limited', 'Payslip of Ramesh Kumar', 'November 2026', 'Net pay 38,400.00'];

    expect((await job(NAMES, { 'Ramesh Kumar November.pdf': [page] })).pages).toEqual([{ employee: 0, reason: 'name' }]);
  });
});

describe('the name of another employee', () => {
  const short = slip(['', 'A. Sharma'], { extra: ['Approved by: Ramesh Kumar'] });

  it('takes out a page that has a name and no ID', async () => {
    expect(doubted(await job(NAMES, { 'Anil Sharma.pdf': [short] }))).toEqual(['Anil Sharma.pdf']);
  });

  it('is said, and that it is nobody’s on the list where it is not', async () => {
    const named = await job(NAMES, { 'Anil Sharma.pdf': [short] });
    expect(named.problems[0]).toMatchObject({ kind: 'other-file-name', namedAfter: [1] });
    expect(named.problems[0].message).toMatch(/, but the file is named after Anil Sharma\. It is left out until you choose\.$/);

    const stranger = await job(NAMES, { 'Ramesh Kumar Singh.pdf': [slip(['', 'Ramesh Kumar Singh'])] });
    expect(stranger.problems[0]).toMatchObject({ kind: 'other-file-name', namedAfter: [] });
  });

  it('says nothing on a file with the pages of several, which somebody has named after themselves', async () => {
    const analysis = await job(NAMES, { 'Anil Sharma.pdf': [slip(['', 'Ramesh Kumar']), slip(['', 'Priya Nair'])] });

    expect(ownersByFile(analysis)).toEqual({ 'Anil Sharma.pdf': [0, 2] });
  });
});

describe('files that are named after the employees', () => {
  const manager = { extra: ['Reporting to: Priya Nair (EMP003)'] };
  const zubin = slip(['EMP077', 'Zubin Mistry'], manager);
  const file = (person: Person): Record<string, string[][]> => ({ [`${person[1]}.pdf`]: [slip(person)] });

  it('show the payslip of a stranger who names a colleague with ID and name', async () => {
    const without = await job(STAFF, { ...file(RAMESH), ...file(ANIL), 'Zubin Mistry.pdf': [zubin] });
    expect(ownersByFile(without)).toEqual({ 'Ramesh Kumar.pdf': [0], 'Anil Sharma.pdf': [1], 'Zubin Mistry.pdf': [null] });
    expect(doubted(without)).toEqual(['Zubin Mistry.pdf']);

    // It still counts against the colleague's own: which of the two is hers, only a person can say.
    const beside = await job(STAFF, { ...file(RAMESH), ...file(PRIYA), 'Zubin Mistry.pdf': [zubin] });
    expect(ownersByFile(beside)).toEqual({ 'Ramesh Kumar.pdf': [0], 'Priya Nair.pdf': [null], 'Zubin Mistry.pdf': [null] });
  });

  it.each<[string, string[]]>([
    ['who names the colleague by ID alone', slip(['EMP077', 'Zubin Mistry'], { extra: ['Reporting to: EMP003'] })],
    ['whose file has a second page', zubin],
  ])('show that of one %s', async (_what, page) => {
    const analysis = await job(STAFF, { ...file(RAMESH), ...file(ANIL), 'Payslip Zubin Mistry.pdf': [page, leave('Casual 4')] });

    expect(ownersByFile(analysis)['Payslip Zubin Mistry.pdf']).toEqual([null, null]);
  });

  it('show that of one who shares the surname, and is on the page with an initial', async () => {
    const analysis = await job(STAFF, { ...file(RAMESH), ...file(ANIL), 'Zubin Nair.pdf': [slip(['EMP077', 'Z. Nair'], manager)] });

    expect(doubted(analysis)).toEqual(['Zubin Nair.pdf']);
  });

  it('show it for somebody listed, too, whose ID is mistyped on the list', async () => {
    const list = listOf([RAMESH, ANIL, PRIYA, ['EMP04', 'Kavita Fernandes']]);
    const analysis = await job(list, { ...file(RAMESH), ...file(ANIL), 'Kavita Fernandes.pdf': [slip(['EMP004', 'Kavita Fernandes'], manager)] });

    expect(doubted(analysis)).toEqual(['Kavita Fernandes.pdf']);
  });

  it('show it where the colleague is not the only one the file matches', async () => {
    const list = listOf([RAMESH, ANIL, PRIYA, ['EMP04', 'Kavita Fernandes']]);
    const own = slip(['EMP004', 'K. Fernandes'], manager);
    const analysis = await job(list, { ...file(RAMESH), ...file(ANIL), 'Kavita Fernandes.pdf': [own, leave('Kavita Fernandes', 'Casual 4')] });

    expect(ownersByFile(analysis)['Kavita Fernandes.pdf'][0]).toBeNull();
    expect(doubted(analysis)).toEqual(['Kavita Fernandes.pdf']);
  });

  it('show it where its two pages match two others by what anything may be', async () => {
    const list = listOf([['1021', 'Ramesh Kumar'], ['1022', 'Anil Sharma'], ['7', 'Priya Nair'], ['26', 'S. K. Iyer'], ['1023', 'Kavita Fernandes']]);
    const analysis = await job(list, {
      'Ramesh Kumar.pdf': [slip(['1021', 'R. Kumar'])],
      'Anil Sharma.pdf': [slip(['1022', 'A. Sharma'])],
      'Kavita Fernandes.pdf': [slip(['', 'K. Fernandes'], { days: 26 }), leave('Casual 7')],
    });

    expect(ownersByFile(analysis)).toEqual({ 'Ramesh Kumar.pdf': [0], 'Anil Sharma.pdf': [1], 'Kavita Fernandes.pdf': [null, null] });
  });

  it('show a file that has the payslip of somebody else than its name says, though both are on the list', async () => {
    const analysis = await job(STAFF, { ...file(RAMESH), ...file(PRIYA), 'Anil Sharma.pdf': [slip(IYER)] });

    expect(ownersByFile(analysis)).toEqual({ 'Ramesh Kumar.pdf': [0], 'Priya Nair.pdf': [2], 'Anil Sharma.pdf': [null] });
  });

  describe('and one is saved under the name of a colleague', () => {
    const misnamed = { ...file(RAMESH), ...file(ANIL), 'Anil Sharma (2).pdf': [slip(PRIYA)] };

    it('do not make the only one of hers of a stranger’s who names her with ID and name', async () => {
      const analysis = await job(STAFF, { ...misnamed, 'New joiner.pdf': [zubin] });

      expect(ownersByFile(analysis)).toEqual({
        'Ramesh Kumar.pdf': [0],
        'Anil Sharma.pdf': [1],
        'Anil Sharma (2).pdf': [null],
        'New joiner.pdf': [null],
      });
      expect(doubted(analysis)).toEqual(['Anil Sharma (2).pdf']);
      expect(analysis.problems.find(({ kind }) => kind === 'surplus-payslips')).toEqual({
        kind: 'surplus-payslips',
        message:
          'Priya Nair (EMP003) would get pages from 2 files here, Anil Sharma (2).pdf and New joiner.pdf. They are left out until you choose.',
        pages: [3],
        payslips: [2, 3],
        employees: [2],
      });
    });

    it('nor of a page in a file of her name that begins with the payslip of another', async () => {
      // Every file is saved under the next one's name, and a second page has the number of the next one too.
      const analysis = await job(STAFF, {
        'Ramesh Kumar.pdf': [slip(['EMP002', 'A. Sharma']), leave('Carried forward EMP001')],
        'Anil Sharma.pdf': [slip(['EMP003', 'P. Nair'])],
        'Priya Nair.pdf': [slip(['EMP001', 'R. Kumar'])],
      });

      expect(ownersByFile(analysis)).toEqual({ 'Ramesh Kumar.pdf': [null, null], 'Anil Sharma.pdf': [null], 'Priya Nair.pdf': [null] });
    });

    it('nor of one in her name that matches her by name alone, where the other has her ID', async () => {
      // The page in Priya Nair.pdf is of somebody who is not on the list and reports to her.
      const analysis = await job(STAFF, {
        'Ramesh Kumar.pdf': [slip(['EMP001', 'R. Kumar'])],
        'Anil Sharma.pdf': [slip(['EMP003', 'P. Nair'])],
        'Priya Nair.pdf': [slip(['', 'Zubin Mistry'], { extra: ['Reporting to: Priya Nair'] })],
      });

      expect(ownersByFile(analysis)).toEqual({ 'Ramesh Kumar.pdf': [0], 'Anil Sharma.pdf': [null], 'Priya Nair.pdf': [null] });
    });

    it('nor of one in a file of her own name, which may only mention her', async () => {
      // Every file is called after the one before it: Asha Pillai's payslip is in Priya Nair.pdf and names her as the manager.
      for (const [hers, stranger] of [
        [['', 'Priya Nair'], { person: ['', 'A. Pillai'], extra: ['Reporting to: Priya Nair'] }],
        [['EMP003', 'P. Nair'], { person: ['EMP077', 'Asha Pillai'], extra: ['Reporting to: EMP003'] }],
        [['EMP003', 'Priya Nair'], { person: ['EMP077', 'Asha Pillai'], extra: ['Reporting to: Priya Nair (EMP003)'] }],
      ] as const) {
        const analysis = await job(STAFF, {
          ...file(RAMESH),
          'Anil Sharma.pdf': [slip(hers)],
          'Priya Nair.pdf': [slip(stranger.person, { extra: [...stranger.extra] })],
        });

        expect(ownersByFile(analysis)).toEqual({ 'Ramesh Kumar.pdf': [0], 'Anil Sharma.pdf': [null], 'Priya Nair.pdf': [null] });
      }
    });

    it('takes nothing from her where the name on the page and on its file goes on after hers', async () => {
      const analysis = await job(NAMES, {
        'Ramesh Kumar.pdf': [slip(['', 'Ramesh Kumar'])],
        'Ramesh Kumar Singh.pdf': [slip(['', 'Ramesh Kumar Singh'])],
        'Priya Nair.pdf': [slip(['', 'Priya Nair'])],
      });

      expect(ownersByFile(analysis)).toEqual({ 'Ramesh Kumar.pdf': [0], 'Ramesh Kumar Singh.pdf': [null], 'Priya Nair.pdf': [2] });
    });
  });

  it('show it where a stranger’s is the only one that has the ID and name of somebody', async () => {
    const analysis = await job(STAFF, {
      'Ramesh Kumar.pdf': [slip(['EMP001', 'R. Kumar'])],
      'Anil Sharma.pdf': [slip(['EMP002', 'A. Sharma'])],
      'Zubin Mistry.pdf': [zubin],
    });

    expect(ownersByFile(analysis)).toEqual({ 'Ramesh Kumar.pdf': [0], 'Anil Sharma.pdf': [1], 'Zubin Mistry.pdf': [null] });
  });

  it('show it where the pages go by numbers that anything may be', async () => {
    // Nobody's payslip has an ID, and everybody's says how many days were worked.
    const numbered = listOf([['21', 'Ramesh Kumar'], ['22', 'Anil Sharma'], ['23', 'Priya Nair'], ['24', 'Kavita Fernandes']]);
    const worked = (name: string, days: number): string[][] => [slip(['', name], { days })];
    const analysis = await job(numbered, {
      'Ramesh Kumar.pdf': worked('R. Kumar', 24),
      'Anil Sharma.pdf': worked('A. Sharma', 23),
      'Priya Nair.pdf': worked('P. Nair', 22),
      'Zubin Mistry.pdf': worked('Zubin Mistry', 21),
    });

    expect(ownersByFile(analysis)).toEqual({ 'Ramesh Kumar.pdf': [null], 'Anil Sharma.pdf': [null], 'Priya Nair.pdf': [null], 'Zubin Mistry.pdf': [null] });
    expect(doubted(analysis)).toHaveLength(4);
  });

  it('are at least half of those with one person’s payslip', async () => {
    const half = { ...file(RAMESH), 'x1.pdf': [slip(ANIL)], 'Zubin Mistry.pdf': [zubin] };
    expect(doubted(await job(STAFF, half))).toEqual([]);
    expect(doubted(await job(STAFF, { ...half, ...file(IYER) }))).toEqual(['Zubin Mistry.pdf']);
  });

  it('are not what a job has whose files are called after departments', async () => {
    const department = (name: string, person: Person): string[][] => [slip(['', person[1]], { extra: [name] })];
    const analysis = await job(NAMES, {
      'Weaving Shed.pdf': department('Weaving Shed', RAMESH),
      'Accounts Office.pdf': department('Accounts Office', ANIL),
      'Stores.pdf': department('Stores', PRIYA),
    });

    expect(analysis.pages.map(({ employee }) => employee)).toEqual([0, 1, 2]);
  });

  it('are not named after them where all have the name of one', async () => {
    // Every file is called after the clerk who sent it.
    const clerk = [RAMESH, PRIYA, IYER].map((person, index) => [`Anil Sharma ${index + 1}.pdf`, [slip(person)]] as const);
    const analysis = await job(STAFF, Object.fromEntries(clerk));

    expect(analysis.pages.map(({ employee }) => employee)).toEqual([0, 2, 3]);
    expect(doubted(analysis)).toEqual([]);
  });

  it.each<[string, string, string[][], (number | null)[]]>([
    ['a name that says nothing', 'scan0001.pdf', [slip(PRIYA)], [2]],
    ['a name written shorter', 'P. Nair.pdf', [slip(PRIYA)], [2]],
    ['a name written shorter on the payslip as well', 'P. Nair.pdf', [slip(['EMP003', 'P. Nair'])], [2]],
    ['a name written shorter on list and page', 'Iyer S K.pdf', [slip(IYER)], [3]],
    ['the name of the company', 'Acme Mills.pdf', [slip(PRIYA)], [2]],
    ['words that are not on the page', 'Priya corrected.pdf', [slip(PRIYA)], [2]],
    ['an employee whose name is missing from the list', 'Meera Pillai.pdf', [slip(['EMP005', 'Meera Pillai'])], [4]],
    ['a file with the rest of the staff', 'Weaving Shed.pdf', [slip(PRIYA, { extra: ['Weaving Shed'] }), slip(IYER, { extra: ['Weaving Shed'] })], [2, 3]],
    ['such a file under the name of who put it together', 'Ramesh Kumar (2).pdf', [slip(PRIYA), slip(IYER)], [2, 3]],
  ])('do not disturb %s', async (_what, name, pages, expected) => {
    const list = listOf([RAMESH, ANIL, PRIYA, IYER, ['EMP005', '']]);
    const analysis = await job(list, { ...file(RAMESH), ...file(ANIL), [name]: pages });

    expect(ownersByFile(analysis)[name]).toEqual(expected);
    expect(analysis.problems.filter(({ kind }) => kind !== 'missing-employee')).toEqual([]);
  });

  it('never give a page to anyone', async () => {
    const analysis = await job(STAFF, {
      ...file(RAMESH),
      ...file(ANIL),
      'Priya Nair.pdf': [leave('Casual 4')],
      'S. K. Iyer.pdf': [slip(['', ''])],
    });

    expect(ownersByFile(analysis)).toEqual({ 'Ramesh Kumar.pdf': [0], 'Anil Sharma.pdf': [1], 'Priya Nair.pdf': [null], 'S. K. Iyer.pdf': [null] });
  });
});
