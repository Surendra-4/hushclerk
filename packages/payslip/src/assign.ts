import type { AnalysisProblem, PageMatch } from './api';
import { nameList, namePages } from './describe';
import { createDoubtTest, findSurplus, isPayslip } from './doubt';
import type { Claim, Doubt } from './doubt';
import { judgePages, matchedTo } from './evidence';
import type { Job, Match } from './evidence';
import { createFormTest } from './form-test';

/** Whose payslip the walk is inside: an employee's, or of a page left for a person to decide, or of someone not on the list, or nobody's yet. */
type Owner = number | 'undecided' | 'stranger' | 'nobody';

const one = (items: readonly unknown[]): boolean => items.length === 1;

/** Gives every page of the job its employee and lists what a person must look at. `checkpoint` is called for each page. */
export async function assignPages(
  job: Job,
  checkpoint: () => Promise<void>,
): Promise<{ pages: PageMatch[]; problems: AnalysisProblem[] }> {
  const { evidence, roster, files } = job;
  const several = files.length > 1;
  const fileOf = files.flatMap(({ pageCount }, file) => Array.from({ length: pageCount }, () => file));
  const verdicts = judgePages(evidence);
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
      const named = namedAfter(fileOf[page]);
      const others = named.filter((employee) => employee !== verdict.employee);
      // "Ramesh Kumar Singh" on the page and on its file is another person than Ramesh Kumar, and takes nothing from him.
      const isLongerName = doubt === 'other-file-name' && named.includes(verdict.employee);
      if (inSeveral && !isLongerName) {
        claims.push({ page, match: verdict, doubt, isPayslip: isPayslip(likePayslips.reads(page)) });
      }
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
  const leftOut = new Set(surplus.map(({ employee }) => employee));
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
  return { pages, problems };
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
