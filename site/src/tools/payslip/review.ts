/**
 * The split as the visitor checks it: one row per payslip in the order of the PDFs, a row for every
 * page that belongs to no one, and a row for every employee without a page. A page is its position in
 * the job throughout; the analysis says which files that runs over.
 */
import type { AnalysisProblem, JobFile, MatchReason, PayslipAnalysis } from '@odt/payslip';
import { namePages, placeOf } from '@odt/payslip/plan';
import { counted, formatCount, listed } from '../../ui/format-count';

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

/** The engine's own test for pages that are not next to each other. It finds nobody's in more than one file. */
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

/** A page with more employees on it than this is a register, and they are no help in choosing one. */
const MOST_CANDIDATES = 6;

/** Whom the analysis found on a page it gave to no one, to offer first when the visitor chooses. */
export function candidatesOf(analysis: PayslipAnalysis, page: number): number[] {
  const found = problemOf(analysis, page)?.employees ?? [];
  return found.length <= MOST_CANDIDATES ? found : [];
}

/**
 * Whose page comes before one that is most likely a later page of the same payslip: one without text,
 * or with a stray number on it. Null for any other page, for the first page of a file, and where the page
 * before is nobody's either. `assignment` is the employee of every page as the visitor has left things.
 */
export function employeeBefore(
  analysis: PayslipAnalysis,
  assignment: readonly (number | null)[],
  page: number,
): number | null {
  const kind = problemOf(analysis, page)?.kind;
  const mayContinue = placeOf(page, analysis.files).page > 0 && (kind === 'no-text' || kind === 'stray-number');
  return mayContinue ? assignment[page - 1] : null;
}

/** The problems in which an ID of the list was found, though the page was given to no one. */
const WITH_AN_ID: readonly AnalysisProblem['kind'][] = ['id-name-conflict', 'unconfirmed-number', 'stray-number'];

/**
 * Whether no ID of the list was found on any page, which is how a wrong ID column shows. A page that
 * matches several employees counts only for a list without names, where nothing else can match it.
 */
export function noIdFound({ pages, problems }: PayslipAnalysis, listHasNames: boolean): boolean {
  return !(
    pages.some(({ reason }) => reason === 'id' || reason === 'id-and-name') ||
    problems.some(({ kind }) => WITH_AN_ID.includes(kind) || (kind === 'ambiguous-page' && !listHasNames))
  );
}

/**
 * Why a page was given to no one, as a sentence about that page. `compared` says whether the PDFs have
 * payslips with both ID and name, which is what the engine holds a page with one of them against.
 */
function unassignedNote(
  page: number,
  problem: AnalysisProblem | undefined,
  label: (employee: number) => string,
  compared: boolean,
  files: readonly JobFile[],
): string {
  if (problem === undefined) return '';
  const [first, ...others] = problem.employees.length <= MOST_CANDIDATES ? problem.employees.map(label) : [];
  const unlike = compared ? ', unlike other payslips here' : '';
  switch (problem.kind) {
    case 'unmatched-page':
      return 'Matches no one on the list.';
    case 'unlisted-payslip':
      return 'Reads like a payslip, but for someone who is not on the list.';
    case 'ambiguous-page':
      if (first === undefined) return `Matches ${formatCount(problem.employees.length)} employees, as a summary sheet does.`;
      return others.length === 1 ? `Matches both ${first} and ${others[0]}.` : `Matches ${listed([first, ...others])}.`;
    case 'id-name-conflict':
      return `Has the ID of ${first} but the name of ${others.join(' and ')}.`;
    case 'unconfirmed-number':
      return `Has the number of ${first} but not the name${unlike}.`;
    case 'unconfirmed-name':
      return `Has the name of ${first} but not the ID${unlike}.`;
    case 'stray-number':
      return `Matches ${first} by a number alone, and ${files.length > 1 ? 'too few of the other payslips here read like it' : 'does not read like the payslips here'}.`;
    case 'other-file-name': {
      const named = (problem.namedAfter ?? []).map(label);
      return named.length > 0
        ? `This page matches ${first}, but its file is named after ${listed(named)}. The file may have been saved under the wrong name, or the page may mention ${first} for another reason.`
        : `This page matches ${first}, but its file is named after someone who is not on the list. That person may be missing from the list, or the file saved under the wrong name.`;
    }
    case 'surplus-payslips': {
      if (problem.payslips?.includes(page) === false) return `Goes with a payslip that may be for ${first}, which is left out.`;
      const from = new Set(problem.payslips?.map((payslip) => placeOf(payslip, files).file)).size;
      if (from < 2) return `${first} would get more payslips than others do with this page.`;
      const where = from === 2 ? 'Two files each have a page that matches' : 'More than one file has a page that matches';
      const theOthers = from === 2 && problem.payslips?.length === 2 ? 'the other' : 'the others';
      return `${where} ${first}. Give ${first} the right page and choose no one for ${theOthers}.`;
    }
    case 'other-kind-of-file': {
      const named = (problem.otherFiles ?? []).map((file) => files[file].name);
      const one = named.length === 1;
      return `Would go to ${first} only because ${listed(named)} ${one ? 'is' : 'are'} in this job, and ${one ? `${named[0]} does` : 'they do'} not read like the payslips here. Choose who the page belongs to, or no one.`;
    }
    case 'no-text':
      return 'Is blank or a picture of text, as a scanned page is, so it could not be read.';
    default:
      return '';
  }
}

/** Why an employee has no page, given the pages that might have been theirs and what the visitor decided. */
function absentNote(pages: readonly number[], choices: Choices, files: readonly JobFile[]): string {
  const named = (some: readonly number[]): string => namePages(some, files);
  const waiting = pages.filter((page) => !choices.has(page));
  if (waiting.length > 0) return `No page yet. Decide who gets ${named(waiting)} first.`;
  const leftOut = pages.filter((page) => choices.get(page) === null);
  if (leftOut.length > 0) return `No page: ${named(leftOut)} ${leftOut.length === 1 ? 'was' : 'were'} left out by you.`;
  if (pages.length > 0) return `No page: you gave ${named(pages)} to someone else.`;
  return 'No page was found for this employee.';
}

/**
 * Lays the split out for checking. `employees` are the rows of the list that are employees, in
 * list order, `label` says what to call one in a sentence, and `name` by the name alone, where the
 * row already says the rest.
 */
export function reviewSplit(
  analysis: PayslipAnalysis,
  choices: Choices,
  employees: readonly number[],
  label: (employee: number) => string,
  name: (employee: number) => string = label,
): Review {
  const { files } = analysis;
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

  const compared = analysis.pages.some(({ reason }) => reason === 'id-and-name');
  const toLook = new Set<number>();
  const undecided: number[] = [];

  const pageRow = (page: number): ReviewRow => {
    const found = analysis.pages[page].employee;
    const decided = choices.has(page);
    if (!decided) {
      undecided.push(page);
      toLook.add(page);
    }
    const why = found === null ? unassignedNote(page, problems.get(page), label, compared, files) : `Was matched to ${label(found)}.`;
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
    const notes: string[] = [];
    // Pages the visitor moved in or out do not make a payslip doubtful: only what the analysis found does.
    const scattered = apart(pages) && apart(found);
    if (scattered) {
      const inFile = files.length === 1 ? 'the PDF' : files[placeOf(found[0], files).file].name;
      notes.push(`These pages are in separate places in ${inFile}.`);
      for (const page of found) toLook.add(page);
    }
    // A file that does not read like the payslips may still give its pages to someone: a letter is filed as a payslip.
    const unlike = found.filter((page) => analysis.otherKindFiles.includes(placeOf(page, files).file));
    if (unlike.length > 0) {
      const named = [...new Set(unlike.map((page) => files[placeOf(page, files).file].name))];
      notes.push(
        `${listed(named)} ${named.length === 1 ? 'does' : 'do'} not read like the payslips here. Check that this is ${name(employee)}’s payslip.`,
      );
      for (const page of unlike) toLook.add(page);
    }
    if (byHand.length > 0) {
      notes.push(`${namePages(byHand, files, true)} assigned by you.`);
    }
    const reasons = new Set(found.map((page) => analysis.pages[page].reason));
    return {
      key: `e${employee}`,
      employee,
      pages,
      matched: BY_STRENGTH.find((reason) => reasons.has(reason)) ?? 'by-hand',
      flag: scattered || unlike.length > 0 ? 'look' : null,
      leftOut: false,
      notes,
    };
  };

  const rows: ReviewRow[] = [];
  const shown = new Set<number>();
  assignment.forEach((employee, page) => {
    if (employee === null) {
      rows.push(pageRow(page));
    } else if (!shown.has(employee)) {
      shown.add(employee);
      rows.push(employeeRow(employee, pagesOf.get(employee) ?? []));
    }
  });
  const absent = employees.filter((employee) => !pagesOf.has(employee));
  // The pages that might have been theirs: matched to them, or left open between them and others.
  const mightBe = new Map<number, number[]>();
  for (const [page, { employee: found }] of analysis.pages.entries()) {
    for (const employee of found === null ? candidatesOf(analysis, page) : [found]) {
      const pages = mightBe.get(employee);
      if (pages === undefined) mightBe.set(employee, [page]);
      else pages.push(page);
    }
  }
  for (const employee of absent) {
    rows.push({
      key: `e${employee}`,
      employee,
      pages: [],
      matched: null,
      flag: 'look',
      leftOut: false,
      notes: [absentNote(mightBe.get(employee) ?? [], choices, files)],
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
