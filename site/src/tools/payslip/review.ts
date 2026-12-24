/**
 * The split as the visitor checks it: one row per payslip in the order of the PDF, a row for every
 * page that belongs to no one, and a row for every employee without a page.
 */
import type { AnalysisProblem, MatchReason, PayslipAnalysis } from '@odt/payslip';
import { pageNumbers } from '@odt/payslip/plan';
import { counted, formatCount } from '../../ui/format-count';

/** What the visitor decided for a page: an employee's row, or null to leave the page out. */
export type Choices = ReadonlyMap<number, number | null>;

export interface ReviewRow {
  /** The same for the same row however the table changes around it. */
  key: string;
  /** The employee the row is about, or null for a page that belongs to no one. */
  employee: number | null;
  /** The pages of the row, ascending. Empty for an employee without a page. */
  pages: number[];
  /** How the pages came to the employee; 'by-hand' when the visitor put them all there. Null for a row with no payslip. */
  matched: MatchReason | 'by-hand' | null;
  /** 'decide': nothing is written until the visitor has; 'look': written, but on evidence a person should check. */
  flag: 'decide' | 'look' | null;
  /** Whether the visitor left this page out on purpose. */
  leftOut: boolean;
  /** What a person should know about the row, a sentence each. */
  notes: string[];
}

export interface Review {
  rows: ReviewRow[];
  /** The employee of every page as things stand. */
  assignment: (number | null)[];
  /** Employees who get a file, in list order. */
  payslips: number[];
  /** Pages the analysis gave to no one and the visitor has not decided yet. */
  undecided: number[];
  /** How many pages a person should look at: the undecided ones, and those assigned on doubtful evidence. */
  pagesToLook: number;
  /** How many employees of the list have no page. */
  withoutPage: number;
}

/** The engine's reasons from the surest down: a row is as sure as its best page. */
const BY_STRENGTH: readonly MatchReason[] = ['id-and-name', 'id', 'name', 'continuation'];

/** The engine's own test for pages that are not next to each other. */
const apart = (pages: readonly number[]): boolean =>
  pages.length > 0 && pages[pages.length - 1] - pages[0] >= pages.length;

/**
 * Whether a problem is about its pages one by one. The other two kinds are about an employee's
 * pages taken together, and are worked out again here from the pages as the visitor has left them.
 */
const aboutPages = ({ kind }: AnalysisProblem): boolean => kind !== 'split-employee' && kind !== 'missing-employee';

/** The employee of every page: what the analysis found, with the visitor's decisions over it. */
export function assignmentOf(analysis: PayslipAnalysis, choices: Choices): (number | null)[] {
  return analysis.pages.map((page, index) => (choices.has(index) ? (choices.get(index) ?? null) : page.employee));
}

/** What the analysis found wrong with one page, if anything: who else it matches, or why it matches no one. */
export function problemOf(analysis: PayslipAnalysis, page: number): AnalysisProblem | undefined {
  return analysis.problems.find((problem) => aboutPages(problem) && problem.pages.includes(page));
}

/** Why a page was given to no one, as a sentence about that page. */
function unassignedNote(problem: AnalysisProblem | undefined, label: (employee: number) => string): string {
  switch (problem?.kind) {
    case 'unmatched-page':
      return 'Matches no one on the list.';
    case 'unlisted-payslip':
      return 'Reads like a payslip, but for someone who is not on the list.';
    case 'ambiguous-page':
      return problem.employees.length === 2
        ? `Matches both ${label(problem.employees[0])} and ${label(problem.employees[1])}.`
        : `Names ${formatCount(problem.employees.length)} employees, as a summary sheet does.`;
    case 'no-text':
      return 'Has no text, as a scanned page does, so it could not be read.';
    default:
      return '';
  }
}

/**
 * Lays the split out for checking. `employees` are the rows of the list that are employees, in
 * list order, and `label` says what to call one in a sentence.
 */
export function reviewSplit(
  analysis: PayslipAnalysis,
  choices: Choices,
  employees: readonly number[],
  label: (employee: number) => string,
): Review {
  const assignment = assignmentOf(analysis, choices);
  const problems = new Map<number, AnalysisProblem>();
  for (const problem of analysis.problems.filter(aboutPages)) {
    for (const page of problem.pages) problems.set(page, problem);
  }
  const pagesOf = new Map<number, number[]>();
  assignment.forEach((employee, page) => {
    if (employee === null) return;
    const own = pagesOf.get(employee);
    if (own === undefined) pagesOf.set(employee, [page]);
    else own.push(page);
  });

  const toLook = new Set<number>();
  const undecided: number[] = [];

  const pageRow = (page: number): ReviewRow => {
    const found = analysis.pages[page].employee;
    const decided = choices.has(page);
    if (!decided) {
      undecided.push(page);
      toLook.add(page);
    }
    const why = found === null ? unassignedNote(problems.get(page), label) : `Was matched to ${label(found)}.`;
    return {
      key: `p${page}`,
      employee: null,
      pages: [page],
      matched: null,
      flag: decided ? null : 'decide',
      leftOut: decided,
      notes: [why, decided ? 'Left out by you.' : ''].filter((note) => note !== ''),
    };
  };

  const employeeRow = (employee: number, pages: number[]): ReviewRow => {
    const byHand = pages.filter((page) => choices.has(page));
    const found = pages.filter((page) => !choices.has(page));
    const doubtful: number[] = [];
    const notes: string[] = [];
    for (const page of found) {
      const problem = problems.get(page);
      if (problem?.kind === 'id-name-conflict') {
        const others = problem.employees.filter((other) => other !== employee).map(label);
        notes.push(`Page ${page + 1} has this employee’s ID but the name of ${others.join(' and ')}. It is assigned by the ID.`);
        doubtful.push(page);
      } else if (problem?.kind === 'no-text') {
        notes.push(`Page ${page + 1} has no text, as a scanned page does. It follows this payslip, so it is kept with it.`);
        doubtful.push(page);
      }
    }
    // Pages the visitor moved in or out do not make a payslip doubtful: only what the analysis found does.
    if (apart(pages) && apart(found)) {
      notes.push('These pages are in separate places in the PDF.');
      doubtful.push(...found);
    }
    if (byHand.length > 0) {
      notes.push(`${byHand.length === 1 ? 'Page' : 'Pages'} ${pageNumbers(byHand)} assigned by you.`);
    }
    for (const page of doubtful) toLook.add(page);
    const reasons = new Set(found.map((page) => analysis.pages[page].reason));
    return {
      key: `e${employee}`,
      employee,
      pages,
      matched: BY_STRENGTH.find((reason) => reasons.has(reason)) ?? 'by-hand',
      flag: doubtful.length > 0 ? 'look' : null,
      leftOut: false,
      notes,
    };
  };

  const rows: ReviewRow[] = [];
  const listed = new Set<number>();
  assignment.forEach((employee, page) => {
    if (employee === null) {
      rows.push(pageRow(page));
    } else if (!listed.has(employee)) {
      listed.add(employee);
      rows.push(employeeRow(employee, pagesOf.get(employee) ?? []));
    }
  });
  const absent = employees.filter((employee) => !pagesOf.has(employee));
  for (const employee of absent) {
    rows.push({
      key: `e${employee}`,
      employee,
      pages: [],
      matched: null,
      flag: 'look',
      leftOut: false,
      notes: ['No page was found for this employee.'],
    });
  }

  return {
    rows,
    assignment,
    payslips: [...pagesOf.keys()].sort((a, b) => a - b),
    undecided,
    pagesToLook: toLook.size,
    withoutPage: absent.length,
  };
}

/** The split in one line: "300 payslips found for 300 employees. 2 pages need a look." */
export function reviewSentence(review: Review, employees: number): string {
  const sentences = [
    `${counted(review.payslips.length, 'payslip')} found for ${counted(employees, 'employee')}.`,
  ];
  if (review.pagesToLook > 0) {
    sentences.push(`${counted(review.pagesToLook, 'page needs', 'pages need')} a look.`);
  }
  if (review.withoutPage > 0) {
    sentences.push(`${counted(review.withoutPage, 'employee has', 'employees have')} no page.`);
  }
  return sentences.join(' ');
}
