import type { AnalysisProblem, PageMatch } from './api';
import { nameList, namePages } from './describe';
import { createDoubtTest, findSurplus, isPayslip } from './doubt';
import type { Claim, Doubt } from './doubt';
import { judgePages, matchedTo } from './evidence';
import type { Job, Match, PageEvidence, Verdict } from './evidence';
import { createFormTest } from './form-test';

/** Whose payslip the walk is inside: an employee's, or of a page left for a person to decide, or of someone not on the list, or nobody's yet. */
type Owner = number | 'undecided' | 'stranger' | 'nobody';

const one = (items: readonly unknown[]): boolean => items.length === 1;

/** What one reading of a job gives, before it is said who is missing and whose pages lie apart. */
interface Reading {
  pages: PageMatch[];
  noText: number[];
  unmatched: number[];
  unlisted: number[];
  perPage: AnalysisProblem[];
  /** The employees whose pages were all left out for a person to choose. They are not missing. */
  leftOut: Set<number>;
}

/**
 * Gives every page of the job its employee and lists what a person must look at. `checkpoint` is called for each page.
 *
 * A file of another kind than the payslips, such as a letter that names somebody on the list, may not decide
 * what the payslips of the other files get: every count is taken over all the pages that match somebody. So
 * where there are such files the job is read twice, with their matches and without, and a page of another
 * file is given to an employee only where both readings give it to that employee. The pages of the files of
 * another kind are what the first reading makes of them. `turn` is the checkpoint of the second reading.
 */
export async function assignPages(
  job: Job,
  checkpoint: () => Promise<void>,
  turn: () => Promise<void> = checkpoint,
): Promise<{ pages: PageMatch[]; problems: AnalysisProblem[]; otherKindFiles: number[] }> {
  const { evidence, roster, files } = job;
  const several = files.length > 1;
  const fileOf = files.flatMap(({ pageCount }, file) => Array.from({ length: pageCount }, () => file));
  const verdicts = judgePages(evidence);
  const people = (employees: readonly number[]): string => nameList(employees.map(roster.label));
  const subject = (about: readonly number[]): string => namePages(about, files, true);

  const { pages, noText, unmatched, unlisted, perPage, leftOut } = await readJob(job, verdicts, fileOf, checkpoint);

  const others = findOtherKinds(evidence, verdicts, fileOf);
  // Said whether or not they took a page from anybody: what such a file gets is for a person to look at as well.
  const otherKindFiles = [...others].sort((a, b) => a - b);
  if (others.size > 0) {
    const without = verdicts.map(
      (verdict, page): Verdict => (verdict.kind === 'match' && others.has(fileOf[page]) ? { kind: 'none' } : verdict),
    );
    const apart = await readJob(job, without, fileOf, turn);
    const swayed = new Map<number, number[]>();
    for (const [page, { employee }] of pages.entries()) {
      if (employee === null || others.has(fileOf[page]) || apart.pages[page].employee === employee) continue;
      const own = swayed.get(employee);
      if (own === undefined) swayed.set(employee, [page]);
      else own.push(page);
    }
    const names = nameList(otherKindFiles.map((file) => files[file].name));
    const counted =
      others.size === 1
        ? `${names} is counted among the payslips, which it does not read like`
        : `${names} are counted among the payslips, which they do not read like`;
    for (const [employee, own] of swayed) {
      for (const page of own) pages[page] = { employee: null, reason: null };
      perPage.push({
        kind: 'other-kind-of-file',
        message: `${subject(own)} ${one(own) ? 'is' : 'are'} for ${people([employee])} only while ${counted}. ${one(own) ? 'It is' : 'They are'} left out until you choose.`,
        pages: own,
        employees: [employee],
        otherFiles: otherKindFiles,
      });
      leftOut.add(employee);
    }
  }

  const problems: AnalysisProblem[] = [];
  if (noText.length > 0) {
    problems.push({
      kind: 'no-text',
      message:
        noText.length === pages.length
          ? `${several ? 'These PDFs contain no text, only pictures of pages: they are scans.' : 'This PDF contains no text, only pictures of pages: it is a scan.'} Scanned pages cannot be read here, so they cannot be matched to employees.`
          : `${subject(noText)} ${one(noText) ? 'contains' : 'contain'} no text, as a scanned page does, and cannot be read here. ${one(noText) ? 'It is' : 'They are'} left out until you choose.`,
      pages: noText,
      employees: [],
    });
  }
  if (unmatched.length > 0) {
    problems.push({
      kind: 'unmatched-page',
      message: `${subject(unmatched)} ${one(unmatched) ? 'matches' : 'match'} no one on the list and will be left out.`,
      pages: unmatched,
      employees: [],
    });
  }
  if (unlisted.length > 0) {
    problems.push({
      kind: 'unlisted-payslip',
      message: one(unlisted)
        ? `${subject(unlisted)} looks like the payslip of someone who is not on the list. It is left out${several ? '' : ', not added to the employee before it'}.`
        : `${subject(unlisted)} look like payslips of people who are not on the list. They are left out${several ? '' : ', not added to the employee before them'}.`,
      pages: unlisted,
      employees: [],
    });
  }
  problems.push(...perPage);

  const pagesOf = new Map<number, number[]>();
  pages.forEach(({ employee }, page) => {
    if (employee === null) return;
    const own = pagesOf.get(employee);
    if (own === undefined) pagesOf.set(employee, [page]);
    else own.push(page);
  });
  const missing: number[] = [];
  for (const employee of roster.employees) {
    const own = pagesOf.get(employee);
    if (own === undefined) {
      if (!leftOut.has(employee)) missing.push(employee);
    } else if (own[own.length - 1] - own[0] >= own.length) {
      problems.push({
        kind: 'split-employee',
        message: `${roster.label(employee)} appears in separate places: ${namePages(own, files)}.`,
        pages: own,
        employees: [employee],
      });
    }
  }
  if (missing.length > 0) {
    problems.push({
      kind: 'missing-employee',
      message: one(missing)
        ? `No page was found for ${people(missing)}.`
        : `No page was found for ${missing.length} employees: ${people(missing)}.`,
      pages: [],
      employees: missing,
    });
  }
  return { pages, problems, otherKindFiles };
}

/** One reading of the job: the walk through its pages, and who would get too many. `verdicts` say whom each page points at. */
async function readJob(
  job: Job,
  verdicts: readonly Verdict[],
  fileOf: readonly number[],
  checkpoint: () => Promise<void>,
): Promise<Reading> {
  const { evidence, roster, files } = job;
  const several = files.length > 1;
  const matched = verdicts.flatMap((verdict, page) => (verdict.kind === 'match' ? [page] : []));
  const likePayslips = createFormTest(evidence, matched, fileOf, (page) => matchedTo(verdicts[page]));
  const { doubtOf, compared, inSeveral, namedAfter } = createDoubtTest(job, verdicts, fileOf);
  const people = (employees: readonly number[]): string => nameList(employees.map(roster.label));
  const subject = (about: readonly number[]): string => namePages(about, files, true);

  const pages: PageMatch[] = [];
  const noText: number[] = [];
  const unmatched: number[] = [];
  const unlisted: number[] = [];
  const perPage: AnalysisProblem[] = [];
  const claims: Claim[] = [];
  let owner: Owner = 'nobody';
  const leaveOut = (next: Owner): void => {
    owner = next;
    pages.push({ employee: null, reason: null });
  };

  for (const [page, verdict] of verdicts.entries()) {
    await checkpoint();
    // The payslip before is another file's: no page of this one continues it.
    if (fileOf[page] !== fileOf[page - 1]) owner = 'nobody';
    if (verdict.kind === 'match') {
      const doubt = doubtOf(page, verdict, owner);
      if (doubt === undefined) {
        owner = verdict.employee;
        pages.push({ employee: verdict.employee, reason: verdict.reason });
        continue;
      }
      leaveOut('undecided');
      if (inSeveral) claims.push({ page, match: verdict, doubt, isPayslip: isPayslip(likePayslips.reads(page)) });
      const others = namedAfter(fileOf[page]).filter((employee) => employee !== verdict.employee);
      perPage.push({
        kind: doubt,
        message: `${subject([page])} ${whyDoubted(doubt, verdict, { compared, inSeveral, others, people })}. It is left out until you choose.`,
        pages: [page],
        employees: [verdict.employee, ...verdict.otherNames],
        ...(doubt === 'other-file-name' && { namedAfter: others }),
      });
      continue;
    }
    if (verdict.kind === 'ambiguous') {
      leaveOut('undecided');
      const { candidates } = verdict;
      perPage.push({
        kind: 'ambiguous-page',
        message:
          evidence[page].names.length > 2
            ? `${subject([page])} names ${candidates.length} employees, as a summary sheet does. It is left out.`
            : `${subject([page])} matches ${candidates.length > 2 ? '' : 'both '}${people(candidates)}. It is left out until you choose.`,
        pages: [page],
        employees: candidates,
      });
      continue;
    }

    if (evidence[page].wording === null) {
      // It may as well be the payslip of the next person, and what follows may be that person's too.
      noText.push(page);
      leaveOut('undecided');
      continue;
    }
    if (likePayslips.reads(page).same) owner = 'stranger';
    if (typeof owner === 'number') {
      pages.push({ employee: owner, reason: 'continuation' });
      continue;
    }
    (owner === 'stranger' ? unlisted : unmatched).push(page);
    leaveOut(owner);
  }

  const surplus = await findSurplus({ evidence, pages, fileOf, inSeveral, claims }, checkpoint);
  for (const { employee, payslips, usual } of surplus) {
    const own = pages.flatMap((page, index) => (page.employee === employee ? [index] : []));
    for (const page of own) pages[page] = { employee: null, reason: null };
    const others = own.some((page) => !payslips.includes(page)) ? ', with the pages that go with them,' : '';
    const which = several
      ? nameList(payslips.map((page) => namePages([page], files)))
      : `pages ${nameList(payslips.map((page) => String(page + 1)))}`;
    const from = new Set(payslips.map((page) => fileOf[page])).size;
    const what =
      usual === null
        ? `pages from ${from} ${from === 1 ? 'file' : 'files'} here, ${which}`
        : `${payslips.length} payslips here, ${which}, where others get ${usual}`;
    perPage.push({
      kind: 'surplus-payslips',
      message: `${roster.label(employee)} would get ${what}. They are left out${others} until you choose.`,
      pages: own,
      payslips,
      employees: [employee],
    });
  }

  return { pages, noText, unmatched, unlisted, perPage, leftOut: new Set(surplus.map(({ employee }) => employee)) };
}

/**
 * The files of another kind than the payslips: a letter that names somebody on the list, a circular with a
 * number in it that is somebody's ID, one person's payslip in the form of another employer.
 *
 * A file has a form of its own when a page of it reads like a matched page of it, the matched pages of that
 * file alone being the payslips: a payroll has, and so has a file of several letters of one wording. Where
 * some files have a form of their own, a file without one is of another kind unless a page of it reads the
 * same as a payslip of theirs, the matched pages of those files alone being the payslips. Where none has, as
 * with a file for each employee, a file is of another kind unless a page of it reads the same as a payslip
 * of another file, its own matched pages not being counted.
 *
 * Only files with a page that matches somebody are asked, and where every one of them would be of another
 * kind none is: there is nothing to tell them by.
 */
function findOtherKinds(evidence: readonly PageEvidence[], verdicts: readonly Verdict[], fileOf: readonly number[]): Set<number> {
  const employeeOf = (page: number): number | null => matchedTo(verdicts[page]);
  const pagesIn = new Map<number, number[]>();
  const matchedIn = new Map<number, number[]>();
  const matched: number[] = [];
  const put = (into: Map<number, number[]>, file: number, page: number): void => {
    const own = into.get(file);
    if (own === undefined) into.set(file, [page]);
    else own.push(page);
  };
  for (const [page, verdict] of verdicts.entries()) {
    put(pagesIn, fileOf[page], page);
    if (verdict.kind !== 'match') continue;
    matched.push(page);
    put(matchedIn, fileOf[page], page);
  }
  if (matchedIn.size < 2) return new Set();

  const pagesOf = (file: number): readonly number[] => pagesIn.get(file) ?? [];
  const withForm = new Set<number>();
  for (const [file, own] of matchedIn) {
    const likeOwn = createFormTest(evidence, own, fileOf, employeeOf);
    if (pagesOf(file).some((page) => isPayslip(likeOwn.reads(page)))) withForm.add(file);
  }

  let others: number[];
  if (withForm.size > 0) {
    const theirs = matched.filter((page) => withForm.has(fileOf[page]));
    const likeTheirs = createFormTest(evidence, theirs, fileOf, employeeOf);
    others = [...matchedIn.keys()].filter(
      (file) => !withForm.has(file) && !pagesOf(file).some((page) => likeTheirs.reads(page).same),
    );
  } else {
    const likePayslips = createFormTest(evidence, matched, fileOf, employeeOf);
    // Of a file's only matched page `reads` says what `compare` would without that page, and stops at the first payslip it is like.
    const readsLikeOthers = (page: number, own: readonly number[]): boolean =>
      (own.length === 1 && own[0] === page ? likePayslips.reads(page) : likePayslips.compare(page, own)).same;
    others = [...matchedIn]
      .filter(([file, own]) => !pagesOf(file).some((page) => readsLikeOthers(page, own)))
      .map(([file]) => file);
  }
  return new Set(others.length < matchedIn.size ? others : []);
}

/** What a page has that points at an employee, and why that is not enough. */
function whyDoubted(
  doubt: Doubt,
  { employee, otherNames }: Match,
  { compared, inSeveral, others, people }: {
    compared: boolean;
    inSeveral: boolean;
    /** Whom else on the list the page's file is named after. */
    others: readonly number[];
    people: (employees: readonly number[]) => string;
  },
): string {
  const who = people([employee]);
  const unlike = compared ? ', unlike other payslips here' : '';
  switch (doubt) {
    case 'id-name-conflict':
      return `has the ID of ${who} but the name of ${people(otherNames)}`;
    case 'unconfirmed-number':
      return `has the number of ${who} but not the name${unlike}`;
    case 'unconfirmed-name':
      return `has the name of ${who} but not the ID${unlike}`;
    case 'stray-number':
      return `matches ${who} by a number alone, and ${inSeveral ? 'too few of the other payslips here read like it' : 'does not read like the payslips here'}`;
    case 'other-file-name':
      return `matches ${who}, but the file is named after ${others.length > 0 ? people(others) : 'somebody who is not on the list'}`;
  }
}
