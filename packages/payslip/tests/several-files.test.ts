import { describe, expect, it } from 'vitest';
import type { EmployeeList, PayslipAnalysis, ProblemKind } from '../src/index';
import { analyseJob, leave, listOf, pdfOfPages, slip, slips } from './support';
import type { NamedPdf, Person } from './support';

/**
 * Jobs of several PDFs. The files are one payroll: what is usual is measured over all of them, while a
 * page continues only the page before it in its own file. The names of the files here say nothing, as
 * most do; what one can say is in file-name-evidence.test.ts.
 */
const RAMESH = ['EMP001', 'Ramesh Kumar'] as const;
const ANIL = ['EMP002', 'Anil Sharma'] as const;
const PRIYA = ['EMP003', 'Priya Nair'] as const;
const KAVITA = ['EMP004', 'Kavita Fernandes'] as const;
const STAFF = listOf([RAMESH, ANIL, PRIYA, KAVITA]);
const idsOnly = (ids: string[]): EmployeeList => ({ headers: ['ID'], rows: ids.map((id) => [id]), idColumn: 0 });
const namesOnly = (names: string[]): EmployeeList => ({ headers: ['Name'], rows: names.map((name) => [name]), nameColumn: 0 });

/** One file for each entry, by its name, holding the pages given. */
async function job(list: EmployeeList, files: Readonly<Record<string, readonly string[][]>>): Promise<PayslipAnalysis> {
  const pdfs: NamedPdf[] = [];
  for (const [name, pages] of Object.entries(files)) pdfs.push([name, await pdfOfPages(pages)]);
  return analyseJob(pdfs, list);
}

/** A file of one page for each payslip: "scan-1.pdf", "scan-2.pdf". */
const singly = (pages: readonly string[][]): Record<string, string[][]> =>
  Object.fromEntries(pages.map((page, index) => [`scan-${index + 1}.pdf`, [page]]));

const owners = ({ pages }: PayslipAnalysis): (number | null)[] => pages.map(({ employee }) => employee);
/** The kinds of problem about pages, each with its pages. */
const aboutPages = ({ problems }: PayslipAnalysis): [ProblemKind, number[]][] =>
  problems.filter(({ kind }) => kind !== 'missing-employee').map(({ kind, pages }) => [kind, pages]);

describe('a payroll in a file for each payslip', () => {
  it('is one job: every page has its employee, and the files say where it is', async () => {
    const analysis = await job(STAFF, singly(slips([RAMESH, ANIL, PRIYA, KAVITA])));

    expect(analysis.pages).toEqual([0, 1, 2, 3].map((employee) => ({ employee, reason: 'id-and-name' })));
    expect(analysis.problems).toEqual([]);
    expect(analysis.files).toEqual(
      [1, 2, 3, 4].map((number) => ({
        name: `scan-${number}.pdf`,
        pageCount: 1,
        firstPage: number - 1,
        digest: expect.stringMatching(/^[0-9a-f]{64}$/),
      })),
    );
    expect(new Set(analysis.files.map(({ digest }) => digest)).size).toBe(4);
  });

  it('mixes with a PDF that holds several payslips', async () => {
    const analysis = await job(STAFF, { 'rest.pdf': slips([KAVITA, RAMESH]), ...singly(slips([PRIYA, ANIL])) });

    expect(owners(analysis)).toEqual([3, 0, 2, 1]);
    expect(analysis.problems).toEqual([]);
  });
});

describe('the first page of a file', () => {
  it('continues nothing, though the page before it in the job is somebody’s', async () => {
    const analysis = await job(STAFF, { 'a.pdf': [slip(RAMESH)], 'b.pdf': [leave('Casual 4')], 'c.pdf': [slip(ANIL)] });

    expect(owners(analysis)).toEqual([0, null, 1]);
    expect(aboutPages(analysis)).toEqual([['unmatched-page', [1]]]);
    expect(analysis.problems[0].message).toBe('b.pdf matches no one on the list and will be left out.');
  });

  it('is no second page either for having the name of the employee before it', async () => {
    const second = leave('Ramesh Kumar', 'Casual 4');
    const others = { 'c.pdf': [slip(ANIL)], 'd.pdf': [slip(PRIYA)] };

    const apart = await job(STAFF, { 'a.pdf': [slip(RAMESH)], 'b.pdf': [second], ...others });
    expect(owners(apart)).toEqual([0, null, 1, 2]);
    expect(aboutPages(apart)).toEqual([['unconfirmed-name', [1]]]);

    const together = await job(STAFF, { 'a.pdf': [slip(RAMESH), second], ...others });
    expect(owners(together)).toEqual([0, 0, 1, 2]);
    expect(together.problems.filter(({ kind }) => kind !== 'missing-employee')).toEqual([]);
  });

  it('does not lend a stray number to the employee of the file before', async () => {
    const analysis = await job(idsOnly(['1', '2', '3']), {
      'a.pdf': [slip(['1', ''])],
      'b.pdf': [slip(['2', ''])],
      'c.pdf': [leave('Page 2 of 2')],
      'd.pdf': [slip(['3', ''])],
    });

    expect(owners(analysis)).toEqual([0, 1, null, 2]);
    expect(aboutPages(analysis)).toEqual([['stray-number', [2]]]);
    expect(analysis.problems[0].message).toBe(
      'c.pdf matches 2 by a number alone, and too few of the other payslips here read like it. It is left out until you choose.',
    );
    // Behind the payslip of the same employee it is no stray one.
    const behind = await job(idsOnly(['1', '2', '3']), {
      'a.pdf': [slip(['1', ''])],
      'b.pdf': [slip(['2', '']), leave('Page 2 of 2')],
      'd.pdf': [slip(['3', ''])],
    });
    expect(owners(behind)).toEqual([0, 1, 1, 2]);
  });

  it('is a payslip of somebody not on the list when it reads like one', async () => {
    const analysis = await job(STAFF, singly([slip(RAMESH), slip(['EMP077', 'Zubin Mistry']), slip(ANIL)]));

    expect(owners(analysis)).toEqual([0, null, 1]);
    expect(analysis.problems[0]).toMatchObject({
      kind: 'unlisted-payslip',
      message: 'scan-2.pdf looks like the payslip of someone who is not on the list. It is left out.',
    });
  });
});

describe('what is usual', () => {
  it('is what most employees of the job have, so that a name alone is doubted in a file of its own', async () => {
    const stranger = slip(['EMP077', 'Ramesh Kumar Singh']);
    const analysis = await job(STAFF, singly([slip(ANIL), slip(PRIYA), stranger]));

    expect(owners(analysis)).toEqual([1, 2, null]);
    expect(analysis.problems[0].message).toBe(
      'scan-3.pdf has the name of Ramesh Kumar (EMP001) but not the ID, unlike other payslips here. It is left out until you choose.',
    );
  });

  it('is measured over all of them for a number alone as well: names written differently are no doubt', async () => {
    const numbered = listOf([['1023', 'Ramesh Kumar'], ['1024', 'Anil Sharma'], ['1025', 'Priya Nair']]);
    const analysis = await job(numbered, singly(slips([['1023', 'R. Kumar'], ['1024', 'A. Sharma'], ['1025', 'P. Nair']])));

    expect(analysis.pages).toEqual([0, 1, 2].map((employee) => ({ employee, reason: 'id' })));
    expect(analysis.problems).toEqual([]);
  });

  it('and for how many people a payslip names', async () => {
    const people = [RAMESH, ANIL, PRIYA, KAVITA] as const;
    const signed = people.map((person) => slip(person, { extra: ['Reporting to: Meera Pillai', 'Approved by: Deepa Iyer'] }));
    const analysis = await job(listOf([...people, ['EMP005', 'Meera Pillai'], ['EMP006', 'Deepa Iyer']]), singly(signed));

    expect(owners(analysis)).toEqual([0, 1, 2, 3]);
  });
});

describe('an employee who would get pages out of several files', () => {
  it('gets none of them until a person has chosen, and is told which files they are', async () => {
    const zubin = slip(['EMP077', 'Zubin Mistry'], { extra: ['Reporting to: Priya Nair (EMP003)'] });
    const analysis = await job(STAFF, singly([slip(RAMESH), slip(PRIYA), zubin, slip(ANIL)]));

    expect(owners(analysis)).toEqual([0, null, null, 1]);
    expect(analysis.problems[0]).toEqual({
      kind: 'surplus-payslips',
      message: 'Priya Nair (EMP003) would get pages from 2 files here, scan-2.pdf and scan-3.pdf. They are left out until you choose.',
      pages: [1, 2],
      payslips: [1, 2],
      employees: [2],
    });
  });

  it('is found where the two files follow each other and nobody else is there to compare with', async () => {
    expect(owners(await job(STAFF, singly(slips([PRIYA, PRIYA]))))).toEqual([null, null]);
    expect(owners(await job(STAFF, singly(slips([RAMESH, PRIYA, PRIYA]))))).toEqual([0, null, null]);
  });

  it('is everybody where the files are two months of the same people, so that no payslip holds both', async () => {
    const month = (name: string): string[][] => [RAMESH, ANIL, PRIYA].map((person) => slip(person, { month: name }));
    const analysis = await job(STAFF, { 'nov.pdf': month('November 2026'), 'oct.pdf': month('October 2026') });

    expect(owners(analysis)).toEqual([null, null, null, null, null, null]);
    expect(analysis.problems[0].message).toBe(
      'Ramesh Kumar (EMP001) would get pages from 2 files here, page 1 of nov.pdf and page 1 of oct.pdf. They are left out until you choose.',
    );
    // One PDF that holds two months of everybody is split as before.
    expect(owners(await job(STAFF, { 'both.pdf': [...slips([RAMESH, RAMESH]), ...slips([ANIL, ANIL])] }))).toEqual([0, 0, 1, 1]);
  });

  it.each<[string, EmployeeList, string[][]]>([
    ['a second document with both the ID and the name', STAFF, [leave('Employee number: EMP001', 'Ramesh Kumar', 'Casual 4')]],
    ['a letter with the name alone', namesOnly(['Ramesh Kumar', 'Anil Sharma', 'Priya Nair']), [['To whom it may concern', 'We confirm that Ramesh Kumar has approved the leave of Zubin Mistry']]],
  ])('and so are the pages of %s', async (_what, list, pages) => {
    const analysis = await job(list, { 'letter.pdf': pages, 'pay.pdf': [slip(RAMESH), leave('Casual 4'), slip(ANIL), slip(PRIYA)] });

    expect(owners(analysis)).toEqual([null, null, null, 1, 2]);
    // The later page of the payslip goes with its first.
    expect(analysis.problems[0]).toMatchObject({ kind: 'surplus-payslips', pages: [0, 1, 2], payslips: [0, 1], employees: [0] });
    expect(analysis.problems[0].message).toMatch(/They are left out, with the pages that go with them, until you choose\.$/);
  });

  it('also where the pages have no form that tells what they are', async () => {
    const analysis = await job(idsOnly(['E41', 'E42']), singly([['No. E41'], ['Code E41'], ['Badge E42']]));

    expect(owners(analysis)).toEqual([null, null, 1]);
  });

  it('still would where one of the pages was left out as a stray number, if it reads like a payslip', async () => {
    const wage = (id: string): string[] => ['Beta Textiles Wage Slip', `Token ${id}`, 'Gross earnings Deductions Advance recovered', 'Balance payable Signature Overtime Bonus Canteen'];
    // 3's own payslip is one of three in another form. Number 88 is not on the list, and worked 3 days.
    const analysis = await job(idsOnly(['1', '2', '3', '4', '5', '6']), {
      ...singly(slips([['1', ''], ['2', ''], ['5', ''], ['6', '']])),
      'stranger.pdf': [slip(['88', ''], { days: 3 })],
      'wage-3.pdf': [wage('3')],
      'wage-4.pdf': [wage('4')],
      'wage-4 again.pdf': [wage('4')],
    });

    expect(owners(analysis)).toEqual([0, 1, 4, 5, null, null, null, null]);
    expect(analysis.problems.find(({ kind }) => kind === 'surplus-payslips')).toMatchObject({
      message: '3 would get 2 payslips here, stranger.pdf and wage-3.pdf, where others get 1. They are left out until you choose.',
      pages: [4],
      payslips: [4, 5],
    });
  });

  it('is not one for a page of another kind that has the number, where only one more of its kind is there', async () => {
    const voucher = (number: string): string[] => ['Canteen voucher', `Token ${number}`];
    const analysis = await job(idsOnly(['1', '2', '3', '4', '5', '6']), {
      ...singly(slips([['1', ''], ['2', ''], ['3', ''], ['5', ''], ['6', '']])),
      'v3.pdf': [voucher('3')],
      'v4.pdf': [voucher('4')],
    });

    expect(owners(analysis)).toEqual([0, 1, 2, 4, 5, null, null]);
    expect(aboutPages(analysis)).toEqual([['stray-number', [5]], ['stray-number', [6]]]);
  });

  it('still would where the other page was left out for having the number and not the name, if no page has both', async () => {
    const numbered = listOf([['20', 'Deepa Rao'], ['23', 'Zubin Joshi'], ['24', 'Ramesh Sharma'], ['30', 'Anil Das']]);
    const days20 = slip(['', 'Arun Singh'], { days: 20 });
    const both = singly(slips([['23', 'Zubin Joshi'], ['30', 'Anil Das']]));
    // The payslip of somebody whose name the list has in another way, and who reports to Deepa Rao.
    const names = slip(['', 'R. Sharma'], { extra: ['Reporting to: Deepa Rao'], days: 26 });
    const deepa = slip(['20', 'Deepa Rao']);

    expect(aboutPages(await job(numbered, { ...both, 'x.pdf': [days20], 'y.pdf': [deepa] }))).toEqual([['unconfirmed-number', [2]]]);
    // Where most payslips print no ID, a name alone is enough, and here it is not hers.
    const unnumbered = singly([slip(['23', 'Zubin Joshi']), slip(['', 'Anil Das'])]);
    const analysis = await job(numbered, { ...unnumbered, 'x.pdf': [days20], 'y.pdf': [names] });
    expect(owners(analysis)).toEqual([1, 3, null, null]);
    expect(aboutPages(analysis)).toEqual([['unconfirmed-number', [2]], ['surplus-payslips', [3]]]);
  });

  it('is told apart from one with more payslips than others in one of the files', async () => {
    const analysis = await job(STAFF, { 'a.pdf': slips([RAMESH, PRIYA, PRIYA]), 'b.pdf': [slip(ANIL)], 'c.pdf': [slip(KAVITA)] });

    expect(owners(analysis)).toEqual([0, null, null, 1, 3]);
    expect(analysis.problems[0].message).toBe(
      'Priya Nair (EMP003) would get 2 payslips here, page 2 of a.pdf and page 3 of a.pdf, where others get 1. They are left out until you choose.',
    );
  });
});

describe('the pages a page is compared with', () => {
  // Two programs' payslips, whose words have little in common.
  const other = ([id, name]: Person): string[] => [
    'Beta Textiles Wage Slip', `Token ${id} Worker ${name}`, 'Gross earnings Deductions Advance recovered', 'Balance payable Signature Overtime Bonus Canteen',
  ];
  const people = Array.from({ length: 12 }, (_, index) => [`EMP${101 + index}`, `Worker ${'ABCDEFGHIJKL'[index]}son`] as const);
  const files: Record<string, string[][]> = {
    // The payslip behind the first one is a stranger's, in the other form.
    'a.pdf': [slip(people[0]), other(['EMP999', 'Zubin Mistry'])],
    ...Object.fromEntries(people.slice(1, 7).map((person, index) => [`m-${index}.pdf`, [slip(person)]])),
    ...Object.fromEntries(people.slice(7).map((person, index) => [`z-${index}.pdf`, [other(person)]])),
  };

  it('are one of every file, however far down the list its name puts it', async () => {
    const analysis = await job(listOf(people), files);

    expect(owners(analysis)).toEqual([0, null, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(aboutPages(analysis)).toEqual([['unlisted-payslip', [1]]]);
    expect(analysis.problems[0].message).toMatch(/^Page 2 of a\.pdf looks like the payslip of someone/);
  });

  it('vouch for a number alone if they open their file, and not where a stray number has matched a later page', async () => {
    // The payslips print no ID, and the number of days off on the second pages is somebody's.
    const numbered = idsOnly(['1', '2', '3', '4', '5', '6']);
    const pages = (days: number): string[][] => [slip(['', 'Somebody']), leave(`Casual ${days}`)];
    const analysis = await job(numbered, { 'a.pdf': pages(1), 'b.pdf': pages(2), 'c.pdf': pages(3), 'd.pdf': [slip(['4', ''])], 'e.pdf': [slip(['5', ''])] });

    expect(owners(analysis)).toEqual([null, null, null, null, null, null, 3, 4]);
  });

  it('are its first payslip, wherever in the file that stands', async () => {
    const [ramesh, anil, priya] = slips([RAMESH, ANIL, PRIYA]);
    const list = listOf([RAMESH, ANIL, PRIYA, KAVITA, ['EMP005', 'Sunil Das']]);
    const workers = { 'Workers.pdf': [other(KAVITA), other(['EMP005', 'Sunil Das']), slip(['EMP077', 'Zubin Mistry'])] };
    const cover = ['Acme Mills Private Limited', 'Payroll of the staff'];
    for (const staff of [[ramesh, anil, priya], [cover, ramesh, anil, priya], [cover, leave('For all'), ramesh, anil, priya]]) {
      const analysis = await job(list, { 'Staff.pdf': staff, ...workers });

      // Zubin Mistry is on no list, and his payslip is no second page of Sunil's.
      expect(owners(analysis).slice(-3)).toEqual([3, 4, null]);
      expect(aboutPages(analysis).at(-1)?.[0]).toBe('unlisted-payslip');
    }
  });

  it('are of every form there is in the other files, and not only of the first', async () => {
    // The second payslip of b.pdf is in the form of the later ones of a.pdf, and its employee is not on the list.
    const analysis = await job(STAFF, {
      'a.pdf': [other(RAMESH), slip(ANIL), slip(PRIYA)],
      'b.pdf': [other(KAVITA), slip(['EMP099', 'Zubin Mistry'])],
    });

    expect(owners(analysis)).toEqual([0, 1, 2, 3, null]);
    expect(aboutPages(analysis)).toEqual([['unlisted-payslip', [4]]]);
  });

  it('are those of the one other file that has any, where its own has none', async () => {
    const analysis = await job(STAFF, { 'a.pdf': slips([RAMESH, ANIL, PRIYA]), 'b.pdf': [slip(['EMP099', 'Zubin Mistry'])] });

    expect(owners(analysis)).toEqual([0, 1, 2, null]);
    expect(aboutPages(analysis)).toEqual([['unlisted-payslip', [3]]]);
  });

  it('are never the page itself, though the payslip before it reads like it', async () => {
    // What the statement shares with the payslips is all on Ramesh's too. It has a third of what makes a payslip.
    const statement = leave('November 2026', 'EMP003 Priya Nair', 'Casual 4');
    const analysis = await job(STAFF, { 'a.pdf': [slip(RAMESH)], 'b.pdf': [statement, slip(PRIYA)], 'c.pdf': [slip(ANIL)], 'd.pdf': [slip(KAVITA)] });

    expect(owners(analysis)).toEqual([0, 2, 2, 1, 3]);
    expect(aboutPages(analysis)).toEqual([]);
  });

  it('are none where a file has no payslip in it', async () => {
    // Every leave statement has the company's name on it, and so do the payslips.
    const analysis = await job(STAFF, {
      'a.pdf': [slip(RAMESH), leave('EMP001', 'Ramesh Kumar', 'Casual 4')],
      'b.pdf': [leave('For the whole of the staff')],
      'c.pdf': [slip(ANIL)],
      'd.pdf': [slip(PRIYA)],
    });

    expect(owners(analysis)).toEqual([0, 0, null, 1, 2]);
    expect(aboutPages(analysis)).toEqual([['unmatched-page', [2]]]);
  });

  it('have to be there for a number alone, which is nobody’s ID where nothing shows what the payslips read like', async () => {
    // Nothing on the payslips matches the list. The later pages, or how many days were worked, have a number that is somebody's.
    const later = await job(idsOnly(['1', '2', '3']), {
      'a.pdf': [slip(['', 'Somebody']), leave('Casual 1')],
      'b.pdf': [slip(['', 'Somebody Else']), leave('Casual 2')],
    });
    expect(owners(later)).toEqual([null, null, null, null]);

    const first = await job(idsOnly(['21', '22', '23']), singly([slip(['', 'Somebody'], { days: 21 }), other(['', 'Somebody Else 22'])]));
    expect(owners(first)).toEqual([null, null]);
    expect(aboutPages(first)).toEqual([['stray-number', [0]], ['stray-number', [1]]]);

    // One PDF with one payslip in it has always gone by the number, and still does, also beside a file that matches nobody.
    expect(owners(await job(idsOnly(['21']), { 'a.pdf': [slip(['21', ''])] }))).toEqual([0]);
    expect(owners(await job(idsOnly(['21']), { 'a.pdf': [slip(['21', ''])], 'b.pdf': [slip(['88', ''])] }))).toEqual([0, null]);
  });

  it('must for a number alone be more than half of them like the page, or strays vouch for each other', async () => {
    const ids = ['1001', '1002', '1003', '1004', '1005', '1006', '1007', '1008', '1011'];
    // Eight payslips of two pages, scanned to a file for each page. 1011 has no payslip here. 1002 has, and it might be either page.
    const notes = ids.slice(0, 8).map((_, index) => (index === 0 ? 'Guarantor for the loan of 1011' : index === 7 ? 'Guarantor for the loan of 1002' : 'No loan'));
    const pages = ids.slice(0, 8).flatMap((id, index) => [slip([id, '']), leave(notes[index])]);
    const analysis = await job(idsOnly(ids), Object.fromEntries(pages.map((page, index) => [`page-${index + 1}.pdf`, [page]])));

    expect(owners(analysis)).toEqual([0, null, null, null, 2, null, 3, null, 4, null, 5, null, 6, null, 7, null]);
    expect(aboutPages(analysis).filter(([kind]) => kind === 'stray-number')).toEqual([['stray-number', [1]], ['stray-number', [15]]]);
    expect(analysis.problems.find(({ kind }) => kind === 'stray-number')?.message).toBe(
      'page-2.pdf matches 1011 by a number alone, and too few of the other payslips here read like it. It is left out until you choose.',
    );
  });

  it('are enough for a number alone where two programs wrote the payslips, in a file each', async () => {
    const analysis = await job(idsOnly(['71', '72', '73', '81', '82', '83']), {
      'staff.pdf': slips([['71', ''], ['72', ''], ['73', '']]),
      'workers.pdf': [other(['81', 'Somebody']), other(['82', 'Somebody Else']), other(['83', 'Another'])],
    });

    expect(owners(analysis)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('are too few for a number alone at half of them: of two forms, one has to be on most of the files', async () => {
    const numbers = (from: number, count: number): string[] => Array.from({ length: count }, (_, index) => String(from + index));
    const list = idsOnly([...numbers(71, 5), ...numbers(81, 3)]);
    const files = (count: number) => singly([...numbers(71, count).map((id) => slip([id, ''])), ...numbers(81, 3).map((id) => other([id, 'Somebody']))]);

    // Each of four is held against three like it and three of the other form.
    expect(owners(await job(list, files(4)))).toEqual([null, null, null, null, null, null, null]);
    expect(owners(await job(list, files(5)))).toEqual([0, 1, 2, 3, 4, null, null, null]);
  });

  it('do not make the only page that is filed look like the only one there is', async () => {
    // 21 has a wage slip. The last payslip is of somebody who is not on the list and worked 21 days.
    const days = 19;
    const analysis = await job(idsOnly(['21', '22', '23', '24', '25', '26']), {
      ...singly(['22', '23', '24'].map((id) => slip([id, ''], { days }))),
      ...Object.fromEntries(['21', '25', '26'].map((id) => [`wage-${id}.pdf`, [other([id, 'Somebody'])]])),
      'z.pdf': [slip(['88', ''], { days: 21 })],
    });

    expect(owners(analysis)).toEqual([null, null, null, null, null, null, null]);
    expect(analysis.problems.find(({ kind }) => kind === 'surplus-payslips')).toMatchObject({ pages: [6], payslips: [3, 6], employees: [0] });
  });

  it('leave two very short payslips to a person, since of two every word of one passes for the form’s', async () => {
    const terse = (id: string, name: string, department: string, pay: string): string[] => [`Emp No: ${id}`, `Name: ${name}`, `Dept: ${department}`, `Net pay: ${pay}`];
    const two = [terse('41', 'Ramesh Kumar', 'Weaving Shed', '18,400.00'), terse('42', 'Kavita Fernandes', 'Accounts Office', '22,150.00')];

    expect(owners(await job(idsOnly(['41', '42']), singly(two)))).toEqual([null, null]);
    // A third shows what the form is, and with the name beside the number there is nothing to doubt.
    const three = [...two, terse('43', 'Anil Sharma', 'Stores', '19,900.00')];
    expect(owners(await job(idsOnly(['41', '42', '43']), singly(three)))).toEqual([0, 1, 2]);
    expect(owners(await job(listOf([['41', 'Ramesh Kumar'], ['42', 'Kavita Fernandes']]), singly(two)))).toEqual([0, 1]);
    // The same goes for a form that only two of the payslips have.
    const forms = singly([slip(['71', '']), other(['81', 'Somebody']), other(['82', 'Somebody Else'])]);
    expect(owners(await job(idsOnly(['71', '81', '82']), forms))).toEqual([null, null, null]);
  });

  it('give the same answer whatever order the files are in', async () => {
    const found = async (order: string[]): Promise<Record<string, (number | null)[]>> => {
      const analysis = await job(listOf(people), Object.fromEntries(order.map((name) => [name, files[name]])));
      let first = 0;
      return Object.fromEntries(
        analysis.files.map(({ name, pageCount }) => [name, owners(analysis).slice(first, (first += pageCount))]),
      );
    };
    const names = Object.keys(files);
    const expected = await found(names);

    expect(await found([...names].reverse())).toEqual(expected);
    expect(await found([...names.slice(5), ...names.slice(0, 5)])).toEqual(expected);
  });
});

describe('what is said of pages in several files', () => {
  it('names the file, and the page where the file has more than one', async () => {
    const analysis = await job(listOf([RAMESH, ANIL, PRIYA]), {
      'a.pdf': [slip(RAMESH), [], []],
      'b.pdf': [[]],
      'c.pdf': [slip(['EMP009', 'Zubin Mistry']), slip(['EMP010', 'Sunil Das'])],
      'd.pdf': [slip(['EMP011', 'Arun Bose'])],
      'e.pdf': [['Register of November', 'Emp EMP002 and EMP003'], slip(ANIL)],
    });

    expect(owners(analysis)).toEqual([0, null, null, null, null, null, null, null, 1]);
    expect(analysis.problems.map(({ message }) => message)).toEqual([
      'Pages 2–3 of a.pdf and b.pdf contain no text, as a scanned page does, and cannot be read here. They are left out until you choose.',
      'Pages 1–2 of c.pdf and d.pdf look like payslips of people who are not on the list. They are left out.',
      'Page 1 of e.pdf matches both Anil Sharma (EMP002) and Priya Nair (EMP003). It is left out until you choose.',
      'No page was found for Priya Nair (EMP003).',
    ]);
  });

  it('says of a job of scans that they are scans', async () => {
    const { problems } = await job(STAFF, { 'a.pdf': [[]], 'b.pdf': [[]] });

    expect(problems[0].message).toMatch(/^These PDFs contain no text, only pictures of pages: they are scans\./);
  });
});
