import type { PageMatch, ProblemKind } from './api';
import { matchedTo } from './evidence';
import type { Job, Match, PageEvidence, Verdict } from './evidence';
import { createFileNameTest } from './file-name-test';
import type { FileNameTest } from './file-name-test';
import { createFormTest } from './form-test';
import type { FormLikeness } from './form-test';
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
/** A page is one only if it reads like more than this share of the payslips that can vouch for it, in a job of several files. */
const READS_LIKE = 1 / 2;

export interface DoubtTest {
  /** Why a page that points at one employee is not given to that employee, if it is not. `owner` is whose payslip it follows. */
  doubtOf(page: number, match: Match, owner: unknown): Doubt | undefined;
  /** Whether the job has payslips with both ID and name, to hold the others against. */
  compared: boolean;
  namedAfter: FileNameTest['namedAfter'];
  isOwnFile: FileNameTest['isOwnFile'];
}

/** A page that matched an employee and was left out for a doubt. */
export interface Claim {
  page: number;
  match: Match;
  doubt: Doubt;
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
 *   is not a page of employee 2. In one PDF that takes two other payslips, since beside a single one every
 *   word passes for the form's. In a job of several files, where stray numbers of the same kind may stand
 *   beside each other as first pages of their files, the page must read like more than half of the
 *   payslips that can vouch for it, so that a number alone does not decide where there is none.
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
  const employeeOf = (page: number): number | null => matchedTo(verdicts[page]);
  const likeThoseWithBoth = createFormTest(evidence, pagesWithBoth, fileOf, employeeOf);
  const likePayslips = compared && nameExpected ? likeThoseWithBoth : createFormTest(evidence, matched, fileOf, employeeOf);
  const { isNamedAfterAnother, namedAfter, isOwnFile } = createFileNameTest(job, verdicts, fileOf);

  return {
    compared,
    namedAfter,
    isOwnFile,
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
        const { same, known, others, vouching, alike } = likePayslips(page, pagesOf.get(employee));
        const isStray = files.length > 1 ? alike <= READS_LIKE * vouching : known && others >= 2 && !same;
        if (isStray) return 'stray-number';
      }
      return isNamedAfterAnother(page, match) ? 'other-file-name' : undefined;
    },
  };
}

/** An employee who would get more payslips than the others, or pages out of several files. */
export interface Surplus {
  employee: number;
  /**
   * The first page of each of the payslips, or of what the employee has in each of the files. Pages that
   * were left out for a doubt are among them where they count.
   */
  payslips: number[];
  /** How many payslips at least half of the employees get at most. Null for pages out of several files, whatever others get. */
  usual: number | null;
}

/** The pages as the walk gave them out, and what it left out on the way. */
export interface Filed {
  evidence: readonly PageEvidence[];
  pages: readonly PageMatch[];
  fileOf: readonly number[];
  /** In a job of several files, the pages that were left out for a doubt. */
  claims: readonly Claim[];
  /** Compares a page with all that matched an employee, whether they were left out or not. */
  likePayslips(page: number): FormLikeness;
  isOwnFile: FileNameTest['isOwnFile'];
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
 *
 * In a job of several files a page that was left out for a doubt still counts, or taking one of two out
 * would make the other look like the only one. A page left out as a stray number counts if it reads like a
 * payslip, and so does one with the ID or the name missing, unless another page of the employee has both. One left out for the name of its file counts unless the employee's other pages are in a
 * file of the employee's own, by its name and by what is in it. That is then the likelier of the two,
 * but not where only the page left out has the employee's ID.
 */
export async function findSurplus(
  { evidence, pages, fileOf, claims, likePayslips, isOwnFile }: Filed,
  checkpoint: () => Promise<void>,
): Promise<Surplus[]> {
  const employeeOf = (page: number): number | null => pages[page]?.employee ?? null;
  const isPayslip = ({ same, known }: FormLikeness): boolean => same && known;

  const firstPages = pages.flatMap(({ employee }, page) =>
    employee !== null && (employee !== employeeOf(page - 1) || fileOf[page] !== fileOf[page - 1]) ? [page] : [],
  );
  const likeFirstPages = createFormTest(evidence, firstPages, fileOf, employeeOf);
  const allPayslips: number[] = [];
  for (const [page, { employee }] of pages.entries()) {
    await checkpoint();
    if (employee !== null && isPayslip(likeFirstPages(page))) allPayslips.push(page);
  }
  const payslipsOf = byEmployee(allPayslips, employeeOf);
  const counts = [...payslipsOf.values()].map((payslips) => payslips.length).sort((a, b) => a - b);
  const usual = counts[Math.ceil(counts.length / 2) - 1] ?? 0;

  const matchOn = new Map(claims.map(({ page, match }) => [page, match]));
  const claimedFor = (page: number): number | null => matchOn.get(page)?.employee ?? null;
  const leftOutFor = (doubts: readonly Doubt[]): number[] =>
    claims.flatMap(({ page, doubt }) => (doubts.includes(doubt) ? [page] : []));
  const payslipsLeftOutFor = (doubts: readonly Doubt[]): Map<number, number[]> =>
    byEmployee(leftOutFor(doubts).filter((page) => isPayslip(likePayslips(page))), claimedFor);
  const straysOf = payslipsLeftOutFor(['stray-number']);
  const unconfirmedOf = payslipsLeftOutFor(['unconfirmed-number', 'unconfirmed-name']);
  const misnamedOf = byEmployee(leftOutFor(['other-file-name']), claimedFor);

  const inOrder = (own: readonly number[]): number[] => [...own].sort((a, b) => a - b);
  const firstPagesOf = byEmployee(firstPages, employeeOf);
  return [...new Set([...payslipsOf.keys(), ...firstPagesOf.keys()])].flatMap((employee): Surplus[] => {
    const own = firstPagesOf.get(employee) ?? [];
    const isConfirmed = own.some((page) => pages[page].reason === 'id-and-name');
    const rivals = [...(straysOf.get(employee) ?? []), ...(isConfirmed ? [] : (unconfirmedOf.get(employee) ?? []))];
    const misnamed = misnamedOf.get(employee) ?? [];
    const isLikelier =
      own.every((page) => isOwnFile(fileOf[page], employee)) &&
      (own.some((page) => pages[page].reason !== 'name') || misnamed.every((page) => matchOn.get(page)?.reason === 'name'));
    const elsewhere = isLikelier ? [] : misnamed;
    if (elsewhere.length > 0 || own.some((page) => fileOf[page] !== fileOf[own[0]])) {
      return [{ employee, payslips: inOrder([...own, ...rivals, ...elsewhere]), usual: null }];
    }
    // Beside a rival, the pages are a payslip whatever they read like: they may be the only ones filed.
    const payslips = payslipsOf.get(employee) ?? (rivals.length > 0 ? own : []);
    return payslips.length + rivals.length > usual
      ? [{ employee, payslips: inOrder([...payslips, ...rivals]), usual: Math.max(usual, 1) }]
      : [];
  });
}

/** Pages, in the order given, by the employee each is for. A page that is for nobody is in none. */
function byEmployee(pages: readonly number[], employeeOf: (page: number) => number | null): Map<number, number[]> {
  const pagesOf = new Map<number, number[]>();
  for (const page of pages) {
    const employee = employeeOf(page);
    if (employee === null) continue;
    const own = pagesOf.get(employee);
    if (own === undefined) pagesOf.set(employee, [page]);
    else own.push(page);
  }
  return pagesOf;
}
