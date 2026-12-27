import type { AnalysisProblem, MatchReason, PageMatch, PayslipAnalysis } from '@odt/payslip';
import { describe, expect, it } from 'vitest';
import { assignmentOf, candidatesOf, employeeBefore, noIdFound, problemOf, reviewSentence, reviewSplit } from './review';

const page = (employee: number | null, reason: MatchReason | null = employee === null ? null : 'id-and-name'): PageMatch => ({
  employee,
  reason,
});

/** One PDF, with pages to spare for every test. */
const ONE: PayslipAnalysis['files'] = [{ name: 'payroll.pdf', pageCount: 20, firstPage: 0, digest: '' }];

/** Nine employees and one of everything a person has to look at, as the engine reports it. */
const analysis: PayslipAnalysis = {
  pages: [
    page(null),
    page(0),
    page(1),
    page(3),
    page(null),
    page(4),
    page(5),
    page(null),
    page(6),
    page(null),
    page(null),
    page(8),
    page(4),
  ],
  problems: [
    { kind: 'no-text', message: '', pages: [4], employees: [] },
    { kind: 'unmatched-page', message: '', pages: [0], employees: [] },
    { kind: 'unlisted-payslip', message: '', pages: [7], employees: [] },
    { kind: 'ambiguous-page', message: '', pages: [9], employees: [5, 6] },
    { kind: 'id-name-conflict', message: '', pages: [10], employees: [7, 8] },
    { kind: 'split-employee', message: '', pages: [5, 12], employees: [4] },
    { kind: 'missing-employee', message: '', pages: [], employees: [2] },
  ],
  files: ONE,
  otherKindFiles: [],
};
const EMPLOYEES = [0, 1, 2, 3, 4, 5, 6, 7, 8];
const label = (employee: number): string => `E${employee}`;

const review = (choices: [number, number | null][] = []): ReturnType<typeof reviewSplit> =>
  reviewSplit(analysis, new Map(choices), EMPLOYEES, label);

describe('the split as the engine found it', () => {
  it('has a row per payslip in the order of the PDF, then the employees without a page', () => {
    expect(review().rows.map((row) => [row.key, row.pages])).toEqual([
      ['p0', [0]],
      ['e0', [1]],
      ['e1', [2]],
      ['e3', [3]],
      ['p4', [4]],
      ['e4', [5, 12]],
      ['e5', [6]],
      ['p7', [7]],
      ['e6', [8]],
      ['p9', [9]],
      ['p10', [10]],
      ['e8', [11]],
      ['e2', []],
      ['e7', []],
    ]);
  });

  it('says of each page without an employee why it has none, and waits for a decision', () => {
    const rows = new Map(review().rows.map((row) => [row.key, row]));

    expect(rows.get('p0')).toMatchObject({ flag: 'decide', leftOut: false, notes: ['Matches no one on the list.'] });
    expect(rows.get('p7')?.notes).toEqual(['Reads like a payslip, but for someone who is not on the list.']);
    expect(rows.get('p9')?.notes).toEqual(['Matches both E5 and E6.']);
    expect(rows.get('p4')?.notes).toEqual(['Is blank or a picture of text, as a scanned page is, so it could not be read.']);
    expect(rows.get('p10')?.notes).toEqual(['Has the ID of E7 but the name of E8.']);
    expect(review().undecided).toEqual([0, 4, 7, 9, 10]);
  });

  it('marks a payslip whose pages are not together', () => {
    const rows = new Map(review().rows.map((row) => [row.key, row]));

    expect(rows.get('e4')).toMatchObject({ flag: 'look', notes: ['These pages are in separate places in the PDF.'] });
    expect(rows.get('e0')).toMatchObject({ matched: 'id-and-name', flag: null, notes: [] });
  });

  it('lists an employee without a page', () => {
    const [nowhere, waiting] = review().rows.slice(-2);

    expect(nowhere).toMatchObject({
      employee: 2,
      matched: null,
      flag: 'look',
      notes: ['No page was found for this employee.'],
    });
    // A page that may be theirs is there, but waits for the visitor.
    expect(waiting).toMatchObject({ employee: 7, notes: ['No page yet. Decide who gets page 11 first.'] });
  });

  it('counts what there is to look at', () => {
    const found = review();

    expect(found.payslips).toEqual([0, 1, 3, 4, 5, 6, 8]);
    expect(found.pagesToLook).toBe(7);
    expect(found.withoutPage).toBe(2);
    expect(reviewSentence(found, EMPLOYEES.length)).toBe(
      '7 payslips found for 9 employees. 7 pages need a look. 2 employees have no page.',
    );
  });

  it('names what the engine found wrong with a page', () => {
    expect(problemOf(analysis, 9)).toMatchObject({ kind: 'ambiguous-page', employees: [5, 6] });
    expect(problemOf(analysis, 5)).toBeUndefined();
    expect(problemOf(analysis, 1)).toBeUndefined();
  });
});

describe('a page that has somebody’s number and not the name', () => {
  const doubted: PayslipAnalysis = {
    pages: [page(0), page(null), page(null), page(1)],
    problems: [
      { kind: 'unconfirmed-number', message: '', pages: [1], employees: [2] },
      { kind: 'id-name-conflict', message: '', pages: [2], employees: [2, 1] },
    ],
    files: ONE,
    otherKindFiles: [],
  };
  const reviewed = (choices: [number, number | null][] = []): ReturnType<typeof reviewSplit> =>
    reviewSplit(doubted, new Map(choices), [0, 1, 2], label);

  it('waits for a decision, and says whose number it is', () => {
    const found = reviewed();

    expect(found.undecided).toEqual([1, 2]);
    expect(found.rows[1]).toMatchObject({
      key: 'p1',
      flag: 'decide',
      notes: ['Has the number of E2 but not the name, unlike other payslips here.'],
    });
    expect(found.rows[2].notes).toEqual(['Has the ID of E2 but the name of E1.']);
  });

  it('goes to whoever the visitor chooses', () => {
    const settled = reviewed([[1, 2], [2, null]]);

    expect(settled.assignment).toEqual([0, 2, null, 1]);
    expect(settled.undecided).toEqual([]);
    expect(settled.rows[1]).toMatchObject({ employee: 2, matched: 'by-hand', flag: null, notes: ['Page 2 assigned by you.'] });
  });
});

describe('a page that has somebody’s name and not the number', () => {
  it('waits for a decision, and says whose name it is', () => {
    const doubted: PayslipAnalysis = {
      pages: [page(0), page(null)],
      problems: [{ kind: 'unconfirmed-name', message: '', pages: [1], employees: [0] }],
      files: ONE,
      otherKindFiles: [],
    };
    const found = reviewSplit(doubted, new Map(), [0], label);

    expect(found.undecided).toEqual([1]);
    expect(found.rows[1].notes).toEqual(['Has the name of E0 but not the ID, unlike other payslips here.']);
  });
});

describe('a PDF with one payslip in it, that has somebody’s number and not the name', () => {
  it('is not compared with other payslips, of which there are none', () => {
    const single: PayslipAnalysis = {
      pages: [page(null)],
      problems: [{ kind: 'unconfirmed-number', message: '', pages: [0], employees: [1] }],
      files: ONE,
      otherKindFiles: [],
    };

    expect(reviewSplit(single, new Map(), [0, 1], label).rows[0].notes).toEqual(['Has the number of E1 but not the name.']);
  });
});

describe('payslips that would be more than others get', () => {
  it('wait one by one, and the employee waits with them', () => {
    const surplus: PayslipAnalysis = {
      pages: [page(0), page(null), page(null)],
      problems: [{ kind: 'surplus-payslips', message: '', pages: [1, 2], payslips: [1], employees: [1] }],
      files: ONE,
      otherKindFiles: [],
    };
    const found = reviewSplit(surplus, new Map(), [0, 1], label);

    expect(found.undecided).toEqual([1, 2]);
    expect(found.rows[1].notes).toEqual(['E1 would get more payslips than others do with this page.']);
    expect(found.rows[2].notes).toEqual(['Goes with a payslip that may be for E1, which is left out.']);
    expect(found.rows.at(-1)).toMatchObject({ employee: 1, notes: ['No page yet. Decide who gets pages 2–3 first.'] });
    const settled = reviewSplit(surplus, new Map([[1, 1], [2, null]]), [0, 1], label);
    expect(settled.assignment).toEqual([0, 1, null]);
    expect(settled.withoutPage).toBe(0);
  });
});

describe('a page that matches someone by a number alone', () => {
  it('says so, also where the list has no names', () => {
    const stray: PayslipAnalysis = {
      pages: [page(0, 'id'), page(null)],
      problems: [{ kind: 'stray-number', message: '', pages: [1], employees: [1] }],
      files: ONE,
      otherKindFiles: [],
    };

    expect(reviewSplit(stray, new Map(), [0, 1], (employee) => String(employee + 1)).rows[1].notes).toEqual([
      'Matches 2 by a number alone, and does not read like the payslips here.',
    ]);
  });
});

describe('a page that matches several employees', () => {
  const several = (count: number): string => {
    const analysed: PayslipAnalysis = {
      pages: [page(null)],
      problems: [{ kind: 'ambiguous-page', message: '', pages: [0], employees: Array.from({ length: count }, (_, employee) => employee) }],
      files: ONE,
      otherKindFiles: [],
    };
    return reviewSplit(analysed, new Map(), [], label).rows[0].notes[0];
  };

  it('names them, and calls it a summary only when there are more than one would choose from', () => {
    expect(several(2)).toBe('Matches both E0 and E1.');
    expect(several(3)).toBe('Matches E0, E1 and E2.');
    expect(several(7)).toBe('Matches 7 employees, as a summary sheet does.');
  });
});

describe('the employee of the page before', () => {
  const later: PayslipAnalysis = {
    pages: [page(0), page(null), page(null), page(null)],
    problems: [
      { kind: 'no-text', message: '', pages: [1], employees: [] },
      { kind: 'stray-number', message: '', pages: [2], employees: [4] },
      { kind: 'unmatched-page', message: '', pages: [3], employees: [] },
    ],
    files: ONE,
    otherKindFiles: [],
  };

  it('is offered for a page without text or with a stray number, as the visitor has left things', () => {
    const none = assignmentOf(later, new Map());
    expect(employeeBefore(later, none, 1)).toBe(0);
    expect(employeeBefore(later, none, 2)).toBeNull();
    expect(employeeBefore(later, assignmentOf(later, new Map([[1, 0]])), 2)).toBe(0);
  });

  it('is not offered for other pages, nor for the first', () => {
    expect(employeeBefore(later, assignmentOf(later, new Map([[1, 0], [2, 0]])), 3)).toBeNull();
    const first: PayslipAnalysis = { ...later, problems: [{ kind: 'no-text', message: '', pages: [0], employees: [] }] };
    expect(employeeBefore(first, assignmentOf(first, new Map()), 0)).toBeNull();
  });
});

describe('an employee without a page', () => {
  const doubted: PayslipAnalysis = {
    pages: [page(0), page(null), page(null)],
    problems: [
      { kind: 'unconfirmed-name', message: '', pages: [1], employees: [1] },
      { kind: 'id-name-conflict', message: '', pages: [2], employees: [1, 0] },
    ],
    files: ONE,
    otherKindFiles: [],
  };
  const noteOf = (choices: [number, number | null][]): string | undefined =>
    reviewSplit(doubted, new Map(choices), [0, 1], label).rows.find(({ employee }) => employee === 1)?.notes[0];

  it('is told apart: a page that waits, one the visitor left out, one given to someone else, none at all', () => {
    expect(noteOf([])).toBe('No page yet. Decide who gets pages 2–3 first.');
    expect(noteOf([[1, null]])).toBe('No page yet. Decide who gets page 3 first.');
    expect(noteOf([[1, null], [2, 0]])).toBe('No page: page 2 was left out by you.');
    expect(noteOf([[1, null], [2, null]])).toBe('No page: pages 2–3 were left out by you.');
    expect(noteOf([[1, 0], [2, 0]])).toBe('No page: you gave pages 2–3 to someone else.');
    expect(reviewSplit(doubted, new Map([[0, null]]), [0, 2], label).rows.slice(-2).map(({ notes }) => notes)).toEqual([
      ['No page yet. Decide who gets page 3 first.'],
      ['No page was found for this employee.'],
    ]);
  });
});

describe('whom to offer first for a page that was given to no one', () => {
  const found = (kind: AnalysisProblem['kind'], employees: number[]): PayslipAnalysis => ({
    pages: [page(null)],
    problems: [{ kind, message: '', pages: [0], employees }],
    files: ONE,
    otherKindFiles: [],
  });

  it('is everyone the page points at, from one person up', () => {
    expect(candidatesOf(found('unconfirmed-name', [3]), 0)).toEqual([3]);
    expect(candidatesOf(found('id-name-conflict', [2, 1]), 0)).toEqual([2, 1]);
    expect(candidatesOf(found('unmatched-page', []), 0)).toEqual([]);
  });

  it('is nobody for a register of more people than one would choose from', () => {
    expect(candidatesOf(found('ambiguous-page', [0, 1, 2, 3, 4, 5]), 0)).toHaveLength(6);
    expect(candidatesOf(found('ambiguous-page', [0, 1, 2, 3, 4, 5, 6]), 0)).toEqual([]);
  });
});

describe('the notice that no ID was found', () => {
  const left = (kind: AnalysisProblem['kind']): PayslipAnalysis => ({
    pages: [page(null)],
    problems: [{ kind, message: '', pages: [0], employees: [1] }],
    files: ONE,
    otherKindFiles: [],
  });

  it('is for payslips that matched by name alone, or not at all', () => {
    expect(noIdFound({ pages: [page(0, 'name'), page(null)], problems: [], files: ONE, otherKindFiles: [] }, true)).toBe(true);
    expect(noIdFound(left('unmatched-page'), true)).toBe(true);
    expect(noIdFound({ pages: [page(0, 'id')], problems: [], files: ONE, otherKindFiles: [] }, true)).toBe(false);
  });

  it.each(['unconfirmed-number', 'id-name-conflict', 'stray-number'] as const)(
    'is not for an ID that was found and doubted: %s',
    (kind) => {
      expect(noIdFound(left(kind), true)).toBe(false);
    },
  );

  it('is not for pages that match several IDs of a list without names', () => {
    expect(noIdFound(left('ambiguous-page'), false)).toBe(false);
    expect(noIdFound(left('ambiguous-page'), true)).toBe(true);
  });
});

describe('a split of several PDFs', () => {
  const several: PayslipAnalysis = {
    files: [
      { name: 'Anil.pdf', pageCount: 1, firstPage: 0, digest: '' },
      { name: 'payroll.pdf', pageCount: 4, firstPage: 1, digest: '' },
      { name: 'Priya.pdf', pageCount: 1, firstPage: 5, digest: '' },
      { name: 'Zoya.pdf', pageCount: 2, firstPage: 6, digest: '' },
    ],
    pages: [page(0), page(1), page(2), page(null), page(1), page(null), page(null), page(null)],
    problems: [
      { kind: 'other-file-name', message: '', pages: [3], employees: [3], namedAfter: [2] },
      { kind: 'split-employee', message: '', pages: [1, 4], employees: [1] },
      { kind: 'no-text', message: '', pages: [6, 7], employees: [] },
      { kind: 'unmatched-page', message: '', pages: [5], employees: [] },
    ],
    otherKindFiles: [],
  };
  const everyone = [0, 1, 2, 3];
  const found = (choices: [number, number | null][] = []): ReturnType<typeof reviewSplit> =>
    reviewSplit(several, new Map(choices), everyone, label);
  const rowOf = (key: string, choices?: [number, number | null][]) => found(choices).rows.find((row) => row.key === key);

  it('says of scattered pages which file they are in', () => {
    expect(rowOf('e1')).toMatchObject({ pages: [1, 4], flag: 'look', notes: ['These pages are in separate places in payroll.pdf.'] });
  });

  it('names the file wherever it names a page', () => {
    expect(rowOf('e3')?.notes).toEqual(['No page yet. Decide who gets page 3 of payroll.pdf first.']);
    expect(rowOf('e3', [[3, null]])?.notes).toEqual(['No page: page 3 of payroll.pdf was left out by you.']);
    expect(rowOf('e3', [[3, 3], [6, 3]])?.notes).toEqual([
      'Page 3 of payroll.pdf and page 1 of Zoya.pdf assigned by you.',
    ]);
    expect(rowOf('e0', [[5, 0], [0, null]])?.notes).toEqual(['Priya.pdf assigned by you.']);
  });

  it('says whom a file is named after, or that it is nobody on the list, with what may be behind it', () => {
    expect(rowOf('p3')?.notes).toEqual([
      'This page matches E3, but its file is named after E2. The file may have been saved under the wrong name, or the page may mention E3 for another reason.',
    ]);
    const stranger: PayslipAnalysis = { ...several, problems: [{ kind: 'other-file-name', message: '', pages: [3], employees: [3], namedAfter: [] }] };
    expect(reviewSplit(stranger, new Map(), everyone, label).rows.find(({ key }) => key === 'p3')?.notes).toEqual([
      'This page matches E3, but its file is named after someone who is not on the list. That person may be missing from the list, or the file saved under the wrong name.',
    ]);
  });

  it('says of a number alone that too few of the other payslips read like the page', () => {
    const stray: PayslipAnalysis = { ...several, problems: [{ kind: 'stray-number', message: '', pages: [3], employees: [3] }] };
    expect(reviewSplit(stray, new Map(), everyone, label).rows.find(({ key }) => key === 'p3')?.notes).toEqual([
      'Matches E3 by a number alone, and too few of the other payslips here read like it.',
    ]);
  });

  it('offers the employee of the page before within a file, and not of the last page of the file before', () => {
    const assignment = assignmentOf(several, new Map([[6, 2]]));
    expect(employeeBefore(several, assignment, 6)).toBeNull();
    expect(employeeBefore(several, assignment, 7)).toBe(2);
  });

  it('says of payslips that wait whether they are out of several files', () => {
    const surplus = (payslips: number[]): string[] => {
      const waiting: PayslipAnalysis = {
        ...several,
        pages: several.pages.map(() => page(null)),
        problems: [{ kind: 'surplus-payslips', message: '', pages: payslips, payslips, employees: [1] }],
      };
      return reviewSplit(waiting, new Map(), everyone, label).rows[payslips[0]].notes;
    };
    expect(surplus([0, 5])).toEqual(['Two files each have a page that matches E1. Give E1 the right page and choose no one for the other.']);
    expect(surplus([0, 5, 6])).toEqual(['More than one file has a page that matches E1. Give E1 the right page and choose no one for the others.']);
    expect(surplus([1, 3])).toEqual(['E1 would get more payslips than others do with this page.']);
  });

  it('names the files that a page would not go to its employee without, as they read like no payslip here', () => {
    const swayed = (...otherFiles: number[]): string[] | undefined => {
      const waiting: PayslipAnalysis = {
        ...several,
        pages: several.pages.map((found, index) => (index === 3 ? page(null) : found)),
        problems: [{ kind: 'other-kind-of-file', message: '', pages: [3], employees: [3], otherFiles }],
      };
      return reviewSplit(waiting, new Map(), everyone, label).rows.find(({ key }) => key === 'p3')?.notes;
    };
    const [first, , third] = several.files.map(({ name }) => name);

    expect(swayed(2)).toEqual([
      `Would go to E3 only because ${third} is in this job, and ${third} does not read like the payslips here. Choose who the page belongs to, or no one.`,
    ]);
    expect(swayed(0, 2)).toEqual([
      `Would go to E3 only because ${first} and ${third} are in this job, and they do not read like the payslips here. Choose who the page belongs to, or no one.`,
    ]);
  });

  it('marks a payslip with a page of a file that does not read like the payslips, until the visitor decides it', () => {
    const unlike = (otherKindFiles: number[], choices: [number, number | null][] = []): ReturnType<typeof reviewSplit> =>
      reviewSplit({ ...several, otherKindFiles }, new Map(choices), everyone, label, (employee) => `Name ${employee}`);
    const note = 'Anil.pdf does not read like the payslips here. Check that this is Name 0’s payslip.';

    expect(unlike([0]).rows.find(({ key }) => key === 'e0')).toMatchObject({ pages: [0], flag: 'look', notes: [note] });
    expect(unlike([0]).pagesToLook).toBe(unlike([]).pagesToLook + 1);
    // It is written all the same: nothing more is waited for.
    expect(unlike([0]).undecided).toEqual(unlike([]).undecided);
    // Nobody has a page of Priya.pdf.
    expect(unlike([2]).pagesToLook).toBe(unlike([]).pagesToLook);
    // Left out, or given to somebody by the visitor, the page is decided and marks nothing.
    for (const choice of [null, 1]) {
      expect(unlike([0], [[0, choice]]).rows.flatMap(({ notes }) => notes)).not.toContain(note);
    }
  });
});

describe('the split after the visitor has decided', () => {
  const decided = review([
    [0, null],
    [4, 3],
    [7, 2],
    [9, 5],
    [10, 7],
  ]);
  const rows = new Map(decided.rows.map((row) => [row.key, row]));

  it('puts each page where the visitor said', () => {
    expect(decided.assignment).toEqual([null, 0, 1, 3, 3, 4, 5, 2, 6, 5, 7, 8, 4]);
    expect(decided.rows.map((row) => row.key)).toEqual(['p0', 'e0', 'e1', 'e3', 'e4', 'e5', 'e2', 'e6', 'e7', 'e8']);
    expect(decided.undecided).toEqual([]);
  });

  it('says which pages the visitor placed and which were left out', () => {
    expect(rows.get('p0')).toMatchObject({ flag: null, leftOut: true, notes: ['Matches no one on the list.', 'Left out by you.'] });
    expect(rows.get('e5')).toMatchObject({ pages: [6, 9], matched: 'id-and-name', flag: null, notes: ['Page 10 assigned by you.'] });
    expect(rows.get('e2')).toMatchObject({ pages: [7], matched: 'by-hand', flag: null, notes: ['Page 8 assigned by you.'] });
  });

  it('no longer counts what was decided', () => {
    expect(decided.payslips).toEqual(EMPLOYEES);
    expect(decided.pagesToLook).toBe(2);
    expect(decided.withoutPage).toBe(0);
    expect(reviewSentence(decided, EMPLOYEES.length)).toBe('9 payslips found for 9 employees. 2 pages need a look.');
  });

  it('shows a page the visitor took away from an employee as left out', () => {
    const moved = review([[12, null]]);
    const after = new Map(moved.rows.map((row) => [row.key, row]));

    expect(after.get('e4')).toMatchObject({ pages: [5], flag: null, notes: [] });
    expect(after.get('p12')).toMatchObject({ leftOut: true, notes: ['Was matched to E4.', 'Left out by you.'] });
  });

  it('does not call a payslip doubtful for pages the visitor put far apart', () => {
    const far = review([[0, 8]]);

    expect(far.rows[0]).toMatchObject({ key: 'e8', pages: [0, 11], flag: null, notes: ['Page 1 assigned by you.'] });
  });

  it('reads the same with one of each', () => {
    const one: PayslipAnalysis = { pages: [page(0), page(null)], problems: [{ kind: 'unmatched-page', message: '', pages: [1], employees: [] }], files: ONE, otherKindFiles: [] };

    expect(reviewSentence(reviewSplit(one, new Map(), [0], label), 1)).toBe('1 payslip found for 1 employee. 1 page needs a look.');
    expect(assignmentOf(one, new Map([[1, 0]]))).toEqual([0, 0]);
  });
});
