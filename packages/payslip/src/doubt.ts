import type { PageMatch, ProblemKind } from './api';
import type { Job, Match, PageEvidence, Verdict } from './evidence';
import { createFileNameTest } from './file-name-test';
import { createFormTest } from './form-test';
import { isNumber } from './id-matcher';

export type Doubt = Extract<
  ProblemKind,
  'id-name-conflict' | 'unconfirmed-number' | 'unconfirmed-name' | 'stray-number' | 'other-file-name'
>;

/**
 * The share of the employees found whose payslips must have ID and name together for a page with only
 * one of the two to be the odd one out. At exactly half the doubt wins: a page left out costs the
 * visitor a choice, a page in the wrong file shows somebody's pay to a colleague.
 */
const HAVE_BOTH = 1 / 2;

export interface DoubtTest {
  /** Why a page that points at one employee is not given to that employee, if it is not. `owner` is whose payslip it follows. */
  doubtOf(page: number, match: Match, owner: unknown): Doubt | undefined;
  /** Whether the job has payslips with both ID and name, to hold the others against. */
  compared: boolean;
}

/**
 * Tells the pages that point at an employee too weakly to be given to that employee.
 *
 * An ID of digits only may be on a page as something else, as in "Present 26 Days", and a name may
 * be part of a longer one: "Ramesh Kumar" is in "Ramesh Kumar Singh". So:
 * - An ID beside the name of someone else never decides.
 * - Where the payslips have ID and name together, one with a name alone, or a number alone, is the
 *   odd one out, most likely the payslip of someone missing from the list. Where they mostly do not,
 *   because the names are written in another way than on the list or no ID is printed, a missing one
 *   says nothing, and the other decides.
 * - Where the IDs found are all one employee's and the name stands beside none of them, as in a PDF
 *   of one payslip, there is nothing to compare with, and a number is not enough by itself.
 * - A number alone does not decide on a page that does not read like the other payslips: "Page 2 of 2"
 *   is not a page of employee 2. Of two very short payslips every word passes for the form's, so both
 *   are left out. In a job of several files a number alone needs such a payslip beside it, and does not
 *   decide where there is none.
 * - A page whose file is named after somebody else is doubted as `createFileNameTest` says.
 *
 * Employees are counted and not pages, so that second pages, which often have only one of the two,
 * do not weigh in. Such a page is no odd one: it follows a page of the same employee and does not
 * read like a payslip of its own.
 */
export function createDoubtTest(job: Job, verdicts: readonly Verdict[], fileOf: readonly number[]): DoubtTest {
  const { evidence, roster, files } = job;
  const listedWithBoth = (employee: number): boolean => roster.ids[employee] !== '' && roster.names[employee] !== '';
  const matched: number[] = [];
  const pagesOf = new Map<number, number[]>();
  const found = new Set<number>();
  const byId = new Set<number>();
  const withBoth = new Set<number>();
  const pagesWithBoth: number[] = [];
  for (const [page, verdict] of verdicts.entries()) {
    if (verdict.kind !== 'match') continue;
    const { employee, reason } = verdict;
    matched.push(page);
    const own = pagesOf.get(employee);
    if (own === undefined) pagesOf.set(employee, [page]);
    else own.push(page);
    if (!listedWithBoth(employee)) continue;
    found.add(employee);
    if (reason !== 'name') byId.add(employee);
    if (reason !== 'id-and-name') continue;
    withBoth.add(employee);
    pagesWithBoth.push(page);
  }
  const compared = withBoth.size > 0;
  const nameExpected = compared ? withBoth.size >= HAVE_BOTH * byId.size : byId.size === 1;
  const idExpected = compared && withBoth.size >= HAVE_BOTH * found.size;
  const likeThoseWithBoth = createFormTest(evidence, pagesWithBoth, fileOf);
  const likePayslips = compared && nameExpected ? likeThoseWithBoth : createFormTest(evidence, matched, fileOf);
  const isNamedAfterAnother = createFileNameTest(job, verdicts, fileOf);

  return {
    compared,
    doubtOf(page, match, owner) {
      const { employee, reason, otherNames } = match;
      if (otherNames.length > 0) return 'id-name-conflict';
      const byNumber = reason === 'id' && isNumber(roster.ids[employee]);
      const continues = owner === employee && !likeThoseWithBoth(page).same;
      if (listedWithBoth(employee) && !continues) {
        if (byNumber && nameExpected) return 'unconfirmed-number';
        if (reason === 'name' && idExpected) return 'unconfirmed-name';
      }
      if (byNumber && owner !== employee) {
        // Held against the pages of others: the same stray number may be on every second page.
        const { same, known } = likePayslips(page, pagesOf.get(employee));
        if (known ? !same : files.length > 1) return 'stray-number';
      }
      return isNamedAfterAnother(page, match) ? 'other-file-name' : undefined;
    },
  };
}

/** An employee who would get more payslips than the others, or pages out of several files. */
export interface Surplus {
  employee: number;
  /** The first page of each of the payslips, or of what the employee has in each of the files. */
  payslips: number[];
  /** How many payslips at least half of the employees get at most. Null for pages out of several files, whatever others get. */
  usual: number | null;
}

/**
 * Finds the employees who would get more payslips than at least half of the others do. One payslip
 * each is the rule, or one for each month the PDF holds, so a second one is somebody else's more
 * often than not: a slip that names a manager with ID and name, or a Ramesh Kumar Singh who is not
 * on the list and passes for Ramesh Kumar. Which of them is the employee's own, only a person can say.
 *
 * What counts as a payslip is a page that reads like the first pages of the other payslips, which
 * leaves the later pages of a long one out. With one employee there is nothing to hold against.
 *
 * Pages out of two files are never put together, whatever they are and whatever others get: beside
 * the reasons above, October's file next to November's would make one payslip of two months.
 */
export function findSurplus(
  evidence: readonly PageEvidence[],
  pages: readonly PageMatch[],
  fileOf: readonly number[],
): Surplus[] {
  const firstPages = pages.flatMap(({ employee }, page) =>
    employee !== null && (employee !== pages[page - 1]?.employee || fileOf[page] !== fileOf[page - 1]) ? [page] : [],
  );
  const inFiles = new Map<number, Set<number>>();
  for (const page of firstPages) {
    const { employee } = pages[page];
    if (employee !== null) inFiles.set(employee, (inFiles.get(employee) ?? new Set()).add(fileOf[page]));
  }
  const likePayslips = createFormTest(evidence, firstPages, fileOf);
  const payslipsOf = new Map<number, number[]>();
  for (const [page, { employee }] of pages.entries()) {
    if (employee === null) continue;
    const { same, known } = likePayslips(page);
    if (!same || !known) continue;
    const payslips = payslipsOf.get(employee);
    if (payslips === undefined) payslipsOf.set(employee, [page]);
    else payslips.push(page);
  }
  const counts = [...payslipsOf.values()].map((payslips) => payslips.length).sort((a, b) => a - b);
  const usual = counts[Math.ceil(counts.length / 2) - 1] ?? 0;
  return [...inFiles].flatMap(([employee, own]): Surplus[] => {
    if (own.size > 1) return [{ employee, payslips: firstPages.filter((page) => pages[page].employee === employee), usual: null }];
    const payslips = payslipsOf.get(employee) ?? [];
    return payslips.length > usual ? [{ employee, payslips, usual }] : [];
  });
}
