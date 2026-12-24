import type { MatchReason, PageMatch, PayslipAnalysis } from '@odt/payslip';
import { describe, expect, it } from 'vitest';
import { assignmentOf, problemOf, reviewSentence, reviewSplit } from './review';

const page = (employee: number | null, reason: MatchReason | null = employee === null ? null : 'id-and-name'): PageMatch => ({
  employee,
  reason,
});

/** Nine employees and one of everything a person has to look at, as the engine reports it. */
const analysis: PayslipAnalysis = {
  pages: [
    page(null),
    page(0),
    page(1),
    page(3),
    page(3, 'continuation'),
    page(4),
    page(5),
    page(null),
    page(6),
    page(null),
    page(7, 'id'),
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
  period: null,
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
      ['e3', [3, 4]],
      ['e4', [5, 12]],
      ['e5', [6]],
      ['p7', [7]],
      ['e6', [8]],
      ['p9', [9]],
      ['e7', [10]],
      ['e8', [11]],
      ['e2', []],
    ]);
  });

  it('says of each page without an employee why it has none, and waits for a decision', () => {
    const rows = new Map(review().rows.map((row) => [row.key, row]));

    expect(rows.get('p0')).toMatchObject({ flag: 'decide', leftOut: false, notes: ['Matches no one on the list.'] });
    expect(rows.get('p7')?.notes).toEqual(['Reads like a payslip, but for someone who is not on the list.']);
    expect(rows.get('p9')?.notes).toEqual(['Matches both E5 and E6.']);
    expect(review().undecided).toEqual([0, 7, 9]);
  });

  it('marks the payslips that were put together on doubtful evidence', () => {
    const rows = new Map(review().rows.map((row) => [row.key, row]));

    expect(rows.get('e3')).toMatchObject({
      matched: 'id-and-name',
      flag: 'look',
      notes: ['Page 5 has no text, as a scanned page does. It follows this payslip, so it is kept with it.'],
    });
    expect(rows.get('e4')).toMatchObject({ flag: 'look', notes: ['These pages are in separate places in the PDF.'] });
    expect(rows.get('e7')).toMatchObject({
      matched: 'id',
      flag: 'look',
      notes: ['Page 11 has this employee’s ID but the name of E8. It is assigned by the ID.'],
    });
    expect(rows.get('e0')).toMatchObject({ matched: 'id-and-name', flag: null, notes: [] });
  });

  it('lists an employee without a page', () => {
    expect(review().rows.at(-1)).toMatchObject({
      employee: 2,
      matched: null,
      flag: 'look',
      notes: ['No page was found for this employee.'],
    });
  });

  it('counts what there is to look at', () => {
    const found = review();

    expect(found.payslips).toEqual([0, 1, 3, 4, 5, 6, 7, 8]);
    expect(found.pagesToLook).toBe(7);
    expect(found.withoutPage).toBe(1);
    expect(reviewSentence(found, EMPLOYEES.length)).toBe(
      '8 payslips found for 9 employees. 7 pages need a look. 1 employee has no page.',
    );
  });

  it('names what the engine found wrong with a page', () => {
    expect(problemOf(analysis, 9)).toMatchObject({ kind: 'ambiguous-page', employees: [5, 6] });
    expect(problemOf(analysis, 5)).toBeUndefined();
    expect(problemOf(analysis, 1)).toBeUndefined();
  });
});

describe('the split after the visitor has decided', () => {
  const decided = review([
    [0, null],
    [7, 2],
    [9, 5],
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
    expect(decided.pagesToLook).toBe(4);
    expect(decided.withoutPage).toBe(0);
    expect(reviewSentence(decided, EMPLOYEES.length)).toBe('9 payslips found for 9 employees. 4 pages need a look.');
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
    const one: PayslipAnalysis = { pages: [page(0), page(null)], problems: [{ kind: 'unmatched-page', message: '', pages: [1], employees: [] }], period: null };

    expect(reviewSentence(reviewSplit(one, new Map(), [0], label), 1)).toBe('1 payslip found for 1 employee. 1 page needs a look.');
    expect(assignmentOf(one, new Map([[1, 0]]))).toEqual([0, 0]);
  });
});
